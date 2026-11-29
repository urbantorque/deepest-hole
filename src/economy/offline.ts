/**
 * Lane C. Offline earnings (SPEC §7, §17): equipped pets mine coins while you are away, at a rate
 * based on their rarity and the layer you were working in, capped by Night Shift (2 h -> 4 h -> 8 h).
 * Offline time = clamp(now - lastSeen, 0, cap): a clock rollback (now < lastSeen) gives 0.
 */
import type { Balance } from '../config/balance';
import { rowOfDepth } from '../core/field';
import { expectedOreValueAt } from './ores';
import { upgradeValue } from './upgrades';

export function offlineCapSeconds(b: Balance, nightShiftLevel: number): number {
  return upgradeValue(b, 'nightShift', nightShiftLevel) * 3600;
}

/** Seconds of offline time to pay for: clamp(now - lastSeen, 0, cap). NaN/rollback safe. */
export function offlineSeconds(nowMs: number, lastSeenMs: number, capS: number): number {
  const away = (nowMs - lastSeenMs) / 1000;
  if (!Number.isFinite(away) || away <= 0) return 0;
  return Math.min(away, Math.max(0, capS));
}

/**
 * Coins per second for ONE pet of `strength` (rarityStrength x star bonus) while away, when the
 * player's deepest point in this field is `fieldMaxDepthM`.
 */
export function petOfflineRatePerS(b: Balance, strength: number, fieldMaxDepthM: number, permanentMult: number): number {
  const row = rowOfDepth(Math.max(1, fieldMaxDepthM));
  return b.offline.rateBase * strength * expectedOreValueAt(b, row, 0) * permanentMult;
}

/** Total offline coins for a rate and an away time (already capped by the caller; capped again here). */
export function offlineCoins(ratePerS: number, awayS: number, capS: number): number {
  if (!Number.isFinite(awayS) || awayS <= 0 || !Number.isFinite(ratePerS) || ratePerS <= 0) return 0;
  return Math.floor(ratePerS * Math.min(awayS, capS));
}
