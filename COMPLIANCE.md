# Compliance checklist

Every CrazyGames-facing rule from SPEC §13, §15, §16, §17 and §18, with the tier, status and the file that
implements it. Evidence: unit tests (`tests/`), the Node integration test (`tests/integration.test.ts`), the
Playwright suite (`e2e/game.spec.ts`) and `screenshots/`. `npm run compliance` fails on any ❌ on a P0 line.

## §13 First three minutes (FTUE)

- ✅ P0 · No title screen, menu or click-to-start: the page loads straight into gameplay. `src/main.ts` (boot → `gameplay.begin()` after the first frame); e2e `boots…`.
- ✅ P0 · Spawn on the grass at the top of your lane, shovel in hand, rival crews already digging, the Inspector by the lift. `src/core/state.ts` (spawn x 25, y −1), `src/rivals/rivals.ts` (`startTauS`), `src/characters/inspectorModel.ts`; `screenshots/boot.png`.
- ✅ P0 · Bouncing "Hold to dig" hint ("Hold Click or Space" on desktop). `src/ui/hints.ts`, `src/ui/logic/ftue.ts`.
- ✅ P0 · Inspector's first-dig line fires on the first break (SPEC seed line first). In a fresh hole every other line waits for the first dig (QA R1-05: booting mid-event used to delay it ~20 s). `src/characters/inspector.ts` (`openerPending`); `tests/f-inspector.test.ts` (boot mid-Gold-Rush → first line on the first break); integration test asserts `insp.firstDig.0`.
- ✅ P0 · 3rd block down holds a Common ore, 5th holds a worm, Rubber Duck within the first 8 m. `src/world/generation.ts` (FTUE column); `tests/a-world-generation.test.ts`; e2e (duck in the Journal after 20 s).
- ✅ P0 · The first rows fill the 10-slot backpack by about 40 s, and a player who only holds dig keeps filling it after that (one guaranteed ore per 2–4 rows in the spawn column, QA R1-01). `BALANCE.ftue`, `BALANCE.world.spawnVein`, `src/world/generation.ts`; e2e: FTUE after 20 s of Space only, and the 3-minute hold-Space test (≥ 3 sells, no purchase gap over 4 min); sim (real generator): first sell 0:50 greedy, 0:49 hold-Space.
- ✅ P0 · "Backpack full: ride up!" hint pointing at the pulsing lift button. `src/ui/hints.ts`, `src/ui/hud.ts`; `screenshots/size-800x450-underground.png`.
- ✅ P0 · At the surface: Hole Grade stamp, then the shop slides in with the Pickaxe highlighted; the first sell affords it. `src/characters/inspector.ts` (grade), `src/ui/panels/grade.ts`, `src/ui/hub.ts`; e2e buys the Pickaxe after the first sell.
- ✅ P0 · Hint at the egg pedestal / Eggs tab when coins first reach the Dirt Egg price. `src/ui/logic/ftue.ts`, `src/ui/hub.ts`.
- ✅ P1 · Miner's Camp at ~40 m is the first big discovery; its chest (and the Dino Nest egg and fossil) sit in the spawn column, so a hold-Space player collects them (QA R1-03). `src/content/rooms.ts`, `src/world/placement.ts`; `tests/a-world-*` (a straight shaft breaks every room's loot); sim checks room loot for every profile.
- ✅ P0 · Each hint shows once, then never again (saved in `state.hints`). `src/ui/logic/ftue.ts`, `src/core/save.ts`; `tests/d-*` hint tests.

## §15 UI

- ✅ P0 · Layout: depth/layer/record/coins top-left; event chip, sound toggle, lift button top-right; board left; Inspector bubble bottom-left; backpack/heat/combo bottom-centre. `src/ui/hud.ts`, `src/ui/styles.ts`; `screenshots/ftue-20s.png`.
- ✅ P0 · Surface hub with Tools, Upgrades, Eggs, Pets, Museum, Rebirth tabs, the big Sell button and the 2× Ore offer. `src/ui/hub.ts`, `src/ui/panels/*`; `screenshots/hub.png`.
- ✅ P0 · No custom fullscreen button; no external links; no cross-promotion. `src/ui/touch.ts` (header), whole `src/` (only SVG `xmlns` URLs).
- ✅ P0 · Layout works at 821×462, 1216×684, 1280×720, 1920×1080, 800×450 (mobile) and 1080×607 (tablet), DPR ≥ 1. e2e `screenshots at every SPEC §15 size` → `screenshots/size-*.png`.
- ✅ P0 · Text legible at 800×450 (no text below ~12 px). `src/ui/styles.ts` (clamp-based root size); `screenshots/size-800x450-*.png`.
- ✅ P0 · HUD text updates throttled to ≤ 10 Hz; no layout reads in the frame loop. `src/ui/ui.ts` (`Throttle(BALANCE.perf.hudHz)`), `src/ui/dom.ts` slots write only on change.
- ✅ P0 · Every string lives in `src/ui/i18n/en.ts`, looked up by key. `src/ui/i18n/en.ts`, `src/ui/i18n/index.ts`; `tests/d-i18n.test.ts` scans sources for raw keys.
- ✅ P0 · Language from the SDK's `user.systemInfo.locale`, falling back to English; English ships. `src/platform/crazy.ts` (`locale()`), `src/ui/i18n/index.ts` (`setLocale`).
- ✅ P0 · Touch: hold anywhere on the playfield to dig; ◀ ▶ bottom corners; lift top-right; ▲ float in the Void; targets ≥ 48 px; `touch-action: none` on the canvas; no pinch/double-tap zoom. `src/input/input.ts`, `src/ui/touch.ts`, `index.html`; e2e touch test at 800×450.
- ✅ P0 · `user-select: none` on the page (CrazyGames mobile guideline). `index.html`, `src/ui/styles.ts`.
- ⚠️ Guideline · deviation: Esc closes the hub and skips the hatch and the cinematic, as SPEC §2 requires. The CrazyGames quality guidelines advise against relying on Escape because the browser also uses it to leave fullscreen. Every Esc action also has an on-screen control (hub ✕ and backdrop, Skip button, tap to skip), so nothing depends on Esc (QA R1-37; DECISIONS.md). `src/ui/ui.ts`.

## §16 CrazyGames SDK v3

- ✅ P0 · All SDK access behind `Platform` (`CrazyPlatform`, `MockPlatform`); nothing else touches `window.CrazyGames`. `src/platform/*`; `grep CrazyGames src` hits only `src/platform`.
- ✅ P0 · SDK script tag in `<head>` before game code. `index.html`.
- ✅ P0 · `await SDK.init()` first; Mock when the script failed to load, `init` throws/hangs, or `environment === 'disabled'`. `src/platform/platform.ts`; `tests/e-platform.test.ts`.
- ✅ P0 · Game fully playable with no SDK at all. e2e runs with the SDK blocked (MockPlatform) end to end.
- ✅ P0 · `loadingStart()` at boot; `loadingStop()` after the first rendered frame with input live. `src/main.ts`.
- ✅ P0 · Gameplay state machine behind an idempotent wrapper: never two `gameplayStart` (or `gameplayStop`) in a row; stop on full panels, ad requests and the rebirth cinematic; start when control returns. `src/platform/gameplay.ts`, `src/platform/session.ts`; `tests/e-gameplay.test.ts` invariants; `tests/integration.test.ts` drives the real PanelStack through hub, rewarded ads (finished and errored), a midgame and the cinematic and asserts the exact start/stop sequence (QA R1-39).
- ✅ P0 · Tab hidden: save, stop simulating and rendering; `gameplayStop` is *not* called on tab hide because the current CrazyGames docs say the platform handles it (SPEC: "where the docs differ, follow the docs"; DECISIONS.md). A hide during the rebirth cinematic applies the rebirth before the save and sends no `gameplayStart` to the hidden tab (QA R1-38). `src/core/loop.ts`, `src/main.ts`, `src/platform/session.ts`.
- ✅ P0 · Stop page scrolling: `preventDefault` on Space/arrow keydown (window) and `wheel` (`{ passive: false }`); canvas context menu disabled. `src/input/input.ts`, `src/main.ts`.
- ✅ P0 · Ad flow: on request pause the simulation and block input with a spinner until `adFinished`/`adError`. No start watchdog (QA R1-10); one 120 s safety timeout for an SDK that never answers, after which late callbacks are still honoured (a late `adFinished` grants once). `src/platform/ads.ts` (`gameplay.block('ad')`, `ui.setAdBusy`, `AD_SAFETY_MS`), `src/ui/ui.ts` (`data-testid="ad-busy"`); `tests/e-ads.test.ts` (blocked 30 s, slow ad, late start/finish).
- ✅ P0 · Mute audio only on `adStarted`; unmute on finish or error. `src/platform/ads.ts`, `src/audio/audio.ts` (`setAdMuted`); `tests/e-ads.test.ts`.
- ✅ P0 · On `adError`, carry on normally. `src/platform/ads.ts`; e2e "every ad call errors".
- ✅ P0 · Rewarded: reward granted only inside `adFinished`, with a visible reward animation. `src/platform/ads.ts`, `src/ui/ui.ts` (reward burst on `reward:granted`); `tests/e-ads.test.ts`.
- ✅ P0 · Rewarded `adError`: no reward, toast "No ad available right now, try again later", coin alternative shown. `src/platform/ads.ts`, `src/ui/i18n/en.ts` (`ads.noAd`); e2e.
- ✅ P0 · Every rewarded button has a video icon and a decline/coin twin of identical size and style in every state (an unaffordable coin twin is not greyed; pressing it shows "Not enough coins yet.", QA R1-08); no chained ads; nothing requires an ad to progress. `src/ui/hub.ts`, `src/ui/panels/{ride,caveIn,returnCard}.ts` (`.dh-pair`), `src/platform/ads.ts` (one request at a time); `tests/d-ui.test.ts` (identical classNames at 0 coins).
- ✅ P0 · Rewarded error or `hasAdblock()` → hide ad buttons (10 min after an error; while an ad blocker is detected; for the whole session after `adsDisabled`), coin alternatives only, short inline notice, never a popup. `src/platform/ads.ts` (`hiddenReason`), `src/ui/logic/core.ts` (`adsNoticeKey`); `tests/e-ads.test.ts`, `tests/d-ui.test.ts`; e2e asserts no visible `[data-ad]` and a visible `[data-ad-alt]`.
- ✅ P0 · When rewarded ads are off because of an ad blocker, the notice says so ("Video rewards are off because an ad blocker is on. Coin options below."); Basic Launch says they aren't available this session (CrazyGames ads requirements, QA R1-19). `src/ui/logic/core.ts` (`adsNoticeKey`), `src/ui/i18n/en.ts` (`ads.adblockNotice`, `ads.unavailableNotice`); `tests/d-ui.test.ts` (all three reasons in hub, cave-in and return card).
- ✅ P0 · No rewarded button on an active gameplay screen (CrazyGames ads requirements, QA R1-07): the rewarded buttons sit on the hub, the ride overlay and the cave-in panel, where gameplay is stopped; the return card's ×2 is offered only while the player is still idle on the lawn, and the first `gameplayStart` is held while it is on offer (≤ 20 s). `src/platform/ads.ts` (`rewardedVisible('offlineDouble')`), `src/platform/session.ts`; `tests/e-ads.test.ts`, `tests/e-gameplay.test.ts`, integration (no `gameplayStart` while ×2 is offered).
- ✅ P0 · The Inspector never mentions ads. `src/ui/i18n/en.ts`; `tests/f-writing-content.test.ts` bans ad words in Inspector lines.
- ✅ P0 · Only four rewarded placements: 2× Ore (surface hub, 10 min cooldown, coin alternative ≈ 5 min of earnings), Skip ride (ride > 6 s, 3 min cooldown), Keep backpack after cave-in (5 min cooldown), ×2 offline earnings (return card). `src/platform/ads.ts` (`rewardedVisible`), `BALANCE.ads`.
- ✅ P0 · Midgame: on surface arrival after the Hole Grade stamp, session > 3 min, ≥ 1 full trip, no revive offered and no rewarded watched that trip; never on button presses, while digging or in the cinematic; no extra timer beyond the SDK's. `src/platform/ads.ts` (`grade:done` → `surface:ready`); `tests/e-ads.test.ts`, integration test (no midgame in the first 3 min).
- ✅ P0 · Basic Launch (ads disabled): plays perfectly when every ad call errors, with no dead buttons: `adsDisabled` hides every rewarded button for the rest of the session (the SDK gives no way to know in advance, so on CrazyGames the first tap can fail once); the mock without the SDK shows none from boot (QA R1-06). `src/platform/ads.ts`, `src/platform/mock.ts` (`adsUnavailable`); `tests/e-ads.test.ts` (still hidden 0–600 min later); e2e + integration "Basic Launch".
- ✅ P0 · `getUser()` user → username and avatar on the board; no other login. `src/main.ts`, `src/rivals/rivals.ts` (`setPlayerIdentity`).
- ✅ P0 · `game.settings.muteAudio` respected and takes priority over the in-game toggle (current docs). `src/platform/crazy.ts`, `src/audio/audio.ts`; `tests/d-audio-api.test.ts`.
- ✅ P0 · `happytime()` only for first Mythic ore, first fossil set, first rebirth (the first-Mother-Lode trigger is P2 and not built; CUT_CORNERS.md). `src/platform/happy.ts` (`state.happy` flags).

## §17 Save system

- ✅ P0 · One JSON blob under `dh_save_v1` with a `version` field and migration functions, through `Platform.data` (Mock uses localStorage). `src/core/save.ts`; `tests/c-save.test.ts` (v0 → v1 migration).
- ✅ P0 · Contents: coins, tool, upgrades, record/current depth, dug cells as per-row 9-bit RLE masks, pets, eggs, equipped, cooldowns, rebirths, field, rival depths and seeds, finds bitset, fossils, rooms, certificates, Gerald seen, hint flags, mute, cooldown timestamps, last seen. `src/core/save.ts`.
- ✅ P0 · Save on sell, purchase, hatch, find, room discovery, rebirth, every 15 s, `visibilitychange` hidden and `pagehide`. `src/core/save.ts`, `src/main.ts`.
- ✅ P0 · Size: target < 50 KB; tests fail above 200 KB. `tests/c-save.test.ts` (heavy late-game save).
- ✅ P0 · Load once after `init`; corrupt or unreadable save → copied to a backup key, fresh start, never crash. `src/core/save.ts`; `tests/c-save.test.ts`.
- ✅ P0 · Offline time = clamp(now − lastSeen, 0, cap). `src/game.ts` (`computeOffline`), `src/economy/offline.ts`; integration test (2 h cap, clock rollback → 0); e2e return card.
- ✅ P0 · Reload restores state. e2e "reload restores"; integration test.

## §18 Performance budget

- ✅ P0 · Fixed 60 Hz simulation step with accumulator and render interpolation; identical behaviour at 60/144/165 Hz. `src/core/loop.ts`; `tests/b-*` fixed-step determinism.
- ✅ P0 · ≤ 150 draw calls and ≤ 150k visible triangles. e2e layer pass: max 16 draw calls, 52k triangles (`layer-3-stone`).
- ✅ P0 · ≤ 4 ms JS update per frame; zero allocations in the hot loop (pooled vectors, particles, popups, ripples, payloads). e2e perf probe (4× CPU throttle): JS update avg 1.8 ms; pooled payloads throughout (`src/world/world.ts`, `src/economy/economy.ts`, `src/render/particles.ts`, `src/ui/popups.ts`).
- ✅ P0 · Terrain: chunk meshes of 16 rows × field width, face-culled merged BufferGeometry, vertex colours, baked AO; ≤ 1 chunk rebuild per frame; only chunks within ±2 screen heights exist. `src/render/chunks.ts`, `src/render/mesher.ts`; `tests/a-render-*.test.ts`.
- ✅ P0 · Gerald and Wendy exist only near the screen; Gerald ≤ 5k triangles; surface props only near the surface. `src/characters/gerald.ts` (4,468 tris, test), `src/characters/wendy.ts`, `src/render/surface.ts`.
- ✅ P0 · One terrain material (Lambert with lamp darkness, heat shimmer, Void phasing), one directional + one ambient light, no shadows, no post-processing, no textures. `src/render/materials.ts`, `src/render/renderer.ts`.
- ✅ P0 · Pixel ratio = min(DPR, 1.5), dropping to 1.0 after 2 s over 20 ms; antialias off when DPR > 1. `src/render/renderer.ts`.
- ✅ P0 · Stop rendering while the tab is hidden. `src/core/loop.ts`, `src/render/renderer.ts`.
- ✅ P0 · three via ES module imports (tree-shaken); `dist` ≤ 3 MB and ≤ 30 files. `npm run size`.
- ✅ P0 · `base: './'` so the build works from any iframe path. `vite.config.ts`.
