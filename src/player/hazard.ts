/**
 * Lane B. HazardApi: rumble + cave-in (SPEC §6).
 * STUB (Phase 0): replace with the real implementation. Contract: src/core/contracts.ts HazardApi.
 */
import type { Ctx } from '../core/context';
import type { HazardApi } from '../core/contracts';
import { noopHazard } from '../core/testing';

export function createHazard(ctx: Ctx): HazardApi {
  void ctx;
  return noopHazard(); // STUB
}
