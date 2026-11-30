/**
 * GameState: the single source of persistent truth (SPEC §17). Lead-owned type.
 * Systems mutate it directly; Lane C's save.ts serializes it. Transient per-run state
 * (dig progress, heat, combos, fuses, rumble timers, animation) lives inside systems.
 */
import { BALANCE } from '../config/balance';
import { RowMask } from './dug';
import { SPAWN_X, SURFACE_Y, fieldSeed } from './field';
import type { AbilityId, EggKind, PetRarity, RarityId, UpgradeKind } from './ids';

export const SAVE_VERSION = 1;
export const FIND_COUNT = 40;
export const FOSSIL_SET_COUNT = 4;
export const FOSSIL_PIECES = 5;
/** Room order is fixed: index = roomId. P1 rooms first. */
export const ROOM_IDS = ['minersCamp', 'dinoNest', 'rowboat', 'crystalTemple', 'snackCupboard', 'alienPod'] as const;
export type RoomKey = (typeof ROOM_IDS)[number];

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
  /** Wall ms when the game was last seen running (offline earnings). */
  lastSeen: number;
  trip: TripStats;
  /** Totals for the grade/museum/stats. */
  stats: { trips: number; blocksBroken: number; oreMined: number; caveIns: number; rumblesEscaped: number };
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
    lastSeen: nowMs,
    trip: newTrip(0),
    stats: { trips: 0, blocksBroken: 0, oreMined: 0, caveIns: 0, rumblesEscaped: 0 },
  };
}

/** Ability helper type re-export for convenience. */
export type { AbilityId };
