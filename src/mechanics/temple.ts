/**
 * Roadmap Phase 3 (lane P). The P2 Buried Rooms' logic (SPEC §10.3), run by the mechanics system:
 *
 *  - Crystal Temple: its four chimes ('H' cells, notes 0..3 dealt per field, src/world/placement.ts)
 *    ring on dig HITS and never break (world.breakCell refuses them). Strike them low to high: each
 *    right note lights ('temple:chime' ok), a wrong one resets the attempt (ok false, step 0), and a
 *    lit chime may ring again harmlessly. A dig held on one chime is one strike (hits closer than
 *    p2.temple.strikeGapS). The fourth note solves it (solveTemple): state.templeSolved,
 *    'temple:solved', a Crystal Egg, and the sealed chest opens through world.breakCell(…, 'dig'), so
 *    the Museum pays its loot ('room:chest') like any chest. The temple never blocks a shaft: its
 *    chimes and chest sit in the wall columns, every column a player digs straight down is plain
 *    shell, so only the reward is gated. A dig on the sealed chest says why it will not open.
 *  - Gerald's Snack Cupboard: its chest also holds snacks for lane G's Gerald finale
 *    (state.snacks += p2.snacks.perCupboard, 'snack:found'), once per field (the chest is dug once).
 *
 * solveTemple() is the solve step on its own, shared with tools/sim.ts (the pacing sim plays the
 * real world, so a profile that stops at the temple calls it after spending p2.temple.simSolveS).
 * Allocation-free per hit: the layout is cached per field, payloads are reused.
 */
import { BALANCE } from '../config/balance';
import { SNACK_KEY, TEMPLE_KEY } from '../content/rooms';
import type { Ctx } from '../core/context';
import type { WorldApi } from '../core/contracts';
import type { EventBus, GameEvents } from '../core/events';
import { ROOM_IDS, type GameState } from '../core/state';
import { CHIME_NOTES, ROOM_CELL, getPlacement, type RoomLayout } from '../world/placement';

/** Room ids (ROOM_IDS index) of the Crystal Temple and Gerald's Snack Cupboard. */
export const TEMPLE_ROOM_ID = (ROOM_IDS as readonly string[]).indexOf(TEMPLE_KEY);
export const SNACK_ROOM_ID = (ROOM_IDS as readonly string[]).indexOf(SNACK_KEY);

/** The Crystal Temple's layout in the field with this seed (chimes sorted by note), or null. Cached by placement. */
export function templeLayout(seed: number): RoomLayout | null {
  const L = getPlacement(seed).roomLayouts;
  for (let i = 0; i < L.length; i++) if (L[i].roomId === TEMPLE_ROOM_ID && L[i].chimes.length > 0) return L[i];
  return null;
}

/**
 * Solve the Crystal Temple of the world's current field now: state.templeSolved, `rewardEggs`
 * Crystal Eggs into state.eggs, 'temple:solved', then the sealed chest is broken with cause 'dig'
 * (the Museum, or the sim's own chest handler, pays its loot). Returns false when it was already
 * solved or the field has no temple. The game calls it on the last right note; tools/sim.ts may call
 * it for a profile that stops to play the chimes.
 */
export function solveTemple(world: WorldApi, state: GameState, bus: EventBus, rewardEggs = BALANCE.p2.temple.rewardEggs): boolean {
  if (state.templeSolved) return false;
  const t = templeLayout(world.seed);
  if (!t) return false;
  state.templeSolved = true;
  for (let i = 0; i < rewardEggs; i++) state.eggs.push({ id: state.nextId++, kind: 'crystal' });
  const s = t.sealed;
  bus.emit('temple:solved', { roomId: t.roomId, x: s ? s.x : t.x0 + (t.w >> 1), y: s ? s.y : t.y0 + t.h - 2 });
  if (s && world.isSolid(s.x, s.y)) world.breakCell(s.x, s.y, 'dig');
  bus.emit('save:request', { reason: 'temple', immediate: true });
  return true;
}

export class Temple {
  private seed = Number.NaN;
  private layout: RoomLayout | null = null;
  /** Notes lit in the current attempt (1 = lit). */
  private readonly lit = new Uint8Array(CHIME_NOTES);
  private litCount = 0;
  private lastX = -1;
  private lastY = -1;
  private lastHitS = Number.NEGATIVE_INFINITY;
  private sealedHintS = Number.NEGATIVE_INFINITY;
  /** The "first chime" line is said once per session. */
  private chimeLineDone = false;
  private readonly chimeEv: GameEvents['temple:chime'] = { x: 0, y: 0, note: 0, step: 0, ok: true };
  private readonly snackEv: GameEvents['snack:found'] = { count: 0, total: 0 };
  private readonly snackToast: GameEvents['toast'] = { key: 'toast.snacks', params: { n: 0 }, tone: 'good' };
  private readonly sealedToast: GameEvents['toast'] = { key: 'toast.temple.sealed', tone: 'info' };
  private readonly solvedToast: GameEvents['toast'] = { key: 'toast.temple.solved', tone: 'epic' };

  constructor(private readonly ctx: Ctx) {
    const bus = ctx.bus;
    bus.on('block:hit', (p) => this.onHit(p.x, p.y));
    bus.on('room:chest', (p) => {
      if (p.roomId === SNACK_ROOM_ID) this.grantSnacks();
    });
    bus.on('world:reset', () => this.reset());
    // state.templeSolved belongs to a field: a rebirth's new field has a closed temple again.
    bus.on('rebirth:done', () => {
      ctx.state.templeSolved = false;
      this.reset();
    });
  }

  /** Chimes lit in the current attempt (tests, debug). */
  get step(): number {
    return this.litCount;
  }

  /** Forget the current attempt (new field, reload). */
  reset(): void {
    this.lit.fill(0);
    this.litCount = 0;
    this.lastX = -1;
    this.lastY = -1;
    this.lastHitS = Number.NEGATIVE_INFINITY;
    this.sealedHintS = Number.NEGATIVE_INFINITY;
  }

  private temple(): RoomLayout | null {
    const seed = this.ctx.world.seed;
    if (seed !== this.seed) {
      this.seed = seed;
      this.layout = templeLayout(seed);
      this.reset();
    }
    return this.layout;
  }

  private onHit(x: number, y: number): void {
    const t = this.temple();
    if (!t || y < t.y0 || y >= t.y0 + t.h || x < t.x0 || x >= t.x0 + t.w) return;
    const i = (y - t.y0) * t.w + (x - t.x0);
    const note = t.notes[i];
    if (note < 0) {
      if (t.cells[i] === ROOM_CELL.Sealed) this.sealedHint();
      return;
    }
    // A held dig hits every dig.hitIntervalS (and restarts when the refused break comes round):
    // that is one strike, not a run of them.
    const now = this.ctx.clock.gameS;
    const held = x === this.lastX && y === this.lastY && now - this.lastHitS < BALANCE.p2.temple.strikeGapS;
    this.lastX = x;
    this.lastY = y;
    this.lastHitS = now;
    if (!held) this.strike(t, x, y, note);
  }

  private strike(t: RoomLayout, x: number, y: number, note: number): void {
    const ctx = this.ctx;
    const st = ctx.state;
    const total = t.chimes.length;
    let ok = true;
    if (!st.templeSolved && !this.lit[note]) {
      if (note === this.litCount) {
        this.lit[note] = 1;
        this.litCount++;
      } else {
        ok = false;
        this.lit.fill(0);
        this.litCount = 0;
      }
    }
    const ev = this.chimeEv;
    ev.x = x;
    ev.y = y;
    ev.note = note;
    ev.step = st.templeSolved ? total : this.litCount;
    ev.ok = ok;
    ctx.bus.emit('temple:chime', ev);
    if (!this.chimeLineDone && !st.templeSolved) {
      this.chimeLineDone = true;
      ctx.inspector.trigger('temple.chime');
    }
    if (!st.templeSolved && this.litCount >= total && solveTemple(ctx.world, st, ctx.bus)) {
      ctx.bus.emit('toast', this.solvedToast);
      ctx.inspector.trigger('temple.solved', { priority: true });
    }
  }

  private sealedHint(): void {
    const ctx = this.ctx;
    if (ctx.state.templeSolved) return;
    const now = ctx.clock.gameS;
    if (now - this.sealedHintS < BALANCE.p2.temple.sealedHintGapS) return;
    this.sealedHintS = now;
    ctx.bus.emit('toast', this.sealedToast);
    ctx.inspector.trigger('temple.sealed');
  }

  private grantSnacks(): void {
    const ctx = this.ctx;
    const st = ctx.state;
    const n = BALANCE.p2.snacks.perCupboard;
    if (!(n > 0)) return;
    st.snacks = (st.snacks > 0 ? st.snacks : 0) + n;
    this.snackEv.count = n;
    this.snackEv.total = st.snacks;
    ctx.bus.emit('snack:found', this.snackEv);
    (this.snackToast.params as Record<string, number>).n = n;
    ctx.bus.emit('toast', this.snackToast);
    ctx.inspector.trigger('snack.found');
  }
}
