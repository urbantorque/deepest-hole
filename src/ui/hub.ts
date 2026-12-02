/**
 * Lane D. Surface hub (SPEC §15): a full panel (gameplay.block('panel:hub') while open) that opens
 * on 'surface:ready'. Left column: the big "SELL ALL +1.2K" button (coins count up), the 2x Ore
 * rewarded offer (data-ad="oreBoost") with its coin twin (data-ad-alt="oreBoost") of identical
 * size and style in every state, and "Ride down". Right: tabs Tools, Upgrades, Eggs, Pets, Museum,
 * Rebirth.
 * First visit: the shop opens on Tools with the Pickaxe highlighted (SPEC §13).
 * Inspector strip (QA R3-06): the first sale and the first purchase happen here, where game time
 * stands still, so their Inspector lines show in a strip above the tab pane at that moment
 * ('inspector:hub' -> showLine), styled like a discovery card's strip, not in the speech bubble.
 * Hidden it takes no space; shown, only the scrolling tab pane gets shorter (no button moves).
 *
 * Phase 1 "Feel" (Lane U):
 *  - Best buy: economy/advice.ts bestBuy() scores the affordable, visible Tools and Upgrades items
 *    by earning-rate gain per coin; the winner wears a ribbon and a soft glow, and its tab a dot
 *    when another tab is showing. Recomputed on 'coins:changed', 'sell', 'purchase' and hub open
 *    (and when the FTUE Pickaxe highlight starts or stops), never per frame. While the "Start
 *    here!" highlight is up there is no Best buy; before the first purchase only the tool can win.
 *  - Sell moment: on 'sell' the coin shower scales with the payout (logarithmic, capped), a big
 *    "+amount" bursts from the Sell button and the coin pill bumps.
 *
 * Roadmap Phase 2 "Rhythm" (Lane U2): the sell box shows "Overflow · 4 at half value" while the
 * backpack carries overflow ore (Worth is backpack.value, which already counts it at half), and
 * the Best buy model hears the tool tier and whether the overflow is open.
 *
 * Roadmap Phase 3 (lane O), Work Orders: an "Orders" button in the header (between the title and
 * the coin pill, the same height as the close button, so the header does not grow and nothing
 * moves; hidden until the orders unlock) opens the Inspector's clipboard (panels/orders.ts) in the
 * tab pane, with no tab selected; a tab, or the button again, goes back. The tab bar stays at six
 * tabs and the side column (Sell, 2x Ore, Ride down) is untouched: at 800x450 it has no room
 * left (ROADMAP opportunity 4: the hub is already too big). The button carries a green badge
 * with the number of orders ready to claim (and a soft glow), and a "New" tag until the clipboard
 * is first opened. The Inspector speaks in the strip: once when the orders unlock (the first
 * visit after it), on the first visit of a session while none of the day's orders is claimed, and when
 * the third daily is claimed.
 */
import type { ShopItemView } from '../core/contracts';
import { INSPECTOR_TRIGGERS } from '../content/inspector';
import { layerOfRow } from '../core/field';
import { LAYER, UPGRADE_KINDS, type UpgradeKind } from '../core/ids';
import { COOLDOWN, ORDER_DAILY } from '../core/state';
import { bestBuy, type AdviceStats, type BuyKind } from '../economy/advice';
import { Flag, NumSlot, Replay, TextSlot, Vis, add, button, h, icon, testid } from './dom';
import {
  ICON_BOOST, ICON_CLOSE, ICON_COIN, ICON_DOWN, ICON_MUSEUM, ICON_PAW, ICON_PICK, ICON_REBIRTH, ICON_UPGRADE, ICON_VIDEO, PORTRAIT_INSPECTOR, eggIcon, findIcon,
} from './icons';
import { has, t } from './i18n';
import { newPair, pairState, type CountUp } from './logic/core';
import { upgradeRelevant } from './logic/disclosure';
import type { Ftue } from './logic/ftue';
import { fmtClock, fmtCoins, type Kit } from './kit';
import type { Popups } from './popups';
import { ToolsTab, UpgradesTab } from './panels/shopTabs';
import { EggsTab, PetsTab } from './panels/petTabs';
import { MuseumTab } from './panels/museumTab';
import { RebirthTab } from './panels/rebirthTab';
import { rideDownFromHub } from './panels/ride';
import { OrdersPanel } from './panels/orders';

export type TabId = 'tools' | 'upgrades' | 'eggs' | 'pets' | 'museum' | 'rebirth';
export const TAB_IDS: readonly TabId[] = ['tools', 'upgrades', 'eggs', 'pets', 'museum', 'rebirth'];
/** What the pane shows: a tab, or the Inspector's clipboard (Roadmap Phase 3, no tab of its own). */
export type PaneId = TabId | 'orders';

/** state.hints flags (saved): the orders were introduced; the clipboard was opened once. */
export const ORDERS_INTRO_FLAG = 'orders.intro';
export const ORDERS_SEEN_FLAG = 'orders.seen';
/** Inspector strip triggers (src/content/inspector.ts). */
const SAY_INTRO = 'orders.intro';
const SAY_NEW = 'orders.new';
const SAY_ALL = 'orders.allDaily';

/** A trigger's variant count from the content table (0: not registered). */
function variantsOf(id: string): number {
  for (const tr of INSPECTOR_TRIGGERS) if (tr.id === id) return tr.variants;
  return 0;
}

export interface HubTab {
  readonly root: HTMLElement;
  /** <= 10 Hz while visible. Cheap: compare-and-write only. */
  refresh(): void;
  onShow?(): void;
  /** The hub closed (per-visit marks such as "New" tags end). */
  onHubClose?(): void;
}

/** Coins in the sell shower: 4 + 3 x log10(payout + 1), at most 18 (Phase 1 sell moment). */
export function sellShowerCount(amount: number): number {
  if (!(amount > 0)) return 0;
  return Math.max(4, Math.min(18, Math.round(4 + 3 * Math.log10(amount + 1))));
}

export interface HubHooks {
  close(): void;
  /** Shared with the HUD so both coin counters count up together. */
  coinCount: CountUp;
  ftue: Ftue;
  pops: Popups;
  /**
   * The FTUE "Start here!" Pickaxe highlight is up or about to start (its hint not yet shown):
   * no Best buy then. Optional; defaults to ftue.isActive('pickaxe').
   */
  pickaxeHint?: () => boolean;
}

/** Seconds an Inspector strip line stays up, and before a newer line may replace it (QA R3-06). */
export const HUB_SAY_S = 6;
export const HUB_SAY_MIN_S = 3;

const TAB_ICON: Record<TabId, string> = {
  tools: ICON_PICK,
  upgrades: ICON_UPGRADE,
  eggs: eggIcon('dirt'),
  pets: ICON_PAW,
  museum: ICON_MUSEUM,
  rebirth: ICON_REBIRTH,
};

export class Hub {
  readonly el: HTMLElement;
  private readonly vis: Vis;
  private readonly coins: NumSlot;
  private readonly coinPill: HTMLElement;
  private readonly coinBump: Replay;
  private readonly sellBtn: HTMLButtonElement;
  /** Polite status with the last sale's amount (screen readers; visually hidden). */
  private readonly soldSay: TextSlot;
  private readonly sellTxt: TextSlot;
  private lastSellValue = -1;
  private lastSellCount = -1;
  private readonly packTxt: TextSlot;
  private readonly worthTxt: NumSlot;
  private lastPackCount = -1;
  private lastPackCap = -1;
  /** Roadmap Phase 2: the overflow row (hidden while backpack.extra is 0). */
  private readonly overTxt: TextSlot;
  private readonly overGone: Flag;
  private lastExtra = -1;
  private readonly offerStatus: TextSlot;
  private readonly offerStatusVis: Vis;
  private readonly offerNotice: Vis;
  private readonly offerNoticeTxt: TextSlot;
  private readonly adVis: Vis;
  private readonly altVis: Vis;
  private readonly altCost: NumSlot;
  private readonly pairEl: HTMLElement;
  private readonly pairGone: Flag;
  private readonly pair = newPair();
  private lastOfferSecs = -1;
  private lastOfferMode = '';
  private readonly rideTxt: TextSlot;
  private readonly tabs = new Map<TabId, { btn: HTMLElement; tab: HubTab | null; hint: Vis; selected: Flag; glow: Flag; dot: Vis; dotOn: boolean }>();
  private current: PaneId = 'tools';
  /** The tab the clipboard button returns to. */
  private lastTab: TabId = 'tools';
  // ---- Work Orders (Roadmap Phase 3, lane O) ----
  readonly orders: OrdersPanel;
  private readonly ordBtn: HTMLButtonElement;
  private readonly ordGone: Flag;
  private readonly ordReady: Flag;
  private readonly ordBadge: TextSlot;
  private readonly ordBadgeGone: Flag;
  private readonly ordNewGone: Flag;
  private readonly ordBump: Replay;
  private lastReady = -1;
  private lastOrdPressed: boolean | null = null;
  /** The orders' day this session already greeted (the "fresh orders" line), and the lines used. */
  private greetedDay = -1;
  private readonly saidAll = new Set<number>();
  private readonly pane: HTMLElement;
  readonly tools: ToolsTab;
  readonly upgrades: UpgradesTab;
  /** The current Best buy (null: none), and the FTUE highlight state it was computed under. */
  private bestKind: BuyKind | null = null;
  private adviceHint = false;
  private readonly stats: AdviceStats = {
    power: 1, capacity: 10, liftSpeed: 5, lampRadius: 3, luck: 0, valueMult: 1, row: 0, fieldDepthM: 0, inMagma: false, benchPets: 0,
  };
  /** Set per computation: no purchase yet, so only the tool may be the Best buy. */
  private toolOnly = false;
  private readonly allowBuy = (kind: BuyKind): boolean => {
    if (kind === 'tool') return true;
    return !this.toolOnly && upgradeRelevant(kind, this.kit.ctx.state);
  };
  private isOpen = false;
  private readonly pt = { x: 0, y: 0 };
  /** The Inspector strip (QA R3-06): his line, how long it has been up, and one waiting line. */
  private readonly sayTxt: TextSlot;
  private readonly sayGone: Flag;
  private sayLeft = 0;
  private sayUp = 0;
  private sayNext = '';

  constructor(
    private readonly kit: Kit,
    private readonly hooks: HubHooks,
  ) {
    const doc = kit.doc;
    const ctx = kit.ctx;
    this.el = h(doc, 'div', 'dh-modal dh-off');
    const sheet = testid(h(doc, 'div', 'dh-sheet dh-hub'), 'hub');
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-modal', 'true');
    sheet.setAttribute('aria-label', t('hub.title'));
    this.el.appendChild(sheet);
    this.el.addEventListener('click', (ev: Event) => {
      if (ev.target === this.el && kit.busy?.() !== true) this.hooks.close();
    });

    // ---- header ----
    const head = h(doc, 'div', 'dh-hub__head');
    const title = h(doc, 'h2', 'dh-h1', t('hub.title'));
    this.coinPill = h(doc, 'div', 'dh-hub__coins dh-num');
    const coinNum = h(doc, 'span');
    add(this.coinPill, icon(doc, ICON_COIN), coinNum);
    this.coins = new NumSlot(coinNum, fmtCoins);
    this.coinBump = new Replay(this.coinPill, 'dh-bump');
    const close = button(doc, 'dh-iconbtn dh-x', null, () => {
      if (kit.busy?.() !== true) this.hooks.close();
    }, kit.unlock);
    testid(close, 'hub-close');
    close.setAttribute('aria-label', t('ui.close'));
    close.appendChild(icon(doc, ICON_CLOSE));
    // Work Orders (lane O): the Inspector's clipboard, opened in the pane. Hidden until unlocked.
    this.ordBtn = button(doc, 'dh-btn--dark dh-ordbtn', null, () => this.toggleOrders(), kit.unlock);
    testid(this.ordBtn, 'hub-orders');
    this.ordBtn.setAttribute('aria-pressed', 'false');
    const ordLbl = h(doc, 'span', 'dh-ordbtn__label', t('orders.button'));
    const ordBadge = h(doc, 'span', 'dh-ordbtn__badge dh-num');
    ordBadge.setAttribute('aria-hidden', 'true');
    const ordNew = h(doc, 'span', 'dh-ordbtn__new', t('orders.buttonNew'));
    ordNew.setAttribute('aria-hidden', 'true');
    add(this.ordBtn, icon(doc, findIcon('clipboard')), ordLbl, ordBadge, ordNew);
    this.ordGone = new Flag(this.ordBtn, 'dh-gone');
    this.ordGone.set(true);
    this.ordReady = new Flag(this.ordBtn, 'is-ready');
    this.ordBadge = new TextSlot(ordBadge);
    this.ordBadgeGone = new Flag(ordBadge, 'dh-gone');
    this.ordBadgeGone.set(true);
    this.ordNewGone = new Flag(ordNew, 'dh-gone');
    this.ordNewGone.set(true);
    this.ordBump = new Replay(this.ordBtn, 'dh-bump');
    add(head, title, this.ordBtn, this.coinPill, close);

    // ---- side: sell, 2x ore, ride down ----
    const side = h(doc, 'div', 'dh-hub__side');
    const sellbox = h(doc, 'div', 'dh-sellbox');
    const r1 = h(doc, 'div', 'dh-sellbox__row');
    const packTxt = h(doc, 'b', 'dh-num');
    add(r1, h(doc, 'span', undefined, t('hub.backpack')), packTxt);
    // Roadmap Phase 2: "Overflow · 4 at half value" while the backpack carries overflow ore.
    const rOver = h(doc, 'div', 'dh-sellbox__row dh-sellbox__over');
    const overTxt = h(doc, 'span', 'dh-num');
    rOver.appendChild(overTxt);
    const r2 = h(doc, 'div', 'dh-sellbox__row');
    const worth = h(doc, 'b', 'dh-num');
    add(r2, h(doc, 'span', undefined, t('hub.worth')), worth);
    this.sellBtn = button(doc, 'dh-btn--primary dh-sell', null, () => this.sell(), kit.unlock);
    testid(this.sellBtn, 'sell-all');
    const sellTxt = h(doc, 'span');
    add(this.sellBtn, icon(doc, ICON_COIN), sellTxt);
    // The sale's amount for screen readers: the burst and shower are aria-hidden (guidelines review).
    const soldSay = h(doc, 'span', 'dh-sr');
    soldSay.setAttribute('role', 'status');
    soldSay.setAttribute('aria-live', 'polite');
    this.soldSay = new TextSlot(soldSay);
    add(sellbox, r1, rOver, r2, this.sellBtn, soldSay);
    this.overTxt = new TextSlot(overTxt);
    this.overGone = new Flag(rOver, 'dh-gone');
    this.overGone.set(true);
    this.packTxt = new TextSlot(packTxt);
    this.worthTxt = new NumSlot(worth, fmtCoins);
    this.sellTxt = new TextSlot(sellTxt);

    const offer = h(doc, 'div', 'dh-offer');
    const otitle = h(doc, 'div', 'dh-offer__title');
    add(otitle, icon(doc, ICON_BOOST), h(doc, 'span', undefined, t('offer.oreBoost.title')));
    const ostatus = h(doc, 'div', 'dh-offer__status');
    const onotice = testid(h(doc, 'div', 'dh-notice'), 'offer-notice');
    this.pairEl = h(doc, 'div', 'dh-pair');
    const ad = button(doc, '', null, () => this.watchBoost(), kit.unlock);
    ad.setAttribute('data-ad', 'oreBoost');
    add(ad, icon(doc, ICON_VIDEO), h(doc, 'span', undefined, t('ads.watch')));
    const alt = button(doc, '', null, () => this.buyBoost(), kit.unlock);
    alt.setAttribute('data-ad-alt', 'oreBoost');
    const altTxt = h(doc, 'span');
    add(alt, icon(doc, ICON_COIN), altTxt);
    add(this.pairEl, ad, alt);
    add(offer, otitle, ostatus, onotice, this.pairEl);
    this.offerStatus = new TextSlot(ostatus);
    this.offerStatusVis = new Vis(ostatus);
    this.offerNotice = new Vis(onotice);
    this.offerNoticeTxt = new TextSlot(onotice);
    this.pairGone = new Flag(this.pairEl, 'dh-gone');
    this.adVis = new Vis(ad);
    this.altVis = new Vis(alt);
    this.altCost = new NumSlot(altTxt, fmtCoins);

    const ride = button(doc, 'dh-btn--dark dh-ridedown', null, () => this.rideDown(), kit.unlock);
    testid(ride, 'ride-down');
    const rideTxt = h(doc, 'span');
    add(ride, rideTxt, icon(doc, ICON_DOWN));
    this.rideTxt = new TextSlot(rideTxt);
    add(side, sellbox, offer, ride);

    // ---- main: tabs ----
    const main = h(doc, 'div', 'dh-hub__main');
    const tabsEl = h(doc, 'div', 'dh-tabs');
    tabsEl.setAttribute('role', 'tablist');
    this.pane = h(doc, 'div', 'dh-pane');
    this.pane.setAttribute('role', 'tabpanel');
    for (const id of TAB_IDS) {
      const b = doc.createElement('button');
      b.type = 'button';
      b.className = 'dh-tab';
      b.setAttribute('role', 'tab');
      testid(b, 'shop-tab-' + id);
      const lbl = h(doc, 'span', 'dh-tab__label', t('hub.tab.' + id));
      const tip = h(doc, 'span', 'dh-tabhint', id === 'eggs' ? t('hint.egg') : '');
      // The Best buy waits on this tab (Phase 1): a small dot, also named in the tab's label.
      const dot = h(doc, 'span', 'dh-tab__dot');
      dot.setAttribute('aria-hidden', 'true');
      add(b, icon(doc, TAB_ICON[id]), lbl, tip, dot);
      b.setAttribute('aria-label', t('hub.tab.' + id));
      b.addEventListener('click', (ev: Event) => {
        kit.unlock();
        this.select(id);
        if ((ev as MouseEvent).detail > 0 && typeof b.blur === 'function') b.blur();
      });
      tabsEl.appendChild(b);
      const hint = new Vis(tip);
      hint.set(false);
      const dotVis = new Vis(dot);
      dotVis.set(false);
      this.tabs.set(id, { btn: b, tab: null, hint, selected: new Flag(b, 'is-selected'), glow: new Flag(b, 'is-hint'), dot: dotVis, dotOn: false });
    }
    // The Inspector strip: his portrait, name and line, the discovery cards' look (QA R3-06). It sits
    // below the tab pane, so showing or hiding it never moves a tile or Buy button under the pointer;
    // the live region is an always-rendered wrapper, so a screen reader hears a line that appears.
    const live = h(doc, 'div', 'dh-hubsay-live');
    live.setAttribute('role', 'status');
    live.setAttribute('aria-live', 'polite');
    live.setAttribute('aria-atomic', 'true');
    const say = testid(h(doc, 'div', 'dh-card__say dh-hubsay dh-gone'), 'hub-inspector');
    const sayBody = h(doc, 'div', 'dh-card__saybody');
    const sayTxt = h(doc, 'span', 'dh-card__sayline');
    add(sayBody, h(doc, 'span', 'dh-card__who', t('insp.name')), sayTxt);
    add(say, icon(doc, PORTRAIT_INSPECTOR, 'dh-ico dh-card__face'), sayBody);
    this.sayTxt = new TextSlot(sayTxt);
    this.sayGone = new Flag(say, 'dh-gone');
    this.sayGone.set(true);
    add(live, say);
    add(main, tabsEl, this.pane, live);
    add(sheet, head, side, main);

    this.tools = new ToolsTab(kit, () => hooks.ftue.isActive('pickaxe'), () => hooks.ftue.onToolBought());
    this.upgrades = new UpgradesTab(kit);
    // Build every tab up front (all shop-buy-* / journal-entry-* hooks exist from the start).
    for (const id of TAB_IDS) this.tab(id);
    this.orders = new OrdersPanel(kit, {
      onClaimed: (from, coins) => {
        if (coins > 0) this.flyToPill(from, sellShowerCount(coins));
      },
      onAllDaily: () => this.sayFrom(SAY_ALL, this.saidAll),
    });
    this.orders.root.classList.add('dh-gone');
    this.orders.root.setAttribute('role', 'region');
    this.orders.root.setAttribute('aria-label', t('orders.title'));
    this.pane.appendChild(this.orders.root);
    this.vis = new Vis(this.el);
    this.vis.set(false);

    // Best buy follows the coins and the shop (never per frame); the sell moment follows 'sell'.
    const onShop = (): void => {
      if (this.isOpen) this.refreshAdvice();
    };
    ctx.bus.on('coins:changed', onShop);
    ctx.bus.on('purchase', onShop);
    ctx.bus.on('sell', (p) => {
      this.onSold(p.amount);
      onShop();
    });
  }

  private tab(id: TabId): HubTab {
    const slot = this.tabs.get(id)!;
    if (!slot.tab) {
      const kit = this.kit;
      slot.tab =
        id === 'tools'
          ? this.tools
          : id === 'upgrades'
            ? this.upgrades
            : id === 'eggs'
              ? new EggsTab(kit)
              : id === 'pets'
                ? new PetsTab(kit)
                : id === 'museum'
                  ? new MuseumTab(kit)
                  : new RebirthTab(kit, () => this.hooks.close());
      slot.tab.root.classList.add('dh-gone');
      this.pane.appendChild(slot.tab.root);
    }
    return slot.tab;
  }

  select(id: PaneId): void {
    // The clipboard only once the orders exist (a saved 'orders' pane on a locked save: Tools).
    if (id === 'orders' && !this.kit.ctx.orders.unlocked()) id = this.lastTab;
    this.current = id;
    if (id !== 'orders') this.lastTab = id;
    for (const tid of TAB_IDS) {
      const slot = this.tabs.get(tid)!;
      const on = tid === id;
      slot.btn.setAttribute('aria-selected', on ? 'true' : 'false');
      slot.selected.set(on);
      if (slot.tab) slot.tab.root.classList.toggle('dh-gone', !on);
    }
    const onOrders = id === 'orders';
    this.orders.root.classList.toggle('dh-gone', !onOrders);
    this.syncOrdersPressed();
    const tab = id === 'orders' ? this.orders : this.tab(id);
    tab.root.classList.remove('dh-gone');
    this.pane.scrollTop = 0;
    if (id === 'eggs') this.hooks.ftue.onEggsTab();
    if (onOrders) this.kit.ctx.state.hints[ORDERS_SEEN_FLAG] = true;
    if (tab.onShow) tab.onShow();
    tab.refresh();
    this.syncDots();
  }

  // ---- Work Orders (Roadmap Phase 3, lane O) ------------------------------------------------

  /** The header button: open the clipboard, or go back to the tab it replaced. */
  private toggleOrders(): void {
    if (this.kit.busy?.() === true) return;
    this.select(this.current === 'orders' ? this.lastTab : 'orders');
  }

  private syncOrdersPressed(): void {
    const on = this.current === 'orders';
    if (on === this.lastOrdPressed) return;
    this.lastOrdPressed = on;
    this.ordBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
  }

  /** An order finished while the hub is open (a sale, a purchase, a hatch): the button bumps. */
  ordersDone(): void {
    if (!this.isOpen) return;
    this.lastReady = -1;
    this.updateOrdersButton();
    this.ordBump.play();
  }

  /** The button's visibility, badge (orders ready to claim), glow and "New" tag; writes only on change. */
  private updateOrdersButton(): void {
    const ctx = this.kit.ctx;
    const on = ctx.orders.unlocked();
    this.ordGone.set(!on);
    if (!on) return;
    const views = ctx.orders.list();
    let ready = 0;
    for (let i = 0; i < views.length; i++) if (views[i].done && !views[i].claimed) ready++;
    this.ordNewGone.set(ctx.state.hints[ORDERS_SEEN_FLAG] === true);
    if (ready === this.lastReady) return;
    this.lastReady = ready;
    this.ordReady.set(ready > 0);
    this.ordBadgeGone.set(ready <= 0);
    if (ready > 0) this.ordBadge.set(String(ready));
    this.ordBtn.setAttribute('aria-label', ready > 0 ? t('orders.buttonAriaReady', { n: ready }) : t('orders.buttonAria'));
  }

  /**
   * The Inspector on the clipboard, in the strip, at the start of a visit: the introduction once
   * ever (the first visit after the unlock), else the first visit of a session on a day with none
   * of its orders claimed yet. Lines are picked here (the strip is the hub's), never repeated
   * in a session.
   */
  private greetOrders(): void {
    const ctx = this.kit.ctx;
    if (!ctx.orders.unlocked()) return;
    const hints = ctx.state.hints;
    const day = ctx.state.orders.day;
    if (!hints[ORDERS_INTRO_FLAG]) {
      hints[ORDERS_INTRO_FLAG] = true;
      this.greetedDay = day;
      const k = 'insp.' + SAY_INTRO + '.0';
      if (has(k)) this.showLine(t(k));
      return;
    }
    if (day === this.greetedDay) return;
    // Untouched = nothing of today's claimed yet (progress made on the way up still counts as new).
    const views = ctx.orders.list();
    for (let i = 0; i < ORDER_DAILY && i < views.length; i++) if (views[i].claimed) return;
    this.greetedDay = day;
    const n = variantsOf(SAY_NEW);
    if (n <= 0) return;
    // Variant 0 the first time, then by the date (a different line most days, none twice a session).
    const v = ctx.state.stats.ordersClaimed === 0 ? 0 : day % n;
    const k = 'insp.' + SAY_NEW + '.' + v;
    if (has(k)) this.showLine(t(k));
  }

  /** Say an unused variant of a strip trigger (variant 0 first). */
  private sayFrom(trigger: string, used: Set<number>): void {
    const n = variantsOf(trigger);
    if (n <= 0 || used.size >= n) return;
    let v = 0;
    if (used.has(0)) {
      const start = Math.floor(Math.random() * n);
      for (let k = 0; k < n; k++) {
        const c = (start + k) % n;
        if (!used.has(c)) {
          v = c;
          break;
        }
      }
    }
    used.add(v);
    const key = 'insp.' + trigger + '.' + v;
    if (has(key)) this.showLine(t(key));
  }

  /** The current Best buy (tests; null: none). */
  get bestBuy(): BuyKind | null {
    return this.bestKind;
  }

  private pickaxeHint(): boolean {
    return this.hooks.pickaxeHint ? this.hooks.pickaxeHint() : this.hooks.ftue.isActive('pickaxe');
  }

  /**
   * Recompute the Best buy (economy/advice.ts) and mark it. Called on hub open, 'coins:changed',
   * 'sell', 'purchase', and when the FTUE Pickaxe highlight starts or stops: never per frame.
   */
  refreshAdvice(): void {
    const ctx = this.kit.ctx;
    const st = ctx.state;
    const hint = this.pickaxeHint();
    this.adviceHint = hint;
    let best: BuyKind | null = null;
    // The FTUE "Start here!" Pickaxe highlight wins: no second highlight beside it.
    if (!hint) {
      const e = ctx.economy;
      const s = this.stats;
      s.power = e.digPower();
      s.capacity = e.backpackCapacity();
      s.liftSpeed = e.liftSpeed();
      s.lampRadius = e.lampRadius();
      s.luck = e.luck();
      s.valueMult = e.permanentMult();
      s.row = Math.max(0, st.player.returnY);
      s.fieldDepthM = st.fieldMaxDepth;
      s.inMagma = layerOfRow(s.row) === LAYER.Magma;
      let equipped = 0;
      for (let i = 0; i < st.equipped.length; i++) if (st.equipped[i] >= 0) equipped++;
      s.benchPets = Math.max(0, st.pets.length - equipped);
      // Roadmap Phase 2: the rate model knows the tool gate and the half-value overflow.
      s.toolTier = st.tool.tier;
      s.overflowOn = e.overflowCapacity() > 0;
      this.toolOnly = neverBought(st);
      const items: readonly ShopItemView[] = e.shopItems();
      best = bestBuy(ctx.balance, s, items, this.allowBuy);
    }
    this.bestKind = best;
    this.tools.setBest(best === 'tool');
    this.upgrades.setBest(best !== null && best !== 'tool' ? best : null);
    this.syncDots();
  }

  /** The Best buy's tab gets a dot (and says so in its label) while another tab is showing. */
  private syncDots(): void {
    const best = this.bestKind;
    const home: TabId | null = best === null ? null : best === 'tool' ? 'tools' : 'upgrades';
    for (const tid of TAB_IDS) {
      const slot = this.tabs.get(tid)!;
      const on = home === tid && this.current !== tid;
      slot.dot.set(on);
      if (on === slot.dotOn) continue;
      slot.dotOn = on;
      slot.btn.setAttribute('aria-label', on ? t('hub.tab.bestInside', { tab: t('hub.tab.' + tid) }) : t('hub.tab.' + tid));
    }
  }

  /** What the pane shows: a tab, or 'orders' (the Inspector's clipboard). */
  get currentTab(): PaneId {
    return this.current;
  }

  get open(): boolean {
    return this.isOpen;
  }

  show(tab?: TabId): void {
    this.isOpen = true;
    this.vis.set(true);
    this.lastSellValue = -1;
    this.lastOfferMode = '';
    this.lastReady = -1;
    this.select(tab ?? this.current);
    this.refreshAdvice();
    this.update10();
    this.greetOrders();
  }

  hide(): void {
    const was = this.isOpen;
    this.isOpen = false;
    this.vis.set(false);
    // His line belongs to that visit: the next visit opens without it.
    this.sayLeft = 0;
    this.sayNext = '';
    this.sayGone.set(true);
    if (!was) return;
    for (const id of TAB_IDS) {
      const tab = this.tabs.get(id)!.tab;
      if (tab && tab.onHubClose) tab.onHubClose();
    }
  }

  /**
   * The Inspector's first-sell / first-purchase line, in the strip at once (QA R3-06). A line
   * already up stays at least HUB_SAY_MIN_S; a newer one waits that long, then replaces it.
   */
  showLine(text: string): void {
    if (!this.isOpen || !text) return;
    if (this.sayLeft > 0 && this.sayUp < HUB_SAY_MIN_S) {
      this.sayNext = text;
      return;
    }
    this.startLine(text);
  }

  private startLine(text: string): void {
    this.sayTxt.set(text);
    this.sayGone.set(false);
    this.sayLeft = HUB_SAY_S;
    this.sayUp = 0;
    this.sayNext = '';
  }

  /** Strip timers (seconds since the last pass, at the HUD rate). */
  private tickLine(dt: number): void {
    if (this.sayLeft <= 0 || !(dt > 0)) return;
    this.sayUp += dt;
    this.sayLeft -= dt;
    if (this.sayNext && this.sayUp >= HUB_SAY_MIN_S) this.startLine(this.sayNext);
    else if (this.sayLeft <= 0) this.sayGone.set(true);
  }

  // Every hub action ignores presses while an ad is pending or playing (QA R2-06): the spinner
  // blocks the pointer and the panel is inert, and this guards keyboard and scripted presses too.
  private sell(): void {
    const ctx = this.kit.ctx;
    if (this.kit.busy?.() === true || ctx.state.backpack.count <= 0) return;
    // The economy emits 'sell': onSold() plays the coin shower and the burst.
    ctx.economy.sellAll();
    this.update10();
  }

  /**
   * The sell moment (Phase 1): coins shower from the Sell button into the coin pill, more for a
   * bigger payout (sellShowerCount: logarithmic, capped), a big "+amount" bursts at the button
   * and the pill bumps. One-off handler: the two rects are read here, never per frame.
   */
  private onSold(amount: number): void {
    if (!this.isOpen || !(amount > 0)) return;
    this.soldSay.set(t('hub.sold', { v: fmtCoins(amount) }));
    if (!rectCenter(this.sellBtn, this.pt)) {
      this.coinBump.play();
      return;
    }
    const fx = this.pt.x;
    const fy = this.pt.y;
    this.hooks.pops.spawnAt(fx, fy, t('pop.value', { v: fmtCoins(amount) }), '', 'is-sell');
    this.flyToPill(this.sellBtn, sellShowerCount(amount));
  }

  /** Coins fly from an element to the coin pill (rects read once, inside a one-off handler). */
  flyToPill(from: HTMLElement, count: number): void {
    const a = rectCenter(from, this.pt);
    if (!a) return;
    const fx = this.pt.x;
    const fy = this.pt.y;
    if (!rectCenter(this.coinPill, this.pt)) return;
    this.hooks.pops.flyCoins(fx, fy, this.pt.x - 20, this.pt.y, count);
    this.coinBump.play();
  }

  private boostMode(): 'active' | 'cooldown' | 'ready' {
    const ctx = this.kit.ctx;
    if (ctx.economy.oreBoostActive()) return 'active';
    const readyAt = ctx.state.cooldowns[COOLDOWN.oreBoostReadyAt] ?? 0;
    return ctx.clock.now() < readyAt ? 'cooldown' : 'ready';
  }

  private watchBoost(): void {
    const ctx = this.kit.ctx;
    if (this.kit.busy?.() === true || this.boostMode() !== 'ready') return;
    ctx.ads.requestRewarded('oreBoost', () => {
      // A late adFinished after the 120 s safety timeout, when the coin twin already started a
      // boost, grants nothing: report it so no reward animation or cooldown follows (QA R2-26).
      if (ctx.economy.oreBoostActive()) return false;
      ctx.economy.startOreBoost();
      this.kit.reward('oreBoost');
      return true;
    });
  }

  private buyBoost(): void {
    const ctx = this.kit.ctx;
    if (this.kit.busy?.() === true || this.boostMode() !== 'ready') return;
    const cost = ctx.economy.oreBoostCoinCost();
    if (!ctx.economy.spend(cost)) {
      this.kit.toast('toast.notEnoughCoins', undefined, 'warn');
      return;
    }
    ctx.economy.startOreBoost();
    this.update10();
  }

  private rideDown(): void {
    const ctx = this.kit.ctx;
    if (this.kit.busy?.() === true) return;
    // Closes the hub and rides down; a ride that will offer Skip keeps the SDK stopped from here
    // (no sub-second gameplayStart/Stop pair, QA R3-20).
    rideDownFromHub(ctx, () => this.hooks.close());
  }

  /** dt: seconds since the last HUD-rate pass (0 for an extra refresh after a click). */
  update10(dt = 0): void {
    if (!this.isOpen) return;
    this.tickLine(dt);
    const ctx = this.kit.ctx;
    const st = ctx.state;
    this.coins.set(this.hooks.coinCount.display());

    const count = st.backpack.count;
    const value = Math.floor(st.backpack.value);
    if (value !== this.lastSellValue || count !== this.lastSellCount) {
      this.lastSellValue = value;
      this.lastSellCount = count;
      this.sellTxt.set(count > 0 ? t('hub.sellAll', { value: fmtCoins(value) }) : t('hub.sellEmpty'));
      this.sellBtn.disabled = count <= 0;
    }
    const cap = ctx.economy.backpackCapacity();
    if (count !== this.lastPackCount || cap !== this.lastPackCap) {
      this.lastPackCount = count;
      this.lastPackCap = cap;
      this.packTxt.set(t('hud.backpack.count', { count, cap }));
    }
    // Worth stays backpack.value: it already holds the overflow ore at half value.
    const extra = st.backpack.extra > 0 ? st.backpack.extra : 0;
    if (extra !== this.lastExtra) {
      this.lastExtra = extra;
      if (extra > 0) this.overTxt.set(t('hub.overflow', { n: extra }));
      this.overGone.set(extra <= 0);
    }
    this.worthTxt.set(value);

    // 2x Ore offer
    const mode = this.boostMode();
    const now = ctx.clock.now();
    pairState(ctx.ads, 'oreBoost', mode === 'ready' && !ctx.ads.busy, this.pair);
    this.adVis.set(this.pair.ad);
    this.altVis.set(this.pair.alt);
    this.pairGone.set(!this.pair.ad && !this.pair.alt);
    if (this.pair.notice) this.offerNoticeTxt.set(t(this.pair.noticeKey));
    this.offerNotice.set(this.pair.notice);
    if (mode === 'ready') {
      // The coin twin keeps the ad button's exact style even when unaffordable (SPEC §16, QA
      // R1-08): pressing it then explains with the "Not enough coins yet." toast.
      this.altCost.set(ctx.economy.oreBoostCoinCost());
      this.offerStatusVis.set(false);
      this.lastOfferMode = mode;
    } else {
      const until = mode === 'active' ? st.cooldowns[COOLDOWN.oreBoostUntil] ?? now : st.cooldowns[COOLDOWN.oreBoostReadyAt] ?? now;
      const secs = Math.max(0, Math.ceil((until - now) / 1000));
      if (secs !== this.lastOfferSecs || mode !== this.lastOfferMode) {
        this.lastOfferSecs = secs;
        this.lastOfferMode = mode;
        this.offerStatus.set(t(mode === 'active' ? 'offer.oreBoost.active' : 'offer.oreBoost.cooldown', { time: fmtClock(secs) }));
      }
      this.offerStatusVis.set(true);
    }

    this.rideTxt.set(st.player.returnY >= 0 ? t('hub.rideDown') : t('hub.digDown'));

    // The FTUE Pickaxe highlight started or stopped since the last advice: recompute (rare).
    if (this.pickaxeHint() !== this.adviceHint) this.refreshAdvice();

    // tab hint (egg)
    const eggHint = this.hooks.ftue.isActive('egg');
    const eggSlot = this.tabs.get('eggs')!;
    eggSlot.hint.set(eggHint);
    eggSlot.glow.set(eggHint);

    // Work Orders: the header button's badge, and the clipboard while it shows.
    this.updateOrdersButton();
    if (this.current === 'orders') {
      this.orders.refresh();
      return;
    }
    const slot = this.tabs.get(this.current);
    if (slot && slot.tab) slot.tab.refresh();
  }
}

/** No tool, upgrade or pet bought yet: before the first purchase only the tool can be the Best buy. */
function neverBought(st: { tool: { tier: number; level: number }; upgrades: Record<UpgradeKind, number>; pets: readonly unknown[] }): boolean {
  if (st.tool.tier > 0 || st.tool.level > 0 || st.pets.length > 0) return false;
  for (const k of UPGRADE_KINDS) if ((st.upgrades[k] ?? 0) > 0) return false;
  return true;
}

function rectCenter(el: HTMLElement, out: { x: number; y: number }): boolean {
  const e = el as HTMLElement & { getBoundingClientRect?: () => DOMRect };
  if (typeof e.getBoundingClientRect !== 'function') return false;
  const r = e.getBoundingClientRect();
  out.x = r.left + r.width * 0.5;
  out.y = r.top + r.height * 0.5;
  return r.width > 0 || r.height > 0;
}
