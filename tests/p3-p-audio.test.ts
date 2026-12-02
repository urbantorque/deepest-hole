/**
 * Roadmap Phase 3, lane P sounds (src/audio/sfx.p3p.ts, hooked under [P3-P audio] in audio.ts):
 * every lane P event plays a voice on the fake AudioContext, and nothing throws without one.
 * Temple chimes sit in the Singing Hole's Crystal key and rise low to high.
 */
import { describe, expect, it } from 'vitest';
import { createAudio } from '../src/audio/audio';
import { FakeAudioContext, fakeContextFactory } from '../src/audio/dev/fakeAudio';
import { CHIME_STEPS, chimeMidi } from '../src/audio/sfx.p3p';
import { LAYER_MUSIC } from '../src/audio/singing';
import type { Ctx } from '../src/core/context';
import { LAYER } from '../src/core/ids';
import { createTestCtx } from '../src/core/testing';

function emitAll(ctx: Ctx): void {
  const b = ctx.bus;
  b.emit('temple:chime', { x: 21, y: 448, note: 0, step: 1, ok: true });
  b.emit('temple:chime', { x: 29, y: 448, note: 2, step: 0, ok: false });
  b.emit('temple:solved', { roomId: 3, x: 29, y: 447 });
  b.emit('lode:spawned', { x: 21, y: 130, endsAt: 1 });
  b.emit('lode:ended', { byPlayer: true, coins: 30_000, x: 21, y: 130 });
  b.emit('lode:ended', { byPlayer: false, coins: 0, x: 21, y: 130 });
  b.emit('pet:merged', { petId: 1, species: 0, rarity: 2, stars: 2, consumed: [2, 3] });
  b.emit('snack:found', { count: 3, total: 3 });
}

describe('lane P sounds', () => {
  it('chimes play the Crystal key, rising with the note', () => {
    const m = LAYER_MUSIC[LAYER.Crystal];
    expect(CHIME_STEPS.length).toBe(4);
    const midis = [0, 1, 2, 3].map(chimeMidi);
    for (let i = 1; i < midis.length; i++) expect(midis[i]).toBeGreaterThan(midis[i - 1]);
    expect(midis[0]).toBe(m.root);
    expect(midis[3]).toBe(m.root + 12);
  });

  it('every lane P event makes a sound once audio is unlocked; none throws without a context', () => {
    const ctx = createTestCtx();
    const fake = new FakeAudioContext();
    const gestures = new EventTarget();
    const audio = createAudio(ctx, { createContext: fakeContextFactory(fake), gestureTarget: gestures, visibility: null, createOffline: null, idle: null });
    ctx.audio = audio;
    audio.init();
    gestures.dispatchEvent(new Event('pointerdown'));
    const before = audio.stats().created;
    emitAll(ctx);
    expect(audio.stats().created - before).toBeGreaterThanOrEqual(8);

    const quiet = createTestCtx();
    const silent = createAudio(quiet, { createContext: () => null, gestureTarget: null, visibility: null, createOffline: null, idle: null });
    quiet.audio = silent;
    silent.init();
    expect(() => emitAll(quiet)).not.toThrow();
  });
});
