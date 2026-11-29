/**
 * Fixed-step loop with accumulator + render interpolation (SPEC §18). Lead-owned.
 * Behaviour is identical at 60/144/165 Hz because simulation only ever advances in
 * 1/60 s steps; render gets alpha in [0,1) to interpolate between the last two steps.
 * Stops rendering while the tab is hidden.
 */
import { BALANCE } from '../config/balance';

export interface LoopHooks {
  /** One fixed simulation step of `dt` seconds. */
  step(dt: number): void;
  /** Render with interpolation factor alpha; frameMs = real time since last frame. */
  render(alpha: number, frameMs: number): void;
}

export class FixedLoop {
  readonly dt = 1 / BALANCE.sim.stepHz;
  private acc = 0;
  private last = -1;
  private raf = 0;
  private running = false;
  /** Pauses simulation steps (render continues). */
  simPaused = false;
  /** Average JS update time per frame (ms), for the perf probe. */
  stats = { frames: 0, updateMs: 0, renderMs: 0, lastUpdateMs: 0, lastRenderMs: 0 };

  constructor(private readonly hooks: LoopHooks) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = -1;
    this.raf = requestAnimationFrame(this.frame);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  /** Run simulation steps for `seconds` synchronously (tests / debug fast-forward). */
  advance(seconds: number): void {
    const n = Math.round(seconds / this.dt);
    for (let i = 0; i < n; i++) this.hooks.step(this.dt);
  }

  private frame = (t: number): void => {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.frame);
    if (typeof document !== 'undefined' && document.hidden) {
      this.last = -1;
      return;
    }
    if (this.last < 0) this.last = t;
    let frameMs = t - this.last;
    this.last = t;
    if (frameMs > 250) frameMs = 250; // tab stall: don't spiral
    const t0 = performance.now();
    if (!this.simPaused) {
      this.acc += frameMs / 1000;
      let steps = 0;
      while (this.acc >= this.dt && steps < BALANCE.sim.maxStepsPerFrame) {
        this.hooks.step(this.dt);
        this.acc -= this.dt;
        steps++;
      }
      if (steps === BALANCE.sim.maxStepsPerFrame) this.acc = 0;
    }
    const t1 = performance.now();
    this.hooks.render(this.simPaused ? 1 : this.acc / this.dt, frameMs);
    const t2 = performance.now();
    this.stats.frames++;
    this.stats.lastUpdateMs = t1 - t0;
    this.stats.lastRenderMs = t2 - t1;
    this.stats.updateMs += t1 - t0;
    this.stats.renderMs += t2 - t1;
  };
}
