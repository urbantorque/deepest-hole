/**
 * Roadmap Phase 3, lane G: Field twists (src/content/twists.ts). The offers (stable per field, two
 * distinct, never 'none', neighbouring fields differ), the rebirth applying and clearing the pick
 * and its resets, and each twist's runtime effect where it applies: mutations (crystalRich,
 * goldVeins), the Crystal combo, fossilBeds eggs, potLuck pots, doubleWorms boosts and castings,
 * and secondWendy's twin pass (src/events/wendy.ts).
 */
import { describe, expect, it } from 'vitest';
import { BALANCE } from '../src/config/balance';
import { OFFERABLE_TWISTS, PAIR_COUNT, TWIST_FX, resolveTwist, twistFx, twistOffers, validTwist } from '../src/content/twists';
import type { GameEvents } from '../src/core/events';
import { PLAYER_X0, PLAYER_X1, SPAWN_X } from '../src/core/field';
import { LAYER, MUTATION, RARITY, SPECIAL, TWIST_IDS, type TwistId } from '../src/core/ids';
import { Rng } from '../src/core/rng';
import { KEEPSAKE_COUNT, STAMP_COUNT, createInitialState } from '../src/core/state';
import { FakeWorld, createTestCtx } from '../src/core/testing';
import { createEconomy } from '../src/economy/economy';
import { expectedMutationMult, rollMutation } from '../src/economy/mutations';
import { applyRebirthToState } from '../src/economy/rebirth';
import { WendyTwists } from '../src/events/wendy';
import { Pots, potCoins } from '../src/mechanics/pots';
import { WormBoost } from '../src/mechanics/worms';

const T = BALANCE.ladder.twists;
const NOW = 1_700_000_000_000;

/** An Rng whose draws come from a list (then 0.999...). */
function scripted(values: number[]): Rng {
  const r = new Rng(1);
  let i = 0;
  r.next = () => (i < values.length ? values[i++] : 0.9999);
  return r;
}

describe('twist offers', () => {
  it('Field #1 has no twist; from Field #2 two distinct real twists, stable across calls', () => {
    expect(twistOffers(1)).toEqual(['none', 'none']);
    expect(resolveTwist(1, 'goldVeins')).toBe('none');
    for (let f = 2; f < 60; f++) {
      const o = [...twistOffers(f)];
      expect(o[0]).not.toBe('none');
      expect(o[1]).not.toBe('none');
      expect(o[0]).not.toBe(o[1]);
      twistOffers(f + 7); // the cache moves on
      expect([...twistOffers(f)]).toEqual(o);
    }
  });

  it('neighbouring fields never get the same pair, and every pair comes round once per cycle', () => {
    const key = (f: number): string => [...twistOffers(f)].sort().join('+');
    for (let f = 2; f < 80; f++) expect(key(f + 1), `field ${f}`).not.toBe(key(f));
    const seen = new Set<string>();
    for (let f = 2; f < 2 + PAIR_COUNT; f++) seen.add(key(f));
    expect(seen.size).toBe(PAIR_COUNT);
    expect(PAIR_COUNT).toBe((OFFERABLE_TWISTS.length * (OFFERABLE_TWISTS.length - 1)) / 2);
  });

  it('every offerable twist has a name, an effect line and a table row; unknown ids read as none', async () => {
    const { en } = await import('../src/ui/i18n/en');
    for (const id of OFFERABLE_TWISTS) {
      expect(en['twist.' + id + '.name'], id).toBeTruthy();
      expect(en['twist.' + id + '.desc'], id).toBeTruthy();
      expect(TWIST_FX[id].id).toBe(id);
    }
    expect(OFFERABLE_TWISTS).not.toContain('none');
    expect(TWIST_IDS).toContain('none');
    expect(validTwist('lavaFloor')).toBe('none');
    expect(twistFx({ twist: 'lavaFloor' as TwistId })).toBe(TWIST_FX.none);
  });
});

describe('the rebirth applies the twist pick and resets the per-field Phase 3 state', () => {
  it('a valid pick applies and is cleared; no pick (or a stale one) means the first offer', () => {
    const s = createInitialState(NOW);
    const next = twistOffers(2);
    s.twistPick = next[1];
    applyRebirthToState(s, BALANCE);
    expect(s.fieldNumber).toBe(2);
    expect(s.twist).toBe(twistOffers(2)[1]);
    expect(s.twistPick).toBe('none');
    applyRebirthToState(s, BALANCE);
    expect(s.twist).toBe(twistOffers(3)[0]);
    // A pick that is not one of the new field's offers falls back to the first offer.
    const o4 = twistOffers(4);
    const stale = OFFERABLE_TWISTS.find((id) => id !== o4[0] && id !== o4[1]) as TwistId;
    s.twistPick = stale;
    applyRebirthToState(s, BALANCE);
    expect(s.twist).toBe(twistOffers(4)[0]);
  });

  it('clears snacks, the temple and the overflow; keeps orders, egg tokens, stamps and keepsakes', () => {
    const s = createInitialState(NOW);
    s.snacks = 4;
    s.templeSolved = true;
    s.backpack.extra = 3;
    s.backpack.count = 5;
    s.eggTokens = 2;
    s.stamps[3] = true;
    s.keepsakes[1] = true;
    s.orders.day = 20261130;
    s.orders.slots[0] = { def: 2, target: 3, progress: 1, claimed: false };
    s.stats.finales = 1;
    applyRebirthToState(s, BALANCE);
    expect(s.snacks).toBe(0);
    expect(s.templeSolved).toBe(false);
    expect(s.backpack.extra).toBe(0);
    expect(s.backpack.count).toBe(0);
    expect(s.eggTokens).toBe(2);
    expect(s.stamps[3]).toBe(true);
    expect(s.stamps).toHaveLength(STAMP_COUNT);
    expect(s.keepsakes[1]).toBe(true);
    expect(s.keepsakes).toHaveLength(KEEPSAKE_COUNT);
    expect(s.orders.day).toBe(20261130);
    expect(s.orders.slots[0]).toEqual({ def: 2, target: 3, progress: 1, claimed: false });
    expect(s.stats.finales).toBe(1);
  });
});

describe('crystalRich and goldVeins: mutations', () => {
  it('with no twist the rolls (and rng draws) are exactly as before', () => {
    const a = new Rng(99);
    const b = new Rng(99);
    for (let i = 0; i < 5000; i++) expect(rollMutation(BALANCE, a, i % 7 === 0)).toBe(rollMutation(BALANCE, b, i % 7 === 0, TWIST_FX.none));
    expect(a.state).toBe(b.state);
  });

  it('crystalRich: a Crystal mutation on its share of ore, anywhere; goldVeins: Golden four times as often', () => {
    const N = 200_000;
    const count = (twist: TwistId): number[] => {
      const rng = new Rng(7);
      const c = [0, 0, 0, 0];
      for (let i = 0; i < N; i++) c[rollMutation(BALANCE, rng, false, TWIST_FX[twist])]++;
      return c;
    };
    const none = count('none');
    const crystal = count('crystalRich');
    const gold = count('goldVeins');
    expect(none[MUTATION.Crystal]).toBe(0);
    expect(crystal[MUTATION.Crystal] / N).toBeCloseTo(T.crystalRich.crystalShare * (1 - 0.011), 2);
    expect(gold[MUTATION.Golden] / N).toBeCloseTo(BALANCE.mutations.golden.chance * T.goldVeins.goldenChanceMult, 2);
    expect(none[MUTATION.Golden] / N).toBeCloseTo(BALANCE.mutations.golden.chance, 2);
    // Income: each one a modest bump on the average ore (sim / rate model).
    const base = expectedMutationMult(BALANCE, false);
    for (const id of ['crystalRich', 'goldVeins'] as const) {
      const m = expectedMutationMult(BALANCE, false, TWIST_FX[id]) / base;
      expect(m, id).toBeGreaterThan(1.04);
      expect(m, id).toBeLessThan(1.15);
    }
  });

  it('goldVeins: a Golden ore is worth goldenMult in the economy', () => {
    const value = (twist: TwistId): number => {
      const ctx = createTestCtx();
      ctx.state.twist = twist;
      // Draw: 0.02 is Golden under goldVeins (below 0.001 + 0.04) and nothing otherwise (above 0.011).
      (ctx as { rng: Rng }).rng = scripted([0.02]);
      const eco = createEconomy(ctx);
      ctx.economy = eco;
      let v = -1;
      let m = -1;
      ctx.bus.on('ore:collected', (p) => {
        v = p.value;
        m = p.mutation;
      });
      eco.collectOre(SPAWN_X, 30, RARITY.Rare, LAYER.Clay);
      return m === MUTATION.Golden ? v : -v;
    };
    const plain = -value('none');
    const golden = value('goldVeins');
    expect(golden).toBe(plain * T.goldVeins.goldenMult);
  });

  it('crystalRich: a Crystal combo pays 1 + (m - 1) x comboBoost', () => {
    const value = (twist: TwistId): number => {
      const ctx = createTestCtx();
      ctx.state.twist = twist;
      (ctx as { rng: Rng }).rng = scripted([0.5, 0.9]); // no mutation, no crystal share
      ctx.mechanics.onCrystalBroken = () => 3;
      ctx.economy = createEconomy(ctx);
      let v = 0;
      ctx.bus.on('ore:collected', (p) => void (v = p.value));
      ctx.bus.emit('block:broken', {
        x: SPAWN_X, y: 400, layer: LAYER.Crystal, wall: false, special: SPECIAL.Crystal, ore: RARITY.Common, crystalColor: 1,
        faultId: -1, findId: -1, fossilSet: -1, fossilPiece: -1, roomId: -1, cause: 'dig',
      });
      return v;
    };
    const plain = value('none');
    const rich = value('crystalRich');
    expect(rich / plain).toBeCloseTo((1 + 2 * T.crystalRich.comboBoost) / 3, 1);
  });
});

function brokenPlain(x: number, y: number, layer: number, cause: GameEvents['block:broken']['cause'] = 'dig'): GameEvents['block:broken'] {
  return { x, y, layer: layer as 0, wall: false, special: SPECIAL.None, ore: -1, crystalColor: -1, faultId: -1, findId: -1, fossilSet: -1, fossilPiece: -1, roomId: -1, cause };
}

describe('fossilBeds: Fossil eggs from plain dig breaks', () => {
  it('a lucky plain dig break turns up a Fossil egg (egg:found), at most once per minGapS', () => {
    const ctx = createTestCtx();
    ctx.state.twist = 'fossilBeds';
    (ctx as { rng: Rng }).rng = scripted([0, 0, 0, 0, 0, 0]);
    ctx.economy = createEconomy(ctx);
    const found: string[] = [];
    ctx.bus.on('egg:found', (p) => found.push(p.kind));
    ctx.bus.emit('block:broken', brokenPlain(SPAWN_X, 100, LAYER.Stone));
    expect(found).toEqual(['fossil']);
    expect(ctx.state.eggs.map((e) => e.kind)).toEqual(['fossil']);
    ctx.bus.emit('block:broken', brokenPlain(SPAWN_X, 101, LAYER.Stone)); // inside the gap
    expect(found.length).toBe(1);
    ctx.clock.advance(T.fossilBeds.minGapS + 1);
    ctx.bus.emit('block:broken', brokenPlain(SPAWN_X, 102, LAYER.Stone, 'pet')); // not a dig
    expect(found.length).toBe(1);
    ctx.bus.emit('block:broken', brokenPlain(SPAWN_X, 103, LAYER.Stone));
    expect(found.length).toBe(2);
  });

  it('no twist: plain breaks never make eggs (and draw nothing from the rng)', () => {
    const ctx = createTestCtx();
    (ctx as { rng: Rng }).rng = new Rng(5);
    const s0 = ctx.rng.state;
    ctx.economy = createEconomy(ctx);
    for (let i = 0; i < 50; i++) ctx.bus.emit('block:broken', brokenPlain(SPAWN_X, 100 + i, LAYER.Stone));
    expect(ctx.state.eggs.length).toBe(0);
    expect(ctx.rng.state).toBe(s0);
  });

  it('rate: about one egg per 1 / eggChance plain dig breaks (minus the gap)', () => {
    const ctx = createTestCtx();
    ctx.state.twist = 'fossilBeds';
    ctx.economy = createEconomy(ctx);
    const N = 20_000;
    for (let i = 0; i < N; i++) {
      ctx.clock.advance(0.5); // ~2 blocks a second: the gap rarely binds
      ctx.bus.emit('block:broken', brokenPlain(SPAWN_X, 100, LAYER.Stone));
    }
    const per = N / ctx.state.eggs.length;
    expect(per).toBeGreaterThan(1 / T.fossilBeds.eggChance * 0.7);
    expect(per).toBeLessThan(1 / T.fossilBeds.eggChance * 1.6);
  });
});

describe('potLuck: pots pay more; stray pots below Clay', () => {
  it('pots pay potMult', () => {
    const ctx = createTestCtx();
    const plain = potCoins(ctx, LAYER.Clay, 40);
    ctx.state.twist = 'potLuck';
    expect(potCoins(ctx, LAYER.Clay, 40)).toBe(Math.round(plain * T.potLuck.potMult));
  });

  it('a plain dig break below Clay can burst like a stray pot; never in Clay or with no twist', () => {
    const ctx = createTestCtx();
    (ctx as { rng: Rng }).rng = scripted([0, 0, 0]);
    const coins: string[] = [];
    ctx.economy.addCoins = (_a, source) => void coins.push(source);
    new Pots(ctx);
    const bursts: number[] = [];
    ctx.bus.on('pot:burst', (p) => bursts.push(p.coins));
    ctx.bus.emit('block:broken', brokenPlain(SPAWN_X, 100, LAYER.Stone));
    expect(bursts.length).toBe(0); // no twist
    ctx.state.twist = 'potLuck';
    ctx.bus.emit('block:broken', brokenPlain(SPAWN_X, 40, LAYER.Clay));
    expect(bursts.length).toBe(0); // Clay has real pots
    ctx.bus.emit('block:broken', brokenPlain(SPAWN_X, 100, LAYER.Stone));
    expect(bursts.length).toBe(1);
    expect(coins).toEqual(['pot']);
  });
});

describe('doubleWorms: longer boosts, worm castings, Wendy casts in every column', () => {
  it('a worm boost lasts boostMult times as long and leaves a casting in its cell', () => {
    const ctx = createTestCtx();
    const w = new WormBoost(ctx);
    w.trigger(SPAWN_X, 3);
    expect(w.left()).toBeCloseTo(BALANCE.mechanics.worm.durationS, 5);
    expect(ctx.world.takePickup(SPAWN_X, 3)).toBe(-1);
    ctx.state.twist = 'doubleWorms';
    let dur = 0;
    ctx.bus.on('worm:boost', (p) => void (dur = p.durationS));
    w.trigger(SPAWN_X, 4);
    expect(dur).toBeCloseTo(BALANCE.mechanics.worm.durationS * T.doubleWorms.boostMult, 5);
    expect(w.left()).toBeCloseTo(dur, 5);
    expect(ctx.world.takePickup(SPAWN_X, 4)).toBe(T.doubleWorms.castingRarity);
  });

  it('during a Wendy pass, castings land in the lane columns she skips as her head passes', () => {
    const ctx = createTestCtx();
    const world = new FakeWorld(ctx.bus, (x, y, out) => {
      out.solid = !(y === 60 || y === 61); // her tunnel is open
    });
    ctx.world = world;
    ctx.state.twist = 'doubleWorms';
    const view = { y: 60, t: 0, durationS: 8, headX: -6 };
    ctx.events.wendy = () => (view.t < 1 ? view : null);
    const tw = new WendyTwists(ctx);
    for (let x = -6; x <= 64; x += 0.5) {
      view.headX = x;
      view.t = (x + 6) / 70;
      tw.update(1 / 60);
    }
    for (let x = PLAYER_X0; x <= PLAYER_X1; x++) {
      const own = (x - PLAYER_X0) % BALANCE.events.wendyCastingStep === 0;
      expect(world.takePickup(x, 61), `x ${x}`).toBe(own ? -1 : RARITY.Rare);
    }
  });
});

describe('secondWendy: her twin passes on Gold Rush and Crystal Rain', () => {
  function sisterRig(kind: 'goldRush' | 'crystalRain' | 'wormMigration', twist: TwistId = 'secondWendy') {
    const ctx = createTestCtx();
    ctx.state.twist = twist;
    ctx.player.teleport(SPAWN_X, 100);
    const live = { kind, endsAt: NOW + 60_000 };
    ctx.events.active = () => live;
    const log: string[] = [];
    ctx.bus.on('twist:sister', (p) => log.push('sister:' + p.y));
    ctx.bus.on('wendy:start', (p) => log.push('start:' + p.y));
    ctx.bus.on('wendy:end', (p) => log.push('end:' + p.cleared));
    const tw = new WendyTwists(ctx);
    return { ctx, tw, log, live };
  }

  it('starts once per live event, 5..15 rows below the settled miner, clears real cells and ends', () => {
    const r = sisterRig('goldRush');
    r.tw.update(1 / 60);
    expect(r.log.length).toBe(2);
    const y = Number(r.log[0].split(':')[1]);
    expect(r.log[1]).toBe('start:' + y);
    const [lo, hi] = BALANCE.events.wendyDepthOffset;
    expect(y - 100).toBeGreaterThanOrEqual(lo);
    expect(y - 100).toBeLessThanOrEqual(hi);
    expect(r.tw.sisterView()).not.toBeNull();
    for (let i = 0; i < 60 * (BALANCE.events.wendyDurationS + 1); i++) r.tw.update(1 / 60);
    expect(r.tw.sisterView()).toBeNull();
    expect(r.log[2]).toMatch(/^end:\d+/);
    expect(Number(r.log[2].split(':')[1])).toBeGreaterThan(0);
    const breaks = (r.ctx.world as FakeWorld).breaks;
    expect(breaks.length).toBeGreaterThan(0);
    expect(breaks.every((b) => b.cause === 'wendy' && (b.y === y || b.y === y + 1))).toBe(true);
    // Same live event: no second pass.
    for (let i = 0; i < 120; i++) r.tw.update(1 / 60);
    expect(r.log.length).toBe(3);
    // The next live event brings her again.
    r.live.endsAt += 300_000;
    r.tw.update(1 / 60);
    expect(r.log.length).toBe(5);
  });

  it('never on Worm Migration (that is Wendy), never without the twist, never on the lawn or while paused', () => {
    const a = sisterRig('wormMigration');
    a.tw.update(1 / 60);
    expect(a.log).toEqual([]);
    const b = sisterRig('crystalRain', 'goldVeins');
    b.tw.update(1 / 60);
    expect(b.log).toEqual([]);
    const c = sisterRig('crystalRain');
    c.ctx.player.teleport(SPAWN_X, -1);
    c.tw.update(1 / 60);
    expect(c.log).toEqual([]);
    c.ctx.player.teleport(SPAWN_X, 100);
    c.ctx.flags.paused = true;
    c.tw.update(1 / 60);
    expect(c.log).toEqual([]);
    c.ctx.flags.paused = false;
    c.tw.update(1 / 60);
    expect(c.log.length).toBe(2);
  });

  it('a new field cancels her pass (wendy:end)', () => {
    const r = sisterRig('goldRush');
    r.tw.update(1 / 60);
    expect(r.tw.sisterView()).not.toBeNull();
    r.ctx.world.reset(2);
    expect(r.tw.sisterView()).toBeNull();
    expect(r.log[r.log.length - 1]).toMatch(/^end:/);
  });
});
