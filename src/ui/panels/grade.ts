/**
 * Lane D. Hole Grade stamp (SPEC §11.2): a red ink stamp thumps down with the letter (D..S) and
 * the Inspector's one-line verdict. Timing/once-only logic: logic/core.ts GradeFlow.
 */
import { Replay, TextSlot, Vis, add, h, testid } from '../dom';
import { t } from '../i18n';

export class GradeStamp {
  readonly el: HTMLElement;
  private readonly vis: Vis;
  private readonly letter: TextSlot;
  private readonly verdict: TextSlot;
  private readonly anim: Replay;

  constructor(doc: Document, parent: HTMLElement) {
    this.el = testid(h(doc, 'div', 'dh-stamp dh-off'), 'grade-stamp');
    this.el.setAttribute('role', 'status');
    this.el.setAttribute('aria-live', 'polite');
    const ring = h(doc, 'div', 'dh-stamp__ring');
    const letter = h(doc, 'span', 'dh-stamp__letter');
    add(ring, h(doc, 'span', 'dh-stamp__label', t('grade.label')), letter);
    const slip = h(doc, 'div', 'dh-stamp__verdict');
    const verdict = h(doc, 'span');
    add(slip, h(doc, 'small', undefined, t('grade.by')), verdict);
    add(this.el, ring, slip);
    parent.appendChild(this.el);
    this.vis = new Vis(this.el);
    this.vis.set(false);
    this.letter = new TextSlot(letter);
    this.verdict = new TextSlot(verdict);
    this.anim = new Replay(this.el, 'dh-stamp');
  }

  show(grade: string, verdict: string): void {
    this.letter.set(grade);
    this.verdict.set(verdict);
    this.vis.set(true);
    this.anim.play();
  }

  /** Update text without restarting the thump (a second stamp event during the same stamp). */
  setText(grade: string, verdict: string): void {
    this.letter.set(grade);
    this.verdict.set(verdict);
  }

  hide(): void {
    this.vis.set(false);
  }
}
