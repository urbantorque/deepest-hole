/**
 * Lane E: gameplay gate (SPEC §16, §20.2): gameplayStart/gameplayStop never double-fire under any
 * sequence of block/unblock/begin, nothing reaches the SDK before begin(), and the SDK state always
 * matches the reason set.
 * Phase 4: the session shell (first gameplayStart after the blocking return card, R2-11; a tab hide
 * during the rebirth cinematic, R1-38). Round 2: SDK-only holds (the ride's Skip offer, R2-05) keep
 * every pairing invariant and never pause the simulation.
 */
import { describe, expect, it } from 'vitest';
import type { CharactersApi } from '../src/core/contracts';
import { FakePlatform, createTestCtx } from '../src/core/testing';
import { Rng } from '../src/core/rng';
import { createAds } from '../src/platform/ads';
import { createGameplay } from '../src/platform/gameplay';
import { OFFLINE_EVENT_WAIT_S, RETURN_CARD_BLOCK, createSessionShell } from '../src/platform/session';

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

  it('sdkHold stops the SDK without pausing the sim; sdkRelease starts it again (R2-05)', () => {
    const { gp, sdk } = rig();
    gp.begin();
    gp.sdkHold('ride');
    gp.sdkHold('ride');
    expect(gp.active).toBe(true); // the simulation keeps running
    expect(gp.holds('ride')).toBe(true);
    expect(sdk()).toEqual(['gameplayStart', 'gameplayStop']);
    gp.sdkRelease('ride');
    gp.sdkRelease('ride');
    expect(sdk()).toEqual(['gameplayStart', 'gameplayStop', 'gameplayStart']);
    // A block on top of a hold: one stop; releasing the hold while blocked sends nothing.
    gp.sdkHold('ride');
    gp.block('ad');
    expect(gp.active).toBe(false);
    gp.sdkRelease('ride');
    expect(sdk().length).toBe(4);
    gp.unblock('ad');
    expect(sdk()).toEqual(['gameplayStart', 'gameplayStop', 'gameplayStart', 'gameplayStop', 'gameplayStart']);
    // A hold on top of a block: unblocking while the hold is up sends nothing either.
    gp.block('panel:hub');
    gp.sdkHold('ride');
    gp.unblock('panel:hub');
    expect(gp.active).toBe(true);
    expect(sdk().length).toBe(6);
    gp.sdkRelease('ride');
    expect(sdk().length).toBe(7);
    expect(sdk()[6]).toBe('gameplayStart');
  });

  it('a hold before begin() sends nothing, and begin() waits for it', () => {
    const { gp, sdk } = rig();
    gp.sdkHold('ride');
    gp.begin();
    expect(sdk()).toEqual([]);
    gp.sdkRelease('ride');
    expect(sdk()).toEqual(['gameplayStart']);
    gp.sdkRelease('never-held');
    expect(sdk()).toEqual(['gameplayStart']);
  });

  it('blocks and SDK-only holds together: never two starts or stops in a row under random sequences', () => {
    const rng = new Rng(2205);
    const reasons = ['panel:hub', 'panel:return', 'ad', 'cinematic'];
    const holds = ['ride', 'x'];
    for (let run = 0; run < 200; run++) {
      const { gp, sdk } = rig();
      const blocked = new Set<string>();
      const held = new Set<string>();
      let begun = false;
      for (let i = 0; i < 80; i++) {
        const roll = rng.next();
        if (roll < 0.25) {
          const r = reasons[rng.int(0, reasons.length - 1)];
          gp.block(r);
          blocked.add(r);
        } else if (roll < 0.5) {
          const r = reasons[rng.int(0, reasons.length - 1)];
          gp.unblock(r);
          blocked.delete(r);
        } else if (roll < 0.7) {
          const r = holds[rng.int(0, holds.length - 1)];
          gp.sdkHold(r);
          held.add(r);
        } else if (roll < 0.92) {
          const r = holds[rng.int(0, holds.length - 1)];
          gp.sdkRelease(r);
          held.delete(r);
        } else {
          gp.begin();
          begun = true;
        }
        const calls = sdk();
        for (let k = 1; k < calls.length; k++) expect(calls[k]).not.toBe(calls[k - 1]);
        if (calls.length) expect(calls[0]).toBe('gameplayStart');
        expect(gp.active).toBe(blocked.size === 0); // holds never pause the sim
        const playing = calls.length > 0 && calls[calls.length - 1] === 'gameplayStart';
        expect(playing).toBe(begun && blocked.size === 0 && held.size === 0);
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
    const shell = createSessionShell(r.ctx, ads, { offlineExpected });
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

  it('leave(): pageHidden, then an immediate save, skipped while the blocking return card is open (R3-27)', () => {
    const r = shellRig(true);
    const saves: string[] = [];
    r.ctx.save = { ...r.ctx.save, save: (reason: string, immediate?: boolean) => void saves.push(reason + (immediate ? '!' : '')) };
    r.shell.firstFrame();
    expect(r.shell.leave('hidden')).toBe(true);
    expect(r.shell.leave('pagehide')).toBe(true);
    expect(saves).toEqual(['hidden!', 'pagehide!']);
    r.gp.block(RETURN_CARD_BLOCK); // the card is up: its payout is only added on collect
    expect(r.shell.leave('hidden')).toBe(false);
    expect(r.shell.leave('pagehide')).toBe(false);
    expect(saves).toEqual(['hidden!', 'pagehide!']);
    r.gp.block('panel:hub'); // another block alone never skips the save
    r.gp.unblock(RETURN_CARD_BLOCK);
    expect(r.shell.leave('pagehide')).toBe(true);
    expect(saves).toEqual(['hidden!', 'pagehide!', 'pagehide!']);
  });

  /** Stand-in for the return card's own block (ReturnCard holds 'panel:return' while open, R2-11). */
  function cardBlocks(r: ReturnType<typeof shellRig>): () => void {
    r.ctx.bus.on('offline:earnings', () => r.gp.block('panel:return'));
    return () => r.gp.unblock('panel:return');
  }

  it('waits for the return card event, then begins; the blocking card holds the first start until it closes (R2-11)', () => {
    const r = shellRig(true);
    const closeCard = cardBlocks(r);
    r.shell.firstFrame();
    expect(r.shell.begun).toBe(false); // the card's event is a tick late
    r.earn();
    r.shell.frame(0.016);
    expect(r.shell.begun).toBe(true);
    expect(r.gp.active).toBe(false); // the card stops the sim
    expect(r.sdk()).toEqual([]); // and the SDK has not heard gameplayStart
    expect(r.ads.rewardedVisible('offlineDouble')).toBe(true); // ×2 offered on a stopped screen
    // The shell no longer closes the ×2 when it begins (round 1 did): only the card does.
    for (let i = 0; i < 30; i++) r.shell.frame(1);
    expect(r.ads.rewardedVisible('offlineDouble')).toBe(true);
    closeCard();
    expect(r.sdk()).toEqual(['gameplayStart']);
  });

  it('the ×2 ad on the card: no start/stop pair, one start after the payout and the card closing', () => {
    const r = shellRig(true);
    const closeCard = cardBlocks(r);
    r.shell.firstFrame();
    r.earn();
    let paid = 0;
    r.ads.requestRewarded('offlineDouble', () => {
      paid++;
      r.ctx.bus.emit('offline:collected', { coins: 1800, doubled: true });
      closeCard(); // ReturnCard.collect(true) inside the reward
    });
    expect(r.gp.active).toBe(false);
    for (let i = 0; i < 60 * 40; i++) r.shell.frame(1 / 60);
    expect(r.sdk()).toEqual([]);
    const cb = r.platform.pending[0].cb;
    cb.adStarted!();
    cb.adFinished!();
    expect(paid).toBe(1);
    expect(r.sdk()).toEqual(['gameplayStart']);
    expect(r.gp.active).toBe(true);
  });

  it('a return card event that never comes: the short safety limit begins anyway', () => {
    const r = shellRig(true);
    r.shell.firstFrame();
    r.shell.frame(OFFLINE_EVENT_WAIT_S - 0.5);
    expect(r.shell.begun).toBe(false);
    r.shell.frame(0.6);
    expect(r.shell.begun).toBe(true);
    expect(r.sdk()).toEqual(['gameplayStart']);
  });

  it('ads hidden (Basic Launch): the card still blocks, so the first start still follows it', () => {
    const r = shellRig(true);
    Object.assign(r.platform, { adsUnavailable: () => true });
    const ads = createAds(r.ctx, { manualInit: true });
    const shell = createSessionShell(r.ctx, ads, { offlineExpected: true });
    const closeCard = cardBlocks(r);
    shell.firstFrame();
    r.earn();
    shell.frame(0.016);
    expect(shell.begun).toBe(true);
    expect(ads.rewardedVisible('offlineDouble')).toBe(false);
    expect(r.sdk()).toEqual([]);
    closeCard();
    expect(r.sdk()).toEqual(['gameplayStart']);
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
      finale: false,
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
