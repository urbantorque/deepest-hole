/**
 * Lane F. InspectorApi: trigger -> line director (rate limit, no repeats), Hole Grade (SPEC §11).
 * STUB (Phase 0): replace with the real implementation. Contract: src/core/contracts.ts InspectorApi.
 */
import type { Ctx } from '../core/context';
import type { InspectorApi } from '../core/contracts';
import { noopInspector } from '../core/testing';

export function createInspector(ctx: Ctx): InspectorApi {
  void ctx;
  return noopInspector(); // STUB
}
