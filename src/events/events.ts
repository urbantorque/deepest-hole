/**
 * Lane E. EventsApi: global-clock events (SPEC §9).
 * STUB (Phase 0): replace with the real implementation. Contract: src/core/contracts.ts EventsApi.
 */
import type { Ctx } from '../core/context';
import type { EventsApi } from '../core/contracts';
import { noopEvents } from '../core/testing';

export function createEvents(ctx: Ctx): EventsApi {
  void ctx;
  return noopEvents(); // STUB
}
