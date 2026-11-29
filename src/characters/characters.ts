/**
 * Lane F. CharactersApi: miner, Inspector, Gerald, Wendy, pet models, rebirth cinematic (SPEC §11-14).
 * STUB (Phase 0): replace with the real implementation. Contract: src/core/contracts.ts CharactersApi.
 */
import type { Ctx } from '../core/context';
import type { CharactersApi } from '../core/contracts';
import { noopCharacters } from '../core/testing';

export function createCharacters(ctx: Ctx): CharactersApi {
  void ctx;
  return noopCharacters(); // STUB
}
