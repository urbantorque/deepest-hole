/**
 * Lane E. The global event schedule (SPEC §9), pure and identical for every player everywhere.
 *  slot      = floor(UTC ms / slotMs)            (5-minute slots)
 *  event     = deterministic hash of the slot index, never the same kind in two consecutive slots
 *  live      = the first activeMs (90 s) of the slot
 *
 * No-repeat construction (non-recursive, O(1) per slot): even slots take hash(slot) % 3 freely
 * (even slots are never adjacent). An odd slot takes a kind different from BOTH even neighbours:
 * if they differ there is exactly one such kind; if they match, one of the other two by a second
 * hash bit. So kind(s) != kind(s + 1) for every s, and each kind is 1/3 of slots.
 */
import { BALANCE } from '../config/balance';
import { EVENT_KINDS, type EventKind } from '../core/ids';
import { hash1 } from '../core/rng';

/** Shared by everyone: derived from the one global world seed. */
export const EVENT_SEED = (BALANCE.world.seed ^ 0x5eede7e5) >>> 0;
const PICK_SEED = (EVENT_SEED ^ 0x0dd51075) >>> 0;
const WENDY_SEED = (EVENT_SEED ^ 0x3e4d7a11) >>> 0;

export function slotOf(ms: number, slotMs: number = BALANCE.events.slotMs): number {
  return Math.floor(ms / slotMs);
}

export function slotStartMs(slot: number, slotMs: number = BALANCE.events.slotMs): number {
  return slot * slotMs;
}

function isEven(n: number): boolean {
  return ((n % 2) + 2) % 2 === 0;
}

function rawIndex(slot: number): number {
  return hash1(EVENT_SEED, slot) % EVENT_KINDS.length;
}

/** Index into EVENT_KINDS for a slot. */
export function eventIndexForSlot(slot: number): number {
  if (isEven(slot)) return rawIndex(slot);
  const a = rawIndex(slot - 1);
  const b = rawIndex(slot + 1);
  if (a !== b) return 3 - a - b; // the one kind that is neither neighbour (kinds are 0, 1, 2)
  return (a + 1 + (hash1(PICK_SEED, slot) & 1)) % 3;
}

export function eventForSlot(slot: number): EventKind {
  return EVENT_KINDS[eventIndexForSlot(slot)];
}

/** Wendy's depth below the player for a slot: wendyDepthOffset[0]..[1] rows (5..15). */
export function wendyOffsetForSlot(slot: number, salt = 0): number {
  const [lo, hi] = BALANCE.events.wendyDepthOffset;
  const span = hi - lo + 1;
  return lo + ((hash1(WENDY_SEED, slot) + salt) % span);
}
