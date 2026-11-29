/**
 * Lane F. The Hole Inspector's director (SPEC §11): trigger -> line, rate limit, no repeats,
 * Hole Grade on surface return, Hole Certificates at 100/250/500/1000 m.
 *
 * Rules (SPEC §11.2, §20.2):
 *  - At most one line per BALANCE.inspector.minGapS (20 s) of game time, for every bubble line.
 *    Lines that arrive inside the gap wait in a small queue; milestone triggers (content table
 *    `milestone: true`) jump ahead of normal ones (the gap stays strict). Stale queued lines
 *    expire (a "nice Legendary" 40 s later would be odd) or are dropped once they no longer fit
 *    (QA R1-05): an event line after its event ended, "ten metres" once the field is past 15 m,
 *    a layer line once the miner left that layer. One-off moment lines (content table
 *    `moment: true`: first sell, a payoff, Gerald...) are dropped once they would play more than
 *    INSPECTOR_TUNING.momentTtlS (8 s) late, and surface lines (`surfaceOnly`: first sell, first
 *    purchase) as soon as the miner has left the lawn (QA R2-07). The first-dig opener is exempt.
 *    The queue is checked for stale lines at 4 Hz, when a line is queued and right before a
 *    queued line is spoken, never on every step (QA R1-11).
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
import { BALANCE } from '../config/balance';
import { FINDS } from '../content/finds';
import { GRADE_VARIANTS, INSPECTOR_TRIGGERS, type InspectorTrigger } from '../content/inspector';
import { ROOM_DEFS } from '../content/rooms';
import type { Ctx } from '../core/context';
import type { InspectorApi } from '../core/contracts';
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
  /** A queued "10 m" line is dropped once the field is this many metres past 10 m (QA R1-05). */
  depthLineSlackM: 5,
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

  function speak(trigger: string, milestone: boolean, params: Record<string, string | number> | undefined): boolean {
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
    if (trigger === 'depth10') return ctx.state.fieldMaxDepth > 10 + T.depthLineSlackM;
    // A surface line (first sell, first purchase) never plays once the miner has left the lawn
    // (QA R2-07: "Money for dirt" used to land underground, on the ride down).
    const def = table.get(trigger);
    if (def && def.surfaceOnly) return !!p && (!p.atSurface || p.lift.state !== 'none');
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
      const ttl = q.moment ? T.momentTtlS : q.milestone ? T.milestoneTtlS : T.normalTtlS;
      if (t - q.atS > ttl || (withStale && isStale(q.trigger, q.row))) q.used = false;
    }
  }

  /** Best queued entry: one-off find lines first, then milestones, then the oldest. */
  function nextQueued(): Pending | null {
    let best: Pending | null = null;
    for (let i = 0; i < queue.length; i++) {
      const q = queue[i];
      if (!q.used) continue;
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
    const urgent = trigger === 'gerald.reveal';
    if ((canSpeak() || urgent) && (!openerPending || trigger === 'firstDig')) return speak(trigger, milestone, params);
    enqueue(trigger, milestone, isOneOffFind(trigger), params, row);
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

  function grade(trip: GradeTrip): { grade: Grade; verdictKey: string } {
    const st = ctx.state;
    const maxDepth = trip.maxDepth ?? st.trip?.maxDepth ?? st.fieldMaxDepth ?? 0;
    const layer = layerOfDepth(Math.max(1, maxDepth));
    const eco = ctx.economy;
    const per = expectedOreValue(layer, B.rarity.weightsByLayer, (r, l) => {
      const v = eco.oreValue(r as RarityId, l, 0, false);
      return Number.isFinite(v) && v > 0 ? v : B.rarity.baseValue[r] * B.layers[l].valueMult;
    });
    const capRaw = eco.backpackCapacity();
    const cap = Number.isFinite(capRaw) && capRaw > 0 ? capRaw : B.upgrades.backpack.start;
    const score = gradeScore(trip, cap * per, T.depthPerTrip[layer] ?? 10);
    const g = gradeOfScore(score);
    return { grade: g, verdictKey: verdictFor(g) };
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
  bus.on('sell', (p) => {
    const h = ctx.state.hints;
    if (p.amount <= 0 || h['insp.firstSell']) return;
    h['insp.firstSell'] = true;
    fire('firstSell');
  });
  bus.on('purchase', () => {
    const h = ctx.state.hints;
    if (h['insp.firstPurchase']) return;
    h['insp.firstPurchase'] = true;
    fire('firstPurchase');
  });
  bus.on('backpack:full', () => fire('backpackFull'));
  bus.on('lift:rideStart', (p) => {
    if (p.dir === 'up' && p.durationS > B.lift.skipRideMinS) fire('lift.ride');
  });
  bus.on('offline:earnings', (p) => {
    if (p.coins > 0) fire('welcomeBack');
  });
  bus.on('egg:found', () => fire('eggFound'));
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
    fire('rebirth', true);
  });
  bus.on('pet:hatched', () => fire('hatch'));
  bus.on('surface:arrived', (p) => {
    const g = grade(p);
    ctx.bus.emit('grade:stamped', { grade: g.grade, verdictKey: g.verdictKey });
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
      // Periodic sweep of stale / expired lines (4 Hz, not every step: QA R1-11).
      if (dt > 0) expireAcc += dt;
      if (expireAcc >= T.expireEveryS) {
        expireAcc -= T.expireEveryS;
        if (expireAcc >= T.expireEveryS) expireAcc = 0; // a long step: no backlog of sweeps
        if (anyQueued()) expire(openerPending);
      }
      if (!canSpeak() || openerPending || !anyQueued()) return;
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
