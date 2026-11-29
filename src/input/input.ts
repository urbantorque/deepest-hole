/**
 * Lane B. InputApi: keyboard, mouse, touch (SPEC §2, §16 scroll prevention).
 * STUB (Phase 0): replace with the real implementation. Contract: src/core/contracts.ts InputApi.
 */
import type { Ctx } from '../core/context';
import type { InputApi } from '../core/contracts';
import { noopInput } from '../core/testing';

export function createInput(ctx: Ctx): InputApi {
  void ctx;
  return noopInput(); // STUB
}
