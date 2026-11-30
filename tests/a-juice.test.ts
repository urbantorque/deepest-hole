/**
 * Lane A: dig feel (ROADMAP Phase 1, CUT_CORNERS #5 and #11). Pure maths for the impact kick and
 * hold, contact points, gem pops, particle alpha and floors/bounces, crack cell listing, and the
 * camera kick.
 */
import { describe, expect, it } from 'vitest';
import { BALANCE } from '../src/config/balance';
import { CameraRig } from '../src/render/camera';
import { CRACK_OPACITY, CRACK_OPACITY_REMEMBERED, CRACK_SLOTS, CrackOverlay, listCracks, type CrackSlot } from '../src/render/fx';
import {
  HOLD_DT_SCALE,
  HOLD_FROM_S,
  HOLD_MAX_S,
  HOLD_MIN_S,
  HOLD_MIN_STRENGTH,
  KICK_MAX,
  KICK_MIN,
  breakTimeOf,
  contactPoint,
  gemCount,
  hitStyle,
  impactOf,
  impactStrength,
  kickDirection,
  kickEnvelope,
  type Contact,
  type Impact,
} from '../src/render/juice';
import {
  KIND_COUNT,
  P_DEBRIS,
  P_GEM,
  P_SPARK,
  POOL_RESERVE,
  Particles,
  bounceVy,
  floorBelow,
  particleAlpha,
} from '../src/render/particles';

const L = { topsoil: 0, clay: 1, stone: 2, magma: 5 };
const MIN_S = BALANCE.dig.minBreakS;
const hpOf = (layer: number) => BALANCE.layers[layer].hp;
const powerOf = (tier: number) => BALANCE.tools.tiers[tier].power;

function impact(layer: number, power: number): Impact {
  return impactOf(hpOf(layer), power, layer, MIN_S, { breakS: 0, strength: 0, amp: 0, durS: 0, holdS: 0 });
}

describe('impact kick by effort (break time = HP / dig power)', () => {
  it('break time is HP / power, floored like the digger', () => {
    expect(breakTimeOf(120, 130, MIN_S)).toBeCloseTo(120 / 130, 9);
    expect(breakTimeOf(1, 900, MIN_S)).toBe(MIN_S);
    expect(breakTimeOf(3, 0, MIN_S)).toBe(3); // bad power reads as 1
  });

  it('Topsoil is barely a nudge; a 1 s Magma block lands hard', () => {
    const soil = impact(L.topsoil, powerOf(1)); // Pickaxe in Topsoil: 0.33 s
    const magma = impact(L.magma, 120); // exactly 1 s
    expect(soil.amp).toBeLessThan(KICK_MIN + 0.2 * (KICK_MAX - KICK_MIN));
    expect(magma.amp).toBeGreaterThan(KICK_MIN + 0.9 * (KICK_MAX - KICK_MIN));
    expect(magma.amp).toBeGreaterThan(soil.amp * 4);
    expect(magma.durS).toBeGreaterThan(soil.durS);
  });

  it('strength grows with effort and with layer heft, inside [0, 1]', () => {
    let prev = -1;
    for (const s of [0.08, 0.2, 0.4, 0.7, 1, 2, 5]) {
      const v = impactStrength(s, L.stone);
      expect(v).toBeGreaterThan(prev);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
      if (s < 1) prev = v;
      else expect(v).toBeCloseTo(impactStrength(1, L.stone), 9); // saturates at full effort
    }
    for (let l = 1; l < BALANCE.layers.length; l++) expect(impactStrength(1, l)).toBeGreaterThanOrEqual(impactStrength(1, l - 1));
    expect(impactStrength(1, 99)).toBe(impactStrength(1, BALANCE.layers.length - 1));
  });

  it('the render-only hold is for heavy breaks only and lasts 40-70 ms', () => {
    expect(impact(L.clay, powerOf(1) * 10).holdS).toBe(0); // 0.1 s
    const heavy = impact(L.magma, 120);
    expect(heavy.breakS).toBeGreaterThanOrEqual(HOLD_FROM_S);
    expect(heavy.holdS).toBeGreaterThanOrEqual(HOLD_MIN_S);
    expect(heavy.holdS).toBeLessThanOrEqual(HOLD_MAX_S);
    const stone = impact(L.stone, hpOf(L.stone) / 0.6); // a 0.6 s Stone block: strength about 0.40
    expect(stone.strength).toBeGreaterThanOrEqual(HOLD_MIN_STRENGTH);
    expect(stone.holdS).toBeGreaterThanOrEqual(HOLD_MIN_S);
    expect(stone.holdS).toBeLessThan(heavy.holdS);
  });

  it('Topsoil never holds, even a full 1 s Shovel block (the first seconds of the game stay crisp)', () => {
    const shovel = impact(L.topsoil, powerOf(0));
    expect(shovel.breakS).toBeGreaterThanOrEqual(HOLD_FROM_S);
    expect(shovel.strength).toBeLessThan(HOLD_MIN_STRENGTH);
    expect(shovel.holdS).toBe(0);
    expect(shovel.amp).toBeGreaterThan(KICK_MIN); // it still kicks
    const slowClay = impact(L.clay, hpOf(L.clay) / 1);
    expect(slowClay.holdS).toBeGreaterThan(0);
  });

  it('the kick snaps to full, returns through rest with a small overshoot, and ends at 0', () => {
    expect(kickEnvelope(0)).toBe(1);
    expect(kickEnvelope(1)).toBe(0);
    expect(kickEnvelope(2)).toBe(0);
    let min = 1;
    for (let u = 0; u <= 1.0001; u += 0.01) {
      const e = kickEnvelope(u);
      expect(e).toBeLessThanOrEqual(1);
      expect(e).toBeGreaterThan(-0.3);
      min = Math.min(min, e);
    }
    expect(min).toBeLessThan(0); // overshoot
    expect(Math.abs(kickEnvelope(0.4))).toBeLessThan(0.02);
  });

  it('kicks down on a down-dig, sideways toward the dug side, up when digging up', () => {
    const d = { x: 0, y: 0 };
    kickDirection(25, 11, 25, 10, d);
    expect(d).toEqual({ x: 0, y: -1 });
    kickDirection(26, 10, 25, 10, d);
    expect(d).toEqual({ x: 1, y: 0 });
    kickDirection(24, 10, 25, 10, d);
    expect(d).toEqual({ x: -1, y: 0 });
    kickDirection(25, 9, 25, 10, d);
    expect(d).toEqual({ x: 0, y: 1 });
    kickDirection(25, 10, 25, 10, d);
    expect(d).toEqual({ x: 0, y: -1 });
  });
});

describe('hit contact point and tool-tier styles', () => {
  const c: Contact = { x: 0, y: 0, nx: 0, ny: 0 };
  it('is the face of the target nearest the miner', () => {
    contactPoint(25, 11, 25, 10, c); // down-dig: top face
    expect(c).toEqual({ x: 25.5, y: -11, nx: 0, ny: 1 });
    contactPoint(26, 10, 25, 10, c); // right: the target's left face
    expect(c).toEqual({ x: 26, y: -10.5, nx: -1, ny: 0 });
    contactPoint(24, 10, 25, 10, c); // left: the target's right face
    expect(c).toEqual({ x: 25, y: -10.5, nx: 1, ny: 0 });
    contactPoint(25, 9, 25, 10, c); // up: bottom face
    expect(c).toEqual({ x: 25.5, y: -10, nx: 0, ny: -1 });
  });
  it('maps tiers to chips (0-1), sparks (2-5) and lasers (6-7)', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7].map(hitStyle)).toEqual([0, 0, 1, 1, 1, 1, 2, 2]);
  });
  it('pops 1 gem for Common/Uncommon, 2 for Rare, 3 for Epic and up', () => {
    expect([0, 1, 2, 3, 4, 5, 6].map(gemCount)).toEqual([1, 1, 2, 3, 3, 3, 3]);
  });
});

describe('particle alpha and floors (CUT_CORNERS #11)', () => {
  it('every kind fades to ~0 by the end of its life and stays inside [0, 1]', () => {
    for (let k = 0; k < KIND_COUNT; k++) {
      for (let t = 0; t <= 1.0001; t += 0.02) {
        const a = particleAlpha(k, t, 3.1);
        expect(a).toBeGreaterThanOrEqual(0);
        expect(a).toBeLessThanOrEqual(1);
      }
      expect(particleAlpha(k, 0.001, 3.1)).toBeLessThan(0.05);
    }
  });
  it('debris is opaque for most of its life, then fades (no shrinking pop)', () => {
    expect(particleAlpha(P_DEBRIS, 1, 0)).toBe(1);
    expect(particleAlpha(P_DEBRIS, 0.5, 0)).toBe(1);
    expect(particleAlpha(P_DEBRIS, 0.175, 0)).toBeCloseTo(0.5, 6);
  });

  it('floorBelow scans at most 3 cells and lands on the first solid top face', () => {
    const solidFrom = (row: number) => (_x: number, y: number) => y >= row;
    expect(floorBelow(solidFrom(11), 25.5, -10.5)).toBe(-11); // cell below
    expect(floorBelow(solidFrom(12), 25.5, -10.5)).toBe(-12);
    expect(floorBelow(solidFrom(13), 25.5, -10.5)).toBe(-13); // 3rd cell below
    expect(floorBelow(solidFrom(13), 25.5, -10.5, 2)).toBeNaN();
    expect(floorBelow(solidFrom(14), 25.5, -10.5)).toBeNaN(); // beyond 3 cells: no bounce
    expect(floorBelow(solidFrom(11), 25.5, -11)).toBe(-11); // exactly on a top face
    expect(floorBelow(solidFrom(10), 25.5, -10.5)).toBeNaN(); // inside rock: no floor
    expect(floorBelow(null, 25.5, -10.5)).toBeNaN();
    // Only the particle's own column counts.
    expect(floorBelow((x, y) => x === 26 && y >= 11, 25.5, -10.5)).toBeNaN();
  });

  it('a bounce reflects and damps, then settles', () => {
    expect(bounceVy(-6, 0.38)).toBeCloseTo(2.28, 9);
    expect(bounceVy(-1, 0.38)).toBe(0);
    expect(bounceVy(-6, 0)).toBe(0);
  });

  it('a debris chunk arcs, bounces once or twice on the floor with damping, and comes to rest', () => {
    const p = new Particles(200);
    p.setSolid((_x, y) => y >= 11);
    const i = p.spawn(P_DEBRIS, 25.5, -10.5, 0.6, 0.4, 3, 0, 3, 0.12, 0x8f5c33);
    p.land(i);
    expect(p.floorY[i]).toBe(-11);
    const peaks: number[] = [];
    let prevVy = p.vy[0];
    let minY = Infinity;
    for (let f = 0; f < 150; f++) {
      p.update(1 / 60);
      minY = Math.min(minY, p.py[0]);
      if (prevVy <= 0 && p.vy[0] > 0) peaks.push(p.vy[0]);
      prevVy = p.vy[0];
    }
    expect(minY).toBeGreaterThanOrEqual(-11); // never sinks through the floor
    expect(peaks.length).toBeGreaterThanOrEqual(1);
    expect(peaks.length).toBeLessThanOrEqual(2);
    for (let k = 1; k < peaks.length; k++) expect(peaks[k]).toBeLessThan(peaks[k - 1]); // damped
    expect(p.bounces[0]).toBeLessThanOrEqual(2);
    expect(Math.abs(p.vy[0])).toBeLessThan(0.5); // resting on the floor
    expect(p.py[0]).toBeLessThan(-10.9);
  });

  it('with no floor within 3 cells debris just falls (no bounce)', () => {
    const p = new Particles(200);
    p.setSolid((_x, y) => y >= 20);
    const i = p.spawn(P_DEBRIS, 25.5, -10.5, 0.6, 0, 1, 0, 2, 0.12, 0x8f5c33);
    p.land(i);
    expect(p.floorY[i]).toBeNaN();
    for (let f = 0; f < 60; f++) p.update(1 / 60);
    expect(p.bounces[0]).toBe(0);
    expect(p.py[0]).toBeLessThan(-13);
  });

  it('break debris has varied sizes, a few big chunks on heavy breaks, and floors from the world', () => {
    const p = new Particles(200);
    p.setSolid((_x, y) => y >= 11);
    p.debris(25, 10, 0x8f5c33, 11, 0.9);
    expect(p.alive).toBe(11);
    let big = 0;
    let min = Infinity;
    let max = 0;
    for (let i = 0; i < p.alive; i++) {
      expect(p.floorY[i]).toBe(-11);
      if (p.size[i] >= 0.19) big++;
      min = Math.min(min, p.size[i]);
      max = Math.max(max, p.size[i]);
    }
    expect(big).toBe(2);
    expect(max / min).toBeGreaterThan(1.5);
    let bounced = 0;
    for (let f = 0; f < 90; f++) {
      p.update(1 / 60);
      for (let i = 0; i < p.alive; i++) {
        expect(p.bounces[i]).toBeLessThanOrEqual(2);
        if (p.bounces[i] > 0) bounced++;
      }
    }
    expect(bounced).toBeGreaterThan(0);
  });

  it('writes per-instance alpha: debris into the chunk mesh, sparks into the glow mesh', () => {
    const p = new Particles(200);
    p.spawn(P_DEBRIS, 25.5, -10.5, 0.6, 0, 0, 0, 1, 0.1, 0xffffff);
    p.spawn(P_SPARK, 25.5, -10.5, 0.6, 3, 1, 0, 1, 0.05, 0xffc861);
    p.update(0.5);
    expect(p.mesh.count).toBe(1);
    expect(p.glow.count).toBe(1);
    const chunkA = (p.mesh.geometry.getAttribute('aCol').array as Float32Array)[3];
    const sparkA = (p.glow.geometry.getAttribute('aCol').array as Float32Array)[3];
    const sparkFx = p.glow.geometry.getAttribute('aFx').array as Float32Array;
    expect(chunkA).toBe(1);
    expect(sparkA).toBeCloseTo(0.5, 5);
    expect(sparkFx[0]).toBe(1); // additive
    expect(sparkFx[1]).toBe(2); // streak
  });

  it('keeps the pool at 200, with a reserve that debris and sparks cannot take from gems', () => {
    const p = new Particles(200);
    for (let k = 0; k < 60; k++) {
      p.debris(25, 10, 0x8f5c33, 11, 1);
      p.sparks(25.5, -10, 0, 1, 0xffc861, 4);
    }
    expect(p.alive).toBe(200 - POOL_RESERVE);
    p.gems(25.5, -10.5, 0x4a9dff, 3);
    expect(p.alive).toBe(200 - POOL_RESERVE + 3);
    for (let k = 0; k < 40; k++) p.sparkle(25.5, -10.5, 0xffffff, 10);
    expect(p.alive).toBe(200);
    p.update(1 / 60);
    expect(p.mesh.count + p.glow.count).toBe(200);
  });

  it('popped gems fly out toward the camera, then home to the miner', () => {
    const p = new Particles(200);
    p.home(25.5, -8.4);
    p.gems(25.5, -10.5, 0x4a9dff, 1);
    const z0 = p.pz[0];
    for (let f = 0; f < 6; f++) p.update(1 / 60);
    expect(p.pz[0]).toBeGreaterThan(z0 + 0.1); // out of the face, toward the camera
    let closest = Infinity;
    let frames = 0;
    while (p.alive > 0 && frames < 120) {
      p.update(1 / 60);
      frames++;
      if (p.alive === 0) break;
      expect(p.kind[0]).toBe(P_GEM);
      closest = Math.min(closest, Math.hypot(p.px[0] - 25.5, p.py[0] + 8.4));
    }
    expect(closest).toBeLessThan(0.25); // reached the miner
    expect(frames).toBeLessThan(57); // and vanished there before its 0.95 s life ran out
  });

  it('the laser scorch eases up while refreshed and fades out once lasering stops', () => {
    const p = new Particles(200);
    for (let f = 0; f < 30; f++) {
      p.scorch(25.5, -11, 1, 0xff5a2e);
      p.update(1 / 60);
    }
    expect(p.scorchAlpha).toBeGreaterThan(0.9);
    expect(p.glow.count).toBe(1);
    for (let f = 0; f < 30; f++) p.update(1 / 60);
    expect(p.scorchAlpha).toBe(0);
    expect(p.glow.count).toBe(0);
  });

  it('clear() empties both meshes and the scorch', () => {
    const p = new Particles(200);
    p.debris(25, 10, 0x8f5c33, 6, 0.5);
    p.sparkle(25.5, -10.5, 0xffffff, 6);
    p.scorch(25.5, -11, 1, 0xff5a2e);
    p.update(1 / 60);
    p.clear();
    expect(p.alive).toBe(0);
    expect(p.scorchAlpha).toBe(0);
    expect(p.mesh.visible).toBe(false);
    expect(p.glow.visible).toBe(false);
  });
});

describe('persistent crack stages (CUT_CORNERS #5)', () => {
  const slots = (): CrackSlot[] => Array.from({ length: CRACK_SLOTS }, () => ({ x: 0, y: 0, stage: -1, target: false }));
  it('lists the target first, then remembered cells, deduplicated and capped at 4', () => {
    const out = slots();
    const target = { x: 25, y: 11, progress: 0.6 };
    const cells = [
      { x: 25, y: 11, progress: 0.6 }, // the target itself (damaged() includes it)
      { x: 24, y: 10, progress: 0.3 },
      { x: 26, y: 10, progress: 0.01 }, // below the first stage
      { x: 23, y: 10, progress: 0.9 },
    ];
    const n = listCracks(target, cells, cells.length, out);
    expect(n).toBe(3);
    expect(out[0]).toEqual({ x: 25, y: 11, stage: 2, target: true });
    expect(out[1]).toEqual({ x: 24, y: 10, stage: 1, target: false });
    expect(out[2]).toEqual({ x: 23, y: 10, stage: 3, target: false });
  });
  it('keeps cracks after release (no target) and respects the count', () => {
    const out = slots();
    const cells = [
      { x: 25, y: 11, progress: 0.4 },
      { x: 24, y: 10, progress: 0.8 },
      { x: 23, y: 10, progress: 0.8 },
    ];
    expect(listCracks(null, cells, 2, out)).toBe(2);
    expect(out[0]).toEqual({ x: 25, y: 11, stage: 1, target: false });
    expect(listCracks(null, cells, 0, out)).toBe(0);
    const many = Array.from({ length: 8 }, (_, i) => ({ x: 20 + i, y: 3, progress: 0.5 }));
    expect(listCracks({ x: 1, y: 1, progress: 0.5 }, many, many.length, out)).toBe(CRACK_SLOTS);
  });
  it('the overlay draws one mesh per cell, shares stage geometry, remembered cells fainter', () => {
    const crack = new CrackOverlay();
    const cells = [
      { x: 25, y: 11, progress: 0.6 },
      { x: 24, y: 10, progress: 0.6 },
    ];
    crack.update({ x: 25, y: 11, progress: 0.6 }, cells, 2);
    expect(crack.shown).toBe(2);
    expect(crack.meshes.filter((m) => m.visible).length).toBe(2);
    expect(crack.meshes[0].geometry).toBe(crack.meshes[1].geometry); // same stage, shared
    expect(crack.opacityOf(0)).toBe(CRACK_OPACITY);
    expect(crack.opacityOf(1)).toBe(CRACK_OPACITY_REMEMBERED);
    expect(CRACK_OPACITY_REMEMBERED).toBeLessThan(CRACK_OPACITY);
    expect(crack.meshes[1].position.x).toBe(24);
    expect(crack.meshes[1].position.y).toBe(-10);
    // Released: the remembered stage stays, fainter.
    crack.update(null, cells, 2);
    expect(crack.shown).toBe(2);
    expect(crack.opacityOf(0)).toBe(CRACK_OPACITY_REMEMBERED);
    crack.hide();
    expect(crack.meshes.some((m) => m.visible)).toBe(false);
  });
});

describe('camera impact kick', () => {
  function run(rig: CameraRig, seconds: number, dt = 1 / 60): void {
    const inp = { px: 25.5, py: -30.5, dt, realTime: 0 };
    for (let i = 0; i < Math.round(seconds / dt); i++) {
      inp.realTime += dt;
      rig.update(inp);
    }
  }
  it('kicks along its direction, then settles back to rest', () => {
    const rig = new CameraRig();
    run(rig, 2);
    const x0 = rig.camera.position.x;
    const y0 = rig.camera.position.y;
    rig.kick(0, -1, 0.1, 0.2);
    run(rig, 1 / 60);
    expect(rig.camera.position.y).toBeLessThan(y0 - 0.05); // down-dig: camera down
    expect(rig.camera.position.x).toBeCloseTo(x0, 9);
    run(rig, 0.5);
    expect(rig.camera.position.y).toBeCloseTo(y0, 6);
    rig.kick(1, 0, 0.1, 0.2);
    run(rig, 1 / 60);
    expect(rig.kickOffset.x).toBeGreaterThan(0.05); // toward the dug side
  });
  it('a near-zero dt (the impact hold) freezes the kick on the hit', () => {
    const rig = new CameraRig();
    run(rig, 1);
    rig.kick(0, -1, 0.1, 0.2);
    const held = (1 / 60) * HOLD_DT_SCALE;
    run(rig, 3 * held, held); // three held frames
    expect(rig.kickOffset.y).toBeLessThan(-0.095);
  });
  it('a weaker kick does not cut a stronger one short; calm() drops it', () => {
    const rig = new CameraRig();
    run(rig, 1);
    rig.kick(0, -1, 0.12, 0.2);
    rig.kick(1, 0, 0.01, 0.2);
    run(rig, 1 / 60);
    expect(rig.kickOffset.y).toBeLessThan(-0.05);
    expect(rig.kickOffset.x).toBe(0);
    rig.calm();
    run(rig, 1 / 60);
    expect(rig.kickOffset.y).toBe(0);
  });
  it('capture mode shows no kick', () => {
    const rig = new CameraRig();
    rig.capture = true;
    rig.kick(0, -1, 0.1, 0.2);
    run(rig, 1 / 60);
    expect(rig.kickOffset.y).toBe(0);
  });
});
