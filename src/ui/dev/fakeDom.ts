/**
 * Lane D. A minimal fake DOM for unit tests (vitest runs in node, no jsdom; SPEC §19 allows no
 * extra dev dependencies). Supports exactly the subset the UI uses (see src/ui/dom.ts).
 * Never imported by production code.
 */

type Listener = (ev: FakeEvent) => void;

export class FakeEvent {
  target: FakeElement | FakeWindow | null = null;
  defaultPrevented = false;
  cancelable = true;
  detail = 0;
  constructor(
    readonly type: string,
    init: Partial<{ key: string; code: string; detail: number }> = {},
  ) {
    Object.assign(this, init);
  }
  key = '';
  code = '';
  preventDefault(): void {
    this.defaultPrevented = true;
  }
  stopPropagation(): void {}
}

class Emitter {
  private readonly map = new Map<string, Listener[]>();
  addEventListener(type: string, fn: Listener): void {
    let a = this.map.get(type);
    if (!a) this.map.set(type, (a = []));
    a.push(fn);
  }
  removeEventListener(type: string, fn: Listener): void {
    const a = this.map.get(type);
    if (!a) return;
    const i = a.indexOf(fn);
    if (i >= 0) a.splice(i, 1);
  }
  protected fire(ev: FakeEvent): void {
    const a = this.map.get(ev.type);
    if (a) for (const fn of a.slice()) fn(ev);
  }
}

class FakeClassList {
  constructor(private readonly el: FakeElement) {}
  private get set(): Set<string> {
    return this.el._classes;
  }
  add(...names: string[]): void {
    for (const n of names) if (n) this.set.add(n);
  }
  remove(...names: string[]): void {
    for (const n of names) this.set.delete(n);
  }
  toggle(name: string, force?: boolean): boolean {
    const on = force === undefined ? !this.set.has(name) : force;
    if (on) this.set.add(name);
    else this.set.delete(name);
    return on;
  }
  contains(name: string): boolean {
    return this.set.has(name);
  }
}

class FakeStyle {
  [k: string]: unknown;
  readonly _props = new Map<string, string>();
  setProperty(name: string, value: string): void {
    this._props.set(name, value);
  }
  getPropertyValue(name: string): string {
    return this._props.get(name) ?? '';
  }
  removeProperty(name: string): void {
    this._props.delete(name);
  }
}

export class FakeElement extends Emitter {
  readonly nodeType = 1;
  readonly tagName: string;
  readonly children: FakeElement[] = [];
  parentElement: FakeElement | null = null;
  readonly _classes = new Set<string>();
  readonly classList = new FakeClassList(this);
  readonly style = new FakeStyle();
  readonly attrs = new Map<string, string>();
  private _text = '';
  private _html = '';
  /** Number of textContent writes (tests: HUD throttle). */
  textWrites = 0;
  scrollTop = 0;
  disabled = false;
  type = '';
  src = '';
  alt = '';
  constructor(
    tag: string,
    readonly ownerDocument: FakeDocument,
  ) {
    super();
    this.tagName = tag.toUpperCase();
  }
  get parentNode(): FakeElement | null {
    return this.parentElement;
  }
  get className(): string {
    return [...this._classes].join(' ');
  }
  set className(v: string) {
    this._classes.clear();
    for (const c of v.split(/\s+/)) if (c) this._classes.add(c);
  }
  get id(): string {
    return this.attrs.get('id') ?? '';
  }
  get firstChild(): FakeElement | null {
    return this.children[0] ?? null;
  }
  get lastChild(): FakeElement | null {
    return this.children[this.children.length - 1] ?? null;
  }
  appendChild<T extends FakeElement>(c: T): T {
    if (c.parentElement) c.parentElement.removeChild(c);
    this.children.push(c);
    c.parentElement = this;
    return c;
  }
  insertBefore<T extends FakeElement>(c: T, ref: FakeElement | null): T {
    if (c.parentElement) c.parentElement.removeChild(c);
    const i = ref ? this.children.indexOf(ref) : -1;
    if (i < 0) this.children.push(c);
    else this.children.splice(i, 0, c);
    c.parentElement = this;
    return c;
  }
  removeChild<T extends FakeElement>(c: T): T {
    const i = this.children.indexOf(c);
    if (i >= 0) this.children.splice(i, 1);
    c.parentElement = null;
    return c;
  }
  remove(): void {
    if (this.parentElement) this.parentElement.removeChild(this);
  }
  get textContent(): string {
    if (this.children.length === 0) return this._text;
    return this._text + this.children.map((c) => c.textContent).join('');
  }
  set textContent(v: string) {
    for (const c of this.children) c.parentElement = null;
    this.children.length = 0;
    this._text = v ?? '';
    this._html = '';
    this.textWrites++;
  }
  get innerHTML(): string {
    return this._html;
  }
  set innerHTML(v: string) {
    for (const c of this.children) c.parentElement = null;
    this.children.length = 0;
    this._text = '';
    this._html = v;
  }
  setAttribute(k: string, v: string): void {
    this.attrs.set(k, String(v));
  }
  getAttribute(k: string): string | null {
    return this.attrs.get(k) ?? null;
  }
  removeAttribute(k: string): void {
    this.attrs.delete(k);
  }
  hasAttribute(k: string): boolean {
    return this.attrs.has(k);
  }
  dispatchEvent(ev: FakeEvent): boolean {
    ev.target = ev.target ?? this;
    this.fire(ev);
    return !ev.defaultPrevented;
  }
  click(): void {
    if (this.disabled) return;
    this.dispatchEvent(new FakeEvent('click', { detail: 1 }));
  }
  blur(): void {}
  focus(): void {}
  getBoundingClientRect(): { left: number; top: number; width: number; height: number; right: number; bottom: number } {
    return { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 };
  }
  /** Depth-first walk. */
  *walk(): Generator<FakeElement> {
    yield this;
    for (const c of this.children) yield* c.walk();
  }
  querySelectorAll(sel: string): FakeElement[] {
    const m = /^\[([\w-]+)(?:="([^"]*)")?\]$/.exec(sel);
    if (!m) throw new Error('fakeDom: unsupported selector ' + sel);
    const out: FakeElement[] = [];
    for (const e of this.walk()) {
      if (e === this) continue;
      const v = e.attrs.get(m[1]);
      if (v !== undefined && (m[2] === undefined || v === m[2])) out.push(e);
    }
    return out;
  }
  querySelector(sel: string): FakeElement | null {
    return this.querySelectorAll(sel)[0] ?? null;
  }
}

export class FakeWindow extends Emitter {
  innerWidth = 1280;
  innerHeight = 720;
  dispatchEvent(ev: FakeEvent): boolean {
    ev.target = this;
    this.fire(ev);
    return !ev.defaultPrevented;
  }
}

export class FakeDocument {
  readonly defaultView = new FakeWindow();
  readonly head: FakeElement;
  readonly body: FakeElement;
  constructor() {
    this.head = new FakeElement('head', this);
    this.body = new FakeElement('body', this);
  }
  createElement(tag: string): FakeElement {
    return new FakeElement(tag, this);
  }
  getElementById(id: string): FakeElement | null {
    for (const root of [this.head, this.body]) for (const e of root.walk()) if (e.attrs.get('id') === id) return e;
    return null;
  }
}

/** A #ui root attached to a fresh fake document, typed as the real DOM for createUi(). */
export function fakeRoot(w = 1280, hgt = 720): { doc: FakeDocument; root: FakeElement; asHtml: HTMLElement } {
  const doc = new FakeDocument();
  doc.defaultView.innerWidth = w;
  doc.defaultView.innerHeight = hgt;
  const root = doc.createElement('div');
  root.setAttribute('id', 'ui');
  doc.body.appendChild(root);
  return { doc, root, asHtml: root as unknown as HTMLElement };
}

/** Visible = no ancestor (or self) hidden with the UI's dh-off / dh-gone / is-capture classes. */
export function isShown(el: FakeElement | null): boolean {
  for (let e = el; e; e = e.parentElement) {
    if (e._classes.has('dh-off') || e._classes.has('dh-gone') || e._classes.has('is-capture')) return false;
  }
  return !!el;
}

export function byTestId(root: FakeElement, id: string): FakeElement | null {
  return root.querySelector('[data-testid="' + id + '"]');
}
