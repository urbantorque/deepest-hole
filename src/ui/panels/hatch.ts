/**
 * Lane D. Hatch moment (SPEC §7): full panel. The egg wobbles, cracks, bursts, and the pet is
 * revealed in a rarity-coloured beam with its ability in one line. Skippable after 1 s (tap or
 * Esc jumps to the reveal; a second tap closes). Hatching itself is ctx.pets.hatch(eggId), called
 * by the Eggs tab; this view plays whatever 'hatch:start' + 'pet:hatched' report (queued).
 */
import { SPECIES } from '../../pets/species';
import { RARITY_KEYS } from '../../core/ids';
import { TextSlot, Vis, add, h, testid } from '../dom';
import { eggIcon, petIcon } from '../icons';
import { t } from '../i18n';
import type { Kit } from '../kit';

interface HatchItem {
  egg: string;
  species: number;
  rarity: number;
}

const CRACK_AT = 1.1;
const REVEAL_AT = 1.75;
const SKIP_AFTER = 1;
const AUTO_CLOSE_AFTER_REVEAL = 7;

const RARITY_CSS = ['#b8bcc4', '#5fd35f', '#4a9dff', '#b45cff', '#ff9a2e'];

export class HatchOverlay {
  readonly el: HTMLElement;
  private readonly sheet: HTMLElement;
  private readonly vis: Vis;
  private readonly eggBox: HTMLElement;
  private readonly petBox: HTMLElement;
  private readonly name: TextSlot;
  private readonly rarity: TextSlot;
  private readonly ability: TextSlot;
  private readonly tap: TextSlot;
  private readonly queue: HatchItem[] = [];
  private current: HatchItem | null = null;
  private t = 0;
  private revealed = false;
  private revealT = 0;
  private pendingEgg = 'dirt';

  constructor(
    private readonly kit: Kit,
    private readonly onOpen: () => void,
    private readonly onClose: () => void,
  ) {
    const doc = kit.doc;
    this.el = h(doc, 'div', 'dh-modal dh-off');
    this.sheet = testid(h(doc, 'div', 'dh-sheet dh-hatch'), 'hatch-panel');
    this.sheet.setAttribute('role', 'dialog');
    this.sheet.setAttribute('aria-modal', 'true');
    this.sheet.setAttribute('aria-label', t('hatch.title'));
    const stage = h(doc, 'div', 'dh-hatch__stage');
    const beam = h(doc, 'div', 'dh-hatch__beam');
    this.eggBox = h(doc, 'div', 'dh-hatch__egg');
    const crack = h(doc, 'div', 'dh-hatch__crack');
    crack.innerHTML =
      '<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg"><path d="M9 15 L12 18 L15 14 L18 19 L21 15 L24 17" fill="none" stroke="#1b120c" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    this.eggBox.appendChild(crack);
    this.petBox = h(doc, 'div', 'dh-hatch__pet');
    add(stage, beam, this.eggBox, this.petBox);
    const info = h(doc, 'div', 'dh-hatch__info');
    const rar = h(doc, 'div', 'dh-rar');
    const name = h(doc, 'div', 'dh-hatch__name');
    const abil = h(doc, 'div', 'dh-hatch__ability');
    add(info, rar, name, abil);
    const tap = h(doc, 'div', 'dh-hatch__tap');
    add(this.sheet, stage, info, tap);
    this.el.appendChild(this.sheet);
    this.el.addEventListener('click', () => {
      kit.unlock();
      this.skip();
    });
    this.vis = new Vis(this.el);
    this.vis.set(false);
    this.name = new TextSlot(name);
    this.rarity = new TextSlot(rar);
    this.ability = new TextSlot(abil);
    this.tap = new TextSlot(tap);
  }

  get open(): boolean {
    return this.current !== null;
  }

  /** 'hatch:start' {kind}: remember which egg is cracking. */
  noteEgg(kind: string): void {
    this.pendingEgg = kind;
  }

  /** 'pet:hatched' {species, rarity}. */
  enqueue(species: number, rarity: number): void {
    const it: HatchItem = { egg: this.pendingEgg, species, rarity };
    if (this.current) {
      if (this.queue.length < 8) this.queue.push(it);
      return;
    }
    this.start(it);
  }

  private start(it: HatchItem): void {
    const wasOpen = this.current !== null;
    this.current = it;
    this.t = 0;
    this.revealed = false;
    this.revealT = 0;
    const sp = SPECIES[it.species] ?? SPECIES[0];
    const r = Math.max(0, Math.min(4, it.rarity | 0));
    // egg art (keep the crack overlay as the last child)
    const crack = this.eggBox.lastChild;
    this.eggBox.innerHTML = '<span class="dh-ico">' + eggIcon(it.egg) + '</span>';
    if (crack) this.eggBox.appendChild(crack);
    this.petBox.innerHTML = '<span class="dh-ico">' + petIcon(sp.shape, sp.color) + '</span>';
    this.petBox.style.setProperty('--ps', String(0.8 + r * 0.1));
    this.sheet.style.setProperty('--rc', RARITY_CSS[r]);
    this.sheet.classList.remove('is-crack');
    this.sheet.classList.remove('is-reveal');
    for (let k = 0; k < 5; k++) this.rarity.el.classList.remove('dh-r' + k);
    this.rarity.el.classList.add('dh-r' + r);
    this.rarity.set(t('rarity.' + RARITY_KEYS[r]));
    this.name.set(t('pet.' + sp.key));
    this.ability.set(t('ability.' + sp.ability) + ': ' + t('ability.' + sp.ability + '.desc'));
    this.tap.set('');
    this.vis.set(true);
    if (!wasOpen) this.onOpen();
  }

  private reveal(): void {
    if (this.revealed) return;
    this.revealed = true;
    this.revealT = 0;
    this.sheet.classList.add('is-crack');
    this.sheet.classList.add('is-reveal');
    this.tap.set(t('hatch.tapClose'));
  }

  /** Tap / Esc. */
  skip(): void {
    if (!this.current) return;
    if (!this.revealed) {
      if (this.t >= SKIP_AFTER) this.reveal();
      return;
    }
    if (this.revealT >= 0.45) this.finish();
  }

  private finish(): void {
    const nxt = this.queue.shift();
    if (nxt) {
      this.start(nxt);
      return;
    }
    this.current = null;
    this.vis.set(false);
    this.onClose();
  }

  update(dt: number): void {
    if (!this.current) return;
    const d = dt > 0 ? dt : 0;
    if (!this.revealed) {
      const before = this.t;
      this.t += d;
      if (before < SKIP_AFTER && this.t >= SKIP_AFTER) this.tap.set(t('hatch.tapSkip'));
      if (before < CRACK_AT && this.t >= CRACK_AT) this.sheet.classList.add('is-crack');
      if (this.t >= REVEAL_AT) this.reveal();
    } else {
      this.revealT += d;
      if (this.revealT >= AUTO_CLOSE_AFTER_REVEAL) this.finish();
    }
  }
}
