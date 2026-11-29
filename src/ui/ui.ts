/**
 * Lane D. UiApi: DOM HUD, panels, hints, toasts, popups, board (SPEC §15).
 * STUB (Phase 0): replace with the real implementation. Contract: src/core/contracts.ts UiApi.
 */
import type { Ctx } from '../core/context';
import type { UiApi } from '../core/contracts';
import { noopUi } from '../core/testing';

export function createUi(ctx: Ctx): UiApi {
  void ctx;
  return noopUi(); // STUB
}
