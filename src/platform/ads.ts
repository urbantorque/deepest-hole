/**
 * Lane E. AdsApi: rewarded placements, midgame rules, cooldowns, error/adblock hiding (SPEC §16).
 *
 * Ad flow (both types): request -> gameplay.block('ad') + ui.setAdBusy(true) (sim paused, input
 * blocked, spinner) -> adStarted: audio.setAdMuted(true) (mute ONLY here) -> adFinished / adError:
 * unmute, unblock, spinner off. One request at a time; requests while busy are ignored (no chained
 * ads).
 * Rewarded: the reward runs ONLY inside adFinished (onReward + 'reward:granted', trip.rewardedWatched,
 * placement cooldown). adError: no reward, toast 'ads.noAd', every rewarded button hidden for 10 min
 * (cooldowns.adsHiddenUntil + 'ads:hiddenChanged'), onNoReward(code). hasAdblock() at startup
 * hides them for 10 min too.
 * Midgame: on 'grade:done' (after the Hole Grade stamp) if the session is > 3 min old, >= 1 full trip
 * (surface -> underground -> surface) finished this session, and that trip offered no revive and
 * watched no rewarded ad; never while digging/riding, never during the rebirth cinematic. Then
 * 'surface:ready' (after the midgame, or straight away).
 * Also installs the happytime() gate (happy.ts).
 */
import { BALANCE } from '../config/balance';
import type { Ctx } from '../core/context';
import type { AdCallbacks, AdsApi } from '../core/contracts';
import type { GameEvents } from '../core/events';
import type { RewardedPlacement } from '../core/ids';
import { COOLDOWN } from '../core/state';
import { createHappytime } from './happy';

type AdType = 'midgame' | 'rewarded';

export interface AdsOptions {
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  /** No adStarted/adError within this long after a request -> treat as an error (0 = off). */
  startWatchdogMs?: number;
  /** No adFinished/adError within this long after adStarted -> treat as an error (0 = off). */
  playWatchdogMs?: number;
  /** Skip the automatic hasAdblock() check (tests call init() themselves). */
  manualInit?: boolean;
}

/** Watchdogs so a silent SDK can never leave the game paused behind a spinner. */
export const AD_WATCHDOG = { startMs: BALANCE.ads.startWatchdogS * 1000, playMs: BALANCE.ads.playWatchdogS * 1000 } as const;
/** A skip-ride offer needs at least this much ride left to be worth showing. */
const SKIP_RIDE_MIN_LEFT_S = 0.5;

export interface AdsImpl extends AdsApi {
  /** Check hasAdblock() (runs automatically one microtask after creation). */
  init(): Promise<void>;
  /** Midgame rules (SPEC §16) evaluated now. */
  midgameEligible(): boolean;
  /** Full trips (surface -> down -> surface) finished this session. */
  readonly fullTrips: number;
  readonly forcedErrors: boolean;
  /** Request kind currently pending, or null. */
  readonly pending: AdType | null;
}

interface Pending {
  type: AdType;
  placement: RewardedPlacement | undefined;
  onReward: (() => void) | null;
  onNoReward: ((code: string) => void) | null;
  onDone: (() => void) | null;
  started: boolean;
}

export function createAds(ctx: Ctx, opts: AdsOptions = {}): AdsImpl {
  const B = ctx.balance.ads;
  const setTimer = opts.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer = opts.clearTimer ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>));
  const startWatchdogMs = opts.startWatchdogMs ?? AD_WATCHDOG.startMs;
  const playWatchdogMs = opts.playWatchdogMs ?? AD_WATCHDOG.playMs;

  let busy = false;
  let token = 0;
  let cur: Pending | null = null;
  let muted = false;
  let watchdog: unknown = null;
  let forced = false;
  /** Last hidden state announced on 'ads:hiddenChanged'. */
  let announcedHidden = false;
  /** hasAdblock() said true: when the 10 min hide runs out, ask again before showing buttons. */
  let adblockSuspected = false;
  let adblockRecheck = false;
  let initStarted = false;
  let fullTrips = 0;
  let leftSurface = false;
  let offlinePending = false;

  const readyEv: GameEvents['surface:ready'] = {};
  const toastEv: GameEvents['toast'] = { key: 'ads.noAd', tone: 'info' };
  const hiddenEv: GameEvents['ads:hiddenChanged'] = { hidden: false, until: 0 };

  const now = (): number => ctx.clock.now();
  const cd = (): Record<string, number> => ctx.state.cooldowns;
  const readAt = (key: string): number => {
    const v = cd()[key];
    return typeof v === 'number' && Number.isFinite(v) ? v : 0;
  };

  createHappytime(ctx);

  // ------------------------------------------------------------------ hidden after error / adblock
  function announce(hidden: boolean): void {
    announcedHidden = hidden;
    hiddenEv.hidden = hidden;
    hiddenEv.until = readAt(COOLDOWN.adsHiddenUntil);
    ctx.bus.emit('ads:hiddenChanged', hiddenEv);
  }

  function isHidden(): boolean {
    const hidden = now() < readAt(COOLDOWN.adsHiddenUntil);
    if (hidden !== announcedHidden) {
      announce(hidden);
      if (!hidden && adblockSuspected) recheckAdblock();
    }
    return hidden;
  }

  function hideFor(seconds: number): void {
    const until = now() + seconds * 1000;
    if (until > readAt(COOLDOWN.adsHiddenUntil)) cd()[COOLDOWN.adsHiddenUntil] = until;
    announce(true);
  }

  function recheckAdblock(): void {
    if (adblockRecheck) return;
    adblockRecheck = true;
    void checkAdblock().finally(() => {
      adblockRecheck = false;
    });
  }

  async function checkAdblock(): Promise<void> {
    let blocked = false;
    try {
      blocked = (await ctx.platform.hasAdblock()) === true;
    } catch {
      blocked = false;
    }
    adblockSuspected = blocked;
    if (blocked) hideFor(B.hideAfterErrorS);
  }

  // ------------------------------------------------------------------ request lifecycle
  function clearWatchdog(): void {
    if (watchdog !== null) {
      clearTimer(watchdog);
      watchdog = null;
    }
  }

  function armWatchdog(my: number, ms: number): void {
    clearWatchdog();
    if (!(ms > 0)) return;
    watchdog = setTimer(() => {
      watchdog = null;
      if (my === token && busy) fail('timeout');
    }, ms);
  }

  /** Common teardown of finish and error. Returns the request that ended. */
  function end(): Pending | null {
    const req = cur;
    clearWatchdog();
    busy = false;
    cur = null;
    token++;
    if (muted) {
      muted = false;
      ctx.audio.setAdMuted(false);
    }
    ctx.ui.setAdBusy(false);
    // gameplay.unblock('ad') happens in release(), after onDone (finish/fail), so a panel opened by
    // onDone ('surface:ready' -> hub) blocks before the ad lets go: no zero-length start/stop pair.
    return req;
  }

  function release(): void {
    ctx.gameplay.unblock('ad');
  }

  function startCooldown(p: RewardedPlacement | undefined): void {
    const t = now();
    const c = cd();
    if (p === 'skipRide') c[COOLDOWN.skipRideReadyAt] = t + B.skipRideCooldownS * 1000;
    else if (p === 'keepBackpack') c[COOLDOWN.keepBackpackReadyAt] = t + B.keepBackpackCooldownS * 1000;
    else if (p === 'oreBoost') {
      // The boost itself is started by onReward (economy.startOreBoost also stamps these keys);
      // the offer comes back 10 min after the boost ends.
      const readyAt = t + (B.oreBoostS + B.oreBoostCooldownS) * 1000;
      if (readyAt > readAt(COOLDOWN.oreBoostReadyAt)) c[COOLDOWN.oreBoostReadyAt] = readyAt;
    }
  }

  function finish(): void {
    const req = end();
    if (!req) {
      release();
      return;
    }
    try {
      finishInner(req);
    } finally {
      release();
    }
  }

  function finishInner(req: Pending): void {
    if (req.type === 'rewarded') {
      ctx.state.trip.rewardedWatched = true;
      startCooldown(req.placement);
      if (req.onReward) {
        try {
          req.onReward();
        } catch (err) {
          console.error('[ads] onReward threw', err);
        }
      }
      if (req.placement) ctx.bus.emit('reward:granted', { placement: req.placement });
      ctx.bus.emit('ad:finished', { type: 'rewarded', placement: req.placement, rewarded: true });
    } else {
      ctx.bus.emit('ad:finished', { type: 'midgame', rewarded: false });
    }
    if (req.onDone) req.onDone();
  }

  function fail(code: string): void {
    const req = end();
    if (!req) {
      release();
      return;
    }
    try {
      failInner(req, code);
    } finally {
      release();
    }
  }

  function failInner(req: Pending, code: string): void {
    if (req.type === 'rewarded') {
      ctx.bus.emit('toast', toastEv);
      hideFor(B.hideAfterErrorS);
      if (req.onNoReward) {
        try {
          req.onNoReward(code);
        } catch (err) {
          console.error('[ads] onNoReward threw', err);
        }
      }
    }
    ctx.bus.emit('ad:error', { type: req.type, placement: req.placement, code });
    if (req.onDone) req.onDone();
  }

  function begin(req: Pending): void {
    busy = true;
    cur = req;
    muted = false;
    const my = ++token;
    ctx.gameplay.block('ad');
    ctx.ui.setAdBusy(true);
    ctx.bus.emit('ad:requested', { type: req.type, placement: req.placement });
    if (forced) {
      fail('adsDisabled');
      return;
    }
    armWatchdog(my, startWatchdogMs);
    const cb: AdCallbacks = {
      adStarted: () => {
        if (my !== token || !busy || !cur || cur.started) return;
        cur.started = true;
        muted = true;
        ctx.audio.setAdMuted(true);
        ctx.bus.emit('ad:started', { type: req.type });
        armWatchdog(my, playWatchdogMs);
      },
      adFinished: () => {
        if (my !== token || !busy) return;
        finish();
      },
      adError: (e) => {
        if (my !== token || !busy) return;
        fail(e && typeof e.code === 'string' && e.code ? e.code : 'other');
      },
    };
    try {
      ctx.platform.requestAd(req.type, cb);
    } catch (err) {
      console.warn('[ads] requestAd threw', err);
      if (my === token && busy) fail('other');
    }
  }

  // ------------------------------------------------------------------ midgame
  function cinematicActive(): boolean {
    const gp = ctx.gameplay as Partial<{ has(reason: string): boolean }>;
    if (typeof gp.has === 'function' && gp.has('cinematic')) return true;
    const ch = ctx.characters;
    return !!(ch && ch.cinematic);
  }

  function midgameEligible(): boolean {
    if (busy) return false;
    if (!(ctx.clock.sessionS() > B.midgameMinSessionS)) return false;
    if (fullTrips < 1) return false;
    // The player already headed back down during the stamp: never interrupt that with an ad.
    if (leftSurface) return false;
    const trip = ctx.state.trip;
    if (!trip || trip.reviveOffered || trip.rewardedWatched) return false;
    if (cinematicActive()) return false;
    // Never on a button press: if the player already opened the shop, don't cover it with an ad.
    if (ctx.ui && ctx.ui.isFullPanelOpen()) return false;
    const p = ctx.player;
    if (!p || !p.atSurface || p.mode === 'dig' || p.mode === 'lift' || p.lift.state !== 'none') return false;
    return true;
  }

  function emitReady(): void {
    ctx.bus.emit('surface:ready', readyEv);
  }

  ctx.bus.on('surface:left', () => {
    leftSurface = true;
  });
  ctx.bus.on('surface:arrived', () => {
    if (leftSurface) fullTrips++;
    leftSurface = false;
  });
  ctx.bus.on('grade:done', () => {
    if (!midgameEligible()) {
      emitReady();
      return;
    }
    begin({ type: 'midgame', placement: undefined, onReward: null, onNoReward: null, onDone: emitReady, started: false });
  });

  // Return card ×2 is only on offer while the card is up (SPEC §16 placement 4).
  ctx.bus.on('offline:earnings', (p) => {
    offlinePending = p.coins > 0;
  });
  ctx.bus.on('offline:collected', () => {
    offlinePending = false;
  });

  // ------------------------------------------------------------------ public API
  const api: AdsImpl = {
    get busy(): boolean {
      return busy;
    },
    get adsHidden(): boolean {
      return isHidden();
    },
    get fullTrips(): number {
      return fullTrips;
    },
    get forcedErrors(): boolean {
      return forced;
    },
    get pending(): AdType | null {
      return cur ? cur.type : null;
    },

    rewardedVisible(placement: RewardedPlacement): boolean {
      if (busy || isHidden()) return false;
      const t = now();
      switch (placement) {
        case 'oreBoost': {
          const p = ctx.player;
          if (!p || !p.atSurface) return false;
          if (t < readAt(COOLDOWN.oreBoostUntil)) return false;
          const eco = ctx.economy;
          if (eco && eco.oreBoostActive()) return false;
          return t >= readAt(COOLDOWN.oreBoostReadyAt);
        }
        case 'skipRide': {
          const l = ctx.player ? ctx.player.lift : null;
          if (!l || l.state === 'none') return false;
          if (!(l.durationS > ctx.balance.lift.skipRideMinS) || !(l.remainingS > SKIP_RIDE_MIN_LEFT_S)) return false;
          return t >= readAt(COOLDOWN.skipRideReadyAt);
        }
        case 'keepBackpack':
          return t >= readAt(COOLDOWN.keepBackpackReadyAt);
        case 'offlineDouble':
          return offlinePending;
        default:
          return false;
      }
    },

    cooldownLeftS(placement: RewardedPlacement): number {
      const t = now();
      let ready = 0;
      if (placement === 'oreBoost') ready = Math.max(readAt(COOLDOWN.oreBoostReadyAt), readAt(COOLDOWN.oreBoostUntil));
      else if (placement === 'skipRide') ready = readAt(COOLDOWN.skipRideReadyAt);
      else if (placement === 'keepBackpack') ready = readAt(COOLDOWN.keepBackpackReadyAt);
      ready = Math.max(ready, readAt(COOLDOWN.adsHiddenUntil));
      return Math.max(0, (ready - t) / 1000);
    },

    requestRewarded(placement: RewardedPlacement, onReward: () => void, onNoReward?: (code: string) => void): void {
      if (busy) return; // one at a time: no chained ads
      if (!api.rewardedVisible(placement)) {
        if (onNoReward) onNoReward('unavailable');
        return;
      }
      begin({ type: 'rewarded', placement, onReward, onNoReward: onNoReward ?? null, onDone: null, started: false });
    },

    forceErrors(on: boolean): void {
      forced = !!on;
    },

    midgameEligible,

    init(): Promise<void> {
      if (initStarted) return Promise.resolve();
      initStarted = true;
      isHidden(); // announce a hide carried over in the save
      return checkAdblock();
    },
  };

  if (!opts.manualInit) {
    // After the factory returns (platform exists already; no other system is touched).
    void Promise.resolve().then(() => api.init());
  }
  return api;
}
