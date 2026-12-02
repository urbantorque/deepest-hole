/**
 * Lane V (Roadmap Phase 3): the maths the Void shaders mirror (src/render/voidlook.ts).
 *  - The phase-block ghost always covers the logical phased window (core/phase.ts), so a block
 *    never looks diggable while mechanics.isPhased says it is not; changes are short; tells lead them.
 *  - Star planes move at their true perspective rate (farther = slower).
 */
import { describe, expect, it } from 'vitest';
import { BALANCE } from '../src/config/balance';
import { isPhasedAt, phaseOffset } from '../src/core/phase';
import { parallaxRate, phaseCycle, phaseGhost, phaseTells, pulse01, skyPlanePoint, wrapInto } from '../src/render/voidlook';

const V = BALANCE.mechanics.void;
const P = BALANCE.voidArt.phase;
const ON = V.phaseOnS / V.phaseCycleS;
const FADE = P.fadeS / V.phaseCycleS;
const TELL = P.tellS / V.phaseCycleS;

describe('phase block look vs the phasing rule', () => {
  it('looks fully ghost whenever the block is logically phased (every cell, every moment)', () => {
    const seed = 0x51f0;
    let phasedSamples = 0;
    for (let x = 21; x <= 29; x++)
      for (let y = 1014; y < 1034; y++) {
        const off = phaseOffset(seed, x, y);
        for (let t = 0; t < 12; t += 0.013) {
          if (!isPhasedAt(seed, x, y, t)) continue;
          phasedSamples++;
          expect(phaseGhost(phaseCycle(t, V.phaseCycleS, off), ON, FADE)).toBe(1);
        }
      }
    expect(phasedSamples).toBeGreaterThan(1000);
  });

  it('is plain solid glass for most of the solid window; each change takes fadeS', () => {
    const steps = 30000;
    let solidSteps = 0;
    let clear = 0;
    for (let k = 0; k < steps; k++) {
      const p = k / steps;
      if (p < ON) continue;
      solidSteps++;
      if (phaseGhost(p, ON, FADE) === 0) clear++;
    }
    expect(clear / solidSteps).toBeCloseTo((1 - ON - 2 * FADE) / (1 - ON), 2);
    // Re-forming: ghost 1 at the end of the window, 0 fadeS later; dissolving: the mirror image.
    expect(phaseGhost(ON, ON, FADE)).toBeCloseTo(1, 6);
    expect(phaseGhost(ON + FADE * 0.5, ON, FADE)).toBeCloseTo(0.5, 6);
    expect(phaseGhost(ON + FADE, ON, FADE)).toBeCloseTo(0, 9);
    expect(phaseGhost(1 - FADE, ON, FADE)).toBeCloseTo(0, 9);
    expect(phaseGhost(1 - FADE * 0.5, ON, FADE)).toBeCloseTo(0.5, 6);
    expect(phaseGhost(0.999999, ON, FADE)).toBeGreaterThan(0.99);
    expect(P.fadeS).toBeLessThanOrEqual(0.25); // "a short transition"
  });

  it('has a tell before each change and none in between', () => {
    const tl = { out: 0, in: 0 };
    // Before dissolving: ramps up over tellS, full when the fade starts.
    expect(phaseTells(1 - FADE - TELL - 0.01, ON, FADE, TELL, tl).out).toBe(0);
    expect(phaseTells(1 - FADE - TELL * 0.5, ON, FADE, TELL, tl).out).toBeCloseTo(0.5, 6);
    expect(phaseTells(1 - FADE, ON, FADE, TELL, tl).out).toBeCloseTo(1, 6);
    // Before re-forming (end of the phased window): a shorter ramp.
    expect(phaseTells(ON - TELL * 0.6 - 0.01, ON, FADE, TELL, tl).in).toBe(0);
    expect(phaseTells(ON, ON, FADE, TELL, tl).in).toBeCloseTo(1, 6);
    // The middle of the solid window is calm.
    const mid = (ON + FADE + (1 - FADE - TELL)) / 2;
    const m = phaseTells(mid, ON, FADE, TELL, tl);
    expect(m.out).toBe(0);
    expect(m.in).toBe(0);
    expect(P.tellS).toBeGreaterThanOrEqual(0.3);
  });

  it('cycle position matches core/phase.ts for negative and large times too', () => {
    const off = 0.37;
    for (const t of [0, 0.5, 2.99, 3, 1234.5, 98765.4321]) {
      const p = phaseCycle(t, V.phaseCycleS, off);
      expect(p).toBeGreaterThanOrEqual(0);
      expect(p).toBeLessThan(1);
      expect(p).toBeCloseTo((t / V.phaseCycleS + off) % 1, 6);
    }
  });
});

describe('starfield parallax', () => {
  const S = BALANCE.voidArt.sky;
  // A camera ~19.5 units in front of the cut plane, as the rig sits at 16:9 zoom 1.
  const camZ = 20;

  it('farther planes move slower on screen, all slower than the rock', () => {
    const near = parallaxRate(camZ, S.nearZ);
    const mid = parallaxRate(camZ, S.midZ);
    const far = parallaxRate(camZ, S.farZ);
    expect(near).toBeLessThan(1);
    expect(mid).toBeLessThan(near);
    expect(far).toBeLessThan(mid);
    // Three distinct, readable layers: roughly 3/4, 1/2 and 1/4 of the rock's speed.
    expect(near).toBeGreaterThan(0.6);
    expect(far).toBeLessThan(0.35);
    expect(parallaxRate(camZ, 0.5)).toBe(1);
  });

  it('parallaxRate is the screen speed of a pinhole projection (plane point vs cut-plane point)', () => {
    // screen x of a world point for a pinhole at (cx, camZ): (X - cx) / (camZ - Z)
    const screen = (X: number, Z: number, cx: number) => (X - cx) / (camZ - Z);
    const dx = 0.01;
    for (const z of [S.nearZ, S.midZ, S.farZ]) {
      const starMove = screen(3, z, dx) - screen(3, z, 0);
      const rockMove = screen(3, 0.5, dx) - screen(3, 0.5, 0);
      expect(starMove / rockMove).toBeCloseTo(parallaxRate(camZ, z), 6);
    }
  });

  it('skyPlanePoint lies on the camera ray through the back-wall pixel', () => {
    const q = { x: 0, y: 0 };
    const cam = { x: 25.5, y: -1040, z: 20 };
    const wall = { x: 26.3, y: -1043.7, z: -0.5 };
    for (const z of [S.nearZ, S.midZ, S.farZ, S.nebulaZ]) {
      const t = skyPlanePoint(cam.x, cam.y, cam.z, wall.x, wall.y, wall.z, z, q);
      expect(t).toBeGreaterThan(1); // behind the back wall
      // The point at parameter t along (wall - cam) has z = plane z, and x/y = q.
      expect(cam.z + (wall.z - cam.z) * t).toBeCloseTo(z, 6);
      expect(cam.x + (wall.x - cam.x) * t).toBeCloseTo(q.x, 6);
      expect(cam.y + (wall.y - cam.y) * t).toBeCloseTo(q.y, 6);
    }
  });

  it('a pixel footprint grows with plane depth (far stars get a wider anti-aliasing width)', () => {
    const q = { x: 0, y: 0 };
    const tn = skyPlanePoint(25.5, -1040, 20, 25.5, -1040, -0.5, S.nearZ, q);
    const tf = skyPlanePoint(25.5, -1040, 20, 25.5, -1040, -0.5, S.farZ, q);
    expect(tf).toBeGreaterThan(tn);
  });
});

describe('debris wrap and beacon pulse helpers', () => {
  it('wrapInto keeps any value in [lo, lo + span), however far it jumped', () => {
    for (const x of [-1e5, -37.2, -0.0001, 0, 3.5, 26, 26.0001, 1e5 + 0.3]) {
      const w = wrapInto(x, -2, 28);
      expect(w).toBeGreaterThanOrEqual(-2);
      expect(w).toBeLessThan(26);
      // Same position modulo the span.
      const k = (x - w) / 28;
      expect(Math.abs(k - Math.round(k))).toBeLessThan(1e-6);
    }
    expect(wrapInto(5, 0, 0)).toBe(0);
  });

  it('pulse01 stays in [0, 1]', () => {
    for (let p = -3; p < 3; p += 0.05) {
      const v = pulse01(p);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
    expect(pulse01(0.25)).toBeCloseTo(1, 6);
  });
});
