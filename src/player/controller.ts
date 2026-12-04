/**
 * Lane B. PlayerApi: movement, digging, lift, depth tracking (SPEC §2, §3, §5, §13).
 *
 * Movement (SPEC §2): grid cells with smooth interpolation, no physics. Underground the miner falls
 * whenever the cell below is open (Void: x0.3), walks left/right, never jumps; in the Void, holding
 * ↑ floats up one block per 0.5 s. The surface row (y = -1) is a solid lawn: the miner walks it
 * within DIG_MIN_X..DIG_MAX_X and only enters the hole by digging/dropping down (DECISIONS.md).
 *
 * Digging target priority (SPEC §2): mouse pointer (adjacent cell, or the direction it points) →
 * sideways when walking into a solid block → down while dig-down is held. See digging.ts.
 *
 * Lift (SPEC §5): callLift() (or the lift key) underground → 'lift:called', cage instantly at the
 * miner, ride up for economy.rideSeconds(depth) (≤ 12 s since Roadmap Phase 2) with no control → 'lift:arrived'
 * {surface} → auto-walk to the sell stand → 'surface:arrived' (trip summary). rideDown() walks to
 * the shaft column and rides back to the return point: the deeper of where the lift was called
 * (if that is no longer open, the deepest open cell of that column) and the deepest open cell
 * reachable from the lawn in any diggable column (SPEC §5 "your deepest point") → 'lift:arrived'
 * {depth}. skipRide() finishes a ride instantly ('lift:rideSkipped'). Leaving the surface (first
 * dig into row 0, a drop into the hole, rideDown, or a debug teleport) → 'surface:left' and
 * state.trip = newTrip(depth).
 *
 * Arrival hold (QA R1-04): from a ride's surface arrival until the hub has opened and closed (or
 * rideDown() is called), dig, walk and lift-key input is ignored, so a key held through the
 * arrival can never start a new shaft at the sell stand, lose the sale or move the return point.
 * A failsafe releases it if no hub opens (PLAYER_TUNING.arrivalHoldMaxS of simulated time).
 *
 * Lawn dig (QA R2-03): after the hold, dig-down input on the lawn (Space, the dig key, a click or
 * hold below the miner) never starts a second shaft while a return point exists: over the shaft
 * that leads to it the miner drops in when falling is no slower than the lift (a fresh hole, a
 * shallow shaft), otherwise, and anywhere else, it is rideDown() (the hub's Ride down). Only a
 * lawn with no open shaft (a fresh field, after a rebirth) digs a new hole. The lift key on the
 * lawn is rideDown() too.
 *
 * First hole (QA R3-01): on such a fresh lawn the first hole is always dug at SPAWN_X, the FTUE
 * column (duck, first ore, worm). Any dig-down input there (Space/S/↓, the dig button, a touch
 * hold, a click below the grass wherever it points, a new click on the miner) walks the miner to
 * SPAWN_X first, the way Ride down walks to the lift, then digs. Walking the lawn stays free; a
 * pointer held on the grass beside the miner walks him there but that press never digs there
 * (review of QA R3-01: nor does he walk toward a click below the grass first and then turn back).
 * The input that started the first dig stays a dig until he is in the hole: held A/D or a
 * still-held pointer never pull him off the column (no oscillation).
 *
 * Buried Rooms (QA R2-02): arriving in any open cell of a room takes all of that room's loot
 * (world/roomLoot.ts), whichever column the miner came in by.
 *
 * state.player.{x,y} always holds the last settled cell (saved); rides update it on arrival.
 * Zero allocation per step: payload objects and scratch values are reused.
 */
import type { Ctx } from '../core/context';
import { emptyCell, type DamagedCellView, type LiftView, type PlayerApi, type PlayerMode } from '../core/contracts';
import type { GameEvents } from '../core/events';
import { DIG_MAX_X, DIG_MIN_X, SPAWN_X, SURFACE_LAYOUT, SURFACE_Y, depthOfRow, layerOfRow } from '../core/field';
import { LAYER, type RarityId } from '../core/ids';
import { newTrip, type GameState } from '../core/state';
import { collectRoomLoot } from '../world/roomLoot';
import { DepthTracker } from './depth';
import { DIG_INVALID, Digger } from './digging';
import { LiftRide } from './lift';
import { Mover } from './movement';
import { PLAYER_TUNING } from './tuning';

const AUTO_NONE = 0;
const AUTO_SELL = 1;
const AUTO_RIDE = 2;
/** QA R3-01: walk to SPAWN_X to dig the first hole of a fresh lawn (reported as a plain 'walk'). */
const AUTO_FIRST_DIG = 3;

export interface PlayerInternals {
  mover: Mover;
  digger: Digger;
  ride: LiftRide;
  depth: DepthTracker;
}

export type PlayerImpl = PlayerApi & { readonly internals: PlayerInternals };

function clampCol(x: number): number {
  const v = Math.round(x);
  return v < DIG_MIN_X ? DIG_MIN_X : v > DIG_MAX_X ? DIG_MAX_X : v;
}

export function createPlayer(ctx: Ctx): PlayerImpl {
  const b = ctx.balance;
  const mover = new Mover();
  const digger = new Digger(ctx);
  const ride = new LiftRide();
  const depth = new DepthTracker(ctx);

  let cellX = SPAWN_X;
  let cellY = SURFACE_Y;
  /** Integer cage row while riding (what x/y/depth() report). */
  let rideRow = SURFACE_Y;
  let facing: -1 | 1 = 1;
  let moveMode: PlayerMode = 'idle';
  let frozen = false;
  let autoWalk = AUTO_NONE;
  let autoWalkCol = SPAWN_X;
  let rideTargetX = SPAWN_X;
  let rideTargetY = 0;
  /** 'surface:left' already sent for this surface visit. */
  let leftSurface = false;
  let lastState: GameState | null = null;
  let started = false;
  /** Check (once, on the first step after adopting a state) that the miner is not inside rock. */
  let needsCheck = true;
  /** Arrival hold (see header): input ignored from a ride's surface arrival until the hub closes. */
  let arrivalHold = false;
  /** The hub opened during the current hold (its close ends the hold). */
  let holdHubSeen = false;
  /** Failsafe seconds left while no hub has opened. */
  let holdLeftS = 0;
  /**
   * QA R3-01: the first hole of a fresh lawn is under way (walking to SPAWN_X or digging there).
   * While the input that started it is held it stays a dig at SPAWN_X; cleared once that input is
   * released or the miner is underground.
   */
  let firstDig = false;
  /** The pointer press being held walked the miner along the lawn (QA R3-01: then it is no dig there). */
  let pointerWalked = false;

  // Continuous positions (cell units) at the previous and current step, for interpolation.
  let prevX = SPAWN_X;
  let prevY = SURFACE_Y;
  let curX = SPAWN_X;
  let curY = SURFACE_Y;
  let renderX = SPAWN_X + 0.5;
  let renderY = -(SURFACE_Y + 0.5);

  const movedEv: GameEvents['player:moved'] = { x: 0, y: 0 };
  const calledEv: GameEvents['lift:called'] = { fromDepth: 0 };
  const rideStartEv: GameEvents['lift:rideStart'] = { dir: 'up', durationS: 0, toRow: SURFACE_Y };
  const skippedEv: GameEvents['lift:rideSkipped'] = { dir: 'up' };
  const arrivedEv: GameEvents['lift:arrived'] = { where: 'surface', depth: 0 };
  const surfaceArrivedEv: GameEvents['surface:arrived'] = { depthGained: 0, oreValue: 0, finds: 0, maxDepth: 0 };
  const surfaceLeftEv: GameEvents['surface:left'] = {};
  const shovedEv: GameEvents['player:shoved'] = { fromX: 0, toX: 0, y: 0 };
  const floatEv: GameEvents['void:float'] = { x: 0, y: 0 };
  const digStartEv: GameEvents['player:digStart'] = {};
  const lootScratch = emptyCell();

  /** Adopt state.player (factory + whenever ctx.state is replaced). No other systems touched. */
  function adoptPosition(st: GameState): void {
    let x = st.player.x;
    let y = st.player.y;
    x = Number.isFinite(x) ? clampCol(x) : SPAWN_X;
    y = Number.isFinite(y) && y >= 0 ? Math.floor(y) : SURFACE_Y;
    st.player.x = x;
    st.player.y = y;
    cellX = x;
    cellY = y;
    rideRow = y;
    mover.snap(x, y);
    prevX = curX = x;
    prevY = curY = y;
    renderX = x + 0.5;
    renderY = -(y + 0.5);
    ride.end();
    autoWalk = AUTO_NONE;
    moveMode = 'idle';
    leftSurface = y >= 0;
    arrivalHold = false;
    firstDig = false;
    pointerWalked = false;
    digger.reset();
    depth.reset();
    started = false;
  }

  function startArrivalHold(): void {
    arrivalHold = true;
    holdHubSeen = false;
    holdLeftS = PLAYER_TUNING.arrivalHoldMaxS;
  }

  // The hub opening and then closing ends the arrival hold (gameplay is paused while it is open).
  ctx.bus.on('ui:panel', (p) => {
    if (!arrivalHold || p.panel !== 'hub') return;
    if (p.open) holdHubSeen = true;
    else if (holdHubSeen) arrivalHold = false;
  });

  function syncState(): void {
    const st = ctx.state;
    if (st !== lastState) {
      lastState = st;
      adoptPosition(st);
      needsCheck = true;
    }
    if (needsCheck) {
      needsCheck = false;
      // Never stand inside rock (corrupt save or regenerated field).
      if (cellY >= 0 && ctx.world.isSolid(cellX, cellY)) ctx.world.breakCell(cellX, cellY, 'debug');
    }
  }

  /**
   * The miner leaves the surface: the first time per surface visit emits 'surface:left' and starts
   * a new trip; later calls only restart the trip when resetTrip (rideDown/teleport set the start depth).
   */
  function leaveSurface(depthM: number, resetTrip: boolean): void {
    if (!leftSurface) {
      leftSurface = true;
      ctx.state.trip = newTrip(depthM);
      ctx.bus.emit('surface:left', surfaceLeftEv);
      return;
    }
    if (resetTrip) ctx.state.trip = newTrip(depthM);
  }

  /** The miner now stands in (x, y). */
  function arrive(x: number, y: number): void {
    cellX = x;
    cellY = y;
    const st = ctx.state;
    st.player.x = x;
    st.player.y = y;
    // Castings stay on the floor while the backpack is full (they would only be thrown away).
    if (y >= 0 && st.backpack.count < ctx.economy.backpackCapacity()) {
      const r = ctx.world.takePickup(x, y);
      if (r >= 0) ctx.economy.collectOre(x, y, r as RarityId, layerOfRow(y));
    }
    depth.row(y, true);
    movedEv.x = x;
    movedEv.y = y;
    ctx.bus.emit('player:moved', movedEv);
    // QA R2-02: inside a Buried Room the miner takes all of its loot, whichever column they came in by.
    if (y >= 0) collectRoomLoot(ctx.world, x, y, lootScratch);
  }

  function finishMoveNow(): void {
    if (!mover.moving) return;
    const tx = mover.toX;
    const ty = mover.toY;
    mover.snap(tx, ty);
    arrive(tx, ty);
  }

  /** Start a move and spend `budget` on it; returns leftover seconds if it already finished, else -1. */
  function startMove(tx: number, ty: number, speed: number, budget: number, mode: PlayerMode): number {
    moveMode = mode;
    const r = mover.start(tx, ty, speed, budget);
    if (r >= 0) arrive(tx, ty);
    return r;
  }

  function voidStartRow(): number {
    return b.layers[LAYER.Void].startDepth;
  }

  function fallSpeed(y: number): number {
    const base = b.movement.fallCellsPerS;
    return y >= voidStartRow() ? base * b.mechanics.void.fallMult : base;
  }

  function doDig(tx: number, ty: number, budget: number): boolean {
    const was = digger.digging;
    const res = digger.dig(tx, ty, budget);
    if (res === DIG_INVALID) return false;
    moveMode = 'dig';
    if (!was) ctx.bus.emit('player:digStart', digStartEv);
    return true;
  }

  /** Free control while standing still. Returns leftover seconds if a move completed in-step, else -1. */
  function decide(budget: number): number {
    const x = cellX;
    const y = cellY;
    const world = ctx.world;
    const inp = ctx.input.state;
    const surface = y < 0;

    // Gravity / Void float.
    if (!surface) {
      const vStart = voidStartRow();
      const inVoid = y >= vStart;
      if (inVoid && inp.up) {
        if (y - 1 >= vStart && !world.isSolid(x, y - 1)) {
          digger.release();
          floatEv.x = x;
          floatEv.y = y - 1;
          ctx.bus.emit('void:float', floatEv);
          return startMove(x, y - 1, 1 / b.mechanics.void.floatIntervalS, budget, 'float');
        }
        // Hovering under a ceiling: no fall, the miner may still walk or dig.
      } else if (!world.isSolid(x, y + 1)) {
        digger.release();
        return startMove(x, y + 1, fallSpeed(y + 1), budget, 'fall');
      }
    }

    // Intent: pointer first (SPEC §2 priority), else keys.
    let dir = 0;
    let down = false;
    let pointed = false;
    const pc = inp.pointerHeld ? inp.pointerCell : null;
    if (!pc) pointerWalked = false;
    if (pc) {
      const dx = pc.x - x;
      const dy = pc.y - y;
      const adx = dx < 0 ? -dx : dx;
      // QA R3-01: on a fresh lawn a pointer anywhere below the grass is a dig (the first hole is at
      // SPAWN_X wherever it points), so the miner never walks toward it first and then turns back.
      if (dy > 0 ? dy >= adx || (surface && freshLawn()) : dx === 0 && dy === 0) {
        // QA R3-01: on a fresh lawn, the grass cell this pointer press walked the miner to (his own
        // cell, off the spawn column) only walked him there: it is not a dig there. A new press on
        // him is a dig, and keys still count.
        if (!(surface && dy === 0 && pointerWalked && x !== SPAWN_X && !firstDig && freshLawn())) {
          down = true;
          pointed = true;
        }
      } else if (dx !== 0) {
        dir = dx > 0 ? 1 : -1;
        pointed = true;
        if (surface) pointerWalked = true;
      }
    }
    if (!pointed) {
      dir = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
      down = inp.digDown;
    }

    // QA R3-01: the first hole of a fresh lawn is dug at SPAWN_X (see header). The dig input that
    // started it keeps it a dig there until the miner is in the hole: held A/D do not walk him off
    // and a still-held pointer is not re-read as a walk.
    if (surface) {
      if (firstDig && (inp.digDown || inp.pointerHeld)) {
        dir = 0;
        down = true;
      } else {
        firstDig = false;
        if (down && freshLawn()) {
          firstDig = true;
          dir = 0;
        }
      }
      if (firstDig && x !== SPAWN_X && freshLawn()) {
        digger.release();
        beginAutoWalk(SPAWN_X, AUTO_FIRST_DIG);
        return -1;
      }
    } else firstDig = false;

    if (dir !== 0) {
      facing = dir > 0 ? 1 : -1;
      const tx = x + dir;
      if (tx >= DIG_MIN_X && tx <= DIG_MAX_X) {
        if (surface || !world.isSolid(tx, y)) {
          digger.release();
          return startMove(tx, y, surface ? b.movement.surfaceWalkCellsPerS : b.movement.walkCellsPerS, budget, 'walk');
        }
        if (doDig(tx, y, budget)) return -1;
      }
    }

    if (down) {
      const ty = y + 1;
      // QA R2-03: on the lawn, dig input never starts a second shaft while there is a return point.
      // Standing right over the shaft that leads to it, the miner drops in (the hole they just dug
      // from a fresh lawn, or a shallow shaft) when the fall is no slower than the lift ride;
      // otherwise, and anywhere else, it is the hub's Ride down (walk to the shaft, ride to the
      // deepest point). Only a lawn with no open shaft at all (a fresh field, after a rebirth) digs
      // a new hole.
      if (surface && resolveReturn()) {
        const dropS = (rideTargetY - y) / b.movement.fallCellsPerS;
        if (rideTargetX === x && !world.isSolid(x, ty) && openRunBottom(x) === rideTargetY && dropS <= rideDuration(depthOfRow(rideTargetY), 'down')) {
          // Dropping back into your own shaft: the trip starts where you land (Hole Grade depth gained).
          leaveSurface(depthOfRow(rideTargetY), false);
          digger.release();
          return startMove(x, ty, fallSpeed(ty), budget, 'fall');
        }
        if (api.rideDown()) return -1;
      }
      if (world.isSolid(x, ty)) {
        if (surface) leaveSurface(0, false);
        if (doDig(x, ty, budget)) return -1;
      }
    }

    digger.release();
    moveMode = 'idle';
    return -1;
  }

  function stepFree(dt: number): void {
    let budget = dt;
    if (mover.moving) {
      const rest = mover.step(budget);
      if (rest < 0) return;
      arrive(mover.toX, mover.toY);
      budget = rest;
    }
    for (let guard = 0; guard < 4; guard++) {
      const r = decide(budget);
      if (r <= 0) return;
      budget = r;
    }
  }

  /** Roadmap Phase 2: rides down are faster (economy.rideSeconds 'down', capped at maxRideDownS). */
  function rideDuration(depthM: number, dir: 'up' | 'down'): number {
    const s = ctx.economy.rideSeconds(depthM, dir);
    const cap = dir === 'down' ? b.lift.maxRideDownS : b.lift.maxRideS;
    const v = Number.isFinite(s) && s > 0 ? s : 0;
    return v < cap ? v : cap;
  }

  function beginAutoWalk(col: number, then: number): void {
    autoWalk = then;
    autoWalkCol = clampCol(col);
    if (cellX === autoWalkCol && !mover.moving) completeAutoWalk();
  }

  function completeAutoWalk(): void {
    const then = autoWalk;
    autoWalk = AUTO_NONE;
    moveMode = 'idle';
    if (then === AUTO_SELL) {
      const st = ctx.state;
      st.stats.trips += 1;
      const trip = st.trip;
      surfaceArrivedEv.depthGained = Math.max(0, trip.maxDepth - trip.startDepth);
      surfaceArrivedEv.oreValue = trip.oreValue;
      surfaceArrivedEv.finds = trip.finds;
      surfaceArrivedEv.maxDepth = trip.maxDepth;
      ctx.bus.emit('surface:arrived', surfaceArrivedEv);
    } else if (then === AUTO_RIDE) {
      startRideDown();
    }
  }

  function stepAutoWalk(dt: number): void {
    let budget = dt;
    for (let guard = 0; guard < 4; guard++) {
      if (mover.moving) {
        const r = mover.step(budget);
        if (r < 0) return;
        arrive(mover.toX, mover.toY);
        budget = r;
      }
      if (cellX === autoWalkCol) {
        completeAutoWalk();
        return;
      }
      const dir: -1 | 1 = autoWalkCol > cellX ? 1 : -1;
      facing = dir;
      moveMode = 'walk';
      const r = mover.start(cellX + dir, cellY, b.lift.autoWalkCellsPerS, budget);
      if (r < 0) return;
      arrive(cellX + dir, cellY);
      budget = r;
    }
  }

  function startRideDown(): void {
    const d = depthOfRow(rideTargetY);
    const dur = rideDuration(d, 'down');
    ride.begin('down', SURFACE_Y, rideTargetY, dur);
    rideRow = SURFACE_Y;
    moveMode = 'idle';
    rideStartEv.dir = 'down';
    rideStartEv.durationS = dur;
    rideStartEv.toRow = rideTargetY;
    ctx.bus.emit('lift:rideStart', rideStartEv);
  }

  function finishRide(): void {
    const dir = ride.view.state;
    ride.end();
    if (dir === 'up') {
      mover.snap(cellX, SURFACE_Y);
      rideRow = SURFACE_Y;
      arrive(cellX, SURFACE_Y);
      leftSurface = false;
      startArrivalHold();
      arrivedEv.where = 'surface';
      arrivedEv.depth = 0;
      ctx.bus.emit('lift:arrived', arrivedEv);
      beginAutoWalk(SURFACE_LAYOUT.sellStandCol, AUTO_SELL);
    } else {
      mover.snap(rideTargetX, rideTargetY);
      rideRow = rideTargetY;
      arrive(rideTargetX, rideTargetY);
      moveMode = 'idle';
      arrivedEv.where = 'depth';
      arrivedEv.depth = depthOfRow(rideTargetY);
      ctx.bus.emit('lift:arrived', arrivedEv);
    }
  }

  function stepRide(dt: number): void {
    if (ride.step(dt)) {
      finishRide();
      return;
    }
    const r = Math.round(ride.rowF());
    if (r !== rideRow) {
      rideRow = r;
      depth.row(r, false);
    }
  }

  /** Deepest open row of column x reachable straight down from the lawn (-1 if row 0 is solid). */
  function openRunBottom(x: number): number {
    const world = ctx.world;
    const max = PLAYER_TUNING.maxColumnScanRows;
    let y = -1;
    while (y + 1 < max && !world.isSolid(x, y + 1)) y++;
    return y;
  }

  /**
   * Return point for rideDown (see header). Writes rideTargetX/Y; false if there is no open cell.
   * The lift-call point wins ties, so a player who called the lift from a side tunnel goes back there.
   */
  function resolveReturn(): boolean {
    const st = ctx.state;
    const world = ctx.world;
    let tx = st.player.returnX;
    tx = Number.isFinite(tx) ? clampCol(tx) : SPAWN_X;
    const ty = st.player.returnY;
    let bestX = tx;
    let bestY = -1;
    if (Number.isFinite(ty) && ty >= 0 && !world.isSolid(tx, Math.floor(ty))) bestY = Math.floor(ty);
    else bestY = openRunBottom(tx);
    // The deepest shaft of the field (SPEC §5): a newer shallow shaft never orphans the deep one.
    for (let x = DIG_MIN_X; x <= DIG_MAX_X; x++) {
      const y = openRunBottom(x);
      if (y > bestY) {
        bestX = x;
        bestY = y;
      }
    }
    if (bestY < 0) return false;
    rideTargetX = bestX;
    rideTargetY = bestY;
    return true;
  }

  /**
   * QA R3-01: no open shaft and no open return point (a fresh field, or after a rebirth), so the next
   * hole is the first one. Exactly !resolveReturn() (a column's open run starts at row 0), without its
   * shaft scans or side effects.
   */
  function freshLawn(): boolean {
    const world = ctx.world;
    for (let x = DIG_MIN_X; x <= DIG_MAX_X; x++) if (!world.isSolid(x, 0)) return false;
    const st = ctx.state;
    const ty = st.player.returnY;
    if (!Number.isFinite(ty) || ty < 0) return true;
    const rx = st.player.returnX;
    return world.isSolid(Number.isFinite(rx) ? clampCol(rx) : SPAWN_X, Math.floor(ty));
  }

  function canStepInto(x: number, y: number): boolean {
    return x >= DIG_MIN_X && x <= DIG_MAX_X && !ctx.world.isSolid(x, y);
  }

  function updateCur(): void {
    if (ride.riding) {
      curX = cellX;
      curY = ride.rowF();
    } else {
      curX = mover.posX;
      curY = mover.posY;
    }
  }

  // Initial position from the (possibly loaded) state; world checks wait for the first update.
  adoptPosition(ctx.state);
  lastState = ctx.state;
  needsCheck = true;

  const api: PlayerImpl = {
    internals: { mover, digger, ride, depth },

    get x(): number {
      return cellX;
    },
    get y(): number {
      return ride.riding ? rideRow : cellY;
    },
    get renderX(): number {
      return renderX;
    },
    get renderY(): number {
      return renderY;
    },
    get facing(): -1 | 1 {
      return facing;
    },
    get mode(): PlayerMode {
      if (ride.riding) return 'lift';
      if (frozen) return 'frozen';
      // The first-hole walk (QA R3-01) is the player's own walk to the dig spot: touch controls and
      // the shop button stay up for it (the UI hides them for the lift's auto-walks).
      if (autoWalk === AUTO_FIRST_DIG) return 'walk';
      if (autoWalk !== AUTO_NONE) return 'autoWalk';
      return moveMode;
    },
    get atSurface(): boolean {
      return cellY < 0 && !ride.riding;
    },
    get digTarget(): { x: number; y: number; progress: number } | null {
      return digger.digging ? digger.target : null;
    },
    damaged(out: DamagedCellView[]): number {
      return digger.damaged(out);
    },
    get lift(): LiftView {
      return ride.view;
    },

    depth(): number {
      return depthOfRow(ride.riding ? rideRow : cellY);
    },

    update(dt: number): void {
      syncState();
      prevX = curX;
      prevY = curY;
      if (!started) {
        started = true;
        depth.row(cellY, true);
      }
      const liftPressed = ctx.input.consumeLift();
      if (ride.riding) stepRide(dt);
      else if (autoWalk !== AUTO_NONE) stepAutoWalk(dt);
      else if (frozen) digger.release();
      else if (arrivalHold) {
        // Lift arrival -> grade -> hub: presses are swallowed (no new shaft, no lost sale).
        digger.release();
        moveMode = 'idle';
        if (!holdHubSeen) {
          holdLeftS -= dt > 0 ? dt : 0;
          if (holdLeftS <= 0) arrivalHold = false;
        }
      } else {
        if (liftPressed) {
          if (cellY < 0) api.rideDown();
          else api.callLift();
        }
        if (!ride.riding && autoWalk === AUTO_NONE) stepFree(dt);
      }
      updateCur();
    },

    interpolate(alpha: number): void {
      const a = alpha < 0 ? 0 : alpha > 1 ? 1 : alpha;
      renderX = prevX + (curX - prevX) * a + 0.5;
      renderY = -(prevY + (curY - prevY) * a + 0.5);
    },

    callLift(): boolean {
      if (ride.riding || autoWalk !== AUTO_NONE || frozen) return false;
      finishMoveNow();
      if (cellY < 0) return false;
      digger.release();
      const st = ctx.state;
      const d = depthOfRow(cellY);
      st.player.returnX = cellX;
      st.player.returnY = cellY;
      calledEv.fromDepth = d;
      ctx.bus.emit('lift:called', calledEv);
      const dur = rideDuration(d, 'up');
      ride.begin('up', cellY, SURFACE_Y, dur);
      rideRow = cellY;
      moveMode = 'idle';
      rideStartEv.dir = 'up';
      rideStartEv.durationS = dur;
      rideStartEv.toRow = SURFACE_Y;
      ctx.bus.emit('lift:rideStart', rideStartEv);
      return true;
    },

    rideDown(): boolean {
      if (ride.riding || autoWalk !== AUTO_NONE || frozen || cellY >= 0) return false;
      finishMoveNow();
      if (!resolveReturn()) return false;
      arrivalHold = false; // an explicit Ride down ends the arrival hold
      firstDig = false;
      digger.release();
      leaveSurface(depthOfRow(rideTargetY), true);
      beginAutoWalk(rideTargetX, AUTO_RIDE);
      return true;
    },

    skipRide(): void {
      if (!ride.riding) return;
      skippedEv.dir = ride.view.state === 'down' ? 'down' : 'up';
      ctx.bus.emit('lift:rideSkipped', skippedEv);
      finishRide();
      updateCur();
      prevX = curX;
      prevY = curY;
    },

    shove(dir: -1 | 1): void {
      if (ride.riding || autoWalk !== AUTO_NONE || cellY < 0) return;
      finishMoveNow();
      let d: number = dir;
      if (!canStepInto(cellX + d, cellY)) {
        d = -d;
        if (!canStepInto(cellX + d, cellY)) return;
      }
      digger.release();
      shovedEv.fromX = cellX;
      shovedEv.toX = cellX + d;
      shovedEv.y = cellY;
      ctx.bus.emit('player:shoved', shovedEv);
      startMove(cellX + d, cellY, PLAYER_TUNING.shoveCellsPerS, 0, 'walk');
    },

    teleport(x: number, y: number): void {
      syncState();
      const world = ctx.world;
      let tx = Number.isFinite(x) ? clampCol(x) : SPAWN_X;
      const ty = Number.isFinite(y) && y >= 0 ? Math.floor(y) : SURFACE_Y;
      const wasSurface = cellY < 0 && !ride.riding;
      ride.end();
      autoWalk = AUTO_NONE;
      arrivalHold = false;
      firstDig = false;
      digger.reset();
      if (ty >= 0) {
        // Prefer a column with a floor so the miner stays at the requested depth.
        if (!world.isSolid(tx, ty + 1)) {
          for (let k = 1; k <= DIG_MAX_X - DIG_MIN_X; k++) {
            const l = tx - k;
            const r = tx + k;
            if (l >= DIG_MIN_X && world.isSolid(l, ty + 1)) {
              tx = l;
              break;
            }
            if (r <= DIG_MAX_X && world.isSolid(r, ty + 1)) {
              tx = r;
              break;
            }
          }
        }
        if (world.isSolid(tx, ty)) world.breakCell(tx, ty, 'debug');
        if (wasSurface) leaveSurface(depthOfRow(ty), true);
      } else {
        leftSurface = false;
      }
      mover.snap(tx, ty);
      rideRow = ty;
      moveMode = 'idle';
      arrive(tx, ty);
      prevX = curX = tx;
      prevY = curY = ty;
      renderX = tx + 0.5;
      renderY = -(ty + 0.5);
    },

    setFrozen(on: boolean): void {
      frozen = on;
      if (on) {
        digger.release();
        if (!ride.riding && autoWalk === AUTO_NONE) finishMoveNow();
      }
    },
  };
  return api;
}
