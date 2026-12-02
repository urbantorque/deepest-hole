/**
 * Roadmap Phase 3, lane O: the Work Orders UI on the fake DOM (src/ui/dev/harness.ts): the hub's
 * Orders button and the Inspector's clipboard in the pane, claiming, the Inspector's strip lines,
 * the toast underground, the Museum's stamp book and keepsake shelf; plus the lane's strings and
 * stylesheet rules.
 */
import { describe, expect, it } from 'vitest';
import { BALANCE } from '../src/config/balance';
import { INSPECTOR_TRIGGERS } from '../src/content/inspector';
import { KEEPSAKE_COUNT, ORDER_DAILY, ORDER_SLOTS } from '../src/core/state';
import { ORDER_DEFS, ORDER_STAMP, ORDER_TEXT, ORDER_TEXT_ONE, orderIndex } from '../src/orders/defs';
import { createOrders, type OrdersImpl } from '../src/orders/orders';
import { isShown, type FakeElement } from '../src/ui/dev/fakeDom';
import { allByClass, harness, type Harness } from '../src/ui/dev/harness';
import { ORDERS_INTRO_FLAG, ORDERS_SEEN_FLAG } from '../src/ui/hub';
import { en } from '../src/ui/i18n/en';
import { p3oContent, p3oUi } from '../src/ui/i18n/en.p3o';
import { P3O_CSS } from '../src/ui/styles.p3o';

const MONDAY = new Date(2026, 10, 30, 12, 0).getTime();

interface OrdersHarness extends Harness {
  orders: OrdersImpl;
  coins: number[];
}

function setup(opts: { unlock?: boolean; size?: [number, number]; introDone?: boolean } = {}): OrdersHarness {
  let orders: OrdersImpl | null = null;
  const coins: number[] = [];
  const h = harness({
    configure: (ctx) => {
      (ctx.clock as unknown as { wallMs: number }).wallMs = MONDAY;
      ctx.state.totalEarned = 1_000_000;
      ctx.economy.addCoins = (n) => {
        coins.push(n);
        ctx.state.coins += n;
      };
      orders = createOrders(ctx);
      ctx.orders = orders;
      if (opts.introDone) ctx.state.hints[ORDERS_INTRO_FLAG] = true;
      if (opts.unlock !== false) {
        ctx.state.stats.trips = BALANCE.orders.unlock.afterTrips;
        orders.init();
      }
    },
  });
  return Object.assign(h, { orders: orders!, coins });
}

function openHub(s: Harness): void {
  s.ctx.bus.emit('surface:ready', {});
  s.frames(0.2);
}

const tab = (s: Harness, id: string): FakeElement => s.tid('shop-tab-' + id)!;

describe('lane O: the hub’s Orders button and clipboard', () => {
  it('hides the button until the orders unlock (the FTUE hub is unchanged)', () => {
    const s = setup({ unlock: false });
    openHub(s);
    expect(isShown(s.tid('hub'))).toBe(true);
    expect(isShown(s.tid('hub-orders'))).toBe(false);
    expect(isShown(s.tid('orders-panel'))).toBe(false);
    // Unlocked during play (the sim runs the check): the next pass shows it.
    s.ctx.state.stats.trips = BALANCE.orders.unlock.afterTrips;
    s.orders.init();
    s.frames(0.2);
    expect(isShown(s.tid('hub-orders'))).toBe(true);
  });

  it('opens the clipboard in the pane with no tab selected; a tab or the button again goes back', () => {
    const s = setup();
    openHub(s);
    const btn = s.tid('hub-orders')!;
    expect(isShown(btn)).toBe(true);
    // Before the first look: a "New" tag.
    expect(isShown(allByClass(btn, 'dh-ordbtn__new')[0])).toBe(true);
    btn.click();
    s.frames(0.15);
    expect(isShown(s.tid('orders-panel'))).toBe(true);
    expect(btn.getAttribute('aria-pressed')).toBe('true');
    for (const id of ['tools', 'upgrades', 'eggs', 'pets', 'museum', 'rebirth']) expect(tab(s, id).getAttribute('aria-selected'), id).toBe('false');
    expect(s.ctx.state.hints[ORDERS_SEEN_FLAG]).toBe(true);
    expect(isShown(allByClass(btn, 'dh-ordbtn__new')[0])).toBe(false);
    // Four rows with his text (never a raw key), the weekly under its own label.
    const views = s.orders.list();
    for (let i = 0; i < ORDER_SLOTS; i++) {
      const row = s.tid('order-' + i)!;
      expect(row.textContent).toContain(en[views[i].key].split('{')[0].trim().slice(0, 6));
      expect(row.textContent).not.toMatch(/orders\.text|\{n\}|\{v\}/);
      expect(isShown(s.tid('order-claim-' + i))).toBe(false);
    }
    expect(s.tid('orders-panel')!.textContent).toContain(en['orders.week']);
    expect(s.tid('orders-panel')!.textContent).toContain('New orders in');
    // A tab goes back to the shop; the button toggles.
    tab(s, 'museum').click();
    expect(isShown(s.tid('orders-panel'))).toBe(false);
    expect(tab(s, 'museum').getAttribute('aria-selected')).toBe('true');
    expect(btn.getAttribute('aria-pressed')).toBe('false');
    btn.click();
    expect(isShown(s.tid('orders-panel'))).toBe(true);
    btn.click();
    expect(tab(s, 'museum').getAttribute('aria-selected')).toBe('true');
    expect(isShown(s.tid('orders-panel'))).toBe(false);
  });

  it('a finished order shows a badge and a Claim button; claiming pays, stamps and signs the row', () => {
    const s = setup();
    openHub(s);
    s.orders.debugComplete(0);
    s.frames(0.2);
    const btn = s.tid('hub-orders')!;
    expect(btn.classList.contains('is-ready')).toBe(true);
    expect(allByClass(btn, 'dh-ordbtn__badge')[0].textContent).toBe('1');
    expect(btn.getAttribute('aria-label')).toBe(en['orders.buttonAriaReady'].replace('{n}', '1'));
    btn.click();
    s.frames(0.15);
    const claim = s.tid('order-claim-0')!;
    expect(isShown(claim)).toBe(true);
    expect(claim.getAttribute('aria-label')).toMatch(/^Claim: /);
    const def = s.ctx.state.orders.slots[0].def;
    const reward = s.orders.list()[0].reward.coins;
    claim.click();
    s.frames(0.15);
    expect(s.coins).toEqual([reward]);
    expect(s.ctx.state.stamps[def]).toBe(true);
    expect(isShown(claim)).toBe(false);
    const row = s.tid('order-0')!;
    expect(row.classList.contains('is-claimed')).toBe(true);
    expect(isShown(allByClass(row, 'dh-order__signed')[0])).toBe(true);
    expect(btn.classList.contains('is-ready')).toBe(false);
    // A second press does nothing.
    claim.click();
    expect(s.coins).toHaveLength(1);
  });

  it('the Inspector introduces the orders once, in the strip, on the first visit after the unlock', () => {
    const s = setup();
    openHub(s);
    const strip = s.tid('hub-inspector')!;
    expect(isShown(strip)).toBe(true);
    expect(strip.textContent).toContain(en['insp.orders.intro.0']);
    expect(s.ctx.state.hints[ORDERS_INTRO_FLAG]).toBe(true);
    s.tid('hub-close')!.click();
    openHub(s);
    expect(isShown(strip)).toBe(false);
  });

  it('a later session greets untouched new orders; claiming the third daily gets a line too', () => {
    const s = setup({ introDone: true });
    openHub(s);
    const strip = s.tid('hub-inspector')!;
    expect(strip.textContent).toContain(en['insp.orders.new.0']);
    s.frames(7); // the line has gone
    for (let i = 0; i < ORDER_DAILY; i++) s.orders.debugComplete(i);
    s.tid('hub-orders')!.click();
    s.frames(0.15);
    for (let i = 0; i < ORDER_DAILY; i++) s.tid('order-claim-' + i)!.click();
    s.frames(0.15);
    expect(isShown(strip)).toBe(true);
    const all = [0, 1, 2, 3].map((n) => en['insp.orders.allDaily.' + n]);
    expect(all.some((line) => strip.textContent.includes(line))).toBe(true);
    expect(s.tid('orders-panel')!.textContent).toContain('All signed off.');
  });

  it('underground a finished order toasts; in the hub the button bumps instead', () => {
    const s = setup();
    s.orders.debugComplete(1);
    s.frames(0.3);
    expect(s.root.textContent).toContain(en['orders.toast.done']);
    openHub(s);
    const btn = s.tid('hub-orders')!;
    s.orders.debugComplete(2);
    s.frames(0.15);
    expect(btn.classList.contains('dh-bump-a') || btn.classList.contains('dh-bump-b')).toBe(true);
  });
});

describe('lane O: the Museum’s stamp book and keepsake shelf', () => {
  it('one stamp per design, inked once claimed; keepsakes show ??? until earned or named', () => {
    const s = setup();
    s.ctx.state.stamps[orderIndex('faults')] = true;
    openHub(s);
    tab(s, 'museum').click();
    s.frames(0.15);
    const stamps = allByClass(s.tid('hub')!, 'dh-mstamp');
    expect(stamps).toHaveLength(ORDER_DEFS.length);
    const inked = stamps.filter((e) => e.classList.contains('is-inked'));
    expect(inked).toHaveLength(1);
    expect(inked[0].textContent).toBe(en['orders.stamp.faults']);
    expect(stamps.find((e) => !e.classList.contains('is-inked'))!.getAttribute('aria-label')).toBe(en['orders.museum.stampBlank']);
    const pane = s.tid('hub')!.textContent;
    expect(pane).toContain(en['orders.museum.stamps']);
    expect(pane).toContain('1 of ' + ORDER_DEFS.length);
    const keeps = allByClass(s.tid('hub')!, 'dh-keep');
    expect(keeps).toHaveLength(KEEPSAKE_COUNT);
    expect(keeps[0].textContent).toContain('???');
    // Earned but not yet written (lane G's strings): still "???", never a raw key.
    s.ctx.state.keepsakes[0] = true;
    s.frames(0.15);
    expect(keeps[0].classList.contains('is-owned')).toBe(true);
    expect(keeps[0].textContent).not.toMatch(/keepsake\./);
  });
});

describe('lane O: strings', () => {
  it('every design has its text (and .one form), a stamp name, and only the {n} {v} {m} params', () => {
    for (let i = 0; i < ORDER_DEFS.length; i++) {
      const d = ORDER_DEFS[i];
      for (const k of [ORDER_TEXT[i], ORDER_TEXT_ONE[i], ORDER_STAMP[i]]) {
        expect(en[k], k).toBeTruthy();
        for (const m of en[k].match(/\{(\w+)\}/g) ?? []) expect(['{n}', '{v}', '{m}'], k).toContain(m);
      }
      if (d.one) expect(en[ORDER_TEXT_ONE[i]]).not.toContain('{n}');
    }
    const stampNames = ORDER_STAMP.map((k) => en[k]);
    expect(new Set(stampNames).size).toBe(stampNames.length);
  });

  it('house style: curly quotes, no dashes, short lines, no clash with other tables', () => {
    for (const [k, s] of [...Object.entries(p3oUi), ...Object.entries(p3oContent)]) {
      expect(s, k).not.toMatch(/['"]/);
      expect(s, k).not.toMatch(/[–—]/);
      expect(s, k).toBe(s.trim());
      expect(en[k], k + ' is merged into en').toBe(s);
    }
    for (const [k, s] of Object.entries(p3oContent)) {
      expect(k).toMatch(/^insp\.orders\.\w+\.\d+$/);
      expect(s.split(/\s+/).length, k).toBeLessThanOrEqual(14);
      expect(s, k).toMatch(/[.!?…]$/);
      expect(s, k).not.toMatch(/\bpets?\b/i);
    }
    // Each of the lane's triggers is registered with 3+ variants, all written.
    for (const id of ['orders.intro', 'orders.new', 'orders.allDaily', 'orders.done']) {
      const tr = INSPECTOR_TRIGGERS.find((x) => x.id === id)!;
      expect(tr, id).toBeTruthy();
      expect(tr.variants).toBeGreaterThanOrEqual(3);
      for (let n = 0; n < tr.variants; n++) expect(p3oContent[`insp.${id}.${n}`], `${id}.${n}`).toBeTruthy();
    }
  });
});

describe('lane O: stylesheet', () => {
  it('scoped under .dh-ui, nothing below .92em of the root, with reduced-motion overrides', () => {
    const re = /([^{}]+)\{([^{}]*)\}/g;
    let m: RegExpExecArray | null;
    const bad: string[] = [];
    // Containers with their own font-size (none of lane O's text sits inside a smaller parent).
    const css = P3O_CSS.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@keyframes[^{]+\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '').replace(/@media[^{]+\{/g, '');
    while ((m = re.exec(css))) {
      for (const raw of m[1].split(',')) {
        const sel = raw.trim();
        if (!sel || sel === '}') continue;
        if (!sel.startsWith('.dh-ui')) bad.push(sel + ' is not scoped under .dh-ui');
      }
      const fs = /font-size:([\d.]+)em/.exec(m[2]);
      if (fs && Number(fs[1]) < 0.92) bad.push(m[1].trim() + ' font-size ' + fs[1]);
    }
    expect(bad).toEqual([]);
    expect(P3O_CSS).toContain('@media (prefers-reduced-motion:reduce)');
    expect(P3O_CSS).toMatch(/prefers-reduced-motion:reduce\)\{[^@]*dh-ordbtn\.is-ready::after\{animation:none/);
  });
});
