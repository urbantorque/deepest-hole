/**
 * Lane E: ad manager (SPEC §16, §20.2): reward only inside adFinished, none on adError; mute only
 * on adStarted; rewarded buttons hidden 10 min after an error or when hasAdblock() is true; no
 * chained requests; placement rules; midgame suppressed before 3 min, before a full trip, after a
 * revive offer or a rewarded watch, during the cinematic; happytime once per reason.
 */
import { describe, expect, it } from 'vitest';
import { BALANCE } from '../src/config/balance';
import type { AudioApi, LiftView, UiApi } from '../src/core/contracts';
import type { GameEvents } from '../src/core/events';
import type { RewardedPlacement } from '../src/core/ids';
import { COOLDOWN } from '../src/core/state';
import { FakePlatform, createTestCtx, noopAudio, noopPlayer, noopUi } from '../src/core/testing';
import { createAds, type AdsImpl } from '../src/platform/ads';
import { createGameplay, type GameplayImpl } from '../src/platform/gameplay';

const MIN = 60;

interface Rig {
  ctx: ReturnType<typeof createTestCtx>;
  ads: AdsImpl;
  gameplay: GameplayImpl;
  platform: FakePlatform;
  player: { lift: LiftView; atSurface: boolean };
  audioCalls: boolean[];
  busyCalls: boolean[];
  log: { name: string; p: Record<string, unknown> }[];
  timers: { fn: () => void; ms: number; cleared: boolean }[];
}

function rig(opts: { adMode?: FakePlatform['adMode']; adblock?: boolean } = {}): Rig {
  const ctx = createTestCtx();
  const platform = ctx.platform as FakePlatform;
  platform.adMode = opts.adMode ?? 'pending';
  platform.adblock = !!opts.adblock;
  const audioCalls: boolean[] = [];
  const busyCalls: boolean[] = [];
  const audio: AudioApi = { ...noopAudio(), setAdMuted: (on: boolean) => void audioCalls.push(on) };
  const ui: UiApi = { ...noopUi(), setAdBusy: (on: boolean) => void busyCalls.push(on) };
  ctx.audio = audio;
  ctx.ui = ui;
  const lift: LiftView = { state: 'none', t: 0, durationS: 0, cageY: 0, remainingS: 0 };
  const player = Object.assign(noopPlayer(), { lift, atSurface: true });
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
  });

  it('a request the SDK never answers times out into the no-reward path', () => {
    const r = rig();
    let rewarded = 0;
    let code = '';
    r.ads.requestRewarded('keepBackpack', () => rewarded++, (c) => (code = c));
    const t = r.timers.find((x) => !x.cleared)!;
    t.fn();
    expect(code).toBe('timeout');
    expect(r.gameplay.active).toBe(true);
    pending(r).adFinished!(); // too late
    expect(rewarded).toBe(0);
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
