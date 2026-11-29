/**
 * Lane D. Toasts (pooled, stacked), banners (layer entry, NEW DEPTH RECORD, events), the reward
 * burst and the one-line mechanic hint (SPEC §3, §14, §16).
 * All nodes are built once; showing one is a text write + class flip, timers run in update().
 */
import { Replay, TextSlot, Vis, add, h, icon } from './dom';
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
}

/** Big centre-top banners, one at a time (queue of 3). */
export class Banners {
  private readonly el: HTMLElement;
  private readonly main: TextSlot;
  private readonly sub: TextSlot;
  private readonly subVis: Vis;
  private readonly vis: Vis;
  private readonly anim: Replay;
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
  }

  show(main: string, sub: string, record = false): void {
    if (this.queue.length >= 3) this.queue.shift();
    this.queue.push({ main, sub, record });
    if (this.left <= 0 && !this.held) this.next();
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
    this.el.classList.toggle('is-record', it.record);
    this.vis.set(true);
    this.anim.play();
    this.left = 2.4;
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
  constructor(doc: Document) {
    this.el = h(doc, 'div', 'dh-mechhint dh-off');
    this.el.setAttribute('role', 'status');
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
