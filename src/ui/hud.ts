/**
 * Lane D. The always-on HUD (SPEC §15):
 *  - top-left: depth (large) + layer name, record depth, coins (count-up), status pills
 *    (2x Ore timer, Worm Boost, Guard shield when pets.guardReady()).
 *  - top-right: event chip ("Wendy arrives in 2:14" / live name + timer), sound toggle, lift
 *    button (underground only; pulses while new ore would be lost; "RIDE UP!" during a rumble),
 *    and a Shop button at the surface when the hub is closed.
 *  - bottom-centre: backpack bar (count/capacity, segments by rarity), heat bar in Magma, combo
 *    counter in Crystal. Screen fx: warm edge glow with heat, red rumble vignette + prompt.
 *  - Roadmap Phase 2 (Lane U2): once the overflow opens, the bar gains a hatched, dimmer overflow
 *    part sized to its capacity; the label says "FULL 10/10 · +4 at half value" in a calm colour,
 *    and only a full overflow (ore being lost) turns it urgent and pulses the lift button.
 *  - Roadmap Phase 3 (lane P): during a Mother Lode race (events.lode()), a compact race plaque on
 *    top of the bottom-centre column: the time left, an arrow and the distance to the geode (it is
 *    usually below the screen), and two bars, you vs the nemesis (rivals.nameOf, its crew colour).
 *    Your bar is how much of the way from where you stood at the start you have closed; theirs
 *    fills linearly to the end. Built once, 10 Hz writes, quantised values only.
 *  - Roadmap Phase 7: the Dig Fever meter above the backpack (once it unlocks, after the first
 *    trip): its fill and "62%", "Ready" when full, "Dig Fever! 6s" draining while it burns. When it
 *    can fire, a big pulsing "Dig Fever!" button (F on desktop; the button is the touch control)
 *    sits above it. While it burns, a warm yellow edge glow (screen fx, under the HUD).
 * DOM writes happen in update10() (<= BALANCE.perf.hudHz) and only for changed values.
 */
import type { Ctx } from '../core/context';
import { LAYER, LAYER_KEYS, RARITY_COLORS, RARITY_COUNT } from '../core/ids';
import { layerOfRow } from '../core/field';
import { COOLDOWN } from '../core/state';
import { Flag, NumSlot, Replay, TextSlot, VarSlot, Vis, add, button, h, hex, icon, testid } from './dom';
import {
  ICON_BACKPACK, ICON_BOOST, ICON_COIN, ICON_FEVER, ICON_HEAT, ICON_LIFT, ICON_SHIELD, ICON_SHOP, ICON_MUSIC_OFF, ICON_MUSIC_ON, ICON_SOUND_OFF, ICON_SOUND_ON, ICON_WORM,
} from './icons';
import { t } from './i18n';
import { CountUp, groupInt } from './logic/core';
import { oreLosing, packState, type PackState } from './logic/rhythm';
import { displayName, fmtClock, fmtCoins, type Kit } from './kit';
import { ICON_RIGHT } from './icons';

/** Roadmap Phase 3: the Mother Lode geode glyph (a Mythic-pink faceted gem), drawn once at build. */
const ICON_GEODE =
  '<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg" focusable="false">' +
  '<path d="M16 3 L27 11 L23 27 L9 27 L5 11 Z" fill="#ff4fb8" stroke="#1b120c" stroke-width="2.2" stroke-linejoin="round"/>' +
  '<path d="M5 11 H27 M16 3 L12 11 L16 27 L20 11 Z" fill="none" stroke="#ffd1ec" stroke-width="1.6" stroke-linejoin="round"/></svg>';

/** UI tints for the 4 crystal cluster colours (combo counter). */
const CRYSTAL_CSS = ['#c86bff', '#5fd3ff', '#7ce37c', '#ff6fb0'];

/**
 * The backpack count text (Roadmap Phase 2). 'room' "3/10"; 'full' (no overflow yet) "FULL 10/10";
 * 'overflow' "FULL 10/10 · +4 at half value" ("· more at half value" while it is empty);
 * 'overflowFull' "FULL 10/10 · +10 · no room left". The state reads in words, not only in colour.
 */
export function packLabel(state: PackState, count: number, cap: number, extra: number): string {
  if (state === 'room') return t('hud.backpack.count', { count, cap });
  if (state === 'full') return t('hud.backpack.full') + ' ' + t('hud.backpack.count', { count, cap });
  if (state === 'overflowFull') return t('hud.backpack.overflowFull', { count, cap, n: extra });
  return extra > 0 ? t('hud.backpack.overflow', { count, cap, n: extra }) : t('hud.backpack.overflowOpen', { count, cap });
}

export interface HudHooks {
  openShop(): void;
  hubOpen(): boolean;
}

export class Hud {
  readonly left: HTMLElement;
  readonly right: HTMLElement;
  readonly bc: HTMLElement;
  /** Lift button wrapper: the "Backpack full" hint anchors inside it. */
  readonly liftWrap: HTMLElement;
  readonly liftBtn: HTMLButtonElement;
  readonly coinsEl: HTMLElement;

  private readonly ctx: Ctx;
  private readonly depth: NumSlot;
  private readonly layerTxt: TextSlot;
  private lastLayer = -2;
  private readonly record: NumSlot;
  private readonly coins: NumSlot;
  readonly coinCount = new CountUp(0.8);
  private readonly coinBump: Replay;
  private lastCoinShown = -1;
  private bumpCooldown = 0;

  private readonly boostVis: Vis;
  private readonly boostTxt: TextSlot;
  private lastBoostS = -1;
  private readonly wormVis: Vis;
  private readonly guardVis: Vis;

  private readonly chip: HTMLElement;
  private readonly chipTxt: TextSlot;
  private readonly chipVis: Vis;
  private readonly chipLive: Flag;
  private chipKind = '';
  private chipSecs = -1;
  private chipWasLive = false;

  private readonly soundBtn: HTMLButtonElement;
  private readonly soundOn: HTMLElement;
  private readonly soundOff: HTMLElement;
  private soundShown: boolean | null = null;
  /** Roadmap Phase 6: the Music toggle (state.musicOff). */
  private readonly musicBtn: HTMLButtonElement;
  private readonly musicOnIcon: HTMLElement;
  private readonly musicOffIcon: HTMLElement;
  private musicShown: boolean | null = null;

  private readonly liftVis: Vis;
  private readonly liftFull: Flag;
  private readonly liftRumble: Flag;
  private readonly liftLabel: TextSlot;
  private liftAriaRumble = false;
  private readonly shopVis: Vis;

  private readonly packEl: HTMLElement;
  private readonly packCount: TextSlot;
  private lastCount = -1;
  private lastCap = -1;
  private readonly segs: HTMLElement[] = [];
  private readonly segLast: number[] = [];
  private readonly rest: HTMLElement;
  private lastRest = -1;
  private readonly packFull: Flag;
  /** Roadmap Phase 2: the main backpack is full and the overflow is open (long label, calm colour). */
  private readonly packOver: Flag;
  /** The overflow part of the bar (hatched, half value): its share, fill and room. */
  private readonly over: HTMLElement;
  private readonly overGone: Flag;
  private readonly overFill: HTMLElement;
  private readonly overRest: HTMLElement;
  private lastExtra = -1;
  private lastOcap = -1;
  private lastOverFill = -1;
  private lastOverRest = -1;
  private readonly packBlink: Replay;
  /** The bar and its icon bump when a flying ore gem lands (Phase 1; packEl has its own animations). */
  private readonly packBar: HTMLElement;
  private readonly barTick: Replay;
  private readonly iconTick: Replay;
  private tickPending = false;
  /** Ore gems in flight per rarity: the bar shows them only once they land. */
  private readonly flying: number[] = [];
  private flyingTotal = 0;
  /** Of flyingTotal, the gems bound for the overflow part (Roadmap Phase 2). */
  private flyingOver = 0;
  /** Cached bar rect (measurePack: init, resize, fonts settled), never read in the frame path. */
  private readonly barRect = { left: 0, top: 0, width: 0, height: 0 };

  private readonly heatVis: Vis;
  private readonly heatVar: VarSlot;
  private readonly heatHot: Flag;
  private readonly heatTxt: TextSlot;
  private readonly fxHeatVar: VarSlot;
  private readonly fxHeatHot: Flag;
  private readonly comboVis: Vis;
  private readonly comboMult: NumSlot;
  private readonly comboVar: VarSlot;
  private comboColor = -2;
  private readonly comboEl: HTMLElement;
  private readonly rumbleVis: Vis;
  private readonly rumblePromptVis: Vis;

  // Roadmap Phase 3: the Mother Lode race plaque.
  private readonly lodeEl: HTMLElement;
  private readonly lodeVis: Vis;
  private readonly lodeYou: VarSlot;
  private readonly lodeNem: VarSlot;
  private readonly lodeAng: VarSlot;
  private readonly lodeTime: TextSlot;
  private readonly lodeDist: TextSlot;
  private readonly lodeNemName: TextSlot;
  private readonly lodeClose: Flag;
  private lodeX = -1;
  private lodeY = -1;
  private lodeStartD = 1;
  private lodeSecs = -1;
  private lodeD = -1;
  /** Race bars as meters for assistive tech (aria-valuenow 0..100, written on change only). */
  private readonly lodeYouTrack: HTMLElement;
  private readonly lodeNemTrack: HTMLElement;
  private lodeYouPct = -1;
  private lodeNemPct = -1;
  /** Last arrow angle (deg), unwrapped so the turn transition takes the short way round. */
  private lodeAngLast = 90;

  // Roadmap Phase 7: Dig Fever.
  readonly feverEl: HTMLElement;
  readonly feverBtn: HTMLButtonElement;
  private readonly feverVis: Vis;
  private readonly feverBtnVis: Vis;
  private readonly feverVar: VarSlot;
  private readonly feverFull: Flag;
  private readonly feverOn: Flag;
  private readonly feverLabel: TextSlot;
  private readonly feverTxt: TextSlot;
  private readonly feverTrack: HTMLElement;
  private readonly fxFeverVis: Vis;
  /** Last text state: -1 filling percent, -2 ready, seconds left while burning (>= 0). */
  private feverShown = Number.NaN;
  private feverPct = -1;
  private feverWasOn: boolean | null = null;

  constructor(
    private readonly kit: Kit,
    parent: HTMLElement,
    private readonly hooks: HudHooks,
  ) {
    const doc = kit.doc;
    this.ctx = kit.ctx;

    // ---- screen fx (under everything) ----
    const fxHeat = h(doc, 'div', 'dh-fx dh-fx--heat');
    const fxRumble = h(doc, 'div', 'dh-fx dh-fx--rumble dh-off');
    const fxFever = h(doc, 'div', 'dh-fx dh-fx--fever dh-off');
    const rumblePrompt = h(doc, 'div', 'dh-rumbleprompt dh-off', t('hud.rumble'));
    rumblePrompt.setAttribute('role', 'alert');
    add(parent, fxHeat, fxFever, fxRumble, rumblePrompt);
    this.fxFeverVis = new Vis(fxFever);
    this.fxFeverVis.set(false);
    this.fxHeatVar = new VarSlot(fxHeat, '--heat');
    this.fxHeatHot = new Flag(fxHeat, 'is-hot');
    this.rumbleVis = new Vis(fxRumble);
    this.rumblePromptVis = new Vis(rumblePrompt);
    this.rumbleVis.set(false);
    this.rumblePromptVis.set(false);

    // ---- top-left ----
    this.left = h(doc, 'div', 'dh-left');
    const stats = h(doc, 'div', 'dh-stats dh-plaque');
    const depthEl = testid(h(doc, 'div', 'dh-depth dh-num'), 'hud-depth');
    const depthNum = h(doc, 'span');
    const depthUnit = h(doc, 'small', undefined, t('unit.m', { n: '' }));
    add(depthEl, depthNum, depthUnit);
    const layerEl = h(doc, 'div', 'dh-layername');
    const recordEl = h(doc, 'div', 'dh-record dh-num');
    this.coinsEl = testid(h(doc, 'div', 'dh-coins dh-num'), 'hud-coins');
    this.coinsEl.setAttribute('aria-label', t('hud.coins'));
    const coinNum = h(doc, 'span');
    add(this.coinsEl, icon(doc, ICON_COIN), coinNum);
    add(stats, depthEl, layerEl, recordEl, this.coinsEl);
    this.depth = new NumSlot(depthNum, (n) => groupInt(n));
    this.layerTxt = new TextSlot(layerEl);
    this.record = new NumSlot(recordEl, (n) => t('hud.record', { depth: groupInt(n) }));
    this.coins = new NumSlot(coinNum, fmtCoins);
    this.coinBump = new Replay(this.coinsEl, 'dh-bump');

    const status = h(doc, 'div', 'dh-status');
    const boost = h(doc, 'span', 'dh-pill dh-pill--boost');
    const boostTxt = h(doc, 'span');
    add(boost, icon(doc, ICON_BOOST), boostTxt);
    const worm = h(doc, 'span', 'dh-pill dh-pill--worm');
    add(worm, icon(doc, ICON_WORM), h(doc, 'span', undefined, t('hud.worm')));
    const guard = h(doc, 'span', 'dh-pill dh-pill--guard');
    add(guard, icon(doc, ICON_SHIELD), h(doc, 'span', undefined, t('hud.guard')));
    add(status, boost, worm, guard);
    this.boostVis = new Vis(boost);
    this.boostTxt = new TextSlot(boostTxt);
    this.wormVis = new Vis(worm);
    this.guardVis = new Vis(guard);
    this.boostVis.set(false);
    this.wormVis.set(false);
    this.guardVis.set(false);
    add(this.left, stats, status);
    parent.appendChild(this.left);

    // ---- top-right ----
    this.right = h(doc, 'div', 'dh-right');
    const row = h(doc, 'div', 'dh-right__row');
    this.chip = testid(h(doc, 'div', 'dh-chip'), 'event-chip');
    this.chip.setAttribute('role', 'status');
    // The countdown changes every second: announce event starts via toasts/banners, not the timer.
    this.chip.setAttribute('aria-live', 'off');
    const chipTxt = h(doc, 'span');
    this.chip.appendChild(chipTxt);
    this.chipTxt = new TextSlot(chipTxt);
    this.chipVis = new Vis(this.chip);
    this.chipLive = new Flag(this.chip, 'is-live');
    this.soundBtn = button(doc, 'dh-iconbtn', null, () => {
      const a = this.ctx.audio;
      const next = !(a.muted || this.ctx.state.muted);
      a.setMuted(next);
      // The in-game preference is saved in state.muted (SPEC §14); keep it in step if audio did not.
      if (this.ctx.state.muted !== next) this.ctx.state.muted = next;
      this.soundShown = null;
      this.refreshSound();
    }, kit.unlock);
    this.soundOn = icon(doc, ICON_SOUND_ON);
    this.soundOff = icon(doc, ICON_SOUND_OFF);
    add(this.soundBtn, this.soundOn, this.soundOff);
    this.musicBtn = button(doc, 'dh-iconbtn', null, () => {
      this.ctx.audio.setMusic(!this.ctx.audio.musicOn);
      this.musicShown = null;
      this.refreshMusic();
    }, kit.unlock);
    testid(this.musicBtn, 'music-button');
    this.musicOnIcon = icon(doc, ICON_MUSIC_ON);
    this.musicOffIcon = icon(doc, ICON_MUSIC_OFF);
    add(this.musicBtn, this.musicOnIcon, this.musicOffIcon);
    add(row, this.chip, this.musicBtn, this.soundBtn);

    this.liftWrap = h(doc, 'div', 'dh-liftwrap');
    this.liftBtn = button(doc, 'dh-btn--primary dh-lift', null, () => {
      this.ctx.player.callLift();
    }, kit.unlock);
    testid(this.liftBtn, 'lift-button');
    this.liftBtn.setAttribute('aria-label', t('hud.lift.aria'));
    const liftLabel = h(doc, 'span', 'dh-lift__label');
    add(this.liftBtn, icon(doc, ICON_LIFT), liftLabel, h(doc, 'span', 'dh-lift__key', t('hud.lift.key')));
    this.liftLabel = new TextSlot(liftLabel);
    this.liftWrap.appendChild(this.liftBtn);
    this.liftVis = new Vis(this.liftWrap);
    this.liftFull = new Flag(this.liftBtn, 'is-full');
    this.liftRumble = new Flag(this.liftBtn, 'is-rumble');

    const shop = button(doc, 'dh-btn--primary', null, () => this.hooks.openShop(), kit.unlock);
    add(shop, icon(doc, ICON_SHOP), h(doc, 'span', undefined, t('hud.shop')));
    this.shopVis = new Vis(shop);
    this.shopVis.set(false);
    add(this.right, row, this.liftWrap, shop);
    parent.appendChild(this.right);

    // ---- bottom-centre ----
    this.bc = h(doc, 'div', 'dh-bc');
    const combo = h(doc, 'div', 'dh-combo');
    const comboMult = h(doc, 'span', 'dh-combo__mult');
    const comboBar = h(doc, 'span', 'dh-combo__bar');
    const comboFill = h(doc, 'i', 'dh-combo__fill');
    comboBar.appendChild(comboFill);
    add(combo, h(doc, 'span', undefined, t('hud.combo')), comboMult, comboBar);
    this.comboEl = combo;
    this.comboVis = new Vis(combo);
    this.comboMult = new NumSlot(comboMult, (n) => t('hud.combo.mult', { mult: n }));
    this.comboVar = new VarSlot(combo, '--ct');
    this.comboVis.set(false);

    const heat = h(doc, 'div', 'dh-heat dh-plaque');
    const heatBar = h(doc, 'div', 'dh-heat__bar');
    const heatFill = h(doc, 'div', 'dh-heat__fill');
    heatBar.appendChild(heatFill);
    const heatTxt = h(doc, 'span', 'dh-heat__txt');
    add(heat, icon(doc, ICON_HEAT), heatBar, heatTxt);
    this.heatVis = new Vis(heat);
    this.heatVar = new VarSlot(heat, '--heat');
    this.heatHot = new Flag(heat, 'is-hot');
    this.heatTxt = new TextSlot(heatTxt);
    this.heatVis.set(false);

    this.packEl = testid(h(doc, 'div', 'dh-pack dh-plaque'), 'hud-backpack');
    const packLabel = h(doc, 'span', 'dh-pack__label', t('hud.backpack'));
    const packCount = h(doc, 'span', 'dh-pack__count');
    const bar = h(doc, 'div', 'dh-pack__bar');
    for (let r = 0; r < RARITY_COUNT; r++) {
      const s = h(doc, 'span', 'dh-pack__seg');
      s.style.setProperty('background', hex(RARITY_COLORS[r]));
      bar.appendChild(s);
      this.segs.push(s);
      this.segLast.push(-1);
      this.flying.push(0);
    }
    this.rest = h(doc, 'span', 'dh-pack__rest');
    bar.appendChild(this.rest);
    // Roadmap Phase 2: past the main bar, the overflow (capacity x overflow share), hatched and
    // dimmer: ore there is worth half. Hidden until the overflow opens (after the first trip).
    this.over = h(doc, 'span', 'dh-pack__over');
    this.overFill = h(doc, 'span', 'dh-pack__ofill');
    this.overRest = h(doc, 'span', 'dh-pack__orest');
    add(this.over, this.overFill, this.overRest);
    bar.appendChild(this.over);
    this.overGone = new Flag(this.over, 'dh-gone');
    this.overGone.set(true);
    const packIcon = icon(doc, ICON_BACKPACK);
    add(this.packEl, packIcon, packLabel, packCount, bar);
    this.packCount = new TextSlot(packCount);
    this.packFull = new Flag(this.packEl, 'is-full');
    this.packOver = new Flag(this.packEl, 'is-over');
    this.packBlink = new Replay(this.packEl, 'is-blink');
    this.packBar = bar;
    this.barTick = new Replay(bar, 'dh-tick');
    this.iconTick = new Replay(packIcon, 'dh-tick');
    // Roadmap Phase 3: the Mother Lode race (hidden until a race runs).
    this.lodeEl = testid(h(doc, 'div', 'dh-lode dh-plaque'), 'lode-race');
    this.lodeEl.setAttribute('role', 'group');
    const lodeHead = h(doc, 'div', 'dh-lode__head');
    const lodeDir = h(doc, 'span', 'dh-lode__dir');
    lodeDir.appendChild(icon(doc, ICON_RIGHT));
    const lodeDist = h(doc, 'span', 'dh-lode__dist dh-num');
    const lodeTime = h(doc, 'span', 'dh-lode__time dh-num');
    add(lodeHead, icon(doc, ICON_GEODE), h(doc, 'span', 'dh-lode__title', t('lode.race.title')), lodeDir, lodeDist, lodeTime);
    const youRow = h(doc, 'div', 'dh-lode__row is-you');
    const youTrack = h(doc, 'span', 'dh-lode__track');
    youTrack.appendChild(h(doc, 'i', 'dh-lode__fill'));
    add(youRow, h(doc, 'span', 'dh-lode__who', t('lode.race.you')), youTrack);
    const nemRow = h(doc, 'div', 'dh-lode__row is-nem');
    const nemName = h(doc, 'span', 'dh-lode__who');
    const nemTrack = h(doc, 'span', 'dh-lode__track');
    nemTrack.appendChild(h(doc, 'i', 'dh-lode__fill'));
    add(nemRow, nemName, nemTrack);
    add(this.lodeEl, lodeHead, youRow, nemRow);
    for (const tr of [youTrack, nemTrack]) {
      tr.setAttribute('role', 'meter');
      tr.setAttribute('aria-valuemin', '0');
      tr.setAttribute('aria-valuemax', '100');
      tr.setAttribute('aria-valuenow', '0');
    }
    youTrack.setAttribute('aria-label', t('lode.race.you'));
    this.lodeYouTrack = youTrack;
    this.lodeNemTrack = nemTrack;
    this.lodeVis = new Vis(this.lodeEl);
    this.lodeVis.set(false);
    this.lodeYou = new VarSlot(this.lodeEl, '--you');
    this.lodeNem = new VarSlot(this.lodeEl, '--nem');
    this.lodeAng = new VarSlot(lodeDir, '--ang', 'deg');
    this.lodeTime = new TextSlot(lodeTime);
    this.lodeDist = new TextSlot(lodeDist);
    this.lodeNemName = new TextSlot(nemName);
    this.lodeClose = new Flag(this.lodeEl, 'is-close');

    // Roadmap Phase 7: the Dig Fever meter (hidden until it unlocks) and its big button.
    this.feverEl = testid(h(doc, 'div', 'dh-fever dh-plaque'), 'fever-gauge');
    const feverLabel = h(doc, 'span', 'dh-fever__label', t('hud.fever'));
    const feverTrack = h(doc, 'div', 'dh-fever__bar');
    feverTrack.appendChild(h(doc, 'div', 'dh-fever__fill'));
    feverTrack.setAttribute('role', 'progressbar');
    feverTrack.setAttribute('aria-label', t('hud.fever.aria'));
    feverTrack.setAttribute('aria-valuemin', '0');
    feverTrack.setAttribute('aria-valuemax', '100');
    feverTrack.setAttribute('aria-valuenow', '0');
    const feverTxt = h(doc, 'span', 'dh-fever__txt dh-num');
    add(this.feverEl, icon(doc, ICON_FEVER), feverLabel, feverTrack, feverTxt);
    this.feverTrack = feverTrack;
    this.feverVis = new Vis(this.feverEl);
    this.feverVis.set(false);
    this.feverVar = new VarSlot(this.feverEl, '--fv');
    this.feverFull = new Flag(this.feverEl, 'is-full');
    this.feverOn = new Flag(this.feverEl, 'is-on');
    this.feverLabel = new TextSlot(feverLabel);
    this.feverTxt = new TextSlot(feverTxt);
    this.feverBtn = button(doc, 'dh-btn--primary dh-feverbtn', null, () => {
      this.ctx.fever.fire();
    }, kit.unlock);
    testid(this.feverBtn, 'fever-button');
    this.feverBtn.setAttribute('aria-label', t('hud.fever.fire.aria'));
    add(this.feverBtn, icon(doc, ICON_FEVER), h(doc, 'span', 'dh-feverbtn__label', t('hud.fever.fire')), h(doc, 'span', 'dh-feverbtn__key', t('hud.fever.key')));
    this.feverBtnVis = new Vis(this.feverBtn);
    this.feverBtnVis.set(false);

    add(this.bc, this.lodeEl, combo, heat, this.feverBtn, this.feverEl, this.packEl);
    parent.appendChild(this.bc);
  }

  /** Bottom-centre column (ride overlay and mechanic hint are inserted above the bars). */
  insertAboveBars(el: HTMLElement): void {
    this.bc.insertBefore(el, this.bc.firstChild);
  }

  blinkBackpack(): void {
    this.packBlink.play();
  }

  /**
   * An ore gem left its block for the bar: hold that ore back from the bar until it lands.
   * overflow: it is bound for the overflow part (Roadmap Phase 2).
   */
  gemLaunched(rarity: number, overflow = false): void {
    const r = Math.max(0, Math.min(RARITY_COUNT - 1, rarity | 0));
    this.flying[r]++;
    this.flyingTotal++;
    if (overflow) this.flyingOver++;
  }

  /** A gem reached the bar: the next HUD pass adds its ore and bumps the bar. */
  gemLanded(rarity: number, overflow = false): void {
    const r = Math.max(0, Math.min(RARITY_COUNT - 1, rarity | 0));
    if (this.flying[r] > 0) {
      this.flying[r]--;
      this.flyingTotal--;
      if (overflow && this.flyingOver > 0) this.flyingOver--;
    }
    this.tickPending = true;
  }

  /** Ore held back for gems still in flight (tests). */
  get oreInFlight(): number {
    return this.flyingTotal;
  }

  /**
   * Read the bar's rect once (layout read): from init, resize and the fonts-settled timer only,
   * never from the frame path. The bar sits at the bottom of a bottom-anchored, centred column, so
   * the cache stays right while the heat, combo or ride rows come and go above it.
   */
  measurePack(): void {
    const el = this.packBar as HTMLElement & { getBoundingClientRect?: () => DOMRect };
    if (typeof el.getBoundingClientRect !== 'function') return;
    const r = el.getBoundingClientRect();
    this.barRect.left = r.left;
    this.barRect.top = r.top;
    this.barRect.width = r.width;
    this.barRect.height = r.height;
  }

  /**
   * Where a gem for the `count`-th ore lands: the spot in the cached bar where its segment ends
   * (no layout read). Falls back to the bottom centre of the viewport before the first measure.
   * Roadmap Phase 2: with an overflow of `ocap` the bar holds cap + ocap slots (the overflow part
   * after the main one), and an overflow gem (`overflow`) lands on the `extra`-th overflow slot.
   */
  gemTarget(
    count: number, cap: number, viewW: number, viewH: number, out: { x: number; y: number }, extra = 0, ocap = 0, overflow = false,
  ): void {
    const b = this.barRect;
    if (b.width <= 0) {
      out.x = viewW * 0.5;
      out.y = viewH - 40;
      return;
    }
    const room = ocap > 0 ? ocap : 0;
    const total = (cap > 0 ? cap : 0) + room;
    const slot = overflow && room > 0 ? cap + Math.min(extra, room) : count;
    const f = total > 0 ? Math.max(0, Math.min(1, (slot - 0.5) / total)) : 0.5;
    out.x = b.left + b.width * f;
    out.y = b.top + b.height * 0.5;
  }

  /** Per render frame: animations that must be smooth (coin count-up). No DOM writes. */
  frame(dt: number): void {
    this.coinCount.setTarget(this.ctx.state.coins);
    this.coinCount.update(dt);
    if (this.bumpCooldown > 0) this.bumpCooldown -= dt;
  }

  private refreshSound(): void {
    // Platform mute (CrazyGames settings.muteAudio) wins over the in-game toggle.
    const muted = this.ctx.audio.muted || this.ctx.state.muted || this.ctx.platform.platformMuted();
    if (muted === this.soundShown) return;
    this.soundShown = muted;
    this.soundOn.classList.toggle('dh-gone', muted);
    this.soundOff.classList.toggle('dh-gone', !muted);
    this.soundBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');
    const label = this.ctx.platform.platformMuted() ? t('hud.sound.platform') : muted ? t('hud.sound.off') : t('hud.sound.on');
    this.soundBtn.setAttribute('aria-label', label);
    this.soundBtn.setAttribute('title', label);
  }

  private refreshMusic(): void {
    const off = !this.ctx.audio.musicOn;
    if (off === this.musicShown) return;
    this.musicShown = off;
    this.musicOnIcon.classList.toggle('dh-gone', off);
    this.musicOffIcon.classList.toggle('dh-gone', !off);
    this.musicBtn.setAttribute('aria-pressed', off ? 'true' : 'false');
    const label = off ? t('hud.music.off') : t('hud.music.on');
    this.musicBtn.setAttribute('aria-label', label);
    this.musicBtn.setAttribute('title', label);
  }

  /** <= 10 Hz: every HUD text and class. */
  update10(): void {
    const ctx = this.ctx;
    const st = ctx.state;
    const p = ctx.player;
    const now = ctx.clock.now();
    const atSurface = p.atSurface;
    const riding = p.lift.state !== 'none';

    this.depth.set(Math.floor(p.depth()));
    const layer: number = atSurface ? -1 : layerOfRow(p.y);
    if (layer !== this.lastLayer) {
      this.lastLayer = layer;
      this.layerTxt.set(layer < 0 ? t('hud.surface') : t('layer.' + (LAYER_KEYS[layer] ?? 'topsoil')));
    }
    this.record.set(Math.floor(st.recordDepth));
    const shown = this.coinCount.display();
    if (this.coins.set(shown)) {
      if (shown > this.lastCoinShown && this.lastCoinShown >= 0 && this.bumpCooldown <= 0) {
        this.coinBump.play();
        this.bumpCooldown = 0.3;
      }
      this.lastCoinShown = shown;
    }

    // status pills
    const boostOn = ctx.economy.oreBoostActive();
    this.boostVis.set(boostOn);
    if (boostOn) {
      const secs = Math.max(0, Math.ceil(((st.cooldowns[COOLDOWN.oreBoostUntil] ?? now) - now) / 1000));
      if (secs !== this.lastBoostS) {
        this.lastBoostS = secs;
        this.boostTxt.set(t('hud.boost', { time: fmtClock(secs) }));
      }
    }
    this.wormVis.set(!atSurface && ctx.mechanics.wormBoostLeft() > 0);
    this.guardVis.set(ctx.pets.guardReady());

    this.updateChip(now);
    this.refreshSound();
    this.refreshMusic();

    // lift + shop
    const underground = !atSurface && !riding && p.y >= 0 && p.mode !== 'autoWalk';
    this.liftVis.set(underground);
    const cap = ctx.economy.backpackCapacity();
    const ocapRaw = ctx.economy.overflowCapacity();
    const ocap = ocapRaw > 0 ? ocapRaw : 0;
    const bp = st.backpack;
    const extraNow = bp.extra > 0 ? bp.extra : 0;
    const rumble = ctx.hazard.state === 'warning';
    // The lift pulses only while new ore would be lost: a full backpack before the overflow opens
    // (the first trip, as before), or a full overflow (Roadmap Phase 2).
    this.liftFull.set(oreLosing(bp.count, cap, extraNow, ocap) && !rumble);
    this.liftRumble.set(rumble);
    this.liftLabel.set(rumble ? t('hud.lift.rideUp') : t('hud.lift'));
    if (rumble !== this.liftAriaRumble) {
      this.liftAriaRumble = rumble;
      this.liftBtn.setAttribute('aria-label', rumble ? t('hud.lift.rideUp') : t('hud.lift.aria'));
    }
    this.shopVis.set(
      atSurface && !riding && p.mode !== 'autoWalk' && !this.hooks.hubOpen() && (st.stats.trips > 0 || st.coins > 0 || st.backpack.count > 0 || st.totalEarned > 0),
    );
    this.rumbleVis.set(rumble && !atSurface);
    this.rumblePromptVis.set(rumble && !atSurface && !riding);

    // backpack: ore whose gem is still flying shows once it lands (Phase 1), so the bar ticks up
    // gem by gem instead of jumping when the ore is collected.
    const flyOver = this.flyingOver < this.flyingTotal ? this.flyingOver : this.flyingTotal;
    const count = Math.max(0, bp.count - (this.flyingTotal - flyOver));
    const extra = Math.max(0, extraNow - flyOver);
    const pack = packState(count, cap, extra, ocap);
    if (count !== this.lastCount || cap !== this.lastCap || extra !== this.lastExtra || ocap !== this.lastOcap) {
      const ocapChanged = ocap !== this.lastOcap;
      this.lastCount = count;
      this.lastCap = cap;
      this.lastExtra = extra;
      this.lastOcap = ocap;
      this.packCount.set(packLabel(pack, count, cap, extra));
      const by = bp.byRarity;
      // byRarity counts the overflow ore too (Roadmap Phase 2): the main part shows the mix of
      // everything carried, scaled to its own count; the overflow part is one hatched fill.
      let sum = 0;
      for (let r = 0; r < RARITY_COUNT; r++) sum += Math.max(0, (by[r] | 0) - this.flying[r]);
      const k = sum > count && sum > 0 ? count / sum : 1;
      let used = 0;
      for (let r = 0; r < RARITY_COUNT; r++) {
        const raw = Math.max(0, (by[r] | 0) - this.flying[r]);
        const v = k === 1 ? raw : Math.round(raw * k * 1000) / 1000;
        used += v;
        if (v !== this.segLast[r]) {
          this.segLast[r] = v;
          this.segs[r].style.setProperty('flex-grow', String(v));
        }
      }
      const rest = Math.max(0, cap - Math.max(used, count));
      if (rest !== this.lastRest) {
        this.lastRest = rest;
        this.rest.style.setProperty('flex-grow', String(rest));
      }
      // The overflow part: as wide as its capacity next to the main part's, filled by its ore.
      this.overGone.set(ocap <= 0);
      if (ocap > 0) {
        const fill = extra < ocap ? extra : ocap;
        if (fill !== this.lastOverFill) {
          this.lastOverFill = fill;
          this.overFill.style.setProperty('flex-grow', String(fill));
        }
        if (ocap - fill !== this.lastOverRest) {
          this.lastOverRest = ocap - fill;
          this.overRest.style.setProperty('flex-grow', String(ocap - fill));
        }
        if (ocapChanged) this.over.style.setProperty('flex-grow', String(ocap));
      }
    }
    // Urgent (red pulse) only while ore would be lost; full with the overflow open is calm.
    this.packFull.set(pack === 'full' || pack === 'overflowFull');
    this.packOver.set(pack === 'overflow' || pack === 'overflowFull');
    if (this.tickPending) {
      this.tickPending = false;
      this.barTick.play();
      this.iconTick.play();
    }

    // heat (Magma) and combo (Crystal)
    const inMagma = !atSurface && p.y >= 0 && layerOfRow(p.y) === LAYER.Magma;
    const heat = ctx.mechanics.heat01();
    const heatQ = Math.round(Math.max(0, Math.min(1, heat)) * 50) / 50;
    this.heatVis.set(inMagma || heatQ > 0.02);
    this.heatVar.set(heatQ);
    const slowed = ctx.mechanics.heatSlowed();
    this.heatHot.set(slowed);
    this.heatTxt.set(slowed ? t('hud.heat.slowed') : t('hud.heat'));
    this.fxHeatVar.set(atSurface ? 0 : heatQ);
    this.fxHeatHot.set(slowed && !atSurface);

    this.updateLode(now);
    this.updateFever(atSurface);

    const combo = ctx.mechanics.combo();
    const comboOn = !atSurface && combo.mult > 1 && combo.timeLeft > 0;
    this.comboVis.set(comboOn);
    if (comboOn) {
      this.comboMult.set(combo.mult);
      const win = ctx.balance.mechanics.crystal.comboWindowS;
      this.comboVar.set(Math.round(Math.max(0, Math.min(1, combo.timeLeft / win)) * 40) / 40);
      if (combo.color !== this.comboColor) {
        this.comboColor = combo.color;
        this.comboEl.style.setProperty('--cc', CRYSTAL_CSS[((combo.color % 4) + 4) % 4] ?? CRYSTAL_CSS[0]);
      }
    }
  }

  /** Roadmap Phase 7: the Dig Fever meter, its button and the screen glow (10 Hz). */
  private updateFever(atSurface: boolean): void {
    const fv = this.ctx.fever;
    if (!fv) return;
    const on = fv.active();
    this.feverVis.set(fv.unlocked() || on || fv.full());
    this.feverBtnVis.set(fv.canFire());
    this.fxFeverVis.set(on && !atSurface);
    const full = !on && fv.full();
    this.feverOn.set(on);
    this.feverFull.set(full);
    const lvl = fv.level01();
    const q = Math.round((lvl < 0 ? 0 : lvl > 1 ? 1 : lvl) * 50) / 50;
    this.feverVar.set(q);
    if (on !== this.feverWasOn) {
      this.feverWasOn = on;
      this.feverLabel.set(on ? t('hud.fever.on') : t('hud.fever'));
    }
    // Text: seconds left while it burns, "Ready" when full, else the fill in percent.
    const pct = Math.floor(q * 100);
    const shown = on ? Math.max(0, Math.ceil(fv.leftS())) : full ? -2 : -1 - pct / 1000;
    if (shown !== this.feverShown) {
      this.feverShown = shown;
      this.feverTxt.set(on ? t('hud.fever.left', { s: shown }) : full ? t('hud.fever.ready') : t('hud.fever.pct', { pct }));
    }
    const ariaPct = on ? 100 : pct;
    if (ariaPct !== this.feverPct) {
      this.feverPct = ariaPct;
      this.feverTrack.setAttribute('aria-valuenow', String(ariaPct));
    }
  }

  /** Roadmap Phase 3: the Mother Lode race plaque (10 Hz). */
  private updateLode(now: number): void {
    const ctx = this.ctx;
    const lv = ctx.events.lode();
    this.lodeVis.set(!!lv);
    if (!lv) {
      this.lodeX = -1;
      return;
    }
    const p = ctx.player;
    const px = p.x;
    const py = p.y < 0 ? -1 : p.y;
    const dx = lv.x - px;
    const dy = lv.y - py;
    const d = (dx < 0 ? -dx : dx) + (dy < 0 ? -dy : dy);
    if (lv.x !== this.lodeX || lv.y !== this.lodeY) {
      // A new race: remember how far away it started, and who we are racing.
      this.lodeX = lv.x;
      this.lodeY = lv.y;
      this.lodeStartD = d > 1 ? d : 1;
      this.lodeSecs = -1;
      this.lodeD = -1;
      const st = ctx.state;
      const nem = st.rivals ? st.rivals.nemesis : -1;
      let name = t('ui.someone');
      let color = 0xff4fb8;
      if (nem >= 0) {
        name = displayName(ctx.rivals.nameOf(nem)) || name;
        const rows = ctx.rivals.rows();
        for (let i = 0; i < rows.length; i++) if (rows[i].isNemesis) color = rows[i].color;
      }
      this.lodeNemName.set(name);
      this.lodeEl.style.setProperty('--nc', hex(color));
      this.lodeEl.setAttribute('aria-label', t('lode.race.aria', { crew: name }));
      this.lodeNemTrack.setAttribute('aria-label', name);
    }
    const you = 1 - d / this.lodeStartD;
    const youQ = Math.round((you < 0 ? 0 : you > 1 ? 1 : you) * 40) / 40;
    const nemQ = Math.round(lv.nemesisFrac * 40) / 40;
    this.lodeYou.set(youQ);
    this.lodeNem.set(nemQ);
    const youPct = Math.round(youQ * 100);
    const nemPct = Math.round((nemQ < 0 ? 0 : nemQ > 1 ? 1 : nemQ) * 100);
    if (youPct !== this.lodeYouPct) {
      this.lodeYouPct = youPct;
      this.lodeYouTrack.setAttribute('aria-valuenow', String(youPct));
    }
    if (nemPct !== this.lodeNemPct) {
      this.lodeNemPct = nemPct;
      this.lodeNemTrack.setAttribute('aria-valuenow', String(nemPct));
    }
    this.lodeClose.set(lv.nemesisFrac >= 0.75);
    const secs = Math.max(0, Math.ceil((lv.endsAt - now) / 1000));
    if (secs !== this.lodeSecs) {
      this.lodeSecs = secs;
      this.lodeTime.set(fmtClock(secs));
    }
    if (d !== this.lodeD) {
      this.lodeD = d;
      this.lodeDist.set(d <= 1 ? t('lode.race.here') : t('lode.race.dist', { m: groupInt(d) }));
      // Eight-way arrow toward the geode (screen y grows downward like rows).
      let a = d <= 1 ? 90 : Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * 45;
      // Unwrap against the last angle so the CSS turn never spins the long way round.
      while (a - this.lodeAngLast > 180) a -= 360;
      while (a - this.lodeAngLast < -180) a += 360;
      this.lodeAngLast = a;
      this.lodeAng.set(a);
    }
  }

  private updateChip(now: number): void {
    const ev = this.ctx.events;
    const a = ev.active();
    let live = false;
    let kind = '';
    let secs = 0;
    if (a) {
      live = true;
      kind = a.kind;
      secs = Math.max(0, Math.ceil((a.endsAt - now) / 1000));
    } else {
      const n = ev.next();
      kind = n.kind;
      secs = Math.ceil((n.startsAt - now) / 1000);
    }
    const visible = live || secs > 0;
    this.chipVis.set(visible);
    if (!visible) return;
    if (live === this.chipWasLive && kind === this.chipKind && secs === this.chipSecs) return;
    if (kind !== this.chipKind) {
      if (this.chipKind) this.chip.classList.remove('k-' + this.chipKind);
      this.chip.classList.add('k-' + kind);
    }
    this.chipWasLive = live;
    this.chipKind = kind;
    this.chipSecs = secs;
    this.chipLive.set(live);
    const name = t('event.' + kind);
    this.chipTxt.set(live ? t('event.chip.live', { name, time: fmtClock(secs) }) : t('event.chip.next', { name, time: fmtClock(secs) }));
  }

  /** Screen point of the coin counter for flying coins. Read only from one-off event handlers. */
  coinTarget(out: { x: number; y: number }): void {
    const el = this.coinsEl as HTMLElement & { getBoundingClientRect?: () => DOMRect };
    if (typeof el.getBoundingClientRect === 'function') {
      const r = el.getBoundingClientRect();
      out.x = r.left + Math.min(r.width, 28) * 0.5;
      out.y = r.top + r.height * 0.5;
    } else {
      out.x = 40;
      out.y = 90;
    }
  }
}
