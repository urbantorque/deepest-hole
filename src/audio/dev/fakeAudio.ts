/**
 * Lane D. A minimal fake AudioContext for unit tests (Node has no WebAudio). Never imported by
 * production code. It records node creation and source starts so tests can check that sounds
 * were (or were not) scheduled, and implements just the API surface src/audio uses.
 */

export class FakeParam {
  value: number;
  readonly events: { kind: string; value: number; time: number }[] = [];
  constructor(v = 0) {
    this.value = v;
  }
  private rec(kind: string, value: number, time: number): this {
    if (!Number.isFinite(value) || !Number.isFinite(time)) throw new Error(`FakeParam.${kind}: non-finite ${value} @ ${time}`);
    this.events.push({ kind, value, time });
    return this;
  }
  setValueAtTime(v: number, t: number): this {
    this.value = v;
    return this.rec('set', v, t);
  }
  linearRampToValueAtTime(v: number, t: number): this {
    this.value = v;
    return this.rec('linear', v, t);
  }
  exponentialRampToValueAtTime(v: number, t: number): this {
    if (v <= 0) throw new Error('exponentialRampToValueAtTime needs a positive value');
    this.value = v;
    return this.rec('exp', v, t);
  }
  setTargetAtTime(v: number, t: number, tau: number): this {
    if (!(tau > 0)) throw new Error('setTargetAtTime needs tau > 0');
    this.value = v;
    return this.rec('target', v, t);
  }
  cancelScheduledValues(t: number): this {
    return this.rec('cancel', 0, t);
  }
}

export class FakeNode {
  readonly outputs: (FakeNode | FakeParam)[] = [];
  disconnected = false;
  constructor(readonly ctx: FakeAudioContext, readonly kind: string) {
    ctx.nodes++;
    ctx.byKind.set(kind, (ctx.byKind.get(kind) ?? 0) + 1);
  }
  connect<T extends FakeNode | FakeParam>(dest: T): T {
    if (!(dest instanceof FakeNode) && !(dest instanceof FakeParam)) throw new Error('connect: bad destination');
    this.outputs.push(dest);
    return dest;
  }
  disconnect(): void {
    this.disconnected = true;
    this.outputs.length = 0;
  }
}

export class FakeGain extends FakeNode {
  readonly gain = new FakeParam(1);
  constructor(ctx: FakeAudioContext) {
    super(ctx, 'gain');
  }
}

export class FakeFilter extends FakeNode {
  type = 'lowpass';
  readonly frequency = new FakeParam(350);
  readonly Q = new FakeParam(1);
  readonly gain = new FakeParam(0);
  constructor(ctx: FakeAudioContext) {
    super(ctx, 'filter');
  }
}

export class FakePanner extends FakeNode {
  readonly pan = new FakeParam(0);
  constructor(ctx: FakeAudioContext) {
    super(ctx, 'panner');
  }
}

export class FakeCompressor extends FakeNode {
  readonly threshold = new FakeParam(-24);
  readonly knee = new FakeParam(30);
  readonly ratio = new FakeParam(12);
  readonly attack = new FakeParam(0.003);
  readonly release = new FakeParam(0.25);
  constructor(ctx: FakeAudioContext) {
    super(ctx, 'compressor');
  }
}

export class FakeBuffer {
  readonly duration: number;
  private readonly data: Float32Array[] = [];
  constructor(readonly numberOfChannels: number, readonly length: number, readonly sampleRate: number) {
    for (let c = 0; c < numberOfChannels; c++) this.data.push(new Float32Array(length));
    this.duration = length / sampleRate;
  }
  getChannelData(c: number): Float32Array {
    const d = this.data[c];
    if (!d) throw new Error('getChannelData: bad channel');
    return d;
  }
}

export class FakeConvolver extends FakeNode {
  buffer: FakeBuffer | null = null;
  constructor(ctx: FakeAudioContext) {
    super(ctx, 'convolver');
  }
}

export class FakeDelay extends FakeNode {
  readonly delayTime = new FakeParam(0);
  constructor(ctx: FakeAudioContext, readonly maxDelayTime: number) {
    super(ctx, 'delay');
  }
}

export class FakeSource extends FakeNode {
  started = -1;
  stopped = -1;
  onended: (() => void) | null = null;
  constructor(ctx: FakeAudioContext, kind: string) {
    super(ctx, kind);
  }
  start(when = 0): void {
    if (this.started >= 0) throw new Error('start() called twice');
    if (!Number.isFinite(when)) throw new Error('start: non-finite time');
    this.started = when;
    this.ctx.starts++;
  }
  stop(when = 0): void {
    if (this.started < 0) throw new Error('stop() before start()');
    if (!Number.isFinite(when)) throw new Error('stop: non-finite time');
    this.stopped = when;
  }
}

export class FakeOscillator extends FakeSource {
  type = 'sine';
  readonly frequency = new FakeParam(440);
  readonly detune = new FakeParam(0);
  constructor(ctx: FakeAudioContext) {
    super(ctx, 'osc');
  }
}

export class FakeBufferSource extends FakeSource {
  buffer: FakeBuffer | null = null;
  loop = false;
  readonly playbackRate = new FakeParam(1);
  constructor(ctx: FakeAudioContext) {
    super(ctx, 'bufferSource');
  }
}

export class FakeAudioContext {
  currentTime = 0;
  readonly sampleRate: number;
  state: 'suspended' | 'running' | 'closed' = 'suspended';
  nodes = 0;
  starts = 0;
  readonly byKind = new Map<string, number>();
  resumes = 0;
  suspends = 0;
  readonly destination: FakeNode;
  /** Every oscillator / filter created, in order (inspect frequencies in tests). */
  readonly oscs: FakeOscillator[] = [];
  readonly filters: FakeFilter[] = [];
  /** Set false to simulate a browser without StereoPannerNode. */
  hasPanner = true;

  constructor(sampleRate = 8000) {
    this.sampleRate = sampleRate;
    this.destination = new FakeNode(this, 'destination');
  }
  resume(): Promise<void> {
    this.resumes++;
    if (this.state !== 'closed') this.state = 'running';
    return Promise.resolve();
  }
  suspend(): Promise<void> {
    this.suspends++;
    if (this.state === 'running') this.state = 'suspended';
    return Promise.resolve();
  }
  close(): Promise<void> {
    this.state = 'closed';
    return Promise.resolve();
  }
  createGain(): FakeGain {
    return new FakeGain(this);
  }
  createOscillator(): FakeOscillator {
    const o = new FakeOscillator(this);
    this.oscs.push(o);
    return o;
  }
  createBiquadFilter(): FakeFilter {
    const f = new FakeFilter(this);
    this.filters.push(f);
    return f;
  }
  createBufferSource(): FakeBufferSource {
    return new FakeBufferSource(this);
  }
  createBuffer(channels: number, length: number, sampleRate: number): FakeBuffer {
    return new FakeBuffer(channels, length, sampleRate);
  }
  createDynamicsCompressor(): FakeCompressor {
    return new FakeCompressor(this);
  }
  createConvolver(): FakeConvolver {
    return new FakeConvolver(this);
  }
  createDelay(max = 1): FakeDelay {
    return new FakeDelay(this, max);
  }
  get createStereoPanner(): (() => FakePanner) | undefined {
    return this.hasPanner ? () => new FakePanner(this) : undefined;
  }
  /** Advance the audio clock. */
  advance(s: number): void {
    this.currentTime += s;
  }
  count(kind: string): number {
    return this.byKind.get(kind) ?? 0;
  }
}

/** Factory for createAudio({ createContext }) returning the given fake as an AudioContext. */
export function fakeContextFactory(fake: FakeAudioContext): () => AudioContext {
  return () => fake as unknown as AudioContext;
}

/**
 * Fake OfflineAudioContext for the SoundBank (bank.ts) tests: records the graph like the fake
 * realtime context and "renders" a buffer whose audible part spans [0.01 s, min(end, length)), so
 * trimming can be checked.
 */
export class FakeOfflineAudioContext extends FakeAudioContext {
  rendered = false;
  /** Seconds of audible fake output (default: the whole render minus the lead-in). */
  audibleS = -1;
  constructor(
    readonly channels: number,
    readonly length: number,
    sampleRate: number,
  ) {
    super(sampleRate);
  }
  startRendering(): Promise<FakeBuffer> {
    if (this.rendered) return Promise.reject(new Error('startRendering twice'));
    this.rendered = true;
    const b = new FakeBuffer(this.channels, this.length, this.sampleRate);
    const d = b.getChannelData(0);
    const a = Math.floor(0.01 * this.sampleRate);
    const end = this.audibleS >= 0 ? Math.min(this.length, a + Math.floor(this.audibleS * this.sampleRate)) : this.length;
    for (let i = a; i < end; i++) d[i] = 0.25 * Math.sin(i * 0.3);
    return Promise.resolve(b);
  }
}

/** OfflineFactory over fakes; `made` lists every offline context created (inspect graphs). */
export function fakeOfflineFactory(made: FakeOfflineAudioContext[] = [], audibleS = -1): (ch: number, len: number, sr: number) => OfflineAudioContext {
  return (ch, len, sr) => {
    const c = new FakeOfflineAudioContext(ch, len, sr);
    c.audibleS = audibleS;
    made.push(c);
    return c as unknown as OfflineAudioContext;
  };
}
