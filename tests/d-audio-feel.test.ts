/**
 * Lane S, Phase 1 "Feel": tool character on dig hits, break weight, and the sell pitch that rises
 * with the payout. Fake WebAudio only (src/audio/dev/fakeAudio.ts): these check what is scheduled,
 * not how it sounds.
 */
import { describe, expect, it } from 'vitest';
import { createAudio, type AudioImpl } from '../src/audio/audio';
import { BAKED } from '../src/audio/baked';
import { AudioEngine } from '../src/audio/engine';
import { FakeAudioContext, FakeBufferSource, FakeGain, FakeOfflineAudioContext, FakeOscillator, fakeContextFactory, fakeOfflineFactory } from '../src/audio/dev/fakeAudio';
import * as sfx from '../src/audio/sfx';
import { midiHz } from '../src/audio/singing';
import type { Ctx } from '../src/core/context';
import type { GameEvents } from '../src/core/events';
import { SPECIAL } from '../src/core/ids';
import { createTestCtx } from '../src/core/testing';

interface Rig {
  ctx: Ctx & { clock: import('../src/core/time').TestClock };
  audio: AudioImpl;
  fake: FakeAudioContext;
  step(s: number): void;
  bakeAll(): Promise<void>;
}

function rig(baking = false): Rig {
  const ctx = createTestCtx();
  // These tests count the effects' nodes and sources: the score (Roadmap Phase 6) stays off.
  ctx.state.musicOff = true;
  const fake = new FakeAudioContext();
  const gestures = new EventTarget();
  const audio = createAudio(ctx, {
    createContext: fakeContextFactory(fake),
    createOffline: baking ? fakeOfflineFactory([]) : null,
    idle: null,
    gestureTarget: gestures,
    visibility: null,
  });
  ctx.audio = audio;
  audio.init();
  gestures.dispatchEvent(new Event('pointerdown'));
  const r: Rig = {
    ctx,
    audio,
    fake,
    step(s: number) {
      ctx.clock.advance(s);
      fake.advance(s);
      audio.update(s);
    },
    async bakeAll() {
      for (let i = 0; i < 600 && audio.bank.pending > 0; i++) r.step(1 / 60);
      await new Promise((res) => setTimeout(res, 0));
    },
  };
  return r;
}

const hit = (layer: number, hp: number): GameEvents['block:hit'] => ({ x: 25, y: 3, layer: layer as GameEvents['block:hit']['layer'], progress: 0.5, hp });

const cell = (layer: number, cause: GameEvents['block:broken']['cause'], special = SPECIAL.None as number, wall = false): GameEvents['block:broken'] => ({
  x: 25, y: 3, layer: layer as GameEvents['block:broken']['layer'], wall, special: special as GameEvents['block:broken']['special'], ore: -1,
  crystalColor: -1, faultId: -1, findId: -1, fossilSet: -1, fossilPiece: -1, roomId: -1, cause,
});

/** Oscillators created by `fn`, with their starting frequency. */
function oscsOf(fake: FakeAudioContext, fn: () => void): { type: string; hz: number; osc: FakeOscillator }[] {
  const n = fake.oscs.length;
  fn();
  return fake.oscs.slice(n).map((o) => ({ type: o.type, hz: o.frequency.events[0]?.value ?? o.frequency.value, osc: o }));
}

/** Peak an envelope gain reaches (its linear-ramp targets), for the gain a source feeds. */
function envPeak(o: FakeOscillator): number {
  const g = o.outputs.find((x) => x instanceof FakeGain) as FakeGain | undefined;
  if (!g) return 0;
  let p = 0;
  for (const ev of g.gain.events) if (ev.kind === 'linear' && ev.value > p) p = ev.value;
  return p;
}

/** Every envelope peak (linear-ramp target) of the gains created by `fn` on an offline fake. */
function peaksOf(render: (e: AudioEngine) => unknown): number[] {
  const off = new FakeOfflineAudioContext(1, 8000, 8000);
  const gains: FakeGain[] = [];
  const orig = off.createGain.bind(off);
  off.createGain = () => {
    const g = orig();
    gains.push(g);
    return g;
  };
  const e = new AudioEngine(() => null);
  e.bindOffline(off as unknown as BaseAudioContext, null, null);
  render(e);
  e.unbindOffline();
  const peaks: number[] = [];
  for (const g of gains) for (const ev of g.gain.events) if (ev.kind === 'linear' && ev.value > 0.001) peaks.push(ev.value);
  return peaks;
}

describe('Phase 1 Feel: tool character on dig hits', () => {
  it('maps tool tiers to families and drills climb in pitch', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7].map(sfx.toolFamily)).toEqual([0, 1, 2, 2, 2, 2, 3, 3]);
    expect(sfx.toolFamily(-1)).toBe(sfx.TOOL.scrape);
    expect(sfx.toolFamily(99)).toBe(sfx.TOOL.zap);
    expect(sfx.toolFamily(Number.NaN)).toBe(sfx.TOOL.scrape);
    for (let t = 3; t <= 5; t++) expect(sfx.toolRate(t)).toBeGreaterThan(sfx.toolRate(t - 1));
    expect(sfx.toolRate(5) / sfx.toolRate(2)).toBeCloseTo(Math.pow(2, 9 / 12), 9);
    expect(sfx.toolRate(7)).toBeGreaterThan(sfx.toolRate(6));
    expect(sfx.toolRate(0)).toBe(1);
  });

  it('every hit layers the tool in hand on the same single voice, read at hit time', () => {
    const r = rig();
    const sigs: string[] = [];
    for (const tier of [0, 1, 2, 6]) {
      r.ctx.state.tool.tier = tier;
      const before = r.audio.engine.created;
      const os = oscsOf(r.fake, () => r.ctx.bus.emit('block:hit', hit(2, 8)));
      expect(r.audio.engine.created, `tier ${tier}`).toBe(before + 1);
      sigs.push(os.map((o) => o.type).sort().join(','));
      r.step(0.2);
    }
    // Shovel scrape (noise only), Pickaxe clink (sines), drill (saw), laser (zap sine + square crackle).
    expect(new Set(sigs).size).toBe(4);
    expect(sigs[2]).toContain('sawtooth');
    expect(sigs[3]).toContain('square');
  });

  it('the Pickaxe clinks near 1.85 kHz and drills whirr higher with each tier', () => {
    const r = rig();
    r.ctx.state.tool.tier = 1;
    const clink = oscsOf(r.fake, () => r.ctx.bus.emit('block:hit', hit(0, 1))).filter((o) => o.type === 'sine' && o.hz > 1000 && o.hz < 3000);
    expect(clink.length).toBe(1);
    expect(clink[0].hz).toBeGreaterThan(1780 * 0.95);
    expect(clink[0].hz).toBeLessThan(1930 * 1.05);
    r.step(0.2);
    let last = 0;
    for (let tier = 2; tier <= 5; tier++) {
      r.ctx.state.tool.tier = tier;
      const saw = oscsOf(r.fake, () => r.ctx.bus.emit('block:hit', hit(3, 20))).filter((o) => o.type === 'sawtooth');
      expect(saw.length, `tier ${tier}`).toBe(1);
      expect(saw[0].hz).toBeGreaterThan(last);
      last = saw[0].hz;
      r.step(0.2);
    }
  });

  it('the tool layer sits under every layer hit (its loudest envelope under the quietest hit peak)', () => {
    let quietestHit = Infinity;
    for (let L = 0; L < 7; L++) quietestHit = Math.min(quietestHit, Math.max(...peaksOf((e) => sfx.digHit(e, L, 1, 0, false))));
    for (let f = 0; f < sfx.TOOL_FAMILIES; f++) {
      for (let k = 0; k < sfx.TOOL_VARIANTS; k++) {
        const loudest = Math.max(...peaksOf((e) => sfx.toolHit(e, f, k)));
        expect(loudest, `tool ${f}.${k}`).toBeLessThan(quietestHit * 0.5);
      }
    }
  });

  it('keeps the hit gate: hits 20 ms apart make one sound', () => {
    const r = rig();
    r.ctx.state.tool.tier = 4;
    r.ctx.bus.emit('block:hit', hit(4, 50));
    r.ctx.clock.advance(0.02);
    r.ctx.bus.emit('block:hit', hit(4, 50));
    expect(r.audio.engine.created).toBe(1);
  });

  it('a muted game makes no hit or tool sound', () => {
    const r = rig();
    r.audio.setMuted(true);
    r.ctx.state.tool.tier = 6;
    r.ctx.bus.emit('block:hit', hit(6, 300));
    expect(r.audio.engine.created).toBe(0);
  });

  it('baked: the tool in hand is baked first, and after a purchase the new tool is', async () => {
    const r = rig(true);
    r.step(1 / 60);
    // Boot: the Shovel's layer is queued with the current layer's dig sounds.
    expect(r.audio.bank.known(BAKED.tool[sfx.TOOL.scrape][0].key)).toBe(true);
    expect(r.audio.bank.known(BAKED.tool[sfx.TOOL.whirr][0].key)).toBe(false);
    await r.bakeAll();
    r.ctx.state.tool.tier = 4; // bought the Diamond Drill
    r.step(1 / 60);
    expect(r.audio.bank.known(BAKED.tool[sfx.TOOL.whirr][0].key)).toBe(true);
    await r.bakeAll();
    const sources: FakeBufferSource[] = [];
    const orig = r.fake.createBufferSource.bind(r.fake);
    r.fake.createBufferSource = () => {
      const s = orig();
      sources.push(s);
      return s;
    };
    r.step(0.2);
    r.ctx.bus.emit('block:hit', hit(0, 1));
    expect(sources.length).toBe(2);
    // The drill layer replays at the Diamond Drill's pitch (6 semitones up), within its 4% jitter.
    expect(sources[1].playbackRate.value).toBeGreaterThan(sfx.toolRate(4) * 0.95);
    expect(sources[1].playbackRate.value).toBeLessThan(sfx.toolRate(4) * 1.05);
    expect(r.audio.engine.playing()).toBe(1);
  });
});

describe('Phase 1 Feel: break weight', () => {
  it('weight follows the time the block took: light at Pickaxe in Topsoil, heavy at about 1 s', () => {
    expect(sfx.breakWeight(1 / 3)).toBeLessThan(0.1);
    expect(sfx.breakWeight(0.08)).toBe(0);
    expect(sfx.breakWeight(1)).toBe(1);
    expect(sfx.breakWeight(3)).toBe(1);
    expect(sfx.breakWeight(Infinity)).toBe(1);
    expect(sfx.breakWeight(Number.NaN)).toBe(sfx.BREAK_WEIGHT.mid);
    expect(sfx.breakWeight(0)).toBe(sfx.BREAK_WEIGHT.mid);
    let last = -1;
    for (let s = 0.3; s <= 1.01; s += 0.05) {
      const w = sfx.breakWeight(s);
      expect(w).toBeGreaterThanOrEqual(last);
      last = w;
    }
    // Heavier is louder, with a louder, lower thump; the middle weight is the baked thump as is.
    expect(sfx.breakVolume(1)).toBeGreaterThan(sfx.breakVolume(0));
    expect(sfx.thumpGain(1)).toBeGreaterThan(sfx.thumpGain(0));
    expect(sfx.thumpRate(1)).toBeLessThan(1);
    expect(sfx.thumpRate(0)).toBeGreaterThan(1);
    expect(sfx.thumpGain(sfx.BREAK_WEIGHT.mid)).toBe(1);
    expect(sfx.thumpRate(sfx.BREAK_WEIGHT.mid)).toBe(1);
  });

  /** The thump of one dig break: its start frequency and envelope peak (live recipe). */
  function thumpOf(r: Rig, c: GameEvents['block:broken']): { hz: number; peak: number } {
    const os = oscsOf(r.fake, () => r.ctx.bus.emit('block:broken', c)).filter((o) => o.type === 'sine' && o.hz < 300);
    r.step(0.3);
    expect(os.length).toBe(1);
    return { hz: os[0].hz, peak: envPeak(os[0].osc) };
  }

  it('a Topsoil block at Pickaxe lands light; the same block at the Shovel (1 s) lands heavy', () => {
    const r = rig();
    r.ctx.economy.digPower = () => 3;
    const light = thumpOf(r, cell(0, 'dig'));
    r.ctx.economy.digPower = () => 1;
    const heavy = thumpOf(r, cell(0, 'dig'));
    expect(heavy.peak).toBeGreaterThan(light.peak * 2);
    expect(heavy.hz).toBeLessThan(light.hz);
    // A wall block takes twice as long: at Pickaxe power it is heavier than a plain one.
    r.ctx.economy.digPower = () => 3;
    const wall = thumpOf(r, cell(0, 'dig', SPECIAL.None, true));
    expect(wall.peak).toBeGreaterThan(light.peak);
  });

  it('chain, blast and pet breaks keep their own volumes whatever the tool', () => {
    const r = rig();
    const peaks: number[] = [];
    for (const power of [1, 3, 50]) {
      r.ctx.economy.digPower = () => power;
      peaks.push(thumpOf(r, cell(0, 'chain')).peak);
    }
    expect(peaks[1]).toBeCloseTo(peaks[0], 9);
    expect(peaks[2]).toBeCloseTo(peaks[0], 9);
    expect(peaks[0]).toBeCloseTo(0.18 * sfx.MIX_LEVEL.brk * 0.45, 9);
    expect(thumpOf(r, cell(0, 'blast')).peak).toBeCloseTo(0.18 * sfx.MIX_LEVEL.brk * 0.35, 9);
    expect(thumpOf(r, cell(0, 'pet')).peak).toBeCloseTo(0.18 * sfx.MIX_LEVEL.brk * 0.6, 9);
  });

  it('baked: the crunch and the weighted thump share one voice', async () => {
    const r = rig(true);
    r.step(1 / 60);
    await r.bakeAll();
    r.ctx.economy.digPower = () => 1; // Topsoil at the Shovel: 1 s, heavy
    const gains: FakeGain[] = [];
    const sources: FakeBufferSource[] = [];
    const og = r.fake.createGain.bind(r.fake);
    const os = r.fake.createBufferSource.bind(r.fake);
    r.fake.createGain = () => {
      const g = og();
      gains.push(g);
      return g;
    };
    r.fake.createBufferSource = () => {
      const s = os();
      sources.push(s);
      return s;
    };
    const before = r.audio.engine.created;
    r.ctx.bus.emit('block:broken', cell(0, 'dig'));
    expect(r.audio.engine.created).toBe(before + 1);
    expect(sources.length).toBe(2);
    // Voice gain = the heavy volume; the thump's own gain node = the heavy thump gain.
    expect(gains.length).toBe(2);
    expect(gains[0].gain.value).toBeCloseTo(sfx.breakVolume(1), 9);
    expect(gains[1].gain.value).toBeCloseTo(sfx.thumpGain(1), 9);
    // Same jitter on both parts: the thump's rate over the crunch's is the weight's pitch.
    expect(sources[1].playbackRate.value / sources[0].playbackRate.value).toBeCloseTo(sfx.thumpRate(1), 9);
  });
});

describe('Phase 1 Feel: the sell rises with the payout', () => {
  it('pitch climbs major-scale steps against the recent sells; records need an earlier sell', () => {
    const m = new sfx.SellMemory();
    expect(m.note(100)).toBe(sfx.SELL_PITCH.baseSemis);
    expect(m.record).toBe(false);
    expect(m.note(100)).toBe(sfx.SELL_PITCH.baseSemis);
    expect(m.record).toBe(false);
    expect(m.note(1000)).toBe(7);
    expect(m.record).toBe(true);
    const small = m.note(5);
    expect(small).toBe(0);
    expect(m.record).toBe(false);
    for (let i = 0; i < 50; i++) expect(sfx.SELL_PITCH.steps).toContain(m.note(1 + ((i * 7919) % 5000)));
    // Bigger never plays lower against the same history.
    let last = -1;
    for (const a of [10, 30, 100, 300, 1000, 3000, 10000]) {
      const h = new sfx.SellMemory();
      for (let i = 0; i < 6; i++) h.note(300);
      const s = h.note(a);
      expect(s).toBeGreaterThanOrEqual(last);
      last = s;
    }
    expect(new sfx.SellMemory().note(Number.NaN)).toBe(sfx.SELL_PITCH.baseSemis);
  });

  it('memory rolls: the reference follows the last few sells', () => {
    const m = new sfx.SellMemory();
    for (let i = 0; i < 10; i++) m.note(100);
    expect(m.note(1000)).toBe(7);
    for (let i = 0; i < sfx.SELL_PITCH.memory; i++) m.note(1000);
    // A thousand is now the norm: it plays at the base pitch again.
    expect(m.note(1000)).toBe(sfx.SELL_PITCH.baseSemis);
  });

  it('baked sells replay at the payout pitch; a session record adds a flourish at the ka-ching', async () => {
    const r = rig(true);
    r.step(1 / 60);
    await r.bakeAll();
    // Bake both sells and the flourish (played live the first time they are needed).
    r.ctx.bus.emit('sell', { amount: 1, count: 10 });
    r.step(2.5);
    await r.bakeAll();
    expect(r.audio.bank.get(BAKED.sell[7].key)).not.toBeNull();
    expect(r.audio.bank.get(BAKED.sellRecord.key)).not.toBeNull();
    const sources: FakeBufferSource[] = [];
    const orig = r.fake.createBufferSource.bind(r.fake);
    r.fake.createBufferSource = () => {
      const s = orig();
      sources.push(s);
      return s;
    };
    const before = r.audio.engine.created;
    r.ctx.bus.emit('sell', { amount: 1, count: 10 });
    expect(r.audio.engine.created).toBe(before + 1);
    // The same payout as last time: no record, near the base pitch (one step down at most).
    expect(sources[0].playbackRate.value).toBeLessThanOrEqual(Math.pow(2, sfx.SELL_PITCH.baseSemis / 12) + 1e-9);
    r.step(2.5);
    const now = r.fake.currentTime;
    r.ctx.bus.emit('sell', { amount: 5000, count: 10 });
    expect(r.audio.engine.created).toBe(before + 3);
    const rate = Math.pow(2, 7 / 12);
    expect(sources[1].playbackRate.value).toBeCloseTo(rate, 9);
    expect(sources[2].playbackRate.value).toBeCloseTo(rate, 9);
    // The flourish starts with the pitched ka-ching.
    expect(sources[2].started - now).toBeCloseTo(sfx.SELL_KACHING_S / rate, 1);
  });

  it('live sells pitch their chimes too, and the first sells of a session are no record', () => {
    const r = rig();
    const first = oscsOf(r.fake, () => r.ctx.bus.emit('sell', { amount: 50, count: 6 }));
    expect(r.audio.engine.created).toBe(1);
    expect(first.some((o) => Math.abs(o.hz - midiHz(91 + sfx.SELL_PITCH.baseSemis)) < 1e-6)).toBe(true);
    r.step(2.5);
    r.ctx.bus.emit('sell', { amount: 5000, count: 6 }); // second sell: bigger, still no record
    expect(r.audio.engine.created).toBe(2);
    r.step(2.5);
    const big = oscsOf(r.fake, () => r.ctx.bus.emit('sell', { amount: 50000, count: 6 }));
    expect(r.audio.engine.created).toBe(4);
    expect(big.some((o) => Math.abs(o.hz - midiHz(91 + 7)) < 1e-6)).toBe(true);
  });

  it('a record needs two earlier sells and a payout 1.25x the session best', () => {
    const m = new sfx.SellMemory();
    m.note(100);
    m.note(200);
    expect(m.record).toBe(false); // second sell: never a record
    m.note(240);
    expect(m.record).toBe(false); // 1.2x the best 200 (the best is now 240)
    m.note(300);
    expect(m.record).toBe(true); // 1.25x the best 240
  });
});
