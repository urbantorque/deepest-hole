/**
 * Lane D. FTUE hints (SPEC §13): each hint shows once ever. Flags live in state.hints (saved by
 * Lane C with the rest of GameState). Pure logic: the DOM side (hints.ts) reads `isActive()`.
 *
 * Hints and when they appear:
 *  - dig          "Hold to dig" / "Hold Click or Space": from the start until the first dig.
 *                 Marked seen when the player actually digs (a reload before digging shows it again).
 *  - sideways     "Gems in the walls: dig sideways": the first time ore sits right beside the
 *                 miner underground, but only after a real sale (a 'sell' event, not just any
 *                 coins: QA R2-01, the first overtake bonus used to unlock it at 0:10) and while
 *                 the backpack has room (QA R1-02: at 2 m it pulled new players off the spawn
 *                 column and its guaranteed duck/ore). 6 s or until a sideways dig.
 *  - backpackFull "Backpack full: ride up!": first full backpack underground, until the lift is
 *                 called or the backpack is no longer full (QA R2-32: "Let it go" empties it).
 *                 Roadmap Phase 2: only while the overflow is closed (the first trip); after
 *                 that a full backpack keeps ore at half value and ui.ts shows the calm
 *                 per-trip note and, when the overflow fills, the urgent one (logic/rhythm.ts).
 *  - pickaxe      first hub visit: the shop opens on Tools with the Pickaxe highlighted.
 *  - egg          the first time the hub is open with coins >= the Dirt Egg price.
 *  - float        first time in the Void: "Hold ▲ to float", after the Void's one-line mechanic
 *                 hint has gone (QA R1-13: the two said the same thing on top of each other).
 *                 It stops as soon as the miner is out of the Void.
 * No underground hint starts or stays up at the surface, during a ride or during the rebirth
 * cinematic (QA R2-15: the cinematic's teleport to 1,014 m started the float hint, which then
 * showed on Field #2's fresh lawn).
 * Mechanic first-appearance hints ('mech.<id>') are event-driven but use the same once-only book.
 */

export type FtueHint = 'dig' | 'sideways' | 'backpackFull' | 'pickaxe' | 'egg' | 'float';
export const FTUE_HINTS: readonly FtueHint[] = ['dig', 'sideways', 'backpackFull', 'pickaxe', 'egg', 'float'];

/** Once-only flag book over state.hints (always read through the getter: state is replaced on load). */
export class HintBook {
  constructor(
    private readonly flags: () => Record<string, boolean>,
    private readonly emit?: (shown: boolean, id: string) => void,
  ) {}
  seen(id: string): boolean {
    return this.flags()[id] === true;
  }
  markSeen(id: string): void {
    this.flags()[id] = true;
  }
  /** Show-once: false if already seen; otherwise marks it seen and announces it. */
  claim(id: string): boolean {
    if (this.seen(id)) return false;
    this.markSeen(id);
    if (this.emit) this.emit(true, id);
    return true;
  }
  announce(shown: boolean, id: string): void {
    if (this.emit) this.emit(shown, id);
  }
}

export interface FtueInput {
  /** A full panel (hub, cave-in, hatch) is open. */
  panelOpen: boolean;
  hubOpen: boolean;
  riding: boolean;
  atSurface: boolean;
  inVoid: boolean;
  /** The main backpack is full (count >= capacity). */
  backpackFull: boolean;
  /**
   * Roadmap Phase 2: the overflow is open (economy.overflowCapacity() > 0, from the second trip on).
   * A full backpack then keeps ore at half value, so "Backpack full: ride up!" (the first trip's
   * hint) does not start or stay; ui.ts shows the calm overflow note instead.
   */
  overflowOpen?: boolean;
  /** Ore visible in a solid diggable cell directly left or right of the miner. */
  oreBeside: boolean;
  coins: number;
  dirtEggPrice: number;
  /** Lifetime blocks broken (a save that already dug skips the dig hint). */
  blocksBroken: number;
  /** The player has sold ore at least once (a real 'sell'): the spawn-column FTUE is behind them. */
  soldOnce: boolean;
  /** The rebirth cinematic is running (no hints at all). */
  cinematic?: boolean;
  /**
   * The miner has left the spawn column above the side band before the first sale (QA R3-01,
   * EARLY-D): its starter ore is now the ore beside him, so the sideways tip may show early.
   */
  offSpawnEarly?: boolean;
  /** A mechanic first-appearance hint (bottom centre) is on screen. */
  mechHint: boolean;
}

const DURATION: Record<FtueHint, number> = {
  dig: Infinity,
  sideways: 6,
  backpackFull: 10,
  pickaxe: Infinity,
  egg: Infinity,
  float: 7,
};

/** Seconds of play before the very first hint appears (let the scene land first). */
export const DIG_HINT_DELAY_S = 0.8;

export class Ftue {
  private readonly left: Record<FtueHint, number> = { dig: 0, sideways: 0, backpackFull: 0, pickaxe: 0, egg: 0, float: 0 };
  private settle = 0;
  constructor(private readonly book: HintBook) {}

  isActive(id: FtueHint): boolean {
    return this.left[id] > 0;
  }

  private start(id: FtueHint, claim: boolean): void {
    if (claim) {
      if (!this.book.claim(id)) return;
    } else this.book.announce(true, id);
    this.left[id] = DURATION[id];
  }

  stop(id: FtueHint): void {
    if (this.left[id] <= 0) return;
    this.left[id] = 0;
    this.book.announce(false, id);
  }

  update(dt: number, inp: FtueInput): void {
    const d = dt > 0 ? dt : 0;
    const b = this.book;
    // Timers (paused while a full panel is open, except hub-bound hints).
    for (const id of FTUE_HINTS) {
      if (this.left[id] > 0 && this.left[id] !== Infinity && !inp.panelOpen) {
        this.left[id] -= d;
        if (this.left[id] <= 0) {
          this.left[id] = 1; // stop() needs it active
          this.stop(id);
        }
      }
    }

    // dig: until the first dig (marked seen in onDig, not on show).
    if (!b.seen('dig')) {
      if (inp.blocksBroken > 0) b.markSeen('dig');
      else if (!this.isActive('dig')) {
        if (!inp.panelOpen && !inp.riding) this.settle += d;
        if (this.settle >= DIG_HINT_DELAY_S) this.start('dig', false);
      }
    }

    // Underground hints end once their moment is over (QA R2-15, R2-32).
    if (inp.cinematic || inp.atSurface) {
      this.stop('sideways');
      this.stop('backpackFull');
      this.stop('float');
    }
    // "Backpack full: ride up!" belongs to a backpack that loses ore: before the overflow opens.
    const rideUpNow = inp.backpackFull && inp.overflowOpen !== true;
    if (!rideUpNow) this.stop('backpackFull');
    if (!inp.inVoid) this.stop('float');

    if (!inp.panelOpen && !inp.riding && !inp.atSurface && !inp.cinematic) {
      if (inp.oreBeside && (inp.soldOnce || inp.offSpawnEarly === true) && !inp.backpackFull && b.seen('dig') && !this.isActive('dig')) this.start('sideways', true);
      if (rideUpNow) this.start('backpackFull', true);
      if (inp.inVoid && !inp.mechHint) this.start('float', true);
    }

    if (inp.hubOpen) {
      this.start('pickaxe', true);
      if (!this.isActive('pickaxe') && inp.dirtEggPrice > 0 && inp.coins >= inp.dirtEggPrice) this.start('egg', true);
    } else {
      this.stop('pickaxe');
      this.stop('egg');
    }
  }

  /** The player broke a block by digging. sideways = it was beside them, not below. */
  onDig(sideways: boolean): void {
    if (!this.book.seen('dig')) this.book.markSeen('dig');
    this.stop('dig');
    if (sideways) this.stop('sideways');
  }
  onLiftCalled(): void {
    this.stop('backpackFull');
  }
  onToolBought(): void {
    this.stop('pickaxe');
  }
  onEggsTab(): void {
    this.stop('egg');
  }
  onFloat(): void {
    this.stop('float');
  }
}
