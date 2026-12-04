/**
 * English string table (SPEC §15): EVERY player-facing string lives in this file.
 * Two sections: UI strings (`en`, Lane D) and written content (`enContent` below, Lane F: Inspector
 * lines, Weird Finds, fossils, rooms, certificates, grade verdicts), merged into `en`.
 * src/ui/i18n/en.content.ts only re-exports `enContent` for the content tools and tests.
 * Never hard-code a player-facing string anywhere else.
 * House style: short, plain, dry. No em dashes. "{name}" placeholders are filled by t().
 */

/**
 * Written content (Lane F owns this section): Inspector lines, Weird Finds, fossil sets, rooms,
 * certificates, grade verdicts. Merged into `en` below.
 * Voice brief: SPEC §11.3. Every line must earn a smile. Bland copy is a bug.
 * Keys: insp.<trigger>.<n> (see src/content/inspector.ts), insp.find.<findKey> (one-offs),
 * find.<key>.name/.desc, fossil.<key>.name/.desc, fossil.<key>.piece.<piece>,
 * room.<key>.name/.note, cert.<depth>.title/.body, grade.<letter>.<n>.
 *
 * House rules (enforced by tests/f-writing-content.test.ts):
 *  - Inspector lines and grade verdicts: one line, at most 14 words. Find descriptions: at most 12.
 *  - Dry, deadpan, slightly weary, secretly proud. Never mean. Never mention ads. PEGI 12.
 *  - Curly quotes and apostrophes, no em/en dashes. Only `{crew}` (overtaken/overtook) as a param.
 *  - CONTENT.md is generated from this section: node tools/run-ts.mjs src/content/writeDoc.ts
 */
import { p3gContent, p3gUi } from './en.p3g';
import { p3oContent, p3oUi } from './en.p3o';
import { p3pContent, p3pUi } from './en.p3p';
import { p4hContent, p4hUi } from './en.p4h';
import { p4sContent, p4sUi } from './en.p4s';
import { p5wUi } from './en.p5w'; // [P5-W]
import { p7fContent, p7fUi } from './en.p7f';
import { p8Ui } from './en.p8';

export const enContent: Record<string, string> = {
  // =========================================================================================
  // Hole Inspector (SPEC §11). Variant 0 of each trigger is the canonical first line.
  // =========================================================================================

  // --- first minutes ---
  'insp.firstDig.0': 'Ah. A hole. I’ll need to see some depth before I get excited.',
  'insp.firstDig.1': 'There it is. Hole number one. I’ll open a file.',
  'insp.firstDig.2': 'Right then. Down is that way. That’s the whole job, really.',
  'insp.firstDig.3': 'New field, new hole. I’ve cleared my whole afternoon for this.',

  'insp.depth10.0': 'Ten metres. My nan’s garden has deeper bits.',
  'insp.depth10.1': 'Ten metres. Small, but I’ve written it down. In pencil.',
  'insp.depth10.2': 'Ten metres! Steady on. No, don’t steady on. Keep going.',

  'insp.firstSell.0': 'Money for dirt. Don’t tell anyone how easy this is.',
  'insp.firstSell.1': 'You sold rocks. For money. I’m reviewing my career choices.',
  'insp.firstSell.2': 'Coins! Spend them on something pointy. A pickaxe, ideally.',

  'insp.firstPurchase.0': 'Look at you, all equipped. I’ve changed your file to ‘professional’.',
  'insp.firstPurchase.1': 'New gear! The rocks have been informed. They’re nervous.',
  'insp.firstPurchase.2': 'Money well spent. I’d know. I read receipts for fun.',

  'insp.backpackFull.0': 'Backpack’s full. Anything you dig now, the hole keeps.',
  'insp.backpackFull.1': 'That bag’s full. Any more and it’ll need its own lift.',
  'insp.backpackFull.2': 'Bag’s bulging. Lift’s that way. The big glowing button.',
  'insp.backpackFull.3': 'Full backpack. Very heavy. Very valuable. Very time to go up.',

  'insp.lift.ride.0': 'Going up. Mind the doors. There aren’t any doors.',
  'insp.lift.ride.1': 'That cable’s older than me. Sturdier, though.',
  'insp.lift.ride.2': 'Up you come. I’ll have the stamp ready.',
  'insp.lift.ride.3': 'Wave at the other crews. Politely. Not too much.',
  'insp.lift.ride.4': 'This lift was inspected last Tuesday. By me. It’s fine. Probably.',
  'insp.lift.ride.5': 'Lovely haul. Don’t spend it all at once. Spend most of it.',

  'insp.welcomeBack.0': 'Welcome back. Your pets kept busy. I kept inspecting.',
  'insp.welcomeBack.1': 'There you are. I’ve kept your hole exactly as you left it.',
  'insp.welcomeBack.2': 'Oh, you’re back. The hole missed you. I missed you a normal amount.',

  // --- layers ---
  'insp.layer.clay.0': 'Clay. Wonderful. Mind your boots.',
  'insp.layer.clay.1': 'Twenty-five metres. Clay. Basically mud with ambitions.',
  'insp.layer.clay.2': 'Clay. You’ll be finding this in your socks for weeks.',

  'insp.layer.stone.0': 'Stone. Now it’s a proper hole.',
  'insp.layer.stone.1': 'Seventy-five metres. Stone. I’ve upgraded you to ‘serious’.',
  'insp.layer.stone.2': 'Stone. Hard, grey, and secretly full of shortcuts. Look for glowing cracks.',

  'insp.layer.basalt.0': 'Basalt. Dark, hard and a bit hissy. Don’t sniff the green bits.',
  'insp.layer.basalt.1': 'Basalt. My clipboard says ‘deep’. My knees say ‘very deep’.',
  'insp.layer.basalt.2': 'A hundred and seventy-five metres. I’ll need a longer tape measure.',

  'insp.layer.crystal.0': 'Crystal Caverns. Oh, it’s lovely. Don’t tell anyone I said ‘lovely’.',
  'insp.layer.crystal.1': 'The rocks are singing now. Normal. Completely normal. Carry on.',
  'insp.layer.crystal.2': 'Three hundred and seventy-five metres. Bring sunglasses next time.',

  'insp.layer.magma.0': 'Magma. I can feel it through the walkie-talkie.',
  'insp.layer.magma.1': 'It’s hot. Blue frost rocks cool you down. I’d hug one, personally.',
  'insp.layer.magma.2': 'Magma. The floor is lava. So are the walls. Mind out.',

  'insp.layer.void.0': 'The Void. Things float down here. Don’t drift off.',
  'insp.layer.void.1': 'A thousand metres. I didn’t know holes were allowed down here.',
  'insp.layer.void.2': 'The Void. Very quiet. Too quiet. Apart from the snoring.',

  // --- signature mechanics, first appearance ---
  'insp.mech.worm.0': 'Worm boost! Nobody knows how it works. Nobody’s asked the worm.',
  'insp.mech.worm.1': 'Worm boost! Faster digging, and the worm’s fine. I checked.',
  'insp.mech.worm.2': 'Zoom. That worm’s done more for your career than I have.',

  'insp.mech.pot.0': 'Buried pots. Full of coins. Someone didn’t trust banks.',
  'insp.mech.pot.1': 'Smash the pots. It’s fine. I’ve checked, they’re not antiques.',
  'insp.mech.pot.2': 'Pot coins don’t need backpack space. Very considerate, pots.',

  'insp.mech.fault.0': 'Ooh. That one went all the way along. Do it again.',
  'insp.mech.fault.1': 'The whole line went! I’ve drawn a little star on my clipboard.',
  'insp.mech.fault.2': 'Crack, crack, crack, crack. I could watch that all day.',

  'insp.mech.gas.0': 'Poof! Gas pockets do that. You’re fine. Eyebrows probably fine.',
  'insp.mech.gas.1': 'Green hissy blocks go bang. A polite bang. It just shoves you aside.',
  'insp.mech.gas.2': 'Gas pocket. One-second fuse. Count to one. Well done.',

  'insp.mech.crystal.0': 'That’s a combo. Hear them sing? I may hum along. Quietly.',
  'insp.mech.crystal.1': 'Crystal combo! Get to five and I’ll need a lie down.',
  'insp.mech.crystal.2': 'Pretty, aren’t they? Pretty valuable, too, if you match the colours.',

  'insp.mech.heat.0': 'Your boots are melting a bit. Break a blue frost rock, quickly.',
  'insp.mech.heat.1': 'Feeling warm? Blue frost rocks. Break one. Thank me later.',
  'insp.mech.heat.2': 'It gets hot. Blue frost rocks fix that. So does going home.',

  'insp.mech.void.0': 'Low gravity. You’re basically a balloon now. Try not to look smug.',
  'insp.mech.void.1': 'You’re floating! Don’t look down. Well, do. That’s the job.',
  'insp.mech.void.2': 'Ore floats to you down here. Lazy, but I’ll allow it.',
  'insp.mech.void.3': 'Some blocks flicker. Wait for them. They’re just shy.',

  'insp.heat.full.0': 'Too hot! Your tool’s glowing. That’s not a good glow.',
  'insp.heat.full.1': 'You’re cooking, and not in the nice way. Find a blue frost rock.',
  'insp.heat.full.2': 'Overheated again. Half speed. Find a blue frost rock before my clipboard melts.',

  // --- rivals ({crew} = crew display name) ---
  'insp.overtaken.0': '{crew} just passed you. They look like they’re having fun.',
  'insp.overtaken.1': '{crew} went past. I’ve marked them down for showing off.',
  'insp.overtaken.2': 'That’s {crew} ahead now. Purely temporary, I’m sure.',
  'insp.overtaken.3': '{crew} overtook you. They waved. I didn’t wave back. Loyalty.',
  'insp.overtaken.4': '{crew} got deeper. Wonky sides, though. I looked.',
  'insp.overtaken.5': 'Oh, {crew} got past. Cheeky. Go and get them back.',

  'insp.overtook.0': 'You passed {crew}. Noting that on my clipboard. In pen.',
  'insp.overtook.1': 'Bye, {crew}. Do write.',
  'insp.overtook.2': 'You’re past {crew}. My pen did a little celebratory wiggle.',
  'insp.overtook.3': 'Left {crew} behind. No victory dance. Well, a very small one.',
  'insp.overtook.4': 'Overtook {crew}. I’ve underlined it. Twice.',
  'insp.overtook.5': 'That’s {crew} sorted. Not that I’m taking sides. Who’s next?',

  // --- hazard ---
  'insp.rumbleEscape.0': 'Close one. I’d already started the paperwork.',
  'insp.rumbleEscape.1': 'Made it! The ceiling’s sulking, but you made it.',
  'insp.rumbleEscape.2': 'Phew. A cave-in that didn’t happen. My favourite kind.',
  'insp.rumbleEscape.3': 'Nicely done. The hole’s a bit grumpy. Give it a minute.',
  'insp.rumbleEscape.4': 'Lift came, you went, rocks fell. Perfect order.',

  'insp.caveIn.0': 'That’s a cave-in. That’s a form. That’s my afternoon.',
  'insp.caveIn.1': 'Well, that’s come down. You alright? Good. The form asks.',
  'insp.caveIn.2': 'Cave-in. You’re fine. The ceiling, less so.',
  'insp.caveIn.3': 'Down it came. Dust yourself off. I’ll fetch the clipboard.',

  'insp.caveIn.guard.0': 'Your pet took that cave-in on the chin. Promotion incoming.',
  'insp.caveIn.guard.1': 'Your little guard curled up and took it. I’m recommending a medal.',
  'insp.caveIn.guard.2': 'Cave-in cancelled. Your pet handled it. I didn’t even find my pen.',

  // --- ore, finds, fossils, eggs ---
  'insp.rareOre.0': 'That’s a good one. A very good one. I’m not jealous.',
  'insp.rareOre.1': 'Shiny. Very shiny. I’ve had to sharpen my pencil.',
  'insp.rareOre.2': 'Ooh. Don’t drop that. Don’t even look at it funny.',
  'insp.rareOre.3': 'That’s worth more than my car. Not that I have a car.',
  'insp.rareOre.4': 'A big one! Stay calm. I’m calm. Look how calm I am.',

  // Duplicates only (every find has its own one-off below): the card says "+coins".
  'insp.find.0': 'Another one? The first one’s doing very well on its plinth.',
  'insp.find.1': 'Déjà vu. Didn’t we dig this up in the last field?',
  'insp.find.2': 'Another one of those. I still don’t know what it is.',
  'insp.find.3': 'No room on the plinth for two. They’d only argue.',
  'insp.find.4': 'A spare. I’ve swapped it for coins. Less dusting.',
  'insp.find.5': 'Two of them. One’s a fake. I can’t tell which. Coins it is.',

  'insp.fossil.0': 'A bone! I’d ask whose, but they’re not answering.',
  'insp.fossil.1': 'Fossil piece. Older than me. Older than my clipboard, even.',
  'insp.fossil.2': 'Another bit of skeleton. Collect the set. Bones love a set.',
  'insp.fossil.3': 'That’s a fossil. Old bone, brand new paperwork.',
  'insp.fossil.4': 'Bones! Don’t worry. They’re ancient. Reassuringly, extremely ancient.',
  'insp.fossil.5': 'Put that with the others. Gently. It’s had a long day. Several million.',

  'insp.fossilSet.0': 'A whole skeleton! It’s going on the lawn. The neighbours will love it.',
  'insp.fossilSet.1': 'Complete! It’s up on the lawn now. Looking proud. Very extinct.',
  'insp.fossilSet.2': 'Every bone accounted for. I’ve never been so pleased about paperwork.',

  'insp.eggFound.0': 'An egg. Down here. I’m not asking how.',
  'insp.eggFound.1': 'A fossil egg! Pop it in your pocket. Gently. It’s an antique.',
  'insp.eggFound.2': 'Egg found. Keep it warm. Not Magma warm, though.',

  'insp.hatch.0': 'It’s alive! Welcome to the team. You’re on probation.',
  'insp.hatch.1': 'A new pet. I’ve issued it a hard hat. A tiny one.',
  'insp.hatch.2': 'Congratulations, it’s a… something. I’ll check the form.',
  'insp.hatch.3': 'Another recruit. The more the merrier. The more forms, too.',
  'insp.hatch.4': 'It’s looking at you like you’re family. You are now.',

  // --- rooms ---
  'insp.room.minersCamp.0': 'A camp! Their lunch break’s gone on a bit. I’ll have a word.',
  'insp.room.minersCamp.1': 'Someone lived down here. Tidy, too. I’d give it a B.',
  'insp.room.minersCamp.2': 'Open the chest. They won’t mind. They’re still at lunch.',

  'insp.room.dinoNest.0': 'A nest! There’s an egg. Take it home. I think you’re a parent now.',
  'insp.room.dinoNest.1': 'A dinosaur nest. If it hatches, it’s yours. That’s the rule.',
  'insp.room.dinoNest.2': 'Careful with the egg. Its mum was the size of a bus. Allegedly.',

  'insp.room.rowboat.0': 'A rowboat. I’ve looked for the sea. There isn’t one. Anywhere.',
  'insp.room.rowboat.1': 'A boat. Down here. Someone took a very wrong turn.',
  'insp.room.rowboat.2': 'Sunken rowboat. Sunk in what, I’d like to know.',

  'insp.room.crystalTemple.0': 'A temple! Play the crystals low to high. No pressure. Some pressure.',
  'insp.room.crystalTemple.1': 'I’ve taken my hard hat off. Against regulations, but it’s a temple.',
  'insp.room.crystalTemple.2': 'Shh. It’s a temple. Dig respectfully.',

  'insp.room.snackCupboard.0': 'A cupboard marked ‘G’. I don’t want to know. Take the coins.',
  'insp.room.snackCupboard.1': 'Crumbs the size of boulders. Whoever ‘G’ is, they’re big.',
  'insp.room.snackCupboard.2': 'Take the coins. Leave the crumbs exactly where they were.',

  'insp.room.alienPod.0': 'An alien pod. I don’t have a form for this. I’ll make one.',
  'insp.room.alienPod.1': 'Abandoned spaceship. Parked badly. I’m issuing a ticket.',
  'insp.room.alienPod.2': 'Nobody home. Just a note and some loot. Considerate aliens.',

  // --- global-clock events ---
  'insp.event.goldRush.0': 'Gold Rush! Everything’s shiny for ninety seconds. Act natural.',
  'insp.event.goldRush.1': 'It’s a Gold Rush! Quick, look busy. Busier. That’s it.',
  'insp.event.goldRush.2': 'Gold Rush. Double value on everything. Even the boring bits.',

  'insp.event.crystalRain.0': 'It’s raining crystals. Underground. I’ve stopped asking questions.',
  'insp.event.crystalRain.1': 'Crystal Rain! Your ore might come out sparkly. Sparkly is good.',
  'insp.event.crystalRain.2': 'Crystal Rain. Triple value on the sparkly ones. Hard hats on.',

  'insp.event.wormMigration.0': 'That was Wendy. She’s harmless. Mostly.',
  'insp.event.wormMigration.1': 'Wendy says hello. Well, she wiggled. I’m counting that as hello.',
  'insp.event.wormMigration.2': 'Wendy’s been through. Check her tunnel. She leaves little gifts.',
  'insp.event.wormMigration.3': 'Ah, Wendy. Big, friendly, never wipes her feet.',

  // --- depth milestones ---
  'insp.record.0': 'New record! I’ve rubbed out the old one. Very satisfying.',
  'insp.record.1': 'Deepest you’ve ever been. I’m not saying I’m proud. I’m not not saying it.',
  'insp.record.2': 'Record depth. I’ve had to tape an extra page onto the map.',
  'insp.record.3': 'A new personal best. I’ve moved the little flag.',
  'insp.record.4': 'Further than ever. The hole’s impressed. I’m adjacent to impressed.',

  'insp.certificate.0': 'Hold still. Certificate. Stamped, signed, slightly smudged. Congratulations.',
  'insp.certificate.1': 'Another certificate. I’ve practised my signature specially. It’s got a loop now.',
  'insp.certificate.2': 'Official recognition! I’ve only got four of these. This one’s yours.',
  'insp.certificate.3': 'Certificate time. Frame it. Or don’t. I’ll know, though.',

  // --- Gerald: the build-up (500 m knocking, 900 m in time with you), the reveal ---
  'insp.gerald.knock.0': 'Hear that knocking? No, you didn’t. Keep digging.',
  'insp.gerald.knock.1': 'That knocking is just the pipes. There are no pipes.',
  'insp.gerald.knock.2': 'Probably rocks settling. Rocks do that. Rhythmically.',
  'insp.gerald.knock.3': 'I’m sure the knocking is nothing. I’ve written ‘nothing’ in capitals.',
  'insp.gerald.knock.4': 'Knock knock. No. We’re not doing that one.',
  'insp.gerald.knock.5': 'That sound? Ignore it. I’m ignoring it with both ears.',

  'insp.gerald.near.0': 'It’s knocking in time with you now. Let’s not read into that.',
  'insp.gerald.near.1': 'Dig a bit more quietly, would you? No reason. Just manners.',
  'insp.gerald.near.2': 'Whatever’s down there, it’s breathing. I’ll be up here. Supervising.',
  'insp.gerald.near.3': 'If anything down there says hello, do not say hello back.',
  'insp.gerald.near.4': 'I’ve moved my chair further from the hole. Unrelated.',

  'insp.gerald.reveal.0': 'Ah. That’s Gerald. We don’t wake Gerald.',
  'insp.gerald.reveal.1': 'Gerald. Asleep since before forms existed. Let’s keep it that way.',
  'insp.gerald.reveal.2': 'Shh. Gerald’s sleeping. Dig on tiptoe.',

  'insp.rebirth.0': 'Gerald sneezed, you flew. New field. I’ve brought a fresh clipboard.',
  'insp.rebirth.1': 'Well, you woke Gerald. Bold. Same hole rules, bigger numbers.',
  'insp.rebirth.2': 'Sorry, I come with the field. Like the grass. But with forms.',
  'insp.rebirth.3': 'Back at the top, and everything’s worth more. Even my opinion.',

  // --- downtime (variant 0 needs a pet; variant 7 is its pet-free twin, for players with none) ---
  'insp.idle.0': 'Holes don’t dig themselves. Well. Your pets are having a go.',
  'insp.idle.1': 'Still there? Just checking. The hole’s getting lonely.',
  'insp.idle.2': 'Taking a break? Very wise. I’ll have one too. On the clock.',
  'insp.idle.3': 'I’ll just stand here, then. I’ve brought a flask.',
  'insp.idle.4': 'The ground’s not going anywhere. That’s rather the point of ground.',
  'insp.idle.5': 'Is this a tactical pause? I’ll put down ‘tactical’.',
  'insp.idle.6': 'Hello? Hole Inspector to digger. Over.',
  'insp.idle.7': 'Holes don’t dig themselves. I’ve watched. For hours.',

  // --- one-off lines, said the first time each Weird Find is dug up (insp.find.<key>) ---
  // Each line shows inside the find card, under the find's name and the card's own joke: never repeat
  // either (QA R3-07). Only rubberDuck (the SPEC seed), stoneDuck and headInspectorClipboard name theirs.
  'insp.find.rubberDuck': 'A rubber duck. Filing it under ‘why’.',
  'insp.find.carKeys': 'I’ll hand them in. Lost property is my second-favourite form.',
  'insp.find.halfSandwich': 'Bag it. Label it. We never speak of this again.',
  'insp.find.singleSock': 'I’ll file it with the others. I have a whole drawer.',
  'insp.find.oldPhone': 'If it rings, I’m not here.',
  'insp.find.gardenGnome': 'Put him back up top. He’ll only try again.',
  'insp.find.messageBottle': 'Not from me. I’d have used a form.',
  'insp.find.treasureMap': 'Finally, some paperwork I actually approve of.',
  'insp.find.timeCapsule': 'I’ve read the opinions. They haven’t aged well.',
  'insp.find.dinoToothbrush': 'Better bristles than mine. Let’s move on.',
  'insp.find.tinyDoor': 'I’ve slid a tiny form under it.',
  'insp.find.ladder': 'I’m not saying anything. I’m writing it down, though.',
  'insp.find.snowGlobe': 'Don’t shake it. Tiny you is busy.',
  'insp.find.lavaLamp': 'I had one of those. Then I grew up. Briefly.',
  'insp.find.bottomSign': 'Someone gave up here. Amateurs. Keep going.',
  'insp.find.tvRemote': 'Up top, a whole family just stopped arguing.',
  'insp.find.jigsawPiece': 'I’ll add it to my other unfinished projects.',
  'insp.find.wellyBoot': 'Clay’s keeping the other one as a deposit.',
  'insp.find.pocketCalculator': 'I’ll use it for your grade. I’d been using my fingers.',
  'insp.find.kite': 'I’d fly it, but the forecast down here is ‘ceiling’.',
  'insp.find.stoneDuck': 'Another duck. Stone, this time. Filing it under ‘why, historically’.',
  'insp.find.sundial': 'Without the sun, it’s just a very confident plate.',
  'insp.find.bowlingBall': 'Strike. Well, you struck it. That counts.',
  'insp.find.cavePainting': 'I’d frame it, but it’s attached to a cave.',
  'insp.find.runnerUpTrophy': 'I’ve got one. Best Clipboard, 1981. We don’t discuss it.',
  'insp.find.libraryBook': 'Not my department. Different stamp entirely.',
  'insp.find.ancientComplaint': 'Same handwriting as my neighbour. Probably a coincidence.',
  'insp.find.giantTooth': 'No fillings. Whoever lost it was very good at flossing.',
  'insp.find.tuningFork': 'Don’t tap it near the crystals. They get competitive.',
  'insp.find.penguinBowTie': 'Finally, someone dressed for an inspection.',
  'insp.find.crystalBall': 'I asked about my promotion. It went very cloudy.',
  'insp.find.discoBall': 'No dancing. This is a place of work.',
  'insp.find.thermometer': 'It’s not wrong. Drink some water.',
  'insp.find.fireExtinguisher': 'I’ve ticked ‘fire safety’. Magma inspection complete.',
  'insp.find.iceCube': 'Pop it in my flask, would you? Long shift.',
  'insp.find.alarmClock': 'Whoever owns it sleeps very, very heavily.',
  'insp.find.gravityManual': 'Page two says ‘see page one’. Typical.',
  'insp.find.pocketBlackHole': 'Technically, I should inspect it. I won’t.',
  'insp.find.universeApplication': 'Unsigned. I’ll send it back. Again.',
  'insp.find.headInspectorClipboard': 'That’s my boss’s clipboard. ‘Promising’? He never says ‘promising’.',

  // =========================================================================================
  // Hole Grade verdicts (SPEC §11.2): the UI shows "Hole grade" + letter; this is the verdict.
  // =========================================================================================
  'grade.D.0': 'Technically a hole. I’ll allow it. Technically.',
  'grade.D.1': 'Short and sweet. Mostly short.',
  'grade.D.2': 'I’ve seen deeper puddles. Very nice puddles, mind.',
  'grade.D.3': 'A warm-up. I’m assuming that was a warm-up.',
  'grade.D.4': 'A brief visit. I’ve filed it under ‘popped in’.',
  'grade.D.5': 'Barely a dent. The worms didn’t even notice.',
  'grade.D.6': 'Quick trip. My pen’s still got its lid on.',
  'grade.D.7': 'That was more of a hello than a hole.',
  'grade.D.8': 'I’ve graded this on a curve. A very gentle curve.',
  'grade.D.9': 'In and out. The lift hadn’t even cooled down.',
  'grade.C.0': 'Adequate. I’ve written ‘adequate’. Neatly.',
  'grade.C.1': 'Respectable. My eyebrows stayed exactly where they were.',
  'grade.C.2': 'Solid effort. Room for improvement. Downwards, ideally.',
  'grade.C.3': 'Perfectly average. The hole’s very happy with average.',
  'grade.C.4': 'Middle of the hole. Steady. Steady is underrated, frankly.',
  'grade.C.5': 'Unremarkable, in a good way. I didn’t have to remark.',
  'grade.C.6': 'A C. Not a bad letter. Very round. Dependable.',
  'grade.C.7': 'Fine. I’ve drawn a small tick. Medium-sized, actually.',
  'grade.C.8': 'Fair work. Nothing to write home about. I’ll write it anyway.',
  'grade.C.9': 'Satisfactory. It’s my most-used stamp. It’s very worn.',
  'grade.B.0': 'Straight sides. Lacks ambition.',
  'grade.B.1': 'Good trip. I’d put it on the fridge.',
  'grade.B.2': 'Tidy work. Bit of a wobble near the top.',
  'grade.B.3': 'Nice haul. A bit deeper and we’ll talk.',
  'grade.B.4': 'Good, honest digging. Not showing off. I appreciate that in a hole.',
  'grade.B.5': 'Proper trip. I’ve ticked the box. Firmly.',
  'grade.B.6': 'Handsome haul. The rocks will be talking about you.',
  'grade.B.7': 'B. Second letter of the alphabet. First in my heart.',
  'grade.B.8': 'Well dug. I’ve used the good stamp. Not the best one.',
  'grade.B.9': 'Getting there. Don’t let it go to your head. Or your helmet.',
  'grade.A.0': 'Very good. I nearly smiled. It was close.',
  'grade.A.1': 'Excellent trip. I’m allowing myself one ‘ooh’.',
  'grade.A.2': 'Lovely depth, lovely haul. Gold star. In pencil, for now.',
  'grade.A.3': 'Superb. My moustache twitched. That hasn’t happened since 1998.',
  'grade.A.4': 'Impressive. I’ve had to get a second clipboard.',
  'grade.A.5': 'That’s an A. I’ve checked twice. Still an A.',
  'grade.A.6': 'Great trip. I’ve phoned my mum. She says well done.',
  'grade.A.7': 'Very tidy. Very deep. Very nearly speechless.',
  'grade.A.8': 'Cracking work. You get a sticker. It’s my last sticker.',
  'grade.A.9': 'Smashing trip. I’ve switched to my good pen for this.',
  'grade.S.0': 'Outstanding. I’ve had to sit down on a bucket.',
  'grade.S.1': 'Perfect. I’m having this one framed. Don’t tell the others.',
  'grade.S.2': 'Exceptional. I’ve run out of stamps. I’m using my thumb.',
  'grade.S.3': 'Magnificent. I’m not crying. It’s dust. Lots of dust.',
  'grade.S.4': 'Historic. I’ll be telling people about this hole for years.',
  'grade.S.5': 'Flawless. I measured it with a ruler. Two rulers.',
  'grade.S.6': 'I’ve no notes. None. I’ve never had no notes before.',
  'grade.S.7': 'Spectacular. I may need a moment. Several moments.',
  'grade.S.8': 'Top marks. The other inspectors won’t believe me. I’ve got photos.',
  'grade.S.9': 'S for super. Or splendid. Or sensational. I’m spoilt for S words.',

  // =========================================================================================
  // Hole Certificates (SPEC §11.2), 100 / 250 / 500 / 1,000 m
  // =========================================================================================
  'cert.100.title': 'This hole is officially Quite Deep',
  'cert.100.body': 'One hundred metres, measured twice. Witnessed by a worm, who was impressed.',
  'cert.250.title': 'This hole is officially Very Deep Indeed',
  'cert.250.body': 'Approved in triplicate. The third copy is for Wendy. She insisted.',
  'cert.500.title': 'This hole is officially Worryingly Deep',
  'cert.500.body': 'Halfway to the bottom. The bottom has started knocking back.',
  'cert.1000.title': 'This hole is officially Deep Enough, Thank You',
  'cert.1000.body': 'One thousand metres. Signed very quietly, so as not to wake anyone.',

  // =========================================================================================
  // Weird Finds (SPEC §10.1): name + one-line description (12 words max)
  // =========================================================================================
  // --- SPEC seed finds ---
  'find.rubberDuck.name': 'Rubber Duck',
  'find.rubberDuck.desc': 'Unbothered. Moisturised. Underground.',
  'find.carKeys.name': 'Car Keys',
  'find.carKeys.desc': 'Someone, somewhere, is still checking their pockets.',
  'find.halfSandwich.name': 'Half a Sandwich',
  'find.halfSandwich.desc': 'Still warm. Don’t think about it.',
  'find.singleSock.name': 'Single Sock',
  'find.singleSock.desc': 'Found it. The other one is still missing.',
  'find.oldPhone.name': 'Old Phone',
  'find.oldPhone.desc': 'One bar of signal at 40 metres. Incredible.',
  'find.gardenGnome.name': 'Garden Gnome',
  'find.gardenGnome.desc': 'Looks like it was trying to escape.',
  'find.messageBottle.name': 'Message in a Bottle',
  'find.messageBottle.desc': 'It says ‘dig deeper’. Rude.',
  'find.treasureMap.name': 'Treasure Map',
  'find.treasureMap.desc': 'X marks the spot. The spot is ‘down’.',
  'find.timeCapsule.name': 'Time Capsule (1997)',
  'find.timeCapsule.desc': 'Contains a yo-yo and very strong opinions.',
  'find.dinoToothbrush.name': 'Dinosaur Toothbrush',
  'find.dinoToothbrush.desc': 'Bristles: worn. Owner: extinct.',
  'find.tinyDoor.name': 'Tiny Door',
  'find.tinyDoor.desc': 'Locked. Nobody answers. Probably for the best.',
  'find.ladder.name': 'A Ladder',
  'find.ladder.desc': 'Would have been useful 300 metres ago.',
  'find.snowGlobe.name': 'Snow Globe',
  'find.snowGlobe.desc': 'There’s a tiny hole inside it. With a tiny you.',
  'find.lavaLamp.name': 'Lava Lamp',
  'find.lavaLamp.desc': 'Found in the Magma layer. Somewhat redundant.',
  'find.bottomSign.name': 'Sign Reading ‘BOTTOM’',
  'find.bottomSign.desc': 'It isn’t.',
  // --- Topsoil ---
  'find.tvRemote.name': 'TV Remote',
  'find.tvRemote.desc': 'Found down the back of the planet.',
  'find.jigsawPiece.name': 'One Jigsaw Piece',
  'find.jigsawPiece.desc': 'It’s sky. Obviously. It’s always sky.',
  // --- Clay ---
  'find.wellyBoot.name': 'One Wellington Boot',
  'find.wellyBoot.desc': 'Someone was told to mind their boots. They didn’t.',
  'find.pocketCalculator.name': 'Pocket Calculator',
  'find.pocketCalculator.desc': 'Solar powered. Hasn’t seen the sun since 1985.',
  'find.kite.name': 'A Kite',
  'find.kite.desc': 'Proof that someone was very, very bad at kites.',
  // --- Stone ---
  'find.stoneDuck.name': 'Stone Duck',
  'find.stoneDuck.desc': 'The rubber duck’s ancestor. Noticeably less buoyant.',
  'find.sundial.name': 'Sundial',
  'find.sundial.desc': 'Buried in total darkness. Insists it’s night. Fair enough.',
  'find.bowlingBall.name': 'Bowling Ball',
  'find.bowlingBall.desc': 'Rolled into the longest gutter in history.',
  'find.cavePainting.name': 'Cave Painting',
  'find.cavePainting.desc': 'A stick figure with a shovel. Uncanny resemblance.',
  // --- Basalt ---
  'find.runnerUpTrophy.name': 'Runner-Up Trophy',
  'find.runnerUpTrophy.desc': 'Second Deepest Hole, 1974. Nobody remembers the winner either.',
  'find.libraryBook.name': 'Overdue Library Book',
  'find.libraryBook.desc': 'Due back 3,000 years ago. The fine is astronomical.',
  'find.ancientComplaint.name': 'Ancient Complaint',
  'find.ancientComplaint.desc': 'The oldest complaint ever written. It’s about the noise.',
  'find.giantTooth.name': 'Giant’s Tooth',
  'find.giantTooth.desc': 'Somewhere, a fairy owes someone an enormous coin.',
  // --- Crystal Caverns ---
  'find.tuningFork.name': 'Tuning Fork',
  'find.tuningFork.desc': 'Hums an A. The crystals hum back, slightly flat.',
  'find.penguinBowTie.name': 'Tiny Bow Tie',
  'find.penguinBowTie.desc': 'For a penguin who somehow felt underdressed.',
  'find.crystalBall.name': 'Crystal Ball',
  'find.crystalBall.desc': 'Shows you digging, but deeper. Bit of a spoiler.',
  'find.discoBall.name': 'Disco Ball',
  'find.discoBall.desc': 'Explains the Crystal Caverns, honestly.',
  // --- Magma ---
  'find.thermometer.name': 'Thermometer',
  'find.thermometer.desc': 'Reads ‘yes’.',
  'find.fireExtinguisher.name': 'Fire Extinguisher',
  'find.fireExtinguisher.desc': 'Empty. Tried its best.',
  'find.iceCube.name': 'Ice Cube',
  'find.iceCube.desc': 'Deep in the Magma. Not melting. Simply refuses.',
  'find.alarmClock.name': 'Enormous Alarm Clock',
  'find.alarmClock.desc': 'Set for ‘never’. Please don’t change that.',
  // --- The Void ---
  'find.gravityManual.name': 'Gravity Manual',
  'find.gravityManual.desc': 'Page one is missing. Explains a lot, actually.',
  'find.pocketBlackHole.name': 'Pocket Black Hole',
  'find.pocketBlackHole.desc': 'Please do not put it in your pocket.',
  'find.universeApplication.name': 'Application for a Universe',
  'find.universeApplication.desc': 'Status: pending. Please allow 14 billion years.',
  'find.headInspectorClipboard.name': 'Head Inspector’s Clipboard',
  'find.headInspectorClipboard.desc': 'Your hole, already graded. It just says ‘promising’.',

  // =========================================================================================
  // Fossil sets (SPEC §10.2): set name, one-liner, and the five pieces
  // =========================================================================================
  'fossil.moleasaurusRex.name': 'Mole-asaurus Rex',
  'fossil.moleasaurusRex.desc': 'Terror of the Stone Age. Mostly from underneath.',
  'fossil.moleasaurusRex.piece.skull': 'Skull, Mostly Nose',
  'fossil.moleasaurusRex.piece.jaw': 'Jaw With Tiny Teeth',
  'fossil.moleasaurusRex.piece.ribs': 'Barrel Ribs',
  'fossil.moleasaurusRex.piece.tail': 'Stubby Tail',
  'fossil.moleasaurusRex.piece.claw': 'Shovel Claw',
  'fossil.greatEarthEel.name': 'Great Earth Eel',
  'fossil.greatEarthEel.desc': 'Swam through solid rock. Nobody told it that was impossible.',
  'fossil.greatEarthEel.piece.skull': 'Grinning Skull',
  'fossil.greatEarthEel.piece.spine': 'Spine, Metres of It',
  'fossil.greatEarthEel.piece.fin': 'Optimistic Fin',
  'fossil.greatEarthEel.piece.ribs': 'Wiggly Ribs',
  'fossil.greatEarthEel.piece.tail': 'Tail, Still Going',
  'fossil.crystalPenguin.name': 'Crystal Penguin',
  'fossil.crystalPenguin.desc': 'Waddled into the caverns, admired the décor, never left.',
  'fossil.crystalPenguin.piece.beak': 'Glass Beak',
  'fossil.crystalPenguin.piece.skull': 'Smug Little Skull',
  'fossil.crystalPenguin.piece.flipper': 'Sparkly Flipper',
  'fossil.crystalPenguin.piece.ribs': 'Crystal Ribs',
  'fossil.crystalPenguin.piece.feet': 'Cold Feet',
  'fossil.lavaLizardKing.name': 'Lava Lizard King',
  'fossil.lavaLizardKing.desc': 'King of the Magma. Population: him.',
  'fossil.lavaLizardKing.piece.crown': 'Bone Crown (Self-Awarded)',
  'fossil.lavaLizardKing.piece.skull': 'Royal Skull',
  'fossil.lavaLizardKing.piece.spine': 'Smouldering Spine',
  'fossil.lavaLizardKing.piece.claw': 'Sceptre Claw',
  'fossil.lavaLizardKing.piece.tail': 'Ceremonial Tail',

  // =========================================================================================
  // Buried Rooms (SPEC §10.3): name + the scrawled note found inside
  // =========================================================================================
  'room.minersCamp.name': 'Miner’s Camp',
  'room.minersCamp.note': 'Gone for lunch. Back soon. 1962.',
  'room.dinoNest.name': 'Dino Nest',
  'room.dinoNest.note': 'Do not disturb. Hatching any millennium now.',
  'room.rowboat.name': 'Sunken Rowboat',
  'room.rowboat.note': 'How?',
  'room.crystalTemple.name': 'Crystal Temple',
  'room.crystalTemple.note': 'Low to high, please. The last lot played it backwards.',
  'room.snackCupboard.name': 'Gerald’s Snack Cupboard',
  'room.snackCupboard.note': 'G’s. Do not touch.',
  'room.alienPod.name': 'Abandoned Alien Pod',
  'room.alienPod.note': 'Wrong turn at the Moon. Walked home.',

  // Roadmap Phase 3 lanes (their own files).
  ...p3oContent,
  ...p3pContent,
  ...p3gContent,
  // Roadmap Phase 4 lanes.
  ...p4sContent,
  ...p4hContent,
  // Roadmap Phase 7: Dig Fever.
  ...p7fContent,
};

export const en: Record<string, string> = {
  // --- layers ---
  'layer.topsoil': 'Topsoil',
  'layer.clay': 'Clay',
  'layer.stone': 'Stone',
  'layer.basalt': 'Basalt',
  'layer.crystal': 'Crystal Caverns',
  'layer.magma': 'Magma',
  'layer.void': 'The Void',
  // --- rarities ---
  'rarity.common': 'Common',
  'rarity.uncommon': 'Uncommon',
  'rarity.rare': 'Rare',
  'rarity.epic': 'Epic',
  'rarity.legendary': 'Legendary',
  'rarity.mythic': 'Mythic',
  'rarity.secret': 'Secret',
  // --- tools ---
  'tool.shovel': 'Shovel',
  'tool.pickaxe': 'Pickaxe',
  'tool.ironDrill': 'Iron Drill',
  'tool.steelDrill': 'Steel Drill',
  'tool.diamondDrill': 'Diamond Drill',
  'tool.plasmaDrill': 'Plasma Drill',
  'tool.laser': 'Laser',
  'tool.voidLaser': 'Void Laser',
  // --- upgrades ---
  'upgrade.backpack': 'Backpack',
  'upgrade.liftSpeed': 'Lift Speed',
  'upgrade.lamp': 'Lamp',
  'upgrade.luck': 'Luck',
  'upgrade.supports': 'Supports',
  'upgrade.cooling': 'Cooling Suit',
  'upgrade.nightShift': 'Night Shift',
  'upgrade.petSlots': 'Pet Slots',
  'upgrade.backpack.desc': 'Carry more ore per trip.',
  'upgrade.liftSpeed.desc': 'Faster rides to the surface.',
  'upgrade.lamp.desc': 'See further into the dark.',
  'upgrade.luck.desc': 'Rarer ore turns up more often.',
  'upgrade.supports.desc': 'Fewer rumbles down below.',
  'upgrade.cooling.desc': 'Magma heat builds up slower.',
  'upgrade.nightShift.desc': 'Pets mine for longer while you are away.',
  'upgrade.petSlots.desc': 'Take more pets down with you.',
  // --- eggs ---
  'egg.dirt': 'Dirt Egg',
  'egg.stone': 'Stone Egg',
  'egg.crystal': 'Crystal Egg',
  'egg.void': 'Void Egg',
  'egg.fossil': 'Fossil Egg',
  // --- pets ---
  'pet.molePup': 'Mole Pup',
  'pet.drillBeetle': 'Drill Beetle',
  'pet.rockHound': 'Rock Hound',
  'pet.trufflePig': 'Truffle Pig',
  'pet.glowworm': 'Glowworm',
  'pet.lanternMoth': 'Lantern Moth',
  'pet.magnetNewt': 'Magnet Newt',
  'pet.ironHedgehog': 'Iron Hedgehog',
  'pet.armadillo': 'Armadillo',
  'pet.shellCrab': 'Shell Crab',
  'pet.packRat': 'Pack Rat',
  'pet.camelCricket': 'Camel Cricket',
  'pet.gemGolem': 'Gem Golem',
  'pet.cloverSnail': 'Clover Snail',
  'pet.frostSlug': 'Frost Slug',
  'pet.snowAxolotl': 'Snow Axolotl',
  'ability.digger': 'Digger',
  'ability.sniffer': 'Sniffer',
  'ability.glow': 'Glow',
  'ability.magnet': 'Magnet',
  'ability.guard': 'Guard',
  'ability.hauler': 'Hauler',
  'ability.lucky': 'Lucky',
  'ability.cooler': 'Cooler',
  'ability.digger.desc': 'Dives into a nearby block and breaks it every few seconds. Stokes Dig Fever too.',
  'ability.sniffer.desc': 'Sniffs out the nearest Rare or better ore or find.',
  'ability.glow.desc': 'Glows in the dark. Your lamp reaches further.',
  'ability.magnet.desc': 'Pulls nearby ore to you whenever you break a block.',
  'ability.guard.desc': 'Rolls into a ball and takes a cave-in for you. Once per 10 min.',
  'ability.hauler.desc': 'Carries a tiny sack. More backpack space.',
  'ability.lucky.desc': 'Sparkles on rare drops. Rarer ore turns up more often.',
  'ability.cooler.desc': 'Frosty breath. Magma heat builds up slower.',
  // --- crews ---
  'crew.molePatrol': 'Mole Patrol',
  'crew.drillSergeants': 'Drill Sergeants',
  'crew.rockBottom': 'Rock Bottom',
  'crew.pebblePushers': 'Pebble Pushers',
  'crew.gemGrubbers': 'Gem Grubbers',
  'crew.deepDivers': 'Deep Divers',
  'crew.graniteGang': 'Granite Gang',
  // Two-letter crew badges on the board (match src/rivals/crews.ts `badge`).
  'crew.molePatrol.badge': 'MP',
  'crew.drillSergeants.badge': 'DS',
  'crew.rockBottom.badge': 'RB',
  'crew.pebblePushers.badge': 'PP',
  'crew.gemGrubbers.badge': 'GG',
  'crew.deepDivers.badge': 'DD',
  'crew.graniteGang.badge': 'GR',
  'board.you': 'You',
  'board.youBadge': 'ME',
  // --- events ---
  'event.goldRush': 'Gold Rush',
  'event.crystalRain': 'Crystal Rain',
  'event.wormMigration': 'Wendy',
  'event.chip.next': '{name} arrives in {time}',
  'event.chip.live': '{name} · {time}',
  // --- ads (SPEC §16) ---
  'ads.noAd': 'No ad available right now, try again later',
  'ads.hiddenNotice': 'Video rewards are resting. Coin options below.',
  'ads.adblockNotice': 'Video rewards are off while an ad blocker is on. Coin options below.',
  'ads.unavailableNotice': 'Video rewards aren’t available this session. Coin options below.',
  'ads.noAdSession': 'Video rewards aren’t available this session.',
  'ads.noAdBlock': 'Video rewards are off while an ad blocker is on.',
  'ads.rideAdblockNotice': 'Skip ride is off while an ad blocker is on.',
  'ads.wait': 'One moment…',
  'ads.watch': 'Watch ad',

  // --- units / shared ---
  'unit.m': '{n}m',
  'ui.someone': 'Someone',
  'ui.close': 'Close',
  'ui.title': 'Deepest Hole',
  'ui.playfield': 'Deepest Hole playfield',
  'ui.signBottom': 'BOTTOM',
  'cine.skip': 'Skip ▶',

  // --- HUD (SPEC §15) ---
  'hud.surface': 'Surface',
  'hud.record': 'Best {depth}m',
  'hud.coins': 'Coins',
  'hud.boost': 'Ore ×2 {time}',
  'hud.worm': 'Worm Boost',
  'hud.guard': 'Guard ready',
  'hud.backpack': 'Backpack',
  'hud.backpack.count': '{count}/{cap}',
  'hud.backpack.full': 'FULL',
  // Roadmap Phase 2 overflow: the main backpack is full and ore past it is kept at half value.
  'hud.backpack.overflowOpen': 'FULL {count}/{cap} · more at half value',
  'hud.backpack.overflow': 'FULL {count}/{cap} · +{n} at half value',
  'hud.backpack.overflowFull': 'FULL {count}/{cap} · +{n} · no room left',
  'hud.heat': 'Heat',
  'hud.heat.slowed': 'Too hot! Digging slowed',
  'hud.combo': 'Combo',
  'hud.combo.mult': '×{mult}',
  'hud.lift': 'LIFT',
  'hud.lift.key': 'E',
  'hud.lift.rideUp': 'RIDE UP!',
  'hud.lift.aria': 'Call the lift',
  'hud.shop': 'Shop',
  'hud.sound.on': 'Sound on',
  'hud.sound.off': 'Sound off',
  'hud.sound.platform': 'Sound is muted by the site settings',
  'hud.music.on': 'Music on',
  'hud.music.off': 'Music off',
  'hud.rumble': 'RUMBLE! RIDE UP!',

  // --- World Depth Board (SPEC §8) ---
  'board.title': 'Depth Board',
  'board.rank': '#{rank}/{total}',
  'board.record': 'Best {depth}m',
  'board.rebirths': 'Rebirths {n}',
  'board.nemesis': 'Nemesis',
  'board.toggle': 'Show or hide the Depth Board',

  // --- Inspector bubble (SPEC §11) ---
  'insp.name': 'Hole Inspector',

  // --- Surface hub (SPEC §15) ---
  'hub.title': 'The Surface',
  'hub.backpack': 'Backpack',
  'hub.worth': 'Worth',
  'hub.sellAll': 'SELL ALL +{value}',
  'hub.sellEmpty': 'Backpack empty',
  'hub.overflow': 'Overflow · {n} at half value',
  'hub.rideDown': 'Ride down',
  'hub.digDown': 'Back to digging',
  'hub.tab.tools': 'Tools',
  'hub.tab.upgrades': 'Upgrades',
  'hub.tab.eggs': 'Eggs',
  'hub.tab.pets': 'Pets',
  'hub.tab.museum': 'Museum',
  'hub.tab.rebirth': 'Rebirth',
  // Screen-reader label of a tab that holds the Best buy (the small dot on it).
  'hub.tab.bestInside': '{tab}: best buy inside',
  'offer.oreBoost.title': 'Ore ×2 for 5 min',
  'offer.oreBoost.active': 'Ore ×2 active: {time}',
  'offer.oreBoost.cooldown': 'Back in {time}',

  // --- Tools / Upgrades ---
  'tools.yours': 'Your tool',
  'tools.nextTier': 'Next tool',
  'tools.nextLevel': 'Power it up',
  'tools.power': 'Dig power {cur} → {next}',
  'tools.powerNow': 'Dig power {cur}',
  'tools.level': '{name} +{level}',
  'tools.maxed': 'You own the best tool there is.',
  'tools.startHere': 'Start here!',
  'tools.ladder': 'Tool tiers',
  // Roadmap Phase 2 tool gate: the rung a reached gated layer needs, and a line under the hero card.
  'tools.forLayer': 'for {layer}',
  'tools.gateLine': '{layer} needs the {tool}. Until you have it, digging there is {mult}× slower.',
  'shop.buy': 'Buy',
  'shop.max': 'MAX',
  'shop.level': 'Lv {level}',
  'shop.locked': 'Locked',
  'shop.lockedAt': 'Unlocks at {depth}m',
  'shop.change': '{cur} → {next}',
  'shop.unit.backpack': '{v} slots',
  'shop.unit.liftSpeed': '{v} m/s',
  'shop.unit.lamp': '{v} blocks',
  'shop.unit.luck': '{v}%',
  'shop.unit.supports': '{v}%',
  'shop.unit.cooling': '{v}%',
  'shop.unit.nightShift': '{v}h',
  'shop.unit.petSlots': '{v} slots',
  // Phase 1: the one card that earns the most per coin, a card's first appearance, more to come.
  'shop.bestBuy': 'Best buy',
  'hub.sold': 'Sold for {v} coins.',
  'shop.new': 'New',
  'shop.moreSoon': 'More upgrades unlock as you play.',

  // --- Eggs / Pets (SPEC §7) ---
  'eggs.buy': 'Buy + hatch',
  'eggs.locked': 'Reach {depth}m',
  'eggs.holds': 'Holds: {list}',
  'eggs.owned': 'Eggs waiting',
  'eggs.hatch': 'Hatch',
  'eggs.none': 'No eggs waiting. Fossil Eggs glow amber in the rock.',
  'eggs.fossil.desc': 'Dug out of the rock. Never hatches a Common.',
  'eggs.shop': 'Egg pedestal',
  'pets.slots': 'Equipped {n}/{max}',
  'pets.empty': 'Empty',
  'pets.none': 'No pets yet. Hatch one in the Eggs tab.',
  'pets.equip': 'Equip',
  'pets.unequip': 'Unequip',
  'pets.yours': 'Your pets ({n})',

  // --- Museum (SPEC §10.4) ---
  'museum.collection': 'Collection {pct}%',
  'museum.finds': 'Finds Journal {n}/{total}',
  'museum.unfound': '???',
  'museum.undiscovered': 'Undiscovered find',
  'museum.pick': 'Pick a find to read its label.',
  'museum.lockedFind': 'Not found yet. Try around {depth}m.',
  'museum.fossils': 'Fossil Sets',
  'museum.fossilDone': 'Complete: +5% ore value',
  'museum.rooms': 'Buried Rooms',
  'museum.roomUnknown': 'Undiscovered, near {depth}m',
  'museum.certs': 'Hole Certificates',
  'museum.certLocked': 'Reach {depth}m',
  'museum.piece': 'Piece {n}',

  // --- Rebirth (SPEC §12) ---
  'rebirth.locked.title': 'Something is snoring below',
  'rebirth.locked.body': 'Dig to 1,000m and meet whoever it is. This tab opens after that.',
  'rebirth.title': 'Wake Gerald',
  'rebirth.body': 'Start a fresh field with a permanent ore bonus.',
  'rebirth.bonus': 'Ore value bonus: +{now}% now, +{next}% after',
  'rebirth.keep': 'You keep',
  'rebirth.keepList': 'Pets, eggs, finds, fossils, certificates and the Museum.',
  'rebirth.lose': 'You reset',
  'rebirth.loseList': 'Coins, tools, upgrades and depth.',
  'rebirth.wake': 'Wake Gerald',
  'rebirth.confirm': 'Press again to wake him',
  'rebirth.count': 'Rebirths so far: {n}',

  // --- Grade stamp (SPEC §11.2) ---
  'grade.label': 'Hole grade',
  'grade.by': 'Inspector’s verdict',

  // --- Lift ride overlay (SPEC §5) ---
  'ride.up': 'Riding up',
  'ride.down': 'Riding down',
  'ride.skip': 'Skip ride',
  'ride.enjoy': 'Enjoy the view',

  // --- Cave-in panel (SPEC §6) ---
  'cavein.title': 'CAVE-IN!',
  'cavein.body': 'Your backpack is buried under the rubble.',
  'cavein.value': 'It’s holding ore worth {value} coins.',
  'cavein.ad': 'Watch ad: keep backpack',
  'cavein.pay': 'Pay {cost}: keep backpack',
  'cavein.letgo': 'Let it go',
  'cavein.safe': 'You stay at your depth either way.',

  // --- Return card (SPEC §7) ---
  'return.mined': 'Your pets mined {coins} coins while you were away.',
  'return.passed': 'Meanwhile, {crews} dug past you.',
  'return.passedMore': 'Meanwhile, {crews} and {n} more crews dug past you.',
  // The same news when no pet earned anything (the pets sentence is hidden), QA R3-08.
  'return.passedAlone': 'While you were away, {crews} dug past you.',
  'return.passedMoreAlone': 'While you were away, {crews} and {n} more crews dug past you.',
  'return.collect': 'Collect',
  'return.ok': 'Back to it',
  'return.double': 'Watch ad: ×2',
  /** Joins the last two crew names in return.passed: "Mole Patrol, Rock Bottom and Deep Divers". */
  'return.and': '{first} and {last}',

  // --- Hatch overlay (SPEC §7) ---
  'hatch.title': 'Hatching…',
  'hatch.tapSkip': 'Click or tap to skip',
  'hatch.tapClose': 'Click or tap to continue',

  // --- Cards ---
  'card.find': 'Weird Find',
  'card.duplicate': 'Already in the Journal: +{coins}',
  'card.find.fallbackName': 'A Weird Find',
  'card.find.fallbackDesc': 'Nobody knows what this is. Not even the Inspector.',
  'card.room': 'Buried Room',
  'card.room.fallbackName': 'A Buried Room',
  'card.room.fallbackNote': 'The note is too smudged to read.',
  'card.cert': 'Hole Certificate · {depth}m',
  'card.cert.stamp': 'APPROVED',
  'card.cert.fallbackTitle': 'This hole is officially Quite Deep',
  'card.cert.body': 'Signed, stamped and filed. It’s in the Museum now.',
  'card.fossilSet': 'Fossil set complete!',
  'card.fossilSet.body': 'Assembled on your lawn. +5% ore value, for good.',
  'card.fossil.fallbackName': 'Mystery skeleton',

  // --- Toasts ---
  'toast.notEnoughCoins': 'Not enough coins yet.',
  'toast.epicOre': '{rarity} ore!',
  'toast.overtook': 'You passed {crew}! +{bonus} coins',
  'toast.overtookMany': 'You passed {n} crews! +{bonus} coins',
  'toast.overtaken': '{crew} passed you.',
  'toast.escaped': 'Out just in time!',
  'toast.guard': 'Your {pet} saved your backpack!',
  'toast.guardFallback': 'Guard pet',
  'toast.fossilEgg': 'Fossil Egg found! Hatch it at the surface.',
  'toast.fossil': 'Fossil piece: {set} ({n}/5)',
  'toast.fossilDup': 'Spare fossil piece: +{coins} coins',
  'toast.chest': 'Chest opened: +{coins} coins',
  'toast.oreBoost': 'Ore ×2 is on: {time} left!',
  'toast.oreBoostEnd': 'Ore ×2 has worn off.',
  'toast.rebirth': 'Field #{field}. Ore value +{pct}% for good.',
  'toast.gerald': 'You can wake Gerald now: Rebirth tab, at the surface.',
  'toast.bought': '{item}!',
  /** A tool level step: "Pickaxe +1!" (never the bare name of the tool you already own). */
  'toast.boughtLevel': '{item} +{level}!',
  'toast.hatched': '{pet} joined your crew!',

  // --- Banners ---
  'banner.layer': '{layer} · {depth}m',
  'banner.record': 'NEW DEPTH RECORD',
  'banner.recordSub': '{depth}m',
  // Subline of a layer banner when a new depth record lands with it (QA R3-16).
  'banner.layerRecordSub': 'New depth record!',
  'banner.event.goldRush': 'GOLD RUSH!',
  'banner.event.goldRush.sub': 'All ore ×2 for 90 seconds',
  'banner.event.crystalRain': 'CRYSTAL RAIN!',
  'banner.event.crystalRain.sub': 'Some ore turns to Crystal (×3)',
  'banner.event.wormMigration': 'HERE COMES WENDY',
  'banner.event.wormMigration.sub': 'A giant worm is tunnelling through',
  'banner.gerald': 'GERALD',
  'banner.gerald.sub': 'Fast asleep, and roughly the size of a hill.',
  'banner.field': 'FIELD #{n}',
  'banner.field.sub': 'Fresh lawn, same Inspector',

  // --- Reward animation (SPEC §16: visible reward) ---
  'reward.oreBoost': 'ORE ×2!',
  'reward.skipRide': 'RIDE SKIPPED!',
  'reward.keepBackpack': 'BACKPACK SAVED!',
  'reward.offlineDouble': 'COINS ×2!',

  // --- World pops (SPEC §14 juice) ---
  'pop.value': '+{v}',
  'pop.golden': 'GOLDEN',
  'pop.rainbow': 'RAINBOW',
  'pop.crystal': 'CRYSTAL',
  'pop.lucky': 'LUCKY!',
  'pop.goldRush': 'GOLD RUSH ×2',
  'pop.full': 'FULL!',
  'pop.chain': 'CHAIN ×{n}!',
  'pop.poof': 'POOF!',
  'pop.worm': 'WORM BOOST!',
  'pop.combo': '×{mult} COMBO',
  'pop.phased': 'NOT YET!',
  'pop.half': 'HALF',

  // --- FTUE hints (SPEC §13) and first-mechanic hints (SPEC §3) ---
  // Keys without .desktop/.touch are shown on every platform: never "Tap" or "Click" alone there.
  'hint.dig.desktop': 'Hold Click or Space to dig',
  'hint.dig.touch': 'Hold to dig',
  'hint.sideways.desktop': 'Gems in the walls: dig sideways (A/D)',
  'hint.sideways.touch': 'Gems in the walls: dig sideways (◀ ▶)',
  'hint.backpackFull': 'Backpack full: ride up!',
  // Roadmap Phase 2: the calm note once per trip after the overflow opens, the urgent one, the tool gate.
  'hint.overflowOpen': 'Backpack full. Extra ore is worth half. Ride up when you like.',
  'hint.overflowFull': 'Overflow full: new ore is lost. Ride up!',
  'hint.gate': '{layer} needs the {tool}. Digging here is {mult}× slower until you have it.',
  'hint.egg': 'You can afford an egg!',
  'hint.float.desktop': 'Hold ↑ or W to float up',
  'hint.float.touch': 'Hold ▲ to float up',
  'hint.mech.worm': 'Worms! Break a wriggly block for a dig-speed boost.',
  'hint.mech.pot': 'Buried pots burst into coins. No backpack space needed.',
  'hint.mech.fault': 'Fault line! Break one block and the whole line crumbles.',
  'hint.mech.gas': 'Gas pocket! Break it for a 3×3 blast. It only shoves you.',
  'hint.mech.crystal': 'Crystals! Break the same colour again within 4 seconds for a combo.',
  'hint.mech.heat': 'Magma is hot! Break blue frost rocks to cool down.',
  // Platform-neutral fallback; prefer the .desktop/.touch twins where the platform is known.
  'hint.mech.void': 'Low gravity! Hold ↑ or ▲ to float up.',
  'hint.mech.void.desktop': 'Low gravity! Hold ↑ or W to float up.',
  'hint.mech.void.touch': 'Low gravity! Hold ▲ to float up.',

  // --- Touch controls (aria labels) ---
  'touch.left': 'Move left',
  'touch.right': 'Move right',
  'touch.float': 'Float up',

  // Roadmap Phase 3 lanes (their own files).
  ...p3oUi,
  ...p3pUi,
  ...p3gUi,
  // Roadmap Phase 4 lanes.
  ...p4sUi,
  ...p4hUi,
  ...p5wUi, // [P5-W] Roadmap Phase 5 lane W (World Board, shared fields)
  ...p7fUi, // Roadmap Phase 7: Dig Fever
  ...p8Ui, // Roadmap Phase 8: quicker surface visits, Ride Catch

  ...enContent,
};
