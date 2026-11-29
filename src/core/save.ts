/**
 * Lane C. Save system (SPEC §17): one JSON blob under BALANCE.save.key via Platform.data,
 * `version` + migrations, RLE-encoded row masks, corrupt-save backup, size limits.
 * STUB (Phase 0): replace with the real implementation; keep the exported signatures.
 */
import type { Ctx } from './context';
import type { SaveApi } from './contracts';
import type { GameState } from './state';
import { noopSave } from './testing';

/** GameState -> JSON string (RowMasks RLE-encoded, bitsets packed). */
export function serializeState(state: GameState): string {
  return JSON.stringify({ version: state.version }); // STUB
}

/** JSON string -> migrated, validated GameState; null if corrupt/unreadable. Never throws. */
export function deserializeState(json: string, nowMs: number): GameState | null {
  void json;
  void nowMs;
  return null; // STUB
}

export function createSave(ctx: Ctx): SaveApi {
  void ctx;
  return noopSave(); // STUB
}
