/**
 * Lane D. AudioApi: the Singing Hole + every sound effect, WebAudio synthesis only (SPEC §14).
 *
 *  - engine.ts       AudioContext (created lazily inside the first user gesture), buses, master
 *                    compressor/limiter, reverb, voice limiting (24 voices, oldest/lowest first).
 *  - singing.ts      pure musical logic: per-layer keys and timbres, phrase climbing, cadences,
 *                    rarity jumps, crystal combo steps and the x5 chord.
 *  - instruments.ts  timbres (marimba, pluck, bell, mallet, glass, brass, pad) and sparkles.
 *  - sfx.ts          every effect.   - ambient.ts  P2 per-layer drone.   - mute.ts  mute priority.
 *
 * Mute: the in-game toggle is state.muted (saved by Lane C). CrazyGames settings.muteAudio
 * (platformMuted / onPlatformMuteChange) wins over it, the ad manager mutes only while an ad plays
 * (setAdMuted), and the tab being hidden silences and suspends the context. `muted` reports the
 * in-game toggle (what the HUD button flips); `effectiveMuted` says whether anything is audible.
 * 'audio:muted' carries the effective value whenever the toggle or the effective value changes.
 *
 * Without an AudioContext (Node, old browsers) everything still runs and nothing throws: the
 * musical state advances, sounds are skipped. update() allocates nothing.
 */
import type { AudioApi } from '../core/contracts';
import type { Ctx } from '../core/context';
import type { GameEvents } from '../core/events';
import { layerOfRow } from '../core/field';
import { SPECIAL } from '../core/ids';
import { Drone } from './ambient';
import { AudioEngine, BUS, PRIO, defaultContextFactory, type ContextFactory, type Voice } from './engine';
import { playNote, sparkle } from './instruments';
import { MuteState } from './mute';
import * as sfx from './sfx';
import { SingingHole, newCadenceOut, newComboOut, newNoteOut, staggerSlot, type CadenceOut, type ComboOut, type NoteOut } from './singing';

/** Where the one-time unlock listeners go (window in the browser). */
export interface GestureTarget {
  addEventListener(type: string, fn: () => void, opts?: boolean | AddEventListenerOptions): void;
  removeEventListener(type: string, fn: () => void, opts?: boolean | EventListenerOptions): void;
}

/** Page visibility source (document in the browser). */
export interface VisibilitySource {
  readonly hidden: boolean;
  addEventListener(type: 'visibilitychange', fn: () => void): void;
}

export interface AudioOptions {
  /** Build the AudioContext (default: window.AudioContext / webkitAudioContext; null = unavailable). */
  createContext?: ContextFactory;
  /** Unlock-listener target (default: window; null = none). */
  gestureTarget?: GestureTarget | null;
  /** Visibility source (default: document; null = none). */
  visibility?: VisibilitySource | null;
}

export interface AudioStats {
  available: boolean;
  running: boolean;
  voices: number;
  created: number;
  effectiveMuted: boolean;
  reason: 'platform' | 'ad' | 'hidden' | 'user' | null;
  droneLayer: number;
}

/** AudioApi plus inspection hooks (tests, debug). */
export interface AudioImpl extends AudioApi {
  readonly effectiveMuted: boolean;
  readonly engine: AudioEngine;
  readonly singing: SingingHole;
  readonly mute: MuteState;
  stats(): AudioStats;
}

/** Note scheduling: simultaneous ore notes become a quick arpeggio; backlog is capped. */
export const NOTE_SPACING = { gapS: 0.065, maxAheadS: 0.6 } as const;

/** Rate-limit slots. */
const G = {
  hit: 0,
  brk: 1,
  full: 2,
  coins: 3,
  event: 4,
  poof: 5,
  ripple: 6,
  snore: 7,
  knock: 8,
  ui: 9,
  overtake: 10,
  phase: 11,
  float: 12,
  layer: 13,
} as const;
const GATE_COUNT = 14;

const GESTURES: readonly string[] = ['pointerdown', 'touchend', 'mousedown', 'keydown', 'click'];

export function createAudio(ctx: Ctx, opts: AudioOptions = {}): AudioImpl {
  const engine = new AudioEngine(opts.createContext ?? defaultContextFactory);
  const singing = new SingingHole();
  const mute = new MuteState();
  const drone = new Drone(engine);
  const noteOut: NoteOut = newNoteOut();
  const cadOut: CadenceOut = newCadenceOut();
  const comboOut: ComboOut = newComboOut();
  const mutedEv: GameEvents['audio:muted'] = { muted: false };
  const gates = new Float64Array(GATE_COUNT).fill(-1e9);
  mute.user = !!ctx.state.muted;
  engine.setMuted(mute.effective);

  let lastEffective = mute.effective;
  let lastUser = mute.user;
  let noteSlot = 0;
  let platformPollS = 0;
  let initDone = false;
  let visibility: VisibilitySource | null = null;

  // Long sounds that may end early (voice records are pooled: the serial guards reuse).
  let liftV: Voice | null = null;
  let liftSerial = 0;
  let rumbleV: Voice | null = null;
  let rumbleSerial = 0;
  let wendyV: Voice | null = null;
  let wendySerial = 0;
  let fuseV: Voice | null = null;
  let fuseSerial = 0;
  let cineV: Voice | null = null;
  let cineSerial = 0;
  let fossilV: Voice | null = null;
  let fossilSerial = 0;
  let hatchStartS = -1e9;
  let hatchDelay = 0;

  function wallS(): number {
    return ctx.clock.now() / 1000;
  }

  function gate(id: number, minGapS: number): boolean {
    const now = wallS();
    if (now - gates[id] < minGapS) return false;
    gates[id] = now;
    return true;
  }

  function apply(): void {
    const eff = mute.effective;
    engine.setMuted(eff);
    if (eff !== lastEffective || mute.user !== lastUser) {
      lastEffective = eff;
      lastUser = mute.user;
      mutedEv.muted = eff;
      ctx.bus.emit('audio:muted', mutedEv);
    }
  }

  function readPlatformMuted(): boolean {
    try {
      return !!ctx.platform && ctx.platform.platformMuted() === true;
    } catch {
      return false;
    }
  }

  // ---- music ----------------------------------------------------------------------------

  function slot(): number {
    const t = staggerSlot(engine.t0(), noteSlot, NOTE_SPACING.gapS, NOTE_SPACING.maxAheadS);
    if (t >= 0) noteSlot = t;
    return t;
  }

  function playOreNote(n: NoteOut): void {
    if (!engine.running || engine.isMuted()) return;
    if (!n.melodic && n.sparkle === 0) return;
    const t = n.melodic ? slot() : engine.t0();
    if (t < 0) return;
    const v = engine.voice(BUS.music, PRIO.note, t);
    if (!v) return;
    if (n.melodic) playNote(engine, v, n.timbre, n.midi, t, n.velocity);
    if (n.sparkle > 0) sparkle(engine, v, n.midi, n.sparkle, t, 0.8);
  }

  function playCombo(c: ComboOut): void {
    if (!engine.running || engine.isMuted() || c.notes.length === 0) return;
    const t = slot();
    if (t < 0) return;
    const v = engine.voice(BUS.music, PRIO.high, t);
    if (!v) return;
    if (c.chord) {
      for (let i = 0; i < c.notes.length; i++) playNote(engine, v, c.timbre, c.notes[i], t + i * 0.035, c.velocity * (i === 0 ? 0.6 : 0.8));
      sparkle(engine, v, c.notes[c.notes.length - 1], 6, t + 0.12, 0.9);
    } else playNote(engine, v, c.timbre, c.notes[0], t, c.velocity);
  }

  function playCadence(c: CadenceOut): void {
    if (!engine.running || engine.isMuted()) return;
    const t = slot();
    if (t < 0) return;
    const v = engine.voice(BUS.music, PRIO.note, t);
    if (!v) return;
    playNote(engine, v, c.timbre, c.dominant, t, c.velocity * 0.75);
    playNote(engine, v, c.timbre, c.tonic, t + 0.16, c.velocity);
  }

  // ---- bus wiring (subscriptions only; other systems are touched inside handlers) ----------
  const bus = ctx.bus;

  bus.on('block:hit', (p) => {
    singing.activity(wallS());
    if (!gate(G.hit, 0.05)) return;
    const L = ctx.balance.layers[p.layer];
    const base = L && L.hp > 0 ? L.hp : 1;
    sfx.digHit(engine, p.layer, p.hp / base, p.progress);
  });

  bus.on('block:broken', (c) => {
    if (c.cause === 'debug' || c.cause === 'wendy') return;
    singing.activity(wallS());
    if (!gate(G.brk, 0.035)) return;
    let vol = c.cause === 'dig' ? 1 : c.cause === 'pet' ? 0.6 : c.cause === 'chain' ? 0.45 : 0.35;
    if (c.special === SPECIAL.Pot || c.special === SPECIAL.Worm) vol *= 0.6;
    sfx.blockBreak(engine, c.layer, c.special, vol);
  });

  bus.on('ore:collected', (p) => {
    singing.ore(p.rarity, p.layer, p.mutation, p.goldRush, wallS(), ctx.clock.gameS, noteOut);
    playOreNote(noteOut);
  });

  bus.on('ore:lost', () => singing.oreLost(wallS(), ctx.clock.gameS));

  bus.on('combo', (p) => {
    singing.combo(p.step, wallS(), ctx.clock.gameS, comboOut);
    playCombo(comboOut);
  });

  bus.on('backpack:full', () => {
    if (gate(G.full, 1.5)) sfx.backpackFull(engine);
  });

  bus.on('sell', (p) => {
    sfx.sell(engine, p.count);
  });

  bus.on('coins:changed', (p) => {
    if (!(p.delta > 0)) return;
    const s = p.source;
    if (s === 'sell' || s === 'pot' || s === 'chest' || s === 'spend') return;
    if (gate(G.coins, 0.12)) sfx.coinsGained(engine);
  });

  bus.on('purchase', () => {
    sfx.purchase(engine);
  });

  bus.on('hatch:start', () => {
    const now = wallS();
    // A second hatch queued right behind the first skips the crack build-up.
    if (now - hatchStartS > sfx.HATCH.revealAt + 0.4) {
      sfx.eggCrack(engine);
      hatchDelay = sfx.HATCH.revealAt;
    } else hatchDelay = 0.25;
    hatchStartS = now;
  });

  bus.on('pet:hatched', (p) => {
    const delay = wallS() - hatchStartS < 0.5 ? hatchDelay : 0;
    sfx.hatchFanfare(engine, p.rarity, delay);
  });

  bus.on('egg:found', () => {
    sfx.eggFound(engine);
  });

  bus.on('rumble:start', (p) => {
    engine.fade(rumbleV, rumbleSerial, 0.1);
    rumbleV = sfx.rumble(engine, p.warnS);
    rumbleSerial = rumbleV ? rumbleV.serial : 0;
  });

  bus.on('rumble:escaped', () => {
    engine.fade(rumbleV, rumbleSerial, 0.15);
    rumbleV = null;
    sfx.nearMiss(engine);
  });

  bus.on('cavein', (p) => {
    engine.fade(rumbleV, rumbleSerial, 0.05);
    rumbleV = null;
    sfx.caveIn(engine, p.guard);
  });

  bus.on('event:start', (p) => {
    if (gate(G.event, 1)) sfx.eventSting(engine, p.kind);
  });

  bus.on('layer:entered', (p) => {
    if (p.first && gate(G.layer, 0.5)) sfx.layerSting(engine, p.layer);
  });

  bus.on('room:discovered', (p) => {
    sfx.roomSting(engine, layerOfRow(p.y));
  });

  bus.on('room:chest', (p) => {
    if (p.coins > 0) sfx.coinShower(engine, p.coins, false);
  });

  bus.on('find:found', (p) => {
    sfx.findChime(engine, p.duplicate);
  });

  bus.on('fossil:found', () => {
    fossilV = sfx.fossil(engine, false);
    fossilSerial = fossilV ? fossilV.serial : 0;
  });

  bus.on('fossil:setComplete', () => {
    engine.fade(fossilV, fossilSerial, 0.08);
    fossilV = null;
    sfx.fossil(engine, true);
  });

  bus.on('certificate', () => {
    sfx.certificate(engine);
    sfx.stamp(engine, 0.95, null);
  });

  bus.on('grade:stamped', (p) => {
    // The UI stamp ring lands ~0.3 s into its 0.5 s thump (src/ui/styles.ts dh-thump).
    sfx.stamp(engine, 0.3, p.grade);
  });

  bus.on('gas:fuse', (p) => {
    fuseV = sfx.gasFuse(engine, p.fuseS);
    fuseSerial = fuseV ? fuseV.serial : 0;
  });

  bus.on('gas:blast', () => {
    engine.fade(fuseV, fuseSerial, 0.04);
    fuseV = null;
    if (gate(G.poof, 0.08)) sfx.gasPoof(engine);
  });

  bus.on('fault:chain', (p) => {
    sfx.faultCrumble(engine, p.cells);
  });

  bus.on('fault:ripple', (p) => {
    if (gate(G.ripple, 0.025)) sfx.faultTick(engine, p.index);
  });

  bus.on('worm:boost', () => {
    sfx.wormBoost(engine);
  });

  bus.on('pot:burst', (p) => {
    sfx.coinShower(engine, p.coins, true);
  });

  bus.on('heat:full', () => {
    sfx.heatFull(engine);
  });

  bus.on('heat:cooled', (p) => {
    if (p.by === 'frost') sfx.frostCool(engine);
  });

  bus.on('phase:blocked', () => {
    if (gate(G.phase, 0.4)) sfx.phaseBonk(engine);
  });

  bus.on('void:float', () => {
    if (gate(G.float, 0.35)) sfx.voidFloat(engine);
  });

  bus.on('wendy:start', (p) => {
    let vol = 1;
    const pl = ctx.player;
    if (pl && !pl.atSurface) {
      const dy = Math.abs(p.y - pl.y);
      vol = dy >= 40 ? 0.25 : 1 - (dy / 40) * 0.75;
    } else vol = 0.4;
    engine.fade(wendyV, wendySerial, 0.3);
    wendyV = sfx.wendyPass(engine, p.durationS, vol);
    wendySerial = wendyV ? wendyV.serial : 0;
  });

  bus.on('wendy:end', () => {
    engine.fade(wendyV, wendySerial, 0.6);
    wendyV = null;
  });

  bus.on('gerald:snore', (p) => {
    if (gate(G.snore, 1.5)) sfx.geraldSnore(engine, p.strength);
  });

  bus.on('gerald:knock', (p) => {
    if (gate(G.knock, 0.12)) sfx.geraldKnock(engine, p.strength, p.synced);
  });

  bus.on('gerald:seen', () => {
    sfx.geraldReveal(engine);
  });

  bus.on('lift:called', () => {
    sfx.liftClank(engine);
  });

  bus.on('lift:rideStart', (p) => {
    engine.fade(liftV, liftSerial, 0.1);
    liftV = sfx.liftHum(engine, p.dir === 'up', p.durationS);
    liftSerial = liftV ? liftV.serial : 0;
  });

  bus.on('lift:rideSkipped', () => {
    engine.fade(liftV, liftSerial, 0.12);
    liftV = null;
  });

  bus.on('lift:arrived', (p) => {
    engine.fade(liftV, liftSerial, 0.25);
    liftV = null;
    sfx.liftDing(engine, p.where === 'surface');
  });

  bus.on('ui:panel', (p) => {
    // Hatch, cave-in, find and certificate panels have their own sounds.
    if (p.panel !== 'hub' && p.panel !== 'rebirth' && p.panel !== 'museumCard') return;
    if (gate(G.ui, 0.06)) sfx.uiClick(engine, p.open);
  });

  bus.on('inspector:say', () => {
    // Underground he talks over the walkie-talkie (SPEC §11.1); at the surface he is right there.
    const pl = ctx.player;
    if (pl && !pl.atSurface) sfx.walkieSquelch(engine);
  });

  bus.on('rival:overtake', (p) => {
    if (gate(G.overtake, 1)) sfx.overtake(engine, p.byPlayer);
  });

  bus.on('reward:granted', () => {
    sfx.reward(engine);
  });

  bus.on('rebirth:cinematicStart', () => {
    engine.fade(cineV, cineSerial, 0.1);
    cineV = sfx.rebirthCinematic(engine);
    cineSerial = cineV ? cineV.serial : 0;
  });

  bus.on('rebirth:done', () => {
    engine.fade(cineV, cineSerial, 0.3);
    cineV = null;
    singing.reset();
    sfx.rebirthDone(engine);
  });

  bus.on('world:reset', () => {
    singing.reset();
  });

  // ---- unlock / visibility ----------------------------------------------------------------

  function onGesture(): void {
    if (engine.running) return;
    api.unlock();
  }

  function onVisibility(): void {
    const vis = visibility;
    if (!vis) return;
    mute.hidden = !!vis.hidden;
    apply();
    if (mute.hidden) engine.suspend();
    else engine.resume();
  }

  function droneLayer(): number {
    const p = ctx.player;
    if (!p || p.atSurface) return -1;
    if (p.lift && p.lift.state !== 'none') return drone.layer;
    return p.y < 0 ? -1 : layerOfRow(p.y);
  }

  const api: AudioImpl = {
    engine,
    singing,
    mute,

    init(): void {
      if (initDone) return;
      initDone = true;
      mute.platform = readPlatformMuted();
      try {
        if (ctx.platform) ctx.platform.onPlatformMuteChange((m) => {
          mute.platform = !!m;
          apply();
        });
      } catch {
        /* platform without settings listeners */
      }
      const target = opts.gestureTarget !== undefined ? opts.gestureTarget : typeof window !== 'undefined' ? (window as GestureTarget) : null;
      if (target) {
        for (let i = 0; i < GESTURES.length; i++) {
          try {
            target.addEventListener(GESTURES[i], onGesture, { capture: true, passive: true });
          } catch {
            /* ignore */
          }
        }
      }
      visibility = opts.visibility !== undefined ? opts.visibility : typeof document !== 'undefined' ? (document as VisibilitySource) : null;
      if (visibility) {
        mute.hidden = !!visibility.hidden;
        try {
          visibility.addEventListener('visibilitychange', onVisibility);
        } catch {
          /* ignore */
        }
      }
      apply();
    },

    unlock(): void {
      if (!engine.ensure()) return;
      engine.setMuted(mute.effective);
      if (!mute.hidden) engine.resume();
    },

    get muted(): boolean {
      return !!ctx.state.muted;
    },

    get effectiveMuted(): boolean {
      return mute.effective;
    },

    setMuted(on: boolean): void {
      const v = !!on;
      const s = ctx.state;
      const changed = s.muted !== v;
      s.muted = v;
      mute.user = v;
      apply();
      if (changed) ctx.bus.emit('save:request', { reason: 'mute' });
    },

    setAdMuted(on: boolean): void {
      mute.ad = !!on;
      apply();
    },

    update(dt: number): void {
      const user = !!ctx.state.muted;
      if (user !== mute.user) {
        mute.user = user;
        apply();
      }
      platformPollS += dt > 0 ? dt : 0;
      if (platformPollS >= 1) {
        platformPollS = 0;
        const pm = readPlatformMuted();
        if (pm !== mute.platform) {
          mute.platform = pm;
          apply();
        }
      }
      if (singing.poll(wallS(), cadOut)) playCadence(cadOut);
      engine.reclaim();
      drone.update(dt, droneLayer(), true);
    },

    stats(): AudioStats {
      return {
        available: engine.available,
        running: engine.running,
        voices: engine.playing(),
        created: engine.created,
        effectiveMuted: mute.effective,
        reason: mute.reason(),
        droneLayer: drone.layer,
      };
    },
  };

  return api;
}
