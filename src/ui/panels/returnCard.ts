/**
 * Lane D. Return card (SPEC §7, §16 placement 4): non-blocking slide-in on 'offline:earnings'.
 * "Your pets mined 12.4K coins while you were away." (+ "Mole Patrol and Rock Bottom passed you
 * while you were away." when crews passed you: up to 3 names, 'return.and' joins the last two).
 * [Collect] (data-ad-alt) and [▶ Watch ad: x2] (data-ad) of identical size and style;
 * auto-collects after 15 s or on the first dig.
 * Payout: emits 'offline:collected' (the economy adds the coins); if the coin total did not move,
 * we add them ourselves so the payout can never be lost or doubled.
 */
import { Flag, TextSlot, VarSlot, Vis, add, button, h, icon, testid } from '../dom';
import { ICON_COIN, ICON_PAW, ICON_VIDEO } from '../icons';
import { t } from '../i18n';
import { ReturnCardLogic, joinNames, newPair, pairState } from '../logic/core';
import { displayName, fmtCoins, type Kit } from '../kit';

export class ReturnCard {
  readonly el: HTMLElement;
  readonly logic: ReturnCardLogic;
  private readonly vis: Vis;
  private readonly title: TextSlot;
  private readonly titleVis: Vis;
  private readonly passed: TextSlot;
  private readonly passedVis: Vis;
  private readonly timer: VarSlot;
  private readonly notice: Vis;
  private readonly noticeTxt: TextSlot;
  private readonly adVis: Vis;
  private readonly collectLabel: TextSlot;
  private readonly pair = newPair();
  private readonly pairEl: HTMLElement;
  private readonly single: Flag;
  /** Seconds until the collected card (sliding out) is parked out of the cards column layout. */
  private parkIn = 0;

  constructor(
    private readonly kit: Kit,
    private readonly onCollected: (coins: number, from: HTMLElement) => void,
  ) {
    const doc = kit.doc;
    this.logic = new ReturnCardLogic(kit.ctx.balance.offline.returnCardAutoCollectS);
    this.el = testid(h(doc, 'div', 'dh-return dh-off'), 'return-card');
    // Non-blocking card: a polite status region, not a dialog.
    this.el.setAttribute('role', 'status');
    this.el.setAttribute('aria-live', 'polite');
    const title = h(doc, 'div', 'dh-return__title');
    const titleTxt = h(doc, 'span');
    add(title, icon(doc, ICON_PAW), titleTxt);
    const passed = h(doc, 'div', 'dh-return__passed');
    const timer = h(doc, 'div', 'dh-return__timer');
    timer.appendChild(h(doc, 'i'));
    const notice = testid(h(doc, 'div', 'dh-notice'), 'return-notice');
    this.pairEl = h(doc, 'div', 'dh-pair');
    const collect = button(doc, '', null, () => this.collect(false), kit.unlock);
    testid(collect, 'return-collect');
    collect.setAttribute('data-ad-alt', 'offlineDouble');
    const collectTxt = h(doc, 'span');
    add(collect, icon(doc, ICON_COIN), collectTxt);
    const dbl = button(doc, '', null, () => this.watch(), kit.unlock);
    testid(dbl, 'return-double');
    dbl.setAttribute('data-ad', 'offlineDouble');
    add(dbl, icon(doc, ICON_VIDEO), h(doc, 'span', undefined, t('return.double')));
    add(this.pairEl, collect, dbl);
    add(this.el, title, passed, notice, this.pairEl, timer);
    this.vis = new Vis(this.el);
    this.vis.set(false);
    this.el.classList.add('dh-park');
    this.title = new TextSlot(titleTxt);
    this.titleVis = new Vis(title);
    this.passed = new TextSlot(passed);
    this.passedVis = new Vis(passed);
    this.timer = new VarSlot(timer, '--rt');
    this.notice = new Vis(notice);
    this.noticeTxt = new TextSlot(notice);
    this.single = new Flag(this.pairEl, 'is-single');
    this.adVis = new Vis(dbl);
    this.collectLabel = new TextSlot(collectTxt);
  }

  open(coins: number, passedBy: readonly string[]): void {
    this.logic.open(coins, passedBy);
    const c = this.logic.coins;
    this.title.set(t('return.mined', { coins: fmtCoins(c) }));
    this.titleVis.set(c > 0);
    // Up to 3 crews by name; past that, 2 names and a count, so the sentence never claims to be the full list.
    const more = passedBy.length > 3 ? passedBy.length - 2 : 0;
    const shown: string[] = [];
    for (let i = 0; i < passedBy.length && i < (more ? 2 : 3); i++) shown.push(displayName(passedBy[i]));
    const names = more ? shown.join(', ') : joinNames(shown, andPair);
    this.passed.set(!names ? '' : more ? t('return.passedMore', { crews: names, n: more }) : t('return.passed', { crews: names }));
    this.passedVis.set(names.length > 0);
    this.collectLabel.set(c > 0 ? t('return.collect') : t('return.ok'));
    this.parkIn = 0;
    this.el.classList.remove('dh-park');
    this.vis.set(true);
    this.update10();
  }

  get active(): boolean {
    return this.logic.active;
  }

  private watch(): void {
    if (!this.logic.active) return;
    this.kit.ctx.ads.requestRewarded('offlineDouble', () => {
      if (this.collect(true)) this.kit.reward('offlineDouble');
    });
  }

  collect(doubled: boolean): boolean {
    const r = this.logic.collect(doubled);
    if (!r) return false;
    const ctx = this.kit.ctx;
    const before = ctx.state.coins;
    ctx.bus.emit('offline:collected', { coins: r.coins, doubled: r.doubled });
    if (r.coins > 0 && ctx.state.coins === before) ctx.economy.addCoins(r.coins, 'offline');
    if (r.coins > 0) this.onCollected(r.coins, this.el);
    this.vis.set(false);
    this.parkIn = 0.3; // after the slide-out
    return true;
  }

  /** The player started digging: auto-collect. */
  onDig(): void {
    if (this.logic.onDig()) this.collect(false);
  }

  update(dt: number): void {
    if (this.parkIn > 0) {
      this.parkIn -= dt;
      if (this.parkIn <= 0) this.el.classList.add('dh-park');
    }
    if (!this.logic.active) return;
    if (this.logic.update(dt, this.kit.ctx.ads.busy)) this.collect(false);
  }

  update10(): void {
    if (!this.logic.active) return;
    const ctx = this.kit.ctx;
    this.timer.set(Math.round((this.logic.timeLeft / this.logic.autoS) * 50) / 50);
    pairState(ctx.ads, 'offlineDouble', true, this.pair);
    const canDouble = this.pair.ad && this.logic.coins > 0 && !ctx.ads.busy;
    this.adVis.set(canDouble);
    this.single.set(!canDouble);
    const notice = this.pair.notice && this.logic.coins > 0;
    if (notice) this.noticeTxt.set(t(this.pair.noticeKey));
    this.notice.set(notice);
  }
}

/** "A and B" in en.ts word order (QA R1-29). */
function andPair(first: string, last: string): string {
  return t('return.and', { first, last });
}
