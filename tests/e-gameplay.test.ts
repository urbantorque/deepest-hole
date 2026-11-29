/**
 * Lane E: gameplay gate (SPEC §16, §20.2): gameplayStart/gameplayStop never double-fire under any
 * sequence of block/unblock/begin, nothing reaches the SDK before begin(), and the SDK state always
 * matches the reason set.
 */
import { describe, expect, it } from 'vitest';
import { FakePlatform, createTestCtx } from '../src/core/testing';
import { Rng } from '../src/core/rng';
import { createGameplay } from '../src/platform/gameplay';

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
