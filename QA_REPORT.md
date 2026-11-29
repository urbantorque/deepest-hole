# QA report: round 1

SPEC §0.2 Phase 3. This round merges the results of three independent QA passes:

- **Browser pass.** Ran the full `npm run verify`, played the FTUE twice with real input in headless Chromium, visited late content through the `__dh` hooks, and checked every screenshot.
- **COMPLIANCE.md walk.** Checked all 60 lines against the code, the SPEC and the current CrazyGames docs.
- **Writing review.** Read every string in `src/ui/i18n/en.ts`.

Duplicates are merged. Each finding lists its source IDs: `QA-*` (browser), `CW-*` (compliance) and `W-*` (writing). Paths are relative to the project root. Browser-run artifacts live in `.scratch/qa/` (logs, JSON and the `shots/` folder). The e2e artifacts are in `screenshots/`.

## Verdict

**Not ready to submit.** `npm run verify` passes every step, with zero page errors and 60/60 compliance lines. But the suite misses the problems that matter most to a new player:

- **One blocker.** The world every player digs has no ore in the spawn column from row 25 to row 78. A player who holds Space, as the game teaches, sells once at 0:45 and then waits about 5 minutes before the next purchase. The pacing sim cannot see this because it builds its own world.
- **Four more first-session problems:**
  - The "dig sideways" hint leads players off the guaranteed column.
  - The Buried Room loot (the camp chest and the egg) is skipped by players who hold Space.
  - A dig press while arriving at the surface throws away the trip's sale.
  - The Inspector's first-dig line comes about 20 s late in roughly 30% of sessions.
- **Five CrazyGames ad and UI rule breaches a reviewer could fail us on:**
  - In Basic Launch, rewarded buttons are shown but every request fails.
  - A rewarded button appears on the return card over live gameplay.
  - The coin twin is greyed next to a bright ad button.
  - Some text is about 10 px at 800×450.
  - A 12 s ad watchdog unblocks the game before the ad ends.

**COMPLIANCE.md overstates the build.** One P0 line is false (L27), six are partial and three docs rules are missing. If L27 were marked honestly, `npm run compliance` and `verify` would fail, so the §0.4 definition of done is not met.

**The writing is strong.** It is in voice and breaks no hard rules: no ads, brands or PEGI issues, and every line fits its word limit. About 75 strings are flagged for being flat, contradictory or repeated, and each has a rewrite below.

**Suggested fix order for Phase 4:**
1. R1-01 to R1-04 (first-session loop).
2. R1-06 to R1-10 (ad compliance) together with a corrected COMPLIANCE.md.
3. R1-05 and R1-12 (Inspector queue).
4. Everything else.

### Root causes worth fixing once

1. **The sim does not use the real generator.**
   - `tools/sim.ts` models ore from `BALANCE` instead of calling `generateCell` (CUT_CORNERS_LANES.md, Lane C).
   - Its player digs sideways to every visible ore.
   - The e2e FTUE test ends after the first sell.
   - So nothing tests the second trip of a hold-Space player (R1-01, R1-02, R1-03).
2. **The Inspector queue holds milestone lines up to 20 s.** This makes the first-dig line late (R1-05), one-off find lines arrive after their card has gone (R1-12), and depth lines play at the wrong depth (R1-05).
3. **Rewarded-button visibility is per error, not per session or screen.** This causes R1-06, R1-07, R1-08, R1-10 and R1-19.
4. **Small-screen layout is only screenshot-checked in default states.** The return card, certificate cards, hints and the hub X are not covered at 800×450 or 1080×607, and they shrink or collide there (R1-09, R1-13, R1-17, R1-18).

---

## §20 verification (as reported by the browser pass)

`NODE_OPTIONS=--max-old-space-size=2048 npm run verify`. Log: `.scratch/qa/verify.log`. Result: **VERIFY: ALL STEPS PASSED** (exit 0).

| # | Step | Result | Detail |
|---|---|---|---|
| 1 | typecheck | PASS | 0 errors, 0.7 s |
| 2 | unit tests | PASS | 34 files, 462/462 tests, 5.7 s |
| 3 | sim | PASS | All 8 pacing rows pass (table below), 1.1 s. **Caveat:** the sim does not use the real world generator, see R1-01. |
| 4a | build | PASS | `dist/index.html` 1.12 kB, `dist/assets/index-*.js` 1,031.61 kB |
| 4b | size | PASS | 1008.5 KB in 2 files (budget 3072 KB, 30 files) |
| 5 | e2e | PASS | 10/10 tests in 4.3 min (259.8 s), 1 worker |
| 6 | compliance | PASS | 60 items: 60 ✅, 0 ❌. **Caveat:** the walk found L27 false and 6 lines partial; see "COMPLIANCE.md walk". |
| 7 | package | PASS | `deepest-hole-crazygames.zip`, 2 files, 298.4 KB |

Errors across all browser runs: 0 page errors. The only console error is the blocked `sdk.crazygames.com` request, which is intended. The warnings are the SwiftShader fallback and "GPU stall due to ReadPixels", both headless-only.

### e2e tests (`e2e/game.spec.ts`)

| # | Test | Result | Output |
|---|---|---|---|
| 1 | boots with zero uncaught errors and a non-blank canvas | ok (2.8 s) | canvas luminance variance 2652.7 |
| 2 | FTUE: dig 20 s, ride up, grade, sell, buy Pickaxe, reload restores | ok (35.3 s) | after 20 s: depth 22 m, backpack 9, Rubber Duck found, lines `insp.firstDig.0`, `insp.find.rubberDuck`; coins after first sell 43 |
| 3 | offline 3 h: return card shows capped offline earnings | ok (3.1 s) | 324 coins, matching the expected 324 for a 2 h cap |
| 4 | every ad call errors: game continues, no reward, no dead buttons | ok (15.9 s) | Asserts only after the first error. Before it, the dead buttons are visible (R1-06). |
| 5 | touch emulation at 800x450: hold-to-dig works | ok (5.8 s) | 4 blocks broken, depth 4 |
| 6 | Worm Migration: Wendy crosses and tunnels through your lane | ok (12.2 s) | row 34 masks 111011111 / 111111111 |
| 7 | every layer and Gerald: screenshots | ok (23.1 s) | render stats below |
| 8 | screenshots at every SPEC §15 size | ok (2.2 min) | `screenshots/size-*.png` |
| 9 | capture mode hero shot (?capture=1) | ok (6.3 s) | `screenshots/capture-hero.png` |
| 10 | perf probe: 4x CPU throttle, 10 s digging in Stone with fault chains | ok (16.8 s) | perf numbers below |

### Sim milestone table (verify run)

| Milestone | Time | Target | Result |
|---|---|---|---|
| First sell | 0:46 | 0:45–1:30 | PASS |
| First upgrade | 0:46 | ≤ 2:00 | PASS |
| First egg | 5:32 | 4:00–8:00 | PASS |
| 75 m (Stone) | 8:35 | 8:00–15:00 | PASS |
| 175 m (Basalt) | 27:52 | 25:00–45:00 | PASS |
| 375 m (Crystal) | 1:01:54 | 1:00:00–1:40:00 | PASS |
| 1000 m (Gerald) | 3:19:00 | 3:00:00–5:00:00 | PASS |
| Max gap between purchases (1st hour) | 3:32 | ≤ 4:00 | PASS |

The sim ended at 3:31:48 of play: depth 1053 m, 71 trips, 154 purchases, 33.4M coins earned.

For comparison, real input on the shipped world (run 2, `.scratch/qa/ft2.log`) reached Stone at about 1:55, not 8:35. Its purchase gap was about 0:56 to about 6:09 (5:10), not 3:32. See R1-01.

### Performance

**e2e perf probe, this round** (4× CPU throttle, headless; `verify.log:124`):

| Metric | Value |
|---|---|
| Frames | 212 in about 10 s |
| JS update | avg 0.84 ms, p95 4.50 ms |
| Render call | avg 2.12 ms, p95 7.00 ms |
| Total | avg 2.96 ms, p95 10.10 ms |

The soft gate (average < 8 ms) passes. The p95 exceeds the §18 limit of 4 ms (R1-11).

**Earlier runs of the same probe:**
- `.scratch/verify1.log:124`: JS update avg 1.73 ms, p95 4.40 ms; total avg 6.57 ms, p95 11.10 ms.
- `.scratch/e2e1.log:26`: JS update avg 1.81 ms, p95 5.20 ms; total avg 6.47 ms, p95 11.60 ms.

**Render stats from the e2e layer pass:**

| Shot | Draw calls | Triangles |
|---|---|---|
| Topsoil | 14 | 34,096 |
| Clay | 15 | 44,146 |
| Stone | 15 | 52,238 |
| Basalt | 15 | 42,727 |
| Crystal | 13 | 45,368 |
| Magma | 13 | 43,894 |
| Gerald | 16 | 39,166 |
| Void | 12 | 40,374 |

All are well under the limits of 150 draw calls and 150k triangles. The highest values seen across all runs were 17 draw calls and 52,550 triangles.

**Real-input frame recorder** (no throttle, headless SwiftShader, laptop under other load):
- JS update: avg 0.14–0.25 ms, p95 0.4–0.7 ms, **max 25.3 ms**, with spikes at discovery moments (R1-11).
- Render call: avg 0.6–0.9 ms.
- rAF interval: avg 51–54 ms at 1280×720 and 20–27 ms at 800×450. These are GPU-bound in headless mode and do not reflect real frame rate.

**Bundle:** `dist` is 2 files, 1008.5 KB. The zip is 298.4 KB.

---

## Findings, ranked by player impact

Within each severity level, FTUE issues come first, then CrazyGames-approval issues, then the rest.

| ID | Severity | Area | Title | Source |
|---|---|---|---|---|
| R1-01 | Blocker | FTUE / world generation | Spawn column has no ore from row 25 to 78; core loop stalls about 5 min after the first sell | QA-01 |
| R1-02 | Major | FTUE hints | "Dig sideways" hint at 2 m pulls players off the guaranteed column; duck missed, no sell in 6.5 min | QA-02 |
| R1-03 | Major | FTUE / Buried Rooms | Miner's Camp chest and Dino Nest egg skipped by a hold-Space player; Inspector still says the egg was found | QA-03 |
| R1-04 | Major | FTUE / surface flow | Dig input live between lift arrival and hub: new shaft, lost sale, Ride down goes to the wrong shaft | QA-04 |
| R1-05 | Major | FTUE / Inspector timing | First-dig line about 20 s late when booted mid-event (about 30% of boots); depth and room lines arrive at the wrong time | CW-04, QA-05 |
| R1-06 | Major | CrazyGames / Basic Launch | Rewarded buttons shown in Basic Launch although every request fails; they come back dead every 10 min | CW-01 |
| R1-07 | Major | CrazyGames / rewarded placement | Return card's "Watch ad: x2" shows over live gameplay | CW-02 |
| R1-08 | Major | CrazyGames / rewarded styling | Coin twin turns grey when unaffordable; the pair is not identical | CW-06, QA-11 |
| R1-09 | Major | CrazyGames / legibility | Text drops to about 10 px at 800×450 (return card, board badges) | CW-03 |
| R1-10 | Major | CrazyGames / ad flow | 12 s ad-start watchdog unblocks the game before `adFinished`/`adError`; late callbacks ignored | CW-05 |
| R1-11 | Major | Performance | JS update p95 over 4 ms under throttle; 13–25 ms spikes at discovery moments; COMPLIANCE.md cites only the average | CW-07, QA-09 |
| R1-12 | Major | Writing / FTUE | 13 one-off find lines don't name the find and often arrive after the card has closed | W-02 |
| R1-13 | Minor | FTUE / UI overlap | Bubble covers the first mechanic hint; float hint over the Void hint; egg pill over a price button | QA-06 |
| R1-14 | Minor | FTUE / writing | First idle line tells a new player their pets are working when they have none | W-05 |
| R1-15 | Minor | FTUE / writing | Only 4 grade verdicts per letter; B and C repeat within minutes | W-13 |
| R1-16 | Minor | FTUE / writing | Miner's Camp line explains the note's joke; rowboat line steals the note's punchline | W-08 |
| R1-17 | Minor | UI / miner visibility | Rumble prompt, ride overlay and Gerald framing hide the miner | QA-07 |
| R1-18 | Minor | CrazyGames / mobile layout | Certificate cards cover ▶ and ▲ at 800×450; bubble over board at 1080×607; hub X overlaps | QA-08 |
| R1-19 | Minor | CrazyGames / adblock | Adblock hide notice doesn't say why video rewards are unavailable | CW-08 |
| R1-20 | Minor | Cover art | Rival lift cables drawn across Gerald's face; hero shot shows little pet or face | QA-13 |
| R1-21 | Minor | i18n | A few player-visible strings live outside en.ts ("BOTTOM", badges, "YO") | CW-09 |
| R1-22 | Minor | Writing / hints | "Hold up to float" reads as "wait"; touch players see it too | W-06 |
| R1-23 | Minor | Writing / hints | Crystal combo hint "in a row" is ambiguous and omits the 4 s window | W-07 |
| R1-24 | Minor | Rivals / retention | Rivals jump to 178–332 m during a 3 h absence while the player is at 0 m | QA-10 |
| R1-25 | Minor | Depth Board | Crew names truncated at every resolution | QA-12 |
| R1-26 | Minor | Writing | 10 one-off find lines repeat their own card's joke | W-04 |
| R1-27 | Minor | Writing | Generic find lines (duplicates only) promise a plinth while the card says "+coins" | W-03 |
| R1-28 | Minor | Writing | `insp.rareOre.4` says "Rare ore!" on Legendary+ drops; contradicts the toast | W-01 |
| R1-29 | Minor | Writing / return card | "Nice" button under "crews passed you"; crew list has no "and" | W-09 |
| R1-30 | Minor | Economy | Void Egg costs 900M against the sim's 33.4M lifetime earnings | QA-14 |
| R1-31 | Minor | Writing | "Your pickaxe is glowing" in Magma; frost rocks have five names | W-10 |
| R1-32 | Minor | Writing | `insp.layer.void.0` (lunch) and `insp.hatch.3` confuse or don't parse | W-11 |
| R1-33 | Minor | Writing | `insp.mech.gas.1` reuses the Wendy "Mostly" joke; "Mostly" appears 7 times | W-12 |
| R1-34 | Minor | Writing | Worm and crystal payoff lines re-explain the rule | W-14 |
| R1-35 | Polish | FTUE / noise | Six overtake toasts in the first 45 s; cards hidden behind the hub | QA-16 |
| R1-36 | Polish | FTUE / input copy | Desktop players told to "Tap"; first desktop hint has no verb | W-18 |
| R1-37 | Polish | CrazyGames guideline | Esc closes panels but also exits fullscreen on CrazyGames | CW-11 |
| R1-38 | Polish | CrazyGames / gameplay pairing | Hiding the tab during the rebirth cinematic sends `gameplayStart` | CW-10 |
| R1-39 | Polish | Test evidence | Integration pairing test never opens a real panel, ad or cinematic | CW-12 |
| R1-40 | Polish | Copy / labels | "32 of ore at stake" has no unit; certificate and upgrade names clipped | QA-15 |
| R1-41 | Polish | Writing | "waiting ages" ×3, "Somewhere," ×5; egg line repeats the toast | W-15 |
| R1-42 | Polish | Writing | Small verbal tics ("sit down" ×2, "mind … mind you", "professional" ×3) | W-16 |
| R1-43 | Polish | Writing | `insp.find.penguinBowTie` is flat | W-17 |
| R1-44 | Polish | Writing / UI | Labels that puzzle a 10-year-old ("Tune it up", "PHASED", …) | W-19 |
| R1-45 | Polish | Writing / UI | One concept, two labels ("Best"/"Record"); "2x" vs "x2"; header case | W-20 |

**Severity changes:**
- **Merged findings with conflicting severities.** R1-05, R1-08 and R1-11 take the higher of the two ratings. Each touches a P0 COMPLIANCE.md line that is marked ✅ but is only partly true.
- **Downgraded writing findings.** R1-27 and R1-28 were rated major by the writing review. They are ranked minor here:
  - R1-27 plays only after a rebirth.
  - R1-28 is one variant of one line.
  - Neither affects a new player or approval.

### Blocker

#### R1-01 · Spawn column has no ore from row 25 to 78; the core loop stalls about 5 min after the first sell (QA-01)

**What happens:**
- Field 1 is generated from the one global seed, so every player digs it.
- It has no ore in the spawn column (x = 25) from row 25 to row 78, directly below the guaranteed FTUE rows.
- A player who holds Space, as the game teaches, gets a great first trip and then an almost empty second trip.
- No "Backpack full: ride up!" moment comes, so there is no sell and no upgrade for about 5 minutes. This is exactly where the first-session funnel is decided.

**Evidence:**
- `.scratch/qa/orecount.ts` over `generateCell(fieldSeed(1))`:
  - Column x25: 0/35 ore in rows 40–74 and 1/45 in rows 75–119.
  - Lane columns x23–27: 7/175 ore in rows 40–74, which is 4% against the 8% target.
- `orestat.ts`: column 25 averages 8.2% over the whole depth. This is bad luck on the single seed, but every player digs that seed.
- Real-input run 2 (`.scratch/qa/ft2.log`):
  - First sell 0:45 at 25 m, Pickaxe 0:49, Lamp 0:56.
  - Ride down to 25 m, then 0/10 ore until 68 m (1:45) and 3/10 at 127 m (4:10). Full only at 150 m (5:15).
  - Next purchase at about 6:09, a gap of about 5:10 against the SPEC §4 limit of 4:00.
  - Stone reached at about 1:55, against the sim's 8:35.
  - Screenshots `shots/ft2-25-dig.png`, `ft2-30-dig.png`, `ft2-53-dig.png` show the backpack at 0–3/10.
- Run 1 (`.scratch/qa/ftue.log`): the backpack sat at 7/10 from 0:48 (25 m) to 3:20 (77 m).

**Why the suite passes:**
- `tools/sim.ts` builds its own world from `BALANCE` instead of calling `generateCell` (CUT_CORNERS_LANES.md, Lane C), and its player digs sideways to every visible ore.
- The e2e FTUE test stops after the first sell.

**Fix:**
1. Guarantee a minimum ore density in the lane below the FTUE rows. Either extend `BALANCE.ftue.spawnColumnOreRows` through Clay and Stone, or enforce at least 1 ore per 3–4 rows per lane column in `src/world/generation.ts`.
2. Switch `tools/sim.ts` to `generateCell`, add a "hold Space only" player profile, and re-tune.
3. Add an e2e test that holds Space for 3 minutes and asserts at least 2 sells.

### Major

#### R1-02 · "Dig sideways" hint at 2 m pulls new players off the guaranteed column (QA-02)

**What happens:**
- At 2 m the hint "Gems in the walls: dig sideways (A/D)" appears (`src/ui/logic/ftue.ts:118`).
- Following it moves the miner into column 26. Holding Space then digs past the Rubber Duck at (25, row 6), which is lost for that trip.
- Together with R1-01, the player never fills the backpack, sells or buys in the first 6.5 minutes.

**Evidence:**
- Run 1 (`.scratch/qa/ftue.log`): the hint showed at 11.8 s (depth 2); holding D for about 1.2 s broke the gem and walked into column 26.
- `shots/ftue-07-ui-change.png` shows the duck glowing one row above the miner at 8 m.
- End state (`ftue.json`): finds = 1 (Old Phone only), firstSell = null, firstBuy = null, backpack 8/10 after 386 s.
- Run 2, which never pressed A or D: duck at 0:14, full backpack at 0:31.

**Fix:**
- Show the sideways hint only after the first sell, or below row 24.
- Or mirror the FTUE guarantees into columns 24 and 26, so the duck and starter ore are collected after a sideways step too.

#### R1-03 · Miner's Camp chest and Dino Nest egg skipped by a hold-Space player; Inspector still says the egg was found (QA-03)

**What happens:**
- The room templates put the loot beside the centre column: the camp chest at x = 27 (`src/content/rooms.ts:43`) and the nest egg at x = 24 (`rooms.ts:59`).
- The player falls through column 25 and digs through the room floor in about 1 s.
- The "first big discovery" (SPEC §13) and the "guaranteed Fossil Egg" (§10.3) give nothing to the most common play style, and nothing on screen points at the loot.

**Evidence:**
- Run 2: Miner's Camp discovered at 1:20. Coins stayed at 2 until a pot burst at 51 m, so there was no chest payout (`ft2.log`, `ft2.json`).
- Dino Nest discovered at 4:01. Final state: eggs = 0, pets = 0.
- The Inspector still said `insp.room.dinoNest.0` (en.ts:193): "A nest! There’s an egg. Congratulations, I think you’re a parent."
- `shots/ft2-54-ui-change.png` shows the egg still on the nest floor above the miner.
- Camp overviews: `shots/ft2-27-room.png`, `ftue-22-room.png`.

**Fix:**
- Auto-collect room loot on discovery, or place the chest and egg in the entry column.
- Alternatively, show a bouncing "Open the chest" / "Grab the egg" pointer and pause dig-down while the room card is up.
- Make the nest line conditional on the egg being collected.

#### R1-04 · Dig input stays live between lift arrival and the hub (QA-04)

**What happens:**
- A dig press in the roughly 1.5 s between reaching the surface and the shop opening starts a new shaft at the sell-stand column, with the backpack still full. The hub never opens and the sale is lost.
- "Ride down" then returns to the new shallow shaft instead of the deep one. This happens because it uses the last lift-call point (`src/player/controller.ts:397–415`, `510–511`; DECISIONS "Return point"), not the deepest point that SPEC §5 asks for.

**Evidence** (run 2, `ft2.log`, 344–395 s):
- The player rode up from 150 m with 10/10 ore and pressed Space at arrival.
- `shots/ft2-66-ui-change.png` shows the "A" grade stamp with the miner already at 1 m in a new shaft (checked during synthesis).
- At 7 m "Backpack full" fired again, followed by a second grade "D" (`ft2-70`).
- After selling, "Ride down" went to 7 m (`ft2-75-riding.png`: HUD 7 m, Best 150 m). The 150 m shaft is orphaned in `ft2-84-end.png`.
- Holding Space continuously through the ride does not trigger this (`probe3.mjs`). A press 1.2 s after arrival was absorbed because the hub had opened (probe2 C).

**Fix:**
- Block dig-down on the lawn from lift arrival until the hub opens or closes, or while the backpack is not empty.
- Make "Ride down" go to the deepest open cell of the field, or to the deeper of the lift-call point and the record shaft.

#### R1-05 · Inspector's first-dig line about 20 s late when booted mid-event; depth and room lines mistimed (CW-04, QA-05)

**What happens:**
- Events run for the first 90 s of every 300 s slot, so about 30% of fresh boots start mid-event, and the Inspector announces that event at boot.
- The 20 s gap then applies to every line, including milestones (`src/characters/inspector.ts:180`; DECISIONS Lane F, "strict for every line").
- As a result the SPEC §13 beat "first-dig line fires on the first break" fails, and the first line a new player hears is about an event that means nothing to them yet.
- COMPLIANCE.md L12 is marked ✅.

**Evidence:**
- Code:
  - `inspector.ts:446` speaks on `event:start`.
  - `inspector.ts:327–329` only queues firstDig while the gap runs.
- Logs and screenshots:
  - `.scratch/verify1.log:103`: lines `insp.event.crystalRain.0,insp.firstDig.0`.
  - Browser run 1: first break at 9.1 s, first-dig line at 21.4 s (`ftue.json`). `late.json` shows 22.3 s. A boot with no event got the line at 7.7 s (`ft2.json`).
  - The boot screen stacks the event banner, the dig hint and the bubble within the first second (`shots/ftue-01-boot-0s.png`).
  - "Ten metres. My nan’s garden has deeper bits." played with the HUD at 23 m (`shots/ftue-12-ui-change.png`, 43.2 s). It never played in run 2.
  - The camp line played 16–17 s after the room, with the camp off-screen (`ftue-25-ui-change.png`).

**Fix:**
- Let firstDig skip the 20 s gap, and don't voice event-start lines in a fresh hole before the first dig.
- Drop depth-specific milestone lines once the player is more than about 5 m past the trigger depth, and shorten the TTL for room lines.
- Add an integration test that boots inside a Gold Rush slot and asserts that the first spoken key on the first break is `insp.firstDig.0`.

#### R1-06 · In Basic Launch, rewarded buttons are shown although every request fails, and they come back dead every 10 min (CW-01)

**What happens:**
- In Basic Launch (ads disabled), the 2× Ore "Watch ad" offer (first hub visit, about 1 min in) and the return card's "Watch ad: x2" are visible.
- The first tap fails with "No ad available right now". The buttons then hide for 10 minutes and come back to fail again.
- The CrazyGames requirements for Basic Launch say: "There should not be rewarded ad buttons without effect."
- Basic Launch is the first review stage for every new game, so this is a direct approval risk.

**Evidence:**
- `src/platform/ads.ts:239–242` (`failInner`) treats every error code, including `adsDisabled`, as a 600 s hide.
- `ads.ts:109–116` (`isHidden`) shows the buttons again when the hide expires.
- `tests/integration.test.ts:118`, inside the "Basic Launch" test, asserts `rewardedVisible('oreBoost')` is `true` before any error.
- `src/platform/mock.ts:76` defaults to `adsDisabled`.
- The e2e test "every ad call errors … no dead buttons" only asserts after the first error.

**Fix:**
- Treat the error code `adsDisabled` as session-wide: an in-memory flag that hides every rewarded button for the rest of the page session, keeping the coin twins.
- Check the SDK docs for a way to detect disabled ads up front, and hide the buttons from boot if one exists.
- Add a test: after one `adsDisabled` error, `rewardedVisible()` stays false after advancing the clock 11 minutes.

#### R1-07 · The return card's "Watch ad: x2" rewarded button appears over live gameplay (CW-02)

**What happens:**
- The return card is non-blocking (`src/ui/logic/core.ts:81` `FULL_PANELS = ['hub','caveIn','hatch']`; DECISIONS Lane D).
- So the ×2 rewarded button (`src/ui/panels/returnCard.ts:123`) shows while the simulation runs. The player can even boot underground at the lift-call point.
- The CrazyGames ad requirements say: "The request button must not appear on an active gameplay screen" and "Rewarded ad request buttons must not appear during gameplay."
- No COMPLIANCE.md line covers this rule.
- The Skip ride offer also shows during the lift ride. The player has no control then, so the risk there is lower.

**Evidence:** `screenshots/return-card.png` (checked during synthesis) shows "Collect" and "Watch ad: x2" next to:
- the live lawn;
- the "HERE COMES WENDY" event banner;
- moving rival lifts;
- an Inspector bubble.

**Fix:**
- Show the return card as a short blocking welcome panel at boot (`gameplay.block('panel:return')`), with Collect and ×2 at identical size and either one closing it.
- Or offer ×2 only from the surface hub and keep the slide-in coin-only.
- Add the rule to COMPLIANCE.md and record the decision in DECISIONS.md. SPEC §16 says to follow the docs where they differ from SPEC §7.

#### R1-08 · The coin twin of a rewarded button turns grey when unaffordable (CW-06, QA-11)

**What happens:**
- The pair matches in size but not in colour.
- When the player can't afford the coin option, it is restyled to look disabled next to a bright cream "Watch ad" button, which steers players to the ad.
- The CrazyGames ad requirements say the "continue without watching" option "should be the same size, font, color, etc."
- The 2× Ore coin price is max(25, about 5 min of earnings) (`src/economy/economy.ts:252–255`), so the twin is often unaffordable. In the hub it is the offer's only non-ad option.

**Evidence:**
- `src/ui/styles.ts:47`: `.dh-btn.is-poor{background:#9c8d7c;…}`.
- The `is-poor` class is applied in `src/ui/hub.ts:152` and `345` (2× Ore) and in `src/ui/panels/caveIn.ts:59` and `90` ("Pay X: keep backpack"); the `caveIn.ts:59` flag was confirmed by grep.
- Screenshots: `screenshots/hub.png`, `size-1920x1080-hub.png`, `.scratch/qa/shots/ft2-18-after-sell.png`.
- The browser pass found the cave-in pair identical only because Pay was affordable in that run.

**Fix:**
- Keep both twins in the same colour state, and show unaffordability with red cost text, a "need X more" line or a lock badge.
- In the hub, consider an explicit same-style "No thanks" next to the ad.

#### R1-09 · Text drops to about 10 px at 800×450; the COMPLIANCE.md claim "no text below ~12 px" is false (CW-03)

**What happens:**
- The CrazyGames gameplay requirement asks for text that is legible at DPR 1.
- At 800×450 the root size is 13.2 px (`src/ui/styles.ts:16`), and `is-short` applies below 560 px height (`src/ui/ui.ts:233`). The derived sizes are:

| Element | Rule | Size |
|---|---|---|
| Return card buttons | `.is-short .dh-return{font-size:.8em}` (`styles.ts:303`) | 10.6 px |
| `.dh-notice` | `styles.ts:301` | 9.7 px |
| `.dh-return__passed` | | 10.0 px |
| Board crew badges | `.dh-badge` .78em inside `.dh-brow` .95em (`styles.ts:93–99`) | 9.8 px |
| `.dh-brow__reb` | | 11.5 px |

- The welcome-back card with its rewarded and coin buttons is the first thing a returning mobile player reads.

**Evidence:** the CSS above. No 800×450 return-card screenshot exists; `screenshots/return-card.png` is 1280×720. COMPLIANCE.md L27 is marked ✅.

**Fix:**
- Remove the `.is-short .dh-return` shrink: shorten the copy or let the card scroll instead.
- Raise `.dh-badge` to at least .92em.
- Add an 800×450 return-card shot to the e2e size pass, and correct L27.

#### R1-10 · A 12 s ad-start watchdog unblocks the game before `adFinished`/`adError` (CW-05)

**What happens:** on a slow ad fill (over 12 s):
- the request is treated as failed;
- the spinner goes away;
- `gameplay.unblock('ad')` sends `gameplayStart`;
- rewarded buttons hide for 10 min.

The SDK's late `adStarted` and `adFinished` are then dropped. So the ad plays over a running, unmuted game, and a fully watched rewarded ad pays nothing. The docs say: "Keep the UI blocked until either `adFinished` or `adError` fires." This was found by reading the code and was not reproduced, because the trigger depends on the network.

**Evidence:**
- `src/config/balance.ts:319` `startWatchdogS: 12`.
- `src/platform/ads.ts:151–158` (`armWatchdog` → `fail('timeout')`) and `161–175` (`end`/`release`).
- `ads.ts:270`, `278`: `if (my !== token || !busy) return;`.
- DECISIONS.md Lane E: "Late callbacks are ignored."
- COMPLIANCE.md L44 is marked ✅.

**Fix:**
- Don't resolve on a start timeout; keep the spinner until `adFinished` or `adError`. If a safety net is needed, make it much longer (about 60 s).
- Honour a late `adStarted` (re-block and mute) and a late rewarded `adFinished` (grant the reward) for the same request token.

#### R1-11 · JS frame budget: p95 above 4 ms under throttle, 13–25 ms spikes at discovery moments (CW-07, QA-09)

**What happens:**
- SPEC §18 sets ≤ 4 ms of JS update per frame. COMPLIANCE.md L73 cites only the average (1.8 ms).
- Under 4× throttle the p95 is 4.40–5.20 ms in every probe run.
- The probe counts only simulation steps (`loop.stats.lastUpdateMs`; `src/main.ts:110`, `src/core/loop.ts:58–69`). All other per-frame JS runs in the render hook and is reported as "render-call": chunk sampling and meshing, `ui.update`, `characters.update`, `rivals.frame` and three.js submission.
- With no throttle at all, real play showed spikes at reward moments. On the low-end Chromebook target that becomes a visible hitch exactly when a find card or room reveal appears.

**Evidence:**
- Probe p95: `verify.log:124` 4.50 ms, `.scratch/verify1.log:124` 4.40 ms, `.scratch/e2e1.log:26` 5.20 ms.
- Run 2 long-frame log (`ft2.json`), JS update spikes:
  - 13.3 ms at the Rubber Duck find (13.7 s);
  - 18.3 ms at the Old Phone (79.3 s);
  - 20.7 ms at the Dino Nest (241.0 s);
  - 25.3 ms at 143 m in Stone.
- Steady state is 0.15 ms avg and 0.4 ms p95.
- The spikes are intermittent: run 1 hit the same Old Phone and camp events with a 5.3 ms max. The laptop was also under other load.
- `save()` costs 0.1–0.5 ms, so saving is not the cause.

**Fix:**
- Profile a find and a room discovery under 4× throttle.
- Pre-build card DOM and plinth meshes, and pre-warm room-light and prop materials at boot (`renderer.compile`).
- Split urgent full-chunk sampling across 2 frames when the camera is not at the chunk edge.
- Report p95 and total per-frame JS, excluding the GPU wait, in COMPLIANCE.md L73.

#### R1-12 · 13 one-off find lines don't name the find and often arrive after the card has closed (W-02)

**What happens:**
- The find card shows for 4.4 s (`src/ui/panels/cards.ts:103`), but one-off lines queue behind the 20 s gap (`src/characters/inspector.ts:262–268`; `minGapS` 20, `milestoneTtlS` 30). They can arrive up to 20 s late, after the card has gone.
- Lines with no subject then read as nonsense mid-dig: "It’s not wrong. Drink some water." or "Pending. Same as my holiday request."
- The Old Phone was found at 1:19 in run 2, so this happens in the first session.

**Evidence:**
- `insp.find.halfSandwich` (en.ts:274), `oldPhone` (276), `bowlingBall` (294), `ancientComplaint` (298), `crystalBall` (302), `discoBall` (303), `thermometer` (304), `alarmClock` (307), `universeApplication` (310).
- `tinyDoor`, `cavePainting` and `fireExtinguisher` have the same problem and are covered in R1-26.

**Fix:** name the object in each line; the rewrites are in the Writing section. Optionally, let find one-offs speak at once while the card is visible (the same root cause as R1-05).

### Minor

#### R1-13 · Hints and bubbles collide (QA-06)

**What happens:**
1. On the first break (1 m), the surface Inspector bubble covers "Worms! Break one for a dig-speed boost." It is the first mechanic tip, and a 402×21 px area overlaps at 1920 (`shots/ft2-04-ui-change.png`, `hd-02-after-hold-click.png`; `src/ui/styles.ts:145` vs `:246`).
2. At Gerald's cavern, "Hold ↑ to float" sits on top of "Low gravity. Hold up to float." Both are unreadable and say the same thing (`shots/late-15-layer-gerald.png`, `hd-15`).
3. The "You can afford an egg!" pill overlaps the Backpack upgrade's 150-coin button (`shots/ft2-73-after-sell.png`).

**Fix:**
- Queue the mechanic hint until the surface bubble ends, or move the bubble.
- Suppress the desktop float hint while the Void hint shows.
- Anchor the egg pill inside the tab strip.

#### R1-14 · The first idle line mentions pets a new player doesn't have (W-05)

**What happens:** `insp.idle.0` (en.ts:263) says "Holes don’t dig themselves. Well. Your pets are having a go." It is always said first, because `pick()` gives variant 0 first and `preferredVariant()` special-cases only firstDig. Idle fires after 60 s without input, and the first egg typically comes at 4–8 min.

**Fix:** while no pets are equipped, return another idle variant from `preferredVariant()`, or add a pet-free alternative (see Writing).

#### R1-15 · Only 4 verdicts per grade letter; B and C repeat within minutes (W-13)

**What happens:** `GRADE_VARIANTS = 4` (`src/content/inspector.ts:90`), and a verdict shows on every surface return. Early trips are short and mostly B or C, so the most frequent character moment repeats within the first 15 minutes (en.ts:320–327).

**Fix:** add 3–4 lines each to C and B (see Writing), and raise `GRADE_VARIANTS` or make it per letter.

#### R1-16 · The Miner's Camp line explains the note's joke; the rowboat line steals the note's punchline (W-08)

**What happens:**
- `insp.room.minersCamp.0` (en.ts:189) explains "Gone for lunch. Back soon. 1962." while the note is on screen for 5.5 s. This is the first big discovery of the FTUE.
- `insp.room.rowboat.0` (en.ts:197) gives away the one-word note "How?".

**Fix:** see Writing.

#### R1-17 · Rumble prompt, ride overlay and Gerald framing hide the miner (QA-07)

**What happens:**
1. "RUMBLE! RIDE UP!" (`src/ui/styles.ts:191`, top 34%) covers the miner during the 3 s escape window (`shots/late-32-rumble-0.5s.png`, `ftue-65-rumble.png`).
2. The ride overlay (`styles.ts:307`) covers the cage and the miner on arrival (`shots/ft2-14-riding.png`, `ftue-68-end.png`).
3. At the 800×450 Gerald reveal, the miner sits behind the BACKPACK plaque, so Gerald's scale reference is lost (`shots/touch800-14-layer-gerald.png`). At 1280 the miner sits at the bottom edge (`late-15`).
4. Lesser cases:
   - During Wendy's pan the miner leaves the screen, which is by design (`late-22-wendy-1800.png`).
   - The overtake toast covers the miner (`screenshots/wendy.png`).

**Fix:**
- Anchor the rumble prompt to the lift button or the top of the screen.
- Move the ride overlay to the bottom-centre slot.
- Frame the miner above the HUD safe area when the camera focuses on Gerald.

#### R1-18 · Mobile and tablet collisions (QA-08)

**What happens:**
1. At 1080×607, the Inspector bubble covers row 8 of the expanded Depth Board (`screenshots/size-1080x607-underground.png`).
2. At 800×450 touch, Hole Certificate cards overlap the ▶ button and cover the ▲ float button completely:
   - `shots/touch800-06-layer-stone.png`: 68×25 px over ▶.
   - `touch800-14-layer-gerald.png`: 68×68 px over ▲ and 68×33 px over ▶.
   - The cards have `pointer-events:auto` (`styles.ts:274`), so taps there are probably captured.
   - Ordinary find cards don't reach ▶ (probe2 B).
3. The 800×450 hub close X overlaps the Rebirth tab (`shots/touch800-36-eggs-tab.png`).
4. The 1080×607 hub X overlaps the sound toggle (`screenshots/size-1080x607-hub.png`).
5. Overtake toasts overlap the hub header at 800×450 (`screenshots/size-800x450-hub.png`).

This bears on COMPLIANCE.md L26 (layout at all six sizes).

**Fix:**
- On touch, keep `.dh-cards` clear of the bottom 110 px and of ▲, or move the cards top-right under the lift button.
- Offset the bubble below the board on tablet, and reserve space for the hub X.

#### R1-19 · The adblock notice doesn't say why video rewards are unavailable (CW-08)

**What happens:**
- When `hasAdblock()` is true (`src/platform/ads.ts:132–141`), the player sees only `ads.hiddenNotice`, "Video rewards are resting. Coin options below." (en.ts:589). It is the same text used after a plain error.
- The CrazyGames adblocker rule says: "You may block certain features, but must show a notice explaining they are blocked due to adblocker use."
- This rule is missing from COMPLIANCE.md.

**Fix:** add `ads.adblockNotice` (see Writing), expose the hide reason on `ads:hiddenChanged`, and show the new notice when the reason is adblock.

#### R1-20 · Rival lift cables cross Gerald's face; the hero shot shows little pet or face (QA-13)

**What happens:**
- Two thin black vertical cables cross Gerald's face in the `?capture=1` cover shot (`screenshots/capture-hero.png`, `shots/capture-1920.png` at x ≈ 605 and x ≈ 1400) and in the reveal and cinematic (`late-15-layer-gerald.png`, `late-57-cine-400.png`).
- In the hero shot:
  - the pet is a blob of about 20 px;
  - Gerald's mouth is cropped;
  - only 2 frost geodes and a few gems glow (SPEC §21 asks for "glowing ore").
- After Skip, one frame shows the surface HUD and the "FIELD #2" banner over Gerald, who already wears the next hat (`shots/skip-02-cine-after-skip-250.png`).
- The cover image is the CrazyGames storefront.

**Fix:**
- Stop rival cables at their shaft bottom or at the cavern ceiling.
- Restage the capture: lower camera, more lit ore and crystals, and a larger pet closer to the camera.

#### R1-21 · A few player-visible strings live outside en.ts (CW-09)

**What happens:**
- `src/ui/icons.ts:357` draws `<text>BOTTOM</text>` on the Sign Reading 'BOTTOM' icon.
- `index.html:7` has the `<title>` and `index.html:42` has `aria-label="Deepest Hole playfield"`.
- Crew badge initials are hard-coded in `src/rivals/crews.ts`.
- `src/ui/board.ts:251` builds the player's badge from the display name, giving "YO" for "You" (visible in `screenshots/return-card.png`).

**Fix:** move these into en.ts keys (`crew.<key>.badge`, `ui.you.badge`, `ui.playfield`), and render the sign text with `t()` or draw a sign without text.

#### R1-22 · "Hold up to float" reads as "wait", and touch players see it too (W-06)

**What happens:** `hint.mech.void` (en.ts:838) and `insp.mech.void.0` (en.ts:113) are shown on every platform (`src/ui/ui.ts:311`). The platform-specific keys `hint.float.desktop` and `hint.float.touch` already exist.

**Fix:** see Writing, or show the platform hint key here (this also removes the overlap in R1-13).

#### R1-23 · The crystal combo hint's "in a row" is ambiguous (W-07)

**What happens:** `hint.mech.crystal` (en.ts:836) can be read as "lined up side by side", and it leaves out the 4 s window (SPEC §3.1). `insp.mech.crystal.0` repeats the phrase.

**Fix:** see Writing.

#### R1-24 · Rivals jump to 178–332 m during a 3 h absence while the player is at 0 m (QA-10)

**What happens:**
- `screenshots/return-card.png` (player at 0 m) shows Granite Gang 332 m, Gem Grubbers 296 m, Pebble Pushers 255 m, Deep Divers 229 m, Drill Sergeants 205 m and Rock Bottom 178 m. Only the nemesis, Mole Patrol, stays close at 2 m.
- The rule is 0.5 × min(away, cap) of crew time (`src/rivals/rivals.ts:375`; DECISIONS Lane E).
- The visible race (SPEC §1) looks lost on exactly the visit the return card is meant to win back.

**Fix:** cap offline rival progress relative to the player's depth, for example +15–30% of the player's depth or a fixed number of metres.

#### R1-25 · Crew names are truncated on the board at every resolution (QA-12)

**What happens:** names show as "Gem G…", "Pebble …", "Drill Ser…", "Mole Pa…" and so on, even at 1920×1080 (`shots/late-board-el.png`, `screenshots/size-1920x1080-surface.png`, `boot.png`). The left column is fixed at 14.5em (`src/ui/styles.ts:60`) and names ellipsize (`:101`).

**Fix:** widen the board on wide viewports, shrink the depth column, or allow 2-line names. At minimum, show full names for the nemesis and the row above "You".

#### R1-26 · 10 one-off find lines repeat their own card's joke at the same moment (W-04)

**What happens:** the affected finds are `treasureMap`, `singleSock`, `dinoToothbrush`, `tinyDoor`, `kite`, `cavePainting`, `libraryBook`, `tuningFork`, `fireExtinguisher` and `bottomSign`.
- `tinyDoor` also contradicts its card.
- `libraryBook` adds a jab about the size of the player's hole.

**Fix:** fresh angles that name the object (see Writing).

#### R1-27 · Generic find lines promise a plinth while the card says "+coins" (W-03; downgraded from major)

**What happens:**
- All 40 finds have one-off lines, so `insp.find.0–5` play only for duplicates (`src/characters/inspector.ts:430–431`), which means after a rebirth.
- At that moment the card says "Already in the Journal: +{coins}" (en.ts:755), while `find.0` and `find.3` promise the Museum or a plinth and `find.4` says "If you’ve got one already".

**Fix:** rewrite the pool for duplicates (see Writing), and update the `when` note in `src/content/inspector.ts` to "duplicates only".

#### R1-28 · `insp.rareOre.4` says "Rare ore!" on Legendary-or-better drops (W-01; downgraded from major)

**What happens:** the line fires at rarity ≥ 4 (`inspector.ts:426`), at the same moment the toast reads "Legendary ore!" (en.ts:771). "Rare" is a lower tier, so the line names the wrong rarity.

**Fix:** see Writing.

#### R1-29 · The return card's button says "Nice" under bad news, and the crew list has no "and" (W-09)

**What happens:**
- With 0 coins, the card can still open with "{crews} passed you while you were away." (`returnCard.ts:80`, `main.ts:82`), and its only button reads "Nice" (en.ts:745).
- Names are joined with ", " only: "Mole Patrol, Drill Sergeants passed you…" (`returnCard.ts:77`).

**Fix:** change `return.ok` to "Back to it", and join the last two names with a new `return.and` key.

#### R1-30 · Void Egg costs 900M; the sim earns 33.4M in total (QA-14)

**What happens:**
- The Eggs tab shows the Void Egg at 900M and the Crystal Egg at 2.5M (`shots/late-38-eggs-tab.png`; `src/config/balance.ts:165–166`).
- The verify sim earns 33.4M in total in 3:31 h at 1053 m, so the Void Egg costs about 27 times lifetime earnings.

**Fix:** retune the egg prices from the sim (for example, the Void Egg at 5–10 min of Void earnings), and add egg affordability to the sim checks.

#### R1-31 · "Your pickaxe is glowing" in Magma; frost rocks go by five names (W-10)

**What happens:**
- `insp.heat.full.0` (en.ts:118) says "pickaxe", but by Magma the player holds a drill or laser.
- The cooling object is called "blue rocks", "something blue", "blue frost rocks", "a frost geode" and "blue frost geodes" (en.ts:81, 109–111, 119–120, 837).

**Fix:** see Writing; use one name everywhere.

#### R1-32 · `insp.layer.void.0` and `insp.hatch.3` are confusing (W-11)

**What happens:**
- In `insp.layer.void.0`, the Inspector is on the surface, so his lunch floating in the Void makes no sense, and "briefly, my lunch" can read as him being sick.
- "The more the paperwork" in `insp.hatch.3` is not grammatical, and "little digger" is wrong for Glow, Lucky and Cooler pets.

**Fix:** see Writing.

#### R1-33 · `insp.mech.gas.1` reuses the Wendy seed joke; "Mostly" is used 7 times (W-12)

**What happens:** the Wendy seed line (en.ts:222) should own the "harmless. Mostly." beat. "Mostly" also appears in `insp.find.1`, `insp.event.wormMigration.0`, `grade.D.1`, `grade.C.2` and two fossil strings.

**Fix:** rewrite `gas.1` (see Writing); `find.1` is covered in R1-27.

#### R1-34 · Worm and crystal payoff lines re-explain the rule right after the player used it (W-14)

**What happens:** `insp.mech.crystal.0` (en.ts:105) is always said first, and `insp.mech.worm.2` (en.ts:91) is tutorial text. It is also inaccurate: the blocks hold worms, they are not worms.

**Fix:** see Writing.

### Polish

#### R1-35 · Overtake toast spam in the first 45 s; cards hidden behind the hub (QA-16)

**What happens:**
- Six "You passed <crew>! +5" toasts appear in the first 45 s (`ftue.log` at 18.8, 25.2, 28.9, 34.1, 36.9 and 43.4 s), competing with the duck card and the first hints.
- Find and certificate cards render under the hub modal (`shots/late-46-find-cards.png`).

**Fix:** merge overtakes in the first 2 minutes ("You passed 3 crews! +15"), and raise `.dh-cards` above the hub or defer them while it is open.

#### R1-36 · Desktop players are told to "Tap", and the first desktop hint has no verb (W-18)

**What happens:**
- `rebirth.confirm`, `hatch.tapSkip` and `hatch.tapClose` (en.ts:719, 750, 751) are shown on every platform.
- `hint.dig.desktop` (en.ts:824) is the literal SPEC §13 text but never says what holding does.

**Fix:** see Writing. Record the change from the SPEC wording in DECISIONS.md.

#### R1-37 · Esc also exits fullscreen on CrazyGames (CW-11)

**What happens:**
- Esc closes the hub and skips the hatch and the cinematic (`src/ui/ui.ts:533–543`), as SPEC §2 requires.
- The CrazyGames quality guideline says: "Avoid common keys that have other behaviour on web: `Escape` closes fullscreen". This is a guideline, not a requirement, and the hub also has an X button and backdrop-click close.

**Fix:** keep Esc, but record the guideline as a known deviation in COMPLIANCE.md. Optionally accept a second key to close the hub.

#### R1-38 · Hiding the tab during the rebirth cinematic sends `gameplayStart` (CW-10)

**What happens:** this happens inside the cinematic window, which is at most 6 s. The call chain:
1. `src/main.ts:130–136` → `finishCinematic()`
2. → `src/characters/cinematic.ts:93–96`, `125` → `gameplay.unblock('cinematic')`
3. → SDK `gameplayStart()` as the page goes hidden.

The pairing stays valid.

**Fix:** when the page is hiding, apply the rebirth and save without unblocking; unblock on the next `visibilitychange` to visible.

#### R1-39 · The integration test cited for gameplay pairing never drives a real panel, ad or cinematic (CW-12)

**What happens:** `tests/integration.test.ts:101–111` calls `gameplay.block`/`unblock` directly. The real guarantee is `tests/e-gameplay.test.ts:53`, together with the code reading that confirmed every path uses the gate. COMPLIANCE.md L41 cites the integration test.

**Fix:** drive the integration test through:
1. surface arrival → grade → midgame (error) → hub;
2. hatch → close → ride down;
3. forced cave-in → let it go → cinematic.

Then assert that `gameplayStart`/`gameplayStop` strictly alternate.

#### R1-40 · Cave-in value has no unit; labels are clipped (QA-15)

**What happens:**
- `cavein.value` (en.ts:735) renders as "32 of ore at stake", and the number is coins (`shots/late-34-cavein-panel.png`, `touch800-32-cavein-panel.png`).
- Labels are clipped at 1280×720:
  - "Cooling Suit…" (`ft2-20-upgrades-tab.png`);
  - "Very Deep I…", "Worryingly …", "Deep Enoug…" (`late-49-museum-tab-bottom.png`);
  - "Time Capsule…" (`late-47-museum-tab.png`).

**Fix:** "{value} coins of ore at stake" with the coin icon; let certificate titles and upgrade names wrap to 2 lines.

#### R1-41 · "waiting ages" ×3, "Somewhere," ×5; the egg line repeats the toast (W-15)

**What happens:** `insp.eggFound.1` (en.ts:179) repeats `toast.fossilEgg`, which shows at the same moment (`ui.ts:385`). The same phrasing recurs in `insp.room.dinoNest.2`, `insp.find.sundial`, `insp.find.jigsawPiece` and `insp.fossil.3`.

**Fix:** see Writing.

#### R1-42 · Small verbal tics (W-16)

**What happens:**
- "sit down" appears twice (`insp.mech.crystal.1`, `grade.S.0`).
- "Mind … mind you" appears in one line (`insp.lift.ride.1`).
- "professional(ly)" appears three times (`insp.idle.3` and others).
- `insp.rebirth.2` echoes the `banner.field.sub` shown with it.

**Fix:** see Writing.

#### R1-43 · `insp.find.penguinBowTie` is flat (W-17)

**What happens:** it is a plain statement next to a funnier card description.

**Fix:** see Writing.

#### R1-44 · Labels that puzzle a 10-year-old (W-19)

**What happens:** "Tune it up", "the best tool in the ground", "Better luck" and "PHASED" (en.ts:655, 659, 570, 821) are unclear or read wrongly.

**Fix:** see Writing.

#### R1-45 · Inconsistent labels (W-20)

**What happens:**
- The same number is labelled "Best {depth}m" on the HUD and "Record {depth}m" on the board (en.ts:601 vs 626).
- Multipliers are written "2x Ore" in some places and "x2" in others.
- "Fossil sets" (en.ts:700) is sentence case among Title Case headers.

**Fix:** one label, one multiplier format (×2, per SPEC), and "Fossil Sets".

---

## COMPLIANCE.md walk

All 60 lines were checked against code, SPEC §13/15/16/17/18 and the current CrazyGames docs (`docs.crazygames.com` `/sdk/game`, `/sdk/video-ads` and `/requirements/{intro,ads,technical,gameplay,quality}`).

- **Results:** 53 verified, 6 partial, 1 false.
- **Unit tests run during the walk:** 6 files, 64/64 passed (`tests/e-ads`, `e-gameplay`, `e-platform`, `c-save`, `d-i18n`, `integration`).

| Line | Claim (short) | Finding | Why | Ref |
|---|---|---|---|---|
| L27 | Text legible at 800×450, nothing below about 12 px | **FALSE** | Return card buttons 10.6 px, notice 9.7 px, passed line 10.0 px, board badges 9.8 px | R1-09 |
| L12 | Inspector's first-dig line fires on the first break | PARTIAL | About 20 s late when booted mid-event (about 30% of boots) | R1-05 |
| L44 | Block input with a spinner until `adFinished`/`adError` | PARTIAL | The 12 s start watchdog releases early, and late callbacks are dropped | R1-10 |
| L49 | Coin twin of identical size and style | PARTIAL | `.is-poor` restyles the coin twin (hub 2× Ore, cave-in Pay) | R1-08 |
| L50 | Error or adblock → hide for 10 min, short inline notice | PARTIAL | The mechanism works. In Basic Launch, buttons return dead every 10 min. The adblock notice gives no cause. | R1-06, R1-19 |
| L54 | Basic Launch plays perfectly when every ad errors | PARTIAL | Rewarded buttons are shown that can never work | R1-06 |
| L73 | ≤ 4 ms JS update per frame | PARTIAL | p95 is 4.40–5.20 ms under throttle; render-side JS is not counted; 13–25 ms spikes in real play | R1-11 |
| L26 | Layout works at all six sizes | PARTIAL (browser pass; the walk left visual quality to it) | Certificate cards cover ▶/▲ at 800×450; bubble over board and hub X collisions at 1080×607 | R1-18 |

**CrazyGames rules missing from COMPLIANCE.md:**
1. "Rewarded ad request buttons must not appear during gameplay" / "must not appear on an active gameplay screen" (requirements/ads). This is breached by the return card (R1-07).
2. The adblock notice must explain that features are blocked because of the adblocker (requirements/ads). This is breached (R1-19).
3. "Avoid … `Escape` closes fullscreen" (requirements/quality). This is a known deviation required by SPEC §2 (R1-37).

**Consequences:**
- `tools/compliance.mjs` counts ✅ marks and reports 60/60, but L27 is a P0 line and is false.
- Marked honestly, `npm run compliance` and therefore `verify` would fail, so the §0.4 definition of done is not currently met.
- L41's evidence (the integration test) is synthetic; the real guarantee is the gate's invariant test (R1-39).

**Lines that hold on code reading but are qualified by the play-through:**
- **L13/L14 (FTUE column, backpack fill by about 40 s):** true for a player who stays in column 25. A player who follows the sideways hint loses them (R1-02), and the second trip stalls (R1-01).
- **L18 (Miner's Camp is the first big discovery):** the room is found, but a hold-Space player skips its chest (R1-03).

---

## Writing

**Scope:** every string in `src/ui/i18n/en.ts`:
- 243 Inspector and grade lines;
- 40 Weird Finds;
- 4 fossil sets with 20 pieces;
- 6 rooms;
- 4 certificates;
- about 180 UI strings.

**Hard rules: all pass.**
- No line mentions ads.
- No brands or real people.
- Nothing fails PEGI 12.
- Every Inspector and grade line is ≤ 14 words, and every find description is ≤ 12 (the longest is 10).
- No missing literal `t()` keys.

**Voice:** dry, weary and secretly proud, with good running gags (pen vs pencil, forms, Gerald foreshadowing).

**Flagged:** about 60 content lines and about 15 UI strings. Every rewrite below was word-counted (≤ 13 words), keeps `{tokens}` and curly quotes, and uses no dashes.

**Line numbers:** taken from the current en.ts and re-checked during synthesis. The file changed mid-review: `museum.undiscovered` was added at line 697, and the content section was unchanged.

### Contradicts what is on screen

| Key (en.ts line) | Current | Rewrite | Ref |
|---|---|---|---|
| `insp.rareOre.4` (158) | Rare ore! Stay calm. I’m calm. Look how calm I am. | Ooh, a big one! Stay calm. I’m calm. Look how calm I am. | R1-28 |
| `insp.find.0` (160) | Ooh. That’s going in the Museum. Or the bin. Museum. | Another one? The Museum’s already got one. Have some coins instead. | R1-27 |
| `insp.find.1` (161) | Weird. Good weird. Mostly. | Déjà vu. Didn’t we dig this up in the last field? | R1-27 |
| `insp.find.2` (162) | No idea what that is. I’ve written ‘thing’. | Another one of those. I still don’t know what it is. | R1-27 |
| `insp.find.3` (163) | That’s going on a plinth. Everything’s going on a plinth. | No room on the plinth for two. I’ll swap it for coins. | R1-27 |
| `insp.find.4` (164) | If you’ve got one already, I’ll swap it for coins. Less dusting. | Got one already. I’ve swapped it for coins. Less dusting. | R1-27 |
| `insp.find.5` (165) | Careful with that. It’s probably important. Or a sock. | (keep) | R1-27 |
| `insp.room.dinoNest.0` (193) | A nest! There’s an egg. Congratulations, I think you’re a parent. | Keep the text, but only say it once the egg is collected (wiring) | R1-03 |
| `insp.heat.full.0` (118) | Too hot! Your pickaxe is glowing. That’s not a good glow. | Too hot! Your tool’s glowing. That’s not a good glow. | R1-31 |
| `hint.mech.heat` (837) | Magma is hot. Break blue frost geodes to cool down. | Magma is hot. Break blue frost rocks to cool down. (Use "blue frost rocks" everywhere.) | R1-31 |

### One-off find lines that don't name the object (arrive after the card has closed)

| Key (en.ts line) | Current | Rewrite | Ref |
|---|---|---|---|
| `insp.find.halfSandwich` (274) | Don’t eat that. I’m not filling in that form. | Half a sandwich. Don’t eat that. I’m not filling in that form. | R1-12 |
| `insp.find.oldPhone` (276) | If it rings, I’m not here. | An old phone. If it rings, I’m not here. | R1-12 |
| `insp.find.bowlingBall` (294) | Strike. Well, you struck it. That counts. | A bowling ball. Strike. Well, you struck it. That counts. | R1-12 |
| `insp.find.ancientComplaint` (298) | Same handwriting as my neighbour. Probably a coincidence. | An ancient complaint. Same handwriting as my neighbour. Probably a coincidence. | R1-12 |
| `insp.find.crystalBall` (302) | Don’t show me. I’d rather be surprised. Officially. | A crystal ball. Don’t show me. I’d rather be surprised. | R1-12 |
| `insp.find.discoBall` (303) | No dancing. This is a place of work. | A disco ball. No dancing. This is a place of work. | R1-12 |
| `insp.find.thermometer` (304) | It’s not wrong. Drink some water. | A thermometer. It’s not wrong. Drink some water. | R1-12 |
| `insp.find.alarmClock` (307) | Put that down. Gently. Very, very gently. | An alarm clock. Put it down. Gently. Very, very gently. | R1-12 |
| `insp.find.universeApplication` (310) | Pending. Same as my holiday request. | An application for a universe. Pending. Same as my holiday request. | R1-12 |

### One-off find lines that repeat their card's joke

| Key (en.ts line) | Current | Rewrite | Ref |
|---|---|---|---|
| `insp.find.treasureMap` (279) | X marks ‘down’. I could have told you that for free. | A treasure map. Finally, some paperwork I actually approve of. | R1-26 |
| `insp.find.singleSock` (275) | One sock. The case remains open. | One sock. I’ll file it with the others. I have a whole drawer. | R1-26 |
| `insp.find.dinoToothbrush` (281) | Brushed twice a day. Still went extinct. Doesn’t seem fair. | A dinosaur toothbrush. Better bristles than mine. I’m not discussing it. | R1-26 |
| `insp.find.tinyDoor` (282) | Don’t knock. Something might answer. | A tiny door. I’ve slid a tiny form under it. | R1-26 |
| `insp.find.kite` (291) | A kite. Underground. That’s the exact opposite of flying it. | A kite. I’d fly it, but the forecast down here is ‘ceiling’. | R1-26 |
| `insp.find.cavePainting` (295) | That’s you. I’d know that technique anywhere. | A cave painting. I’d frame it, but it’s attached to a cave. | R1-26 |
| `insp.find.libraryBook` (297) | Don’t return it. The fine’s bigger than your hole. | An overdue library book. Not my department. I’m not stamping it. | R1-26 |
| `insp.find.tuningFork` (300) | The crystals hum flat. I’d never say it to their faces. | A tuning fork. Don’t tap it near the crystals. They get competitive. | R1-26 |
| `insp.find.fireExtinguisher` (305) | Leave it. It’s done enough. | A fire extinguisher. In the Magma. I admire the optimism. | R1-26 |
| `insp.find.bottomSign` (286) | I’ve measured. The sign is wrong. Filing a complaint with the sign people. | Someone stopped here and called it the bottom. Amateurs. Keep going. | R1-26 |

### Early-game and instruction lines

| Key (en.ts line) | Current | Rewrite | Ref |
|---|---|---|---|
| `insp.idle.0` (263) | Holes don’t dig themselves. Well. Your pets are having a go. | Keep for when pets exist. With no pets, prefer a new variant: "Holes don’t dig themselves. I’ve watched. For hours." | R1-14 |
| `insp.room.minersCamp.0` (189) | A camp! Gone for lunch since 1962. That’s a very long lunch. | Someone’s lunch break has gone on a bit. I’ll have a word. | R1-16 |
| `insp.room.rowboat.0` (197) | A rowboat. Two hundred and fifty metres down. I’ve written ‘how?’. | A rowboat. I’ve looked for the sea. There isn’t one. Anywhere. | R1-16 |
| `hint.mech.void` (838) | Low gravity. Hold up to float. | Low gravity. Hold ↑ or ▲ to float up. (Or show `hint.float.desktop`/`.touch`.) | R1-22 |
| `insp.mech.void.0` (113) | Low gravity. Hold up to float. Try not to look smug. | Low gravity. You’re basically a balloon now. Try not to look smug. | R1-22 |
| `hint.mech.crystal` (836) | Break same-colour crystals in a row to build a combo. | Break crystals of one colour, one after another, fast, for a combo. | R1-23 |
| `insp.mech.crystal.0` (105) | Break same-coloured crystals in a row. They sing. I may hum along. | Two in a row! They’re singing. I may hum along. Quietly. | R1-34 |
| `insp.mech.worm.2` (91) | Wriggly blocks are worms. Break one, go fast, thank the worm. | Zoom. That worm’s done more for your career than I have. | R1-34 |
| `hint.dig.desktop` (824) | Hold Click or Space | Hold Click or Space to dig | R1-36 |

### Grade verdicts (add lines; R1-15)

These are additions; the existing lines at en.ts:320–327 stay.

| Letter | New lines |
|---|---|
| C | "Middle of the hole. Steady. Steady is underrated, frankly." / "Unremarkable, in a good way. I didn’t have to remark." |
| B | "Good, honest digging. Not showing off. I appreciate that in a hole." / "Decent trip. I’ve ticked the box. Firmly." / "Solid haul. The rocks will be talking about you." |

### Repeats and flat or confusing lines

| Key (en.ts line) | Current | Rewrite | Ref |
|---|---|---|---|
| `insp.mech.gas.1` (102) | Green hissy blocks go bang. Harmless bang. Mostly harmless bang. | Green hissy blocks go bang. Polite bang. It only shoves. | R1-33 |
| `insp.layer.void.0` (84) | The Void. Things float down here. Including, briefly, my lunch. | The Void. Things float down here. Try not to drift off. | R1-32 |
| `insp.hatch.3` (185) | Another little digger. The more the merrier. The more the paperwork. | Another recruit. The more the merrier. The more forms, too. | R1-32 |
| `insp.eggFound.1` (179) | A fossil egg! Hatch it up top. It’s been waiting ages. | A fossil egg! Pop it in your pocket. Gently. It’s an antique. | R1-41 |
| `insp.room.dinoNest.2` (195) | Mind the egg. It’s been waiting a very long time. | Mind the egg. Its mum was the size of a bus. Allegedly. | R1-41 |
| `insp.find.sundial` (293) | Take it up top. It’s been waiting ages to tell someone the time. | A sundial. Down here, that’s just a very confident plate. | R1-41 |
| `insp.find.jigsawPiece` (288) | One jigsaw piece. Somewhere, a sky has a hole in it. | A jigsaw piece. I’ll add it to my other unfinished projects. | R1-41 |
| `insp.fossil.3` (170) | That’s a fossil. Somewhere, a skeleton feels a bit more complete. | That’s a fossil. Old bone, brand new paperwork. | R1-41 |
| `insp.mech.crystal.1` (106) | Crystal combo! Get to five and I’ll have to sit down. | Crystal combo! Get to five and I’ll need a lie down. | R1-42 |
| `insp.lift.ride.1` (53) | Mind the cable. It’s older than me. Sturdier, mind you. | Mind the cable. It’s older than me. Sturdier, though. | R1-42 |
| `insp.idle.3` (266) | I’ll just stand here, then. Inspecting. Professionally. | I’ll just stand here, then. I’ve brought a flask. | R1-42 |
| `insp.rebirth.2` (259) | Fresh lawn, fresh crews, same Inspector. Sorry, I come with the field. | Sorry, I come with the field. Like the grass. But with forms. | R1-42 |
| `insp.find.penguinBowTie` (301) | A bow tie. This hole could do with more formality. | A bow tie. Finally, someone down here dressed for an inspection. | R1-43 |

### UI strings

| Key (en.ts line) | Current | Rewrite | Ref |
|---|---|---|---|
| `return.ok` (745) | Nice | Back to it | R1-29 |
| `return.passed` (743), joined in `returnCard.ts:77` | {crews} passed you while you were away. (names joined with ", ") | Keep the text; add `return.and` (" and ") for the last separator | R1-29 |
| `rebirth.confirm` (719) | Tap again to wake him | Click again to wake him (desktop) / Tap again to wake him (touch), or "Press again to wake him" | R1-36 |
| `hatch.tapSkip` (750) | Tap to skip | Click or tap to skip | R1-36 |
| `hatch.tapClose` (751) | Tap to continue | Click or tap to continue | R1-36 |
| `tools.nextLevel` (655) | Tune it up | Power it up | R1-44 |
| `tools.maxed` (659) | You own the best tool in the ground. | You own the best tool there is. | R1-44 |
| `ability.lucky.desc` (570) | Sparkles on rare drops. Better luck. | Sparkles on rare drops. Boosts your luck. | R1-44 |
| `pop.phased` (821) | PHASED | WAIT… | R1-44 |
| `board.record` (626) vs `hud.record` (601) | Record {depth}m / Best {depth}m | Use "Best {depth}m" in both places | R1-45 |
| Multipliers (`hud.boost` 603, `return.double` 746, …) | "2x Ore" vs "x2" | One format everywhere, e.g. "×2" (per SPEC) | R1-45 |
| `museum.fossils` (700) | Fossil sets | Fossil Sets | R1-45 |
| `cavein.value` (735) | {value} of ore at stake | {value} coins of ore at stake (with coin icon) | R1-40 |
| `ads.hiddenNotice` (589) and new `ads.adblockNotice` | Video rewards are resting. Coin options below. (used for adblock too) | Keep for errors. Add `ads.adblockNotice`: "Video rewards are off while an ad blocker is active. Coin options below." | R1-19 |
| `ui.you.badge`, `ui.playfield`, `crew.<key>.badge` (new) | Hard-coded "YO", crew initials, aria-label | Move into en.ts keys | R1-21 |

---

## Housekeeping

- **Browser pass cleanup.** It started `vite preview` on 127.0.0.1:4792 (PID 24564) itself and killed it at the end; the port was confirmed free. No Playwright browser was left running. `playwright-cli` was not used.
- **This synthesis.** It read the code, logs and screenshots only, started no processes, and wrote only this file.
- **Changes.** No code, tests or tools were changed, and nothing was committed.
