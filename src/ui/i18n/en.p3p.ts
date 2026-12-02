/**
 * Roadmap Phase 3, lane P strings. Merged into en.ts: `p3pContent` joins enContent (written
 * content: Inspector lines, names, notes; tests/f-writing-content.test.ts rules apply), `p3pUi`
 * joins the UI table. Keys must not collide with en.ts or another lane's file.
 */
export const p3pContent: Record<string, string> = {
  // Crystal Temple: the first chime of a session (src/mechanics/temple.ts).
  'insp.temple.chime.0': 'That rang. Lowest note first, I’m told. Then upwards.',
  'insp.temple.chime.1': 'Lovely tone. Find the lowest one and work your way up.',
  'insp.temple.chime.2': 'A singing rock. I’ve seen everything now. Nearly everything.',
  // The four chimes rung low to high.
  'insp.temple.solved.0': 'Low to high. The temple approves. So do I, quietly.',
  'insp.temple.solved.1': 'It opened. Somewhere a very old choir is politely clapping.',
  'insp.temple.solved.2': 'Perfect pitch. I’ll put that in your file. In ink.',
  // A dig on the temple's chest while it is still sealed.
  'insp.temple.sealed.0': 'Sealed. Ring the chimes, low to high. Then we’ll talk.',
  'insp.temple.sealed.1': 'That chest won’t open for a shovel. Try music.',
  'insp.temple.sealed.2': 'Locked by crystal. The chimes first, in order.',
  // Gerald's Snack Cupboard chest: snacks for the finale.
  'insp.snack.found.0': 'Three snacks, each the size of a sofa. Someone’s been saving.',
  'insp.snack.found.1': 'Gerald’s snacks. Carry them carefully. He can smell crumbs.',
  'insp.snack.found.2': 'Keep those snacks. They might come in useful further down.',
  // Mother Lode: the race starts (said on 'event:start', so no params). Player text never says "geode"
  // (tests/f-writing-content R1-31 keeps one name, "blue frost rocks", for the Magma coolant).
  'insp.event.motherLode.0': 'A Mother Lode in the wall. Your nemesis has seen it too.',
  'insp.event.motherLode.1': 'Big gem in the wall below. Someone next door is already digging.',
  'insp.event.motherLode.2': 'Race you to it. Not me. Them. Dig.',
  // Mother Lode won.
  'insp.lode.won.0': '{crew} can keep digging. The Mother Lode is yours.',
  'insp.lode.won.1': 'Beat {crew} to it. I’ll pretend I wasn’t cheering.',
  'insp.lode.won.2': 'Mother Lode collected. {crew} will be furious. Very quietly.',
  // Mother Lode lost.
  'insp.lode.lost.0': '{crew} got there first. They waved. Uncalled for.',
  'insp.lode.lost.1': 'Gone. {crew} took the Mother Lode. There’ll be another one.',
  'insp.lode.lost.2': 'That’s {crew} with your Mother Lode. Noted, without enthusiasm.',
  // The first pet merge ever.
  'insp.merge.first.0': 'Three of a kind, now one. My paperwork has never been more confused.',
  'insp.merge.first.1': 'Merged. Stronger, shinier and slightly smug about it.',
  'insp.merge.first.2': 'Three into one. I won’t ask how. I’ll just file it.',
};

export const p3pUi: Record<string, string> = {
  // Mother Lode: the event chip, the banner (ui.ts shows it on 'event:start') and the HUD race bar.
  'event.motherLode': 'Mother Lode',
  'banner.event.motherLode': 'MOTHER LODE!',
  'banner.event.motherLode.sub': 'A Mythic gem in the wall. Beat your nemesis to it',
  'lode.race.title': 'Mother Lode',
  'lode.race.aria': 'Mother Lode race against {crew}',
  'lode.race.you': 'You',
  'lode.race.dist': '{m}m',
  'lode.race.here': 'Here!',
  'toast.lode.won': 'Mother Lode! +{coins} coins. {crew} missed it.',
  'toast.lode.lost': '{crew} took the Mother Lode.',
  // Crystal Temple and the Snack Cupboard.
  'toast.temple.sealed': 'Sealed. Ring the four chimes from low to high.',
  'toast.temple.solved': 'The temple opens! A Crystal Egg is yours.',
  'toast.snacks': '+{n} snacks for Gerald',
  // Pets tab: stars and merging.
  'pets.stars': '{n}-star',
  'pets.merge': 'Merge',
  'pets.merge.aria': 'Merge 3 {rarity} {name} pets into one {stars} {name}',
  'pets.merge.ask': 'Merge 3 {rarity} {name} pets into one {stars} {name}? 2 of them are used up.',
  'pets.merge.ask.slot': 'Merge 3 {rarity} {name} pets into one {stars} {name}? 2 of them are used up and an equip slot empties.',
  'pets.merge.go': 'Merge them',
  'pets.merge.cancel': 'Keep them',
  'toast.merged': '{name} is now {stars}: +{pct}% ability strength.',
  // Eggs tab: egg tokens (Work Order rewards).
  'eggs.tokens': 'Egg tokens: {n}',
  'eggs.tokens.hint': 'A token buys any unlocked egg. Its price stays the same.',
  'eggs.token.use': 'Use a token',
  'eggs.token.aria': 'Use a token on the {name}',
  'toast.eggToken': 'Token spent: {name}.',
};
