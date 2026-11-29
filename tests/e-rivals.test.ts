/**
 * Lane E: rival crews and the World Depth Board (SPEC §8, §20.2): 7 crews with badges and skills,
 * the nemesis in an adjacent lane stays 5–15% ahead over a simulated session, crews follow the
 * expected curve, overtakes (+ bonus), offline advance, the board model, new fields after rebirth,
 * and the rival shaft renderer stays within its instance budget.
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
