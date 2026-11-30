/**
 * Field geometry (SPEC §2). Lead-owned, pure, shared by every lane.
 *
 * Coordinates: x = column (0 at the left edge of the whole field), y = row.
 * Row y >= 0 is underground; row y spans depth [y, y+1) metres. The surface walk row is y = -1.
 * Displayed player depth (m) = depthOfRow(playerRow) = y + 1 underground, 0 at the surface.
 * Layer of a row = the layer whose startDepth <= y (so row 25 is Clay, row 75 is Stone).
 * World space (render): 1 block = 1 unit; cell (x, y) centre = (x + 0.5, -(y + 0.5), 0).
 * The cut plane (front faces of blocks) is z = +0.5; the back wall sits at z = -0.5.
 */
import { BALANCE } from '../config/balance';
import type { LayerId } from './ids';

export const LANE_COUNT = 8;
export const LANE_WIDTH = 5;
export const WALL_WIDTH = 2;
export const EDGE_WIDTH = 2;
/** 2 + 8*5 + 7*2 + 2 = 58 columns. */
export const FIELD_COLS = EDGE_WIDTH * 2 + LANE_COUNT * LANE_WIDTH + (LANE_COUNT - 1) * WALL_WIDTH;

/** The player is "lane 4" (SPEC §2) = index 3. Rival crews own the other 7 lanes. */
export const PLAYER_LANE = 3;

export function laneStartX(lane: number): number {
  return EDGE_WIDTH + lane * (LANE_WIDTH + WALL_WIDTH);
}
export function laneCenterX(lane: number): number {
  return laneStartX(lane) + (LANE_WIDTH >> 1);
}

export const PLAYER_X0 = laneStartX(PLAYER_LANE); // 23
export const PLAYER_X1 = PLAYER_X0 + LANE_WIDTH - 1; // 27
/** Diggable area: own lane plus both adjacent walls (SPEC §2) = 9 columns -> 9-bit row mask (SPEC §17). */
export const DIG_MIN_X = PLAYER_X0 - WALL_WIDTH; // 21
export const DIG_MAX_X = PLAYER_X1 + WALL_WIDTH; // 29
export const DIG_COLS = DIG_MAX_X - DIG_MIN_X + 1; // 9
/** Spawn column = lane centre (FTUE guarantees are placed in this column). */
export const SPAWN_X = laneCenterX(PLAYER_LANE); // 25
export const SURFACE_Y = -1;

export function isDiggableX(x: number): boolean {
  return x >= DIG_MIN_X && x <= DIG_MAX_X;
}
export function isDiggable(x: number, y: number): boolean {
  return y >= 0 && x >= DIG_MIN_X && x <= DIG_MAX_X;
}
/** Column index inside the 9-bit diggable mask (0..8), or -1. */
export function digCol(x: number): number {
  return isDiggableX(x) ? x - DIG_MIN_X : -1;
}
/** Lane index for a column, or -1 if the column is a wall/edge. */
export function laneOfX(x: number): number {
  const rel = x - EDGE_WIDTH;
  if (rel < 0 || x >= FIELD_COLS - EDGE_WIDTH) return -1;
  const lane = Math.floor(rel / (LANE_WIDTH + WALL_WIDTH));
  const off = rel - lane * (LANE_WIDTH + WALL_WIDTH);
  return off < LANE_WIDTH && lane < LANE_COUNT ? lane : -1;
}
/** True for the 2-wide walls between lanes and the field edges (2x HP, more ore). */
export function isWallX(x: number): boolean {
  return laneOfX(x) === -1;
}
export function isEdgeX(x: number): boolean {
  return x < EDGE_WIDTH || x >= FIELD_COLS - EDGE_WIDTH;
}
/** Rival lane indices in board order (all lanes except the player's). */
export const RIVAL_LANES: readonly number[] = [0, 1, 2, 4, 5, 6, 7];

export function depthOfRow(y: number): number {
  return y < 0 ? 0 : y + 1;
}
/** Row the player stands in to show `m` metres. */
export function rowOfDepth(m: number): number {
  return Math.max(0, Math.floor(m) - 1);
}

const LAYER_STARTS = BALANCE.layers.map((l) => l.startDepth);
export function layerOfRow(y: number): LayerId {
  if (y < 0) return 0;
  let i = 0;
  for (let k = 1; k < LAYER_STARTS.length; k++) if (y >= LAYER_STARTS[k]) i = k;
  return i as LayerId;
}
export function layerOfDepth(m: number): LayerId {
  return layerOfRow(Math.max(0, Math.floor(m) - 1));
}
export function layerStartRow(layer: number): number {
  return LAYER_STARTS[layer];
}

/** Seed for field N (rebirth moves you to Field #2, #3...). Same for every player. */
export function fieldSeed(fieldNumber: number): number {
  let h = (BALANCE.world.seed ^ Math.imul(fieldNumber, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Surface prop anchors in world units (x = world x, z = depth into the lawn; the walk line is z = 0).
 * Lane A (surface.ts) and Lane F (museum/inspector) place props here so they never overlap.
 * Rival lift towers stand at laneCenterX(lane) + 0.5 for every lane.
 */
export const SURFACE_LAYOUT = {
  liftTowerX: SPAWN_X + 0.5,
  inspector: { x: SPAWN_X - 1.1, z: -0.3 },
  sellStand: { x: DIG_MAX_X - 0.6, z: -0.9 },
  /** Cell column the miner auto-walks to after a lift ride (SPEC §5). */
  sellStandCol: DIG_MAX_X - 1,
  shopHut: { x: DIG_MAX_X + 2.6, z: -2.6 },
  eggPedestal: { x: DIG_MIN_X + 1.2, z: -1.0 },
  museum: { x: DIG_MIN_X - 3.5, z: -4.5 },
  /**
   * Weird Find plinth slots (src/museum/render.ts plinthX): slot 0 (the Rubber Duck) at x0, the
   * last slot of a row at x1. QA R3-14: they fill from the sell-stand side outward, so the first
   * finds stand in the normal lawn view (the old x0 = 12 was off screen at 1280x720 from the stand).
   */
  plinths: { x0: DIG_MIN_X - 0.5, x1: DIG_MIN_X - 9, z: -2.2 },
  skeletons: { x0: DIG_MAX_X + 4, x1: DIG_MAX_X + 14, z: -5.5 },
} as const;
