/**
 * Lead (Phase 2): integration test of the real composition (src/game.ts) in Node. Every gameplay
 * system is the real implementation; only DOM/WebGL-bound pieces are fakes (render, ui, audio,
 * input). Catches cross-lane wiring bugs: event order, double handling, save/load, rebirth.
 */
import { describe, expect, it } from 'vitest';
import { BALANCE } from '../src/config/balance';
import type { Ctx } from '../src/core/context';
import type { UiApi } from '../src/core/contracts';
import { SPAWN_X, SURFACE_Y, rowOfDepth } from '../src/core/field';
import { FakePlatform, noopAudio, noopInput, noopRender } from '../src/core/testing';
import { TestClock } from '../src/core/time';
import { createGame, type Game } from '../src/game';

const DT = 1 / 60;

/** A UI stand-in that plays its part of the surface handshake (grade:stamped -> grade:done). */
function fakeUi(ctx: Ctx): UiApi & { hubOpens: number } {
  const ui = {
    hubOpens: 0,
    init() {},
    update() {},
    openPanel() {},
    closePanel() {},
    isFullPanelOpen: () => false,
    setAdBusy() {},
    setCaptureMode() {},
  };
  ctx.bus.on('grade:stamped', () => queueMicrotask(() => ctx.bus.emit('grade:done', {})));
  ctx.bus.on('surface:ready', () => ui.hubOpens++);
  return ui;
}

function boot(platform = new FakePlatform(), clock = new TestClock()): Game & { clock: TestClock; platform: FakePlatform } {
  const game = createGame({
    platform,
    clock,
    debug: true,
    rngSeed: 7,
    overrides: { render: () => noopRender(), ui: (c) => fakeUi(c), audio: () => noopAudio(), input: () => noopInput() },
  });
  game.ctx.bus.strict = true; // a throwing listener fails the test
  game.ctx.characters.init();
  game.ctx.museum.init();
  game.ctx.gameplay.begin();
  return Object.assign(game, { clock, platform });
}

/** Run n seconds of fixed steps plus the render-frame systems that drive time-based visuals. */
async function run(g: Game, seconds: number): Promise<void> {
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) {
    g.ctx.flags.paused = !g.ctx.gameplay.active;
    g.step(DT);
    g.ctx.characters.update(DT, 1);
    g.ctx.rivals.frame(DT);
    if (i % 30 === 0) await Promise.resolve(); // let microtask saves / handshakes run
  }
  await Promise.resolve();
}

describe('integration: the real game composition', () => {
  it('FTUE: dig, find the duck, ride up, grade, midgame skipped, sell, buy the Pickaxe, reload', async () => {
    const g = boot();
    const { ctx } = g;
    const said: string[] = [];
    ctx.bus.on('inspector:say', (p) => said.push(p.key));
    let surfaceReady = 0;
    ctx.bus.on('surface:ready', () => surfaceReady++);

    ctx.input.state.digDown = true;
    await run(g, 20);
    ctx.input.state.digDown = false;
    expect(ctx.player.depth()).toBeGreaterThan(5);
    expect(ctx.state.backpack.count).toBeGreaterThan(0);
    expect(ctx.state.finds[0]).toBe(true); // Rubber Duck
    expect(said[0]).toBe('insp.firstDig.0'); // SPEC §11.3 seed line first
    expect(ctx.state.stats.blocksBroken).toBe(ctx.state.dug.count()); // counted once per break

    expect(ctx.player.callLift()).toBe(true);
    await run(g, 30);
    expect(ctx.player.atSurface).toBe(true);
    expect(surfaceReady).toBe(1); // session < 3 min: no midgame, straight to the hub
    expect(g.platform.calls.filter((c) => c === 'requestAd:midgame').length).toBe(0);

    const before = ctx.state.coins; // overtake bonuses may already have paid a little
    const gained = ctx.economy.sellAll();
    expect(gained).toBeGreaterThan(0);
    expect(ctx.state.coins).toBe(before + gained);
    expect(ctx.economy.buy('tool')).toBe(true);
    expect(ctx.state.tool.tier).toBe(1); // the first sell affords the Pickaxe (SPEC §13)

    ctx.save.save('test', true);
    const g2 = boot(g.platform, g.clock);
    expect(g2.ctx.state.tool.tier).toBe(1);
    expect(g2.ctx.state.coins).toBe(ctx.state.coins);
    expect(g2.ctx.state.finds[0]).toBe(true);
    expect(g2.ctx.state.dug.count()).toBe(ctx.state.dug.count());
  });

  it('gameplayStart/Stop never double-fire across panels, ads and the cinematic', async () => {
    const g = boot();
    const { ctx } = g;
    ctx.gameplay.block('panel:hub');
    ctx.gameplay.block('ad');
    ctx.gameplay.unblock('ad');
    ctx.gameplay.unblock('panel:hub');
    ctx.gameplay.unblock('panel:hub');
    const seq = g.platform.calls.filter((c) => c === 'gameplayStart' || c === 'gameplayStop');
    for (let i = 1; i < seq.length; i++) expect(seq[i]).not.toBe(seq[i - 1]);
  });

  it('Basic Launch: every rewarded ad errors -> no reward, buttons hidden, game keeps running', async () => {
    const platform = new FakePlatform();
    platform.adMode = 'error';
    const g = boot(platform);
    const { ctx } = g;
    expect(ctx.ads.rewardedVisible('oreBoost')).toBe(true); // at the surface
    let rewarded = false;
    ctx.ads.requestRewarded('oreBoost', () => (rewarded = true));
    await run(g, 0.2);
    expect(rewarded).toBe(false);
    expect(ctx.economy.oreBoostActive()).toBe(false);
    expect(ctx.ads.adsHidden).toBe(true);
    expect(ctx.ads.rewardedVisible('oreBoost')).toBe(false);
    expect(ctx.gameplay.active).toBe(true);
    ctx.input.state.digDown = true;
    await run(g, 3);
    expect(ctx.state.stats.blocksBroken).toBeGreaterThan(0);
  });

  it('offline: pets earn while away, capped by Night Shift (2 h), and a rolled-back clock pays nothing', async () => {
    const g = boot();
    const { ctx } = g;
    ctx.economy.addCoins(ctx.pets.eggPrice('dirt') + 5, 'grant');
    expect(ctx.pets.buyEgg('dirt')).toBe(true);
    const egg = ctx.state.eggs[ctx.state.eggs.length - 1];
    const pet = ctx.pets.hatch(egg.id);
    expect(pet).not.toBeNull();
    ctx.save.save('test', true);
    g.clock.wallMs += 3 * 3600 * 1000;
    const g2 = boot(g.platform, g.clock);
    const off = g2.computeOffline();
    expect(off).not.toBeNull();
    expect(off!.cappedS).toBe(2 * 3600);
    expect(off!.coins).toBe(Math.floor(g2.ctx.economy.offlineEarnings(2 * 3600)));
    // Clock rollback: lastSeen in the future -> nothing.
    g2.ctx.save.save('test', true);
    g.clock.wallMs -= 5 * 3600 * 1000;
    const g3 = boot(g.platform, g.clock);
    expect(g3.computeOffline()).toBeNull();
  });

  it('Gerald: reveal at 1000 m, then Wake Gerald rebirths into Field #2 keeping finds and pets', async () => {
    const g = boot();
    const { ctx } = g;
    await run(g, 0.5);
    ctx.player.teleport(SPAWN_X, BALANCE.gerald.cavernTopRow + BALANCE.gerald.cavernRows - 1);
    await run(g, 2);
    expect(ctx.state.geraldSeen).toBe(true);
    ctx.state.finds[3] = true;
    const done: number[] = [];
    ctx.bus.on('rebirth:done', (p) => done.push(p.fieldNumber));
    ctx.bus.emit('rebirth:request', {});
    for (let i = 0; i < 60 * 8; i++) {
      ctx.flags.paused = !ctx.gameplay.active;
      g.step(DT);
      ctx.characters.update(DT, 1);
    }
    await Promise.resolve();
    expect(done).toEqual([2]);
    expect(ctx.state.rebirths).toBe(1);
    expect(ctx.state.fieldNumber).toBe(2);
    expect(ctx.state.dug.count()).toBe(0);
    expect(ctx.state.finds[3]).toBe(true);
    expect(ctx.state.player.y).toBe(SURFACE_Y);
    expect(ctx.gameplay.active).toBe(true); // cinematic released gameplay
    expect(ctx.economy.permanentMult()).toBeCloseTo(1.5, 5);
  });

  it('a long dig session at depth runs every mechanic without a listener throwing', async () => {
    const g = boot();
    const { ctx } = g;
    ctx.economy.addCoins(1e9, 'grant');
    for (let i = 0; i < 12; i++) ctx.economy.buy('tool');
    for (const m of [100, 200, 420, 700, 1050]) {
      ctx.player.teleport(SPAWN_X, rowOfDepth(m));
      ctx.input.state.digDown = true;
      ctx.input.state.left = true;
      await run(g, 6);
      ctx.input.state.left = false;
      ctx.input.state.right = true;
      await run(g, 6);
      ctx.input.state.right = false;
      ctx.player.callLift();
      await run(g, 30);
      ctx.economy.sellAll();
    }
    expect(ctx.state.stats.blocksBroken).toBeGreaterThan(20);
    expect(ctx.state.coins).toBeGreaterThan(0);
  });
});
