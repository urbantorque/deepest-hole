# Decisions

Ambiguities resolved in favour of a brand-new player's first 3 minutes (SPEC preamble). Newest last.
Format: **topic**: decision. *Why.*

## Phase 0 (lead)

- **Toolchain versions**: three 0.187, Vite 8.4, Vitest 5.1, TypeScript 7.0, @playwright/test 1.56.1 (pinned because its Chromium revision 1194 is already in the local Playwright cache, so no browser download), fflate as the zip library. *Latest stable at build time; no extra runtime deps.*
- **Running tools/sim.ts**: through `tools/run-ts.mjs`, which loads TS via Vite's SSR module loader (no server port, exits on its own). *No extra dev dependency (tsx) and identical module resolution to the app.*
- **No @types/node**: tools are `.mjs`; TS sources avoid Node globals. *SPEC §19 limits dev dependencies.*
- **Priority tiers vs parallel lanes**: tiers are applied *within* each lane (P0 → lane tests green → P1 items in SPEC order → P2), then integrated in Phase 2. *SPEC §0.2 prescribes one parallel lane phase; the per-lane gate keeps "don't start a tier until the previous passes" meaningful.*
- **Lane F writing pass**: Lane F runs as two agents with disjoint files: F-writing (`src/content/*` data, `src/ui/i18n/en.content.ts`, `CONTENT.md`) and F-build (`src/characters/`, `src/museum/`). *SPEC §0.2 says writing gets its own pass.*
- **Strings file**: Lane F writes content strings in `src/ui/i18n/en.content.ts`; the lead inlines them into `src/ui/i18n/en.ts` in Phase 2 so every string lives in en.ts (SPEC §15). *Two lanes cannot edit one file concurrently.*
- **Field width**: 2-column unbreakable-looking edge walls on both sides → 58 columns. Player lane = index 3 (the 4th lane), diggable x 21..29. *SPEC §2 gives lanes/walls but not the outer edges.*
- **Depth convention**: row y spans [y, y+1) m; displayed depth = y + 1; layer by row start (row 25 = Clay). *"You dug N blocks" reads as N metres.*
- **FTUE column**: all §13 guarantees go in the lane-centre spawn column (x = 25) so holding Space alone hits them: Common ore row 2, worm row 4, Rubber Duck row 6, extra ore rows (`BALANCE.ftue.spawnColumnOreRows`), plus 30% ore density in rows 0–9 for sideways diggers. *e2e "hold Space 20 s" must collect ore and the duck.*
- **Void ore drift** (§3.1 "ore drifts out of broken blocks and floats into your backpack from up to 3 blocks away"): in the Void, ore in exposed solid blocks within 3 cells of the player loosens on its own (one every `driftIntervalS`) and floats into the backpack; the block stays. Stored in `state.oreTaken`. *Most visible, testable reading; also models "from up to 3 blocks away".*
- **Magnet pets**: pull ore out of unbroken blocks within 2 cells of a break (same `oreTaken` mask), rate-limited by rarity. *SPEC: "Ore within 2 blocks of any break flies to you".*
- **Wendy's cells**: cells she clears give no ore; she leaves Rare-tier castings as pickups (`state.pickups`) collected by walking into the cell. *Her castings are the reward; avoids flooding the backpack.*
- **Crystal clusters carry ore**: every Crystal block holds ore; the resonance multiplier applies to that ore's value. Economy calls `mechanics.onCrystalBroken(color)` once per crystal break so the multiplier is applied in a fixed order.
- **Find Inspector lines**: each find has an optional one-off line `insp.find.<key>`; duplicates and finds without one use the generic `insp.find` trigger (4 variants). *A find is found once, so one-off lines never repeat; the "3+ variants" rule applies to repeatable triggers.*
- **Rival shafts**: rival lanes are never stored as cells; their shafts are dark boxes drawn just in front of the cut plane down to the crew's depth (Lane E). *SPEC §8 "simple boxes, not voxels" and keeps the save to the player's 9 columns.*
- **Gerald's cavern**: rows 1000–1013 are air across the whole field width. *"A vast cavern" that every lane opens into.*
- **SDK docs check** (docs.crazygames.com, read in Phase 0): `environment`, `user.systemInfo` and `user.isUserAccountAvailable` are properties, not methods; `data.*` is synchronous; `adError` receives `{code, message}`; `game.settings.muteAudio` must be respected and overrides the in-game toggle; mobile needs `user-select: none` and AudioContext resume inside a touch/click handler.
- **gameplayStop on tab hide**: the docs say not to call `gameplayStop` on tab or focus loss (the platform handles it). We follow the docs over SPEC §16: on `visibilitychange` hidden we save and stop simulating/rendering, but do not call `gameplayStop`. *SPEC: "Where the docs differ, follow the docs and note it."*
- **Commits on `main`**: the repo is created fresh for this build and SPEC §21 asks for a commit per phase, so commits go straight to `main`.
