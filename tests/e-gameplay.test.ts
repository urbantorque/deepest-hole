/**
 * Lane E: gameplay gate (SPEC §16, §20.2): gameplayStart/gameplayStop never double-fire under any
 * sequence of block/unblock/begin, nothing reaches the SDK before begin(), and the SDK state always
 * matches the reason set.
 * Phase 4: the session shell (first gameplayStart held while the return card's ×2 is on offer, R1-07;
 * a tab hide during the rebirth cinematic, R1-38).
 */
import { describe, expect, it } from 'vitest';
import type { CharactersApi } from '../src/core/contracts';
import { FakePlatform, createTestCtx } from '../src/core/testing';
import { Rng } from '../src/core/rng';
import { createAds } from '../src/platform/ads';
import { createGameplay } from '../src/platform/gameplay';
import { createSessionShell } from '../src/platform/session';

function rig() {
  const ctx = createTestCtx();
  const platform = ctx.platform as FakePlatform;
  const gp = createGameplay(ctx);
  const sdk = () => platform.calls.filter((c) => c === 'gameplayStart' || c === 'gameplayStop');
  return { ctx, gp, platform, sdk };
}

describe('gameplay gate', () => {
  it('starts once on begin, stops on the first block, starts when the last is removed', () => {
    const { gp, sdk } = rig();
    expect(gp.active).toBe(true);
    gp.block('panel:hub');
    expect(sdk()).toEqual([]); // nothing before begin()
    gp.unblock('panel:hub');
    gp.begin();
    gp.begin();
    expect(sdk()).toEqual(['gameplayStart']);
    gp.block('panel:hub');
    gp.block('ad');
    gp.block('ad');
    expect(gp.active).toBe(false);
    expect(sdk()).toEqual(['gameplayStart', 'gameplayStop']);
    gp.unblock('ad');
    gp.unblock('ad');
    expect(sdk()).toEqual(['gameplayStart', 'gameplayStop']);
    gp.unblock('panel:hub');
    expect(gp.active).toBe(true);
    expect(sdk()).toEqual(['gameplayStart', 'gameplayStop', 'gameplayStart']);
    gp.unblock('never-added');
    expect(sdk().length).toBe(3);
  });

  it('begin() while blocked defers the first start until the last reason clears', () => {
    const { gp, sdk } = rig();
    gp.block('cinematic');
    gp.begin();
    expect(sdk()).toEqual([]);
    gp.unblock('cinematic');
    expect(sdk()).toEqual(['gameplayStart']);
  });

  it('never fires two starts or two stops in a row under random sequences', () => {
    const rng = new Rng(77);
    const reasons = ['panel:hub', 'panel:caveIn', 'panel:hatch', 'ad', 'cinematic', 'x'];
    for (let run = 0; run < 200; run++) {
      const { gp, sdk } = rig();
      const held = new Set<string>();
      let begun = false;
      for (let i = 0; i < 60; i++) {
        const roll = rng.next();
        const reason = reasons[rng.int(0, reasons.length - 1)];
        if (roll < 0.45) {
          gp.block(reason);
          held.add(reason);
        } else if (roll < 0.9) {
          gp.unblock(reason);
          held.delete(reason);
        } else {
          gp.begin();
          begun = true;
        }
        const calls = sdk();
        for (let k = 1; k < calls.length; k++) expect(calls[k]).not.toBe(calls[k - 1]);
        if (calls.length) expect(calls[0]).toBe('gameplayStart');
        expect(gp.active).toBe(held.size === 0);
        // SDK state matches: playing iff begun and nothing blocks.
        const playing = calls.length > 0 && calls[calls.length - 1] === 'gameplayStart';
        expect(playing).toBe(begun && held.size === 0);
        expect(gp.sdkPlaying).toBe(playing);
      }
    }
  });

  it('a throwing SDK call never breaks the gate', () => {
    const { ctx, gp } = rig();
    ctx.platform.gameplayStart = () => {
      throw new Error('sdk');
    };
    ctx.platform.gameplayStop = () => {
      throw new Error('sdk');
    };
    expect(() => {
      gp.begin();
      gp.block('ad');
      gp.unblock('ad');
    }).not.toThrow();
    expect(gp.active).toBe(true);
  });
});

describe('session shell', () => {
  function shellRig(offlineExpected: boolean) {
    const r = rig();
    r.ctx.gameplay = r.gp;
    r.platform.adMode = 'pending';
    const ads = createAds(r.ctx, { manualInit: true });
    r.ctx.ads = ads;
    const shell = createSessionShell(r.ctx, ads, { offlineExpected, holdMaxS: 20 });
    const earn = () => r.ctx.bus.emit('offline:earnings', { coins: 900, awayS: 7200, cappedS: 7200, passedBy: [] });
    return { ...r, ads, shell, earn };
  }

  it('begins at the first frame when there is no return card', () => {
    const r = shellRig(false);
    r.shell.frame(0.016);
    expect(r.sdk()).toEqual([]); // nothing before the first frame
    r.shell.firstFrame();
    expect(r.shell.begun).toBe(true);
    expect(r.sdk()).toEqual(['gameplayStart']);
  });

  it('holds the first start while the ×2 is on offer, and closes the offer when play starts', () => {
    const r = shellRig(true);
    r.shell.firstFrame();
    expect(r.shell.begun).toBe(false); // the card's event is a tick late
    r.earn();
    r.shell.frame(0.016);
    expect(r.shell.begun).toBe(false);
    expect(r.ads.rewardedVisible('offlineDouble')).toBe(true);
    r.ctx.bus.emit('player:moved', { x: 1, y: -1 });
    r.shell.frame(0.016);
    expect(r.shell.begun).toBe(true);
    expect(r.sdk()).toEqual(['gameplayStart']);
    expect(r.ads.rewardedVisible('offlineDouble')).toBe(false);
  });

  it('the ×2 ad itself runs before gameplay began: no start/stop pair, one start after the payout', () => {
    const r = shellRig(true);
    r.shell.firstFrame();
    r.earn();
    let paid = 0;
    r.ads.requestRewarded('offlineDouble', () => {
      paid++;
      r.ctx.bus.emit('offline:collected', { coins: 1800, doubled: true });
    });
    expect(r.gp.active).toBe(false); // the ad pauses the sim
    for (let i = 0; i < 60 * 40; i++) r.shell.frame(1 / 60); // a long ad never counts toward the hold limit
    expect(r.shell.begun).toBe(false);
    expect(r.sdk()).toEqual([]);
    const cb = r.platform.pending[0].cb;
    cb.adStarted!();
    cb.adFinished!();
    expect(paid).toBe(1);
    r.shell.frame(0.016);
    expect(r.sdk()).toEqual(['gameplayStart']);
  });

  it('an idle player: the hold limit starts play and takes the ×2 away first', () => {
    const r = shellRig(true);
    r.shell.firstFrame();
    r.earn();
    for (let i = 0; i < 19; i++) r.shell.frame(1);
    expect(r.shell.begun).toBe(false);
    r.shell.frame(1);
    expect(r.shell.begun).toBe(true);
    expect(r.ads.rewardedVisible('offlineDouble')).toBe(false);
    expect(r.sdk()).toEqual(['gameplayStart']);
  });

  it('ads hidden (Basic Launch): the card is coin-only, so play starts at once', () => {
    const r = shellRig(true);
    Object.assign(r.platform, { adsUnavailable: () => true });
    const ads = createAds(r.ctx, { manualInit: true });
    const shell = createSessionShell(r.ctx, ads, { offlineExpected: true });
    shell.firstFrame();
    r.earn();
    shell.frame(0.016);
    expect(shell.begun).toBe(true);
  });

  it('tab hide: nothing without a cinematic; during one, a hidden block until visible again', () => {
    const r = shellRig(false);
    let running = false;
    const characters: CharactersApi = {
      init() {},
      update() {},
      get cinematic() {
        return running;
      },
      skipCinematic() {
        running = false;
        r.gp.unblock('cinematic');
      },
    };
    r.ctx.characters = characters;
    r.shell.firstFrame();
    r.shell.pageHidden();
    expect(r.gp.active).toBe(true);
    expect(r.shell.holdingHidden).toBe(false);
    r.shell.pageVisible();
    expect(r.sdk()).toEqual(['gameplayStart']);
    running = true;
    r.gp.block('cinematic');
    r.shell.pageHidden();
    expect(running).toBe(false);
    expect(r.gp.has('hidden')).toBe(true);
    expect(r.sdk()).toEqual(['gameplayStart', 'gameplayStop']);
    r.shell.pageVisible();
    expect(r.sdk()).toEqual(['gameplayStart', 'gameplayStop', 'gameplayStart']);
  });
});
