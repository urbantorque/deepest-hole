/**
 * Lane E. GameplayApi: the idempotent gate around SDK gameplayStart/gameplayStop (SPEC §16).
 *
 * A set of block reasons ('panel:hub', 'ad', 'cinematic', ...). The simulation runs only while the
 * set is empty (`active`). SDK calls:
 *  - gameplayStop() exactly once when the first reason is added (only if gameplay was started),
 *  - gameplayStart() exactly once when the last reason is removed (only after begin()),
 *  - never two starts or two stops in a row, under any sequence of calls,
 *  - nothing reaches the SDK before begin() (called by main after loadingStop()).
 * Tab hide does NOT call gameplayStop (docs, DECISIONS.md Phase 0): the loop just stops stepping.
 */
import type { Ctx } from '../core/context';
import type { GameplayApi } from '../core/contracts';

export interface GameplayImpl extends GameplayApi {
  /** Is `reason` currently blocking gameplay? */
  has(reason: string): boolean;
  /** Current reasons (debug; allocates). */
  reasons(): string[];
  /** begin() has been called. */
  readonly begun: boolean;
  /** The last SDK call was gameplayStart(). */
  readonly sdkPlaying: boolean;
}

export function createGameplay(ctx: Ctx): GameplayImpl {
  const reasons = new Set<string>();
  let begun = false;
  let playing = false;

  function sdkStart(): void {
    if (!begun || playing) return;
    playing = true;
    try {
      ctx.platform.gameplayStart();
    } catch (err) {
      console.warn('[gameplay] gameplayStart failed', err);
    }
  }

  function sdkStop(): void {
    if (!playing) return;
    playing = false;
    try {
      ctx.platform.gameplayStop();
    } catch (err) {
      console.warn('[gameplay] gameplayStop failed', err);
    }
  }

  return {
    block(reason: string): void {
      if (reasons.has(reason)) return;
      reasons.add(reason);
      sdkStop();
    },
    unblock(reason: string): void {
      if (!reasons.delete(reason)) return;
      if (reasons.size === 0) sdkStart();
    },
    get active(): boolean {
      return reasons.size === 0;
    },
    begin(): void {
      if (begun) return;
      begun = true;
      if (reasons.size === 0) sdkStart();
    },
    has(reason: string): boolean {
      return reasons.has(reason);
    },
    reasons(): string[] {
      return Array.from(reasons);
    },
    get begun(): boolean {
      return begun;
    },
    get sdkPlaying(): boolean {
      return playing;
    },
  };
}
