/**
 * Roadmap Phase 5, lane W strings (the World Board section of the hub, shared fields). Merged into
 * en.ts as `...p5wUi` at the end of the UI table; keys must not collide with en.ts or another
 * lane's file. House style: short, plain, dry; no dashes. Every key here needs a translation in
 * the six language tables (the lead adds them).
 */
export const p5wUi: Record<string, string> = {
  // The hub rail tab (only while a World server is configured).
  'hub.section.world': 'World',
  // The World section.
  'world.title': 'World Depth Board',
  'world.sub': 'The deepest records this week, from players everywhere.',
  'world.resets': 'New board in {time}',
  'world.time.dh': '{d}d {h}h',
  'world.time.hm': '{h}h {m}m',
  'world.time.m': '{m}m',
  'world.loading': 'Fetching this week’s board…',
  'world.error': 'The World Board can’t be reached right now. Your progress is safe.',
  'world.retry': 'Try again',
  'world.empty': 'Nobody is on this week’s board yet. Sell a load to be the first.',
  'world.guest': 'Sign in to CrazyGames to join the World Board',
  'world.you': 'You are #{rank} of {total} this week',
  'world.youNone': 'Sell a load or beat your record to join this week’s board.',
  'world.list': 'This week’s top diggers',
  'world.rowAria': '{rank}. {name}, {depth}',
  'world.rowAriaReb': '{rank}. {name}, {depth}, rebirths: {reb}',
  'world.yourRow': 'Your place',
  // Shared fields: a real player without a CrazyGames account, and the board's screen-reader note.
  'online.guest': 'Guest {num}',
  'board.realPlayer': 'player',
};
