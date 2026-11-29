/**
 * Lane D. AudioApi: the Singing Hole + sfx, WebAudio synthesis only (SPEC §14).
 * STUB (Phase 0): replace with the real implementation. Contract: src/core/contracts.ts AudioApi.
 */
import type { Ctx } from '../core/context';
import type { AudioApi } from '../core/contracts';
import { noopAudio } from '../core/testing';

export function createAudio(ctx: Ctx): AudioApi {
  void ctx;
  return noopAudio(); // STUB
}
