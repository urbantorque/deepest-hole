/**
 * Boot + integration (lead-owned, SPEC §0.2 Phase 2). Wires every lane through Ctx.
 * Boot order (ARCHITECTURE.md §3):
 *  1. platform init (SDK or mock) -> loadingStart
 *  2. locale, load save (or fresh state)
 *  3. create all systems (factories subscribe to the bus only), then init() the ones that have it
 *  4. offline earnings / rival catch-up -> 'offline:earnings'
 *  5. start the fixed loop; after the first rendered frame: loadingStop, then gameplay.begin() via the
 *     session shell (after the return card's event, so the blocking card holds the first
 *     gameplayStart until it closes; platform/session.ts)
 */
import { BALANCE } from './config/balance';
import type { Ctx } from './core/context';
import { SPAWN_X, depthOfRow, rowOfDepth } from './core/field';
import { RARITY, SPECIAL, type EventKind } from './core/ids';
import { FixedLoop, UI_PART_NAMES, uiParts } from './core/loop';
import { GameClock } from './core/time';
import { createGame } from './game';
import { applyPageStyle } from './platform/pageStyle';
import { createPlatform } from './platform/platform';
import { createSessionShell } from './platform/session';
import { IDLE_SOURCE_NAMES, idleMeter } from './render/idle';
import { showcaseDebug } from './render/showcaseDebug'; // [P4-H debug] __dh.hatch, __dh.portraits
import { FONT_FAMILY } from './ui/font';
import { loadLocale, t } from './ui/i18n';

const PROBE_FRAMES = 4096;
/** Distinct bus events remembered per probed frame (worst-frame list, QA R2-16). */
const PROBE_EVENTS = 8;

/** One frame's timings (ms), filled by the render hook and copied by PerfProbe.push. */
interface ProbeFrame {
  /** Fixed simulation steps (the original "JS update"). */
  update: number;
  /** The whole render hook (the original "render call"): game JS in the hook + three.js. */
  render: number;
  /** The three.js WebGLRenderer.render call. */
  draw: number;
  /** Game JS in the render hook (render minus the three.js call and debug canvas sampling). */
  hookJs: number;
  /** Parts of hookJs: player interpolation + characters, rival shafts, scene update JS in
   * render() (chunk jobs, contents, particles, camera), ui.update, audio.update + session shell. */
  chars: number;
  rivals: number;
  renderJs: number;
  ui: number;
  audio: number;
  /** QA R3-02, parts of renderJs: chunk window + this frame's chunk job, instanced contents refresh, particles. */
  chunks: number;
  contents: number;
  particles: number;
  /** QA R3-02: idle-callback work (ms) done since the previous frame (outside every frame field above). */
  idle: number;
}

/**
 * Per-frame JS timings for the e2e perf probe (ring buffers, no allocation per frame). QA R2-16:
 * the render hook is split into game JS (hookJs and its parts) and the three.js call (draw), and
 * the bus events of each frame are kept so the worst frames can be named. QA R3-02: ui.update is
 * split into its parts (core/loop.ts UI_PART_NAMES), renderJs into chunks / contents / particles,
 * and idle-callback work (chunk prefetch, IdleJobs, museum, sound bakes) is counted per source.
 */
class PerfProbe {
  readonly update = new Float32Array(PROBE_FRAMES);
  readonly render = new Float32Array(PROBE_FRAMES);
  readonly draw = new Float32Array(PROBE_FRAMES);
  readonly hookJs = new Float32Array(PROBE_FRAMES);
  readonly chars = new Float32Array(PROBE_FRAMES);
  readonly rivals = new Float32Array(PROBE_FRAMES);
  readonly renderJs = new Float32Array(PROBE_FRAMES);
  readonly ui = new Float32Array(PROBE_FRAMES);
  readonly audio = new Float32Array(PROBE_FRAMES);
  readonly chunks = new Float32Array(PROBE_FRAMES);
  readonly contents = new Float32Array(PROBE_FRAMES);
  readonly particles = new Float32Array(PROBE_FRAMES);
  readonly idle = new Float32Array(PROBE_FRAMES);
  /** ui.update parts, one ring per UI_PART_NAMES entry. */
  readonly uiPart: Float32Array[] = UI_PART_NAMES.map(() => new Float32Array(PROBE_FRAMES));
  /** Seconds since perfStart() at the end of each frame. */
  readonly at = new Float32Array(PROBE_FRAMES);
  readonly ev: string[] = new Array<string>(PROBE_FRAMES * PROBE_EVENTS).fill('');
  readonly evN = new Uint8Array(PROBE_FRAMES);
  readonly frame: ProbeFrame = {
    update: 0, render: 0, draw: 0, hookJs: 0, chars: 0, rivals: 0, renderJs: 0, ui: 0, audio: 0, chunks: 0, contents: 0, particles: 0, idle: 0,
  };
  n = 0;
  on = false;
  t0 = 0;
  start(): void {
    this.n = 0;
    this.evN.fill(0);
    this.t0 = performance.now();
    this.on = true;
    uiParts.clear();
    uiParts.on = true;
    idleMeter.reset();
  }
  stop(): void {
    this.on = false;
    uiParts.on = false;
    uiParts.clear();
  }
  /** A bus event in the current frame (debug tap; distinct names, first PROBE_EVENTS kept). */
  event(name: string): void {
    if (!this.on) return;
    const i = this.n & (PROBE_FRAMES - 1);
    const k = this.evN[i];
    const o = i * PROBE_EVENTS;
    for (let j = 0; j < k; j++) if (this.ev[o + j] === name) return;
    if (k >= PROBE_EVENTS) return;
    this.ev[o + k] = name;
    this.evN[i] = k + 1;
  }
  push(f: ProbeFrame): void {
    if (!this.on) return;
    const i = this.n++ & (PROBE_FRAMES - 1);
    this.update[i] = f.update;
    this.render[i] = f.render;
    this.draw[i] = f.draw;
    this.hookJs[i] = f.hookJs;
    this.chars[i] = f.chars;
    this.rivals[i] = f.rivals;
    this.renderJs[i] = f.renderJs;
    this.ui[i] = f.ui;
    this.audio[i] = f.audio;
    this.chunks[i] = f.chunks;
    this.contents[i] = f.contents;
    this.particles[i] = f.particles;
    this.idle[i] = f.idle;
    const ms = uiParts.ms;
    for (let k = 0; k < this.uiPart.length; k++) this.uiPart[k][i] = ms[k];
    uiParts.clear();
    this.at[i] = (performance.now() - this.t0) / 1000;
    this.evN[this.n & (PROBE_FRAMES - 1)] = 0;
  }
  /**
   * Existing fields keep their meaning (avgUpdate/p95Update = simulation steps, avgRender/p95Render
   * = the whole render hook, total = both). QA R2-16 adds max*, the three.js call (Draw), game JS in
   * the render hook (HookJs), all game JS of a frame (GameJs = update + hookJs), the hook's parts,
   * and counts of frames over 16.7 ms total and over 4 ms of game JS. QA R3-02 adds avg/p95/max of
   * the renderJs parts (RenderChunks, RenderContents, RenderParticles), of ui.update's parts
   * (Ui<Part>, UI_PART_NAMES) and of the idle work booked per frame interval (Idle, outside GameJs),
   * and per idle source idle<Source>N / Ms / Max (Chunks, Jobs, Museum, Audio; Max = one callback).
   */
  report(): Record<string, number> {
    const n = Math.min(this.n, PROBE_FRAMES);
    const arr = (a: Float32Array) => Array.from(a.subarray(0, n));
    const u = arr(this.update);
    const r = arr(this.render);
    const hk = arr(this.hookJs);
    const t = u.map((v, i) => v + r[i]);
    const g = u.map((v, i) => v + hk[i]);
    const avg = (a: number[]) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);
    const p95 = (a: number[]) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length * 0.95)] : 0);
    const max = (a: number[]) => (a.length ? Math.max(...a) : 0);
    const out: Record<string, number> = {
      frames: n,
      avgUpdate: avg(u),
      p95Update: p95(u),
      avgRender: avg(r),
      p95Render: p95(r),
      avgTotal: avg(t),
      p95Total: p95(t),
      maxUpdate: max(u),
      maxRender: max(r),
      maxTotal: max(t),
      avgHookJs: avg(hk),
      p95HookJs: p95(hk),
      maxHookJs: max(hk),
      avgGameJs: avg(g),
      p95GameJs: p95(g),
      maxGameJs: max(g),
      over16Total: t.filter((v) => v > 16.7).length,
      over4GameJs: g.filter((v) => v > 4).length,
    };
    const parts: [string, Float32Array][] = [
      ['Draw', this.draw],
      ['Chars', this.chars],
      ['Rivals', this.rivals],
      ['RenderJs', this.renderJs],
      ['Ui', this.ui],
      ['Audio', this.audio],
      ['RenderChunks', this.chunks],
      ['RenderContents', this.contents],
      ['RenderParticles', this.particles],
      ['Idle', this.idle],
    ];
    for (let k = 0; k < UI_PART_NAMES.length; k++) parts.push(['Ui' + UI_PART_NAMES[k], this.uiPart[k]]);
    for (const [name, a] of parts) {
      const v = arr(a);
      out['avg' + name] = avg(v);
      out['p95' + name] = p95(v);
      out['max' + name] = max(v);
    }
    let idleMs = 0;
    for (let s = 0; s < IDLE_SOURCE_NAMES.length; s++) {
      const name = IDLE_SOURCE_NAMES[s];
      out['idle' + name + 'N'] = idleMeter.n[s];
      out['idle' + name + 'Ms'] = idleMeter.ms[s];
      out['idle' + name + 'Max'] = idleMeter.max[s];
      idleMs += idleMeter.ms[s];
    }
    out.idleMs = idleMs;
    return out;
  }
  /**
   * The `k` frames with the most game JS (update + hookJs), with their parts and bus events. QA
   * R3-02 adds the renderJs parts (chunks, contents, particles), the ui parts (uiFocus, uiHud,
   * uiToasts, uiBubble, uiCards, uiPanels, uiPops, uiBoard, uiHints) and the idle work booked just
   * before the frame (idle; not part of gameJs).
   */
  worst(k = 10): Record<string, number | string[]>[] {
    const n = Math.min(this.n, PROBE_FRAMES);
    const idx: number[] = [];
    for (let i = 0; i < n; i++) idx.push(i);
    const gj = (i: number) => this.update[i] + this.hookJs[i];
    idx.sort((a, b) => gj(b) - gj(a));
    const r2 = (v: number) => Math.round(v * 100) / 100;
    return idx.slice(0, k).map((i) => {
      const e: Record<string, number | string[]> = {
        t: r2(this.at[i]),
        gameJs: r2(gj(i)),
        update: r2(this.update[i]),
        hookJs: r2(this.hookJs[i]),
        draw: r2(this.draw[i]),
        chars: r2(this.chars[i]),
        rivals: r2(this.rivals[i]),
        renderJs: r2(this.renderJs[i]),
        ui: r2(this.ui[i]),
        audio: r2(this.audio[i]),
        chunks: r2(this.chunks[i]),
        contents: r2(this.contents[i]),
        particles: r2(this.particles[i]),
        idle: r2(this.idle[i]),
      };
      for (let p = 0; p < UI_PART_NAMES.length; p++) e['ui' + UI_PART_NAMES[p]] = r2(this.uiPart[p][i]);
      e.events = this.ev.slice(i * PROBE_EVENTS, i * PROBE_EVENTS + this.evN[i]);
      return e;
    });
  }
}

async function boot(): Promise<void> {
  // user-select: none with all four spellings (QA R3-04: the CSS minifier drops two from index.html).
  applyPageStyle(document);
  const platform = await createPlatform();
  platform.loadingStart();
  // Roadmap Phase 5: the player's language (its table is a separate chunk), or ?lang=xx to override.
  const langParam = new URLSearchParams(location.search).get('lang');
  await loadLocale(langParam || platform.locale());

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
  ctx.orders.init();
  ctx.audio.init();
  ctx.ui.init(uiRoot);
  if (ctx.flags.capture) {
    stageCapture(ctx);
    ctx.render.setCaptureMode(true);
    ctx.ui.setCaptureMode(true);
    // Roadmap Phase 4 cover art: ?capture=1&title=1 adds the game's title, the only text CrazyGames
    // allows on a cover. Shoot it at 1920x1080, 800x1200 and 800x800 (README, "Cover art").
    if (params.get('title') === '1') addCoverTitle(document.body);
  }

  // Player identity on the board (SPEC §8, §16: username + avatar when signed in, else "You").
  platform
    .getUser()
    .then((u) => ctx.rivals.setPlayerIdentity(u))
    .catch(() => ctx.rivals.setPlayerIdentity(null));

  // Offline earnings + rivals catching up; emitted after the UI has built its DOM.
  const offline = game.computeOffline();
  if (offline) setTimeout(() => bus.emit('offline:earnings', offline), 0);
  // First gameplayStart + tab-hide handling (QA R1-38). Any return card blocks gameplay while it is
  // open (QA R2-11), so begin() waits for its event and the first gameplayStart follows the card.
  const shell = createSessionShell(ctx, game.ads, { offlineExpected: !!offline });

  const probe = new PerfProbe();
  let sampleCb: ((v: number) => void) | null = null;

  const loop = new FixedLoop({
    step(dt) {
      game.step(dt);
    },
    render(alpha, frameMs) {
      const h0 = performance.now();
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
      const h1 = performance.now();
      ctx.rivals.frame(dt);
      const h2 = performance.now();
      ctx.render.render(alpha, frameMs);
      const h3 = performance.now();
      let sampleMs = 0;
      if (sampleCb) {
        const cb = sampleCb;
        sampleCb = null;
        cb(canvasVariance(canvas));
        sampleMs = performance.now() - h3;
      }
      const h4 = performance.now();
      ctx.ui.update(dt);
      const h5 = performance.now();
      ctx.audio.update(dt);
      shell.frame(dt);
      const h6 = performance.now();
      // Perf split (QA R2-16): the three.js call vs game JS in this hook (loop.stats + probe).
      const rt = ctx.render.frameTimings;
      const draw = rt ? rt.drawMs : 0;
      loop.frameDrawMs = draw;
      if (probe.on) {
        const f = probe.frame;
        f.update = loop.stats.lastUpdateMs;
        f.render = h6 - h0;
        f.draw = draw;
        f.hookJs = h6 - h0 - draw - sampleMs;
        f.chars = h1 - h0;
        f.rivals = h2 - h1;
        f.renderJs = rt ? rt.jsMs : h3 - h2;
        f.ui = h5 - h4;
        f.audio = h6 - h5;
        f.chunks = rt && rt.chunksMs !== undefined ? rt.chunksMs : 0;
        f.contents = rt && rt.contentsMs !== undefined ? rt.contentsMs : 0;
        f.particles = rt && rt.particlesMs !== undefined ? rt.particlesMs : 0;
        f.idle = idleMeter.take();
        probe.push(f);
      }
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
  // No save while the blocking return card is still open: it would stamp lastSeen and lose the
  // uncollected payout; the next boot shows the same card instead (session.ts leave(), QA R3-27).
  addEventListener('pagehide', () => {
    shell.leave('pagehide');
  });
  addEventListener('pageshow', () => {
    if (!document.hidden) shell.pageVisible();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      shell.leave('hidden');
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

/**
 * Roadmap Phase 4: the title for the CrazyGames covers (landscape 1920x1080, portrait 800x1200,
 * square 800x800; their rules allow the game's title and no other text). The shipped font at its
 * heaviest, in the UI's accent gold with the UI's dark outline, sized to the shorter screen side.
 */
function addCoverTitle(root: HTMLElement): void {
  const el = document.createElement('div');
  el.className = 'dh-cover-title';
  el.textContent = t('ui.title');
  const s = el.style;
  // Fixed on the body: capture mode hides the UI root.
  s.position = 'fixed';
  s.left = '0';
  s.right = '0';
  s.top = '4.5vmin';
  s.textAlign = 'center';
  s.fontFamily = `"${FONT_FAMILY}", system-ui, sans-serif`;
  s.fontWeight = '900';
  s.fontSize = 'min(15vmin, 9.5vw)';
  s.lineHeight = '1';
  s.letterSpacing = '0.01em';
  s.color = '#ffc531';
  s.webkitTextStroke = '0.06em #120b07';
  s.paintOrder = 'stroke fill';
  s.textShadow = '0 0.08em 0 #120b07, 0 0.16em 0.3em rgba(0, 0, 0, 0.45)';
  s.transform = 'rotate(-3deg)';
  s.pointerEvents = 'none';
  s.zIndex = '50';
  root.appendChild(el);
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
  // QA R2-16: name the bus events of each probed frame (perfWorst). Debug builds only; a no-op
  // check while the probe is off.
  const tap = ctx.bus as unknown as { emit: (name: string, payload: unknown) => void };
  const rawEmit = tap.emit.bind(ctx.bus);
  tap.emit = (name, payload) => {
    if (probe.on) probe.event(name);
    rawEmit(name, payload);
  };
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
      probe.start();
    },
    perfStop() {
      probe.stop();
      return probe.report();
    },
    /** The probed frames with the most game JS, their split and bus events (QA R2-16; after perfStop). */
    perfWorst(k = 10) {
      return probe.worst(k);
    },
    /** Resolves with the canvas luminance variance sampled right after the next render. */
    canvasVariance(): Promise<number> {
      return new Promise((resolve) => requestSample(resolve));
    },
    renderStats() {
      return ctx.render.stats();
    },
    /** Clear queued and shown cards, banners, toasts and the caption (e2e screenshots, QA R3-26). */
    clearNews() {
      (ctx.ui as { internals?: { clearNews?: () => void } }).internals?.clearNews?.();
    },
    /**
     * Roadmap Phase 1 (PLAYTEST.md listening pass): render every sound alone through the live mix
     * chain (nothing plays) and report peak/loudness against src/audio/dev/measure.ts MIX_TARGETS.
     * Dynamic import: the harness is its own chunk and never loads in normal play.
     */
    async audioMix() {
      const m = await import('./audio/dev/measure');
      const rows = await m.measureMix();
      const off = m.checkMix(rows);
      console.table(rows);
      console.table(off.map((r) => ({ name: r.name, problem: r.problem })));
      console.info(`[audio] ${rows.length} sounds, ${off.length} off target, ${(m.bakedBytes(rows) / 1048576).toFixed(2)} MB if every recipe were baked`);
      return { rows, off };
    },
    /**
     * Roadmap Phase 6: render a score scene offline (nothing plays) and measure it; with wav, also
     * return it as base64 16-bit WAV (tools/music.mjs saves the previews). Names: scoreScenes().
     */
    async scoreRender(name: string, wav = false, seconds?: number) {
      const m = await import('./audio/dev/scoreRender');
      return m.renderAndMeasure(name, wav, seconds);
    },
    async scoreInstruments() {
      const m = await import('./audio/dev/scoreRender');
      return m.instrumentLevels();
    },
    async scoreScenes() {
      const m = await import('./audio/dev/scoreRender');
      return m.sceneNames();
    },
    /** Roadmap Phase 6: the score's state now (place, level, voices, notes). */
    score() {
      return (ctx.audio as { stats?: () => { score: unknown } }).stats?.().score ?? null;
    },
    /**
     * Roadmap Phase 7: Dig Fever. With a value, set the meter (0..1 of full; 1 fills it, and a burning
     * Fever ends first). Returns the state: unlocked, level 0..1, full, active, seconds left, can fire,
     * points, fired (stats.fevers).
     */
    fever(v?: number) {
      const fv = ctx.fever;
      if (typeof v === 'number') fv.debugSet(v);
      return {
        unlocked: fv.unlocked(),
        level: fv.level01(),
        full: fv.full(),
        active: fv.active(),
        leftS: fv.leftS(),
        canFire: fv.canFire(),
        pts: ctx.state.fever,
        fired: ctx.state.stats.fevers,
      };
    },
    /** Roadmap Phase 7: fill the meter and fire Dig Fever now (underground). Returns whether it fired. */
    fireFever() {
      ctx.fever.debugSet(1);
      return ctx.fever.fire();
    },
    /**
     * Roadmap Phase 8: Ride Catch's state: open on this ride, the items (copies, game seconds), the
     * game second now, and the catches so far (stats).
     */
    rideCatch() {
      const rc = ctx.rideCatch;
      return {
        active: rc.active(),
        nowS: ctx.clock.gameS,
        items: rc.items.filter((it) => it.on).map((it) => ({ ...it })),
        catches: ctx.state.stats.catches,
        perfect: ctx.state.stats.catchesPerfect,
        bestGrade: ctx.state.bestGradeScore,
      };
    },

    // ---- Roadmap Phase 3 debug hooks: each lane adds below its own marker (Edit only) ----
    // [P3-O debug]
    /** Work Orders (lane O): drive the Inspector's clipboard from the console. */
    orders: {
      /** The current orders (copies). */
      list() {
        return ctx.orders.list().map((o) => ({ ...o, params: { ...o.params }, reward: { ...o.reward } }));
      },
      /** Act as if the local date moved on by n days (rolls new dailies; Monday rolls the weekly). */
      advanceDays(n = 1) {
        ctx.orders.debugAdvanceDays(n);
      },
      /** Finish a slot's order now (0..2 daily, 3 weekly). */
      complete(slot: number) {
        (ctx.orders as { debugComplete?: (s: number) => void }).debugComplete?.(slot);
      },
      claim(slot: number) {
        return ctx.orders.claim(slot);
      },
      /** Meet the unlock rule now (enough trips) and roll the first orders. */
      unlock() {
        const st = ctx.state;
        st.stats.trips = Math.max(st.stats.trips, ctx.balance.orders.unlock.afterTrips);
        ctx.orders.init(); // the unlock check (and first roll) without waiting for the next trip
        return ctx.orders.unlocked();
      },
    },
    // [P3-P debug]
    /** Start a Mother Lode race now (the miner must be underground; qualified or not). Returns the geode cell or null. */
    lode() {
      ctx.events.trigger('motherLode');
      const c = ctx.world.lodeCell();
      return c ? { x: c.x, y: c.y } : null;
    },
    /** (The Crystal Temple's hall: __dh.setDepth(459) lands on its floor, row 458.) Give egg tokens (Work Order rewards) to try the Eggs tab. */
    eggTokens(n = 1) {
      ctx.state.eggTokens = Math.max(0, Math.floor(ctx.state.eggTokens + n));
      return ctx.state.eggTokens;
    },
    // [P3-G debug]
    /**
     * Lane G: jump into the Gerald finale now (marks Gerald as seen; `snacks` > 0 adds a feeding
     * beat). Returns false when it cannot start.
     */
    finale(snacks = 0) {
      const st = ctx.state;
      st.geraldSeen = true;
      if (snacks > 0) st.snacks = Math.max(st.snacks, Math.floor(snacks));
      ctx.bus.emit('finale:request', {});
      return ctx.characters.finale;
    },
    /** Lane G: set this field's twist now (a key of BALANCE.ladder.twists, or 'none'); returns the twist in force. */
    twist(id: string) {
      if (id === 'none' || Object.prototype.hasOwnProperty.call(ctx.balance.ladder.twists, id)) ctx.state.twist = id as typeof ctx.state.twist;
      return ctx.state.twist;
    },
    // [P3-V debug]
    // [P4-S debug]
    // [P4-H debug]
    /** Lane H: __dh.hatch(kind?, rarity?, species?, sticker?) previews a hatch; __dh.portraits(show?) (src/render/showcaseDebug.ts). */
    ...showcaseDebug(ctx),
    // [P5-W debug]
    /**
     * Lane W (World server, off unless a URL is set; locally ?online=<url>&shared=1&mockToken=<jwt>):
     * __dh.online.status() (config, stats, board, real players in the room), .submit() sends the
     * record now, .board() fetches the World Board now.
     */
    online: {
      status() {
        const o = ctx.online as typeof ctx.online & { config?: unknown; stats?: unknown };
        const b = o.board();
        return {
          enabled: o.enabled,
          sharedFields: o.sharedFields,
          inRoom: o.inRoom,
          config: o.config ?? null,
          stats: o.stats ? { ...(o.stats as object) } : null,
          board: { status: b.status, guest: b.guest, total: b.total, you: b.you, rows: b.rows.slice(0, b.count).map((r) => ({ ...r })) },
          peers: o.peers().filter((p) => p.active).map((p) => ({ ...p })),
        };
      },
      submit() {
        const o = ctx.online as typeof ctx.online & { submitNow?: () => Promise<boolean> };
        return o.submitNow ? o.submitNow() : Promise.resolve(false);
      },
      board() {
        ctx.online.refreshBoard();
        return ctx.online.board().status;
      },
    },
    // [P4-F debug]
    /**
     * Lane F: render-only preview of find models in the rock around the miner (default: Rubber Duck,
     * Snow Globe, Pocket Black Hole, three tiers); 'clear' drops them (so does digging the cell).
     * Returns the cells and the find draw stats (drawn = draw calls).
     */
    findsHere(ids: number[] | 'clear' = [0, 12, 37]) {
      type Finds = { debugHere(ids: number[] | 'clear', px: number, py: number, isSolid: (x: number, y: number) => boolean): unknown };
      const finds = (ctx.render as unknown as { internals?: { contents?: { finds?: Finds } } }).internals?.contents?.finds;
      return finds ? finds.debugHere(ids, ctx.player.x, ctx.player.y, (x: number, y: number) => ctx.world.isSolid(x, y)) : null;
    },
    /** Lane F: stand on this field's real find `id` (dig down for the card, sound, cracks and particles). */
    findAt(id = 0) {
      const f = ctx.world.finds().find((p) => p.findId === id);
      if (!f) return null;
      ctx.player.teleport(f.x, Math.max(0, f.y - 1));
      return { id, x: f.x, y: f.y, depth: depthOfRow(f.y), inRock: ctx.world.isSolid(f.x, f.y), found: !!ctx.state.finds[id] };
    },
    /** Lane F: find draw stats now (drawn = draw calls, triangles, records in loaded chunks, pins, geometries built, pool). */
    findStats() {
      type Finds = { stats(): unknown };
      return (ctx.render as unknown as { internals?: { contents?: { finds?: Finds } } }).internals?.contents?.finds?.stats() ?? null;
    },
    /**
     * Lane V (Void art pass): jump to `m` metres (default 1,050, below Gerald's cavern), carve a 5 x 3
     * viewing pocket (Phase blocks kept) and light it with a lamp of radius `lamp` (0 = normal lamp).
     */
    void(m = 1050, lamp = 7) {
      return (ctx.render as unknown as { internals?: { voidDebug?: { jump(m: number, lamp: number): unknown } } }).internals?.voidDebug?.jump(m, lamp);
    },
    /** Lane V: render-only previews beside the miner: 'lode', 'lodeFar' (14 rows down), 'chimes', 'clear'. */
    voidPreview(kind: 'lode' | 'lodeFar' | 'chimes' | 'clear' = 'lode') {
      return (ctx.render as unknown as { internals?: { voidDebug?: { preview(k: string): unknown } } }).internals?.voidDebug?.preview(kind);
    },
    /** Lane V: play a cell effect at the miner, no game events: 'chime' | 'fizzle' (note 0..3), 'solved', 'lodeSpawn', 'lodeWin', 'lodeLost'. */
    voidFx(name = 'chime', note = 0) {
      return (ctx.render as unknown as { internals?: { voidDebug?: { fx(n: string, note: number): unknown } } }).internals?.voidDebug?.fx(name, note);
    },
  };
  (window as unknown as { __dh: typeof dh }).__dh = dh;
}

boot().catch((err) => {
  console.error('[boot] failed', err);
});
