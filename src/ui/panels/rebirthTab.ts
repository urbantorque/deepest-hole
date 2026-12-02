/**
 * Lane D (Roadmap Phase 3: lane G). Hub tab: Rebirth (SPEC §12). Locked until state.geraldSeen.
 * "Wake Gerald" is a two-tap button (the second tap within 4 s confirms) that emits
 * 'finale:request': lane G's finale set piece (src/characters/finale.ts) runs, then the rebirth
 * cinematic and the reset. Shows the +50% per rebirth ore bonus and what is kept / reset.
 * Roadmap Phase 3:
 *  - The Field twist picker: the two twists offered for the next field (twistOffers(field + 1),
 *    src/content/twists.ts), each with its one-line effect. A press picks one (state.twistPick,
 *    'twist:picked'); until then the first offer shows as picked, because it applies by default.
 *  - This field's twist, the snacks waiting for Gerald (the finale's feeding beat) and the
 *    keepsakes earned so far.
 * DOM writes happen only on change (refresh() runs at <= 10 Hz while the tab is visible).
 */
import { twistOffers, resolveTwist } from '../../content/twists';
import type { TwistId } from '../../core/ids';
import { KEEPSAKE_COUNT } from '../../core/state';
import { Flag, TextSlot, Vis, add, button, h, icon } from '../dom';
import { ICON_REBIRTH, PORTRAIT_GERALD } from '../icons';
import { t } from '../i18n';
import type { Kit } from '../kit';
import type { HubTab } from '../hub';

interface TwistOption {
  readonly btn: HTMLButtonElement;
  readonly name: TextSlot;
  readonly desc: TextSlot;
  readonly badge: TextSlot;
  readonly picked: Flag;
  id: TwistId;
}

export class RebirthTab implements HubTab {
  readonly root: HTMLElement;
  private readonly locked: Flag;
  private readonly title: TextSlot;
  private readonly body: TextSlot;
  private readonly bonus: TextSlot;
  private readonly count: TextSlot;
  private readonly now: TextSlot;
  private readonly nowVis: Vis;
  private readonly extra: TextSlot;
  private readonly openParts: Vis[] = [];
  private readonly wake: HTMLButtonElement;
  private readonly wakeTxt: TextSlot;
  private readonly confirmFlag: Flag;
  private readonly options: TwistOption[] = [];
  private readonly twistsVis: Vis;
  private confirmUntil = 0;
  private lastSeen: boolean | null = null;
  private lastReb = -1;
  private lastField = -1;
  private lastPick: TwistId | null = null;
  private lastTwist: TwistId | null = null;
  private lastSnacks = -1;
  private lastKept = -1;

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
    const now = h(doc, 'div', 'dh-rebirth__now');
    const extra = h(doc, 'div', 'dh-sub');
    add(text, title, body, bonus, count, now, extra);
    const keep = h(doc, 'div', 'dh-keeplist');
    const k1 = h(doc, 'div');
    add(k1, h(doc, 'b', undefined, t('rebirth.keep')), h(doc, 'span', undefined, t('rebirth.keepListG')));
    const k2 = h(doc, 'div');
    add(k2, h(doc, 'b', undefined, t('rebirth.lose')), h(doc, 'span', undefined, t('rebirth.loseListG')));
    add(keep, k1, k2);

    // The twist picker (Roadmap Phase 3).
    const twists = h(doc, 'div', 'dh-twists');
    twists.setAttribute('role', 'group');
    const head = h(doc, 'div', 'dh-twists__head');
    const tTitle = h(doc, 'b', 'dh-twists__title', t('rebirth.twist.title'));
    tTitle.setAttribute('id', 'dh-twists-title');
    twists.setAttribute('aria-labelledby', 'dh-twists-title');
    add(head, tTitle, h(doc, 'span', 'dh-twists__note', t('rebirth.twist.note')));
    const row = h(doc, 'div', 'dh-twists__row');
    for (let i = 0; i < 2; i++) {
      const btn = button(doc, 'dh-btn--dark dh-twist', null, () => this.pick(i), kit.unlock);
      btn.setAttribute('data-testid', 'rebirth-twist-' + i);
      btn.setAttribute('aria-pressed', 'false');
      const nm = h(doc, 'b', 'dh-twist__name');
      const ds = h(doc, 'span', 'dh-twist__desc');
      const bd = h(doc, 'span', 'dh-twist__badge');
      add(btn, nm, ds, bd);
      row.appendChild(btn);
      this.options.push({ btn, name: new TextSlot(nm), desc: new TextSlot(ds), badge: new TextSlot(bd), picked: new Flag(btn, 'is-picked'), id: 'none' });
    }
    add(twists, head, row);

    this.wake = button(doc, 'dh-btn--primary dh-wake', null, () => this.press(), kit.unlock);
    this.wake.setAttribute('data-testid', 'rebirth-wake');
    const wakeTxt = h(doc, 'span');
    add(this.wake, icon(doc, ICON_REBIRTH), wakeTxt);
    const wakeRow = h(doc, 'div');
    wakeRow.style.setProperty('grid-column', '1/3');
    wakeRow.appendChild(this.wake);
    add(this.root, pic, text, keep, twists, wakeRow);
    this.locked = new Flag(this.root, 'is-locked');
    this.title = new TextSlot(title);
    this.body = new TextSlot(body);
    this.bonus = new TextSlot(bonus);
    this.count = new TextSlot(count);
    this.now = new TextSlot(now);
    this.nowVis = new Vis(now);
    this.extra = new TextSlot(extra);
    this.wakeTxt = new TextSlot(wakeTxt);
    this.confirmFlag = new Flag(this.wake, 'is-confirm');
    this.twistsVis = new Vis(twists);
    this.openParts.push(new Vis(keep), new Vis(wakeRow), new Vis(bonus));
  }

  /** Pick offer i for the next field. */
  private pick(i: number): void {
    const ctx = this.kit.ctx;
    const st = ctx.state;
    if (!st.geraldSeen) return;
    const o = this.options[i];
    if (!o || o.id === 'none') return;
    if (st.twistPick !== o.id) {
      st.twistPick = o.id;
      ctx.bus.emit('twist:picked', { twist: o.id });
    }
    this.refresh();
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
    // Request first: the finale blocks gameplay before the hub releases it (no start/stop blip).
    ctx.bus.emit('finale:request', {});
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
      this.body.set(seen ? t('rebirth.bodyG') : t('rebirth.locked.body'));
      const per = ctx.balance.rebirth.valueBonusPerRebirth * 100;
      this.bonus.set(t('rebirth.bonus', { now: Math.round(st.rebirths * per), next: Math.round((st.rebirths + 1) * per) }));
      this.count.set(t('rebirth.count', { n: st.rebirths }));
      for (const v of this.openParts) v.set(seen);
      this.twistsVis.set(seen);
    }
    // This field's twist (Field #1 has none).
    const tw = st.twist;
    if (tw !== this.lastTwist) {
      this.lastTwist = tw;
      const has = !!tw && tw !== 'none';
      this.nowVis.set(has);
      if (has) this.now.set(t('rebirth.twistNow', { name: t('twist.' + tw + '.name') }));
    }
    // Snacks waiting for Gerald, and the keepsakes so far (only once he can be woken).
    let kept = 0;
    const ks = st.keepsakes;
    if (Array.isArray(ks)) for (let i = 0; i < ks.length; i++) if (ks[i]) kept++;
    const snacks = !seen ? -2 : st.snacks > 0 ? Math.floor(st.snacks) : 0;
    if (snacks !== this.lastSnacks || kept !== this.lastKept) {
      this.lastSnacks = snacks;
      this.lastKept = kept;
      let s = '';
      if (seen) {
        s = t('rebirth.keepsakes', { n: kept, total: KEEPSAKE_COUNT });
        if (snacks > 0) s = t('rebirth.snacks', { n: snacks }) + ' · ' + s;
      }
      this.extra.set(s);
    }
    // The next field's two offers and the pick.
    const next = st.fieldNumber + 1;
    const shown = resolveTwist(next, st.twistPick);
    if (next !== this.lastField || shown !== this.lastPick) {
      this.lastField = next;
      this.lastPick = shown;
      const offers = twistOffers(next);
      for (let i = 0; i < this.options.length; i++) {
        const o = this.options[i];
        const id = offers[i] ?? 'none';
        o.id = id;
        o.name.set(t('twist.' + id + '.name'));
        o.desc.set(t('twist.' + id + '.desc'));
        const on = id === shown;
        o.picked.set(on);
        o.btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        o.badge.set(on ? t('rebirth.twist.picked') : t('rebirth.twist.pick'));
      }
    }
    const confirming = ctx.clock.now() <= this.confirmUntil;
    this.confirmFlag.set(confirming);
    this.wakeTxt.set(confirming ? t('rebirth.confirm') : t('rebirth.wake'));
  }
}
