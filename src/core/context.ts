/**
 * The context every system receives (lead-owned). Systems are created in main.ts with
 * `createX(ctx)`; a factory must NOT call other systems (they may not exist yet). Cross-system
 * calls happen from `init()` onwards. All fields are filled before any init() runs.
 */
import type { Balance } from '../config/balance';
import type {
  AdsApi,
  AudioApi,
  CharactersApi,
  EconomyApi,
  EventsApi,
  FeverApi,
  CatchApi,
  GameplayApi,
  HazardApi,
  InputApi,
  InspectorApi,
  MechanicsApi,
  MuseumApi,
  OnlineApi,
  OrdersApi,
  PetsApi,
  Platform,
  PlayerApi,
  RenderApi,
  RivalsApi,
  SaveApi,
  UiApi,
  WorldApi,
} from './contracts';
import type { EventBus } from './events';
import type { Rng } from './rng';
import type { GameState } from './state';
import type { Clock } from './time';

export interface Ctx {
  /** Replaced wholesale on load/rebirth reset: always read ctx.state, never cache it. */
  state: GameState;
  readonly bus: EventBus;
  readonly clock: Clock;
  readonly balance: Balance;
  /** Non-world-stable gameplay rolls (mutations, pet hatches, rumble). */
  readonly rng: Rng;
  readonly flags: {
    /** window.__dh hooks enabled (environment !== 'crazygames'). */
    debug: boolean;
    /** ?capture=1 hero shot. */
    capture: boolean;
    /** True while the simulation is paused (ads, full panels). */
    paused: boolean;
  };

  world: WorldApi;
  render: RenderApi;
  player: PlayerApi;
  input: InputApi;
  mechanics: MechanicsApi;
  hazard: HazardApi;
  economy: EconomyApi;
  pets: PetsApi;
  save: SaveApi;
  platform: Platform;
  ads: AdsApi;
  gameplay: GameplayApi;
  rivals: RivalsApi;
  events: EventsApi;
  inspector: InspectorApi;
  characters: CharactersApi;
  museum: MuseumApi;
  /** Roadmap Phase 3 (lane O). */
  orders: OrdersApi;
  /** Roadmap Phase 5 (lane W): the World server client (off unless a server URL is configured). */
  online: OnlineApi;
  /** Roadmap Phase 7: Dig Fever. */
  fever: FeverApi;
  /** Roadmap Phase 8: Ride Catch. */
  rideCatch: CatchApi;
  ui: UiApi;
  audio: AudioApi;
}
