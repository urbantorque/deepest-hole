/**
 * Roadmap Phase 4, lane S: the docked hub sheet (stall counter), its sections, the lawn's
 * signposts, the Best buy on open, and the stylesheet / string rules for the new UI.
 */
import { describe, expect, it } from 'vitest';
import type { ShopItemView } from '../src/core/contracts';
import { SURFACE_LAYOUT } from '../src/core/field';
import { byClass, harness, type Harness } from '../src/ui/dev/harness';
import { FakeEvent, isShown, type FakeElement } from '../src/ui/dev/fakeDom';
import { HUB_SHEET, hubSheetSize, sectionOf, uiFontPx } from '../src/ui/hub';
import { PLACE_ANCHORS, PLACE_IDS, placeSign, projectPlace, type SignSpot } from '../src/ui/hubSigns';
import { en } from '../src/ui/i18n/en';
import { p4sUi } from '../src/ui/i18n/en.p4s';
import { P4S_CSS } from '../src/ui/styles.p4s';
import { CSS } from '../src/ui/styles';

function view(kind: ShopItemView['kind'], cost: number, current: number, next: number, affordable = true): ShopItemView {
  return { kind, nameKey: kind === 'tool' ? 'tool.pickaxe' : 'upgrade.' + kind, level: 0, maxed: false, locked: false, cost, affordable, current, next };
}

/** A lawn projection like the real one: world x/y around the tower -> px, the camera 20 units out. */
function lawnHarness(opts: { items?: ShopItemView[]; touch?: boolean; size?: [number, number] } = {}): Harness & { insets: number[] } {
  const insets: number[] = [];
  const h = harness({
    touch: opts.touch,
    configure: (ctx, calls) => {
      ctx.state.hints.pickaxe = true; // past the first visit: the advice runs
      ctx.state.tool.tier = 1;
      ctx.state.coins = 200;
      ctx.state.backpack.count = 6;
      ctx.state.backpack.value = 42;
      if (opts.items) {
        const items = opts.items;
        ctx.economy.shopItems = () => items;
      }
      ctx.economy.digPower = () => 3;
      ctx.economy.sellAll = () => {
        calls.push('sellAll');
        ctx.state.backpack.count = 0;
        ctx.state.backpack.value = 0;
        return 42;
      };
      ctx.player.rideDown = () => {
        calls.push('rideDown');
        return true;
      };
      ctx.render.camera.position.set(25.5, 3, 20);
      // 40 px per world unit at the cut plane, the tower at the open lawn's centre (inset / 2 left).
      let inset = 0;
      ctx.render.setViewInset = (px: number) => {
        insets.push(px);
        inset = px;
      };
      ctx.render.worldToScreen = (wx, wy, out) => {
        out.x = 640 - inset / 2 + (wx - 25.5) * 40;
        out.y = 500 - wy * 40;
        return true;
      };
    },
  });
  return Object.assign(h, { insets });
}

const open = (h: Harness) => {
  h.ctx.bus.emit('surface:ready', {});
  h.frames(0.25);
};
const sign = (h: Harness, id: string) => h.tid('hub-place-' + id)!;

describe('Lane S: the docked sheet size', () => {
  it('is 42-48% of the width at 1280x720 and 1920x1080, at most 60% at 800x450, never under 32em', () => {
    for (const [w, hgt] of [[1280, 720], [1920, 1080], [1216, 684]] as const) {
      const s = hubSheetSize(w, hgt);
      expect(s.width / w, `${w}x${hgt}`).toBeGreaterThanOrEqual(0.42);
      expect(s.width / w, `${w}x${hgt}`).toBeLessThanOrEqual(0.48);
      expect(s.covered).toBeGreaterThan(s.width);
    }
    const small = hubSheetSize(800, 450);
    expect(small.width).toBeGreaterThanOrEqual(Math.round(HUB_SHEET.minEm * uiFontPx(800, 450)));
    expect(small.width / 800).toBeLessThanOrEqual(0.6);
    expect(800 - small.covered).toBeGreaterThan(330); // the lawn keeps ~45% at the smallest size
    // Portrait (unsupported): the whole width, no lawn shift.
    const tall = hubSheetSize(450, 800);
    expect(tall.covered).toBe(0);
    expect(tall.width).toBeGreaterThan(400);
  });

  it('uiFontPx matches the stylesheet root size', () => {
    expect(CSS).toMatch(/--fs:clamp\(13px,calc\(min\(1\.6vh,0\.9vw\) \+ 6px\),18px\)/);
    expect(uiFontPx(800, 450)).toBeCloseTo(13.2, 5);
    expect(uiFontPx(1920, 1080)).toBe(18);
  });

  it('opening sets is-hub and --dh-sheet-w on the UI root and shifts the view; closing resets both', () => {
    const h = lawnHarness();
    open(h);
    const s = hubSheetSize(1280, 720);
    expect(h.root.classList.contains('is-hub')).toBe(true);
    expect(h.root.style.getPropertyValue('--dh-sheet-w')).toBe(s.covered + 'px');
    expect(h.insets[h.insets.length - 1]).toBe(s.covered);
    const layer = h.tid('hub')!.parentElement!;
    expect(layer.style.getPropertyValue('--dh-hub-w')).toBe(s.width + 'px');
    h.tid('hub-close')!.click();
    expect(h.root.classList.contains('is-hub')).toBe(false);
    expect(h.root.style.getPropertyValue('--dh-sheet-w')).toBe('0px');
    expect(h.insets[h.insets.length - 1]).toBe(0);
    // The sheet keeps its own width while it slides out.
    expect(layer.style.getPropertyValue('--dh-hub-w')).toBe(s.width + 'px');
  });

  it('capture mode (UI hidden) gives the camera the whole lawn back while the hub stays open', () => {
    const h = lawnHarness();
    open(h);
    const covered = hubSheetSize(1280, 720).covered;
    expect(h.insets[h.insets.length - 1]).toBe(covered);
    h.ui.setCaptureMode(true);
    h.frames(0.2);
    expect(h.insets[h.insets.length - 1]).toBe(0);
    for (const id of PLACE_IDS) expect(isShown(sign(h, id)), id).toBe(false);
    h.ui.setCaptureMode(false);
    h.frames(0.2);
    expect(h.insets[h.insets.length - 1]).toBe(covered);
  });

  it('the egg hint bubble is decorative; the Pets rail tab names it while it shows', () => {
    const h = lawnHarness();
    open(h);
    const pets = h.tid('hub-section-pets')!;
    const tip = byClass(pets, 'dh-tabhint')!;
    expect(tip.getAttribute('aria-hidden')).toBe('true');
    if (pets.classList.contains('is-hint')) expect(pets.getAttribute('aria-label')).toBe(p4sUi['hub.section.pets'] + ': ' + en['hint.egg']);
    else expect(pets.getAttribute('aria-label')).toBe(p4sUi['hub.section.pets']);
  });

  it('the hub layer is the dialog (sheet and signposts), labelled, and a press on the open lawn closes it', () => {
    const h = lawnHarness();
    open(h);
    const layer = h.tid('hub')!.parentElement!;
    expect(layer.getAttribute('role')).toBe('dialog');
    expect(layer.getAttribute('aria-modal')).toBe('true');
    expect(layer.getAttribute('aria-label')).toBe(en['hub.title']);
    const signs = byClass(layer, 'dh-signs')!;
    expect(signs.parentElement).toBe(layer);
    // Tab order: the sheet first, then the signposts (between two focus guards).
    expect(layer.children.indexOf(h.tid('hub')!)).toBeLessThan(layer.children.indexOf(signs));
    expect(layer.children[0].getAttribute('tabindex')).toBe('0');
    expect(layer.children[layer.children.length - 1].getAttribute('tabindex')).toBe('0');
    layer.dispatchEvent(new FakeEvent('click', { detail: 1 }));
    expect(isShown(h.tid('hub'))).toBe(false);
    expect(h.ctx.ui.isFullPanelOpen()).toBe(false);
  });

  it('focus guards wrap Tab: past the end lands on the first header control, before the start on the last control', () => {
    const h = lawnHarness();
    open(h);
    const layer = h.tid('hub')!.parentElement!;
    let closeFocused = 0;
    let lastFocused = '';
    h.tid('hub-close')!.focus = () => void closeFocused++;
    for (const id of PLACE_IDS) sign(h, id).focus = () => void (lastFocused = id);
    h.tid('ride-down')!.focus = () => void (lastFocused = 'ride-down');
    layer.children[layer.children.length - 1].dispatchEvent(new FakeEvent('focus'));
    expect(closeFocused).toBe(1); // the Orders button is hidden until the orders unlock
    layer.children[0].dispatchEvent(new FakeEvent('focus'));
    expect(lastFocused).toBe('shop'); // the right-most signpost on screen
  });
});

describe('Lane S: sections and views', () => {
  it('four rail sections; Shop and Pets keep the old shop-tab-* controls as a two-view switch', () => {
    const h = lawnHarness();
    open(h);
    expect(sectionOf('tools')).toBe('shop');
    expect(sectionOf('pets')).toBe('pets');
    expect(sectionOf('orders')).toBeNull();
    const rail = byClass(h.tid('hub')!, 'dh-hub__rail')!;
    expect(rail.getAttribute('role')).toBe('tablist');
    expect(rail.getAttribute('aria-orientation')).toBe('vertical');
    const railTabs = rail.children.filter((c) => c.getAttribute('role') === 'tab');
    expect(railTabs.map((b) => b.getAttribute('data-testid'))).toEqual(['hub-section-shop', 'hub-section-pets', 'shop-tab-museum', 'shop-tab-rebirth']);
    for (const id of ['tools', 'upgrades', 'eggs', 'pets']) expect(h.tid('shop-tab-' + id)!.getAttribute('role')).toBe('tab');
    // Opened on the Shop: its switch shows, the Pets switch is gone.
    const shopSeg = h.tid('shop-tab-tools')!.parentElement!;
    const petSeg = h.tid('shop-tab-eggs')!.parentElement!;
    expect(isShown(shopSeg)).toBe(true);
    expect(isShown(petSeg)).toBe(false);
    expect(h.tid('hub-section-shop')!.getAttribute('aria-selected')).toBe('true');
    // Pets opens on Eggs the first time, then on the view used last.
    h.tid('hub-section-pets')!.click();
    expect(h.tid('shop-tab-eggs')!.getAttribute('aria-selected')).toBe('true');
    expect(isShown(petSeg)).toBe(true);
    expect(isShown(shopSeg)).toBe(false);
    h.tid('shop-tab-pets')!.click();
    h.tid('shop-tab-museum')!.click();
    expect(h.tid('shop-tab-museum')!.getAttribute('aria-selected')).toBe('true');
    expect(isShown(petSeg)).toBe(false);
    h.tid('hub-section-pets')!.click();
    expect(h.tid('shop-tab-pets')!.getAttribute('aria-selected')).toBe('true');
    expect(h.tid('hub-section-pets')!.getAttribute('aria-selected')).toBe('true');
  });

  it('Rebirth is a locked teaser until Gerald has been seen', () => {
    const h = lawnHarness();
    open(h);
    const rb = h.tid('shop-tab-rebirth')!;
    expect(rb.classList.contains('is-locked')).toBe(true);
    expect(rb.getAttribute('aria-label')).toBe(p4sUi['hub.section.locked'].replace('{tab}', p4sUi['hub.section.rebirth']));
    rb.click();
    expect(isShown(rb)).toBe(true);
    h.ctx.state.geraldSeen = true;
    h.frames(0.2);
    expect(rb.classList.contains('is-locked')).toBe(false);
    expect(rb.getAttribute('aria-label')).toBe(p4sUi['hub.section.rebirth']);
  });

  it('every visit opens on the Shop view holding the Best buy, listed first; the order holds while the view shows', () => {
    // Only the Lamp is affordable at first; a sale later makes the tool's big power step win.
    const items = [view('tool', 30, 3, 6, false), view('backpack', 150, 10, 15, false), view('lamp', 40, 3, 4)];
    const h = lawnHarness({ items });
    open(h);
    const hub = h.ui.internals.hub()!;
    const best = hub.bestBuy;
    expect(best).not.toBeNull();
    expect(best).not.toBe('tool');
    expect(hub.currentTab).toBe('upgrades');
    const tileOf = (k: string) => {
      let el: FakeElement | null = h.tid('shop-buy-' + k);
      while (el && !el.classList.contains('dh-tile')) el = el.parentElement;
      return el!;
    };
    expect(tileOf(best as string).style.getPropertyValue('order')).toBe('-1');
    // The advice moves (a sale makes the tool affordable): ribbon and glow move, the order does not.
    items[0].affordable = true;
    h.ctx.bus.emit('coins:changed', { coins: 2000, delta: 1800, source: 'sell' });
    expect(hub.bestBuy).toBe('tool');
    expect(tileOf(best as string).style.getPropertyValue('order')).toBe('-1');
    expect(isShown(byClass(h.tid('shop-tab-tools')!, 'dh-tab__dot'))).toBe(true);
    // A visit to the Museum, then back: the Shop rail tab carried the dot meanwhile.
    h.tid('shop-tab-museum')!.click();
    expect(isShown(byClass(h.tid('hub-section-shop')!, 'dh-tab__dot'))).toBe(true);
    expect(h.tid('hub-section-shop')!.getAttribute('aria-label')).toBe(en['hub.tab.bestInside'].replace('{tab}', p4sUi['hub.section.shop']));
    // Next visit: straight to Tools, where the Best buy now is.
    h.tid('hub-close')!.click();
    open(h);
    expect(hub.currentTab).toBe('tools');
    expect(isShown(byClass(h.tid('shop-tab-tools')!, 'dh-tab__dot'))).toBe(false);
  });

  it('an explicit tab still wins (openPanel rebirth / museumCard)', () => {
    const h = lawnHarness();
    h.ctx.ui.openPanel('museumCard');
    h.frames(0.1);
    expect(h.ui.internals.hub()!.currentTab).toBe('museum');
    expect(h.tid('shop-tab-museum')!.getAttribute('aria-selected')).toBe('true');
  });

  it('SELL ALL carries the backpack count under its label, and nothing once empty', () => {
    const h = lawnHarness();
    open(h);
    const sell = h.tid('sell-all')!;
    const sub = byClass(sell, 'dh-sell__sub')!;
    expect(sell.textContent).toContain('SELL ALL +42');
    expect(isShown(sub)).toBe(true);
    expect(sub.textContent).toBe(p4sUi['hub.sellPack'].replace('{count}', '6').replace('{cap}', String(h.ctx.economy.backpackCapacity())));
    sell.click();
    h.frames(0.15);
    expect(sell.textContent).toBe(en['hub.sellEmpty']);
  });
});

describe('Lane S: the lawn signposts', () => {
  it('placeSign: inside the open lawn as is, slid inside near an edge, hidden under the sheet, off screen or without room above', () => {
    const out: SignSpot = { x: 0, y: 0, dx: 0, on: false };
    expect(placeSign(300, 400, 50, 80, 700, 720, 10, out).on).toBe(true);
    expect(out).toEqual({ x: 300, y: 400, dx: 0, on: true });
    // Near the sheet: the board slides left, its post still points at the prop.
    placeSign(680, 400, 50, 80, 700, 720, 10, out);
    expect(out.on).toBe(true);
    expect(out.x).toBe(680);
    expect(out.dx).toBe(-40);
    // Near the left edge.
    placeSign(-20, 400, 50, 80, 700, 720, 10, out);
    expect(out.on).toBe(true);
    expect(out.dx).toBe(80);
    expect(placeSign(760, 400, 50, 80, 700, 720, 10, out).on).toBe(false); // under the sheet
    expect(placeSign(-60, 400, 50, 80, 700, 720, 10, out).on).toBe(false); // off screen
    expect(placeSign(300, 60, 50, 80, 700, 720, 10, out).on).toBe(false); // no room above
    expect(placeSign(Number.NaN, 400, 50, 80, 700, 720, 10, out).on).toBe(false);
  });

  it('projectPlace carries a prop behind the cut plane along the camera ray to it (exact for a pinhole camera)', () => {
    const calls: [number, number][] = [];
    const render = {
      camera: { position: { x: 25, y: 3, z: 20.5 } },
      worldToScreen: (wx: number, wy: number, out: { x: number; y: number }) => {
        calls.push([wx, wy]);
        out.x = wx;
        out.y = wy;
        return true;
      },
    } as unknown as Parameters<typeof projectPlace>[0];
    const out = { x: 0, y: 0 };
    // A point at z = -19.5 (40 units from the camera) lands halfway to the camera's axis on z = 0.5.
    expect(projectPlace(render, 35, 7, -19.5, out)).toBe(true);
    expect(out.x).toBeCloseTo(30, 6);
    expect(out.y).toBeCloseTo(5, 6);
    // On the plane itself: unchanged.
    projectPlace(render, 31, 2, 0.5, out);
    expect(out.x).toBeCloseTo(31, 6);
    // Behind the camera: no sign.
    expect(projectPlace(render, 31, 2, 25, out)).toBe(false);
    // A stub that writes nothing: no sign.
    const silent = { camera: undefined, worldToScreen: () => false } as unknown as Parameters<typeof projectPlace>[0];
    expect(projectPlace(silent, 1, 1, 0, out)).toBe(false);
  });

  it('anchors stand over their props (SURFACE_LAYOUT), left to right', () => {
    expect(Math.abs(PLACE_ANCHORS.museum.x - SURFACE_LAYOUT.museum.x)).toBeLessThan(2.5); // over its right half
    expect(PLACE_ANCHORS.eggs.x).toBe(SURFACE_LAYOUT.eggPedestal.x);
    expect(PLACE_ANCHORS.ride.x).toBe(SURFACE_LAYOUT.liftTowerX);
    expect(PLACE_ANCHORS.sell.x).toBe(SURFACE_LAYOUT.sellStand.x);
    expect(PLACE_ANCHORS.shop.x).toBe(SURFACE_LAYOUT.shopHut.x);
    const xs = PLACE_IDS.map((id) => PLACE_ANCHORS[id].x);
    expect([...xs].sort((a, b) => a - b)).toEqual(xs);
  });

  it('labelled buttons that show on the open lawn, hide under the sheet, and act: shop, eggs, museum open their section, sell sells, the lift rides down', () => {
    const h = lawnHarness();
    open(h);
    for (const id of PLACE_IDS) {
      const b = sign(h, id);
      expect(b.tagName).toBe('BUTTON');
      expect(b.getAttribute('aria-label'), id).toBeTruthy();
    }
    // 1280x720: the sheet covers 576 px; the shop hut (x 31.6) lands at 640 - 288 + 244 = 596, on the open lawn.
    for (const id of ['eggs', 'ride', 'sell', 'shop'] as const) expect(isShown(sign(h, id)), id).toBe(true);
    expect(sign(h, 'shop').classList.contains('is-active')).toBe(true);
    expect(sign(h, 'shop').getAttribute('aria-current')).toBe('true');
    sign(h, 'eggs').click();
    expect(h.ui.internals.hub()!.currentTab).toBe('eggs');
    expect(sign(h, 'eggs').classList.contains('is-active')).toBe(true);
    expect(sign(h, 'shop').classList.contains('is-active')).toBe(false);
    sign(h, 'museum').click();
    expect(h.ui.internals.hub()!.currentTab).toBe('museum');
    sign(h, 'shop').click();
    expect(h.ui.internals.hub()!.currentTab).toBe('tools');
    // Sell: sells, and the sign leaves with the ore.
    expect(sign(h, 'sell').textContent).toContain('Sell +42');
    sign(h, 'sell').click();
    expect(h.calls).toContain('sellAll');
    h.frames(0.15);
    expect(isShown(sign(h, 'sell'))).toBe(false);
    sign(h, 'ride').click();
    expect(h.calls).toContain('rideDown');
    expect(isShown(h.tid('hub'))).toBe(false);
    for (const id of PLACE_IDS) expect(isShown(sign(h, id)), id).toBe(false);
  });

  it('a sign under the sheet hides; positions are written only when they change', () => {
    const h = lawnHarness();
    // Count position writes on the ride sign.
    let writes = 0;
    open(h);
    const ride = sign(h, 'ride');
    const orig = ride.style.setProperty.bind(ride.style);
    ride.style.setProperty = (n: string, v: string) => {
      if (n === '--sx' || n === '--sy') writes++;
      orig(n, v);
    };
    h.frames(2);
    expect(writes).toBe(0); // a still camera: nothing written
    expect(ride.style.getPropertyValue('--sx')).toMatch(/^\d+px$/);
    // The camera moves the lawn under the sheet: the sign hides.
    h.ctx.render.worldToScreen = (wx, wy, out) => {
      out.x = 1100 + wx;
      out.y = 500 - wy * 40;
      return true;
    };
    h.frames(0.2);
    expect(isShown(ride)).toBe(false);
  });

  it('the shop sign carries the Best buy dot while another section shows; the egg sign glows with the egg hint', () => {
    const items = [view('tool', 30, 3, 6), view('lamp', 40, 3, 4)];
    const h = lawnHarness({ items });
    open(h);
    const dot = byClass(sign(h, 'shop'), 'dh-tab__dot')!;
    expect(isShown(dot)).toBe(false);
    h.tid('shop-tab-museum')!.click();
    expect(isShown(dot)).toBe(true);
    // The egg hint (200 coins buy a Dirt Egg here) glows on the pedestal's sign and the Pets rail tab alike.
    expect(sign(h, 'eggs').classList.contains('is-hint')).toBe(h.tid('hub-section-pets')!.classList.contains('is-hint'));
  });

  it('touch: signs and switches use the touch tap size (52 px; 46 px on short screens, over 44)', () => {
    expect(P4S_CSS).toMatch(/\.dh-ui\.is-touch\.is-short \.dh-hub\{--tap:46px\}/);
    expect(P4S_CSS).toMatch(/\.dh-sign\{[^}]*min-height:max\(var\(--tap\),2\.6em\)/);
    expect(CSS).toMatch(/\.dh-segtab\{[^}]*min-height:var\(--tap\)/);
    expect(CSS).toMatch(/\.dh-rtab\{[^}]*min-height:max\(var\(--tap\),3\.4em\)/);
  });
});

describe('Lane S: stylesheet and strings', () => {
  it('every P4S rule is scoped under .dh-ui, no text under .92em, and reduced motion drops the slide and the pops', () => {
    const re = /([^{}]+)\{([^{}]*)\}/g;
    const bad: string[] = [];
    const body = P4S_CSS.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@media[^{]*\{/g, '').replace(/@keyframes[^{]*\{[^}]*\}[^}]*\}/g, '');
    let m: RegExpExecArray | null;
    while ((m = re.exec(body))) {
      for (const raw of m[1].split(',')) {
        const sel = raw.trim();
        if (sel && !sel.startsWith('.dh-ui')) bad.push('unscoped: ' + sel);
      }
      const fs = /font-size:([\d.]+)em/.exec(m[2]);
      if (fs && Number(fs[1]) < 0.92) bad.push('small text: ' + m[1].trim());
    }
    expect(bad).toEqual([]);
    const rm = P4S_CSS.slice(P4S_CSS.indexOf('@media (prefers-reduced-motion:reduce)'));
    expect(rm).toMatch(/dh-hubwrap\.dh-off>\.dh-hub\{transform:none\}/);
    expect(rm).toMatch(/\.dh-sign\.dh-off\{translate:none\}/);
  });

  it('the main sheet keeps the hub tokens: 14 px sheet, 10 px rail tabs, pill switch, the old pane and strip rules', () => {
    expect(CSS).toMatch(/\.dh-rtab\{[^}]*border-radius:10px 0 0 10px/);
    expect(CSS).toMatch(/\.dh-segtab\{[^}]*border-radius:999px/);
    expect(CSS).toMatch(/\.dh-hub\{position:absolute;[^}]*width:var\(--dh-hub-w,32em\)/);
    expect(CSS).not.toMatch(/dh-hub__side/);
  });

  it('lane S strings: sentence case, no em or en dashes, curly apostrophes, no collisions', () => {
    for (const [k, v] of Object.entries(p4sUi)) {
      expect(v, k).not.toMatch(/[–—]/);
      expect(v, k).not.toMatch(/'/);
      expect(en[k], k).toBe(v);
      const first = v.replace(/^\{\w+\}/, '').trim()[0];
      if (first) expect(first, k).toBe(first.toUpperCase());
    }
  });
});
