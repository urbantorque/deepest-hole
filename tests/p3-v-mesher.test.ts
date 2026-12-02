/**
 * Lane V (Roadmap Phase 3): mesher output for the Void art pass and the new cell looks.
 * Pure: a fake cell sampler in, typed-array geometry and content records out.
 */
import { describe, expect, it } from 'vitest';
import { emptyCell, type CellInfo } from '../src/core/contracts';
import { FIELD_COLS, isDiggable, isWallX, layerOfRow } from '../src/core/field';
import { SPECIAL } from '../src/core/ids';
import { SKY_MARK } from '../src/render/materials';
import {
  BACK_Z,
  CHIME_PIP_GAP,
  CONTENT,
  ChunkGrid,
  ContentList,
  FRONT_Z,
  LODE_CRACKS,
  MeshBuffers,
  meshChunk,
  type CellSampler,
  type MeshOptions,
} from '../src/render/mesher';
import { CHIME_COLORS, LIN_CHIME, LIN_LODE_GLOW, blockColor } from '../src/render/palette';

const OPTS: MeshOptions = { seed: 1, cavernTop: 1000, cavernRows: 14, decor: true };
const ROWS = 16;

type Extra = (x: number, y: number, out: CellInfo) => void;

function sampler(dug: Set<string>, extra?: Extra): CellSampler {
  return (x, y, out) => {
    Object.assign(out, emptyCell());
    out.x = x;
    out.y = y;
    out.solid = y >= 0 && !dug.has(`${x},${y}`);
    out.layer = layerOfRow(y);
    out.wall = isWallX(x);
    out.diggable = isDiggable(x, y);
    out.hp = out.solid ? 1 : 0;
    extra?.(x, y, out);
    return out;
  };
}

function mesh(s: CellSampler, y0: number, opts: MeshOptions = OPTS) {
  const g = new ChunkGrid(ROWS);
  g.sample(s, y0, ROWS, opts.seed);
  const out = new MeshBuffers(1024);
  const content = new ContentList();
  meshChunk(g, opts, out, content);
  return { out, content, grid: g };
}

/**
 * aPhase of the 4 vertices of cell (x, y)'s back-wall quad (emitBackWall writes bottom-left, then
 * bottom-right, top-right, top-left), or [] when the cell has no back wall.
 */
function backWallPhases(out: MeshBuffers, x: number, y: number): number[] {
  const at = (i: number, px: number, py: number) =>
    Math.abs(out.pos[i * 3] - px) < 1e-6 && Math.abs(out.pos[i * 3 + 1] - py) < 1e-6 && Math.abs(out.pos[i * 3 + 2] - BACK_Z) < 1e-6 && out.nor[i * 3 + 2] === 1;
  for (let i = 0; i + 3 < out.vCount; i++) {
    if (at(i, x, -(y + 1)) && at(i + 1, x + 1, -(y + 1)) && at(i + 2, x + 1, -y) && at(i + 3, x, -y)) return [out.phase[i], out.phase[i + 1], out.phase[i + 2], out.phase[i + 3]];
  }
  return [];
}

/** Vertices just in front of the back wall (where the old baked Void specks sat). */
function specksOnBackWall(out: MeshBuffers): number {
  let n = 0;
  for (let i = 0; i < out.vCount; i++) if (Math.abs(out.pos[i * 3 + 2] - (BACK_Z + 0.004)) < 1e-6) n++;
  return n;
}

function records(content: ContentList, kind: number): { x: number; y: number; a: number }[] {
  const res: { x: number; y: number; a: number }[] = [];
  for (let i = 0; i < content.count; i++) if (content.kind[i] === kind) res.push({ x: content.x[i], y: content.y[i], a: content.a[i] });
  return res;
}

describe('Void starfield back walls (lane V)', () => {
  it('dug Void cells below the cavern carry SKY_MARK on their back wall, with no baked specks', () => {
    const dug = new Set<string>();
    for (let y = 1040; y < 1056; y++) for (let x = 23; x <= 27; x++) dug.add(`${x},${y}`);
    const { out } = mesh(sampler(dug), 1040);
    const ph = backWallPhases(out, 25, 1045);
    expect(ph.length).toBe(4);
    for (const p of ph) expect(p).toBe(SKY_MARK);
    // The shader's parallax stars replace the old specks glued to the wall.
    expect(specksOnBackWall(out)).toBe(0);
  });

  it('other layers, Void rooms and the cavern rows keep plain back walls', () => {
    const magma = mesh(sampler(new Set(['25,700'])), 688).out;
    for (const p of backWallPhases(magma, 25, 700)) expect(p).toBe(-1);
    expect(backWallPhases(magma, 25, 700).length).toBe(4);

    const room = mesh(
      sampler(new Set(['25,1045']), (x, y, out) => {
        if (x === 25 && y === 1045) out.roomId = 3;
      }),
      1040,
    ).out;
    const rp = backWallPhases(room, 25, 1045);
    expect(rp.length).toBe(4);
    for (const p of rp) expect(p).toBe(-1);

    // Rows inside Gerald's cavern have no near back wall at all (the shell is the far one).
    const cav = mesh(sampler(new Set(['25,1005'])), 992).out;
    expect(backWallPhases(cav, 25, 1005).length).toBe(0);

    // Crystal back walls still get their faint glints.
    const dug = new Set<string>();
    for (let y = 400; y < 416; y++) for (let x = 21; x <= 29; x++) dug.add(`${x},${y}`);
    expect(specksOnBackWall(mesh(sampler(dug), 400).out)).toBeGreaterThan(0);
  });

  it('a Phase block shows the starfield behind it and carries no rock decals', () => {
    const s = sampler(new Set(), (x, y, out) => {
      if (y >= 1040 && y < 1056 && x >= 21 && x <= 29) out.special = SPECIAL.Phase;
    });
    const { out } = mesh(s, 1040);
    const ph = backWallPhases(out, 25, 1045);
    expect(ph.length).toBe(4);
    for (const p of ph) expect(p).toBe(SKY_MARK);
    // Every face vertex in the band x 21..29 carries a phase offset, so no decal sits on a phase block.
    let decalOnPhase = 0;
    for (let i = 0; i < out.vCount; i++) {
      const o = i * 3;
      const px = out.pos[o];
      if (px < 21 || px > 30) continue;
      if (out.pos[o + 2] > FRONT_Z + 0.001 && out.phase[i] < 0) decalOnPhase++;
    }
    expect(decalOnPhase).toBe(0);
  });
});

describe('Mother Lode geode cell (lane V)', () => {
  const at = (x: number, y: number) => (cx: number, cy: number, out: CellInfo) => {
    if (cx === x && cy === y) {
      out.special = SPECIAL.MotherLode;
      out.ore = 3; // whatever the generated cell held: the geode is the payout, never a gem too
    }
  };

  it('records one Lode content and no gem, with glowing Mythic cracks around it', () => {
    const plain = mesh(sampler(new Set()), 64, { ...OPTS, decor: false });
    const { out, content } = mesh(sampler(new Set(), at(28, 70)), 64, { ...OPTS, decor: false });
    expect(records(content, CONTENT.Lode)).toEqual([{ x: 28, y: 70, a: 0 }]);
    expect(records(content, CONTENT.Gem)).toEqual([]);
    expect(out.faces.decal - plain.out.faces.decal).toBe(LODE_CRACKS * 2);
    let pink = 0;
    for (let i = 0; i < out.vCount; i++) {
      if (out.glow[i] < 1) continue;
      const o = i * 3;
      if (Math.abs(out.col[o] - LIN_LODE_GLOW[0]) < 1e-6 && Math.abs(out.col[o + 1] - LIN_LODE_GLOW[1]) < 1e-6) pink++;
    }
    expect(pink).toBe(LODE_CRACKS * 4);
  });

  it('the block itself reads as a geode rind, not rock', () => {
    const rock = new Float32Array(3);
    const lode = new Float32Array(3);
    blockColor(2, true, false, SPECIAL.None, -1, 0.5, 0.5, rock, 0);
    blockColor(2, true, false, SPECIAL.MotherLode, -1, 0.5, 0.5, lode, 0);
    // Darker overall, and redder than it is green (a pink cast on grey Stone).
    expect(lode[0] + lode[1] + lode[2]).toBeLessThan(rock[0] + rock[1] + rock[2]);
    expect(lode[0] / lode[1]).toBeGreaterThan(rock[0] / rock[1] + 0.2);
  });
});

describe('Crystal Temple chime cells (lane V)', () => {
  const chimes = (cx: number, cy: number, out: CellInfo) => {
    if (cy === 400 && cx >= 23 && cx <= 26) {
      out.special = SPECIAL.Chime;
      out.crystalColor = cx - 23;
      out.roomId = 1;
    }
  };

  it('records each chime with its note and shows note + 1 pips in the note colour', () => {
    const plain = mesh(sampler(new Set()), 400, { ...OPTS, decor: false });
    const { out, content } = mesh(sampler(new Set(), chimes), 400, { ...OPTS, decor: false });
    expect(records(content, CONTENT.Chime)).toEqual([0, 1, 2, 3].map((n) => ({ x: 23 + n, y: 400, a: n })));
    // pips 1 + 2 + 3 + 4, plus a two-line frame on each of the four chimes
    expect(out.faces.decal - plain.out.faces.decal).toBe(10 + 4 * 2);
    for (let note = 0; note < 4; note++) {
      // Pip vertices: full glow, note colour, inside this chime's cell, on the bottom pip row.
      const cx = 23 + note + 0.5;
      const xs = new Set<number>();
      for (let i = 0; i < out.vCount; i++) {
        const o = i * 3;
        if (out.glow[i] !== 1 || Math.abs(out.pos[o + 1] + 400.92) > 0.06) continue;
        if (Math.abs(out.pos[o] - cx) > 0.5) continue;
        expect(out.col[o]).toBeCloseTo(LIN_CHIME[note * 3], 6);
        expect(out.col[o + 2]).toBeCloseTo(LIN_CHIME[note * 3 + 2], 6);
        // A pip is a diamond: its left and right corners are its x extremes; count pip centres.
        xs.add(Math.round((out.pos[o] - cx) / CHIME_PIP_GAP));
      }
      expect(xs.size).toBeGreaterThanOrEqual(note + 1);
    }
  });

  it('the four notes climb in lightness, so the scale reads without colour', () => {
    const lum: number[] = [];
    for (let n = 0; n < CHIME_COLORS.length; n++) lum.push(0.2126 * LIN_CHIME[n * 3] + 0.7152 * LIN_CHIME[n * 3 + 1] + 0.0722 * LIN_CHIME[n * 3 + 2]);
    for (let n = 1; n < lum.length; n++) expect(lum[n]).toBeGreaterThan(lum[n - 1]);
  });

  it('chime blocks take their note colour; meshes stay deterministic', () => {
    const a = new Float32Array(3);
    const b = new Float32Array(3);
    blockColor(4, false, false, SPECIAL.Chime, 0, 0.5, 0.5, a, 0);
    blockColor(4, false, false, SPECIAL.Chime, 3, 0.5, 0.5, b, 0);
    expect(b[1]).toBeGreaterThan(a[1]);
    const s = sampler(new Set(['25,401']), chimes);
    const m1 = mesh(s, 400).out;
    const m2 = mesh(s, 400).out;
    expect(Array.from(m1.pos.subarray(0, m1.vCount * 3))).toEqual(Array.from(m2.pos.subarray(0, m2.vCount * 3)));
    expect(m1.vCount).toBeGreaterThan(FIELD_COLS * ROWS);
  });
});
