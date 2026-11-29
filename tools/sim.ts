/**
 * Lane C. Pacing sim (SPEC §4 "Pacing targets", §20.3). Run: `npm run sim`
 * (= node tools/run-ts.mjs tools/sim.ts). Options: `--set path=value` (BALANCE override, repeatable),
 * `--seed N`, `--hours H`, `--verbose` (trip log), `--tune N` (deterministic hill-climb over the
 * cost curves; prints the best `--set` list, which is then copied into src/config/balance.ts).
 *
 * A greedy simulated player plays the REAL economy and pets code (createEconomy / createPets run
 * against SimWorld, which implements WorldApi), with BALANCE as the only source of numbers.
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
 *   4. Surface: walk to the stand + grade stamp + hub (BALANCE.economy.surfaceOverheadS per visit,
 *      +1 s per purchase, +3 s per hatch). Sell. The first egg is bought as soon as coins reach its
 *      price (the FTUE hint, SPEC §13). Then shop greedily: score every shop item and egg as
 *      (relative earning-rate gain from economy/rate.ts) / cost and buy the best affordable one;
 *      further buys that visit only while their score is at least half the best score of anything
 *      affordable within ~3 trips (it saves for a much better tool instead of frittering). Comfort
 *      buys the rate model cannot see (lamp past the 9-wide area, Night Shift, eggs for the
 *      collection) get a small fixed value. Hatched pets auto-equip or replace the weakest. Never
 *      watches ads (midgame ad time is not counted).
 *   5. Ride back down to the deepest point (economy.rideSeconds).
 *
 *  §3.1 mechanics at their expected rates, matching Lane B's DECISIONS: worms (+50% dig speed 5 s),
 *  pots (10 x the expected ore value of the layer), fault lines (0.9 lines/100 cells, 4-8 long, the
 *  whole line crumbles and pays its ore), gas pockets (2%, 3x3 blast clamped to the diggable area +
 *  0.3 s shove), crystal clusters (6%, 2x2 same-colour clusters, combo x1..x5 within 4 s via
 *  mechanics.onCrystalBroken), Magma heat (gain while digging x heatGainMult, half speed at full; no
 *  passive cooling, only frost geodes every 15 m and the surface reset it), Void (fall x0.3, phase
 *  blocks wait, ore drift pulls shaft-wall ore every 0.6 s, HP +10%/50 m). Global events rotate every
 *  5 min (90 s live): Gold Rush x2, Crystal Rain, Wendy's 2-row tunnel 5-15 m below with Rare
 *  castings. Rumbles: baseChancePerBreak x layerChanceMult x (fill / minFill) x (1 - supports), not
 *  in the first 5 min, at most one per 4 min. Weird Find cards 2.5 s, room discoveries 3 s.
 *  Pet abilities run for real through pets.update / the bus (Digger, Magnet, Sniffer, Guard...).
 *  World content is generated here from BALANCE (ore chance, wall ore mult, rarity weights, FTUE
 *  rows, specials) plus src/content/{rooms,finds}.ts, not from Lane A's generateCell (in flux during
 *  Phase 1; see CUT_CORNERS_LANES.md). Gameplay rolls are re-seeded from the cell position before
 *  each ore, so the run is deterministic and a small tuning change does not reshuffle every jackpot.
 */
import { BALANCE } from '../src/config/balance';
import { FINDS } from '../src/content/finds';
import { ROOM_DEFS } from '../src/content/rooms';
import { emptyCell, type CellInfo, type EconomyApi, type FindPlacement, type MechanicsApi, type PetsApi, type PlayerApi, type RoomPlacement, type WorldApi, type EventsApi } from '../src/core/contracts';
import type { Ctx } from '../src/core/context';
import { EventBus } from '../src/core/events';
import { DIG_MAX_X, DIG_MIN_X, SPAWN_X, SURFACE_Y, depthOfRow, isDiggable, isWallX, layerOfRow } from '../src/core/field';
import { EVENT_KINDS, LAYER, RARITY, SPECIAL, type BreakCause, type EggKind, type EventKind, type LayerId, type RarityId, type UpgradeKind } from '../src/core/ids';
import { Rng, hash01, hash4, weightedPick } from '../src/core/rng';
import { createInitialState, newTrip } from '../src/core/state';
import { TestClock } from '../src/core/time';
import { formatNumber } from '../src/core/format';
import { createEconomy } from '../src/economy/economy';
import { blockHpAt, expectedOreValueAt, oreChanceAt, rarityWeightsAt } from '../src/economy/ores';
import { MAX_REACH, newRateResult, tripRate, type RateInputs } from '../src/economy/rate';
import { SHOP_KINDS, nextCost, type ShopKind } from '../src/economy/shop';
import { toolPower, upgradeValue } from '../src/economy/upgrades';
import { haulerCapacity, petStrengthOf } from '../src/pets/abilities';
import { BUYABLE_EGGS } from '../src/pets/eggs';
import { createPets } from '../src/pets/pets';
import { SPECIES } from '../src/pets/species';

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

export interface MilestoneRow {
  key: string;
  label: string;
  t: number | null;
  min: number;
  max: number;
  pass: boolean;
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
}

export interface SimOptions {
  seed?: number;
  /** Stop after this much simulated play (h). */
  maxHours?: number;
  /** Extra minutes simulated in the Void after reaching 1000 m (exercise §3.1 Void). */
  voidMinutes?: number;
  verbose?: boolean;
}

// =====================================================================================
// Sim world: implements WorldApi over BALANCE-driven seeded generation
// =====================================================================================

const COLS = DIG_MAX_X - DIG_MIN_X + 1;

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
};
const CAVERN_TOP = BALANCE.gerald.cavernTopRow;
const CAVERN_END = CAVERN_TOP + BALANCE.gerald.cavernRows;

interface FaultLine {
  cells: number[];
}

class SimWorld implements WorldApi {
  readonly fieldNumber = 1;
  private dug: Uint16Array;
  private taken: Uint16Array;
  private faultAt = new Map<number, number>();
  private lines: FaultLine[] = [];
  private pickups = new Map<number, number>();
  private findAt = new Map<number, number>();
  private tmp = emptyCell();
  private rw: number[] = [];
  private roomRows: { def: (typeof ROOM_DEFS)[number]; x0: number; y0: number }[] = [];

  constructor(
    private readonly bus: EventBus,
    readonly seed: number,
    readonly rows: number,
  ) {
    this.dug = new Uint16Array(rows + 32);
    this.taken = new Uint16Array(rows + 32);
    for (const def of ROOM_DEFS) if (def.p1 && def.enabled) this.roomRows.push({ def, x0: DIG_MIN_X + 1, y0: def.depth });
    // Weird Finds: one deterministic cell inside each find's depth band (the duck is pinned by FTUE).
    for (let i = 1; i < FINDS.length; i++) {
      const f = FINDS[i];
      const row = f.minDepth + (hash4(seed, i, 0, 801) % Math.max(1, f.maxDepth - f.minDepth + 1));
      this.findAt.set(this.key(DIG_MIN_X + (hash4(seed, i, 1, 802) % COLS), row), i);
    }
    this.buildFaultLines();
  }

  private key(x: number, y: number): number {
    return y * 64 + x;
  }

  /** Fault lines in Stone: per row, chance linesPer100Cells/100 x 9 columns that a 4-8 long line starts. */
  private buildFaultLines(): void {
    const f = BALANCE.mechanics.fault;
    const start = BALANCE.layers[LAYER.Stone].startDepth;
    const end = BALANCE.layers[LAYER.Basalt].startDepth;
    for (let y = start; y < end; y++) {
      if (hash01(this.seed, 7, y, 301) >= (f.linesPer100Cells / 100) * COLS) continue;
      const len = f.minLen + (hash4(this.seed, 8, y, 302) % (f.maxLen - f.minLen + 1));
      const dirRoll = hash4(this.seed, 9, y, 303) % 3; // 0 horizontal, 1 diag right, 2 diag left
      const id = this.lines.length;
      const line: FaultLine = { cells: [] };
      let x = DIG_MIN_X + (hash4(this.seed, 10, y, 304) % COLS);
      let yy = y;
      const dx = dirRoll === 2 ? -1 : 1;
      if (dirRoll === 0) x = Math.max(DIG_MIN_X, Math.min(DIG_MAX_X - len + 1, x));
      for (let i = 0; i < len; i++) {
        if (x < DIG_MIN_X || x > DIG_MAX_X || yy >= end) break;
        if (!this.faultAt.has(this.key(x, yy))) {
          this.faultAt.set(this.key(x, yy), id);
          line.cells.push(x, yy);
        }
        x += dx;
        if (dirRoll !== 0) yy += 1;
      }
      this.lines.push(line);
    }
  }

  private rollRarity(x: number, y: number): number {
    return weightedPick(rarityWeightsAt(BALANCE, y, this.rw), hash01(this.seed, x, y, 12));
  }

  /** Generated content (ignores dug/taken). */
  private gen(x: number, y: number, out: CellInfo): void {
    const b = BALANCE;
    out.x = x;
    out.y = y;
    out.special = SPECIAL.None;
    out.ore = -1;
    out.crystalColor = -1;
    out.faultId = -1;
    out.findId = -1;
    out.fossilSet = -1;
    out.fossilPiece = -1;
    out.roomId = -1;
    out.tint = 0;
    out.diggable = isDiggable(x, y);
    out.wall = isWallX(x);
    out.layer = layerOfRow(Math.max(0, y));
    out.solid = y >= 0;
    if (y < 0) {
      out.hp = 0;
      return;
    }
    if (y >= CAVERN_TOP && y < CAVERN_END) {
      out.solid = false;
      out.hp = 0;
      return;
    }
    out.hp = blockHpAt(b, y, out.wall);
    // Buried Rooms
    for (let i = 0; i < this.roomRows.length; i++) {
      const r = this.roomRows[i];
      if (y < r.y0 || y >= r.y0 + r.def.h || x < r.x0 || x >= r.x0 + r.def.w) continue;
      const ch = r.def.template[y - r.y0][x - r.x0];
      out.roomId = i;
      if (ch === '.') {
        out.solid = false;
        out.hp = 0;
      } else if (ch === 'C') {
        out.special = SPECIAL.Chest;
        out.hp = 1;
      } else if (ch === 'E') out.special = SPECIAL.FossilEgg;
      else if (ch === 'F') {
        out.special = SPECIAL.FossilPiece;
        out.fossilSet = r.def.fossil?.set ?? 0;
        out.fossilPiece = r.def.fossil?.piece ?? 0;
      } else out.special = SPECIAL.RoomWall;
      return;
    }
    // FTUE spawn column guarantees (SPEC §13)
    if (x === SPAWN_X) {
      if (y === b.ftue.wormRow) {
        out.special = SPECIAL.Worm;
        return;
      }
      if (y === b.ftue.duckRow) {
        out.special = SPECIAL.Find;
        out.findId = 0;
        return;
      }
      if (b.ftue.spawnColumnOreRows.includes(y)) {
        out.ore = y === b.ftue.commonOreRow ? RARITY.Common : this.rollRarity(x, y);
        return;
      }
    }
    // Fossil eggs ~1 per 60 m, fossil pieces in their set's layer.
    const egg = b.pets.fossilEggEveryM;
    if (y % egg === egg >> 1 && x === DIG_MIN_X + (hash4(this.seed, 1, y, 401) % COLS)) {
      out.special = SPECIAL.FossilEgg;
      return;
    }
    const find = this.findAt.get(this.key(x, y));
    if (find !== undefined) {
      out.special = SPECIAL.Find;
      out.findId = find;
      return;
    }
    const piece = this.fossilPieceAt(x, y);
    if (piece >= 0) {
      out.special = SPECIAL.FossilPiece;
      out.fossilSet = piece >> 3;
      out.fossilPiece = piece & 7;
      return;
    }
    const m = b.mechanics;
    const u = hash01(this.seed, x, y, 13);
    let crystal = false;
    switch (out.layer) {
      case LAYER.Topsoil:
        if (u < m.worm.chance) out.special = SPECIAL.Worm;
        break;
      case LAYER.Clay:
        if (u < m.pot.chance) out.special = SPECIAL.Pot;
        break;
      case LAYER.Stone: {
        const id = this.faultAt.get(this.key(x, y));
        if (id !== undefined) {
          out.special = SPECIAL.Fault;
          out.faultId = id;
        }
        break;
      }
      case LAYER.Basalt:
        if (u < m.gas.chance) out.special = SPECIAL.Gas;
        break;
      case LAYER.Crystal: {
        // 2x2 clusters of one colour; cluster density so ~crystal.chance of cells are crystal.
        const kx = x >> 1;
        const ky = y >> 1;
        const fill = 0.75;
        if (hash01(this.seed, kx, ky, 501) < m.crystal.chance / fill && hash01(this.seed, x, y, 502) < fill) {
          out.special = SPECIAL.Crystal;
          out.crystalColor = hash4(this.seed, kx, ky, 503) % m.crystal.colours;
          crystal = true;
        }
        break;
      }
      case LAYER.Magma: {
        const start = b.layers[LAYER.Magma].startDepth;
        const every = m.frost.everyM;
        if ((y - start) % every === every >> 1 && x === DIG_MIN_X + (hash4(this.seed, 2, y, 601) % COLS)) {
          out.special = SPECIAL.Frost;
          return;
        }
        break;
      }
      case LAYER.Void:
        if (u < m.void.phaseChance) out.special = SPECIAL.Phase;
        break;
    }
    if (out.special === SPECIAL.Worm || out.special === SPECIAL.Pot || out.special === SPECIAL.Gas) return;
    const p = crystal ? 1 : oreChanceAt(b, y) * (out.wall ? b.world.wallOreMult : 1);
    if (hash01(this.seed, x, y, 11) < p) out.ore = this.rollRarity(x, y);
  }

  /** Fossil piece placement: set s (Stone..Magma), piece p at an evenly spread row of its layer. Encoded s<<3|p. */
  private fossilPieceAt(x: number, y: number): number {
    const layer = layerOfRow(y);
    if (layer < LAYER.Stone || layer > LAYER.Magma) return -1;
    const set = layer - LAYER.Stone;
    const start = BALANCE.layers[layer].startDepth;
    const span = BALANCE.layers[layer + 1].startDepth - start;
    for (let p = set === 0 ? 1 : 0; p < 5; p++) {
      const row = start + Math.floor(((p + 0.5) * span) / 5) + (hash4(this.seed, set, p, 701) % 5);
      if (row === y && x === DIG_MIN_X + (hash4(this.seed, set, p, 702) % COLS)) return (set << 3) | p;
    }
    return -1;
  }

  getCell(x: number, y: number, out: CellInfo): CellInfo {
    this.gen(x, y, out);
    if (y >= 0 && y < this.rows && x >= DIG_MIN_X && x <= DIG_MAX_X) {
      const bit = 1 << (x - DIG_MIN_X);
      if (this.dug[y] & bit) {
        out.solid = false;
        out.hp = 0;
        out.ore = -1;
        out.special = SPECIAL.None;
      } else if (this.taken[y] & bit) out.ore = -1;
    }
    return out;
  }
  isSolid(x: number, y: number): boolean {
    if (y < 0) return false;
    if (!isDiggable(x, y)) return true;
    return this.getCell(x, y, this.tmp).solid;
  }
  hpAt(x: number, y: number): number {
    return this.getCell(x, y, this.tmp).hp;
  }
  isDug(x: number, y: number): boolean {
    return y >= 0 && (this.dug[y] & (1 << (x - DIG_MIN_X))) !== 0;
  }
  /** Mark open without any event (Wendy's tunnel). */
  clear(x: number, y: number): void {
    if (isDiggable(x, y) && y < this.rows) this.dug[y] |= 1 << (x - DIG_MIN_X);
  }
  breakCell(x: number, y: number, cause: BreakCause): boolean {
    if (!isDiggable(x, y) || y >= this.rows) return false;
    const c = this.getCell(x, y, emptyCell());
    if (!c.solid || c.special === SPECIAL.Bedrock) return false;
    this.dug[y] |= 1 << (x - DIG_MIN_X);
    this.bus.emit('block:broken', {
      x, y, layer: c.layer, wall: c.wall, special: c.special, ore: c.ore, crystalColor: c.crystalColor,
      faultId: c.faultId, findId: c.findId, fossilSet: c.fossilSet, fossilPiece: c.fossilPiece, roomId: c.roomId, cause,
    });
    return true;
  }
  pullOre(x: number, y: number, cause: 'void' | 'magnet'): number {
    const c = this.getCell(x, y, this.tmp);
    if (!c.solid || c.ore < 0 || !c.diggable) return -1;
    this.taken[y] |= 1 << (x - DIG_MIN_X);
    const r = c.ore as RarityId;
    this.bus.emit('ore:pulled', { x, y, rarity: r, cause });
    return r;
  }
  faultLineCells(faultId: number, out: number[]): number {
    out.length = 0;
    const l = this.lines[faultId];
    if (l) for (const v of l.cells) out.push(v);
    return out.length / 2;
  }
  findNearest(x: number, y: number, radius: number, filter: 'rarePlus' | 'ore' | 'crystal', out: { x: number; y: number }): boolean {
    let best = Infinity;
    const r = Math.ceil(radius);
    const c = this.tmp;
    for (let yy = Math.max(0, y - r); yy <= y + r; yy++) {
      for (let xx = DIG_MIN_X; xx <= DIG_MAX_X; xx++) {
        const d2 = (xx - x) * (xx - x) + (yy - y) * (yy - y);
        if (d2 > radius * radius || d2 >= best) continue;
        this.getCell(xx, yy, c);
        if (!c.solid) continue;
        const ok =
          filter === 'ore' ? c.ore >= 0 : filter === 'crystal' ? c.special === SPECIAL.Crystal : c.ore >= RARITY.Rare || c.special === SPECIAL.Find || c.special === SPECIAL.FossilPiece || c.special === SPECIAL.FossilEgg;
        if (ok) {
          best = d2;
          out.x = xx;
          out.y = yy;
        }
      }
    }
    return best < Infinity;
  }
  rooms(): readonly RoomPlacement[] {
    return [];
  }
  finds(): readonly FindPlacement[] {
    return [];
  }
  fossilCells(): readonly { set: number; piece: number; x: number; y: number }[] {
    return [];
  }
  fossilEggCells(): readonly { x: number; y: number }[] {
    return [];
  }
  addPickup(x: number, y: number, rarity: RarityId): void {
    this.pickups.set(this.key(x, y), rarity);
  }
  takePickup(x: number, y: number): number {
    const k = this.key(x, y);
    const r = this.pickups.get(k);
    if (r === undefined) return -1;
    this.pickups.delete(k);
    return r;
  }
  hasPickup(x: number, y: number): boolean {
    return this.pickups.has(this.key(x, y));
  }
  reset(): void {
    /* single field */
  }
}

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
  readonly world: SimWorld;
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
  readonly eventOffsetS: number;
  wendyCastings = new Set<number>();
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
  log: string[] = [];
  verbose: boolean;
  lastTripCoins = 0;

  constructor(seed: number, verbose: boolean) {
    this.verbose = verbose;
    this.decide = new Rng(seed ^ 0x5eed);
    this.eventOffsetS = 137;
    this.world = new SimWorld(this.bus, seed, 1400);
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
    };
    const ctx = {
      state: createInitialState(this.clock.now()),
      bus: this.bus,
      clock: this.clock,
      balance: BALANCE,
      rng: new Rng(seed),
      flags: { debug: false, capture: false, paused: false },
      world: this.world,
      mechanics,
      events,
      player: this.player as unknown as PlayerApi,
    } as unknown as Ctx;
    this.ctx = ctx;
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
      this.breaksBy[c.cause] = (this.breaksBy[c.cause] ?? 0) + 1;
      if (c.ore >= 0) this.oreBy[c.cause] = (this.oreBy[c.cause] ?? 0) + 1;
      this.onBroken(c);
    });
    this.bus.on('ore:pulled', (p) => (this.oreBy[p.cause] = (this.oreBy[p.cause] ?? 0) + 1));
  }

  // ---- events (global clock, SPEC §9: 5-min slots, first 90 s live, rotating) -------------
  slotOf(t: number): number {
    return Math.floor((t + this.eventOffsetS) / (this.b.events.slotMs / 1000));
  }
  eventKind(slot: number): EventKind {
    return EVENT_KINDS[slot % EVENT_KINDS.length];
  }
  eventLive(k: EventKind): boolean {
    const slotS = this.b.events.slotMs / 1000;
    const tt = this.t + this.eventOffsetS;
    return this.eventKind(this.slotOf(this.t)) === k && tt % slotS < this.b.events.activeMs / 1000;
  }

  speedMult(): number {
    return (this.t < this.boostUntil ? 1 + this.b.mechanics.worm.digSpeedBonus : 1) * (this.slowed ? this.b.mechanics.heat.slowMult : 1);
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

  // ---- time --------------------------------------------------------------------------------
  /** Advance time. mode: 'dig' (heat builds), 'move' (underground, heat drains), 'ride', 'surface'. */
  private ticks = 0;
  timeBy = { dig: 0, move: 0, ride: 0, surface: 0 };
  breaksBy: Record<string, number> = {};
  oreBy: Record<string, number> = {};
  rowsFallen = 0;
  blocksDug = 0;
  deadline = Infinity;
  elapse(dt: number, mode: 'dig' | 'move' | 'ride' | 'surface'): void {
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
      this.player.mode = underground ? (mode === 'dig' ? 'dig' : 'walk') : mode === 'ride' ? 'lift' : 'idle';
      this.player.atSurface = !underground && mode !== 'ride';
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
        if (c.fossilSet >= 0 && c.fossilPiece >= 0) this.state.fossils[c.fossilSet][c.fossilPiece] = true;
        break;
      case SPECIAL.Find:
        this.elapse(POLICY.cardS, 'surface');
        break;
      case SPECIAL.RoomWall:
        if (c.roomId >= 0 && !this.state.rooms[c.roomId]) {
          this.state.rooms[c.roomId] = true;
          this.elapse(POLICY.roomS, 'surface');
        }
        break;
      case SPECIAL.Chest: {
        const def = ROOM_DEFS[c.roomId];
        if (def) {
          if (def.loot.coinsOre > 0) this.eco.addCoins(def.loot.coinsOre * this.eco.oreValue(RARITY.Common, c.layer as LayerId, 0, false), 'chest', c.x, c.y);
          for (let i = 0; i < def.loot.epicOre; i++) {
            this.reseed(c.x + i, c.y, 0x55);
            this.eco.collectOre(c.x, c.y, RARITY.Epic, c.layer as LayerId, 1);
          }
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

  /** Wendy's 2-row tunnel 5..15 m below the current depth, Rare castings in the lane. */
  wendyPass(): void {
    const e = this.b.events;
    const base = Math.max(0, this.player.y, this.state.player.returnY);
    const top = base + e.wendyDepthOffset[0] + Math.floor(this.decide.next() * (e.wendyDepthOffset[1] - e.wendyDepthOffset[0] + 1));
    for (let r = 0; r < e.wendyTunnelRows; r++) for (let x = DIG_MIN_X; x <= DIG_MAX_X; x++) this.world.clear(x, top + r);
    const bottom = top + e.wendyTunnelRows - 1;
    for (let x = DIG_MIN_X + 2; x <= DIG_MAX_X - 2; x += 1) this.world.addPickup(x, bottom, RARITY.Rare);
  }

  full(): boolean {
    return this.state.backpack.count >= this.eco.backpackCapacity();
  }
  mustLeave(): boolean {
    return this.full() || this.rumbleNow;
  }

  /** Player breaks (x, y): time = max(0.08, hp / (power x speed)). Returns false if it was already open. */
  dig(x: number, y: number): boolean {
    if (!this.world.isSolid(x, y)) return false;
    const c = this.world.getCell(x, y, emptyCell());
    const hp = c.special === SPECIAL.Chest ? 1 : c.hp;
    let dt = Math.max(this.b.dig.minBreakS, hp / (this.eco.digPower() * this.speedMult()));
    if (c.special === SPECIAL.Phase) {
      const v = this.b.mechanics.void;
      dt += (v.phaseOnS / v.phaseCycleS) * (v.phaseOnS / 2);
    }
    this.player.facing = x < this.player.x ? -1 : 1;
    this.elapse(dt, 'dig');
    const before = this.state.backpack.value;
    const ok = this.world.breakCell(x, y, 'dig');
    if (ok) this.blocksDug++;
    this.layerCoins[layerOfRow(y)] += this.state.backpack.value - before;
    return ok;
  }

  isTarget(x: number, y: number, d: number, reach: number, sniff: boolean, c: CellInfo): boolean {
    this.world.getCell(x, y, c);
    if (this.world.hasPickup(x, y)) return d <= reach;
    if (!c.solid) return false;
    if (c.special === SPECIAL.FossilEgg || c.special === SPECIAL.FossilPiece || c.special === SPECIAL.Chest || c.special === SPECIAL.Find) return true;
    if (c.special === SPECIAL.Frost) return this.heat > 0.3;
    // Visible beneficial specials: pots (coins), worms (boost), fault lines (chain), gas (blast).
    if (d <= reach && (c.special === SPECIAL.Pot || c.special === SPECIAL.Fault || c.special === SPECIAL.Gas)) return true;
    if (d <= reach && c.special === SPECIAL.Worm) return this.t >= this.boostUntil;
    if (c.ore < 0) return false;
    // Rare+ ore glints in the dark (SPEC §4), so it is visible beyond the lamp; Sniffers point at it too.
    return d <= reach || c.ore >= RARITY.Rare || (sniff && c.ore >= RARITY.Uncommon);
  }

  /** Sideways pass over the row the player stands in. */
  processRow(y: number): void {
    if (this.rowDone[y]) return;
    const reach = Math.min(MAX_REACH, Math.floor(this.eco.lampRadius()));
    const sniff = this.pets.strength('sniffer') > 0;
    const inVoid = layerOfRow(y) === LAYER.Void;
    const c = emptyCell();
    for (const side of [-1, 1] as const) {
      // Void drift: shaft-wall ore loosens on its own (no digging).
      if (inVoid) {
        const x1 = SPAWN_X + side;
        this.world.getCell(x1, y, c);
        if (c.solid && c.ore >= 0) {
          if (this.driftTokens < 1) this.elapse((1 - this.driftTokens) * this.b.mechanics.void.driftIntervalS, 'move');
          this.driftTokens -= 1;
          this.world.pullOre(x1, y, 'void');
          if (this.mustLeave()) return;
        }
      }
      let far = 0;
      for (let d = 1; d <= MAX_REACH; d++) if (this.isTarget(SPAWN_X + side * d, y, d, reach, sniff, c)) far = d;
      if (far === 0) continue;
      let walked = 0;
      for (let d = 1; d <= far; d++) {
        const x = SPAWN_X + side * d;
        this.dig(x, y);
        if (this.world.hasPickup(x, y)) {
          const r = this.world.takePickup(x, y);
          if (r >= 0) {
            this.reseed(x, y, 0x56);
            this.eco.collectOre(x, y, r as RarityId, layerOfRow(y), 1);
          }
        }
        this.player.x = x;
        walked = d;
        this.elapse(1 / this.b.movement.walkCellsPerS, 'move');
        if (this.mustLeave()) break;
      }
      this.elapse(walked / this.b.movement.walkCellsPerS, 'move');
      this.player.x = SPAWN_X;
      if (this.mustLeave()) return;
    }
    this.rowDone[y] = 1;
  }

  noteDepth(): void {
    const d = this.depth();
    const s = this.state;
    if (d > s.fieldMaxDepth) s.fieldMaxDepth = d;
    if (d > s.recordDepth) s.recordDepth = d;
    for (const m of [75, 175, 375, 1000]) if (d >= m && !this.depthAt.has(m)) this.depthAt.set(m, this.t);
    const L = layerOfRow(Math.max(0, this.player.y));
    if (this.layerEntry[L] === null) {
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

  /** One trip underground: from the return point until full or rumble. */
  digTrip(stopDepth: number): void {
    const p = this.player;
    this.rumbleNow = false;
    while (!this.mustLeave()) {
      if (p.y >= 0) {
        this.processRow(p.y);
        if (this.mustLeave()) break;
      }
      if (this.depth() >= stopDepth) return;
      const below = p.y + 1;
      if (below >= this.world.rows - 2) {
        this.worldEnd = true;
        return;
      }
      this.dig(SPAWN_X, below);
      if (this.world.isSolid(SPAWN_X, below)) {
        if (this.mustLeave()) break;
        return; // unbreakable / end of the simulated world: nothing more to do this trip
      }
      // Fall through every open cell below (rooms, blast holes, tunnels).
      const fall = this.b.movement.fallCellsPerS * (layerOfRow(Math.max(0, p.y)) === LAYER.Void ? this.b.mechanics.void.fallMult : 1);
      let rows = 0;
      while (!this.world.isSolid(SPAWN_X, p.y + 1) && p.y + 1 < this.world.rows - 1) {
        p.y += 1;
        rows++;
        if (this.world.hasPickup(SPAWN_X, p.y)) {
          const r = this.world.takePickup(SPAWN_X, p.y);
          if (r >= 0) {
            this.reseed(SPAWN_X, p.y, 0x56);
            this.eco.collectOre(SPAWN_X, p.y, r as RarityId, layerOfRow(p.y), 1);
          }
        }
      }
      this.rowsFallen += Math.max(0, rows - 1);
      this.elapse(rows / fall, 'move');
      this.noteDepth();
    }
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
    r.reach = Math.min(MAX_REACH, this.eco.lampRadius());
    r.luck = this.eco.luck();
    r.valueMult = this.eco.permanentMult();
    r.overheadS = this.b.economy.surfaceOverheadS;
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
        const next = s.tool.level < (t.tier === 0 ? this.b.tools.starterLevels : this.b.tools.levelsPerTier) ? toolPower(this.b, t.tier, t.level + 1) : toolPower(this.b, t.tier + 1, 0);
        inp.power = next;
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
        inp.reach = Math.min(MAX_REACH, upgradeValue(this.b, 'lamp', s.upgrades.lamp + 1) + this.b.pets.abilities.glow.lampBonus * this.pets.strength('glow'));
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
        inp.reach = Math.min(MAX_REACH, inp.reach + this.b.pets.abilities.glow.lampBonus * strength);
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
      this.elapse(POLICY.hatchS, 'surface');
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
        this.elapse(POLICY.hatchS, 'surface');
      } else {
        if (!this.eco.buy(bestAff.kind as 'tool' | UpgradeKind)) break;
        if (this.firstUpgrade === null) this.firstUpgrade = this.t;
        this.elapse(POLICY.purchaseS, 'surface');
      }
      this.purchaseTimes.push(this.t);
      this.boughtNames.push(bestAff.kind === 'egg' ? `egg:${bestAff.egg}` : bestAff.kind);
      bought++;
    }
    // Fossil eggs found underground: hatch them for free.
    for (const egg of s.eggs.slice()) {
      const pet = (this.reseed(this.state.pets.length, 7, 0x53), this.pets.hatch(egg.id));
      if (pet) this.placePet(pet.id);
      this.elapse(POLICY.hatchS, 'surface');
    }
    return bought;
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
        this.elapse(this.eco.rideSeconds(depthOfRow(s.player.returnY)), 'ride');
        p.y = s.player.returnY;
      } else p.y = SURFACE_Y;
      p.x = SPAWN_X;
      s.trip = newTrip(this.depth());
      const stopDepth = this.depthAt.has(1000) ? Infinity : 1000;
      try {
        this.digTrip(stopDepth);
      } catch (err) {
        this.aborted = true;
        this.log.push(`ABORTED: ${(err as Error).message} at sim time ${fmt(this.t)}, depth ${this.depth()} m, row ${p.y}`);
        break;
      }
      // Ride up.
      s.player.returnY = p.y;
      const rideS = this.eco.rideSeconds(this.depth());
      this.elapse(rideS, 'ride');
      this.heat = 0;
      this.slowed = false;
      p.y = SURFACE_Y;
      this.trips++;
      // Surface: walk to the stand + grade stamp + hub.
      this.elapse(this.b.economy.surfaceOverheadS * 0.6, 'surface');
      const got = this.eco.sellAll();
      this.lastTripCoins = got;
      if (got > 0 && this.firstSell === null) this.firstSell = this.t;
      const n = this.shop();
      this.elapse(this.b.economy.surfaceOverheadS * 0.4, 'surface');
      if (this.verbose)
        this.log.push(`${fmt(this.t)} trip ${this.trips} depth ${depthOfRow(s.player.returnY)} m sold ${got} bought ${n} coins ${Math.floor(s.coins)} tool ${s.tool.tier}+${s.tool.level} bp ${this.eco.backpackCapacity()} pets ${s.pets.length} lamp ${s.upgrades.lamp} [${this.boughtNames.join(' ')}]`);
      if (this.depthAt.has(1000) && voidUntil === Infinity) voidUntil = this.t + voidMinutes * 60;
    }
  }
}

// =====================================================================================
// Entry points
// =====================================================================================

export function runSim(opts: SimOptions = {}): SimResult {
  const sim = new Sim(opts.seed ?? 20261129, !!opts.verbose);
  sim.run((opts.maxHours ?? 6) * 3600, opts.voidMinutes ?? 10);

  // Max gap between purchases in the first hour: the longest stretch of minutes 0..60 without a
  // purchase (a gap that runs past 60:00 counts only up to 60:00).
  let maxGap = 0;
  let maxGapAt = 0;
  let prev = 0;
  for (const t of sim.purchaseTimes) {
    if (prev >= 3600) break;
    const gap = Math.min(t, 3600) - prev;
    if (gap > maxGap) {
      maxGap = gap;
      maxGapAt = prev;
    }
    prev = t;
  }
  if (prev < 3600 && 3600 - prev > maxGap) {
    maxGap = 3600 - prev;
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
  const rows: MilestoneRow[] = TARGETS.map((tg) => {
    const t = value(tg.key);
    return { key: tg.key, label: tg.label, t, min: tg.min, max: tg.max, pass: t !== null && t >= tg.min && t <= tg.max };
  });
  const ok = !sim.aborted && rows.every((r) => r.pass);

  const lines: string[] = [];
  lines.push('Deepest Hole pacing sim (greedy player, no ads)');
  lines.push('');
  lines.push('| Milestone | Time | Target | Result |');
  lines.push('|---|---|---|---|');
  for (const r of rows) lines.push(`| ${r.label} | ${fmt(r.t)} | ${fmt(r.min)} – ${fmt(r.max)} | ${r.pass ? 'PASS' : 'FAIL'} |`);
  lines.push('');
  const s = sim.state;
  const names = ['Topsoil', 'Clay', 'Stone', 'Basalt', 'Crystal', 'Magma', 'Void'];
  lines.push(`Longest purchase gap in the first hour starts at ${fmt(maxGapAt)}.`, '');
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
  lines.push(`Time budget: digging ${fmt(tb.dig)} · walking/falling ${fmt(tb.move)} · lift rides ${fmt(tb.ride)} · surface ${fmt(tb.surface)} · ${sim.blocksDug} blocks dug by the player`);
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
  };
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
  { path: 'upgrades.backpack.base', min: 8, max: 60 },
  { path: 'upgrades.backpack.growth', min: 1.55, max: 3.2 },
  { path: 'upgrades.backpack.earlyLevels', min: 2, max: 8, int: true },
  { path: 'upgrades.backpack.lateStepFrac', min: 0.04, max: 0.18 },
  { path: 'upgrades.liftSpeed.base', min: 15, max: 200 },
  { path: 'upgrades.liftSpeed.growth', min: 1.55, max: 2.8 },
  { path: 'upgrades.lamp.base', min: 30, max: 1000 },
  { path: 'pets.eggs.dirt.price', min: 50, max: 200 },
  { path: 'pets.eggs.stone.price', min: 1_000, max: 100_000 },
  { path: 'pets.eggPriceGrowth', min: 1.4, max: 2.4 },
  { path: 'world.wallOreMult', min: 1.75, max: 2.5 },
  { path: 'ftue.denseOreChance', min: 0.06, max: 0.16 },
  { path: 'ftue.topsoilOreChance', min: 0.06, max: 0.14 },
  { path: 'rumble.baseChancePerBreak', min: 0.004, max: 0.025 },
  { path: 'upgrades.supports.base', min: 60, max: 2000 },
  { path: 'upgrades.supports.growth', min: 1.6, max: 2.6 },
  { path: 'upgrades.liftSpeed.step', min: 0.75, max: 2 },
  { path: 'pets.abilities.digger.powerFrac', min: 0.02, max: 0.1 },
  { path: 'pets.abilities.magnet.cooldownS', min: 45, max: 150 },
  { path: 'mechanics.heat.gainPerDigS', min: 0.02, max: 0.06 },
  { path: 'upgrades.luck.base', min: 80, max: 2000 },
  { path: 'upgrades.luck.growth', min: 1.6, max: 2.6 },
];

const TUNE_SEEDS = [20261129, 777, 4242];
function tuneLoss(): { L: number; res: SimResult } {
  const res = runSim({ seed: TUNE_SEEDS[0], maxHours: 5.6, voidMinutes: 0 });
  let L = simLoss(res);
  for (let i = 1; i < TUNE_SEEDS.length; i++) L += 0.5 * simLoss(runSim({ seed: TUNE_SEEDS[i], maxHours: 5.6, voidMinutes: 0 }));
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
  return L;
}

function tune(iterations: number, seed: number): void {
  const rng = new Rng(seed);
  const cur = KNOBS.map((k) => getPath(k.path));
  const apply = (vals: number[]) => KNOBS.forEach((k, i) => setPath(k.path, k.int ? Math.round(vals[i]) : vals[i]));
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
      const span = Math.log(k.max / k.min);
      const step = (rng.next() * 2 - 1) * span * (0.05 + 0.2 * rng.next());
      cand[i] = Math.min(k.max, Math.max(k.min, cand[i] * Math.exp(step)));
    }
    apply(cand);
    const { L, res } = tuneLoss();
    if (L < bestL) {
      bestL = L;
      best = cand;
      bestRes = res;
      console.log(`it ${it}: loss ${L.toFixed(3)} ` + res.rows.map((r) => `${r.key}=${fmt(r.t)}`).join(' ') + ` s/blk ${res.secPerBlock.toFixed(2)} pet ${(res.petBreakShare * 100).toFixed(0)}%`);
    }
  }
  apply(best);
  console.log('\nbest overrides:\n' + KNOBS.map((k, i) => `--set ${k.path}=${k.int ? Math.round(best[i]) : Number(best[i].toPrecision(3))}`).join(' '));
  console.log('\n' + bestRes.report);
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
    tune(Number(argv[ti + 1]) || 100, 7);
    return { ok: true };
  }
  const hi = argv.indexOf('--hours');
  const si = argv.indexOf('--seed');
  const res = runSim({ verbose: argv.includes('--verbose'), maxHours: hi >= 0 ? Number(argv[hi + 1]) : undefined, seed: si >= 0 ? Number(argv[si + 1]) : undefined });
  console.log(res.report);
  console.log(`\nsim ${res.ok ? 'OK' : 'FAILED'} (${Date.now() - t0} ms)`);
  return { ok: res.ok };
}
