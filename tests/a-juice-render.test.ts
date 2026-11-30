/**
 * Lane A: dig feel wired through the renderer (ROADMAP Phase 1): persistent cracks from
 * PlayerApi.damaged, impact kick + render-only hold on breaks, tool-tier hit effects, ore pops,
 * capture mode and world reset. Plus the miner's heavy-break squash (src/characters/miner.ts).
 */
import { describe, expect, it } from 'vitest';
import { MeshBasicMaterial } from 'three';
import { BALANCE } from '../src/config/balance';
import type { DamagedCellView, PlayerApi } from '../src/core/contracts';
import type { GameEvents } from '../src/core/events';
import { FakeWorld, createTestCtx, noopEconomy, noopPlayer } from '../src/core/testing';
import { HEAVY_BREAK_S, IMPACT_SQUASH_S, MinerModel, heavyBreakStrength, impactSquash } from '../src/characters/miner';
import { createRender } from '../src/render/renderer';
import { HOLD_MAX_S, HOLD_MIN_S } from '../src/render/juice';
import { P_DEBRIS, P_EMBER, P_GEM, P_PUFF, P_SPARK, P_SPARKLE, type Particles } from '../src/render/particles';

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

function setup() {
  const ctx = createTestCtx();
  const player = noopPlayer() as Mutable<PlayerApi>;
  ctx.player = player;
  let cells: DamagedCellView[] = [];
  player.damaged = (out) => {
    const n = Math.min(out.length, cells.length);
    for (let i = 0; i < n; i++) {
      out[i].x = cells[i].x;
      out[i].y = cells[i].y;
      out[i].progress = cells[i].progress;
    }
    return n;
  };
  const r = createRender(ctx);
  ctx.render = r;
  const world = ctx.world as FakeWorld;
  const place = (x: number, y: number) => {
    player.teleport(x, y);
    player.renderX = x + 0.5;
    player.renderY = -(y + 0.5);
  };
  const frames = (n: number) => {
    for (let i = 0; i < n; i++) {
      ctx.clock.advance(1 / 60);
      r.render(1, 1000 / 60);
    }
  };
  const setDamaged = (c: DamagedCellView[]) => {
    cells = c;
  };
  return { ctx, r, world, player, place, frames, setDamaged };
}

function countKind(p: Particles, kind: number): number {
  let n = 0;
  for (let i = 0; i < p.alive; i++) if (p.kind[i] === kind) n++;
  return n;
}

function oreEvent(x: number, y: number, rarity: 0 | 1 | 2 | 3 | 4 | 5 | 6): GameEvents['ore:collected'] {
  return { x, y, rarity, mutation: 0, goldRush: false, value: 1, layer: 0 };
}

const MAGMA_ROW = BALANCE.layers[5].startDepth + 25;

describe('persistent crack stages through the renderer (CUT_CORNERS #5)', () => {
  it('keeps the crack on a remembered cell after release, fainter, until the damage is forgotten', () => {
    const { r, player, place, frames, setDamaged } = setup();
    place(25, 60);
    frames(2);
    player.mode = 'dig';
    player.digTarget = { x: 25, y: 61, progress: 0.6 };
    setDamaged([
      { x: 25, y: 61, progress: 0.6 },
      { x: 24, y: 60, progress: 0.3 },
    ]);
    frames(1);
    const crack = r.internals.crack;
    expect(crack.shown).toBe(2);
    player.digTarget = null; // released: damage is kept for 2 s
    frames(1);
    expect(crack.shown).toBe(2);
    expect(crack.opacityOf(0)).toBeLessThan(0.6);
    setDamaged([]); // forgotten
    frames(1);
    expect(crack.shown).toBe(0);
  });
});

describe('impact kick and hold on breaks', () => {
  it('a 1 s Magma down-dig kicks the camera down and holds particles for 40-70 ms', () => {
    const { ctx, r, world, place, frames } = setup();
    ctx.economy = { ...noopEconomy(), digPower: () => BALANCE.layers[5].hp }; // exactly 1 s
    place(25, MAGMA_ROW);
    frames(30);
    world.breakCell(25, MAGMA_ROW + 1, 'dig');
    const hold = r.internals.holdLeft();
    expect(hold).toBeGreaterThanOrEqual(HOLD_MIN_S);
    expect(hold).toBeLessThanOrEqual(HOLD_MAX_S);
    const p = r.internals.particles;
    expect(countKind(p, P_DEBRIS)).toBeGreaterThanOrEqual(10);
    const n0 = p.alive;
    const x0 = Array.from(p.px.subarray(0, n0));
    const y0 = Array.from(p.py.subarray(0, n0));
    const moved = () => {
      let m = 0;
      for (let i = 0; i < n0; i++) m = Math.max(m, Math.hypot(p.px[i] - x0[i], p.py[i] - y0[i]));
      return m;
    };
    frames(1);
    expect(r.internals.rig.kickOffset.y).toBeLessThan(-0.08); // down-dig: camera down, hard
    expect(moved()).toBeLessThan(0.01); // held
    frames(6);
    expect(r.internals.holdLeft()).toBe(0);
    expect(moved()).toBeGreaterThan(0.08); // moving again
  });

  it('Topsoil with the Pickaxe is barely a nudge and gets no hold', () => {
    const { ctx, r, world, place, frames } = setup();
    ctx.economy = { ...noopEconomy(), digPower: () => BALANCE.tools.tiers[1].power };
    place(25, 5);
    frames(30);
    world.breakCell(25, 6, 'dig');
    expect(r.internals.holdLeft()).toBe(0);
    frames(1);
    const k = r.internals.rig.kickOffset;
    expect(k.y).toBeLessThan(0);
    expect(Math.abs(k.y)).toBeLessThan(0.03);
  });

  it('a side-dig kicks toward the dug side; pet breaks kick softer and never hold', () => {
    const { ctx, r, world, place, frames } = setup();
    ctx.economy = { ...noopEconomy(), digPower: () => 1 };
    place(25, 60);
    frames(30);
    world.breakCell(26, 60, 'dig');
    frames(1);
    const full = r.internals.rig.kickOffset.x;
    expect(full).toBeGreaterThan(0);
    frames(60);
    world.breakCell(24, 60, 'pet');
    expect(r.internals.holdLeft()).toBe(0);
    frames(1);
    const pet = r.internals.rig.kickOffset.x;
    expect(pet).toBeLessThan(0);
    expect(Math.abs(pet)).toBeLessThan(Math.abs(full));
  });
});

describe('tool-tier hit effects on block:hit', () => {
  const hit = (x: number, y: number): GameEvents['block:hit'] => ({ x, y, layer: 2, progress: 0.4, hp: 8 });

  it('Shovel/Pickaxe: chips plus a dust puff; drills: 2-4 sparks; lasers: embers plus a scorch', () => {
    const { ctx, r, player, place, frames } = setup();
    const p = r.internals.particles;
    place(25, 80);
    frames(10);
    ctx.state.tool.tier = 1;
    ctx.bus.emit('block:hit', hit(25, 81));
    expect(countKind(p, P_DEBRIS)).toBe(3);
    expect(countKind(p, P_PUFF)).toBe(1);
    // Chips start on the target's top face (the face nearest the miner).
    for (let i = 0; i < p.alive; i++) if (p.kind[i] === P_DEBRIS) expect(Math.abs(p.py[i] + 81)).toBeLessThan(0.1);
    frames(60);
    expect(p.alive).toBe(0);

    for (const [tier, n] of [
      [2, 2],
      [3, 3],
      [5, 4],
    ] as const) {
      ctx.state.tool.tier = tier;
      ctx.bus.emit('block:hit', hit(25, 81));
      expect(countKind(p, P_SPARK)).toBe(n);
      frames(60);
    }

    ctx.state.tool.tier = 6;
    player.mode = 'dig';
    player.digTarget = { x: 25, y: 81, progress: 0.9 };
    ctx.bus.emit('block:hit', hit(25, 81));
    expect(countKind(p, P_EMBER)).toBeGreaterThanOrEqual(1);
    frames(20);
    expect(p.scorchAlpha).toBeGreaterThan(0.8); // brightens with progress
    player.digTarget = null;
    frames(20);
    expect(p.scorchAlpha).toBe(0);
  });

  it('gates hits so the pool never saturates', () => {
    const { ctx, r, place, frames } = setup();
    const p = r.internals.particles;
    place(25, 80);
    frames(10);
    ctx.state.tool.tier = 5;
    ctx.bus.emit('block:hit', hit(25, 81));
    ctx.bus.emit('block:hit', hit(25, 81)); // same frame: gated
    expect(countKind(p, P_SPARK)).toBe(4);
    // 10 s of the fastest digging: a hit every frame, a break every 0.1 s, ore every break.
    ctx.economy = { ...noopEconomy(), digPower: () => 900 };
    let peak = 0;
    for (let f = 0; f < 600; f++) {
      ctx.bus.emit('block:hit', hit(25, 81));
      if (f % 6 === 0) {
        ctx.bus.emit('block:broken', { x: 25, y: 81, layer: 2, wall: false, special: 0, ore: 2, crystalColor: -1, faultId: -1, findId: -1, fossilSet: -1, fossilPiece: -1, roomId: -1, cause: 'dig' });
        ctx.bus.emit('ore:collected', oreEvent(25, 81, 3));
      }
      frames(1);
      peak = Math.max(peak, p.alive);
      expect(p.alive).toBeLessThanOrEqual(BALANCE.perf.maxParticles);
    }
    expect(peak).toBeLessThan(BALANCE.perf.maxParticles); // headroom left at full tilt
  });
});

describe('ore pop on ore:collected', () => {
  it('pops 1 / 2 / 3 gems by rarity, with a sparkle for Rare and up', () => {
    const { ctx, r, place, frames } = setup();
    const p = r.internals.particles;
    place(25, 60);
    frames(5);
    ctx.bus.emit('ore:collected', oreEvent(25, 61, 1));
    expect(countKind(p, P_GEM)).toBe(1);
    expect(countKind(p, P_SPARKLE)).toBe(0);
    ctx.bus.emit('ore:collected', oreEvent(25, 61, 2));
    expect(countKind(p, P_GEM)).toBe(3);
    expect(countKind(p, P_SPARKLE)).toBeGreaterThan(0);
    ctx.bus.emit('ore:collected', oreEvent(25, 61, 4));
    expect(countKind(p, P_GEM)).toBe(6);
  });
  it('pulled ore (Void drift, Magnet) already drifts to the miner, so it skips the pop', () => {
    const { ctx, r, place, frames } = setup();
    const p = r.internals.particles;
    place(25, 60);
    frames(5);
    ctx.bus.emit('ore:pulled', { x: 26, y: 61, rarity: 0, cause: 'magnet' });
    ctx.bus.emit('ore:collected', oreEvent(26, 61, 0));
    expect(countKind(p, P_GEM)).toBe(0);
  });
});

describe('capture mode and world reset', () => {
  it('capture mode shows no juice: no hit fx, debris, gems, cracks, kick or hold', () => {
    const { ctx, r, world, player, place, frames, setDamaged } = setup();
    ctx.economy = { ...noopEconomy(), digPower: () => 1 };
    place(25, 60);
    frames(5);
    r.setCaptureMode(true);
    player.digTarget = { x: 25, y: 61, progress: 0.6 };
    setDamaged([{ x: 25, y: 61, progress: 0.6 }]);
    ctx.state.tool.tier = 6;
    ctx.bus.emit('block:hit', { x: 25, y: 61, layer: 2, progress: 0.6, hp: 8 });
    world.breakCell(25, 61, 'dig');
    ctx.bus.emit('ore:collected', oreEvent(25, 61, 4));
    frames(1);
    const p = r.internals.particles;
    expect(p.alive).toBe(0);
    expect(p.scorchAlpha).toBe(0);
    expect(r.internals.holdLeft()).toBe(0);
    expect(r.internals.crack.shown).toBe(0);
    expect(r.internals.rig.kickOffset.y).toBe(0);
  });
  it('world:reset clears the pools, cracks, kick and hold', () => {
    const { ctx, r, world, place, frames, setDamaged, player } = setup();
    ctx.economy = { ...noopEconomy(), digPower: () => 1 };
    place(25, MAGMA_ROW);
    frames(30);
    player.digTarget = { x: 25, y: MAGMA_ROW + 2, progress: 0.5 };
    setDamaged([{ x: 25, y: MAGMA_ROW + 2, progress: 0.5 }]);
    world.breakCell(25, MAGMA_ROW + 1, 'dig');
    expect(r.internals.holdLeft()).toBeGreaterThan(0);
    frames(1);
    ctx.bus.emit('world:reset', { fieldNumber: 2 });
    expect(r.internals.particles.alive).toBe(0);
    expect(r.internals.holdLeft()).toBe(0);
    expect(r.internals.crack.shown).toBe(0);
    expect(r.internals.rig.kickOffset.y).toBe(0);
  });
});

describe("miner's heavy-break squash (src/characters/miner.ts)", () => {
  function fakePlayer() {
    const cells: DamagedCellView[] = [];
    const p = {
      ...noopPlayer(),
      mode: 'dig' as PlayerApi['mode'],
      renderX: 25.5,
      renderY: -60.5,
      x: 25,
      y: 60,
      digTarget: null as PlayerApi['digTarget'],
      damaged(out: DamagedCellView[]): number {
        const n = Math.min(out.length, cells.length);
        for (let i = 0; i < n; i++) Object.assign(out[i], cells[i]);
        return n;
      },
    };
    return { p, cells };
  }
  /** Dig (25, 61) for `seconds` per block at 60 fps, up to progress `upTo`. */
  function dig(m: MinerModel, p: ReturnType<typeof fakePlayer>['p'], seconds: number, upTo: number): void {
    const t = { x: 25, y: 61, progress: 0 };
    p.digTarget = t;
    while (t.progress < upTo) {
      t.progress = Math.min(upTo, t.progress + 1 / 60 / seconds);
      m.update(1 / 60, p as unknown as PlayerApi, 3);
    }
  }

  it('the squash snaps in, springs back through rest and settles', () => {
    expect(impactSquash(0)).toBe(1);
    expect(impactSquash(1)).toBe(0);
    expect(Math.abs(impactSquash(1 / 3))).toBeLessThan(1e-9);
    expect(impactSquash(0.6)).toBeLessThan(0);
    expect(heavyBreakStrength(HEAVY_BREAK_S - 0.01)).toBe(0);
    expect(heavyBreakStrength(HEAVY_BREAK_S)).toBeGreaterThan(0);
    expect(heavyBreakStrength(30)).toBe(1);
  });

  it('a slow block that breaks lands with the heavy squash; a release or a fast block does not', () => {
    const mat = new MeshBasicMaterial();
    // Heavy: 1 s per block, broken (no longer remembered).
    let m = new MinerModel(mat, mat);
    let f = fakePlayer();
    dig(m, f.p, 1, 0.98);
    f.p.digTarget = null;
    m.update(1 / 60, f.p as unknown as PlayerApi, 3);
    expect(m.impacting).toBe(true);
    for (let i = 0; i < Math.ceil(IMPACT_SQUASH_S * 60) + 1; i++) m.update(1 / 60, f.p as unknown as PlayerApi, 3);
    expect(m.impacting).toBe(false);

    // Released at 80%: the cell is still remembered, so no impact.
    m = new MinerModel(mat, mat);
    f = fakePlayer();
    dig(m, f.p, 1, 0.8);
    f.cells.push({ x: 25, y: 61, progress: 0.8 });
    f.p.digTarget = null;
    m.update(1 / 60, f.p as unknown as PlayerApi, 3);
    expect(m.impacting).toBe(false);

    // Fast block (0.1 s): the normal strike squash only.
    m = new MinerModel(mat, mat);
    f = fakePlayer();
    dig(m, f.p, 0.1, 0.95);
    f.p.digTarget = null;
    m.update(1 / 60, f.p as unknown as PlayerApi, 3);
    expect(m.impacting).toBe(false);
  });
});
