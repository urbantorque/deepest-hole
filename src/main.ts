/**
 * Boot + integration (lead-owned, SPEC §0.2 Phase 2). Wires every lane through Ctx.
 * Boot order (ARCHITECTURE.md §3):
 *  1. platform init (SDK or mock) -> loadingStart
 *  2. locale, load save (or fresh state)
 *  3. create all systems (factories subscribe to the bus only), then init() the ones that have it
 *  4. offline earnings / rival catch-up -> 'offline:earnings'
 *  5. start the fixed loop; after the first rendered frame: loadingStop, then gameplay.begin() via the
 *     session shell (held while the return card's rewarded x2 is on offer; platform/session.ts)
 */
import { BALANCE } from './config/balance';
import type { Ctx } from './core/context';
import { SPAWN_X, depthOfRow, rowOfDepth } from './core/field';
import { RARITY, SPECIAL, type EventKind } from './core/ids';
import { FixedLoop } from './core/loop';
import { GameClock } from './core/time';
import { createGame } from './game';
import { createPlatform } from './platform/platform';
import { createSessionShell } from './platform/session';
import { setLocale, t } from './ui/i18n';

/** Per-frame JS timings for the e2e perf probe (ring buffer, no allocation per frame). */
class PerfProbe {
  readonly update = new Float32Array(4096);
  readonly render = new Float32Array(4096);
  n = 0;
  on = false;
  push(u: number, r: number): void {
    if (!this.on) return;
    const i = this.n++ & 4095;
    this.update[i] = u;
    this.render[i] = r;
  }
  report(): { frames: number; avgUpdate: number; p95Update: number; avgRender: number; p95Render: number; avgTotal: number; p95Total: number } {
    const n = Math.min(this.n, 4096);
    const u = Array.from(this.update.subarray(0, n));
    const r = Array.from(this.render.subarray(0, n));
    const t = u.map((v, i) => v + r[i]);
    const avg = (a: number[]) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
    const p95 = (a: number[]) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length * 0.95)] : 0);
    return { frames: n, avgUpdate: avg(u), p95Update: p95(u), avgRender: avg(r), p95Render: p95(r), avgTotal: avg(t), p95Total: p95(t) };
  }
}

async function boot(): Promise<void> {
  const platform = await createPlatform();
  platform.loadingStart();
  setLocale(platform.locale());

  const clock = new GameClock();
  const params = new URLSearchParams(location.search);
  const game = createGame({
    platform,
    clock,
    capture: params.get('capture') === '1',
    debug: platform.environment !== 'crazygames',
  });
  const ctx = game.ctx;
  const bus = ctx.bus;

  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const uiRoot = document.getElementById('ui') as HTMLElement;
  // Player-visible strings come from the string table (QA R1-21), not index.html.
  document.title = t('ui.title');
  canvas.setAttribute('aria-label', t('ui.playfield'));
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  ctx.render.init(canvas);
  ctx.input.init(canvas);
  ctx.characters.init();
  ctx.museum.init();
  ctx.audio.init();
  ctx.ui.init(uiRoot);
  if (ctx.flags.capture) {
    stageCapture(ctx);
    ctx.render.setCaptureMode(true);
    ctx.ui.setCaptureMode(true);
  }

  // Player identity on the board (SPEC §8, §16: username + avatar when signed in, else "You").
  platform
    .getUser()
    .then((u) => ctx.rivals.setPlayerIdentity(u))
    .catch(() => ctx.rivals.setPlayerIdentity(null));

  // Offline earnings + rivals catching up; emitted after the UI has built its DOM.
  const offline = game.computeOffline();
  if (offline) setTimeout(() => bus.emit('offline:earnings', offline), 0);
  // First gameplayStart + tab-hide handling (QA R1-07, R1-38).
  const shell = createSessionShell(ctx, game.ads, { offlineExpected: !!offline && offline.coins > 0 });

  const probe = new PerfProbe();
  let sampleCb: ((v: number) => void) | null = null;

  const loop = new FixedLoop({
    step(dt) {
      game.step(dt);
    },
    render(alpha, frameMs) {
      const paused = !ctx.gameplay.active;
      if (paused !== ctx.flags.paused) {
        ctx.flags.paused = paused;
        loop.simPaused = paused;
        ctx.input.setEnabled(!paused);
        bus.emit('game:paused', { paused, reason: paused ? 'blocked' : 'resumed' });
      }
      const dt = Math.min(0.1, frameMs / 1000);
      ctx.player.interpolate(alpha);
      ctx.characters.update(dt, alpha);
      ctx.rivals.frame(dt);
      ctx.render.render(alpha, frameMs);
      if (sampleCb) {
        const cb = sampleCb;
        sampleCb = null;
        cb(canvasVariance(canvas));
      }
      ctx.ui.update(dt);
      ctx.audio.update(dt);
      shell.frame(dt);
      probe.push(loop.stats.lastUpdateMs, loop.stats.lastRenderMs);
    },
  });
  loop.start();

  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      platform.loadingStop();
      shell.firstFrame();
    }),
  );

  // Docs: don't call gameplayStop on tab hide (the platform handles it). We save, and the loop stops
  // stepping/rendering while hidden (DECISIONS.md). A running rebirth cinematic is finished first
  // (never save the half-staged cinematic) under a 'hidden' block, so finishing it cannot send
  // gameplayStart to a hidden page; the block lifts when the page is visible again (QA R1-38).
  addEventListener('pagehide', () => {
    shell.pageHidden();
    ctx.save.save('pagehide', true);
  });
  addEventListener('pageshow', () => {
    if (!document.hidden) shell.pageVisible();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      shell.pageHidden();
      ctx.save.save('hidden', true);
    } else {
      shell.pageVisible();
    }
  });

  if (ctx.flags.debug) installDebugHooks(ctx, loop, probe, (cb) => (sampleCb = cb));
}

/**
 * Hero-shot ore beside the shaft (QA R1-20): [columns from SPAWN_X, rows from the miner's row,
 * rarity], rarity -1 = a crystal cluster. The pet pocket (SPAWN_X + 1) and the shaft stay clear.
 */
const CAPTURE_GLINTS: readonly (readonly [number, number, number])[] = [
  [-1, -2, RARITY.Legendary],
  [2, -1, RARITY.Epic],
  [2, 1, RARITY.Mythic],
  [-3, -2, RARITY.Rare],
  [-2, 0, -1],
];

/**
 * Rival depths for the hero shot, by rival index (lanes 0, 1, 2, 4, 5, 6, 7). The neighbours
 * (lanes 2 and 4) dig just above the cavern roof beside the miner, as do lanes 0 and 6 (seen on
 * wide screens). Lanes 1, 5 and 7 are inside the cavern: their crews stand on its floor (below the
 * frame) and their lifts park at the roof, so no cable crosses Gerald's face (QA R1-20).
 */
const CAPTURE_RIVAL_DEPTHS: readonly number[] = [998, 1004, 997, 999, 1011, 996, 1007];

/**
 * ?capture=1 hero shot (SPEC §21): the cutaway with several shafts, glowing ore, a pet, and Gerald's
 * sleeping face filling the bottom of the frame. Uses a throwaway state (no save) and a paused sim.
 * The miner stands two rows above the cavern roof, so the camera fit (CameraRig.frameCapture)
 * frames him, his pet and Gerald's face tightly.
 */
function stageCapture(ctx: Ctx): void {
  const s = ctx.state;
  const bottom = BALANCE.gerald.cavernTopRow - 2;
  for (let y = bottom - 26; y <= bottom; y++) ctx.world.breakCell(SPAWN_X, y, 'debug');
  // A 4-row pocket beside the shaft for the pet.
  for (let y = bottom - 3; y <= bottom; y++) ctx.world.breakCell(SPAWN_X + 1, y, 'debug');
  ctx.player.teleport(SPAWN_X, bottom);
  s.recordDepth = s.fieldMaxDepth = depthOfRow(bottom);
  // A Legendary Mole Pup trots beside the miner.
  s.pets.push({ id: 9001, species: 0, rarity: 4, stars: 0 });
  s.equipped[0] = 9001;
  // Glowing ore (SPEC §21): the generator puts little Rare+ ore in these few rows, so the capture
  // dresses a handful of solid cells beside the shaft through the world's cell lookup, which the
  // renderer samples. Capture only: the state is throwaway, nothing is saved and the sim is paused.
  const world = ctx.world;
  const baseGetCell = world.getCell.bind(world);
  world.getCell = (x, y, out) => {
    baseGetCell(x, y, out);
    if (y < bottom - 3 || y > bottom + 1 || !out.solid || !out.diggable || out.special !== SPECIAL.None || out.roomId >= 0) return out;
    for (let i = 0; i < CAPTURE_GLINTS.length; i++) {
      const g = CAPTURE_GLINTS[i];
      if (x !== SPAWN_X + g[0] || y !== bottom + g[1]) continue;
      if (g[2] < 0) {
        out.special = SPECIAL.Crystal;
        out.crystalColor = 1;
        out.ore = RARITY.Epic;
      } else out.ore = g[2];
      break;
    }
    return out;
  };
  // Rival shafts on both sides (rows() initialises the crews first).
  ctx.rivals.rows();
  for (let i = 0; i < CAPTURE_RIVAL_DEPTHS.length; i++) s.rivals.depths[i] = CAPTURE_RIVAL_DEPTHS[i];
  ctx.gameplay.block('capture');
}

/** Luminance variance of the WebGL canvas, sampled right after a render (drawing buffer still valid). */
function canvasVariance(src: HTMLCanvasElement): number {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 36;
  const g = c.getContext('2d');
  if (!g) return 0;
  g.drawImage(src, 0, 0, c.width, c.height);
  const d = g.getImageData(0, 0, c.width, c.height).data;
  let sum = 0;
  let sum2 = 0;
  const n = d.length / 4;
  for (let i = 0; i < d.length; i += 4) {
    const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    sum += l;
    sum2 += l * l;
  }
  const mean = sum / n;
  return sum2 / n - mean * mean;
}

/** SPEC §19 debug hooks (only when environment !== 'crazygames'). */
function installDebugHooks(ctx: Ctx, loop: FixedLoop, probe: PerfProbe, requestSample: (cb: (v: number) => void) => void): void {
  const dh = {
    ctx,
    loop,
    /** Teleport to a depth in metres (digs a pocket with cause 'debug'). */
    setDepth(m: number) {
      const row = rowOfDepth(Math.max(1, m));
      ctx.player.teleport(SPAWN_X, row);
      return depthOfRow(row);
    },
    grant(coins: number) {
      ctx.economy.addCoins(coins, 'grant');
    },
    triggerEvent(name: string) {
      ctx.events.trigger(name as EventKind);
    },
    spawnFind(id: number) {
      ctx.museum.grantFind(id);
    },
    fillBackpack() {
      ctx.economy.debugFillBackpack();
    },
    forceAdErrors(on = true) {
      ctx.ads.forceErrors(on);
    },
    /** Run simulation steps synchronously (fast-forward). */
    advance(seconds: number) {
      loop.advance(seconds);
    },
    perfStart() {
      probe.n = 0;
      probe.on = true;
    },
    perfStop() {
      probe.on = false;
      return probe.report();
    },
    /** Resolves with the canvas luminance variance sampled right after the next render. */
    canvasVariance(): Promise<number> {
      return new Promise((resolve) => requestSample(resolve));
    },
    renderStats() {
      return ctx.render.stats();
    },
  };
  (window as unknown as { __dh: typeof dh }).__dh = dh;
}

boot().catch((err) => {
  console.error('[boot] failed', err);
});
