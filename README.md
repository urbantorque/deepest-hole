# Deepest Hole

A browser dig simulator for CrazyGames. Eight crews dig side by side into the same field, seen in cutaway like
an ant farm. Hold to dig, fill your backpack, ride the lift up, sell, upgrade, go deeper. A tiny deadpan
bureaucrat called the Hole Inspector grades your hole from a clipboard, and something enormous is snoring at
1,000 metres. His name is Gerald. Wake him (feed him, tickle him, survive the roar) and you start a new field
with a twist of your choosing. The Inspector also hands out daily Work Orders.

Built with Vite + TypeScript (strict) + three.js. No other runtime dependencies, no audio files (every sound is
synthesised with WebAudio), no textures.

## Play it

**<https://urbantorque.github.io/deepest-hole/>**: rebuilt from `main` on every push by
`.github/workflows/pages.yml`. Off CrazyGames the game runs on its mock platform, so rewarded-ad buttons are
hidden; add `?mockAds=ok` to the link to try the rewarded flows. Progress saves in the browser's localStorage.

## Run it

```powershell
npm install
```

```powershell
npm run build
```

```powershell
npx vite preview --port 4173
```

Then open <http://localhost:4173>. For development with hot reload, `npx vite` instead.

On `localhost`/`127.0.0.1` the CrazyGames SDK runs in **local** mode (ads show a placeholder overlay). If the SDK
script cannot load, the game falls back to a mock platform and is fully playable with no SDK at all.

Useful URL flags:

| Flag | Effect |
|---|---|
| `?capture=1` | Hides the HUD and frames the hero shot for cover art (shafts, glowing ore, a pet, Gerald's sleeping face) |
| `?mockAds=ok` | (mock platform only) simulate ads that finish, to try the rewarded flows |
| `?mockAds=error` | (mock platform only) every ad call errors (`unfilled`) |
| `?mockAds=basic` | (mock platform only) a real Basic Launch: rewarded buttons show, the first tap errors `adsDisabled`, then they hide for the session |
| `?mockDevice=desktop`, `tablet` or `mobile` | (mock platform only) the device type the SDK would report (decides touch controls) |
| `?mockAdblock=1` | (mock platform only) `hasAdblock()` answers yes: rewarded buttons hide and the notice names the ad blocker |
| `?useLocalSdk=true` | CrazyGames' own flag: force the SDK's local mode on any domain |

Debug hooks (only when the SDK environment is not `crazygames`): `window.__dh.setDepth(m)`, `__dh.grant(coins)`,
`__dh.triggerEvent('goldRush' | 'crystalRain' | 'wormMigration')`, `__dh.spawnFind(id)`, `__dh.fillBackpack()`,
`__dh.forceAdErrors(true)`, the perf probe `__dh.perfStart()` / `__dh.perfStop()` / `__dh.perfWorst(k)`, and
`await __dh.audioMix()`: it measures every sound through the mix chain and lists the ones outside their target level.

## Test it

| Command | What it does |
|---|---|
| `npm run typecheck` | `tsc --noEmit`, strict |
| `npm test` | Vitest unit tests (`vitest run`) |
| `npm run sim` | Pacing sim on the real world generator: a greedy player against every SPEC §4 target, plus hold-Space, sidestep (one column right, two right, one left after the first sell) and early-step players (one column right or left at 2 m, before the first sell) against the loop targets, and every checked profile against the Roadmap Phase 3 cadence (something new past 375 m at least every 11 min); prints every milestone table (three more profiles are printed for information). `node tools/run-ts.mjs tools/sim.ts --seeds 1,2,3` sweeps seeds |
| `npm run build` | Production build to `dist/` |
| `npm run size` | Fails if `dist/` is over 3 MB or 30 files |
| `npm run e2e` | Playwright (headless Chromium) against `vite preview` on port 4791, which Playwright starts and stops itself: `e2e/game.spec.ts` (FTUE, hold-Space loop, offline, layers, sizes, touch, capture, perf probe) and `e2e/ads.spec.ts` (Basic Launch, ride Skip, ad blocker, blocking return card); writes `screenshots/`. About 8–9 minutes |
| `npm run compliance` | Fails if a P0 line in `COMPLIANCE.md` is marked ❌, or ⚠️ without a recorded limitation that names a real DECISIONS.md decision (printed as a warning) |
| `npm run package` | Zips `dist/` to `deepest-hole-crazygames.zip` (`index.html` at the root) |
| `npm run verify` | All of the above, in order |

### In the CrazyGames QA Tool

1. `npm run verify` (or `npm run build && npm run package`).
2. In the CrazyGames Developer Portal (<https://developer.crazygames.com>), create the game, choose **HTML5**,
   and upload `deepest-hole-crazygames.zip`.
3. Open the game's **Preview / QA tool**. It runs the build exactly as on CrazyGames with the real SDK
   (`environment === 'crazygames'`): check that it lands straight in gameplay, that the loading bar finishes,
   that a midgame ad can appear after a full trip once the session is over 3 minutes, that each rewarded
   button plays an ad and grants its reward only after it finishes, and that progress survives a reload.
   On a Basic Launch build, expect the first rewarded tap to fail once and every rewarded button to hide
   for the session (DECISIONS.md "Basic Launch first tap").
4. Test on a phone through the QA tool's mobile preview: hold-to-dig, the ◀ ▶ buttons and the lift button.

## Submission checklist

- [ ] Upload `deepest-hole-crazygames.zip` (HTML5, `index.html` at the zip root).
- [ ] **"Does your game save progress?" → Yes, using the Data Module from the CrazyGames SDK.** (Without this the
      data module is disabled and saves fall back to the browser only.)
- [ ] Orientation: **landscape**.
- [ ] Platforms: desktop and mobile (touch controls are built in).
- [ ] Controls text:
      > **Dig:** hold left mouse on a block, or hold Space / S to dig down. **Walk / dig sideways:** A D or ← →.
      > **Lift:** E or ↑. **Float (in the Void):** hold ↑. **Mobile:** hold the screen to dig, ◀ ▶ to move, the lift button to ride up.
- [ ] Short description (leads with Gerald and the Inspector):
      > Something enormous is snoring at 1,000 metres. His name is Gerald. Dig down to meet him while the Hole
      > Inspector, a tiny bureaucrat with a clipboard and a moustache, grades your hole from the surface. Fill
      > your backpack, ride the lift up, sell, upgrade, and race seven rival crews whose shafts sink right next
      > to yours. Every layer digs differently: fault lines that crumble in chains, gas pockets that go poof,
      > crystals that sing in combos, magma heat and the low-gravity Void. Hatch pets that dig with you, fill a
      > Museum with the strange things people lost underground, and when you are ready, wake Gerald.
- [ ] Tags: digging, idle, simulator, mining, casual, pets.
- [ ] Languages: the game ships in English, Spanish, Portuguese (BR), French, German, Turkish and Polish; the localized store texts (name, short description, controls, tags) are in `store/<lang>.md`.
- [ ] Online (optional): the World Board and shared fields need the server in `server/` deployed first (`server/DEPLOY.md`); without it the game plays offline exactly as before.
- [ ] Cover art: the three covers CrazyGames asks for (landscape 1920x1080, portrait 800x1200, square 800x800, title only) are in `art/covers/`; reshoot them with `node tools/covers.mjs` (it uses `?capture=1&title=1`).

## Project docs

`SPEC.md` (source of truth) · `ARCHITECTURE.md` (modules, lanes, contracts) · `DECISIONS.md` · `COMPLIANCE.md` ·
`QA_REPORT.md` · `CONTENT.md` (every line of writing in one place) · `CUT_CORNERS.md` · `NEXT.md` ·
`ROADMAP.md` (from MVP to a polished game, in phases) · `PLAYTEST.md` (the human gate at the end of each phase) ·
`THIRD_PARTY_NOTICES.md`
