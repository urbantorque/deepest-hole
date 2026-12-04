/**
 * Lane A. Pure deterministic generation: cell content from (seed, x, y) (SPEC §3, §3.1, §4, §10,
 * §12, §13). Must not read GameState. tools/sim.ts and tests may call it directly.
 *
 * Zero allocations per call. Per-seed data (placement lists, fault-line bands) is computed once and
 * cached (placement.ts, faults.ts); everything else is a hash of (seed, x, y, salt).
 *
 * Priority for a cell (first match wins):
 *   1. y < 0 -> air (sky/surface); x outside the 58 columns -> solid Bedrock
 *   2. Gerald's cavern rows -> air across the whole field width (edge columns included)
 *   3. edge columns -> solid Bedrock scenery (never diggable, no ore)
 *   4. room footprint (diggable area) -> template cell (shell / air / chest / egg / fossil; Roadmap
 *      Phase 3: temple chime / sealed chest)
 *   5. placed point (diggable area): Weird Find, fossil piece, fossil egg, frost geode
 *   6. FTUE spawn column rows 0..ftueLastRow: exactly the guaranteed content (SPEC §13)
 *   7. the layer's signature mechanic block (§3.1), only in its layer, never in rows 0..1
 *      (the spawn-column vein below wins over the random worm / pot / gas / phase roll).
 *      Roadmap Phase 7: worms, pots and gas pockets gather toward the lane centre (pathMult), and
 *      so do crystal clusters (clusterChanceAt) and fault lines (faults.ts); each lane column also
 *      holds one per window of BALANCE.path.every[layer] rows (isPathCell)
 *   8. ore roll (8%; walls x wallOreMult; Topsoil and the FTUE dense rows richer; P2 wall seams
 *      always hold ore; the spawn-column vein and its side band always hold ore)
 * Worm / Pot / Gas / Frost / Phase / Find / Fossil / Egg / room cells carry no ore.
 * Fault cells roll ore normally (chains collect it); Crystal cells always carry ore.
 *
 * Spawn-column vein (QA R1-01): below the FTUE rows, column SPAWN_X holds one guaranteed ore in
 * every window of BALANCE.world.spawnVein.everyByLayer[layer] rows (layer-aligned windows, hashed
 * row), on top of the normal 8% roll. A player who just holds Space, as the game teaches, keeps
 * filling the backpack at a steady rate.
 * Side band (QA R2-01): the other player-lane columns within spawnVein.bandCols of SPAWN_X get a
 * vein of their own (sideEveryByLayer, a hashed row per column and window) from
 * spawnVein.sideFromRow (a few rows into Clay) down, so a player who steps one or two columns
 * over, for gems, rooms or the hint, still has a paying loop. Walls and the rival lanes keep the
 * plain roll (~8%, walls richer).
 */
import type { CellInfo } from '../core/contracts';
import { FIELD_COLS, PLAYER_X0, PLAYER_X1, SPAWN_X, isDiggable, isEdgeX, isWallX, layerOfRow, layerStartRow } from '../core/field';
import { LAYER, RARITY, SPECIAL, type LayerId } from '../core/ids';
import { hash01, hash4, weightedPick } from '../core/rng';
import { BALANCE } from '../config/balance';
import { faultIdAt } from './faults';
import {
  FTUE_CELL,
  ROOM_CELL,
  cellKey,
  getPlacement,
  pointA,
  pointB,
  pointSpecial,
  roomCellAt,
  type WorldPlacement,
} from './placement';

const SALT_TINT = 0x7171;
const SALT_ORE = 0x0e01;
const SALT_RARITY = 0x0e02;
const SALT_SPECIAL = 0x5e01;
const SALT_CLUSTER = 0xc1a5;
const SALT_CLUSTER_CELL = 0xc1a6;
const SALT_VEIN = 0x7e17;
const SALT_VEIN_SIDE = 0x7e18;
const SALT_PATH = 0x9a71;

/** No random mechanic blocks in the first rows (SPEC §13: a calm first few seconds). */
export const NO_SPECIAL_ROWS = 2;

/** Crystal clusters: one candidate cluster per CLUSTER_TILE x CLUSTER_TILE tile (exported for tests). */
export const CLUSTER_TILE = 4;
/** Chance each of the 8 cells around a cluster centre is part of the cluster. */
const CLUSTER_FILL = 0.45;

const VOID_START = layerStartRow(LAYER.Void);

/**
 * P2 wall seams (SPEC §8): one horizontal ore band, one row high, through every wall per `everyM`
 * rows (jittered per band), from Clay down. Seam wall cells always hold ore (Uncommon or better).
 * WorldApi mines out the half next to a rival lane once that crew is deeper than the seam.
 * Values: BALANCE.world.seams (alias kept for tests).
 */
export const SEAM = BALANCE.world.seams;
const SALT_SEAM = 0x5ea3;

/** True if row y is a wall-seam row for this seed (the cavern and Topsoil never are). */
export function isSeamRow(seed: number, y: number): boolean {
  if (y < SEAM.startRow) return false;
  const k = Math.floor((y - SEAM.startRow) / SEAM.everyM);
  return y === SEAM.startRow + k * SEAM.everyM + (hash4(seed, k, 0, SALT_SEAM) % SEAM.jitterRows);
}

/**
 * Vein window length (rows) of column x in `layer`, 0 = no vein there (QA R1-01, R2-01):
 * `everyByLayer` for the spawn column, `sideEveryByLayer` for the other player-lane columns within
 * `bandCols` of it (from row `sideFromRow` down, see isVeinCell). Walls and rival lanes never
 * carry the vein.
 */
export function veinEveryAt(x: number, layer: LayerId): number {
  const v = BALANCE.world.spawnVein;
  if (x === SPAWN_X) return v.everyByLayer[layer] | 0;
  if (x < PLAYER_X0 || x > PLAYER_X1) return 0;
  const d = x < SPAWN_X ? SPAWN_X - x : x - SPAWN_X;
  if (d > (v.bandCols | 0)) return 0;
  return v.sideEveryByLayer[layer] | 0;
}

/**
 * True if (x, y) is the guaranteed-ore cell of its column's vein window. Windows are
 * veinEveryAt(x, layer) rows, aligned to the layer's first row; the guaranteed row inside each
 * window is hashed from (seed, window, layer), with the column mixed in for the side band so the
 * band's columns never line up into a solid ore row. The spawn column keeps its R1-01 pattern;
 * the side band starts at spawnVein.sideFromRow (its first window there may be cut short).
 * The FTUE rows of the spawn column (0..ftueLastRow) are decided by the FTUE table (generateCell).
 */
export function isVeinCell(seed: number, x: number, y: number): boolean {
  if (y < 0) return false;
  if (x !== SPAWN_X && y < BALANCE.world.spawnVein.sideFromRow) return false;
  const layer = layerOfRow(y);
  const w = veinEveryAt(x, layer);
  if (w <= 0) return false;
  if (w === 1) return true;
  const rel = y - layerStartRow(layer);
  const k = Math.floor(rel / w);
  const h = x === SPAWN_X ? hash4(seed, k, layer, SALT_VEIN) : hash4(seed, k, layer * 64 + x, SALT_VEIN_SIDE);
  return rel - k * w === h % w;
}

/** True if row y of the spawn column (x = SPAWN_X) is the guaranteed-ore row of its vein window. */
export function isSpawnVeinRow(seed: number, y: number): boolean {
  return isVeinCell(seed, SPAWN_X, y);
}

/** Effective HP: layer HP x wall mult x Void growth (+10% per 50 m below the Void start, stepwise). */
export function blockHp(layer: LayerId, wall: boolean, y: number): number {
  let hp = BALANCE.layers[layer].hp;
  if (wall) hp *= BALANCE.world.wallHpMult;
  if (layer === LAYER.Void) {
    const steps = Math.floor((y - VOID_START) / 50);
    if (steps > 0) hp *= 1 + BALANCE.voidHpGrowthPer50m * steps;
  }
  return Math.round(hp * 100) / 100;
}

/** Deterministic ore rarity for a cell (SPEC §4). Secret only below secretMinDepth. */
export function oreRarity(seed: number, x: number, y: number, layer: LayerId): number {
  let r = weightedPick(BALANCE.rarity.weightsByLayer[layer], hash01(seed, x, y, SALT_RARITY));
  if (r < 0) r = RARITY.Common;
  if (r === RARITY.Secret && y < BALANCE.rarity.secretMinDepth) r = RARITY.Mythic;
  return r;
}

/** Ore chance of a plain block (SPEC §4, §13). */
export function oreChanceAt(x: number, y: number, layer: LayerId, wall: boolean, diggable: boolean): number {
  let chance = layer === LAYER.Topsoil ? BALANCE.ftue.topsoilOreChance : BALANCE.world.oreChance;
  if (wall) chance *= BALANCE.world.wallOreMult;
  if (diggable && y < BALANCE.ftue.denseRows) chance = Math.max(chance, BALANCE.ftue.denseOreChance);
  return chance;
}

function clusterChance(): number {
  const c = BALANCE.mechanics.crystal;
  const tileCells = CLUSTER_TILE * CLUSTER_TILE;
  return Math.min(1, (c.chance * tileCells) / (1 + 8 * CLUSTER_FILL));
}

/**
 * Roadmap Phase 7: the chance multiplier of a worm, pot or gas pocket in column x. In the player's
 * lane it is BALANCE.path.lane[d], d = columns from the lane centre (SPAWN_X); walls and rival
 * lanes keep 1.
 */
export function pathMult(x: number): number {
  if (x < PLAYER_X0 || x > PLAYER_X1) return 1;
  const table = BALANCE.path.lane;
  const d = x < SPAWN_X ? SPAWN_X - x : x - SPAWN_X;
  const m = table[d < table.length ? d : table.length - 1];
  return m > 0 ? m : 1;
}

/**
 * Roadmap Phase 7: true if (x, y) is the guaranteed mechanic block (worm, pot or gas pocket) of its
 * lane column's window. Windows are BALANCE.path.every[layer] rows, aligned to the layer's first
 * row; the row inside each window is hashed from (seed, window, layer, column) and moved one row on
 * when it would be the ore vein's row. Rows 0..NO_SPECIAL_ROWS-1 and the FTUE rows never hold one
 * (generateCell decides those first).
 */
export function isPathCell(seed: number, x: number, y: number, layer: LayerId): boolean {
  if (x < PLAYER_X0 || x > PLAYER_X1 || y < NO_SPECIAL_ROWS) return false;
  const w = BALANCE.path.every[layer] | 0;
  if (w <= 0) return false;
  const start = layerStartRow(layer);
  const rel = y - start;
  const k = Math.floor(rel / w);
  let r = hash4(seed, k, layer * 64 + x, SALT_PATH) % w;
  if (isVeinCell(seed, x, start + k * w + r)) r = (r + 1) % w;
  return rel - k * w === r;
}

/** Roadmap Phase 7: cluster chance of tile column tx (tiles that overlap the player's lane get BALANCE.path.clusterMult). */
export function clusterChanceAt(tx: number): number {
  const x0 = tx * CLUSTER_TILE;
  const inLane = x0 <= PLAYER_X1 && x0 + CLUSTER_TILE - 1 >= PLAYER_X0;
  const c = clusterChance();
  return inLane ? Math.min(1, c * BALANCE.path.clusterMult) : c;
}

/**
 * Crystal colour at (x, y) if the cell belongs to a crystal cluster, else -1. Each 4x4 tile holds
 * at most one cluster: a centre cell (kept off the tile border) plus some of its 8 neighbours, so
 * clusters never leave their tile and every cell of a cluster shares the tile's colour.
 */
export function crystalColorAt(seed: number, x: number, y: number): number {
  const tx = Math.floor(x / CLUSTER_TILE);
  const ty = Math.floor(y / CLUSTER_TILE);
  const h = hash4(seed, tx, ty, SALT_CLUSTER);
  if (h / 4294967296 >= clusterChanceAt(tx)) return -1;
  const cx = tx * CLUSTER_TILE + 1 + ((h >>> 3) & 1);
  const cy = ty * CLUSTER_TILE + 1 + ((h >>> 4) & 1);
  const dx = x - cx;
  const dy = y - cy;
  if (dx < -1 || dx > 1 || dy < -1 || dy > 1) return -1;
  if ((dx !== 0 || dy !== 0) && hash01(seed, x, y, SALT_CLUSTER_CELL) >= CLUSTER_FILL) return -1;
  const colours = Math.max(1, BALANCE.mechanics.crystal.colours | 0);
  return (h >>> 8) % colours;
}

function clearInfo(out: CellInfo): void {
  out.special = SPECIAL.None;
  out.ore = -1;
  out.crystalColor = -1;
  out.faultId = -1;
  out.findId = -1;
  out.fossilSet = -1;
  out.fossilPiece = -1;
  out.roomId = -1;
}

function fillRoomCell(p: WorldPlacement, rc: number, layer: LayerId, y: number, out: CellInfo): void {
  const room = p.roomLayouts[rc >> 4];
  const code = rc & 15;
  out.roomId = room.roomId;
  if (code === ROOM_CELL.Air) {
    out.solid = false;
    out.hp = 0;
    return;
  }
  out.solid = true;
  // The room reads as one structure: layer HP, no wall multiplier; the chest pops in one hit.
  out.hp = blockHp(layer, false, y);
  switch (code) {
    case ROOM_CELL.Chest:
      out.special = SPECIAL.Chest;
      out.hp = 1;
      break;
    case ROOM_CELL.Chime:
      // Roadmap Phase 3: a temple chime (never breaks: world.breakCell refuses it). Its note is in
      // crystalColor, and its HP only paces the digger's retries while a dig is held on it.
      out.special = SPECIAL.Chime;
      out.crystalColor = room.notes[(y - room.y0) * room.w + (out.x - room.x0)];
      out.hp = blockHp(layer, false, y) * BALANCE.p2.temple.chimeHpMult;
      break;
    case ROOM_CELL.Sealed:
      // Roadmap Phase 3: the temple's sealed chest. It refuses breaks until the temple is solved
      // (world.ts), and solving opens it at once; it keeps the shell's HP, not a chest's 1, so a
      // dig held on it while sealed retries at the shell's pace instead of every few frames.
      out.special = SPECIAL.Chest;
      break;
    case ROOM_CELL.Egg:
      out.special = SPECIAL.FossilEgg;
      break;
    case ROOM_CELL.Fossil:
      out.special = SPECIAL.FossilPiece;
      out.fossilSet = room.fossilSet;
      out.fossilPiece = room.fossilPiece;
      break;
    default:
      out.special = SPECIAL.RoomWall;
  }
}

/** Fill `out` with the generated (never-dug) content of cell (x, y) for `seed`. Zero-alloc. */
export function generateCell(seed: number, x: number, y: number, out: CellInfo): CellInfo {
  out.x = x;
  out.y = y;
  clearInfo(out);
  const layer = layerOfRow(y);
  out.layer = layer;
  const wall = isWallX(x);
  out.wall = wall;
  const diggable = isDiggable(x, y);
  out.diggable = diggable;
  out.tint = hash01(seed, x, y, SALT_TINT);

  // 1: sky / surface.
  if (y < 0) {
    out.solid = false;
    out.hp = 0;
    return out;
  }
  // Beyond the 58 columns: solid (WorldApi.isSolid contract), even level with the cavern.
  if (x < 0 || x >= FIELD_COLS) {
    out.solid = true;
    out.hp = blockHp(layer, true, y);
    out.special = SPECIAL.Bedrock;
    return out;
  }
  // 2: Gerald's cavern: air across the whole field width, edge columns included.
  const g = BALANCE.gerald;
  if (y >= g.cavernTopRow && y < g.cavernTopRow + g.cavernRows) {
    out.solid = false;
    out.hp = 0;
    return out;
  }
  // 3: outer edge scenery.
  if (isEdgeX(x)) {
    out.solid = true;
    out.hp = blockHp(layer, true, y);
    out.special = SPECIAL.Bedrock;
    return out;
  }

  const p = getPlacement(seed);
  if (diggable) {
    // 4: rooms.
    const rc = roomCellAt(p, x, y);
    if (rc >= 0) {
      fillRoomCell(p, rc, layer, y, out);
      return out;
    }
    // 5: placed points.
    const code = p.points.get(cellKey(x, y));
    if (code !== undefined) {
      out.solid = true;
      out.hp = blockHp(layer, wall, y);
      const sp = pointSpecial(code);
      out.special = sp as CellInfo['special'];
      if (sp === SPECIAL.Find) out.findId = pointA(code);
      else if (sp === SPECIAL.FossilPiece) {
        out.fossilSet = pointA(code);
        out.fossilPiece = pointB(code);
      }
      return out;
    }
  }

  out.solid = true;
  out.hp = blockHp(layer, wall, y);

  // 6: FTUE spawn column (SPEC §13): Common ore row 2, worm row 4, duck row 6 (point), ore rows.
  if (x === SPAWN_X && y <= p.ftueLastRow) {
    const f = p.ftueCol[y];
    if (f === FTUE_CELL.Worm) out.special = SPECIAL.Worm;
    else if (f === FTUE_CELL.CommonOre) out.ore = RARITY.Common;
    else if (f === FTUE_CELL.Ore) out.ore = oreRarity(seed, x, y, layer);
    return out;
  }

  // Spawn-column vein and its side band (QA R1-01, R2-01): guaranteed ore; wins over the random
  // no-ore mechanic blocks.
  const vein = isVeinCell(seed, x, y);

  // 7: signature mechanic blocks, only in their own layer (SPEC §3.1).
  if (y >= NO_SPECIAL_ROWS) {
    const m = BALANCE.mechanics;
    // Roadmap Phase 7: the lane's guaranteed block of its window, or the lane-weighted roll.
    const onPath = !vein && isPathCell(seed, x, y, layer);
    switch (layer) {
      case LAYER.Topsoil:
        if (onPath || (!vein && hash01(seed, x, y, SALT_SPECIAL) < m.worm.chance * pathMult(x))) {
          out.special = SPECIAL.Worm;
          return out;
        }
        break;
      case LAYER.Clay:
        if (onPath || (!vein && hash01(seed, x, y, SALT_SPECIAL) < m.pot.chance * pathMult(x))) {
          out.special = SPECIAL.Pot;
          return out;
        }
        break;
      case LAYER.Stone: {
        const fid = faultIdAt(p, x, y);
        if (fid >= 0) {
          out.special = SPECIAL.Fault;
          out.faultId = fid;
        }
        break;
      }
      case LAYER.Basalt:
        if (onPath || (!vein && hash01(seed, x, y, SALT_SPECIAL) < m.gas.chance * pathMult(x))) {
          out.special = SPECIAL.Gas;
          return out;
        }
        break;
      case LAYER.Crystal: {
        const col = crystalColorAt(seed, x, y);
        if (col >= 0) {
          out.special = SPECIAL.Crystal;
          out.crystalColor = col;
          out.ore = oreRarity(seed, x, y, layer);
          return out;
        }
        break;
      }
      case LAYER.Void:
        if (!vein && hash01(seed, x, y, SALT_SPECIAL) < m.void.phaseChance) {
          out.special = SPECIAL.Phase;
          return out;
        }
        break;
      default:
        break; // Magma: frost geodes are placed points (one per ~15 m, diggable area).
    }
  }

  // 8: ore (wall seams and the spawn-column vein always carry it).
  if (vein) out.ore = oreRarity(seed, x, y, layer);
  else if (wall && isSeamRow(seed, y)) out.ore = Math.max(RARITY.Uncommon, oreRarity(seed, x, y, layer));
  else if (hash01(seed, x, y, SALT_ORE) < oreChanceAt(x, y, layer, wall, diggable)) out.ore = oreRarity(seed, x, y, layer);
  return out;
}
