/**
 * Boot + integration (lead-owned, SPEC §0.2 Phase 2). Wires every lane through Ctx.
 * Boot order (ARCHITECTURE.md §3):
 *  1. platform init (SDK or mock) -> loadingStart
 *  2. locale, load save (or fresh state)
 *  3. create all systems (factories subscribe to the bus only), then init() the ones that have it
 *  4. offline earnings / rival catch-up -> 'offline:earnings'
 *  5. start the fixed loop; after the first rendered frame: loadingStop + gameplay.begin()
 */
import { BALANCE } from './config/balance';
import type { Ctx } from './core/context';
import { EventBus } from './core/events';
import { SPAWN_X, depthOfRow, rowOfDepth } from './core/field';
import type { EventKind } from './core/ids';
import { FixedLoop } from './core/loop';
import { Rng } from './core/rng';
import { createInitialState } from './core/state';
import { GameClock } from './core/time';
import { createSave } from './core/save';
import { createPlatform } from './platform/platform';
import { createAds } from './platform/ads';
import { createGameplay } from './platform/gameplay';
import { createWorld } from './world/world';
import { createRender } from './render/renderer';
import { createPlayer } from './player/controller';
import { createHazard } from './player/hazard';
import { createInput } from './input/input';
import { createMechanics } from './mechanics/mechanics';
import { createEconomy } from './economy/economy';
import { createPets } from './pets/pets';
import { createRivals } from './rivals/rivals';
import { createEvents } from './events/events';
import { createInspector } from './characters/inspector';
import { createCharacters } from './characters/characters';
import { createMuseum } from './museum/museum';
import { createUi } from './ui/ui';
import { createAudio } from './audio/audio';
import { setLocale } from './ui/i18n';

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
  const bus = new EventBus();
  const params = new URLSearchParams(location.search);
  const ctx = {
    state: createInitialState(clock.now()),
    bus,
    clock,
    balance: BALANCE,
    rng: new Rng((clock.now() & 0x7fffffff) ^ 0x51ed),
    flags: { debug: platform.environment !== 'crazygames', capture: params.get('capture') === '1', paused: false },
    platform,
  } as unknown as Ctx;

  // ?capture=1 (cover art) never reads or writes the player's save.
  ctx.save = ctx.flags.capture ? { load: () => null, save() {}, lastBytes: 0, update() {} } : createSave(ctx);
  const loaded = ctx.save.load();
  const lastSeen = loaded ? loaded.lastSeen : clock.now();
  if (loaded) ctx.state = loaded;

  ctx.gameplay = createGameplay(ctx);
  ctx.ads = createAds(ctx);
  ctx.world = createWorld(ctx);
  ctx.render = createRender(ctx);
  ctx.input = createInput(ctx);
  ctx.economy = createEconomy(ctx);
  ctx.pets = createPets(ctx);
  ctx.mechanics = createMechanics(ctx);
  ctx.hazard = createHazard(ctx);
  ctx.player = createPlayer(ctx);
  ctx.rivals = createRivals(ctx);
  ctx.events = createEvents(ctx);
  ctx.inspector = createInspector(ctx);
  ctx.characters = createCharacters(ctx);
  ctx.museum = createMuseum(ctx);
  ctx.audio = createAudio(ctx);
  ctx.ui = createUi(ctx);

  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const uiRoot = document.getElementById('ui') as HTMLElement;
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

  // Offline earnings + rivals catching up (SPEC §7, §17: offline = clamp(now - lastSeen, 0, cap)).
  if (loaded) {
    const rawAwayS = (clock.now() - lastSeen) / 1000;
    const awayS = Math.max(0, rawAwayS);
    const cappedS = Math.min(awayS, ctx.economy.offlineCapS());
    const passedBy = awayS > 0 ? ctx.rivals.advanceOffline(awayS) : [];
    if (awayS >= BALANCE.offline.minAwayS) {
      const coins = Math.floor(ctx.economy.offlineEarnings(cappedS));
      if (coins > 0 || passedBy.length > 0) {
        // Emit after the UI has built its DOM.
        setTimeout(() => bus.emit('offline:earnings', { coins, awayS, cappedS, passedBy }), 0);
      }
    }
  }

  const probe = new PerfProbe();
  let sampleCb: ((v: number) => void) | null = null;

  const loop = new FixedLoop({
    step(dt) {
      if (ctx.flags.paused) return;
      clock.advance(dt);
      ctx.state.playTimeS += dt;
      if (ctx.state.sessionCount <= 1) ctx.state.firstSessionPlayS += dt;
      ctx.input.update();
      ctx.events.update(dt);
      ctx.player.update(dt);
      ctx.mechanics.update(dt);
      ctx.pets.update(dt);
      ctx.economy.update(dt);
      ctx.hazard.update(dt);
      ctx.rivals.update(dt);
      ctx.inspector.update(dt);
      ctx.museum.update(dt);
      ctx.save.update(dt);
    },
    render(alpha, frameMs) {
      const paused = !ctx.gameplay.active;
      if (paused !== ctx.flags.paused) {
        ctx.flags.paused = paused;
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
      probe.push(loop.stats.lastUpdateMs, loop.stats.lastRenderMs);
    },
  });
  loop.start();

  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      platform.loadingStop();
      ctx.gameplay.begin();
    }),
  );

  addEventListener('pagehide', () => ctx.save.save('pagehide', true));
  document.addEventListener('visibilitychange', () => {
    // Docs: don't call gameplayStop on tab hide (the platform handles it). We save, and the loop
    // stops stepping/rendering while hidden (DECISIONS.md).
    if (document.hidden) ctx.save.save('hidden', true);
  });

  if (ctx.flags.debug) installDebugHooks(ctx, loop, probe, (cb) => (sampleCb = cb));
}

/**
 * ?capture=1 hero shot (SPEC §21): the cutaway with several shafts, glowing ore, a pet, and Gerald's
 * sleeping face filling the bottom of the frame. Uses a throwaway state (no save) and a paused sim.
 */
function stageCapture(ctx: Ctx): void {
  const s = ctx.state;
  const bottom = BALANCE.gerald.cavernTopRow - 5;
  for (let y = bottom - 26; y <= bottom; y++) ctx.world.breakCell(SPAWN_X, y, 'debug');
  for (let y = bottom - 3; y <= bottom; y++) ctx.world.breakCell(SPAWN_X + 1, y, 'debug');
  ctx.player.teleport(SPAWN_X, bottom);
  s.recordDepth = s.fieldMaxDepth = depthOfRow(bottom);
  // A Legendary Mole Pup trots beside the miner.
  s.pets.push({ id: 9001, species: 0, rarity: 4, stars: 0 });
  s.equipped[0] = 9001;
  // Rival shafts reach into Gerald's cavern on both sides (rows() initialises the crews first).
  ctx.rivals.rows();
  const d = [1004, 992, 1009, 1006, 997, 1012, 988];
  for (let i = 0; i < d.length; i++) s.rivals.depths[i] = d[i];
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
