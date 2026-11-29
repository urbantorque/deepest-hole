# QA report: round 2

SPEC §0.2 Phase 4 re-run, QA round 2. This report merges four independent QA passes. None of them wrote the code.

- **Browser A (regression check).** Ran the full `npm run verify`. Re-played every round 1 finding the way QA_REPORT_R1.md describes it. Probed ads, layout at 800×450 and 1080×607, perf under 4× CPU throttle, and the offline return. IDs `R2A-*`. Artifacts in `.scratch/qa2/` (`verify.log`, `r1xx.json/.log`, `shots/`).
- **Browser B (new player).** Played fresh games with real input only: 10 min on desktop at 1280×720, a 200 s pure hold-Space control run, and 5 min of touch at 800×450. Then visited late content through the `__dh` hooks. IDs `QB-*`. Artifacts in `.scratch/qa2/b/` (logs, JSON, `shots/`).
- **COMPLIANCE.md walk.** Checked all 63 lines against the code, SPEC §13/§15–§18 and the current CrazyGames docs. IDs `R2-CW-*`.
- **Writing review.** Read every string in `src/ui/i18n/en.ts` (722 strings). IDs `W2-*`.

Round 1 is kept as `QA_REPORT_R1.md`. Paths below are relative to the project root. e2e screenshots are in `screenshots/`.

## Verdict

**Not ready to submit.** `npm run verify` passes all 8 steps, with 0 page errors, and 33 of the 45 round 1 findings are fixed. But the R1-02 fix does not work, and that is now a blocker. The "dig sideways" hint is supposed to wait for the first sell. It waits only for any coins, and the first overtake bonus (+5 at about 0:08) counts. So in 10 of 10 fresh runs the hint showed at 0:10–0:15, before any sale. A player who follows it once leaves the only guaranteed ore column for good. Their first sell slips from about 0:40 to about 4:00, they skip the Miner's Camp chest, and the purchase gap reaches 4:29 (R2-01). The room loot sits in that same single column (R2-02). Closing the hub with ✕ and holding Space starts a new shaft from 0 m (R2-03). On the CrazyGames side, three P0 lines in COMPLIANCE.md are marked as met but are only partly true. In a real Basic Launch the first rewarded tap of each session still fails (R2-04). "Skip ride" is a rewarded button shown while gameplay runs (R2-05). Keyboard input still reaches the game during an ad (R2-06). Marked honestly, those three lines would fail `npm run compliance`, so the §0.4 definition of done is not met. The writing is in good shape: all 23 round 1 writing findings landed, and only small items remain.

**Suggested fix order for the next round:**
1. R2-01 (sideways hint gate, plus a guarantee that follows the player) together with R2-02 (room loot) and R2-03 (lawn after ✕). These three are one first-session problem.
2. R2-04, R2-05 and R2-06 (ad compliance), with COMPLIANCE.md L45, L53 and L57 corrected.
3. R2-07 and R2-08 (Inspector timing).
4. Everything else.

**Round 1 at a glance:** 33 fixed, 11 partly fixed, 1 not fixed (R1-02), 0 regressed. Every round 1 id was checked by at least one lane.

---

## §20 verification

`NODE_OPTIONS=--max-old-space-size=2048 npm run verify`, run by Browser A. Log: `.scratch/qa2/verify.log` (04:04). Result: **VERIFY: ALL STEPS PASSED** (exit 0). The lead's own run at 03:52 (`.scratch/verify2.log`) also passed every step (586/586 unit tests).

| # | Step | Result | Detail |
|---|---|---|---|
| 1 | typecheck | PASS | 0 errors, 2.9 s |
| 2 | unit tests | PASS | 35 files, 587/587, 16.3 s |
| 3 | sim | PASS | Greedy and hold-Space profiles pass every row (tables below), 2.2 s. The "pure hold-Space" profile fails 5 rows but is information only (R2-17). |
| 4a | build | PASS | `dist/index.html` 1.19 kB, `dist/assets/index-UVXfgLyf.js` 1,063.58 kB |
| 4b | size | PASS | 1039.8 KB in 2 files (budget 3072 KB, 30 files) |
| 5 | e2e | PASS | 12/12 in 8.3 min (499.4 s), 1 worker |
| 6 | compliance | PASS | 63 items: 62 met, 1 partial (L33, the Esc guideline deviation), 0 failed, 0 P0 not met. **Caveat:** the walk found L45, L53 and L57 (all P0) only partly true. See "COMPLIANCE.md walk". |
| 7 | package | PASS | `deepest-hole-crazygames.zip`, 2 files, 309.8 KB |

**Errors across all browser runs (A and B):** 0 page errors. The only console error is the blocked `sdk.crazygames.com` request, which is intended. The only warnings are the headless SwiftShader and "GPU stall due to ReadPixels" ones.

**Other test runs this round:** the compliance walk ran 6 files (`tests/e-ads`, `e-gameplay`, `e-platform`, `c-save`, `d-i18n`, `integration`), 94/94 passed. The writing review ran `tests/f-writing-content` and `d-i18n`, 37/37 passed.

### e2e tests (`e2e/game.spec.ts`)

| # | Test | Result | Output |
|---|---|---|---|
| 1 | boots with zero uncaught errors and a non-blank canvas | ok (5.9 s) | canvas luminance variance 2646.3 |
| 2 | FTUE: dig 20 s, ride up, grade, sell, buy Pickaxe, reload restores | ok (46.6 s) | after 20 s: 23 m, backpack 8, duck found, lines `insp.firstDig.0` then `insp.find.rubberDuck`; 38 coins after the first sell |
| 3 | hold-Space player: the loop keeps paying (3 min, ≥ 3 sells, no purchase gap over 4 min) | ok (3.1 min) | 3 sells, 94 m, tool tier 1, longest purchase gap 56 s. Never presses A/D, so it cannot see R2-01. |
| 4 | offline 3 h: return card shows capped offline earnings | ok (6.0 s) | 324 coins, expected 324 for a 2 h cap |
| 5 | every ad call errors: game continues, no reward, no dead buttons | ok (17.5 s) | Runs on the mock, which hides rewarded buttons from boot. Its click branch (`e2e/game.spec.ts:223`) never runs, so the real CrazyGames Basic Launch path is untested in a browser (R2-04). |
| 6 | touch emulation at 800x450: hold-to-dig works | ok (8.1 s) | 4 blocks broken, 4 m |
| 7 | Worm Migration: Wendy crosses and tunnels through your lane | ok (12.8 s) | row 25 masks 111111111 / 111111111 |
| 8 | every layer and Gerald: screenshots | ok (26.8 s) | render stats below |
| 9 | screenshots at every SPEC §15 size | ok (2.2 min) | `screenshots/size-*.png` |
| 10 | 800x450 touch: return card, hub and Void certificate stay legible (no text under 11.5 px) | ok (26.8 s) | "tiny text: none". The Void step shows no certificate card (R2-33). |
| 11 | capture mode hero shot (?capture=1) | ok (5.3 s) | `screenshots/capture-hero.png` |
| 12 | perf probe: 4x CPU throttle, 10 s digging in Stone with fault chains | ok (18.5 s) | perf numbers below |

### Sim milestone tables (verify run)

`npm run sim` passes only if both checked profiles pass. The sim now runs on the real world generator (`createWorld`, `generateCell`).

**Greedy player (SPEC §4 pattern, no ads):**

| Milestone | Time | Target | Result |
|---|---|---|---|
| First sell | 0:50 | 0:45–1:30 | PASS |
| First upgrade | 0:50 | ≤ 2:00 | PASS |
| First egg | 5:38 | 4:00–8:00 | PASS |
| 75 m (Stone) | 8:54 | 8:00–15:00 | PASS |
| 175 m (Basalt) | 27:18 | 25:00–45:00 | PASS |
| 375 m (Crystal) | 1:10:44 | 1:00:00–1:40:00 | PASS |
| 1000 m (Gerald) | 3:53:00 | 3:00:00–5:00:00 | PASS |
| Max gap between purchases (1st hour) | 3:29 (starts 30:50) | ≤ 4:00 | PASS |
| Miner's Camp chest opened | 5:07 | when passed | PASS |
| Dino Nest Fossil Egg / fossil piece | 18:52 / 18:50 | when passed | PASS |
| Rowboat chest opened | 44:58 | when passed | PASS |
| Stone / Crystal / Void egg earned after unlock | 7:45 / 9:37 / 4:01 | ≤ 10:00 | PASS |

End: 4:06:26 played, 1065 m, 91 trips, 174 purchases, 55.6M coins earned.

**Hold-Space player (digs down column 25, sideways only to adjacent gems; depth rows are deadlines only):**

| Milestone | Time | Target | Result |
|---|---|---|---|
| First sell | 0:49 | 0:45–1:30 | PASS |
| First upgrade | 0:49 | ≤ 2:00 | PASS |
| First egg | 7:52 | 4:00–8:00 | PASS |
| 75 m (Stone), by | 3:18 | ≤ 15:00 | PASS |
| 175 m (Basalt), by | 11:05 | ≤ 45:00 | PASS |
| 375 m (Crystal), by | 28:14 | ≤ 1:40:00 | PASS |
| 1000 m (Gerald), by | 1:24:31 | ≤ 5:00:00 | PASS |
| Max gap between purchases (1st hour) | 3:48 (starts 27:37) | ≤ 4:00 | PASS |
| Miner's Camp chest opened | 1:58 | when passed | PASS |
| Dino Nest Fossil Egg / fossil piece | 6:57 / 6:55 | when passed | PASS |
| Rowboat chest opened | 18:01 | when passed | PASS |
| Stone / Crystal / Void egg earned after unlock | 4:33 / 5:51 / 4:31 | ≤ 10:00 | PASS |

End: 1:36:14 played, 1162 m, 40 trips, 156 purchases, 32.1M coins earned.

**Pure hold-Space player (never sideways; information only, not checked):** first sell 0:35 (FAIL, too early), first egg never (FAIL; this profile's shop buys no eggs by design, `tools/sim.ts:856-859`), longest first-hour gap 11:07 starting at 33:08 (FAIL), Crystal egg 10:17 and Void egg 11:20 after unlock (FAIL). Depth rows pass (1000 m by 1:19:20). See R2-17.

Neither checked profile models a player who steps one column sideways and stays there, which is what the game's own hint causes (R2-01).

### Performance

**e2e perf probe** (4× CPU throttle, headless, 10 s digging in Stone):

| Run | Frames | JS update avg / p95 | Render call avg / p95 | Total avg / p95 |
|---|---|---|---|---|
| Browser A verify (`.scratch/qa2/verify.log:211`) | 204 | 0.73 / 2.90 ms | 2.93 / 6.90 ms | 3.66 / 9.30 ms |
| Lead verify (`.scratch/verify2.log`) | 199 | 0.57 / 2.60 ms | 2.11 / 5.90 ms | 2.68 / 7.10 ms |

The soft gate (average < 8 ms) passes. The JS update p95 is now under the §18 limit of 4 ms (it was 4.50 ms in round 1). The "JS update" metric still counts only simulation steps. UI, characters, rivals and chunk work run in the render hook and are counted as "render call" (R2-16).

**Real-play recorder** (Browser A `r111`, 4× CDP throttle, real digging, 1,291 frames): JS update p95 1.7 ms, max 19.2 ms; total p95 7.1 ms, p99 15 ms, max 43.7 ms (from a `setDepth` teleport, not real play); 8 frames over 16.7 ms. Discovery frames: duck 12.4 ms total, camp chest 17.0 ms, Dino Nest 11.7 ms, fossil piece 9.6 ms update / 17.0 ms total.

**Render stats, e2e layer pass:**

| Shot | Browser A run (draw calls / triangles) | Lead run (draw calls / triangles) |
|---|---|---|
| Topsoil | 19 / 49,052 | 14 / 34,176 |
| Clay | 19 / 57,498 | 15 / 44,378 |
| Stone | 15 / 52,590 | 15 / 52,590 |
| Basalt | 15 / 42,851 | 15 / 42,935 |
| Crystal | 13 / 45,528 | 13 / 45,528 |
| Magma | 13 / 44,246 | 13 / 44,246 |
| Gerald | 17 / 49,088 | 17 / 49,088 |
| Void | 13 / 50,520 | 13 / 50,520 |

All far under the limits (150 draw calls, 150k triangles). Browser B saw 13–16 draw calls and 34k–55k triangles in every layer. COMPLIANCE.md L75 still cites "max 16 draw calls, 52k triangles" (R2-16).

**Bundle:** `dist` is 2 files, 1039.8 KB (relative asset path `./assets/`). The zip is 309.8 KB.

---

## Round 1 findings: status

Merged across the four lanes. Lanes: A = Browser A, B = Browser B, CW = compliance walk, W = writing review. Where lanes disagree, the row says so. The rule used: the most specific evidence wins, and a fix that holds only on the path round 1 described, while a closely related path still fails, is "partly fixed".

| ID | Round 1 problem | Status | Evidence (merged) |
|---|---|---|---|
| R1-01 | Spawn column had no ore rows 25–78; loop stalled after the first sell | **partly fixed** (A: fixed; B: partly) | The spawn-column vein works on x = 25: A's Space+E player sold 4 times in 4 min (longest purchase gap 84.7 s); B's control sold at 0:39, 1:34 and 2:31. But the vein is x = 25 only (`src/world/generation.ts:268`), and the game's own hint moves players off it. Then the first sell is at 3:54–4:03 and the gap 4:29 (R2-01). |
| R1-02 | "Dig sideways" hint pulls players off the guaranteed column | **not fixed** (A, B agree) | The hint is gated on `totalEarned > 0` (`src/ui/ui.ts:284`). The first overtake bonus (+5 at about 0:08) meets that, so the hint showed at 0:10–0:15, before any sale, in 10 of 10 fresh runs. Re-listed as R2-01. |
| R1-03 | Camp chest and Dino Nest egg skipped by a hold-Space player | **partly fixed** (A: fixed; B: partly) | A hold-Space player on x = 25 now gets the camp chest (+504 at 1:04–1:10) and the Dino Nest egg and fossil (A `r103`). All loot is in x = 25 only, so a player one column over gets none of it (B: no `room:chest` at x = 24; A `r102b`: camp at x = 26, no chest). Re-listed as R2-02. |
| R1-04 | Dig input live between lift arrival and hub | **partly fixed** (A: fixed; B: partly) | Arrival is fixed: in 4 input variants the hub opened, the sale was kept and Ride down went back to 30 m (A `r104`). But after the hub is closed with ✕, holding Space digs a new shaft from 0 m at the sell stand (B `probe.log`). Re-listed as R2-03. |
| R1-05 | First-dig line late when booted mid-event; depth and room lines mistimed | **partly fixed** (A, CW: fixed; B: partly) | The first-dig line is first and on time in 5/5 A boots (3 inside events) and 3/3 B runs. But the first-sell line still plays 15–40 s after the sale, underground, and the camp line never plays (R2-07, R2-08). |
| R1-06 | Rewarded buttons shown in Basic Launch though every request fails | **partly fixed** (B: fixed on the mock; A, CW: partly) | The mock hides every rewarded button from boot and keeps them hidden after `adsDisabled` (A, B, CW; `tests/integration.test.ts:254-279`). On real CrazyGames `adsUnavailable()` is always false (`src/platform/crazy.ts:160-162`), so the first rewarded tap each session still fails, with a "try again later" toast. Re-listed as R2-04. |
| R1-07 | Return card's ×2 over live gameplay | **partly fixed** (A: fixed; CW: partly) | ×2 is offered only before the first action and the first `gameplayStart` is held while it is up (A `r106/r107`; `src/platform/session.ts:63-83`). But the world and input stay live under it (`session.ts:10-11`; integration test "The lawn stays live"). "Skip ride" is also shown during rides, which never stop gameplay. Re-listed as R2-05 and R2-11. |
| R1-08 | Coin twin greyed when unaffordable | fixed | Same computed style and size per pair (A `r106`: hub 208×51, cave-in 429×51, return card 301×51, ride 194×51). An unaffordable twin toasts "Not enough coins yet." (`src/ui/hub.ts:297-307, 346-351`). |
| R1-09 | Text about 10 px at 800×450 | fixed | Smallest visible text 12.14 px on every screen A checked at 800×450, and 12.1 px for B. CSS minimum is .92em = 12.1 px. e2e "tiny text: none". |
| R1-10 | 12 s ad-start watchdog | fixed | One 120 s safety timeout; late callbacks honoured once (`src/platform/ads.ts:274-405`; `tests/e-ads.test.ts:223-353`). A `r110`: adStarted at 15 s, adFinished at 20 s, spinner and block held throughout, reward at 21.5 s. |
| R1-11 | JS update p95 over 4 ms; spikes at discoveries | **partly fixed** (A, CW) | Probe p95 now 2.60–2.90 ms (was 4.50). Real play still has one-frame spikes: an 18.4 ms update frame 0.3 s before the duck find and a 27.6 ms render-hook frame after the Old Phone line. The metric still excludes render-hook game JS, and COMPLIANCE L75/L76 cite stale figures. Re-listed as R2-16. |
| R1-12 | One-off find lines don't name the find and arrive after the card | **partly fixed** (W: fixed; A, B: partly) | All 40 lines now name the find (W). They still play 14–23 s after the find, after the card has gone (A: duck 7.1 s → 21.4 s; B: Car Keys 0:21 → 0:43.8). Re-listed as R2-07. |
| R1-13 | Hint and bubble collisions | fixed | A at 1920: worm hint at 5.1 s after the first-dig bubble, no overlap in 30 s; one Void hint, not two; egg pill above the tabs. |
| R1-14 | First idle line mentions pets the player doesn't have | fixed | A: 66 s idle with no pets → `insp.idle.7`. W: trigger has a no-pet variant. |
| R1-15 | Only 4 verdicts per grade letter | fixed | 10 per letter (`src/content/inspector.ts:102`); 4 grades in A's run had 4 different verdicts. |
| R1-16 | Camp line explains the note; rowboat line steals the punchline | **partly fixed** (W: fixed; A: partly) | Both lines are rewritten (en.ts:190, 198). But the camp line never plays for a hold-Space player (A `r101`, `r111`). Re-listed as R2-08. |
| R1-17 | Rumble prompt, ride overlay and Gerald framing hide the miner | fixed | A and B: miner visible under RUMBLE, in the ride cage and at Gerald's reveal at 800×450 and 1280. |
| R1-18 | Mobile and tablet collisions | **partly fixed** (A) | Fixed: the 1080×607 bubble, certificate cards vs ▶/▲, the hub ✕. Not fixed: a toast released just before the hub opens sits over the hub header for up to 2.6 s at 800×450 (A `r118`; `screenshots/size-800x450-hub.png` and three more sizes). Re-listed as R2-12. |
| R1-19 | Adblock notice doesn't give the reason | fixed | "Video rewards are off because an ad blocker is on. Coin options below." (A `?mockAds=ok&mockAdblock=1`; `src/ui/logic/core.ts:154-158`). Small gap: no notice on the ride overlay (R2-25). |
| R1-20 | Rival cables across Gerald's face in the hero shot | fixed | A and B: no cable across Gerald, glowing gems, pet beside the miner. New, separate: a stalactite pokes into Gerald's head (R2-30). |
| R1-21 | Player-visible strings outside en.ts | fixed | Title, playfield label, crew badges and your badge all come from en.ts; no "YO" or "BOTTOM" (A, CW, W). |
| R1-22 | "Hold up to float" reads as "wait" | fixed | Per-device hint "Low gravity! Hold ↑ or W to float up." (A, B, W; W is bound in `src/input/keyboard.ts:36`). |
| R1-23 | Crystal combo hint ambiguous | fixed | en.ts:888 "…within 4 seconds for a combo." (W; not seen in play). |
| R1-24 | Rivals jump far ahead during a 3 h absence | **partly fixed** (A) | At 0 m the crews now stop at 12–16 m. At 60 m, six crews all land on exactly 87 m (the cap), the nemesis sits behind them at 66 m, and the player falls from #1 to #8 (A `r124`). Re-listed as R2-13. |
| R1-25 | Crew names truncated on the board | fixed | A: no name overflows at 1920; B: full names at 1280. |
| R1-26 | 10 find lines repeat their card's joke | fixed | All 10 rewritten (W). Five other find lines have the same problem; new finding R2-18. |
| R1-27 | Generic find lines promise a plinth | fixed | `insp.find.0-5` is now a duplicates-only pool that fits "+coins" (W). |
| R1-28 | "Rare ore!" said on Legendary+ drops | fixed | en.ts:158 "A big one! Stay calm…" (A, W). |
| R1-29 | "Nice" under bad news; crew list has no "and" | fixed | `return.ok` is "Back to it"; crews joined with "and" plus a count past 3 (A `r124`, W). |
| R1-30 | Void Egg at 900M | fixed | 2.5M; earned 4:01 (greedy) and 4:31 (hold-Space) after unlock (A). |
| R1-31 | "Pickaxe is glowing" in Magma; five names for frost rocks | fixed | "Your tool's glowing"; "blue frost rocks" is the only name (W). |
| R1-32 | Void and hatch lines confusing | fixed | en.ts:84, 186 rewritten (A, W). |
| R1-33 | "Mostly" used 7 times | fixed | Down to 4 (A, W). |
| R1-34 | Worm and crystal payoff lines re-explain the rule | fixed | `mech.crystal.0` and `mech.worm.2` rewritten (W). The always-first `mech.worm.0`, not part of R1-34, still restates the rule (R2-20). |
| R1-35 | Six overtake toasts in the first 45 s | fixed | 3 merged toasts in the first 40–45 s (A, B); 1 in the 45 s after a return. |
| R1-36 | Desktop players told to "Tap" | fixed | "Hold Click or Space to dig", "Click or tap to skip" (A, B, W). |
| R1-37 | Esc also exits fullscreen on CrazyGames | fixed | Recorded deviation: COMPLIANCE L33, tier Guideline; every Esc action has an on-screen control (CW, A). |
| R1-38 | Tab hidden during the cinematic sends `gameplayStart` | fixed | A `rmisc`: no `gameplayStart` while hidden; it came only after visible. CW: `session.ts:93-106`, integration test `:328-353`. |
| R1-39 | Integration pairing test never drives real panels | fixed | `tests/integration.test.ts:153-252` drives the hub, two rewarded ads, two midgames and the cinematic and asserts the exact 9-call sequence (CW). Cave-in, hatch and ride are not driven, but use the same gate. |
| R1-40 | Cave-in value has no unit; labels clipped | fixed | "It's holding ore worth [coin] 30 coins." (A `r106-cavein-ok.png`); "Cooling Suit" wraps. Museum certificate titles were not scrolled to. |
| R1-41 | "waiting ages" ×3, "Somewhere," ×5 | fixed | Rewritten; "Somewhere," appears once (W). |
| R1-42 | Small verbal tics | fixed | W: each tic fixed. |
| R1-43 | `insp.find.penguinBowTie` flat | fixed | "A bow tie. Finally, someone dressed for an inspection." (A, W). |
| R1-44 | Labels that puzzle a 10-year-old | fixed | "Power it up", "NOT YET!", "You own the best tool there is." (A, W). New jargon in other strings: R2-36. |
| R1-45 | Inconsistent labels | fixed | "Best" everywhere, "×2" everywhere, "Fossil Sets" (A, W). |

Round 1 COMPLIANCE.md walk items are tracked in the "COMPLIANCE.md walk" section below.

---

## Findings, ranked by player impact

New findings plus every round 1 finding that is still open. An old id in brackets means the finding continues that round 1 item. Within each level: FTUE first, then CrazyGames approval, then the rest. Source ids show which lane found it.

| ID | Severity | Area | Title | Source |
|---|---|---|---|---|
| R2-01 | Blocker | FTUE / hints / world | [R1-02, R1-01] Sideways hint fires at 0:10–0:15, before any sale; one press of A/D leaves the only ore vein; first sell slips to about 4:00 | R2A-01, QB-01 |
| R2-02 | Major | FTUE / Buried Rooms | [R1-03] Room loot sits only in column 25; one column over, the 504-coin camp chest and the Dino Nest egg are walked past | QB-02 |
| R2-03 | Major | FTUE / surface flow | [R1-04] Closing the hub with ✕ (or Esc) and holding Space digs a new shaft from 0 m; nothing on the lawn says how to go back down | QB-03 |
| R2-04 | Major | CrazyGames / Basic Launch (L57, P0) | [R1-06] On CrazyGames the first rewarded tap each session still fails; the toast says "try again later" while the button is gone for the session | R2-CW-01 |
| R2-05 | Major | CrazyGames / rewarded placement (L53, P0) | [R1-07] "Skip ride" rewarded button shows during rides, which never stop gameplay | R2-CW-02 |
| R2-06 | Major | CrazyGames / ad input blocking (L45, P0) | Keyboard input reaches the game while an ad is pending: Esc closes the hub, Tab+Enter can press hub buttons | R2-CW-03 |
| R2-07 | Minor | FTUE / Inspector timing | [R1-05, R1-12] Find lines play 14–23 s after the find, after the card has gone; first-sell line plays 15–40 s late, underground | QB-05, A and B on R1-12 |
| R2-08 | Minor | FTUE / Inspector | [R1-16] The Miner's Camp line never plays for a hold-Space player | R2A-02 |
| R2-09 | Minor | FTUE / mobile layout | At 800×450 the first Inspector bubble covers the miner during the first dig | R2A-05 |
| R2-10 | Minor | FTUE / UI copy | Coin toasts show "+5" with no unit or icon | W2-01 |
| R2-11 | Minor | CrazyGames / rewarded placement | [R1-07] Return card's ×2 still sits over a live, controllable lawn; only the SDK start is held | R2-CW-04 |
| R2-12 | Minor | CrazyGames / mobile layout | [R1-18] Toasts cover the hub header and the event chip at 800×450 | A on R1-18, R2A-04 |
| R2-13 | Minor | Rivals / retention | [R1-24] After 3 h offline every crew lands on the same capped depth and the player drops from #1 to #8 | R2A-03 |
| R2-14 | Minor | Rivals / retention | The Depth Board stops being a race after about 90 s | QB-06 |
| R2-15 | Minor | Rebirth / hints | Field #2's fresh lawn shows the Void hint "Hold ↑ or W to float up" | QB-04 |
| R2-16 | Minor | Performance / evidence | [R1-11] One-frame JS spikes remain at discoveries; COMPLIANCE L75/L76 cite stale numbers and a sim-only metric | A on R1-11, R2-CW-05 |
| R2-17 | Minor | Pacing sim | Pure hold-Space profile: 11:07 purchase gap at 33:08; verify passes because the profile is information only | R2A-06 |
| R2-18 | Minor | Writing / Weird Finds | Five one-off find lines repeat their own card's joke (Car Keys is heard by every new player) | W2-02 |
| R2-19 | Minor | Writing / Inspector | Three flat lines that players hear in a normal session | W2-03 |
| R2-20 | Polish | FTUE / writing | First worm line restates the hint shown at the same moment | W2-04 |
| R2-21 | Polish | FTUE / hints copy | Gas hint doesn't say it is harmless; worm hint says "break one" | W2-09 |
| R2-22 | Polish | FTUE / mobile layout | At 800×450 "Backpack empty" runs into the sell button's right edge | QB-09 |
| R2-23 | Polish | CrazyGames / device detection | Touch controls partly chosen by touch detection, not only by the SDK device type | R2-CW-06 |
| R2-24 | Polish | CrazyGames / technical (L32) | `user-select: none` without the -moz- and -ms- prefixes | R2-CW-07 |
| R2-25 | Polish | CrazyGames / adblock notice (L52) | When an ad blocker hides "Skip ride", the ride overlay shows no notice | R2-CW-08 |
| R2-26 | Polish | Ads / late callbacks | A late `adFinished` after the 120 s timeout can play the reward animation with no reward | R2-CW-09 |
| R2-27 | Polish | Evidence / HUD (L28) | L28 says "no layout reads in the frame loop", but pot bursts read layout once per 2 s at most | R2-CW-10 |
| R2-28 | Polish | Process / compliance tool | `tools/compliance.mjs` skips any P0 line containing the word "deviation" | R2-CW-11 |
| R2-29 | Polish | Gerald reveal | The reveal banner covers Gerald's eyes; the rebirth toast lands in the same second | R2A-07 |
| R2-30 | Polish | Art / clipping | A stalactite spears Gerald's head in the hero shot; the miner falls through the camp hut roof | QB-10 |
| R2-31 | Polish | Surface layout | At 1280×720 the expanded Depth Board hides the Museum and its plinths | QB-08 |
| R2-32 | Polish | Hints / cave-in | "Backpack full: ride up!" stays after "Let it go" empties the backpack | QB-07 |
| R2-33 | Polish | Test evidence / return card | The e2e "Void certificate" step shows no certificate; the lingering return card covers ▲ | R2A-08 |
| R2-34 | Polish | UI copy / return card | Return card says "while you were away" twice in a row | W2-05 |
| R2-35 | Polish | Writing / tics | Rival and record lines reuse the "not cheering, cheering inside" beat and waving | W2-06 |
| R2-36 | Polish | UI copy / clarity | Jargon left in shop, pet and Gerald strings | W2-07 |
| R2-37 | Polish | UI copy / shop | Power-up toast names the tool you already own ("Pickaxe!" again) | W2-08 |

**Counts:** 1 blocker, 5 major, 13 minor, 18 polish. Of these, 11 continue round 1 items (R1-01, 02, 03, 04, 05, 06, 07, 11, 12, 16, 18, 24).

**Severity notes:**
- R2-01 merges two blockers (A and B) that describe the same failure. R1-01's remaining gap is folded into it.
- R2-16 merges the R1-11 residual (A) and the stale L75/L76 figures (CW, rated polish). It is ranked minor because real spikes remain.
- R2-17 keeps A's minor rating, but the synthesis corrected two details. The gap at 33:08 is in Crystal, not Basalt: the profile's layer table has Crystal from 18:37 to 37:19. And "never buys an egg" is the profile's shop policy, not a game result.

### Blocker

#### R2-01 · [R1-02, R1-01] Sideways hint fires before any sale; one press of A/D leaves the only ore vein (R2A-01, QB-01)

**What happens:** The hint "Gems in the walls: dig sideways (A/D)" is meant to wait for the first sell. It actually waits for `totalEarned > 0`. Every coin source counts, including the overtake bonus. The first "You passed Rock Bottom! +5" lands at about 0:07–0:10. So the hint shows at 0:10–0:15 in 10 of 10 fresh runs (A: 7 of 7, B: 3 of 3), always before a sale.

One press of the hinted key (A/D, or ◀ ▶ on touch) moves the miner one column over. Ride down returns to that shaft for the rest of the session. The guaranteed ore vein exists only in column 25. Off the vein, ore comes about once per 10 rows instead of once per 2–2.5 rows.

**Measured:**
- A `r102`: hint at 10.5 s, 11 m, 5 coins. D for 1.2 s moved the miner to x = 26. 60 s later the backpack was still 3/10 at 39 m.
- A `r102b`: same start, then Space+E for 3:00. 0 sells. Backpack 5/10 at 76 m. Reached the Miner's Camp at x = 26 with no chest.
- B desktop (one A/D press at 0:14): backpack stuck at 4/10 from 0:25 to 0:47 and 5/10 from 0:52 to 1:44. Reached Stone at 2:59 with no sale (75 m, 8/10, 30 coins). A whole Gold Rush (1:57–3:27) passed with a near-empty backpack. First sell 4:03 (+78). Next purchase gap 4:10 → 8:39 = 4:29.
- B touch (◀ ▶ at 0:11): first sell 3:54.
- Control runs that never press A/D: sells at 0:39, 1:34 and 2:31 (B); backpack full at 26 s (A).

**Evidence:**
- `src/ui/ui.ts:284` `probe.soldOnce = st.totalEarned > 0;` (comment above it says "waits for the first sell").
- `src/economy/economy.ts:190` (addCoins adds every source to totalEarned); `src/rivals/rivals.ts:271` (overtake bonus via addCoins).
- `src/world/generation.ts:268` `const vein = x === SPAWN_X && isSpawnVeinRow(seed, y);`
- DECISIONS.md "Sideways hint (Phase 4, R1-02)" states the intended gate: the first sell.
- Shots: `.scratch/qa2/shots/r102-KeyD-hint.png`, `r102-KeyD-end.png`, `r102b-end.png`; `.scratch/qa2/b/shots/d-179-hint-5.png`. Summary: `.scratch/qa2/b/desk-summary.txt`.

**Why it matters:** This is the path the game itself teaches. A player who obeys the second hint waits about 4 minutes for a first sale, with nothing to spend. It breaks SPEC §4 (first sell ≤ 1:30, purchase gap ≤ 4:00) for exactly those players. It is the most likely reason a first session ends early. No test sees it: the e2e hold-Space test and both checked sim profiles never step off column 25.

**Fix:**
1. Gate the hint on a real sale: `state.stats.trips > 0`, or a flag set on the `sell` event.
2. Make the guarantee follow the player. Apply the vein to the column the player actually digs (the lift return column), or extend it to columns 24 and 26 down to Stone. Players will step sideways anyway, for gems, rooms and walls.
3. Add an e2e test or sim profile that presses A/D once when the hint shows, then holds Space. Assert first sell ≤ 1:30 and no purchase gap over 4:00.

### Major

#### R2-02 · [R1-03] Room loot sits only in column 25; one column over, the player walks past the camp chest and the Dino Nest egg (QB-02)

**What happens:** Every room's chest, egg and fossil piece is placed in template column 3, which is x = 25 (DECISIONS.md "Room loot in the shaft"). A player digging one column over falls through the room and gets nothing. Nothing tells them to break sideways into the chest.

**Evidence:**
- B control at x = 25: `room:chest` 504 coins at 1:10. That is 36× the first sale (+14), and it made the Dino Egg affordable at 1:32.
- B desktop and touch at x = 24: `room:discovered` fired (1:23 and 1:22) but no `room:chest`; coins stayed at 30. The chest is drawn right beside the miner (`.scratch/qa2/b/shots/d-084-card-3.png`, `t-083-card-3.png`).
- B desktop, Dino Nest at 6:42: the egg and fossil sit at x = 25 while the miner digs x = 24. The Inspector still says "A nest! There's an egg. Take it home. I think you're a parent now." (`d-402-card-6.png`).
- A `r102b`: Miner's Camp reached at x = 26, no `room:chest` event.

**Why it matters:** The Miner's Camp is the first big discovery (SPEC §13). For any player off column 25 it pays nothing, the cheap path to the first egg disappears, and the Inspector talks about an egg they never got. It compounds R2-01, and it also hits players who step sideways for gems later.

**Fix:** Pay out room loot on discovery, or when the miner enters the room's air cells, instead of requiring the exact cell. Or put a chest in every floor column. At least pulse the chest and show a one-line "Dig the chest!" hint while the miner is in the room.

#### R2-03 · [R1-04] Closing the hub with ✕ and holding Space digs a new shaft from 0 m (QB-03)

**What happens:** The arrival hold (the R1-04 fix) ends when the hub opens and closes. After that, dig input on the lawn digs right where the miner stands, at the sell stand. The lift key on the lawn does ride down (`src/player/controller.ts:531-541`), but the lift button is hidden at the surface, so nothing tells the player.

**Evidence (B `probe.log`):**
- After a 27 m trip: sold, bought the Pickaxe, clicked the hub ✕. The miner stood at x = 28. The only on-screen control was "Shop" (`.scratch/qa2/b/shots/P-closed-hub.png`).
- Holding Space for 8 s dug a fresh shaft at x = 28 down to 10 m. HUD: 10 m against Best 27 m. The stale first-sell line played at 8 m (`P-space-after-X.png`).
- Only the hub's Ride down returned to 27 m.
- A's four arrival variants all pass, so the arrival itself is fixed.

**Why it matters:** ✕ is the most visible control on the hub, and Space is the input the game taught. A new player who closes the shop and digs thinks their hole is gone, or wastes minutes in a parallel shaft.

**Fix:** Until the player is back underground, treat dig input (and the lift press) on the lawn as Ride down. Or show a big "Ride down ▼" button on the lawn whenever a deeper return point exists.

#### R2-04 · [R1-06] Basic Launch on CrazyGames: the first rewarded tap each session fails, and the toast contradicts the hide (R2-CW-01; COMPLIANCE L57, P0)

**What happens:** On the mock, Basic Launch is clean: no rewarded buttons from boot, the coin twin and an honest notice instead (A, B). On real CrazyGames the SDK gives no up-front signal. So the first rewarded tap of each session shows the spinner, then the toast "No ad available right now, try again later", then the button disappears for the whole session and the notice says "Video rewards aren't available this session. Coin options below." The toast says to try again; the button never returns. A returning player sees the same on the return card ×2.

**Evidence:**
- `src/platform/crazy.ts:160-162`: `adsUnavailable()` returns false.
- `src/platform/ads.ts:259-263`: the session-wide hide starts only after a rewarded `adError` with code `adsDisabled`. `ads.ts:144, 380`: every error code shows `ads.noAd` (en.ts:630).
- `tests/integration.test.ts:262` asserts the 2× Ore button is visible before the first error.
- COMPLIANCE.md:57 is marked as met, while its own text says "on CrazyGames the first tap can fail once".
- The e2e "every ad call errors" test runs on the mock, which hides the buttons from boot. Its click branch (`e2e/game.spec.ts:223`) never runs, so this path is tested only in Node.
- The CrazyGames ads requirements say that in Basic Launch there should be no rewarded buttons without effect (paraphrased).

**Why it matters:** Basic Launch is the first review stage for every new game. A reviewer at the first hub visit (about 1 min in) taps "Watch ad" and gets a button without effect. This is exactly the "partial P0 line marked as met" pattern round 1 asked to stop.

**Fix:**
- Mark L57 as a recorded limitation instead of met, with the SDK v3 reasoning in DECISIONS.md.
- On code `adsDisabled`, show a toast that matches the session-wide hide (for example a new key: "Video rewards aren't available this session."). Use the adblock wording for code `adblock`.
- Add a mock mode (for example `?mockAds=basic`: buttons shown, every request errors with `adsDisabled`) and an e2e that taps the button, then checks the toast, the hide and the notice.

#### R2-05 · [R1-07] "Skip ride" rewarded button shows while gameplay runs (R2-CW-02; COMPLIANCE L53, P0)

**What happens:** The "Skip ride" pair (ad button plus coin twin) shows during any ride over 6 s. Rides never stop gameplay: the SDK has been sent `gameplayStart`, and rivals, events and the Inspector keep running. COMPLIANCE L53 says the ride overlay is "where gameplay is stopped". That is false for rides.

**Evidence:**
- `src/ui/logic/core.ts:82-86`: `FULL_PANELS = ['hub', 'caveIn', 'hatch']`; rides are not in it.
- DECISIONS.md:111: "…the ride overlay never stop gameplay."
- Every `gameplay.block` call site (`cinematic.ts:83`, `ads.ts:285`, `session.ts:98`, `main.ts:214`, the PanelStack) has no ride or lift reason.
- `src/ui/panels/ride.ts:92-96`, `src/platform/ads.ts:574-579`.
- CrazyGames ads requirements: "The request button should not appear on an active gameplay screen."

**Why it matters:** A reviewer sees a "Watch ad" button during a ride with the world moving while the SDK says gameplay is on. The player has no control during a ride, so this is arguable. But it is undocumented, and the checklist claims the opposite.

**Fix (choose one):**
- (a) While the overlay offers Skip, call `gameplayStop` through an SDK-only stop reason that does not pause the sim; call `gameplayStart` when the offer ends.
- (b) Offer Skip once at ride start in a small paused prompt (gameplay blocked), with an identical "Ride normally" twin.
- (c) At minimum, correct L53, mark it partial as a recorded deviation, and argue in DECISIONS.md that a no-control ride is not an active gameplay screen.

#### R2-06 · Keyboard input reaches the game while an ad is pending (R2-CW-03; COMPLIANCE L45, P0)

**What happens:** While the ad spinner is up, the window keydown handler still acts on Esc: it closes the hub or skips the hatch. The spinner blocks pointer events only, so hub buttons stay keyboard-focusable, and Tab+Enter can press Sell, the 2× Ore coin button and Ride down.

**Evidence:**
- `src/ui/ui.ts:624-634`: the keydown handler checks `cinematic`, not ad-busy, then runs `if (v.hatch.open) v.hatch.skip(); else if (panels.isOpen('hub')) closeHub();`.
- `src/ui/styles.ts:501`: `.dh-busy` blocks pointer events only; the hub is not made `inert`.
- `src/ui/hub.ts:262-268` (sell), `297-307` (buyBoost), `309-313` (rideDown): no `ctx.ads.busy` check.
- Repro steps from code reading (not run in a browser this round): open with `?mockAds=ok`, reach the hub, click "Watch ad" (the mock ad lasts about 1.5 s, `mock.ts:27`), press Esc. The hub closes behind the spinner and the reward lands on the lawn.
- The CrazyGames ads requirements say to block player input while an ad loads or plays, until `adFinished` or `adError` (paraphrased).

**Why it matters:** Player input is handled during an ad. A keyboard player can pay coins for 2× Ore while the ad for the same boost is pending. SDK pairing stays intact (the `ad` block keeps the SDK stopped). It needs keyboard focus in the game frame during the ad.

**Fix:** Return early from the keydown handler while ad-busy. Set `inert` on the hub, cave-in, hatch and return card while the spinner shows (or trap focus on the spinner). Add `if (ctx.ads.busy) return;` to the hub's sell, buy and ride-down handlers. Add a d-ui test: Esc with `setAdBusy(true)` leaves the hub open.

### Minor

#### R2-07 · [R1-05, R1-12] Inspector moment lines land late: find lines after the card has gone, the first-sell line underground (QB-05; A and B on R1-12)

**What happens:** The first-dig line is now first and on time (A 5/5 boots, B 3/3 runs). After it, the 20 s gap pushes the next one-off lines well past their moment. Find lines now name the find, but they play after the find card (about 4.4 s) has gone.

**Evidence:**
- Finds: duck found 7.1 s → line 21.4 s (A `r101`); 8.2 s → 23.0 s, Old Phone 28.4 s → 43.3 s (A `r111`); duck found 0:09.5, card gone 0:14.2, line 0:24.1; Car Keys 0:21 → 0:43.8 (B `desk.json`).
- First-sell line "Money for dirt…": sale 4:03 → line 4:43 at 71 m while riding down (B desktop); sale 0:39 → line 0:54 at 26 m (B control); played at 8 m in the accidental new shaft (`.scratch/qa2/b/shots/P-space-after-X.png`).
- Clay line at 1:04 for entering Clay at 0:37 (B).
- Gerald's reveal line came 19.5 s after `gerald:seen`, during the ride up at 453 m. B's queue there was crowded by hook-made certificates, so this one is less certain.

**Why it matters:** The Inspector is the game's voice. Lines that arrive after the moment, or underground for a surface event, read as random chatter and blunt the first-minute jokes.

**Fix:** SPEC §11.2 allows at most one line per 20 s, with milestones jumping the queue. Within that rule: drop a one-off moment line (first sell, find, room, Gerald) if it would play more than about 8 s late or after the miner has left the place it refers to. Consider showing a find's line inside its find card, so it lands with the card. If the gap must bend for these lines (B's suggestion), record that as a SPEC deviation in DECISIONS.md.

#### R2-08 · [R1-16] The Miner's Camp line never plays for a hold-Space player (R2A-02)

**What happens:** The Old Phone sits at (25, 39), directly above the camp room at row 40. A hold-Space player finds both within about a second. Find lines outrank milestones, so the phone line takes the slot; by the next slot the camp line is stale and dropped. The rewritten camp line (R1-16) is never heard.

**Evidence:** A `r101`: Old Phone found 62.7 s, line 69.1 s; camp discovered 63.8 s; next slot 89.1 s; no `insp.room.minersCamp.*` line all run (lines spoken: firstDig, rubberDuck, firstSell, oldPhone, mech.pot, backpackFull, record, layer.stone, backpackFull.1). A `r111`: same pattern (camp 31.5 s, phone line 43.3 s, no camp line).

**Why it matters:** SPEC §10.3 (room → Inspector line) and §13 (the camp is the first big discovery) are missed for the most common play style.

**Fix:** Let a room line replace or merge with a find line queued within a few seconds of it, or exempt room lines from the stale drop for one gap. Or move the Old Phone off (25, 39).

#### R2-09 · At 800×450 the first Inspector bubble covers the miner during the first dig (R2A-05)

**What happens:** On a phone-sized screen, the surface bubble "Ah. A hole. I'll need to see some depth before I get excited." sits over the miner at the moment the game teaches "Hold to dig".

**Evidence:** A `r109`, 800×450 touch, first dig: the bubble covers the miner's screen position (400, 301); `minerUnder = ['.dh-bubble']` (`.scratch/qa2/shots/r109-800x450-firstdig.png`). At 1280×720 the bubble sits below the miner (`.scratch/qa2/shots/r105-boot1-firstline.png`).

**Why it matters:** The player's first action (the hole opening, the first crack) is hidden for about 3 s on mobile.

**Fix:** At small heights, anchor the surface bubble beside the Inspector above the grass line, or offset it below the miner's row.

#### R2-10 · Coin toasts show "+5" with no unit (W2-01)

**What happens:** `toast.overtook` "You passed {crew}! +{bonus}", `toast.overtookMany`, `toast.chest` "Chest opened: +{coins}" and `toast.fossilDup` (en.ts:822, 823, 831, 830) show a bare number. Toasts are text only, with no coin icon (`src/ui/toasts.ts:33-37`). The first overtake toast fires in the first 10 s, next to the Depth Board, where "+5" reads as metres or places. Also visible in `screenshots/small-800x450-void-certificate.png` ("You passed Drill Sergeants! +1.1K").

**Fix:** Add "coins" to the four strings (rewrites in "Writing"), or add the coin icon to good-tone toasts, as the cave-in value line does.

#### R2-11 · [R1-07] The return card's ×2 still sits over a live, controllable lawn (R2-CW-04)

**What happens:** The ×2 is now offered only before the player's first action, and the first `gameplayStart` is held for up to 20 s while it is up. But the simulation and input stay live under it. On touch the card sits mid-screen on the playfield, where a hold digs.

**Evidence:** `src/platform/session.ts:10-11` ("Holding begin() never pauses the simulation"); `src/main.ts:99-104` (input enabled); `tests/integration.test.ts:310-313` asserts `gameplay.active === true` while ×2 is offered ("The lawn stays live"); `src/ui/styles.ts:516` `.dh-ui.is-touch .dh-cards{top:46%}`; `session.ts:51` (20 s hold). A confirmed: holding D for 0.5 s hides ×2; holding Space auto-collects.

**Why it matters:** A returning mobile player's first press can land on the ×2 ad button, the kind of accidental tap the "no rewarded button on an active gameplay screen" rule exists to prevent. Holding `gameplayStart` for up to 20 s while the game is already playable also skews CrazyGames' time-to-gameplay data. Lower risk than R1-07, because the button only shows before the first action.

**Fix:** Make the return card a short blocking welcome panel (`gameplay.block('panel:return')`) with Collect and ×2 the same size, either one closing it. Then `gameplayStart` follows the normal gate and the session hold can go. Otherwise, record the judgment in DECISIONS.md and keep the card clear of the touch playfield.

#### R2-12 · [R1-18] Toasts cover the hub header and the event chip at 800×450 (A on R1-18, R2A-04)

**What happens:** A toast released just before the hub opens stays over the hub header for up to 2.6 s. Wide toasts also cover the start of the event chip.

**Evidence:**
- Hub: A `r118` teleport flow, "You passed 3 crews! +30" covered 396×28 px of the hub at 800×450. The same toast is over the hub header in `screenshots/size-800x450-hub.png`, `size-821x462-hub.png`, `size-1080x607-hub.png` and `size-1216x684-hub.png`. A's natural dig flow showed none.
- Event chip: "Rebirth is unlocked at the surface." over "Crystal Rain arrives in 2:41", 51×15 px; the chip reads "…ystal Rain" (`.scratch/qa2/shots/r109-800x450-gerald600.png`). `screenshots/size-800x450-underground.png`: "You passed Drill Sergeants! +10" over "Crystal Rain arrives in 2:16".

**Why it matters:** On mobile, frequent first-minute toasts hide the event timer, and a toast over the hub header looks broken. Bears on COMPLIANCE L26 (layout at all six sizes).

**Fix:** Clear or hold toasts when a full panel opens. On short or narrow screens, give the toast a max-width that ends left of the chip, or drop toasts below the top HUD row.

#### R2-13 · [R1-24] After 3 h offline every crew lands on the same capped depth (R2A-03)

**What happens:** The round 1 fix caps each crew at your depth × 1.25 + 12 m. At 0 m that works (crews stop at 12–16 m). At 60 m, six crews hit the cap together.

**Evidence:** A `r124` at 1280×720: before leaving, You 60 m, crews 2–16 m (#1). After 3 h: Gem Grubbers, Pebble Pushers, Deep Divers, Drill Sergeants, Rock Bottom and Granite Gang all at exactly 87 m (= 60 × 1.25 + 12, `BALANCE.rivals.offlineMaxLeadFrac/M`). Mole Patrol (the nemesis) at 66 m. The player is #8/8. Card: "Drill Sergeants, Rock Bottom and 4 more crews passed you while you were away."

**Why it matters:** The returning player sees a six-way tie that looks fake and drops to last. The nemesis is no longer "just ahead" but behind six crews, against SPEC §8. This is the visit the return card is meant to win back.

**Fix:** Scale each crew's cap by its skill factor (0.6–1.15) and add a few metres of noise. Keep the nemesis as the first crew above the player. Consider a smaller total lead (for example +5–30%) so 1–3 crews pass, not all of them.

#### R2-14 · The Depth Board stops being a race after about 90 s (QB-06)

**What happens:** Rivals follow the greedy expected curve, but a hold-Space player digs about 3× faster (CUT_CORNERS.md #0). After the first minute and a half, six of seven crews fall far behind and never come back. Only the nemesis row moves.

**Evidence (B desktop):** 1:24 You #2 at 44 m, next crew 24 m. 5:00: crews 19–50 m. 10:00: You 165 m, Mole Patrol 175 m, every other crew 41–74 m (`.scratch/qa2/b/shots/d-600-end.png`).

**Why it matters:** SPEC §1 sells "the race is visible". After 90 s the board is static, with one rival.

**Fix:** Drive non-nemesis rivals from the player's observed pace (for example 0.6–1.15× of the player's recent rate), so 2–3 crews stay within ±20% and rows keep swapping. SPEC §8 ties rivals to the expected curve, so record the change in DECISIONS.md.

#### R2-15 · Field #2's fresh lawn shows the Void hint "Hold ↑ or W to float up" (QB-04)

**What happens:** Pressing Wake Gerald moves the miner to 1014 m for the cinematic. That fires `layer:entered` void and starts the float hint, which then shows on the new surface next to the "FIELD #2" banner.

**Evidence:** B `late3.json`: `hint:show 'float'` at 40.7 s; visible on the new lawn from 44.3 s to 48.1 s (`.scratch/qa2/b/shots/C-full-2300.png`, `C-full-3900.png`). `src/ui/logic/ftue.ts:124-127` starts `float` whenever `inVoid && !mechHint`, with no cinematic check. It hits any player who rides up from Gerald without floating first, which is likely, because Gerald is the goal.

**Fix:** Skip FTUE hint evaluation while the cinematic runs (and while riding), or require a Void depth the player reached by digging.

#### R2-16 · [R1-11] One-frame JS spikes remain at discoveries; COMPLIANCE L75/L76 cite stale numbers and a sim-only metric (A on R1-11, R2-CW-05)

**What happens:** The probe's p95 now meets §18 (2.60–2.90 ms). But real play under 4× throttle still has single frames far over 4 ms at reward moments. Separately, COMPLIANCE.md L75 cites "max 16 draw calls, 52k triangles" and L76 "JS update avg 1.8 ms". Today's maximums are 19 draw calls and 57,498 triangles, and the average is 0.57–0.73 ms. The "JS update" figure counts only simulation steps; `ui.update`, `characters.update`, `rivals.frame` and chunk jobs run in the render hook and are counted with three.js as "render call".

**Evidence:** A `r111` (1,291 frames): an 18.4 ms update frame at 7.9 s, 0.3 s before the duck find; a 27.6 ms render-hook frame 0.2 s after the Old Phone line; JS update max 19.2 ms; 8 frames over 16.7 ms. `src/main.ts:119`, `src/core/loop.ts:58-69` (metric). `.scratch/qa2/verify.log:198-199`, `.scratch/verify2.log` (current figures).

**Why it matters:** On the low-end Chromebook target a single long frame is a visible hitch exactly when a find card or room reveal appears. The budgets are met on average, but L76 cannot show it for game JS outside the simulation step.

**Fix:** Find what runs in the 18.4 ms frame before the duck and the 27.6 ms frame after the Old Phone line, and move it to idle time like the other discovery work. Update L75/L76 with current maximums and the p95, and say what "JS update" covers. Optionally time ui, characters, rivals and chunk work separately from three.js submission in the probe.

#### R2-17 · Pure hold-Space sim profile: 11:07 purchase gap at 33:08 (R2A-06)

**What happens:** The "pure hold-Space" profile (never sideways) fails the first-hour gap: 11:07, starting at 33:08. It also fails first sell (0:35, too early) and the Crystal and Void egg rows. `npm run sim` passes because this profile is information only.

**Evidence:** `.scratch/qa2/verify.log:111-148`. The profile's layer table puts 33:08 in Crystal (18:37–37:19), not Basalt as first reported. Its shop is deliberately narrow: tools, then one backpack, lift and lamp level per visit, no eggs (`tools/sim.ts:24-26, 856-859`). So "first egg never" is the profile's policy, and the 11:07 gap is a worst case for a real player, who would also buy eggs, supports and luck.

**Why it matters:** The style the FTUE teaches may stall for several minutes around minute 33, beyond what the 3-minute e2e or any browser run can see. Unconfirmed for a real player because of the narrow shop.

**Fix:** First give the profile the full shop (eggs included) and re-run, to see whether the gap is real. If it is, raise the spawn vein density for Crystal (`BALANCE.world.spawnVein.everyByLayer` Crystal 4) until the gap is ≤ 4:00, and make that row a checked target.

#### R2-18 · Five one-off find lines repeat their own card's joke (W2-02)

Car Keys (9–24 m, heard by every new player in the first minute), Crystal Ball, Giant's Tooth, Alarm Clock and Lava Lamp. The card and the line show at the same moment, so the two-beat payoff collapses into one joke said twice. en.ts:274 itself says "Never repeat the card's joke." Rewrites in "Writing".

#### R2-19 · Three flat Inspector lines that players hear in a normal session (W2-03)

`insp.record.2` (all 5 record variants play in a first session), `insp.certificate.1` (every player who reaches 1,000 m hears all 4) and `insp.heat.full.2` (pure instruction, repeats the heat hint). SPEC §0.2/§11.3: "Bland copy is a bug." Rewrites in "Writing".

### Polish

#### R2-20 · First worm line restates the hint shown at the same moment (W2-04)
`insp.mech.worm.0` (en.ts:89) is always said first, on the first worm boost at the 5th block. At that moment `hint.mech.worm` shows the same rule. R1-34 fixed `worm.2`, not this one. Rewrite in "Writing".

#### R2-21 · Gas hint doesn't say it is harmless; worm hint says "break one" (W2-09)
`hint.mech.gas` (en.ts:887) doesn't say the blast only shoves you (SPEC §3.1), so a cautious player may avoid gas blocks. `hint.mech.worm` (en.ts:884) tells a child to break a worm; the blocks hold worms. Rewrites in "Writing".

#### R2-22 · At 800×450 "Backpack empty" runs into the sell button's edge (QB-09)
`hub.sellEmpty` (en.ts:686) spans the full button width and the "y" touches the border (`.scratch/qa2/b/shots/t-238-hub1-c-upg.png`). This is the hub's main button. Fix: shorten to "Empty", or let the label shrink or wrap inside `.dh-sell` at small widths.

#### R2-23 · Touch controls partly chosen by touch detection, not only by the SDK device type (R2-CW-06)
`src/input/input.ts:282-283` sets touch mode when the pointer is coarse or the device is mobile/tablet; `input.ts:174-181, 222-224` switch on the first touch event; `src/ui/ui.ts:122-134` reads `input.isTouch` first, so a coarse-pointer desktop gets touch controls even when the SDK says desktop (`src/platform/crazy.ts:201-212`). The CrazyGames technical requirements advise using the SDK's device type instead (paraphrased). Rare. Fix: on CrazyGames with a device type, decide touch controls from it alone at boot; keep the first-touch switch for hint wording only, or record it. Add a COMPLIANCE line.

#### R2-24 · `user-select: none` without the -moz- and -ms- prefixes (R2-CW-07)
`index.html:19-20` and `src/ui/styles.ts:25` set only `-webkit-user-select` and `user-select`. The CrazyGames technical page lists all three prefixes. No effect on current browsers. Fix: add `-moz-user-select:none; -ms-user-select:none;` in index.html.

#### R2-25 · When an ad blocker hides "Skip ride", the ride overlay shows no notice (R2-CW-08)
`hasCoinAlternative('skipRide')` is false (`src/ui/logic/core.ts:160-163`) and the notice only shows beside a coin alternative (`core.ts:182`), so the whole pair silently disappears (`ride.ts:93-96`). The hub, cave-in and return card do show the adblock notice. Fix: show the short adblock notice on the ride overlay for rides over 6 s, or record that the hub notice covers it.

#### R2-26 · A late `adFinished` after the 120 s timeout can play the reward animation with no reward (R2-CW-09)
`caveIn.ts:76-81` plays "BACKPACK SAVED!" even when `resolveCaveIn` is a no-op because the cave-in is over (`hazard.ts:148-149`); `ads.ts:343-355` still sets `rewardedWatched`, starts the 5 min cooldown and emits `reward:granted`. Same for Skip ride with no ride running (`controller.ts:587-588`). Only after the safety timeout plus a late SDK answer. Fix: let each `onReward` report whether it granted anything; skip the animation, cooldown and `rewardedWatched` when it did not.

#### R2-27 · L28 overstates "no layout reads in the frame loop" (R2-CW-10)
The `pot:burst` handler (`src/ui/ui.ts:387-391`) runs inside `game.step()` and calls `hud.coinTarget`, which reads `getBoundingClientRect` (`hud.ts:429-431`), at most once per 2 s (`ui.ts:219-224`). Negligible cost; SPEC §15's "no layout thrash" is met. Fix: cache the coin counter position on resize or in `tick10`, or reword L28.

#### R2-28 · `tools/compliance.mjs` skips any P0 line containing "deviation" (R2-CW-11)
`tools/compliance.mjs:10`: `const isP0 = (l) => /\bP0\b/.test(l) && !/\bdeviation\b/i.test(l);`. A partial or failed P0 line passes if its text contains that word. No effect today (only L33, tier Guideline, contains it), but one word could hide a failing P0 line from verify. Fix: decide P0 from the tier token alone; give recorded deviations their own tier.

#### R2-29 · The Gerald reveal banner covers his eyes (R2A-07)
`.scratch/qa2/shots/r109-800x450-gerald600.png` and `r109-1080x607-gerald600.png`: "GERALD / He is asleep. Keep it that way. Or don't." sits across Gerald's closed eyes; in `screenshots/gerald.png` "THE VOID · 1000m" does. The "Rebirth is unlocked at the surface." toast appears in the same second. Fix: during the Gerald focus hold, show the banner low on screen or after the hold, and hold the rebirth toast until after the reveal.

#### R2-30 · Stalactite spears Gerald's head in the hero shot; miner falls through the camp hut roof (QB-10)
`.scratch/qa2/b/shots/X-capture-1920.png`: the left stalactite (x ≈ 635) pokes into the top of Gerald's head. The hero shot becomes the CrazyGames cover art. `E-gold-2.png`, `d-084-card-3.png`: the miner is drawn on or inside the hut roof while falling through the room. Fix: remove or shorten the stalactites above Gerald in capture mode; keep the hut prop out of column 25 and the player's column.

#### R2-31 · At 1280×720 the expanded Depth Board hides the Museum (QB-08)
`.scratch/qa2/b/shots/H-lawn.png`, `d-000-boot.png`: the Museum (x ≈ 220–420) and the lawn left of it sit behind the board (x 14–300, y 205–515). SPEC §10.4's "your lawn fills up over time" is mostly invisible. Fix: auto-collapse the board at the surface, or frame the surface camera so the Museum sits right of the board.

#### R2-32 · "Backpack full: ride up!" stays after "Let it go" empties the backpack (QB-07)
`.scratch/qa2/b/shots/R-after-letgo.png`: backpack 0/10 and the hint still points at the lift. `src/ui/logic/ftue.ts:154-156`: the hint stops only on `onLiftCalled` or its 10 s timer, which pauses while the cave-in panel is open. Rare (the hint shows once ever). Fix: stop `backpackFull` on `cavein:resolved`, or whenever the backpack is no longer full.

#### R2-33 · The e2e "Void certificate" step shows no certificate; the return card covers ▲ (R2A-08)
`screenshots/small-800x450-void-certificate.png` (e2e test 10) shows the GERALD banner, a toast and the return card still open at 1,120 m, and no certificate card. The test never digs, so the card never auto-collects, and its tiny-text check does not cover a certificate. In the same shot the return card covers most of ▲ (A `r124`: card x 473–790, y 160–341; ▲ about x 717–785, y 287–352). A's own `r109` did show the 500 m certificate legible at 800×450 (12.14 px). Fix: in the test, collect the return card before the Void step and assert a `.dh-card` is visible. On touch, keep the return card clear of the ▲ slot, or hide it when ▲ is shown.

#### R2-34 · Return card says "while you were away" twice (W2-05)
`return.mined` and `return.passed`/`passedMore` (en.ts:789–791) both end with it, and `returnCard.ts:81-90` shows them together. Rewrites in "Writing".

#### R2-35 · Rival and record lines reuse two joke shapes (W2-06)
`insp.overtook.2` and `insp.record.1` both use "I'm not X. I'm X inside." Waving appears three times (`lift.ride.3`, `overtaken.3`, `overtook.3`), and `overtook.3` opens "Behind you: {crew}." like a pantomime warning. Rewrites in "Writing".

#### R2-36 · Jargon left in shop, pet and Gerald strings (W2-07)
`upgrade.luck.desc` "Chance to bump ore up a rarity." (en.ts:561), `ability.sniffer.desc` "Rare+" (598), and `toast.gerald` "Rebirth is unlocked at the surface." (835), which never links Rebirth to waking Gerald. Rewrites in "Writing".

#### R2-37 · Power-up toast names the tool you already own (W2-08)
`shopTabs.ts:138` toasts `toast.bought` "{item}!" with the current tool's name for a level step (`src/economy/shop.ts:5-6, 56`), so buying "Pickaxe +1" toasts "Pickaxe!" again. Fix: add `toast.boughtLevel` "{item} +{level}!" for level steps.

---

## COMPLIANCE.md walk

All 63 lines were checked against the code, SPEC §13/§15–§18 and the current CrazyGames docs (`/sdk/game`, `/sdk/video-ads`, `/sdk/data`, `/sdk/intro`, `/requirements/intro`, `/requirements/ads`, `/requirements/technical`, `/requirements/gameplay`, `/requirements/quality`).

- **Result:** 58 verified, 3 partial, 0 false. L23 (HUD layout) and L26 (six screen sizes) are visual and were left to the browser lanes; their code is present.
- **Unit tests run during the walk:** 6 files, 94/94 passed.
- **The tool:** `npm run compliance` reports 63 items, 62 met, 1 partial (L33, the Esc deviation, tier Guideline), 0 P0 not met. If the three partial P0 lines below were marked honestly, the stricter round 1 check would fail `compliance` and `verify`. That is the check working as intended. The §0.4 definition of done is not met until they are fixed or recorded honestly.

### P0 lines found partial

| Line | Claim (short) | Finding | Why | Ref |
|---|---|---|---|---|
| L57 | Basic Launch plays perfectly when every ad errors, no dead buttons | PARTIAL | On CrazyGames the first rewarded tap each session still fails, and the toast says "try again later". The line admits this yet is marked as met. | R2-04 |
| L53 | No rewarded button on an active gameplay screen; ride overlay is "where gameplay is stopped" | PARTIAL | Rides never stop gameplay, so "Skip ride" shows while the SDK is told gameplay is on. The return card's ×2 sits over a live lawn; only the SDK start is held. | R2-05, R2-11 |
| L45 | Ad flow pauses the sim and blocks input with a spinner until `adFinished`/`adError` | PARTIAL | The 120 s timeout is fixed (R1-10), but Esc and Tab+Enter still reach the hub during an ad. | R2-06 |

### Lines that hold on code but are qualified by the browser lanes

- **L14 (backpack keeps filling for a player who only holds dig) and L18 (camp chest and Dino Nest loot in the spawn column, so a hold-Space player collects them):** true only while the player stays on column 25. The game's own sideways hint moves players off it (R2-01, R2-02).
- **L26 (layout works at all six sizes):** the e2e screenshot pass passes. But at 800×450 toasts cover the hub header and the event chip (R2-12), the first bubble covers the miner (R2-09), and a lingering return card covers ▲ (R2-33).
- **L12 (first-dig line on the first break) and L27 (text legible at 800×450):** confirmed in the browser (first-dig line first in 8 of 8 runs; smallest text 12.1–12.14 px).

### Lines with out-of-date or overstated evidence (polish)

| Line | Issue | Ref |
|---|---|---|
| L75 | Cites max 16 draw calls, 52k triangles; today's max is 19 and 57,498 | R2-16 |
| L76 | Cites JS update avg 1.8 ms (now 0.57–0.73 ms, p95 2.60–2.90 ms); does not say the metric covers simulation steps only | R2-16 |
| L28 | "No layout reads in the frame loop"; pot bursts read one rect per 2 s at most | R2-27 |
| L32 | `user-select: none` without the -moz- and -ms- prefixes the CrazyGames technical page lists | R2-24 |
| L52 | Adblock notice holds on the hub, cave-in and return card, but the ride overlay shows none | R2-25 |

### CrazyGames rules missing from COMPLIANCE.md

1. Use the SDK device type, not touch detection, to show mobile controls (requirements/technical). Partly breached (R2-23).
2. An adblock notice wherever a rewarded feature is hidden; L52 covers the panels but not the ride overlay (R2-25).

### Round 1 walk items: status

| Round 1 walk item | Now | Status | Evidence |
|---|---|---|---|
| L12 first-dig line (R1-05) | L12 | fixed | `openerPending` (`inspector.ts:178, 381, 444`); `tests/f-inspector.test.ts:224-233`; browser: 8 of 8 runs. |
| L27 text legible at 800×450 (R1-09) | L27 | fixed | 12.1 px CSS minimum; e2e "tiny text: none"; A 12.14 px on every screen checked. |
| L44 spinner until `adFinished`/`adError` (R1-10) | L45 | partly fixed | Watchdog fixed; keyboard input still handled during the spinner (R2-06). |
| L49 identical coin twin (R1-08) | L50 | fixed | Same style and size per pair. |
| L50 hide after error or adblock, inline notice (R1-06, R1-19) | L51/L52 | fixed | Hide reason and per-reason notice work; buttons no longer return dead every 10 min. |
| L54 Basic Launch plays perfectly (R1-06) | L57 | partly fixed | First tap per session still fails on CrazyGames (R2-04). |
| L73 ≤ 4 ms JS update (R1-11) | L76 | partly fixed | p95 now met, but the metric is sim-only and the cited figure is stale; one-frame spikes remain (R2-16). |
| L26 layout at six sizes (R1-18) | L26 | partly fixed | Most collisions fixed; toasts over hub header and event chip remain (R2-12). |
| Missing rules: active gameplay screen, adblock reason, Esc | L53, L52, L33 | partly fixed | All three lines now exist. L52 and L33 hold. L53 is only partly true (R2-05, R2-11). |
| Compliance tool counted met marks only | tools/compliance.mjs | fixed | Now fails on a P0 line marked partial or failed. Loophole: lines containing "deviation" are skipped (R2-28). |

---

## Writing

**Scope:** every string in `src/ui/i18n/en.ts`: 402 content strings and about 320 UI strings.

**Hard rules: all pass.**
- No line mentions ads. No brands or real people. Nothing fails PEGI 12.
- Every Inspector and grade line is ≤ 14 words (longest: `dinoNest.0`, `record.1`, `find.giantTooth`), and every find description is ≤ 12.
- No dashes. CONTENT.md has 402/402 strings in sync with en.ts.
- Every control hint names a real key (Click/Space, A/D, ↑/W, E; ◀ ▶ ▲ on touch).
- `tests/f-writing-content` and `d-i18n`: 37/37 pass.

**Round 1:** all 23 writing findings landed, and most rewrites were kept or improved. The voice is strong and consistent. No major writing issues remain.

**Flagged:** 3 minor and 6 polish items. Every rewrite below was word-counted, keeps its `{tokens}` and curly quotes, and uses no dashes. Neither overtake rewrite puts an apostrophe after `{crew}`, so plural crew names stay correct.

| Key (en.ts line) | Now | Rewrite | Ref |
|---|---|---|---|
| `toast.overtook` (822) | You passed {crew}! +{bonus} | You passed {crew}! +{bonus} coins | R2-10 |
| `toast.overtookMany` (823) | You passed {n} crews! +{bonus} | You passed {n} crews! +{bonus} coins | R2-10 |
| `toast.chest` (831) | Chest opened: +{coins} | Chest opened: +{coins} coins | R2-10 |
| `toast.fossilDup` (830) | Spare fossil piece: +{coins} | Spare fossil piece: +{coins} coins | R2-10 |
| `insp.find.carKeys` (276) | Car keys. Don’t tell me where they were. I’ll only check mine. (card: "still checking their pockets"; also a non-sequitur) | Car keys. I’ll hand them in. Lost property is my second-favourite form. | R2-18 |
| `insp.find.crystalBall` (305) | A crystal ball. Don’t show me. I’d rather be surprised. (card: "Bit of a spoiler.") | A crystal ball. I asked about my promotion. It went very cloudy. | R2-18 |
| `insp.find.giantTooth` (302) | A giant’s tooth. Put that under your pillow and you’ll need a bigger pillow. (card: tooth-fairy coin joke) | A giant’s tooth. No fillings. Whoever lost it was very good at flossing. | R2-18 |
| `insp.find.alarmClock` (310) | An alarm clock. Put it down. Gently. Very, very gently. (card: "Please don’t change that."; third "Gently") | An alarm clock. A big one. Whoever owns it sleeps very, very heavily. | R2-18 |
| `insp.find.lavaLamp` (288) | A lava lamp. Unplug it. We’re well over budget on lava. (card: "Somewhat redundant.") | A lava lamp. I had one of those. Then I grew up. Briefly. | R2-18 |
| `insp.record.2` (231) | Record depth. Go carefully. It’s all new down here. | Record depth. I’ve had to tape an extra page onto the map. | R2-19 |
| `insp.certificate.1` (236) | That’s certificate depth. I don’t say this lightly. Well done. | Another certificate. I’ve practised my signature specially. It’s got a loop now. (variant 0 always plays first, so "Another" is true) | R2-19 |
| `insp.heat.full.2` (120) | Overheated. Half speed until you cool off. Blue frost rocks help. | Overheated again. Half speed. Find a blue frost rock before my clipboard melts. (`heat.full` only fires on a later overheat) | R2-19 |
| `insp.mech.worm.0` (89) | Worms give you a speed boost. Nobody knows why. Nobody asks. | Worm boost! Nobody knows how it works. Nobody’s asked the worm. | R2-20 |
| `hint.mech.gas` (887) | Gas pocket! Break it and it blasts a 3×3 hole. | Gas pocket! Break it for a 3×3 blast. It only shoves you. | R2-21 |
| `hint.mech.worm` (884) | Worms! Break one for a dig-speed boost. | Worms! Break a wriggly block for a dig-speed boost. | R2-21 |
| `return.passed` (790) | {crews} passed you while you were away. | Meanwhile, {crews} dug past you. | R2-34 |
| `return.passedMore` (791) | {crews} and {n} more crews passed you while you were away. | Meanwhile, {crews} and {n} more crews dug past you. | R2-34 |
| `insp.overtook.2` (132) | You’re past {crew}. I’m not cheering. I’m cheering on the inside. | You’re past {crew}. My pen did a little celebratory wiggle. | R2-35 |
| `insp.overtook.3` (133) | Behind you: {crew}. Try not to wave. Wave a little. | Left {crew} behind. No victory dance. Well, a very small one. | R2-35 |
| `upgrade.luck.desc` (561) | Chance to bump ore up a rarity. | Rarer ore turns up more often. | R2-36 |
| `ability.sniffer.desc` (598) | Sniffs out the nearest Rare+ ore or find and points at it. | Sniffs out the nearest Rare or better ore or find. | R2-36 |
| `toast.gerald` (835) | Rebirth is unlocked at the surface. | You can wake Gerald now: Rebirth tab, at the surface. | R2-36 |
| new `toast.boughtLevel` (next to `toast.bought`, 836) | {item}! (also used for power-ups) | {item} +{level}! | R2-37 |

**Not flagged, but noted by the writing lane:** `ui.signBottom` and `board.youBadge` ("ME") are now unused keys. Harmless.

---

## Housekeeping

- **Browser A** started one `vite preview` on port 4792 (PID 29532) and killed it. Every browser it launched was closed.
- **Browser B** checked that `dist` was newer than the last commit and every src file, so it did not rebuild. It started one `vite preview` on 127.0.0.1:4792 (PID 27012) and killed it. It closed every browser it opened. It did not run `playwright-cli close-all`: it never used playwright-cli, and that command could close other projects' sessions on this shared machine.
- **Compliance walk and writing review** ran unit tests only, no browser.
- **This synthesis** read the code, docs, logs and a few cited screenshots. It started no processes and wrote only this file.
- **Changes.** No code, tests, tools or other docs were changed, and nothing was committed. `QA_REPORT_R1.md` is unchanged. The working tree shows modified files under `screenshots/`, regenerated by the e2e runs.
