/**
 * Lane E. Chooses CrazyPlatform or MockPlatform (SPEC §16 lifecycle): Mock when the SDK script
 * failed to load, init() threw, or environment === 'disabled'. Nothing else in the codebase
 * touches window.CrazyGames.
 * STUB (Phase 0): replace with crazy.ts / mock.ts; keep the exported signature.
 */
import type { Platform } from '../core/contracts';
import { FakePlatform } from '../core/testing';

export async function createPlatform(): Promise<Platform> {
  const p = new FakePlatform(); // STUB
  await p.init();
  return p;
}
