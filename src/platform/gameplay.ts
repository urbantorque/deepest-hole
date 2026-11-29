/**
 * Lane E. GameplayApi: the idempotent gate around SDK gameplayStart/gameplayStop (SPEC §16).
 *
 * A set of block reasons ('panel:hub', 'panel:return', 'ad', 'cinematic', ...). The simulation runs
 * only while that set is empty (`active`). A second set of SDK-only holds (QA R2-05: 'ride' while
 * the ride overlay offers the rewarded Skip) stops the SDK's gameplay without pausing the sim.
 * SDK calls:
 *  - gameplayStop() exactly once when the first reason or hold is added (only if gameplay was started),
 *  - gameplayStart() exactly once when the last reason and the last hold are removed (only after begin()),
 *  - never two starts or two stops in a row, under any sequence of calls,
 *  - nothing reaches the SDK before begin() (called by the session shell after loadingStop()).
 * Tab hide does NOT call gameplayStop (docs, DECISIONS.md Phase 0): the loop just stops stepping.
 */
import type { Ctx } from '../core/context';
import type { GameplayApi } from '../core/contracts';

export interface GameplayImpl extends GameplayApi {
  /** Is `reason` currently blocking gameplay? */
  has(reason: string): boolean;
  /** Is `reason` currently holding the SDK's gameplay stopped (sdkHold)? */
  holds(reason: string): boolean;
  /** Current block reasons (debug; allocates). */
  reasons(): string[];
  /** begin() has been called. */
  readonly begun: boolean;
  /** The last SDK call was gameplayStart(). */
  readonly sdkPlaying: boolean;
  sdkHold(reason: string): void;
  sdkRelease(reason: string): void;
}

export function createGameplay(ctx: Ctx): GameplayImpl {
  const reasons = new Set<string>();
  const sdkHolds = new Set<string>();
  let begun = false;
  let playing = false;

  function sdkStart(): void {
    if (!begun || playing || reasons.size > 0 || sdkHolds.size > 0) return;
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
      sdkStart();
    },
    sdkHold(reason: string): void {
      if (sdkHolds.has(reason)) return;
      sdkHolds.add(reason);
      sdkStop();
    },
    sdkRelease(reason: string): void {
      if (!sdkHolds.delete(reason)) return;
      sdkStart();
    },
    get active(): boolean {
      return reasons.size === 0;
    },
    begin(): void {
      if (begun) return;
      begun = true;
      sdkStart();
    },
    has(reason: string): boolean {
      return reasons.has(reason);
    },
    holds(reason: string): boolean {
      return sdkHolds.has(reason);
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
