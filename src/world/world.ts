/**
 * Lane A. WorldApi implementation: generation + state.dug / state.oreTaken / state.pickups +
 * placement (contracts.ts WorldApi, ARCHITECTURE §2, §4, §5).
 *
 * - ctx.state is read fresh on every call (it is replaced on load/rebirth); the seed is
 *   fieldSeed(ctx.state.fieldNumber), memoised per field number.
 * - breakCell is the single clearing gate (dig, chains, blasts, pets, Wendy, debug): it clamps to
 *   the diggable area, emits a pooled 'block:broken' snapshot and, the first time a room cell
 *   breaks, 'room:discovered'. Payloads are pooled per nesting depth, so a listener that breaks
 *   another cell synchronously never corrupts the payload other listeners are still reading.
 * - isSolid never runs the generator: air is only sky, the cavern, dug cells and room interiors.
 * - Roadmap Phase 3 (lane P): temple chimes never break and the temple's sealed chest refuses every
 *   break until state.templeSolved (breakCell returns false). setLode() turns one solid wall cell into
 *   the Mother Lode geode for a race (transient, never saved: getCell reports it as SPECIAL.MotherLode
 *   with geode HP); breaking it or setLode(null) clears it, and 'cell:changed' tells renderers.
 */
import type { Ctx } from '../core/context';
import {
  emptyCell,
  type CellInfo,
  type FindPlacement,
  type RivalsApi,
  type RoomPlacement,
  type WorldApi,
} from '../core/contracts';
import type { BrokenCell, GameEvents } from '../core/events';
import {
  DIG_MAX_X,
  DIG_MIN_X,
  FIELD_COLS,
  PLAYER_LANE,
  RIVAL_LANES,
  depthOfRow,
  fieldSeed,
  isDiggable,
  isEdgeX,
  isWallX,
  laneOfX,
} from '../core/field';
import { SPECIAL, type BreakCause, type RarityId } from '../core/ids';
import type { GameState } from '../core/state';
import { faultLineCellsFor } from './faults';
import { generateCell, isSeamRow } from './generation';
import { ROOM_CELL, getPlacement, roomCellAt, type CellPos, type FossilPlacement, type WorldPlacement } from './placement';

type RoomDiscovered = GameEvents['room:discovered'];
type OrePulled = GameEvents['ore:pulled'];

/**
 * Per column: the rival (RIVAL_LANES index) whose lane this wall column touches, else -1.
 * The player's walls: x = DIG_MIN_X touches the left rival, x = DIG_MAX_X the right rival; the
 * halves next to the player's lane (x = DIG_MIN_X + 1, DIG_MAX_X - 1) are never mined out.
 */
const SEAM_RIVAL: Int8Array = (() => {
  const a = new Int8Array(FIELD_COLS).fill(-1);
  for (let x = 0; x < FIELD_COLS; x++) {
    if (!isWallX(x) || isEdgeX(x)) continue;
    const lane = laneOfX(x - 1) >= 0 ? laneOfX(x - 1) : laneOfX(x + 1);
    if (lane < 0 || lane === PLAYER_LANE) continue;
    a[x] = RIVAL_LANES.indexOf(lane);
  }
  return a;
})();

function newBroken(): BrokenCell {
  return {
    x: 0, y: 0, layer: 0, wall: false, special: 0, ore: -1, crystalColor: -1, faultId: -1, findId: -1,
    fossilSet: -1, fossilPiece: -1, roomId: -1, cause: 'dig',
  };
}

/** Cells Wendy's tunnel never clears: discoveries stay for the player to dig out (DECISIONS.md). */
function wendyProtected(c: CellInfo): boolean {
  return (
    c.roomId >= 0 ||
    c.special === SPECIAL.Find ||
    c.special === SPECIAL.FossilPiece ||
    c.special === SPECIAL.FossilEgg ||
    c.special === SPECIAL.Chest ||
    c.special === SPECIAL.RoomWall ||
    c.special === SPECIAL.MotherLode
  );
}

/**
 * Roadmap Phase 3: is (x, y) the Crystal Temple's sealed chest, still closed? Pure (seed + the
 * solved flag), for render and UI: getCell reports the chest as a plain SPECIAL.Chest either way.
 */
export function isSealedChest(seed: number, x: number, y: number, templeSolved: boolean): boolean {
  if (templeSolved) return false;
  const rc = roomCellAt(getPlacement(seed), x, y);
  return rc >= 0 && (rc & 15) === ROOM_CELL.Sealed;
}

function makeAir(out: CellInfo): void {
  out.solid = false;
  out.hp = 0;
  out.special = SPECIAL.None;
  out.ore = -1;
  out.crystalColor = -1;
  out.faultId = -1;
  out.findId = -1;
  out.fossilSet = -1;
  out.fossilPiece = -1;
  // roomId is kept: a dug room cell is still part of the (now lit) room.
}

export type FindNearestFilter = 'rarePlus' | 'ore' | 'crystal';

function matches(c: CellInfo, filter: FindNearestFilter): boolean {
  if (filter === 'ore') return c.ore >= 0;
  if (filter === 'crystal') return c.special === SPECIAL.Crystal;
  // Roadmap Phase 3: a Sniffer points at a Mother Lode geode too.
  return c.ore >= 2 || c.special === SPECIAL.Find || c.special === SPECIAL.FossilPiece || c.special === SPECIAL.FossilEgg || c.special === SPECIAL.MotherLode;
}

export function createWorld(ctx: Ctx): WorldApi {
  const scratch = emptyCell();
  const breakScratch = emptyCell();
  const brokenPool: BrokenCell[] = [newBroken()];
  const roomPool: RoomDiscovered[] = [{ roomId: 0, x: 0, y: 0 }];
  const pulled: OrePulled = { x: 0, y: 0, rarity: 0, cause: 'void' };
  let depth = 0;

  // Roadmap Phase 3: the Mother Lode geode cell (-1 = none). Transient: a reload or a new field clears it.
  let lodeX = -1;
  let lodeY = -1;
  const lodeView = { x: 0, y: 0 };
  const changedEv: GameEvents['cell:changed'] = { x: 0, y: 0 };
  function cellChanged(x: number, y: number): void {
    changedEv.x = x;
    changedEv.y = y;
    ctx.bus.emit('cell:changed', changedEv);
  }
  /** The temple's sealed chest refuses breaks until the puzzle is solved (callers know c is a Chest). */
  function sealedNow(x: number, y: number): boolean {
    if (ctx.state.templeSolved) return false;
    const rc = roomCellAt(placement(), x, y);
    return rc >= 0 && (rc & 15) === ROOM_CELL.Sealed;
  }

  // Seed memo (fieldSeed is cheap, but isSolid runs ~1000x per chunk rebuild).
  let memoField = Number.NaN;
  let memoSeed = 0;
  function seedNow(): number {
    const n = ctx.state.fieldNumber;
    if (n !== memoField) {
      memoField = n;
      memoSeed = fieldSeed(n);
    }
    return memoSeed;
  }
  function placement(): WorldPlacement {
    return getPlacement(seedNow());
  }

  // Field (and state object) the current dug/oreTaken/pickups belong to. reset() uses this to tell
  // "new field" (clear) from "state reloaded/replaced" (keep the cells, just rebuild).
  let maskField = ctx.state.fieldNumber;
  let maskState: GameState = ctx.state;

  // "room:discovered fires once": guard per state object + field, on top of !state.rooms[id].
  let guardState: GameState | null = null;
  let guardField = -1;
  const announced: boolean[] = [];
  function announceOnce(roomId: number): boolean {
    const st = ctx.state;
    if (st !== guardState || st.fieldNumber !== guardField) {
      guardState = st;
      guardField = st.fieldNumber;
      announced.length = 0;
    }
    if (st.rooms[roomId] || announced[roomId]) return false;
    announced[roomId] = true;
    return true;
  }

  /** P2 seams: a rival deeper than the seam has mined out its half of the wall (SPEC §8). */
  function seamMinedOut(seed: number, x: number, y: number): boolean {
    if (x < 0 || x >= FIELD_COLS) return false;
    const rival = SEAM_RIVAL[x];
    if (rival < 0 || !isSeamRow(seed, y)) return false;
    const rivals = ctx.rivals as RivalsApi | undefined;
    if (!rivals) return false;
    const d = rivals.depthOf(rival);
    return typeof d === 'number' && d >= depthOfRow(y);
  }

  function getCell(x: number, y: number, out: CellInfo): CellInfo {
    const seed = seedNow();
    generateCell(seed, x, y, out);
    if (out.solid && out.diggable) {
      const st = ctx.state;
      if (st.dug.get(x, y)) makeAir(out);
      else if (out.ore >= 0 && st.oreTaken.get(x, y)) out.ore = -1;
    }
    if (out.ore >= 0 && out.wall && (out.special === SPECIAL.None || out.special === SPECIAL.Fault) && seamMinedOut(seed, x, y)) out.ore = -1;
    // Roadmap Phase 3: the Mother Lode geode replaces a plain wall cell while a race runs.
    if (x === lodeX && y === lodeY && out.solid && out.diggable) {
      out.special = SPECIAL.MotherLode;
      out.ore = -1;
      out.crystalColor = -1;
      out.faultId = -1;
      out.hp = Math.round(out.hp * ctx.balance.p2.lode.hpMult * 100) / 100;
    }
    return out;
  }

  function isSolid(x: number, y: number): boolean {
    if (y < 0) return false;
    if (x < 0 || x >= FIELD_COLS) return true;
    const g = ctx.balance.gerald;
    if (y >= g.cavernTopRow && y < g.cavernTopRow + g.cavernRows) return false;
    if (x >= DIG_MIN_X && x <= DIG_MAX_X) {
      if (ctx.state.dug.get(x, y)) return false;
      const rc = roomCellAt(placement(), x, y);
      if (rc >= 0 && (rc & 15) === ROOM_CELL.Air) return false;
    }
    return true;
  }

  const api: WorldApi = {
    get seed(): number {
      return seedNow();
    },
    get fieldNumber(): number {
      return ctx.state.fieldNumber;
    },

    getCell,
    isSolid,

    hpAt(x: number, y: number): number {
      return getCell(x, y, scratch).hp;
    },

    breakCell(x: number, y: number, cause: BreakCause): boolean {
      if (!isDiggable(x, y)) return false;
      const c = getCell(x, y, breakScratch);
      if (!c.solid || c.special === SPECIAL.Bedrock) return false;
      if (cause === 'wendy' && wendyProtected(c)) return false;
      // Roadmap Phase 3: chimes ring, they never break; the sealed chest waits for the puzzle.
      if (c.special === SPECIAL.Chime) return false;
      if (c.special === SPECIAL.Chest && sealedNow(x, y)) return false;
      // The geode goes with its cell (listeners already see lodeCell() === null).
      if (x === lodeX && y === lodeY) {
        lodeX = -1;
        lodeY = -1;
      }

      const ev = brokenPool[depth] ?? (brokenPool[depth] = newBroken());
      ev.x = x;
      ev.y = y;
      ev.layer = c.layer;
      ev.wall = c.wall;
      ev.special = c.special;
      ev.ore = c.ore;
      ev.crystalColor = c.crystalColor;
      ev.faultId = c.faultId;
      ev.findId = c.findId;
      ev.fossilSet = c.fossilSet;
      ev.fossilPiece = c.fossilPiece;
      ev.roomId = c.roomId;
      ev.cause = cause;

      const st = ctx.state;
      st.dug.set(x, y, true);
      // The single owner of stats.blocksBroken; Wendy's and debug breaks are not the player's.
      if (cause !== 'debug' && cause !== 'wendy') st.stats.blocksBroken++;

      let discovered = -1;
      if (c.roomId >= 0 && cause !== 'debug' && cause !== 'wendy' && announceOnce(c.roomId)) discovered = c.roomId;

      const d = depth++;
      try {
        ctx.bus.emit('block:broken', ev);
        if (discovered >= 0) {
          const rv = roomPool[d] ?? (roomPool[d] = { roomId: 0, x: 0, y: 0 });
          rv.roomId = discovered;
          rv.x = x;
          rv.y = y;
          ctx.bus.emit('room:discovered', rv);
        }
      } finally {
        depth--;
      }
      return true;
    },

    pullOre(x: number, y: number, cause: 'void' | 'magnet'): number {
      if (!isDiggable(x, y)) return -1;
      const c = getCell(x, y, scratch);
      // Crystal ore belongs to the resonance combo: it only comes out when the crystal breaks.
      if (!c.solid || c.ore < 0 || c.special === SPECIAL.Crystal) return -1;
      const rarity = c.ore as RarityId;
      ctx.state.oreTaken.set(x, y, true);
      pulled.x = x;
      pulled.y = y;
      pulled.rarity = rarity;
      pulled.cause = cause;
      ctx.bus.emit('ore:pulled', pulled);
      return rarity;
    },

    faultLineCells(faultId: number, out: number[]): number {
      return faultLineCellsFor(placement(), faultId, out, true);
    },

    // ---- Roadmap Phase 3 Mother Lode geode (lane P) ----
    setLode(cell: { x: number; y: number } | null): void {
      const ox = lodeX;
      const oy = lodeY;
      if (cell && isDiggable(cell.x, cell.y)) {
        if (cell.x === ox && cell.y === oy) return;
        lodeX = cell.x;
        lodeY = cell.y;
      } else {
        if (ox < 0) return;
        lodeX = -1;
        lodeY = -1;
      }
      if (ox >= 0) cellChanged(ox, oy);
      if (lodeX >= 0) cellChanged(lodeX, lodeY);
    },
    lodeCell(): { x: number; y: number } | null {
      if (lodeX < 0) return null;
      lodeView.x = lodeX;
      lodeView.y = lodeY;
      return lodeView;
    },

    findNearest(x: number, y: number, radius: number, filter: FindNearestFilter, out: { x: number; y: number }): boolean {
      if (!(radius >= 0)) return false;
      const r = Math.ceil(radius);
      const r2 = radius * radius;
      let best = Infinity;
      const y0 = Math.max(0, y - r);
      const y1 = y + r;
      for (let yy = y0; yy <= y1; yy++) {
        const dy = yy - y;
        const dy2 = dy * dy;
        if (dy2 > r2 || dy2 >= best) continue;
        for (let xx = DIG_MIN_X; xx <= DIG_MAX_X; xx++) {
          const dx = xx - x;
          const d2 = dx * dx + dy2;
          if (d2 > r2 || d2 >= best) continue;
          if (!isSolid(xx, yy)) continue;
          if (!matches(getCell(xx, yy, scratch), filter)) continue;
          best = d2;
          out.x = xx;
          out.y = yy;
        }
      }
      return best !== Infinity;
    },

    rooms(): readonly RoomPlacement[] {
      return placement().rooms;
    },
    finds(): readonly FindPlacement[] {
      return placement().finds;
    },
    fossilCells(): readonly FossilPlacement[] {
      return placement().fossils;
    },
    fossilEggCells(): readonly CellPos[] {
      return placement().eggs;
    },

    addPickup(x: number, y: number, rarity: RarityId): void {
      if (!isDiggable(x, y)) return;
      const list = ctx.state.pickups;
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        if (p.x === x && p.y === y) {
          if (rarity > p.rarity) p.rarity = rarity;
          return;
        }
      }
      list.push({ x, y, rarity });
    },

    takePickup(x: number, y: number): number {
      const list = ctx.state.pickups;
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        if (p.x !== x || p.y !== y) continue;
        const r = p.rarity;
        const last = list.length - 1;
        if (i !== last) list[i] = list[last];
        list.pop();
        return r;
      }
      return -1;
    },

    reset(fieldNumber: number): void {
      const st = ctx.state;
      // A new field starts untouched. The same field again, or a freshly loaded/replaced state that
      // already belongs to this field, is a reload: keep its cells, just tell renderers to rebuild.
      const reloaded = st !== maskState && st.fieldNumber === fieldNumber;
      if (fieldNumber !== maskField && !reloaded) {
        st.dug.clear();
        st.oreTaken.clear();
        st.pickups.length = 0;
      }
      st.fieldNumber = fieldNumber;
      maskField = fieldNumber;
      maskState = st;
      guardState = null;
      announced.length = 0;
      // A race never survives a new field or a reload (renderers rebuild everything on world:reset).
      lodeX = -1;
      lodeY = -1;
      ctx.bus.emit('world:reset', { fieldNumber });
    },
  };
  return api;
}
