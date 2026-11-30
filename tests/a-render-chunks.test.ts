import { describe, expect, it } from 'vitest';
import { Group, MeshBasicMaterial } from 'three';
import { BALANCE } from '../src/config/balance';
import type { CellInfo } from '../src/core/contracts';
import { EventBus } from '../src/core/events';
import { FakeWorld } from '../src/core/testing';
import { ChunkManager, chunkOfRow, chunkRange } from '../src/render/chunks';
import { CONTENT } from '../src/render/mesher';

const ROWS = BALANCE.perf.chunkRows;

function setup(gen?: (x: number, y: number, out: CellInfo) => void) {
  const bus = new EventBus();
  const world = new FakeWorld(bus);
  if (gen) {
    const base = world.gen;
    world.gen = (x, y, out) => {
      base(x, y, out);
      gen(x, y, out);
    };
  }
  const parent = new Group();
  const mgr = new ChunkManager(parent, new MeshBasicMaterial(), (x, y, out) => world.getCell(x, y, out), {
    chunkRows: ROWS,
    screens: BALANCE.perf.chunkScreensAround,
    maxBuildsPerFrame: BALANCE.perf.maxChunkRebuildsPerFrame,
    mesh: { seed: 1, cavernTop: 1000, cavernRows: 14, decor: true },
  });
  bus.on('block:broken', (p) => mgr.cellChanged(p.x, p.y));
  return { world, mgr, parent, bus };
}

/** Run frames until the queue is empty; returns builds per frame. */
function drain(mgr: ChunkManager, row: number, screenRows: number, maxFrames = 50): number[] {
  const perFrame: number[] = [];
  for (let i = 0; i < maxFrames; i++) {
    const n = mgr.update(row, screenRows);
    perFrame.push(n);
    if (mgr.pending === 0) break;
  }
  return perFrame;
}

describe('chunk range math', () => {
  it('covers ±2 screen heights around the camera row', () => {
    const r = chunkRange(100, 12.375, 2, ROWS, { k0: 0, k1: 0 });
    expect(r.k0).toBe(Math.floor((100 - 24.75) / ROWS)); // 4
    expect(r.k1).toBe(Math.floor((100 + 24.75) / ROWS)); // 7
    expect(r.k1 - r.k0 + 1).toBe(4);
  });
  it('starts at chunk 0 near the surface and is empty when the window is all sky', () => {
    const r = chunkRange(-3, 14, 2, ROWS, { k0: 0, k1: 0 });
    expect(r.k0).toBe(0);
    expect(r.k1).toBe(1);
    const sky = chunkRange(-100, 12, 2, ROWS, { k0: 0, k1: 0 });
    expect(sky.k1).toBeLessThan(sky.k0);
  });
  it('maps rows to chunks', () => {
    expect(chunkOfRow(0, ROWS)).toBe(0);
    expect(chunkOfRow(15, ROWS)).toBe(0);
    expect(chunkOfRow(16, ROWS)).toBe(1);
    expect(chunkOfRow(1000, ROWS)).toBe(62);
  });
});

describe('chunk manager: dirty queue and lifecycle', () => {
  it('creates exactly the chunks in range and builds at most one per frame, nearest first', () => {
    const { mgr } = setup();
    const first = mgr.update(100, 12.375);
    expect(first).toBe(1);
    expect(mgr.count).toBe(4);
    // nearest dirty chunk to row 100 is the one containing it
    expect(mgr.find(chunkOfRow(100, ROWS))?.built).toBe(true);
    const frames = drain(mgr, 100, 12.375);
    expect(Math.max(...frames)).toBeLessThanOrEqual(1);
    expect(mgr.builds).toBe(4);
    expect(mgr.update(100, 12.375)).toBe(0); // nothing changed: no rebuild
  });

  it('on-screen chunks sample at once; off-screen ones spread their sampling over frames', () => {
    const bus = new EventBus();
    const world = new FakeWorld(bus);
    let calls = 0;
    const mgr = new ChunkManager(
      new Group(),
      new MeshBasicMaterial(),
      (x, y, out) => {
        calls++;
        return world.getCell(x, y, out);
      },
      { chunkRows: ROWS, screens: 2, maxBuildsPerFrame: 1, sliceRows: 6, mesh: { seed: 1, cavernTop: 1000, cavernRows: 14, decor: false } },
    );
    const perFrame: number[] = [];
    for (let i = 0; i < 40 && (i === 0 || mgr.pending > 0); i++) {
      calls = 0;
      mgr.update(103.5, 12.375); // screen rows ~97..110: only chunk 6 is on screen
      perFrame.push(calls);
    }
    // frame 1: the on-screen chunk, all 18 padded rows x 58 columns, meshed immediately
    expect(perFrame[0]).toBe(18 * 58);
    expect(mgr.find(6)?.built).toBe(true);
    // later frames never sample more than one slice
    for (let i = 1; i < perFrame.length; i++) expect(perFrame[i]).toBeLessThanOrEqual(6 * 58);
    expect(mgr.builds).toBe(mgr.count);
    expect(perFrame.length).toBe(1 + (mgr.count - 1) * 3); // off-screen chunks take 3 slices each
  });

  it('a blast dirtying many cells of one chunk costs a single rebuild', () => {
    const { mgr, world } = setup();
    drain(mgr, 100, 12.375);
    const before = mgr.builds;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) world.breakCell(25 + dx, 100 + dy, 'blast');
    const frames = drain(mgr, 100, 12.375);
    expect(Math.max(...frames)).toBeLessThanOrEqual(1);
    expect(mgr.builds - before).toBe(1);
  });

  it('changes in two chunks are spread over two frames', () => {
    const { mgr, world } = setup();
    drain(mgr, 100, 12.375);
    const before = mgr.builds;
    world.breakCell(25, 88, 'chain'); // chunk 5
    world.breakCell(25, 100, 'chain'); // chunk 6
    expect(mgr.update(100, 12.375)).toBe(1);
    expect(mgr.update(100, 12.375)).toBe(1);
    expect(mgr.update(100, 12.375)).toBe(0);
    expect(mgr.builds - before).toBe(2);
  });

  it('a break on a chunk border row re-meshes both chunks that see it', () => {
    const { mgr, world } = setup();
    drain(mgr, 100, 12.375);
    const before = mgr.builds;
    world.breakCell(25, 96, 'dig'); // first row of chunk 6: chunk 5 sees it in its border
    const frames = drain(mgr, 100, 12.375);
    expect(Math.max(...frames)).toBeLessThanOrEqual(1);
    expect(mgr.builds - before).toBe(2);
  });

  it('releases chunks that leave the window and reuses pooled ones', () => {
    const { mgr } = setup();
    drain(mgr, 100, 12.375);
    drain(mgr, 400, 12.375);
    const r = chunkRange(400, 12.375, 2, ROWS, { k0: 0, k1: 0 });
    expect(mgr.count).toBe(r.k1 - r.k0 + 1);
    for (const c of mgr.active) {
      expect(c.k).toBeGreaterThanOrEqual(r.k0);
      expect(c.k).toBeLessThanOrEqual(r.k1);
      expect(c.built).toBe(true);
    }
  });

  it('only rebuilds on change; invalidateAll re-samples everything (world reset)', () => {
    const { mgr } = setup();
    drain(mgr, 50, 12.375);
    const before = mgr.builds;
    for (let i = 0; i < 10; i++) mgr.update(50, 12.375);
    expect(mgr.builds).toBe(before);
    mgr.invalidateAll();
    const frames = drain(mgr, 50, 12.375);
    expect(Math.max(...frames)).toBe(1);
    expect(mgr.builds - before).toBe(mgr.count);
  });

  it('resampleRect picks up silent world changes (seam ore mined out by a passing rival)', () => {
    let seamMined = false;
    const { mgr } = setup((x, y, out) => {
      if (out.solid && x === 21 && y === 100 && !seamMined) out.ore = 1;
    });
    drain(mgr, 100, 12.375);
    const gemsAt = () => {
      let n = 0;
      for (const c of mgr.active) for (let i = 0; i < c.content.count; i++) if (c.content.kind[i] === CONTENT.Gem && c.content.x[i] === 21) n++;
      return n;
    };
    expect(gemsAt()).toBe(1);
    seamMined = true;
    const before = mgr.builds;
    mgr.resampleRect(21, 29, 98, 102);
    const frames = drain(mgr, 100, 12.375);
    expect(Math.max(...frames)).toBeLessThanOrEqual(1);
    expect(mgr.builds - before).toBe(1);
    expect(gemsAt()).toBe(0);
  });

  it('collects content records for ore in the diggable area', () => {
    const { mgr } = setup((x, y, out) => {
      if (out.solid && x === 25 && y % 10 === 0) out.ore = 2;
    });
    drain(mgr, 100, 12.375);
    let gems = 0;
    for (const c of mgr.active) for (let i = 0; i < c.content.count; i++) if (c.content.kind[i] === CONTENT.Gem) gems++;
    // rows 64..127 hold ore every 10 rows in column 25
    expect(gems).toBe(6);
  });
});

describe('chunk manager: idle prefetch of far chunks (QA R2-16)', () => {
  /** A manual requestIdleCallback: callbacks wait until run() with a chosen deadline. */
  function manualIdle() {
    const q: ((d: { didTimeout: boolean; timeRemaining(): number }) => void)[] = [];
    return {
      sched: (fn: (d: { didTimeout: boolean; timeRemaining(): number }) => void) => void q.push(fn),
      get queued() {
        return q.length;
      },
      run(ms: number, didTimeout = false) {
        const fns = q.splice(0, q.length);
        let left = ms;
        // Each job "costs" 1 ms of the idle period.
        for (const fn of fns) fn({ didTimeout, timeRemaining: () => (left -= 1) + 1 });
      },
    };
  }

  function idleSetup(idle: ReturnType<typeof manualIdle> | null) {
    const bus = new EventBus();
    const world = new FakeWorld(bus);
    let calls = 0;
    const mgr = new ChunkManager(
      new Group(),
      new MeshBasicMaterial(),
      (x, y, out) => {
        calls++;
        return world.getCell(x, y, out);
      },
      { chunkRows: ROWS, screens: 2, maxBuildsPerFrame: 1, sliceRows: 6, idle: idle ? idle.sched : null, mesh: { seed: 1, cavernTop: 1000, cavernRows: 14, decor: false } },
    );
    bus.on('block:broken', (p) => mgr.cellChanged(p.x, p.y));
    return { mgr, world, calls: () => calls, reset: () => (calls = 0) };
  }

  it('frames only build chunks near the view; far chunks are sampled and meshed in idle time', () => {
    const idle = manualIdle();
    const s = idleSetup(idle);
    // Screen rows ~97..110 (12.375 rows): chunks 4..8 exist; with 1 screen of "near" (rows 85..122)
    // chunks 5..7 get frame jobs, 4 and 8 wait for idle time.
    for (let i = 0; i < 20; i++) s.mgr.update(103.5, 12.375);
    expect(s.mgr.count).toBe(5);
    for (const k of [5, 6, 7]) expect(s.mgr.find(k)?.built, `chunk ${k}`).toBe(true);
    for (const k of [4, 8]) expect(s.mgr.find(k)?.built, `chunk ${k}`).toBe(false);
    expect(s.mgr.idleJobs).toBe(0);
    expect(idle.queued).toBe(1); // one idle request, not one per frame
    // A frame now samples nothing (the far chunk waits for idle time).
    s.reset();
    s.mgr.update(103.5, 12.375);
    expect(s.calls()).toBe(0);
    // QA R3-03: one job per idle period (even a roomy one), one idle period per frame. The far
    // chunks' slices and meshes take 6 frames that have no in-frame job of their own.
    idle.run(50);
    expect(s.mgr.idleJobs).toBe(1);
    expect(idle.queued).toBe(0); // no chained request inside the same frame
    for (let f = 0; f < 5; f++) {
      s.mgr.update(103.5, 12.375);
      idle.run(50);
    }
    expect(s.mgr.find(4)?.built).toBe(true);
    expect(s.mgr.find(8)?.built).toBe(true);
    expect(s.mgr.idleJobs).toBe(6); // 3 slices each, the last one meshes
    expect(s.mgr.pending).toBe(0);
    s.mgr.update(103.5, 12.375);
    expect(idle.queued).toBe(0);
  });

  it('a timed-out idle callback does one job; a busy one does none; the next frame asks again', () => {
    const idle = manualIdle();
    const s = idleSetup(idle);
    for (let i = 0; i < 20; i++) s.mgr.update(103.5, 12.375);
    idle.run(2); // under 3 ms left: no job
    expect(s.mgr.idleJobs).toBe(0);
    expect(idle.queued).toBe(0); // it does not re-ask from inside the idle callback...
    s.mgr.update(103.5, 12.375);
    expect(idle.queued).toBe(1); // ...the next frame does
    idle.run(0, true);
    expect(s.mgr.idleJobs).toBe(1);
    for (let i = 0; i < 5; i++) {
      s.mgr.update(103.5, 12.375);
      idle.run(0, true);
    }
    expect(s.mgr.idleJobs).toBe(6);
    expect(s.mgr.pending).toBe(0);
  });

  it('never late on screen: with no idle time a chunk coming near is still built in frames', () => {
    const idle = manualIdle();
    const s = idleSetup(idle);
    // Scroll down 1 row per frame for 200 rows and never give the page any idle time.
    let built = 0;
    for (let f = 0; f < 200; f++) {
      const row = 103.5 + f;
      s.mgr.update(row, 12.375);
      // Every chunk overlapping the visible rows is built.
      const top = row - 12.375 / 2;
      const bottom = row + 12.375 / 2;
      for (const c of s.mgr.active) {
        if (c.y0 <= bottom && c.y0 + ROWS - 1 >= top) {
          expect(c.built, `frame ${f} chunk ${c.k}`).toBe(true);
          built++;
        }
      }
      expect(s.mgr.lastBuilds).toBeLessThanOrEqual(1);
    }
    expect(built).toBeGreaterThan(200);
  });

  it('breaks next to the miner still rebuild in the same frame', () => {
    const idle = manualIdle();
    const s = idleSetup(idle);
    for (let i = 0; i < 20; i++) s.mgr.update(103.5, 12.375);
    idle.run(50);
    const before = s.mgr.builds;
    s.world.breakCell(25, 104, 'dig');
    expect(s.mgr.update(103.5, 12.375)).toBe(1);
    expect(s.mgr.builds - before).toBe(1);
  });

  it('without an idle scheduler nothing changes (every job in frames, as before)', () => {
    const s = idleSetup(null);
    for (let i = 0; i < 20; i++) s.mgr.update(103.5, 12.375);
    expect(s.mgr.pending).toBe(0);
    expect(s.mgr.idleJobs).toBe(0);
  });

  // QA R3-03 (SPEC §18 "at most one chunk rebuild per frame"): the cap holds across the in-frame
  // path and idle time together, including the idle callback forced by its timeout.
  it('at most one chunk job per animation frame across frame and idle jobs, timed out or not', () => {
    const idle = manualIdle();
    const s = idleSetup(idle);
    for (let i = 0; i < 20; i++) s.mgr.update(103.5, 12.375);
    expect(s.mgr.find(4)?.built).toBe(false); // far chunks still waiting for idle time
    // Digging next to the miner every frame: each frame's job is the in-frame rebuild, and no idle
    // callback adds a second one, however much room it has or whether it timed out.
    for (let f = 0; f < 12; f++) {
      s.world.breakCell(22 + (f % 7), 100 + (f % 6), 'dig');
      const idleBefore = s.mgr.idleJobs;
      const frameJobs = s.mgr.update(103.5, 12.375);
      // The frame's one idle callback arrives roomy on even frames and forced by its timeout on
      // odd ones (review: each variant must meet a frame that already ran its job).
      expect(idle.queued, `frame ${f}`).toBe(1);
      if (f % 2 === 0) idle.run(50);
      else idle.run(0, true);
      expect(idle.queued, `frame ${f}`).toBe(0); // and it does not ask again from inside itself
      const jobs = frameJobs + (s.mgr.idleJobs - idleBefore);
      expect(jobs, `frame ${f}`).toBe(1);
      expect(s.mgr.frameJobs).toBeLessThanOrEqual(1);
    }
    expect(s.mgr.find(4)?.built).toBe(false);
    // Digging stops: frames have no job of their own, so idle time gets exactly one per frame.
    for (let f = 0; f < 6; f++) {
      const idleBefore = s.mgr.idleJobs;
      expect(s.mgr.update(103.5, 12.375)).toBe(0);
      if (f % 2 === 0) idle.run(50);
      else idle.run(0, true);
      idle.run(50); // nothing more is queued in this frame interval
      expect(s.mgr.idleJobs - idleBefore, `quiet frame ${f}`).toBe(1);
    }
    expect(s.mgr.pending).toBe(0);
  });

  // Lift rides: the fastest ride covers ~1,500 m in the 25 s cap (60 m/s average, 90 m/s at the
  // eased peak), i.e. 1.5 rows per frame at 60 fps and 3 at 30 fps; 6 rows per frame is 180 m/s at
  // 30 fps. With one job per frame and no idle time at all, nothing on screen is ever late.
  for (const speed of [3, 6]) {
    for (const dir of [1, -1]) {
      it(`a ride at ${speed} rows per frame (${dir > 0 ? 'down' : 'up'}) with no idle time: every chunk on screen is built`, () => {
        const idle = manualIdle();
        const s = idleSetup(idle);
        const from = dir > 0 ? 60.5 : 1500.5;
        for (let i = 0; i < 20; i++) s.mgr.update(from, 12.375);
        let checked = 0;
        for (let f = 0; f < Math.floor(1400 / speed); f++) {
          const row = from + dir * speed * f;
          s.mgr.update(row, 12.375);
          expect(s.mgr.lastBuilds).toBeLessThanOrEqual(1);
          const top = row - 12.375 / 2;
          const bottom = row + 12.375 / 2;
          for (const c of s.mgr.active) {
            if (c.y0 <= bottom && c.y0 + ROWS - 1 >= top) {
              expect(c.built, `frame ${f} row ${row} chunk ${c.k}`).toBe(true);
              checked++;
            }
          }
        }
        expect(checked).toBeGreaterThan(200);
        expect(s.mgr.idleJobs).toBe(0);
      });
    }
  }

  it('with idle time on every frame, far chunks are prefetched during a ride', () => {
    const idle = manualIdle();
    const s = idleSetup(idle);
    for (let i = 0; i < 20; i++) s.mgr.update(60.5, 12.375);
    for (let f = 0; f < 300; f++) {
      s.mgr.update(60.5 + 1.5 * f, 12.375);
      idle.run(50);
    }
    expect(s.mgr.idleJobs).toBeGreaterThan(20);
  });
});

describe('chunk manager: rebuilds re-mesh only the edit band (QA R3-02)', () => {
  function mgrFor(world: FakeWorld) {
    return new ChunkManager(new Group(), new MeshBasicMaterial(), (x, y, out) => world.getCell(x, y, out), {
      chunkRows: ROWS,
      screens: 2,
      maxBuildsPerFrame: 1,
      mesh: { seed: 1, cavernTop: 1000, cavernRows: 14, decor: true },
    });
  }
  function oreEverywhere(x: number, y: number, out: CellInfo): void {
    if (out.solid && (x * 7 + y * 3) % 5 === 0) out.ore = (x + y) % 4;
  }
  /** The drawn part of a chunk's buffers (draw range), as plain arrays. */
  function drawn(mgr: ChunkManager, k: number) {
    const c = mgr.find(k)!;
    const g = c.mesh.geometry;
    const ni = g.drawRange.count;
    const idx = Array.from((g.getIndex()!.array as Uint32Array).subarray(0, ni));
    let nv = 0;
    for (const i of idx) nv = Math.max(nv, i + 1);
    const attr = (name: string, k2: number) => Array.from((g.getAttribute(name).array as Float32Array).subarray(0, nv * k2));
    const content: number[] = [];
    for (let i = 0; i < c.content.count; i++) content.push(c.content.kind[i], c.content.x[i], c.content.y[i], c.content.a[i], c.content.b[i]);
    return { idx, pos: attr('position', 3), nor: attr('normal', 3), col: attr('color', 3), glow: attr('aGlow', 1), phase: attr('aPhase', 1), content };
  }

  it('a dig rebuild meshes only the band and leaves exactly the geometry of a full build', () => {
    const bus = new EventBus();
    const world = new FakeWorld(bus);
    const base = world.gen;
    world.gen = (x, y, out) => {
      base(x, y, out);
      oreEverywhere(x, y, out);
    };
    const mgr = mgrFor(world);
    bus.on('block:broken', (p) => mgr.cellChanged(p.x, p.y));
    drain(mgr, 100, 12.375);
    const builds = mgr.builds;
    // Dig a little cave, a wall cell and the lane edges, then rebuild.
    for (const [x, y] of [[25, 100], [25, 101], [24, 101], [21, 102], [29, 103], [23, 99]]) world.breakCell(x, y, 'dig');
    drain(mgr, 100, 12.375);
    expect(mgr.bandBuilds).toBeGreaterThan(0);
    expect(mgr.builds - builds).toBe(mgr.bandBuilds);
    // A fresh manager over the same (dug) world builds every chunk in full: identical buffers.
    const fresh = mgrFor(world);
    drain(fresh, 100, 12.375);
    expect(fresh.bandBuilds).toBe(0);
    for (const k of [5, 6, 7]) expect(drawn(mgr, k), `chunk ${k}`).toEqual(drawn(fresh, k));
  });

  it('a change outside the diggable columns rebuilds the whole chunk', () => {
    const { mgr } = setup();
    drain(mgr, 100, 12.375);
    const band = mgr.bandBuilds;
    const builds = mgr.builds;
    mgr.cellChanged(5, 100); // a rival lane cell (no game edit does this; a guard)
    mgr.cellChanged(30, 101); // the band's own edge column: its neighbour x 31 is static
    drain(mgr, 100, 12.375);
    expect(mgr.builds - builds).toBe(1);
    expect(mgr.bandBuilds).toBe(band);
    mgr.cellChanged(25, 100);
    drain(mgr, 100, 12.375);
    expect(mgr.bandBuilds).toBe(band + 1);
  });

  it('a band rebuild keeps a full build that is still waiting for upload (both ranges go up)', () => {
    const { mgr, world } = setup();
    mgr.update(100, 12.375); // full build of chunk 6, not uploaded (nothing rendered yet)
    world.breakCell(25, 100, 'dig');
    mgr.update(100, 12.375); // band rebuild of chunk 6 before any render
    const c = mgr.find(6)!;
    expect(mgr.bandBuilds).toBe(1);
    const pos = c.mesh.geometry.getAttribute('position') as import('three').BufferAttribute;
    let lo = Infinity;
    let hi = 0;
    for (const r of pos.updateRanges) {
      lo = Math.min(lo, r.start);
      hi = Math.max(hi, r.start + r.count);
    }
    expect(lo).toBe(0);
    expect(hi).toBeGreaterThanOrEqual(c.staticV * 3);
  });
});

describe('chunk manager: silent re-samples rebuild only on change (QA R2-16)', () => {
  it('resampleRect over rows with nothing changed costs no rebuild', () => {
    const { mgr } = setup();
    drain(mgr, 100, 12.375);
    const before = mgr.builds;
    // A rival crossing rows 98..102 where no seam lies: the cells read the same.
    mgr.resampleRect(21, 29, 98, 102);
    expect(mgr.pending).toBe(0);
    expect(mgr.update(100, 12.375)).toBe(0);
    expect(mgr.builds).toBe(before);
  });
});
