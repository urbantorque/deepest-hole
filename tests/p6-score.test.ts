// Roadmap Phase 6 (the Deep Score): music theory, the themes as data, and the conductor.
import { describe, expect, it } from 'vitest';
import { CONDUCTOR, Conductor, EV_GAIN, EV_NOTE, EventBuf, STEM_CUE, type ScoreEvent } from '../src/audio/score/conductor';
import { LAYER_PLACE, PLACES, THEMES, formBars, stepSeconds, stepsPerBar, type Part, type PlaceId } from '../src/audio/score/themes';
import { MOTIF_34, MOTIF_44, QUALITY, chordPcs, isChordTone, motifBeats, nearestRoot, pentMidi, quantize, snapToChord, voiceChord, type Chord } from '../src/audio/score/theory';
import { LAYER_MUSIC } from '../src/audio/singing';

function notes(buf: EventBuf): ScoreEvent[] {
  return buf.ev.slice(0, buf.n).filter((e) => e.kind === EV_NOTE);
}
function gains(buf: EventBuf): ScoreEvent[] {
  return buf.ev.slice(0, buf.n).filter((e) => e.kind === EV_GAIN);
}

/** Run a conductor from t0 to t1 in 50 ms frames with a 0.3 s lookahead; returns every event. */
function run(c: Conductor, t0: number, t1: number, each?: (t: number) => void): ScoreEvent[] {
  const all: ScoreEvent[] = [];
  const buf = new EventBuf();
  for (let t = t0; t < t1; t += 0.05) {
    each?.(t);
    buf.clear();
    c.fill(t, t + 0.3, buf);
    for (let i = 0; i < buf.n; i++) all.push({ ...buf.ev[i] });
  }
  return all;
}

describe('theory', () => {
  it('chord pitch classes and chord tones', () => {
    const c: Chord = { root: 9, q: 'min7', bars: 1 };
    expect(chordPcs(c, 60, [])).toEqual([9, 0, 4, 7]); // Am7 in C
    expect(isChordTone(64, [9, 0, 4, 7])).toBe(true);
    expect(isChordTone(62, [9, 0, 4, 7])).toBe(false);
  });

  it('snaps an ore note to the chord, upward first, within reach', () => {
    const am7 = [9, 0, 4, 7];
    expect(snapToChord(62, am7)).toBe(64); // D -> E (up 2)
    expect(snapToChord(65, am7)).toBe(67); // F -> G (up 2)
    expect(snapToChord(64, am7)).toBe(64); // already a chord tone
    expect(snapToChord(66, [0, 4, 7], 0, 1)).toBe(66); // nothing in reach: unchanged
  });

  it('the cadence resolves to the nearest root of the playing chord', () => {
    expect(nearestRoot(72, { root: 5, q: 'maj7', bars: 1 }, 60)).toBe(77); // F above C5 is nearer than F below? 77-72=5 vs 72-65=7
    expect(nearestRoot(72, { root: 9, q: 'min', bars: 1 }, 60)).toBe(69);
  });

  it('quantize lands on the next grid line only when it is close', () => {
    expect(quantize(1.02, 0, 0.15, 0.07)).toBeCloseTo(1.05, 9);
    expect(quantize(1.0, 0, 0.15, 0.04)).toBe(1.0); // next line 1.05 is 50 ms away
    expect(quantize(0.9, 0, 0.15, 0.07)).toBeCloseTo(0.9, 9); // on the grid already
  });

  it('voice leading moves as little as possible', () => {
    const prev = voiceChord({ root: 0, q: 'maj', bars: 1 }, 60, 62, 4, [], []);
    const next = voiceChord({ root: 5, q: 'maj', bars: 1 }, 60, 62, 4, prev, []);
    let moved = 0;
    for (let i = 0; i < 4; i++) moved += Math.abs(next[i] - prev[i]);
    expect(moved).toBeLessThanOrEqual(6);
    for (let i = 1; i < next.length; i++) expect(next[i]).toBeGreaterThan(next[i - 1]);
  });

  it('every chord quality starts on its root', () => {
    for (const iv of Object.values(QUALITY)) expect(iv[0]).toBe(0);
  });

  it('the motif asks then answers, in 4/4 and as a waltz', () => {
    expect(motifBeats(MOTIF_44)).toBe(32);
    expect(motifBeats(MOTIF_34)).toBe(48);
    // The answer ends on the tonic; the question does not.
    expect(MOTIF_44[MOTIF_44.length - 1][1]).toBe(0);
    expect(MOTIF_34[MOTIF_34.length - 1][1]).toBe(0);
    expect(pentMidi(60, 'major', -2)).toBe(55);
    expect(pentMidi(57, 'minor', 2)).toBe(62);
  });
});

describe('themes', () => {
  it('the seven layers keep the Singing Hole key and mode', () => {
    LAYER_PLACE.forEach((id, i) => {
      expect(THEMES[id].root).toBe(LAYER_MUSIC[i].root);
      expect(THEMES[id].mode).toBe(LAYER_MUSIC[i].mode);
    });
    expect(THEMES.lawn.root).toBe(THEMES.topsoil.root);
    expect(THEMES.gerald.root % 12).toBe(THEMES.void.root % 12);
  });

  it('Gerald waltz: two bars are one 4.5 s snore', () => {
    const t = THEMES.gerald;
    expect(t.meter).toBe(3);
    expect(2 * stepsPerBar(t) * stepSeconds(t)).toBeCloseTo(4.5, 9);
  });

  const patOf = (p: Part): string[] =>
    p.kind === 'bass' || p.kind === 'arp' || p.kind === 'counter' ? [...p.pats] : p.kind === 'drums' ? [...p.lines, ...(p.fill ?? [])].map((l) => l.pat) : [];

  for (const id of PLACES) {
    it(`${id}: patterns fit the bar, forms are A/B, the motif fits the sections`, () => {
      const t = THEMES[id];
      const spb = stepsPerBar(t);
      for (const stem of t.stems) for (const p of stem) for (const s of patOf(p)) expect(s.length, `${id} ${s}`).toBe(spb);
      expect(/^[AB]+$/.test(t.form)).toBe(true);
      // An A section is half the motif (scaled by the motif's stretch).
      const aBeats = t.A.reduce((n, c) => n + c.bars, 0) * t.meter;
      const motif = t.stems[3].find((p) => p.kind === 'motif');
      expect(motif).toBeTruthy();
      const stretch = motif && motif.kind === 'motif' ? motif.stretch ?? 1 : 1;
      expect(aBeats).toBe((motifBeats(t.meter === 3 ? MOTIF_34 : MOTIF_44) / 2) * stretch);
      expect(formBars(t)).toBeGreaterThan(8);
    });
  }
});

describe('conductor', () => {
  it('is silent until a place is asked for, then starts within a beat', () => {
    const c = new Conductor(7);
    const buf = new EventBuf();
    c.fill(0, 0.3, buf);
    expect(buf.n).toBe(0);
    c.request('topsoil');
    const ev = run(c, 0, 2);
    const first = notes({ ev, n: ev.length } as unknown as EventBuf)[0];
    expect(first.t).toBeLessThan(0.1);
  });

  it('is deterministic for a seed', () => {
    const a = new Conductor(42);
    const b = new Conductor(42);
    a.request('crystal');
    b.request('crystal');
    a.target = b.target = 3;
    expect(run(a, 0, 20)).toEqual(run(b, 0, 20));
  });

  it('level 0 plays only the Breath stem; level 3 plays all four', () => {
    for (const lvl of [0, 3]) {
      const c = new Conductor(3);
      c.request('basalt');
      c.target = lvl;
      const ev = run(c, 0, 25).filter((e) => e.kind === EV_NOTE && e.stem !== STEM_CUE);
      const stems = new Set(ev.map((e) => e.stem));
      expect([...stems].sort()).toEqual(lvl === 0 ? [0] : [0, 1, 2, 3]);
    }
  });

  it('levels change on bar lines only', () => {
    const c = new Conductor(5);
    c.request('topsoil');
    c.target = 0;
    const barS = stepsPerBar(THEMES.topsoil) * stepSeconds(THEMES.topsoil);
    const ev = run(c, 0, 10, (t) => {
      if (t > 1.0) c.target = 2;
    });
    const firstGroove = ev.find((e) => e.kind === EV_NOTE && e.stem === 2);
    expect(firstGroove).toBeTruthy();
    const start = ev.find((e) => e.kind === EV_NOTE)!.t;
    const bars = ((firstGroove as ScoreEvent).t - start) / barS;
    expect(Math.abs(bars - Math.round(bars))).toBeLessThan(0.05);
  });

  it('a new place starts on a downbeat of its own, on the other deck', () => {
    const c = new Conductor(9);
    c.request('topsoil');
    c.target = 1;
    let switched = -1;
    const ev = run(c, 0, 12, (t) => {
      if (t > 3.3 && switched < 0) {
        c.request('clay');
        switched = t;
      }
    });
    const clayNotes = ev.filter((e) => e.kind === EV_NOTE && e.deck === 1);
    expect(clayNotes.length).toBeGreaterThan(0);
    const t0 = Math.min(...clayNotes.map((e) => e.t));
    expect(t0 - switched).toBeLessThan(CONDUCTOR.maxWaitS + 0.35);
    // The old deck fades out when the new one starts.
    const fades = ev.filter((e) => e.kind === EV_GAIN && e.deck === 0 && e.level === 0 && e.t > switched);
    expect(fades.length).toBeGreaterThanOrEqual(4);
  });

  it('the rumble cue silences all but the pads and plays a heartbeat; escape resolves', () => {
    const c = new Conductor(11);
    c.request('stone');
    c.target = 3;
    const buf = new EventBuf();
    let on = false;
    let off = false;
    const ev: ScoreEvent[] = [];
    for (let t = 0; t < 14; t += 0.05) {
      buf.clear();
      if (t > 5 && !on) {
        c.setTension(true, t, buf);
        on = true;
      }
      if (t > 8 && !off) {
        c.setTension(false, t, buf, true);
        off = true;
      }
      c.fill(t, t + 0.3, buf);
      for (let i = 0; i < buf.n; i++) ev.push({ ...buf.ev[i] });
    }
    const during = ev.filter((e) => e.kind === EV_NOTE && e.t > 5.4 && e.t < 8);
    expect(during.every((e) => e.stem === 0 || e.stem === STEM_CUE)).toBe(true);
    expect(during.some((e) => e.inst === 'kick' && e.stem === STEM_CUE)).toBe(true);
    const resolve = ev.filter((e) => e.kind === EV_NOTE && e.stem === STEM_CUE && e.inst === 'celesta' && e.t >= 8);
    expect(resolve.length).toBeGreaterThanOrEqual(3);
    // The band is back after the escape.
    expect(ev.some((e) => e.kind === EV_NOTE && e.stem === 3 && e.t > 9)).toBe(true);
  });

  it("Gerald's waltz locks its downbeat to the snore", () => {
    const c = new Conductor(13);
    c.request('gerald');
    c.target = 1;
    const snore = 10.37; // a snore's loudest moment, off the grid
    const ev = run(c, 0, 30, (t) => {
      // Snores every 4.5 s from 10.37 s.
      if (t > 9) c.lock(snore + Math.round((t - snore) / 4.5) * 4.5);
    });
    const pads = ev.filter((e) => e.kind === EV_NOTE && e.inst === 'padString' && e.t > 22).map((e) => e.t);
    expect(pads.length).toBeGreaterThan(0);
    const err = (((pads[0] - snore) % 4.5) + 4.5) % 4.5;
    expect(Math.min(err, 4.5 - err)).toBeLessThan(0.03);
  });

  it('breathes after three minutes in one place', () => {
    const c = new Conductor(17);
    c.request('topsoil');
    c.target = 2;
    const ev = run(c, 0, 200);
    const late = ev.filter((e) => e.kind === EV_NOTE && e.t > 150 && e.stem === 1).map((e) => e.t).sort((a, b) => a - b);
    let gap = 0;
    for (let i = 1; i < late.length; i++) gap = Math.max(gap, late[i] - late[i - 1]);
    const barS = stepsPerBar(THEMES.topsoil) * stepSeconds(THEMES.topsoil);
    expect(gap).toBeGreaterThan(3 * barS);
  });

  it('the motif plays the whole tune at the Peak, in the theme key', () => {
    const c = new Conductor(19);
    c.request('crystal');
    c.target = 3;
    const ev = run(c, 0, 45).filter((e) => e.kind === EV_NOTE && e.stem === 3);
    expect(ev.length).toBeGreaterThanOrEqual(17);
    const pcs = new Set(ev.map((e) => (e.midi - THEMES.crystal.root + 120) % 12));
    for (const pc of pcs) expect([0, 2, 4, 7, 9]).toContain(pc);
  });

  it('the chord sounding now is known for snapping ore notes', () => {
    const c = new Conductor(23);
    c.request('lawn' as PlaceId);
    c.target = 2;
    run(c, 0, 3);
    const ch = c.chordAt(2.9);
    expect(ch).toBeTruthy();
    const grid = c.gridAt(2.9);
    expect(grid && grid.stepS).toBeCloseTo(stepSeconds(THEMES.lawn), 9);
  });
});

// ---- the runtime, the director and the Singing Hole sync (fake AudioContext) -----------------

import { createAudio, type AudioImpl } from '../src/audio/audio';
import { FakeAudioContext, fakeContextFactory, fakeOfflineFactory } from '../src/audio/dev/fakeAudio';
import { DRUMS, PLAYERS, sustains } from '../src/audio/score/players';
import { PITCH_BAKE, SCORE, SCORE_BANK_BYTES, ScoreRuntime } from '../src/audio/score/score';
import { SoundBank } from '../src/audio/bank';
import { DIRECTOR } from '../src/audio/score/director';
import { AudioEngine, BUS, PRIO } from '../src/audio/engine';
import type { Ctx } from '../src/core/context';
import { createTestCtx } from '../src/core/testing';
import type { InstId } from '../src/audio/score/themes';

interface ScoreRig {
  ctx: Ctx & { clock: import('../src/core/time').TestClock };
  audio: AudioImpl;
  fake: FakeAudioContext;
  step(s: number): void;
}

function scoreRig(): ScoreRig {
  const ctx = createTestCtx();
  const fake = new FakeAudioContext(8000);
  const gestures = new EventTarget();
  const audio = createAudio(ctx, { createContext: fakeContextFactory(fake), gestureTarget: gestures, visibility: null, createOffline: null, idle: null });
  ctx.audio = audio;
  audio.init();
  gestures.dispatchEvent(new Event('pointerdown'));
  return {
    ctx,
    audio,
    fake,
    step(s: number) {
      ctx.clock.advance(s);
      fake.advance(s);
      audio.update(s);
    },
  };
}

function runFor(r: ScoreRig, s: number): void {
  for (let t = 0; t < s; t += 1 / 30) r.step(1 / 30);
}

describe('players', () => {
  it('every instrument builds a sounding voice that ends', () => {
    const fake = new FakeAudioContext(44100);
    const e = new AudioEngine(fakeContextFactory(fake));
    expect(e.ensure()).toBe(true);
    void fake.resume();
    for (const id of Object.keys(PLAYERS) as InstId[]) {
      for (const lite of [false, true]) {
        const v = e.voice(BUS.music, PRIO.low, 0.1);
        expect(v, id).not.toBeNull();
        if (!v) continue;
        const before = fake.starts;
        PLAYERS[id](e, v, 220, 0.1, 0.8, 0.7, 0.5, lite);
        expect(fake.starts, `${id} starts a source`).toBeGreaterThan(before);
        expect(v.end, `${id} ends`).toBeGreaterThan(0.1);
        expect(v.end, `${id} is not endless`).toBeLessThan(0.1 + 0.8 + 3.5);
        if (sustains(id)) expect(v.end, `${id} holds its note`).toBeGreaterThanOrEqual(0.1 + 0.8);
        e.release(v, 0, 0.01);
        e.reclaim();
        fake.advance(0);
      }
    }
  });
});

describe('score runtime', () => {
  it('starts the lawn after the first gesture and schedules notes on its own budget', () => {
    const r = scoreRig();
    runFor(r, 4);
    const st = r.audio.stats().score;
    expect(st.place).toBe('lawn');
    expect(st.notes).toBeGreaterThan(10);
    expect(st.voices).toBeLessThanOrEqual(SCORE.maxVoices);
    // The effects' voices are untouched by the score.
    expect(r.audio.engine.playing()).toBe(0);
  });

  it('builds at most a few notes a frame in live play; the rest wait in time order', () => {
    const r = scoreRig();
    const score = r.audio.score;
    r.ctx.player.teleport(25, 100);
    // Peak in Stone: the busiest arrangement there.
    r.ctx.bus.emit('combo', { color: 0, mult: 5, step: 5 });
    runFor(r, 3);
    let worst = 0;
    let most = 0;
    const n0 = score.notes;
    for (let i = 0; i < 600; i++) {
      r.ctx.bus.emit('block:hit', { x: 25, y: 101, layer: 2, progress: 0.5, hp: 4 });
      const before = score.notes;
      r.step(1 / 60);
      worst = Math.max(worst, score.notes - before);
      most = Math.max(most, score.pendingNotes());
    }
    expect(score.notes - n0).toBeGreaterThan(40);
    expect(worst).toBeLessThanOrEqual(SCORE.notesPerFrame);
    expect(most).toBeLessThan(64);
    // A stand-in context is not live: the hall impulse was built at once.
    expect(score.hallPending()).toBe(false);
  });

  it('builds one note a frame and the rest in idle time when there is an idle scheduler', () => {
    const ctx = createTestCtx();
    const fake = new FakeAudioContext(8000);
    const gestures = new EventTarget();
    const queue: ((d: { didTimeout: boolean; timeRemaining(): number }) => void)[] = [];
    const audio = createAudio(ctx, {
      createContext: fakeContextFactory(fake),
      gestureTarget: gestures,
      visibility: null,
      createOffline: null,
      idle: (fn) => {
        queue.push(fn);
      },
    });
    ctx.audio = audio;
    audio.init();
    gestures.dispatchEvent(new Event('pointerdown'));
    let inFrames = 0;
    let inIdle = 0;
    let worst = 0;
    for (let i = 0; i < 360; i++) {
      const a = audio.score.notes;
      ctx.clock.advance(1 / 60);
      fake.advance(1 / 60);
      audio.update(1 / 60);
      inFrames += audio.score.notes - a;
      if (i > 30) worst = Math.max(worst, audio.score.notes - a);
      const b = audio.score.notes;
      for (const fn of queue.splice(0)) fn({ didTimeout: false, timeRemaining: () => 10 });
      inIdle += audio.score.notes - b;
    }
    expect(inIdle).toBeGreaterThan(20);
    // Each frame builds the one note due first; idle time builds the rest.
    expect(worst).toBeLessThanOrEqual(SCORE.notesPerFrame);
    expect(inIdle).toBeGreaterThan(inFrames);
  });

  it('spreads a chord start over the frames before it, even at 15 frames a second', () => {
    const r = scoreRig();
    const score = r.audio.score;
    r.ctx.player.teleport(25, 100);
    r.ctx.bus.emit('combo', { color: 0, mult: 5, step: 5 });
    const n0 = score.notes;
    const per: number[] = [];
    for (let i = 0; i < 150; i++) {
      r.ctx.bus.emit('block:hit', { x: 25, y: 101, layer: 2, progress: 0.5, hp: 4 });
      const before = score.notes;
      r.step(1 / 15);
      per.push(score.notes - before);
    }
    expect(score.notes - n0).toBeGreaterThan(60);
    // The opening starts SCORE.startS after the first frame, so its chord queues: 1-3 notes a frame
    // (it was every note of the chord in one frame).
    expect(per[0]).toBeLessThanOrEqual(2);
    expect(Math.max(...per)).toBeLessThanOrEqual(4);
  });

  it('warms the conductor and queues the drum bakes in idle time, before the first gesture', () => {
    const ctx = createTestCtx();
    const queue: ((d: { didTimeout: boolean; timeRemaining(): number }) => void)[] = [];
    const audio = createAudio(ctx, {
      createContext: fakeContextFactory(new FakeAudioContext(8000)),
      gestureTarget: new EventTarget(),
      visibility: null,
      createOffline: fakeOfflineFactory([]),
      idle: (fn) => {
        queue.push(fn);
      },
    });
    ctx.audio = audio;
    audio.init();
    audio.update(1 / 60);
    expect(audio.score.warmed).toBe(false);
    expect(queue.length).toBe(1);
    for (const fn of queue.splice(0)) fn({ didTimeout: false, timeRemaining: () => 10 });
    expect(audio.score.warmed).toBe(true);
    // A scratch conductor: nothing played, and the score has no place yet.
    expect(audio.score.notes).toBe(0);
    expect(audio.score.conductor.placeId).toBeNull();
  });

  it('bakes the plucked instruments per octave and replays them at pitch (one source a note)', async () => {
    const fake = new FakeAudioContext(8000);
    const e = new AudioEngine(fakeContextFactory(fake));
    expect(e.ensure()).toBe(true);
    void fake.resume();
    const bank = new SoundBank(fakeOfflineFactory([], 1), 8000, SCORE_BANK_BYTES);
    const s = new ScoreRuntime(e, bank);
    s.conductor.request('stone');
    s.conductor.target = 2;
    // First pass: everything live, the bakes are requested (only what played).
    let t = 0;
    for (; t < 8; t += 0.1) {
      fake.advance(0.1);
      s.tick(t);
    }
    expect(bank.pending).toBeGreaterThan(0);
    while (bank.pump()) {
      /* start them all */
    }
    await new Promise((res) => setTimeout(res, 0));
    const keys = [...(bank as unknown as { sounds: Map<string, unknown> }).sounds.keys()];
    const pitched = keys.filter((k) => !DRUMS.some((d) => k === `score:${d}`));
    expect(pitched.length).toBeGreaterThan(0);
    for (const k of pitched) expect(PITCH_BAKE.some((id) => k.startsWith(`score:${id}:`)), k).toBe(true);
    expect(bank.bytes).toBeLessThanOrEqual(SCORE_BANK_BYTES);
    // Second pass: Stone's felt arpeggio and celesta play from the bakes, within +-6 semitones.
    const firstSrc = fake.byKind.get('bufferSource') ?? 0;
    const rates: number[] = [];
    const orig = e.playBuffer.bind(e);
    e.playBuffer = (v, buf, t0, rate = 1, gain = 1) => {
      rates.push(rate);
      return orig(v, buf, t0, rate, gain);
    };
    for (; t < 16; t += 0.1) {
      fake.advance(0.1);
      s.tick(t);
    }
    expect((fake.byKind.get('bufferSource') ?? 0) - firstSrc).toBeGreaterThan(5);
    expect(rates.length).toBeGreaterThan(5);
    for (const r of rates) {
      expect(r).toBeGreaterThanOrEqual(Math.pow(2, -6 / 12) - 1e-9);
      expect(r).toBeLessThanOrEqual(Math.pow(2, 6 / 12) + 1e-9);
    }
  });

  it('drops queued notes that went stale (a mute, a stalled tab) instead of playing them in a burst', () => {
    const fake = new FakeAudioContext(8000);
    const e = new AudioEngine(fakeContextFactory(fake));
    expect(e.ensure()).toBe(true);
    void fake.resume();
    const s = new ScoreRuntime(e, null);
    s.conductor.request('stone');
    s.conductor.target = 3;
    // Four seconds queued, one note built.
    s.tick(0, 4, 1);
    const queued = s.pendingNotes();
    expect(queued).toBeGreaterThan(20);
    // The game comes back ten seconds later: everything queued is stale.
    fake.advance(10);
    const before = s.notes;
    s.tick(10, SCORE.lookaheadS, 1);
    expect(s.notes - before).toBeLessThan(queued / 2);
    // What still waits is new (it starts after now).
    expect(s.pendingNotes()).toBeLessThan(queued / 2);
  });

  it('follows the player down: Topsoil, then Stone, then Gerald and the Void', () => {
    const r = scoreRig();
    runFor(r, 1);
    r.ctx.player.teleport(25, 10);
    runFor(r, 4);
    expect(r.audio.stats().score.place).toBe('topsoil');
    r.ctx.player.teleport(25, 100);
    runFor(r, 4);
    expect(r.audio.stats().score.place).toBe('stone');
    r.ctx.player.teleport(25, 1005);
    runFor(r, 4);
    expect(r.audio.stats().score.place).toBe('gerald');
    r.ctx.player.teleport(25, 1100);
    runFor(r, 6);
    expect(r.audio.stats().score.place).toBe('void');
  });

  it('digging raises the level; idling steps it down one level per ~8 s', () => {
    const r = scoreRig();
    r.ctx.player.teleport(25, 100);
    runFor(r, 2);
    expect(r.audio.director.level).toBe(0);
    for (let i = 0; i < 2 * (DIRECTOR.grooveAfterS + 2); i++) {
      r.ctx.bus.emit('block:hit', { x: 25, y: 101, layer: 2, progress: 0.5, hp: 4 });
      runFor(r, 0.5);
    }
    expect(r.audio.director.level).toBe(2);
    runFor(r, DIRECTOR.stepDownS + 2);
    expect(r.audio.director.level).toBe(1);
    runFor(r, DIRECTOR.stepDownS + 1);
    expect(r.audio.director.level).toBe(0);
  });

  it('a x5 combo and Gold Rush reach the Peak', () => {
    const r = scoreRig();
    r.ctx.player.teleport(25, 400);
    runFor(r, 1);
    r.ctx.bus.emit('combo', { color: 0, mult: 5, step: 4 });
    runFor(r, 0.5);
    expect(r.audio.director.level).toBe(3);
  });

  it('the Music toggle silences only the score, is saved, and brings the drone back', () => {
    const r = scoreRig();
    let saves = 0;
    r.ctx.bus.on('save:request', () => saves++);
    r.ctx.player.teleport(25, 100);
    runFor(r, 3);
    expect(r.audio.musicOn).toBe(true);
    r.audio.setMusic(false);
    expect(r.ctx.state.musicOff).toBe(true);
    expect(saves).toBe(1);
    const n = r.audio.stats().score.notes;
    runFor(r, 3);
    expect(r.audio.stats().score.notes).toBe(n);
    expect(r.audio.stats().score.place).toBeNull();
    expect(r.audio.stats().droneLayer).toBe(2);
    r.audio.setMusic(true);
    runFor(r, 3);
    expect(r.audio.stats().score.notes).toBeGreaterThan(n);
    expect(r.audio.stats().droneLayer).toBe(-1);
  });

  it('a loaded save with music off keeps it off', () => {
    const r = scoreRig();
    r.ctx.state.musicOff = true;
    runFor(r, 2);
    expect(r.audio.stats().score.music).toBe(false);
    expect(r.audio.stats().score.notes).toBe(0);
  });

  it('plays nothing while muted', () => {
    const r = scoreRig();
    r.audio.setMuted(true);
    runFor(r, 3);
    expect(r.audio.stats().score.notes).toBe(0);
  });

  it('the lighter mix on a slow device keeps to a smaller voice budget', () => {
    const r = scoreRig();
    r.ctx.render.stats = () => ({ drawCalls: 0, triangles: 0, dpr: 1, chunks: 0, lowPower: true });
    r.ctx.player.teleport(25, 400);
    r.ctx.bus.emit('combo', { color: 0, mult: 5, step: 4 });
    let max = 0;
    for (let t = 0; t < 6; t += 1 / 30) {
      r.step(1 / 30);
      const v = r.audio.stats().score.voices;
      if (v > max) max = v;
    }
    expect(r.audio.stats().score.lite).toBe(true);
    expect(max).toBeLessThanOrEqual(SCORE.liteVoices);
  });

  it('ore notes snap to the playing chord and land on its 16ths when close', () => {
    const r = scoreRig();
    r.ctx.player.teleport(25, 100);
    runFor(r, 3);
    const c = r.audio.score.conductor;
    const before = r.fake.oscs.length;
    r.ctx.bus.emit('ore:collected', { x: 25, y: 101, rarity: 0, mutation: 0, goldRush: false, value: 1, layer: 2 });
    const made = r.fake.oscs.slice(before);
    expect(made.length).toBeGreaterThan(0);
    const start = made[0].started;
    const h = c.chordAt(start);
    expect(h).not.toBeNull();
    // The note's pitch class is a chord tone (or had none within reach).
    const hz = made[0].frequency.events[0]?.value ?? made[0].frequency.value;
    const midi = Math.round(69 + 12 * Math.log2(hz / 440));
    const pcs = chordPcs(h!.chord, h!.root, []);
    const within = [0, 1, 2, -1].some((d) => isChordTone(midi + d, pcs));
    if (within) expect(isChordTone(midi, pcs)).toBe(true);
    // Its start is on the grid, or it was too far from the next line to wait.
    const g = c.gridAt(start)!;
    const k = (start - g.origin) / g.stepS;
    const onGrid = Math.abs(k - Math.round(k)) < 1e-6;
    expect(onGrid || start - r.fake.currentTime < 0.07).toBe(true);
  });

  it('the rumble drops to the heartbeat and a cave-in plays the tuba', () => {
    const r = scoreRig();
    r.ctx.player.teleport(25, 100);
    runFor(r, 3);
    r.ctx.bus.emit('rumble:start', { warnS: 3 });
    expect(r.audio.score.conductor.tension).toBe(true);
    const n = r.audio.stats().score.notes;
    r.ctx.bus.emit('cavein', { backpackValue: 10, guard: false });
    expect(r.audio.score.conductor.tension).toBe(false);
    expect(r.audio.stats().score.notes).toBeGreaterThanOrEqual(n + 4);
  });

  it('a lift ride keeps the old place under its riser and lands on the new one', () => {
    const r = scoreRig();
    r.ctx.player.teleport(25, 100);
    runFor(r, 3);
    expect(r.audio.stats().score.place).toBe('stone');
    r.ctx.bus.emit('lift:rideStart', { dir: 'up', durationS: 4, toRow: -1 });
    r.ctx.bus.emit('lift:arrived', { where: 'surface', depth: 0 });
    r.ctx.player.teleport(25, -1);
    runFor(r, 4);
    expect(r.audio.stats().score.place).toBe('lawn');
  });
});

import { harness } from '../src/ui/dev/harness';
import { isShown } from '../src/ui/dev/fakeDom';
import { en } from '../src/ui/i18n/en';
import { noopAudio } from '../src/core/testing';

describe('the Music button', () => {
  it('sits on the HUD, flips the Music toggle and says so', () => {
    let on = true;
    const s = harness({
      configure: (ctx) => {
        ctx.audio = {
          ...noopAudio(),
          get musicOn() {
            return on;
          },
          setMusic: (v: boolean) => {
            on = v;
          },
        };
      },
    });
    s.frames(0.2);
    const btn = s.tid('music-button')!;
    expect(btn).not.toBeNull();
    expect(isShown(btn)).toBe(true);
    expect(btn.getAttribute('aria-label')).toBe(en['hud.music.on']);
    expect(btn.getAttribute('aria-pressed')).toBe('false');
    btn.click();
    s.frames(0.2);
    expect(on).toBe(false);
    expect(btn.getAttribute('aria-label')).toBe(en['hud.music.off']);
    expect(btn.getAttribute('aria-pressed')).toBe('true');
    btn.click();
    expect(on).toBe(true);
  });
});
