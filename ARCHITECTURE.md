# Deepest Hole: Architecture

This is the contract between the lanes (SPEC §0.2). `SPEC.md` is the source of truth for *what*;
this file says *who* and *how modules talk*. Code-level contracts live in:

| File | What it fixes |
|---|---|
| `src/core/contracts.ts` | Every system interface (`WorldApi`, `RenderApi`, `PlayerApi`, …, `Platform`) |
| `src/core/events.ts` | `GameEvents`: every event name and payload, plus the `EventBus` |
| `src/core/state.ts` | `GameState` (everything saved), `COOLDOWN` keys, content counts |
| `src/core/context.ts` | `Ctx`: what every system receives |
| `src/core/ids.ts` | Shared ids: layers, rarities, specials, upgrade kinds, eggs, abilities, events, panels |
| `src/core/field.ts` | Field geometry, coordinates, layer-of-row, surface prop anchors |
| `src/config/balance.ts` | Every tunable |
| `src/core/testing.ts` | Test fakes: `createTestCtx`, `FakeWorld`, `FakePlatform`, no-op systems |

**Changing a contract:** a lane never edits files outside its directories. Write the request (file,
exact change, why) to `CONTRACT_CHANGES.md`; the lead applies it. Until then, work around it inside
your lane (e.g. a local helper) and keep the contract compiling.

---

## 1. Module list and ownership

| Lane | Owns (exclusive write access) | Public entry points |
|---|---|---|
| **Lead** | `src/main.ts`, `src/core/{context,contracts,events,ids,field,state,dug,rng,time,loop,format,phase,testing}.ts`, `src/config/balance.ts` (structure), `index.html`, configs, `tools/{run-ts,size,package,compliance,verify}.mjs`, `e2e/`, root docs | `boot()` |
| **A** | `src/world/`, `src/render/` | `createWorld(ctx): WorldApi` (`world/world.ts`), `generateCell(seed,x,y,out)` (`world/generation.ts`), `createRender(ctx): RenderApi` (`render/renderer.ts`) |
| **B** | `src/player/`, `src/input/`, `src/mechanics/` | `createPlayer` (`player/controller.ts`), `createHazard` (`player/hazard.ts`), `createInput` (`input/input.ts`), `createMechanics` (`mechanics/mechanics.ts`) |
| **C** | `src/economy/`, `src/pets/`, `src/core/save.ts`, `tools/sim.ts`, numeric values in `src/config/balance.ts` | `createEconomy` (`economy/economy.ts`), `createPets` (`pets/pets.ts`), `createSave`, `serializeState`, `deserializeState` (`core/save.ts`), `main()` (`tools/sim.ts`) |
| **D** | `src/ui/` (except `src/ui/i18n/en.content.ts`), `src/audio/` | `createUi` (`ui/ui.ts`), `createAudio` (`audio/audio.ts`), `t()`, `setLocale()` (`ui/i18n/index.ts`) |
| **E** | `src/platform/`, `src/rivals/`, `src/events/` | `createPlatform()` (`platform/platform.ts`), `createAds`, `createGameplay`, `createRivals`, `createEvents` |
| **F** | `src/content/`, `src/characters/`, `src/museum/`, `src/ui/i18n/en.content.ts`, `CONTENT.md` | `createInspector` (`characters/inspector.ts`), `createCharacters` (`characters/characters.ts`), `createMuseum` (`museum/museum.ts`) |

**Roadmap Phase 3** added `src/orders/` (Work Orders: `createOrders(ctx): OrdersApi`, `ctx.orders`), `src/mechanics/temple.ts` (the Crystal Temple puzzle), `src/characters/finale.ts` (the Gerald finale), `src/content/twists.ts` (Field twists, read through `twistFx(state)`) and `src/render/void*.ts` (the Void art). Per-lane strings and styles live in `src/ui/i18n/en.p3{o,p,g}.ts` and `src/ui/styles.p3{o,p,g}.ts` (see `CONTRACT_CHANGES.md`).

**Roadmap Phase 4** added `src/ui/hubSigns.ts` (lawn signposts), `src/ui/portrait.ts` (portrait elements), `src/render/portraits.ts` (the portrait bake), `src/render/hatchStage.ts` + `src/render/showcase.ts` (the 3D hatch on the egg pedestal), `src/render/findModels.ts` (find models in the rock) and `RenderApi.setViewInset` / `petPortrait` / `findPortrait`.

**Roadmap Phase 5** added the language tables `src/ui/i18n/{es,pt,fr,de,tr,pl}.ts` (lazily loaded chunks; `loadLocale` at boot), `src/online/` (`ctx.online`: the World Board client and shared fields, off unless a server URL is configured) and `server/` (the dependency-free Node World server, deployed separately; `server/DEPLOY.md`).

**Roadmap Phase 6** added the Deep Score in `src/audio/score/` (Lane D): `themes.ts` (nine places: key, tempo, form, four stems), `theory.ts` (chords, voicing, the motif), `conductor.ts` (pure musical decisions written into a pooled event buffer, two decks for crossfades), `players.ts` (the instrument recipes), `score.ts` (`ScoreRuntime`: its own graph, hall and voice budget, joined to the engine at `masterIn()`), `director.ts` (reads the game and the bus: place, level, cues) and `sync.ts` (ore notes on the chord and the grid). `createAudio` builds both and runs `director.update(dt)` then `score.update()` each frame (notes queue and are built over the frames before they start and in the one audio idle callback, with the score's own `SoundBank` for drums and plucked notes); `src/audio/dev/scoreRender.ts` and `tools/music.mjs` render it offline.

**Roadmap Phase 7** added Dig Fever in `src/fever/`: `meter.ts` (`FeverMeter`, the meter's rules as plain data, shared with `tools/sim.ts`) and `fever.ts` (`createFever(ctx): FeverApi`, `ctx.fever`: fills on digs and breaks, fires on `input.consumeFever()` or the HUD's big button, multiplies dig speed and ore value, queues the 3-wide tunnel's cracks and breaks them on its next step with cause `'fever'`). The HUD's meter and button are in `src/ui/hud.ts` with `src/ui/styles.p7f.ts` and `src/ui/i18n/en.p7f.ts`. "More of each layer on your path" is world generation: `isPathCell` / `pathMult` in `src/world/generation.ts` and the lane's extra fault lines in `src/world/faults.ts`, all from `BALANCE.path`.

**Roadmap Phase 8** added Ride Catch in `src/catch/`: `schedule.ts` (the rules as pure functions of `BALANCE.rideCatch`, shared with `tools/sim.ts`) and `catch.ts` (`createRideCatch(ctx): CatchApi`, `ctx.rideCatch`: opens on a ride up once the Skip offer's SDK hold is let go, judges `input.consumeCatch()` presses at each crossing, pays through `economy.addCoins(…, 'catch')`). The items are drawn by `src/render/catchfx.ts` (`CatchFx`, a `ParticleExtras` in the particle meshes' reserved capacity). Quicker surface visits: the economy sells on `surface:arrived`; the inspector stamps the big stamp only for the first stamp or a record (`state.bestGradeScore`, `scoreTrip`), the UI shows `GradeChip` (`src/ui/panels/grade.ts`) otherwise; the hub's footer holds Buy and ride down while the backpack is empty (`src/ui/hub.ts`). The pacing rival crew is in `src/rivals/render.ts`. Strings in `src/ui/i18n/en.p8.ts`, styles in `src/ui/styles.p8.ts`.

Lanes may add any files inside their own directories. Tests go in `tests/<lane-letter>-*.test.ts`
(e.g. `tests/a-mesher.test.ts`); each lane writes only its own test files.

Data tables other lanes read (keep the exported names and shapes; values/strings are the owner's):
`src/content/{finds,fossils,rooms,inspector}.ts` (F), `src/pets/species.ts` (C), `src/rivals/crews.ts` (E).

---

## 2. Coordinates and the field

- Field = 58 columns: 2 edge + 8 lanes × 5 + 7 walls × 2 + 2 edge. Player lane = index 3 (“lane 4”), x 23..27.
- **Diggable area** = x 21..29 (lane + both walls), y ≥ 0: 9 columns = the 9-bit row masks in `state.dug`/`state.oreTaken`.
- Row `y` spans depth `[y, y+1)` m. Layer of a row = layer whose `startDepth <= y`. Displayed depth = `y + 1` (0 at surface). Surface walk row `y = -1`.
- World space: cell (x, y) centre = `(x + 0.5, -(y + 0.5), 0)`. Cut plane (front faces) at `z = +0.5`, back wall at `z = -0.5`. Surface props sit at `z < 0` on the lawn (`SURFACE_LAYOUT`).
- Spawn column `SPAWN_X = 25`. FTUE guarantees (common ore row 2, worm row 4, Rubber Duck row 6, extra ore rows) are in this column (`BALANCE.ftue`). Below the FTUE rows the spawn column also gets one guaranteed ore per window of 2–4 rows (`BALANCE.world.spawnVein`), so a player who only holds dig down still fills the backpack. Every Buried Room puts its loot (chests, Dino Nest egg and fossil) at `x = SPAWN_X`, on the fall path.
- Rival lanes are never stored as cells. Rival shafts are rendered as simple boxes (Lane E).
- Gerald's cavern: rows `[gerald.cavernTopRow, +cavernRows)` are air across the **whole** field width (generation), so the cavern reads as vast; Gerald sits behind the cut plane.

## 3. Context, boot, step order

`Ctx` (`src/core/context.ts`) holds `state, bus, clock, balance, rng, flags` and every system.
**Factories** `createX(ctx)` may read `ctx.state`/`ctx.balance` and subscribe to the bus, but must
not call other systems (they may not exist yet). Calls to other systems happen in handlers,
`init()`, `update()`. **Always read `ctx.state`** (it is replaced wholesale on load), never cache it.

**Boot** (`src/main.ts`): `createPlatform()` → `loadingStart()` → `setLocale(platform.locale())` →
`save.load()` (or `createInitialState`) → create systems in this order: gameplay, ads, world, render,
input, economy, pets, mechanics, fever, hazard, player, rivals, events, inspector, characters, museum, audio,
ui → `render.init(canvas)`, `input.init(canvas)`, `characters.init()`, `museum.init()`, `audio.init()`,
`ui.init(#ui)` → offline earnings (`economy.offlineEarnings`, `rivals.advanceOffline` →
`'offline:earnings'`) → loop start → after the first rendered frame: `loadingStop()`, `gameplay.begin()`.

**Fixed step** (60 Hz, skipped while `ctx.flags.paused`): `clock.advance` → `input.update` →
`events.update` → `player.update` → `mechanics.update` → `fever.update` (Roadmap Phase 7) → `rideCatch.update` (Roadmap Phase 8) → `pets.update` → `hazard.update` →
`rivals.update` → `inspector.update` → `museum.update` → `save.update`.

**Render frame**: `ctx.flags.paused = !gameplay.active` → `player.interpolate(alpha)` →
`characters.update(dt, alpha)` → `render.render(alpha, frameMs)` → `ui.update(dt)` (≤10 Hz DOM writes
inside) → `audio.update(dt)`.

**Pausing**: the simulation is paused whenever `GameplayApi` has any block reason: a full panel
(UI calls `gameplay.block('panel:<id>')` / `unblock`), an ad (`ads` blocks `'ad'`), the rebirth
cinematic (`characters` blocks `'cinematic'`). While paused, main disables input. Render keeps going
(menus animate). Timers that must keep running in real time (UI animations, cinematic) use the
render `dt`. Wall-clock things (events schedule, cooldowns, offline) use `clock.now()`.

## 4. Events (who emits, who listens)

Full payload types: `src/core/events.ts`. Emitters may reuse payload objects; listeners copy.

| Event | Emitter | Main listeners |
|---|---|---|
| `block:hit` | B digging | A (crack stage), D (dig-hit sfx) |
| `block:broken` | A `world.breakCell` (every clear) | C (ore → backpack unless cause wendy/debug; Crystal → `mechanics.onCrystalBroken`; FossilEgg → egg), B (worm, pot, fault chain, gas fuse, frost; hazard roll on cause `dig`), F (find, fossil piece, chest, firstDig line), A (particles, chunk dirty, shake), D (break sfx) |
| `room:discovered` | A (inside `breakCell` when a RoomWall of a room with `!state.rooms[id]` breaks) | F (sets `state.rooms[id]`, inspector), A (light room, camera nudge), D (sting, note card) |
| `world:reset` | A `world.reset` | A render (rebuild all), F, E |
| `ore:pulled` | A `world.pullOre` | C (collects it like a break) |
| `ore:collected` / `ore:lost` / `backpack:full` / `overflow:full` | C | D (+value pop, HALF tag for overflow ore, note, toast Epic+, the backpack bar's overflow part, lift pulse only while ore is lost), F (rareOre line, trip value), A (sparkle) |
| `dig:gated` | B digging (Roadmap Phase 2 tool gate, once per target block) | D (the gate hint, the Tools tab line) |
| `coins:changed`, `sell`, `purchase` | C | D (count-up, sfx), C save, F (firstSell) |
| `depth:changed`, `depth:record`, `layer:entered`, `mechanic:first` | B | D (HUD, banner, hint), F (lines, certificates, Gerald), A (palette), E (rivals) |
| `lift:*`, `surface:arrived`, `surface:left` | B | D (ride overlay, hub), F (grade), E (rivals' reactions) |
| `grade:stamped` | F (on `surface:arrived`) | D (stamp animation, then emits `grade:done`; Roadmap Phase 8: `full: false` is the short stamp in the corner and `grade:done` follows after `shortHoldS`) |
| `grade:done` | D | E ads (midgame if eligible) → emits `surface:ready` |
| `surface:ready` | E ads | D (opens hub; Pickaxe highlighted first time) |
| `worm:boost`, `pot:burst`, `fault:*`, `gas:*`, `combo*`, `heat:*`, `void:float`, `phase:blocked` | B | A (fx), D (coins fly, combo counter, sfx), F (lines) |
| `catch:spawn`, `catch:caught`, `catch:missed`, `catch:whiff` (Roadmap Phase 8) | `src/catch` | D (first-item hint, value pop and coin flight, the pluck and whiff sfx), A (the catch burst) |
| `catch:wanted` (Roadmap Phase 8) | `src/catch` | D (the ride overlay declines the Skip offer) |
| `rival:pace` (Roadmap Phase 8) | E rivals render | D (the crew name tag beside its cage) |
| `fever:ready`, `fever:start`, `fever:end` (Roadmap Phase 7) | `src/fever` | D (meter, big button, first-ready hint, sfx, the score's Peak and drum fill), A (camera punch, ring, sparkles), F (Inspector lines), orders (`METRIC.fever` on start) |
| `rumble:*`, `cavein`, `cavein:resolved` | B hazard | D (prompt, panel, sfx), A (shake/dust/vignette), F (lines), E ads (revive offered) |
| `egg:*`, `hatch:start`, `pet:*`, `offline:*` | C (main emits `offline:earnings` at boot) | D (panels, hatch overlay, return card), F (pet models, lines) |
| `find:found`, `fossil:*`, `room:chest`, `certificate` | F museum / inspector | D (cards), C save, A (plinth glow) |
| `inspector:say` | F | D (bubble) |
| `inspector:card` | F (a find or room card claims its Inspector line) | D (the line shows inside the card, never the bubble) |
| `inspector:hub` | F (first sell, first purchase: once ever) | D (the line shows in the hub's Inspector strip, never the bubble; QA R3-06) |
| `gerald:*`, `rebirth:*` | F (`rebirth:request`: the bare cinematic, debug and tests) | D, A, E, C |
| `finale:request`, `finale:*`, `twist:picked` | D's Rebirth tab (`finale:request`, `twist:picked`); F finale (`finale:start`, `finale:beat`, `finale:done`) | D finale overlay, audio, F lines |
| `orders:rolled`, `order:*` | `src/orders` | D (hub Orders button and clipboard, toasts, Museum stamps), audio |
| `temple:chime`, `temple:solved`, `snack:found` | B `mechanics/temple.ts` (chimes, solve); F museum (snacks, from the cupboard's chest) | A (ring and flash, lit chimes), audio, F lines |
| `lode:spawned`, `lode:ended`, `cell:changed` | E events (race); A world (`cell:changed` on `setLode`) | A (geode look, beacon, bursts; re-mesh on `cell:changed`), D (HUD race plaque), audio |
| `pet:merged` | C pets | D (toast), F (first merge line), C save |
| `hatch:stage`, `hatch:reveal` | D hatch overlay (it owns the hatch timeline) | A (the 3D stage on the egg pedestal), audio (the build-up beats and the fanfare on the reveal) |
| `portraits:ready` | A render (after the pets batch and after the finds) | D (`src/ui/portrait.ts` swaps the 2D icons for the portraits) |
| `rival:overtake` | E | D (toast), F (line) |
| `event:start/end`, `wendy:start/end` | E | A (tint, particles, camera pan), D (chip, sting), F (Wendy model, line) |
| `ui:panel`, `hint:*`, `toast` | D (anyone may emit `toast`) | E gameplay |
| `ad:*`, `ads:hiddenChanged`, `reward:granted`, `oreBoost:changed` | E | D, C |
| `happytime` | C (first Mythic), F (first fossil set, first rebirth) | E (checks `state.happy`, calls `platform.happytime()` once) |
| `save:request` | anyone | C save |

**Break causes** (`BreakCause`): `dig` (player), `chain` (fault ripple), `blast` (gas), `pet` (Digger),
`wendy`, `debug` (`__dh.setDepth`). `debug` breaks give nothing and trigger nothing except world/render.
`wendy` breaks give no ore (her castings are pickups instead) and trigger no mechanics.
Fault lines do not re-trigger from `chain` breaks.

## 5. Key flows

**Dig**: B finds the target (pointer cell if adjacent, else facing/down), checks `mechanics.isPhased`,
accumulates damage `digPower × mechanics.digSpeedMult() × dt / hp` (break time floored at 0.08 s),
multiplies a block's HP by `economy.gateMult(layer)` (Roadmap Phase 2 tool gate: a layer whose `minTool` is above your tool tier, emitting `dig:gated`), emits `block:hit`, keeps partial damage 2 s after release (listed by `player.damaged(out)`, so render keeps those crack stages), calls `world.breakCell(x,y,'dig')`.

**Ore value** (C): `base[rarity] × layerMult × mutation × (goldRush ? 2 : 1) × comboMult × permanentMult × (oreBoost ? 2 : 1)`.
Mutation roll: Rainbow 0.1% → Golden 1% → (Crystal Rain active) Crystal 20%. Luck shifts rarity weights.

**Surface arrival**: B ride ends → `lift:arrived{surface}` → auto-walk to `SURFACE_LAYOUT.sellStandCol`
→ `surface:arrived{trip summary}` → F `grade:stamped` → D stamp (BALANCE.inspector.gradeStampS 3.4 s, the last 0.4 s a fade; a fresh tap, click, Space, E or Enter after 0.5 s skips to the fade, QA R3-11) → `grade:done` → E midgame if
eligible (session > 3 min, ≥ 1 full trip, no revive offered and no rewarded watched this trip) →
`surface:ready` → D opens the hub (full panel). Leaving: hub "Ride down" → `player.rideDown()`, or
dig input on the lawn → B emits `surface:left` and resets `state.trip = newTrip(depth)`. While a return point
exists, lawn dig input is Ride down (over the return shaft the miner drops in when the fall is no slower than
the ride); only a lawn with no open shaft (fresh field, after a rebirth) digs a new hole (QA R2-03), always at
the spawn column x = 25: dig input elsewhere on such a lawn (keys, touch, a pointer below the grass, a click
on the miner) walks the miner there first (QA R3-01).

**Room loot** (A world + B player): when the miner stands in any open cell of a Buried Room,
`collectRoomLoot` (src/world/roomLoot.ts) breaks every loot cell of that room still in the rock through
`world.breakCell(…, 'dig')`, so the usual `room:chest` / `egg:found` / `fossil:found` listeners pay it once.

**Trip stats** (`state.trip`): B resets on leaving the surface and tracks `maxDepth`; C adds
`oreValue`; F adds `finds`; B hazard sets `reviveOffered`; E sets `rewardedWatched`.

**Rewarded ad** (E): `ads.requestRewarded(p, onReward, onNoReward)` → `gameplay.block('ad')`,
`ui.setAdBusy(true)` → `platform.requestAd('rewarded', …)` → `adStarted`: `audio.setAdMuted(true)` →
`adFinished`: unmute, unblock, `onReward()` + `reward:granted` (UI plays a reward animation) →
`adError`: unmute, unblock, no reward, toast by code (`ads.noAd` for transient codes, `ads.noAdSession` for
`adsDisabled`, `ads.noAdBlock` for adblock), hide ad buttons (`ads:hiddenChanged {hidden, until, reason}`):
10 min for most codes, for the whole session on `adsDisabled` (Basic Launch; a midgame `adsDisabled` too unless
`platform.isOfflineMode()`), and while `hasAdblock()` is true. `onReward` may return `false` for "nothing granted"
(no reward animation, no cooldown).
There is no start watchdog: the game stays blocked until `adFinished`/`adError`, with one 120 s safety
timeout (`BALANCE.ads.playWatchdogS`, re-armed on `adStarted`); late callbacks are still honoured (a late
`adFinished` grants once). `ads.hiddenReason` (`adblock` | `disabled` | `error`) picks the inline notice text.
MockPlatform without the SDK reports `adsUnavailable()`, so no rewarded button shows from boot.
UI only shows a rewarded button when `ads.rewardedVisible(p)`; the coin/decline option beside it has
identical size and style and is always present. While the ride overlay offers the rewarded Skip, the gate
sends `gameplayStop` through an SDK-only hold (`gameplay.sdkHold('ride')`) without pausing the sim.

**Cave-in** (B hazard): rumble warning 3 s (`rumble:start`) → lift called in time → `rumble:escaped`;
else Guard ready → `pets.consumeGuard()` → `cavein{guard:true}` + `cavein:resolved{guard}`; else
`cavein{guard:false}`, `player.setFrozen(true)`, D opens the cave-in panel →
`hazard.resolveCaveIn('ad'|'coins'|'none')`. Player always stays at depth.

**Rebirth** (F): D Rebirth tab (the player picks the next field's twist: `twist:picked`) → `finale:request`
→ F finale (Roadmap Phase 3: feed, tickle, roar, ore rain, the keepsake card; blocks `'cinematic'`, Skip and
Esc jump to the card) → F cinematic (≤ 6 s, skippable) → `economy.applyRebirth()` (C resets coins/tools/
upgrades/depth, snacks, the temple and the overflow, applies the twist pick, `rebirths++`, `fieldNumber++`),
`world.reset(fieldNumber)`, `rivals.newField()`, `player.teleport(SPAWN_X, SURFACE_Y)` → `rebirth:done` (the
finale's purse is paid now) → `happytime{rebirth}` the first time. `rebirth:request` still runs the bare cinematic.

**Offline** (main + C + E): at boot, `awayS = clamp(now − lastSeen, 0, economy.offlineCapS())`
(clock rollback → 0) → `coins = economy.offlineEarnings(awayS)`, `passed = rivals.advanceOffline(awayS)`
→ `offline:earnings` → D return card ([Collect] / [▶ ×2], auto-collect after 15 s, or a dig key, a playfield
press or Esc collects). The card blocks while open (`gameplay.block('panel:return')`: sim paused, SDK
`gameplayStop`), so its rewarded ×2 never sits on an active gameplay screen; either button closes it (QA R2-11).
C updates `state.lastSeen` on every save. **Payout:** D emits `offline:collected {coins (already doubled), doubled}` and C adds the coins on that event; the UI never calls `addCoins` for the return card.

## 6. Platform (SPEC §16)

`Platform` (contracts.ts) is the only gateway to `window.CrazyGames`. `CrazyPlatform` wraps SDK v3;
`MockPlatform` is used when the script failed to load, `init()` threw, or `environment === 'disabled'`.
Verified against docs.crazygames.com (see DECISIONS.md): `environment`, `user.systemInfo`,
`user.isUserAccountAvailable` are properties; `data.*` is synchronous (localStorage-like);
`adError` receives `{ code, message }` (`adsDisabled`, `unfilled`, `adblock`, `adCooldown`, `other`);
`game.settings.muteAudio` must be respected and wins over the in-game toggle.
`GameplayApi` is the idempotent gate around `gameplayStart`/`gameplayStop` (reason set; never two
starts or two stops in a row). Block reasons pause the sim and stop SDK gameplay; SDK-only holds
(`sdkHold`/`sdkRelease`, used by the ride Skip offer) stop SDK gameplay without pausing the sim.
When the SDK reports `user.systemInfo.device.type`, it decides touch controls once at boot. `src/platform/session.ts` (driven by main.ts) decides when gameplay first
starts and handles page visibility: a plain tab hide calls nothing (per the SDK docs); a hide during the
rebirth cinematic blocks a `hidden` reason and skips the cinematic so the rebirth is applied before the save.

## 7. Rendering budget rules (SPEC §18)

One terrain material; chunk meshes of 16 rows × 58 columns, face-culled, vertex colours, baked AO;
≤ 1 chunk rebuild per frame; chunks only within ±2 screen heights. Characters/props use
`render.createLitMaterial()` (vertex-colour Lambert with lamp darkness). No shadows, no
post-processing, no textures beyond one ≤ 256 px canvas atlas. Pools for particles (≤ 200), popups,
ripples. Zero allocations in per-frame code: reuse vectors, arrays and payload objects.
Nothing is built inside a discovery event: every GPU program is compiled on the first frame, Gerald's
cavern and model and Wendy are built in idle time ahead of need, Museum plinths are built one per idle
period, Buried Room props are built hidden once the camera is within 120 rows of the room (QA R3-13), far
terrain chunks are prefetched in idle time with at most one chunk job per animation frame across the
in-frame and idle paths (QA R3-03), a dug cell re-meshes only the diggable band of its chunk (QA R3-02), and about 160 fixed sound recipes are pre-rendered with OfflineAudioContext (≤ 6 MB, current layer
first) and replayed as single buffer sources. Focus pans keep the miner inside the HUD-safe band.
The impact hold on heavy breaks (Roadmap Phase 1, `src/render/juice.ts`) slows only the render dt of the camera and
particles for 40-70 ms; the simulation, clock and loop never pause for juice. Particles are one pool of 200 drawn by two
instanced meshes (lit chunks; soft quads, additive or normal in one draw call), with debris floors found once at spawn.

## 8. Strings

Every player-facing string is an i18n key: `t(key, params)` from `src/ui/i18n`. UI strings: D in
`en.ts`. Written content (Inspector lines `insp.<trigger>.<n>`, finds `find.<key>.name/.desc`,
fossils, rooms, certificates `cert.<depth>.title/.body`, grade verdicts `grade.<letter>.<n>`): F in
`en.content.ts`, merged into `en.ts` by the lead. Inspector triggers and variant counts:
`src/content/inspector.ts`. Never mention ads in Inspector lines.

## 9. Testing rules

- Unit tests: `npm test` (`vitest run`, never watch). Each lane's tests import its own code plus
  `src/core/*` and the fakes in `src/core/testing.ts`; never another lane's implementation (it is
  in flux). Integration tests are the lead's (Phase 2).
- No browser in lanes: only the lead/QA run Playwright, one browser process at a time.
- `npm run typecheck` must stay green; every command gets a timeout; `NODE_OPTIONS=--max-old-space-size=2048`.

## 10. Debug hooks (SPEC §19)

When `environment !== 'crazygames'`, main exposes `window.__dh`:
`setDepth(m)` (B `player.teleport` + `debug` breaks), `grant(coins)` (C `addCoins('grant')`),
`triggerEvent(name)` (E `events.trigger`), `spawnFind(id)` (F `museum.grantFind`),
`fillBackpack()` (C `debugFillBackpack`), Roadmap Phase 3's `orders.{list,advanceDays,complete,claim,unlock}`, `lode()`, `eggTokens(n)`, `finale(snacks)`, `twist(id)`, `void(m, lamp)`, `voidPreview(kind)`, `voidFx(name, note)`, Roadmap Phase 4's `hatch(kind, rarity, species, sticker)`, `portraits(show)`, `findAt(id)`, `findsHere(ids)`, `findStats()`, Roadmap Phase 5's `online.{status,submit,board}`, Roadmap Phase 6's `score()` (place, level, voices, notes stolen, bakes), `scoreScenes()`, `scoreRender(name, wav, seconds)` and `scoreInstruments()` (offline renders and measurements of the score, loaded on demand as their own chunk; `tools/music.mjs` drives them), Roadmap Phase 7's `fever(v)` (sets the meter to v of full, returns its state) and `fireFever()`, Roadmap Phase 8's `rideCatch()` (the catch's state: active, items, catches, perfect, best grade score), plus `ctx`, `loop`, `forceAdErrors(on)`, `advance(s)`, the perf probe, `clearNews()` and `audioMix()` (Roadmap Phase 1: renders every sound alone through the mix chain and checks it against `src/audio/dev/measure.ts` targets; loaded on demand as its own chunk).

## 11. Shared pure helpers (lead-owned, use them; don't re-implement)

- `src/core/format.ts`: `formatNumber` (999, 1.2K, 3.4M, 5.6B, 7.8T), `formatClock` (m:ss).
- `src/core/phase.ts`: `isPhasedAt(seed, x, y, tS)`, `phaseOffset(seed, x, y)`: Void phase timing shared by
  Lane B logic (`mechanics.isPhased` uses `ctx.clock.gameS`) and Lane A's shader (same offset as a vertex attribute,
  `uTime = ctx.clock.gameS`).
- `src/core/rng.ts`: `hash4`, `hash01`, `hash1`, `weightedPick`, `Rng`.
- `src/core/field.ts`: geometry, `layerOfRow`, `depthOfRow`, `rowOfDepth`, `fieldSeed`, `SURFACE_LAYOUT`.

## 12. Cross-lane responsibilities that are easy to miss

| Feature | Logic | Visual / UI |
|---|---|---|
| Luck | Generation fixes each ore's rarity (world-stable). On collection, C rolls `luck` for a one-tier bump ("Lucky!"). | D pop text; F Lucky pet sparkle |
| Lamp radius | C `economy.lampRadius()` = upgrade + Glow pets; B `mechanics.lampBonus()` = +2 near crystals | A lamp shader + dark glints of Rare+ ore and finds |
| Heat | B (gain/drain/frost/halving) | D heat bar + warm edge glow (DOM); A shimmer (terrain vertex wobble) |
| Rumble | B hazard | A shake + falling dust; D red vignette (DOM), "RIDE UP!" on the lift button, cave-in panel |
| Events | E schedule; C reads `events.isActive('goldRush'/'crystalRain')` when valuing ore; E Wendy clears cells + castings | A tint + gold/crystal particles + camera pan; F Wendy model; D chip + sting; E rival-lane tunnel boxes |
| Rooms | A embeds + emits `room:discovered`; F sets `state.rooms`, pays chests | A lights the room + nudges camera; F props; D note card + sting |
| Finds/fossils | A places; F awards (`state.finds`, `state.fossils`, duplicates → coins) | A glowing object in the block; D find card + Journal; F plinths + lawn skeletons |
| Fossil eggs | A places (≈1 per 60 m, amber glow); C adds to `state.eggs` on break | A glow; D toast |
| Pets | C abilities, eggs, hatching, offline rate | F models (follow, bob, fire animations, Sniffer arrow); D Eggs/Pets tabs, hatch overlay, Guard shield icon |
| Gerald | F (seen, snore + knock events, cinematic, rebirth orchestration) | A cavern air + lit region; F model; D audio for snore/knock; D Rebirth tab |
| Lift | B state machine | A cage + cable in your shaft; E rival lifts; D lift button, ride overlay, Skip ride |
| Overtakes | E (detect, coin bonus via `economy.addCoins('overtake')`) | D toast; F line |
| happytime | emitters raise `happytime` | E calls `platform.happytime()` once per reason (`state.happy`) |
| Save triggers | C listens to sell/purchase/hatch/find/room/rebirth + 15 s autosave; main saves on hide/pagehide | — |

## 13. DOM hooks for e2e (Lane D must provide these `data-testid`s)

`hud-depth`, `hud-coins`, `hud-backpack`, `inspector-bubble`, `grade-stamp`, `hub`, `hub-close`, `sell-all`,
`shop-tab-<tools|upgrades|eggs|pets|museum|rebirth>`, `shop-buy-tool`, `shop-buy-<upgradeKind>`, `ride-down`,
`lift-button`, `ride-overlay`, `return-card`, `return-collect`, `return-double`, `cavein-panel`,
`cavein-ad`, `cavein-pay`, `cavein-letgo`, `event-chip`, `board`, `journal-entry-<findKey>` (with
`data-found="true|false"`), `toast`, `touch-left`, `touch-right`, `touch-lift`, `touch-float`, `ad-busy`, `hub-inspector` (the hub's Inspector strip).
Roadmap Phase 6: `music-button` (`aria-pressed="true"` while the music is off). Roadmap Phase 7: `fever-gauge` (the meter, a progressbar) and `fever-button` (the big button, shown while the Fever can fire). Roadmap Phase 8: `buy-ride` (Buy and ride down, in the hub footer while the backpack is empty), `grade-chip` (the short stamp) and `grade-best` (the big stamp's Personal best ribbon).
Roadmap Phase 5: `hub-section-world`, `world-panel`, `world-you`, `world-status`, `world-retry`, `world-mine` (only when a World server is configured).
Roadmap Phase 4: `hub-section-<shop|pets>` (the rail; `shop-tab-museum` and `shop-tab-rebirth` are rail tabs too; `shop-tab-tools|upgrades|eggs|pets` are the two-pill switches), `hub-place-<museum|eggs|ride|sell|shop>` (lawn signposts).
Roadmap Phase 3: `hub-orders`, `orders-panel`, `order-claim-<slot>`, `pet-merge-<petId>`, `pet-merge-confirm`, `pet-merge-cancel`, `shop-token-egg-<kind>`, `rebirth-twist-<0|1>`, `rebirth-wake`, `lode-race`, `finale`, `finale-action`, `finale-skip`, `finale-left`, `finale-right`, `finale-card`, `finale-continue`.
Every rewarded button: `data-ad="<placement>"`; its coin/decline twin: `data-ad-alt="<placement>"`.
