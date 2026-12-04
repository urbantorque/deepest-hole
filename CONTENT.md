# Deepest Hole: written content

Every Inspector line, Weird Find, fossil set, room note, certificate and Hole Grade verdict, in one place (SPEC §21).

- **Source of truth:** `src/ui/i18n/en.ts`, `enContent` section (strings) and `src/content/{inspector,finds,fossils,rooms}.ts` (tables).
- **This file is generated:** `node tools/run-ts.mjs src/content/writeDoc.ts`. `tests/f-writing-content.test.ts` fails if it drifts from the code, so edit the strings, regenerate, and review here.
- **Voice (SPEC §11.3):** dry, deadpan, slightly weary, secretly proud of you. Every line must earn a smile. Bland copy is a bug.
- **Rules:** Inspector lines and grade verdicts at most 14 words; find descriptions at most 12. PEGI 12, no brands, no real people, no mean jokes, never a word about ads. Curly quotes, no em dashes. The only placeholder is `{crew}` (overtakes).
- **Variant 0** of each trigger is the canonical line, said the first time the trigger fires (all SPEC seed lines are variant 0). After that the Inspector picks unused variants: no line repeats within a session.

**Counts:** 300 Inspector lines (260 across 71 triggers, plus 40 one-off find lines), 40 Weird Finds, 4 fossil sets of 5 pieces, 6 Buried Rooms, 4 certificates, 50 grade verdicts.

## Contents

1. [The Hole Inspector](#1-the-hole-inspector)
2. [One-off Weird Find lines](#2-one-off-weird-find-lines)
3. [Hole Grade verdicts](#3-hole-grade-verdicts)
4. [Hole Certificates](#4-hole-certificates)
5. [Weird Finds](#5-weird-finds)
6. [Fossil sets](#6-fossil-sets)
7. [Buried Rooms](#7-buried-rooms)
8. [Gerald’s keepsakes](#8-geralds-keepsakes)

## 1. The Hole Inspector

Keys: `insp.<trigger>.<n>`. Milestone triggers may jump the 20 s queue.

### `firstDig` (milestone)

When: first `block:broken` with cause dig (variant 3 suits a fresh field after rebirth).

| # | Line |
|---|---|
| 0 | Ah. A hole. I’ll need to see some depth before I get excited. |
| 1 | There it is. Hole number one. I’ll open a file. |
| 2 | Right then. Down is that way. That’s the whole job, really. |
| 3 | New field, new hole. I’ve cleared my whole afternoon for this. |

### `depth10` (milestone)

When: first time `depth:changed` reaches 10 m (queued, it waits until 30 m or the first ride up: QA R3-06).

| # | Line |
|---|---|
| 0 | Ten metres. My nan’s garden has deeper bits. |
| 1 | Ten metres. Small, but I’ve written it down. In pencil. |
| 2 | Ten metres! Steady on. No, don’t steady on. Keep going. |

### `firstSell` (milestone)

When: first `sell` with amount > 0 (hub strip).

| # | Line |
|---|---|
| 0 | Money for dirt. Don’t tell anyone how easy this is. |
| 1 | You sold rocks. For money. I’m reviewing my career choices. |
| 2 | Coins! Spend them on something pointy. A pickaxe, ideally. |

### `firstPurchase`

When: first `purchase` of any kind (hub strip).

| # | Line |
|---|---|
| 0 | Look at you, all equipped. I’ve changed your file to ‘professional’. |
| 1 | New gear! The rocks have been informed. They’re nervous. |
| 2 | Money well spent. I’d know. I read receipts for fun. |

### `backpackFull`

When: `backpack:full` (never once the lift is on its way).

| # | Line |
|---|---|
| 0 | Backpack’s full. Anything you dig now, the hole keeps. |
| 1 | That bag’s full. Any more and it’ll need its own lift. |
| 2 | Bag’s bulging. Lift’s that way. The big glowing button. |
| 3 | Full backpack. Very heavy. Very valuable. Very time to go up. |

### `lift.ride`

When: `lift:rideStart` dir up, ride longer than ~6 s (walkie-talkie chatter, SPEC §5; lines never touch on skipping the ride).

| # | Line |
|---|---|
| 0 | Going up. Mind the doors. There aren’t any doors. |
| 1 | That cable’s older than me. Sturdier, though. |
| 2 | Up you come. I’ll have the stamp ready. |
| 3 | Wave at the other crews. Politely. Not too much. |
| 4 | This lift was inspected last Tuesday. By me. It’s fine. Probably. |
| 5 | Lovely haul. Don’t spend it all at once. Spend most of it. |

### `welcomeBack` (milestone; needs a pet: #0)

When: `offline:earnings` with coins > 0 (only pets earn offline; variant 0 mentions them).

| # | Line |
|---|---|
| 0 | Welcome back. Your pets kept busy. I kept inspecting. |
| 1 | There you are. I’ve kept your hole exactly as you left it. |
| 2 | Oh, you’re back. The hole missed you. I missed you a normal amount. |

### `layer.clay` (milestone)

When: `layer:entered` Clay.

| # | Line |
|---|---|
| 0 | Clay. Wonderful. Mind your boots. |
| 1 | Twenty-five metres. Clay. Basically mud with ambitions. |
| 2 | Clay. You’ll be finding this in your socks for weeks. |

### `layer.stone` (milestone)

When: `layer:entered` Stone.

| # | Line |
|---|---|
| 0 | Stone. Now it’s a proper hole. |
| 1 | Seventy-five metres. Stone. I’ve upgraded you to ‘serious’. |
| 2 | Stone. Hard, grey, and secretly full of shortcuts. Look for glowing cracks. |

### `layer.basalt` (milestone)

When: `layer:entered` Basalt.

| # | Line |
|---|---|
| 0 | Basalt. Dark, hard and a bit hissy. Don’t sniff the green bits. |
| 1 | Basalt. My clipboard says ‘deep’. My knees say ‘very deep’. |
| 2 | A hundred and seventy-five metres. I’ll need a longer tape measure. |

### `layer.crystal` (milestone)

When: `layer:entered` Crystal Caverns.

| # | Line |
|---|---|
| 0 | Crystal Caverns. Oh, it’s lovely. Don’t tell anyone I said ‘lovely’. |
| 1 | The rocks are singing now. Normal. Completely normal. Carry on. |
| 2 | Three hundred and seventy-five metres. Bring sunglasses next time. |

### `layer.magma` (milestone)

When: `layer:entered` Magma.

| # | Line |
|---|---|
| 0 | Magma. I can feel it through the walkie-talkie. |
| 1 | It’s hot. Blue frost rocks cool you down. I’d hug one, personally. |
| 2 | Magma. The floor is lava. So are the walls. Mind out. |

### `layer.void` (milestone)

When: `layer:entered` Void (row 1000 is also the Gerald cavern; lines work alongside the reveal).

| # | Line |
|---|---|
| 0 | The Void. Things float down here. Don’t drift off. |
| 1 | A thousand metres. I didn’t know holes were allowed down here. |
| 2 | The Void. Very quiet. Too quiet. Apart from the snoring. |

### `mech.worm`

When: first `worm:boost` (the payoff; the UI hint covers first sight).

| # | Line |
|---|---|
| 0 | Worm boost! Nobody knows how it works. Nobody’s asked the worm. |
| 1 | Worm boost! Faster digging, and the worm’s fine. I checked. |
| 2 | Zoom. That worm’s done more for your career than I have. |

### `mech.pot`

When: first `pot:burst`.

| # | Line |
|---|---|
| 0 | Buried pots. Full of coins. Someone didn’t trust banks. |
| 1 | Smash the pots. It’s fine. I’ve checked, they’re not antiques. |
| 2 | Pot coins don’t need backpack space. Very considerate, pots. |

### `mech.fault`

When: first `fault:chain` with more than one cell (the seed line reacts to a finished chain).

| # | Line |
|---|---|
| 0 | Ooh. That one went all the way along. Do it again. |
| 1 | The whole line went! I’ve drawn a little star on my clipboard. |
| 2 | Crack, crack, crack, crack. I could watch that all day. |

### `mech.gas`

When: first `gas:blast` (lines react to the poof).

| # | Line |
|---|---|
| 0 | Poof! Gas pockets do that. You’re fine. Eyebrows probably fine. |
| 1 | Green hissy blocks go bang. A polite bang. It just shoves you aside. |
| 2 | Gas pocket. One-second fuse. Count to one. Well done. |

### `mech.crystal`

When: first `combo` with mult >= 2 (the payoff: lines react, the UI hint teaches the rule).

| # | Line |
|---|---|
| 0 | That’s a combo. Hear them sing? I may hum along. Quietly. |
| 1 | Crystal combo! Get to five and I’ll need a lie down. |
| 2 | Pretty, aren’t they? Pretty valuable, too, if you match the colours. |

### `mech.heat`

When: first `heat:full` (lines point at the blue frost rocks: always that name, as in hint.mech.heat).

| # | Line |
|---|---|
| 0 | Your boots are melting a bit. Break a blue frost rock, quickly. |
| 1 | Feeling warm? Blue frost rocks. Break one. Thank me later. |
| 2 | It gets hot. Blue frost rocks fix that. So does going home. |

### `mech.void`

When: first `void:float` or `mechanic:first` void (no control words: the platform hint teaches ↑/W/▲; variant 3 is about phasing blocks).

| # | Line |
|---|---|
| 0 | Low gravity. You’re basically a balloon now. Try not to look smug. |
| 1 | You’re floating! Don’t look down. Well, do. That’s the job. |
| 2 | Ore floats to you down here. Lazy, but I’ll allow it. |
| 3 | Some blocks flicker. Wait for them. They’re just shy. |

### `heat.full`

When: a later `heat:full` in the session (mech.heat takes the first one).

| # | Line |
|---|---|
| 0 | Too hot! Your tool’s glowing. That’s not a good glow. |
| 1 | You’re cooking, and not in the nice way. Find a blue frost rock. |
| 2 | Overheated again. Half speed. Find a blue frost rock before my clipboard melts. |

### `overtaken` (params: `{crew}`)

When: `rival:overtake` byPlayer false.

| # | Line |
|---|---|
| 0 | {crew} just passed you. They look like they’re having fun. |
| 1 | {crew} went past. I’ve marked them down for showing off. |
| 2 | That’s {crew} ahead now. Purely temporary, I’m sure. |
| 3 | {crew} overtook you. They waved. I didn’t wave back. Loyalty. |
| 4 | {crew} got deeper. Wonky sides, though. I looked. |
| 5 | Oh, {crew} got past. Cheeky. Go and get them back. |

### `overtook` (params: `{crew}`)

When: `rival:overtake` byPlayer true.

| # | Line |
|---|---|
| 0 | You passed {crew}. Noting that on my clipboard. In pen. |
| 1 | Bye, {crew}. Do write. |
| 2 | You’re past {crew}. My pen did a little celebratory wiggle. |
| 3 | Left {crew} behind. No victory dance. Well, a very small one. |
| 4 | Overtook {crew}. I’ve underlined it. Twice. |
| 5 | That’s {crew} sorted. Not that I’m taking sides. Who’s next? |

### `rumbleEscape` (milestone)

When: `rumble:escaped`.

| # | Line |
|---|---|
| 0 | Close one. I’d already started the paperwork. |
| 1 | Made it! The ceiling’s sulking, but you made it. |
| 2 | Phew. A cave-in that didn’t happen. My favourite kind. |
| 3 | Nicely done. The hole’s a bit grumpy. Give it a minute. |
| 4 | Lift came, you went, rocks fell. Perfect order. |

### `caveIn` (milestone)

When: `cavein` guard false (the lines also fit a Guard save).

| # | Line |
|---|---|
| 0 | That’s a cave-in. That’s a form. That’s my afternoon. |
| 1 | Well, that’s come down. You alright? Good. The form asks. |
| 2 | Cave-in. You’re fine. The ceiling, less so. |
| 3 | Down it came. Dust yourself off. I’ll fetch the clipboard. |

### `caveIn.guard` (milestone)

When: `cavein` guard true (a Guard pet absorbed it).

| # | Line |
|---|---|
| 0 | Your pet took that cave-in on the chin. Promotion incoming. |
| 1 | Your little guard curled up and took it. I’m recommending a medal. |
| 2 | Cave-in cancelled. Your pet handled it. I didn’t even find my pen. |

### `rareOre`

When: `ore:collected` rarity >= Legendary (never name a rarity: the toast does).

| # | Line |
|---|---|
| 0 | That’s a good one. A very good one. I’m not jealous. |
| 1 | Shiny. Very shiny. I’ve had to sharpen my pencil. |
| 2 | Ooh. Don’t drop that. Don’t even look at it funny. |
| 3 | That’s worth more than my car. Not that I have a car. |
| 4 | A big one! Stay calm. I’m calm. Look how calm I am. |

### `find`

When: duplicates only: `find:found` with duplicate true (every find has its own one-off); the card says +coins.

| # | Line |
|---|---|
| 0 | Another one? The first one’s doing very well on its plinth. |
| 1 | Déjà vu. Didn’t we dig this up in the last field? |
| 2 | Another one of those. I still don’t know what it is. |
| 3 | No room on the plinth for two. They’d only argue. |
| 4 | A spare. I’ve swapped it for coins. Less dusting. |
| 5 | Two of them. One’s a fake. I can’t tell which. Coins it is. |

### `fossil`

When: `fossil:found` new piece that does not complete the set.

| # | Line |
|---|---|
| 0 | A bone! I’d ask whose, but they’re not answering. |
| 1 | Fossil piece. Older than me. Older than my clipboard, even. |
| 2 | Another bit of skeleton. Collect the set. Bones love a set. |
| 3 | That’s a fossil. Old bone, brand new paperwork. |
| 4 | Bones! Don’t worry. They’re ancient. Reassuringly, extremely ancient. |
| 5 | Put that with the others. Gently. It’s had a long day. Several million. |

### `fossilSet` (milestone)

When: `fossil:setComplete`.

| # | Line |
|---|---|
| 0 | A whole skeleton! It’s going on the lawn. The neighbours will love it. |
| 1 | Complete! It’s up on the lawn now. Looking proud. Very extinct. |
| 2 | Every bone accounted for. I’ve never been so pleased about paperwork. |

### `eggFound`

When: `egg:found` outside a Buried Room (a Fossil Egg dug out of the rock; the Dino Nest card speaks for its own egg: QA R3-10).

| # | Line |
|---|---|
| 0 | An egg. Down here. I’m not asking how. |
| 1 | A fossil egg! Pop it in your pocket. Gently. It’s an antique. |
| 2 | Egg found. Keep it warm. Not Magma warm, though. |

### `hatch`

When: `pet:hatched`.

| # | Line |
|---|---|
| 0 | It’s alive! Welcome to the team. You’re on probation. |
| 1 | A new pet. I’ve issued it a hard hat. A tiny one. |
| 2 | Congratulations, it’s a… something. I’ll check the form. |
| 3 | Another recruit. The more the merrier. The more forms, too. |
| 4 | It’s looking at you like you’re family. You are now. |

### `room.minersCamp` (milestone)

When: `room:discovered` minersCamp (never explain the note`s joke: it is on screen).

| # | Line |
|---|---|
| 0 | A camp! Their lunch break’s gone on a bit. I’ll have a word. |
| 1 | Someone lived down here. Tidy, too. I’d give it a B. |
| 2 | Open the chest. They won’t mind. They’re still at lunch. |

### `room.dinoNest` (milestone)

When: `room:discovered` dinoNest (lines point at the egg; they read right before or after it is picked up).

| # | Line |
|---|---|
| 0 | A nest! There’s an egg. Take it home. I think you’re a parent now. |
| 1 | A dinosaur nest. If it hatches, it’s yours. That’s the rule. |
| 2 | Careful with the egg. Its mum was the size of a bus. Allegedly. |

### `room.rowboat` (milestone)

When: `room:discovered` rowboat (never say the note`s punchline, ‘How?’).

| # | Line |
|---|---|
| 0 | A rowboat. I’ve looked for the sea. There isn’t one. Anywhere. |
| 1 | A boat. Down here. Someone took a very wrong turn. |
| 2 | Sunken rowboat. Sunk in what, I’d like to know. |

### `room.crystalTemple` (milestone)

When: `room:discovered` crystalTemple (P2).

| # | Line |
|---|---|
| 0 | A temple! Play the crystals low to high. No pressure. Some pressure. |
| 1 | I’ve taken my hard hat off. Against regulations, but it’s a temple. |
| 2 | Shh. It’s a temple. Dig respectfully. |

### `room.snackCupboard` (milestone)

When: `room:discovered` snackCupboard (P2).

| # | Line |
|---|---|
| 0 | A cupboard marked ‘G’. I don’t want to know. Take the coins. |
| 1 | Crumbs the size of boulders. Whoever ‘G’ is, they’re big. |
| 2 | Take the coins. Leave the crumbs exactly where they were. |

### `room.alienPod` (milestone)

When: `room:discovered` alienPod (P2).

| # | Line |
|---|---|
| 0 | An alien pod. I don’t have a form for this. I’ll make one. |
| 1 | Abandoned spaceship. Parked badly. I’m issuing a ticket. |
| 2 | Nobody home. Just a note and some loot. Considerate aliens. |

### `event.goldRush`

When: `event:start` goldRush.

| # | Line |
|---|---|
| 0 | Gold Rush! Everything’s shiny for ninety seconds. Act natural. |
| 1 | It’s a Gold Rush! Quick, look busy. Busier. That’s it. |
| 2 | Gold Rush. Double value on everything. Even the boring bits. |

### `event.crystalRain`

When: `event:start` crystalRain.

| # | Line |
|---|---|
| 0 | It’s raining crystals. Underground. I’ve stopped asking questions. |
| 1 | Crystal Rain! Your ore might come out sparkly. Sparkly is good. |
| 2 | Crystal Rain. Triple value on the sparkly ones. Hard hats on. |

### `event.wormMigration`

When: `wendy:end` (past tense: she has just tunnelled past).

| # | Line |
|---|---|
| 0 | That was Wendy. She’s harmless. Mostly. |
| 1 | Wendy says hello. Well, she wiggled. I’m counting that as hello. |
| 2 | Wendy’s been through. Check her tunnel. She leaves little gifts. |
| 3 | Ah, Wendy. Big, friendly, never wipes her feet. |

### `record`

When: `depth:record`, at most once per trip.

| # | Line |
|---|---|
| 0 | New record! I’ve rubbed out the old one. Very satisfying. |
| 1 | Deepest you’ve ever been. I’m not saying I’m proud. I’m not not saying it. |
| 2 | Record depth. I’ve had to tape an extra page onto the map. |
| 3 | A new personal best. I’ve moved the little flag. |
| 4 | Further than ever. The hole’s impressed. I’m adjacent to impressed. |

### `certificate` (milestone)

When: `certificate` (100, 250, 500, 1,000 m).

| # | Line |
|---|---|
| 0 | Hold still. Certificate. Stamped, signed, slightly smudged. Congratulations. |
| 1 | Another certificate. I’ve practised my signature specially. It’s got a loop now. |
| 2 | Official recognition! I’ve only got four of these. This one’s yours. |
| 3 | Certificate time. Frame it. Or don’t. I’ll know, though. |

### `gerald.knock`

When: `gerald:knock` synced false (from 500 m), now and then.

| # | Line |
|---|---|
| 0 | Hear that knocking? No, you didn’t. Keep digging. |
| 1 | That knocking is just the pipes. There are no pipes. |
| 2 | Probably rocks settling. Rocks do that. Rhythmically. |
| 3 | I’m sure the knocking is nothing. I’ve written ‘nothing’ in capitals. |
| 4 | Knock knock. No. We’re not doing that one. |
| 5 | That sound? Ignore it. I’m ignoring it with both ears. |

### `gerald.near`

When: `gerald:knock` synced true (from 900 m), now and then.

| # | Line |
|---|---|
| 0 | It’s knocking in time with you now. Let’s not read into that. |
| 1 | Dig a bit more quietly, would you? No reason. Just manners. |
| 2 | Whatever’s down there, it’s breathing. I’ll be up here. Supervising. |
| 3 | If anything down there says hello, do not say hello back. |
| 4 | I’ve moved my chair further from the hole. Unrelated. |

### `gerald.reveal` (milestone)

When: `gerald:seen` (variant 0 is the SPEC line; always say it the first time).

| # | Line |
|---|---|
| 0 | Ah. That’s Gerald. We don’t wake Gerald. |
| 1 | Gerald. Asleep since before forms existed. Let’s keep it that way. |
| 2 | Shh. Gerald’s sleeping. Dig on tiptoe. |

### `rebirth` (milestone)

When: `rebirth:done`.

| # | Line |
|---|---|
| 0 | Gerald sneezed, you flew. New field. I’ve brought a fresh clipboard. |
| 1 | Well, you woke Gerald. Bold. Same hole rules, bigger numbers. |
| 2 | Sorry, I come with the field. Like the grass. But with forms. |
| 3 | Back at the top, and everything’s worth more. Even my opinion. |

### `idle` (needs a pet: #0; no pet yet: #7 first)

When: 60 s without input while underground (variant 7 is the pet-free twin of the seed line).

| # | Line |
|---|---|
| 0 | Holes don’t dig themselves. Well. Your pets are having a go. |
| 1 | Still there? Just checking. The hole’s getting lonely. |
| 2 | Taking a break? Very wise. I’ll have one too. On the clock. |
| 3 | I’ll just stand here, then. I’ve brought a flask. |
| 4 | The ground’s not going anywhere. That’s rather the point of ground. |
| 5 | Is this a tactical pause? I’ll put down ‘tactical’. |
| 6 | Hello? Hole Inspector to digger. Over. |
| 7 | Holes don’t dig themselves. I’ve watched. For hours. |

### `orders.intro` (milestone)

When: the first hub visit after Work Orders unlock (once ever, hub strip).

| # | Line |
|---|---|
| 0 | I’ve started a clipboard for you. Three jobs a day. Do them neatly. |
| 1 | You’re a regular now. Regulars get work orders. Don’t make it weird. |
| 2 | Work orders, three a day and one a week. Paperwork pays, apparently. |

### `orders.new`

When: the first hub visit of a session on a day with none of its orders claimed yet (hub strip).

| # | Line |
|---|---|
| 0 | Fresh orders today. Same clipboard. New coffee ring. |
| 1 | New day, new orders. I’ve underlined the important bits. |
| 2 | Today’s orders are in. I wrote them in my neatest handwriting. |
| 3 | Three new jobs on the clipboard. Try to look surprised. |
| 4 | Orders for today. Read them twice. I did. |

### `orders.allDaily`

When: the last of the day’s three daily orders claimed (hub strip).

| # | Line |
|---|---|
| 0 | All three signed off. I may need to invent harder jobs. |
| 1 | That’s today’s clipboard done. I’m almost impressed. |
| 2 | Three for three. I’ll tell my boss it was my idea. |
| 3 | Clean sheet. Same time tomorrow? I’ll bring fresh paperwork. |

### `orders.done`

When: `order:done` underground: the first in a session, and every weekly (the toast always shows).

| # | Line |
|---|---|
| 0 | That’s one off my clipboard. Collect your reward up top. |
| 1 | Order done. I’ve put a little tick next to it. |
| 2 | Finished already? Come up and get it signed off. |
| 3 | Job done. I’ll have the stamp ready when you surface. |
| 4 | That ticks a box. Literally. I have the box right here. |
| 5 | Order complete. Don’t let it go to your head. |

### `temple.chime`

When: first `temple:chime` of a session (src/mechanics/temple.ts; the room card already said ‘low to high’).

| # | Line |
|---|---|
| 0 | That rang. Lowest note first, I’m told. Then upwards. |
| 1 | Lovely tone. Find the lowest one and work your way up. |
| 2 | A singing rock. I’ve seen everything now. Nearly everything. |

### `temple.solved` (milestone)

When: `temple:solved` (the sealed chest opens and a Crystal Egg is given).

| # | Line |
|---|---|
| 0 | Low to high. The temple approves. So do I, quietly. |
| 1 | It opened. Somewhere a very old choir is politely clapping. |
| 2 | Perfect pitch. I’ll put that in your file. In ink. |

### `temple.sealed`

When: a dig on the Crystal Temple’s chest while it is still sealed (at most every 8 s).

| # | Line |
|---|---|
| 0 | Sealed. Ring the chimes, low to high. Then we’ll talk. |
| 1 | That chest won’t open for a shovel. Try music. |
| 2 | Locked by crystal. The chimes first, in order. |

### `snack.found`

When: `snack:found` (the Snack Cupboard chest; the snacks are for Gerald’s finale).

| # | Line |
|---|---|
| 0 | Three snacks, each the size of a sofa. Someone’s been saving. |
| 1 | Gerald’s snacks. Carry them carefully. He can smell crumbs. |
| 2 | Keep those snacks. They might come in useful further down. |

### `event.motherLode`

When: `event:start` motherLode: a Mother Lode race starts (fired by the Inspector without params).

| # | Line |
|---|---|
| 0 | A Mother Lode in the wall. Your nemesis has seen it too. |
| 1 | Big gem in the wall below. Someone next door is already digging. |
| 2 | Race you to it. Not me. Them. Dig. |

### `lode.won` (milestone; params: `{crew}`)

When: `lode:ended` byPlayer true ({crew} = the nemesis).

| # | Line |
|---|---|
| 0 | {crew} can keep digging. The Mother Lode is yours. |
| 1 | Beat {crew} to it. I’ll pretend I wasn’t cheering. |
| 2 | Mother Lode collected. {crew} will be furious. Very quietly. |

### `lode.lost` (params: `{crew}`)

When: `lode:ended` byPlayer false: the nemesis took the geode ({crew}).

| # | Line |
|---|---|
| 0 | {crew} got there first. They waved. Uncalled for. |
| 1 | Gone. {crew} took the Mother Lode. There’ll be another one. |
| 2 | That’s {crew} with your Mother Lode. Noted, without enthusiasm. |

### `merge.first` (milestone)

When: the first `pet:merged` ever (stats.merges = 1).

| # | Line |
|---|---|
| 0 | Three of a kind, now one. My paperwork has never been more confused. |
| 1 | Merged. Stronger, shinier and slightly smug about it. |
| 2 | Three into one. I won’t ask how. I’ll just file it. |

### `finale.feed` (milestone)

When: `finale:beat` feed, the first snack Gerald munches in the finale (never waits behind the line gap).

| # | Line |
|---|---|
| 0 | He’s eating. Nobody make any sudden movements. |
| 1 | Snack accepted. Gerald has a sweet tooth. Several hundred, actually. |
| 2 | Crumbs everywhere. I’m not filling in a form for crumbs. |

### `finale.roll` (milestone)

When: `finale:beat` roll: Gerald rolls over, belly up, after his last snack.

| # | Line |
|---|---|
| 0 | He’s rolled over. That’s either trust or indigestion. |
| 1 | Belly up. Apparently that means he likes you. Apparently. |
| 2 | A tummy the size of a car park. Don’t poke it. |

### `finale.roar` (milestone)

When: `finale:beat` roar: the third tickle wakes him for one roar, and ore rains down.

| # | Line |
|---|---|
| 0 | That was a roar. Every crew in the field dropped their sandwiches. |
| 1 | I felt that in my clipboard. Catch what falls, quickly. |
| 2 | He’s awake enough to roar, anyway. Ore incoming. Catch it! |

### `twist.crystalRich` (milestone)

When: `rebirth:done` into a crystalRich field (Crystal ore everywhere, stronger combos).

| # | Line |
|---|---|
| 0 | This field sparkles. Crystal in everything. I’ve brought sunglasses. |
| 1 | Crystal all over the place. Try not to look smug about it. |
| 2 | Shiny field. Crystal combos count for more here. Don’t get giddy. |

### `twist.goldVeins` (milestone)

When: `rebirth:done` into a goldVeins field (Golden ore four times as often, worth more).

| # | Line |
|---|---|
| 0 | Gold in the veins here. I’d polish my shovel if I were you. |
| 1 | Everything’s gilded in this field. I’d complain, but it suits you. |
| 2 | Gold veins. Fancy. I’ve switched to my good clipboard. |

### `twist.doubleWorms` (milestone)

When: `rebirth:done` into a doubleWorms field (longer worm boosts, worm castings, Wendy casts more).

| # | Line |
|---|---|
| 0 | The worms here are keen. They leave little gifts. Say thank you. |
| 1 | Wormy field. Longer boosts, extra castings. Wipe your feet anyway. |
| 2 | Twice the wriggle in this field. I’ve signed the worms in. |

### `twist.secondWendy` (milestone)

When: `rebirth:done` into a secondWendy field (Wendy’s twin, Wanda, passes on Gold Rush and Crystal Rain).

| # | Line |
|---|---|
| 0 | Wendy’s twin lives under this field. Wanda. Twice the tunnels. |
| 1 | Two giant worms now. I’ve updated the risk form. It’s a smiley face. |
| 2 | Wanda comes through when the gold or crystals do. Wave politely. |

### `twist.fossilBeds` (milestone)

When: `rebirth:done` into a fossilBeds field (Fossil eggs turn up as you dig).

| # | Line |
|---|---|
| 0 | This field’s full of old eggs. Very old. Don’t sit on them. |
| 1 | Fossil beds. Dig long enough and the rock coughs up an egg. |
| 2 | Prehistoric eggs everywhere. I’ve requested a bigger egg form. |

### `twist.potLuck` (milestone)

When: `rebirth:done` into a potLuck field (pots pay triple, stray pots deeper down).

| # | Line |
|---|---|
| 0 | Pots here pay triple. Someone buried their savings. Several someones. |
| 1 | Pot luck field. Break every pot you see. For science. |
| 2 | Stray pots turn up deeper down here too. Keep your eyes peeled. |

### `fever.ready`

When: the first `fever:ready` of a session (the meter is full; variant 0 is the seed line).

| # | Line |
|---|---|
| 0 | Fever is not an approved digging posture. I’ll allow it. |
| 1 | Your meter’s full. My form has no box for that. |
| 2 | Fully charged, are we? Do try to stay in the lane. |

### `fever.start`

When: `fever:start` (the player fired it; no repeats within a session, so the first four Fevers at most).

| # | Line |
|---|---|
| 0 | Fever is not an approved digging posture. |
| 1 | Three blocks wide. That’s not a hole, that’s a corridor. |
| 2 | Steady on. Some of us are holding clipboards. |
| 3 | I’ll file this under “enthusiasm”. Again. |

## 2. One-off Weird Find lines

Keys: `insp.find.<findKey>`. Said once, the first time that find is dug up, inside the find’s card (the Inspector’s reaction, shown with the card, never in the speech bubble). The card’s name and joke sit right above the line, so it never repeats either: no line opens on the find’s name (only the Rubber Duck’s SPEC line, the Stone Duck and the boss’s clipboard name theirs, on purpose). Duplicates use the generic `find` trigger above, and room cards use their `room.*` trigger.

| Find | Line |
|---|---|
| Rubber Duck | A rubber duck. Filing it under ‘why’. |
| Car Keys | I’ll hand them in. Lost property is my second-favourite form. |
| Half a Sandwich | Bag it. Label it. We never speak of this again. |
| Single Sock | I’ll file it with the others. I have a whole drawer. |
| Old Phone | If it rings, I’m not here. |
| Garden Gnome | Put him back up top. He’ll only try again. |
| Message in a Bottle | Not from me. I’d have used a form. |
| Treasure Map | Finally, some paperwork I actually approve of. |
| Time Capsule (1997) | I’ve read the opinions. They haven’t aged well. |
| Dinosaur Toothbrush | Better bristles than mine. Let’s move on. |
| Tiny Door | I’ve slid a tiny form under it. |
| A Ladder | I’m not saying anything. I’m writing it down, though. |
| Snow Globe | Don’t shake it. Tiny you is busy. |
| Lava Lamp | I had one of those. Then I grew up. Briefly. |
| Sign Reading ‘BOTTOM’ | Someone gave up here. Amateurs. Keep going. |
| TV Remote | Up top, a whole family just stopped arguing. |
| One Jigsaw Piece | I’ll add it to my other unfinished projects. |
| One Wellington Boot | Clay’s keeping the other one as a deposit. |
| Pocket Calculator | I’ll use it for your grade. I’d been using my fingers. |
| A Kite | I’d fly it, but the forecast down here is ‘ceiling’. |
| Stone Duck | Another duck. Stone, this time. Filing it under ‘why, historically’. |
| Sundial | Without the sun, it’s just a very confident plate. |
| Bowling Ball | Strike. Well, you struck it. That counts. |
| Cave Painting | I’d frame it, but it’s attached to a cave. |
| Runner-Up Trophy | I’ve got one. Best Clipboard, 1981. We don’t discuss it. |
| Overdue Library Book | Not my department. Different stamp entirely. |
| Ancient Complaint | Same handwriting as my neighbour. Probably a coincidence. |
| Giant’s Tooth | No fillings. Whoever lost it was very good at flossing. |
| Tuning Fork | Don’t tap it near the crystals. They get competitive. |
| Tiny Bow Tie | Finally, someone dressed for an inspection. |
| Crystal Ball | I asked about my promotion. It went very cloudy. |
| Disco Ball | No dancing. This is a place of work. |
| Thermometer | It’s not wrong. Drink some water. |
| Fire Extinguisher | I’ve ticked ‘fire safety’. Magma inspection complete. |
| Ice Cube | Pop it in my flask, would you? Long shift. |
| Enormous Alarm Clock | Whoever owns it sleeps very, very heavily. |
| Gravity Manual | Page two says ‘see page one’. Typical. |
| Pocket Black Hole | Technically, I should inspect it. I won’t. |
| Application for a Universe | Unsigned. I’ll send it back. Again. |
| Head Inspector’s Clipboard | That’s my boss’s clipboard. ‘Promising’? He never says ‘promising’. |

## 3. Hole Grade verdicts

Keys: `grade.<letter>.<n>`. Stamped on every surface return; the UI shows “Hole grade” and the letter, this is the verdict under it. 10 per letter, so a session rarely hears one twice. Roadmap Phase 8: the big stamp shows for the first stamp and for record trips (with a “Personal best” ribbon); other trips show the same verdict on the short stamp in the top-left corner.

| Grade | # | Verdict |
|---|---|---|
| D | 0 | Technically a hole. I’ll allow it. Technically. |
| D | 1 | Short and sweet. Mostly short. |
| D | 2 | I’ve seen deeper puddles. Very nice puddles, mind. |
| D | 3 | A warm-up. I’m assuming that was a warm-up. |
| D | 4 | A brief visit. I’ve filed it under ‘popped in’. |
| D | 5 | Barely a dent. The worms didn’t even notice. |
| D | 6 | Quick trip. My pen’s still got its lid on. |
| D | 7 | That was more of a hello than a hole. |
| D | 8 | I’ve graded this on a curve. A very gentle curve. |
| D | 9 | In and out. The lift hadn’t even cooled down. |
| C | 0 | Adequate. I’ve written ‘adequate’. Neatly. |
| C | 1 | Respectable. My eyebrows stayed exactly where they were. |
| C | 2 | Solid effort. Room for improvement. Downwards, ideally. |
| C | 3 | Perfectly average. The hole’s very happy with average. |
| C | 4 | Middle of the hole. Steady. Steady is underrated, frankly. |
| C | 5 | Unremarkable, in a good way. I didn’t have to remark. |
| C | 6 | A C. Not a bad letter. Very round. Dependable. |
| C | 7 | Fine. I’ve drawn a small tick. Medium-sized, actually. |
| C | 8 | Fair work. Nothing to write home about. I’ll write it anyway. |
| C | 9 | Satisfactory. It’s my most-used stamp. It’s very worn. |
| B | 0 | Straight sides. Lacks ambition. |
| B | 1 | Good trip. I’d put it on the fridge. |
| B | 2 | Tidy work. Bit of a wobble near the top. |
| B | 3 | Nice haul. A bit deeper and we’ll talk. |
| B | 4 | Good, honest digging. Not showing off. I appreciate that in a hole. |
| B | 5 | Proper trip. I’ve ticked the box. Firmly. |
| B | 6 | Handsome haul. The rocks will be talking about you. |
| B | 7 | B. Second letter of the alphabet. First in my heart. |
| B | 8 | Well dug. I’ve used the good stamp. Not the best one. |
| B | 9 | Getting there. Don’t let it go to your head. Or your helmet. |
| A | 0 | Very good. I nearly smiled. It was close. |
| A | 1 | Excellent trip. I’m allowing myself one ‘ooh’. |
| A | 2 | Lovely depth, lovely haul. Gold star. In pencil, for now. |
| A | 3 | Superb. My moustache twitched. That hasn’t happened since 1998. |
| A | 4 | Impressive. I’ve had to get a second clipboard. |
| A | 5 | That’s an A. I’ve checked twice. Still an A. |
| A | 6 | Great trip. I’ve phoned my mum. She says well done. |
| A | 7 | Very tidy. Very deep. Very nearly speechless. |
| A | 8 | Cracking work. You get a sticker. It’s my last sticker. |
| A | 9 | Smashing trip. I’ve switched to my good pen for this. |
| S | 0 | Outstanding. I’ve had to sit down on a bucket. |
| S | 1 | Perfect. I’m having this one framed. Don’t tell the others. |
| S | 2 | Exceptional. I’ve run out of stamps. I’m using my thumb. |
| S | 3 | Magnificent. I’m not crying. It’s dust. Lots of dust. |
| S | 4 | Historic. I’ll be telling people about this hole for years. |
| S | 5 | Flawless. I measured it with a ruler. Two rulers. |
| S | 6 | I’ve no notes. None. I’ve never had no notes before. |
| S | 7 | Spectacular. I may need a moment. Several moments. |
| S | 8 | Top marks. The other inspectors won’t believe me. I’ve got photos. |
| S | 9 | S for super. Or splendid. Or sensational. I’m spoilt for S words. |

## 4. Hole Certificates

Keys: `cert.<depth>.title` / `.body`.

| Depth | Title | Body |
|---|---|---|
| 100 m | This hole is officially Quite Deep | One hundred metres, measured twice. Witnessed by a worm, who was impressed. |
| 250 m | This hole is officially Very Deep Indeed | Approved in triplicate. The third copy is for Wendy. She insisted. |
| 500 m | This hole is officially Worryingly Deep | Halfway to the bottom. The bottom has started knocking back. |
| 1000 m | This hole is officially Deep Enough, Thank You | One thousand metres. Signed very quietly, so as not to wake anyone. |

## 5. Weird Finds

Keys: `find.<key>.name` / `.desc`. Index = find id (saved bitset order). Depth band in metres; the find sits in a cell inside it. Icon = hint for the code-drawn icon.

| # | Name | Description | Depth band | Layer | Tier | Icon |
|---|---|---|---|---|---|---|
| 0 | Rubber Duck | Unbothered. Moisturised. Underground. | 0–8 m | Topsoil | 0 | `duck` |
| 1 | Car Keys | Someone, somewhere, is still checking their pockets. | 9–24 m | Topsoil | 0 | `keys` |
| 2 | Half a Sandwich | Still warm. Don’t think about it. | 12–24 m | Topsoil | 0 | `sandwich` |
| 3 | Single Sock | Found it. The other one is still missing. | 20–34 m | Topsoil | 0 | `sock` |
| 4 | Old Phone | One bar of signal at 40 metres. Incredible. | 38–44 m | Clay | 1 | `phone` |
| 5 | Garden Gnome | Looks like it was trying to escape. | 45–70 m | Clay | 1 | `gnome` |
| 6 | Message in a Bottle | It says ‘dig deeper’. Rude. | 50–74 m | Clay | 1 | `bottle` |
| 7 | Treasure Map | X marks the spot. The spot is ‘down’. | 55–74 m | Clay | 1 | `map` |
| 8 | Time Capsule (1997) | Contains a yo-yo and very strong opinions. | 80–120 m | Stone | 2 | `capsule` |
| 9 | Dinosaur Toothbrush | Bristles: worn. Owner: extinct. | 110–170 m | Stone | 2 | `toothbrush` |
| 10 | Tiny Door | Locked. Nobody answers. Probably for the best. | 180–280 m | Basalt | 3 | `door` |
| 11 | A Ladder | Would have been useful 300 metres ago. | 300–370 m | Basalt | 3 | `ladder` |
| 12 | Snow Globe | There’s a tiny hole inside it. With a tiny you. | 400–660 m | Crystal Caverns | 4 | `globe` |
| 13 | Lava Lamp | Found in the Magma layer. Somewhat redundant. | 690–990 m | Magma | 5 | `lavalamp` |
| 14 | Sign Reading ‘BOTTOM’ | It isn’t. | 1020–1200 m | The Void | 6 | `sign` |
| 15 | TV Remote | Found down the back of the planet. | 3–24 m | Topsoil | 0 | `remote` |
| 16 | One Jigsaw Piece | It’s sky. Obviously. It’s always sky. | 10–25 m | Topsoil | 0 | `jigsaw` |
| 17 | One Wellington Boot | Someone was told to mind their boots. They didn’t. | 26–48 m | Clay | 1 | `boot` |
| 18 | Pocket Calculator | Solar powered. Hasn’t seen the sun since 1985. | 30–60 m | Clay | 1 | `calculator` |
| 19 | A Kite | Proof that someone was very, very bad at kites. | 50–74 m | Clay | 1 | `kite` |
| 20 | Stone Duck | The rubber duck’s ancestor. Noticeably less buoyant. | 78–110 m | Stone | 2 | `stoneduck` |
| 21 | Sundial | Buried in total darkness. Insists it’s night. Fair enough. | 90–140 m | Stone | 2 | `sundial` |
| 22 | Bowling Ball | Rolled into the longest gutter in history. | 125–160 m | Stone | 2 | `bowling` |
| 23 | Cave Painting | A stick figure with a shovel. Uncanny resemblance. | 140–174 m | Stone | 2 | `painting` |
| 24 | Runner-Up Trophy | Second Deepest Hole, 1974. Nobody remembers the winner either. | 178–230 m | Basalt | 3 | `trophy` |
| 25 | Overdue Library Book | Due back 3,000 years ago. The fine is astronomical. | 200–260 m | Basalt | 3 | `book` |
| 26 | Ancient Complaint | The oldest complaint ever written. It’s about the noise. | 260–330 m | Basalt | 3 | `tablet` |
| 27 | Giant’s Tooth | Somewhere, a fairy owes someone an enormous coin. | 320–374 m | Basalt | 3 | `tooth` |
| 28 | Tuning Fork | Hums an A. The crystals hum back, slightly flat. | 378–460 m | Crystal Caverns | 4 | `tuningfork` |
| 29 | Tiny Bow Tie | For a penguin who somehow felt underdressed. | 440–540 m | Crystal Caverns | 4 | `bowtie` |
| 30 | Crystal Ball | Shows you digging, but deeper. Bit of a spoiler. | 520–620 m | Crystal Caverns | 4 | `crystalball` |
| 31 | Disco Ball | Explains the Crystal Caverns, honestly. | 600–674 m | Crystal Caverns | 4 | `disco` |
| 32 | Thermometer | Reads ‘yes’. | 678–760 m | Magma | 5 | `thermometer` |
| 33 | Fire Extinguisher | Empty. Tried its best. | 740–840 m | Magma | 5 | `extinguisher` |
| 34 | Ice Cube | Deep in the Magma. Not melting. Simply refuses. | 820–920 m | Magma | 5 | `icecube` |
| 35 | Enormous Alarm Clock | Set for ‘never’. Please don’t change that. | 930–998 m | Magma | 5 | `alarmclock` |
| 36 | Gravity Manual | Page one is missing. Explains a lot, actually. | 1020–1080 m | The Void | 6 | `manual` |
| 37 | Pocket Black Hole | Please do not put it in your pocket. | 1060–1140 m | The Void | 6 | `blackhole` |
| 38 | Application for a Universe | Status: pending. Please allow 14 billion years. | 1120–1200 m | The Void | 6 | `form` |
| 39 | Head Inspector’s Clipboard | Your hole, already graded. It just says ‘promising’. | 1180–1260 m | The Void | 6 | `clipboard` |

## 6. Fossil sets

Keys: `fossil.<set>.name`, `.desc`, `.piece.<piece>`. Five pieces per set, one set per layer.

### Mole-asaurus Rex (Stone)

*Terror of the Stone Age. Mostly from underneath.*

| Piece | Name |
|---|---|
| `skull` | Skull, Mostly Nose |
| `jaw` | Jaw With Tiny Teeth |
| `ribs` | Barrel Ribs |
| `tail` | Stubby Tail |
| `claw` | Shovel Claw |

### Great Earth Eel (Basalt)

*Swam through solid rock. Nobody told it that was impossible.*

| Piece | Name |
|---|---|
| `skull` | Grinning Skull |
| `spine` | Spine, Metres of It |
| `fin` | Optimistic Fin |
| `ribs` | Wiggly Ribs |
| `tail` | Tail, Still Going |

### Crystal Penguin (Crystal Caverns)

*Waddled into the caverns, admired the décor, never left.*

| Piece | Name |
|---|---|
| `beak` | Glass Beak |
| `skull` | Smug Little Skull |
| `flipper` | Sparkly Flipper |
| `ribs` | Crystal Ribs |
| `feet` | Cold Feet |

### Lava Lizard King (Magma)

*King of the Magma. Population: him.*

| Piece | Name |
|---|---|
| `crown` | Bone Crown (Self-Awarded) |
| `skull` | Royal Skull |
| `spine` | Smouldering Spine |
| `claw` | Sceptre Claw |
| `tail` | Ceremonial Tail |

## 7. Buried Rooms

Keys: `room.<key>.name` / `.note`. The note is the scrawled note found inside.

| Room | Depth | Layer | Ships | Note |
|---|---|---|---|---|
| Miner’s Camp | 40 m | Clay | P1 | Gone for lunch. Back soon. 1962. |
| Dino Nest | 120 m | Stone | P1 | Do not disturb. Hatching any millennium now. |
| Sunken Rowboat | 250 m | Basalt | P1 | How? |
| Crystal Temple | 455 m | Crystal Caverns | P2 (on) | Low to high, please. The last lot played it backwards. |
| Gerald’s Snack Cupboard | 850 m | Magma | P2 (on) | G’s. Do not touch. |
| Abandoned Alien Pod | 1080 m | The Void | P2 (on) | Wrong turn at the Moon. Walked home. |

## 8. Gerald’s keepsakes

Keys: `keepsake.<i>.name` / `.desc`. One per Gerald finale, in this order (the reward card, then the Museum shelf).

| # | Name | Description |
|---|---|---|
| 0 | Gerald’s Snore, Bottled | Uncork carefully. It still rattles the lid. |
| 1 | One Whisker | Longer than a ladder. Bends politely when touched. |
| 2 | Sleepy Tear | From the big yawn. Smells faintly of toast. |
| 3 | Nose Print | Pressed in clay the moment he sneezed. Still damp. |
| 4 | Belly Fluff | Lavender, surprisingly warm and impossible to brush off. |
| 5 | Snack Wrapper | Licked clean and folded neatly. He’s tidier than he looks. |
| 6 | Dream Diary | Every page just says ‘dirt’. Lovely handwriting, though. |
| 7 | The Lost Pillow | Found under him. He’s been looking for it for centuries. |
