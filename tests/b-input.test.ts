/**
 * Lane B: input (SPEC §2, §16): key mapping, scroll prevention (Space/arrows/wheel), context menu,
 * touch hold-to-dig, mouse pointer cell, virtual buttons, ↑ vs the Void, disable/release, activity.
 */
import { describe, expect, it } from 'vitest';
import type { Ctx } from '../src/core/context';
import { SPAWN_X } from '../src/core/field';
import { createTestCtx, noopPlayer, noopRender } from '../src/core/testing';
import type { TestClock } from '../src/core/time';
import { createInput, type EventTargetLike, type InputImpl } from '../src/input/input';

type Fn = (e: Event) => void;
interface FakeEv {
  defaultPrevented: boolean;
  preventDefault(): void;
  [k: string]: unknown;
}

class FakeTarget implements EventTargetLike {
  readonly listeners: { type: string; fn: Fn; opts?: boolean | AddEventListenerOptions }[] = [];
  rect = { left: 10, top: 20 };
  captured: number[] = [];
  addEventListener(type: string, fn: Fn, opts?: boolean | AddEventListenerOptions): void {
    this.listeners.push({ type, fn, opts });
  }
  removeEventListener(type: string, fn: Fn): void {
    const i = this.listeners.findIndex((l) => l.type === type && l.fn === fn);
    if (i >= 0) this.listeners.splice(i, 1);
  }
  getBoundingClientRect() {
    return this.rect;
  }
  setPointerCapture(id: number) {
    this.captured.push(id);
  }
  fire(type: string, props: Record<string, unknown> = {}): FakeEv {
    const ev: FakeEv = {
      cancelable: true,
      ...props,
      defaultPrevented: false,
      preventDefault() {
        ev.defaultPrevented = true;
      },
    };
    for (const l of this.listeners.slice()) if (l.type === type) l.fn(ev as unknown as Event);
    return ev;
  }
  opts(type: string) {
    return this.listeners.find((l) => l.type === type)?.opts;
  }
}

interface Rig {
  ctx: Ctx & { clock: TestClock };
  input: InputImpl;
  win: FakeTarget;
  doc: FakeTarget;
  canvas: FakeTarget;
  cellAsked: { px: number; py: number }[];
}

function rig(): Rig {
  const ctx = createTestCtx();
  const cellAsked: { px: number; py: number }[] = [];
  ctx.render = {
    ...noopRender(),
    screenToCell: (px, py, out) => {
      cellAsked.push({ px, py });
      out.x = SPAWN_X - 1;
      out.y = 3;
    },
  };
  const win = new FakeTarget();
  const doc = new FakeTarget();
  const canvas = new FakeTarget();
  const input = createInput(ctx, { win, doc });
  ctx.input = input;
  input.init(canvas as unknown as HTMLElement);
  return { ctx, input, win, doc, canvas, cellAsked };
}

const key = (r: Rig, type: 'keydown' | 'keyup', code: string, extra: Record<string, unknown> = {}) => r.win.fire(type, { code, key: '', ...extra });

describe('keyboard (SPEC §2)', () => {
  it('maps A/D/←/→ walk, Space/S/↓ dig down; holding two keys for one action is safe', () => {
    const r = rig();
    key(r, 'keydown', 'KeyA');
    key(r, 'keydown', 'ArrowLeft');
    r.input.update();
    expect(r.input.state.left).toBe(true);
    key(r, 'keyup', 'KeyA');
    r.input.update();
    expect(r.input.state.left).toBe(true);
    key(r, 'keyup', 'ArrowLeft');
    r.input.update();
    expect(r.input.state.left).toBe(false);
    for (const code of ['Space', 'KeyS', 'ArrowDown']) {
      key(r, 'keydown', code);
      r.input.update();
      expect(r.input.state.digDown).toBe(true);
      key(r, 'keyup', code);
      r.input.update();
      expect(r.input.state.digDown).toBe(false);
    }
    key(r, 'keydown', 'KeyD');
    r.input.update();
    expect(r.input.state.right).toBe(true);
    // Fallback to e.key when e.code is missing.
    r.win.fire('keydown', { key: ' ' });
    r.input.update();
    expect(r.input.state.digDown).toBe(true);
  });

  it('Space and arrows never scroll the page; Esc is left alone', () => {
    const r = rig();
    for (const code of ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) expect(key(r, 'keydown', code).defaultPrevented).toBe(true);
    expect(key(r, 'keydown', 'KeyA').defaultPrevented).toBe(false);
    expect(key(r, 'keydown', 'Escape', { key: 'Escape' }).defaultPrevented).toBe(false);
    r.input.update();
    expect(r.input.consumeLift()).toBe(true); // from ArrowUp
    expect(r.input.consumeLift()).toBe(false);
  });

  it('E calls the lift once per press (key repeat ignored)', () => {
    const r = rig();
    key(r, 'keydown', 'KeyE');
    key(r, 'keydown', 'KeyE', { repeat: true });
    r.input.update();
    expect(r.input.consumeLift()).toBe(true);
    key(r, 'keydown', 'KeyE', { repeat: true });
    r.input.update();
    expect(r.input.consumeLift()).toBe(false);
    key(r, 'keyup', 'KeyE');
    key(r, 'keydown', 'KeyE');
    expect(r.input.consumeLift()).toBe(true);
  });

  it('↑ floats in the Void instead of calling the lift', () => {
    const r = rig();
    const p = noopPlayer();
    p.teleport(SPAWN_X, 1010);
    r.ctx.player = p;
    key(r, 'keydown', 'ArrowUp');
    r.input.update();
    expect(r.input.state.up).toBe(true);
    expect(r.input.consumeLift()).toBe(false);
    key(r, 'keydown', 'KeyE');
    expect(r.input.consumeLift()).toBe(true); // E still works in the Void
    key(r, 'keyup', 'ArrowUp');
    p.teleport(SPAWN_X, 500);
    key(r, 'keydown', 'KeyW');
    r.input.update();
    expect(r.input.consumeLift()).toBe(true);
  });

  it('browser shortcuts (Ctrl/Meta) are not game input', () => {
    const r = rig();
    key(r, 'keydown', 'KeyD', { ctrlKey: true });
    r.input.update();
    expect(r.input.state.right).toBe(false);
  });
});

describe('page behaviour (SPEC §16)', () => {
  it('wheel is non-passive and prevented; the canvas has no context menu', () => {
    const r = rig();
    expect(r.win.opts('wheel')).toMatchObject({ passive: false });
    expect(r.win.fire('wheel', { target: r.canvas }).defaultPrevented).toBe(true);
    expect(r.canvas.fire('contextmenu').defaultPrevented).toBe(true);
    expect(r.canvas.fire('dblclick').defaultPrevented).toBe(true);
    expect(r.doc.fire('gesturestart').defaultPrevented).toBe(true);
  });

  it('dispose removes every listener', () => {
    const r = rig();
    expect(r.win.listeners.length + r.canvas.listeners.length).toBeGreaterThan(8);
    r.input.internals.dispose();
    expect(r.win.listeners.length + r.canvas.listeners.length + r.doc.listeners.length).toBe(0);
  });
});

describe('touch and mouse (SPEC §2)', () => {
  it('touch hold anywhere on the playfield digs down; no zoom gestures', () => {
    const r = rig();
    expect(r.canvas.opts('touchstart')).toMatchObject({ passive: false });
    const ev = r.canvas.fire('touchstart', { changedTouches: [{ identifier: 7 }] });
    expect(ev.defaultPrevented).toBe(true);
    expect(r.input.isTouch).toBe(true);
    r.input.update();
    expect(r.input.state.digDown).toBe(true);
    r.canvas.fire('touchstart', { changedTouches: [{ identifier: 8 }] });
    r.canvas.fire('touchend', { changedTouches: [{ identifier: 7 }] });
    r.input.update();
    expect(r.input.state.digDown).toBe(true);
    r.canvas.fire('touchcancel', { changedTouches: [{ identifier: 8 }] });
    r.input.update();
    expect(r.input.state.digDown).toBe(false);
    expect(r.canvas.fire('touchmove', { changedTouches: [] }).defaultPrevented).toBe(true);
  });

  it('pointer-only touch (no touch events) also digs down', () => {
    const r = rig();
    r.canvas.fire('pointerdown', { pointerId: 3, pointerType: 'touch', button: 0, clientX: 50, clientY: 50 });
    r.input.update();
    expect(r.input.state.digDown).toBe(true);
    expect(r.input.state.pointerHeld).toBe(false);
    r.win.fire('pointerup', { pointerId: 3, pointerType: 'touch', clientX: 50, clientY: 50 });
    r.input.update();
    expect(r.input.state.digDown).toBe(false);
  });

  it('mouse hold gives the cell under the pointer every step (canvas-relative px)', () => {
    const r = rig();
    r.canvas.fire('pointerdown', { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 110, clientY: 220 });
    r.input.update();
    expect(r.input.state.pointerHeld).toBe(true);
    expect(r.input.state.pointerCell).toEqual({ x: SPAWN_X - 1, y: 3 });
    expect(r.cellAsked.pop()).toEqual({ px: 100, py: 200 });
    expect(r.canvas.captured).toEqual([1]);
    r.win.fire('pointermove', { pointerId: 1, pointerType: 'mouse', clientX: 130, clientY: 240 });
    r.input.update();
    expect(r.cellAsked.pop()).toEqual({ px: 120, py: 220 });
    r.win.fire('pointerup', { pointerId: 1, pointerType: 'mouse', clientX: 130, clientY: 240 });
    r.input.update();
    expect(r.input.state.pointerHeld).toBe(false);
    expect(r.input.state.pointerCell).toBeNull();
    // Right button does nothing.
    r.canvas.fire('pointerdown', { pointerId: 2, pointerType: 'mouse', button: 2, clientX: 110, clientY: 220 });
    r.input.update();
    expect(r.input.state.pointerHeld).toBe(false);
  });

  it('virtual buttons (Lane D touch UI)', () => {
    const r = rig();
    r.input.setVirtual('left', true);
    r.input.setVirtual('up', true);
    r.input.setVirtual('dig', true);
    r.input.update();
    expect(r.input.state).toMatchObject({ left: true, up: true, digDown: true, right: false });
    r.input.setVirtual('left', false);
    r.input.setVirtual('right', true);
    r.input.update();
    expect(r.input.state).toMatchObject({ left: false, right: true });
    r.input.setVirtual('lift', true);
    r.input.setVirtual('lift', false);
    expect(r.input.consumeLift()).toBe(true);
    expect(r.input.consumeLift()).toBe(false);
  });
});

describe('enable / release / activity', () => {
  it('setEnabled(false) releases everything and ignores presses until re-enabled', () => {
    const r = rig();
    key(r, 'keydown', 'Space');
    r.canvas.fire('touchstart', { changedTouches: [{ identifier: 1 }] });
    r.canvas.fire('pointerdown', { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 10, clientY: 20 });
    r.input.setVirtual('right', true);
    key(r, 'keydown', 'KeyE');
    r.input.setEnabled(false);
    r.input.update();
    expect(r.input.state).toMatchObject({ digDown: false, left: false, right: false, up: false, pointerHeld: false, pointerCell: null });
    expect(r.input.consumeLift()).toBe(false);
    expect(key(r, 'keydown', 'Space').defaultPrevented).toBe(true); // still never scrolls
    r.input.setVirtual('left', true);
    r.input.update();
    expect(r.input.state.digDown || r.input.state.left).toBe(false);
    r.input.setEnabled(true);
    r.input.update();
    expect(r.input.state.digDown).toBe(false); // keys must be pressed again
    key(r, 'keydown', 'Space', { repeat: true });
    r.input.update();
    expect(r.input.state.digDown).toBe(true);
  });

  it('window blur releases held keys (no stuck digging)', () => {
    const r = rig();
    key(r, 'keydown', 'KeyD');
    r.win.fire('blur');
    r.input.update();
    expect(r.input.state.right).toBe(false);
  });

  it('lastActivityS tracks presses and held input in game seconds', () => {
    const r = rig();
    expect(r.input.lastActivityS).toBe(0);
    r.ctx.clock.advance(10);
    key(r, 'keydown', 'Space');
    expect(r.input.lastActivityS).toBe(10);
    r.ctx.clock.advance(5);
    r.input.update();
    expect(r.input.lastActivityS).toBe(15);
    key(r, 'keyup', 'Space');
    r.ctx.clock.advance(30);
    r.input.update();
    expect(r.input.lastActivityS).toBe(15);
  });
});
