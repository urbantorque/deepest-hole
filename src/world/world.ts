/**
 * Lane A. WorldApi implementation: generation + state.dug/oreTaken + placement + pickups.
 * STUB (Phase 0): replace with the real implementation. Contract: src/core/contracts.ts WorldApi.
 */
import type { Ctx } from '../core/context';
import type { WorldApi } from '../core/contracts';
import { FakeWorld } from '../core/testing';

export function createWorld(ctx: Ctx): WorldApi {
  return new FakeWorld(ctx.bus); // STUB
}
