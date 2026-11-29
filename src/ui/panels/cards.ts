/**
 * Lane D. Discovery cards (SPEC §10, §11): find card (name, one-line description, code-drawn icon;
 * duplicates show "+coins"), room note card (scrawled note), Hole Certificate card (stamped), and
 * fossil-set-complete card. Non-blocking: they slide in on the right, one at a time, and leave on
 * their own (or on tap). Cards never stop gameplay (DECISIONS.md, Lane D).
 * While `hold` is true (a full panel is open, an ad is up, or the camera is on Gerald) no card
 * starts, and a card already showing goes back to the front of the queue (QA R1-35: cards used to
 * play out unseen behind the hub). A hidden card is parked out of the layout (`dh-park`) once it
 * has slid out, so it never pushes the return card around in the cards column.
 *
 * Cost at discovery moments (QA R1-11): the card DOM is built once; showing a card only writes text
 * and swaps in a ready icon node (each icon's SVG is parsed once, ahead of time in idle frames, and
 * reused). 'find:found' and friends only queue: the card starts in the next ui.update, outside the
 * simulation step that found it, and nothing here reads layout.
 */
import { FINDS } from '../../content/finds';
import { FOSSIL_SETS } from '../../content/fossils';
import { ROOM_DEFS } from '../../content/rooms';
import { TextSlot, Vis, add, h, icon } from '../dom';
import { ICON_BONE, ICON_CERT, ICON_COIN, ICON_NOTE, findIcon } from '../icons';
import { t } from '../i18n';
import { groupInt } from '../logic/core';
import { fmtCoins, tf, type Kit } from '../kit';

type CardKind = 'find' | 'room' | 'cert' | 'fossil';

interface CardItem {
  kind: CardKind;
  icon: string;
  kicker: string;
  title: string;
  body: string;
  coins: string;
  stamp: string;
  epic: boolean;
  dur: number;
}

const QUEUE_MAX = 6;

/** Every icon a card can show (find icons + note, certificate, bone), for idle pre-parsing. */
function allCardIcons(): string[] {
  const out: string[] = [ICON_NOTE, ICON_CERT, ICON_BONE];
  for (const f of FINDS) {
    const m = findIcon(f.icon);
    if (out.indexOf(m) < 0) out.push(m);
  }
  return out;
}

export class Cards {
  readonly el: HTMLElement;
  private readonly vis: Vis;
  private readonly doc: Document;
  private readonly iconBox: HTMLElement;
  private lastIcon = '';
  /** Parsed icon nodes by markup: built once, swapped into iconBox on show. */
  private readonly icons = new Map<string, HTMLElement>();
  private iconNode: HTMLElement | null = null;
  /** Icons still to pre-parse in idle frames (one per frame). */
  private readonly warm: string[];
  private readonly kicker: TextSlot;
  private readonly title: TextSlot;
  private readonly body: TextSlot;
  private readonly coins: TextSlot;
  private readonly coinsVis: Vis;
  private readonly stamp: TextSlot;
  private readonly stampVis: Vis;
  private readonly queue: CardItem[] = [];
  private kind: CardKind | '' = '';
  private left = 0;
  private gap = 0;
  private cur: CardItem | null = null;
  private held = false;

  constructor(kit: Kit) {
    const doc = kit.doc;
    this.doc = doc;
    this.warm = allCardIcons();
    this.el = h(doc, 'div', 'dh-card dh-off');
    this.el.setAttribute('role', 'status');
    this.el.setAttribute('aria-live', 'polite');
    this.iconBox = h(doc, 'div', 'dh-card__icon');
    const kicker = h(doc, 'div', 'dh-card__kicker');
    const title = h(doc, 'div', 'dh-card__title');
    const body = h(doc, 'div', 'dh-card__body');
    const coins = h(doc, 'div', 'dh-card__coins');
    const coinsTxt = h(doc, 'span');
    add(coins, icon(doc, ICON_COIN), coinsTxt);
    const stamp = h(doc, 'div', 'dh-certstamp');
    add(this.el, this.iconBox, kicker, title, body, coins, stamp);
    this.el.addEventListener('click', () => {
      kit.unlock();
      this.left = Math.min(this.left, 0.01);
    });
    this.vis = new Vis(this.el);
    this.vis.set(false);
    this.el.classList.add('dh-park');
    this.kicker = new TextSlot(kicker);
    this.title = new TextSlot(title);
    this.body = new TextSlot(body);
    this.coins = new TextSlot(coinsTxt);
    this.coinsVis = new Vis(coins);
    this.stamp = new TextSlot(stamp);
    this.stampVis = new Vis(stamp);
  }

  private push(it: CardItem): void {
    if (this.queue.length >= QUEUE_MAX) this.queue.shift();
    this.queue.push(it);
    // Started by update() (next frame), never inside the event that found it.
  }

  /** The parsed icon node for this markup (parsed once, then reused). */
  private iconFor(markup: string): HTMLElement {
    let el = this.icons.get(markup);
    if (!el) {
      el = icon(this.doc, markup);
      this.icons.set(markup, el);
    }
    return el;
  }

  get busy(): boolean {
    return this.left > 0;
  }

  showFind(id: number, duplicate: boolean, coins: number): void {
    const def = FINDS[id];
    const key = def ? def.key : 'find' + id;
    this.push({
      kind: 'find',
      icon: findIcon(def ? def.icon : 'generic'),
      kicker: t('card.find'),
      title: tf('find.' + key + '.name', 'card.find.fallbackName'),
      body: tf('find.' + key + '.desc', 'card.find.fallbackDesc'),
      coins: duplicate && coins > 0 ? t('card.duplicate', { coins: fmtCoins(coins) }) : '',
      stamp: '',
      epic: !!def && def.tier >= 4,
      dur: duplicate ? 2.8 : 4.4,
    });
  }

  showRoom(roomId: number): void {
    const def = ROOM_DEFS[roomId];
    const key = def ? def.key : 'room' + roomId;
    this.push({
      kind: 'room',
      icon: ICON_NOTE,
      kicker: t('card.room'),
      title: tf('room.' + key + '.name', 'card.room.fallbackName'),
      body: tf('room.' + key + '.note', 'card.room.fallbackNote'),
      coins: '',
      stamp: '',
      epic: false,
      dur: 5,
    });
  }

  showCert(depth: number): void {
    this.push({
      kind: 'cert',
      icon: ICON_CERT,
      kicker: t('card.cert', { depth: groupInt(depth) }),
      title: tf('cert.' + depth + '.title', 'card.cert.fallbackTitle'),
      body: tf('cert.' + depth + '.body', 'card.cert.body'),
      coins: '',
      stamp: t('card.cert.stamp'),
      epic: false,
      dur: 5.5,
    });
  }

  showFossilSet(set: number): void {
    const def = FOSSIL_SETS[set];
    this.push({
      kind: 'fossil',
      icon: ICON_BONE,
      kicker: t('card.fossilSet'),
      title: def ? tf('fossil.' + def.key + '.name', 'card.fossil.fallbackName') : t('card.fossil.fallbackName'),
      body: t('card.fossilSet.body'),
      coins: '',
      stamp: '',
      epic: true,
      dur: 5,
    });
  }

  private next(): void {
    const it = this.queue.shift();
    if (!it) {
      this.left = 0;
      this.cur = null;
      this.vis.set(false);
      this.el.classList.add('dh-park');
      return;
    }
    this.cur = it;
    this.el.classList.remove('dh-park');
    if (this.kind !== it.kind) {
      this.el.classList.toggle('is-room', it.kind === 'room');
      this.el.classList.toggle('is-cert', it.kind === 'cert');
      this.kind = it.kind;
    }
    this.el.classList.toggle('is-epic', it.epic);
    if (it.icon !== this.lastIcon) {
      this.lastIcon = it.icon;
      const node = this.iconFor(it.icon);
      if (this.iconNode) this.iconBox.removeChild(this.iconNode);
      this.iconBox.appendChild(node);
      this.iconNode = node;
    }
    this.kicker.set(it.kicker);
    this.title.set(it.title);
    this.body.set(it.body);
    this.coins.set(it.coins);
    this.coinsVis.set(it.coins.length > 0);
    this.stamp.set(it.stamp);
    this.stampVis.set(it.stamp.length > 0);
    this.vis.set(true);
    this.left = it.dur;
  }

  /** hold: a full panel / ad / camera moment is up (see header). */
  update(dt: number, hold = false): void {
    this.held = hold;
    if (this.left > 0) {
      if (hold && this.cur) {
        // Put the card back at the front: it plays in full once the panel has closed.
        this.queue.unshift(this.cur);
        if (this.queue.length > QUEUE_MAX) this.queue.pop();
        this.cur = null;
        this.left = 0;
        this.vis.set(false);
        this.gap = 0.35;
        return;
      }
      this.left -= dt;
      if (this.left <= 0) {
        // brief gap so the slide-out reads before the next card slides in
        this.vis.set(false);
        this.cur = null;
        this.gap = 0.35;
      }
      return;
    }
    if (this.gap > 0) {
      this.gap -= dt;
      if (this.gap > 0) return;
      if (this.queue.length === 0) this.el.classList.add('dh-park'); // slid out: leave the layout
    }
    if (this.queue.length === 0 || hold) {
      // Idle: pre-parse one more icon, so a first-time find never parses SVG when it shows.
      if (this.queue.length === 0 && this.warm.length > 0) this.iconFor(this.warm.pop() as string);
      return;
    }
    this.next();
  }
}
