/**
 * Lane D. Cave-in panel (SPEC §6, §16 placement 3): full panel on 'cavein' {guard:false}. Shows
 * the backpack's value (coin icon beside the number, like every other coin amount: QA R1-40) and
 * three options, all the same size and style:
 *   [▶ Watch ad: keep backpack]  only while ads.rewardedVisible('keepBackpack'); reward -> resolveCaveIn('ad'),
 *                                or "nothing granted" if the panel already closed (the cave-in was
 *                                resolved before a late adFinished, QA R2-26)
 *   [Pay X: keep backpack]       always visible, same style as the ad option in every state (SPEC §16,
 *                                QA R1-08); when unaffordable, pressing it explains with a toast
 *   [Let it go]                  resolveCaveIn('none')
 * The panel closes on 'cavein:resolved'. Esc does not dismiss it (a choice is required).
 * When video rewards are off (an error, an ad blocker, Basic Launch), the ad option leaves the
 * layout (dh-gone, QA R3-19) instead of keeping an empty button-sized gap; the coin twin and
 * Let it go keep the same size either way (one grid row each).
 */
import { Flag, TextSlot, Vis, add, button, h, icon, testid } from '../dom';
import { ICON_BACKPACK, ICON_COIN, ICON_VIDEO } from '../icons';
import { t } from '../i18n';
import { newPair, pairState } from '../logic/core';
import { fmtCoins, type Kit } from '../kit';

/** Placeholder used to split 'cavein.value' around {value} (any word order keeps working). */
const VALUE_MARK = '\u0001';

export class CaveInPanel {
  readonly el: HTMLElement;
  private readonly vis: Vis;
  private readonly value: TextSlot;
  private readonly payTxt: TextSlot;
  private readonly adVis: Vis;
  /** dh-gone on the ad option while rewarded ads are not on offer (QA R3-19). */
  private readonly adGone: Flag;
  private readonly notice: Vis;
  private readonly noticeTxt: TextSlot;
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
    // "It's holding ore worth [coin]32 coins.": the sentence comes from en.ts, split at {value} once.
    const val = testid(h(doc, 'div', 'dh-cavein__value'), 'cavein-value');
    const tpl = t('cavein.value', { value: VALUE_MARK });
    const at = tpl.indexOf(VALUE_MARK);
    const line = h(doc, 'span', 'dh-cavein__line');
    const amt = h(doc, 'span', 'dh-cavein__amt');
    const num = h(doc, 'b');
    add(amt, icon(doc, ICON_COIN), num);
    add(line, h(doc, 'span', undefined, at >= 0 ? tpl.slice(0, at) : tpl), amt, h(doc, 'span', undefined, at >= 0 ? tpl.slice(at + 1) : ''));
    add(val, icon(doc, ICON_BACKPACK), line);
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
    const notice = testid(h(doc, 'div', 'dh-notice'), 'cavein-notice');
    const safe = h(doc, 'div', 'dh-notice', t('cavein.safe'));
    add(sheet, title, body, val, notice, opts, safe);
    this.el.appendChild(sheet);
    this.vis = new Vis(this.el);
    this.vis.set(false);
    this.value = new TextSlot(num);
    this.payTxt = new TextSlot(payTxt);
    this.adVis = new Vis(ad);
    this.adGone = new Flag(ad, 'dh-gone');
    this.notice = new Vis(notice);
    this.noticeTxt = new TextSlot(notice);
  }

  private watch(): void {
    const ctx = this.kit.ctx;
    ctx.ads.requestRewarded('keepBackpack', () => {
      // A late adFinished after the cave-in was already resolved grants nothing (QA R2-26). The
      // panel closes on 'cavein:resolved', so "still open" is "the cave-in is still waiting".
      if (!this.vis.on) return false;
      ctx.hazard.resolveCaveIn('ad');
      this.kit.reward('keepBackpack');
      return true;
    });
  }

  open(backpackValue: number): void {
    this.value.set(fmtCoins(backpackValue));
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
    pairState(ctx.ads, 'keepBackpack', true, this.pair);
    // Not on offer: out of the layout. While an ad is pending it is only hidden, under the spinner.
    this.adGone.set(!this.pair.ad && !ctx.ads.busy);
    this.adVis.set(this.pair.ad && !ctx.ads.busy);
    if (this.pair.notice) this.noticeTxt.set(t(this.pair.noticeKey));
    this.notice.set(this.pair.notice);
  }
}
