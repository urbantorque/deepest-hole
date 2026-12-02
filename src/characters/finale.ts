/**
 * Roadmap Phase 3 (lane G). The Gerald finale: waking him is a short set piece the player does
 * (ROADMAP opportunity 3), about 20-40 s, ending in the existing sneeze and rebirth (cinematic.ts).
 *
 * 'finale:request' (the Rebirth tab's confirmed Wake Gerald) -> request(): only once Gerald has
 * been seen and while nothing else runs. gameplay.block('cinematic') (the cinematic's own reason,
 * held without a gap through the hand-over, so the SDK hears one gameplayStop and one
 * gameplayStart), the miner frozen on the cavern floor in front of him, the camera on his face,
 * 'finale:start'. Then the beats ('finale:beat' {beat, step} names in FINALE_BEAT_EVENTS):
 *   intro   introS of quiet snoring.
 *   feed    only with state.snacks > 0: min(snacks, maxTosses) snacks, one per breath. A breath is
 *           feedCycleS long with his inhale (the beat) at beatAt of it; a press within +-windowS
 *           tosses the snack, which he munches tossS later ('feed', step = snacks eaten).
 *   roll    after the last snack he rolls over, belly up ('roll'): the belly bonus is an extra
 *           egg token, a Fossil egg and bellyGems more ore in the rain.
 *   wake    tickle his nose `tickles` times on the snore ('tickle', step 1..3), same timing rules.
 *   roar    the third tickle: THE ROAR ('roar'). A big shake (a fifth of it with reduced motion);
 *           the UI shows every crew on the board wobbling.
 *   rain    rainGems ore fall through the cavern over rainS (a belly bonus adds bellyGems over a
 *           longer time, at the same rate); the miner walks (keys, pointer, touch buttons) to
 *           catch them ('catch', step = caught so far).
 *   reward  the keepsake card: everything is granted at once and 'finale:done' {keepsake,
 *           eggTokens}. continue() (or rewardAutoS later) hands over to RebirthCinematic.request():
 *           his eye opens, the yawn, the sneeze launches the miner and the rebirth runs as before.
 * Never a fail state: a missed press only spends that breath ('miss'); after maxMisses misses, or
 * idleCycles breaths with no press at all, the step lands by itself on the next beat ('auto').
 * skip() (Skip, Esc) jumps to the reward card with the same rewards: every snack eaten, every
 * tickle landed, and skipCatchFrac of the ore still to fall. skipAll() (CharactersApi.skipCinematic:
 * a tab hide) also runs the rebirth at once, so it is applied before the save.
 * Rewards: the first keepsake not yet earned (in order; once all KEEPSAKE_COUNT are earned they come
 * round again and a spare pays spareKeepsakeTokens), eggTokens (+ the belly bonus), stats.finales++.
 * The caught ore is the new field's starting purse: the rebirth resets coins, so it is paid on
 * 'rebirth:done' (economy.addCoins(..., 'finale')) and saved.
 * Timed on the render dt (the simulation is paused while it blocks gameplay). Zero allocation per
 * frame (payload objects and the gem pool are reused).
 */
import type { Balance } from '../config/balance';
import type { Ctx } from '../core/context';
import type { GameEvents } from '../core/events';
import { SPAWN_X } from '../core/field';
import { RARITY } from '../core/ids';
import { Rng } from '../core/rng';
import { KEEPSAKE_COUNT, type GameState } from '../core/state';
import { permanentMultOf } from '../economy/rebirth';
import type { CinematicCast, RebirthCinematic } from './cinematic';

export type FinaleBeat = 'off' | 'intro' | 'feed' | 'roll' | 'wake' | 'roar' | 'rain' | 'reward';
export type PressResult = 'none' | 'hit' | 'early' | 'late' | 'auto';

/** Every 'finale:beat' name, in the order they can happen. */
export const FINALE_BEAT_EVENTS = [
  'intro', // step 0
  'feedStart', // step = snacks to toss
  'cycle', // a new breath (step = breath index): the UI restarts its timing ring
  'miss', // step 0 = too early, 1 = too late
  'auto', // a step landed by itself (step = steps landed)
  'feed', // munch (step = snacks eaten)
  'roll', // belly up (step 0)
  'wakeStart', // step = tickles
  'tickle', // step = tickles landed
  'roar', // step 0
  'rainStart', // step = gems in the rain
  'catch', // step = gems caught so far
  'reward', // step = keepsake index
  'end', // hand-over to the cinematic
] as const;
export type FinaleBeatEvent = (typeof FINALE_BEAT_EVENTS)[number];

export interface FinaleGem {
  x: number;
  y: number;
  vy: number;
  /** Seconds into the rain when it starts falling. */
  at: number;
  /** 0 waiting, 1 falling, 2 caught, 3 landed (or unused). */
  state: number;
  /** Display rarity (colour only). */
  rarity: number;
}

export interface FinaleRewards {
  keepsake: number;
  /** All eight were already earned: this one is a spare (paid in egg tokens too). */
  spare: boolean;
  eggTokens: number;
  fossilEgg: boolean;
  gems: number;
  coins: number;
  /** The field the purse waits in. */
  field: number;
}

/** The snore sound's inhale tops out this long after it starts (src/audio/sfx.ts geraldSnore). */
const SNORE_INHALE_S = 1.05;
/** The camera holds Gerald this long per beat (refreshed on every beat). */
const FRAME_HOLD_S = 30;
const FRAME_ZOOM = 1.35;

/**
 * The finale behind ctx.characters (the real CharactersImpl keeps it in internals), or null for
 * stubs. Lane G's UI (src/ui/panels/finale.ts) forwards the player's input through it.
 */
export function finaleOf(ctx: Ctx): GeraldFinale | null {
  const ch = ctx.characters as unknown as { internals?: { finale?: GeraldFinale } } | undefined;
  const f = ch && ch.internals ? ch.internals.finale : undefined;
  return f instanceof GeraldFinale ? f : null;
}

/** First keepsake not yet earned, in order; once all are earned they come round again (finales % count). */
export function nextKeepsake(keepsakes: readonly boolean[], finales: number): number {
  const n = Math.min(KEEPSAKE_COUNT, keepsakes.length || KEEPSAKE_COUNT);
  for (let i = 0; i < n; i++) if (!keepsakes[i]) return i;
  const f = Math.max(0, Math.floor(finales));
  return f % n;
}

/**
 * Coins one caught gem is worth in the new field: gemOreEq ore of gemOreLayer (expected rarity
 * mix), at the permanent multiplier the coming rebirth gives.
 */
export function gemCoins(state: GameState, b: Balance): number {
  const F = b.ladder.finale;
  const L = F.gemOreLayer;
  const w = b.rarity.weightsByLayer[L];
  let tot = 0;
  let acc = 0;
  for (let r = 0; r < w.length; r++) {
    if (r === RARITY.Secret || !(w[r] > 0)) continue;
    tot += w[r];
    acc += w[r] * b.rarity.baseValue[r];
  }
  const ore = (tot > 0 ? acc / tot : 1) * b.layers[L].valueMult;
  return F.gemOreEq * ore * (permanentMultOf(state, b) + b.rebirth.valueBonusPerRebirth);
}

function smooth(x: number): number {
  const t = x < 0 ? 0 : x > 1 ? 1 : x;
  return t * t * (3 - 2 * t);
}

function safe(fn: () => void): void {
  try {
    fn();
  } catch (err) {
    console.error('[finale] step failed', err);
  }
}

export class GeraldFinale {
  running = false;
  beat: FinaleBeat = 'off';
  /** Seconds in the current beat / since the start. */
  beatT = 0;
  elapsed = 0;
  // ---- timing beats (feed, wake) ----
  /** Seconds into the current breath, its length and index. */
  cycleT = 0;
  cycleS = 1;
  cycleIndex = 0;
  /** Steps landed and needed in the current timing beat. */
  step = 0;
  steps = 0;
  /** Misses on the current step. */
  misses = 0;
  /** The last press result and a serial that changes with every result (UI feedback). */
  result: PressResult = 'none';
  resultSerial = 0;
  /** Snacks to toss this finale (0 = no feed beat) and snacks eaten. */
  snacksToToss = 0;
  fed = 0;
  /** A snack in flight: progress 0..1, or -1. */
  toss = -1;
  // ---- rain ----
  readonly gems: FinaleGem[];
  gemCount = 0;
  /** Seconds the rain spawns over (rainS, longer in proportion for a belly-bonus rain). */
  rainSpanS = 0;
  caught = 0;
  /** The miner's feet x during the rain and the reward (world units). */
  minerX = SPAWN_X + 0.5;
  // ---- rewards ----
  readonly rewards: FinaleRewards = { keepsake: 0, spare: false, eggTokens: 0, fossilEgg: false, gems: 0, coins: 0, field: 0 };
  private bellyBonus = false;
  private rewarded = false;
  private pendingCoins = 0;
  private idle = 0;
  private tried = false;
  private landed = false;
  private react = 0;
  private flutter = 0;
  private moveDir = 0;
  private moveTarget = Number.NaN;
  private readonly rng = new Rng(1);
  private readonly beatEv: GameEvents['finale:beat'] = { beat: '', step: 0 };
  private readonly doneEv: GameEvents['finale:done'] = { keepsake: 0, eggTokens: 0 };
  private readonly snoreEv: GameEvents['gerald:snore'] = { strength: 0.6 };

  constructor(
    private readonly ctx: Ctx,
    private readonly cast: CinematicCast,
    private readonly cinematic: RebirthCinematic,
    private readonly reducedMotion: () => boolean = () => false,
  ) {
    const F = ctx.balance.ladder.finale;
    const n = F.rainGems + F.bellyGems;
    this.gems = [];
    for (let i = 0; i < n; i++) this.gems.push({ x: 0, y: 0, vy: 0, at: 0, state: 3, rarity: RARITY.Uncommon + (i % 4) });
    // The purse is the new field's: the rebirth resets coins first.
    ctx.bus.on('rebirth:done', () => this.payOut());
  }

  private get F(): Balance['ladder']['finale'] {
    return this.ctx.balance.ladder.finale;
  }

  /** World y of the cavern floor (the miner's feet) and of its roof. */
  floorY(): number {
    const G = this.ctx.balance.gerald;
    return -(G.cavernTopRow + G.cavernRows);
  }
  roofY(): number {
    return -this.ctx.balance.gerald.cavernTopRow;
  }

  /** Start on 'finale:request'. Refused (false) before Gerald has been seen or while something runs. */
  request(): boolean {
    const ctx = this.ctx;
    if (this.running || this.cinematic.running || !ctx.state.geraldSeen) return false;
    const F = this.F;
    this.running = true;
    this.beat = 'off';
    this.elapsed = 0;
    this.fed = 0;
    this.toss = -1;
    this.caught = 0;
    this.gemCount = 0;
    this.bellyBonus = false;
    this.rewarded = false;
    this.pendingCoins = 0;
    this.result = 'none';
    this.moveDir = 0;
    this.moveTarget = Number.NaN;
    this.minerX = SPAWN_X + 0.5;
    this.snacksToToss = Math.min(Math.max(0, Math.floor(ctx.state.snacks || 0)), F.maxTosses);
    const st = ctx.state;
    this.rng.state = (st.fieldNumber * 7919 + st.stats.finales * 104729 + 17) >>> 0;
    safe(() => ctx.gameplay.block('cinematic'));
    safe(() => ctx.player.setFrozen(true));
    const G = ctx.balance.gerald;
    safe(() => ctx.player.teleport(SPAWN_X, G.cavernTopRow + G.cavernRows - 1));
    const g = this.cast.gerald;
    g.forceVisible = true;
    g.breathPeak = F.beatAt;
    safe(() => ctx.render.cut(SPAWN_X + 0.5, this.frameY(), FRAME_HOLD_S, FRAME_ZOOM));
    ctx.bus.emit('finale:start', {});
    this.enter('intro');
    return true;
  }

  /** Camera framing: his face and the cavern floor in one shot. */
  private frameY(): number {
    return (this.cast.gerald.faceY() + this.floorY()) * 0.5 + 0.6;
  }

  private emitBeat(beat: FinaleBeatEvent, step: number): void {
    this.beatEv.beat = beat;
    this.beatEv.step = step;
    this.ctx.bus.emit('finale:beat', this.beatEv);
  }

  private shake(amount: number, s: number): void {
    const k = this.reducedMotion() ? this.F.reducedMotionShake : 1;
    safe(() => this.ctx.render.shake(amount * k, s));
  }

  private say(trigger: string): void {
    safe(() => void this.ctx.inspector.trigger(trigger, { priority: true }));
  }

  private enter(b: FinaleBeat): void {
    const F = this.F;
    const ctx = this.ctx;
    this.beat = b;
    this.beatT = 0;
    if (b !== 'intro') safe(() => ctx.render.focus(SPAWN_X + 0.5, this.frameY(), FRAME_HOLD_S, FRAME_ZOOM));
    switch (b) {
      case 'intro':
        this.emitBeat('intro', 0);
        break;
      case 'feed':
        this.startTiming(this.snacksToToss, F.feedCycleS);
        this.emitBeat('feedStart', this.snacksToToss);
        this.emitBeat('cycle', 0);
        break;
      case 'roll':
        this.bellyBonus = true;
        this.emitBeat('roll', 0);
        this.say('finale.roll');
        this.shake(F.rollShake, 0.6);
        break;
      case 'wake':
        this.startTiming(F.tickles, F.wakeCycleS);
        this.emitBeat('wakeStart', F.tickles);
        this.emitBeat('cycle', 0);
        break;
      case 'roar':
        this.emitBeat('roar', 0);
        this.say('finale.roar');
        this.shake(F.roarShake, F.roarShakeS);
        safe(() => {
          const p = ctx.render.particles;
          const g = this.cast.gerald;
          for (let i = 0; i < 5; i++) p.burst(g.mouthX() + (i - 2) * 3.2, this.roofY() - 0.4, 0x9a8a78, 10, 1.4);
          p.poof(g.mouthX(), g.mouthY());
        });
        break;
      case 'rain':
        this.setupRain();
        this.emitBeat('rainStart', this.gemCount);
        break;
      case 'reward':
        this.grant();
        this.emitBeat('reward', this.rewards.keepsake);
        break;
      default:
        break;
    }
  }

  private startTiming(steps: number, cycleS: number): void {
    this.steps = steps;
    this.step = 0;
    this.cycleS = cycleS;
    this.cycleT = 0;
    this.cycleIndex = 0;
    this.misses = 0;
    this.idle = 0;
    this.tried = false;
    this.landed = false;
    this.react = 0;
  }

  // ---- input (the UI calls these) --------------------------------------------------------------

  /** Space / Enter / tap / the action button: toss or tickle (or continue from the reward card). */
  press(): void {
    if (!this.running) return;
    if (this.beat === 'reward') {
      this.continue();
      return;
    }
    if (this.beat !== 'feed' && this.beat !== 'wake') return;
    // One try per breath; none while he reacts to the last one.
    if (this.react > 0 || this.tried || this.landed || this.step >= this.steps) return;
    this.tried = true;
    this.idle = 0;
    const d = this.cycleT - this.cycleS * this.F.beatAt;
    if (Math.abs(d) <= this.F.windowS) {
      this.land('hit');
      return;
    }
    this.misses++;
    this.result = d < 0 ? 'early' : 'late';
    this.resultSerial++;
    this.emitBeat('miss', d < 0 ? 0 : 1);
  }

  /** Rain: walk left (-1), right (1) or stop (0). Keys and the touch buttons. */
  setMove(dir: number): void {
    this.moveDir = dir < 0 ? -1 : dir > 0 ? 1 : 0;
    if (this.moveDir !== 0) this.moveTarget = Number.NaN;
  }

  /** Rain: walk toward a world x (a held pointer), NaN to stop. */
  moveToward(worldX: number): void {
    this.moveTarget = Number.isFinite(worldX) ? worldX : Number.NaN;
    if (Number.isFinite(worldX)) this.moveDir = 0;
  }

  /** Skip (the button, Esc): straight to the reward card with the same rewards. At the card: continue. */
  skip(): void {
    if (!this.running) return;
    if (this.beat === 'reward') {
      this.continue();
      return;
    }
    const F = this.F;
    if (this.snacksToToss > 0) {
      this.fed = this.snacksToToss;
      this.bellyBonus = true;
    }
    if (this.beat === 'rain') {
      let left = 0;
      for (let i = 0; i < this.gemCount; i++) {
        const g = this.gems[i];
        if (g.state < 2) {
          left++;
          g.state = 3;
        }
      }
      this.caught += Math.round(left * F.skipCatchFrac);
    } else {
      this.gemCount = F.rainGems + (this.bellyBonus ? F.bellyGems : 0);
      this.caught += Math.round(this.gemCount * F.skipCatchFrac);
    }
    this.toss = -1;
    this.calmGerald();
    this.enter('reward');
  }

  /** Leave the reward card: hand over to the rebirth cinematic (the sneeze). */
  continue(): void {
    if (!this.running) return;
    if (this.beat !== 'reward') this.skip();
    if (!this.running) return;
    const ctx = this.ctx;
    this.running = false;
    this.beat = 'off';
    this.moveDir = 0;
    this.moveTarget = Number.NaN;
    const m = this.cast.miner;
    if (m) {
      m.override.active = false;
      m.override.visible = true;
      m.override.squash = 0;
      m.override.spin = 0;
    }
    this.calmGerald();
    this.emitBeat('end', 0);
    // The cinematic takes the 'cinematic' block over (block() is idempotent): no SDK blip.
    if (!this.cinematic.request()) {
      this.cast.gerald.sleep();
      safe(() => ctx.player.setFrozen(false));
      safe(() => ctx.gameplay.unblock('cinematic'));
      this.payOut();
    }
  }

  /** CharactersApi.skipCinematic during the finale (a tab hide): rewards, hand-over and rebirth now. */
  skipAll(): void {
    if (!this.running) return;
    if (this.beat !== 'reward') this.skip();
    this.continue();
    this.cinematic.skip();
  }

  /** Gerald back to plain sleep (he stays on screen: the cinematic wakes him next). */
  private calmGerald(): void {
    const g = this.cast.gerald;
    g.breath = Number.NaN;
    g.munch = 0;
    g.roll = 0;
    g.twitch = 0;
    g.yawn = 0;
    g.lean = 0;
    g.eyeOpen = 0;
    this.flutter = 0;
  }

  // ---- the beats ---------------------------------------------------------------------------------

  private land(how: 'hit' | 'auto'): void {
    const F = this.F;
    this.landed = true;
    this.misses = 0;
    this.idle = 0;
    this.step++;
    this.react = F.reactS;
    this.result = how;
    this.resultSerial++;
    if (how === 'auto') this.emitBeat('auto', this.step);
    if (this.beat === 'feed') {
      this.toss = 0;
      return;
    }
    // A tickle: his snout twitches; the second one flutters an eye open.
    const g = this.cast.gerald;
    g.twitch = 1;
    if (this.step === 2) this.flutter = 0.7;
    this.emitBeat('tickle', this.step);
    this.shake(F.tickleShake, 0.3);
    safe(() => this.ctx.render.particles.sparkle(g.noseX(), g.noseY(), 0xffffff, 8));
  }

  private munch(): void {
    const g = this.cast.gerald;
    this.toss = -1;
    this.fed++;
    g.munch = 1;
    this.emitBeat('feed', this.fed);
    if (this.fed === 1) this.say('finale.feed');
    safe(() => this.ctx.render.particles.burst(g.mouthX(), g.mouthY(), 0xc8874a, 8, 0.8));
  }

  private updateTiming(dt: number): void {
    const F = this.F;
    const beatS = this.cycleS * F.beatAt;
    const prev = this.cycleT;
    this.cycleT += dt;
    // His snore: the sound's inhale tops out on the beat (an audio cue for the timing ring).
    const snoreAt = Math.max(0, beatS - SNORE_INHALE_S);
    if (prev < snoreAt && this.cycleT >= snoreAt && this.step < this.steps) this.ctx.bus.emit('gerald:snore', this.snoreEv);
    // The beat: a step owed by misses or idle breaths lands by itself now.
    if (prev < beatS && this.cycleT >= beatS && !this.landed && this.react <= 0 && this.step < this.steps) {
      if (this.misses >= F.maxMisses || this.idle >= F.idleCycles) this.land('auto');
    }
    // The window closed with no press this breath: one more idle breath.
    const shut = beatS + F.windowS;
    if (prev < shut && this.cycleT >= shut && !this.tried && !this.landed) this.idle++;
    if (this.cycleT >= this.cycleS) {
      this.cycleT -= this.cycleS;
      if (this.cycleT > this.cycleS) this.cycleT = 0;
      this.cycleIndex++;
      this.tried = false;
      this.landed = false;
      if (this.step < this.steps) this.emitBeat('cycle', this.cycleIndex);
    }
  }

  private setupRain(): void {
    const F = this.F;
    const n = Math.min(this.gems.length, F.rainGems + (this.bellyBonus ? F.bellyGems : 0));
    this.gemCount = n;
    // A heavier rain lasts longer, not denser: the same gems per second to chase.
    this.rainSpanS = F.rainGems > 0 ? (F.rainS * n) / F.rainGems : F.rainS;
    const cx = SPAWN_X + 0.5;
    const half = F.rainHalfWidth;
    const roof = this.roofY() - 0.6;
    const ph = this.rng.next() * Math.PI * 2;
    for (let i = 0; i < this.gems.length; i++) {
      const g = this.gems[i];
      if (i >= n) {
        g.state = 3;
        continue;
      }
      // A sweeping curtain with jitter: catchable by walking, never two far corners at once.
      const x = cx + half * 0.85 * Math.sin(ph + i * 0.55) + (this.rng.next() * 2 - 1) * 1.2;
      g.x = x < cx - half ? cx - half : x > cx + half ? cx + half : x;
      g.y = roof;
      g.vy = -1.2 - this.rng.next();
      g.at = (i / n) * this.rainSpanS + this.rng.next() * 0.12;
      g.state = 0;
    }
    const m = this.cast.miner;
    if (m) {
      m.override.active = true;
      m.override.visible = true;
      m.override.spin = 0;
      m.override.squash = 0;
    }
  }

  private updateRain(dt: number): void {
    const F = this.F;
    // Walk.
    const cx = SPAWN_X + 0.5;
    const lim = F.rainHalfWidth + 0.4;
    let dir = this.moveDir;
    if (dir === 0 && Number.isFinite(this.moveTarget)) {
      const d = this.moveTarget - this.minerX;
      dir = d > 0.08 ? 1 : d < -0.08 ? -1 : 0;
    }
    if (dir !== 0) {
      let x = this.minerX + dir * F.walkCellsPerS * dt;
      if (Number.isFinite(this.moveTarget) && this.moveDir === 0) {
        if ((dir > 0 && x > this.moveTarget) || (dir < 0 && x < this.moveTarget)) x = this.moveTarget;
      }
      this.minerX = x < cx - lim ? cx - lim : x > cx + lim ? cx + lim : x;
    }
    // Fall and catch.
    const floor = this.floorY();
    const catchTop = floor + 1.25;
    let open = 0;
    for (let i = 0; i < this.gemCount; i++) {
      const g = this.gems[i];
      if (g.state === 0) {
        if (this.beatT >= g.at) g.state = 1;
        else {
          open++;
          continue;
        }
      }
      if (g.state !== 1) continue;
      g.vy -= F.gemGravity * dt;
      g.y += g.vy * dt;
      const dx = g.x - this.minerX;
      // Below his hat: caught if he is under it (a slow frame may carry it past the floor in one step).
      if (g.y <= catchTop && dx <= F.catchRadius && dx >= -F.catchRadius) {
        g.state = 2;
        this.caught++;
        this.emitBeat('catch', this.caught);
        safe(() => this.ctx.render.particles.sparkle(g.x, g.y, 0xffd84a, 4));
        continue;
      }
      if (g.y <= floor + 0.15) {
        g.state = 3;
        safe(() => this.ctx.render.particles.burst(g.x, floor + 0.1, 0x9a8a78, 3, 0.5));
        continue;
      }
      open++;
    }
    if ((open === 0 && this.beatT >= this.rainSpanS * 0.5) || this.beatT >= this.rainSpanS + 4) {
      for (let i = 0; i < this.gemCount; i++) if (this.gems[i].state < 2) this.gems[i].state = 3;
      this.enter('reward');
    }
  }

  /** Everything is granted here, once: the card shows it and 'finale:done' tells everyone. */
  private grant(): void {
    if (this.rewarded) return;
    this.rewarded = true;
    const ctx = this.ctx;
    const F = this.F;
    const st = ctx.state;
    if (!Array.isArray(st.keepsakes) || st.keepsakes.length < KEEPSAKE_COUNT) {
      const ks = new Array<boolean>(KEEPSAKE_COUNT).fill(false);
      if (Array.isArray(st.keepsakes)) for (let i = 0; i < st.keepsakes.length && i < KEEPSAKE_COUNT; i++) ks[i] = !!st.keepsakes[i];
      st.keepsakes = ks;
    }
    const k = nextKeepsake(st.keepsakes, st.stats.finales);
    const spare = st.keepsakes[k] === true;
    st.keepsakes[k] = true;
    const fed = this.fed > 0 || this.bellyBonus;
    const tokens = F.eggTokens + (fed ? F.bellyEggTokens : 0) + (spare ? F.spareKeepsakeTokens : 0);
    st.eggTokens = (st.eggTokens || 0) + tokens;
    if (fed) st.eggs.push({ id: st.nextId++, kind: 'fossil' });
    // He ate them all (the rebirth clears snacks anyway).
    st.snacks = 0;
    st.stats.finales = (st.stats.finales || 0) + 1;
    const coins = Math.max(0, Math.round(this.caught * gemCoins(st, ctx.balance)));
    this.pendingCoins = coins;
    const r = this.rewards;
    r.keepsake = k;
    r.spare = spare;
    r.eggTokens = tokens;
    r.fossilEgg = fed;
    r.gems = this.caught;
    r.coins = coins;
    r.field = st.fieldNumber + 1;
    this.doneEv.keepsake = k;
    this.doneEv.eggTokens = tokens;
    ctx.bus.emit('finale:done', this.doneEv);
  }

  private payOut(): void {
    const c = this.pendingCoins;
    if (c <= 0) return;
    this.pendingCoins = 0;
    const ctx = this.ctx;
    safe(() => ctx.economy.addCoins(c, 'finale'));
    ctx.bus.emit('save:request', { reason: 'finale', immediate: true });
  }

  // ---- per frame -----------------------------------------------------------------------------------

  update(dt: number): void {
    if (!this.running) return;
    const F = this.F;
    const d = dt > 0.1 ? 0.1 : dt > 0 ? dt : 0;
    this.elapsed += d;
    this.beatT += d;
    const g = this.cast.gerald;
    if (this.react > 0) this.react -= d;
    if (g.twitch > 0) g.twitch = Math.max(0, g.twitch - d * 2.5);
    if (g.munch > 0) g.munch = Math.max(0, g.munch - d / 0.9);
    if (this.flutter > 0) {
      this.flutter -= d;
      g.eyeOpen = this.flutter > 0 ? 0.32 * Math.sin((this.flutter / 0.7) * Math.PI) : 0;
    }
    // Breathing: on the timing beat while feeding and tickling, a calm breath otherwise.
    const timing = this.beat === 'feed' || this.beat === 'wake';
    g.breath = timing ? this.cycleT / this.cycleS : (this.elapsed % 2.4) / 2.4;
    switch (this.beat) {
      case 'intro':
        if (this.beatT >= F.introS) this.enter(this.snacksToToss > 0 ? 'feed' : 'wake');
        break;
      case 'feed':
        if (this.toss >= 0) {
          this.toss += d / F.tossS;
          if (this.toss >= 1) this.munch();
        }
        if (this.step < this.steps) this.updateTiming(d);
        else if (this.react <= 0 && this.toss < 0) this.enter('roll');
        break;
      case 'roll': {
        const up = smooth(this.beatT / 0.6);
        const down = 1 - smooth((this.beatT - (F.rollS - 0.7)) / 0.7);
        g.roll = Math.min(up, down);
        if (this.beatT >= F.rollS) {
          g.roll = 0;
          this.enter('wake');
        }
        break;
      }
      case 'wake':
        if (this.step < this.steps) this.updateTiming(d);
        else if (this.react <= 0) this.enter('roar');
        break;
      case 'roar': {
        const t = this.beatT;
        g.yawn = t < 0.25 ? smooth(t / 0.25) : 1 - smooth((t - (F.roarS - 0.45)) / 0.45);
        g.lean = 0.6 * g.yawn;
        if (t >= F.roarS) {
          g.yawn = 0;
          g.lean = 0;
          this.enter('rain');
        }
        break;
      }
      case 'rain':
        this.updateRain(d);
        break;
      case 'reward': {
        // Walk back to the middle for the sneeze.
        const cx = SPAWN_X + 0.5;
        this.minerX += (cx - this.minerX) * (1 - Math.exp(-6 * d));
        if (this.beatT >= F.rewardAutoS) this.continue();
        break;
      }
      default:
        break;
    }
    if (!this.running) return;
    const m = this.cast.miner;
    if (m && m.override.active) {
      m.override.x = this.minerX;
      m.override.y = this.floorY();
    }
  }
}
