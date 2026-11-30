/**
 * Lane U (Phase 1 "Feel", ROADMAP opportunity 4). Progressive disclosure of upgrades: a card shows
 * only once it means something to the player. Pure, derived from saved state only (no new save
 * fields), so a reload never hides a card that was showing:
 *  - Backpack, Lift Speed, Lamp: always.
 *  - Luck: after two selling trips (the first-sale flag and stats.trips >= 2; GameState keeps no
 *    sell counter), or a record depth of 25 m.
 *  - Supports: record depth >= 30 m (rumbles can start there).
 *  - Cooling Suit: record depth >= 500 m (it unlocks at 600 m; the card shows "Unlocks at 600m").
 *  - Night Shift: owns at least one pet.
 *  - Pet Slots: owns at least as many pets as there are slots.
 *  - Any upgrade already bought (level > 0) stays visible (older saves, rebirths keep pets).
 * Record depth is all-time, so cards never disappear after a rebirth.
 */
import type { UpgradeKind } from '../../core/ids';
import type { GameState } from '../../core/state';

/** state.hints flag set on the first real sale ('sell' with coins): gates the sideways hint (QA R2-01). */
export const SOLD_FLAG = 'ftue.sold';

export const LUCK_TRIPS = 2;
export const LUCK_FROM_M = 25;
export const SUPPORTS_CARD_FROM_M = 30;
export const COOLING_CARD_FROM_M = 500;

/** The player has sold ore at least once (older saves: the Inspector's first-sell line flag). */
export function soldOnce(st: GameState): boolean {
  return st.hints[SOLD_FLAG] === true || st.hints['insp.firstSell'] === true;
}

export function upgradeRelevant(kind: UpgradeKind, st: GameState): boolean {
  if ((st.upgrades[kind] ?? 0) > 0) return true;
  const rec = st.recordDepth;
  const pets = st.pets.length;
  switch (kind) {
    case 'backpack':
    case 'liftSpeed':
    case 'lamp':
      return true;
    case 'luck':
      return rec >= LUCK_FROM_M || (soldOnce(st) && st.stats.trips >= LUCK_TRIPS);
    case 'supports':
      return rec >= SUPPORTS_CARD_FROM_M;
    case 'cooling':
      return rec >= COOLING_CARD_FROM_M;
    case 'nightShift':
      return pets >= 1;
    case 'petSlots':
      return pets >= 1 && pets >= st.equipped.length;
  }
}
