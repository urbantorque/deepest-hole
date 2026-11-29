/**
 * Lane E. AdsApi: rewarded placements, midgame rules, cooldowns, adblock/error hiding (SPEC §16).
 * STUB (Phase 0): replace with the real implementation. Contract: src/core/contracts.ts AdsApi.
 */
import type { Ctx } from '../core/context';
import type { AdsApi } from '../core/contracts';
import { noopAds } from '../core/testing';

export function createAds(ctx: Ctx): AdsApi {
  void ctx;
  return noopAds(); // STUB
}
