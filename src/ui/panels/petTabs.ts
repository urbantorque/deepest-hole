/**
 * Lane D. Hub tabs: Eggs and Pets (SPEC §7).
 *  - Eggs: the egg pedestal (Dirt always; Stone 75 m; Crystal 375 m; Void 1,000 m) with
 *    "Buy + hatch" (pets.buyEgg then pets.hatch on the new egg), and the eggs you own (incl.
 *    Fossil Eggs dug from the rock) with Hatch buttons. The hatch overlay plays from the events.
 *  - Pets: equip slots (tap a filled slot to unequip) and every pet you own with its ability in
 *    one line, Equip / Unequip.
 * Lists rebuild only when their contents change (signature check), never per frame.
 */
import type { EggKind } from '../../core/ids';
import { SPECIES } from '../../pets/species';
import { RARITY_KEYS } from '../../core/ids';
import { TextSlot, Vis, add, button, clear, h, icon } from '../dom';
import { eggIcon, petIcon } from '../icons';
import { t } from '../i18n';
import { groupInt } from '../logic/core';
import type { Kit } from '../kit';
import type { HubTab } from '../hub';
import { CostButton } from './shopTabs';

const SHOP_EGGS: readonly Exclude<EggKind, 'fossil'>[] = ['dirt', 'stone', 'crystal', 'void'];

function speciesList(egg: string): string {
  let s = '';
  for (const sp of SPECIES) if (sp.egg === egg) s += (s ? ', ' : '') + t('pet.' + sp.key);
  return s;
}

export class EggsTab implements HubTab {
  readonly root: HTMLElement;
  private readonly shop: { kind: Exclude<EggKind, 'fossil'>; btn: CostButton }[] = [];
  private readonly owned: HTMLElement;
  private readonly ownedHead: TextSlot;
  private sig = '';

  constructor(private readonly kit: Kit) {
    const doc = kit.doc;
    this.root = h(doc, 'div');
    const s1 = h(doc, 'div', 'dh-section');
    s1.appendChild(h(doc, 'div', 'dh-h2', t('eggs.shop')));
    const grid = h(doc, 'div', 'dh-grid');
    for (const kind of SHOP_EGGS) {
      const tile = h(doc, 'div', 'dh-tile');
      const ic = h(doc, 'div', 'dh-tile__icon');
      ic.appendChild(icon(doc, eggIcon(kind)));
      const name = h(doc, 'div', 'dh-tile__name', t('egg.' + kind));
      const desc = h(doc, 'div', 'dh-tile__desc', t('eggs.holds', { list: speciesList(kind) }));
      const btn = new CostButton(kit, 'shop-buy-egg-' + kind, () => this.buy(kind));
      btn.setName(t('egg.' + kind));
      add(tile, ic, name, btn.btn, desc);
      grid.appendChild(tile);
      this.shop.push({ kind, btn });
    }
    s1.appendChild(grid);
    const s2 = h(doc, 'div', 'dh-section');
    const head = h(doc, 'div', 'dh-h2');
    this.owned = h(doc, 'div', 'dh-grid');
    add(s2, head, this.owned);
    add(this.root, s2, s1);
    this.ownedHead = new TextSlot(head);
  }

  private buy(kind: Exclude<EggKind, 'fossil'>): void {
    const ctx = this.kit.ctx;
    if (!ctx.pets.eggUnlocked(kind)) return;
    if (!ctx.pets.buyEgg(kind)) {
      this.kit.toast('toast.notEnoughCoins', undefined, 'warn');
      return;
    }
    const eggs = ctx.state.eggs;
    for (let i = eggs.length - 1; i >= 0; i--)
      if (eggs[i].kind === kind) {
        ctx.pets.hatch(eggs[i].id);
        break;
      }
    this.refresh();
  }

  private hatch(eggId: number): void {
    this.kit.ctx.pets.hatch(eggId);
    this.refresh();
  }

  private rebuildOwned(): void {
    const doc = this.kit.doc;
    const eggs = this.kit.ctx.state.eggs;
    clear(this.owned);
    if (eggs.length === 0) {
      this.owned.appendChild(h(doc, 'div', 'dh-empty', t('eggs.none')));
      return;
    }
    for (const egg of eggs) {
      const tile = h(doc, 'div', 'dh-tile');
      const ic = h(doc, 'div', 'dh-tile__icon');
      ic.appendChild(icon(doc, eggIcon(egg.kind)));
      const name = h(doc, 'div', 'dh-tile__name', t('egg.' + egg.kind));
      const desc = h(doc, 'div', 'dh-tile__desc', egg.kind === 'fossil' ? t('eggs.fossil.desc') : t('eggs.holds', { list: speciesList(egg.kind) }));
      const id = egg.id;
      const btn = button(doc, 'dh-btn--primary', t('eggs.hatch'), () => this.hatch(id), this.kit.unlock);
      add(tile, ic, name, btn, desc);
      this.owned.appendChild(tile);
    }
  }

  refresh(): void {
    const ctx = this.kit.ctx;
    const coins = ctx.state.coins;
    for (const s of this.shop) {
      const unlocked = ctx.pets.eggUnlocked(s.kind);
      const price = ctx.pets.eggPrice(s.kind);
      // The locked label is only formatted while locked (no string built per tick for open eggs).
      const locked = unlocked ? '' : t('eggs.locked', { depth: groupInt(ctx.balance.pets.eggs[s.kind].unlockDepth) });
      s.btn.set(unlocked ? 'buy' : 'locked', price, coins >= price, locked);
    }
    const eggs = ctx.state.eggs;
    const sig = eggs.length + ':' + (eggs.length ? eggs[eggs.length - 1].id : 0);
    if (sig !== this.sig) {
      this.sig = sig;
      this.ownedHead.set(t('eggs.owned') + (eggs.length ? ' (' + eggs.length + ')' : ''));
      this.rebuildOwned();
    }
  }
}

// ---------------------------------------------------------------------------------------------

export class PetsTab implements HubTab {
  readonly root: HTMLElement;
  private readonly slots: HTMLElement;
  private readonly slotsHead: TextSlot;
  private readonly list: HTMLElement;
  private readonly listHead: TextSlot;
  private readonly emptyVis: Vis;
  private sig = '';

  constructor(private readonly kit: Kit) {
    const doc = kit.doc;
    this.root = h(doc, 'div');
    const head1 = h(doc, 'div', 'dh-h2');
    this.slots = h(doc, 'div', 'dh-slots');
    const head2 = h(doc, 'div', 'dh-h2');
    const empty = h(doc, 'div', 'dh-empty', t('pets.none'));
    this.list = h(doc, 'div', 'dh-grid');
    add(this.root, head1, this.slots, head2, empty, this.list);
    this.slotsHead = new TextSlot(head1);
    this.listHead = new TextSlot(head2);
    this.emptyVis = new Vis(empty);
  }

  private equip(petId: number): void {
    const ctx = this.kit.ctx;
    const st = ctx.state;
    let slot = st.equipped.indexOf(-1);
    if (slot < 0) {
      // all full: replace the lowest-rarity pet (ties: the last slot)
      let worst = 99;
      for (let i = 0; i < st.equipped.length; i++) {
        const p = st.pets.find((q) => q.id === st.equipped[i]);
        const r = p ? p.rarity : -1;
        if (r <= worst) {
          worst = r;
          slot = i;
        }
      }
    }
    if (slot >= 0) ctx.pets.equip(petId, slot);
    this.refresh();
  }

  private unequipPet(petId: number): void {
    const ctx = this.kit.ctx;
    const i = ctx.state.equipped.indexOf(petId);
    if (i >= 0) ctx.pets.unequip(i);
    this.refresh();
  }

  private rebuild(): void {
    const doc = this.kit.doc;
    const ctx = this.kit.ctx;
    const st = ctx.state;
    clear(this.slots);
    let used = 0;
    for (let i = 0; i < st.equipped.length; i++) {
      const id = st.equipped[i];
      const pet = id >= 0 ? st.pets.find((p) => p.id === id) : undefined;
      const el = doc.createElement('button');
      el.type = 'button';
      el.className = 'dh-slot' + (pet ? ' is-filled dh-r' + pet.rarity : '');
      el.appendChild(h(doc, 'span', 'dh-slot__n', String(i + 1)));
      if (pet) {
        used++;
        const sp = SPECIES[pet.species] ?? SPECIES[0];
        el.appendChild(icon(doc, petIcon(sp.shape, sp.color)));
        el.setAttribute('aria-label', t('pets.unequip') + ': ' + t('pet.' + sp.key));
        el.addEventListener('click', () => {
          this.kit.unlock();
          ctx.pets.unequip(i);
          this.refresh();
        });
      } else {
        el.setAttribute('aria-label', t('pets.empty'));
        el.appendChild(h(doc, 'span', 'dh-sub', t('pets.empty')));
      }
      this.slots.appendChild(el);
    }
    this.slotsHead.set(t('pets.slots', { n: used, max: st.equipped.length }));
    this.listHead.set(t('pets.yours', { n: st.pets.length }));
    this.emptyVis.set(st.pets.length === 0);
    clear(this.list);
    for (let k = st.pets.length - 1; k >= 0; k--) {
      const pet = st.pets[k];
      const sp = SPECIES[pet.species] ?? SPECIES[0];
      const r = Math.max(0, Math.min(4, pet.rarity));
      const tile = h(doc, 'div', 'dh-tile dh-pet dh-r' + r);
      const ic = h(doc, 'div', 'dh-tile__icon');
      ic.appendChild(icon(doc, petIcon(sp.shape, sp.color)));
      const name = h(doc, 'div', 'dh-tile__name', t('pet.' + sp.key));
      name.appendChild(h(doc, 'small', 'dh-rar', t('rarity.' + RARITY_KEYS[r])));
      const desc = h(doc, 'div', 'dh-tile__desc', t('ability.' + sp.ability) + ': ' + t('ability.' + sp.ability + '.desc'));
      const on = st.equipped.indexOf(pet.id) >= 0;
      if (on) tile.classList.add('is-owned');
      const id = pet.id;
      const btn = button(doc, on ? 'dh-btn--dark' : 'dh-btn--primary', on ? t('pets.unequip') : t('pets.equip'), () => (on ? this.unequipPet(id) : this.equip(id)), this.kit.unlock);
      add(tile, ic, name, btn, desc);
      this.list.appendChild(tile);
    }
  }

  refresh(): void {
    const st = this.kit.ctx.state;
    const sig = st.pets.length + ':' + st.equipped.join(',');
    if (sig === this.sig) return;
    this.sig = sig;
    this.rebuild();
  }
}
