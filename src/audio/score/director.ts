/**
 * Roadmap Phase 6 (the Deep Score). The director: reads the game and tells the conductor where the
 * player is (the place), how busy it is (the level) and which cues are on. It only reads state and
 * listens to the bus; the score runtime (score.ts) makes the sound.
 *
 * Place: the lawn at the surface; the layer's place underground; Gerald's hall for the cavern rows
 * (and two below them). During a lift ride the old place keeps playing under the riser, and the
 * destination is asked for half a second before the cage arrives, so it starts as you land.
 *
 * Level (stems fade on bar lines, conductor.ts):
 *   0 Breath  idle, the shop                1 Pulse  digging
 *   2 Groove  ~20 s of steady digging, a fault chain, a gas blast, a Crystal combo of x3 or more,
 *             a rival within 5 m
 *   3 Peak    Gold Rush, the Mother Lode race, a x5 combo, Dig Fever (Roadmap Phase 7: it jumps
 *             there at once with a drum fill, and holds while the Fever burns)
 * A theme's resting level is its floor (the lawn rests at Groove). It goes up at once and steps
 * down one level per ~8 s without digging.
 *
 * Cues: lift risers, the rumble's heartbeat and resolve (or the cave-in's tuba), Wendy's tuba,
 * Gold Rush swing, Crystal Rain shimmer, the Mother Lode race a touch faster, Gerald's snore lock,
 * ducks under the big stings, flourishes for certificates and the finale's reward, the rebirth
 * motif. Allocation: none per frame.
 */
import type { Ctx } from '../../core/context';
import { SURFACE_Y, layerOfRow, layerStartRow } from '../../core/field';
import type { ScoreRuntime } from './score';
import { LAYER_PLACE, THEMES, type PlaceId } from './themes';

export const DIRECTOR = {
  /** A dig hit within this long means "digging". */
  digWindowS: 1.6,
  /** A gap longer than this ends a steady-digging run. */
  runGapS: 3,
  /** Steady digging this long reaches Groove. */
  grooveAfterS: 20,
  /** A fault chain, gas blast or x3 combo holds Groove this long; a x5 combo holds Peak. */
  grooveHoldS: 12,
  peakHoldS: 10,
  /** One level down per this long without digging. */
  stepDownS: 8,
  rivalM: 5,
  /** Rows below the cavern that still count as Gerald's hall. */
  geraldExtraRows: 2,
  /** Ask for the destination this long before a ride ends. */
  rideLandS: 0.5,
  /** The snore's loudest moment after 'gerald:snore' (src/audio/sfx.ts geraldSnore). */
  snorePeakS: 1.05,
  /** Gold Rush swing, the Mother Lode race's tempo. */
  goldSwing: 0.1,
  lodeTempo: 1.08,
  /** Seconds between low-power checks. */
  lowPowerEveryS: 1,
} as const;

export class Director {
  /** Place asked for last (null = none yet). */
  place: PlaceId | null = null;
  level = 0;
  private lastDig = -1e9;
  private runStart = -1e9;
  private grooveUntil = -1e9;
  private peakUntil = -1e9;
  private belowS = 0;
  private wendy = false;
  private shopOpen = false;
  private holdUntil = -1e9;
  private rideTo: PlaceId | null = null;
  private lowPowerS = 0;
  private flourishAt = -1;

  constructor(
    private readonly ctx: Ctx,
    private readonly score: ScoreRuntime,
    /** Audio clock (s) for the snore lock and delayed flourishes. */
    private readonly audioNow: () => number,
  ) {
    const bus = ctx.bus;
    bus.on('block:hit', () => this.dug());
    bus.on('player:digStart', () => this.dug());
    bus.on('fault:chain', () => this.groove());
    bus.on('gas:blast', () => this.groove());
    bus.on('combo', (p) => {
      if (p.mult >= 5) this.peakUntil = this.now() + DIRECTOR.peakHoldS;
      else if (p.mult >= 3) this.groove();
    });
    // Roadmap Phase 7: Dig Fever. Peak for as long as it burns, a drum fill into it.
    bus.on('fever:start', (p) => {
      const until = this.now() + (p.durationS > 0 ? p.durationS : 0);
      if (until > this.peakUntil) this.peakUntil = until;
      score.feverCue();
    });
    bus.on('rumble:start', () => score.tension(true, false));
    bus.on('rumble:escaped', () => score.tension(false, true));
    bus.on('cavein', () => score.tension(false, false));
    bus.on('wendy:start', () => {
      this.wendy = true;
    });
    bus.on('wendy:end', () => {
      this.wendy = false;
    });
    bus.on('gerald:snore', () => score.conductor.lock(this.audioNow() + DIRECTOR.snorePeakS));
    bus.on('lift:rideStart', (p) => {
      const row = typeof p.toRow === 'number' ? p.toRow : p.dir === 'up' ? SURFACE_Y : NaN;
      this.rideTo = row === row ? this.placeOfRow(row) : null;
    });
    bus.on('lift:rideSkipped', () => this.land());
    bus.on('lift:arrived', () => this.land());
    bus.on('ui:panel', (p) => {
      if (p.panel === 'hub') this.shopOpen = p.open;
    });
    // Ducks: the music dips under the big stings so they stay the moment.
    bus.on('layer:entered', (p) => {
      if (p.first) score.duck(0.35, 2.4);
    });
    bus.on('room:discovered', () => score.duck(0.5, 1.8));
    bus.on('hatch:reveal', () => score.duck(0.3, 3));
    bus.on('hatch:stage', (p) => {
      if (p.phase === 'egg') score.duck(0.55, 2.5);
    });
    bus.on('fossil:setComplete', () => score.duck(0.4, 2.5));
    bus.on('gerald:seen', () => score.duck(0.3, 3.5));
    bus.on('certificate', () => {
      score.duck(0.35, 2.4);
      this.flourishAt = this.audioNow() + 2.2;
    });
    bus.on('finale:start', () => score.duck(0.45, 30));
    bus.on('finale:beat', (p) => {
      if (p.beat === 'reward') score.flourish();
    });
    bus.on('lode:ended', (p) => {
      if (p.byPlayer) score.flourish();
    });
    bus.on('rebirth:cinematicStart', () => {
      this.holdUntil = this.now() + ctx.balance.rebirth.cinematicS + 0.5;
      score.motifCue();
    });
    bus.on('rebirth:done', () => {
      this.holdUntil = -1e9;
      score.conductor.variant = Math.max(0, (ctx.state.fieldNumber | 0) - 1);
    });
  }

  private now(): number {
    return this.ctx.clock.now() / 1000;
  }

  private dug(): void {
    const t = this.now();
    if (t - this.lastDig > DIRECTOR.runGapS) this.runStart = t;
    this.lastDig = t;
  }

  private groove(): void {
    const until = this.now() + DIRECTOR.grooveHoldS;
    if (until > this.grooveUntil) this.grooveUntil = until;
  }

  private land(): void {
    if (this.rideTo) this.score.conductor.request(this.rideTo);
    this.rideTo = null;
  }

  /** The place of a row: the lawn above ground, Gerald's hall, else the layer's place. */
  placeOfRow(row: number): PlaceId {
    if (row < 0) return 'lawn';
    const G = this.ctx.balance.gerald;
    if (row >= G.cavernTopRow && row < G.cavernTopRow + G.cavernRows + DIRECTOR.geraldExtraRows) return 'gerald';
    return LAYER_PLACE[layerOfRow(row)] ?? 'topsoil';
  }

  /** Where the player is for the music (null while a cinematic holds it). */
  private currentPlace(): PlaceId | null {
    const p = this.ctx.player;
    if (!p) return 'lawn';
    const lift = p.lift;
    if (lift && lift.state !== 'none') {
      if (this.rideTo && lift.remainingS <= DIRECTOR.rideLandS) return this.rideTo;
      return this.place;
    }
    if (p.atSurface || p.y < 0) return 'lawn';
    return this.placeOfRow(p.y);
  }

  private rivalClose(): boolean {
    const r = this.ctx.rivals;
    const p = this.ctx.player;
    if (!r || !p || p.atSurface) return false;
    const d = p.depth();
    for (let i = 0; i < 7; i++) {
      let rd = 0;
      try {
        rd = r.depthOf(i);
      } catch {
        return false;
      }
      if (Math.abs(rd - d) < DIRECTOR.rivalM) return true;
    }
    return false;
  }

  /** Per frame (after the game's systems updated). */
  update(dt: number): void {
    const score = this.score;
    const c = score.conductor;
    const t = this.now();
    // Slow device: the lighter mix.
    this.lowPowerS += dt > 0 ? dt : 0;
    if (this.lowPowerS >= DIRECTOR.lowPowerEveryS) {
      this.lowPowerS = 0;
      try {
        score.setLite(this.ctx.render.stats().lowPower === true);
      } catch {
        /* no renderer */
      }
    }
    if (this.flourishAt >= 0 && this.audioNow() >= this.flourishAt) {
      this.flourishAt = -1;
      score.flourish();
    }
    if (t < this.holdUntil) return;
    const place = this.currentPlace();
    if (place && place !== this.place) {
      this.place = place;
      c.request(place);
    } else if (place && !c.placeId) c.request(place);
    // Level.
    const theme = THEMES[this.place ?? 'lawn'];
    const rest = theme.rest ?? 0;
    const digging = t - this.lastDig < DIRECTOR.digWindowS;
    let want = rest;
    if (digging) {
      const steady = t - this.runStart >= DIRECTOR.grooveAfterS;
      const lvl = steady ? 2 : 1;
      if (lvl > want) want = lvl;
    }
    if (t < this.grooveUntil && want < 2) want = 2;
    const ev = this.ctx.events;
    let gold = false;
    let rain = false;
    let lode = false;
    try {
      const a = ev ? ev.active() : null;
      gold = !!a && a.kind === 'goldRush';
      rain = !!a && a.kind === 'crystalRain';
      lode = !!ev && ev.lode() !== null;
    } catch {
      /* no events system */
    }
    const fv = this.ctx.fever;
    const fever = !!fv && fv.active();
    if (gold || lode || fever || t < this.peakUntil) want = 3;
    if (want < 2 && digging && this.rivalClose()) want = 2;
    if (this.shopOpen && this.place === 'lawn' && want > 1) want = 1;
    if (want > this.level) {
      this.level = want;
      this.belowS = 0;
    } else if (want < this.level) {
      this.belowS += dt > 0 ? dt : 0;
      if (this.belowS >= DIRECTOR.stepDownS || (this.shopOpen && this.place === 'lawn')) {
        this.belowS = 0;
        this.level--;
      }
    } else this.belowS = 0;
    c.target = this.level;
    // Cues.
    const p = this.ctx.player;
    const lift = p ? p.lift : null;
    if (lift && lift.state !== 'none') {
      c.riser = lift.state === 'up' ? 'up' : 'down';
      c.riserP = lift.t;
    } else c.riser = null;
    c.wendy = this.wendy;
    c.shimmer = rain;
    c.swingBoost = gold ? DIRECTOR.goldSwing : 0;
    c.tempoMult = lode ? DIRECTOR.lodeTempo : 1;
    c.variant = Math.max(0, (this.ctx.state.fieldNumber | 0) - 1);
    // Brightness: how far through the layer (the filters open as you near the next one).
    if (p && !p.atSurface && p.y >= 0) {
      const L = layerOfRow(p.y);
      if (L < 6) {
        const a = layerStartRow(L);
        const b = layerStartRow(L + 1);
        const f = (p.y - a) / (b - a > 0 ? b - a : 1);
        c.progress = f < 0 ? 0 : f > 1 ? 1 : f;
      } else c.progress = 0;
    } else c.progress = 0;
  }
}
