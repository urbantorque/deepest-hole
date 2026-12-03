/**
 * Roadmap Phase 5, lane W: real players in your field (rivals.ts), on the Depth Board (board.ts),
 * in the rival shafts (render.ts), and the hub's World section (hub.ts, panels/world.ts).
 * The online client is faked here (its own tests are p5-w-client).
 */
import type { InstancedMesh } from 'three';
import { describe, expect, it } from 'vitest';
import { BALANCE } from '../src/config/balance';
import type { BoardRow, OnlineApi, OnlinePeer, RivalsApi, WorldBoardRow, WorldBoardView } from '../src/core/contracts';
import { RIVAL_LANES, laneCenterX } from '../src/core/field';
import type { GameEvents } from '../src/core/events';
import { createTestCtx, noopEconomy, noopOnline, noopRivals } from '../src/core/testing';
import { CREWS } from '../src/rivals/crews';
import { PEER_FILL_ORDER, createRivals } from '../src/rivals/rivals';
import { Board } from '../src/ui/board';
import { allByClass, byClass, harness, type Harness } from '../src/ui/dev/harness';
import { fakeRoot, isShown, type FakeElement } from '../src/ui/dev/fakeDom';
import { t } from '../src/ui/i18n';
import { fmtDepth } from '../src/ui/kit';
import { timeLeftText } from '../src/ui/panels/world';

function peerSlots(): OnlinePeer[] {
  const out: OnlinePeer[] = [];
  for (let i = 0; i < 7; i++) out.push({ active: false, key: 0, name: '', guest: false, depth: 0, rebirths: 0, liftPhase: 0, liftT: 0, liftRideS: 1, at: 0 });
  return out;
}

function fakeOnline(peers: OnlinePeer[], opts: { shared?: boolean; view?: WorldBoardView; refresh?: () => void } = {}): OnlineApi {
  const base = noopOnline();
  return {
    enabled: true,
    sharedFields: opts.shared ?? true,
    inRoom: true,
    update: () => {},
    board: () => opts.view ?? base.board(),
    refreshBoard: opts.refresh ?? (() => {}),
    peers: () => peers,
  };
}

let keySeq = 100;
function join(p: OnlinePeer, name: string, depth: number, over: Partial<OnlinePeer> = {}): void {
  Object.assign(p, { active: true, key: ++keySeq, name, guest: false, depth, rebirths: 0, liftPhase: 0, liftT: 0, liftRideS: 1, at: 0, ...over });
}

function rig(opts: { render?: boolean } = {}) {
  const ctx = createTestCtx();
  ctx.economy = { ...noopEconomy(), earningRatePerS: () => 10 };
  const peers = peerSlots();
  ctx.online = fakeOnline(peers);
  const rivals = createRivals(ctx, { render: opts.render ?? false });
  ctx.rivals = rivals;
  const overtakes: GameEvents['rival:overtake'][] = [];
  ctx.bus.on('rival:overtake', (p) => overtakes.push({ ...p }));
  rivals.update(1 / 60);
  return { ctx, rivals, peers, overtakes };
}

const rowOf = (rows: readonly BoardRow[], id: number): BoardRow => rows.find((r) => !r.isPlayer && r.id === id)!;

describe('lane W: real players take rival lanes', () => {
  it('fills lanes nearest yours first and never the nemesis lane', () => {
    expect(PEER_FILL_ORDER.slice(0, 2).sort()).toEqual([2, 3]);
    const { rivals, peers } = rig();
    const nem = rivals.nemesis;
    join(peers[0], 'Alpha_one', 40, { rebirths: 2 });
    rivals.update(1 / 60);
    const lane = PEER_FILL_ORDER.find((i) => i !== nem)!;
    const row = rowOf(rivals.rows(), lane);
    expect(row).toMatchObject({ name: 'Alpha_one', real: true, isNemesis: false, rebirths: 2, depth: 40, color: BALANCE.online.peerColor, lane: RIVAL_LANES[lane] });
    expect(rivals.nameOf(lane)).toBe('Alpha_one');
    expect(rivals.depthOf(lane)).toBe(40);
    // A full room: six lanes for people, the nemesis lane stays its crew.
    for (let s = 1; s < 7; s++) join(peers[s], 'Player_' + s, 10 + s);
    rivals.update(1 / 60);
    const rows = rivals.rows();
    expect(rows.filter((r) => r.real).length).toBe(6);
    const nemRow = rowOf(rows, nem);
    expect(nemRow.real).toBe(false);
    expect(nemRow.isNemesis).toBe(true);
    expect(nemRow.name).toBe(t('crew.' + CREWS[ctx_crew(rivals, nem)].key));
  });

  it('eases the shown depth toward each 2 Hz update and gives the lane back to its crew on leaving', () => {
    const { rivals, peers, ctx } = rig();
    join(peers[0], 'Alpha_one', 40);
    rivals.update(1 / 60);
    const lane = PEER_FILL_ORDER.find((i) => i !== rivals.nemesis)!;
    peers[0].depth = 60;
    rivals.update(1 / 60);
    const d1 = rivals.depthOf(lane);
    expect(d1).toBeGreaterThan(40);
    expect(d1).toBeLessThan(60);
    for (let i = 0; i < 600; i++) rivals.frame(1 / 60);
    expect(rivals.depthOf(lane)).toBe(60);
    peers[0].active = false;
    rivals.frame(1 / 60);
    const row = rowOf(rivals.rows(), lane);
    expect(row.real).toBe(false);
    expect(row.name).toBe(rivals.nameOf(lane));
    expect(rivals.depthOf(lane)).toBe(ctx.state.rivals.depths[lane]);
    // A new player reusing the slot is a new player (new key): seated fresh, not eased from 60.
    join(peers[0], 'Bravo_two', 5);
    rivals.frame(1 / 60);
    expect(rivals.depthOf(lane)).toBe(5);
    expect(rivals.nameOf(lane)).toBe('Bravo_two');
  });

  it('counts overtakes with real players by name, never for the seating itself', () => {
    const { rivals, peers, ctx, overtakes } = rig();
    ctx.state.fieldMaxDepth = 50;
    join(peers[0], 'Alpha_one', 80); // seated already ahead of you: no event for that
    rivals.update(1 / 60);
    const lane = PEER_FILL_ORDER.find((i) => i !== rivals.nemesis)!;
    for (let i = 0; i < 60; i++) rivals.update(1);
    expect(overtakes.filter((o) => o.crewId === lane)).toEqual([]);
    ctx.state.fieldMaxDepth = 90; // you pass them
    for (let i = 0; i < 10; i++) rivals.update(1);
    const mine = overtakes.filter((o) => o.crewId === lane);
    expect(mine).toHaveLength(1);
    expect(mine[0].byPlayer).toBe(true);
    expect(rivals.nameOf(mine[0].crewId)).toBe('Alpha_one');
  });

  it('with shared fields off (or no online at all) the board is the AI crews, as before', () => {
    const { rivals, peers, ctx } = rig();
    join(peers[0], 'Alpha_one', 40);
    ctx.online = fakeOnline(peers, { shared: false });
    rivals.update(1 / 60);
    expect(rivals.rows().some((r) => r.real)).toBe(false);
    ctx.online = noopOnline();
    rivals.update(1 / 60);
    expect(rivals.rows().some((r) => r.real)).toBe(false);
    (ctx as { online?: unknown }).online = undefined; // tools/sim.ts builds a Ctx without it
    expect(() => rivals.update(1 / 60)).not.toThrow();
    for (let i = 0; i < 7; i++) expect(rivals.depthOf(i)).toBe(ctx.state.rivals.depths[i]);
  });
});

function ctx_crew(rivals: RivalsApi, i: number): number {
  return (rivals as unknown as { crewIdOf(i: number): number }).crewIdOf(i);
}

describe('lane W: real players in the rival shafts', () => {
  it('no crew badge strip, a hard-hat helmet, and the lift follows the player', () => {
    const { ctx, rivals, peers } = rig({ render: true });
    ctx.render.camera.position.set(25, -10, 20);
    for (let i = 0; i < 7; i++) ctx.state.rivals.depths[i] = 20;
    rivals.frame(1 / 60);
    const rr = rivals.renderer!;
    const [, crewBefore] = rr.counts();
    const lane = PEER_FILL_ORDER.find((i) => i !== rivals.nemesis)!;
    // Riding up, halfway: the cage hangs halfway up the shaft (plus the bottom offset).
    join(peers[0], 'Alpha_one', 20, { liftPhase: 1, liftT: 0.5, liftRideS: 1000, at: ctx.clock.now() });
    rivals.frame(1 / 60);
    const [, crewAfter] = rr.counts();
    expect(crewAfter).toBe(crewBefore - 1); // the badge strip is gone
    const crewMesh = ctx.render.scene.children.find((c) => c.name === 'rivalCrews') as InstancedMesh;
    const a = crewMesh.instanceMatrix.array as Float32Array;
    const col = crewMesh.instanceColor!.array as Float32Array;
    const cageX = laneCenterX(RIVAL_LANES[lane]) + 0.5 + 0.75;
    const bottom = -20 + 0.6;
    const want = bottom + (0.6 - bottom) * 0.5; // smoothstep(0.5) = 0.5
    let cageFound = false;
    let helmet = -1;
    for (let i = 0; i < crewMesh.count; i++) {
      const x = a[i * 16 + 12];
      const y = a[i * 16 + 13];
      if (Math.abs(x - cageX) < 1e-3 && Math.abs(a[i * 16] - 0.92) < 1e-3 && Math.abs(y - (want + 0.55)) < 0.05) cageFound = true;
      if (Math.abs(x - cageX) < 1e-3 && Math.abs(a[i * 16] - 0.46) < 1e-3) helmet = i;
    }
    expect(cageFound).toBe(true);
    expect(helmet).toBeGreaterThanOrEqual(0);
    // Hard-hat yellow (linear), not the crew colour.
    const c = { r: col[helmet * 3], g: col[helmet * 3 + 1], b: col[helmet * 3 + 2] };
    expect(c.r).toBeGreaterThan(0.9);
    expect(c.g).toBeGreaterThan(0.45);
    expect(c.b).toBeLessThan(0.1);
    // The player leaves: the crew's own lift takes over, parked at the bottom again.
    peers[0].active = false;
    rivals.frame(1 / 60);
    expect(rr.counts()[1]).toBe(crewBefore);
  });
});

describe('lane W: real players on the Depth Board', () => {
  function boardRig(rows: BoardRow[]) {
    const ctx = createTestCtx();
    ctx.rivals = { ...noopRivals(), rows: () => rows };
    const { doc, root } = fakeRoot(1280, 720);
    const board = new Board(ctx, doc as unknown as Document, root as unknown as HTMLElement, false, () => {});
    board.setScene('dig');
    board.onOvertake(false);
    return { board, root };
  }
  const row = (over: Partial<BoardRow>): BoardRow => ({ id: 0, name: '', avatarUrl: null, depth: 0, isPlayer: false, isNemesis: false, color: 0xe8b04a, lane: 0, rebirths: 0, ...over });
  const rowEl = (root: FakeElement, name: string) => allByClass(root, 'dh-brow').find((e) => byClass(e, 'dh-brow__name')!.textContent === name)!;

  it('shows their name as written with a hard-hat, no crew badge, and a screen-reader note', () => {
    const rows = [
      row({ id: -1, isPlayer: true, name: 'You', depth: 30, color: 0xffd24a, lane: 3 }),
      row({ id: 2, name: 'board.you', depth: 50, real: true, color: BALANCE.online.peerColor, lane: 2 }),
      row({ id: 3, name: 'crew.molePatrol', depth: 40, isNemesis: true, lane: 4 }),
    ];
    const { board, root } = boardRig(rows);
    board.update();
    // A username that happens to look like a string key is still shown as the player wrote it.
    const real = rowEl(root, 'board.you');
    expect(real.classList.contains('is-real')).toBe(true);
    expect(isShown(byClass(real, 'dh-brow__hat'))).toBe(true);
    expect(isShown(byClass(real, 'dh-badge'))).toBe(false);
    const note = allByClass(real, 'dh-sr')[0];
    expect(isShown(note)).toBe(true);
    expect(note.textContent).toBe(t('board.realPlayer'));
    const crew = rowEl(root, t('crew.molePatrol'));
    expect(crew.classList.contains('is-real')).toBe(false);
    expect(isShown(byClass(crew, 'dh-badge'))).toBe(true);
    // The player leaves: the same row node turns back into a crew with its badge.
    rows[1] = row({ id: 2, name: 'crew.deepDivers', depth: 50, lane: 2 });
    board.update();
    const back = rowEl(root, t('crew.deepDivers'));
    expect(back).toBe(real);
    expect(back.classList.contains('is-real')).toBe(false);
    expect(isShown(byClass(back, 'dh-badge'))).toBe(true);
    expect(byClass(back, 'dh-badge')!.textContent).toBe(t('crew.deepDivers.badge') === 'crew.deepDivers.badge' ? 'DD' : t('crew.deepDivers.badge'));
  });
});

// ---------------------------------------------------------------------------------------------
// The hub's World section
// ---------------------------------------------------------------------------------------------

function view(rows: Partial<WorldBoardRow>[], over: Partial<WorldBoardView> = {}): WorldBoardView {
  const all: WorldBoardRow[] = [];
  for (let i = 0; i < 50; i++) all.push({ rank: i + 1, name: '', depth: 0, rebirths: 0, you: false, ...(rows[i] ?? {}) });
  return { status: 'ok', busy: false, guest: false, endsAt: 0, total: rows.length, rows: all, count: rows.length, you: null, version: 1, ...over };
}

function worldHarness(v: WorldBoardView | null, refresh: () => void = () => {}): Harness {
  return harness({
    configure: (ctx) => {
      ctx.state.hints.pickaxe = true;
      if (v) ctx.online = fakeOnline(peerSlots(), { view: v, refresh });
    },
  });
}
const openWorld = (h: Harness) => {
  h.ctx.bus.emit('surface:ready', {});
  h.frames(0.25);
  h.tid('hub-section-world')!.click();
  h.frames(0.2);
};
const rowsShown = (h: Harness) => allByClass(h.tid('world-panel')!, 'dh-wrow').filter((e) => isShown(e) && !e.parentElement!.classList.contains('dh-world__mine'));

describe('lane W: the World section of the hub', () => {
  it('exists only with a World server: a fifth rail tab, last', () => {
    const off = worldHarness(null);
    off.ctx.bus.emit('surface:ready', {});
    off.frames(0.25);
    expect(off.tid('hub-section-world')).toBeNull();
    expect(off.tid('world-panel')).toBeNull();
    const on = worldHarness(view([]));
    on.ctx.bus.emit('surface:ready', {});
    on.frames(0.25);
    const rail = on.tid('hub-section-world')!.parentElement!;
    const tabs = allByClass(rail, 'dh-rtab').map((b) => b.getAttribute('data-testid'));
    expect(tabs).toEqual(['hub-section-shop', 'hub-section-pets', 'shop-tab-museum', 'shop-tab-rebirth', 'hub-section-world']);
    expect(isShown(on.tid('world-panel'))).toBe(false);
  });

  it('opening it asks for the board once and shows the week: rows, your row, your rank', () => {
    let asked = 0;
    const v = view(
      [
        { name: 'Alpha_one', depth: 1450, rebirths: 2 },
        { name: 'Bravo_two', depth: 980, rebirths: 1 },
        { name: 'Me_digger', depth: 512, you: true },
      ],
      { total: 340, you: { rank: 3, depth: 512, rebirths: 0 }, endsAt: 0 },
    );
    const h = worldHarness(v, () => asked++);
    openWorld(h);
    expect(asked).toBe(1);
    const tab = h.tid('hub-section-world')!;
    expect(tab.getAttribute('aria-selected')).toBe('true');
    expect(h.tid('hub-section-shop')!.getAttribute('aria-selected')).toBe('false');
    expect(isShown(h.tid('world-panel'))).toBe(true);
    const rows = rowsShown(h);
    expect(rows).toHaveLength(3);
    expect(byClass(rows[0], 'dh-wrow__name')!.textContent).toBe('Alpha_one');
    expect(byClass(rows[0], 'dh-wrow__depth')!.textContent).toBe(fmtDepth(1450));
    expect(byClass(rows[0], 'dh-wrow__reb')!.textContent).toBe('★2');
    expect(isShown(byClass(rows[2], 'dh-wrow__reb'))).toBe(false);
    expect(rows[2].classList.contains('is-you')).toBe(true);
    expect(rows[0].getAttribute('aria-label')).toBe(t('world.rowAriaReb', { rank: 1, name: 'Alpha_one', depth: fmtDepth(1450), reb: 2 }));
    expect(h.tid('world-you')!.textContent).toBe(t('world.you', { rank: '3', total: '340' }));
    expect(isShown(h.tid('world-mine'))).toBe(false);
    expect(isShown(h.tid('world-status'))).toBe(false);
    // Back to the shop and in again: asks again (online.refreshBoard skips while fresh).
    h.tid('hub-section-shop')!.click();
    expect(isShown(h.tid('world-panel'))).toBe(false);
    h.tid('hub-section-world')!.click();
    expect(asked).toBe(2);
  });

  it('shows your own row under the list when you are past the top rows, and the countdown', () => {
    const top: Partial<WorldBoardRow>[] = [];
    for (let i = 0; i < 50; i++) top.push({ name: 'Player_' + i, depth: 2000 - i });
    const v = view(top, { total: 812, you: { rank: 57, depth: 1200, rebirths: 1 }, endsAt: 0 });
    const h2 = worldHarness(v);
    v.endsAt = h2.ctx.clock.now() + (2 * 86400 + 5 * 3600 + 30) * 1000;
    openWorld(h2);
    expect(rowsShown(h2)).toHaveLength(50);
    const mine = h2.tid('world-mine')!;
    expect(isShown(mine)).toBe(true);
    const r = byClass(mine, 'dh-wrow')!;
    expect(byClass(r, 'dh-wrow__rank')!.textContent).toBe('57');
    expect(byClass(r, 'dh-wrow__name')!.textContent).toBe(t('board.you'));
    expect(r.classList.contains('is-you')).toBe(true);
    const resets = byClass(h2.tid('world-panel')!, 'dh-world__resets')!;
    expect(resets.textContent).toBe(t('world.resets', { time: t('world.time.dh', { d: 2, h: 5 }) }));
  });

  it('guests get the sign-in line; loading shows placeholder rows; errors offer Try again', () => {
    let asked = 0;
    const v = view([{ name: 'Alpha_one', depth: 300 }], { guest: true });
    const h = worldHarness(v, () => asked++);
    openWorld(h);
    expect(h.tid('world-you')!.textContent).toBe(t('world.guest'));
    expect(h.tid('world-you')!.classList.contains('is-guest')).toBe(true);
    // First fetch running: the list's own shape, a loading line, no Try again.
    Object.assign(v, { status: 'loading', busy: true, guest: null, count: 0, version: v.version + 1 });
    h.frames(0.2);
    const skel = allByClass(h.tid('world-panel')!, 'is-skel').filter((e) => isShown(e));
    expect(skel).toHaveLength(8);
    expect(h.tid('world-status')!.textContent).toContain(t('world.loading'));
    expect(isShown(h.tid('world-retry'))).toBe(false);
    // It failed.
    Object.assign(v, { status: 'error', busy: false, version: v.version + 1 });
    h.frames(0.2);
    expect(allByClass(h.tid('world-panel')!, 'is-skel').filter((e) => isShown(e))).toHaveLength(0);
    expect(isShown(h.tid('world-status'))).toBe(true);
    expect(h.tid('world-status')!.textContent).toContain(t('world.error'));
    expect(isShown(h.tid('world-retry'))).toBe(true);
    const before = asked;
    h.tid('world-retry')!.click();
    expect(asked).toBe(before + 1);
    // An empty week.
    Object.assign(v, { status: 'ok', guest: false, count: 0, you: null, version: v.version + 1 });
    h.frames(0.2);
    expect(h.tid('world-status')!.textContent).toContain(t('world.empty'));
    expect(h.tid('world-you')!.textContent).toBe(t('world.youNone'));
  });

  it('writes no DOM at the hub rate while nothing changed', () => {
    const v = view([{ name: 'Alpha_one', depth: 300 }], { you: { rank: 1, depth: 300, rebirths: 0 } });
    const h = worldHarness(v);
    openWorld(h);
    const panel = h.tid('world-panel')!;
    let writes = 0;
    for (const el of panel.walk()) {
      const e = el as unknown as { setAttribute: (...a: unknown[]) => unknown; classList: { toggle: (...a: unknown[]) => unknown } };
      const sa = e.setAttribute.bind(e);
      e.setAttribute = (...a: unknown[]) => {
        writes++;
        return sa(...(a as [string, string]));
      };
      const tg = e.classList.toggle.bind(e.classList);
      e.classList.toggle = (...a: unknown[]) => {
        writes++;
        return tg(...(a as [string, boolean]));
      };
    }
    let texts = 0;
    for (const el of panel.walk()) texts += el.textWrites;
    h.frames(1);
    let texts2 = 0;
    for (const el of panel.walk()) texts2 += el.textWrites;
    expect(writes).toBe(0);
    expect(texts2).toBe(texts);
  });

  it('formats the time to the next board', () => {
    expect(timeLeftText((3 * 86400 + 2 * 3600 + 10) * 1000)).toBe(t('world.time.dh', { d: 3, h: 2 }));
    expect(timeLeftText((5 * 3600 + 12 * 60) * 1000)).toBe(t('world.time.hm', { h: 5, m: 12 }));
    expect(timeLeftText(12 * 60 * 1000)).toBe(t('world.time.m', { m: 12 }));
    expect(timeLeftText(-5000)).toBe(t('world.time.m', { m: 1 }));
  });
});
