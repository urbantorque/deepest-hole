/**
 * Roadmap Phase 7 strings: Dig Fever (the HUD meter and its big button, the first-ready hint, the
 * Work Order) and the Inspector's Fever lines. Merged into en.ts: `p7fUi` at the end of the UI
 * table, `p7fContent` at the end of the content table. Keys must not collide with en.ts or another
 * lane's file. House style: short, plain, dry; no dashes. Every key here needs a translation in the
 * six language tables.
 */
export const p7fUi: Record<string, string> = {
  // The HUD meter (bottom centre, once it unlocks after BALANCE.fever.unlockTrips trips).
  'hud.fever': 'Fever',
  'hud.fever.aria': 'Dig Fever meter',
  'hud.fever.pct': '{pct}%',
  'hud.fever.ready': 'Ready',
  'hud.fever.on': 'Dig Fever!',
  'hud.fever.left': '{s}s',
  // The big button that appears when the meter is full (underground).
  'hud.fever.fire': 'Dig Fever!',
  'hud.fever.fire.aria': 'Fire Dig Fever',
  'hud.fever.key': 'F',
  // The first time it fills (once per player).
  'hint.fever.desktop': 'Dig Fever is ready! Press F and dig like mad.',
  'hint.fever.touch': 'Dig Fever is ready! Tap the big button and dig like mad.',
  // Work Order.
  'orders.text.fever': 'Fire Dig Fever {n} times. I’ll be over here.',
  'orders.text.fever.one': 'Fire Dig Fever once. I’ll be over here.',
  'orders.stamp.fever': 'Fever Pitch',
};

export const p7fContent: Record<string, string> = {
  // The first full meter of a session (the hint teaches the control: never name keys here).
  'insp.fever.ready.0': 'Fever is not an approved digging posture. I’ll allow it.',
  'insp.fever.ready.1': 'Your meter’s full. My form has no box for that.',
  'insp.fever.ready.2': 'Fully charged, are we? Do try to stay in the lane.',
  // Firing it.
  'insp.fever.start.0': 'Fever is not an approved digging posture.',
  'insp.fever.start.1': 'Three blocks wide. That’s not a hole, that’s a corridor.',
  'insp.fever.start.2': 'Steady on. Some of us are holding clipboards.',
  'insp.fever.start.3': 'I’ll file this under “enthusiasm”. Again.',
};
