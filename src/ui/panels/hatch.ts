/**
 * Lane D, rebuilt in Roadmap Phase 4 (lane H). The hatch moment (SPEC §7): a full panel (gameplay
 * blocked: the simulation pauses, the render loop keeps going) driven by 'hatch:start' +
 * 'pet:hatched' (queued, up to BALANCE.showcase.hatch.queueMax behind the one on screen).
 *
 * This view owns the timeline and tells everyone else through the bus:
 *   'hatch:stage' egg   at 0 s: the egg appears (render's 3D stage drops it on the lawn's pedestal);
 *   'hatch:stage' step  the rarity build-up: the light climbs one rarity colour per beat, Common up
 *                       to the pet's rarity (buildUpTimes: a Legendary takes four more beats than a
 *                       Common), so a rare pet feels earned;
 *   'hatch:stage' crack after the last beat; then 'hatch:reveal' (exactly once per hatch; the
 *                       fanfare plays on it, so a skip never shows the pet before its sound);
 *   'hatch:stage' end   when the last queued hatch closes (the stage fades, the camera goes back).
 * Skippable from skipAfterS (a tap anywhere, the Skip button, Esc, Enter or Space on the card jumps
 * straight to the reveal); after the reveal the same continue once it has been up continueAfterS,
 * and it moves on by itself after autoCloseS.
 *
 * Two looks, decided per hatch:
 *  - stage (WebGL drew last frame and the miner is on the lawn): the 3D stage shows the egg and the
 *    real pet; this panel is only a caption card at the bottom of the uncovered part of the screen
 *    (left of a hub sheet: --dh-sheet-w) with the build-up meter, the name, rarity and ability.
 *  - sticker (no WebGL, or underground through the debug hook): the old 2D stage inside the card,
 *    the egg icon and the pet's portrait (the model render when there is one, else its icon).
 * Focus: ui.ts [P4-H ui] focuses the card on open and gives focus back on close.
 */
import type { GameEvents } from '../../core/events';
import { RARITY_KEYS, type EggKind } from '../../core/ids';
import { SPECIES } from '../../pets/species';
import { Announcer, TextSlot, Vis, add, button, h, testid } from '../dom';
import { eggIcon } from '../icons';
import { t } from '../i18n';
import type { Kit } from '../kit';
import { petPortrait } from '../portrait';

interface HatchItem {
  egg: EggKind;
  species: number;
  rarity: number;
  /** Debug preview: always the 2D sticker. */
  sticker: boolean;
}

/** The overlay's timing knobs (BALANCE.showcase.hatch). */
export interface HatchTiming {
  eggS: number;
  stepS: number;
  stepGrowS: number;
  crackAfterS: number;
  burstAfterS: number;
  skipAfterS: number;
  continueAfterS: number;
  autoCloseS: number;
  queueMax: number;
}

export interface BuildUp {
  /** When each step lands (s from the start): steps[k] = rarity k, for k = 0..rarity. */
  steps: number[];
  crackAt: number;
  revealAt: number;
}

/** Pet rarities run Common (0) .. Legendary (4). */
export const MAX_PET_RARITY = 4;

export function clampRarity(r: number): number {
  return Math.max(0, Math.min(MAX_PET_RARITY, Math.floor(r) || 0));
}

/** The build-up schedule for a pet of `rarity` (pure; the tests pin it). */
export function buildUpTimes(rarity: number, c: HatchTiming): BuildUp {
  const r = clampRarity(rarity);
  const steps: number[] = [];
  let at = c.eggS;
  for (let k = 0; k <= r; k++) {
    if (k > 0) at += c.stepS + (k - 1) * c.stepGrowS;
    steps.push(at);
  }
  const crackAt = at + c.crackAfterS;
  return { steps, crackAt, revealAt: crackAt + c.burstAfterS };
}

const RARITY_CSS = ['#b8bcc4', '#5fd35f', '#4a9dff', '#b45cff', '#ff9a2e'];
const DIM_CSS = ['.45', '.55', '.65', '.75', '.85', '.95'];

/** The stage's spotlight vignette strength (CSS --hx-dim) at build-up step k (-1 = the egg alone). */
function dimFor(k: number): string {
  return DIM_CSS[Math.max(0, Math.min(DIM_CSS.length - 1, k + 1))];
}

export class HatchOverlay {
  readonly el: HTMLElement;
  private readonly sheet: HTMLElement;
  private readonly vis: Vis;
  private readonly eggBox: HTMLElement;
  private readonly eggArt: HTMLElement;
  private readonly petBox: HTMLElement;
  private readonly pips: HTMLElement[] = [];
  private readonly head: HTMLElement;
  private readonly info: HTMLElement;
  private readonly kicker: TextSlot;
  private readonly eggName: TextSlot;
  private readonly name: TextSlot;
  private readonly rarity: TextSlot;
  private readonly ability: TextSlot;
  private readonly go: HTMLButtonElement;
  private readonly goText: TextSlot;
  private readonly goVis: Vis;
  private readonly live: Announcer;
  private readonly queue: HatchItem[] = [];
  private current: HatchItem | null = null;
  private times: BuildUp = { steps: [0], crackAt: 0, revealAt: 0 };
  private t = 0;
  private stepDone = -1;
  private cracked = false;
  private revealed = false;
  private revealT = 0;
  private staged = false;
  private pendingEgg: EggKind = 'dirt';
  private opener: HTMLElement | null = null;
  /** One payload per event, reused (listeners copy). */
  private readonly stageEv: GameEvents['hatch:stage'] = { phase: 'egg', kind: 'dirt', species: 0, rarity: 0, step: 0, stage: false };
  private readonly revealEv: GameEvents['hatch:reveal'] = { species: 0, rarity: 0 };

  constructor(
    private readonly kit: Kit,
    private readonly onOpen: () => void,
    private readonly onClose: () => void,
  ) {
    const doc = kit.doc;
    this.el = h(doc, 'div', 'dh-modal dh-hatchx-root dh-off');
    this.sheet = testid(h(doc, 'div', 'dh-sheet dh-hatch dh-hatchx'), 'hatch-panel');
    this.sheet.setAttribute('role', 'dialog');
    this.sheet.setAttribute('aria-modal', 'true');
    this.sheet.setAttribute('aria-label', t('hatch.title'));
    // The 2D stage (sticker look only).
    const stage = h(doc, 'div', 'dh-hatch__stage');
    stage.setAttribute('aria-hidden', 'true');
    const beam = h(doc, 'div', 'dh-hatch__beam');
    this.eggBox = h(doc, 'div', 'dh-hatch__egg');
    this.eggArt = h(doc, 'span', 'dh-ico');
    const crack = h(doc, 'div', 'dh-hatch__crack');
    crack.innerHTML =
      '<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg"><path d="M9 15 L12 18 L15 14 L18 19 L21 15 L24 17" fill="none" stroke="#1b120c" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    add(this.eggBox, this.eggArt, crack);
    this.petBox = h(doc, 'div', 'dh-hatch__pet');
    add(stage, beam, this.eggBox, this.petBox);
    // The rarity build-up meter: one pip per rarity, lit as the light climbs past it.
    const meter = h(doc, 'div', 'dh-hatchx__meter');
    meter.setAttribute('aria-hidden', 'true');
    for (let k = 0; k <= MAX_PET_RARITY; k++) {
      const pip = h(doc, 'span', 'dh-hatchx__pip dh-r' + k);
      this.pips.push(pip);
      meter.appendChild(pip);
    }
    // Text: before the reveal the egg ("Hatching…", "Dirt Egg"), after it the pet (stacked, cross-fading).
    const text = h(doc, 'div', 'dh-hatchx__text');
    this.head = h(doc, 'div', 'dh-hatchx__head');
    const kicker = h(doc, 'div', 'dh-hatchx__kicker');
    const eggName = h(doc, 'div', 'dh-hatchx__egg');
    add(this.head, kicker, eggName);
    this.info = h(doc, 'div', 'dh-hatch__info');
    const rar = h(doc, 'div', 'dh-rar');
    const name = h(doc, 'div', 'dh-hatch__name');
    const abil = h(doc, 'div', 'dh-hatch__ability');
    add(this.info, rar, name, abil);
    add(text, this.head, this.info);
    // A real button for keyboard and screen readers; a tap anywhere does the same.
    this.go = testid(
      button(doc, 'dh-hatchx__go', null, (ev) => {
        ev.stopPropagation();
        this.skip();
      }, kit.unlock),
      'hatch-continue',
    ) as HTMLButtonElement;
    const goLabel = h(doc, 'span');
    this.go.appendChild(goLabel);
    this.live = new Announcer(doc);
    add(this.sheet, stage, meter, text, this.go, this.live.el);
    this.el.appendChild(this.sheet);
    this.el.addEventListener('click', () => {
      if (kit.busy && kit.busy()) return;
      kit.unlock();
      this.skip();
    });
    this.sheet.addEventListener('keydown', (e: Event) => {
      const k = e as KeyboardEvent;
      if (k.target !== this.sheet || (k.code !== 'Enter' && k.code !== 'Space' && k.key !== 'Enter' && k.key !== ' ')) return;
      if (kit.busy && kit.busy()) return;
      k.preventDefault();
      this.skip();
    });
    this.vis = new Vis(this.el);
    this.vis.set(false);
    this.kicker = new TextSlot(kicker);
    this.eggName = new TextSlot(eggName);
    this.name = new TextSlot(name);
    this.rarity = new TextSlot(rar);
    this.ability = new TextSlot(abil);
    this.goText = new TextSlot(goLabel);
    this.goVis = new Vis(this.go);
    this.goVis.set(false);
  }

  get open(): boolean {
    return this.current !== null;
  }

  /** The 3D stage shows the current hatch (false: the 2D sticker). */
  get stagedNow(): boolean {
    return this.current !== null && this.staged;
  }

  /** Build-up step reached (-1 before the first) and whether the pet is revealed (tests, debug). */
  get stepReached(): number {
    return this.stepDone;
  }

  get isRevealed(): boolean {
    return this.revealed;
  }

  get queued(): number {
    return this.queue.length;
  }

  private get cfg(): HatchTiming {
    return this.kit.ctx.balance.showcase.hatch;
  }

  /** 'hatch:start' {kind}: remember which egg is cracking. */
  noteEgg(kind: EggKind): void {
    this.pendingEgg = kind;
  }

  /** 'pet:hatched' {species, rarity}. */
  enqueue(species: number, rarity: number): void {
    this.push({ egg: this.pendingEgg, species, rarity, sticker: false });
  }

  /** 'hatch:preview' (debug): a reveal for any egg, species and rarity; nothing is hatched. */
  preview(kind: EggKind, species: number, rarity: number, sticker: boolean): void {
    this.push({ egg: kind, species, rarity, sticker });
  }

  private push(it: HatchItem): void {
    if (this.current) {
      if (this.queue.length < this.cfg.queueMax) this.queue.push(it);
      return;
    }
    this.start(it);
  }

  /** ui.ts [P4-H ui]: the element focused when the hatch opened (focus goes back there on close). */
  rememberOpener(): void {
    const a = (this.kit.doc as Document & { activeElement?: Element | null }).activeElement;
    this.opener = a && a !== this.kit.doc.body && !this.el.contains(a) ? (a as HTMLElement) : null;
  }

  /** The remembered opener if it is still in the page, once. */
  takeOpener(): HTMLElement | null {
    const o = this.opener;
    this.opener = null;
    if (!o) return null;
    const conn = (o as HTMLElement & { isConnected?: boolean }).isConnected;
    return conn === false ? null : o;
  }

  /** The 3D stage can show this hatch: WebGL drew the last frame and the miner is on the lawn. */
  private canStage(it: HatchItem): boolean {
    if (it.sticker) return false;
    const ctx = this.kit.ctx;
    try {
      if (!ctx.player.atSurface) return false;
      return ctx.render.stats().drawCalls > 0;
    } catch {
      return false;
    }
  }

  private emitStage(phase: GameEvents['hatch:stage']['phase'], step: number): void {
    const it = this.current;
    const ev = this.stageEv;
    ev.phase = phase;
    ev.step = step;
    ev.stage = this.staged;
    if (it) {
      ev.kind = it.egg;
      ev.species = it.species;
      ev.rarity = clampRarity(it.rarity);
    }
    this.kit.ctx.bus.emit('hatch:stage', ev);
  }

  private start(it: HatchItem): void {
    const wasOpen = this.current !== null;
    const wasStaged = wasOpen && this.staged;
    this.current = it;
    this.t = 0;
    this.stepDone = -1;
    this.cracked = false;
    this.revealed = false;
    this.revealT = 0;
    this.staged = this.canStage(it);
    // A queued hatch that cannot be staged after one that was: let the stage go first.
    if (wasStaged && !this.staged) {
      this.staged = true;
      this.emitStage('end', -1);
      this.staged = false;
    }
    const sp = SPECIES[it.species] ?? SPECIES[0];
    const r = clampRarity(it.rarity);
    this.times = buildUpTimes(r, this.cfg);
    const cl = this.sheet.classList;
    cl.toggle('is-stage', this.staged);
    cl.toggle('is-sticker', !this.staged);
    this.el.classList.toggle('is-stage', this.staged);
    cl.remove('is-crack');
    cl.remove('is-reveal');
    cl.remove('is-build');
    for (let k = 0; k < this.pips.length; k++) {
      this.pips[k].classList.remove('is-on');
      this.pips[k].classList.remove('is-top');
    }
    this.sheet.style.setProperty('--rc', 'rgba(255,244,226,.35)');
    this.el.style.setProperty('--hx-dim', dimFor(-1));
    if (!this.staged) {
      this.eggArt.innerHTML = eggIcon(it.egg);
      this.petBox.textContent = '';
      this.petBox.appendChild(petPortrait(this.kit, it.species));
      this.petBox.style.setProperty('--ps', String(0.8 + r * 0.1));
    }
    this.kicker.set(t('hatch.title'));
    this.eggName.set(t('egg.' + it.egg));
    this.head.removeAttribute('aria-hidden');
    // The pet's details wait (hidden from screen readers too) until the reveal.
    this.info.setAttribute('aria-hidden', 'true');
    for (let k = 0; k <= MAX_PET_RARITY; k++) this.rarity.el.classList.remove('dh-r' + k);
    this.rarity.el.classList.add('dh-r' + r);
    this.rarity.set(t('rarity.' + RARITY_KEYS[r]));
    this.name.set(t('pet.' + sp.key));
    this.ability.set(t('ability.' + sp.ability) + ': ' + t('ability.' + sp.ability + '.desc'));
    this.goVis.set(false);
    this.live.clear();
    this.vis.set(true);
    if (!wasOpen) this.onOpen();
    this.emitStage('egg', -1);
  }

  /** The build-up reached step k: light its pip, tint the card's edge, tell the stage. */
  private stepTo(k: number): void {
    this.stepDone = k;
    const prev = k - 1;
    if (prev >= 0) this.pips[prev].classList.remove('is-top');
    this.pips[k].classList.add('is-on');
    this.pips[k].classList.add('is-top');
    this.sheet.classList.add('is-build');
    this.sheet.style.setProperty('--rc', RARITY_CSS[k]);
    this.el.style.setProperty('--hx-dim', dimFor(k));
    this.emitStage('step', k);
  }

  private crack(): void {
    this.cracked = true;
    this.sheet.classList.add('is-crack');
    this.emitStage('crack', this.stepDone);
  }

  private reveal(): void {
    const it = this.current;
    if (this.revealed || !it) return;
    this.revealed = true;
    this.revealT = 0;
    const r = clampRarity(it.rarity);
    // A skip lands on the pet's own rarity at once: every pip up to it lights.
    for (let k = 0; k <= MAX_PET_RARITY; k++) {
      this.pips[k].classList.toggle('is-on', k <= r);
      this.pips[k].classList.toggle('is-top', k === r);
    }
    this.stepDone = r;
    this.sheet.style.setProperty('--rc', RARITY_CSS[r]);
    this.el.style.setProperty('--hx-dim', dimFor(r));
    const cl = this.sheet.classList;
    cl.add('is-crack');
    cl.add('is-reveal');
    this.head.setAttribute('aria-hidden', 'true');
    this.info.removeAttribute('aria-hidden');
    this.goText.set(this.queue.length > 0 ? t('hatch.next') : t('hatch.continue'));
    this.goVis.set(true);
    const sp = SPECIES[it.species] ?? SPECIES[0];
    this.live.say(t('hatch.announce', { pet: t('pet.' + sp.key), rarity: t('rarity.' + RARITY_KEYS[r]), ability: t('ability.' + sp.ability + '.desc') }));
    const ev = this.revealEv;
    ev.species = it.species;
    ev.rarity = r;
    this.kit.ctx.bus.emit('hatch:reveal', ev);
  }

  /** Tap / click / Esc / Enter / Space / the button. */
  skip(): void {
    if (!this.current) return;
    if (!this.revealed) {
      if (this.t >= this.cfg.skipAfterS) this.reveal();
      return;
    }
    if (this.revealT >= this.cfg.continueAfterS) this.finish();
  }

  private finish(): void {
    const nxt = this.queue.shift();
    if (nxt) {
      this.start(nxt);
      return;
    }
    this.emitStage('end', this.stepDone);
    this.current = null;
    this.staged = false;
    this.goVis.set(false);
    this.vis.set(false);
    this.onClose();
  }

  /** Per render frame (real seconds: the simulation is paused meanwhile). */
  update(dt: number): void {
    if (!this.current) return;
    const d = dt > 0 ? dt : 0;
    const c = this.cfg;
    if (!this.revealed) {
      const before = this.t;
      this.t += d;
      if (before < c.skipAfterS && this.t >= c.skipAfterS) {
        this.goText.set(t('hatch.skip'));
        this.goVis.set(true);
      }
      const steps = this.times.steps;
      while (this.stepDone < steps.length - 1 && this.t >= steps[this.stepDone + 1]) this.stepTo(this.stepDone + 1);
      if (!this.cracked && this.t >= this.times.crackAt) this.crack();
      if (this.t >= this.times.revealAt) this.reveal();
    } else {
      this.revealT += d;
      if (this.revealT >= c.autoCloseS) this.finish();
    }
  }
}
