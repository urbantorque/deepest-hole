# Cut corners

Everything stubbed, faked, simplified or below spec, ranked by player impact (highest first), with the fix
for each. P1/P2 items that did not make it are listed under their tier. Lane notes this was compiled from:
`CUT_CORNERS_LANES.md`.

## P2 items not built

| # | Item (SPEC) | Player impact | Fix |
|---|---|---|---|
| 1 | **Mother Lode race event** (§9) | One fewer event type; events rotate Gold Rush, Crystal Rain and Worm Migration only (the SPEC's stated fallback). | Add `motherLode` to `EventKind`, the schedule and a nemesis race bar in `src/events`; a dynamic geode cell needs a new `SpecialId` in `src/world`. |
| 2 | **Remaining Buried Rooms** (§10.3 P2: Crystal Temple puzzle, Gerald's Snack Cupboard, Alien Pod) | The 375–1000 m stretch has fewer set pieces. Templates, notes and loot are written; rooms sit behind `enabled: false`. | Flip `enabled` in `src/content/rooms.ts`; for the Temple add a crystal cell to the template legend and a rising-note check in `src/mechanics/resonance.ts`. |
| 3 | **Pet merging** (§7 P2) | Duplicate pets have no use beyond the slots. `PetInstance.stars` is saved and already boosts strength. | Add `PetsApi.merge(ids)` + a Pets-tab button. |
| 4 | **Gerald's hats in the Museum** (§12 P2) | Hats are built and worn by Gerald after each rebirth, but are not listed in the Museum tab. | Add a hats row from `state.rebirths` to `src/ui/panels/museumTab.ts`. |
| 5 | **Per-layer ambient drone** (§14 P2) | Built in `src/audio` (quiet drone per layer). | — |
| 6 | **Wall seams** (§8 P2) | Built. Edge case: a gem already on screen keeps drawing for a moment after a rival mines its half of a seam. | A `seam:minedOut` event so render dirties that chunk. |

## Simplified or faked (shipped)

| # | What | Player impact | Fix |
|---|---|---|---|
| 1 | **Rival crews are AI**, not real players (§8, by design) and shafts are simple boxes with two-box crew miners. | Crews read as tokens next to your detailed miner. | An instanced low-poly crew miner sharing the player model; real shared fields are NEXT.md #1. |
| 2 | **Finds in the rock share one model** (a glowing gem-and-halo tinted by tier); the card and Journal show the real code-drawn icon for all 40. | You only learn which find it is once it is dug out (arguably a feature). | Small per-icon models in `src/render/gems.ts`. |
| 3 | **Pet portraits in the UI are 2D code-drawn icons**, not renders of the 3D pet models. | The hatch reveal shows a sticker of the pet. | Render each pet model once to a small canvas thumbnail. |
| 4 | **Lift rides and the cave-in panel are not saved mid-way.** | A reload mid-ride puts the miner back at the call point (one more lift press); a reload during the cave-in panel keeps the backpack. | Persist the ride / cave-in in `GameState` and resume on load. |
| 5 | **Crack stages vanish when you release dig** although damage is kept for 2 s (SPEC §2). | Resuming breaks faster than the cracks suggest. | Expose remembered damage (`Digger.damageAt`) through `PlayerApi` so render keeps the crack stage. |
| 6 | **Sound was synthesised blind**: every sound is WebAudio and was verified against a fake AudioContext and in headless Chromium (which has no speakers). | Some sounds may be too loud, quiet or harsh. | A listening pass; tune `ENGINE.busGain` and per-sound peaks in `src/audio/sfx.ts` / `instruments.ts`. |
| 7 | **Wendy's tunnels through rival lanes** are remembered for the session only (last 4). | After a reload the rival lanes no longer show old tunnels (your own lane's cells are saved). | Persist the last tunnel rows in `GameState`. |
| 8 | **Hatch fanfare** plays at the overlay's fixed reveal time. | A player who taps to skip at 1 s sees the pet up to 0.75 s before the fanfare. | Emit `hatch:reveal` from the overlay and play the fanfare on it. |
| 9 | **Wendy's rumble and the lift hum** are scheduled once on the AudioContext clock. | If the game pauses mid-pass, the sound keeps going. | Drive pan/volume per frame from `events.wendy()`. |
| 10 | **Auto DPR drop is one-way** for the session (1.5 → 1.0 after 2 s over 20 ms). | One hitch can leave the game slightly softer until reload. | Raise DPR again after ~10 s of fast frames. |
| 11 | **Particles are unlit flat-colour cubes** that fade by shrinking (no alpha). | Slightly harder-edged poofs and dust. | A small additive sprite material with per-instance alpha. |
| 12 | **Clouds sway** instead of drifting across and wrapping. | Barely noticeable. | Per-cloud offsets with wraparound in `src/render/surface.ts`. |
| 13 | **Content instance caps** (gem facets, crystal spikes, vapour puffs, castings) silently drop extras. | None seen in testing (diggable area only). | Grow the InstancedMesh capacity on overflow. |
| 14 | **Egg prices** count owned pets by their species' egg, so Fossil-Egg pets of Dirt species raise the Dirt Egg price. | Slightly pricier Dirt eggs for players with many fossil pets. | Track `eggsBought` per kind in `GameState`. |
| 15 | **Late-game backpack grows slowly** (+5%/level, ~20 slots by Gerald) because the pacing targets need short trips. | Deep trips feel ride-heavy. | If the targets relax, raise `upgrades.backpack.lateStepFrac` and re-run `npm run sim`. |
| 16 | **The pacing sim models the world from BALANCE** rather than calling `generateCell`. | If generation and sim densities drift, real pacing drifts from the sim table. | Point `SimWorld.gen` at `generateCell(fieldSeed(1), …)`, re-run `npm run sim -- --tune 200`. |
| 17 | **Thin pacing margins**: first sell 0:46 (target ≥ 0:45) and 75 m at 8:22 (≥ 8:00) on the canonical seed. | Small balance edits can flip a sim row to FAIL. | `tests/c-sim.test.ts` guards it; re-run the sim after any BALANCE change. |
| 18 | **Fossil eggs are placed down to row 6000** only. | None in practice (the Void's HP makes 6 km unreachable before rebirth). | Compute egg bands lazily past `EGG_MAX_ROW`. |
| 19 | **Characters animate by transform only** (no skinning). | Simple, readable motion that suits the low-poly brief. | None planned. |
