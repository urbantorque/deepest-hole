# QA report: round 3 (the last QA round)

SPEC §0.2 Phase 4 re-run, QA round 3. The SPEC allows at most 3 QA rounds, so this is the last one. After it come the Phase 4 fixes and Phase 5 (package and report). This report merges four independent QA passes. None of them wrote the code.

- **Browser A (regression check).** Ran the full `npm run verify`. Re-played every round 2 finding. Probed the first minute off column 25, ads, layout at 800×450 and 821×462, perf under 4× CPU throttle, the offline return and Gerald. IDs `R3A-*`. Artifacts in `.scratch/qa3/` (`verify.log`, `a*.mjs` scripts with JSON next to them, `shots/`).
- **Browser B (new player).** Played fresh games with real input: 10:00 on desktop at 1280×720 and 5:00 of touch at 800×450. Then visited late content through the `__dh` hooks: every layer, all three events, rumble and cave-in, hatch, Museum, Gerald, both rebirth paths, Field #2, a 3 h offline return and `?capture=1`. IDs `B3-*`. Artifacts in `.scratch/qa3/b/` (logs, JSON, `shots/`).
- **COMPLIANCE.md walk.** Checked all 64 lines against the code, SPEC §13/§15–§18 and the current CrazyGames docs. No browser. IDs `CW3-*`.
- **Writing review.** Read every string in `src/ui/i18n/en.ts` (726 strings). No browser. IDs `W3-*`.

Earlier reports are kept as `QA_REPORT_R1.md` and `QA_REPORT_R2.md`. Paths below are relative to the project root. e2e screenshots are in `screenshots/`.

## Verdict

**Not ready to submit yet, but close.** `npm run verify` passes every step, with 0 page errors in every run. No blocker remains. Of the 37 round 2 findings, 32 are fixed, 5 are partly fixed and none regressed. The round 2 blocker is fixed: the sideways hint now waits for the first real sale, and a player who follows it keeps a paying loop (first sell 0:34–0:38, longest purchase gap 88–100 s in 4 minutes, camp chest paid off column 25). Ads, the blocking return card, the ad input lock and Basic Launch behave as COMPLIANCE.md says, and the writing passes every hard rule. Six findings stop submission. First, the first-minute guarantees still sit only in column 25, and on a fresh lawn the first hole is dug wherever the miner stands. One tap of A/D, a short hold on ▶, or holding the mouse 2 cells beside the miner before the first dig moves the hole off column 25: no Rubber Duck, and the first sell slips to 2:48–2:57 (R3-01). Second, Wendy passes off screen whenever her event starts while the player rides or shops, about 1 time in 3, yet the banner and the Inspector still announce her (R3-05). Third, three P0 lines in COMPLIANCE.md are marked ✅ while the code or the built page contradicts them: L86, 4 ms of JS per frame (R3-02); L87, one chunk rebuild per frame (R3-03); and L42, the user-select prefixes (R3-04). Marked honestly, they would fail `npm run compliance` unless fixed or recorded as limitations, so the §0.4 definition of done is not met as written. Each has a cheap path. Fourth, the return card now opens on a dangling "Meanwhile," for a returning player with no pet, a regression from the round 2 rewrite (R3-08). No QA round is left, so the lead should fix these six, then re-run `npm run verify` and the repro steps given for each.

**Suggested fix order:**
1. R3-01 (first dig off column 25), with the sim profile and e2e test it asks for.
2. R3-04, R3-02 and R3-03 (COMPLIANCE L42, L86, L87): fix the code or record the limitation honestly. R3-04 is a one-line fix.
3. R3-05 (Wendy).
4. R3-08 (two new strings).
5. Minor items, cheapest first: R3-06, R3-07, R3-10, R3-09.
6. Polish as time allows.

**Round 2 at a glance:** 32 fixed, 5 partly fixed (R2-16, R2-24, R2-29, R2-31, R2-34), 0 not fixed, 0 regressed. Every round 2 id was checked by at least one lane.

---

## §20 verification

`NODE_OPTIONS=--max-old-space-size=2048 npm run verify`, run by Browser A. Log: `.scratch/qa3/verify.log` (unit tests started 08:51, package 09:00). Result: **VERIFY: ALL STEPS PASSED** (exit 0).

| # | Step | Result | Detail |
|---|---|---|---|
| 1 | typecheck | PASS | 0 errors, 1.0 s |
| 2 | unit tests | PASS | 36 files, 701/701, 7.1 s |
| 3 | sim | PASS | All five checked profiles pass every row (tables below), 1.5 s. The two information-only profiles fail rows, as CUT_CORNERS 0b records. |
| 4a | build | PASS | `dist/index.html` 1.19 kB, `dist/assets/index-DtdLsGNF.js` 1,081.28 kB |
| 4b | size | PASS | 1057.1 KB in 2 files (budget 3072 KB, 30 files) |
| 5 | e2e | PASS | 17/17 in 8.8 min (530.6 s), 1 worker |
| 6 | compliance | PASS | 64 items: 62 ✅, 2 ⚠️, 0 ❌. One P0 recorded limitation (L67, "Basic Launch first tap") and one Guideline partial (L43, the Esc deviation). Self-check: 30 cases ok. **Caveat:** the walk found L42, L86 and L87 (all P0, marked ✅) only partly true. See "COMPLIANCE.md walk". |
| 7 | package | PASS | `deepest-hole-crazygames.zip`, 2 files, 315.8 KB |

**Errors across all browser runs (A and B):** 0 page errors. The only console error is the blocked SDK script (`net::ERR_FAILED`), which is intended. The only warnings are the headless SwiftShader/WebGL and GPU-stall ones.

**Other test runs this round:**
- Compliance walk: 6 files (`tests/e-ads`, `e-gameplay`, `e-platform`, `c-save`, `d-i18n`, `integration`), 115/115 passed in 44 s. `node tools/compliance.mjs` exit 0. `npm run sim` exit 0.
- Writing review: `tests/f-writing-content` and `d-i18n`, 37/37 passed.

**Build freshness:** `dist/` was built at 08:51 from HEAD (last commit 08:00; newest source change `src/ui/ui.ts` at 07:56). The compliance walk saw an older zip (07:23). The verify package step rebuilt it at 09:00, so the zip in the project folder now matches `dist/`.

### e2e tests (`e2e/ads.spec.ts`, `e2e/game.spec.ts`)

| # | Test | Result | Output |
|---|---|---|---|
| 1 | Basic Launch (`?mockAds=basic`): one tap, an honest toast, no rewarded button for the session, coins still work | ok (10.1 s) | |
| 2 | ride Skip (`?mockAds=ok`): SDK told gameplay stopped while the ride keeps running; declining starts it again | ok (3.3 s) | |
| 3 | ride with an ad blocker: no Skip, a notice that names the ad blocker | ok (1.6 s) | |
| 4 | 800×450 touch: the return card blocks play, keeps its twins equal and clear of the touch buttons; Collect resumes | ok (3.2 s) | |
| 5 | keyboard: Space on a focused return-card or hub button presses it | ok (24.3 s) | |
| 6 | boots with zero uncaught errors and a non-blank canvas | ok (3.2 s) | canvas luminance variance 2649.6 |
| 7 | FTUE: dig 20 s, ride up, grade, sell, buy Pickaxe, reload restores | ok (35.2 s) | after 20 s: 21 m, backpack 6, duck found; lines `insp.firstDig.0`, `card:insp.find.rubberDuck`, `insp.overtook.0`; 31 coins after the first sell |
| 8 | hold-Space player who follows the sideways hint once (3 min, first sell by 1:30, ≥ 2 sells, no purchase gap over 4 min) | ok (3.0 min) | 2 sells, longest purchase gap 87 s; hint at 46.5 s after the first sell at 33.7 s; D moved x 25 → 26 at 31 m. Never steps before the first dig, so it cannot see R3-01. |
| 9 | offline 3 h: return card shows capped offline earnings | ok (4.5 s) | 324 coins, expected 324 for a 2 h cap |
| 10 | every ad call errors: game continues, no reward, no dead buttons | ok (19.1 s) | |
| 11 | touch emulation at 800×450: hold-to-dig works | ok (6.7 s) | 4 blocks broken, 4 m |
| 12 | Worm Migration: Wendy crosses and tunnels through your lane | ok (12.9 s) | row 34 masks 111011111 / 111111111. Teleports to 30 m and triggers the event there, so it cannot see R3-05. |
| 13 | every layer and Gerald: screenshots | ok (23.2 s) | render stats below; the shots carry test artifacts (R3-26) |
| 14 | screenshots at every SPEC §15 size | ok (2.2 min) | `screenshots/size-*.png` |
| 15 | 800×450 touch: return card, hub and Void certificate stay legible (no text under 11.5 px) | ok (40.7 s) | "tiny text: none" |
| 16 | capture mode hero shot (`?capture=1`) | ok (5.4 s) | `screenshots/capture-hero.png` |
| 17 | perf probe: 4× CPU throttle, 10 s digging in Stone with fault chains | ok (14.4 s) | numbers below |

### Sim milestone tables (verify run)

`npm run sim` passes only if every checked profile passes. Greedy rows are windows. For the other profiles the first-egg and depth rows are deadlines (DECISIONS "Sim chest pricing and diver first egg"). Every checked row passes.

| Milestone | Greedy | Target (greedy) | holdSpace | sidestep +1 (x 26) | sidestep +2 (x 27) | sidestep −1 (x 24) | Target (others) |
|---|---|---|---|---|---|---|---|
| First sell | 0:50 | 0:45–1:30 | 0:49 | 0:49 | 0:49 | 0:49 | 0:45–1:30 |
| First upgrade | 0:50 | ≤ 2:00 | 0:49 | 0:49 | 0:49 | 0:49 | ≤ 2:00 |
| First egg | 7:10 | 4:00–8:00 | 2:27 | 2:51 | 2:51 | 2:42 | by 8:00 |
| 75 m (Stone) | 10:43 | 8:00–15:00 | 4:18 | 4:45 | 3:50 | 5:25 | by 15:00 |
| 175 m (Basalt) | 33:37 | 25:00–45:00 | 14:16 | 14:04 | 13:58 | 16:21 | by 45:00 |
| 375 m (Crystal) | 1:25:04 | 1:00:00–1:40:00 | 34:12 | 33:42 | 33:52 | 36:36 | by 1:40:00 |
| 1000 m (Gerald) | 4:26:53 | 3:00:00–5:00:00 | 2:08:38 | 2:06:01 | 1:56:14 | 1:50:55 | by 5:00:00 |
| Max purchase gap, 1st hour (starts at) | 2:29 (33:09) | ≤ 4:00 | 3:04 (33:38) | 3:11 (35:25) | 3:16 (35:16) | 2:52 (37:51) | ≤ 4:00 |
| Miner's Camp chest | 6:11 | when passed | 2:02 | 2:13 | 2:09 | 2:19 | when passed |
| Dino Nest Fossil Egg / fossil piece | 22:56 / 22:56 | when passed | 9:20 / 9:20 | 9:33 / 9:33 | 8:58 / 8:58 | 10:24 / 10:24 | when passed |
| Rowboat chest | 54:20 | when passed | 22:26 | 22:38 | 22:25 | 24:41 | when passed |
| Stone / Crystal / Void egg after unlock | 4:10 / 6:08 / 3:19 | ≤ 10:00 | 4:03 / 5:28 / 2:45 | 2:33 / 7:02 / 5:19 | 2:38 / 9:57 / 5:53 | 3:49 / 6:28 / 2:50 | ≤ 10:00 |

The sidestep profiles step over at 1:01 (20 m), after the first sell. sidestep +2's Crystal egg passes by 3 s (CUT_CORNERS #16).

**End of run:**
- Greedy: 4:37:48 played, 1051 m, 145 trips, 195 purchases.
- holdSpace: 2:21:22, 1134 m, 71 trips, 172 purchases.
- sidestep +1: 2:17:39, 1119 m, 69 trips, 164 purchases.
- sidestep +2: 2:08:54, 1136 m, 60 trips, 159 purchases.
- sidestep −1: 2:02:01, 1135 m, 67 trips, 175 purchases.

**Information only (not checked):**
- Pure hold-Space ("column", full shop): first sell 0:35 (FAIL, too early). Every other row passes: first egg 1:25, Gerald 1:18:27, longest first-hour gap 3:40 (starts 7:32; was 11:07 in round 2), Crystal egg 8:50 after unlock.
- Pure hold-Space that steps 1 column after the first sell ("columnSidestep", steps at 0:43, 25 m): first sell 0:35 (FAIL); longest first-hour gap 4:22, starting 40:50 in Magma (FAIL). Recorded in CUT_CORNERS 0b. Gerald 1:07:54.

No sim profile steps sideways before the first dig (R3-01).

### Performance

**e2e perf probe** (4× CDP throttle, headless, 10 s digging in Stone with fault chains, 197 frames):

| Metric | avg | p95 | max |
|---|---|---|---|
| Sim update (fixed steps only) | 0.85 ms | 2.70 ms | 8.70 ms |
| Game JS (sim update plus the render hook's game code) | 2.10 ms | 6.20 ms | 36.60 ms |
| three.js draw | 1.45 ms | 3.50 ms | |
| Render hook | 2.71 ms | 6.30 ms | |
| Total | 3.55 ms | 8.40 ms | |

- Hook parts p95: ui 1.10, chars 0.30, rivals 0.30, renderJs 1.20, audio 0.30 ms. 1 frame over 16 ms.
- The soft gate (average under 8 ms) passes.
- Worst frames (`__dh.perfWorst`):
  - t 7.61 s: game JS 36.6 ms, of which `ui` 35.8 ms, no bus events.
  - t 2.83 s: 12.9 ms (update 7.4, renderJs 5.3; `coins:changed`, `rival:overtake`).
  - t 2.51 s: 11.2 ms (update 8.7; `fault:chain`, `hint:show`).
  - t 0.56 s: 10.5 ms (audio 8.1).
  - t 2.64 s: 9.0 ms.
- Game JS p95 6.20 ms is over the §18 budget of 4 ms. COMPLIANCE L86 cites 5.50 ms from the round 2 run (R3-02).

**Real-play recorder** (Browser A `a16.mjs`, 4× CDP throttle):
- W1, fresh 65 s with the duck, Old Phone and camp (1030 frames): sim update avg 0.51 / p95 2.10 / max 17.10 ms. Game JS avg 1.49 / p95 4.70 / max 19.80 ms. Draw avg 1.44 / p95 4.30 / max 45.0 ms. 4 frames over 16.7 ms; 71 frames over 4 ms of game JS.
- W2, Stone 12 s: game JS p95 2.80, max 15.80 ms.
- W3, Dino Nest 12 s: game JS p95 6.60, max 14.80 ms. The discovery frame was 8.1 ms and the egg-plus-fossil frame 12.0 ms (round 2: 18.4 and 27.6 ms).
- `renderStats`: 15 draw calls, 43,430 triangles.

**Render stats, e2e layer pass (this verify):**

| Shot | Draw calls | Triangles |
|---|---|---|
| Topsoil | 14 | 34,324 |
| Clay | 15 | 44,862 |
| Stone | 15 | 53,862 |
| Basalt | 15 | 43,517 |
| Crystal | 13 | 46,472 |
| Magma | 13 | 45,910 |
| Gerald | 17 | 50,124 |
| Void | 13 | 51,856 |

All far under the limits (150 draw calls, 150k triangles). These match COMPLIANCE L85's figures exactly (max 17 calls at `gerald`, max 53,862 triangles at `layer-3-stone`), so this log is the evidence L85 lacked.

**Bundle:** `dist` is 2 files, 1057.1 KB. The zip is 315.8 KB.

---

## Round 2 findings: status

Merged across the four lanes. Lanes: A = Browser A, B = Browser B, CW = compliance walk, W = writing review. Where lanes disagree, the row says so. The rule used: the most specific evidence wins. A fix that holds on the path round 2 described, while a closely related path still fails, is "partly fixed". A new problem on a different path is listed as a new finding and named here.

| ID | Round 2 problem | Status | Evidence (merged) |
|---|---|---|---|
| R2-01 | Sideways hint fired before any sale; one A/D press left the only ore vein | fixed (A, B) | Hint now after the first real sale: A 47.4/47.8 s after sells at 34.1/33.9 s; B 0:56 after 0:38/0:37; e2e test 8 at 46.5 s after 33.7 s. Following it keeps the loop paying: A sells at 34/98/186 s (D) and 34/93/193 s (A), longest purchase gap 88–100 s; camp chest +504 at x 24 and x 26. B: sells kept coming; longest desktop gap in 10 min 2:22. A different path, stepping before the first dig, is new finding R3-01. |
| R2-02 | Room loot only in column 25 | fixed (A, B) | A `a02.mjs`: Dino Nest at x 24/26/27 gives `fossil:found` and `egg:found` 0.1–0.2 s after `room:discovered`; Miner's Camp at x 23/24/25/27 gives `room:chest` 504 0.1 s after. Seen in play at x 22 (B), 24, 26 and 28 (A). |
| R2-03 | ✕ then Space dug a new shaft from 0 m | fixed (A, B) | A: ✕+Space, Esc+Space and ✕+mouse hold all rode down (14–18 m); the row 0 mask stayed `000010000`. Same on 800×450 touch. B: "Riding down" after ✕ (`shots/d-109-lawn-space-3s.png`). |
| R2-04 | Basic Launch: first rewarded tap fails and the toast contradicted the hide | fixed (A, B, CW) | `?mockAds=basic`: toast "Video rewards aren’t available this session.", then 0 rewarded buttons, the notice and a working coin twin (A, B `shots/basic-tap-1.6.png`). `ads.ts:150` picks the toast by code. L67 is now an honest ⚠️ P0 with the recorded limitation "Basic Launch first tap"; one failed tap per real Basic Launch session remains, as recorded (CUT_CORNERS 0a). |
| R2-05 | "Skip ride" shown while gameplay runs | fixed (A, CW) | A: while Skip showed, `sdkPlaying` false and `active` true, depth 70 → 3 m; back to true when Skip hid. `ride.ts:96-103, 139-140` take `sdkHold('ride')`. Small leftover: Ride down from the hub sends a short `gameplayStart` before the hold (R3-20). |
| R2-06 | Keyboard reached the game during an ad | fixed (A, CW) | A: Esc, Tab, Enter, Space, S and E pressed during a hub rewarded ad (two orders): hub stayed open, coins and backpack unchanged. Code: `ui.ts:756`, `setInert` (`ui.ts:262-296`), `dom.ts:78-80`, `hub.ts:266-322`. |
| R2-07 | Find lines after the card; first-sell line underground | fixed (A, B) | Find and room lines now show inside their cards at the moment of discovery (duck card at 7.4 s for a find at 7.2 s). The first-sell line never plays underground. In fact it no longer plays at all, nor does the 10 m line: new finding R3-06. |
| R2-08 | Miner's Camp line never played | fixed (A, B) | The camp line shows in the room card on both devices ("A camp! Their lunch break’s gone on a bit. I’ll have a word."). On column 25 the card waits 5.5 s behind the Old Phone card: R3-12. |
| R2-09 | 800×450 first bubble covered the miner | fixed (A) | Bubble at CSS [85,196,336,279], miner at [384,278,416,321]: 0 px² overlap (`shots/a09-800x450-firstdig-bubble.png`). |
| R2-10 | Coin toasts without a unit | fixed (A, B, W) | "You passed Drill Sergeants! +10 coins", "Chest opened: +504 coins". |
| R2-11 | Return card ×2 over a live lawn | fixed (A, B, CW) | Card blocks: `active` and `sdkPlaying` false, no movement on D, touch ◀ ▶ hidden. Collect, ×2, Space, Esc, a click and a playfield touch each close it; it auto-collects at 15 s. |
| R2-12 | Toasts over the hub header and the event chip at 800×450 | fixed (A) | 120 s of 800×450 touch play: 0 toast overlaps with the chip or hub; no e2e hub shot has a toast over the header. Other small-screen overlaps are new: R3-22 (800×450, 821×462), R3-23 (821×462). |
| R2-13 | After 3 h offline every crew on one capped depth | fixed (A) | From 60 m: Granite Gang 79, Gem Grubbers 68, Mole Patrol* 66, You 60, then 58/53/47/43. Spread out; nemesis first crew ahead; 2 crews passed. |
| R2-14 | Depth Board stopped being a race after ~90 s | fixed (A, B) | A: 3 crews within ±20% at 184 s after the return; rows swapped repeatedly. B: crews 50–91 m around You 79 m at 5:00, 71–132 m around 115 m at 10:00. |
| R2-15 | Void float hint on the Field #2 lawn | fixed (A, B) | No `hint:show 'float'` at any point; the Field #2 lawn shows only the dig hint. A different leftover on that lawn: R3-30. |
| R2-16 | One-frame JS spikes; stale perf evidence | **partly fixed** (A, CW) | Discovery frames are lighter (Dino Nest 8.1 ms, egg+fossil 12.0 ms; were 18.4 and 27.6 ms) and the probe now splits game JS from the draw. Spikes remain elsewhere (36.6 ms `ui` frame with no events), game JS p95 is 4.70–6.20 ms against 4 ms, the probe cannot see idle-callback work, and L86 is marked ✅. Re-listed as R3-02. |
| R2-17 | Pure hold-Space sim: 11:07 gap at 33:08 | fixed (A) | That profile's first-hour gap is now 3:40. Its 0:35 first sell is still FAIL, information only. |
| R2-18 | Five find lines repeat their card's joke | fixed (A, W) | All five rewrites landed word for word. Five other lines have the same problem: R3-17. |
| R2-19 | Three flat Inspector lines | fixed (A, W) | `insp.record.2`, `insp.certificate.1`, `insp.heat.full.2` rewritten as proposed. |
| R2-20 | First worm line restated the hint | fixed (A, W) | en.ts:89 "Worm boost! Nobody knows how it works. Nobody’s asked the worm." |
| R2-21 | Gas and worm hint wording | fixed (A, W) | Seen in play (`screenshots/layer-5-crystal.png`). |
| R2-22 | "Backpack empty" ran into the sell button edge at 800×450 | fixed (A, B) | Wraps to two lines inside the 158×62 button, inset 10 px, no overflow. |
| R2-23 | Touch controls chosen by touch detection | fixed (A, CW) | `?mockDevice=desktop` on a touch phone: no ◀ ▶, `isTouch` stays false after a touch hold. `input.ts:309-326`; `crazy.ts:176-184`. |
| R2-24 | `user-select: none` without -moz- and -ms- | **partly fixed** (A: fixed; CW: partly) | The source `index.html:19-22` has all four declarations (A's check). But the build drops two: `dist/index.html` and the `index.html` in the 09:00 zip contain only `-webkit-user-select:none;user-select:none` (CW; re-checked by this synthesis). Re-listed as R3-04. |
| R2-25 | No adblock notice on the ride overlay | fixed (A, CW) | Ride notice "Video skip is off because an ad blocker is on." (`shots/a04-adblock-ride.png`). Wording: R3-21. |
| R2-26 | Late `adFinished` played a reward with no reward | fixed (CW; A not checked) | `ads.ts:360-378`: reward, cooldown and `rewardedWatched` only when `onReward` does not return false; every placement reports "nothing granted" when it is too late. `tests/e-ads.test.ts:571-614`. |
| R2-27 | Layout read inside `game.step` | fixed (CW; A not checked) | Coin target cached (`ui.ts:303-309`), refreshed on init, resize, 600 ms and `fonts.ready`; `pot:burst` uses the cache. L37 now states the remaining reads. |
| R2-28 | Compliance tool skipped lines containing "deviation" | fixed (CW; A not checked) | Tier read from the token after the mark; ⚠️ P0 needs a real DECISIONS title; an item with no tier fails; 30 self-check cases. New, smaller loopholes: R3-25. |
| R2-29 | Gerald reveal banner covered his eyes | **partly fixed** (A: partly; B: fixed) | Both agree the banner no longer covers his eyes and the reveal line plays at once. A, with a realistic tool (Diamond Drill +4): the held banner lands after the camera has left his face, in the same frame as the 1,000 m certificate and the rebirth toast; a stronger tool digs through the floor and the banner shows over empty Void. Re-listed as R3-28. |
| R2-30 | Stalactite in Gerald's head; miner through the hut roof | fixed (A, B) | Clean hero shot at 1920×1080 and 800×450; the miner draws in front of the hut. |
| R2-31 | Expanded board hid the Museum at 1280×720 | **partly fixed** (A: partly; B: fixed) | The 2-row lawn board leaves the Museum in view (A, B). But the first plinth slots, the Rubber Duck's at world x 12, are at screen x −123 from the sell stand and show only after walking left to x 21 (A). Re-listed as R3-14. |
| R2-32 | "Backpack full" hint stayed after "Let it go" | fixed (A, B) | `cavein:resolved` and `hint:hide backpackFull` in the same tick; no hint for the next 5.5 s. |
| R2-33 | e2e Void certificate step showed no certificate | fixed (A) | `screenshots/small-800x450-void-certificate.png` shows the 100 m certificate clear of ▲ and LIFT. |
| R2-34 | Return card said "while you were away" twice | **partly fixed** (A, B: fixed; W: partly) | With a pet the card reads "Your pets mined 1.8K coins while you were away. Meanwhile, Granite Gang and Gem Grubbers dug past you." With no pet, the pets sentence is hidden and the card opens on "Meanwhile," (W). Re-listed as R3-08. |
| R2-35 | Rival and record lines reused two joke shapes | fixed (A, W) | `insp.overtook.2` and `.3` rewritten. |
| R2-36 | Jargon in shop, pet and Gerald strings | fixed (A, W) | "Rarer ore turns up more often.", "Rare or better", "You can wake Gerald now: Rebirth tab, at the surface." |
| R2-37 | Level-step toast named the tool again | fixed (A, B, W) | Three tool buys toasted "Pickaxe!", "Pickaxe +1!", "Pickaxe +2!". |

Round 2 COMPLIANCE.md walk items are tracked in the "COMPLIANCE.md walk" section below.

---

## Findings, ranked by player impact

New findings plus every round 2 finding that is still partly open. An old id in brackets means the finding continues that round 2 item. Within each level: FTUE first, then CrazyGames approval, then the rest. Source ids show which lane found it.

**Ship status:** "Must fix" means fix it (or, where noted, record it honestly) before submission. "Can ship" means it is safe to submit with it.

| ID | Severity | Area | Title | Source | Ship status |
|---|---|---|---|---|---|
| R3-01 | Major | FTUE / lawn input | One step or an off-centre click on the fresh lawn before the first dig loses the FTUE: no Rubber Duck, first sell at about 2:50–3:00 | R3A-01 | Must fix |
| R3-02 | Major | CrazyGames / performance (L86, P0) | [R2-16] Game JS p95 is 4.7–6.2 ms against the 4 ms budget, single frames reach 36.6 ms, the probe cannot see idle work, and L86 is marked ✅ | CW3-01, R3A-02 | Must fix (at least L86) |
| R3-03 | Major | CrazyGames / performance (L87, P0) | "≤ 1 chunk rebuild per frame" ignores the idle path, which can mesh several chunks per idle period plus a forced one every 250 ms | CW3-02 | Must fix (code or L87) |
| R3-04 | Major | CrazyGames / technical (L42, P0) | [R2-24] The shipped page drops the -moz- and -ms- user-select prefixes that L42 claims | CW3-03 | Must fix |
| R3-05 | Major | Events / Wendy | Wendy passes off screen when her event starts while the player rides or shops; the banner and the Inspector still announce her | B3-01 | Must fix |
| R3-06 | Minor | FTUE / Inspector | The 10 m line, the "Money for dirt" first-sell line and the first-purchase line never play in a normal first session | B3-02, R3A-07 | Can ship |
| R3-07 | Minor | FTUE / writing | 38 of 40 find lines open by repeating the find's name, which now sits right above them in the same card | W3-03 | Can ship |
| R3-08 | Minor | Return card / copy | [R2-34] The return card opens on a dangling "Meanwhile," when no pet earned coins | W3-01 | Must fix (regression, two strings) |
| R3-09 | Minor | Art / pets | The first pet sits on the miner's head in vertical shafts and in the lift | B3-03 | Can ship |
| R3-10 | Minor | Writing / Dino Nest | The Inspector says the nest's egg was "In solid rock" right after the room card's egg line | W3-02 | Can ship |
| R3-11 | Polish | FTUE / Hole Grade | The grade verdict is readable for only ~1.5 s before the hub slides over it | B3-07 | Can ship |
| R3-12 | Polish | FTUE / discovery cards | On column 25 the Miner's Camp card waits behind the Old Phone card and lands 5.5 s late, after the miner has left the room | R3A-03 | Can ship |
| R3-13 | Polish | FTUE / room art | Room props (hut, lantern, note) can pop in up to ~1.5 s after the room opens | R3A-06 | Can ship |
| R3-14 | Polish | FTUE / Museum | [R2-31] The first plinths, the Rubber Duck's included, sit off-screen left of the normal lawn view | R3A-04 | Can ship |
| R3-15 | Polish | FTUE / Inspector timing | "Backpack’s full. Anything you dig now, the hole keeps." plays after the player has already called the lift | B3-04 | Can ship |
| R3-16 | Polish | FTUE / banners | NEW DEPTH RECORD pre-empts the one-time layer banner, which then lands after the Inspector's layer line | B3-05 | Can ship |
| R3-17 | Polish | FTUE / writing | Five find lines still echo their own card's joke (Half Sandwich is in the first minute) | W3-04 | Can ship |
| R3-18 | Polish | FTUE / UI copy | Three small copy fixes: "Ore ×2 for 5:00!", "no Commons", a missing comma | W3-08 | Can ship |
| R3-19 | Polish | CrazyGames / ads off | With video rewards off, the cave-in panel keeps an empty button-sized gap | R3A-11 | Can ship |
| R3-20 | Polish | CrazyGames / SDK pairing (L52, L63) | Ride down from the hub sends `gameplayStart`, then `gameplayStop` 0.1–1 s later, when the ride offers Skip | CW3-05 | Can ship |
| R3-21 | Polish | CrazyGames / ad copy | The ride's ad copy uses a term the player never saw ("Video skip"); "Skip ride" does not say "Watch ad" | W3-07 | Can ship |
| R3-22 | Polish | CrazyGames / layout (L35) | "HERE COMES WENDY" banner overlaps the depth panel at 800×450 and 821×462 | R3A-09 | Can ship |
| R3-23 | Polish | CrazyGames / layout (L35) | At 821×462 the Inspector bubble overlaps the backpack bar | R3A-10 | Can ship |
| R3-24 | Polish | CrazyGames / checklist | Four CrazyGames rules the code meets have no COMPLIANCE.md line | CW3-07 | Can ship |
| R3-25 | Polish | Process / compliance tool | Any substring of a bold topic or heading counts as a decision title; numbered or '+' items are not counted | CW3-04 | Can ship |
| R3-26 | Polish | Deliverables (SPEC §21) | Layer and Gerald screenshots carry test artifacts: the dig hint, stale certificates and banners | R3A-12 | Can ship |
| R3-27 | Polish | Save / offline earnings (L76) | Closing or reloading the page while the return card is open loses the offline payout | CW3-06 | Can ship |
| R3-28 | Polish | Gerald reveal | [R2-29] The GERALD banner lands after the camera has left his face, in the same frame as the certificate and the rebirth toast | R3A-05 | Can ship |
| R3-29 | Polish | Writing / Gerald | The GERALD banner's subline repeats the reveal line a few seconds later | W3-05 | Can ship |
| R3-30 | Polish | Rebirth / toasts | A held overtake toast from Field #1 shows on the fresh Field #2 lawn ("+66.5K coins" with 0 coins, #8/8) | R3A-08 | Can ship |
| R3-31 | Polish | Juice / toasts | "Epic ore!" toasts are on screen about half the time while digging in the Void | B3-06 | Can ship |
| R3-32 | Polish | UI copy / toasts | Two toasts repeat the Inspector line that fires at the same moment | W3-06 | Can ship |

**Counts:** 0 blockers, 5 major, 5 minor, 22 polish (32 in all). Of these, 5 continue round 2 items (R2-16, R2-24, R2-29, R2-31, R2-34). 6 are must-fix.

**Severity notes:**
- R3-02 merges CW3-01 (major by the walk rule: a P0 line marked ✅ that its own numbers contradict) and R3A-02 (minor: the real spikes). Ranked major for the L86 claim; the player impact is real but bounded.
- R3-03 and R3-04 are major only by the walk rule. Their player impact is low: unmeasured for R3-03, none on current browsers for R3-04. They rank above R3-05 only because CrazyGames-approval items come first within a level. By player impact alone, R3-05 is the bigger problem. Both have cheap fixes.
- R3-06 merges B3-02 (minor) and R3A-07 (polish). B covers two seed lines and more runs, so minor.
- R3-08 is minor but must fix: the round 2 rewrite caused it, it hits most returning players who left before their first pet, and the fix is two strings.
- R3-01 contradicts CUT_CORNERS 0b, which says a player who steps sideways before the first sale sells first at 1:45–2:30. Measured: 2:48–2:57, and the duck is lost. So it is reported as new, not as a known limitation.
- R3-05 contradicts DECISIONS "When Wendy passes", whose stated aim is that "A player who is in the hub at the slot start still sees her." B's run shows that player does not.

### Major

#### R3-01 · One step or an off-centre click on the fresh lawn before the first dig loses the FTUE (R3A-01)

**What happens:** The first-minute guarantees exist only in column 25 (DECISIONS.md "FTUE spawn column is exact": x = 25, rows 0..22, Common ore at row 2, worm at row 4, duck at row 6). The round 2 side band covers x 23–27 only from 30 m down. On a fresh lawn with no open shaft, dig input digs where the miner stands. A pointer held on the grass 2 or more cells to the side walks him there first. So any sideways step before the first dig moves the first hole off the FTUE column.

**Measured (Browser A, fresh save, 46 s each unless noted):**
- Control, Space only: backpack full 10/10 at 27 s, duck at 8.7 s.
- Mouse held on the grass 2 cells right: hole at x 27. 31 m, backpack 2/10, no duck.
- D held 350 ms on the lawn, then Space: hole at x 28 (a wall column). 22 m, 5/10, no duck (TV Remote at 11 m instead). Screenshot: `.scratch/qa3/shots/a40-walkD-end.png` (22 m, backpack 5/10, checked by this synthesis).
- 800×450 touch, ▶ held 400 ms, then a playfield hold: hole at x 29. 19 m, 4/10, no duck.
- 4-minute run LAWN-D (D for 350 ms, then hold Space, E to sell): first sell 177.4 s, first purchase 177.9 s, no duck in 240 s. With the shovel, Clay wall blocks took about 6 s each (26 m at 61 s, 39 m at 142 s). The 504-coin camp chest came at 146 s, but nothing could be bought until the backpack filled.
- Run EARLY-D (D held 800 ms at 1 m, moving to x 26): first sell 168.1 s, no duck.

**Evidence:**
- `src/player/controller.ts:274-285`: a held pointer walks while the cell is more to the side than below. `:292-298`: a sideways input on the surface always walks. `:304-325`: dig-down on a lawn with no return point digs at the current x. (Lines checked by this synthesis.)
- DECISIONS.md "Lawn dig = Ride down": "Only a lawn with no open shaft (fresh field, after a rebirth) digs a new hole."
- CUT_CORNERS.md 0b: a player who steps sideways before the first sale sells first at 1:45–2:30. Measured: 2:48–2:57. The lost duck and the lawn-walk path are not recorded anywhere.
- Every sim profile steps only after the first sell (verify log: "Stepped over to x = 26 at 1:01, 20 m"; the same for x 27 and x 24). No e2e test steps before the first dig.
- Artifacts: `.scratch/qa3/a40-*.json`, `a01-LAWN-D.json`, `a01-EARLY-D.json`.

**Why it matters:** For a new player who tries the walk controls before digging, SPEC §13 fails (duck within the first 8 m and minute, ore at the 3rd block, worm at the 5th, a full backpack by about 40 s). So does SPEC §4 (first sell 0:45–1:30, first upgrade by 2:00). Trying the walk keys is a common first action: A/D or the arrows on desktop, the big ◀ ▶ buttons on mobile. A mouse player who holds click on the grass beside the miner hits it too. The player then waits about 3 minutes with nothing to buy, at the moment most first sessions are lost.

**Fix:** While no shaft is open on a fresh field, make the first dig-down input on the lawn walk the miner to x = 25 and dig there, as Ride down already auto-walks. Or place the FTUE column content (rows 0–22) in whichever column the first hole starts. Add a sim profile and an e2e test that tap A/D (or hold ▶) for about 0.4 s before the first dig. Assert the duck by 60 s and the first sell by 1:30. Correct the CUT_CORNERS 0b numbers.

#### R3-02 · [R2-16] Game JS is over the 4 ms budget at p95, single frames reach 36.6 ms, and L86 is marked ✅ (CW3-01, R3A-02)

**What happens:** SPEC §18 sets "≤ 4ms of JS update per frame". The sim step alone meets it at p95. Game JS as a whole does not, and single frames go far over. COMPLIANCE L86 is marked ✅ while its own cited figures show game JS p95 5.50 ms.

**Evidence:**
- Verify perf probe (4×, 197 frames): sim update p95 2.70, max 8.70 ms. Game JS p95 6.20, max 36.60 ms. Worst frame at t 7.61 s: 36.6 ms, of which `ui` 35.8 ms, with no bus events (`.scratch/qa3/verify.log`, "PERF worst frames").
- A's real play, W1 (fresh 65 s, 1030 frames): game JS p95 4.70 ms. A 17.1 ms sim frame on the first dig (`surface:left`, `block:hit`, `player:digStart`). An 18.7 ms `renderJs` frame on a plain `block:broken` at 51.8 s. An 11.0 ms `ui` frame with no events. 4 frames over 16.7 ms; 71 of 1030 frames over 4 ms of game JS.
- W2 (Stone): `renderJs` 15.4 ms and `ui` 9.7 ms frames with no events. W3 (Dino Nest): game JS p95 6.60 ms.
- COMPLIANCE.md:86 cites the round 2 run (195 frames): game JS avg 1.68, p95 5.50 ms, and 5 frames over 16 ms, the worst a 31.5 ms sim frame and a 22.7 ms UI frame. It does not say which metric or statistic the ✅ rests on. No log of that run is saved; the newest older logs predate the round 2 fix.
- The probe cannot see idle-callback work. PerfProbe times the fixed steps and the render hook only (`src/main.ts:232-279`; `src/core/loop.ts:80-109`). `requestIdleCallback` work is never measured: far-chunk prefetch with a 250 ms timeout (`src/render/renderer.ts:61, 118`; `src/render/chunks.ts:137-151`), IdleJobs with a 1000 ms timeout (`renderer.ts:135`), and sound baking.
- The hot-loop allocation spot-check held (CW).

**Why it matters:** On the low-end Chromebook target, the 35.8 ms throttled frame is roughly a 9 ms frame: a visible hitch. The CrazyGames technical page says Chromebook versions are disabled when they don't run smoothly on a 4 GB device (paraphrased). The `ui` spikes carry no events, so `perfWorst` cannot name their cause. And a P0 checklist line that is not true as written breaks the §0.4 definition of done.

**Fix:**
- Before submission, at least make L86 honest. Say which metric and statistic it is judged on. If frames above 4 ms are accepted, mark it ⚠️ P0 with a recorded DECISIONS limitation. Save the verify log it cites.
- Then: profile `ui.update` for the no-event spikes (10 Hz HUD or board rebuilds, deferred card DOM work, GC). Add the ui sub-parts (hud, board, cards, toasts) to `perfWorst`. Move the first-dig work on `surface:left` and the chunk job behind the 18.7 ms `renderJs` frame to idle time. Time `IdleJobs.run` and `ChunkManager.idleRun` in the probe.

#### R3-03 · "≤ 1 chunk rebuild per frame" ignores the idle path (CW3-02)

**What happens:** COMPLIANCE.md:87 (✅ P0) says "≤ 1 chunk rebuild per frame". The in-frame path keeps that limit: `src/render/chunks.ts:252` `while (done < this.opts.maxBuildsPerFrame)`. The idle path added in round 2 does not. `idleRun` (`chunks.ts:137-151`) loops while `timeRemaining() >= IDLE_ROOM_MS` (3 ms, `chunks.ts:92`), and the last slice of each job meshes a chunk. So several far chunks can be sampled and meshed in one idle period. On a page that is never idle, the 250 ms timeout (`renderer.ts:61, 118`) forces one job anyway (`d.didTimeout ? n >= 1`), as a task between frames, on top of that frame's in-frame job. The `chunks.ts` header comment (lines 10-14) and DECISIONS "Far chunks in idle time" describe this design; L87 neither mentions nor cites it.

**Why it matters:** Major by the walk rule. The player impact is unmeasured, because the probe does not time idle work (R3-02). On a fast machine idle meshing is harmless. On a busy low-end device the forced job adds chunk work between frames during fast camera moves such as rides.

**Fix:** Either (a) allow at most one chunk job per animation frame across both paths: skip the idle job when the frame already built one, and run at most one job per idle period. Or (b) keep the design, mark L87 ⚠️ P0 with `Recorded limitation: DECISIONS.md "Far chunks in idle time"`, and time the idle jobs in the probe.

#### R3-04 · [R2-24] The shipped page drops the -moz- and -ms- user-select prefixes (CW3-03)

**What happens:** COMPLIANCE.md:42 (✅ P0) claims `user-select: none` with the `-webkit-`, `-moz-` and `-ms-` prefixes. The source `index.html:19-22` has all four declarations. Vite's CSS minifier removes two. The built `dist/index.html` (08:51) and the `index.html` inside the 09:00 zip both contain `html,body{overscroll-behavior:none;-webkit-user-select:none;user-select:none;…}` (re-checked by this synthesis). `src/ui/styles.ts:27`, also cited, has only `-webkit-user-select:none;user-select:none` on `.dh-ui`. The CrazyGames technical page tells developers to add `user-select: none`, with vendor prefixes, to the body (paraphrased).

**Why it matters:** Major only by the walk rule: the P0 claim is false for the shipped build. Real player impact is none: current Firefox honours the unprefixed property, `-ms-` mattered only for old Edge, and `-webkit-` is there.

**Fix:** Put `-moz-user-select:none;-ms-user-select:none` in the runtime CSS string in `src/ui/styles.ts`, on an `html,body` rule. JS strings are not run through the CSS minifier. Or set `build.cssTarget` so the minifier keeps them. Re-check `dist/index.html` after `npm run build` and quote the built file in L42.

#### R3-05 · Wendy passes off screen when her event starts while the player rides or shops (B3-01)

**What happens:** The Worm Migration banner "HERE COMES WENDY" shows at the slot start. Her pass runs on game time from the slot start, or from the first unpaused step after the hub, which is often the ride down (DECISIONS "When Wendy passes"). The camera pan to her is skipped while the miner is at the surface or in the lift (`src/render/renderer.ts:433`: `if (p.atSurface || p.lift.state !== 'none' || …) return;`, checked by this synthesis). So when the event starts during a ride or a shop visit, she passes while the camera follows the cage. Then the Inspector says "That was Wendy. She’s harmless. Mostly."

**Evidence:**
- B desktop at 6:40: the banner appeared at 15 m during the ride up (`.scratch/qa3/b/shots/d-400-new-banner.png`). Then the hub, then the ride down. Wendy was never on screen. Her tunnel was found later at about 96 m (`d-451-p.png`).
- Controlled probe (`.scratch/qa3/b/probeWendy.json`): lift called at 80 m, event 0.3 s later. `wendy:start` at 3.0 s and `wendy:end` at 11.0 s, both while the cage rode up from 80 to 37 m (`shots/probe-wendy-ride-6s.png`). The Wendy line played at 17.9 s.
- Exposure: in B's 10-minute desktop run the miner was riding or in the hub for about 230 s of 600 s (about 38%).
- e2e test 12 teleports to 30 m and triggers the event there (`e2e/game.spec.ts:322-338`), so it cannot see this.

**Why it matters:** Wendy is a headline character and the showcase of the shared clock. Roughly 1 first sighting in 3 promises a giant worm, shows nothing, then has the Inspector talk about her. The player is left asking where she was, and the best 8 s of the event is lost. DECISIONS says a player in the hub at the slot start still sees her; B's run shows they don't.

**Fix:** Start her pass only when the miner is underground, settled (`lift.state 'none'`) and no full panel is open, within the event's 90 s window. Place her 5–15 m below the miner at that moment. If the window closes first, skip the pass and the line. Show the banner when her pass starts, not at the slot start. Alternatively, during a ride, put her tunnel just below the cage and pan; the player has no control then anyway.

### Minor

#### R3-06 · The 10 m line, the first-sell line and the first-purchase line never play in a normal first session (B3-02, R3A-07)

**What happens:** Every recorded first session opens the same way: `insp.firstDig.0` at 2.5–2.7 s, then an overtake line (`insp.overtook.0`) at 21–23 s. `insp.depth10`, `insp.firstSell` ("Money for dirt…") and `insp.firstPurchase` were never said. 10 m is reached at about 11 s, inside the 20 s gap after the first-dig line. By the next slot the miner is past 15 m, so the line is stale (`src/characters/inspector.ts:294`, `depthLineSlackM` 5 at `:61`) and past the 8 s moment TTL (`:69`). The first sell, at about 0:34–0:38, falls inside the gap started by the overtake line. Game time is paused while the hub is open, so the gap cannot run out there. Ride down then makes the `surfaceOnly` line stale (`:298`).

**Evidence:** B: desktop 10:00, touch 5:00, a 110 s test run and 2 stamp probes (`.scratch/qa3/b/d-events.json`, `t-events.json`, `probeStamp.json`). A: 6 fresh runs (a01 D, A, EARLY-D, LAWN-D; a09 touch; a08). e2e test 7 lines: firstDig, the duck card, `overtook.0`. Caveat: A's bot pressed Ride down within 1 s of selling; a player who stays on the lawn past about 0:41 was not tested.

**Why it matters:** Two of the SPEC §11.3 seed lines, from moments §11.2 names as triggers, are out of reach for almost every player. This is a side effect of the round 2 fix for R2-07 (moment lines expire).

**Fix:** Treat `depth10` and `firstSell` as once-ever beats that may skip the gap, like the Gerald reveal, and record it in DECISIONS. Or show the first-sell line with the Hole Grade stamp or in the hub header, as find lines now live in their cards. Or, in a fresh save, hold the first overtake line until after the first sell.

#### R3-07 · 38 of 40 find lines open by repeating the find's name (W3-03)

**What happens:** Since round 2 the find card shows the title (the find's name), the description and the Inspector strip together (`src/ui/panels/cards.ts:161-176`). 38 of the 40 `insp.find.<key>` lines (en.ts:275-314) still start with the name; only `stoneDuck` and `headInspectorClipboard` don't. Example: "Car Keys / Someone, somewhere, is still checking their pockets. / HOLE INSPECTOR: Car keys. I’ll hand them in…". `tests/f-writing-content.test.ts:333` still forces each line to name its find "so it reads right after the card has gone (R1-12)", and `src/content/doc.ts:107` repeats that rule. That reason went away with DECISIONS "Inspector lines in discovery cards".

**Why it matters:** A new player sees 5–10 of these cards in the first 15 minutes (duck at 6 m, Car Keys at 12 m, sandwich at 13 m, sock at 23 m, Old Phone at 39 m). Each one says the name twice in a row, and by the third card it reads as a tic.

**Fix:** Drop the opening name sentence, keeping it in `rubberDuck` (the SPEC seed), `stoneDuck` and `headInspectorClipboard`. Turn test `:333` into the opposite rule (a line must not repeat its card's title), update `doc.ts:107` and regenerate CONTENT.md. All 37 trimmed lines are in "Writing".

#### R3-08 · [R2-34] The return card opens on a dangling "Meanwhile," (W3-01)

**What happens:** `return.passed` (en.ts:793) is "Meanwhile, {crews} dug past you." and `return.passedMore` (794) starts the same way. `src/ui/panels/returnCard.ts:104-106` hides the "Your pets mined {coins} coins while you were away." sentence when coins are 0, but line 112 still shows the passed line. `src/game.ts:139` opens the card when coins are 0 but crews passed. Only equipped pets earn offline. So a returning player with no pet sees one sentence, "Meanwhile, Drill Sergeants and Rock Bottom dug past you.", above "Back to it". The card's aria-label is the same sentence (`returnCard.ts:113-115`).

**Why it matters:** The first egg comes at 2:27–7:10 in the sim (6:55 in B's desktop run), so this hits most early quitters who come back. The welcome-back card starts mid-thought. The R2-34 rewrite caused it, and the browser lanes tested the return card only with a pet.

**Fix:** Add twin keys for the no-coins case and pick them by `c > 0` at `returnCard.ts:112`: `return.passedAlone` "While you were away, {crews} dug past you." and `return.passedMoreAlone` "While you were away, {crews} and {n} more crews dug past you." Keep the "Meanwhile," keys for when the pets sentence is shown.

#### R3-09 · The first pet sits on the miner's head in shafts and in the lift (B3-03)

**What happens:** After the first hatch, whenever the miner digs straight down or waits on a block, pet 1 sits on top of his head and pet 2 floats above. In the lift the pet rides on his helmet, although `src/characters/pets.ts:4` says "they sit at his feet while the lift rides". In sideways tunnels the pet sits beside him correctly.

**Evidence:** `.scratch/qa3/b/shots/zoom-d451-miner.png`, `zoom-d594-miner.png`, `zoom-pets-montage.png` (frame 2; frames 1 and 4 show the correct sideways case), `zoom-d531-cage.png` (lift).

**Why it matters:** From the first egg on, the player's own character usually wears a mole as a hat. Digging down is the main action and the lift is the main transition. The helmet lamp, the miner's identity, is covered. It looks like a bug, not a feature.

**Fix:** When the trail is vertical, offset each pet sideways (±0.35–0.45 cells) and down to the miner's feet, or draw pets behind the miner and below head height. Fix the lift seat so pets really sit at his feet.

#### R3-10 · At the Dino Nest the Inspector says the egg was "In solid rock" (W3-02)

**What happens:** Room loot is taken on entry, which emits `egg:found` for the nest egg (`src/world/roomLoot.ts`; `src/economy/economy.ts:291-293`). The Inspector fires `eggFound` on every `egg:found` (`src/characters/inspector.ts:517`), variant 0 first: `insp.eggFound.0` (en.ts:179) "An egg. In solid rock. I’m not asking how." The room card has just shown `insp.room.dinoNest.0` (en.ts:194) "A nest! There’s an egg. Take it home. I think you’re a parent now." Card lines skip the bubble's 20 s gap, so when the gap is free both lines land within about a second. For a player who mostly holds Space, the nest egg is usually the session's first egg. `insp.eggFound.2` (181) "…Well, warmer than rock." has the same problem.

**Why it matters:** At one of the three Buried Rooms (about 9–23 min in the sim), two egg lines arrive at once, and the second contradicts the screen.

**Fix:** Best: skip `eggFound` when the egg cell is inside a room footprint (`egg:found` carries x and y). Otherwise reword both variants so they work in a room (see "Writing").

### Polish

#### R3-11 · The grade verdict is readable for only ~1.5 s (B3-07)
`grade:stamped` at 30.70 s, hub open at 32.25 s, at 1280×720 and 800×450 alike (`.scratch/qa3/b/probeStamp.json`). Verdicts are about 10 words. `shots/stamp-s1280-300.png` shows the stamp clearly; `stamp-s1280-900.png` shows the half-faded verdict over the Pickaxe card. The grade joke, one per trip and a core Inspector beat from the first trip, is cut off for most readers. Fix: hold the stamp and verdict about 2.5–3 s before the hub opens, or let a tap skip ahead; fade the stamp out fully before the hub slides in.

#### R3-12 · The Miner's Camp card lands 5.5 s late on column 25 (R3A-03)
Hold Space on x 25 (`a08.mjs`): Old Phone found at 55.8 s, its card on screen 56.0–62.1 s. The camp is entered at 56.9 s, but its card appears at 62.4 s, with the miner at 48 m, below the room (rows 40–44). Shots: `.scratch/qa3/shots/a02-camp-x25-3500ms.png`, `a02-camp-x25-end.png`. The phone sits directly above the camp at (25, 39), so this happens to every hold-Space player on the spawn column. Fix: let a room card pre-empt or shorten a find card queued less than about 2 s earlier, or stack both. Or move the Old Phone off (25, 39).

#### R3-13 · Room props can pop in up to ~1.5 s after the room opens (R3A-06)
`.scratch/qa3/shots/a01-D-card-3.png`: the miner inside the Miner's Camp at 43 m with the card up, and the room empty. `a02-camp-x23-0ms.png`: empty at discovery; `a02-camp-x23-1500ms.png`: hut, lantern and note present, but the miner is already below the floor. Intermittent (the x 24 and x 25 shots at 0 ms had the hut). DECISIONS "No builds inside discovery events (R1-11)" builds props one unit per idle period. Fix: build each room's props when its chunk comes within range (room depths are fixed), as is done for Gerald.

#### R3-14 · [R2-31] The first plinths sit off-screen left of the lawn view (R3A-04)
Plinth slots run from world x 12 to 20.5 (`src/core/field.ts:113`, `x0 = DIG_MIN_X − 9`), and the duck (id 0) is at x 12. At 1280×720 with the miner at the sell stand (x 28), x 12 is at screen x −123 and x 14 at −23 (`a31.mjs`). The duck plinth comes into view only after walking left to x 21 (`.scratch/qa3/shots/a31-stand.png` vs `a31-walked-left.png`). B saw the Museum and plinths at 1280×720 (`.scratch/qa3/b/shots/test-100-lawn-after-x.png`, `d-430-p.png`), so later slots are visible; the first ones are not. SPEC §10.4's "your lawn fills up over time" goes unseen for the first finds. Fix: fill plinth slots from the Museum outward, or by discovery order. Or frame the lawn camera to include the first plinth row.

#### R3-15 · The backpack-full line plays after the lift is called (B3-04)
The backpack-full hint makes players press the lift within about 1 s, so `insp.backpackFull.0` ("Anything you dig now, the hole keeps.") lands during the ride: desktop 2:44.7 at 56 m riding up, touch 1:31.3 at 4 m riding up, and `backpackFull.1` at 8:37.8 riding. That is 3 of 3 cases (`d-events.json`, `t-events.json`). Fix: drop a queued `backpackFull` line once a ride starts (like `surfaceOnly`), or reword variant 0 so it also fits a ride.

#### R3-16 · NEW DEPTH RECORD pre-empts the one-time layer banner (B3-05)
Entering Clay on desktop: "NEW DEPTH RECORD 26m" at 0:51.2, the Inspector's "Clay. Wonderful." at 0:52.1, and the "CLAY · 25m" banner only at 0:53.5 at 28 m. Touch: the same order (0:51.1 / 0:51.6 / 0:53.4). Stone: record banner at 4:46.0, "STONE · 75m" at 4:48.3 (`d-log.jsonl`, `shots/d-051-new-banner.png`, `d-054-new-banner.png`). The once-per-layer moment plays second to a banner that repeats every trip. Fix: when a layer entry and a record land on the same metre, show the layer banner first, or merge them ("CLAY · 25m" with "New record" as the subline).

#### R3-17 · Five find lines still echo their own card's joke (W3-04)
`halfSandwich` (en.ts:277) puts a second "Don’t" beat under the card's "Still warm. Don’t think about it.", and its card often comes right after Car Keys' card, both ending on a "form" joke. `fireExtinguisher` (308) repeats the card's joke; `iceCube` (309) restates the card's setup; `universeApplication` (313) repeats "pending"; the duplicates line `insp.find.0` (161) sits under "Already in the Journal: +{coins}". The sandwich is in the first minute; the others are 700 m or deeper. Rewrites in "Writing".

#### R3-18 · Three small copy fixes (W3-08)
`toast.oreBoost` (en.ts:835) shows as "Ore ×2 for 5:00!", which reads like five o'clock (`screenshots/ads-basic-launch-hub.png`). `eggs.fossil.desc` (734) says "no Commons", which a 10-year-old will not parse; every player who reaches the Dino Nest sees it. `insp.gerald.knock.0` (241) lacks a comma after "No". Rewrites in "Writing".

#### R3-19 · With video rewards off, the cave-in panel keeps an empty gap (R3A-11)
`.scratch/qa3/shots/a32-1280x720-cavein.png` (default mock, ads off for the session): a blank slot of about 60 px between the notice "Video rewards aren’t available this session. Coin options below." and "Pay 9: keep backpack". The hidden `cavein-ad` button still measures 429×51. The panel looks like a button failed to load, at a tense moment, in every Basic Launch or ad-blocker session with a cave-in. Fix: use `display:none` for a hidden rewarded button in the cave-in pair, keeping the twin's size rule for when both show.

#### R3-20 · Ride down from the hub sends a sub-second gameplay segment (CW3-05)
`Hub.rideDown` calls `this.hooks.close(); ctx.player.rideDown();` (`src/ui/hub.ts:320-321`). Closing the hub unblocks `panel:hub`; with no ride hold yet, the gate sends `gameplayStart` (`src/platform/gameplay.ts:38-46, 64-67`). The miner then auto-walks to the lift with no player control (`src/player/controller.ts:599-607`). When the ride starts, RideOverlay takes `sdkHold('ride')` at its next 10 Hz pass (`src/ui/panels/ride.ts:117-140`), which sends `gameplayStop` 0.1–1 s after the start. This happens on every Ride down whose ride is over 6 s with Skip ready (most rides past about 30 m). `tests/integration.test.ts:314-325` calls `rideDown()` with the hub already closed, so it never sees the pair. No rule is broken (starts and stops still alternate), but each such ride adds a tiny no-control gameplay segment to CrazyGames' data. Fix: in `Hub.rideDown`, take `sdkHold('ride')` before closing the hub when a Skip will be offered, and let RideOverlay adopt or release it. Add the hub Ride-down path to the pairing test.

#### R3-21 · The ride's ad copy uses a new term and does not say "Watch ad" (W3-07)
`ads.rideAdblockNotice` (en.ts:636) says "Video skip is off because an ad blocker is on." The player has never seen "Video skip"; the button they would know is "Skip ride" (`ride.skip`, 779), and it is hidden at that moment. The same idea is worded two ways ("because an ad blocker is on", 632 and 636; "while an ad blocker is on", 635). The ride's rewarded button says only "Skip ride" with the video icon, while the other three say "Watch ad" (638, 786, 797). A player may tap "Skip ride" without expecting an ad. Rewrites in "Writing".

#### R3-22 · "HERE COMES WENDY" overlaps the depth panel on small screens (R3A-09)
`screenshots/touch-800x450.png` (e2e boot during a Worm Migration): the banner title runs over the lower-right corner of the depth panel, beside "Best 0m". Measured title box: CSS [187,58,613,104] at 800×450 and [176,57,645,107] at 821×462; the depth panel ends at about x 228–231, y 91. Overlap about 41×33 px. Bears on COMPLIANCE L35 (layout at every §15 size). Fix: cap the banner width at small sizes, scale the font down, or start the banner below the top HUD row.

#### R3-23 · At 821×462 the Inspector bubble overlaps the backpack bar (R3A-10)
Bubble at CSS [11,366,266,451], backpack bar at [255,409,566,451]: an 11×42 px overlap over the backpack icon (`.scratch/qa3/shots/a99-821-bubble-backpack.png`; also in `screenshots/size-821x462-underground.png`). Bears on L35. Fix: at this width, cap the bubble's max-width so it ends left of the backpack bar, or shift the bar right while the bubble is up.

#### R3-24 · Four CrazyGames rules the code meets have no COMPLIANCE.md line (CW3-07)
iOS audio resume inside a user gesture (`src/audio/audio.ts:121, 631-634, 671-677`; `engine.ts:270-279`); safe areas in the app's fullscreen mode (`index.html` `viewport-fit=cover`, `src/ui/styles.ts:25` `--sat/--sar/--sab/--sal`); PEGI 12 (`tests/f-writing-content.test.ts` and the writing lane); guest login mid-session (no auth listener, but `/sdk/user` says games that use the data module are reloaded on login, and the board's `getUser()` at boot, `src/main.ts:213-216`, picks up the new user). A reviewer of COMPLIANCE.md would not see these covered. Fix: add one line each (iOS audio P0, safe areas P1, PEGI 12 P0, login via reload P1), citing the files above.

#### R3-25 · Compliance tool loopholes (CW3-04)
Same class as R2-28, smaller. `hasDecision` builds `\*\*[^*\n]*TITLE[^*\n]*\*\*` and `^#{1,6}[^\n]*TITLE` (`tools/compliance.mjs:36-43`), so `- ⚠️ P0 · broken. Recorded limitation: DECISIONS.md "e".` passes with a warning (so do "Lane" and "Ad"). `ITEM_LINE` `^\s*[-*|]` and `HAS_MARK` (`compliance.mjs:22-23`) skip numbered items, '+' bullets, wrong glyphs (✔️, ✖) and P0 lines with no mark, so `1. ❌ P0 · broken.` passes. The 30 self-check cases cover neither. Today's COMPLIANCE.md uses neither loophole. Fix: match the whole bold topic or heading and require a title of 3 or more words; treat any list marker (-, *, +, 1.) followed by a tier token as an item and fail an unknown mark; add self-check cases for each.

#### R3-26 · Layer and Gerald screenshots carry test artifacts (R3A-12)
`screenshots/gerald.png`: "Hold Click or Space to dig" over Gerald's belly plus an "Epic ore!" toast. `layer-3-stone.png`, `layer-4-basalt.png`: the 100 m certificate card. `layer-5-crystal.png`, `layer-6-magma.png`, `layer-7-void.png`: the 250 m certificate. `layer-7-void.png`: the GERALD banner at 1,120 m with Gerald off screen. `size-*-underground.png`: the "CLAY · 25m" banner partly hidden by the dig hint at 60 m. All come from the e2e teleporting without digging (`e2e/game.spec.ts` "every layer and Gerald"). These are SPEC §21 deliverables and show states a player never sees. Fix: in that test, dig one block first (or mark the dig hint seen), clear the card, banner and toast queues before each shot, and wait out the Gerald reveal hold before the Gerald shot. The hero shot (`capture-hero.png`) is clean.

#### R3-27 · Reloading during the return card loses the offline payout (CW3-06)
Coins are added only on `offline:collected` (`src/economy/economy.ts:307-308`). Every save write sets `s.lastSeen = now` (`src/core/save.ts:470`), including the `pagehide` and hidden saves (`src/main.ts:294-305`), and the save has no field for an uncollected payout. The next boot computes offline time from the new `lastSeen` (`src/game.ts:132-140`). Example: back after 2 h, the card shows "Your pets mined 324 coins", reload within 15 s: no card next time, and the 324 coins are gone. A tab switch alone is fine. Rare, but it loses a whole offline payout. CUT_CORNERS #4 covers rides and the cave-in, not this. Fix: in the `pagehide`/hidden handler, collect an open return card (plain Collect, no ad) before saving; or save the pending payout and re-open the card on the next boot.

#### R3-28 · [R2-29] The GERALD banner lands after the camera has left his face (R3A-05)
`a29.mjs`, 1280×720, Diamond Drill +4 (a realistic tool at 1000 m). During the fall the camera frames Gerald's face with the reveal line (`.scratch/qa3/shots/a29-1280x720-t44-reveal-500ms.png`). When the held banner appears, the miner is on the cavern floor and the face is off the top of the screen. The "Hole Certificate · 1,000m" card and the toast "You can wake Gerald now: Rebirth tab, at the surface." appear in the same frame (`a29-1280x720-t44-reveal-1500ms.png`), then "THE VOID · 1000m". With a stronger tool, a hold-Space miner digs through the floor and the banner shows over empty Void (`a29-1280x720-reveal-4000ms.png`). B's reveal frames had no banner over his eyes, which agrees with the fixed part. Fix: show the banner low on screen, or as a small caption during the face shot. Stagger the certificate and the toast after it. Consider holding the camera on the face for the reveal time even if the miner keeps digging.

#### R3-29 · The GERALD banner's subline repeats the reveal line (W3-05)
`insp.gerald.reveal.0` (en.ts:254) "Ah. That’s Gerald. We don’t wake Gerald." is spoken at once. After the 3.5 s hold the banner shows `banner.gerald.sub` (855) "He is asleep. Keep it that way. Or don’t.", then the toast "You can wake Gerald now…". Three messages about waking him in about 5 s, at the game's biggest moment. Rewrite in "Writing".

#### R3-30 · A held overtake toast shows on the fresh Field #2 lawn (R3A-08)
`a15.mjs`: crews passed at 1014 m, ride up within 2 s, hub, Wake Gerald. On the new lawn "FIELD #2" shows together with "You passed Gem Grubbers! +66.5K coins", while the HUD shows 0 coins and the board shows You 8/8 at 0 m (`.scratch/qa3/shots/a15-field2-3000ms.png`). The passes came from the `setDepth` hook, but the mechanism (a merged overtake toast held through the hub and the cinematic) applies to any pass made shortly before riding up. Fix: drop pending toasts on `rebirth:done` / `world:reset`.

#### R3-31 · "Epic ore!" toasts are on screen about half the time in the Void (B3-06)
Void at 1040 m with a Laser, 15 s of holding Space: 13 ores, 3 Epic or better, and an "… ore!" toast visible in 51% of 200 ms samples (`.scratch/qa3/b/probeVoid.json`, `shots/probe-void-digging.png`). With a maxed Void Laser: 65% in the Void, 25% in Magma (`probeToast.json`). Epic+ is about 19% of Void ore (`balance.ts` `weightsByLayer` row 6), and Legendary+ always toasts (`src/ui/ui.ts:482`, `EPIC_TOAST_GAP_S` 2.5 at `:79`). Late game only. Fix: raise the toast threshold with depth (for example Legendary+ below 675 m, Mythic+ in the Void), or toast only the first Epic per trip.

#### R3-32 · Two toasts repeat the Inspector line at the same moment (W3-06)
`toast.guard` (en.ts:829) "Your {pet} took the hit. Backpack safe!" fires with `insp.caveIn.guard.0` (149) "Your pet took that cave-in on the chin…" on every session's first Guard save. `toast.escaped` (828) "Phew. Out just in time." can coincide with `insp.rumbleEscape.2` (140) "Phew. A cave-in that didn’t happen…". Rewrites in "Writing".

---

## COMPLIANCE.md walk

All 64 lines were checked against the code, SPEC §13/§15–§18 and the current CrazyGames docs (`/requirements/ads`, `/requirements/technical`, `/requirements/gameplay`, `/requirements/quality`, `/requirements/intro`, `/requirements/account-integration`, `/sdk/game`, `/sdk/video-ads`, `/sdk/user`, `/sdk/data`).

- **Result:** 57 verified, 3 partial (all P0: L42, L86, L87), 0 false, 4 left to the browser lanes or not checkable by the walk (L32, L35, L36 are visual; L85's numbers had no saved log).
- **Synthesis note on L85:** this round's verify log reproduces L85's figures exactly (17 draw calls at `gerald`, 53,862 triangles at `layer-3-stone`), so L85 holds.
- **Unit tests run during the walk:** 6 files, 115/115 passed.
- **The tool:** `npm run compliance` reports 64 items: 62 ✅, 2 ⚠️, 0 ❌. The ⚠️ lines are L67 (P0, recorded limitation "Basic Launch first tap") and L43 (Guideline, the Esc deviation). If L42, L86 and L87 were marked ⚠️ P0 without a recorded limitation, the tool would fail. That is the check working as intended.
- **Every CrazyGames path the walk traced holds:** gameplay start/stop pairing through the hub, cave-in, hatch, the blocking return card, midgame and rewarded ads (including the 120 s timeout and late callbacks), the rebirth cinematic with a hidden tab, the ride Skip SDK hold and the session shell. Also: the input lock during ads, mute only on `adStarted`, the four placements and their cooldowns, identical twins, the hide rules and notices for each error code, `onReward` returning false, the SDK device type, the save key and corrupt-save backup, `muteAudio` priority, no external links, and no player-facing English outside en.ts.

### P0 lines found partial

| Line | Claim (short) | Finding | Why | Ref |
|---|---|---|---|---|
| L86 | ≤ 4 ms JS update per frame | PARTIAL | Its own figures show game JS p95 5.50 ms; this round measured 6.20 ms and single frames to 36.6 ms. It does not say which metric or statistic the ✅ rests on. The probe cannot see idle-callback work. The cited run has no saved log. | R3-02 |
| L87 | ≤ 1 chunk rebuild per frame | PARTIAL | The in-frame path keeps the limit; the round 2 idle path can mesh several chunks per idle period, plus one forced job every 250 ms. | R3-03 |
| L42 | `user-select: none` with -webkit-, -moz- and -ms- prefixes | PARTIAL | True in the source `index.html`; the built page and the zip keep only -webkit- and the unprefixed rule. `src/ui/styles.ts` never had -moz- or -ms-. | R3-04 |

### Lines that hold on code but are qualified by the browser lanes

- **L23 (the first rows fill the backpack by about 40 s; a player who only holds dig keeps filling it):** true only when the first hole is dug in column 25. A player who steps once on the fresh lawn and then only holds dig had 2/10 to 5/10 at 46 s and first sold at 2:48–2:57 (R3-01). The walk checked this line on code and sim, which never step before the first dig.
- **Room loot (round 2's L14/L18 note):** now confirmed in play: loot paid on entry at x 22 to 28 (A, B).
- **L35 (layout works at all six sizes):** the e2e size pass passes, and R2-12's toast collisions are fixed. New overlaps: the Wendy banner over the depth panel at 800×450 and 821×462 (R3-22), and the bubble over the backpack bar at 821×462 (R3-23).
- **L36 (text legible at 800×450):** confirmed: smallest visible text 12.144 px on every screen A checked; e2e "tiny text: none".
- **L52 and L63 (gameplay pairing, ride SDK hold):** hold, with a sub-second start/stop pair on Ride down from the hub (R3-20).
- **L76 (save on `pagehide` and hidden):** holds, but a save while the return card is open drops the uncollected payout (R3-27).

### Out-of-date references (not findings)

- DECISIONS.md "Basic Launch first tap" still cites "COMPLIANCE L57"; the line is now L67.
- `CrazyPlatform.locale()` falls back to `navigator.language` before English. The result is still English, since only English ships.
- `CrazyPlatform.isOfflineMode()` treats a missing SDK field as "not offline". DECISIONS says "Unknown offline mode keeps the old behaviour", which holds only for platforms without the method.

### CrazyGames rules missing from COMPLIANCE.md

1. iOS audio: resume a suspended AudioContext inside a user gesture (met in code).
2. Safe areas in the CrazyGames app's fullscreen mode (met in code).
3. PEGI 12 (met; covered by the writing tests).
4. Guest login mid-session (met through the data module's reload).

Details and suggested lines: R3-24.

### Round 2 walk items: status

| Round 2 walk item | Now | Status | Evidence |
|---|---|---|---|
| L57 Basic Launch partial (R2-04) | L67 | fixed | Honest ⚠️ P0 with the recorded limitation "Basic Launch first tap"; the decision exists; the tool prints it as a warning. `?mockAds=basic` and `e2e/ads.spec.ts` cover the path. |
| L53 rewarded button on an active screen (R2-05, R2-11) | L63 | fixed | Return card blocks (`panel:return`); the ride uses the SDK-only hold. Small leftover: R3-20. |
| L45 ad input blocking (R2-06) | L55 | fixed | Keydown handler returns while busy; UI inert with focus on the spinner; `button()` ignores presses under the lock; A's key test in the browser. |
| Missing rules: SDK device type, ride adblock notice (R2-23, R2-25) | L41, L62 | fixed | Both lines exist and are true in code and in the browser. |
| L14/L18 hold only on column 25 (R2-01, R2-02) | renumbered; L23 | fixed for room loot; L23 qualified | Side band and room loot on entry work in play (x 22–28). L23 fails for a first hole off column 25 (R3-01). |
| L26 layout at six sizes (R2-12, R2-09, R2-33) | L35 | partly fixed | The round 2 collisions are fixed; two new overlaps at 800×450/821×462 (R3-22, R3-23). |
| L75/L76 stale perf evidence (R2-16) | L85, L86 | partly fixed | L85 now matches this round's verify exactly. L86 cites round 2 figures, but the line is partial (R3-02). |
| L28 layout reads (R2-27) | L37 | fixed | Coin target cached; L37 names the remaining reads. |
| L32 user-select prefixes (R2-24) | L42 | partly fixed | Source fixed; build drops two prefixes (R3-04). |
| L52 ride adblock notice (R2-25) | L62 | fixed | Ride notice shown; wording polish in R3-21. |
| Compliance tool "deviation" loophole (R2-28) | `tools/compliance.mjs` | fixed | Tier read from the token after the mark; 30 self-check cases. Smaller loopholes remain (R3-25). |

---

## Writing

**Scope:** every string in `src/ui/i18n/en.ts`: 726 strings (402 content, 324 UI).

**Hard rules: all pass.**
- No Inspector line mentions ads. Nothing fails PEGI 12, the brand rule or the real-person rule.
- Inspector and grade lines are at most 14 words; find descriptions at most 12. No dashes. British spelling and curly quotes throughout.
- Every control hint names a real key from `src/input/keyboard.ts` (Click/Space, A/D, ↑/W, E; ◀ ▶ ▲ on touch).
- `tests/f-writing-content` and `d-i18n`: 37/37 pass.

**Round 2:** all 22 keys in the round 2 Writing table landed word for word. R2-10, 18, 19, 20, 21, 35, 36 and 37 are fixed; R2-34 is partly fixed (R3-08). The four new strings (`ads.noAdSession`, `ads.noAdBlock`, `ads.rideAdblockNotice`, `toast.boughtLevel`) are neutral and never sarcastic about ads. `toast.boughtLevel` is wired correctly.

**New problems came mostly from moving find and room lines into the discovery card:** names said twice (R3-07), lines that echo their own card (R3-17), and the Dino Nest egg contradiction (R3-10).

**Flagged:** 3 minor and 5 polish items. Every rewrite below keeps its `{tokens}` and curly quotes, uses no dashes, and is within the word limits. After any content change, regenerate CONTENT.md.

| Key (en.ts line) | Now | Rewrite | Ref |
|---|---|---|---|
| new `return.passedAlone` (next to 793) | (none; `return.passed` "Meanwhile, {crews} dug past you." shows alone) | While you were away, {crews} dug past you. | R3-08 |
| new `return.passedMoreAlone` (next to 794) | (none; `return.passedMore` shows alone) | While you were away, {crews} and {n} more crews dug past you. | R3-08 |
| `insp.eggFound.0` (179) | An egg. In solid rock. I’m not asking how. | An egg. Down here. I’m not asking how. (8 words; or skip the trigger inside rooms) | R3-10 |
| `insp.eggFound.2` (181) | Egg found. Keep it warm. Well, warmer than rock. | Egg found. Keep it warm. Well, warmer than down here. (10 words) | R3-10 |
| `insp.find.halfSandwich` (277) | Half a sandwich. Don’t eat that. I’m not filling in that form. | Half a sandwich. Bag it. Label it. We never speak of this again. (13 words) | R3-17 |
| `insp.find.fireExtinguisher` (308) | A fire extinguisher. Against all this? I admire the optimism. | A fire extinguisher. I’ve ticked ‘fire safety’. Magma inspection complete. (10 words) | R3-17 |
| `insp.find.iceCube` (309) | An ice cube. In Magma. I’m not even writing that down. | An ice cube. Pop it in my flask, would you? Long shift. (12 words; calls back the flask in `insp.idle.3`) | R3-17 |
| `insp.find.universeApplication` (313) | An application for a universe. Pending. Same as my holiday request. | An application for a universe. Unsigned. I’ll send it back. Again. (11 words) | R3-17 |
| `insp.find.0` (161) | We’ve got one of these. The Museum says no. Have some coins. | Another one? The first one’s doing very well on its plinth. (11 words) | R3-17 |
| `banner.gerald.sub` (855) | He is asleep. Keep it that way. Or don’t. | Fast asleep, and roughly the size of a hill. | R3-29 |
| `toast.guard` (829) | Your {pet} took the hit. Backpack safe! | Your {pet} saved your backpack! | R3-32 |
| `toast.escaped` (828) | Phew. Out just in time. | Out just in time! | R3-32 |
| `ads.rideAdblockNotice` (636) | Video skip is off because an ad blocker is on. | Skip ride is off while an ad blocker is on. | R3-21 |
| `ads.adblockNotice` (632) | Video rewards are off because an ad blocker is on. Coin options below. | Video rewards are off while an ad blocker is on. Coin options below. (COMPLIANCE L62 quotes the old text; update it too.) | R3-21 |
| `ride.skip` (779) | Skip ride | Watch ad: skip ride (only if it still fits the 800×450 ride button pair on one line; otherwise keep it, the video icon is the CrazyGames convention) | R3-21 |
| `toast.oreBoost` (835) | Ore ×2 for {time}! | Ore ×2 is on: {time} left! | R3-18 |
| `eggs.fossil.desc` (734) | Dug out of the rock. Better odds: no Commons. | Dug out of the rock. Never hatches a Common. | R3-18 |
| `insp.gerald.knock.0` (241) | Hear that knocking? No you didn’t. Keep digging. | Hear that knocking? No, you didn’t. Keep digging. | R3-18 |

**R3-07: find lines without the name opener.** Keep `rubberDuck`, `stoneDuck` and `headInspectorClipboard` as they are. For the other 37, drop the opening name sentence (en.ts:276-313). Then reverse `tests/f-writing-content.test.ts:333` and update `src/content/doc.ts:107`. If R3-17's rewrites are taken, use the trimmed form shown here.

| Key | Trimmed line |
|---|---|
| `carKeys` | I’ll hand them in. Lost property is my second-favourite form. |
| `halfSandwich` | Bag it. Label it. We never speak of this again. |
| `singleSock` | I’ll file it with the others. I have a whole drawer. |
| `oldPhone` | If it rings, I’m not here. |
| `gardenGnome` | Put him back up top. He’ll only try again. |
| `messageBottle` | Not from me. I’d have used a form. |
| `treasureMap` | Finally, some paperwork I actually approve of. |
| `timeCapsule` | I’ve read the opinions. They haven’t aged well. |
| `dinoToothbrush` | Better bristles than mine. Let’s move on. |
| `tinyDoor` | I’ve slid a tiny form under it. |
| `ladder` | I’m not saying anything. I’m writing it down, though. |
| `snowGlobe` | Don’t shake it. Tiny you is busy. |
| `lavaLamp` | I had one of those. Then I grew up. Briefly. |
| `bottomSign` | Someone gave up here. Amateurs. Keep going. |
| `tvRemote` | Up top, a whole family just stopped arguing. |
| `jigsawPiece` | I’ll add it to my other unfinished projects. |
| `wellyBoot` | Clay’s keeping the other one as a deposit. |
| `pocketCalculator` | I’ll use it for your grade. I’d been using my fingers. |
| `kite` | I’d fly it, but the forecast down here is ‘ceiling’. |
| `sundial` | Without the sun, it’s just a very confident plate. |
| `bowlingBall` | Strike. Well, you struck it. That counts. |
| `cavePainting` | I’d frame it, but it’s attached to a cave. |
| `runnerUpTrophy` | I’ve got one. Best Clipboard, 1981. We don’t discuss it. |
| `libraryBook` | Not my department. Different stamp entirely. |
| `ancientComplaint` | Same handwriting as my neighbour. Probably a coincidence. |
| `giantTooth` | No fillings. Whoever lost it was very good at flossing. |
| `tuningFork` | Don’t tap it near the crystals. They get competitive. |
| `penguinBowTie` | Finally, someone dressed for an inspection. |
| `crystalBall` | I asked about my promotion. It went very cloudy. |
| `discoBall` | No dancing. This is a place of work. |
| `thermometer` | It’s not wrong. Drink some water. |
| `fireExtinguisher` | I’ve ticked ‘fire safety’. Magma inspection complete. |
| `iceCube` | Pop it in my flask, would you? Long shift. |
| `alarmClock` | Whoever owns it sleeps very, very heavily. |
| `gravityManual` | Page two says ‘see page one’. Typical. |
| `pocketBlackHole` | Technically, I should inspect it. I won’t. |
| `universeApplication` | Unsigned. I’ll send it back. Again. |

Room lines ("A camp!", "A nest!") read as reactions and can stay.

**Not rewritten here:** R3-06 (first-sell and 10 m lines) and R3-15 (`insp.backpackFull.0` during a ride) are timing problems. Their fixes are in the findings.

---

## Housekeeping

- **Browser A** started one `vite preview` on 127.0.0.1:4792 (PID 4044) and killed exactly that PID. Every Playwright browser it launched was closed. An earlier, unfinished attempt left scripts `r01.mjs` to `r11.mjs` in `.scratch/qa3`; A's new `lib.mjs` replaced theirs, so those old scripts no longer run. A's scripts are `a*.mjs`.
- **Browser B** checked that `dist/` was newer than the last commit and every source file, so it did not rebuild. It started one `vite preview` on 127.0.0.1:4792 (PID 20252) and killed it. No browser was left running.
- **Test-harness note from B (not a game bug):** with Playwright's `page.clock` installed, game time ran at about 0.3× wall time. Timed checks that use `page.clock` need care. B's offline-return shots used it and are still valid as visuals.
- **Compliance walk and writing review** ran unit tests and the compliance tool only, no browser. The writing review's one scratch script lived in its own scratchpad and touched no project file.
- **`playwright-cli close-all`:** not run by any lane or by this synthesis. No lane used playwright-cli, and on this shared machine that command could close other projects' sessions, which the machine rules forbid.
- **This synthesis** read the docs, the verify log, a few cited code lines (`src/player/controller.ts:268-330`, `src/render/renderer.ts:420-445`, `e2e/game.spec.ts:322-338`), the flagged en.ts strings, the cited COMPLIANCE.md lines, `dist/index.html`, the `index.html` inside the zip, and two cited artifacts (`.scratch/qa3/shots/a40-walkD-end.png`, `.scratch/qa3/b/probeWendy.json`). It ran only read-only shell commands and wrote only this file.
- **Changes.** No code, tests, tools or other docs were changed, and nothing was committed. `QA_REPORT_R1.md` and `QA_REPORT_R2.md` are unchanged. The working tree shows modified files under `screenshots/`, regenerated by the e2e run.
