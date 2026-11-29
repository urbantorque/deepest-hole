import { describe, expect, it } from 'vitest';
import type { AdsApi } from '../src/core/contracts';
import { UPGRADE_KINDS, type RewardedPlacement } from '../src/core/ids';
import { createTestCtx } from '../src/core/testing';
import { FINDS } from '../src/content/finds';
import { FakeEvent, byTestId, fakeRoot, isShown, type FakeElement } from '../src/ui/dev/fakeDom';
import { createUi } from '../src/ui/ui';

interface Opts {
  touch?: boolean;
  adsVisible?: boolean;
  adsHidden?: boolean;
  /** Rewarded requests pay out synchronously (true) or error (false). */
  adPays?: boolean;
}

function setup(opts: Opts = {}) {
  const ctx = createTestCtx();
  const gate: string[] = [];
  ctx.gameplay = { block: (r) => gate.push('+' + r), unblock: (r) => gate.push('-' + r), active: true, begin: () => {} };
  const adRequests: RewardedPlacement[] = [];
  const ads = {
    busy: false,
    adsHidden: opts.adsHidden ?? false,
    rewardedVisible: () => opts.adsVisible ?? true,
    cooldownLeftS: () => 0,
    requestRewarded(p: RewardedPlacement, ok: () => void, fail?: (c: string) => void) {
      adRequests.push(p);
      if (opts.adPays ?? true) ok();
      else fail?.('unfilled');
    },
    forceErrors: () => {},
  };
  ctx.ads = ads as AdsApi;
  const calls: string[] = [];
  ctx.player.rideDown = () => {
    calls.push('rideDown');
    return true;
  };
  ctx.player.callLift = () => {
    calls.push('callLift');
    return true;
  };
  ctx.player.skipRide = () => void calls.push('skipRide');
  ctx.hazard.resolveCaveIn = (via) => void calls.push('resolve:' + via);
  ctx.economy.startOreBoost = () => void calls.push('startOreBoost');
  ctx.economy.addCoins = (n, src) => void calls.push('addCoins:' + n + ':' + src);
  ctx.economy.sellAll = () => {
    calls.push('sellAll');
    return 10;
  };
  ctx.economy.buy = (k) => {
    calls.push('buy:' + k);
    return true;
  };
  if (opts.touch) (ctx.input as { isTouch: boolean }).isTouch = true;
  const ui = createUi(ctx);
  ctx.ui = ui;
  const { doc, root, asHtml } = fakeRoot(1280, 720);
  ui.init(asHtml);
  const frames = (seconds: number, fps = 60) => {
    for (let i = 0; i < Math.round(seconds * fps); i++) ui.update(1 / fps);
  };
  const tid = (id: string) => byTestId(root, id);
  return { ctx, ui, doc, root, gate, calls, adRequests, ads, frames, tid };
}

function texts(root: FakeElement): string[] {
  const out: string[] = [];
  for (const e of root.walk()) if (e.children.length === 0 && e.textContent) out.push(e.textContent);
  return out;
}

describe('Lane D: DOM hooks (ARCHITECTURE §13)', () => {
  it('builds every data-testid e2e relies on', () => {
    const { tid, root } = setup();
    const ids = [
      'hud-depth', 'hud-coins', 'hud-backpack', 'inspector-bubble', 'grade-stamp', 'hub', 'hub-close', 'sell-all',
      'shop-buy-tool', 'ride-down', 'lift-button', 'ride-overlay', 'return-card', 'return-collect', 'return-double',
      'cavein-panel', 'cavein-ad', 'cavein-pay', 'cavein-letgo', 'event-chip', 'board', 'touch-left', 'touch-right',
      'touch-float', 'ad-busy',
    ];
    for (const t of ['tools', 'upgrades', 'eggs', 'pets', 'museum', 'rebirth']) ids.push('shop-tab-' + t);
    for (const k of UPGRADE_KINDS) ids.push('shop-buy-' + k);
    const missing = ids.filter((id) => !tid(id));
    expect(missing).toEqual([]);
    for (const f of FINDS) {
      const e = tid('journal-entry-' + f.key);
      expect(e, f.key).not.toBeNull();
      expect(e!.getAttribute('data-found')).toBe('false');
    }
    // every rewarded button has a twin
    for (const p of ['oreBoost', 'skipRide', 'keepBackpack', 'offlineDouble']) {
      expect(root.querySelectorAll('[data-ad="' + p + '"]').length, p).toBe(1);
      expect(root.querySelectorAll('[data-ad-alt="' + p + '"]').length, p).toBe(1);
    }
  });

  it('touch devices tag the lift button touch-lift and drive input.setVirtual', () => {
    const { tid, ctx, frames, root } = setup({ touch: true });
    const virt: string[] = [];
    ctx.input.setVirtual = (b, down) => void virt.push(b + ':' + down);
    frames(0.2);
    expect(tid('touch-lift')).not.toBeNull();
    expect(root.classList.contains('is-touch')).toBe(true);
    const left = tid('touch-left')!;
    left.dispatchEvent(new FakeEvent('pointerdown'));
    left.dispatchEvent(new FakeEvent('pointerup'));
    expect(virt).toEqual(['left:true', 'left:false']);
  });
});

describe('Lane D: hub panel (SPEC §15, §16 gameplayStop pairing)', () => {
  it('opens on surface:ready and pairs block/unblock exactly once per open', () => {
    const { ctx, gate, tid, frames, doc, calls } = setup();
    ctx.bus.emit('surface:ready', {});
    ctx.bus.emit('surface:ready', {});
    frames(0.2);
    expect(isShown(tid('hub'))).toBe(true);
    expect(ctx.ui.isFullPanelOpen()).toBe(true);
    expect(gate).toEqual(['+panel:hub']);
    doc.defaultView.dispatchEvent(new FakeEvent('keydown', { key: 'Escape' }));
    expect(isShown(tid('hub'))).toBe(false);
    expect(gate).toEqual(['+panel:hub', '-panel:hub']);
    ctx.ui.openPanel('hub');
    tid('hub-close')!.click();
    ctx.ui.openPanel('hub');
    tid('ride-down')!.click();
    expect(calls).toContain('rideDown');
    expect(gate).toEqual(['+panel:hub', '-panel:hub', '+panel:hub', '-panel:hub', '+panel:hub', '-panel:hub']);
    expect(ctx.ui.isFullPanelOpen()).toBe(false);
  });

  it('first visit opens on Tools with the Pickaxe highlighted; sell and buy call the economy', () => {
    const { ctx, tid, frames, calls, root } = setup();
    ctx.state.backpack.count = 4;
    ctx.state.backpack.value = 40;
    ctx.economy.shopItems = () => [
      { kind: 'tool', nameKey: 'tool.pickaxe', level: 0, maxed: false, locked: false, cost: 6, affordable: true, current: 1, next: 3 },
    ];
    ctx.bus.emit('surface:ready', {});
    frames(0.3);
    expect(tid('shop-tab-tools')!.getAttribute('aria-selected')).toBe('true');
    expect(ctx.state.hints.pickaxe).toBe(true);
    const ribbon = [...root.walk()].find((e) => e.classList.contains('dh-hero__ribbon'))!;
    expect(isShown(ribbon)).toBe(true);
    expect(tid('sell-all')!.textContent).toContain('SELL ALL +40');
    tid('sell-all')!.click();
    tid('shop-buy-tool')!.click();
    expect(calls).toContain('sellAll');
    expect(calls).toContain('buy:tool');
  });

  it('rewarded 2x Ore: video button + same-size coin twin; hidden ads leave the coin twin and a notice', () => {
    const s = setup({ adsVisible: true });
    s.ctx.bus.emit('surface:ready', {});
    s.frames(0.3);
    const ad = s.root.querySelector('[data-ad="oreBoost"]')!;
    const alt = s.root.querySelector('[data-ad-alt="oreBoost"]')!;
    expect(isShown(ad)).toBe(true);
    expect(isShown(alt)).toBe(true);
    // identical size and style (the coin twin may only add the dimmed can't-afford state)
    expect(alt.className.replace(/\s*is-poor/, '')).toBe(ad.className);
    ad.click();
    expect(s.adRequests).toEqual(['oreBoost']);
    expect(s.calls).toContain('startOreBoost'); // granted inside the reward callback

    const h = setup({ adsVisible: false, adsHidden: true });
    h.ctx.bus.emit('surface:ready', {});
    h.frames(0.3);
    expect(isShown(h.root.querySelector('[data-ad="oreBoost"]'))).toBe(false);
    expect(isShown(h.root.querySelector('[data-ad-alt="oreBoost"]'))).toBe(true);
    const notice = [...h.root.walk()].filter((e) => e.textContent === 'Video rewards are resting. Coin options below.' && e.children.length === 0);
    expect(notice.some((n) => isShown(n))).toBe(true);
  });

  it('no visible rewarded button anywhere when every ad errors (Basic Launch)', () => {
    const s = setup({ adsVisible: false, adsHidden: true, adPays: false });
    s.ctx.bus.emit('surface:ready', {});
    s.ctx.bus.emit('offline:earnings', { coins: 50, awayS: 3600, cappedS: 3600, passedBy: [] });
    s.frames(0.3);
    const visibleAds = s.root.querySelectorAll('[data-ad]').filter((e) => isShown(e));
    expect(visibleAds).toEqual([]);
    expect(isShown(s.root.querySelector('[data-ad-alt="oreBoost"]'))).toBe(true);
    expect(isShown(s.tid('return-collect'))).toBe(true);
  });
});

describe('Lane D: grade stamp -> grade:done -> hub', () => {
  it('shows the stamp, emits grade:done exactly once, and opens the hub on surface:ready', () => {
    const { ctx, tid, frames } = setup();
    let done = 0;
    ctx.bus.on('grade:done', () => {
      done++;
      ctx.bus.emit('surface:ready', {}); // Lane E: no midgame -> ready at once
    });
    ctx.bus.emit('grade:stamped', { grade: 'B', verdictKey: 'grade.B.0' });
    ctx.bus.emit('surface:arrived', { depthGained: 12, oreValue: 40, finds: 1, maxDepth: 12 });
    frames(0.5);
    expect(isShown(tid('grade-stamp'))).toBe(true);
    expect(tid('grade-stamp')!.textContent).toContain('B');
    expect(done).toBe(0);
    frames(2);
    expect(done).toBe(1);
    expect(isShown(tid('grade-stamp'))).toBe(false);
    expect(isShown(tid('hub'))).toBe(true);
    frames(5);
    expect(done).toBe(1);
  });

  it('opens the hub anyway if surface:ready never arrives', () => {
    const { ctx, tid, frames } = setup();
    ctx.bus.emit('surface:arrived', { depthGained: 12, oreValue: 40, finds: 1, maxDepth: 12 });
    frames(2.6); // fallback grade:done
    expect(isShown(tid('hub'))).toBe(false);
    frames(3);
    expect(isShown(tid('hub'))).toBe(true);
  });
});

describe('Lane D: HUD throttle (<= 10 Hz DOM writes)', () => {
  it('writes the depth text at most 10 times a second even at 144 fps', () => {
    const { ctx, ui, tid } = setup();
    const depthNum = tid('hud-depth')!.children[0];
    const before = depthNum.textWrites;
    const t0 = ui.internals.ticks();
    for (let i = 0; i < 144 * 2; i++) {
      ctx.player.teleport(25, i); // depth changes every frame
      ui.update(1 / 144);
    }
    expect(ui.internals.ticks() - t0).toBeLessThanOrEqual(21);
    expect(depthNum.textWrites - before).toBeLessThanOrEqual(21);
    expect(depthNum.textWrites - before).toBeGreaterThan(5);
  });

  it('does not rewrite unchanged values', () => {
    const { ui, tid } = setup();
    ui.update(0.2);
    const coins = tid('hud-coins')!;
    const writes = [...coins.walk()].reduce((n, e) => n + e.textWrites, 0);
    for (let i = 0; i < 120; i++) ui.update(1 / 60);
    expect([...coins.walk()].reduce((n, e) => n + e.textWrites, 0)).toBe(writes);
  });
});

describe('Lane D: return card (SPEC §7)', () => {
  it('shows capped earnings + who passed you, auto-collects after 15 s exactly once', () => {
    const { ctx, tid, frames, calls } = setup();
    const got: { coins: number; doubled: boolean }[] = [];
    ctx.bus.on('offline:collected', (p) => void got.push({ ...p }));
    ctx.bus.emit('offline:earnings', { coins: 12400, awayS: 9000, cappedS: 7200, passedBy: ['Mole Patrol'] });
    frames(0.2);
    const card = tid('return-card')!;
    expect(isShown(card)).toBe(true);
    expect(card.textContent).toContain('12.4K');
    expect(card.textContent).toContain('Mole Patrol passed you while you were away.');
    frames(14);
    expect(got).toEqual([]);
    frames(1.5);
    expect(got).toEqual([{ coins: 12400, doubled: false }]);
    expect(calls).toContain('addCoins:12400:offline'); // test economy did not add them: UI fallback
    expect(isShown(card)).toBe(false);
    frames(20);
    expect(got.length).toBe(1);
  });

  it('collects on the first dig, and the x2 button pays double inside the reward', () => {
    const a = setup();
    const gotA: number[] = [];
    a.ctx.bus.on('offline:collected', (p) => void gotA.push(p.coins));
    a.ctx.bus.emit('offline:earnings', { coins: 300, awayS: 600, cappedS: 600, passedBy: [] });
    a.ctx.bus.emit('block:hit', { x: 25, y: 0, layer: 0, progress: 0.5, hp: 1 });
    expect(gotA).toEqual([300]);

    const b = setup({ adsVisible: true });
    const gotB: { coins: number; doubled: boolean }[] = [];
    b.ctx.bus.on('offline:collected', (p) => void gotB.push({ ...p }));
    b.ctx.bus.emit('offline:earnings', { coins: 300, awayS: 600, cappedS: 600, passedBy: [] });
    b.frames(0.2);
    expect(isShown(b.tid('return-double'))).toBe(true);
    b.tid('return-double')!.click();
    expect(b.adRequests).toEqual(['offlineDouble']);
    expect(gotB).toEqual([{ coins: 600, doubled: true }]);
  });
});

describe('Lane D: cave-in panel (SPEC §6)', () => {
  it('opens on a cave-in, offers equal options, resolves through the hazard, closes on resolved', () => {
    const { ctx, tid, frames, gate, calls, doc } = setup({ adsVisible: false });
    ctx.hazard.keepCost = () => 150;
    ctx.bus.emit('cavein', { backpackValue: 500, guard: false });
    frames(0.2);
    expect(isShown(tid('cavein-panel'))).toBe(true);
    expect(gate).toEqual(['+panel:caveIn']);
    expect(isShown(tid('cavein-ad'))).toBe(false);
    expect(isShown(tid('cavein-pay'))).toBe(true);
    expect(tid('cavein-pay')!.textContent).toContain('150');
    expect(tid('cavein-pay')!.classList.contains('is-poor')).toBe(true); // 0 coins: visible, dimmed
    expect(tid('cavein-pay')!.disabled).toBe(false);
    doc.defaultView.dispatchEvent(new FakeEvent('keydown', { key: 'Escape' }));
    expect(isShown(tid('cavein-panel'))).toBe(true); // a choice is required
    tid('cavein-letgo')!.click();
    expect(calls).toContain('resolve:none');
    ctx.bus.emit('cavein:resolved', { kept: false, via: 'none' });
    expect(isShown(tid('cavein-panel'))).toBe(false);
    expect(gate).toEqual(['+panel:caveIn', '-panel:caveIn']);
  });

  it('the ad option resolves only inside the reward callback; a Guard cave-in shows no panel', () => {
    const s = setup({ adsVisible: true });
    s.ctx.bus.emit('cavein', { backpackValue: 500, guard: false });
    s.frames(0.2);
    expect(isShown(s.tid('cavein-ad'))).toBe(true);
    s.tid('cavein-ad')!.click();
    expect(s.calls).toContain('resolve:ad');

    const g = setup();
    g.ctx.bus.emit('cavein', { backpackValue: 500, guard: true });
    g.frames(0.2);
    expect(isShown(g.tid('cavein-panel'))).toBe(false);
    expect(g.gate).toEqual([]);
    expect(g.tid('toast')!.textContent).toContain('took the hit');
  });
});

describe('Lane D: hatch overlay, cards, toasts, busy, capture', () => {
  it('hatch is a full panel, skippable after 1 s', () => {
    const { ctx, gate, frames, tid } = setup();
    ctx.bus.emit('hatch:start', { eggId: 7, kind: 'dirt' });
    ctx.bus.emit('pet:hatched', { petId: 8, species: 0, rarity: 2 });
    expect(gate).toEqual(['+panel:hatch']);
    const panel = tid('hatch-panel')!;
    panel.parentElement!.click(); // too early: ignored
    expect(panel.classList.contains('is-reveal')).toBe(false);
    frames(1.1);
    panel.parentElement!.click();
    expect(panel.classList.contains('is-reveal')).toBe(true);
    expect(panel.textContent).toContain('Mole Pup');
    frames(0.6);
    panel.parentElement!.click();
    expect(gate).toEqual(['+panel:hatch', '-panel:hatch']);
  });

  it('find cards and certificates never block gameplay', () => {
    const { ctx, gate, frames, root } = setup();
    ctx.bus.emit('find:found', { id: 0, duplicate: false, coins: 0, x: 25, y: 6 });
    frames(0.1);
    ctx.bus.emit('certificate', { depth: 100 });
    frames(0.1);
    expect(gate).toEqual([]);
    const card = [...root.walk()].find((e) => e.classList.contains('dh-card'))!;
    expect(isShown(card)).toBe(true);
    expect(card.textContent).toContain('Rubber Duck');
    frames(6);
    expect(card.textContent).toContain('APPROVED');
  });

  it('exactly one element carries data-testid="toast": the newest', () => {
    const { ctx, root } = setup();
    ctx.bus.emit('toast', { key: 'ads.noAd', tone: 'warn' });
    ctx.bus.emit('toast', { key: 'toast.notEnoughCoins', tone: 'warn' });
    ctx.bus.emit('toast', { key: 'ads.noAd', tone: 'warn' });
    const all = root.querySelectorAll('[data-testid="toast"]');
    expect(all.length).toBe(1);
    expect(all[0].textContent).toBe('No ad available right now, try again later');
  });

  it('ad spinner blocks input while an ad is pending; capture mode hides the HUD', () => {
    const { ui, tid, root } = setup();
    ui.setAdBusy(true);
    expect(isShown(tid('ad-busy'))).toBe(true);
    ui.setAdBusy(false);
    expect(isShown(tid('ad-busy'))).toBe(false);
    ui.setCaptureMode(true);
    expect(root.classList.contains('is-capture')).toBe(true);
  });

  it('Inspector lines show for 3 s, with params from inspector.current()', () => {
    const { ctx, tid, frames } = setup();
    ctx.inspector.current = () => ({ key: 'insp.overtaken.0', params: { crew: 'Mole Patrol' }, untilS: 3 });
    ctx.bus.emit('inspector:say', { key: 'insp.overtaken.0', trigger: 'overtaken', priority: false });
    const b = tid('inspector-bubble')!;
    expect(isShown(b)).toBe(true);
    expect(b.textContent).toContain('Mole Patrol just passed you');
    frames(3.2);
    expect(isShown(b)).toBe(false);
  });

  it('renders no raw i18n keys anywhere after opening every tab', () => {
    const { ctx, tid, frames, root } = setup();
    ctx.bus.emit('surface:ready', {});
    for (const t of ['tools', 'upgrades', 'eggs', 'pets', 'museum', 'rebirth']) {
      tid('shop-tab-' + t)!.click();
      frames(0.15);
    }
    ctx.bus.emit('offline:earnings', { coins: 50, awayS: 600, cappedS: 600, passedBy: ['crew.molePatrol'] });
    ctx.bus.emit('layer:entered', { layer: 2, first: true });
    frames(0.2);
    const raw = texts(root).filter((s) => /^[a-z]+(\.[a-zA-Z0-9]+)+$/.test(s));
    expect(raw).toEqual([]);
  });
});
