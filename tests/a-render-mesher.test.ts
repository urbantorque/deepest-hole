import { describe, expect, it } from 'vitest';
import { emptyCell, type CellInfo } from '../src/core/contracts';
import { FIELD_COLS, isDiggable, isWallX, layerOfRow } from '../src/core/field';
import { SPECIAL } from '../src/core/ids';
import { phaseOffset } from '../src/core/phase';
import {
  BACK_Z,
  CONTENT,
  ChunkGrid,
  ContentList,
  FRONT_TRIS,
  FRONT_VERTS,
  MeshBuffers,
  meshChunk,
  type CellSampler,
  type MeshOptions,
} from '../src/render/mesher';

const OPTS: MeshOptions = { seed: 1, cavernTop: 1000, cavernRows: 14, decor: false };
const ROWS = 16;
const CELLS = ROWS * FIELD_COLS;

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
  const out = new MeshBuffers(1024); // small on purpose: exercises growth
  const content = new ContentList();
  meshChunk(g, opts, out, content);
  return { out, content, grid: g };
}

/** Count vertices whose normal equals n and whose coordinate `axis` equals v. */
function countVerts(out: MeshBuffers, nx: number, ny: number, nz: number, axis: 0 | 1 | 2, v: number): number {
  let n = 0;
  for (let i = 0; i < out.vCount; i++) {
    const o = i * 3;
    if (Math.abs(out.nor[o] - nx) < 1e-6 && Math.abs(out.nor[o + 1] - ny) < 1e-6 && Math.abs(out.nor[o + 2] - nz) < 1e-6 && Math.abs(out.pos[o + axis] - v) < 1e-6) n++;
  }
  return n;
}

describe('mesher face counts (SPEC §20.2)', () => {
  it('all-solid chunk: exactly one bevelled front face per cell, nothing else', () => {
    const { out } = mesh(sampler(new Set()), 32);
    expect(out.faces.front).toBe(CELLS);
    expect(out.faces.side).toBe(0);
    expect(out.faces.back).toBe(0);
    expect(out.faces.decal).toBe(0);
    expect(out.vCount).toBe(CELLS * FRONT_VERTS);
    expect(out.iCount / 3).toBe(CELLS * FRONT_TRIS);
  });

  it('a single dug cell: its 4 neighbours gain exactly one facing side each, plus one back wall', () => {
    const { out } = mesh(sampler(new Set(['25,40'])), 32);
    expect(out.faces.front).toBe(CELLS - 1);
    expect(out.faces.side).toBe(4);
    expect(out.faces.back).toBe(1);
    // left neighbour's right face at x = 25 (normal +x), right neighbour's left face at x = 26 (-x)
    expect(countVerts(out, 1, 0, 0, 0, 25)).toBe(4);
    expect(countVerts(out, -1, 0, 0, 0, 26)).toBe(4);
    // cell above: bottom face at world y = -40 (normal -y); cell below: top face at y = -41 (+y)
    expect(countVerts(out, 0, -1, 0, 1, -40)).toBe(4);
    expect(countVerts(out, 0, 1, 0, 1, -41)).toBe(4);
    expect(out.iCount / 3).toBe((CELLS - 1) * FRONT_TRIS + 4 * 2 + 2);
  });

  it('never emits faces between two solid cells or between two air cells', () => {
    const { out } = mesh(sampler(new Set(['25,40', '26,40'])), 32);
    expect(out.faces.side).toBe(6); // 2 above, 2 below, 1 left, 1 right
    expect(out.faces.back).toBe(2);
    // nothing on the shared edge x = 26 between the two dug cells
    expect(countVerts(out, 1, 0, 0, 0, 26)).toBe(0);
    expect(countVerts(out, -1, 0, 0, 0, 26)).toBe(0);
  });

  it('dug cells emit darker back-wall quads at z = -0.5', () => {
    const dug = new Set(['22,33', '23,33', '24,33']);
    const { out } = mesh(sampler(dug), 32);
    expect(out.faces.back).toBe(3);
    let backVerts = 0;
    for (let i = 0; i < out.vCount; i++) if (Math.abs(out.pos[i * 3 + 2] - BACK_Z) < 1e-6 && out.nor[i * 3 + 2] === 1) backVerts++;
    expect(backVerts).toBe(12);
  });

  it('chunk borders: each chunk only meshes its own rows but sees neighbours for culling', () => {
    const s = sampler(new Set(['25,32']));
    const below = mesh(s, 32).out; // owns the dug cell
    const above = mesh(s, 16).out; // owns the cell above it
    expect(below.faces.side).toBe(3);
    expect(below.faces.back).toBe(1);
    expect(above.faces.side).toBe(1); // bottom face of (25,31)
    expect(above.faces.back).toBe(0);
  });

  it('surface row: every column of row 0 gets a top face (sky above)', () => {
    const { out } = mesh(sampler(new Set()), 0);
    expect(out.faces.front).toBe(CELLS);
    expect(out.faces.side).toBe(FIELD_COLS);
  });

  it("Gerald's cavern rows have no near back wall (the cavern shell provides a far one)", () => {
    const cav = sampler(new Set(), (_x, y, out) => {
      if (y >= 1000 && y < 1014) out.solid = false;
    });
    const { out } = mesh(cav, 992);
    expect(out.faces.back).toBe(0);
    expect(out.faces.front).toBe(8 * FIELD_COLS);
    expect(out.faces.side).toBe(FIELD_COLS); // bottom faces of row 999
  });
});

describe('mesher contents, decals and phasing', () => {
  it('records contents only inside the diggable area', () => {
    const s = sampler(new Set(), (x, y, out) => {
      if (y === 40 && (x === 25 || x === 5)) out.ore = 3;
      if (y === 41 && x === 24) out.special = SPECIAL.Worm;
    });
    const { content } = mesh(s, 32);
    expect(content.count).toBe(2);
    const kinds = Array.from(content.kind.subarray(0, content.count)).sort();
    expect(kinds).toEqual([CONTENT.Gem, CONTENT.Worm].sort());
    const gem = Array.from(content.kind.subarray(0, content.count)).indexOf(CONTENT.Gem);
    expect(content.x[gem]).toBe(25);
    expect(content.a[gem]).toBe(3);
  });

  it('fault cells on one line draw glowing cracks that link to each other', () => {
    const s = sampler(new Set(), (x, y, out) => {
      if (y === 40 && (x === 24 || x === 25)) {
        out.special = SPECIAL.Fault;
        out.faultId = 7;
      }
    });
    const { out } = mesh(s, 32);
    // 2 cells x 1 link x (halo + core)
    expect(out.faces.decal).toBe(4);
    let glowing = 0;
    for (let i = 0; i < out.vCount; i++) if (out.glow[i] >= 1) glowing++;
    expect(glowing).toBe(8);
  });

  it('room chests stand in open space: neighbours keep their faces and a Chest record is emitted', () => {
    const s = sampler(new Set(), (x, y, out) => {
      if (y === 40 && x === 25) {
        out.special = SPECIAL.Chest;
        out.roomId = 0;
      }
    });
    const { out, content } = mesh(s, 32);
    expect(out.faces.side).toBe(4);
    expect(out.faces.back).toBe(1);
    expect(content.count).toBe(1);
    expect(content.kind[0]).toBe(CONTENT.Chest);
    expect(content.b[0]).toBe(1);
  });

  it('phase blocks carry phaseOffset on their faces and get a back wall to show through', () => {
    const s = sampler(new Set(), (x, y, out) => {
      if (y === 1040 && x === 25) out.special = SPECIAL.Phase;
    });
    const { out } = mesh(s, 1040);
    expect(out.faces.back).toBe(1);
    const want = phaseOffset(OPTS.seed, 25, 1040);
    let phased = 0;
    for (let i = 0; i < out.vCount; i++) if (out.phase[i] >= 0) {
      expect(out.phase[i]).toBeCloseTo(want, 6);
      phased++;
    }
    expect(phased).toBe(FRONT_VERTS);
  });

  it('is deterministic and decor only adds decal faces', () => {
    const s = sampler(new Set(['25,40']));
    const a = mesh(s, 32, { ...OPTS, decor: true }).out;
    const b = mesh(s, 32, { ...OPTS, decor: true }).out;
    expect(a.vCount).toBe(b.vCount);
    expect(Array.from(a.pos.subarray(0, a.vCount * 3))).toEqual(Array.from(b.pos.subarray(0, b.vCount * 3)));
    expect(a.faces.front).toBe(CELLS - 1);
    expect(a.faces.side).toBe(4);
    expect(a.faces.decal).toBeGreaterThan(0);
  });
});
