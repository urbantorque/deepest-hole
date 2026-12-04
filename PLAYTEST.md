# Playtest kit: the human gate

Every phase in `ROADMAP.md` ends with real players. All checks so far have been scripts, so this is the first
time the game meets people. Use this kit for the Phase 1 gate and reuse it for the later ones.

**Link:** <https://urbantorque.github.io/deepest-hole/> (rebuilt from `main` on every push).

## Setup (5 players, about 25 minutes each)

- **Devices:** at least one low-end Chromebook (4 GB) and one mid-range Android phone, plus laptops.
  Landscape on the phone.
- **A fresh first session:** use a private/incognito window so each player starts with no save.
- **Sound on:** half the players on headphones, half on speakers.
- **Record if you can:** screen plus voice (think-aloud), so you can re-watch the hesitations.

## How to run it

1. **Say only this:** "It's a digging game. Play however you like and think out loud. I can't help you."
   Don't explain controls, the shop or the goal.
2. **0–15 minutes: free play.** Stay silent. Fill in the observation sheet as you go.
3. **At 5 and 10 minutes, ask once:** "What are you trying to do right now?" Write down the answer word for word.
4. **15 minutes: stop and ask** the questions below.
5. **Optional, Chromebook only:** after the session, open the console and run
   `__dh.perfStart()`, dig for 20 s in the deepest layer reached, then `__dh.perfStop()`. Copy the result
   (`p95GameJs`, `maxGameJs`).

## Observation sheet (one per player)

| Moment | Time (m:ss) or count | Notes |
|---|---|---|
| First dig | | Did they find the controls without help? |
| First sell | | |
| First purchase, and what | | Did they go to the "Best buy"? How long did they look at the shop? |
| First egg | | |
| First new layer (Clay at 25 m) | | |
| Lift rides in 15 min | | Did a ride ever feel long? Did they reach for "Skip"? |
| Times the backpack filled while digging | | Did they notice ore being lost? |
| Smiles or laughs (what at) | | Inspector line, Wendy, a find, a big break... |
| Hesitations over 5 s (where) | | Shop, lift, what to do next... |
| Complaints, word for word | | |
| Hitches or stutters seen | | Device and moment |

## Questions after (rate 1–5, then "why?")

1. Digging felt satisfying.
2. I always knew what to buy next.
3. The sounds were pleasant. Was any too loud, too quiet, harsh or repetitive?
4. I'd come back tomorrow to keep digging.
5. The funniest moment was...
6. The most boring moment was...

## Listening pass (one person, about 20 minutes, speakers and then headphones)

For each sound, note whether it is fine, too loud, too quiet, harsh or repetitive.

- Dig hits in every layer, and with the Shovel, Pickaxe, a drill and the Laser (`__dh.ctx.state.tool.tier = 0…7` in
  the console).
- Block breaks in every layer: a soft Topsoil block and a hard Magma block.
- Ore notes (the "singing hole"): a run of Commons, then a Rare, Epic and Mythic. Crystal combo notes.
- Sell: a small payout, then a big one.
- Lift: call, ride, arrival. Backpack full.
- Rumble and cave-in. Gas blast. Fault chain.
- Events: Gold Rush, Crystal Rain, Wendy's pass (`__dh.triggerEvent('goldRush' | 'crystalRain' | 'wormMigration')`).
- Layer stings (`__dh.setDepth(30 | 80 | 180 | 380 | 680 | 1001)`), and Gerald's snore at 1,000 m.
- Hatch fanfare. Inspector bubble blip. UI clicks.
- **Ten minutes of play without a break:** does anything grate?

`__dh.audioMix()` in the console prints each sound's measured peak and loudness against its target window.
Paste it next to your notes.

## Pass criteria for the Phase 1 gate

- At least 3 of 5 rate "digging felt satisfying" 4 or 5, and at least one says it unprompted.
- Players find their next upgrade within about 3 s of opening the shop.
- No hitch reported on the Chromebook, or `p95GameJs` under 4 ms there.
- The listening pass ends with no sound marked harsh or too loud.

## Phase 3 checks (Reasons to return; two short sessions a day apart)

Use a saved game past 375 m, or jump there in the console (`__dh.setDepth(420)`, `__dh.grant(200000)`).

- **Work Orders, day 1:** unlock them (`__dh.orders.unlock()` if the player is new), then let the player open the hub. Note whether they find the Orders button on their own, read an order aloud, and plan a dig around it.
- **Work Orders, day 2:** the same player the next day. Do they open the clipboard first? Ask: "Did anything make you want to come back today?"
- **Crystal Temple** (455 m, `__dh.setDepth(459)`): time how long they take to ring the four chimes low to high, without help. Over 60 s means the puzzle needs a clearer hint.
- **Mother Lode** (`__dh.lode()` while underground): do they notice the plaque, follow the arrow and win? Note it if they lose because they opened the hub.
- **Merging:** give three matching pets, open the Pets tab, and see whether the confirm makes the cost clear.
- **Gerald finale** (`__dh.setDepth(995)`, then Rebirth tab → Wake Gerald, or `__dh.finale(3)`): note whether the timing ring and the snore make sense, and whether they catch the ore. Ask them which twist they picked and whether they noticed it in Field #2.
- **The Void** (`__dh.void()`): ask "Where are you?" Pass if they mention space, stars or the bottom of the world.

## Phase 4 checks (Presentation)

- **Next upgrade in 3 s** (the roadmap's gate): with a first-time player, time from the shop sliding in to their pointer reaching an upgrade they can afford. Pass: 3 s or less for 4 of 5 players. Note whether they used the "Best buy" ribbon or a lawn signpost.
- **The lawn signposts:** do players notice and use them (Shop, Eggs, Museum, Sell, Ride down), or only the sheet? Does the open lawn make the surface feel like a place? Ask: "Where were you just now?"
- **The 3D hatch** (buy an egg, or `__dh.hatch('crystal', 4)` on the lawn): watch the build-up. Do they wait for it, or skip it? Ask what rarity they got before the card says.
- **Portraits:** after a minute of play, do the pet and find pictures read as the same creatures and things they see in the game?
- **Finds in the rock** (`__dh.findAt(0)`): can they tell what the find is before digging it?
- **Devices:** repeat the first 5 minutes on a Chromebook and an Android phone in the CrazyGames QA tool, and compare screenshots with a Windows desktop (`CUT_CORNERS.md` #45).

## Phase 5 checks (World)

- **Native speakers, one per language** (Spanish, Portuguese (BR), French, German, Turkish, Polish): 15 minutes each with `?lang=xx` (or their own CrazyGames locale). Note every line that sounds translated, any clipped label, and whether the Inspector is funny in their language. Ask them to read `store/<lang>.md` too.
- **Online** (after `server/DEPLOY.md`): two signed-in accounts and a guest in the CrazyGames QA tool, same field: do they see each other on the Depth Board and in the world? Does the World section rank them? Unplug the network: the game keeps playing with AI crews.

## Phase 6 checks (the Deep Score; one person, 20 minutes, speakers and then headphones)

Before playing, listen to the previews: `node tools/music.mjs` writes them to `audio-previews/` (`descent.wav` walks the lawn down to the Void, `cues.wav` plays every cue, `lawn-fields.wav` plays the lawn across rebirths, `place-<name>.wav` climbs one place from Breath to Peak with ore notes from the Pulse).

- **The question that matters:** after 20 minutes of normal play, "would you turn it off?" Ask it, then ask why.
- **Each place:** does the mood fit (sunny lawn, bouncy Topsoil, folky Clay, echoing Stone, tense Basalt, glassy Crystal, heroic Magma, sleepy Gerald, floating Void)? Jump with `__dh.setDepth(30 | 80 | 180 | 380 | 680 | 1001)`.
- **The motif:** after the second layer, hum the lawn's tune back. Do they recognise it in Stone or Magma?
- **Levels:** dig for 20 s without stopping: does the music build? Stop for 15 s: does it settle? Is the Peak (`__dh.triggerEvent('goldRush')`) exciting or too busy?
- **The Singing Hole:** do ore notes sound like part of the band, and stay clearly louder than it?
- **Cues:** a lift ride each way (does the new place start as you land?), a rumble (dig in Stone until one comes; escape one and lose one to a cave-in), Wendy (`__dh.triggerEvent('wormMigration')`), Crystal Rain (`__dh.triggerEvent('crystalRain')`), a hatch and a new layer (does the music dip under the sting?).
- **Gerald:** at 1,000 m, does the waltz breathe with his snore?
- **Small speakers:** on a laptop or phone, can you hear the bass line in Basalt and Magma?
- **The Music button** (top right, the notes icon): off keeps every sound effect; the setting survives a reload.

`__dh.score()` in the console shows the place, level and voice count. Note anything that grates, with the place and level.

## Phase 7 checks (Dig Fever, and the layers on your path; one person, 20 minutes, keyboard and then a phone)

Play from a fresh save. The meter appears on the fourth dive (after three trips, since Phase 8).

- **Do they find it?** Without telling them, does the player notice the meter, read the "Dig Fever is ready" hint and fire it? On a phone, do they tap the big button within a few seconds?
- **Does it feel like a power spike?** While it burns: does the 3-wide tunnel, the camera punch, the yellow edge glow and the drum fill into Peak feel exciting, or noisy? Is 8 s too short or too long?
- **Is it a decision?** After a few Fevers, ask: "When do you fire it?" Good answers name a moment (a hard row, a race, the Temple, a Board place). "As soon as it's full" means it is not a decision yet.
- **The pace of the meter:** does it fill about once a minute and a half of digging? Does waiting for it feel like a chore?
- **The button on touch** (800x450 and a real phone): easy to hit with a thumb while holding dig? Does it ever hide something important?
- **The Inspector:** the "Fever is not an approved digging posture" line once, and a line when it fires. Funny, or too much?
- **The Work Order** "Fire Dig Fever 3 times" (offered after the first Fever): does it read clearly?
- **The Digger pet:** with Digger pets equipped, does the meter fill noticeably faster?
- **Layers on your path:** holding dig straight down, do you meet worms (Topsoil), pots (Clay), fault lines (Stone), gas (Basalt) and crystal clusters (Crystal) often, about every 30–45 s? Too often?
- **Music:** does the drum fill land on the beat, and does the Peak drop back down when the Fever ends?

`__dh.fever()` shows the meter; `__dh.fever(1)` fills it and `__dh.fireFever()` fires it. Note the depth and layer of anything that feels off.

## Phase 8 checks (quicker visits, Ride Catch; one person, 20 minutes, keyboard and then a phone)

Play from a fresh save. Time three surface visits from the cage's arrival to the next ride down.

- **Visit length:** about 8 s once the player knows the shop? Does anything still make them wait?
- **The sale on arrival:** do they see the coins land? Does anyone look for the Sell button, or miss pressing it?
- **The short stamp:** do they notice the grade in the corner? Is the big stamp on a record exciting, with its "Personal best" ribbon, or does it come too often early on?
- **Buy and ride down:** without telling them, do they find the one tap? Do they trust it to buy the right thing, or check the shop first? Does "Saving up" make sense?
- **Ride Catch, unprompted:** on the first rides up, do they read the hint and try a catch? Do the items read as "grab me" (a gem, a coin bag) against the shaft?
- **Timing:** is the window fair (0.2 s, perfect 0.07 s)? Is a perfect catch satisfying (the burst, the "PERFECT!" tag, the pluck in the music's key)? Does a whiff feel fair?
- **Never needed:** after a few rides, ask: "Do you have to catch them?" Anyone who feels punished for missing, or bored by it, is a finding.
- **Skip and catch:** on a long ride up, the Skip offer for the first 3 s, then the items. Does a catch press dropping the offer feel right?
- **Rival cages:** do they notice a crew riding up next door, waving or shaking a fist, and its name? Does it match the depth board?
- **On a phone** (800x450 and a real phone): a tap on the playfield catches; any mis-taps on the HUD or the cage?

`__dh.rideCatch()` shows the current catch; `__dh.setDepth(28)` and then `__dh.ctx.player.callLift()` give a ride up with two items. Note the depth of anything that feels off.

## Results (fill in)

| Player | Device | Q1 | Q2 | Q3 | Q4 | First sell | Rides | Top quote |
|---|---|---|---|---|---|---|---|---|
| 1 | | | | | | | | |
| 2 | | | | | | | | |
| 3 | | | | | | | | |
| 4 | | | | | | | | |
| 5 | | | | | | | | |
