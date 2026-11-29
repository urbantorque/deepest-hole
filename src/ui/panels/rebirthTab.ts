/**
 * Lane D. Hub tab: Rebirth (SPEC §12). Locked until state.geraldSeen. "Wake Gerald" is a two-tap
 * button (the second tap within 4 s confirms) that emits 'rebirth:request'; Lane F runs the
 * cinematic and the reset. Shows the +50% per rebirth ore bonus and what is kept / reset.
 */
import { Flag, TextSlot, Vis, add, button, h, icon } from '../dom';
import { ICON_REBIRTH, PORTRAIT_GERALD } from '../icons';
import { t } from '../i18n';
import type { Kit } from '../kit';
import type { HubTab } from '../hub';

export class RebirthTab implements HubTab {
  readonly root: HTMLElement;
  private readonly locked: Flag;
  private readonly title: TextSlot;
  private readonly body: TextSlot;
  private readonly bonus: TextSlot;
  private readonly count: TextSlot;
  private readonly openParts: Vis[] = [];
  private readonly wake: HTMLButtonElement;
  private readonly wakeTxt: TextSlot;
  private readonly confirmFlag: Flag;
  private confirmUntil = 0;
  private lastSeen: boolean | null = null;
  private lastReb = -1;

  constructor(
    private readonly kit: Kit,
    private readonly closeHub: () => void,
  ) {
    const doc = kit.doc;
    this.root = h(doc, 'div', 'dh-rebirth');
    const pic = h(doc, 'div', 'dh-rebirth__gerald');
    pic.appendChild(icon(doc, PORTRAIT_GERALD));
    const text = h(doc, 'div');
    const title = h(doc, 'h3', 'dh-h1');
    const body = h(doc, 'div', 'dh-sub');
    const bonus = h(doc, 'div', 'dh-hero__stat');
    bonus.style.setProperty('margin-top', '.35em');
    const count = h(doc, 'div', 'dh-sub');
    add(text, title, body, bonus, count);
    const keep = h(doc, 'div', 'dh-keeplist');
    const k1 = h(doc, 'div');
    add(k1, h(doc, 'b', undefined, t('rebirth.keep')), h(doc, 'span', undefined, t('rebirth.keepList')));
    const k2 = h(doc, 'div');
    add(k2, h(doc, 'b', undefined, t('rebirth.lose')), h(doc, 'span', undefined, t('rebirth.loseList')));
    add(keep, k1, k2);
    this.wake = button(doc, 'dh-btn--primary dh-wake', null, () => this.press(), kit.unlock);
    this.wake.setAttribute('data-testid', 'rebirth-wake');
    const wakeTxt = h(doc, 'span');
    add(this.wake, icon(doc, ICON_REBIRTH), wakeTxt);
    const wakeRow = h(doc, 'div');
    wakeRow.style.setProperty('grid-column', '1/3');
    wakeRow.appendChild(this.wake);
    add(this.root, pic, text, keep, wakeRow);
    this.locked = new Flag(this.root, 'is-locked');
    this.title = new TextSlot(title);
    this.body = new TextSlot(body);
    this.bonus = new TextSlot(bonus);
    this.count = new TextSlot(count);
    this.wakeTxt = new TextSlot(wakeTxt);
    this.confirmFlag = new Flag(this.wake, 'is-confirm');
    this.openParts.push(new Vis(keep), new Vis(wakeRow), new Vis(bonus));
  }

  private press(): void {
    const ctx = this.kit.ctx;
    if (!ctx.state.geraldSeen) return;
    const now = ctx.clock.now();
    if (now > this.confirmUntil) {
      this.confirmUntil = now + 4000;
      this.refresh();
      return;
    }
    this.confirmUntil = 0;
    // Request first: the cinematic blocks gameplay before the hub releases it (no start/stop blip).
    ctx.bus.emit('rebirth:request', {});
    this.closeHub();
  }

  onShow(): void {
    this.confirmUntil = 0;
  }

  refresh(): void {
    const ctx = this.kit.ctx;
    const st = ctx.state;
    const seen = st.geraldSeen === true;
    if (seen !== this.lastSeen || st.rebirths !== this.lastReb) {
      this.lastSeen = seen;
      this.lastReb = st.rebirths;
      this.locked.set(!seen);
      this.title.set(seen ? t('rebirth.title') : t('rebirth.locked.title'));
      this.body.set(seen ? t('rebirth.body') : t('rebirth.locked.body'));
      const per = ctx.balance.rebirth.valueBonusPerRebirth * 100;
      this.bonus.set(t('rebirth.bonus', { now: Math.round(st.rebirths * per), next: Math.round((st.rebirths + 1) * per) }));
      this.count.set(t('rebirth.count', { n: st.rebirths }));
      for (const v of this.openParts) v.set(seen);
    }
    const confirming = ctx.clock.now() <= this.confirmUntil;
    this.confirmFlag.set(confirming);
    this.wakeTxt.set(confirming ? t('rebirth.confirm') : t('rebirth.wake'));
  }
}
