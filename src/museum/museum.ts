/**
 * Lane F. MuseumApi: finds journal, fossils, rooms, certificates, lawn plinths (SPEC §10).
 * STUB (Phase 0): replace with the real implementation. Contract: src/core/contracts.ts MuseumApi.
 */
import type { Ctx } from '../core/context';
import type { MuseumApi } from '../core/contracts';
import { noopMuseum } from '../core/testing';

export function createMuseum(ctx: Ctx): MuseumApi {
  void ctx;
  return noopMuseum(); // STUB
}
