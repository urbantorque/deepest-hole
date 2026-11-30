/**
 * Lane F: characters (SPEC §12, §14, §18): Gerald <= 5k triangles (built in Node and counted),
 * rebirth orchestration order + refusal before geraldSeen + skip, Gerald's reveal and knocking,
 * every pet model builds, the models animate without throwing.
 */
import { InstancedMesh, Matrix4, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { createCharacters } from '../src/characters/characters';
import { CINEMATIC } from '../src/characters/cinematic';
import { buildGeraldHat, buildGeraldParts, HAT_COUNT } from '../src/characters/geraldModel';
import { triangleCount } from '../src/characters/geo';
import { buildTool, TOOL_MODELS } from '../src/characters/miner';
import { buildPetModel } from '../src/characters/petModels';
import { PET_LIFT_Z, PET_SEAT, liftSeatX, petTarget, shaftSeatX } from '../src/characters/pets';
import { buildWendyHead, buildWendySegment, WENDY_SEGMENTS } from '../src/characters/wendy';
import { BALANCE } from '../src/config/balance';
import { SPAWN_X, SURFACE_Y } from '../src/core/field';
import { createTestCtx, FakeWorld } from '../src/core/testing';
import { SPECIES } from '../src/pets/species';

function rebirthCtx() {
  const ctx = createTestCtx();
  const log: string[] = [];
  ctx.gameplay = {
    block: (r) => log.push('block:' + r),
    unblock: (r) => log.push('unblock:' + r),
    active: true,
    begin: () => {},
  };
  ctx.economy.applyRebirth = () => {
    log.push('applyRebirth');
    ctx.state.rebirths += 1;
    ctx.state.fieldNumber += 1;
    ctx.state.geraldSeen = false;
  };
  (ctx.world as FakeWorld).reset = (n: number) => {
    log.push('world.reset:' + n);
  };
  ctx.rivals.newField = () => log.push('rivals.newField');
  ctx.player.teleport = (x: number, y: number) => log.push(`teleport:${x},${y}`);
  ctx.bus.on('rebirth:done', (p) => log.push(`rebirth:done:${p.rebirths}:${p.fieldNumber}`));
  ctx.bus.on('happytime', (p) => log.push('happytime:' + p.reason));
  ctx.bus.on('rebirth:cinematicStart', () => log.push('cinematicStart'));
  return { ctx, log };
}

describe('Gerald model (SPEC §18: <= 5k triangles)', () => {
  it('all parts plus the biggest hat stay under 5,000 triangles', () => {
    const parts = buildGeraldParts();
    let tris = triangleCount(parts.body) + triangleCount(parts.leftLid) + triangleCount(parts.eyeOpen) + triangleCount(parts.mouth);
    let maxHat = 0;
    for (let n = 1; n <= HAT_COUNT; n++) {
      const h = buildGeraldHat(n);
      expect(h).not.toBeNull();
      maxHat = Math.max(maxHat, triangleCount(h!));
    }
    tris += maxHat;
    expect(tris).toBeGreaterThan(1000);
    expect(tris).toBeLessThanOrEqual(5000);
    expect(buildGeraldHat(0)).toBeNull();
  });

  it('pets, tools and Wendy build as small low-poly models', () => {
    for (const s of SPECIES) {
      const t = triangleCount(buildPetModel(s));
      expect(t, s.key).toBeGreaterThan(20);
      expect(t, s.key).toBeLessThan(1500);
    }
    for (let i = 0; i < TOOL_MODELS; i++) expect(triangleCount(buildTool(i))).toBeGreaterThan(10);
    expect(triangleCount(buildWendyHead()) + WENDY_SEGMENTS * triangleCount(buildWendySegment())).toBeLessThan(6000);
  });
});

describe('Rebirth (SPEC §12)', () => {
  it('is refused before Gerald has been seen', () => {
    const { ctx, log } = rebirthCtx();
    const ch = createCharacters(ctx);
    ctx.bus.emit('rebirth:request', {});
    expect(ch.cinematic).toBe(false);
    expect(log).toEqual([]);
  });

  it('runs the cinematic (<= 6 s) and orchestrates in order', () => {
    const { ctx, log } = rebirthCtx();
    ctx.state.geraldSeen = true;
    const ch = createCharacters(ctx);
    ch.init();
    ctx.bus.emit('rebirth:request', {});
    expect(ch.cinematic).toBe(true);
    let t = 0;
    while (ch.cinematic && t < 10) {
      ch.update(1 / 60, 1);
      t += 1 / 60;
    }
    expect(ch.cinematic).toBe(false);
    expect(t).toBeLessThanOrEqual(BALANCE.rebirth.cinematicS + 1e-6);
    const G = BALANCE.gerald;
    expect(log).toEqual([
      'block:cinematic',
      'cinematicStart',
      `teleport:${SPAWN_X},${G.cavernTopRow + G.cavernRows - 1}`,
      'applyRebirth',
      'world.reset:2',
      'rivals.newField',
      `teleport:${SPAWN_X},${SURFACE_Y}`,
      'rebirth:done:1:2',
      'happytime:rebirth',
      'unblock:cinematic',
    ]);
    expect(CINEMATIC.end).toBeLessThanOrEqual(BALANCE.rebirth.cinematicS);
  });

  it('skip finishes the orchestration at once; happytime only the first time', () => {
    const { ctx, log } = rebirthCtx();
    ctx.state.geraldSeen = true;
    ctx.state.happy.rebirth = true;
    const ch = createCharacters(ctx);
    ctx.bus.emit('rebirth:request', {});
    for (let i = 0; i < 30; i++) ch.update(1 / 60, 1);
    ch.skipCinematic();
    expect(ch.cinematic).toBe(false);
    expect(log.indexOf('applyRebirth')).toBeGreaterThan(0);
    expect(log[log.length - 1]).toBe('unblock:cinematic');
    expect(log.some((l) => l.startsWith('happytime'))).toBe(false);
    // A second request while not seen (applyRebirth reset it) is refused.
    const n = log.length;
    ctx.bus.emit('rebirth:request', {});
    expect(log.length).toBe(n);
  });
});

describe('Gerald behaviour (SPEC §12)', () => {
  it('is seen once when the miner reaches the cavern rows', () => {
    const ctx = createTestCtx();
    createCharacters(ctx);
    let seen = 0;
    ctx.bus.on('gerald:seen', () => seen++);
    const top = BALANCE.gerald.cavernTopRow;
    ctx.bus.emit('depth:changed', { depth: top, row: top - 1 });
    expect(ctx.state.geraldSeen).toBe(false);
    ctx.bus.emit('depth:changed', { depth: top + 1, row: top });
    ctx.bus.emit('depth:changed', { depth: top + 2, row: top + 1 });
    expect(ctx.state.geraldSeen).toBe(true);
    expect(seen).toBe(1);
  });

  it('knocks slowly from 500 m and in time with digging from 900 m', () => {
    const ctx = createTestCtx();
    let depth = 300;
    ctx.player.depth = () => depth;
    const ch = createCharacters(ctx);
    const knocks: { t: number; synced: boolean }[] = [];
    ctx.bus.on('gerald:knock', (p) => knocks.push({ t: ctx.clock.gameS, synced: p.synced }));
    const run = (s: number, hits: boolean) => {
      for (let i = 0; i < Math.round(s * 60); i++) {
        ctx.clock.advance(1 / 60);
        if (hits && i % 9 === 0) ctx.bus.emit('block:hit', { x: 25, y: depth, layer: 4, progress: 0.5, hp: 50 });
        ch.update(1 / 60, 1);
      }
    };
    run(10, false);
    expect(knocks.length).toBe(0);
    depth = 600;
    run(10, false);
    expect(knocks.length).toBeGreaterThanOrEqual(4);
    expect(knocks.every((k) => !k.synced)).toBe(true);
    knocks.length = 0;
    depth = 950;
    run(10, true);
    const synced = knocks.filter((k) => k.synced);
    expect(synced.length).toBeGreaterThan(10);
    for (let i = 1; i < synced.length; i++) expect(synced[i].t - synced[i - 1].t).toBeGreaterThanOrEqual(0.42 - 1e-6);
    expect(knocks.filter((k) => !k.synced).length).toBe(0);
  });

  it('models animate in Node without throwing (miner, pets, Gerald near the camera, Wendy)', () => {
    const ctx = createTestCtx();
    ctx.pets.equippedPets = () => [
      { id: 1, species: 0, rarity: 4, stars: 0 },
      { id: 2, species: 4, rarity: 2, stars: 0 },
      { id: 3, species: 5, rarity: 0, stars: 0 },
    ];
    ctx.pets.sniffTarget = () => ({ x: 27, y: 4 });
    ctx.events.wendy = () => ({ y: 12, t: 0.5, durationS: 8 });
    const ch = createCharacters(ctx);
    ch.init();
    for (let i = 0; i < 120; i++) ch.update(1 / 60, 1);
    ctx.bus.emit('pet:ability', { petId: 1, ability: 'digger', x: 24, y: 1 });
    ctx.bus.emit('cavein', { backpackValue: 10, guard: true });
    ctx.bus.emit('grade:stamped', { grade: 'B', verdictKey: 'grade.B.0' });
    for (let i = 0; i < 120; i++) ch.update(1 / 60, 1);
    ctx.render.camera.position.set(25, -1004, 20);
    for (let i = 0; i < 300; i++) ch.update(1 / 60, 1);
    expect(ch.internals.gerald.exists).toBe(true);
    const names: string[] = [];
    ctx.render.scene.traverse((o) => names.push(o.name));
    expect(names).toContain('miner');
    expect(names).toContain('gerald');
    expect(names).toContain('inspector');
  });
});

describe('Phase 4 perf + framing (QA R1-11, R1-20)', () => {
  it("Gerald's geometry is built in idle time on the way down, before he is on screen", () => {
    const ctx = createTestCtx();
    const ch = createCharacters(ctx);
    ch.init();
    const g = ch.internals.gerald;
    const top = -BALANCE.gerald.cavernTopRow;
    ctx.render.camera.position.set(25, top + 600, 20);
    for (let i = 0; i < 5; i++) ch.update(1 / 60, 1);
    expect(g.prepared).toBe(false);
    // ~200 rows above the cavern: queued, then built by the next idle tick (inline in Node).
    ctx.render.camera.position.set(25, top + 200, 20);
    ch.update(1 / 60, 1);
    ch.update(1 / 60, 1);
    expect(g.prepared).toBe(true);
    expect(g.exists).toBe(false);
    // Near the cavern he only has to be added to the scene.
    ctx.render.camera.position.set(25, top - 5, 20);
    ch.update(1 / 60, 1);
    expect(g.exists).toBe(true);
  });

  it("Wendy's geometry is prepared in idle time after init, not on her first pass", () => {
    const ctx = createTestCtx();
    const ch = createCharacters(ctx);
    ch.init();
    expect(ch.internals.wendy?.prepared).toBe(false);
    ch.update(1 / 60, 1);
    expect(ch.internals.wendy?.prepared).toBe(true);
  });

  it('in the ?capture=1 hero shot the pet sits beside the miner, bigger and forward', () => {
    const ctx = createTestCtx();
    ctx.flags.capture = true;
    ctx.pets.equippedPets = () => [{ id: 9001, species: 0, rarity: 4, stars: 0 }];
    const ch = createCharacters(ctx);
    ch.init();
    for (let i = 0; i < 10; i++) ch.update(1 / 60, 1);
    let pet: InstancedMesh | null = null;
    ctx.render.scene.traverse((o) => {
      if (o.name.startsWith('pet-') && o instanceof InstancedMesh) pet = o;
    });
    expect(pet).not.toBeNull();
    const m = new Matrix4();
    const p = pet as unknown as InstancedMesh;
    expect(p.count).toBe(1);
    p.getMatrixAt(0, m);
    const pos = new Vector3();
    const scl = new Vector3();
    m.decompose(pos, new Quaternion(), scl);
    expect(pos.x - ctx.player.renderX).toBeGreaterThan(0.6);
    expect(scl.x).toBeGreaterThan(1.5);
  });
});

/**
 * QA R3-09: the first pet sat on the miner's head in vertical shafts (the trail runs straight up
 * above him) and rode on his helmet in the lift (it lagged above him on the way down).
 */
describe('pets sit at his feet in shafts and in the lift (QA R3-09)', () => {
  it('petTarget: a sideways trail is unchanged; a vertical one moves to a seat at his feet, beside him', () => {
    const out = { x: 0, y: 0, w: 0 };
    const fx = 25.5;
    const fy = -40;
    // Sideways tunnel: the trail point behind him, unchanged.
    petTarget(0, fx, fy, fx - 0.58, fy, out);
    expect(out).toEqual({ x: fx - 0.58, y: fy, w: 0 });
    petTarget(1, fx, fy, fx + 1.16, fy + 0.02, out);
    expect(out.w).toBe(0);
    expect(out.x).toBeCloseTo(fx + 1.16, 6);
    // A 45° staircase stays on the trail too.
    petTarget(0, fx, fy, fx - 0.41, fy + 0.41, out);
    expect(out.w).toBe(0);
    // Straight up a shaft (and straight down after a ride up): his feet, 0.35..0.45 to a side.
    for (const dir of [1, -1]) {
      const sides: number[] = [];
      for (let i = 0; i < 5; i++) {
        petTarget(i, fx, fy, fx, fy + dir * 0.58 * (i + 1), out);
        expect(out.w).toBe(1);
        const side = out.x - fx;
        expect(Math.abs(side), `pet ${i}`).toBeGreaterThanOrEqual(0.35);
        expect(Math.abs(side), `pet ${i}`).toBeLessThanOrEqual(0.45);
        expect(out.y - fy).toBeCloseTo(PET_SEAT.feetY, 6); // at his feet, well below his head (~0.9)
        sides.push(Math.sign(side));
      }
      expect(sides.slice(0, 2)).toEqual([-1, 1]); // the first two pets on either side of him
    }
    // Lift seats stay inside the cage bars (half-width 0.49).
    for (let i = 0; i < 5; i++) expect(Math.abs(liftSeatX(i)) + 0.05).toBeLessThan(0.49);
    expect(Math.abs(shaftSeatX(4))).toBeLessThanOrEqual(0.45);
  });

  function petRig() {
    const ctx = createTestCtx();
    ctx.pets.equippedPets = () => [
      { id: 1, species: 0, rarity: 0, stars: 0 },
      { id: 2, species: 0, rarity: 0, stars: 0 },
    ];
    const p = ctx.player as unknown as { x: number; y: number; renderX: number; renderY: number; atSurface: boolean; mode: string; lift: { state: string } };
    p.atSurface = false;
    const ch = createCharacters(ctx);
    ch.init();
    const at = (cx: number, row: number) => {
      p.x = Math.floor(cx);
      p.y = Math.round(row);
      p.renderX = cx;
      p.renderY = -(row + 0.5);
    };
    const pets = () => {
      let mesh: InstancedMesh | null = null;
      ctx.render.scene.traverse((o) => {
        if (o.name.startsWith('pet-') && o instanceof InstancedMesh) mesh = o;
      });
      const m = mesh as unknown as InstancedMesh;
      const out: Vector3[] = [];
      const mat = new Matrix4();
      for (let i = 0; i < m.count; i++) {
        m.getMatrixAt(i, mat);
        const v = new Vector3();
        mat.decompose(v, new Quaternion(), new Vector3());
        out.push(v);
      }
      return out;
    };
    /** Feet of the miner in world space (characters.ts: renderY - 0.5). */
    const feet = () => ({ x: p.renderX, y: p.renderY - 0.5 });
    return { ctx, ch, p, at, pets, feet };
  }

  it('digging straight down a shaft: both pets sit beside his feet, never on his head', () => {
    const r = petRig();
    // Walk in from the side, then dig down 8 cells (one every 0.4 s).
    for (let i = 0; i <= 30; i++) {
      r.at(22.5 + i * 0.1, 30);
      r.ch.update(1 / 60, 1);
    }
    for (let d = 1; d <= 8; d++) {
      for (let f = 0; f < 24; f++) {
        const fall = Math.min(1, f / 6);
        r.at(25.5, 30 + d - 1 + fall);
        r.ch.update(1 / 60, 1);
      }
    }
    for (let f = 0; f < 60; f++) r.ch.update(1 / 60, 1);
    const ft = r.feet();
    const pets = r.pets();
    expect(pets.length).toBe(2);
    for (const v of pets) {
      expect(Math.abs(v.x - ft.x)).toBeGreaterThanOrEqual(0.33);
      expect(Math.abs(v.x - ft.x)).toBeLessThanOrEqual(0.47);
      expect(v.y - ft.y).toBeLessThan(0.15); // feet height (plus bob), not head height (~0.9)
    }
    expect(Math.sign(pets[0].x - ft.x)).toBe(-Math.sign(pets[1].x - ft.x));
  });

  it('a sideways tunnel keeps the conga line behind him', () => {
    const r = petRig();
    for (let i = 0; i <= 120; i++) {
      r.at(20.5 + i * 0.05, 30);
      r.ch.update(1 / 60, 1);
    }
    for (let f = 0; f < 60; f++) r.ch.update(1 / 60, 1); // stop and let them catch up
    const ft = r.feet();
    const pets = r.pets();
    expect(pets[0].x).toBeCloseTo(ft.x - 0.58, 1);
    expect(pets[1].x).toBeCloseTo(ft.x - 1.16, 1);
    for (const v of pets) expect(Math.abs(v.y - ft.y)).toBeLessThan(0.08);
  });

  it('riding the lift down fast: the pets stay seated at his feet in the cage, on its plane', () => {
    const r = petRig();
    r.at(25.5, 10);
    for (let f = 0; f < 30; f++) r.ch.update(1 / 60, 1);
    r.p.mode = 'lift';
    r.p.lift.state = 'down';
    let worst = 0;
    for (let f = 0; f < 180; f++) {
      r.at(25.5, 10 + f * (30 / 60)); // 30 rows per second
      r.ch.update(1 / 60, 1);
      if (f < 20) continue; // settling into the seats
      const ft = r.feet();
      for (const v of r.pets()) {
        worst = Math.max(worst, Math.abs(v.y - ft.y));
        expect(Math.abs(v.x - ft.x)).toBeLessThanOrEqual(0.45);
      }
    }
    expect(worst).toBeLessThan(0.12); // no lag up onto his helmet
    for (const v of r.pets()) expect(v.z).toBeCloseTo(PET_LIFT_Z, 1);
  });
});
