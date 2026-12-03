/**
 * Lane D. Discovery cards (SPEC §10, §11): find card (name, one-line description, the find's
 * portrait rendered from its model, Roadmap Phase 4 lane H, or its code-drawn icon until that is
 * ready; duplicates show "+coins"), room note card (scrawled note), Hole Certificate card (stamped), and
 * fossil-set-complete card. Non-blocking: they slide in on the right, one at a time, and leave on
 * their own (or on tap). Cards never stop gameplay (DECISIONS.md, Lane D).
 * While `hold` is true (a full panel is open, an ad is up, or the camera is on Gerald) no card
 * starts, and a card already showing goes back to the front of the queue (QA R1-35: cards used to
 * play out unseen behind the hub). A hidden card is parked out of the layout (`dh-park`) once it
 * has slid out, so it never pushes the return card around in the cards column.
 * Room cards go first (QA R3-12): they skip ahead of waiting cards, and the card on screen gives
 * way to them once it has been up ROOM_CUT_S (2.5 s).
 *
 * Cost at discovery moments (QA R1-11): the card DOM is built once; showing a card only writes text
 * and swaps in a ready icon node (each icon's SVG is parsed once, ahead of time in idle frames, and
 * reused). 'find:found' and friends only queue: the card starts in the next ui.update, outside the
 * simulation step that found it, and nothing here reads layout.
 *
 * The Inspector's reaction rides on the card (QA R2-07, R2-08): Weird Find and Buried Room cards
 * show his line for that find or room in a small quoted strip with his portrait, at the same
 * moment as the card. The line is claimed from ctx.inspector.cardLine() when the card is queued
 * (no repeats within a session); it never goes through the speech bubble and its 20 s gap.
 */
import { FINDS } from '../../content/finds';
import { FOSSIL_SETS } from '../../content/fossils';
import { ROOM_DEFS } from '../../content/rooms';
import { TextSlot, Vis, add, h, icon } from '../dom';
import { ICON_BONE, ICON_CERT, ICON_COIN, ICON_NOTE, PORTRAIT_INSPECTOR, findIcon } from '../icons';
import { has, t } from '../i18n';
import { groupInt } from '../logic/core';
import { fillLeftovers, fmtCoins, tf, type Kit } from '../kit';
import { findPortrait } from '../portrait';

type CardKind = 'find' | 'room' | 'cert' | 'fossil';

interface CardItem {
  kind: CardKind;
  icon: string;
  kicker: string;
  title: string;
  body: string;
  coins: string;
  stamp: string;
  /** The Inspector's line for this card ('' = none). */
  say: string;
  epic: boolean;
  dur: number;
}

const QUEUE_MAX = 6;
/** Extra seconds a card stays up when it carries an Inspector line (one more sentence to read). */
const SAY_EXTRA_S = 1.6;
/**
 * A Buried Room card is about the place the miner is in right now (QA R3-12): it goes ahead of
 * waiting find, certificate and fossil cards, and a card on screen gives way to it once it has
 * been up this long. On column 25 the Old Phone (39 m) sits right above the Miner's Camp (40 m).
 */
export const ROOM_CUT_S = 2.5;

/** Key of a find's portrait node in the icon cache (markups start with '<', so never clash). */
function findKey(id: number): string {
  return 'find#' + id;
}

/**
 * Every icon a card can show, for idle pre-building: the note, certificate and bone markups, and
 * (Roadmap Phase 4, lane H) each find's portrait node (findPortrait: the model render once render
 * has it, its icon until then, upgraded in place on 'portraits:ready').
 */
function allCardIcons(): string[] {
  const out: string[] = [ICON_NOTE, ICON_CERT, ICON_BONE];
  for (let i = 0; i < FINDS.length; i++) out.push(findKey(i));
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
  private readonly say: TextSlot;
  private readonly sayVis: Vis;
  private readonly queue: CardItem[] = [];
  private kind: CardKind | '' = '';
  private left = 0;
  /** Seconds the card on screen has been up (a room card may cut it short after ROOM_CUT_S). */
  private up = 0;
  private gap = 0;
  private cur: CardItem | null = null;
  private held = false;

  constructor(private readonly kit: Kit) {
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
    // The Inspector's reaction: his portrait, his name and the line (QA R2-07).
    const say = h(doc, 'div', 'dh-card__say');
    const sayTxt = h(doc, 'span', 'dh-card__sayline');
    const sayBody = h(doc, 'div', 'dh-card__saybody');
    add(sayBody, h(doc, 'span', 'dh-card__who', t('insp.name')), sayTxt);
    add(say, icon(doc, PORTRAIT_INSPECTOR, 'dh-ico dh-card__face'), sayBody);
    add(this.el, this.iconBox, kicker, title, body, coins, stamp, say);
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
    this.say = new TextSlot(sayTxt);
    this.sayVis = new Vis(say);
    this.sayVis.set(false);
  }

  /** Claim the Inspector's line for a find or room card now (marked as said), as display text. */
  private claimLine(kind: 'find' | 'room', id: number, duplicate = false): string {
    const insp = this.kit.ctx.inspector;
    let key: string | null = null;
    try {
      key = insp && typeof insp.cardLine === 'function' ? insp.cardLine(kind, id, duplicate) : null;
    } catch {
      key = null;
    }
    return key && has(key) ? fillLeftovers(t(key)) : '';
  }

  private push(it: CardItem): void {
    if (this.queue.length >= QUEUE_MAX) this.queue.shift();
    if (it.kind === 'room') {
      // Ahead of waiting non-room cards: the miner is in that room now (QA R3-12).
      let i = 0;
      while (i < this.queue.length && this.queue[i].kind === 'room') i++;
      this.queue.splice(i, 0, it);
    } else this.queue.push(it);
    // Started by update() (next frame), never inside the event that found it.
  }

  /** Drop every card, shown and waiting (a new field: QA R3-30). */
  clear(): void {
    this.queue.length = 0;
    this.cur = null;
    this.left = 0;
    this.gap = 0;
    this.vis.set(false);
    this.el.classList.add('dh-park');
  }

  /** The parsed icon node for this markup, or a find's portrait node for findKey(id) (built once, then reused). */
  private iconFor(markup: string): HTMLElement {
    let el = this.icons.get(markup);
    if (!el) {
      el = markup.startsWith('find#') ? findPortrait(this.kit, Number(markup.slice(5)) | 0) : icon(this.doc, markup);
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
    const say = this.claimLine('find', id, duplicate);
    this.push({
      kind: 'find',
      icon: def ? findKey(id) : findIcon('generic'),
      kicker: t('card.find'),
      title: tf('find.' + key + '.name', 'card.find.fallbackName'),
      body: tf('find.' + key + '.desc', 'card.find.fallbackDesc'),
      coins: duplicate && coins > 0 ? t('card.duplicate', { coins: fmtCoins(coins) }) : '',
      stamp: '',
      say,
      epic: !!def && def.tier >= 4,
      dur: (duplicate ? 2.8 : 4.4) + (say ? SAY_EXTRA_S : 0),
    });
  }

  showRoom(roomId: number): void {
    const def = ROOM_DEFS[roomId];
    const key = def ? def.key : 'room' + roomId;
    const say = this.claimLine('room', roomId);
    this.push({
      kind: 'room',
      icon: ICON_NOTE,
      kicker: t('card.room'),
      title: tf('room.' + key + '.name', 'card.room.fallbackName'),
      body: tf('room.' + key + '.note', 'card.room.fallbackNote'),
      coins: '',
      stamp: '',
      say,
      epic: false,
      dur: 5 + (say ? SAY_EXTRA_S : 0),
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
      say: '',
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
      say: '',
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
    this.say.set(it.say);
    this.sayVis.set(it.say.length > 0);
    this.vis.set(true);
    this.left = it.dur;
    this.up = 0;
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
      this.up += dt;
      this.left -= dt;
      // A room card waiting cuts a find / certificate / fossil card short once it has been up
      // ROOM_CUT_S, so the room's card lands while the miner is still in the room (QA R3-12).
      if (this.cur && this.cur.kind !== 'room' && this.queue.length > 0 && this.queue[0].kind === 'room') this.left = Math.min(this.left, ROOM_CUT_S - this.up);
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
