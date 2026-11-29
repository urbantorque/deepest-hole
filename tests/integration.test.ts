/**
 * Lead (Phase 2): integration test of the real composition (src/game.ts) in Node. Every gameplay
 * system is the real implementation; only DOM/WebGL-bound pieces are fakes (render, ui, audio,
 * input). Catches cross-lane wiring bugs: event order, double handling, save/load, rebirth.
 * Phase 4 (R1-39): the gameplayStart/Stop pairing is driven through a UI stand-in that blocks for its
 * full panels exactly like the real one (PanelStack), real midgame and rewarded ads through
 * FakePlatform (pending / finish / error), the rebirth cinematic, the boot-time return card (R1-07)
 * and a tab hide during the cinematic (R1-38).
 */
import { describe, expect, it } from 'vitest';
import { BALANCE } from '../src/config/balance';
import type { Ctx } from '../src/core/context';
import type { AdCallbacks, Platform, UiApi } from '../src/core/contracts';
import { SPAWN_X, SURFACE_Y, rowOfDepth } from '../src/core/field';
import { FakePlatform, noopAudio, noopInput, noopRender } from '../src/core/testing';
import { TestClock } from '../src/core/time';
import { createGame, type Game } from '../src/game';
import { MockPlatform } from '../src/platform/mock';
import { createSessionShell, type SessionShell } from '../src/platform/session';
import { PanelStack } from '../src/ui/logic/core';

const DT = 1 / 60;

type FakeUi = UiApi & { hubOpens: number; panels: PanelStack; busy: boolean };

/**
 * A UI stand-in that plays its part of the surface handshake (grade:stamped -> grade:done). With
 * panels: true it also opens the hub on 'surface:ready' and holds gameplay for its full panels
 * through the real PanelStack, exactly like src/ui/ui.ts.
 */
function fakeUi(ctx: Ctx, panels = false): FakeUi {
  const stack = new PanelStack(() => ctx.gameplay);
  const ui: FakeUi = {
    hubOpens: 0,
    panels: stack,
    busy: false,
    init() {},
    update() {},
    openPanel(p) {
      stack.openPanel(p);
    },
    closePanel(p) {
      stack.closePanel(p);
    },
    isFullPanelOpen: () => stack.any(),
    setAdBusy(on: boolean) {
      ui.busy = on;
    },
    setCaptureMode() {},
  };
  ctx.bus.on('grade:stamped', () => queueMicrotask(() => ctx.bus.emit('grade:done', {})));
  ctx.bus.on('surface:ready', () => {
    ui.hubOpens++;
    if (panels) stack.openPanel('hub');
  });
  // Like ui.ts: Wake Gerald closes the hub (the cinematic has already blocked by then).
  ctx.bus.on('rebirth:request', () => stack.closePanel('hub'));
  return ui;
}

interface BootOpts {
  /** Real panel blocking in the UI stand-in. */
  panels?: boolean;
  /** Call gameplay.begin() at once (default), or leave it to a session shell. */
  begin?: boolean;
}

function boot<P extends Platform = FakePlatform>(
  platform: P = new FakePlatform() as unknown as P,
  clock = new TestClock(),
  opts: BootOpts = {},
): Game & { clock: TestClock; platform: P; ui: FakeUi } {
  let ui: FakeUi | null = null;
  const game = createGame({
    platform,
    clock,
    debug: true,
    rngSeed: 7,
    overrides: {
      render: () => noopRender(),
      ui: (c) => (ui = fakeUi(c, !!opts.panels)),
      audio: () => noopAudio(),
      input: () => noopInput(),
    },
  });
  game.ctx.bus.strict = true; // a throwing listener fails the test
  game.ctx.characters.init();
  game.ctx.museum.init();
  if (opts.begin !== false) game.ctx.gameplay.begin();
  return Object.assign(game, { clock, platform, ui: ui as unknown as FakeUi });
}

const sdkSeq = (p: FakePlatform): string[] => p.calls.filter((c) => c === 'gameplayStart' || c === 'gameplayStop');

/** gameplayStart/Stop strictly alternate, starting with a start. */
function expectAlternating(seq: readonly string[]): void {
  if (seq.length) expect(seq[0]).toBe('gameplayStart');
  for (let i = 1; i < seq.length; i++) expect(seq[i], `call ${i}: ${seq.join(', ')}`).not.toBe(seq[i - 1]);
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

  it('gameplayStart/Stop strictly alternate through a real panel, rewarded and midgame ads and the cinematic', async () => {
    const platform = new FakePlatform();
    platform.adMode = 'pending';
    const g = boot(platform, new TestClock(), { panels: true });
    const { ctx, ui } = g;
    const seq = (): string[] => sdkSeq(platform);
    /** Answer the newest pending SDK request. */
    const answer = (how: 'finish' | 'error'): void => {
      const cb: AdCallbacks = platform.pending[platform.pending.length - 1].cb;
      cb.adStarted?.();
      if (how === 'finish') cb.adFinished?.();
      else cb.adError?.({ code: 'unfilled', message: 'test' });
    };
    const tripUp = async (digS: number): Promise<void> => {
      ctx.input.state.digDown = true;
      await run(g, digS);
      ctx.input.state.digDown = false;
      expect(ctx.player.callLift()).toBe(true);
      await run(g, 30);
    };
    const rideDown = async (): Promise<void> => {
      expect(ctx.player.rideDown()).toBe(true);
      await run(g, 20);
      expect(ctx.player.atSurface).toBe(false);
    };
    expect(seq()).toEqual(['gameplayStart']);

    // Trip 1: arrival -> grade -> no midgame (session < 3 min) -> the hub opens: a full panel stops play.
    await tripUp(12);
    expect(ui.panels.isOpen('hub')).toBe(true);
    expect(seq()).toEqual(['gameplayStart', 'gameplayStop']);
    ctx.economy.sellAll();
    // Rewarded 2x Ore from the hub (pending -> finish): the panel keeps play stopped throughout.
    let boosted = 0;
    ctx.ads.requestRewarded('oreBoost', () => boosted++);
    expect(ctx.ads.busy).toBe(true);
    expect(ui.busy).toBe(true);
    answer('finish');
    expect(boosted).toBe(1);
    expect(ui.busy).toBe(false);
    expect(seq().length).toBe(2);
    ui.closePanel('hub');
    expect(seq().slice(2)).toEqual(['gameplayStart']);

    // Trip 2, underground: a rewarded ad that errors after starting pauses and resumes play once.
    await rideDown();
    ctx.ads.requestRewarded('keepBackpack', () => {});
    expect(seq().slice(3)).toEqual(['gameplayStop']);
    answer('error');
    expect(seq().slice(3)).toEqual(['gameplayStop', 'gameplayStart']);
    expect(ctx.ads.adsHidden).toBe(true); // 10 min; coin options only
    // Past 3 minutes: this arrival gets a midgame after the grade stamp, and the hub waits for it.
    g.clock.advance(180);
    await tripUp(2);
    expect(platform.calls.filter((c) => c === 'requestAd:midgame').length).toBe(1);
    expect(ctx.gameplay.active).toBe(false);
    expect(ui.panels.isOpen('hub')).toBe(false);
    expect(seq().slice(5)).toEqual(['gameplayStop']);
    answer('finish');
    await Promise.resolve();
    // The hub took over from the ad without a start/stop blip.
    expect(ui.panels.isOpen('hub')).toBe(true);
    expect(seq().slice(5)).toEqual(['gameplayStop']);
    ui.closePanel('hub');
    expect(seq().slice(5)).toEqual(['gameplayStop', 'gameplayStart']);

    // Trip 3: the midgame errors; the game carries on into the hub.
    await rideDown();
    await tripUp(2);
    expect(platform.calls.filter((c) => c === 'requestAd:midgame').length).toBe(2);
    expect(seq().slice(7)).toEqual(['gameplayStop']);
    answer('error');
    await Promise.resolve();
    expect(ui.panels.isOpen('hub')).toBe(true);
    expect(seq().slice(7)).toEqual(['gameplayStop']);

    // Wake Gerald from the hub: the cinematic takes over from the panel, then hands play back once.
    ctx.state.geraldSeen = true;
    ctx.bus.emit('rebirth:request', {});
    expect(ctx.characters.cinematic).toBe(true);
    expect(ui.panels.isOpen('hub')).toBe(false);
    expect(ctx.gameplay.active).toBe(false);
    await run(g, 8);
    expect(ctx.characters.cinematic).toBe(false);
    expect(ctx.state.rebirths).toBe(1);
    expect(ctx.gameplay.active).toBe(true);

    expect(seq()).toEqual([
      'gameplayStart', // begin
      'gameplayStop', // hub (trip 1)
      'gameplayStart', // hub closed
      'gameplayStop', // rewarded ad underground
      'gameplayStart', // its adError
      'gameplayStop', // midgame (trip 2)
      'gameplayStart', // hub closed after the midgame
      'gameplayStop', // midgame (trip 3), errors into the hub, then the cinematic
      'gameplayStart', // cinematic over
    ]);
    expectAlternating(seq());
  });

  it('Basic Launch: the first adsDisabled error hides rewarded buttons for the whole session; play goes on', async () => {
    const platform = new FakePlatform();
    platform.requestAd = (type: 'midgame' | 'rewarded', cb: AdCallbacks): void => {
      platform.calls.push('requestAd:' + type);
      cb.adError?.({ code: 'adsDisabled', message: 'Basic Launch' });
    };
    const g = boot(platform);
    const { ctx } = g;
    expect(ctx.ads.rewardedVisible('oreBoost')).toBe(true); // the SDK gives no up-front signal
    let rewarded = false;
    ctx.ads.requestRewarded('oreBoost', () => (rewarded = true));
    await run(g, 0.2);
    expect(rewarded).toBe(false);
    expect(ctx.economy.oreBoostActive()).toBe(false);
    expect(ctx.ads.adsHidden).toBe(true);
    expect(ctx.gameplay.active).toBe(true);
    // Not back after the usual 10 minutes: never a dead button again this session.
    g.clock.advance(11 * 60);
    for (const p of ['oreBoost', 'keepBackpack'] as const) expect(ctx.ads.rewardedVisible(p)).toBe(false);
    expect(ctx.ads.adsHidden).toBe(true);
    ctx.input.state.digDown = true;
    await run(g, 3);
    expect(ctx.state.stats.blocksBroken).toBeGreaterThan(0);
    expect(platform.calls.filter((c) => c === 'requestAd:rewarded').length).toBe(1);
    expectAlternating(sdkSeq(platform));
  });

  it('Basic Launch on the mock (SDK missing or environment disabled): no rewarded button at all', async () => {
    const env = { search: '', language: 'en', storage: null, matchMedia: null, screenMin: 0, maxTouchPoints: 0 };
    const g = boot(new MockPlatform({ env }));
    const { ctx } = g;
    for (const p of ['oreBoost', 'keepBackpack', 'skipRide', 'offlineDouble'] as const) expect(ctx.ads.rewardedVisible(p)).toBe(false);
    expect(ctx.ads.adsHidden).toBe(true);
    ctx.input.state.digDown = true;
    await run(g, 3);
    expect(ctx.state.stats.blocksBroken).toBeGreaterThan(0);
  });

  it('return card at boot: the first gameplayStart waits while ×2 is on offer; the first dig starts play (R1-07)', async () => {
    // A save with an equipped pet, then 1 h away.
    const g0 = boot();
    g0.ctx.economy.addCoins(g0.ctx.pets.eggPrice('dirt') + 5, 'grant');
    expect(g0.ctx.pets.buyEgg('dirt')).toBe(true);
    expect(g0.ctx.pets.hatch(g0.ctx.state.eggs[g0.ctx.state.eggs.length - 1].id)).not.toBeNull();
    g0.ctx.save.save('test', true);
    g0.clock.wallMs += 3600 * 1000;
    const platform = new FakePlatform();
    platform.store = g0.platform.store;
    const g = boot(platform, g0.clock, { begin: false });
    const off = g.computeOffline();
    expect(off && off.coins).toBeGreaterThan(0);
    const shell: SessionShell = createSessionShell(g.ctx, g.ads, { offlineExpected: true });
    shell.firstFrame();
    expect(shell.begun).toBe(false); // the card is about to slide in
    g.ctx.bus.emit('offline:earnings', off!);
    expect(g.ctx.ads.rewardedVisible('offlineDouble')).toBe(true);
    // The lawn stays live (non-blocking card), but the SDK has not been told play started.
    await run(g, 1);
    shell.frame(1);
    expect(g.ctx.gameplay.active).toBe(true);
    expect(shell.begun).toBe(false);
    expect(sdkSeq(platform)).toEqual([]);
    expect(g.ctx.ads.rewardedVisible('offlineDouble')).toBe(true); // nothing closed it without input
    // The first dig: the ×2 is gone for good and gameplay starts.
    g.ctx.input.state.digDown = true;
    await run(g, 0.5);
    expect(g.ctx.ads.rewardedVisible('offlineDouble')).toBe(false);
    shell.frame(DT);
    expect(shell.begun).toBe(true);
    expect(sdkSeq(platform)).toEqual(['gameplayStart']);
    await run(g, 1);
    expect(g.ctx.ads.rewardedVisible('offlineDouble')).toBe(false);
  });

  it('a tab hidden during the rebirth cinematic sends no gameplayStart until the page is visible (R1-38)', async () => {
    const platform = new FakePlatform();
    const g = boot(platform, new TestClock(), { begin: false });
    const { ctx } = g;
    const shell = createSessionShell(ctx, g.ads, { offlineExpected: false });
    shell.firstFrame();
    expect(sdkSeq(platform)).toEqual(['gameplayStart']);
    // A plain tab hide: no gameplayStop (docs), nothing held.
    shell.pageHidden();
    shell.pageVisible();
    expect(sdkSeq(platform)).toEqual(['gameplayStart']);
    ctx.state.geraldSeen = true;
    ctx.bus.emit('rebirth:request', {});
    expect(sdkSeq(platform)).toEqual(['gameplayStart', 'gameplayStop']);
    await run(g, 1);
    shell.pageHidden(); // visibilitychange -> hidden
    shell.pageHidden(); // pagehide right after
    expect(ctx.characters.cinematic).toBe(false);
    expect(ctx.state.rebirths).toBe(1); // applied before the save
    expect(ctx.gameplay.active).toBe(false);
    expect(sdkSeq(platform)).toEqual(['gameplayStart', 'gameplayStop']);
    shell.pageVisible();
    shell.pageVisible();
    expect(ctx.gameplay.active).toBe(true);
    expect(sdkSeq(platform)).toEqual(['gameplayStart', 'gameplayStop', 'gameplayStart']);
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
