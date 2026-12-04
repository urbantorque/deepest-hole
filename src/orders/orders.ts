/**
 * Roadmap Phase 3, lane O: Inspector Work Orders (ROADMAP.md opportunity 3).
 * Three daily orders and one weekly, in the Inspector's voice, paying coins, egg tokens and
 * Museum stamps. State: ctx.state.orders (OrdersState), state.eggTokens, state.stamps,
 * state.stats.ordersClaimed. Designs: src/orders/defs.ts; numbers: BALANCE.orders.
 *
 * Unlock (BALANCE.orders.unlock): not in the FTUE. The first time the player has made 8 trips, or
 * 4 with a pet hatched (the first egg closes the FTUE arc, SPEC §13: 4-8 min), or 3 in a later
 * session (a returning player gets a goal at once), the orders roll. The check runs on
 * 'surface:arrived' and once a second of game time, never while the hub is open (the sim is
 * paused there), so the Inspector introduces them on the next hub visit (ui/hub.ts).
 * unlocked() is "has ever rolled" (state.orders.day > 0), so it survives saves and rebirths.
 *
 * Rolling, by the LOCAL calendar date of ctx.clock.now() (src/orders/calendar.ts):
 *  - Checked on every step without allocating (the current local day's [start, end) in wall ms is
 *    cached), and in list() and claim(). A new local day rolls the three dailies; a new local week
 *    (Monday) rolls the weekly. The date only moves forward: a clock set back by up to two days
 *    keeps today's orders (no re-rolling by fiddling with the clock); further back counts as a
 *    clock fix and rolls.
 *  - Deterministic from (state.createdAt, day): the same day and progress give the same set.
 *  - The dailies come from three different kinds when the eligible pool allows (never three of
 *    one kind) and avoid the previous day's designs where possible. Layer mechanics (pots, fault
 *    lines...) are only offered while the player works in that layer with room left; ore and
 *    other orders only where they can happen (defs.ts `home`, `from`, `need`).
 *  - The first weekly ever is "sign off N daily orders": it needs more than one day by design, so
 *    a new player cannot rush a 20-minute reward in the first session (SPEC §4 pacing).
 *  - Finished but unclaimed orders are NOT lost when their day (or week) ends: the roll pays them
 *    (the Inspector "files" them) and a toast says so. The player did the work; claiming is only
 *    a ceremony, and punishing a player who closed the game underground would teach the wrong
 *    lesson. Unfinished orders lapse.
 * Progress: O(1) and allocation-free per event ('block:broken' fires constantly): each handler
 * walks the four slots once with plain comparisons. Progress is clamped at the target;
 * 'order:progress' fires when the whole-number progress changes, at most every
 * BALANCE.orders.progressEmitS per slot (flushed from update()); 'order:done' fires once.
 * Rewards: minutes of economy.earningRatePerS(), capped by a fraction of totalEarned (early game)
 * and floored, computed at claim time (the clipboard shows the same number). The last daily slot
 * also pays an egg token, the weekly two. Claiming a design for the first time inks its stamp.
 * Payload objects are reused: listeners copy what they keep.
 */
import { FINDS } from '../content/finds';
import type { Ctx } from '../core/context';
import type { OrderView, OrdersApi } from '../core/contracts';
import type { GameEvents } from '../core/events';
import { layerOfDepth } from '../core/field';
import { formatNumber } from '../core/format';
import { GRADES, MUTATION } from '../core/ids';
import { Rng, hash4 } from '../core/rng';
import { ORDER_DAILY, ORDER_SLOTS, type OrderSlot } from '../core/state';
import { dayBounds, dayKey, daysBetween, daysLeftInWeek, weekKey } from './calendar';
import { METRIC, ORDER_DEFS, ORDER_TEXT, ORDER_TEXT_ONE, orderIndex, type OrderDef } from './defs';

/** Weekly slot index. */
export const WEEKLY_SLOT = ORDER_SLOTS - 1;
/** Daily slot that also pays an egg token. */
export const TOKEN_SLOT = ORDER_DAILY - 1;

const SALT_DAILY = 0x0dd1;
const SALT_WEEKLY = 0x3eec;
const SIGN_OFF = orderIndex('signOff');

export type OrdersImpl = OrdersApi & {
  /** Debug (__dh.orders.complete): finish a slot's order now. */
  debugComplete(slot: number): void;
  /** Coins and egg tokens a slot pays if claimed now (UI tests, debug). */
  rewardOf(slot: number): { coins: number; eggTokens: number };
  /** Days the debug shift has moved the calendar (0 in normal play). */
  readonly dayShift: number;
};

/** What a roll needs to know about the player, gathered once per roll. */
interface RollInfo {
  layer: number;
  roomLeftM: number;
  crewsAhead: number;
  hasPet: boolean;
  digger: boolean;
  rumbleSeen: boolean;
  lodeWon: boolean;
  /** Roadmap Phase 7: Dig Fever fired at least once. */
  feverSeen: boolean;
  findsAhead: number;
  rate: number;
  daysLeft: number;
}

/** Round to two significant figures (1,234 -> 1,200), small amounts to the nearest 5. */
export function niceRound(x: number): number {
  if (!(x > 0)) return 0;
  if (x < 100) return Math.max(5, Math.round(x / 5) * 5);
  const p = Math.pow(10, Math.floor(Math.log10(x)) - 1);
  return Math.round(x / p) * p;
}

/** A design's target from BALANCE.orders.targets: a number, or one per working layer. */
function targetOf(table: Record<string, number | readonly number[]>, key: string, layer: number): number {
  const v = table[key];
  if (typeof v === 'number') return v;
  if (v && v.length > 0) return v[Math.max(0, Math.min(v.length - 1, layer))];
  return 1;
}

export function createOrders(ctx: Ctx): OrdersImpl {
  const B = ctx.balance.orders;
  const targets = B.targets as unknown as Record<string, number | readonly number[]>;
  const weights = B.weights as unknown as Record<string, number>;

  // ---- pooled payloads and views (listeners copy) ----------------------------------------
  const progressEv: GameEvents['order:progress'] = { slot: 0, def: 0, progress: 0, target: 0 };
  const doneEv: GameEvents['order:done'] = { slot: 0, def: 0 };
  const claimedEv: GameEvents['order:claimed'] = { slot: 0, def: 0, coins: 0, eggTokens: 0, stampNew: false };
  const rolledEv: GameEvents['orders:rolled'] = { day: 0, week: 0, daily: false, weekly: false };
  const saveEv: GameEvents['save:request'] = { reason: 'order' };
  const views: OrderView[] = [];
  for (let i = 0; i < ORDER_SLOTS; i++) {
    views.push({
      slot: i,
      def: -1,
      key: '',
      params: { n: 0 },
      target: 0,
      progress: 0,
      done: false,
      claimed: false,
      weekly: i === WEEKLY_SLOT,
      reward: { coins: 0, eggTokens: 0, stamp: false },
    });
  }
  const NONE: readonly OrderView[] = [];
  const reward = { coins: 0, eggTokens: 0 };
  /** What a roll filed for the player (finished, never claimed). */
  const tally = { coins: 0, tokens: 0, n: 0 };
  const pickW = new Float64Array(ORDER_DEFS.length);
  const prev: number[] = [-1, -1, -1, -1];
  const kindUse = new Map<string, number>();

  // ---- per-session state (never saved) ----------------------------------------------------
  /** Debug day shift (__dh.orders.advanceDays). */
  let shift = 0;
  /** The local day the cache below was taken for: [start, end) in wall ms, and the state it saw. */
  const bounds: number[] = [0, 0];
  let cachedShift = Number.NaN;
  let cachedDay = -1;
  let cachedWeek = -1;
  let unlockAcc = 0;
  /** Metres of new ground already counted in this field (depth:changed fires before fieldMaxDepth moves). */
  let countedTo = 0;
  const dirty: boolean[] = new Array(ORDER_SLOTS).fill(false);
  const lastEmitS: number[] = new Array(ORDER_SLOTS).fill(-1e9);
  /** One Inspector line per session for a finished daily (the weekly always gets one): occasional, never chatty. */
  let saidDone = false;

  // ---- unlock ------------------------------------------------------------------------------
  function ruleMet(): boolean {
    const st = ctx.state;
    const u = B.unlock;
    if (st.rebirths > 0 || st.stats.ordersClaimed > 0) return true;
    const trips = st.stats.trips;
    if (trips >= u.afterTrips) return true;
    if (trips >= u.afterTripsWithPet && st.pets.length > 0) return true;
    return st.sessionCount >= 2 && trips >= u.returningTrips;
  }

  function unlocked(): boolean {
    return ctx.state.orders.day > 0;
  }

  /** Latch the unlock: the first roll happens here. */
  function checkUnlock(): void {
    if (!unlocked() && ruleMet()) ensureRolled();
  }

  // ---- calendar ------------------------------------------------------------------------------
  /** Which sets to roll for (today, week): bit 1 = the dailies, bit 2 = the weekly. */
  function rollsFor(today: number, week: number): number {
    const o = ctx.state.orders;
    if (o.day <= 0 || anyEmpty()) return 3;
    if (today < o.day) {
      // The clock went back: keep the current orders (no re-rolling by setting the clock back),
      // unless it is clearly a clock being fixed (more than two days). Judged by the day alone, so
      // an hour back across a Monday midnight does not re-roll the weekly.
      return daysBetween(today, o.day) > 2 ? 3 : 0;
    }
    return (today > o.day ? 1 : 0) | (o.week <= 0 || week > o.week ? 2 : 0);
  }

  function anyEmpty(): boolean {
    const slots = ctx.state.orders.slots;
    for (let i = 0; i < ORDER_SLOTS; i++) {
      const s = slots[i];
      if (!s || s.def < 0 || s.def >= ORDER_DEFS.length) return true;
    }
    return false;
  }

  /** Fast check: still inside the cached local day, with the same saved day/week (no allocation). */
  function cacheValid(now: number): boolean {
    const o = ctx.state.orders;
    return now >= bounds[0] && now < bounds[1] && cachedShift === shift && cachedDay === o.day && cachedWeek === o.week;
  }

  /** Roll a new day and/or week if the local date moved on (only once unlocked or when the rule is met). */
  function ensureRolled(): void {
    const st = ctx.state;
    if (st.orders.day <= 0 && !ruleMet()) return;
    const now = ctx.clock.now();
    if (st.orders.day > 0 && cacheValid(now)) return;
    const today = dayKey(now, shift);
    const week = weekKey(now, shift);
    dayBounds(now, bounds);
    cachedShift = shift;
    const r = rollsFor(today, week);
    if (r !== 0) roll(today, week, (r & 1) !== 0, (r & 2) !== 0, now);
    cachedDay = st.orders.day;
    cachedWeek = st.orders.week;
  }

  function gather(now: number): RollInfo {
    const st = ctx.state;
    const layers = ctx.balance.layers;
    const deepest = Math.max(0, st.fieldMaxDepth);
    const layer = layerOfDepth(Math.max(1, deepest));
    const nextStart = layer + 1 < layers.length ? layers[layer + 1].startDepth : Number.POSITIVE_INFINITY;
    let crewsAhead = 0;
    const depths = st.rivals && st.rivals.depths ? st.rivals.depths : [];
    for (let i = 0; i < depths.length; i++) if (depths[i] > deepest + 1) crewsAhead++;
    let digger = false;
    try {
      const eq = ctx.pets.equippedPets();
      for (let i = 0; i < eq.length; i++) if (ctx.pets.species(eq[i].species).ability === 'digger') digger = true;
    } catch {
      digger = false;
    }
    let findsAhead = 0;
    for (let i = 0; i < FINDS.length; i++) if (FINDS[i].maxDepth > deepest + B.findsAheadMarginM) findsAhead++;
    return {
      layer,
      roomLeftM: nextStart - deepest,
      crewsAhead,
      hasPet: st.pets.length > 0,
      digger,
      rumbleSeen: st.recordDepth >= ctx.balance.rumble.minDepth && st.stats.rumblesEscaped + st.stats.caveIns > 0,
      lodeWon: st.stats.lodesWon > 0,
      feverSeen: (st.stats.fevers ?? 0) > 0,
      findsAhead,
      rate: rateNow(),
      daysLeft: daysLeftInWeek(now, shift),
    };
  }

  function eligible(d: OrderDef, info: RollInfo): boolean {
    if (d.home >= 0) return info.layer === d.home && info.roomLeftM >= B.layerRoomM;
    if (info.layer < d.from || info.layer > d.to) return false;
    switch (d.need) {
      case 'pet':
        return info.hasPet;
      case 'digger':
        return info.digger;
      case 'crews':
        return info.crewsAhead >= 2;
      case 'rumble':
        return info.rumbleSeen;
      case 'lode':
        return info.lodeWon;
      case 'fever':
        return info.feverSeen;
      case 'finds':
        return info.findsAhead > targetOf(targets, d.key, info.layer);
      default:
        return true;
    }
  }

  function targetFor(d: OrderDef, info: RollInfo): number {
    if (d.key === 'sellCoins') return niceRound(Math.max(B.reward.dailyMin * 2, info.rate * targetOf(targets, 'sellCoinsMinutes', 0) * 60));
    if (d.key === 'overtakes') return Math.max(1, Math.min(targetOf(targets, 'overtakes', 0), info.crewsAhead));
    if (d.key === 'signOff') {
      // Never more dailies than the rest of the week can give, less a day's worth (a weekly that
      // rolls on a Thursday asks for what Friday to Sunday can sign off).
      const left = ORDER_DAILY * Math.max(1, info.daysLeft - 1);
      return Math.max(ORDER_DAILY, Math.min(targetOf(targets, 'signOff', 0), left));
    }
    return Math.max(1, Math.round(targetOf(targets, d.key, info.layer)));
  }

  function seedBase(): number {
    // createdAt is wall ms (~1.7e12): fold it into 31 bits for the hash.
    return Math.floor(ctx.state.createdAt / 1000) % 0x7fffffff | 0;
  }

  function weightOf(d: OrderDef): number {
    const w = weights[d.key];
    return typeof w === 'number' && w >= 0 ? w : 1;
  }

  /** Pick a design: weights over the eligible pool minus `taken`, with the pass rules below. */
  function pick(rng: Rng, info: RollInfo, weekly: boolean, taken: readonly number[], pass: number): number {
    let total = 0;
    for (let i = 0; i < ORDER_DEFS.length; i++) {
      pickW[i] = 0;
      const d = ORDER_DEFS[i];
      if (d.weekly !== weekly || taken.indexOf(i) >= 0 || !eligible(d, info)) continue;
      const used = kindUse.get(d.kind) ?? 0;
      // pass 0: a new kind, not yesterday's design; 1: a new kind; 2: at most two of a kind, not
      // yesterday's; 3: at most two of a kind. (Weekly: kinds do not apply.)
      if (!weekly && (pass < 2 ? used > 0 : used > 1)) continue;
      if ((pass === 0 || pass === 2) && prev.indexOf(i) >= 0) continue;
      pickW[i] = weightOf(d);
      total += pickW[i];
    }
    return total > 0 ? rng.weighted(pickW) : -1;
  }

  function setSlot(slot: OrderSlot, defIdx: number, info: RollInfo): void {
    slot.def = defIdx;
    slot.target = targetFor(ORDER_DEFS[defIdx], info);
    slot.progress = 0;
    slot.claimed = false;
  }

  function roll(today: number, week: number, newDay: boolean, newWeek: boolean, now: number): void {
    const st = ctx.state;
    const o = st.orders;
    // Finished orders of the day (and week) that ended are filed, not lost (see the header). The
    // dailies go first: on a Monday they still count towards last week's "sign off" weekly.
    tally.coins = 0;
    tally.tokens = 0;
    tally.n = 0;
    if (newDay) for (let i = 0; i < ORDER_DAILY; i++) claimSlot(i, true);
    if (newWeek) claimSlot(WEEKLY_SLOT, true);
    const filedCoins = tally.coins;
    const filedTokens = tally.tokens;
    const filed = tally.n;

    const info = gather(now);
    for (let i = 0; i < ORDER_SLOTS; i++) prev[i] = o.slots[i] ? o.slots[i].def : -1;
    if (newDay) {
      const rng = new Rng(hash4(seedBase(), today, ORDER_DAILY, SALT_DAILY));
      kindUse.clear();
      const taken: number[] = [];
      for (let k = 0; k < ORDER_DAILY; k++) {
        let idx = -1;
        for (let pass = 0; pass < 4 && idx < 0; pass++) idx = pick(rng, info, false, taken, pass);
        if (idx < 0) idx = 0; // never: blocks/walls/metres/fullPacks/gradeB/sellCoins/upgrades are always eligible
        taken.push(idx);
        kindUse.set(ORDER_DEFS[idx].kind, (kindUse.get(ORDER_DEFS[idx].kind) ?? 0) + 1);
        setSlot(o.slots[k], idx, info);
        dirty[k] = false;
      }
      o.day = today;
    }
    if (newWeek) {
      let idx = -1;
      if (o.week <= 0 && SIGN_OFF >= 0) idx = SIGN_OFF; // the first weekly ever (see the header)
      else {
        const rng = new Rng(hash4(seedBase(), week, ORDER_SLOTS, SALT_WEEKLY));
        idx = pick(rng, info, true, NO_TAKEN, 0);
        if (idx < 0) idx = pick(rng, info, true, NO_TAKEN, 1);
        if (idx < 0) idx = SIGN_OFF >= 0 ? SIGN_OFF : 0;
      }
      setSlot(o.slots[WEEKLY_SLOT], idx, info);
      dirty[WEEKLY_SLOT] = false;
      o.week = week;
    }
    rolledEv.day = o.day;
    rolledEv.week = o.week;
    rolledEv.daily = newDay;
    rolledEv.weekly = newWeek;
    ctx.bus.emit('orders:rolled', rolledEv);
    if (filed > 0) {
      const coins = formatNumber(filedCoins);
      if (filedTokens > 0) ctx.bus.emit('toast', { key: filedTokens === 1 ? 'orders.toast.filedToken' : 'orders.toast.filedTokens', params: { coins, n: filedTokens }, tone: 'good' });
      else ctx.bus.emit('toast', { key: 'orders.toast.filed', params: { coins }, tone: 'good' });
    }
    saveEv.reason = 'orders';
    ctx.bus.emit('save:request', saveEv);
  }
  const NO_TAKEN: readonly number[] = [];

  // ---- rewards -------------------------------------------------------------------------------
  function rateNow(): number {
    let r = 0;
    try {
      r = ctx.economy.earningRatePerS();
    } catch {
      r = 0;
    }
    return Number.isFinite(r) && r > 0 ? r : 0;
  }

  function rewardFor(slot: number, rate: number, out: { coins: number; eggTokens: number }): void {
    const R = B.reward;
    const weekly = slot === WEEKLY_SLOT;
    const minutes = weekly ? R.weeklyMinutes : slot === TOKEN_SLOT ? R.tokenMinutes : R.dailyMinutes;
    const capFrac = weekly ? R.weeklyCapFrac : R.dailyCapFrac;
    const floor = weekly ? R.weeklyMin : R.dailyMin;
    let c = rate * minutes * 60;
    const cap = Math.max(0, ctx.state.totalEarned) * capFrac;
    if (c > cap) c = cap;
    if (!(c >= floor)) c = floor;
    out.coins = niceRound(c);
    out.eggTokens = weekly ? R.weeklyTokens : slot === TOKEN_SLOT ? R.dailyTokens : 0;
  }

  function isDone(s: OrderSlot | undefined): boolean {
    return !!s && s.def >= 0 && s.target > 0 && s.progress >= s.target;
  }

  /**
   * Pay a finished, unclaimed slot; false if there is nothing to claim. `filing` (a roll paying
   * what the player finished but never claimed) adds the payout to `tally` for one toast.
   */
  function claimSlot(slot: number, filing: boolean): boolean {
    const st = ctx.state;
    const s = st.orders.slots[slot];
    if (!s || s.claimed || !isDone(s) || s.def >= ORDER_DEFS.length) return false;
    // Mark first: a coins listener calling claim() again must find it claimed.
    s.claimed = true;
    rewardFor(slot, rateNow(), reward);
    const coins = reward.coins;
    const tokens = reward.eggTokens;
    const stampNew = st.stamps[s.def] !== true;
    if (s.def < st.stamps.length) st.stamps[s.def] = true;
    st.eggTokens += tokens;
    st.stats.ordersClaimed += 1;
    if (filing) {
      tally.coins += coins;
      tally.tokens += tokens;
      tally.n++;
    }
    if (coins > 0) ctx.economy.addCoins(coins, 'order');
    claimedEv.slot = slot;
    claimedEv.def = s.def;
    claimedEv.coins = coins;
    claimedEv.eggTokens = tokens;
    claimedEv.stampNew = stampNew;
    ctx.bus.emit('order:claimed', claimedEv);
    // The weekly "sign off N daily orders" counts daily claims.
    if (slot < ORDER_DAILY) count(METRIC.signOff, 1);
    saveEv.reason = 'order';
    ctx.bus.emit('save:request', saveEv);
    return true;
  }

  // ---- progress ------------------------------------------------------------------------------
  /** The design of an open (rolled, unfinished, unclaimed) slot, or null. */
  function openDef(s: OrderSlot): OrderDef | null {
    if (s.def < 0 || s.claimed || s.progress >= s.target) return null;
    return ORDER_DEFS[s.def] ?? null;
  }

  function bump(i: number, amount: number): void {
    const s = ctx.state.orders.slots[i];
    const before = s.progress;
    const next = before + amount;
    s.progress = next >= s.target ? s.target : next;
    if (s.progress >= s.target) {
      emitProgress(i);
      emitDone(i);
    } else if (Math.floor(s.progress) !== Math.floor(before)) dirty[i] = true;
  }

  /** Add `amount` to every open slot counting `metric` (no filters). */
  function count(metric: number, amount: number): void {
    const slots = ctx.state.orders.slots;
    for (let i = 0; i < ORDER_SLOTS; i++) {
      const d = openDef(slots[i]);
      if (d && d.metric === metric) bump(i, amount);
    }
  }

  function emitProgress(i: number): void {
    const s = ctx.state.orders.slots[i];
    dirty[i] = false;
    lastEmitS[i] = ctx.clock.gameS;
    progressEv.slot = i;
    progressEv.def = s.def;
    progressEv.progress = s.progress;
    progressEv.target = s.target;
    ctx.bus.emit('order:progress', progressEv);
  }

  function emitDone(i: number): void {
    const s = ctx.state.orders.slots[i];
    doneEv.slot = i;
    doneEv.def = s.def;
    ctx.bus.emit('order:done', doneEv);
    saveEv.reason = 'order';
    ctx.bus.emit('save:request', saveEv);
    // An occasional line over the walkie-talkie (the toast always shows); none at the surface,
    // where the clipboard is right there in the hub.
    const p = ctx.player;
    if (p && !p.atSurface && (!saidDone || i === WEEKLY_SLOT)) {
      saidDone = true;
      try {
        ctx.inspector.trigger('orders.done');
      } catch {
        /* the Inspector is optional here */
      }
    }
  }

  // ---- bus (factory: subscriptions only; handlers may call other systems) ----------------------
  const bus = ctx.bus;
  bus.on('block:broken', (c) => {
    if (c.cause === 'wendy' || c.cause === 'debug') return;
    const pet = c.cause === 'pet';
    const slots = ctx.state.orders.slots;
    for (let i = 0; i < ORDER_SLOTS; i++) {
      const d = openDef(slots[i]);
      if (!d) continue;
      if (d.metric === METRIC.blocks) {
        if (!pet && (!d.wall || c.wall)) bump(i, 1);
      } else if (d.metric === METRIC.petDigs && pet) bump(i, 1);
    }
  });
  bus.on('depth:changed', (p) => {
    const st = ctx.state;
    const from = st.fieldMaxDepth > countedTo ? st.fieldMaxDepth : countedTo;
    if (!(p.depth > from)) return;
    const gain = p.depth - from;
    countedTo = p.depth;
    count(METRIC.metres, gain);
  });
  // A new field (rebirth) or a bulk world change: count new ground from the field's own deepest metre.
  bus.on('world:reset', () => {
    countedTo = 0;
  });
  bus.on('rebirth:done', () => {
    countedTo = 0;
  });
  bus.on('sell', (p) => {
    const slots = ctx.state.orders.slots;
    for (let i = 0; i < ORDER_SLOTS; i++) {
      const d = openDef(slots[i]);
      if (!d) continue;
      if (d.metric === METRIC.sellCoins) {
        if (p.amount > 0) bump(i, p.amount);
      } else if (d.metric === METRIC.fullPacks) {
        let cap = 0;
        try {
          cap = ctx.economy.backpackCapacity();
        } catch {
          cap = 0;
        }
        if (cap > 0 && p.count >= cap) bump(i, 1);
      }
    }
  });
  bus.on('grade:stamped', (p) => {
    const g = GRADES.indexOf(p.grade);
    const slots = ctx.state.orders.slots;
    for (let i = 0; i < ORDER_SLOTS; i++) {
      const d = openDef(slots[i]);
      if (d && d.metric === METRIC.grade && g >= d.minGrade) bump(i, 1);
    }
  });
  bus.on('purchase', (p) => {
    if (p.item !== 'egg') count(METRIC.purchase, 1);
  });
  bus.on('pet:hatched', () => count(METRIC.hatch, 1));
  bus.on('rival:overtake', (p) => {
    if (p.byPlayer) count(METRIC.overtake, 1);
  });
  bus.on('rumble:escaped', () => count(METRIC.rumble, 1));
  bus.on('ore:collected', (p) => {
    const slots = ctx.state.orders.slots;
    for (let i = 0; i < ORDER_SLOTS; i++) {
      const d = openDef(slots[i]);
      if (!d || d.metric !== METRIC.ore) continue;
      if (d.layer >= 0 && p.layer !== d.layer) continue;
      if (d.minRarity >= 0 && p.rarity < d.minRarity) continue;
      if (d.golden && p.mutation !== MUTATION.Golden && p.mutation !== MUTATION.Rainbow) continue;
      if (d.goldRush && !p.goldRush) continue;
      bump(i, 1);
    }
  });
  bus.on('pot:burst', () => count(METRIC.pot, 1));
  bus.on('fault:chain', (p) => {
    if (p.cells > 1) count(METRIC.fault, 1);
  });
  bus.on('gas:blast', () => count(METRIC.gas, 1));
  bus.on('combo', (p) => {
    // Once per chain: the step that reaches the multiplier (mult = step, capped at maxMult).
    if (p.step === targetOf(targets, 'comboMult', 0)) count(METRIC.combo, 1);
  });
  bus.on('heat:cooled', (p) => {
    if (p.by === 'frost') count(METRIC.frost, 1);
  });
  bus.on('void:float', () => count(METRIC.float, 1));
  bus.on('find:found', () => count(METRIC.finds, 1));
  bus.on('fossil:found', () => count(METRIC.finds, 1));
  bus.on('fever:start', () => count(METRIC.fever, 1));
  bus.on('lode:ended', (p) => {
    if (p.byPlayer) count(METRIC.lode, 1);
  });
  // The unlock is checked when a trip ends (the hub opens next and introduces the orders).
  bus.on('surface:arrived', () => checkUnlock());

  // ---- views ---------------------------------------------------------------------------------
  function fillView(v: OrderView, i: number, rate: number): void {
    const st = ctx.state;
    const s = st.orders.slots[i];
    const d = ORDER_DEFS[s.def];
    v.def = s.def;
    v.key = s.target === 1 ? ORDER_TEXT_ONE[s.def] : ORDER_TEXT[s.def];
    v.params.n = s.target;
    if (d.key === 'sellCoins') v.params.v = formatNumber(s.target);
    if (d.metric === METRIC.combo) v.params.m = targetOf(targets, 'comboMult', 0);
    v.target = s.target;
    v.progress = s.progress;
    v.done = isDone(s);
    v.claimed = s.claimed;
    rewardFor(i, rate, reward);
    v.reward.coins = reward.coins;
    v.reward.eggTokens = reward.eggTokens;
    v.reward.stamp = st.stamps[s.def] !== true;
  }

  const api: OrdersImpl = {
    init(): void {
      // main.ts does not call init() for every system: update() and list() work without it.
      checkUnlock();
    },

    update(dt: number): void {
      const st = ctx.state;
      if (st.orders.day <= 0) {
        unlockAcc += dt;
        if (unlockAcc < B.checkEveryS) return;
        unlockAcc = 0;
        checkUnlock();
        return;
      }
      if (!cacheValid(ctx.clock.now())) ensureRolled();
      const nowS = ctx.clock.gameS;
      for (let i = 0; i < ORDER_SLOTS; i++) {
        if (dirty[i] && nowS - lastEmitS[i] >= B.progressEmitS) emitProgress(i);
      }
    },

    unlocked,

    list(): readonly OrderView[] {
      if (!unlocked()) return NONE;
      ensureRolled();
      if (anyEmpty()) return NONE;
      const rate = rateNow();
      for (let i = 0; i < ORDER_SLOTS; i++) fillView(views[i], i, rate);
      return views;
    },

    claim(slot: number): boolean {
      if (!(slot >= 0 && slot < ORDER_SLOTS) || !unlocked()) return false;
      // Past midnight the old set is filed and a new one rolled first: this slot is then new work.
      ensureRolled();
      return claimSlot(slot | 0, false);
    },

    debugAdvanceDays(days: number): void {
      const n = Math.round(Number(days));
      if (!Number.isFinite(n) || n === 0) return;
      shift += n;
      cachedShift = Number.NaN;
      ensureRolled();
    },

    debugComplete(slot: number): void {
      if (!(slot >= 0 && slot < ORDER_SLOTS) || !unlocked()) return;
      const s = ctx.state.orders.slots[slot];
      if (!s || s.def < 0 || s.claimed || s.progress >= s.target) return;
      bump(slot, s.target - s.progress);
    },

    rewardOf(slot: number): { coins: number; eggTokens: number } {
      const out = { coins: 0, eggTokens: 0 };
      if (slot >= 0 && slot < ORDER_SLOTS) rewardFor(slot, rateNow(), out);
      return out;
    },

    get dayShift(): number {
      return shift;
    },
  };
  return api;
}
