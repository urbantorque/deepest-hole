/**
 * Lane A render: camera rig (SPEC §2 view). PerspectiveCamera FOV 35, ~8 degree downward tilt,
 * follows the player with frame-rate independent smoothing and a small downward look-ahead.
 * ~22 columns visible at 16:9 (never fewer than 14 on narrow/portrait screens). Zooms out a little
 * at the surface to frame the lawn and lift towers; temporary focus() pans; shake; directional
 * impact kick on dig breaks (kick(), scaled by effort in renderer.ts); capture hero shot.
 */
import { PerspectiveCamera } from 'three';
import { BALANCE } from '../config/balance';
import { SPAWN_X } from '../core/field';
import { kickEnvelope } from './juice';

const DEG = Math.PI / 180;
/** Fewest columns we ever show (portrait phones). */
export const MIN_VISIBLE_COLS = 14;
/** Most columns we ever show (ultrawide), so the field edges stay off-screen. */
export const MAX_VISIBLE_COLS = 44;
/** Cut plane z (front faces). */
const CUT_Z = 0.5;
/**
 * HUD-safe frame for the miner during focus pans (QA R1-17), as fractions of the visible height:
 * the top HUD (depth panel, banners) and the bottom HUD (backpack plaque, touch buttons). The
 * miner's centre also keeps MINER_PAD rows clear of those edges (he is about a row tall).
 */
export const SAFE_TOP = 0.16;
export const SAFE_BOTTOM = 0.17;
const SAFE_SIDE = 0.2;
const MINER_PAD = 0.7;
/** A focus pan may zoom out to this much to keep both its target and the miner in frame. */
export const FOCUS_FIT_MAX_ZOOM = 2;

/** Width (cells) visible at distance `d` along the view axis. */
export function visibleColumnsAt(d: number, aspect: number, fovDeg: number = BALANCE.camera.fov): number {
  return 2 * d * Math.tan((fovDeg * DEG) / 2) * aspect;
}

/** Height (cells) visible at distance `d` along the view axis. */
export function visibleRowsAt(d: number, fovDeg: number = BALANCE.camera.fov): number {
  return 2 * d * Math.tan((fovDeg * DEG) / 2);
}

/**
 * Columns to show for an aspect ratio: the 16:9 reference (BALANCE.camera.visibleCols) keeps its
 * vertical span; narrower screens never drop under MIN_VISIBLE_COLS; ultrawide caps at MAX.
 */
export function targetColumns(aspect: number, baseCols: number = BALANCE.camera.visibleCols): number {
  const baseRows = baseCols / (16 / 9);
  const cols = baseRows * aspect;
  return Math.min(MAX_VISIBLE_COLS, Math.max(MIN_VISIBLE_COLS, cols));
}

/** Camera distance (along the view axis) that shows targetColumns(aspect) × zoom. */
export function viewDistance(aspect: number, zoom = 1, fovDeg: number = BALANCE.camera.fov): number {
  const cols = targetColumns(aspect) * zoom;
  return cols / (2 * Math.tan((fovDeg * DEG) / 2) * Math.max(0.05, aspect));
}

export interface CameraInput {
  /** Player render centre (world). */
  px: number;
  py: number;
  dt: number;
  realTime: number;
}

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

export class CameraRig {
  readonly camera: PerspectiveCamera;
  aspect = 16 / 9;
  /** Smoothed look target (world) and zoom. */
  tx = SPAWN_X + 0.5;
  ty = 2;
  zoom = 1;
  /** Visible rows/cols at the cut plane for the current frame (for chunk range + ambient fx). */
  viewRows = 12.4;
  viewCols = 22;
  private snapNext = true;
  private shakeAmp = 0;
  private shakeLeft = 0;
  private shakeDur = 0;
  /** Directional impact kick (dig breaks): direction x amplitude, time and duration. */
  private kickX = 0;
  private kickY = 0;
  private kickT = 0;
  private kickDur = 0;
  /** Current kick offset (world units; tests and the perf probe read it). */
  readonly kickOffset = { x: 0, y: 0 };
  /** Continuous shake floor (rumble warning). */
  shakeHold = 0;
  private focusX = 0;
  private focusY = 0;
  private focusZoom = 1;
  private focusLeft = 0;
  private focusBlend = 0;
  capture = false;
  /** Hero shot framing (default: rows ~984-1008; frameCapture() fits it to the staged miner). */
  captureX = SPAWN_X + 0.5;
  captureY = -997.5;
  captureZoom = 1.5;
  /** Keep the miner inside the HUD-safe frame during focus pans (QA R1-17). */
  keepMinerInFocus = true;
  /** Visible rows at zoom 1 for the current aspect (rows scale linearly with zoom). */
  private rows1 = visibleRowsAt(viewDistance(16 / 9, 1));
  private readonly sinTilt = Math.sin(BALANCE.camera.tiltDeg * DEG);
  private readonly cosTilt = Math.cos(BALANCE.camera.tiltDeg * DEG);

  constructor() {
    this.camera = new PerspectiveCamera(BALANCE.camera.fov, 16 / 9, 0.5, 260);
  }

  setAspect(aspect: number): void {
    this.aspect = aspect > 0 && Number.isFinite(aspect) ? aspect : 16 / 9;
    this.camera.aspect = this.aspect;
    this.camera.updateProjectionMatrix();
    this.rows1 = visibleRowsAt(viewDistance(this.aspect, 1));
  }

  /**
   * Hero shot (QA R1-20): show rows from `topY` (just above the miner) down to `bottomY` (Gerald's
   * chin), centred on x, zoomed so that span fills the frame height on any aspect.
   */
  frameCapture(x: number, topY: number, bottomY: number): void {
    const span = Math.max(4, topY - bottomY);
    this.captureX = x;
    this.captureY = (topY + bottomY) * 0.5;
    this.captureZoom = Math.min(2.5, Math.max(0.8, span / Math.max(1, this.rows1)));
  }

  /**
   * During a focus pan, keep the miner at (px, py) inside the HUD-safe frame (QA R1-17): zoom out
   * (up to FOCUS_FIT_MAX_ZOOM) when the target and the miner do not both fit, then clamp the
   * centre so the miner sits between the top and bottom HUD. Writes the goal into this.fit.
   */
  private fitMiner(px: number, py: number, gx: number, gy: number, gz: number, blend: number): void {
    const usable = 1 - SAFE_TOP - SAFE_BOTTOM;
    const span = Math.abs(gy - py) + 2 * MINER_PAD;
    const need = span / Math.max(1, this.rows1 * usable);
    let z = gz;
    if (need > z) z += (Math.min(FOCUS_FIT_MAX_ZOOM, need) - z) * blend;
    const rows = this.rows1 * z;
    const half = rows * 0.5;
    const lo = py - half + SAFE_TOP * rows + MINER_PAD;
    const hi = py + half - SAFE_BOTTOM * rows - MINER_PAD;
    let y = gy;
    if (lo <= hi) y = y < lo ? lo : y > hi ? hi : y;
    else y = (lo + hi) * 0.5;
    const halfW = rows * this.aspect * (0.5 - SAFE_SIDE) - MINER_PAD;
    let x = gx;
    if (halfW > 0) x = x < px - halfW ? px - halfW : x > px + halfW ? px + halfW : x;
    this.fit.x = x;
    this.fit.y = y;
    this.fit.z = z;
  }

  private readonly fit = { x: 0, y: 0, z: 1 };

  /** Jump straight to the target next frame (teleport, rebirth, load). */
  snap(): void {
    this.snapNext = true;
  }

  shake(amount: number, durationS: number): void {
    if (amount <= 0 || durationS <= 0) return;
    // Use the stronger of the current and the new shake (a 3x3 blast fires 9 breaks at once).
    const cur = this.shakeDur > 0 ? this.shakeAmp * (this.shakeLeft / this.shakeDur) : 0;
    if (amount >= cur) {
      this.shakeAmp = amount;
      this.shakeDur = durationS;
      this.shakeLeft = durationS;
    }
  }

  /**
   * Short directional kick (a dig break): the camera snaps `amp` along (dirX, dirY), springs back
   * through rest with a small overshoot over `durS` (kickEnvelope). The stronger of the current and
   * the new kick wins. Advances with the rig's dt, so the impact hold freezes it on the hit.
   */
  kick(dirX: number, dirY: number, amp: number, durS: number): void {
    if (!(amp > 0) || !(durS > 0)) return;
    const cur = this.kickDur > 0 && this.kickT < this.kickDur ? Math.hypot(this.kickX, this.kickY) * Math.abs(kickEnvelope(this.kickT / this.kickDur)) : 0;
    if (amp < cur) return;
    this.kickX = dirX * amp;
    this.kickY = dirY * amp;
    this.kickT = 0;
    this.kickDur = durS;
  }

  /** Drop any running shake and kick (world reset). */
  calm(): void {
    this.shakeLeft = 0;
    this.shakeDur = 0;
    this.kickDur = 0;
    this.kickT = 0;
    this.kickOffset.x = 0;
    this.kickOffset.y = 0;
  }

  focus(wx: number, wy: number, holdS: number, zoom = 1): void {
    this.focusX = wx;
    this.focusY = wy;
    this.focusZoom = zoom > 0 ? zoom : 1;
    this.focusLeft = Math.max(0, holdS);
  }

  /** Instant camera cut to a focus point (no fly-through). */
  cut(wx: number, wy: number, holdS: number, zoom = 1): void {
    this.focus(wx, wy, holdS, zoom);
    this.focusBlend = 1;
    this.snapNext = true;
  }

  get focusing(): boolean {
    return this.focusLeft > 0 || this.focusBlend > 0.01;
  }

  update(inp: CameraInput): void {
    const dt = inp.dt;
    const cam = BALANCE.camera;
    // Desired framing.
    let gx: number;
    let gy: number;
    let gz: number;
    if (this.capture) {
      gx = this.captureX;
      gy = this.captureY;
      gz = this.captureZoom;
    } else {
      const lane = SPAWN_X + 0.5;
      gx = lane + (inp.px - lane) * 0.6;
      // Surface blend: 1 on the lawn, 0 from ~10 rows down.
      const s = 1 - smoothstep(1.5, 10, -inp.py);
      gy = (inp.py - cam.lookAheadRows) * (1 - s) + (inp.py + 2.4) * s;
      gz = 1 + (cam.surfaceZoomOut - 1) * s;
      // Focus pans (Wendy, rooms) blend in and out smoothly.
      if (this.focusLeft > 0) this.focusLeft -= dt;
      const want = this.focusLeft > 0 ? 1 : 0;
      this.focusBlend += (want - this.focusBlend) * (1 - Math.exp(-3.5 * dt));
      if (this.focusBlend > 0.001) {
        const b = this.focusBlend;
        gx += (this.focusX - gx) * b;
        gy += (this.focusY - gy) * b;
        gz += (this.focusZoom - gz) * b;
        if (this.keepMinerInFocus) {
          this.fitMiner(inp.px, inp.py, gx, gy, gz, b);
          gx = this.fit.x;
          gy = this.fit.y;
          gz = this.fit.z;
        }
      }
    }

    if (this.snapNext || Math.abs(gy - this.ty) > 40) {
      this.tx = gx;
      this.ty = gy;
      this.zoom = gz;
      this.snapNext = false;
    } else {
      const k = 1 - Math.exp(-cam.smoothing * dt);
      this.tx += (gx - this.tx) * k;
      this.ty += (gy - this.ty) * k;
      this.zoom += (gz - this.zoom) * (1 - Math.exp(-3 * dt));
      // Never let the player leave the frame on fast lift rides / long falls.
      const maxLag = 4.5;
      if (!this.capture && this.focusBlend < 0.05) {
        if (this.ty < gy - maxLag) this.ty = gy - maxLag;
        if (this.ty > gy + maxLag) this.ty = gy + maxLag;
      } else if (!this.capture && this.keepMinerInFocus) {
        // During a focus pan the smoothed camera obeys the HUD-safe band too (a fast fall into
        // Gerald's cavern must not outrun the framing).
        const rows = this.rows1 * this.zoom;
        const half = rows * 0.5;
        const lo = inp.py - half + SAFE_TOP * rows + MINER_PAD;
        const hi = inp.py + half - SAFE_BOTTOM * rows - MINER_PAD;
        if (lo <= hi) {
          if (this.ty > hi) this.ty = hi;
          if (this.ty < lo) this.ty = lo;
        }
      }
    }

    const d = viewDistance(this.aspect, this.zoom);
    this.viewRows = visibleRowsAt(d);
    this.viewCols = visibleColumnsAt(d, this.aspect);

    // Shake (decaying, deterministic pseudo-noise; zero alloc).
    let sx = 0;
    let sy = 0;
    if (this.shakeLeft > 0) this.shakeLeft = Math.max(0, this.shakeLeft - dt);
    const amp = Math.max(this.shakeDur > 0 ? this.shakeAmp * (this.shakeLeft / this.shakeDur) : 0, this.shakeHold);
    if (amp > 0.0005 && !this.capture) {
      const t = inp.realTime;
      sx = (Math.sin(t * 61.3) * 0.6 + Math.sin(t * 37.7 + 1.3) * 0.4) * amp;
      sy = (Math.sin(t * 53.1 + 2.1) * 0.6 + Math.sin(t * 29.3 + 0.7) * 0.4) * amp;
    }
    // Impact kick (directional, eased by the rig dt so the impact hold freezes it on the hit).
    let kx = 0;
    let ky = 0;
    if (this.kickDur > 0) {
      this.kickT += dt;
      if (this.kickT >= this.kickDur) this.kickDur = 0;
      else if (!this.capture) {
        const e = kickEnvelope(this.kickT / this.kickDur);
        kx = this.kickX * e;
        ky = this.kickY * e;
      }
    }
    this.kickOffset.x = kx;
    this.kickOffset.y = ky;
    sx += kx;
    sy += ky;

    // Position: back along the tilted view axis from the look target on the cut plane.
    const c = this.camera;
    c.position.set(this.tx + sx, this.ty + sy + d * this.sinTilt, CUT_Z + d * this.cosTilt);
    c.lookAt(this.tx + sx, this.ty + sy, CUT_Z);
    c.updateMatrixWorld();
  }

  /** Camera centre row (cell row under the look target). */
  get centerRow(): number {
    return -this.ty - 0.5;
  }
}
