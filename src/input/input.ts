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
 *  - isTouch (touch controls and touch hint wording): on CrazyGames the SDK's device type decides it
 *    at boot and a touch never flips it (QA R2-23: a touchscreen laptop the SDK calls a desktop
 *    keeps desktop controls and A/D wording; touching the playfield still digs). With no reported
 *    type: coarse pointer or detected mobile/tablet, and the first real touch. The wording follows
 *    the controls on purpose: touch hints name the ◀ ▶ ▲ buttons, which only exist in touch mode.
 *  - Wheel (window, passive: false): preventDefault so the page never scrolls, except inside a
 *    scrollable DOM panel (journal lists). Context menu disabled on the canvas.
 *  - ↑ / W: in the Void it only floats (held); elsewhere a press also calls the lift (edge).
 *  - Roadmap Phase 8: consumeCatch() is a fresh press of a dig key, a left click or a touch on the
 *    canvas, or the virtual dig button (edges only, never a held key): Ride Catch reads it on rides.
 *  - setEnabled(false) (ads, full panels, cinematics) releases every held key/button/touch.
 *  - lastActivityS: game seconds of the latest press or held input (Inspector idle line).
 *
 * The DOM is only touched in init(); tests drive the handlers through fake EventTargets.
 */
import type { Ctx } from '../core/context';
import type { InputApi, InputState } from '../core/contracts';
import { LAYER } from '../core/ids';
import { MASK_DIG, MASK_FEVER, MASK_LEFT, MASK_LIFT, MASK_PREVENT, MASK_RIGHT, MASK_UP, keyBit } from './keyboard';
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
  target?: unknown;
  preventDefault(): void;
}

/** The key event targets a <button> (one of the UI's own controls has keyboard focus). */
function isButtonTarget(t: unknown): boolean {
  const tag = (t as { tagName?: unknown } | null)?.tagName;
  return typeof tag === 'string' && tag.toUpperCase() === 'BUTTON';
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
  /** Roadmap Phase 7: F (or the virtual fever button) was pressed. */
  let feverEdge = false;
  /** Roadmap Phase 8: a fresh dig-key press, click or tap on the playfield (Ride Catch). */
  let catchEdge = false;
  let upEdge = false;
  let vLeft = false;
  let vRight = false;
  let vUp = false;
  let vDig = false;
  let isTouch = false;
  /** The platform reported a device type: isTouch is fixed by it and a touch never flips it. */
  let deviceLocked = false;
  let sawTouchEvents = false;
  let lastActivityS = 0;
  let canvasEl: CanvasLike | null = null;
  const bound: { t: EventTargetLike; type: string; fn: (e: Event) => void; opts?: boolean | AddEventListenerOptions }[] = [];

  function activity(): void {
    lastActivityS = ctx.clock.gameS;
  }

  /** The platform's own device type (CrazyGames systemInfo), or null when it reports none. */
  function sdkDeviceType(): 'desktop' | 'tablet' | 'mobile' | null {
    try {
      const p = ctx.platform;
      const fn = p ? p.sdkDeviceType : undefined;
      const t = typeof fn === 'function' ? fn.call(p) : null;
      return t === 'desktop' || t === 'tablet' || t === 'mobile' ? t : null;
    } catch {
      return null;
    }
  }

  /** A real touch arrived: touch wording and controls, unless the platform's device type decided. */
  function sawTouch(): void {
    if (!deviceLocked) isTouch = true;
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
    feverEdge = false;
    catchEdge = false;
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
    // While gameplay is blocked (hub, cave-in, hatch, return card) a focused dialog button keeps
    // its native Space activation: a cancelled Space keydown never clicks on keyup (lead review of
    // QA R2-11). During play the default is always cancelled, so a button left focused by a mouse
    // click (the sound toggle) is never pressed by the dig key.
    if (bit & MASK_PREVENT && (enabled || !isButtonTarget(e.target))) e.preventDefault();
    if (!enabled || e.ctrlKey || e.metaKey || e.altKey) return;
    activity();
    if (!bit) return;
    if (!e.repeat) {
      unlockAudio();
      if (bit & MASK_LIFT) liftEdge = true;
      if (bit & MASK_FEVER) feverEdge = true;
      if (bit & MASK_DIG && !(keys & MASK_DIG)) catchEdge = true;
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
        sawTouch();
        touches.add(100000 + id);
        catchEdge = true;
        activity();
        unlockAudio();
      }
      return;
    }
    if ((e.button ?? 0) !== 0) return;
    catchEdge = true;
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
    sawTouch();
    if (e.cancelable !== false) e.preventDefault();
    if (!enabled) return;
    const list = e.changedTouches;
    if (list) for (let i = 0; i < list.length; i++) touches.add(list[i].identifier);
    catchEdge = true;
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

      // Touch device? On CrazyGames the SDK's device type decides, once, at boot (technical
      // requirements: rely on the system info, not touch detection; QA R2-23). Without one (mock,
      // or an SDK that reports none): coarse pointer or detected device, and the first touch.
      const reported = sdkDeviceType();
      if (reported !== null) {
        deviceLocked = true;
        isTouch = reported === 'mobile' || reported === 'tablet';
      } else {
        let device: string = 'desktop';
        try {
          device = ctx.platform ? ctx.platform.deviceType() : 'desktop';
        } catch {
          device = 'desktop';
        }
        const mm = (globalThis as { matchMedia?: (q: string) => { matches: boolean } }).matchMedia;
        const coarse = typeof mm === 'function' ? mm('(pointer: coarse)').matches : false;
        isTouch = isTouch || coarse || device === 'mobile' || device === 'tablet';
      }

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
        feverEdge = false;
        catchEdge = false;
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

    consumeFever(): boolean {
      const v = feverEdge;
      feverEdge = false;
      return v;
    },

    consumeCatch(): boolean {
      const v = catchEdge;
      catchEdge = false;
      return v;
    },

    setVirtual(button: 'left' | 'right' | 'lift' | 'up' | 'dig' | 'fever', down: boolean): void {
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
          if (down && !vDig) catchEdge = true;
          vDig = down;
          break;
        case 'lift':
          if (down) liftEdge = true;
          break;
        case 'fever':
          if (down) feverEdge = true;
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
