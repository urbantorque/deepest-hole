/**
 * Roadmap Phase 4, lane H strings. Merged into en.ts: `p4hContent` joins enContent (written
 * content: Inspector lines and the like; tests/f-writing-content.test.ts rules apply), `p4hUi`
 * joins the UI table. Keys must not collide with en.ts or another lane's file.
 */
export const p4hContent: Record<string, string> = {};

export const p4hUi: Record<string, string> = {
  // The hatch caption card's button (a tap anywhere does the same).
  'hatch.skip': 'Skip',
  'hatch.continue': 'Continue',
  'hatch.next': 'Next egg',
  // Read out once at the reveal (the card's live region).
  'hatch.announce': '{pet} hatched: {rarity}. {ability}',
};
