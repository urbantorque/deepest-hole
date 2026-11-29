/**
 * Written content (Lane F owns this file): Inspector lines, Weird Finds, fossil sets, rooms,
 * certificates, grade verdicts. Merged into the single English table by en.ts.
 * Voice brief: SPEC §11.3. Every line must earn a smile. Bland copy is a bug.
 * Keys: insp.<trigger>.<n> (see src/content/inspector.ts), find.<key>.name/.desc,
 * fossil.<key>.name, fossil.<key>.piece.<piece>, room.<key>.name/.note, cert.<depth>.title/.body,
 * grade.<letter>.<n>.
 */
export const enContent: Record<string, string> = {
  // --- Inspector seed lines from SPEC §11.3 (Lane F writes the rest: 80+ total) ---
  'insp.firstDig.0': 'Ah. A hole. I’ll need to see some depth before I get excited.',
  'insp.depth10.0': 'Ten metres. My nan’s garden has deeper bits.',
  'insp.firstSell.0': 'Money for dirt. Don’t tell anyone how easy this is.',
  'insp.overtaken.0': '{crew} just passed you. They look like they’re having fun.',
  'insp.overtook.0': 'You passed {crew}. Noting that on my clipboard. In pen.',
  'insp.layer.clay.0': 'Clay. Wonderful. Mind your boots.',
  'insp.layer.stone.0': 'Stone. Now it’s a proper hole.',
  'insp.mech.fault.0': 'Ooh. That one went all the way along. Do it again.',
  'insp.caveIn.0': 'That’s a cave-in. That’s a form. That’s my afternoon.',
  'insp.rumbleEscape.0': 'Close one. I’d already started the paperwork.',
  'insp.find.rubberDuck': 'A rubber duck. Filing it under ‘why’.',
  'insp.event.goldRush.0': 'Gold Rush! Everything’s shiny for ninety seconds. Act natural.',
  'insp.event.wormMigration.0': 'That was Wendy. She’s harmless. Mostly.',
  'insp.idle.0': 'Holes don’t dig themselves. Well. Your pets are having a go.',
  'insp.gerald.reveal.0': 'Ah. That’s Gerald. We don’t wake Gerald.',
  'grade.B.0': 'Straight sides. Lacks ambition.',

  // --- Weird Finds seed (SPEC §10.1) ---
  'find.rubberDuck.name': 'Rubber Duck',
  'find.rubberDuck.desc': 'Unbothered. Moisturised. Underground.',
  'find.carKeys.name': 'Car Keys',
  'find.carKeys.desc': 'Someone, somewhere, is still checking their pockets.',
  'find.halfSandwich.name': 'Half a Sandwich',
  'find.halfSandwich.desc': 'Still warm. Don’t think about it.',
  'find.oldPhone.name': 'Old Phone',
  'find.oldPhone.desc': 'One bar of signal at 40 metres. Incredible.',
  'find.messageBottle.name': 'Message in a Bottle',
  'find.messageBottle.desc': 'It says ‘dig deeper’. Rude.',
  'find.gardenGnome.name': 'Garden Gnome',
  'find.gardenGnome.desc': 'Looks like it was trying to escape.',
  'find.singleSock.name': 'Single Sock',
  'find.singleSock.desc': 'Found it. The other one is still missing.',
  'find.dinoToothbrush.name': 'Dinosaur Toothbrush',
  'find.dinoToothbrush.desc': 'Bristles: worn. Owner: extinct.',
  'find.timeCapsule.name': 'Time Capsule (1997)',
  'find.timeCapsule.desc': 'Contains a yo-yo and very strong opinions.',
  'find.treasureMap.name': 'Treasure Map',
  'find.treasureMap.desc': 'X marks the spot. The spot is ‘down’.',
  'find.tinyDoor.name': 'Tiny Door',
  'find.tinyDoor.desc': 'Locked. Nobody answers. Probably for the best.',
  'find.lavaLamp.name': 'Lava Lamp',
  'find.lavaLamp.desc': 'Found in the Magma layer. Somewhat redundant.',
  'find.snowGlobe.name': 'Snow Globe',
  'find.snowGlobe.desc': 'There’s a tiny hole inside it. With a tiny you.',
  'find.ladder.name': 'A Ladder',
  'find.ladder.desc': 'Would have been useful 300 metres ago.',
  'find.bottomSign.name': 'Sign Reading ‘BOTTOM’',
  'find.bottomSign.desc': 'It isn’t.',

  // --- Rooms seed (SPEC §10.3) ---
  'room.minersCamp.name': 'Miner’s Camp',
  'room.minersCamp.note': 'Gone for lunch. Back soon. 1962.',
  'room.dinoNest.name': 'Dino Nest',
  'room.rowboat.name': 'Sunken Rowboat',
  'room.rowboat.note': 'How?',
  'room.snackCupboard.name': 'Gerald’s Snack Cupboard',
  'room.snackCupboard.note': 'G’s. Do not touch.',

  // --- Fossil set names (SPEC §10.2) ---
  'fossil.moleasaurusRex.name': 'Mole-asaurus Rex',
  'fossil.greatEarthEel.name': 'Great Earth Eel',
  'fossil.crystalPenguin.name': 'Crystal Penguin',
  'fossil.lavaLizardKing.name': 'Lava Lizard King',

  // --- Certificates (SPEC §11.2) ---
  'cert.100.title': 'This hole is officially Quite Deep',
};
