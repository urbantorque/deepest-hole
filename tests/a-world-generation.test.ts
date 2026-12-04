import { describe, expect, it } from 'vitest';
import { emptyCell } from '../src/core/contracts';
import { DIG_MAX_X, DIG_MIN_X, FIELD_COLS, PLAYER_X0, PLAYER_X1, SPAWN_X, fieldSeed, isDiggable, isEdgeX, isWallX, layerOfRow, layerStartRow } from '../src/core/field';
import { LAYER, RARITY, SPECIAL, type LayerId } from '../src/core/ids';
import { BALANCE } from '../src/config/balance';
import { CLUSTER_TILE, NO_SPECIAL_ROWS, SEAM, blockHp, generateCell, isSeamRow, isSpawnVeinRow, isVeinCell, veinEveryAt } from '../src/world/generation';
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

  it('the FTUE column ramps up: fewer guaranteed ores early, 10 by the last Topsoil row', () => {
    const rows = BALANCE.ftue.spawnColumnOreRows;
    expect(rows.length).toBeGreaterThanOrEqual(10);
    expect(Math.max(...rows)).toBeLessThan(layerStartRow(LAYER.Clay));
    // The early half of Topsoil holds fewer guaranteed ores than the late half (a player who also
    // grabs neighbouring gems still sells after ~45 s, SPEC §4).
    const mid = layerStartRow(LAYER.Clay) / 2;
    expect(rows.filter((r) => r < mid).length).toBeLessThan(rows.filter((r) => r >= mid).length);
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

describe('A world generation: spawn-column vein (QA R1-01)', () => {
  const placedOrRoom = (seed: number, x: number, y: number): boolean => {
    generateCell(seed, x, y, c);
    return c.roomId >= 0 || c.findId >= 0 || c.fossilSet >= 0 || c.special === SPECIAL.FossilEgg || c.special === SPECIAL.Frost || !c.solid;
  };

  for (const field of [1, 2, 3]) {
    it(`field ${field}: every vein window below the FTUE rows holds a guaranteed ore`, () => {
      const seed = fieldSeed(field);
      const every = BALANCE.world.spawnVein.everyByLayer;
      const ftueLast = Math.max(...BALANCE.ftue.spawnColumnOreRows, BALANCE.ftue.duckRow, BALANCE.ftue.wormRow);
      let windows = 0;
      for (let layer = LAYER.Clay; layer <= LAYER.Void; layer++) {
        const w = every[layer];
        expect(w, `layer ${layer} has a vein`).toBeGreaterThan(0);
        const y0 = layerStartRow(layer);
        const y1 = layer + 1 < BALANCE.layers.length ? layerStartRow(layer + 1) : y0 + 300;
        for (let a = y0; a + w <= y1; a += w) {
          if (a <= ftueLast) continue;
          let blocked = false;
          let ore = 0;
          let vein = 0;
          for (let y = a; y < a + w; y++) {
            if (placedOrRoom(seed, SPAWN_X, y)) blocked = true;
            if (generateCell(seed, SPAWN_X, y, c).ore >= 0) ore++;
            if (isSpawnVeinRow(seed, y)) vein++;
          }
          expect(vein, `one vein row per window at ${a}`).toBe(1);
          if (blocked) continue; // a room / find / egg / cavern took that cell: they pay more anyway
          windows++;
          expect(ore, `ore in window ${a}..${a + w - 1}`).toBeGreaterThanOrEqual(1);
        }
      }
      expect(windows).toBeGreaterThan(200);
    });
  }

  it('the real field-1 shaft refills a 10-slot backpack within a short stretch from anywhere in Clay and Stone', () => {
    // QA R1-01: x = 25 had 0 ore in rows 40-74, so a hold-Space player's second trip came back empty.
    let worst = 0;
    for (let start = layerStartRow(LAYER.Clay); start < layerStartRow(LAYER.Basalt); start += 3) {
      let ore = 0;
      let y = start;
      while (ore < 10 && y < start + 200) {
        if (generateCell(S1, SPAWN_X, y, c).ore >= 0) ore++;
        y++;
      }
      worst = Math.max(worst, y - start);
    }
    // Rooms (5 rows) and placed finds sit in the way sometimes; 10 ore never takes more than ~35 rows.
    expect(worst).toBeLessThanOrEqual(36);
    let clay = 0;
    for (let y = 45; y < 75; y++) if (generateCell(S1, SPAWN_X, y, c).ore >= 0) clay++;
    expect(clay / 30).toBeGreaterThan(0.35);
  });

  it('the vein wins over random no-ore mechanic blocks but keeps fault lines and crystals', () => {
    let faultVein = 0;
    for (let y = layerStartRow(LAYER.Clay); y < 1300; y++) {
      if (!isSpawnVeinRow(S1, y)) continue;
      generateCell(S1, SPAWN_X, y, c);
      if (c.roomId >= 0 || c.findId >= 0 || c.fossilSet >= 0 || !c.solid) continue;
      if (c.special === SPECIAL.FossilEgg || c.special === SPECIAL.Frost) continue;
      expect(c.ore, `vein ore at ${y}`).toBeGreaterThanOrEqual(0);
      expect([SPECIAL.None, SPECIAL.Fault, SPECIAL.Crystal]).toContain(c.special);
      if (c.special === SPECIAL.Fault) faultVein++;
    }
    // Stone's fault lines cross the shaft now and then; a vein cell on one stays a fault (with ore).
    expect(faultVein).toBeGreaterThan(0);
    // The side band has its own rows: on the spawn column's vein rows, the neighbouring columns
    // hold ore only at their own (sparser) rate, not on every one of those rows.
    let n = 0;
    let ore = 0;
    for (let f = 1; f <= 4; f++)
      for (let y = layerStartRow(LAYER.Stone); y < layerStartRow(LAYER.Crystal); y++) {
        if (!isSpawnVeinRow(fieldSeed(f), y)) continue;
        for (const x of [SPAWN_X - 1, SPAWN_X + 1]) {
          generateCell(fieldSeed(f), x, y, c);
          if (c.special !== SPECIAL.None && c.special !== SPECIAL.Fault) continue;
          n++;
          if (c.ore >= 0) ore++;
        }
      }
    const side = 1 / BALANCE.world.spawnVein.sideEveryByLayer[LAYER.Stone];
    expect(ore / n).toBeLessThan(BALANCE.world.oreChance + side * 1.5);
    expect(ore / n).toBeLessThan(0.75);
  });

  it('outside the player lane the field keeps ~8% ore (SPEC §4); the rival lanes never get the vein', () => {
    let n = 0;
    let ore = 0;
    for (let y = layerStartRow(LAYER.Clay); y < layerStartRow(LAYER.Crystal); y++)
      for (const x of cols()) {
        if (isWallX(x) || (x >= PLAYER_X0 && x <= PLAYER_X1)) continue;
        expect(isVeinCell(S1, x, y)).toBe(false);
        generateCell(S1, x, y, c);
        if (c.special !== SPECIAL.None && c.special !== SPECIAL.Fault) continue;
        n++;
        if (c.ore >= 0) ore++;
      }
    expect(ore / n).toBeGreaterThan(BALANCE.world.oreChance * 0.85);
    expect(ore / n).toBeLessThan(BALANCE.world.oreChance * 1.15);
  });
});

describe('A world generation: spawn vein side band (QA R2-01)', () => {
  const band: number[] = [];
  for (let x = PLAYER_X0; x <= PLAYER_X1; x++) if (x !== SPAWN_X && Math.abs(x - SPAWN_X) <= BALANCE.world.spawnVein.bandCols) band.push(x);
  const blockedAt = (seed: number, x: number, y: number): boolean => {
    generateCell(seed, x, y, c);
    return c.roomId >= 0 || c.findId >= 0 || c.fossilSet >= 0 || c.special === SPECIAL.FossilEgg || c.special === SPECIAL.Frost || !c.solid;
  };

  it('covers the other player-lane columns within bandCols of the spawn column, never a wall or a rival lane', () => {
    expect(BALANCE.world.spawnVein.bandCols).toBeGreaterThanOrEqual(2);
    expect(band).toEqual([SPAWN_X - 2, SPAWN_X - 1, SPAWN_X + 1, SPAWN_X + 2]);
    for (let layer = LAYER.Topsoil; layer <= LAYER.Void; layer++) {
      for (const x of [DIG_MIN_X, DIG_MIN_X + 1, DIG_MAX_X - 1, DIG_MAX_X, DIG_MIN_X - 1, DIG_MAX_X + 1, 5, 50]) expect(veinEveryAt(x, layer as LayerId), `x ${x}`).toBe(0);
      for (const x of band) expect(veinEveryAt(x, layer as LayerId)).toBe(BALANCE.world.spawnVein.sideEveryByLayer[layer] | 0);
    }
    // Below Topsoil every band column has a vein (Topsoil is the FTUE stretch: the first sell
    // comes from the spawn column there, and side ore would make it too quick). It starts a few
    // rows into Clay, above the Miner's Camp, so a player who steps over after the first sell
    // fills up again soon.
    for (let layer = LAYER.Clay; layer <= LAYER.Void; layer++) expect(BALANCE.world.spawnVein.sideEveryByLayer[layer]).toBeGreaterThan(0);
    const from = BALANCE.world.spawnVein.sideFromRow;
    expect(from).toBeGreaterThanOrEqual(layerStartRow(LAYER.Clay));
    expect(from).toBeLessThan(computePlacement(S1).rooms[0].y0);
    for (const x of band) for (let y = 0; y < from; y++) expect(isVeinCell(S1, x, y), `${x},${y}`).toBe(false);
  });

  for (const field of [1, 2]) {
    it(`field ${field}: every side-band window from sideFromRow down holds a guaranteed ore, in every band column`, () => {
      const seed = fieldSeed(field);
      const from = BALANCE.world.spawnVein.sideFromRow;
      let windows = 0;
      for (const x of band)
        for (let layer = LAYER.Clay; layer <= LAYER.Void; layer++) {
          const w = BALANCE.world.spawnVein.sideEveryByLayer[layer];
          const y0 = layerStartRow(layer);
          const y1 = layer + 1 < BALANCE.layers.length ? layerStartRow(layer + 1) : y0 + 300;
          for (let a = y0; a + w <= y1; a += w) {
            if (a < from) continue;
            let blocked = false;
            let ore = 0;
            let vein = 0;
            for (let y = a; y < a + w; y++) {
              if (blockedAt(seed, x, y)) blocked = true;
              if (generateCell(seed, x, y, c).ore >= 0) ore++;
              if (isVeinCell(seed, x, y)) vein++;
            }
            expect(vein, `one vein row per window at ${x},${a}`).toBe(1);
            if (blocked) continue; // a room / find / egg / cavern took that cell
            windows++;
            expect(ore, `ore in window ${x},${a}..${a + w - 1}`).toBeGreaterThanOrEqual(1);
          }
        }
      expect(windows).toBeGreaterThan(800);
    });
  }

  it('each band column has its own rows: a sideways tunnel through the band is never a solid line of ore', () => {
    let rows = 0;
    let allFive = 0;
    let same = 0;
    let either = 0;
    for (let y = layerStartRow(LAYER.Clay); y < BALANCE.gerald.cavernTopRow; y++) {
      rows++;
      let k = isVeinCell(S1, SPAWN_X, y) ? 1 : 0;
      for (const x of band) if (isVeinCell(S1, x, y)) k++;
      if (k === band.length + 1) allFive++;
      const a = isVeinCell(S1, SPAWN_X - 1, y);
      const b = isVeinCell(S1, SPAWN_X + 1, y);
      if (a || b) either++;
      if (a && b) same++;
    }
    expect(allFive / rows).toBeLessThan(0.03);
    // Columns 24 and 26 share far fewer vein rows than if they were copies of each other.
    expect(same / either).toBeLessThan(0.4);
  });

  it('a player who steps one or two columns over still refills a 10-slot backpack in a short stretch (QA R2-01)', () => {
    // QA R2-01: off x = 25 the ore came once per ~10 rows, so the first sell slipped to ~4:00.
    for (const x of band) {
      let worst = 0;
      for (let start = layerStartRow(LAYER.Stone); start < layerStartRow(LAYER.Magma); start += 5) {
        let ore = 0;
        let y = start;
        while (ore < 10 && y < start + 300) {
          if (generateCell(S1, x, y, c).ore >= 0) ore++;
          y++;
        }
        worst = Math.max(worst, y - start);
      }
      expect(worst, `column ${x}`).toBeLessThanOrEqual(60);
    }
    // Clay (from sideFromRow) is sparser than the spawn column but still well above 8%.
    for (const x of band) {
      let ore = 0;
      let n = 0;
      for (let y = BALANCE.world.spawnVein.sideFromRow; y < layerStartRow(LAYER.Stone); y++) {
        if (blockedAt(S1, x, y)) continue;
        n++;
        if (generateCell(S1, x, y, c).ore >= 0) ore++;
      }
      expect(ore / n, `column ${x}`).toBeGreaterThan(BALANCE.world.oreChance * 1.5);
    }
  });

  it('never puts ore in a Buried Room: room cells come before the vein', () => {
    const p = computePlacement(S1);
    for (const r of p.rooms)
      for (let y = r.y0; y < r.y0 + r.h; y++)
        for (let x = r.x0; x < r.x0 + r.w; x++) {
          generateCell(S1, x, y, c);
          expect(c.roomId, `${x},${y}`).toBe(r.roomId);
          expect(c.ore, `${x},${y}`).toBe(-1);
        }
  });

  it('is deterministic per seed and differs across fields', () => {
    let diff = 0;
    for (const x of band)
      for (let y = 25; y < 700; y++) {
        expect(isVeinCell(S1, x, y)).toBe(isVeinCell(S1, x, y));
        if (isVeinCell(S1, x, y) !== isVeinCell(fieldSeed(2), x, y)) diff++;
      }
    expect(diff).toBeGreaterThan(100);
  });
});

describe('A world generation: layers, HP, edges, cavern', () => {
  it('HP follows the layer table, walls x2, Void +10% per 50 m', () => {
    // The table's values are balance (Roadmap Phase 7 retuned them); the rules are what is checked.
    const stone = BALANCE.layers[LAYER.Stone].hp;
    const vhp = BALANCE.layers[LAYER.Void].hp;
    generateCell(S1, 24, 80, c);
    expect(c.layer).toBe(LAYER.Stone);
    expect(c.wall).toBe(false);
    if (c.special === SPECIAL.None || c.special === SPECIAL.Fault) expect(c.hp).toBe(stone);
    expect(blockHp(LAYER.Stone, true, 80)).toBe(2 * stone);
    expect(blockHp(LAYER.Topsoil, false, 3)).toBe(1);
    expect(blockHp(LAYER.Void, false, 1020)).toBe(vhp);
    expect(blockHp(LAYER.Void, false, 1050)).toBeCloseTo(vhp * 1.1, 2);
    expect(blockHp(LAYER.Void, false, 1100)).toBeCloseTo(vhp * 1.2, 2);
    expect(blockHp(LAYER.Void, true, 1100)).toBeCloseTo(vhp * 2.4, 2);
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
          if (veinEveryAt(x, layerOfRow(y)) > 0) continue; // the spawn vein and its band are richer on purpose, tested separately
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

  /**
   * Share of plain cells holding `special`. lane: 'off' skips the player's lane, where Roadmap
   * Phase 7 gathers the layer mechanics (BALANCE.path), so the base chance holds; 'on' is the lane only.
   */
  function rate(layer: number, special: number, fields = 10, lane: 'off' | 'on' | 'all' = 'all'): number {
    let n = 0, hit = 0;
    const y0 = Math.max(NO_SPECIAL_ROWS, layerStartRow(layer));
    const y1 = layer + 1 < BALANCE.layers.length ? layerStartRow(layer + 1) : y0 + 200;
    for (let f = 1; f <= fields; f++) {
      const seed = fieldSeed(f);
      for (let y = y0; y < y1; y++) {
        if (y >= BALANCE.gerald.cavernTopRow && y < BALANCE.gerald.cavernTopRow + BALANCE.gerald.cavernRows) continue;
        for (const x of cols()) {
          if (x === SPAWN_X && y <= 22) continue;
          const inLane = x >= PLAYER_X0 && x <= PLAYER_X1;
          if ((lane === 'off' && inLane) || (lane === 'on' && !inLane)) continue;
          generateCell(seed, x, y, c);
          if (c.roomId >= 0 || c.findId >= 0 || c.fossilSet >= 0) continue;
          n++;
          if (c.special === special) hit++;
        }
      }
    }
    return hit / n;
  }

  it('worm ~3% in Topsoil, pot ~2% in Clay, gas ~2% in Basalt, phase ~6% in the Void (off the player lane)', () => {
    const m = BALANCE.mechanics;
    const worm = rate(LAYER.Topsoil, SPECIAL.Worm, 10, 'off');
    expect(worm).toBeGreaterThan(m.worm.chance * 0.75);
    expect(worm).toBeLessThan(m.worm.chance * 1.25);
    const pot = rate(LAYER.Clay, SPECIAL.Pot, 10, 'off');
    expect(pot).toBeGreaterThan(m.pot.chance * 0.75);
    expect(pot).toBeLessThan(m.pot.chance * 1.25);
    const gas = rate(LAYER.Basalt, SPECIAL.Gas, 3, 'off');
    expect(gas).toBeGreaterThan(m.gas.chance * 0.8);
    expect(gas).toBeLessThan(m.gas.chance * 1.2);
    const phase = rate(LAYER.Void, SPECIAL.Phase, 4);
    expect(phase).toBeGreaterThan(m.void.phaseChance * 0.8);
    expect(phase).toBeLessThan(m.void.phaseChance * 1.2);
  });

  it('Roadmap Phase 7: the player lane holds more worms, pots and gas than the rest (BALANCE.path)', () => {
    expect(rate(LAYER.Topsoil, SPECIAL.Worm, 10, 'on')).toBeGreaterThan(rate(LAYER.Topsoil, SPECIAL.Worm, 10, 'off') * 1.5);
    expect(rate(LAYER.Clay, SPECIAL.Pot, 10, 'on')).toBeGreaterThan(rate(LAYER.Clay, SPECIAL.Pot, 10, 'off') * 1.5);
    expect(rate(LAYER.Basalt, SPECIAL.Gas, 3, 'on')).toBeGreaterThan(rate(LAYER.Basalt, SPECIAL.Gas, 3, 'off') * 1.5);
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
        // Roadmap Phase 3: a Crystal Temple chime carries its note (0..3) in crystalColor.
        if (c.special === SPECIAL.Chime) continue;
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
