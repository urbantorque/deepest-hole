/**
 * Lane E: rival crews and the World Depth Board (SPEC §8, §20.2): 7 crews with badges and skills,
 * the nemesis in an adjacent lane stays 5–15% ahead over a simulated session, crews follow the
 * expected curve, overtakes (+ bonus), offline advance, the board model, new fields after rebirth,
 * and the rival shaft renderer stays within its instance budget. QA R2-13: the offline catch-up
 * spreads the crews by skill (1-3 pass a leading player, the nemesis stays first ahead). QA R2-14:
 * the pace anchor keeps a fast digger's board a race; a greedy-pace player sees the old crews.
 */
import type { InstancedMesh } from 'three';
import { describe, expect, it } from 'vitest';
import { BALANCE } from '../src/config/balance';
import type { EconomyApi, EventsApi } from '../src/core/contracts';
import type { GameEvents } from '../src/core/events';
import { PLAYER_LANE, RIVAL_LANES, fieldSeed, laneCenterX } from '../src/core/field';
import { createInitialState } from '../src/core/state';
import { createTestCtx, noopEconomy, noopEvents } from '../src/core/testing';
import { CREWS } from '../src/rivals/crews';
import { CURVE_D, CURVE_T, expectedDepth, expectedTime } from '../src/rivals/curve';
import { nemesisBand } from '../src/rivals/nemesis';
import { ADJACENT_RIVALS, RIVAL_TUNING, createRivals } from '../src/rivals/rivals';
import { Board } from '../src/ui/board';
import { fakeRoot } from '../src/ui/dev/fakeDom';

const T = RIVAL_TUNING;

function rig(opts: { render?: boolean; economy?: Partial<EconomyApi> } = {}) {
  const ctx = createTestCtx();
  const coins: { amount: number; source: string }[] = [];
  ctx.economy = {
    ...noopEconomy(),
    earningRatePerS: () => 10,
    offlineCapS: () => 7200,
    addCoins: (amount, source) => void coins.push({ amount, source }),
    ...opts.economy,
  };
  const rivals = createRivals(ctx, { render: opts.render ?? false });
  const overtakes: GameEvents['rival:overtake'][] = [];
  ctx.bus.on('rival:overtake', (p) => overtakes.push({ ...p }));
  return { ctx, rivals, coins, overtakes };
}

describe('expected progress curve', () => {
  it('hits the SPEC §4 pacing targets and inverts cleanly', () => {
    expect(expectedDepth(11 * 60)).toBeCloseTo(75, 5);
    expect(expectedDepth(35 * 60)).toBeCloseTo(175, 5);
    expect(expectedDepth(80 * 60)).toBeCloseTo(375, 5);
    expect(expectedDepth(4 * 3600)).toBeCloseTo(1000, 5);
    for (let i = 1; i < CURVE_T.length; i++) {
      expect(CURVE_T[i]).toBeGreaterThan(CURVE_T[i - 1]);
      expect(CURVE_D[i]).toBeGreaterThan(CURVE_D[i - 1]);
    }
    for (const t of [0, 10, 90, 700, 5000, 20000, 50000]) expect(expectedTime(expectedDepth(t))).toBeCloseTo(t, 6);
  });
});

describe('crews', () => {
  it('fields 7 badge crews with skills in 0.6–1.15 and a nemesis in an adjacent lane', () => {
    const { ctx, rivals } = rig();
    rivals.update(1 / 60);
    const r = ctx.state.rivals;
    expect(r.depths.length).toBe(7);
    expect([...r.crewIds].sort()).toEqual([0, 1, 2, 3, 4, 5, 6]);
    for (let i = 0; i < 7; i++) {
      if (i === r.nemesis) continue;
      expect(r.skills[i]).toBeGreaterThanOrEqual(BALANCE.rivals.skillMin);
      expect(r.skills[i]).toBeLessThanOrEqual(BALANCE.rivals.skillMax);
    }
    // Spread: someone faster than an average player, someone slower.
    const sk = r.skills.filter((_, i) => i !== r.nemesis);
    expect(Math.max(...sk)).toBeGreaterThan(1.05);
    expect(Math.min(...sk)).toBeLessThan(0.7);
    expect(ADJACENT_RIVALS).toContain(rivals.nemesis);
    expect(Math.abs(rivals.laneOf(rivals.nemesis) - PLAYER_LANE)).toBe(1);
    // Field 1's nemesis is Mole Patrol; every crew name is a crew, never a person.
    expect(rivals.nameOf(rivals.nemesis)).toBe('Mole Patrol');
    for (let i = 0; i < 7; i++) expect(CREWS.map((c) => c.key)).toContain(CREWS[r.crewIds[i]].key);
    // Already digging when you spawn.
    for (let i = 0; i < 7; i++) expect(rivals.depthOf(i)).toBeGreaterThan(1);
  });

  it('is the same field for every player (deterministic from the field seed)', () => {
    const a = rig();
    const b = rig();
    a.rivals.update(0);
    b.rivals.update(0);
    expect(a.ctx.state.rivals).toEqual(b.ctx.state.rivals);
  });

  it('crews follow the expected curve x skill, and never get shallower', () => {
    const { ctx, rivals } = rig();
    const dt = 0.1;
    const last = Array.from({ length: 7 }, (_, i) => rivals.depthOf(i));
    let shallower = 0;
    for (let s = 0; s < 3600 * 10; s++) {
      ctx.clock.advance(dt);
      rivals.update(dt);
      for (let i = 0; i < 7; i++) {
        if (rivals.depthOf(i) < last[i]) shallower++;
        last[i] = rivals.depthOf(i);
      }
    }
    expect(shallower).toBe(0);
    // After an hour of play each crew sits near expected(1 h + head start) x skill (noise averages out).
    for (let i = 0; i < 7; i++) {
      if (i === rivals.nemesis) continue;
      const skill = rivals.skillOf(i);
      const lo = expectedDepth(3600) * skill * 0.85;
      const hi = expectedDepth(3600 + T.startTauS[1]) * skill * 1.15;
      expect(rivals.depthOf(i)).toBeGreaterThan(lo);
      expect(rivals.depthOf(i)).toBeLessThan(hi);
    }
  });
});

describe('nemesis', () => {
  it('stays 5–15% ahead of you (with lag) over a simulated session, in an adjacent lane', () => {
    const { ctx, rivals } = rig();
    const dt = 1 / 30;
    let p = 0;
    let t = 0;
    const band = { lo: 0, hi: 0 };
    let checked = 0;
    let bad = 0;
    let minRatio = Infinity;
    let maxRatio = 0;
    // A bursty player: dig spurts, fault-line falls, long surface trips with no progress.
    for (let s = 0; s < 30 * 60 * 90; s++) {
      t += dt;
      const phase = t % 120;
      if (phase < 70) p += dt * (0.05 + 0.25 * Math.abs(Math.sin(t * 0.7)));
      if (s % 9000 === 4500) p += 6; // a chain + fall
      ctx.state.fieldMaxDepth = Math.floor(p);
      ctx.clock.advance(dt);
      rivals.update(dt);
      const pd = ctx.state.fieldMaxDepth;
      const n = rivals.depthOf(rivals.nemesis);
      nemesisBand(pd, { leadMin: 0.05, leadMax: 0.15, lagS: 8, minLeadM: T.nemesisMinLeadM, maxLeadM: T.nemesisMaxLeadM, leadPeriodS: 150 }, band);
      if (n < band.lo - 1e-9 || n > band.hi + 1e-9 || !(n > pd) || !rivals.isAhead(rivals.nemesis)) bad++;
      if (pd >= 40) {
        const ratio = n / pd;
        if (ratio < 1.05 - 1e-9 || ratio > 1.15 + 1e-9) bad++;
        minRatio = Math.min(minRatio, ratio);
        maxRatio = Math.max(maxRatio, ratio);
        checked++;
      }
    }
    expect(bad).toBe(0);
    expect(minRatio).toBeGreaterThanOrEqual(1.05 - 1e-9);
    expect(maxRatio).toBeLessThanOrEqual(1.15 + 1e-9);
    // It moves around inside the band, not glued to one edge.
    expect(maxRatio - minRatio).toBeGreaterThan(0.03);
    expect(p).toBeGreaterThan(300);
    expect(checked).toBeGreaterThan(10_000);
    expect(ADJACENT_RIVALS).toContain(rivals.nemesis);
  });

  it('lags: after a sudden jump it is pinned to the 5% floor, then drifts back inside the band', () => {
    const { ctx, rivals } = rig();
    ctx.state.fieldMaxDepth = 100;
    for (let i = 0; i < 600; i++) rivals.update(1 / 60);
    const settled = rivals.depthOf(rivals.nemesis) / 100;
    ctx.state.fieldMaxDepth = 200;
    rivals.update(1 / 60);
    expect(rivals.depthOf(rivals.nemesis)).toBeCloseTo(210, 6);
    for (let i = 0; i < 60 * 40; i++) rivals.update(1 / 60);
    const later = rivals.depthOf(rivals.nemesis) / 200;
    expect(later).toBeGreaterThan(1.05);
    expect(later).toBeLessThanOrEqual(1.15);
    expect(settled).toBeGreaterThan(1.05);
  });
});

describe('overtakes', () => {
  it('passing a crew emits rival:overtake with a small coin bonus; being passed has none', () => {
    const { ctx, rivals, coins, overtakes } = rig();
    rivals.update(0);
    const target = [0, 1, 2, 3, 4, 5, 6].filter((i) => i !== rivals.nemesis).sort((a, b) => rivals.depthOf(a) - rivals.depthOf(b))[0];
    expect(rivals.isAhead(target)).toBe(true);
    // Every other crew far ahead, so only the target changes places with you.
    for (let i = 0; i < 7; i++) if (i !== target && i !== rivals.nemesis) ctx.state.rivals.depths[i] = 100;
    ctx.state.fieldMaxDepth = Math.floor(rivals.depthOf(target)) + 2;
    // Overtakes are checked at 5 Hz (QA R1-11): the pass shows within one check period.
    for (let i = 0; i < Math.ceil(T.overtakeCheckEveryS * 60) + 1; i++) {
      ctx.clock.advance(1 / 60);
      rivals.update(1 / 60);
    }
    expect(overtakes.length).toBe(1);
    expect(overtakes[0].crewId).toBe(target);
    expect(overtakes[0].byPlayer).toBe(true);
    const bonus = Math.max(BALANCE.rivals.overtakeBonusMin, Math.round(10 * 60 * BALANCE.rivals.overtakeBonusCoinsFrac));
    expect(overtakes[0].bonus).toBe(bonus);
    expect(coins).toEqual([{ amount: bonus, source: 'overtake' }]);
    expect(rivals.isAhead(target)).toBe(false);
    // The crew digs past you again (after the per-crew cooldown): no bonus.
    ctx.state.rivals.depths[target] = ctx.state.fieldMaxDepth + 3;
    for (let i = 0; i < 60 * (T.overtakeCrewCooldownS + 1); i++) {
      ctx.clock.advance(1 / 60);
      rivals.update(1 / 60);
    }
    const back = overtakes.filter((o) => o.crewId === target && !o.byPlayer);
    expect(back.length).toBe(1);
    expect(back[0].bonus).toBe(0);
    expect(coins.length).toBe(1);
  });

  it('checks at 5 Hz (QA R1-11): a pass fires exactly once, within one check period', () => {
    const { ctx, rivals, overtakes } = rig();
    rivals.update(0);
    const target = [0, 1, 2, 3, 4, 5, 6].filter((i) => i !== rivals.nemesis).sort((a, b) => rivals.depthOf(a) - rivals.depthOf(b))[0];
    for (let i = 0; i < 7; i++) if (i !== target && i !== rivals.nemesis) ctx.state.rivals.depths[i] = 300;
    ctx.state.fieldMaxDepth = Math.floor(rivals.depthOf(target)) + 30; // well past it for the whole test
    const period = Math.ceil(T.overtakeCheckEveryS * 60);
    let firstStep = -1;
    for (let s = 1; s <= 60 * 30; s++) {
      ctx.clock.advance(1 / 60);
      rivals.update(1 / 60);
      if (firstStep < 0 && overtakes.length > 0) firstStep = s;
    }
    expect(overtakes.length).toBe(1);
    expect(overtakes[0].crewId).toBe(target);
    expect(overtakes[0].byPlayer).toBe(true);
    // Not on the very first step (not checked every step), but within one check period.
    expect(firstStep).toBeGreaterThan(1);
    expect(firstStep).toBeLessThanOrEqual(period + 1);
    // A long frame (dt over the period) checks once and builds no backlog.
    ctx.state.rivals.depths[target] = ctx.state.fieldMaxDepth + 5;
    for (let s = 0; s < 3; s++) rivals.update(T.overtakeCrewCooldownS);
    expect(overtakes.filter((o) => o.crewId === target && !o.byPlayer).length).toBe(1);
  });

  it('rate-limits a burst (debug teleport past every crew) into spaced toasts', () => {
    const { ctx, rivals, overtakes } = rig();
    rivals.update(0);
    ctx.state.fieldMaxDepth = 500;
    for (let i = 0; i < 60 * 2; i++) {
      ctx.clock.advance(1 / 60);
      rivals.update(1 / 60);
    }
    expect(overtakes.length).toBe(1);
    for (let i = 0; i < 60 * 40; i++) {
      ctx.clock.advance(1 / 60);
      rivals.update(1 / 60);
    }
    expect(overtakes.length).toBe(6); // every crew but the nemesis, which stays ahead
    expect(overtakes.every((o) => o.byPlayer)).toBe(true);
  });
});

describe('offline and board', () => {
  it('crews advance while you are away and report who passed you', () => {
    const { ctx, rivals, overtakes } = rig();
    rivals.update(0);
    ctx.state.fieldMaxDepth = 40;
    rivals.update(0);
    const before = Array.from({ length: 7 }, (_, i) => rivals.depthOf(i));
    const toastsBefore = overtakes.length;
    const passed = rivals.advanceOffline(3 * 3600);
    for (let i = 0; i < 7; i++) expect(rivals.depthOf(i)).toBeGreaterThanOrEqual(before[i]);
    for (const name of passed) expect(name).not.toBe(rivals.nameOf(rivals.nemesis));
    for (let i = 0; i < 7; i++) {
      if (before[i] <= 40 && rivals.depthOf(i) >= 41) expect(passed).toContain(rivals.nameOf(i));
    }
    expect(passed.length).toBeGreaterThan(0);
    expect(overtakes.length).toBe(toastsBefore); // the return card tells it, not toasts
    // Capped: 3 h away advances the same as the 2 h cap.
    const a = rig();
    const b = rig();
    a.rivals.update(0);
    b.rivals.update(0);
    a.rivals.advanceOffline(2 * 3600);
    b.rivals.advanceOffline(30 * 24 * 3600);
    expect(a.ctx.state.rivals.depths).toEqual(b.ctx.state.rivals.depths);
    expect(rivals.advanceOffline(-50)).toEqual([]);
  });

  it('offline advance stays winnable: capped relative to your hole (QA R1-24)', () => {
    const B = BALANCE.rivals;
    for (const p of [0, 40, 200, 700]) {
      const { ctx, rivals } = rig();
      ctx.state.fieldMaxDepth = p;
      rivals.update(0);
      const before = Array.from({ length: 7 }, (_, i) => rivals.depthOf(i));
      rivals.advanceOffline(3 * 3600);
      const cap = p * (1 + B.offlineMaxLeadFrac) + B.offlineMaxLeadM;
      for (let i = 0; i < 7; i++) {
        const d = rivals.depthOf(i);
        expect(d, `crew ${i} never shallower`).toBeGreaterThanOrEqual(before[i]);
        if (i === rivals.nemesis) {
          // The nemesis rule is unchanged: 5–15% (or a few metres) ahead of you.
          const band = nemesisBand(p, { leadMin: B.nemesisLeadMin, leadMax: B.nemesisLeadMax, lagS: B.nemesisLagS, minLeadM: T.nemesisMinLeadM, maxLeadM: T.nemesisMaxLeadM, leadPeriodS: T.nemesisLeadPeriodS }, { lo: 0, hi: 0 });
          expect(d).toBeGreaterThanOrEqual(Math.min(before[i], band.lo) - 1e-9);
          expect(d).toBeLessThanOrEqual(Math.max(before[i], band.hi) + 1e-9);
          continue;
        }
        // Gains only up to the lead cap over your hole; crews already deeper just keep their depth.
        expect(d, `crew ${i} at p=${p}`).toBeLessThanOrEqual(Math.max(before[i], cap) + 1e-9);
      }
    }
    // The QA case: a 3 h absence at 0 m no longer sends crews to 178–332 m.
    const fresh = rig();
    fresh.rivals.update(0);
    fresh.rivals.advanceOffline(3 * 3600);
    const deepest = Math.max(...fresh.ctx.state.rivals.depths);
    expect(deepest).toBeLessThan(40);
  });

  it('a crew gains at most your own expected progress for the time away (x its skill)', () => {
    const { ctx, rivals } = rig();
    ctx.state.fieldMaxDepth = 300;
    rivals.update(0);
    const before = Array.from({ length: 7 }, (_, i) => rivals.depthOf(i));
    const away = 10 * 60;
    rivals.advanceOffline(away);
    const eff = away * BALANCE.rivals.offlineRate;
    const gain = expectedDepth(expectedTime(300) + eff) - expectedDepth(expectedTime(300));
    for (let i = 0; i < 7; i++) {
      if (i === rivals.nemesis) continue;
      expect(rivals.depthOf(i) - before[i]).toBeLessThanOrEqual(gain * rivals.skillOf(i) + 1e-6);
    }
  });

  it('online play continues smoothly after a clamped offline advance (no jump)', () => {
    const { ctx, rivals } = rig();
    ctx.state.fieldMaxDepth = 10;
    rivals.update(0);
    rivals.advanceOffline(3 * 3600);
    const after = Array.from({ length: 7 }, (_, i) => rivals.depthOf(i));
    for (let k = 0; k < 60; k++) rivals.update(1 / 60);
    for (let i = 0; i < 7; i++) {
      if (i === rivals.nemesis) continue;
      // One second of crew time moves a crew well under a metre, never a teleport to its old curve.
      expect(rivals.depthOf(i) - after[i], `crew ${i}`).toBeLessThan(2);
    }
  });

  it('rows(): 8 rows by depth, your row highlighted as "You" or your CrazyGames name', () => {
    const { ctx, rivals } = rig();
    ctx.state.fieldMaxDepth = 12;
    ctx.state.rebirths = 2;
    rivals.update(1 / 60);
    let rows = rivals.rows();
    expect(rows.length).toBe(8);
    for (let i = 1; i < rows.length; i++) expect(rows[i - 1].depth).toBeGreaterThanOrEqual(rows[i].depth);
    const me = rows.find((r) => r.isPlayer)!;
    expect(me.name).toBe('You');
    expect(me.avatarUrl).toBeNull();
    expect(me.depth).toBe(12);
    expect(me.rebirths).toBe(2);
    expect(me.lane).toBe(PLAYER_LANE);
    expect(rows.filter((r) => r.isNemesis).length).toBe(1);
    const nem = rows.find((r) => r.isNemesis)!;
    expect(rows.indexOf(nem)).toBeLessThan(rows.indexOf(me));
    for (const r of rows) if (!r.isPlayer) expect(r.avatarUrl).toBeNull();
    rivals.setPlayerIdentity({ username: 'DeepDigger42', avatarUrl: 'https://example.test/a.png' });
    rows = rivals.rows();
    const me2 = rows.find((r) => r.isPlayer)!;
    expect(me2.name).toBe('DeepDigger42');
    expect(me2.avatarUrl).toBe('https://example.test/a.png');
    rivals.setPlayerIdentity(null);
    expect(rivals.rows().find((r) => r.isPlayer)!.name).toBe('You');
  });

  it('newField(): new crews for Field #N, tuned to the rebirth multiplier', () => {
    const { ctx, rivals } = rig();
    ctx.state.fieldMaxDepth = 900;
    for (let i = 0; i < 600; i++) rivals.update(0.1);
    // Rebirth: economy resets depth and moves the field on, then rivals.newField().
    ctx.state.fieldMaxDepth = 0;
    ctx.state.rebirths = 1;
    ctx.state.fieldNumber = 2;
    rivals.newField();
    const r = ctx.state.rivals;
    expect(r.seed).toBe(fieldSeed(2));
    for (let i = 0; i < 7; i++) expect(rivals.depthOf(i)).toBeLessThan(30);
    expect(ADJACENT_RIVALS).toContain(r.nemesis);
    // Same skill, faster clock: a Field #2 crew reaches a depth sooner than in Field #1.
    const i2 = [0, 1, 2, 3, 4, 5, 6].find((i) => i !== r.nemesis)!;
    const tau0 = expectedTime(r.depths[i2] / r.skills[i2]);
    for (let s = 0; s < 6000; s++) rivals.update(0.1);
    const tauNow = expectedTime(rivals.depthOf(i2) / rivals.skillOf(i2));
    expect((tauNow - tau0) / 600).toBeGreaterThan(1.2); // ~1.5x with noise
  });

  it('re-syncs when the save replaces ctx.state', () => {
    const { ctx, rivals } = rig();
    rivals.update(1);
    const saved = JSON.parse(JSON.stringify(ctx.state.rivals));
    const fresh = createInitialState(ctx.clock.now());
    fresh.rivals = saved;
    fresh.fieldMaxDepth = 3;
    ctx.state = fresh;
    expect(rivals.depthOf(0)).toBe(saved.depths[0]);
    rivals.update(1 / 60);
    expect(ctx.state.rivals).toBe(saved);
    // Garbage in the save: a valid field is rebuilt instead of crashing.
    ctx.state = createInitialState(ctx.clock.now());
    ctx.state.rivals.depths = [1, 2];
    ctx.state.rivals.nemesis = 6;
    rivals.update(1 / 60);
    expect(ctx.state.rivals.depths.length).toBe(7);
    expect(ADJACENT_RIVALS).toContain(ctx.state.rivals.nemesis);
  });
});

/** Board depth (whole metres) of every crew, and the nemesis band for your hole depth p. */
function boardOf(rivals: ReturnType<typeof createRivals>) {
  return Array.from({ length: 7 }, (_, i) => Math.floor(rivals.depthOf(i)));
}
const NEM_TUNING = {
  leadMin: BALANCE.rivals.nemesisLeadMin,
  leadMax: BALANCE.rivals.nemesisLeadMax,
  lagS: BALANCE.rivals.nemesisLagS,
  minLeadM: T.nemesisMinLeadM,
  maxLeadM: T.nemesisMaxLeadM,
  leadPeriodS: T.nemesisLeadPeriodS,
};

/**
 * A leading player at depth p: every crew but the nemesis behind you. `near` puts the crews where a
 * close race leaves them (0.92 x skill x your depth, re-synced like a loaded save); otherwise they
 * stay at their start depths (the QA R2-13 case: You 60 m, crews 2-16 m).
 */
function leadingRig(p: number, opts: { near: boolean; field?: number; capS?: number }) {
  const ctx = createTestCtx();
  ctx.economy = { ...noopEconomy(), earningRatePerS: () => 10, offlineCapS: () => opts.capS ?? 7200 };
  ctx.state.fieldNumber = opts.field ?? 1;
  ctx.state.rivals.seed = fieldSeed(ctx.state.fieldNumber);
  const rivals = createRivals(ctx, { render: false });
  ctx.state.fieldMaxDepth = p;
  rivals.update(0);
  if (opts.near) {
    const r = ctx.state.rivals;
    ctx.state.rivals = { ...r, depths: r.depths.map((d, i) => (i === r.nemesis ? d : Math.min(p - 1, p * 0.92 * r.skills[i]))) };
    rivals.update(0);
  }
  return { ctx, rivals };
}

describe('offline catch-up spread (QA R2-13)', () => {
  const cases: { p: number; near: boolean }[] = [
    { p: 60, near: false },
    { p: 60, near: true },
    { p: 400, near: true },
  ];
  for (const { p, near } of cases) {
    for (const awayH of [3, 8]) {
      for (const capS of [7200, 8 * 3600]) {
        it(`a leading player at ${p} m (${near ? 'close race' : 'crews far behind'}), ${awayH} h away, ${capS / 3600} h cap: 1-3 crews pass, spread, nemesis first ahead`, () => {
          const { ctx, rivals } = leadingRig(p, { near, capS });
          const nem = rivals.nemesis;
          const before = boardOf(rivals);
          for (let i = 0; i < 7; i++) if (i !== nem) expect(before[i], `crew ${i} starts behind you`).toBeLessThan(p);
          const passed = rivals.advanceOffline(awayH * 3600);
          const after = boardOf(rivals);
          const ahead = [0, 1, 2, 3, 4, 5, 6].filter((i) => i !== nem && after[i] > p);
          expect(passed.length).toBe(ahead.length);
          expect(ahead.length, `passers ${after.join(' ')}`).toBeGreaterThanOrEqual(1);
          expect(ahead.length).toBeLessThanOrEqual(BALANCE.rivals.offlineMaxPassers);
          // The nemesis is the first crew just ahead of you, inside its 5-15% band.
          const band = nemesisBand(p, NEM_TUNING, { lo: 0, hi: 0 });
          expect(rivals.depthOf(nem)).toBeGreaterThanOrEqual(band.lo - 1e-9);
          expect(rivals.depthOf(nem)).toBeLessThanOrEqual(band.hi + 1e-9);
          for (const i of ahead) expect(after[i], `crew ${i} past the nemesis`).toBeGreaterThan(after[nem]);
          const rows = rivals.rows();
          const me = rows.findIndex((r) => r.isPlayer);
          expect(me).toBe(ahead.length + 1);
          expect(rows[me - 1].isNemesis).toBe(true);
          // Not a tie at a shared cap: every crew that moved landed on its own depth.
          const moved = [0, 1, 2, 3, 4, 5, 6].filter((i) => i !== nem && after[i] > before[i]);
          expect(moved.length).toBeGreaterThanOrEqual(3);
          expect(new Set(moved.map((i) => after[i])).size, after.join(' ')).toBe(moved.length);
          // Stronger crews end deeper (skill scales each crew's target; noise is a few metres).
          const bySkill = moved.slice().sort((a, b) => rivals.skillOf(b) - rivals.skillOf(a));
          expect(after[bySkill[0]]).toBe(Math.max(...moved.map((i) => after[i])));
          for (let i = 0; i < 7; i++) expect(rivals.depthOf(i)).toBeLessThanOrEqual(Math.max(before[i] + 1, p * (1 + BALANCE.rivals.offlineMaxLeadFrac) + BALANCE.rivals.offlineMaxLeadM) + 1e-9);
          // Online play picks up from there without a jump.
          const settled = Array.from({ length: 7 }, (_, i) => rivals.depthOf(i));
          for (let k = 0; k < 60; k++) {
            ctx.clock.advance(1 / 60);
            rivals.update(1 / 60);
          }
          for (let i = 0; i < 7; i++) expect(rivals.depthOf(i) - settled[i], `crew ${i}`).toBeLessThan(2);
        });
      }
    }
  }

  it('at 0 m crews stay shallow and the board keeps its order', () => {
    for (const awayH of [3, 8]) {
      const { rivals } = leadingRig(0, { near: false, capS: 8 * 3600 });
      const before = boardOf(rivals);
      const passed = rivals.advanceOffline(awayH * 3600);
      expect(passed).toEqual([]); // every crew was already ahead of a 0 m hole
      for (let i = 0; i < 7; i++) {
        expect(rivals.depthOf(i)).toBeGreaterThanOrEqual(before[i]);
        expect(rivals.depthOf(i)).toBeLessThan(40);
      }
    }
  });

  it('every field seed: at most 3 crews pass and none lands between you and the nemesis', () => {
    for (let field = 1; field <= 12; field++) {
      for (const p of [25, 60, 150, 400, 900]) {
        const { rivals } = leadingRig(p, { near: true, field });
        const nem = rivals.nemesis;
        rivals.advanceOffline(3 * 3600);
        const after = boardOf(rivals);
        const ahead = [0, 1, 2, 3, 4, 5, 6].filter((i) => i !== nem && after[i] > p);
        expect(ahead.length, `field ${field} p ${p}`).toBeLessThanOrEqual(BALANCE.rivals.offlineMaxPassers);
        for (const i of ahead) expect(after[i], `field ${field} p ${p} crew ${i}`).toBeGreaterThan(after[nem]);
      }
    }
  });
});

/**
 * Player profiles for the pace anchor (QA R2-14). Both dig in 45 s bursts with 25 s trips up to
 * sell. "fast" is the QA hold-Space player (44 m at 1:24, about 165 m at 10:00, CUT_CORNERS #0);
 * "greedy" follows the expected curve.
 */
function profileDepth(kind: 'fast' | 'greedy', digS: number): number {
  return kind === 'fast' ? 165 * Math.pow(digS / 600, 0.62) : expectedDepth(digS);
}

function racePlay(kind: 'fast' | 'greedy', minutes: number, opts: { trips?: boolean } = {}) {
  const { ctx, rivals, overtakes, coins } = rig();
  const dt = 1 / 30;
  let p = 0;
  let dig = 0;
  let now = 0;
  const timed: (GameEvents['rival:overtake'] & { t: number })[] = [];
  ctx.bus.on('rival:overtake', (o) => timed.push({ ...o, t: now }));
  const samples: { t: number; p: number; depths: number[]; order: string }[] = [];
  let maxStepGain = 0;
  const prev = new Array<number>(7).fill(0);
  for (let s = 0; s < minutes * 60 * 30; s++) {
    const t = s * dt;
    now = t;
    if (opts.trips === false || t % 70 < 45) dig += opts.trips === false ? dt : dt * (70 / 45);
    p = Math.max(p, profileDepth(kind, dig));
    ctx.state.fieldMaxDepth = Math.floor(p);
    ctx.clock.advance(dt);
    rivals.update(dt);
    for (let i = 0; i < 7; i++) {
      const d = rivals.depthOf(i);
      if (s > 0 && i !== rivals.nemesis) maxStepGain = Math.max(maxStepGain, d - prev[i]);
      prev[i] = d;
    }
    if (s % (5 * 30) === 0) {
      samples.push({
        t,
        p: ctx.state.fieldMaxDepth,
        depths: prev.slice(),
        order: rivals
          .rows()
          .map((r) => r.id)
          .join(','),
      });
    }
  }
  return { ctx, rivals, overtakes, timed, coins, samples, maxStepGain };
}

describe('pace anchor (QA R2-14)', () => {
  it('a fast digger: 2-3 crews stay within ±20% and rows keep swapping over 10 minutes', () => {
    const { rivals, timed, coins, samples, maxStepGain } = racePlay('fast', 10);
    const nem = rivals.nemesis;
    const late = samples.filter((s) => s.t >= 120);
    expect(late[late.length - 1].p).toBeGreaterThan(150);
    let tooFew = 0;
    for (const s of late) {
      const near = s.depths.filter((d, i) => i !== nem && Math.abs(d - s.p) <= 0.2 * s.p).length;
      if (near < 2) tooFew++;
      expect(near, `t ${s.t.toFixed(0)} s`).toBeLessThanOrEqual(4);
    }
    expect(tooFew).toBe(0);
    // Rows keep swapping after the opening (minutes 3-10): the board order changes again and
    // again, and you trade places with crews both ways.
    let swaps = 0;
    for (let k = 1; k < samples.length; k++) if (samples[k].t >= 180 && samples[k].order !== samples[k - 1].order) swaps++;
    expect(swaps).toBeGreaterThanOrEqual(10);
    const race = timed.filter((o) => o.t >= 180);
    expect(race.filter((o) => o.byPlayer).length).toBeGreaterThanOrEqual(3);
    expect(race.filter((o) => !o.byPlayer).length).toBeGreaterThanOrEqual(3);
    expect(race.some((o) => o.t >= 480)).toBe(true); // still racing in the last two minutes
    // The nemesis rule is unchanged: always 5-15% (or a few metres) ahead.
    for (const s of late) {
      const band = nemesisBand(s.p, NEM_TUNING, { lo: 0, hi: 0 });
      expect(s.depths[nem]).toBeGreaterThanOrEqual(band.lo - 1e-6);
      expect(s.depths[nem]).toBeLessThanOrEqual(band.hi + 1e-6);
    }
    // Smooth: the anchor eases in, crews never teleport (a 30 Hz step moves a crew well under 1 m).
    expect(maxStepGain).toBeLessThan(0.5);
    // The race bonus stays small next to ore income (10 coins/s here) once the opening is over.
    const raceBonus = race.reduce((a, o) => a + o.bonus, 0);
    expect(raceBonus / (10 * 420)).toBeLessThan(0.05);
    expect(coins.reduce((a, c) => a + c.amount, 0)).toBe(timed.reduce((a, o) => a + o.bonus, 0));
  });

  it('a fast digger for an hour: still a race at the end, bonus a few percent of ore income', () => {
    const { timed, coins, samples, rivals } = racePlay('fast', 60);
    const nem = rivals.nemesis;
    const last = samples[samples.length - 1];
    expect(last.p).toBeGreaterThan(400);
    expect(last.depths.filter((d, i) => i !== nem && Math.abs(d - last.p) <= 0.2 * last.p).length).toBeGreaterThanOrEqual(2);
    expect(timed.filter((o) => o.t >= 50 * 60).length).toBeGreaterThanOrEqual(2);
    const total = coins.reduce((a, c) => a + c.amount, 0);
    expect(total / (10 * 3600)).toBeLessThan(0.05);
  });

  it('repeat passes of the same crew within the bonus cooldown pay only the minimum bonus', () => {
    const { ctx, rivals, overtakes } = rig();
    rivals.update(0);
    const target = [0, 1, 2, 3, 4, 5, 6].filter((i) => i !== rivals.nemesis).sort((a, b) => rivals.depthOf(a) - rivals.depthOf(b))[0];
    for (let i = 0; i < 7; i++) if (i !== target && i !== rivals.nemesis) ctx.state.rivals.depths[i] = 5000;
    const full = Math.max(BALANCE.rivals.overtakeBonusMin, Math.round(10 * 60 * BALANCE.rivals.overtakeBonusCoinsFrac));
    const run = (s: number) => {
      for (let k = 0; k < s * 60; k++) {
        ctx.clock.advance(1 / 60);
        rivals.update(1 / 60);
      }
    };
    const swap = (youAhead: boolean) => {
      const d = rivals.depthOf(target);
      if (youAhead) ctx.state.fieldMaxDepth = Math.floor(d) + 3;
      else ctx.state.rivals.depths[target] = ctx.state.fieldMaxDepth + 3;
    };
    swap(true);
    run(1);
    swap(false);
    run(T.overtakeCrewCooldownS + 1);
    swap(true);
    run(T.overtakeCrewCooldownS + 1);
    const passes = overtakes.filter((o) => o.crewId === target && o.byPlayer);
    expect(passes.length).toBe(2);
    expect(passes[0].bonus).toBe(full);
    expect(passes[1].bonus).toBe(BALANCE.rivals.overtakeBonusMin);
    // After the bonus cooldown the full bonus is back.
    swap(false);
    run(BALANCE.rivals.overtakeBonusCrewCooldownS);
    swap(true);
    run(T.overtakeCrewCooldownS + 1);
    const again = overtakes.filter((o) => o.crewId === target && o.byPlayer);
    expect(again.length).toBe(3);
    expect(again[2].bonus).toBe(full);
  });

  it('a greedy-pace player sees exactly the old behaviour (crews on the expected curve x skill)', () => {
    for (const trips of [true, false]) {
      const greedy = racePlay('greedy', 20, { trips });
      // Reference: the same field with your hole never moving (the anchor can never lead).
      const ref = rig();
      ref.rivals.update(0);
      for (let s = 0; s < 20 * 60 * 30; s++) {
        ref.ctx.clock.advance(1 / 30);
        ref.rivals.update(1 / 30);
      }
      for (let i = 0; i < 7; i++) {
        if (i === greedy.rivals.nemesis) continue;
        expect(greedy.rivals.depthOf(i), `crew ${i} trips ${trips}`).toBeCloseTo(ref.rivals.depthOf(i), 6);
      }
    }
  });

  it('teleporting deep (debug) pulls the crews after you smoothly, never in one jump', () => {
    const { ctx, rivals } = rig();
    rivals.update(0);
    ctx.state.fieldMaxDepth = 500;
    let maxGain = 0;
    const last = Array.from({ length: 7 }, (_, i) => rivals.depthOf(i));
    for (let s = 0; s < 60 * 300; s++) {
      ctx.clock.advance(1 / 60);
      rivals.update(1 / 60);
      for (let i = 0; i < 7; i++) {
        if (i !== rivals.nemesis) maxGain = Math.max(maxGain, rivals.depthOf(i) - last[i]);
        last[i] = rivals.depthOf(i);
      }
    }
    expect(maxGain).toBeLessThan(1);
    // Five minutes later the race is back on: crews sit near skill x your depth.
    for (let i = 0; i < 7; i++) {
      if (i === rivals.nemesis) continue;
      const ratio = rivals.depthOf(i) / 500;
      expect(ratio, `crew ${i}`).toBeGreaterThan(rivals.skillOf(i) * 0.85);
      expect(ratio, `crew ${i}`).toBeLessThan(rivals.skillOf(i) * 1.25);
    }
  });

  it('reloading mid-race (state replaced) continues without a jump', () => {
    const a = racePlay('fast', 5);
    const { ctx, rivals } = a;
    const saved = JSON.parse(JSON.stringify(ctx.state.rivals));
    const fresh = createInitialState(ctx.clock.now());
    fresh.rivals = saved;
    fresh.fieldMaxDepth = ctx.state.fieldMaxDepth;
    ctx.state = fresh;
    const before = Array.from({ length: 7 }, (_, i) => rivals.depthOf(i));
    for (let k = 0; k < 60; k++) rivals.update(1 / 60);
    for (let i = 0; i < 7; i++) expect(rivals.depthOf(i) - before[i], `crew ${i}`).toBeLessThan(1);
  });
});

describe('rival shafts renderer', () => {
  it('builds two instanced meshes and stays inside its budget, with Wendy tunnels', () => {
    const { ctx, rivals } = rig({ render: true });
    let wendy: ReturnType<EventsApi['wendy']> = null;
    ctx.events = { ...noopEvents(), wendy: () => wendy };
    ctx.render.camera.position.set(25, -10, 20);
    rivals.update(1 / 60);
    const rr = rivals.renderer!;
    expect(rr.built).toBe(true);
    const meshes = ctx.render.scene.children.filter((c) => c.name === 'rivalShafts' || c.name === 'rivalCrews');
    expect(meshes.length).toBe(2);
    const [d0, c0] = rr.counts();
    expect(d0).toBeGreaterThanOrEqual(7 * 3);
    expect(c0).toBeGreaterThanOrEqual(7 * 2);
    wendy = { y: 14, t: 0.25, durationS: 8 };
    rivals.frame(1 / 60);
    const [d1] = rr.counts();
    expect(d1).toBe(d0 + 1); // left part of the tunnel only (her head is left of your area)
    wendy = { y: 14, t: 0.9, durationS: 8 };
    rivals.frame(1 / 60);
    expect(rr.counts()[0]).toBe(d0 + 2);
    wendy = null;
    rivals.frame(1 / 60);
    expect(rr.counts()[0]).toBe(d0 + 2); // the tunnel stays
    // Far below every shaft and tunnel: nothing but what is near the camera is drawn.
    ctx.render.camera.position.set(25, -3000, 20);
    for (let i = 0; i < 200; i++) rivals.frame(1 / 30);
    const [dFar, cFar] = rr.counts();
    expect(dFar).toBeLessThan(d0);
    expect(cFar).toBeLessThanOrEqual(7 * 9);
    // Lifts ride now and then: after a few minutes some cage has left the bottom.
    ctx.render.camera.position.set(25, -10, 20);
    for (let i = 0; i < 60 * 120; i++) rivals.frame(1 / 60);
    expect(rr.counts()[1]).toBeLessThanOrEqual(112);
  });

  it("never draws a lift through Gerald's cavern (QA R1-20): cables split at roof and floor", () => {
    const { ctx, rivals } = rig({ render: true });
    rivals.update(0);
    const top = BALANCE.gerald.cavernTopRow;
    const end = top + BALANCE.gerald.cavernRows;
    // Below the cavern, inside it, just above it, and just under its floor.
    const depths = [end + 16, top + 4, top - 3, end + 26, top + 11, end - 0.5, end + 0.6];
    for (let i = 0; i < 7; i++) ctx.state.rivals.depths[i] = depths[i];
    const camY = -(top + 7);
    ctx.render.camera.position.set(25, camY, 20);
    rivals.frame(1 / 60); // every lift is still parked (first ride after 4 s or more)
    const meshes = ctx.render.scene.children.filter((c) => c.name === 'rivalShafts' || c.name === 'rivalCrews') as InstancedMesh[];
    const crewMesh = meshes.find((m) => m.name === 'rivalCrews')!;
    const boxes = (m: InstancedMesh) => {
      const a = m.instanceMatrix.array as Float32Array;
      const out: { x: number; y: number; sx: number; sy: number }[] = [];
      for (let i = 0; i < m.count; i++) out.push({ x: a[i * 16 + 12], y: a[i * 16 + 13], sx: a[i * 16], sy: a[i * 16 + 5] });
      return out;
    };
    const cageX = (i: number) => laneCenterX(RIVAL_LANES[i]) + 0.5 + 0.75;
    const cables = (i: number) =>
      boxes(crewMesh)
        .filter((b) => Math.abs(b.x - cageX(i)) < 1e-3 && Math.abs(b.sx - 0.04) < 1e-3)
        .map((b) => ({ top: b.y + b.sy / 2, bot: b.y - b.sy / 2 }))
        .sort((p, q) => q.top - p.top);
    // A cage below the floor: one cable down to the roof, one from the floor down to the cage.
    const deep = cables(0);
    expect(deep.length).toBe(2);
    expect(deep[0].top).toBeCloseTo(camY + 28, 2);
    expect(deep[0].bot).toBeCloseTo(-top, 2);
    expect(deep[1].top).toBeCloseTo(-end, 2);
    expect(deep[1].bot).toBeCloseTo(-depths[0] + 0.6 + 0.58, 2);
    // A crew inside the cavern (and one whose cage cannot fit under the floor) parks at the roof.
    for (const i of [1, 5, 6]) {
      const c = cables(i);
      expect(c.length, `crew ${i}`).toBe(1);
      expect(c[0].bot, `crew ${i}`).toBeCloseTo(-top + 0.6 + 0.58, 2);
    }
    // The crew inside the cavern stands on its floor.
    const minerX = laneCenterX(RIVAL_LANES[1]) + 0.5 - 0.55;
    const miner = boxes(crewMesh).find((b) => Math.abs(b.x - minerX) < 1e-3 && Math.abs(b.sx - 0.38) < 1e-3)!;
    expect(miner.y - miner.sy / 2).toBeGreaterThanOrEqual(-end);
    expect(miner.y - miner.sy / 2).toBeLessThan(-end + 0.3);
    // Three minutes of lifts riding up and down: nothing of any crew or shaft is ever drawn across
    // the cavern (only the cavern crews' miners stand on its floor, below Gerald's face).
    let checked = 0;
    for (let f = 0; f < 30 * 180; f++) {
      rivals.frame(1 / 30);
      for (const m of meshes) {
        for (const b of boxes(m)) {
          const lo = b.y - b.sy / 2;
          const hi = b.y + b.sy / 2;
          if (lo < -top - 0.05 && hi > -end + 1.5) throw new Error(`${m.name} box at y ${lo.toFixed(2)}..${hi.toFixed(2)} crosses the cavern (frame ${f})`);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(1000);
  });
});

/**
 * QA R3-02: the World Depth Board's 10 Hz pass writes no DOM when nothing on it changed (no text,
 * class, style or attribute writes), and only the changed row's depth when one crew moves.
 */
describe('World Depth Board: DOM writes only for what changed (QA R3-02)', () => {
  it('a board tick with nothing new touches no DOM; one crew moving rewrites one depth', () => {
    const { ctx, rivals } = rig();
    ctx.rivals = rivals;
    rivals.update(1 / 60);
    const { doc, root } = fakeRoot(1280, 720);
    const board = new Board(ctx, doc as unknown as Document, root as unknown as HTMLElement, false, () => {});
    // Roadmap Phase 1: compact views write only the rows they show, so measure the full race (an
    // underground overtake burst shows every row; update() alone never ends the burst).
    board.setScene('dig');
    board.onOvertake(false); // a rival passing you opens the full race
    board.update();
    board.update();
    // Count every DOM write in the board's subtree from here on.
    let writes = 0;
    const log: string[] = [];
    for (const el of root.walk()) {
      const e = el as unknown as {
        classList: { toggle: (...a: unknown[]) => unknown; add: (...a: unknown[]) => unknown; remove: (...a: unknown[]) => unknown };
        style: { setProperty: (...a: unknown[]) => unknown };
        setAttribute: (...a: unknown[]) => unknown;
        textWrites: number;
      };
      for (const [obj, name] of [[e.classList, 'toggle'], [e.classList, 'add'], [e.classList, 'remove'], [e.style, 'setProperty'], [e, 'setAttribute']] as const) {
        const o = obj as unknown as Record<string, (...a: unknown[]) => unknown>;
        const f = o[name].bind(o);
        o[name] = (...a: unknown[]) => {
          writes++;
          log.push(name + ':' + String(a[0]));
          return f(...a);
        };
      }
    }
    const texts = () => {
      let n = 0;
      for (const el of root.walk()) n += el.textWrites;
      return n;
    };
    const t0 = texts();
    for (let i = 0; i < 20; i++) board.update();
    expect(writes, log.join(', ')).toBe(0);
    expect(texts()).toBe(t0);
    // The leading crew digs one metre deeper (no rank changes): exactly one text write.
    const r = ctx.state.rivals as unknown as { depths: number[] };
    let lead = 0;
    for (let i = 1; i < r.depths.length; i++) if (r.depths[i] > r.depths[lead]) lead = i;
    r.depths[lead] = Math.floor(r.depths[lead]) + 1.2;
    board.update();
    expect(texts() - t0).toBe(1);
  });
});
