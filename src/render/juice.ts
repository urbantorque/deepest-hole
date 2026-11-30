/**
 * Lane A render: pure "dig feel" maths (ROADMAP Phase 1, opportunity 1). No scene objects, no
 * allocation: every function writes into a caller-owned object or returns a number.
 *  - Impact strength of a break from its effort (break time = HP / dig power) and the layer's heft:
 *    Topsoil is barely a nudge, a 1 s Magma block lands hard.
 *  - Camera kick amplitude, duration and envelope; the render-only impact hold (hit-stop).
 *  - Kick direction and the contact point on the face of the dug cell nearest the miner.
 *  - Ore pop count by rarity.
 */
import { LAYER_COUNT } from '../core/ids';

/** Break time (s) at which a break counts as full effort. */
export const KICK_FULL_S = 1;
/** Per-layer heft (Topsoil .. Void): how dense a break of that rock feels at full effort. */
export const LAYER_HEFT: readonly number[] = [0.3, 0.45, 0.6, 0.72, 0.85, 1, 1];
/** Camera kick amplitude range (world units at the cut plane). */
export const KICK_MIN = 0.012;
export const KICK_MAX = 0.13;
/** Kick duration range (s). */
export const KICK_MIN_S = 0.12;
export const KICK_MAX_S = 0.22;
/** Breaks at least this slow get the impact hold... */
export const HOLD_FROM_S = 0.4;
/**
 * ...if they also land at least this hard (effort x heft). Lead browser check: without it every
 * Shovel block in Topsoil (1 s each) froze the first seconds of the game; Topsoil's heft (0.3)
 * now never holds, a slow Clay block (about 0.75 s or more) does, Magma from about 0.27 s of effort.
 */
export const HOLD_MIN_STRENGTH = 0.35;
/** Impact hold range (s): 40-70 ms. */
export const HOLD_MIN_S = 0.04;
export const HOLD_MAX_S = 0.07;
/** During the hold, particles and camera advance with dt scaled by this. */
export const HOLD_DT_SCALE = 0.04;

export interface Impact {
  /** Seconds the block took (HP / power, floored). */
  breakS: number;
  /** 0..1: effort x layer heft. */
  strength: number;
  /** Camera kick amplitude and duration. */
  amp: number;
  durS: number;
  /** Render-only hit-stop length (0 = none). */
  holdS: number;
}

/** Break time of a block of `hp` at dig `power` (floored at `minS`, like the digger). */
export function breakTimeOf(hp: number, power: number, minS: number): number {
  const p = Number.isFinite(power) && power > 0 ? power : 1;
  const h = Number.isFinite(hp) && hp > 0 ? hp : 1;
  const t = h / p;
  return t > minS ? t : minS;
}

/** 0..1 impact strength: effort (break time against KICK_FULL_S) shaped, then scaled by layer heft. */
export function impactStrength(breakS: number, layer: number): number {
  const e = Math.min(1, Math.max(0, breakS / KICK_FULL_S));
  const l = layer < 0 ? 0 : layer >= LAYER_COUNT ? LAYER_COUNT - 1 : layer | 0;
  return Math.pow(e, 0.8) * LAYER_HEFT[l];
}

/** Fill `out` for a break of `hp` at `power` in `layer`. Zero alloc. */
export function impactOf(hp: number, power: number, layer: number, minS: number, out: Impact): Impact {
  const breakS = breakTimeOf(hp, power, minS);
  const s = impactStrength(breakS, layer);
  out.breakS = breakS;
  out.strength = s;
  out.amp = KICK_MIN + (KICK_MAX - KICK_MIN) * s;
  out.durS = KICK_MIN_S + (KICK_MAX_S - KICK_MIN_S) * s;
  out.holdS = breakS >= HOLD_FROM_S && s >= HOLD_MIN_STRENGTH ? HOLD_MIN_S + (HOLD_MAX_S - HOLD_MIN_S) * s : 0;
  return out;
}

/**
 * Kick displacement over its life u = 0..1: an instant snap to full (so the impact hold freezes the
 * camera on the hit), a fast return through zero at u = 0.4 and a small overshoot that settles at 1.
 */
export function kickEnvelope(u: number): number {
  if (u <= 0) return 1;
  if (u >= 1) return 0;
  const k = 1 - u;
  return k * k * Math.cos(u * Math.PI * 1.25);
}

/**
 * Unit kick direction for digging cell (cx, cy) from the miner's cell (px, py), rows growing down:
 * a down-dig kicks the camera down (world -y), a side-dig toward the dug side, an up-dig up.
 */
export function kickDirection(cx: number, cy: number, px: number, py: number, out: { x: number; y: number }): void {
  const dx = cx - px;
  const dy = cy - py;
  if (dx !== 0 && Math.abs(dx) >= Math.abs(dy)) {
    out.x = dx > 0 ? 1 : -1;
    out.y = 0;
  } else {
    out.x = 0;
    out.y = dy < 0 ? 1 : -1;
  }
}

export interface Contact {
  /** World point on the face. */
  x: number;
  y: number;
  /** Outward face normal (toward the miner). */
  nx: number;
  ny: number;
}

/**
 * The face of target cell (tx, ty) nearest the miner's cell (px, py): top face for a down-dig,
 * the near side face for a side-dig, the bottom face when digging up. World coords (cell (x, y)
 * spans x..x+1, -(y+1)..-y).
 */
export function contactPoint(tx: number, ty: number, px: number, py: number, out: Contact): Contact {
  const dx = tx - px;
  const dy = ty - py;
  if (dx !== 0 && Math.abs(dx) >= Math.abs(dy)) {
    const s = dx > 0 ? 1 : -1;
    out.x = s > 0 ? tx : tx + 1;
    out.y = -(ty + 0.5);
    out.nx = -s;
    out.ny = 0;
  } else if (dy < 0) {
    out.x = tx + 0.5;
    out.y = -(ty + 1);
    out.nx = 0;
    out.ny = -1;
  } else {
    out.x = tx + 0.5;
    out.y = -ty;
    out.nx = 0;
    out.ny = 1;
  }
  return out;
}

/** Gems that pop out of the block on 'ore:collected': 1 Common/Uncommon, 2 Rare, 3 Epic+. */
export function gemCount(rarity: number): number {
  return rarity <= 1 ? 1 : rarity === 2 ? 2 : 3;
}

/** Tool-tier hit style: 0 chips + dust (Shovel, Pickaxe), 1 sparks (drills), 2 scorch + embers (lasers). */
export function hitStyle(tier: number): 0 | 1 | 2 {
  return tier >= 6 ? 2 : tier >= 2 ? 1 : 0;
}
