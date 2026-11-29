/**
 * Time sources (lead-owned).
 *  - Wall clock (`now()`): Date.now(), UTC ms. Used for global event slots, offline time,
 *    cooldowns, lastSeen. Playwright's page.clock controls it in e2e.
 *  - Game time (`gameS`): seconds of simulated play, advanced only by the fixed step while
 *    not paused. Used for in-run timers (worm boost, fuses, combos, rate limits).
 */
export interface Clock {
  /** Wall clock, ms since epoch (UTC). */
  now(): number;
  /** Simulated seconds since boot (pauses with the game). */
  readonly gameS: number;
  /** Seconds since this page session started (wall clock based). */
  sessionS(): number;
}

export class GameClock implements Clock {
  gameS = 0;
  private readonly bootWall: number;
  constructor(private readonly wall: () => number = () => Date.now()) {
    this.bootWall = wall();
  }
  now(): number {
    return this.wall();
  }
  sessionS(): number {
    return (this.wall() - this.bootWall) / 1000;
  }
  advance(dtS: number): void {
    this.gameS += dtS;
  }
}

/** Manual clock for tests. */
export class TestClock implements Clock {
  gameS = 0;
  wallMs: number;
  private readonly bootWall: number;
  constructor(wallMs = 1_700_000_000_000) {
    this.wallMs = wallMs;
    this.bootWall = wallMs;
  }
  now(): number {
    return this.wallMs;
  }
  sessionS(): number {
    return (this.wallMs - this.bootWall) / 1000;
  }
  /** Advance both game and wall time. */
  advance(dtS: number): void {
    this.gameS += dtS;
    this.wallMs += dtS * 1000;
  }
}
