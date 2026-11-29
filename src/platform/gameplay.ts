/**
 * Lane E. GameplayApi: idempotent gameplayStart/gameplayStop state machine (SPEC §16).
 * STUB (Phase 0): replace with the real implementation. Contract: src/core/contracts.ts GameplayApi.
 */
import type { Ctx } from '../core/context';
import type { GameplayApi } from '../core/contracts';
import { noopGameplay } from '../core/testing';

export function createGameplay(ctx: Ctx): GameplayApi {
  void ctx;
  return noopGameplay(); // STUB
}
