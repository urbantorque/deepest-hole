/**
 * Lane D. Lift ride overlay (SPEC §5, §16 placement 2): progress, depth counting, and a rewarded
 * "Skip ride" (data-ad="skipRide") only when ads.rewardedVisible('skipRide') and the ride is
 * longer than 6 s, with a same-size decline twin "Enjoy the view" (data-ad-alt="skipRide").
 * The skip happens only inside the reward callback.
 */
import { Flag, NumSlot, TextSlot, VarSlot, Vis, add, button, h, icon, testid } from '../dom';
import { ICON_DOWN, ICON_UP, ICON_VIDEO } from '../icons';
import { t } from '../i18n';
import { groupInt, newPair, pairState } from '../logic/core';
import type { Kit } from '../kit';

export class RideOverlay {
  readonly el: HTMLElement;
  private readonly vis: Vis;
  private readonly label: TextSlot;
  private readonly depth: NumSlot;
  private readonly prog: VarSlot;
  private readonly adVis: Vis;
  private readonly altVis: Vis;
  private readonly pairVis: Vis;
  /** dh-gone on the up / down arrow (written only when the direction flips). */
  private readonly upGone: Flag;
  private readonly downGone: Flag;
  private declined = false;
  private readonly pair = newPair();

  constructor(private readonly kit: Kit) {
    const doc = kit.doc;
    this.el = testid(h(doc, 'div', 'dh-ride dh-plaque dh-off'), 'ride-overlay');
    const top = h(doc, 'div', 'dh-ride__top');
    const lbl = h(doc, 'span');
    const upIco = icon(doc, ICON_UP);
    const downIco = icon(doc, ICON_DOWN);
    this.upGone = new Flag(upIco, 'dh-gone');
    this.downGone = new Flag(downIco, 'dh-gone');
    const lblWrap = h(doc, 'span');
    add(lblWrap, upIco, downIco, lbl);
    lblWrap.style.setProperty('display', 'inline-flex');
    lblWrap.style.setProperty('align-items', 'center');
    lblWrap.style.setProperty('gap', '.3em');
    const dep = h(doc, 'span', 'dh-ride__depth');
    add(top, lblWrap, dep);
    const bar = h(doc, 'div', 'dh-ride__bar');
    bar.appendChild(h(doc, 'i'));
    const pairEl = h(doc, 'div', 'dh-pair');
    const ad = button(doc, '', null, () => this.skip(), kit.unlock);
    ad.setAttribute('data-ad', 'skipRide');
    add(ad, icon(doc, ICON_VIDEO), h(doc, 'span', undefined, t('ride.skip')));
    const alt = button(doc, '', t('ride.enjoy'), () => {
      this.declined = true;
    }, kit.unlock);
    alt.setAttribute('data-ad-alt', 'skipRide');
    add(pairEl, ad, alt);
    add(this.el, top, bar, pairEl);
    this.vis = new Vis(this.el);
    this.vis.set(false);
    this.label = new TextSlot(lbl);
    this.depth = new NumSlot(dep, (n) => t('unit.m', { n: groupInt(n) }));
    this.prog = new VarSlot(bar, '--rp');
    this.adVis = new Vis(ad);
    this.altVis = new Vis(alt);
    this.pairVis = new Vis(pairEl);
  }

  /** New ride: the decline only lasts for one ride. */
  onRideStart(): void {
    this.declined = false;
  }

  private skip(): void {
    const ctx = this.kit.ctx;
    if (ctx.player.lift.state === 'none') return;
    ctx.ads.requestRewarded('skipRide', () => {
      ctx.player.skipRide();
      this.kit.reward('skipRide');
    });
  }

  update10(): void {
    const ctx = this.kit.ctx;
    const lift = ctx.player.lift;
    const on = lift.state !== 'none';
    this.vis.set(on);
    if (!on) return;
    const up = lift.state === 'up';
    this.upGone.set(!up);
    this.downGone.set(up);
    this.label.set(up ? t('ride.up') : t('ride.down'));
    this.depth.set(Math.floor(ctx.player.depth()));
    this.prog.set(Math.round(Math.max(0, Math.min(1, lift.t)) * 100) / 100);
    const open = !this.declined && !ctx.ads.busy && lift.durationS > ctx.balance.lift.skipRideMinS && lift.remainingS > 1.5;
    pairState(ctx.ads, 'skipRide', open, this.pair);
    this.adVis.set(this.pair.ad);
    this.altVis.set(this.pair.alt);
    this.pairVis.set(this.pair.ad || this.pair.alt);
  }
}
