/**
 * Roadmap Phase 3, lane G: the Gerald finale state machine (src/characters/finale.ts) through the
 * real CharactersApi: refusal, the feed path with and without snacks, timing (hit, early miss,
 * auto-success after misses and when idle), skip gives the same rewards, keepsake order and
 * wrap-around, the rebirth happens exactly once, gameplay is blocked once and released once, a tab
 * hide (skipCinematic) applies everything at once, and the purse is paid in the new field.
 */
import { describe, expect, it } from 'vitest';
import { createCharacters, type CharactersImpl } from '../src/characters/characters';
import { createInspector } from '../src/characters/inspector';
import { FINALE_BEAT_EVENTS, gemCoins, nextKeepsake, type GeraldFinale } from '../src/characters/finale';
import { BALANCE } from '../src/config/balance';
import type { CoinSource } from '../src/core/events';
import { SPAWN_X, SURFACE_Y } from '../src/core/field';
import { KEEPSAKE_COUNT } from '../src/core/state';
import { FakePlatform, createTestCtx, type FakeWorld } from '../src/core/testing';
import { applyRebirthToState } from '../src/economy/rebirth';
import { createGameplay } from '../src/platform/gameplay';

const F = BALANCE.ladder.finale;
const DT = 1 / 60;

function rig(opts: { seen?: boolean; snacks?: number; inspector?: boolean } = {}) {
  const ctx = createTestCtx();
  // The real Inspector, created before characters as in game.ts (it unmutes on 'rebirth:done' first).
  if (opts.inspector) {
    ctx.state.fieldMaxDepth = 1014; // a deep hole: no fresh-field opener holding lines back
    ctx.inspector = createInspector(ctx);
  }
  const log: string[] = [];
  const beats: string[] = [];
  const coins: { amount: number; source: CoinSource }[] = [];
  const saves: string[] = [];
  let rebirths = 0;
  ctx.gameplay = {
    block: (r) => log.push('block:' + r),
    unblock: (r) => log.push('unblock:' + r),
    active: true,
    begin: () => {},
  };
  ctx.economy.applyRebirth = () => {
    log.push('applyRebirth');
    applyRebirthToState(ctx.state, BALANCE);
  };
  ctx.economy.addCoins = (amount, source) => {
    coins.push({ amount, source });
    ctx.state.coins += amount;
  };
  (ctx.world as FakeWorld).reset = (n: number) => void log.push('world.reset:' + n);
  ctx.rivals.newField = () => void log.push('rivals.newField');
  ctx.bus.on('rebirth:done', () => {
    rebirths++;
    log.push('rebirth:done');
  });
  ctx.bus.on('rebirth:cinematicStart', () => log.push('cinematicStart'));
  ctx.bus.on('finale:start', () => log.push('finale:start'));
  ctx.bus.on('finale:done', (p) => log.push(`finale:done:${p.keepsake}:${p.eggTokens}`));
  ctx.bus.on('finale:beat', (p) => beats.push(p.beat));
  ctx.bus.on('save:request', (p) => saves.push(p.reason));
  ctx.state.geraldSeen = opts.seen ?? true;
  ctx.state.snacks = opts.snacks ?? 0;
  const ch = createCharacters(ctx) as CharactersImpl;
  ch.init();
  const fin = ch.internals.finale;
  const run = (seconds: number, each?: (f: GeraldFinale) => void): void => {
    const n = Math.round(seconds / DT);
    for (let i = 0; i < n; i++) {
      each?.(fin);
      ch.update(DT, 1);
    }
  };
  /** Frames until `cond` holds (or the limit), returning the seconds it took. */
  const until = (cond: () => boolean, limitS = 120): number => {
    let t = 0;
    while (!cond() && t < limitS) {
      ch.update(DT, 1);
      t += DT;
    }
    return t;
  };
  return { ctx, ch, fin, log, beats, coins, saves, run, until, rebirths: () => rebirths };
}

/**
 * The 'cinematic' block is taken at the start and released once, last: the cinematic's own
 * block() at the hand-over is the same reason (idempotent in the real gate), never after a release.
 */
function expectHeldOnce(log: readonly string[]): void {
  const gate = log.filter((l) => l.endsWith(':cinematic'));
  expect(gate[0]).toBe('block:cinematic');
  expect(gate.filter((l) => l === 'unblock:cinematic')).toEqual(['unblock:cinematic']);
  expect(gate[gate.length - 1]).toBe('unblock:cinematic');
  expect(log[log.length - 1]).toBe('unblock:cinematic');
}

/** Advance to just before / at the next beat of the current breath. */
function toBeat(r: ReturnType<typeof rig>, offsetS = 0): void {
  const f = r.fin;
  const beatS = f.cycleS * F.beatAt + offsetS;
  // Start of a fresh breath first, so the press is this breath's only try.
  const startIdx = f.cycleIndex;
  r.until(() => f.cycleIndex > startIdx || f.beat !== 'feed' && f.beat !== 'wake', 10);
  r.until(() => f.cycleT >= beatS || (f.beat !== 'feed' && f.beat !== 'wake'), 10);
}

describe('Gerald finale: start and refusal', () => {
  it('is refused before Gerald has been seen; rebirth:request still runs the plain cinematic', () => {
    const r = rig({ seen: false });
    r.ctx.bus.emit('finale:request', {});
    expect(r.ch.finale).toBe(false);
    expect(r.ch.cinematic).toBe(false);
    expect(r.log).toEqual([]);
    // The direct path (tests, debug) is unchanged: no finale, straight to the cinematic.
    r.ctx.state.geraldSeen = true;
    r.ctx.bus.emit('rebirth:request', {});
    expect(r.ch.finale).toBe(false);
    expect(r.ch.cinematic).toBe(true);
    r.run(7);
    expect(r.rebirths()).toBe(1);
    expect(r.log).not.toContain('finale:start');
  });

  it('blocks gameplay once, freezes the miner in the cavern and reports cinematic + finale', () => {
    const r = rig();
    const tp: string[] = [];
    r.ctx.player.teleport = (x, y) => void tp.push(`${x},${y}`);
    r.ctx.bus.emit('finale:request', {});
    expect(r.ch.finale).toBe(true);
    expect(r.ch.cinematic).toBe(true);
    expect(r.log.slice(0, 2)).toEqual(['block:cinematic', 'finale:start']);
    const G = BALANCE.gerald;
    expect(tp[0]).toBe(`${SPAWN_X},${G.cavernTopRow + G.cavernRows - 1}`);
    // A second request while it runs is ignored.
    r.ctx.bus.emit('finale:request', {});
    expect(r.log.filter((l) => l === 'block:cinematic').length).toBe(1);
  });
});

describe('Gerald finale: the whole set piece with no input (never a fail state)', () => {
  it('without snacks: intro, three tickles, roar, rain, reward, then the sneeze and exactly one rebirth', () => {
    const r = rig();
    const tokens0 = r.ctx.state.eggTokens;
    r.ctx.bus.emit('finale:request', {});
    const t = r.until(() => !r.ch.cinematic, 120);
    expect(r.ch.cinematic).toBe(false);
    expect(t).toBeGreaterThan(15);
    expect(t).toBeLessThan(60);
    expect(r.rebirths()).toBe(1);
    expect(r.log.filter((l) => l === 'applyRebirth').length).toBe(1);
    expectHeldOnce(r.log);
    // The finale's beats, in order (no feeding without snacks).
    const order = r.beats.filter((b) => b !== 'cycle' && b !== 'auto' && b !== 'catch');
    expect(order).toEqual(['intro', 'wakeStart', 'tickle', 'tickle', 'tickle', 'roar', 'rainStart', 'reward', 'end']);
    expect(r.beats.filter((b) => b === 'auto').length).toBe(F.tickles);
    expect(r.beats.every((b) => (FINALE_BEAT_EVENTS as readonly string[]).includes(b))).toBe(true);
    // finale:done before the cinematic; rewards granted once.
    const done = r.log.findIndex((l) => l.startsWith('finale:done'));
    expect(done).toBeGreaterThan(0);
    expect(done).toBeLessThan(r.log.indexOf('cinematicStart'));
    expect(r.ctx.state.keepsakes[0]).toBe(true);
    expect(r.ctx.state.eggTokens).toBe(tokens0 + F.eggTokens);
    expect(r.ctx.state.stats.finales).toBe(1);
    expect(r.ctx.state.fieldNumber).toBe(2);
    expect(r.ctx.state.player.y).toBe(SURFACE_Y);
  });

  it('with snacks: feeding first (one toss per snack, at most maxTosses), the roll-over and its belly bonus', () => {
    const r = rig({ snacks: 2 });
    const eggs0 = r.ctx.state.eggs.length;
    const tokens0 = r.ctx.state.eggTokens;
    let rainGems = -1;
    r.ctx.bus.on('finale:beat', (p) => {
      if (p.beat === 'rainStart') rainGems = p.step;
    });
    r.ctx.bus.emit('finale:request', {});
    r.until(() => !r.ch.cinematic, 120);
    const order = r.beats.filter((b) => b !== 'cycle' && b !== 'auto' && b !== 'catch');
    expect(order).toEqual(['intro', 'feedStart', 'feed', 'feed', 'roll', 'wakeStart', 'tickle', 'tickle', 'tickle', 'roar', 'rainStart', 'reward', 'end']);
    expect(rainGems).toBe(F.rainGems + F.bellyGems);
    expect(r.ctx.state.eggTokens).toBe(tokens0 + F.eggTokens + F.bellyEggTokens);
    expect(r.ctx.state.eggs.length).toBe(eggs0 + 1);
    expect(r.ctx.state.eggs[r.ctx.state.eggs.length - 1].kind).toBe('fossil');
    expect(r.ctx.state.snacks).toBe(0);
    expect(r.rebirths()).toBe(1);
  });

  it('many snacks still mean at most maxTosses tosses (the rest go in the last gulp)', () => {
    const r = rig({ snacks: 9 });
    let toss = -1;
    r.ctx.bus.on('finale:beat', (p) => {
      if (p.beat === 'feedStart') toss = p.step;
    });
    r.ctx.bus.emit('finale:request', {});
    r.until(() => !r.ch.cinematic, 120);
    expect(toss).toBe(F.maxTosses);
    expect(r.beats.filter((b) => b === 'feed').length).toBe(F.maxTosses);
    expect(r.ctx.state.snacks).toBe(0);
  });
});

describe('Gerald finale: timing', () => {
  it('a press on the beat lands; an early press is a miss that only spends that breath', () => {
    const r = rig({ snacks: 1 });
    r.ctx.bus.emit('finale:request', {});
    r.until(() => r.fin.beat === 'feed');
    expect(r.fin.steps).toBe(1);
    // Early: well before the window.
    r.until(() => r.fin.cycleT >= 0.2);
    r.fin.press();
    expect(r.fin.result).toBe('early');
    expect(r.fin.misses).toBe(1);
    expect(r.fin.step).toBe(0);
    // A second press in the same breath does nothing.
    const serial = r.fin.resultSerial;
    r.fin.press();
    expect(r.fin.resultSerial).toBe(serial);
    // Next breath, on the beat: it lands.
    toBeat(r);
    r.fin.press();
    expect(r.fin.result).toBe('hit');
    expect(r.fin.step).toBe(1);
    r.until(() => r.beats.includes('feed'), 3);
    expect(r.fin.fed).toBe(1);
  });

  it('after maxMisses misses the step lands by itself on the next beat', () => {
    const r = rig();
    r.ctx.bus.emit('finale:request', {});
    r.until(() => r.fin.beat === 'wake');
    for (let i = 0; i < F.maxMisses; i++) {
      const idx = r.fin.cycleIndex;
      r.until(() => r.fin.cycleIndex > idx, 5);
      r.until(() => r.fin.cycleT >= 0.15, 5);
      r.fin.press();
      expect(r.fin.result).toBe('early');
    }
    expect(r.fin.step).toBe(0);
    expect(r.fin.misses).toBe(F.maxMisses);
    r.until(() => r.fin.step === 1, 5);
    expect(r.fin.result).toBe('auto');
    expect(r.beats).toContain('auto');
  });

  it('idle breaths land a step by itself too, and a press resets the idle count', () => {
    const r = rig();
    r.ctx.bus.emit('finale:request', {});
    r.until(() => r.fin.beat === 'wake');
    const t = r.until(() => r.fin.step === 1, 20);
    // idleCycles whole breaths, then the beat of the next one.
    const expectS = F.idleCycles * F.wakeCycleS + F.wakeCycleS * F.beatAt;
    expect(t).toBeGreaterThan(expectS - 0.1);
    expect(t).toBeLessThan(expectS + 0.2);
  });

  it('three hits on the beat wake him for the roar without any auto step', () => {
    const r = rig();
    r.ctx.bus.emit('finale:request', {});
    r.until(() => r.fin.beat === 'wake');
    for (let i = 0; i < F.tickles; i++) {
      toBeat(r, 0.05);
      r.fin.press();
      expect(r.fin.result).toBe('hit');
    }
    r.until(() => r.fin.beat === 'roar', 3);
    expect(r.fin.beat).toBe('roar');
    expect(r.beats).not.toContain('auto');
  });
});

describe('Gerald finale: the ore rain and the purse', () => {
  it('walking under the ore catches it; the purse is paid in the new field as finale coins, then saved', () => {
    const r = rig();
    r.ctx.bus.emit('finale:request', {});
    r.until(() => r.fin.beat === 'rain');
    // Follow the lowest falling gem.
    r.until(() => r.fin.beat !== 'rain', 20);
    // (No input above: compare with a follower run.)
    const idle = r.fin.rewards.gems;
    const r2 = rig();
    r2.ctx.bus.emit('finale:request', {});
    r2.until(() => r2.fin.beat === 'rain');
    while (r2.fin.beat === 'rain') {
      let best = -1;
      let lowest = Infinity;
      for (let i = 0; i < r2.fin.gemCount; i++) {
        const g = r2.fin.gems[i];
        if (g.state === 1 && g.y < lowest) {
          lowest = g.y;
          best = i;
        }
      }
      r2.fin.moveToward(best >= 0 ? r2.fin.gems[best].x : Number.NaN);
      r2.ch.update(DT, 1);
    }
    expect(r2.fin.rewards.gems).toBeGreaterThan(idle);
    expect(r2.fin.rewards.gems).toBeGreaterThan(F.rainGems * 0.6);
    const want = Math.round(r2.fin.rewards.gems * gemCoins(r2.ctx.state, BALANCE));
    expect(r2.fin.rewards.coins).toBe(want);
    expect(r2.coins).toEqual([]); // not before the rebirth (it resets coins)
    r2.until(() => !r2.ch.cinematic, 30);
    expect(r2.coins).toEqual([{ amount: want, source: 'finale' }]);
    expect(r2.ctx.state.coins).toBe(want);
    expect(r2.saves).toContain('finale');
  });

  it('gem coins use the permanent multiplier of the coming rebirth', () => {
    const ctx = createTestCtx();
    const a = gemCoins(ctx.state, BALANCE);
    ctx.state.rebirths = 3;
    const b = gemCoins(ctx.state, BALANCE);
    expect(b / a).toBeCloseTo((1 + 4 * BALANCE.rebirth.valueBonusPerRebirth) / (1 + BALANCE.rebirth.valueBonusPerRebirth), 6);
  });
});

describe('Gerald finale: skip, tab hide and rewards', () => {
  it('Skip jumps to the reward card with the same rewards (and half of the rain), then continue sneezes', () => {
    const played = rig({ snacks: 1 });
    played.ctx.bus.emit('finale:request', {});
    played.until(() => played.fin.beat === 'reward', 120);
    const skipped = rig({ snacks: 1 });
    skipped.ctx.bus.emit('finale:request', {});
    skipped.run(0.5);
    skipped.fin.skip();
    expect(skipped.fin.beat).toBe('reward');
    expect(skipped.ch.cinematic).toBe(true);
    const a = played.fin.rewards;
    const b = skipped.fin.rewards;
    expect(b.keepsake).toBe(a.keepsake);
    expect(b.eggTokens).toBe(a.eggTokens);
    expect(b.fossilEgg).toBe(true);
    expect(b.gems).toBe(Math.round((F.rainGems + F.bellyGems) * F.skipCatchFrac));
    expect(skipped.ctx.state.stats.finales).toBe(1);
    // Skip again (Esc on the card) continues into the cinematic: one rebirth.
    skipped.fin.skip();
    expect(skipped.ch.finale).toBe(false);
    expect(skipped.ch.cinematic).toBe(true);
    skipped.until(() => !skipped.ch.cinematic, 10);
    expect(skipped.rebirths()).toBe(1);
  });

  it('skipping mid-rain keeps the catch so far and pays half of what is still to fall', () => {
    const r = rig();
    r.ctx.bus.emit('finale:request', {});
    r.until(() => r.fin.beat === 'rain');
    r.run(1.5);
    const caught = r.fin.caught;
    let left = 0;
    for (let i = 0; i < r.fin.gemCount; i++) if (r.fin.gems[i].state < 2) left++;
    r.fin.skip();
    expect(r.fin.rewards.gems).toBe(caught + Math.round(left * F.skipCatchFrac));
  });

  it('a tab hide (skipCinematic) applies the rewards, the rebirth and the purse at once', () => {
    const r = rig();
    r.ctx.bus.emit('finale:request', {});
    r.run(3);
    r.ch.skipCinematic();
    expect(r.ch.cinematic).toBe(false);
    expect(r.ch.finale).toBe(false);
    expect(r.rebirths()).toBe(1);
    expect(r.ctx.state.keepsakes[0]).toBe(true);
    expect(r.coins.length).toBe(1);
    expect(r.coins[0].source).toBe('finale');
    expectHeldOnce(r.log);
  });

  it('the reward card continues by itself after rewardAutoS', () => {
    const r = rig();
    r.ctx.bus.emit('finale:request', {});
    r.fin.skip();
    expect(r.fin.beat).toBe('reward');
    r.run(F.rewardAutoS - 0.5);
    expect(r.ch.finale).toBe(true);
    r.run(1);
    expect(r.ch.finale).toBe(false);
    expect(r.ch.cinematic).toBe(true);
  });

  it('press on the reward card continues', () => {
    const r = rig();
    r.ctx.bus.emit('finale:request', {});
    r.fin.skip();
    r.fin.press();
    expect(r.ch.finale).toBe(false);
    expect(r.log).toContain('cinematicStart');
  });
});

describe('Gerald finale: keepsakes in order, then round again', () => {
  it('nextKeepsake: the first not yet earned; all earned: finales % count', () => {
    const k = new Array(KEEPSAKE_COUNT).fill(false);
    expect(nextKeepsake(k, 0)).toBe(0);
    k[0] = true;
    k[1] = true;
    k[3] = true;
    expect(nextKeepsake(k, 3)).toBe(2);
    k.fill(true);
    expect(nextKeepsake(k, 8)).toBe(0);
    expect(nextKeepsake(k, 11)).toBe(3);
  });

  it('eight finales earn the eight keepsakes in order; the ninth is a spare paid in tokens', () => {
    const r = rig();
    const got: number[] = [];
    const tok: number[] = [];
    r.ctx.bus.on('finale:done', (p) => {
      got.push(p.keepsake);
      tok.push(p.eggTokens);
    });
    for (let i = 0; i < KEEPSAKE_COUNT + 1; i++) {
      r.ctx.state.geraldSeen = true;
      r.ctx.bus.emit('finale:request', {});
      expect(r.ch.finale).toBe(true);
      r.fin.skipAll();
      expect(r.ch.cinematic).toBe(false);
    }
    expect(got).toEqual([0, 1, 2, 3, 4, 5, 6, 7, KEEPSAKE_COUNT % KEEPSAKE_COUNT]);
    expect(tok.slice(0, KEEPSAKE_COUNT).every((n) => n === F.eggTokens)).toBe(true);
    expect(tok[KEEPSAKE_COUNT]).toBe(F.eggTokens + F.spareKeepsakeTokens);
    expect(r.fin.rewards.spare).toBe(true);
    expect(r.ctx.state.keepsakes.every(Boolean)).toBe(true);
    expect(r.ctx.state.stats.finales).toBe(KEEPSAKE_COUNT + 1);
    expect(r.rebirths()).toBe(KEEPSAKE_COUNT + 1);
  });
});

describe('Gerald finale: the SDK gameplay calls stay paired', () => {
  it('one gameplayStop when it starts, one gameplayStart after the cinematic (the real gate)', () => {
    const r = rig({ snacks: 1 });
    const gp = createGameplay(r.ctx);
    r.ctx.gameplay = gp;
    gp.begin();
    const p = r.ctx.platform as FakePlatform;
    const sdk = (): string[] => p.calls.filter((c) => c === 'gameplayStart' || c === 'gameplayStop');
    r.ctx.bus.emit('finale:request', {});
    expect(gp.active).toBe(false);
    expect(sdk()).toEqual(['gameplayStart', 'gameplayStop']);
    r.until(() => !r.ch.finale, 120);
    expect(r.ch.cinematic).toBe(true); // the hand-over: still blocked, no blip
    expect(sdk()).toEqual(['gameplayStart', 'gameplayStop']);
    r.until(() => !r.ch.cinematic, 20);
    expect(gp.active).toBe(true);
    expect(sdk()).toEqual(['gameplayStart', 'gameplayStop', 'gameplayStart']);
  });
});

describe('Gerald finale: the Inspector', () => {
  it('says the feed, roll and roar lines as they happen (game time stands still), then the twist line in the new field', () => {
    const r = rig({ snacks: 1, inspector: true });
    const insp = r.ctx.inspector;
    const said: string[] = [];
    r.ctx.bus.on('inspector:say', (p) => said.push(p.key));
    insp.trigger('record'); // a line just now: the 20 s gap runs (and game time will not move)
    r.ctx.bus.emit('finale:request', {});
    r.until(() => r.fin.beat === 'rain');
    expect(said).toEqual(expect.arrayContaining(['insp.finale.feed.0', 'insp.finale.roll.0', 'insp.finale.roar.0']));
    r.until(() => !r.ch.cinematic, 60);
    const tw = r.ctx.state.twist;
    expect(tw).not.toBe('none');
    for (let i = 0; i < 40 && !said.some((k) => k.startsWith('insp.twist.')); i++) {
      r.ctx.clock.advance(1);
      insp.update(1);
    }
    expect(said).toContain('insp.twist.' + tw + '.0');
    expect(said.indexOf('insp.twist.' + tw + '.0')).toBeGreaterThan(said.indexOf('insp.rebirth.0'));
  });
});
