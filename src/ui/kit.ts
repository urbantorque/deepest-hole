/**
 * Lane D. What every UI module receives: the game context, the document, and a few shared
 * helpers (text with content fallbacks, number formats, toasts). Built once in ui.ts init().
 */
import type { Ctx } from '../core/context';
import { formatNumber } from '../core/format';
import type { RewardedPlacement } from '../core/ids';
import { has, t } from './i18n';
import { groupInt } from './logic/core';

export type Tone = 'info' | 'good' | 'epic' | 'warn';
export type Params = Record<string, string | number>;

export interface Kit {
  readonly ctx: Ctx;
  readonly doc: Document;
  /** Resume WebAudio inside a user gesture (every UI press calls it). */
  unlock(): void;
  isTouch(): boolean;
  toast(key: string, params?: Params, tone?: Tone): void;
  /** Visible reward animation after a rewarded ad paid out (SPEC §16). */
  reward(placement: RewardedPlacement): void;
  /** An ad is pending or playing: UI presses must do nothing (QA R2-06, CrazyGames input rule). Optional for test kits. */
  busy?(): boolean;
}

/** t(key) when the key exists, else t(fallback). Content keys (Lane F) may still be missing. */
export function tf(key: string, fallback: string, params?: Params): string {
  return has(key) ? t(key, params) : t(fallback, params);
}

/** Lines whose params were not supplied keep "{crew}" placeholders: replace them with "Someone". */
export function fillLeftovers(s: string): string {
  return s.indexOf('{') < 0 ? s : s.replace(/\{\w+\}/g, t('ui.someone'));
}

/** Crew / board names may arrive as i18n keys ('crew.molePatrol') or display text. */
export function displayName(name: string): string {
  if (!name) return '';
  if (has(name)) return t(name);
  if (has('crew.' + name)) return t('crew.' + name);
  return name;
}

export function fmtCoins(n: number): string {
  return formatNumber(Math.floor(n));
}

export function fmtDepth(m: number): string {
  return t('unit.m', { n: groupInt(Math.max(0, Math.floor(m))) });
}

export { formatClock as fmtClock } from '../core/format';
