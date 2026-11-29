/**
 * Lane C: pacing sim (SPEC §4 "Pacing targets", §20.3) on the REAL field-1 world (createWorld over
 * generateCell(fieldSeed(1), …)). Both checked player profiles (greedy, and hold-Space with
 * sideways digs only to adjacent gems) hit every check with the committed BALANCE,
 * deterministically. The pure hold-Space profile mirrors the e2e hold-Space test.
 */
import { describe, expect, it } from 'vitest';
import { CHECKED_PROFILES, runSim } from '../tools/sim';

describe('pacing sim', () => {
  for (const profile of CHECKED_PROFILES) {
    it(`${profile}: every check passes (SPEC §4 targets, room loot, egg prices)`, () => {
      const res = runSim({ profile });
      const failed = res.rows.filter((r) => !r.pass).map((r) => `${r.label}: ${r.t}`);
      expect(failed, res.report).toEqual([]);
      expect(res.ok).toBe(true);
      // Gameplay guard rails used while tuning: frontier blocks stay snappy, pets help but never carry.
      expect(res.secPerBlock).toBeLessThan(3.2);
      expect(res.petBreakShare).toBeLessThan(0.4);
    });
  }

  it('checks both profiles on the loop targets, room loot and egg prices; hold-Space depth rows are deadlines', () => {
    const greedy = runSim({ profile: 'greedy', maxHours: 0.2, voidMinutes: 0 });
    const hold = runSim({ profile: 'holdSpace', maxHours: 0.2, voidMinutes: 0 });
    const keys = (r: typeof greedy) => r.rows.map((x) => x.key);
    expect(keys(hold)).toEqual(keys(greedy));
    for (const k of ['firstSell', 'firstUpgrade', 'firstEgg', 'maxGap', 'room.minersCamp.chest', 'room.dinoNest.egg', 'room.dinoNest.fossil', 'room.rowboat.chest', 'egg.stone', 'egg.crystal', 'egg.void'])
      expect(keys(hold), k).toContain(k);
    for (const k of ['d75', 'd175', 'd375', 'd1000']) {
      const g = greedy.rows.find((r) => r.key === k)!;
      const h = hold.rows.find((r) => r.key === k)!;
      expect(h.max).toBe(g.max);
      expect(g.min).toBeGreaterThan(0);
      expect(h.min).toBe(0);
    }
  });

  it('pure hold Space (the e2e hold-Space test): 3+ sells in the first 3 minutes and no long dry spell (QA R1-01)', () => {
    const res = runSim({ profile: 'column', maxHours: 0.5, voidMinutes: 0 });
    expect(res.sellTimes.filter((t) => t <= 180).length, res.report).toBeGreaterThanOrEqual(3);
    let prev = 0;
    for (const t of res.sellTimes) {
      expect(t - prev, `sell at ${t}`).toBeLessThanOrEqual(240);
      prev = t;
    }
    // The Buried Room loot is dug by just holding Space (QA R1-03).
    for (const k of ['room.minersCamp.chest', 'room.dinoNest.egg', 'room.dinoNest.fossil', 'room.rowboat.chest']) {
      const row = res.rows.find((r) => r.key === k)!;
      expect(row.pass, k).toBe(true);
    }
  });

  it('is deterministic', () => {
    const a = runSim({ maxHours: 0.5, voidMinutes: 0 });
    const b = runSim({ maxHours: 0.5, voidMinutes: 0 });
    expect(a.rows.map((r) => r.t)).toEqual(b.rows.map((r) => r.t));
    expect(a.trips).toBe(b.trips);
  });
});
