/**
 * Lane B: player controller (SPEC §2, §3, §5, §13, §18, §20.2): break time and partial damage,
 * grid movement, pointer targeting, pickups, lift rides (cap, surface arrival sequence, ride down,
 * skip), depth/layer events, teleport, fixed-step determinism.
 */
import { describe, expect, it } from 'vitest';
import type { CellInfo, EconomyApi } from '../src/core/contracts';
import type { Ctx } from '../src/core/context';
import type { GameEvents } from '../src/core/events';
import { DIG_MAX_X, DIG_MIN_X, SPAWN_X, SURFACE_LAYOUT, SURFACE_Y } from '../src/core/field';
import { SPECIAL } from '../src/core/ids';
import { BALANCE } from '../src/config/balance';
import { hash01 } from '../src/core/rng';
import { FakeWorld, createTestCtx, defaultFakeGen, noopEconomy, noopRender, type FakeGen } from '../src/core/testing';
import type { TestClock } from '../src/core/time';
import { createInput, type InputImpl } from '../src/input/input';
import { createMechanics } from '../src/mechanics/mechanics';
import { createPlayer, type PlayerImpl } from '../src/player/controller';
import { createHazard } from '../src/player/hazard';
import { PLAYER_TUNING } from '../src/player/tuning';

const DT = 1 / 60;

interface Rig {
  ctx: Ctx & { clock: TestClock };
  world: FakeWorld;
  player: PlayerImpl;
  input: InputImpl;
  log: { name: string; payload: Record<string, unknown>; step: number }[];
  steps: number;
  step(n?: number): void;
  until(pred: () => boolean, max?: number): number;
  /** With `dom: true`: the fake window (keyboard) and canvas (touch) the input listens on. */
  win?: FakeTarget;
  canvas?: FakeTarget;
}

/** Minimal event target so tests can press real keys and touch the playfield (input.init). */
class FakeTarget {
  private readonly ls: { type: string; fn: (e: Event) => void }[] = [];
  addEventListener(type: string, fn: (e: Event) => void): void {
    this.ls.push({ type, fn });
  }
  removeEventListener(type: string, fn: (e: Event) => void): void {
    const i = this.ls.findIndex((l) => l.type === type && l.fn === fn);
    if (i >= 0) this.ls.splice(i, 1);
  }
  getBoundingClientRect(): { left: number; top: number } {
    return { left: 0, top: 0 };
  }
  fire(type: string, props: Record<string, unknown> = {}): void {
    const ev = { cancelable: true, ...props, preventDefault() {} };
    for (const l of this.ls.slice()) if (l.type === type) l.fn(ev as unknown as Event);
  }
}

const LOGGED: (keyof GameEvents)[] = [
  'block:hit', 'block:broken', 'depth:changed', 'depth:record', 'layer:entered', 'lift:called', 'lift:rideStart',
  'lift:rideSkipped', 'lift:arrived', 'surface:arrived', 'surface:left', 'player:digStart', 'player:shoved',
  'worm:boost', 'gas:blast', 'fault:chain', 'mechanic:first', 'void:float',
];

function rig(opts: { gen?: FakeGen; economy?: Partial<EconomyApi>; dom?: boolean } = {}): Rig {
  const ctx = createTestCtx();
  const world = new FakeWorld(ctx.bus, opts.gen ?? defaultFakeGen);
  ctx.world = world;
  ctx.economy = { ...noopEconomy(), ...opts.economy };
  const win = opts.dom ? new FakeTarget() : undefined;
  const canvas = opts.dom ? new FakeTarget() : undefined;
  const input = win ? createInput(ctx, { win, doc: new FakeTarget() }) : createInput(ctx);
  if (canvas) input.init(canvas as unknown as HTMLElement);
  ctx.input = input;
  ctx.mechanics = createMechanics(ctx);
  ctx.hazard = createHazard(ctx);
  const player = createPlayer(ctx);
  ctx.player = player;
  const r: Rig = {
    ctx,
    world,
    player,
    input,
    win,
    canvas,
    log: [],
    steps: 0,
    step(n = 1) {
      for (let i = 0; i < n; i++) {
        ctx.clock.advance(DT);
        r.steps++;
        ctx.input.update();
        ctx.player.update(DT);
        ctx.mechanics.update(DT);
        ctx.hazard.update(DT);
      }
    },
    until(pred, max = 20_000) {
      let n = 0;
      while (!pred() && n < max) {
        r.step(1);
        n++;
      }
      if (!pred()) throw new Error('condition never met');
      return n;
    },
  };
  for (const name of LOGGED) ctx.bus.on(name, (p) => r.log.push({ name, payload: { ...(p as Record<string, unknown>) }, step: r.steps }));
  return r;
}

const named = (r: Rig, name: string) => r.log.filter((e) => e.name === name);

describe('digging: break time and partial damage (SPEC §2)', () => {
  it('break time = hp / digPower: topsoil hp 1 at power 1 takes exactly 1 s', () => {
    const r = rig();
    r.input.setVirtual('dig', true);
    r.step(59);
    expect(r.world.isDug(SPAWN_X, 0)).toBe(false);
    expect(r.player.mode).toBe('dig');
    expect(r.player.digTarget).toMatchObject({ x: SPAWN_X, y: 0 });
    expect(r.player.digTarget!.progress).toBeCloseTo(59 / 60, 6);
    r.step(1);
    expect(r.world.isDug(SPAWN_X, 0)).toBe(true);
    expect(r.world.breaks[0]).toEqual({ x: SPAWN_X, y: 0, cause: 'dig' });
  });

  it('clay hp 3 at power 2 takes 1.5 s; worm boost makes it 1 s', () => {
    const r = rig({ economy: { digPower: () => 2 } });
    r.player.teleport(SPAWN_X, 29); // floor (25,30) is Clay
    r.input.setVirtual('dig', true);
    r.step(89);
    expect(r.world.isDug(SPAWN_X, 30)).toBe(false);
    r.step(1);
    expect(r.world.isDug(SPAWN_X, 30)).toBe(true);

    const w = rig({ economy: { digPower: () => 2 }, gen: withSpecial(24, 29, SPECIAL.Worm) });
    w.player.teleport(SPAWN_X, 29);
    w.world.breakCell(24, 29, 'pet'); // worm boost x1.5
    w.input.setVirtual('dig', true);
    w.step(59);
    expect(w.world.isDug(SPAWN_X, 30)).toBe(false);
    w.step(1);
    expect(w.world.isDug(SPAWN_X, 30)).toBe(true);
  });

  it('break time is floored at 0.08 s', () => {
    const r = rig({ economy: { digPower: () => 100 } }); // hp 1 / 100 = 0.01 s -> 0.08 s
    r.input.setVirtual('dig', true);
    r.step(4);
    expect(r.world.isDug(SPAWN_X, 0)).toBe(false);
    r.step(1); // 5 steps = 0.083 s >= 0.08
    expect(r.world.isDug(SPAWN_X, 0)).toBe(true);
    expect(r.player.internals.digger.breakTime(1)).toBe(0.08);
  });

  it('releasing keeps partial damage for 2 s, then it is gone', () => {
    const r = rig();
    r.player.teleport(SPAWN_X, 5);
    r.input.setVirtual('dig', true);
    r.step(30); // half of a 1 s block
    r.input.setVirtual('dig', false);
    r.step(100); // 1.67 s later
    expect(r.player.digTarget).toBeNull();
    expect(r.player.internals.digger.damageAt(SPAWN_X, 6)).toBeCloseTo(0.5, 6);
    r.input.setVirtual('dig', true);
    r.step(29);
    expect(r.world.isDug(SPAWN_X, 6)).toBe(false);
    r.step(1);
    expect(r.world.isDug(SPAWN_X, 6)).toBe(true);

    const e = rig();
    e.player.teleport(SPAWN_X, 5);
    e.input.setVirtual('dig', true);
    e.step(30);
    e.input.setVirtual('dig', false);
    e.step(140); // 2.33 s: expired
    expect(e.player.internals.digger.damageAt(SPAWN_X, 6)).toBe(0);
    e.input.setVirtual('dig', true);
    e.step(59);
    expect(e.world.isDug(SPAWN_X, 6)).toBe(false);
    e.step(1);
    expect(e.world.isDug(SPAWN_X, 6)).toBe(true);
  });

  it('Roadmap Phase 2 tool gate: a gated block takes gateMult x longer and dig:gated fires once per block', () => {
    const r = rig({ economy: { gateMult: () => 2 } });
    const gated: unknown[] = [];
    r.ctx.bus.on('dig:gated', (p) => gated.push({ ...p }));
    r.player.teleport(SPAWN_X, 5);
    r.input.setVirtual('dig', true);
    r.step(119); // a 1 s block at x2: not broken after 119 steps
    expect(r.world.isDug(SPAWN_X, 6)).toBe(false);
    r.step(1);
    expect(r.world.isDug(SPAWN_X, 6)).toBe(true);
    expect(gated.length).toBeGreaterThanOrEqual(1);
    expect(gated[0]).toMatchObject({ x: SPAWN_X, y: 6, mult: 2 });
    // One per target block: digging the next block adds exactly one more.
    const n = gated.length;
    r.until(() => r.world.isDug(SPAWN_X, 7));
    expect(gated.length).toBe(n + 1);

    const free = rig(); // noop economy: no gate
    const none: unknown[] = [];
    free.ctx.bus.on('dig:gated', (p) => none.push(p));
    free.player.teleport(SPAWN_X, 5);
    free.input.setVirtual('dig', true);
    free.step(60);
    expect(free.world.isDug(SPAWN_X, 6)).toBe(true);
    expect(none.length).toBe(0);
  });

  it('damaged() lists remembered partial damage until it expires or the block breaks (Roadmap Phase 1, CUT_CORNERS #5)', () => {
    const r = rig();
    const out = [0, 1, 2, 3].map(() => ({ x: 0, y: 0, progress: 0 }));
    r.player.teleport(SPAWN_X, 5);
    expect(r.player.damaged(out)).toBe(0);
    r.input.setVirtual('dig', true);
    r.step(30); // half of a 1 s block
    r.input.setVirtual('dig', false);
    r.step(60); // released 1 s ago: still remembered
    expect(r.player.digTarget).toBeNull();
    expect(r.player.damaged(out)).toBe(1);
    expect(out[0]).toMatchObject({ x: SPAWN_X, y: 6 });
    expect(out[0].progress).toBeCloseTo(0.5, 6);
    expect(r.player.damaged(out.slice(0, 0))).toBe(0); // never writes past the caller's array
    r.step(80); // 2.33 s: expired
    expect(r.player.damaged(out)).toBe(0);

    const b = rig();
    b.player.teleport(SPAWN_X, 5);
    b.input.setVirtual('dig', true);
    b.step(30);
    b.world.breakCell(SPAWN_X, 6, 'debug'); // broken under the miner (chain, blast)
    b.input.setVirtual('dig', false);
    expect(b.player.damaged(out)).toBe(0);
  });

  it('switching to another block keeps the first block\x27s damage', () => {
    const r = rig();
    r.player.teleport(SPAWN_X, 5);
    r.input.setVirtual('dig', true);
    r.step(30);
    r.input.setVirtual('dig', false);
    r.input.setVirtual('right', true); // dig sideways into (26,5)
    r.step(30);
    expect(r.player.digTarget).toMatchObject({ x: 26, y: 5 });
    r.input.setVirtual('right', false);
    r.input.setVirtual('dig', true);
    r.step(30);
    expect(r.world.isDug(SPAWN_X, 6)).toBe(true);
    expect(r.world.isDug(26, 5)).toBe(false);
  });

  it('emits block:hit on contact and every 0.15 s, with rising progress', () => {
    const r = rig();
    r.player.teleport(SPAWN_X, 5);
    r.input.setVirtual('dig', true);
    r.step(59);
    const hits = named(r, 'block:hit');
    expect(hits.length).toBe(7); // t = 0, .15, .30, .45, .60, .75, .90
    expect(hits[0].payload).toMatchObject({ x: SPAWN_X, y: 6, layer: 0, hp: 1 });
    for (let i = 1; i < hits.length; i++) expect(hits[i].payload.progress as number).toBeGreaterThan(hits[i - 1].payload.progress as number);
    expect(named(r, 'player:digStart').length).toBe(1);
  });

  it('walls have 2x hp and blocks outside the diggable area are never dug', () => {
    const r = rig();
    r.player.teleport(DIG_MAX_X, 5);
    r.input.setVirtual('dig', true);
    r.step(60);
    expect(r.world.isDug(DIG_MAX_X, 6)).toBe(false); // wall: hp 2
    r.step(60);
    expect(r.world.isDug(DIG_MAX_X, 6)).toBe(true);
    r.input.setVirtual('dig', false);
    r.input.setVirtual('right', true);
    r.step(300);
    expect(r.world.breaks.some((b) => b.x > DIG_MAX_X)).toBe(false);
    expect(r.player.x).toBe(DIG_MAX_X);
  });
});

function withSpecial(x: number, y: number, special: number, ore = -1): FakeGen {
  return (xx: number, yy: number, out: CellInfo) => {
    defaultFakeGen(xx, yy, out);
    if (xx === x && yy === y && out.solid) {
      out.special = special as CellInfo['special'];
      out.ore = ore;
    }
  };
}

describe('movement (SPEC §2)', () => {
  it('walks one cell per 1/6 s underground, 1/5 s on the surface, never into the sky above the lawn', () => {
    const r = rig();
    r.input.setVirtual('right', true);
    r.step(11);
    expect(r.player.x).toBe(SPAWN_X);
    r.step(1); // 12 steps at 5 cells/s
    expect(r.player.x).toBe(SPAWN_X + 1);
    expect(r.player.y).toBe(-1);
    r.input.setVirtual('right', false);

    const u = rig();
    u.player.teleport(SPAWN_X, 5);
    u.world.breakCell(SPAWN_X + 1, 5, 'debug');
    u.input.setVirtual('right', true);
    u.step(9);
    expect(u.player.x).toBe(SPAWN_X);
    expect(u.player.mode).toBe('walk');
    u.step(1); // 10 steps at 6 cells/s
    expect(u.player.x).toBe(SPAWN_X + 1);
  });

  it('the surface is solid lawn: walking over the hole does not drop you; dig-down does', () => {
    const r = rig();
    r.world.breakCell(SPAWN_X + 1, 0, 'debug');
    r.input.setVirtual('right', true);
    r.step(30);
    expect(r.player.y).toBe(-1);
    expect(r.player.x).toBeGreaterThan(SPAWN_X + 1);
    r.input.setVirtual('right', false);
    r.player.teleport(SPAWN_X + 1, -1);
    r.input.setVirtual('dig', true);
    r.step(6);
    expect(r.player.y).toBe(0);
    expect(named(r, 'surface:left').length).toBe(1);
  });

  it('interpolates smoothly between steps', () => {
    const r = rig();
    r.player.teleport(SPAWN_X, 5);
    r.world.breakCell(SPAWN_X + 1, 5, 'debug');
    r.input.setVirtual('right', true);
    r.step(5); // half way (6 cells/s)
    r.player.interpolate(0);
    const a = r.player.renderX;
    r.player.interpolate(1);
    const b = r.player.renderX;
    r.player.interpolate(0.5);
    expect(r.player.renderX).toBeCloseTo((a + b) / 2, 9);
    expect(b).toBeCloseTo(SPAWN_X + 0.5 + 0.5, 6);
    expect(r.player.renderY).toBeCloseTo(-(5 + 0.5), 9);
  });

  it('pointer: adjacent block is dug; far below digs down; same row far away walks toward it', () => {
    const target = { x: SPAWN_X - 1, y: 5 };
    const r = rig();
    r.ctx.render = { ...noopRender(), screenToCell: (_px, _py, out) => void ((out.x = target.x), (out.y = target.y)) };
    r.player.teleport(SPAWN_X, 5);
    r.input.internals.mouse.down(1, 100, 100, 0, 0);
    r.step(2);
    expect(r.player.digTarget).toMatchObject({ x: SPAWN_X - 1, y: 5 });
    expect(r.player.facing).toBe(-1);
    target.x = SPAWN_X + 1;
    target.y = 12; // far below, slightly right -> dig down
    r.step(2);
    expect(r.player.digTarget).toMatchObject({ x: SPAWN_X, y: 6 });
    // Same row, far right, open path -> walk.
    r.world.breakCell(SPAWN_X + 1, 5, 'debug');
    target.x = SPAWN_X + 3;
    target.y = 5;
    r.step(10);
    expect(r.player.x).toBe(SPAWN_X + 1);
    // Diagonal-above or straight above: nothing to do.
    target.x = SPAWN_X + 1;
    target.y = 2;
    r.step(5);
    expect(r.player.digTarget).toBeNull();
    r.input.internals.mouse.up();
  });

  it('collects pickups (Wendy castings) when entering their cell', () => {
    const got: number[] = [];
    const r = rig({ economy: { collectOre: (_x, _y, rarity) => (got.push(rarity), true) } });
    r.player.teleport(SPAWN_X, 5);
    r.world.breakCell(SPAWN_X + 1, 5, 'debug');
    r.world.addPickup(SPAWN_X + 1, 5, 2);
    r.input.setVirtual('right', true);
    r.step(10);
    expect(got).toEqual([2]);
    expect(r.world.takePickup(SPAWN_X + 1, 5)).toBe(-1);
  });
});

/** Dig straight down from the surface with a strong tool until standing at `row`. */
function digTo(r: Rig, row: number): void {
  r.input.setVirtual('dig', true);
  r.until(() => r.player.y === row && r.player.mode !== 'fall');
  r.input.setVirtual('dig', false);
  r.step(1);
}

describe('lift (SPEC §5)', () => {
  it('ride up: called → cage at the miner → ride → lift:arrived → auto-walk → surface:arrived', () => {
    const r = rig({ economy: { digPower: () => 100 } });
    digTo(r, 11); // 12 m
    expect(r.player.depth()).toBe(12);
    r.log.length = 0;
    r.input.setVirtual('lift', true);
    r.input.setVirtual('lift', false);
    r.step(1);
    expect(r.player.mode).toBe('lift');
    expect(r.player.lift.state).toBe('up');
    expect(r.ctx.state.player.returnY).toBe(11);
    expect(named(r, 'lift:called')[0].payload).toEqual({ fromDepth: 12 });
    expect(named(r, 'lift:rideStart')[0].payload).toEqual({ dir: 'up', durationS: 12 / 5, toRow: SURFACE_Y });
    // Frozen during the ride: input does nothing.
    r.input.setVirtual('left', true);
    r.step(143); // the ride starts moving on the step after the call
    expect(r.player.lift.state).toBe('up');
    expect(r.player.lift.remainingS).toBeGreaterThan(0);
    expect(r.player.depth()).toBeLessThan(12);
    r.step(1); // 144 ride steps = 2.4 s
    expect(r.player.lift.state).toBe('none');
    expect(r.player.atSurface).toBe(true);
    expect(r.player.mode).toBe('autoWalk');
    r.input.setVirtual('left', false);
    const steps = r.until(() => named(r, 'surface:arrived').length > 0);
    expect(steps).toBe(36); // 3 cells at 5 cells/s
    expect(r.player.x).toBe(SURFACE_LAYOUT.sellStandCol);
    expect(r.player.mode).toBe('idle');
    const order = r.log.filter((e) => e.name.startsWith('lift:') || e.name.startsWith('surface:')).map((e) => e.name);
    expect(order).toEqual(['lift:called', 'lift:rideStart', 'lift:arrived', 'surface:arrived']);
    expect(named(r, 'lift:arrived')[0].payload).toEqual({ where: 'surface', depth: 0 });
    expect(named(r, 'surface:arrived')[0].payload).toEqual({ depthGained: 12, oreValue: 0, finds: 0, maxDepth: 12 });
    expect(r.ctx.state.stats.trips).toBe(1);
    expect(r.ctx.state.player).toMatchObject({ x: SURFACE_LAYOUT.sellStandCol, y: -1 });
  });

  it('ride time up is capped at lift.maxRideS whatever the economy says (Roadmap Phase 2; SPEC §5 said 25)', () => {
    const r = rig({ economy: { rideSeconds: () => 60 } });
    r.player.teleport(SPAWN_X, 499);
    expect(r.player.callLift()).toBe(true);
    const cap = BALANCE.lift.maxRideS;
    expect(named(r, 'lift:rideStart')[0].payload).toEqual({ dir: 'up', durationS: cap, toRow: SURFACE_Y });
    r.step(cap * 60 - 1);
    expect(r.player.lift.state).toBe('up');
    r.step(1);
    expect(r.player.lift.state).toBe('none');
    expect(named(r, 'lift:arrived').length).toBe(1);

    const d = rig(); // noop economy: 500 m / 5 m/s = 100 s -> the cap
    d.player.teleport(SPAWN_X, 499);
    d.player.callLift();
    expect(d.player.lift.durationS).toBe(cap);
  });

  it('ride down returns to where the lift was called', () => {
    const r = rig({ economy: { digPower: () => 100 } });
    digTo(r, 11);
    r.player.callLift();
    r.until(() => named(r, 'surface:arrived').length > 0);
    r.log.length = 0;
    expect(r.player.rideDown()).toBe(true);
    expect(named(r, 'surface:left').length).toBe(1);
    expect(r.ctx.state.trip.startDepth).toBe(12);
    expect(r.player.mode).toBe('autoWalk'); // walks back to the shaft first
    r.until(() => r.player.lift.state === 'down');
    expect(r.player.x).toBe(SPAWN_X);
    // Roadmap Phase 2: down is twice as fast (noop economy: 12 m / (5 m/s x 2) = 1.2 s).
    expect(named(r, 'lift:rideStart')[0].payload).toEqual({ dir: 'down', durationS: 12 / 10, toRow: 11 });
    expect(r.player.atSurface).toBe(false);
    const n = r.until(() => r.player.lift.state === 'none');
    expect(n).toBe(72);
    expect(r.player).toMatchObject({ x: SPAWN_X, y: 11 });
    expect(named(r, 'lift:arrived')[0].payload).toEqual({ where: 'depth', depth: 12 });
  });

  it('ride down falls back to the deepest open cell of the column if the return point is solid', () => {
    const r = rig({ economy: { digPower: () => 100 } });
    digTo(r, 7);
    r.player.callLift();
    r.until(() => named(r, 'surface:arrived').length > 0);
    r.ctx.state.player.returnY = 50; // solid rock
    expect(r.player.rideDown()).toBe(true);
    r.until(() => named(r, 'lift:arrived').length === 2);
    expect(r.player.y).toBe(7);
    // Nothing open at all -> false (UI just closes the hub).
    const f = rig();
    f.ctx.state.player.returnY = 5;
    expect(f.player.rideDown()).toBe(false);
  });

  it('skip ride finishes instantly', () => {
    const r = rig();
    r.player.teleport(SPAWN_X, 199);
    r.player.callLift();
    r.step(10);
    r.player.skipRide();
    expect(r.player.lift.state).toBe('none');
    expect(r.player.atSurface).toBe(true);
    const names = r.log.map((e) => e.name).filter((n) => n.startsWith('lift:'));
    expect(names.slice(-2)).toEqual(['lift:rideSkipped', 'lift:arrived']);
    expect(named(r, 'lift:rideSkipped')[0].payload).toEqual({ dir: 'up' });
  });

  it('the lift key at the surface rides down; frozen miners cannot call the lift', () => {
    const r = rig({ economy: { digPower: () => 100 } });
    digTo(r, 5);
    r.player.setFrozen(true);
    r.input.setVirtual('lift', true);
    r.step(2);
    expect(r.player.lift.state).toBe('none');
    expect(r.player.mode).toBe('frozen');
    r.input.setVirtual('dig', true);
    r.step(30);
    expect(r.player.y).toBe(5);
    r.input.setVirtual('dig', false);
    r.player.setFrozen(false);
    r.input.setVirtual('lift', true);
    r.step(1);
    expect(r.player.lift.state).toBe('up');
    r.until(() => named(r, 'surface:arrived').length > 0);
    hubVisit(r); // the arrival hold ends when the hub closes
    r.input.setVirtual('lift', true);
    r.step(1);
    expect(r.player.mode).toBe('autoWalk');
    r.until(() => r.player.lift.state === 'none' && !r.player.atSurface && r.player.mode !== 'autoWalk');
    expect(r.player.y).toBe(5);
  });
});

/** The UI's hub opening and closing (src/ui/ui.ts emits these through its PanelStack). */
function hubVisit(r: Rig): void {
  r.ctx.bus.emit('ui:panel', { panel: 'hub', open: true });
  r.ctx.bus.emit('ui:panel', { panel: 'hub', open: false });
}

describe('arrival hold: lift arrival -> grade -> hub is protected (QA R1-04)', () => {
  it('dig held through the arrival never starts a new shaft, resets the trip or moves the return point', () => {
    const r = rig({ economy: { digPower: () => 100 } });
    digTo(r, 11);
    r.player.callLift();
    r.input.setVirtual('dig', true); // the player keeps Space down through the ride
    r.input.setVirtual('right', true);
    r.until(() => named(r, 'surface:arrived').length > 0);
    const trip = r.ctx.state.trip;
    const breaks = r.world.breaks.length;
    r.input.setVirtual('lift', true); // and mashes the lift key
    r.step(60 * 3); // grade stamp + hub delay
    expect(r.player.atSurface).toBe(true);
    expect(r.player.x).toBe(SURFACE_LAYOUT.sellStandCol);
    expect(r.player.mode).toBe('idle');
    expect(r.world.breaks.length).toBe(breaks); // no new shaft at the sell stand
    expect(r.ctx.state.trip).toBe(trip); // the sale's trip is intact
    expect(r.ctx.state.player).toMatchObject({ returnX: SPAWN_X, returnY: 11 });
    expect(named(r, 'surface:left').length).toBe(1); // only the original departure

    // The hub opens (gameplay pauses), then closes: control is back.
    r.ctx.bus.emit('ui:panel', { panel: 'hub', open: true });
    r.step(60 * 20); // even a long shop visit never times the hold out while the hub is open
    r.input.setVirtual('right', false);
    r.input.setVirtual('lift', false);
    expect(r.world.breaks.length).toBe(breaks);
    r.ctx.bus.emit('ui:panel', { panel: 'hub', open: false });
    r.step(10);
    // QA R2-03: the held dig is control again, and on the lawn it means Ride down (never a new
    // shaft at the sell stand).
    expect(r.player.mode).toBe('autoWalk');
    expect(r.world.breaks.length).toBe(breaks);
    expect(named(r, 'surface:left').length).toBe(2);
    r.until(() => named(r, 'lift:arrived').length === 2);
    expect(r.player).toMatchObject({ x: SPAWN_X, y: 11 });
  });

  it('Ride down from the hub ends the hold and goes back to the shaft the player came up from', () => {
    const r = rig({ economy: { digPower: () => 100 } });
    digTo(r, 9);
    r.player.callLift();
    r.until(() => named(r, 'surface:arrived').length > 0);
    r.ctx.bus.emit('ui:panel', { panel: 'hub', open: true });
    r.ctx.bus.emit('ui:panel', { panel: 'hub', open: false }); // Hub.rideDown closes first...
    expect(r.player.rideDown()).toBe(true); // ...then rides down
    r.until(() => named(r, 'lift:arrived').length === 2);
    expect(r.player).toMatchObject({ x: SPAWN_X, y: 9 });
  });

  it('without any hub (no UI), control comes back after the failsafe', () => {
    const r = rig({ economy: { digPower: () => 100 } });
    digTo(r, 5);
    r.player.callLift();
    r.until(() => named(r, 'surface:arrived').length > 0);
    const breaks = r.world.breaks.length;
    r.input.setVirtual('dig', true);
    r.step(Math.round(PLAYER_TUNING.arrivalHoldMaxS * 60) - 30);
    expect(r.world.breaks.length).toBe(breaks);
    expect(r.player.mode).toBe('idle');
    r.step(60);
    // Control is back: the held dig rides back down the shaft (QA R2-03), it does not dig the lawn.
    expect(['autoWalk', 'lift']).toContain(r.player.mode);
    expect(r.world.breaks.length).toBe(breaks);
  });

  it('Ride down goes to the deepest shaft, not a newer shallow one (SPEC §5 "deepest point")', () => {
    const r = rig({ economy: { digPower: () => 100 } });
    digTo(r, 30); // the real shaft: 31 m in column 25
    r.player.callLift();
    r.until(() => named(r, 'surface:arrived').length > 0);
    hubVisit(r);
    // A newer 4 m hole at the sell stand (the lawn no longer digs one, QA R2-03, so it is opened
    // directly) that the player rides up from.
    const col = SURFACE_LAYOUT.sellStandCol;
    expect(col).not.toBe(SPAWN_X);
    for (let y = 0; y <= 3; y++) r.world.breakCell(col, y, 'debug');
    r.player.teleport(col, 3);
    r.player.callLift();
    expect(r.ctx.state.player).toMatchObject({ returnX: col, returnY: 3 });
    r.until(() => named(r, 'surface:arrived').length === 2);
    hubVisit(r);
    expect(r.player.rideDown()).toBe(true);
    r.until(() => named(r, 'lift:arrived').length === 3);
    expect(r.player).toMatchObject({ x: SPAWN_X, y: 30 });
  });
});

describe('lawn dig after the hub (QA R2-03)', () => {
  /** A 12 m trip up the spawn column, sold, hub opened and closed with ✕: the miner stands at the sell stand. */
  function backOnLawn(): Rig {
    const r = rig({ economy: { digPower: () => 100 } });
    digTo(r, 11);
    r.player.callLift();
    r.until(() => named(r, 'surface:arrived').length > 0);
    hubVisit(r);
    expect(r.player.x).toBe(SURFACE_LAYOUT.sellStandCol);
    expect(r.player.atSurface).toBe(true);
    return r;
  }

  it('holding the dig key on the lawn rides back down to the deepest point instead of digging a new shaft', () => {
    const r = backOnLawn();
    const breaks = r.world.breaks.length;
    r.log.length = 0;
    r.input.setVirtual('dig', true);
    r.step(1);
    expect(r.player.mode).toBe('autoWalk'); // the hub's Ride down path: walk to the shaft first
    expect(named(r, 'surface:left').length).toBe(1);
    expect(r.ctx.state.trip.startDepth).toBe(12);
    r.until(() => named(r, 'lift:arrived').length === 1);
    expect(named(r, 'lift:rideStart')[0].payload).toEqual({ dir: 'down', durationS: 12 / 10, toRow: 11 }); // Roadmap Phase 2: down is twice as fast
    expect(r.player).toMatchObject({ x: SPAWN_X, y: 11 });
    // Not a single lawn block was dug on the way: no parallel shaft at the sell stand.
    expect(r.world.breaks.slice(breaks).every((b) => b.y > 11)).toBe(true);
    expect(r.world.isDug(SURFACE_LAYOUT.sellStandCol, 0)).toBe(false);
  });

  it('a click (pointer held) below the miner and the lift key do the same', () => {
    const p = backOnLawn();
    p.ctx.render = { ...noopRender(), screenToCell: (_px, _py, out) => void ((out.x = SURFACE_LAYOUT.sellStandCol), (out.y = 4)) };
    p.input.internals.mouse.down(1, 100, 100, 0, 0);
    p.step(2);
    expect(p.player.mode).toBe('autoWalk');
    p.input.internals.mouse.up();
    p.until(() => named(p, 'lift:arrived').length === 2);
    expect(p.player).toMatchObject({ x: SPAWN_X, y: 11 });
    expect(p.world.isDug(SURFACE_LAYOUT.sellStandCol, 0)).toBe(false);

    const k = backOnLawn();
    k.input.setVirtual('lift', true);
    k.step(1);
    expect(k.player.mode).toBe('autoWalk');
    k.until(() => named(k, 'lift:arrived').length === 2);
    expect(k.player).toMatchObject({ x: SPAWN_X, y: 11 });
  });

  it('standing over the shaft, dig drops straight back in; over a shallow side hole it still rides to the deepest point', () => {
    const r = backOnLawn();
    r.player.teleport(SPAWN_X, -1);
    r.input.setVirtual('dig', true);
    r.step(1);
    expect(r.player.mode).toBe('fall');
    expect(named(r, 'surface:left').length).toBe(2);
    r.until(() => r.player.y === 11 && r.player.mode !== 'fall');
    expect(r.ctx.state.trip.startDepth).toBe(12);

    const s = backOnLawn();
    s.world.breakCell(SPAWN_X + 1, 0, 'debug'); // a 1 m dent beside the lift
    s.player.teleport(SPAWN_X + 1, -1);
    s.input.setVirtual('dig', true);
    s.step(1);
    expect(s.player.mode).toBe('autoWalk');
    s.until(() => named(s, 'lift:arrived').length === 2);
    expect(s.player).toMatchObject({ x: SPAWN_X, y: 11 });
  });

  it('over a deep shaft, where falling would be slower than the lift, dig is the hub\x27s Ride down (review)', () => {
    const r = rig({ economy: { digPower: () => 100 } });
    const bottom = 399; // 400 m: a 28.6 s fall at 14 cells/s, a capped ride down (lift.maxRideDownS, Roadmap Phase 2)
    for (let y = 0; y <= bottom; y++) r.world.breakCell(SPAWN_X, y, 'debug');
    r.player.teleport(SPAWN_X, bottom);
    r.player.callLift();
    r.until(() => named(r, 'surface:arrived').length > 0);
    hubVisit(r);
    r.player.teleport(SPAWN_X, -1); // stand right over the shaft
    const breaks = r.world.breaks.length;
    r.log.length = 0;
    r.input.setVirtual('dig', true);
    r.step(1);
    expect(r.player.mode).toBe('lift');
    expect(named(r, 'lift:rideStart').map((e) => e.payload)).toEqual([{ dir: 'down', durationS: BALANCE.lift.maxRideDownS, toRow: bottom }]);
    r.until(() => named(r, 'lift:arrived').length === 1);
    expect(r.player).toMatchObject({ x: SPAWN_X, y: bottom });
    expect(r.ctx.state.trip.startDepth).toBe(bottom + 1);
    expect(r.world.breaks.slice(breaks).every((b) => b.y > bottom)).toBe(true);
  });

  it('with no return point (a fresh field, or after a rebirth) the lawn digs a new hole as before', () => {
    const f = rig();
    f.input.setVirtual('dig', true);
    f.until(() => f.player.y === 0);
    expect(f.world.breaks[0]).toEqual({ x: SPAWN_X, y: 0, cause: 'dig' });
    expect(named(f, 'lift:rideStart').length).toBe(0); // the first hole is dropped into, not ridden

    // Rebirth: the field is reset (no dug cells), the return point goes back to the lawn.
    const r = backOnLawn();
    r.world.reset(2);
    r.ctx.state.player.returnX = SPAWN_X;
    r.ctx.state.player.returnY = -1;
    r.player.teleport(SPAWN_X, -1);
    const breaks = r.world.breaks.length;
    r.input.setVirtual('dig', true);
    r.until(() => r.player.y === 0);
    expect(r.world.breaks[breaks]).toEqual({ x: SPAWN_X, y: 0, cause: 'dig' });
    expect(r.player.mode).not.toBe('autoWalk');
  });
});

describe('the first hole of a fresh lawn is always the spawn column (QA R3-01)', () => {
  const key = (r: Rig, type: 'keydown' | 'keyup', code: string) => r.win!.fire(type, { code, key: '' });
  /** Press a real key for `ms`, then let the step in progress finish. */
  function tap(r: Rig, code: string, ms: number): void {
    key(r, 'keydown', code);
    r.step(Math.round((ms / 1000) * 60));
    key(r, 'keyup', code);
    r.until(() => r.player.mode === 'idle');
  }
  /** Step until the miner is in the hole; returns the steps taken and every surface x on the way. */
  function untilInHole(r: Rig, max = 600): { steps: number; xs: number[] } {
    const xs: number[] = [r.player.x];
    let steps = 0;
    while (r.player.y < 0 && steps < max) {
      r.step(1);
      steps++;
      if (r.player.y < 0 && r.player.x !== xs[xs.length - 1]) xs.push(r.player.x);
    }
    expect(r.player.y, 'never got into the hole').toBe(0);
    return { steps, xs };
  }
  /** Direction changes along a path of x positions (0 or 1 is a walk; more is oscillation). */
  const turns = (xs: number[]) => {
    let n = 0;
    for (let i = 2; i < xs.length; i++) if (Math.sign(xs[i] - xs[i - 1]) !== Math.sign(xs[i - 1] - xs[i - 2])) n++;
    return n;
  };
  /** The first hole went down the spawn column only: no lawn cell off it was ever dug. */
  function holeAtSpawn(r: Rig): void {
    expect(r.world.breaks[0]).toEqual({ x: SPAWN_X, y: 0, cause: 'dig' });
    for (let x = DIG_MIN_X; x <= DIG_MAX_X; x++) if (x !== SPAWN_X) expect(r.world.isDug(x, 0), `lawn x ${x}`).toBe(false);
    expect(r.player.x).toBe(SPAWN_X);
  }

  it('D tapped on the lawn, then Space: walks back to the lift column and digs the first hole there', () => {
    const r = rig({ dom: true });
    tap(r, 'KeyD', 350); // the miner walks right
    const x0 = r.player.x;
    expect(x0).toBeGreaterThan(SPAWN_X);
    expect(r.world.breaks.length).toBe(0); // walking the lawn digs nothing
    key(r, 'keydown', 'Space');
    r.step(1);
    expect(r.player.mode).toBe('walk'); // his own walk to the dig spot (touch controls stay up)
    expect(r.player.atSurface).toBe(true);
    const { steps, xs } = untilInHole(r);
    // 2 cells at 5 cells/s + a 1 s topsoil block + the drop: bounded, one straight walk.
    expect(steps).toBeLessThan(Math.round(((x0 - SPAWN_X) / 5 + 1) * 60) + 15);
    expect(turns(xs)).toBe(0);
    holeAtSpawn(r);
    expect(named(r, 'lift:rideStart').length).toBe(0); // the first hole is dropped into, not ridden
    // Space held on: straight down the FTUE column.
    r.until(() => r.player.y === 6 && r.player.mode !== 'fall');
    expect(r.world.breaks.every((b) => b.x === SPAWN_X)).toBe(true);
    key(r, 'keyup', 'Space');
  });

  it('A tapped, then S (or ↓): the same from the left; a dig tap only walks him to the column', () => {
    const r = rig({ dom: true });
    tap(r, 'KeyA', 350);
    expect(r.player.x).toBeLessThan(SPAWN_X);
    key(r, 'keydown', 'KeyS');
    untilInHole(r);
    holeAtSpawn(r);
    key(r, 'keyup', 'KeyS');

    // A short tap of ↓ starts the walk (committed, like Ride down) but digs only while held.
    const t = rig({ dom: true });
    tap(t, 'KeyA', 350);
    key(t, 'keydown', 'ArrowDown');
    t.step(1);
    key(t, 'keyup', 'ArrowDown');
    t.until(() => t.player.mode === 'idle');
    expect(t.player.x).toBe(SPAWN_X);
    t.step(120);
    expect(t.world.breaks.length).toBe(0);
    expect(t.player.atSurface).toBe(true);
  });

  it('D held together with Space: no hole at the lawn edge and no back-and-forth, the hole is at the spawn column', () => {
    const r = rig({ dom: true });
    tap(r, 'KeyD', 350);
    key(r, 'keydown', 'KeyD');
    key(r, 'keydown', 'Space');
    const { xs } = untilInHole(r);
    expect(turns(xs)).toBe(0);
    holeAtSpawn(r);
    key(r, 'keyup', 'KeyD');
    key(r, 'keyup', 'Space');
  });

  it('a pointer held on the grass 2 cells right walks him there but never digs there; no oscillation', () => {
    const target = { x: SPAWN_X + 2, y: -1 };
    const r = rig();
    r.ctx.render = { ...noopRender(), screenToCell: (_px, _py, out) => void ((out.x = target.x), (out.y = target.y)) };
    r.input.internals.mouse.down(1, 100, 100, 0, 0);
    r.until(() => r.player.x === SPAWN_X + 2 && r.player.mode === 'idle');
    const xs: number[] = [];
    for (let i = 0; i < 300; i++) {
      r.step(1);
      xs.push(r.player.x);
    }
    expect(new Set(xs)).toEqual(new Set([SPAWN_X + 2])); // he stays where the pointer is
    expect(r.world.breaks.length).toBe(0);
    expect(r.player.mode).toBe('idle');
    // The player digs (Space, pointer still held): the first hole is at the spawn column.
    r.input.setVirtual('dig', true);
    const { xs: walk } = untilInHole(r);
    expect(turns(walk)).toBe(0);
    holeAtSpawn(r);
    r.input.internals.mouse.up();
    r.input.setVirtual('dig', false);
  });

  it('a pointer held below the grass beside him (or on the grass block 2 right) digs the first hole at the spawn column', () => {
    // Below the grass, under the miner who stands 2 cells right: dig intent.
    const below = { x: SPAWN_X + 2, y: 9 };
    const r = rig();
    r.ctx.render = { ...noopRender(), screenToCell: (_px, _py, out) => void ((out.x = below.x), (out.y = below.y)) };
    r.player.teleport(SPAWN_X + 2, -1);
    r.input.internals.mouse.down(1, 100, 100, 0, 0);
    const a = untilInHole(r);
    expect(turns(a.xs)).toBe(0);
    holeAtSpawn(r);
    // The still-held pointer keeps digging down the spawn column (2 right, far below = "down").
    r.until(() => r.player.y === 3 && r.player.mode !== 'fall');
    expect(r.world.breaks.every((b) => b.x === SPAWN_X)).toBe(true);
    r.input.internals.mouse.up();

    // The grass block itself 2 cells right (row 0) is below the grass: a dig at the column he
    // stands on (review: no step toward it first); the held pointer never re-targets him.
    const grass = { x: SPAWN_X + 2, y: 0 };
    const g = rig();
    g.ctx.render = { ...noopRender(), screenToCell: (_px, _py, out) => void ((out.x = grass.x), (out.y = grass.y)) };
    g.input.internals.mouse.down(1, 100, 100, 0, 0);
    const b = untilInHole(g, 400);
    expect(b.xs).toEqual([SPAWN_X]);
    expect(b.steps).toBeLessThan(200);
    holeAtSpawn(g);
    g.input.internals.mouse.up();
  });

  it('touch: ▶ held 400 ms, then a playfield hold (also with ▶ still held) digs at the spawn column', () => {
    const r = rig({ dom: true });
    r.input.setVirtual('right', true); // the ▶ button
    r.step(24);
    r.input.setVirtual('right', false);
    r.until(() => r.player.mode === 'idle');
    expect(r.player.x).toBeGreaterThanOrEqual(SPAWN_X + 2);
    r.canvas!.fire('touchstart', { changedTouches: [{ identifier: 7 }] }); // hold on the playfield
    r.step(1);
    expect(r.player.mode).toBe('walk'); // not 'autoWalk': the touch controls stay up
    untilInHole(r);
    holeAtSpawn(r);
    r.canvas!.fire('touchend', { changedTouches: [{ identifier: 7 }] });

    const t = rig({ dom: true });
    t.input.setVirtual('right', true);
    t.step(24);
    t.canvas!.fire('touchstart', { changedTouches: [{ identifier: 3 }] }); // second finger, ▶ still held
    const { xs } = untilInHole(t);
    expect(turns(xs)).toBeLessThanOrEqual(1);
    holeAtSpawn(t);
  });

  it('a fresh Field #2 lawn after a rebirth: a step, then dig, still starts at the spawn column', () => {
    const r = rig({ dom: true, economy: { digPower: () => 100 } });
    key(r, 'keydown', 'Space');
    r.until(() => r.player.y === 11 && r.player.mode !== 'fall');
    key(r, 'keyup', 'Space');
    r.player.callLift();
    r.until(() => named(r, 'surface:arrived').length > 0);
    hubVisit(r);
    // Rebirth (src/characters/cinematic.ts): new field, return point on the lawn, miner at the lift.
    r.world.reset(2);
    r.ctx.state.player.returnX = SPAWN_X;
    r.ctx.state.player.returnY = -1;
    r.player.teleport(SPAWN_X, -1);
    tap(r, 'KeyD', 550);
    expect(r.player.x).toBeGreaterThan(SPAWN_X + 1);
    const breaks = r.world.breaks.length;
    key(r, 'keydown', 'Space');
    untilInHole(r);
    expect(r.world.breaks[breaks]).toEqual({ x: SPAWN_X, y: 0, cause: 'dig' });
    for (let x = DIG_MIN_X; x <= DIG_MAX_X; x++) if (x !== SPAWN_X) expect(r.world.isDug(x, 0)).toBe(false);
    key(r, 'keyup', 'Space');
  });

  it('a reload on the lawn off the column (adopted state) keeps the rule; with a return point dig is Ride down as before', () => {
    const r = rig({ dom: true });
    r.ctx.state = { ...r.ctx.state, player: { x: SPAWN_X - 3, y: -1, returnX: SPAWN_X, returnY: -1 } };
    r.step(1);
    expect(r.player.x).toBe(SPAWN_X - 3);
    key(r, 'keydown', 'Space');
    untilInHole(r);
    holeAtSpawn(r);
    key(r, 'keyup', 'Space');

    // After the first hole exists (QA R2-03, unchanged): a step on the lawn then dig is Ride down.
    const s = rig({ dom: true, economy: { digPower: () => 100 } });
    key(s, 'keydown', 'Space');
    s.until(() => s.player.y === 11 && s.player.mode !== 'fall');
    key(s, 'keyup', 'Space');
    s.player.callLift();
    s.until(() => named(s, 'surface:arrived').length > 0);
    hubVisit(s);
    tap(s, 'KeyA', 350);
    const breaks = s.world.breaks.length;
    key(s, 'keydown', 'Space');
    s.step(1);
    expect(s.player.mode).toBe('autoWalk'); // the hub's Ride down path
    s.until(() => named(s, 'lift:arrived').length === 2);
    expect(s.player).toMatchObject({ x: SPAWN_X, y: 11 });
    expect(s.world.breaks.slice(breaks).every((b) => b.y > 11)).toBe(true);
    key(s, 'keyup', 'Space');
  });

  // Review of QA R3-01: a pointer below the grass is a dig wherever it points, so the miner never
  // walks off toward it first and then turns back to the column.
  it('a pointer held below the grass far to one side digs at the spawn column straight away (no walk toward it first)', () => {
    for (const target of [
      { x: SPAWN_X + 4, y: 1 },
      { x: SPAWN_X - 4, y: 0 },
      { x: DIG_MAX_X, y: 2 },
    ]) {
      const r = rig();
      r.ctx.render = { ...noopRender(), screenToCell: (_px, _py, out) => void ((out.x = target.x), (out.y = target.y)) };
      r.input.internals.mouse.down(1, 100, 100, 0, 0);
      const { xs } = untilInHole(r);
      expect(xs, JSON.stringify(target)).toEqual([SPAWN_X]); // he never left the column
      holeAtSpawn(r);
      r.input.internals.mouse.up();
    }
    // Off the column, the pointer below the grass on his far side: one straight walk to the column.
    const o = rig({ dom: true });
    tap(o, 'KeyD', 350);
    const x0 = o.player.x;
    expect(x0).toBeGreaterThan(SPAWN_X);
    const far = { x: DIG_MAX_X, y: 1 };
    o.ctx.render = { ...noopRender(), screenToCell: (_px, _py, out) => void ((out.x = far.x), (out.y = far.y)) };
    o.input.internals.mouse.down(1, 100, 100, 0, 0);
    const { xs } = untilInHole(o);
    expect(Math.max(...xs)).toBe(x0);
    expect(turns(xs)).toBe(0);
    holeAtSpawn(o);
    o.input.internals.mouse.up();
  });

  it('a new press on the miner himself off the column digs (at the spawn column); only a press that walked him there does not', () => {
    const r = rig({ dom: true });
    tap(r, 'KeyD', 350);
    const x0 = r.player.x;
    expect(x0).toBeGreaterThan(SPAWN_X);
    const on = { x: x0, y: -1 };
    r.ctx.render = { ...noopRender(), screenToCell: (_px, _py, out) => void ((out.x = on.x), (out.y = on.y)) };
    r.input.internals.mouse.down(1, 100, 100, 0, 0);
    const { xs } = untilInHole(r);
    expect(turns(xs)).toBe(0);
    holeAtSpawn(r);
    r.input.internals.mouse.up();

    // The press that walked him to the cell: he stays there; a release and a new press on him digs.
    const w = rig();
    const grass = { x: SPAWN_X + 2, y: -1 };
    w.ctx.render = { ...noopRender(), screenToCell: (_px, _py, out) => void ((out.x = grass.x), (out.y = grass.y)) };
    w.input.internals.mouse.down(1, 100, 100, 0, 0);
    w.until(() => w.player.x === SPAWN_X + 2 && w.player.mode === 'idle');
    w.step(120);
    expect(w.player.x).toBe(SPAWN_X + 2);
    expect(w.world.breaks.length).toBe(0);
    w.input.internals.mouse.up();
    w.step(1);
    w.input.internals.mouse.down(1, 100, 100, 0, 0);
    untilInHole(w);
    holeAtSpawn(w);
    w.input.internals.mouse.up();
  });
});

describe('depth tracking (SPEC §3)', () => {
  it('emits depth changes, new records and first layer entry', () => {
    const r = rig({ economy: { digPower: () => 100 } });
    digTo(r, 26);
    const st = r.ctx.state;
    expect(st.recordDepth).toBe(27);
    expect(st.fieldMaxDepth).toBe(27);
    expect(st.trip.maxDepth).toBe(27);
    expect(named(r, 'depth:record').length).toBe(27);
    expect(named(r, 'depth:record')[26].payload).toEqual({ depth: 27, previous: 26 });
    const layers = named(r, 'layer:entered').map((e) => e.payload);
    expect(layers).toEqual([{ layer: 0, first: false }, { layer: 1, first: true }]);
    expect(st.layersSeen[1]).toBe(true);
    const changes = named(r, 'depth:changed').map((e) => e.payload.depth);
    expect(changes.slice(0, 3)).toEqual([0, 1, 2]);
    // Ride up and back: no new record, Clay is no longer "first".
    r.player.callLift();
    r.until(() => named(r, 'surface:arrived').length > 0);
    r.player.rideDown();
    r.until(() => named(r, 'lift:arrived').length === 2);
    expect(named(r, 'depth:record').length).toBe(27);
    const last = named(r, 'layer:entered').pop()!;
    expect(last.payload).toEqual({ layer: 1, first: false });
  });

  it('teleport (debug setDepth) opens the cell, keeps a floor and sets depth records', () => {
    const r = rig();
    r.player.teleport(SPAWN_X, 119);
    expect(r.player).toMatchObject({ x: SPAWN_X, y: 119, atSurface: false, mode: 'idle' });
    expect(r.world.isDug(SPAWN_X, 119)).toBe(true);
    expect(r.world.isSolid(SPAWN_X, 120)).toBe(true);
    expect(r.world.breaks.every((b) => b.cause === 'debug')).toBe(true);
    const st = r.ctx.state;
    expect([st.recordDepth, st.fieldMaxDepth, st.trip.maxDepth]).toEqual([120, 120, 120]);
    expect(named(r, 'surface:left').length).toBe(1);
    expect(named(r, 'layer:entered').pop()!.payload).toEqual({ layer: 2, first: true });
    r.step(30);
    expect(r.player.y).toBe(119);
    // Back to the surface (rebirth path).
    r.player.teleport(SPAWN_X, -1);
    expect(r.player.atSurface).toBe(true);
    expect(r.ctx.state.player).toMatchObject({ x: SPAWN_X, y: -1 });
  });

  it('adopts a replaced/loaded state (never stuck in rock)', () => {
    const r = rig();
    const next = { ...r.ctx.state, player: { x: 23, y: 40, returnX: 23, returnY: 40 } };
    r.ctx.state = next;
    r.step(1);
    expect(r.player).toMatchObject({ x: 23, y: 40 });
    expect(r.world.isDug(23, 40)).toBe(true);
  });
});

describe('fixed-step determinism (SPEC §18)', () => {
  const gen: FakeGen = (x, y, out) => {
    defaultFakeGen(x, y, out);
    if (!out.solid || y < 1) return;
    const h = hash01(99, x, y, 1);
    if (h < 0.04) out.special = SPECIAL.Worm;
    else if (h < 0.06 && y > 3) out.special = SPECIAL.Gas;
    else if (h < 0.2) out.ore = (Math.floor(hash01(99, x, y, 2) * 3)) as CellInfo['ore'];
  };

  function session(): string {
    const r = rig({ gen, economy: { digPower: () => 6 } });
    const script: [number, () => void][] = [
      [0, () => r.input.setVirtual('dig', true)],
      [400, () => r.input.setVirtual('right', true)],
      [460, () => (r.input.setVirtual('right', false), r.input.setVirtual('left', true))],
      [560, () => r.input.setVirtual('left', false)],
      [900, () => r.input.setVirtual('dig', false)],
      [905, () => r.input.setVirtual('lift', true)],
      [1600, () => r.player.rideDown()],
      [2400, () => r.input.setVirtual('dig', true)],
    ];
    for (let s = 0; s < 3000; s++) {
      for (const [at, fn] of script) if (at === s) fn();
      r.step(1);
    }
    const st = r.ctx.state;
    return JSON.stringify({
      player: [r.player.x, r.player.y, r.player.mode, r.player.renderX, r.player.renderY],
      st: [st.player, st.recordDepth, st.trip, st.stats],
      breaks: r.world.breaks,
      log: r.log.map((e) => [e.name, e.step, e.payload]),
    });
  }

  it('same inputs → identical state and event log', () => {
    const a = session();
    const b = session();
    expect(a.length).toBeGreaterThan(1000);
    expect(a).toBe(b);
  });
});
