/**
 * Lane A render: camera rig (SPEC §2 view). PerspectiveCamera FOV 35, ~8 degree downward tilt,
 * follows the player with frame-rate independent smoothing and a small downward look-ahead.
 * ~22 columns visible at 16:9 (never fewer than 14 on narrow/portrait screens). Zooms out a little
 * at the surface to frame the lawn and lift towers; temporary focus() pans; shake; capture hero shot.
 */
import { PerspectiveCamera } from 'three';
import { BALANCE } from '../config/balance';
import { SPAWN_X } from '../core/field';

const DEG = Math.PI / 180;
/** Fewest columns we ever show (portrait phones). */
export const MIN_VISIBLE_COLS = 14;
/** Most columns we ever show (ultrawide), so the field edges stay off-screen. */
export const MAX_VISIBLE_COLS = 44;
/** Cut plane z (front faces). */
const CUT_Z = 0.5;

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
  /** Continuous shake floor (rumble warning). */
  shakeHold = 0;
  private focusX = 0;
  private focusY = 0;
  private focusZoom = 1;
  private focusLeft = 0;
  private focusBlend = 0;
  capture = false;
  /** Hero shot framing (rows ~984-1008: shafts, glowing ore, Gerald's face at the bottom). */
  captureX = SPAWN_X + 0.5;
  captureY = -996.5;
  captureZoom = 1.94;
  private readonly sinTilt = Math.sin(BALANCE.camera.tiltDeg * DEG);
  private readonly cosTilt = Math.cos(BALANCE.camera.tiltDeg * DEG);

  constructor() {
    this.camera = new PerspectiveCamera(BALANCE.camera.fov, 16 / 9, 0.5, 260);
  }

  setAspect(aspect: number): void {
    this.aspect = aspect > 0 && Number.isFinite(aspect) ? aspect : 16 / 9;
    this.camera.aspect = this.aspect;
    this.camera.updateProjectionMatrix();
  }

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
