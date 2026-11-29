/**
 * Lane C: pacing sim (SPEC §4 "Pacing targets", §20.3). The greedy player hits every milestone with
 * the committed BALANCE, deterministically.
 */
import { describe, expect, it } from 'vitest';
import { runSim } from '../tools/sim';

describe('pacing sim', () => {
  it('every SPEC §4 pacing target passes', () => {
    const res = runSim();
    const failed = res.rows.filter((r) => !r.pass).map((r) => `${r.label}: ${r.t}`);
    expect(failed, res.report).toEqual([]);
    expect(res.ok).toBe(true);
    // Gameplay guard rails used while tuning: frontier blocks stay snappy, pets help but never carry.
    expect(res.secPerBlock).toBeLessThan(3.2);
    expect(res.petBreakShare).toBeLessThan(0.4);
  });

  it('is deterministic', () => {
    const a = runSim({ maxHours: 0.5, voidMinutes: 0 });
    const b = runSim({ maxHours: 0.5, voidMinutes: 0 });
    expect(a.rows.map((r) => r.t)).toEqual(b.rows.map((r) => r.t));
    expect(a.trips).toBe(b.trips);
  });
});
