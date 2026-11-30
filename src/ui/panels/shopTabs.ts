/**
 * Lane D. Hub tabs: Tools and Upgrades (SPEC §4 "Upgrades", §13 Pickaxe highlight).
 * Data: ctx.economy.shopItems() (reused views; read immediately, never kept) and economy.buy().
 *
 * Phase 1 "Feel" (Lane U, ROADMAP opportunity 4):
 *  - Best buy: the hub picks one card (economy/advice.ts bestBuy) and calls setBest(); that card
 *    gets a "Best buy" ribbon and a soft green glow. The FTUE "Start here!" Pickaxe highlight wins
 *    over it on the Tools card.
 *  - Progressive disclosure: an upgrade card shows only once it is relevant (logic/disclosure.ts).
 *    Hidden cards keep their DOM (every shop-buy-<kind> hook exists from the start). A card that
 *    appears for the first time this session carries a "New" tag until the hub closes.
 */
import type { ShopItemView } from '../../core/contracts';
import { UPGRADE_KINDS, type UpgradeKind } from '../../core/ids';
import { Flag, NumSlot, Replay, TextSlot, Vis, add, button, h, icon, testid } from '../dom';
import {
  ICON_BACKPACK, ICON_BEAM, ICON_CLOVER, ICON_COIN, ICON_LAMP, ICON_LIFT, ICON_MOON, ICON_PAW, ICON_PICK, ICON_SNOW,
} from '../icons';
import { t } from '../i18n';
import { groupInt } from '../logic/core';
import { upgradeRelevant } from '../logic/disclosure';
import { fmtCoins, type Kit } from '../kit';
import type { HubTab } from '../hub';

export function fmtStat(v: number): string {
  if (!Number.isFinite(v)) return '0';
  if (Math.abs(v) >= 1000) return fmtCoins(v);
  const r = Math.round(v * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
}

/** Cost button: coin icon + cost; is-poor when unaffordable; MAX / locked states. */
export class CostButton {
  readonly btn: HTMLButtonElement;
  private readonly txt: TextSlot;
  private readonly coin: HTMLElement;
  private readonly poor: Flag;
  private lastCost = -1;
  private lastMode = '';
  private itemName = '';
  private costText = '';
  constructor(kit: Kit, id: string | null, onPress: () => void, cls = 'dh-btn--primary') {
    const doc = kit.doc;
    this.btn = button(doc, cls, null, onPress, kit.unlock);
    if (id) testid(this.btn, id);
    this.coin = icon(doc, ICON_COIN);
    const s = h(doc, 'span');
    add(this.btn, this.coin, s);
    this.txt = new TextSlot(s);
    this.poor = new Flag(this.btn, 'is-poor');
  }
  set(mode: 'buy' | 'max' | 'locked', cost: number, affordable: boolean, lockedText = ''): void {
    if (mode !== this.lastMode || (mode === 'buy' && cost !== this.lastCost)) {
      this.lastMode = mode;
      this.lastCost = cost;
      this.coin.classList.toggle('dh-gone', mode !== 'buy');
      this.costText = mode === 'buy' ? fmtCoins(cost) : mode === 'max' ? t('shop.max') : lockedText || t('shop.locked');
      this.txt.set(this.costText);
      this.btn.disabled = mode !== 'buy';
      this.applyLabel();
    }
    this.poor.set(mode === 'buy' && !affordable);
  }
  /** Item name for the accessible label ("Pickaxe: 6"), so buttons don't all read as a price. */
  setName(name: string): void {
    if (name === this.itemName) return;
    this.itemName = name;
    this.applyLabel();
  }
  /**
   * The card's visible tags ("Best buy", "New") in the accessible label too, so a keyboard or
   * screen-reader user tabbing through the buttons hears them (web-design-guidelines review).
   */
  setTags(best: boolean, fresh: boolean): void {
    const tags = (best ? ', ' + t('shop.bestBuy') : '') + (fresh ? ', ' + t('shop.new') : '');
    if (tags === this.tags) return;
    this.tags = tags;
    this.applyLabel();
  }
  private tags = '';
  private applyLabel(): void {
    if (this.itemName) this.btn.setAttribute('aria-label', this.itemName + ': ' + this.costText + this.tags);
  }
}

function itemOf(items: readonly ShopItemView[], kind: ShopItemView['kind']): ShopItemView | null {
  for (let i = 0; i < items.length; i++) if (items[i].kind === kind) return items[i];
  return null;
}

// ---------------------------------------------------------------------------------------------

export class ToolsTab implements HubTab {
  readonly root: HTMLElement;
  readonly hero: HTMLElement;
  private readonly ribbon: Vis;
  private readonly ribbonTxt: TextSlot;
  private readonly ribbonBest: Flag;
  private readonly heroGlow: Flag;
  private readonly heroBest: Flag;
  /** The hub's advice: the next tool step is the best buy. */
  private best = false;
  private readonly kicker: TextSlot;
  private readonly name: TextSlot;
  private readonly stat: TextSlot;
  private readonly buy: CostButton;
  private readonly buyVis: Vis;
  private readonly heroBump: Replay;
  private readonly yours: TextSlot;
  private readonly rungs: { have: Flag; now: Flag }[] = [];
  private sig = '';
  private lastTier = -1;
  private lastLevel = -1;

  constructor(
    private readonly kit: Kit,
    private readonly hinted: () => boolean,
    private readonly onBought: () => void,
  ) {
    const doc = kit.doc;
    this.root = h(doc, 'div');
    this.hero = h(doc, 'div', 'dh-hero');
    this.hero.style.setProperty('position', 'relative');
    const ribbon = h(doc, 'span', 'dh-hero__ribbon', t('tools.startHere'));
    const ic = h(doc, 'div', 'dh-hero__icon');
    ic.appendChild(icon(doc, ICON_PICK));
    const kicker = h(doc, 'div', 'dh-card__kicker');
    kicker.style.setProperty('color', 'var(--accent)');
    const name = h(doc, 'div', 'dh-hero__name');
    const stat = h(doc, 'div', 'dh-hero__stat');
    this.buy = new CostButton(kit, 'shop-buy-tool', () => this.purchase());
    add(this.hero, ribbon, ic, kicker, name, stat, this.buy.btn);
    const yours = h(doc, 'div', 'dh-sub');
    const ladderHead = h(doc, 'div', 'dh-h2', t('tools.ladder'));
    ladderHead.style.setProperty('margin-top', '.6em');
    const ladder = h(doc, 'div', 'dh-ladder');
    for (const tier of kit.ctx.balance.tools.tiers) {
      const r = h(doc, 'span', 'dh-rung', t('tool.' + tier.id));
      ladder.appendChild(r);
      this.rungs.push({ have: new Flag(r, 'is-have'), now: new Flag(r, 'is-now') });
    }
    add(this.root, this.hero, yours, ladderHead, ladder);
    this.ribbon = new Vis(ribbon);
    this.ribbon.set(false);
    this.ribbonTxt = new TextSlot(ribbon);
    this.ribbonBest = new Flag(ribbon, 'is-best');
    this.heroGlow = new Flag(this.hero, 'is-hint');
    this.heroBest = new Flag(this.hero, 'is-best');
    this.kicker = new TextSlot(kicker);
    this.name = new TextSlot(name);
    this.stat = new TextSlot(stat);
    this.buyVis = new Vis(this.buy.btn);
    this.heroBump = new Replay(this.hero, 'dh-bump');
    this.yours = new TextSlot(yours);
  }

  private purchase(): void {
    const ctx = this.kit.ctx;
    const before = ctx.state.tool.tier * 100 + ctx.state.tool.level;
    const items = ctx.economy.shopItems();
    const v = itemOf(items, 'tool');
    const nameKey = v ? v.nameKey : '';
    const level = v ? v.level : 0;
    if (ctx.economy.buy('tool')) {
      this.heroBump.play();
      this.onBought();
      // A level step names the step ("Pickaxe +1!"), not the tool you already own (QA R2-37).
      if (ctx.state.tool.tier * 100 + ctx.state.tool.level !== before && nameKey) {
        if (level > 0) this.kit.toast('toast.boughtLevel', { item: t(nameKey), level }, 'good');
        else this.kit.toast('toast.bought', { item: t(nameKey) }, 'good');
      }
    } else this.kit.toast('toast.notEnoughCoins', undefined, 'warn');
    this.sig = '';
    this.refresh();
  }

  /** The hub's Best buy advice (economy/advice.ts) points at the next tool step, or not. */
  setBest(on: boolean): void {
    this.best = on;
    this.applyMark();
  }

  get isBest(): boolean {
    return this.best && !this.hinted();
  }

  /** "Start here!" (FTUE, yellow pulse) wins over "Best buy" (green glow); one ribbon either way. */
  private applyMark(): void {
    const hint = this.hinted();
    const best = this.best && !hint;
    this.ribbon.set(hint || best);
    this.ribbonTxt.set(hint ? t('tools.startHere') : t('shop.bestBuy'));
    this.ribbonBest.set(best);
    this.heroGlow.set(hint);
    this.heroBest.set(best);
    this.buy.setTags(best, false);
  }

  refresh(): void {
    const ctx = this.kit.ctx;
    const v = itemOf(ctx.economy.shopItems(), 'tool');
    this.applyMark();
    if (v) {
      const sig = v.nameKey + '|' + v.level + '|' + v.maxed + '|' + v.current + '|' + v.next;
      if (sig !== this.sig) {
        this.sig = sig;
        if (v.maxed) {
          this.kicker.set(t('tools.yours'));
          this.name.set(t(v.nameKey) + (v.level > 0 ? ' +' + v.level : ''));
          this.stat.set(t('tools.maxed'));
        } else {
          this.kicker.set(v.level === 0 ? t('tools.nextTier') : t('tools.nextLevel'));
          this.name.set(v.level > 0 ? t('tools.level', { name: t(v.nameKey), level: v.level }) : t(v.nameKey));
          this.buy.setName(v.level > 0 ? t('tools.level', { name: t(v.nameKey), level: v.level }) : t(v.nameKey));
          this.stat.set(t('tools.power', { cur: fmtStat(v.current), next: fmtStat(v.next) }));
        }
      }
      this.buyVis.set(!v.maxed);
      this.buy.set(v.maxed ? 'max' : 'buy', v.cost, v.affordable);
    }
    const tool = ctx.state.tool;
    if (tool.tier !== this.lastTier || tool.level !== this.lastLevel) {
      this.lastTier = tool.tier;
      this.lastLevel = tool.level;
      const tiers = ctx.balance.tools.tiers;
      const cur = tiers[Math.max(0, Math.min(tiers.length - 1, tool.tier))];
      const nm = tool.level > 0 ? t('tools.level', { name: t('tool.' + cur.id), level: tool.level }) : t('tool.' + cur.id);
      this.yours.set(t('tools.yours') + ': ' + nm);
      for (let i = 0; i < this.rungs.length; i++) {
        this.rungs[i].have.set(i < tool.tier);
        this.rungs[i].now.set(i === tool.tier);
      }
    }
  }
}

// ---------------------------------------------------------------------------------------------

const UPGRADE_ICON: Record<UpgradeKind, string> = {
  backpack: ICON_BACKPACK,
  liftSpeed: ICON_LIFT,
  lamp: ICON_LAMP,
  luck: ICON_CLOVER,
  supports: ICON_BEAM,
  cooling: ICON_SNOW,
  nightShift: ICON_MOON,
  petSlots: ICON_PAW,
};

interface UpRow {
  kind: UpgradeKind;
  tile: HTMLElement;
  level: TextSlot;
  value: TextSlot;
  locked: Flag;
  btn: CostButton;
  bump: Replay;
  sig: string;
  /** Hidden until relevant (logic/disclosure.ts). */
  gone: Flag;
  /** "Best buy" ribbon and glow. */
  best: Flag;
  ribbon: Vis;
  /** "New" tag: first appearance this session, until the hub closes. */
  fresh: Vis;
}

export class UpgradesTab implements HubTab {
  readonly root: HTMLElement;
  private readonly rows: UpRow[] = [];
  /** Cards that have been relevant at some point this session (the "New" baseline). */
  private readonly known = new Set<UpgradeKind>();
  /** Cards tagged "New" during this hub visit. */
  private readonly fresh = new Set<UpgradeKind>();
  private bestKind: UpgradeKind | null = null;
  private readonly moreVis: Vis;

  constructor(private readonly kit: Kit) {
    const doc = kit.doc;
    this.root = h(doc, 'div', 'dh-grid');
    const st = kit.ctx.state;
    for (const kind of UPGRADE_KINDS) {
      const tile = h(doc, 'div', 'dh-tile');
      const ic = h(doc, 'div', 'dh-tile__icon');
      ic.appendChild(icon(doc, UPGRADE_ICON[kind]));
      const name = h(doc, 'div', 'dh-tile__name', t('upgrade.' + kind));
      const lvl = h(doc, 'small');
      name.appendChild(lvl);
      const desc = h(doc, 'div', 'dh-tile__desc', t('upgrade.' + kind + '.desc'));
      const val = h(doc, 'div', 'dh-tile__val');
      const btn = new CostButton(kit, 'shop-buy-' + kind, () => this.purchase(kind));
      btn.setName(t('upgrade.' + kind));
      const ribbon = h(doc, 'span', 'dh-tile__ribbon', t('shop.bestBuy'));
      const fresh = h(doc, 'span', 'dh-tile__new', t('shop.new'));
      // The tags come first in the tile (read before the button); they are absolutely placed.
      add(tile, ribbon, fresh, ic, name, btn.btn, desc, val);
      this.root.appendChild(tile);
      const row: UpRow = {
        kind,
        tile,
        level: new TextSlot(lvl),
        value: new TextSlot(val),
        locked: new Flag(tile, 'is-locked'),
        btn,
        bump: new Replay(tile, 'dh-bump'),
        sig: '',
        gone: new Flag(tile, 'dh-gone'),
        best: new Flag(tile, 'is-best'),
        ribbon: new Vis(ribbon),
        fresh: new Vis(fresh),
      };
      row.ribbon.set(false);
      row.fresh.set(false);
      // The session's baseline (ui.init, after the save loaded): cards relevant now are not "New".
      const relevant = upgradeRelevant(kind, st);
      if (relevant) this.known.add(kind);
      row.gone.set(!relevant);
      this.rows.push(row);
    }
    // While some cards wait, one quiet line says more will come (so the shop never looks finished).
    const more = h(doc, 'div', 'dh-more', t('shop.moreSoon'));
    this.root.appendChild(more);
    this.moreVis = new Vis(more);
    this.moreVis.set(false);
  }

  /** The hub's Best buy advice: this upgrade (or none) wears the ribbon. */
  setBest(kind: UpgradeKind | null): void {
    this.bestKind = kind;
    for (const row of this.rows) {
      row.best.set(row.kind === kind);
      row.ribbon.set(row.kind === kind);
      row.btn.setTags(row.kind === kind, this.fresh.has(row.kind));
    }
  }

  get best(): UpgradeKind | null {
    return this.bestKind;
  }

  /** The hub closed: this visit's "New" tags are spent. */
  onHubClose(): void {
    this.fresh.clear();
    for (const row of this.rows) {
      row.fresh.set(false);
      row.btn.setTags(row.kind === this.bestKind, false);
    }
  }

  private purchase(kind: UpgradeKind): void {
    const ctx = this.kit.ctx;
    const row = this.rows.find((r) => r.kind === kind);
    if (ctx.economy.buy(kind)) {
      if (row) {
        row.bump.play();
        row.sig = '';
      }
    } else this.kit.toast('toast.notEnoughCoins', undefined, 'warn');
    this.refresh();
  }

  refresh(): void {
    const ctx = this.kit.ctx;
    const st = ctx.state;
    const items = ctx.economy.shopItems();
    let hidden = 0;
    for (const row of this.rows) {
      const relevant = upgradeRelevant(row.kind, st);
      row.gone.set(!relevant);
      if (!relevant) {
        hidden++;
        continue;
      }
      if (!this.known.has(row.kind)) {
        this.known.add(row.kind);
        this.fresh.add(row.kind);
      }
      row.fresh.set(this.fresh.has(row.kind));
      row.btn.setTags(row.kind === this.bestKind, this.fresh.has(row.kind));
      const v = itemOf(items, row.kind);
      if (!v) continue;
      const sig = v.level + '|' + v.maxed + '|' + v.locked + '|' + v.current + '|' + v.next;
      if (sig !== row.sig) {
        row.sig = sig;
        row.level.set(t('shop.level', { level: v.level }));
        const unit = 'shop.unit.' + row.kind;
        row.value.set(
          v.maxed || v.locked
            ? t(unit, { v: fmtStat(v.current) })
            : t('shop.change', { cur: fmtStat(v.current), next: t(unit, { v: fmtStat(v.next) }) }),
        );
      }
      row.locked.set(v.locked);
      const lockDepth = row.kind === 'cooling' ? ctx.balance.upgrades.cooling.unlockDepth : 0;
      row.btn.set(v.maxed ? 'max' : v.locked ? 'locked' : 'buy', v.cost, v.affordable, lockDepth > 0 ? t('shop.lockedAt', { depth: groupInt(lockDepth) }) : '');
    }
    this.moreVis.set(hidden > 0);
  }
}

