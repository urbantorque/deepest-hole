/**
 * Lane D. Surface hub (SPEC §15): a full panel (gameplay.block('panel:hub') while open) that opens
 * on 'surface:ready'.
 *
 * Roadmap Phase 4 (lane S), "a lighter shop that leaves the lawn visible" (ROADMAP opportunity 4):
 * the hub is the stall counter, a sheet docked on the right (hubSheetSize: 44% of the width, at
 * least 32em, so ~53% at 800x450; full height) that slides in while the camera's view shifts left
 * (render.setViewInset) so the lawn, the miner and the stands stay visible and centred beside it.
 * While open, the UI root carries `is-hub` and `--dh-sheet-w` (the covered strip, px): the left HUD
 * and the backpack bar step aside, toasts, banners and the surface bubble centre on the open lawn
 * (styles.p4s.ts), and lane H centres its reveals there too. No backdrop: a press on the open lawn
 * closes the hub, as the backdrop did.
 *  - Header: title, the Orders button (Roadmap Phase 3), the coin pill, close.
 *  - Left rail (vertical tabs): four sections, Shop (Tools and Upgrades), Pets (Eggs and your
 *    pets), Museum, Rebirth (a locked teaser until Gerald has been seen). Shop and Pets show a
 *    segmented switch above the pane whose two tabs are the old shop-tab-<tools|upgrades|eggs|pets>
 *    controls; Museum and Rebirth's rail tabs are shop-tab-museum / shop-tab-rebirth.
 *  - The pane (one scroll area) and the Inspector strip below it.
 *  - Footer, the counter: the 2x Ore offer (data-ad="oreBoost" and its same-size coin twin
 *    data-ad-alt="oreBoost") in one row, then the big SELL ALL (backpack count, or the overflow
 *    line, under its label) and Ride down. The footer is bottom-anchored: nothing that appears or
 *    hides in it moves Sell or Ride down.
 *  - The lawn as navigation (hubSigns.ts): signposts over the shop hut, the egg pedestal, the
 *    Museum, the sell stand and the lift tower, a second way in.
 * Every visit opens on the Shop, on the view that holds the Best buy (Tools on the first visit, with
 * the Pickaxe's "Start here!"), and the Upgrades view lists the Best buy first, fixed while the view
 * shows (nothing moves under the pointer when the advice changes after a purchase). An explicit tab
 * (openPanel('rebirth' | 'museumCard')) still wins.
 * Focus: the hub layer is the dialog (role=dialog, aria-modal, labelled "The Surface"), so the
 * signposts belong to it; Tab runs header, rail, switch, pane, footer, then the signposts, and
 * wraps (two focus guards). Esc closes (ui.ts).
 *
 * First visit: the shop opens on Tools with the Pickaxe highlighted (SPEC §13).
 * Inspector strip (QA R3-06): the first sale and the first purchase happen here, where game time
 * stands still, so their Inspector lines show in a strip below the pane at that moment
 * ('inspector:hub' -> showLine), styled like a discovery card's strip, not in the speech bubble.
 * Hidden it takes no space; shown, only the scrolling pane gets shorter (no button moves).
 *
 * Phase 1 "Feel" (Lane U):
 *  - Best buy: economy/advice.ts bestBuy() scores the affordable, visible Tools and Upgrades items
 *    by earning-rate gain per coin; the winner wears a ribbon and a soft glow, and its view's tab
 *    (and the Shop rail tab and the shop hut's sign, while another section shows) a dot. Recomputed
 *    on 'coins:changed', 'sell', 'purchase' and hub open (and when the FTUE Pickaxe highlight starts
 *    or stops), never per frame. While the "Start here!" highlight is up there is no Best buy;
 *    before the first purchase only the tool can win.
 *  - Sell moment: on 'sell' the coin shower scales with the payout (logarithmic, capped), a big
 *    "+amount" bursts from the Sell button and the coin pill bumps.
 *
 * Roadmap Phase 2 "Rhythm" (Lane U2): the Sell button's second line says "Overflow · 4 at half
 * value" while the backpack carries overflow ore (its value is backpack.value, which already counts
 * it at half), and the Best buy model hears the tool tier and whether the overflow is open.
 *
 * Roadmap Phase 3 (lane O), Work Orders: an "Orders" button in the header (hidden until the
 * orders unlock) opens the Inspector's clipboard (panels/orders.ts) in the pane, with no tab
 * selected; a tab, or the button again, goes back. The button carries a green badge with the
 * number of orders ready to claim (and a soft glow), and a "New" tag until the clipboard is first
 * opened. The Inspector speaks in the strip: once when the orders unlock (the first visit after
 * it), on the first visit of a session while none of the day's orders is claimed, and when the
 * third daily is claimed.
 *
 * Roadmap Phase 5 (lane W), the World section: while a World server is configured
 * (ctx.online.enabled) the rail gets a fifth tab, World (hub-section-world), whose pane is the
 * weekly World Depth Board (panels/world.ts). Like the clipboard it is a pane of its own (no
 * Shop/Pets switch, no lawn sign); opening it fetches the board, nothing polls while closed.
 * Without a server the rail keeps its four sections exactly as before.
 *
 * Roadmap Phase 8, quicker surface visits: ore sells on arrival (economy, 'surface:arrived'), so the
 * footer's first cell holds Buy and ride down (buy-ride) whenever the backpack is empty: one tap
 * buys the Best buy (the Pickaxe under the FTUE highlight) and rides down. With nothing affordable
 * it is disabled and names the cheapest next item and the coins still to go. Sell all comes back in
 * the same cell only while there is ore to sell. The Inspector's first-sell line, which now comes
 * before the sheet, waits and shows when it opens (showLine), and the arrival sale is announced.
 */
import type { ShopItemView } from '../core/contracts';
import { INSPECTOR_TRIGGERS } from '../content/inspector';
import { layerOfRow } from '../core/field';
import { LAYER, UPGRADE_KINDS, type UpgradeKind } from '../core/ids';
import { COOLDOWN, ORDER_DAILY } from '../core/state';
import { bestBuy, type AdviceStats, type BuyKind } from '../economy/advice';
import { Flag, NumSlot, Replay, TextSlot, Vis, add, button, h, icon, testid } from './dom';
import {
  ICON_BOOST, ICON_CLOSE, ICON_COIN, ICON_DOWN, ICON_LOCK, ICON_MUSEUM, ICON_PAW, ICON_PICK, ICON_REBIRTH, ICON_SHOP, ICON_UPGRADE, ICON_VIDEO,
  PORTRAIT_INSPECTOR, eggIcon, findIcon,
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
import { HubSigns, type PlaceId } from './hubSigns';
import { ICON_GLOBE, WorldTab } from './panels/world'; // [P5-W] the World section

export type TabId = 'tools' | 'upgrades' | 'eggs' | 'pets' | 'museum' | 'rebirth';
export const TAB_IDS: readonly TabId[] = ['tools', 'upgrades', 'eggs', 'pets', 'museum', 'rebirth'];
/**
 * What the pane shows: a tab, the Inspector's clipboard (Roadmap Phase 3, no tab of its own) or
 * the World Board (Roadmap Phase 5 lane W; only while a World server is configured).
 */
export type PaneId = TabId | 'orders' | 'world';

/** Roadmap Phase 4: the rail's sections. Shop and Pets hold two views each (the switch above the pane). */
export type SectionId = 'shop' | 'pets' | 'museum' | 'rebirth';
export const SECTION_IDS: readonly SectionId[] = ['shop', 'pets', 'museum', 'rebirth'];

export function sectionOf(id: PaneId): SectionId | null {
  switch (id) {
    case 'tools':
    case 'upgrades':
      return 'shop';
    case 'eggs':
    case 'pets':
      return 'pets';
    case 'museum':
    case 'rebirth':
      return id;
    default:
      return null;
  }
}

/**
 * Docked sheet size (Roadmap Phase 4): 44% of the width, never under 32em of the UI font (800x450
 * needs ~53% for one column of cards at legible sizes), never over 60%. Screens narrower than
 * 1.1:1 (portrait, not supported) get the whole width and no lawn.
 */
export const HUB_SHEET = { minEm: 32, vw: 0.44, maxVw: 0.6, landscapeFrom: 1.1 } as const;

/** The UI root font size in px (styles.ts --fs: clamp(13px, min(1.6vh, .9vw) + 6px, 18px)). */
export function uiFontPx(w: number, h: number): number {
  return Math.max(13, Math.min(18, Math.min(0.016 * h, 0.009 * w) + 6));
}

export interface SheetSize {
  /** The sheet's own width (px). */
  width: number;
  /** The strip it covers at the right edge (width + the right margin): --dh-sheet-w and the view inset. 0 = no lawn. */
  covered: number;
}

export function hubSheetSize(w: number, h: number, out: SheetSize = { width: 0, covered: 0 }): SheetSize {
  const fs = uiFontPx(w, h);
  const margin = Math.round(0.5 * fs + 4);
  if (!(w > 0) || !(h > 0) || w < h * HUB_SHEET.landscapeFrom) {
    out.width = Math.max(0, Math.round(w - 2 * margin));
    out.covered = 0;
    return out;
  }
  out.width = Math.round(Math.min(w * HUB_SHEET.maxVw, Math.max(HUB_SHEET.minEm * fs, w * HUB_SHEET.vw)));
  out.covered = out.width + margin;
  return out;
}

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
const SECTION_ICON: Record<SectionId, string> = {
  shop: ICON_SHOP,
  pets: ICON_PAW,
  museum: ICON_MUSEUM,
  rebirth: ICON_REBIRTH,
};
/** The sign of the place that shows a section. */
const SECTION_PLACE: Record<SectionId, PlaceId | null> = { shop: 'shop', pets: 'eggs', museum: 'museum', rebirth: null };

interface TabSlot {
  btn: HTMLElement;
  tab: HubTab | null;
  selected: Flag;
  dot: Vis;
  dotOn: boolean;
  label: string;
}

interface RailSlot {
  btn: HTMLElement;
  selected: Flag;
  dot: Vis;
  dotOn: boolean;
  hint: Vis;
  glow: Flag;
  label: string;
}

export class Hub {
  readonly el: HTMLElement;
  private readonly sheet: HTMLElement;
  private readonly vis: Vis;
  private readonly coins: NumSlot;
  private readonly coinPill: HTMLElement;
  private readonly coinBump: Replay;
  private readonly sellBtn: HTMLButtonElement;
  /** Where the sale bursts from: the Sell button, or the sell stand's sign while it sells. */
  private sellFrom: HTMLElement | null = null;
  /** Polite status with the last sale's amount (screen readers; visually hidden). */
  private readonly soldSay: TextSlot;
  private readonly sellTxt: TextSlot;
  private lastSellValue = -1;
  private lastSellCount = -1;
  private readonly packTxt: TextSlot;
  private readonly packGone: Flag;
  private lastPackCount = -1;
  private lastPackCap = -1;
  /** Roadmap Phase 2: the overflow line (hidden while backpack.extra is 0). */
  private readonly overTxt: TextSlot;
  private readonly overGone: Flag;
  private lastExtra = -1;
  private readonly offerStatus: TextSlot;
  private readonly offerStatusGone: Flag;
  /** The offer's title shows while it can be bought; active or cooling down, the status line says it all. */
  private readonly offerTitleGone: Flag;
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
  private readonly rideBtn: HTMLButtonElement;
  private readonly rideTxt: TextSlot;
  /**
   * Roadmap Phase 8: Buy and ride down, in the Sell button's place while the backpack is empty (ore
   * sells on arrival now): one tap buys the Best buy and rides down. With nothing affordable it is
   * disabled and names the cheapest next item and what it still costs.
   */
  private readonly buyRideBtn: HTMLButtonElement;
  private readonly buyRideMain: TextSlot;
  private readonly buyRideSub: TextSlot;
  private readonly sellGone: Flag;
  private readonly buyRideGone: Flag;
  private lastBuySig = '';
  /** Roadmap Phase 8: an Inspector strip line (the first sell) that came before the hub opened. */
  private pendingLine = '';
  /** Roadmap Phase 8: coins the arrival sale paid this visit (announced to screen readers on open). */
  private arrivalSale = 0;
  private readonly tabs = new Map<TabId, TabSlot>();
  private readonly rails = new Map<SectionId, RailSlot>();
  /** The two segmented switches (Shop: Tools / Upgrades; Pets: Eggs / Your pets). */
  private readonly segShop: Flag;
  private readonly segPets: Flag;
  private readonly rebirthLocked: Flag;
  // ---- [P5-W] the World section (null without a World server) ----
  readonly world: WorldTab | null;
  private readonly worldRail: RailSlot | null;
  private lastGerald: boolean | null = null;
  private lastEggHint = false;
  private current: PaneId = 'tools';
  /** The tab the clipboard button returns to. */
  private lastTab: TabId = 'tools';
  /** The view each two-view section reopens on. */
  private lastShop: TabId = 'tools';
  private lastPets: TabId = 'eggs';
  private paneLabel = '';
  // ---- Work Orders (Roadmap Phase 3, lane O) ----
  readonly orders: OrdersPanel;
  private readonly ordBtn: HTMLButtonElement;
  private readonly ordGone: Flag;
  private readonly ordReady: Flag;
  private readonly ordBadge: TextSlot;
  private readonly ordBadgeGone: Flag;
  private readonly ordNewGone: Flag;
  private readonly ordBump: Replay;
  private readonly closeBtn: HTMLButtonElement;
  private lastReady = -1;
  private lastOrdPressed: boolean | null = null;
  /** The orders' day this session already greeted (the "fresh orders" line), and the lines used. */
  private greetedDay = -1;
  private readonly saidAll = new Set<number>();
  private readonly pane: HTMLElement;
  readonly tools: ToolsTab;
  readonly upgrades: UpgradesTab;
  /** The lawn's signposts (Roadmap Phase 4). */
  readonly signs: HubSigns;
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
  // ---- the docked sheet (Roadmap Phase 4) ----
  private readonly size: SheetSize = { width: 0, covered: 0 };
  private screenW = 1280;
  private screenH = 720;
  private lastSheetW = -1;
  /** The inset last applied (px; -1 = never), and whether the root carries is-hub. */
  private lastInset = -1;
  private rootHub = false;

  constructor(
    private readonly kit: Kit,
    private readonly hooks: HubHooks,
  ) {
    const doc = kit.doc;
    const ctx = kit.ctx;
    // The whole layer is the dialog: the sheet and the lawn's signposts.
    this.el = h(doc, 'div', 'dh-modal dh-hubwrap dh-off');
    this.el.setAttribute('role', 'dialog');
    this.el.setAttribute('aria-modal', 'true');
    this.el.setAttribute('aria-label', t('hub.title'));
    const sheet = testid(h(doc, 'div', 'dh-sheet dh-hub'), 'hub');
    this.sheet = sheet;
    // A press on the open lawn (not a signpost, not the sheet) closes the hub, like the old backdrop.
    this.el.addEventListener('click', (ev: Event) => {
      if (ev.target === this.el && kit.busy?.() !== true) this.hooks.close();
    });

    // ---- header ----
    const head = h(doc, 'div', 'dh-hub__head');
    const title = h(doc, 'h2', 'dh-h1 dh-hub__title', t('hub.title'));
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
    this.closeBtn = close;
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

    // ---- the rail: four sections (vertical tabs) ----
    const rail = h(doc, 'div', 'dh-hub__rail');
    rail.setAttribute('role', 'tablist');
    rail.setAttribute('aria-orientation', 'vertical');
    rail.setAttribute('aria-label', t('hub.sections'));
    this.pane = h(doc, 'div', 'dh-pane');
    this.pane.setAttribute('role', 'tabpanel');
    this.pane.setAttribute('id', 'dh-hub-pane');
    for (const sid of SECTION_IDS) {
      const b = doc.createElement('button');
      b.type = 'button';
      b.className = 'dh-rtab';
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-controls', 'dh-hub-pane');
      // Museum and Rebirth are single views: their rail tab is the old shop-tab-* control.
      testid(b, sid === 'museum' || sid === 'rebirth' ? 'shop-tab-' + sid : 'hub-section-' + sid);
      const label = t('hub.section.' + sid);
      const ico = icon(doc, SECTION_ICON[sid], 'dh-ico dh-rtab__ico');
      const lbl = h(doc, 'span', 'dh-rtab__label', label);
      const tip = h(doc, 'span', 'dh-tabhint', sid === 'pets' ? t('hint.egg') : '');
      tip.setAttribute('aria-hidden', 'true');
      const dot = h(doc, 'span', 'dh-tab__dot');
      dot.setAttribute('aria-hidden', 'true');
      add(b, ico);
      if (sid === 'rebirth') add(b, icon(doc, ICON_LOCK, 'dh-ico dh-rtab__lock'));
      add(b, lbl, tip, dot);
      b.setAttribute('aria-label', label);
      b.addEventListener('click', (ev: Event) => {
        kit.unlock();
        this.openSection(sid);
        if ((ev as MouseEvent).detail > 0 && typeof b.blur === 'function') b.blur();
      });
      rail.appendChild(b);
      const hint = new Vis(tip);
      hint.set(false);
      const dotVis = new Vis(dot);
      dotVis.set(false);
      const slot: RailSlot = { btn: b, selected: new Flag(b, 'is-selected'), dot: dotVis, dotOn: false, hint, glow: new Flag(b, 'is-hint'), label };
      this.rails.set(sid, slot);
      if (sid === 'museum' || sid === 'rebirth') this.tabs.set(sid, { btn: b, tab: null, selected: slot.selected, dot: dotVis, dotOn: false, label });
    }
    const rebirthBtn = this.rails.get('rebirth')!.btn;
    this.rebirthLocked = new Flag(rebirthBtn, 'is-locked');
    // [P5-W] The World rail tab, last, only while a World server is configured.
    const online = ctx.online;
    if (online && online.enabled) {
      const b = doc.createElement('button');
      b.type = 'button';
      b.className = 'dh-rtab';
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-controls', 'dh-hub-pane');
      b.setAttribute('aria-selected', 'false');
      testid(b, 'hub-section-world');
      const label = t('hub.section.world');
      const dot = h(doc, 'span', 'dh-tab__dot');
      dot.setAttribute('aria-hidden', 'true');
      add(b, icon(doc, ICON_GLOBE, 'dh-ico dh-rtab__ico'), h(doc, 'span', 'dh-rtab__label', label), dot);
      b.setAttribute('aria-label', label);
      b.addEventListener('click', (ev: Event) => {
        kit.unlock();
        this.select('world');
        if ((ev as MouseEvent).detail > 0 && typeof b.blur === 'function') b.blur();
      });
      rail.appendChild(b);
      rail.classList.add('has-world');
      const dotVis = new Vis(dot);
      dotVis.set(false);
      this.worldRail = { btn: b, selected: new Flag(b, 'is-selected'), dot: dotVis, dotOn: false, hint: dotVis, glow: new Flag(b, 'is-hint'), label };
    } else this.worldRail = null;

    // ---- the two-view sections' switches (above the pane) ----
    const segShopEl = h(doc, 'div', 'dh-seg');
    const segPetsEl = h(doc, 'div', 'dh-seg');
    for (const [seg, sid] of [[segShopEl, 'shop'], [segPetsEl, 'pets']] as const) {
      seg.setAttribute('role', 'tablist');
      seg.setAttribute('aria-label', t('hub.sub.' + sid));
    }
    for (const id of TAB_IDS) {
      const sec = sectionOf(id);
      if (sec !== 'shop' && sec !== 'pets') continue;
      const b = doc.createElement('button');
      b.type = 'button';
      b.className = 'dh-segtab';
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-controls', 'dh-hub-pane');
      testid(b, 'shop-tab-' + id);
      const label = id === 'pets' ? t('hub.tab.petsList') : t('hub.tab.' + id);
      const lbl = h(doc, 'span', 'dh-segtab__label', label);
      // The Best buy waits in this view (Phase 1): a small dot, also named in the tab's label.
      const dot = h(doc, 'span', 'dh-tab__dot');
      dot.setAttribute('aria-hidden', 'true');
      add(b, icon(doc, TAB_ICON[id]), lbl, dot);
      b.setAttribute('aria-label', label);
      b.addEventListener('click', (ev: Event) => {
        kit.unlock();
        this.select(id);
        if ((ev as MouseEvent).detail > 0 && typeof b.blur === 'function') b.blur();
      });
      (sec === 'shop' ? segShopEl : segPetsEl).appendChild(b);
      const dotVis = new Vis(dot);
      dotVis.set(false);
      this.tabs.set(id, { btn: b, tab: null, selected: new Flag(b, 'is-selected'), dot: dotVis, dotOn: false, label });
    }
    this.segShop = new Flag(segShopEl, 'dh-gone');
    this.segPets = new Flag(segPetsEl, 'dh-gone');

    // The Inspector strip: his portrait, name and line, the discovery cards' look (QA R3-06). It sits
    // below the pane, so showing or hiding it never moves a tile or Buy button under the pointer;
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
    const main = h(doc, 'div', 'dh-hub__main');
    add(main, segShopEl, segPetsEl, this.pane, live);

    // ---- footer, the counter: 2x Ore, then Sell and Ride down ----
    const foot = h(doc, 'div', 'dh-hub__foot');
    const offer = h(doc, 'div', 'dh-offer');
    const otxt = h(doc, 'div', 'dh-offer__txt');
    const otitle = h(doc, 'div', 'dh-offer__title', t('offer.oreBoost.title'));
    const ostatus = h(doc, 'div', 'dh-offer__status');
    const onotice = testid(h(doc, 'div', 'dh-notice'), 'offer-notice');
    add(otxt, otitle, ostatus, onotice);
    this.pairEl = h(doc, 'div', 'dh-pair');
    const ad = button(doc, '', null, () => this.watchBoost(), kit.unlock);
    ad.setAttribute('data-ad', 'oreBoost');
    add(ad, icon(doc, ICON_VIDEO), h(doc, 'span', undefined, t('ads.watch')));
    const alt = button(doc, '', null, () => this.buyBoost(), kit.unlock);
    alt.setAttribute('data-ad-alt', 'oreBoost');
    const altTxt = h(doc, 'span');
    add(alt, icon(doc, ICON_COIN), altTxt);
    add(this.pairEl, ad, alt);
    add(offer, icon(doc, ICON_BOOST, 'dh-ico dh-offer__ico'), otxt, this.pairEl);
    this.offerStatus = new TextSlot(ostatus);
    this.offerStatusGone = new Flag(ostatus, 'dh-gone');
    this.offerTitleGone = new Flag(otitle, 'dh-gone');
    this.offerNotice = new Vis(onotice);
    this.offerNoticeTxt = new TextSlot(onotice);
    this.pairGone = new Flag(this.pairEl, 'dh-gone');
    this.adVis = new Vis(ad);
    this.altVis = new Vis(alt);
    this.altCost = new NumSlot(altTxt, fmtCoins);

    const counter = h(doc, 'div', 'dh-counter');
    this.sellBtn = button(doc, 'dh-btn--primary dh-sell', null, () => this.sell(), kit.unlock);
    testid(this.sellBtn, 'sell-all');
    const sellWrap = h(doc, 'span', 'dh-sell__txt');
    const sellTxt = h(doc, 'span', 'dh-sell__main');
    // Under the label: the backpack count, or (Roadmap Phase 2) "Overflow · 4 at half value".
    const packTxt = h(doc, 'span', 'dh-sell__sub dh-num');
    const overTxt = h(doc, 'span', 'dh-sell__sub dh-sellbox__over');
    add(sellWrap, sellTxt, packTxt, overTxt);
    add(this.sellBtn, icon(doc, ICON_COIN), sellWrap);
    // The sale's amount for screen readers: the burst and shower are aria-hidden (guidelines review).
    const soldSay = h(doc, 'span', 'dh-sr');
    soldSay.setAttribute('role', 'status');
    soldSay.setAttribute('aria-live', 'polite');
    this.soldSay = new TextSlot(soldSay);
    this.overTxt = new TextSlot(overTxt);
    this.overGone = new Flag(overTxt, 'dh-gone');
    this.overGone.set(true);
    this.packTxt = new TextSlot(packTxt);
    this.packGone = new Flag(packTxt, 'dh-gone');
    this.sellTxt = new TextSlot(sellTxt);
    this.rideBtn = button(doc, 'dh-btn--dark dh-ridedown', null, () => this.rideDown(), kit.unlock);
    testid(this.rideBtn, 'ride-down');
    const rideTxt = h(doc, 'span');
    add(this.rideBtn, rideTxt, icon(doc, ICON_DOWN));
    this.rideTxt = new TextSlot(rideTxt);
    // Roadmap Phase 8: Buy and ride down shares the Sell button's cell (one shows at a time, same
    // height), so Ride down never moves.
    this.buyRideBtn = button(doc, 'dh-btn--primary dh-sell dh-buyride', null, () => this.buyRide(), kit.unlock);
    testid(this.buyRideBtn, 'buy-ride');
    const brWrap = h(doc, 'span', 'dh-sell__txt');
    const brMain = h(doc, 'span', 'dh-sell__main');
    const brSub = h(doc, 'span', 'dh-sell__sub');
    add(brWrap, brMain, brSub);
    add(this.buyRideBtn, icon(doc, ICON_DOWN), brWrap);
    this.buyRideMain = new TextSlot(brMain);
    this.buyRideSub = new TextSlot(brSub);
    const mainCell = h(doc, 'div', 'dh-counter__main');
    add(mainCell, this.sellBtn, this.buyRideBtn);
    this.sellGone = new Flag(this.sellBtn, 'dh-gone');
    this.buyRideGone = new Flag(this.buyRideBtn, 'dh-gone');
    add(counter, mainCell, this.rideBtn, soldSay);
    add(foot, offer, counter);
    add(sheet, head, rail, main, foot);

    // ---- the lawn's signposts, and the focus guards that keep Tab inside the dialog ----
    this.signs = new HubSigns(kit, { press: (id) => this.pressPlace(id) });
    const guardStart = h(doc, 'span', 'dh-focusguard');
    const guardEnd = h(doc, 'span', 'dh-focusguard');
    // Empty and focusable (not aria-hidden: a focusable element must stay in the accessibility tree).
    for (const g of [guardStart, guardEnd]) g.setAttribute('tabindex', '0');
    guardStart.addEventListener('focus', () => focusEl(this.lastFocusable()));
    guardEnd.addEventListener('focus', () => focusEl(this.firstFocusable()));
    add(this.el, guardStart, sheet, this.signs.el, guardEnd);

    this.tools = new ToolsTab(kit, () => hooks.ftue.isActive('pickaxe'), () => hooks.ftue.onToolBought());
    this.upgrades = new UpgradesTab(kit);
    // Build every view up front (all shop-buy-* / journal-entry-* hooks exist from the start).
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
    // [P5-W] The World Board pane (built only with a World server).
    this.world = this.worldRail ? new WorldTab(kit) : null;
    if (this.world) {
      this.world.root.classList.add('dh-gone');
      this.pane.appendChild(this.world.root);
    }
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
    // The sheet follows the window (one-off: sizes are computed, never read from the layout).
    const win = doc.defaultView;
    if (win && typeof win.addEventListener === 'function')
      win.addEventListener('resize', () => {
        if (this.isOpen) this.layout();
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

  /** A rail tab or a signpost: Shop and Pets reopen on the view used last. */
  private openSection(sid: SectionId): void {
    this.select(sid === 'shop' ? this.lastShop : sid === 'pets' ? this.lastPets : sid);
  }

  select(id: PaneId): void {
    // The clipboard only once the orders exist (a saved 'orders' pane on a locked save: Tools).
    if (id === 'orders' && !this.kit.ctx.orders.unlocked()) id = this.lastTab;
    // [P5-W] The World Board only with a World server.
    if (id === 'world' && !this.world) id = this.lastTab;
    const was = this.current;
    this.current = id;
    if (id !== 'orders' && id !== 'world') this.lastTab = id;
    const sec = sectionOf(id);
    if (sec === 'shop') this.lastShop = id as TabId;
    else if (sec === 'pets') this.lastPets = id as TabId;
    for (const tid of TAB_IDS) {
      const slot = this.tabs.get(tid)!;
      const on = tid === id;
      slot.btn.setAttribute('aria-selected', on ? 'true' : 'false');
      slot.selected.set(on);
      if (slot.tab) slot.tab.root.classList.toggle('dh-gone', !on);
    }
    for (const sid of SECTION_IDS) {
      const slot = this.rails.get(sid)!;
      const on = sid === sec;
      slot.btn.setAttribute('aria-selected', on ? 'true' : 'false');
      slot.selected.set(on);
    }
    this.segShop.set(sec !== 'shop');
    this.segPets.set(sec !== 'pets');
    this.signs.setActive(sec ? SECTION_PLACE[sec] : null);
    const onOrders = id === 'orders';
    this.orders.root.classList.toggle('dh-gone', !onOrders);
    this.syncOrdersPressed();
    // [P5-W] the World rail tab and pane.
    const onWorld = id === 'world';
    if (this.worldRail) {
      this.worldRail.btn.setAttribute('aria-selected', onWorld ? 'true' : 'false');
      this.worldRail.selected.set(onWorld);
    }
    if (this.world) this.world.root.classList.toggle('dh-gone', !onWorld);
    const tab: HubTab = id === 'orders' ? this.orders : id === 'world' && this.world ? this.world : this.tab(id as TabId);
    tab.root.classList.remove('dh-gone');
    const label = id === 'orders' ? t('orders.title') : id === 'world' ? t('world.title') : this.tabs.get(id)!.label;
    if (label !== this.paneLabel) {
      this.paneLabel = label;
      this.pane.setAttribute('aria-label', label);
    }
    this.pane.scrollTop = 0;
    // The Best buy first, set as the view appears (never while it shows: nothing moves under the pointer).
    if (id === 'upgrades' && was !== 'upgrades') this.upgrades.orderBestFirst();
    if (id === 'eggs') this.hooks.ftue.onEggsTab();
    if (onOrders) this.kit.ctx.state.hints[ORDERS_SEEN_FLAG] = true;
    if (tab.onShow) tab.onShow();
    tab.refresh();
    this.syncDots();
  }

  /** A signpost on the lawn: the sell stand sells, the lift rides down, the others open their section. */
  private pressPlace(id: PlaceId): void {
    if (this.kit.busy?.() === true) return;
    if (id === 'sell') {
      // The sale bursts from the stand's sign (the coins still fly to the sheet's coin pill).
      this.sellFrom = this.signs.button('sell');
      try {
        this.sell();
      } finally {
        this.sellFrom = null;
      }
      // The sign hides once the backpack is empty: keyboard focus moves on to the lift's sign.
      const doc = this.kit.doc as Document & { activeElement?: Element | null };
      if (this.kit.ctx.state.backpack.count <= 0 && doc.activeElement && doc.activeElement === this.signs.button('sell')) focusEl(this.signs.button('ride'));
    } else if (id === 'ride') this.rideDown();
    else if (id === 'shop') this.openSection('shop');
    else if (id === 'eggs') this.select('eggs');
    else this.select('museum');
  }

  /** Focus guards: the first and last focusable controls of the dialog (Tab wraps). */
  private firstFocusable(): HTMLElement {
    return this.ordBtn.classList.contains('dh-gone') ? this.closeBtn : this.ordBtn;
  }
  private lastFocusable(): HTMLElement {
    const order: PlaceId[] = ['shop', 'sell', 'ride', 'eggs', 'museum'];
    for (const id of order) if (this.signs.isShown(id)) return this.signs.button(id);
    return this.rideBtn;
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

  /** The view that holds the Best buy (null: none). */
  private bestHome(): TabId | null {
    const best = this.bestKind;
    return best === null ? null : best === 'tool' ? 'tools' : 'upgrades';
  }

  /**
   * The Best buy's view tab gets a dot (and says so in its label) while the other view shows; the
   * Shop rail tab and the shop hut's sign get it while another section shows.
   */
  private syncDots(): void {
    const home = this.bestHome();
    for (const tid of TAB_IDS) {
      const slot = this.tabs.get(tid)!;
      const on = home === tid && this.current !== tid;
      if (tid === 'museum' || tid === 'rebirth') continue; // rail tabs: below
      slot.dot.set(on);
      if (on === slot.dotOn) continue;
      slot.dotOn = on;
      slot.btn.setAttribute('aria-label', on ? t('hub.tab.bestInside', { tab: slot.label }) : slot.label);
    }
    const shopOn = home !== null && sectionOf(this.current) !== 'shop';
    const rs = this.rails.get('shop')!;
    rs.dot.set(shopOn);
    if (shopOn !== rs.dotOn) {
      rs.dotOn = shopOn;
      rs.btn.setAttribute('aria-label', shopOn ? t('hub.tab.bestInside', { tab: rs.label }) : rs.label);
    }
    this.signs.setBestDot(shopOn);
  }

  /** What the pane shows: a tab, or 'orders' (the Inspector's clipboard). */
  get currentTab(): PaneId {
    return this.current;
  }

  get open(): boolean {
    return this.isOpen;
  }

  /**
   * Open on `tab`, or on the Shop view that holds the Best buy (else the Shop view used last):
   * the next upgrade is on screen the moment the sheet lands (ROADMAP opportunity 4, "within ~3 s").
   */
  show(tab?: TabId): void {
    this.isOpen = true;
    this.vis.set(true);
    this.lastSellValue = -1;
    this.lastOfferMode = '';
    this.lastReady = -1;
    this.layout();
    this.refreshAdvice();
    // The Best buy first in Upgrades, set while nothing shows (select() does it as the view appears).
    this.upgrades.orderBestFirst();
    this.select(tab ?? this.bestHome() ?? this.lastShop);
    this.lastBuySig = '';
    this.update10();
    this.greetOrders();
    // Roadmap Phase 8: the sale happened on arrival, before the sheet: say it now, and show the
    // first-sell line that came with it.
    if (this.arrivalSale > 0) this.soldSay.set(t('hub.sold', { v: fmtCoins(this.arrivalSale) }));
    this.arrivalSale = 0;
    if (this.pendingLine) {
      const line = this.pendingLine;
      this.pendingLine = '';
      this.showLine(line);
    }
  }

  /** Roadmap Phase 8: ore sold on arrival (the hub is still closed); announced when it opens. */
  noteArrivalSale(amount: number): void {
    if (amount > 0) this.arrivalSale = amount;
  }

  /** Roadmap Phase 8: a new surface visit begins (or ends): drop what belonged to the last one. */
  newVisit(): void {
    this.pendingLine = '';
    this.arrivalSale = 0;
  }

  hide(): void {
    const was = this.isOpen;
    this.isOpen = false;
    this.vis.set(false);
    // His line belongs to that visit: the next visit opens without it.
    this.sayLeft = 0;
    this.sayNext = '';
    this.sayGone.set(true);
    this.signs.hideAll();
    this.applyInset(0, false);
    if (!was) return;
    for (const id of TAB_IDS) {
      const tab = this.tabs.get(id)!.tab;
      if (tab && tab.onHubClose) tab.onHubClose();
    }
  }

  /** Size the sheet for the window and shift the lawn beside it (open, resize). */
  private layout(): void {
    const win = this.kit.doc.defaultView;
    const w = win && typeof win.innerWidth === 'number' ? win.innerWidth : 1280;
    const hgt = win && typeof win.innerHeight === 'number' ? win.innerHeight : 720;
    this.screenW = w;
    this.screenH = hgt;
    hubSheetSize(w, hgt, this.size);
    if (this.size.width !== this.lastSheetW) {
      this.lastSheetW = this.size.width;
      // The sheet's own width stays set after it closes (it slides out at its size).
      this.el.style.setProperty('--dh-hub-w', this.size.width + 'px');
    }
    const fs = uiFontPx(w, hgt);
    this.signs.setScale(fs, this.kit.isTouch() ? 52 : 2.9 * fs);
    this.applyInset(this.capturing() ? 0 : this.size.covered, true);
  }

  /** The UI is hidden for a capture (ui.setCaptureMode): no sheet to make room for. */
  private capturing(): boolean {
    const root = this.el.parentElement;
    return !!root && root.classList.contains('is-capture');
  }

  /** --dh-sheet-w and is-hub on the UI root, and the camera's view inset (writes only on change). */
  private applyInset(px: number, hub: boolean): void {
    const root = this.el.parentElement;
    if (root && hub !== this.rootHub) {
      this.rootHub = hub;
      root.classList.toggle('is-hub', hub);
    }
    if (px === this.lastInset) return;
    this.lastInset = px;
    if (root) root.style.setProperty('--dh-sheet-w', px + 'px');
    this.kit.ctx.render.setViewInset(px);
  }

  /**
   * The Inspector's first-sell / first-purchase line, in the strip at once (QA R3-06). A line
   * already up stays at least HUB_SAY_MIN_S; a newer one waits that long, then replaces it.
   */
  showLine(text: string): void {
    if (!text) return;
    if (!this.isOpen) {
      // Roadmap Phase 8: the first sale now happens on arrival, before the sheet opens.
      this.pendingLine = text;
      return;
    }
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
    const from = this.sellFrom ?? this.sellBtn;
    if (!rectCenter(from, this.pt)) {
      this.coinBump.play();
      return;
    }
    const fx = this.pt.x;
    const fy = this.pt.y;
    this.hooks.pops.spawnAt(fx, fy, t('pop.value', { v: fmtCoins(amount) }), '', 'is-sell');
    this.flyToPill(from, sellShowerCount(amount));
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

  /**
   * Roadmap Phase 8: what Buy and ride down buys: the Best buy, or while the FTUE's "Start here!"
   * Pickaxe highlight is up (no Best buy then), the Pickaxe when it is affordable. null: nothing.
   */
  private rideKind(items: readonly ShopItemView[]): BuyKind | null {
    if (!this.pickaxeHint()) return this.bestKind;
    const tool = itemOfKind(items, 'tool');
    return tool && tool.affordable && !tool.maxed && !tool.locked ? 'tool' : null;
  }

  /** Roadmap Phase 8: the button's two lines (written only when they change). */
  private refreshBuyRide(): void {
    const ctx = this.kit.ctx;
    const items = ctx.economy.shopItems();
    const kind = this.rideKind(items);
    const ride = ctx.state.player.returnY >= 0;
    let main: string;
    let sub: string;
    let aria: string;
    if (kind) {
      const it = itemOfKind(items, kind)!;
      const p = { item: t(it.nameKey), cost: fmtCoins(it.cost) };
      main = t(ride ? 'hub.buyRide' : 'hub.buyDig');
      sub = t('hub.buyRide.item', p);
      aria = t(ride ? 'hub.buyRide.aria' : 'hub.buyDig.aria', p);
    } else {
      let next: ShopItemView | null = null;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        if (it.maxed || it.locked || !(it.cost > 0) || !this.allowBuy(it.kind)) continue;
        if (!next || it.cost < next.cost) next = it;
      }
      main = t('hub.saving');
      sub = next ? t('hub.saving.next', { item: t(next.nameKey), cost: fmtCoins(Math.max(0, next.cost - Math.floor(ctx.state.coins))) }) : '';
      aria = sub ? main + '. ' + sub : main;
    }
    const sig = (kind ?? '-') + '|' + main + '|' + sub;
    if (sig === this.lastBuySig) return;
    this.lastBuySig = sig;
    this.buyRideMain.set(main);
    this.buyRideSub.set(sub);
    this.buyRideBtn.disabled = !kind;
    this.buyRideBtn.setAttribute('aria-label', aria);
  }

  /** Roadmap Phase 8: buy the Best buy, then ride down (one tap). */
  private buyRide(): void {
    const ctx = this.kit.ctx;
    if (this.kit.busy?.() === true) return;
    const items = ctx.economy.shopItems();
    const kind = this.rideKind(items);
    if (!kind) return;
    const it = itemOfKind(items, kind)!;
    const name = t(it.nameKey);
    const level = it.level;
    if (!ctx.economy.buy(kind)) {
      this.kit.toast('toast.notEnoughCoins', undefined, 'warn');
      this.lastBuySig = '';
      this.update10();
      return;
    }
    if (kind === 'tool') this.hooks.ftue.onToolBought();
    if (kind === 'tool' && level > 0) this.kit.toast('toast.boughtLevel', { item: name, level }, 'good');
    else this.kit.toast('toast.bought', { item: name }, 'good');
    this.rideDown();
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
      // Roadmap Phase 8: Sell only while there is ore to sell (it sells on arrival now).
      this.sellGone.set(count <= 0);
      this.buyRideGone.set(count > 0);
      this.signs.setSell(count > 0 ? fmtCoins(value) : null);
    }
    const cap = ctx.economy.backpackCapacity();
    if (count !== this.lastPackCount || cap !== this.lastPackCap) {
      this.lastPackCount = count;
      this.lastPackCap = cap;
      // Empty: no second line (the label says "Backpack empty"; the button reads as its label).
      this.packTxt.set(count > 0 ? t('hub.sellPack', { count, cap }) : '');
    }
    // The value stays backpack.value: it already holds the overflow ore at half value.
    const extra = st.backpack.extra > 0 ? st.backpack.extra : 0;
    if (extra !== this.lastExtra) {
      this.lastExtra = extra;
      if (extra > 0) this.overTxt.set(t('hub.overflow', { n: extra }));
      this.overGone.set(extra <= 0);
    }
    // Under the label: the overflow line if any, else the backpack count (nothing once it is empty).
    this.packGone.set(extra > 0 || count <= 0);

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
      this.offerStatusGone.set(true);
      this.offerTitleGone.set(false);
      this.lastOfferMode = mode;
    } else {
      const until = mode === 'active' ? st.cooldowns[COOLDOWN.oreBoostUntil] ?? now : st.cooldowns[COOLDOWN.oreBoostReadyAt] ?? now;
      const secs = Math.max(0, Math.ceil((until - now) / 1000));
      if (secs !== this.lastOfferSecs || mode !== this.lastOfferMode) {
        this.lastOfferSecs = secs;
        this.lastOfferMode = mode;
        this.offerStatus.set(t(mode === 'active' ? 'offer.oreBoost.active' : 'offer.oreBoost.cooldown', { time: fmtClock(secs) }));
      }
      this.offerStatusGone.set(false);
      this.offerTitleGone.set(true);
    }

    this.rideTxt.set(st.player.returnY >= 0 ? t('hub.rideDown') : t('hub.digDown'));
    if (count <= 0) this.refreshBuyRide();

    // The FTUE Pickaxe highlight started or stopped since the last advice: recompute (rare).
    if (this.pickaxeHint() !== this.adviceHint) this.refreshAdvice();

    // The egg hint: on the Pets rail tab, and the egg pedestal's sign glows.
    const eggHint = this.hooks.ftue.isActive('egg');
    const petsRail = this.rails.get('pets')!;
    petsRail.hint.set(eggHint);
    petsRail.glow.set(eggHint);
    // The hint bubble is decorative (aria-hidden): the tab's name carries it while it shows.
    if (eggHint !== this.lastEggHint) {
      this.lastEggHint = eggHint;
      petsRail.btn.setAttribute('aria-label', eggHint ? petsRail.label + ': ' + t('hint.egg') : petsRail.label);
    }
    this.signs.setEggHint(eggHint);
    // Rebirth: a locked teaser until Gerald has been seen.
    const gerald = st.geraldSeen === true;
    if (gerald !== this.lastGerald) {
      this.lastGerald = gerald;
      this.rebirthLocked.set(!gerald);
      const rs = this.rails.get('rebirth')!;
      rs.btn.setAttribute('aria-label', gerald ? rs.label : t('hub.section.locked', { tab: rs.label }));
    }

    // Capture mode (cover art, the UI hidden): the camera frames the whole lawn again.
    const capture = this.capturing();
    this.applyInset(capture ? 0 : this.size.covered, true);
    // The lawn's signposts follow the camera (the view inset eases for a moment after opening).
    const open = this.size.covered > 0 && !capture ? this.screenW - this.size.covered : 0;
    if (open > 0) this.signs.update(ctx.render, open, this.screenH);
    else this.signs.hideAll();

    // Work Orders: the header button's badge, and the clipboard while it shows.
    this.updateOrdersButton();
    if (this.current === 'orders') {
      this.orders.refresh();
      return;
    }
    if (this.current === 'world') {
      if (this.world) this.world.refresh();
      return;
    }
    const slot = this.tabs.get(this.current);
    if (slot && slot.tab) slot.tab.refresh();
  }
}

/** No tool, upgrade or pet bought yet: before the first purchase only the tool can be the Best buy. */
/** The shop item of `kind` among the economy's reused views (read at once, never kept). */
function itemOfKind(items: readonly ShopItemView[], kind: BuyKind): ShopItemView | null {
  for (let i = 0; i < items.length; i++) if (items[i].kind === kind) return items[i];
  return null;
}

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

function focusEl(el: HTMLElement | null): void {
  if (!el || typeof el.focus !== 'function') return;
  try {
    el.focus({ preventScroll: true });
  } catch {
    /* focus is best-effort */
  }
}
