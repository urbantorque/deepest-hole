# Contract change requests

Lanes append requests here; the lead applies them (SPEC §0.2 Phase 1). One entry per request:

```
## <lane> · <short title>
- File: src/core/<file>.ts
- Change: <exact addition/rename, with the TypeScript signature>
- Why: <what breaks or is impossible without it>
- Workaround in the meantime: <what the lane did locally>
- Status: requested | applied (lead, phase N) | declined (reason)
```

---

## Lane A (world) · Wall-seam tunables in BALANCE (P2, SPEC §8)
- File: src/config/balance.ts
- Change: add under `world`: `seams: { startRow: 30, everyM: 40, jitterRows: 20 }`
- Why: SPEC rule "every tunable lives in balance.ts". The P2 seam generator (src/world/generation.ts `SEAM`, `isSeamRow`) currently uses a local constant with these exact values.
- Workaround in the meantime: local `export const SEAM = { startRow: 30, everyM: 40, jitterRows: 20 }` in src/world/generation.ts. After the key exists, replace `SEAM.*` reads with `BALANCE.world.seams.*` (tests import SEAM; keep the export as an alias).
- Status: applied (lead, Phase 2)

## Lane B · tunables
- File: src/config/balance.ts
- Change: add `dig.hitIntervalS: 0.15`; `movement.shoveCellsPerS: 10`; `mechanics.gas.shoveRange: 2`; `mechanics.heat.frostDrainRange: 2`; `mechanics.scan: { firstS: 0.25, proximityS: 0.1 }`.
- Why: SPEC rule "every tunable lives in balance.ts". These drive the block:hit cadence, the gas shove, frost-geode cooling and the first-seen / crystal-glow scan rates.
- Workaround in the meantime: local `PLAYER_TUNING` (src/player/tuning.ts) and `LANE_B_TUNING` (src/mechanics/common.ts) with these exact values. After the keys exist, read BALANCE and delete the locals.
- Status: applied (lead, Phase 2)
- Amendment (Lane B): the first-seen scan became incremental; use `mechanics.scan: { firstRowsPerStep: 3, proximityS: 0.1 }` instead of `firstS`.

## Lane C · EconomyApi.update(dt) for the 2x Ore boost expiry
- File: src/core/contracts.ts (EconomyApi) + src/main.ts fixed step
- Change: add `update(dt: number): void;` to `EconomyApi`; main calls `ctx.economy.update(dt)` in the fixed step (after `pets.update`).
- Why: `'oreBoost:changed' {active:false}` should fire the moment the 5-minute boost ends. EconomyApi has no per-step hook, so expiry is only noticed when something calls `oreBoostActive()` / `oreValue()` / `collectOre()` (it then emits the event). A UI that only listens to the event could keep showing an expired boost until the next ore.
- Workaround in the meantime: lazy expiry check inside `oreBoostActive()`, `oreValue()`, `collectOre()`, `startOreBoost()`. Lane D can poll `oreBoostActive()` at its 10 Hz HUD rate. Once the hook exists, createEconomy will add `update()` that just calls the same check.
- Status: applied (lead, Phase 2)

## Lane C · 'ore:collected' gets a `lucky` flag
- File: src/core/events.ts
- Change: `'ore:collected': { ...; lucky: boolean }` (true when the Luck roll bumped the ore one rarity tier on collection).
- Why: ARCHITECTURE §12 Luck: "C rolls luck for a one-tier bump ("Lucky!")" and D shows the "Lucky!" pop text; without a flag D cannot tell a bumped ore from a naturally rare one.
- Workaround in the meantime: none needed to compile; the payload's `rarity` is already the bumped rarity. Lucky pets also emit `'pet:ability' {ability:'lucky'}` on every Rare+ drop, which D/F can use for a sparkle.
- Status: applied (lead, Phase 2)

## Lane E · tunables
- File: src/config/balance.ts
- Change: add `rivals.expectedCurve: { t: [0,45,120,300,660,1260,2100,3300,4800,7200,10800,14400,21600,36000], d: [0,6,14,32,75,120,175,270,375,560,800,1000,1150,1350] }`, `rivals.noiseRate: 0.6`, `rivals.offlineRate: 0.5`, `rivals.nemesisMinLeadM: 1.5`, `rivals.nemesisMaxLeadM: 4`, `rivals.nemesisLeadPeriodS: 150`, `rivals.overtakeCrewCooldownS: 45`, `rivals.overtakeGapS: 4`, `rivals.startTauS: [30, 200]`; `events.wendyCastingStep: 2`; `ads.startWatchdogS: 12`, `ads.playWatchdogS: 120`; `platform: { initTimeoutMs: 6000 }`. (`rivals.noiseM` becomes unused: rival noise is on the dig rate.)
- Why: SPEC rule "every tunable lives in balance.ts".
- Workaround in the meantime: `RIVAL_TUNING` (src/rivals/rivals.ts), `CURVE_T/CURVE_D` (src/rivals/curve.ts), `WENDY_CASTING_STEP` (src/events/wendy.ts), `AD_WATCHDOG` (src/platform/ads.ts), `PLATFORM_INIT_TIMEOUT_MS` (src/platform/platform.ts) with these exact values.
- Status: applied (lead, Phase 2)

## Lane E · Wendy head position in EventsApi.wendy()
- File: src/core/contracts.ts
- Change: `wendy(): { y: number; t: number; durationS: number; headX: number } | null` where headX = world x of her head = -6 + t * (FIELD_COLS + 12).
- Why: the Lane F Wendy model, the Lane A camera pan and the Lane E rival-lane tunnels and cell clearing must agree on where she is; today each maps t to x on its own.
- Workaround in the meantime: the Lane E implementation already returns `headX` (structurally compatible); consumers can read it through a cast or use the same formula.
- Status: applied (lead, Phase 2)

## Lane E · RivalsApi.frame(dt) render hook
- File: src/core/contracts.ts (+ src/main.ts render frame)
- Change: add `frame(dt: number): void` to `RivalsApi` (per render frame: rival shafts, cages, Wendy tunnels) and call `ctx.rivals.frame(dt)` in the main render() next to `characters.update`.
- Why: rival lift cages animate per render frame (smooth at 144 Hz, and while menus are open); without the call the shafts are driven from the 60 Hz step and freeze while paused.
- Workaround in the meantime: `createRivals` returns `RivalsImpl` with `frame(dt)`; until it is called, `rivals.update(dt)` drives the renderer.
- Status: applied (lead, Phase 2)

## Lane E · rival:overtake payload doc
- File: src/core/events.ts
- Change: comment only: `crewId` is the rival index 0..6 (RIVAL_LANES order, same id as BoardRow.id); use `rivals.nameOf(crewId)` for the name.
- Why: `crewId` could be read as a CREWS index.
- Workaround in the meantime: documented in DECISIONS.md (Lane E).
- Status: applied (lead, Phase 2)

## Lane D (ui) · 'ore:collected' gets a luck flag
- File: src/core/events.ts
- Change: `'ore:collected': { ...; lucky: boolean }` (true when Luck bumped the rarity one tier on collection; Lane C sets it in collectOre)
- Why: ARCHITECTURE §12 says D shows "Lucky!" on bumped ore, but the payload cannot say so.
- Workaround in the meantime: src/ui/popups.ts holds ore pops one beat and compares with the cell rarity from the matching 'block:broken' / 'ore:pulled'.
- Status: applied (lead, Phase 2)

## Lane D (ui) · 'inspector:say' carries its params
- File: src/core/events.ts
- Change: `'inspector:say': { key: string; trigger: string; priority: boolean; params?: Record<string, string | number> }`
- Why: lines like "{crew} just passed you" need params; the bubble only receives the key.
- Workaround in the meantime: src/ui/ui.ts reads params from `inspector.current()` when its key matches; leftover placeholders read "Someone".
- Status: applied (lead, Phase 2)

## Lane D (ui) · document who pays offline earnings
- File: ARCHITECTURE.md §5 "Offline"
- Change: state that Lane C's economy adds the coins on 'offline:collected' {coins (already doubled), doubled} and that the UI never calls addCoins for it.
- Why: the Lane D brief said "[Collect] -> economy.addCoins + 'offline:collected'" while Lane C's economy adds on the event: doing both doubles the payout.
- Workaround in the meantime: the UI emits 'offline:collected' and calls addCoins only if state.coins did not change.
- Status: applied (lead, Phase 2)

## Lane F (characters & museum) · tunables
- File: src/config/balance.ts
- Change: extend `inspector` with `queueCap: 6, milestoneTtlS: 30, normalTtlS: 10, knockLineEveryS: 75, nearLineEveryS: 60, recordLineMinPrevM: 10, gradeThresholds: [0.3, 0.6, 0.95, 1.35], gradeWeights: { ore: 0.5, depth: 0.3, find: 0.2 }, gradeCaps: { ore: 2.5, depth: 1.5, finds: 2 }, depthPerTrip: [8, 10, 10, 12, 12, 14, 14]`; extend `gerald` with `knockEveryS: 3.4, knockPairGapS: 0.32, syncMinS: 0.42, syncHoldS: 1.2, revealHoldS: 3.5, revealZoom: 1.3`.
- Why: SPEC rule "every tunable lives in balance.ts".
- Workaround in the meantime: `INSPECTOR_TUNING` (src/characters/inspector.ts) and `GERALD_TUNING` (src/characters/gerald.ts) with these exact values. Once the keys exist, read BALANCE and keep the exports as aliases (tests import INSPECTOR_TUNING).
- Status: applied (lead, Phase 2)

## Lane F (characters & museum) · GameState.roomsEver
- File: src/core/state.ts (+ src/core/save.ts serialisation, Lane C)
- Change: `roomsEver: boolean[]` (length ROOM_IDS.length, default false, never reset by rebirth), saved as a bitset like `rooms`.
- Why: Lane C resets `state.rooms` per field on rebirth (rooms can be discovered again), but SPEC §12 keeps the Museum: its room list and collection % need a lifetime record.
- Workaround in the meantime: src/museum/museum.ts also sets `state.hints['museum.room.<id>'] = true` (saved string flags) and collectionPercent() counts either; the Museum tab still reads state.rooms.
- Status: applied (lead, Phase 2)

## Lane F (characters & museum) · InspectorApi.grade takes the trip's deepest metre
- File: src/core/contracts.ts
- Change: `grade(trip: { depthGained: number; oreValue: number; finds: number; maxDepth?: number }): { grade: Grade; verdictKey: string }`
- Why: the grade is normalised by the layer of the trip's deepest point ('surface:arrived' already carries maxDepth); without it the layer must be guessed from state.
- Workaround in the meantime: the implementation accepts the optional field (structurally compatible) and falls back to state.trip.maxDepth.
- Status: applied (lead, Phase 2)

## Lane F (characters & museum) · RenderApi camera cut
- File: src/core/contracts.ts (RenderApi, Lane A)
- Change: `cut(wx: number, wy: number, holdS: number, zoom?: number): void`, like focus() but the camera jumps there at once (no blend).
- Why: the rebirth cinematic shows Gerald 1,000 m below the lawn where Wake Gerald is pressed; focus() blends, which would become a 1,000 m fly-through, so the cinematic teleports the miner to the cavern floor instead.
- Workaround in the meantime: player.teleport to the cavern floor + focus(), then the orchestration's teleport back (DECISIONS: Lane F characters & museum).
- Status: applied (lead, Phase 2)


## Phase 4: ads hidden reason (applied)
- File: src/core/contracts.ts (AdsApi, Platform), src/core/events.ts
- Change: `AdsApi.hiddenReason: 'disabled' | 'adblock' | 'error' | null`; `Platform.adsUnavailable?(): boolean`; `'ads:hiddenChanged'` gains `reason`.
- Why: CrazyGames requires telling the player why rewarded ads are missing when an ad blocker is on (QA R1-19); Basic Launch must show no rewarded button from boot on the mock (R1-06).
- Status: applied (Phase 4 wiring, e30c6cb)

## Phase 4 round 2 (applied; all additive)
- File: src/core/contracts.ts
  - `Platform.sdkDeviceType?(): 'desktop' | 'tablet' | 'mobile' | null` and `Platform.isOfflineMode?(): boolean` (Lane A, QA R2-23 / R2-04).
  - `GameplayApi.sdkHold?(reason)` / `sdkRelease?(reason)`: stop SDK gameplay without pausing the sim (Lane A, QA R2-05, ride Skip offer).
  - `AdsApi.requestRewarded`: doc only, `onReward` may return `false` for "nothing granted" (Lane A, QA R2-26).
  - `InspectorApi.cardLine?(kind, id, duplicate?): string | null` (Lane U, QA R2-07/R2-08: find and room lines inside the card).
  - `RenderApi.frameTimings?: { readonly jsMs: number; readonly drawMs: number }` (Lane R, QA R2-16 perf split).
- File: src/core/events.ts
  - `'inspector:card': { key: string; kind: 'find' | 'room'; id: number }` (Lane U).
- File: src/config/balance.ts
  - `world.spawnVein.bandCols / sideFromRow / sideEveryByLayer`; `spawnVein.everyByLayer[Crystal]` 4 → 3 (Lane W, QA R2-01 / R2-17).
  - `rivals.offlineLeadFrac / offlineLeadM / offlineNoiseM / offlineMaxPassers / overtakeBonusCrewCooldownS / paceAnchorLagS` (Lane R, QA R2-13 / R2-14; added in Lane W's file with the lead's leave, checked by Lane W's reviewer).
- Why: see DECISIONS.md "Phase 4 round 2".
- Status: applied (lanes, Phase 4 round 2; checked by the lead)

## Phase 4 round 3 (applied; all additive)
- File: src/core/contracts.ts
  - `GameplayApi.has?(reason)` and `holds?(reason)` (Lane A, QA R3-27 no save under the return card, R3-20 ride hold taken before the hub closes).
  - `RenderApi.frameTimings` gains optional `chunksMs`, `contentsMs`, `particlesMs` (Lane R, QA R3-02 perf split).
- File: src/core/events.ts
  - `'inspector:hub': { key: string; trigger: string }` (Lane U, QA R3-06: first sell and first purchase lines in the hub strip).
- File: src/config/balance.ts
  - `rarity.toastMinByLayer` (Lane U, QA R3-31), `inspector.gradeStampS` / `gradeStampFadeS` (Lane U, QA R3-11).
- File: src/ui/ui.ts (`UiInternals`, test only)
  - `clearNews()`: drops queued and shown cards, banners, toasts and the caption; used by `__dh.clearNews()` in the e2e layer shots (lead, QA R3-26).
- Why: see DECISIONS.md "Phase 4 round 3".
- Status: applied (lanes, Phase 4 round 3; checked by the lead)

## Roadmap Phase 1 (applied; additive)

- `PlayerApi.damaged(out: DamagedCellView[]): number` and `DamagedCellView { x, y, progress }` (`src/core/contracts.ts`): the cells holding remembered partial damage (up to `out.length`, unexpired, still solid), written into a caller-owned array. Render keeps their crack stages (CUT_CORNERS #5). The fake player in `src/core/testing.ts` returns 0.

## Roadmap Phase 2 (applied; additive)

- `GameState.backpack.extra`: overflow ore past the capacity (count stays ≤ capacity). Saved as an extra element after `byRarity` (older saves read 0).
- `EconomyApi.rideSeconds(depthM, dir?)`: `'down'` rides are `lift.downSpeedMult` faster and capped at `lift.maxRideDownS`; up rides cap at `lift.maxRideS` (now 10 s).
- `EconomyApi.overflowCapacity()` and `EconomyApi.gateMult(layer)`; the pure rules live in `src/economy/rhythm.ts` (shared with the rate model and the sim).
- Events: `ore:collected.overflow?`, `overflow:full { capacity }`, `dig:gated { x, y, layer, needTier, mult }`.
- `BALANCE`: `layers[].minTool`, `dig.underToolHpMult`, `lift.maxRideDownS`, `lift.downSpeedMult`, `economy.overflow { capacityFrac, valueMult, afterTrips }`.
- `RateInputs.toolTier?`, `RateInputs.overflowOn?`; `AdviceStats.toolTier?`, `AdviceStats.overflowOn?`.

## Roadmap Phase 3 (applied; additive)

Set by the lead before the four lanes started (O: Work Orders, P: P2 rooms, Mother Lode, pet merging, egg tokens, G: Gerald finale and Field twists, V: Void art).

- `GameState`:
  - `orders: OrdersState` (`day` and `week` as local YYYYMMDD, `slots[ORDER_SLOTS]` of `{ def, target, progress, claimed }`; slots 0..2 daily, 3 weekly).
  - `eggTokens`, `stamps[STAMP_COUNT = 32]`, `snacks`, `twist`, `twistPick` (`TwistId`), `keepsakes[KEEPSAKE_COUNT = 8]`, `templeSolved`.
  - `stats.ordersClaimed`, `stats.merges`, `stats.lodesWon`, `stats.finales`.
  - All saved; saves from before Phase 3 load with the defaults (`tests/p3-contract.test.ts`).
- `ids.ts`: `SPECIAL.MotherLode` (14), `SPECIAL.Chime` (15), `EventKind` gains `'motherLode'` (the rotation list `EVENT_KINDS` is lane P's call), `TwistId` / `TWIST_IDS`.
- Events: `cell:changed`, `orders:rolled`, `order:progress`, `order:done`, `order:claimed`, `temple:chime`, `temple:solved`, `snack:found`, `lode:spawned`, `lode:ended`, `pet:merged`, `finale:start`, `finale:beat`, `finale:done`, `twist:picked`; `egg:bought.token?`; `CoinSource` gains `'order'`, `'lode'`, `'finale'`.
- APIs:
  - New `OrdersApi` (`ctx.orders`: `init`, `update`, `unlocked`, `list`, `claim`, `debugAdvanceDays`) with `OrderView`. Created in `src/game.ts` after the museum; `update` runs every sim step.
  - `PetsApi.mergePartners`, `PetsApi.merge`, `PetsApi.buyEggWithToken`.
  - `EventsApi.lode()`, `WorldApi.setLode` / `lodeCell`, `CharactersApi.finale`.
- Added during the phase:
  - `GameState.tokenEggs` (lead): eggs paid with a token per `EGG_KINDS` index, saved; replaces lane P's stopgap key in `cooldowns`.
  - Events `finale:request` (the Rebirth tab's Wake Gerald; `rebirth:request` still runs the bare cinematic) and `twist:sister { y }` (lane G). The Gerald finale and the twin Wendy (Wanda) also emit `wendy:start` / `wendy:end`.
  - `CharactersApi.cinematic` is true during the finale too (so a tab hide skips it and Wendy waits); `finale` is true for the finale alone.
  - `BALANCE` sections `orders` (lane O), `p2` (lane P; the lead added `p2.lode.spawnWindowS`), `ladder` (lane G), `voidArt` (lane V).
- Shared files carry one marker per lane (`// [P3-O ui]` and so on) in `ui.ts`, `audio.ts`, `content/inspector.ts`, `main.ts` (debug hooks), `core/events.ts` and `config/balance.ts`. Strings live in per-lane tables (`src/ui/i18n/en.p3o.ts`, `en.p3p.ts`, `en.p3g.ts`) spread into `enContent` and `en`; styles in `src/ui/styles.p3o.ts`, `styles.p3p.ts`, `styles.p3g.ts`, appended after the main sheet.

## Roadmap Phase 4 (applied; additive)

Set by the lead before the three lanes started (S: the shop and the lawn, H: the 3D hatch and portraits, F: find models in the rock).

- `RenderApi.setViewInset(right)` (built by the lead): a sheet over the right edge shifts the camera's view so the scene centres in the uncovered part; eased, snapped under reduced motion; `worldToScreen` / `screenToCell` follow it.
- `RenderApi.petPortrait(species)` / `findPortrait(findId)`: data URLs of portraits rendered from the models (null until baked or without WebGL); `src/ui/portrait.ts` `petPortrait(kit, species)` / `findPortrait(kit, findId)` return DOM elements that swap in the portrait on `portraits:ready`.
- Events: `hatch:reveal { species, rarity }`, `portraits:ready`; lane H added `hatch:stage { phase, kind, species, rarity, step, stage }` and the debug-only `hatch:preview`.
- The hub sets `--dh-sheet-w` and `is-hub` on the UI root while open (lane S); lane H centres the hatch caption in the uncovered part with it.
- `BALANCE` sections `showcase` (lane H: `hatch`, `portraits`) and `findArt` (lane F); lane S's sheet sizes live in its stylesheet.
- Per-lane markers `[P4-S|H|F ...]` in `ui.ts`, `renderer.ts`, `audio.ts`, `main.ts`, `events.ts`, `balance.ts`; strings `src/ui/i18n/en.p4{s,h}.ts`, styles `src/ui/styles.p4{s,h}.ts`.

## Roadmap Phase 5 (applied; additive)

- `src/ui/i18n/index.ts`: `LANGUAGES`, `languageOf(locale)`, `loadLocale(locale)` (lazy, awaited at boot in `main.ts`; `?lang=` overrides), `registerTable(lang, table)` (tests), and plural lookup: with a numeric `n` param, `t()` tries `<key>#<Intl.PluralRules category>` first. Tables `es`, `pt`, `fr`, `de`, `tr`, `pl` with English's keys.
- `src/core/format.ts`: `setNumberLocale(lang)` and `numberGroupSep()`; `formatNumber` and `groupInt` use the language's separators.
- `src/ui/font.ts`: a second `@font-face` for Latin Extended-A.
- Lane W: `Platform.getUserToken()` (required) and `Platform.onlineOverride?()`, `BoardRow.real?`, `OnlineApi` on `ctx.online` (with `WorldBoardView`, `WorldBoardRow`, `OnlinePeer`), `noopOnline()` and `FakePlatform.token` in `src/core/testing.ts`; `ctx.online.update(dt)` runs after `orders.update`; `BALANCE.online` (`url` empty = off, `sharedFields`); strings in `src/ui/i18n/en.p5w.ts`; styles in `src/ui/styles.p5w.ts`.

## Roadmap Phase 6 (applied; additive)

- `AudioApi.musicOn` / `setMusic(on)`: the Music toggle. Off silences the score only (the Singing Hole and every effect still play; the per-layer drone returns). Saved as `state.musicOff` (`src/core/state.ts`, default false; `src/core/save.ts` reads a missing field as false, so old saves keep music on). `noopAudio()` in `src/core/testing.ts` has both.
- `RenderApi.stats().lowPower?`: true once the frame-time guard has dropped the resolution; the score's director switches to the lighter mix. Optional, so stand-ins may leave it out.
- Event `'lift:rideStart'` gains `toRow?` (the row the ride ends on; `SURFACE_Y` going up), so the score can start the destination's theme as the cage lands.
- `AudioEngine.masterIn()`: the master input node (null before unlock), where the score's graph joins the engine, before the mute, compressor and limiter.
- New modules in Lane D's `src/audio/score/` (`themes`, `theory`, `conductor`, `players`, `score`, `director`, `sync`) and the dev-only `src/audio/dev/scoreRender.ts`; `__dh.scoreRender`, `scoreInstruments`, `scoreScenes` and `score` in `src/main.ts`; `tools/music.mjs`.
- HUD: a Music button (`data-testid="music-button"`) left of the sound toggle; strings `hud.music.on` / `hud.music.off` in all seven tables.

## Roadmap Phase 7 (applied; additive)

- New system `FeverApi` (`src/core/contracts.ts`), `ctx.fever` (`src/core/context.ts`), built by `createFever(ctx)` in `src/fever/fever.ts` after mechanics and stepped after `mechanics.update` (`src/game.ts`). The meter (`src/fever/meter.ts`, `FeverMeter`, `feverRate`) is plain data shared with `tools/sim.ts`. `noopFever()` in `src/core/testing.ts` is in `createTestCtx()`. Methods: `unlocked`, `level01`, `full`, `active`, `leftS`, `canFire`, `fire`, `powerMult`, `oreMult`, `update`, `debugSet`.
- Events (`src/core/events.ts`): `'fever:ready'` (the meter filled), `'fever:start'` `{ durationS, x, y, n }` and `'fever:end'` `{ cracked }`. `'ore:collected'` gains `fever?`: true when the ore took no backpack or overflow room, which happens only with `BALANCE.fever.freeOre` (off by default). Any ore collected during a Fever already carries `BALANCE.fever.oreMult` in its value.
- `BreakCause` gains `'fever'` (`src/core/ids.ts`): the two cells a Fever cracks beside each block the player digs. Listeners treat it like `'chain'` / `'blast'` (ore collected, mechanics set off, no hazard roll).
- `InputApi.consumeFever()`: true once per press of F or of the virtual `'fever'` button; `setVirtual` accepts `'fever'` (the HUD's big button). F is `MASK_FEVER` in `src/input/keyboard.ts`.
- `MechanicsApi.digSpeedMult()` includes `fever.powerMult()`; `EconomyApi.collectOre` multiplies by `fever.oreMult()` and, while `BALANCE.fever.freeOre`, counts the ore in no backpack slot.
- State (`src/core/state.ts`): `fever` (meter points, 0..`BALANCE.fever.full`) and `stats.fevers` (Fevers fired). `src/core/save.ts` clamps the meter and reads missing fields as 0, so old saves load with an empty meter.
- Work Orders: `METRIC.fever` (20) and `OrderNeed` `'fever'` (`src/orders/defs.ts`); the "Fire Dig Fever" order is offered once a Fever was fired and counts on `'fever:start'`.
- World generation: `isPathCell(seed, x, y, layer)` and `pathMult(x)` (`src/world/generation.ts`), and `BALANCE.path` (lane weights, the per-column windows, `faultMult` in `src/world/faults.ts`, `clusterMult` for Crystal clusters). Deterministic per field seed; the world of an existing field changes (the cells regenerate from the seed; dug masks are kept).
- `__dh.fever(v?)` and `__dh.fireFever()` in `src/main.ts`. HUD: `data-testid="fever-gauge"` and `"fever-button"`. Strings `hud.fever*`, `hint.fever.*`, `orders.text.fever*`, `orders.stamp.fever` and `insp.fever.*` in all seven tables.

## Roadmap Phase 8 (applied; additive)

- New system `CatchApi` (`src/core/contracts.ts`: `items` of `CatchItemView`, `active`, `offsetX`, `update`), `ctx.rideCatch` (`src/core/context.ts`), built by `createRideCatch(ctx)` in `src/catch/catch.ts` and stepped after `fever.update` (`src/game.ts`). The rules (`catchCount`, `crossTimes`, `catchKind`, `catchSide`, `catchRarity`, `judgeCatch`, `catchValue`, `expectedCatchValue`) are pure functions in `src/catch/schedule.ts`, shared with `tools/sim.ts`. `noopCatch()` in `src/core/testing.ts` is in `createTestCtx()`. `BALANCE.rideCatch` holds the numbers.
- `InputApi.consumeCatch()`: true once per fresh press of a dig key, a left click or a touch on the canvas, or the virtual dig button (edges only, never a held key). Ride Catch reads it on rides up.
- Events (`src/core/events.ts`): `'catch:spawn'`, `'catch:caught'` (`value`, world `x`/`y`, `n` catches ever), `'catch:missed'`, `'catch:whiff'`, `'catch:wanted'` (a catch press while the Skip offer holds the catch: the ride overlay declines the offer) and `'rival:pace'` (`lane`, `crewId`, `ahead`, `diffM`, the crew cage's world `x`/`y`; render-only). `'grade:stamped'` gains optional `full` (the big stamp) and `record` (a new best score); absent, both mean the big stamp as before. `CoinSource` gains `'catch'`.
- `SDK_HOLD_RIDE` (`src/core/ids.ts`) names the ride overlay's SDK-only hold (`RIDE_HOLD` in `src/ui/panels/ride.ts` is now this constant); Ride Catch opens only while `gameplay.holds(SDK_HOLD_RIDE)` is false. `BALANCE.lift.skipOfferS` (3): the Skip offer shows for the first 3 s of a ride up at most.
- The economy sells the backpack on `'surface:arrived'` (`src/economy/economy.ts`, the usual `'sell'` event).
- `scoreTrip(trip, maxDepth, eco, B)` is exported from `src/characters/inspector.ts` (the Hole Grade score, shared with the sim). The inspector compares it with `state.bestGradeScore` to pick the big or the short stamp. `BALANCE.inspector.shortStampS` (2.8) and `shortHoldS` (0.7).
- State (`src/core/state.ts`): `bestGradeScore` (-1 = none yet; kept across rebirths), `stats.catches` and `stats.catchesPerfect`. `src/core/save.ts` reads missing fields as -1 / 0, so an older save's next stamp is a full one.
- Render: `LiftCage` (`src/render/fx.ts`) exposes its world `x`/`y`/`z`; `CatchFx` (`src/render/catchfx.ts`) is a third `ParticleExtras` after the void debris and the lode beacon, with `CATCH_CHUNKS` and `CATCH_QUADS` added to the particle meshes' reserved capacity.
- Audio: `sfx.catchPluck(e, midi, perfect)`, `sfx.catchWhiff(e)` and `syncPluck(c, midi, t)` (`src/audio/score/sync.ts`, a pitch snapped to the score's chord); the audio gate table gains `whiff` (`GATE_COUNT` 15).
- UI: `GradeChip` (`src/ui/panels/grade.ts`), `GradeStamp.show(grade, verdict, record)`, `Hub.noteArrivalSale(amount)` / `newVisit()`, `RideOverlay.onCatchWanted()`, `sellShowerCount(amount)` (`src/ui/hub.ts`). Testids `buy-ride`, `grade-chip` and `grade-best`. Strings `hub.buyRide*`, `hub.buyDig*`, `hub.saving*`, `grade.best`, `grade.short`, `hint.catch.*`, `pop.perfect` and `rival.pace.*` in all seven tables (`src/ui/i18n/en.p8.ts`), the stylesheet `src/ui/styles.p8.ts`.
- `__dh.rideCatch()` in `src/main.ts` (the catch's state: active, items, catches, perfect, best grade score).
- `BALANCE.economy.surfaceOverheadS` 16 → 7 and `BALANCE.fever.unlockTrips` 1 → 3 (DECISIONS.md "Roadmap Phase 8").
