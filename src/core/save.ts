/**
 * Lane C. Save system (SPEC §17): one JSON blob under BALANCE.save.key via Platform.data.
 *
 *  - `version` + migration functions (MIGRATIONS[n] turns a vN blob into vN+1). A blob with no
 *    version is v0 (the Phase-0 prototype layout, see migrate0to1).
 *  - Row masks (dug cells, pulled ore) are per-row 9-bit masks, run-length encoded:
 *    "<mask base36>[*<run base36>]" joined by ",". Bitsets (finds, fossils, rooms, layers) are hex.
 *  - Corrupt or unreadable -> the raw blob is copied to BALANCE.save.backupKey and load() returns
 *    null (main starts fresh). Nothing here ever throws.
 *  - Saves on sell, purchase, hatch, find, room discovery, rebirth, 'save:request', every 15 s of
 *    play (update), and main calls save('hidden' | 'pagehide', true). Event-triggered saves run in
 *    a microtask so every listener of that event has updated the state first. Non-immediate saves
 *    are throttled to one per BALANCE.save.throttleMs (a trailing save is scheduled).
 *  - Each save stamps state.lastSeen = clock.now(); each load increments sessionCount.
 * Target < 50 KB; tests fail above 200 KB.
 */
import { BALANCE } from '../config/balance';
import { SPECIES } from '../pets/species';
import type { Ctx } from './context';
import type { SaveApi } from './contracts';
import { RowMask } from './dug';
import { DIG_MAX_X, DIG_MIN_X, SPAWN_X, SURFACE_Y } from './field';
import { EGG_KINDS, LAYER_COUNT, TWIST_IDS, UPGRADE_KINDS, type PetRarity, type RarityId, type TwistId } from './ids';
import {
  FIND_COUNT,
  FOSSIL_PIECES,
  FOSSIL_SET_COUNT,
  KEEPSAKE_COUNT,
  ORDER_SLOTS,
  ROOM_IDS,
  SAVE_VERSION,
  STAMP_COUNT,
  createInitialState,
  type EggInstance,
  type GameState,
  type PetInstance,
  type Pickup,
} from './state';

type Raw = Record<string, unknown>;

/** Hard limits that mark a blob as corrupt rather than merely odd. */
const MAX_ROWS = 1 << 20;
const MAX_JSON = 4_000_000;

// =====================================================================================
// Encoders
// =====================================================================================

/** RLE of a RowMask's rows [0, length): "<mask36>[*<run36>]," ... */
export function encodeRows(m: RowMask): string {
  const n = m.length;
  const parts: string[] = [];
  let i = 0;
  while (i < n) {
    const v = m.rowMask(i);
    let j = i + 1;
    while (j < n && m.rowMask(j) === v) j++;
    const run = j - i;
    parts.push(run > 1 ? v.toString(36) + '*' + run.toString(36) : v.toString(36));
    i = j;
  }
  return parts.join(',');
}

/** Inverse of encodeRows. Returns null when malformed (corrupt save). */
export function decodeRows(s: unknown): RowMask | null {
  if (typeof s !== 'string') return null;
  const m = new RowMask();
  if (s.length === 0) return m;
  const parts = s.split(',');
  let y = 0;
  const maxMask = (1 << (DIG_MAX_X - DIG_MIN_X + 1)) - 1;
  for (let k = 0; k < parts.length; k++) {
    const p = parts[k];
    const star = p.indexOf('*');
    const vs = star < 0 ? p : p.slice(0, star);
    const v = parseInt36(vs);
    const run = star < 0 ? 1 : parseInt36(p.slice(star + 1));
    if (v < 0 || v > maxMask || run < 1) return null;
    if (y + run > MAX_ROWS) return null;
    if (v !== 0) for (let r = 0; r < run; r++) m.setRowMask(y + r, v);
    y += run;
  }
  return m;
}

function parseInt36(s: string): number {
  if (s.length === 0 || s.length > 8 || !/^[0-9a-z]+$/.test(s)) return -1;
  return parseInt(s, 36);
}

/** Bitset -> hex string (bit i lives in char i>>2, bit i&3). */
export function encodeBits(bits: readonly boolean[]): string {
  let out = '';
  for (let i = 0; i < bits.length; i += 4) {
    let v = 0;
    for (let k = 0; k < 4 && i + k < bits.length; k++) if (bits[i + k]) v |= 1 << k;
    out += v.toString(16);
  }
  return out;
}

export function decodeBits(s: unknown, n: number): boolean[] {
  const out = new Array<boolean>(n).fill(false);
  if (typeof s !== 'string') return out;
  for (let i = 0; i < n; i++) {
    const c = s.charCodeAt(i >> 2);
    if (Number.isNaN(c)) break;
    const v = parseInt(s.charAt(i >> 2), 16);
    if (Number.isNaN(v)) continue;
    out[i] = (v & (1 << (i & 3))) !== 0;
  }
  return out;
}

function keysTrue(rec: Record<string, boolean>): string[] {
  const out: string[] = [];
  for (const k of Object.keys(rec)) if (rec[k]) out.push(k);
  return out;
}

const r2 = (v: number): number => Math.round(v * 100) / 100;

// =====================================================================================
// serialize
// =====================================================================================

/** GameState -> JSON string (RowMasks RLE-encoded, bitsets packed). Pure. */
/** Work Orders as [day, week, then per slot: def, target, progress, claimed 0/1]. */
function ordersOut(s: GameState): number[] {
  const out = [s.orders.day, s.orders.week];
  for (const o of s.orders.slots) out.push(o.def, o.target, Math.round(o.progress * 100) / 100, o.claimed ? 1 : 0);
  return out;
}

function twistOf(v: unknown): TwistId {
  return typeof v === 'string' && (TWIST_IDS as readonly string[]).includes(v) ? (v as TwistId) : 'none';
}

export function serializeState(state: GameState): string {
  const s = state;
  const pets: number[] = [];
  for (const p of s.pets) pets.push(p.id, p.species, p.rarity, p.stars);
  const eggs: number[] = [];
  for (const e of s.eggs) eggs.push(e.id, Math.max(0, EGG_KINDS.indexOf(e.kind)));
  const pickups: number[] = [];
  for (const p of s.pickups) pickups.push(p.x, p.y, p.rarity);
  const fossils: boolean[] = [];
  for (let a = 0; a < FOSSIL_SET_COUNT; a++) for (let p = 0; p < FOSSIL_PIECES; p++) fossils.push(!!s.fossils[a]?.[p]);
  const upgrades: Record<string, number> = {};
  for (const k of UPGRADE_KINDS) upgrades[k] = s.upgrades[k] ?? 0;
  const cooldowns: Record<string, number> = {};
  for (const k of Object.keys(s.cooldowns)) if (Number.isFinite(s.cooldowns[k])) cooldowns[k] = Math.round(s.cooldowns[k]);
  const out = {
    version: SAVE_VERSION,
    createdAt: s.createdAt,
    sessionCount: s.sessionCount,
    playTimeS: Math.round(s.playTimeS * 10) / 10,
    firstSessionPlayS: Math.round(s.firstSessionPlayS * 10) / 10,
    coins: s.coins,
    totalEarned: s.totalEarned,
    tool: [s.tool.tier, s.tool.level],
    upgrades,
    // Roadmap Phase 2: the overflow count is appended after byRarity (older saves read it as 0).
    backpack: [s.backpack.count, s.backpack.value, ...s.backpack.byRarity, s.backpack.extra ?? 0],
    player: [s.player.x, s.player.y, s.player.returnX, s.player.returnY],
    recordDepth: s.recordDepth,
    fieldMaxDepth: s.fieldMaxDepth,
    dug: encodeRows(s.dug),
    oreTaken: encodeRows(s.oreTaken),
    pickups,
    pets,
    eggs,
    equipped: s.equipped.slice(),
    nextId: s.nextId,
    cooldowns,
    rebirths: s.rebirths,
    fieldNumber: s.fieldNumber,
    rivals: {
      seed: s.rivals.seed,
      depths: s.rivals.depths.map(r2),
      skills: s.rivals.skills.map((v) => Math.round(v * 1000) / 1000),
      nemesis: s.rivals.nemesis,
      crewIds: s.rivals.crewIds.slice(),
      lastUpdate: s.rivals.lastUpdate,
    },
    finds: encodeBits(s.finds),
    fossils: encodeBits(fossils),
    rooms: encodeBits(s.rooms),
    roomsEver: encodeBits(s.roomsEver),
    certificates: s.certificates.slice(),
    geraldSeen: s.geraldSeen,
    layersSeen: encodeBits(s.layersSeen),
    mechanicsSeen: keysTrue(s.mechanicsSeen),
    hints: keysTrue(s.hints),
    happy: encodeBits([s.happy.mythic, s.happy.fossilSet, s.happy.rebirth, s.happy.motherLode]),
    muted: s.muted,
    lastSeen: s.lastSeen,
    trip: [s.trip.startDepth, s.trip.maxDepth, s.trip.oreValue, s.trip.finds, s.trip.reviveOffered ? 1 : 0, s.trip.rewardedWatched ? 1 : 0],
    stats: { ...s.stats },
    // Roadmap Phase 3 (older saves read the defaults).
    orders: ordersOut(s),
    eggTokens: s.eggTokens,
    tokenEggs: s.tokenEggs.slice(),
    stamps: encodeBits(s.stamps),
    snacks: s.snacks,
    twist: s.twist,
    twistPick: s.twistPick,
    keepsakes: encodeBits(s.keepsakes),
    templeSolved: s.templeSolved,
    // Roadmap Phase 6 (older saves read music on).
    musicOff: s.musicOff,
    // Roadmap Phase 7 (older saves read an empty meter).
    fever: Math.round(s.fever * 100) / 100,
    // Roadmap Phase 8 (older saves read none).
    bestGradeScore: Math.round(s.bestGradeScore * 1000) / 1000,
  };
  return JSON.stringify(out);
}

// =====================================================================================
// migrations
// =====================================================================================

/**
 * v0 = the Phase-0 prototype layout (no `version` field, or version 0):
 * { coins, tool: <tier number>, depth: <record m>, dug: number[] (dense row masks),
 *   finds: boolean[], pets: {id, species, rarity}[], equipped, hints: {id: true}, muted, lastSeen }
 */
export function migrate0to1(r: Raw): Raw {
  const out: Raw = { ...r, version: 1 };
  if (typeof r.tool === 'number') out.tool = [r.tool, 0];
  if (typeof r.depth === 'number') {
    out.recordDepth = r.depth;
    out.fieldMaxDepth = r.depth;
    delete out.depth;
  }
  if (Array.isArray(r.dug)) out.dug = encodeRows(RowMask.fromArray(r.dug.map((v) => (typeof v === 'number' && v > 0 ? v & 511 : 0))));
  if (Array.isArray(r.finds)) out.finds = encodeBits(r.finds.map((v) => v === true));
  if (Array.isArray(r.pets) && r.pets.some((p) => isObj(p))) {
    const flat: number[] = [];
    for (const p of r.pets) if (isObj(p)) flat.push(num(p.id, 0), num(p.species, 0), num(p.rarity, 0), 0);
    out.pets = flat;
  }
  return out;
}

/** MIGRATIONS[n]: vN blob -> vN+1 blob. Append one per SAVE_VERSION bump. */
export const MIGRATIONS: Readonly<Record<number, (raw: Raw) => Raw>> = { 0: migrate0to1 };

// =====================================================================================
// deserialize
// =====================================================================================

function isObj(v: unknown): v is Raw {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
function num(v: unknown, d: number, min = -Infinity, max = Infinity): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : d;
}
function int(v: unknown, d: number, min = -Infinity, max = Infinity): number {
  return Math.round(num(v, d, min, max));
}
function bool(v: unknown, d: boolean): boolean {
  if (typeof v === 'boolean') return v;
  if (v === 0 || v === 1) return v === 1;
  return d;
}
function numArr(v: unknown): number[] | null {
  if (!Array.isArray(v)) return null;
  for (const x of v) if (typeof x !== 'number' || !Number.isFinite(x)) return null;
  return v as number[];
}
function strSet(v: unknown): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  if (Array.isArray(v)) {
    for (const k of v) if (typeof k === 'string' && k.length < 64) out[k] = true;
  } else if (isObj(v)) {
    for (const k of Object.keys(v)) if (v[k] === true && k.length < 64) out[k] = true;
  }
  return out;
}

/** JSON string -> migrated, validated GameState; null if corrupt/unreadable. Never throws. */
export function deserializeState(json: string, nowMs: number): GameState | null {
  try {
    if (typeof json !== 'string' || json.length === 0 || json.length > MAX_JSON) return null;
    let raw: unknown = JSON.parse(json);
    if (!isObj(raw)) return null;
    const v0: unknown = raw.version === undefined ? 0 : raw.version;
    if (typeof v0 !== 'number' || !Number.isInteger(v0) || v0 < 0) return null;
    let v = v0;
    while (v < SAVE_VERSION) {
      const m: ((r: Raw) => Raw) | undefined = MIGRATIONS[v];
      if (!m) return null;
      raw = m(raw as Raw);
      if (!isObj(raw)) return null;
      v = v + 1;
      raw.version = v;
    }
    // v > SAVE_VERSION (a newer build): read what we understand rather than wiping progress.
    return readCurrent(raw as Raw, nowMs);
  } catch {
    return null;
  }
}

function readCurrent(raw: Raw, nowMs: number): GameState | null {
  const s = createInitialState(nowMs);
  s.version = SAVE_VERSION;

  // Critical: the dug mask. If it is present but unreadable the world would not match the
  // player's position, so the whole save counts as corrupt.
  if (raw.dug !== undefined) {
    const d = decodeRows(raw.dug);
    if (!d) return null;
    s.dug = d;
  }
  if (raw.oreTaken !== undefined) s.oreTaken = decodeRows(raw.oreTaken) ?? new RowMask();

  s.createdAt = num(raw.createdAt, nowMs);
  s.sessionCount = int(raw.sessionCount, 1, 1, 1e9);
  s.playTimeS = num(raw.playTimeS, 0, 0);
  s.firstSessionPlayS = num(raw.firstSessionPlayS, 0, 0);
  s.coins = Math.floor(num(raw.coins, 0, 0, 1e300));
  s.totalEarned = Math.floor(num(raw.totalEarned, s.coins, 0, 1e300));

  const tool = numArr(raw.tool);
  if (tool && tool.length >= 2) {
    s.tool.tier = int(tool[0], 0, 0, BALANCE.tools.tiers.length - 1);
    s.tool.level = int(tool[1], 0, 0, BALANCE.tools.levelsPerTier);
  }
  if (isObj(raw.upgrades)) {
    for (const k of UPGRADE_KINDS) s.upgrades[k] = int(raw.upgrades[k], 0, 0, BALANCE.upgrades[k].max);
  }

  const bp = numArr(raw.backpack);
  if (bp && bp.length >= 2) {
    s.backpack.count = int(bp[0], 0, 0, 1e9);
    s.backpack.value = num(bp[1], 0, 0, 1e300);
    for (let i = 0; i < s.backpack.byRarity.length; i++) s.backpack.byRarity[i] = int(bp[2 + i], 0, 0, 1e9);
    s.backpack.extra = int(bp[2 + s.backpack.byRarity.length], 0, 0, 1e9);
  }

  const pl = numArr(raw.player);
  if (pl && pl.length >= 4) {
    const okX = (x: number) => x >= DIG_MIN_X && x <= DIG_MAX_X;
    const x = int(pl[0], SPAWN_X);
    const y = int(pl[1], SURFACE_Y, SURFACE_Y, MAX_ROWS);
    const rx = int(pl[2], SPAWN_X);
    const ry = int(pl[3], SURFACE_Y, SURFACE_Y, MAX_ROWS);
    s.player.x = okX(x) ? x : SPAWN_X;
    s.player.y = okX(x) ? y : SURFACE_Y;
    s.player.returnX = okX(rx) ? rx : SPAWN_X;
    s.player.returnY = okX(rx) ? ry : SURFACE_Y;
  }
  s.recordDepth = num(raw.recordDepth, 0, 0, MAX_ROWS);
  s.fieldMaxDepth = num(raw.fieldMaxDepth, 0, 0, MAX_ROWS);

  const pk = numArr(raw.pickups);
  if (pk) {
    const out: Pickup[] = [];
    for (let i = 0; i + 2 < pk.length; i += 3) {
      const r = int(pk[i + 2], -1);
      if (r >= 0 && r <= 6) out.push({ x: int(pk[i], SPAWN_X), y: int(pk[i + 1], 0, 0, MAX_ROWS), rarity: r as RarityId });
    }
    s.pickups = out;
  }

  let maxId = 0;
  const pets = numArr(raw.pets);
  if (pets) {
    const out: PetInstance[] = [];
    const seen = new Set<number>();
    for (let i = 0; i + 3 < pets.length; i += 4) {
      const id = int(pets[i], -1);
      const species = int(pets[i + 1], -1);
      const rarity = int(pets[i + 2], -1);
      if (id < 0 || seen.has(id) || species < 0 || species >= SPECIES.length || rarity < 0 || rarity > 4) continue;
      seen.add(id);
      out.push({ id, species, rarity: rarity as PetRarity, stars: int(pets[i + 3], 0, 0, 10) });
      if (id > maxId) maxId = id;
    }
    s.pets = out;
  }
  const eggs = numArr(raw.eggs);
  if (eggs) {
    const out: EggInstance[] = [];
    for (let i = 0; i + 1 < eggs.length; i += 2) {
      const id = int(eggs[i], -1);
      const k = int(eggs[i + 1], -1);
      if (id < 0 || k < 0 || k >= EGG_KINDS.length) continue;
      out.push({ id, kind: EGG_KINDS[k] });
      if (id > maxId) maxId = id;
    }
    s.eggs = out;
  }
  const slots = Math.min(BALANCE.upgrades.petSlots.cap, BALANCE.upgrades.petSlots.start + s.upgrades.petSlots);
  const eq = numArr(raw.equipped) ?? [];
  const petIds = new Set(s.pets.map((p) => p.id));
  s.equipped = new Array<number>(slots).fill(-1);
  for (let i = 0; i < slots && i < eq.length; i++) {
    const id = int(eq[i], -1);
    if (id >= 0 && petIds.has(id) && !s.equipped.includes(id)) s.equipped[i] = id;
  }
  s.nextId = Math.max(int(raw.nextId, 1, 1), maxId + 1);

  if (isObj(raw.cooldowns)) {
    for (const k of Object.keys(raw.cooldowns)) {
      const v = raw.cooldowns[k];
      if (typeof v === 'number' && Number.isFinite(v) && k.length < 64) s.cooldowns[k] = v;
    }
  }
  s.rebirths = int(raw.rebirths, 0, 0, 1e6);
  s.fieldNumber = int(raw.fieldNumber, 1, 1, 1e6);

  if (isObj(raw.rivals)) {
    const r = raw.rivals;
    s.rivals.seed = int(r.seed, s.rivals.seed) >>> 0;
    s.rivals.depths = numArr(r.depths)?.slice(0, 16) ?? [];
    s.rivals.skills = numArr(r.skills)?.slice(0, 16) ?? [];
    s.rivals.nemesis = int(r.nemesis, -1, -1, 15);
    s.rivals.crewIds = numArr(r.crewIds)?.slice(0, 16).map((v) => Math.round(v)) ?? [];
    s.rivals.lastUpdate = num(r.lastUpdate, nowMs);
  }

  s.finds = decodeBits(raw.finds, FIND_COUNT);
  const fb = decodeBits(raw.fossils, FOSSIL_SET_COUNT * FOSSIL_PIECES);
  s.fossils = Array.from({ length: FOSSIL_SET_COUNT }, (_, a) => fb.slice(a * FOSSIL_PIECES, (a + 1) * FOSSIL_PIECES));
  s.rooms = decodeBits(raw.rooms, ROOM_IDS.length);
  // Lifetime rooms (added in Phase 2; older blobs fall back to this field's rooms).
  s.roomsEver = raw.roomsEver !== undefined ? decodeBits(raw.roomsEver, ROOM_IDS.length) : s.rooms.slice();
  const certs = numArr(raw.certificates) ?? [];
  s.certificates = certs.filter((d) => BALANCE.inspector.certificateDepths.includes(d)).filter((d, i, a) => a.indexOf(d) === i);
  s.geraldSeen = bool(raw.geraldSeen, false);
  if (raw.layersSeen !== undefined) {
    s.layersSeen = decodeBits(raw.layersSeen, LAYER_COUNT);
    s.layersSeen[0] = true;
  }
  s.mechanicsSeen = strSet(raw.mechanicsSeen);
  s.hints = strSet(raw.hints);
  const happy = decodeBits(raw.happy, 4);
  s.happy = { mythic: happy[0], fossilSet: happy[1], rebirth: happy[2], motherLode: happy[3] };
  s.muted = bool(raw.muted, false);
  s.musicOff = bool(raw.musicOff, false);
  s.lastSeen = num(raw.lastSeen, nowMs);

  const trip = numArr(raw.trip);
  if (trip && trip.length >= 6) {
    s.trip = {
      startDepth: num(trip[0], 0, 0),
      maxDepth: num(trip[1], 0, 0),
      oreValue: num(trip[2], 0, 0),
      finds: int(trip[3], 0, 0),
      reviveOffered: trip[4] === 1,
      rewardedWatched: trip[5] === 1,
    };
  }
  if (isObj(raw.stats)) {
    const st = raw.stats;
    s.stats = {
      trips: int(st.trips, 0, 0),
      blocksBroken: int(st.blocksBroken, 0, 0),
      oreMined: int(st.oreMined, 0, 0),
      caveIns: int(st.caveIns, 0, 0),
      rumblesEscaped: int(st.rumblesEscaped, 0, 0),
      ordersClaimed: int(st.ordersClaimed, 0, 0),
      merges: int(st.merges, 0, 0),
      lodesWon: int(st.lodesWon, 0, 0),
      finales: int(st.finales, 0, 0),
      fevers: int(st.fevers, 0, 0),
      // Roadmap Phase 8 (older saves read 0).
      catches: int(st.catches, 0, 0),
      catchesPerfect: int(st.catchesPerfect, 0, 0),
    };
  }

  // Roadmap Phase 3.
  const ord = numArr(raw.orders);
  if (ord && ord.length >= 2) {
    s.orders.day = int(ord[0], 0, 0, 99_999_999);
    s.orders.week = int(ord[1], 0, 0, 99_999_999);
    for (let i = 0; i < ORDER_SLOTS; i++) {
      const o = 2 + i * 4;
      if (o + 3 >= ord.length) break;
      const slot = s.orders.slots[i];
      slot.def = int(ord[o], -1, -1, STAMP_COUNT - 1);
      slot.target = int(ord[o + 1], 0, 0, 1e12);
      slot.progress = num(ord[o + 2], 0, 0, 1e300);
      slot.claimed = ord[o + 3] === 1;
    }
  }
  s.eggTokens = int(raw.eggTokens, 0, 0, 1e6);
  const te = numArr(raw.tokenEggs) ?? [];
  for (let i = 0; i < s.tokenEggs.length; i++) s.tokenEggs[i] = int(te[i], 0, 0, 1e6);
  s.stamps = decodeBits(raw.stamps, STAMP_COUNT);
  s.snacks = int(raw.snacks, 0, 0, 1e6);
  s.twist = twistOf(raw.twist);
  s.twistPick = twistOf(raw.twistPick);
  s.keepsakes = decodeBits(raw.keepsakes, KEEPSAKE_COUNT);
  s.templeSolved = bool(raw.templeSolved, false);
  // Roadmap Phase 7.
  s.fever = num(raw.fever, 0, 0, BALANCE.fever.full);
  // Roadmap Phase 8: no best grade yet in an older save (its next stamp is a full one).
  s.bestGradeScore = num(raw.bestGradeScore, -1, -1, 1e6);
  return s;
}

// =====================================================================================
// SaveApi
// =====================================================================================

export function createSave(ctx: Ctx): SaveApi {
  const cfg = ctx.balance.save;
  let lastBytes = 0;
  let lastWriteMs = -Infinity;
  let sinceAutoS = 0;
  let trailing: ReturnType<typeof setTimeout> | null = null;
  let microQueued = false;
  let microImmediate = false;
  let microReason = '';
  let warned = false;

  function warnOnce(msg: string, err?: unknown): void {
    if (warned) return;
    warned = true;
    console.warn(`[save] ${msg}`, err ?? '');
  }

  function write(reason: string): void {
    void reason;
    if (trailing !== null) {
      clearTimeout(trailing);
      trailing = null;
    }
    try {
      const s = ctx.state;
      const now = ctx.clock.now();
      s.lastSeen = now;
      const json = serializeState(s);
      ctx.platform.data.setItem(cfg.key, json);
      lastBytes = json.length;
      lastWriteMs = now;
      sinceAutoS = 0;
      if (json.length > cfg.maxBytes) warnOnce(`save is ${json.length} bytes (limit ${cfg.maxBytes})`);
    } catch (err) {
      warnOnce('write failed', err);
    }
  }

  const api: SaveApi = {
    load(): GameState | null {
      let raw: string | null = null;
      try {
        raw = ctx.platform.data.getItem(cfg.key);
      } catch (err) {
        warnOnce('read failed', err);
        return null;
      }
      if (raw === null || raw === undefined || raw === '') return null;
      const st = deserializeState(raw, ctx.clock.now());
      if (!st) {
        try {
          ctx.platform.data.setItem(cfg.backupKey, raw);
        } catch (err) {
          warnOnce('backup failed', err);
        }
        console.warn('[save] unreadable save moved to backup; starting fresh');
        return null;
      }
      st.sessionCount += 1;
      return st;
    },

    save(reason: string, immediate = false): void {
      if (immediate) {
        write(reason);
        return;
      }
      const since = ctx.clock.now() - lastWriteMs;
      if (since >= cfg.throttleMs || since < 0) {
        write(reason);
        return;
      }
      if (trailing === null) {
        trailing = setTimeout(() => {
          trailing = null;
          write(reason);
        }, Math.max(0, cfg.throttleMs - since));
      }
    },

    get lastBytes(): number {
      return lastBytes;
    },

    update(dt: number): void {
      sinceAutoS += dt;
      if (sinceAutoS >= cfg.autosaveS) {
        sinceAutoS = 0;
        api.save('auto');
      }
    },
  };

  /** Defer to a microtask so every listener of the triggering event has updated the state. */
  function requestSave(reason: string, immediate: boolean): void {
    microReason = reason;
    microImmediate = microImmediate || immediate;
    if (microQueued) return;
    microQueued = true;
    queueMicrotask(() => {
      microQueued = false;
      const imm = microImmediate;
      microImmediate = false;
      api.save(microReason, imm);
    });
  }

  ctx.bus.on('sell', () => requestSave('sell', false));
  ctx.bus.on('purchase', () => requestSave('purchase', false));
  ctx.bus.on('pet:hatched', () => requestSave('hatch', false));
  ctx.bus.on('find:found', () => requestSave('find', false));
  ctx.bus.on('room:discovered', () => requestSave('room', false));
  ctx.bus.on('rebirth:done', () => requestSave('rebirth', true));
  ctx.bus.on('save:request', (p) => requestSave(p.reason, !!p.immediate));

  return api;
}
