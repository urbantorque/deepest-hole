/**
 * Lane V debug (Roadmap Phase 3): the logic behind __dh.void / __dh.voidPreview / __dh.voidFx
 * (src/main.ts, [P3-V debug]), so the lead can look at the Void art pass in the browser before lane
 * P's content exists. Previews are render-only (the world never changes) and the effects emit no
 * game events (Work Orders and lane P's systems listen to the real ones). Debug only: allocates.
 */
import type { Ctx } from '../core/context';
import { emptyCell } from '../core/contracts';
import { DIG_MAX_X, DIG_MIN_X, PLAYER_X0, PLAYER_X1, SPAWN_X, depthOfRow, rowOfDepth } from '../core/field';
import { SPECIAL } from '../core/ids';
import type { CellFx, LodeBeacon } from './voidfx';

export interface VoidDebugTarget {
  debugLamp(radius: number): void;
  previewCell(x: number, y: number, special: number, aux?: number): void;
  clearPreview(): void;
  readonly cellFx: CellFx;
  readonly lodeBeacon: LodeBeacon;
}

export type VoidPreviewKind = 'lode' | 'lodeFar' | 'chimes' | 'clear';
export type VoidFxName = 'chime' | 'fizzle' | 'solved' | 'lodeSpawn' | 'lodeWin' | 'lodeLost';

/** Rows below the miner for the 'lodeFar' preview (off screen: the beacon waits at the edge). */
export const LODE_FAR_ROWS = 14;
/** Race length the previews give the beacon (its pulse speeds up over it). */
const PREVIEW_RACE_MS = 20_000;

export interface VoidDebugApi {
  jump(m?: number, lamp?: number): { depth: number; row: number; phaseBlocks: number; lamp: number };
  preview(kind?: VoidPreviewKind): { x: number; y: number }[];
  fx(name?: VoidFxName, note?: number): boolean;
}

export function createVoidDebug(ctx: Ctx, t: VoidDebugTarget): VoidDebugApi {
  const cell = emptyCell();
  const solid = (x: number, y: number): boolean => ctx.world.isSolid(x, y);
  /** The right wall's inner column at or just below row y that is still rock (where a geode sits). */
  const wallCell = (y: number): { x: number; y: number } => {
    const x = DIG_MAX_X - 1;
    for (let k = 0; k < 6; k++) if (solid(x, y + k)) return { x, y: y + k };
    return { x, y };
  };
  return {
    /**
     * Jump to `m` metres (default 1,050: below Gerald's cavern), carve a 5 x 3 viewing pocket in
     * the lane above the miner's floor (Phase blocks are kept, so phasing shows in it) and light it
     * with a lamp of radius `lamp` (0 = back to the normal lamp).
     */
    jump(m = 1050, lamp = 7) {
      const row = rowOfDepth(Math.max(1, m));
      ctx.player.teleport(SPAWN_X, row);
      const py = ctx.player.y;
      for (let y = py - 2; y <= py; y++)
        for (let x = PLAYER_X0; x <= PLAYER_X1; x++) {
          if (y < 0 || !solid(x, y)) continue;
          if (ctx.world.getCell(x, y, cell).special === SPECIAL.Phase) continue;
          ctx.world.breakCell(x, y, 'debug');
        }
      t.debugLamp(lamp);
      let phaseBlocks = 0;
      for (let y = py - 8; y <= py + 8; y++)
        for (let x = DIG_MIN_X; x <= DIG_MAX_X; x++) if (y >= 0 && solid(x, y) && ctx.world.getCell(x, y, cell).special === SPECIAL.Phase) phaseBlocks++;
      return { depth: depthOfRow(py), row: py, phaseBlocks, lamp };
    },

    /**
     * 'lode': a Mother Lode geode in the right wall beside the miner (beacon on, a 20 s race);
     * 'lodeFar': one 14 rows below (the beacon waits at the bottom of the HUD-safe band);
     * 'chimes': the four chime notes in the floor, low to high, left to right; 'clear': all off.
     */
    preview(kind = 'lode') {
      const py = ctx.player.y;
      const now = ctx.clock.now();
      if (kind === 'clear') {
        t.clearPreview();
        t.lodeBeacon.stop();
        return [];
      }
      if (kind === 'chimes') {
        const out: { x: number; y: number }[] = [];
        for (let n = 0; n < 4; n++) {
          const x = SPAWN_X - 2 + n;
          t.previewCell(x, py + 1, SPECIAL.Chime, n);
          out.push({ x, y: py + 1 });
        }
        return out;
      }
      const c = wallCell(kind === 'lodeFar' ? py + LODE_FAR_ROWS : py);
      t.previewCell(c.x, c.y, SPECIAL.MotherLode, -1);
      t.cellFx.lodeSpawned(c.x, c.y, now + PREVIEW_RACE_MS, now);
      return [c];
    },

    /** Play one cell effect next to the miner (render only). `note` 0..3 for chime / fizzle. */
    fx(name = 'chime', note = 0) {
      const px = ctx.player.x;
      const py = ctx.player.y;
      const now = ctx.clock.now();
      const lode = wallCell(py);
      switch (name) {
        case 'chime':
          t.cellFx.chime(px, py + 1, note, true);
          return true;
        case 'fizzle':
          t.cellFx.chime(px, py + 1, note, false);
          return true;
        case 'solved':
          t.cellFx.solved(px, py - 1);
          return true;
        case 'lodeSpawn':
          t.cellFx.lodeSpawned(lode.x, lode.y, now + PREVIEW_RACE_MS, now);
          return true;
        case 'lodeWin':
          t.cellFx.lodeEnded(true, lode.x, lode.y);
          return true;
        case 'lodeLost':
          t.cellFx.lodeEnded(false, lode.x, lode.y);
          return true;
        default:
          return false;
      }
    },
  };
}
