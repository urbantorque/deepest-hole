/**
 * Lane A render: RenderApi (src/core/contracts.ts). three.js scene, camera rig, terrain chunks,
 * contents, lamp shader, particles, surface, lift cage, cavern shell and every §9/§3.1 event effect.
 *
 * Budget (SPEC §18): one terrain material, one ambient + one directional light, no shadows or
 * post-processing, <= 1 chunk job per frame (in-frame and idle time together, QA R3-03), chunks
 * only within ±2 screens, pooled particles, zero allocations in render() (the perf-probe part
 * timings are plain number writes). The WebGLRenderer is created in init(canvas); before that (and in
 * Node tests) render() still runs the whole update path, it just skips the GPU draw.
 */
import {
  AmbientLight,
  BufferAttribute,
  BufferGeometry,
  Color,
  DirectionalLight,
  Group,
  InstancedMesh,
  Mesh,
  Scene,
  Vector3,
  WebGLRenderer,
  type Material,
} from 'three';
import type { Ctx } from '../core/context';
import type { CellInfo, DamagedCellView, ParticlesApi, RenderApi, RoomPlacement } from '../core/contracts';
import { DIG_MAX_X, DIG_MIN_X, FIELD_COLS, PLAYER_LANE, RIVAL_LANES, SPAWN_X, isWallX, layerOfRow } from '../core/field';
import { LAYER, MUTATION, RARITY_COLORS, SPECIAL, type EventKind, type SpecialId } from '../core/ids';
import { geraldRoot } from '../characters/gerald';
import { GERALD_BODY } from '../characters/geraldModel';
import { CREWS } from '../rivals/crews';
import { CameraRig } from './camera';
import { buildCavernGeometry, type CavernKeepOut } from './cavern';
import { ChunkManager } from './chunks';
import { Blobs, CRACK_SLOTS, CrackOverlay, LiftCage } from './fx';
import { CHIME_ALL_LIT, ContentLayer } from './gems';
import { IdleJobs, browserIdle } from './idle';
import { HOLD_DT_SCALE, contactPoint, gemCount, hitStyle, impactOf, kickDirection, type Contact, type Impact } from './juice';
import { createLampUniforms, createLitMaterial, createTerrainMaterial, createTerrainSkyMaterial, MAX_LIGHTS } from './materials';
import type { CellSampler } from './mesher';
import { CHIME_COLORS, CRYSTAL_COLORS, FAULT_GLOW, FEVER_GLOW, FEVER_PALE, LIN_AMBIENT, LIN_BG, LAYER_PALETTES, LODE_GLOW, blockColorHex } from './palette';
import { Particles, type AmbientKind } from './particles';
import { Surface } from './surface';
import { createVoidDebug, type VoidDebugApi, type VoidDebugTarget } from './voiddebug';
import { BEACON_QUADS, CellFx, LodeBeacon, VoidDebris } from './voidfx';
import { CATCH_CHUNKS, CATCH_QUADS, CatchFx } from './catchfx';
import { Showcase } from './showcase'; // [P4-H setup] the hatch stage and the model portraits

const EMPTY: readonly never[] = [];
const SKY_CLEAR = new Color(0xd8f1ff);
const WARM = new Color(1.1, 1.0, 0.8);
const COOL = new Color(0.95, 0.99, 1.1);
const WHITE = new Color(1, 1, 1);
const SUN_WARM = new Color(0xffe2a0);
const PI = Math.PI;
/** Gerald's cavern shell is built in idle time once the camera is this many rows above it. */
export const CAVERN_PREBUILD_ROWS = 240;
/** Hero shot framing: rows shown above the miner's centre, and Gerald's chin above the cavern floor. */
export const CAPTURE_HEADROOM = 3.2;
export const CAPTURE_CHIN_ABOVE_FLOOR = 4.2;
/** Hero shot lighting: lamp pool radius around the miner, and the light floor elsewhere. */
const CAPTURE_LAMP_RADIUS = 7;
const CAPTURE_MIN_LIGHT = 0.5;
/** The hero shot fits the miner when he is staged within this many rows above the cavern roof. */
const CAPTURE_STAGE_ROWS = 24;
/**
 * Idle prefetch of far chunks: a page that is never idle still gets a job after this many ms, but
 * only in a frame interval that has not run a chunk job yet (one per frame across both paths,
 * SPEC §18, QA R3-03).
 */
const CHUNK_IDLE_TIMEOUT_MS = 250;
/** block:hit effects at most this often (block:hit fires every BALANCE.dig.hitIntervalS while digging). */
export const HIT_FX_GATE_S = 0.12;
/** Debug cell previews (Roadmap Phase 3, lane V: __dh.voidPreview) held at once. */
export const PREVIEW_CAP = 8;
/** Debris fades in once the camera centre is this many rows above the cavern floor (or deeper). */
const DEBRIS_FROM_ROWS_ABOVE_FLOOR = 2;
/** Drill spark colours, tiers 2-5 (Iron, Steel, Diamond, Plasma). */
const SPARK_COLORS = [0xffc861, 0xfff1b8, 0xa8f4ff, 0xff7ae0] as const;
/** Laser and Void Laser: ember and scorch colours. */
const LASER_EMBER = [0xff6a2a, 0xc08cff] as const;
const LASER_SCORCH = [0xff5a2e, 0xb07cff] as const;
const MAGMA_EMBER = 0xff7a1a;

export interface RenderInternals {
  chunks: ChunkManager;
  rig: CameraRig;
  particles: Particles;
  contents: ContentLayer;
  /** Idle-time one-off builds (QA R1-11). */
  jobs: IdleJobs;
  /** The cavern shell geometry is built (ahead of need). */
  cavernReady(): boolean;
  /** GPU programs compiled so far (perf checks; 0 without WebGL). */
  programs(): number;
  /** Crack overlays (remembered damage). */
  crack: CrackOverlay;
  /** Seconds left of the render-only impact hold (hit-stop); 0 = none. */
  holdLeft(): number;
  // ---- Roadmap Phase 3 (lane V) ----
  /** Floating Void debris (drawn in the particle meshes' extras capacity). */
  voidDebris: VoidDebris;
  /** The Mother Lode beacon. */
  lodeBeacon: LodeBeacon;
  /** One-shot effects for temple:* and lode:* (debug hooks call them directly, no game events). */
  cellFx: CellFx;
  /** Debug: lamp radius override in cells (0 = the normal lamp). */
  debugLamp(radius: number): void;
  /** Debug: draw a solid cell as `special` (aux = chime note) without touching the world. */
  previewCell(x: number, y: number, special: number, aux?: number): void;
  /** Debug: drop every cell preview. */
  clearPreview(): void;
  /** prefers-reduced-motion (read at init and on change; tests call it). */
  setReducedMotion(on: boolean): void;
  /** __dh.void / voidPreview / voidFx (src/main.ts). */
  voidDebug: VoidDebugApi;
}

/** Rows kept free between Gerald's head and any stalactite (breathing and yawn stretch him ~0.8). */
export const GERALD_STALACTITE_CLEARANCE = 1.2;

/** Gerald's body as the cavern's keep-out ellipsoid in world space (QA R2-30). */
export function geraldKeepOut(cavernTopRow: number, cavernRows: number): CavernKeepOut {
  const root = geraldRoot(cavernTopRow, cavernRows);
  const B = GERALD_BODY;
  return { cx: root.x + B.cx, cy: root.y + B.cy, cz: root.z + B.cz, rx: B.rx, ry: B.ry, rz: B.rz, clearance: GERALD_STALACTITE_CLEARANCE };
}

/**
 * A tiny triangle with position/normal/colour (the attribute layout every lit model uses), for the
 * program warm-up meshes.
 */
function warmGeometry(): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, -50, 0.01, 0, -50, 0, 0.01, -50]), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array([1, 1, 1, 1, 1, 1, 1, 1, 1]), 3));
  return g;
}

/**
 * Is this WebGL context rendered in software? RENDERER first (Firefox reports a sanitised real
 * name there and deprecates the debug extension); Chrome reports "WebKit WebGL" there, so then the
 * unmasked name from WEBGL_debug_renderer_info.
 */
function isSoftwareGl(r: WebGLRenderer): boolean {
  const SOFT = /swiftshader|llvmpipe|softpipe|software|basic render/i;
  try {
    const c = r.getContext();
    const name = String(c.getParameter(c.RENDERER) ?? '');
    if (SOFT.test(name)) return true;
    if (!/webkit webgl|^webgl/i.test(name)) return false;
    const ext = c.getExtension('WEBGL_debug_renderer_info');
    return !!ext && SOFT.test(String(c.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? ''));
  } catch {
    return false;
  }
}

export function createRender(ctx: Ctx): RenderApi & { readonly internals: RenderInternals } {
  const B = ctx.balance;
  const G = B.gerald;
  const scene = new Scene();
  scene.name = 'deepest-hole';
  const rig = new CameraRig();
  const uniforms = createLampUniforms();
  const terrainMat = createTerrainMaterial(uniforms);
  /** The starfield variant, for chunks that reach the Void's sky rows (Roadmap Phase 3 perf). */
  const terrainSkyMat = createTerrainSkyMaterial(uniforms);
  const propsMat = createLitMaterial(uniforms);

  const VA = B.voidArt;
  /** Rows from here down show the starfield and the floating debris (below Gerald's cavern). */
  const voidSkyRow = G.cavernTopRow + G.cavernRows;
  // Debug cell previews (Roadmap Phase 3: see a geode or chimes before lane P places any). Render
  // only: the world never changes; one branch per sample while none is set.
  const pv = { n: 0, x: new Int32Array(PREVIEW_CAP), y: new Int32Array(PREVIEW_CAP), sp: new Int8Array(PREVIEW_CAP), aux: new Int8Array(PREVIEW_CAP) };
  const sampler: CellSampler = (x: number, y: number, out: CellInfo) => {
    ctx.world.getCell(x, y, out);
    if (pv.n > 0 && out.solid) {
      for (let k = 0; k < pv.n; k++) {
        if (pv.x[k] !== x || pv.y[k] !== y) continue;
        out.special = pv.sp[k] as SpecialId;
        out.crystalColor = pv.aux[k];
        out.ore = -1;
        break;
      }
    }
    return out;
  };
  const terrain = new Group();
  terrain.name = 'terrain';
  scene.add(terrain);
  const chunks = new ChunkManager(terrain, terrainMat, sampler, {
    chunkRows: B.perf.chunkRows,
    screens: B.perf.chunkScreensAround,
    maxBuildsPerFrame: B.perf.maxChunkRebuildsPerFrame,
    mesh: { seed: 1, cavernTop: G.cavernTopRow, cavernRows: G.cavernRows, decor: true },
    skyMaterial: terrainSkyMat,
    skyFromRow: G.cavernTopRow + G.cavernRows,
    // QA R2-16: far chunks (and the first sampling of each new band of the world) in idle time.
    idle: browserIdle(CHUNK_IDLE_TIMEOUT_MS),
  });
  const contents = new ContentLayer(uniforms);
  scene.add(contents.group);
  // Roadmap Phase 3 (lane V): Void debris and the Mother Lode beacon draw in the particle meshes'
  // reserved extras capacity (no extra draw calls); chime and geode effects use the pool.
  const voidDebris = new VoidDebris(VA.debris.rocks, VA.debris.motes, VA.debris.fadeS);
  // ---- Roadmap Phase 4: each lane sets up below its own marker (Edit only) ----
  // [P4-H setup]
  // Lane H: the 3D hatch reveal on the egg pedestal (driven by the hatch overlay's events; its light
  // joins the particle extras on the first frame) and the pet / find portraits (baked in idle time).
  const showcase = new Showcase(ctx, rig, propsMat, uniforms);
  scene.add(showcase.group);
  // [P4-F setup]
  // Lane F: each find's model geometry is built once, in idle time, when its chunk loads (the
  // finds draw in contents.group on the gems' material). `jobs` is created below; this runs later.
  contents.finds.idle = (job: () => void): void => jobs.add(job);
  const lodeBeacon = new LodeBeacon(VA.lode.pulseS, VA.lode.urgentPulseS, VA.lode.sparkleS);
  // Roadmap Phase 8: Ride Catch items draw in the same reserved capacity.
  const catchFx = new CatchFx();
  const particles = new Particles(B.perf.maxParticles, voidDebris.rocks + CATCH_CHUNKS, voidDebris.motes + BEACON_QUADS + CATCH_QUADS);
  particles.extras = [voidDebris, lodeBeacon, catchFx];
  scene.add(particles.mesh, particles.glow);
  // Debris floors: one closure for the session (no per-frame allocation).
  particles.setSolid((x: number, y: number) => ctx.world.isSolid(x, y));
  const crack = new CrackOverlay();
  scene.add(crack.group);
  const lift = new LiftCage(propsMat);
  scene.add(lift.group);
  const blobs = new Blobs(uniforms);
  scene.add(blobs.pickups, blobs.fuses);
  const surface = new Surface(propsMat);
  scene.add(surface.group);
  const cellFx = new CellFx(particles, rig, lodeBeacon);
  let debugLampR = 0;
  /** A debug geode preview keeps the beacon on although the world reports no lode. */
  let previewLode = false;
  let cavern: Mesh | null = null;
  let cavernGeo: BufferGeometry | null = null;
  let cavernQueued = false;
  const jobs = new IdleJobs(browserIdle(1000));
  let warmed = false;
  /** Warm-up meshes stay referenced (removing them must not release their programs). */
  let warmGroup: Group | null = null;

  const ambientLight = new AmbientLight(0xffffff, 0.52 * PI);
  const sun = new DirectionalLight(0xffffff, 0.78 * PI);
  sun.position.set(-0.32, 0.58, 0.75);
  scene.add(ambientLight, sun);

  // ---- mutable render state (all preallocated) ----
  let gl: WebGLRenderer | null = null;
  let canvasEl: HTMLCanvasElement | null = null;
  let cssW = 1280;
  let cssH = 720;
  let dpr = 1;
  let dprDropped = false;
  /** Software WebGL (SwiftShader and the like): no starfield in the Void (see init). */
  let softwareGl = false;
  let emaFrame = 16.7;
  let slowS = 0;
  let resizePending = false;
  let realTime = 0;
  let capture = false;
  let fxHeat = 0;
  let fxRumble = 0;
  let fxTint: 'none' | 'gold' | 'crystal' = 'none';
  let heatSmooth = 0;
  let minLight = LAYER_PALETTES[0].minLight;
  let externalAmbient: AmbientKind = 'none';
  let eventKind: EventKind | null = null;
  let eventPoll = 0;
  let trailAcc = 0;
  let lastChipS = -1;
  let hitCount = 0;
  /** Render-only impact hold left (s): particles and camera advance with dt x HOLD_DT_SCALE. */
  let holdLeft = 0;
  let pulledX = -1;
  let pulledY = -1;
  let pulledT = -1;
  const damagedCells: DamagedCellView[] = [];
  for (let i = 0; i < CRACK_SLOTS; i++) damagedCells.push({ x: 0, y: 0, progress: 0 });
  const impact: Impact = { breakS: 0, strength: 0, amp: 0, durS: 0, holdS: 0 };
  const kickDir = { x: 0, y: -1 };
  const hitContact: Contact = { x: 0, y: 0, nx: 0, ny: 1 };
  const scorchContact: Contact = { x: 0, y: 0, nx: 0, ny: 1 };
  let wendyActive = false;
  let wendyY = 0;
  let wendyDur = 8;
  let wendyT0 = 0;
  let wendyFocused = false;
  let wendyLeft = 0;
  let wendyStr = 0;
  let cavernStr = 0;
  let rooms: readonly RoomPlacement[] = EMPTY;
  const roomLight = new Float32Array(8);
  const rivalRow = new Int32Array(RIVAL_LANES.length).fill(-1);
  let crewKey = 0;
  const bg = new Color(LAYER_PALETTES[0].bg);
  const bgTarget = new Color();
  const amb = new Color(1, 1, 1);
  const ambTarget = new Color();
  const tintTarget = new Color(1, 1, 1);
  const _v = new Vector3();
  const _d = new Vector3();
  const lamp = { x: SPAWN_X + 0.5, y: 0.5, radius: 3 };
  const camIn = { px: SPAWN_X + 0.5, py: 0.5, dt: 0, realTime: 0 };
  /** Last render() split (ms, QA R2-16): overwritten every frame, read by the perf probe. */
  const timings = { jsMs: 0, drawMs: 0, chunksMs: 0, contentsMs: 0, particlesMs: 0 };
  const now: () => number = typeof performance !== 'undefined' && typeof performance.now === 'function' ? () => performance.now() : () => Date.now();

  const publicParticles: ParticlesApi = {
    burst: (wx, wy, color, count, speed) => particles.burst(wx, wy, color, count, speed),
    sparkle: (wx, wy, color, count) => particles.sparkle(wx, wy, color, count),
    ambient: (kind) => {
      externalAmbient = kind;
    },
    poof: (wx, wy) => particles.poof(wx, wy),
    trail: (wx, wy, color) => particles.trail(wx, wy, color),
  };

  // ---- helpers ----
  function reloadRooms(): void {
    try {
      rooms = ctx.world.rooms();
    } catch {
      rooms = EMPTY;
    }
    const seen = ctx.state.rooms;
    for (let i = 0; i < roomLight.length; i++) roomLight[i] = seen && seen[i] ? 1 : 0;
  }

  /** prefers-reduced-motion: no debris, no twinkle or drifting shimmer, a steady beacon, no fx shake. */
  function setReducedMotion(on: boolean): void {
    uniforms.uMotion.value = on ? 0 : 1;
    insetSnap = on;
    voidDebris.enabled = !on;
    lodeBeacon.calm = on;
    cellFx.calm = on;
    catchFx.calm = on;
  }

  /** Temple chime lighting: notes < `step` lit, every note once state.templeSolved. */
  function syncChimes(step: number): void {
    contents.setChimeLit(ctx.state.templeSolved ? CHIME_ALL_LIT : step);
  }

  /**
   * Keep the beacon on the geode the world reports (a lode restored from a save, or events missed);
   * 1 Hz from updateAmbientAndTint, so a lodeCell() that allocates costs nothing per frame.
   */
  function syncLode(): void {
    let c: { x: number; y: number } | null = null;
    try {
      c = ctx.world.lodeCell();
    } catch {
      c = null;
    }
    if (c) {
      if (!lodeBeacon.active || lodeBeacon.x !== c.x || lodeBeacon.y !== c.y) lodeBeacon.start(c.x, c.y, 0, ctx.clock.now());
    } else if (lodeBeacon.active && !previewLode) lodeBeacon.stop();
  }

  function roomById(id: number): RoomPlacement | null {
    for (let i = 0; i < rooms.length; i++) if (rooms[i].roomId === id) return rooms[i];
    return null;
  }

  function crewIdAt(ids: readonly number[] | undefined, i: number): number {
    const id = ids && ids[i] !== undefined ? ids[i] : i;
    return ((id % CREWS.length) + CREWS.length) % CREWS.length;
  }

  /** Tower flags follow the crews of this field (Lane E may assign crewIds after boot). Zero alloc unless changed. */
  function refreshCrewColors(): void {
    const ids = ctx.state.rivals?.crewIds;
    const n = RIVAL_LANES.length;
    let key = 7;
    for (let i = 0; i < n; i++) key = (Math.imul(key, 31) + crewIdAt(ids, i) + 1) | 0;
    if (key === crewKey) return;
    crewKey = key;
    const cols: number[] = [];
    for (let i = 0; i < n; i++) cols.push(CREWS[crewIdAt(ids, i)]?.color ?? 0x888888);
    surface.setCrewColors(cols);
  }

  /**
   * P2 wall seams: the world reports the seam half next to a rival lane as mined out once that crew
   * passes it (no event). When an adjacent crew moves, re-sample the rows it crossed in your walls.
   */
  function checkRivalSeams(): void {
    const rv = ctx.rivals;
    for (let i = 0; i < RIVAL_LANES.length; i++) {
      const lane = rv.laneOf(i);
      if (lane !== PLAYER_LANE - 1 && lane !== PLAYER_LANE + 1) continue;
      const d = rv.depthOf(i);
      if (!Number.isFinite(d)) continue;
      const row = Math.max(0, Math.floor(d));
      const prev = rivalRow[i];
      rivalRow[i] = row;
      if (prev < 0 || prev === row) continue;
      chunks.resampleRect(DIG_MIN_X, DIG_MAX_X, Math.min(prev, row) - 1, Math.max(prev, row) + 1);
    }
  }

  function setLight(i: number, x0: number, y0: number, x1: number, y1: number, str: number): void {
    uniforms.uLightRect.value[i].set(x0, y0, x1, y1);
    uniforms.uLightStr.value[i] = str;
  }

  // ---- Roadmap Phase 4 (lead): view inset for a UI sheet over the right edge ------------------
  let insetTarget = 0;
  let insetNow = 0;
  /** The inset (px) last applied to the camera; -1 forces a re-apply (resize). */
  let insetApplied = -1;
  /** prefers-reduced-motion: the inset snaps instead of easing (lane S request). */
  let insetSnap = false;
  function updateViewInset(dt: number): void {
    const k = insetSnap ? 1 : 1 - Math.exp(-dt * 9);
    insetNow += (insetTarget - insetNow) * k;
    if (Math.abs(insetTarget - insetNow) < 0.5) insetNow = insetTarget;
    const px = Math.round(insetNow);
    if (px === insetApplied) return;
    insetApplied = px;
    const cam = rig.camera;
    // Half the inset: the uncovered part's centre sits px / 2 left of the screen's centre.
    if (px <= 0) cam.clearViewOffset();
    else cam.setViewOffset(cssW, cssH, px / 2, 0, cssW, cssH);
  }

  function applySize(): void {
    resizePending = false;
    insetApplied = -1;
    if (canvasEl) {
      const w = canvasEl.clientWidth || (typeof innerWidth === 'number' ? innerWidth : 1280);
      const h = canvasEl.clientHeight || (typeof innerHeight === 'number' ? innerHeight : 720);
      cssW = Math.max(1, w);
      cssH = Math.max(1, h);
    }
    if (gl) {
      gl.setPixelRatio(dpr);
      gl.setSize(cssW, cssH, false);
    }
    rig.setAspect(cssW / cssH);
  }

  const onResize = (): void => {
    resizePending = true;
  };

  // ---- event effects (handlers may call other systems) ----
  const bus = ctx.bus;
  bus.on('block:broken', (p) => {
    chunks.cellChanged(p.x, p.y);
    if (p.cause === 'debug' || capture) return;
    const wx = p.x + 0.5;
    const wy = -(p.y + 0.5);
    const color = blockColorHex(p.layer, p.wall, p.special, p.crystalColor);
    let strength = 0.3;
    if (p.cause === 'dig' || p.cause === 'pet') {
      // Impact by effort (break time = HP / dig power) and layer heft: a directional camera kick
      // instead of a flat shake, plus a render-only hold on heavy player breaks.
      const layer = p.layer >= 0 && p.layer < B.layers.length ? p.layer : 0;
      const hp = B.layers[layer].hp * (p.wall ? B.world.wallHpMult : 1);
      const mult = ctx.mechanics.digSpeedMult();
      const power = ctx.economy.digPower() * (Number.isFinite(mult) && mult > 0 ? mult : 1);
      impactOf(hp, power, layer, B.dig.minBreakS, impact);
      strength = impact.strength;
      kickDirection(p.x, p.y, ctx.player.x, ctx.player.y, kickDir);
      rig.kick(kickDir.x, kickDir.y, impact.amp * (p.cause === 'pet' ? 0.5 : 1), impact.durS);
      if (p.cause === 'dig' && impact.holdS > holdLeft) holdLeft = impact.holdS;
    }
    const n = p.cause === 'dig' ? Math.round(5 + 6 * strength) : p.cause === 'wendy' ? 3 : 5;
    particles.debris(p.x, p.y, color, n, strength);
    if (p.cause === 'dig') {
      particles.dustPuff(wx, wy - 0.2, 0, 1, color, strength > 0.5 ? 3 : 2, 0.45 + 0.35 * strength);
      if (p.layer === LAYER.Magma) particles.embers(wx, wy, 0, 1, MAGMA_EMBER, 2 + Math.round(2 * strength));
    }
    if (p.ore >= 0 && p.ore <= 6) particles.burst(wx, wy, RARITY_COLORS[p.ore], 2, 0.8);
    if (p.special === SPECIAL.Crystal && p.crystalColor >= 0 && p.crystalColor < 4) particles.sparkle(wx, wy, CRYSTAL_COLORS[p.crystalColor], 6);
    else if (p.special === SPECIAL.MotherLode) particles.sparkle(wx, wy, LODE_GLOW, 10);
    else if (p.special === SPECIAL.Chime && p.crystalColor >= 0 && p.crystalColor < 4) particles.sparkle(wx, wy, CHIME_COLORS[p.crystalColor], 6);
    if (p.cause === 'chain') rig.shake(0.05, 0.12);
    // Roadmap Phase 7: a cell the Dig Fever cracked beside the tunnel spits Fever sparks.
    else if (p.cause === 'fever') particles.sparkle(wx, wy, FEVER_GLOW, 2);
    else if (p.cause === 'blast') rig.shake(0.2, 0.35);
  });
  bus.on('block:hit', (p) => {
    if (capture) return;
    if (realTime - lastChipS < HIT_FX_GATE_S) return;
    lastChipS = realTime;
    hitCount++;
    // Tool-tier hit look at the face nearest the miner: chips + dust (Shovel, Pickaxe), sparks
    // (drills), embers (lasers; their scorch is drawn per frame in frame()).
    const pl = ctx.player;
    const c = contactPoint(p.x, p.y, pl.x, pl.y, hitContact);
    const tier = ctx.state.tool.tier;
    const style = hitStyle(tier);
    if (style === 0) {
      const color = blockColorHex(p.layer, isWallX(p.x), 0, -1);
      particles.chips(c.x, c.y, c.nx, c.ny, color, tier === 1 ? 3 : 2);
      particles.dustPuff(c.x, c.y, c.nx, c.ny, color, 1, tier === 1 ? 0.36 : 0.3);
    } else if (style === 1) {
      const t = Math.min(3, tier - 2);
      particles.sparks(c.x, c.y, c.nx, c.ny, SPARK_COLORS[t], t === 0 ? 2 : t === 1 ? 3 : 4);
      if (hitCount % 2 === 0) particles.chips(c.x, c.y, c.nx, c.ny, blockColorHex(p.layer, isWallX(p.x), 0, -1), 1);
    } else {
      particles.embers(c.x, c.y, c.nx, c.ny, LASER_EMBER[tier >= 7 ? 1 : 0], 1 + (hitCount % 2));
    }
  });
  bus.on('ore:pulled', (p) => {
    pulledX = p.x;
    pulledY = p.y;
    pulledT = realTime;
    chunks.cellChanged(p.x, p.y);
    // SPEC §3.1 Void drift / §7 Magnet: the ore visibly floats out of the block to the miner.
    particles.drift(p.x + 0.5, -(p.y + 0.5), ctx.player.renderX, ctx.player.renderY, RARITY_COLORS[p.rarity] ?? 0xffffff, 3);
  });
  bus.on('ore:lost', (p) => particles.burst(p.x + 0.5, -(p.y + 0.5), 0x6b6b6b, 4, 0.6));
  bus.on('player:shoved', (p) => particles.burst(p.toX + 0.5, -(p.y + 0.9), 0xe8e4d8, 5, 0.6));
  bus.on('find:found', (p) => {
    if (!p.duplicate) particles.sparkle(p.x + 0.5, -(p.y + 0.5), 0xfff2b0, 14);
  });
  bus.on('egg:found', (p) => particles.sparkle(p.x + 0.5, -(p.y + 0.5), 0xffb02e, 12));
  bus.on('room:chest', (p) => {
    const r = roomById(p.roomId);
    if (r) particles.coins(r.x0 + r.w * 0.5, -(r.y0 + r.h - 1), 18);
  });
  bus.on('pet:ability', (p) => {
    if (p.ability === 'magnet' || p.ability === 'digger' || p.ability === 'lucky') particles.sparkle(p.x + 0.5, -(p.y + 0.5), 0xfff2a8, 4);
  });
  bus.on('world:reset', () => {
    chunks.invalidateAll();
    rivalRow.fill(-1);
    reloadRooms();
    particles.clear();
    crack.hide();
    rig.calm();
    holdLeft = 0;
    rig.snap();
    refreshCrewColors();
    // Roadmap Phase 3: a new field or a load drops a running race without 'lode:ended', so the
    // beacon goes at once (no fade; the pools were just cleared); no debug previews; the temple's
    // chimes start dark unless it is solved in the state now in place.
    pv.n = 0;
    previewLode = false;
    lodeBeacon.stop();
    lodeBeacon.vis = 0;
    syncChimes(0);
  });
  // ---- Roadmap Phase 3 (lane V): lane P's cells and events ----
  // A cell changed without breaking (the geode placed or cleared): re-mesh it like a break.
  bus.on('cell:changed', (p) => chunks.cellChanged(p.x, p.y));
  bus.on('temple:chime', (p) => {
    // Lit chimes: note < step after a good strike; a wrong one darkens them all.
    syncChimes(p.ok ? p.step : 0);
    if (!capture) cellFx.chime(p.x, p.y, p.note, p.ok);
  });
  bus.on('temple:solved', (p) => {
    contents.setChimeLit(CHIME_ALL_LIT);
    if (!capture) cellFx.solved(p.x, p.y);
  });
  bus.on('lode:spawned', (p) => cellFx.lodeSpawned(p.x, p.y, p.endsAt, ctx.clock.now()));
  bus.on('lode:ended', (p) => {
    previewLode = false;
    cellFx.lodeEnded(p.byPlayer, p.x, p.y);
  });
  bus.on('room:discovered', (p) => {
    if (p.roomId >= 0 && p.roomId < roomLight.length) roomLight[p.roomId] = 0;
    if (rooms.length === 0) reloadRooms();
    const r = roomById(p.roomId);
    if (r) {
      chunks.dirtyRows(r.y0 - 1, r.y0 + r.h);
      const cx = r.x0 + r.w * 0.5;
      const cy = -(r.y0 + r.h * 0.5);
      rig.focus(cx, cy, 1.6, 0.85);
      particles.sparkle(cx, cy, 0xffd23a, 14);
    } else rig.focus(p.x + 0.5, -(p.y + 0.5), 1.4, 0.85);
  });
  bus.on('gas:fuse', (p) => particles.sparkle(p.x + 0.5, -(p.y + 0.5), 0x9cff5a, 5));
  bus.on('gas:blast', (p) => {
    particles.poof(p.x + 0.5, -(p.y + 0.5));
    rig.shake(0.24, 0.4);
  });
  bus.on('fault:ripple', (p) => {
    particles.flash(p.x + 0.5, -(p.y + 0.5), FAULT_GLOW);
    particles.sparkle(p.x + 0.5, -(p.y + 0.5), FAULT_GLOW, 2);
  });
  bus.on('fault:chain', () => rig.shake(0.1, 0.3));
  bus.on('pot:burst', (p) => particles.coins(p.x + 0.5, -(p.y + 0.5), 14));
  // Roadmap Phase 8: a caught item bursts at the cage (a ring and sparkles; a perfect catch a
  // bigger, brighter ring and a few coins).
  bus.on('catch:caught', (p) => {
    if (capture) return;
    const wy = lift.y + 0.55;
    const col = p.kind === 1 ? 0xffc83a : 0xfff2b0;
    particles.ring(lift.x, wy, p.perfect ? 0xffffff : col, p.perfect ? 1.7 : 1.15, p.perfect ? 0.55 : 0.4);
    particles.sparkle(lift.x, wy, col, p.perfect ? 12 : 6);
    if (p.perfect) particles.coins(lift.x, wy, 6);
  });
  bus.on('catch:whiff', () => {
    if (!capture) particles.burst(lift.x, lift.y + 0.55, 0xbfb6a8, 3, 0.5);
  });
  bus.on('worm:boost', (p) => particles.sparkle(p.x + 0.5, -(p.y + 0.5), 0x7dff5a, 10));
  bus.on('ore:collected', (p) => {
    if (capture) return;
    const wx = p.x + 0.5;
    const wy = -(p.y + 0.5);
    const col = RARITY_COLORS[p.rarity] ?? 0xffffff;
    // Ore pop: gems burst out of the face toward the camera, then fly to the miner (pulled ore
    // already drifts to him, so it skips the pop). Lane U flies the DOM gem to the backpack bar.
    if (!(p.x === pulledX && p.y === pulledY && realTime === pulledT)) particles.gems(wx, wy, col, gemCount(p.rarity));
    if (p.rarity >= 2) particles.sparkle(wx, wy, col, 3 + p.rarity);
    // SPEC §4: mutated ore gets a distinct look (gold sheen, cycling rainbow, crystal facets).
    if (p.mutation === MUTATION.Golden) particles.sparkle(wx, wy, 0xffd23a, 10);
    else if (p.mutation === MUTATION.Crystal) particles.sparkle(wx, wy, 0x9ff6ff, 10);
    else if (p.mutation === MUTATION.Rainbow) for (let i = 0; i < 4; i++) particles.sparkle(wx, wy, CRYSTAL_COLORS[i], 4);
  });
  // Roadmap Phase 7: Dig Fever fires with a camera punch down the shaft and a ring of sparks at the
  // miner; it ends with a last fizz. (Its gems fly to the miner like every ore pop, above.)
  bus.on('fever:start', () => {
    if (capture) return;
    const px = ctx.player.renderX;
    const py = ctx.player.renderY + 0.4;
    rig.kick(0, -1, 0.2, 0.4);
    rig.shake(0.14, 0.35);
    particles.ring(px, py, FEVER_GLOW, 2.4, 0.55);
    particles.sparkle(px, py, FEVER_GLOW, 16);
    particles.burst(px, py, FEVER_PALE, 14, 1.6);
  });
  bus.on('fever:end', () => {
    if (!capture) particles.sparkle(ctx.player.renderX, ctx.player.renderY + 0.4, FEVER_PALE, 8);
  });
  bus.on('combo', (p) => {
    const c = p.color >= 0 && p.color < 4 ? CRYSTAL_COLORS[p.color] : 0xffffff;
    particles.sparkle(ctx.player.renderX, ctx.player.renderY + 0.3, c, 5 + Math.min(8, p.step));
  });
  bus.on('heat:cooled', (p) => {
    if (p.by === 'frost') particles.burst(ctx.player.renderX, ctx.player.renderY, 0xbff4ff, 12, 1.2);
  });
  bus.on('void:float', (p) => particles.burst(p.x + 0.5, -(p.y + 1), 0x8a86a8, 3, 0.4));
  bus.on('phase:blocked', (p) => particles.sparkle(p.x + 0.5, -(p.y + 0.5), 0x7fdcff, 5));
  bus.on('rumble:start', (p) => rig.shake(0.09, Math.max(0.5, p.warnS)));
  bus.on('cavein', () => {
    rig.shake(0.5, 0.9);
    particles.burst(ctx.player.renderX, ctx.player.renderY + 1.2, 0x8f6a48, 22, 1.3);
  });
  bus.on('gerald:snore', (p) => {
    if (rig.centerRow > G.cavernTopRow - 45) rig.shake(0.05 * Math.max(0.2, Math.min(2, p.strength)), 0.9);
  });
  bus.on('gerald:knock', (p) => {
    if (rig.centerRow > G.knockFromM - 5) rig.shake(0.012 * Math.max(0.2, Math.min(2, p.strength)), 0.15);
  });
  bus.on('wendy:start', (p) => {
    wendyActive = true;
    wendyY = p.y;
    wendyDur = p.durationS > 0 ? p.durationS : B.events.wendyDurationS;
    wendyT0 = realTime;
    wendyFocused = false;
    wendyLeft = wendyDur + 2;
    rig.shake(0.03, Math.min(3, wendyDur));
  });
  bus.on('wendy:end', () => {
    wendyActive = false;
    wendyLeft = Math.min(wendyLeft, 2);
  });
  bus.on('event:start', (p) => {
    eventKind = p.kind;
  });
  bus.on('event:end', () => {
    eventKind = null;
  });
  bus.on('rebirth:done', () => rig.snap());

  // ---- per-frame pieces ----
  function updateLights(dt: number): void {
    let n = 0;
    const seen = ctx.state.rooms;
    // Gerald's cavern: dim glow until he has been seen, fully lit after (and in the hero shot).
    const cavTarget = capture || ctx.state.geraldSeen ? 1 : 0.4;
    cavernStr += (cavTarget - cavernStr) * (1 - Math.exp(-2 * dt));
    setLight(n++, -12, -(G.cavernTopRow + G.cavernRows), FIELD_COLS + 12, -G.cavernTopRow, cavernStr);
    for (let i = 0; i < rooms.length && n < MAX_LIGHTS - 1; i++) {
      const r = rooms[i];
      const id = r.roomId;
      if (id < 0 || id >= roomLight.length || !seen || !seen[id]) continue;
      if (roomLight[id] < 1) roomLight[id] = Math.min(1, roomLight[id] + dt * 1.4);
      setLight(n++, r.x0, -(r.y0 + r.h), r.x0 + r.w, -r.y0, roomLight[id] * 0.95);
    }
    // Wendy's tunnel row lights up while she passes (and fades out after).
    if (wendyLeft > 0) wendyLeft -= dt;
    const wTarget = wendyLeft > 0 ? 0.85 : 0;
    wendyStr += (wTarget - wendyStr) * (1 - Math.exp(-3 * dt));
    if (wendyStr > 0.01 && n < MAX_LIGHTS) setLight(n++, -2, -(wendyY + B.events.wendyTunnelRows), FIELD_COLS + 2, -wendyY, wendyStr);
    uniforms.uLightCount.value = n;
  }

  function updateWendyFocus(): void {
    if (!wendyActive || wendyFocused || capture) return;
    let t = (realTime - wendyT0) / wendyDur;
    const w = ctx.events.wendy();
    if (w) t = w.t;
    // She crosses the whole field left to right; frame her while she passes your lane.
    if (t >= 0.14) {
      wendyFocused = true;
      // Short pan only when she passes just below an underground miner (not from the lawn or a lift).
      const p = ctx.player;
      const rowsBelow = wendyY - p.y;
      if (p.atSurface || p.lift.state !== 'none' || rowsBelow < 0 || rowsBelow > B.events.wendyPanMaxRows) return;
      rig.focus(ctx.player.renderX, -(wendyY + 1), Math.max(1.5, (0.68 - t) * wendyDur), 1.1);
    }
  }

  function updateAmbientAndTint(dt: number): void {
    eventPoll -= dt;
    if (eventPoll <= 0) {
      eventPoll = 1;
      const a = ctx.events.active();
      eventKind = a ? a.kind : null;
      refreshCrewColors();
      checkRivalSeams();
      syncLode();
      if (ctx.state.templeSolved) contents.setChimeLit(CHIME_ALL_LIT);
    }
    const warning = ctx.hazard.state === 'warning';
    let mode: AmbientKind = 'none';
    if (!capture) {
      if (warning) mode = 'dust';
      else if (externalAmbient !== 'none') mode = externalAmbient;
      else if (eventKind === 'goldRush') mode = 'gold';
      else if (eventKind === 'crystalRain') mode = 'crystal';
    }
    if (particles.ambientMode !== mode) particles.ambient(mode);
    rig.shakeHold = capture ? 0 : Math.max(warning ? 0.06 : 0, fxRumble * 0.1);

    const tint = fxTint !== 'none' ? fxTint : eventKind === 'goldRush' ? 'gold' : eventKind === 'crystalRain' ? 'crystal' : 'none';
    tintTarget.copy(tint === 'gold' ? WARM : tint === 'crystal' ? COOL : WHITE);
    const k = 1 - Math.exp(-2.5 * dt);
    uniforms.uTint.value.lerp(tintTarget, k);
    sun.color.lerp(tint === 'gold' ? SUN_WARM : WHITE, k);
  }

  function updateLamp(dt: number): void {
    const p = ctx.player;
    let target = ctx.economy.lampRadius() + ctx.mechanics.lampBonus();
    if (!Number.isFinite(target) || target <= 0) target = 3;
    // Hero shot (QA R1-20): a lamp pool around the miner so the ore and crystals around it glint
    // in the dimmer rock (glints only show outside the lamp); Gerald is lit by his cavern light.
    if (capture) target = CAPTURE_LAMP_RADIUS;
    else if (debugLampR > 0) target = debugLampR; // __dh.void(): look around the Void
    lamp.radius += (target - lamp.radius) * (1 - Math.exp(-5 * dt));
    // Hero shot: light the framed cutaway, not wherever the miner happens to stand.
    lamp.x = p.renderX;
    lamp.y = p.renderY;
    uniforms.uLampPos.value.set(lamp.x, lamp.y);
    uniforms.uLampRadius.value = lamp.radius;
    const heat = Math.max(ctx.mechanics.heat01(), fxHeat);
    heatSmooth += (Math.min(1, Math.max(0, heat)) - heatSmooth) * (1 - Math.exp(-3 * dt));
    uniforms.uHeat.value = capture ? 0 : heatSmooth * 0.85;
  }

  function updatePalette(dt: number, surfaceVisible: boolean): void {
    const row = Math.max(0, rig.centerRow);
    const layer = layerOfRow(Math.floor(row));
    const k = 1 - Math.exp(-2 * dt);
    let ml = LAYER_PALETTES[layer].minLight;
    if (capture) ml = Math.max(ml, CAPTURE_MIN_LIGHT);
    minLight += (ml - minLight) * k;
    uniforms.uMinLight.value = minLight;
    if (surfaceVisible) bgTarget.copy(SKY_CLEAR);
    else bgTarget.setRGB(LIN_BG[layer * 3], LIN_BG[layer * 3 + 1], LIN_BG[layer * 3 + 2]);
    bg.lerp(bgTarget, surfaceVisible ? 1 : k);
    ambTarget.setRGB(LIN_AMBIENT[layer * 3], LIN_AMBIENT[layer * 3 + 1], LIN_AMBIENT[layer * 3 + 2]);
    amb.lerp(ambTarget, k);
    ambientLight.color.copy(amb);
    if (gl) gl.setClearColor(bg, 1);
  }

  const buildCavern = (): void => {
    if (!cavernGeo) cavernGeo = buildCavernGeometry(G.cavernTopRow, G.cavernRows, geraldKeepOut(G.cavernTopRow, G.cavernRows));
  };

  function updateCavern(): void {
    const mid = G.cavernTopRow + G.cavernRows * 0.5;
    const near = Math.abs(rig.centerRow - mid) < rig.viewRows * 2 + G.cavernRows;
    // QA R1-11: build the shell in idle time long before the reveal, not in the frame it appears.
    if (!cavernGeo && !cavernQueued && rig.centerRow > G.cavernTopRow - CAVERN_PREBUILD_ROWS) {
      cavernQueued = true;
      jobs.add(buildCavern);
    }
    if (near && !cavern) {
      buildCavern(); // teleports (debug, hero shot) can arrive before the idle build ran
      cavern = new Mesh(cavernGeo as BufferGeometry, terrainMat);
      cavern.name = 'gerald-cavern';
      cavern.matrixAutoUpdate = false;
      scene.add(cavern);
    }
    if (cavern) cavern.visible = near;
  }

  /**
   * QA R1-11: compile every GPU program the session will need at the first frame (behind the
   * loading screen) instead of the first time each kind of object shows up. Everything already in
   * the scene is covered by renderer.compile (it walks invisible objects too); the warm group adds
   * the variants that only appear later: instanced lit meshes (pets) and instanced lit meshes with
   * per-instance colour (Wendy, rival lifts). Gerald and room props use the plain lit program.
   */
  function warmPrograms(): void {
    warmed = true;
    if (!gl) return;
    if (!warmGroup) {
      const geo = warmGeometry();
      const lit = createLitMaterial(uniforms);
      const im = new InstancedMesh(geo, lit, 1);
      const imc = new InstancedMesh(geo, lit, 1);
      imc.setColorAt(0, WHITE);
      warmGroup = new Group();
      warmGroup.name = 'program-warmup';
      warmGroup.visible = false;
      warmGroup.add(im, imc);
      // Roadmap Phase 3 perf: the Void's starfield terrain program (its chunks appear only past
      // 1,014 m), unless software WebGL leaves the Void on the plain terrain program.
      if (!softwareGl) warmGroup.add(new Mesh(geo, terrainSkyMat));
    }
    scene.add(warmGroup);
    try {
      gl.compile(scene, rig.camera);
    } catch (err) {
      console.warn('[render] program warm-up failed', err);
    }
    scene.remove(warmGroup);
  }

  function updateDpr(frameMs: number, dt: number): void {
    emaFrame += (frameMs - emaFrame) * 0.1;
    if (dprDropped) return;
    if (emaFrame > B.perf.dprDropFrameMs) slowS += dt;
    else slowS = 0;
    if (slowS >= B.perf.dprDropAfterS) {
      dprDropped = true;
      if (dpr > 1) {
        dpr = 1;
        applySize();
      }
      // Slow frames: the starfield drops its far layer and a nebula octave, the debris thins out.
      // Lead (Phase 3 perf): also at DPR 1 already (software WebGL, small screens), where there
      // is no resolution left to drop.
      uniforms.uSkyLod.value = 0;
      voidDebris.share = VA.debris.lowDprShare;
    }
  }

  function frame(frameMs: number): void {
    const dt = Math.min(0.1, Math.max(0, frameMs / 1000));
    realTime += dt;
    if (resizePending) applySize();
    updateDpr(frameMs, dt);
    chunks.setSeed(ctx.world.seed);
    jobs.tick();

    const p = ctx.player;
    // Impact hold (render only): particles and camera crawl for a few frames after a heavy break.
    // The simulation, clock and loop never see it.
    let fxDt = dt;
    if (holdLeft > 0) {
      holdLeft = Math.max(0, holdLeft - dt);
      fxDt = dt * HOLD_DT_SCALE;
    }
    camIn.px = p.renderX;
    camIn.py = p.renderY;
    camIn.dt = fxDt;
    camIn.realTime = realTime;
    // Hero shot (QA R1-20): from just above the staged miner down to Gerald's chin (when the miner
    // is staged near the cavern roof, as main.ts does; otherwise the rig's default framing).
    if (capture) {
      const top = p.renderY + CAPTURE_HEADROOM;
      if (top < -(G.cavernTopRow - CAPTURE_STAGE_ROWS) && top > -G.cavernTopRow) {
        rig.frameCapture(SPAWN_X + 0.5, top, -(G.cavernTopRow + G.cavernRows) + CAPTURE_CHIN_ABOVE_FLOOR);
      }
    }
    updateWendyFocus();
    rig.update(camIn);
    updateViewInset(dt);
    // [P4-H frame]
    // Lane H: hatch stage animation and camera hold (applies from the next rig update), the
    // pedestal's own egg, and the portraits' start. A few dozen number writes; zero alloc.
    showcase.frame(dt, gl, warmed, particles, surface, uniforms.uMotion.value < 0.5 || capture);
    // [P4-F frame]
    // Lane F: finds on screen get a model mesh from the pool (the rest none), and their peek (static
    // with reduced motion and in the hero shot). A few comparisons and a matrix per find; zero alloc.
    contents.finds.update(realTime, rig.tx, rig.ty, rig.viewCols * 0.5, rig.viewRows * 0.5, uniforms.uMotion.value > 0.5 && !capture, capture ? null : p.digTarget);
    const centerRow = rig.centerRow;
    const surfaceVisible = centerRow - rig.viewRows * 0.5 < 7;

    const c0 = now();
    chunks.update(centerRow, rig.viewRows);
    const c1 = now();
    contents.refresh(chunks.active, chunks.contentVersion, chunks.opts.mesh.seed);
    // QA R3-02: parts of the scene-update JS for the perf probe (block:broken frames).
    timings.chunksMs = c1 - c0;
    timings.contentsMs = now() - c1;

    updateLamp(dt);
    updateLights(dt);
    updateAmbientAndTint(dt);
    updatePalette(dt, surfaceVisible);
    updateCavern();

    if (capture) crack.hide();
    else {
      const nd = typeof p.damaged === 'function' ? p.damaged(damagedCells) : 0;
      // Temple chimes never break (their HP only paces the digger's retries), so their remembered
      // damage would cycle through crack stages: no cracks on them. Compacts in place, zero alloc.
      let nk = 0;
      for (let i = 0; i < nd && i < damagedCells.length; i++) {
        const c = damagedCells[i];
        if (chunks.specialAt(c.x, c.y) === SPECIAL.Chime) continue;
        if (nk !== i) {
          damagedCells[i] = damagedCells[nk];
          damagedCells[nk] = c;
        }
        nk++;
      }
      const dt0 = p.digTarget;
      crack.update(dt0 && chunks.specialAt(dt0.x, dt0.y) === SPECIAL.Chime ? null : dt0, damagedCells, nk);
      // Laser tiers: a glowing scorch on the face being cut, brightening with dig progress.
      const tgt = p.digTarget;
      const tier = ctx.state.tool.tier;
      if (tgt && hitStyle(tier) === 2) {
        const c = contactPoint(tgt.x, tgt.y, p.x, p.y, scorchContact);
        particles.scorch(c.x, c.y, 0.25 + 0.75 * tgt.progress, LASER_SCORCH[tier >= 7 ? 1 : 0]);
      }
    }
    lift.update(p.lift, p.renderX, dt, surfaceVisible, centerRow);
    const win = rig.viewRows * B.perf.chunkScreensAround;
    blobs.update(ctx.state.pickups ?? EMPTY, ctx.mechanics.fuses ?? EMPTY, centerRow - win, centerRow + win, realTime);
    surface.update(realTime, surfaceVisible);

    // Worm Boost: green trail behind the miner.
    if (ctx.mechanics.wormBoostLeft() > 0 && !capture) {
      trailAcc += dt;
      while (trailAcc >= 0.04) {
        trailAcc -= 0.04;
        particles.trail(p.renderX, p.renderY - 0.15, 0x7dff5a);
      }
    } else trailAcc = 0;
    const v = particles.view;
    v.cx = rig.tx;
    v.cy = rig.ty;
    v.halfW = rig.viewCols * 0.5;
    v.halfH = rig.viewRows * 0.5;
    particles.home(p.renderX, p.renderY + 0.1);
    const p0 = now();
    // Roadmap Phase 3: debris drifts below Gerald's cavern; the beacon follows the geode. Both are
    // written into the particle meshes by particles.update (extras).
    voidDebris.update(fxDt, v, lamp.x, lamp.y, lamp.radius, !capture && centerRow >= voidSkyRow - DEBRIS_FROM_ROWS_ABOVE_FLOOR);
    lodeBeacon.update(dt, ctx.clock.now(), v, capture ? null : particles);
    catchFx.update(fxDt, ctx.clock.gameS, ctx.rideCatch ?? null, lift.x, lift.y, lift.z);
    particles.update(fxDt);
    timings.particlesMs = now() - p0;

    uniforms.uTime.value = ctx.clock.gameS;
    uniforms.uRealTime.value = realTime;
  }

  // ---- Roadmap Phase 3 (lane V) debug: __dh.void / voidPreview / voidFx (voiddebug.ts) ----
  const voidTarget: VoidDebugTarget = {
    cellFx,
    lodeBeacon,
    debugLamp(radius: number): void {
      debugLampR = Number.isFinite(radius) && radius > 0 ? radius : 0;
    },
    previewCell(x: number, y: number, special: number, aux = -1): void {
      let k = 0;
      while (k < pv.n && (pv.x[k] !== x || pv.y[k] !== y)) k++;
      if (k >= PREVIEW_CAP) return;
      if (k === pv.n) pv.n++;
      pv.x[k] = x;
      pv.y[k] = y;
      pv.sp[k] = special;
      pv.aux[k] = aux;
      if (special === SPECIAL.MotherLode) previewLode = true;
      chunks.cellChanged(x, y);
    },
    clearPreview(): void {
      const n = pv.n;
      pv.n = 0;
      previewLode = false;
      for (let k = 0; k < n; k++) chunks.cellChanged(pv.x[k], pv.y[k]);
    },
  };
  const voidDebug = createVoidDebug(ctx, voidTarget);

  const api: RenderApi & { readonly internals: RenderInternals } = {
    scene,
    camera: rig.camera,
    particles: publicParticles,
    lamp,
    internals: {
      chunks,
      rig,
      particles,
      contents,
      jobs,
      cavernReady: () => cavernGeo !== null,
      programs: () => (gl ? gl.info.programs?.length ?? 0 : 0),
      crack,
      holdLeft: () => holdLeft,
      voidDebris,
      lodeBeacon,
      cellFx,
      debugLamp: voidTarget.debugLamp,
      previewCell: voidTarget.previewCell,
      clearPreview: voidTarget.clearPreview,
      setReducedMotion,
      voidDebug,
    },

    init(canvas: HTMLCanvasElement): void {
      canvasEl = canvas;
      const deviceDpr = typeof devicePixelRatio === 'number' && devicePixelRatio > 0 ? devicePixelRatio : 1;
      dpr = Math.min(deviceDpr, B.perf.dprMax);
      try {
        gl = new WebGLRenderer({
          canvas,
          antialias: deviceDpr <= 1,
          alpha: false,
          stencil: false,
          depth: true,
          powerPreference: 'high-performance',
          preserveDrawingBuffer: false,
        });
        gl.shadowMap.enabled = false;
        gl.setClearColor(bg, 1);
        // Lead (Roadmap Phase 3 perf): software WebGL (SwiftShader and the like; Chrome falls back
        // to it on blocklisted GPUs, and headless test browsers use it) runs the starfield on the
        // CPU: the Void fell from ~9 to ~5 fps there, even at the starfield's low detail. On software
        // WebGL the Void's chunks keep the plain terrain material (a dark back wall), and the debris
        // thins as on slow frames.
        if (isSoftwareGl(gl)) {
          softwareGl = true;
          chunks.opts.skyMaterial = undefined;
          voidDebris.share = VA.debris.lowDprShare;
        }
        canvas.addEventListener('webglcontextlost', (e) => e.preventDefault(), false);
      } catch (err) {
        console.error('[render] WebGL unavailable', err);
        gl = null;
      }
      if (typeof addEventListener === 'function') {
        addEventListener('resize', onResize);
        addEventListener('orientationchange', onResize);
      }
      // Roadmap Phase 3: the Void's ambient motion follows the OS reduced-motion setting, live.
      if (typeof matchMedia === 'function') {
        try {
          const mq = matchMedia('(prefers-reduced-motion: reduce)');
          setReducedMotion(!!mq.matches);
          if (typeof mq.addEventListener === 'function') mq.addEventListener('change', (e) => setReducedMotion(e.matches));
        } catch {
          setReducedMotion(false);
        }
      }
      reloadRooms();
      refreshCrewColors();
      syncChimes(0);
      applySize();
      rig.snap();
    },

    render(_alpha: number, frameMs: number): void {
      if (typeof document !== 'undefined' && document.hidden) return;
      const t0 = now();
      frame(frameMs);
      // First frame (systems have added their models by now): compile all programs up front.
      if (!warmed) warmPrograms();
      const t1 = now();
      if (gl) gl.render(scene, rig.camera);
      // QA R2-16: scene-update JS (chunk jobs, contents, particles, camera) vs the three.js call.
      timings.jsMs = t1 - t0;
      timings.drawMs = now() - t1;
    },

    frameTimings: timings,

    resize(): void {
      applySize();
    },

    worldToScreen(wx: number, wy: number, out: { x: number; y: number }): boolean {
      _v.set(wx, wy, 0.5).project(rig.camera);
      out.x = (_v.x * 0.5 + 0.5) * cssW;
      out.y = (-_v.y * 0.5 + 0.5) * cssH;
      if (_v.z < -1 || _v.z > 1) return false;
      return _v.x >= -1 && _v.x <= 1 && _v.y >= -1 && _v.y <= 1;
    },

    screenToCell(px: number, py: number, out: { x: number; y: number }): void {
      const cam = rig.camera;
      _v.set((px / cssW) * 2 - 1, -(py / cssH) * 2 + 1, 0.5).unproject(cam);
      _d.copy(_v).sub(cam.position);
      const dz = _d.z;
      const t = Math.abs(dz) > 1e-6 ? (0.5 - cam.position.z) / dz : 0;
      const hx = cam.position.x + _d.x * t;
      const hy = cam.position.y + _d.y * t;
      out.x = Math.floor(hx);
      out.y = Math.floor(-hy);
    },

    shake(amount: number, durationS: number): void {
      rig.shake(amount, durationS);
    },

    cut(wx: number, wy: number, holdS: number, zoom?: number): void {
      rig.cut(wx, wy, holdS, zoom ?? 1);
    },
    focus(wx: number, wy: number, holdS: number, zoom?: number): void {
      rig.focus(wx, wy, holdS, zoom ?? 1);
    },

    setScreenFx(fx: { heat?: number; rumble?: number; tint?: 'none' | 'gold' | 'crystal' }): void {
      if (fx.heat !== undefined) fxHeat = fx.heat;
      if (fx.rumble !== undefined) fxRumble = fx.rumble;
      if (fx.tint !== undefined) fxTint = fx.tint;
    },

    setViewInset(right: number): void {
      insetTarget = right > 0 && Number.isFinite(right) ? right : 0;
    },

    // Roadmap Phase 4 (lane H): portraits rendered from the models in idle time (showcase.ts).
    petPortrait(species: number): string | null {
      return showcase.petPortrait(species);
    },
    findPortrait(findId: number): string | null {
      return showcase.findPortrait(findId);
    },

    setCaptureMode(on: boolean): void {
      capture = on;
      rig.capture = on;
      rig.snap();
      // Roadmap Phase 3: no floating debris or geode beacon in the hero shot either (at once, no fade).
      lodeBeacon.hidden = on;
      catchFx.hidden = on; // Roadmap Phase 8
      if (on) {
        // No juice in the hero shot: empty pools, no cracks, kick or hold.
        particles.clear();
        crack.hide();
        rig.calm();
        holdLeft = 0;
        voidDebris.level = 0;
        lodeBeacon.vis = 0;
      }
    },

    createLitMaterial(opts?: { emissive?: number; transparent?: boolean }): Material {
      return createLitMaterial(uniforms, opts);
    },

    stats() {
      const info = gl ? gl.info.render : null;
      return { drawCalls: info ? info.calls : 0, triangles: info ? info.triangles : 0, dpr, chunks: chunks.count, lowPower: dprDropped };
    },
  };
  return api;
}
