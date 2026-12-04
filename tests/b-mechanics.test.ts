/**
 * Lane B: signature layer mechanics (SPEC §3.1, §20.2): worm boost timing, pot payout, fault-line
 * chains, gas blasts (3x3, clamped, shove), resonance combos, heat, Void float/drift, phasing.
 */
import { BALANCE } from '../src/config/balance';
import { describe, expect, it } from 'vitest';
import type { CellInfo } from '../src/core/contracts';
import type { Ctx } from '../src/core/context';
import type { GameEvents } from '../src/core/events';
import { DIG_MAX_X, DIG_MIN_X, isDiggable, layerOfRow } from '../src/core/field';
import { SPECIAL, type BreakCause } from '../src/core/ids';
import { phaseOffset } from '../src/core/phase';
import { FakeWorld, createTestCtx, defaultFakeGen, noopEconomy, type FakeGen } from '../src/core/testing';
import { createInput } from '../src/input/input';
import { createMechanics, type MechanicsImpl } from '../src/mechanics/mechanics';
import { potCoins } from '../src/mechanics/pots';
import { createPlayer } from '../src/player/controller';
import { createHazard } from '../src/player/hazard';

const DT = 1 / 60;

type Special = { special: number; ore?: number; faultId?: number; crystalColor?: number };

/** FakeWorld generator: plain rock + a table of specials keyed "x,y". */
function genWith(specials: Map<string, Special>): FakeGen {
  return (x: number, y: number, out: CellInfo) => {
    defaultFakeGen(x, y, out);
    const s = specials.get(`${x},${y}`);
    if (s && out.solid) {
      out.special = s.special as CellInfo['special'];
      out.ore = s.ore ?? -1;
      out.faultId = s.faultId ?? -1;
      out.crystalColor = s.crystalColor ?? -1;
    }
  };
}

interface Rig {
  ctx: Ctx & { clock: import('../src/core/time').TestClock };
  world: FakeWorld;
  mech: MechanicsImpl;
  log: { name: string; payload: unknown; step: number }[];
  steps: number;
  step(n?: number): void;
}

function rig(specials = new Map<string, Special>(), opts: { player?: boolean } = {}): Rig {
  const ctx = createTestCtx();
  const world = new FakeWorld(ctx.bus, genWith(specials));
  ctx.world = world;
  ctx.input = createInput(ctx);
  const mech = createMechanics(ctx);
  ctx.mechanics = mech;
  ctx.hazard = createHazard(ctx);
  if (opts.player) ctx.player = createPlayer(ctx);
  const r: Rig = {
    ctx,
    world,
    mech,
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
  };
  const names: (keyof GameEvents)[] = [
    'worm:boost', 'pot:burst', 'fault:chain', 'fault:ripple', 'gas:fuse', 'gas:blast', 'combo', 'combo:end',
    'heat:full', 'heat:cooled', 'void:float', 'phase:blocked', 'player:shoved', 'mechanic:first', 'ore:pulled',
  ];
  for (const n of names) ctx.bus.on(n, (p) => r.log.push({ name: n, payload: { ...(p as object) }, step: r.steps }));
  return r;
}

const events = (r: Rig, name: string) => r.log.filter((e) => e.name === name);
const breaksBy = (w: FakeWorld, cause: BreakCause) => w.breaks.filter((b) => b.cause === cause);

describe('Topsoil: Worm Boost', () => {
  it('gives +50% dig speed for exactly 5 s; re-trigger refreshes, no stacking', () => {
    const r = rig(new Map([['25,3', { special: SPECIAL.Worm }], ['24,3', { special: SPECIAL.Worm }]]));
    expect(r.mech.digSpeedMult()).toBe(1);
    r.world.breakCell(25, 3, 'dig');
    const ev = events(r, 'worm:boost');
    expect(ev.length).toBe(1);
    expect(ev[0].payload).toMatchObject({ x: 25, y: 3, durationS: 5 });
    expect(r.mech.digSpeedMult()).toBeCloseTo(1.5, 10);
    r.step(299);
    expect(r.mech.digSpeedMult()).toBeCloseTo(1.5, 10);
    expect(r.mech.wormBoostLeft()).toBeCloseTo(DT, 6);
    r.step(1); // exactly 5 s
    expect(r.mech.digSpeedMult()).toBe(1);
    expect(r.mech.wormBoostLeft()).toBe(0);

    // Refresh: break a second worm 3 s into a new boost -> 5 s from then, never 1.5 x 1.5.
    r.world.breakCell(24, 3, 'pet');
    expect(r.mech.digSpeedMult()).toBeCloseTo(1.5, 10);
    r.step(180);
    const s2 = new Map<string, Special>([['23,3', { special: SPECIAL.Worm }]]);
    r.world.gen = genWith(s2);
    r.world.breakCell(23, 3, 'chain');
    expect(r.mech.wormBoostLeft()).toBeCloseTo(5, 6);
    expect(r.mech.digSpeedMult()).toBeCloseTo(1.5, 10);
    r.step(300);
    expect(r.mech.digSpeedMult()).toBe(1);
  });

  it('ignores Wendy and debug breaks', () => {
    const r = rig(new Map([['25,3', { special: SPECIAL.Worm }], ['26,3', { special: SPECIAL.Worm }]]));
    r.world.breakCell(25, 3, 'wendy');
    r.world.breakCell(26, 3, 'debug');
    expect(events(r, 'worm:boost').length).toBe(0);
    expect(r.mech.digSpeedMult()).toBe(1);
  });
});

describe('Clay: buried pots', () => {
  it('pays ~10 ore of the layer as coins, no backpack space', () => {
    const r = rig(new Map([['25,30', { special: SPECIAL.Pot }]]));
    const coins: { amount: number; source: string; x?: number; y?: number }[] = [];
    let collected = 0;
    r.ctx.economy = {
      ...noopEconomy(),
      addCoins: (amount, source, x, y) => void coins.push({ amount, source, x, y }),
      collectOre: () => {
        collected++;
        return true;
      },
    };
    // Expected value of one Clay ore: weights [70,22,7,1] x base [1,5,20,100] x layer mult 3 = 12.6.
    const expected = Math.round(10 * ((70 * 1 + 22 * 5 + 7 * 20 + 1 * 100) / 100) * 3);
    expect(expected).toBe(126);
    expect(potCoins(r.ctx, layerOfRow(30), 30)).toBe(expected);
    r.world.breakCell(25, 30, 'dig');
    expect(coins).toEqual([{ amount: expected, source: 'pot', x: 25, y: 30 }]);
    expect(events(r, 'pot:burst')[0].payload).toEqual({ x: 25, y: 30, coins: expected });
    expect(collected).toBe(0);
    expect(r.ctx.state.backpack.count).toBe(0);
  });
});

describe('Stone: fault lines', () => {
  const line = [21, 80, 22, 80, 23, 80, 24, 80, 25, 80, 26, 80];
  function faultRig() {
    const sp = new Map<string, Special>();
    for (let i = 0; i < line.length; i += 2) sp.set(`${line[i]},${line[i + 1]}`, { special: SPECIAL.Fault, faultId: 7, ore: i === 8 ? 2 : -1 });
    const r = rig(sp);
    r.world.faultLines.set(7, line);
    return r;
  }

  it('breaking one block crumbles the whole line, rippling outward at 50 ms per block', () => {
    const r = faultRig();
    const broken: { x: number; y: number; cause: string; ore: number; step: number }[] = [];
    r.ctx.bus.on('block:broken', (c) => broken.push({ x: c.x, y: c.y, cause: c.cause, ore: c.ore, step: r.steps }));
    r.world.breakCell(23, 80, 'dig');
    expect(events(r, 'fault:chain').map((e) => e.payload)).toEqual([{ faultId: 7, cells: 5 }]);
    r.step(2);
    expect(breaksBy(r.world, 'chain').length).toBe(0); // 33 ms: nothing yet
    r.step(1); // 50 ms: the two neighbours
    expect(breaksBy(r.world, 'chain').map((b) => b.x).sort()).toEqual([22, 24]);
    r.step(3); // 100 ms
    expect(breaksBy(r.world, 'chain').map((b) => b.x).sort()).toEqual([21, 22, 24, 25]);
    r.step(3); // 150 ms
    expect(breaksBy(r.world, 'chain').map((b) => b.x).sort()).toEqual([21, 22, 24, 25, 26]);
    for (let i = 0; i < line.length; i += 2) expect(r.world.isDug(line[i], line[i + 1])).toBe(true);
    // Ripple order and spacing: k steps from the broken cell -> k x 3 fixed steps.
    const ripples = events(r, 'fault:ripple').map((e) => [(e.payload as { x: number }).x, (e.payload as { index: number }).index, e.step]);
    expect(ripples).toEqual([[22, 1, 3], [24, 1, 3], [21, 2, 6], [25, 2, 6], [26, 3, 9]]);
    // Ore on the line is collected through the normal 'block:broken' (cause chain).
    expect(broken.find((b) => b.x === 25)).toMatchObject({ cause: 'chain', ore: 2 });
    // Chain breaks never re-trigger the line.
    expect(events(r, 'fault:chain').length).toBe(1);
  });

  it('skips cells already dug and starts once even if dug again mid-ripple', () => {
    const r = faultRig();
    r.world.breakCell(25, 80, 'debug'); // already open
    r.world.breakCell(21, 80, 'dig');
    expect((events(r, 'fault:chain')[0].payload as { cells: number }).cells).toBe(4);
    r.step(3);
    r.world.breakCell(26, 80, 'dig'); // same line while rippling: no second chain
    expect(events(r, 'fault:chain').length).toBe(1);
    r.step(20);
    for (let i = 0; i < line.length; i += 2) expect(r.world.isDug(line[i], line[i + 1])).toBe(true);
  });
});

describe('Basalt: gas pockets', () => {
  it('1 s fuse, then clears exactly the 3x3 around it and shoves a nearby miner one cell sideways', () => {
    const sp = new Map<string, Special>([['25,200', { special: SPECIAL.Gas }]]);
    const r = rig(sp, { player: true });
    r.ctx.player.teleport(24, 200);
    r.world.breakCell(23, 200, 'debug'); // room to be shoved away from the blast
    r.step(1);
    expect(r.ctx.player.x).toBe(24);
    r.world.breakCell(25, 200, 'dig');
    expect(events(r, 'gas:fuse')[0].payload).toEqual({ x: 25, y: 200, fuseS: 1 });
    expect(r.mech.fuses.length).toBe(1);
    r.step(59);
    expect(events(r, 'gas:blast').length).toBe(0);
    expect(r.mech.fuses[0].t).toBeCloseTo(DT, 6);
    r.step(1);
    expect(events(r, 'gas:blast').length).toBe(1);
    expect(r.mech.fuses.length).toBe(0);
    const blasted = breaksBy(r.world, 'blast');
    // 3x3 minus the gas block itself (already broken) minus the miner's open cell (24,200).
    expect(blasted.length).toBe(7);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) expect(r.world.isDug(25 + dx, 200 + dy)).toBe(true);
    expect(r.world.isDug(23, 201)).toBe(false);
    expect(r.world.isDug(27, 200)).toBe(false);
    expect(r.world.isDug(25, 198)).toBe(false);
    expect(r.world.isDug(25, 202)).toBe(false);
    // Shoved away from the blast (left), never hurt.
    const shove = events(r, 'player:shoved');
    expect(shove.length).toBe(1);
    expect(shove[0].payload).toMatchObject({ fromX: 24, toX: 23 });
  });

  it('is clamped to the diggable area: never into rival lanes or the sky', () => {
    const sp = new Map<string, Special>([
      [`${DIG_MIN_X},200`, { special: SPECIAL.Gas }],
      [`${DIG_MAX_X},210`, { special: SPECIAL.Gas }],
      ['25,0', { special: SPECIAL.Gas }],
    ]);
    const r = rig(sp);
    r.world.breakCell(DIG_MIN_X, 200, 'dig');
    r.world.breakCell(DIG_MAX_X, 210, 'dig');
    r.world.breakCell(25, 0, 'dig');
    r.step(60);
    expect(events(r, 'gas:blast').length).toBe(3);
    const blasted = breaksBy(r.world, 'blast');
    for (const b of blasted) expect(isDiggable(b.x, b.y)).toBe(true);
    const cleared = events(r, 'gas:blast').map((e) => (e.payload as { cleared: number }).cleared);
    expect(cleared).toEqual([5, 5, 5]); // 2x3 at each wall edge, 3x2 at the top (minus the gas block)
    expect(blasted.some((b) => b.x < DIG_MIN_X || b.x > DIG_MAX_X || b.y < 0)).toBe(false);
  });

  it('chain-reacts into gas blocks caught in a blast', () => {
    const sp = new Map<string, Special>([['25,200', { special: SPECIAL.Gas }], ['26,201', { special: SPECIAL.Gas }]]);
    const r = rig(sp);
    r.world.breakCell(25, 200, 'dig');
    r.step(60);
    expect(events(r, 'gas:fuse').length).toBe(2);
    r.step(60);
    expect(events(r, 'gas:blast').length).toBe(2);
    expect(r.world.isDug(27, 202)).toBe(true);
  });
});

describe('Crystal Caverns: resonance combos', () => {
  it('steps x1..x5, caps at x5, resets after 4 s or on colour change', () => {
    const r = rig();
    const m = r.mech;
    const mults: number[] = [];
    for (let i = 0; i < 7; i++) {
      mults.push(m.onCrystalBroken(2));
      r.step(60);
    }
    expect(mults).toEqual([1, 2, 3, 4, 5, 5, 5]);
    expect(m.combo()).toMatchObject({ mult: 5, count: 7, color: 2 });
    // 4.0 s after the last crystal still counts...
    r.step(180);
    expect(m.onCrystalBroken(2)).toBe(5);
    // ...4 s + one step does not.
    r.step(241);
    expect(events(r, 'combo:end').map((e) => e.payload)).toEqual([{ mult: 5 }]);
    expect(m.combo()).toMatchObject({ mult: 1, count: 0, timeLeft: 0 });
    expect(m.onCrystalBroken(2)).toBe(1);
    expect(m.onCrystalBroken(2)).toBe(2);
    // Colour change resets (and ends the x2 combo).
    expect(m.onCrystalBroken(1)).toBe(1);
    expect(events(r, 'combo:end').length).toBe(2);
    expect(m.onCrystalBroken(1)).toBe(2);
    const combos = events(r, 'combo');
    expect(combos[combos.length - 1].payload).toEqual({ color: 1, mult: 2, step: 2 });
  });

  it('adds +2 lamp radius while standing next to a crystal cluster', () => {
    const sp = new Map<string, Special>([['26,401', { special: SPECIAL.Crystal, crystalColor: 0, ore: 1 }]]);
    const r = rig(sp, { player: true });
    r.ctx.player.teleport(25, 400);
    r.step(10);
    expect(r.mech.lampBonus()).toBe(2);
    r.ctx.player.teleport(22, 400);
    r.step(10);
    expect(r.mech.lampBonus()).toBe(0);
  });
});

describe('Magma: heat', () => {
  function heatRig() {
    const frost = { on: false };
    const base = genWith(new Map());
    const r = rig(new Map(), { player: true });
    r.world.gen = (x, y, out) => {
      base(x, y, out);
      if (frost.on && x === 27 && y === 700 && out.solid) out.special = SPECIAL.Frost;
    };
    r.ctx.player.teleport(25, 700);
    r.ctx.input.setVirtual('dig', true);
    return { r, frost };
  }

  it('fills while digging in Magma, halves dig speed at full, keeps it hot until cooled', () => {
    const { r } = heatRig();
    r.step(60);
    const G = BALANCE.mechanics.heat.gainPerDigS;
    expect(r.mech.heat01()).toBeCloseTo(G, 2);
    expect(events(r, 'mechanic:first').map((e) => (e.payload as { mechanic: string }).mechanic)).toContain('heat');
    r.step(Math.ceil((1 / G) * 60));
    expect(r.mech.heat01()).toBe(1);
    expect(r.mech.heatSlowed()).toBe(true);
    expect(r.mech.digSpeedMult()).toBe(0.5);
    expect(events(r, 'heat:full').length).toBe(1);
    // No passive cooling while staying in Magma away from frost.
    r.ctx.input.setVirtual('dig', false);
    r.step(120);
    expect(r.mech.heatSlowed()).toBe(true);
  });

  it('cooling suit / cooler pets slow the gain (economy.heatGainMult)', () => {
    const { r } = heatRig();
    r.ctx.economy = { ...noopEconomy(), heatGainMult: () => 0.5 };
    r.step(60);
    expect(r.mech.heat01()).toBeCloseTo(BALANCE.mechanics.heat.gainPerDigS * 0.5, 2);
  });

  it('a broken frost geode resets heat; standing near one drains it below the slow threshold', () => {
    const { r, frost } = heatRig();
    r.step(Math.ceil((1 / BALANCE.mechanics.heat.gainPerDigS) * 60) + 2);
    expect(r.mech.heatSlowed()).toBe(true);
    frost.on = true; // a geode two cells away: drains drainPerS against the dig gain
    r.step(60 * 4); // net -0.18/s: below the 0.35 threshold
    expect(r.mech.heatSlowed()).toBe(false);
    expect(r.mech.heat01()).toBeLessThan(0.5);
    // Breaking it resets to 0.
    r.world.breakCell(27, 700, 'dig');
    expect(r.mech.heat01()).toBe(0);
    expect(events(r, 'heat:cooled').some((e) => (e.payload as { by: string }).by === 'frost')).toBe(true);
  });

  it('drains at the surface', () => {
    const { r } = heatRig();
    r.step(Math.ceil((1 / BALANCE.mechanics.heat.gainPerDigS) * 60) + 2);
    expect(r.mech.internals.heat.raw()).toBe(1);
    r.ctx.input.setVirtual('dig', false);
    r.ctx.player.teleport(25, -1);
    r.step(30);
    expect(r.mech.internals.heat.raw()).toBeCloseTo(0.5, 2);
    expect(r.mech.heat01()).toBe(0); // the bar only shows in Magma
    r.step(31);
    expect(r.mech.internals.heat.raw()).toBe(0);
    expect(events(r, 'heat:cooled').map((e) => (e.payload as { by: string }).by)).toContain('surface');
  });
});

describe('The Void: low gravity', () => {
  function voidRig(extra = new Map<string, Special>()) {
    const r = rig(extra, { player: true });
    for (let y = 1005; y <= 1020; y++) r.world.breakCell(25, y, 'debug');
    r.ctx.player.teleport(25, 1020);
    r.step(1);
    return r;
  }

  it('hold up: floats one block every 0.5 s; release: falls at 30% speed', () => {
    const r = voidRig();
    expect(r.ctx.player.y).toBe(1020);
    r.ctx.input.setVirtual('up', true);
    r.step(29);
    expect(r.ctx.player.y).toBe(1020);
    expect(events(r, 'void:float').length).toBe(1);
    r.step(1); // 0.5 s
    expect(r.ctx.player.y).toBe(1019);
    r.step(90); // 2.0 s total
    expect(r.ctx.player.y).toBe(1016);
    expect(events(r, 'void:float').length).toBe(5); // the 5th float has just started
    expect(events(r, 'mechanic:first').map((e) => (e.payload as { mechanic: string }).mechanic)).toContain('void');
    // Release: one cell of fall takes 1 / (14 x 0.3) s = 14.3 steps.
    r.ctx.input.setVirtual('up', false);
    r.step(30); // finish the started float (0.5 s) -> 1015
    expect(r.ctx.player.y).toBe(1015);
    r.step(14);
    expect(r.ctx.player.y).toBe(1015);
    r.step(1);
    expect(r.ctx.player.y).toBe(1016);
  });

  it('a normal fall above the Void is 14 cells/s', () => {
    const r = rig(new Map(), { player: true });
    r.ctx.player.teleport(25, 100);
    for (let y = 101; y <= 110; y++) r.world.breakCell(25, y, 'debug');
    r.step(4);
    expect(r.ctx.player.y).toBe(100);
    r.step(1);
    expect(r.ctx.player.y).toBe(101);
  });

  it('ore drifts out of exposed blocks within 3 cells, nearest first, one every driftIntervalS', () => {
    const sp = new Map<string, Special>([
      ['27,1013', { special: SPECIAL.None, ore: 2 }], // 2.2 away, exposed (27,1012 open)
      ['25,1009', { special: SPECIAL.None, ore: 3 }], // 3 away, exposed (25,1010 open)
      ['29,1012', { special: SPECIAL.None, ore: 4 }], // 4 away, exposed: too far
      ['22,1012', { special: SPECIAL.None, ore: 1 }], // 3 away but buried
    ]);
    const r = rig(sp, { player: true });
    r.ctx.player.teleport(25, 1012); // floor (25,1013) is solid
    for (const x of [26, 27, 28]) r.world.breakCell(x, 1012, 'debug');
    r.world.breakCell(25, 1011, 'debug');
    r.world.breakCell(25, 1010, 'debug');
    const pulled = () => events(r, 'ore:pulled').map((e) => e.payload as { x: number; y: number; cause: string });
    r.step(35);
    expect(pulled().length).toBe(0);
    r.step(1); // 0.6 s
    expect(pulled()).toEqual([{ x: 27, y: 1013, rarity: 2, cause: 'void' }]);
    r.step(36);
    expect(pulled().map((p) => [p.x, p.y])).toEqual([[27, 1013], [25, 1009]]);
    r.step(36 * 4);
    expect(pulled().length).toBe(2); // the far and the buried ore stay put
    expect(r.ctx.player.y).toBe(1012);
    expect(r.world.isDug(27, 1013)).toBe(false); // the block stays, only its ore drifted
  });

  it('phase blocks are unbreakable while phased', () => {
    const sp = new Map<string, Special>([['25,1021', { special: SPECIAL.Phase }]]);
    const r = rig(sp, { player: true });
    r.ctx.economy = { ...noopEconomy(), digPower: () => BALANCE.layers[6].hp }; // Void HP at 1021 m -> 1 s
    r.world.breakCell(25, 1020, 'debug');
    r.ctx.player.teleport(25, 1020);
    r.step(1);
    const o = phaseOffset(r.world.seed, 25, 1021);
    // Phased while ((t / 3 + o) mod 1) < 1/3: start 0.01 into a phased window.
    const t0 = 3 * ((((1.01 - o) % 1) + 1) % 1);
    r.ctx.clock.gameS = t0 + 3 * 10;
    expect(r.mech.isPhased(25, 1021)).toBe(true);
    expect(r.mech.isPhased(25, 1022)).toBe(false); // plain rock never phases
    r.ctx.input.setVirtual('dig', true);
    r.step(50); // 0.83 s inside the 1 s window
    expect(r.world.isDug(25, 1021)).toBe(false);
    expect(r.ctx.player.digTarget?.progress ?? 0).toBe(0);
    expect(events(r, 'phase:blocked').length).toBe(1);
    // Window over: digging resumes and breaks it in 1 s.
    r.step(20);
    expect(r.mech.isPhased(25, 1021)).toBe(false);
    r.step(60);
    expect(r.world.isDug(25, 1021)).toBe(true);
  });
});

describe('mechanic first appearance', () => {
  it('fires when a mechanic block first comes within the lamp radius, once ever', () => {
    const sp = new Map<string, Special>([['25,4', { special: SPECIAL.Worm }]]);
    const r = rig(sp, { player: true });
    r.world.breakCell(25, 0, 'debug');
    r.ctx.player.teleport(25, 0); // distance 4 > lamp 3
    r.step(30);
    expect(events(r, 'mechanic:first').length).toBe(0);
    r.world.breakCell(25, 1, 'debug');
    r.step(30); // falls to row 1: distance 3
    expect(r.ctx.player.y).toBeGreaterThanOrEqual(1);
    const firsts = events(r, 'mechanic:first');
    expect(firsts.map((e) => e.payload)).toEqual([{ mechanic: 'worm' }]);
    expect(r.ctx.state.mechanicsSeen.worm).toBe(true);
    r.step(60);
    expect(events(r, 'mechanic:first').length).toBe(1);
  });
});
