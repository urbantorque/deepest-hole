/**
 * Lane D. Pure UI logic (no DOM): throttling, count-ups, panel/gameplay pairing, rewarded-button
 * pairing, grade stamp flow, NEW DEPTH RECORD gating, return-card auto-collect.
 * Everything here is unit-tested in tests/d-*.test.ts.
 */
import { numberGroupSep } from '../../core/format';
import type { AdsHiddenReason } from '../../core/contracts';
import type { PanelId, RewardedPlacement } from '../../core/ids';

// ---------------------------------------------------------------------------------------------
// Throttle (SPEC §15/§18: HUD text updates at <= 10 Hz)
// ---------------------------------------------------------------------------------------------

export class Throttle {
  readonly period: number;
  private acc: number;
  constructor(hz: number) {
    this.period = 1 / Math.max(0.001, hz);
    this.acc = this.period; // first call ticks immediately
  }
  /** Advance by dt seconds; true at most once per period (backlog is dropped, never bursts). */
  tick(dt: number): boolean {
    if (dt > 0 && Number.isFinite(dt)) this.acc += dt;
    if (this.acc < this.period - 1e-7) return false; // epsilon: 6 frames at 60 Hz is one period
    this.acc -= this.period;
    if (this.acc >= this.period) this.acc = 0;
    return true;
  }
}

// ---------------------------------------------------------------------------------------------
// Count-up (SPEC §14 coin count-up on sell)
// ---------------------------------------------------------------------------------------------

export class CountUp {
  value = 0;
  private from = 0;
  private to = 0;
  private t = 1;
  constructor(private readonly durS = 0.7) {}
  snap(v: number): void {
    this.value = this.from = this.to = v;
    this.t = 1;
  }
  /** Increases animate; decreases (spending) snap so the player never sees money they lack. */
  setTarget(v: number): void {
    if (v === this.to) return;
    if (v < this.value) {
      this.snap(v);
      return;
    }
    this.from = this.value;
    this.to = v;
    this.t = 0;
  }
  get target(): number {
    return this.to;
  }
  get animating(): boolean {
    return this.t < 1;
  }
  update(dt: number): void {
    if (this.t >= 1) return;
    this.t = Math.min(1, this.t + (dt > 0 ? dt : 0) / this.durS);
    const k = 1 - (1 - this.t) * (1 - this.t) * (1 - this.t);
    this.value = this.t >= 1 ? this.to : this.from + (this.to - this.from) * k;
  }
  display(): number {
    return Math.floor(this.value);
  }
}

// ---------------------------------------------------------------------------------------------
// Full panels <-> gameplay gate (SPEC §16: gameplayStop when a full panel opens)
// ---------------------------------------------------------------------------------------------

export interface BlockGate {
  block(reason: string): void;
  unblock(reason: string): void;
}

/** Full panels stop gameplay. Cards (find/room/certificate) are non-blocking and never listed here. */
export const FULL_PANELS: readonly PanelId[] = ['hub', 'caveIn', 'hatch'];

export function isFullPanel(p: PanelId): boolean {
  return p === 'hub' || p === 'caveIn' || p === 'hatch';
}

/**
 * Tracks open full panels. Opening calls gate.block('panel:<id>') exactly once; closing calls
 * gate.unblock exactly once; repeated open/close calls are ignored.
 */
export class PanelStack {
  private readonly open = new Set<PanelId>();
  constructor(
    private readonly gate: () => BlockGate,
    private readonly onChange?: (panel: PanelId, open: boolean) => void,
  ) {}
  isOpen(p: PanelId): boolean {
    return this.open.has(p);
  }
  any(): boolean {
    return this.open.size > 0;
  }
  openPanel(p: PanelId): boolean {
    if (!isFullPanel(p) || this.open.has(p)) return false;
    this.open.add(p);
    this.gate().block('panel:' + p);
    if (this.onChange) this.onChange(p, true);
    return true;
  }
  closePanel(p: PanelId): boolean {
    if (!this.open.has(p)) return false;
    this.open.delete(p);
    this.gate().unblock('panel:' + p);
    if (this.onChange) this.onChange(p, false);
    return true;
  }
  closeAll(): void {
    for (const p of FULL_PANELS) this.closePanel(p);
  }
}

// ---------------------------------------------------------------------------------------------
// Rewarded pairing (SPEC §16: video icon + identical coin/decline twin, no dead buttons)
// ---------------------------------------------------------------------------------------------

export interface AdsView {
  rewardedVisible(placement: RewardedPlacement): boolean;
  readonly adsHidden: boolean;
  /** Why ads are hidden (AdsApi.hiddenReason). Missing = unknown: the generic notice. */
  readonly hiddenReason?: AdsHiddenReason | null;
}

export interface PairState {
  /** Show the ▶ rewarded button. */
  ad: boolean;
  /** Show its coin / decline twin (identical size and style). */
  alt: boolean;
  /** Show the short inline notice next to the coin option. */
  notice: boolean;
  /** en.ts key of that notice ('' while no notice is shown): see adsNoticeKey(). */
  noticeKey: string;
}

export function newPair(): PairState {
  return { ad: false, alt: false, notice: false, noticeKey: '' };
}

/**
 * The one place that picks the "video rewards are off" notice text (QA R1-19). CrazyGames rule: a
 * feature blocked because of an ad blocker must say so, so the adblock case names it; ads that are
 * off for the whole session say so too; a plain error keeps the short "resting" line.
 */
export function adsNoticeKey(reason: AdsHiddenReason | null | undefined): string {
  if (reason === 'adblock') return 'ads.adblockNotice';
  if (reason === 'disabled') return 'ads.unavailableNotice';
  return 'ads.hiddenNotice';
}

/** Placements whose twin is a coin (or plain collect) option that works without any ad. */
export function hasCoinAlternative(p: RewardedPlacement): boolean {
  return p !== 'skipRide';
}

/**
 * offerOpen = the offer exists right now (not active / on its own cooldown, ride > 6 s, ...).
 * Invariants (tested): ad => alt; coin placements always keep their alt while the offer is open;
 * the notice only appears beside a coin alternative and only while ads are hidden.
 */
export function pairState(ads: AdsView, placement: RewardedPlacement, offerOpen: boolean, out: PairState): PairState {
  if (!offerOpen) {
    out.ad = false;
    out.alt = false;
    out.notice = false;
    out.noticeKey = '';
    return out;
  }
  const coinAlt = hasCoinAlternative(placement);
  const vis = !!ads.rewardedVisible(placement);
  out.ad = vis;
  out.alt = coinAlt ? true : vis;
  out.notice = coinAlt && !!ads.adsHidden && !vis;
  out.noticeKey = out.notice ? adsNoticeKey(ads.hiddenReason) : '';
  return out;
}

// ---------------------------------------------------------------------------------------------
// Hole Grade stamp (ARCHITECTURE §5: grade:stamped -> D stamp ~1.6 s -> grade:done)
// ---------------------------------------------------------------------------------------------

/**
 * Exactly one grade:done per surface:arrived, whatever order 'grade:stamped' and
 * 'surface:arrived' are delivered in (Lane F's listener usually runs before ours, so the stamp
 * often arrives first). If no stamp comes at all, a fallback releases the hub anyway.
 */
export class GradeFlow {
  phase: 'idle' | 'waiting' | 'stamping' = 'idle';
  grade = '';
  verdictKey = '';
  private t = 0;
  private owed = 0;
  /** Seconds the current stamp holds the hub back (stampS, or a short stamp's hold: Roadmap Phase 8). */
  private limitS: number;
  constructor(
    readonly stampS = 1.6,
    readonly fallbackS = 2.5,
  ) {
    this.limitS = stampS;
  }
  onArrived(): void {
    this.owed = 1;
    if (this.phase === 'idle') {
      this.phase = 'waiting';
      this.t = 0;
    }
  }
  /**
   * Returns true when a new stamp animation should start (false if one is already showing).
   * holdS (Roadmap Phase 8): how long this stamp holds the hub back; a short stamp passes its own.
   */
  onStamped(grade: string, verdictKey: string, holdS = this.stampS): boolean {
    this.grade = grade;
    this.verdictKey = verdictKey;
    if (this.phase === 'stamping') return false;
    this.phase = 'stamping';
    this.t = 0;
    this.limitS = holdS > 0 ? holdS : 0;
    return true;
  }
  /** Seconds the current stamp holds the hub back. */
  get holdS(): number {
    return this.limitS;
  }
  get stamping(): boolean {
    return this.phase === 'stamping';
  }
  /** Seconds into the current stamp (for the DOM). */
  get elapsed(): number {
    return this.t;
  }
  /** Advance; returns true exactly when grade:done must be emitted. */
  update(dt: number): boolean {
    if (this.phase === 'idle') return false;
    this.t += dt > 0 ? dt : 0;
    const limit = this.phase === 'stamping' ? this.limitS : this.fallbackS;
    if (this.t < limit) return false;
    this.phase = 'idle';
    this.t = 0;
    if (this.owed > 0) {
      this.owed = 0;
      return true;
    }
    return false;
  }
}

// ---------------------------------------------------------------------------------------------
// NEW DEPTH RECORD: at most once per trip, when the trip first beats the previous record
// ---------------------------------------------------------------------------------------------

export class RecordBanner {
  private base = 0;
  private shown = false;
  constructor(private readonly minBase = 10) {}
  startTrip(record: number): void {
    this.base = record;
    this.shown = false;
  }
  onRecord(depth: number): boolean {
    if (this.shown || this.base < this.minBase || !(depth > this.base)) return false;
    this.shown = true;
    return true;
  }
}

// ---------------------------------------------------------------------------------------------
// Return card (SPEC §7): [Collect] / [▶ x2], auto-collect after 15 s or on the first dig
// ---------------------------------------------------------------------------------------------

export class ReturnCardLogic {
  active = false;
  coins = 0;
  passedBy: string[] = [];
  private t = 0;
  private collected = false;
  constructor(readonly autoS = 15) {}
  open(coins: number, passedBy: readonly string[]): void {
    this.active = true;
    this.collected = false;
    this.coins = Math.max(0, Math.floor(coins));
    this.passedBy = passedBy.slice();
    this.t = 0;
  }
  get timeLeft(): number {
    return Math.max(0, this.autoS - this.t);
  }
  /** Advance; returns true when the card auto-collects now. Paused while an ad is pending. */
  update(dt: number, adBusy: boolean): boolean {
    if (!this.active || this.collected || adBusy) return false;
    this.t += dt > 0 ? dt : 0;
    return this.t >= this.autoS;
  }
  /** The player started digging: auto-collect (once). */
  onDig(): boolean {
    return this.active && !this.collected;
  }
  /** Take the payout exactly once. Returns null if already collected. */
  collect(doubled: boolean): { coins: number; doubled: boolean } | null {
    if (!this.active || this.collected) return null;
    this.collected = true;
    this.active = false;
    return { coins: doubled ? this.coins * 2 : this.coins, doubled };
  }
}

// ---------------------------------------------------------------------------------------------
// Overtake toasts (QA R1-35): rate-limited and merged so the first minute is not a toast wall
// ---------------------------------------------------------------------------------------------

export const OVERTAKE_NONE = 0;
export const OVERTAKE_PASS = 1;
export const OVERTAKE_PASSED_BY = 2;

/**
 * Collects 'rival:overtake' events and releases at most one overtake toast per gap: 15 s in the
 * first 2 minutes of a session (crews start shallow, so a new player passes several at once),
 * 6 s after that. Passes made while waiting are merged into one "You passed N crews! +total"
 * toast; being passed shows the latest crew. Nothing is released while `hold` is true (a full
 * panel, an ad or the cinematic is up): the toast waits instead of covering the hub header.
 * No allocation: fields are overwritten and read by the caller right after update() reports.
 */
export class OvertakeBatch {
  passes = 0;
  bonus = 0;
  passCrew = '';
  passedBy = 0;
  byCrew = '';
  private wait = 0;
  constructor(
    readonly earlyGapS = 15,
    readonly gapS = 6,
    readonly earlyWindowS = 120,
  ) {}
  onPass(crew: string, bonus: number): void {
    this.passes++;
    this.bonus += bonus > 0 && Number.isFinite(bonus) ? bonus : 0;
    this.passCrew = crew;
  }
  onPassedBy(crew: string): void {
    this.passedBy++;
    this.byCrew = crew;
  }
  /** Advance; returns OVERTAKE_PASS / OVERTAKE_PASSED_BY when that toast is due now (then call clear*). */
  update(dt: number, sessionS: number, hold: boolean): number {
    if (this.wait > 0) this.wait -= dt > 0 ? dt : 0;
    if (hold || this.wait > 0) return OVERTAKE_NONE;
    const due = this.passes > 0 ? OVERTAKE_PASS : this.passedBy > 0 ? OVERTAKE_PASSED_BY : OVERTAKE_NONE;
    if (due !== OVERTAKE_NONE) this.wait = sessionS < this.earlyWindowS ? this.earlyGapS : this.gapS;
    return due;
  }
  clearPass(): void {
    this.passes = 0;
    this.bonus = 0;
  }
  clearPassedBy(): void {
    this.passedBy = 0;
  }
}

// ---------------------------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------------------------

/**
 * Name lists read as a sentence (QA R1-29): "A", "A and B", "A, B and C". `and` joins the last
 * pair, e.g. (first, last) => t('return.and', { first, last }), so the word order stays in en.ts.
 */
export function joinNames(names: readonly string[], and: (first: string, last: string) => string): string {
  const n = names.length;
  if (n === 0) return '';
  if (n === 1) return names[0];
  let head = names[0];
  for (let i = 1; i < n - 1; i++) head += ', ' + names[i];
  return and(head, names[n - 1]);
}

/** 12345 -> "12,345" (depths: exact metres read better than 12.3K); the language's separator (Phase 5). */
export function groupInt(n: number): string {
  const v = Math.floor(Math.abs(n));
  const s = String(v);
  if (v < 1000) return n < 0 ? '-' + s : s;
  const sep = numberGroupSep();
  let out = '';
  for (let i = 0; i < s.length; i++) {
    if (i > 0 && (s.length - i) % 3 === 0) out += sep;
    out += s[i];
  }
  return n < 0 ? '-' + out : out;
}
