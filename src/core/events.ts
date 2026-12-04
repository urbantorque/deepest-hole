/**
 * Typed event bus (lead-owned). Every cross-module notification goes through here.
 *
 * Rules (ARCHITECTURE.md §Events):
 *  - Emitters MAY reuse payload objects (zero-alloc hot paths). Listeners must copy anything
 *    they keep beyond the call.
 *  - Listeners must not throw; the bus catches and logs so one lane cannot crash another.
 *  - Adding an event or a payload field = contract change (CONTRACT_CHANGES.md).
 */
import type {
  AbilityId,
  BreakCause,
  EggKind,
  EventKind,
  Grade,
  LayerId,
  MechanicId,
  MutationId,
  PanelId,
  RarityId,
  RewardedPlacement,
  SpecialId,
  TwistId,
  UpgradeKind,
} from './ids';
import type { AdsHiddenReason } from './contracts';

/** Snapshot of the broken cell, taken before it was cleared. */
export interface BrokenCell {
  x: number;
  y: number;
  layer: LayerId;
  wall: boolean;
  special: SpecialId;
  /** Ore rarity or -1. */
  ore: number;
  crystalColor: number;
  faultId: number;
  findId: number;
  fossilSet: number;
  fossilPiece: number;
  roomId: number;
  cause: BreakCause;
}

export type CoinSource =
  | 'sell'
  | 'pot'
  | 'chest'
  | 'overtake'
  | 'duplicate'
  | 'offline'
  | 'grant'
  | 'refund'
  | 'oreBoostCoin'
  // Roadmap Phase 3.
  | 'order'
  | 'lode'
  | 'finale'
  // Roadmap Phase 8: a gem or coin bag caught on a ride up (src/catch).
  | 'catch';

export interface GameEvents {
  // ---- digging / world --------------------------------------------------------------
  /** A dig hit landed (for crack stages, dig-hit sfx). progress 0..1. */
  'block:hit': { x: number; y: number; layer: LayerId; progress: number; hp: number };
  'block:broken': BrokenCell;
  /** Cells changed in bulk (load, rebirth, debug setDepth): renderers should rebuild. */
  'world:reset': { fieldNumber: number };
  /** Ore left its block without the block breaking (Void drift, Magnet pet). */
  'ore:pulled': { x: number; y: number; rarity: RarityId; cause: 'void' | 'magnet' };

  // ---- economy ------------------------------------------------------------------------
  'ore:collected': {
    x: number;
    y: number;
    rarity: RarityId;
    mutation: MutationId;
    goldRush: boolean;
    value: number;
    layer: LayerId;
    /** True when the Luck roll bumped this ore one rarity tier on collection ("Lucky!"). */
    lucky?: boolean;
    /** Roadmap Phase 2: it went into the overflow past a full backpack (value already halved). */
    overflow?: boolean;
    /** Roadmap Phase 7: Dig Fever ore that took no backpack room (BALANCE.fever.freeOre); its value already carries BALANCE.fever.oreMult. */
    fever?: boolean;
  };
  'ore:lost': { x: number; y: number; rarity: RarityId };
  'backpack:full': { capacity: number };
  /** Roadmap Phase 2: the overflow past the full backpack is full too; further ore is lost. */
  'overflow:full': { capacity: number };
  /**
   * Roadmap Phase 2 tool gate: the player hit a block of a layer whose minTool is above their tool
   * tier (the digger emits it once per target block). needTier indexes BALANCE.tools.tiers.
   */
  'dig:gated': { x: number; y: number; layer: LayerId; needTier: number; mult: number };
  'coins:changed': { coins: number; delta: number; source: CoinSource | 'spend'; x?: number; y?: number };
  sell: { amount: number; count: number };
  purchase: { item: 'tool' | UpgradeKind | 'egg'; level: number; cost: number };

  // ---- player / movement ----------------------------------------------------------------
  /** Player row changed (fires on every row change, cheap payload). depth in metres. */
  'depth:changed': { depth: number; row: number };
  'depth:record': { depth: number; previous: number };
  'layer:entered': { layer: LayerId; first: boolean };
  /** First time a signature mechanic block comes into view or is broken (hint + inspector). */
  'mechanic:first': { mechanic: MechanicId };
  'player:moved': { x: number; y: number };
  'player:shoved': { fromX: number; toX: number; y: number };
  'player:digStart': Record<string, never>;
  'player:idle': { seconds: number };

  // ---- lift (SPEC §5) -------------------------------------------------------------------
  'lift:called': { fromDepth: number };
  /** toRow (Roadmap Phase 6): the row the ride ends on (SURFACE_Y going up), for the score. */
  'lift:rideStart': { dir: 'up' | 'down'; durationS: number; toRow?: number };
  'lift:rideSkipped': { dir: 'up' | 'down' };
  'lift:arrived': { where: 'surface' | 'depth'; depth: number };
  /** Miner finished auto-walking to the sell stand. tripSummary feeds the Hole Grade. */
  'surface:arrived': { depthGained: number; oreValue: number; finds: number; maxDepth: number };
  /** Grade stamp finished animating (UI emits). Ads may run a midgame now. */
  'grade:done': Record<string, never>;
  /** Safe to open the hub (after the midgame, if any). */
  'surface:ready': Record<string, never>;
  'surface:left': Record<string, never>;

  // ---- signature mechanics (SPEC §3.1) ------------------------------------------------------
  'worm:boost': { x: number; y: number; durationS: number };
  'pot:burst': { x: number; y: number; coins: number };
  'fault:chain': { faultId: number; cells: number };
  'fault:ripple': { x: number; y: number; index: number };
  'gas:fuse': { x: number; y: number; fuseS: number };
  'gas:blast': { x: number; y: number; cleared: number };
  combo: { color: number; mult: number; step: number };
  'combo:end': { mult: number };
  'heat:full': Record<string, never>;
  'heat:cooled': { by: 'frost' | 'surface' | 'drain' };
  'void:float': { x: number; y: number };
  'phase:blocked': { x: number; y: number };

  // ---- hazard (SPEC §6) ---------------------------------------------------------------------
  'rumble:start': { warnS: number };
  'rumble:escaped': Record<string, never>;
  /** Cave-in happened; backpack at risk. guard=true means a Guard pet absorbed it (no panel). */
  'cavein': { backpackValue: number; guard: boolean };
  'cavein:resolved': { kept: boolean; via: 'ad' | 'coins' | 'guard' | 'none' };

  // ---- pets & eggs (SPEC §7) ------------------------------------------------------------------
  'egg:found': { x: number; y: number; kind: EggKind };
  /** token: paid with an egg token (Roadmap Phase 3), not coins. */
  'egg:bought': { kind: EggKind; token?: boolean };
  'hatch:start': { eggId: number; kind: EggKind };
  'pet:hatched': { petId: number; species: number; rarity: number };
  'pet:equipped': { petId: number; slot: number };
  'pet:ability': { petId: number; ability: AbilityId; x: number; y: number };
  'offline:earnings': { coins: number; awayS: number; cappedS: number; passedBy: string[] };
  'offline:collected': { coins: number; doubled: boolean };

  // ---- discoveries (SPEC §10) ---------------------------------------------------------------
  'find:found': { id: number; duplicate: boolean; coins: number; x: number; y: number };
  'fossil:found': { set: number; piece: number; duplicate: boolean; coins: number };
  'fossil:setComplete': { set: number };
  'room:discovered': { roomId: number; x: number; y: number };
  'room:chest': { roomId: number; coins: number; ore: number };
  certificate: { depth: number };

  // ---- characters (SPEC §11-12) --------------------------------------------------------------
  'inspector:say': { key: string; trigger: string; priority: boolean; params?: Record<string, string | number> };
  /** The Inspector's line shown inside a discovery card (find / room), never in the bubble (QA R2-07). */
  'inspector:card': { key: string; kind: 'find' | 'room'; id: number };
  /** The Inspector's first-sell / first-purchase line, shown in the hub's strip, never in the bubble (QA R3-06). */
  'inspector:hub': { key: string; trigger: string };
  /**
   * Roadmap Phase 8: full = the big stamp (the first ever, or a record trip: the best grade score
   * so far); otherwise a short stamp in the corner that does not hold up the hub. record = this
   * trip beat the best score (never on the first stamp). Both default to the big stamp when absent.
   */
  'grade:stamped': { grade: Grade; verdictKey: string; full?: boolean; record?: boolean };
  'gerald:seen': Record<string, never>;
  'gerald:snore': { strength: number };
  'gerald:knock': { strength: number; synced: boolean };
  'rebirth:request': Record<string, never>;
  'rebirth:cinematicStart': Record<string, never>;
  'rebirth:done': { rebirths: number; fieldNumber: number };

  // ---- rivals & events (SPEC §8-9) ------------------------------------------------------------
  /** crewId = rival index 0..6 (RIVAL_LANES order, same as BoardRow.id), NOT a CREWS index: use rivals.nameOf(crewId). */
  'rival:overtake': { crewId: number; byPlayer: boolean; bonus: number };
  'event:start': { kind: EventKind; endsAt: number };
  'event:end': { kind: EventKind };
  /** Wendy begins her pass. y = top row of her 2-row tunnel. */
  'wendy:start': { y: number; durationS: number };
  'wendy:end': { y: number; cleared: number };

  // ---- ui / platform -------------------------------------------------------------------
  'ui:panel': { panel: PanelId; open: boolean };
  'hint:show': { id: string };
  'hint:hide': { id: string };
  toast: { key: string; params?: Record<string, string | number>; tone?: 'info' | 'good' | 'epic' | 'warn' };
  'ad:requested': { type: 'midgame' | 'rewarded'; placement?: RewardedPlacement };
  'ad:started': { type: 'midgame' | 'rewarded' };
  'ad:finished': { type: 'midgame' | 'rewarded'; placement?: RewardedPlacement; rewarded: boolean };
  'ad:error': { type: 'midgame' | 'rewarded'; placement?: RewardedPlacement; code: string };
  'ads:hiddenChanged': { hidden: boolean; until: number; reason: AdsHiddenReason | null };
  'reward:granted': { placement: RewardedPlacement };
  'oreBoost:changed': { active: boolean; until: number };
  happytime: { reason: 'mythic' | 'fossilSet' | 'rebirth' | 'motherLode' };
  'save:request': { reason: string; immediate?: boolean };

  // ---- Roadmap Phase 3: reasons to return ------------------------------------------------
  /** A solid cell changed without breaking (the Mother Lode geode placed or cleared): renderers rebuild it. */
  'cell:changed': { x: number; y: number };
  // Lane O, Work Orders. slot: 0..ORDER_DAILY-1 daily, ORDER_SLOTS-1 weekly. def: ORDER_DEFS index.
  'orders:rolled': { day: number; week: number; daily: boolean; weekly: boolean };
  'order:progress': { slot: number; def: number; progress: number; target: number };
  'order:done': { slot: number; def: number };
  'order:claimed': { slot: number; def: number; coins: number; eggTokens: number; stampNew: boolean };
  // Lane P: P2 rooms, Mother Lode, pet merging.
  /** A temple chime rang. step = chimes lit so far in this attempt; ok=false resets the sequence. */
  'temple:chime': { x: number; y: number; note: number; step: number; ok: boolean };
  'temple:solved': { roomId: number; x: number; y: number };
  'snack:found': { count: number; total: number };
  /** A Mother Lode geode appeared at (x, y); the nemesis reaches it at endsAt (wall ms). */
  'lode:spawned': { x: number; y: number; endsAt: number };
  /** The race ended: byPlayer = the player broke the geode first (coins paid); else the nemesis took it. */
  'lode:ended': { byPlayer: boolean; coins: number; x: number; y: number };
  'pet:merged': { petId: number; species: number; rarity: number; stars: number; consumed: number[] };
  // Lane G: Gerald finale, rebirth twists.
  'finale:start': Record<string, never>;
  /** One beat of the finale set piece (lane G names the beats, e.g. 'feed', 'roll', 'roar'). */
  'finale:beat': { beat: string; step: number };
  'finale:done': { keepsake: number; eggTokens: number };
  'twist:picked': { twist: TwistId };
  // Lanes may add events below their own marker only (Edit, never rewrite the file).
  // [P3-O events]
  // [P3-P events]
  // [P3-G events]
  /** The Rebirth tab's Wake Gerald (confirmed): start the finale set piece; it ends in the rebirth cinematic. */
  'finale:request': Record<string, never>;
  /** secondWendy twist: Wendy's twin starts a pass at row y ('wendy:start' follows at once). */
  'twist:sister': { y: number };
  // [P3-V events]

  // ---- Roadmap Phase 4: presentation ----------------------------------------------------------
  /** The hatch overlay revealed the pet (the fanfare plays on this, not at a fixed time). */
  'hatch:reveal': { species: number; rarity: number };
  /** Render finished the pet and find portraits (RenderApi.petPortrait / findPortrait): UIs refresh. */
  'portraits:ready': Record<string, never>;
  // Lanes may add events below their own marker only (Edit, never rewrite the file).
  // [P4-S events]
  // [P4-H events]
  /**
   * Lane H: the hatch overlay's timeline (src/ui/panels/hatch.ts), for the 3D stage
   * (src/render/hatchStage.ts) and the sounds. 'egg': a hatch starts (species and rarity are already
   * rolled); 'step': the rarity build-up reached `step` (0 = Common, up to `rarity`); 'crack': the
   * shell cracks; 'end': the last queued hatch closed. The reveal itself is 'hatch:reveal'.
   * stage = the 3D stage shows it (false: the overlay's 2D sticker; no WebGL, or not on the lawn).
   */
  'hatch:stage': { phase: 'egg' | 'step' | 'crack' | 'end'; kind: EggKind; species: number; rarity: number; step: number; stage: boolean };
  /** Debug (__dh.hatch): play a hatch reveal without hatching anything (no pet, save, order or line). */
  'hatch:preview': { kind: EggKind; species: number; rarity: number; sticker: boolean };
  // [P4-F events]
  'audio:muted': { muted: boolean };
  'game:paused': { paused: boolean; reason: string };

  // ---- Roadmap Phase 7: Dig Fever (src/fever) ----------------------------------------------------
  /** The Fever meter just filled: it can be fired (F, or the big button). */
  'fever:ready': Record<string, never>;
  /** Dig Fever started at the miner's cell (x, y); it burns durationS. n = Fevers fired ever (stats.fevers). */
  'fever:start': { durationS: number; x: number; y: number; n: number };
  /** Dig Fever ran out. cracked = cells its 3-wide tunnel cracked open. */
  'fever:end': { cracked: number };

  // ---- Roadmap Phase 8: Ride Catch (src/catch), rival cages ------------------------------------
  /**
   * A gem (kind 0) or coin bag (kind 1) appeared beside your cage on a ride up; it crosses the cage
   * at game second crossAt, coming from side -1 (left) or 1 (right). first = this ride's first item.
   */
  'catch:spawn': { slot: number; kind: number; side: number; crossAt: number; first: boolean };
  /** Caught (Space, a click or a tap as it crossed the cage). value = coins paid; (x, y) world; n = catches ever. */
  'catch:caught': { slot: number; kind: number; perfect: boolean; value: number; x: number; y: number; n: number };
  /** It crossed the cage and drifted away. */
  'catch:missed': { slot: number; kind: number };
  /** A press with nothing crossing the cage: presses are ignored for BALANCE.rideCatch.whiffLockS. */
  'catch:whiff': Record<string, never>;
  /** A catch press while the ride's rewarded Skip offer holds the catch back: the overlay declines the offer. */
  'catch:wanted': Record<string, never>;
  /** A rival crew's cage rides beside yours (render-only). ahead = that crew is deeper than your hole as the cages come level. */
  'rival:pace': { lane: number; crewId: number; ahead: boolean; diffM: number; x: number; y: number }; // x, y: the crew's cage (world)
}

export type EventName = keyof GameEvents;
export type Listener<K extends EventName> = (payload: GameEvents[K]) => void;

export class EventBus {
  private map = new Map<EventName, Listener<never>[]>();
  /** Set by tests to rethrow listener errors instead of logging them. */
  strict = false;

  on<K extends EventName>(name: K, fn: Listener<K>): () => void {
    let arr = this.map.get(name);
    if (!arr) this.map.set(name, (arr = []));
    arr.push(fn as Listener<never>);
    return () => this.off(name, fn);
  }

  once<K extends EventName>(name: K, fn: Listener<K>): () => void {
    const off = this.on(name, (p) => {
      off();
      fn(p);
    });
    return off;
  }

  off<K extends EventName>(name: K, fn: Listener<K>): void {
    const arr = this.map.get(name);
    if (!arr) return;
    const i = arr.indexOf(fn as Listener<never>);
    if (i >= 0) arr.splice(i, 1);
  }

  emit<K extends EventName>(name: K, payload: GameEvents[K]): void {
    const arr = this.map.get(name);
    if (!arr || arr.length === 0) return;
    // Iterate a stable length: listeners added during emit run next time.
    for (let i = 0, n = arr.length; i < n && i < arr.length; i++) {
      const fn = arr[i] as unknown as Listener<K>;
      if (this.strict) fn(payload);
      else {
        try {
          fn(payload);
        } catch (err) {
          console.error(`[bus] listener for "${name}" threw`, err);
        }
      }
    }
  }

  listenerCount(name: EventName): number {
    return this.map.get(name)?.length ?? 0;
  }

  clear(): void {
    this.map.clear();
  }
}
