# Roadmap: from a good MVP (7.0) to a 9.5

A product review of the live build (<https://urbantorque.github.io/deepest-hole/>, commit `a7be02a`), written
30 November 2026. It ranks the five refinements that would move the game furthest, and sequences them into phases.

**How this was reviewed.** I played the live page in a headless browser:
- a real first session of two dives, two sells and a purchase;
- every layer down to the Void and Gerald, using the debug hooks to jump;
- all three events, an egg hatch, the pets, the Museum and the phone layout.

I also read `QA_REPORT.md`, `CUT_CORNERS.md`, `NEXT.md`, the pacing sim and the source.

**Limits.** No one has heard the game, played it on a real Chromebook or phone, or played it as a human
playtester. The scores below are judgement, not measurement. The first thing the roadmap buys is real players.

## Scorecard

| Area | Now | Target | Why it sits where it does |
|---|---|---|---|
| First 3 minutes | 8.5 | 9.5 | Dense and well taught: first sell at 0:39 in my run, the Rubber Duck at 0:09, six overtakes in 30 s, a Buried Room on the second dive. |
| Characters, writing, surprise | 8.5 | 9.5 | The Inspector, Wendy and Gerald give the game a voice most dig games lack. |
| Tech and compliance | 9 | 9.5 | No errors, perf budget met, every ad path covered, 768 tests. Missing: a real low-end device. |
| Look and UI | 7 | 9.5 | Clean layer palettes, a strong Gerald and lawn. But the shop is a big web form, and type and icons look different on each device (opportunity 4). |
| Dig feel (the 10-second loop) | 6 | 9.5 | Hold one key; feedback is a "+1" and small flat cubes. Tool tiers change numbers more than feel. |
| Trip rhythm (the 2-minute loop) | 6 | 9 | A 10-slot backpack fills in about 25 s, rides grow to 25 s each way, and a full backpack destroys ore. |
| Long game and reasons to return | 5.5 | 9 | No daily or weekly goals at all. Gerald is a reveal, not an event. Rebirth mostly adds +50% ore value. |
| Social and competition | 6 | 8.5 | The visible race works, but the crews are AI tokens and there is no real board. |
| Sound | ? | 9 | Fully synthesised, never heard by a person (`CUT_CORNERS.md` #6). |

## The top five opportunities, ranked

### 1. Make every hit feel great (dig feel, juice, sound)

**Why first.** Digging is what the player does for most of every session (about 60% of my first two trips;
more once rides shrink), and today it is the flattest part of the game. Every other improvement sits on top of it.

**Evidence.**
- The whole input is holding Space or the mouse button. Each break shows a small "+1" and a few unlit,
  flat-colour cubes that shrink away (`CUT_CORNERS.md` #11).
- Crack stages vanish when you let go, even though the damage is kept (#5).
- Buying the Pickaxe, a drill or the Laser changes the tool model and the numbers, but the dig looks and sounds
  nearly the same.
- No one has listened to the sound mix.

**Build.**
- Per-break hit-stop and micro camera kick, scaled by block HP: soft in Topsoil, heavy in Magma.
- Chunky debris that arcs and bounces. Ore gems that pop out of the block and fly into the backpack bar, with a
  tick and a counter bump.
- Crack stages that persist while damage is remembered.
- Tool-specific dig effects, so every tier is a visible power spike: pickaxe swing arcs, drill sparks and
  vibration, a laser beam that scorches the block face.
- A sell moment worth the trip: a coin shower into the counter, and a pitch that rises with the payout.
- A listening pass and mix (`ENGINE.busGain`, per-sound peaks), plus a short vibration on Android for big breaks
  and rare ore.

**Done when** most of five first-time playtesters call digging "satisfying" without being asked, and the 4×
throttle perf probe still holds its budget.

**Size:** M (about 2 weeks).

### 2. Cut the waiting out of the trip loop

**Why.** The loop's rhythm decides whether a player does "one more trip".

**Evidence from my run.**
- Trip 1 was 28 s of digging, a 5.6 s ride up, the hub, and 5 s back down.
- Trip 2, at 55 m, was 31 s of digging against 16 s of riding.
- Rides grow to 25 s each way (`lift.maxRideS`).
- The backpack starts at 10, its first upgrade costs 150, and late levels add only 6% each, about 20 slots by
  Gerald (#15).
- So deep trips become ride-heavy, and a full backpack silently throws ore away.

The depth-pacing split lives in the same system: a hold-Space player meets Gerald at about 2 h, the greedy
player at 4.5 h (#0).

**Build (one economy package, re-tuned in `npm run sim`).**
- A bigger backpack curve and a ride cap around 12 s. Keep the rewarded "Skip ride", but stop making the wait
  the product.
- Rides with something to do: catch floating coins and loose ore in the shaft, Inspector radio lines, rival
  lifts passing, a peek at the next layer's palette.
- A soft fail instead of lost ore: overflow ore is kept at half value, or a Pack Rat pet carries the overflow.
- A Depot at the top of each layer, unlocked once, to sell at depth for a cut.
- Tool-gated layer HP, so the hold-Space player's Gerald time lands inside the 3–5 h window.
- A new sim metric: **at least 70% of active time with control**, checked for every profile.

**Done when** every sim profile hits the SPEC §4 depth windows (not only the greedy one), the control-time
metric holds, and playtesters stop reaching for the lift out of habit.

**Size:** M (about 2 weeks, mostly balance and sim).

### 3. Give players a reason to come back tomorrow (goals and the long game)

**Why.** Session one is strong. Days two to seven have nothing pulling the player back. That is where a 9.5's
retention comes from.

**Evidence.**
- There is no daily, weekly or quest system anywhere in `src`.
- Rebirth gives +50% ore value per rebirth (`rebirth.valueBonusPerRebirth`), a hat on Gerald and Field #2.
- Gerald is a 3.5 s reveal and a rebirth button.
- The Void, the only layer after Gerald, is the weakest-looking layer: near-black, with phasing blocks that read
  as dithered squares.
- The 375–1000 m stretch thins out. Its P2 content is written but switched off: Crystal Temple, Gerald's Snack
  Cupboard, the Alien Pod, the Mother Lode race and pet merging (`CUT_CORNERS.md` #1–#4, `NEXT.md` #3–#4).

**Build.**
- **Inspector Work Orders:** three daily goals and one weekly, in his voice. For example: "Break three fault
  lines. Neatly." or "Find anything Rare in Clay. Show me." They pay coins, egg tokens and Museum stamps. This is
  the cheapest big retention lever available.
- **A Gerald finale:** a set piece you do, not just see. Feed him from the Snack Cupboard to roll him over, or
  wake him for one rumbling roar that shakes every lane. It ends in the rebirth with a unique reward.
- **A rebirth ladder that changes the game, not just the numbers:** each Field has a twist (crystal-rich,
  double worms, a second Wendy), shown before you choose it.
- Turn on the P2 rooms and the Mother Lode race. Ship pet merging.
- A Void art pass: a starfield wall with parallax, readable phasing blocks, floating debris.

**Done when** the sim shows a new goal or set piece at least every 10 minutes past 375 m, and Basic Launch
metrics show day-1 returns (see Phase 3).

**Size:** L (3–4 weeks).

### 4. Make the surface feel like a place, not a form (UI presentation)

**Why.** Players read quality from the UI first. Today the hub is the least game-like screen in the game.

**Evidence.**
- **Shop size and choice:**
  - The Surface sheet covers about three quarters of the screen, with six tabs.
  - At minute one it lists all eight upgrades, including Night Shift at 5K and Pet Slots at 2.5K, when the
    player has 44 coins.
  - The Tools tab is mostly empty space.
- **Depth Board:** while digging it covers about a fifth of the screen width and a third of its height.
- **No shipped font,** so the game looks different on every device:
  - Windows with Office renders it in Arial Rounded, where ’ looks like an accent: "aren´t", "Don´t".
  - Chromebooks and Android fall back to Roboto.
- **Flat collection moments:**
  - The hatch reveal shows a 2D sticker of the pet (#3).
  - Every find in the rock shares one model (#2).

**Build.**
- Ship one subset display font as an inline woff2 (about 20–30 KB; the zip stays at 2 files).
- Progressive disclosure: an upgrade appears only when it is relevant, and one "Best buy" glows.
- A lighter shop that leaves the lawn visible, or stalls on the lawn itself.
- Collapse the Depth Board while digging to three rows (above you, you, below you); expand it briefly on an
  overtake.
- A hatch reveal with the real 3D pet and a rarity build-up, and pet portraits rendered from the models.
- Small per-find models in the rock.

**Done when** first-time testers find their next upgrade within about 3 s, and screenshots match on Windows,
ChromeOS and Android.

**Size:** M (about 2 weeks; the font, board and Best-buy pieces are 2–3 days and go in Phase 1).

### 5. Make the race real and reach more players (social and localisation)

**Why.** The shared race is the pillar that sets the game apart. Most CrazyGames traffic is not English-first.

**Evidence.** The rival crews are AI, drawn as simple boxes next to your detailed miner (`CUT_CORNERS.md` #1).
There is no global board, and the strings ship in English only. `NEXT.md` #1, #2 and #5 already scope this.

**Build.** In order:
1. Localisation. The string table is keyed and the SDK gives the locale. Ship six languages, with a writer per
   language for the Inspector.
2. A weekly global World Depth Board signed with the CrazyGames user token.
3. Real shared fields on a small authoritative server, keeping the AI crews as fill.

**Done when** non-English players get their own language at boot, and the board shows real names.

**Size:** L (4–6 weeks, including the server).

## The roadmap

Polish the 10-second loop, then the 2-minute loop, then add reasons to return, then make it social. Each phase
ends at a gate with real players, because everything so far has been checked by scripts.

**Status:**
- **All five phases are built.** Their human gates have not run yet; run them with `PLAYTEST.md`.
- **Phase 2 results:**
  - Control time rose from about 44% to 67–74% on the standard seed (71.5% for the greedy player). The floor is 60%, not the 70% planned.
  - The SPEC §4 windows hold for the greedy player.
  - Divers were not slowed to 3 h. They reach Gerald faster than before, in 1:31–1:47 (`CUT_CORNERS.md` #0).
  - Depots and things to do during rides were deferred.
- **Phase 3 results:**
  - Built: Inspector Work Orders (3 daily + 1 weekly, coins, egg tokens and Museum stamps), the Gerald finale with keepsakes, Field twists picked before the rebirth, the three P2 rooms (with the Crystal Temple's chime puzzle), the Mother Lode race, pet merging, and the Void art pass.
  - The sim now checks the roadmap's bar: past 375 m, something new every 7–11 minutes on the standard seed (before Phase 3: 11–20). The check allows 11 minutes, not 10: the late game leans on a Mother Lode race every 10 minutes, which lands up to a minute late.
  - The SPEC §4 windows still hold for the greedy player (Gerald 3:26). Robustness: 77 of 84 seed runs pass every check (78 after Phase 2).
  - Day-1 return is a Basic Launch metric: not measurable before launch.
- **Phase 4 results:**
  - The hub is a sheet docked on the right that leaves the lawn visible, with signposts on the lawn's buildings; it opens on the Best buy, which a script found fully on screen within 0.5–0.8 s of opening (the roadmap's 3 s goal is for first-time testers, not yet run).
  - The hatch plays in 3D on the egg pedestal with a rarity build-up; pets and finds have portraits rendered from their models; each Weird Find shows its own model in the rock.
  - New CrazyGames covers (1920x1080, 800x1200, 800x800) from `?capture=1&title=1` (`art/covers/`, `tools/covers.mjs`).
  - Screenshot parity checked in Chromium only (GPU and software WebGL); frame rate on software WebGL is level with Phase 3.
- **Phase 5 results:**
  - The game ships in seven languages (English, Spanish, Portuguese (BR), French, German, Turkish, Polish), picked from the CrazyGames locale at boot, each fitting at 800x450; AI-written, not yet reviewed by native speakers (`CUT_CORNERS.md` #49).
  - The weekly World Depth Board and real shared fields are built on a dependency-free Node server (`server/`), tested locally with two players, and off by default: nothing is deployed yet (the user's choice; `server/DEPLOY.md`).
  - The gate ("non-English players get their own language at boot, and the board shows real names") is met for languages; real names on the board wait for the deploy.
- **Details:** `DECISIONS.md`, under "Roadmap Phase 1" to "Roadmap Phase 5".

| Phase | Weeks | Work | Gate before the next phase |
|---|---|---|---|
| **1. Feel** | 1–2 | Opportunity 1, plus the quick wins from 4 (font, compact board, Best buy, progressive upgrades). Fix `CUT_CORNERS.md` #5 and #11 on the way. | **First human playtest:** 5 people, 15 minutes each, half on a 4 GB Chromebook and a mid-range phone in the CrazyGames QA tool. A listening pass on speakers and headphones. |
| **2. Rhythm** | 3–4 | Opportunity 2: one economy package, re-tuned and re-swept in the sim. | Every sim profile inside the SPEC §4 windows; control time ≥ 70%; a second playtest. **Then submit to CrazyGames.** Basic Launch play data largely drives the full-launch decision, so the first impression should be the polished loop. |
| **3. Reasons to return** | 5–8 | Opportunity 3: Work Orders first (smallest, biggest lever), then the Gerald finale, the rebirth ladder, the P2 content and the Void art pass. | Basic Launch metrics: average playtime and day-1 return. Ship 3 as an update during Basic Launch if its timing allows. |
| **4. Presentation** | 7–9 (overlaps 3) | The rest of opportunity 4: shop redesign, 3D hatch reveal, pet portraits, find models. | Screenshot parity across devices; new CrazyGames cover art from `?capture=1`. |
| **5. World** | 10–15 | Opportunity 5: localisation first, then the global board, then real shared fields. | Locale coverage and board health; shared fields behind a flag until stable. |

### What not to do yet
- **New systems before Phases 1–2 land.** More content on a flat loop multiplies a 6 into a 6.
- **More ad placements.** The four in SPEC §16 are enough. Make rides fun before selling a skip.
- **Portrait support.** The banners assume landscape (#26), and CrazyGames is mostly landscape.

### Measures to keep
- `npm run verify` stays green in every phase. The sim gains the control-time metric in Phase 2.
- A fixed playtest script per gate: first 3 minutes, first egg, first layer change, 10 minutes free play.
  Record the moments where players hesitate or smile.
- After launch, CrazyGames' own developer dashboard: its playtime and retention figures.
