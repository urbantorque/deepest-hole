/**
 * Roadmap Phase 8 strings: quicker surface visits (Buy and ride down, the short stamp and the big
 * stamp's record ribbon) and Ride Catch (its first-item hint, the PERFECT tag), plus the rival
 * crews' pace tag. Merged into en.ts as `p8Ui` at the end of the UI table. Keys must not collide
 * with en.ts or another lane's file. House style: short, plain, dry; no dashes. Every key here
 * needs a translation in the six language tables.
 */
export const p8Ui: Record<string, string> = {
  // The hub's one-tap button (shares the Sell button's cell once the backpack is empty).
  'hub.buyRide': 'Buy and ride down',
  'hub.buyDig': 'Buy and dig',
  'hub.buyRide.item': '{item} · {cost}',
  'hub.buyRide.aria': 'Buy and ride down: {item} for {cost} coins',
  'hub.buyDig.aria': 'Buy and dig: {item} for {cost} coins',
  // Nothing affordable yet: the button waits, disabled, and says what's next.
  'hub.saving': 'Saving up',
  'hub.saving.next': '{item} in {cost}',
  // The big stamp's ribbon on a record trip, and the short stamp's label.
  'grade.best': 'Personal best',
  'grade.short': 'Hole grade {grade}',
  // Ride Catch: the first item ever names the control (once per player).
  'hint.catch.desktop': 'Something’s floating up the shaft! Press Space as it passes the cage.',
  'hint.catch.touch': 'Something’s floating up the shaft! Tap as it passes the cage.',
  'pop.perfect': 'PERFECT!',
  // A rival cage passing yours on the way up.
  'rival.pace.ahead': '{crew} waves',
  'rival.pace.behind': '{crew} shakes a fist',
};
