/**
 * World. Buried Room loot pickup rule (SPEC §10.3, QA R2-02), shared by the player
 * controller and tools/sim.ts so the game and the pacing sim collect loot the same way.
 *
 * When the miner stands in any open cell of a room's footprint (an interior '.' cell, or a shell
 * cell they dug through), every loot cell of that room that is still solid (chest 'C', fossil egg
 * 'E', fossil piece 'F') is broken through world.breakCell(…, 'dig'). That is the same path as
 * digging the loot by hand, so the same listeners pay it and emit the same events: the Museum
 * opens the chest ('room:chest', coins + Epic ore), the economy adds the Fossil Egg ('egg:found'),
 * the Museum awards the fossil piece ('fossil:found'), and the renderer drops the cell (the loot
 * visibly goes). The cells end up in state.dug, so nothing is granted twice, across saves too.
 *
 * Roadmap Phase 3: the Crystal Temple's sealed chest is a Chest too, but world.breakCell refuses it
 * until the temple is solved (its reward; src/mechanics/temple.ts opens it), so entering the temple
 * takes nothing and the chest stays for later. Temple chimes are not loot.
 *
 * Uses only the WorldApi surface (getCell / rooms / isSolid / breakCell), so any WorldApi works.
 * Zero allocation: the caller passes a scratch CellInfo.
 */
import type { CellInfo, WorldApi } from '../core/contracts';
import { SPECIAL } from '../core/ids';

function isLoot(special: number): boolean {
  return special === SPECIAL.Chest || special === SPECIAL.FossilEgg || special === SPECIAL.FossilPiece;
}

/**
 * The miner is now in cell (x, y): if that is an open cell of a Buried Room, break every loot
 * cell of that room still in the rock. Returns how many loot cells were taken (0 if none).
 */
export function collectRoomLoot(world: WorldApi, x: number, y: number, scratch: CellInfo): number {
  if (y < 0) return 0;
  world.getCell(x, y, scratch);
  const roomId = scratch.roomId;
  if (roomId < 0 || scratch.solid) return 0;
  const rooms = world.rooms();
  for (let i = 0; i < rooms.length; i++) {
    const r = rooms[i];
    if (r.roomId !== roomId) continue;
    let n = 0;
    for (let ly = r.y0; ly < r.y0 + r.h; ly++)
      for (let lx = r.x0; lx < r.x0 + r.w; lx++) {
        world.getCell(lx, ly, scratch);
        if (!scratch.solid || scratch.roomId !== roomId || !isLoot(scratch.special)) continue;
        if (world.breakCell(lx, ly, 'dig')) n++;
      }
    return n;
  }
  return 0;
}
