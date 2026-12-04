/**
 * Lane B. MechanicsApi: the seven signature layer mechanics (SPEC §3.1), one file each:
 *   worms.ts (Topsoil), pots.ts (Clay), faults.ts (Stone), gas.ts (Basalt),
 *   resonance.ts (Crystal), heat.ts (Magma), void.ts (Void), plus firsts.ts (first-seen hints) and
 *   (Roadmap Phase 3, lane P) temple.ts: the Crystal Temple chimes and the Snack Cupboard's snacks.
 *
 * Listens to 'block:broken' (ignores causes 'wendy' and 'debug'). The economy calls
 * onCrystalBroken(color) once per crystal break and applies the returned multiplier.
 * update() runs once per fixed step after player.update (ARCHITECTURE §3).
 */
import type { Ctx } from '../core/context';
import { emptyCell, type ComboView, type MechanicsApi } from '../core/contracts';
import type { BrokenCell } from '../core/events';
import { DIG_MAX_X, DIG_MIN_X, layerOfRow } from '../core/field';
import { LAYER, SPECIAL } from '../core/ids';
import type { GameState } from '../core/state';
import { LANE_B_TUNING } from './common';
import { FaultChains } from './faults';
import { MechanicFirsts } from './firsts';
import { GasPockets, type Fuse } from './gas';
import { Heat } from './heat';
import { Pots } from './pots';
import { CrystalGlow, Resonance } from './resonance';
import { Temple } from './temple';
import { OreDrift, phasedAt } from './void';
import { WormBoost } from './worms';

export interface MechanicsInternals {
  worms: WormBoost;
  pots: Pots;
  faults: FaultChains;
  gas: GasPockets;
  resonance: Resonance;
  glow: CrystalGlow;
  heat: Heat;
  drift: OreDrift;
  firsts: MechanicFirsts;
  temple: Temple;
}

export type MechanicsImpl = MechanicsApi & { readonly internals: MechanicsInternals };

export function createMechanics(ctx: Ctx): MechanicsImpl {
  const phaseScratch = emptyCell();
  const frostScratch = emptyCell();
  const isPhased = (x: number, y: number): boolean => phasedAt(ctx, x, y, phaseScratch);

  const firsts = new MechanicFirsts(ctx);
  const worms = new WormBoost(ctx);
  const pots = new Pots(ctx);
  const faults = new FaultChains(ctx);
  const gas = new GasPockets(ctx, isPhased);
  const resonance = new Resonance(ctx);
  const glow = new CrystalGlow(ctx);
  const heat = new Heat(ctx, () => firsts.mark('heat'));
  const drift = new OreDrift(ctx);
  const temple = new Temple(ctx);

  let proximityTimer = 0;
  let nearFrost = false;
  let lastState: GameState = ctx.state;

  function resetTransient(): void {
    worms.reset();
    faults.reset();
    gas.reset();
    resonance.reset();
    glow.reset();
    heat.reset();
    drift.reset();
    firsts.reset();
    temple.reset();
    nearFrost = false;
    proximityTimer = 0;
  }

  function frostNear(px: number, py: number): boolean {
    const range = LANE_B_TUNING.frostDrainRange;
    const world = ctx.world;
    for (let y = py - range; y <= py + range; y++) {
      if (y < 0) continue;
      for (let x = px - range; x <= px + range; x++) {
        if (x < DIG_MIN_X || x > DIG_MAX_X) continue;
        if (!world.isSolid(x, y)) continue;
        if (world.getCell(x, y, frostScratch).special === SPECIAL.Frost) return true;
      }
    }
    return false;
  }

  function onBroken(c: BrokenCell): void {
    if (c.cause === 'wendy' || c.cause === 'debug') return;
    // The payload is pooled: read what we need now.
    const x = c.x;
    const y = c.y;
    switch (c.special) {
      case SPECIAL.Worm:
        firsts.mark('worm');
        worms.trigger(x, y);
        break;
      case SPECIAL.Pot:
        firsts.mark('pot');
        pots.burst(x, y, c.layer);
        break;
      case SPECIAL.Fault:
        firsts.mark('fault');
        if (c.cause !== 'chain') faults.start(x, y, c.faultId);
        break;
      case SPECIAL.Gas:
        firsts.mark('gas');
        gas.light(x, y);
        break;
      case SPECIAL.Crystal:
        firsts.mark('crystal');
        break;
      case SPECIAL.Frost:
        heat.frost();
        break;
      default:
        break;
    }
  }

  ctx.bus.on('block:broken', onBroken);
  ctx.bus.on('world:reset', () => {
    faults.reset();
    gas.reset();
    resonance.reset();
    glow.reset();
  });

  const api: MechanicsImpl = {
    internals: { worms, pots, faults, gas, resonance, glow, heat, drift, firsts, temple },

    update(dt: number): void {
      if (ctx.state !== lastState) {
        lastState = ctx.state;
        resetTransient();
      }
      const p = ctx.player;
      const riding = p.mode === 'lift';
      const px = p.x;
      const py = p.y;
      const layer = py >= 0 ? layerOfRow(py) : -1;

      faults.update();
      gas.update();
      resonance.update();

      proximityTimer -= dt;
      if (proximityTimer <= 0) {
        proximityTimer = LANE_B_TUNING.proximityScanS;
        if (riding || py < 0) {
          glow.reset();
          nearFrost = false;
        } else {
          glow.refresh(px, py, layer);
          nearFrost = layer === LAYER.Magma && frostNear(px, py);
        }
      }

      const inMagma = !riding && layer === LAYER.Magma;
      const digging = p.mode === 'dig' && p.digTarget !== null;
      heat.update(dt, inMagma, p.atSurface, digging, nearFrost);

      const inVoid = !riding && layer === LAYER.Void;
      drift.update(dt, px, py, inVoid);
      if (inVoid) firsts.mark('void');

      if (!riding && py >= 0) firsts.update(px, py, ctx.economy.lampRadius() + glow.value());
    },

    digSpeedMult(): number {
      // Roadmap Phase 7: Dig Fever multiplies it too (absent in harnesses without a Fever system).
      const fever = ctx.fever;
      return worms.mult() * heat.mult() * (fever ? fever.powerMult() : 1);
    },
    wormBoostLeft(): number {
      return worms.left();
    },
    heat01(): number {
      return heat.value01();
    },
    heatSlowed(): boolean {
      return heat.isSlowed();
    },
    combo(): ComboView {
      return resonance.combo();
    },
    onCrystalBroken(color: number): number {
      return resonance.onCrystal(color);
    },
    lampBonus(): number {
      return glow.value();
    },
    isPhased,
    get fuses(): readonly Fuse[] {
      return gas.fuses;
    },
  };
  return api;
}
