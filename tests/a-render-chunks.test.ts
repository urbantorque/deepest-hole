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
    // A roomy idle period does the far chunk's slices and its mesh.
    idle.run(50);
    expect(s.mgr.find(4)?.built).toBe(true);
    expect(s.mgr.find(8)?.built).toBe(true);
    expect(s.mgr.idleJobs).toBe(6); // 3 slices each, the last one meshes
    expect(s.mgr.pending).toBe(0);
    expect(idle.queued).toBe(0);
  });

  it('a timed-out idle callback does one job and asks again; a busy one does nothing', () => {
    const idle = manualIdle();
    const s = idleSetup(idle);
    for (let i = 0; i < 20; i++) s.mgr.update(103.5, 12.375);
    idle.run(2); // under 3 ms left: no job
    expect(s.mgr.idleJobs).toBe(0);
    expect(idle.queued).toBe(1); // asked again
    idle.run(0, true);
    expect(s.mgr.idleJobs).toBe(1);
    expect(idle.queued).toBe(1);
    for (let i = 0; i < 5; i++) idle.run(0, true);
    expect(s.mgr.idleJobs).toBe(6);
    expect(s.mgr.pending).toBe(0);
    expect(idle.queued).toBe(0);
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
