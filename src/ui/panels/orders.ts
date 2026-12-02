/**
 * Roadmap Phase 3, lane O. The Inspector's clipboard: the Work Orders view in the hub's pane
 * (ui/hub.ts opens it from the header's "Orders" button, so the tab bar keeps its six tabs).
 *
 * A cream sheet (the Inspector's paper, like his notes and certificates) with the three dailies
 * under "Today" and the weekly under "This week": each row is the order in his voice, a thin
 * progress bar with "2 / 3", reward chips (coins, egg token, "New stamp" for a design never
 * claimed), and on the right a Claim button once done, or a red "Signed" stamp once claimed. The
 * right column keeps its width in every state, so nothing moves under the pointer when a row
 * finishes or is claimed. Above the sheet: his portrait, the title and when new orders come
 * ("New orders in 5 h 12 min", "All signed off..." once the three dailies are claimed), and the
 * player's egg tokens. Below: the stamp count and where to spend tokens.
 *
 * Built once (four pooled rows); refresh() runs at the HUD rate while the view shows and writes
 * only what changed (TextSlot / NumSlot / Flag / VarSlot). Claim results are announced through a
 * persistent live region. No layout reads except the Claim button's rect inside its click (the
 * coins fly from it to the hub's coin pill).
 */
import type { OrderView } from '../../core/contracts';
import { ORDER_DAILY, ORDER_SLOTS } from '../../core/state';
import { daysLeftInWeek, msToNextDay } from '../../orders/calendar';
import { ORDER_DEFS } from '../../orders/defs';
import { Announcer, Flag, NumSlot, Replay, TextSlot, VarSlot, add, button, h, icon, testid } from '../dom';
import { ICON_COIN, PORTRAIT_INSPECTOR, eggIcon } from '../icons';
import { t } from '../i18n';
import { fmtCoins, type Kit } from '../kit';
import type { HubTab } from '../hub';

export interface OrdersPanelHooks {
  /** A claim paid out: coins fly from the Claim button to the hub's coin pill (rect read now, before the button hides). */
  onClaimed(from: HTMLElement, coins: number): void;
  /** The last of the day's three dailies was just claimed (the Inspector's strip line). */
  onAllDaily(): void;
}

interface Row {
  el: HTMLElement;
  text: TextSlot;
  /** The order's text as shown (for the Claim button's accessible label). */
  textStr: string;
  bar: VarSlot;
  count: TextSlot;
  coins: NumSlot;
  token: TextSlot;
  tokenGone: Flag;
  stampGone: Flag;
  claim: HTMLButtonElement;
  claimGone: Flag;
  signedGone: Flag;
  signedThump: Replay;
  done: Flag;
  claimed: Flag;
  lastDef: number;
  lastTarget: number;
  lastProg: number;
  lastTokens: number;
}

/** Minutes until local midnight as "5 h 12 min" / "12 min". */
export function fmtUntil(ms: number): string {
  const mins = Math.max(1, Math.ceil(ms / 60_000));
  const hh = Math.floor(mins / 60);
  const mm = mins % 60;
  return hh > 0 ? t('orders.time.hm', { h: hh, m: mm }) : t('orders.time.m', { m: mm });
}

export class OrdersPanel implements HubTab {
  readonly root: HTMLElement;
  private readonly rows: Row[] = [];
  private readonly title: HTMLElement;
  private readonly sub: TextSlot;
  private lastSubMin = -1;
  private lastAllSigned: boolean | null = null;
  private readonly weekTxt: TextSlot;
  private lastWeekLeft = -1;
  private readonly tokensGone: Flag;
  private readonly tokensNum: NumSlot;
  /** The tokens pill's text for screen readers (the visible number alone says nothing). */
  private readonly tokensSr: TextSlot;
  private readonly hintGone: Flag;
  private readonly stampsTxt: TextSlot;
  private lastStamps = -1;
  private readonly say: Announcer;

  constructor(
    private readonly kit: Kit,
    private readonly hooks: OrdersPanelHooks,
  ) {
    const doc = kit.doc;
    this.root = testid(h(doc, 'div', 'dh-orders'), 'orders-panel');

    // ---- head: portrait, title, when the next orders come, egg tokens ----
    const head = h(doc, 'div', 'dh-orders__head');
    const headTxt = h(doc, 'div', 'dh-orders__headtxt');
    this.title = h(doc, 'h3', 'dh-orders__title', t('orders.title'));
    this.title.setAttribute('tabindex', '-1');
    const sub = h(doc, 'div', 'dh-orders__sub');
    this.sub = new TextSlot(sub);
    add(headTxt, this.title, sub);
    const tokens = h(doc, 'div', 'dh-orders__tokens dh-num');
    const tokNum = h(doc, 'span');
    tokNum.setAttribute('aria-hidden', 'true');
    const tokSr = h(doc, 'span', 'dh-sr');
    add(tokens, icon(doc, eggIcon('dirt')), tokNum, tokSr);
    this.tokensNum = new NumSlot(tokNum, (n) => String(n));
    this.tokensSr = new TextSlot(tokSr);
    this.tokensGone = new Flag(tokens, 'dh-gone');
    this.tokensGone.set(true);
    add(head, icon(doc, PORTRAIT_INSPECTOR, 'dh-ico dh-orders__face'), headTxt, tokens);

    // ---- the sheet ----
    const sheet = h(doc, 'div', 'dh-orders__sheet');
    sheet.appendChild(h(doc, 'div', 'dh-orders__label', t('orders.today')));
    const weekLabel = h(doc, 'div', 'dh-orders__label');
    this.weekTxt = new TextSlot(weekLabel);
    for (let i = 0; i < ORDER_SLOTS; i++) {
      // The weekly (the last slot) sits under its own label.
      if (i === ORDER_SLOTS - 1) sheet.appendChild(weekLabel);
      const row = this.buildRow(i);
      sheet.appendChild(row.el);
      this.rows.push(row);
    }

    // ---- foot: stamps, where tokens go ----
    const foot = h(doc, 'div', 'dh-orders__foot');
    const stamps = h(doc, 'span');
    this.stampsTxt = new TextSlot(stamps);
    const hint = h(doc, 'span', 'dh-orders__hint', t('orders.tokensHint'));
    this.hintGone = new Flag(hint, 'dh-gone');
    this.hintGone.set(true);
    add(foot, stamps, hint);

    this.say = new Announcer(doc);
    add(this.root, head, sheet, foot, this.say.el);
  }

  private buildRow(slot: number): Row {
    const kit = this.kit;
    const doc = kit.doc;
    const el = testid(h(doc, 'div', 'dh-order'), 'order-' + slot);
    const box = h(doc, 'span', 'dh-order__box');
    box.setAttribute('aria-hidden', 'true');
    const body = h(doc, 'div', 'dh-order__body');
    const text = h(doc, 'div', 'dh-order__text');
    const meta = h(doc, 'div', 'dh-order__meta');
    const bar = h(doc, 'span', 'dh-order__bar');
    bar.setAttribute('aria-hidden', 'true');
    bar.appendChild(h(doc, 'i'));
    const count = h(doc, 'span', 'dh-order__count dh-num');
    const coinChip = h(doc, 'span', 'dh-rchip dh-num');
    const coinTxt = h(doc, 'span');
    add(coinChip, icon(doc, ICON_COIN), coinTxt);
    const tokChip = h(doc, 'span', 'dh-rchip dh-rchip--token');
    const tokTxt = h(doc, 'span');
    add(tokChip, icon(doc, eggIcon('dirt')), tokTxt);
    const stampChip = h(doc, 'span', 'dh-rchip dh-rchip--stamp', t('orders.reward.stamp'));
    add(meta, bar, count, coinChip, tokChip, stampChip);
    add(body, text, meta);

    const act = h(doc, 'div', 'dh-order__act');
    const claim = button(doc, 'dh-btn--primary dh-order__claim', t('orders.claim'), () => this.claim(slot), kit.unlock);
    testid(claim, 'order-claim-' + slot);
    const signed = h(doc, 'span', 'dh-order__signed', t('orders.signed'));
    add(act, claim, signed);
    add(el, box, body, act);

    const row: Row = {
      el,
      text: new TextSlot(text),
      textStr: '',
      bar: new VarSlot(bar, '--p'),
      count: new TextSlot(count),
      coins: new NumSlot(coinTxt, (v) => t('orders.reward.coins', { v: fmtCoins(v) })),
      token: new TextSlot(tokTxt),
      tokenGone: new Flag(tokChip, 'dh-gone'),
      stampGone: new Flag(stampChip, 'dh-gone'),
      claim,
      claimGone: new Flag(claim, 'dh-gone'),
      signedGone: new Flag(signed, 'dh-gone'),
      signedThump: new Replay(signed, 'dh-ordstamp'),
      done: new Flag(el, 'is-done'),
      claimed: new Flag(el, 'is-claimed'),
      lastDef: -2,
      lastTarget: -1,
      lastProg: -1,
      lastTokens: -1,
    };
    row.claimGone.set(true);
    row.signedGone.set(true);
    return row;
  }

  private claim(slot: number): void {
    const kit = this.kit;
    const ctx = kit.ctx;
    if (kit.busy?.() === true) return;
    const views = ctx.orders.list();
    const v = views[slot];
    if (!v || !v.done || v.claimed) return;
    const coins = v.reward.coins;
    const tokens = v.reward.eggTokens;
    const row = this.rows[slot];
    if (!ctx.orders.claim(slot)) {
      this.refresh();
      return;
    }
    // Coins fly from the button before refresh() hides it.
    this.hooks.onClaimed(row.claim, coins);
    row.signedThump.play();
    const c = fmtCoins(coins);
    this.say.say(
      tokens > 1 ? t('orders.claimedTokens', { coins: c, n: tokens }) : tokens === 1 ? t('orders.claimedToken', { coins: c }) : t('orders.claimed', { coins: c }),
    );
    this.refresh();
    // Keyboard focus: the next Claim button, else the title (the pressed button just went away).
    let next: HTMLButtonElement | null = null;
    const after = ctx.orders.list();
    for (let i = 0; i < after.length && !next; i++) if (after[i].done && !after[i].claimed) next = this.rows[i].claim;
    const target = next ?? this.title;
    try {
      target.focus({ preventScroll: true });
    } catch {
      /* focus is best-effort */
    }
    if (slot < ORDER_DAILY) {
      let all = true;
      for (let i = 0; i < ORDER_DAILY && i < after.length; i++) if (!after[i].claimed) all = false;
      if (all) this.hooks.onAllDaily();
    }
  }

  onShow(): void {
    this.lastSubMin = -1;
    this.lastWeekLeft = -1;
    // Only a fresh claim thumps: a re-shown stamp (display none -> block) would replay it.
    for (let i = 0; i < this.rows.length; i++) this.rows[i].signedThump.stop();
  }

  refresh(): void {
    const ctx = this.kit.ctx;
    const st = ctx.state;
    const views = ctx.orders.list();
    let allDaily = views.length > 0;
    for (let i = 0; i < this.rows.length; i++) {
      const v = views[i];
      if (!v) continue;
      this.refreshRow(this.rows[i], v);
      if (i < ORDER_DAILY && !v.claimed) allDaily = false;
    }
    // When the next orders come (minutes change at most once a minute: no string otherwise).
    const now = ctx.clock.now();
    const left = msToNextDay(now);
    const mins = Math.max(1, Math.ceil(left / 60_000));
    if (mins !== this.lastSubMin || allDaily !== this.lastAllSigned) {
      this.lastSubMin = mins;
      this.lastAllSigned = allDaily;
      const time = fmtUntil(left);
      this.sub.set(allDaily ? t('orders.allSigned', { time }) : t('orders.newIn', { time }));
    }
    const shift = (ctx.orders as { dayShift?: number }).dayShift ?? 0;
    const daysLeft = daysLeftInWeek(now, shift);
    if (daysLeft !== this.lastWeekLeft) {
      this.lastWeekLeft = daysLeft;
      this.weekTxt.set(t('orders.week') + ' · ' + (daysLeft <= 1 ? t('orders.weekLast') : t('orders.weekLeft', { n: daysLeft })));
    }
    const tokens = st.eggTokens > 0 ? st.eggTokens : 0;
    this.tokensGone.set(tokens <= 0);
    this.hintGone.set(tokens <= 0);
    if (tokens > 0 && this.tokensNum.set(tokens)) this.tokensSr.set(t('orders.tokens', { n: tokens }));
    let stamps = 0;
    for (let i = 0; i < ORDER_DEFS.length; i++) if (st.stamps[i]) stamps++;
    if (stamps !== this.lastStamps) {
      this.lastStamps = stamps;
      this.stampsTxt.set(t('orders.stamps', { n: stamps, total: ORDER_DEFS.length }));
    }
  }

  private refreshRow(r: Row, v: OrderView): void {
    if (v.def !== r.lastDef || v.target !== r.lastTarget) {
      r.lastDef = v.def;
      r.lastTarget = v.target;
      r.lastProg = -1;
      r.textStr = t(v.key, v.params);
      r.text.set(r.textStr);
      r.claim.setAttribute('aria-label', t('orders.claimAria', { text: r.textStr }));
    }
    const coinsTarget = ORDER_DEFS[v.def]?.key === 'sellCoins';
    const prog = Math.min(v.target, Math.floor(v.progress));
    if (prog !== r.lastProg) {
      r.lastProg = prog;
      r.count.set(
        coinsTarget ? t('orders.count', { n: fmtCoins(prog), target: fmtCoins(v.target) }) : t('orders.count', { n: prog, target: v.target }),
      );
    }
    r.bar.set(v.target > 0 ? Math.round(Math.min(1, v.progress / v.target) * 100) / 100 : 0);
    r.coins.set(v.reward.coins);
    const tok = v.reward.eggTokens;
    if (tok !== r.lastTokens) {
      r.lastTokens = tok;
      if (tok > 0) r.token.set(tok === 1 ? t('orders.reward.token') : t('orders.reward.tokens', { n: tok }));
    }
    r.tokenGone.set(tok <= 0);
    r.stampGone.set(!v.reward.stamp || v.claimed);
    r.done.set(v.done && !v.claimed);
    r.claimed.set(v.claimed);
    r.claimGone.set(!v.done || v.claimed);
    r.signedGone.set(!v.claimed);
  }
}
