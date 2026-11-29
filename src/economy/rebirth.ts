/**
 * Lane C. Rebirth maths (SPEC §12 "Effect"). Wake Gerald -> Field #N+1.
 *
 * Resets: coins, tool, upgrades (except Pet Slots and Night Shift, see DECISIONS: Lane C), backpack,
 *   current depth / player position, this field's dug cells, pulled ore, pickups, field max depth,
 *   the trip, Buried Rooms (they are per field) and geraldSeen (you must reach him again to re-wake him).
 * Keeps: pets, unhatched eggs, equipped slots, finds, fossils, certificates (Museum), record depth,
 *   hints, stats, lifetime totals, cooldown timestamps.
 * Grants: rebirths++ (each = +50% permanent ore value, additive), fieldNumber++.
 */
import type { Balance } from '../config/balance';
import { SPAWN_X, SURFACE_Y } from '../core/field';
import { UPGRADE_KINDS, type UpgradeKind } from '../core/ids';
import { newTrip, type GameState } from '../core/state';

/** Upgrades that survive a rebirth (they belong to the pets/offline systems, which are kept). */
export const REBIRTH_KEEPS_UPGRADES: readonly UpgradeKind[] = ['petSlots', 'nightShift'];

export function applyRebirthToState(state: GameState, b: Balance): void {
  void b;
  state.coins = 0;
  state.tool.tier = 0;
  state.tool.level = 0;
  for (const k of UPGRADE_KINDS) if (!REBIRTH_KEEPS_UPGRADES.includes(k)) state.upgrades[k] = 0;
  state.backpack.count = 0;
  state.backpack.value = 0;
  for (let i = 0; i < state.backpack.byRarity.length; i++) state.backpack.byRarity[i] = 0;
  state.player.x = SPAWN_X;
  state.player.y = SURFACE_Y;
  state.player.returnX = SPAWN_X;
  state.player.returnY = SURFACE_Y;
  state.fieldMaxDepth = 0;
  state.dug.clear();
  state.oreTaken.clear();
  state.pickups.length = 0;
  for (let i = 0; i < state.rooms.length; i++) state.rooms[i] = false;
  state.geraldSeen = false;
  state.trip = newTrip(0);
  state.rebirths += 1;
  state.fieldNumber += 1;
}

/** Permanent ore value multiplier: 1 + 0.5 x rebirths + 0.05 x completed fossil sets. */
export function permanentMultOf(state: GameState, b: Balance): number {
  let sets = 0;
  const f = state.fossils;
  for (let s = 0; s < f.length; s++) {
    const set = f[s];
    let all = set.length > 0;
    for (let p = 0; p < set.length; p++) if (!set[p]) all = false;
    if (all) sets++;
  }
  return 1 + b.rebirth.valueBonusPerRebirth * state.rebirths + b.discoveries.fossilSetValueBonus * sets;
}
