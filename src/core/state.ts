/**
 * GameState: the single source of persistent truth (SPEC §17). Lead-owned type.
 * Systems mutate it directly; Lane C's save.ts serializes it. Transient per-run state
 * (dig progress, heat, combos, fuses, rumble timers, animation) lives inside systems.
 */
import { BALANCE } from '../config/balance';
import { RowMask } from './dug';
import { SPAWN_X, SURFACE_Y, fieldSeed } from './field';
import type { AbilityId, EggKind, PetRarity, RarityId, TwistId, UpgradeKind } from './ids';

export const SAVE_VERSION = 1;
export const FIND_COUNT = 40;
export const FOSSIL_SET_COUNT = 4;
export const FOSSIL_PIECES = 5;
/** Room order is fixed: index = roomId. P1 rooms first. */
export const ROOM_IDS = ['minersCamp', 'dinoNest', 'rowboat', 'crystalTemple', 'snackCupboard', 'alienPod'] as const;
export type RoomKey = (typeof ROOM_IDS)[number];

/** Roadmap Phase 3: Museum stamp slots (one per Work Order design; ORDER_DEFS.length <= this). */
export const STAMP_COUNT = 32;
/** EGG_KINDS.length (core/ids.ts), for arrays indexed by egg kind. */
export const EGG_KIND_COUNT = 5;
/** Roadmap Phase 3: Gerald finale keepsakes (lane G). */
export const KEEPSAKE_COUNT = 8;
/** Roadmap Phase 3: daily Work Orders per day. Slots 0..ORDER_DAILY-1 are daily, the last is weekly. */
export const ORDER_DAILY = 3;
export const ORDER_SLOTS = ORDER_DAILY + 1;

export interface OrderSlot {
  /** Index into ORDER_DEFS (src/orders/defs.ts); -1 = empty (not rolled yet). */
  def: number;
  target: number;
  progress: number;
  claimed: boolean;
}

export interface OrdersState {
  /** Local calendar date of the daily set, as YYYYMMDD (0 = never rolled). */
  day: number;
  /** Local date (YYYYMMDD) of the Monday that starts the weekly order's week (0 = never rolled). */
  week: number;
  /** ORDER_SLOTS entries: 0..ORDER_DAILY-1 daily, the last one weekly. */
  slots: OrderSlot[];
}

export function newOrdersState(): OrdersState {
  return { day: 0, week: 0, slots: Array.from({ length: ORDER_SLOTS }, () => ({ def: -1, target: 0, progress: 0, claimed: false })) };
}

export interface PetInstance {
  id: number;
  /** Index into SPECIES (src/pets/species.ts), 0..15. */
  species: number;
  rarity: PetRarity;
  /** P2 merge stars (0 = none). */
  stars: number;
}

export interface EggInstance {
  id: number;
  kind: EggKind;
}

export interface Pickup {
  x: number;
  y: number;
  rarity: RarityId;
}

export interface RivalState {
  /** Seed for this field's crews (skills, noise). */
  seed: number;
  /** Current depth in metres per rival, in RIVAL_LANES order (7 entries). */
  depths: number[];
  /** Skill factor 0.6..1.15 per rival. */
  skills: number[];
  /** Index (0..6) of the nemesis crew; always in a lane adjacent to the player. */
  nemesis: number;
  /** Crew name index per rival (into CREWS). */
  crewIds: number[];
  /** Wall ms of the last rival update (for offline advance). */
  lastUpdate: number;
}

export interface TripStats {
  startDepth: number;
  maxDepth: number;
  oreValue: number;
  finds: number;
  /** A cave-in revive (rewarded keep-backpack) was offered on this trip. */
  reviveOffered: boolean;
  /** A rewarded ad was watched on this trip. */
  rewardedWatched: boolean;
}

export interface GameState {
  version: number;
  /** Wall ms when this save was first created (first session start). */
  createdAt: number;
  sessionCount: number;
  /** Active play seconds across all sessions. */
  playTimeS: number;
  /** Active play seconds in the first session (rumble grace). */
  firstSessionPlayS: number;

  coins: number;
  totalEarned: number;

  tool: { tier: number; level: number };
  upgrades: Record<UpgradeKind, number>;

  /**
   * Ore carried. value already includes layer mult, mutations, gold rush, boosts. count never
   * exceeds the capacity; `extra` counts overflow ore past it (Roadmap Phase 2), whose (halved)
   * value is in `value` too and whose rarities are in `byRarity`.
   */
  backpack: { count: number; value: number; byRarity: number[]; extra: number };

  player: { x: number; y: number; returnX: number; returnY: number };
  /** All-time record depth in metres (SPEC §8 board shows it). */
  recordDepth: number;
  /** Deepest metres reached in the current field. */
  fieldMaxDepth: number;

  /** Dug cells of the diggable area (lane + both walls), per-row 9-bit masks. */
  dug: RowMask;
  /** Cells whose ore was pulled out without breaking (Void drift, Magnet). */
  oreTaken: RowMask;
  /** Loose collectibles lying in open cells (Wendy's castings). */
  pickups: Pickup[];

  pets: PetInstance[];
  eggs: EggInstance[];
  /** Pet ids per equip slot (length = slot count); -1 = empty. */
  equipped: number[];
  nextId: number;

  /** Wall-clock ms timestamps. Keys: see COOLDOWN keys in ARCHITECTURE.md. */
  cooldowns: Record<string, number>;

  rebirths: number;
  fieldNumber: number;
  rivals: RivalState;

  /** finds[id] = found (SPEC §10.1). Serialized as a bitset. */
  finds: boolean[];
  /** fossils[set][piece] (SPEC §10.2). */
  fossils: boolean[][];
  rooms: boolean[];
  /** Rooms ever discovered in any field (the Museum keeps them across rebirths). */
  roomsEver: boolean[];
  /** Certificate depths earned (100, 250, 500, 1000). */
  certificates: number[];
  geraldSeen: boolean;
  layersSeen: boolean[];
  mechanicsSeen: Record<string, boolean>;
  /** FTUE hint flags: shown once ever (SPEC §13). */
  hints: Record<string, boolean>;
  /** One-time happytime() flags (SPEC §14). */
  happy: { mythic: boolean; fossilSet: boolean; rebirth: boolean; motherLode: boolean };
  muted: boolean;
  /** Roadmap Phase 6: the Music toggle (the score is off; sounds and the Singing Hole still play). */
  musicOff: boolean;
  /** Wall ms when the game was last seen running (offline earnings). */
  lastSeen: number;
  trip: TripStats;
  /** Totals for the grade/museum/stats. */
  stats: {
    trips: number;
    blocksBroken: number;
    oreMined: number;
    caveIns: number;
    rumblesEscaped: number;
    /** Roadmap Phase 3 lifetime counters. */
    ordersClaimed: number;
    merges: number;
    lodesWon: number;
    finales: number;
    /** Roadmap Phase 7: Dig Fevers fired. */
    fevers: number;
    /** Roadmap Phase 8: Ride Catch items caught, and of those perfect. */
    catches: number;
    catchesPerfect: number;
  };

  // ---- Roadmap Phase 3: reasons to return ---------------------------------------------
  /** Inspector Work Orders (lane O, src/orders): ORDER_DAILY daily + 1 weekly. Kept on rebirth. */
  orders: OrdersState;
  /** Egg tokens (Work Order rewards): one buys any unlocked egg with no coins (lane P spends). Kept on rebirth. */
  eggTokens: number;
  /**
   * Eggs paid with a token so far, per EGG_KINDS index. They do not raise that egg's coin price
   * (src/pets/eggs.ts eggPrice). Kept on rebirth, like the pets they hatched.
   */
  tokenEggs: number[];
  /** Museum stamps: stamps[i] = Work Order design i claimed at least once (lane O). Kept on rebirth. */
  stamps: boolean[];
  /** Snacks from Gerald's Snack Cupboard (lane P grants; lane G's finale feeds them to Gerald). Reset on rebirth. */
  snacks: number;
  /** This field's twist (lane G). 'none' on Field #1. */
  twist: TwistId;
  /** The twist picked for the NEXT field in the rebirth tab (lane G); applied and cleared by the rebirth. */
  twistPick: TwistId;
  /** Gerald finale keepsakes earned (lane G grants; the Museum shows them). Kept on rebirth. */
  keepsakes: boolean[];
  /** Crystal Temple solved in this field (lane P). Reset on rebirth. */
  templeSolved: boolean;
  /** Roadmap Phase 7: Dig Fever meter points (0..BALANCE.fever.full). Kept across trips and rebirths. */
  fever: number;
  /**
   * Roadmap Phase 8: the best Hole Grade score stamped so far (-1 = none yet). A trip that beats it
   * gets the full stamp; others a short one. Kept across rebirths.
   */
  bestGradeScore: number;
}

/** Cooldown keys stored in state.cooldowns (wall ms). */
export const COOLDOWN = {
  oreBoostUntil: 'oreBoostUntil',
  oreBoostReadyAt: 'oreBoostReadyAt',
  skipRideReadyAt: 'skipRideReadyAt',
  keepBackpackReadyAt: 'keepBackpackReadyAt',
  adsHiddenUntil: 'adsHiddenUntil',
  lastRumbleAt: 'lastRumbleAt',
  guardReadyAt: 'guardReadyAt',
} as const;

export function newTrip(depth: number): TripStats {
  return { startDepth: depth, maxDepth: depth, oreValue: 0, finds: 0, reviveOffered: false, rewardedWatched: false };
}

export function createInitialState(nowMs: number): GameState {
  const upgrades = {} as Record<UpgradeKind, number>;
  for (const k of ['backpack', 'liftSpeed', 'lamp', 'luck', 'supports', 'cooling', 'nightShift', 'petSlots'] as UpgradeKind[]) upgrades[k] = 0;
  return {
    version: SAVE_VERSION,
    createdAt: nowMs,
    sessionCount: 1,
    playTimeS: 0,
    firstSessionPlayS: 0,
    coins: 0,
    totalEarned: 0,
    tool: { tier: 0, level: 0 },
    upgrades,
    backpack: { count: 0, value: 0, byRarity: [0, 0, 0, 0, 0, 0, 0], extra: 0 },
    player: { x: SPAWN_X, y: SURFACE_Y, returnX: SPAWN_X, returnY: SURFACE_Y },
    recordDepth: 0,
    fieldMaxDepth: 0,
    dug: new RowMask(),
    oreTaken: new RowMask(),
    pickups: [],
    pets: [],
    eggs: [],
    equipped: new Array(BALANCE.pets.slots.start).fill(-1),
    nextId: 1,
    cooldowns: {},
    rebirths: 0,
    fieldNumber: 1,
    rivals: { seed: fieldSeed(1), depths: [], skills: [], nemesis: -1, crewIds: [], lastUpdate: nowMs },
    finds: new Array(FIND_COUNT).fill(false),
    fossils: Array.from({ length: FOSSIL_SET_COUNT }, () => new Array(FOSSIL_PIECES).fill(false)),
    rooms: new Array(ROOM_IDS.length).fill(false),
    roomsEver: new Array(ROOM_IDS.length).fill(false),
    certificates: [],
    geraldSeen: false,
    layersSeen: [true, false, false, false, false, false, false],
    mechanicsSeen: {},
    hints: {},
    happy: { mythic: false, fossilSet: false, rebirth: false, motherLode: false },
    muted: false,
    musicOff: false,
    lastSeen: nowMs,
    trip: newTrip(0),
    stats: { trips: 0, blocksBroken: 0, oreMined: 0, caveIns: 0, rumblesEscaped: 0, ordersClaimed: 0, merges: 0, lodesWon: 0, finales: 0, fevers: 0, catches: 0, catchesPerfect: 0 },
    orders: newOrdersState(),
    eggTokens: 0,
    tokenEggs: new Array(EGG_KIND_COUNT).fill(0),
    stamps: new Array(STAMP_COUNT).fill(false),
    snacks: 0,
    twist: 'none',
    twistPick: 'none',
    keepsakes: new Array(KEEPSAKE_COUNT).fill(false),
    templeSolved: false,
    fever: 0,
    bestGradeScore: -1,
  };
}

/** Ability helper type re-export for convenience. */
export type { AbilityId };
