/**
 * Lane F: Hole Inspector director (SPEC §11.2, §20.2): rate limit, milestones jump the queue,
 * no repeats in a session, variant 0 first; Hole Grade boundaries; certificates once each.
 */
import { describe, expect, it } from 'vitest';
import { createInspector, gradeOfScore, gradeScore, INSPECTOR_TUNING } from '../src/characters/inspector';
import type { InspectorTrigger } from '../src/content/inspector';
import { createTestCtx } from '../src/core/testing';
import { BALANCE } from '../src/config/balance';

const TRIGGERS: InspectorTrigger[] = [
  { id: 'a', variants: 3, milestone: false },
  { id: 'b', variants: 3, milestone: false },
  { id: 'm', variants: 3, milestone: true },
  { id: 'overtaken', variants: 3, milestone: false },
  { id: 'certificate', variants: 4, milestone: true },
];
const KEYS = new Set<string>();
for (const t of TRIGGERS) for (let n = 0; n < t.variants; n++) KEYS.add(`insp.${t.id}.${n}`);
KEYS.add('insp.find.rubberDuck');
for (const g of ['D', 'C', 'B', 'A', 'S']) for (let n = 0; n < 4; n++) KEYS.add(`grade.${g}.${n}`);

const DIG_BREAK = { x: 25, y: 0, layer: 0, wall: false, special: 0, ore: -1, crystalColor: -1, faultId: -1, findId: -1, fossilSet: -1, fossilPiece: -1, roomId: -1, cause: 'dig' } as const;

/** opener: keep the fresh-hole session opener armed (default: the first dig already happened). */
function setup(o: { opener?: boolean; triggers?: InspectorTrigger[]; keys?: Set<string> } = {}) {
  const ctx = createTestCtx();
  const keys = o.keys ?? KEYS;
  const insp = createInspector(ctx, { triggers: o.triggers ?? TRIGGERS, hasKey: (k) => keys.has(k), seed: 7 });
  const said: { key: string; t: number; priority: boolean }[] = [];
  ctx.bus.on('inspector:say', (p) => said.push({ key: p.key, t: ctx.clock.gameS, priority: p.priority }));
  if (!o.opener) ctx.bus.emit('block:broken', DIG_BREAK); // no firstDig lines in TRIGGERS: silent
  const step = (s: number) => {
    const n = Math.round(s * 60);
    for (let i = 0; i < n; i++) {
      ctx.clock.advance(1 / 60);
      insp.update(1 / 60);
    }
  };
  return { ctx, insp, said, step };
}

describe('Inspector rate limit (SPEC §11.2: at most one line per 20 s)', () => {
  it('never speaks twice within 20 s, even when milestones keep arriving', () => {
    const { insp, said, step } = setup();
    const ids = ['a', 'b', 'm', 'a', 'certificate', 'b', 'm', 'overtaken'];
    for (let i = 0; i < 240; i++) {
      insp.trigger(ids[i % ids.length]);
      step(0.5);
    }
    expect(said.length).toBeGreaterThan(3);
    for (let i = 1; i < said.length; i++) expect(said[i].t - said[i - 1].t).toBeGreaterThanOrEqual(BALANCE.inspector.minGapS - 1e-6);
  });

  it('a line inside the gap waits; a milestone jumps ahead of a normal line', () => {
    const { insp, said, step } = setup();
    expect(insp.trigger('a')).toBe(true);
    step(1);
    expect(insp.trigger('b')).toBe(false); // queued
    step(1);
    expect(insp.trigger('m')).toBe(false); // queued, but a milestone
    step(10);
    expect(said.length).toBe(1);
    step(9);
    expect(said.length).toBe(2);
    expect(said[1].key.startsWith('insp.m.')).toBe(true);
    expect(said[1].priority).toBe(true);
  });

  it('stale normal lines expire from the queue', () => {
    const { insp, said, step } = setup();
    insp.trigger('a');
    step(1);
    insp.trigger('b');
    step(INSPECTOR_TUNING.normalTtlS + 25);
    expect(said.map((s) => s.key)).toEqual(['insp.a.0']);
  });

  it('bubble lasts BALANCE.inspector.bubbleS and current() carries params', () => {
    const { insp, step } = setup();
    insp.trigger('overtaken', { params: { crew: 'Mole Patrol' } });
    const cur = insp.current();
    expect(cur?.key).toBe('insp.overtaken.0');
    expect(cur?.params?.crew).toBe('Mole Patrol');
    step(BALANCE.inspector.bubbleS + 0.1);
    expect(insp.current()).toBeNull();
  });
});

describe('Inspector: no repeats within a session (SPEC §20.2)', () => {
  it('each key is said at most once, variant 0 first, then the other variants', () => {
    const { insp, said, step } = setup();
    for (let i = 0; i < 400; i++) {
      insp.trigger(TRIGGERS[i % TRIGGERS.length].id);
      step(1);
    }
    const keys = said.map((s) => s.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys.length).toBe(16); // every variant of every trigger, once
    const firstA = keys.find((k) => k.startsWith('insp.a.'));
    expect(firstA).toBe('insp.a.0');
    expect(insp.trigger('a')).toBe(false); // exhausted for the session
  });

  it('a one-off find line is given to its card once, and never said in the bubble (QA R2-07)', () => {
    const { ctx, insp, said, step } = setup();
    ctx.bus.emit('find:found', { id: 0, duplicate: false, coins: 0, x: 25, y: 6 });
    step(25);
    expect(said).toEqual([]); // no bubble line for a find
    expect(insp.cardLine('find', 0)).toBe('insp.find.rubberDuck');
    expect(insp.spoken.has('insp.find.rubberDuck')).toBe(true);
    expect(insp.cardLine('find', 0)).toBeNull(); // no pool in TRIGGERS: nothing left to say
    ctx.bus.emit('find:found', { id: 0, duplicate: true, coins: 5, x: 25, y: 6 });
    step(25);
    expect(said).toEqual([]);
  });

  it('works on the real content table without raw keys', async () => {
    const { has } = await import('../src/ui/i18n');
    const ctx = createTestCtx();
    createInspector(ctx, { seed: 3 });
    const said: string[] = [];
    ctx.bus.on('inspector:say', (p) => said.push(p.key));
    ctx.bus.emit('block:broken', { x: 25, y: 0, layer: 0, wall: false, special: 0, ore: -1, crystalColor: -1, faultId: -1, findId: -1, fossilSet: -1, fossilPiece: -1, roomId: -1, cause: 'dig' });
    for (const k of said) expect(has(k)).toBe(true);
    if (has('insp.firstDig.0')) expect(said[0]).toBe('insp.firstDig.0');
  });
});

describe('Hole Grade (SPEC §11.2)', () => {
  it('score boundaries map to D..S', () => {
    const t = INSPECTOR_TUNING.gradeThresholds;
    expect(gradeOfScore(0)).toBe('D');
    expect(gradeOfScore(t[0] - 1e-6)).toBe('D');
    expect(gradeOfScore(t[0])).toBe('C');
    expect(gradeOfScore(t[1] - 1e-6)).toBe('C');
    expect(gradeOfScore(t[1])).toBe('B');
    expect(gradeOfScore(t[2] - 1e-6)).toBe('B');
    expect(gradeOfScore(t[2])).toBe('A');
    expect(gradeOfScore(t[3] - 1e-6)).toBe('A');
    expect(gradeOfScore(t[3])).toBe('S');
    expect(gradeOfScore(Number.NaN)).toBe('D');
  });

  it('score grows with ore, depth and finds, and is capped', () => {
    const base = gradeScore({ depthGained: 5, oreValue: 10, finds: 0 }, 20, 10);
    expect(gradeScore({ depthGained: 5, oreValue: 20, finds: 0 }, 20, 10)).toBeGreaterThan(base);
    expect(gradeScore({ depthGained: 10, oreValue: 10, finds: 0 }, 20, 10)).toBeGreaterThan(base);
    expect(gradeScore({ depthGained: 5, oreValue: 10, finds: 1 }, 20, 10)).toBeGreaterThan(base);
    const huge = gradeScore({ depthGained: 1e9, oreValue: 1e12, finds: 99 }, 20, 10);
    const W = INSPECTOR_TUNING.gradeWeights;
    const C = INSPECTOR_TUNING.gradeCaps;
    expect(huge).toBeCloseTo(W.ore * C.ore + W.depth * C.depth + W.find * C.finds, 6);
  });

  it('grades trips sensibly and normalises by layer', () => {
    const { insp } = setup();
    expect(insp.grade({ depthGained: 0, oreValue: 0, finds: 0 }).grade).toBe('D');
    // A full backpack of average Topsoil ore plus a typical trip's depth: an ordinary B.
    const topAvg = (80 * 1 + 17 * 5 + 3 * 20) / 100; // BALANCE.rarity.weightsByLayer[0] x base values
    const ordinary = insp.grade({ depthGained: 8, oreValue: 10 * topAvg, finds: 0, maxDepth: 8 });
    expect(ordinary.grade).toBe('B');
    expect(ordinary.verdictKey).toMatch(/^grade\.B\.[0-3]$/);
    expect(insp.grade({ depthGained: 14, oreValue: 60, finds: 2, maxDepth: 14 }).grade).toBe('S');
    // The same "ordinary" coins deep in Magma are a poor trip there.
    expect(insp.grade({ depthGained: 8, oreValue: 10 * topAvg, finds: 0, maxDepth: 800 }).grade).toBe('D');
  });

  it("emits 'grade:stamped' on surface arrival", () => {
    const { ctx } = setup();
    const stamps: string[] = [];
    ctx.bus.on('grade:stamped', (p) => stamps.push(p.grade + ':' + p.verdictKey));
    ctx.bus.emit('surface:arrived', { depthGained: 0, oreValue: 0, finds: 0, maxDepth: 3 });
    expect(stamps.length).toBe(1);
    expect(stamps[0]).toMatch(/^D:grade\.D\.[0-3]$/);
  });
});

describe('Hole Certificates (SPEC §11.2)', () => {
  it('fires once at each of 100 / 250 / 500 / 1000 m', () => {
    const { ctx } = setup();
    const got: number[] = [];
    ctx.bus.on('certificate', (p) => got.push(p.depth));
    const rec = (depth: number, previous: number) => ctx.bus.emit('depth:record', { depth, previous });
    rec(99, 98);
    expect(got).toEqual([]);
    rec(100, 99);
    rec(101, 100);
    expect(got).toEqual([100]);
    rec(600, 101);
    expect(got).toEqual([100, 250, 500]);
    rec(1000, 600);
    rec(1001, 1000);
    rec(1500, 1001);
    expect(got).toEqual([100, 250, 500, 1000]);
    expect(ctx.state.certificates).toEqual([100, 250, 500, 1000]);
  });

  it('awards certificates an old save already earned without a card', () => {
    const ctx = createTestCtx();
    ctx.state.recordDepth = 300;
    const got: number[] = [];
    ctx.bus.on('certificate', (p) => got.push(p.depth));
    createInspector(ctx, { triggers: TRIGGERS, hasKey: (k) => KEYS.has(k) });
    expect(ctx.state.certificates).toEqual([100, 250]);
    expect(got).toEqual([]);
  });
});

describe('Inspector timing (QA R1-05): the first-dig line opens the session; stale lines are dropped', () => {
  const MORE: InspectorTrigger[] = [
    ...TRIGGERS,
    { id: 'firstDig', variants: 2, milestone: true },
    { id: 'depth10', variants: 2, milestone: true },
    { id: 'event.goldRush', variants: 2, milestone: false },
    { id: 'layer.clay', variants: 2, milestone: true },
    { id: 'room.minersCamp', variants: 2, milestone: true },
  ];
  const MORE_KEYS = new Set(KEYS);
  for (const t of MORE) for (let n = 0; n < t.variants; n++) MORE_KEYS.add(`insp.${t.id}.${n}`);
  const fresh = () => setup({ opener: true, triggers: MORE, keys: MORE_KEYS });

  it('booting mid-event in a fresh hole: the first spoken line is the first-dig line, on the first break', () => {
    const { ctx, said, step } = fresh();
    let live = true;
    ctx.events.isActive = (k) => live && k === 'goldRush';
    ctx.bus.emit('event:start', { kind: 'goldRush', endsAt: 90_000 });
    step(2);
    expect(said).toEqual([]); // the event line waits for the opener
    ctx.bus.emit('block:broken', DIG_BREAK);
    expect(said.map((s) => s.key)).toEqual(['insp.firstDig.0']);
    expect(said[0].t).toBeCloseTo(2, 5);
    live = false; // the event ends before the gap is over: its line is never said
    step(40);
    expect(said.map((s) => s.key)).toEqual(['insp.firstDig.0']);
  });

  it('a queued event line still plays after the opener while its event runs', () => {
    const { ctx, said, step } = fresh();
    ctx.events.isActive = (k) => k === 'goldRush';
    ctx.bus.emit('block:broken', DIG_BREAK);
    step(12);
    ctx.bus.emit('event:start', { kind: 'goldRush', endsAt: 90_000 });
    step(9);
    expect(said.map((s) => s.key)).toEqual(['insp.firstDig.0', 'insp.event.goldRush.0']);
  });

  it('a returning player (field already past 10 m) hears lines at once, no opener', () => {
    const ctx = createTestCtx();
    ctx.state.fieldMaxDepth = 40;
    const insp = createInspector(ctx, { triggers: MORE, hasKey: (k) => MORE_KEYS.has(k), seed: 7 });
    expect(insp.trigger('a')).toBe(true);
  });

  // QA R3-06 moved the limit from 15 m to 30 m: at 15 m the line went stale in every first session.
  it('"ten metres" waits out the gap until 30 m, and is dropped once the field is past 30 m', () => {
    const late = setup({ triggers: MORE, keys: MORE_KEYS }); // firstDig said at 0 s
    late.step(20);
    expect(late.insp.trigger('a')).toBe(true);
    late.step(1);
    late.ctx.player.teleport(25, 9);
    late.ctx.bus.emit('depth:changed', { depth: 10, row: 9 });
    late.ctx.state.fieldMaxDepth = 31; // a fast faller: 31 m by the time the gap is over
    late.step(25);
    expect(late.said.map((s) => s.key)).toEqual(['insp.firstDig.0', 'insp.a.0']);

    const ok = setup({ triggers: MORE, keys: MORE_KEYS });
    ok.step(20);
    expect(ok.insp.trigger('a')).toBe(true);
    ok.step(1);
    ok.ctx.player.teleport(25, 9);
    ok.ctx.bus.emit('depth:changed', { depth: 10, row: 9 });
    ok.ctx.state.fieldMaxDepth = 23; // 19 s in the queue, 23 m deep: no time limit, still fresh
    ok.step(25);
    expect(ok.said.map((s) => s.key)).toEqual(['insp.firstDig.0', 'insp.a.0', 'insp.depth10.0']);
  });

  it('"ten metres" is dropped for good at the first return to the surface (QA R3-06)', () => {
    const { ctx, insp, said, step } = setup({ triggers: MORE, keys: MORE_KEYS });
    step(20);
    expect(insp.trigger('a')).toBe(true);
    step(1);
    ctx.player.teleport(25, 9);
    ctx.bus.emit('depth:changed', { depth: 10, row: 9 });
    step(3);
    ctx.player.teleport(25, -1); // a quick ride up inside the gap...
    ctx.bus.emit('lift:arrived', { where: 'surface', depth: 0 });
    step(2);
    ctx.player.teleport(25, 12); // ...and back down before it ends
    step(30);
    expect(said.map((s) => s.key)).toEqual(['insp.firstDig.0', 'insp.a.0']);
  });

  it('a layer line is dropped once the miner has left that layer; a room never speaks in the bubble', () => {
    const { ctx, insp, said, step } = setup({ triggers: MORE, keys: MORE_KEYS }); // firstDig said at 0 s
    step(20);
    expect(insp.trigger('a')).toBe(true);
    ctx.player.teleport(25, 30); // Clay
    ctx.bus.emit('layer:entered', { layer: 1, first: true });
    ctx.bus.emit('room:discovered', { roomId: 0, x: 25, y: 40 });
    step(5);
    ctx.player.teleport(25, -1); // rode up to the surface
    step(30);
    expect(said.map((s) => s.key)).toEqual(['insp.firstDig.0', 'insp.a.0']);
  });

  it('a layer line queued in the gap survives a quick surface trip and plays once the miner is back', () => {
    const { ctx, insp, said, step } = setup({ triggers: MORE, keys: MORE_KEYS }); // firstDig said at 0 s
    step(20);
    expect(insp.trigger('a')).toBe(true); // 20 s: the gap runs to 40 s
    step(5);
    ctx.player.teleport(25, 30); // Clay
    ctx.bus.emit('layer:entered', { layer: 1, first: true }); // queued at 25 s
    step(2);
    ctx.player.teleport(25, -1); // full backpack: a short ride up, sell, ride down
    step(4);
    ctx.player.teleport(25, 31); // back in Clay before the gap ends
    step(10);
    expect(said.map((s) => s.key)).toEqual(['insp.firstDig.0', 'insp.a.0', 'insp.layer.clay.0']);
  });

  it('a milestone waiting in the queue goes before older normal lines', () => {
    const { ctx, insp, said, step } = setup({ triggers: MORE, keys: MORE_KEYS }); // firstDig said at 0 s
    step(20);
    expect(insp.trigger('a')).toBe(true);
    step(12);
    insp.trigger('b'); // still fresh (normal TTL) when the gap ends
    insp.trigger('overtaken');
    step(3);
    ctx.player.teleport(25, 30);
    ctx.bus.emit('layer:entered', { layer: 1, first: true });
    step(5.1);
    expect(said.map((s) => s.key)).toEqual(['insp.firstDig.0', 'insp.a.0', 'insp.layer.clay.0']);
  });
});

describe('Inspector pet lines (QA R1-14): pet-only variants wait for a pet', () => {
  const PETS: InspectorTrigger[] = [
    ...TRIGGERS,
    { id: 'idle', variants: 8, milestone: false, petVariants: [0], noPetVariant: 7 },
    { id: 'welcomeBack', variants: 3, milestone: true, petVariants: [0] },
  ];
  const PET_KEYS = new Set(KEYS);
  for (const t of PETS) for (let n = 0; n < t.variants; n++) PET_KEYS.add(`insp.${t.id}.${n}`);

  /** Goes idle `n` times underground (60 s without input each); returns the idle keys said. */
  function idleLines(s: ReturnType<typeof setup>, n: number): string[] {
    s.ctx.player.teleport(25, 30);
    const input = s.ctx.input as { lastActivityS: number };
    for (let i = 0; i < n; i++) {
      input.lastActivityS = s.ctx.clock.gameS;
      s.step(BALANCE.inspector.idleS + 1);
    }
    return s.said.map((x) => x.key).filter((k) => k.startsWith('insp.idle.'));
  }

  it('with no pet equipped, idle never says variant 0 and says the pet-free twin (7) first', () => {
    const s = setup({ triggers: PETS, keys: PET_KEYS });
    expect(s.ctx.state.equipped.every((id) => id < 0)).toBe(true);
    const idle = idleLines(s, 9);
    expect(idle[0]).toBe('insp.idle.7');
    expect(idle).not.toContain('insp.idle.0');
    expect(idle.length).toBe(7); // variants 1..7 once each, then the trigger is exhausted
    expect(new Set(idle).size).toBe(idle.length);
  });

  it('with a pet equipped, the seed line (variant 0) comes first', () => {
    const s = setup({ triggers: PETS, keys: PET_KEYS });
    s.ctx.state.equipped[0] = 5;
    expect(idleLines(s, 1)).toEqual(['insp.idle.0']);
  });

  it('equipping a pet later unlocks the pet line', () => {
    const s = setup({ triggers: PETS, keys: PET_KEYS });
    expect(idleLines(s, 1)).toEqual(['insp.idle.7']);
    s.ctx.state.equipped[1] = 3;
    expect(idleLines(s, 1)).toEqual(['insp.idle.7', 'insp.idle.0']);
  });

  it('welcomeBack skips its pet line while no pet is equipped', () => {
    const s = setup({ triggers: PETS, keys: PET_KEYS });
    s.ctx.bus.emit('offline:earnings', { coins: 10, awayS: 600, cappedS: 600, passedBy: [] });
    expect(s.said.length).toBe(1);
    expect(s.said[0].key).toMatch(/^insp\.welcomeBack\.[12]$/);
  });

  it('on the real content table, a pet-less player first hears the pet-free idle line', async () => {
    const { INSPECTOR_TRIGGERS } = await import('../src/content/inspector');
    const { has } = await import('../src/ui/i18n');
    const def = INSPECTOR_TRIGGERS.find((t) => t.id === 'idle')!;
    expect(def.noPetVariant).toBeDefined();
    expect(def.petVariants).toContain(0);
    expect(has('insp.idle.' + def.noPetVariant)).toBe(true);
    const ctx = createTestCtx();
    ctx.state.fieldMaxDepth = 40; // a returning player: no session opener
    const insp = createInspector(ctx, { seed: 3 });
    const said: string[] = [];
    ctx.bus.on('inspector:say', (p) => said.push(p.key));
    ctx.player.teleport(25, 30);
    for (let i = 0; i < 61 * 60; i++) {
      ctx.clock.advance(1 / 60);
      insp.update(1 / 60);
    }
    expect(said).toEqual(['insp.idle.' + def.noPetVariant]);
  });
});

describe('Inspector lines on discovery cards (QA R2-07, R2-08): shown with the card, outside the bubble', () => {
  const CARD: InspectorTrigger[] = [
    ...TRIGGERS,
    { id: 'find', variants: 2, milestone: false },
    { id: 'room.minersCamp', variants: 3, milestone: true },
  ];
  const CARD_KEYS = new Set(KEYS);
  for (const t of CARD) for (let n = 0; n < t.variants; n++) CARD_KEYS.add(`insp.${t.id}.${n}`);
  CARD_KEYS.add('insp.find.carKeys'); // FINDS[1]
  CARD_KEYS.add('insp.find.oldPhone'); // FINDS[4]
  const cards = () => setup({ triggers: CARD, keys: CARD_KEYS });

  it('a new find gets its own line; duplicates get the pool, no repeats; then nothing', () => {
    const { insp } = cards();
    expect(insp.cardLine('find', 0)).toBe('insp.find.rubberDuck');
    const dup = [insp.cardLine('find', 0, true), insp.cardLine('find', 0, true)];
    expect(dup.sort()).toEqual(['insp.find.0', 'insp.find.1']);
    expect(insp.cardLine('find', 1, true)).toBeNull(); // pool used up; a duplicate never takes a one-off
    expect(insp.cardLine('find', 1)).toBe('insp.find.carKeys');
  });

  it('room cards get the room line, variant 0 first, each variant once', () => {
    const { insp } = cards();
    const got = [insp.cardLine('room', 0), insp.cardLine('room', 0), insp.cardLine('room', 0), insp.cardLine('room', 0)];
    expect(got[0]).toBe('insp.room.minersCamp.0');
    expect(new Set(got.slice(0, 3)).size).toBe(3);
    expect(got[3]).toBeNull();
  });

  it('card lines neither wait for nor use up the 20 s gap: the bubble cadence is unchanged', () => {
    const { ctx, insp, said, step } = cards();
    const cardKeys: string[] = [];
    ctx.bus.on('inspector:card', (p) => cardKeys.push(p.key));
    expect(insp.trigger('a')).toBe(true); // 0 s: the gap runs to 20 s
    step(1);
    expect(insp.cardLine('find', 0)).toBe('insp.find.rubberDuck'); // inside the gap: at once
    step(1);
    expect(insp.trigger('m')).toBe(false); // the bubble still waits for the gap from 'a'
    step(18.1);
    expect(said.map((s) => s.key)).toEqual(['insp.a.0', 'insp.m.0']);
    expect(said[1].t).toBeLessThan(BALANCE.inspector.minGapS + 0.1); // not pushed back by the card line
    expect(cardKeys).toEqual(['insp.find.rubberDuck']);
    // The bubble never says a find or room line, however long you wait.
    ctx.bus.emit('find:found', { id: 1, duplicate: false, coins: 0, x: 25, y: 12 });
    ctx.bus.emit('room:discovered', { roomId: 0, x: 25, y: 40 });
    step(60);
    expect(said.map((s) => s.key)).toEqual(['insp.a.0', 'insp.m.0']);
  });

  it('the Old Phone a second before the Miner’s Camp no longer costs the camp its line (R2-08)', () => {
    const { ctx, insp, said, step } = cards();
    expect(insp.trigger('a')).toBe(true);
    step(5);
    ctx.bus.emit('find:found', { id: 4, duplicate: false, coins: 0, x: 25, y: 39 });
    const phone = insp.cardLine('find', 4);
    step(1);
    ctx.bus.emit('room:discovered', { roomId: 0, x: 25, y: 40 });
    const camp = insp.cardLine('room', 0);
    expect(phone).toBe('insp.find.oldPhone');
    expect(camp).toBe('insp.room.minersCamp.0');
    step(30);
    expect(said.map((s) => s.key)).toEqual(['insp.a.0']);
  });

  it('on the real content table: every find and room card has a line, and none is said twice', async () => {
    const { has } = await import('../src/ui/i18n');
    const { FINDS } = await import('../src/content/finds');
    const ctx = createTestCtx();
    ctx.state.fieldMaxDepth = 40;
    const insp = createInspector(ctx, { seed: 5 });
    const seen = new Set<string>();
    for (let i = 0; i < FINDS.length; i++) {
      const k = insp.cardLine('find', i);
      expect(k, FINDS[i].key).toBe('insp.find.' + FINDS[i].key);
      expect(has(k!)).toBe(true);
      seen.add(k!);
    }
    for (const roomId of [0, 1, 2]) {
      const k = insp.cardLine('room', roomId);
      expect(k).toMatch(/^insp\.room\.\w+\.0$/);
      expect(has(k!)).toBe(true);
      expect(seen.has(k!)).toBe(false);
      seen.add(k!);
    }
  });

  it('no card line during the rebirth cinematic (the Inspector is quiet then)', () => {
    const { ctx, insp } = cards();
    ctx.bus.emit('rebirth:cinematicStart', {});
    expect(insp.cardLine('find', 0)).toBeNull();
    ctx.bus.emit('rebirth:done', { rebirths: 1, fieldNumber: 2 });
    expect(insp.cardLine('find', 0)).toBe('insp.find.rubberDuck');
  });
});

describe('Inspector moment lines (QA R2-07): dropped instead of playing late', () => {
  const MOM: InspectorTrigger[] = [
    ...TRIGGERS,
    { id: 'mo', variants: 3, milestone: true, moment: true },
    { id: 'firstSell', variants: 3, milestone: true, hub: true },
    { id: 'firstPurchase', variants: 3, milestone: false, hub: true },
  ];
  const MOM_KEYS = new Set(KEYS);
  for (const t of MOM) for (let n = 0; n < t.variants; n++) MOM_KEYS.add(`insp.${t.id}.${n}`);
  const moments = () => setup({ triggers: MOM, keys: MOM_KEYS });

  it(`a moment line plays if the gap frees within ${INSPECTOR_TUNING.momentTtlS} s, and is dropped after that`, () => {
    const late = moments();
    expect(late.insp.trigger('a')).toBe(true); // 0 s
    late.step(5);
    late.insp.trigger('mo'); // 5 s: the gap frees at 20 s, 15 s late
    late.step(30);
    expect(late.said.map((s) => s.key)).toEqual(['insp.a.0']);

    const soon = moments();
    expect(soon.insp.trigger('a')).toBe(true);
    soon.step(14);
    soon.insp.trigger('mo'); // 14 s: 6 s late at 20 s
    soon.step(7);
    expect(soon.said.map((s) => s.key)).toEqual(['insp.a.0', 'insp.mo.0']);
    expect(soon.said[1].t - 14).toBeLessThanOrEqual(INSPECTOR_TUNING.momentTtlS);
  });

  // QA R3-06 replaced "the first-sell line plays at the surface, or not at all": queued behind the
  // gap in the paused hub, it was dropped on Ride down in every first session. Now it shows in the
  // hub strip at the moment of the sale.
  it('first sell and first purchase: claimed for the hub strip at once, inside the gap too, never in the bubble; once ever', () => {
    const s = moments();
    const hub: { key: string; trigger: string; t: number }[] = [];
    s.ctx.bus.on('inspector:hub', (p) => hub.push({ key: p.key, trigger: p.trigger, t: s.ctx.clock.gameS }));
    s.ctx.player.teleport(25, -1); // on the lawn, in the hub (game time stands still there)
    expect(s.insp.trigger('a')).toBe(true); // 0 s: the gap runs to 20 s
    s.step(16);
    s.ctx.bus.emit('sell', { amount: 0, count: 0 }); // nothing sold: no line
    expect(hub).toEqual([]);
    s.ctx.bus.emit('sell', { amount: 14, count: 5 }); // 16 s: inside the gap, at once all the same
    s.ctx.bus.emit('purchase', { item: 'tool', level: 1, cost: 30 });
    expect(hub.map((x) => x.key)).toEqual(['insp.firstSell.0', 'insp.firstPurchase.0']);
    expect(hub[0].t).toBeCloseTo(16, 5);
    expect(s.ctx.state.hints['insp.firstSell']).toBe(true);
    expect(s.ctx.state.hints['insp.firstPurchase']).toBe(true);
    expect(s.insp.spoken.has('insp.firstSell.0')).toBe(true);
    // Neither went through the bubble nor used its gap: a line fits right when the gap ends.
    s.ctx.player.teleport(25, 3);
    s.step(5);
    expect(s.insp.trigger('b')).toBe(true);
    expect(s.said.map((x) => x.key)).toEqual(['insp.a.0', 'insp.b.0']);
    // Once ever: a second sale and purchase say nothing.
    s.ctx.bus.emit('sell', { amount: 20, count: 6 });
    s.ctx.bus.emit('purchase', { item: 'egg', level: 1, cost: 50 });
    expect(hub.length).toBe(2);
  });

  it('the Gerald reveal never waits behind the 20 s gap, so a knock line just before cannot drop it (lead review)', () => {
    const G: InspectorTrigger[] = [...TRIGGERS, { id: 'gerald.reveal', variants: 3, milestone: true, moment: true }];
    const G_KEYS = new Set(KEYS);
    for (let n = 0; n < 3; n++) G_KEYS.add(`insp.gerald.reveal.${n}`);
    const s = setup({ triggers: G, keys: G_KEYS });
    expect(s.insp.trigger('a')).toBe(true); // 0 s: a knock line, say
    s.step(3);
    s.ctx.bus.emit('gerald:seen', {} as never); // 3 s: inside the gap
    s.step(40);
    expect(s.said.map((x) => x.key)).toEqual(['insp.a.0', 'insp.gerald.reveal.0']);
    expect(s.said[1].t).toBeLessThan(3.1);
  });

  it('on the real table: the first-dig opener is no moment line; first sell and purchase are hub lines; payoffs and Gerald are moments', async () => {
    const { INSPECTOR_TRIGGERS } = await import('../src/content/inspector');
    const def = (id: string) => INSPECTOR_TRIGGERS.find((t) => t.id === id)!;
    expect(def('firstDig').moment).toBeUndefined();
    // QA R3-06: "ten metres" waits out the first-dig line's gap (no 8 s limit); the hub lines skip the bubble.
    expect(def('depth10').moment).toBeUndefined();
    expect(def('depth10').milestone).toBe(true);
    for (const id of ['firstSell', 'firstPurchase']) expect(def(id).hub, id).toBe(true);
    // QA R3-15: "Backpack's full" never plays once the lift is on its way.
    expect(def('backpackFull').dropOnRide).toBe(true);
    for (const id of ['mech.fault', 'rumbleEscape', 'caveIn', 'gerald.reveal', 'certificate', 'overtook', 'record']) expect(def(id).moment, id).toBe(true);
    // Lines that stay true while you are there keep their own rules instead.
    for (const id of ['layer.clay', 'event.goldRush', 'idle']) expect(def(id).moment, id).toBeUndefined();
  });
});

describe('Inspector queue sweep (QA R1-11): stale checks at 4 Hz, not every step', () => {
  const EV: InspectorTrigger[] = [...TRIGGERS, { id: 'firstDig', variants: 2, milestone: true }, { id: 'event.goldRush', variants: 2, milestone: false }];
  const EV_KEYS = new Set(KEYS);
  for (const t of EV) for (let n = 0; n < t.variants; n++) EV_KEYS.add(`insp.${t.id}.${n}`);

  it('a line waiting behind the session opener is checked a few times a second, not every step', () => {
    const { ctx, said, step } = setup({ opener: true, triggers: EV, keys: EV_KEYS });
    let calls = 0;
    ctx.events.isActive = (k) => {
      calls++;
      return k === 'goldRush';
    };
    ctx.bus.emit('event:start', { kind: 'goldRush', endsAt: 90_000 });
    calls = 0;
    step(2); // 120 steps
    expect(calls).toBeGreaterThan(0);
    expect(calls).toBeLessThanOrEqual(2 / INSPECTOR_TUNING.expireEveryS + 1);
    ctx.bus.emit('block:broken', DIG_BREAK);
    expect(said.map((s) => s.key)).toEqual(['insp.firstDig.0']);
  });

  it('an empty queue is never swept, and a line gone stale is still never spoken', () => {
    const { ctx, insp, said, step } = setup({ triggers: EV, keys: EV_KEYS });
    let calls = 0;
    let live = true;
    ctx.events.isActive = (k) => {
      calls++;
      return live && k === 'goldRush';
    };
    step(30);
    expect(calls).toBe(0);
    expect(insp.trigger('a')).toBe(true); // 30 s
    step(11);
    ctx.bus.emit('event:start', { kind: 'goldRush', endsAt: 90_000 }); // 41 s: fresh until 51 s
    step(8.95);
    live = false; // ends just before the gap does (50 s): the line is dropped, never spoken
    step(10);
    expect(said.map((s) => s.key)).toEqual(['insp.firstDig.0', 'insp.a.0']); // firstDig: setup's dig at 0 s
    // ~9 s of waiting at 4 Hz (not 540 per-step checks).
    expect(calls).toBeLessThan(9 / INSPECTOR_TUNING.expireEveryS + 6);
  });
});

describe('Inspector first session (QA R3-06): 10 m line, first sell and first purchase all play', () => {
  /** The real content table and string table, a fresh save (field 0 m), the opener armed. */
  function real() {
    const ctx = createTestCtx();
    const insp = createInspector(ctx, { seed: 5 });
    const said: { key: string; t: number }[] = [];
    const hub: { key: string; t: number }[] = [];
    ctx.bus.on('inspector:say', (p) => said.push({ key: p.key, t: ctx.clock.gameS }));
    ctx.bus.on('inspector:hub', (p) => hub.push({ key: p.key, t: ctx.clock.gameS }));
    /** Advance game time; the field deepens by `mPerS` while digging. */
    const step = (s: number, mPerS = 0) => {
      const n = Math.round(s * 60);
      for (let i = 0; i < n; i++) {
        ctx.clock.advance(1 / 60);
        if (mPerS > 0) ctx.state.fieldMaxDepth += mPerS / 60;
        insp.update(1 / 60);
      }
    };
    const reach10 = () => {
      ctx.player.teleport(25, 9);
      ctx.bus.emit('depth:changed', { depth: 10, row: 9 });
      ctx.state.fieldMaxDepth = Math.max(ctx.state.fieldMaxDepth, 10);
    };
    const keys = () => said.map((s) => s.key);
    return { ctx, insp, said, hub, step, reach10, keys };
  }

  it('fresh timeline: first dig at the first dig, then 10 m at the next free slot ahead of the overtakes, then sell and buy in the hub', () => {
    const s = real();
    s.step(2.6);
    s.ctx.player.teleport(25, 0);
    s.ctx.bus.emit('block:broken', DIG_BREAK); // 2.6 s: the session opener; the gap runs to 22.6 s
    expect(s.keys()).toEqual(['insp.firstDig.0']);
    s.step(5.4, 1);
    s.ctx.bus.emit('rival:overtake', { crewId: 0, byPlayer: true, bonus: 5 }); // 8 s: the first crew passed
    s.step(3, 1);
    s.reach10(); // ~11 s: inside the gap
    s.step(7, 1);
    s.ctx.bus.emit('rival:overtake', { crewId: 1, byPlayer: true, bonus: 5 }); // 18 s: still fresh at 22.6 s
    s.step(5, 1); // 23 s, the field at ~22 m
    expect(s.keys()).toEqual(['insp.firstDig.0', 'insp.depth10.0']);
    expect(s.said[1].t).toBeCloseTo(22.6, 1);
    expect(s.ctx.state.fieldMaxDepth).toBeGreaterThan(15); // the old 15 m limit would have dropped it
    // Full backpack at ~40 s, ride up, grade, hub: game time stands still in the hub.
    s.step(17, 0.4);
    s.ctx.player.teleport(25, -1);
    s.ctx.bus.emit('lift:arrived', { where: 'surface', depth: 0 });
    const before = s.said.length;
    s.ctx.bus.emit('sell', { amount: 14, count: 10 });
    expect(s.hub.map((x) => x.key)).toEqual(['insp.firstSell.0']); // "Money for dirt", in the hub strip
    s.ctx.bus.emit('purchase', { item: 'tool', level: 1, cost: 30 });
    expect(s.hub.map((x) => x.key)).toEqual(['insp.firstSell.0', 'insp.firstPurchase.0']);
    expect(s.said.length).toBe(before); // neither went through the bubble
    // Ride down: nothing about the sale follows the miner underground.
    s.ctx.player.teleport(25, 20);
    s.step(40);
    expect(s.keys().some((k) => k.startsWith('insp.firstSell') || k.startsWith('insp.firstPurchase'))).toBe(false);
  });

  it('a slower digger: an overtake waiting when the gap frees does not take the slot the 10 m line is coming for', () => {
    const s = real();
    s.step(2.6);
    s.ctx.player.teleport(25, 0);
    s.ctx.bus.emit('block:broken', DIG_BREAK); // gap to 22.6 s
    s.step(17.4, 0.4);
    s.ctx.bus.emit('rival:overtake', { crewId: 0, byPlayer: true, bonus: 5 }); // 20 s: queued
    s.step(4, 0.4); // 24 s: the gap is free, but the overtake waits behind the coming 10 m line
    expect(s.keys()).toEqual(['insp.firstDig.0']);
    s.reach10(); // 24 s: spoken at once
    expect(s.keys()).toEqual(['insp.firstDig.0', 'insp.depth10.0']);
  });

  it('rival lines stop waiting once the 10 m line has gone: said, or back on the lawn; a returning player is never held', () => {
    const said = real();
    said.step(2.6);
    said.ctx.player.teleport(25, 0);
    said.ctx.bus.emit('block:broken', DIG_BREAK);
    said.step(1, 1);
    said.reach10(); // queued behind the first-dig gap
    said.step(19.5, 0.5); // 23.1 s: the 10 m line is out
    expect(said.keys()).toEqual(['insp.firstDig.0', 'insp.depth10.0']);
    said.step(20, 0.2); // 43.1 s: the gap is free again (the field at ~27 m)
    said.ctx.bus.emit('rival:overtake', { crewId: 2, byPlayer: true, bonus: 5 });
    expect(said.keys()).toEqual(['insp.firstDig.0', 'insp.depth10.0', 'insp.overtook.0']);

    const lawn = real();
    lawn.step(2.6);
    lawn.ctx.player.teleport(25, 0);
    lawn.ctx.bus.emit('block:broken', DIG_BREAK);
    lawn.step(25, 0.3); // a slow start: 8 m at 27 s, then a ride up before 10 m
    lawn.ctx.player.teleport(25, -1);
    lawn.ctx.bus.emit('lift:arrived', { where: 'surface', depth: 0 });
    lawn.ctx.bus.emit('rival:overtake', { crewId: 0, byPlayer: true, bonus: 5 });
    expect(lawn.keys()).toEqual(['insp.firstDig.0', 'insp.overtook.0']);

    const back = createTestCtx();
    back.state.fieldMaxDepth = 40; // a returning player's field: no 10 m line to wait for
    const insp = createInspector(back, { seed: 5 });
    expect(insp.trigger('overtook', { params: { crew: 'Mole Patrol' } })).toBe(true);
  });

  it('(review) a free gap with only held rival lines waiting is not swept every step (QA R1-11)', () => {
    const s = real();
    s.ctx.player.teleport(25, 0);
    s.ctx.bus.emit('block:broken', DIG_BREAK); // 0 s: the opener; the gap runs to 20 s
    s.step(21, 0.3); // a slow digger: ~6 m, the gap is free
    s.ctx.bus.emit('rival:overtake', { crewId: 0, byPlayer: false, bonus: 0 }); // held behind the 10 m line
    expect(s.keys()).toEqual(['insp.firstDig.0']);
    // isStale() reads ctx.player once per queued line: count those reads while the rival line waits.
    const player = s.ctx.player;
    let reads = 0;
    Object.defineProperty(s.ctx, 'player', {
      configurable: true,
      get: () => {
        reads++;
        return player;
      },
    });
    s.step(2, 0.3); // 120 steps
    expect(reads).toBeLessThanOrEqual(2 / INSPECTOR_TUNING.expireEveryS + 1);
    Object.defineProperty(s.ctx, 'player', { configurable: true, writable: true, value: player });
    s.reach10(); // the 10 m line still speaks at once
    expect(s.keys()).toEqual(['insp.firstDig.0', 'insp.depth10.0']);
  });
});

describe('Inspector: the backpack-full line is about the dig in progress (QA R3-15)', () => {
  const BF: InspectorTrigger[] = [...TRIGGERS, { id: 'backpackFull', variants: 4, milestone: false, moment: true, dropOnRide: true }];
  const BF_KEYS = new Set(KEYS);
  for (let n = 0; n < 4; n++) BF_KEYS.add(`insp.backpackFull.${n}`);

  it('a queued line is dropped once the lift ride starts, and never plays after the ride back down', () => {
    const s = setup({ triggers: BF, keys: BF_KEYS });
    s.ctx.player.teleport(25, 30);
    expect(s.insp.trigger('a')).toBe(true); // 0 s: the gap runs to 20 s
    s.step(15);
    s.ctx.bus.emit('backpack:full', { capacity: 10 }); // 15 s: queued
    s.step(0.8);
    s.ctx.bus.emit('lift:called', { fromDepth: 31 }); // the player calls the lift at once
    s.ctx.bus.emit('lift:rideStart', { dir: 'up', durationS: 4 });
    s.step(2); // riding
    s.ctx.player.teleport(25, -1); // sell in the hub (no game time), ride down
    s.ctx.bus.emit('lift:rideStart', { dir: 'down', durationS: 2 });
    s.ctx.player.teleport(25, 30);
    s.step(15);
    expect(s.said.map((x) => x.key)).toEqual(['insp.a.0']);
  });

  it('with the gap free and no ride it plays at once', () => {
    const s = setup({ triggers: BF, keys: BF_KEYS });
    s.ctx.player.teleport(25, 30);
    s.step(25);
    s.ctx.bus.emit('backpack:full', { capacity: 10 });
    expect(s.said.map((x) => x.key)).toEqual(['insp.backpackFull.0']);
  });
});

describe('Inspector: the Dino Nest egg speaks through its room card only (QA R3-10)', () => {
  const EG: InspectorTrigger[] = [...TRIGGERS, { id: 'eggFound', variants: 3, milestone: false, moment: true }];
  const EG_KEYS = new Set(KEYS);
  for (let n = 0; n < 3; n++) EG_KEYS.add(`insp.eggFound.${n}`);

  it('an egg inside a room footprint gets no bubble line; an egg dug out of the rock does', () => {
    const s = setup({ triggers: EG, keys: EG_KEYS });
    s.ctx.world.rooms = () => [{ roomId: 1, x0: 22, y0: 120, w: 7, h: 5 }];
    s.ctx.player.teleport(25, 122);
    s.step(25); // the gap is free
    s.ctx.bus.emit('egg:found', { x: 25, y: 123, kind: 'fossil' }); // the nest's egg, taken on entry
    expect(s.said).toEqual([]);
    s.ctx.bus.emit('egg:found', { x: 28, y: 124, kind: 'fossil' }); // corner cell: still the room
    expect(s.said).toEqual([]);
    s.ctx.bus.emit('egg:found', { x: 29, y: 124, kind: 'fossil' }); // one column past the room
    expect(s.said.map((x) => x.key)).toEqual(['insp.eggFound.0']);
  });
});
