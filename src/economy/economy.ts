/**
 * Lane C. EconomyApi: ores, mutations, backpack, selling, upgrades, shop, offline, rebirth maths
 * (SPEC §4, §7 offline, §12 effect, §16 2x Ore). Contract: src/core/contracts.ts EconomyApi.
 *
 * Listens:
 *  - 'block:broken' (causes dig/chain/blast/pet/fever; never wendy/debug): ore -> collectOre; Crystal
 *    specials call mechanics.onCrystalBroken(color) exactly once and pass its multiplier; FossilEgg
 *    -> state.eggs + 'egg:found'.
 *  - 'ore:pulled' (Void drift, Magnet pets) -> collectOre.
 *  - 'offline:collected' -> adds the (already doubled) coins once, source 'offline'.
 *  - 'reward:granted' {oreBoost} -> startOreBoost() (idempotent, so UI may also call it).
 *  - 'surface:arrived' (Roadmap Phase 8) -> sellAll(): ore sells on arrival at the sell stand.
 * Emits: ore:collected, ore:lost, backpack:full, coins:changed, sell, purchase, oreBoost:changed,
 *  egg:found, happytime{mythic}.
 * Roadmap Phase 3 (lane G) Field twists, read through twistFx(state) (src/content/twists.ts):
 *  - collectOre rolls mutations under the twist (goldVeins, crystalRich) and pays a goldVeins Golden
 *    ore its goldenMult (through the extra multiplier, so ores.ts stays twist-free);
 *  - a Crystal combo pays 1 + (m - 1) x comboBoost (crystalRich);
 *  - fossilBeds: a plain dig break (no ore, no special) turns up a Fossil egg with fossilEggChance, at
 *    most once per fossilEggGapS of game time ('egg:found', like a generated Fossil egg).
 * Roadmap Phase 7 Dig Fever (ctx.fever, src/fever): while it burns, collectOre multiplies the value by
 *  fever.oreMult(). With BALANCE.fever.freeOre (off by default) the ore also takes no backpack or
 *  overflow room and is never lost ('ore:collected'.fever).
 * Hot path (collectOre) is allocation-free: payload objects are reused (listeners copy).
 */
import type { Ctx } from '../core/context';
import type { EconomyApi, ShopItemView } from '../core/contracts';
import type { CoinSource, GameEvents } from '../core/events';
import { layerOfRow, rowOfDepth } from '../core/field';
import { twistFx } from '../content/twists';
import { MUTATION, RARITY, SPECIAL, type LayerId, type MutationId, type RarityId, type UpgradeKind } from '../core/ids';
import { COOLDOWN } from '../core/state';
import { offlineCapSeconds, offlineCoins } from './offline';
import { luckBump, oreValue } from './ores';
import { MAX_REACH, newRateResult, tripRate, type RateInputs } from './rate';
import { applyRebirthToState, permanentMultOf } from './rebirth';
import { goldenMultOf, rollMutation } from './mutations';
import { SHOP_KINDS, applyPurchase, fillShopItem, newShopItemView, nextCost, type ShopKind } from './shop';
import { toolPower, upgradeValue } from './upgrades';
import { gateMultFor, overflowCapacityFor, rideSecondsFor } from './rhythm';
import { haulerCapacity } from '../pets/abilities';

export function createEconomy(ctx: Ctx): EconomyApi {
  const b = ctx.balance;

  // ---- reused payloads (zero-alloc hot path) ---------------------------------------------
  const collected: GameEvents['ore:collected'] = { x: 0, y: 0, rarity: 0, mutation: 0, goldRush: false, value: 0, layer: 0, lucky: false, overflow: false, fever: false };
  const lost: GameEvents['ore:lost'] = { x: 0, y: 0, rarity: 0 };
  const full: GameEvents['backpack:full'] = { capacity: 0 };
  const overflowFull: GameEvents['overflow:full'] = { capacity: 0 };
  const coinsEv: GameEvents['coins:changed'] = { coins: 0, delta: 0, source: 'sell' };
  const views: ShopItemView[] = SHOP_KINDS.map((k) => newShopItemView(k));
  const rateIn: RateInputs = { power: 1, speedMult: 1, capacity: 10, liftSpeed: 5, row: 0, reach: 3, luck: 0, valueMult: 1, overheadS: 8 };
  const rateOut = newRateResult();
  /** Last boost state we announced (detects expiry lazily; EconomyApi has no update()). */
  let boostAnnounced = false;

  const effect = (kind: UpgradeKind, level: number): number => {
    if (kind === 'backpack') return capacityFor(level);
    if (kind === 'lamp') return lampFor(level);
    return upgradeValue(b, kind, level);
  };

  function petStrength(ability: 'hauler' | 'glow' | 'lucky' | 'cooler'): number {
    const pets = ctx.pets;
    return pets ? pets.strength(ability) : 0;
  }

  function capacityFor(level: number): number {
    return haulerCapacity(b, upgradeValue(b, 'backpack', level), petStrength('hauler'));
  }

  function lampFor(level: number): number {
    const r = upgradeValue(b, 'lamp', level) + b.pets.abilities.glow.lampBonus * petStrength('glow');
    return Math.min(b.economy.lampCapWithPets, r);
  }

  function emitCoins(delta: number, source: CoinSource | 'spend', x?: number, y?: number): void {
    coinsEv.coins = ctx.state.coins;
    coinsEv.delta = delta;
    coinsEv.source = source;
    coinsEv.x = x;
    coinsEv.y = y;
    ctx.bus.emit('coins:changed', coinsEv);
  }

  function boostUntil(): number {
    return ctx.state.cooldowns[COOLDOWN.oreBoostUntil] ?? 0;
  }

  function checkBoost(): boolean {
    const until = boostUntil();
    const active = ctx.clock.now() < until;
    if (boostAnnounced && !active) {
      boostAnnounced = false;
      ctx.bus.emit('oreBoost:changed', { active: false, until });
    } else if (active) boostAnnounced = true;
    return active;
  }

  function goldRushLive(): boolean {
    const ev = ctx.events;
    return ev ? ev.isActive('goldRush') : false;
  }

  function crystalRainLive(): boolean {
    const ev = ctx.events;
    return ev ? ev.isActive('crystalRain') : false;
  }

  const api: EconomyApi = {
    update(): void {
      checkBoost();
    },

    // ---- derived stats ------------------------------------------------------------------
    digPower: () => toolPower(b, ctx.state.tool.tier, ctx.state.tool.level),
    backpackCapacity: () => capacityFor(ctx.state.upgrades.backpack),
    liftSpeed: () => upgradeValue(b, 'liftSpeed', ctx.state.upgrades.liftSpeed),
    rideSeconds(depthM: number, dir: 'up' | 'down' = 'up'): number {
      return rideSecondsFor(b, depthM, api.liftSpeed(), dir);
    },
    overflowCapacity: () => overflowCapacityFor(b, api.backpackCapacity(), ctx.state.stats.trips),
    gateMult: (layer: LayerId) => gateMultFor(b, ctx.state.tool.tier, layer),
    lampRadius: () => lampFor(ctx.state.upgrades.lamp),
    luck(): number {
      const l = upgradeValue(b, 'luck', ctx.state.upgrades.luck) + b.pets.abilities.lucky.luckBonus * petStrength('lucky');
      return Math.min(b.economy.luckCap, l);
    },
    rumbleReduction: () => upgradeValue(b, 'supports', ctx.state.upgrades.supports),
    heatGainMult(): number {
      const suit = upgradeValue(b, 'cooling', ctx.state.upgrades.cooling);
      const c = b.pets.abilities.cooler;
      const pets = Math.min(c.maxReduction, c.heatReduction * petStrength('cooler'));
      return Math.max(0.05, (1 - suit) * (1 - pets));
    },
    offlineCapS: () => offlineCapSeconds(b, ctx.state.upgrades.nightShift),
    permanentMult: () => permanentMultOf(ctx.state, b),
    oreBoostActive: () => checkBoost(),

    oreValue(rarity: RarityId, layer: LayerId, mutation: MutationId, goldRush: boolean, extraMult = 1): number {
      return oreValue(b, rarity, layer, mutation, goldRush, extraMult, permanentMultOf(ctx.state, b), checkBoost());
    },

    earningRatePerS(): number {
      const s = ctx.state;
      rateIn.power = api.digPower();
      rateIn.speedMult = 1;
      rateIn.capacity = api.backpackCapacity();
      rateIn.liftSpeed = api.liftSpeed();
      rateIn.row = rowOfDepth(Math.max(1, s.fieldMaxDepth));
      rateIn.reach = Math.min(MAX_REACH, api.lampRadius());
      rateIn.luck = api.luck();
      rateIn.valueMult = permanentMultOf(s, b);
      rateIn.overheadS = b.economy.surfaceOverheadS;
      rateIn.toolTier = s.tool.tier;
      rateIn.overflowOn = api.overflowCapacity() > 0;
      return tripRate(b, rateIn, rateOut).coinsPerS;
    },

    // ---- actions --------------------------------------------------------------------------
    collectOre(x: number, y: number, rarity: RarityId, layer: LayerId, extraMult = 1): boolean {
      const s = ctx.state;
      const bp = s.backpack;
      const cap = api.backpackCapacity();
      // Roadmap Phase 7: Dig Fever multiplies ore value while it burns; with BALANCE.fever.freeOre its
      // ore also rides free (no backpack or overflow space, never lost). ctx.fever is absent in older
      // harnesses.
      const fv = ctx.fever;
      const feverMult = fv ? fv.oreMult() : 1;
      const free = feverMult > 1 && !!b.fever.freeOre;
      // Roadmap Phase 2: past a full backpack, ore goes into the overflow at reduced value.
      const intoOverflow = !free && bp.count >= cap;
      if (intoOverflow && (bp.extra ?? 0) >= api.overflowCapacity()) {
        lost.x = x;
        lost.y = y;
        lost.rarity = rarity;
        ctx.bus.emit('ore:lost', lost);
        full.capacity = cap;
        ctx.bus.emit('backpack:full', full);
        return false;
      }
      const r = luckBump(b, ctx.rng, rarity, api.luck(), y);
      const fx = twistFx(s);
      const mutation = rollMutation(b, ctx.rng, crystalRainLive(), fx);
      const goldRush = goldRushLive();
      const xm = extraMult * feverMult;
      // goldVeins: a Golden ore is worth the twist's multiplier instead of the usual one.
      const em = mutation === MUTATION.Golden && fx.goldenMult > 0 ? xm * (goldenMultOf(b, fx) / b.mutations.golden.mult) : xm;
      const full1 = oreValue(b, r, layer, mutation, goldRush, em, permanentMultOf(s, b), checkBoost());
      const value = intoOverflow ? full1 * b.economy.overflow.valueMult : full1;
      if (intoOverflow) bp.extra = (bp.extra ?? 0) + 1;
      else if (!free) bp.count += 1;
      bp.value += value;
      bp.byRarity[r] = (bp.byRarity[r] ?? 0) + 1;
      s.trip.oreValue += value;
      s.stats.oreMined += 1;
      collected.x = x;
      collected.y = y;
      collected.rarity = r;
      collected.mutation = mutation;
      collected.goldRush = goldRush;
      collected.value = value;
      collected.layer = layer;
      collected.lucky = r !== rarity;
      collected.overflow = intoOverflow;
      collected.fever = free;
      ctx.bus.emit('ore:collected', collected);
      if (r === RARITY.Mythic && !s.happy.mythic) ctx.bus.emit('happytime', { reason: 'mythic' });
      if (!intoOverflow && !free && bp.count >= cap) {
        full.capacity = cap;
        ctx.bus.emit('backpack:full', full);
      }
      if (intoOverflow && bp.extra >= api.overflowCapacity()) {
        overflowFull.capacity = api.overflowCapacity();
        ctx.bus.emit('overflow:full', overflowFull);
      }
      return true;
    },

    addCoins(amount: number, source: CoinSource, x?: number, y?: number): void {
      if (!Number.isFinite(amount) || amount === 0) return;
      const s = ctx.state;
      const a = Math.round(amount);
      s.coins = Math.max(0, s.coins + a);
      if (a > 0) s.totalEarned += a;
      emitCoins(a, source, x, y);
    },

    spend(amount: number): boolean {
      const s = ctx.state;
      const a = Math.max(0, Math.round(amount));
      if (!Number.isFinite(a) || s.coins < a) return false;
      if (a === 0) return true;
      s.coins -= a;
      emitCoins(-a, 'spend');
      return true;
    },

    sellAll(): number {
      const s = ctx.state;
      const bp = s.backpack;
      if (bp.count <= 0) return 0;
      const amount = Math.floor(bp.value);
      const count = bp.count + (bp.extra ?? 0);
      api.clearBackpack();
      s.coins += amount;
      s.totalEarned += amount;
      emitCoins(amount, 'sell');
      ctx.bus.emit('sell', { amount, count });
      return amount;
    },

    clearBackpack(): void {
      const bp = ctx.state.backpack;
      bp.count = 0;
      bp.extra = 0;
      bp.value = 0;
      for (let i = 0; i < bp.byRarity.length; i++) bp.byRarity[i] = 0;
    },

    shopItems(): ShopItemView[] {
      const s = ctx.state;
      for (let i = 0; i < SHOP_KINDS.length; i++) fillShopItem(b, s, SHOP_KINDS[i], effect, views[i]);
      return views;
    },

    buy(kind: ShopKind): boolean {
      const s = ctx.state;
      const cost = nextCost(b, s, kind);
      if (cost < 0) return false;
      if (!api.spend(cost)) return false;
      const level = applyPurchase(b, s, kind);
      ctx.bus.emit('purchase', { item: kind, level, cost });
      return true;
    },

    startOreBoost(): void {
      if (checkBoost()) return;
      const now = ctx.clock.now();
      const until = now + b.ads.oreBoostS * 1000;
      const cd = ctx.state.cooldowns;
      cd[COOLDOWN.oreBoostUntil] = until;
      cd[COOLDOWN.oreBoostReadyAt] = until + b.ads.oreBoostCooldownS * 1000;
      boostAnnounced = true;
      ctx.bus.emit('oreBoost:changed', { active: true, until });
    },

    oreBoostCoinCost(): number {
      const perS = api.earningRatePerS();
      return Math.max(b.ads.oreBoostCoinMin, Math.round(perS * b.ads.oreBoostCoinMinutes * 60));
    },

    applyRebirth(): void {
      const before = ctx.state.coins;
      applyRebirthToState(ctx.state, b);
      emitCoins(-before, 'spend');
    },

    offlineEarnings(awayS: number): number {
      const pets = ctx.pets;
      const rate = pets ? pets.offlineRatePerS() : 0;
      return offlineCoins(rate, awayS, api.offlineCapS());
    },

    debugFillBackpack(): void {
      const s = ctx.state;
      const bp = s.backpack;
      const cap = api.backpackCapacity();
      const row = Math.max(0, s.player.y);
      const layer = layerOfRow(row);
      const v = api.oreValue(RARITY.Common, layer, 0, false);
      const add = Math.max(0, cap - bp.count);
      bp.count += add;
      bp.value += add * v;
      bp.byRarity[RARITY.Common] += add;
      s.trip.oreValue += add * v;
      full.capacity = cap;
      ctx.bus.emit('backpack:full', full);
    },
  };

  // ---- listeners ------------------------------------------------------------------------
  /** Game second of the last fossilBeds egg (the twist's eggs keep a minimum gap). */
  let twistEggS = Number.NEGATIVE_INFINITY;

  ctx.bus.on('block:broken', (c) => {
    if (c.cause === 'wendy' || c.cause === 'debug') return;
    const s = ctx.state;
    const fx = twistFx(s);
    // stats.blocksBroken is counted once, in world.breakCell.
    if (c.special === SPECIAL.FossilEgg) {
      s.eggs.push({ id: s.nextId++, kind: 'fossil' });
      ctx.bus.emit('egg:found', { x: c.x, y: c.y, kind: 'fossil' });
    } else if (fx.fossilEggChance > 0 && c.cause === 'dig' && c.special === SPECIAL.None && c.ore < 0) {
      // fossilBeds: the rock itself coughs up an old egg now and then (runtime only, never placed).
      const now = ctx.clock.gameS;
      if (now - twistEggS >= fx.fossilEggGapS && ctx.rng.next() < fx.fossilEggChance) {
        twistEggS = now;
        s.eggs.push({ id: s.nextId++, kind: 'fossil' });
        ctx.bus.emit('egg:found', { x: c.x, y: c.y, kind: 'fossil' });
      }
    }
    let mult = 1;
    if (c.special === SPECIAL.Crystal && c.crystalColor >= 0) {
      const m = ctx.mechanics ? ctx.mechanics.onCrystalBroken(c.crystalColor) : 1;
      mult = Number.isFinite(m) && m > 0 ? m : 1;
      // crystalRich: combos count for more (the combo itself, and its counter, are the mechanics').
      if (mult > 1 && fx.comboBoost !== 1) mult = 1 + (mult - 1) * fx.comboBoost;
    }
    if (c.ore >= 0 && c.ore <= RARITY.Secret) api.collectOre(c.x, c.y, c.ore as RarityId, c.layer, mult);
  });

  ctx.bus.on('ore:pulled', (p) => {
    api.collectOre(p.x, p.y, p.rarity, layerOfRow(p.y), 1);
  });

  ctx.bus.on('offline:collected', (p) => {
    if (p.coins > 0) api.addCoins(p.coins, 'offline');
  });

  ctx.bus.on('reward:granted', (p) => {
    if (p.placement === 'oreBoost') api.startOreBoost();
  });

  // Roadmap Phase 8: ore sells on its own when the miner reaches the sell stand after a ride up
  // ('sell' as before: the UI plays the coin shower from the stand, the Inspector his first-sell line).
  ctx.bus.on('surface:arrived', () => {
    if (ctx.state.backpack.count > 0) api.sellAll();
  });

  return api;
}
