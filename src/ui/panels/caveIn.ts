/**
 * Lane D. Cave-in panel (SPEC §6, §16 placement 3): full panel on 'cavein' {guard:false}. Shows
 * the backpack's value and three options, all the same size and style:
 *   [▶ Watch ad: keep backpack]  only while ads.rewardedVisible('keepBackpack'); reward -> resolveCaveIn('ad')
 *   [Pay X: keep backpack]       always visible (dimmed when unaffordable; tapping explains why)
 *   [Let it go]                  resolveCaveIn('none')
 * The panel closes on 'cavein:resolved'. Esc does not dismiss it (a choice is required).
 */
import { Flag, TextSlot, Vis, add, button, h, icon, testid } from '../dom';
import { ICON_BACKPACK, ICON_COIN, ICON_VIDEO } from '../icons';
import { t } from '../i18n';
import { newPair, pairState } from '../logic/core';
import { fmtCoins, type Kit } from '../kit';

export class CaveInPanel {
  readonly el: HTMLElement;
  private readonly vis: Vis;
  private readonly value: TextSlot;
  private readonly payTxt: TextSlot;
  private readonly payPoor: Flag;
  private readonly adVis: Vis;
  private readonly notice: Vis;
  private readonly pair = newPair();
  private lastCost = -1;

  constructor(private readonly kit: Kit) {
    const doc = kit.doc;
    this.el = h(doc, 'div', 'dh-modal dh-off');
    const sheet = testid(h(doc, 'div', 'dh-sheet dh-cavein'), 'cavein-panel');
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-modal', 'true');
    sheet.setAttribute('aria-label', t('cavein.title'));
    const title = h(doc, 'h2', 'dh-h1', t('cavein.title'));
    const body = h(doc, 'div', 'dh-sub', t('cavein.body'));
    const val = h(doc, 'div', 'dh-cavein__value');
    const valTxt = h(doc, 'span');
    add(val, icon(doc, ICON_BACKPACK), valTxt);
    const opts = h(doc, 'div', 'dh-cavein__opts');
    const ad = button(doc, '', null, () => this.watch(), kit.unlock);
    testid(ad, 'cavein-ad');
    ad.setAttribute('data-ad', 'keepBackpack');
    add(ad, icon(doc, ICON_VIDEO), h(doc, 'span', undefined, t('cavein.ad')));
    const pay = button(doc, '', null, () => kit.ctx.hazard.resolveCaveIn('coins'), kit.unlock);
    testid(pay, 'cavein-pay');
    pay.setAttribute('data-ad-alt', 'keepBackpack');
    const payTxt = h(doc, 'span');
    add(pay, icon(doc, ICON_COIN), payTxt);
    const letgo = button(doc, '', t('cavein.letgo'), () => kit.ctx.hazard.resolveCaveIn('none'), kit.unlock);
    testid(letgo, 'cavein-letgo');
    add(opts, ad, pay, letgo);
    const notice = h(doc, 'div', 'dh-notice', t('ads.hiddenNotice'));
    const safe = h(doc, 'div', 'dh-notice', t('cavein.safe'));
    add(sheet, title, body, val, notice, opts, safe);
    this.el.appendChild(sheet);
    this.vis = new Vis(this.el);
    this.vis.set(false);
    this.value = new TextSlot(valTxt);
    this.payTxt = new TextSlot(payTxt);
    this.payPoor = new Flag(pay, 'is-poor');
    this.adVis = new Vis(ad);
    this.notice = new Vis(notice);
  }

  private watch(): void {
    const ctx = this.kit.ctx;
    ctx.ads.requestRewarded('keepBackpack', () => {
      ctx.hazard.resolveCaveIn('ad');
      this.kit.reward('keepBackpack');
    });
  }

  open(backpackValue: number): void {
    this.value.set(t('cavein.value', { value: fmtCoins(backpackValue) }));
    this.lastCost = -1;
    this.vis.set(true);
    this.update10();
  }

  close(): void {
    this.vis.set(false);
  }

  update10(): void {
    const ctx = this.kit.ctx;
    const cost = ctx.hazard.keepCost();
    if (cost !== this.lastCost) {
      this.lastCost = cost;
      this.payTxt.set(t('cavein.pay', { cost: fmtCoins(cost) }));
    }
    this.payPoor.set(ctx.state.coins < cost);
    pairState(ctx.ads, 'keepBackpack', true, this.pair);
    this.adVis.set(this.pair.ad && !ctx.ads.busy);
    this.notice.set(this.pair.notice);
  }
}
