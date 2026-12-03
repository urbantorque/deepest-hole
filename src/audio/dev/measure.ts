/**
 * Lane S (Phase 1 "Feel"). Mix measurement, because no one has listened to the game yet
 * (CUT_CORNERS.md #6). Dev only: the game never imports this module, and importing it does nothing
 * (no AudioContext, no render) until measureMix() is called. Browser console: `await __dh.audioMix()`.
 *
 * measureMix() renders, one at a time and each alone:
 *  - every baked recipe (baked.ts), the way the game plays it: baked by a SoundBank (32 kHz mono,
 *    silence trimmed), then replayed as one buffer source through the live chain;
 *  - representative live-only sounds (ore notes, combos, cadence, hatch, rumble, cave-in, fuse,
 *    Wendy, lift hum, ad reward, rebirth, the layer drones);
 *  - layered sounds as heard: 'dig.L.tool' (layer hit + the tool of that stage of the game) and
 *    'break.L.light' / 'break.L.heavy' (crunch + thump at the two ends of the break weight).
 * The live chain is the engine's own graph built on an OfflineAudioContext (AudioEngine.bindMeasure):
 * the same bus gain, reverb send, master gain, compressor and limiter as the game.
 *
 * Row fields (dBFS, after the limiter):
 *  - peakDb  sample peak;
 *  - rmsDb   RMS over the active part: first to last sample within ACTIVE_DB of the peak;
 *  - loudDb  RMS of the loudest 100 ms window. A short-term loudness: a 20 ms tick and a 1 s chime
 *            compare fairly here (the ear sums energy over ~100 ms), where rmsDb favours short ticks;
 *  - lengthS first to last sample within TAIL_DB of the peak (tails that pile up);
 *  - bytes   what the bake holds (0 = live-only), to check the 6 MB bake budget.
 *
 * checkMix(rows) lists the rows outside their category's window (MIX_TARGETS), over the -1 dBFS
 * ceiling, silent, or out of order (MIX_ORDER): dig hits clearly under that layer's breaks, breaks
 * under that layer's ore note, tool layers under every layer hit. The windows are first guesses by
 * reasoning; the order rules are the ones that matter.
 */
import { BALANCE } from '../../config/balance';
import { SPECIAL } from '../../core/ids';
import { Drone } from '../ambient';
import { allBaked } from '../baked';
import { BANK_RATE, SoundBank, defaultOfflineFactory, type OfflineFactory } from '../bank';
import { AudioEngine, BUS, ENGINE, type BusId, type Voice } from '../engine';
import * as sfx from '../sfx';
import * as sfxP4H from '../sfx.p4h';
import { SingingHole, newCadenceOut, newComboOut, newNoteOut, type NoteOut } from '../singing';

export type MixCategory = 'tool' | 'hit' | 'break' | 'ore' | 'reward' | 'sting' | 'ui' | 'sfx' | 'bed' | 'part';
export type BusName = 'music' | 'sfx' | 'ui' | 'ambient' | 'none';

export interface MixRow {
  name: string;
  category: MixCategory;
  bus: BusName;
  peakDb: number;
  rmsDb: number;
  loudDb: number;
  lengthS: number;
  /** Bytes the baked buffer holds (Float32 mono at BANK_RATE); 0 for a live-only sound. */
  bytes: number;
}

export interface MixFlag extends MixRow {
  problem: string;
}

export interface MixTarget {
  /** [min, max] dBFS sample peak. */
  readonly peak: readonly [number, number];
  /** [min, max] dBFS short-term loudness (loudDb). */
  readonly loud: readonly [number, number];
  readonly why: string;
}

/** Nothing may peak over this after the limiter (the limiter's own ceiling is about -0.8 dBFS). */
export const MIX_CEILING_DB = -1;
/** Level reported for a silent or failed render. */
export const SILENT_DB = -120;
/** rmsDb covers the samples within this many dB of the peak. */
export const ACTIVE_DB = -30;
/** lengthS covers the samples within this many dB of the peak. */
export const TAIL_DB = -45;
/** loudDb window. */
export const LOUD_WINDOW_S = 0.1;
/** Render past the sound's own end for the reverb tail and the compressor release. */
const TAIL_S = ENGINE.reverbS + 0.2;

/**
 * Target windows per category, in dBFS after the master chain, for a sound playing alone. How they
 * were chosen (by reasoning, no listening yet): the ore note is the anchor, since the Singing Hole
 * plays on most breaks. Everything frequent sits under it in a fixed order (tool < hit < break <
 * ore); rewards meet or top it; rare stings top everything; UI and beds stay out of the way.
 * Quiet sounds come out about 5 dB above their bus level: the compressor and limiter both add
 * makeup gain (WebAudio DynamicsCompressor), which these windows include.
 */
export const MIX_TARGETS: Readonly<Record<MixCategory, MixTarget>> = {
  tool: {
    peak: [-46, -24],
    loud: [-64, -46],
    why: 'The tool layer plays on every hit: colour under the hit, never louder than it (MIX_ORDER).',
  },
  hit: {
    peak: [-38, -18],
    loud: [-58, -40],
    why: 'The most frequent sound (every 0.15 s while digging): quiet, clearly under the breaks.',
  },
  break: {
    peak: [-30, -8],
    loud: [-46, -24],
    why: 'The payoff of each block: well over the hits, under the ore notes; heavy up to ~8 dB over light.',
  },
  ore: {
    peak: [-22, -4],
    loud: [-32, -14],
    why: 'The Singing Hole melody on most breaks: the loudest frequent sound, the anchor of the mix.',
  },
  reward: {
    peak: [-20, -3],
    loud: [-30, -12],
    why: 'Sell, purchase, coins, grade stamp, fossil pieces, eggs: at or over an ore note, under the stings.',
  },
  sting: {
    peak: [-14, -1],
    loud: [-28, -8],
    why: 'Rare big moments (layer, room, find, fanfares, cave-in, reveal, ad reward): the loudest sounds.',
  },
  ui: {
    peak: [-34, -14],
    loud: [-50, -32],
    why: 'Panel clicks and the walkie squelch: moderate, never competing with play.',
  },
  sfx: {
    peak: [-34, -3],
    loud: [-50, -14],
    why: 'Mechanics and warnings (worm, gas, fault, heat, lift, Gerald, rumble, Wendy): a wide band.',
  },
  bed: {
    peak: [-40, -14],
    loud: [-50, -26],
    why: 'Long beds (layer drone, lift hum): well under the foreground for minutes at a time.',
  },
  part: {
    peak: [-90, -1],
    loud: [-120, 0],
    why: 'A baked part that only plays with another (crunch without thump, thump alone): ceiling only.',
  },
};

/** Order rules on loudDb (dB): checked per layer, on the sounds as heard. */
export const MIX_ORDER = {
  /** Every dig hit ('hit.L.*', 'dig.L.*') this far under that layer's quietest break. */
  hitUnderBreakDb: 6,
  /** Every break ('break.L.*') this far under that layer's ore note ('ore.L'). */
  breakUnderOreDb: 3,
  /** Every tool layer ('tool.*') this far under the quietest layer hit ('hit.*'). */
  toolUnderHitDb: 3,
} as const;

const EXACT: Readonly<Record<string, MixCategory>> = {
  'find.dup': 'reward',
  fossil: 'reward',
  egg: 'reward',
  'fossil.set': 'sting',
  'sell.record': 'reward',
  'lift.hum': 'bed',
  'hatch.crack': 'sfx',
  thump: 'part',
};

const HEAD: Readonly<Record<string, MixCategory>> = {
  tool: 'tool',
  hit: 'hit',
  dig: 'hit',
  break: 'break',
  brk: 'part',
  ore: 'ore',
  combo: 'ore',
  cadence: 'ore',
  sell: 'reward',
  purchase: 'reward',
  coins: 'reward',
  shower: 'reward',
  stamp: 'reward',
  layer: 'sting',
  room: 'sting',
  find: 'sting',
  cert: 'sting',
  event: 'sting',
  reveal: 'sting',
  hatch: 'sting',
  reward: 'sting',
  rebirth: 'sting',
  cavein: 'sting',
  ui: 'ui',
  squelch: 'ui',
  drone: 'bed',
};

/** Category of a row name (baked key or measured live sound); anything unlisted is 'sfx'. */
export function categoryOf(name: string): MixCategory {
  const exact = EXACT[name];
  if (exact) return exact;
  const dot = name.indexOf('.');
  return HEAD[dot < 0 ? name : name.slice(0, dot)] ?? 'sfx';
}

const BUS_NAMES: readonly BusName[] = ['music', 'sfx', 'ui', 'ambient'];

export interface Levels {
  peakDb: number;
  rmsDb: number;
  loudDb: number;
  lengthS: number;
}

function db20(x: number): number {
  return x > 0 ? Math.max(SILENT_DB, 20 * Math.log10(x)) : SILENT_DB;
}

function db10(x: number): number {
  return x > 0 ? Math.max(SILENT_DB, 10 * Math.log10(x)) : SILENT_DB;
}

function r1(x: number): number {
  return Math.round(x * 10) / 10;
}

/** Peak, active-part RMS, loudest-100-ms RMS and length of a render (channels of equal length). */
export function levelsOf(chans: readonly Float32Array[], sampleRate: number): Levels {
  const nc = chans.length;
  const n = nc > 0 ? chans[0].length : 0;
  let peak = 0;
  for (let c = 0; c < nc; c++) {
    const d = chans[c];
    for (let i = 0; i < n; i++) {
      const a = d[i] < 0 ? -d[i] : d[i];
      if (a > peak) peak = a;
    }
  }
  if (!(peak > 0) || n === 0) return { peakDb: SILENT_DB, rmsDb: SILENT_DB, loudDb: SILENT_DB, lengthS: 0 };
  const act = peak * Math.pow(10, ACTIVE_DB / 20);
  const tail = peak * Math.pow(10, TAIL_DB / 20);
  let a0 = -1;
  let a1 = -1;
  let t0 = -1;
  let t1 = -1;
  for (let i = 0; i < n; i++) {
    let m = 0;
    for (let c = 0; c < nc; c++) {
      const a = chans[c][i] < 0 ? -chans[c][i] : chans[c][i];
      if (a > m) m = a;
    }
    if (m >= act) {
      if (a0 < 0) a0 = i;
      a1 = i;
    }
    if (m >= tail) {
      if (t0 < 0) t0 = i;
      t1 = i;
    }
  }
  let sum = 0;
  for (let c = 0; c < nc; c++) for (let i = a0; i <= a1; i++) sum += chans[c][i] * chans[c][i];
  const rms = sum / ((a1 - a0 + 1) * nc);
  // Loudest window: running sum of the per-sample mean square over LOUD_WINDOW_S.
  const w = Math.max(1, Math.round(LOUD_WINDOW_S * sampleRate));
  let run = 0;
  let best = 0;
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let c = 0; c < nc; c++) s += chans[c][i] * chans[c][i];
    run += s / nc;
    if (i >= w) {
      let o = 0;
      for (let c = 0; c < nc; c++) o += chans[c][i - w] * chans[c][i - w];
      run -= o / nc;
    }
    if (run > best) best = run;
  }
  return { peakDb: r1(db20(peak)), rmsDb: r1(db10(rms)), loudDb: r1(db10(best / w)), lengthS: Math.round(((t1 - t0 + 1) / sampleRate) * 100) / 100 };
}

function row(name: string, bus: BusId | -1, lv: Levels, bytes: number): MixRow {
  return { name, category: categoryOf(name), bus: bus >= 0 ? BUS_NAMES[bus] : 'none', peakDb: lv.peakDb, rmsDb: lv.rmsDb, loudDb: lv.loudDb, lengthS: lv.lengthS, bytes };
}

const SILENT_LEVELS: Levels = { peakDb: SILENT_DB, rmsDb: SILENT_DB, loudDb: SILENT_DB, lengthS: 0 };

/** A live sound to measure: `play` builds it on the bound engine and returns its bus (-1 = nothing played). */
interface LiveItem {
  readonly name: string;
  readonly durS: number;
  play(e: AudioEngine): BusId | -1;
}

function busOf(v: Voice | null): BusId | -1 {
  return v ? v.bus : -1;
}

/** The third note of a phrase in `layer` (rarity on that note), as the Singing Hole would play it. */
function oreOut(layer: number, rarity: number): NoteOut {
  const h = new SingingHole();
  const out = newNoteOut();
  for (let i = 0; i < 3; i++) h.ore(i === 2 ? rarity : 0, layer, 0, false, i * 0.3, i, out);
  return out;
}

/** Dig-hit pairings as heard: each layer with the tool a player typically digs it with. */
const DIG_PAIRS: readonly (readonly [number, number])[] = [
  [0, 0],
  [0, 1],
  [1, 1],
  [2, 1],
  [2, 2],
  [3, 3],
  [4, 4],
  [5, 5],
  [6, 6],
  [6, 7],
];

function liveItems(): LiveItem[] {
  const items: LiveItem[] = [];
  const add = (name: string, durS: number, play: (e: AudioEngine) => BusId | -1): void => {
    items.push({ name, durS, play });
  };
  for (const [L, tier] of DIG_PAIRS) {
    add(`dig.${L}.${BALANCE.tools.tiers[tier].id}`, 0.4, (e) => busOf(sfx.digHit(e, L, 1, 0.5, false, tier, 0)));
  }
  for (let L = 0; L < 7; L++) {
    add(`break.${L}.light`, 0.6, (e) => busOf(sfx.blockBreak(e, L, SPECIAL.None, sfx.breakVolume(0), false, 0)));
    add(`break.${L}.heavy`, 0.6, (e) => busOf(sfx.blockBreak(e, L, SPECIAL.None, sfx.breakVolume(1), false, 1)));
  }
  add('break.4.shatter', 0.6, (e) => busOf(sfx.blockBreak(e, 4, SPECIAL.Crystal, sfx.breakVolume(0.5), false, 0.5)));
  for (let L = 0; L < 7; L++) add(`ore.${L}`, 2.5, (e) => busOf(sfx.oreNote(e, oreOut(L, 0), e.t0())));
  add('ore.0.legendary', 2.5, (e) => busOf(sfx.oreNote(e, oreOut(0, 4), e.t0())));
  add('combo.1', 2.0, (e) => {
    const c = newComboOut();
    new SingingHole().combo(1, 0, 0, c);
    return busOf(sfx.comboHit(e, c, e.t0()));
  });
  add('combo.5', 2.5, (e) => {
    const c = newComboOut();
    new SingingHole().combo(5, 0, 0, c);
    return busOf(sfx.comboHit(e, c, e.t0()));
  });
  add('cadence.0', 2.0, (e) => {
    const h = new SingingHole();
    const n = newNoteOut();
    h.ore(0, 0, 0, false, 0, 0, n);
    h.ore(0, 0, 0, false, 0.3, 1, n);
    const c = newCadenceOut();
    return h.poll(2.5, c) ? busOf(sfx.cadence(e, c, e.t0())) : -1;
  });
  add('hatch.crack', 2.2, (e) => busOf(sfx.eggCrack(e)));
  add('hatch.fanfare.0', 2.0, (e) => busOf(sfx.hatchFanfare(e, 0, 0)));
  add('hatch.fanfare.4', 2.5, (e) => busOf(sfx.hatchFanfare(e, 4, 0)));
  // Roadmap Phase 4 (lane H): the 3D hatch timeline's sounds (levels copied from the old eggCrack).
  add('hatch.wobble', 1.0, (e) => busOf(sfxP4H.eggWobble(e)));
  add('hatch.step.0', 1.0, (e) => busOf(sfxP4H.rarityStep(e, 0)));
  add('hatch.step.4', 1.2, (e) => busOf(sfxP4H.rarityStep(e, 4)));
  add('hatch.shell', 1.2, (e) => busOf(sfxP4H.shellCrack(e)));
  add('hatch.burst', 1.5, (e) => busOf(sfxP4H.shellBurst(e)));
  add('rumble', 4.0, (e) => busOf(sfx.rumble(e, 3)));
  add('cavein', 2.0, (e) => busOf(sfx.caveIn(e, false)));
  add('cavein.guard', 2.0, (e) => busOf(sfx.caveIn(e, true)));
  add('gas.fuse', 2.0, (e) => busOf(sfx.gasFuse(e, 1.5)));
  add('wendy', 7.0, (e) => busOf(sfx.wendyPass(e, 6, 1)));
  add('lift.hum', 6.5, (e) => busOf(sfx.liftHum(e, true, 6)));
  add('reward', 2.0, (e) => busOf(sfx.reward(e)));
  add('rebirth.cinematic', 5.0, (e) => busOf(sfx.rebirthCinematic(e)));
  add('rebirth.done', 3.0, (e) => busOf(sfx.rebirthDone(e)));
  for (let L = 0; L < 7; L++) {
    add(`drone.${L}`, 6.0, (e) => {
      new Drone(e).start(L);
      return BUS.ambient;
    });
  }
  return items;
}

/** Names measureMix() reports, in order (tests, and to pick a subset with `only`). */
export function mixNames(): string[] {
  const names: string[] = [];
  for (const r of allBaked()) names.push(r.key);
  for (const it of liveItems()) names.push(it.name);
  return names;
}

function renderOffline(off: OfflineAudioContext): Promise<AudioBuffer> {
  const p = off.startRendering() as Promise<AudioBuffer> | undefined;
  if (p && typeof p.then === 'function') return p;
  return new Promise((resolve) => {
    (off as unknown as { oncomplete: ((ev: { renderedBuffer: AudioBuffer }) => void) | null }).oncomplete = (ev) => resolve(ev.renderedBuffer);
  });
}

/** Build one sound on `e` bound to a fresh stereo offline context carrying the live chain, render, measure. */
async function throughChain(factory: OfflineFactory, e: AudioEngine, sampleRate: number, durS: number, play: (e: AudioEngine) => BusId | -1): Promise<{ levels: Levels; bus: BusId | -1 }> {
  let off: OfflineAudioContext | null = null;
  try {
    off = factory(2, Math.max(1, Math.ceil((durS + TAIL_S) * sampleRate)), sampleRate);
  } catch {
    off = null;
  }
  if (!off) return { levels: SILENT_LEVELS, bus: -1 };
  let bus: BusId | -1 = -1;
  try {
    e.bindMeasure(off);
    bus = play(e);
  } catch (err) {
    // One broken recipe shows up as a silent row instead of aborting the whole measurement.
    console.warn('[audio] measureMix: a sound failed to build', err);
    bus = -1;
  } finally {
    e.unbindOffline();
  }
  if (bus < 0) return { levels: SILENT_LEVELS, bus };
  const buf = await renderOffline(off);
  const chans: Float32Array[] = [];
  for (let c = 0; c < buf.numberOfChannels; c++) chans.push(buf.getChannelData(c));
  return { levels: levelsOf(chans, buf.sampleRate), bus };
}

export interface MeasureOptions {
  /** OfflineAudioContext factory (default: the browser's; tests pass fakes). */
  createOffline?: OfflineFactory | null;
  /** Sample rate of the measured output (default 48 kHz, what most devices run the live context at). */
  sampleRate?: number;
  /** Measure only the names this accepts (see mixNames()). */
  only?: (name: string) => boolean;
}

/**
 * Render every sound alone through the engine's mix chain and measure it (see the file comment).
 * Takes a few seconds in a browser (about 190 offline renders, one at a time). Plays nothing.
 */
export async function measureMix(opts: MeasureOptions = {}): Promise<MixRow[]> {
  const factory = opts.createOffline !== undefined ? opts.createOffline : defaultOfflineFactory();
  if (!factory) throw new Error('measureMix needs OfflineAudioContext (run it in a browser)');
  const sampleRate = opts.sampleRate ?? 48000;
  const only = opts.only;
  const bank = new SoundBank(factory, BANK_RATE, Infinity);
  const e = new AudioEngine(() => null);
  const rows: MixRow[] = [];
  for (const ref of allBaked()) {
    if (only && !only(ref.key)) continue;
    const b = await bank.bakeNow(ref.key, ref.spec);
    if (!b) {
      rows.push(row(ref.key, -1, SILENT_LEVELS, 0));
      continue;
    }
    const m = await throughChain(factory, e, sampleRate, b.buf.duration, (en) => {
      const v = en.voice(b.bus, b.prio, en.t0());
      if (!v) return -1;
      en.playBuffer(v, b.buf, v.start, 1, 1);
      return b.bus;
    });
    rows.push(row(ref.key, m.bus, m.levels, b.buf.length * 4));
  }
  for (const it of liveItems()) {
    if (only && !only(it.name)) continue;
    const m = await throughChain(factory, e, sampleRate, it.durS, it.play);
    rows.push(row(it.name, m.bus, m.levels, 0));
  }
  return rows;
}

/** Total bytes of the measured bakes (the game bakes only what it needs, under BANK_MAX_BYTES). */
export function bakedBytes(rows: readonly MixRow[]): number {
  let n = 0;
  for (const r of rows) n += r.bytes;
  return n;
}

function silent(r: MixRow): boolean {
  return r.peakDb <= SILENT_DB + 1;
}

function quietest(rows: readonly MixRow[]): number {
  let q = Infinity;
  for (const r of rows) if (!silent(r) && r.loudDb < q) q = r.loudDb;
  return q;
}

/**
 * The rows that miss their target: silent, over the ceiling, outside their category's window, or
 * out of order. One entry per row, its problems joined with '; '. Pure: rows from any source
 * (measureMix in a browser, or numbers pasted back) work.
 */
export function checkMix(rows: readonly MixRow[]): MixFlag[] {
  const problems = new Map<MixRow, string[]>();
  const flag = (r: MixRow, msg: string): void => {
    const list = problems.get(r);
    if (list) list.push(msg);
    else problems.set(r, [msg]);
  };
  for (const r of rows) {
    if (silent(r)) {
      flag(r, 'silent or failed to render');
      continue;
    }
    if (r.peakDb > MIX_CEILING_DB) flag(r, `peak ${r.peakDb} dBFS over the ${MIX_CEILING_DB} dBFS ceiling`);
    const cat = categoryOf(r.name);
    const t = MIX_TARGETS[cat];
    if (r.peakDb < t.peak[0] || r.peakDb > t.peak[1]) flag(r, `peak ${r.peakDb} dBFS outside ${cat} ${t.peak[0]}..${t.peak[1]}`);
    if (r.loudDb < t.loud[0] || r.loudDb > t.loud[1]) flag(r, `loudness ${r.loudDb} dBFS outside ${cat} ${t.loud[0]}..${t.loud[1]}`);
  }
  for (let L = 0; L < 7; L++) {
    const breaks = rows.filter((r) => r.name.startsWith(`break.${L}.`) && !silent(r));
    const hits = rows.filter((r) => (r.name.startsWith(`hit.${L}.`) || r.name.startsWith(`dig.${L}.`)) && !silent(r));
    const ore = rows.find((r) => r.name === `ore.${L}` && !silent(r));
    const qb = quietest(breaks);
    if (qb < Infinity) {
      for (const h of hits) {
        if (h.loudDb > qb - MIX_ORDER.hitUnderBreakDb) flag(h, `hit ${r1(qb - h.loudDb)} dB under layer ${L}'s quietest break (want ${MIX_ORDER.hitUnderBreakDb})`);
      }
    }
    if (ore) {
      for (const b of breaks) {
        if (b.loudDb > ore.loudDb - MIX_ORDER.breakUnderOreDb) flag(b, `break ${r1(ore.loudDb - b.loudDb)} dB under ore.${L} (want ${MIX_ORDER.breakUnderOreDb})`);
      }
    }
  }
  const qh = quietest(rows.filter((r) => r.name.startsWith('hit.')));
  if (qh < Infinity) {
    for (const t of rows) {
      if (!t.name.startsWith('tool.') || silent(t)) continue;
      if (t.loudDb > qh - MIX_ORDER.toolUnderHitDb) flag(t, `tool layer ${r1(qh - t.loudDb)} dB under the quietest layer hit (want ${MIX_ORDER.toolUnderHitDb})`);
    }
  }
  const out: MixFlag[] = [];
  for (const r of rows) {
    const list = problems.get(r);
    if (list) out.push({ ...r, problem: list.join('; ') });
  }
  return out;
}
