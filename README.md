# Deepest Hole

A browser dig simulator for CrazyGames. Eight crews dig side by side into the same field, seen in cutaway like
an ant farm. Hold to dig, fill your backpack, ride the lift up, sell, upgrade, go deeper. A tiny deadpan
bureaucrat called the Hole Inspector grades your hole from a clipboard, and something enormous is snoring at
1,000 metres. His name is Gerald.

Built with Vite + TypeScript (strict) + three.js. No other runtime dependencies, no audio files (every sound is
synthesised with WebAudio), no textures.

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
| `?mockAdblock=1` | (mock platform only) `hasAdblock()` answers yes: rewarded buttons hide and the notice names the ad blocker |
| `?useLocalSdk=true` | CrazyGames' own flag: force the SDK's local mode on any domain |

Debug hooks (only when the SDK environment is not `crazygames`): `window.__dh.setDepth(m)`, `__dh.grant(coins)`,
`__dh.triggerEvent('goldRush' | 'crystalRain' | 'wormMigration')`, `__dh.spawnFind(id)`, `__dh.fillBackpack()`,
`__dh.forceAdErrors(true)`.

## Test it

| Command | What it does |
|---|---|
| `npm run typecheck` | `tsc --noEmit`, strict |
| `npm test` | Vitest unit tests (`vitest run`) |
| `npm run sim` | Pacing sim on the real world generator: a greedy player against every SPEC §4 target, and a hold-Space player against the loop targets; prints both milestone tables |
| `npm run build` | Production build to `dist/` |
| `npm run size` | Fails if `dist/` is over 3 MB or 30 files |
| `npm run e2e` | Playwright (headless Chromium) against `vite preview` on port 4791, which Playwright starts and stops itself; writes `screenshots/` |
| `npm run compliance` | Fails if a P0 line in `COMPLIANCE.md` is marked ❌ or ⚠️ (partial) |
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
- [ ] Cover art from `?capture=1` (see `screenshots/capture-hero.png`).

## Project docs

`SPEC.md` (source of truth) · `ARCHITECTURE.md` (modules, lanes, contracts) · `DECISIONS.md` · `COMPLIANCE.md` ·
`QA_REPORT.md` · `CONTENT.md` (every line of writing in one place) · `CUT_CORNERS.md` · `NEXT.md`
