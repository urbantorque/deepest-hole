/**
 * Lane B: rumble and cave-in (SPEC §6, §20.2): depth/fill/grace/spacing rules, chance formula,
 * escape by lift, cave-in options (ad / coins / let go), Guard pet absorbs once, depth kept.
 */
import { BALANCE } from '../src/config/balance';
import { describe, expect, it } from 'vitest';
import type { EconomyApi, PetsApi } from '../src/core/contracts';
import type { Ctx } from '../src/core/context';
import type { GameEvents } from '../src/core/events';
import { SPAWN_X } from '../src/core/field';
import { Rng } from '../src/core/rng';
import { COOLDOWN } from '../src/core/state';
import { FakeWorld, createTestCtx, noopAds, noopEconomy, noopPets } from '../src/core/testing';
import type { TestClock } from '../src/core/time';
import { createInput } from '../src/input/input';
import { createMechanics } from '../src/mechanics/mechanics';
import { createPlayer } from '../src/player/controller';
import { createHazard, type HazardImpl } from '../src/player/hazard';

const DT = 1 / 60;

class ScriptedRng extends Rng {
  value = 0;
  override next(): number {
    return this.value;
  }
}

interface Rig {
  ctx: Ctx & { clock: TestClock };
  world: FakeWorld;
  hazard: HazardImpl;
  rng: ScriptedRng;
  calls: string[];
  log: { name: string; payload: Record<string, unknown> }[];
  guard: { ready: boolean };
  coins: { ok: boolean };
  step(n?: number): void;
}

function rig(opts: { economy?: Partial<EconomyApi>; pets?: Partial<PetsApi>; adVisible?: boolean } = {}): Rig {
  const rng = new ScriptedRng(1);
  const ctx = createTestCtx({ rng });
  const world = new FakeWorld(ctx.bus);
  ctx.world = world;
  const calls: string[] = [];
  const coins = { ok: true };
  const guard = { ready: false };
  ctx.economy = {
    ...noopEconomy(),
    backpackCapacity: () => 10,
    spend: (n) => (calls.push(`spend:${n}`), coins.ok),
    clearBackpack: () => void calls.push('clearBackpack'),
    ...opts.economy,
  };
  ctx.pets = {
    ...noopPets(),
    guardReady: () => guard.ready,
    consumeGuard: () => {
      calls.push('consumeGuard');
      if (!guard.ready) return false;
      guard.ready = false;
      return true;
    },
    ...opts.pets,
  };
  ctx.ads = { ...noopAds(), rewardedVisible: (p) => (calls.push(`visible:${p}`), opts.adVisible ?? false) };
  ctx.input = createInput(ctx);
  ctx.mechanics = createMechanics(ctx);
  const hazard = createHazard(ctx);
  ctx.hazard = hazard;
  ctx.player = createPlayer(ctx);
  const st = ctx.state;
  st.sessionCount = 1;
  st.firstSessionPlayS = 301; // past the 5-minute grace
  st.backpack.count = 6;
  st.backpack.value = 100;
  const r: Rig = {
    ctx,
    world,
    hazard,
    rng,
    calls,
    log: [],
    guard,
    coins,
    step(n = 1) {
      for (let i = 0; i < n; i++) {
        ctx.clock.advance(DT);
        ctx.input.update();
        ctx.player.update(DT);
        ctx.mechanics.update(DT);
        ctx.hazard.update(DT);
      }
    },
  };
  const names: (keyof GameEvents)[] = ['rumble:start', 'rumble:escaped', 'cavein', 'cavein:resolved', 'toast'];
  for (const n of names) ctx.bus.on(n, (p) => r.log.push({ name: n, payload: { ...(p as Record<string, unknown>) } }));
  ctx.player.teleport(SPAWN_X, 40); // 41 m, Clay
  r.step(1);
  return r;
}

const named = (r: Rig, name: string) => r.log.filter((e) => e.name === name);
/** A dig-caused break next to the miner. */
function digBreak(r: Rig, x = SPAWN_X - 1): void {
  r.world.breakCell(x, r.ctx.player.y, 'dig');
}

describe('rumble eligibility (SPEC §6)', () => {
  it('only below 30 m with the backpack at least half full', () => {
    const r = rig();
    expect(r.hazard.rollChance()).toBeGreaterThan(0);
    r.ctx.state.backpack.count = 4;
    expect(r.hazard.rollChance()).toBe(0);
    r.ctx.state.backpack.count = 5;
    expect(r.hazard.rollChance()).toBeGreaterThan(0);
    r.ctx.player.teleport(SPAWN_X, 29); // 30 m: not "> 30"
    expect(r.hazard.rollChance()).toBe(0);
    r.ctx.player.teleport(SPAWN_X, 30); // 31 m
    expect(r.hazard.rollChance()).toBeGreaterThan(0);
  });

  it('chance = base x layer x fill/0.5 x (1 - supports)', () => {
    const r = rig({ economy: { rumbleReduction: () => 0.5 } });
    // Clay (layer mult 1), fill 0.6 -> base x 1 x 1.2 x 0.5
    const base = BALANCE.rumble.baseChancePerBreak;
    expect(r.hazard.rollChance()).toBeCloseTo(base * 1 * 1.2 * 0.5, 12);
    r.ctx.player.teleport(SPAWN_X, 400); // Crystal: mult 1.6
    r.ctx.state.backpack.count = 10;
    expect(r.hazard.rollChance()).toBeCloseTo(base * 1.6 * 2 * 0.5, 12);
  });

  it('never in the first 5 minutes of the first session', () => {
    const r = rig();
    r.ctx.state.firstSessionPlayS = 299;
    digBreak(r);
    expect(named(r, 'rumble:start').length).toBe(0);
    r.ctx.state.sessionCount = 2; // a later session: no grace
    digBreak(r, SPAWN_X + 1);
    expect(named(r, 'rumble:start').length).toBe(1);
  });

  it('only dig breaks roll, and the roll uses ctx.rng', () => {
    const r = rig();
    r.world.breakCell(SPAWN_X - 1, 40, 'chain');
    r.world.breakCell(SPAWN_X + 1, 40, 'blast');
    expect(named(r, 'rumble:start').length).toBe(0);
    r.rng.value = 0.99;
    digBreak(r, SPAWN_X - 2);
    expect(named(r, 'rumble:start').length).toBe(0);
    r.rng.value = 0;
    digBreak(r, SPAWN_X + 2);
    expect(named(r, 'rumble:start')[0].payload).toEqual({ warnS: 3 });
    expect(r.hazard.state).toBe('warning');
    expect(r.hazard.warnLeft()).toBe(3);
  });

  it('at most one rumble per 4 minutes (wall clock)', () => {
    const r = rig();
    digBreak(r);
    expect(r.ctx.state.cooldowns[COOLDOWN.lastRumbleAt]).toBe(r.ctx.clock.now());
    r.ctx.player.callLift(); // escape
    r.ctx.player.skipRide();
    r.ctx.player.teleport(SPAWN_X, 40);
    r.ctx.clock.wallMs += 239_000;
    digBreak(r, SPAWN_X + 1);
    expect(named(r, 'rumble:start').length).toBe(1);
    r.ctx.clock.wallMs += 1_000;
    digBreak(r, SPAWN_X + 2);
    expect(named(r, 'rumble:start').length).toBe(2);
  });
});

describe('rumble outcome (SPEC §6)', () => {
  it('calling the lift within 3 s escapes', () => {
    const r = rig();
    digBreak(r);
    r.step(170);
    expect(r.hazard.state).toBe('warning');
    expect(r.ctx.player.callLift()).toBe(true);
    expect(named(r, 'rumble:escaped').length).toBe(1);
    expect(r.hazard.state).toBe('none');
    expect(r.ctx.state.stats.rumblesEscaped).toBe(1);
    r.step(300);
    expect(named(r, 'cavein').length).toBe(0);
  });

  it('cave-in after 3 s: frozen at depth, revive offer recorded, pay 30% to keep', () => {
    const r = rig({ adVisible: true });
    digBreak(r);
    r.step(179);
    expect(r.hazard.state).toBe('warning');
    r.step(1);
    expect(r.hazard.state).toBe('caveIn');
    expect(named(r, 'cavein')[0].payload).toEqual({ backpackValue: 100, guard: false });
    expect(r.ctx.player.mode).toBe('frozen');
    expect(r.ctx.state.trip.reviveOffered).toBe(true);
    expect(r.calls).toContain('visible:keepBackpack');
    expect(r.ctx.state.stats.caveIns).toBe(1);
    expect(r.hazard.keepCost()).toBe(30);
    r.ctx.input.setVirtual('dig', true);
    r.step(120);
    expect(r.ctx.player.y).toBe(40);
    r.ctx.input.setVirtual('dig', false);
    r.hazard.resolveCaveIn('coins');
    expect(r.calls).toContain('spend:30');
    expect(r.calls).not.toContain('clearBackpack');
    expect(named(r, 'cavein:resolved')[0].payload).toEqual({ kept: true, via: 'coins' });
    expect(r.hazard.state).toBe('none');
    expect(r.ctx.player.mode).not.toBe('frozen');
    expect(r.ctx.player.depth()).toBe(41);
  });

  it('not enough coins keeps the panel open; let it go drops the backpack; ad keeps it', () => {
    const r = rig();
    r.hazard.forceRumble();
    r.step(180);
    expect(r.hazard.state).toBe('caveIn');
    expect(r.ctx.state.trip.reviveOffered).toBe(false); // ad button hidden -> no revive offered
    r.coins.ok = false;
    r.hazard.resolveCaveIn('coins');
    expect(r.hazard.state).toBe('caveIn');
    expect(named(r, 'toast')[0].payload).toMatchObject({ key: 'toast.notEnoughCoins' });
    r.hazard.resolveCaveIn('none');
    expect(r.calls).toContain('clearBackpack');
    expect(named(r, 'cavein:resolved')[0].payload).toEqual({ kept: false, via: 'none' });
    expect(r.ctx.player.depth()).toBe(41);

    r.hazard.forceRumble();
    r.step(180);
    r.hazard.resolveCaveIn('ad');
    expect(named(r, 'cavein:resolved')[1].payload).toEqual({ kept: true, via: 'ad' });
    expect(r.calls.filter((c) => c === 'clearBackpack').length).toBe(1);
    // Resolving twice does nothing.
    r.hazard.resolveCaveIn('none');
    expect(named(r, 'cavein:resolved').length).toBe(2);
  });

  it('a ready Guard pet absorbs one cave-in (no panel, no freeze), then the next one shows the panel', () => {
    const r = rig();
    r.guard.ready = true;
    r.hazard.forceRumble();
    r.step(180);
    expect(r.calls).toContain('consumeGuard');
    expect(named(r, 'cavein')[0].payload).toEqual({ backpackValue: 100, guard: true });
    expect(named(r, 'cavein:resolved')[0].payload).toEqual({ kept: true, via: 'guard' });
    expect(r.hazard.state).toBe('none');
    expect(r.ctx.player.mode).not.toBe('frozen');
    expect(r.calls).not.toContain('clearBackpack');
    r.hazard.forceRumble();
    r.step(180);
    expect(named(r, 'cavein')[1].payload).toEqual({ backpackValue: 100, guard: false });
    expect(r.hazard.state).toBe('caveIn');
  });
});
