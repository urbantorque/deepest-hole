/**
 * Lane D / Lane A (Phase 4 round 2). Lift ride overlay (SPEC §5, §16 placement 2): progress, depth
 * counting, and a rewarded "Skip ride" (data-ad="skipRide") only when ads.rewardedVisible('skipRide')
 * and the ride is longer than BALANCE.lift.skipRideMinS (6 s), with a same-size decline twin "Enjoy the view"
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
 * Ride down from the hub (QA R3-20): the hub takes this hold before it closes when the coming ride
 * will offer Skip (rideDownFromHub), and the overlay adopts it, so closing the hub sends no
 * gameplayStart that the Skip offer would stop again a moment later.
 * Roadmap Phase 2 (Lane U2): rides up are capped at lift.maxRideS (10 s) and rides down go
 * downSpeedMult x faster, capped at maxRideDownS (5 s). Nothing here assumes a ride length: the
 * overlay reads lift.durationS / lift.t / lift.remainingS, and the hub's estimate uses the 'down'
 * timing. With today's numbers only rides up from past skipRideMinS x lift speed offer Skip.
 * Roadmap Phase 8 (Ride Catch, src/catch): the offer is decided at the ride's start (onRideStart),
 * shows for the first lift.skipOfferS of the ride at most, and goes at once on a catch press
 * ('catch:wanted'). Ride Catch opens only once the hold is let go, so the rewarded Skip and the
 * catch (a moment of play) are never on screen together.
 */
import type { Ctx } from '../../core/context';
import { DIG_MAX_X, DIG_MIN_X } from '../../core/field';
import { SDK_HOLD_RIDE } from '../../core/ids';
import { Flag, NumSlot, TextSlot, VarSlot, Vis, add, button, h, icon, testid } from '../dom';
import { ICON_DOWN, ICON_UP, ICON_VIDEO } from '../icons';
import { t } from '../i18n';
import { groupInt, newPair, pairState } from '../logic/core';
import type { Kit } from '../kit';

/** SDK-only hold reason while the rewarded Skip is offered (core/ids.ts: Ride Catch reads it too). */
export const RIDE_HOLD = SDK_HOLD_RIDE;

/** Least seconds left on a ride for the Skip to show (the overlay's own rule below). */
const SKIP_MIN_LEFT_S = 1.5;

/**
 * The hub's Ride down (QA R3-20). Closing the hub used to send gameplayStart at once, and the Skip
 * offer's hold sent gameplayStop 0.1 to 1 s later, once the miner had walked to the shaft and the
 * ride began: a sub-second gameplay segment with no player control. Now the ride's SDK-only hold
 * is taken before the hub closes, and kept when the coming ride will offer Skip (the overlay's
 * rule: longer than skipRideMinS, no ad pending, Skip off cooldown by the time the ride starts).
 * The overlay adopts it: it keeps it through the walk and decides when the ride starts. Otherwise
 * it is released at once, so gameplayStart goes out when the hub closes, as before.
 * A hold that is already there (the overlay's, or an earlier hand-over) is not this call's: it is
 * neither taken again nor released here (review of QA R3-20), and the overlay goes on owning it.
 * Returns player.rideDown()'s result.
 */
export function rideDownFromHub(ctx: Ctx, closeHub: () => void): boolean {
  const gp = ctx.gameplay;
  const held = typeof gp.holds === 'function' && gp.holds(RIDE_HOLD);
  const canHold = !held && typeof gp.sdkHold === 'function' && typeof gp.sdkRelease === 'function';
  if (canHold) gp.sdkHold!(RIDE_HOLD);
  let ok = false;
  try {
    closeHub();
    ok = ctx.player.rideDown();
  } finally {
    if (canHold && !(ok && keepHold(ctx))) gp.sdkRelease!(RIDE_HOLD);
  }
  return ok;
}

/** rideWillOfferSkip, but a failing estimate lets the hold go (gameplayStart at the hub close). */
function keepHold(ctx: Ctx): boolean {
  try {
    return rideWillOfferSkip(ctx);
  } catch {
    return false;
  }
}

/** Right after a successful player.rideDown(): will that ride offer the rewarded Skip? */
function rideWillOfferSkip(ctx: Ctx): boolean {
  const b = ctx.balance.lift;
  const lift = ctx.player.lift;
  // Already in the shaft column: the ride has begun. Else rideDown() set the trip's start depth to
  // the ride's target, and the ride lasts what the controller's rideDuration gives for a ride DOWN
  // (Roadmap Phase 2: downSpeedMult x faster, capped at maxRideDownS, which is skipRideMinS today,
  // so a ride down never offers Skip and the hub keeps no hold for it).
  const dur =
    lift.state !== 'none' ? lift.durationS : Math.min(b.maxRideDownS, ctx.economy.rideSeconds(ctx.state.trip.startDepth, 'down'));
  if (!(dur > b.skipRideMinS) || !(dur > SKIP_MIN_LEFT_S) || ctx.ads.busy) return false;
  // The walk to the shaft is at most the lawn's width; a cooldown that ends on the way still counts
  // (a wrong "yes" only moves gameplayStart to the ride start; a wrong "no" would be the old pair).
  const walkS = lift.state !== 'none' ? 0 : (DIG_MAX_X - DIG_MIN_X) / Math.max(0.1, b.autoWalkCellsPerS) + 0.5;
  return ctx.ads.cooldownLeftS('skipRide') <= walkS;
}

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
  /** The hold came from the hub's Ride down and the ride has not started yet (QA R3-20). */
  private handoff = false;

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

  /**
   * New ride: the decline only lasts for one ride. Roadmap Phase 8: the offer is decided now, not at
   * the next HUD pass, so the hold is in place before Ride Catch's first step looks at it.
   */
  onRideStart(): void {
    this.declined = false;
    this.update10();
  }

  /**
   * Roadmap Phase 8: a catch press (Space, a click or a tap on the playfield) while Skip is on
   * screen: the player wants to play, so the offer goes and Ride Catch opens.
   */
  onCatchWanted(): void {
    if (!this.holding) return;
    this.declined = true;
    this.update10();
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
    const gp = ctx.gameplay;
    // The hub's Ride down took the hold before it closed (rideDownFromHub): adopt it (QA R3-20).
    if (!this.holding && typeof gp.holds === 'function' && gp.holds(RIDE_HOLD)) {
      this.holding = true;
      this.handoff = true;
    }
    const lift = ctx.player.lift;
    const on = lift.state !== 'none';
    this.vis.set(on);
    if (!on) {
      this.noticeVis.set(false);
      // A handed-over hold lasts while the miner walks to the shaft (no control); the ride decides.
      if (this.handoff && ctx.player.mode === 'autoWalk') return;
      this.handoff = false;
      this.setHold(false);
      return;
    }
    this.handoff = false;
    const up = lift.state === 'up';
    this.upGone.set(!up);
    this.downGone.set(up);
    this.label.set(up ? t('ride.up') : t('ride.down'));
    this.depth.set(Math.floor(ctx.player.depth()));
    this.prog.set(Math.round(Math.max(0, Math.min(1, lift.t)) * 100) / 100);
    const long = lift.durationS > ctx.balance.lift.skipRideMinS && lift.remainingS > SKIP_MIN_LEFT_S;
    // Roadmap Phase 8: offered for the first skipOfferS of a ride up, then Ride Catch has the rest.
    if (up && lift.durationS * lift.t >= ctx.balance.lift.skipOfferS) this.declined = true;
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
