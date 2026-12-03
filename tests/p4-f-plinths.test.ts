/**
 * Lane F (Roadmap Phase 4): the finds in the rock reuse the Museum's find models
 * (src/museum/models.ts buildFindModel). The lawn plinths must stay exactly as they were: this
 * golden checksum covers every find's plinth and mini model (positions, normals, colours).
 */
import { describe, expect, it } from 'vitest';
import { GeoBuilder } from '../src/characters/geo';
import { FINDS } from '../src/content/finds';
import { FIND_MODEL_KEYS, buildFindModel, buildPlinth } from '../src/museum/models';

/** FNV-style hash of a float array quantised to 1e-4 (robust to last-ulp trig differences). */
function hashFloats(h: number, a: ArrayLike<number>): number {
  for (let i = 0; i < a.length; i++) h = Math.imul(h ^ Math.round(a[i] * 1e4), 16777619) >>> 0;
  return h;
}

function plinthChecksum(): { hash: number; vertices: number } {
  let h = 2166136261;
  let vertices = 0;
  for (let id = 0; id < FINDS.length; id++) {
    const def = FINDS[id];
    const b = new GeoBuilder();
    const top = buildPlinth(b, id * 0.7, -2.2, def.tier);
    buildFindModel(b, def.icon, def.tier, id * 0.7, top, -2.2, 1);
    const g = b.build();
    h = hashFloats(h, g.getAttribute('position').array as Float32Array);
    h = hashFloats(h, g.getAttribute('normal').array as Float32Array);
    h = hashFloats(h, g.getAttribute('color').array as Float32Array);
    vertices += g.getAttribute('position').count;
    g.dispose();
  }
  return { hash: h, vertices };
}

describe('Museum plinths are unchanged by the rock find models', () => {
  it('every find plinth and mini model builds exactly as before (golden checksum)', () => {
    const c = plinthChecksum();
    expect(c).toEqual({ hash: GOLDEN_HASH, vertices: GOLDEN_VERTICES });
  });

  it('every find icon has its own dedicated model (none falls back to the parcel)', () => {
    for (const def of FINDS) expect(FIND_MODEL_KEYS).toContain(def.icon);
    expect(new Set(FINDS.map((f) => f.icon)).size).toBe(FINDS.length);
  });
});

// Computed from the Phase 3 models before lane F's change (src/museum/models.ts is untouched).
const GOLDEN_HASH = 3413646539;
const GOLDEN_VERTICES = 17694;
