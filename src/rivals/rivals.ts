/**
 * Lane E. RivalsApi: 7 AI crews, nemesis, leaderboard model (SPEC §8).
 * STUB (Phase 0): replace with the real implementation. Contract: src/core/contracts.ts RivalsApi.
 */
import type { Ctx } from '../core/context';
import type { RivalsApi } from '../core/contracts';
import { noopRivals } from '../core/testing';

export function createRivals(ctx: Ctx): RivalsApi {
  void ctx;
  return noopRivals(); // STUB
}
