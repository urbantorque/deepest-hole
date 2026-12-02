/**
 * Roadmap Phase 3, lane G: the UI on the fake DOM. The Rebirth tab's twist picker and its Wake
 * Gerald (now the finale's request), the finale overlay driven by the real characters/finale
 * (mouse, keyboard, skip, the reward card, the hand-over), and the overlay mounted by createUi
 * with the twist toast on arrival.
 */
import { describe, expect, it } from 'vitest';
import { createCharacters, type CharactersImpl } from '../src/characters/characters';
import { BALANCE } from '../src/config/balance';
import { twistOffers } from '../src/content/twists';
import { SPAWN_X } from '../src/core/field';
import { createTestCtx, type FakeWorld } from '../src/core/testing';
import { applyRebirthToState } from '../src/economy/rebirth';
import { FakeEvent, byTestId, fakeRoot, isShown, type FakeElement } from '../src/ui/dev/fakeDom';
import { en } from '../src/ui/i18n/en';
import type { Kit } from '../src/ui/kit';
import { FinaleOverlay } from '../src/ui/panels/finale';
import { RebirthTab } from '../src/ui/panels/rebirthTab';
import { createUi } from '../src/ui/ui';

const F = BALANCE.ladder.finale;
const DT = 1 / 60;

function kitRig(seen = true) {
  const ctx = createTestCtx();
  ctx.state.geraldSeen = seen;
  const { doc, root } = fakeRoot();
  const toasts: string[] = [];
  const kit: Kit = {
    ctx,
    doc: doc as unknown as Document,
    unlock() {},
    isTouch: () => false,
    toast: (k) => void toasts.push(k),
    reward() {},
  };
  return { ctx, doc, root, kit, toasts };
}

function textOf(el: FakeElement | null): string {
  if (!el) return '';
  let s = '';
  for (const e of el.walk()) if (e.children.length === 0) s += e.textContent + ' ';
  return s;
}

describe('Rebirth tab: the twist picker and Wake Gerald', () => {
  it('locked before Gerald: no picker', () => {
    const r = kitRig(false);
    const tab = new RebirthTab(r.kit, () => {});
    r.root.appendChild(tab.root as unknown as FakeElement);
    tab.refresh();
    expect(isShown(byTestId(r.root, 'rebirth-twist-0'))).toBe(false);
  });

  it('shows the next field’s two offers, the first picked by default; a press picks the other', () => {
    const r = kitRig();
    const picked: string[] = [];
    r.ctx.bus.on('twist:picked', (p) => picked.push(p.twist));
    const tab = new RebirthTab(r.kit, () => {});
    r.root.appendChild(tab.root as unknown as FakeElement);
    tab.refresh();
    const offers = [...twistOffers(r.ctx.state.fieldNumber + 1)];
    const b0 = byTestId(r.root, 'rebirth-twist-0')!;
    const b1 = byTestId(r.root, 'rebirth-twist-1')!;
    expect(isShown(b0)).toBe(true);
    expect(textOf(b0)).toContain(en['twist.' + offers[0] + '.name']);
    expect(textOf(b0)).toContain(en['twist.' + offers[0] + '.desc']);
    expect(textOf(b1)).toContain(en['twist.' + offers[1] + '.name']);
    expect(b0.getAttribute('aria-pressed')).toBe('true');
    expect(b1.getAttribute('aria-pressed')).toBe('false');
    b1.click();
    expect(r.ctx.state.twistPick).toBe(offers[1]);
    expect(picked).toEqual([offers[1]]);
    expect(b1.getAttribute('aria-pressed')).toBe('true');
    expect(b0.getAttribute('aria-pressed')).toBe('false');
    expect(b1._classes.has('is-picked')).toBe(true);
  });

  it('shows this field’s twist and the snacks waiting for Gerald', () => {
    const r = kitRig();
    r.ctx.state.twist = 'goldVeins';
    r.ctx.state.snacks = 2;
    const tab = new RebirthTab(r.kit, () => {});
    r.root.appendChild(tab.root as unknown as FakeElement);
    tab.refresh();
    const all = textOf(r.root);
    expect(all).toContain(en['twist.goldVeins.name']);
    expect(all).toContain(en['rebirth.snacks'].replace('{n}', '2'));
  });

  it('Wake Gerald (two taps) asks for the finale, not the bare cinematic, and closes the hub', () => {
    const r = kitRig();
    const got: string[] = [];
    r.ctx.bus.on('finale:request', () => got.push('finale'));
    r.ctx.bus.on('rebirth:request', () => got.push('rebirth'));
    let closed = 0;
    const tab = new RebirthTab(r.kit, () => void closed++);
    r.root.appendChild(tab.root as unknown as FakeElement);
    tab.refresh();
    const wake = byTestId(r.root, 'rebirth-wake')!;
    wake.click();
    expect(got).toEqual([]);
    expect(textOf(wake)).toContain(en['rebirth.confirm']);
    wake.click();
    expect(got).toEqual(['finale']);
    expect(closed).toBe(1);
  });
});

function overlayRig(snacks = 0) {
  const r = kitRig();
  const ctx = r.ctx;
  ctx.state.snacks = snacks;
  const gate: string[] = [];
  ctx.gameplay = { block: (x) => void gate.push('+' + x), unblock: (x) => void gate.push('-' + x), active: true, begin: () => {} };
  ctx.economy.applyRebirth = () => applyRebirthToState(ctx.state, BALANCE);
  (ctx.world as FakeWorld).reset = () => {};
  const ch = createCharacters(ctx) as CharactersImpl;
  ctx.characters = ch;
  ch.init();
  const ov = new FinaleOverlay(r.kit, r.root as unknown as HTMLElement);
  r.root.appendChild(ov.el as unknown as FakeElement);
  const frames = (s: number): void => {
    for (let i = 0; i < Math.round(s / DT); i++) ch.update(DT, 1);
  };
  const until = (cond: () => boolean, limit = 60): void => {
    for (let t = 0; t < limit && !cond(); t += DT) ch.update(DT, 1);
  };
  const tid = (id: string): FakeElement => byTestId(r.root, id)!;
  const win = r.doc.defaultView;
  const key = (code: string, type = 'keydown'): void => void win.dispatchEvent(new FakeEvent(type, { code, key: code === 'Space' ? ' ' : code }));
  return { ...r, ch, fin: ch.internals.finale, ov, frames, until, tid, key, gate };
}

describe('Finale overlay: mouse, keyboard, skip, reward card', () => {
  it('opens with the finale (the rest of the UI steps aside) and closes at the hand-over', () => {
    const r = overlayRig();
    expect(isShown(r.tid('finale'))).toBe(false);
    r.ctx.bus.emit('finale:request', {});
    expect(isShown(r.tid('finale'))).toBe(true);
    expect(r.root._classes.has('is-finale')).toBe(true);
    expect(r.ov.showing).toBe(true);
    r.until(() => r.fin.beat === 'wake');
    expect(r.root.querySelector('[data-testid="finale"]')!._classes.has('is-wake')).toBe(true);
    expect(textOf(r.tid('finale-action'))).toContain(en['finale.tickle']);
    // Skip (Esc) to the card, then Continue: the cinematic takes over and the overlay goes.
    r.key('Escape');
    expect(r.fin.beat).toBe('reward');
    expect(isShown(r.tid('finale-card'))).toBe(true);
    expect(textOf(r.tid('finale-card'))).toContain(en['keepsake.0.name']);
    r.tid('finale-continue').click();
    expect(r.ch.finale).toBe(false);
    expect(r.ch.cinematic).toBe(true);
    expect(isShown(r.tid('finale'))).toBe(false);
    expect(r.root._classes.has('is-finale')).toBe(false);
  });

  it('a pointer press on the action button on the beat lands (and its click is not a second press)', () => {
    const r = overlayRig(1);
    r.ctx.bus.emit('finale:request', {});
    r.until(() => r.fin.beat === 'feed');
    r.until(() => r.fin.cycleT >= r.fin.cycleS * F.beatAt);
    const btn = r.tid('finale-action');
    btn.dispatchEvent(new FakeEvent('pointerdown'));
    btn.click();
    expect(r.fin.result).toBe('hit');
    expect(r.fin.step).toBe(1);
    expect(r.fin.misses).toBe(0);
  });

  it('Space on the beat lands; a held key does not repeat', () => {
    const r = overlayRig();
    r.ctx.bus.emit('finale:request', {});
    r.until(() => r.fin.beat === 'wake');
    r.until(() => r.fin.cycleT >= r.fin.cycleS * F.beatAt);
    r.key('Space');
    expect(r.fin.step).toBe(1);
    const ev = new FakeEvent('keydown', { code: 'Space', key: ' ' });
    (ev as unknown as { repeat: boolean }).repeat = true;
    r.doc.defaultView.dispatchEvent(ev);
    expect(r.fin.misses).toBe(0);
  });

  it('during the rain the arrow keys walk the miner; the count follows the catches', () => {
    const r = overlayRig();
    r.ctx.bus.emit('finale:request', {});
    r.until(() => r.fin.beat === 'rain');
    expect(isShown(r.tid('finale-left'))).toBe(true);
    const x0 = r.fin.minerX;
    r.key('ArrowLeft');
    r.frames(0.3);
    expect(r.fin.minerX).toBeLessThan(x0 - 1);
    r.key('ArrowLeft', 'keyup');
    const x1 = r.fin.minerX;
    r.frames(0.2);
    expect(r.fin.minerX).toBeCloseTo(x1, 5);
    // Hold ▶.
    r.tid('finale-right').dispatchEvent(new FakeEvent('pointerdown'));
    r.frames(0.3);
    expect(r.fin.minerX).toBeGreaterThan(x1 + 1);
    r.tid('finale-right').dispatchEvent(new FakeEvent('pointerup'));
    r.until(() => r.fin.beat !== 'rain', 15);
    expect(r.fin.minerX).toBeGreaterThan(SPAWN_X - F.rainHalfWidth - 1);
  });

  it('the roar names every crew on the board and toasts', () => {
    const r = overlayRig();
    r.ctx.rivals.rows = () => [
      { id: -1, name: '', avatarUrl: null, depth: 1000, isPlayer: true, isNemesis: false, color: 0xffc531, lane: 3, rebirths: 0 },
      { id: 0, name: 'crew.molePatrol', avatarUrl: null, depth: 900, isPlayer: false, isNemesis: true, color: 0xe8b04a, lane: 2, rebirths: 0 },
    ];
    r.ctx.bus.emit('finale:request', {});
    r.until(() => r.fin.beat === 'roar');
    expect(r.toasts).toContain('toast.finale.roar');
    const all = textOf(r.tid('finale'));
    expect(all).toContain(en['crew.molePatrol']);
    expect(all).toContain(en['board.you']);
  });

  it('nothing reacts while an ad is up', () => {
    const r = overlayRig();
    (r.kit as { busy?: () => boolean }).busy = () => true;
    r.ctx.bus.emit('finale:request', {});
    r.until(() => r.fin.beat === 'wake');
    r.key('Escape');
    expect(r.fin.beat).toBe('wake');
  });
});

describe('Finale overlay in the real UI', () => {
  it('createUi mounts the overlay (hidden) and names the twist on arrival in a new field', () => {
    const ctx = createTestCtx();
    ctx.gameplay = { block: () => {}, unblock: () => {}, active: true, begin: () => {} };
    const ui = createUi(ctx);
    ctx.ui = ui;
    const { root, asHtml } = fakeRoot();
    ui.init(asHtml);
    const ov = byTestId(root, 'finale');
    expect(ov).not.toBeNull();
    expect(isShown(ov)).toBe(false);
    ctx.state.twist = 'potLuck';
    ctx.bus.emit('rebirth:done', { rebirths: 1, fieldNumber: 2 });
    for (let i = 0; i < 30; i++) ui.update(DT);
    let seen = false;
    for (const e of root.walk()) if (e._classes.has('dh-toast') && isShown(e) && e.textContent.includes(en['twist.potLuck.name'])) seen = true;
    expect(seen).toBe(true);
  });
});
