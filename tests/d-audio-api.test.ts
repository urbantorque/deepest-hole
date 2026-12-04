import { describe, expect, it } from 'vitest';
import { createAudio, type AudioImpl, type VisibilitySource } from '../src/audio/audio';
import { ENGINE } from '../src/audio/engine';
import { FakeAudioContext, fakeContextFactory } from '../src/audio/dev/fakeAudio';
import type { Ctx } from '../src/core/context';
import type { GameEvents } from '../src/core/events';
import { LAYER, RARITY, SPECIAL } from '../src/core/ids';
import { createInitialState } from '../src/core/state';
import { FakePlatform, createTestCtx } from '../src/core/testing';

class MutablePlatform extends FakePlatform {
  m = false;
  private fns: ((m: boolean) => void)[] = [];
  override platformMuted(): boolean {
    return this.m;
  }
  override onPlatformMuteChange(fn?: (m: boolean) => void): void {
    if (fn) this.fns.push(fn);
  }
  /** Flip the SDK setting; `notify` false = only visible to polling. */
  set(v: boolean, notify = true): void {
    this.m = v;
    if (notify) for (const f of this.fns) f(v);
  }
}

class FakeVisibility implements VisibilitySource {
  hidden = false;
  private fns: (() => void)[] = [];
  addEventListener(_type: 'visibilitychange', fn: () => void): void {
    this.fns.push(fn);
  }
  set(hidden: boolean): void {
    this.hidden = hidden;
    for (const f of this.fns) f();
  }
}

interface Rig {
  ctx: Ctx & { clock: import('../src/core/time').TestClock };
  audio: AudioImpl;
  fake: FakeAudioContext;
  platform: MutablePlatform;
  gestures: EventTarget;
  vis: FakeVisibility;
  muted: boolean[];
  saves: number;
  step(s: number): void;
}

function rig(withContext = true): Rig {
  const platform = new MutablePlatform();
  const ctx = createTestCtx({ platform });
  const fake = new FakeAudioContext();
  const gestures = new EventTarget();
  const vis = new FakeVisibility();
  const audio = createAudio(ctx, {
    createContext: withContext ? fakeContextFactory(fake) : () => null,
    gestureTarget: gestures,
    visibility: vis,
  });
  ctx.audio = audio;
  const r: Rig = {
    ctx,
    audio,
    fake,
    platform,
    gestures,
    vis,
    muted: [],
    saves: 0,
    step(s: number) {
      ctx.clock.advance(s);
      fake.advance(s);
      audio.update(s);
    },
  };
  ctx.bus.on('audio:muted', (p) => r.muted.push(p.muted));
  ctx.bus.on('save:request', () => r.saves++);
  audio.init();
  return r;
}

function unlocked(): Rig {
  const r = rig();
  r.gestures.dispatchEvent(new Event('pointerdown'));
  return r;
}

const oreEv = (rarity: number, layer: number): GameEvents['ore:collected'] => ({
  x: 25,
  y: 3,
  rarity: rarity as GameEvents['ore:collected']['rarity'],
  mutation: 0,
  goldRush: false,
  value: 1,
  layer: layer as GameEvents['ore:collected']['layer'],
});

/** One emitter per event the audio listens to (payloads match src/core/events.ts). */
function allEvents(ctx: Ctx): [string, () => void][] {
  const b = ctx.bus;
  const cell = (special: number, cause: GameEvents['block:broken']['cause']): GameEvents['block:broken'] => ({
    x: 25, y: 3, layer: 0, wall: false, special: special as GameEvents['block:broken']['special'], ore: -1, crystalColor: -1,
    faultId: -1, findId: -1, fossilSet: -1, fossilPiece: -1, roomId: -1, cause,
  });
  return [
    ['block:hit', () => b.emit('block:hit', { x: 25, y: 3, layer: 2, progress: 0.4, hp: 16 })],
    ['block:broken', () => b.emit('block:broken', cell(SPECIAL.None, 'dig'))],
    ['block:broken crystal', () => b.emit('block:broken', { ...cell(SPECIAL.Crystal, 'dig'), layer: 4 })],
    ['ore:collected', () => b.emit('ore:collected', oreEv(RARITY.Legendary, LAYER.Magma))],
    ['combo x1', () => b.emit('combo', { color: 1, mult: 1, step: 1 })],
    ['combo x5', () => b.emit('combo', { color: 1, mult: 5, step: 5 })],
    ['backpack:full', () => b.emit('backpack:full', { capacity: 10 })],
    ['sell', () => b.emit('sell', { amount: 1240, count: 10 })],
    ['coins:changed', () => b.emit('coins:changed', { coins: 50, delta: 20, source: 'overtake' })],
    ['purchase', () => b.emit('purchase', { item: 'tool', level: 1, cost: 6 })],
    ['hatch:start', () => b.emit('hatch:start', { eggId: 1, kind: 'dirt' })],
    ['pet:hatched', () => b.emit('pet:hatched', { petId: 1, species: 0, rarity: 4 })],
    // Roadmap Phase 4 (lane H): the hatch sounds follow the overlay's timeline, not the raw hatch events.
    ['hatch:stage egg', () => b.emit('hatch:stage', { phase: 'egg', kind: 'dirt', species: 0, rarity: 4, step: -1, stage: true })],
    ['hatch:stage step', () => b.emit('hatch:stage', { phase: 'step', kind: 'dirt', species: 0, rarity: 4, step: 3, stage: true })],
    ['hatch:stage crack', () => b.emit('hatch:stage', { phase: 'crack', kind: 'dirt', species: 0, rarity: 4, step: 4, stage: true })],
    ['hatch:reveal', () => b.emit('hatch:reveal', { species: 0, rarity: 4 })],
    ['egg:found', () => b.emit('egg:found', { x: 25, y: 70, kind: 'fossil' })],
    ['rumble:start', () => b.emit('rumble:start', { warnS: 3 })],
    ['rumble:escaped', () => b.emit('rumble:escaped', {})],
    ['cavein', () => b.emit('cavein', { backpackValue: 100, guard: false })],
    ['cavein guard', () => b.emit('cavein', { backpackValue: 100, guard: true })],
    ['event:start goldRush', () => b.emit('event:start', { kind: 'goldRush', endsAt: 0 })],
    ['event:start crystalRain', () => b.emit('event:start', { kind: 'crystalRain', endsAt: 0 })],
    ['event:start wormMigration', () => b.emit('event:start', { kind: 'wormMigration', endsAt: 0 })],
    ['layer:entered', () => b.emit('layer:entered', { layer: 2, first: true })],
    ['room:discovered', () => b.emit('room:discovered', { roomId: 0, x: 22, y: 40 })],
    ['room:chest', () => b.emit('room:chest', { roomId: 0, coins: 400, ore: 0 })],
    ['find:found', () => b.emit('find:found', { id: 0, duplicate: false, coins: 0, x: 25, y: 6 })],
    ['find:found dup', () => b.emit('find:found', { id: 0, duplicate: true, coins: 15, x: 25, y: 6 })],
    ['fossil:found', () => b.emit('fossil:found', { set: 0, piece: 1, duplicate: false, coins: 0 })],
    ['fossil:setComplete', () => b.emit('fossil:setComplete', { set: 0 })],
    ['certificate', () => b.emit('certificate', { depth: 100 })],
    ['grade:stamped', () => b.emit('grade:stamped', { grade: 'S', verdictKey: 'grade.S.0' })],
    ['gas:fuse', () => b.emit('gas:fuse', { x: 25, y: 200, fuseS: 1 })],
    ['gas:blast', () => b.emit('gas:blast', { x: 25, y: 200, cleared: 9 })],
    ['fault:chain', () => b.emit('fault:chain', { faultId: 3, cells: 6 })],
    ['fault:ripple', () => b.emit('fault:ripple', { x: 25, y: 100, index: 3 })],
    ['worm:boost', () => b.emit('worm:boost', { x: 25, y: 4, durationS: 5 })],
    ['pot:burst', () => b.emit('pot:burst', { x: 25, y: 30, coins: 30 })],
    ['heat:full', () => b.emit('heat:full', {})],
    ['heat:cooled', () => b.emit('heat:cooled', { by: 'frost' })],
    ['phase:blocked', () => b.emit('phase:blocked', { x: 25, y: 1100 })],
    ['void:float', () => b.emit('void:float', { x: 25, y: 1100 })],
    ['wendy:start', () => b.emit('wendy:start', { y: 20, durationS: 8 })],
    ['gerald:snore', () => b.emit('gerald:snore', { strength: 0.8 })],
    ['gerald:knock', () => b.emit('gerald:knock', { strength: 0.3, synced: false })],
    ['gerald:seen', () => b.emit('gerald:seen', {})],
    ['lift:called', () => b.emit('lift:called', { fromDepth: 40 })],
    ['lift:rideStart', () => b.emit('lift:rideStart', { dir: 'up', durationS: 8 })],
    ['lift:arrived', () => b.emit('lift:arrived', { where: 'surface', depth: 0 })],
    ['ui:panel', () => b.emit('ui:panel', { panel: 'hub', open: true })],
    ['inspector:say', () => {
      ctx.player.teleport(25, 30);
      b.emit('inspector:say', { key: 'insp.firstDig.0', trigger: 'firstDig', priority: false });
    }],
    ['rival:overtake', () => b.emit('rival:overtake', { crewId: 0, byPlayer: true, bonus: 5 })],
    ['reward:granted', () => b.emit('reward:granted', { placement: 'oreBoost' })],
    ['rebirth:cinematicStart', () => b.emit('rebirth:cinematicStart', {})],
    ['rebirth:done', () => b.emit('rebirth:done', { rebirths: 1, fieldNumber: 2 })],
  ];
}

/**
 * Events that intentionally make no new sound of their own. The Worm Migration sting plays with
 * her banner on 'wendy:start', when her pass really starts, not at the slot start (QA R3-05).
 * Roadmap Phase 4 (lane H): a hatch sounds on the overlay's 'hatch:stage' / 'hatch:reveal' instead of
 * 'hatch:start' / 'pet:hatched' (CUT_CORNERS #8: the fanfare used to play at a fixed time).
 */
const SILENT = new Set<string>(['event:start wormMigration', 'hatch:start', 'pet:hatched']);

describe('Lane D audio: no AudioContext (Node, old browsers)', () => {
  it('never throws, with default options and no window/document', () => {
    const ctx = createTestCtx();
    const audio = createAudio(ctx);
    expect(() => {
      audio.init();
      audio.unlock();
      audio.setMuted(true);
      audio.setMuted(false);
      audio.setAdMuted(true);
      audio.setAdMuted(false);
      for (const [, fire] of allEvents(ctx)) fire();
      for (let i = 0; i < 300; i++) audio.update(1 / 60);
    }).not.toThrow();
    expect(audio.engine.available).toBe(false);
    expect(audio.stats().voices).toBe(0);
  });

  it('keeps the musical state moving without a context', () => {
    const r = rig(false);
    r.gestures.dispatchEvent(new Event('pointerdown'));
    r.ctx.bus.emit('ore:collected', oreEv(RARITY.Common, LAYER.Topsoil));
    r.step(0.5);
    r.ctx.bus.emit('ore:collected', oreEv(RARITY.Common, LAYER.Topsoil));
    expect(r.audio.singing.step).toBe(1);
    expect(r.audio.engine.available).toBe(false);
  });
});

describe('Lane D audio: mute priority', () => {
  it('the in-game toggle writes state.muted, emits audio:muted and asks for a save', () => {
    const r = rig();
    expect(r.audio.muted).toBe(false);
    r.audio.setMuted(true);
    expect(r.ctx.state.muted).toBe(true);
    expect(r.audio.muted).toBe(true);
    expect(r.audio.effectiveMuted).toBe(true);
    expect(r.muted).toEqual([true]);
    expect(r.saves).toBe(1);
    r.audio.setMuted(false);
    expect(r.ctx.state.muted).toBe(false);
    expect(r.audio.effectiveMuted).toBe(false);
    expect(r.muted).toEqual([true, false]);
    expect(r.saves).toBe(2);
  });

  it('platform mute (settings.muteAudio) overrides the in-game toggle', () => {
    const r = unlocked();
    r.platform.set(true);
    expect(r.audio.effectiveMuted).toBe(true);
    expect(r.audio.mute.reason()).toBe('platform');
    // The player switches the in-game sound on: still silent, and the toggle is kept as chosen.
    r.audio.setMuted(false);
    expect(r.audio.effectiveMuted).toBe(true);
    expect(r.ctx.state.muted).toBe(false);
    expect(r.audio.engine.muteGainValue()).toBe(0);
    const before = r.audio.engine.created;
    r.ctx.bus.emit('ore:collected', oreEv(RARITY.Rare, LAYER.Stone));
    r.ctx.bus.emit('sell', { amount: 10, count: 10 });
    expect(r.audio.engine.created).toBe(before);
    // Platform unmutes: the in-game toggle decides again.
    r.platform.set(false);
    expect(r.audio.effectiveMuted).toBe(false);
    expect(r.audio.engine.muteGainValue()).toBe(1);
    r.audio.setMuted(true);
    r.platform.set(true);
    r.platform.set(false);
    expect(r.audio.effectiveMuted).toBe(true);
  });

  it('picks up a platform mute that arrives without a listener call (polling)', () => {
    const r = unlocked();
    r.platform.set(true, false);
    for (let i = 0; i < 70; i++) r.step(1 / 60);
    expect(r.audio.effectiveMuted).toBe(true);
    r.platform.set(false, false);
    for (let i = 0; i < 70; i++) r.step(1 / 60);
    expect(r.audio.effectiveMuted).toBe(false);
  });

  it('reads the platform mute at init', () => {
    const platform = new MutablePlatform();
    platform.m = true;
    const ctx = createTestCtx({ platform });
    const audio = createAudio(ctx, { createContext: () => null, gestureTarget: null, visibility: null });
    audio.init();
    expect(audio.effectiveMuted).toBe(true);
    expect(audio.muted).toBe(false);
  });

  it('ad mute silences only while the ad plays and never touches the saved toggle', () => {
    const r = unlocked();
    r.audio.setAdMuted(true);
    expect(r.audio.effectiveMuted).toBe(true);
    expect(r.audio.muted).toBe(false);
    expect(r.ctx.state.muted).toBe(false);
    expect(r.audio.engine.muteGainValue()).toBe(0);
    r.audio.setAdMuted(false);
    expect(r.audio.effectiveMuted).toBe(false);
    expect(r.audio.engine.muteGainValue()).toBe(1);
    // A player who had muted the game stays muted after the ad.
    r.audio.setMuted(true);
    r.audio.setAdMuted(true);
    r.audio.setAdMuted(false);
    expect(r.audio.effectiveMuted).toBe(true);
    expect(r.saves).toBe(1);
  });

  it('follows state.muted when the state is replaced (load/rebirth)', () => {
    const r = unlocked();
    const s = createInitialState(r.ctx.clock.now());
    s.muted = true;
    r.ctx.state = s;
    r.step(1 / 60);
    expect(r.audio.muted).toBe(true);
    expect(r.audio.effectiveMuted).toBe(true);
    r.ctx.state.muted = false; // e.g. the HUD writes the flag directly
    r.step(1 / 60);
    expect(r.audio.effectiveMuted).toBe(false);
  });

  it('a hidden tab silences and suspends; visible again resumes', () => {
    const r = unlocked();
    expect(r.fake.state).toBe('running');
    r.vis.set(true);
    expect(r.audio.effectiveMuted).toBe(true);
    expect(r.fake.state).toBe('suspended');
    r.vis.set(false);
    expect(r.audio.effectiveMuted).toBe(false);
    expect(r.fake.state).toBe('running');
  });
});

describe('Lane D audio: context lifecycle', () => {
  it('creates the AudioContext lazily, inside the first user gesture', () => {
    const r = rig();
    expect(r.audio.engine.available).toBe(false);
    r.ctx.bus.emit('ore:collected', oreEv(RARITY.Common, LAYER.Topsoil));
    expect(r.fake.count('gain') + r.fake.count('osc')).toBe(0);
    r.gestures.dispatchEvent(new Event('touchend'));
    expect(r.audio.engine.available).toBe(true);
    expect(r.fake.state).toBe('running');
    expect(r.fake.resumes).toBe(1);
    // Further gestures are cheap no-ops while running.
    r.gestures.dispatchEvent(new Event('keydown'));
    expect(r.fake.resumes).toBe(1);
    // unlock() from input/ui is idempotent too.
    r.audio.unlock();
    expect(r.fake.resumes).toBe(1);
  });

  it('a factory that throws leaves audio disabled, not broken', () => {
    const ctx = createTestCtx();
    const audio = createAudio(ctx, {
      createContext: () => {
        throw new Error('no audio');
      },
      gestureTarget: null,
      visibility: null,
    });
    audio.init();
    expect(() => {
      audio.unlock();
      audio.unlock();
      ctx.bus.emit('ore:collected', oreEv(RARITY.Common, LAYER.Topsoil));
      audio.update(0.016);
    }).not.toThrow();
    expect(audio.engine.available).toBe(false);
  });
});

describe('Lane D audio: sounds and voices', () => {
  it('every listened event schedules valid nodes and never throws', () => {
    const r = unlocked();
    for (const [name, fire] of allEvents(r.ctx)) {
      const before = r.audio.engine.created;
      expect(() => fire(), name).not.toThrow();
      if (!SILENT.has(name)) expect(r.audio.engine.created, name).toBeGreaterThan(before);
      r.step(2.1); // clear rate limits; let long sounds end
    }
    expect(r.fake.starts).toBeGreaterThan(100);
  });

  it('works without StereoPannerNode (older Safari)', () => {
    const r = rig();
    r.fake.hasPanner = false;
    r.gestures.dispatchEvent(new Event('pointerdown'));
    expect(() => r.ctx.bus.emit('wendy:start', { y: 20, durationS: 8 })).not.toThrow();
    // Her pass (panned) and the Worm Migration sting that announces it (QA R3-05).
    expect(r.audio.engine.created).toBe(2);
  });

  it('an ore note is one voice on the music bus; rarer ore adds sparkle nodes', () => {
    const r = unlocked();
    const n0 = r.fake.count('osc');
    r.ctx.bus.emit('ore:collected', oreEv(RARITY.Common, LAYER.Topsoil));
    const common = r.fake.count('osc') - n0;
    expect(r.audio.engine.created).toBe(1);
    r.step(3);
    const n1 = r.fake.count('osc');
    r.ctx.bus.emit('ore:collected', oreEv(RARITY.Legendary, LAYER.Topsoil));
    const legendary = r.fake.count('osc') - n1;
    expect(legendary).toBeGreaterThan(common);
  });

  it('caps simultaneous voices at 24, stealing the oldest', () => {
    const r = unlocked();
    for (let i = 0; i < 200; i++) {
      r.ctx.bus.emit('ore:collected', oreEv(i % 7, i % 7));
      r.ctx.bus.emit('block:hit', { x: 25, y: 3, layer: 2, progress: 0.5, hp: 8 });
      r.ctx.bus.emit('sell', { amount: 1, count: 3 });
      expect(r.audio.engine.playing()).toBeLessThanOrEqual(ENGINE.maxVoices);
      r.step(0.02);
    }
    expect(r.audio.engine.created).toBeGreaterThan(ENGINE.maxVoices);
    // Everything drains once sounds have ended.
    for (let i = 0; i < 10; i++) r.step(1);
    expect(r.audio.engine.playing()).toBe(0);
  });

  it('plays a cadence when the chain breaks', () => {
    const r = unlocked();
    r.ctx.bus.emit('ore:collected', oreEv(RARITY.Common, LAYER.Clay));
    r.step(0.6);
    r.ctx.bus.emit('ore:collected', oreEv(RARITY.Common, LAYER.Clay));
    const before = r.audio.engine.created;
    r.step(1.5);
    expect(r.audio.engine.created).toBe(before);
    r.step(0.7);
    expect(r.audio.engine.created).toBe(before + 1);
    r.step(3);
    expect(r.audio.engine.created).toBe(before + 1);
  });

  it('the lift hum ends when the ride is skipped', () => {
    const r = unlocked();
    r.ctx.bus.emit('lift:rideStart', { dir: 'up', durationS: 20 });
    expect(r.audio.engine.playing()).toBe(1);
    r.step(1);
    r.ctx.bus.emit('lift:rideSkipped', { dir: 'up' });
    expect(r.audio.engine.playing()).toBe(0);
  });

  it('a rumble stops when the player escapes', () => {
    const r = unlocked();
    r.ctx.bus.emit('rumble:start', { warnS: 3 });
    expect(r.audio.engine.playing()).toBe(1);
    r.step(1);
    r.ctx.bus.emit('rumble:escaped', {});
    // The rumble fades out; only the whoosh is left playing.
    expect(r.audio.engine.playing()).toBe(1);
  });

  it('debug and Wendy breaks make no break sound', () => {
    const r = unlocked();
    const cell: GameEvents['block:broken'] = {
      x: 25, y: 3, layer: 0, wall: false, special: 0, ore: -1, crystalColor: -1, faultId: -1, findId: -1, fossilSet: -1,
      fossilPiece: -1, roomId: -1, cause: 'debug',
    };
    r.ctx.bus.emit('block:broken', cell);
    r.ctx.bus.emit('block:broken', { ...cell, cause: 'wendy' });
    expect(r.audio.engine.created).toBe(0);
  });

  it('runs the P2 drone underground only, while Music is off (Roadmap Phase 6)', () => {
    const r = unlocked();
    r.ctx.player.teleport(25, 100);
    for (let i = 0; i < 40; i++) r.step(1 / 60);
    expect(r.audio.stats().droneLayer).toBe(-1);
    r.audio.setMusic(false);
    for (let i = 0; i < 40; i++) r.step(1 / 60);
    expect(r.audio.stats().droneLayer).toBe(LAYER.Stone);
    r.ctx.player.teleport(25, -1);
    for (let i = 0; i < 40; i++) r.step(1 / 60);
    expect(r.audio.stats().droneLayer).toBe(-1);
  });
});

describe('Lane D audio: sound details', () => {
  it('dig hits rise in pitch with layer hardness and with wall blocks', () => {
    const r = unlocked();
    const hitHz = (layer: number, hp: number) => {
      const n = r.fake.filters.length;
      r.ctx.bus.emit('block:hit', { x: 25, y: 3, layer: layer as GameEvents['block:hit']['layer'], progress: 0, hp });
      r.step(0.2);
      const f = r.fake.filters.slice(n).find((x) => x.type === 'bandpass');
      expect(f).toBeDefined();
      return f ? f.frequency.value : 0;
    };
    // Average out the small random jitter.
    const avg = (layer: number, hp: number) => {
      let s = 0;
      for (let i = 0; i < 8; i++) s += hitHz(layer, hp);
      return s / 8;
    };
    const topsoil = avg(LAYER.Topsoil, 1);
    const stone = avg(LAYER.Stone, 8);
    const stoneWall = avg(LAYER.Stone, 16);
    expect(stone).toBeGreaterThan(topsoil * 2);
    expect(stoneWall).toBeGreaterThan(stone);
  });

  it('slow modulators keep their rate (lift hum wobble at 2.3 Hz)', () => {
    const r = unlocked();
    r.ctx.bus.emit('lift:rideStart', { dir: 'down', durationS: 10 });
    const rates = r.fake.oscs.map((o) => o.frequency.events[0]?.value ?? o.frequency.value);
    expect(rates.some((hz) => Math.abs(hz - 2.3) < 1e-9)).toBe(true);
  });

  it('ore notes in different layers use different instruments', () => {
    const r = unlocked();
    const typesFor = (layer: number) => {
      const n = r.fake.oscs.length;
      const noise = r.fake.count('bufferSource');
      r.ctx.bus.emit('ore:collected', oreEv(RARITY.Common, layer));
      const sig =
        r.fake.oscs
          .slice(n)
          .map((o) => o.type)
          .sort()
          .join(',') +
        ' noise:' +
        (r.fake.count('bufferSource') - noise);
      r.step(3);
      return sig;
    };
    const sigs = new Set<string>();
    for (let L = 0; L < 7; L++) sigs.add(typesFor(L));
    expect(sigs.size).toBe(7);
    // Magma brass uses sawtooths, Topsoil marimba is pure sines.
    expect(typesFor(LAYER.Magma)).toContain('sawtooth');
    expect(typesFor(LAYER.Topsoil)).not.toContain('sawtooth');
  });
});
