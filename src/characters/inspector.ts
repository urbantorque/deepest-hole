/**
 * Lane F. The Hole Inspector's director (SPEC §11): trigger -> line, rate limit, no repeats,
 * Hole Grade on surface return, Hole Certificates at 100/250/500/1000 m.
 *
 * Rules (SPEC §11.2, §20.2):
 *  - At most one line per BALANCE.inspector.minGapS (20 s) of game time, for every bubble line.
 *    Lines that arrive inside the gap wait in a small queue; milestone triggers (content table
 *    `milestone: true`) jump ahead of normal ones (the gap stays strict). Stale queued lines
 *    expire (a "nice Legendary" 40 s later would be odd) or are dropped once they no longer fit
 *    (QA R1-05): an event line after its event ended, a layer line once the miner left that
 *    layer. One-off moment lines (content table `moment: true`: a payoff, Gerald...) are dropped
 *    once they would play more than INSPECTOR_TUNING.momentTtlS (8 s) late (QA R2-07); the
 *    first-dig opener is exempt. `dropOnRide` lines (backpack full) are dropped for good once a
 *    lift ride starts (QA R3-15).
 *    The queue is checked for stale lines at 4 Hz, when a line is queued and right before a
 *    queued line is spoken, never on every step (QA R1-11).
 *  - The 10 m line (QA R3-06): reached ~8 s into the gap after the first-dig line, it is a
 *    milestone that waits out that gap. It has no time limit; it is dropped once the field passes
 *    INSPECTOR_TUNING.depth10UntilM (30 m) or at the miner's first return to the surface. On a
 *    fresh field the rival lines (overtook / overtaken) wait behind it until it has been said or
 *    dropped, so the first overtake line never takes its slot.
 *  - First sell and first purchase (QA R3-06): both happen in the hub, where game time (so the
 *    bubble's gap) stands still. Their lines (content table `hub: true`) are claimed at that moment
 *    and shown in the hub's Inspector strip ('inspector:hub'), like discovery-card lines: they
 *    never wait for or use the 20 s gap, still count as spoken, and stay once ever (saved flags).
 *  - Discovery cards carry the Inspector's reaction (QA R2-07, R2-08; DECISIONS "Inspector lines
 *    on discovery cards"): a Weird Find's one-off line (insp.find.<key>, or the duplicates' pool)
 *    and a Buried Room's line (insp.room.<key>.<n>) are claimed by the card through cardLine()
 *    and shown inside it, at the same moment. They never enter the speech-bubble queue, so they
 *    neither wait for nor use up the 20 s gap; they still count as spoken (no repeats).
 *  - Pet-only variants (content table `petVariants`) are skipped while no pet is equipped, and
 *    `noPetVariant` is said first instead (QA R1-14: idle 0 mentions pets).
 *  - Session opener (QA R1-05, SPEC §13 "first-dig line fires on the first break"): in a fresh
 *    hole (field < 10 m at boot) every other line waits in the queue until the first dig, so the
 *    first line of the session is the first-dig line even when the game boots mid-event.
 *  - No line key repeats within a session. Each trigger picks randomly among its unused variants
 *    that exist in the string table (`insp.<trigger>.<n>`); one-off find lines are
 *    `insp.find.<key>` (DECISIONS: Phase 0).
 *  - Speech bubble lasts BALANCE.inspector.bubbleS (3 s); 'inspector:say' {key, trigger, priority}
 *    tells the UI, current() carries the params (crew names).
 * Game time (ctx.clock.gameS) drives the gap and the bubble, so nothing piles up behind menus.
 * Variant counts and milestone flags are read from src/content/inspector.ts at runtime.
 */
import { BALANCE, type Balance } from '../config/balance';
import { FINDS } from '../content/finds';
import { GRADE_VARIANTS, INSPECTOR_TRIGGERS, type InspectorTrigger } from '../content/inspector';
import { ROOM_DEFS } from '../content/rooms';
import type { Ctx } from '../core/context';
import type { EconomyApi, InspectorApi } from '../core/contracts';
import type { GameEvents } from '../core/events';
import { layerOfDepth, layerOfRow } from '../core/field';
import { EVENT_KINDS, GRADES, LAYER_KEYS, type EventKind, type Grade, type LayerId, type MechanicId, type RarityId } from '../core/ids';
import { Rng } from '../core/rng';
import { ROOM_IDS } from '../core/state';
import { has } from '../ui/i18n';

/** Lane F tunables (requested for BALANCE in CONTRACT_CHANGES.md; same values). */
export const INSPECTOR_TUNING = {
  /** Queued milestone lines expire after this many game seconds. */
  milestoneTtlS: BALANCE.inspector.milestoneTtlS,
  /** Queued normal lines expire after this many game seconds. */
  normalTtlS: BALANCE.inspector.normalTtlS,
  queueCap: BALANCE.inspector.queueCap,
  /** Nervous Gerald lines: at most one per this many game seconds on slow / synced knocks. */
  knockLineEveryS: BALANCE.inspector.knockLineEveryS,
  nearLineEveryS: BALANCE.inspector.nearLineEveryS,
  /** A record line only once the previous record is at least this deep (the first trip beats 0 m). */
  recordLineMinPrevM: BALANCE.inspector.recordLineMinPrevM,
  /**
   * A queued "10 m" line is dropped once the field is deeper than this (QA R1-05; 15 m until QA
   * R3-06, when it went stale inside the first-dig line's gap in every first session).
   */
  depth10UntilM: 30,
  /** A queued line about a world row (trigger() with a row) is dropped once the miner is this far from it. */
  roomLineMaxRows: 10,
  /**
   * A queued one-off moment line (content table `moment: true`) is dropped once it would play
   * more than this many game seconds after its moment (QA R2-07: the first-sell line used to
   * play 15-40 s late, underground). Lane U tunable; candidate for BALANCE.inspector.
   */
  momentTtlS: 8,
  /** The queue's stale/expiry sweep runs at this period (s), not every step (QA R1-11). */
  expireEveryS: 0.25,
  /** Hole Grade score -> letter boundaries (score < t[0] = D, ... >= t[3] = S). */
  gradeThresholds: BALANCE.inspector.gradeThresholds as readonly number[],
  /** Expected metres gained per full trip, by layer (normalises the depth part of the grade). */
  depthPerTrip: BALANCE.inspector.depthPerTrip as readonly number[],
  gradeWeights: BALANCE.inspector.gradeWeights,
  gradeCaps: BALANCE.inspector.gradeCaps,
};

export interface InspectorOptions {
  /** Trigger table override (tests). Default: INSPECTOR_TRIGGERS. */
  triggers?: readonly InspectorTrigger[];
  /** String-table lookup override (tests). Default: i18n has(). */
  hasKey?: (key: string) => boolean;
  /** Grade verdict variants per letter. Default: GRADE_VARIANTS. */
  gradeVariants?: number;
  /** Seed for variant picks (tests). Default: from ctx.rng. */
  seed?: number;
}

export interface GradeTrip {
  depthGained: number;
  oreValue: number;
  finds: number;
  /** Deepest metre of the trip (picks the layer the grade is normalised by). */
  maxDepth?: number;
}

/** Expected value of one ore in `layer` (rarity weights x valueOf). */
export function expectedOreValue(
  layer: LayerId,
  weights: readonly (readonly number[])[],
  valueOf: (rarity: number, layer: LayerId) => number,
): number {
  const w = weights[layer] ?? weights[0];
  let tot = 0;
  let sum = 0;
  for (let r = 0; r < w.length; r++) {
    tot += w[r];
    if (w[r] > 0) sum += w[r] * valueOf(r, layer);
  }
  return tot > 0 ? sum / tot : 1;
}

/**
 * Hole Grade score (SPEC §11.2): ore value vs a full backpack of average ore of that layer, depth
 * gained vs a typical trip in that layer, plus finds. ~0.8 is an ordinary good trip (B).
 */
export function gradeScore(trip: GradeTrip, orePerTrip: number, depthPerTrip: number): number {
  const T = INSPECTOR_TUNING;
  const ore = Math.min(T.gradeCaps.ore, Math.max(0, trip.oreValue) / Math.max(1e-6, orePerTrip));
  const depth = Math.min(T.gradeCaps.depth, Math.max(0, trip.depthGained) / Math.max(1e-6, depthPerTrip));
  const finds = Math.min(T.gradeCaps.finds, Math.max(0, trip.finds));
  return T.gradeWeights.ore * ore + T.gradeWeights.depth * depth + T.gradeWeights.find * finds;
}

/**
 * Roadmap Phase 8: a trip's grade score against the economy as it stands: ore value against a full
 * backpack of the deepest layer's average ore, depth against that layer's typical trip. The
 * Inspector's stamp and tools/sim.ts (the full stamp's record rule) share it.
 */
export function scoreTrip(trip: GradeTrip, maxDepth: number, eco: Pick<EconomyApi, 'oreValue' | 'backpackCapacity'>, B: Balance): number {
  const layer = layerOfDepth(Math.max(1, maxDepth));
  const per = expectedOreValue(layer, B.rarity.weightsByLayer, (r, l) => {
    const v = eco.oreValue(r as RarityId, l, 0, false);
    return Number.isFinite(v) && v > 0 ? v : B.rarity.baseValue[r] * B.layers[l].valueMult;
  });
  const capRaw = eco.backpackCapacity();
  const cap = Number.isFinite(capRaw) && capRaw > 0 ? capRaw : B.upgrades.backpack.start;
  return gradeScore(trip, cap * per, INSPECTOR_TUNING.depthPerTrip[layer] ?? 10);
}

export function gradeOfScore(score: number): Grade {
  const t = INSPECTOR_TUNING.gradeThresholds;
  if (!(score >= t[0])) return 'D';
  if (score < t[1]) return 'C';
  if (score < t[2]) return 'B';
  if (score < t[3]) return 'A';
  return 'S';
}

interface Pending {
  used: boolean;
  trigger: string;
  milestone: boolean;
  /** One-off find line queued through trigger(): front of the queue, ahead of milestones. */
  front: boolean;
  /** One-off moment line: expires after INSPECTOR_TUNING.momentTtlS (QA R2-07). */
  moment: boolean;
  params: Record<string, string | number> | undefined;
  atS: number;
  /** World row the line is about (room lines), or -1. */
  row: number;
}

export type InspectorImpl = InspectorApi & {
  /** Keys spoken this session, bubble and card lines alike (tests / QA). */
  readonly spoken: ReadonlySet<string>;
  cardLine(kind: 'find' | 'room', id: number, duplicate?: boolean): string | null;
  /** Grade with the trip's deepest metre (surface:arrived carries it), which picks the layer. */
  grade(trip: GradeTrip): { grade: Grade; verdictKey: string };
};

export function createInspector(ctx: Ctx, opts: InspectorOptions = {}): InspectorImpl {
  const B = ctx.balance;
  const T = INSPECTOR_TUNING;
  const triggers = opts.triggers ?? INSPECTOR_TRIGGERS;
  const hasKey = opts.hasKey ?? has;
  const gradeVariants = opts.gradeVariants ?? GRADE_VARIANTS;
  const rng = new Rng(opts.seed ?? ((ctx.rng.next() * 0x7fffffff) | 0) + 1);
  const table = new Map<string, InspectorTrigger>();
  for (const tr of triggers) table.set(tr.id, tr);

  const spoken = new Set<string>();
  const queue: Pending[] = [];
  for (let i = 0; i < T.queueCap; i++) queue.push({ used: false, trigger: '', milestone: false, front: false, moment: false, params: undefined, atS: 0, row: -1 });
  // Trigger ids whose queued lines can go stale (looked up without building strings per step).
  const eventOf = new Map<string, EventKind>();
  // (Wendy's line is past tense, spoken on 'wendy:end': it never depends on the event still running.)
  for (const k of EVENT_KINDS) if (k !== 'wormMigration') eventOf.set('event.' + k, k);
  const layerOf = new Map<string, number>();
  for (let i = 0; i < LAYER_KEYS.length; i++) layerOf.set('layer.' + LAYER_KEYS[i], i);
  const cand: string[] = [];
  const sayEv: GameEvents['inspector:say'] = { key: '', trigger: '', priority: false };
  const cur = { key: '', params: undefined as Record<string, string | number> | undefined, untilS: 0 };
  let showing = false;
  let lastSpokeS = Number.NEGATIVE_INFINITY;
  let muted = false;
  /** Game seconds since the last periodic queue sweep (QA R1-11). */
  let expireAcc = 0;

  // Session flags (a line set per session; variants make sure nothing repeats).
  let firstDigDone = false;
  /** Fresh hole at boot: hold every other line until the first-dig line has opened the session. */
  let openerPending = ctx.state.fieldMaxDepth < 10;
  let depth10Done = false;
  /**
   * Fresh field: the 10 m line can still come (not said, not dropped, no surface return yet).
   * Rival lines wait behind it meanwhile (QA R3-06). Only with a 10 m line in the table.
   */
  const hasDepth10 = table.has('depth10');
  let depth10Open = hasDepth10 && ctx.state.fieldMaxDepth < 10;
  let recordDoneThisTrip = false;
  let lastActivity = Number.NaN;
  let idleArmed = true;
  const mechDone = new Set<string>();
  let lastKnockLineS = Number.NEGATIVE_INFINITY;
  let lastNearLineS = Number.NEGATIVE_INFINITY;
  const usedVerdicts = new Set<string>();
  let lastVerdict = '';

  const now = (): number => ctx.clock.gameS;

  /** The player has at least one pet in an equip slot (state.equipped: pet id per slot, -1 = empty). */
  function hasPet(): boolean {
    const eq = ctx.state.equipped;
    if (!eq) return false;
    for (let i = 0; i < eq.length; i++) if (eq[i] >= 0) return true;
    return false;
  }

  /** Fill `cand` with the unused, existing line keys of a trigger (pet-only lines need a pet). */
  function candidates(trigger: string): number {
    cand.length = 0;
    const def = table.get(trigger);
    if (def) {
      const petOnly = def.petVariants && def.petVariants.length > 0 && !hasPet() ? def.petVariants : null;
      for (let n = 0; n < def.variants; n++) {
        if (petOnly && petOnly.indexOf(n) >= 0) continue;
        const k = 'insp.' + trigger + '.' + n;
        if (!spoken.has(k) && hasKey(k)) cand.push(k);
      }
    } else {
      // One-off lines (insp.find.<key>): the trigger itself is the key.
      const k = 'insp.' + trigger;
      if (!spoken.has(k) && hasKey(k)) cand.push(k);
    }
    return cand.length;
  }

  function isMilestone(trigger: string): boolean {
    const def = table.get(trigger);
    if (def) return def.milestone;
    return isOneOffFind(trigger);
  }

  /** insp.find.<key>: a find's own one-off line (the 'find' trigger itself is the duplicates' pool). */
  function isOneOffFind(trigger: string): boolean {
    return !table.has(trigger) && trigger.startsWith('find.');
  }

  function canSpeak(): boolean {
    return now() - lastSpokeS >= B.inspector.minGapS;
  }

  /**
   * Variant 0 is the canonical line (the SPEC §11.3 seeds): said the first time a trigger fires.
   * After that, a random unused variant. `prefer` names a variant that suits the moment better.
   */
  function pick(trigger: string, prefer: number): string {
    const base = 'insp.' + trigger + '.';
    if (prefer >= 0) {
      const k = base + prefer;
      if (cand.indexOf(k) >= 0) return k;
    }
    const k0 = base + '0';
    if (cand.indexOf(k0) >= 0) return k0;
    return cand.length === 1 ? cand[0] : cand[Math.floor(rng.next() * cand.length)];
  }

  /**
   * Variant that fits the current situation better than variant 0, or -1. pick() only takes it
   * while it is still unsaid (it must be in `cand`).
   */
  function preferredVariant(trigger: string): number {
    // "firstDig" variant 3 is written for a fresh field after a rebirth.
    if (trigger === 'firstDig' && ctx.state.rebirths > 0) return 3;
    // No pet yet: the pet-free twin of the seed line goes first (QA R1-14).
    const def = table.get(trigger);
    if (def && def.noPetVariant !== undefined && !hasPet()) return def.noPetVariant;
    return -1;
  }

  /** Rival lines wait while a fresh field's 10 m line can still come (QA R3-06). */
  function heldBack(trigger: string): boolean {
    return depth10Open && (trigger === 'overtook' || trigger === 'overtaken');
  }

  function speak(trigger: string, milestone: boolean, params: Record<string, string | number> | undefined): boolean {
    if (trigger === 'depth10') depth10Open = false; // said, or nothing left to say: rivals go on
    if (candidates(trigger) === 0) return false;
    const key = pick(trigger, preferredVariant(trigger));
    spoken.add(key);
    lastSpokeS = now();
    showing = true;
    cur.key = key;
    cur.params = params;
    cur.untilS = lastSpokeS + B.inspector.bubbleS;
    sayEv.key = key;
    sayEv.trigger = trigger;
    sayEv.priority = milestone;
    ctx.bus.emit('inspector:say', sayEv);
    return true;
  }

  /**
   * A queued line that no longer fits the moment (QA R1-05). No strings are built here: the queue
   * sweep runs it at 4 Hz while lines wait (behind the gap or the session opener).
   */
  function isStale(trigger: string, row: number): boolean {
    const p = ctx.player;
    // "Ten metres" waits out the first-dig line's gap; past 30 m or back on the lawn it is old news (QA R3-06).
    if (trigger === 'depth10') return ctx.state.fieldMaxDepth > T.depth10UntilM || (!!p && p.atSurface);
    // "Backpack's full" is about the dig in progress: not once the lift is on its way (QA R3-15).
    const def = table.get(trigger);
    if (def && def.dropOnRide) return !!p && p.lift.state !== 'none';
    const ev = eventOf.get(trigger);
    if (ev !== undefined) return !!ctx.events && !ctx.events.isActive(ev);
    const layer = layerOf.get(trigger);
    if (layer !== undefined) {
      if (!p) return false;
      return p.atSurface || p.y < 0 || layerOfRow(p.y) !== layer;
    }
    if (row >= 0 && p) {
      const dy = p.y - row;
      return p.atSurface || (dy < 0 ? -dy : dy) > T.roomLineMaxRows;
    }
    return false;
  }

  /** Queue order: one-off find lines (2), then milestones (1), then normal lines (0). */
  function rankOf(q: Pending): number {
    return q.front ? 2 : q.milestone ? 1 : 0;
  }

  function enqueue(trigger: string, milestone: boolean, front: boolean, params: Record<string, string | number> | undefined, row: number): void {
    expire(false);
    if (isStale(trigger, row)) return;
    const rank = front ? 2 : milestone ? 1 : 0;
    let slot: Pending | null = null;
    for (const q of queue) if (q.used && q.trigger === trigger) slot = q;
    if (!slot) for (const q of queue) if (!q.used) {
      slot = q;
      break;
    }
    if (!slot) {
      // Full: replace the lowest-ranked, oldest entry, never one that outranks the newcomer
      // (milestones are never pushed out by normal lines, find lines by neither).
      let victim: Pending | null = null;
      for (const q of queue) {
        if (!victim) victim = q;
        else {
          const rq = rankOf(q);
          const rv = rankOf(victim);
          if (rq < rv || (rq === rv && q.atS < victim.atS)) victim = q;
        }
      }
      if (!victim || rankOf(victim) > rank) return;
      slot = victim;
      if (slot.trigger === 'depth10' && trigger !== 'depth10') depth10Open = false;
    }
    slot.used = true;
    slot.trigger = trigger;
    slot.milestone = milestone;
    slot.front = front;
    slot.moment = table.get(trigger)?.moment === true;
    slot.params = params;
    slot.atS = now();
    slot.row = row;
  }

  /** True while any line waits in the queue (a few slots, no allocation). */
  function anyQueued(): boolean {
    for (let i = 0; i < queue.length; i++) if (queue[i].used) return true;
    return false;
  }

  /**
   * True while a queued line could be spoken now. Rival lines held behind a fresh field's 10 m line
   * do not count, so a free gap with only those waiting is not swept every step (QA R1-11).
   */
  function anySpeakable(): boolean {
    for (let i = 0; i < queue.length; i++) if (queue[i].used && !heldBack(queue[i].trigger)) return true;
    return false;
  }

  /**
   * Drop expired queued lines, and with withStale also the ones that no longer fit the moment.
   * Staleness is judged only right before the queue speaks (and while the opener waits): a layer or
   * room line that is stale for a moment (a quick surface trip inside the gap) still plays once the
   * player is back (review of the 4 Hz sweep). Lines with no variants left are skipped when spoken.
   */
  function expire(withStale: boolean): void {
    const t = now();
    for (let i = 0; i < queue.length; i++) {
      const q = queue[i];
      if (!q.used) continue;
      // The 10 m line has no time limit: only its own stale rule drops it (QA R3-06).
      const ttl = q.trigger === 'depth10' ? Number.POSITIVE_INFINITY : q.moment ? T.momentTtlS : q.milestone ? T.milestoneTtlS : T.normalTtlS;
      if (t - q.atS > ttl || (withStale && isStale(q.trigger, q.row))) drop(q);
    }
  }

  function drop(q: Pending): void {
    q.used = false;
    if (q.trigger === 'depth10') depth10Open = false;
  }

  /** Drop queued lines for good (a ride started: backpack full; back on the lawn: 10 m). */
  function dropQueued(trigger: string | null, onRide: boolean): void {
    for (let i = 0; i < queue.length; i++) {
      const q = queue[i];
      if (!q.used) continue;
      if (q.trigger === trigger || (onRide && table.get(q.trigger)?.dropOnRide === true)) drop(q);
    }
  }

  /** Best queued entry: one-off find lines first, then milestones, then the oldest. */
  function nextQueued(): Pending | null {
    let best: Pending | null = null;
    for (let i = 0; i < queue.length; i++) {
      const q = queue[i];
      if (!q.used || heldBack(q.trigger)) continue;
      if (!best) {
        best = q;
        continue;
      }
      const rq = rankOf(q);
      const rb = rankOf(best);
      if (rq > rb || (rq === rb && q.atS < best.atS)) best = q;
    }
    return best;
  }

  function fire(trigger: string, priority?: boolean, params?: Record<string, string | number>, row = -1): boolean {
    if (muted) return false;
    const milestone = priority ?? isMilestone(trigger);
    if (candidates(trigger) === 0) return false;
    // Before the session's first dig in a fresh hole, only the first-dig line may open.
    // The Gerald reveal (SPEC §12, said once per save) never waits behind the line gap: queued, the
    // 8 s moment TTL could drop it for good after a knock line (lead review of QA R2-07).
    // Roadmap Phase 3 (lane G): nor do the finale's lines. Game time stands still while it blocks
    // gameplay, so a queued one would never be said; there are at most three, seconds apart. The
    // rebirth line that opens the new field follows them at the same game second, so it does not
    // wait either (it would land 20 s into the new field; a twist's line queues 20 s behind it).
    const urgent = trigger === 'gerald.reveal' || trigger === 'rebirth' || trigger.startsWith('finale.');
    if ((canSpeak() || urgent) && (!openerPending || trigger === 'firstDig') && !heldBack(trigger)) return speak(trigger, milestone, params);
    enqueue(trigger, milestone, isOneOffFind(trigger), params, row);
    return false;
  }

  /** Is this trigger waiting in the queue? */
  function queued(trigger: string): boolean {
    for (let i = 0; i < queue.length; i++) if (queue[i].used && queue[i].trigger === trigger) return true;
    return false;
  }

  // ---- hub strip lines (QA R3-06) ------------------------------------------------------------
  const hubEv: GameEvents['inspector:hub'] = { key: '', trigger: '' };
  /**
   * First sell / first purchase: the line is claimed now for the hub's Inspector strip (marked as
   * spoken, no repeats) and announced on 'inspector:hub'. It never touches the bubble's gap or queue.
   */
  function hubLine(trigger: string): void {
    if (muted || candidates(trigger) === 0) return;
    const key = pick(trigger, preferredVariant(trigger));
    spoken.add(key);
    hubEv.key = key;
    hubEv.trigger = trigger;
    ctx.bus.emit('inspector:hub', hubEv);
  }

  /** Is (x, y) inside a Buried Room's footprint? (Room loot is taken on entry: QA R3-10.) */
  function inRoom(x: number, y: number): boolean {
    let rooms: ReturnType<Ctx['world']['rooms']>;
    try {
      rooms = ctx.world.rooms();
    } catch {
      return false;
    }
    for (let i = 0; i < rooms.length; i++) {
      const r = rooms[i];
      if (x >= r.x0 && x < r.x0 + r.w && y >= r.y0 && y < r.y0 + r.h) return true;
    }
    return false;
  }

  // ---- certificates (SPEC §11.2) -------------------------------------------------------------
  const certEv: GameEvents['certificate'] = { depth: 0 };
  function checkCertificates(depth: number): void {
    const st = ctx.state;
    const depths = B.inspector.certificateDepths;
    for (let i = 0; i < depths.length; i++) {
      const d = depths[i];
      if (depth >= d && st.certificates.indexOf(d) < 0) {
        st.certificates.push(d);
        certEv.depth = d;
        ctx.bus.emit('certificate', certEv);
        fire('certificate', true);
        ctx.bus.emit('save:request', { reason: 'certificate' });
      }
    }
  }

  // ---- Hole Grade ---------------------------------------------------------------------------
  function verdictFor(g: Grade): string {
    const pool: string[] = [];
    for (let n = 0; n < gradeVariants; n++) {
      const k = 'grade.' + g + '.' + n;
      if (hasKey(k)) pool.push(k);
    }
    if (pool.length === 0) return 'grade.' + g + '.0';
    let fresh = pool.filter((k) => !usedVerdicts.has(k));
    if (fresh.length === 0) {
      for (const k of pool) usedVerdicts.delete(k);
      fresh = pool.filter((k) => k !== lastVerdict);
      if (fresh.length === 0) fresh = pool;
    }
    const key = fresh[Math.floor(rng.next() * fresh.length)];
    usedVerdicts.add(key);
    lastVerdict = key;
    return key;
  }

  function grade(trip: GradeTrip): { grade: Grade; verdictKey: string; score: number } {
    const st = ctx.state;
    const maxDepth = trip.maxDepth ?? st.trip?.maxDepth ?? st.fieldMaxDepth ?? 0;
    const score = scoreTrip(trip, maxDepth, ctx.economy, B);
    const g = gradeOfScore(score);
    return { grade: g, verdictKey: verdictFor(g), score };
  }

  // ---- bus wiring (handlers may call other systems) ------------------------------------------
  const bus = ctx.bus;
  bus.on('block:broken', (p) => {
    if (p.cause !== 'dig' || firstDigDone) return;
    firstDigDone = true;
    openerPending = false;
    if (ctx.state.fieldMaxDepth < 10) fire('firstDig');
  });
  bus.on('depth:changed', (p) => {
    const st = ctx.state;
    if (!depth10Done && p.depth >= 10) {
      depth10Done = true;
      // fieldMaxDepth is updated after this event: below 10 means this is the first time here.
      if (st.fieldMaxDepth < 10) fire('depth10');
      // Spoken at once, or nothing left to say: the rival lines need not wait (QA R3-06).
      if (!queued('depth10')) depth10Open = false;
    }
  });
  // Nervous Gerald lines "now and then" on the knocking (slow rhythm from 500 m, synced from 900 m).
  bus.on('gerald:knock', (p) => {
    const t = now();
    if (p.synced) {
      if (t - lastNearLineS < T.nearLineEveryS) return;
      lastNearLineS = t;
      fire('gerald.near');
    } else {
      if (t - lastKnockLineS < T.knockLineEveryS) return;
      lastKnockLineS = t;
      fire('gerald.knock');
    }
  });
  bus.on('depth:record', (p) => {
    checkCertificates(p.depth);
    if (!recordDoneThisTrip && p.previous >= T.recordLineMinPrevM) {
      recordDoneThisTrip = true;
      fire('record');
    }
  });
  bus.on('surface:left', () => {
    recordDoneThisTrip = false;
  });
  // Once-ever beats are remembered in state.hints (saved string flags, namespaced 'insp.').
  // Both happen in the hub: their lines go to its Inspector strip, not the bubble (QA R3-06).
  bus.on('sell', (p) => {
    const h = ctx.state.hints;
    if (p.amount <= 0 || h['insp.firstSell']) return;
    h['insp.firstSell'] = true;
    hubLine('firstSell');
  });
  bus.on('purchase', () => {
    const h = ctx.state.hints;
    if (h['insp.firstPurchase']) return;
    h['insp.firstPurchase'] = true;
    hubLine('firstPurchase');
  });
  bus.on('backpack:full', () => fire('backpackFull'));
  bus.on('lift:rideStart', (p) => {
    // "Backpack's full" no longer fits once the lift is on its way (QA R3-15).
    dropQueued(null, true);
    if (p.dir === 'up' && p.durationS > B.lift.skipRideMinS) fire('lift.ride');
  });
  // Back on the lawn: a queued "ten metres" is old news, and the rival lines stop waiting (QA R3-06).
  bus.on('lift:arrived', (p) => {
    if (p.where !== 'surface') return;
    dropQueued('depth10', false);
    depth10Open = false;
  });
  bus.on('offline:earnings', (p) => {
    if (p.coins > 0) fire('welcomeBack');
  });
  // The Dino Nest's egg is taken on entry and its room card already speaks about it (QA R3-10).
  bus.on('egg:found', (p) => {
    if (!inRoom(p.x, p.y)) fire('eggFound');
  });
  bus.on('layer:entered', (p) => {
    if (p.first && p.layer > 0) fire('layer.' + LAYER_KEYS[p.layer]);
  });
  // Mechanic lines land on the mechanic's first payoff in a session (the chain, the blast...),
  // not on first sight: the UI's one-line hint already explains it when it comes into view.
  const mech = (m: MechanicId): void => {
    if (mechDone.has(m)) return;
    mechDone.add(m);
    fire('mech.' + m);
  };
  bus.on('worm:boost', () => mech('worm'));
  bus.on('pot:burst', () => mech('pot'));
  bus.on('fault:chain', (p) => {
    if (p.cells > 1) mech('fault');
  });
  bus.on('gas:blast', () => mech('gas'));
  bus.on('combo', (p) => {
    if (p.mult >= 2) mech('crystal');
  });
  bus.on('heat:full', () => {
    if (mechDone.has('heat')) fire('heat.full');
    else mech('heat');
  });
  bus.on('void:float', () => mech('void'));
  // Roadmap Phase 7: Dig Fever. The first full meter of a session, and each firing (no repeats
  // within a session keeps it to the first few). A ready line that had to queue (another line was
  // just said) may expire unsaid: the next full meter tries again.
  let feverReadySaid = false;
  bus.on('fever:ready', () => {
    if (feverReadySaid || queued('fever.ready')) return;
    feverReadySaid = fire('fever.ready');
  });
  bus.on('fever:start', () => fire('fever.start'));
  bus.on('mechanic:first', (p) => {
    // Heat and the Void have no single "payoff" break: speak on first appearance there.
    if (p.mechanic === 'void') mech('void');
  });
  bus.on('rival:overtake', (p) => {
    let crew = '';
    try {
      crew = ctx.rivals.nameOf(p.crewId);
    } catch {
      crew = '';
    }
    fire(p.byPlayer ? 'overtook' : 'overtaken', undefined, crew ? { crew } : undefined);
  });
  bus.on('rumble:escaped', () => fire('rumbleEscape'));
  bus.on('cavein', (p) => {
    if (p.guard && table.has('caveIn.guard')) fire('caveIn.guard');
    else fire('caveIn');
  });
  bus.on('ore:collected', (p) => {
    if (p.rarity >= 4) fire('rareOre');
  });
  // 'find:found' and 'room:discovered' have no bubble line: the discovery card claims the
  // Inspector's reaction through cardLine() and shows it inside the card (QA R2-07, R2-08).
  bus.on('fossil:found', (p) => {
    if (p.duplicate) return;
    // The piece that completes a set gets the fossilSet line instead (fossil:setComplete follows).
    const set = ctx.state.fossils[p.set];
    let complete = !!set && set.length > 0;
    if (set) for (let i = 0; i < set.length; i++) if (!set[i]) complete = false;
    if (!complete) fire('fossil');
  });
  bus.on('fossil:setComplete', () => fire('fossilSet'));
  bus.on('event:start', (p) => {
    // Wendy's line is about her passing ("That was Wendy"): it plays when her pass ends.
    if (p.kind !== 'wormMigration') fire('event.' + p.kind);
  });
  bus.on('wendy:end', () => fire('event.wormMigration'));
  bus.on('gerald:seen', () => fire('gerald.reveal', true));
  // Quiet during the rebirth cinematic (teleports there would trip depth lines); back on rebirth:done.
  bus.on('rebirth:cinematicStart', () => {
    muted = true;
    openerPending = false; // after a rebirth the rebirth line opens the new field
    for (const q of queue) q.used = false;
  });
  bus.on('rebirth:done', () => {
    muted = false;
    // A fresh field: its first dig and first 10 m get their lines again (firstDig variant 3 fits).
    firstDigDone = false;
    depth10Done = false;
    depth10Open = hasDepth10 && ctx.state.fieldMaxDepth < 10;
    fire('rebirth', true);
  });
  bus.on('pet:hatched', () => fire('hatch'));
  // Roadmap Phase 8: the big stamp only for the first stamp ever or a record trip (the best grade
  // score so far, state.bestGradeScore); any other trip gets the short stamp in the corner.
  bus.on('surface:arrived', (p) => {
    const g = grade(p);
    const st = ctx.state;
    const best = st.bestGradeScore;
    const first = !(best >= 0);
    const record = !first && g.score > best + 1e-9;
    if (first || record) st.bestGradeScore = Number.isFinite(g.score) ? g.score : 0;
    ctx.bus.emit('grade:stamped', { grade: g.grade, verdictKey: g.verdictKey, full: first || record, record });
  });

  // ---- discovery cards (QA R2-07, R2-08) ------------------------------------------------------
  const cardEv: GameEvents['inspector:card'] = { key: '', kind: 'find', id: 0 };
  /**
   * The Inspector's line for a discovery card, claimed now: a new find's one-off line (or, for a
   * duplicate or a find without one, the duplicates' pool), a room's line (variant 0 first). The
   * key counts as spoken (no repeats within a session) but never touches the bubble's gap or queue.
   * null when nothing is left to say (or during the rebirth cinematic).
   */
  function cardLine(kind: 'find' | 'room', id: number, duplicate = false): string | null {
    if (muted) return null;
    let trigger = '';
    if (kind === 'find') {
      const def = FINDS[id];
      const own = def ? 'find.' + def.key : '';
      trigger = !duplicate && own && hasKey('insp.' + own) && !spoken.has('insp.' + own) ? own : 'find';
    } else {
      const key = ROOM_DEFS[id]?.key ?? ROOM_IDS[id];
      if (!key) return null;
      trigger = 'room.' + key;
    }
    if (candidates(trigger) === 0) return null;
    const key = pick(trigger, preferredVariant(trigger));
    spoken.add(key);
    cardEv.key = key;
    cardEv.kind = kind;
    cardEv.id = id;
    ctx.bus.emit('inspector:card', cardEv);
    return key;
  }

  const api: InspectorImpl = {
    spoken,
    cardLine,
    update(dt: number): void {
      const t = now();
      if (showing && t >= cur.untilS) showing = false;
      // Safety net: never stay muted once no cinematic is running.
      if (muted && ctx.characters && !ctx.characters.cinematic) muted = false;
      // Idle (SPEC §11.2: 60 s without input). Re-armed by any new input.
      const act = ctx.input ? ctx.input.lastActivityS : 0;
      if (act !== lastActivity) {
        lastActivity = act;
        idleArmed = true;
      }
      if (idleArmed && t - act >= B.inspector.idleS && !(ctx.player && ctx.player.atSurface)) {
        idleArmed = false;
        fire('idle');
      }
      // The opener only waits for a fresh hole's first dig (a teleport past 10 m ends the wait).
      if (openerPending && (firstDigDone || ctx.state.fieldMaxDepth >= 10)) openerPending = false;
      // Past 30 m the 10 m line is gone for this field: rival lines stop waiting for it (QA R3-06).
      if (depth10Open && ctx.state.fieldMaxDepth > T.depth10UntilM) depth10Open = false;
      // Periodic sweep of stale / expired lines (4 Hz, not every step: QA R1-11).
      if (dt > 0) expireAcc += dt;
      if (expireAcc >= T.expireEveryS) {
        expireAcc -= T.expireEveryS;
        if (expireAcc >= T.expireEveryS) expireAcc = 0; // a long step: no backlog of sweeps
        if (anyQueued()) expire(openerPending);
      }
      if (!canSpeak() || openerPending || !anySpeakable()) return;
      // About to speak from the queue: drop what no longer fits first.
      expire(true);
      // Find lines first, then milestones, then the oldest; a line with no variants left is skipped.
      for (let guard = 0; guard < queue.length; guard++) {
        const q = nextQueued();
        if (!q) return;
        q.used = false;
        if (speak(q.trigger, q.milestone, q.params)) return;
      }
    },

    trigger(trigger: string, o?: { priority?: boolean; params?: Record<string, string | number> }): boolean {
      return fire(trigger, o?.priority, o?.params);
    },

    current() {
      if (!showing || now() >= cur.untilS) return null;
      return cur;
    },

    grade,
  };

  // Certificates the record already earned (older saves): award silently at boot.
  {
    const st = ctx.state;
    for (const d of B.inspector.certificateDepths) if (st.recordDepth >= d && st.certificates.indexOf(d) < 0) st.certificates.push(d);
  }
  return api;
}

/** Grade letters worst..best (re-export for tests/UI). */
export { GRADES };
