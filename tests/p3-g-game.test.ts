/**
 * Roadmap Phase 3, lane G: the finale and the twists in the real game composition (src/game.ts,
 * as tests/integration.test.ts boots it): every gameplay system real, only render / ui / audio /
 * input faked. Catches wiring bugs between the finale, the rebirth orchestration, the economy and
 * the events (Wendy's twin).
 */
import { describe, expect, it } from 'vitest';
import type { CharactersImpl } from '../src/characters/characters';
import { BALANCE } from '../src/config/balance';
import { twistOffers } from '../src/content/twists';
import { SPAWN_X, SURFACE_Y } from '../src/core/field';
import { FakePlatform, noopAudio, noopInput, noopRender, noopUi } from '../src/core/testing';
import { TestClock } from '../src/core/time';
import { createGame, type Game } from '../src/game';

const DT = 1 / 60;

function boot(): Game & { platform: FakePlatform; clock: TestClock } {
  const platform = new FakePlatform();
  const clock = new TestClock();
  const game = createGame({
    platform,
    clock,
    debug: true,
    rngSeed: 7,
    overrides: { render: () => noopRender(), ui: () => noopUi(), audio: () => noopAudio(), input: () => noopInput() },
  });
  game.ctx.bus.strict = true; // a throwing listener fails the test
  game.ctx.characters.init();
  game.ctx.museum.init();
  game.ctx.gameplay.begin();
  return Object.assign(game, { platform, clock });
}

function frames(g: Game, seconds: number, each?: () => void): void {
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    each?.();
    g.ctx.flags.paused = !g.ctx.gameplay.active;
    g.step(DT);
    g.ctx.characters.update(DT, 1);
    g.ctx.rivals.frame(DT);
  }
}

describe('lane G in the real composition', () => {
  it('Wake Gerald: the finale, one rebirth into Field #2 with its twist, the purse and the rewards', () => {
    const g = boot();
    const { ctx } = g;
    frames(g, 0.5);
    ctx.player.teleport(SPAWN_X, BALANCE.gerald.cavernTopRow + BALANCE.gerald.cavernRows - 1);
    frames(g, 2);
    expect(ctx.state.geraldSeen).toBe(true);
    ctx.state.snacks = 2;
    const pick = twistOffers(2)[1];
    ctx.state.twistPick = pick;
    const done: number[] = [];
    const coins: number[] = [];
    ctx.bus.on('rebirth:done', (p) => done.push(p.fieldNumber));
    ctx.bus.on('coins:changed', (p) => {
      if (p.source === 'finale') coins.push(p.delta);
    });
    const sdk = (): string[] => g.platform.calls.filter((c) => c === 'gameplayStart' || c === 'gameplayStop');
    const before = sdk().length;
    ctx.bus.emit('finale:request', {});
    expect(ctx.characters.finale).toBe(true);
    expect(ctx.gameplay.active).toBe(false);
    const fin = (ctx.characters as CharactersImpl).internals.finale;
    // Play it: press on every beat, follow the ore.
    frames(g, 70, () => {
      if (fin.beat === 'feed' || fin.beat === 'wake') {
        if (Math.abs(fin.cycleT - fin.cycleS * BALANCE.ladder.finale.beatAt) < 0.02) fin.press();
      } else if (fin.beat === 'rain') {
        let best = -1;
        for (let i = 0; i < fin.gemCount; i++) if (fin.gems[i].state === 1 && (best < 0 || fin.gems[i].y < fin.gems[best].y)) best = i;
        fin.moveToward(best >= 0 ? fin.gems[best].x : Number.NaN);
      } else if (fin.beat === 'reward' && fin.beatT > 1) fin.continue();
    });
    expect(ctx.characters.cinematic).toBe(false);
    expect(done).toEqual([2]);
    expect(ctx.state.rebirths).toBe(1);
    expect(ctx.state.fieldNumber).toBe(2);
    expect(ctx.state.twist).toBe(pick);
    expect(ctx.state.twistPick).toBe('none');
    expect(ctx.state.snacks).toBe(0);
    expect(ctx.state.keepsakes[0]).toBe(true);
    expect(ctx.state.stats.finales).toBe(1);
    expect(ctx.state.eggTokens).toBe(BALANCE.ladder.finale.eggTokens + BALANCE.ladder.finale.bellyEggTokens);
    expect(ctx.state.eggs.some((e) => e.kind === 'fossil')).toBe(true);
    expect(coins.length).toBe(1);
    expect(coins[0]).toBe(fin.rewards.coins);
    expect(ctx.state.coins).toBeGreaterThanOrEqual(fin.rewards.coins);
    expect(fin.rewards.gems).toBeGreaterThan(10);
    expect(ctx.state.player.y).toBe(SURFACE_Y);
    expect(ctx.gameplay.active).toBe(true);
    expect(sdk().slice(before)).toEqual(['gameplayStop', 'gameplayStart']);
  });

  it('secondWendy: Wendy’s twin tunnels through during a Gold Rush, under the real events and world', () => {
    const g = boot();
    const { ctx } = g;
    ctx.state.twist = 'secondWendy';
    ctx.player.teleport(SPAWN_X, 120);
    frames(g, 1);
    const log: string[] = [];
    ctx.bus.on('twist:sister', (p) => log.push('sister:' + p.y));
    ctx.bus.on('wendy:start', () => log.push('start'));
    ctx.bus.on('wendy:end', (p) => log.push('end:' + p.cleared));
    ctx.events.trigger('goldRush');
    frames(g, BALANCE.events.wendyDurationS + 2);
    expect(log[0]).toMatch(/^sister:\d+$/);
    expect(log[1]).toBe('start');
    expect(log[2]).toMatch(/^end:\d+$/);
    expect(Number(log[2].split(':')[1])).toBeGreaterThan(0);
    const y = Number(log[0].split(':')[1]);
    expect(ctx.world.isSolid(SPAWN_X, y)).toBe(false);
    expect(ctx.state.pickups.length).toBeGreaterThan(0);
    frames(g, 5);
    expect(log.filter((l) => l === 'start').length).toBe(1);
  });
});
