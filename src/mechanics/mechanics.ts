/**
 * Lane B. MechanicsApi: the seven signature layer mechanics (SPEC §3.1).
 * STUB (Phase 0): replace with the real implementation. Contract: src/core/contracts.ts MechanicsApi.
 */
import type { Ctx } from '../core/context';
import type { MechanicsApi } from '../core/contracts';
import { noopMechanics } from '../core/testing';

export function createMechanics(ctx: Ctx): MechanicsApi {
  void ctx;
  return noopMechanics(); // STUB
}
