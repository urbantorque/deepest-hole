/**
 * Lane U (Phase 1 "Feel", ROADMAP opportunity 1). Short vibrations on Android for the hits that
 * matter: a heavy dig break, rare ore, Epic+ ore and a sell.
 *
 * Rules:
 *  - navigator.vibrate only, and only while touch controls are active and the game is not muted
 *    (the HUD's own mute test: audio.muted, state.muted, the platform's muteAudio). The caller
 *    passes that as `allowed`; this module never reads audio state itself.
 *  - At most one pulse every HAPTIC_GAP_MS; a pulse inside the gap is dropped, not queued.
 *  - Safe anywhere: no navigator, no vibrate (iOS Safari, desktop), a vibrate that throws or
 *    refuses (no user activation yet) all just return false.
 * Patterns are module constants (no allocation per pulse).
 */

/** Heavy dig break: the block took at least HEAVY_BREAK_S at today's dig power. */
export const HAPTIC_HEAVY_BREAK = 12;
export const HEAVY_BREAK_S = 0.6;
/** A Rare ore collected. */
export const HAPTIC_RARE = 20;
/** An Epic or rarer ore collected: buzz, pause, buzz. */
export const HAPTIC_EPIC: readonly number[] = [30, 40, 30];
/** A sale at the hub. */
export const HAPTIC_SELL = 25;
/** Minimum spacing between two pulses. */
export const HAPTIC_GAP_MS = 120;

/** The one Navigator member used (structural, so tests can pass a stub). */
export interface VibrateTarget {
  vibrate?: (pattern: number | number[]) => boolean;
}

export class Haptics {
  private lastMs = Number.NEGATIVE_INFINITY;
  /** Pulses sent (tests). */
  sent = 0;

  constructor(
    private readonly nav: () => VibrateTarget | null | undefined,
    private readonly allowed: () => boolean,
    private readonly nowMs: () => number,
  ) {}

  /** Vibrate once with `pattern` (ms, or on/off ms list). True when the device was asked to. */
  pulse(pattern: number | readonly number[]): boolean {
    if (!this.allowed()) return false;
    let n: VibrateTarget | null | undefined;
    try {
      n = this.nav();
    } catch {
      return false;
    }
    if (!n || typeof n.vibrate !== 'function') return false;
    const now = this.nowMs();
    if (now - this.lastMs < HAPTIC_GAP_MS) return false;
    let ok = false;
    try {
      ok = n.vibrate(pattern as number | number[]) !== false;
    } catch {
      ok = false;
    }
    if (!ok) return false;
    this.lastMs = now;
    this.sent++;
    return true;
  }
}
