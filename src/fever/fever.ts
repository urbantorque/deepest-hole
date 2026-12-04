/**
 * Roadmap Phase 7: Dig Fever (FeverApi). A power spike inside every dive, and a decision: when to
 * fire it (a hard row, the Mother Lode race, the Crystal Temple, a place on the Depth Board).
 *
 * The meter (src/fever/meter.ts, shared with the sim) fills while a dig lands and jumps on what the
 * player breaks: ore, fault chains, gas blasts, Crystal combos, worms and pots. Digger pets stoke it
 * (pets.strength('digger')). It starts filling after BALANCE.fever.unlockTrips trips, so the first
 * dive stays the FTUE's, and its points are saved (state.fever). When it fills: 'fever:ready'.
 *
 * Firing (F through input.consumeFever(), or the HUD's big button through fire()), underground and
 * not riding: 'fever:start', then for BALANCE.fever.durationS
 *  - mechanics.digSpeedMult() x powerMult (src/mechanics/mechanics.ts),
 *  - every block the player digs also cracks the two cells beside it across the dig direction (left
 *    and right of a block below, above and below a block to the side): a 3-wide tunnel. The cracks
 *    are queued and broken on the next fixed step through world.breakCell(…, 'fever') (never inside
 *    the 'block:broken' handler: its payload is pooled), skipping phased Void cells and the Mother
 *    Lode geode (that one you dig yourself);
 *  - economy.collectOre x oreMult (src/economy/economy.ts).
 * Then 'fever:end'. The HUD, the score (Peak and a drum fill), the renderer and the Inspector react
 * to the events. Allocation: none per step (fixed crack queue, pooled payloads).
 */
import type { Ctx } from '../core/context';
import { emptyCell, type FeverApi } from '../core/contracts';
import type { GameEvents } from '../core/events';
import { SPECIAL } from '../core/ids';
import type { GameState } from '../core/state';
import { FeverMeter, feverRate } from './meter';

/** Side cells waiting to crack (two per dug block; a few blocks per step at most). */
const QUEUE = 32;

export type FeverImpl = FeverApi & { readonly meter: FeverMeter };

export function createFever(ctx: Ctx): FeverImpl {
  const b = ctx.balance;
  const meter = new FeverMeter(b);
  meter.reset(ctx.state.fever);
  let lastState: GameState = ctx.state;
  const qx = new Int32Array(QUEUE);
  const qy = new Int32Array(QUEUE);
  let qn = 0;
  let cracked = 0;
  const cell = emptyCell();
  const startEv: GameEvents['fever:start'] = { durationS: 0, x: 0, y: 0, n: 0 };
  const endEv: GameEvents['fever:end'] = { cracked: 0 };
  const readyEv: GameEvents['fever:ready'] = {};

  function unlocked(): boolean {
    const s = ctx.state;
    return s.stats.trips >= b.fever.unlockTrips || s.stats.fevers > 0;
  }

  function filled(just: boolean): void {
    if (just) ctx.bus.emit('fever:ready', readyEv);
  }

  function queue(x: number, y: number): void {
    if (qn >= QUEUE || y < 0) return;
    qx[qn] = x;
    qy[qn] = y;
    qn++;
  }

  function crackQueued(): void {
    const world = ctx.world;
    const mech = ctx.mechanics;
    for (let i = 0; i < qn; i++) {
      const x = qx[i];
      const y = qy[i];
      if (!world.isSolid(x, y)) continue;
      if (mech.isPhased(x, y)) continue;
      world.getCell(x, y, cell);
      if (!cell.diggable || cell.special === SPECIAL.MotherLode || cell.special === SPECIAL.Chime) continue;
      if (world.breakCell(x, y, 'fever')) cracked++;
    }
    qn = 0;
  }

  function end(): void {
    endEv.cracked = cracked;
    cracked = 0;
    ctx.bus.emit('fever:end', endEv);
  }

  function syncState(): void {
    if (ctx.state === lastState) return;
    lastState = ctx.state;
    meter.reset(ctx.state.fever);
    qn = 0;
    cracked = 0;
  }

  const bus = ctx.bus;
  bus.on('block:broken', (c) => {
    if (c.cause === 'wendy' || c.cause === 'debug' || c.cause === 'pet') return;
    if (meter.active) {
      // The 3-wide tunnel: crack the two cells beside a dug block, across the way the miner digs.
      if (c.cause !== 'dig') return;
      const p = ctx.player;
      if (c.y !== p.y) {
        queue(c.x - 1, c.y);
        queue(c.x + 1, c.y);
      } else {
        queue(c.x, c.y - 1);
        queue(c.x, c.y + 1);
      }
      return;
    }
    if (!unlocked()) return;
    const sp = c.special;
    let just = meter.broke(c.cause === 'dig' ? 'dig' : 'side', c.ore);
    if (sp === SPECIAL.Worm || sp === SPECIAL.Pot || sp === SPECIAL.Gas || (sp === SPECIAL.Fault && c.cause !== 'chain')) just = meter.broke('mech', -1) || just;
    filled(just);
  });
  bus.on('combo', (p) => {
    if (meter.active || !unlocked()) return;
    filled(meter.combo(p.step));
  });
  // A new field or a bulk world change: nothing queued survives it.
  bus.on('world:reset', () => {
    qn = 0;
  });

  const api: FeverImpl = {
    meter,
    unlocked,
    level01: () => meter.level01,
    full: () => meter.full,
    active: () => meter.active,
    leftS: () => meter.left,
    canFire(): boolean {
      if (!meter.full || meter.active || ctx.flags.paused) return false;
      const p = ctx.player;
      return !!p && !p.atSurface && p.y >= 0 && p.mode !== 'lift' && p.mode !== 'frozen';
    },
    fire(): boolean {
      syncState();
      if (!api.canFire()) return false;
      meter.fire();
      const s = ctx.state;
      s.fever = 0;
      s.stats.fevers++;
      cracked = 0;
      startEv.durationS = meter.left;
      startEv.x = ctx.player.x;
      startEv.y = ctx.player.y;
      startEv.n = s.stats.fevers;
      ctx.bus.emit('fever:start', startEv);
      return true;
    },
    powerMult: () => (meter.active ? b.fever.powerMult : 1),
    oreMult: () => (meter.active ? b.fever.oreMult : 1),
    update(dt: number): void {
      syncState();
      const inp = ctx.input as { consumeFever?: () => boolean } | undefined;
      if (inp && typeof inp.consumeFever === 'function' && inp.consumeFever()) api.fire();
      if (qn > 0) crackQueued();
      if (meter.active) {
        if (meter.tick(dt)) end();
      } else if (unlocked()) {
        const pets = ctx.pets;
        meter.rate = feverRate(b, pets ? pets.strength('digger') : 0);
        const p = ctx.player;
        if (p && p.mode === 'dig' && p.digTarget !== null) filled(meter.digging(dt));
      }
      ctx.state.fever = meter.pts;
    },
    debugSet(v: number): void {
      syncState();
      const was = meter.full;
      if (meter.active) {
        meter.left = 0;
        qn = 0;
        end();
      }
      meter.reset((Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0) * b.fever.full);
      ctx.state.fever = meter.pts;
      if (meter.full && !was) ctx.bus.emit('fever:ready', readyEv);
    },
  };
  return api;
}
