/**
 * Lane D / Phase 4 perf (QA R1-11): every recipe the SoundBank (bank.ts) pre-renders, built ONCE at
 * module load (keys and specs are constants, so playing a sound never allocates a string or
 * closure). Each spec renders the exact live recipe from sfx.ts with fixed arguments; what varies
 * per play is applied at playback as voice gain (strength, volume) or playback rate (dig pitch and
 * jitter), which is how those parameters act in the recipes.
 *
 * Layered sounds (Phase 1 "Feel") bake their parts apart and replay them on ONE voice: a dig hit is
 * the layer hit plus the tool layer (`tool`, by tool family, tier pitch as rate); a break is the
 * crunch plus the shared `thump` (break weight as the thump's gain and rate). The tool layers are
 * baked only for the tool in hand (about 45 KB per family; the thump is 18 KB).
 *
 * Durations are generous on purpose: the bank trims the silence after rendering.
 */
import { SPECIAL } from '../core/ids';
import type { BakeSpec } from './bank';
import * as sfx from './sfx';

export interface BakedRef {
  readonly key: string;
  readonly spec: BakeSpec;
}

export const LAYERS = 7;
/** Noise-based dig sounds get a few baked variants so repeats do not sound identical. */
export const HIT_VARIANTS = 3;
export const BREAK_VARIANTS = 2;
/** coinShower / sell note counts (sfx.ts clamps them to these ranges). */
export const SHOWER_MIN = 5;
export const SHOWER_MAX = 12;
export const SELL_MIN = 3;
export const SELL_MAX = 12;

function ref(key: string, durS: number, render: BakeSpec['render']): BakedRef {
  return { key, spec: { durS, render } };
}

function range<T>(n: number, fn: (i: number) => T): readonly T[] {
  const out: T[] = [];
  for (let i = 0; i < n; i++) out.push(fn(i));
  return out;
}

/** Coins that make sfx.coinShower pick exactly `n` coin notes (n = 4 + log2(coins + 1)). */
export function showerCoinsFor(n: number): number {
  return Math.pow(2, n - 4) - 1;
}

export const BAKED = {
  /** [plain, duplicate] */
  find: [ref('find', 1.8, (e) => sfx.findChime(e, false)), ref('find.dup', 1.2, (e) => sfx.findChime(e, true))],
  room: range(LAYERS, (l) => ref('room.' + l, 3.0, (e) => sfx.roomSting(e, l))),
  layer: range(LAYERS, (l) => ref('layer.' + l, 3.0, (e) => sfx.layerSting(e, l))),
  cert: ref('cert', 2.0, (e) => sfx.certificate(e)),
  /** Stamp thump by grade flourish: [plain, S, A, D] (delay applied at playback). */
  stamp: [
    ref('stamp', 1.6, (e) => sfx.stamp(e, 0, null)),
    ref('stamp.S', 1.6, (e) => sfx.stamp(e, 0, 'S')),
    ref('stamp.A', 1.6, (e) => sfx.stamp(e, 0, 'A')),
    ref('stamp.D', 1.6, (e) => sfx.stamp(e, 0, 'D')),
  ],
  worm: ref('worm', 1.2, (e) => sfx.wormBoost(e)),
  egg: ref('egg', 1.6, (e) => sfx.eggFound(e)),
  /** [piece, set complete] */
  fossil: [ref('fossil', 1.6, (e) => sfx.fossil(e, false)), ref('fossil.set', 2.4, (e) => sfx.fossil(e, true))],
  squelch: ref('squelch', 0.5, (e) => sfx.walkieSquelch(e)),
  /** [passed by a crew, passed a crew] */
  overtake: [ref('overtake.0', 1.2, (e) => sfx.overtake(e, false)), ref('overtake.1', 1.2, (e) => sfx.overtake(e, true))],
  /** [slow pair, synced] at strength 1 (strength = voice gain). */
  knock: [ref('knock.0', 0.7, (e) => sfx.geraldKnock(e, 1, false)), ref('knock.1', 0.5, (e) => sfx.geraldKnock(e, 1, true))],
  /** Strength 1 (strength = voice gain). */
  snore: ref('snore', 3.3, (e) => sfx.geraldSnore(e, 1)),
  reveal: ref('reveal', 3.0, (e) => sfx.geraldReveal(e)),
  purchase: ref('purchase', 1.4, (e) => sfx.purchase(e)),
  /** goldRush, crystalRain, wormMigration */
  event: [
    ref('event.goldRush', 2.2, (e) => sfx.eventSting(e, 'goldRush')),
    ref('event.crystalRain', 2.2, (e) => sfx.eventSting(e, 'crystalRain')),
    ref('event.wormMigration', 2.2, (e) => sfx.eventSting(e, 'wormMigration')),
  ],
  /** [no crack, crack][n - SHOWER_MIN] */
  shower: range(2, (crack) =>
    range(SHOWER_MAX - SHOWER_MIN + 1, (i) => ref(`shower.${crack}.${i + SHOWER_MIN}`, 1.2, (e) => sfx.coinShower(e, showerCoinsFor(i + SHOWER_MIN), crack === 1))),
  ),
  /** [n - SELL_MIN], at its base pitch (the payout pitch is the playback rate). */
  sell: range(SELL_MAX - SELL_MIN + 1, (i) => ref('sell.' + (i + SELL_MIN), 2.0, (e) => sfx.sell(e, i + SELL_MIN))),
  /** Session-record flourish over the ka-ching (played at the sell's rate, delayed to the ka-ching). */
  sellRecord: ref('sell.record', 1.6, (e) => sfx.sellRecord(e, 0, 0)),
  /** Fault-line ripple tick by chain index 0..9, and the crumble by chain length 1..12. */
  faultTick: range(10, (i) => ref('fault.tick.' + i, 0.5, (e) => sfx.faultTick(e, i))),
  faultCrumble: range(12, (i) => ref('fault.crumble.' + (i + 1), 1.6, (e) => sfx.faultCrumble(e, i + 1))),
  gasPoof: ref('gas.poof', 1.5, (e) => sfx.gasPoof(e)),
  heatFull: ref('heat.full', 2.0, (e) => sfx.heatFull(e)),
  frostCool: ref('frost.cool', 2.0, (e) => sfx.frostCool(e)),
  phaseBonk: ref('phase.bonk', 1.0, (e) => sfx.phaseBonk(e)),
  voidFloat: ref('void.float', 1.5, (e) => sfx.voidFloat(e)),
  backpackFull: ref('backpack.full', 1.5, (e) => sfx.backpackFull(e)),
  coinsGained: ref('coins.gained', 0.8, (e) => sfx.coinsGained(e)),
  nearMiss: ref('near.miss', 2.0, (e) => sfx.nearMiss(e)),
  liftClank: ref('lift.clank', 1.5, (e) => sfx.liftClank(e)),
  /** [underground, surface] */
  liftDing: [ref('lift.ding.0', 2.0, (e) => sfx.liftDing(e, false)), ref('lift.ding.1', 2.0, (e) => sfx.liftDing(e, true))],
  /** [close, open] */
  uiClick: [ref('ui.click.0', 0.6, (e) => sfx.uiClick(e, false)), ref('ui.click.1', 0.6, (e) => sfx.uiClick(e, true))],
  /** [layer][variant], plain pitch (hardness/progress/jitter = playback rate), no tool layer. */
  hit: range(LAYERS, (l) => range(HIT_VARIANTS, (k) => ref(`hit.${l}.${k}`, 0.3, (e) => sfx.digHit(e, l, 1, 0, false)))),
  /** [tool family][variant]: the tool layer alone at rate 1 (tier pitch and jitter = playback rate). */
  tool: range(sfx.TOOL_FAMILIES, (f) => range(sfx.TOOL_VARIANTS, (k) => ref(`tool.${f}.${k}`, 0.4, (e) => sfx.toolHit(e, f, k)))),
  /** [layer][0 crunch, 1 shatter][variant], volume 1, no thump (volume = voice gain, jitter = rate). */
  brk: range(LAYERS, (l) =>
    range(2, (sh) =>
      range(BREAK_VARIANTS, (k) => ref(`brk.${l}.${sh}.${k}`, 0.6, (e) => sfx.blockBreak(e, l, sh ? SPECIAL.Crystal : SPECIAL.None, 1, false, sfx.BREAK_WEIGHT.mid, false))),
    ),
  ),
  /** The break thump at mid weight (weight = its gain and rate on the break's voice). */
  thump: ref('thump', 0.5, (e) => sfx.thump(e)),
} as const;

/** Every recipe (tests, budget checks). */
export function allBaked(): BakedRef[] {
  const out: BakedRef[] = [];
  const walk = (x: unknown): void => {
    if (Array.isArray(x)) for (const y of x) walk(y);
    else if (x && typeof x === 'object' && 'key' in x && 'spec' in x) out.push(x as BakedRef);
  };
  for (const v of Object.values(BAKED)) walk(v);
  return out;
}
