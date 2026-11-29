import { describe, expect, it } from 'vitest';
import { BALANCE } from '../src/config/balance';
import { FakeWorld, createTestCtx, noopEconomy, noopMechanics, noopPlayer } from '../src/core/testing';
import { Vector3 } from 'three';
import { CAVERN_PREBUILD_ROWS, createRender } from '../src/render/renderer';

function setup() {
  const ctx = createTestCtx();
  const player = noopPlayer();
  ctx.player = player;
  const world = ctx.world as FakeWorld;
  const base = world.gen;
  world.gen = (x, y, out) => {
    base(x, y, out);
    if (out.solid && x === 25 && y % 7 === 3) out.ore = (y % 5) as 0 | 1 | 2 | 3 | 4;
  };
  const r = createRender(ctx);
  ctx.render = r;
  const place = (x: number, y: number) => {
    player.teleport(x, y);
    (player as { renderX: number }).renderX = x + 0.5;
    (player as { renderY: number }).renderY = -(y + 0.5);
  };
  const frames = (n: number) => {
    for (let i = 0; i < n; i++) {
      ctx.clock.advance(1 / 60);
      r.render(1, 1000 / 60);
    }
  };
  return { ctx, r, world, place, frames };
}

describe('renderer without WebGL (Node)', () => {
  it('builds the chunk window around the player one chunk per frame', () => {
    const { r, place, frames } = setup();
    place(25, 60);
    frames(1);
    expect(r.internals.chunks.lastBuilds).toBe(1);
    frames(20);
    const s = r.stats();
    expect(s.chunks).toBeGreaterThanOrEqual(3);
    expect(s.chunks).toBeLessThanOrEqual(8);
    expect(r.internals.chunks.pending).toBe(0);
    expect(r.internals.contents.instances).toBeGreaterThan(0);
  });

  it("re-meshes on 'block:broken' within the one-rebuild-per-frame budget", () => {
    const { r, world, place, frames } = setup();
    place(25, 60);
    frames(30);
    const before = r.internals.chunks.builds;
    world.breakCell(25, 61, 'dig');
    world.breakCell(24, 61, 'dig');
    world.breakCell(26, 61, 'dig');
    frames(1);
    expect(r.internals.chunks.lastBuilds).toBe(1);
    frames(5);
    expect(r.internals.chunks.builds - before).toBe(1);
    expect(r.internals.particles.alive).toBeGreaterThan(0);
  });

  it('never exceeds the particle pool (<= 200 alive)', () => {
    const { r, place, frames } = setup();
    place(25, 60);
    frames(2);
    for (let i = 0; i < 100; i++) {
      r.particles.burst(25.5, -60.5, 0xffffff, 20, 1);
      r.internals.particles.poof(25.5, -60.5);
    }
    r.particles.ambient('gold');
    frames(3);
    expect(r.internals.particles.alive).toBeLessThanOrEqual(BALANCE.perf.maxParticles);
    frames(240);
    expect(r.internals.particles.alive).toBeLessThanOrEqual(BALANCE.perf.maxParticles);
  });

  it('worldToScreen and screenToCell agree on the cut plane', () => {
    const { r, place, frames } = setup();
    place(25, 60);
    frames(30);
    const scr = { x: 0, y: 0 };
    const cell = { x: 0, y: 0 };
    for (const [cx, cy] of [
      [25, 60],
      [22, 58],
      [28, 63],
    ]) {
      expect(r.worldToScreen(cx + 0.5, -(cy + 0.5), scr)).toBe(true);
      r.screenToCell(scr.x, scr.y, cell);
      expect(cell).toEqual({ x: cx, y: cy });
    }
    expect(r.worldToScreen(25.5, -400, scr)).toBe(false);
  });

  it('lamp radius follows economy.lampRadius() + mechanics.lampBonus()', () => {
    const { ctx, r, place, frames } = setup();
    ctx.economy = { ...noopEconomy(), lampRadius: () => 6 };
    ctx.mechanics = { ...noopMechanics(), lampBonus: () => 2 };
    place(25, 60);
    frames(120);
    expect(r.lamp.radius).toBeCloseTo(8, 1);
    expect(r.lamp.x).toBeCloseTo(25.5, 6);
    expect(r.lamp.y).toBeCloseTo(-60.5, 6);
  });

  it('capture mode frames rows around Gerald and focus() is temporary', () => {
    const { r, place, frames } = setup();
    place(25, 60);
    frames(5);
    r.setCaptureMode(true);
    frames(2);
    expect(r.internals.rig.centerRow).toBeGreaterThan(BALANCE.gerald.cavernTopRow - 12);
    expect(r.internals.rig.centerRow).toBeLessThan(BALANCE.gerald.cavernTopRow);
    r.setCaptureMode(false);
    frames(2);
    expect(r.internals.rig.centerRow).toBeLessThan(100);
  });

  it("capture mode fits the staged miner, his pet's ledge and Gerald's face (QA R1-20)", () => {
    const { r, place, frames } = setup();
    const G = BALANCE.gerald;
    place(25, G.cavernTopRow - 5); // where main.ts stages the hero shot
    frames(2);
    r.setCaptureMode(true);
    frames(2);
    const cam = r.internals.rig.camera;
    const frac = (x: number, y: number) => {
      const v = new Vector3(x, y, 0.5).project(cam);
      return { x: (v.x + 1) / 2, y: (1 - v.y) / 2 };
    };
    const miner = frac(25.5, -(G.cavernTopRow - 5 + 0.5));
    expect(miner.y).toBeGreaterThan(0.08);
    expect(miner.y).toBeLessThan(0.35);
    // Gerald's mouth (local y 5.25 above the cavern floor) is inside the frame, not cropped.
    const mouth = frac(25.5, -(G.cavernTopRow + G.cavernRows) + 5.25);
    expect(mouth.y).toBeGreaterThan(0.6);
    expect(mouth.y).toBeLessThan(0.97);
  });

  it("builds Gerald's cavern shell in idle time on the way down, before it is on screen (QA R1-11)", () => {
    const { r, place, frames } = setup();
    const G = BALANCE.gerald;
    place(25, G.cavernTopRow - CAVERN_PREBUILD_ROWS - 40);
    frames(3);
    expect(r.internals.cavernReady()).toBe(false);
    place(25, G.cavernTopRow - CAVERN_PREBUILD_ROWS + 20);
    frames(1); // queued this frame...
    frames(1); // ...built by the next idle tick (inline in Node)
    expect(r.internals.cavernReady()).toBe(true);
    expect(r.scene.getObjectByName('gerald-cavern')).toBeUndefined();
    place(25, G.cavernTopRow - 2);
    frames(2);
    expect(r.scene.getObjectByName('gerald-cavern')).toBeDefined();
  });

  it('createLitMaterial returns a vertex-colour material', () => {
    const { r } = setup();
    const m = r.createLitMaterial({ emissive: 0x112233 }) as unknown as { vertexColors: boolean };
    expect(m.vertexColors).toBe(true);
  });
});
