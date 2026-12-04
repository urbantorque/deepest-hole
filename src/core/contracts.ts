/**
 * System contracts (lead-owned). Every lane implements its interfaces here and talks to other
 * lanes ONLY through these (and the event bus in events.ts). See ARCHITECTURE.md.
 * Changing anything here = write the request to CONTRACT_CHANGES.md; the lead applies it.
 */
import type * as THREE from 'three';
import type { GameState, PetInstance } from './state';
import type {
  AbilityId,
  BreakCause,
  EggKind,
  EventKind,
  Grade,
  LayerId,
  MutationId,
  PanelId,
  RarityId,
  RewardedPlacement,
  SpecialId,
  UpgradeKind,
} from './ids';

// =====================================================================================
// Lane A: world (src/world)
// =====================================================================================

/** Full description of one cell. Filled into a caller-owned object (zero alloc). */
export interface CellInfo {
  x: number;
  y: number;
  /** Solid right now (generation, minus dug cells, rooms' air, Gerald's cavern). */
  solid: boolean;
  layer: LayerId;
  /** Effective HP (layer hp x wall mult x Void growth). 0 for air. */
  hp: number;
  /** Field wall/edge column (2x HP, more ore). */
  wall: boolean;
  /** Inside the player's diggable area (lane + both walls, y >= 0). */
  diggable: boolean;
  special: SpecialId;
  /** Ore rarity 0..6, or -1. Crystal specials always carry ore. */
  ore: number;
  /** 0..3 for Crystal specials, else -1. */
  crystalColor: number;
  /** Fault line id for Fault specials, else -1. */
  faultId: number;
  /** Weird Find index 0..39 for Find specials, else -1. */
  findId: number;
  fossilSet: number;
  fossilPiece: number;
  /** Room index (ROOM_IDS) for cells inside a room footprint (shell, air, chest), else -1. */
  roomId: number;
  /** 0..1 per-block colour variation. */
  tint: number;
}

export function emptyCell(): CellInfo {
  return {
    x: 0, y: 0, solid: false, layer: 0, hp: 0, wall: false, diggable: false, special: 0, ore: -1,
    crystalColor: -1, faultId: -1, findId: -1, fossilSet: -1, fossilPiece: -1, roomId: -1, tint: 0,
  };
}

export interface RoomPlacement {
  roomId: number;
  /** Top-left cell of the 7x5 footprint. */
  x0: number;
  y0: number;
  w: number;
  h: number;
}

export interface FindPlacement {
  findId: number;
  x: number;
  y: number;
}

export interface WorldApi {
  readonly seed: number;
  readonly fieldNumber: number;
  /** Fill `out` with cell (x, y) as it is now (generation + dug + oreTaken). Zero-alloc. */
  getCell(x: number, y: number, out: CellInfo): CellInfo;
  /** Fast solidity test. y < 0 is air (sky/surface). Outside the field: solid. */
  isSolid(x: number, y: number): boolean;
  /** Effective HP of the cell (0 if air). */
  hpAt(x: number, y: number): number;
  /**
   * Break a solid cell INSIDE the diggable area: marks it dug and emits 'block:broken' with the
   * pre-break snapshot. Returns false (and does nothing) for air, out-of-area or bedrock cells.
   * Every clearing effect (chains, blasts, pets, Wendy) goes through this, so clamping is central.
   * It does NOT check phasing (callers that care ask mechanics.isPhased first).
   */
  breakCell(x: number, y: number, cause: BreakCause): boolean;
  /** Pull ore out of a solid cell without breaking it (Void drift, Magnet). Returns rarity or -1. Emits 'ore:pulled'. */
  pullOre(x: number, y: number, cause: 'void' | 'magnet'): number;
  /**
   * Roadmap Phase 3 (lane P): place the Mother Lode geode (SPECIAL.MotherLode) at a solid wall cell,
   * or clear it (null; the cell reads as generated again). Emits 'cell:changed' for each cell touched.
   */
  setLode(cell: { x: number; y: number } | null): void;
  lodeCell(): { x: number; y: number } | null;
  /** Cells of a fault line as flat [x0, y0, x1, y1, ...] into `out` (cleared first). Returns cell count. */
  faultLineCells(faultId: number, out: number[]): number;
  /**
   * Nearest solid cell within `radius` (Euclidean, in cells) of (x, y) matching `filter`, restricted
   * to the diggable area. Writes into out and returns true, or false if none.
   *  - 'rarePlus': Rare+ ore, a Find, a FossilPiece or a FossilEgg (Sniffer, dark glints)
   *  - 'ore': any ore
   *  - 'crystal': Crystal special
   */
  findNearest(x: number, y: number, radius: number, filter: 'rarePlus' | 'ore' | 'crystal', out: { x: number; y: number }): boolean;
  /** Room footprints for this field (deterministic). */
  rooms(): readonly RoomPlacement[];
  /** Weird Find positions for this field (deterministic, all reachable). */
  finds(): readonly FindPlacement[];
  /** Fossil piece positions [set][piece] -> cell. */
  fossilCells(): readonly { set: number; piece: number; x: number; y: number }[];
  /** Fossil egg positions. */
  fossilEggCells(): readonly { x: number; y: number }[];
  /** Pickups (Wendy's castings). Stored in state.pickups. */
  addPickup(x: number, y: number, rarity: RarityId): void;
  /** Remove and return the pickup rarity at (x, y), or -1. */
  takePickup(x: number, y: number): number;
  /** Switch to a new field (rebirth) or reload after state replacement. Emits 'world:reset'. */
  reset(fieldNumber: number): void;
}

// =====================================================================================
// Lane A: render (src/render)
// =====================================================================================

export interface ParticlesApi {
  /** Debris in a block's colour. World coords (cell centre = x+0.5, -(y+0.5)). */
  burst(wx: number, wy: number, color: number, count: number, speed?: number): void;
  sparkle(wx: number, wy: number, color: number, count?: number): void;
  /** Gold/crystal particles drifting across the view (events). */
  ambient(kind: 'gold' | 'crystal' | 'dust' | 'none'): void;
  poof(wx: number, wy: number): void;
  trail(wx: number, wy: number, color: number): void;
}

export interface RenderApi {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly particles: ParticlesApi;
  /** Current lamp centre (world units) and radius in cells, updated each frame. */
  readonly lamp: { x: number; y: number; radius: number };
  init(canvas: HTMLCanvasElement): void;
  render(alpha: number, frameMs: number): void;
  resize(): void;
  /** Project world (wx, wy, wz=0.5) to CSS px relative to the canvas. Returns false if behind/off-screen. */
  worldToScreen(wx: number, wy: number, out: { x: number; y: number }): boolean;
  /** Cell under a CSS-pixel point on the cut plane. */
  screenToCell(px: number, py: number, out: { x: number; y: number }): void;
  shake(amount: number, durationS: number): void;
  /** Temporarily pan the camera to look at a world point (Wendy, rooms). */
  focus(wx: number, wy: number, holdS: number, zoom?: number): void;
  /** Like focus(), but the camera jumps there at once (cinematic cuts). */
  cut(wx: number, wy: number, holdS: number, zoom?: number): void;
  /** Heat shimmer 0..1, red rumble vignette 0..1, event tint. */
  setScreenFx(fx: { heat?: number; rumble?: number; tint?: 'none' | 'gold' | 'crystal' }): void;
  setCaptureMode(on: boolean): void;
  /**
   * Roadmap Phase 4 (lead): an opaque UI sheet covers `right` CSS px of the screen's right edge
   * (0 = none). The camera's view shifts (eased) so the scene centres in the uncovered part;
   * worldToScreen and screenToCell follow it.
   */
  setViewInset(right: number): void;
  /**
   * Roadmap Phase 4 (lane H): a portrait of a pet species rendered from its 3D model (a data URL,
   * square), or null until ready (render emits 'portraits:ready') or without WebGL.
   */
  petPortrait(species: number): string | null;
  /** Roadmap Phase 4 (lane H): a portrait of a Weird Find's 3D model (data URL), or null. */
  findPortrait(findId: number): string | null;
  /** A vertex-colour Lambert material that also darkens outside the lamp radius (characters, props). */
  createLitMaterial(opts?: { emissive?: number; transparent?: boolean }): THREE.Material;
  /**
   * lowPower (Roadmap Phase 6): the frame-time guard dropped the resolution (a slow device); the
   * score then plays its lighter mix. Optional so stand-ins may leave it out (= false).
   */
  stats(): { drawCalls: number; triangles: number; dpr: number; chunks: number; lowPower?: boolean };
  /**
   * Split of the last render() call in ms (QA R2-16, Lane A render): jsMs = scene-update JS (chunk
   * jobs, contents, particles, camera, lights), drawMs = the three.js WebGLRenderer.render call.
   * Overwritten every frame (read it, don't keep it). Optional: fakes may leave it out.
   * QA R3-02 (optional parts of jsMs): chunksMs = chunk window + this frame's chunk job,
   * contentsMs = instanced contents refresh, particlesMs = particle update.
   */
  readonly frameTimings?: {
    readonly jsMs: number;
    readonly drawMs: number;
    readonly chunksMs?: number;
    readonly contentsMs?: number;
    readonly particlesMs?: number;
  };
}

// =====================================================================================
// Lane B: player, input, mechanics, hazard (src/player, src/input, src/mechanics)
// =====================================================================================

export type PlayerMode = 'idle' | 'walk' | 'dig' | 'fall' | 'float' | 'lift' | 'autoWalk' | 'frozen';

export interface LiftView {
  state: 'none' | 'up' | 'down';
  /** 0..1 progress of the current ride. */
  t: number;
  durationS: number;
  /** World-space y of the cage (for render). */
  cageY: number;
  /** Seconds left on the current ride. */
  remainingS: number;
}

/** One remembered partially-dug cell (PlayerApi.damaged). */
export interface DamagedCellView {
  x: number;
  y: number;
  /** Damage 0..1. */
  progress: number;
}

export interface PlayerApi {
  /** Current cell. */
  readonly x: number;
  readonly y: number;
  /** Interpolated world-space centre for rendering (updated by interpolate()). */
  readonly renderX: number;
  readonly renderY: number;
  readonly facing: -1 | 1;
  readonly mode: PlayerMode;
  readonly atSurface: boolean;
  /** Cell being dug and its progress 0..1, or null. */
  readonly digTarget: { x: number; y: number; progress: number } | null;
  /**
   * Cells that still hold remembered partial damage (SPEC §2: kept 2 s after the last hit), the
   * current target included. Writes up to `out.length` entries into `out` (caller-owned, reused)
   * and returns how many it wrote. Roadmap Phase 1 / CUT_CORNERS #5: render keeps their crack stage.
   */
  damaged(out: DamagedCellView[]): number;
  readonly lift: LiftView;
  /** Displayed depth in metres (0 at surface). */
  depth(): number;
  update(dt: number): void;
  interpolate(alpha: number): void;
  /** Call the lift from underground (instant cage, then ride up). False if not possible. */
  callLift(): boolean;
  /** Ride from the surface back down to the return point. */
  rideDown(): boolean;
  /** Finish the current ride instantly (rewarded Skip ride). */
  skipRide(): void;
  /** Gas-blast shove one cell sideways if free. */
  shove(dir: -1 | 1): void;
  /** Debug/rebirth: place the player at a cell (clears needed cells via world when debug). */
  teleport(x: number, y: number): void;
  /** Freeze control (cinematics, cave-in). */
  setFrozen(on: boolean): void;
}

export interface InputState {
  /** Space/S held, or touch-hold on the playfield. */
  digDown: boolean;
  left: boolean;
  right: boolean;
  /** Up arrow / float button held (Void float). */
  up: boolean;
  /** Mouse held on an adjacent block: target cell, or null. */
  pointerCell: { x: number; y: number } | null;
  pointerHeld: boolean;
}

export interface InputApi {
  readonly state: InputState;
  readonly isTouch: boolean;
  /** Game seconds of the last player input (idle detection). */
  readonly lastActivityS: number;
  init(canvas: HTMLElement): void;
  /** Called once per fixed step before player.update. */
  update(): void;
  /** True once per press of E/Up/lift button (edge). */
  consumeLift(): boolean;
  /** Roadmap Phase 7: true once per press of F (edge); the Fever system fires on it. */
  consumeFever(): boolean;
  /**
   * Roadmap Phase 8: true once per fresh press of a dig key (Space, S, ↓), a click or a tap on the
   * playfield (edge, never a held key); Ride Catch reads it on rides up and drops it otherwise.
   */
  consumeCatch(): boolean;
  /** UI virtual buttons (touch ◀ ▶, lift, ▲ float; Roadmap Phase 7: fever). */
  setVirtual(button: 'left' | 'right' | 'lift' | 'up' | 'dig' | 'fever', down: boolean): void;
  /** Disable all input (ads, full panels, cinematics). Releases held keys. */
  setEnabled(on: boolean): void;
}

export interface ComboView {
  mult: number;
  count: number;
  color: number;
  /** Seconds before the combo resets (0 = none). */
  timeLeft: number;
}

export interface MechanicsApi {
  update(dt: number): void;
  /** Multiplier on dig speed: worm boost (1.5) x heat slow (0.5) x Dig Fever (Roadmap Phase 7, 4). */
  digSpeedMult(): number;
  wormBoostLeft(): number;
  /** Magma heat 0..1 (0 outside Magma). */
  heat01(): number;
  heatSlowed(): boolean;
  combo(): ComboView;
  /** Called by economy exactly once per Crystal block break; updates the combo and returns the value multiplier. */
  onCrystalBroken(color: number): number;
  /** Extra lamp radius from standing next to crystal clusters. */
  lampBonus(): number;
  /** Void phasing: true while the cell is translucent and unbreakable. */
  isPhased(x: number, y: number): boolean;
  /** Active gas fuses (render hiss / UI). */
  readonly fuses: readonly { x: number; y: number; t: number }[];
}

export type HazardState = 'none' | 'warning' | 'caveIn';

export interface HazardApi {
  readonly state: HazardState;
  /** Seconds left in the rumble warning. */
  warnLeft(): number;
  update(dt: number): void;
  /** Coins needed to keep the backpack (30% of its value). */
  keepCost(): number;
  /** Resolve the cave-in panel. 'ad' only after the reward was granted. */
  resolveCaveIn(via: 'ad' | 'coins' | 'none'): void;
  /** Debug: force a rumble now. */
  forceRumble(): void;
}

// =====================================================================================
// Lane C: economy, pets, save (src/economy, src/pets, src/core/save.ts)
// =====================================================================================

export interface ShopItemView {
  kind: 'tool' | UpgradeKind;
  /** i18n key for the name. */
  nameKey: string;
  level: number;
  maxed: boolean;
  locked: boolean;
  cost: number;
  affordable: boolean;
  /** Current and next effect values (for "3 → 4" display). */
  current: number;
  next: number;
}

export interface EconomyApi {
  // derived stats
  digPower(): number;
  backpackCapacity(): number;
  liftSpeed(): number;
  /**
   * Ride duration for a given depth. Up: depth / speed, capped at BALANCE.lift.maxRideS (12 s since
   * Roadmap Phase 2; SPEC §5 said 25). Down: downSpeedMult x faster, capped at maxRideDownS.
   */
  rideSeconds(depthM: number, dir?: 'up' | 'down'): number;
  /** Roadmap Phase 2: overflow room past the full backpack (0 before overflow unlocks). */
  overflowCapacity(): number;
  /** Roadmap Phase 2 tool gate: break-time multiplier for a block of `layer` with the current tool (1 = none). */
  gateMult(layer: LayerId): number;
  lampRadius(): number;
  luck(): number;
  /** 0..1 reduction of rumble chance. */
  rumbleReduction(): number;
  /** Multiplier on Magma heat gain (Cooling Suit + Cooler pets). */
  heatGainMult(): number;
  offlineCapS(): number;
  /** Permanent ore value multiplier (rebirths + fossil sets). */
  permanentMult(): number;
  oreBoostActive(): boolean;
  /** Value of one ore (rarity, layer, mutation, goldRush, combo, boosts). */
  oreValue(rarity: RarityId, layer: LayerId, mutation: MutationId, goldRush: boolean, extraMult?: number): number;
  /** Rough coins/second the player is earning now (rewarded coin alternatives). */
  earningRatePerS(): number;
  // actions
  /**
   * Put ore in the backpack (rolls mutation). Past a full backpack it goes into the overflow at
   * BALANCE.economy.overflow.valueMult (ore:collected with overflow true); past a full overflow it is
   * lost. Emits ore:collected or ore:lost (+ backpack:full, overflow:full).
   */
  collectOre(x: number, y: number, rarity: RarityId, layer: LayerId, extraMult?: number): boolean;
  addCoins(amount: number, source: import('./events').CoinSource, x?: number, y?: number): void;
  /** Returns false if not enough coins. */
  spend(amount: number): boolean;
  /** Sell the whole backpack. Returns coins gained. */
  sellAll(): number;
  /** Drop the backpack (cave-in let go). */
  clearBackpack(): void;
  shopItems(): ShopItemView[];
  /** Buy the next level/tier of a shop item. */
  buy(kind: 'tool' | UpgradeKind): boolean;
  /** Start the 2x Ore boost (rewarded or coin alternative). */
  startOreBoost(): void;
  oreBoostCoinCost(): number;
  /** Rebirth maths: reset per SPEC §12 (coins, tools, upgrades, depth). */
  applyRebirth(): void;
  /** Offline earnings for `awayS` (already capped). */
  offlineEarnings(awayS: number): number;
  /** Debug (__dh.fillBackpack): fill the backpack with Common ore of the current layer. */
  debugFillBackpack(): void;
  /** Fixed step (after pets.update): exact 2x Ore boost expiry ('oreBoost:changed'). */
  update(dt: number): void;
}

export interface SpeciesView {
  index: number;
  key: string;
  ability: AbilityId;
  egg: EggKind;
  color: number;
}

export interface PetsApi {
  update(dt: number): void;
  equippedPets(): readonly PetInstance[];
  /** Sum of rarity strength of equipped pets with `ability` (0 if none). */
  strength(ability: AbilityId): number;
  /** Sniffer arrow target (cell), or null. */
  sniffTarget(): { x: number; y: number } | null;
  guardReady(): boolean;
  /** Use the Guard (absorbs a cave-in). Returns false if not ready. */
  consumeGuard(): boolean;
  species(index: number): SpeciesView;
  eggPrice(kind: EggKind): number;
  eggUnlocked(kind: EggKind): boolean;
  buyEgg(kind: EggKind): boolean;
  /** Hatch an owned egg: picks species/rarity, emits pet:hatched. */
  hatch(eggId: number): PetInstance | null;
  equip(petId: number, slot: number): boolean;
  unequip(slot: number): void;
  /** Coins per second all equipped pets earn offline at the current layer. */
  offlineRatePerS(): number;
  /** Roadmap Phase 3 merging: ids of the other pets that can merge with petId (same species, rarity and stars, under the star cap). */
  mergePartners(petId: number): number[];
  /** Merge petId with two partners into one pet with stars + 1 (keeps petId's equip slot). Null if not possible. */
  merge(petId: number): PetInstance | null;
  /** Roadmap Phase 3: spend one egg token on an unlocked egg (no coins). */
  buyEggWithToken(kind: EggKind): boolean;
}

export interface SaveApi {
  /** Read + migrate + validate from Platform.data. Corrupt -> backup key + null. */
  load(): GameState | null;
  /** Write now (throttled internally to at most once per 500 ms unless immediate). */
  save(reason: string, immediate?: boolean): void;
  /** Bytes of the last written blob. */
  readonly lastBytes: number;
  update(dt: number): void;
}

// =====================================================================================
// Lane E: platform, ads, gameplay gate, rivals, events (src/platform, src/rivals, src/events)
// =====================================================================================

export interface AdCallbacks {
  adStarted?: () => void;
  adFinished?: () => void;
  adError?: (error: { code: string; message?: string }) => void;
}

export interface PlatformUser {
  username: string;
  avatarUrl: string | null;
}

/** Everything that touches window.CrazyGames goes through this (SPEC §16). */
export interface Platform {
  readonly kind: 'crazy' | 'mock';
  /** 'local' | 'crazygames' | 'disabled' | 'mock' */
  readonly environment: string;
  init(): Promise<void>;
  loadingStart(): void;
  loadingStop(): void;
  gameplayStart(): void;
  gameplayStop(): void;
  happytime(): void;
  requestAd(type: 'midgame' | 'rewarded', cb: AdCallbacks): void;
  hasAdblock(): Promise<boolean>;
  readonly data: { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void };
  getUser(): Promise<PlatformUser | null>;
  /** user.systemInfo.locale or navigator.language, e.g. 'en-US'. */
  locale(): string;
  deviceType(): 'desktop' | 'tablet' | 'mobile';
  /** CrazyGames settings.muteAudio (takes priority over the in-game toggle). */
  platformMuted(): boolean;
  onPlatformMuteChange(fn: (muted: boolean) => void): void;
  /**
   * Known up front that rewarded ads cannot work this session (MockPlatform without ads). The ads
   * manager then hides every rewarded button from boot. Optional: absent means "not known".
   */
  adsUnavailable?(): boolean;
  /**
   * The device type the platform itself reports (CrazyGames `user.systemInfo.device.type`), or null
   * when it reports none (no SDK field, mock without ?mockDevice). Touch controls follow it when set
   * (CrazyGames technical requirements: use the system info, not touch detection; QA R2-23).
   * Optional: absent means "not reported".
   */
  sdkDeviceType?(): 'desktop' | 'tablet' | 'mobile' | null;
  /**
   * CrazyGames `game.isOfflineMode` (a downloaded copy in the CrazyGames app, where only rewarded ads
   * exist). Optional: absent means "not known".
   */
  isOfflineMode?(): boolean;
  /**
   * Roadmap Phase 5 (lane W): a fresh CrazyGames user token (SDK v3 `user.getUserToken`, a JWT the
   * World server verifies), or null for a guest / no account system / any error. Never stored:
   * ask each time (the SDK refreshes it; it lives one hour). MockPlatform, and CrazyPlatform in the
   * SDK's 'local' environment: `?mockToken=` (server/tools/devtoken.mjs makes one).
   */
  getUserToken(): Promise<string | null>;
  /**
   * Roadmap Phase 5 (lane W), local tests only: `?online=<url>` (or `off`) and `?shared=1|0`, read
   * by MockPlatform and by CrazyPlatform in the SDK's 'local' environment (localhost) only, so on
   * CrazyGames no URL can point the game, or a real token, at another server.
   */
  onlineOverride?(): { url: string | null; shared: boolean | null };
}

export interface GameplayApi {
  /** Add a reason gameplay is stopped (panel, ad, cinematic, hidden). Calls gameplayStop once. */
  block(reason: string): void;
  /** Remove a reason; when none remain, calls gameplayStart once. */
  unblock(reason: string): void;
  readonly active: boolean;
  /** Mark that first gameplay has begun (after loadingStop). */
  begin(): void;
  /**
   * SDK-only stop (QA R2-05): tell the SDK gameplay is stopped WITHOUT pausing the simulation
   * (`active` is unchanged). Used while the ride overlay offers the rewarded Skip. Same pairing
   * rules as block(): gameplayStop once, never two in a row. Optional for test stubs.
   */
  sdkHold?(reason: string): void;
  /** Lift an sdkHold(); gameplayStart once when no block reason and no hold remain (after begin()). */
  sdkRelease?(reason: string): void;
  /** Is `reason` blocking gameplay right now? (QA R3-27: no page-leave save under the return card.) Optional for test stubs. */
  has?(reason: string): boolean;
  /** Is `reason` an SDK-only hold right now? (QA R3-20: the ride overlay adopts the hub's ride hold.) Optional for test stubs. */
  holds?(reason: string): boolean;
}

/**
 * Why rewarded buttons are hidden: 'disabled' = no rewarded ads this session (adsDisabled, or the
 * platform knew up front), 'adblock' = an ad blocker is on, 'error' = a plain ad error (10 min).
 */
export type AdsHiddenReason = 'disabled' | 'adblock' | 'error';

export interface AdsApi {
  /** True between request and finish/error: simulation paused, input blocked, spinner shown. */
  readonly busy: boolean;
  /** Should the UI show this rewarded button right now? (cooldowns, hidden after error/adblock) */
  rewardedVisible(placement: RewardedPlacement): boolean;
  /** Seconds until the placement is offered again (0 if ready). */
  cooldownLeftS(placement: RewardedPlacement): number;
  /** Ads are hidden (error/adblock) -> show the short inline notice next to coin alternatives. */
  readonly adsHidden: boolean;
  /**
   * Why they are hidden right now, or null when they are not. The inline notice names the reason
   * (CrazyGames adblock rule: a feature blocked because of an ad blocker must say so; QA R1-19).
   */
  readonly hiddenReason: AdsHiddenReason | null;
  /**
   * Request a rewarded ad. onReward runs ONLY inside adFinished. onNoReward on error.
   * onReward may return `false` to report that it granted nothing (the cave-in or ride is already
   * over when a late adFinished lands): then no reward animation, no cooldown and no
   * trip.rewardedWatched (QA R2-26). Any other return value counts as granted.
   */
  requestRewarded(placement: RewardedPlacement, onReward: () => void, onNoReward?: (code: string) => void): void;
  /** Debug/e2e: make every ad call error (Basic Launch path). */
  forceErrors(on: boolean): void;
}

export interface BoardRow {
  /** -1 for the player, else rival index 0..6. */
  id: number;
  name: string;
  avatarUrl: string | null;
  depth: number;
  isPlayer: boolean;
  isNemesis: boolean;
  /** Crew badge colour / lane. */
  color: number;
  lane: number;
  rebirths: number;
  /**
   * Roadmap Phase 5 (lane W): a real player of your shared field holds this lane (name = their
   * CrazyGames username or "Guest 1234"; no crew badge). Absent or false: an AI crew.
   */
  real?: boolean;
}

/** A real backend can replace the AI later (SPEC §8). */
export interface LeaderboardSource {
  rows(): readonly BoardRow[];
  update(dt: number): void;
}

export interface RivalsApi extends LeaderboardSource {
  /** Depth (m) of rival i (0..6, RIVAL_LANES order). */
  depthOf(i: number): number;
  laneOf(i: number): number;
  nameOf(i: number): string;
  readonly nemesis: number;
  /** Advance rivals for offline time; returns names of crews that passed the player. */
  advanceOffline(awayS: number): string[];
  /** New field after rebirth: new crews tuned to the new multiplier. */
  newField(): void;
  setPlayerIdentity(user: PlatformUser | null): void;
  /** Per render frame: rival shafts, cages and Wendy tunnels animate smoothly (also while paused). */
  frame(dt: number): void;
}

export interface EventsApi {
  update(dt: number): void;
  /** Live event, or null. */
  active(): { kind: EventKind; endsAt: number } | null;
  /** Next scheduled event and its wall-clock start. */
  next(): { kind: EventKind; startsAt: number };
  isActive(kind: EventKind): boolean;
  /** Debug: start an event now (runs its normal duration). */
  trigger(kind: EventKind): void;
  /** Wendy's current pass for rendering: progress 0..1 across the field, or null. */
  /** headX = world x of her head (-6 + t * (FIELD_COLS + 12)); always set by the real implementation. */
  wendy(): { y: number; t: number; durationS: number; headX?: number } | null;
  /** Roadmap Phase 3 Mother Lode race (lane P), for the HUD: the geode cell, the nemesis's progress 0..1, the end. */
  lode(): { x: number; y: number; nemesisFrac: number; endsAt: number } | null;
}

// =====================================================================================
// Lane F: characters, inspector, museum (src/characters, src/museum, src/content)
// =====================================================================================

export interface InspectorApi {
  update(dt: number): void;
  /** Queue a trigger (e.g. 'firstDig', 'layer.stone'). Returns true if a line was spoken. */
  trigger(trigger: string, opts?: { priority?: boolean; params?: Record<string, string | number> }): boolean;
  /** Line currently shown, or null. */
  current(): { key: string; params?: Record<string, string | number>; untilS: number } | null;
  /** Grade a trip (SPEC §11.2). */
  grade(trip: { depthGained: number; oreValue: number; finds: number; maxDepth?: number }): { grade: Grade; verdictKey: string };
  /**
   * Claim the Inspector's line for a discovery card (Weird Find or Buried Room): the key, marked
   * as spoken (no repeats), or null. Card lines never use the speech bubble's 20 s gap (QA R2-07).
   * Optional: stubs without it show cards with no line.
   */
  cardLine?(kind: 'find' | 'room', id: number, duplicate?: boolean): string | null;
}

export interface CharactersApi {
  init(): void;
  /** Per render frame. */
  update(dt: number, alpha: number): void;
  /** Rebirth cinematic running (skippable); Roadmap Phase 3: also true during the Gerald finale, so a tab hide skips it and Wendy waits. */
  readonly cinematic: boolean;
  skipCinematic(): void;
  /** Roadmap Phase 3 (lane G): the Gerald finale set piece is running. */
  readonly finale: boolean;
}

// =====================================================================================
// Roadmap Phase 3, lane O: Inspector Work Orders (src/orders)
// =====================================================================================

export interface OrderView {
  slot: number;
  /** ORDER_DEFS index. */
  def: number;
  /** i18n key of the order's text (in the Inspector's voice). */
  key: string;
  params: Record<string, string | number>;
  target: number;
  progress: number;
  done: boolean;
  claimed: boolean;
  weekly: boolean;
  reward: { coins: number; eggTokens: number; stamp: boolean };
}

export interface OrdersApi {
  /** Bus subscriptions happen in the factory; init() is for cross-system setup (may be a no-op). */
  init(): void;
  update(dt: number): void;
  /** Orders are offered once the player has done enough (lane O's rule). */
  unlocked(): boolean;
  /** Current orders (rolls a new day / week first if the local date moved on). */
  list(): readonly OrderView[];
  /** Claim a finished order's reward. False if not done or already claimed. */
  claim(slot: number): boolean;
  /** Debug (__dh): act as if the local date moved on by `days`. */
  debugAdvanceDays(days: number): void;
}

// =====================================================================================
// Roadmap Phase 5, lane W: the World server client (src/online). Off unless a server URL is set.
// =====================================================================================

/** One row of the weekly World Depth Board (reused objects: read them, don't keep them). */
export interface WorldBoardRow {
  rank: number;
  name: string;
  depth: number;
  rebirths: number;
  /** Your own row (signed in). */
  you: boolean;
}

export interface WorldBoardView {
  /** 'off': no server configured; 'idle': never fetched; 'loading' (first fetch); 'ok'; 'error'. */
  status: 'off' | 'idle' | 'loading' | 'ok' | 'error';
  /** A fetch is running (a refresh keeps the old rows on screen). */
  busy: boolean;
  /** No signed-in CrazyGames account: can read the board, cannot join it. null = not known yet. */
  guest: boolean | null;
  /** Wall ms (UTC) when this week's board closes (next Monday 00:00 UTC); 0 = unknown. */
  endsAt: number;
  /** Players on this week's board. */
  total: number;
  /** The top rows; only the first `count` are valid. */
  readonly rows: readonly WorldBoardRow[];
  count: number;
  /** Your place this week, or null (guest, or no record sent yet). */
  you: { rank: number; depth: number; rebirths: number } | null;
  /** Bumps on every change, so the UI rewrites only then. */
  version: number;
}

/** A real player in your shared field room (reused slots: check `active`; read, don't keep). */
export interface OnlinePeer {
  active: boolean;
  /** Stable per player for this session of the client (lane assignment key). */
  key: number;
  /** Display name: the CrazyGames username, or the localised "Guest 1234". */
  name: string;
  guest: boolean;
  /** Their hole depth (m), as the server last confirmed it. */
  depth: number;
  rebirths: number;
  /** Their lift, as rival render phases: 0 at the bottom, 1 riding up, 2 at the top (lawn), 3 riding down. */
  liftPhase: number;
  /** Ride progress 0..1 when it was sent, the ride's length (s), and when it arrived (clock.now() ms). */
  liftT: number;
  liftRideS: number;
  at: number;
}

export interface OnlineApi {
  /** A World server URL is configured (BALANCE.online.url, VITE_DH_ONLINE_URL or ?online= on the mock). */
  readonly enabled: boolean;
  /** Real shared fields are switched on too (their own flag). */
  readonly sharedFields: boolean;
  /** Fixed step (only starts the network timers on first call; never sends per step). */
  update(dt: number): void;
  /** The World Board as last fetched. */
  board(): WorldBoardView;
  /** Fetch the board now (the hub's World section opened); skipped while fresh or already running. */
  refreshBoard(): void;
  /** Shared fields: up to 7 peer slots (fixed array; check `active`). Empty when off or offline. */
  peers(): readonly OnlinePeer[];
  /** In a shared field room that answers (false: AI crews only). */
  readonly inRoom: boolean;
}

/**
 * Roadmap Phase 7: Dig Fever (src/fever). The meter fills while you dig; firing it when full (F, or
 * the big button) gives BALANCE.fever.durationS of powerMult x dig speed, a 3-wide tunnel and
 * oreMult x ore value. The meter's points are saved (state.fever).
 */
export interface FeverApi {
  /** The meter fills (after BALANCE.fever.unlockTrips trips, or once a Fever was ever fired). */
  unlocked(): boolean;
  /** 0..1: the fill, or while the Fever burns, the share of it left. */
  level01(): number;
  /** The meter is full (the Fever can be fired underground). */
  full(): boolean;
  /** The Fever is burning. */
  active(): boolean;
  /** Seconds of Fever left (0 when not burning). */
  leftS(): number;
  /** Full, underground, not riding, not frozen: fire() would start it now. */
  canFire(): boolean;
  /** Start the Fever (F, the button). False if it cannot start now. */
  fire(): boolean;
  /** Dig speed multiplier now (BALANCE.fever.powerMult while burning, else 1). */
  powerMult(): number;
  /** Ore value multiplier now (BALANCE.fever.oreMult while burning, else 1). */
  oreMult(): number;
  /** Fixed step, after mechanics (fills, burns, cracks the queued side cells). */
  update(dt: number): void;
  /** Debug and tests: set the meter to `v` (0..1) and stop a burning Fever. */
  debugSet(v: number): void;
}

/**
 * Roadmap Phase 8: Ride Catch (src/catch). On a ride up, a few gems or coin bags drift across the
 * shaft beside your cage; a fresh press (input.consumeCatch) as one crosses the cage catches it for
 * a few seconds of earnings, more for a perfect catch. Nothing appears while the ride's rewarded
 * Skip offer holds the catch back (gameplay.holds(SDK_HOLD_RIDE)).
 */
export interface CatchItemView {
  /** Slot in use this ride. */
  on: boolean;
  /** 0 gem, 1 coin bag. */
  kind: number;
  /** -1 drifts in from the left, 1 from the right. */
  side: number;
  /** Game second it crosses the cage's centre. */
  crossAt: number;
  /** Game second it appeared (fades in). */
  shownAt: number;
  /** 0 drifting, 1 caught, 2 missed. */
  state: number;
  /** Game second it was caught or missed (fades out). */
  doneAt: number;
  perfect: boolean;
  /** Ore colour of a gem (rarity), a bag's gold otherwise. */
  rarity: number;
}

export interface CatchApi {
  /** Fixed-size slots (check `on`). */
  readonly items: readonly CatchItemView[];
  /** A ride up whose catch has opened (items scheduled for the rest of the ride). */
  active(): boolean;
  /** Horizontal offset (cells) of slot i from the cage's centre at game second `nowS`. */
  offsetX(i: number, nowS: number): number;
  /** Fixed step, after the player (opens, judges presses, expires items). */
  update(dt: number): void;
}

export interface MuseumApi {
  init(): void;
  /** 0..100 total collection % (finds, fossils, rooms, certificates). */
  collectionPercent(): number;
  update(dt: number): void;
  /** Debug (__dh.spawnFind): award find `findId` as if dug at the player's cell. */
  grantFind(findId: number): void;
}

// =====================================================================================
// Lane D: ui, audio (src/ui, src/audio)
// =====================================================================================

export interface UiApi {
  init(root: HTMLElement): void;
  /** Called every render frame; implementation throttles DOM writes to <= 10 Hz. */
  update(dt: number): void;
  openPanel(panel: PanelId): void;
  closePanel(panel: PanelId): void;
  /** Any full panel open (gameplay stopped)? */
  isFullPanelOpen(): boolean;
  /** Spinner + input block while an ad is pending. */
  setAdBusy(on: boolean): void;
  setCaptureMode(on: boolean): void;
}

export interface AudioApi {
  init(): void;
  /** Resume the AudioContext from a user gesture. */
  unlock(): void;
  readonly muted: boolean;
  setMuted(on: boolean): void;
  /**
   * Roadmap Phase 6: the Music toggle (state.musicOff, saved). Off silences the score only; the
   * Singing Hole and every sound effect still play, and the old per-layer drone comes back.
   */
  readonly musicOn: boolean;
  setMusic(on: boolean): void;
  /** Mute while an ad plays (only on adStarted). */
  setAdMuted(on: boolean): void;
  update(dt: number): void;
}
