import { describe, expect, it } from 'vitest';
import type { AdsApi, AdsHiddenReason } from '../src/core/contracts';
import { UPGRADE_KINDS, type RewardedPlacement } from '../src/core/ids';
import { createTestCtx } from '../src/core/testing';
import { FINDS } from '../src/content/finds';
import { FakeEvent, byTestId, fakeRoot, isShown, type FakeElement } from '../src/ui/dev/fakeDom';
import { en } from '../src/ui/i18n/en';
import { ICON_COIN } from '../src/ui/icons';
import { createUi } from '../src/ui/ui';

interface Opts {
  touch?: boolean;
  adsVisible?: boolean;
  adsHidden?: boolean;
  /** Rewarded requests pay out synchronously (true) or error (false). */
  adPays?: boolean;
  /** AdsApi.hiddenReason (default: 'error' while adsHidden, else null). */
  hiddenReason?: AdsHiddenReason | null;
  /** Runs on the ctx before createUi (platform / input stubs). */
  configure?: (ctx: ReturnType<typeof createTestCtx>) => void;
}

function setup(opts: Opts = {}) {
  const ctx = createTestCtx();
  const gate: string[] = [];
  ctx.gameplay = { block: (r) => gate.push('+' + r), unblock: (r) => gate.push('-' + r), active: true, begin: () => {} };
  const adRequests: RewardedPlacement[] = [];
  const ads = {
    busy: false,
    adsHidden: opts.adsHidden ?? false,
    hiddenReason: opts.hiddenReason !== undefined ? opts.hiddenReason : opts.adsHidden ? ('error' as const) : null,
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
  if (opts.configure) opts.configure(ctx);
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
    // identical size and style in every state, also when the coins don't cover it (QA R1-08)
    expect(s.ctx.state.coins).toBeLessThan(s.ctx.economy.oreBoostCoinCost());
    expect(alt.className).toBe(ad.className);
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
    // 0 coins: still visible and styled exactly like the other options (QA R1-08); pressing explains.
    expect(tid('cavein-pay')!.className).toBe(tid('cavein-letgo')!.className);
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

describe('Lane D: legible text at 800x450 (SPEC §15, QA R1-09)', () => {
  it('root size is at least 13 px and no rule shrinks text below .92 of it, nesting included', async () => {
    const { CSS } = await import('../src/ui/styles');
    expect(CSS).toMatch(/--fs:clamp\(13px,/);
    // Containers whose own font-size is not 1em, and rules that live inside them.
    const PARENT: [RegExp, number][] = [
      [/\.dh-badge|\.dh-brow__/, 0.95], // .dh-brow
      [/\.dh-tabhint|\.dh-tab__/, 0.95], // .dh-tab
      [/\.dh-pop__tag/, 1.25], // .dh-pop
      [/\.dh-stamp__verdict small/, 1.08],
      [/\.dh-depth small/, 2.35],
      [/\.dh-speech__who/, 1.02],
    ];
    const bad: string[] = [];
    const re = /([^{}]+)\{([^{}]*)\}/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(CSS))) {
      const fs = /font-size:([\d.]+)em/.exec(m[2]);
      if (!fs) continue;
      const v = Number(fs[1]);
      for (const raw of m[1].split(',')) {
        const sel = raw.trim();
        if (sel.includes('is-short') && v < 1 && !/dh-depth|dh-stamp__letter/.test(sel)) bad.push(sel + ' shrinks text on small screens');
        let f = 1;
        for (const [p, k] of PARENT) if (p.test(sel)) f = k;
        if (v * f < 0.92 - 1e-9) bad.push(sel + ' = ' + (v * f).toFixed(3) + 'em');
      }
    }
    expect(bad).toEqual([]);
    // 13 px root x .92 >= 11.96 px: nothing below ~12 px at 800x450 (13.2 px root there).
    expect(13.2 * 0.92).toBeGreaterThanOrEqual(12);
  });
});

describe('Lane D: overtake toasts, held cards, mechanic hints (QA R1-35, R1-13)', () => {
  it('merges a burst of overtakes in the first minutes into a few toasts, and never shows one over the hub', () => {
    const s = setup();
    s.ctx.rivals.nameOf = (id: number) => ['Mole Patrol', 'Rock Bottom', 'Gem Grubbers', 'Deep Divers'][id] ?? 'Granite Gang';
    const shown: string[] = [];
    const toast = () => s.tid('toast');
    let last = '';
    const watch = () => {
      const el = toast();
      const txt = el && isShown(el) ? el.textContent : '';
      if (txt && txt !== last) shown.push(txt);
      last = txt;
    };
    const pass = (id: number) => s.ctx.bus.emit('rival:overtake', { crewId: id, byPlayer: true, bonus: 5 });
    // The QA log: six passes in the first 45 s.
    const at = [18.8, 25.2, 28.9, 34.1, 36.9, 43.4];
    let tSim = 0;
    for (let i = 0; i < at.length; i++) {
      while (tSim < at[i]) {
        s.ui.update(0.1);
        tSim += 0.1;
        watch();
      }
      pass(i % 4);
    }
    for (let i = 0; i < 300; i++) {
      s.ui.update(0.1);
      watch();
    }
    expect(shown.length).toBeLessThanOrEqual(3);
    expect(shown[0]).toContain('Mole Patrol');
    // All six bonuses are announced: 6 x 5 coins across the toasts.
    const coins = shown.map((t) => Number(/\+(\d+)/.exec(t)?.[1] ?? 0)).reduce((a, b) => a + b, 0);
    expect(coins).toBe(30);

    // With the hub open, overtakes wait until it closes.
    const h = setup();
    h.ctx.rivals.nameOf = () => 'Mole Patrol';
    h.ctx.bus.emit('surface:ready', {});
    h.frames(0.2);
    h.ctx.bus.emit('rival:overtake', { crewId: 0, byPlayer: false, bonus: 0 });
    h.frames(30);
    expect(isShown(h.tid('toast'))).toBe(false);
    h.tid('hub-close')!.click();
    h.frames(0.2);
    expect(isShown(h.tid('toast'))).toBe(true);
    expect(h.tid('toast')!.textContent).toContain('Mole Patrol');
  });

  it('a find card waits while the hub is open and plays in full afterwards', () => {
    const s = setup();
    s.ctx.bus.emit('find:found', { id: 0, duplicate: false, coins: 0, x: 25, y: 6 });
    s.frames(0.5);
    const card = [...s.root.walk()].find((e) => e.classList.contains('dh-card'))!;
    expect(isShown(card)).toBe(true);
    s.ctx.bus.emit('surface:ready', {}); // hub opens over it
    s.frames(10);
    expect(isShown(card)).toBe(false);
    s.tid('hub-close')!.click();
    s.frames(1);
    expect(isShown(card)).toBe(true);
    expect(card.textContent).toContain('Rubber Duck');
    s.frames(5);
    expect(isShown(card)).toBe(false);
    expect(card.classList.contains('dh-park')).toBe(true); // out of the cards column's layout
  });

  it('a mechanic hint steps back while a surface Inspector line covers its slot, then plays', () => {
    const s = setup();
    const mech = [...s.root.walk()].find((e) => e.classList.contains('dh-mechhint'))!;
    s.ctx.bus.emit('mechanic:first', { mechanic: 'worm' });
    s.frames(0.2);
    expect(isShown(mech)).toBe(true);
    s.ctx.bus.emit('inspector:say', { key: 'insp.firstDig.0', trigger: 'firstDig', priority: true }); // at the surface
    s.frames(0.2);
    expect(isShown(mech)).toBe(false);
    s.frames(3.2);
    expect(isShown(mech)).toBe(true);
  });
});

describe('Lane D: the hidden-ads notice says why (QA R1-19, CrazyGames adblock rule)', () => {
  const cases: [AdsHiddenReason, string][] = [
    ['adblock', en['ads.adblockNotice']],
    ['disabled', en['ads.unavailableNotice']],
    ['error', en['ads.hiddenNotice']],
  ];
  for (const [reason, text] of cases) {
    it(`reason '${reason}': return card, 2x Ore offer and cave-in all show the ${reason} line`, () => {
      const s = setup({ adsVisible: false, adsHidden: true, hiddenReason: reason });
      s.ctx.bus.emit('offline:earnings', { coins: 300, awayS: 600, cappedS: 600, passedBy: [] });
      s.frames(0.2);
      expect(isShown(s.tid('return-notice'))).toBe(true);
      expect(s.tid('return-notice')!.textContent).toBe(text);
      s.ctx.bus.emit('surface:ready', {});
      s.frames(0.2);
      expect(isShown(s.tid('offer-notice'))).toBe(true);
      expect(s.tid('offer-notice')!.textContent).toBe(text);
      s.tid('hub-close')!.click();
      s.ctx.bus.emit('cavein', { backpackValue: 500, guard: false });
      s.frames(0.2);
      expect(isShown(s.tid('cavein-notice'))).toBe(true);
      expect(s.tid('cavein-notice')!.textContent).toBe(text);
    });
  }

  it('the adblock line names the ad blocker; no notice while ads are not hidden', () => {
    expect(en['ads.adblockNotice']).toMatch(/ad blocker/i);
    const s = setup({ adsVisible: true });
    s.ctx.bus.emit('surface:ready', {});
    s.frames(0.2);
    expect(isShown(s.tid('offer-notice'))).toBe(false);
  });
});

describe('Lane D: return card crew list (QA R1-29)', () => {
  const passedLine = (passedBy: string[]): string => {
    const s = setup();
    s.ctx.bus.emit('offline:earnings', { coins: 50, awayS: 600, cappedS: 600, passedBy });
    s.frames(0.2);
    const el = [...s.root.walk()].find((e) => e.classList.contains('dh-return__passed'))!;
    return isShown(el) ? el.textContent : '';
  };
  it('one name alone, two with "and", three with commas and "and"; past three, two names and a count', () => {
    expect(passedLine([])).toBe('');
    expect(passedLine(['Mole Patrol'])).toBe('Mole Patrol passed you while you were away.');
    expect(passedLine(['Mole Patrol', 'Rock Bottom'])).toBe('Mole Patrol and Rock Bottom passed you while you were away.');
    expect(passedLine(['Mole Patrol', 'Rock Bottom', 'Gem Grubbers'])).toBe('Mole Patrol, Rock Bottom and Gem Grubbers passed you while you were away.');
    expect(passedLine(['Mole Patrol', 'Rock Bottom', 'Gem Grubbers', 'Deep Divers'])).toBe(
      'Mole Patrol, Rock Bottom and 2 more crews passed you while you were away.',
    );
    expect(passedLine(['Mole Patrol', 'Rock Bottom', 'Gem Grubbers', 'Deep Divers', 'Pebble Pals', 'Dirt Devils'])).toBe(
      'Mole Patrol, Rock Bottom and 4 more crews passed you while you were away.',
    );
  });
});

describe('Lane D: Void hint names the real control (QA R1-22)', () => {
  const mechText = (touch: boolean): string => {
    const s = setup({ touch });
    s.ctx.bus.emit('mechanic:first', { mechanic: 'void' });
    s.frames(0.2);
    const mech = [...s.root.walk()].find((e) => e.classList.contains('dh-mechhint'))!;
    expect(isShown(mech)).toBe(true);
    return mech.textContent;
  };
  it('desktop: arrow or W; touch: the on-screen button', () => {
    expect(mechText(false)).toBe(en['hint.mech.void.desktop']);
    expect(mechText(true)).toBe(en['hint.mech.void.touch']);
  });
});

describe('Lane D: cave-in value shows the coin icon (QA R1-40)', () => {
  it('the coin icon sits beside the number inside the en.ts sentence', () => {
    const s = setup({ adsVisible: false });
    s.ctx.bus.emit('cavein', { backpackValue: 500, guard: false });
    s.frames(0.2);
    const val = s.tid('cavein-value')!;
    expect(val.textContent).toBe(en['cavein.value'].replace('{value}', '500'));
    const amt = [...val.walk()].find((e) => e.classList.contains('dh-cavein__amt'))!;
    expect(amt.children[0].innerHTML).toBe(ICON_COIN);
    expect(amt.textContent).toBe('500');
  });
});

describe('Lane D: frame cost at discovery moments and at the HUD rate (QA R1-11)', () => {
  it('a find card starts in the next frame, and after idle warm-up showing one builds no DOM', () => {
    const s = setup();
    s.frames(2); // idle frames pre-parse every card icon
    const card = [...s.root.walk()].find((e) => e.classList.contains('dh-card'))!;
    let built = 0;
    const create = s.doc.createElement.bind(s.doc);
    s.doc.createElement = (tag: string) => {
      built++;
      return create(tag);
    };
    s.ctx.bus.emit('find:found', { id: 0, duplicate: false, coins: 0, x: 25, y: 6 });
    expect(isShown(card)).toBe(false); // not inside the event (that runs in the simulation step)
    s.ui.update(1 / 60);
    expect(isShown(card)).toBe(true);
    expect(card.textContent).toContain('Rubber Duck');
    const iconBox = [...card.walk()].find((e) => e.classList.contains('dh-card__icon'))!;
    expect(iconBox.children.length).toBe(1);
    const duckIcon = iconBox.children[0];
    // Another find swaps the icon node; showing the duck again reuses the very same node.
    s.frames(6);
    s.ctx.bus.emit('find:found', { id: 1, duplicate: false, coins: 0, x: 25, y: 6 });
    s.frames(0.1);
    expect(iconBox.children.length).toBe(1);
    expect(iconBox.children[0]).not.toBe(duckIcon);
    s.frames(6);
    s.ctx.bus.emit('find:found', { id: 0, duplicate: true, coins: 5, x: 25, y: 6 });
    s.frames(0.1);
    expect(iconBox.children[0]).toBe(duckIcon);
    expect(built).toBe(0);
  });

  it('asks the platform for the device class once, and still flips to touch on the first touch', () => {
    let asked = 0;
    const s = setup({
      configure: (ctx) => {
        ctx.platform.deviceType = () => {
          asked++;
          return 'desktop';
        };
      },
    });
    s.frames(3);
    expect(asked).toBeLessThanOrEqual(1);
    expect(s.root.classList.contains('is-touch')).toBe(false);
    (s.ctx.input as { isTouch: boolean }).isTouch = true; // input flips on the first real touch
    s.frames(0.2);
    expect(s.root.classList.contains('is-touch')).toBe(true);
    expect(asked).toBeLessThanOrEqual(1);
  });

  it('a dialog takes focus in the frame after it opens, and not at all if it closed first', () => {
    const s = setup();
    const sheet = s.tid('hub')!;
    let focused = 0;
    sheet.focus = () => void focused++;
    s.ctx.bus.emit('surface:ready', {});
    expect(isShown(sheet)).toBe(true);
    expect(focused).toBe(0);
    s.ui.update(1 / 60);
    expect(focused).toBe(1);
    s.frames(0.5);
    expect(focused).toBe(1);
    s.tid('hub-close')!.click();
    s.ui.openPanel('hub');
    s.tid('hub-close')!.click();
    s.frames(0.2);
    expect(focused).toBe(1);
  });

  it('the Depth Board writes row visibility only when it changes', () => {
    const s = setup();
    const rows = [...s.root.walk()].filter((e) => e.classList.contains('dh-brow'));
    expect(rows.length).toBe(8);
    let toggles = 0;
    for (const r of rows) {
      const cl = r.classList as unknown as { toggle: (n: string, f?: boolean) => boolean };
      const orig = cl.toggle.bind(cl);
      cl.toggle = (n: string, f?: boolean) => {
        if (n === 'dh-off') toggles++;
        return orig(n, f);
      };
    }
    s.frames(2);
    expect(toggles).toBe(0);
  });
});

describe('Lane D: toasts never cover a big banner (Phase 4 browser check at 800x450)', () => {
  it('only the newest toast shows while a banner is up; older live toasts come back after it', async () => {
    const { Toasts, Banners } = await import('../src/ui/toasts');
    const { doc, root } = fakeRoot(800, 450);
    const d = doc as unknown as Document;
    const parent = root as unknown as HTMLElement;
    const toasts = new Toasts(d, parent);
    const banners = new Banners(d, parent);
    const step = (dt: number) => {
      banners.update(dt);
      toasts.setMaxVisible(banners.showing ? 1 : 3);
      toasts.update(dt);
    };
    const shownToasts = () => [...root.walk()].filter((e) => e.classList.contains('dh-toast') && isShown(e)).map((e) => e.textContent);
    toasts.show('first', 'good');
    toasts.show('second', 'epic');
    step(0.1);
    expect(shownToasts()).toEqual(expect.arrayContaining(['first', 'second']));
    banners.show('THE VOID · 1000m', 'sub');
    step(0.1);
    expect(shownToasts()).toEqual(['second']);
    step(2.4); // banner gone; 'first' (2.6 s) has expired by now, 'second' (3 s) is still up
    expect(banners.showing).toBe(false);
    expect(shownToasts()).toEqual(['second']);
  });
});
