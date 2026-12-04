/**
 * Lane D. AudioApi: the Singing Hole + every sound effect, WebAudio synthesis only (SPEC §14).
 *
 *  - engine.ts       AudioContext (created lazily inside the first user gesture), buses, master
 *                    compressor/limiter, reverb, voice limiting (24 voices, oldest/lowest first).
 *  - singing.ts      pure musical logic: per-layer keys and timbres, phrase climbing, cadences,
 *                    rarity jumps, crystal combo steps and the x5 chord.
 *  - instruments.ts  timbres (marimba, pluck, bell, mallet, glass, brass, pad) and sparkles.
 *  - sfx.ts          every effect.   - ambient.ts  P2 per-layer drone.   - mute.ts  mute priority.
 *  - bank.ts/baked.ts pre-rendered stings and dig sounds (QA R1-11): a sound whose recipe is baked
 *                    plays as one buffer source instead of 5-100 live nodes; bakes run in idle time,
 *                    the live recipe plays until a bake is ready.
 *  - dev/measure.ts  mix measurement (`__dh.audioMix()`), dev only, never imported by the game.
 *  - score/          Roadmap Phase 6, the Deep Score: an adaptive soundtrack (theory, themes,
 *                    conductor, players, score runtime, director). Its own voice budget and hall;
 *                    ore notes snap to its chord and land on its beat, the cadence resolves to its
 *                    chord, and the old drone only plays while Music is off (state.musicOff).
 *
 * Phase 1 "Feel" (Lane S): a dig hit layers the tool in hand (state.tool.tier at the hit) on the
 * hit's own voice; a player's break weighs the time the block took (louder, lower thump when
 * heavy); a sell is pitched by its payout against the recent sells, and a session record adds a
 * flourish at the ka-ching.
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
import type { BrokenCell, GameEvents } from '../core/events';
import { layerOfRow } from '../core/field';
import { SPECIAL } from '../core/ids';
import { IDLE_AUDIO, idleMeter, idleNow } from '../render/idle';
import { Drone } from './ambient';
import { BAKED, BREAK_VARIANTS, HIT_VARIANTS, SELL_MAX, SELL_MIN, SHOWER_MAX, SHOWER_MIN, type BakedRef } from './baked';
import { BANK_RATE, SoundBank, defaultOfflineFactory, type OfflineFactory } from './bank';
import { AudioEngine, defaultContextFactory, type ContextFactory, type Voice } from './engine';
import { MuteState } from './mute';
import * as sfx from './sfx';
import * as sfxP3P from './sfx.p3p'; // [P3-P audio] recipes (hooks below the [P3-P audio] marker)
import * as sfxP3G from './sfx.p3g'; // [P3-G audio] recipes (hooks below the [P3-G audio] marker)
import * as sfxP4H from './sfx.p4h'; // [P4-H audio] hatch recipes (hooks below the [P4-H audio] marker)
import { Director } from './score/director';
import { SCORE_BANK_BYTES, ScoreRuntime, type ScoreStats } from './score/score';
import { syncCadence, syncOreNote, syncPluck } from './score/sync';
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
  /** OfflineAudioContext factory for baking (default: window.OfflineAudioContext; null = always live). */
  createOffline?: OfflineFactory | null;
  /** Idle scheduler for bakes (default: requestIdleCallback; null = bake from update()). */
  idle?: IdleScheduler | null;
}

/** requestIdleCallback-like scheduler (injectable for tests). */
export type IdleScheduler = (fn: (deadline: { didTimeout: boolean; timeRemaining(): number }) => void) => void;

function defaultIdle(): IdleScheduler | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { requestIdleCallback?: (fn: IdleRequestCallback, o?: IdleRequestOptions) => number };
  const ric = w.requestIdleCallback;
  if (typeof ric !== 'function') return null;
  const opts: IdleRequestOptions = { timeout: 400 };
  return (fn) => {
    ric.call(window, fn, opts);
  };
}

export interface AudioStats {
  available: boolean;
  running: boolean;
  voices: number;
  created: number;
  effectiveMuted: boolean;
  reason: 'platform' | 'ad' | 'hidden' | 'user' | null;
  droneLayer: number;
  /** Baked sounds ready / waiting (QA R1-11). */
  baked: number;
  bakesPending: number;
  /** Roadmap Phase 6: the score. */
  score: ScoreStats;
}

/** AudioApi plus inspection hooks (tests, debug). */
export interface AudioImpl extends AudioApi {
  readonly effectiveMuted: boolean;
  readonly engine: AudioEngine;
  readonly singing: SingingHole;
  readonly mute: MuteState;
  readonly bank: SoundBank;
  readonly score: ScoreRuntime;
  readonly director: Director;
  stats(): AudioStats;
}

/** Note scheduling: simultaneous ore notes become a quick arpeggio; backlog is capped. */
export const NOTE_SPACING = { gapS: 0.065, maxAheadS: 0.6 } as const;
/** Roadmap Phase 2: an overflow ore note (half value) plays at this fraction of its velocity. */
export const OVERFLOW_NOTE_VELOCITY = 0.5;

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
  whiff: 14,
} as const;
const GATE_COUNT = 15;
/** Roadmap Phase 8: a ride's catches climb a major triad (semitones over C5). */
const CATCH_STEPS: readonly number[] = [0, 4, 7];

const GESTURES: readonly string[] = ['pointerdown', 'touchend', 'mousedown', 'keydown', 'click'];

export function createAudio(ctx: Ctx, opts: AudioOptions = {}): AudioImpl {
  const engine = new AudioEngine(opts.createContext ?? defaultContextFactory);
  const offline = opts.createOffline !== undefined ? opts.createOffline : defaultOfflineFactory();
  const bank = new SoundBank(offline);
  /** Roadmap Phase 6: the score's drums and plucks, with their own memory cap (SCORE_BANK_BYTES). */
  const scoreBank = new SoundBank(offline, BANK_RATE, SCORE_BANK_BYTES);
  const idle: IdleScheduler | null = opts.idle !== undefined ? opts.idle : defaultIdle();
  const singing = new SingingHole();
  const mute = new MuteState();
  const drone = new Drone(engine);
  const score = new ScoreRuntime(engine, scoreBank);
  const director = new Director(ctx, score, () => engine.now());
  score.setMusic(!ctx.state.musicOff);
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
  // Baking (QA R1-11).
  let hitVariant = 0;
  let breakVariant = 0;
  let toolVariant = 0;
  let prewarmLayer = -2;
  let prewarmTool = -1;
  let idleQueued = false;
  let pumpSkip = 0;
  // Sell pitch and session record (Phase 1 "Feel"): session memory only, never saved.
  const sellMem = new sfx.SellMemory();

  function wallS(): number {
    return ctx.clock.now() / 1000;
  }

  function gate(id: number, minGapS: number): boolean {
    const now = wallS();
    if (now - gates[id] < minGapS) return false;
    gates[id] = now;
    return true;
  }

  // ---- baked sounds (QA R1-11) ---------------------------------------------------------------

  /**
   * Play baked sound `r` (one buffer source) if it is ready: returns its voice (null = silent now).
   * Not ready yet: queues the bake and returns undefined, and the caller plays the live recipe.
   */
  function baked(r: BakedRef, delayS: number, gain: number, rate: number): Voice | null | undefined {
    const b = bank.get(r.key);
    if (!b) {
      bank.request(r.key, r.spec, true);
      return undefined;
    }
    const v = engine.voice(b.bus, b.prio, engine.t0() + delayS);
    if (!v) return null;
    engine.playBuffer(v, b.buf, v.start, rate, gain);
    return v;
  }

  /**
   * Layer baked part `r` onto the playing voice `v` (the dig hit's tool layer, the break's thump).
   * True when it played; false when it is not baked yet (the bake is queued urgently and the caller
   * adds the live part to the same voice instead).
   */
  function part(v: Voice, r: BakedRef, rate: number, gain: number): boolean {
    const b = bank.get(r.key);
    if (!b) {
      bank.request(r.key, r.spec, true);
      return false;
    }
    engine.addBuffer(v, b.buf, v.start, rate, gain);
    return true;
  }

  function want(r: BakedRef, urgent = false): void {
    bank.request(r.key, r.spec, urgent);
  }

  /** The tool in hand's layer variants, at the front of the queue (on boot and after a purchase). */
  function prewarmToolLayer(family: number): void {
    prewarmTool = family;
    for (let k = sfx.TOOL_VARIANTS - 1; k >= 0; k--) want(BAKED.tool[family][k], true);
  }

  /** Queue the bakes the player is about to need: this layer's and the next layer's sounds. */
  function prewarm(layer: number): void {
    const L = layer < 0 ? 0 : layer > 6 ? 6 : layer;
    const first = prewarmLayer === -2;
    prewarmLayer = L;
    const next = L < 6 ? L + 1 : 6;
    // Most frequent first: this layer's dig sounds (hits, the tool in hand, crunch, thump), then the
    // stings, then the next layer. Urgent requests go to the front, so the last one queued leads.
    want(BAKED.thump, true);
    for (let k = BREAK_VARIANTS - 1; k >= 0; k--) want(BAKED.brk[L][0][k], true);
    prewarmToolLayer(sfx.toolFamily(ctx.state.tool.tier));
    for (let k = HIT_VARIANTS - 1; k >= 0; k--) want(BAKED.hit[L][k], true);
    if (first) {
      want(BAKED.sellRecord);
      // The discovery stings any session can hit early.
      want(BAKED.find[0]);
      want(BAKED.worm);
      want(BAKED.squelch);
      want(BAKED.overtake[0]);
      want(BAKED.overtake[1]);
      want(BAKED.cert);
      want(BAKED.stamp[0]);
      want(BAKED.egg);
      want(BAKED.purchase);
      want(BAKED.fossil[0]);
    }
    want(BAKED.room[L]);
    want(BAKED.layer[next]);
    want(BAKED.room[next]);
    for (let k = 0; k < HIT_VARIANTS; k++) want(BAKED.hit[next][k]);
    for (let k = 0; k < BREAK_VARIANTS; k++) want(BAKED.brk[next][0][k]);
    // Fault-line chains (Stone): the ticks of a short chain and its crumble.
    if (L === 2 || next === 2) {
      for (let i = 0; i < 6; i++) want(BAKED.faultTick[i]);
      for (let i = 0; i < 6; i++) want(BAKED.faultCrumble[i]);
    }
    // Crystal and frost geodes shatter (Crystal Caverns, Magma).
    if (next >= 4 && next <= 5) for (let k = 0; k < BREAK_VARIANTS; k++) want(BAKED.brk[next][1][k]);
    // Gerald's knocking starts in the Crystal Caverns; snores and the reveal follow.
    if (next >= 4) {
      want(BAKED.knock[0]);
      want(BAKED.knock[1]);
      want(BAKED.snore);
      want(BAKED.reveal);
    }
  }

  /**
   * Bakes need no AudioContext (OfflineAudioContext is not gated by autoplay), so they start from
   * boot and the first dig of the session already plays baked sounds; not while the player or the
   * platform keeps the game muted (nothing would be heard).
   */
  function bakeAllowed(): boolean {
    return bank.enabled && !mute.user && !mute.platform;
  }

  /**
   * One idle callback at a time. Roadmap Phase 6: the score's waiting notes go first (they start
   * within SCORE.lookaheadS), then its hall impulse a chunk at a time. Then bakes, the score's before
   * the effects' (a score bake was asked for by a note that just played live). Building a recipe costs
   * about what playing it live did: bake while the idle period has room, and one when the scheduler
   * timed out (a page that is never idle still gets there).
   */
  function onIdle(deadline: { didTimeout: boolean; timeRemaining(): number }): void {
    idleQueued = false;
    const t0 = idleNow();
    const room = (ms: number): boolean => !deadline.didTimeout && deadline.timeRemaining() > ms;
    const hall = score.hallPending();
    const warm = !score.warmed && score.music;
    if (warm) score.warm();
    const before = score.pendingNotes() + bank.pending + scoreBank.pending;
    score.noteWork(() => room(3));
    if (hall) score.hallWork(() => room(3));
    if (bakeAllowed()) {
      const next = (): SoundBank => (scoreBank.pending > 0 ? scoreBank : bank);
      if (deadline.didTimeout) next().pump();
      else while (scoreBank.pending + bank.pending > 0 && room(4)) next().pump();
    }
    // Perf probe (QA R3-02): idle work is outside the frame timings.
    if (hall || warm || score.pendingNotes() + bank.pending + scoreBank.pending !== before) {
      idleMeter.record(IDLE_AUDIO, idleNow() - t0);
    }
  }

  /**
   * Per frame: queue the idle work (the score's notes and hall, bakes). Without an idle scheduler the
   * frames build the score's notes (score.ts drain) and its hall here, and bake every few frames.
   */
  function pumpIdle(): void {
    const bakes = bakeAllowed() && scoreBank.pending + bank.pending > 0;
    const notes = score.pendingNotes() > 0 || score.hallPending() || (!score.warmed && score.music);
    if (!bakes && !notes) return;
    if (idle) {
      if (!idleQueued) {
        idleQueued = true;
        idle(onIdle);
      }
      return;
    }
    if (score.hallPending()) score.hallWork(() => false);
    if (!score.warmed && score.music) score.warm();
    if (bakes && ++pumpSkip >= 3) {
      pumpSkip = 0;
      (scoreBank.pending > 0 ? scoreBank : bank).pump();
    }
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
    let t = n.melodic ? slot() : engine.t0();
    if (t < 0) return;
    // Roadmap Phase 6: the Singing Hole plays along with the score (score/sync.ts).
    if (score.music) t = syncOreNote(score.conductor, n, t);
    sfx.oreNote(engine, n, t);
  }

  function playCombo(c: ComboOut): void {
    if (!engine.running || engine.isMuted() || c.notes.length === 0) return;
    const t = slot();
    if (t < 0) return;
    sfx.comboHit(engine, c, t);
  }

  function playCadence(c: CadenceOut): void {
    if (!engine.running || engine.isMuted()) return;
    const t = slot();
    if (t < 0) return;
    // Roadmap Phase 6: the cadence resolves to the root of the chord that is playing.
    if (score.music) syncCadence(score.conductor, c, t);
    sfx.cadence(engine, c, t);
  }

  /**
   * Seconds a dig break took: the block's HP (layer HP, x2 for a wall) over the tool's dig power,
   * floored at BALANCE.dig.minBreakS like the digging itself. Void depth growth is left out.
   */
  function breakSeconds(c: BrokenCell): number {
    const b = ctx.balance;
    const layer = b.layers[c.layer < 0 ? 0 : c.layer > 6 ? 6 : c.layer];
    const hp = (layer ? layer.hp : 1) * (c.wall ? b.world.wallHpMult : 1);
    const power = ctx.economy.digPower();
    const s = power > 0 ? hp / power : b.dig.minBreakS;
    return s > b.dig.minBreakS ? s : b.dig.minBreakS;
  }

  // ---- bus wiring (subscriptions only; other systems are touched inside handlers) ----------
  const bus = ctx.bus;

  bus.on('block:hit', (p) => {
    singing.activity(wallS());
    if (!gate(G.hit, 0.05)) return;
    const L = ctx.balance.layers[p.layer];
    const base = L && L.hp > 0 ? L.hp : 1;
    const li = p.layer < 0 ? 0 : p.layer > 6 ? 6 : p.layer;
    hitVariant = (hitVariant + 1) % HIT_VARIANTS;
    toolVariant = (toolVariant + 1) % sfx.TOOL_VARIANTS;
    // The tool layer follows the tool in hand at the moment of the hit (Phase 1 "Feel").
    const tier = ctx.state.tool.tier;
    const rate = sfx.digHitRate(p.hp / base, p.progress) * sfx.jitter(engine, 0.06);
    const v = baked(BAKED.hit[li][hitVariant], 0, 1, rate);
    if (v === undefined) {
      sfx.digHit(engine, p.layer, p.hp / base, p.progress, true, tier, toolVariant);
      return;
    }
    if (!v) return;
    const fam = sfx.toolFamily(tier);
    const toolRate = sfx.toolRate(tier) * sfx.jitter(engine, 0.04);
    if (!part(v, BAKED.tool[fam][toolVariant], toolRate, 1)) sfx.toolLayer(engine, v, fam, v.start, toolRate, toolVariant);
  });

  bus.on('block:broken', (c) => {
    if (c.cause === 'debug' || c.cause === 'wendy') return;
    singing.activity(wallS());
    if (!gate(G.brk, 0.035)) return;
    // A player's break weighs what it took to dig (Phase 1 "Feel"); chain, blast and pet breaks
    // keep their own volumes at the middle weight.
    const dig = c.cause === 'dig';
    const w = dig ? sfx.breakWeight(breakSeconds(c)) : sfx.BREAK_WEIGHT.mid;
    let vol = dig ? sfx.breakVolume(w) : c.cause === 'pet' ? 0.6 : c.cause === 'chain' ? 0.45 : 0.35;
    if (c.special === SPECIAL.Pot || c.special === SPECIAL.Worm) vol *= 0.6;
    const li = c.layer < 0 ? 0 : c.layer > 6 ? 6 : c.layer;
    breakVariant = (breakVariant + 1) % BREAK_VARIANTS;
    const r = BAKED.brk[li][sfx.breakShatters(c.special) ? 1 : 0][breakVariant];
    const j = sfx.jitter(engine, 0.08);
    const v = baked(r, 0, vol, j);
    if (v === undefined) {
      sfx.blockBreak(engine, c.layer, c.special, vol, true, w);
      return;
    }
    if (!v) return;
    // The thump rides on the crunch's voice (the voice gain is the volume); its own gain is the weight.
    const tg = dig ? sfx.thumpGain(w) : 1;
    const tr = sfx.thumpRate(w) * j;
    if (!part(v, BAKED.thump, tr, tg)) sfx.breakThump(engine, v, v.start, tg, tr);
  });

  bus.on('ore:collected', (p) => {
    singing.ore(p.rarity, p.layer, p.mutation, p.goldRush, wallS(), ctx.clock.gameS, noteOut);
    // Roadmap Phase 2: overflow ore (half value) sings at half velocity, with no sparkle on top.
    if (p.overflow) {
      noteOut.velocity *= OVERFLOW_NOTE_VELOCITY;
      noteOut.sparkle = 0;
    }
    playOreNote(noteOut);
  });

  bus.on('ore:lost', () => singing.oreLost(wallS(), ctx.clock.gameS));

  bus.on('combo', (p) => {
    singing.combo(p.step, wallS(), ctx.clock.gameS, comboOut);
    playCombo(comboOut);
  });

  bus.on('backpack:full', () => {
    if (gate(G.full, 1.5) && baked(BAKED.backpackFull, 0, 1, 1) === undefined) sfx.backpackFull(engine);
  });

  bus.on('sell', (p) => {
    // The payout sets the pitch against the player's recent sells; a session record adds a
    // flourish that lands with the ka-ching (Phase 1 "Feel"). Baked sells pitch by playback rate.
    const semis = sellMem.note(p.amount);
    const rate = Math.pow(2, semis / 12);
    const n = Math.round(p.count);
    const i = (n < SELL_MIN ? SELL_MIN : n > SELL_MAX ? SELL_MAX : n) - SELL_MIN;
    if (baked(BAKED.sell[i], 0, 1, rate) === undefined) sfx.sell(engine, p.count, semis);
    if (!sellMem.record) return;
    score.duck(0.5, 1.6);
    const at = sfx.SELL_KACHING_S / rate;
    if (baked(BAKED.sellRecord, at, 1, rate) === undefined) sfx.sellRecord(engine, at, semis);
  });

  bus.on('coins:changed', (p) => {
    if (!(p.delta > 0)) return;
    const s = p.source;
    if (s === 'sell' || s === 'pot' || s === 'chest' || s === 'spend') return;
    if (gate(G.coins, 0.12) && baked(BAKED.coinsGained, 0, 1, 1) === undefined) sfx.coinsGained(engine);
  });

  bus.on('purchase', () => {
    if (baked(BAKED.purchase, 0, 1, 1) === undefined) sfx.purchase(engine);
  });

  // Hatching sounds follow the hatch overlay's timeline: see [P4-H audio] below.

  bus.on('egg:found', () => {
    if (baked(BAKED.egg, 0, 1, 1) === undefined) sfx.eggFound(engine);
  });

  bus.on('rumble:start', (p) => {
    engine.fade(rumbleV, rumbleSerial, 0.1);
    rumbleV = sfx.rumble(engine, p.warnS);
    rumbleSerial = rumbleV ? rumbleV.serial : 0;
  });

  bus.on('rumble:escaped', () => {
    engine.fade(rumbleV, rumbleSerial, 0.15);
    rumbleV = null;
    if (baked(BAKED.nearMiss, 0, 1, 1) === undefined) sfx.nearMiss(engine);
  });

  bus.on('cavein', (p) => {
    engine.fade(rumbleV, rumbleSerial, 0.05);
    rumbleV = null;
    sfx.caveIn(engine, p.guard);
  });

  function eventSting(kind: 'goldRush' | 'crystalRain' | 'wormMigration'): void {
    if (!gate(G.event, 1)) return;
    const i = kind === 'goldRush' ? 0 : kind === 'crystalRain' ? 1 : 2;
    if (baked(BAKED.event[i], 0, 1, 1) === undefined) sfx.eventSting(engine, kind);
  }

  // The Worm Migration sting goes with her banner, when her pass starts (QA R3-05).
  bus.on('event:start', (p) => {
    // Roadmap Phase 3: the Mother Lode race has its own sound (lane P, 'lode:spawned').
    if (p.kind !== 'wormMigration' && p.kind !== 'motherLode') eventSting(p.kind);
  });

  bus.on('layer:entered', (p) => {
    if (p.first && gate(G.layer, 0.5)) {
      const li = p.layer < 0 ? 0 : p.layer > 6 ? 6 : p.layer;
      if (baked(BAKED.layer[li], 0, 1, 1) === undefined) sfx.layerSting(engine, p.layer);
    }
  });

  bus.on('room:discovered', (p) => {
    const layer = layerOfRow(p.y);
    if (baked(BAKED.room[layer], 0, 1, 1) === undefined) sfx.roomSting(engine, layer);
  });

  /** Coin shower (chest, pot): baked by note count; the count follows sfx.coinShower's rule. */
  function shower(coins: number, crack: boolean): void {
    const n = Math.round(4 + Math.log2((coins > 0 ? coins : 0) + 1));
    const i = (n < SHOWER_MIN ? SHOWER_MIN : n > SHOWER_MAX ? SHOWER_MAX : n) - SHOWER_MIN;
    if (baked(BAKED.shower[crack ? 1 : 0][i], 0, 1, 1) === undefined) sfx.coinShower(engine, coins, crack);
  }

  bus.on('room:chest', (p) => {
    if (p.coins > 0) shower(p.coins, false);
  });

  bus.on('find:found', (p) => {
    if (baked(BAKED.find[p.duplicate ? 1 : 0], 0, 1, 1) === undefined) sfx.findChime(engine, p.duplicate);
  });

  bus.on('fossil:found', () => {
    const v = baked(BAKED.fossil[0], 0, 1, 1);
    fossilV = v === undefined ? sfx.fossil(engine, false) : v;
    fossilSerial = fossilV ? fossilV.serial : 0;
  });

  bus.on('fossil:setComplete', () => {
    engine.fade(fossilV, fossilSerial, 0.08);
    fossilV = null;
    if (baked(BAKED.fossil[1], 0, 1, 1) === undefined) sfx.fossil(engine, true);
  });

  bus.on('certificate', () => {
    if (baked(BAKED.cert, 0, 1, 1) === undefined) sfx.certificate(engine);
    if (baked(BAKED.stamp[0], 0.95, 1, 1) === undefined) sfx.stamp(engine, 0.95, null);
  });

  bus.on('grade:stamped', (p) => {
    // The UI stamp ring lands ~0.3 s into its 0.5 s thump (src/ui/styles.ts dh-thump).
    const g = p.grade;
    const r = BAKED.stamp[g === 'S' ? 1 : g === 'A' ? 2 : g === 'D' ? 3 : 0];
    if (baked(r, 0.3, 1, 1) === undefined) sfx.stamp(engine, 0.3, g);
  });

  bus.on('gas:fuse', (p) => {
    fuseV = sfx.gasFuse(engine, p.fuseS);
    fuseSerial = fuseV ? fuseV.serial : 0;
  });

  bus.on('gas:blast', () => {
    engine.fade(fuseV, fuseSerial, 0.04);
    fuseV = null;
    if (gate(G.poof, 0.08) && baked(BAKED.gasPoof, 0, 1, 1) === undefined) sfx.gasPoof(engine);
  });

  bus.on('fault:chain', (p) => {
    const n = Math.round(p.cells);
    const i = (n < 1 ? 1 : n > 12 ? 12 : n) - 1;
    if (baked(BAKED.faultCrumble[i], 0, 1, 1) === undefined) sfx.faultCrumble(engine, p.cells);
  });

  bus.on('fault:ripple', (p) => {
    if (!gate(G.ripple, 0.025)) return;
    const i = p.index < 0 ? 0 : p.index > 9 ? 9 : p.index | 0;
    if (baked(BAKED.faultTick[i], 0, 1, 1) === undefined) sfx.faultTick(engine, p.index);
  });

  bus.on('worm:boost', () => {
    if (baked(BAKED.worm, 0, 1, 1) === undefined) sfx.wormBoost(engine);
  });

  bus.on('pot:burst', (p) => {
    shower(p.coins, true);
  });

  // Roadmap Phase 8: Ride Catch. Each catch of a ride climbs a major triad from C5 (slot 0, 1, 2),
  // moved onto the chord the score is playing, so the plucks sit in its key.
  bus.on('catch:caught', (p) => {
    if (!engine.running || engine.isMuted()) return;
    let midi = 72 + CATCH_STEPS[p.slot % CATCH_STEPS.length];
    if (score.music) midi = syncPluck(score.conductor, midi, engine.t0());
    sfx.catchPluck(engine, midi, p.perfect);
  });
  bus.on('catch:whiff', () => {
    if (engine.running && !engine.isMuted() && gate(G.whiff, 0.2)) sfx.catchWhiff(engine);
  });

  // Roadmap Phase 7: Dig Fever (rare events: synthesised on the spot, not baked).
  bus.on('fever:ready', () => {
    sfx.feverReady(engine);
  });
  bus.on('fever:start', () => {
    sfx.feverStart(engine);
  });

  bus.on('heat:full', () => {
    if (baked(BAKED.heatFull, 0, 1, 1) === undefined) sfx.heatFull(engine);
  });

  bus.on('heat:cooled', (p) => {
    if (p.by === 'frost' && baked(BAKED.frostCool, 0, 1, 1) === undefined) sfx.frostCool(engine);
  });

  bus.on('phase:blocked', () => {
    if (gate(G.phase, 0.4) && baked(BAKED.phaseBonk, 0, 1, 1) === undefined) sfx.phaseBonk(engine);
  });

  bus.on('void:float', () => {
    if (gate(G.float, 0.35) && baked(BAKED.voidFloat, 0, 1, 1) === undefined) sfx.voidFloat(engine);
  });

  bus.on('wendy:start', (p) => {
    eventSting('wormMigration');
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
    if (!gate(G.snore, 1.5)) return;
    // The recipe's levels scale linearly with strength (clamped like sfx.geraldSnore).
    const s = Number.isFinite(p.strength) ? Math.min(1, Math.max(0.15, p.strength)) : 0.5;
    if (baked(BAKED.snore, 0, s, 1) === undefined) sfx.geraldSnore(engine, p.strength);
  });

  bus.on('gerald:knock', (p) => {
    if (!gate(G.knock, 0.12)) return;
    const s = Number.isFinite(p.strength) ? Math.min(1, Math.max(0.1, p.strength)) : 0.5;
    if (baked(BAKED.knock[p.synced ? 1 : 0], 0, s, 1) === undefined) sfx.geraldKnock(engine, p.strength, p.synced);
  });

  bus.on('gerald:seen', () => {
    if (baked(BAKED.reveal, 0, 1, 1) === undefined) sfx.geraldReveal(engine);
  });

  bus.on('lift:called', () => {
    if (baked(BAKED.liftClank, 0, 1, 1) === undefined) sfx.liftClank(engine);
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
    const surface = p.where === 'surface';
    if (baked(BAKED.liftDing[surface ? 1 : 0], 0, 1, 1) === undefined) sfx.liftDing(engine, surface);
  });

  bus.on('ui:panel', (p) => {
    // Hatch, cave-in, find and certificate panels have their own sounds.
    if (p.panel !== 'hub' && p.panel !== 'rebirth' && p.panel !== 'museumCard') return;
    if (gate(G.ui, 0.06) && baked(BAKED.uiClick[p.open ? 1 : 0], 0, 1, 1) === undefined) sfx.uiClick(engine, p.open);
  });

  bus.on('inspector:say', () => {
    // Underground he talks over the walkie-talkie (SPEC §11.1); at the surface he is right there.
    const pl = ctx.player;
    if (pl && !pl.atSurface && baked(BAKED.squelch, 0, 1, 1) === undefined) sfx.walkieSquelch(engine);
  });

  bus.on('rival:overtake', (p) => {
    if (gate(G.overtake, 1) && baked(BAKED.overtake[p.byPlayer ? 1 : 0], 0, 1, 1) === undefined) sfx.overtake(engine, p.byPlayer);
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

  // ---- Roadmap Phase 3: each lane adds its bus hooks below its own marker (Edit only) ----
  // [P3-O audio]
  // Work Orders (lane O): a light chime when an order is done (at most one a second), and the
  // rubber stamp when one is claimed (the S flourish when it inks a new Museum stamp). The coins
  // play their own sound through 'coins:changed' (source 'order').
  let orderDoneAt = -1e9;
  bus.on('order:done', () => {
    const now = wallS();
    if (now - orderDoneAt < 1) return;
    orderDoneAt = now;
    if (baked(BAKED.find[1], 0, 1, 1) === undefined) sfx.findChime(engine, true);
  });
  bus.on('order:claimed', (p) => {
    if (baked(BAKED.stamp[p.stampNew ? 1 : 2], 0, 1, 1) === undefined) sfx.stamp(engine, 0, p.stampNew ? 'S' : 'A');
  });
  // [P3-P audio]
  // Lane P (src/audio/sfx.p3p.ts): temple chimes in the Crystal key (a held dig is one strike,
  // temple.ts), the temple opening, the Mother Lode's sting, win and loss, merges and snacks.
  bus.on('temple:chime', (p) => {
    singing.activity(wallS());
    sfxP3P.templeChime(engine, p.note, p.ok);
  });
  bus.on('temple:solved', () => {
    sfxP3P.templeSolved(engine);
  });
  bus.on('lode:spawned', () => {
    sfxP3P.lodeSpawned(engine);
  });
  bus.on('lode:ended', (p) => {
    sfxP3P.lodeEnded(engine, p.byPlayer);
  });
  bus.on('pet:merged', (p) => {
    sfxP3P.petMerged(engine, p.stars);
  });
  bus.on('snack:found', () => {
    sfxP3P.snackFound(engine);
  });
  // [P3-G audio]
  // Lane G (src/audio/sfx.p3g.ts): the Gerald finale. Munches, snorts, the roll-over and THE ROAR;
  // the ore rain is a coin shower, each catch a coin chime (at most one per 70 ms), the keepsake
  // card the reward sparkle. His snore on each breath plays through 'gerald:snore' as ever.
  let finaleCatchAt = -1e9;
  bus.on('finale:beat', (p) => {
    switch (p.beat) {
      case 'feed':
        sfxP3G.finaleMunch(engine);
        break;
      case 'tickle':
        sfxP3G.finaleSnort(engine, p.step);
        break;
      case 'roll':
        sfxP3G.finaleRoll(engine);
        break;
      case 'roar':
        sfxP3G.finaleRoar(engine);
        break;
      case 'rainStart':
        shower(5000, false);
        break;
      case 'catch': {
        const now = wallS();
        if (now - finaleCatchAt < 0.07) break;
        finaleCatchAt = now;
        sfx.coinsGained(engine);
        break;
      }
      case 'reward':
        sfx.reward(engine);
        break;
      default:
        break;
    }
  });
  // [P3-V audio]
  // [P4-H audio]
  // Lane H (src/audio/sfx.p4h.ts): the hatch plays on the overlay's own timeline (CUT_CORNERS #8):
  // taps as the egg settles, one rising note per rarity build-up step, the crack, and at the reveal
  // the burst with the fanfare, so a skip never shows the pet before its sound.
  bus.on('hatch:stage', (p) => {
    if (p.phase === 'egg') sfxP4H.eggWobble(engine);
    else if (p.phase === 'step') sfxP4H.rarityStep(engine, p.step);
    else if (p.phase === 'crack') sfxP4H.shellCrack(engine);
  });
  bus.on('hatch:reveal', (p) => {
    sfxP4H.shellBurst(engine);
    sfx.hatchFanfare(engine, p.rarity, 0);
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
    bank,
    score,
    director,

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
      score.ensure();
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

    get musicOn(): boolean {
      return !ctx.state.musicOff;
    },

    setMusic(on: boolean): void {
      const off = !on;
      const s = ctx.state;
      const changed = s.musicOff !== off;
      s.musicOff = off;
      score.setMusic(on);
      if (changed) ctx.bus.emit('save:request', { reason: 'music' });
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
      // Roadmap Phase 6: the score (a load or a rebirth may have replaced state.musicOff).
      if (score.music === !!ctx.state.musicOff) score.setMusic(!ctx.state.musicOff);
      director.update(dt);
      score.update();
      drone.update(dt, droneLayer(), !score.music);
      // Bakes: queue the sounds of the player's layer (and the next) and the tool in hand's layer
      // (a purchase changes it), start them from idle time.
      if (bakeAllowed()) {
        const p = ctx.player;
        const layer = p && p.y > 0 ? layerOfRow(p.y) : 0;
        if (layer !== prewarmLayer) prewarm(layer);
        const fam = sfx.toolFamily(ctx.state.tool.tier);
        if (fam !== prewarmTool) prewarmToolLayer(fam);
      }
      pumpIdle();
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
        baked: bank.ready,
        bakesPending: bank.pending,
        score: score.stats(),
      };
    },
  };

  return api;
}
