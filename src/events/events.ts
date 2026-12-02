/**
 * Lane E. EventsApi: global-clock events (SPEC §9).
 *  - Schedule: schedule.ts (5-min UTC slots, deterministic hash, no kind twice in a row, live for
 *    the first 90 s of the slot). active()/isActive()/next() are computed live from ctx.clock.now(),
 *    so the HUD chip and economy are right even while the sim is paused.
 *  - update(dt) (fixed step) emits 'event:start' / 'event:end' on transitions and runs Wendy.
 *  - Worm Migration: the event (chip, 'event:start'/'event:end') stays on the slot clock. Wendy
 *    passes at most once per live Worm Migration, and only where the player can see her (QA
 *    R3-05): her pass starts on the first step inside the live window when the miner is
 *    underground and settled (lift state 'none', not riding) with gameplay running (no full panel,
 *    ad or cinematic), and her tunnel would fall within the camera pan's reach below him. A slot
 *    that starts during a ride or a hub visit waits for the ride down to settle; if the window
 *    closes first, her pass (and with it her banner and the Inspector's Wendy line, both keyed on
 *    'wendy:start' / 'wendy:end') is skipped for that slot. Her tunnel's top row = the miner's row
 *    + 5..15 (hash of the slot), never above wendyMinRow, nudged off any Buried Room footprint.
 *  - trigger(kind) (debug/e2e) starts that event now for its normal 90 s.
 *  - Gold Rush / Crystal Rain effects are applied by Lane C through isActive().
 *  - Mother Lode (Roadmap Phase 3, lane P, SPEC §9 P2): every even slot (schedule.ts slotKind), once the
 *    player qualifies (p2.lode.minPlayS of play, p2.lode.minDepthM deep in this field, a nemesis);
 *    until then those slots keep their usual event. On the first step inside such a slot's first
 *    p2.lode.spawnWindowS (lead, Phase 3: not only its 90 s window) when the miner is settled
 *    underground (Wendy's rule) and no finale runs, a geode is set
 *    (world.setLode) in a plain wall cell on the nemesis's side, 8-20 rows below him, never in a room,
 *    Gerald's cavern or the FTUE column. The race lasts the dig time of the path at his current tool
 *    x paceMult + slackS (clamped); the event is live (chip, banner, Inspector) only while it runs.
 *    Breaking the geode first pays one Mythic ore of its layer x p2.lode.valueMult ('lode' coins, stats.lodesWon, the
 *    first win raises happytime {motherLode}); at endsAt the nemesis takes it (setLode(null)) and
 *    gains p2.lode.nemesisBonusM on the board (rivals.ts). One race per slot; lode() feeds the HUD.
 * Allocation-free per step: payload and view objects are reused (listeners copy what they keep).
 */
import type { Ctx } from '../core/context';
import { emptyCell, type EventsApi } from '../core/contracts';
import type { GameEvents } from '../core/events';
import { DIG_MAX_X, DIG_MIN_X, PLAYER_LANE, SPAWN_X, layerOfRow } from '../core/field';
import { EVENT_KINDS, MUTATION, RARITY, SPECIAL, type EventKind } from '../core/ids';
import { lodeRowOffsetForSlot, slotKind, slotOf, slotStartMs, wendyOffsetForSlot } from './schedule';
import { WendyPass, type WendyView } from './wendy';

export interface EventsImpl extends EventsApi {
  /** Wendy's pass with head x (render, characters). */
  wendy(): WendyView | null;
  /** Cells Wendy cleared in the last/current pass (debug, tests). */
  readonly wendyCleared: number;
}

interface Live {
  kind: EventKind;
  endsAt: number;
}

/** Every kind, Mother Lode last (instance keys need a stable index for it too). */
const ALL_KINDS: readonly EventKind[] = [...EVENT_KINDS, 'motherLode'];

/** The Mother Lode race view (lode()). */
export interface LodeView {
  x: number;
  y: number;
  /** The nemesis's progress toward the geode, 0..1 (1 at endsAt). */
  nemesisFrac: number;
  endsAt: number;
}

export function createEvents(ctx: Ctx): EventsImpl {
  const B = ctx.balance.events;
  const slotMs = B.slotMs;
  const activeMs = B.activeMs;

  /** Debug override (trigger): wins over the schedule until it ends. */
  let override: { kind: EventKind; startMs: number; endsAt: number; slot: number } | null = null;
  /** Instance key of the live event we announced (-1 none). */
  let liveKey = -1;
  let liveKind: EventKind | null = null;
  /** Instance key whose Wendy pass already ran. */
  let wendyKey = -1;
  /** Slot that seeds the current live instance (for Wendy's offset). */
  let liveSlot = 0;

  const wendy = new WendyPass();
  const liveOut: Live = { kind: 'goldRush', endsAt: 0 };
  const tmp: Live = { kind: 'goldRush', endsAt: 0 };
  const nextOut: { kind: EventKind; startsAt: number } = { kind: 'goldRush', startsAt: 0 };
  const startEv: GameEvents['event:start'] = { kind: 'goldRush', endsAt: 0 };
  const endEv: GameEvents['event:end'] = { kind: 'goldRush' };
  const wendyStartEv: GameEvents['wendy:start'] = { y: 0, durationS: B.wendyDurationS };
  const wendyEndEv: GameEvents['wendy:end'] = { y: 0, cleared: 0 };

  // ---- Roadmap Phase 3: the Mother Lode race ----
  const L = ctx.balance.p2.lode;
  const race = { active: false, slot: 0, x: 0, y: 0, startAt: 0, endsAt: 0 };
  /** Slot whose race already ran (one per slot). */
  let lodeDoneSlot = Number.NaN;
  let lodeRetryS = 0;
  const lodeOut: LodeView = { x: 0, y: 0, nemesisFrac: 0, endsAt: 0 };
  const lodeCellOut = { x: 0, y: 0 };
  const lodeScratch = emptyCell();
  const spawnEv: GameEvents['lode:spawned'] = { x: 0, y: 0, endsAt: 0 };
  const lodeEndEv: GameEvents['lode:ended'] = { byPlayer: false, coins: 0, x: 0, y: 0 };
  const crewParams: Record<string, string | number> = { crew: '' };
  const wonParams: Record<string, string | number> = { coins: 0, crew: '' };
  const wonToast: GameEvents['toast'] = { key: 'toast.lode.won', params: wonParams, tone: 'epic' };
  const lostToast: GameEvents['toast'] = { key: 'toast.lode.lost', params: crewParams, tone: 'warn' };

  /** Fill `out` with the live event at `now`. Returns the seeding slot, or NaN if none is live. */
  function liveAt(now: number, out: Live): number {
    // A running Mother Lode race is the live event until it ends.
    if (race.active) {
      out.kind = 'motherLode';
      out.endsAt = race.endsAt;
      return race.slot;
    }
    if (override) {
      if (now >= override.startMs && now < override.endsAt) {
        out.kind = override.kind;
        out.endsAt = override.endsAt;
        return override.slot;
      }
      if (now >= override.endsAt || now < override.startMs - slotMs) override = null;
    }
    const slot = slotOf(now, slotMs);
    const start = slotStartMs(slot, slotMs);
    if (now - start < activeMs) {
      const kind = slotKind(slot, lodeOn());
      // A Mother Lode slot is live only while its race runs (above): no chip, banner or line for
      // a race that never started (the miner stayed on the lawn, no room for a geode).
      if (kind === 'motherLode') return NaN;
      out.kind = kind;
      out.endsAt = start + activeMs;
      return slot;
    }
    return NaN;
  }

  function keyOf(l: Live): number {
    return l.endsAt * ALL_KINDS.length + ALL_KINDS.indexOf(l.kind);
  }

  /** Emit start/end on a change of the live instance; start Wendy when due. */
  function transition(): void {
    const slot = liveAt(ctx.clock.now(), tmp);
    const has = !Number.isNaN(slot);
    const key = has ? keyOf(tmp) : -1;
    if (key !== liveKey) {
      if (liveKind !== null) {
        endEv.kind = liveKind;
        liveKind = null;
        ctx.bus.emit('event:end', endEv);
      }
      liveKey = key;
      if (has) {
        liveKind = tmp.kind;
        liveSlot = slot;
        startEv.kind = tmp.kind;
        startEv.endsAt = tmp.endsAt;
        ctx.bus.emit('event:start', startEv);
      }
    }
    if (liveKind === 'wormMigration' && wendyKey !== liveKey && !wendy.active && minerSettled()) {
      const y = wendyRow(liveSlot);
      // Too far below a miner near the top (wendyMinRow keeps her out of the FTUE column): the
      // camera could not pan to her, so wait until he is deeper (QA R3-05).
      if (y - ctx.player.y <= B.wendyPanMaxRows) {
        wendyKey = liveKey;
        startWendy(y);
      }
    }
  }

  /**
   * Can the player watch Wendy pass right now (QA R3-05)? The miner is underground and settled
   * (not riding the lift) and gameplay runs: no full panel, ad or cinematic. The sim is paused
   * behind every full panel anyway; the extra checks cover trigger() between steps.
   */
  function minerSettled(): boolean {
    const p = ctx.player;
    if (!p || p.atSurface || p.y < 0 || p.lift.state !== 'none' || p.mode === 'lift') return false;
    if (ctx.flags.paused) return false;
    if (ctx.gameplay && ctx.gameplay.active === false) return false;
    if (ctx.ads && ctx.ads.busy) return false;
    if (ctx.ui && ctx.ui.isFullPanelOpen()) return false;
    if (ctx.characters && ctx.characters.cinematic) return false;
    return true;
  }

  function overlapsRoom(y: number, rows: number): boolean {
    const rooms = ctx.world.rooms();
    for (let i = 0; i < rooms.length; i++) {
      const r = rooms[i];
      if (y <= r.y0 + r.h - 1 && y + rows - 1 >= r.y0) return true;
    }
    return false;
  }

  /** Top row of her tunnel for a pass starting now: 5..15 rows below the (settled) miner. */
  function wendyRow(slot: number): number {
    const rows = B.wendyTunnelRows;
    const base = Math.max(0, ctx.player.y);
    // FTUE: never cut through the guaranteed Topsoil column (DECISIONS.md, Phase 2).
    const minRow = B.wendyMinRow;
    let y = Math.max(minRow, base + wendyOffsetForSlot(slot));
    const [lo, hi] = B.wendyDepthOffset;
    const span = hi - lo + 1;
    for (let k = 0; k < span && overlapsRoom(y, rows); k++) y = Math.max(minRow, base + wendyOffsetForSlot(slot, k + 1));
    return y;
  }

  function startWendy(y: number): void {
    const rows = B.wendyTunnelRows;
    wendy.start(y, B.wendyDurationS, rows);
    wendyStartEv.y = y;
    wendyStartEv.durationS = wendy.durationS;
    ctx.bus.emit('wendy:start', wendyStartEv);
  }

  function endWendy(): void {
    wendyEndEv.y = wendy.y;
    wendyEndEv.cleared = wendy.cleared;
    ctx.bus.emit('wendy:end', wendyEndEv);
  }

  ctx.bus.on('world:reset', () => {
    // A new field or a reload drops a running race (the world already cleared its geode).
    race.active = false;
    if (!wendy.active) return;
    wendy.cancel();
    endWendy();
  });

  // ---- Mother Lode (Roadmap Phase 3) ----

  /** The player qualifies for Mother Lode slots: past the first minutes, deep enough, with a nemesis. */
  function lodeOn(): boolean {
    const st = ctx.state;
    return st.playTimeS >= L.minPlayS && st.fieldMaxDepth >= L.minDepthM && !!st.rivals && st.rivals.nemesis >= 0;
  }

  /** A plain wall cell for the geode: solid, diggable, nothing placed or special, off rooms and the cavern. */
  function lodeCellOk(x: number, y: number): boolean {
    if (y < 0 || x === SPAWN_X) return false;
    const g = ctx.balance.gerald;
    if (y >= g.cavernTopRow - 1 && y <= g.cavernTopRow + g.cavernRows) return false;
    const w = ctx.world;
    if (!w.isSolid(x, y)) return false;
    const c = w.getCell(x, y, lodeScratch);
    return c.solid && c.diggable && c.special === SPECIAL.None && c.roomId < 0;
  }

  /** The geode cell for a race from row py: the nemesis's wall (outer column first), rowsBelow rows down. */
  function findLodeCell(py: number, side: number, slot: number, out: { x: number; y: number }): boolean {
    const lo = L.rowsBelow[0];
    const span = L.rowsBelow[1] - lo + 1;
    const start = lodeRowOffsetForSlot(slot, span);
    for (let c = 0; c < 2; c++) {
      const x = side < 0 ? DIG_MIN_X + c : DIG_MAX_X - c;
      for (let k = 0; k < span; k++) {
        const y = py + lo + ((start + k) % span);
        if (lodeCellOk(x, y)) {
          out.x = x;
          out.y = y;
          return true;
        }
      }
    }
    return false;
  }

  /** Seconds to break (x, y) at dig power `power` (x `mult`, the tool gate included), floored like the digger. */
  function breakS(x: number, y: number, power: number, mult: number): number {
    const hp = ctx.world.hpAt(x, y) * mult * ctx.economy.gateMult(layerOfRow(y));
    const t = hp / power;
    const min = ctx.balance.dig.minBreakS;
    return t > min ? t : min;
  }

  /** Race length (s): digging straight down to the geode's row, then across to it, at the current tool. */
  function raceSeconds(px: number, py: number, gx: number, gy: number): number {
    const w = ctx.world;
    let power = 1;
    try {
      power = ctx.economy.digPower() * ctx.mechanics.digSpeedMult();
    } catch {
      power = 1;
    }
    if (!(power > 0) || !Number.isFinite(power)) power = 1;
    let s = 0;
    let cells = 0;
    for (let y = py + 1; y <= gy; y++, cells++) if (w.isSolid(px, y)) s += breakS(px, y, power, 1);
    const dir = gx > px ? 1 : -1;
    for (let x = px + dir; dir > 0 ? x <= gx : x >= gx; x += dir, cells++) {
      if (w.isSolid(x, gy)) s += breakS(x, gy, power, x === gx ? L.hpMult : 1);
    }
    s += cells / ctx.balance.movement.walkCellsPerS;
    const t = s * L.paceMult + L.slackS;
    return t < L.minRaceS ? L.minRaceS : t > L.maxRaceS ? L.maxRaceS : t;
  }

  /** Start a race now (`slot` = the slot it belongs to). debug: from trigger(), ignoring the miner's state. */
  function startRace(slot: number, now: number, debug: boolean): boolean {
    const p = ctx.player;
    const st = ctx.state;
    if (!p || p.y < 0 || (!debug && !minerSettled())) return false;
    if (!debug && ctx.characters && ctx.characters.finale) return false;
    const nem = st.rivals ? st.rivals.nemesis : -1;
    if (nem < 0 || !ctx.rivals) return false;
    const side = ctx.rivals.laneOf(nem) < PLAYER_LANE ? -1 : 1;
    if (!findLodeCell(p.y, side, slot, lodeCellOut)) return false;
    const secs = raceSeconds(p.x, p.y, lodeCellOut.x, lodeCellOut.y);
    ctx.world.setLode(lodeCellOut);
    const lc = ctx.world.lodeCell();
    if (!lc) return false;
    race.active = true;
    race.slot = slot;
    race.x = lc.x;
    race.y = lc.y;
    race.startAt = now;
    race.endsAt = now + Math.round(secs * 1000);
    spawnEv.x = race.x;
    spawnEv.y = race.y;
    spawnEv.endsAt = race.endsAt;
    ctx.bus.emit('lode:spawned', spawnEv);
    transition();
    return true;
  }

  function nemesisName(): string {
    const st = ctx.state;
    try {
      return st.rivals && st.rivals.nemesis >= 0 ? ctx.rivals.nameOf(st.rivals.nemesis) : '';
    } catch {
      return '';
    }
  }

  function endRace(byPlayer: boolean, coins: number): void {
    race.active = false;
    lodeEndEv.byPlayer = byPlayer;
    lodeEndEv.coins = coins;
    lodeEndEv.x = race.x;
    lodeEndEv.y = race.y;
    ctx.bus.emit('lode:ended', lodeEndEv);
    transition();
  }

  /** endsAt came first: the nemesis takes the geode (the cell reads as plain rock again). */
  function nemesisTakes(): void {
    ctx.world.setLode(null);
    endRace(false, 0);
    crewParams.crew = nemesisName();
    ctx.bus.emit('toast', lostToast);
    ctx.inspector.trigger('lode.lost', { params: crewParams });
  }

  function updateLode(dt: number): void {
    const now = ctx.clock.now();
    if (race.active) {
      if (now >= race.endsAt) nemesisTakes();
      return;
    }
    lodeRetryS -= dt;
    if (lodeRetryS > 0) return;
    lodeRetryS = L.retryS;
    const slot = slotOf(now, slotMs);
    // A race is the player's own (not a shared 90 s window): it may start any time in the slot's
    // first p2.lode.spawnWindowS, so a miner on the lawn at the slot's start still gets one, and
    // the longest race (maxRaceS) still ends inside the slot.
    if (slot === lodeDoneSlot || now - slotStartMs(slot, slotMs) >= L.spawnWindowS * 1000) return;
    if (slotKind(slot, lodeOn()) !== 'motherLode') return;
    if (startRace(slot, now, false)) lodeDoneSlot = slot;
  }

  // The player broke the geode first (any of his breaks: dig, pet, blast, chain).
  ctx.bus.on('block:broken', (c) => {
    if (!race.active || c.special !== SPECIAL.MotherLode || c.x !== race.x || c.y !== race.y) return;
    if (c.cause === 'debug' || c.cause === 'wendy') {
      endRace(false, 0);
      return;
    }
    const st = ctx.state;
    const x = c.x;
    const y = c.y;
    let coins = 1;
    try {
      coins = Math.max(1, Math.round(ctx.economy.oreValue(RARITY.Mythic, c.layer, MUTATION.None, false) * L.valueMult));
    } catch {
      coins = 1;
    }
    ctx.economy.addCoins(coins, 'lode', x, y);
    st.stats.lodesWon = (st.stats.lodesWon | 0) + 1;
    endRace(true, coins);
    if (!st.happy.motherLode) ctx.bus.emit('happytime', { reason: 'motherLode' });
    ctx.bus.emit('save:request', { reason: 'lode', immediate: true });
    const name = nemesisName();
    wonParams.coins = coins;
    wonParams.crew = name;
    ctx.bus.emit('toast', wonToast);
    crewParams.crew = name;
    ctx.inspector.trigger('lode.won', { priority: true, params: crewParams });
  });

  const api: EventsImpl = {
    update(dt: number): void {
      transition();
      if (wendy.active && wendy.update(dt, ctx.world)) endWendy();
      updateLode(dt);
    },

    active(): { kind: EventKind; endsAt: number } | null {
      const slot = liveAt(ctx.clock.now(), liveOut);
      return Number.isNaN(slot) ? null : liveOut;
    },

    next(): { kind: EventKind; startsAt: number } {
      const s = slotOf(ctx.clock.now(), slotMs) + 1;
      nextOut.kind = slotKind(s, lodeOn());
      nextOut.startsAt = slotStartMs(s, slotMs);
      return nextOut;
    },

    isActive(kind: EventKind): boolean {
      const slot = liveAt(ctx.clock.now(), tmp);
      return !Number.isNaN(slot) && tmp.kind === kind;
    },

    trigger(kind: EventKind): void {
      // Mother Lode: start a race now (debug: anywhere underground, qualified or not).
      if (kind === 'motherLode') {
        const now = ctx.clock.now();
        if (!race.active) startRace(slotOf(now, slotMs), now, true);
        return;
      }
      if (EVENT_KINDS.indexOf(kind) < 0) return;
      const now = ctx.clock.now();
      override = { kind, startMs: now, endsAt: now + activeMs, slot: slotOf(now, slotMs) };
      transition();
    },

    wendy(): WendyView | null {
      return wendy.active ? wendy.view : null;
    },

    /** Roadmap Phase 3 Mother Lode race, for the HUD (a reused view object; null when no race runs). */
    lode(): LodeView | null {
      if (!race.active) return null;
      const now = ctx.clock.now();
      const span = race.endsAt - race.startAt;
      const f = span > 0 ? (now - race.startAt) / span : 1;
      lodeOut.x = race.x;
      lodeOut.y = race.y;
      lodeOut.nemesisFrac = f < 0 ? 0 : f > 1 ? 1 : f;
      lodeOut.endsAt = race.endsAt;
      return lodeOut;
    },

    get wendyCleared(): number {
      return wendy.cleared;
    },
  };
  return api;
}
