/**
 * Phase 4 perf (QA R1-11): baked sounds. A baked sting plays as one buffer source on a normal voice
 * (2 nodes instead of 5-100), the live recipe plays until the bake is ready, bakes start one at a
 * time from idle time, and every recipe's render window covers the whole sound.
 */
import { describe, expect, it } from 'vitest';
import { createAudio, type AudioImpl, type IdleScheduler } from '../src/audio/audio';
import { BAKED, allBaked } from '../src/audio/baked';
import { BANK_RATE, SoundBank } from '../src/audio/bank';
import { AudioEngine, BUS, PRIO } from '../src/audio/engine';
import { FakeAudioContext, FakeBufferSource, FakeOfflineAudioContext, fakeContextFactory, fakeOfflineFactory } from '../src/audio/dev/fakeAudio';
import * as sfx from '../src/audio/sfx';
import type { Ctx } from '../src/core/context';
import { SPECIAL } from '../src/core/ids';
import { createTestCtx } from '../src/core/testing';

interface Rig {
  ctx: Ctx & { clock: import('../src/core/time').TestClock };
  audio: AudioImpl;
  fake: FakeAudioContext;
  made: FakeOfflineAudioContext[];
  step(s: number): void;
  /** Drain the bake queue and let the fake renders resolve. */
  bakeAll(): Promise<void>;
}

function rig(opts: { idle?: IdleScheduler | null; offline?: boolean } = {}): Rig {
  const ctx = createTestCtx();
  const fake = new FakeAudioContext();
  const made: FakeOfflineAudioContext[] = [];
  const gestures = new EventTarget();
  const audio = createAudio(ctx, {
    createContext: fakeContextFactory(fake),
    createOffline: opts.offline === false ? null : fakeOfflineFactory(made),
    idle: opts.idle === undefined ? null : opts.idle,
    gestureTarget: gestures,
    visibility: null,
  });
  ctx.audio = audio;
  audio.init();
  gestures.dispatchEvent(new Event('pointerdown'));
  const r: Rig = {
    ctx,
    audio,
    fake,
    made,
    step(s: number) {
      ctx.clock.advance(s);
      fake.advance(s);
      audio.update(s);
    },
    async bakeAll() {
      for (let i = 0; i < 400 && audio.bank.pending > 0; i++) r.step(1 / 60);
      await new Promise((res) => setTimeout(res, 0));
    },
  };
  return r;
}

/** Nodes created by one call. */
function nodesFor(fake: FakeAudioContext, fn: () => void): number {
  const n0 = fake.nodes;
  fn();
  return fake.nodes - n0;
}

describe('Phase 4 perf: baked sounds (SoundBank)', () => {
  it('every recipe renders on an offline engine and fits inside its render window', () => {
    const e = new AudioEngine(() => null);
    const refs = allBaked();
    expect(refs.length).toBeGreaterThan(60);
    const keys = new Set<string>();
    for (const r of refs) {
      expect(keys.has(r.key), r.key).toBe(false);
      keys.add(r.key);
      const off = new FakeOfflineAudioContext(1, Math.ceil(r.spec.durS * 8000), 8000);
      e.bindOffline(off as unknown as BaseAudioContext, null, null);
      const v = r.spec.render(e);
      expect(v, r.key).not.toBeNull();
      if (!v) continue;
      // The whole sound (last source stop) ends inside the rendered window: nothing is cut off.
      expect(v.end, r.key).toBeLessThanOrEqual(r.spec.durS);
      e.unbindOffline();
    }
  });

  it('plays the live recipe until the bake is ready, then one buffer source on a voice', async () => {
    const r = rig();
    const find = () => r.ctx.bus.emit('find:found', { id: 0, duplicate: false, coins: 0, x: 25, y: 6 });
    const live = nodesFor(r.fake, find);
    expect(live).toBeGreaterThan(8);
    expect(r.audio.bank.known(BAKED.find[0].key)).toBe(true);
    await r.bakeAll();
    expect(r.audio.bank.get(BAKED.find[0].key)).not.toBeNull();
    const baked = nodesFor(r.fake, find);
    expect(baked).toBe(2);
    expect(r.audio.stats().baked).toBeGreaterThan(5);
  });

  it('bakes run only from idle time, while the idle period has room', () => {
    const queued: ((d: { didTimeout: boolean; timeRemaining(): number }) => void)[] = [];
    const r = rig({ idle: (fn) => queued.push(fn) });
    // Music off: the score's notes and bakes share the idle callback (p6-score tests them).
    r.ctx.state.musicOff = true;
    r.step(1 / 60);
    const pending = r.audio.bank.pending;
    expect(pending).toBeGreaterThan(10);
    expect(r.made.length).toBe(0);
    // Further frames do not stack idle callbacks or bake inside the frame.
    r.step(1 / 60);
    r.step(1 / 60);
    expect(queued.length).toBe(1);
    expect(r.made.length).toBe(0);
    // A busy idle period (under 4 ms left) bakes nothing.
    queued.shift()?.({ didTimeout: false, timeRemaining: () => 1 });
    expect(r.made.length).toBe(0);
    // An idle period with room for two bakes (the time left shrinks as they run).
    r.step(1 / 60);
    let left = 16;
    queued.shift()?.({
      didTimeout: false,
      timeRemaining: () => {
        left -= 5;
        return left;
      },
    });
    expect(r.made.length).toBe(2);
    // A timed-out callback (page never idle) still bakes exactly one.
    r.step(1 / 60);
    queued.shift()?.({ didTimeout: true, timeRemaining: () => 0 });
    expect(r.made.length).toBe(3);
    expect(r.audio.bank.pending).toBe(pending - 3);
  });

  it('the current layer and sounds that were just needed bake first', () => {
    const r = rig({ idle: () => undefined });
    r.step(1 / 60);
    // Layer 0 dig sounds lead the queue.
    r.audio.bank.pump();
    expect(r.made.length).toBe(1);
    expect(r.audio.bank.known(BAKED.hit[0][0].key)).toBe(true);
    // A sound played live now jumps the queue.
    r.ctx.bus.emit('gerald:seen', {});
    const before = r.made.length;
    r.audio.bank.pump();
    expect(r.made.length).toBe(before + 1);
    // The reveal (just requested, urgent) was the one baked: it renders a 3 s window.
    expect(r.made[r.made.length - 1].length).toBe(Math.ceil(BAKED.reveal.spec.durS * r.made[0].sampleRate));
  });

  it('without OfflineAudioContext every sound stays live and nothing is queued', () => {
    const r = rig({ offline: false });
    r.step(1 / 60);
    expect(r.audio.bank.enabled).toBe(false);
    expect(r.audio.bank.pending).toBe(0);
    const n = nodesFor(r.fake, () => r.ctx.bus.emit('find:found', { id: 0, duplicate: false, coins: 0, x: 25, y: 6 }));
    expect(n).toBeGreaterThan(8);
  });

  it('dig hits replay their baked variant at the hardness/progress pitch; breaks at their volume', async () => {
    const r = rig();
    r.step(1 / 60);
    await r.bakeAll();
    for (let k = 0; k < 3; k++) expect(r.audio.bank.get(BAKED.hit[0][k].key), BAKED.hit[0][k].key).not.toBeNull();
    for (let k = 0; k < 3; k++) expect(r.audio.bank.get(BAKED.tool[0][k].key), BAKED.tool[0][k].key).not.toBeNull();
    expect(r.audio.bank.get(BAKED.thump.key)).not.toBeNull();
    const srcBefore = r.fake.count('bufferSource');
    // Phase 1 "Feel": the hit and the Shovel's tool layer, two sources on ONE voice.
    const n = nodesFor(r.fake, () => r.ctx.bus.emit('block:hit', { x: 25, y: 3, layer: 0, progress: 1, hp: 1 }));
    expect(n).toBe(3);
    expect(r.fake.count('bufferSource')).toBe(srcBefore + 2);
    expect(r.audio.engine.playing()).toBe(1);
    r.step(0.2);
    // A pet break (volume 0.6) of a plain block: the crunch and the thump (at its baked level, no
    // extra gain node) on one voice whose gain is 0.6.
    let gain = -1;
    const created: unknown[] = [];
    const origGain = r.fake.createGain.bind(r.fake);
    r.fake.createGain = () => {
      const g = origGain();
      created.push(g);
      return g;
    };
    const b = nodesFor(r.fake, () =>
      r.ctx.bus.emit('block:broken', {
        x: 25, y: 3, layer: 0, wall: false, special: SPECIAL.None, ore: -1, crystalColor: -1, faultId: -1, findId: -1, fossilSet: -1, fossilPiece: -1, roomId: -1, cause: 'pet',
      }),
    );
    expect(b).toBe(3);
    expect(created.length).toBe(1);
    gain = (created[0] as { gain: { value: number } }).gain.value;
    expect(gain).toBeCloseTo(0.6, 5);
  });

  it('pitch of a baked dig hit follows sfx.digHitRate (within the 6% jitter)', async () => {
    const r = rig();
    r.step(1 / 60);
    await r.bakeAll();
    const sources: FakeBufferSource[] = [];
    const orig = r.fake.createBufferSource.bind(r.fake);
    r.fake.createBufferSource = () => {
      const s = orig();
      sources.push(s);
      return s;
    };
    r.ctx.bus.emit('block:hit', { x: 25, y: 3, layer: 0, progress: 1, hp: 4 });
    const want = sfx.digHitRate(4, 1);
    // The layer hit first, then the tool layer (Shovel: rate 1 within its 4% jitter).
    expect(sources.length).toBe(2);
    expect(sources[0].playbackRate.value).toBeGreaterThan(want * 0.93);
    expect(sources[0].playbackRate.value).toBeLessThan(want * 1.07);
    expect(sources[1].playbackRate.value).toBeGreaterThan(0.95);
    expect(sources[1].playbackRate.value).toBeLessThan(1.05);
  });

  it("Gerald's knock strength becomes the baked voice's gain", async () => {
    const r = rig();
    (r.ctx.player as { y: number }).y = 600; // Crystal Caverns: knocks are prewarmed
    r.step(1 / 60);
    await r.bakeAll();
    expect(r.audio.bank.get(BAKED.knock[0].key)).not.toBeNull();
    const gains: { gain: { value: number } }[] = [];
    const orig = r.fake.createGain.bind(r.fake);
    r.fake.createGain = () => {
      const g = orig();
      gains.push(g);
      return g;
    };
    r.ctx.bus.emit('gerald:knock', { strength: 0.4, synced: false });
    expect(gains.length).toBe(1);
    expect(gains[0].gain.value).toBeCloseTo(0.4, 5);
  });

  it('a baked fossil piece can still be cut short by a completed set', async () => {
    const r = rig();
    r.step(1 / 60);
    await r.bakeAll();
    expect(r.audio.bank.get(BAKED.fossil[0].key)).not.toBeNull();
    const before = r.audio.engine.playing();
    r.ctx.bus.emit('fossil:found', { set: 0, piece: 1, duplicate: false, coins: 0 });
    expect(r.audio.engine.playing()).toBe(before + 1);
    expect(() => r.ctx.bus.emit('fossil:setComplete', { set: 0 })).not.toThrow();
  });

  it('trims silence and keeps bus and priority from the recipe', async () => {
    const made: FakeOfflineAudioContext[] = [];
    const bank = new SoundBank(fakeOfflineFactory(made, 0.25), 8000);
    bank.request(BAKED.squelch.key, BAKED.squelch.spec);
    bank.request(BAKED.cert.key, BAKED.cert.spec);
    expect(bank.pump()).toBe(true);
    expect(bank.pump()).toBe(true);
    expect(bank.pump()).toBe(false);
    await new Promise((res) => setTimeout(res, 0));
    const sq = bank.get(BAKED.squelch.key);
    const ce = bank.get(BAKED.cert.key);
    expect(sq?.bus).toBe(BUS.ui);
    expect(sq?.prio).toBe(PRIO.low);
    expect(ce?.bus).toBe(BUS.music);
    expect(ce?.prio).toBe(PRIO.sting);
    // 0.25 s audible + 10 ms tail, the 10 ms lead-in and the silent rest trimmed.
    expect(ce?.buf.length).toBe(Math.floor(0.25 * 8000) + Math.ceil(0.01 * 8000));
    expect(bank.bytes).toBeGreaterThan(0);
    // Asking again does not queue a second bake.
    bank.request(BAKED.cert.key, BAKED.cert.spec);
    expect(bank.pending).toBe(0);
    expect(BANK_RATE).toBe(32000);
  });

  it('a silent or failed render falls back to live play for good', async () => {
    const bank = new SoundBank(fakeOfflineFactory([], 0), 8000);
    bank.request(BAKED.worm.key, BAKED.worm.spec);
    bank.pump();
    await new Promise((res) => setTimeout(res, 0));
    expect(bank.get(BAKED.worm.key)).toBeNull();
    expect(bank.failed).toBe(1);
    bank.request(BAKED.worm.key, BAKED.worm.spec);
    expect(bank.pending).toBe(0);
    const throwing = new SoundBank(() => {
      throw new Error('no offline audio');
    }, 8000);
    throwing.request(BAKED.worm.key, BAKED.worm.spec);
    expect(throwing.pump()).toBe(true);
    expect(throwing.failed).toBe(1);
  });

  it('baked dig sounds render the plain (unjittered) recipe', () => {
    const e = new AudioEngine(() => null);
    const off = new FakeOfflineAudioContext(1, 8000, 8000);
    e.bindOffline(off as unknown as BaseAudioContext, null, null);
    sfx.digHit(e, 2, 1, 0, false);
    // Stone hit: band centre exactly HIT_HZ (1500), no jitter.
    expect(off.filters[0].frequency.value).toBe(1500);
    e.unbindOffline();
  });
});

describe('Phase 4 perf: baking needs no AudioContext, and skips muted players', () => {
  function bare(muted: boolean) {
    const ctx = createTestCtx();
    ctx.state.muted = muted;
    const made: FakeOfflineAudioContext[] = [];
    const audio = createAudio(ctx, {
      createContext: fakeContextFactory(new FakeAudioContext()),
      createOffline: fakeOfflineFactory(made),
      idle: null,
      gestureTarget: new EventTarget(),
      visibility: null,
    });
    audio.init();
    for (let i = 0; i < 12; i++) audio.update(1 / 60);
    return { audio, made };
  }

  it('starts baking from boot, before the first gesture creates the AudioContext', () => {
    const { audio, made } = bare(false);
    expect(audio.engine.available).toBe(false);
    expect(made.length).toBeGreaterThan(0);
  });

  it('does not bake while the player keeps the game muted', () => {
    const { made } = bare(true);
    expect(made.length).toBe(0);
  });
});
