/**
 * Lane D. UiApi: the DOM overlay on top of the canvas (SPEC §15). Composes the HUD, board,
 * Inspector bubble, hints, toasts/banners, world pops, cards, ride overlay, return card, grade
 * stamp, and the full panels (hub, cave-in, hatch), and wires them to the bus.
 *
 * Contract notes (ARCHITECTURE §3-§5):
 *  - The factory only reads ctx; DOM is built and bus listeners are attached in init(root).
 *  - Full panels pair gameplay.block('panel:<id>') / unblock exactly once (logic/core PanelStack)
 *    and emit 'ui:panel'. Cards, toasts and the ride overlay never block. The return card blocks
 *    ('panel:return', held by ReturnCard itself, QA R2-11) but is not a PanelStack panel.
 *  - Grade flow: 'grade:stamped' + 'surface:arrived' (either order) -> stamp
 *    BALANCE.inspector.gradeStampS (3.4 s, QA R3-11: the verdict is readable for ~2.7 s), its
 *    fade-out over the last gradeStampFadeS -> exactly one 'grade:done' -> Lane E (midgame if
 *    eligible) -> 'surface:ready' -> hub opens. A fresh tap, click, Space, E or Enter skips to the
 *    fade (the arrival hold swallows that press in the game). If 'surface:ready' never comes (and
 *    no ad is running) the hub opens after 2.5 s anyway.
 *  - update(dt) runs every render frame: timers only; DOM text/classes are written at
 *    <= BALANCE.perf.hudHz and only when values change; no layout reads in the frame path.
 */
import type { Ctx } from '../core/context';
import type { UiApi } from '../core/contracts';
import { LAYER_KEYS, RARITY, RARITY_KEYS, type PanelId, type RewardedPlacement } from '../core/ids';
import { emptyCell } from '../core/contracts';
import { SPAWN_X, SURFACE_LAYOUT, isDiggable } from '../core/field';
import { UI_BOARD, UI_BUBBLE, UI_CARDS, UI_FOCUS, UI_HINTS, UI_HUD, UI_PANELS, UI_POPS, UI_TOASTS, uiParts } from '../core/loop';
import { FOSSIL_SETS } from '../content/fossils';
import { Board } from './board';
import { InspectorBubble } from './bubble';
import { Vis, add, button, h, setInputLock, testid } from './dom';
import { HAPTIC_EPIC, HAPTIC_HEAVY_BREAK, HAPTIC_RARE, HAPTIC_SELL, HEAVY_BREAK_S, Haptics, type VibrateTarget } from './haptics';
import { HintViews } from './hints';
import { Hub, sellShowerCount, type TabId } from './hub';
import { Hud } from './hud';
import { has, t } from './i18n';
import { displayName, fillLeftovers, fmtClock, fmtCoins, tf, type Kit, type Params, type Tone } from './kit';
import { GradeFlow, OVERTAKE_PASS, OVERTAKE_PASSED_BY, OvertakeBatch, PanelStack, RecordBanner, Throttle, groupInt } from './logic/core';
import { SOLD_FLAG, soldOnce } from './logic/disclosure';
import { Ftue, HintBook, type FtueInput } from './logic/ftue';
import { GateNotes, TripHints, fmtMult, oreLosing, type TripHintInput } from './logic/rhythm';
import { CaveInPanel } from './panels/caveIn';
import { Cards } from './panels/cards';
import { GradeChip, GradeStamp } from './panels/grade';
import { HatchOverlay } from './panels/hatch';
import { ReturnCard } from './panels/returnCard';
import { RideOverlay } from './panels/ride';
import { Popups } from './popups';
import { injectStyles } from './styles';
import { Banners, Caption, MechHint, RewardBurst, Toasts } from './toasts';
import { TouchControls } from './touch';
import { FinaleOverlay } from './panels/finale'; // [P3-G ui] the Gerald finale overlay (mounted below the [P3-G ui] marker)

export interface UiInternals {
  readonly ftue: Ftue;
  readonly book: HintBook;
  readonly panels: PanelStack;
  readonly grade: GradeFlow;
  readonly hub: () => Hub | null;
  readonly returnCard: () => ReturnCard | null;
  /** Number of throttled DOM passes so far (tests: HUD rate). */
  readonly ticks: () => number;
  /** Test hook (e2e screenshots, QA R3-26): drop queued and shown cards, banners, toasts and the caption. */
  readonly clearNews: () => void;
}

export type UiImpl = UiApi & { readonly internals: UiInternals };

interface Views {
  root: HTMLElement;
  hud: Hud;
  board: Board;
  bubble: InspectorBubble;
  toasts: Toasts;
  banners: Banners;
  caption: Caption;
  reward: RewardBurst;
  mech: MechHint;
  pops: Popups;
  hints: HintViews;
  touch: TouchControls;
  ride: RideOverlay;
  returnCard: ReturnCard;
  cards: Cards;
  stamp: GradeStamp;
  /** Roadmap Phase 8: the short stamp in the corner. */
  chip: GradeChip;
  cavein: CaveInPanel;
  hatch: HatchOverlay;
  hub: Hub;
  busy: Vis;
}

const EPIC_TOAST_GAP_S = 2.5;
/** The grade stamp ignores skip presses for this long, so the letter lands first (QA R3-11). */
const STAMP_SKIP_AFTER_S = 0.5;
/** After Gerald's reveal hold, the "wake Gerald" toast waits this long more (the certificate card goes first, QA R3-28). */
const GERALD_TOAST_AFTER_S = 2;
/** state.hints flag set on the first real sale ('sell' with coins): gates the sideways hint (QA R2-01). */
export { SOLD_FLAG };
/** World height (units above the grass) of the Inspector's head: the anchored surface bubble's bottom. */
const INSPECTOR_HEAD_Y = 1.15;

export function createUi(ctx: Ctx): UiImpl {
  const throttle = new Throttle(ctx.balance.perf.hudHz);
  const book = new HintBook(
    () => ctx.state.hints,
    (shown, id) => ctx.bus.emit(shown ? 'hint:show' : 'hint:hide', { id }),
  );
  const ftue = new Ftue(book);
  /**
   * Roadmap Phase 2 "Rhythm" (logic/rhythm.ts): the calm overflow note (once per trip, in the
   * mechanic-hint slot above the backpack bar), the urgent "Overflow full" hint under the lift
   * button, and the tool-gate note (first time per layer per session, then at most once a minute).
   */
  const tripHints = new TripHints();
  const gateNotes = new GateNotes();
  const tripProbe: TripHintInput = { atSurface: true, panelOpen: false, losing: false };
  const grade = new GradeFlow(ctx.balance.inspector.gradeStampS, 2.5);
  /** The stamp starts fading this far into it, so it has gone before the hub slides in (QA R3-11). */
  const stampFadeAt = Math.max(0, grade.stampS - ctx.balance.inspector.gradeStampFadeS);
  /** A skip press arrived (tap, click, Space, E, Enter): the stamp jumps to its fade-out. */
  let stampSkip = false;
  /**
   * Roadmap Phase 8: a short stamp waiting for its hold to end (the hub opens then, and the chip
   * shows in the corner the HUD's plaque leaves free). '' = none.
   */
  let chipGrade = '';
  let chipVerdict = '';
  const record = new RecordBanner(10);
  const overtakes = new OvertakeBatch();
  /** Seconds left of the Gerald reveal camera moment (HUD bottom steps aside, cards wait). */
  let revealLeft = 0;
  const panels = new PanelStack(
    () => ctx.gameplay,
    (panel, open) => ctx.bus.emit('ui:panel', { panel, open }),
  );

  let v: Views | null = null;
  let capture = false;
  let adBusy = false;
  let touchMode = false;
  /** Viewport classes (set on init and resize; no layout reads). */
  let shortScreen = false;
  let narrowScreen = false;
  let screenW = 1280;
  let screenH = 720;
  /** prefers-reduced-motion: reduce (read at init and on change): no flying ore gems. */
  let reducedMotion = false;
  /** Where the next ore gem lands (reused; Hud.gemTarget fills it from its cached bar rect). */
  const gemPt = { x: 0, y: 0 };
  /** The last 'block:hit' cell and its HP: a dig break of that cell knows how heavy it was. */
  let hitX = -1;
  let hitY = -1;
  let hitHp = 0;
  /** A full panel (or the blocking return card) was up last frame: toasts clear when one opens. */
  let wasFullUp = false;
  /**
   * The "you can wake Gerald now" toast waits for the end of his reveal (QA R2-29), then
   * GERALD_TOAST_AFTER_S more, after the certificate card (QA R3-28). Seconds left; < 0 = none.
   */
  let geraldToastIn = -1;
  let uiTime = 0;
  let tickCount = 0;
  let acc10 = 0;
  let readyFallback = -1;
  let stampShown = false;
  let lastEpicToast = -99;
  let lastLostPop = -99;
  let lastPhasePop = -99;
  const lastReward: Record<string, number> = {};
  const cell = emptyCell();
  const pt = { x: 0, y: 0 };
  const probe: FtueInput = {
    panelOpen: false, hubOpen: false, riding: false, atSurface: true, inVoid: false, backpackFull: false, oreBeside: false,
    coins: 0, dirtEggPrice: 0, blocksBroken: 0, soldOnce: false, mechHint: false,
  };

  /**
   * Touch device? The platform's device class is read once (it runs matchMedia / SDK lookups and
   * this is asked at the HUD rate). input.isTouch is a plain getter: on CrazyGames the SDK's device
   * type fixes it at boot (QA R2-23); without one it also flips on the first real touch, so hints
   * switch to their touch wording the moment the player touches.
   */
  let deviceTouch: boolean | null = null;
  const isTouch = (): boolean => {
    if (ctx.input && ctx.input.isTouch) return true;
    if (deviceTouch === null) {
      let dev = 'desktop';
      try {
        dev = ctx.platform ? ctx.platform.deviceType() : 'desktop';
      } catch {
        dev = 'desktop';
      }
      deviceTouch = dev === 'mobile' || dev === 'tablet';
    }
    return deviceTouch;
  };

  const kit: Kit = {
    ctx,
    get doc(): Document {
      if (!v) throw new Error('ui not initialised');
      return v.root.ownerDocument as Document;
    },
    unlock(): void {
      try {
        ctx.audio.unlock();
      } catch {
        /* audio may not be ready yet */
      }
    },
    isTouch,
    toast(key: string, params?: Params, tone: Tone = 'info'): void {
      if (v) v.toasts.show(fillLeftovers(t(key, params)), tone);
    },
    reward(placement: RewardedPlacement): void {
      if (!v) return;
      const last = lastReward[placement] ?? -99;
      if (uiTime - last < 1.2) return;
      lastReward[placement] = uiTime;
      v.reward.play(t('reward.' + placement));
    },
    busy: () => adIsBusy(),
  };

  /** An ad is pending or playing (QA R2-06): our own flag and the ads module's, either one. */
  function adIsBusy(): boolean {
    return adBusy || !!(ctx.ads && ctx.ads.busy);
  }

  /** Muted by any source the sound toggle shows (in-game toggle, audio, CrazyGames muteAudio). Read only. */
  function soundMuted(): boolean {
    let platformMuted = false;
    try {
      platformMuted = !!ctx.platform && ctx.platform.platformMuted();
    } catch {
      platformMuted = false;
    }
    return !!(ctx.audio && ctx.audio.muted) || ctx.state.muted || platformMuted;
  }

  /**
   * Phase 1 haptics (haptics.ts): touch controls on and sound not muted. The navigator is looked up
   * per pulse (a handful per second at most), so a test document without one is simply skipped.
   */
  const haptics = new Haptics(
    () => {
      const win = v ? (v.root.ownerDocument.defaultView as (Window & { navigator?: VibrateTarget }) | null) : null;
      return win ? win.navigator : null;
    },
    () => touchMode && !soundMuted(),
    () => uiTime * 1000,
  );

  /**
   * Phase 1: a collected ore flies as a gem from its block to the backpack bar, which counts it on
   * arrival. Skipped in capture mode, with reduced motion, off screen or with GEM_POOL in flight:
   * the bar then shows the ore at once, as before. Roadmap Phase 2: an overflow ore's gem lands in
   * the bar's overflow part.
   */
  function launchGem(x: number, y: number, rarity: number, overflow: boolean): void {
    if (!v || capture || reducedMotion) return;
    const bp = ctx.state.backpack;
    v.hud.gemTarget(bp.count, ctx.economy.backpackCapacity(), screenW, screenH, gemPt, bp.extra > 0 ? bp.extra : 0, ctx.economy.overflowCapacity(), overflow);
    if (v.pops.flyGem(x, y, rarity, gemPt.x, gemPt.y, overflow)) v.hud.gemLaunched(rarity, overflow);
  }

  // ---- panels -----------------------------------------------------------------------------

  function openHub(tab?: TabId): void {
    if (!v) return;
    if (panels.isOpen('hub') && v.hub.open) {
      // Already open (e.g. the fallback opened it and surface:ready came late): only switch tab.
      if (tab) v.hub.select(tab);
      return;
    }
    const first = !book.seen('pickaxe');
    panels.openPanel('hub');
    v.hub.show(first ? 'tools' : tab);
    focusDialog(v.hub.el);
  }

  /** Dialog sheet waiting for focus (see focusDialog), and the panel it belongs to. */
  let focusNext: HTMLElement | null = null;
  let focusOwner: HTMLElement | null = null;

  /**
   * Dialogs take focus on open (screen readers announce them); focus returns to the canvas on close.
   * The focus() call waits for the start of the next ui.update: the panel was shown in this frame,
   * and focusing it now would force a synchronous style pass over the whole panel (QA R1-11).
   */
  function focusDialog(el: HTMLElement): void {
    const sheet = (el.querySelector('[aria-modal="true"]') as HTMLElement | null) ?? el;
    if (!sheet.hasAttribute('tabindex')) sheet.setAttribute('tabindex', '-1');
    focusNext = sheet;
    focusOwner = el;
  }
  function flushFocus(): void {
    const sheet = focusNext;
    const owner = focusOwner;
    focusNext = null;
    focusOwner = null;
    if (!sheet) return;
    // The dialog closed before its focus landed (the return card collected by the x2 reward right
    // after the ad let go): the playfield gets focus, not the card sliding out (lead review).
    if (owner && owner !== topDialog()) {
      focusCanvas();
      return;
    }
    try {
      sheet.focus({ preventScroll: true });
    } catch {
      /* focus is best-effort */
    }
  }
  /** A panel closed before its deferred focus landed: drop it. */
  function dropFocus(el: HTMLElement): void {
    if (focusOwner !== el) return;
    focusNext = null;
    focusOwner = null;
  }
  function focusCanvas(): void {
    const doc = v ? v.root.ownerDocument : null;
    const c = doc ? (doc.getElementById('game') as HTMLElement | null) : null;
    if (c && doc && doc.activeElement && c !== doc.activeElement && v && v.root.contains(doc.activeElement)) c.focus({ preventScroll: true });
  }

  /** The dialog on top right now (focus goes back to it after an ad), or null. */
  function topDialog(): HTMLElement | null {
    if (!v) return null;
    if (v.hatch.open) return v.hatch.el;
    if (panels.isOpen('caveIn')) return v.cavein.el;
    if (panels.isOpen('hub')) return v.hub.el;
    if (v.returnCard.blocking) return v.returnCard.el;
    return null;
  }

  /** UI parts made inert for the ad, and whether each already had its own aria-hidden. */
  const inerted: HTMLElement[] = [];
  const ownHidden: boolean[] = [];
  /**
   * QA R2-06 (CrazyGames: block player input while an ad loads or plays). The spinner already
   * blocks the pointer; this makes every other UI part inert and hidden from screen readers (no
   * Tab or Enter into the hub, cave-in, hatch or return card behind it) and puts focus on the
   * spinner. Afterwards focus goes back to the open dialog, or to the playfield.
   */
  function setInert(on: boolean): void {
    if (!v) return;
    const busyEl = v.busy.el;
    if (on) {
      if (inerted.length > 0) return;
      const kids = v.root.children;
      for (let i = 0; i < kids.length; i++) {
        const el = kids[i] as HTMLElement;
        if (el === busyEl) continue;
        inerted.push(el);
        ownHidden.push(el.hasAttribute('aria-hidden'));
        el.setAttribute('inert', '');
        if (!el.hasAttribute('aria-hidden')) el.setAttribute('aria-hidden', 'true');
      }
      if (!busyEl.hasAttribute('tabindex')) busyEl.setAttribute('tabindex', '-1');
      focusNext = null;
      focusOwner = null;
      try {
        busyEl.focus({ preventScroll: true });
      } catch {
        /* focus is best-effort */
      }
      return;
    }
    if (inerted.length === 0) return;
    for (let i = 0; i < inerted.length; i++) {
      inerted[i].removeAttribute('inert');
      if (!ownHidden[i]) inerted[i].removeAttribute('aria-hidden');
    }
    inerted.length = 0;
    ownHidden.length = 0;
    const open = topDialog();
    if (open) focusDialog(open);
    else focusCanvas();
  }

  /**
   * Coin counter position for flying coins (QA R2-27). Cached: it is read only at init, on resize
   * and once after fonts settle, never inside the frame loop ('pot:burst' runs inside game.step()).
   * The counter sits at a fixed spot in the top-left plaque, so the cache stays right.
   */
  const coinPt = { x: 40, y: 90 };
  function refreshCoinTarget(): void {
    if (!v) return;
    v.hud.coinTarget(coinPt);
    // The backpack bar too (the ore gems' target), on the same occasions (Phase 1).
    v.hud.measurePack();
  }
  function coinTarget(): { x: number; y: number } {
    return coinPt;
  }

  function centerOf(el: HTMLElement, out: { x: number; y: number }): boolean {
    const e = el as HTMLElement & { getBoundingClientRect?: () => DOMRect };
    if (typeof e.getBoundingClientRect !== 'function') return false;
    const r = e.getBoundingClientRect();
    out.x = r.left + r.width * 0.5;
    out.y = r.top + r.height * 0.5;
    return r.width > 0 || r.height > 0;
  }

  function closeHub(): void {
    if (!v) return;
    v.hub.hide();
    panels.closePanel('hub');
    dropFocus(v.hub.el);
    focusCanvas();
  }

  function openCaveIn(value: number): void {
    if (!v) return;
    panels.openPanel('caveIn');
    v.cavein.open(value);
    focusDialog(v.cavein.el);
  }

  function closeCaveIn(): void {
    if (!v) return;
    v.cavein.close();
    panels.closePanel('caveIn');
    dropFocus(v.cavein.el);
    focusCanvas();
  }

  // ---- helpers ----------------------------------------------------------------------------

  /** A block's HP from the layer table (wall cells are tougher), when no 'block:hit' carried it. */
  function layerHp(layer: number, wall: boolean): number {
    const l = ctx.balance.layers[layer];
    const hp = l ? l.hp : 1;
    return wall ? hp * ctx.balance.world.wallHpMult : hp;
  }

  /** Lowest ore rarity that toasts in this layer (BALANCE.rarity.toastMinByLayer, QA R3-31). */
  function oreToastMin(layer: number): number {
    const m = ctx.balance.rarity.toastMinByLayer[layer];
    return typeof m === 'number' && Number.isFinite(m) ? m : 3;
  }

  /**
   * A fresh field (QA R3-30): toasts, merged overtake toasts, banners, the Gerald caption and
   * cards held from the old field no longer apply (a "+66.5K coins" toast over a 0-coin lawn).
   */
  function dropOldFieldNews(): void {
    overtakes.clearPass();
    overtakes.clearPassedBy();
    geraldToastIn = -1;
    revealLeft = 0;
    tripHints.newTrip();
    if (!v) return;
    v.root.classList.remove('is-reveal');
    v.toasts.clear();
    v.banners.clear();
    v.caption.clear();
    v.cards.clear();
  }

  /** Grade stamp skip (QA R3-11): a fresh press once the letter has landed. */
  function skipStamp(): void {
    if (stampShown && grade.stamping && grade.elapsed >= STAMP_SKIP_AFTER_S) stampSkip = true;
  }

  /**
   * Roadmap Phase 8: the arrival sale's moment: "+amount" over the sell stand and a coin shower into
   * the HUD's counter (sized like the hub's: sellShowerCount). Runs inside game.step(): no layout
   * reads (worldToScreen is camera maths; the counter's spot is cached).
   */
  const standPt = { x: 0, y: 0 };
  const catchPt = { x: 0, y: 0 };
  function arrivalSale(amount: number): void {
    if (!v) return;
    v.hub.noteArrivalSale(amount);
    if (!ctx.render.worldToScreen(SURFACE_LAYOUT.sellStand.x, 1.25, standPt)) return;
    v.pops.spawnAt(standPt.x, standPt.y, t('pop.value', { v: fmtCoins(amount) }), '', 'is-sell', true);
    const to = coinTarget();
    v.pops.flyCoins(standPt.x, standPt.y, to.x, to.y, sellShowerCount(amount));
  }

  function oreBeside(): boolean {
    const p = ctx.player;
    if (p.atSurface || p.y < 0) return false;
    for (let dx = -1; dx <= 1; dx += 2) {
      const x = p.x + dx;
      if (!isDiggable(x, p.y)) continue;
      ctx.world.getCell(x, p.y, cell);
      if (cell.solid && cell.ore >= 0) return true;
    }
    return false;
  }

  function fillProbe(): FtueInput {
    const p = ctx.player;
    const st = ctx.state;
    const cap = ctx.economy.backpackCapacity();
    probe.panelOpen = panels.any() || adBusy;
    probe.hubOpen = panels.isOpen('hub');
    probe.riding = p.lift.state !== 'none';
    probe.atSurface = p.atSurface;
    probe.inVoid = !p.atSurface && p.y >= ctx.balance.layers[6].startDepth;
    probe.backpackFull = cap > 0 && st.backpack.count >= cap;
    // Roadmap Phase 2: past the first trip a full backpack keeps ore (overflow at half value).
    probe.overflowOpen = ctx.economy.overflowCapacity() > 0;
    // QA R1-02, R2-01: the sideways tip waits for a real sale, not just any coins (the first
    // overtake bonus pays +5 at about 0:08). 'insp.firstSell' is the older saves' sale flag.
    probe.soldOnce = soldOnce(st);
    probe.cinematic = cinematic;
    // QA R3-01 (EARLY-D): a miner who stepped off the spawn column above the side band before the
    // first sale has his starter ore beside him (column 25), so the tip may point him back at it.
    probe.offSpawnEarly = !probe.soldOnce && !p.atSurface && p.y >= 0 && p.x !== SPAWN_X && p.y < ctx.balance.world.spawnVein.sideFromRow;
    probe.oreBeside = (probe.soldOnce || probe.offSpawnEarly) && book.seen('dig') && !book.seen('sideways') ? oreBeside() : false;
    probe.coins = st.coins;
    probe.dirtEggPrice = probe.hubOpen && !book.seen('egg') ? ctx.pets.eggPrice('dirt') : 0;
    probe.blocksBroken = st.stats.blocksBroken;
    probe.mechHint = v ? v.mech.pending : false;
    return probe;
  }

  function applyScreenClasses(root: HTMLElement): void {
    const win = root.ownerDocument ? root.ownerDocument.defaultView : null;
    const w = win && typeof win.innerWidth === 'number' ? win.innerWidth : 1280;
    const hgt = win && typeof win.innerHeight === 'number' ? win.innerHeight : 720;
    shortScreen = hgt < 560;
    narrowScreen = w < 720;
    screenW = w;
    screenH = hgt;
    root.classList.toggle('is-short', shortScreen);
    root.classList.toggle('is-narrow', narrowScreen);
  }

  /**
   * QA R2-09: on short screens (800x450) the bottom-centre surface slot covered the miner during
   * the first dig. There a surface line is anchored beside the Inspector, above the grass line, on
   * the side away from the miner (he stands 1.6 columns left of the lift). worldToScreen is pure
   * maths: no layout read. Larger screens keep the bottom-centre slot, which clears the miner.
   */
  function placeSurfaceBubble(): void {
    if (!v) return;
    const p = ctx.player;
    if (!shortScreen || !p.atSurface || panels.any() || stampShown) {
      v.bubble.clearAnchor();
      return;
    }
    const ix = SURFACE_LAYOUT.inspector.x;
    const minerLeft = p.renderX < ix;
    const ax = minerLeft ? ix + 0.45 : ix - 0.45;
    const roomPx = 150; // too close to the screen edge for a readable bubble: keep the default slot
    if (!ctx.render.worldToScreen(ax, INSPECTOR_HEAD_Y, pt) || (minerLeft ? pt.x > screenW - roomPx : pt.x < roomPx)) {
      v.bubble.clearAnchor();
      return;
    }
    v.bubble.setAnchor(pt.x, pt.y, minerLeft ? 'right' : 'left');
  }

  function setTouchMode(on: boolean): void {
    if (!v || on === touchMode) return;
    touchMode = on;
    v.root.classList.toggle('is-touch', on);
    if (on) v.hud.liftWrap.setAttribute('data-testid', 'touch-lift');
    else v.hud.liftWrap.removeAttribute('data-testid');
  }

  // ---- bus wiring (attached in init) ---------------------------------------------------------

  function wire(): void {
    const bus = ctx.bus;

    bus.on('inspector:say', (p) => {
      if (!v) return;
      const cur = ctx.inspector.current();
      const params = cur && cur.key === p.key ? cur.params : undefined;
      v.bubble.say(p.key, params, ctx.player.atSurface);
      placeSurfaceBubble();
    });
    // First sell / first purchase: his line goes in the hub's strip, not the bubble (QA R3-06).
    bus.on('inspector:hub', (p) => {
      if (v && has(p.key)) v.hub.showLine(fillLeftovers(t(p.key)));
    });
    // The first real sale unlocks the sideways hint (QA R2-01); saved with the other hint flags.
    bus.on('sell', (p) => {
      if (p.amount > 0) ctx.state.hints[SOLD_FLAG] = true;
      if (p.amount > 0) haptics.pulse(HAPTIC_SELL);
      // Roadmap Phase 8: ore sells on arrival, before the hub: the coins burst from the sell stand
      // and shower into the HUD's counter (the hub's own sale moment covers a sale made inside it).
      if (v && p.amount > 0 && !panels.isOpen('hub')) arrivalSale(p.amount);
    });

    bus.on('grade:stamped', (p) => {
      if (!v) return;
      const verdict = fillLeftovers(t(p.verdictKey));
      // Roadmap Phase 8: the big stamp for the first stamp and record trips; otherwise a short one
      // that holds the hub back only inspector.shortHoldS (the arrival sale's coins land first).
      if (p.full === false) {
        if (grade.onStamped(p.grade, p.verdictKey, ctx.balance.inspector.shortHoldS)) {
          chipGrade = p.grade;
          chipVerdict = verdict;
        }
        return;
      }
      if (grade.onStamped(p.grade, p.verdictKey)) {
        v.stamp.show(p.grade, verdict, p.record === true);
        stampSkip = false;
      } else v.stamp.setText(p.grade, verdict);
      stampShown = true;
    });
    bus.on('surface:arrived', () => {
      leftSinceArrival = false;
      grade.onArrived();
    });
    bus.on('surface:ready', () => {
      readyFallback = -1;
      if (ctx.player.atSurface && !leftSinceArrival) openHub();
    });
    bus.on('surface:left', () => {
      leftSinceArrival = true;
      chipGrade = '';
      if (v) {
        v.hub.newVisit();
        v.chip.hide();
      }
      closeHub();
      record.startTrip(ctx.state.recordDepth);
      tripHints.newTrip();
    });
    bus.on('lift:rideStart', () => {
      if (v) v.ride.onRideStart();
    });
    // Roadmap Phase 8: Ride Catch. A catch press while the Skip offer shows declines it (the
    // overlay goes, the catch opens: the rewarded button and the catch never share the screen).
    bus.on('catch:wanted', () => {
      if (v) v.ride.onCatchWanted();
    });
    // The first item ever names the control (once per player).
    bus.on('catch:spawn', (p) => {
      if (!v || !p.first || !book.claim('catch')) return;
      v.mech.show(t(isTouch() ? 'hint.catch.touch' : 'hint.catch.desktop'));
    });
    // "+value" over the cage (PERFECT tagged); the coins fly into the HUD's counter.
    bus.on('catch:caught', (p) => {
      if (!v || !ctx.render.worldToScreen(p.x, p.y + 0.9, catchPt)) return;
      const cls = p.perfect ? 'is-crystal' : 'is-coin';
      v.pops.spawnAt(catchPt.x, catchPt.y, t('pop.value', { v: fmtCoins(p.value) }), p.perfect ? t('pop.perfect') : '', cls, p.perfect);
      const to = coinTarget();
      v.pops.flyCoins(catchPt.x, catchPt.y, to.x, to.y, p.perfect ? 6 : 4);
    });
    bus.on('lift:called', () => {
      ftue.onLiftCalled();
      tripHints.onLiftCalled();
    });

    bus.on('layer:entered', (p) => {
      if (!v || !p.first || p.layer <= 0) return;
      const name = t('layer.' + LAYER_KEYS[p.layer]).toUpperCase();
      // Shown first; a record landing with it becomes its subline (QA R3-16, Banners.showLayer).
      v.banners.showLayer(t('banner.layer', { layer: name, depth: groupInt(ctx.balance.layers[p.layer].startDepth) }), t('banner.layerRecordSub'));
    });
    bus.on('depth:record', (p) => {
      if (v && record.onRecord(p.depth)) v.banners.show(t('banner.record'), t('banner.recordSub', { depth: Math.floor(p.depth) }), true);
    });
    // Roadmap Phase 7: the first full Dig Fever meter ever names the control (once per player).
    bus.on('fever:ready', () => {
      if (!v || !book.claim('fever.ready')) return;
      v.mech.show(t(isTouch() ? 'hint.fever.touch' : 'hint.fever.desktop'));
    });
    bus.on('mechanic:first', (p) => {
      if (!v || !book.claim('mech.' + p.mechanic)) return;
      // Void: name the real control (↑ / W on desktop, ▲ on touch), not both (QA R1-22).
      if (p.mechanic === 'void') v.mech.show(t(isTouch() ? 'hint.mech.void.touch' : 'hint.mech.void.desktop'));
      else v.mech.show(t('hint.mech.' + p.mechanic));
    });

    // juice
    bus.on('ore:collected', (p) => {
      if (!v) return;
      const overflow = p.overflow === true;
      v.pops.queueOre(p.x, p.y, p.rarity, p.mutation, p.goldRush, p.value, p.lucky === true, overflow);
      // Roadmap Phase 7: Dig Fever ore that took no backpack room (BALANCE.fever.freeOre, off by
      // default) sends no gem to the bar; its gems still fly to the miner in the world (renderer.ts).
      if (p.fever !== true) launchGem(p.x, p.y, p.rarity, overflow);
      if (p.rarity >= RARITY.Epic) haptics.pulse(HAPTIC_EPIC);
      else if (p.rarity === RARITY.Rare) haptics.pulse(HAPTIC_RARE);
      // The toast bar rises with depth (QA R3-31): its lowest tier at most once per gap, rarer always.
      const min = oreToastMin(p.layer);
      if (p.rarity >= min && (p.rarity > min || uiTime - lastEpicToast > EPIC_TOAST_GAP_S)) {
        lastEpicToast = uiTime;
        kit.toast('toast.epicOre', { rarity: t('rarity.' + RARITY_KEYS[p.rarity]) }, 'epic');
      }
    });
    bus.on('block:broken', (p) => {
      if (!v) return;
      v.pops.noteSource(p.x, p.y, p.ore);
      if (p.cause !== 'dig') return;
      ftue.onDig(p.y === ctx.player.y && p.x !== ctx.player.x);
      // A heavy break (Phase 1 haptics): the block's HP at today's dig power took >= HEAVY_BREAK_S.
      // The HP comes from the last 'block:hit' on this cell, else from the layer table.
      const hp = p.x === hitX && p.y === hitY && hitHp > 0 ? hitHp : layerHp(p.layer, p.wall);
      if (hp / Math.max(1e-6, ctx.economy.digPower()) >= HEAVY_BREAK_S) haptics.pulse(HAPTIC_HEAVY_BREAK);
    });
    bus.on('ore:pulled', (p) => {
      if (v) v.pops.noteSource(p.x, p.y, p.rarity);
    });
    bus.on('ore:lost', (p) => {
      if (!v || uiTime - lastLostPop < 0.5) return;
      lastLostPop = uiTime;
      v.pops.spawnCell(p.x, p.y, t('pop.full'), '', 'is-warn');
      v.hud.blinkBackpack();
    });
    bus.on('backpack:full', () => {
      if (!v) return;
      v.hud.blinkBackpack();
      // Roadmap Phase 2: with the overflow open, a calm note once per trip (the first trip keeps
      // the FTUE "Backpack full: ride up!" under the lift button, ftue.ts).
      if (tripHints.onBackpackFull(ctx.economy.overflowCapacity() > 0)) v.mech.show(t('hint.overflowOpen'));
    });
    // The overflow filled: ore is lost from now on. The urgent hint points at the pulsing lift button.
    bus.on('overflow:full', () => {
      tripHints.onOverflowFull();
      if (v) v.hud.blinkBackpack();
    });
    // Tool gate (Roadmap Phase 2): "Magma needs the Diamond Drill. Digging here is 4x slower...",
    // the first time per layer this session, then at most once a minute.
    bus.on('dig:gated', (p) => {
      if (!v || !gateNotes.onGated(p.layer, uiTime)) return;
      const tiers = ctx.balance.tools.tiers;
      const tier = tiers[Math.max(0, Math.min(tiers.length - 1, p.needTier | 0))];
      const layer = t('layer.' + (LAYER_KEYS[p.layer] ?? LAYER_KEYS[0]));
      v.mech.show(t('hint.gate', { layer, tool: t('tool.' + tier.id), mult: fmtMult(p.mult) }));
    });
    bus.on('pot:burst', (p) => {
      if (!v) return;
      v.pops.spawnCell(p.x, p.y, t('pop.value', { v: fmtCoins(p.coins) }), '', 'is-coin', true);
      const to = coinTarget();
      v.pops.flyCoinsFromCell(p.x, p.y, to.x, to.y, 7);
    });
    bus.on('fault:chain', (p) => {
      if (v && p.cells > 1) v.pops.spawnPlayer(t('pop.chain', { n: p.cells }), '', 'is-info', true);
    });
    bus.on('gas:blast', (p) => {
      if (v) v.pops.spawnCell(p.x, p.y, t('pop.poof'), '', 'is-good', true);
    });
    bus.on('worm:boost', (p) => {
      if (v) v.pops.spawnCell(p.x, p.y, t('pop.worm'), '', 'is-good', true);
    });
    bus.on('combo', (p) => {
      if (v && p.mult > 1) v.pops.spawnPlayer(t('pop.combo', { mult: p.mult }), '', 'is-crystal', true);
    });
    bus.on('phase:blocked', (p) => {
      if (!v || uiTime - lastPhasePop < 0.7) return;
      lastPhasePop = uiTime;
      v.pops.spawnCell(p.x, p.y, t('pop.phased'), '', 'is-info');
    });
    bus.on('void:float', () => ftue.onFloat());

    // hazard
    bus.on('rumble:escaped', () => kit.toast('toast.escaped', undefined, 'good'));
    bus.on('cavein', (p) => {
      if (p.guard) {
        const pet = ctx.pets.equippedPets().find((q) => ctx.pets.species(q.species).ability === 'guard');
        const name = pet ? t('pet.' + ctx.pets.species(pet.species).key) : t('toast.guardFallback');
        kit.toast('toast.guard', { pet: name }, 'good');
        return;
      }
      openCaveIn(p.backpackValue);
    });
    bus.on('cavein:resolved', () => closeCaveIn());

    // pets, eggs, offline
    bus.on('hatch:start', (p) => {
      if (v) v.hatch.noteEgg(p.kind);
    });
    bus.on('pet:hatched', (p) => {
      if (v) v.hatch.enqueue(p.species, p.rarity);
    });
    bus.on('egg:found', () => kit.toast('toast.fossilEgg', undefined, 'epic'));
    bus.on('offline:earnings', (p) => {
      if (!v) return;
      v.returnCard.open(p.coins, p.passedBy);
      // A short blocking dialog now (QA R2-11): it takes focus like the other panels.
      if (v.returnCard.blocking) focusDialog(v.returnCard.el);
    });
    bus.on('block:hit', (p) => {
      hitX = p.x;
      hitY = p.y;
      hitHp = p.hp;
      if (v && v.returnCard.active) v.returnCard.onDig();
    });

    // discoveries
    bus.on('find:found', (p) => {
      if (v) v.cards.showFind(p.id, p.duplicate, p.coins);
    });
    bus.on('fossil:found', (p) => {
      if (p.duplicate) {
        if (p.coins > 0) kit.toast('toast.fossilDup', { coins: fmtCoins(p.coins) }, 'good');
        return;
      }
      const def = FOSSIL_SETS[p.set];
      const have = ctx.state.fossils[p.set] ?? [];
      let n = 0;
      for (const x of have) if (x) n++;
      const setName = def ? tf('fossil.' + def.key + '.name', 'card.fossil.fallbackName') : t('card.fossil.fallbackName');
      kit.toast('toast.fossil', { set: setName, n: Math.max(1, n) }, 'epic');
    });
    bus.on('fossil:setComplete', (p) => {
      if (v) v.cards.showFossilSet(p.set);
    });
    bus.on('room:discovered', (p) => {
      if (v) v.cards.showRoom(p.roomId);
    });
    bus.on('room:chest', (p) => {
      if (p.coins > 0) kit.toast('toast.chest', { coins: fmtCoins(p.coins) }, 'good');
    });
    bus.on('certificate', (p) => {
      if (v) v.cards.showCert(p.depth);
    });

    // rivals and events
    // Overtake toasts are batched and rate-limited (QA R1-35); see flushOvertakes().
    // Roadmap Phase 8: a crew pacing your ride up: a small tag over its cage ("Mole Patrol waves").
    bus.on('rival:pace', (p) => {
      if (!v || !ctx.render.worldToScreen(p.x, p.y, catchPt)) return;
      const crew = displayName(ctx.rivals.nameOf(p.crewId));
      v.pops.spawnAt(catchPt.x, catchPt.y, t(p.ahead ? 'rival.pace.ahead' : 'rival.pace.behind', { crew }), '', 'is-info');
    });
    bus.on('rival:overtake', (p) => {
      const crew = displayName(ctx.rivals.nameOf(p.crewId));
      if (p.byPlayer) overtakes.onPass(crew, p.bonus);
      else overtakes.onPassedBy(crew);
      // Underground, a rival passing you opens the compact board to the whole race for a moment.
      if (v) v.board.onOvertake(p.byPlayer);
    });
    bus.on('event:start', (p) => {
      // "HERE COMES WENDY" shows when her pass starts, not at the slot start (QA R3-05).
      if (v && p.kind !== 'wormMigration') v.banners.show(t('banner.event.' + p.kind), t('banner.event.' + p.kind + '.sub'));
    });
    bus.on('wendy:start', () => {
      if (v) v.banners.show(t('banner.event.wormMigration'), t('banner.event.wormMigration.sub'));
    });
    bus.on('oreBoost:changed', (p) => {
      if (p.active) kit.toast('toast.oreBoost', { time: fmtClock(Math.max(0, (p.until - ctx.clock.now()) / 1000)) }, 'good');
      else kit.toast('toast.oreBoostEnd');
    });
    bus.on('reward:granted', (p) => kit.reward(p.placement));
    bus.on('toast', (p) => kit.toast(p.key, p.params, p.tone ?? 'info'));

    // Gerald and rebirth
    bus.on('gerald:seen', () => {
      // The camera holds on his face with the miner low in frame: the bottom HUD steps aside
      // and cards wait, so Gerald's scale reference stays visible (QA R1-17). Banners wait too
      // (QA R2-29: "GERALD" and "THE VOID" sat across his eyes). His title is a low caption during
      // the face shot instead, in the bottom slot the HUD vacates (QA R3-28: the held banner used
      // to land after the camera had left him). After the hold: the queued banners and the
      // certificate card, then GERALD_TOAST_AFTER_S later the "wake Gerald" toast.
      if (v) v.caption.show(t('banner.gerald'), t('banner.gerald.sub'));
      geraldToastIn = ctx.balance.gerald.revealHoldS + GERALD_TOAST_AFTER_S;
      revealLeft = ctx.balance.gerald.revealHoldS;
      if (v) v.root.classList.add('is-reveal');
    });
    bus.on('rebirth:request', () => {
      closeHub();
    });
    // A new field: what was held from the old one no longer applies (QA R3-30).
    bus.on('rebirth:cinematicStart', () => dropOldFieldNews());
    bus.on('world:reset', () => dropOldFieldNews());
    bus.on('rebirth:done', (p) => {
      overtakes.clearPass();
      overtakes.clearPassedBy();
      if (v) v.banners.show(t('banner.field', { n: p.fieldNumber }), t('banner.field.sub'));
      kit.toast('toast.rebirth', { field: p.fieldNumber, pct: Math.round(p.rebirths * ctx.balance.rebirth.valueBonusPerRebirth * 100) }, 'epic');
      record.startTrip(ctx.state.recordDepth);
      if (v) v.hud.coinCount.snap(ctx.state.coins);
    });

    // ---- Roadmap Phase 3: each lane adds its listeners below its own marker (Edit only) ----
    // [P3-O ui]
    // Work Orders (lane O): a finished order says so. Away from the hub a short toast (the
    // Inspector may add a line over the walkie-talkie); in the hub the Orders button bumps and its
    // badge counts it instead. Claiming happens at the surface, in the hub's clipboard.
    bus.on('order:done', (p) => {
      if (!v) return;
      if (panels.isOpen('hub')) {
        v.hub.ordersDone();
        return;
      }
      const weekly = p.slot === ctx.state.orders.slots.length - 1;
      kit.toast(weekly ? 'orders.toast.weeklyDone' : 'orders.toast.done', undefined, 'good');
    });
    // [P3-P ui]
    // [P3-G ui]

    // ---- Roadmap Phase 4: each lane adds its listeners below its own marker (Edit only) ----
    // [P4-S ui]
    // [P4-H ui]
    // Lane H: the hatch caption takes focus when it opens (deferred like every dialog) and gives it
    // back when the last hatch closes: to the control that opened it (a keyboard Hatch press),
    // else the hub, else the playfield. __dh.hatch plays a preview (nothing hatches).
    bus.on('ui:panel', (p) => {
      if (!v || p.panel !== 'hatch') return;
      if (p.open) {
        v.hatch.rememberOpener();
        focusDialog(v.hatch.el);
        return;
      }
      dropFocus(v.hatch.el);
      const back = v.hatch.takeOpener();
      if (back) {
        focusNext = back;
        focusOwner = null;
      } else if (panels.isOpen('hub')) focusDialog(v.hub.el);
      else focusCanvas();
    });
    bus.on('hatch:preview', (p) => {
      if (v) v.hatch.preview(p.kind, p.species, p.rarity, p.sticker);
    });
    // Lane G: the Gerald finale overlay (src/ui/panels/finale.ts, event-driven: it builds its DOM
    // once here and only reacts to 'finale:*'), the twist named on arrival in a new field, and
    // Wendy's twin (secondWendy) announced as she comes.
    if (v) v.root.appendChild(new FinaleOverlay(kit, v.root).el);
    // Like 'rebirth:request': whoever started it (the Rebirth tab, __dh.finale()), the hub goes.
    bus.on('finale:start', () => closeHub());
    bus.on('rebirth:done', () => {
      const tw = ctx.state.twist;
      if (tw && tw !== 'none') kit.toast('twist.toast', { name: t('twist.' + tw + '.name'), desc: t('twist.' + tw + '.desc') }, 'epic');
    });
    bus.on('twist:sister', () => kit.toast('twist.sister.toast', undefined, 'good'));
  }

  // ---- per-frame + throttled passes --------------------------------------------------------

  /** Overtake toasts: one per gap, merged, never over a full panel (QA R1-35, R1-18). */
  function flushOvertakes(dt: number, hold: boolean): void {
    const due = overtakes.update(dt, uiTime, hold);
    if (due === OVERTAKE_PASS) {
      const bonus = fmtCoins(overtakes.bonus);
      if (overtakes.passes > 1 && has('toast.overtookMany')) kit.toast('toast.overtookMany', { n: overtakes.passes, bonus }, 'good');
      else kit.toast('toast.overtook', { crew: overtakes.passCrew, bonus }, 'good');
      overtakes.clearPass();
    } else if (due === OVERTAKE_PASSED_BY) {
      kit.toast('toast.overtaken', { crew: overtakes.byCrew }, 'warn');
      overtakes.clearPassedBy();
    }
  }

  let panelClass = false;
  /** The miner left the lawn again since the last arrival (don't pop the hub over them). */
  let leftSinceArrival = false;
  let cinematic = false;
  function tick10(dt: number): void {
    if (!v) return;
    uiParts.mark(UI_PANELS); // perf probe parts (QA R3-02): no-ops unless the probe is on
    tickCount++;
    setTouchMode(isTouch());
    // The return card blocks gameplay while it is open (QA R2-11): like a full panel, hints, touch
    // controls and the top-right HUD step aside.
    const any = panels.any() || v.returnCard.blocking;
    // With a full panel open, the surface speech bubble docks bottom-right, clear of the hub controls.
    if (any !== panelClass) {
      panelClass = any;
      v.root.classList.toggle('has-panel', any);
    }
    v.hud.update10();
    uiParts.mark(UI_HUD);
    // On the lawn the board shrinks to your row and your nemesis, so the Museum shows (QA R2-31);
    // underground to the crews just above and below you (Phase 1), full for a moment on overtakes.
    v.board.setScene(ctx.player.atSurface && ctx.player.lift.state === 'none' && !cinematic ? 'lawn' : 'dig');
    v.board.tick(dt);
    v.board.update();
    uiParts.mark(UI_BOARD);
    v.ride.update10();
    v.returnCard.update10();
    v.hub.update10(dt);
    if (panels.isOpen('caveIn')) v.cavein.update10();
    uiParts.mark(UI_PANELS);
    // Position is chosen when a line starts; it never jumps mid-line (first dig drops you in).
    if (!v.bubble.showing) v.bubble.setSurface(ctx.player.atSurface);
    ftue.update(dt, fillProbe());
    // The urgent overflow hint ends at the surface or once ore is no longer being lost (Phase 2).
    const bp = ctx.state.backpack;
    tripProbe.atSurface = ctx.player.atSurface;
    tripProbe.panelOpen = probe.panelOpen;
    tripProbe.losing = oreLosing(bp.count, ctx.economy.backpackCapacity(), bp.extra > 0 ? bp.extra : 0, ctx.economy.overflowCapacity());
    tripHints.update(dt, tripProbe);
    v.hints.update10(any || adBusy || cinematic, tripHints.urgent);
    v.touch.update10(touchMode, any || adBusy);
    uiParts.mark(UI_HINTS);
  }

  const api: UiImpl = {
    init(root: HTMLElement): void {
      if (v) return;
      const doc = root.ownerDocument as Document;
      injectStyles(doc);
      root.classList.add('dh-ui');
      applyScreenClasses(root);
      const parts = { root } as Views;
      v = parts;
      // Build order = paint order inside each z-layer.
      parts.pops = new Popups(ctx, doc, root, ctx.balance.perf.maxPopups);
      parts.hud = new Hud(kit, root, { openShop: () => openHub(), hubOpen: () => panels.isOpen('hub') });
      // An ore gem reached the backpack bar: the bar counts it and bumps (Phase 1).
      parts.pops.onGemLanded = (rarity, overflow) => parts.hud.gemLanded(rarity, overflow);
      parts.board = new Board(ctx, doc, parts.hud.left, isTouch() && (doc.defaultView?.innerHeight ?? 720) < 520, kit.unlock);
      parts.mech = new MechHint(doc);
      parts.ride = new RideOverlay(kit);
      parts.hud.insertAboveBars(parts.mech.el);
      parts.hud.insertAboveBars(parts.mech.live.el);
      parts.hud.insertAboveBars(parts.ride.el);
      parts.bubble = new InspectorBubble(doc, root, ctx.balance.inspector.bubbleS);
      parts.banners = new Banners(doc, root);
      parts.caption = new Caption(doc, root);
      const cardsCol = h(doc, 'div', 'dh-cards');
      root.appendChild(cardsCol);
      parts.returnCard = new ReturnCard(kit, (_coins, from) => {
        if (!v || !centerOf(from, pt)) return;
        const fx = pt.x;
        const fy = pt.y;
        const to = coinTarget();
        v.pops.flyCoins(fx, fy, to.x, to.y, 8);
      });
      parts.cards = new Cards(kit);
      add(cardsCol, parts.returnCard.el, parts.cards.el);
      parts.touch = new TouchControls(ctx, doc, root, kit.unlock, () => ftue.onFloat());
      parts.hints = new HintViews(ctx, doc, root, parts.hud.liftWrap, ftue, () => touchMode);
      parts.touch.floatBtn.appendChild(parts.hints.floatEl);
      parts.stamp = new GradeStamp(doc, root);
      parts.chip = new GradeChip(doc, root);
      parts.hub = new Hub(kit, {
        close: closeHub,
        coinCount: parts.hud.coinCount,
        ftue,
        pops: parts.pops,
        // "Start here!" is up, or will be on this visit (the first hub visit claims it at the next tick).
        pickaxeHint: () => ftue.isActive('pickaxe') || !book.seen('pickaxe'),
      });
      parts.cavein = new CaveInPanel(kit);
      parts.hatch = new HatchOverlay(
        kit,
        () => panels.openPanel('hatch'),
        () => panels.closePanel('hatch'),
      );
      root.appendChild(parts.hub.el);
      root.appendChild(parts.cavein.el);
      root.appendChild(parts.hatch.el);
      parts.toasts = new Toasts(doc, root);
      parts.reward = new RewardBurst(doc, root);
      const busy = testid(h(doc, 'div', 'dh-busy dh-off'), 'ad-busy');
      busy.setAttribute('role', 'alert');
      add(busy, h(doc, 'div', 'dh-spinner'), h(doc, 'div', undefined, t('ads.wait')));
      root.appendChild(busy);
      parts.busy = new Vis(busy);
      parts.busy.set(adBusy);
      // Rebirth cinematic (SPEC §12: skippable): HUD steps aside, one Skip button.
      const skip = testid(button(doc, 'dh-cineskip dh-off', t('cine.skip'), () => ctx.characters.skipCinematic(), kit.unlock), 'cinematic-skip');
      root.appendChild(skip);
      const skipVis = new Vis(skip);
      skipVis.set(false);
      ctx.bus.on('rebirth:cinematicStart', () => {
        cinematic = true;
        root.classList.add('is-cinematic');
        skipVis.set(true);
      });
      ctx.bus.on('rebirth:done', () => {
        cinematic = false;
        root.classList.remove('is-cinematic');
        skipVis.set(false);
      });

      parts.hud.coinCount.snap(ctx.state.coins);
      record.startTrip(ctx.state.recordDepth);
      setTouchMode(isTouch());
      if (capture) root.classList.add('is-capture');

      // No UI button acts while an ad is pending or playing (QA R2-06, CrazyGames input rule).
      setInputLock(doc, adIsBusy);
      const win = doc.defaultView;
      if (win) {
        win.addEventListener('keydown', (e: Event) => {
          const k = e as KeyboardEvent;
          // During an ad nothing reacts: no Esc close, no hatch skip, no cinematic skip (QA R2-06).
          if (adIsBusy()) return;
          if (cinematic && (k.code === 'Escape' || k.code === 'Space' || k.code === 'Enter')) {
            ctx.characters.skipCinematic();
            return;
          }
          // A fresh Space / E / Enter skips the grade stamp; a held key's repeats never do (QA R3-11).
          if (!k.repeat && (k.code === 'Space' || k.code === 'KeyE' || k.code === 'Enter')) skipStamp();
          if (k.key !== 'Escape' && k.code !== 'Escape') return;
          if (!v) return;
          if (v.hatch.open) v.hatch.skip();
          else if (panels.isOpen('hub')) closeHub();
        });
        // A tap or click anywhere skips the grade stamp too (QA R3-11); the game ignores that
        // press (arrival hold). Passive: nothing else is stopped or prevented.
        win.addEventListener('pointerdown', () => {
          if (!adIsBusy()) skipStamp();
        });
        win.addEventListener('resize', () => {
          if (v) applyScreenClasses(v.root);
          refreshCoinTarget();
        });
        // Reduced motion: no flying ore gems (the CSS also hides them); follows the OS setting live.
        const mm = (win as Window & { matchMedia?: (q: string) => MediaQueryList }).matchMedia;
        if (typeof mm === 'function') {
          try {
            const mq = mm.call(win, '(prefers-reduced-motion: reduce)');
            reducedMotion = !!mq.matches;
            if (typeof mq.addEventListener === 'function') mq.addEventListener('change', (e) => void (reducedMotion = e.matches));
          } catch {
            reducedMotion = false;
          }
        }
        // Fonts and the first layout settle after boot: read the coin counter once more then
        // (timers and resize run outside the frame loop; QA R2-27).
        if (typeof win.setTimeout === 'function') win.setTimeout(refreshCoinTarget, 600);
        const fonts = (doc as Document & { fonts?: { ready?: Promise<unknown> } }).fonts;
        if (fonts && fonts.ready && typeof fonts.ready.then === 'function') fonts.ready.then(refreshCoinTarget, () => {});
      }
      refreshCoinTarget();
      wire();
      tick10(0);
    },

    update(dt: number): void {
      if (!v) return;
      // Perf probe parts (QA R3-02): uiParts.begin/mark are no-ops unless the probe is on.
      uiParts.begin();
      // Reads before writes: a dialog opened last frame takes focus before this frame touches the DOM.
      if (focusNext) flushFocus();
      uiParts.mark(UI_FOCUS);
      const d = dt > 0 && Number.isFinite(dt) ? Math.min(dt, 0.25) : 0;
      uiTime += d;
      acc10 += d;
      v.hud.frame(d);
      uiParts.mark(UI_HUD);
      v.banners.update(d, revealLeft > 0);
      v.caption.update(d);
      // A full panel (or the blocking return card) opening clears the toasts released just before
      // it, which used to sit over the hub header (QA R2-12). Toasts shown while it is open stay.
      const fullUp = panels.any() || v.returnCard.blocking === true;
      if (fullUp && !wasFullUp) v.toasts.clear();
      wasFullUp = fullUp;
      // Short or narrow screens: the toast row sits under the top HUD row, where a big banner and
      // the rumble prompt also go, so toasts wait those out there; at most 2 at once (QA R2-12).
      const small = shortScreen || narrowScreen;
      const topBusy = v.banners.showing || (small && ctx.hazard.state === 'warning' && !ctx.player.atSurface);
      v.toasts.setMaxVisible(small ? (topBusy ? 0 : 2) : topBusy ? 1 : 3);
      v.toasts.update(d);
      // Mechanic hints wait (and step back) while a surface line covers their slot (QA R1-13).
      v.mech.update(d, v.bubble.showingSurface);
      uiParts.mark(UI_TOASTS);
      v.bubble.update(d);
      if (revealLeft > 0) {
        revealLeft -= d;
        if (revealLeft <= 0) v.root.classList.remove('is-reveal');
      }
      if (geraldToastIn >= 0) {
        geraldToastIn -= d;
        if (geraldToastIn < 0) kit.toast('toast.gerald', undefined, 'epic');
      }
      uiParts.mark(UI_BUBBLE);
      const busyScreen = fullUp || adBusy || cinematic;
      v.cards.update(d, busyScreen || revealLeft > 0);
      flushOvertakes(d, busyScreen || revealLeft > 0);
      uiParts.mark(UI_CARDS);
      v.returnCard.update(d);
      v.hatch.update(d);
      // A skip press jumps the stamp to its fade-out (QA R3-11); the hub still waits for the fade.
      if (stampSkip) {
        stampSkip = false;
        // Never to the end itself: grade:done is emitted only by the update below.
        const to = Math.min(stampFadeAt, grade.stampS - 0.05);
        if (grade.stamping && grade.elapsed < to) grade.update(to - grade.elapsed);
      }
      v.chip.update(d);
      if (grade.update(d)) {
        v.stamp.hide();
        stampShown = false;
        // Roadmap Phase 8: the short stamp shows as its hold ends (the hub opens now).
        if (chipGrade) {
          v.chip.show(chipGrade, chipVerdict, ctx.balance.inspector.shortStampS);
          chipGrade = '';
        }
        readyFallback = 2.5; // set before emitting: 'surface:ready' may arrive synchronously
        ctx.bus.emit('grade:done', {});
      } else if (stampShown && (!grade.stamping || grade.elapsed >= stampFadeAt)) {
        // The stamp fades out fully before the hub slides in (QA R3-11: the half-faded verdict
        // used to sit over the Pickaxe card).
        v.stamp.hide();
        stampShown = false;
      }
      uiParts.mark(UI_PANELS);
      v.pops.flush();
      v.pops.updateGems(d);
      uiParts.mark(UI_POPS);
      if (readyFallback > 0 && !ctx.ads.busy) {
        readyFallback -= d;
        if (readyFallback <= 0) {
          readyFallback = -1;
          if (ctx.player.atSurface && ctx.player.lift.state === 'none' && !leftSinceArrival) openHub();
        }
      }
      if (throttle.tick(d)) {
        const a = acc10;
        acc10 = 0;
        tick10(a);
      }
      uiParts.mark(UI_PANELS);
    },

    openPanel(panel: PanelId): void {
      if (panel === 'hub') openHub();
      else if (panel === 'rebirth') openHub('rebirth');
      else if (panel === 'museumCard') openHub('museum');
      else if (panel === 'caveIn') openCaveIn(ctx.state.backpack.value);
    },

    closePanel(panel: PanelId): void {
      if (panel === 'hub' || panel === 'rebirth' || panel === 'museumCard') closeHub();
      else if (panel === 'caveIn') closeCaveIn();
    },

    isFullPanelOpen(): boolean {
      return panels.any();
    },

    setAdBusy(on: boolean): void {
      adBusy = on;
      if (!v) return;
      v.busy.set(on);
      if (on) v.touch.releaseAll();
      setInert(on);
    },

    setCaptureMode(on: boolean): void {
      capture = on;
      if (v) v.root.classList.toggle('is-capture', on);
    },

    internals: {
      ftue,
      book,
      panels,
      grade,
      hub: () => (v ? v.hub : null),
      returnCard: () => (v ? v.returnCard : null),
      ticks: () => tickCount,
      clearNews: () => dropOldFieldNews(),
    },
  };
  return api;
}
