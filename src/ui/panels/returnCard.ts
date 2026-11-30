/**
 * Lane D / Lane A (Phase 4 round 2). Return card (SPEC §7, §16 placement 4) on 'offline:earnings':
 * "Your pets mined 12.4K coins while you were away." (+ "Meanwhile, Mole Patrol and Rock Bottom dug
 * past you." when crews passed you: up to 3 names, 'return.and' joins the last two). With no pet
 * coins the pets sentence is hidden and the crews line stands alone: "While you were away, …"
 * (QA R3-08). A page hide or unload while the card is open writes no save (session.ts leave(),
 * QA R3-27): the payout is only added on collect, so the next boot shows the same card.
 * [Collect] (data-ad-alt) and [▶ Watch ad: x2] (data-ad) of identical size and style (.dh-pair);
 * either one closes it.
 *
 * A short BLOCKING welcome panel while it is open (QA R2-11, SPEC §7 deviation: SPEC says
 * "non-blocking"): it holds gameplay.block('panel:return') from open to collect, so the sim is
 * paused, world input is off, and the SDK is not told gameplay runs while the rewarded ×2 is on
 * screen (CrazyGames: "The request button should not appear on an active gameplay screen"). The
 * first gameplayStart of a returning session therefore goes out when the card closes (session.ts).
 * It still closes by itself: auto-collect after 15 s (paused while an ad is pending), and a dig
 * press (Space / S / ↓, a press on the playfield) or Esc collects, so "auto-collects as soon as
 * the player starts digging" still holds. A dig press never picks the ad.
 * Payout: emits 'offline:collected' (the economy adds the coins); if the coin total did not move,
 * we add them ourselves so the payout can never be lost or doubled.
 */
import { MASK_DIG, keyBit } from '../../input/keyboard';
import { Flag, TextSlot, VarSlot, Vis, add, button, h, icon, testid } from '../dom';
import { ICON_COIN, ICON_PAW, ICON_VIDEO } from '../icons';
import { t } from '../i18n';
import { ReturnCardLogic, joinNames, newPair, pairState } from '../logic/core';
import { displayName, fmtCoins, type Kit } from '../kit';

/** Gameplay block reason held while the card is open. */
export const RETURN_BLOCK = 'panel:return';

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
  /** gameplay.block(RETURN_BLOCK) is held. */
  private held = false;

  constructor(
    private readonly kit: Kit,
    private readonly onCollected: (coins: number, from: HTMLElement) => void,
  ) {
    const doc = kit.doc;
    this.logic = new ReturnCardLogic(kit.ctx.balance.offline.returnCardAutoCollectS);
    this.el = testid(h(doc, 'div', 'dh-return dh-off'), 'return-card');
    // A short modal welcome panel (it blocks gameplay while open).
    this.el.setAttribute('role', 'dialog');
    this.el.setAttribute('aria-modal', 'true');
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

    // A dig press while the card is up collects (the press itself never reaches the world: the
    // card's block has input off). Esc dismisses = Collect.
    const win = doc.defaultView;
    if (win) win.addEventListener('keydown', (e: Event) => this.onKey(e as KeyboardEvent));
    const canvas = typeof doc.getElementById === 'function' ? doc.getElementById('game') : null;
    if (canvas) canvas.addEventListener('pointerdown', () => this.onPlayfieldPress());
  }

  open(coins: number, passedBy: readonly string[]): void {
    this.logic.open(coins, passedBy);
    const c = this.logic.coins;
    const titleText = t('return.mined', { coins: fmtCoins(c) });
    this.title.set(titleText);
    this.titleVis.set(c > 0);
    // Up to 3 crews by name; past that, 2 names and a count, so the sentence never claims to be the full list.
    const more = passedBy.length > 3 ? passedBy.length - 2 : 0;
    const shown: string[] = [];
    for (let i = 0; i < passedBy.length && i < (more ? 2 : 3); i++) shown.push(displayName(passedBy[i]));
    const names = more ? shown.join(', ') : joinNames(shown, andPair);
    // "Meanwhile, …" follows the pets sentence; without it the card opens on "While you were away, …" (QA R3-08).
    const passedText = !names
      ? ''
      : more
        ? t(c > 0 ? 'return.passedMore' : 'return.passedMoreAlone', { crews: names, n: more })
        : t(c > 0 ? 'return.passed' : 'return.passedAlone', { crews: names });
    this.passed.set(passedText);
    this.passedVis.set(names.length > 0);
    this.el.setAttribute('aria-label', c > 0 ? titleText : passedText);
    this.collectLabel.set(c > 0 ? t('return.collect') : t('return.ok'));
    this.parkIn = 0;
    this.el.classList.remove('dh-park');
    this.vis.set(true);
    this.hold(true); // ui.ts gives it focus at the next update, like the other dialogs
    this.update10();
  }

  get active(): boolean {
    return this.logic.active;
  }

  /** The card holds gameplay.block('panel:return') right now (ui.ts: hints, touch controls step aside). */
  get blocking(): boolean {
    return this.held;
  }

  private hold(on: boolean): void {
    if (on === this.held) return;
    this.held = on;
    const gp = this.kit.ctx.gameplay;
    if (on) gp.block(RETURN_BLOCK);
    else gp.unblock(RETURN_BLOCK);
  }

  private watch(): void {
    if (!this.logic.active) return;
    this.kit.ctx.ads.requestRewarded('offlineDouble', () => {
      // A late adFinished after the card already auto-collected grants nothing (QA R2-26).
      if (!this.collect(true)) return false;
      this.kit.reward('offlineDouble');
      return true;
    });
  }

  collect(doubled: boolean): boolean {
    const r = this.logic.collect(doubled);
    if (!r) {
      this.hold(false);
      return false;
    }
    const ctx = this.kit.ctx;
    const before = ctx.state.coins;
    ctx.bus.emit('offline:collected', { coins: r.coins, doubled: r.doubled });
    if (r.coins > 0 && ctx.state.coins === before) ctx.economy.addCoins(r.coins, 'offline');
    if (r.coins > 0) this.onCollected(r.coins, this.el);
    this.vis.set(false);
    this.parkIn = 0.3; // after the slide-out
    this.returnFocus();
    this.hold(false);
    return true;
  }

  /** The player started digging (a block was hit): auto-collect. */
  onDig(): void {
    if (this.logic.onDig()) this.collect(false);
  }

  private canDismiss(): boolean {
    return this.held && this.logic.active && !this.kit.ctx.ads.busy;
  }

  private onKey(e: KeyboardEvent): void {
    if (!this.canDismiss() || e.ctrlKey || e.metaKey || e.altKey) return;
    const esc = e.key === 'Escape' || e.code === 'Escape';
    if (!esc && (keyBit(e.code, e.key) & MASK_DIG) === 0) return;
    // Space on a focused card button is that button's own press: a keyboard player who tabbed to
    // "Watch ad: x2" gets the ad, not a plain Collect (the button's click comes on keyup).
    if (!esc && (e.code === 'Space' || e.key === ' ') && this.insideCard(e.target)) return;
    this.collect(false);
  }

  /** `t` is an element inside the card (a button), not the card itself or the page. */
  private insideCard(t: EventTarget | null): boolean {
    if (!t || t === this.el) return false;
    for (let n = (t as { parentNode?: unknown }).parentNode; n; n = (n as { parentNode?: unknown }).parentNode) {
      if (n === this.el) return true;
    }
    return false;
  }

  private onPlayfieldPress(): void {
    if (this.canDismiss()) this.collect(false);
  }

  /** Keyboard focus was on the card: hand it back to the playfield. */
  private returnFocus(): void {
    try {
      const doc = this.el.ownerDocument as Document | null;
      const active = doc ? doc.activeElement : null;
      if (!doc || !active || !this.el.contains(active)) return;
      const c = doc.getElementById('game') as HTMLElement | null;
      if (c) c.focus({ preventScroll: true });
    } catch {
      /* focus is best-effort */
    }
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
