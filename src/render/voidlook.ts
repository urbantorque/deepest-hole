/**
 * Lane V render (Roadmap Phase 3): the pure maths behind the Void art pass, so it can be unit-tested
 * in Node. The GLSL in materials.ts mirrors phaseGhost/phaseTells and skyPlanePoint line for line;
 * keep them in step when tuning.
 *
 *  - Phase blocks: the visual "ghost" amount always covers the logical phased window of
 *    core/phase.ts (a block never looks diggable while mechanics.isPhased says it is not), eases
 *    over `fadeS` on the solid side of each change, and has a tell before each change.
 *  - Starfield: each star plane is sampled where the camera ray through the back-wall pixel meets
 *    that plane, so the planes move at their true perspective rate as the camera moves.
 *  - Debris and beacons: wrap and clamp helpers (zero alloc).
 */

/** Cycle position in [0, 1) of a Phase block at game time tS (same formula as core/phase.ts). */
export function phaseCycle(tS: number, cycleS: number, offset: number): number {
  const p = (tS / cycleS + offset) % 1;
  return p < 0 ? p + 1 : p;
}

/**
 * Ghost amount 0..1 at cycle position p: 1 for the whole phased window [0, on), easing back to 0
 * over `fade` after it, and up to 1 again over `fade` before the window wraps. `on` and `fade` are
 * fractions of the cycle (phaseOnS / phaseCycleS, fadeS / phaseCycleS).
 */
export function phaseGhost(p: number, on: number, fade: number): number {
  if (p < on) return 1;
  const f = fade > 1e-6 ? fade : 1e-6;
  const g = Math.max(1 - (p - on) / f, (p - (1 - f)) / f);
  return g < 0 ? 0 : g > 1 ? 1 : g;
}

function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/**
 * The two tells as fractions 0..1: `out` ramps up over `tell` before the block starts fading to a
 * ghost (end of the solid window), `in` ramps up over 0.6 x `tell` before it turns solid again (end
 * of the phased window).
 */
export function phaseTells(p: number, on: number, fade: number, tell: number, out: { out: number; in: number }): { out: number; in: number } {
  out.out = p >= on ? smooth(1 - fade - tell, 1 - fade, p) : 0;
  out.in = p <= on ? smooth(on - tell * 0.6, on, p) : 0;
  return out;
}

/**
 * Where the ray from the camera (cx, cy, cz) through the world point (px, py, pz) meets the plane
 * z = planeZ. Writes the plane's x/y into out and returns the ray scale t (also the factor by which
 * a pixel's footprint grows from (px, py, pz) to that plane).
 */
export function skyPlanePoint(cx: number, cy: number, cz: number, px: number, py: number, pz: number, planeZ: number, out: { x: number; y: number }): number {
  const dz = pz - cz;
  const t = Math.abs(dz) > 1e-9 ? (planeZ - cz) / dz : 0;
  out.x = cx + (px - cx) * t;
  out.y = cy + (py - cy) * t;
  return t;
}

/**
 * Screen speed of a plane at z = planeZ relative to the cut plane (z 0.5) when the camera at
 * z = camZ slides sideways: 1 = moves with the rock, 0 = fixed. Farther planes are slower.
 */
export function parallaxRate(camZ: number, planeZ: number, cutZ = 0.5): number {
  return (camZ - cutZ) / (camZ - planeZ);
}

/** x wrapped into [lo, lo + span) (debris that leaves the box re-enters on the other side). */
export function wrapInto(x: number, lo: number, span: number): number {
  if (!(span > 0)) return lo;
  const r = (x - lo) % span;
  return lo + (r < 0 ? r + span : r);
}

/** Pulse 0..1 for a beacon/period phase (cycles), 1 at the peak. */
export function pulse01(phase: number): number {
  return 0.5 + 0.5 * Math.sin(phase * Math.PI * 2);
}
