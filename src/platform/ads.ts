/**
 * Lane E. AdsApi: rewarded placements, midgame rules, cooldowns, error/adblock hiding (SPEC §16).
 *
 * Ad flow (both types): request -> gameplay.block('ad') + ui.setAdBusy(true) (sim paused, input
 * blocked, spinner) -> adStarted: audio.setAdMuted(true) (mute ONLY here) -> adFinished / adError:
 * unmute, unblock, spinner off. One request at a time; requests while busy are ignored (no chained
 * ads). The game stays blocked until the SDK answers (docs: "keep the UI blocked until either
 * adFinished or adError"); there is no short start watchdog (QA R1-10). Only a long safety timeout
 * (AD_SAFETY_MS from the request, and again from adStarted) releases the game if the SDK goes
 * silent, and the request stays open for late callbacks:
 *  - a late adStarted re-blocks, re-mutes and shows the spinner again (the ad is playing now),
 *  - a late rewarded adFinished still grants the reward, exactly once,
 *  - a late adError only records what it means (adsDisabled / adblock); the no-reward path already ran.
 * A new request abandons a timed-out one (its callbacks are ignored from then on), so a stale
 * callback can never unblock or pay for someone else's request.
 * Rewarded: the reward runs ONLY inside adFinished: onReward first; unless it returns false ("nothing
 * granted": the cave-in or ride was already over when a late adFinished landed, QA R2-26), then
 * 'reward:granted' (the reward animation), trip.rewardedWatched and the placement cooldown.
 * adError: no reward, a toast that matches what happens next, onNoReward(code), and every rewarded
 * button hidden (coin alternatives + a short inline notice stay):
 *  - code 'adsDisabled' on a rewarded request (Basic Launch, Kids mode; docs: "ads are not available
 *    for this session"), the same code on a midgame outside the CrazyGames app's offline mode (docs:
 *    only there do rewarded ads outlive a midgame 'adsDisabled'), or a platform that knows up front
 *    that ads cannot work (MockPlatform without ads, used when the SDK is missing or environment ===
 *    'disabled'): hidden for the rest of the page session (QA R1-06); toast 'ads.noAdSession'
 *    ("Video rewards aren't available this session.", QA R2-04),
 *  - code 'adblock', or hasAdblock() true at startup: hidden for 10 min, then hasAdblock() is asked
 *    again (buttons stay hidden until it answers); toast 'ads.noAdBlock',
 *  - any other code (unfilled, adCooldown, other, timeout): hidden for 10 min
 *    (cooldowns.adsHiddenUntil + 'ads:hiddenChanged'); toast 'ads.noAd' ("try again later").
 * The SDK gives no up-front signal for Basic Launch (docs re-read for QA R2-04), so on CrazyGames the
 * first rewarded tap of such a session still fails once (DECISIONS.md "Basic Launch first tap").
 * Why they are hidden is `hiddenReason` ('disabled' | 'adblock' | 'error' | null), also sent on
 * 'ads:hiddenChanged' as `reason`, so the UI can say "off because an ad blocker is on"
 * (CrazyGames adblock rule, QA R1-19).
 * Return card ×2 (placement 4): offered while the card is up. The card is a short blocking panel
 * (gameplay.block('panel:return'), QA R2-11), so the ×2 never sits on an active gameplay screen. Any
 * player action seen while it is up (none should get through the block) still closes the offer.
 * Midgame: on 'grade:done' (after the Hole Grade stamp) if the session is > 3 min old, >= 1 full trip
 * (surface -> underground -> surface) finished this session, and that trip offered no revive and
 * watched no rewarded ad; never while digging/riding, never during the rebirth cinematic. Then
 * 'surface:ready' (after the midgame, or straight away).
 * Also installs the happytime() gate (happy.ts).
 */
import { BALANCE } from '../config/balance';
import type { Ctx } from '../core/context';
import type { AdCallbacks, AdsApi, AdsHiddenReason } from '../core/contracts';
import type { GameEvents } from '../core/events';
import type { RewardedPlacement } from '../core/ids';
import { COOLDOWN } from '../core/state';
import { createHappytime } from './happy';

type AdType = 'midgame' | 'rewarded';

/** Why rewarded buttons are hidden right now (null = they are not). Lives in the contract now. */
export type { AdsHiddenReason };

/** 'ads:hiddenChanged' payload (hidden, until, reason). */
export type AdsHiddenChanged = GameEvents['ads:hiddenChanged'];

export interface AdsOptions {
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  /**
   * Safety net for a silent SDK: no callback within this long after the request (and again after
   * adStarted) releases the game and runs the no-reward path. Late callbacks are still honoured.
   * 0 = off.
   */
  safetyMs?: number;
  /** Skip the automatic hasAdblock() check (tests call init() themselves). */
  manualInit?: boolean;
}

/** Long safety timeout (BALANCE.ads.playWatchdogS, 120 s). */
export const AD_SAFETY_MS = BALANCE.ads.playWatchdogS * 1000;
/** A skip-ride offer needs at least this much ride left to be worth showing. */
const SKIP_RIDE_MIN_LEFT_S = 0.5;
/** 'ads:hiddenChanged'.until while ads are off for the whole session. */
const FOREVER = Number.POSITIVE_INFINITY;
/** Longest wait for a hasAdblock() answer before rewarded buttons may show (lane-local tunable). */
export const ADBLOCK_CHECK_MAX_MS = BALANCE.ads.adblockCheckMaxMs;

export interface AdsImpl extends AdsApi {
  /** Check hasAdblock() (runs automatically one microtask after creation). */
  init(): Promise<void>;
  /** Midgame rules (SPEC §16) evaluated now. */
  midgameEligible(): boolean;
  /** Full trips (surface -> down -> surface) finished this session. */
  readonly fullTrips: number;
  readonly forcedErrors: boolean;
  /** Request kind currently blocking the game, or null. */
  readonly pending: AdType | null;
  /** Rewarded ads cannot work for the rest of this page session (adsDisabled / known up front). */
  readonly sessionDisabled: boolean;
  /** The return card's ×2 may be offered right now: the card is up and rewarded ads are not hidden. */
  readonly offlineOfferOpen: boolean;
  /** Close the return card's ×2 offer for good. */
  endOfflineOffer(): void;
}

interface Pending {
  type: AdType;
  placement: RewardedPlacement | undefined;
  /** Returns false when it granted nothing (QA R2-26); anything else counts as granted. */
  onReward: (() => unknown) | null;
  onNoReward: ((code: string) => void) | null;
  onDone: (() => void) | null;
  started: boolean;
  /** adFinished / adError arrived, or the request was abandoned: later callbacks are ignored. */
  settled: boolean;
  /** The safety timeout released the game and already ran the no-reward path (and onDone). */
  timedOut: boolean;
  /** This request holds gameplay.block('ad') and the spinner right now. */
  holding: boolean;
}

export function createAds(ctx: Ctx, opts: AdsOptions = {}): AdsImpl {
  const B = ctx.balance.ads;
  const setTimer = opts.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer = opts.clearTimer ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>));
  const safetyMs = opts.safetyMs ?? AD_SAFETY_MS;

  /** Latest request: holding the game, or lingering after a safety timeout (late callbacks). */
  let cur: Pending | null = null;
  let muted = false;
  let safetyTimer: unknown = null;
  let forced = false;
  /** Last hidden state / reason announced on 'ads:hiddenChanged'. */
  let announcedHidden = false;
  let announcedReason: AdsHiddenReason | null = null;
  /** hasAdblock() said true, or an ad errored with 'adblock'. */
  let adblockSuspected = false;
  /** A hasAdblock() call is in flight (buttons stay hidden until it answers). */
  let adblockChecking = false;
  /** Rewarded ads cannot work for the rest of this page session. */
  let sessionOff = false;
  /** sessionOff came from forceErrors(true) (debug), so forceErrors(false) lifts it again. */
  let sessionOffForced = false;
  let initStarted = false;
  let fullTrips = 0;
  let leftSurface = false;
  /** Return card is up with coins to collect. */
  let offlinePending = false;
  /** ...and the player has not acted since it opened (×2 may be offered). */
  let offlineWindow = false;

  const readyEv: GameEvents['surface:ready'] = {};
  const toastEv: GameEvents['toast'] = { key: 'ads.noAd', tone: 'info' };
  /** adError toast that matches what happens next (QA R2-04): gone for the session, adblock, or "try again later". */
  const toastKeyFor = (code: string): string => (code === 'adsDisabled' ? 'ads.noAdSession' : code === 'adblock' ? 'ads.noAdBlock' : 'ads.noAd');
  const hiddenEv: AdsHiddenChanged = { hidden: false, until: 0, reason: null };

  const now = (): number => ctx.clock.now();
  const cd = (): Record<string, number> => ctx.state.cooldowns;
  const readAt = (key: string): number => {
    const v = cd()[key];
    return typeof v === 'number' && Number.isFinite(v) ? v : 0;
  };

  createHappytime(ctx);

  // Known up front that ads cannot work (mock without ads): no rewarded button this session.
  try {
    if (ctx.platform.adsUnavailable?.() === true) sessionOff = true;
  } catch {
    /* a throwing probe proves nothing */
  }

  // ------------------------------------------------------------------ hidden after error / adblock
  function announce(hidden: boolean, reason: AdsHiddenReason | null): void {
    announcedHidden = hidden;
    announcedReason = reason;
    hiddenEv.hidden = hidden;
    hiddenEv.reason = reason;
    hiddenEv.until = reason === 'disabled' ? FOREVER : readAt(COOLDOWN.adsHiddenUntil);
    ctx.bus.emit('ads:hiddenChanged', hiddenEv);
  }

  function currentReason(): AdsHiddenReason | null {
    if (adblockSuspected) {
      if (now() < readAt(COOLDOWN.adsHiddenUntil)) return 'adblock';
      // The 10 min hide ran out: ask again and stay hidden until hasAdblock() answers.
      recheckAdblock();
      if (adblockChecking) return 'adblock';
    }
    if (sessionOff) return 'disabled';
    if (now() < readAt(COOLDOWN.adsHiddenUntil)) return 'error';
    return null;
  }

  /** Re-evaluates (and announces a change of) the hidden state. */
  function hiddenReason(): AdsHiddenReason | null {
    const reason = currentReason();
    const hidden = reason !== null;
    if (hidden !== announcedHidden || reason !== announcedReason) announce(hidden, reason);
    return reason;
  }

  function isHidden(): boolean {
    return hiddenReason() !== null;
  }

  function hideFor(seconds: number): void {
    const until = now() + seconds * 1000;
    if (until > readAt(COOLDOWN.adsHiddenUntil)) cd()[COOLDOWN.adsHiddenUntil] = until;
    hiddenReason();
  }

  function disableForSession(): void {
    if (!sessionOff && forced) sessionOffForced = true;
    sessionOff = true;
    hiddenReason();
  }

  function recheckAdblock(): void {
    if (adblockChecking) return;
    void checkAdblock();
  }

  /**
   * Ask hasAdblock(). Rewarded buttons wait for the answer, at most ADBLOCK_CHECK_MAX_MS: a check
   * that hangs counts as "no adblocker" (a blocked request then errors with 'adblock' and hides them
   * with the right reason), and a late "yes" still hides them.
   */
  function checkAdblock(): Promise<void> {
    adblockChecking = true;
    let settled = false;
    let timer: unknown = null;
    return new Promise<void>((resolve) => {
      const answer = (blocked: boolean): void => {
        if (settled) {
          if (blocked && !adblockSuspected) {
            adblockSuspected = true;
            hideFor(B.hideAfterErrorS);
          }
          return;
        }
        settled = true;
        if (timer !== null) clearTimer(timer);
        adblockChecking = false;
        adblockSuspected = blocked;
        if (blocked) hideFor(B.hideAfterErrorS);
        else hiddenReason();
        resolve();
      };
      let asked: Promise<boolean>;
      try {
        asked = Promise.resolve(ctx.platform.hasAdblock());
      } catch {
        asked = Promise.resolve(false);
      }
      asked.then(
        (v) => answer(v === true),
        () => answer(false),
      );
      if (!settled) timer = setTimer(() => answer(false), ADBLOCK_CHECK_MAX_MS);
    });
  }

  /** Error codes that say something about the whole session. */
  function noteErrorCode(type: AdType, code: string): void {
    if (code === 'adblock') {
      adblockSuspected = true;
      hideFor(B.hideAfterErrorS);
    } else if (code === 'adsDisabled' && (type === 'rewarded' || offlineModeKnownOff())) {
      // Docs: adsDisabled = "ads are not available for this session" (Basic Launch, Kids mode, and
      // offline mode, where only rewarded ads are available). So a midgame adsDisabled switches
      // rewarded ads off too, unless this may be the CrazyGames app's offline copy.
      disableForSession();
    }
  }

  /** The platform says this is NOT the offline app copy (unknown counts as "may be"). */
  function offlineModeKnownOff(): boolean {
    try {
      const fn = ctx.platform.isOfflineMode;
      return typeof fn === 'function' && fn.call(ctx.platform) === false;
    } catch {
      return false;
    }
  }

  // ------------------------------------------------------------------ request lifecycle
  function clearSafety(): void {
    if (safetyTimer !== null) {
      clearTimer(safetyTimer);
      safetyTimer = null;
    }
  }

  function armSafety(req: Pending): void {
    clearSafety();
    if (!(safetyMs > 0)) return;
    safetyTimer = setTimer(() => {
      safetyTimer = null;
      timeout(req);
    }, safetyMs);
  }

  function hold(req: Pending): void {
    req.holding = true;
    ctx.gameplay.block('ad');
    ctx.ui.setAdBusy(true);
  }

  /**
   * Unmute, spinner off, timer off. Returns whether this request was holding the game; the caller
   * unblocks AFTER its callbacks, so a panel opened by onDone ('surface:ready' -> hub) blocks before
   * the ad lets go: no zero-length start/stop pair.
   */
  function letGo(req: Pending): boolean {
    clearSafety();
    if (muted) {
      muted = false;
      ctx.audio.setAdMuted(false);
    }
    const was = req.holding;
    if (was) {
      req.holding = false;
      ctx.ui.setAdBusy(false);
    }
    return was;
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

  function onStarted(req: Pending): void {
    if (req.settled || req.started) return;
    req.started = true;
    // A late start after the safety timeout: the ad is playing now, so pause the game again.
    if (!req.holding) hold(req);
    muted = true;
    ctx.audio.setAdMuted(true);
    ctx.bus.emit('ad:started', { type: req.type });
    armSafety(req);
  }

  function finish(req: Pending): void {
    if (req.settled) return;
    req.settled = true;
    const was = letGo(req);
    try {
      finishInner(req);
    } finally {
      if (was) ctx.gameplay.unblock('ad');
    }
  }

  function finishInner(req: Pending): void {
    if (req.type === 'rewarded') {
      // The callback reports whether it granted anything (QA R2-26: a late adFinished after the
      // cave-in or the ride is over grants nothing, so no animation, no cooldown, no "watched").
      let granted = true;
      if (req.onReward) {
        try {
          granted = req.onReward() !== false;
        } catch (err) {
          granted = false;
          console.error('[ads] onReward threw', err);
        }
      }
      if (granted) {
        ctx.state.trip.rewardedWatched = true;
        startCooldown(req.placement);
        if (req.placement) ctx.bus.emit('reward:granted', { placement: req.placement });
      }
      ctx.bus.emit('ad:finished', { type: 'rewarded', placement: req.placement, rewarded: granted });
    } else {
      ctx.bus.emit('ad:finished', { type: 'midgame', rewarded: false });
    }
    // After a safety timeout onDone already ran (the hub is open, the game went on).
    if (!req.timedOut && req.onDone) req.onDone();
  }

  function fail(req: Pending, code: string): void {
    if (req.settled) return;
    req.settled = true;
    const was = letGo(req);
    try {
      if (req.timedOut) noteErrorCode(req.type, code);
      else failInner(req, code);
    } finally {
      if (was) ctx.gameplay.unblock('ad');
    }
  }

  /** The no-reward path (adError, or the safety timeout). */
  function failInner(req: Pending, code: string): void {
    // Session-wide meaning first (adsDisabled / adblock), so 'ads:hiddenChanged' carries the right reason.
    noteErrorCode(req.type, code);
    if (req.type === 'rewarded') {
      toastEv.key = toastKeyFor(code);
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

  /** The SDK stayed silent for AD_SAFETY_MS: give the game back, keep listening for late callbacks. */
  function timeout(req: Pending): void {
    if (req.settled || !req.holding) return;
    const first = !req.timedOut;
    req.timedOut = true;
    letGo(req);
    try {
      if (first) failInner(req, 'timeout');
    } finally {
      ctx.gameplay.unblock('ad');
    }
  }

  function begin(req: Pending): void {
    // A request that timed out and is still waiting for late callbacks is abandoned now.
    if (cur && !cur.settled) {
      cur.settled = true;
      letGo(cur);
    }
    cur = req;
    muted = false;
    hold(req);
    ctx.bus.emit('ad:requested', { type: req.type, placement: req.placement });
    if (forced) {
      fail(req, 'adsDisabled');
      return;
    }
    armSafety(req);
    const cb: AdCallbacks = {
      adStarted: () => onStarted(req),
      adFinished: () => finish(req),
      adError: (e) => fail(req, e && typeof e.code === 'string' && e.code ? e.code : 'other'),
    };
    try {
      ctx.platform.requestAd(req.type, cb);
    } catch (err) {
      console.warn('[ads] requestAd threw', err);
      fail(req, 'other');
    }
  }

  const busyNow = (): boolean => cur !== null && cur.holding;

  // ------------------------------------------------------------------ midgame
  function cinematicActive(): boolean {
    const gp = ctx.gameplay as Partial<{ has(reason: string): boolean }>;
    if (typeof gp.has === 'function' && gp.has('cinematic')) return true;
    const ch = ctx.characters;
    return !!(ch && ch.cinematic);
  }

  function midgameEligible(): boolean {
    if (busyNow()) return false;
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

  // ------------------------------------------------------------------ return card ×2 window
  function closeOfflineWindow(): void {
    offlineWindow = false;
  }

  /**
   * The card is up (it blocks gameplay while it is, QA R2-11), wherever the save left the miner.
   * A player action seen meanwhile (the block should stop them all) closes the offer for good.
   */
  function offerOpen(): boolean {
    if (!offlinePending || !offlineWindow) return false;
    const p = ctx.player;
    if (cinematicActive() || (p && (p.mode === 'dig' || p.lift.state !== 'none'))) {
      offlineWindow = false;
      return false;
    }
    return true;
  }

  ctx.bus.on('surface:left', () => {
    leftSurface = true;
    offlineWindow = false;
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
    begin({
      type: 'midgame',
      placement: undefined,
      onReward: null,
      onNoReward: null,
      onDone: emitReady,
      started: false,
      settled: false,
      timedOut: false,
      holding: false,
    });
  });

  // Return card ×2 is only on offer while the card is up (SPEC §16 placement 4). The card blocks
  // gameplay (QA R2-11); a dig, step, lift call or ride that still gets through closes it for good.
  ctx.bus.on('offline:earnings', (p) => {
    offlinePending = p.coins > 0;
    offlineWindow = offlinePending;
  });
  ctx.bus.on('offline:collected', () => {
    offlinePending = false;
    offlineWindow = false;
  });
  ctx.bus.on('player:digStart', closeOfflineWindow);
  ctx.bus.on('block:hit', closeOfflineWindow);
  ctx.bus.on('player:moved', closeOfflineWindow);
  ctx.bus.on('lift:called', closeOfflineWindow);
  ctx.bus.on('lift:rideStart', closeOfflineWindow);

  // ------------------------------------------------------------------ public API
  const api: AdsImpl = {
    get busy(): boolean {
      return busyNow();
    },
    get adsHidden(): boolean {
      return isHidden();
    },
    get hiddenReason(): AdsHiddenReason | null {
      return hiddenReason();
    },
    get sessionDisabled(): boolean {
      return sessionOff;
    },
    get fullTrips(): number {
      return fullTrips;
    },
    get forcedErrors(): boolean {
      return forced;
    },
    get pending(): AdType | null {
      return cur && cur.holding ? cur.type : null;
    },
    get offlineOfferOpen(): boolean {
      return offerOpen() && !isHidden();
    },

    endOfflineOffer(): void {
      offlineWindow = false;
    },

    rewardedVisible(placement: RewardedPlacement): boolean {
      if (busyNow() || isHidden()) return false;
      // The startup hasAdblock() check has not answered yet: no button until we know.
      if (adblockChecking) return false;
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
          return offerOpen();
        default:
          return false;
      }
    },

    /** Seconds until the placement is offered again (0 if ready; Infinity while ads are off for the session). */
    cooldownLeftS(placement: RewardedPlacement): number {
      if (sessionOff) return FOREVER;
      const t = now();
      let ready = 0;
      if (placement === 'oreBoost') ready = Math.max(readAt(COOLDOWN.oreBoostReadyAt), readAt(COOLDOWN.oreBoostUntil));
      else if (placement === 'skipRide') ready = readAt(COOLDOWN.skipRideReadyAt);
      else if (placement === 'keepBackpack') ready = readAt(COOLDOWN.keepBackpackReadyAt);
      ready = Math.max(ready, readAt(COOLDOWN.adsHiddenUntil));
      return Math.max(0, (ready - t) / 1000);
    },

    requestRewarded(placement: RewardedPlacement, onReward: () => void, onNoReward?: (code: string) => void): void {
      if (busyNow()) return; // one at a time: no chained ads
      if (!api.rewardedVisible(placement)) {
        if (onNoReward) onNoReward('unavailable');
        return;
      }
      begin({
        type: 'rewarded',
        placement,
        onReward,
        onNoReward: onNoReward ?? null,
        onDone: null,
        started: false,
        settled: false,
        timedOut: false,
        holding: false,
      });
    },

    forceErrors(on: boolean): void {
      forced = !!on;
      if (!forced && sessionOffForced) {
        sessionOffForced = false;
        sessionOff = false;
        hiddenReason();
      }
    },

    midgameEligible,

    init(): Promise<void> {
      if (initStarted) return Promise.resolve();
      initStarted = true;
      hiddenReason(); // announce a hide carried over in the save, or ads off from the start
      return checkAdblock();
    },
  };

  if (!opts.manualInit) {
    // After the factory returns (platform exists already; no other system is touched).
    void Promise.resolve().then(() => api.init());
  }
  return api;
}
