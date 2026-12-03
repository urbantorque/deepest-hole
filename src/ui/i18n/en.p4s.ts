/**
 * Roadmap Phase 4, lane S strings. Merged into en.ts: `p4sContent` joins enContent (written
 * content: Inspector lines and the like; tests/f-writing-content.test.ts rules apply), `p4sUi`
 * joins the UI table. Keys must not collide with en.ts or another lane's file.
 */
export const p4sContent: Record<string, string> = {};

export const p4sUi: Record<string, string> = {
  // The docked sheet's rail (four sections) and the two-view switches above the pane.
  'hub.sections': 'Surface sections',
  'hub.section.shop': 'Shop',
  'hub.section.pets': 'Pets',
  'hub.section.museum': 'Museum',
  'hub.section.rebirth': 'Rebirth',
  'hub.section.locked': '{tab}, locked',
  'hub.sub.shop': 'Tools and upgrades',
  'hub.sub.pets': 'Eggs and pets',
  'hub.tab.petsList': 'Your pets',
  // Under SELL ALL: the backpack count.
  'hub.sellPack': 'Backpack {count}/{cap}',
  // The lawn's signposts while the hub is open.
  'hub.places': 'Places on the lawn',
  'hub.sign.museum': 'Museum',
  'hub.sign.museum.aria': 'Museum: your collection',
  'hub.sign.eggs': 'Eggs',
  'hub.sign.eggs.aria': 'Egg pedestal: eggs and pets',
  'hub.sign.ride': 'Ride down',
  'hub.sign.ride.aria': 'Lift: ride down',
  'hub.sign.sell': 'Sell +{v}',
  'hub.sign.sell.aria': 'Sell stand: sell all for {v} coins',
  'hub.sign.shop': 'Shop',
  'hub.sign.shop.aria': 'Shop hut: tools and upgrades',
};
