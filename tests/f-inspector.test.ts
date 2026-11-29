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

  it('one-off find lines are milestones and fire once', () => {
    const { ctx, said, step } = setup();
    ctx.bus.emit('find:found', { id: 0, duplicate: false, coins: 0, x: 25, y: 6 });
    expect(said[0]?.key).toBe('insp.find.rubberDuck');
    expect(said[0]?.priority).toBe(true);
    step(25);
    ctx.bus.emit('find:found', { id: 0, duplicate: true, coins: 5, x: 25, y: 6 });
    step(1);
    expect(said.filter((s) => s.key === 'insp.find.rubberDuck').length).toBe(1);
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

  it('"ten metres" is dropped once the field is well past 10 m', () => {
    const { ctx, insp, said, step } = setup({ triggers: MORE, keys: MORE_KEYS }); // firstDig said at 0 s
    step(20);
    expect(insp.trigger('a')).toBe(true);
    step(1);
    ctx.bus.emit('depth:changed', { depth: 10, row: 9 });
    ctx.state.fieldMaxDepth = 23; // a fast faller: 23 m by the time the gap is over
    step(25);
    expect(said.map((s) => s.key)).toEqual(['insp.firstDig.0', 'insp.a.0']);
  });

  it('a layer line is dropped once the miner has left that layer; a room line once they are far from it', () => {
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
