/**
 * Lane D. Tiny DOM toolkit for the HUD (SPEC §15, §18).
 *
 * Rules every UI module follows:
 *  - All DOM is built once (init / panel build); per-frame code only flips classes or writes
 *    text through the caching slots below, so nothing is written unless the value changed.
 *  - No layout reads (getBoundingClientRect, offsetWidth...) in per-frame code. The few reads we
 *    do happen inside one-off event handlers (a click, a sell), never in update().
 *  - Only a small DOM subset is used (createElement, classList, setAttribute, textContent,
 *    innerHTML for inline SVG, style.setProperty, addEventListener) so tests can run on the
 *    minimal fake DOM in ./dev/fakeDom.ts.
 */

export function h(doc: Document, tag: string, cls?: string, text?: string): HTMLElement {
  const el = doc.createElement(tag);
  if (cls) el.className = cls;
  if (text !== undefined) el.textContent = text;
  return el;
}

/** Append children and return the parent. */
export function add(parent: HTMLElement, ...kids: HTMLElement[]): HTMLElement {
  for (let i = 0; i < kids.length; i++) parent.appendChild(kids[i]);
  return parent;
}

/** A span holding inline SVG markup (icons.ts). */
export function icon(doc: Document, markup: string, cls = 'dh-ico'): HTMLElement {
  const el = doc.createElement('span');
  el.className = cls;
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = markup;
  return el;
}

export function testid(el: HTMLElement, id: string): HTMLElement {
  el.setAttribute('data-testid', id);
  return el;
}

/** Show/hide with the shared `dh-off` class (visibility hidden + fade, never just opacity 0). */
export function show(el: HTMLElement, on: boolean): void {
  el.classList.toggle('dh-off', !on);
}

export function clear(el: HTMLElement): void {
  el.textContent = '';
}

/**
 * Button factory. Pointer-activated buttons blur afterwards so a later Space press (dig) never
 * re-activates a hidden button. `onPress` runs after the audio-unlock hook.
 */
/** Per-document UI input lock: ui.ts sets it to "an ad is pending or playing" (QA R2-06). */
const LOCKS = new WeakMap<object, () => boolean>();

/** While `locked()` is true, no button() made for this document acts on a press. */
export function setInputLock(doc: Document, locked: () => boolean): void {
  LOCKS.set(doc, locked);
}

export function inputLocked(doc: Document): boolean {
  const f = LOCKS.get(doc);
  return !!f && f();
}

export function button(
  doc: Document,
  cls: string,
  label: string | null,
  onPress: (ev: Event) => void,
  unlock?: () => void,
): HTMLButtonElement {
  const b = doc.createElement('button') as HTMLButtonElement;
  b.type = 'button';
  b.className = 'dh-btn ' + cls;
  if (label !== null) b.textContent = label;
  b.addEventListener('click', (ev: Event) => {
    // An ad is up (CrazyGames: block player input until adFinished / adError): ignore the press.
    if (inputLocked(doc)) return;
    if (unlock) unlock();
    onPress(ev);
    const detail = (ev as MouseEvent).detail;
    if (typeof detail === 'number' && detail > 0 && typeof b.blur === 'function') b.blur();
  });
  return b;
}

/** Text node writer that only touches the DOM when the string changed. */
export class TextSlot {
  private last: string | null = null;
  constructor(readonly el: HTMLElement) {}
  set(s: string): void {
    if (s === this.last) return;
    this.last = s;
    this.el.textContent = s;
  }
  reset(): void {
    this.last = null;
  }
}

/**
 * Numeric text writer: formats (allocates a string) only when the number changed, so steady
 * values cost nothing at 10 Hz.
 */
export class NumSlot {
  private last = Number.NaN;
  constructor(
    readonly el: HTMLElement,
    private readonly fmt: (n: number) => string,
  ) {}
  set(n: number): boolean {
    if (n === this.last) return false;
    this.last = n;
    this.el.textContent = this.fmt(n);
    return true;
  }
  reset(): void {
    this.last = Number.NaN;
  }
}

/** Class toggler that remembers its state (no redundant classList writes). */
export class Flag {
  private last: boolean | null = null;
  constructor(
    readonly el: HTMLElement,
    private readonly cls: string,
  ) {}
  set(on: boolean): void {
    if (on === this.last) return;
    this.last = on;
    this.el.classList.toggle(this.cls, on);
  }
}

/** Visibility writer (dh-off) that remembers its state. */
export class Vis {
  private last: boolean | null = null;
  constructor(readonly el: HTMLElement) {}
  set(on: boolean): void {
    if (on === this.last) return;
    this.last = on;
    this.el.classList.toggle('dh-off', !on);
  }
  get on(): boolean {
    return this.last === true;
  }
}

/** CSS custom-property writer (numbers), only on change. */
export class VarSlot {
  private last = Number.NaN;
  constructor(
    readonly el: HTMLElement,
    private readonly name: string,
    private readonly unit = '',
  ) {}
  set(v: number): void {
    if (v === this.last) return;
    this.last = v;
    this.el.style.setProperty(this.name, v + this.unit);
  }
}

/**
 * Restart a CSS keyframe animation without a reflow: alternate between two identical keyframe
 * classes (`<base>-a` / `<base>-b`); switching animation-name restarts it.
 */
export class Replay {
  private flip = false;
  constructor(
    readonly el: HTMLElement,
    private readonly base: string,
  ) {}
  play(): void {
    this.flip = !this.flip;
    this.el.classList.remove(this.flip ? this.base + '-b' : this.base + '-a');
    this.el.classList.add(this.flip ? this.base + '-a' : this.base + '-b');
  }
  stop(): void {
    this.el.classList.remove(this.base + '-a');
    this.el.classList.remove(this.base + '-b');
  }
}

/** Hex colour (0xRRGGBB) to a CSS string. Used at build time only. */
export function hex(c: number): string {
  return '#' + (c & 0xffffff).toString(16).padStart(6, '0');
}

/**
 * A persistent, visually hidden live region (web-design-guidelines review, Roadmap Phase 2). A hint
 * shown and hidden with visibility:hidden leaves the accessibility tree, so its own role=status is
 * not reliably announced. say() writes the text (re-announcing a repeat by clearing first); clear()
 * empties it. Mount `el` somewhere always rendered; it is styled .dh-sr (1 px, clipped).
 */
export class Announcer {
  readonly el: HTMLElement;
  private last = '';
  constructor(doc: Document) {
    this.el = h(doc, 'span', 'dh-sr');
    this.el.setAttribute('role', 'status');
    this.el.setAttribute('aria-live', 'polite');
    this.el.setAttribute('aria-atomic', 'true');
  }
  say(text: string): void {
    if (text === this.last) this.el.textContent = '';
    this.last = text;
    this.el.textContent = text;
  }
  clear(): void {
    if (this.last === '') return;
    this.last = '';
    this.el.textContent = '';
  }
}
