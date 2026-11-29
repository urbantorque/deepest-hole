/**
 * Lane C. PetsApi: eggs, hatching, equip, abilities, offline rate (SPEC §7).
 * STUB (Phase 0): replace with the real implementation. Contract: src/core/contracts.ts PetsApi.
 */
import type { Ctx } from '../core/context';
import type { PetsApi } from '../core/contracts';
import { noopPets } from '../core/testing';

export function createPets(ctx: Ctx): PetsApi {
  void ctx;
  return noopPets(); // STUB
}
