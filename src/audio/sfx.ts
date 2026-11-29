/**
 * Lane D. Every sound effect (SPEC §14): WebAudio synthesis only, one voice per sound event.
 * Levels are kept soft (dig hits quiet, nothing harsh); the master compressor/limiter in
 * engine.ts catches pile-ups. Each function returns the voice (or null when silent/unavailable)
 * so long sounds (rumble, lift hum, Wendy, fuse hiss) can be faded out early.
 */
import { LAYER, SPECIAL, type EventKind } from '../core/ids';
import { BUS, ENGINE, PRIO, perc, swell, type AudioEngine, type Voice } from './engine';
import { chime, coin, horn, loudness, playNote, sparkle } from './instruments';
import { LAYER_MUSIC, midiHz, musicOf, stepMidi } from './singing';

const FLOOR = ENGINE.floor;

function out(v: Voice): GainNode {
  return v.out as GainNode;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function layerIdx(layer: number): number {
  return layer < 0 ? 0 : layer > 6 ? 6 : layer | 0;
}

/** Low-frequency modulation of `param` (tremolo, vibrato, rattle). */
function lfo(e: AudioEngine, v: Voice, type: OscillatorType, rate: number, depth: number, param: AudioParam, t0: number, t1: number): void {
  const ac = e.ac as AudioContext;
  const d = ac.createGain();
  d.gain.value = depth;
  d.connect(param);
  e.osc(v, type, rate, t0, t1, d);
}

/**
 * Unity-gain stage into `dest` whose gain wobbles by +-depth. Put it BEFORE the envelope gain so
 * the wobble scales with the envelope and dies with it.
 */
function tremolo(e: AudioEngine, v: Voice, dest: AudioNode, type: OscillatorType, rate: number, depth: number, t0: number, t1: number): GainNode {
  const g = e.gain(dest, 1);
  lfo(e, v, type, rate, depth, g.gain, t0, t1);
  return g;
}

/** Small random variation, deterministic (own PRNG: never touches gameplay rolls). */
export function jitter(e: AudioEngine, amount: number): number {
  return 1 - amount + e.rng.next() * amount * 2;
}

// ---- digging ----------------------------------------------------------------------------

/** Per layer: dig-hit band centre (soft earth thuds low, stone clinks, crystal rings high). */
const HIT_HZ: readonly number[] = [380, 520, 1500, 1100, 2600, 850, 1700];
const HIT_Q: readonly number[] = [1.5, 2, 3, 2.6, 4, 2.2, 1.4];
const BREAK_LP: readonly number[] = [900, 1100, 2600, 2000, 3800, 1800, 2400];

/** Dig-hit pitch factor for hardness and break progress (baked hits replay at this playback rate). */
export function digHitRate(hardness: number, progress: number): number {
  const hard = 1 + 0.12 * Math.log2(hardness > 1 ? hardness : 1);
  return hard * (1 + 0.25 * clamp(progress, 0, 1));
}

/**
 * Dig hit ('block:hit'): filtered noise, pitch by layer and hardness, a little higher as the block
 * gives. `jit` false renders the plain recipe (the baked version; audio.ts adds the jitter as rate).
 */
export function digHit(e: AudioEngine, layer: number, hardness: number, progress: number, jit = true): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.hit, e.t0());
  if (!v) return null;
  const t = v.start;
  const L = layerIdx(layer);
  const j = jit ? jitter(e, 0.06) : 1;
  const hz = HIT_HZ[L] * digHitRate(hardness, progress) * j;
  e.burst(v, t, 'bandpass', hz, HIT_Q[L], 0.001, 0.13, 0.05);
  if (L <= LAYER.Clay) e.tone(v, 'sine', 150 * j, t, 0.002, 0.07, 0.05, undefined, 90, 0.05);
  else e.tone(v, 'triangle', hz, t, 0.001, 0.022 * loudness(hz), 0.035);
  return v;
}

/** Glassy shatter (crystal, frost geode) instead of crunch + thump. */
export function breakShatters(special: number): boolean {
  return special === SPECIAL.Crystal || special === SPECIAL.Frost;
}

/** Block break ('block:broken'): crunch + thump; glassy shatter for crystals and frost geodes. */
export function blockBreak(e: AudioEngine, layer: number, special: number, volume: number, jit = true): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.low, e.t0());
  if (!v) return null;
  const t = v.start;
  const L = layerIdx(layer);
  const j = jit ? jitter(e, 0.08) : 1;
  const lp = BREAK_LP[L] * j;
  e.burst(v, t, 'lowpass', lp, 0.9, 0.002, 0.22 * volume, 0.14, undefined, lp * 0.35);
  e.tone(v, 'sine', 150 * j, t, 0.002, 0.18 * volume, 0.12, undefined, 60, 0.1);
  if (breakShatters(special)) {
    e.burst(v, t, 'highpass', 3500, 0.8, 0.001, 0.1 * volume, 0.22);
    for (let i = 0; i < 3; i++) e.tone(v, 'sine', 2600 + e.rng.next() * 1800, t + 0.02 + i * 0.03, 0.001, 0.035 * volume, 0.12);
  } else if (L >= LAYER.Stone) {
    e.burst(v, t + 0.04, 'bandpass', 1200 * j, 1.6, 0.001, 0.07 * volume, 0.06);
  }
  return v;
}

// ---- economy ----------------------------------------------------------------------------

/** Sell: coin ticks while the counter counts up (~0.7 s), then a cash-register ka-ching. */
export function sell(e: AudioEngine, count: number): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.high, e.t0());
  if (!v) return null;
  const t = v.start;
  const n = clamp(Math.round(count), 3, 12);
  for (let i = 0; i < n; i++) coin(e, v, 1300 + (700 * i) / (n - 1), t + (i * 0.62) / n, 0.045);
  chime(e, v, 91, t + 0.7, 0.16, 0.6);
  chime(e, v, 96, t + 0.76, 0.12, 0.7);
  e.burst(v, t + 0.7, 'highpass', 5000, 0.7, 0.002, 0.05, 0.25);
  return v;
}

/** Coin income (chest, overtake bonus, duplicate find, offline collect...). */
export function coinsGained(e: AudioEngine): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.mid, e.t0());
  if (!v) return null;
  coin(e, v, 2093, v.start, 0.07);
  coin(e, v, 2637, v.start + 0.07, 0.06);
  return v;
}

/** Coin shower ('pot:burst', 'room:chest'), optionally with a ceramic crack first. */
export function coinShower(e: AudioEngine, coins: number, crack: boolean): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.mid, e.t0());
  if (!v) return null;
  const t = v.start;
  if (crack) {
    e.burst(v, t, 'bandpass', 1900, 3, 0.001, 0.26, 0.08);
    e.tone(v, 'triangle', 330, t, 0.001, 0.16, 0.07, undefined, 200, 0.06);
  }
  const n = clamp(4 + Math.round(Math.log2((coins > 0 ? coins : 0) + 1)), 5, 12);
  for (let i = 0; i < n; i++) coin(e, v, 1900 + e.rng.next() * 800, t + 0.05 + e.rng.next() * 0.55, 0.045 + e.rng.next() * 0.03);
  return v;
}

const PURCHASE_NOTES: readonly number[] = [72, 76, 79, 84];

/** Purchase: bright rising arpeggio with a sparkle on top. */
export function purchase(e: AudioEngine): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.high, e.t0());
  if (!v) return null;
  const t = v.start;
  for (let i = 0; i < PURCHASE_NOTES.length; i++) {
    playNote(e, v, 'marimba', PURCHASE_NOTES[i], t + i * 0.075, 0.55);
    chime(e, v, PURCHASE_NOTES[i] + 12, t + i * 0.075, 0.06, 0.3);
  }
  sparkle(e, v, 72, 3, t + 0.3, 0.7);
  return v;
}

/** Backpack full: two soft descending blips. */
export function backpackFull(e: AudioEngine): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.mid, e.t0());
  if (!v) return null;
  const lp = e.filter('lowpass', 2200, 0.7, out(v));
  e.tone(v, 'square', 659, v.start, 0.002, 0.06, 0.09, lp);
  e.tone(v, 'square', 523, v.start + 0.11, 0.002, 0.06, 0.12, lp);
  return v;
}

/** UI panel open/close click. */
export function uiClick(e: AudioEngine, open: boolean): Voice | null {
  const v = e.voice(BUS.ui, PRIO.low, e.t0());
  if (!v) return null;
  e.tone(v, 'sine', open ? 700 : 900, v.start, 0.001, 0.1, 0.06, undefined, open ? 1150 : 560, 0.05);
  e.burst(v, v.start, 'highpass', 3000, 0.7, 0.0005, 0.03, 0.012);
  return v;
}

/** Reward granted after a rewarded ad: shimmer + chord. */
export function reward(e: AudioEngine): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.sting, e.t0());
  if (!v) return null;
  const t = v.start;
  chime(e, v, 79, t, 0.12, 0.9);
  chime(e, v, 84, t + 0.06, 0.12, 0.9);
  chime(e, v, 88, t + 0.12, 0.12, 1.0);
  sparkle(e, v, 72, 6, t + 0.15, 0.9);
  return v;
}

// ---- pets -------------------------------------------------------------------------------

/** Hatch overlay timings (src/ui/panels/hatch.ts): wobble until 1.1 s, crack, reveal at 1.75 s. */
export const HATCH = { crackAt: 1.1, revealAt: 1.75 } as const;

/** Egg wobble taps, the crack and the burst ('hatch:start'). */
export function eggCrack(e: AudioEngine): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.high, e.t0());
  if (!v) return null;
  const t = v.start;
  for (let i = 0; i < 4; i++) {
    const tk = t + 0.22 + i * 0.25;
    e.tone(v, 'sine', 520 + i * 40, tk, 0.002, 0.07 + 0.03 * i, 0.05);
    e.burst(v, tk, 'bandpass', 2200, 2, 0.001, 0.05 + 0.02 * i, 0.02);
  }
  const c = t + HATCH.crackAt;
  e.burst(v, c, 'highpass', 1800, 0.8, 0.001, 0.22, 0.09);
  for (let k = 0; k < 4; k++) e.burst(v, c + 0.02 + k * 0.025, 'bandpass', 3000 + k * 300, 2, 0.001, 0.08, 0.015);
  const p = t + HATCH.revealAt - 0.03;
  e.burst(v, p, 'lowpass', 2400, 0.8, 0.002, 0.3, 0.16, undefined, 400);
  e.tone(v, 'sine', 520, p, 0.002, 0.2, 0.15, undefined, 160, 0.12);
  return v;
}

/** Hatch fanfare at the reveal; grander for rarer pets (0..4). */
export function hatchFanfare(e: AudioEngine, rarity: number, delayS: number): Voice | null {
  const v = e.voice(BUS.music, PRIO.sting, e.t0() + delayS);
  if (!v) return null;
  const t = v.start;
  const r = clamp(Math.floor(rarity), 0, 4);
  const notes = 4 + (r >= 2 ? 1 : 0) + (r >= 3 ? 1 : 0) + (r >= 4 ? 1 : 0);
  for (let i = 0; i < notes; i++) {
    const m = FANFARE[i];
    horn(e, v, m, t + i * 0.09, 0.65 + 0.05 * r, i === notes - 1 ? 0.45 : 0.04);
  }
  chime(e, v, FANFARE[notes - 1] + 12, t + (notes - 1) * 0.09, 0.08, 0.8);
  sparkle(e, v, 84, 2 + 2 * r, t + 0.35, 0.8);
  return v;
}
const FANFARE: readonly number[] = [72, 76, 79, 84, 88, 91, 96];

// ---- hazard -----------------------------------------------------------------------------

/** Rumble warning ('rumble:start'): shaking low roar with dust crackle for warnS. */
export function rumble(e: AudioEngine, warnS: number): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.sting, e.t0());
  if (!v) return null;
  const t = v.start;
  const w = clamp(warnS, 0.5, 6);
  const end = t + w + 0.5;
  const g = e.gain(out(v), 0);
  g.gain.setValueAtTime(FLOOR, t);
  g.gain.linearRampToValueAtTime(0.32, t + 0.35);
  g.gain.linearRampToValueAtTime(0.5, t + w * 0.9);
  g.gain.exponentialRampToValueAtTime(FLOOR, end);
  const tr = tremolo(e, v, g, 'sine', 7.5, 0.35, t, end);
  e.noise(v, t, end, e.filter('lowpass', 380, 0.9, tr), true);
  const sub = e.gain(tr, 0.5);
  e.osc(v, 'sine', 55, t, end, sub);
  e.osc(v, 'triangle', 110, t, end, e.gain(sub, 0.35));
  for (let i = 0; i < 7; i++) e.burst(v, t + 0.2 + e.rng.next() * (w - 0.2), 'bandpass', 2500 + e.rng.next() * 1500, 2, 0.001, 0.05, 0.03);
  return v;
}

/** Near miss ('rumble:escaped'): whoosh + a relieved two-note "phew". */
export function nearMiss(e: AudioEngine): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.sting, e.t0());
  if (!v) return null;
  const t = v.start;
  e.burst(v, t, 'bandpass', 2800, 1.1, 0.09, 0.32, 0.5, undefined, 320);
  playNote(e, v, 'marimba', 67, t + 0.42, 0.45);
  playNote(e, v, 'marimba', 72, t + 0.56, 0.5);
  return v;
}

/** Cave-in ('cavein'): a heavy thud and falling rubble, or a shield clang when a Guard pet takes it. */
export function caveIn(e: AudioEngine, guard: boolean): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.sting, e.t0());
  if (!v) return null;
  const t = v.start;
  if (guard) {
    e.tone(v, 'sine', 523, t, 0.001, 0.18, 1.0);
    e.tone(v, 'sine', 1310, t, 0.001, 0.08, 0.6);
    e.tone(v, 'sine', 2240, t, 0.001, 0.05, 0.4);
    e.tone(v, 'sine', 120, t, 0.002, 0.25, 0.25, undefined, 60, 0.2);
    sparkle(e, v, 76, 4, t + 0.2, 0.7);
    return v;
  }
  e.tone(v, 'sine', 75, t, 0.003, 0.6, 0.9, undefined, 30, 0.4);
  e.tone(v, 'triangle', 130, t, 0.002, 0.3, 0.4, undefined, 60, 0.3);
  e.burst(v, t, 'lowpass', 700, 0.8, 0.004, 0.5, 1.1, undefined, 120, true);
  for (let i = 0; i < 8; i++) e.burst(v, t + 0.08 + i * 0.1 + e.rng.next() * 0.05, 'bandpass', 1500 + e.rng.next() * 1500, 1.8, 0.001, 0.09 - i * 0.008, 0.04);
  return v;
}

// ---- events, layers, discoveries ---------------------------------------------------------

/** Event stings ('event:start'), one per kind. */
export function eventSting(e: AudioEngine, kind: EventKind): Voice | null {
  const v = e.voice(BUS.music, PRIO.sting, e.t0());
  if (!v) return null;
  const t = v.start;
  if (kind === 'goldRush') {
    horn(e, v, 67, t, 0.7, 0.04);
    horn(e, v, 72, t + 0.1, 0.7, 0.04);
    horn(e, v, 76, t + 0.2, 0.7, 0.04);
    horn(e, v, 79, t + 0.3, 0.8, 0.5);
    for (let i = 0; i < 6; i++) coin(e, v, 2000 + e.rng.next() * 1000, t + 0.35 + i * 0.08, 0.05);
  } else if (kind === 'crystalRain') {
    const m = LAYER_MUSIC[LAYER.Crystal];
    for (let i = 0; i < 10; i++) chime(e, v, stepMidi(m, 14 - i), t + i * 0.085, 0.12 - i * 0.006, 0.6);
  } else {
    // Worm Migration: two wobbly "bwoops" and a happy wiggle.
    for (let k = 0; k < 2; k++) {
      const tk = t + k * 0.38;
      const g = e.gain(out(v), 0);
      const end = perc(g.gain, tk, 0.02, 0.28, 0.4);
      const o = e.osc(v, 'sine', k === 0 ? 160 : 210, tk, end, g);
      o.frequency.exponentialRampToValueAtTime(k === 0 ? 240 : 150, tk + 0.3);
      lfo(e, v, 'sine', 7, 18, o.frequency, tk, end);
      e.osc(v, 'triangle', k === 0 ? 320 : 420, tk, end, e.gain(g, 0.2));
    }
    playNote(e, v, 'marimba', 72, t + 0.8, 0.45);
    playNote(e, v, 'marimba', 76, t + 0.9, 0.45);
    playNote(e, v, 'marimba', 79, t + 1.0, 0.5);
  }
  return v;
}

/** First entry into a layer ('layer:entered' first): a short motif in the layer's key and timbre. */
export function layerSting(e: AudioEngine, layer: number): Voice | null {
  const v = e.voice(BUS.music, PRIO.sting, e.t0());
  if (!v) return null;
  const t = v.start;
  const m = musicOf(layer);
  playNote(e, v, m.timbre, stepMidi(m, -5), t, 0.4);
  playNote(e, v, m.timbre, stepMidi(m, 0), t, 0.6);
  playNote(e, v, m.timbre, stepMidi(m, 3), t + 0.17, 0.65);
  playNote(e, v, m.timbre, stepMidi(m, 5), t + 0.34, 0.75);
  sparkle(e, v, stepMidi(m, 5), 3, t + 0.4, 0.7);
  return v;
}

/** Buried Room discovered: a harp-like glissando into a soft chord. */
export function roomSting(e: AudioEngine, layer: number): Voice | null {
  const v = e.voice(BUS.music, PRIO.sting, e.t0());
  if (!v) return null;
  const t = v.start;
  const m = musicOf(layer);
  for (let i = 0; i < 8; i++) playNote(e, v, 'pluck', stepMidi(m, i), t + i * 0.045, 0.4 + i * 0.03);
  playNote(e, v, 'pad', stepMidi(m, 5), t + 0.42, 0.7);
  playNote(e, v, 'pad', stepMidi(m, 7), t + 0.42, 0.6);
  playNote(e, v, 'pad', stepMidi(m, 8), t + 0.42, 0.6);
  sparkle(e, v, stepMidi(m, 5), 4, t + 0.5, 0.6);
  return v;
}

/** Weird Find chime ('find:found'); a shorter falling pair plus a coin for duplicates. */
export function findChime(e: AudioEngine, duplicate: boolean): Voice | null {
  const v = e.voice(BUS.music, PRIO.sting, e.t0());
  if (!v) return null;
  const t = v.start;
  if (duplicate) {
    chime(e, v, 88, t, 0.12, 0.5);
    chime(e, v, 84, t + 0.1, 0.12, 0.6);
    coin(e, v, 2093, t + 0.22, 0.06);
    return v;
  }
  chime(e, v, 79, t, 0.13, 0.8);
  chime(e, v, 84, t + 0.11, 0.13, 0.9);
  chime(e, v, 88, t + 0.22, 0.14, 1.1);
  sparkle(e, v, 88, 3, t + 0.3, 0.6);
  return v;
}

/** Fossil piece ("bone xylophone"), or the full-skeleton fanfare when a set completes. */
export function fossil(e: AudioEngine, setComplete: boolean): Voice | null {
  const v = e.voice(BUS.music, PRIO.sting, e.t0());
  if (!v) return null;
  const t = v.start;
  if (setComplete) {
    for (let i = 0; i < 7; i++) horn(e, v, SET_FANFARE[i], t + i * 0.1, 0.7, i === 6 ? 0.6 : 0.04);
    sparkle(e, v, 84, 7, t + 0.65, 0.9);
    return v;
  }
  playNote(e, v, 'marimba', 60, t, 0.5);
  playNote(e, v, 'marimba', 67, t + 0.1, 0.55);
  playNote(e, v, 'marimba', 72, t + 0.2, 0.6);
  chime(e, v, 84, t + 0.3, 0.09, 0.7);
  return v;
}
const SET_FANFARE: readonly number[] = [60, 64, 67, 72, 76, 79, 84];

/** Fossil Egg found in the rock: warm amber chime. */
export function eggFound(e: AudioEngine): Voice | null {
  const v = e.voice(BUS.music, PRIO.high, e.t0());
  if (!v) return null;
  playNote(e, v, 'marimba', 72, v.start, 0.5);
  playNote(e, v, 'marimba', 79, v.start + 0.1, 0.55);
  chime(e, v, 84, v.start + 0.2, 0.1, 0.8);
  return v;
}

/** Hole Grade / certificate stamp thump (after `delayS`), with a small flourish by grade. */
export function stamp(e: AudioEngine, delayS: number, grade: string | null): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.high, e.t0() + delayS);
  if (!v) return null;
  const t = v.start;
  e.tone(v, 'sine', 170, t, 0.002, 0.42, 0.14, undefined, 55, 0.12);
  e.burst(v, t, 'lowpass', 1400, 0.7, 0.001, 0.3, 0.07);
  e.burst(v, t + 0.005, 'bandpass', 3200, 1, 0.001, 0.06, 0.03);
  if (grade === 'S') {
    chime(e, v, 84, t + 0.18, 0.12, 0.8);
    chime(e, v, 88, t + 0.26, 0.12, 0.9);
    sparkle(e, v, 84, 5, t + 0.3, 0.8);
  } else if (grade === 'A') {
    playNote(e, v, 'marimba', 79, t + 0.18, 0.45);
    playNote(e, v, 'marimba', 84, t + 0.3, 0.5);
  } else if (grade === 'D') {
    e.tone(v, 'triangle', 220, t + 0.2, 0.01, 0.08, 0.4, undefined, 150, 0.35);
  }
  return v;
}

/** Hole Certificate ('certificate'): fanfare, then the stamp. */
export function certificate(e: AudioEngine): Voice | null {
  const v = e.voice(BUS.music, PRIO.sting, e.t0());
  if (!v) return null;
  const t = v.start;
  for (let i = 0; i < PURCHASE_NOTES.length; i++) horn(e, v, PURCHASE_NOTES[i], t + i * 0.1, 0.7, i === 3 ? 0.5 : 0.04);
  sparkle(e, v, 84, 5, t + 0.45, 0.8);
  return v;
}

/** Overtake: up for passing a crew, a soft fall for being passed. */
export function overtake(e: AudioEngine, byPlayer: boolean): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.mid, e.t0());
  if (!v) return null;
  if (byPlayer) {
    playNote(e, v, 'marimba', 79, v.start, 0.5);
    playNote(e, v, 'marimba', 84, v.start + 0.1, 0.55);
    sparkle(e, v, 84, 2, v.start + 0.15, 0.6);
  } else {
    playNote(e, v, 'marimba', 76, v.start, 0.35);
    playNote(e, v, 'marimba', 72, v.start + 0.14, 0.32);
  }
  return v;
}

// ---- signature mechanics -------------------------------------------------------------------

/** Gas fuse hiss ('gas:fuse'): sizzling, rising for fuseS. */
export function gasFuse(e: AudioEngine, fuseS: number): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.mid, e.t0());
  if (!v) return null;
  const t = v.start;
  const f = clamp(fuseS, 0.2, 4);
  const g = e.gain(out(v), 0);
  g.gain.setValueAtTime(FLOOR, t);
  g.gain.linearRampToValueAtTime(0.08, t + 0.06);
  g.gain.linearRampToValueAtTime(0.15, t + f);
  g.gain.exponentialRampToValueAtTime(FLOOR, t + f + 0.05);
  const tr = tremolo(e, v, g, 'square', 17, 0.3, t, t + f + 0.05);
  const bp = e.filter('bandpass', 3000, 0.9, tr);
  bp.frequency.setValueAtTime(3000, t);
  bp.frequency.exponentialRampToValueAtTime(5500, t + f);
  e.noise(v, t, t + f + 0.05, bp);
  return v;
}

/** Gas blast ('gas:blast'): a comic "poof". */
export function gasPoof(e: AudioEngine): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.high, e.t0());
  if (!v) return null;
  const t = v.start;
  e.burst(v, t, 'lowpass', 2600, 0.8, 0.004, 0.42, 0.32, undefined, 260);
  e.tone(v, 'sine', 230, t, 0.004, 0.32, 0.22, undefined, 70, 0.18);
  e.tone(v, 'triangle', 460, t, 0.002, 0.08, 0.08, undefined, 140, 0.08);
  e.tone(v, 'sine', 900, t + 0.03, 0.002, 0.04, 0.05, undefined, 1400, 0.04);
  return v;
}

/** Fault-line ripple tick ('fault:ripple'): each cell rings one step higher in Stone's key. */
export function faultTick(e: AudioEngine, index: number): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.mid, e.t0());
  if (!v) return null;
  const t = v.start;
  const i = clamp(index, 0, 9);
  const hz = midiHz(stepMidi(LAYER_MUSIC[LAYER.Stone], 5 + i));
  e.tone(v, 'triangle', hz, t, 0.001, 0.06 * loudness(hz), 0.08);
  e.burst(v, t, 'bandpass', 1100 + i * 90, 1.8, 0.001, 0.08, 0.05);
  return v;
}

/** Fault-line chain start ('fault:chain'): a rolling crumble along the line. */
export function faultCrumble(e: AudioEngine, cells: number): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.mid, e.t0());
  if (!v) return null;
  const t = v.start;
  const d = 0.25 + clamp(cells, 1, 12) * 0.05;
  const g = e.gain(out(v), 0);
  const end = swell(g.gain, t, 0.03, 0.2, d, 0.25);
  const lp = e.filter('lowpass', 700, 0.8, g);
  lp.frequency.setValueAtTime(700, t);
  lp.frequency.exponentialRampToValueAtTime(260, end);
  e.noise(v, t, end, lp, true);
  return v;
}

/** Worm Boost ('worm:boost'): a cheerful rising "wheee" and three bright pings. */
export function wormBoost(e: AudioEngine): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.high, e.t0());
  if (!v) return null;
  const t = v.start;
  const g = e.gain(out(v), 0);
  const end = perc(g.gain, t, 0.01, 0.2, 0.32);
  const o = e.osc(v, 'sine', 330, t, end, g);
  o.frequency.exponentialRampToValueAtTime(880, t + 0.22);
  lfo(e, v, 'sine', 9, 25, o.frequency, t, end);
  chime(e, v, 84, t + 0.2, 0.08, 0.25);
  chime(e, v, 88, t + 0.26, 0.08, 0.25);
  chime(e, v, 91, t + 0.32, 0.08, 0.3);
  return v;
}

/** Magma heat full ('heat:full'): a hot sizzle and a low warning. */
export function heatFull(e: AudioEngine): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.high, e.t0());
  if (!v) return null;
  const t = v.start;
  e.burst(v, t, 'highpass', 3500, 0.7, 0.02, 0.1, 0.5);
  const lp = e.filter('lowpass', 600, 1, out(v));
  e.tone(v, 'sawtooth', 110, t, 0.02, 0.08, 0.4, lp, 80, 0.35);
  return v;
}

/** Cooled by a frost geode ('heat:cooled' by frost): icy falling chimes and a soft "fsss". */
export function frostCool(e: AudioEngine): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.high, e.t0());
  if (!v) return null;
  const t = v.start;
  const m = LAYER_MUSIC[LAYER.Crystal];
  for (let i = 0; i < 4; i++) chime(e, v, stepMidi(m, 10 - i), t + i * 0.08, 0.08, 0.5);
  e.burst(v, t, 'highpass', 4000, 0.7, 0.05, 0.07, 0.45);
  return v;
}

/** Void phase block refused the pick ('phase:blocked'). */
export function phaseBonk(e: AudioEngine): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.low, e.t0());
  if (!v) return null;
  e.tone(v, 'sine', 220, v.start, 0.002, 0.12, 0.09, undefined, 130, 0.08);
  e.tone(v, 'triangle', 440, v.start, 0.001, 0.03, 0.05);
  return v;
}

/** Void float step ('void:float'): a soft airy puff. */
export function voidFloat(e: AudioEngine): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.low, e.t0());
  if (!v) return null;
  e.burst(v, v.start, 'bandpass', 700, 1.2, 0.03, 0.05, 0.18, undefined, 1400);
  return v;
}

// ---- lift -------------------------------------------------------------------------------

/** Lift ride hum ('lift:rideStart'): a motor hum for the whole ride, pitch drifting with direction. */
export function liftHum(e: AudioEngine, up: boolean, durationS: number): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.mid, e.t0());
  if (!v) return null;
  const t = v.start;
  const d = clamp(durationS, 0.3, 30);
  const g = e.gain(out(v), 0);
  const hold = d > 0.4 ? d - 0.3 : 0.1;
  const end = swell(g.gain, t, 0.3, 0.12, hold, 0.35);
  const tr = tremolo(e, v, g, 'sine', 2.3, 0.2, t, end);
  const lp = e.filter('lowpass', 320, 1, tr);
  const f0 = up ? 55 : 70;
  const f1 = up ? 70 : 55;
  const a = e.osc(v, 'sawtooth', f0, t, end, lp);
  a.frequency.linearRampToValueAtTime(f1, t + d);
  const b = e.osc(v, 'sawtooth', f0 * 1.5, t, end, e.gain(lp, 0.45), 7);
  b.frequency.linearRampToValueAtTime(f1 * 1.5, t + d);
  return v;
}

/** Lift cage arrives at the caller ('lift:called'): a metal clank. */
export function liftClank(e: AudioEngine): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.mid, e.t0());
  if (!v) return null;
  const t = v.start;
  for (let k = 0; k < 2; k++) {
    const tk = t + k * 0.12;
    const s = k === 0 ? 1 : 0.6;
    e.burst(v, tk, 'bandpass', 900, 4, 0.001, 0.2 * s, 0.07);
    e.tone(v, 'square', 410, tk, 0.001, 0.035 * s, 0.09, e.filter('lowpass', 2000, 0.7, out(v)));
    e.tone(v, 'sine', 1170, tk, 0.001, 0.05 * s, 0.15);
  }
  return v;
}

/** Lift arrival ding ('lift:arrived'): two-tone, brighter at the surface. */
export function liftDing(e: AudioEngine, surface: boolean): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.mid, e.t0());
  if (!v) return null;
  const hi = surface ? 88 : 76;
  chime(e, v, hi, v.start, surface ? 0.15 : 0.1, 0.9);
  chime(e, v, hi - 4, v.start + 0.32, surface ? 0.14 : 0.09, 1.1);
  return v;
}

// ---- characters -------------------------------------------------------------------------

/** Wendy's rumbling pass ('wendy:start'): a wobbly underground roar panning left to right. */
export function wendyPass(e: AudioEngine, durationS: number, volume: number): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.sting, e.t0());
  if (!v) return null;
  const t = v.start;
  const d = clamp(durationS, 2, 20);
  const vol = clamp(volume, 0.2, 1);
  const p = e.panner(-0.85, out(v));
  if (p.pan) {
    p.pan.setValueAtTime(-0.85, t);
    p.pan.linearRampToValueAtTime(0.85, t + d);
  }
  const g = e.gain(p.node, 0);
  const end = t + d + 0.5;
  g.gain.setValueAtTime(FLOOR, t);
  g.gain.linearRampToValueAtTime(0.36 * vol, t + d * 0.35);
  g.gain.linearRampToValueAtTime(0.32 * vol, t + d * 0.75);
  g.gain.exponentialRampToValueAtTime(FLOOR, end);
  e.noise(v, t, end, e.filter('lowpass', 420, 0.9, g), true);
  const bodyLp = e.filter('lowpass', 300, 1.2, e.gain(g, 0.4));
  const body = e.osc(v, 'sawtooth', 62, t, end, bodyLp);
  lfo(e, v, 'sine', 3.2, 6, body.frequency, t, end);
  const wig = e.gain(g, 0.0);
  lfo(e, v, 'sine', 4, 0.12, wig.gain, t, end);
  e.noise(v, t, end, e.filter('bandpass', 600, 2, wig));
  return v;
}

/** Gerald's snore ('gerald:snore'): a long inhale, then a rattling low exhale. strength 0..1. */
export function geraldSnore(e: AudioEngine, strength: number): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.high, e.t0());
  if (!v) return null;
  const t = v.start;
  const s = clamp(Number.isFinite(strength) ? strength : 0.5, 0.15, 1);
  const g1 = e.gain(out(v), 0);
  const e1 = swell(g1.gain, t, 1.0, 0.12 * s, 0.1, 0.25);
  const bp = e.filter('bandpass', 500, 1.2, g1);
  bp.frequency.setValueAtTime(500, t);
  bp.frequency.exponentialRampToValueAtTime(1100, t + 1.1);
  e.noise(v, t, e1, bp);
  const t2 = t + 1.3;
  const g2 = e.gain(out(v), 0);
  const e2 = swell(g2.gain, t2, 0.25, 0.38 * s, 0.5, 0.8);
  const rattle = tremolo(e, v, g2, 'square', 24, 0.35, t2, e2);
  const lp = e.filter('lowpass', 420, 2, rattle);
  const a = e.osc(v, 'sawtooth', 58, t2, e2, lp);
  a.frequency.exponentialRampToValueAtTime(46, t2 + 1.3);
  e.osc(v, 'sawtooth', 61.5, t2, e2, e.gain(lp, 0.6));
  e.noise(v, t2, e2, e.filter('lowpass', 600, 0.7, e.gain(g2, 0.2)));
  return v;
}

/** Gerald's knocking ('gerald:knock'): muffled wooden knocks from far below. */
export function geraldKnock(e: AudioEngine, strength: number, synced: boolean): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.mid, e.t0());
  if (!v) return null;
  const t = v.start;
  const s = clamp(Number.isFinite(strength) ? strength : 0.5, 0.1, 1);
  const lp = e.filter('lowpass', 900, 0.7, out(v));
  const n = synced ? 1 : 2;
  for (let k = 0; k < n; k++) {
    const tk = t + k * 0.17;
    e.tone(v, 'sine', 105, tk, 0.002, 0.5 * s, 0.14, lp, 70, 0.1);
    e.burst(v, tk, 'lowpass', 800, 0.8, 0.001, 0.35 * s, 0.04, lp);
    e.tone(v, 'triangle', 220, tk, 0.001, 0.12 * s, 0.05, lp);
  }
  return v;
}

/** First sight of Gerald ('gerald:seen'): a deep chord of wonder. */
export function geraldReveal(e: AudioEngine): Voice | null {
  const v = e.voice(BUS.music, PRIO.sting, e.t0());
  if (!v) return null;
  const t = v.start;
  playNote(e, v, 'pad', 45, t, 0.7);
  playNote(e, v, 'pad', 52, t + 0.15, 0.6);
  playNote(e, v, 'pad', 57, t + 0.3, 0.6);
  playNote(e, v, 'pad', 61, t + 0.45, 0.55);
  sparkle(e, v, 76, 5, t + 1.0, 0.6);
  return v;
}

/** Rebirth cinematic ('rebirth:cinematicStart'): Gerald yawns, sneezes, and up you go. */
export function rebirthCinematic(e: AudioEngine): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.sting, e.t0());
  if (!v) return null;
  const t = v.start;
  // Yawn.
  const ty = t + 0.6;
  const gy = e.gain(out(v), 0);
  const ey = swell(gy.gain, ty, 0.4, 0.22, 0.6, 0.5);
  const yawn = e.osc(v, 'sawtooth', 95, ty, ey, e.filter('lowpass', 600, 1.5, gy));
  yawn.frequency.linearRampToValueAtTime(70, ty + 0.6);
  yawn.frequency.linearRampToValueAtTime(115, ty + 1.3);
  // Sneeze: "ah..." then "CHOO".
  const ta = t + 2.5;
  e.tone(v, 'sine', 300, ta, 0.1, 0.07, 0.35, undefined, 520, 0.4);
  e.burst(v, ta + 0.45, 'bandpass', 2500, 1, 0.005, 0.38, 0.25, undefined, 900);
  // Launch whoosh up the shaft.
  const tw = t + 3.1;
  const gw = e.gain(out(v), 0);
  const ew = swell(gw.gain, tw, 0.5, 0.28, 0.5, 0.5);
  const bp = e.filter('bandpass', 300, 1, gw);
  bp.frequency.setValueAtTime(300, tw);
  bp.frequency.exponentialRampToValueAtTime(3500, tw + 1.4);
  e.noise(v, tw, ew, bp);
  return v;
}

/** Fresh field after rebirth ('rebirth:done'). */
export function rebirthDone(e: AudioEngine): Voice | null {
  const v = layerSting(e, LAYER.Topsoil);
  if (v) sparkle(e, v, 84, 6, v.start + 0.5, 0.9);
  return v;
}


/** The Inspector keys his walkie-talkie ('inspector:say' while underground): a soft squelch. */
export function walkieSquelch(e: AudioEngine): Voice | null {
  const v = e.voice(BUS.ui, PRIO.low, e.t0());
  if (!v) return null;
  const t = v.start;
  e.burst(v, t, 'bandpass', 1800, 1.4, 0.004, 0.07, 0.07);
  e.tone(v, 'square', 1320, t + 0.06, 0.002, 0.018, 0.05, e.filter('lowpass', 2500, 0.7, out(v)));
  return v;
}
