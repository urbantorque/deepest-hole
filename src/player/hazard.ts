/**
 * Lane B. HazardApi: Rumble and cave-in (SPEC §6, ARCHITECTURE §5 "Cave-in").
 *
 *  - Roll: each block broken by digging (cause 'dig') while depth > 30 m and the backpack is
 *    >= 50% full can start a Rumble. chance = baseChancePerBreak x layerChanceMult[layer] x
 *    (fill / minFill) x (1 - economy.rumbleReduction()). Never during the first 5 minutes of the
 *    first session (state.firstSessionPlayS), at most one per 4 minutes (state.cooldowns
 *    .lastRumbleAt, wall clock), never while one is running.
 *  - Rumble: 3 s warning ('rumble:start'). Calling the lift in time → 'rumble:escaped'
 *    (+ stats.rumblesEscaped).
 *  - Cave-in: a ready Guard pet absorbs it ('cavein' {guard:true} + 'cavein:resolved' {guard}).
 *    Otherwise 'cavein' {guard:false}: the miner freezes, state.trip.reviveOffered records whether
 *    the rewarded keep-backpack button is visible, and the UI calls resolveCaveIn:
 *    'ad' (reward granted) / 'coins' (pay 30% of the backpack value) keep the backpack,
 *    'none' drops it. Then 'cavein:resolved' and the miner unfreezes. The miner always stays at
 *    the same depth; only the backpack is ever at risk.
 */
import type { Ctx } from '../core/context';
import type { HazardApi, HazardState } from '../core/contracts';
import type { BrokenCell, GameEvents } from '../core/events';
import { layerOfRow } from '../core/field';
import { COOLDOWN } from '../core/state';

const EPS = 1e-6;

export type HazardImpl = HazardApi & {
  /** Chance that a dig break starts a rumble right now (0 when not eligible). Tests/sim. */
  rollChance(): number;
};

export function createHazard(ctx: Ctx): HazardImpl {
  let state: HazardState = 'none';
  let warnLeft = 0;

  const startEv: GameEvents['rumble:start'] = { warnS: 0 };
  const escapedEv: GameEvents['rumble:escaped'] = {};
  const caveEv: GameEvents['cavein'] = { backpackValue: 0, guard: false };
  const resolvedEv: GameEvents['cavein:resolved'] = { kept: false, via: 'none' };
  const notEnoughEv: GameEvents['toast'] = { key: 'toast.notEnoughCoins', tone: 'warn' };

  function backpackFill(): number {
    const cap = ctx.economy.backpackCapacity();
    if (!(cap > 0)) return 0;
    const f = ctx.state.backpack.count / cap;
    return f > 1 ? 1 : f < 0 ? 0 : f;
  }

  function inGrace(): boolean {
    const st = ctx.state;
    return st.sessionCount <= 1 && st.firstSessionPlayS < ctx.balance.rumble.firstSessionGraceS;
  }

  function onCooldown(): boolean {
    const last = ctx.state.cooldowns[COOLDOWN.lastRumbleAt];
    if (typeof last !== 'number' || !Number.isFinite(last)) return false;
    const since = ctx.clock.now() - last;
    // A clock rollback (since < 0) also counts as "too soon".
    return since < ctx.balance.rumble.minIntervalS * 1000;
  }

  function rollChance(): number {
    if (state !== 'none') return 0;
    const p = ctx.player;
    if (p.atSurface || p.mode === 'lift' || p.y < 0) return 0;
    const r = ctx.balance.rumble;
    if (!(p.depth() > r.minDepth)) return 0;
    const fill = backpackFill();
    if (fill < r.minFill - EPS) return 0;
    if (inGrace() || onCooldown()) return 0;
    const layer = layerOfRow(p.y);
    const layerMult = r.layerChanceMult[layer] ?? 1;
    const red = ctx.economy.rumbleReduction();
    const keep = 1 - (Number.isFinite(red) ? Math.min(1, Math.max(0, red)) : 0);
    const chance = r.baseChancePerBreak * layerMult * (fill / r.minFill) * keep;
    return chance > 0 ? (chance < 1 ? chance : 1) : 0;
  }

  function startRumble(): void {
    state = 'warning';
    warnLeft = ctx.balance.rumble.warnS;
    ctx.state.cooldowns[COOLDOWN.lastRumbleAt] = ctx.clock.now();
    startEv.warnS = warnLeft;
    ctx.bus.emit('rumble:start', startEv);
  }

  function resolve(kept: boolean, via: GameEvents['cavein:resolved']['via']): void {
    state = 'none';
    warnLeft = 0;
    resolvedEv.kept = kept;
    resolvedEv.via = via;
    ctx.bus.emit('cavein:resolved', resolvedEv);
  }

  function caveIn(): void {
    const st = ctx.state;
    st.stats.caveIns += 1;
    caveEv.backpackValue = st.backpack.value;
    if (ctx.pets.guardReady() && ctx.pets.consumeGuard()) {
      caveEv.guard = true;
      ctx.bus.emit('cavein', caveEv);
      resolve(true, 'guard');
      return;
    }
    state = 'caveIn';
    warnLeft = 0;
    ctx.player.setFrozen(true);
    st.trip.reviveOffered = st.trip.reviveOffered || ctx.ads.rewardedVisible('keepBackpack');
    caveEv.guard = false;
    ctx.bus.emit('cavein', caveEv);
  }

  ctx.bus.on('block:broken', (c: BrokenCell) => {
    if (c.cause !== 'dig' || state !== 'none') return;
    const chance = rollChance();
    if (chance > 0 && ctx.rng.next() < chance) startRumble();
  });

  ctx.bus.on('lift:called', () => {
    if (state !== 'warning') return;
    state = 'none';
    warnLeft = 0;
    ctx.state.stats.rumblesEscaped += 1;
    ctx.bus.emit('rumble:escaped', escapedEv);
  });

  const api: HazardImpl = {
    get state(): HazardState {
      return state;
    },
    warnLeft(): number {
      return state === 'warning' ? warnLeft : 0;
    },
    update(dt: number): void {
      if (state !== 'warning') return;
      // Reached the surface some other way (debug teleport): the rumble is over.
      if (ctx.player.atSurface) {
        state = 'none';
        warnLeft = 0;
        return;
      }
      warnLeft -= dt;
      if (warnLeft <= EPS) caveIn();
    },
    keepCost(): number {
      const v = ctx.state.backpack.value * ctx.balance.rumble.payFrac;
      return v > 0 ? Math.ceil(v) : 0;
    },
    resolveCaveIn(via: 'ad' | 'coins' | 'none'): void {
      if (state !== 'caveIn') return;
      if (via === 'coins') {
        if (!ctx.economy.spend(api.keepCost())) {
          ctx.bus.emit('toast', notEnoughEv);
          return; // panel stays: "Let it go" is always available
        }
        ctx.player.setFrozen(false);
        resolve(true, 'coins');
        return;
      }
      if (via === 'none') {
        // Ore let go in the rubble no longer counts toward this trip's Hole Grade.
        const st = ctx.state;
        st.trip.oreValue = Math.max(0, st.trip.oreValue - st.backpack.value);
        ctx.economy.clearBackpack();
      }
      ctx.player.setFrozen(false);
      resolve(via === 'ad', via);
    },
    forceRumble(): void {
      if (state !== 'none') return;
      startRumble();
    },
    rollChance,
  };
  return api;
}
