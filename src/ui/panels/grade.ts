/**
 * Lane D. Hole Grade stamp (SPEC §11.2): a red ink stamp thumps down with the letter (D..S) and
 * the Inspector's one-line verdict. Timing/once-only logic: logic/core.ts GradeFlow.
 *
 * Roadmap Phase 8: the big stamp is for the first stamp and record trips (the best grade score so
 * far; a "Personal best" ribbon says so). Every other trip gets GradeChip, a short stamp in the
 * top-left corner that shows as the hub opens (the HUD's plaque steps aside there) and never holds
 * anything up.
 */
import { Replay, TextSlot, Vis, add, h, testid } from '../dom';
import { t } from '../i18n';

export class GradeStamp {
  readonly el: HTMLElement;
  private readonly vis: Vis;
  private readonly letter: TextSlot;
  private readonly verdict: TextSlot;
  private readonly anim: Replay;
  private readonly best: Vis;

  constructor(doc: Document, parent: HTMLElement) {
    this.el = testid(h(doc, 'div', 'dh-stamp dh-off'), 'grade-stamp');
    this.el.setAttribute('role', 'status');
    this.el.setAttribute('aria-live', 'polite');
    const ring = h(doc, 'div', 'dh-stamp__ring');
    const letter = h(doc, 'span', 'dh-stamp__letter');
    add(ring, h(doc, 'span', 'dh-stamp__label', t('grade.label')), letter);
    const best = testid(h(doc, 'div', 'dh-stamp__best', t('grade.best')), 'grade-best');
    const slip = h(doc, 'div', 'dh-stamp__verdict');
    const verdict = h(doc, 'span');
    add(slip, h(doc, 'small', undefined, t('grade.by')), verdict);
    add(this.el, ring, best, slip);
    parent.appendChild(this.el);
    this.vis = new Vis(this.el);
    this.vis.set(false);
    this.best = new Vis(best);
    this.best.set(false);
    this.letter = new TextSlot(letter);
    this.verdict = new TextSlot(verdict);
    this.anim = new Replay(this.el, 'dh-stamp');
  }

  show(grade: string, verdict: string, record = false): void {
    this.letter.set(grade);
    this.verdict.set(verdict);
    this.best.set(record);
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

/** Roadmap Phase 8: the short stamp (see the header). */
export class GradeChip {
  readonly el: HTMLElement;
  private readonly vis: Vis;
  private readonly letter: TextSlot;
  private readonly verdict: TextSlot;
  private readonly anim: Replay;
  private readonly labelSlot: TextSlot;
  private left = 0;

  constructor(doc: Document, parent: HTMLElement) {
    this.el = testid(h(doc, 'div', 'dh-gchip dh-off'), 'grade-chip');
    this.el.setAttribute('role', 'status');
    this.el.setAttribute('aria-live', 'polite');
    const ring = h(doc, 'div', 'dh-gchip__ring');
    ring.setAttribute('aria-hidden', 'true');
    const letter = h(doc, 'span', 'dh-gchip__letter');
    add(ring, letter);
    const slip = h(doc, 'div', 'dh-gchip__verdict');
    const label = h(doc, 'small');
    const verdict = h(doc, 'span');
    add(slip, label, verdict);
    add(this.el, ring, slip);
    parent.appendChild(this.el);
    this.vis = new Vis(this.el);
    this.vis.set(false);
    this.letter = new TextSlot(letter);
    this.verdict = new TextSlot(verdict);
    // The label carries the letter for screen readers (the ring is decorative).
    this.labelSlot = new TextSlot(label);
    this.anim = new Replay(this.el, 'dh-gchip');
  }

  get showing(): boolean {
    return this.left > 0;
  }

  show(grade: string, verdict: string, seconds: number): void {
    this.letter.set(grade);
    this.labelSlot.set(t('grade.short', { grade }));
    this.verdict.set(verdict);
    this.left = seconds > 0 ? seconds : 0;
    this.vis.set(this.left > 0);
    this.anim.play();
  }

  /** Render dt: it goes after its seconds. */
  update(dt: number): void {
    if (this.left <= 0) return;
    this.left -= dt > 0 ? dt : 0;
    if (this.left <= 0) this.hide();
  }

  hide(): void {
    this.left = 0;
    this.vis.set(false);
  }
}
