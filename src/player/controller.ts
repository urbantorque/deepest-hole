/**
 * Lane B. PlayerApi: movement, digging, lift, depth tracking (SPEC §2, §5).
 * STUB (Phase 0): replace with the real implementation. Contract: src/core/contracts.ts PlayerApi.
 */
import type { Ctx } from '../core/context';
import type { PlayerApi } from '../core/contracts';
import { noopPlayer } from '../core/testing';

export function createPlayer(ctx: Ctx): PlayerApi {
  void ctx;
  return noopPlayer(); // STUB
}
