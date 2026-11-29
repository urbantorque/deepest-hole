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
  'insp.lift.ride.1': 'Mind the cable. It’s older than me. Sturdier, mind you.',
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
  'insp.layer.magma.1': 'It’s hot. Blue rocks cool you down. I’d hug one, personally.',
  'insp.layer.magma.2': 'Magma. The floor is lava. So are the walls. Mind out.',

  'insp.layer.void.0': 'The Void. Things float down here. Including, briefly, my lunch.',
  'insp.layer.void.1': 'A thousand metres. I didn’t know holes were allowed down here.',
  'insp.layer.void.2': 'The Void. Very quiet. Too quiet. Apart from the snoring.',

  // --- signature mechanics, first appearance ---
  'insp.mech.worm.0': 'Worms give you a speed boost. Nobody knows why. Nobody asks.',
  'insp.mech.worm.1': 'Worm boost! Faster digging, and the worm’s fine. I checked.',
  'insp.mech.worm.2': 'Wriggly blocks are worms. Break one, go fast, thank the worm.',

  'insp.mech.pot.0': 'Buried pots. Full of coins. Someone didn’t trust banks.',
  'insp.mech.pot.1': 'Smash the pots. It’s fine. I’ve checked, they’re not antiques.',
  'insp.mech.pot.2': 'Pot coins don’t need backpack space. Very considerate, pots.',

  'insp.mech.fault.0': 'Ooh. That one went all the way along. Do it again.',
  'insp.mech.fault.1': 'The whole line went! I’ve drawn a little star on my clipboard.',
  'insp.mech.fault.2': 'Crack, crack, crack, crack. I could watch that all day.',

  'insp.mech.gas.0': 'Poof! Gas pockets do that. You’re fine. Eyebrows probably fine.',
  'insp.mech.gas.1': 'Green hissy blocks go bang. Harmless bang. Mostly harmless bang.',
  'insp.mech.gas.2': 'Gas pocket. One-second fuse. Count to one. Well done.',

  'insp.mech.crystal.0': 'Break same-coloured crystals in a row. They sing. I may hum along.',
  'insp.mech.crystal.1': 'Crystal combo! Get to five and I’ll have to sit down.',
  'insp.mech.crystal.2': 'Pretty, aren’t they? Pretty valuable, too, if you match the colours.',

  'insp.mech.heat.0': 'Your boots are melting a bit. Break something blue, quickly.',
  'insp.mech.heat.1': 'Feeling warm? Blue frost rocks. Break one. Thank me later.',
  'insp.mech.heat.2': 'It gets hot. Blue rocks fix that. So does going home.',

  'insp.mech.void.0': 'Low gravity. Hold up to float. Try not to look smug.',
  'insp.mech.void.1': 'You’re floating! Don’t look down. Well, do. That’s the job.',
  'insp.mech.void.2': 'Ore floats to you down here. Lazy, but I’ll allow it.',
  'insp.mech.void.3': 'Some blocks flicker. Wait for them. They’re just shy.',

  'insp.heat.full.0': 'Too hot! Your pickaxe is glowing. That’s not a good glow.',
  'insp.heat.full.1': 'You’re cooking, and not in the nice way. Find a frost geode.',
  'insp.heat.full.2': 'Overheated. Half speed and glowing slightly. Find something blue.',

  // --- rivals ({crew} = crew display name) ---
  'insp.overtaken.0': '{crew} just passed you. They look like they’re having fun.',
  'insp.overtaken.1': '{crew} went past. I’ve marked them down for showing off.',
  'insp.overtaken.2': 'That’s {crew} ahead now. Purely temporary, I’m sure.',
  'insp.overtaken.3': '{crew} overtook you. They waved. I didn’t wave back. Loyalty.',
  'insp.overtaken.4': '{crew} got deeper. Wonky sides, though. I looked.',
  'insp.overtaken.5': 'Oh, {crew} got past. Cheeky. Go and get them back.',

  'insp.overtook.0': 'You passed {crew}. Noting that on my clipboard. In pen.',
  'insp.overtook.1': 'Bye, {crew}. Do write.',
  'insp.overtook.2': 'You’re past {crew}. I’m not cheering. I’m cheering on the inside.',
  'insp.overtook.3': 'Behind you: {crew}. Try not to wave. Wave a little.',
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
  'insp.rareOre.4': 'Rare ore! Stay calm. I’m calm. Look how calm I am.',

  'insp.find.0': 'Ooh. That’s going in the Museum. Or the bin. Museum.',
  'insp.find.1': 'Weird. Good weird. Mostly.',
  'insp.find.2': 'No idea what that is. I’ve written ‘thing’.',
  'insp.find.3': 'That’s going on a plinth. Everything’s going on a plinth.',
  'insp.find.4': 'If you’ve got one already, I’ll swap it for coins. Less dusting.',
  'insp.find.5': 'Careful with that. It’s probably important. Or a sock.',

  'insp.fossil.0': 'A bone! I’d ask whose, but they’re not answering.',
  'insp.fossil.1': 'Fossil piece. Older than me. Older than my clipboard, even.',
  'insp.fossil.2': 'Another bit of skeleton. Collect the set. Bones love a set.',
  'insp.fossil.3': 'That’s a fossil. Somewhere, a skeleton feels a bit more complete.',
  'insp.fossil.4': 'Bones! Don’t worry. They’re ancient. Reassuringly, extremely ancient.',
  'insp.fossil.5': 'Put that with the others. Gently. It’s had a long day. Several million.',

  'insp.fossilSet.0': 'A whole skeleton! It’s going on the lawn. The neighbours will love it.',
  'insp.fossilSet.1': 'Complete! It’s up on the lawn now. Looking proud. Very extinct.',
  'insp.fossilSet.2': 'Every bone accounted for. I’ve never been so pleased about paperwork.',

  'insp.eggFound.0': 'An egg. In solid rock. I’m not asking how.',
  'insp.eggFound.1': 'A fossil egg! Hatch it up top. It’s been waiting ages.',
  'insp.eggFound.2': 'Egg found. Keep it warm. Well, warmer than rock.',

  'insp.hatch.0': 'It’s alive! Welcome to the team. You’re on probation.',
  'insp.hatch.1': 'A new pet. I’ve issued it a hard hat. A tiny one.',
  'insp.hatch.2': 'Congratulations, it’s a… something. I’ll check the form.',
  'insp.hatch.3': 'Another little digger. The more the merrier. The more the paperwork.',
  'insp.hatch.4': 'It’s looking at you like you’re family. You are now.',

  // --- rooms ---
  'insp.room.minersCamp.0': 'A camp! Gone for lunch since 1962. That’s a very long lunch.',
  'insp.room.minersCamp.1': 'Someone lived down here. Tidy, too. I’d give it a B.',
  'insp.room.minersCamp.2': 'Open the chest. They won’t mind. They’re still at lunch.',

  'insp.room.dinoNest.0': 'A nest! There’s an egg. Congratulations, I think you’re a parent.',
  'insp.room.dinoNest.1': 'A dinosaur nest. If it hatches, it’s yours. That’s the rule.',
  'insp.room.dinoNest.2': 'Mind the egg. It’s been waiting a very long time.',

  'insp.room.rowboat.0': 'A rowboat. Two hundred and fifty metres down. I’ve written ‘how?’.',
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
  'insp.event.crystalRain.2': 'Crystal Rain. Triple value on the sparkly ones. Mind your head.',

  'insp.event.wormMigration.0': 'That was Wendy. She’s harmless. Mostly.',
  'insp.event.wormMigration.1': 'Wendy says hello. Well, she wiggled. I’m counting that as hello.',
  'insp.event.wormMigration.2': 'Wendy’s been through. Check her tunnel. She leaves little gifts.',
  'insp.event.wormMigration.3': 'Ah, Wendy. Big, friendly, never wipes her feet.',

  // --- depth milestones ---
  'insp.record.0': 'New record! I’ve rubbed out the old one. Very satisfying.',
  'insp.record.1': 'Deepest you’ve ever been. I’m not saying I’m proud. I’m not not saying it.',
  'insp.record.2': 'Record depth. Mind how you go. It’s all new down here.',
  'insp.record.3': 'A new personal best. I’ve moved the little flag.',
  'insp.record.4': 'Further than ever. The hole’s impressed. I’m adjacent to impressed.',

  'insp.certificate.0': 'Hold still. Certificate. Stamped, signed, slightly smudged. Congratulations.',
  'insp.certificate.1': 'That’s certificate depth. I don’t say this lightly. Well done.',
  'insp.certificate.2': 'Official recognition! I’ve only got four of these. This one’s yours.',
  'insp.certificate.3': 'Certificate time. Frame it. Or don’t. I’ll know, though.',

  // --- Gerald: the build-up (500 m knocking, 900 m in time with you), the reveal ---
  'insp.gerald.knock.0': 'Hear that knocking? No you didn’t. Keep digging.',
  'insp.gerald.knock.1': 'That knocking is just the pipes. There are no pipes.',
  'insp.gerald.knock.2': 'Probably rocks settling. Rocks do that. Rhythmically.',
  'insp.gerald.knock.3': 'I’m sure the knocking is nothing. I’ve written ‘nothing’ in capitals.',
  'insp.gerald.knock.4': 'Knock knock. No. We’re not doing that one.',
  'insp.gerald.knock.5': 'That sound? Ignore it. I’m ignoring it very professionally.',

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
  'insp.rebirth.2': 'Fresh lawn, fresh crews, same Inspector. Sorry, I come with the field.',
  'insp.rebirth.3': 'Back at the top, and everything’s worth more. Even my opinion.',

  // --- downtime ---
  'insp.idle.0': 'Holes don’t dig themselves. Well. Your pets are having a go.',
  'insp.idle.1': 'Still there? Just checking. The hole’s getting lonely.',
  'insp.idle.2': 'Taking a break? Very wise. I’ll have one too. On the clock.',
  'insp.idle.3': 'I’ll just stand here, then. Inspecting. Professionally.',
  'insp.idle.4': 'The ground’s not going anywhere. That’s rather the point of ground.',
  'insp.idle.5': 'Is this a tactical pause? I’ll put down ‘tactical’.',
  'insp.idle.6': 'Hello? Hole Inspector to digger. Over.',

  // --- one-off lines, said the first time each Weird Find is dug up (insp.find.<key>) ---
  'insp.find.rubberDuck': 'A rubber duck. Filing it under ‘why’.',
  'insp.find.carKeys': 'Car keys. Don’t tell me where they were. I’ll only check mine.',
  'insp.find.halfSandwich': 'Don’t eat that. I’m not filling in that form.',
  'insp.find.singleSock': 'One sock. The case remains open.',
  'insp.find.oldPhone': 'If it rings, I’m not here.',
  'insp.find.gardenGnome': 'A gnome. Put him back up top. He’ll only try again.',
  'insp.find.messageBottle': '‘Dig deeper.’ I didn’t write that. I’d have used a form.',
  'insp.find.treasureMap': 'X marks ‘down’. I could have told you that for free.',
  'insp.find.timeCapsule': '1997. I’ve read the opinions. They haven’t aged well.',
  'insp.find.dinoToothbrush': 'Brushed twice a day. Still went extinct. Doesn’t seem fair.',
  'insp.find.tinyDoor': 'Don’t knock. Something might answer.',
  'insp.find.ladder': 'A ladder. I’m not saying anything. I’m writing it down, though.',
  'insp.find.snowGlobe': 'Don’t shake it. Tiny you is busy.',
  'insp.find.lavaLamp': 'Unplug that. We’re well over budget on lava as it is.',
  'insp.find.bottomSign': 'I’ve measured. The sign is wrong. Filing a complaint with the sign people.',
  'insp.find.tvRemote': 'Found the remote. Somewhere, a family stops arguing.',
  'insp.find.jigsawPiece': 'One jigsaw piece. Somewhere, a sky has a hole in it.',
  'insp.find.wellyBoot': 'One welly. Clay’s keeping the other as a deposit.',
  'insp.find.pocketCalculator': 'A calculator! I’ll use it for your grade. I’d been using fingers.',
  'insp.find.kite': 'A kite. Underground. That’s the exact opposite of flying it.',
  'insp.find.stoneDuck': 'Another duck. Older. Filing it under ‘why, historically’.',
  'insp.find.sundial': 'Take it up top. It’s been waiting ages to tell someone the time.',
  'insp.find.bowlingBall': 'Strike. Well, you struck it. That counts.',
  'insp.find.cavePainting': 'That’s you. I’d know that technique anywhere.',
  'insp.find.runnerUpTrophy': 'I came second once. Best Clipboard, 1981. I don’t talk about it.',
  'insp.find.libraryBook': 'Don’t return it. The fine’s bigger than your hole.',
  'insp.find.ancientComplaint': 'Same handwriting as my neighbour. Probably a coincidence.',
  'insp.find.giantTooth': 'Put that under your pillow and you’ll need a bigger pillow.',
  'insp.find.tuningFork': 'The crystals hum flat. I’d never say it to their faces.',
  'insp.find.penguinBowTie': 'A bow tie. This hole could do with more formality.',
  'insp.find.crystalBall': 'Don’t show me. I’d rather be surprised. Officially.',
  'insp.find.discoBall': 'No dancing. This is a place of work.',
  'insp.find.thermometer': 'It’s not wrong. Drink some water.',
  'insp.find.fireExtinguisher': 'Leave it. It’s done enough.',
  'insp.find.iceCube': 'An ice cube. In Magma. I’m not even writing that down.',
  'insp.find.alarmClock': 'Put that down. Gently. Very, very gently.',
  'insp.find.gravityManual': 'Page two says ‘see page one’. Typical.',
  'insp.find.pocketBlackHole': 'A black hole. Technically, I should inspect it. I won’t.',
  'insp.find.universeApplication': 'Pending. Same as my holiday request.',
  'insp.find.headInspectorClipboard': 'That’s my boss’s clipboard. ‘Promising’? He never says ‘promising’.',

  // =========================================================================================
  // Hole Grade verdicts (SPEC §11.2): the UI shows "Hole grade" + letter; this is the verdict.
  // =========================================================================================
  'grade.D.0': 'Technically a hole. I’ll allow it. Technically.',
  'grade.D.1': 'Short and sweet. Mostly short.',
  'grade.D.2': 'I’ve seen deeper puddles. Very nice puddles, mind.',
  'grade.D.3': 'A warm-up. I’m assuming that was a warm-up.',
  'grade.C.0': 'Adequate. I’ve written ‘adequate’. Neatly.',
  'grade.C.1': 'Respectable. My eyebrows stayed exactly where they were.',
  'grade.C.2': 'Solid effort. Room for improvement. Mostly downwards.',
  'grade.C.3': 'Perfectly average. The hole’s very happy with average.',
  'grade.B.0': 'Straight sides. Lacks ambition.',
  'grade.B.1': 'Good trip. I’d put it on the fridge.',
  'grade.B.2': 'Tidy work. Bit of a wobble near the top.',
  'grade.B.3': 'Nice haul. A bit deeper and we’ll talk.',
  'grade.A.0': 'Very good. I nearly smiled. It was close.',
  'grade.A.1': 'Excellent trip. I’m allowing myself one ‘ooh’.',
  'grade.A.2': 'Lovely depth, lovely haul. Gold star. In pencil, for now.',
  'grade.A.3': 'Superb. My moustache twitched. That hasn’t happened since 1998.',
  'grade.S.0': 'Outstanding. I’ve had to sit down on a bucket.',
  'grade.S.1': 'Perfect. I’m having this one framed. Don’t tell the others.',
  'grade.S.2': 'Exceptional. I’ve run out of stamps. I’m using my thumb.',
  'grade.S.3': 'Magnificent. I’m not crying. It’s dust. Lots of dust.',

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
  'upgrade.luck.desc': 'Chance to bump ore up a rarity.',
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
  'ability.digger.desc': 'Dives into a nearby block and breaks it every few seconds.',
  'ability.sniffer.desc': 'Sniffs out the nearest Rare+ ore or find and points at it.',
  'ability.glow.desc': 'Glows in the dark. Your lamp reaches further.',
  'ability.magnet.desc': 'Pulls nearby ore to you whenever you break a block.',
  'ability.guard.desc': 'Rolls into a ball and takes a cave-in for you. Once per 10 min.',
  'ability.hauler.desc': 'Carries a tiny sack. More backpack space.',
  'ability.lucky.desc': 'Sparkles on rare drops. Better luck.',
  'ability.cooler.desc': 'Frosty breath. Magma heat builds up slower.',
  // --- crews ---
  'crew.molePatrol': 'Mole Patrol',
  'crew.drillSergeants': 'Drill Sergeants',
  'crew.rockBottom': 'Rock Bottom',
  'crew.pebblePushers': 'Pebble Pushers',
  'crew.gemGrubbers': 'Gem Grubbers',
  'crew.deepDivers': 'Deep Divers',
  'crew.graniteGang': 'Granite Gang',
  'board.you': 'You',
  // --- events ---
  'event.goldRush': 'Gold Rush',
  'event.crystalRain': 'Crystal Rain',
  'event.wormMigration': 'Wendy',
  'event.chip.next': '{name} arrives in {time}',
  'event.chip.live': '{name} · {time}',
  // --- ads (SPEC §16) ---
  'ads.noAd': 'No ad available right now, try again later',
  'ads.hiddenNotice': 'Video rewards are resting. Coin options below.',
  'ads.wait': 'One moment…',
  'ads.watch': 'Watch ad',

  // --- units / shared ---
  'unit.m': '{n}m',
  'ui.someone': 'Someone',
  'ui.close': 'Close',
  'cine.skip': 'Skip ▶',

  // --- HUD (SPEC §15) ---
  'hud.surface': 'Surface',
  'hud.record': 'Best {depth}m',
  'hud.coins': 'Coins',
  'hud.boost': '2x Ore {time}',
  'hud.worm': 'Worm Boost',
  'hud.guard': 'Guard ready',
  'hud.backpack': 'Backpack',
  'hud.backpack.count': '{count}/{cap}',
  'hud.backpack.full': 'FULL',
  'hud.heat': 'Heat',
  'hud.heat.slowed': 'Too hot! Digging slowed',
  'hud.combo': 'Combo',
  'hud.combo.mult': 'x{mult}',
  'hud.lift': 'LIFT',
  'hud.lift.key': 'E',
  'hud.lift.rideUp': 'RIDE UP!',
  'hud.lift.aria': 'Call the lift',
  'hud.shop': 'Shop',
  'hud.sound.on': 'Sound on',
  'hud.sound.off': 'Sound off',
  'hud.sound.platform': 'Sound is muted by the site settings',
  'hud.rumble': 'RUMBLE! RIDE UP!',

  // --- World Depth Board (SPEC §8) ---
  'board.title': 'Depth Board',
  'board.rank': '#{rank}/{total}',
  'board.record': 'Record {depth}m',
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
  'hub.rideDown': 'Ride down',
  'hub.digDown': 'Back to digging',
  'hub.tab.tools': 'Tools',
  'hub.tab.upgrades': 'Upgrades',
  'hub.tab.eggs': 'Eggs',
  'hub.tab.pets': 'Pets',
  'hub.tab.museum': 'Museum',
  'hub.tab.rebirth': 'Rebirth',
  'offer.oreBoost.title': '2x Ore for 5 min',
  'offer.oreBoost.active': '2x Ore active: {time}',
  'offer.oreBoost.cooldown': 'Back in {time}',

  // --- Tools / Upgrades ---
  'tools.yours': 'Your tool',
  'tools.nextTier': 'Next tool',
  'tools.nextLevel': 'Tune it up',
  'tools.power': 'Dig power {cur} → {next}',
  'tools.powerNow': 'Dig power {cur}',
  'tools.level': '{name} +{level}',
  'tools.maxed': 'You own the best tool in the ground.',
  'tools.startHere': 'Start here!',
  'tools.ladder': 'Tool tiers',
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

  // --- Eggs / Pets (SPEC §7) ---
  'eggs.buy': 'Buy + hatch',
  'eggs.locked': 'Reach {depth}m',
  'eggs.holds': 'Holds: {list}',
  'eggs.owned': 'Eggs waiting',
  'eggs.hatch': 'Hatch',
  'eggs.none': 'No eggs waiting. Fossil Eggs glow amber in the rock.',
  'eggs.fossil.desc': 'Dug out of the rock. Better odds: no Commons.',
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
  'museum.fossils': 'Fossil sets',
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
  'rebirth.confirm': 'Tap again to wake him',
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
  'cavein.value': '{value} of ore at stake',
  'cavein.ad': 'Watch ad: keep backpack',
  'cavein.pay': 'Pay {cost}: keep backpack',
  'cavein.letgo': 'Let it go',
  'cavein.safe': 'You stay at your depth either way.',

  // --- Return card (SPEC §7) ---
  'return.mined': 'Your pets mined {coins} coins while you were away.',
  'return.passed': '{crews} passed you while you were away.',
  'return.collect': 'Collect',
  'return.ok': 'Nice',
  'return.double': 'Watch ad: x2',

  // --- Hatch overlay (SPEC §7) ---
  'hatch.title': 'Hatching…',
  'hatch.tapSkip': 'Tap to skip',
  'hatch.tapClose': 'Tap to continue',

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
  'toast.overtook': 'You passed {crew}! +{bonus}',
  'toast.overtaken': '{crew} passed you.',
  'toast.escaped': 'Phew. Out just in time.',
  'toast.guard': 'Your {pet} took the hit. Backpack safe!',
  'toast.guardFallback': 'Guard pet',
  'toast.fossilEgg': 'Fossil Egg found! Hatch it at the surface.',
  'toast.fossil': 'Fossil piece: {set} ({n}/5)',
  'toast.fossilDup': 'Spare fossil piece: +{coins}',
  'toast.chest': 'Chest opened: +{coins}',
  'toast.oreBoost': '2x Ore for {time}!',
  'toast.oreBoostEnd': '2x Ore has worn off.',
  'toast.rebirth': 'Field #{field}. Ore value +{pct}% for good.',
  'toast.gerald': 'Rebirth is unlocked at the surface.',
  'toast.bought': '{item}!',
  'toast.hatched': '{pet} joined your crew!',

  // --- Banners ---
  'banner.layer': '{layer} · {depth}m',
  'banner.record': 'NEW DEPTH RECORD',
  'banner.recordSub': '{depth}m',
  'banner.event.goldRush': 'GOLD RUSH!',
  'banner.event.goldRush.sub': 'All ore x2 for 90 seconds',
  'banner.event.crystalRain': 'CRYSTAL RAIN!',
  'banner.event.crystalRain.sub': 'Some ore turns to Crystal (x3)',
  'banner.event.wormMigration': 'HERE COMES WENDY',
  'banner.event.wormMigration.sub': 'A giant worm is tunnelling through',
  'banner.gerald': 'GERALD',
  'banner.gerald.sub': 'He is asleep. Keep it that way. Or don’t.',
  'banner.field': 'FIELD #{n}',
  'banner.field.sub': 'Fresh lawn, same Inspector',

  // --- Reward animation (SPEC §16: visible reward) ---
  'reward.oreBoost': '2x ORE!',
  'reward.skipRide': 'RIDE SKIPPED!',
  'reward.keepBackpack': 'BACKPACK SAVED!',
  'reward.offlineDouble': 'COINS x2!',

  // --- World pops (SPEC §14 juice) ---
  'pop.value': '+{v}',
  'pop.golden': 'GOLDEN',
  'pop.rainbow': 'RAINBOW',
  'pop.crystal': 'CRYSTAL',
  'pop.lucky': 'LUCKY!',
  'pop.goldRush': 'GOLD RUSH x2',
  'pop.full': 'FULL!',
  'pop.chain': 'CHAIN x{n}!',
  'pop.poof': 'POOF!',
  'pop.worm': 'WORM BOOST!',
  'pop.combo': 'x{mult} COMBO',
  'pop.phased': 'PHASED',

  // --- FTUE hints (SPEC §13) and first-mechanic hints (SPEC §3) ---
  'hint.dig.desktop': 'Hold Click or Space',
  'hint.dig.touch': 'Hold to dig',
  'hint.sideways.desktop': 'Gems in the walls: dig sideways (A/D)',
  'hint.sideways.touch': 'Gems in the walls: dig sideways (◀ ▶)',
  'hint.backpackFull': 'Backpack full: ride up!',
  'hint.egg': 'You can afford an egg!',
  'hint.float.desktop': 'Hold ↑ to float',
  'hint.float.touch': 'Hold ▲ to float',
  'hint.mech.worm': 'Worms! Break one for a dig-speed boost.',
  'hint.mech.pot': 'Buried pots burst into coins. No backpack space needed.',
  'hint.mech.fault': 'Fault line! Break one block and the whole line crumbles.',
  'hint.mech.gas': 'Gas pocket! Break it and it blasts a 3x3 hole.',
  'hint.mech.crystal': 'Break same-colour crystals in a row to build a combo.',
  'hint.mech.heat': 'Magma is hot. Break blue frost geodes to cool down.',
  'hint.mech.void': 'Low gravity. Hold up to float.',

  // --- Touch controls (aria labels) ---
  'touch.left': 'Move left',
  'touch.right': 'Move right',
  'touch.float': 'Float up',

  ...enContent,
};
