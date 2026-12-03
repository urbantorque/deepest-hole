/**
 * Lane U, Phase 1 "Feel" (ROADMAP opportunities 1 and 4): the shipped font, the compact Depth
 * Board underground, Best buy, progressive disclosure of upgrades, ore gems flying to the
 * backpack, the sell moment and haptics.
 */
import { describe, expect, it } from 'vitest';
import { BALANCE } from '../src/config/balance';
import type { BoardRow, ShopItemView } from '../src/core/contracts';
import { UPGRADE_KINDS, type UpgradeKind } from '../src/core/ids';
import { createInitialState } from '../src/core/state';
import { bestBuy, type AdviceStats } from '../src/economy/advice';
import { OVERTAKE_FULL_S } from '../src/ui/board';
import { allByClass, byClass, harness, type Harness } from '../src/ui/dev/harness';
import { isShown, type FakeElement } from '../src/ui/dev/fakeDom';
import { FONT_CSS, FONT_FAMILY, NUNITO_LATIN_RANGE } from '../src/ui/font';
import { HAPTIC_EPIC, HAPTIC_GAP_MS, HAPTIC_HEAVY_BREAK, HAPTIC_RARE, HAPTIC_SELL, Haptics } from '../src/ui/haptics';
import { sellShowerCount } from '../src/ui/hub';
import { en } from '../src/ui/i18n/en';
import { upgradeRelevant } from '../src/ui/logic/disclosure';
import { GEM_FLY_S, GEM_POOL } from '../src/ui/popups';
import { CSS, injectStyles } from '../src/ui/styles';

const row = (id: number, depth: number, over: Partial<BoardRow> = {}): BoardRow => ({
  id, name: id < 0 ? '' : 'Crew ' + id, avatarUrl: null, depth, isPlayer: id < 0, isNemesis: false, color: 0xe8b04a, lane: id + 1, rebirths: 0, ...over,
});
const shownRows = (h: Harness) => allByClass(h.tid('board')!, 'dh-brow').filter((r) => isShown(r));
/** Shown rows top to bottom (their slot --i), as names. */
const names = (h: Harness) =>
  shownRows(h)
    .sort((a, b) => Number(a.style.getPropertyValue('--i')) - Number(b.style.getPropertyValue('--i')))
    .map((r) => (r.classList.contains('is-you') ? 'you' : /Crew \d/.exec(r.textContent)?.[0] ?? '?'));

function view(kind: ShopItemView['kind'], cost: number, current: number, next: number, affordable = true): ShopItemView {
  return { kind, nameKey: kind === 'tool' ? 'tool.pickaxe' : 'upgrade.' + kind, level: 1, maxed: false, locked: false, cost, affordable, current, next };
}

const tile = (h: Harness, kind: UpgradeKind): FakeElement => h.tid('shop-buy-' + kind)!.parentElement!;
const ribbonOf = (el: FakeElement) => byClass(el, 'dh-tile__ribbon')!;
const newTagOf = (el: FakeElement) => byClass(el, 'dh-tile__new')!;

describe('Lane U: the display font ships inline (ROADMAP opportunity 4)', () => {
  it('declares "DH Nunito" from an inline woff2 with the fontsource Latin range', () => {
    expect(FONT_FAMILY).toBe('DH Nunito');
    expect(FONT_CSS).toContain('@font-face{font-family:"DH Nunito"');
    expect(FONT_CSS).toContain('font-weight:200 1000');
    expect(FONT_CSS).toContain('font-display:block');
    expect(FONT_CSS).toContain("format('woff2-variations')");
    expect(FONT_CSS).toContain('unicode-range:' + NUNITO_LATIN_RANGE);
    // ’ (U+2019, the apostrophe that read as an accent in Arial Rounded) is inside the range.
    expect(NUNITO_LATIN_RANGE).toContain('U+2000-206F');
    expect(FONT_CSS).toMatch(/SIL Open Font License 1\.1/);
    // An inline data URL (Vite ?inline): the build stays at two files.
    expect(FONT_CSS).toMatch(/src:url\("data:font\/woff2;base64,[A-Za-z0-9+/=]{20000,}"\)/);
  });

  it('puts DH Nunito first in the stack, keeps the old fallbacks and the cursive room notes', () => {
    expect(CSS).toContain('font-family:"DH Nunito",ui-rounded,"Arial Rounded MT Bold","Nunito","Segoe UI","Trebuchet MS",system-ui,sans-serif;font-weight:700');
    expect(CSS).toMatch(/\.dh-card\.is-room \.dh-card__body\{font-family:"Segoe Print"/);
  });

  it('injects the @font-face rule ahead of the UI sheet, once', () => {
    const h = harness();
    const style = [...h.doc.head.walk()].find((e) => e.tagName === 'STYLE')!;
    expect(style.textContent.startsWith(FONT_CSS)).toBe(true);
    injectStyles(h.doc as unknown as Document);
    expect([...h.doc.head.walk()].filter((e) => e.tagName === 'STYLE').length).toBe(1);
  });
});

describe('Lane U: compact Depth Board underground (ROADMAP Phase 1)', () => {
  const six = (): BoardRow[] => [row(0, 90), row(1, 70), row(2, 50), row(-1, 40), row(3, 30), row(4, 10)];

  it('while digging shows the crew above, you and the crew below, with real ranks', () => {
    const rows = six();
    const h = harness({ configure: (ctx) => void (ctx.rivals.rows = () => rows) });
    h.ctx.player.teleport(25, 30);
    h.frames(0.2);
    const board = h.tid('board')!;
    expect(board.classList.contains('is-compact')).toBe(true);
    expect(names(h)).toEqual(['Crew 2', 'you', 'Crew 3']);
    const rowsEl = allByClass(board, 'dh-board__rows')[0];
    expect(rowsEl.style.getPropertyValue('--n')).toBe('3');
    const you = shownRows(h).find((r) => r.classList.contains('is-you'))!;
    expect(you.style.getPropertyValue('--i')).toBe('1'); // middle slot
    expect(byClass(you, 'dh-brow__rank')!.textContent).toBe('4'); // real rank
    expect(board.textContent).toContain('#4/6');
    expect(isShown(byClass(board, 'dh-board__foot'))).toBe(true); // the class hides it in CSS
    expect(CSS).toContain('.dh-board.is-compact .dh-board__foot{display:none}');
  });

  it('two rows when you lead or trail', () => {
    const rows = six();
    const h = harness({ configure: (ctx) => void (ctx.rivals.rows = () => rows) });
    h.ctx.player.teleport(25, 30);
    rows[3].depth = 120; // you lead
    h.frames(0.2);
    expect(names(h)).toEqual(['you', 'Crew 0']);
    rows[3].depth = 2; // you trail
    h.frames(0.2);
    expect(names(h)).toEqual(['Crew 4', 'you']);
  });

  it('a rival passing you underground shows the full board for about 4 s; your own passes keep it compact', () => {
    const rows = six();
    const h = harness({ configure: (ctx) => void (ctx.rivals.rows = () => rows) });
    h.ctx.player.teleport(25, 30);
    h.frames(0.2);
    expect(shownRows(h).length).toBe(3);
    rows[3].depth = 55; // you pass Crew 2: it is already the row below you, so the board stays compact
    h.ctx.bus.emit('rival:overtake', { crewId: 2, byPlayer: true, bonus: 5 });
    h.frames(0.2);
    expect(shownRows(h).length).toBe(3);
    expect(names(h)).toEqual(['Crew 1', 'you', 'Crew 2']);
    h.ctx.bus.emit('rival:overtake', { crewId: 2, byPlayer: false, bonus: 0 }); // a rival passes you
    h.frames(0.2);
    expect(shownRows(h).length).toBe(6);
    expect(h.tid('board')!.classList.contains('is-compact')).toBe(false);
    const head = allByClass(h.tid('board')!, 'dh-board__head')[0];
    expect(head.getAttribute('aria-expanded')).toBe('true');
    h.frames(OVERTAKE_FULL_S - 0.6);
    expect(shownRows(h).length).toBe(6);
    h.frames(0.8);
    expect(names(h)).toEqual(['Crew 1', 'you', 'Crew 2']);
    expect(head.getAttribute('aria-expanded')).toBe('false');
    // Being passed again opens it again.
    h.ctx.bus.emit('rival:overtake', { crewId: 2, byPlayer: false, bonus: 0 });
    h.frames(0.2);
    expect(shownRows(h).length).toBe(6);
  });

  it('keeps the lawn compact on an overtake there, and drops a burst on arrival', () => {
    const rows = six();
    const h = harness({ configure: (ctx) => void (ctx.rivals.rows = () => rows) });
    h.ctx.player.teleport(25, -1);
    h.frames(0.2);
    expect(shownRows(h).length).toBe(2);
    h.ctx.bus.emit('rival:overtake', { crewId: 2, byPlayer: false, bonus: 0 });
    h.frames(0.2);
    expect(shownRows(h).length).toBe(2);
    h.ctx.player.teleport(25, 30);
    h.frames(0.2);
    h.ctx.bus.emit('rival:overtake', { crewId: 2, byPlayer: false, bonus: 0 });
    h.frames(0.2);
    expect(shownRows(h).length).toBe(6);
    h.ctx.player.teleport(25, -1); // back on the lawn mid-burst: the lawn pair at once
    h.frames(0.2);
    expect(shownRows(h).length).toBe(2);
  });

  it('the header cycles compact -> full (for the session) -> collapsed -> compact', () => {
    const rows = six();
    const h = harness({ configure: (ctx) => void (ctx.rivals.rows = () => rows) });
    h.ctx.player.teleport(25, 30);
    h.frames(0.2);
    const board = h.tid('board')!;
    const head = allByClass(board, 'dh-board__head')[0];
    head.click();
    h.frames(0.2);
    expect(shownRows(h).length).toBe(6);
    // Full holds: on the lawn, back underground, and through an overtake burst ending.
    h.ctx.player.teleport(25, -1);
    h.frames(0.2);
    expect(shownRows(h).length).toBe(6);
    h.ctx.player.teleport(25, 40);
    h.ctx.bus.emit('rival:overtake', { crewId: 1, byPlayer: false, bonus: 0 });
    h.frames(OVERTAKE_FULL_S + 1);
    expect(shownRows(h).length).toBe(6);
    expect(head.getAttribute('aria-expanded')).toBe('true');
    head.click();
    expect(board.classList.contains('is-collapsed')).toBe(true);
    expect(head.getAttribute('aria-expanded')).toBe('false');
    head.click();
    h.frames(0.2);
    expect(board.classList.contains('is-collapsed')).toBe(false);
    expect(shownRows(h).length).toBe(3);
  });

  it('stays collapsed by default on short touch screens (the press opens the compact view)', async () => {
    const { Board } = await import('../src/ui/board');
    const h = harness();
    const parent = h.doc.createElement('div');
    const b = new Board(h.ctx, h.doc as unknown as Document, parent as unknown as HTMLElement, true, () => {});
    expect(b.isCollapsed).toBe(true);
    b.setScene('dig');
    allByClass(parent, 'dh-board__head')[0].click();
    expect(b.isCollapsed).toBe(false);
    expect(b.isCompact).toBe(true);
  });
});

describe('Lane U: progressive disclosure of upgrades (ROADMAP opportunity 4)', () => {
  it('upgradeRelevant follows the saved state', () => {
    const st = createInitialState(0);
    const vis = () => UPGRADE_KINDS.filter((k) => upgradeRelevant(k, st));
    expect(vis()).toEqual(['backpack', 'liftSpeed', 'lamp']);
    // Luck: two selling trips (first-sale flag + trips >= 2) or 25 m.
    st.hints['ftue.sold'] = true;
    st.stats.trips = 1;
    expect(upgradeRelevant('luck', st)).toBe(false);
    st.stats.trips = 2;
    expect(upgradeRelevant('luck', st)).toBe(true);
    const deep = createInitialState(0);
    deep.recordDepth = 25;
    expect(upgradeRelevant('luck', deep)).toBe(true);
    expect(upgradeRelevant('supports', deep)).toBe(false);
    deep.recordDepth = 30;
    expect(upgradeRelevant('supports', deep)).toBe(true);
    expect(upgradeRelevant('cooling', deep)).toBe(false);
    deep.recordDepth = 500;
    expect(upgradeRelevant('cooling', deep)).toBe(true);
    // Pets: Night Shift from the first pet, Pet Slots once every slot could be filled.
    const p = createInitialState(0);
    p.pets.push({ id: 1, species: 0, rarity: 0, stars: 0 });
    expect(upgradeRelevant('nightShift', p)).toBe(true);
    expect(upgradeRelevant('petSlots', p)).toBe(false);
    while (p.pets.length < p.equipped.length) p.pets.push({ id: p.pets.length + 1, species: 0, rarity: 0, stars: 0 });
    expect(upgradeRelevant('petSlots', p)).toBe(true);
    // Anything already bought stays.
    const owned = createInitialState(0);
    owned.upgrades.supports = 2;
    expect(upgradeRelevant('supports', owned)).toBe(true);
  });

  it('the Upgrades tab shows the three starters (every shop-buy hook still exists) and a "more to come" line', () => {
    const h = harness();
    h.ctx.bus.emit('surface:ready', {});
    h.tid('shop-tab-upgrades')!.click();
    h.frames(0.2);
    const shown = UPGRADE_KINDS.filter((k) => isShown(tile(h, k)));
    expect(shown).toEqual(['backpack', 'liftSpeed', 'lamp']);
    for (const k of UPGRADE_KINDS) expect(h.tid('shop-buy-' + k), k).not.toBeNull();
    const more = byClass(h.root, 'dh-more')!;
    expect(isShown(more)).toBe(true);
    expect(more.textContent).toBe(en['shop.moreSoon']);
    for (const k of shown) expect(isShown(newTagOf(tile(h, k))), k).toBe(false); // the session's baseline
  });

  it('a card appearing for the first time this session says "New" until the hub closes', () => {
    const h = harness();
    h.ctx.bus.emit('surface:ready', {});
    h.tid('shop-tab-upgrades')!.click();
    h.frames(0.2);
    expect(isShown(tile(h, 'supports'))).toBe(false);
    h.tid('hub-close')!.click();
    h.ctx.state.recordDepth = 32; // a dive past 30 m: Luck and Supports
    h.ctx.ui.openPanel('hub');
    h.tid('shop-tab-upgrades')!.click();
    h.frames(0.2);
    for (const k of ['luck', 'supports'] as const) {
      expect(isShown(tile(h, k)), k).toBe(true);
      expect(isShown(newTagOf(tile(h, k))), k).toBe(true);
      expect(newTagOf(tile(h, k)).textContent).toBe(en['shop.new']);
    }
    expect(isShown(newTagOf(tile(h, 'backpack')))).toBe(false);
    h.frames(1);
    expect(isShown(newTagOf(tile(h, 'luck')))).toBe(true); // still this visit
    h.tid('hub-close')!.click();
    h.ctx.ui.openPanel('hub');
    h.tid('shop-tab-upgrades')!.click();
    h.frames(0.2);
    expect(isShown(newTagOf(tile(h, 'luck')))).toBe(false);
    expect(isShown(tile(h, 'luck'))).toBe(true);
    // All eight relevant: no "more to come" line.
    h.ctx.state.recordDepth = 600;
    for (let i = 0; i < 3; i++) h.ctx.state.pets.push({ id: i + 1, species: 0, rarity: 0, stars: 0 });
    h.frames(0.2);
    expect(UPGRADE_KINDS.every((k) => isShown(tile(h, k)))).toBe(true);
    expect(isShown(byClass(h.root, 'dh-more'))).toBe(false);
  });
});

describe('Lane U: Best buy (ROADMAP opportunity 4)', () => {
  /** A player who already owns the Pickaxe (the FTUE is behind them), with ~200 coins of choices. */
  function shopHarness(items: ShopItemView[]): Harness {
    return harness({
      configure: (ctx) => {
        ctx.state.tool.tier = 1;
        ctx.state.hints.pickaxe = true;
        ctx.state.coins = 200;
        ctx.economy.shopItems = () => items;
        ctx.economy.digPower = () => 3;
      },
    });
  }
  const statsOf = (h: Harness): AdviceStats => ({
    power: 3, capacity: 10, liftSpeed: 5, lampRadius: 3, luck: 0, valueMult: 1, row: Math.max(0, h.ctx.state.player.returnY),
    fieldDepthM: h.ctx.state.fieldMaxDepth, inMagma: false, benchPets: 0,
  });

  // Roadmap Phase 4 (lane S): the hub opens on the view that holds the Best buy (here Upgrades, the
  // card listed first), so the dot shows once the player switches to Tools.
  it('marks the winning upgrade with a ribbon and a glow, opens on its view (listed first), and dots its tab while Tools shows', () => {
    const items = [view('tool', 900, 3, 3.45, false), view('backpack', 150, 10, 15), view('liftSpeed', 60, 5, 6), view('lamp', 40, 3, 4)];
    const h = shopHarness(items);
    const expected = bestBuy(BALANCE, statsOf(h), items);
    expect(expected).not.toBeNull();
    expect(expected).not.toBe('tool');
    h.ctx.bus.emit('surface:ready', {});
    h.frames(0.2);
    const hub = h.ui.internals.hub()!;
    expect(hub.bestBuy).toBe(expected);
    const k = expected as UpgradeKind;
    expect(tile(h, k).classList.contains('is-best')).toBe(true);
    expect(isShown(ribbonOf(tile(h, k)))).toBe(true);
    expect(hub.currentTab).toBe('upgrades');
    expect(tile(h, k).style.getPropertyValue('order')).toBe('-1');
    for (const other of ['backpack', 'liftSpeed', 'lamp'] as const) if (other !== k) expect(tile(h, other).style.getPropertyValue('order')).not.toBe('-1');
    expect(ribbonOf(tile(h, k)).textContent).toBe(en['shop.bestBuy']);
    for (const other of ['backpack', 'liftSpeed', 'lamp'] as const) if (other !== k) expect(tile(h, other).classList.contains('is-best')).toBe(false);
    // The Buy button's accessible name carries the tag (guidelines review), and only that one's.
    expect(h.tid('shop-buy-' + k)!.getAttribute('aria-label')).toContain(', ' + en['shop.bestBuy']);
    for (const other of ['backpack', 'liftSpeed', 'lamp'] as const)
      if (other !== k) expect(h.tid('shop-buy-' + other)!.getAttribute('aria-label') ?? '').not.toContain(en['shop.bestBuy']);
    // On Tools, the Upgrades tab carries the dot and says so to screen readers.
    const upTab = h.tid('shop-tab-upgrades')!;
    expect(isShown(byClass(upTab, 'dh-tab__dot'))).toBe(false);
    h.tid('shop-tab-tools')!.click();
    expect(isShown(byClass(upTab, 'dh-tab__dot'))).toBe(true);
    expect(upTab.getAttribute('aria-label')).toBe(en['hub.tab.bestInside'].replace('{tab}', en['hub.tab.upgrades']));
    expect(isShown(byClass(h.tid('shop-tab-tools')!, 'dh-tab__dot'))).toBe(false);
    upTab.click();
    expect(isShown(byClass(upTab, 'dh-tab__dot'))).toBe(false);
    expect(upTab.getAttribute('aria-label')).toBe(en['hub.tab.upgrades']);
  });

  it('recomputes on coins:changed (not per frame) and marks the tool on the Tools card', () => {
    const items = [view('tool', 30, 3, 6, false), view('backpack', 150, 10, 15, false), view('lamp', 40, 3, 4)];
    const h = shopHarness(items);
    // digPower() is read only by the advice (and by dig breaks, none here): it counts computations.
    let calls = 0;
    h.ctx.economy.digPower = () => {
      calls++;
      return 3;
    };
    h.ctx.bus.emit('surface:ready', {});
    h.frames(0.2);
    const hub = h.ui.internals.hub()!;
    expect(hub.bestBuy).toBe('lamp'); // the only affordable item
    const hero = h.ui.internals.hub()!.tools.hero as unknown as FakeElement;
    expect(hero.classList.contains('is-best')).toBe(false);
    // A sale makes the tool affordable: its big power step wins, on the Tools card.
    items[0].affordable = true;
    h.ctx.bus.emit('coins:changed', { coins: 1000, delta: 800, source: 'sell' });
    expect(hub.bestBuy).toBe('tool');
    h.frames(0.2);
    expect(hero.classList.contains('is-best')).toBe(true);
    const ribbon = byClass(hero, 'dh-hero__ribbon')!;
    // (The hub opened on Upgrades, the lamp's view, and stays there: the ribbon's own visibility.)
    expect(ribbon.classList.contains('dh-off')).toBe(false);
    expect(ribbon.textContent).toBe(en['shop.bestBuy']);
    expect(ribbon.classList.contains('is-best')).toBe(true);
    expect(tile(h, 'lamp').classList.contains('is-best')).toBe(false);
    // Not per frame: a second of open hub with nothing happening computes no advice at all.
    const before = calls;
    h.frames(1);
    expect(calls).toBe(before);
    h.ctx.bus.emit('purchase', { item: 'tool', level: 1, cost: 30 });
    expect(calls).toBe(before + 1);
  });

  it('hidden cards never win, and nothing shows when nothing is affordable', () => {
    const items = [view('tool', 900, 3, 3.45, false), view('supports', 10, 0, 2), view('lamp', 40, 3, 4, false)];
    const h = shopHarness(items);
    h.ctx.state.fieldMaxDepth = 40; // supports would pay, but its card is hidden below a 30 m record
    h.ctx.bus.emit('surface:ready', {});
    h.frames(0.2);
    expect(h.ui.internals.hub()!.bestBuy).toBeNull();
    for (const k of UPGRADE_KINDS) expect(tile(h, k).classList.contains('is-best'), k).toBe(false);
    expect(isShown(byClass(h.tid('shop-tab-upgrades')!, 'dh-tab__dot'))).toBe(false);
    h.ctx.state.recordDepth = 40;
    h.ctx.bus.emit('purchase', { item: 'lamp', level: 1, cost: 40 });
    expect(h.ui.internals.hub()!.bestBuy).toBe('supports');
  });

  it('the first visit\'s "Start here!" Pickaxe highlight wins; before any purchase only the tool can be Best buy', () => {
    const items = [view('tool', 6, 1, 3), view('backpack', 150, 10, 15), view('lamp', 40, 3, 4)];
    const h = harness({
      configure: (ctx) => {
        ctx.state.coins = 200;
        ctx.economy.shopItems = () => items;
      },
    });
    h.ctx.bus.emit('surface:ready', {});
    h.frames(0.3);
    const hub = h.ui.internals.hub()!;
    const hero = hub.tools.hero as unknown as FakeElement;
    const ribbon = byClass(hero, 'dh-hero__ribbon')!;
    expect(isShown(ribbon)).toBe(true);
    expect(ribbon.textContent).toBe(en['tools.startHere']);
    expect(hero.classList.contains('is-hint')).toBe(true);
    expect(hub.bestBuy).toBeNull();
    expect(hero.classList.contains('is-best')).toBe(false);
    for (const k of UPGRADE_KINDS) expect(tile(h, k).classList.contains('is-best'), k).toBe(false);
    // Closed without buying: the next visit has no highlight, and only the tool may win.
    h.tid('hub-close')!.click();
    h.frames(0.2);
    items[0].affordable = false;
    h.ctx.ui.openPanel('hub');
    h.frames(0.2);
    expect(hub.bestBuy).toBeNull(); // the lamp is affordable, but no purchase has been made yet
    items[0].affordable = true;
    h.ctx.bus.emit('coins:changed', { coins: 300, delta: 100, source: 'sell' });
    expect(hub.bestBuy).toBe('tool');
    h.frames(0.2);
    expect(ribbon.textContent).toBe(en['shop.bestBuy']);
  });
});

describe('Lane U: ore flies to the backpack (ROADMAP opportunity 1)', () => {
  const ore = (rarity: number, x = 25, y = 30) => ({ x, y, rarity: rarity as 0, mutation: 0 as const, goldRush: false, value: 10, layer: 0 as const });
  const packText = (h: Harness) => byClass(h.tid('hud-backpack')!, 'dh-pack__count')!.textContent;
  const collect = (h: Harness, rarity: number) => {
    h.ctx.state.backpack.count++;
    h.ctx.state.backpack.byRarity[rarity]++;
    h.ctx.bus.emit('ore:collected', ore(rarity));
  };
  const flyingGems = (h: Harness) => allByClass(h.root, 'dh-gem').filter((g) => g.classList.contains('dh-gem-a') || g.classList.contains('dh-gem-b'));

  it('a rarity-coloured gem flies from the block and the bar counts it when it lands, with a bump', () => {
    const h = harness();
    h.frames(0.2);
    expect(packText(h)).toBe('0/10');
    collect(h, 2);
    const gems = flyingGems(h);
    expect(gems.length).toBe(1);
    expect(gems[0].classList.contains('dh-r2')).toBe(true);
    expect(gems[0].style.getPropertyValue('--x0')).toBe('255px'); // worldToScreen(x + .5) in the harness
    expect(gems[0].style.getPropertyValue('--y0')).toBe('305px');
    h.frames(GEM_FLY_S - 0.15);
    expect(packText(h)).toBe('0/10'); // still in the air
    const bar = byClass(h.tid('hud-backpack')!, 'dh-pack__bar')!;
    expect(bar.classList.contains('dh-tick-a') || bar.classList.contains('dh-tick-b')).toBe(false);
    h.frames(0.3);
    expect(packText(h)).toBe('1/10');
    expect(bar.classList.contains('dh-tick-a') || bar.classList.contains('dh-tick-b')).toBe(true);
    // The "+value" pop still shows at the block.
    expect(allByClass(h.root, 'dh-pop').some((p) => p.classList.contains('dh-pop-a') && p.textContent === '+10')).toBe(true);
  });

  it(`pools ${GEM_POOL} gems: ore beyond that, off-screen ore and capture mode update the bar at once`, () => {
    const h = harness({ configure: (ctx) => void (ctx.economy.backpackCapacity = () => 20) });
    h.frames(0.2);
    for (let i = 0; i < GEM_POOL + 2; i++) collect(h, 0);
    expect(allByClass(h.root, 'dh-gem').length).toBe(GEM_POOL);
    expect(flyingGems(h).length).toBe(GEM_POOL);
    h.frames(0.15);
    expect(packText(h)).toBe('2/20'); // the two without a gem
    h.frames(GEM_FLY_S);
    expect(packText(h)).toBe('14/20');
    // Off screen: no gem.
    const off = harness({ configure: (ctx) => void (ctx.render.worldToScreen = () => false) });
    collect(off, 1);
    expect(flyingGems(off).length).toBe(0);
    off.frames(0.15);
    expect(packText(off)).toBe('1/10');
    // Capture mode: no gem either.
    const cap = harness();
    cap.ui.setCaptureMode(true);
    collect(cap, 1);
    expect(flyingGems(cap).length).toBe(0);
  });

  it('respects reduced motion (CSS hides gems; the stylesheet stops the new animations)', () => {
    const rm = CSS.slice(CSS.indexOf('@media (prefers-reduced-motion:reduce)'));
    expect(rm).toContain('.dh-ui .dh-gem-a');
    expect(rm).toContain('.dh-ui .dh-pack__bar');
    expect(rm).toContain('.dh-ui .is-best');
    expect(rm).toContain('.dh-ui .dh-pop.is-sell');
  });
});

describe('Lane U: a sell moment worth the trip (ROADMAP opportunity 1)', () => {
  it('the coin shower grows with the payout, logarithmically, and is capped', () => {
    expect(sellShowerCount(0)).toBe(0);
    expect(sellShowerCount(3)).toBe(6);
    expect(sellShowerCount(14)).toBe(8);
    expect(sellShowerCount(1_240)).toBe(13);
    expect(sellShowerCount(5e9)).toBe(18);
    let last = 0;
    for (const a of [1, 10, 100, 1e3, 1e4, 1e5, 1e6]) {
      expect(sellShowerCount(a)).toBeGreaterThanOrEqual(last);
      last = sellShowerCount(a);
    }
  });

  it('on sell: coins shower from the Sell button to the pill, "+amount" bursts at the button, the pill bumps', () => {
    const h = harness({
      configure: (ctx) => {
        ctx.state.backpack.count = 10;
        ctx.state.backpack.value = 1_240;
        ctx.economy.sellAll = () => {
          ctx.state.coins += 1_240;
          ctx.bus.emit('sell', { amount: 1_240, count: 10 });
          ctx.state.backpack.count = 0;
          return 1_240;
        };
      },
    });
    h.ctx.bus.emit('surface:ready', {});
    h.frames(0.2);
    const sell = h.tid('sell-all')!;
    const pill = byClass(h.tid('hub')!, 'dh-hub__coins')!;
    const rect = (left: number, top: number) => () => ({ left, top, width: 100, height: 40, right: left + 100, bottom: top + 40 });
    (sell as unknown as { getBoundingClientRect: unknown }).getBoundingClientRect = rect(100, 300);
    (pill as unknown as { getBoundingClientRect: unknown }).getBoundingClientRect = rect(900, 40);
    sell.click();
    const coins = allByClass(h.root, 'dh-fly').filter((f) => f.classList.contains('dh-fly-a') || f.classList.contains('dh-fly-b'));
    expect(coins.length).toBe(sellShowerCount(1_240));
    expect(coins[0].style.getPropertyValue('--x1')).toBe('930px'); // pill centre - 20
    const burst = allByClass(h.root, 'dh-pop').find((p) => p.classList.contains('is-sell'))!;
    expect(burst.textContent).toBe('+1.2K');
    expect(burst.style.getPropertyValue('--x')).toBe('150px');
    expect(burst.style.getPropertyValue('--y')).toBe('320px');
    expect(pill.classList.contains('dh-bump-a') || pill.classList.contains('dh-bump-b')).toBe(true);
    // The pops layer rises over the open hub, so the shower is visible (it flew under the sheet before).
    expect(CSS).toContain('.dh-ui.has-panel .dh-pops{z-index:6}');
    expect(h.root.classList.contains('has-panel')).toBe(true);
  });
});

describe('Lane U: haptics (ROADMAP opportunity 1)', () => {
  it('spaces pulses 120 ms apart, and is safe without vibrate or when it throws', () => {
    let now = 0;
    const got: unknown[] = [];
    const nav = { vibrate: (p: number | number[]) => (got.push(p), true) };
    const hp = new Haptics(() => nav, () => true, () => now);
    expect(hp.pulse(HAPTIC_RARE)).toBe(true);
    now = HAPTIC_GAP_MS - 1;
    expect(hp.pulse(HAPTIC_SELL)).toBe(false);
    now = HAPTIC_GAP_MS;
    expect(hp.pulse(HAPTIC_EPIC)).toBe(true);
    expect(got).toEqual([HAPTIC_RARE, HAPTIC_EPIC]);
    expect(new Haptics(() => null, () => true, () => 0).pulse(12)).toBe(false);
    expect(new Haptics(() => ({}), () => true, () => 0).pulse(12)).toBe(false);
    const boom = { vibrate: () => { throw new Error('no'); } };
    expect(new Haptics(() => boom, () => true, () => 0).pulse(12)).toBe(false);
    expect(new Haptics(() => nav, () => false, () => 0).pulse(12)).toBe(false);
  });

  function tactile(opts: { touch: boolean }) {
    const h = harness({ touch: opts.touch });
    const got: unknown[] = [];
    (h.doc.defaultView as unknown as { navigator: unknown }).navigator = { vibrate: (p: unknown) => (got.push(p), true) };
    h.frames(0.2);
    return { h, got };
  }
  const brk = (x: number, y: number) => ({
    x, y, layer: 0 as const, wall: false, special: 0 as const, ore: -1, crystalColor: -1, faultId: -1, findId: -1, fossilSet: -1, fossilPiece: -1, roomId: -1, cause: 'dig' as const,
  });
  const ore = (rarity: number) => ({ x: 25, y: 30, rarity: rarity as 0, mutation: 0 as const, goldRush: false, value: 10, layer: 0 as const });

  it('touch players feel rare ore, Epic+ ore, heavy breaks and sells', () => {
    const { h, got } = tactile({ touch: true });
    h.ctx.bus.emit('ore:collected', ore(4));
    expect(got).toEqual([HAPTIC_EPIC]);
    h.ctx.bus.emit('ore:collected', ore(2)); // inside the gap: dropped
    expect(got.length).toBe(1);
    h.frames(0.2);
    h.ctx.bus.emit('ore:collected', ore(2));
    expect(got[1]).toBe(HAPTIC_RARE);
    h.frames(0.2);
    h.ctx.bus.emit('ore:collected', ore(1)); // Uncommon: nothing
    expect(got.length).toBe(2);
    // A heavy break: 0.6 s or more at today's dig power (1 in the fake economy).
    h.ctx.bus.emit('block:hit', { x: 25, y: 31, layer: 0, progress: 0.5, hp: 0.3 });
    h.ctx.bus.emit('block:broken', brk(25, 31));
    expect(got.length).toBe(2);
    h.ctx.bus.emit('block:hit', { x: 25, y: 32, layer: 0, progress: 0.5, hp: 0.9 });
    h.ctx.bus.emit('block:broken', brk(25, 32));
    expect(got[2]).toBe(HAPTIC_HEAVY_BREAK);
    h.frames(0.2);
    h.ctx.bus.emit('sell', { amount: 40, count: 4 });
    expect(got[3]).toBe(HAPTIC_SELL);
  });

  it('never buzzes with sound off or without touch controls', () => {
    const muted = tactile({ touch: true });
    muted.h.ctx.state.muted = true;
    muted.h.ctx.bus.emit('ore:collected', ore(5));
    muted.h.ctx.bus.emit('sell', { amount: 40, count: 4 });
    expect(muted.got).toEqual([]);
    const desk = tactile({ touch: false });
    desk.h.ctx.bus.emit('ore:collected', ore(5));
    desk.h.ctx.bus.emit('sell', { amount: 40, count: 4 });
    expect(desk.got).toEqual([]);
    // No navigator at all (the fake DOM's default): nothing breaks.
    const bare = harness({ touch: true });
    bare.ctx.bus.emit('ore:collected', ore(5));
    expect(bare.ui.internals.ticks()).toBeGreaterThan(0);
  });
});
