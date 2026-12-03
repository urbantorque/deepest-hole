/**
 * Roadmap Phase 4 (lane H): portraits of the 16 pet species and the 40 Weird Finds, rendered once
 * from their 3D models (CUT_CORNERS #3) for the DOM (src/ui/portrait.ts swaps them in for the 2D
 * icons). RenderApi.petPortrait / findPortrait read them; 'portraits:ready' fires once after the 16
 * pets and once more after the 40 finds (each time every portrait done so far is available).
 *
 * Never in a frame's hot path: after boot (BALANCE.showcase.portraits.startFrame frames) the cache
 * bakes in idle callbacks. A portrait is two calls (phase 1: build, render, read back; phase 2:
 * pixel pass, PNG), and an idle callback makes a call only while its time left covers
 * max(minSliceMs, the measured average call), so a slow machine spreads a portrait over two
 * callbacks instead of overrunning one; a callback the browser forces after idleTimeoutMs makes
 * exactly one call. Timed into the idle meter (IDLE_JOBS). Without requestIdleCallback (Safari) a
 * short timer between frames stands in. Without WebGL nothing starts and the portraits stay null
 * (the UI keeps its icons).
 *
 * One portrait: the model, turned to a 3/4 view and fitted to the frame, is rendered into a
 * size x supersample square render target (4x MSAA, transparent clear) with the game's
 * vertex-colour lit material (its own lamp uniforms: no lamp darkness, no event tint) under an
 * ambient + sun pair like the game's; the pixels are read back, averaged down to `size` (16 samples
 * a pixel), un-premultiplied, given the UI's dark outline, encoded to sRGB and saved as a PNG data
 * URL. The render target is linear (three.js renders to targets in the working colour space), so
 * the lit program is compiled once more for it (compileAsync first, so a parallel-compile driver
 * never blocks); everything GPU-side is disposed when the last portrait is done.
 *
 * Model geometry is built per portrait and dropped after it (ModelCache.buildPet / find); the hatch
 * stage keeps only the last few pets it showed (ModelCache.pet, about 45 KB each).
 */
import {
  AmbientLight,
  Color,
  DirectionalLight,
  Mesh,
  PerspectiveCamera,
  Scene,
  UnsignedByteType,
  Vector3,
  WebGLRenderTarget,
  type BufferGeometry,
  type Material,
  type WebGLRenderer,
} from 'three';
import { buildPetModel } from '../characters/petModels';
import { GeoBuilder } from '../characters/geo';
import { FINDS } from '../content/finds';
import { buildFindModel } from '../museum/models';
import { SPECIES } from '../pets/species';
import { IDLE_JOBS, idleMeter, idleNow, type IdleDeadlineLike, type IdleScheduler } from './idle';
import { createLampUniforms, createLitMaterial } from './materials';

export type PortraitKind = 'pet' | 'find';

/** Returned by PortraitBaker.bake when the portrait needs one more call (the next phase). */
export const PENDING = 'pending';

/**
 * Renders one portrait: a data URL, null when it failed, or PENDING when it did one phase of the
 * work and wants to be called again for the same portrait (the cache may do that in a later idle
 * callback, so no single callback does a whole portrait on a slow machine).
 */
export interface PortraitBaker {
  bake(kind: PortraitKind, id: number): string | null;
  /** Optional warm-up (the program compile) the cache waits for before the first bake. */
  prepare?(): Promise<void> | null;
  dispose(): void;
}

/** Debug and cost meter (__dh.portraits): one per page, written by the cache. */
export const portraitMeter = {
  pets: 0,
  finds: 0,
  failed: 0,
  /** Bake time: total, longest single portrait (ms, all its phases), longest single phase (ms); idle callbacks used. */
  ms: 0,
  maxMs: 0,
  maxPhaseMs: 0,
  slices: 0,
  /** Data URL characters in total (one byte each in the JS heap). */
  bytes: 0,
  done: false,
  reset(): void {
    this.pets = this.finds = this.failed = this.ms = this.maxMs = this.maxPhaseMs = this.slices = this.bytes = 0;
    this.done = false;
  },
};

/** A cache that gives up after this many failed portraits in a row (a lost context). */
export const MAX_FAILS = 3;
/** Never more than this many bake calls (phases) in one idle callback. */
const MAX_PER_SLICE = 8;
/** Lead (browser pass): with no bake call for this long, the next idle slice makes one anyway. */
const STARVE_MS = 400;

/** requestIdleCallback stand-in: a timer between frames with a fixed budget (Safari). */
export function timerIdle(delayMs = 30, budgetMs = 8): IdleScheduler | null {
  if (typeof setTimeout !== 'function') return null;
  return (fn) => {
    setTimeout(() => {
      const t0 = idleNow();
      fn({ didTimeout: false, timeRemaining: () => Math.max(0, budgetMs - (idleNow() - t0)) });
    }, delayMs);
  };
}

/**
 * The portrait store and its idle-time baking (no GPU here: the baker does that). Jobs run pets
 * 0..petCount-1, then finds 0..findCount-1.
 */
export class PortraitCache {
  readonly pets: (string | null)[];
  readonly finds: (string | null)[];
  private baker: PortraitBaker | null = null;
  private next = 0;
  private fails = 0;
  private queued = false;
  private waiting = false;
  private started = false;
  /** Time spent on the portrait in progress (all its phases so far). */
  private jobMs = 0;
  /** Running average of one bake call (ms): a call starts only when the idle callback has that much left. */
  private avgMs = 0;
  /** Bake calls made so far (the first one includes the GPU program compile: it is not averaged). */
  private calls = 0;
  /** When the last bake call ran (ms, `now`): the starvation guard's clock. */
  private lastBakeAt = -Infinity;
  done = false;

  constructor(
    readonly petCount: number,
    readonly findCount: number,
    private readonly idle: IdleScheduler | null,
    /** 'portraits:ready': after the pets batch and after the last find (or when the cache gives up). */
    private readonly onReady: () => void,
    private readonly minSliceMs = 6,
    /** Clock for the bake timings (tests pass a fake). */
    private readonly now: () => number = idleNow,
  ) {
    this.pets = new Array(petCount).fill(null);
    this.finds = new Array(findCount).fill(null);
  }

  get total(): number {
    return this.petCount + this.findCount;
  }

  get isStarted(): boolean {
    return this.started;
  }

  pet(species: number): string | null {
    return this.pets[species] ?? null;
  }

  find(id: number): string | null {
    return this.finds[id] ?? null;
  }

  /** Begin baking with `baker` (once). Waits for baker.prepare() when it returns a promise. */
  start(baker: PortraitBaker): void {
    if (this.started) return;
    this.started = true;
    this.baker = baker;
    portraitMeter.reset();
    if (this.total === 0 || !this.idle) {
      this.finish();
      return;
    }
    let p: Promise<void> | null = null;
    try {
      p = baker.prepare ? baker.prepare() : null;
    } catch {
      p = null;
    }
    if (p) {
      this.waiting = true;
      p.then(
        () => this.go(),
        () => this.go(),
      );
    } else this.kick();
  }

  private go(): void {
    this.waiting = false;
    this.kick();
  }

  private kick(): void {
    if (this.queued || this.waiting || this.done || !this.idle) return;
    this.queued = true;
    this.idle(this.run);
  }

  /** Idle time a bake call needs: minSliceMs, or more once calls have been measured slower. */
  get needMs(): number {
    return Math.max(this.minSliceMs, this.avgMs);
  }

  private readonly run = (d: IdleDeadlineLike): void => {
    this.queued = false;
    if (this.done) return;
    // Lead (browser pass): idle slices between 60 fps frames are often shorter than a call, and
    // every re-kick restarted the browser's idle timeout, so the bake stalled after one portrait.
    // A call now goes ahead in the next slice once none has run for STARVE_MS.
    const starving = this.now() - this.lastBakeAt > STARVE_MS;
    if (!d.didTimeout && !starving && d.timeRemaining() < this.needMs) {
      this.kick(); // too little idle time: wait for a better one (or the starvation guard)
      return;
    }
    const t0 = this.now();
    let n = 0;
    do {
      this.bakeOne();
      n++;
    } while (!this.done && n < MAX_PER_SLICE && d.timeRemaining() >= this.needMs);
    portraitMeter.slices++;
    idleMeter.record(IDLE_JOBS, this.now() - t0);
    this.kick();
  };

  /** One bake call for the next portrait (a whole portrait, or one phase of it). Tests and the idle slice. */
  bakeOne(): void {
    if (this.done || !this.baker) return;
    const job = this.next;
    const isPet = job < this.petCount;
    const id = isPet ? job : job - this.petCount;
    const t0 = this.now();
    let url: string | null = null;
    try {
      url = this.baker.bake(isPet ? 'pet' : 'find', id);
    } catch (err) {
      console.warn('[render] portrait failed', err);
      url = null;
    }
    const ms = this.now() - t0;
    this.lastBakeAt = t0 + ms;
    // The first call compiles the portrait program (tens of ms): averaging it in would make every
    // later call wait for an idle slice that long.
    if (this.calls++ > 0) this.avgMs = this.avgMs > 0 ? this.avgMs + (ms - this.avgMs) * 0.3 : ms;
    portraitMeter.ms += ms;
    this.jobMs += ms;
    if (ms > portraitMeter.maxPhaseMs) portraitMeter.maxPhaseMs = ms;
    if (url === PENDING) return; // the same portrait again next call
    this.next++;
    if (this.jobMs > portraitMeter.maxMs) portraitMeter.maxMs = this.jobMs;
    this.jobMs = 0;
    if (url) {
      this.fails = 0;
      if (isPet) {
        this.pets[id] = url;
        portraitMeter.pets++;
      } else {
        this.finds[id] = url;
        portraitMeter.finds++;
      }
      portraitMeter.bytes += url.length;
    } else {
      this.fails++;
      portraitMeter.failed++;
    }
    const batchEnd = this.next === this.petCount || this.next >= this.total;
    if (this.fails >= MAX_FAILS) {
      this.finish();
      this.onReady();
      return;
    }
    if (this.next >= this.total) this.finish();
    if (batchEnd) this.onReady();
  }

  private finish(): void {
    if (this.done) return;
    this.done = true;
    portraitMeter.done = true;
    const b = this.baker;
    this.baker = null;
    if (b) {
      try {
        b.dispose();
      } catch {
        /* best effort */
      }
    }
  }
}

/** Pet geometries built once and kept (portraits, then the hatch stage). Build time only. */
export class ModelCache {
  /** The pets the hatch stage showed last, newest last (older ones are disposed). */
  private readonly kept: { species: number; geo: BufferGeometry }[] = [];

  constructor(readonly keep = 3) {}

  /** A pet's geometry for the hatch stage: built on first use; the last `keep` stay built. */
  pet(species: number): BufferGeometry | null {
    for (let i = 0; i < this.kept.length; i++) {
      const k = this.kept[i];
      if (k.species !== species) continue;
      this.kept.splice(i, 1);
      this.kept.push(k);
      return k.geo;
    }
    const geo = this.buildPet(species);
    if (!geo) return null;
    this.kept.push({ species, geo });
    while (this.kept.length > this.keep) (this.kept.shift() as { geo: BufferGeometry }).geo.dispose();
    return geo;
  }

  /** A pet species' model standing at the origin, facing +x (a new geometry: the caller disposes it). */
  buildPet(species: number): BufferGeometry | null {
    const def = SPECIES[species];
    if (!def) return null;
    const g = buildPetModel(def);
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }

  /** Pets kept built right now (tests). */
  get keptCount(): number {
    return this.kept.length;
  }

  /** A Weird Find's model standing at the origin (a new geometry: the caller disposes it). */
  find(id: number): BufferGeometry | null {
    const def = FINDS[id];
    if (!def) return null;
    const b = new GeoBuilder();
    buildFindModel(b, def.icon, def.tier, 0, 0, 0, 1);
    return b.build();
  }
}

// ---- framing (pure, tested) -----------------------------------------------------------------

/** Turn of the model about y (rad): pets face +x, finds face the camera (+z). */
export const PET_YAW = -0.72;
export const FIND_YAW = 0.42;
/** Camera elevation above the model (rad) and vertical field of view (deg). */
export const PORTRAIT_PITCH = 0.32;
export const PORTRAIT_FOV = 22;
/** Share of the frame the model may fill (the rest is room for the outline). */
export const PORTRAIT_FILL = 0.86;

export interface PortraitFrame {
  /** Look-at point (world) and camera distance from it along the view direction. */
  cx: number;
  cy: number;
  cz: number;
  dist: number;
}

/**
 * Fit the camera to positions `pos` (xyz triples) turned by `yaw` about y: the camera looks at the
 * model from `pitch` above, at a distance where every vertex is inside the square frame scaled by
 * `fill`, centred on the projected extent (two passes). Writes `out`.
 */
export function fitPortrait(pos: ArrayLike<number>, yaw: number, pitch: number, fovDeg: number, fill: number, out: PortraitFrame): PortraitFrame {
  const cy0 = Math.cos(yaw);
  const sy0 = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const tan = Math.tan((fovDeg * Math.PI) / 360) * fill;
  const n = Math.floor(pos.length / 3);
  // Pass 0: the turned model's box centre.
  let x0 = Infinity;
  let y0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  let z1 = -Infinity;
  for (let i = 0; i < n; i++) {
    const px = pos[i * 3];
    const py = pos[i * 3 + 1];
    const pz = pos[i * 3 + 2];
    const x = px * cy0 + pz * sy0;
    const z = -px * sy0 + pz * cy0;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (py < y0) y0 = py;
    if (py > y1) y1 = py;
    if (z < z0) z0 = z;
    if (z > z1) z1 = z;
  }
  if (n === 0) {
    out.cx = out.cy = out.cz = 0;
    out.dist = 1;
    return out;
  }
  let cx = (x0 + x1) * 0.5;
  let cyy = (y0 + y1) * 0.5;
  let cz = (z0 + z1) * 0.5;
  let dist = 0;
  for (let pass = 0; pass < 2; pass++) {
    // Camera axes: right (1,0,0), up (0,cp,-sp), toward the camera (0,sp,cp).
    dist = 1e-3;
    for (let i = 0; i < n; i++) {
      const px = pos[i * 3];
      const py = pos[i * 3 + 1];
      const pz = pos[i * 3 + 2];
      const rx = px * cy0 + pz * sy0 - cx;
      const ry = py - cyy;
      const rz = -px * sy0 + pz * cy0 - cz;
      const xc = rx;
      const yc = ry * cp - rz * sp;
      const zc = ry * sp + rz * cp;
      const d = zc + Math.max(Math.abs(xc), Math.abs(yc)) / tan;
      if (d > dist) dist = d;
    }
    if (pass === 1) break;
    // Re-centre on the projected extent at that distance.
    let u0 = Infinity;
    let u1 = -Infinity;
    let v0 = Infinity;
    let v1 = -Infinity;
    for (let i = 0; i < n; i++) {
      const px = pos[i * 3];
      const py = pos[i * 3 + 1];
      const pz = pos[i * 3 + 2];
      const rx = px * cy0 + pz * sy0 - cx;
      const ry = py - cyy;
      const rz = -px * sy0 + pz * cy0 - cz;
      const yc = ry * cp - rz * sp;
      const zc = ry * sp + rz * cp;
      const depth = Math.max(1e-3, dist - zc);
      const u = rx / depth;
      const v = yc / depth;
      if (u < u0) u0 = u;
      if (u > u1) u1 = u;
      if (v < v0) v0 = v;
      if (v > v1) v1 = v;
    }
    const du = (u0 + u1) * 0.5 * dist;
    const dv = (v0 + v1) * 0.5 * dist;
    cx += du;
    cyy += dv * cp;
    cz -= dv * sp;
  }
  out.cx = cx;
  out.cy = cyy;
  out.cz = cz;
  out.dist = dist;
  return out;
}

// ---- pixels (pure, tested) ------------------------------------------------------------------

/** Linear [0,1] (LUT index / (LUT_N - 1)) to an sRGB byte. */
const LUT_N = 4096;
let LIN_TO_SRGB: Uint8Array | null = null;
function linToSrgb(): Uint8Array {
  if (LIN_TO_SRGB) return LIN_TO_SRGB;
  const t = new Uint8Array(LUT_N);
  for (let i = 0; i < LUT_N; i++) {
    const l = i / (LUT_N - 1);
    const s = l <= 0.0031308 ? l * 12.92 : 1.055 * Math.pow(l, 1 / 2.4) - 0.055;
    t[i] = Math.max(0, Math.min(255, Math.round(s * 255)));
  }
  LIN_TO_SRGB = t;
  return t;
}

function srgbToLin(b: number): number {
  const s = b / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

/** The UI's outline colour (styles.ts --edge, #120b07). */
export const OUTLINE_SRGB = [0x12, 0x0b, 0x07] as const;

/**
 * Turn a read-back render target (`src`, S x S RGBA bytes, bottom row first, linear and
 * premultiplied: opaque models over a transparent clear) into `size` x `size` straight-alpha sRGB
 * bytes, top row first (`dst`, ImageData layout): each output pixel averages ss x ss source pixels
 * (S = size x ss), then an outline of `outlinePx` (anti-aliased) is laid under the model.
 * `work` holds 4 x size x size floats (reused between calls).
 */
export function finishPixels(src: Uint8Array, size: number, ss: number, outlinePx: number, dst: Uint8ClampedArray | Uint8Array, work: Float32Array): void {
  const S = size * ss;
  const n = size * size;
  const lut = linToSrgb();
  const A = work.subarray(0, n);
  const R = work.subarray(n, n * 2);
  const G = work.subarray(n * 2, n * 3);
  const B = work.subarray(n * 3, n * 4);
  const norm = 1 / (ss * ss * 255);
  for (let oy = 0; oy < size; oy++) {
    for (let ox = 0; ox < size; ox++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let j = 0; j < ss; j++) {
        const row = S - 1 - (oy * ss + j);
        let idx = (row * S + ox * ss) * 4;
        for (let i = 0; i < ss; i++, idx += 4) {
          r += src[idx];
          g += src[idx + 1];
          b += src[idx + 2];
          a += src[idx + 3];
        }
      }
      const o = oy * size + ox;
      A[o] = a * norm;
      // Straight (un-premultiplied) linear colour.
      R[o] = a > 0 ? Math.min(1, r / a) : 0;
      G[o] = a > 0 ? Math.min(1, g / a) : 0;
      B[o] = a > 0 ? Math.min(1, b / a) : 0;
    }
  }
  const er = srgbToLin(OUTLINE_SRGB[0]);
  const eg = srgbToLin(OUTLINE_SRGB[1]);
  const eb = srgbToLin(OUTLINE_SRGB[2]);
  const rad = Math.max(0, outlinePx);
  const taps = outlineTaps(rad);
  const nt = taps.length / 3;
  for (let oy = 0; oy < size; oy++) {
    for (let ox = 0; ox < size; ox++) {
      const o = oy * size + ox;
      const a = A[o];
      // Outline: the nearest model pixel's alpha, faded over the last pixel of the radius.
      let ol = 0;
      if (nt > 0 && a < 0.999) {
        for (let k = 0; k < nt; k++) {
          const x = ox + taps[k * 3];
          const y = oy + taps[k * 3 + 1];
          if (x < 0 || x >= size || y < 0 || y >= size) continue;
          const v = A[y * size + x] * taps[k * 3 + 2];
          if (v > ol) ol = v;
        }
      }
      const under = ol * (1 - a);
      const fa = a + under;
      const p = o * 4;
      if (fa <= 0) {
        dst[p] = dst[p + 1] = dst[p + 2] = dst[p + 3] = 0;
        continue;
      }
      const lr = (R[o] * a + er * under) / fa;
      const lg = (G[o] * a + eg * under) / fa;
      const lb = (B[o] * a + eb * under) / fa;
      dst[p] = lut[Math.min(LUT_N - 1, Math.round(lr * (LUT_N - 1)))];
      dst[p + 1] = lut[Math.min(LUT_N - 1, Math.round(lg * (LUT_N - 1)))];
      dst[p + 2] = lut[Math.min(LUT_N - 1, Math.round(lb * (LUT_N - 1)))];
      dst[p + 3] = Math.max(0, Math.min(255, Math.round(fa * 255)));
    }
  }
}

/** Outline taps for a radius: (dx, dy, weight) triples, weight fading to 0 over the radius's last pixel. */
const TAPS = new Map<number, Float32Array>();
function outlineTaps(rad: number): Float32Array {
  let t = TAPS.get(rad);
  if (t) return t;
  const out: number[] = [];
  const reach = rad > 0 ? Math.ceil(rad + 1) : 0;
  for (let dy = -reach; dy <= reach; dy++)
    for (let dx = -reach; dx <= reach; dx++) {
      const f = rad + 1 - Math.sqrt(dx * dx + dy * dy);
      if (rad > 0 && f > 0) out.push(dx, dy, f < 1 ? f : 1);
    }
  t = new Float32Array(out);
  TAPS.set(rad, t);
  return t;
}

/** True when any pixel has some alpha (a lost context reads back all zeros). */
export function anyAlpha(px: Uint8Array): boolean {
  for (let i = 3; i < px.length; i += 4) if (px[i] > 0) return true;
  return false;
}

// ---- the GPU baker ----------------------------------------------------------------------------

export interface GpuBakerOptions {
  size: number;
  supersample: number;
  outlinePx: number;
}

/**
 * The WebGL portrait baker (null when no 2D canvas can encode). Lights: the game's ambient + sun
 * intensities (renderer.ts), the sun from the camera's upper left like the lawn's.
 */
export function createGpuBaker(gl: WebGLRenderer, doc: Document, models: ModelCache, opts: GpuBakerOptions): PortraitBaker | null {
  const size = Math.max(16, Math.floor(opts.size));
  const ss = Math.max(1, Math.floor(opts.supersample));
  const S = size * ss;
  const canvas = doc.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const c2d = canvas.getContext('2d');
  if (!c2d || typeof canvas.toDataURL !== 'function') return null;
  const img = c2d.createImageData(size, size);
  const px = new Uint8Array(S * S * 4);
  const work = new Float32Array(size * size * 4);

  // Own lamp uniforms: no lamp darkness (huge lamp, full light everywhere), no tint or heat.
  const u = createLampUniforms();
  u.uLampRadius.value = 1e5;
  u.uMinLight.value = 1;
  u.uDayY.value = -1e5;
  const mat: Material = createLitMaterial(u);
  const scene = new Scene();
  scene.name = 'portraits';
  const PI = Math.PI;
  const amb = new AmbientLight(0xffffff, 0.56 * PI);
  const sun = new DirectionalLight(0xffffff, 0.8 * PI);
  scene.add(amb, sun);
  const mesh = new Mesh(undefined, mat);
  mesh.frustumCulled = false;
  scene.add(mesh);
  const cam = new PerspectiveCamera(PORTRAIT_FOV, 1, 0.01, 100);
  const rt = new WebGLRenderTarget(S, S, { samples: 4, type: UnsignedByteType, depthBuffer: true });
  rt.texture.generateMipmaps = false;
  const frame: PortraitFrame = { cx: 0, cy: 0, cz: 0, dist: 1 };
  /** The portrait whose pixels are read back and wait for phase 2 (null = none). */
  let readKind: PortraitKind | null = null;
  let readId = -1;
  const prevClear = new Color();
  const dir = new Vector3();

  function aim(geo: BufferGeometry, yaw: number): void {
    mesh.geometry = geo;
    mesh.rotation.set(0, yaw, 0);
    mesh.updateMatrixWorld(true);
    const pos = geo.getAttribute('position').array as ArrayLike<number>;
    fitPortrait(pos, yaw, PORTRAIT_PITCH, PORTRAIT_FOV, PORTRAIT_FILL, frame);
    const cp = Math.cos(PORTRAIT_PITCH);
    const sp = Math.sin(PORTRAIT_PITCH);
    cam.position.set(frame.cx, frame.cy + sp * frame.dist, frame.cz + cp * frame.dist);
    cam.near = Math.max(0.005, frame.dist * 0.05);
    cam.far = frame.dist * 4 + 2;
    cam.updateProjectionMatrix();
    cam.lookAt(frame.cx, frame.cy, frame.cz);
    cam.updateMatrixWorld(true);
    // Sun from the camera's upper left and a little in front (camera space -0.45, 0.75, 0.5).
    dir.set(-0.45, 0.75, 0.5).applyQuaternion(cam.quaternion);
    sun.position.copy(dir);
    sun.updateMatrixWorld(true);
  }

  function renderTo(): boolean {
    const prevRt = gl.getRenderTarget();
    const prevAlpha = gl.getClearAlpha();
    gl.getClearColor(prevClear);
    try {
      gl.setRenderTarget(rt);
      gl.setClearColor(0x000000, 0);
      gl.clear(true, true, false);
      gl.render(scene, cam);
      gl.readRenderTargetPixels(rt, 0, 0, S, S, px);
    } finally {
      gl.setRenderTarget(prevRt);
      gl.setClearColor(prevClear, prevAlpha);
    }
    return anyAlpha(px);
  }

  return {
    prepare(): Promise<void> | null {
      const g = models.buildPet(0);
      if (!g) return null;
      if (typeof gl.compileAsync !== 'function') {
        g.dispose();
        return null;
      }
      aim(g, PET_YAW);
      const prevRt = gl.getRenderTarget();
      let p: Promise<unknown>;
      try {
        gl.setRenderTarget(rt);
        p = gl.compileAsync(scene, cam);
      } finally {
        gl.setRenderTarget(prevRt);
      }
      // A lost context never finishes compiling: start anyway after 3 s.
      const cap = new Promise<void>((res) => setTimeout(res, 3000));
      return Promise.race([p.then(() => undefined), cap]).then(() => g.dispose());
    },
    bake(kind: PortraitKind, id: number): string | null {
      // Phase 2 (a later call for the same portrait): the pixel pass and the PNG encode.
      if (readKind === kind && readId === id) {
        readKind = null;
        finishPixels(px, size, ss, opts.outlinePx, img.data, work);
        c2d.putImageData(img, 0, 0);
        const url = canvas.toDataURL('image/png');
        return url && url.startsWith('data:image/') ? url : null;
      }
      // Phase 1: build the model, render it and read the pixels back.
      readKind = null;
      const geo = kind === 'pet' ? models.buildPet(id) : models.find(id);
      if (!geo) return null;
      try {
        aim(geo, kind === 'pet' ? PET_YAW : FIND_YAW);
        if (!renderTo()) return null;
      } finally {
        // Built for this portrait only: its GPU buffers go now, the arrays with the last reference.
        geo.dispose();
      }
      readKind = kind;
      readId = id;
      return PENDING;
    },
    dispose(): void {
      rt.dispose();
      mat.dispose();
      scene.remove(mesh, amb, sun);
    },
  };
}

