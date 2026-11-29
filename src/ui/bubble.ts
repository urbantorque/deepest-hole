/**
 * Lane D. The Hole Inspector's speech (SPEC §11): underground, a walkie-talkie portrait bubble in
 * the bottom-left corner; at the surface, a speech bubble near the top. 3 s, non-blocking,
 * pointer-events none. Text comes from 'inspector:say' {key} via t(); params are read from
 * inspector.current() when it matches (the event payload has no params field yet).
 */
import { TextSlot, Vis, add, h, icon, testid } from './dom';
import { PORTRAIT_INSPECTOR } from './icons';
import { t } from './i18n';
import { fillLeftovers, type Params } from './kit';

export class InspectorBubble {
  readonly el: HTMLElement;
  private readonly txt: TextSlot;
  private readonly vis: Vis;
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
