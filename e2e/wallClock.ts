/**
 * The page's wall clock for e2e tests that need a fixed date or time away (the return card).
 *
 * Why not page.clock.install: the installed clock also fakes setTimeout and requestAnimationFrame,
 * and Playwright 1.56 loses the real time spent inside a faked callback (it syncs to real time,
 * then rewinds to the next timer's due time). The game's whole frame runs inside the faked
 * requestAnimationFrame, so with software WebGL on a busy machine the page's time ran at about
 * half speed, and a 1.5 s mock ad or the 3.5 s Gerald hold outlasted the tests' timeouts
 * (Roadmap Phase 8; DECISIONS.md, "The return-card keyboard e2e is load-sensitive").
 *
 * This shifts Date only: Date.now() and new Date() read `at` when the page loads, then run in
 * real time. Timers, frames and performance.now() keep the real clock. Each call adds to the
 * shifts before it, so a second call made before reloading moves the next page load to its `at`.
 * The game's wall clock (src/core/time.ts) reads Date.now().
 */
import type { Page } from '@playwright/test';

export async function setWallClock(page: Page, at: number): Promise<void> {
  await page.addInitScript((target: number) => {
    const Base = Date;
    const offset = target - Base.now();
    class ShiftedDate extends Base {
      constructor(...args: ConstructorParameters<DateConstructor> | []) {
        if (args.length === 0) super(Base.now() + offset);
        else super(...(args as ConstructorParameters<DateConstructor>));
      }
      static override now(): number {
        return Base.now() + offset;
      }
    }
    (window as unknown as { Date: DateConstructor }).Date = ShiftedDate as DateConstructor;
  }, at);
}
