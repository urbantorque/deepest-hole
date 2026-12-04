/**
 * Lead (Phase 2): integration test of the real composition (src/game.ts) in Node. Every gameplay
 * system is the real implementation; only DOM/WebGL-bound pieces are fakes (render, ui, audio,
 * input). Catches cross-lane wiring bugs: event order, double handling, save/load, rebirth.
 * Phase 4 (R1-39): the gameplayStart/Stop pairing is driven through a UI stand-in that blocks for its
 * full panels exactly like the real one (PanelStack), real midgame and rewarded ads through
 * FakePlatform (pending / finish / error), the rebirth cinematic, the boot-time return card (R1-07)
 * and a tab hide during the cinematic (R1-38).
 * Round 2: the real ride overlay runs inside the UI stand-in (its Skip offer holds the SDK's gameplay
 * stopped without pausing the sim, R2-05; its adblock notice, R2-25), and the boot-time return card
 * runs in the REAL UI on a fake DOM as a short blocking panel (R2-11), with keys during an ad (R2-06).
 */
import { describe, expect, it } from 'vitest';
import { BALANCE } from '../src/config/balance';
import type { Ctx } from '../src/core/context';
import type { AdCallbacks, Platform, UiApi } from '../src/core/contracts';
import { SPAWN_X, SURFACE_Y, rowOfDepth } from '../src/core/field';
import { COOLDOWN } from '../src/core/state';
import { FakePlatform, noopAudio, noopInput, noopRender } from '../src/core/testing';
import { TestClock } from '../src/core/time';
import { createGame, type Game } from '../src/game';
import { MockPlatform } from '../src/platform/mock';
import { RETURN_CARD_BLOCK, createSessionShell, type SessionShell } from '../src/platform/session';
import { FakeDocument, FakeEvent, byTestId, fakeRoot, isShown, type FakeElement } from '../src/ui/dev/fakeDom';
import type { Kit } from '../src/ui/kit';
import { PanelStack, Throttle } from '../src/ui/logic/core';
import { RETURN_BLOCK } from '../src/ui/panels/returnCard';
import { RideOverlay } from '../src/ui/panels/ride';
import { createUi, type UiImpl } from '../src/ui/ui';

const DT = 1 / 60;

type FakeUi = UiApi & { hubOpens: number; panels: PanelStack; busy: boolean; ride: RideOverlay };

/**
 * A UI stand-in that plays its part of the surface handshake (grade:stamped -> grade:done). With
 * panels: true it also opens the hub on 'surface:ready' and holds gameplay for its full panels
 * through the real PanelStack, exactly like src/ui/ui.ts. The real ride overlay (on a fake DOM) runs
 * at the HUD rate, so its Skip offer and its SDK-only hold (QA R2-05) are part of every run.
 */
function fakeUi(ctx: Ctx, panels = false): FakeUi {
  const stack = new PanelStack(() => ctx.gameplay);
  const fdoc = new FakeDocument();
  const kit: Kit = {
    ctx,
    doc: fdoc as unknown as Document,
    unlock() {},
    isTouch: () => false,
    toast() {},
    reward() {},
  };
  const ride = new RideOverlay(kit);
  const hud = new Throttle(ctx.balance.perf.hudHz);
  const ui: FakeUi = {
    hubOpens: 0,
    panels: stack,
    busy: false,
    ride,
    init() {},
    update(dt: number) {
      if (hud.tick(dt)) ride.update10();
    },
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
  ctx.bus.on('lift:rideStart', () => ride.onRideStart());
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

/** The #ui root of a returningPlayer() rig. */
const dom = (r: { dom: { root: FakeElement } }): FakeElement => r.dom.root;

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
    g.ctx.ui.update(DT); // render-frame UI, like main.ts (runs while the sim is paused too)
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
    // Roadmap Phase 8: ore sells on arrival.
    const sales: { amount: number; coinsBefore: number }[] = [];
    ctx.bus.on('sell', (p) => sales.push({ amount: p.amount, coinsBefore: ctx.state.coins - p.amount }));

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

    // Roadmap Phase 8: the backpack sold itself on arrival (one sale, before the hub opened).
    expect(sales.length).toBe(1);
    expect(sales[0].amount).toBeGreaterThan(0);
    expect(ctx.state.backpack.count).toBe(0);
    expect(ctx.economy.sellAll()).toBe(0); // nothing left to sell
    expect(ctx.economy.buy('tool')).toBe(true);
    expect(ctx.state.tool.tier).toBe(1); // the first sell affords the Pickaxe (SPEC §13)

    ctx.save.save('test', true);
    const g2 = boot(g.platform, g.clock);
    expect(g2.ctx.state.tool.tier).toBe(1);
    expect(g2.ctx.state.coins).toBe(ctx.state.coins);
    expect(g2.ctx.state.finds[0]).toBe(true);
    expect(g2.ctx.state.dug.count()).toBe(ctx.state.dug.count());
  });

  it('gameplayStart/Stop strictly alternate through a real panel, rewarded and midgame ads, the cinematic and the ride Skip offer', async () => {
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

    // R2-05: a long ride up with the rewarded Skip on screen. The SDK hears 'stopped' while the
    // ride (the sim) keeps running; the skip ad, the arrival and the hub follow without a double call.
    g.clock.advance(11 * 60); // the trip-2 error hide is over
    ctx.player.teleport(SPAWN_X, rowOfDepth(60));
    await run(g, 0.5);
    expect(ctx.player.callLift()).toBe(true);
    await run(g, 1);
    expect(ctx.player.lift.state).toBe('up');
    const skipBtn = (ui.ride.el as unknown as FakeElement).querySelector('[data-ad="skipRide"]')!;
    expect(isShown(skipBtn)).toBe(true);
    expect(ui.ride.sdkHeld).toBe(true);
    expect(seq().slice(9)).toEqual(['gameplayStop']);
    expect(ctx.gameplay.active).toBe(true); // not paused: the ride goes on
    const d1 = ctx.player.depth();
    await run(g, 1);
    expect(ctx.player.depth()).toBeLessThan(d1);
    skipBtn.click();
    expect(ctx.ads.busy).toBe(true);
    expect(ctx.gameplay.active).toBe(false); // the ad pauses the sim; the SDK was already stopped
    expect(seq().slice(9)).toEqual(['gameplayStop']);
    answer('finish');
    expect(ctx.player.lift.state).toBe('none'); // skipped inside the reward
    await run(g, 5);
    expect(ctx.player.atSurface).toBe(true);
    expect(ui.ride.sdkHeld).toBe(false);
    expect(ui.panels.isOpen('hub')).toBe(true); // no midgame: a rewarded ad was watched this trip
    ui.closePanel('hub');
    expect(seq().slice(9)).toEqual([
      'gameplayStop', // Skip offered on the ride (SDK-only hold; the sim keeps running)
      'gameplayStart', // offer over (ride skipped): the miner walks to the sell stand
      'gameplayStop', // hub
      'gameplayStart', // hub closed
    ]);

    // The decline twin ends the offer at once: gameplayStart while the ride keeps going. Rides down
    // never offer Skip since Roadmap Phase 2 (they last at most lift.maxRideDownS = skipRideMinS),
    // so this is another long ride up.
    g.clock.advance(BALANCE.ads.skipRideCooldownS);
    ctx.player.teleport(SPAWN_X, rowOfDepth(60));
    await run(g, 0.5);
    expect(ctx.player.callLift()).toBe(true);
    await run(g, 1);
    expect(ctx.player.lift.state).toBe('up');
    expect(ui.ride.sdkHeld).toBe(true);
    const n = seq().length;
    expect(seq()[n - 1]).toBe('gameplayStop'); // Skip offered on the ride up
    (ui.ride.el as unknown as FakeElement).querySelector('[data-ad-alt="skipRide"]')!.click();
    expect(ui.ride.sdkHeld).toBe(false);
    expect(seq().slice(n)).toEqual(['gameplayStart']);
    await run(g, 1);
    expect(ui.ride.sdkHeld).toBe(false); // declined for this ride
    expect(seq().slice(n)).toEqual(['gameplayStart']);
    await run(g, 20);
    expect(ctx.player.lift.state).toBe('none');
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
    const toasts: string[] = [];
    ctx.bus.on('toast', (p) => void toasts.push(p.key));
    let rewarded = false;
    ctx.ads.requestRewarded('oreBoost', () => (rewarded = true));
    await run(g, 0.2);
    expect(rewarded).toBe(false);
    expect(toasts).toEqual(['ads.noAdSession']); // says the rewards are gone for the session (R2-04)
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

  it('ride overlay: with an ad blocker the Skip is gone and a notice names the blocker (R2-25)', async () => {
    const shown = async (adblock: boolean, depthM: number) => {
      const platform = new FakePlatform();
      platform.adblock = adblock;
      const g = boot(platform);
      await run(g, 0.1); // the ads manager's startup hasAdblock() check
      g.ctx.player.teleport(SPAWN_X, rowOfDepth(depthM));
      await run(g, 0.3);
      expect(g.ctx.player.callLift()).toBe(true);
      await run(g, 0.5);
      const el = g.ui.ride.el as unknown as FakeElement;
      return {
        notice: isShown(byTestId(el, 'ride-notice')),
        skip: isShown(el.querySelector('[data-ad="skipRide"]')),
        text: byTestId(el, 'ride-notice')!.textContent,
        held: g.ui.ride.sdkHeld,
      };
    };
    const blocked = await shown(true, 60);
    expect(blocked).toMatchObject({ notice: true, skip: false, held: false });
    expect(blocked.text).toBe('Skip ride is off while an ad blocker is on.'); // names the button the player knows (R3-21)
    expect(await shown(false, 60)).toMatchObject({ notice: false, skip: true, held: true });
    expect(await shown(true, 15)).toMatchObject({ notice: false, skip: false }); // a short ride offers no Skip anyway
  });

  /** A save with an equipped pet, then 1 h away; rebooted with the REAL UI on a fake DOM. */
  async function returningPlayer(opts: { adMode?: FakePlatform['adMode']; adsUnavailable?: boolean } = {}) {
    const g0 = boot();
    g0.ctx.economy.addCoins(g0.ctx.pets.eggPrice('dirt') + 5, 'grant');
    expect(g0.ctx.pets.buyEgg('dirt')).toBe(true);
    expect(g0.ctx.pets.hatch(g0.ctx.state.eggs[g0.ctx.state.eggs.length - 1].id)).not.toBeNull();
    await Promise.resolve(); // flush g0's own microtask saves (hatch, purchase) before the clock jumps
    g0.ctx.save.save('test', true);
    g0.clock.wallMs += 3600 * 1000;
    const platform = new FakePlatform();
    platform.store = g0.platform.store;
    platform.adMode = opts.adMode ?? 'finish';
    if (opts.adsUnavailable) Object.assign(platform, { adsUnavailable: () => true });
    let real: UiImpl | null = null;
    const g = createGame({
      platform,
      clock: g0.clock,
      debug: true,
      rngSeed: 7,
      overrides: {
        render: () => noopRender(),
        ui: (c) => (real = createUi(c)),
        audio: () => noopAudio(),
        input: () => noopInput(),
      },
    });
    g.ctx.bus.strict = true;
    g.ctx.characters.init();
    g.ctx.museum.init();
    const dom = fakeRoot(800, 450);
    real!.init(dom.asHtml);
    await Promise.resolve();
    await Promise.resolve(); // the ads manager's startup hasAdblock() check
    const off = g.computeOffline();
    expect(off && off.coins).toBeGreaterThan(0);
    const shell: SessionShell = createSessionShell(g.ctx, g.ads, { offlineExpected: true });
    shell.firstFrame();
    expect(shell.begun).toBe(false); // the card's event is a tick late (main emits it via setTimeout)
    g.ctx.bus.emit('offline:earnings', off!);
    shell.frame(DT);
    const tid = (id: string): FakeElement => byTestId(dom.root, id)!;
    return { g, platform, shell, dom, tid, off: off!, ui: real!, clock: g0.clock };
  }

  it('return card at boot is a short blocking welcome panel: no gameplayStart, no world input, until it closes (R2-11)', async () => {
    const r = await returningPlayer();
    const { g, platform, tid } = r;
    const { ctx } = g;
    await run(g, 0.2);
    expect(isShown(tid('return-card'))).toBe(true);
    expect(tid('return-card').getAttribute('role')).toBe('dialog');
    // Blocking: the sim is paused, the SDK has not heard gameplayStart, the ×2 sits on a stopped screen.
    expect(ctx.gameplay.active).toBe(false);
    expect(g.gameplay.has('panel:return')).toBe(true);
    expect(r.shell.begun).toBe(true);
    expect(sdkSeq(platform)).toEqual([]);
    expect(isShown(tid('return-double'))).toBe(true);
    expect(isShown(tid('return-collect'))).toBe(true);
    // Same size and style (.dh-pair twins).
    expect(tid('return-double').className).toBe(tid('return-collect').className);
    expect(dom(r).classList.contains('has-panel')).toBe(true); // top-right HUD and touch controls step aside
    // No world input while it is up: a held dig does nothing.
    const broken = ctx.state.stats.blocksBroken;
    const y0 = ctx.player.y;
    ctx.input.state.digDown = true;
    await run(g, 2);
    expect(ctx.state.stats.blocksBroken).toBe(broken);
    expect(ctx.player.y).toBe(y0);
    expect(isShown(tid('return-double'))).toBe(true); // nothing closed the offer
    // Collect: paid once, the card closes, and the first gameplayStart goes out.
    const coins = ctx.state.coins;
    tid('return-collect').click();
    expect(ctx.state.coins).toBe(coins + r.off.coins);
    expect(isShown(tid('return-card'))).toBe(false);
    expect(ctx.gameplay.active).toBe(true);
    expect(sdkSeq(platform)).toEqual(['gameplayStart']);
    await run(g, 1);
    expect(ctx.state.stats.blocksBroken).toBeGreaterThan(broken); // the held dig works now
    expect(dom(r).classList.contains('has-panel')).toBe(false);
    expect(sdkSeq(platform)).toEqual(['gameplayStart']);
  });

  it('return card ×2: the ad closes it and pays double; one gameplayStart after both blocks (R2-11)', async () => {
    const r = await returningPlayer({ adMode: 'pending' });
    const { g, platform, tid } = r;
    await run(g, 0.2);
    const coins = g.ctx.state.coins;
    tid('return-double').click();
    expect(g.ctx.ads.busy).toBe(true);
    await run(g, 30); // a slow ad: the card's 15 s timer waits for it
    expect(isShown(tid('return-card'))).toBe(true);
    const cb = platform.pending[platform.pending.length - 1].cb;
    cb.adStarted?.();
    cb.adFinished?.();
    expect(g.ctx.state.coins).toBe(coins + 2 * r.off.coins);
    expect(isShown(tid('return-card'))).toBe(false);
    expect(g.ctx.gameplay.active).toBe(true);
    expect(sdkSeq(platform)).toEqual(['gameplayStart']);
  });

  it('keys during a pending ad reach nothing: the return card and the hub stay open (R2-06, L45)', async () => {
    const r = await returningPlayer({ adMode: 'pending' });
    const { g, platform, tid } = r;
    const win = r.dom.doc.defaultView;
    await run(g, 0.2);
    tid('return-double').click();
    expect(g.ctx.ads.busy).toBe(true);
    for (const key of [{ code: 'Space', key: ' ' }, { code: 'Escape', key: 'Escape' }]) win.dispatchEvent(new FakeEvent('keydown', key));
    expect(isShown(tid('return-card'))).toBe(true);
    const cb = platform.pending[platform.pending.length - 1].cb;
    cb.adError?.({ code: 'unfilled', message: 'test' });
    expect(g.ctx.ads.busy).toBe(false);
    await run(g, 0.2);
    expect(isShown(tid('return-card'))).toBe(true); // no reward: the card waits for Collect
    expect(isShown(tid('return-double'))).toBe(false); // hidden after the error
    win.dispatchEvent(new FakeEvent('keydown', { code: 'Space', key: ' ' }));
    expect(isShown(tid('return-card'))).toBe(false);
    // The hub: Esc while the 2x Ore ad is pending leaves it open; after the ad, Esc closes it.
    r.clock.advance(BALANCE.ads.hideAfterErrorS);
    g.ctx.ui.openPanel('hub');
    await run(g, 0.2);
    expect(g.ctx.ui.isFullPanelOpen()).toBe(true);
    g.ctx.ads.requestRewarded('oreBoost', () => {});
    expect(g.ctx.ads.busy).toBe(true);
    win.dispatchEvent(new FakeEvent('keydown', { code: 'Escape', key: 'Escape' }));
    expect(g.ctx.ui.isFullPanelOpen()).toBe(true);
    const cb2 = platform.pending[platform.pending.length - 1].cb;
    cb2.adStarted?.();
    cb2.adFinished?.();
    win.dispatchEvent(new FakeEvent('keydown', { code: 'Escape', key: 'Escape' }));
    expect(g.ctx.ui.isFullPanelOpen()).toBe(false);
    expectAlternating(sdkSeq(platform));
  });

  it('return card closes by itself after 15 s, or on a dig key or Esc; never on the ad (R2-11)', async () => {
    const auto = await returningPlayer();
    await run(auto.g, BALANCE.offline.returnCardAutoCollectS - 1);
    expect(isShown(auto.tid('return-card'))).toBe(true);
    expect(sdkSeq(auto.platform)).toEqual([]);
    await run(auto.g, 1.5);
    expect(isShown(auto.tid('return-card'))).toBe(false);
    expect(sdkSeq(auto.platform)).toEqual(['gameplayStart']);
    expect(auto.platform.calls.filter((c) => c.startsWith('requestAd')).length).toBe(0);
    for (const key of [{ code: 'Space', key: ' ' }, { code: 'KeyS', key: 's' }, { code: 'Escape', key: 'Escape' }]) {
      const r = await returningPlayer();
      await run(r.g, 0.2);
      const coins = r.g.ctx.state.coins;
      r.dom.doc.defaultView.dispatchEvent(new FakeEvent('keydown', key));
      expect(isShown(r.tid('return-card')), key.code).toBe(false);
      expect(r.g.ctx.state.coins).toBe(coins + r.off.coins); // Collect, not ×2
      expect(r.platform.calls.filter((c) => c.startsWith('requestAd')).length).toBe(0);
      expect(sdkSeq(r.platform)).toEqual(['gameplayStart']);
    }
    // Basic Launch: the card is coin-only but still blocks the same way.
    const basic = await returningPlayer({ adsUnavailable: true });
    await run(basic.g, 0.2);
    expect(isShown(basic.tid('return-double'))).toBe(false);
    expect(isShown(basic.tid('return-notice'))).toBe(true);
    expect(basic.g.ctx.gameplay.active).toBe(false);
    basic.tid('return-collect').click();
    expect(sdkSeq(basic.platform)).toEqual(['gameplayStart']);
  });

  it('leaving the page under the return card keeps the payout: no save, the next boot shows the same card (R3-27)', async () => {
    const r = await returningPlayer();
    const { g, platform, shell, tid } = r;
    await run(g, 0.2);
    expect(isShown(tid('return-card'))).toBe(true);
    expect(RETURN_CARD_BLOCK).toBe(RETURN_BLOCK); // the shell skips the save under exactly this block
    const key = BALANCE.save.key;
    const before = platform.store.get(key);
    expect(before).toBeTruthy();
    // A tab switch, then a reload or close, while the card is still up: nothing overwrites lastSeen.
    expect(shell.leave('hidden')).toBe(false);
    expect(shell.leave('pagehide')).toBe(false);
    expect(platform.store.get(key)).toBe(before);
    // The reload: the same payout is waiting, so the next boot opens the card again.
    const again = boot(platform, r.clock);
    const off2 = again.computeOffline();
    expect(off2 && off2.coins).toBeGreaterThanOrEqual(r.off.coins);
    // The card still works after the tab comes back; once it is collected, leaving saves as usual.
    shell.pageVisible();
    const coins = g.ctx.state.coins;
    tid('return-collect').click();
    expect(g.ctx.state.coins).toBe(coins + r.off.coins);
    expect(shell.leave('pagehide')).toBe(true);
    expect(platform.store.get(key)).not.toBe(before);
    const after = boot(platform, r.clock);
    expect(after.ctx.state.coins).toBe(g.ctx.state.coins); // paid once, kept
    expect(after.computeOffline()).toBeNull(); // nothing left to pay twice
  });

  /** A fresh game with the REAL UI on a fake DOM (hub, ride overlay, return card), gameplay begun. */
  async function freshRealUi(platform = new FakePlatform()) {
    let real: UiImpl | null = null;
    const clock = new TestClock();
    const g = createGame({
      platform,
      clock,
      debug: true,
      rngSeed: 7,
      overrides: { render: () => noopRender(), ui: (c) => (real = createUi(c)), audio: () => noopAudio(), input: () => noopInput() },
    });
    g.ctx.bus.strict = true;
    g.ctx.characters.init();
    g.ctx.museum.init();
    const d = fakeRoot(1280, 720);
    real!.init(d.asHtml);
    await Promise.resolve();
    await Promise.resolve(); // the ads manager's startup hasAdblock() check
    g.ctx.gameplay.begin();
    const q = (sel: string): FakeElement => d.root.querySelector(sel)!;
    return { g, platform, clock, q, tid: (id: string): FakeElement => byTestId(d.root, id)! };
  }

  /** Dig to `depthM`, ride up (declining any Skip) and wait for the hub. */
  async function toHubFrom(r: Awaited<ReturnType<typeof freshRealUi>>, depthM: number): Promise<void> {
    const { ctx } = r.g;
    ctx.player.teleport(SPAWN_X, rowOfDepth(depthM));
    await run(r.g, 0.5);
    expect(ctx.player.callLift()).toBe(true);
    await run(r.g, 0.5);
    const alt = r.q('[data-ad-alt="skipRide"]');
    if (isShown(alt)) alt.click();
    await run(r.g, 40);
    expect(ctx.player.atSurface).toBe(true);
    expect(ctx.ui.isFullPanelOpen()).toBe(true); // the hub (no midgame in the first 3 minutes)
  }

  it('Ride down from the hub never offers Skip (Roadmap Phase 2: at most lift.maxRideDownS): gameplayStart when the hub closes', async () => {
    const r = await freshRealUi();
    const { g, platform } = r;
    const { ctx } = g;
    const seq = (): string[] => sdkSeq(platform);
    await toHubFrom(r, 60);
    const n = seq().length;
    expect(seq()[n - 1]).toBe('gameplayStop'); // the hub
    r.tid('ride-down').click();
    expect(ctx.ui.isFullPanelOpen()).toBe(false);
    expect(g.gameplay.holds('ride')).toBe(false); // no Skip is coming: no SDK-only hold
    expect(seq().slice(n)).toEqual(['gameplayStart']);
    for (let i = 0; i < 40 && ctx.player.lift.state === 'none'; i++) await run(g, 0.1);
    expect(ctx.player.lift.state).toBe('down');
    expect(ctx.player.lift.durationS).toBeLessThanOrEqual(BALANCE.lift.maxRideDownS);
    await run(g, 0.3);
    expect(isShown(r.q('[data-ad="skipRide"]'))).toBe(false);
    await run(g, 10);
    expect(ctx.player.lift.state).toBe('none');
    expect(seq().slice(n)).toEqual(['gameplayStart']);
    expectAlternating(seq());
  });

  it('Ride down from the hub with no Skip coming (short ride, or the Skip on cooldown): gameplayStart when the hub closes', async () => {
    // A 15 m ride lasts 3 s: no Skip, so the hub's hold is let go at once.
    const short = await freshRealUi();
    await toHubFrom(short, 15);
    const n = sdkSeq(short.platform).length;
    short.tid('ride-down').click();
    expect(short.g.gameplay.holds('ride')).toBe(false);
    expect(sdkSeq(short.platform).slice(n)).toEqual(['gameplayStart']);
    await run(short.g, 6);
    expect(sdkSeq(short.platform).slice(n)).toEqual(['gameplayStart']);
    // A long ride, but the Skip was just used: same.
    const cool = await freshRealUi();
    await toHubFrom(cool, 60);
    cool.g.ctx.state.cooldowns[COOLDOWN.skipRideReadyAt] = cool.clock.now() + 60_000;
    const m = sdkSeq(cool.platform).length;
    cool.tid('ride-down').click();
    expect(cool.g.gameplay.holds('ride')).toBe(false);
    expect(sdkSeq(cool.platform).slice(m)).toEqual(['gameplayStart']);
    await run(cool.g, 4);
    expect(sdkSeq(cool.platform).slice(m)).toEqual(['gameplayStart']);
    expectAlternating(sdkSeq(cool.platform));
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
      // QA R2-03: a dig held on the lawn now rides back down (it used to dig a second shaft at the
      // sell stand, which this count once included), so let go before the lift.
      ctx.input.state.digDown = false;
      ctx.player.callLift();
      await run(g, 30);
      ctx.economy.sellAll();
    }
    expect(ctx.state.stats.blocksBroken).toBeGreaterThan(10);
    expect(ctx.state.coins).toBeGreaterThan(0);
  });
});
