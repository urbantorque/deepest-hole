/**
 * Roadmap Phase 3, lane G strings. Merged into en.ts: `p3gContent` joins enContent (written
 * content: Inspector lines, names, notes; tests/f-writing-content.test.ts rules apply), `p3gUi`
 * joins the UI table. Keys must not collide with en.ts or another lane's file.
 *
 * Content: the finale's Inspector lines (finale.feed / roll / roar), each Field twist's arrival
 * lines (twist.<id>), and Gerald's eight keepsakes (keepsake.<i>.name / .desc, shown on the reward
 * card and on lane O's Museum shelf). UI: the finale overlay, the Rebirth tab's twist picker, the
 * twist names and one-line effects (twist.<id>.name / .desc) and their toasts.
 */
export const p3gContent: Record<string, string> = {
  // ---- the Gerald finale (src/characters/finale.ts) ----
  'insp.finale.feed.0': 'He’s eating. Nobody make any sudden movements.',
  'insp.finale.feed.1': 'Snack accepted. Gerald has a sweet tooth. Several hundred, actually.',
  'insp.finale.feed.2': 'Crumbs everywhere. I’m not filling in a form for crumbs.',
  'insp.finale.roll.0': 'He’s rolled over. That’s either trust or indigestion.',
  'insp.finale.roll.1': 'Belly up. Apparently that means he likes you. Apparently.',
  'insp.finale.roll.2': 'A tummy the size of a car park. Don’t poke it.',
  'insp.finale.roar.0': 'That was a roar. Every crew in the field dropped their sandwiches.',
  'insp.finale.roar.1': 'I felt that in my clipboard. Catch what falls, quickly.',
  'insp.finale.roar.2': 'He’s awake enough to roar, anyway. Ore incoming. Catch it!',

  // ---- Field twists, said on arrival in the new field ----
  'insp.twist.crystalRich.0': 'This field sparkles. Crystal in everything. I’ve brought sunglasses.',
  'insp.twist.crystalRich.1': 'Crystal all over the place. Try not to look smug about it.',
  'insp.twist.crystalRich.2': 'Shiny field. Crystal combos count for more here. Don’t get giddy.',
  'insp.twist.goldVeins.0': 'Gold in the veins here. I’d polish my shovel if I were you.',
  'insp.twist.goldVeins.1': 'Everything’s gilded in this field. I’d complain, but it suits you.',
  'insp.twist.goldVeins.2': 'Gold veins. Fancy. I’ve switched to my good clipboard.',
  'insp.twist.doubleWorms.0': 'The worms here are keen. They leave little gifts. Say thank you.',
  'insp.twist.doubleWorms.1': 'Wormy field. Longer boosts, extra castings. Wipe your feet anyway.',
  'insp.twist.doubleWorms.2': 'Twice the wriggle in this field. I’ve signed the worms in.',
  'insp.twist.secondWendy.0': 'Wendy’s twin lives under this field. Wanda. Twice the tunnels.',
  'insp.twist.secondWendy.1': 'Two giant worms now. I’ve updated the risk form. It’s a smiley face.',
  'insp.twist.secondWendy.2': 'Wanda comes through when the gold or crystals do. Wave politely.',
  'insp.twist.fossilBeds.0': 'This field’s full of old eggs. Very old. Don’t sit on them.',
  'insp.twist.fossilBeds.1': 'Fossil beds. Dig long enough and the rock coughs up an egg.',
  'insp.twist.fossilBeds.2': 'Prehistoric eggs everywhere. I’ve requested a bigger egg form.',
  'insp.twist.potLuck.0': 'Pots here pay triple. Someone buried their savings. Several someones.',
  'insp.twist.potLuck.1': 'Pot luck field. Break every pot you see. For science.',
  'insp.twist.potLuck.2': 'Stray pots turn up deeper down here too. Keep your eyes peeled.',

  // ---- Gerald's keepsakes: one per finale, in this order (state.keepsakes) ----
  'keepsake.0.name': 'Gerald’s Snore, Bottled',
  'keepsake.0.desc': 'Uncork carefully. It still rattles the lid.',
  'keepsake.1.name': 'One Whisker',
  'keepsake.1.desc': 'Longer than a ladder. Bends politely when touched.',
  'keepsake.2.name': 'Sleepy Tear',
  'keepsake.2.desc': 'From the big yawn. Smells faintly of toast.',
  'keepsake.3.name': 'Nose Print',
  'keepsake.3.desc': 'Pressed in clay the moment he sneezed. Still damp.',
  'keepsake.4.name': 'Belly Fluff',
  'keepsake.4.desc': 'Lavender, surprisingly warm and impossible to brush off.',
  'keepsake.5.name': 'Snack Wrapper',
  'keepsake.5.desc': 'Licked clean and folded neatly. He’s tidier than he looks.',
  'keepsake.6.name': 'Dream Diary',
  'keepsake.6.desc': 'Every page just says ‘dirt’. Lovely handwriting, though.',
  'keepsake.7.name': 'The Lost Pillow',
  'keepsake.7.desc': 'Found under him. He’s been looking for it for centuries.',
};

export const p3gUi: Record<string, string> = {
  // ---- the finale overlay (src/ui/panels/finale.ts) ----
  'finale.label': 'Waking Gerald',
  'finale.title': 'Waking Gerald',
  'finale.intro': 'Shh. He’s still asleep.',
  'finale.feed': 'Toss a snack as he breathes in',
  'finale.wake': 'Tickle his nose on the snore',
  'finale.feed.step': 'Snack {n} of {total}',
  'finale.wake.step': 'Tickle {n} of {total}',
  'finale.toss': 'Toss',
  'finale.tickle': 'Tickle',
  'finale.hit.feed': 'Munch!',
  'finale.hit.wake': 'Snort!',
  'finale.early': 'Too early. Wait for the breath',
  'finale.late': 'Too late. Catch the next one',
  'finale.auto.feed': 'He took it anyway',
  'finale.auto.wake': 'He twitched anyway',
  'finale.roll': 'He rolled over! Belly bonus',
  'finale.roar': 'ROAR!',
  'finale.roar.sub': 'Every crew in the field felt that',
  'finale.rain': 'Catch the falling ore',
  'finale.rain.desktop': 'Catch the falling ore: ← and →',
  'finale.rain.touch': 'Catch the falling ore: hold ◀ or ▶',
  'finale.caught': 'Caught {n}',
  'finale.skip': 'Skip ▶',
  'finale.left': 'Walk left',
  'finale.right': 'Walk right',
  'finale.reward.title': 'A keepsake from Gerald',
  'finale.reward.spare': 'A spare for the shelf',
  'finale.reward.tokens': '+{n} egg tokens',
  'finale.reward.token': '+1 egg token',
  'finale.reward.egg': '+1 Fossil egg',
  'finale.reward.coins': '{coins} coins waiting in Field #{field}',
  'finale.continue': 'Continue',
  'toast.finale.roar': 'Every crew on the board felt that roar.',

  // ---- Field twists (src/content/twists.ts) ----
  'twist.crystalRich.name': 'Crystal-rich',
  'twist.crystalRich.desc': 'Crystal ore turns up everywhere, and crystal combos pay more.',
  'twist.goldVeins.name': 'Gold veins',
  'twist.goldVeins.desc': 'Golden ore turns up four times as often and pays ×3.',
  'twist.doubleWorms.name': 'Double worms',
  'twist.doubleWorms.desc': 'Worm boosts last twice as long; worms and Wendy leave extra castings.',
  'twist.secondWendy.name': 'A second Wendy',
  'twist.secondWendy.desc': 'Her twin, Wanda, tunnels through on Gold Rush and Crystal Rain.',
  'twist.fossilBeds.name': 'Fossil beds',
  'twist.fossilBeds.desc': 'Fossil eggs turn up in the rock as you dig.',
  'twist.potLuck.name': 'Pot luck',
  'twist.potLuck.desc': 'Pots pay ×3, and stray pots hide in the deeper layers.',
  'twist.toast': 'Field twist: {name}. {desc}',
  'twist.sister.toast': 'Wanda, Wendy’s twin, is tunnelling through!',

  // ---- the Rebirth tab (src/ui/panels/rebirthTab.ts) ----
  'rebirth.bodyG': 'Wake him yourself: a snack, a tickle, one big roar. Then a fresh field.',
  'rebirth.keepListG': 'Pets, eggs, egg tokens, finds, fossils, keepsakes, stamps and the Museum.',
  'rebirth.loseListG': 'Coins, tools, upgrades, depth and snacks.',
  'rebirth.twist.title': 'Next field’s twist',
  'rebirth.twist.note': 'Pick one before you wake him. The first one applies if you don’t.',
  'rebirth.twist.picked': 'Picked',
  'rebirth.twist.pick': 'Pick',
  'rebirth.twistNow': 'This field: {name}',
  'rebirth.snacks': 'Snacks for Gerald: {n}',
  'rebirth.keepsakes': 'Keepsakes: {n} of {total}',
};
