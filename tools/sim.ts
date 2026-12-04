/**
 * Lane C. Pacing sim (SPEC §4 "Pacing targets", §20.3). Run: `npm run sim`
 * (= node tools/run-ts.mjs tools/sim.ts). Options: `--set path=value` (BALANCE override, repeatable),
 * `--seed N`, `--hours H`, `--profile greedy|holdSpace|sidestep1|sidestep2|sidestepLeft1|earlyStep1|earlyStepLeft1|column|columnSidestep|columnEarlyStep`
 * (one profile only), `--verbose`
 * (trip log), `--seeds a,b,c` (seed sweep: one summary line per checked profile, or `--profile`, and seed),
 * `--tune N` (deterministic hill-climb over BALANCE knobs for both checked profiles;
 * prints the best `--set` list, which is then copied into src/config/balance.ts; `--tune-seed N`
 * walks the same knobs another way, so several tuners can run at once from one start;
 * `--tune-canonical` scores the canonical seed only, a quick polish after a full tune).
 *
 * Simulated players play the REAL world, economy and pets code: createWorld (src/world, i.e.
 * generateCell(fieldSeed(1), x, y, out) plus the real placement of rooms, finds, fossils, eggs and
 * fault lines: the one field every player digs), createEconomy and createPets, with BALANCE as the
 * only source of numbers.
 *
 *  Checks: the SPEC §4 milestone table, plus every Buried Room's loot dug out once its room is
 *  passed (QA R1-03) and every buyable egg past the Dirt Egg earned within 10 min of its unlock
 *  depth (QA R1-30). Void-era prices are printed against the run's Void earnings per minute.
 *
 *  Profiles (`main()` is ok only if every checked profile passes every check):
 *   - greedy:    the SPEC §4 greedy player (pattern below).
 *   - holdSpace: holds Space down the spawn column and digs sideways only to ADJACENT visible gems
 *                (ore, finds, eggs, fossils, chests, castings, a frost geode when hot), the play
 *                style the game teaches (QA R1-01). Same shop policy, with the rate model told it
 *                only reaches 1 cell sideways. Its depth and first-egg rows are deadlines only (it
 *                skips the walls, so it is always deeper sooner than the greedy curve SPEC §4
 *                describes, and reaches the Miner's Camp chest at ~2 min).
 *   - sidestep1 / sidestep2 (checked, QA R2-01): the hold-Space player, but on the first trip after
 *                the first sell (when the "dig sideways" hint shows) it steps 1 / 2 columns over
 *                and digs that column for the rest of the run. Same checks as holdSpace.
 *   - sidestepLeft1 (checked): the same, stepping 1 column the other way (A instead of D), so both
 *                directions of the hint are gated (the band's columns each have their own rows).
 *   - earlyStep1 / earlyStepLeft1 (checked, QA R3-01): the hold-Space player stepping 1 column over
 *                (D / A) at 2 m on the very first trip, before any sell, and digging that column for
 *                the rest of the run. (A step on the lawn no longer moves the first hole: the
 *                controller digs it at the spawn column.) Same checks as holdSpace; they still take
 *                the spawn column's FTUE ore and the duck as adjacent gems.
 *   - column:    pure hold Space, never sideways, with the same shop as everyone (QA R2-17) and
 *                the e2e test's short surface visits (e2e/game.spec.ts). Printed for information;
 *                tests/c-sim.test.ts checks its sells.
 *   - columnSidestep: the column player, stepping 1 column over after the first sell (one press
 *                of D, then only Space, like QA's browser player). Printed for information.
 *   - columnEarlyStep: the column player, stepping 1 column over at 2 m before the first sell
 *                (QA R3-01's EARLY-D run: one press of D at the top, then only Space). Printed for
 *                information: off the FTUE column above the side band it sells first at ~2:45.
 *  Every profile takes Buried Room loot by the game's own rule (src/world/roomLoot.ts: entering any
 *  open cell of a room takes all of its loot, QA R2-02), and chests pay like src/museum/museum.ts.
 *
 *  Player pattern (documented greedy pattern):
 *   1. Dig a 1-wide shaft down the lane centre (x = 25). In every row the player lands in, look left
 *      and right: each visible target inside the diggable area is dug out sideways (break every
 *      block on the way, walk back). Visible = ore within the lamp radius; Rare+ ore anywhere in the
 *      row (it glints in the dark, SPEC §4); with a Sniffer also Uncommon ore; Weird Finds, fossil
 *      eggs/pieces, room chests; pots, worms (when no boost), fault-line and gas blocks within the
 *      lamp; frost geodes while hot; Wendy's castings.
 *   2. Falling through open cells (rooms, blast holes, Wendy's tunnel) skips the rows in between.
 *   3. Backpack full, or a Rumble starts -> call the lift and ride up (always escapes the rumble).
 *   4. Surface (Roadmap Phase 8): the ore sells on arrival; walk, the short stamp's hold and the
 *      hub's one tap (BALANCE.economy.surfaceOverheadS per visit), plus the big stamp's hold
 *      (inspector.gradeStampS - shortHoldS) on the first trip and on record trips (the trip's grade
 *      score beats the best so far, inspector.ts scoreTrip), +1 s per purchase after the first (the
 *      first is the hub's one-tap Buy and ride down), +3 s per hatch. The first egg is bought as soon as coins reach its
 *      price (the FTUE hint, SPEC §13). Then shop greedily: score every shop item and egg as
 *      (relative earning-rate gain from economy/rate.ts) / cost and buy the best affordable one;
 *      further buys that visit only while their score is at least half the best score of anything
 *      affordable within ~3 trips (it saves for a much better tool instead of frittering). Comfort
 *      buys the rate model cannot see (lamp past the 9-wide area, Night Shift, eggs for the
 *      collection) get a small fixed value. Hatched pets auto-equip or replace the weakest. Never
 *      watches ads (midgame ad time is not counted).
 *   5. Ride back down to the deepest point (economy.rideSeconds).
 *   Rides up (Roadmap Phase 8, Ride Catch): a ride offering Skip (longer than lift.skipRideMinS)
 *   holds the catch back for lift.skipOfferS (the policy player never watches ads and waits the
 *   offer out); the rest of the ride carries catchCount items, caught at POLICY.catchRate (a share
 *   POLICY.perfectShare of them perfect), paid at schedule.ts expectedCatchValue. A ride up with at
 *   least one item counts as control from the catch's opening ('rideCatch').
 *
 *  §3.1 mechanics at their expected rates, matching Lane B's DECISIONS: worms (+50% dig speed 5 s),
 *  pots (10 x the expected ore value of the layer), fault lines (0.9 lines/100 cells, 4-8 long, the
 *  whole line crumbles and pays its ore; real lines from src/world/faults.ts), gas pockets (2%, 3x3
 *  blast clamped to the diggable area + 0.3 s shove), crystal clusters (real generation, combo
 *  x1..x5 within 4 s via mechanics.onCrystalBroken), Magma heat (gain while digging x heatGainMult, half speed at full; no
 *  passive cooling, only frost geodes every 15 m and the surface reset it), Void (fall x0.3, phase
 *  blocks wait, ore drift pulls shaft-wall ore every 0.6 s, HP +10%/50 m). Global events rotate every
 *  5 min (90 s live): Gold Rush x2, Crystal Rain, Wendy's 2-row tunnel 5-15 m below with Rare
 *  castings. Rumbles: baseChancePerBreak x layerChanceMult x (fill / minFill) x (1 - supports), not
 *  in the first 5 min, at most one per 4 min. Weird Find cards 2.5 s, room discoveries 3 s.
 *  Pet abilities run for real through pets.update / the bus (Digger, Magnet, Sniffer, Guard...).
 *  Roadmap Phase 7: Dig Fever runs on the game's own meter (src/fever/meter.ts): it fills while
 *  digging and on breaks, ore, chains, blasts, combos and set-off mechanics (Digger pets stoke it),
 *  from the second trip on, and every profile fires it as soon as it is full: x4 dig speed, the
 *  3-wide tunnel (each dug block cracks the two cells beside it, cause 'fever') and x2 ore value
 *  through the real economy. The worms, pots, fault lines, gas pockets and crystal clusters on the
 *  player's path come from the real generation (BALANCE.path).
 *  Wendy's tunnel goes through world.breakCell(…, 'wendy') with castings at x 23/25/27 like
 *  src/events/wendy.ts. Rival seams are not mined out (no rivals are simulated). Gameplay rolls
 *  are re-seeded from the cell position before each ore, so the run is deterministic and a small
 *  tuning change does not reshuffle every jackpot. `--seed` changes those rolls and Wendy's
 *  depths, never the world (every player digs the same field).
 */
import { BALANCE } from '../src/config/balance';
import { ROOM_DEFS } from '../src/content/rooms';
import { emptyCell, type CellInfo, type EconomyApi, type MechanicsApi, type PetsApi, type PlayerApi, type WorldApi, type EventsApi } from '../src/core/contracts';
import type { Ctx } from '../src/core/context';
import { EventBus } from '../src/core/events';
import { DIG_MAX_X, DIG_MIN_X, PLAYER_X0, PLAYER_X1, SPAWN_X, SURFACE_Y, depthOfRow, layerOfRow } from '../src/core/field';
import { EVENT_KINDS, LAYER, LAYER_KEYS, RARITY, SPECIAL, type BreakCause, type EggKind, type EventKind, type LayerId, type RarityId, type UpgradeKind } from '../src/core/ids';
import { Rng, hash01, hash4 } from '../src/core/rng';
import { createInitialState, newTrip } from '../src/core/state';
import { TestClock } from '../src/core/time';
import { formatNumber } from '../src/core/format';
import { createEconomy } from '../src/economy/economy';
import { expectedOreValueAt } from '../src/economy/ores';
import { MAX_REACH, newRateResult, tripRate, type RateInputs } from '../src/economy/rate';
import { SHOP_KINDS, nextCost, type ShopKind } from '../src/economy/shop';
import { toolPower, upgradeValue } from '../src/economy/upgrades';
import { haulerCapacity, petStrengthOf } from '../src/pets/abilities';
import { BUYABLE_EGGS } from '../src/pets/eggs';
import { createPets } from '../src/pets/pets';
import { SPECIES } from '../src/pets/species';
import { collectRoomLoot } from '../src/world/roomLoot';
import { isLodeSlot } from '../src/events/schedule';
import { solveTemple, templeLayout } from '../src/mechanics/temple';
import { createWorld } from '../src/world/world';
import { FeverMeter, feverRate } from '../src/fever/meter';
import { catchCount, expectedCatchValue } from '../src/catch/schedule';
import { scoreTrip } from '../src/characters/inspector';
import type { FeverApi } from '../src/core/contracts';

// =====================================================================================
// Targets (SPEC §4)
// =====================================================================================

interface Target {
  key: string;
  label: string;
  min: number;
  max: number;
}
const TARGETS: readonly Target[] = [
  { key: 'firstSell', label: 'First sell', min: 45, max: 90 },
  { key: 'firstUpgrade', label: 'First upgrade', min: 0, max: 120 },
  { key: 'firstEgg', label: 'First egg', min: 240, max: 480 },
  { key: 'd75', label: '75 m (Stone)', min: 8 * 60, max: 15 * 60 },
  { key: 'd175', label: '175 m (Basalt)', min: 25 * 60, max: 45 * 60 },
  { key: 'd375', label: '375 m (Crystal)', min: 60 * 60, max: 100 * 60 },
  { key: 'd1000', label: '1000 m (Gerald)', min: 3 * 3600, max: 5 * 3600 },
  { key: 'maxGap', label: 'Max gap between purchases (1st hour)', min: 0, max: 240 },
];
const DEPTH_KEYS = ['d75', 'd175', 'd375', 'd1000'];
/** Depths whose first-reach time (and earnings so far) the sim records: milestones + egg unlocks. */
const WATCH_DEPTHS: readonly number[] = [...new Set([75, 175, 375, 1000, ...BUYABLE_EGGS.map((k) => BALANCE.pets.eggs[k].unlockDepth)])].filter((m) => m > 0).sort((a, b) => a - b);

/**
 * Roadmap Phase 2: minimum share of play time with control (not riding, not at the surface), for
 * every checked profile. The roadmap aimed at 70%; 60% is the floor that holds together with the
 * SPEC §4 windows and purchase gaps across seeds (DECISIONS "Roadmap Phase 2": longer trips raise
 * control time but stretch the first-hour purchase gaps). Before Phase 2 every profile sat near 44%.
 * Roadmap Phase 8: 75%, with quicker surface visits and rides up with Ride Catch counting as play.
 */
const CONTROL_MIN_PCT = 75;
/** Roadmap Phase 8: the mean surface visit (seconds), every checked profile. The roadmap's target is ~8 s. */
const VISIT_MAX_S = 10;

/**
 * Roadmap Phase 3 "done when": past 375 m, something new (a goal or a set piece, see Sim.moments)
 * at least every 10 minutes, until the run ends (Gerald plus the Void minutes). Checked at 11: the
 * late game's heartbeat is a Mother Lode race every other 5-minute slot, which lands up to a minute
 * late when the miner is on the lawn as its slot opens (p2.lode.spawnWindowS). Over 12 seeds x 7
 * checked profiles the longest gap is at most 10:49 (DECISIONS "Roadmap Phase 3").
 */
const CADENCE_MAX_S = 11 * 60;

/**
 * Roadmap Phase 7 "mechanic met": in each of the five layers with a block mechanic (Topsoil worms,
 * Clay pots, Stone fault lines, Basalt gas pockets, Crystal clusters), a player meets it on average
 * at least every MEET_MAX_MEAN_S seconds underground in that layer (the roadmap's 30–45 s). Magma's
 * heat and the Void's drift act all the time, so they are not counted. Sets off within MEET_MERGE_S
 * of each other (a combo run, one blast lighting the next pocket) are one meeting.
 */
const MEET_MAX_MEAN_S = 45;
const MEET_MERGE_S = 3;
const MEET_LAYERS = 5;

/** Rows that are deadlines only for the non-greedy profiles (see targetsFor). */
const DIVER_DEADLINE_KEYS = [...DEPTH_KEYS, 'firstEgg'];

/**
 * Checks per profile. The greedy player gets every SPEC §4 window. The hold-Space and sidestep
 * players get the same loop targets (first sell, first upgrade, purchase gaps) and the depth and
 * first-egg targets as DEADLINES only: they skip the walls, so they reach each depth sooner than
 * the greedy player (SPEC §4 defines those windows for the greedy pattern; DECISIONS.md, Phase 4),
 * and they reach the Miner's Camp at ~2 min, whose chest (paid like the game, QA R2-02) buys the
 * Dirt Egg right away.
 */
function targetsFor(profile: SimProfile): Target[] {
  if (profile === 'greedy') return TARGETS.slice();
  return TARGETS.map((t) => (DIVER_DEADLINE_KEYS.includes(t.key) ? { ...t, label: `${t.label}, by`, min: 0 } : t));
}

/** Every room's loot must be dug out by every profile that passes the room (QA R1-03). */
const ROOM_LOOT_LABEL: Record<string, string> = {
  chest: 'chest opened',
  egg: 'Fossil Egg dug out',
  fossil: 'fossil piece dug out',
};

/** Buyable eggs past the Dirt Egg: their base price is earned within this long after unlock (QA R1-30). */
const EGG_AFFORD_MAX_S = 10 * 60;

export interface MilestoneRow {
  key: string;
  label: string;
  t: number | null;
  min: number;
  max: number;
  pass: boolean;
  /** Target column text when it is not a time window. */
  targetText?: string;
  /** Value column text when it is not a time (e.g. a share). */
  valueText?: string;
}

export interface SimResult {
  ok: boolean;
  rows: MilestoneRow[];
  /** Human-readable report (table + details). */
  report: string;
  trips: number;
  rumbles: number;
  purchases: number;
  pets: number;
  layerEntryS: (number | null)[];
  finalDepth: number;
  /** Average seconds per block the player dug (gameplay guard rail). */
  secPerBlock: number;
  /** Share of all broken blocks broken by Digger pets. */
  petBreakShare: number;
  profile: SimProfile;
  /** Sell times (s). */
  sellTimes: number[];
  /** Coins earned in total. */
  totalEarned: number;
  /** Column the player dug at the end (SPAWN_X unless a sidestep profile stepped over). */
  shaftX: number;
  /** Sidestep profiles: when the player stepped over (s), else null. */
  sidestepAt: number | null;
  /** First sell (s), null if none. */
  firstSellAt: number | null;
  /** Roadmap Phase 7: per layer, how often its mechanic was met (MeetStat). */
  met: MeetStat[];
  /** Roadmap Phase 7: Dig Fevers fired, and seconds underground (dig + move) per Fever (0 if none). */
  fevers: number;
  feverEveryS: number;
}

export interface SimOptions {
  seed?: number;
  /** Stop after this much simulated play (h). */
  maxHours?: number;
  /** Extra minutes simulated in the Void after reaching 1000 m (exercise §3.1 Void). */
  voidMinutes?: number;
  verbose?: boolean;
  /** Player profile (default greedy). */
  profile?: SimProfile;
}

// =====================================================================================
// Sim world: the REAL field-1 world (createWorld over generateCell(fieldSeed(1), x, y, out))
// =====================================================================================

/** Rows the sim may dig (the Void below Gerald is endless; no run gets near this). */
const WORLD_ROWS = 1400;

/** Simulated player profiles (see the header). */
export type SimProfile =
  | 'greedy'
  | 'holdSpace'
  | 'sidestep1'
  | 'sidestep2'
  | 'sidestepLeft1'
  | 'earlyStep1'
  | 'earlyStepLeft1'
  | 'column'
  | 'columnSidestep'
  | 'columnEarlyStep';
/** Profiles whose checks gate `npm run sim` (the column profiles are printed for information). */
export const CHECKED_PROFILES: readonly SimProfile[] = ['greedy', 'holdSpace', 'sidestep1', 'sidestep2', 'sidestepLeft1', 'earlyStep1', 'earlyStepLeft1'];
/** Every profile `npm run sim` prints, in order. */
export const ALL_PROFILES: readonly SimProfile[] = ['greedy', 'holdSpace', 'sidestep1', 'sidestep2', 'sidestepLeft1', 'earlyStep1', 'earlyStepLeft1', 'column', 'columnSidestep', 'columnEarlyStep'];
/**
 * Sidestep profiles (QA R2-01): players who, when the sideways hint would show (the first trip
 * after the first sell), step this many columns sideways and dig that column from then on
 * (+1 = x 26, +2 = x 27, -1 = x 24). sidestep1/2/Left1 dig like hold-Space (adjacent gems); columnSidestep never
 * digs sideways again (one press of D, then only Space, like QA's browser player).
 */
export const SIDESTEP_COLS: Partial<Record<SimProfile, number>> = { sidestep1: 1, sidestep2: 2, sidestepLeft1: -1, columnSidestep: 1 };
/**
 * Early-step profiles (QA R3-01): players who step one column over at EARLY_STEP_ROW (2 m), on the
 * first trip, before any sell, and dig that column from then on. Since R3-01 the first hole itself
 * is always the spawn column (a step on the lawn no longer moves it), so this is the earliest
 * sideways step left. earlyStep1/Left1 dig like hold-Space (adjacent gems); columnEarlyStep never
 * digs sideways again (QA's EARLY-D bot: one press of D at the top, then only Space).
 */
export const EARLY_STEP_COLS: Partial<Record<SimProfile, number>> = { earlyStep1: 1, earlyStepLeft1: -1, columnEarlyStep: 1 };
/** Row the early-step profiles step over in (row 1 = 2 m). */
export const EARLY_STEP_ROW = 1;
/** Pure hold-Space profiles: never dig sideways, the e2e test's short surface visits. */
const COLUMN_PROFILES: readonly SimProfile[] = ['column', 'columnSidestep', 'columnEarlyStep'];

/** Player-behaviour assumptions of the greedy sim (not game tunables). */
const POLICY = {
  /** Extra purchases in one visit must score at least this fraction of the best item within ~3 trips. */
  patience: 0.5,
  /** Seconds per purchase click (find the tab, tap Buy). */
  purchaseS: 1,
  /** Seconds of the hatch moment watched before skipping. */
  hatchS: 3,
  /** Seconds spent on a Weird Find card. */
  cardS: 2.5,
  /** Seconds of a Buried Room discovery (light-up, camera nudge, note). */
  roomS: 3,
  /** Relative value a player puts on comfort upgrades the rate model cannot see (big lamp, Night Shift). */
  comfortGain: 0.015,
  /** Column profile (e2e mirror): seconds per surface visit (stamp, sell, buy, ride down clicks). */
  e2eSurfaceS: 4,
  /** Roadmap Phase 8: share of Ride Catch items caught, and the share of catches that are perfect. */
  catchRate: 0.75,
  perfectShare: 0.3,
};

// =====================================================================================
// The simulated session
// =====================================================================================

interface SimPlayer {
  x: number;
  y: number;
  facing: -1 | 1;
  mode: string;
  atSurface: boolean;
}

const fmt = (s: number | null): string => {
  if (s === null) return '—';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = Math.floor(s % 60);
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : `${m}:${String(ss).padStart(2, '0')}`;
};

class Sim {
  readonly b = BALANCE;
  t = 0;
  readonly bus = new EventBus();
  readonly clock = new TestClock(1_750_000_000_000);
  readonly ctx: Ctx;
  readonly world: WorldApi;
  readonly profile: SimProfile;
  readonly eco: EconomyApi;
  readonly pets: PetsApi;
  readonly player: SimPlayer = { x: SPAWN_X, y: SURFACE_Y, facing: 1, mode: 'idle', atSurface: true };
  readonly decide: Rng;

  // mechanics state
  heat = 0;
  slowed = false;
  boostUntil = -1;
  comboColor = -1;
  comboT = -1e9;
  comboMult = 1;
  lastRumbleT = -1e9;
  rumbleNow = false;
  driftTokens = 0;
  lastSlot = -1;
  /** Roadmap Phase 7: the game's Dig Fever meter. */
  readonly fever = new FeverMeter(BALANCE);
  /** When the first Fever was fired (s), or null. */
  feverFirstAt: number | null = null;
  /** Seconds of Fever burned in each layer (report). */
  feverS = [0, 0, 0, 0, 0, 0, 0];
  readonly eventOffsetS: number;
  rowDone = new Uint8Array(4096);
  faultTmp: number[] = [];

  // bookkeeping
  firstSell: number | null = null;
  firstUpgrade: number | null = null;
  firstEgg: number | null = null;
  depthAt = new Map<number, number>();
  purchaseTimes: number[] = [];
  trips = 0;
  rumbles = 0;
  layerEntry: (number | null)[] = [0, null, null, null, null, null, null];
  layerCoins = [0, 0, 0, 0, 0, 0, 0];
  sellTimes: number[] = [];
  /** totalEarned right after each sell (same order as sellTimes). */
  sellEarned: number[] = [];
  /** 'roomId:chest' / 'roomId:egg' / 'roomId:fossil' -> time the loot was dug out. */
  roomLoot = new Map<string, number>();
  /** totalEarned when a depth (milestone or egg unlock) was first reached. */
  earnedAtDepth = new Map<number, number>();
  log: string[] = [];
  verbose: boolean;
  lastTripCoins = 0;

  /** Column the player digs down (the spawn column; a sidestep profile moves it once). */
  shaftX = SPAWN_X;
  /** Sidestep profiles: when (s) and at which row the player stepped over (null = not yet). */
  sidestepAt: number | null = null;
  sidestepRow = -1;
  private readonly lootCell = emptyCell();

  constructor(seed: number, verbose: boolean, profile: SimProfile) {
    this.verbose = verbose;
    this.profile = profile;
    this.decide = new Rng(seed ^ 0x5eed);
    this.eventOffsetS = 137;
    const sim = this;
    const mechanics: MechanicsApi = {
      update() {},
      digSpeedMult: () => sim.speedMult(),
      wormBoostLeft: () => Math.max(0, sim.boostUntil - sim.t),
      heat01: () => sim.heat,
      heatSlowed: () => sim.slowed,
      combo: () => ({ mult: sim.comboMult, count: 0, color: sim.comboColor, timeLeft: 0 }),
      onCrystalBroken(color: number): number {
        const win = BALANCE.mechanics.crystal.comboWindowS;
        if (color === sim.comboColor && sim.t - sim.comboT <= win) sim.comboMult = Math.min(BALANCE.mechanics.crystal.maxMult, sim.comboMult + 1);
        else sim.comboMult = 1;
        sim.comboColor = color;
        sim.comboT = sim.t;
        // Roadmap Phase 7: a combo step stokes the Fever meter (the game's 'combo' event).
        if (sim.comboMult >= 2 && sim.feverOn()) sim.fever.combo(sim.comboMult);
        return sim.comboMult;
      },
      lampBonus: () => 0,
      isPhased: () => false,
      fuses: [],
    };
    const events: EventsApi = {
      update() {},
      active: () => null,
      next: () => ({ kind: 'goldRush', startsAt: 0 }),
      isActive: (k: EventKind) => sim.eventLive(k),
      trigger() {},
      wendy: () => null,
      lode: () => null,
    };
    const fever: FeverApi = {
      unlocked: () => sim.feverOn(),
      level01: () => sim.fever.level01,
      full: () => sim.fever.full,
      active: () => sim.fever.active,
      leftS: () => sim.fever.left,
      canFire: () => sim.fever.full,
      fire: () => sim.fever.fire(),
      powerMult: () => (sim.fever.active ? BALANCE.fever.powerMult : 1),
      oreMult: () => (sim.fever.active ? BALANCE.fever.oreMult : 1),
      update() {},
      debugSet() {},
    };
    const ctx = {
      fever,
      state: createInitialState(this.clock.now()),
      bus: this.bus,
      clock: this.clock,
      balance: BALANCE,
      rng: new Rng(seed),
      flags: { debug: false, capture: false, paused: false },
      mechanics,
      events,
      player: this.player as unknown as PlayerApi,
    } as unknown as Ctx;
    this.ctx = ctx;
    // The real world (field 1 = fieldSeed(1), the field every player digs first).
    this.world = createWorld(ctx);
    ctx.world = this.world;
    // Position-keyed rolls: reseed the gameplay Rng from the cell before each ore roll so one extra
    // or missing roll does not reshuffle every later jackpot (stable, tunable runs). Subscribed
    // before the economy so it runs first.
    this.seed = seed;
    this.bus.on('block:broken', (c) => this.reseed(c.x, c.y, 0x51));
    this.bus.on('ore:pulled', (p) => this.reseed(p.x, p.y, 0x52));
    this.eco = createEconomy(ctx);
    ctx.economy = this.eco;
    this.pets = createPets(ctx);
    ctx.pets = this.pets;
    this.bus.on('block:broken', (c) => {
      if (c.cause === 'wendy' || c.cause === 'debug') return;
      // Roadmap Phase 7: what the player breaks stokes the Fever meter (src/fever/fever.ts rules).
      if (c.cause !== 'pet' && this.feverOn() && !this.fever.active) {
        this.fever.broke(c.cause === 'dig' ? 'dig' : 'side', c.ore);
        if (c.special === SPECIAL.Worm || c.special === SPECIAL.Pot || c.special === SPECIAL.Gas || (c.special === SPECIAL.Fault && c.cause !== 'chain')) this.fever.broke('mech', -1);
      }
      this.breaksBy[c.cause] = (this.breaksBy[c.cause] ?? 0) + 1;
      if (c.ore >= 0) this.oreBy[c.cause] = (this.oreBy[c.cause] ?? 0) + 1;
      this.onBroken(c);
    });
    this.bus.on('ore:pulled', (p) => (this.oreBy[p.cause] = (this.oreBy[p.cause] ?? 0) + 1));
    // Roadmap Phase 3 cadence: a pet of a species never owned before is a new thing (the hatch reveal).
    this.bus.on('pet:hatched', (p) => {
      if (this.speciesSeen.has(p.species)) return;
      this.speciesSeen.add(p.species);
      this.moment('new pet species');
    });
    // Lane F marks the room in the game; the sim spends the discovery moment.
    this.bus.on('room:discovered', (r) => {
      if (this.state.rooms[r.roomId]) return;
      this.state.rooms[r.roomId] = true;
      this.moment(`room ${ROOM_DEFS[r.roomId]?.key ?? r.roomId}`);
      this.elapse(POLICY.roomS, 'surface');
    });
  }

  /** Wendy's castings waiting at (x, y) (state.pickups, a short list). */
  hasPickup(x: number, y: number): boolean {
    const l = this.state.pickups;
    for (let i = 0; i < l.length; i++) if (l[i].x === x && l[i].y === y) return true;
    return false;
  }

  /**
   * The player is now in cell (x, y), as the controller's arrive(): pick up a casting there, and
   * inside a Buried Room take all of its loot (src/world/roomLoot.ts, the game's own rule, QA R2-02).
   */
  enter(x: number, y: number): void {
    if (y < 0) return;
    if (this.hasPickup(x, y) && !this.full()) {
      const r = this.world.takePickup(x, y);
      if (r >= 0) {
        this.reseed(x, y, 0x56);
        this.eco.collectOre(x, y, r as RarityId, layerOfRow(y), 1);
      }
    }
    collectRoomLoot(this.world, x, y, this.lootCell);
    // Roadmap Phase 3: a profile that enters the Crystal Temple stops to ring its four chimes low
    // to high (lane P's estimate for a first-time player, p2.temple.simSolveS), then the sealed
    // chest breaks and this sim's Chest branch pays it like the Museum; the Crystal Egg hatches at
    // the surface like a fossil egg.
    // The pure hold-Space column players (they mirror the e2e bot) never dig sideways, so they
    // cannot reach the wall chimes: they pass the temple unsolved.
    if (!this.state.templeSolved && !this.profile.startsWith('column')) {
      const t = templeLayout(this.world.seed);
      if (t && x >= t.x0 && x < t.x0 + t.w && y >= t.y0 && y < t.y0 + t.h) {
        this.elapse(BALANCE.p2.temple.simSolveS, 'dig');
        if (solveTemple(this.world, this.state, this.bus)) this.moment('temple solved');
      }
    }
  }

  /**
   * Roadmap Phase 3 Mother Lode (src/events/events.ts, lane P): once the player qualifies
   * (p2.lode.minPlayS of play, p2.lode.minDepthM deep), 1 slot in 4 is a race. The sim races at the
   * first descent step inside the live window: the geode sits in the outer wall column on the
   * nemesis's side, mid-way down p2.lode.rowsBelow; the player digs across to it (the geode has
   * p2.lode.hpMult x HP), walks back and is paid one Mythic ore of the layer (x p2.lode.valueMult),
   * the game's payout. The real race lasts the same path x paceMult + slackS, so a player who goes
   * straight for it wins; the sim always does. Rows down to the geode are dug anyway.
   */
  lodeOn(): boolean {
    const L = this.b.p2.lode;
    return this.t >= L.minPlayS && this.state.fieldMaxDepth >= L.minDepthM;
  }
  lodeRaced = new Set<number>();
  speciesSeen = new Set<number>();
  maybeLode(): void {
    const slot = this.slotOf(this.t);
    const slotS = this.b.events.slotMs / 1000;
    const into = (this.t + this.eventOffsetS) % slotS;
    if (this.player.y < 0 || this.lodeRaced.has(slot) || this.eventKind(slot) !== 'motherLode' || into >= this.b.p2.lode.spawnWindowS) return;
    this.lodeRaced.add(slot);
    const L = this.b.p2.lode;
    const px = this.player.x;
    const gy = Math.min(WORLD_ROWS - 2, this.player.y + Math.round((L.rowsBelow[0] + L.rowsBelow[1]) / 2));
    const gx = DIG_MAX_X;
    let s = 0;
    for (let x = px + 1; x <= gx; x++) {
      if (!this.world.isSolid(x, gy)) continue;
      const hp = this.world.hpAt(x, gy) * (x === gx ? L.hpMult : 1) * this.eco.gateMult(layerOfRow(gy));
      s += Math.max(this.b.dig.minBreakS, hp / (this.eco.digPower() * this.speedMult()));
    }
    this.elapse(s, 'dig');
    this.elapse((2 * Math.max(0, gx - px)) / this.b.movement.walkCellsPerS, 'move');
    const coins = Math.max(1, Math.round(this.eco.oreValue(RARITY.Mythic, layerOfRow(gy), 0, false) * L.valueMult));
    this.eco.addCoins(coins, 'lode', gx, gy);
    this.state.stats.lodesWon++;
    this.lodes++;
    this.moment('mother lode');
  }
  lodes = 0;

  // ---- events (global clock, SPEC §9: 5-min slots, first 90 s live, rotating) -------------
  slotOf(t: number): number {
    return Math.floor((t + this.eventOffsetS) / (this.b.events.slotMs / 1000));
  }
  eventKind(slot: number): EventKind {
    // Roadmap Phase 3: a qualified player's Mother Lode slots replace that slot's usual event.
    if (this.lodeOn() && isLodeSlot(slot)) return 'motherLode';
    return EVENT_KINDS[slot % EVENT_KINDS.length];
  }
  eventLive(k: EventKind): boolean {
    const slotS = this.b.events.slotMs / 1000;
    const tt = this.t + this.eventOffsetS;
    return this.eventKind(this.slotOf(this.t)) === k && tt % slotS < this.b.events.activeMs / 1000;
  }

  /** Coins one ore of `layer` is worth right now: src/museum/museum.ts oreEquivalent (chest pricing). */
  oreEquivalent(layer: LayerId): number {
    const w = this.b.rarity.weightsByLayer[layer] ?? this.b.rarity.weightsByLayer[0];
    let tot = 0;
    let sum = 0;
    for (let r = 0; r < w.length; r++) {
      if (w[r] <= 0) continue;
      tot += w[r];
      sum += w[r] * this.eco.oreValue(r as RarityId, layer, 0, false);
    }
    return tot > 0 ? sum / tot : 1;
  }

  speedMult(): number {
    return (this.t < this.boostUntil ? 1 + this.b.mechanics.worm.digSpeedBonus : 1) * (this.slowed ? this.b.mechanics.heat.slowMult : 1) * (this.fever.active ? this.b.fever.powerMult : 1);
  }

  /** Roadmap Phase 7: the Fever meter fills (after fever.unlockTrips trips, like the game). */
  feverOn(): boolean {
    return this.state.stats.trips >= this.b.fever.unlockTrips || this.fever.fired > 0;
  }

  /** Every profile fires Dig Fever as soon as the meter is full, underground (the greedy way). */
  maybeFever(): void {
    if (this.player.y < 0 || !this.fever.full || this.fever.active) return;
    if (this.fever.fire()) {
      this.state.stats.fevers++;
      if (this.feverFirstAt === null) this.feverFirstAt = this.t;
    }
  }

  /** The 3-wide tunnel: a block dug during Dig Fever cracks the two cells beside it, across the dig. */
  feverCrack(x: number, y: number): void {
    if (y !== this.player.y) {
      this.world.breakCell(x - 1, y, 'fever');
      this.world.breakCell(x + 1, y, 'fever');
    } else {
      if (y - 1 >= 0) this.world.breakCell(x, y - 1, 'fever');
      this.world.breakCell(x, y + 1, 'fever');
    }
  }

  seed = 0;
  reseed(a: number, b: number, salt: number): void {
    (this.ctx.rng as Rng).state = hash4(this.seed, a, b, salt);
  }

  get state() {
    return this.ctx.state;
  }

  depth(): number {
    return depthOfRow(this.player.y);
  }

  // ---- Roadmap Phase 7: meeting each layer's mechanic -----------------------------------------
  /** Seconds underground (digging, walking, falling) per layer: the clock the meetings use. */
  layerClock = [0, 0, 0, 0, 0, 0, 0];
  /** Per layer: layer-clock times of each meeting of its signature mechanic. */
  meets: number[][] = [[], [], [], [], [], [], []];
  /**
   * The player set off this layer's mechanic: a worm boost, a pot, a fault chain, a gas pocket or a
   * crystal (any cause but Wendy's). Breaks within MEET_MERGE_S of the last meeting (a combo run, a
   * blast lighting the next pocket) are the same meeting.
   */
  meet(layer: number): void {
    const L = layer | 0;
    if (L < 0 || L > 6) return;
    const t = this.layerClock[L];
    const m = this.meets[L];
    if (m.length > 0 && t - m[m.length - 1] < MEET_MERGE_S) return;
    m.push(t);
  }

  // ---- time --------------------------------------------------------------------------------
  /** Advance time. mode: 'dig' (heat builds), 'move' (underground, heat drains), 'ride', 'surface'. */
  private ticks = 0;
  timeBy = { dig: 0, move: 0, ride: 0, rideCatch: 0, surface: 0 };
  /** Roadmap Phase 8: surface visits, full stamps among them, and Ride Catch items / coins. */
  visits = 0;
  fullStamps = 0;
  bestGrade = -1;
  catchItems = 0;
  catchCoins = 0;
  breaksBy: Record<string, number> = {};
  oreBy: Record<string, number> = {};
  rowsFallen = 0;
  blocksDug = 0;
  deadline = Infinity;
  elapse(dt: number, mode: 'dig' | 'move' | 'ride' | 'rideCatch' | 'surface'): void {
    if ((++this.ticks & 4095) === 0 && Date.now() > this.deadline) throw new Error('sim watchdog');
    if (!Number.isFinite(dt) || dt < 0) throw new Error('sim: bad dt ' + dt + ' (' + mode + ')');
    this.timeBy[mode] += dt;
    let left = dt;
    while (left > 1e-9) {
      const step = Math.min(left, 0.25);
      left -= step;
      this.t += step;
      this.clock.advance(step);
      const underground = mode === 'dig' || mode === 'move';
      if (underground) this.layerClock[layerOfRow(Math.max(0, this.player.y))] += step;
      if (underground && layerOfRow(Math.max(0, this.player.y)) === LAYER.Magma) {
        const h = this.b.mechanics.heat;
        if (mode === 'dig') {
          this.heat = Math.min(1, this.heat + step * h.gainPerDigS * this.eco.heatGainMult());
          if (this.heat >= 1) this.slowed = true;
        }
        // Lane B: no passive cooling in Magma; only frost geodes (broken) and the surface reset heat.
      }
      if (underground && layerOfRow(Math.max(0, this.player.y)) === LAYER.Void) {
        this.driftTokens = Math.min(3, this.driftTokens + step / this.b.mechanics.void.driftIntervalS);
      }
      // Roadmap Phase 7: the Fever burns on game time; the meter fills while digging.
      if (this.fever.active) {
        this.feverS[layerOfRow(Math.max(0, this.player.y))] += step;
        this.fever.tick(step);
      } else if (mode === 'dig' && this.feverOn()) {
        this.fever.rate = feverRate(this.b, this.pets.strength('digger'));
        this.fever.digging(step);
      }
      const riding = mode === 'ride' || mode === 'rideCatch';
      this.player.mode = underground ? (mode === 'dig' ? 'dig' : 'walk') : riding ? 'lift' : 'idle';
      this.player.atSurface = !underground && !riding;
      if (underground) this.pets.update(step);
      const slot = this.slotOf(this.t);
      if (slot !== this.lastSlot) {
        this.lastSlot = slot;
        if (this.eventKind(slot) === 'wormMigration' && this.t > 1) this.wendyPass();
      }
    }
  }

  // ---- mechanics reacting to breaks (what Lane B does in the game) -----------------------
  onBroken(c: { x: number; y: number; special: number; layer: number; faultId: number; fossilSet: number; fossilPiece: number; roomId: number; cause: BreakCause }): void {
    if (c.cause === 'wendy' || c.cause === 'debug') return;
    const b = this.b;
    // Roadmap Phase 7: the layer's signature mechanic set off (a chain's own cells are one meeting).
    if (c.special === SPECIAL.Worm || c.special === SPECIAL.Pot || c.special === SPECIAL.Gas || c.special === SPECIAL.Crystal || (c.special === SPECIAL.Fault && c.cause !== 'chain')) this.meet(c.layer);
    switch (c.special) {
      case SPECIAL.Worm:
        this.boostUntil = this.t + b.mechanics.worm.durationS;
        break;
      case SPECIAL.Pot: {
        // Lane B: 10 x the expected value of one ore of the layer, priced like economy.oreValue.
        const coins = Math.max(1, Math.round(b.mechanics.pot.oreEquivalent * expectedOreValueAt(b, c.y, 0) * this.eco.permanentMult() * (this.eco.oreBoostActive() ? b.ads.oreBoostMult : 1)));
        this.eco.addCoins(coins, 'pot', c.x, c.y);
        this.layerCoins[c.layer] += coins;
        break;
      }
      case SPECIAL.Fault:
        if (c.cause !== 'chain' && c.faultId >= 0) {
          const n = this.world.faultLineCells(c.faultId, this.faultTmp);
          const cells = this.faultTmp.slice();
          for (let i = 0; i < n; i++) this.world.breakCell(cells[i * 2], cells[i * 2 + 1], 'chain');
        }
        break;
      case SPECIAL.Gas:
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx || dy) this.world.breakCell(c.x + dx, c.y + dy, 'blast');
        if (c.cause === 'dig') this.elapse(0.3, 'move');
        break;
      case SPECIAL.Frost:
        this.heat = 0;
        this.slowed = false;
        break;
      case SPECIAL.FossilPiece:
        if (c.fossilSet >= 0 && c.fossilPiece >= 0 && !this.state.fossils[c.fossilSet][c.fossilPiece]) this.moment('fossil piece');
        if (c.fossilSet >= 0 && c.fossilPiece >= 0) this.state.fossils[c.fossilSet][c.fossilPiece] = true;
        if (c.roomId >= 0 && !this.roomLoot.has(c.roomId + ':fossil')) this.roomLoot.set(c.roomId + ':fossil', this.t);
        break;
      case SPECIAL.FossilEgg:
        if (c.roomId >= 0 && !this.roomLoot.has(c.roomId + ':egg')) this.roomLoot.set(c.roomId + ':egg', this.t);
        break;
      case SPECIAL.Find:
        this.moment('weird find');
        this.elapse(POLICY.cardS, 'surface');
        break;
      case SPECIAL.Chest: {
        // Paid exactly like src/museum/museum.ts openChest: coinsOre x one ore of the layer (its
        // expected value at economy.oreValue), Epic ore into the backpack or its value in coins.
        const def = ROOM_DEFS[c.roomId];
        if (def) {
          if (!this.roomLoot.has(c.roomId + ':chest')) this.roomLoot.set(c.roomId + ':chest', this.t);
          const layer = c.layer as LayerId;
          let coins = def.loot.coinsOre > 0 ? Math.max(1, Math.round(def.loot.coinsOre * this.oreEquivalent(layer))) : 0;
          for (let i = 0; i < def.loot.epicOre; i++) {
            this.reseed(c.x + i, c.y, 0x55);
            if (this.full() || !this.eco.collectOre(c.x, c.y, RARITY.Epic, layer, 1)) coins += Math.max(1, Math.round(this.eco.oreValue(RARITY.Epic, layer, 0, false)));
          }
          if (coins > 0) this.eco.addCoins(coins, 'chest', c.x, c.y);
        }
        break;
      }
    }
    // Rumble roll (SPEC §6) on player digs.
    if (c.cause === 'dig') {
      const r = b.rumble;
      const fill = this.state.backpack.count / Math.max(1, this.eco.backpackCapacity());
      if (this.depth() > r.minDepth && fill >= r.minFill && this.t > r.firstSessionGraceS && this.t - this.lastRumbleT >= r.minIntervalS) {
        // Lane B: baseChancePerBreak x layerChanceMult x (fill / minFill) x (1 - supports).
        const p = r.baseChancePerBreak * r.layerChanceMult[layerOfRow(c.y)] * (fill / r.minFill) * (1 - this.eco.rumbleReduction());
        if (hash01(this.seed, c.x, c.y, 0x54) < p) {
          this.rumbleNow = true;
          this.lastRumbleT = this.t;
          this.rumbles++;
        }
      }
    }
  }

  /**
   * Wendy's 2-row tunnel 5..15 m below the current depth (never above wendyMinRow, never through a
   * room), cleared through world.breakCell(…, 'wendy') like src/events/wendy.ts, with Rare castings
   * on the tunnel floor every wendyCastingStep columns of the player's lane.
   */
  wendyPass(): void {
    const e = this.b.events;
    const rows = e.wendyTunnelRows;
    const base = Math.max(0, this.player.y >= 0 ? this.player.y : this.state.player.returnY);
    const span = e.wendyDepthOffset[1] - e.wendyDepthOffset[0] + 1;
    const pick = Math.floor(this.decide.next() * span);
    const rooms = this.world.rooms();
    let top = -1;
    for (let k = 0; k < span && top < 0; k++) {
      const y = Math.max(e.wendyMinRow, base + e.wendyDepthOffset[0] + ((pick + k) % span));
      let clash = false;
      for (const r of rooms) if (y <= r.y0 + r.h - 1 && y + rows - 1 >= r.y0) clash = true;
      if (!clash) top = y;
    }
    if (top < 0 || top + rows >= WORLD_ROWS) return;
    for (let x = DIG_MIN_X; x <= DIG_MAX_X; x++) for (let r = 0; r < rows; r++) this.world.breakCell(x, top + r, 'wendy');
    const floor = top + rows - 1;
    for (let x = PLAYER_X0; x <= PLAYER_X1; x += Math.max(1, e.wendyCastingStep)) if (!this.world.isSolid(x, floor)) this.world.addPickup(x, floor, RARITY.Rare);
  }

  /**
   * No room left: a full backpack and (Roadmap Phase 2) a full overflow past it. The column profiles
   * mirror the e2e hold-Space bot, which rides up as soon as the main backpack is full, so for them
   * a full backpack is the end of the trip.
   */
  full(): boolean {
    const bp = this.state.backpack;
    if (bp.count < this.eco.backpackCapacity()) return false;
    if (COLUMN_PROFILES.includes(this.profile)) return true;
    return (bp.extra ?? 0) >= this.eco.overflowCapacity();
  }
  mustLeave(): boolean {
    return this.full() || this.rumbleNow;
  }

  /** Player breaks (x, y): time = max(0.08, hp / (power x speed)). Returns false if it was already open. */
  dig(x: number, y: number): boolean {
    if (!this.world.isSolid(x, y)) return false;
    this.maybeFever();
    const c = this.world.getCell(x, y, emptyCell());
    const hp = c.special === SPECIAL.Chest ? 1 : c.hp;
    // Roadmap Phase 2 tool gate: rock that needs a better tool takes gateMult x longer (like the digger).
    let dt = Math.max(this.b.dig.minBreakS, (hp * this.eco.gateMult(c.layer)) / (this.eco.digPower() * this.speedMult()));
    if (c.special === SPECIAL.Phase) {
      const v = this.b.mechanics.void;
      dt += (v.phaseOnS / v.phaseCycleS) * (v.phaseOnS / 2);
    }
    this.player.facing = x < this.player.x ? -1 : 1;
    this.elapse(dt, 'dig');
    const before = this.state.backpack.value;
    const ok = this.world.breakCell(x, y, 'dig');
    if (ok) this.blocksDug++;
    if (ok && this.fever.active) this.feverCrack(x, y);
    this.layerCoins[layerOfRow(y)] += this.state.backpack.value - before;
    return ok;
  }

  isTarget(x: number, y: number, d: number, reach: number, sniff: boolean, c: CellInfo): boolean {
    this.world.getCell(x, y, c);
    if (this.hasPickup(x, y)) return d <= reach;
    if (!c.solid) return false;
    if (c.special === SPECIAL.FossilEgg || c.special === SPECIAL.FossilPiece || c.special === SPECIAL.Chest || c.special === SPECIAL.Find) return true;
    if (c.special === SPECIAL.Frost) return this.heat > 0.3;
    // The hold-Space player only steps aside for gems and glowing things right next to the shaft.
    if (this.profile !== 'greedy') return d <= reach && c.ore >= 0;
    // Visible beneficial specials: pots (coins), worms (boost), fault lines (chain), gas (blast).
    if (d <= reach && (c.special === SPECIAL.Pot || c.special === SPECIAL.Fault || c.special === SPECIAL.Gas)) return true;
    if (d <= reach && c.special === SPECIAL.Worm) return this.t >= this.boostUntil;
    if (c.ore < 0) return false;
    // Rare+ ore glints in the dark (SPEC §4), so it is visible beyond the lamp; Sniffers point at it too.
    return d <= reach || c.ore >= RARITY.Rare || (sniff && c.ore >= RARITY.Uncommon);
  }

  /** Farthest sideways cell this profile ever digs to (greedy: the lane + walls; column: 0; the hold-Space and sidestep players: 1). */
  sideReach(): number {
    return this.profile === 'greedy' ? MAX_REACH : COLUMN_PROFILES.includes(this.profile) ? 0 : 1;
  }

  /** Sideways pass over the row the player stands in. */
  processRow(y: number): void {
    if (this.rowDone[y]) return;
    const reach = Math.min(this.sideReach(), Math.floor(this.eco.lampRadius()));
    const sniff = this.pets.strength('sniffer') > 0;
    const inVoid = layerOfRow(y) === LAYER.Void;
    const c = emptyCell();
    const sx = this.shaftX;
    for (const side of [-1, 1] as const) {
      // Void drift: shaft-wall ore loosens on its own (no digging).
      if (inVoid) {
        const x1 = sx + side;
        this.world.getCell(x1, y, c);
        if (c.solid && c.ore >= 0) {
          if (this.driftTokens < 1) this.elapse((1 - this.driftTokens) * this.b.mechanics.void.driftIntervalS, 'move');
          this.driftTokens -= 1;
          this.world.pullOre(x1, y, 'void');
          if (this.mustLeave()) return;
        }
      }
      let far = 0;
      const maxD = this.sideReach();
      for (let d = 1; d <= maxD; d++) if (this.isTarget(sx + side * d, y, d, reach, sniff, c)) far = d;
      if (far === 0) continue;
      let walked = 0;
      for (let d = 1; d <= far; d++) {
        const x = sx + side * d;
        this.dig(x, y);
        if (this.world.isSolid(x, y)) break; // outside the diggable area
        this.player.x = x;
        this.enter(x, y);
        walked = d;
        this.elapse(1 / this.b.movement.walkCellsPerS, 'move');
        if (this.mustLeave()) break;
      }
      this.elapse(walked / this.b.movement.walkCellsPerS, 'move');
      this.player.x = sx;
      if (this.mustLeave()) return;
    }
    this.rowDone[y] = 1;
  }

  noteDepth(): void {
    const d = this.depth();
    const s = this.state;
    if (d > s.fieldMaxDepth) s.fieldMaxDepth = d;
    if (d > s.recordDepth) s.recordDepth = d;
    for (const m of WATCH_DEPTHS)
      if (d >= m && !this.depthAt.has(m)) {
        this.depthAt.set(m, this.t);
        this.earnedAtDepth.set(m, s.totalEarned);
        for (const egg of BUYABLE_EGGS) if (BALANCE.pets.eggs[egg].unlockDepth === m) this.moment(`${egg} egg unlocked`);
      }
    for (const m of BALANCE.inspector.certificateDepths)
      if (d >= m && !s.certificates.includes(m)) {
        s.certificates.push(m);
        this.moment(`certificate ${m} m`);
      }
    const L = layerOfRow(Math.max(0, this.player.y));
    if (this.layerEntry[L] === null) {
      this.moment(`layer ${LAYER_KEYS[L]}`);
      this.layerEntry[L] = this.t;
      this.layerTool[L] = `${BALANCE.tools.tiers[s.tool.tier].id}+${s.tool.level}`;
      this.layerTrip[L] = this.trips;
      this.layerEarned[L] = s.totalEarned;
    }
  }
  worldEnd = false;
  layerTool: string[] = ['shovel+0', '', '', '', '', '', ''];
  layerTrip: number[] = [0, 0, 0, 0, 0, 0, 0];
  layerEarned: number[] = [0, 0, 0, 0, 0, 0, 0];

  /**
   * Roadmap Phase 3 cadence: new goals and set pieces, in order. "New" means a first: a layer, a
   * Buried Room, a Weird Find, a fossil piece, a certificate, an egg unlocking, a new tool tier,
   * a new pet species, a solved temple; plus every Mother Lode race won (a race is a set piece each
   * time). Other repeats (Gold Rush and the like, upgrades, more pets of a species) are not counted.
   */
  moments: { t: number; depth: number; what: string }[] = [];
  moment(what: string): void {
    this.moments.push({ t: this.t, depth: this.state.fieldMaxDepth, what });
  }

  /** One trip underground: from the return point until full or rumble. */
  digTrip(stopDepth: number): void {
    const p = this.player;
    this.rumbleNow = false;
    while (!this.mustLeave()) {
      if (p.y >= EARLY_STEP_ROW) this.maybeEarlyStep();
      if (p.y >= 0) {
        this.processRow(p.y);
        if (this.mustLeave()) break;
      }
      if (this.depth() >= stopDepth) return;
      const below = p.y + 1;
      if (below >= WORLD_ROWS - 2) {
        this.worldEnd = true;
        return;
      }
      const sx = this.shaftX;
      this.dig(sx, below);
      if (this.world.isSolid(sx, below)) {
        if (this.mustLeave()) break;
        return; // unbreakable / end of the simulated world: nothing more to do this trip
      }
      // Fall through every open cell below (rooms, blast holes, tunnels).
      const fall = this.b.movement.fallCellsPerS * (layerOfRow(Math.max(0, p.y)) === LAYER.Void ? this.b.mechanics.void.fallMult : 1);
      let rows = 0;
      while (!this.world.isSolid(sx, p.y + 1) && p.y + 1 < WORLD_ROWS - 1) {
        p.y += 1;
        rows++;
        this.enter(sx, p.y);
      }
      this.rowsFallen += Math.max(0, rows - 1);
      this.elapse(rows / fall, 'move');
      this.noteDepth();
      this.maybeLode();
    }
  }

  /**
   * Sidestep profiles (QA R2-01): the first trip after the first sell is when the "dig sideways"
   * hint shows (Lane U gates it on a real sale). The player steps SIDESTEP_COLS columns over at the
   * return point (digging the cells on the way) and keeps that column as their shaft for good.
   */
  maybeSidestep(): void {
    const off = SIDESTEP_COLS[this.profile];
    if (!off || this.sidestepAt !== null || this.firstSell === null) return;
    this.stepOver(off);
  }

  /** Early-step profiles (QA R3-01): one column over at EARLY_STEP_ROW on the first trip, before any sell. */
  maybeEarlyStep(): void {
    const off = EARLY_STEP_COLS[this.profile];
    if (!off || this.sidestepAt !== null) return;
    this.stepOver(off);
  }

  /** Step `off` columns over from the spawn column at the current row (digging the way) and keep that column as the shaft. */
  stepOver(off: number): void {
    const p = this.player;
    if (p.y < 0) return;
    const dir = off > 0 ? 1 : -1;
    for (let d = 1; d <= Math.abs(off); d++) {
      const x = SPAWN_X + dir * d;
      this.dig(x, p.y);
      if (this.world.isSolid(x, p.y)) break;
      p.x = x;
      this.elapse(1 / this.b.movement.walkCellsPerS, 'move');
      this.enter(x, p.y);
    }
    this.shaftX = p.x;
    this.sidestepAt = this.t;
    this.sidestepRow = p.y;
  }

  // ---- shop (greedy best value) -------------------------------------------------------------
  private rateIn: RateInputs = { power: 1, speedMult: 1, capacity: 10, liftSpeed: 5, row: 0, reach: 3, luck: 0, valueMult: 1, overheadS: 8 };
  private rateOut = newRateResult();

  baseInputs(): RateInputs {
    const s = this.state;
    const r = this.rateIn;
    r.power = this.eco.digPower();
    r.speedMult = 1;
    r.capacity = this.eco.backpackCapacity();
    r.liftSpeed = this.eco.liftSpeed();
    r.row = Math.max(0, s.player.returnY, this.player.y);
    r.reach = Math.min(this.sideReach(), this.eco.lampRadius());
    r.luck = this.eco.luck();
    r.valueMult = this.eco.permanentMult();
    r.overheadS = this.b.economy.surfaceOverheadS;
    r.toolTier = s.tool.tier;
    r.overflowOn = this.eco.overflowCapacity() > 0;
    return r;
  }

  rate(inp: RateInputs): number {
    return tripRate(this.b, inp, this.rateOut).coinsPerS;
  }

  /** Relative gain of buying `kind` (0 if none). */
  gainOf(kind: ShopKind): number {
    const s = this.state;
    const inp = this.baseInputs();
    const r0 = this.rate(inp);
    if (r0 <= 0) return 0;
    const save = { ...inp };
    let g = 0;
    switch (kind) {
      case 'tool': {
        const t = { tier: s.tool.tier, level: s.tool.level };
        const has = s.tool.level < (t.tier === 0 ? this.b.tools.starterLevels : this.b.tools.levelsPerTier) || t.tier + 1 < this.b.tools.tiers.length;
        if (!has) return 0;
        const levelUp = s.tool.level < (t.tier === 0 ? this.b.tools.starterLevels : this.b.tools.levelsPerTier);
        const next = levelUp ? toolPower(this.b, t.tier, t.level + 1) : toolPower(this.b, t.tier + 1, 0);
        inp.power = next;
        // A new tier can also clear the tool gate of the work row's layer (Roadmap Phase 2).
        if (!levelUp) inp.toolTier = t.tier + 1;
        // Tools also speed descent into richer layers: worth more than the coin rate says.
        g = (this.rate(inp) / r0 - 1) * 1.6;
        break;
      }
      case 'backpack':
        inp.capacity = haulerCapacity(this.b, upgradeValue(this.b, 'backpack', s.upgrades.backpack + 1), this.pets.strength('hauler'));
        g = this.rate(inp) / r0 - 1;
        break;
      case 'liftSpeed':
        inp.liftSpeed = upgradeValue(this.b, 'liftSpeed', s.upgrades.liftSpeed + 1);
        g = this.rate(inp) / r0 - 1;
        break;
      case 'lamp': {
        // A player values the lamp for the ore it reveals (SPEC §4: outside the radius it is dark).
        const ore0 = tripRate(this.b, inp, this.rateOut).orePerRow;
        inp.reach = Math.min(this.sideReach(), upgradeValue(this.b, 'lamp', s.upgrades.lamp + 1) + this.b.pets.abilities.glow.lampBonus * this.pets.strength('glow'));
        g = 0.6 * (tripRate(this.b, inp, this.rateOut).orePerRow / ore0 - 1);
        // Past the diggable width a bigger lamp still shows more of the world (glints, rooms).
        if (g <= 0) g = POLICY.comfortGain;
        break;
      }
      case 'luck':
        inp.luck = Math.min(this.b.economy.luckCap, inp.luck + this.b.upgrades.luck.step);
        g = this.rate(inp) / r0 - 1;
        break;
      case 'supports':
        g = this.depth() > 30 || s.fieldMaxDepth > 30 ? 0.12 * this.b.upgrades.supports.step : 0;
        break;
      case 'cooling':
        g = layerOfRow(Math.max(0, s.player.returnY)) === LAYER.Magma ? 0.5 * this.b.upgrades.cooling.step : 0;
        break;
      case 'petSlots':
        g = this.state.pets.length > this.state.equipped.length ? this.bestBenchGain() : 0;
        break;
      case 'nightShift':
        g = POLICY.comfortGain; // offline time is not simulated; a small value like any player gives it
        break;
    }
    Object.assign(inp, save);
    return Math.max(0, g);
  }

  /** Expected relative gain of one pet with `ability` at `strength`. */
  petGain(ability: string, strength: number): number {
    const inp = this.baseInputs();
    const r0 = this.rate(inp);
    if (r0 <= 0) return 0;
    const save = { ...inp };
    let g = 0;
    switch (ability) {
      case 'hauler':
        inp.capacity = haulerCapacity(this.b, upgradeValue(this.b, 'backpack', this.state.upgrades.backpack), this.pets.strength('hauler') + strength);
        g = this.rate(inp) / r0 - 1;
        break;
      case 'lucky':
        inp.luck = Math.min(this.b.economy.luckCap, inp.luck + this.b.pets.abilities.lucky.luckBonus * strength);
        g = this.rate(inp) / r0 - 1;
        break;
      case 'glow':
        inp.reach = Math.min(this.sideReach(), inp.reach + this.b.pets.abilities.glow.lampBonus * strength);
        g = this.rate(inp) / r0 - 1;
        break;
      case 'digger':
        g = 0.05 * strength;
        break;
      case 'magnet':
        g = 0.05 * strength;
        break;
      case 'sniffer':
        g = 0.03 * strength;
        break;
      case 'cooler':
        g = layerOfRow(Math.max(0, this.state.player.returnY)) === LAYER.Magma ? 0.05 * strength : 0.002;
        break;
      default:
        g = 0.005 * strength;
    }
    Object.assign(inp, save);
    return Math.max(0, g);
  }

  equippedGain(slot: number): number {
    const id = this.state.equipped[slot];
    if (id < 0) return 0;
    const pet = this.state.pets.find((p) => p.id === id);
    if (!pet) return 0;
    return this.petGain(SPECIES[pet.species].ability, petStrengthOf(this.b, pet));
  }

  bestBenchGain(): number {
    let best = 0;
    const eq = new Set(this.state.equipped);
    for (const p of this.state.pets) if (!eq.has(p.id)) best = Math.max(best, this.petGain(SPECIES[p.species].ability, petStrengthOf(this.b, p)));
    return best;
  }

  eggGain(kind: EggKind): number {
    const w = kind === 'fossil' ? this.b.pets.fossilRarityWeights : this.b.pets.rarityWeights;
    let tw = 0;
    let es = 0;
    for (let i = 0; i < w.length; i++) {
      tw += w[i];
      es += w[i] * this.b.pets.rarityStrength[i];
    }
    const strength = es / tw;
    let g = 0;
    let n = 0;
    for (const sp of SPECIES) {
      if (sp.egg !== kind) continue;
      g += this.petGain(sp.ability, strength);
      n++;
    }
    g = n ? g / n : 0;
    const free = this.state.equipped.includes(-1);
    if (free) return g;
    let weakest = Infinity;
    for (let i = 0; i < this.state.equipped.length; i++) weakest = Math.min(weakest, this.equippedGain(i));
    // Slots full: the chance of a better pet, plus the collection itself (16 species x 5 rarities).
    return Math.max(POLICY.comfortGain, Math.max(0, g - weakest) * 0.5);
  }

  /** Equip a freshly hatched pet over the weakest one if it is better. */
  placePet(petId: number): void {
    const s = this.state;
    if (s.equipped.includes(petId)) return;
    const pet = s.pets.find((p) => p.id === petId);
    if (!pet) return;
    const g = this.petGain(SPECIES[pet.species].ability, petStrengthOf(this.b, pet));
    let worst = -1;
    let worstG = Infinity;
    for (let i = 0; i < s.equipped.length; i++) {
      const gi = this.equippedGain(i);
      if (gi < worstG) {
        worstG = gi;
        worst = i;
      }
    }
    if (worst >= 0 && g > worstG) this.pets.equip(petId, worst);
  }

  boughtNames: string[] = [];

  /** Every profile shops the same way (eggs, supports and luck included; QA R2-17). */
  shop(): number {
    let bought = 0;
    this.boughtNames.length = 0;
    const s = this.state;
    // "Hatches eggs when affordable" (SPEC §4): the first egg as soon as coins reach its price (the
    // FTUE hint points at the pedestal, SPEC §13); later eggs compete on value in the loop below.
    let eggPick: EggKind | null = null;
    let eggBest = 0;
    for (const egg of BUYABLE_EGGS) {
      if (this.firstEgg !== null) break;
      if (!this.pets.eggUnlocked(egg) || this.pets.eggPrice(egg) > s.coins) continue;
      const g = this.eggGain(egg) + 1e-9;
      if (g > eggBest) {
        eggBest = g;
        eggPick = egg;
      }
    }
    if (eggPick && this.pets.buyEgg(eggPick)) {
      const egg = s.eggs[s.eggs.length - 1];
      const pet = (this.reseed(this.state.pets.length, 7, 0x53), this.pets.hatch(egg.id));
      if (pet) this.placePet(pet.id);
      if (this.firstEgg === null) this.firstEgg = this.t;
      this.hatchMoment();
      this.purchaseTimes.push(this.t);
      this.boughtNames.push(`egg:${eggPick}`);
      bought++;
    }
    for (let guard = 0; guard < 200; guard++) {
      type Cand = { kind: ShopKind | 'egg'; egg?: EggKind; cost: number; score: number };
      const cands: Cand[] = [];
      for (const k of SHOP_KINDS) {
        const cost = nextCost(this.b, s, k);
        if (cost <= 0) continue;
        const g = this.gainOf(k);
        if (g <= 0) continue;
        cands.push({ kind: k, cost, score: g / cost });
      }
      for (const egg of BUYABLE_EGGS) {
        if (!this.pets.eggUnlocked(egg)) continue;
        const cost = this.pets.eggPrice(egg);
        const g = this.eggGain(egg);
        if (g > 0 && cost > 0) cands.push({ kind: 'egg', egg, cost, score: g / cost });
      }
      const horizon = s.coins + 3 * Math.max(this.lastTripCoins, 1);
      let bestAny: Cand | null = null;
      let bestAff: Cand | null = null;
      for (const c of cands) {
        if (c.cost <= horizon && (!bestAny || c.score > bestAny.score)) bestAny = c;
        if (c.cost <= s.coins && (!bestAff || c.score > bestAff.score)) bestAff = c;
      }
      // Always buy the best-value affordable item; further buys this visit only if they are not much
      // worse value than something within ~3 trips (saving for a better tool).
      if (!bestAff || !bestAny) break;
      if (bought > 0 && bestAff.score < POLICY.patience * bestAny.score) break;
      if (bestAff.kind === 'egg') {
        if (!this.pets.buyEgg(bestAff.egg!)) break;
        const egg = s.eggs[s.eggs.length - 1];
        const pet = (this.reseed(this.state.pets.length, 7, 0x53), this.pets.hatch(egg.id));
        if (pet) this.placePet(pet.id);
        if (this.firstEgg === null) this.firstEgg = this.t;
        this.hatchMoment();
      } else {
        const tierBefore = s.tool.tier;
        if (!this.eco.buy(bestAff.kind as 'tool' | UpgradeKind)) break;
        if (s.tool.tier > tierBefore) this.moment(`tool ${BALANCE.tools.tiers[s.tool.tier].id}`);
        if (this.firstUpgrade === null) this.firstUpgrade = this.t;
        // Roadmap Phase 8: the visit's first purchase is the hub's one-tap Buy and ride down.
        if (bought > 0) this.elapse(POLICY.purchaseS, 'surface');
      }
      this.purchaseTimes.push(this.t);
      this.boughtNames.push(bestAff.kind === 'egg' ? `egg:${bestAff.egg}` : bestAff.kind);
      bought++;
    }
    // Fossil eggs found underground: hatch them for free.
    for (const egg of s.eggs.slice()) {
      const pet = (this.reseed(this.state.pets.length, 7, 0x53), this.pets.hatch(egg.id));
      if (pet) this.placePet(pet.id);
      this.hatchMoment();
    }
    return bought;
  }

  // ---- Roadmap Phase 8: rides up and the grade stamp ------------------------------------------
  /** Total seconds of surface visits (mean = visitS / visits), and of pet hatches among them. */
  visitS = 0;
  hatchS = 0;

  /** A pet hatch watched before skipping (its own moment: the visit's waiting is counted apart). */
  hatchMoment(): void {
    this.elapse(POLICY.hatchS, 'surface');
    this.hatchS += POLICY.hatchS;
  }

  /** This trip's Hole Grade score, as the Inspector stamps it on arrival (inspector.ts scoreTrip). */
  tripGrade(): number {
    const s = this.state;
    const d = this.depth();
    const trip = { depthGained: Math.max(0, d - s.trip.startDepth), oreValue: s.trip.oreValue, finds: s.trip.finds, maxDepth: d };
    const v = scoreTrip(trip, d, this.eco, this.b);
    return Number.isFinite(v) ? v : 0;
  }

  /**
   * A ride up with Ride Catch (see the header): the Skip offer's hold, then the catch's items over
   * the rest of the ride, paid at the expected value of the policy's catch and perfect rates.
   */
  rideUp(rideS: number): void {
    const b = this.b;
    const hold = rideS > b.lift.skipRideMinS ? Math.min(b.lift.skipOfferS, rideS) : 0;
    const left = rideS - hold;
    const n = catchCount(b, left);
    if (n <= 0) {
      this.elapse(rideS, 'ride');
      return;
    }
    if (hold > 0) this.elapse(hold, 'ride');
    const rate = this.eco.earningRatePerS();
    this.elapse(left, 'rideCatch');
    const coins = n * expectedCatchValue(b, rate, POLICY.catchRate, POLICY.perfectShare);
    this.catchItems += n;
    this.catchCoins += coins;
    this.eco.addCoins(coins, 'catch');
  }

  // ---- whole run -------------------------------------------------------------------------------
  /** Set when the wall-clock watchdog stopped the run (tooling safety; never expected). */
  aborted = false;

  run(maxS: number, voidMinutes: number): void {
    const p = this.player;
    let voidUntil = Infinity;
    const wallStart = Date.now();
    this.deadline = wallStart + 40_000;
    while (this.t < maxS && this.t < voidUntil && !this.worldEnd) {
      if (Date.now() - wallStart > 40_000) {
        this.aborted = true;
        this.log.push(`ABORTED by watchdog at sim time ${fmt(this.t)}, depth ${this.depth()} m`);
        break;
      }
      // Ride down to the deepest point (SPEC §5).
      const s = this.state;
      if (s.player.returnY >= 0) {
        this.elapse(this.eco.rideSeconds(depthOfRow(s.player.returnY), 'down'), 'ride');
        p.y = s.player.returnY;
      } else p.y = SURFACE_Y;
      p.x = this.shaftX;
      s.trip = newTrip(this.depth());
      this.enter(p.x, p.y);
      this.maybeSidestep();
      const stopDepth = this.depthAt.has(1000) ? Infinity : 1000;
      try {
        this.digTrip(stopDepth);
      } catch (err) {
        this.aborted = true;
        this.log.push(`ABORTED: ${(err as Error).message} at sim time ${fmt(this.t)}, depth ${this.depth()} m, row ${p.y}`);
        break;
      }
      // Ride up (Roadmap Phase 8: with Ride Catch).
      s.player.returnY = p.y;
      const rideS = this.eco.rideSeconds(this.depth(), 'up');
      const gradeScore = this.tripGrade();
      this.rideUp(rideS);
      // The game counts a trip on arriving at the surface (controller); the overflow unlocks after the first.
      s.stats.trips += 1;
      this.heat = 0;
      this.slowed = false;
      p.y = SURFACE_Y;
      this.trips++;
      // Surface (Roadmap Phase 8): the ore sells on arrival; the big stamp only on the first trip
      // and record trips (inspector.ts), the short one otherwise; the hub's one tap.
      const visitAt = this.t;
      const surfaceS = COLUMN_PROFILES.includes(this.profile) ? POLICY.e2eSurfaceS : this.b.economy.surfaceOverheadS;
      const full = this.bestGrade < 0 || gradeScore > this.bestGrade + 1e-9;
      // The walk from the lift to the sell stand, where the backpack sells itself.
      this.elapse(surfaceS * 0.2, 'surface');
      const got = this.eco.sellAll();
      if (full) {
        this.bestGrade = gradeScore;
        this.fullStamps++;
        if (!COLUMN_PROFILES.includes(this.profile)) this.elapse(Math.max(0, this.b.inspector.gradeStampS - this.b.inspector.shortHoldS), 'surface');
      }
      // The short stamp's hold and a look at the hub (the one-tap buy is the first purchase).
      this.elapse(surfaceS * 0.4, 'surface');
      this.lastTripCoins = got;
      if (got > 0) {
        this.sellTimes.push(this.t);
        this.sellEarned.push(s.totalEarned);
      }
      if (got > 0 && this.firstSell === null) this.firstSell = this.t;
      const n = this.shop();
      this.elapse(surfaceS * 0.4, 'surface');
      this.visits++;
      this.visitS += this.t - visitAt;
      if (this.verbose)
        this.log.push(`${fmt(this.t)} trip ${this.trips} depth ${depthOfRow(s.player.returnY)} m sold ${got} bought ${n} coins ${Math.floor(s.coins)} tool ${s.tool.tier}+${s.tool.level} bp ${this.eco.backpackCapacity()} pets ${s.pets.length} lamp ${s.upgrades.lamp} [${this.boughtNames.join(' ')}]`);
      if (this.depthAt.has(1000) && voidUntil === Infinity) voidUntil = this.t + voidMinutes * 60;
    }
  }
}

// =====================================================================================
// Entry points
// =====================================================================================

const PROFILE_TITLE: Record<SimProfile, string> = {
  greedy: 'greedy player',
  holdSpace: 'hold-Space player (digs down; sideways only to adjacent visible gems)',
  sidestep1: 'sidestep +1 player (hold-Space; after the first sell steps 1 column over and stays there)',
  sidestep2: 'sidestep +2 player (hold-Space; after the first sell steps 2 columns over and stays there)',
  sidestepLeft1: 'sidestep -1 player (hold-Space; after the first sell steps 1 column the other way and stays there)',
  earlyStep1: 'earlyStep +1 player (hold-Space; steps 1 column over at 2 m, before the first sell, and stays there)',
  earlyStepLeft1: 'earlyStep -1 player (hold-Space; steps 1 column the other way at 2 m, before the first sell, and stays there)',
  column: 'pure hold-Space player (never sideways, full shop; information only)',
  columnSidestep: 'pure hold-Space player who steps 1 column over after the first sell (information only)',
  columnEarlyStep: 'pure hold-Space player who steps 1 column over at 2 m, before the first sell (QA EARLY-D; information only)',
};

export function runSim(opts: SimOptions = {}): SimResult {
  const profile = opts.profile ?? 'greedy';
  const sim = new Sim(opts.seed ?? 20261129, !!opts.verbose, profile);
  sim.run((opts.maxHours ?? 6) * 3600, opts.voidMinutes ?? 10);

  // Max gap between purchases in the first hour: the longest stretch of minutes 0..60 without a
  // purchase (a gap that runs past 60:00 counts only up to 60:00, and past the run's end only up to
  // its end: a run that stops at Gerald before the hour, voidMinutes 0, has no play after it).
  const hourEnd = Math.min(3600, sim.t);
  let maxGap = 0;
  let maxGapAt = 0;
  let prev = 0;
  for (const t of sim.purchaseTimes) {
    if (prev >= hourEnd) break;
    const gap = Math.min(t, hourEnd) - prev;
    if (gap > maxGap) {
      maxGap = gap;
      maxGapAt = prev;
    }
    prev = t;
  }
  if (prev < hourEnd && hourEnd - prev > maxGap) {
    maxGap = hourEnd - prev;
    maxGapAt = prev;
  }

  const value = (k: string): number | null => {
    switch (k) {
      case 'firstSell':
        return sim.firstSell;
      case 'firstUpgrade':
        return sim.firstUpgrade;
      case 'firstEgg':
        return sim.firstEgg;
      case 'maxGap':
        return maxGap;
      default:
        return sim.depthAt.get(Number(k.slice(1))) ?? null;
    }
  };
  const rows: MilestoneRow[] = targetsFor(profile).map((tg) => {
    const t = value(tg.key);
    return { key: tg.key, label: tg.label, t, min: tg.min, max: tg.max, pass: t !== null && t >= tg.min && t <= tg.max };
  });

  // QA R1-03: the loot of every Buried Room the player passed was dug out (not fallen past).
  const placed = sim.world.rooms();
  for (const room of placed) {
    const def = ROOM_DEFS[room.roomId];
    if (!def) continue;
    const kinds: string[] = [];
    // Roadmap Phase 3: 'S' is the Crystal Temple's sealed chest (opened by the chimes).
    if (def.template.some((r) => r.includes('C') || r.includes('S'))) kinds.push('chest');
    if (def.template.some((r) => r.includes('E'))) kinds.push('egg');
    if (def.fossil && def.template.some((r) => r.includes('F'))) kinds.push('fossil');
    const passed = s0FieldDepth(sim) >= room.y0 + room.h + 1;
    for (const k of kinds) {
      const t = sim.roomLoot.get(room.roomId + ':' + k) ?? null;
      rows.push({ key: `room.${def.key}.${k}`, label: `${def.key}: ${ROOM_LOOT_LABEL[k]}`, t, min: 0, max: Infinity, pass: !passed || t !== null, targetText: 'when passed' });
    }
  }

  // QA R1-30: each buyable egg past the Dirt Egg is earned within EGG_AFFORD_MAX_S of its unlock.
  for (const kind of BUYABLE_EGGS) {
    const e = BALANCE.pets.eggs[kind];
    if (e.unlockDepth <= 0) continue;
    const t0 = sim.depthAt.get(e.unlockDepth);
    let t: number | null = null;
    if (t0 !== undefined) {
      const base = sim.earnedAtDepth.get(e.unlockDepth) ?? 0;
      for (let i = 0; i < sim.sellTimes.length; i++)
        if (sim.sellTimes[i] >= t0 && sim.sellEarned[i] - base >= e.price) {
          t = sim.sellTimes[i] - t0;
          break;
        }
    }
    rows.push({ key: `egg.${kind}`, label: `${kind} egg (${formatNumber(e.price)}) earned after unlock`, t, min: 0, max: EGG_AFFORD_MAX_S, pass: t !== null && t <= EGG_AFFORD_MAX_S });
  }
  // Roadmap Phase 2: the share of play time with control (digging, walking, falling) against lift
  // rides and the surface. Checked for every checked profile; whole run. Roadmap Phase 8: rides up
  // with Ride Catch items count as control from the catch's opening.
  {
    const tb = sim.timeBy;
    const total = tb.dig + tb.move + tb.ride + tb.rideCatch + tb.surface;
    const share = total > 0 ? (tb.dig + tb.move + tb.rideCatch) / total : 0;
    const pct = Math.round(share * 1000) / 10;
    const floor = CONTROL_MIN_PCT;
    rows.push({ key: 'control', label: 'Control time (share of play)', t: pct, min: floor, max: 100, pass: pct >= floor, valueText: pct.toFixed(1) + '%', targetText: '≥ ' + floor + '%' });
  }
  // Roadmap Phase 8: the mean surface visit (arrival to riding down) without the pet hatches (a
  // hatch is its own moment, watched by choice), every checked profile.
  {
    const mean = sim.visits > 0 ? (sim.visitS - sim.hatchS) / sim.visits : 0;
    const v = Math.round(mean * 10) / 10;
    rows.push({ key: 'visit', label: 'Mean surface visit (pet hatches aside)', t: v, min: 0, max: VISIT_MAX_S, pass: v <= VISIT_MAX_S, valueText: v.toFixed(1) + ' s', targetText: '≤ ' + VISIT_MAX_S + ' s' });
  }
  // Roadmap Phase 3: the longest stretch past 375 m without a new goal or set piece.
  const cadence = cadenceOf(sim);
  rows.push({
    key: 'cadence',
    label: 'Longest gap without something new, past 375 m',
    t: cadence.gap,
    min: 0,
    max: CADENCE_MAX_S,
    pass: cadence.gap === null || cadence.gap <= CADENCE_MAX_S,
  });
  // Roadmap Phase 7: how often each layer's mechanic is met (mean seconds underground per meeting).
  const met = meetStats(sim);
  {
    let worst = 0;
    let worstL = 0;
    for (let L = 0; L < MEET_LAYERS; L++) {
      if (met[L].time <= 0) continue;
      if (met[L].mean > worst) {
        worst = met[L].mean;
        worstL = L;
      }
    }
    rows.push({
      key: 'met',
      label: `Layer mechanic met, every (mean, worst layer ${LAYER_KEYS[worstL]})`,
      t: worst,
      min: 0,
      max: MEET_MAX_MEAN_S,
      pass: worst <= MEET_MAX_MEAN_S,
      valueText: worst.toFixed(0) + ' s',
      targetText: '≤ ' + MEET_MAX_MEAN_S + ' s',
    });
  }
  const ok = !sim.aborted && rows.every((r) => r.pass);

  const lines: string[] = [];
  lines.push(`Deepest Hole pacing sim: ${PROFILE_TITLE[profile]} (no ads)`);
  if (SIDESTEP_COLS[profile] || EARLY_STEP_COLS[profile]) lines.push(`Stepped over to x = ${sim.shaftX} at ${fmt(sim.sidestepAt)}, ${depthOfRow(sim.sidestepRow)} m.`);
  lines.push('');
  lines.push('| Milestone | Time | Target | Result |');
  lines.push('|---|---|---|---|');
  for (const r of rows) lines.push(`| ${r.label} | ${r.valueText ?? fmt(r.t)} | ${r.targetText ?? `${fmt(r.min)} – ${fmt(r.max)}`} | ${r.pass ? 'PASS' : 'FAIL'} |`);
  lines.push('');
  const sells3 = sim.sellTimes.filter((t) => t <= 180).length;
  const sells10 = sim.sellTimes.filter((t) => t <= 600).length;
  lines.push(`Sells by 3:00: ${sells3} · by 10:00: ${sells10}. Mother Lode races won: ${sim.lodes}.`);
  {
    const fs0 = sim.state.stats.fevers;
    const firstAt = sim.feverFirstAt;
    lines.push(`Dig Fevers fired: ${fs0} (first at ${fmt(firstAt)}; one per ${fs0 > 0 ? fmt((sim.timeBy.dig + sim.timeBy.move) / fs0) : '—'} underground). Fever seconds by layer: ${sim.feverS.map((v) => v.toFixed(0)).join(' / ')}.`);
  }
  // QA R1-30: Void-era prices against what this run earns per minute in the Void.
  const v0 = sim.depthAt.get(1000);
  if (v0 !== undefined && sim.t > v0 + 60) {
    const perMin = ((sim.state.totalEarned - (sim.earnedAtDepth.get(1000) ?? 0)) / (sim.t - v0)) * 60;
    const tiers = BALANCE.tools.tiers;
    const mins = (c: number) => (perMin > 0 ? (c / perMin).toFixed(0) : '—');
    lines.push(
      `Void earnings ${formatNumber(perMin)}/min: ${tiers[6].id} ${formatNumber(tiers[6].cost)} = ${mins(tiers[6].cost)} min, ` +
        `${tiers[7].id} ${formatNumber(tiers[7].cost)} = ${mins(tiers[7].cost)} min, void egg ${formatNumber(BALANCE.pets.eggs.void.price)} = ${mins(BALANCE.pets.eggs.void.price)} min.`,
    );
  }
  const s = sim.state;
  const names = ['Topsoil', 'Clay', 'Stone', 'Basalt', 'Crystal', 'Magma', 'Void'];
  lines.push(`Longest purchase gap in the first hour starts at ${fmt(maxGapAt)}.`);
  if (cadence.gap !== null) {
    const past = sim.moments.filter((m) => m.t > (sim.depthAt.get(375) ?? Infinity));
    lines.push(`Longest gap past 375 m starts at ${fmt(cadence.at)}. New things past 375 m (${past.length}): ${past.map((m) => `${fmt(m.t)} ${m.what}`).join(', ')}.`);
  }
  lines.push('');
  lines.push('| Layer | Entered | Time in layer | Trips | Tool at entry | Earned in layer |');
  lines.push('|---|---|---|---|---|---|');
  for (let i = 0; i < names.length; i++) {
    const t0 = sim.layerEntry[i];
    const t1 = i + 1 < names.length ? sim.layerEntry[i + 1] : null;
    const e1 = i + 1 < names.length && t1 !== null ? sim.layerEarned[i + 1] : sim.state.totalEarned;
    const tr1 = i + 1 < names.length && t1 !== null ? sim.layerTrip[i + 1] : sim.trips;
    lines.push(`| ${names[i]} | ${fmt(t0)} | ${t0 === null ? '—' : fmt((t1 ?? sim.t) - t0)} | ${t0 === null ? '—' : tr1 - sim.layerTrip[i]} | ${sim.layerTool[i] || '—'} | ${t0 === null ? '—' : formatNumber(e1 - sim.layerEarned[i])} |`);
  }
  lines.push(
    `End: ${fmt(sim.t)} played, depth ${s.fieldMaxDepth} m, ${sim.trips} trips, ${sim.rumbles} rumbles, ${sim.purchaseTimes.length} purchases, ` +
      `tool ${BALANCE.tools.tiers[s.tool.tier].id}+${s.tool.level}, backpack ${sim.eco.backpackCapacity()}, lift ${sim.eco.liftSpeed()} m/s, ` +
      `lamp ${sim.eco.lampRadius().toFixed(1)}, luck ${(sim.eco.luck() * 100).toFixed(0)}%, pets ${s.pets.length} (equipped ${s.equipped.filter((v) => v >= 0).length}), ` +
      `coins ${Math.floor(s.coins)}, earned ${Math.floor(s.totalEarned)}`,
  );
  const tb = sim.timeBy;
  lines.push(`Time budget: digging ${fmt(tb.dig)} · walking/falling ${fmt(tb.move)} · lift rides ${fmt(tb.ride)} · rides with Ride Catch ${fmt(tb.rideCatch)} · surface ${fmt(tb.surface)} · ${sim.blocksDug} blocks dug by the player`);
  lines.push(
    `Surface visits: ${sim.visits} (mean ${(sim.visits > 0 ? sim.visitS / sim.visits : 0).toFixed(1)} s, ${(sim.visits > 0 ? (sim.visitS - sim.hatchS) / sim.visits : 0).toFixed(1)} s without the ${Math.round(sim.hatchS / POLICY.hatchS)} pet hatches; ${sim.fullStamps} big stamps) · Ride Catch: ${sim.catchItems} items, ${formatNumber(Math.floor(sim.catchCoins))} coins (${s.totalEarned > 0 ? ((100 * sim.catchCoins) / s.totalEarned).toFixed(1) : '0.0'}% of earnings)`,
  );
  lines.push(
    'Layer mechanic met (meetings, mean s, longest gap): ' +
      met
        .slice(0, MEET_LAYERS)
        .map((m, L) => `${names[L]} ${m.count} / ${m.time > 0 ? m.mean.toFixed(0) : '—'} / ${m.time > 0 ? fmt(m.maxGap) : '—'}`)
        .join(' · '),
  );
  lines.push(`Breaks by cause: ${JSON.stringify(sim.breaksBy)} · ore by source: ${JSON.stringify(sim.oreBy)} · rows skipped by falling: ${sim.rowsFallen}`);
  if (opts.verbose || sim.aborted) lines.push('', ...sim.log);
  return {
    ok,
    rows,
    report: lines.join('\n'),
    trips: sim.trips,
    rumbles: sim.rumbles,
    purchases: sim.purchaseTimes.length,
    pets: s.pets.length,
    layerEntryS: sim.layerEntry,
    finalDepth: s.fieldMaxDepth,
    secPerBlock: sim.timeBy.dig / Math.max(1, sim.blocksDug),
    petBreakShare: (sim.breaksBy.pet ?? 0) / Math.max(1, Object.values(sim.breaksBy).reduce((a, v) => a + v, 0)),
    profile,
    sellTimes: sim.sellTimes.slice(),
    totalEarned: s.totalEarned,
    shaftX: sim.shaftX,
    sidestepAt: sim.sidestepAt,
    firstSellAt: sim.firstSell,
    met,
    fevers: s.stats.fevers,
    feverEveryS: s.stats.fevers > 0 ? (sim.timeBy.dig + sim.timeBy.move) / s.stats.fevers : 0,
  };
}

/** Longest stretch (s) from reaching 375 m to the end of the run without a new moment, and where it starts. */
function cadenceOf(sim: Sim): { gap: number | null; at: number } {
  const t0 = sim.depthAt.get(375);
  if (t0 === undefined) return { gap: null, at: 0 };
  let prev = t0;
  let gap = 0;
  let at = t0;
  for (const m of sim.moments) {
    if (m.t <= t0) continue;
    if (m.t - prev > gap) {
      gap = m.t - prev;
      at = prev;
    }
    prev = m.t;
  }
  if (sim.t - prev > gap) {
    gap = sim.t - prev;
    at = prev;
  }
  return { gap, at };
}

/**
 * Roadmap Phase 7: per layer, seconds underground in it, meetings of its mechanic, the mean
 * (time / meetings; the whole time when there were none) and the longest stretch without one
 * (from entering the layer to the first, between meetings, and from the last to leaving).
 */
export interface MeetStat {
  time: number;
  count: number;
  mean: number;
  maxGap: number;
}
function meetStats(sim: Sim): MeetStat[] {
  const out: MeetStat[] = [];
  for (let L = 0; L < 7; L++) {
    const time = sim.layerClock[L];
    const m = sim.meets[L];
    let prev = 0;
    let maxGap = 0;
    for (const t of m) {
      if (t - prev > maxGap) maxGap = t - prev;
      prev = t;
    }
    if (time - prev > maxGap) maxGap = time - prev;
    out.push({ time, count: m.length, mean: time / Math.max(1, m.length), maxGap });
  }
  return out;
}

/** Deepest row the run reached (fieldMaxDepth is in metres = row + 1). */
function s0FieldDepth(sim: Sim): number {
  return sim.state.fieldMaxDepth - 1;
}

// =====================================================================================
// Tuning helper (`--tune N`): deterministic hill-climb over the cost/curve knobs below, scored by
// how far each milestone is outside its target band plus gameplay guard rails (frontier blocks must
// not take forever, pets must not do the digging). Prints the best `--set` list; values found this
// way are then written into src/config/balance.ts by hand.
// =====================================================================================

interface Knob {
  path: string;
  min: number;
  max: number;
  int?: boolean;
}
const KNOBS: readonly Knob[] = [
  { path: 'tools.tiers.2.cost', min: 300, max: 30_000 },
  { path: 'tools.tiers.3.cost', min: 5_000, max: 2_000_000 },
  { path: 'tools.tiers.4.cost', min: 100_000, max: 50_000_000 },
  { path: 'tools.tiers.5.cost', min: 1_000_000, max: 500_000_000 },
  { path: 'tools.tiers.6.cost', min: 20_000_000, max: 5e9 },
  { path: 'tools.tiers.7.cost', min: 300_000_000, max: 1e11 },
  { path: 'tools.levelBaseFrac', min: 0.015, max: 0.1 },
  { path: 'upgrades.backpack.base', min: 20, max: 400 },
  { path: 'upgrades.backpack.growth', min: 1.55, max: 4 },
  { path: 'upgrades.backpack.earlyLevels', min: 1, max: 8, int: true },
  { path: 'upgrades.backpack.lateStepFrac', min: 0.04, max: 0.18 },
  { path: 'upgrades.liftSpeed.base', min: 15, max: 200 },
  { path: 'upgrades.liftSpeed.growth', min: 1.55, max: 2.8 },
  { path: 'upgrades.lamp.base', min: 30, max: 1000 },
  { path: 'pets.eggs.dirt.price', min: 100, max: 1500 },
  { path: 'pets.eggs.stone.price', min: 1_000, max: 100_000 },
  { path: 'pets.eggs.crystal.price', min: 30_000, max: 5_000_000 },
  { path: 'pets.eggs.void.price', min: 500_000, max: 200_000_000 },
  { path: 'pets.eggPriceGrowth', min: 1.2, max: 2.4 },
  { path: 'world.spawnVein.everyByLayer.1', min: 2, max: 4, int: true },
  { path: 'world.spawnVein.everyByLayer.2', min: 2, max: 5, int: true },
  { path: 'world.spawnVein.everyByLayer.3', min: 2, max: 6, int: true },
  { path: 'world.spawnVein.everyByLayer.4', min: 2, max: 7, int: true },
  { path: 'world.spawnVein.everyByLayer.5', min: 2, max: 8, int: true },
  { path: 'world.spawnVein.everyByLayer.6', min: 2, max: 8, int: true },
  { path: 'world.wallOreMult', min: 1.75, max: 2.5 },
  { path: 'ftue.denseOreChance', min: 0.04, max: 0.16 },
  { path: 'ftue.topsoilOreChance', min: 0.05, max: 0.14 },
  { path: 'rumble.baseChancePerBreak', min: 0.004, max: 0.025 },
  { path: 'upgrades.supports.base', min: 60, max: 2000 },
  { path: 'upgrades.supports.growth', min: 1.2, max: 2.6 },
  { path: 'upgrades.liftSpeed.step', min: 0.75, max: 2 },
  { path: 'upgrades.cooling.base', min: 50_000, max: 3_000_000 },
  { path: 'pets.abilities.digger.powerFrac', min: 0.02, max: 0.1 },
  { path: 'pets.abilities.magnet.cooldownS', min: 45, max: 150 },
  { path: 'mechanics.heat.gainPerDigS', min: 0.02, max: 0.06 },
  { path: 'upgrades.luck.base', min: 80, max: 2000 },
  { path: 'upgrades.luck.growth', min: 1.2, max: 2.6 },
  { path: 'upgrades.lamp.growth', min: 1.3, max: 2.6 },
  // Roadmap Phase 2: the overflow's size and the tool gate's strength.
  { path: 'economy.overflow.capacityFrac', min: 0.35, max: 1 },
  { path: 'dig.underToolHpMult', min: 1.4, max: 3 },
  // Roadmap Phase 7: how hard the layer mechanics gather on the lane (the "mechanic met" check).
  { path: 'path.every.3', min: 12, max: 30, int: true },
  { path: 'path.every.1', min: 10, max: 24, int: true },
  { path: 'path.faultMult', min: 1.3, max: 3 },
  { path: 'path.lane.0', min: 1, max: 1.5 },
  // Roadmap Phase 8: quicker surface visits leave more of every minute for digging, so the depth
  // windows lean on how hard the rock is (the greedy player is limited by dig time, Phase 7), and
  // on how soon Dig Fever starts filling in the opening (the first egg's window).
  { path: 'layers.2.hp', min: 10, max: 16 },
  { path: 'layers.3.hp', min: 26, max: 42 },
  { path: 'layers.4.hp', min: 62, max: 100 },
  { path: 'layers.5.hp', min: 150, max: 230 },
  { path: 'fever.unlockTrips', min: 1, max: 3, int: true },
];

// Roadmap Phase 2: six seeds, so the tuner looks for a balance that holds across seeds, not one.
const TUNE_SEEDS = [20261129, 777, 4242, 1, 5, 12];
/**
 * Roadmap Phase 8: `--tune-canonical` scores the canonical seed only (what `npm run sim` and the
 * tests run): a quick polish after a full tune, to bring its last rows into their windows.
 */
let tuneCanonicalOnly = false;
/** Loss over every checked profile: the canonical seed in full, the other seeds at half weight. */
function tuneLoss(): { L: number; res: SimResult[] } {
  const res: SimResult[] = [];
  let L = 0;
  for (const profile of CHECKED_PROFILES) {
    const r = runSim({ seed: TUNE_SEEDS[0], maxHours: 5.6, voidMinutes: 10, profile });
    res.push(r);
    L += simLoss(r);
    if (!tuneCanonicalOnly) for (let i = 1; i < TUNE_SEEDS.length; i++) L += 0.5 * simLoss(runSim({ seed: TUNE_SEEDS[i], maxHours: 5.6, voidMinutes: 10, profile }));
  }
  return { L, res };
}

function getPath(path: string): number {
  let o: unknown = BALANCE;
  for (const k of path.split('.')) o = (o as Record<string, unknown>)[k];
  return o as number;
}
function setPath(path: string, v: number): void {
  const keys = path.split('.');
  let o = BALANCE as unknown as Record<string, unknown>;
  for (let k = 0; k < keys.length - 1; k++) o = o[keys[k]] as Record<string, unknown>;
  o[keys[keys.length - 1]] = v;
}

/** Lower is better. 0 = every milestone centred in its band and gameplay rails respected. */
export function simLoss(res: SimResult): number {
  let L = 0;
  for (const r of res.rows) {
    if (r.max === Infinity) {
      if (!r.pass) L += 40; // pass/fail checks (room loot)
      continue;
    }
    const lo = Math.max(r.min, 1);
    const mid = r.min > 0 ? Math.sqrt(lo * r.max) : r.max * 0.6;
    if (r.t === null) {
      L += 40;
      continue;
    }
    const t = Math.max(1, r.t);
    if (t < lo && r.min > 0) L += 30 * Math.log(lo / t) ** 2 + 1;
    else if (t > r.max) L += 30 * Math.log(t / r.max) ** 2 + 1;
    if (r.min > 0 || t > mid) L += 0.5 * Math.log(t / mid) ** 2;
  }
  if (res.secPerBlock > 2.6) L += 4 * (res.secPerBlock - 2.6) ** 2;
  if (res.petBreakShare > 0.35) L += 40 * (res.petBreakShare - 0.35) ** 2;
  // Roadmap Phase 8: the guard rails tests/c-sim.test.ts asserts count as failed checks.
  if (res.secPerBlock >= 3.4) L += 40;
  if (res.petBreakShare >= 0.4) L += 40;
  return L;
}

function tune(iterations: number, seed: number): void {
  const rng = new Rng(seed);
  // Roadmap Phase 8: every value is scored as printed (three significant digits), because the sim is
  // chaotic enough that the rounding alone can move a milestone by minutes.
  const q = (k: Knob, v: number): number => (k.int ? Math.round(v) : Number(v.toPrecision(3)));
  const cur = KNOBS.map((k) => q(k, getPath(k.path)));
  const apply = (vals: number[]) => KNOBS.forEach((k, i) => setPath(k.path, q(k, vals[i])));
  const overrides = (vals: readonly number[]) => KNOBS.map((k, i) => `--set ${k.path}=${q(k, vals[i])}`).join(' ');
  apply(cur);
  let best = cur.slice();
  let { L: bestL, res: bestRes } = tuneLoss();
  console.log(`tune start loss ${bestL.toFixed(3)}`);
  for (let it = 1; it <= iterations && bestL > 0; it++) {
    const cand = best.slice();
    const n = 1 + Math.floor(rng.next() * 3);
    for (let j = 0; j < n; j++) {
      const i = Math.floor(rng.next() * KNOBS.length);
      const k = KNOBS[i];
      if (k.int) {
        // Small integers: step by one.
        cand[i] = Math.min(k.max, Math.max(k.min, Math.round(cand[i]) + (rng.next() < 0.5 ? -1 : 1)));
        continue;
      }
      const span = Math.log(k.max / k.min);
      const step = (rng.next() * 2 - 1) * span * (0.05 + 0.2 * rng.next());
      cand[i] = Math.min(k.max, Math.max(k.min, cand[i] * Math.exp(step)));
    }
    for (let j = 0; j < cand.length; j++) cand[j] = q(KNOBS[j], cand[j]);
    apply(cand);
    const { L, res } = tuneLoss();
    if (L < bestL) {
      bestL = L;
      best = cand;
      bestRes = res;
      console.log(
        `it ${it}: loss ${L.toFixed(3)} ` +
          res
            .map((x) => `[${x.profile}] ` + x.rows.filter((r) => !r.pass || r.key.startsWith('d') || r.key.startsWith('first')).map((r) => `${r.key}=${fmt(r.t)}${r.pass ? '' : '!'}`).join(' ') + ` s/blk ${x.secPerBlock.toFixed(2)} pet ${(x.petBreakShare * 100).toFixed(0)}%`)
            .join(' '),
      );
      // The best so far, so a climb stopped early still leaves its result.
      console.log('  now: ' + overrides(best));
    }
  }
  apply(best);
  console.log('\nbest overrides:\n' + overrides(best));
  console.log('\n' + bestRes.map((x) => x.report).join('\n\n'));
}


/** `--set a.b.0.c=12` overrides on BALANCE (tuning experiments; never persisted). */
function applyOverrides(argv: readonly string[]): void {
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] !== '--set' || !argv[i + 1]) continue;
    const [path, raw] = argv[i + 1].split('=');
    const keys = path.split('.');
    let o: Record<string, unknown> = BALANCE as unknown as Record<string, unknown>;
    for (let k = 0; k < keys.length - 1; k++) o = o[keys[k]] as Record<string, unknown>;
    const v = Number(raw);
    o[keys[keys.length - 1]] = Number.isFinite(v) ? v : raw;
  }
}

export async function main(argv: readonly string[] = []): Promise<{ ok: boolean }> {
  applyOverrides(argv);
  const t0 = Date.now();
  const ti = argv.indexOf('--tune');
  if (ti >= 0) {
    // --tune-seed n: another walk through the same knobs (run several at once from one start).
    const tsi = argv.indexOf('--tune-seed');
    tuneCanonicalOnly = argv.includes('--tune-canonical');
    tune(Number(argv[ti + 1]) || 100, tsi >= 0 ? Number(argv[tsi + 1]) || 7 : 7);
    return { ok: true };
  }
  const hi = argv.indexOf('--hours');
  const si = argv.indexOf('--seed');
  const pi = argv.indexOf('--profile');
  const swi = argv.indexOf('--seeds');
  if (swi >= 0) {
    // Seed sweep: one line per profile and seed with the loop rows and any failed check.
    const seeds = String(argv[swi + 1] ?? '').split(',').map(Number).filter((n) => Number.isFinite(n));
    const list: SimProfile[] = pi >= 0 ? [argv[pi + 1] as SimProfile] : CHECKED_PROFILES.slice();
    let all = true;
    for (const profile of list) {
      let pass = 0;
      for (const seed of seeds) {
        const r = runSim({ profile, seed, maxHours: hi >= 0 ? Number(argv[hi + 1]) : undefined });
        const v = (k: string) => fmt(r.rows.find((x) => x.key === k)?.t ?? null);
        const failed = r.rows.filter((x) => !x.pass).map((x) => `${x.key}=${fmt(x.t)}`);
        if (r.ok) pass++;
        console.log(`${profile} seed ${seed}: sell ${v('firstSell')} upgrade ${v('firstUpgrade')} egg ${v('firstEgg')} gap ${v('maxGap')} gerald ${v('d1000')}${failed.length ? ' FAIL ' + failed.join(' ') : ''}`);
      }
      console.log(`${profile}: ${pass}/${seeds.length} seeds pass every check\n`);
      all = all && pass === seeds.length;
    }
    return { ok: all };
  }
  const base: SimOptions = { verbose: argv.includes('--verbose'), maxHours: hi >= 0 ? Number(argv[hi + 1]) : undefined, seed: si >= 0 ? Number(argv[si + 1]) : undefined };
  const profiles: SimProfile[] = pi >= 0 ? [argv[pi + 1] as SimProfile] : ALL_PROFILES.slice();
  let ok = true;
  for (const profile of profiles) {
    const res = runSim({ ...base, profile });
    console.log(res.report + '\n');
    if (CHECKED_PROFILES.includes(profile)) ok = ok && res.ok;
  }
  console.log(`sim ${ok ? 'OK' : 'FAILED'} (${Date.now() - t0} ms)`);
  return { ok };
}
