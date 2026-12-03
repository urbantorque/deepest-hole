/**
 * Roadmap Phase 4, lane H sounds (src/audio/sfx.p4h.ts, hooked under [P4-H audio] in audio.ts):
 * the hatch plays on the overlay's timeline. The fanfare comes with 'hatch:reveal' (never at a
 * fixed time after 'hatch:start'), one rising note per build-up step, nothing throws without audio.
 */
import { describe, expect, it } from 'vitest';
import { createAudio } from '../src/audio/audio';
import { FakeAudioContext, fakeContextFactory } from '../src/audio/dev/fakeAudio';
import { STEP_MIDI, stepMidi } from '../src/audio/sfx.p4h';
import type { Ctx } from '../src/core/context';
import { createTestCtx } from '../src/core/testing';

function unlocked() {
  const ctx = createTestCtx();
  const fake = new FakeAudioContext();
  const gestures = new EventTarget();
  const audio = createAudio(ctx, { createContext: fakeContextFactory(fake), gestureTarget: gestures, visibility: null, createOffline: null, idle: null });
  ctx.audio = audio;
  audio.init();
  gestures.dispatchEvent(new Event('pointerdown'));
  return { ctx, audio };
}

function stage(ctx: Ctx, phase: 'egg' | 'step' | 'crack' | 'end', step = -1): void {
  ctx.bus.emit('hatch:stage', { phase, kind: 'dirt', species: 0, rarity: 4, step, stage: true });
}

describe('lane H sounds', () => {
  it('the build-up rises a note per step, Common to Legendary', () => {
    expect(STEP_MIDI.length).toBe(5);
    for (let i = 1; i < 5; i++) expect(stepMidi(i)).toBeGreaterThan(stepMidi(i - 1));
    expect(stepMidi(-3)).toBe(STEP_MIDI[0]);
    expect(stepMidi(9)).toBe(STEP_MIDI[4]);
  });

  it('hatch:start and pet:hatched are silent now; the timeline events each make their sound', () => {
    const { ctx, audio } = unlocked();
    const n0 = audio.stats().created;
    ctx.bus.emit('hatch:start', { eggId: 1, kind: 'dirt' });
    ctx.bus.emit('pet:hatched', { petId: 1, species: 0, rarity: 4 });
    expect(audio.stats().created).toBe(n0);
    stage(ctx, 'egg');
    const n1 = audio.stats().created;
    expect(n1).toBe(n0 + 1);
    for (let k = 0; k <= 4; k++) stage(ctx, 'step', k);
    const n2 = audio.stats().created;
    expect(n2).toBe(n1 + 5);
    stage(ctx, 'crack', 4);
    expect(audio.stats().created).toBe(n2 + 1);
    // The reveal: the shell bursts and the fanfare plays, both at once.
    const n3 = audio.stats().created;
    ctx.bus.emit('hatch:reveal', { species: 0, rarity: 4 });
    expect(audio.stats().created).toBe(n3 + 2);
    stage(ctx, 'end', 4);
    expect(audio.stats().created).toBe(n3 + 2);
  });

  it('never throws without an AudioContext', () => {
    const ctx = createTestCtx();
    const audio = createAudio(ctx, { createContext: () => null, gestureTarget: null, visibility: null, createOffline: null, idle: null });
    ctx.audio = audio;
    audio.init();
    expect(() => {
      stage(ctx, 'egg');
      stage(ctx, 'step', 2);
      stage(ctx, 'crack', 2);
      ctx.bus.emit('hatch:reveal', { species: 0, rarity: 2 });
      stage(ctx, 'end', 2);
    }).not.toThrow();
  });
});
