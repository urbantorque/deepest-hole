/**
 * Lane U2, Roadmap Phase 2 "Rhythm" (ROADMAP opportunity 2): the backpack overflow on the HUD bar,
 * its pops, gems and hints, the hub's overflow row, the tool-gate note and Tools-tab marks, and
 * ride timing (fast rides down never offer Skip).
 */
import { describe, expect, it } from 'vitest';
import { BALANCE } from '../src/config/balance';
import type { LiftView } from '../src/core/contracts';
import type { GameEvents } from '../src/core/events';
import { LAYER_KEYS, MUTATION, type LayerId } from '../src/core/ids';
import type { AdviceStats } from '../src/economy/advice';
import { allByClass, byClass, harness, type Harness } from '../src/ui/dev/harness';
import { FakeEvent, isShown, type FakeElement } from '../src/ui/dev/fakeDom';
import { packLabel } from '../src/ui/hud';
import { t } from '../src/ui/i18n';
import { en } from '../src/ui/i18n/en';
import {
  GATE_NOTE_GAP_S, GateNotes, OVERFLOW_HINT_S, TripHints, fmtMult, oreLosing, packState,
} from '../src/ui/logic/rhythm';
import { rideDownFromHub } from '../src/ui/panels/ride';
import { GEM_FLY_S } from '../src/ui/popups';
import { CSS } from '../src/ui/styles';

const OCAP = 10;
const withOverflow = (ocap = OCAP) => harness({ configure: (ctx) => void (ctx.economy.overflowCapacity = () => ocap) });
const pack = (h: Harness) => h.tid('hud-backpack')!;
const packText = (h: Harness) => byClass(pack(h), 'dh-pack__count')!.textContent;
const grow = (el: FakeElement | null) => el!.style.getPropertyValue('flex-grow');
const liftHint = (h: Harness) => byClass(h.root, 'dh-hint--lift')!;
const mech = (h: Harness) => byClass(h.root, 'dh-mechhint')!;
const flyingGems = (h: Harness) => allByClass(h.root, 'dh-gem').filter((g) => g.classList.contains('dh-gem-a') || g.classList.contains('dh-gem-b'));
const ore = (rarity: number, over: Partial<GameEvents['ore:collected']> = {}): GameEvents['ore:collected'] => ({
  x: 25, y: 30, rarity: rarity as 0, mutation: 0, goldRush: false, value: 10, layer: 0, ...over,
});
/** Underground, out of the FTUE dig hint's way. */
function dig(h: Harness): void {
  h.ctx.state.stats.blocksBroken = 5;
  h.ctx.player.teleport(25, 12);
  h.frames(0.2);
}
function fill(h: Harness, count: number, extra: number): void {
  const bp = h.ctx.state.backpack;
  bp.count = count;
  bp.extra = extra;
  bp.byRarity[0] = count + extra;
}
/** The gated layers in BALANCE (layers[].minTool > 0), shallowest first; read, never hard-coded. */
const GATED = BALANCE.layers
  .map((l, i) => ({ layer: i, need: l.minTool ?? 0, startDepth: l.startDepth }))
  .filter((g) => g.need > 0);
const toolName = (tier: number) => t('tool.' + BALANCE.tools.tiers[tier].id);
const layerName = (layer: number) => t('layer.' + LAYER_KEYS[layer]);

describe('Lane U2: rhythm logic (pure)', () => {
  it('packState and oreLosing: ore is lost only when the backpack (and any overflow) is full', () => {
    expect(packState(3, 10, 0, 0)).toBe('room');
    expect(packState(10, 10, 0, 0)).toBe('full');
    expect(packState(10, 10, 0, 10)).toBe('overflow');
    expect(packState(10, 10, 9, 10)).toBe('overflow');
    expect(packState(10, 10, 10, 10)).toBe('overflowFull');
    expect(packState(0, 0, 0, 0)).toBe('room'); // no capacity read yet
    expect(oreLosing(10, 10, 0, 0)).toBe(true); // the first trip
    expect(oreLosing(10, 10, 4, 10)).toBe(false);
    expect(oreLosing(10, 10, 10, 10)).toBe(true);
    expect(oreLosing(9, 10, 0, 10)).toBe(false);
  });

  it('packLabel reads the state in words, not only in colour', () => {
    expect(packLabel('room', 3, 10, 0)).toBe('3/10');
    expect(packLabel('full', 10, 10, 0)).toBe('FULL 10/10');
    expect(packLabel('overflow', 10, 10, 0)).toBe('FULL 10/10 · more at half value');
    expect(packLabel('overflow', 10, 10, 4)).toBe('FULL 10/10 · +4 at half value');
    expect(packLabel('overflowFull', 10, 10, 10)).toBe('FULL 10/10 · +10 · no room left');
  });

  it('TripHints: the calm note once per trip with the overflow open; the urgent one until the lift, the surface or no loss', () => {
    const th = new TripHints();
    const inp = { atSurface: false, panelOpen: false, losing: true };
    expect(th.onBackpackFull(false)).toBe(false); // first trip: the FTUE hint's job
    expect(th.onBackpackFull(true)).toBe(true);
    expect(th.onBackpackFull(true)).toBe(false);
    th.newTrip();
    expect(th.onBackpackFull(true)).toBe(true);
    th.onOverflowFull();
    expect(th.urgent).toBe(true);
    th.update(OVERFLOW_HINT_S - 1, { ...inp, panelOpen: true }); // a panel pauses it
    th.update(OVERFLOW_HINT_S - 1, inp);
    expect(th.urgent).toBe(true);
    th.update(1.5, inp);
    expect(th.urgent).toBe(false);
    th.onOverflowFull();
    th.onLiftCalled();
    expect(th.urgent).toBe(false);
    th.onOverflowFull();
    th.update(0.1, { ...inp, losing: false });
    expect(th.urgent).toBe(false);
    th.onOverflowFull();
    th.update(0.1, { ...inp, atSurface: true });
    expect(th.urgent).toBe(false);
  });

  it(`GateNotes: first time per layer per session, then at most once every ${GATE_NOTE_GAP_S} s`, () => {
    const g = new GateNotes();
    expect(g.onGated(5, 10)).toBe(true);
    expect(g.onGated(5, 11)).toBe(false);
    expect(g.onGated(6, 12)).toBe(true); // a new layer: at once
    expect(g.onGated(5, 12 + GATE_NOTE_GAP_S - 1)).toBe(false);
    expect(g.onGated(5, 12 + GATE_NOTE_GAP_S)).toBe(true);
    expect(fmtMult(4)).toBe('4');
    expect(fmtMult(2.5)).toBe('2.5');
  });
});

describe('Lane U2: the backpack bar shows the overflow', () => {
  it('first trip (no overflow): "FULL 10/10", urgent style, lift pulses, no overflow part', () => {
    const h = harness();
    dig(h);
    fill(h, 10, 0);
    h.frames(0.2);
    expect(packText(h)).toBe('FULL 10/10');
    expect(pack(h).classList.contains('is-full')).toBe(true);
    expect(pack(h).classList.contains('is-over')).toBe(false);
    expect(h.tid('lift-button')!.classList.contains('is-full')).toBe(true);
    expect(byClass(pack(h), 'dh-pack__over')!.classList.contains('dh-gone')).toBe(true);
  });

  it('overflow open: a hatched part sized to its capacity; calm label while it fills; urgent only when full', () => {
    const h = withOverflow();
    dig(h);
    const over = byClass(pack(h), 'dh-pack__over')!;
    expect(isShown(over)).toBe(true);
    expect(grow(over)).toBe(String(OCAP));
    expect(packText(h)).toBe('0/10');
    expect(h.tid('hud-backpack')).not.toBeNull(); // e2e hook kept

    fill(h, 10, 0);
    h.frames(0.2);
    expect(packText(h)).toBe(t('hud.backpack.overflowOpen', { count: 10, cap: 10 }));
    expect(pack(h).classList.contains('is-over')).toBe(true);
    expect(pack(h).classList.contains('is-full')).toBe(false); // calm: nothing is lost yet
    expect(h.tid('lift-button')!.classList.contains('is-full')).toBe(false);

    fill(h, 10, 4);
    h.frames(0.2);
    expect(packText(h)).toBe('FULL 10/10 · +4 at half value');
    expect(grow(byClass(pack(h), 'dh-pack__ofill'))).toBe('4');
    expect(grow(byClass(pack(h), 'dh-pack__orest'))).toBe('6');
    expect(h.tid('lift-button')!.classList.contains('is-full')).toBe(false);

    fill(h, 10, OCAP);
    h.frames(0.2);
    expect(packText(h)).toBe('FULL 10/10 · +10 · no room left');
    expect(pack(h).classList.contains('is-full')).toBe(true);
    expect(pack(h).classList.contains('is-over')).toBe(true);
    expect(h.tid('lift-button')!.classList.contains('is-full')).toBe(true); // ore is being lost now
  });

  it('the main part shows the mix of everything carried, scaled to its own count', () => {
    const h = withOverflow();
    dig(h);
    const bp = h.ctx.state.backpack;
    bp.count = 10;
    bp.extra = 4;
    bp.byRarity[0] = 7;
    bp.byRarity[1] = 7;
    h.frames(0.2);
    const segs = allByClass(pack(h), 'dh-pack__seg');
    expect(grow(segs[0])).toBe('5');
    expect(grow(segs[1])).toBe('5');
    expect(grow(byClass(pack(h), 'dh-pack__rest'))).toBe('0');
  });

  it('writes nothing while the backpack is unchanged (HUD rate, change-only writes)', () => {
    const h = withOverflow();
    dig(h);
    fill(h, 10, 3);
    h.frames(0.3);
    const count = byClass(pack(h), 'dh-pack__count')!;
    const fillEl = byClass(pack(h), 'dh-pack__ofill')!;
    const writes = count.textWrites;
    const flex = fillEl.style.getPropertyValue('flex-grow');
    h.frames(2);
    expect(count.textWrites).toBe(writes);
    expect(fillEl.style.getPropertyValue('flex-grow')).toBe(flex);
  });

  it('stylesheet: the overflow is hatched, the calm label is not red, reduced motion stops its fill transition', () => {
    const rule = (sel: string) => {
      const i = CSS.indexOf(sel + '{');
      return i < 0 ? '' : CSS.slice(i, CSS.indexOf('}', i));
    };
    expect(rule('.dh-pack__over')).toMatch(/repeating-linear-gradient/);
    expect(rule('.dh-pack__ofill')).toMatch(/repeating-linear-gradient/);
    expect(rule('.dh-pack.is-over .dh-pack__count')).not.toMatch(/#ff8a7a/);
    expect(rule('.dh-pack.is-over.is-full .dh-pack__count')).toMatch(/#ff8a7a/);
    const rm = CSS.slice(CSS.indexOf('@media (prefers-reduced-motion:reduce)'));
    expect(rm).toContain('.dh-ui .dh-pack__ofill');
  });
});

describe('Lane U2: overflow ore pops and gems', () => {
  it('an overflow ore pops "+value" with a HALF tag; it joins a mutation tag; normal ore has none', () => {
    const h = withOverflow();
    dig(h);
    h.ctx.bus.emit('ore:collected', ore(1, { value: 5, overflow: true }));
    h.frames(0.05);
    const pops = allByClass(h.root, 'dh-pop');
    const half = pops.find((p) => p.textContent === '+5' + en['pop.half'])!;
    expect(half).toBeTruthy();
    expect(half.classList.contains('is-half')).toBe(true);
    h.ctx.bus.emit('ore:collected', ore(1, { value: 6, overflow: true, mutation: MUTATION.Golden }));
    h.ctx.bus.emit('ore:collected', ore(1, { value: 7 }));
    h.frames(0.05);
    const golden = pops.find((p) => p.textContent === '+6' + en['pop.golden'] + ' · ' + en['pop.half']);
    expect(golden).toBeTruthy();
    const plain = pops.find((p) => p.textContent === '+7')!;
    expect(plain.classList.contains('is-half')).toBe(false);
  });

  it('an overflow gem lands in the overflow part; the bar counts it on arrival', () => {
    const h = withOverflow();
    const bar = byClass(pack(h), 'dh-pack__bar')!;
    bar.getBoundingClientRect = () => ({ left: 100, top: 400, width: 200, height: 10, right: 300, bottom: 410 });
    h.doc.defaultView.dispatchEvent(new FakeEvent('resize')); // re-measures the bar (never per frame)
    dig(h);
    // A main-bar gem: the 3rd of 10 + 10 slots.
    fill(h, 3, 0);
    h.ctx.bus.emit('ore:collected', ore(0));
    expect(flyingGems(h)[0].style.getPropertyValue('--x1')).toBe('125px'); // 100 + 200 x 2.5 / 20
    h.frames(GEM_FLY_S + 0.15);
    // An overflow gem: the 1st overflow slot, after the 10 main ones.
    fill(h, 10, 0);
    h.frames(0.2);
    fill(h, 10, 1);
    h.ctx.bus.emit('ore:collected', ore(2, { overflow: true }));
    const gem = flyingGems(h)[0];
    expect(gem.style.getPropertyValue('--x1')).toBe('205px'); // 100 + 200 x 10.5 / 20
    expect(gem.style.getPropertyValue('--y1')).toBe('405px');
    expect(gem.classList.contains('is-half')).toBe(true);
    h.frames(0.15);
    expect(packText(h)).toBe(t('hud.backpack.overflowOpen', { count: 10, cap: 10 })); // still in the air
    h.frames(GEM_FLY_S);
    expect(packText(h)).toBe('FULL 10/10 · +1 at half value');
  });
});

describe('Lane U2: backpack hints', () => {
  it('first trip: "Backpack full: ride up!" under the pulsing lift button, exactly as before', () => {
    const h = harness();
    dig(h);
    fill(h, 10, 0);
    h.frames(0.2);
    expect(isShown(liftHint(h))).toBe(true);
    expect(liftHint(h).textContent).toBe('Backpack full: ride up!');
    expect(h.ctx.state.hints.backpackFull).toBe(true);
  });

  it('overflow open: no "ride up!" hint; a calm note once per trip in the hint slot above the bar', () => {
    const h = withOverflow();
    dig(h);
    fill(h, 10, 0);
    h.ctx.bus.emit('backpack:full', { capacity: 10 });
    h.frames(0.2);
    expect(isShown(liftHint(h))).toBe(false);
    expect(h.ctx.state.hints.backpackFull).toBeUndefined(); // the first-trip hint is not spent
    expect(isShown(mech(h))).toBe(true);
    expect(mech(h).textContent).toBe('Backpack full. Extra ore is worth half. Ride up when you like.');
    // Announced through the always-rendered live region next to it (the box toggles visibility).
    expect(allByClass(h.root, 'dh-sr').some((n) => n.getAttribute('role') === 'status' && n.textContent === 'Backpack full. Extra ore is worth half. Ride up when you like.')).toBe(true);
    h.frames(6);
    expect(isShown(mech(h))).toBe(false);
    h.ctx.bus.emit('backpack:full', { capacity: 10 });
    h.frames(0.2);
    expect(isShown(mech(h))).toBe(false); // once per trip
    h.ctx.bus.emit('surface:left', {});
    h.ctx.bus.emit('backpack:full', { capacity: 10 });
    h.frames(0.2);
    expect(isShown(mech(h))).toBe(true); // a new trip
  });

  it('overflow full: the urgent hint points at the pulsing lift button until the lift is called', () => {
    const h = withOverflow();
    dig(h);
    fill(h, 10, OCAP);
    h.ctx.bus.emit('overflow:full', { capacity: OCAP });
    h.frames(0.2);
    expect(isShown(liftHint(h))).toBe(true);
    expect(liftHint(h).textContent).toBe('Overflow full: new ore is lost. Ride up!');
    expect(allByClass(h.root, 'dh-sr').some((n) => n.getAttribute('role') === 'status' && n.textContent === 'Overflow full: new ore is lost. Ride up!')).toBe(true);
    expect(h.tid('lift-button')!.classList.contains('is-full')).toBe(true);
    h.ctx.bus.emit('lift:called', { fromDepth: 12 });
    h.frames(0.2);
    expect(isShown(liftHint(h))).toBe(false);
    // Again, then the miner reaches the surface.
    h.ctx.bus.emit('overflow:full', { capacity: OCAP });
    h.frames(0.2);
    expect(isShown(liftHint(h))).toBe(true);
    h.ctx.player.teleport(25, -1);
    h.frames(0.2);
    expect(isShown(liftHint(h))).toBe(false);
  });
});

describe('Lane U2: the hub sell box and the Best buy inputs', () => {
  // Roadmap Phase 4 (lane S): the line sits under SELL ALL (the counter), in place of the backpack count.
  it('shows "Overflow · N at half value" while overflow ore is carried; the sale stays backpack.value', () => {
    const h = withOverflow();
    const bp = h.ctx.state.backpack;
    fill(h, 10, 4);
    bp.value = 150;
    h.ctx.ui.openPanel('hub');
    h.frames(0.2);
    const row = byClass(h.tid('hub')!, 'dh-sellbox__over')!;
    expect(isShown(row)).toBe(true);
    expect(row.textContent).toBe('Overflow · 4 at half value');
    expect(h.tid('sell-all')!.textContent).toContain('SELL ALL +150');
    const pack = byClass(h.tid('sell-all')!, 'dh-sell__sub')!;
    expect(isShown(pack)).toBe(false);
    bp.extra = 0;
    h.frames(0.2);
    expect(isShown(row)).toBe(false);
    expect(isShown(pack)).toBe(true);
    expect(pack.textContent).toBe('Backpack 10/10');
  });

  it('fills toolTier and overflowOn for the Best buy model', () => {
    const h = withOverflow();
    h.ui.internals.book.markSeen('pickaxe'); // no FTUE highlight: advice runs
    h.ctx.state.tool.tier = 3;
    h.ctx.ui.openPanel('hub');
    h.frames(0.2);
    const stats = (h.ui.internals.hub() as unknown as { stats: AdviceStats }).stats;
    expect(stats.toolTier).toBe(3);
    expect(stats.overflowOn).toBe(true);
  });
});

describe('Lane U2: the tool gate', () => {
  it('BALANCE has gated layers to show (read, not hard-coded: the lead tunes them)', () => {
    expect(GATED.length).toBeGreaterThan(0);
  });

  it('dig:gated shows a note in the game voice: first time per layer, then at most once a minute', () => {
    const h = harness();
    dig(h);
    const [a, b] = GATED;
    const mult = BALANCE.dig.underToolHpMult;
    h.ctx.bus.emit('dig:gated', { x: 25, y: 700, layer: a.layer as LayerId, needTier: a.need, mult });
    h.frames(0.2);
    expect(isShown(mech(h))).toBe(true);
    expect(mech(h).textContent).toBe(`${layerName(a.layer)} needs the ${toolName(a.need)}. Digging here is ${fmtMult(mult)}× slower until you have it.`);
    h.frames(6, 10);
    h.ctx.bus.emit('dig:gated', { x: 25, y: 701, layer: a.layer as LayerId, needTier: a.need, mult });
    h.frames(0.2);
    expect(isShown(mech(h))).toBe(false); // the same layer within a minute
    if (b) {
      h.ctx.bus.emit('dig:gated', { x: 25, y: 1001, layer: b.layer as LayerId, needTier: b.need, mult });
      h.frames(0.2);
      expect(mech(h).textContent).toContain(toolName(b.need)); // a new layer: at once
    }
    h.frames(GATE_NOTE_GAP_S + 1, 10);
    h.ctx.bus.emit('dig:gated', { x: 25, y: 702, layer: a.layer as LayerId, needTier: a.need, mult });
    h.frames(0.2);
    expect(isShown(mech(h))).toBe(true);
    expect(mech(h).textContent).toContain(layerName(a.layer));
  });

  it('Tools tab: "for <layer>" on the rung a reached gated layer needs, and a line under the hero while below it', () => {
    const h = harness({
      configure: (ctx) =>
        void (ctx.economy.gateMult = (layer) => (ctx.state.tool.tier < (BALANCE.layers[layer].minTool ?? 0) ? BALANCE.dig.underToolHpMult : 1)),
    });
    const [a, b] = GATED;
    const st = h.ctx.state;
    st.tool.tier = a.need - 1;
    st.recordDepth = a.startDepth - 1;
    h.ctx.ui.openPanel('hub');
    h.frames(0.2);
    const hub = h.tid('hub')!;
    const rungs = allByClass(hub, 'dh-rung');
    const forA = byClass(rungs[a.need], 'dh-rung__for')!;
    const line = byClass(hub, 'dh-gateline')!;
    expect(isShown(forA)).toBe(false); // not reached yet
    expect(isShown(line)).toBe(false);

    st.recordDepth = a.startDepth + 5;
    h.frames(0.2);
    expect(isShown(forA)).toBe(true);
    expect(forA.textContent).toBe('for ' + layerName(a.layer));
    expect(rungs[a.need].textContent).toBe(toolName(a.need) + 'for ' + layerName(a.layer));
    expect(isShown(line)).toBe(true);
    expect(line.textContent).toBe(
      `${layerName(a.layer)} needs the ${toolName(a.need)}. Until you have it, digging there is ${fmtMult(BALANCE.dig.underToolHpMult)}× slower.`,
    );
    // The line sits right under the hero card.
    const kids = line.parentElement!.children;
    expect(kids[kids.indexOf(line) - 1].classList.contains('dh-hero')).toBe(true);

    st.tool.tier = a.need;
    h.frames(0.2);
    expect(isShown(line)).toBe(false); // you have it now
    expect(isShown(forA)).toBe(true); // the rung still says what it is for
    if (b) {
      const forB = byClass(rungs[b.need], 'dh-rung__for')!;
      expect(isShown(forB)).toBe(false);
      st.recordDepth = b.startDepth;
      h.frames(0.2);
      expect(isShown(forB)).toBe(true);
      expect(isShown(line)).toBe(true);
      expect(line.textContent).toContain(toolName(b.need));
    }
  });
});

describe('Lane U2: ride timing (Phase 2: up capped at maxRideS, down faster and capped at maxRideDownS)', () => {
  const L = BALANCE.lift;
  const setLift = (h: Harness, lift: LiftView) => void ((h.ctx.player as unknown as { lift: LiftView }).lift = lift);
  const skipBtn = (h: Harness) => h.root.querySelector('[data-ad="skipRide"]');

  it('the overlay offers Skip on a ride up over skipRideMinS, never on a capped ride down', () => {
    expect(L.maxRideDownS).toBeLessThanOrEqual(L.skipRideMinS);
    const h = harness({ adsVisible: true });
    setLift(h, { state: 'up', t: 0.1, durationS: L.maxRideS, cageY: 0, remainingS: L.maxRideS * 0.9 });
    h.frames(0.2);
    expect(isShown(h.tid('ride-overlay'))).toBe(true);
    expect(isShown(skipBtn(h))).toBe(true);
    setLift(h, { state: 'down', t: 0.1, durationS: L.maxRideDownS, cageY: 0, remainingS: L.maxRideDownS * 0.9 });
    h.frames(0.2);
    expect(isShown(h.tid('ride-overlay'))).toBe(true);
    expect(isShown(skipBtn(h))).toBe(false);
    // A short ride up (5 s) offers none either.
    setLift(h, { state: 'up', t: 0.1, durationS: L.skipRideMinS - 1, cageY: 0, remainingS: L.skipRideMinS - 1.5 });
    h.frames(0.2);
    expect(isShown(skipBtn(h))).toBe(false);
  });

  it('Roadmap Phase 8: Skip shows for the first skipOfferS of a ride up only, then Ride Catch has the rest', () => {
    const h = harness({ adsVisible: true });
    const D = L.maxRideS;
    setLift(h, { state: 'up', t: (L.skipOfferS - 0.5) / D, durationS: D, cageY: 0, remainingS: D - (L.skipOfferS - 0.5) });
    h.frames(0.2);
    expect(isShown(skipBtn(h))).toBe(true);
    setLift(h, { state: 'up', t: (L.skipOfferS + 0.2) / D, durationS: D, cageY: 0, remainingS: D - (L.skipOfferS + 0.2) });
    h.frames(0.2);
    expect(isShown(skipBtn(h))).toBe(false);
  });

  it("the hub's Ride down keeps no SDK hold: a ride down is estimated with the 'down' timing", () => {
    const h = harness({ adsVisible: true });
    const held = new Set<string>();
    const log: string[] = [];
    const gp = h.ctx.gameplay;
    gp.sdkHold = (r) => void (held.add(r), log.push('+' + r));
    gp.sdkRelease = (r) => void (held.delete(r), log.push('-' + r));
    gp.holds = (r) => held.has(r);
    h.ctx.player.rideDown = () => true;
    // Deep enough that a ride UP would offer Skip (the old estimate kept the hold for it).
    h.ctx.state.trip.startDepth = L.baseSpeed * L.maxRideS * 2;
    expect(h.ctx.economy.rideSeconds(h.ctx.state.trip.startDepth, 'up')).toBeGreaterThan(L.skipRideMinS);
    let closed = 0;
    expect(rideDownFromHub(h.ctx, () => void closed++)).toBe(true);
    expect(closed).toBe(1);
    expect(held.has('ride')).toBe(false);
    expect(log).toEqual(['+ride', '-ride']);
  });
});
