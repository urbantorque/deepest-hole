/**
 * Lane B. Keyboard mapping (SPEC §2): A/D or ←/→ walk (and dig sideways), Space/S (and ↓) dig
 * down, E calls the lift, ↑ (and W) calls the lift or, in the Void, floats up while held.
 * F fires Dig Fever (Roadmap Phase 7).
 * Esc is NOT handled here (Lane D closes panels). Every physical key has its own bit so holding
 * A and ← together and releasing one keeps walking.
 */

export const KEY_A = 1 << 0;
export const KEY_LEFT = 1 << 1;
export const KEY_D = 1 << 2;
export const KEY_RIGHT = 1 << 3;
export const KEY_SPACE = 1 << 4;
export const KEY_S = 1 << 5;
export const KEY_DOWN = 1 << 6;
export const KEY_UP = 1 << 7;
export const KEY_W = 1 << 8;
export const KEY_E = 1 << 9;
export const KEY_F = 1 << 10;

export const MASK_LEFT = KEY_A | KEY_LEFT;
export const MASK_RIGHT = KEY_D | KEY_RIGHT;
export const MASK_DIG = KEY_SPACE | KEY_S | KEY_DOWN;
export const MASK_UP = KEY_UP | KEY_W;
export const MASK_LIFT = KEY_E;
export const MASK_FEVER = KEY_F;
/** Keys whose default action scrolls the page (SPEC §16): always preventDefault on keydown. */
export const MASK_PREVENT = KEY_SPACE | KEY_LEFT | KEY_RIGHT | KEY_UP | KEY_DOWN;

const BY_CODE: Readonly<Record<string, number>> = {
  KeyA: KEY_A,
  ArrowLeft: KEY_LEFT,
  KeyD: KEY_D,
  ArrowRight: KEY_RIGHT,
  Space: KEY_SPACE,
  KeyS: KEY_S,
  ArrowDown: KEY_DOWN,
  ArrowUp: KEY_UP,
  KeyW: KEY_W,
  KeyE: KEY_E,
  KeyF: KEY_F,
};

/** Fallback for browsers/synthetic events without `code`. */
const BY_KEY: Readonly<Record<string, number>> = {
  a: KEY_A,
  A: KEY_A,
  ArrowLeft: KEY_LEFT,
  Left: KEY_LEFT,
  d: KEY_D,
  D: KEY_D,
  ArrowRight: KEY_RIGHT,
  Right: KEY_RIGHT,
  ' ': KEY_SPACE,
  Spacebar: KEY_SPACE,
  s: KEY_S,
  S: KEY_S,
  ArrowDown: KEY_DOWN,
  Down: KEY_DOWN,
  ArrowUp: KEY_UP,
  Up: KEY_UP,
  w: KEY_W,
  W: KEY_W,
  e: KEY_E,
  E: KEY_E,
  f: KEY_F,
  F: KEY_F,
};

/** Bit for a keyboard event's physical key, or 0 if the game does not use it. */
export function keyBit(code: string | undefined, key: string | undefined): number {
  if (code) {
    const b = BY_CODE[code];
    if (b !== undefined) return b;
  }
  if (key) {
    const b = BY_KEY[key];
    if (b !== undefined) return b;
  }
  return 0;
}
