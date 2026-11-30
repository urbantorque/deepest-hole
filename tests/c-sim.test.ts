/**
 * Lane C: pacing sim (SPEC §4 "Pacing targets", §20.3) on the REAL field-1 world (createWorld over
 * generateCell(fieldSeed(1), …)). Every checked player profile (greedy; hold-Space with sideways
 * digs only to adjacent gems; the sidestep players who move 1 or 2 columns right, or 1 left,
 * after the first sell, QA R2-01; and the early-step players who move 1 column either way at 2 m,
 * before the first sell, QA R3-01) hits every check with the committed BALANCE, deterministically. The pure
 * hold-Space profile mirrors the e2e hold-Space test, now with the full shop (QA R2-17).
 */
import { describe, expect, it } from 'vitest';
import { SPAWN_X } from '../src/core/field';
import { ALL_PROFILES, CHECKED_PROFILES, EARLY_STEP_COLS, EARLY_STEP_ROW, SIDESTEP_COLS, runSim } from '../tools/sim';

/**
 * The pure hold-Space column players (information-only profiles that mirror the e2e bot): longest
 * allowed time between sells or purchases. Roadmap Phase 2: one trip into tool-gated Basalt with a
 * Pickaxe (the diver gets there at ~7 min) runs a few seconds past 4 min; the gate hint names the
 * drill. The checked profiles keep the 240 s limit (DECISIONS "Roadmap Phase 2").
 */
const COLUMN_DRY_SPELL_S = 250;

describe('pacing sim', () => {
  for (const profile of CHECKED_PROFILES) {
    it(`${profile}: every check passes (SPEC §4 targets, room loot, egg prices)`, () => {
      const res = runSim({ profile });
      const failed = res.rows.filter((r) => !r.pass).map((r) => `${r.label}: ${r.t}`);
      expect(failed, res.report).toEqual([]);
      expect(res.ok).toBe(true);
      // Gameplay guard rails used while tuning: frontier blocks stay snappy, pets help but never carry.
      // Roadmap Phase 2: 3.2 -> 3.4 s; the tool gate makes under-tooled blocks 1.46x slower on purpose.
      expect(res.secPerBlock).toBeLessThan(3.4);
      expect(res.petBreakShare).toBeLessThan(0.4);
    });
  }

  it('checks the sidestep (QA R2-01) and early-step (QA R3-01) players on the same rows as hold-Space', () => {
    expect(CHECKED_PROFILES).toEqual(expect.arrayContaining(['greedy', 'holdSpace', 'sidestep1', 'sidestep2', 'sidestepLeft1', 'earlyStep1', 'earlyStepLeft1']));
    const greedy = runSim({ profile: 'greedy', maxHours: 0.2, voidMinutes: 0 });
    const keys = (r: typeof greedy) => r.rows.map((x) => x.key);
    for (const profile of ['holdSpace', 'sidestep1', 'sidestep2', 'sidestepLeft1', 'earlyStep1', 'earlyStepLeft1'] as const) {
      const res = runSim({ profile, maxHours: 0.2, voidMinutes: 0 });
      expect(keys(res), profile).toEqual(keys(greedy));
      for (const k of ['firstSell', 'firstUpgrade', 'firstEgg', 'maxGap', 'room.minersCamp.chest', 'room.dinoNest.egg', 'room.dinoNest.fossil', 'room.rowboat.chest', 'egg.stone', 'egg.crystal', 'egg.void'])
        expect(keys(res), `${profile} ${k}`).toContain(k);
      const row = (k: string) => res.rows.find((r) => r.key === k)!;
      // The loop targets are the greedy windows in full.
      for (const k of ['firstSell', 'firstUpgrade', 'maxGap']) {
        const g = greedy.rows.find((r) => r.key === k)!;
        expect([row(k).min, row(k).max], `${profile} ${k}`).toEqual([g.min, g.max]);
      }
      // Depth and first-egg rows are deadlines: divers are deeper sooner and reach the camp chest at ~2 min.
      for (const k of ['d75', 'd175', 'd375', 'd1000', 'firstEgg']) {
        const g = greedy.rows.find((r) => r.key === k)!;
        expect(row(k).max, `${profile} ${k}`).toBe(g.max);
        expect(g.min).toBeGreaterThan(0);
        expect(row(k).min).toBe(0);
      }
    }
  });

  it('the sidestep players step over when the sideways hint shows (after the first sell) and stay in that column', () => {
    // Both directions of the hint (D: +1, +2; A: -1) are checked profiles.
    expect(CHECKED_PROFILES.map((p) => SIDESTEP_COLS[p]).filter((d) => d !== undefined)).toEqual(expect.arrayContaining([1, 2, -1]));
    for (const profile of ['sidestep1', 'sidestep2', 'sidestepLeft1', 'columnSidestep'] as const) {
      const res = runSim({ profile, maxHours: 0.3, voidMinutes: 0 });
      expect(res.shaftX, profile).toBe(SPAWN_X + SIDESTEP_COLS[profile]!);
      expect(res.firstSellAt, profile).not.toBeNull();
      expect(res.sidestepAt!, profile).toBeGreaterThanOrEqual(res.firstSellAt!);
      // ...and keep a paying loop off the spawn column: a sell at least every 4 minutes (the pure
      // hold-Space column player: COLUMN_DRY_SPELL_S, see below).
      let prev = 0;
      for (const t of res.sellTimes) {
        expect(t - prev, `${profile}: sell at ${t}`).toBeLessThanOrEqual(profile === 'columnSidestep' ? COLUMN_DRY_SPELL_S : 240);
        prev = t;
      }
    }
    expect(runSim({ profile: 'holdSpace', maxHours: 0.1, voidMinutes: 0 }).shaftX).toBe(SPAWN_X);
  });

  it('the early-step players (QA R3-01) step over at 2 m, before the first sell, both ways, and keep a paying loop', () => {
    expect(EARLY_STEP_ROW).toBe(1); // 2 m
    expect(CHECKED_PROFILES.map((p) => EARLY_STEP_COLS[p]).filter((d) => d !== undefined)).toEqual(expect.arrayContaining([1, -1]));
    for (const profile of ['earlyStep1', 'earlyStepLeft1', 'columnEarlyStep'] as const) {
      const res = runSim({ profile, maxHours: 0.3, voidMinutes: 0 });
      expect(res.shaftX, profile).toBe(SPAWN_X + EARLY_STEP_COLS[profile]!);
      expect(res.sidestepAt, profile).not.toBeNull();
      expect(res.firstSellAt, profile).not.toBeNull();
      expect(res.sidestepAt!, profile).toBeLessThan(res.firstSellAt!);
      expect(res.report, profile).toContain(`Stepped over to x = ${SPAWN_X + EARLY_STEP_COLS[profile]!} at`);
      let prev = 0;
      for (const t of res.sellTimes) {
        expect(t - prev, `${profile}: sell at ${t}`).toBeLessThanOrEqual(240);
        prev = t;
      }
    }
    // The checked early steppers keep SPEC §4's first minutes: sell 0:45-1:30, first upgrade by 2:00.
    for (const profile of ['earlyStep1', 'earlyStepLeft1'] as const) {
      const res = runSim({ profile, maxHours: 0.1, voidMinutes: 0 });
      const row = (k: string) => res.rows.find((r) => r.key === k)!;
      expect(row('firstSell').pass, res.report).toBe(true);
      expect(row('firstUpgrade').pass, res.report).toBe(true);
    }
  });

  it('pure hold Space (the e2e hold-Space test): 3+ sells in the first 3 minutes and no long dry spell (QA R1-01)', () => {
    const res = runSim({ profile: 'column', maxHours: 0.5, voidMinutes: 0 });
    expect(res.sellTimes.filter((t) => t <= 180).length, res.report).toBeGreaterThanOrEqual(3);
    let prev = 0;
    for (const t of res.sellTimes) {
      expect(t - prev, `sell at ${t}`).toBeLessThanOrEqual(COLUMN_DRY_SPELL_S);
      prev = t;
    }
  });

  it('pure hold Space with the full shop: no first-hour purchase gap over 4:00 (QA R2-17)', () => {
    const res = runSim({ profile: 'column', maxHours: 1.2, voidMinutes: 0 });
    const gap = res.rows.find((r) => r.key === 'maxGap')!;
    expect(gap.t, res.report).not.toBeNull();
    expect(gap.t!, res.report).toBeLessThanOrEqual(COLUMN_DRY_SPELL_S);
    // Same shop as every profile: it buys eggs now (it bought none with the old e2e-only shop).
    expect(res.pets).toBeGreaterThan(0);
  });

  it('every profile takes each Buried Room\x27s loot it passes, by the game\x27s own rule (QA R1-03, R2-02)', () => {
    for (const profile of ALL_PROFILES) {
      const res = runSim({ profile, maxHours: 1.2, voidMinutes: 0 });
      for (const k of ['room.minersCamp.chest', 'room.dinoNest.egg', 'room.dinoNest.fossil', 'room.rowboat.chest']) {
        const row = res.rows.find((r) => r.key === k)!;
        expect(row.t, `${profile} ${k}`).not.toBeNull();
        expect(row.pass, `${profile} ${k}`).toBe(true);
      }
    }
  });

  it('is deterministic', () => {
    const a = runSim({ maxHours: 0.5, voidMinutes: 0 });
    const b = runSim({ maxHours: 0.5, voidMinutes: 0 });
    expect(a.rows.map((r) => r.t)).toEqual(b.rows.map((r) => r.t));
    expect(a.trips).toBe(b.trips);
    const c = runSim({ profile: 'sidestep2', maxHours: 0.5, voidMinutes: 0 });
    const d = runSim({ profile: 'sidestep2', maxHours: 0.5, voidMinutes: 0 });
    expect(c.rows.map((r) => r.t)).toEqual(d.rows.map((r) => r.t));
  });
});
