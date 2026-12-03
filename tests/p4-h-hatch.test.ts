/**
 * Roadmap Phase 4, lane H: the hatch overlay's timeline and caption card (src/ui/panels/hatch.ts)
 * on the fake DOM: the rarity build-up schedule per rarity, 'hatch:stage' / 'hatch:reveal' (once per
 * hatch), skip, continue, auto-close, the queue, Esc / Enter / the button, the stage-or-sticker
 * decision, focus, and the debug preview.
 */
import { describe, expect, it } from 'vitest';
import { BALANCE } from '../src/config/balance';
import type { GameEvents } from '../src/core/events';
import { FakeEvent, type FakeElement } from '../src/ui/dev/fakeDom';
import { harness, byClass } from '../src/ui/dev/harness';
import { buildUpTimes } from '../src/ui/panels/hatch';
import { en } from '../src/ui/i18n/en';

const H = BALANCE.showcase.hatch;

type Ev = { name: string; phase?: string; step?: number; stage?: boolean; species?: number; rarity?: number; t: number };

function setup(opts: { staged?: boolean; atSurface?: boolean } = {}) {
  let now = 0;
  const h = harness({
    configure: (ctx) => {
      if (opts.staged) ctx.render.stats = () => ({ drawCalls: 42, triangles: 1000, dpr: 1, chunks: 3 });
      if (opts.atSurface === false) (ctx.player as { atSurface: boolean }).atSurface = false;
    },
  });
  const events: Ev[] = [];
  h.ctx.bus.on('hatch:stage', (p) => events.push({ name: 'stage', phase: p.phase, step: p.step, stage: p.stage, rarity: p.rarity, t: now }));
  h.ctx.bus.on('hatch:reveal', (p) => events.push({ name: 'reveal', species: p.species, rarity: p.rarity, t: now }));
  const step = (s: number, fps = 60) => {
    const n = Math.round(s * fps);
    for (let i = 0; i < n; i++) {
      now += 1 / fps;
      h.ui.update(1 / fps);
    }
  };
  const hatch = (species: number, rarity: number, kind: GameEvents['hatch:start']['kind'] = 'dirt') => {
    h.ctx.bus.emit('hatch:start', { eggId: 1, kind });
    h.ctx.bus.emit('pet:hatched', { petId: 2, species, rarity });
  };
  const panel = () => h.tid('hatch-panel') as FakeElement;
  const root = () => panel().parentElement as FakeElement;
  const go = () => h.tid('hatch-continue') as FakeElement;
  const of = (phase: string) => events.filter((e) => e.name === 'stage' && e.phase === phase);
  const reveals = () => events.filter((e) => e.name === 'reveal');
  return { ...h, events, step, hatch, panel, root, go, of, reveals, now: () => now };
}

describe('lane H hatch: the rarity build-up schedule', () => {
  it('one beat per rarity from Common up to the pet, each later than the last, so a Legendary takes longest', () => {
    let lastReveal = 0;
    for (let r = 0; r <= 4; r++) {
      const b = buildUpTimes(r, H);
      expect(b.steps.length).toBe(r + 1);
      expect(b.steps[0]).toBeCloseTo(H.eggS);
      for (let k = 1; k < b.steps.length; k++) expect(b.steps[k] - b.steps[k - 1]).toBeCloseTo(H.stepS + (k - 1) * H.stepGrowS);
      expect(b.crackAt).toBeCloseTo(b.steps[r] + H.crackAfterS);
      expect(b.revealAt).toBeCloseTo(b.crackAt + H.burstAfterS);
      expect(b.revealAt).toBeGreaterThan(lastReveal);
      lastReveal = b.revealAt;
    }
    // A Common reveals about when the old sticker did (1.75 s); a Legendary under 4 s.
    expect(buildUpTimes(0, H).revealAt).toBeLessThan(1.75);
    expect(buildUpTimes(4, H).revealAt).toBeLessThan(4);
    // Out-of-range rarities clamp.
    expect(buildUpTimes(9, H).steps.length).toBe(5);
    expect(buildUpTimes(-2, H).steps.length).toBe(1);
  });
});

describe('lane H hatch: the overlay timeline', () => {
  it('plays egg, every step in order on time, crack, one reveal, then end, for every rarity', () => {
    for (let r = 0; r <= 4; r++) {
      const s = setup();
      s.hatch(3, r);
      expect(s.gate).toEqual(['+panel:hatch']);
      expect(s.of('egg').length).toBe(1);
      const b = buildUpTimes(r, H);
      s.step(b.revealAt + 0.1);
      const steps = s.of('step');
      expect(steps.map((e) => e.step)).toEqual(Array.from({ length: r + 1 }, (_, k) => k));
      for (let k = 0; k <= r; k++) expect(Math.abs(steps[k].t - b.steps[k])).toBeLessThan(0.02);
      expect(s.of('crack').length).toBe(1);
      expect(Math.abs(s.of('crack')[0].t - b.crackAt)).toBeLessThan(0.02);
      expect(s.reveals()).toEqual([{ name: 'reveal', species: 3, rarity: r, t: s.reveals()[0].t }]);
      expect(Math.abs(s.reveals()[0].t - b.revealAt)).toBeLessThan(0.02);
      expect(s.panel().classList.contains('is-reveal')).toBe(true);
      expect(s.of('end').length).toBe(0);
      // Auto-close after the reveal has been up autoCloseS.
      s.step(H.autoCloseS + 0.1);
      expect(s.of('end').length).toBe(1);
      expect(s.reveals().length).toBe(1);
      expect(s.gate).toEqual(['+panel:hatch', '-panel:hatch']);
      // The meter lit exactly the pips up to the pet's rarity.
      const pips = s.panel().children.find((c) => c.classList.contains('dh-hatchx__meter'))!.children;
      expect(pips.map((p) => p.classList.contains('is-on'))).toEqual([0, 1, 2, 3, 4].map((k) => k <= r));
    }
  });

  it('ignores a tap before 1 s; from 1 s a tap jumps to the reveal (no more steps); one reveal however many taps', () => {
    const s = setup();
    s.hatch(0, 4);
    s.step(0.5);
    s.root().click();
    s.root().click();
    expect(s.reveals().length).toBe(0);
    expect(s.go().classList.contains('dh-off')).toBe(true);
    s.step(0.55);
    expect(s.go().classList.contains('dh-off')).toBe(false);
    expect(s.go().textContent).toBe(en['hatch.skip']);
    const stepsBefore = s.of('step').length;
    expect(stepsBefore).toBe(1); // only Common so far
    s.root().click();
    expect(s.reveals().length).toBe(1);
    expect(s.reveals()[0].rarity).toBe(4);
    // Every pip up to Legendary lights at once on a skip.
    const pips = s.panel().children.find((c) => c.classList.contains('dh-hatchx__meter'))!.children;
    expect(pips.every((p) => p.classList.contains('is-on'))).toBe(true);
    s.root().click(); // too soon after the reveal: ignored
    s.step(4);
    expect(s.of('step').length).toBe(stepsBefore);
    expect(s.of('crack').length).toBe(0);
    expect(s.reveals().length).toBe(1);
    expect(s.go().textContent).toBe(en['hatch.continue']);
    s.root().click();
    expect(s.of('end').length).toBe(1);
    expect(s.gate).toEqual(['+panel:hatch', '-panel:hatch']);
  });

  it('continues with the button, Esc, or Enter on the card; the button press does not also count as a backdrop tap', () => {
    const s = setup();
    s.hatch(1, 1);
    s.step(1.05);
    s.go().click();
    expect(s.reveals().length).toBe(1);
    s.step(H.continueAfterS + 0.05);
    s.doc.defaultView.dispatchEvent(new FakeEvent('keydown', { key: 'Escape', code: 'Escape' }));
    expect(s.of('end').length).toBe(1);

    s.hatch(2, 0);
    s.step(1.05);
    const ev = new FakeEvent('keydown', { key: 'Enter', code: 'Enter' });
    ev.target = s.panel();
    s.panel().dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    expect(s.reveals().length).toBe(2);
  });

  it('queues hatches: one panel, each reveal in turn, end once at the very end; "Next egg" while more wait', () => {
    const s = setup();
    s.hatch(0, 0);
    s.hatch(5, 2, 'stone');
    s.hatch(9, 4, 'crystal');
    expect(s.of('egg').length).toBe(1);
    s.step(buildUpTimes(0, H).revealAt + 0.05);
    expect(s.go().textContent).toBe(en['hatch.next']);
    s.step(H.continueAfterS);
    s.root().click();
    expect(s.of('egg').length).toBe(2);
    expect(s.panel().textContent).toContain('Stone Egg');
    s.step(buildUpTimes(2, H).revealAt + 0.05);
    expect(s.go().textContent).toBe(en['hatch.next']);
    s.step(H.autoCloseS);
    expect(s.of('egg').length).toBe(3);
    s.step(1.05);
    s.root().click();
    s.step(H.continueAfterS + 0.05);
    expect(s.go().textContent).toBe(en['hatch.continue']);
    s.root().click();
    expect(s.reveals().map((e) => [e.species, e.rarity])).toEqual([
      [0, 0],
      [5, 2],
      [9, 4],
    ]);
    expect(s.of('end').length).toBe(1);
    expect(s.gate).toEqual(['+panel:hatch', '-panel:hatch']);
  });

  it('keeps at most queueMax hatches waiting behind the one on screen', () => {
    const s = setup();
    for (let i = 0; i < H.queueMax + 4; i++) s.hatch(0, 0);
    let guard = 0;
    while (s.of('end').length === 0 && guard++ < 50) {
      s.step(1.6);
      s.step(H.continueAfterS);
      s.root().click();
    }
    expect(s.reveals().length).toBe(1 + H.queueMax);
  });

  it('tells the pet only at the reveal: the details are hidden from screen readers before it and announced once', () => {
    const s = setup();
    s.hatch(0, 2);
    const info = byClass(s.panel(), 'dh-hatch__info')!;
    expect(info.getAttribute('aria-hidden')).toBe('true');
    const live = byClass(s.panel(), 'dh-sr')!;
    expect(live.textContent).toBe('');
    s.step(buildUpTimes(2, H).revealAt + 0.05);
    expect(info.getAttribute('aria-hidden')).toBeNull();
    expect(live.textContent).toContain('Mole Pup');
    expect(live.textContent).toContain('Rare');
    expect(s.panel().getAttribute('role')).toBe('dialog');
    expect(s.panel().getAttribute('aria-modal')).toBe('true');
  });

  it('takes focus when it opens (the card gets tabindex -1 for it)', () => {
    const s = setup();
    s.hatch(0, 0);
    s.step(0.05);
    expect(s.panel().getAttribute('tabindex')).toBe('-1');
  });
});

describe('lane H hatch: the 3D stage or the 2D sticker', () => {
  it('without WebGL (no draw calls) it is the sticker: the 2D stage shows the pet icon', () => {
    const s = setup();
    s.hatch(4, 1);
    expect(s.of('egg')[0].stage).toBe(false);
    expect(s.panel().classList.contains('is-sticker')).toBe(true);
    expect(s.root().classList.contains('is-stage')).toBe(false);
    const pet = byClass(s.panel(), 'dh-hatch__pet')!;
    expect(pet.children[0].classList.contains('dh-portrait')).toBe(true);
    expect(pet.children[0].innerHTML).toContain('<svg');
  });

  it('with WebGL on the lawn it is the stage: caption card only, the stage flag on every event', () => {
    const s = setup({ staged: true });
    s.hatch(4, 3);
    s.step(buildUpTimes(3, H).revealAt + 0.05);
    s.step(H.continueAfterS);
    s.root().click();
    expect(s.panel().classList.contains('is-stage')).toBe(true);
    expect(s.root().classList.contains('is-stage')).toBe(true);
    for (const e of s.events.filter((x) => x.name === 'stage')) expect(e.stage).toBe(true);
  });

  it('underground (debug) it is the sticker even with WebGL; the debug preview can force the sticker too', () => {
    const s = setup({ staged: true, atSurface: false });
    s.hatch(0, 0);
    expect(s.of('egg')[0].stage).toBe(false);
    const t = setup({ staged: true });
    t.ctx.bus.emit('hatch:preview', { kind: 'void', species: 12, rarity: 4, sticker: true });
    expect(t.gate).toEqual(['+panel:hatch']);
    expect(t.of('egg')[0].stage).toBe(false);
    expect(t.panel().textContent).toContain('Void Egg');
    t.step(buildUpTimes(4, H).revealAt + 0.05);
    expect(t.reveals()[0]).toMatchObject({ species: 12, rarity: 4 });
  });

  it('a queued hatch that cannot be staged after one that was lets the stage go first', () => {
    const s = setup({ staged: true });
    s.hatch(0, 0);
    s.ctx.bus.emit('hatch:preview', { kind: 'dirt', species: 1, rarity: 0, sticker: true });
    s.step(buildUpTimes(0, H).revealAt + 0.05);
    s.step(H.continueAfterS);
    s.root().click();
    const phases = s.events.filter((e) => e.name === 'stage').map((e) => e.phase + ':' + e.stage);
    expect(phases.slice(-2)).toEqual(['end:true', 'egg:false']);
  });
});
