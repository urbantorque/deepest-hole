/**
 * Lane D. The Hole Inspector's speech (SPEC §11): underground, a walkie-talkie portrait bubble in
 * the bottom-left corner; at the surface, a speech bubble near the top. 3 s, non-blocking,
 * pointer-events none. Text comes from 'inspector:say' {key} via t(); params are read from
 * inspector.current() when it matches (the event payload has no params field yet).
 */
import { Flag, TextSlot, VarSlot, Vis, add, h, icon, testid } from './dom';
import { PORTRAIT_INSPECTOR } from './icons';
import { t } from './i18n';
import { fillLeftovers, type Params } from './kit';

/**
 * Short screens (QA R2-09): at 800x450 the bottom-centre surface slot sits on the miner. There the
 * surface bubble is anchored beside the Inspector above the grass line instead, on the side away
 * from the miner: (--bx, --by) is the bubble's bottom corner nearest the Inspector, in CSS px from
 * render.worldToScreen (pure maths, no layout reads). Chosen when a line starts, never mid-line.
 */
export class InspectorBubble {
  readonly el: HTMLElement;
  private readonly txt: TextSlot;
  private readonly vis: Vis;
  private readonly bx: VarSlot;
  private readonly by: VarSlot;
  private readonly anchored: Flag;
  private readonly anchorRight: Flag;
  private left = 0;
  private surface = false;

  constructor(
    doc: Document,
    parent: HTMLElement,
    private readonly durS: number,
  ) {
    this.el = testid(h(doc, 'div', 'dh-bubble dh-off'), 'inspector-bubble');
    this.el.setAttribute('role', 'status');
    this.el.setAttribute('aria-live', 'polite');
    const radio = h(doc, 'div', 'dh-radio');
    radio.appendChild(icon(doc, PORTRAIT_INSPECTOR));
    const speech = h(doc, 'div', 'dh-speech');
    const who = h(doc, 'span', 'dh-speech__who', t('insp.name'));
    const line = h(doc, 'span', 'dh-speech__line');
    add(speech, who, line);
    add(this.el, radio, speech);
    parent.appendChild(this.el);
    this.txt = new TextSlot(line);
    this.vis = new Vis(this.el);
    this.vis.set(false);
    this.bx = new VarSlot(this.el, '--bx', 'px');
    this.by = new VarSlot(this.el, '--by', 'px');
    this.anchored = new Flag(this.el, 'is-anchored');
    this.anchorRight = new Flag(this.el, 'is-anchor-right');
  }

  /**
   * Anchor the surface bubble at a screen point (its bottom corner nearest the Inspector). side
   * 'left': the bubble extends to the left of the point; 'right': to the right.
   */
  setAnchor(x: number, y: number, side: 'left' | 'right'): void {
    this.bx.set(Math.round(x));
    this.by.set(Math.round(y));
    this.anchorRight.set(side === 'right');
    this.anchored.set(true);
  }

  clearAnchor(): void {
    this.anchored.set(false);
  }

  say(key: string, params: Params | undefined, atSurface: boolean): void {
    this.txt.set(fillLeftovers(t(key, params)));
    this.setSurface(atSurface);
    this.vis.set(true);
    this.left = this.durS;
  }

  get showing(): boolean {
    return this.left > 0;
  }

  /** Showing a line in the surface position (bottom centre, over the mechanic-hint slot). */
  get showingSurface(): boolean {
    return this.left > 0 && this.surface;
  }

  setSurface(on: boolean): void {
    if (on === this.surface) return;
    this.surface = on;
    this.el.classList.toggle('is-surface', on);
  }

  update(dt: number): void {
    if (this.left <= 0) return;
    this.left -= dt;
    if (this.left <= 0) this.vis.set(false);
  }

  hide(): void {
    this.left = 0;
    this.vis.set(false);
  }
}
