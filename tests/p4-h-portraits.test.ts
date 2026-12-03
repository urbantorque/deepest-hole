/**
 * Roadmap Phase 4, lane H: the model portraits (src/render/portraits.ts, wired in showcase.ts).
 * The cache and its idle batching run against a fake baker and a fake idle scheduler; the GPU
 * baker itself needs WebGL (checked in the browser), but its pure parts are pinned here: the
 * camera fit, and the pixel pass (supersample, un-premultiply, sRGB, outline, row flip).
 */
import { describe, expect, it } from 'vitest';
import { BufferGeometry, PerspectiveCamera, Vector3 } from 'three';
import { FINDS } from '../src/content/finds';
import { createTestCtx, noopPlayer } from '../src/core/testing';
import { SPECIES } from '../src/pets/species';
import type { IdleDeadlineLike } from '../src/render/idle';
import {
  FIND_YAW,
  MAX_FAILS,
  ModelCache,
  OUTLINE_SRGB,
  PENDING,
  PET_YAW,
  PORTRAIT_FILL,
  PORTRAIT_FOV,
  PORTRAIT_PITCH,
  PortraitCache,
  anyAlpha,
  finishPixels,
  fitPortrait,
  portraitMeter,
  type PortraitBaker,
  type PortraitFrame,
  type PortraitKind,
} from '../src/render/portraits';
import { createRender } from '../src/render/renderer';

/** An idle scheduler the test drives by hand: each callback gets `budget` ms of pretend time. */
function fakeIdle() {
  const q: ((d: IdleDeadlineLike) => void)[] = [];
  let left = 0;
  let timedOut = false;
  return {
    sched: (fn: (d: IdleDeadlineLike) => void) => void q.push(fn),
    get queued() {
      return q.length;
    },
    /** Run the next callback with `budget` ms; every bake spends `cost` ms of it. */
    run(budget: number, timeout = false) {
      const fn = q.shift();
      if (!fn) return false;
      left = budget;
      timedOut = timeout;
      fn({ didTimeout: timedOut, timeRemaining: () => Math.max(0, left) });
      return true;
    },
    spend(ms: number) {
      left -= ms;
    },
  };
}

function fakeBaker(idle: ReturnType<typeof fakeIdle>, opts: { costMs?: number; failFrom?: number } = {}) {
  const calls: string[] = [];
  let n = 0;
  let disposed = 0;
  const baker: PortraitBaker = {
    bake(kind: PortraitKind, id: number) {
      calls.push(kind + id);
      idle.spend(opts.costMs ?? 3);
      n++;
      if (opts.failFrom !== undefined && n > opts.failFrom) return null;
      return 'data:image/png;base64,' + kind + id;
    },
    dispose() {
      disposed++;
    },
  };
  return { baker, calls, disposed: () => disposed };
}

describe('lane H portraits: the cache and its idle batching', () => {
  it('bakes nothing until started, then pets first and finds after, in idle slices', () => {
    const idle = fakeIdle();
    const ready: number[] = [];
    const cache = new PortraitCache(16, 40, idle.sched, () => ready.push(cache.pets.filter(Boolean).length + cache.finds.filter(Boolean).length), 6);
    expect(cache.pet(0)).toBeNull();
    expect(idle.queued).toBe(0);
    const fb = fakeBaker(idle, { costMs: 3 });
    cache.start(fb.baker);
    expect(idle.queued).toBe(1);
    // A slice with 13 ms: 3 + 3 (10 left, 7 left >= 6) + 3 (4 left < 6 stop) = 3 portraits.
    idle.run(13);
    expect(fb.calls).toEqual(['pet0', 'pet1', 'pet2']);
    expect(cache.pet(0)).toBe('data:image/png;base64,pet0');
    expect(cache.pet(3)).toBeNull();
    // A crumb of idle time (under minSliceMs, not timed out): no bake, asks again.
    idle.run(4);
    expect(fb.calls.length).toBe(3);
    expect(idle.queued).toBe(1);
    // A timed-out callback with no time left still bakes exactly one.
    idle.run(0, true);
    expect(fb.calls.length).toBe(4);
    let guard = 0;
    while (idle.run(40) && guard++ < 100);
    expect(cache.done).toBe(true);
    expect(fb.calls.length).toBe(56);
    expect(fb.calls[15]).toBe('pet15');
    expect(fb.calls[16]).toBe('find0');
    // 'portraits:ready' after the 16 pets and after the 40 finds.
    expect(ready).toEqual([16, 56]);
    expect(fb.disposed()).toBe(1);
    expect(cache.find(39)).toBe('data:image/png;base64,find39');
    expect(portraitMeter.pets).toBe(16);
    expect(portraitMeter.finds).toBe(40);
    expect(portraitMeter.done).toBe(true);
    expect(portraitMeter.bytes).toBeGreaterThan(0);
    // Never more than 8 in one callback, however long it is.
    const idle2 = fakeIdle();
    const c2 = new PortraitCache(16, 40, idle2.sched, () => {}, 6);
    const fb2 = fakeBaker(idle2, { costMs: 0 });
    c2.start(fb2.baker);
    idle2.run(1000);
    expect(fb2.calls.length).toBe(8);
  });

  it('a two-phase portrait may span idle callbacks; calls start only when the slice has their measured cost left', () => {
    // A fake clock that advances only when a bake "spends" time.
    let clock = 0;
    const idle = fakeIdle();
    const ready: number[] = [];
    const cache = new PortraitCache(2, 1, idle.sched, () => ready.push(1), 6, () => clock);
    const calls: string[] = [];
    const phase = new Map<string, number>();
    const baker: PortraitBaker = {
      bake(kind, id) {
        const key = kind + id;
        calls.push(key);
        clock += 10; // every call (phase) costs 10 ms
        idle.spend(10);
        const p = phase.get(key) ?? 0;
        phase.set(key, p + 1);
        return p === 0 ? PENDING : 'data:image/png;base64,' + key;
      },
      dispose() {},
    };
    cache.start(baker);
    // 12 ms: one call (phase 1 of pet 0); then 2 ms left < 6 ms (minSliceMs): stop. The first call
    // (the program compile on a GPU) is not averaged (lead, browser pass).
    idle.run(12);
    expect(calls).toEqual(['pet0']);
    expect(cache.pet(0)).toBeNull();
    expect(cache.needMs).toBeCloseTo(6);
    // 4 ms is under minSliceMs: wait.
    idle.run(4);
    expect(calls.length).toBe(1);
    // 8 ms: phase 2 of pet 0; that call is averaged (10 ms), so the slice needs 10 now.
    idle.run(8);
    expect(calls).toEqual(['pet0', 'pet0']);
    expect(cache.pet(0)).toBe('data:image/png;base64,pet0');
    expect(cache.needMs).toBeCloseTo(10);
    // A long slice: both phases of pet 1, then phase 1 of the find (30 ms of 35).
    idle.run(35);
    expect(calls).toEqual(['pet0', 'pet0', 'pet1', 'pet1', 'find0']);
    expect(cache.pet(1)).toBe('data:image/png;base64,pet1');
    expect(ready).toEqual([1]); // the pets batch
    // A forced callback (timed out, no time left) still makes exactly one call.
    idle.run(0, true);
    expect(cache.find(0)).toBe('data:image/png;base64,find0');
    expect(cache.done).toBe(true);
    expect(ready).toEqual([1, 1]);
    expect(portraitMeter.maxPhaseMs).toBeCloseTo(10);
    expect(portraitMeter.maxMs).toBeCloseTo(20);
  });

  it('a starved bake (no call for 400 ms) goes ahead in a short slice; a re-kick never stalls it (lead, browser pass)', () => {
    let clock = 0;
    const idle = fakeIdle();
    const cache = new PortraitCache(3, 0, idle.sched, () => {}, 6, () => clock);
    const calls: string[] = [];
    const baker: PortraitBaker = {
      bake(kind, id) {
        calls.push(kind + id);
        clock += 20;
        idle.spend(20);
        return 'data:image/png;base64,' + kind + id;
      },
      dispose() {},
    };
    cache.start(baker);
    idle.run(25); // pet0 (first call, not averaged), then 5 ms left: stop
    idle.run(25); // pet1: averaged at 20 ms
    expect(calls).toEqual(['pet0', 'pet1']);
    expect(cache.needMs).toBeCloseTo(20);
    // Short slices (8 ms < 20 ms) re-kick without baking while the last call is recent...
    clock += 100;
    idle.run(8);
    idle.run(8);
    expect(calls.length).toBe(2);
    // ...but once 400 ms have passed with no call, the next short slice bakes anyway.
    clock += 400;
    idle.run(8);
    expect(calls).toEqual(['pet0', 'pet1', 'pet2']);
    expect(cache.done).toBe(true);
  });

  it('gives up after MAX_FAILS failures in a row (a lost context) and still says ready', () => {
    const idle = fakeIdle();
    const ready: number[] = [];
    const cache = new PortraitCache(16, 40, idle.sched, () => ready.push(1), 6);
    const fb = fakeBaker(idle, { costMs: 1, failFrom: 5 });
    cache.start(fb.baker);
    let guard = 0;
    while (idle.run(50) && guard++ < 100);
    expect(fb.calls.length).toBe(5 + MAX_FAILS);
    expect(cache.done).toBe(true);
    expect(ready.length).toBe(1);
    expect(cache.pet(4)).not.toBeNull();
    expect(cache.pet(5)).toBeNull();
    expect(fb.disposed()).toBe(1);
  });

  it('waits for the baker to prepare (the program compile) before the first bake', async () => {
    const idle = fakeIdle();
    const cache = new PortraitCache(2, 1, idle.sched, () => {}, 6);
    const fb = fakeBaker(idle);
    let release: () => void = () => {};
    fb.baker.prepare = () => new Promise<void>((res) => (release = res));
    cache.start(fb.baker);
    expect(idle.queued).toBe(0);
    release();
    await Promise.resolve();
    await Promise.resolve();
    expect(idle.queued).toBe(1);
    idle.run(50);
    expect(cache.done).toBe(true);
  });

  it('without an idle scheduler it never bakes in a frame: it just finishes empty', () => {
    const cache = new PortraitCache(16, 40, null, () => {}, 6);
    const fb = fakeBaker(fakeIdle());
    cache.start(fb.baker);
    expect(cache.done).toBe(true);
    expect(fb.calls.length).toBe(0);
  });

  it('render without WebGL: the portraits stay null and nothing starts (the UI keeps its icons)', () => {
    const ctx = createTestCtx();
    ctx.player = noopPlayer();
    const r = createRender(ctx);
    ctx.render = r;
    let ready = 0;
    ctx.bus.on('portraits:ready', () => ready++);
    for (let i = 0; i < 80; i++) r.render(1, 1000 / 60);
    for (let i = 0; i < SPECIES.length; i++) expect(r.petPortrait(i)).toBeNull();
    for (let i = 0; i < FINDS.length; i++) expect(r.findPortrait(i)).toBeNull();
    expect(r.petPortrait(-1)).toBeNull();
    expect(ready).toBe(0);
  });
});

describe('lane H portraits: models and framing', () => {
  it('builds pets per portrait, keeps only the last three the stage showed, and finds on demand', () => {
    const m = new ModelCache();
    let petVerts = 0;
    let maxVerts = 0;
    for (let i = 0; i < SPECIES.length; i++) {
      const g = m.buildPet(i) as BufferGeometry;
      const n = g.getAttribute('position').count;
      expect(n).toBeGreaterThan(30);
      expect(m.buildPet(i)).not.toBe(g);
      petVerts += n;
      maxVerts = Math.max(maxVerts, n);
    }
    expect(m.keptCount).toBe(0);
    const a = m.pet(0);
    expect(m.pet(0)).toBe(a);
    m.pet(1);
    m.pet(2);
    m.pet(3); // pet 0 is the oldest: dropped
    expect(m.keptCount).toBe(3);
    expect(m.pet(0)).not.toBe(a);
    // Position + normal + colour: 36 bytes a vertex; the stage keeps at most three.
    console.info(`[p4-h] pet models: ${petVerts} vertices in all 16, largest ${maxVerts} (${Math.round((maxVerts * 36) / 1024)} KB); the stage keeps <= ${Math.round((maxVerts * 36 * 3) / 1024)} KB`);
    expect(maxVerts * 36 * 3).toBeLessThan(400 * 1024);
    for (let i = 0; i < FINDS.length; i++) {
      const g = m.find(i) as BufferGeometry;
      expect(g.getAttribute('position').count).toBeGreaterThan(12);
      g.dispose();
    }
    expect(m.pet(99)).toBeNull();
    expect(m.find(99)).toBeNull();
  });

  /** Project every vertex with a real camera placed from the fit: all inside the square frame. */
  function check(g: BufferGeometry, yaw: number): { maxNdc: number } {
    const pos = g.getAttribute('position').array as Float32Array;
    const f: PortraitFrame = { cx: 0, cy: 0, cz: 0, dist: 0 };
    fitPortrait(pos, yaw, PORTRAIT_PITCH, PORTRAIT_FOV, PORTRAIT_FILL, f);
    const cam = new PerspectiveCamera(PORTRAIT_FOV, 1, 0.001, 100);
    cam.position.set(f.cx, f.cy + Math.sin(PORTRAIT_PITCH) * f.dist, f.cz + Math.cos(PORTRAIT_PITCH) * f.dist);
    cam.lookAt(f.cx, f.cy, f.cz);
    cam.updateMatrixWorld(true);
    cam.updateProjectionMatrix();
    const v = new Vector3();
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    let maxNdc = 0;
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    for (let i = 0; i < pos.length; i += 3) {
      v.set(pos[i] * c + pos[i + 2] * s, pos[i + 1], -pos[i] * s + pos[i + 2] * c).project(cam);
      maxNdc = Math.max(maxNdc, Math.abs(v.x), Math.abs(v.y));
      x0 = Math.min(x0, v.x);
      x1 = Math.max(x1, v.x);
      y0 = Math.min(y0, v.y);
      y1 = Math.max(y1, v.y);
    }
    // Centred: the projected box's middle sits near the frame's middle.
    expect(Math.abs((x0 + x1) / 2)).toBeLessThan(0.08);
    expect(Math.abs((y0 + y1) / 2)).toBeLessThan(0.08);
    return { maxNdc };
  }

  it('fits every pet and find inside the frame, tight (no model drawn tiny), centred', () => {
    const m = new ModelCache();
    for (let i = 0; i < SPECIES.length; i++) {
      const { maxNdc } = check(m.buildPet(i) as BufferGeometry, PET_YAW);
      expect(maxNdc).toBeLessThanOrEqual(PORTRAIT_FILL + 1e-3);
      expect(maxNdc).toBeGreaterThan(PORTRAIT_FILL * 0.9);
    }
    for (let i = 0; i < FINDS.length; i++) {
      const g = m.find(i) as BufferGeometry;
      const { maxNdc } = check(g, FIND_YAW);
      expect(maxNdc).toBeLessThanOrEqual(PORTRAIT_FILL + 1e-3);
      expect(maxNdc).toBeGreaterThan(PORTRAIT_FILL * 0.9);
      g.dispose();
    }
  });
});

describe('lane H portraits: the pixel pass', () => {
  const size = 16;
  const ss = 2;
  const S = size * ss;
  /** A read-back buffer (bottom row first) with an opaque linear colour square in it. */
  function source(x0: number, y0: number, w: number, h: number, lin: [number, number, number]): Uint8Array {
    const px = new Uint8Array(S * S * 4);
    for (let y = y0; y < y0 + h; y++)
      for (let x = x0; x < x0 + w; x++) {
        const i = (y * S + x) * 4;
        px[i] = Math.round(lin[0] * 255);
        px[i + 1] = Math.round(lin[1] * 255);
        px[i + 2] = Math.round(lin[2] * 255);
        px[i + 3] = 255;
      }
    return px;
  }

  it('averages, un-premultiplies, encodes sRGB and flips rows', () => {
    // A square in the bottom-left quarter of the source (rows from the bottom).
    const px = source(0, 0, 16, 16, [0.5, 0.2, 0]);
    const out = new Uint8ClampedArray(size * size * 4);
    finishPixels(px, size, ss, 0, out, new Float32Array(size * size * 4));
    // Output row 15 (bottom) col 0 is inside; row 0 (top) is outside.
    const at = (x: number, y: number) => Array.from(out.slice((y * size + x) * 4, (y * size + x) * 4 + 4));
    expect(at(0, size - 1)).toEqual([188, 124, 0, 255]); // linear 0.5 -> sRGB 188, 0.2 -> 124
    expect(at(0, 0)[3]).toBe(0);
    expect(at(size - 1, size - 1)[3]).toBe(0);
  });

  it('an edge half covered by the model keeps its colour (straight alpha) at half alpha', () => {
    // Column 15 of the source covered: output column 7 averages one covered and one empty column.
    const px = source(15, 0, 1, S, [1, 1, 1]);
    const out = new Uint8ClampedArray(size * size * 4);
    finishPixels(px, size, ss, 0, out, new Float32Array(size * size * 4));
    const i = (5 * size + 7) * 4;
    expect(out[i]).toBe(255);
    expect(out[i + 3]).toBeGreaterThan(120);
    expect(out[i + 3]).toBeLessThan(135);
  });

  it('lays the UI outline under the model, fading out over its radius', () => {
    const px = source(12, 12, 8, 8, [1, 1, 1]); // output pixels 6..9
    const out = new Uint8ClampedArray(size * size * 4);
    finishPixels(px, size, ss, 2, out, new Float32Array(size * size * 4));
    const at = (x: number, y: number) => Array.from(out.slice((y * size + x) * 4, (y * size + x) * 4 + 4));
    expect(at(7, 7)).toEqual([255, 255, 255, 255]); // the model itself
    expect(at(5, 7)).toEqual([OUTLINE_SRGB[0], OUTLINE_SRGB[1], OUTLINE_SRGB[2], 255]); // 1 px out
    expect(at(4, 7)[3]).toBe(255); // 2 px out
    expect(at(3, 7)[3]).toBe(0); // 3 px out: past the radius
    expect(at(0, 0)[3]).toBe(0);
  });

  it('anyAlpha tells a blank read-back (lost context) from a portrait', () => {
    expect(anyAlpha(new Uint8Array(64))).toBe(false);
    expect(anyAlpha(source(3, 3, 1, 1, [0, 0, 0]))).toBe(true);
  });
});
