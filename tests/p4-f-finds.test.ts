/**
 * Lane F (Roadmap Phase 4): each Weird Find in the rock shows its own model (src/render/findModels.ts).
 * Geometry per find id, the cache, the mesh pool and its cap, finds on screen only, the peek and
 * reduced motion, the debug pins, and the draw-call / triangle counts (Node: no WebGL, so draw calls
 * are counted as the visible meshes three.js would draw).
 */
import { describe, expect, it } from 'vitest';
import { Color, Matrix4, type BufferGeometry, type InstancedMesh, type Object3D } from 'three';
import { BALANCE } from '../src/config/balance';
import { FINDS } from '../src/content/finds';
import { FakeWorld, createTestCtx, noopPlayer } from '../src/core/testing';
import { RARITY_COLORS, SPECIAL } from '../src/core/ids';
import { FIND_PIN_CAP, FindModels, buildFindRockGeometry, findPreviewCells } from '../src/render/findModels';
import { ContentLayer } from '../src/render/gems';
import { createContentMaterial, createLampUniforms } from '../src/render/materials';
import { CONTENT } from '../src/render/mesher';
import { createRender } from '../src/render/renderer';

const A = BALANCE.findArt;

function tris(g: BufferGeometry): number {
  return g.getAttribute('position').count / 3;
}

/** Hash of a geometry's model part (positions), to tell the 40 models apart. */
function modelHash(g: BufferGeometry): number {
  const p = g.getAttribute('position').array as Float32Array;
  const n = (g.userData.modelVertices as number) * 3;
  let h = 2166136261;
  for (let i = 0; i < n; i++) h = Math.imul(h ^ Math.round(p[i] * 1e4), 16777619) >>> 0;
  return h;
}

describe('a rock model per find id', () => {
  const geos = FINDS.map((_, id) => buildFindRockGeometry(id));

  type Parts = { model: number; dent: number; ring: number; lip: number };
  const parts = (g: BufferGeometry) => g.userData.parts as Parts;

  it('every one of the 40 finds builds its own model, the dent, the ring and the lip, with per-vertex glow', () => {
    const hashes = new Set<number>();
    for (let id = 0; id < FINDS.length; id++) {
      const g = geos[id];
      const n = g.getAttribute('position').count;
      for (const a of ['position', 'normal', 'color']) expect(g.getAttribute(a).count).toBe(n);
      expect(g.getAttribute('aFx').itemSize).toBe(2);
      expect(g.getAttribute('aFx').count).toBe(n);
      const nm = g.userData.modelVertices as number;
      expect(nm).toBeGreaterThan(20);
      const pt = parts(g);
      expect(pt.model).toBe(nm);
      expect(pt.dent).toBe(18 * 3);
      expect(pt.ring).toBe(120 * 3);
      expect(pt.lip).toBe(20 * 3);
      expect(pt.model + pt.dent + pt.ring + pt.lip).toBe(n);
      // A budget per find: 182..394 triangles today (model + 18 dent + 120 ring + 20 lip).
      expect(tris(g)).toBeGreaterThan(100);
      expect(tris(g)).toBeLessThan(500);
      hashes.add(modelHash(g));
    }
    expect(hashes.size).toBe(FINDS.length);
  });

  it('fits the model to about half a cell, half buried, its base behind the lip, the whole look inside its cell', () => {
    for (let id = 0; id < FINDS.length; id++) {
      const g = geos[id];
      const p = g.getAttribute('position').array as Float32Array;
      const nm = g.userData.modelVertices as number;
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (let i = 0; i < nm; i++) {
        x0 = Math.min(x0, p[i * 3]);
        x1 = Math.max(x1, p[i * 3]);
        y0 = Math.min(y0, p[i * 3 + 1]);
        y1 = Math.max(y1, p[i * 3 + 1]);
        z0 = Math.min(z0, p[i * 3 + 2]);
        z1 = Math.max(z1, p[i * 3 + 2]);
      }
      expect(Math.max(x1 - x0, y1 - y0)).toBeCloseTo(A.fit, 4);
      // Part of it is behind the rock face (z = -embed): buried. Part sticks out toward the camera.
      expect(z0).toBeLessThan(-A.embed);
      expect(z1).toBeGreaterThan(0.02);
      // The lip is in front of every part of the model below its top edge: the base is hidden.
      const pt = parts(g);
      const l0 = pt.model + pt.dent + pt.ring;
      const lipZ = p[l0 * 3 + 2];
      let lipTop = -Infinity;
      for (let i = l0; i < l0 + pt.lip; i++) {
        expect(p[i * 3 + 2]).toBeCloseTo(lipZ, 6);
        lipTop = Math.max(lipTop, p[i * 3 + 1]);
      }
      expect(lipTop).toBeCloseTo(A.lip.top + A.lip.arc, 3);
      for (let i = 0; i < nm; i++) if (p[i * 3 + 1] < A.lip.top) expect(p[i * 3 + 2]).toBeLessThan(lipZ);
      // Something sticks out above the lip (the find shows).
      expect(y1).toBeGreaterThan(lipTop + 0.15);
      // The whole look (ring included), breathing at its biggest and jittered, stays inside its cell.
      let r = 0;
      for (let i = 0; i < p.length; i += 3) r = Math.max(r, Math.hypot(p[i], p[i + 1]));
      expect(r * (1 + A.peek.breathe) + A.jitter * Math.SQRT2).toBeLessThan(0.5);
    }
  });

  it('keeps the Museum colours on the model; the ring glows in the tier colour, the model a little, dent and lip not', () => {
    const duck = geos[0];
    const col = duck.getAttribute('color').array as Float32Array;
    const fx = duck.getAttribute('aFx').array as Float32Array;
    const nm = duck.userData.modelVertices as number;
    const yellow = new Color(0xffd23a);
    let yellowVerts = 0;
    for (let i = 0; i < nm; i++) if (Math.abs(col[i * 3] - yellow.r) < 1e-3 && Math.abs(col[i * 3 + 1] - yellow.g) < 1e-3 && Math.abs(col[i * 3 + 2] - yellow.b) < 1e-3) yellowVerts++;
    expect(yellowVerts).toBeGreaterThan(nm / 2);
    const n = duck.getAttribute('position').count;
    const pt = parts(duck);
    const r0 = pt.model + pt.dent;
    for (let i = 0; i < n; i++) {
      const ring = i >= r0 && i < r0 + pt.ring;
      const glow = i < nm ? A.glow.model : ring ? A.glow.ring : 0;
      const glint = i < nm ? A.glow.modelGlint : ring ? A.glow.ringGlint : 0;
      expect(fx[i * 2]).toBeCloseTo(glow, 6);
      expect(fx[i * 2 + 1]).toBeCloseTo(glint, 6);
    }
    // Ring colour follows the tier: a Topsoil find (grey) and a Crystal find (orange) differ.
    const last = (g: BufferGeometry) => {
      const q = parts(g);
      const i = q.model + q.dent;
      return Array.from((g.getAttribute('color').array as Float32Array).slice(i * 3, i * 3 + 3));
    };
    const globe = geos[12];
    expect(FINDS[12].tier).toBe(4);
    expect(last(globe)).not.toEqual(last(duck));
    // Warmed toward white but still the tier hue: more red than blue for tier 4 (orange).
    const c4 = last(globe);
    expect(c4[0]).toBeGreaterThan(c4[2]);
    expect(RARITY_COLORS[4]).toBe(0xff9a2e);
  });
});

describe('FindModels: cache, pool, finds on screen only', () => {
  const material = createContentMaterial(createLampUniforms());

  function layer(pool?: number) {
    const f = new FindModels(material, pool);
    // A view centred on row 60, 12.4 rows tall (16:9).
    const view = (row: number, motion = true, t = 0, dig: { x: number; y: number; progress: number } | null = null) => f.update(t, 25.5, -(row + 0.5), 11, 6.2, motion, dig);
    const refresh = (cells: [number, number, number][]) => {
      f.begin(1);
      for (const [x, y, id] of cells) f.add(x, y, id);
      f.end();
    };
    return { f, view, refresh };
  }

  it('builds nothing up front; the pool shares the gems material and their exact program inputs', () => {
    const { f } = layer();
    expect(f.built).toBe(0);
    expect(f.meshes.length).toBe(A.pool);
    for (const m of f.meshes) {
      expect(m.material).toBe(material);
      expect(m.visible).toBe(false);
      expect(m.count).toBe(1);
      // Instance colour present (USE_INSTANCING_COLOR) and white: the same program as every content mesh.
      expect(Array.from(m.instanceColor!.array)).toEqual([1, 1, 1]);
      expect(m.geometry.getAttribute('aFx')).toBeTruthy();
      expect(m.geometry.getAttribute('color')).toBeTruthy();
    }
  });

  it('caches one geometry per find id, built on first need', () => {
    const { f, view, refresh } = layer();
    const g = f.geometry(5);
    expect(f.geometry(5)).toBe(g);
    expect(f.built).toBe(1);
    view(60);
    refresh([[24, 61, 5], [28, 64, 12], [24, 90, 30]]);
    // Every find in the loaded chunks is built (no idle scheduler here), each once.
    expect(f.built).toBe(3);
    refresh([[24, 61, 5], [28, 64, 12], [24, 90, 30]]);
    expect(f.built).toBe(3);
    expect(f.hasGeometry(30)).toBe(true);
  });

  it('queues idle builds once per find id and builds on screen if the job has not run yet', () => {
    const { f, view, refresh } = layer();
    const jobs: (() => void)[] = [];
    f.idle = (job) => jobs.push(job);
    view(60);
    refresh([[24, 90, 30], [24, 95, 31]]);
    expect(jobs.length).toBe(2);
    expect(f.built).toBe(0);
    refresh([[24, 90, 30], [24, 95, 31]]);
    expect(jobs.length).toBe(2); // not queued twice
    jobs[0]();
    expect(f.hasGeometry(30)).toBe(true);
    expect(f.built).toBe(1);
    // Find 31 scrolls into view before its job ran: built then.
    view(100);
    expect(f.drawn).toBe(1);
    expect(f.hasGeometry(31)).toBe(true);
    jobs[1](); // a late job finds it built
    expect(f.built).toBe(2);
  });

  it('gives a mesh only to finds on screen (one draw call each), keeps it across refreshes, frees it when dug', () => {
    const { f, view, refresh } = layer();
    view(60);
    refresh([[24, 61, 5], [24, 90, 30]]);
    expect(f.records).toBe(2);
    expect(f.drawn).toBe(1);
    const shown = f.meshes.findIndex((m) => m.visible);
    expect(f.meshes[shown].geometry).toBe(f.geometry(5));
    expect(f.triangles).toBe(tris(f.geometry(5)));
    // Another refresh (a block broken elsewhere): the same mesh keeps the same find.
    refresh([[24, 90, 30], [24, 61, 5]]);
    expect(f.meshes.findIndex((m) => m.visible)).toBe(shown);
    // Scroll down: the first find leaves the screen, the second gets a mesh.
    view(88);
    expect(f.drawn).toBe(1);
    expect(f.meshes.find((m) => m.visible)!.geometry).toBe(f.geometry(30));
    // Dig it out: the refresh drops its record and the mesh is hidden at once (same frame).
    refresh([[24, 61, 5]]);
    expect(f.drawn).toBe(0);
    expect(f.meshes.every((m) => !m.visible)).toBe(true);
  });

  it('caps the meshes at the pool size and reports the finds left without one', () => {
    const { f, view, refresh } = layer(4);
    view(60);
    const cells: [number, number, number][] = [];
    for (let i = 0; i < 6; i++) cells.push([21 + i, 58 + i, i]);
    refresh(cells);
    expect(f.drawn).toBe(4);
    expect(f.dropped).toBe(2);
    expect(f.meshes.filter((m) => m.visible).length).toBe(4);
    // The default pool covers the densest 19 rows over 200 fields (7 finds).
    expect(A.pool).toBeGreaterThanOrEqual(7);
  });

  it('peeks with motion (a rock and a breath), holds still with reduced motion, rattles while dug', () => {
    const { f, view, refresh } = layer();
    view(60, true, 0);
    refresh([[24, 61, 5]]);
    const m = f.meshes.find((x) => x.visible)!;
    const at = (t: number, motion: boolean, dig: { x: number; y: number; progress: number } | null = null) => {
      view(60, motion, t, dig);
      return m.matrix.clone();
    };
    const a = at(0.3, true);
    const b = at(1.1, true);
    expect(a.equals(b)).toBe(false);
    // The peek is small: the model stays within a few percent of its placement.
    const sx = new Matrix4().copy(b).elements[0];
    expect(Math.abs(sx - 1)).toBeLessThan(A.peek.breathe + 0.01);
    const still1 = at(0.3, false);
    const still2 = at(5.7, false);
    expect(still1.equals(still2)).toBe(true);
    expect(still1.elements[0]).toBeCloseTo(1, 6); // no rotation, no breath
    expect(still1.elements[12]).toBeGreaterThan(24.4);
    expect(still1.elements[12]).toBeLessThan(25.6);
    expect(still1.elements[14]).toBeCloseTo(0.5 + A.embed, 5);
    // Dug: rattles harder (motion on only).
    const calm = at(2.0, true);
    const dug = at(2.0, true, { x: 24, y: 61, progress: 0.9 });
    expect(calm.equals(dug)).toBe(false);
    expect(at(2.0, false, { x: 24, y: 61, progress: 0.9 }).equals(still1)).toBe(true);
  });

  it('allocates nothing per frame once the finds are placed (same meshes, matrices and geometries)', () => {
    const { f, view, refresh } = layer();
    view(60);
    refresh([[24, 61, 5], [27, 63, 6], [22, 66, 9]]);
    const geos = f.meshes.map((m) => m.geometry);
    const mats = f.meshes.map((m) => m.matrix);
    const built = f.built;
    let compose = 0;
    const orig = Matrix4.prototype.compose;
    Matrix4.prototype.compose = function (this: Matrix4, ...args: Parameters<Matrix4['compose']>) {
      compose++;
      return orig.apply(this, args);
    };
    try {
      for (let i = 0; i < 600; i++) view(60, true, i / 60);
    } finally {
      Matrix4.prototype.compose = orig;
    }
    expect(compose).toBe(600 * 3); // one matrix per find on screen per frame, nothing else
    expect(f.meshes.map((m) => m.geometry)).toEqual(geos);
    f.meshes.forEach((m, i) => expect(m.matrix).toBe(mats[i]));
    expect(f.built).toBe(built);
  });

  it('render-only pins: solid cells near the miner, capped, dropped when the cell is dug', () => {
    const { f, view } = layer();
    view(60);
    const dug = new Set<string>();
    const solid = (x: number, y: number) => !dug.has(x + ',' + y) && !(x >= 23 && x <= 27 && y >= 59 && y <= 60);
    const r = f.debugHere([0, 12, 37], 25, 60, solid);
    expect(r.cells.length).toBe(3);
    for (const c of r.cells) expect(solid(c.x, c.y)).toBe(true);
    expect(r.stats.drawn).toBe(3);
    expect(r.stats.pins).toBe(3);
    // Digging a pinned cell drops its pin at the next refresh.
    dug.add(r.cells[0].x + ',' + r.cells[0].y);
    f.begin(1);
    f.end();
    expect(f.pins).toBe(2);
    expect(f.debugHere('clear', 25, 60, solid).stats.drawn).toBe(0);
    expect(findPreviewCells(25, 60, FIND_PIN_CAP + 4, () => true).length).toBe(FIND_PIN_CAP + 4);
    expect(f.debugHere([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 25, 60, () => true).cells.length).toBe(FIND_PIN_CAP);
  });
});

describe('in the renderer (Node: the whole update path, no draw)', () => {
  function setup(finds: [number, number, number][]) {
    const ctx = createTestCtx();
    const player = noopPlayer();
    ctx.player = player;
    const world = ctx.world as FakeWorld;
    const base = world.gen;
    world.gen = (x, y, out) => {
      base(x, y, out);
      if (!out.solid) return;
      for (const [fx, fy, id] of finds)
        if (fx === x && fy === y) {
          out.special = SPECIAL.Find;
          out.findId = id;
        }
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
    return { ctx, r, world, player, place, frames };
  }

  /** What three.js would draw for the finds: visible meshes under contents (old kind-6 mesh included). */
  function findDraws(contents: ContentLayer): { calls: number; triangles: number } {
    let calls = 0;
    let triangles = 0;
    const old = contents.meshes[CONTENT.Find];
    const visit = (o: Object3D) => {
      const m = o as InstancedMesh;
      if (!m.visible || !m.isInstancedMesh || m.count <= 0) return;
      calls++;
      triangles += tris(m.geometry) * m.count;
    };
    visit(old);
    for (const m of contents.finds.meshes) visit(m);
    return { calls, triangles };
  }

  it('0, 1 and 3 finds on screen: one draw call per find on screen, none for finds off screen', () => {
    const cases: { name: string; finds: [number, number, number][]; onScreen: number }[] = [
      { name: 'none', finds: [[24, 86, 20]], onScreen: 0 },
      { name: 'one', finds: [[24, 62, 5], [24, 86, 20]], onScreen: 1 },
      { name: 'three', finds: [[22, 58, 0], [27, 62, 12], [24, 66, 37], [24, 86, 20]], onScreen: 3 },
    ];
    const rows: Record<string, unknown>[] = [];
    for (const c of cases) {
      const { r, place, frames } = setup(c.finds);
      place(25, 60);
      frames(60); // chunks, then one idle build per frame
      const contents = r.internals.contents;
      expect(r.internals.chunks.pending).toBe(0);
      expect(contents.finds.records).toBe(c.finds.length); // the off-screen find is loaded too
      const d = findDraws(contents);
      expect(d.calls).toBe(c.onScreen);
      expect(contents.finds.drawn).toBe(c.onScreen);
      expect(d.triangles).toBe(contents.finds.triangles);
      expect(contents.meshes[CONTENT.Find].visible).toBe(false);
      // Before: one shared mesh for every find in the loaded chunks, 92 triangles each.
      rows.push({ case: c.name, loaded: c.finds.length, before: { calls: 1, triangles: 92 * c.finds.length }, after: d });
    }
    expect(rows.length).toBe(3);
  });

  it('the finds use the gems material (no new GPU program), built in idle time, and leave the world alone', () => {
    const { r, world, place, frames } = setup([[22, 58, 0], [27, 62, 12], [24, 66, 37]]);
    place(25, 60);
    frames(2);
    const contents = r.internals.contents;
    for (const m of contents.finds.meshes) expect(m.material).toBe(contents.meshes[CONTENT.Gem].material);
    expect(contents.finds.idle).not.toBeNull();
    frames(60);
    expect(contents.finds.built).toBe(3);
    expect(contents.finds.drawn).toBe(3);
    expect(contents.instances).toBeGreaterThanOrEqual(3);
    expect(world.breaks.length).toBe(0);
  });

  it('a dug find leaves the rock with its chunk rebuild', () => {
    const { r, world, place, frames } = setup([[24, 62, 5]]);
    place(25, 60);
    frames(40);
    const f = r.internals.contents.finds;
    expect(f.drawn).toBe(1);
    world.breakCell(24, 62, 'dig');
    frames(4);
    expect(f.records).toBe(0);
    expect(f.drawn).toBe(0);
  });

  it('reduced motion holds the models still (and the hero shot path never moves them)', () => {
    const { r, place, frames } = setup([[24, 62, 5]]);
    place(25, 60);
    frames(40);
    const m = r.internals.contents.finds.meshes.find((x) => x.visible)!;
    const a = m.matrix.clone();
    frames(20);
    expect(m.matrix.equals(a)).toBe(false);
    r.internals.setReducedMotion(true);
    frames(1);
    const b = m.matrix.clone();
    frames(30);
    expect(m.matrix.equals(b)).toBe(true);
    r.internals.setReducedMotion(false);
    frames(10);
    expect(m.matrix.equals(b)).toBe(false);
  });

  it('debug pins show three finds beside the miner, render only', () => {
    const { ctx, r, world, place, frames } = setup([]);
    place(25, 60);
    frames(30);
    const f = r.internals.contents.finds;
    const res = f.debugHere([0, 12, 37], ctx.player.x, ctx.player.y, (x, y) => ctx.world.isSolid(x, y));
    expect(res.cells.length).toBe(3);
    frames(2);
    expect(f.drawn).toBe(3);
    expect(world.breaks.length).toBe(0);
    f.debugHere('clear', 0, 0, () => true);
    frames(1);
    expect(f.drawn).toBe(0);
  });
});
