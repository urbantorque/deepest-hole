import { describe, expect, it } from 'vitest';
import { BALANCE } from '../src/config/balance';
import { FakeWorld, createTestCtx, noopEconomy, noopMechanics, noopPlayer } from '../src/core/testing';
import { Vector3 } from 'three';
import { CAPTURE_CHIN_ABOVE_FLOOR, CAPTURE_HEADROOM, CAVERN_PREBUILD_ROWS, GERALD_STALACTITE_CLEARANCE, createRender, geraldKeepOut } from '../src/render/renderer';
import { buildCavernGeometry } from '../src/render/cavern';
import { CameraRig } from '../src/render/camera';
import { SPAWN_X } from '../src/core/field';
import { geraldRoot } from '../src/characters/gerald';
import { GERALD_FACE } from '../src/characters/geraldModel';
import type { BufferGeometry } from 'three';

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

describe('perf split (QA R2-16)', () => {
  it('render() reports its scene-update JS and the three.js call separately', () => {
    const { r, place, frames } = setup();
    place(25, 40);
    frames(3);
    const t = r.frameTimings!;
    expect(t).toBeDefined();
    expect(t.jsMs).toBeGreaterThan(0); // chunk jobs, contents, particles, camera ran
    expect(t.drawMs).toBeGreaterThanOrEqual(0); // no WebGL in Node: the draw is skipped
    expect(t.drawMs).toBeLessThan(1);
    // The same object every frame (no allocation; read it, don't keep it).
    frames(1);
    expect(r.frameTimings).toBe(t);
  });

  it('FixedLoop splits the render hook into game JS and the three.js call; update is known in the hook', async () => {
    const { FixedLoop } = await import('../src/core/loop');
    const g = globalThis as unknown as { requestAnimationFrame?: unknown; cancelAnimationFrame?: unknown };
    const prevRaf = g.requestAnimationFrame;
    const prevCaf = g.cancelAnimationFrame;
    let cb: ((t: number) => void) | null = null;
    g.requestAnimationFrame = (f: (t: number) => void) => {
      cb = f;
      return 1;
    };
    g.cancelAnimationFrame = () => {};
    const busy = (ms: number) => {
      const end = performance.now() + ms;
      while (performance.now() < end) {
        /* spin */
      }
    };
    try {
      let seenUpdate = -1;
      const loop: InstanceType<typeof FixedLoop> = new FixedLoop({
        step: () => busy(1),
        render: () => {
          seenUpdate = loop.stats.lastUpdateMs;
          busy(2); // game JS in the hook
          const d0 = performance.now();
          busy(3); // "three.js"
          loop.frameDrawMs = performance.now() - d0;
        },
      });
      loop.start();
      cb!(0);
      cb!(1000 / 60 + 0.01);
      const s = loop.stats;
      expect(s.lastUpdateMs).toBeGreaterThanOrEqual(0.9);
      expect(seenUpdate).toBe(s.lastUpdateMs);
      expect(s.lastDrawMs).toBeGreaterThanOrEqual(2.9);
      expect(s.lastHookJsMs).toBeGreaterThanOrEqual(1.9);
      expect(s.lastHookJsMs).toBeLessThan(s.lastRenderMs);
      expect(s.lastHookJsMs + s.lastDrawMs).toBeCloseTo(s.lastRenderMs, 6);
      expect(s.lastGameJsMs).toBeCloseTo(s.lastUpdateMs + s.lastHookJsMs, 6);
      expect(s.drawMs).toBeGreaterThanOrEqual(s.lastDrawMs);
      loop.stop();
    } finally {
      g.requestAnimationFrame = prevRaf;
      g.cancelAnimationFrame = prevCaf;
    }
  });
});

describe("Gerald's cavern keeps stalactites off his head (QA R2-30)", () => {
  const G = BALANCE.gerald;
  const k = geraldKeepOut(G.cavernTopRow, G.cavernRows);
  const yTop = -G.cavernTopRow;
  const yBot = -(G.cavernTopRow + G.cavernRows);
  /** Stalactite vertices (below the ceiling, off the back wall, upper part of the cavern) over Gerald that come closer than the clearance (any depth). */
  function spears(g: BufferGeometry): { bad: number; tips: number } {
    const a = g.getAttribute('position').array as Float32Array;
    let bad = 0;
    let tips = 0;
    for (let i = 0; i < a.length; i += 3) {
      const x = a[i];
      const y = a[i + 1];
      const z = a[i + 2];
      if (y >= yTop - 1e-3 || z < -15.5 || y < yBot + 4) continue;
      tips++;
      const dx = (x - k.cx) / k.rx;
      if (dx * dx >= 1) continue;
      const top = k.cy + k.ry * Math.sqrt(1 - dx * dx);
      if (y < top + k.clearance - 1e-6) bad++;
    }
    return { bad, tips };
  }

  it('no stalactite comes within the clearance of his body, at any depth (the hero shot camera sees past him)', () => {
    const g = buildCavernGeometry(G.cavernTopRow, G.cavernRows, k);
    const r = spears(g);
    expect(r.bad).toBe(0);
    expect(r.tips).toBeGreaterThan(5); // the cavern still has its stalactites, away from him
    expect(k.clearance).toBe(GERALD_STALACTITE_CLEARANCE);
    // The old shell (no keep-out) did spear him: the check above is the one QA's shot failed.
    expect(spears(buildCavernGeometry(G.cavernTopRow, G.cavernRows)).bad).toBeGreaterThan(0);
  });

  it('his head clears the ceiling, and the keep-out matches the model', () => {
    // Body top, stretched by breathing and the yawn (~6%, scaled about his root on the floor), stays under the ceiling.
    expect(yBot + (k.cy + k.ry - yBot) * 1.062).toBeLessThan(yTop);
    expect(k.cy - k.ry).toBeLessThan(yBot + 0.01); // sits on the floor (his belly dips under it)
  });

  it('the renderer builds the cavern with the keep-out (idle prebuild and teleport paths)', () => {
    const { r, place, frames } = setup();
    place(25, G.cavernTopRow + 4);
    frames(2);
    const cav = r.scene.getObjectByName('gerald-cavern') as unknown as { geometry: BufferGeometry } | undefined;
    expect(cav).toBeDefined();
    expect(spears(cav!.geometry).bad).toBe(0);
  });

  /**
   * (review) Screen space, as the camera sees it: on-screen stalactite vertices whose camera ray
   * meets Gerald's body (breathing included) look as if they touch or spear him.
   */
  function onScreenOverlaps(g: BufferGeometry, rig: CameraRig): { on: number; hit: number } {
    const a = g.getAttribute('position').array as Float32Array;
    const cam = rig.camera.position;
    const s = 1.022; // breathing, scaled about his root on the floor
    const c = { x: k.cx, y: yBot + (k.cy - yBot) * s, z: k.cz };
    const rr = { x: k.rx, y: k.ry * s, z: k.rz };
    const v = new Vector3();
    const d = new Vector3();
    let on = 0;
    let hit = 0;
    for (let i = 0; i < a.length; i += 3) {
      const y = a[i + 1];
      const z = a[i + 2];
      if (y >= yTop - 1e-3 || z < -15.5 || y < yBot + 4) continue;
      v.set(a[i], y, z).project(rig.camera);
      if (Math.abs(v.x) > 1 || Math.abs(v.y) > 1 || v.z > 1) continue;
      on++;
      d.set(a[i], y, z).sub(cam).normalize();
      const ox = (cam.x - c.x) / rr.x;
      const oy = (cam.y - c.y) / rr.y;
      const oz = (cam.z - c.z) / rr.z;
      const dx = d.x / rr.x;
      const dy = d.y / rr.y;
      const dz = d.z / rr.z;
      const A = dx * dx + dy * dy + dz * dz;
      const B = 2 * (ox * dx + oy * dy + oz * dz);
      const C = ox * ox + oy * oy + oz * oz - 1;
      if (B * B - 4 * A * C >= 0) hit++;
    }
    return { on, hit };
  }

  it('(review) in the hero shot and the reveal close-up no stalactite overlaps him on screen, at any aspect', () => {
    const fixed = buildCavernGeometry(G.cavernTopRow, G.cavernRows, k);
    const old = buildCavernGeometry(G.cavernTopRow, G.cavernRows);
    const root = geraldRoot(G.cavernTopRow, G.cavernRows);
    // The miner staged as main.ts stageCapture does (two rows above the cavern roof).
    const py = -(G.cavernTopRow - 2);
    for (const aspect of [1920 / 1080, 800 / 450, 4 / 3, 21 / 9]) {
      const views: CameraRig[] = [];
      const hero = new CameraRig();
      hero.setAspect(aspect);
      hero.capture = true;
      hero.frameCapture(SPAWN_X + 0.5, py + CAPTURE_HEADROOM, yBot + CAPTURE_CHIN_ABOVE_FLOOR);
      views.push(hero);
      // The reveal / cinematic focus on his face, with the miner at the roof or on the floor.
      for (const row of [G.cavernTopRow, G.cavernTopRow + G.cavernRows - 1]) {
        const rig = new CameraRig();
        rig.setAspect(aspect);
        rig.focus(root.x, root.y + GERALD_FACE.eyeY - 1.6, 100, BALANCE.gerald.revealZoom);
        views.push(rig);
        for (let i = 0; i < 600; i++) rig.update({ px: SPAWN_X + 0.5, py: -(row + 0.5), dt: 1 / 60, realTime: i / 60 });
      }
      for (let i = 0; i < 200; i++) hero.update({ px: SPAWN_X + 0.5, py, dt: 1 / 60, realTime: i / 60 });
      for (const rig of views) {
        const r = onScreenOverlaps(fixed, rig);
        expect(r.on, `aspect ${aspect.toFixed(2)}`).toBeGreaterThan(5); // stalactites still frame the shot
        expect(r.hit, `aspect ${aspect.toFixed(2)} cam y ${rig.camera.position.y.toFixed(1)}`).toBe(0);
        // The shell without the keep-out fails this check (QA R2-30's hero shot).
        expect(onScreenOverlaps(old, rig).hit).toBeGreaterThan(0);
      }
    }
  });
});

describe('perf instrumentation (QA R3-02)', () => {
  it('render() also reports its chunk, contents and particle parts (within jsMs)', () => {
    const { r, place, frames } = setup();
    place(25, 40);
    frames(3);
    const t = r.frameTimings!;
    for (const k of ['chunksMs', 'contentsMs', 'particlesMs'] as const) {
      expect(t[k], k).toBeGreaterThanOrEqual(0);
      expect(t[k]!, k).toBeLessThanOrEqual(t.jsMs + 1e-6);
    }
    expect(t.chunksMs! + t.contentsMs! + t.particlesMs!).toBeLessThanOrEqual(t.jsMs + 1e-6);
  });

  it('ui.update books its parts only while the probe is on, and they add up to the call', async () => {
    const { UI_PART_NAMES, uiParts } = await import('../src/core/loop');
    const { harness } = await import('../src/ui/dev/harness');
    const h = harness();
    h.frames(0.5);
    expect([...uiParts.ms].every((v) => v === 0)).toBe(true); // probe off: nothing timed
    uiParts.on = true;
    try {
      let sum = 0;
      let total = 0;
      for (let i = 0; i < 30; i++) {
        uiParts.clear();
        const t0 = performance.now();
        h.ui.update(1 / 60);
        total += performance.now() - t0;
        for (let k = 0; k < UI_PART_NAMES.length; k++) sum += uiParts.ms[k];
      }
      expect(sum).toBeGreaterThan(0);
      expect(sum).toBeLessThanOrEqual(total + 1e-6);
      // The 10 Hz pass ran at least once in 30 frames, so its parts were timed too.
      expect(UI_PART_NAMES).toContain('Board');
    } finally {
      uiParts.on = false;
      uiParts.clear();
    }
  });

  it('idle-callback work is metered per source (chunk prefetch, IdleJobs)', async () => {
    const { IDLE_CHUNKS, IDLE_JOBS, IdleJobs, idleMeter } = await import('../src/render/idle');
    idleMeter.reset();
    const q: ((d: { didTimeout: boolean; timeRemaining(): number }) => void)[] = [];
    const jobs = new IdleJobs((fn) => void q.push(fn));
    let ran = 0;
    jobs.add(() => {
      ran++;
      let x = 0;
      for (let i = 0; i < 2e5; i++) x += Math.sqrt(i);
      if (x < 0) ran = -1;
    });
    q.shift()!({ didTimeout: false, timeRemaining: () => 20 });
    expect(ran).toBe(1);
    expect(idleMeter.n[IDLE_JOBS]).toBe(1);
    expect(idleMeter.ms[IDLE_JOBS]).toBeGreaterThan(0);
    expect(idleMeter.take()).toBeGreaterThan(0);
    expect(idleMeter.take()).toBe(0); // taken once per frame by the probe
    // A chunk prefetch job in idle time.
    const { Group, MeshBasicMaterial } = await import('three');
    const { EventBus } = await import('../src/core/events');
    const { ChunkManager } = await import('../src/render/chunks');
    const world = new FakeWorld(new EventBus());
    const cq: ((d: { didTimeout: boolean; timeRemaining(): number }) => void)[] = [];
    const mgr = new ChunkManager(new Group(), new MeshBasicMaterial(), (x, y, out) => world.getCell(x, y, out), {
      chunkRows: BALANCE.perf.chunkRows, screens: 2, maxBuildsPerFrame: 1, idle: (fn) => void cq.push(fn), mesh: { seed: 1, cavernTop: 1000, cavernRows: 14, decor: false },
    });
    for (let i = 0; i < 20; i++) mgr.update(103.5, 12.375);
    cq.shift()!({ didTimeout: true, timeRemaining: () => 0 });
    expect(mgr.idleJobs).toBe(1);
    expect(idleMeter.n[IDLE_CHUNKS]).toBe(1);
    idleMeter.reset();
  });
});
