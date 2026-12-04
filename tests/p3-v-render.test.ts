/**
 * Lane V (Roadmap Phase 3): the renderer side of the Void art pass and the new cell looks, in Node
 * (no WebGL: render() runs the whole update path and skips the draw). Lane P's systems are faked:
 * the events are emitted by hand and FakeWorld stands in for setLode / lodeCell.
 */
import { describe, expect, it } from 'vitest';
import { ShaderLib } from 'three';
import { BALANCE } from '../src/config/balance';
import { FakeWorld, createTestCtx, noopPlayer } from '../src/core/testing';
import { rowOfDepth } from '../src/core/field';
import { SPECIAL } from '../src/core/ids';
import { createRender } from '../src/render/renderer';
import { CONTENT } from '../src/render/mesher';
import { createLampUniforms, createTerrainMaterial } from '../src/render/materials';
import { P_COIN, P_DEBRIS, P_RING } from '../src/render/particles';
import { BEACON_EDGE_Y, BEACON_QUADS } from '../src/render/voidfx';
import { CATCH_CHUNKS, CATCH_QUADS } from '../src/render/catchfx';

const VA = BALANCE.voidArt;

function setup() {
  const ctx = createTestCtx();
  const player = noopPlayer();
  ctx.player = player;
  const world = ctx.world as FakeWorld;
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
  const kinds = (k: number) => {
    const p = r.internals.particles;
    let n = 0;
    for (let i = 0; i < p.alive; i++) if (p.kind[i] === k) n++;
    return n;
  };
  return { ctx, r, world, player, place, frames, kinds };
}

describe("'cell:changed' rebuild (the geode appears and disappears without a break)", () => {
  it('re-meshes the cell within the one-job-per-frame budget, with no block:broken', () => {
    const { ctx, r, world, place, frames } = setup();
    let lode = false;
    const base = world.gen;
    world.gen = (x, y, out) => {
      base(x, y, out);
      if (lode && x === 28 && y === 70) out.special = SPECIAL.MotherLode;
    };
    let broken = 0;
    ctx.bus.on('block:broken', () => broken++);
    place(25, 60);
    frames(40);
    expect(r.internals.chunks.pending).toBe(0);
    const lodeMesh = r.internals.contents.meshes[CONTENT.Lode];
    expect(lodeMesh.count).toBe(0);

    lode = true;
    world.setLode({ x: 28, y: 70 }); // FakeWorld emits 'cell:changed'
    const before = r.internals.chunks.builds;
    frames(1);
    expect(r.internals.chunks.lastBuilds).toBe(1);
    expect(lodeMesh.count).toBe(1);
    expect(lodeMesh.visible).toBe(true);
    frames(5);
    expect(r.internals.chunks.builds - before).toBe(1); // only the chunk holding the cell
    expect(r.internals.chunks.bandBuilds).toBeGreaterThan(0); // a wall cell of the dig band: band-only rebuild

    lode = false;
    ctx.bus.emit('cell:changed', { x: 28, y: 70 });
    frames(2);
    expect(lodeMesh.count).toBe(0);
    expect(broken).toBe(0);
  });

  it('chime cells show up as Chime instances coloured by note (the shared content material)', () => {
    const { r, world, place, frames } = setup();
    const base = world.gen;
    world.gen = (x, y, out) => {
      base(x, y, out);
      if (y === 402 && x >= 23 && x <= 26) {
        out.special = SPECIAL.Chime;
        out.crystalColor = x - 23;
      }
    };
    place(25, 400);
    frames(40);
    const chime = r.internals.contents.meshes[CONTENT.Chime];
    expect(chime.count).toBe(4);
    // No new GPU program: the new kinds draw with the material every content kind shares.
    expect(chime.material).toBe(r.internals.contents.meshes[CONTENT.Gem].material);
    expect(r.internals.contents.meshes[CONTENT.Lode].material).toBe(r.internals.contents.meshes[CONTENT.Gem].material);
    // Higher notes stand taller (instance y scale = column 1 length).
    const m = chime.instanceMatrix.array as Float32Array;
    const heights: number[] = [];
    for (let i = 0; i < 4; i++) heights.push(Math.hypot(m[i * 16 + 4], m[i * 16 + 5], m[i * 16 + 6]));
    const sorted = [...heights].sort((a, b) => a - b);
    expect(new Set(sorted.map((h) => h.toFixed(3))).size).toBe(4);
  });
});

describe("effects on lane P's events (fakes)", () => {
  it('temple:chime rings in its note colour, a wrong note fizzles, temple:solved bursts four rings', () => {
    const { ctx, r, place, frames, kinds } = setup();
    place(25, 400);
    frames(5);
    ctx.bus.emit('temple:chime', { x: 24, y: 401, note: 2, step: 1, ok: true });
    expect(kinds(P_RING)).toBe(1);
    const alive = r.internals.particles.alive;
    expect(alive).toBeGreaterThan(3);
    ctx.bus.emit('temple:chime', { x: 24, y: 401, note: 0, step: 0, ok: false });
    expect(kinds(P_RING)).toBe(2);
    expect(r.internals.particles.alive).toBeGreaterThan(alive);
    ctx.bus.emit('temple:solved', { roomId: 1, x: 25, y: 399 });
    expect(kinds(P_RING)).toBe(6);
    frames(90);
    expect(kinds(P_RING)).toBe(0); // rings are short-lived
  });

  it('lode:spawned starts the beacon, lode:ended bursts (won) or crumbles (lost)', () => {
    const { ctx, r, world, place, frames, kinds } = setup();
    place(25, 1050);
    frames(10);
    const beacon = r.internals.lodeBeacon;
    world.setLode({ x: 28, y: 1052 });
    ctx.bus.emit('lode:spawned', { x: 28, y: 1052, endsAt: ctx.clock.now() + 20_000 });
    expect(beacon.active).toBe(true);
    expect(kinds(P_RING)).toBe(1);
    frames(80); // past the 1 Hz lodeCell() poll: it agrees with the event
    expect(beacon.active).toBe(true);
    world.setLode(null);
    ctx.bus.emit('lode:ended', { byPlayer: true, coins: 1000, x: 28, y: 1052 });
    expect(beacon.active).toBe(false);
    expect(kinds(P_COIN)).toBeGreaterThan(0);
    const debris = kinds(P_DEBRIS);
    ctx.bus.emit('lode:ended', { byPlayer: false, coins: 0, x: 28, y: 1052 });
    expect(kinds(P_DEBRIS)).toBeGreaterThan(debris);
  });

  it('a geode the world reports without an event (loaded save) still gets its beacon', () => {
    const { r, world, place, frames } = setup();
    place(25, 1050);
    world.setLode({ x: 22, y: 1055 });
    frames(80);
    const b = r.internals.lodeBeacon;
    expect(b.active).toBe(true);
    expect(b.x).toBe(22);
    expect(b.y).toBe(1055);
    world.setLode(null);
    frames(80);
    expect(b.active).toBe(false);
  });

  it('never grows the pool past its cap, and the hero shot gets no temple effects', () => {
    const { ctx, r, place, frames } = setup();
    place(25, 400);
    frames(2);
    for (let i = 0; i < 100; i++) {
      ctx.bus.emit('temple:chime', { x: 24, y: 401, note: i % 4, step: i % 4, ok: i % 3 !== 0 });
      ctx.bus.emit('temple:solved', { roomId: 1, x: 25, y: 399 });
      ctx.bus.emit('lode:spawned', { x: 28, y: 402, endsAt: ctx.clock.now() + 5000 });
      ctx.bus.emit('lode:ended', { byPlayer: i % 2 === 0, coins: 10, x: 28, y: 402 });
    }
    expect(r.internals.particles.alive).toBeLessThanOrEqual(BALANCE.perf.maxParticles);
    frames(3);
    const p = r.internals.particles;
    expect(p.mesh.count).toBeLessThanOrEqual(p.chunkCap);
    expect(p.glow.count).toBeLessThanOrEqual(p.quadCap);
    r.setCaptureMode(true);
    ctx.bus.emit('temple:chime', { x: 24, y: 401, note: 1, step: 1, ok: true });
    ctx.bus.emit('temple:solved', { roomId: 1, x: 25, y: 399 });
    expect(p.alive).toBe(0);
  });
});

describe('floating Void debris', () => {
  it('fades in only below the cavern, stays capped, and draws in the particle meshes (no new draw call)', () => {
    const { r, place, frames } = setup();
    const d = r.internals.voidDebris;
    const p = r.internals.particles;
    // Roadmap Phase 8: Ride Catch items share the reserved capacity.
    expect(p.chunkCap).toBe(BALANCE.perf.maxParticles + VA.debris.rocks + CATCH_CHUNKS);
    expect(p.quadCap).toBe(BALANCE.perf.maxParticles + 1 + VA.debris.motes + BEACON_QUADS + CATCH_QUADS);
    place(25, 600); // Crystal
    frames(90);
    expect(d.level).toBe(0);
    expect(p.mesh.count).toBe(0);
    place(25, 1005); // inside Gerald's cavern
    frames(90);
    expect(d.level).toBe(0);
    place(25, 1050);
    frames(90); // > fadeS
    expect(d.level).toBe(1);
    expect(d.drawn).toBe(VA.debris.rocks + VA.debris.motes);
    expect(p.mesh.count).toBe(VA.debris.rocks);
    expect(p.glow.count).toBe(VA.debris.motes);
    expect(p.mesh.visible).toBe(true);
  });

  it('wraps every item into the box around the view, also after a long jump', () => {
    const { r, place, frames } = setup();
    const d = r.internals.voidDebris;
    place(25, 1050);
    frames(90);
    const inBox = () => {
      const b = d.box;
      const n = d.rocks + d.motes;
      for (let i = 0; i < n; i++) {
        expect(d.x[i]).toBeGreaterThanOrEqual(b.x0);
        expect(d.x[i]).toBeLessThan(b.x0 + b.w);
        expect(d.y[i]).toBeGreaterThanOrEqual(b.y0);
        expect(d.y[i]).toBeLessThan(b.y0 + b.h);
        expect(d.z[i]).toBeGreaterThan(0.5); // in front of the cut plane
      }
    };
    inBox();
    place(25, 2600);
    frames(2);
    inBox();
    const v = r.internals.particles.view;
    expect(d.box.y0).toBeCloseTo(v.cy - v.halfH - 1.5, 6);
  });

  it('the hero shot shows no debris and no beacon, at once', () => {
    const { ctx, r, world, place, frames } = setup();
    place(25, 1050);
    world.setLode({ x: 28, y: 1052 });
    ctx.bus.emit('lode:spawned', { x: 28, y: 1052, endsAt: ctx.clock.now() + 20_000 });
    frames(90);
    expect(r.internals.particles.glow.count).toBeGreaterThan(VA.debris.motes);
    r.setCaptureMode(true);
    frames(1);
    expect(r.internals.particles.mesh.count).toBe(0);
    expect(r.internals.particles.glow.count).toBe(0);
    r.setCaptureMode(false);
    frames(90);
    expect(r.internals.lodeBeacon.vis).toBe(1);
    expect(r.internals.voidDebris.level).toBe(1);
  });

  it('is off with prefers-reduced-motion and thins out at the low-DPR share', () => {
    const { r, place, frames } = setup();
    const d = r.internals.voidDebris;
    place(25, 1050);
    frames(90);
    d.share = VA.debris.lowDprShare;
    frames(1);
    expect(r.internals.particles.mesh.count).toBe(Math.round(VA.debris.rocks * VA.debris.lowDprShare));
    expect(r.internals.particles.glow.count).toBe(Math.round(VA.debris.motes * VA.debris.lowDprShare));
    r.internals.setReducedMotion(true);
    frames(90);
    expect(d.level).toBe(0);
    expect(r.internals.particles.mesh.count).toBe(0);
    expect(r.internals.particles.glow.count).toBe(0);
    expect(r.internals.lodeBeacon.calm).toBe(true);
    r.internals.setReducedMotion(false);
    frames(90);
    expect(d.level).toBe(1);
  });
});

describe('Mother Lode beacon', () => {
  it('waits at the HUD-safe edge while the geode is below the screen, then sits on it', () => {
    const { ctx, r, world, place, frames } = setup();
    place(25, 1050);
    frames(30);
    const b = r.internals.lodeBeacon;
    const v = r.internals.particles.view;
    world.setLode({ x: 28, y: 1068 });
    ctx.bus.emit('lode:spawned', { x: 28, y: 1068, endsAt: ctx.clock.now() + 20_000 });
    frames(20);
    expect(b.at.edge).toBe(true);
    expect(b.at.x).toBeCloseTo(28.5, 6);
    expect(b.at.y).toBeCloseTo(v.cy - v.halfH * BEACON_EDGE_Y, 6);
    // Its two quads are the last instances of the glow mesh (after the pool and the debris).
    const g = r.internals.particles.glow;
    const m = g.instanceMatrix.array as Float32Array;
    // (instance matrices are Float32: ~1e-4 at |y| ~ 1000)
    expect(m[(g.count - 1) * 16 + 12]).toBeCloseTo(b.at.x, 3);
    expect(m[(g.count - 1) * 16 + 13]).toBeCloseTo(b.at.y, 3);

    world.setLode({ x: 28, y: 1051 });
    ctx.bus.emit('lode:spawned', { x: 28, y: 1051, endsAt: ctx.clock.now() + 20_000 });
    frames(2);
    expect(b.at.edge).toBe(false);
    expect(b.at.y).toBeCloseTo(-1051.5, 6);
  });

  it('pulses faster as the nemesis closes in', () => {
    const { ctx, r } = setup();
    const b = r.internals.lodeBeacon;
    const now = ctx.clock.now();
    b.start(28, 1060, now + 10_000, now);
    expect(b.period(now)).toBeCloseTo(VA.lode.pulseS, 6);
    expect(b.period(now + 5_000)).toBeCloseTo((VA.lode.pulseS + VA.lode.urgentPulseS) / 2, 6);
    expect(b.period(now + 10_000)).toBeCloseTo(VA.lode.urgentPulseS, 6);
    expect(b.period(now + 60_000)).toBeCloseTo(VA.lode.urgentPulseS, 6);
    b.start(28, 1060, 0, now); // end time unknown (restored from the world): steady pulse
    expect(b.period(now + 5_000)).toBeCloseTo(VA.lode.pulseS, 6);
  });
});

describe("lane P hand-off follow-ups", () => {
  function templeSetup() {
    const s = setup();
    const base = s.world.gen;
    // Four chimes in the temple's right wall, notes 0..3 top to bottom (any order works).
    s.world.gen = (x, y, out) => {
      base(x, y, out);
      if (x === 28 && y >= 446 && y <= 449) {
        out.special = SPECIAL.Chime;
        out.crystalColor = y - 446;
        out.roomId = 3;
      }
    };
    s.place(25, 447);
    s.frames(40);
    return s;
  }
  const chimeGlows = (r: ReturnType<typeof setup>['r']) => {
    const m = r.internals.contents.meshes[CONTENT.Chime];
    const fx = m.geometry.getAttribute('aFx').array as Float32Array;
    const out: number[] = [];
    for (let i = 0; i < m.count; i++) out.push(fx[i * 2]);
    return out.sort((a, b) => a - b);
  };

  it('no crack overlays on temple chimes (they never break), other cells still crack', () => {
    const { r, player, frames } = templeSetup();
    const pl = player as unknown as { digTarget: { x: number; y: number; progress: number } | null; damaged: (out: { x: number; y: number; progress: number }[]) => number };
    pl.digTarget = { x: 28, y: 447, progress: 0.6 };
    pl.damaged = (out) => {
      out[0].x = 28;
      out[0].y = 446;
      out[0].progress = 0.5;
      out[1].x = 26;
      out[1].y = 448;
      out[1].progress = 0.4;
      return 2;
    };
    frames(1);
    expect(r.internals.crack.shown).toBe(1); // only the plain rock at (26, 448)
    pl.digTarget = { x: 27, y: 447, progress: 0.6 };
    frames(1);
    expect(r.internals.crack.shown).toBe(2);
  });

  it('lights chimes with note < step after a good strike; a wrong one darkens all; solved lights all', () => {
    const { ctx, r, frames } = templeSetup();
    expect(chimeGlows(r)).toEqual([0.3, 0.3, 0.3, 0.3].map((v) => Math.fround(v)));
    ctx.bus.emit('temple:chime', { x: 28, y: 447, note: 1, step: 2, ok: true });
    frames(1);
    expect(chimeGlows(r)).toEqual([0.3, 0.3, 1, 1].map((v) => Math.fround(v)));
    ctx.bus.emit('temple:chime', { x: 28, y: 449, note: 3, step: 0, ok: false });
    frames(1);
    expect(chimeGlows(r)).toEqual([0.3, 0.3, 0.3, 0.3].map((v) => Math.fround(v)));
    ctx.bus.emit('temple:solved', { roomId: 3, x: 25, y: 447 });
    frames(1);
    expect(chimeGlows(r)).toEqual([1, 1, 1, 1]);
    // A new field starts dark; a loaded state with the temple solved is lit at once.
    ctx.world.reset(2);
    frames(40);
    expect(chimeGlows(r)).toEqual([0.3, 0.3, 0.3, 0.3].map((v) => Math.fround(v)));
    ctx.state.templeSolved = true;
    ctx.world.reset(2);
    frames(40);
    expect(chimeGlows(r)).toEqual([1, 1, 1, 1]);
  });

  it("a new field or a load drops a running race's beacon at once (no 'lode:ended')", () => {
    const { ctx, r, world, place, frames } = setup();
    place(25, 1050);
    world.setLode({ x: 28, y: 1052 });
    ctx.bus.emit('lode:spawned', { x: 28, y: 1052, endsAt: ctx.clock.now() + 20_000 });
    frames(30);
    const b = r.internals.lodeBeacon;
    expect(b.vis).toBe(1);
    world.setLode(null);
    world.reset(2);
    expect(b.active).toBe(false);
    expect(b.vis).toBe(0);
    frames(1);
    // Only the debris motes are left in the glow mesh: no beacon quads, no geode effects.
    expect(r.internals.particles.glow.count).toBe(r.internals.voidDebris.drawn - VA.debris.rocks);
  });
});

describe('lane V debug hooks (__dh.void / voidPreview / voidFx)', () => {
  it('void() jumps below the cavern, carves a viewing pocket and lights it', () => {
    const { r, world, player, frames } = setup();
    const res = r.internals.voidDebug.jump(1050, 7);
    expect(player.y).toBe(rowOfDepth(1050));
    expect(res.depth).toBe(1050);
    const debugBreaks = world.breaks.filter((b) => b.cause === 'debug');
    expect(debugBreaks.length).toBe(15); // 5 lane columns x 3 rows (no Phase blocks in the fake world)
    for (const b of debugBreaks) {
      expect(b.x).toBeGreaterThanOrEqual(23);
      expect(b.x).toBeLessThanOrEqual(27);
      expect(b.y).toBeLessThanOrEqual(player.y);
    }
    (player as { renderX: number }).renderX = player.x + 0.5;
    (player as { renderY: number }).renderY = -(player.y + 0.5);
    frames(90);
    expect(r.lamp.radius).toBeCloseTo(7, 1);
    r.internals.debugLamp(0);
    frames(90);
    expect(r.lamp.radius).toBeLessThan(6);
  });

  it('previews draw a geode and the four chimes without changing the world, and clear', () => {
    const { r, world, player, place, frames } = setup();
    place(25, 1050);
    frames(40);
    const [c] = r.internals.voidDebug.preview('lode');
    expect(c).toEqual({ x: 28, y: player.y });
    frames(3);
    const contents = r.internals.contents;
    expect(contents.meshes[CONTENT.Lode].count).toBe(1);
    expect(r.internals.lodeBeacon.active).toBe(true);
    frames(80); // the 1 Hz poll sees no world lode, but a preview keeps the beacon
    expect(r.internals.lodeBeacon.active).toBe(true);
    const cell = world.getCell(28, player.y, { x: 0, y: 0, solid: false, layer: 0, hp: 0, wall: false, diggable: false, special: 0, ore: -1, crystalColor: -1, faultId: -1, findId: -1, fossilSet: -1, fossilPiece: -1, roomId: -1, tint: 0 });
    expect(cell.special).toBe(SPECIAL.None);
    r.internals.voidDebug.preview('chimes');
    frames(3);
    expect(contents.meshes[CONTENT.Chime].count).toBe(4);
    r.internals.voidDebug.preview('clear');
    frames(3);
    expect(contents.meshes[CONTENT.Lode].count).toBe(0);
    expect(contents.meshes[CONTENT.Chime].count).toBe(0);
    expect(r.internals.lodeBeacon.active).toBe(false);
    expect(world.breaks.length).toBe(0);
  });

  it('voidFx plays effects with no game events', () => {
    const { ctx, r, place, frames } = setup();
    place(25, 1050);
    frames(2);
    const seen: string[] = [];
    for (const name of ['temple:chime', 'temple:solved', 'lode:spawned', 'lode:ended'] as const) ctx.bus.on(name, () => seen.push(name));
    for (const fx of ['chime', 'fizzle', 'solved', 'lodeSpawn', 'lodeWin', 'lodeLost'] as const) expect(r.internals.voidDebug.fx(fx, 3)).toBe(true);
    expect(r.internals.voidDebug.fx('nope' as 'chime')).toBe(false);
    expect(r.internals.particles.alive).toBeGreaterThan(20);
    expect(seen).toEqual([]);
  });
});

describe('terrain shader (lane V)', () => {
  function patchedFragment(): { frag: string; uniforms: Record<string, unknown>; defines: Record<string, string> } {
    const m = createTerrainMaterial(createLampUniforms());
    const shader = { uniforms: {} as Record<string, unknown>, vertexShader: ShaderLib.lambert.vertexShader, fragmentShader: ShaderLib.lambert.fragmentShader, defines: {} as Record<string, string> };
    (m.onBeforeCompile as unknown as (s: typeof shader) => void)(shader);
    return { frag: shader.fragmentShader, uniforms: shader.uniforms, defines: shader.defines };
  }

  it('phasing is no longer a screen-door dither, and the sky is drawn on marked back walls', () => {
    const { frag, defines } = patchedFragment();
    expect('LAMP_CHUNK' in defines).toBe(true);
    expect(frag).not.toContain('gl_FragCoord');
    expect(frag).toContain('dhSky(vLampWorld, dhPx)');
    expect(frag).toContain('vPhase < -1.5');
  });

  it('every uniform the patch declares gets a value, and the braces balance', () => {
    const { frag, uniforms } = patchedFragment();
    const declared = [...frag.matchAll(/uniform\s+\w+\s+(u[A-Z]\w*)/g)].map((x) => x[1]);
    expect(declared).toContain('uSkyDepth');
    expect(declared).toContain('uPhaseFade');
    for (const name of declared) expect(uniforms, name).toHaveProperty(name);
    const open = (frag.match(/\{/g) ?? []).length;
    const close = (frag.match(/\}/g) ?? []).length;
    expect(open).toBe(close);
  });

  it('the particle glow shader has a ring shape (chimes, the geode)', () => {
    const { r } = setup();
    const mat = r.internals.particles.glow.material as unknown as { fragmentShader: string };
    expect(mat.fragmentShader).toContain('vFx.y < 2.5');
  });
});
