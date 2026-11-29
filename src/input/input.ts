/**
 * Lane B. InputApi: keyboard, mouse, touch (SPEC §2, §13, §16).
 *
 *  - Keyboard (window): see keyboard.ts. Space and the arrow keys never scroll the page
 *    (preventDefault on keydown, always, even while input is disabled). Esc is left to Lane D.
 *  - Mouse (canvas): hold the left button → state.pointerHeld + state.pointerCell (the cell under
 *    the pointer via render.screenToCell, refreshed every step). The player decides what that
 *    means (adjacent block below/left/right, else the direction it points).
 *  - Touch (canvas): hold anywhere on the playfield → digDown. preventDefault on touch events
 *    (no pinch / double-tap zoom, no emulated mouse). Virtual buttons from Lane D: setVirtual().
 *  - Wheel (window, passive: false): preventDefault so the page never scrolls, except inside a
 *    scrollable DOM panel (journal lists). Context menu disabled on the canvas.
 *  - ↑ / W: in the Void it only floats (held); elsewhere a press also calls the lift (edge).
 *  - setEnabled(false) (ads, full panels, cinematics) releases every held key/button/touch.
 *  - lastActivityS: game seconds of the latest press or held input (Inspector idle line).
 *
 * The DOM is only touched in init(); tests drive the handlers through fake EventTargets.
 */
import type { Ctx } from '../core/context';
import type { InputApi, InputState } from '../core/contracts';
import { LAYER } from '../core/ids';
import { MASK_DIG, MASK_LEFT, MASK_LIFT, MASK_PREVENT, MASK_RIGHT, MASK_UP, keyBit } from './keyboard';
import { MouseTracker, TouchTracker } from './pointer';

/** Minimal event-target surface (window/document/canvas, or a test fake). */
export interface EventTargetLike {
  addEventListener(type: string, fn: (e: Event) => void, opts?: boolean | AddEventListenerOptions): void;
  removeEventListener(type: string, fn: (e: Event) => void, opts?: boolean | EventListenerOptions): void;
}

export interface InputEnv {
  /** Keyboard / wheel / pointer-up target. Default: globalThis.window. */
  win?: EventTargetLike | null;
  /** Document (visibilitychange, iOS gesturestart). Default: globalThis.document. */
  doc?: EventTargetLike | null;
}

interface KeyLike {
  code?: string;
  key?: string;
  repeat?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  preventDefault(): void;
}

interface PointerLike {
  pointerId?: number;
  pointerType?: string;
  button?: number;
  clientX: number;
  clientY: number;
  preventDefault(): void;
}

interface TouchLike {
  changedTouches?: ArrayLike<{ identifier: number }>;
  cancelable?: boolean;
  preventDefault(): void;
}

interface CanvasLike extends EventTargetLike {
  getBoundingClientRect?: () => { left: number; top: number };
  setPointerCapture?: (id: number) => void;
  releasePointerCapture?: (id: number) => void;
  style?: { touchAction?: string };
}

export interface InputInternals {
  readonly mouse: MouseTracker;
  readonly touches: TouchTracker;
  /** Held key bits (keyboard.ts). */
  readonly keys: () => number;
  readonly enabled: () => boolean;
  /** Remove every DOM listener (tests / hot reload). */
  dispose(): void;
}

export type InputImpl = InputApi & { readonly internals: InputInternals };

/** Is `target` (or an ancestor) a DOM element that can scroll vertically right now? */
function insideScrollable(target: unknown): boolean {
  if (typeof getComputedStyle !== 'function') return false;
  let el = target as HTMLElement | null;
  for (let i = 0; el && i < 32; i++) {
    if (el.nodeType === 1 && el.scrollHeight > el.clientHeight + 1) {
      const oy = getComputedStyle(el).overflowY;
      if (oy === 'auto' || oy === 'scroll') return true;
    }
    el = el.parentElement;
  }
  return false;
}

export function createInput(ctx: Ctx, env: InputEnv = {}): InputImpl {
  const state: InputState = { digDown: false, left: false, right: false, up: false, pointerCell: null, pointerHeld: false };
  const cell = { x: 0, y: 0 };
  const mouse = new MouseTracker();
  const touches = new TouchTracker();

  let keys = 0;
  let enabled = true;
  let liftEdge = false;
  let upEdge = false;
  let vLeft = false;
  let vRight = false;
  let vUp = false;
  let vDig = false;
  let isTouch = false;
  let sawTouchEvents = false;
  let lastActivityS = 0;
  let canvasEl: CanvasLike | null = null;
  const bound: { t: EventTargetLike; type: string; fn: (e: Event) => void; opts?: boolean | AddEventListenerOptions }[] = [];

  function activity(): void {
    lastActivityS = ctx.clock.gameS;
  }

  function unlockAudio(): void {
    const a = ctx.audio as { unlock?: () => void } | undefined;
    if (a && typeof a.unlock === 'function') {
      try {
        a.unlock();
      } catch {
        /* audio is optional */
      }
    }
  }

  function releaseAll(): void {
    keys = 0;
    liftEdge = false;
    upEdge = false;
    vLeft = vRight = vUp = vDig = false;
    if (mouse.held && canvasEl?.releasePointerCapture && mouse.pointerId >= 0) {
      try {
        canvasEl.releasePointerCapture(mouse.pointerId);
      } catch {
        /* not captured */
      }
    }
    mouse.up();
    touches.clear();
    state.digDown = state.left = state.right = state.up = false;
    state.pointerCell = null;
    state.pointerHeld = false;
  }

  // ---- keyboard ----------------------------------------------------------------------------
  function onKeyDown(e: KeyLike): void {
    const bit = keyBit(e.code, e.key);
    if (bit & MASK_PREVENT) e.preventDefault();
    if (!enabled || e.ctrlKey || e.metaKey || e.altKey) return;
    activity();
    if (!bit) return;
    if (!e.repeat) {
      unlockAudio();
      if (bit & MASK_LIFT) liftEdge = true;
      if (bit & MASK_UP && !(keys & MASK_UP)) upEdge = true;
    }
    keys |= bit;
  }

  function onKeyUp(e: KeyLike): void {
    const bit = keyBit(e.code, e.key);
    if (bit) keys &= ~bit;
  }

  // ---- mouse -------------------------------------------------------------------------------
  function onPointerDown(e: PointerLike): void {
    if (!enabled) return;
    const id = typeof e.pointerId === 'number' ? e.pointerId : 1;
    if (e.pointerType === 'touch') {
      // Browsers without touch events (e.g. Firefox desktop touchscreens) only send pointers.
      if (!sawTouchEvents) {
        isTouch = true;
        touches.add(100000 + id);
        activity();
        unlockAudio();
      }
      return;
    }
    if ((e.button ?? 0) !== 0) return;
    let left = 0;
    let top = 0;
    if (canvasEl?.getBoundingClientRect) {
      const r = canvasEl.getBoundingClientRect();
      left = r.left;
      top = r.top;
    }
    mouse.down(id, e.clientX, e.clientY, left, top);
    if (canvasEl?.setPointerCapture) {
      try {
        canvasEl.setPointerCapture(id);
      } catch {
        /* synthetic pointer */
      }
    }
    activity();
    unlockAudio();
  }

  function onPointerMove(e: PointerLike): void {
    if (e.pointerType === 'touch') return;
    mouse.move(e.clientX, e.clientY);
  }

  function onPointerUp(e: PointerLike): void {
    const id = typeof e.pointerId === 'number' ? e.pointerId : 1;
    if (e.pointerType === 'touch') {
      touches.remove(100000 + id);
      return;
    }
    if (mouse.held && (mouse.pointerId === id || mouse.pointerId < 0)) mouse.up();
  }

  // ---- touch -------------------------------------------------------------------------------
  function onTouchStart(e: TouchLike): void {
    sawTouchEvents = true;
    isTouch = true;
    if (e.cancelable !== false) e.preventDefault();
    if (!enabled) return;
    const list = e.changedTouches;
    if (list) for (let i = 0; i < list.length; i++) touches.add(list[i].identifier);
    activity();
    unlockAudio();
  }

  function onTouchMove(e: TouchLike): void {
    if (e.cancelable !== false) e.preventDefault();
  }

  function onTouchEnd(e: TouchLike): void {
    if (e.cancelable !== false) e.preventDefault();
    const list = e.changedTouches;
    if (list) for (let i = 0; i < list.length; i++) touches.remove(list[i].identifier);
  }

  // ---- page --------------------------------------------------------------------------------
  function onWheel(e: Event): void {
    if (!insideScrollable(e.target)) e.preventDefault();
  }

  function onBlur(): void {
    releaseAll();
  }

  function on(t: EventTargetLike | null | undefined, type: string, fn: (e: Event) => void, opts?: boolean | AddEventListenerOptions): void {
    if (!t) return;
    t.addEventListener(type, fn, opts);
    bound.push({ t, type, fn, opts });
  }

  const preventFn = (e: Event): void => e.preventDefault();

  const api: InputImpl = {
    state,
    get isTouch(): boolean {
      return isTouch;
    },
    get lastActivityS(): number {
      return lastActivityS;
    },

    init(canvas: HTMLElement): void {
      const g = globalThis as unknown as { window?: EventTargetLike; document?: EventTargetLike & { hidden?: boolean } };
      const win = env.win !== undefined ? env.win : (g.window ?? null);
      const doc = env.doc !== undefined ? env.doc : (g.document ?? null);
      const cv = canvas as unknown as CanvasLike;
      canvasEl = cv;
      if (cv.style) cv.style.touchAction = 'none';

      // Touch device? (CrazyGames device type, coarse pointer); also flips on the first touch.
      let device: string = 'desktop';
      try {
        device = ctx.platform ? ctx.platform.deviceType() : 'desktop';
      } catch {
        device = 'desktop';
      }
      const mm = (globalThis as { matchMedia?: (q: string) => { matches: boolean } }).matchMedia;
      const coarse = typeof mm === 'function' ? mm('(pointer: coarse)').matches : false;
      isTouch = isTouch || coarse || device === 'mobile' || device === 'tablet';

      const active: AddEventListenerOptions = { passive: false };
      on(win, 'keydown', (e) => onKeyDown(e as unknown as KeyLike), active);
      on(win, 'keyup', (e) => onKeyUp(e as unknown as KeyLike));
      on(win, 'blur', onBlur);
      on(win, 'wheel', onWheel, active);
      on(win, 'pointerup', (e) => onPointerUp(e as unknown as PointerLike));
      on(win, 'pointercancel', (e) => onPointerUp(e as unknown as PointerLike));
      on(win, 'pointermove', (e) => onPointerMove(e as unknown as PointerLike));
      on(cv, 'pointerdown', (e) => onPointerDown(e as unknown as PointerLike));
      on(cv, 'contextmenu', preventFn);
      on(cv, 'dblclick', preventFn);
      on(cv, 'touchstart', (e) => onTouchStart(e as unknown as TouchLike), active);
      on(cv, 'touchmove', (e) => onTouchMove(e as unknown as TouchLike), active);
      on(cv, 'touchend', (e) => onTouchEnd(e as unknown as TouchLike), active);
      on(cv, 'touchcancel', (e) => onTouchEnd(e as unknown as TouchLike), active);
      on(doc, 'gesturestart', preventFn, active);
      on(doc, 'visibilitychange', () => {
        if ((doc as { hidden?: boolean } | null)?.hidden) releaseAll();
      });
    },

    update(): void {
      if (!enabled) {
        state.digDown = state.left = state.right = state.up = false;
        state.pointerCell = null;
        state.pointerHeld = false;
        liftEdge = false;
        upEdge = false;
        return;
      }
      state.left = (keys & MASK_LEFT) !== 0 || vLeft;
      state.right = (keys & MASK_RIGHT) !== 0 || vRight;
      state.digDown = (keys & MASK_DIG) !== 0 || touches.count > 0 || vDig;
      state.up = (keys & MASK_UP) !== 0 || vUp;
      if (mouse.held) {
        ctx.render.screenToCell(mouse.px, mouse.py, cell);
        state.pointerCell = cell;
        state.pointerHeld = true;
      } else {
        state.pointerCell = null;
        state.pointerHeld = false;
      }
      if (upEdge) {
        upEdge = false;
        // In the Void ↑ means "float"; anywhere else it also calls the lift (SPEC §2).
        const p = ctx.player;
        const inVoid = !!p && !p.atSurface && p.mode !== 'lift' && p.y >= ctx.balance.layers[LAYER.Void].startDepth;
        if (!inVoid) liftEdge = true;
      }
      if (state.left || state.right || state.digDown || state.up || state.pointerHeld) activity();
    },

    consumeLift(): boolean {
      const v = liftEdge;
      liftEdge = false;
      return v;
    },

    setVirtual(button: 'left' | 'right' | 'lift' | 'up' | 'dig', down: boolean): void {
      if (!enabled && down) return;
      if (down) {
        activity();
        unlockAudio();
      }
      switch (button) {
        case 'left':
          vLeft = down;
          break;
        case 'right':
          vRight = down;
          break;
        case 'up':
          vUp = down;
          break;
        case 'dig':
          vDig = down;
          break;
        case 'lift':
          if (down) liftEdge = true;
          break;
      }
    },

    setEnabled(on: boolean): void {
      if (enabled === on) return;
      enabled = on;
      if (!on) releaseAll();
    },

    internals: {
      mouse,
      touches,
      keys: () => keys,
      enabled: () => enabled,
      dispose(): void {
        for (const b of bound) b.t.removeEventListener(b.type, b.fn, b.opts);
        bound.length = 0;
      },
    },
  };
  return api;
}
