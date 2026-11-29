/**
 * Lane C. EconomyApi: ores, mutations, backpack, selling, upgrades, shop, offline, rebirth maths.
 * STUB (Phase 0): replace with the real implementation. Contract: src/core/contracts.ts EconomyApi.
 */
import type { Ctx } from '../core/context';
import type { EconomyApi } from '../core/contracts';
import { noopEconomy } from '../core/testing';

export function createEconomy(ctx: Ctx): EconomyApi {
  void ctx;
  return noopEconomy(); // STUB
}
