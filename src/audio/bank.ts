/**
 * Lane D / Phase 4 perf (QA R1-11). Pre-rendered ("baked") one-shot sounds.
 *
 * A live sting builds 20-100 AudioNodes in the frame its event fires. On a throttled low-end CPU
 * that is 0.05-0.15 ms per node, which made most of the 10-25 ms hitches at finds, rooms,
 * certificates, layer entries and Gerald's knocks, plus a steady cost on every dig hit and break.
 *
 * The bank renders each fixed recipe once into an AudioBuffer with an OfflineAudioContext (the
 * recipe is built on a second AudioEngine bound to the offline context; the rendering itself runs
 * off the main thread) and the game then plays it as ONE buffer source on an ordinary voice, so
 * voice limiting, buses, reverb, mute and early fades all behave as before. Bakes are queued and
 * started one at a time from idle time (audio.ts), never inside a gameplay event. Until a sound is
 * ready, or without OfflineAudioContext (Node tests, very old browsers), callers synthesize it live.
 *
 * Buffers are mono at BANK_RATE with leading/trailing silence trimmed; the bank stops accepting
 * new sounds past BANK_MAX_BYTES.
 */
import { AudioEngine, type BusId, type Voice } from './engine';

export type OfflineFactory = (channels: number, length: number, sampleRate: number) => OfflineAudioContext | null;

/**
 * Sample rate of baked sounds (the browser resamples on playback). 32 kHz keeps every partial the
 * recipes make (instruments.ts caps partials at 14 kHz) at 27% less memory than 44.1 kHz.
 */
export const BANK_RATE = 32000;
/** Memory cap for baked audio (bytes of Float32 samples). */
export const BANK_MAX_BYTES = 6 * 1024 * 1024;
/** |sample| below this counts as silence when trimming (about -70 dB, below the bus gains too). */
const SILENCE = 3e-4;

export function defaultOfflineFactory(): OfflineFactory | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { OfflineAudioContext?: typeof OfflineAudioContext; webkitOfflineAudioContext?: typeof OfflineAudioContext };
  const Ctor = w.OfflineAudioContext ?? w.webkitOfflineAudioContext;
  if (!Ctor) return null;
  return (channels, length, sampleRate) => {
    try {
      return new Ctor(channels, length, sampleRate);
    } catch {
      return null;
    }
  };
}

/** One bakeable recipe, rendered at rate 1 and gain 1. Build these once (never per play). */
export interface BakeSpec {
  /** Seconds to render (generous: silence is trimmed). */
  readonly durS: number;
  /** Builds the sound on the (offline) engine exactly as live play would. */
  render(e: AudioEngine): Voice | null;
}

const QUEUED = 1;
const RENDERING = 2;
const READY = 3;
const FAILED = 4;

interface Job {
  key: string;
  spec: BakeSpec;
}

/** A ready sound: its buffer plus the bus and priority its recipe asked for. */
export interface BakedSound {
  readonly buf: AudioBuffer;
  readonly bus: BusId;
  readonly prio: number;
}

export class SoundBank {
  private readonly sounds = new Map<string, BakedSound>();
  private readonly status = new Map<string, number>();
  private readonly queue: Job[] = [];
  private head = 0;
  private readonly oe = new AudioEngine(() => null);
  private white: AudioBuffer | null = null;
  private brown: AudioBuffer | null = null;
  /** Bakes started / finished / failed, and bytes held (tests, stats). */
  started = 0;
  ready = 0;
  failed = 0;
  bytes = 0;

  constructor(
    private readonly factory: OfflineFactory | null,
    readonly sampleRate = BANK_RATE,
    /** Memory cap (the game uses BANK_MAX_BYTES; the mix measurement renders everything). */
    private readonly maxBytes = BANK_MAX_BYTES,
  ) {}

  /** Baking is possible here (OfflineAudioContext exists). */
  get enabled(): boolean {
    return this.factory !== null;
  }

  /** Bakes waiting to start. */
  get pending(): number {
    return this.queue.length - this.head;
  }

  /** The baked sound, or null if it is not ready (yet). */
  get(key: string): BakedSound | null {
    return this.sounds.get(key) ?? null;
  }

  /** Ready, queued or rendering: no need to request it again. */
  known(key: string): boolean {
    return this.status.has(key);
  }

  /**
   * Queue a bake. `urgent` puts it at the front (a sound that was just needed, or the current
   * layer's dig sounds). No-op when already known, disabled, or over the memory cap.
   */
  request(key: string, spec: BakeSpec, urgent = false): void {
    if (!this.factory || this.status.has(key) || this.bytes >= this.maxBytes) return;
    this.status.set(key, QUEUED);
    const job: Job = { key, spec };
    if (urgent && this.head > 0) this.queue[--this.head] = job;
    else if (urgent) this.queue.unshift(job);
    else this.queue.push(job);
  }

  /** Build and start at most one queued bake. Returns false when nothing was waiting. */
  pump(): boolean {
    if (this.head >= this.queue.length) return false;
    const job = this.queue[this.head++];
    if (this.head >= this.queue.length) {
      this.queue.length = 0;
      this.head = 0;
    }
    if (!this.factory) return false;
    void this.run(job.key, job.spec);
    return true;
  }

  /**
   * Render one recipe now, outside the queue and the idle scheduling (the mix measurement in
   * src/audio/dev/measure.ts; the game only uses request() + pump()). Resolves with the stored
   * sound, or null when it failed.
   */
  bakeNow(key: string, spec: BakeSpec): Promise<BakedSound | null> {
    const ready = this.sounds.get(key);
    if (ready) return Promise.resolve(ready);
    this.status.set(key, QUEUED);
    return this.run(key, spec).then(() => this.sounds.get(key) ?? null);
  }

  /** Build the recipe on the offline engine and start the render; resolves once it is stored or failed. */
  private run(key: string, spec: BakeSpec): Promise<void> {
    const factory = this.factory;
    const len = Math.max(1, Math.ceil(spec.durS * this.sampleRate));
    let off: OfflineAudioContext | null = null;
    try {
      off = factory ? factory(1, len, this.sampleRate) : null;
    } catch {
      off = null;
    }
    if (!off) {
      this.fail(key);
      return Promise.resolve();
    }
    const ctx = off;
    try {
      this.oe.bindOffline(ctx, this.white, this.brown);
      if (!this.white) {
        const nb = this.oe.noiseBuffers();
        this.white = nb.white;
        this.brown = nb.brown;
      }
      const v = spec.render(this.oe);
      if (!v) {
        this.fail(key);
        return Promise.resolve();
      }
      this.status.set(key, RENDERING);
      this.started++;
      const bus = v.bus;
      const prio = v.prio;
      const done = (buf: AudioBuffer | null | undefined): void => {
        if (buf) this.store(key, buf, ctx, bus, prio);
        else this.fail(key);
      };
      const p = ctx.startRendering() as Promise<AudioBuffer> | undefined;
      if (p && typeof p.then === 'function') return p.then(done, () => this.fail(key));
      return new Promise<void>((resolve) => {
        (ctx as unknown as { oncomplete: ((ev: { renderedBuffer: AudioBuffer }) => void) | null }).oncomplete = (ev) => {
          done(ev.renderedBuffer);
          resolve();
        };
      });
    } catch {
      this.fail(key);
      return Promise.resolve();
    } finally {
      this.oe.unbindOffline();
    }
  }

  private fail(key: string): void {
    this.status.set(key, FAILED);
    this.failed++;
  }

  /** Keep the audible part of a render (leading lead-in and trailing decay to silence trimmed). */
  private store(key: string, buf: AudioBuffer, ctx: BaseAudioContext, bus: BusId, prio: number): void {
    let d: Float32Array;
    try {
      d = buf.getChannelData(0);
    } catch {
      this.fail(key);
      return;
    }
    let a = 0;
    let b = d.length;
    while (a < b && Math.abs(d[a]) < SILENCE) a++;
    while (b > a && Math.abs(d[b - 1]) < SILENCE) b--;
    if (b <= a) {
      this.fail(key);
      return;
    }
    b = Math.min(d.length, b + Math.ceil(0.01 * buf.sampleRate));
    let out = buf;
    if (b - a < d.length * 0.92) {
      try {
        out = ctx.createBuffer(1, b - a, buf.sampleRate);
        out.getChannelData(0).set(d.subarray(a, b));
      } catch {
        out = buf;
      }
    }
    this.sounds.set(key, { buf: out, bus, prio });
    this.status.set(key, READY);
    this.ready++;
    this.bytes += out.length * 4;
  }
}
