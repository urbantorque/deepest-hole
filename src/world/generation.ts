/**
 * Lane A. Pure deterministic generation: cell content from (seed, x, y) (SPEC §3, §4, §3.1, §13).
 * Must not read GameState. tools/sim.ts and tests may call it directly.
 * STUB (Phase 0): replace with the real generator; keep the exported signature.
 */
import type { CellInfo } from '../core/contracts';
import { isDiggable, isWallX, layerOfRow } from '../core/field';
import { BALANCE } from '../config/balance';

/** Fill `out` with the generated (never-dug) content of cell (x, y) for `seed`. Zero-alloc. */
export function generateCell(seed: number, x: number, y: number, out: CellInfo): CellInfo {
  void seed; // STUB
  out.x = x;
  out.y = y;
  out.solid = y >= 0;
  out.layer = layerOfRow(y);
  out.wall = isWallX(x);
  out.diggable = isDiggable(x, y);
  out.hp = y >= 0 ? BALANCE.layers[out.layer].hp * (out.wall ? BALANCE.world.wallHpMult : 1) : 0;
  out.special = 0;
  out.ore = -1;
  out.crystalColor = -1;
  out.faultId = -1;
  out.findId = -1;
  out.fossilSet = -1;
  out.fossilPiece = -1;
  out.roomId = -1;
  out.tint = 0;
  return out;
}
