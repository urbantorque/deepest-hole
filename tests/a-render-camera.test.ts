import { describe, expect, it } from 'vitest';
import { BALANCE } from '../src/config/balance';
import { CameraRig, MIN_VISIBLE_COLS, targetColumns, viewDistance, visibleColumnsAt, visibleRowsAt } from '../src/render/camera';
import { CrackOverlay } from '../src/render/fx';

function run(rig: CameraRig, px: number, py: number, seconds: number, hz: number): void {
  const dt = 1 / hz;
  const inp = { px, py, dt, realTime: 0 };
  for (let i = 0; i < Math.round(seconds * hz); i++) {
    inp.realTime += dt;
    rig.update(inp);
  }
}

describe('camera framing math (SPEC §2)', () => {
  it('shows ~22 columns at 16:9', () => {
    const a = 16 / 9;
    const d = viewDistance(a);
    expect(visibleColumnsAt(d, a)).toBeCloseTo(BALANCE.camera.visibleCols, 6);
    expect(visibleColumnsAt(d, a)).toBeCloseTo(22, 6);
    expect(visibleRowsAt(d)).toBeCloseTo(22 / a, 6);
  });
  it('never shows fewer than 14 columns on narrow / portrait screens', () => {
    for (const a of [9 / 16, 3 / 4, 1, 4 / 3]) {
      const cols = visibleColumnsAt(viewDistance(a), a);
      expect(cols).toBeGreaterThanOrEqual(MIN_VISIBLE_COLS - 1e-6);
      expect(cols).toBeLessThanOrEqual(22 + 1e-6);
    }
    expect(targetColumns(9 / 16)).toBe(MIN_VISIBLE_COLS);
  });
  it('wider screens keep the vertical span and show more columns', () => {
    const a = 21 / 9;
    expect(visibleRowsAt(viewDistance(a))).toBeCloseTo(visibleRowsAt(viewDistance(16 / 9)), 6);
    expect(visibleColumnsAt(viewDistance(a), a)).toBeGreaterThan(22);
  });
  it('zoom scales the visible width', () => {
    const a = 16 / 9;
    expect(visibleColumnsAt(viewDistance(a, 1.15), a)).toBeCloseTo(22 * 1.15, 6);
  });
});

describe('camera rig', () => {
  it('follows the player with a downward look-ahead', () => {
    const rig = new CameraRig();
    rig.setAspect(16 / 9);
    run(rig, 25.5, -50.5, 3, 60);
    expect(rig.ty).toBeCloseTo(-50.5 - BALANCE.camera.lookAheadRows, 2);
    // camera looks down ~8 degrees: it sits above its target
    expect(rig.camera.position.y).toBeGreaterThan(rig.ty);
    expect(rig.camera.position.z).toBeGreaterThan(0.5);
  });
  it('smoothing is frame-rate independent (60 vs 144 Hz)', () => {
    const a = new CameraRig();
    const b = new CameraRig();
    run(a, 25.5, -10.5, 0.01, 60);
    run(b, 25.5, -10.5, 0.01, 144);
    // start both from the same place, then move the player 3 rows down
    run(a, 25.5, -13.5, 0.5, 60);
    run(b, 25.5, -13.5, 0.5, 144);
    expect(Math.abs(a.ty - b.ty)).toBeLessThan(0.02);
  });
  it('zooms out a little at the surface and frames the lawn above the player', () => {
    const rig = new CameraRig();
    run(rig, 25.5, 0.5, 3, 60);
    expect(rig.zoom).toBeCloseTo(BALANCE.camera.surfaceZoomOut, 2);
    expect(rig.ty).toBeGreaterThan(0.5);
  });
  it('focus() pans temporarily and returns', () => {
    const rig = new CameraRig();
    run(rig, 25.5, -30.5, 2, 60);
    rig.focus(25.5, -42, 1, 1.1);
    run(rig, 25.5, -30.5, 1, 60);
    expect(rig.ty).toBeLessThan(-36);
    run(rig, 25.5, -30.5, 4, 60);
    expect(rig.ty).toBeCloseTo(-30.5 - BALANCE.camera.lookAheadRows, 1);
  });
  it('shake decays to rest', () => {
    const rig = new CameraRig();
    run(rig, 25.5, -30.5, 2, 60);
    const x0 = rig.camera.position.x;
    rig.shake(0.3, 0.4);
    run(rig, 25.5, -30.5, 0.1, 60);
    expect(Math.abs(rig.camera.position.x - x0)).toBeGreaterThan(0);
    run(rig, 25.5, -30.5, 1, 60);
    expect(rig.camera.position.x).toBeCloseTo(x0, 6);
  });
  it('capture mode frames the hero shot above Gerald', () => {
    const rig = new CameraRig();
    rig.capture = true;
    rig.snap();
    run(rig, 25.5, 0.5, 0.1, 60);
    const top = rig.centerRow - rig.viewRows / 2;
    const bottom = rig.centerRow + rig.viewRows / 2;
    expect(top).toBeLessThan(BALANCE.gerald.cavernTopRow - 10);
    expect(bottom).toBeGreaterThan(BALANCE.gerald.cavernTopRow + 5);
  });
});

describe('crack stages', () => {
  it('maps dig progress to 4 stages', () => {
    expect(CrackOverlay.stageFor(0)).toBe(-1);
    expect(CrackOverlay.stageFor(0.1)).toBe(0);
    expect(CrackOverlay.stageFor(0.3)).toBe(1);
    expect(CrackOverlay.stageFor(0.6)).toBe(2);
    expect(CrackOverlay.stageFor(0.95)).toBe(3);
  });
});
