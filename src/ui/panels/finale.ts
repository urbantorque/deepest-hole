/**
 * Roadmap Phase 3 (lane G). The Gerald finale overlay: the controls and feedback of the set piece
 * run by src/characters/finale.ts (it owns the rules; this only shows them and forwards input).
 *
 * Driven by bus events, never per frame: 'finale:start', 'finale:beat' (the beat names in
 * FINALE_BEAT_EVENTS), 'finale:done', and 'rebirth:cinematicStart' / 'rebirth:done' as a safety net.
 * The timing ring is a CSS animation restarted on every breath ('cycle'): it closes on the target
 * at beatAt of the breath, where the target glows for the +-windowS press window (styles.p3g.ts
 * builds the keyframes from BALANCE.ladder.finale, so the CSS and the rules cannot drift apart).
 * With reduced motion the ring is gone and only the glow remains.
 *
 * Input (keyboard, mouse and touch): the round action button (pointerdown, so a timing press is
 * not late by a click's release; a keyboard click works too), a press anywhere on the playfield,
 * Space or Enter (Toss / Tickle, Continue on the card), Esc or the Skip button (straight to the
 * reward card, then on into the sneeze), and during the ore rain ← → / A D, holding ◀ ▶, or
 * holding a pointer on the playfield (the miner walks to the column under it).
 * While it shows, the root gets `is-finale`: every other part of the UI steps aside except the
 * toasts and the Inspector's bubble. Nothing here acts while an ad is up (kit.busy()).
 */
import { finaleOf, type GeraldFinale } from '../../characters/finale';
import type { GameEvents } from '../../core/events';
import { Announcer, Flag, Replay, TextSlot, VarSlot, Vis, add, button, h, hex, icon } from '../dom';
import { ICON_LEFT, ICON_RIGHT, PORTRAIT_GERALD } from '../icons';
import { t } from '../i18n';
import { displayName, fmtCoins, type Kit } from '../kit';

type Mode = 'off' | 'intro' | 'feed' | 'roll' | 'wake' | 'roar' | 'rain' | 'reward';

const MODES: readonly Mode[] = ['intro', 'feed', 'roll', 'wake', 'roar', 'rain', 'reward'];
/** Crew chips in the roar's board moment (you + 7 crews). */
const CREW_CHIPS = 8;
/** A click right after a pointer press on the action button is the same press. */
const CLICK_DEDUPE_MS = 700;

export class FinaleOverlay {
  readonly el: HTMLElement;
  private readonly vis: Vis;
  private readonly modeFlags = new Map<Mode, Flag>();
  private readonly prompt: TextSlot;
  private readonly sub: TextSlot;
  private readonly fb: TextSlot;
  private readonly fbReplay: Replay;
  private readonly fbFlag: Flag;
  private readonly pips: HTMLElement[] = [];
  private readonly pipOn: Flag[] = [];
  private readonly pipVis: Vis[] = [];
  private readonly ring: Replay;
  private readonly glow: Replay;
  private readonly cyc: VarSlot;
  private readonly action: HTMLButtonElement;
  private readonly actionTxt: TextSlot;
  private readonly count: TextSlot;
  private readonly crews: { el: HTMLElement; name: TextSlot; you: Flag }[] = [];
  private readonly kName: TextSlot;
  private readonly kDesc: TextSlot;
  private readonly kSpare: Vis;
  private readonly rTokens: TextSlot;
  private readonly rEgg: Vis;
  private readonly rCoins: TextSlot;
  private readonly rCoinsVis: Vis;
  private readonly cont: HTMLButtonElement;
  private readonly live: Announcer;
  private mode: Mode = 'off';
  private steps = 0;
  private lastPointerPress = -1e9;
  private pointerId: number | null = null;
  private keyDir = 0;
  private readonly cell = { x: 0, y: 0 };

  constructor(
    private readonly kit: Kit,
    private readonly uiRoot: HTMLElement,
  ) {
    const doc = kit.doc;
    const ctx = kit.ctx;
    const F = ctx.balance.ladder.finale;
    const root = h(doc, 'div', 'dh-finale dh-off');
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', t('finale.label'));
    root.setAttribute('data-testid', 'finale');
    this.el = root;
    this.vis = new Vis(root);
    for (const m of MODES) this.modeFlags.set(m, new Flag(root, 'is-' + m));

    // The playfield: a press is a toss / tickle; during the rain a held pointer leads the miner.
    const hit = h(doc, 'div', 'dh-finale__hit');
    // The playfield itself (the canvas under it): Space and the action button are its keyboard twins.
    hit.setAttribute('aria-hidden', 'true');
    hit.addEventListener('pointerdown', (e: Event) => this.onHitDown(e as PointerEvent));
    hit.addEventListener('pointermove', (e: Event) => this.onHitMove(e as PointerEvent));
    const up = (e: Event): void => this.onHitUp(e as PointerEvent);
    hit.addEventListener('pointerup', up);
    hit.addEventListener('pointercancel', up);
    hit.addEventListener('pointerleave', up);

    // Top: title, prompt, steps, feedback.
    const top = h(doc, 'div', 'dh-finale__top');
    const title = h(doc, 'div', 'dh-finale__title', t('finale.title'));
    const prompt = h(doc, 'div', 'dh-finale__prompt');
    const sub = h(doc, 'div', 'dh-finale__sub');
    const pipRow = h(doc, 'div', 'dh-finale__pips');
    pipRow.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < Math.max(F.maxTosses, F.tickles); i++) {
      const p = h(doc, 'span', 'dh-finale__pip');
      pipRow.appendChild(p);
      this.pips.push(p);
      this.pipOn.push(new Flag(p, 'is-on'));
      this.pipVis.push(new Vis(p));
    }
    const fb = h(doc, 'div', 'dh-finale__fb');
    fb.setAttribute('aria-hidden', 'true');
    add(top, title, prompt, sub, pipRow, fb);
    this.prompt = new TextSlot(prompt);
    this.sub = new TextSlot(sub);
    this.fb = new TextSlot(fb);
    this.fbReplay = new Replay(fb, 'dh-ffb');
    this.fbFlag = new Flag(fb, 'is-good');

    // The roar's board moment: every crew wobbles.
    const crews = h(doc, 'div', 'dh-finale__crews');
    crews.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < CREW_CHIPS; i++) {
      const c = h(doc, 'span', 'dh-finale__crew');
      c.style.setProperty('--i', String(i));
      const nm = h(doc, 'span');
      c.appendChild(nm);
      crews.appendChild(c);
      this.crews.push({ el: c, name: new TextSlot(nm), you: new Flag(c, 'is-you') });
    }

    // The action: the timing ring closes on the target; press as it lands.
    const act = h(doc, 'div', 'dh-finale__act');
    const glow = h(doc, 'span', 'dh-finale__glow');
    const ring = h(doc, 'span', 'dh-finale__ring');
    glow.setAttribute('aria-hidden', 'true');
    ring.setAttribute('aria-hidden', 'true');
    this.action = button(doc, 'dh-btn--primary dh-finale__btn', null, () => this.onActionClick(), kit.unlock);
    this.action.setAttribute('data-testid', 'finale-action');
    this.action.addEventListener('pointerdown', () => {
      if (this.locked()) return;
      this.lastPointerPress = ctx.clock.now();
      this.finale()?.press();
    });
    const actTxt = h(doc, 'span');
    this.action.appendChild(actTxt);
    this.actionTxt = new TextSlot(actTxt);
    add(act, glow, ring, this.action);
    this.ring = new Replay(ring, 'dh-fring');
    this.glow = new Replay(glow, 'dh-fglow');
    this.cyc = new VarSlot(root, '--cyc', 's');

    // The rain: walk buttons and the catch count.
    const left = button(doc, 'dh-iconbtn dh-finale__walk dh-finale__walk--l', null, () => this.nudge(-1), kit.unlock);
    left.setAttribute('data-testid', 'finale-left');
    left.setAttribute('aria-label', t('finale.left'));
    left.appendChild(icon(doc, ICON_LEFT));
    const right = button(doc, 'dh-iconbtn dh-finale__walk dh-finale__walk--r', null, () => this.nudge(1), kit.unlock);
    right.setAttribute('data-testid', 'finale-right');
    right.setAttribute('aria-label', t('finale.right'));
    right.appendChild(icon(doc, ICON_RIGHT));
    this.holdWalk(left, -1);
    this.holdWalk(right, 1);
    const count = h(doc, 'div', 'dh-finale__count dh-num');
    this.count = new TextSlot(count);

    // Skip (and Esc): to the reward card with the same rewards.
    const skip = button(doc, 'dh-btn--dark dh-finale__skip', t('finale.skip'), () => this.finale()?.skip(), kit.unlock);
    skip.setAttribute('data-testid', 'finale-skip');

    // The reward card.
    const card = h(doc, 'div', 'dh-finale__card dh-plaque');
    card.setAttribute('data-testid', 'finale-card');
    const pic = h(doc, 'div', 'dh-finale__pic');
    pic.appendChild(icon(doc, PORTRAIT_GERALD));
    const kick = h(doc, 'div', 'dh-finale__kicker', t('finale.reward.title'));
    const kName = h(doc, 'h3', 'dh-finale__kname');
    const kDesc = h(doc, 'div', 'dh-finale__kdesc');
    const kSpare = h(doc, 'div', 'dh-finale__spare', t('finale.reward.spare'));
    const list = h(doc, 'ul', 'dh-finale__gains');
    const lTok = h(doc, 'li');
    const lEgg = h(doc, 'li', undefined, t('finale.reward.egg'));
    const lCoins = h(doc, 'li');
    add(list, lTok, lEgg, lCoins);
    this.cont = button(doc, 'dh-btn--primary dh-finale__cont', t('finale.continue'), () => this.finale()?.continue(), kit.unlock);
    this.cont.setAttribute('data-testid', 'finale-continue');
    add(card, pic, kick, kName, kDesc, kSpare, list, this.cont);
    this.kName = new TextSlot(kName);
    this.kDesc = new TextSlot(kDesc);
    this.kSpare = new Vis(kSpare);
    this.rTokens = new TextSlot(lTok);
    this.rEgg = new Vis(lEgg);
    this.rCoins = new TextSlot(lCoins);
    this.rCoinsVis = new Vis(lCoins);

    this.live = new Announcer(doc);
    add(root, hit, top, crews, act, left, right, count, skip, card, this.live.el);

    // ---- bus -------------------------------------------------------------------------------------
    const bus = ctx.bus;
    bus.on('finale:start', () => this.open());
    bus.on('finale:beat', (p) => this.onBeat(p));
    bus.on('rebirth:cinematicStart', () => this.close());
    bus.on('rebirth:done', () => this.close());

    // ---- keys ------------------------------------------------------------------------------------
    const win = doc.defaultView;
    if (win) {
      win.addEventListener('keydown', (e: Event) => this.onKey(e as KeyboardEvent, true));
      win.addEventListener('keyup', (e: Event) => this.onKey(e as KeyboardEvent, false));
    }
  }

  private finale(): GeraldFinale | null {
    return finaleOf(this.kit.ctx);
  }

  private locked(): boolean {
    return !!(this.kit.busy && this.kit.busy());
  }

  /** The overlay is up (the finale runs). */
  get showing(): boolean {
    return this.mode !== 'off';
  }

  // ---- show / hide -----------------------------------------------------------------------------

  private open(): void {
    this.setMode('intro');
    this.vis.set(true);
    this.uiRoot.classList.add('is-finale');
    this.fb.set('');
    this.count.set('');
    this.keyDir = 0;
    this.pointerId = null;
  }

  private close(): void {
    if (this.mode === 'off') return;
    this.setMode('off');
    this.vis.set(false);
    this.uiRoot.classList.remove('is-finale');
    this.ring.stop();
    this.glow.stop();
    this.live.clear();
  }

  private setMode(m: Mode): void {
    this.mode = m;
    for (const [k, f] of this.modeFlags) f.set(k === m);
  }

  // ---- beats -----------------------------------------------------------------------------------

  private onBeat(p: GameEvents['finale:beat']): void {
    const ctx = this.kit.ctx;
    const F = ctx.balance.ladder.finale;
    switch (p.beat) {
      case 'intro':
        if (this.mode === 'off') this.open();
        this.prompt.set(t('finale.intro'));
        this.sub.set('');
        this.setPips(0, 0);
        this.live.say(t('finale.title'));
        break;
      case 'feedStart':
        this.setMode('feed');
        this.steps = p.step;
        this.cyc.set(F.feedCycleS);
        this.prompt.set(t('finale.feed'));
        this.sub.set(t('finale.feed.step', { n: 1, total: p.step }));
        this.actionTxt.set(t('finale.toss'));
        this.setPips(p.step, 0);
        this.live.say(t('finale.feed'));
        break;
      case 'wakeStart':
        this.setMode('wake');
        this.steps = p.step;
        this.cyc.set(F.wakeCycleS);
        this.prompt.set(t('finale.wake'));
        this.sub.set(t('finale.wake.step', { n: 1, total: p.step }));
        this.actionTxt.set(t('finale.tickle'));
        this.setPips(p.step, 0);
        this.live.say(t('finale.wake'));
        break;
      case 'cycle':
        this.ring.play();
        this.glow.play();
        break;
      case 'miss':
        this.feedback(p.step === 0 ? t('finale.early') : t('finale.late'), false);
        break;
      case 'auto':
        this.feedback(this.mode === 'feed' ? t('finale.auto.feed') : t('finale.auto.wake'), true);
        break;
      case 'feed':
        this.setPips(this.steps, p.step);
        if (p.step < this.steps) this.sub.set(t('finale.feed.step', { n: p.step + 1, total: this.steps }));
        this.feedback(t('finale.hit.feed'), true);
        break;
      case 'tickle':
        this.setPips(this.steps, p.step);
        if (p.step < this.steps) this.sub.set(t('finale.wake.step', { n: p.step + 1, total: this.steps }));
        this.feedback(t('finale.hit.wake'), true);
        break;
      case 'roll':
        this.setMode('roll');
        this.prompt.set(t('finale.roll'));
        this.sub.set('');
        this.live.say(t('finale.roll'));
        break;
      case 'roar':
        this.setMode('roar');
        this.prompt.set(t('finale.roar'));
        this.sub.set(t('finale.roar.sub'));
        this.fillCrews();
        this.kit.toast('toast.finale.roar', undefined, 'epic');
        break;
      case 'rainStart':
        this.setMode('rain');
        this.prompt.set(t(this.kit.isTouch() ? 'finale.rain.touch' : 'finale.rain.desktop'));
        this.sub.set('');
        this.count.set(t('finale.caught', { n: 0 }));
        this.live.say(t('finale.rain'));
        break;
      case 'catch':
        this.count.set(t('finale.caught', { n: p.step }));
        break;
      case 'reward':
        this.setMode('reward');
        this.fillCard();
        break;
      case 'end':
        this.close();
        break;
      default:
        break;
    }
  }

  private feedback(s: string, good: boolean): void {
    this.fb.set(s);
    this.fbFlag.set(good);
    this.fbReplay.play();
  }

  private setPips(total: number, on: number): void {
    for (let i = 0; i < this.pips.length; i++) {
      this.pipVis[i].set(i < total);
      this.pipOn[i].set(i < on);
    }
  }

  private fillCrews(): void {
    let rows: readonly { name: string; isPlayer: boolean; color: number }[] = [];
    try {
      rows = this.kit.ctx.rivals.rows();
    } catch {
      rows = [];
    }
    for (let i = 0; i < this.crews.length; i++) {
      const c = this.crews[i];
      const r = rows[i];
      if (!r) {
        c.el.classList.add('dh-gone');
        continue;
      }
      c.el.classList.remove('dh-gone');
      c.name.set(r.isPlayer ? t('board.you') : displayName(r.name));
      c.you.set(r.isPlayer);
      c.el.style.setProperty('--crew', hex(r.color));
    }
  }

  private fillCard(): void {
    const f = this.finale();
    if (!f) return;
    const r = f.rewards;
    this.kName.set(t('keepsake.' + r.keepsake + '.name'));
    this.kDesc.set(t('keepsake.' + r.keepsake + '.desc'));
    this.kSpare.set(r.spare);
    this.rTokens.set(r.eggTokens === 1 ? t('finale.reward.token') : t('finale.reward.tokens', { n: r.eggTokens }));
    this.rEgg.set(r.fossilEgg);
    this.rCoinsVis.set(r.coins > 0);
    if (r.coins > 0) this.rCoins.set(t('finale.reward.coins', { coins: fmtCoins(r.coins), field: r.field }));
    this.live.say(t('finale.reward.title') + ': ' + t('keepsake.' + r.keepsake + '.name'));
    try {
      this.cont.focus({ preventScroll: true });
    } catch {
      /* focus is best-effort */
    }
  }

  // ---- input -----------------------------------------------------------------------------------

  private onActionClick(): void {
    // A pointer press already counted on pointerdown (timing); this is a keyboard click.
    if (this.kit.ctx.clock.now() - this.lastPointerPress < CLICK_DEDUPE_MS) return;
    this.finale()?.press();
  }

  private holdWalk(btn: HTMLElement, dir: number): void {
    btn.addEventListener('pointerdown', () => {
      if (!this.locked()) this.finale()?.setMove(dir);
    });
    const stop = (): void => this.finale()?.setMove(this.keyDir);
    btn.addEventListener('pointerup', stop);
    btn.addEventListener('pointercancel', stop);
    btn.addEventListener('pointerleave', stop);
  }

  /** A keyboard click on a walk button: a short step that way. */
  private nudge(dir: number): void {
    const f = this.finale();
    if (!f || this.mode !== 'rain') return;
    if (this.kit.ctx.clock.now() - this.lastPointerPress < CLICK_DEDUPE_MS) return;
    f.moveToward(f.minerX + dir * 1.5);
  }

  private worldXAt(e: PointerEvent): number {
    const x = typeof e.clientX === 'number' ? e.clientX : Number.NaN;
    const y = typeof e.clientY === 'number' ? e.clientY : Number.NaN;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return Number.NaN;
    try {
      this.kit.ctx.render.screenToCell(x, y, this.cell);
    } catch {
      return Number.NaN;
    }
    return this.cell.x + 0.5;
  }

  private onHitDown(e: PointerEvent): void {
    if (this.locked()) return;
    const f = this.finale();
    if (!f) return;
    if (this.mode === 'feed' || this.mode === 'wake') {
      this.lastPointerPress = this.kit.ctx.clock.now();
      f.press();
    } else if (this.mode === 'rain') {
      this.pointerId = typeof e.pointerId === 'number' ? e.pointerId : 0;
      f.moveToward(this.worldXAt(e));
    }
  }

  private onHitMove(e: PointerEvent): void {
    if (this.pointerId === null || this.mode !== 'rain') return;
    if (typeof e.pointerId === 'number' && e.pointerId !== this.pointerId) return;
    this.finale()?.moveToward(this.worldXAt(e));
  }

  private onHitUp(e: PointerEvent): void {
    if (this.pointerId === null) return;
    if (typeof e.pointerId === 'number' && e.pointerId !== this.pointerId) return;
    this.pointerId = null;
    this.finale()?.moveToward(Number.NaN);
  }

  private onKey(e: KeyboardEvent, down: boolean): void {
    if (this.mode === 'off' || this.locked()) return;
    const f = this.finale();
    if (!f) return;
    const code = e.code || '';
    const key = e.key || '';
    const left = code === 'ArrowLeft' || code === 'KeyA';
    const right = code === 'ArrowRight' || code === 'KeyD';
    if (left || right) {
      const dir = left ? -1 : 1;
      if (down) this.keyDir = dir;
      else if (this.keyDir === dir) this.keyDir = 0;
      if (this.mode === 'rain') f.setMove(this.keyDir);
      if (typeof e.preventDefault === 'function') e.preventDefault();
      return;
    }
    if (!down) return;
    if (code === 'Escape' || key === 'Escape') {
      f.skip();
      return;
    }
    const isPress = code === 'Space' || code === 'Enter' || key === ' ' || key === 'Enter';
    if (!isPress || e.repeat) return;
    // A focused button handles its own Space / Enter (as a click).
    const tgt = e.target as HTMLElement | null;
    if (tgt && typeof tgt.tagName === 'string' && tgt.tagName.toUpperCase() === 'BUTTON' && this.el.contains && this.el.contains(tgt)) return;
    if (typeof e.preventDefault === 'function') e.preventDefault();
    if (this.mode === 'feed' || this.mode === 'wake' || this.mode === 'reward') f.press();
  }
}
