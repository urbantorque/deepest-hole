/**
 * Lane S, Phase 1 "Feel": the mix measurement harness (src/audio/dev/measure.ts). Node has no
 * WebAudio, so these check its structure with the fake offline context (which renders a fixed test
 * tone, not the real graph); the real numbers come from `__dh.audioMix()` in a browser.
 */
import { describe, expect, it, vi } from 'vitest';
import { allBaked } from '../src/audio/baked';
import { FakeOfflineAudioContext, fakeOfflineFactory } from '../src/audio/dev/fakeAudio';
import {
  MIX_CEILING_DB,
  MIX_ORDER,
  MIX_TARGETS,
  SILENT_DB,
  bakedBytes,
  categoryOf,
  checkMix,
  levelsOf,
  measureMix,
  mixNames,
  type MixRow,
} from '../src/audio/dev/measure';

function sine(amp: number, seconds: number, sr: number, hz = 440): Float32Array {
  const d = new Float32Array(Math.round(seconds * sr));
  for (let i = 0; i < d.length; i++) d[i] = amp * Math.sin((2 * Math.PI * hz * i) / sr);
  return d;
}

function mk(name: string, peakDb: number, loudDb: number): MixRow {
  return { name, category: categoryOf(name), bus: 'sfx', peakDb, rmsDb: loudDb + 3, loudDb, lengthS: 0.2, bytes: 0 };
}

/** A small mix that meets every window and order rule. */
function goodRows(): MixRow[] {
  return [
    mk('tool.0.0', -32, -56),
    mk('hit.0.0', -25, -49),
    mk('dig.0.shovel', -24, -48),
    mk('break.0.light', -16, -36),
    mk('break.0.heavy', -12, -30),
    mk('ore.0', -10, -20),
    mk('sell.10', -8, -18),
    mk('layer.0', -5, -15),
    mk('ui.click.1', -24, -42),
    mk('drone.0', -26, -32),
    mk('brk.0.0.0', -20, -40),
  ];
}

describe('Phase 1 Feel: mix measurement levels', () => {
  it('measures peak, active-part RMS, short-term loudness and length', () => {
    const sr = 8000;
    const lv = levelsOf([sine(0.5, 1, sr)], sr);
    expect(lv.peakDb).toBeCloseTo(-6.0, 1);
    expect(lv.rmsDb).toBeCloseTo(-9.0, 1);
    expect(lv.loudDb).toBeCloseTo(-9.0, 1);
    expect(lv.lengthS).toBeCloseTo(1, 1);
    // A 10 ms tick: the same RMS while it lasts, but 10 dB quieter in a 100 ms window.
    const tick = new Float32Array(sr);
    tick.set(sine(0.5, 0.01, sr, 1000), 2000);
    const t = levelsOf([tick, tick], sr);
    expect(t.rmsDb).toBeGreaterThan(-10);
    expect(t.loudDb).toBeLessThan(t.rmsDb - 9);
    expect(t.lengthS).toBeLessThan(0.02);
    const quiet = levelsOf([new Float32Array(100)], sr);
    expect(quiet.peakDb).toBe(SILENT_DB);
    expect(quiet.lengthS).toBe(0);
  });

  it('every measured name has a category with a target window', () => {
    const names = mixNames();
    expect(new Set(names).size).toBe(names.length);
    for (const n of names) expect(MIX_TARGETS[categoryOf(n)], n).toBeDefined();
    const cat = (n: string) => categoryOf(n);
    expect([cat('hit.0.0'), cat('dig.0.shovel'), cat('tool.1.0'), cat('brk.0.0.0'), cat('thump'), cat('break.3.heavy')]).toEqual(['hit', 'hit', 'tool', 'part', 'part', 'break']);
    expect([cat('ore.3'), cat('combo.5'), cat('cadence.0')]).toEqual(['ore', 'ore', 'ore']);
    expect([cat('sell.7'), cat('sell.record'), cat('purchase'), cat('find.dup'), cat('fossil'), cat('stamp.S')]).toEqual(['reward', 'reward', 'reward', 'reward', 'reward', 'reward']);
    expect([cat('layer.2'), cat('room.6'), cat('find'), cat('fossil.set'), cat('hatch.fanfare.4'), cat('cavein')]).toEqual(['sting', 'sting', 'sting', 'sting', 'sting', 'sting']);
    expect([cat('ui.click.0'), cat('squelch'), cat('drone.4'), cat('lift.hum'), cat('lift.ding.1'), cat('hatch.crack')]).toEqual(['ui', 'ui', 'bed', 'bed', 'sfx', 'sfx']);
    // The sounds as heard cover every tool family, both break weights and every layer's ore note.
    for (const n of ['dig.0.shovel', 'dig.1.pickaxe', 'dig.3.steelDrill', 'dig.6.laser', 'break.0.light', 'break.6.heavy', 'ore.6']) expect(names).toContain(n);
  });

  it('the targets keep the brief order: tool < hit < break < ore < stings, UI moderate', () => {
    const t = MIX_TARGETS;
    expect(t.tool.loud[1]).toBeLessThanOrEqual(t.hit.loud[1]);
    expect(t.hit.loud[1]).toBeLessThanOrEqual(t.break.loud[1]);
    expect(t.break.loud[1]).toBeLessThanOrEqual(t.ore.loud[1]);
    expect(t.ore.loud[1]).toBeLessThanOrEqual(t.sting.loud[1]);
    // UI moderate: never over the quietest ore note, never under the quietest hit.
    expect(t.ui.loud[1]).toBeLessThanOrEqual(t.ore.loud[0]);
    expect(t.ui.loud[0]).toBeGreaterThanOrEqual(t.hit.loud[0]);
    for (const k of Object.keys(t) as (keyof typeof t)[]) {
      expect(t[k].peak[1], k).toBeLessThanOrEqual(MIX_CEILING_DB);
      expect(t[k].peak[0], k).toBeLessThan(t[k].peak[1]);
      expect(t[k].loud[0], k).toBeLessThan(t[k].loud[1]);
      expect(t[k].why.length, k).toBeGreaterThan(10);
    }
  });
});

describe('Phase 1 Feel: checkMix', () => {
  it('a mix inside every window and in order passes', () => {
    expect(checkMix(goodRows())).toEqual([]);
  });

  it('flags the ceiling, silence, windows and the order rules, one entry per row', () => {
    const rows = goodRows();
    const by = (n: string) => rows.find((r) => r.name === n) as MixRow;
    by('layer.0').peakDb = -0.5; // over the ceiling (and its window)
    by('ui.click.1').loudDb = -20; // too loud for UI
    by('dig.0.shovel').loudDb = -41; // in its window, but only 5 dB under the light break
    by('tool.0.0').loudDb = -50; // in its window, but within 3 dB of the quietest hit
    by('ore.0').loudDb = -25;
    by('break.0.heavy').loudDb = -27; // in its window, but within 3 dB of the ore note
    rows.push(mk('reveal', SILENT_DB, SILENT_DB));
    const out = checkMix(rows);
    const msg = (n: string) => out.find((f) => f.name === n)?.problem ?? '';
    expect(out.map((f) => f.name).sort()).toEqual(['break.0.heavy', 'dig.0.shovel', 'layer.0', 'reveal', 'tool.0.0', 'ui.click.1']);
    expect(msg('layer.0')).toContain('ceiling');
    expect(msg('layer.0').split('; ').length).toBe(2);
    expect(msg('ui.click.1')).toContain('loudness');
    expect(msg('dig.0.shovel')).toContain(`want ${MIX_ORDER.hitUnderBreakDb}`);
    expect(msg('tool.0.0')).toContain(`want ${MIX_ORDER.toolUnderHitDb}`);
    expect(msg('break.0.heavy')).toContain('ore.0');
    expect(msg('reveal')).toContain('silent');
    // Rows come back whole, with the problem added.
    expect(out.find((f) => f.name === 'ui.click.1')?.loudDb).toBe(-20);
  });

  it('the -1 dBFS ceiling applies to baked parts too', () => {
    const rows = goodRows();
    (rows.find((r) => r.name === 'brk.0.0.0') as MixRow).peakDb = -0.8;
    expect(checkMix(rows).map((f) => f.name)).toEqual(['brk.0.0.0']);
  });
});

describe('Phase 1 Feel: measureMix (fake offline audio)', () => {
  it('renders every baked recipe and the live set through the full engine chain', async () => {
    const made: FakeOfflineAudioContext[] = [];
    const rows = await measureMix({ createOffline: fakeOfflineFactory(made), sampleRate: 8000 });
    const names = mixNames();
    expect(rows.map((r) => r.name)).toEqual(names);
    const baked = new Set(allBaked().map((r) => r.key));
    for (const r of rows) {
      expect(r.category, r.name).toBe(categoryOf(r.name));
      expect(['music', 'sfx', 'ui', 'ambient'], r.name).toContain(r.bus);
      for (const v of [r.peakDb, r.rmsDb, r.loudDb, r.lengthS]) expect(Number.isFinite(v), r.name).toBe(true);
      expect(r.peakDb, r.name).toBeGreaterThan(SILENT_DB);
      if (baked.has(r.name)) expect(r.bytes, r.name).toBeGreaterThan(0);
      else expect(r.bytes, r.name).toBe(0);
    }
    expect(bakedBytes(rows)).toBeGreaterThan(0);
    // Stage 2 contexts are stereo and carry the live chain: compressor + limiter and the reverb.
    const chain = made.filter((c) => c.channels === 2);
    expect(chain.length).toBe(rows.length);
    for (const c of chain) {
      expect(c.count('compressor')).toBe(2);
      expect(c.count('convolver')).toBe(1);
    }
    // Baked recipes were baked first, mono at the bank's rate.
    expect(made.filter((c) => c.channels === 1).length).toBe(baked.size);
    // The live rows were found on their own buses.
    expect(rows.find((r) => r.name === 'drone.0')?.bus).toBe('ambient');
    expect(rows.find((r) => r.name === 'ore.0')?.bus).toBe('music');
    expect(rows.find((r) => r.name === 'ui.click.0')?.bus).toBe('ui');
  });

  it('`only` picks a subset; a factory that fails gives silent rows, not an exception', async () => {
    const some = await measureMix({ createOffline: fakeOfflineFactory([]), sampleRate: 8000, only: (n) => n.startsWith('tool.') || n === 'ore.2' });
    expect(some.map((r) => r.name)).toEqual(['tool.0.0', 'tool.0.1', 'tool.0.2', 'tool.1.0', 'tool.1.1', 'tool.1.2', 'tool.2.0', 'tool.2.1', 'tool.2.2', 'tool.3.0', 'tool.3.1', 'tool.3.2', 'ore.2']);
    const failed = await measureMix({ createOffline: () => null as unknown as OfflineAudioContext, sampleRate: 8000, only: (n) => n === 'find' || n === 'reward' });
    expect(failed.map((r) => r.peakDb)).toEqual([SILENT_DB, SILENT_DB]);
    expect(checkMix(failed).every((f) => f.problem.includes('silent'))).toBe(true);
  });

  it('without OfflineAudioContext (Node) it says so instead of doing anything', async () => {
    await expect(measureMix()).rejects.toThrow(/OfflineAudioContext/);
  });

  it('importing the module has no side effects (no audio context is made)', async () => {
    vi.resetModules();
    const made: string[] = [];
    const g = globalThis as Record<string, unknown>;
    const trap = (name: string) =>
      class {
        constructor() {
          made.push(name);
        }
      };
    g.AudioContext = trap('AudioContext');
    g.OfflineAudioContext = trap('OfflineAudioContext');
    try {
      const m = await import('../src/audio/dev/measure');
      expect(typeof m.measureMix).toBe('function');
      expect(typeof m.checkMix).toBe('function');
    } finally {
      delete g.AudioContext;
      delete g.OfflineAudioContext;
    }
    expect(made).toEqual([]);
  });
});
