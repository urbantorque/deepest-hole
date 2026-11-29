/**
 * Lane A. RenderApi: three.js scene, camera, terrain chunks, lamp shader, particles, surface.
 * STUB (Phase 0): replace with the real implementation. Contract: src/core/contracts.ts RenderApi.
 */
import type { Ctx } from '../core/context';
import type { RenderApi } from '../core/contracts';
import { noopRender } from '../core/testing';

export function createRender(ctx: Ctx): RenderApi {
  void ctx;
  return noopRender(); // STUB
}
