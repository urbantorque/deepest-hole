import { describe, expect, it } from 'vitest';
import { emptyCell } from '../src/core/contracts';
import { DIG_MAX_X, DIG_MIN_X, FIELD_COLS, SPAWN_X, fieldSeed, isDiggable, isEdgeX, isWallX, layerOfRow, layerStartRow } from '../src/core/field';
import { LAYER, RARITY, SPECIAL } from '../src/core/ids';
import { BALANCE } from '../src/config/balance';
import { CLUSTER_TILE, NO_SPECIAL_ROWS, SEAM, blockHp, generateCell, isSeamRow } from '../src/world/generation';
import { computePlacement } from '../src/world/placement';

const c = emptyCell();
const S1 = fieldSeed(1);

/** Non-edge columns. */
function cols(): number[] {
  const out: number[] = [];
  for (let x = 0; x < FIELD_COLS; x++) if (!isEdgeX(x)) out.push(x);
  return out;
}

describe('A world generation: FTUE guarantees (SPEC §13)', () => {
  for (const field of [1, 2, 3]) {
    it(`field ${field}: row 2 Common ore, row 4 worm, Rubber Duck at row 6 in SPAWN_X`, () => {
      const seed = fieldSeed(field);
      const f = BALANCE.ftue;
      generateCell(seed, SPAWN_X, f.commonOreRow, c);
      expect(c.solid).toBe(true);
      expect(c.ore).toBe(RARITY.Common);
      expect(c.special).toBe(SPECIAL.None);

      generateCell(seed, SPAWN_X, f.wormRow, c);
      expect(c.special).toBe(SPECIAL.Worm);
      expect(c.ore).toBe(-1);

      generateCell(seed, SPAWN_X, f.duckRow, c);
      expect(c.special).toBe(SPECIAL.Find);
      expect(c.findId).toBe(0);
      expect(f.duckRow + 1).toBeLessThanOrEqual(8); // within the first 8 m

      for (const r of f.spawnColumnOreRows) {
        if (r === f.wormRow || r === f.duckRow) continue;
        generateCell(seed, SPAWN_X, r, c);
        expect(c.ore, `ore at spawn row ${r}`).toBeGreaterThanOrEqual(0);
      }
    });
  }

  it('the spawn column yields 10+ ore (a full starting backpack) within the guaranteed rows', () => {
    let ore = 0;
    const last = Math.max(...BALANCE.ftue.spawnColumnOreRows);
    for (let y = 0; y <= last; y++) if (generateCell(S1, SPAWN_X, y, c).ore >= 0) ore++;
    expect(ore).toBeGreaterThanOrEqual(10);
  });

  it('nothing special in the first rows of the diggable area; spawn column has only the guaranteed specials', () => {
    for (let y = 0; y < NO_SPECIAL_ROWS; y++)
      for (let x = DIG_MIN_X; x <= DIG_MAX_X; x++) expect(generateCell(S1, x, y, c).special).toBe(SPECIAL.None);
    for (let y = 0; y <= 22; y++) {
      generateCell(S1, SPAWN_X, y, c);
      if (y === BALANCE.ftue.wormRow) expect(c.special).toBe(SPECIAL.Worm);
      else if (y === BALANCE.ftue.duckRow) expect(c.special).toBe(SPECIAL.Find);
      else expect(c.special).toBe(SPECIAL.None);
    }
  });

  it('first 10 rows of the diggable area are ore-dense (onboarding)', () => {
    let ore = 0;
    let n = 0;
    for (let f = 1; f <= 8; f++)
      for (let y = 0; y < BALANCE.ftue.denseRows; y++)
        for (let x = DIG_MIN_X; x <= DIG_MAX_X; x++) {
          if (x === SPAWN_X) continue;
          generateCell(fieldSeed(f), x, y, c);
          if (c.special !== SPECIAL.None) continue;
          n++;
          if (c.ore >= 0) ore++;
        }
    // At least the configured dense chance (lane cells; walls are richer still).
    expect(ore / n).toBeGreaterThan(BALANCE.ftue.denseOreChance * 0.8);
  });
});

describe('A world generation: layers, HP, edges, cavern', () => {
  it('HP follows the layer table, walls x2, Void +10% per 50 m', () => {
    generateCell(S1, 24, 80, c);
    expect(c.layer).toBe(LAYER.Stone);
    expect(c.wall).toBe(false);
    if (c.special === SPECIAL.None || c.special === SPECIAL.Fault) expect(c.hp).toBe(8);
    expect(blockHp(LAYER.Stone, true, 80)).toBe(16);
    expect(blockHp(LAYER.Topsoil, false, 3)).toBe(1);
    expect(blockHp(LAYER.Void, false, 1020)).toBe(300);
    expect(blockHp(LAYER.Void, false, 1050)).toBe(330);
    expect(blockHp(LAYER.Void, false, 1100)).toBe(360);
    expect(blockHp(LAYER.Void, true, 1100)).toBe(720);
  });

  it('edge columns are solid scenery, never diggable, no ore', () => {
    for (const x of [0, 1, FIELD_COLS - 2, FIELD_COLS - 1])
      for (let y = 0; y < 400; y += 7) {
        generateCell(S1, x, y, c);
        expect(c.diggable).toBe(false);
        expect(c.solid).toBe(true);
        expect(c.ore).toBe(-1);
        expect(c.special).toBe(SPECIAL.Bedrock);
      }
  });

  it("Gerald's cavern rows are air across all 58 columns", () => {
    const { cavernTopRow, cavernRows } = BALANCE.gerald;
    for (let y = cavernTopRow; y < cavernTopRow + cavernRows; y++)
      for (let x = 0; x < FIELD_COLS; x++) {
        generateCell(S1, x, y, c);
        expect(c.solid, `cavern ${x},${y}`).toBe(false);
        expect(c.special).toBe(SPECIAL.None);
        expect(c.hp).toBe(0);
      }
    expect(generateCell(S1, SPAWN_X, cavernTopRow - 1, c).solid).toBe(true);
    expect(generateCell(S1, SPAWN_X, cavernTopRow + cavernRows, c).solid).toBe(true);
  });

  it('sky is air; tint is 0..1 and deterministic', () => {
    expect(generateCell(S1, SPAWN_X, -1, c).solid).toBe(false);
    const t = generateCell(S1, 30, 50, c).tint;
    expect(t).toBeGreaterThanOrEqual(0);
    expect(t).toBeLessThan(1);
    expect(generateCell(S1, 30, 50, c).tint).toBe(t);
  });

  it('is deterministic per seed and differs across seeds', () => {
    const a = emptyCell();
    const b = emptyCell();
    let diff = 0;
    for (let y = 0; y < 300; y++)
      for (let x = 2; x < 56; x++) {
        generateCell(S1, x, y, a);
        generateCell(S1, x, y, b);
        expect(b).toEqual(a);
        generateCell(fieldSeed(2), x, y, b);
        if (b.ore !== a.ore || b.special !== a.special) diff++;
      }
    expect(diff).toBeGreaterThan(500);
  });
});

describe('A world generation: densities roughly match balance', () => {
  it('ore ~8% of plain blocks in lane columns; walls richer', () => {
    let n = 0, ore = 0, wn = 0, wore = 0;
    for (let f = 1; f <= 6; f++) {
      const seed = fieldSeed(f);
      for (let y = layerStartRow(LAYER.Stone); y < layerStartRow(LAYER.Crystal); y++)
        for (const x of cols()) {
          generateCell(seed, x, y, c);
          if (c.special !== SPECIAL.None && c.special !== SPECIAL.Fault) continue;
          if (isSeamRow(seed, y)) continue; // P2 seams are guaranteed ore, tested separately
          if (isWallX(x)) {
            wn++;
            if (c.ore >= 0) wore++;
          } else {
            n++;
            if (c.ore >= 0) ore++;
          }
        }
    }
    expect(ore / n).toBeGreaterThan(BALANCE.world.oreChance * 0.85);
    expect(ore / n).toBeLessThan(BALANCE.world.oreChance * 1.15);
    expect(wore / wn).toBeGreaterThan(BALANCE.world.oreChance * BALANCE.world.wallOreMult * 0.85);
    expect(wore / wn).toBeLessThan(BALANCE.world.oreChance * BALANCE.world.wallOreMult * 1.15);
  });

  function rate(layer: number, special: number, fields = 10): number {
    let n = 0, hit = 0;
    const y0 = Math.max(NO_SPECIAL_ROWS, layerStartRow(layer));
    const y1 = layer + 1 < BALANCE.layers.length ? layerStartRow(layer + 1) : y0 + 200;
    for (let f = 1; f <= fields; f++) {
      const seed = fieldSeed(f);
      for (let y = y0; y < y1; y++) {
        if (y >= BALANCE.gerald.cavernTopRow && y < BALANCE.gerald.cavernTopRow + BALANCE.gerald.cavernRows) continue;
        for (const x of cols()) {
          if (x === SPAWN_X && y <= 22) continue;
          generateCell(seed, x, y, c);
          if (c.roomId >= 0 || c.findId >= 0 || c.fossilSet >= 0) continue;
          n++;
          if (c.special === special) hit++;
        }
      }
    }
    return hit / n;
  }

  it('worm ~3% in Topsoil, pot ~2% in Clay, gas ~2% in Basalt, phase ~6% in the Void', () => {
    const m = BALANCE.mechanics;
    const worm = rate(LAYER.Topsoil, SPECIAL.Worm);
    expect(worm).toBeGreaterThan(m.worm.chance * 0.75);
    expect(worm).toBeLessThan(m.worm.chance * 1.25);
    const pot = rate(LAYER.Clay, SPECIAL.Pot);
    expect(pot).toBeGreaterThan(m.pot.chance * 0.75);
    expect(pot).toBeLessThan(m.pot.chance * 1.25);
    const gas = rate(LAYER.Basalt, SPECIAL.Gas, 3);
    expect(gas).toBeGreaterThan(m.gas.chance * 0.8);
    expect(gas).toBeLessThan(m.gas.chance * 1.2);
    const phase = rate(LAYER.Void, SPECIAL.Phase, 4);
    expect(phase).toBeGreaterThan(m.void.phaseChance * 0.8);
    expect(phase).toBeLessThan(m.void.phaseChance * 1.2);
  });

  it('crystal clusters cover ~6% of the Crystal layer', () => {
    const r = rate(LAYER.Crystal, SPECIAL.Crystal, 2);
    const want = BALANCE.mechanics.crystal.chance;
    expect(r).toBeGreaterThan(want * 0.7);
    expect(r).toBeLessThan(want * 1.3);
  });

  it('mechanic specials appear only in their own layer', () => {
    const home: Record<number, number> = {
      [SPECIAL.Worm]: LAYER.Topsoil,
      [SPECIAL.Pot]: LAYER.Clay,
      [SPECIAL.Fault]: LAYER.Stone,
      [SPECIAL.Gas]: LAYER.Basalt,
      [SPECIAL.Crystal]: LAYER.Crystal,
      [SPECIAL.Frost]: LAYER.Magma,
      [SPECIAL.Phase]: LAYER.Void,
    };
    for (let y = 0; y < 1200; y++)
      for (const x of cols()) {
        generateCell(S1, x, y, c);
        const want = home[c.special];
        if (want !== undefined) expect(c.layer, `special ${c.special} at ${x},${y}`).toBe(want);
      }
  });

  it('crystals always carry ore; every cell of a cluster (tile) shares one colour of 4', () => {
    const tileColor = new Map<number, number>();
    for (let y = layerStartRow(LAYER.Crystal); y < layerStartRow(LAYER.Magma); y++)
      for (const x of cols()) {
        generateCell(S1, x, y, c);
        if (c.special !== SPECIAL.Crystal) {
          expect(c.crystalColor).toBe(-1);
          continue;
        }
        expect(c.ore).toBeGreaterThanOrEqual(0);
        expect(c.crystalColor).toBeGreaterThanOrEqual(0);
        expect(c.crystalColor).toBeLessThan(BALANCE.mechanics.crystal.colours);
        const k = Math.floor(y / CLUSTER_TILE) * 1000 + Math.floor(x / CLUSTER_TILE);
        const prev = tileColor.get(k);
        if (prev === undefined) tileColor.set(k, c.crystalColor);
        else expect(c.crystalColor).toBe(prev);
      }
    expect(new Set(tileColor.values()).size).toBe(BALANCE.mechanics.crystal.colours);
  });

  it('Secret ore only below 375 m; rarer tiers appear deeper', () => {
    let deepRare = 0;
    for (let f = 1; f <= 3; f++)
      for (let y = 0; y < 1200; y++)
        for (const x of cols()) {
          generateCell(fieldSeed(f), x, y, c);
          if (c.ore === RARITY.Secret) expect(y).toBeGreaterThanOrEqual(BALANCE.rarity.secretMinDepth);
          if (c.ore >= RARITY.Legendary) {
            expect(layerOfRow(y)).toBeGreaterThanOrEqual(LAYER.Stone);
            deepRare++;
          }
        }
    expect(deepRare).toBeGreaterThan(0);
  });

  it('P2 wall seams: one row per band through every wall, always ore, never in Topsoil or the cavern', () => {
    const seed = S1;
    let rows = 0;
    for (let y = 0; y < 1300; y++) {
      if (!isSeamRow(seed, y)) continue;
      rows++;
      expect(y).toBeGreaterThanOrEqual(SEAM.startRow);
      expect(layerOfRow(y)).toBeGreaterThan(LAYER.Topsoil);
      let wallOre = 0;
      let walls = 0;
      for (const x of cols()) {
        if (!isWallX(x)) continue;
        generateCell(seed, x, y, c);
        if (!c.solid || c.roomId >= 0 || (c.special !== SPECIAL.None && c.special !== SPECIAL.Fault)) continue;
        walls++;
        if (c.ore >= RARITY.Uncommon) wallOre++;
      }
      if (walls > 0) expect(wallOre).toBe(walls);
    }
    // one per band
    const bands = Math.floor((1300 - SEAM.startRow) / SEAM.everyM);
    expect(rows).toBeGreaterThanOrEqual(bands);
    expect(rows).toBeLessThanOrEqual(bands + 1);
  });

  it('diggable flag matches field geometry', () => {
    for (let x = 0; x < FIELD_COLS; x++) expect(generateCell(S1, x, 30, c).diggable).toBe(isDiggable(x, 30));
  });
});

describe('A world generation: performance', () => {
  it('generates 58 x 1000 cells fast (chunk mesher budget)', () => {
    computePlacement(S1); // warm placement + fault caches
    for (let y = 0; y < 200; y++) for (let x = 0; x < FIELD_COLS; x++) generateCell(S1, x, y, c);
    const t0 = performance.now();
    let solid = 0;
    for (let y = 0; y < 1000; y++) for (let x = 0; x < FIELD_COLS; x++) if (generateCell(S1, x, y, c).solid) solid++;
    const ms = performance.now() - t0;
    expect(solid).toBeGreaterThan(50000);
    // ~58k cells. Budget: < 0.01 ms per cell on a slow machine (a 16x58 chunk = 928 cells < 10 ms).
    expect(ms).toBeLessThan(600);
  });
});
