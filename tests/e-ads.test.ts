/**
 * Lane E: ad manager (SPEC §16, §20.2): reward only inside adFinished, none on adError; mute only
 * on adStarted; rewarded buttons hidden 10 min after an error or when hasAdblock() is true; no
 * chained requests; placement rules; midgame suppressed before 3 min, before a full trip, after a
 * revive offer or a rewarded watch, during the cinematic; happytime once per reason.
 * Phase 4: no short start watchdog, a long safety timeout with late callbacks honoured (R1-10);
 * 'adsDisabled' hides rewarded buttons for the session (R1-06); the hidden reason (R1-19); the
 * return card ×2 only while the card is up (R1-07, R2-11).
 * Round 2: the adError toast names what happens next (R2-04), ?mockAds=basic, a midgame
 * 'adsDisabled' outside offline mode, and a late adFinished that grants nothing (R2-26).
 */
import { describe, expect, it } from 'vitest';
import { BALANCE } from '../src/config/balance';
import type { AudioApi, LiftView, PlayerMode, UiApi } from '../src/core/contracts';
import type { GameEvents } from '../src/core/events';
import type { RewardedPlacement } from '../src/core/ids';
import { COOLDOWN } from '../src/core/state';
import { FakePlatform, createTestCtx, noopAudio, noopPlayer, noopUi } from '../src/core/testing';
import { ADBLOCK_CHECK_MAX_MS, AD_SAFETY_MS, createAds, type AdsHiddenChanged, type AdsImpl } from '../src/platform/ads';
import { createGameplay, type GameplayImpl } from '../src/platform/gameplay';
import { MockPlatform } from '../src/platform/mock';
import { FakeDocument, FakeEvent, isShown, type FakeElement } from '../src/ui/dev/fakeDom';
import { en } from '../src/ui/i18n/en';
import type { Kit } from '../src/ui/kit';
import { CaveInPanel } from '../src/ui/panels/caveIn';
import { ReturnCard } from '../src/ui/panels/returnCard';
import { RideOverlay, rideDownFromHub } from '../src/ui/panels/ride';

const MIN = 60;

interface Rig {
  ctx: ReturnType<typeof createTestCtx>;
  ads: AdsImpl;
  gameplay: GameplayImpl;
  platform: FakePlatform;
  player: { lift: LiftView; atSurface: boolean; mode: PlayerMode };
  audioCalls: boolean[];
  busyCalls: boolean[];
  log: { name: string; p: Record<string, unknown> }[];
  timers: { fn: () => void; ms: number; cleared: boolean }[];
}

function rig(opts: { adMode?: FakePlatform['adMode']; adblock?: boolean; unavailable?: boolean } = {}): Rig {
  const ctx = createTestCtx();
  const platform = ctx.platform as FakePlatform;
  platform.adMode = opts.adMode ?? 'pending';
  platform.adblock = !!opts.adblock;
  if (opts.unavailable !== undefined) Object.assign(platform, { adsUnavailable: () => opts.unavailable });
  const audioCalls: boolean[] = [];
  const busyCalls: boolean[] = [];
  const audio: AudioApi = { ...noopAudio(), setAdMuted: (on: boolean) => void audioCalls.push(on) };
  const ui: UiApi = { ...noopUi(), setAdBusy: (on: boolean) => void busyCalls.push(on) };
  ctx.audio = audio;
  ctx.ui = ui;
  const lift: LiftView = { state: 'none', t: 0, durationS: 0, cageY: 0, remainingS: 0 };
  const player = Object.assign(noopPlayer(), { lift, atSurface: true, mode: 'idle' as PlayerMode });
  ctx.player = player;
  const gameplay = createGameplay(ctx);
  ctx.gameplay = gameplay;
  gameplay.begin();
  const timers: Rig['timers'] = [];
  const ads = createAds(ctx, {
    manualInit: true,
    setTimer: (fn, ms) => {
      const h = { fn, ms, cleared: false };
      timers.push(h);
      return h;
    },
    clearTimer: (h) => {
      (h as { cleared: boolean }).cleared = true;
    },
  });
  ctx.ads = ads;
  const log: Rig['log'] = [];
  const names = ['reward:granted', 'toast', 'ads:hiddenChanged', 'surface:ready', 'ad:requested', 'ad:started', 'ad:finished', 'ad:error'] as const;
  for (const n of names) ctx.bus.on(n, (p: GameEvents[typeof n]) => log.push({ name: n, p: { ...(p as object) } as Record<string, unknown> }));
  return { ctx, ads, gameplay, platform, player, audioCalls, busyCalls, log, timers };
}

const pending = (r: Rig) => r.platform.pending[r.platform.pending.length - 1].cb;
const adCalls = (r: Rig) => r.platform.calls.filter((c) => c.startsWith('requestAd'));
const sdkGameplay = (r: Rig) => r.platform.calls.filter((c) => c === 'gameplayStart' || c === 'gameplayStop');

/** Make the next grade:done midgame-eligible: > 3 min session, one full trip done. */
function fullTripAfter3Min(r: Rig): void {
  r.ctx.clock.advance(3 * MIN + 5);
  r.ctx.bus.emit('surface:left', {});
  r.ctx.bus.emit('surface:arrived', { depthGained: 20, oreValue: 50, finds: 0, maxDepth: 20 });
}

describe('rewarded ads', () => {
  it('grants the reward only inside adFinished, with the full pause/mute/spinner flow', () => {
    const r = rig();
    let rewarded = 0;
    let noReward = 0;
    r.ads.requestRewarded('keepBackpack', () => rewarded++, () => noReward++);
    // Requested: paused, spinner, NOT muted, no reward yet.
    expect(r.ads.busy).toBe(true);
    expect(r.gameplay.active).toBe(false);
    expect(r.busyCalls).toEqual([true]);
    expect(r.audioCalls).toEqual([]);
    expect(rewarded).toBe(0);
    expect(sdkGameplay(r)).toEqual(['gameplayStart', 'gameplayStop']);
    const cb = pending(r);
    cb.adStarted!();
    expect(r.audioCalls).toEqual([true]);
    expect(rewarded).toBe(0);
    expect(r.ctx.state.trip.rewardedWatched).toBe(false);
    cb.adFinished!();
    expect(rewarded).toBe(1);
    expect(noReward).toBe(0);
    expect(r.audioCalls).toEqual([true, false]);
    expect(r.busyCalls).toEqual([true, false]);
    expect(r.gameplay.active).toBe(true);
    expect(r.ads.busy).toBe(false);
    expect(r.ctx.state.trip.rewardedWatched).toBe(true);
    expect(r.log.filter((e) => e.name === 'reward:granted')).toEqual([{ name: 'reward:granted', p: { placement: 'keepBackpack' } }]);
    // Placement cooldown started: 5 min.
    expect(r.ads.rewardedVisible('keepBackpack')).toBe(false);
    expect(r.ads.cooldownLeftS('keepBackpack')).toBeCloseTo(BALANCE.ads.keepBackpackCooldownS, 3);
    r.ctx.clock.advance(BALANCE.ads.keepBackpackCooldownS);
    expect(r.ads.rewardedVisible('keepBackpack')).toBe(true);
    // Late or duplicate callbacks never pay twice.
    cb.adFinished!();
    cb.adStarted!();
    expect(rewarded).toBe(1);
    expect(r.audioCalls).toEqual([true, false]);
  });

  it('gives no reward on adError: toast, hide every rewarded button for 10 min, onNoReward', () => {
    const r = rig();
    let rewarded = 0;
    const codes: string[] = [];
    r.ads.requestRewarded('keepBackpack', () => rewarded++, (c) => codes.push(c));
    const cb = pending(r);
    cb.adError!({ code: 'unfilled', message: 'none' });
    expect(rewarded).toBe(0);
    expect(codes).toEqual(['unfilled']);
    expect(r.audioCalls).toEqual([]); // never muted: the ad never started
    expect(r.gameplay.active).toBe(true);
    expect(r.ctx.state.trip.rewardedWatched).toBe(false);
    expect(r.log.filter((e) => e.name === 'reward:granted')).toEqual([]);
    expect(r.log.find((e) => e.name === 'toast')!.p.key).toBe('ads.noAd');
    expect(r.ads.adsHidden).toBe(true);
    const hidden = r.log.filter((e) => e.name === 'ads:hiddenChanged');
    expect(hidden[0].p.hidden).toBe(true);
    expect(r.ctx.state.cooldowns[COOLDOWN.adsHiddenUntil]).toBe(r.ctx.clock.now() + BALANCE.ads.hideAfterErrorS * 1000);
    for (const p of ['oreBoost', 'skipRide', 'keepBackpack', 'offlineDouble'] as RewardedPlacement[]) expect(r.ads.rewardedVisible(p)).toBe(false);
    // A late adFinished after the error is ignored.
    cb.adFinished!();
    expect(rewarded).toBe(0);
    // Back after 10 minutes, announced.
    r.ctx.clock.advance(BALANCE.ads.hideAfterErrorS - 1);
    expect(r.ads.adsHidden).toBe(true);
    r.ctx.clock.advance(1);
    expect(r.ads.adsHidden).toBe(false);
    expect(r.ads.rewardedVisible('keepBackpack')).toBe(true);
    expect(r.log.filter((e) => e.name === 'ads:hiddenChanged').pop()!.p.hidden).toBe(false);
  });

  it('mutes only on adStarted, and unmutes on error after a start', () => {
    const r = rig();
    r.ads.requestRewarded('keepBackpack', () => {});
    expect(r.audioCalls).toEqual([]);
    pending(r).adStarted!();
    expect(r.audioCalls).toEqual([true]);
    pending(r).adError!({ code: 'other' });
    expect(r.audioCalls).toEqual([true, false]);
  });

  it('never chains: a request while one is pending is ignored', () => {
    const r = rig();
    let a = 0;
    let b = 0;
    r.ads.requestRewarded('keepBackpack', () => a++);
    r.ads.requestRewarded('keepBackpack', () => b++);
    r.ads.requestRewarded('offlineDouble', () => b++);
    expect(adCalls(r)).toEqual(['requestAd:rewarded']);
    pending(r).adStarted!();
    pending(r).adFinished!();
    expect(a).toBe(1);
    expect(b).toBe(0);
  });

  it('hides rewarded buttons for 10 min when hasAdblock() is true at startup', async () => {
    const r = rig({ adblock: true });
    expect(r.ads.rewardedVisible('keepBackpack')).toBe(true);
    await r.ads.init();
    expect(r.ads.adsHidden).toBe(true);
    expect(r.ads.rewardedVisible('keepBackpack')).toBe(false);
    expect(r.ctx.state.cooldowns[COOLDOWN.adsHiddenUntil]).toBe(r.ctx.clock.now() + BALANCE.ads.hideAfterErrorS * 1000);
    // No adblock: nothing hidden.
    const ok = rig({ adblock: false });
    await ok.ads.init();
    expect(ok.ads.adsHidden).toBe(false);
  });

  it('forceErrors(on) runs the Basic Launch path without touching the SDK', () => {
    const r = rig({ adMode: 'finish' });
    r.ads.forceErrors(true);
    let rewarded = 0;
    let failed = '';
    r.ads.requestRewarded('keepBackpack', () => rewarded++, (c) => (failed = c));
    expect(adCalls(r)).toEqual([]);
    expect(rewarded).toBe(0);
    expect(failed).toBe('adsDisabled');
    expect(r.gameplay.active).toBe(true);
    expect(r.ads.busy).toBe(false);
    expect(r.ads.adsHidden).toBe(true);
    expect(r.ads.hiddenReason).toBe('disabled');
    // The debug switch off again: ads come back once the plain 10 min error hide is over.
    r.ads.forceErrors(false);
    expect(r.ads.sessionDisabled).toBe(false);
    r.ctx.clock.advance(BALANCE.ads.hideAfterErrorS);
    expect(r.ads.rewardedVisible('keepBackpack')).toBe(true);
  });

  it('a throwing platform.requestAd fails cleanly', () => {
    const r = rig();
    r.platform.requestAd = () => {
      throw new Error('boom');
    };
    let code = '';
    r.ads.requestRewarded('keepBackpack', () => {}, (c) => (code = c));
    expect(code).toBe('other');
    expect(r.ads.busy).toBe(false);
    expect(r.gameplay.active).toBe(true);
  });
});

describe('slow SDK: no start watchdog, a long safety timeout, late callbacks honoured (R1-10)', () => {
  const live = (r: Rig) => r.timers.filter((x) => !x.cleared);

  it('keeps the game blocked until the SDK answers; the only timer is the long safety net', () => {
    expect(AD_SAFETY_MS).toBeGreaterThanOrEqual(90_000);
    const r = rig();
    let rewarded = 0;
    r.ads.requestRewarded('keepBackpack', () => rewarded++);
    expect(live(r).map((t) => t.ms)).toEqual([AD_SAFETY_MS]);
    // A 30 s fill: still blocked, spinner up, nothing failed.
    r.ctx.clock.advance(30);
    expect(r.ads.busy).toBe(true);
    expect(r.gameplay.active).toBe(false);
    expect(r.log.some((e) => e.name === 'ad:error')).toBe(false);
    pending(r).adStarted!();
    expect(live(r).map((t) => t.ms)).toEqual([AD_SAFETY_MS]); // re-armed from adStarted
    pending(r).adFinished!();
    expect(rewarded).toBe(1);
    expect(live(r)).toEqual([]);
    expect(sdkGameplay(r)).toEqual(['gameplayStart', 'gameplayStop', 'gameplayStart']);
  });

  it('safety timeout releases the game; a late adStarted re-blocks and a late adFinished pays exactly once', () => {
    const r = rig();
    let rewarded = 0;
    const codes: string[] = [];
    r.ads.requestRewarded('keepBackpack', () => rewarded++, (c) => codes.push(c));
    live(r)[0].fn(); // 120 s of silence
    expect(codes).toEqual(['timeout']);
    expect(r.gameplay.active).toBe(true);
    expect(r.ads.busy).toBe(false);
    expect(r.busyCalls).toEqual([true, false]);
    expect(r.log.filter((e) => e.name === 'toast').length).toBe(1);
    expect(r.ads.hiddenReason).toBe('error');
    // The ad finally starts: pause, mute and spinner again.
    pending(r).adStarted!();
    expect(r.gameplay.active).toBe(false);
    expect(r.ads.busy).toBe(true);
    expect(r.audioCalls).toEqual([true]);
    expect(r.busyCalls).toEqual([true, false, true]);
    pending(r).adFinished!();
    expect(rewarded).toBe(1);
    expect(r.log.filter((e) => e.name === 'reward:granted').length).toBe(1);
    expect(r.ctx.state.trip.rewardedWatched).toBe(true);
    expect(r.gameplay.active).toBe(true);
    expect(r.audioCalls).toEqual([true, false]);
    expect(r.busyCalls).toEqual([true, false, true, false]);
    // Duplicates change nothing; no second toast, no second no-reward.
    pending(r).adFinished!();
    pending(r).adError!({ code: 'other' });
    pending(r).adStarted!();
    expect(rewarded).toBe(1);
    expect(codes).toEqual(['timeout']);
    expect(r.log.filter((e) => e.name === 'toast').length).toBe(1);
    const seq = sdkGameplay(r);
    expect(seq).toEqual(['gameplayStart', 'gameplayStop', 'gameplayStart', 'gameplayStop', 'gameplayStart']);
  });

  it('a late adFinished without adStarted still pays once and never unblocks twice', () => {
    const r = rig();
    let rewarded = 0;
    r.ads.requestRewarded('keepBackpack', () => rewarded++);
    live(r)[0].fn();
    r.gameplay.block('panel:caveIn'); // the player is in a panel when the late callback lands
    pending(r).adFinished!();
    expect(rewarded).toBe(1);
    expect(r.gameplay.has('panel:caveIn')).toBe(true);
    expect(r.gameplay.active).toBe(false); // the stale callback did not release the panel's block
    r.gameplay.unblock('panel:caveIn');
    const seq = sdkGameplay(r);
    for (let i = 1; i < seq.length; i++) expect(seq[i]).not.toBe(seq[i - 1]);
  });

  it('a safety timeout after adStarted releases once; the late finish then pays', () => {
    const r = rig();
    let rewarded = 0;
    r.ads.requestRewarded('keepBackpack', () => rewarded++);
    pending(r).adStarted!();
    live(r)[0].fn(); // no adFinished 120 s after the start
    expect(r.gameplay.active).toBe(true);
    expect(r.audioCalls).toEqual([true, false]);
    pending(r).adFinished!();
    expect(rewarded).toBe(1);
    expect(r.gameplay.active).toBe(true);
  });

  it('midgame: the timeout releases the hub once; late callbacks never release it again', () => {
    const r = rig();
    fullTripAfter3Min(r);
    r.ctx.bus.emit('grade:done', {});
    live(r)[0].fn();
    expect(r.log.filter((e) => e.name === 'surface:ready').length).toBe(1);
    expect(r.log.some((e) => e.name === 'toast')).toBe(false); // midgame: no toast, no hiding
    expect(r.ads.adsHidden).toBe(false);
    pending(r).adStarted!();
    expect(r.gameplay.active).toBe(false);
    pending(r).adFinished!();
    expect(r.gameplay.active).toBe(true);
    expect(r.log.filter((e) => e.name === 'surface:ready').length).toBe(1);
  });

  it('a new request abandons a timed-out one: its stale callbacks are ignored', () => {
    const r = rig();
    let first = 0;
    let second = 0;
    r.ads.requestRewarded('keepBackpack', () => first++);
    const stale = pending(r);
    live(r)[0].fn();
    r.ctx.clock.advance(BALANCE.ads.hideAfterErrorS); // buttons back after the 10 min hide
    r.ads.requestRewarded('keepBackpack', () => second++);
    expect(r.ads.busy).toBe(true);
    stale.adStarted!();
    stale.adFinished!();
    expect(first).toBe(0);
    expect(r.ads.busy).toBe(true); // the stale finish did not release the new request
    expect(r.gameplay.active).toBe(false);
    pending(r).adStarted!();
    pending(r).adFinished!();
    expect(second).toBe(1);
    expect(r.gameplay.active).toBe(true);
  });

  it("a late 'adsDisabled' after a timeout still switches rewarded ads off for the session", () => {
    const r = rig();
    r.ads.requestRewarded('keepBackpack', () => {});
    live(r)[0].fn();
    pending(r).adError!({ code: 'adsDisabled' });
    expect(r.ads.sessionDisabled).toBe(true);
    expect(r.log.filter((e) => e.name === 'toast').length).toBe(1);
  });
});

describe("rewarded buttons when ads can't work this session (R1-06)", () => {
  it("'adsDisabled' hides every rewarded button for the rest of the session, coin options stay", () => {
    const r = rig();
    const codes: string[] = [];
    r.ads.requestRewarded('keepBackpack', () => {}, (c) => codes.push(c));
    pending(r).adError!({ code: 'adsDisabled', message: 'Basic Launch' });
    expect(codes).toEqual(['adsDisabled']);
    // The toast matches the session-wide hide (R2-04), not "try again later".
    expect(r.log.find((e) => e.name === 'toast')!.p.key).toBe('ads.noAdSession');
    expect(r.ads.sessionDisabled).toBe(true);
    expect(r.ads.hiddenReason).toBe('disabled');
    r.ctx.bus.emit('offline:earnings', { coins: 500, awayS: 3600, cappedS: 3600, passedBy: [] });
    for (const minutes of [0, 11, 60, 600]) {
      r.ctx.clock.advance(minutes * MIN);
      expect(r.ads.adsHidden).toBe(true); // the inline notice beside the coin options
      for (const p of ['oreBoost', 'skipRide', 'keepBackpack', 'offlineDouble'] as RewardedPlacement[]) expect(r.ads.rewardedVisible(p)).toBe(false);
      expect(r.ads.cooldownLeftS('keepBackpack')).toBe(Number.POSITIVE_INFINITY);
    }
    const ev = r.log.filter((e) => e.name === 'ads:hiddenChanged');
    expect(ev.length).toBe(1); // announced once, never flips back
    expect(ev[0].p).toEqual({ hidden: true, until: Number.POSITIVE_INFINITY, reason: 'disabled' });
    // Nothing is requested any more; a request reports 'unavailable' without touching the SDK.
    let code = '';
    r.ads.requestRewarded('keepBackpack', () => {}, (c) => (code = c));
    expect(code).toBe('unavailable');
    expect(adCalls(r).length).toBe(1);
  });

  it('other error codes keep the 10 minute hide', () => {
    for (const code of ['unfilled', 'adCooldown', 'other']) {
      const r = rig();
      r.ads.requestRewarded('keepBackpack', () => {});
      pending(r).adError!({ code });
      expect(r.ads.sessionDisabled).toBe(false);
      expect(r.ads.hiddenReason).toBe('error');
      r.ctx.clock.advance(BALANCE.ads.hideAfterErrorS);
      expect(r.ads.rewardedVisible('keepBackpack')).toBe(true);
    }
  });

  it("a midgame 'adsDisabled' does not switch rewarded ads off (offline mode may still have them)", () => {
    const r = rig();
    fullTripAfter3Min(r);
    r.ctx.bus.emit('grade:done', {});
    pending(r).adError!({ code: 'adsDisabled' });
    expect(r.ads.sessionDisabled).toBe(false);
    expect(r.ads.rewardedVisible('keepBackpack')).toBe(true);
  });

  it("a midgame 'adsDisabled' outside the app's offline mode switches rewarded ads off too (R2-04)", () => {
    for (const offline of [false, true]) {
      const r = rig();
      Object.assign(r.platform, { isOfflineMode: () => offline });
      fullTripAfter3Min(r);
      r.ctx.bus.emit('grade:done', {});
      pending(r).adError!({ code: 'adsDisabled' });
      // Docs: only offline mode keeps rewarded ads after 'adsDisabled'.
      expect(r.ads.sessionDisabled).toBe(!offline);
      expect(r.ads.rewardedVisible('keepBackpack')).toBe(offline);
      expect(r.log.some((e) => e.name === 'toast')).toBe(false); // midgame errors never toast
      expect(r.log.filter((e) => e.name === 'surface:ready').length).toBe(1);
    }
  });

  it('the adError toast matches what happens next: session off, ad blocker, or try again later (R2-04)', () => {
    const cases: [string, string, string | null][] = [
      ['adsDisabled', 'ads.noAdSession', 'disabled'],
      ['adblock', 'ads.noAdBlock', 'adblock'],
      ['unfilled', 'ads.noAd', 'error'],
      ['adCooldown', 'ads.noAd', 'error'],
      ['other', 'ads.noAd', 'error'],
    ];
    for (const [code, key, reason] of cases) {
      const r = rig();
      r.ads.requestRewarded('oreBoost', () => {});
      pending(r).adError!({ code });
      const toasts = r.log.filter((e) => e.name === 'toast');
      expect(toasts.map((e) => e.p.key), code).toEqual([key]);
      expect(r.ads.hiddenReason, code).toBe(reason);
    }
    // The safety timeout keeps the transient wording.
    const t = rig();
    t.ads.requestRewarded('oreBoost', () => {});
    t.timers.filter((x) => !x.cleared)[0].fn();
    expect(t.log.filter((e) => e.name === 'toast').map((e) => e.p.key)).toEqual(['ads.noAd']);
  });

  it('MockPlatform ?mockAds=basic is real Basic Launch: buttons shown, the first tap errors adsDisabled, then gone (R2-04)', async () => {
    const env = { search: '?mockAds=basic', language: 'en', storage: null, matchMedia: null, screenMin: 0, maxTouchPoints: 0 };
    const timers: (() => void)[] = [];
    const mock = new MockPlatform({ env, setTimer: (fn) => void timers.push(fn) });
    expect(mock.adMode).toBe('basic');
    expect(mock.adsUnavailable()).toBe(false); // no up-front signal, like the real SDK
    const ctx = createTestCtx({ platform: mock });
    ctx.player = Object.assign(noopPlayer(), { atSurface: true });
    const gameplay = createGameplay(ctx);
    ctx.gameplay = gameplay;
    gameplay.begin();
    const ads = createAds(ctx, { manualInit: true });
    const toasts: string[] = [];
    ctx.bus.on('toast', (p) => void toasts.push(p.key));
    await ads.init();
    expect(ads.rewardedVisible('oreBoost')).toBe(true);
    const codes: string[] = [];
    let rewarded = 0;
    ads.requestRewarded('oreBoost', () => rewarded++, (c) => codes.push(c));
    expect(ads.busy).toBe(true);
    for (const fn of timers.splice(0)) fn(); // the mock's 150 ms error
    expect(codes).toEqual(['adsDisabled']);
    expect(rewarded).toBe(0);
    expect(toasts).toEqual(['ads.noAdSession']);
    expect(ads.hiddenReason).toBe('disabled');
    for (const p of ['oreBoost', 'skipRide', 'keepBackpack', 'offlineDouble'] as RewardedPlacement[]) expect(ads.rewardedVisible(p)).toBe(false);
    expect(gameplay.active).toBe(true);
  });

  it('a platform that knows up front that ads cannot work: no rewarded button from boot', () => {
    const r = rig({ unavailable: true });
    expect(r.ads.sessionDisabled).toBe(true);
    expect(r.ads.adsHidden).toBe(true);
    expect(r.ads.hiddenReason).toBe('disabled');
    expect(r.ads.rewardedVisible('oreBoost')).toBe(false);
    const ok = rig({ unavailable: false });
    expect(ok.ads.rewardedVisible('oreBoost')).toBe(true);
  });

  it('MockPlatform: the default (SDK missing / disabled environment) has no ads; ?mockAds=ok does', () => {
    const env = { search: '', language: 'en', storage: null, matchMedia: null, screenMin: 0, maxTouchPoints: 0 };
    expect(new MockPlatform({ env }).adsUnavailable()).toBe(true);
    expect(new MockPlatform({ env: { ...env, search: '?mockAds=ok' } }).adsUnavailable()).toBe(false);
    expect(new MockPlatform({ env: { ...env, search: '?mockAds=error' } }).adsUnavailable()).toBe(false);
    for (const [search, hidden] of [['', true], ['?mockAds=ok', false]] as const) {
      const ctx = createTestCtx({ platform: new MockPlatform({ env: { ...env, search } }) });
      const ads = createAds(ctx, { manualInit: true });
      expect(ads.adsHidden).toBe(hidden);
      expect(ads.rewardedVisible('keepBackpack')).toBe(!hidden);
    }
  });
});

describe('why rewarded buttons are hidden (R1-19)', () => {
  const reasons = (r: Rig) => r.log.filter((e) => e.name === 'ads:hiddenChanged').map((e) => (e.p as unknown as AdsHiddenChanged).reason);

  it("hasAdblock() at startup -> 'adblock', on the getter and on 'ads:hiddenChanged'", async () => {
    const r = rig({ adblock: true });
    await r.ads.init();
    expect(r.ads.hiddenReason).toBe('adblock');
    expect(reasons(r)).toEqual(['adblock']);
    // 10 min later the adblocker is still on: asked again, hidden throughout (no flash of buttons).
    r.ctx.clock.advance(BALANCE.ads.hideAfterErrorS);
    expect(r.ads.adsHidden).toBe(true);
    expect(r.ads.rewardedVisible('keepBackpack')).toBe(false);
    await Promise.resolve();
    await Promise.resolve();
    expect(r.ads.hiddenReason).toBe('adblock');
    // Turned off: buttons come back after the next check.
    r.platform.adblock = false;
    r.ctx.clock.advance(BALANCE.ads.hideAfterErrorS);
    expect(r.ads.adsHidden).toBe(true); // still asking
    await Promise.resolve();
    await Promise.resolve();
    expect(r.ads.hiddenReason).toBe(null);
    expect(r.ads.rewardedVisible('keepBackpack')).toBe(true);
    expect(reasons(r)).toEqual(['adblock', null]);
  });

  it("an 'adblock' error code -> 'adblock'; a plain error -> 'error'", () => {
    const a = rig();
    a.ads.requestRewarded('keepBackpack', () => {});
    pending(a).adError!({ code: 'adblock' });
    expect(a.ads.hiddenReason).toBe('adblock');
    expect(reasons(a)).toEqual(['adblock']);
    const e = rig();
    e.ads.requestRewarded('keepBackpack', () => {});
    pending(e).adError!({ code: 'unfilled' });
    expect(e.ads.hiddenReason).toBe('error');
    expect(reasons(e)).toEqual(['error']);
  });

  it('no rewarded button while the startup adblock check is still running, and no notice either', async () => {
    const r = rig();
    let answer: (v: boolean) => void = () => {};
    r.platform.hasAdblock = () => new Promise<boolean>((res) => (answer = res));
    const done = r.ads.init();
    expect(r.ads.rewardedVisible('keepBackpack')).toBe(false);
    expect(r.ads.adsHidden).toBe(false);
    answer(false);
    await done;
    expect(r.ads.rewardedVisible('keepBackpack')).toBe(true);
  });

  it('a hasAdblock() that never answers stops holding the buttons back; a late "yes" still hides them', async () => {
    const r = rig();
    let answer: (v: boolean) => void = () => {};
    r.platform.hasAdblock = () => new Promise<boolean>((res) => (answer = res));
    const done = r.ads.init();
    const t = r.timers.find((x) => !x.cleared && x.ms === ADBLOCK_CHECK_MAX_MS)!;
    expect(t).toBeDefined();
    t.fn();
    await done;
    expect(r.ads.rewardedVisible('keepBackpack')).toBe(true);
    answer(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(r.ads.hiddenReason).toBe('adblock');
    expect(r.ads.rewardedVisible('keepBackpack')).toBe(false);
  });
});

describe('a late adFinished that grants nothing (R2-26)', () => {
  it('onReward returning false: no reward animation, no cooldown, no rewardedWatched', () => {
    const r = rig();
    let calls = 0;
    r.ads.requestRewarded('keepBackpack', () => {
      calls++;
      return false; // the cave-in was resolved while the SDK was silent
    });
    r.timers.filter((x) => !x.cleared)[0].fn(); // 120 s safety timeout
    r.ctx.clock.advance(BALANCE.ads.hideAfterErrorS); // the error hide is over
    expect(r.ads.rewardedVisible('keepBackpack')).toBe(true);
    pending(r).adFinished!(); // very late
    expect(calls).toBe(1);
    expect(r.log.some((e) => e.name === 'reward:granted')).toBe(false);
    expect(r.ctx.state.trip.rewardedWatched).toBe(false);
    expect(r.ads.cooldownLeftS('keepBackpack')).toBe(0);
    expect(r.ads.rewardedVisible('keepBackpack')).toBe(true);
    expect(r.log.find((e) => e.name === 'ad:finished')!.p.rewarded).toBe(false);
    expect(r.gameplay.active).toBe(true);
  });

  it('a throwing onReward counts as nothing granted; a void one still counts as granted', () => {
    const r = rig();
    r.ads.requestRewarded('keepBackpack', () => {
      throw new Error('boom');
    });
    const errSpy = console.error;
    console.error = () => {};
    try {
      pending(r).adStarted!();
      pending(r).adFinished!();
    } finally {
      console.error = errSpy;
    }
    expect(r.log.some((e) => e.name === 'reward:granted')).toBe(false);
    expect(r.ctx.state.trip.rewardedWatched).toBe(false);
    const ok = rig();
    ok.ads.requestRewarded('keepBackpack', () => {});
    pending(ok).adStarted!();
    pending(ok).adFinished!();
    expect(ok.log.filter((e) => e.name === 'reward:granted').length).toBe(1);
    expect(ok.ctx.state.trip.rewardedWatched).toBe(true);
  });
});

describe('return card ×2 only while the card is up (R1-07, R2-11)', () => {
  const earn = (r: Rig) => r.ctx.bus.emit('offline:earnings', { coins: 500, awayS: 3600, cappedS: 3600, passedBy: [] });

  it('offered on the lawn before the first action; the first dig closes it for good', () => {
    const r = rig();
    earn(r);
    expect(r.ads.rewardedVisible('offlineDouble')).toBe(true);
    expect(r.ads.offlineOfferOpen).toBe(true);
    r.ctx.bus.emit('player:digStart', {});
    expect(r.ads.rewardedVisible('offlineDouble')).toBe(false);
    expect(r.ads.offlineOfferOpen).toBe(false);
    r.ctx.clock.advance(60);
    expect(r.ads.rewardedVisible('offlineDouble')).toBe(false);
  });

  it('any step, lift call, ride or leaving the surface closes it too', () => {
    const acts: [string, (r: Rig) => void][] = [
      ['step', (r) => r.ctx.bus.emit('player:moved', { x: 1, y: -1 })],
      ['block hit', (r) => r.ctx.bus.emit('block:hit', { x: 1, y: 0, layer: 0, progress: 0.2, hp: 1 })],
      ['lift call', (r) => r.ctx.bus.emit('lift:called', { fromDepth: 3 })],
      ['ride', (r) => r.ctx.bus.emit('lift:rideStart', { dir: 'down', durationS: 4 })],
      ['surface left', (r) => r.ctx.bus.emit('surface:left', {})],
      ['digging (mode)', (r) => void (r.player.mode = 'dig')],
    ];
    for (const [, act] of acts) {
      const r = rig();
      earn(r);
      act(r);
      expect(r.ads.rewardedVisible('offlineDouble')).toBe(false);
      r.player.mode = 'idle';
      expect(r.ads.rewardedVisible('offlineDouble')).toBe(false);
    }
  });

  it('offered wherever the save left the miner (the card blocks gameplay, R2-11); never mid-ride', () => {
    const under = rig();
    under.player.atSurface = false;
    earn(under);
    expect(under.ads.rewardedVisible('offlineDouble')).toBe(true);
    const ride = rig();
    Object.assign(ride.player.lift, { state: 'up', durationS: 10, remainingS: 8 });
    earn(ride);
    expect(ride.ads.rewardedVisible('offlineDouble')).toBe(false);
    Object.assign(ride.player.lift, { state: 'none', durationS: 0, remainingS: 0 });
    expect(ride.ads.rewardedVisible('offlineDouble')).toBe(false); // closed for good
  });

  it('pressing ×2 runs the ad flow and pays inside adFinished; endOfflineOffer() closes the offer', () => {
    const r = rig();
    earn(r);
    let paid = 0;
    r.ads.requestRewarded('offlineDouble', () => paid++);
    expect(r.gameplay.active).toBe(false);
    pending(r).adStarted!();
    pending(r).adFinished!();
    expect(paid).toBe(1);
    const s = rig();
    earn(s);
    s.ads.endOfflineOffer();
    expect(s.ads.rewardedVisible('offlineDouble')).toBe(false);
    expect(s.ads.offlineOfferOpen).toBe(false);
  });
});

describe('placement rules', () => {
  it('2x Ore: hub only, not while active, back 10 min after it ends', () => {
    const r = rig();
    r.player.atSurface = false;
    expect(r.ads.rewardedVisible('oreBoost')).toBe(false);
    r.player.atSurface = true;
    expect(r.ads.rewardedVisible('oreBoost')).toBe(true);
    r.ads.requestRewarded('oreBoost', () => {
      const now = r.ctx.clock.now();
      r.ctx.state.cooldowns[COOLDOWN.oreBoostUntil] = now + BALANCE.ads.oreBoostS * 1000;
    });
    pending(r).adStarted!();
    pending(r).adFinished!();
    expect(r.ads.rewardedVisible('oreBoost')).toBe(false);
    r.ctx.clock.advance(BALANCE.ads.oreBoostS);
    expect(r.ads.rewardedVisible('oreBoost')).toBe(false); // ended, cooling down
    r.ctx.clock.advance(BALANCE.ads.oreBoostCooldownS - 1);
    expect(r.ads.rewardedVisible('oreBoost')).toBe(false);
    r.ctx.clock.advance(1);
    expect(r.ads.rewardedVisible('oreBoost')).toBe(true);
  });

  it('Skip ride: only on rides longer than 6 s, 3 min cooldown', () => {
    const r = rig();
    const lift = r.player.lift;
    expect(r.ads.rewardedVisible('skipRide')).toBe(false);
    Object.assign(lift, { state: 'up', durationS: 5, remainingS: 4 });
    expect(r.ads.rewardedVisible('skipRide')).toBe(false);
    Object.assign(lift, { state: 'up', durationS: 12, remainingS: 10 });
    expect(r.ads.rewardedVisible('skipRide')).toBe(true);
    r.ads.requestRewarded('skipRide', () => {});
    pending(r).adStarted!();
    pending(r).adFinished!();
    expect(r.ads.rewardedVisible('skipRide')).toBe(false);
    r.ctx.clock.advance(BALANCE.ads.skipRideCooldownS);
    expect(r.ads.rewardedVisible('skipRide')).toBe(true);
  });

  it('x2 offline: only while the return card is up', () => {
    const r = rig();
    expect(r.ads.rewardedVisible('offlineDouble')).toBe(false);
    r.ctx.bus.emit('offline:earnings', { coins: 500, awayS: 3600, cappedS: 3600, passedBy: [] });
    expect(r.ads.rewardedVisible('offlineDouble')).toBe(true);
    r.ctx.bus.emit('offline:collected', { coins: 500, doubled: false });
    expect(r.ads.rewardedVisible('offlineDouble')).toBe(false);
  });

  it('requesting a placement that is not on offer does nothing but report it', () => {
    const r = rig();
    let code = '';
    r.ads.requestRewarded('offlineDouble', () => {}, (c) => (code = c));
    expect(code).toBe('unavailable');
    expect(adCalls(r)).toEqual([]);
  });
});

describe('midgame', () => {
  it('runs after the grade stamp when eligible, then releases the hub', () => {
    const r = rig();
    fullTripAfter3Min(r);
    r.ctx.bus.emit('grade:done', {});
    expect(adCalls(r)).toEqual(['requestAd:midgame']);
    expect(r.log.some((e) => e.name === 'surface:ready')).toBe(false);
    expect(r.gameplay.active).toBe(false);
    pending(r).adStarted!();
    expect(r.audioCalls).toEqual([true]);
    pending(r).adFinished!();
    expect(r.log.filter((e) => e.name === 'surface:ready').length).toBe(1);
    expect(r.log.some((e) => e.name === 'reward:granted')).toBe(false);
    expect(r.ctx.state.trip.rewardedWatched).toBe(false);
    expect(r.gameplay.active).toBe(true);
  });

  it('a midgame error carries on normally (no toast, no hiding)', () => {
    const r = rig();
    fullTripAfter3Min(r);
    r.ctx.bus.emit('grade:done', {});
    pending(r).adError!({ code: 'adCooldown' });
    expect(r.log.filter((e) => e.name === 'surface:ready').length).toBe(1);
    expect(r.log.some((e) => e.name === 'toast')).toBe(false);
    expect(r.ads.adsHidden).toBe(false);
  });

  const suppressed: [string, (r: Rig) => void][] = [
    ['before the session is 3 minutes old', (r) => {
      r.ctx.bus.emit('surface:left', {});
      r.ctx.bus.emit('surface:arrived', { depthGained: 20, oreValue: 50, finds: 0, maxDepth: 20 });
    }],
    ['before a full trip (session started underground)', (r) => {
      r.ctx.clock.advance(4 * MIN);
      r.ctx.bus.emit('surface:arrived', { depthGained: 20, oreValue: 50, finds: 0, maxDepth: 20 });
    }],
    ['after a revive was offered on the trip', (r) => {
      fullTripAfter3Min(r);
      r.ctx.state.trip.reviveOffered = true;
    }],
    ['after a rewarded ad was watched on the trip', (r) => {
      fullTripAfter3Min(r);
      r.ads.requestRewarded('keepBackpack', () => {});
      pending(r).adStarted!();
      pending(r).adFinished!();
    }],
    ['during the rebirth cinematic', (r) => {
      fullTripAfter3Min(r);
      r.gameplay.block('cinematic');
    }],
    ['when the miner already left the surface', (r) => {
      fullTripAfter3Min(r);
      r.player.atSurface = false;
    }],
  ];
  for (const [name, setup] of suppressed) {
    it(`is suppressed ${name}`, () => {
      const r = rig();
      setup(r);
      const before = adCalls(r).length;
      r.ctx.bus.emit('grade:done', {});
      expect(adCalls(r).length).toBe(before);
      expect(r.log.filter((e) => e.name === 'surface:ready').length).toBe(1);
    });
  }

  it('is never requested by anything but the grade stamp', () => {
    const r = rig();
    fullTripAfter3Min(r);
    r.ctx.bus.emit('ui:panel', { panel: 'hub', open: true });
    r.ctx.bus.emit('purchase', { item: 'tool', level: 1, cost: 6 });
    r.ctx.bus.emit('surface:arrived', { depthGained: 1, oreValue: 1, finds: 0, maxDepth: 1 });
    expect(adCalls(r)).toEqual([]);
  });
});

describe('happytime', () => {
  it('calls platform.happytime() once per reason', () => {
    const r = rig();
    r.ctx.bus.emit('happytime', { reason: 'mythic' });
    r.ctx.bus.emit('happytime', { reason: 'mythic' });
    r.ctx.bus.emit('happytime', { reason: 'rebirth' });
    expect(r.platform.calls.filter((c) => c === 'happytime').length).toBe(2);
    expect(r.ctx.state.happy.mythic).toBe(true);
    expect(r.ctx.state.happy.rebirth).toBe(true);
    expect(r.ctx.state.happy.fossilSet).toBe(false);
  });
});

describe('each rewarded panel reports a late reward that grants nothing (R2-26)', () => {
  function panelKit() {
    const ctx = createTestCtx();
    let cb: (() => unknown) | null = null;
    const ads = {
      busy: false,
      adsHidden: false,
      hiddenReason: null,
      rewardedVisible: () => true,
      cooldownLeftS: () => 0,
      requestRewarded: (_p: RewardedPlacement, ok: () => unknown) => void (cb = ok),
      forceErrors: () => {},
    };
    ctx.ads = ads as unknown as typeof ctx.ads;
    const rewards: string[] = [];
    const calls: string[] = [];
    const doc = new FakeDocument();
    const kit: Kit = { ctx, doc: doc as unknown as Document, unlock() {}, isTouch: () => false, toast() {}, reward: (p) => void rewards.push(p) };
    return { ctx, kit, rewards, calls, late: () => (cb ? cb() : 'none') };
  }
  const click = (el: HTMLElement, sel: string) => (el as unknown as FakeElement).querySelector(sel)!.click();

  it('Skip ride: no ride running any more -> false, no skip, no animation', () => {
    const k = panelKit();
    const lift: LiftView = { state: 'up', t: 0.2, durationS: 12, cageY: 0, remainingS: 9 };
    k.ctx.player = Object.assign(noopPlayer(), { lift, skipRide: () => void k.calls.push('skipRide') });
    const ride = new RideOverlay(k.kit);
    ride.update10();
    click(ride.el, '[data-ad="skipRide"]');
    lift.state = 'none'; // the ride ended while the SDK was silent
    expect(k.late()).toBe(false);
    expect(k.calls).toEqual([]);
    expect(k.rewards).toEqual([]);
    // In time it grants.
    lift.state = 'up';
    click(ride.el, '[data-ad="skipRide"]');
    expect(k.late()).toBe(true);
    expect(k.calls).toEqual(['skipRide']);
    expect(k.rewards).toEqual(['skipRide']);
  });

  it('Keep backpack: the cave-in panel already closed -> false, nothing resolved', () => {
    const k = panelKit();
    k.ctx.hazard.resolveCaveIn = (via) => void k.calls.push('resolve:' + via);
    const panel = new CaveInPanel(k.kit);
    panel.open(500);
    click(panel.el, '[data-ad="keepBackpack"]');
    panel.close(); // 'cavein:resolved' (the player let it go)
    expect(k.late()).toBe(false);
    expect(k.calls).toEqual([]);
    expect(k.rewards).toEqual([]);
    panel.open(500);
    click(panel.el, '[data-ad="keepBackpack"]');
    expect(k.late()).toBe(true);
    expect(k.calls).toEqual(['resolve:ad']);
  });

  it('×2 offline: the card already collected -> false, no second payout', () => {
    const k = panelKit();
    const paid: number[] = [];
    k.ctx.bus.on('offline:collected', (p) => void paid.push(p.coins));
    const card = new ReturnCard(k.kit, () => {});
    card.open(300, []);
    click(card.el, '[data-ad="offlineDouble"]');
    card.collect(false); // auto-collected after the safety timeout released the game
    expect(k.late()).toBe(false);
    expect(paid).toEqual([300]);
    expect(k.rewards).toEqual([]);
  });

  it('review: Space on a focused "Watch ad: x2" button is that button\'s press, not a plain Collect', () => {
    const k = panelKit();
    const paid: number[] = [];
    k.ctx.bus.on('offline:collected', (p) => void paid.push(p.coins));
    const card = new ReturnCard(k.kit, () => {});
    const doc = k.kit.doc as unknown as FakeDocument;
    // FakeWindow.dispatchEvent always retargets to the window; fire() keeps the target we set.
    const keyOn = (target: unknown, code: string, key: string) => {
      const ev = new FakeEvent('keydown', { code, key });
      ev.target = target as FakeElement;
      (doc.defaultView as unknown as { fire(e: FakeEvent): void }).fire(ev);
    };
    const dbl = (card.el as unknown as FakeElement).querySelector('[data-ad="offlineDouble"]')!;
    card.open(300, []);
    card.update10();
    keyOn(dbl, 'Space', ' '); // keydown on the focused ×2 button: the card waits for its click
    expect(card.active).toBe(true);
    expect(paid).toEqual([]);
    dbl.click(); // the click Space sends on keyup
    expect(k.late()).toBe(true);
    expect(paid).toEqual([600]);
    // Space with the card itself focused (where it takes focus on open), S on a button, Esc: Collect.
    for (const [target, code, key] of [
      [card.el, 'Space', ' '],
      [dbl, 'KeyS', 's'],
      [dbl, 'Escape', 'Escape'],
      [doc.defaultView, 'Space', ' '],
    ] as const) {
      paid.length = 0;
      card.open(300, []);
      keyOn(target, code, key);
      expect(card.active, code).toBe(false);
      expect(paid, code).toEqual([300]);
    }
  });
});

describe('lead review of round 2: focus and late rewards', () => {
  it('after the x2 ad pays, focus does not go back to the return card that just closed', async () => {
    const { byTestId, fakeRoot } = await import('../src/ui/dev/fakeDom');
    const { createUi } = await import('../src/ui/ui');
    const ctx = createTestCtx();
    ctx.gameplay = { block: () => {}, unblock: () => {}, active: true, begin: () => {} } as unknown as typeof ctx.gameplay;
    let pending: (() => unknown) | null = null;
    const ads = {
      busy: false,
      adsHidden: false,
      hiddenReason: null,
      offlineOfferOpen: true,
      rewardedVisible: () => true,
      cooldownLeftS: () => 0,
      requestRewarded(_p: unknown, ok: () => unknown) {
        pending = ok;
      },
      forceErrors: () => {},
    };
    ctx.ads = ads as unknown as typeof ctx.ads;
    const ui = createUi(ctx);
    ctx.ui = ui;
    const { root, asHtml } = fakeRoot(1280, 720);
    ui.init(asHtml);
    const card = byTestId(root, 'return-card')! as unknown as { focus: () => void; classList: { contains(c: string): boolean } };
    const focused: string[] = [];
    card.focus = () => focused.push(card.classList.contains('dh-off') ? 'closed card' : 'open card');
    for (let i = 0; i < 10; i++) ui.update(1 / 60);
    ctx.bus.emit('offline:earnings', { coins: 500, passedBy: [] } as unknown as GameEvents['offline:earnings']);
    ui.update(1 / 60);
    byTestId(root, 'return-double')!.click();
    expect(pending).not.toBeNull();
    ads.busy = true; // ads.ts hold(): block + spinner
    ui.setAdBusy(true);
    for (let i = 0; i < 5; i++) ui.update(1 / 60);
    focused.length = 0;
    ads.busy = false; // ads.ts finish(): letGo first, then the reward
    ui.setAdBusy(false);
    expect((pending as unknown as () => unknown)()).not.toBe(false);
    ui.update(1 / 60);
    ui.update(1 / 60);
    expect(focused).not.toContain('closed card');
  });
});

describe('Lane A round 3: the return card with no pet, the cave-in panel with video rewards off (R3-08, R3-19)', () => {
  function kitWith(adsVisible: boolean) {
    const ctx = createTestCtx();
    ctx.ads = {
      busy: false,
      adsHidden: !adsVisible,
      hiddenReason: adsVisible ? null : 'disabled',
      rewardedVisible: () => adsVisible,
      cooldownLeftS: () => 0,
      requestRewarded: () => {},
      forceErrors: () => {},
    } as unknown as typeof ctx.ads;
    const doc = new FakeDocument();
    const kit: Kit = { ctx, doc: doc as unknown as Document, unlock() {}, isTouch: () => false, toast() {}, reward() {} };
    return { ctx, kit };
  }
  const byCls = (el: HTMLElement, cls: string) => [...(el as unknown as FakeElement).walk()].find((e) => e.classList.contains(cls))!;

  it('R3-08: with no pet coins the crews line opens the card on its own, never on a dangling “Meanwhile,”', () => {
    const { kit } = kitWith(true);
    const card = new ReturnCard(kit, () => {});
    const passed = () => byCls(card.el, 'dh-return__passed');
    const title = () => byCls(card.el, 'dh-return__title');
    // No pet earned anything: the pets sentence is hidden, and the card (and its label) starts fresh.
    card.open(0, ['Mole Patrol', 'Rock Bottom']);
    expect(isShown(title())).toBe(false);
    expect(passed().textContent).toBe('While you were away, Mole Patrol and Rock Bottom dug past you.');
    expect(card.el.getAttribute('aria-label')).toBe(passed().textContent);
    card.collect(false);
    card.open(0, ['A', 'B', 'C', 'D', 'E']);
    expect(passed().textContent).toBe('While you were away, A, B and 3 more crews dug past you.');
    expect(card.el.getAttribute('aria-label')).toBe(passed().textContent);
    card.collect(false);
    // With pet coins the pets sentence leads, so "Meanwhile," follows it.
    card.open(120, ['Mole Patrol']);
    expect(isShown(title())).toBe(true);
    expect(passed().textContent).toBe('Meanwhile, Mole Patrol dug past you.');
    expect(card.el.getAttribute('aria-label')).toBe(title().textContent);
    card.collect(false);
    card.open(120, ['A', 'B', 'C', 'D']);
    expect(passed().textContent).toBe('Meanwhile, A, B and 2 more crews dug past you.');
    // The strings themselves: the "Alone" twins never start mid-thought.
    for (const k of ['return.passedAlone', 'return.passedMoreAlone']) {
      expect(en[k], k).toMatch(/^While you were away, \{crews\}/);
      expect(en[k], k).not.toMatch(/Meanwhile/);
    }
  });

  it('R3-20: the ride overlay adopts the hub’s ride hold through the walk to the shaft, and lets it go if no ride follows', () => {
    const { ctx, kit } = kitWith(true);
    const gp = createGameplay(ctx);
    ctx.gameplay = gp;
    gp.begin();
    const platform = ctx.platform as unknown as FakePlatform;
    const lift: LiftView = { state: 'none', t: 0, durationS: 0, cageY: 0, remainingS: 0 };
    let mode: PlayerMode = 'autoWalk';
    const player = noopPlayer();
    Object.defineProperty(player, 'lift', { value: lift });
    Object.defineProperty(player, 'mode', { get: () => mode });
    ctx.player = player;
    const ride = new RideOverlay(kit);
    gp.sdkHold('ride'); // rideDownFromHub kept it: the coming ride offers Skip
    ride.update10();
    expect(ride.sdkHeld).toBe(true);
    ride.update10(); // still walking: kept, nothing sent
    expect(gp.holds('ride')).toBe(true);
    // The ride starts with the Skip on screen: the overlay's own rule keeps it.
    mode = 'lift';
    Object.assign(lift, { state: 'down', t: 0, durationS: 12, remainingS: 12 });
    ride.update10();
    expect(gp.holds('ride')).toBe(true);
    // The ride ends: released once.
    lift.state = 'none';
    mode = 'idle';
    ride.update10();
    expect(gp.holds('ride')).toBe(false);
    // A handed-over hold with no ride after the walk (the walk was cut short): let go at once.
    gp.sdkHold('ride');
    mode = 'autoWalk';
    ride.update10();
    expect(gp.holds('ride')).toBe(true);
    mode = 'idle';
    ride.update10();
    expect(gp.holds('ride')).toBe(false);
    const sdk = platform.calls.filter((c) => c === 'gameplayStart' || c === 'gameplayStop');
    expect(sdk).toEqual(['gameplayStart', 'gameplayStop', 'gameplayStart', 'gameplayStop', 'gameplayStart']);
  });

  it('R3-20 (review): rideDownFromHub never releases a ride hold it did not take, and a failing estimate lets its own go', () => {
    const { ctx } = kitWith(true);
    const gp = createGameplay(ctx);
    ctx.gameplay = gp;
    gp.begin();
    const platform = ctx.platform as unknown as FakePlatform;
    const sdk = () => platform.calls.filter((c) => c === 'gameplayStart' || c === 'gameplayStop');
    const player = noopPlayer();
    let rideOk = false;
    Object.defineProperty(player, 'rideDown', { value: () => rideOk });
    ctx.player = player;
    // Someone (the overlay) already holds it while the hub is open: closing the hub and a refused
    // ride down leave that hold alone, so the SDK hears nothing and the owner still decides.
    gp.sdkHold('ride');
    gp.block('panel:hub');
    expect(sdk()).toEqual(['gameplayStart', 'gameplayStop']);
    expect(rideDownFromHub(ctx, () => gp.unblock('panel:hub'))).toBe(false);
    expect(gp.holds('ride')).toBe(true);
    expect(sdk()).toEqual(['gameplayStart', 'gameplayStop']);
    gp.sdkRelease('ride');
    expect(sdk()).toEqual(['gameplayStart', 'gameplayStop', 'gameplayStart']);
    // Its own hold, with a ride whose length cannot be worked out: let go, so gameplayStart follows the hub close.
    rideOk = true;
    ctx.economy = { ...ctx.economy, rideSeconds: () => { throw new Error('no economy'); } } as typeof ctx.economy;
    gp.block('panel:hub');
    expect(rideDownFromHub(ctx, () => gp.unblock('panel:hub'))).toBe(true);
    expect(gp.holds('ride')).toBe(false);
    expect(sdk()).toEqual(['gameplayStart', 'gameplayStop', 'gameplayStart', 'gameplayStop', 'gameplayStart']);
  });

  it('R3-19: with video rewards off the cave-in ad option leaves the layout; with them on, twins of one size', () => {
    const off = kitWith(false);
    const panel = new CaveInPanel(off.kit);
    panel.open(500);
    const el = panel.el as unknown as FakeElement;
    const ad = el.querySelector('[data-ad="keepBackpack"]')!;
    const pay = el.querySelector('[data-ad-alt="keepBackpack"]')!;
    expect(ad.classList.contains('dh-gone')).toBe(true); // display:none: no empty button-sized gap
    expect(isShown(ad)).toBe(false);
    expect(isShown(pay)).toBe(true);
    const on = kitWith(true);
    const panel2 = new CaveInPanel(on.kit);
    panel2.open(500);
    const el2 = panel2.el as unknown as FakeElement;
    const ad2 = el2.querySelector('[data-ad="keepBackpack"]')!;
    expect(ad2.classList.contains('dh-gone')).toBe(false);
    expect(isShown(ad2)).toBe(true);
    expect(ad2.className).toBe(el2.querySelector('[data-ad-alt="keepBackpack"]')!.className); // identical twins
    // While its own ad is pending it only hides (keeps its row under the spinner), then leaves after an error.
    (on.ctx.ads as { busy: boolean }).busy = true;
    (on.ctx.ads as unknown as { rewardedVisible: () => boolean }).rewardedVisible = () => false;
    panel2.update10();
    expect(ad2.classList.contains('dh-gone')).toBe(false);
    expect(isShown(ad2)).toBe(false);
    (on.ctx.ads as { busy: boolean }).busy = false;
    panel2.update10();
    expect(ad2.classList.contains('dh-gone')).toBe(true);
  });
});
