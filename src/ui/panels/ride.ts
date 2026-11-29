/**
 * Lane D / Lane A (Phase 4 round 2). Lift ride overlay (SPEC §5, §16 placement 2): progress, depth
 * counting, and a rewarded "Skip ride" (data-ad="skipRide") only when ads.rewardedVisible('skipRide')
 * and the ride is longer than 6 s, with a same-size decline twin "Enjoy the view"
 * (data-ad-alt="skipRide"). The skip happens only inside the reward callback, and reports "nothing
 * granted" when no ride is running any more (a late adFinished, QA R2-26).
 *
 * Rides never pause the simulation (the ride, rivals, events and the Inspector keep going; the
 * player has no control during a ride, SPEC §5). While the rewarded Skip is on screen, the SDK is
 * told gameplay is stopped through an SDK-only hold (gameplay.sdkHold('ride'), QA R2-05: no rewarded
 * button on an active gameplay screen), and gameplayStart goes out when the offer ends: the ride
 * ends, the skip is used, the player declines, or the offer is hidden. The gate keeps the pairing.
 * When an ad blocker hides the Skip on a ride over 6 s, a short notice says so (QA R2-25,
 * CrazyGames: show a notice on functions blocked because of the ad blocker).
 */
import { Flag, NumSlot, TextSlot, VarSlot, Vis, add, button, h, icon, testid } from '../dom';
import { ICON_DOWN, ICON_UP, ICON_VIDEO } from '../icons';
import { t } from '../i18n';
import { groupInt, newPair, pairState } from '../logic/core';
import type { Kit } from '../kit';

/** SDK-only hold reason while the rewarded Skip is offered. */
export const RIDE_HOLD = 'ride';

export class RideOverlay {
  readonly el: HTMLElement;
  private readonly vis: Vis;
  private readonly label: TextSlot;
  private readonly depth: NumSlot;
  private readonly prog: VarSlot;
  private readonly adVis: Vis;
  private readonly altVis: Vis;
  private readonly pairVis: Vis;
  private readonly noticeVis: Vis;
  /** dh-gone on the up / down arrow (written only when the direction flips). */
  private readonly upGone: Flag;
  private readonly downGone: Flag;
  private declined = false;
  private readonly pair = newPair();
  /** gameplay.sdkHold(RIDE_HOLD) is held. */
  private holding = false;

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
      this.setHold(false);
    }, kit.unlock);
    alt.setAttribute('data-ad-alt', 'skipRide');
    add(pairEl, ad, alt);
    const notice = testid(h(doc, 'div', 'dh-notice', t('ads.rideAdblockNotice')), 'ride-notice');
    notice.setAttribute('role', 'status'); // announced when it appears mid-ride
    add(this.el, top, bar, pairEl, notice);
    this.vis = new Vis(this.el);
    this.vis.set(false);
    this.label = new TextSlot(lbl);
    this.depth = new NumSlot(dep, (n) => t('unit.m', { n: groupInt(n) }));
    this.prog = new VarSlot(bar, '--rp');
    this.adVis = new Vis(ad);
    this.altVis = new Vis(alt);
    this.pairVis = new Vis(pairEl);
    this.noticeVis = new Vis(notice);
    this.noticeVis.set(false);
  }

  /** New ride: the decline only lasts for one ride. */
  onRideStart(): void {
    this.declined = false;
  }

  /** The SDK-only hold is held right now (tests). */
  get sdkHeld(): boolean {
    return this.holding;
  }

  private setHold(on: boolean): void {
    if (on === this.holding) return;
    this.holding = on;
    const gp = this.kit.ctx.gameplay;
    if (on) {
      if (gp.sdkHold) gp.sdkHold(RIDE_HOLD);
    } else if (gp.sdkRelease) gp.sdkRelease(RIDE_HOLD);
  }

  private skip(): void {
    const ctx = this.kit.ctx;
    if (ctx.player.lift.state === 'none') return;
    ctx.ads.requestRewarded('skipRide', () => {
      // A late adFinished after the ride already ended grants nothing (QA R2-26).
      if (ctx.player.lift.state === 'none') return false;
      ctx.player.skipRide();
      this.kit.reward('skipRide');
      return true;
    });
  }

  update10(): void {
    const ctx = this.kit.ctx;
    const lift = ctx.player.lift;
    const on = lift.state !== 'none';
    this.vis.set(on);
    if (!on) {
      this.setHold(false);
      this.noticeVis.set(false);
      return;
    }
    const up = lift.state === 'up';
    this.upGone.set(!up);
    this.downGone.set(up);
    this.label.set(up ? t('ride.up') : t('ride.down'));
    this.depth.set(Math.floor(ctx.player.depth()));
    this.prog.set(Math.round(Math.max(0, Math.min(1, lift.t)) * 100) / 100);
    const long = lift.durationS > ctx.balance.lift.skipRideMinS && lift.remainingS > 1.5;
    const open = !this.declined && !ctx.ads.busy && long;
    pairState(ctx.ads, 'skipRide', open, this.pair);
    this.adVis.set(this.pair.ad);
    this.altVis.set(this.pair.alt);
    this.pairVis.set(this.pair.ad || this.pair.alt);
    // The SDK hears "stopped" exactly while the rewarded Skip is on screen (QA R2-05).
    this.setHold(this.pair.ad);
    // Skip hidden because of an ad blocker on a ride that would offer it: say so (QA R2-25).
    this.noticeVis.set(long && !this.pair.ad && ctx.ads.hiddenReason === 'adblock');
  }
}
