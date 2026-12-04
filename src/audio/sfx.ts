/**
 * Lane D. Every sound effect (SPEC §14): WebAudio synthesis only, one voice per sound event.
 * Levels are kept soft (dig hits quiet, nothing harsh); the master compressor/limiter in
 * engine.ts catches pile-ups. Each function returns the voice (or null when silent/unavailable)
 * so long sounds (rumble, lift hum, Wendy, fuse hiss) can be faded out early.
 */
import { LAYER, SPECIAL, type EventKind } from '../core/ids';
import { BUS, ENGINE, PRIO, clampHz, perc, swell, type AudioEngine, type Voice } from './engine';
import { chime, coin, horn, loudness, playNote, sparkle } from './instruments';
import { LAYER_MUSIC, midiHz, musicOf, stepMidi, type CadenceOut, type ComboOut, type NoteOut } from './singing';

const FLOOR = ENGINE.floor;

/**
 * Measured level corrections (lead, Phase 1 integration). `__dh.audioMix()` in a real browser put
 * every short percussive sound 8-18 dB under its MIX_TARGETS window: narrow band-pass noise keeps
 * little energy, and the blind pass assumed compressor makeup gain the chain does not add. Each
 * factor lands its family inside the window and keeps MIX_ORDER (tool under the hit, the hit 6 dB
 * under the layer's lightest break, the break under the ore note). Re-measure after any change.
 */
export const MIX_LEVEL = {
  /** +16 dB: dig hits measured -66.5 dBFS (median, loudest 100 ms) -> about -50.5 (window -58..-40). */
  hit: 6.3,
  /** +9.5 dB for the scrape, clink and zap (-69..-71 -> about -60; at least 3 dB under the quietest hit). */
  tool: 3,
  /** The drill whirr already measured -61.5. */
  toolWhirr: 1,
  /** +10.5 dB: light breaks -51 -> -40.5, heavy -42 -> -31.5 (window -46..-24); hits stay 6 dB under. */
  brk: 3.33,
  /** +18 dB: panel clicks measured -60 (window -50..-32). */
  ui: 8,
  /** +12 dB: the walkie squelch measured -54. */
  squelch: 4,
  /** +12.5 dB: fault ripple ticks measured -57.5 (window -50..-14). */
  faultTick: 4.2,
  /** +8.6 dB: the Void phase bonk measured -53. */
  phaseBonk: 2.7,
  /** +10.6 dB: the Void float puff measured -56.7. */
  voidFloat: 3.4,
  /** +11 dB: the grade stamp measured -40 (S -30, D -36; reward window -30..-12). */
  stamp: 3.6,
  /** +11 dB: coin income measured -39.7. */
  coinsGained: 3.6,
  /** +4 dB: pot and chest showers measured -31..-34. */
  shower: 1.6,
  /** +8.6 dB: the Guard pet's cave-in save measured -29.6, peak -24.8 (sting window -28..-8, peak -14..-1). */
  guard: 2.7,
} as const;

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
/**
 * Mix pass (Lane S): the hit's noise peak per layer, so every layer's hit lands within about 2 dB
 * of the others in short-term loudness. Filtered noise gets louder with the band's width
 * (centre / Q), so the wide Void band is set lower and the narrow Stone/Basalt/Magma bands higher.
 * Was 0.13 everywhere, which left Stone and below about 9 dB under Topsoil and Clay.
 */
const HIT_NOISE: readonly number[] = [0.18, 0.18, 0.21, 0.21, 0.19, 0.21, 0.15];
const BREAK_LP: readonly number[] = [900, 1100, 2600, 2000, 3800, 1800, 2400];

/** Dig-hit pitch factor for hardness and break progress (baked hits replay at this playback rate). */
export function digHitRate(hardness: number, progress: number): number {
  const hard = 1 + 0.12 * Math.log2(hardness > 1 ? hardness : 1);
  return hard * (1 + 0.25 * clamp(progress, 0, 1));
}

/**
 * Dig hit ('block:hit'): filtered noise, pitch by layer and hardness, a little higher as the block
 * gives. `jit` false renders the plain recipe (the baked version; audio.ts adds the jitter as rate).
 * `tier` >= 0 adds that tool's layer on the same voice (toolLayer); the baked hit has none.
 */
export function digHit(e: AudioEngine, layer: number, hardness: number, progress: number, jit = true, tier = -1, toolVariant = 0): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.hit, e.t0());
  if (!v) return null;
  const t = v.start;
  const L = layerIdx(layer);
  const j = jit ? jitter(e, 0.06) : 1;
  const hz = HIT_HZ[L] * digHitRate(hardness, progress) * j;
  const H = MIX_LEVEL.hit;
  e.burst(v, t, 'bandpass', hz, HIT_Q[L], 0.001, HIT_NOISE[L] * H, 0.05);
  // Mix pass: the Topsoil/Clay sine thump was 0.07, most of the hit's energy, and at 150 Hz a
  // phone or laptop speaker barely plays it; the stone tick was 0.022 and nearly lost.
  if (L <= LAYER.Clay) e.tone(v, 'sine', 150 * j, t, 0.002, 0.045 * H, 0.05, undefined, 90, 0.05);
  else e.tone(v, 'triangle', hz, t, 0.001, 0.036 * H * loudness(hz), 0.035);
  if (tier >= 0) toolLayer(e, v, toolFamily(tier), t, toolRate(tier) * (jit ? jitter(e, 0.04) : 1), toolVariant);
  return v;
}

// ---- tool character (Phase 1 "Feel") -----------------------------------------------------

/**
 * Every dig hit layers the tool in hand under the layer hit, on the hit's own voice (no extra
 * voice, same gate and priority). Families by tool tier (BALANCE.tools.tiers): 0 Shovel scrape,
 * 1 Pickaxe clink, 2-5 drill whirr, 6-7 laser zap. Each sits about 5 dB under the quietest layer
 * hit in short-term loudness, so the hit stays the attack and the tool is its colour.
 */
export const TOOL = { scrape: 0, clink: 1, whirr: 2, zap: 3 } as const;
export const TOOL_FAMILIES = 4;
/** Baked variants per family (noise grain and small timbre changes; jitter adds the rest). */
export const TOOL_VARIANTS = 3;

/** Tool family of a tool tier (0 Shovel, 1 Pickaxe, 2-5 drills, 6-7 lasers). */
export function toolFamily(tier: number): number {
  const t = Number.isFinite(tier) ? Math.floor(tier) : 0;
  return t <= 0 ? TOOL.scrape : t === 1 ? TOOL.clink : t <= 5 ? TOOL.whirr : TOOL.zap;
}

/** Tool-layer playback rate by tier: each drill tier 3 semitones above the last; the Void Laser 2 above the Laser. */
const TOOL_RATE: readonly number[] = [1, 1, 1, Math.pow(2, 3 / 12), Math.pow(2, 6 / 12), Math.pow(2, 9 / 12), 1, Math.pow(2, 2 / 12)];

export function toolRate(tier: number): number {
  const t = Number.isFinite(tier) ? Math.floor(tier) : 0;
  return TOOL_RATE[t < 0 ? 0 : t > 7 ? 7 : t];
}

const SCRAPE_HZ: readonly number[] = [1400, 1290, 1530];
const CLINK_HZ: readonly number[] = [1850, 1930, 1780];
/** Inharmonic bar partial of the clink (a struck metal bar's second mode is ~2.76x). */
const CLINK_PARTIAL: readonly number[] = [2.76, 2.71, 2.83];
const WHIRR_FLUTTER: readonly number[] = [38, 42, 35];
const ZAP_HZ: readonly number[] = [1300, 1380, 1230];

/**
 * The tool layer on `v` at `t`. `rate` scales pitch and shortens it like a baked playback rate
 * (drill tiers, jitter). Kept short (under 0.15 s) and mostly below 4 kHz: it plays on every hit.
 */
export function toolLayer(e: AudioEngine, v: Voice, family: number, t: number, rate: number, variant: number): void {
  const k = rate > 0.25 && rate < 4 ? rate : 1;
  const d = 1 / k;
  const i = (((variant | 0) % TOOL_VARIANTS) + TOOL_VARIANTS) % TOOL_VARIANTS;
  const T = MIX_LEVEL.tool;
  if (family === TOOL.clink) {
    // Pickaxe: a short metallic clink (bar mode pair) with a hard tick on the strike.
    const f = CLINK_HZ[i] * k;
    e.tone(v, 'sine', f, t, 0.001 * d, 0.018 * T, 0.07 * d);
    e.tone(v, 'sine', f * CLINK_PARTIAL[i], t, 0.001 * d, 0.006 * T, 0.035 * d);
    e.burst(v, t, 'bandpass', 3800 * k, 1.5, 0.0005 * d, 0.02 * T, 0.008 * d);
  } else if (family === TOOL.whirr) {
    // Drill: a whirr burst spinning up, fluttering, with a grinding band of noise.
    const g = e.gain(out(v), 0);
    const end = swell(g.gain, t, 0.012 * d, 0.006 * MIX_LEVEL.toolWhirr, 0.05 * d, 0.06 * d);
    const tr = tremolo(e, v, g, 'sine', WHIRR_FLUTTER[i] * k, 0.5, t, end);
    const lp = e.filter('lowpass', 900 * k, 2, tr);
    const o = e.osc(v, 'sawtooth', 95 * k, t, end, lp);
    o.frequency.exponentialRampToValueAtTime(clampHz(128 * k), t + 0.1 * d);
    e.noise(v, t, end, e.filter('bandpass', 1600 * k, 1.4, e.gain(tr, 1.7)));
  } else if (family === TOOL.zap) {
    // Laser: a falling zap and a crackling sizzle.
    e.tone(v, 'sine', ZAP_HZ[i] * k, t, 0.001 * d, 0.013 * T, 0.06 * d, undefined, 520 * k, 0.04 * d);
    const g = e.gain(out(v), 0);
    const end = perc(g.gain, t, 0.003 * d, 0.02 * T, 0.09 * d);
    const crackle = tremolo(e, v, g, 'square', 60 * k, 0.4, t, end);
    e.noise(v, t, end, e.filter('bandpass', 3200 * k, 1.2, crackle));
  } else {
    // Shovel: a soft falling scrape and a crumble of dirt just after.
    const c = SCRAPE_HZ[i] * k;
    e.burst(v, t, 'bandpass', c, 0.9, 0.006 * d, 0.045 * T, 0.09 * d, undefined, c * 0.5);
    e.burst(v, t + 0.022 * d, 'bandpass', 2200 * k, 1.2, 0.002 * d, 0.018 * T, 0.04 * d);
  }
}

/** The tool layer alone on its own voice (the baked 'tool.F.k' recipes, rendered at rate 1). */
export function toolHit(e: AudioEngine, family: number, variant: number): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.hit, e.t0());
  if (!v) return null;
  toolLayer(e, v, family, v.start, 1, variant);
  return v;
}

// ---- breaks -----------------------------------------------------------------------------

/** Glassy shatter (crystal, frost geode) instead of crunch + thump. */
export function breakShatters(special: number): boolean {
  return special === SPECIAL.Crystal || special === SPECIAL.Frost;
}

/**
 * Break weight (Phase 1 "Feel"): the effort a dig break took. 0 (light) at or under `lightS` of
 * digging, 1 (heavy) at `heavyS` or more, on a log scale between. A Topsoil block at Pickaxe power
 * (0.33 s) is light; a block that took a second lands heavy. Chain, blast and pet breaks use `mid`.
 */
export const BREAK_WEIGHT = { lightS: 0.3, heavyS: 1, mid: 0.5 } as const;

export function breakWeight(breakS: number): number {
  if (!(breakS > 0)) return BREAK_WEIGHT.mid;
  if (breakS >= BREAK_WEIGHT.heavyS) return 1;
  if (breakS <= BREAK_WEIGHT.lightS) return 0;
  return Math.log(breakS / BREAK_WEIGHT.lightS) / Math.log(BREAK_WEIGHT.heavyS / BREAK_WEIGHT.lightS);
}

/** Volume of a player's break by weight: light 0.85, heavy 1.1. */
export function breakVolume(weight: number): number {
  return 0.85 + 0.25 * clamp(weight, 0, 1);
}

/** Thump level by weight, relative to the baked thump: light 0.6, mid 1, heavy 1.4. */
export function thumpGain(weight: number): number {
  return 0.6 + 0.8 * clamp(weight, 0, 1);
}

/** Thump pitch (playback rate) by weight: light 2.5 semitones up, mid as baked, heavy 2.5 down (and longer). */
export function thumpRate(weight: number): number {
  return Math.pow(2, (2.5 - 5 * clamp(weight, 0, 1)) / 12);
}

/** The break's low thump on `v`: 150 Hz falling to 60 Hz at rate 1; `rate` shifts pitch and length like a playback rate. */
export function breakThump(e: AudioEngine, v: Voice, t: number, gain: number, rate: number): void {
  const k = rate > 0.25 && rate < 4 ? rate : 1;
  e.tone(v, 'sine', 150 * k, t, 0.002 / k, 0.18 * MIX_LEVEL.brk * gain, 0.12 / k, undefined, 60 * k, 0.1 / k);
}

/** The thump alone (the baked 'thump': mid weight, rate 1, gain 1). */
export function thump(e: AudioEngine): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.low, e.t0());
  if (!v) return null;
  breakThump(e, v, v.start, 1, 1);
  return v;
}

/**
 * Block break ('block:broken'): crunch + thump; glassy shatter for crystals and frost geodes.
 * `weight` (breakWeight) shapes the thump: heavier is louder, lower and longer. `withThump` false
 * renders the crunch alone (the baked 'brk' recipes; audio.ts layers the baked thump on top).
 */
export function blockBreak(e: AudioEngine, layer: number, special: number, volume: number, jit = true, weight: number = BREAK_WEIGHT.mid, withThump = true): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.low, e.t0());
  if (!v) return null;
  const t = v.start;
  const L = layerIdx(layer);
  const j = jit ? jitter(e, 0.08) : 1;
  const lp = BREAK_LP[L] * j;
  // Mix pass: the crunch was 0.22, so on a small speaker (which drops the thump) a break was
  // barely louder than a dig hit.
  const B = MIX_LEVEL.brk * volume;
  e.burst(v, t, 'lowpass', lp, 0.9, 0.002, 0.36 * B, 0.14, undefined, lp * 0.35);
  if (withThump) breakThump(e, v, t, volume * thumpGain(weight), thumpRate(weight) * j);
  if (breakShatters(special)) {
    // Mix pass: a 3.5 kHz highpass hiss (0.1) on every crystal break was the harshest frequent
    // sound; now a 4.2 kHz band, lower, with the glassy tinkles up a little.
    e.burst(v, t, 'bandpass', 4200, 1.2, 0.001, 0.08 * B, 0.18);
    for (let i = 0; i < 3; i++) e.tone(v, 'sine', 2600 + e.rng.next() * 1800, t + 0.02 + i * 0.03, 0.001, 0.05 * B, 0.12);
  } else if (L >= LAYER.Stone) {
    e.burst(v, t + 0.04, 'bandpass', 1200 * j, 1.6, 0.001, 0.1 * B, 0.06);
  }
  return v;
}

// ---- economy ----------------------------------------------------------------------------

/** Seconds into a sell (at its normal pitch) when the ka-ching lands; the record flourish lands with it. */
export const SELL_KACHING_S = 0.7;

/**
 * Sell: coin ticks while the counter counts up (~0.7 s), then a cash-register ka-ching. `semis`
 * pitches it up (SellMemory.note); like the baked sell replayed at a rate, a higher sell is also
 * a little quicker. Mix pass: the ka-ching was 0.16/0.12, about 10 dB under a single ore note and
 * barely over a break; the trip's payoff now sits at or above the ore notes.
 */
export function sell(e: AudioEngine, count: number, semis = 0): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.high, e.t0());
  if (!v) return null;
  const t = v.start;
  const s = Number.isFinite(semis) ? clamp(semis, -12, 12) : 0;
  const r = Math.pow(2, s / 12);
  const d = 1 / r;
  const n = clamp(Math.round(count), 3, 12);
  for (let i = 0; i < n; i++) coin(e, v, (1300 + (700 * i) / (n - 1)) * r, t + ((i * 0.62) / n) * d, 0.08);
  const k = t + SELL_KACHING_S * d;
  chime(e, v, 91 + s, k, 0.4, 0.6 * d);
  chime(e, v, 96 + s, k + 0.06 * d, 0.3, 0.7 * d);
  e.burst(v, k, 'highpass', 5000 * r, 0.7, 0.002 * d, 0.06, 0.25 * d);
  return v;
}

const RECORD_NOTES: readonly number[] = [84, 88, 91, 96];

/**
 * Session-record sell (bigger than every earlier sell this session): a quick rising C major
 * arpeggio over a marimba, then sparkle, landing with the ka-ching at the sell's pitch.
 */
export function sellRecord(e: AudioEngine, delayS = 0, semis = 0): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.high, e.t0() + (delayS > 0 ? delayS : 0));
  if (!v) return null;
  const t = v.start;
  const s = Number.isFinite(semis) ? clamp(semis, -12, 12) : 0;
  const d = Math.pow(2, -s / 12);
  playNote(e, v, 'marimba', 72 + s, t, 0.4);
  for (let i = 0; i < RECORD_NOTES.length; i++) chime(e, v, RECORD_NOTES[i] + s, t + i * 0.055 * d, 0.2 + 0.03 * i, (0.5 + 0.1 * i) * d);
  sparkle(e, v, 72 + s, 5, t + 0.2 * d, 0.9);
  return v;
}

/**
 * Sell pitch (Phase 1 "Feel"): a payout rises with its size against the player's own recent
 * sells. Semitones = baseSemis + perDecade x (log10(amount) - mean log10 of the last `memory`
 * sells), clamped to 0..7 and snapped to a major-scale step, so bigger hauls climb do-re-mi-fa-sol.
 * Session-only memory; nothing is saved.
 */
export const SELL_PITCH = {
  memory: 6,
  /** Semitones for a payout equal to the recent average (and for the session's first sell). */
  baseSemis: 2,
  /** Semitones per decade (x10) above or below the recent average: x2 is about +2, x5 the top. */
  perDecade: 6,
  steps: [0, 2, 4, 5, 7] as readonly number[],
  /**
   * A record needs this many earlier sells this session and a payout at least recordFactor x the
   * session best (lead review: payouts grow every early trip, so "any bigger sell" fired the
   * flourish on most of them and it stopped meaning anything).
   */
  recordAfterSells: 2,
  recordFactor: 1.25,
} as const;

export class SellMemory {
  private readonly logs = new Float64Array(SELL_PITCH.memory);
  private n = 0;
  private head = 0;
  /** Biggest payout this session (0 before the first sell). */
  best = 0;
  /** Sells this session. */
  sells = 0;
  /** The last note() was a session record (SELL_PITCH.recordAfterSells, recordFactor). */
  record = false;

  /** Semitones (0..7) for a payout of `amount`; then remembers it. Allocation-free. */
  note(amount: number): number {
    const a = amount > 1 && Number.isFinite(amount) ? amount : 1;
    const x = Math.log10(a);
    let s: number = SELL_PITCH.baseSemis;
    if (this.n > 0) {
      let sum = 0;
      for (let i = 0; i < this.n; i++) sum += this.logs[i];
      s += SELL_PITCH.perDecade * (x - sum / this.n);
    }
    const steps = SELL_PITCH.steps;
    let pick = steps[0];
    let gap = Infinity;
    for (let i = 0; i < steps.length; i++) {
      const g = Math.abs(s - steps[i]);
      if (g < gap) {
        gap = g;
        pick = steps[i];
      }
    }
    this.record = this.sells >= SELL_PITCH.recordAfterSells && a >= this.best * SELL_PITCH.recordFactor;
    if (a > this.best) this.best = a;
    this.sells++;
    this.logs[this.head] = x;
    this.head = (this.head + 1) % this.logs.length;
    if (this.n < this.logs.length) this.n++;
    return pick;
  }
}

/** Coin income (chest, overtake bonus, duplicate find, offline collect...). Mix pass: +3 dB, it sat under the dig hits. */
export function coinsGained(e: AudioEngine): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.mid, e.t0());
  if (!v) return null;
  coin(e, v, 2093, v.start, 0.1 * MIX_LEVEL.coinsGained);
  coin(e, v, 2637, v.start + 0.07, 0.085 * MIX_LEVEL.coinsGained);
  return v;
}

/**
 * Coin shower ('pot:burst', 'room:chest'), optionally with a ceramic crack first. Mix pass: coins
 * +4 dB (0.045-0.075 -> 0.07-0.11); a chest's shower had no crack and sat at dig-hit level.
 */
export function coinShower(e: AudioEngine, coins: number, crack: boolean): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.mid, e.t0());
  if (!v) return null;
  const t = v.start;
  const S = MIX_LEVEL.shower;
  if (crack) {
    e.burst(v, t, 'bandpass', 1900, 3, 0.001, 0.26 * S, 0.08);
    e.tone(v, 'triangle', 330, t, 0.001, 0.16 * S, 0.07, undefined, 200, 0.06);
  }
  const n = clamp(4 + Math.round(Math.log2((coins > 0 ? coins : 0) + 1)), 5, 12);
  for (let i = 0; i < n; i++) coin(e, v, 1900 + e.rng.next() * 800, t + 0.05 + e.rng.next() * 0.55, (0.07 + e.rng.next() * 0.04) * S);
  return v;
}

const PURCHASE_NOTES: readonly number[] = [72, 76, 79, 84];

/** Purchase: bright rising arpeggio with a sparkle on top. Mix pass: +2 dB (marimba 0.55 -> 0.7), level with the sell. */
export function purchase(e: AudioEngine): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.high, e.t0());
  if (!v) return null;
  const t = v.start;
  for (let i = 0; i < PURCHASE_NOTES.length; i++) {
    playNote(e, v, 'marimba', PURCHASE_NOTES[i], t + i * 0.075, 0.7);
    chime(e, v, PURCHASE_NOTES[i] + 12, t + i * 0.075, 0.1, 0.3);
  }
  sparkle(e, v, 72, 3, t + 0.3, 0.7);
  return v;
}

/**
 * Backpack full: two descending blips. Mix pass: 0.06 -> 0.15 and a little longer. The warning that
 * ore is now being lost sat at dig-hit level; it now matches a break.
 */
export function backpackFull(e: AudioEngine): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.mid, e.t0());
  if (!v) return null;
  const lp = e.filter('lowpass', 2200, 0.7, out(v));
  e.tone(v, 'square', 659, v.start, 0.002, 0.15, 0.12, lp);
  e.tone(v, 'square', 523, v.start + 0.12, 0.002, 0.15, 0.16, lp);
  return v;
}

/** UI panel open/close click. */
export function uiClick(e: AudioEngine, open: boolean): Voice | null {
  const v = e.voice(BUS.ui, PRIO.low, e.t0());
  if (!v) return null;
  e.tone(v, 'sine', open ? 700 : 900, v.start, 0.001, 0.1 * MIX_LEVEL.ui, 0.06, undefined, open ? 1150 : 560, 0.05);
  e.burst(v, v.start, 'highpass', 3000, 0.7, 0.0005, 0.03 * MIX_LEVEL.ui, 0.012);
  return v;
}

/**
 * Reward granted after a rewarded ad: shimmer + chord. Mix pass: chimes 0.12 -> 0.3 (+8 dB). The
 * payoff for watching an ad was about 10 dB under a single ore note.
 */
export function reward(e: AudioEngine): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.sting, e.t0());
  if (!v) return null;
  const t = v.start;
  chime(e, v, 79, t, 0.3, 0.9);
  chime(e, v, 84, t + 0.06, 0.3, 0.9);
  chime(e, v, 88, t + 0.12, 0.3, 1.0);
  sparkle(e, v, 72, 6, t + 0.15, 1.0);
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
    const G = MIX_LEVEL.guard;
    e.tone(v, 'sine', 523, t, 0.001, 0.18 * G, 1.0);
    e.tone(v, 'sine', 1310, t, 0.001, 0.08 * G, 0.6);
    e.tone(v, 'sine', 2240, t, 0.001, 0.05 * G, 0.4);
    e.tone(v, 'sine', 120, t, 0.002, 0.25 * G, 0.25, undefined, 60, 0.2);
    sparkle(e, v, 76, 4, t + 0.2, 0.7 * G);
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
    // Mix pass: 0.12 -> 0.4. Thin high chimes made the event's start about 12 dB under one ore note.
    const m = LAYER_MUSIC[LAYER.Crystal];
    for (let i = 0; i < 10; i++) chime(e, v, stepMidi(m, 14 - i), t + i * 0.085, 0.4 - i * 0.02, 0.6);
  } else {
    // Worm Migration: two wobbly "bwoops" and a happy wiggle. Mix pass: +2.5 dB, it sat under an ore note.
    for (let k = 0; k < 2; k++) {
      const tk = t + k * 0.38;
      const g = e.gain(out(v), 0);
      const end = perc(g.gain, tk, 0.02, 0.38, 0.4);
      const o = e.osc(v, 'sine', k === 0 ? 160 : 210, tk, end, g);
      o.frequency.exponentialRampToValueAtTime(k === 0 ? 240 : 150, tk + 0.3);
      lfo(e, v, 'sine', 7, 18, o.frequency, tk, end);
      e.osc(v, 'triangle', k === 0 ? 320 : 420, tk, end, e.gain(g, 0.2));
    }
    playNote(e, v, 'marimba', 72, t + 0.8, 0.6);
    playNote(e, v, 'marimba', 76, t + 0.9, 0.6);
    playNote(e, v, 'marimba', 79, t + 1.0, 0.65);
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

/**
 * Weird Find chime ('find:found'); a shorter falling pair plus a coin for duplicates. Mix pass:
 * chimes x2.8 (+9 dB), duplicates x2. A find, with its card, was about 9 dB under a common ore note.
 */
export function findChime(e: AudioEngine, duplicate: boolean): Voice | null {
  const v = e.voice(BUS.music, PRIO.sting, e.t0());
  if (!v) return null;
  const t = v.start;
  if (duplicate) {
    chime(e, v, 88, t, 0.24, 0.5);
    chime(e, v, 84, t + 0.1, 0.24, 0.6);
    coin(e, v, 2093, t + 0.22, 0.09);
    return v;
  }
  chime(e, v, 79, t, 0.36, 0.8);
  chime(e, v, 84, t + 0.11, 0.36, 0.9);
  chime(e, v, 88, t + 0.22, 0.38, 1.1);
  sparkle(e, v, 88, 3, t + 0.3, 0.8);
  return v;
}

/**
 * Fossil piece ("bone xylophone"), or the full-skeleton fanfare when a set completes. Mix pass:
 * the piece +1.5 dB and its chime x2, so a discovery sits over the ore notes.
 */
export function fossil(e: AudioEngine, setComplete: boolean): Voice | null {
  const v = e.voice(BUS.music, PRIO.sting, e.t0());
  if (!v) return null;
  const t = v.start;
  if (setComplete) {
    for (let i = 0; i < 7; i++) horn(e, v, SET_FANFARE[i], t + i * 0.1, 0.7, i === 6 ? 0.6 : 0.04);
    sparkle(e, v, 84, 7, t + 0.65, 0.9);
    return v;
  }
  playNote(e, v, 'marimba', 60, t, 0.6);
  playNote(e, v, 'marimba', 67, t + 0.1, 0.65);
  playNote(e, v, 'marimba', 72, t + 0.2, 0.7);
  chime(e, v, 84, t + 0.3, 0.18, 0.7);
  return v;
}
const SET_FANFARE: readonly number[] = [60, 64, 67, 72, 76, 79, 84];

/** Fossil Egg found in the rock: warm amber chime. Mix pass: +2.3 dB and the chime x2, over the ore notes. */
export function eggFound(e: AudioEngine): Voice | null {
  const v = e.voice(BUS.music, PRIO.high, e.t0());
  if (!v) return null;
  playNote(e, v, 'marimba', 72, v.start, 0.65);
  playNote(e, v, 'marimba', 79, v.start + 0.1, 0.7);
  chime(e, v, 84, v.start + 0.2, 0.2, 0.8);
  return v;
}

/** Hole Grade / certificate stamp thump (after `delayS`), with a small flourish by grade. */
export function stamp(e: AudioEngine, delayS: number, grade: string | null): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.high, e.t0() + delayS);
  if (!v) return null;
  const t = v.start;
  const P = MIX_LEVEL.stamp;
  e.tone(v, 'sine', 170, t, 0.002, 0.42 * P, 0.14, undefined, 55, 0.12);
  e.burst(v, t, 'lowpass', 1400, 0.7, 0.001, 0.3 * P, 0.07);
  e.burst(v, t + 0.005, 'bandpass', 3200, 1, 0.001, 0.06 * P, 0.03);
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

/**
 * Fault-line ripple tick ('fault:ripple'): each cell rings one step higher in Stone's key. Mix
 * pass: the tone 0.06 -> 0.12. The climbing ripple melody was buried under its own chain breaks.
 */
export function faultTick(e: AudioEngine, index: number): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.mid, e.t0());
  if (!v) return null;
  const t = v.start;
  const i = clamp(index, 0, 9);
  const hz = midiHz(stepMidi(LAYER_MUSIC[LAYER.Stone], 5 + i));
  e.tone(v, 'triangle', hz, t, 0.001, 0.12 * MIX_LEVEL.faultTick * loudness(hz), 0.08);
  e.burst(v, t, 'bandpass', 1100 + i * 90, 1.8, 0.001, 0.08 * MIX_LEVEL.faultTick, 0.05);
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

/** Roadmap Phase 7: the Dig Fever meter is full ('fever:ready'): two bright rising pings and a shimmer. */
export function feverReady(e: AudioEngine): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.high, e.t0());
  if (!v) return null;
  const t = v.start;
  chime(e, v, 79, t, 0.1, 0.3);
  chime(e, v, 86, t + 0.09, 0.1, 0.4);
  e.burst(v, t + 0.05, 'highpass', 6000, 0.7, 0.04, 0.035, 0.35);
  return v;
}

/** Roadmap Phase 7: Dig Fever fires ('fever:start'): a power-up sweep, a low thump and a bright stab. */
export function feverStart(e: AudioEngine): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.high, e.t0());
  if (!v) return null;
  const t = v.start;
  const g = e.gain(out(v), 0);
  const end = perc(g.gain, t, 0.02, 0.18, 0.34);
  const o = e.osc(v, 'sawtooth', 180, t, end, g);
  o.frequency.exponentialRampToValueAtTime(720, t + 0.3);
  const lp = e.filter('lowpass', 900, 1.2, out(v));
  e.tone(v, 'sine', 70, t, 0.004, 0.32, 0.35, lp, 44, 0.3);
  e.burst(v, t, 'bandpass', 2200, 0.9, 0.02, 0.06, 0.32);
  chime(e, v, 84, t + 0.28, 0.12, 0.35);
  chime(e, v, 91, t + 0.3, 0.1, 0.4);
  return v;
}

/**
 * Roadmap Phase 8: a Ride Catch ('catch:caught'): a pluck at `midi` (audio.ts puts it in the
 * score's key), a coin tick on top, and for a perfect catch the octave above and a shimmer.
 */
export function catchPluck(e: AudioEngine, midi: number, perfect: boolean): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.note, e.t0());
  if (!v) return null;
  const t = v.start;
  playNote(e, v, 'pluck', midi, t, 0.7);
  coin(e, v, midiHz(midi + 24), t + 0.012, 0.045);
  if (perfect) {
    playNote(e, v, 'pluck', midi + 12, t + 0.05, 0.5);
    sparkle(e, v, midi, 4, t + 0.06, 0.7);
  }
  return v;
}

/** Roadmap Phase 8: a Ride Catch press that caught nothing ('catch:whiff'): a soft dull tick. */
export function catchWhiff(e: AudioEngine): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.low, e.t0());
  if (!v) return null;
  e.burst(v, v.start, 'bandpass', 900, 1.4, 0.004, 0.05, 0.06);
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
  e.tone(v, 'sine', 220, v.start, 0.002, 0.12 * MIX_LEVEL.phaseBonk, 0.09, undefined, 130, 0.08);
  e.tone(v, 'triangle', 440, v.start, 0.001, 0.03 * MIX_LEVEL.phaseBonk, 0.05);
  return v;
}

/** Void float step ('void:float'): a soft airy puff. Mix pass: 0.05 -> 0.09; it sat about 7 dB under a dig hit. */
export function voidFloat(e: AudioEngine): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.low, e.t0());
  if (!v) return null;
  e.burst(v, v.start, 'bandpass', 700, 1.2, 0.03, 0.09 * MIX_LEVEL.voidFloat, 0.18, undefined, 1400);
  return v;
}

// ---- lift -------------------------------------------------------------------------------

/**
 * Lift ride hum ('lift:rideStart'): a motor hum for the whole ride, pitch drifting with direction.
 * Mix pass: 0.12 -> 0.075 (-4 dB). A steady saw bed for up to 25 s sat louder than a break.
 */
export function liftHum(e: AudioEngine, up: boolean, durationS: number): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.mid, e.t0());
  if (!v) return null;
  const t = v.start;
  const d = clamp(durationS, 0.3, 30);
  const g = e.gain(out(v), 0);
  const hold = d > 0.4 ? d - 0.3 : 0.1;
  const end = swell(g.gain, t, 0.3, 0.075, hold, 0.35);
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


/**
 * The Inspector keys his walkie-talkie ('inspector:say' while underground): a soft squelch. Mix
 * pass: 0.07 -> 0.2 (noise) and 0.018 -> 0.03 (blip). It sat about 13 dB under the UI click.
 */
export function walkieSquelch(e: AudioEngine): Voice | null {
  const v = e.voice(BUS.ui, PRIO.low, e.t0());
  if (!v) return null;
  const t = v.start;
  e.burst(v, t, 'bandpass', 1800, 1.4, 0.004, 0.2 * MIX_LEVEL.squelch, 0.07);
  e.tone(v, 'square', 1320, t + 0.06, 0.002, 0.03 * MIX_LEVEL.squelch, 0.05, e.filter('lowpass', 2500, 0.7, out(v)));
  return v;
}

// ---- Singing Hole voices (audio.ts schedules them; the mix measurement renders them) -------

/** One ore note ('ore:collected') at `t`: the layer's timbre plus its rarity sparkle. */
export function oreNote(e: AudioEngine, n: NoteOut, t: number): Voice | null {
  const v = e.voice(BUS.music, PRIO.note, t);
  if (!v) return null;
  if (n.melodic) playNote(e, v, n.timbre, n.midi, t, n.velocity);
  if (n.sparkle > 0) sparkle(e, v, n.midi, n.sparkle, t, 0.8);
  return v;
}

/** A crystal combo hit ('combo'): one rising note, or the x5 chord with a sparkle. */
export function comboHit(e: AudioEngine, c: ComboOut, t: number): Voice | null {
  const v = e.voice(BUS.music, PRIO.high, t);
  if (!v) return null;
  if (c.chord) {
    for (let i = 0; i < c.notes.length; i++) playNote(e, v, c.timbre, c.notes[i], t + i * 0.035, c.velocity * (i === 0 ? 0.6 : 0.8));
    sparkle(e, v, c.notes[c.notes.length - 1], 6, t + 0.12, 0.9);
  } else playNote(e, v, c.timbre, c.notes[0], t, c.velocity);
  return v;
}

/** The dominant -> tonic cadence that resolves a phrase. */
export function cadence(e: AudioEngine, c: CadenceOut, t: number): Voice | null {
  const v = e.voice(BUS.music, PRIO.note, t);
  if (!v) return null;
  playNote(e, v, c.timbre, c.dominant, t, c.velocity * 0.75);
  playNote(e, v, c.timbre, c.tonic, t + 0.16, c.velocity);
  return v;
}
