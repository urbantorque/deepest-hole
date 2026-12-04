/**
 * Game composition (lead-owned, SPEC §0.2 Phase 2): builds Ctx and every system in the order
 * ARCHITECTURE.md §3 fixes, without touching the DOM. src/main.ts adds the browser shell (canvas,
 * loop, visibility, debug hooks); tests/integration.test.ts boots the same composition in Node with
 * DOM-bound systems (render, ui, audio, input) replaced by fakes.
 */
import { BALANCE } from './config/balance';
import type { Ctx } from './core/context';
import type { Platform } from './core/contracts';
import { EventBus } from './core/events';
import { Rng } from './core/rng';
import { createInitialState } from './core/state';
import { createSave } from './core/save';
import { createAds, type AdsImpl } from './platform/ads';
import { createGameplay, type GameplayImpl } from './platform/gameplay';
import { createWorld } from './world/world';
import { createRender } from './render/renderer';
import { createPlayer } from './player/controller';
import { createHazard } from './player/hazard';
import { createInput } from './input/input';
import { createMechanics } from './mechanics/mechanics';
import { createEconomy } from './economy/economy';
import { createPets } from './pets/pets';
import { createRivals } from './rivals/rivals';
import { createEvents } from './events/events';
import { createInspector } from './characters/inspector';
import { createCharacters } from './characters/characters';
import { createMuseum } from './museum/museum';
import { createOrders } from './orders/orders';
import { createFever } from './fever/fever';
import { createRideCatch } from './catch/catch';
import { createOnline } from './online/online';
import { createUi } from './ui/ui';
import { createAudio } from './audio/audio';

/** A clock the fixed step can advance (GameClock in the browser, TestClock in tests). */
export interface SteppingClock {
  now(): number;
  readonly gameS: number;
  sessionS(): number;
  advance(dtS: number): void;
}

export interface GameOptions {
  platform: Platform;
  clock: SteppingClock;
  /** ?capture=1: throwaway state, no save reads/writes. */
  capture?: boolean;
  /** window.__dh hooks allowed (environment !== 'crazygames'). */
  debug?: boolean;
  rngSeed?: number;
  /** Replace DOM-bound systems (tests). Each factory receives the Ctx being built. */
  overrides?: Partial<{ [K in 'render' | 'ui' | 'audio' | 'input' | 'characters']: (ctx: Ctx) => Ctx[K] }>;
}

export interface Game {
  ctx: Ctx;
  /** The concrete ads manager (ctx.ads), for the session shell and tests. */
  ads: AdsImpl;
  /** The concrete gameplay gate (ctx.gameplay). */
  gameplay: GameplayImpl;
  /** One fixed simulation step (skipped while paused). */
  step(dt: number): void;
  /** Wall ms the loaded save was last seen (now for a fresh game). */
  lastSeen: number;
  loaded: boolean;
  /**
   * Offline earnings + rivals catching up (SPEC §7, §17: offline = clamp(now - lastSeen, 0, cap)).
   * Returns the payload to emit as 'offline:earnings', or null when there is nothing to show.
   */
  computeOffline(): { coins: number; awayS: number; cappedS: number; passedBy: string[] } | null;
}

export function createGame(opts: GameOptions): Game {
  const { platform, clock } = opts;
  const bus = new EventBus();
  const ctx = {
    state: createInitialState(clock.now()),
    bus,
    clock,
    balance: BALANCE,
    rng: new Rng(opts.rngSeed ?? ((clock.now() & 0x7fffffff) ^ 0x51ed)),
    flags: { debug: !!opts.debug, capture: !!opts.capture, paused: false },
    platform,
  } as unknown as Ctx;

  ctx.save = opts.capture ? { load: () => null, save() {}, lastBytes: 0, update() {} } : createSave(ctx);
  const loadedState = ctx.save.load();
  const lastSeen = loadedState ? loadedState.lastSeen : clock.now();
  if (loadedState) ctx.state = loadedState;

  const o = opts.overrides ?? {};
  const gameplay = createGameplay(ctx);
  ctx.gameplay = gameplay;
  const ads = createAds(ctx);
  ctx.ads = ads;
  ctx.world = createWorld(ctx);
  ctx.render = o.render ? o.render(ctx) : createRender(ctx);
  ctx.input = o.input ? o.input(ctx) : createInput(ctx);
  ctx.economy = createEconomy(ctx);
  ctx.pets = createPets(ctx);
  ctx.mechanics = createMechanics(ctx);
  // Roadmap Phase 7: Dig Fever (reads the player, mechanics, pets and input from update() on).
  ctx.fever = createFever(ctx);
  ctx.hazard = createHazard(ctx);
  ctx.player = createPlayer(ctx);
  // Roadmap Phase 8: Ride Catch (reads the lift, input, economy and the ride's Skip hold from update() on).
  ctx.rideCatch = createRideCatch(ctx);
  ctx.rivals = createRivals(ctx);
  ctx.events = createEvents(ctx);
  ctx.inspector = createInspector(ctx);
  ctx.characters = o.characters ? o.characters(ctx) : createCharacters(ctx);
  ctx.museum = createMuseum(ctx);
  ctx.orders = createOrders(ctx);
  // Roadmap Phase 5 (lane W): the World server client. Off (no requests at all) unless a URL is set.
  ctx.online = createOnline(ctx);
  ctx.audio = o.audio ? o.audio(ctx) : createAudio(ctx);
  ctx.ui = o.ui ? o.ui(ctx) : createUi(ctx);

  return {
    ctx,
    ads,
    gameplay,
    lastSeen,
    loaded: !!loadedState,
    step(dt: number): void {
      if (ctx.flags.paused) return;
      clock.advance(dt);
      ctx.state.playTimeS += dt;
      if (ctx.state.sessionCount <= 1) ctx.state.firstSessionPlayS += dt;
      ctx.input.update();
      ctx.events.update(dt);
      ctx.player.update(dt);
      ctx.mechanics.update(dt);
      ctx.fever.update(dt);
      ctx.rideCatch.update(dt);
      ctx.pets.update(dt);
      ctx.economy.update(dt);
      ctx.hazard.update(dt);
      ctx.rivals.update(dt);
      ctx.inspector.update(dt);
      ctx.museum.update(dt);
      ctx.orders.update(dt);
      ctx.online.update(dt);
      ctx.save.update(dt);
    },
    computeOffline() {
      if (!loadedState) return null;
      const awayS = Math.max(0, (clock.now() - lastSeen) / 1000);
      const cappedS = Math.min(awayS, ctx.economy.offlineCapS());
      const passedBy = awayS > 0 ? ctx.rivals.advanceOffline(awayS) : [];
      if (awayS < BALANCE.offline.minAwayS) return null;
      const coins = Math.floor(ctx.economy.offlineEarnings(cappedS));
      if (coins <= 0 && passedBy.length === 0) return null;
      return { coins, awayS, cappedS, passedBy };
    },
  };
}
