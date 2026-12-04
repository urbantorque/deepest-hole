/**
 * Roadmap Phase 7: Dig Fever and "more of each layer on your path".
 *  - the meter (src/fever/meter.ts): fills, caps, fires, burns out; the Digger pets' rate;
 *  - the system in the real composition (src/game.ts in Node): unlock, filling on breaks, firing
 *    only underground, x4 dig speed, the 3-wide crack (cause 'fever'), double ore value that takes
 *    no backpack room, the events, the Work Order and the Inspector's lines;
 *  - both inputs (the F key through the real input, the button's virtual press) and saving;
 *  - the score: Peak while it burns, and the conductor's drum fill;
 *  - the world: the path cells are deterministic and one per window per lane column;
 *  - the pacing sim: Fever fires, and every layer's mechanic is met often enough.
 */
import { describe, expect, it } from 'vitest';
import { CONDUCTOR, Conductor, EV_NOTE, EventBuf, STEM_CUE } from '../src/audio/score/conductor';
import { Director } from '../src/audio/score/director';
import type { ScoreRuntime } from '../src/audio/score/score';
import { BALANCE } from '../src/config/balance';
import type { Ctx } from '../src/core/context';
import { emptyCell } from '../src/core/contracts';
import { PLAYER_X0, PLAYER_X1, SPAWN_X, fieldSeed, layerStartRow, rowOfDepth } from '../src/core/field';
import { LAYER, RARITY, SPECIAL, type LayerId } from '../src/core/ids';
import { createInitialState } from '../src/core/state';
import { deserializeState, serializeState } from '../src/core/save';
import { FakePlatform, createTestCtx, noopAudio, noopInput, noopRender, noopUi } from '../src/core/testing';
import { TestClock } from '../src/core/time';
import { FeverMeter, feverRate } from '../src/fever/meter';
import { createGame, type Game } from '../src/game';
import { createInput, type EventTargetLike } from '../src/input/input';
import { ORDER_DEFS, ORDER_STAMP, ORDER_TEXT_ONE, orderIndex } from '../src/orders/defs';
import { en } from '../src/ui/i18n/en';
import { NO_SPECIAL_ROWS, generateCell, isPathCell, isVeinCell, pathMult } from '../src/world/generation';
import { runSim } from '../tools/sim';

const F = BALANCE.fever;
const DT = 1 / 60;

describe('Phase 7: the Dig Fever meter', () => {
  it('fills while you dig and on what you break, never past full', () => {
    const m = new FeverMeter(BALANCE);
    expect(m.digging(10)).toBe(false);
    expect(m.pts).toBeCloseTo(10 * F.digPerS, 9);
    const before = m.pts;
    m.broke('dig', -1);
    expect(m.pts - before).toBeCloseTo(F.breakPts, 9);
    m.broke('side', RARITY.Rare);
    expect(m.pts - before).toBeCloseTo(F.breakPts + F.sidePts + F.orePts + F.orePerRarity * RARITY.Rare, 9);
    const b2 = m.pts;
    m.broke('mech', -1);
    expect(m.pts - b2).toBeCloseTo(F.mechPts, 9);
    const b3 = m.pts;
    m.combo(3);
    expect(m.pts - b3).toBeCloseTo(F.comboPts * 3, 9);
    // Fill it: the gain that fills it says so, once.
    let filled = 0;
    for (let i = 0; i < 1000; i++) if (m.digging(1)) filled++;
    expect(filled).toBe(1);
    expect(m.full).toBe(true);
    expect(m.pts).toBe(F.full);
    expect(m.level01).toBe(1);
  });

  it('a full meter fires into durationS of Fever, reads the time left, then empties', () => {
    const m = new FeverMeter(BALANCE);
    expect(m.fire()).toBe(false); // not full
    m.reset(F.full);
    expect(m.fire()).toBe(true);
    expect(m.active).toBe(true);
    expect(m.pts).toBe(0);
    expect(m.fired).toBe(1);
    expect(m.level01).toBeCloseTo(1, 9);
    expect(m.digging(5)).toBe(false); // nothing fills while it burns
    expect(m.pts).toBe(0);
    expect(m.tick(F.durationS / 2)).toBe(false);
    expect(m.level01).toBeCloseTo(0.5, 9);
    expect(m.tick(F.durationS)).toBe(true);
    expect(m.active).toBe(false);
    expect(m.level01).toBe(0);
  });

  it('never fills from holding the dig alone in under 90 s: what you break makes the difference', () => {
    // Digging time alone; the measured fill (about 60 to 90 s with breaks) is the sim's, below.
    expect(F.full / F.digPerS).toBeGreaterThan(90);
    const a = new FeverMeter(BALANCE);
    const b = new FeverMeter(BALANCE);
    for (let i = 0; i < 30; i++) {
      a.digging(1);
      b.digging(1);
      b.broke('dig', i % 5 === 0 ? RARITY.Common : -1);
    }
    expect(b.pts).toBeGreaterThan(a.pts);
  });

  it('Digger pets stoke it, up to a cap (the pet ability that fills it faster)', () => {
    expect(feverRate(BALANCE, 0)).toBe(1);
    expect(feverRate(BALANCE, 2)).toBeCloseTo(1 + 2 * F.petPerStrength, 9);
    expect(feverRate(BALANCE, 1e6)).toBeCloseTo(1 + F.maxPetBonus, 9);
    const slow = new FeverMeter(BALANCE);
    const fast = new FeverMeter(BALANCE);
    fast.rate = feverRate(BALANCE, 3);
    slow.digging(10);
    fast.digging(10);
    expect(fast.pts).toBeGreaterThan(slow.pts * 1.2);
    expect(en['ability.digger.desc']).toMatch(/Dig Fever/);
  });
});

/** The real composition in Node, with fake render/ui/audio. */
function boot(): Game & { clock: TestClock } {
  const clock = new TestClock();
  const game = createGame({
    platform: new FakePlatform(),
    clock,
    debug: true,
    rngSeed: 7,
    overrides: { render: () => noopRender(), ui: () => noopUi(), audio: () => noopAudio(), input: () => noopInput() },
  });
  game.ctx.bus.strict = true;
  game.ctx.gameplay.begin();
  return Object.assign(game, { clock });
}

/** Put the miner at `m` metres (a pocket dug with cause 'debug', like __dh.setDepth). */
function goDown(ctx: Ctx, m: number): void {
  ctx.player.teleport(SPAWN_X, rowOfDepth(m));
}

describe('Phase 7: Dig Fever in the game', () => {
  it('stays locked through the first dive, then fills on breaks and says when it is ready', () => {
    const g = boot();
    const ctx = g.ctx;
    goDown(ctx, 40);
    expect(ctx.fever.unlocked()).toBe(false);
    const y = ctx.player.y + 1;
    ctx.world.breakCell(SPAWN_X, y, 'dig');
    expect(ctx.fever.level01()).toBe(0);
    ctx.state.stats.trips = F.unlockTrips;
    expect(ctx.fever.unlocked()).toBe(true);
    let ready = 0;
    ctx.bus.on('fever:ready', () => ready++);
    for (let i = 0; i < 400 && !ctx.fever.full(); i++) ctx.world.breakCell(SPAWN_X - 1 + (i % 3), y + 1 + Math.floor(i / 3), 'dig');
    expect(ctx.fever.full()).toBe(true);
    expect(ready).toBe(1);
    g.step(DT); // the meter's points reach the save on the system's step
    expect(ctx.state.fever).toBe(F.full);
  });

  it('fires only underground, and burns: x4 dig speed, Peak events, then ends', () => {
    const g = boot();
    const ctx = g.ctx;
    ctx.state.stats.trips = ctx.balance.fever.unlockTrips;
    ctx.fever.debugSet(1);
    expect(ctx.player.atSurface).toBe(true);
    expect(ctx.fever.canFire()).toBe(false);
    expect(ctx.fever.fire()).toBe(false);
    goDown(ctx, 60);
    const base = ctx.mechanics.digSpeedMult();
    const starts: number[] = [];
    let ended = 0;
    ctx.bus.on('fever:start', (p) => starts.push(p.durationS));
    ctx.bus.on('fever:end', () => ended++);
    expect(ctx.fever.canFire()).toBe(true);
    expect(ctx.fever.fire()).toBe(true);
    expect(starts).toEqual([F.durationS]);
    expect(ctx.state.stats.fevers).toBe(1);
    expect(ctx.state.fever).toBe(0);
    expect(ctx.fever.active()).toBe(true);
    expect(ctx.mechanics.digSpeedMult()).toBeCloseTo(base * F.powerMult, 9);
    expect(ctx.fever.fire()).toBe(false); // not twice
    for (let i = 0; i < Math.ceil((F.durationS + 0.5) / DT); i++) g.step(DT);
    expect(ctx.fever.active()).toBe(false);
    expect(ended).toBe(1);
    expect(ctx.mechanics.digSpeedMult()).toBeCloseTo(base, 9);
  });

  it('every block dug while it burns cracks the two beside it (cause fever): a 3-wide tunnel', () => {
    const g = boot();
    const ctx = g.ctx;
    ctx.state.stats.trips = ctx.balance.fever.unlockTrips;
    goDown(ctx, 30);
    ctx.fever.debugSet(1);
    expect(ctx.fever.fire()).toBe(true);
    const px = ctx.player.x;
    const below = ctx.player.y + 1;
    const fever: string[] = [];
    ctx.bus.on('block:broken', (c) => {
      if (c.cause === 'fever') fever.push(c.x + ',' + c.y);
    });
    expect(ctx.world.isSolid(px - 1, below)).toBe(true);
    expect(ctx.world.isSolid(px + 1, below)).toBe(true);
    ctx.world.breakCell(px, below, 'dig');
    // Queued, never broken inside the pooled 'block:broken' payload's handler: the next step cracks them.
    expect(fever).toEqual([]);
    g.step(DT);
    expect(fever.sort()).toEqual([px - 1 + ',' + below, px + 1 + ',' + below].sort());
    // Sideways digs crack above and below instead.
    fever.length = 0;
    const side = ctx.player.y;
    if (ctx.world.isSolid(px + 2, side)) {
      ctx.world.breakCell(px + 2, side, 'dig');
      g.step(DT);
      for (const k of fever) expect(Number(k.split(',')[0])).toBe(px + 2);
    }
  });

  it('doubles ore value while it burns; the ore fills the backpack unless freeOre is on', () => {
    const g = boot();
    const ctx = g.ctx;
    ctx.state.stats.trips = ctx.balance.fever.unlockTrips;
    goDown(ctx, 30);
    const eco = ctx.economy;
    const seen: { value: number; fever: boolean }[] = [];
    ctx.bus.on('ore:collected', (p) => seen.push({ value: p.value, fever: p.fever === true }));
    // The same ore without and with Fever (luck 0: no rarity bump).
    ctx.state.upgrades.luck = 0;
    eco.collectOre(SPAWN_X, 30, RARITY.Common, LAYER.Clay, 1);
    expect(ctx.state.backpack.count).toBe(1);
    ctx.fever.debugSet(1);
    expect(ctx.fever.fire()).toBe(true);
    // Default (freeOre 0): x2 value, and it takes a backpack slot like any ore.
    eco.collectOre(SPAWN_X, 30, RARITY.Common, LAYER.Clay, 1);
    expect(ctx.state.backpack.count).toBe(2);
    const plain = seen[0];
    const hot = seen[1];
    expect(plain.fever).toBe(false);
    expect(hot.fever).toBe(false);
    expect(hot.value / plain.value).toBeGreaterThanOrEqual(F.oreMult * 0.99);
    // freeOre on: past a full backpack and overflow it still comes in, outside the pack.
    const fb = ctx.balance.fever as unknown as { freeOre: number };
    const was = fb.freeOre;
    fb.freeOre = 1;
    try {
      ctx.state.backpack.count = eco.backpackCapacity();
      ctx.state.backpack.extra = Math.max(0, eco.overflowCapacity());
      expect(eco.collectOre(SPAWN_X, 30, RARITY.Common, LAYER.Clay, 1)).toBe(true);
      expect(ctx.state.backpack.count).toBe(eco.backpackCapacity());
      const free = seen[seen.length - 1];
      expect(free.fever).toBe(true);
      expect(free.value / plain.value).toBeGreaterThanOrEqual(F.oreMult * 0.99);
    } finally {
      fb.freeOre = was;
    }
  });

  it('saves the meter and the count, and a load never resumes a burning Fever', () => {
    const s = createInitialState(1000);
    s.fever = 61.234;
    s.stats.fevers = 7;
    const back = deserializeState(serializeState(s), 1000)!;
    expect(back.fever).toBeCloseTo(61.23, 2);
    expect(back.stats.fevers).toBe(7);
    // Bad values are clamped.
    const raw = JSON.parse(serializeState(s));
    raw.fever = 1e9;
    expect(deserializeState(JSON.stringify(raw), 1000)!.fever).toBe(F.full);
    raw.fever = 'x';
    expect(deserializeState(JSON.stringify(raw), 1000)!.fever).toBe(0);
    // A fresh composition over a saved state starts with the meter, not a Fever.
    const g = boot();
    g.ctx.state.fever = F.full * 0.4;
    g.ctx.state = deserializeState(serializeState(g.ctx.state), 1000)!;
    g.step(DT);
    expect(g.ctx.fever.level01()).toBeCloseTo(0.4, 2);
    expect(g.ctx.fever.active()).toBe(false);
  });

  it('the F key and the button (virtual press) both fire it, once per press', () => {
    // The real input module over fake targets.
    type Fn = (e: Event) => void;
    class T implements EventTargetLike {
      readonly ls: { type: string; fn: Fn }[] = [];
      addEventListener(type: string, fn: Fn): void {
        this.ls.push({ type, fn });
      }
      removeEventListener(): void {}
      getBoundingClientRect() {
        return { left: 0, top: 0 };
      }
      setPointerCapture(): void {}
      fire(type: string, props: Record<string, unknown>): void {
        const ev = { cancelable: true, defaultPrevented: false, preventDefault() {}, ...props };
        for (const l of this.ls.slice()) if (l.type === type) l.fn(ev as unknown as Event);
      }
    }
    const ctx = createTestCtx();
    const win = new T();
    const input = createInput(ctx, { win, doc: new T() });
    ctx.input = input;
    input.init(new T() as unknown as HTMLElement);
    win.fire('keydown', { code: 'KeyF', key: 'f' });
    expect(input.consumeFever()).toBe(true);
    expect(input.consumeFever()).toBe(false); // one press, one fire
    win.fire('keydown', { code: 'KeyF', key: 'f', repeat: true });
    expect(input.consumeFever()).toBe(false); // key repeat is not a new press
    win.fire('keyup', { code: 'KeyF', key: 'f' });
    input.setVirtual('fever', true);
    expect(input.consumeFever()).toBe(true);
    expect(input.consumeFever()).toBe(false);

    // In the game: the input's press fires it on the next step.
    const g = boot();
    let pressed = false;
    g.ctx.input = { ...g.ctx.input, consumeFever: () => (pressed ? ((pressed = false), true) : false) };
    g.ctx.state.stats.trips = g.ctx.balance.fever.unlockTrips;
    goDown(g.ctx, 30);
    g.ctx.fever.debugSet(1);
    pressed = true;
    g.step(DT);
    expect(g.ctx.fever.active()).toBe(true);
    expect(g.ctx.state.stats.fevers).toBe(1);
  });

  it('adds the "Fire Dig Fever" Work Order, offered once you have fired it, counted on fever:start', () => {
    const i = orderIndex('fever');
    expect(i).toBeGreaterThanOrEqual(0);
    const d = ORDER_DEFS[i];
    expect(d.need).toBe('fever');
    expect(en[ORDER_TEXT_ONE[i]]).toBeTruthy();
    expect(en['orders.text.fever']).toMatch(/\{n\}/);
    expect(en[ORDER_STAMP[i]]).toBeTruthy();
    expect(BALANCE.orders.targets.fever).toBe(3);
  });

  it('the Inspector has lines for the first full meter and for firing it', () => {
    const g = boot();
    const ctx = g.ctx;
    const said: string[] = [];
    ctx.bus.on('inspector:say', (p) => said.push(p.key));
    ctx.state.stats.trips = ctx.balance.fever.unlockTrips;
    goDown(ctx, 30);
    ctx.world.breakCell(ctx.player.x, ctx.player.y + 1, 'dig'); // the first dig opens the Inspector
    // Arriving at 30 m says two lines (10 m, then Clay a line gap later); wait them out so the Fever
    // lines are said, not queued behind BALANCE.inspector.minGapS.
    const gap = Math.ceil((BALANCE.inspector.minGapS + 1) / DT);
    for (let i = 0; i < 2 * gap; i++) g.step(DT);
    ctx.fever.debugSet(1);
    g.step(DT);
    expect(said).toContain('insp.fever.ready.0');
    for (let i = 0; i < 2 * gap; i++) g.step(DT); // the idle line (no input for idleS) comes and goes
    expect(ctx.fever.fire()).toBe(true);
    g.step(DT);
    expect(said).toContain('insp.fever.start.0');
    expect(en['insp.fever.start.0']).toBe('Fever is not an approved digging posture.');
    // The ready line is said once a session: a second full meter stays quiet.
    for (let i = 0; i < Math.ceil((F.durationS + BALANCE.inspector.minGapS + 1) / DT); i++) g.step(DT);
    ctx.fever.debugSet(1);
    for (let i = 0; i < 30; i++) g.step(DT);
    expect(said.filter((k) => k.startsWith('insp.fever.ready.')).length).toBe(1);
  });
});

describe('Phase 7: the score jumps to Peak with a drum fill', () => {
  it('the director holds Peak while the Fever burns and cues the fill', () => {
    const ctx = createTestCtx();
    let active = false;
    ctx.fever = { ...ctx.fever, active: () => active };
    let cues = 0;
    const conductor = { target: 0, riser: null, riserP: 0, wendy: false, shimmer: false, swingBoost: 0, tempoMult: 1, variant: 0, progress: 0, placeId: 'lawn', request() {}, lock() {} };
    const score = { conductor, feverCue: () => cues++, setLite() {}, flourish() {}, motifCue() {}, duck() {}, tension() {} } as unknown as ScoreRuntime;
    const d = new Director(ctx, score, () => 0);
    d.update(0.1);
    expect(d.level).toBeLessThan(3);
    active = true;
    ctx.bus.emit('fever:start', { durationS: F.durationS, x: SPAWN_X, y: 40, n: 1 });
    d.update(0.1);
    expect(cues).toBe(1);
    expect(d.level).toBe(3);
    expect(conductor.target).toBe(3);
  });

  it('the conductor writes the fill: toms down into a taiko, on the cue stem, on the grid', () => {
    const c = new Conductor();
    c.request('stone');
    const buf = new EventBuf();
    c.fill(0, 4, buf);
    buf.clear();
    c.feverFill(2.003, buf);
    const n = buf.ev.slice(0, buf.n).filter((e) => e.kind === EV_NOTE);
    const toms = n.filter((e) => e.inst === 'tom');
    expect(toms.length).toBe(6);
    expect(n.some((e) => e.inst === 'taiko')).toBe(true);
    for (const e of n) expect(e.stem).toBe(STEM_CUE);
    for (let i = 1; i < toms.length; i++) {
      expect(toms[i].midi).toBeLessThan(toms[i - 1].midi);
      expect(toms[i].t).toBeGreaterThan(toms[i - 1].t);
    }
    expect(toms[0].t).toBeGreaterThanOrEqual(2.003);
    expect(toms[0].t - 2.003).toBeLessThan(0.5);
    expect(CONDUCTOR).toBeTruthy();
  });
});

describe('Phase 7: more of each layer on your path', () => {
  const cell = emptyCell();

  /** The block each layer's path cell makes (0: none, the layer has no path cells). */
  const PATH_SPECIAL = [SPECIAL.Worm, SPECIAL.Pot, 0, SPECIAL.Gas, 0, 0, 0];

  it('path cells are deterministic, in the lane only, one per window per column, and make the mechanic', () => {
    const seed = fieldSeed(3);
    let total = 0;
    let made = 0;
    for (let layer = 0; layer < 7; layer++) {
      const w = BALANCE.path.every[layer];
      const y0 = Math.max(NO_SPECIAL_ROWS, layerStartRow(layer as LayerId));
      const y1 = layer < 6 ? layerStartRow((layer + 1) as LayerId) : y0 + 60;
      for (let x = PLAYER_X0 - 2; x <= PLAYER_X1 + 2; x++) {
        let hits = 0;
        for (let y = y0; y < y1; y++) {
          const a = isPathCell(seed, x, y, layer as LayerId);
          expect(isPathCell(seed, x, y, layer as LayerId)).toBe(a);
          if (!a) continue;
          hits++;
          expect(x >= PLAYER_X0 && x <= PLAYER_X1).toBe(true);
          // The ore vein keeps priority (it moves the window's cell past it); off the vein, the cell
          // is the layer's mechanic block.
          if (isVeinCell(seed, x, y)) continue;
          generateCell(seed, x, y, cell);
          total++;
          if (cell.special === PATH_SPECIAL[layer]) made++;
        }
        if (w <= 0 || x < PLAYER_X0 || x > PLAYER_X1) expect(hits).toBe(0);
        else {
          const windows = (y1 - y0) / w;
          expect(hits).toBeGreaterThanOrEqual(Math.floor(windows) - 1);
          expect(hits).toBeLessThanOrEqual(Math.ceil(windows) + 1);
        }
      }
    }
    // Rooms, placed finds and the FTUE column come first in the generator; nearly every path cell
    // is its layer's block (88% on field 3).
    expect(total).toBeGreaterThan(50);
    expect(made / total).toBeGreaterThan(0.8);
  });

  it('the lane centre weighs the random roll more than the walls (deterministic world)', () => {
    expect(pathMult(SPAWN_X)).toBe(BALANCE.path.lane[0]);
    expect(pathMult(PLAYER_X0 - 1)).toBe(1);
    const seed = fieldSeed(5);
    const a: number[] = [];
    const b: number[] = [];
    for (let y = 0; y < 400; y++) {
      generateCell(seed, SPAWN_X, y, cell);
      a.push(cell.special);
      generateCell(seed, SPAWN_X, y, cell);
      b.push(cell.special);
    }
    expect(a).toEqual(b);
    expect(a.filter((s) => s === SPECIAL.Worm || s === SPECIAL.Pot || s === SPECIAL.Gas).length).toBeGreaterThan(0);
  });
});

describe('Phase 7: pacing with Fever', () => {
  it('the hold-Space sim fires Fever about once every 60 to 120 s underground and meets every layer often', () => {
    const r = runSim({ profile: 'holdSpace', maxHours: 2 });
    const met = r.rows.find((x) => x.key === 'met');
    expect(met).toBeTruthy();
    expect(met!.pass).toBe(true);
    expect(r.met.length).toBeGreaterThanOrEqual(5);
    for (const m of r.met.slice(0, 5)) if (m.count > 1) expect(m.mean).toBeLessThanOrEqual(45);
    expect(r.fevers).toBeGreaterThan(5);
    expect(r.feverEveryS).toBeGreaterThan(55);
    expect(r.feverEveryS).toBeLessThan(120);
  });
});
