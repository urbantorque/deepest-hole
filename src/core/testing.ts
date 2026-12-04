/**
 * Test helpers (lead-owned). Lanes build unit tests on these fakes instead of on other lanes'
 * in-flux implementations. Never imported by production code.
 */
import * as THREE from 'three';
import { BALANCE } from '../config/balance';
import { emptyCell } from './contracts';
import type {
  AdsApi,
  AudioApi,
  CellInfo,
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
import type { Ctx } from './context';
import { EventBus } from './events';
import { DIG_MAX_X, DIG_MIN_X, FIELD_COLS, SPAWN_X, SURFACE_Y, depthOfRow, isDiggable, isWallX, layerOfRow } from './field';
import type { BreakCause, RarityId } from './ids';
import { Rng } from './rng';
import { createInitialState } from './state';
import { TestClock } from './time';

/** Generator for FakeWorld: fill `out` for an untouched cell. Default: plain solid rock. */
export type FakeGen = (x: number, y: number, out: CellInfo) => void;

export const defaultFakeGen: FakeGen = (x, y, out) => {
  out.solid = y >= 0;
  out.layer = layerOfRow(y);
  out.wall = isWallX(x);
  out.hp = y >= 0 ? BALANCE.layers[out.layer].hp * (out.wall ? BALANCE.world.wallHpMult : 1) : 0;
};

/**
 * Minimal in-memory WorldApi: solid everything below row 0, `gen` overrides per cell.
 * breakCell clamps to the diggable area and emits 'block:broken' exactly like the real world.
 */
export class FakeWorld implements WorldApi {
  readonly seed = 1;
  fieldNumber = 1;
  private dug = new Set<number>();
  private taken = new Set<number>();
  private pickups = new Map<number, number>();
  breaks: { x: number; y: number; cause: BreakCause }[] = [];
  faultLines = new Map<number, number[]>();
  private tmp = emptyCell();

  constructor(private readonly bus: EventBus, public gen: FakeGen = defaultFakeGen) {}

  private k(x: number, y: number): number {
    return y * 4096 + x;
  }

  getCell(x: number, y: number, out: CellInfo): CellInfo {
    const e = emptyCell();
    Object.assign(out, e);
    out.x = x;
    out.y = y;
    out.diggable = isDiggable(x, y);
    this.gen(x, y, out);
    if (this.dug.has(this.k(x, y))) {
      out.solid = false;
      out.hp = 0;
      out.ore = -1;
      out.special = 0;
    }
    if (this.taken.has(this.k(x, y))) out.ore = -1;
    return out;
  }
  isSolid(x: number, y: number): boolean {
    if (y < 0) return false;
    if (x < 0 || x >= FIELD_COLS) return true;
    return this.getCell(x, y, this.tmp).solid;
  }
  hpAt(x: number, y: number): number {
    return this.getCell(x, y, this.tmp).hp;
  }
  breakCell(x: number, y: number, cause: BreakCause): boolean {
    if (!isDiggable(x, y)) return false;
    const c = this.getCell(x, y, emptyCell());
    if (!c.solid || c.special === 13) return false;
    this.dug.add(this.k(x, y));
    this.breaks.push({ x, y, cause });
    this.bus.emit('block:broken', {
      x, y, layer: c.layer, wall: c.wall, special: c.special, ore: c.ore, crystalColor: c.crystalColor,
      faultId: c.faultId, findId: c.findId, fossilSet: c.fossilSet, fossilPiece: c.fossilPiece, roomId: c.roomId, cause,
    });
    return true;
  }
  pullOre(x: number, y: number, cause: 'void' | 'magnet'): number {
    const c = this.getCell(x, y, this.tmp);
    if (!c.solid || c.ore < 0 || !c.diggable) return -1;
    this.taken.add(this.k(x, y));
    this.bus.emit('ore:pulled', { x, y, rarity: c.ore as RarityId, cause });
    return c.ore;
  }
  private lode: { x: number; y: number } | null = null;
  setLode(cell: { x: number; y: number } | null): void {
    const prev = this.lode;
    this.lode = cell ? { x: cell.x, y: cell.y } : null;
    if (prev && (!cell || prev.x !== cell.x || prev.y !== cell.y)) this.bus.emit('cell:changed', { x: prev.x, y: prev.y });
    if (cell) this.bus.emit('cell:changed', { x: cell.x, y: cell.y });
  }
  lodeCell(): { x: number; y: number } | null {
    return this.lode;
  }
  faultLineCells(faultId: number, out: number[]): number {
    out.length = 0;
    const cells = this.faultLines.get(faultId) ?? [];
    for (const v of cells) out.push(v);
    return out.length / 2;
  }
  findNearest(x: number, y: number, radius: number, filter: 'rarePlus' | 'ore' | 'crystal', out: { x: number; y: number }): boolean {
    let best = Infinity;
    const r = Math.ceil(radius);
    for (let yy = Math.max(0, y - r); yy <= y + r; yy++)
      for (let xx = DIG_MIN_X; xx <= DIG_MAX_X; xx++) {
        const d = Math.hypot(xx - x, yy - y);
        if (d > radius || d >= best) continue;
        const c = this.getCell(xx, yy, this.tmp);
        if (!c.solid) continue;
        const ok = filter === 'ore' ? c.ore >= 0 : filter === 'crystal' ? c.special === 5 : c.ore >= 2 || c.special === 9 || c.special === 10 || c.special === 8;
        if (ok) {
          best = d;
          out.x = xx;
          out.y = yy;
        }
      }
    return best < Infinity;
  }
  rooms() {
    return [];
  }
  finds() {
    return [];
  }
  fossilCells() {
    return [];
  }
  fossilEggCells() {
    return [];
  }
  addPickup(x: number, y: number, rarity: RarityId): void {
    this.pickups.set(this.k(x, y), rarity);
  }
  takePickup(x: number, y: number): number {
    const k = this.k(x, y);
    const r = this.pickups.get(k);
    if (r === undefined) return -1;
    this.pickups.delete(k);
    return r;
  }
  reset(fieldNumber: number): void {
    this.fieldNumber = fieldNumber;
    this.dug.clear();
    this.taken.clear();
    this.bus.emit('world:reset', { fieldNumber });
  }
  isDug(x: number, y: number): boolean {
    return this.dug.has(this.k(x, y));
  }
}

const noop = (): void => {};

export function noopRender(): RenderApi {
  return {
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(),
    particles: { burst: noop, sparkle: noop, ambient: noop, poof: noop, trail: noop },
    lamp: { x: 0, y: 0, radius: 3 },
    init: noop,
    render: noop,
    resize: noop,
    worldToScreen: () => false,
    screenToCell: (_px, _py, out) => {
      out.x = SPAWN_X;
      out.y = 0;
    },
    shake: noop,
    focus: noop,
    cut: noop,
    setScreenFx: noop,
    setCaptureMode: noop,
    setViewInset: noop,
    petPortrait: () => null,
    findPortrait: () => null,
    createLitMaterial: () => new THREE.MeshLambertMaterial({ vertexColors: true }),
    stats: () => ({ drawCalls: 0, triangles: 0, dpr: 1, chunks: 0, lowPower: false }),
  };
}

export function noopPlayer(): PlayerApi {
  const p = {
    x: SPAWN_X,
    y: SURFACE_Y,
    renderX: SPAWN_X + 0.5,
    renderY: 0.5,
    facing: 1 as const,
    mode: 'idle' as const,
    atSurface: true,
    digTarget: null,
    damaged: () => 0,
    lift: { state: 'none' as const, t: 0, durationS: 0, cageY: 0, remainingS: 0 },
    depth() {
      return depthOfRow(p.y);
    },
    update: noop,
    interpolate: noop,
    callLift: () => false,
    rideDown: () => false,
    skipRide: noop,
    shove: noop,
    teleport(x: number, y: number) {
      p.x = x;
      p.y = y;
      p.atSurface = y < 0;
    },
    setFrozen: noop,
  };
  return p;
}

export function noopInput(): InputApi {
  return {
    state: { digDown: false, left: false, right: false, up: false, pointerCell: null, pointerHeld: false },
    isTouch: false,
    lastActivityS: 0,
    init: noop,
    update: noop,
    consumeLift: () => false,
    consumeFever: () => false,
    consumeCatch: () => false,
    setVirtual: noop,
    setEnabled: noop,
  };
}

export function noopMechanics(): MechanicsApi {
  return {
    update: noop,
    digSpeedMult: () => 1,
    wormBoostLeft: () => 0,
    heat01: () => 0,
    heatSlowed: () => false,
    combo: () => ({ mult: 1, count: 0, color: -1, timeLeft: 0 }),
    onCrystalBroken: () => 1,
    lampBonus: () => 0,
    isPhased: () => false,
    fuses: [],
  };
}

export function noopHazard(): HazardApi {
  return { state: 'none', warnLeft: () => 0, update: noop, keepCost: () => 0, resolveCaveIn: noop, forceRumble: noop };
}

export function noopEconomy(): EconomyApi {
  return {
    digPower: () => 1,
    backpackCapacity: () => 10,
    liftSpeed: () => 5,
    rideSeconds: (d, dir) =>
      dir === 'down' ? Math.min(BALANCE.lift.maxRideDownS, d / (5 * BALANCE.lift.downSpeedMult)) : Math.min(BALANCE.lift.maxRideS, d / 5),
    overflowCapacity: () => 0,
    gateMult: () => 1,
    lampRadius: () => 3,
    luck: () => 0,
    rumbleReduction: () => 0,
    heatGainMult: () => 1,
    offlineCapS: () => 7200,
    permanentMult: () => 1,
    oreBoostActive: () => false,
    oreValue: (r, l) => BALANCE.rarity.baseValue[r] * BALANCE.layers[l].valueMult,
    earningRatePerS: () => 1,
    collectOre: () => true,
    addCoins: noop,
    spend: () => true,
    sellAll: () => 0,
    clearBackpack: noop,
    shopItems: () => [],
    buy: () => false,
    startOreBoost: noop,
    oreBoostCoinCost: () => 100,
    applyRebirth: noop,
    offlineEarnings: () => 0,
    debugFillBackpack: noop,
    update: noop,
  };
}

export function noopPets(): PetsApi {
  return {
    update: noop,
    equippedPets: () => [],
    strength: () => 0,
    sniffTarget: () => null,
    guardReady: () => false,
    consumeGuard: () => false,
    species: (i) => ({ index: i, key: 'molePup', ability: 'digger', egg: 'dirt', color: 0x996644 }),
    eggPrice: () => 100,
    eggUnlocked: () => true,
    buyEgg: () => false,
    hatch: () => null,
    equip: () => false,
    unequip: noop,
    offlineRatePerS: () => 0,
    mergePartners: () => [],
    merge: () => null,
    buyEggWithToken: () => false,
  };
}

export function noopOrders(): OrdersApi {
  return { init: noop, update: noop, unlocked: () => false, list: () => [], claim: () => false, debugAdvanceDays: noop };
}

export function noopSave(): SaveApi {
  return { load: () => null, save: noop, lastBytes: 0, update: noop };
}

/** In-memory platform that records calls. Ads resolve synchronously per `adMode`. */
export class FakePlatform implements Platform {
  readonly kind = 'mock' as const;
  environment = 'mock';
  calls: string[] = [];
  store = new Map<string, string>();
  adMode: 'finish' | 'error' | 'pending' = 'finish';
  adblock = false;
  pending: { type: string; cb: import('./contracts').AdCallbacks }[] = [];
  readonly data = {
    getItem: (k: string) => this.store.get(k) ?? null,
    setItem: (k: string, v: string) => void this.store.set(k, v),
    removeItem: (k: string) => void this.store.delete(k),
  };
  async init(): Promise<void> {
    this.calls.push('init');
  }
  loadingStart(): void {
    this.calls.push('loadingStart');
  }
  loadingStop(): void {
    this.calls.push('loadingStop');
  }
  gameplayStart(): void {
    this.calls.push('gameplayStart');
  }
  gameplayStop(): void {
    this.calls.push('gameplayStop');
  }
  happytime(): void {
    this.calls.push('happytime');
  }
  requestAd(type: 'midgame' | 'rewarded', cb: import('./contracts').AdCallbacks): void {
    this.calls.push('requestAd:' + type);
    if (this.adMode === 'pending') {
      this.pending.push({ type, cb });
      return;
    }
    if (this.adMode === 'error') {
      cb.adError?.({ code: 'unfilled', message: 'test' });
      return;
    }
    cb.adStarted?.();
    cb.adFinished?.();
  }
  async hasAdblock(): Promise<boolean> {
    return this.adblock;
  }
  async getUser() {
    return null;
  }
  /** Roadmap Phase 5 (lane W): the user token tests hand out (null = a guest). */
  token: string | null = null;
  async getUserToken(): Promise<string | null> {
    return this.token;
  }
  locale(): string {
    return 'en-US';
  }
  deviceType(): 'desktop' | 'tablet' | 'mobile' {
    return 'desktop';
  }
  platformMuted(): boolean {
    return false;
  }
  onPlatformMuteChange(): void {}
}

export function noopGameplay(): GameplayApi {
  return { block: noop, unblock: noop, active: true, begin: noop };
}

export function noopAds(): AdsApi {
  return {
    busy: false,
    rewardedVisible: () => false,
    cooldownLeftS: () => 0,
    adsHidden: false,
    hiddenReason: null,
    requestRewarded: (_p, _ok, fail) => fail?.('test'),
    forceErrors: noop,
  };
}

export function noopRivals(): RivalsApi {
  return {
    rows: () => [],
    update: noop,
    depthOf: () => 0,
    laneOf: (i) => [0, 1, 2, 4, 5, 6, 7][i] ?? 0,
    nameOf: () => 'Mole Patrol',
    nemesis: 0,
    advanceOffline: () => [],
    newField: noop,
    setPlayerIdentity: noop,
    frame: noop,
  };
}

/** Roadmap Phase 5 (lane W): the World server client, off (no URL): the game as before. */
export function noopOnline(): OnlineApi {
  const board: import('./contracts').WorldBoardView = {
    status: 'off', busy: false, guest: null, endsAt: 0, total: 0, rows: [], count: 0, you: null, version: 0,
  };
  return { enabled: false, sharedFields: false, inRoom: false, update: noop, board: () => board, refreshBoard: noop, peers: () => [] };
}

export function noopEvents(): EventsApi {
  return {
    update: noop,
    active: () => null,
    next: () => ({ kind: 'goldRush', startsAt: 0 }),
    isActive: () => false,
    trigger: noop,
    wendy: () => null,
    lode: () => null,
  };
}

export function noopInspector(): InspectorApi {
  return { update: noop, trigger: () => false, current: () => null, grade: () => ({ grade: 'C', verdictKey: 'grade.C.0' }) };
}

export function noopCharacters(): CharactersApi {
  return { init: noop, update: noop, cinematic: false, skipCinematic: noop, finale: false };
}

export function noopMuseum(): MuseumApi {
  return { init: noop, collectionPercent: () => 0, update: noop, grantFind: noop };
}

export function noopUi(): UiApi {
  return { init: noop, update: noop, openPanel: noop, closePanel: noop, isFullPanelOpen: () => false, setAdBusy: noop, setCaptureMode: noop };
}

/** Roadmap Phase 7: a Fever that never fills or fires. */
export function noopFever(): FeverApi {
  return {
    unlocked: () => false,
    level01: () => 0,
    full: () => false,
    active: () => false,
    leftS: () => 0,
    canFire: () => false,
    fire: () => false,
    powerMult: () => 1,
    oreMult: () => 1,
    update: noop,
    debugSet: noop,
  };
}

/** Roadmap Phase 8: a Ride Catch that never opens. */
export function noopCatch(): CatchApi {
  return { items: [], active: () => false, offsetX: () => 0, update: noop };
}

export function noopAudio(): AudioApi {
  return { init: noop, unlock: noop, muted: false, setMuted: noop, musicOn: true, setMusic: noop, setAdMuted: noop, update: noop };
}

/**
 * A complete Ctx of no-op systems with a FakeWorld, FakePlatform, TestClock and strict bus.
 * Override any system: createTestCtx({ economy: createEconomy(ctx) }) style — or assign after.
 */
export function createTestCtx(overrides: Partial<Ctx> = {}): Ctx & { clock: TestClock; world: WorldApi } {
  const bus = new EventBus();
  bus.strict = true;
  const clock = new TestClock();
  const ctx: Ctx = {
    state: createInitialState(clock.now()),
    bus,
    clock,
    balance: BALANCE,
    rng: new Rng(12345),
    flags: { debug: true, capture: false, paused: false },
    world: new FakeWorld(bus),
    render: noopRender(),
    player: noopPlayer(),
    input: noopInput(),
    mechanics: noopMechanics(),
    hazard: noopHazard(),
    economy: noopEconomy(),
    pets: noopPets(),
    save: noopSave(),
    platform: new FakePlatform(),
    ads: noopAds(),
    gameplay: noopGameplay(),
    rivals: noopRivals(),
    events: noopEvents(),
    inspector: noopInspector(),
    characters: noopCharacters(),
    museum: noopMuseum(),
    orders: noopOrders(),
    online: noopOnline(),
    fever: noopFever(),
    rideCatch: noopCatch(),
    ui: noopUi(),
    audio: noopAudio(),
    ...overrides,
  };
  return ctx as Ctx & { clock: TestClock; world: WorldApi };
}
