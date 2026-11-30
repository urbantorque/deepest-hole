/**
 * Lane D. Toasts (pooled, stacked), banners (layer entry, NEW DEPTH RECORD, events), the low
 * caption (Gerald's reveal), the reward burst and the one-line mechanic hint (SPEC §3, §14, §16).
 * All nodes are built once; showing one is a text write + class flip, timers run in update().
 */
import { Announcer, Replay, TextSlot, VarSlot, Vis, add, h, icon } from './dom';
import { ICON_COIN, ICON_STAR } from './icons';
import type { Tone } from './kit';

const TOAST_POOL = 4;
const TOAST_VISIBLE = 3;

interface ToastNode {
  el: HTMLElement;
  txt: TextSlot;
  vis: Vis;
  slot: number;
  left: number;
  tone: Tone;
}

export class Toasts {
  readonly root: HTMLElement;
  private readonly nodes: ToastNode[] = [];
  private latest: ToastNode | null = null;
  /** Toasts shown at once; 1 while a big banner is up, so the stack never covers its title. */
  private maxVisible = TOAST_VISIBLE;

  constructor(doc: Document, parent: HTMLElement) {
    this.root = h(doc, 'div', 'dh-toasts');
    this.root.setAttribute('role', 'status');
    this.root.setAttribute('aria-live', 'polite');
    for (let i = 0; i < TOAST_POOL; i++) {
      const el = h(doc, 'div', 'dh-toast dh-off');
      const span = h(doc, 'span');
      el.appendChild(span);
      this.root.appendChild(el);
      this.nodes.push({ el, txt: new TextSlot(span), vis: new Vis(el), slot: 0, left: 0, tone: 'info' });
    }
    parent.appendChild(this.root);
    for (const n of this.nodes) n.vis.set(false);
  }

  show(text: string, tone: Tone = 'info'): void {
    // Same message already on top: just keep it up longer (no spam stacks).
    const top = this.latest;
    if (top && top.left > 0 && top.slot === 0 && top.el.textContent === text) {
      top.left = durationFor(tone);
      return;
    }
    for (const n of this.nodes) {
      if (n.left <= 0) continue;
      n.slot += 1;
      if (n.slot >= TOAST_VISIBLE) {
        n.left = 0;
        n.vis.set(false);
      } else n.el.style.setProperty('--slot', String(n.slot));
    }
    let pick: ToastNode | null = null;
    for (const n of this.nodes) if (n.left <= 0) pick = pick ?? n;
    if (!pick) {
      pick = this.nodes[0];
      for (const n of this.nodes) if (n.slot > pick.slot) pick = n;
    }
    pick.slot = 0;
    pick.el.style.setProperty('--slot', '0');
    pick.txt.set(text);
    if (pick.tone !== tone) {
      pick.el.classList.remove('t-' + pick.tone);
      pick.tone = tone;
      if (tone !== 'info') pick.el.classList.add('t-' + tone);
    }
    pick.left = durationFor(tone);
    // While toasts are held (max 0: a big banner on a short screen) a new one waits hidden too;
    // a click handler between frames would otherwise flash it over the banner for a frame.
    pick.vis.set(this.maxVisible > 0);
    // e2e: exactly one element carries data-testid="toast": the newest one.
    if (this.latest && this.latest !== pick) this.latest.el.removeAttribute('data-testid');
    pick.el.setAttribute('data-testid', 'toast');
    this.latest = pick;
  }

  /**
   * Older toasts (slot >= max) hide while the limit is low and come back if still live.
   * 0 holds every toast: all hide and their timers pause, so they play in full afterwards (short
   * screens while a big banner is up: the toast row and the banner share the top band there).
   */
  setMaxVisible(max: number): void {
    this.maxVisible = max;
  }

  /** Drop every toast at once (a full panel opened over them: QA R2-12, R1-18). */
  clear(): void {
    for (const n of this.nodes) {
      if (n.left <= 0) continue;
      n.left = 0;
      n.vis.set(false);
    }
  }

  update(dt: number): void {
    const hold = this.maxVisible <= 0;
    for (const n of this.nodes) {
      if (n.left <= 0) continue;
      if (!hold) n.left -= dt;
      n.vis.set(n.left > 0 && n.slot < this.maxVisible);
    }
  }
}

function durationFor(tone: Tone): number {
  return tone === 'warn' ? 3.2 : tone === 'epic' ? 3 : 2.6;
}

// ---------------------------------------------------------------------------------------------

interface BannerItem {
  main: string;
  sub: string;
  record: boolean;
  /** A once-per-layer banner; recordSub is its subline when a record banner merges into it. */
  layer: boolean;
  recordSub: string;
}

/** Seconds a big banner stays up (its CSS animation is 2.4 s too). */
const BANNER_S = 2.4;
/** Titles shorter than this many characters keep the full banner size (see the --bn fit in styles.ts). */
const BANNER_FIT_MIN_CHARS = 8;

/**
 * Big centre-top banners, one at a time (queue of 3).
 * Layer and record (QA R3-16): a layer banner is a once-per-layer moment, NEW DEPTH RECORD comes
 * every trip. When they land together, the layer banner shows first and the record becomes its
 * subline ("New depth record!"): a record banner on screen or queued is replaced by the layer
 * banner, and a record arriving while a layer banner shows or waits merges into it. A record
 * banner never delays a layer banner.
 * Size (QA R3-22): the title's length is written to --bn, so the CSS shrinks a long title to fit
 * between the left column and its mirror on the right, clear of the depth panel, the board and
 * the lift at every size (styles.ts .dh-banner__main). No layout is read.
 */
export class Banners {
  private readonly el: HTMLElement;
  private readonly main: TextSlot;
  private readonly sub: TextSlot;
  private readonly subVis: Vis;
  private readonly vis: Vis;
  private readonly anim: Replay;
  private readonly fit: VarSlot;
  private readonly queue: BannerItem[] = [];
  private left = 0;
  private cur: BannerItem | null = null;
  private held = false;

  /** A banner is on screen. */
  get showing(): boolean {
    return this.left > 0;
  }

  constructor(doc: Document, parent: HTMLElement) {
    this.el = h(doc, 'div', 'dh-banner dh-off');
    this.el.setAttribute('aria-live', 'polite');
    const m = h(doc, 'span', 'dh-banner__main');
    const s = h(doc, 'span', 'dh-banner__sub');
    add(this.el, m, s);
    parent.appendChild(this.el);
    this.main = new TextSlot(m);
    this.sub = new TextSlot(s);
    this.subVis = new Vis(s);
    this.vis = new Vis(this.el);
    this.vis.set(false);
    this.anim = new Replay(this.el, 'dh-banner');
    this.fit = new VarSlot(this.el, '--bn');
  }

  show(main: string, sub: string, record = false): void {
    // A record landing with a layer banner (showing or waiting) becomes its subline (QA R3-16).
    if (record && this.mergeRecord()) return;
    this.enqueue({ main, sub, record, layer: false, recordSub: '' });
  }

  /**
   * A once-per-layer banner (QA R3-16). recordSub: its subline if a NEW DEPTH RECORD banner lands
   * with it. A record banner on screen gives way at once; a waiting one is replaced in its place.
   */
  showLayer(main: string, recordSub: string): void {
    const it: BannerItem = { main, sub: '', record: false, layer: true, recordSub };
    if (this.left > 0 && this.cur && this.cur.record) {
      it.sub = recordSub;
      this.dropQueuedRecords();
      this.cur = null;
      this.left = 0;
      this.queue.unshift(it);
      if (!this.held) this.next();
      return;
    }
    for (let i = 0; i < this.queue.length; i++) {
      if (!this.queue[i].record) continue;
      it.sub = recordSub;
      this.queue[i] = it;
      this.dropQueuedRecords();
      return;
    }
    this.enqueue(it);
  }

  /** Drop everything: shown and waiting (a new field: QA R3-30). */
  clear(): void {
    this.queue.length = 0;
    this.cur = null;
    this.left = 0;
    this.vis.set(false);
    this.anim.stop();
  }

  private enqueue(it: BannerItem): void {
    if (this.queue.length >= 3) this.queue.shift();
    this.queue.push(it);
    if (this.left <= 0 && !this.held) this.next();
  }

  private dropQueuedRecords(): void {
    for (let i = this.queue.length - 1; i >= 0; i--) if (this.queue[i].record) this.queue.splice(i, 1);
  }

  /** Merge a record into a layer banner on screen or waiting; false if there is none. */
  private mergeRecord(): boolean {
    if (this.left > 0 && this.cur && this.cur.layer) {
      this.cur.sub = this.cur.recordSub;
      this.sub.set(this.cur.sub);
      this.subVis.set(this.cur.sub.length > 0);
      return true;
    }
    for (const it of this.queue)
      if (it.layer) {
        it.sub = it.recordSub;
        return true;
      }
    return false;
  }

  private next(): void {
    const it = this.queue.shift();
    this.cur = it ?? null;
    if (!it) {
      this.vis.set(false);
      this.anim.stop();
      return;
    }
    this.main.set(it.main);
    this.sub.set(it.sub);
    this.subVis.set(it.sub.length > 0);
    this.fit.set(Math.max(BANNER_FIT_MIN_CHARS, it.main.length));
    this.el.classList.toggle('is-record', it.record);
    this.vis.set(true);
    this.anim.play();
    this.left = BANNER_S;
  }

  /**
   * hold: the camera is on Gerald's face (QA R2-29: "THE VOID" and "GERALD" sat across his eyes).
   * No banner starts while held; one already showing goes back to the front of the queue and plays
   * in full once the hold ends.
   */
  update(dt: number, hold = false): void {
    this.held = hold;
    if (hold) {
      if (this.left > 0 && this.cur) {
        this.queue.unshift(this.cur);
        if (this.queue.length > 3) this.queue.pop();
        this.cur = null;
        this.left = 0;
        this.vis.set(false);
        this.anim.stop();
      }
      return;
    }
    if (this.left <= 0) {
      if (this.queue.length > 0) this.next();
      return;
    }
    this.left -= dt;
    if (this.left <= 0) this.next();
  }
}

/** Seconds the low caption stays up (inside the 3.5 s Gerald reveal hold; CSS animation 3 s too). */
export const CAPTION_S = 3;

/**
 * A low caption (QA R3-28): Gerald's title during his face shot. It sits in the bottom-centre
 * slot the HUD vacates for the reveal (.is-reveal hides the backpack column), so it never crosses
 * his eyes, and plays at once while the big banners wait out the hold.
 */
export class Caption {
  readonly el: HTMLElement;
  private readonly main: TextSlot;
  private readonly sub: TextSlot;
  private readonly subVis: Vis;
  private readonly vis: Vis;
  private readonly anim: Replay;
  private readonly fit: VarSlot;
  private left = 0;

  constructor(doc: Document, parent: HTMLElement) {
    this.el = h(doc, 'div', 'dh-caption dh-off');
    this.el.setAttribute('aria-live', 'polite');
    const m = h(doc, 'span', 'dh-caption__main');
    const s = h(doc, 'span', 'dh-caption__sub');
    add(this.el, m, s);
    parent.appendChild(this.el);
    this.main = new TextSlot(m);
    this.sub = new TextSlot(s);
    this.subVis = new Vis(s);
    this.vis = new Vis(this.el);
    this.vis.set(false);
    this.anim = new Replay(this.el, 'dh-caption');
    this.fit = new VarSlot(this.el, '--bn');
  }

  get showing(): boolean {
    return this.left > 0;
  }

  show(main: string, sub: string): void {
    this.main.set(main);
    this.sub.set(sub);
    this.subVis.set(sub.length > 0);
    this.fit.set(Math.max(BANNER_FIT_MIN_CHARS, main.length));
    this.vis.set(true);
    this.anim.play();
    this.left = CAPTION_S;
  }

  update(dt: number): void {
    if (this.left <= 0) return;
    this.left -= dt > 0 ? dt : 0;
    if (this.left <= 0) this.clear();
  }

  clear(): void {
    this.left = 0;
    this.vis.set(false);
    this.anim.stop();
  }
}

/** "2x ORE!" style burst after a rewarded ad pays out (SPEC §16 "visible reward animation"). */
export class RewardBurst {
  private readonly el: HTMLElement;
  private readonly txt: TextSlot;
  private readonly anim: Replay;
  constructor(doc: Document, parent: HTMLElement) {
    this.el = h(doc, 'div', 'dh-reward');
    const s = h(doc, 'span');
    add(this.el, icon(doc, ICON_STAR), s, icon(doc, ICON_COIN));
    parent.appendChild(this.el);
    this.txt = new TextSlot(s);
    this.anim = new Replay(this.el, 'dh-reward');
  }
  play(text: string): void {
    this.txt.set(text);
    this.anim.play();
  }
}

/**
 * One-line first-appearance hint for a signature mechanic (SPEC §3: "a one-line hint explains it").
 * While `hold` is true (the surface Inspector bubble covers this slot, QA R1-13) no hint starts,
 * and a hint already showing steps back to the front of the queue and plays in full afterwards.
 */
export class MechHint {
  readonly el: HTMLElement;
  private readonly txt: TextSlot;
  private readonly vis: Vis;
  private left = 0;
  private held = false;
  private cur = '';
  private readonly queue: string[] = [];
  /** Always-rendered live region: the hint box itself toggles visibility (mount it next to el). */
  readonly live: Announcer;
  constructor(doc: Document) {
    this.el = h(doc, 'div', 'dh-mechhint dh-off');
    this.live = new Announcer(doc);
    this.txt = new TextSlot(this.el);
    this.vis = new Vis(this.el);
    this.vis.set(false);
  }
  get showing(): boolean {
    return this.left > 0;
  }
  /** A hint is shown or waiting. */
  get pending(): boolean {
    return this.left > 0 || this.queue.length > 0;
  }
  show(text: string): void {
    if (this.left > 0 || this.held) {
      if (this.queue.length < 3) this.queue.push(text);
      return;
    }
    this.start(text);
  }
  private start(text: string): void {
    this.cur = text;
    this.txt.set(text);
    this.live.say(text);
    this.vis.set(true);
    this.left = 5;
  }
  update(dt: number, hold = false): void {
    this.held = hold;
    if (hold && this.left > 0) {
      this.queue.unshift(this.cur);
      if (this.queue.length > 3) this.queue.pop();
      this.left = 0;
      this.vis.set(false);
      return;
    }
    if (this.left <= 0) {
      if (!hold && this.queue.length > 0) this.start(this.queue.shift() as string);
      return;
    }
    this.left -= dt;
    if (this.left > 0) return;
    if (!hold && this.queue.length > 0) this.start(this.queue.shift() as string);
    else this.vis.set(false);
  }
}
