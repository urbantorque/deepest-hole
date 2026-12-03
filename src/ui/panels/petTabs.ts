/**
 * Lane D. Hub tabs: Eggs and Pets (SPEC §7).
 *  - Eggs: the egg pedestal (Dirt always; Stone 75 m; Crystal 375 m; Void 1,000 m) with
 *    "Buy + hatch" (pets.buyEgg then pets.hatch on the new egg), and the eggs you own (incl.
 *    Fossil Eggs dug from the rock) with Hatch buttons. The hatch overlay plays from the events.
 *  - Pets: equip slots (tap a filled slot to unequip) and every pet you own with its ability in
 *    one line, Equip / Unequip.
 * Roadmap Phase 3 (lane P):
 *  - Eggs: while state.eggTokens > 0 the tab shows the token count and every unlocked egg offers
 *    "Use a token" (pets.buyEggWithToken, then hatch like a purchase; no coins, same price after).
 *  - Pets: merge stars on pet cards and slots; a pet with two identical partners (same species,
 *    rarity and stars, pets.mergePartners) offers Merge, which opens an inline confirm on its card
 *    that names what is used up (and whether an equip slot empties) before pets.merge runs.
 * Lists rebuild only when their contents change (signature check), never per frame.
 * Roadmap Phase 4 (lane S): the egg pedestal comes first while no egg waits to hatch (the egg
 * you can afford is on screen in the short sheet at 800x450); eggs waiting come first otherwise.
 * Pets show as portraits (ui/portrait.ts petPortrait; lane H renders
 * them from the 3D models), rebuilt once more when 'portraits:ready' says the renders exist.
 */
import type { EggKind } from '../../core/ids';
import { SPECIES } from '../../pets/species';
import { RARITY_KEYS } from '../../core/ids';
import { TextSlot, Vis, add, button, clear, h, icon, testid } from '../dom';
import { ICON_STAR, eggIcon } from '../icons';
import { t } from '../i18n';
import { groupInt } from '../logic/core';
import type { Kit } from '../kit';
import type { HubTab } from '../hub';
import { petPortrait } from '../portrait';
import { CostButton } from './shopTabs';

const SHOP_EGGS: readonly Exclude<EggKind, 'fossil'>[] = ['dirt', 'stone', 'crystal', 'void'];

function speciesList(egg: string): string {
  let s = '';
  for (const sp of SPECIES) if (sp.egg === egg) s += (s ? ', ' : '') + t('pet.' + sp.key);
  return s;
}

/** Roadmap Phase 3: a row of star icons for a merged pet (decorative; the label carries the count). */
function starRow(doc: Document, n: number, cls: string): HTMLElement {
  const el = h(doc, 'span', cls);
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', t('pets.stars', { n }));
  for (let i = 0; i < n; i++) el.appendChild(icon(doc, ICON_STAR));
  return el;
}

export class EggsTab implements HubTab {
  readonly root: HTMLElement;
  private readonly shop: { kind: Exclude<EggKind, 'fossil'>; btn: CostButton; token: Vis }[] = [];
  private readonly owned: HTMLElement;
  private readonly ownedHead: TextSlot;
  /** The "eggs waiting" section (placed after the pedestal while it is empty). */
  private readonly ownedSec: HTMLElement;
  private sig = '';
  /** Roadmap Phase 3: the egg token line (shown while you hold tokens). */
  private readonly tokensVis: Vis;
  private readonly tokensTxt: TextSlot;

  constructor(private readonly kit: Kit) {
    const doc = kit.doc;
    this.root = h(doc, 'div', 'dh-eggs');
    const s1 = h(doc, 'div', 'dh-section');
    s1.appendChild(h(doc, 'div', 'dh-h2', t('eggs.shop')));
    const tokens = h(doc, 'div', 'dh-tokens');
    const tokensTxt = h(doc, 'span', 'dh-tokens__n');
    add(tokens, icon(doc, eggIcon('crystal')), tokensTxt, h(doc, 'span', 'dh-tokens__hint', t('eggs.tokens.hint')));
    this.tokensVis = new Vis(tokens);
    this.tokensTxt = new TextSlot(tokensTxt);
    this.tokensVis.set(false);
    s1.appendChild(tokens);
    const grid = h(doc, 'div', 'dh-grid');
    for (const kind of SHOP_EGGS) {
      const tile = h(doc, 'div', 'dh-tile');
      const ic = h(doc, 'div', 'dh-tile__icon');
      ic.appendChild(icon(doc, eggIcon(kind)));
      const name = h(doc, 'div', 'dh-tile__name', t('egg.' + kind));
      const desc = h(doc, 'div', 'dh-tile__desc', t('eggs.holds', { list: speciesList(kind) }));
      const btn = new CostButton(kit, 'shop-buy-egg-' + kind, () => this.buy(kind));
      btn.setName(t('egg.' + kind));
      const tokenBtn = button(doc, 'dh-btn--dark dh-tokenbtn', t('eggs.token.use'), () => this.buyToken(kind), kit.unlock);
      testid(tokenBtn, 'shop-token-egg-' + kind);
      tokenBtn.setAttribute('aria-label', t('eggs.token.aria', { name: t('egg.' + kind) }));
      const acts = h(doc, 'div', 'dh-acts');
      add(acts, btn.btn, tokenBtn);
      add(tile, ic, name, acts, desc);
      grid.appendChild(tile);
      const token = new Vis(tokenBtn);
      token.set(false);
      this.shop.push({ kind, btn, token });
    }
    s1.appendChild(grid);
    const s2 = h(doc, 'div', 'dh-section');
    const head = h(doc, 'div', 'dh-h2');
    this.owned = h(doc, 'div', 'dh-grid');
    add(s2, head, this.owned);
    add(this.root, s2, s1);
    this.ownedSec = s2;
    this.ownedHead = new TextSlot(head);
  }

  private buy(kind: Exclude<EggKind, 'fossil'>): void {
    const ctx = this.kit.ctx;
    if (!ctx.pets.eggUnlocked(kind)) return;
    if (!ctx.pets.buyEgg(kind)) {
      this.kit.toast('toast.notEnoughCoins', undefined, 'warn');
      return;
    }
    this.hatchNewest(kind);
  }

  /** Roadmap Phase 3: spend an egg token on this egg, then hatch it like a purchase. */
  private buyToken(kind: Exclude<EggKind, 'fossil'>): void {
    const ctx = this.kit.ctx;
    if (!ctx.pets.buyEggWithToken(kind)) return;
    this.hatchNewest(kind);
  }

  private hatchNewest(kind: Exclude<EggKind, 'fossil'>): void {
    const ctx = this.kit.ctx;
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
    const tokens = Math.max(0, Math.floor(ctx.state.eggTokens || 0));
    this.tokensVis.set(tokens > 0);
    if (tokens > 0) this.tokensTxt.set(t('eggs.tokens', { n: groupInt(tokens) }));
    for (const s of this.shop) {
      const unlocked = ctx.pets.eggUnlocked(s.kind);
      const price = ctx.pets.eggPrice(s.kind);
      // The locked label is only formatted while locked (no string built per tick for open eggs).
      const locked = unlocked ? '' : t('eggs.locked', { depth: groupInt(ctx.balance.pets.eggs[s.kind].unlockDepth) });
      s.btn.set(unlocked ? 'buy' : 'locked', price, coins >= price, locked);
      s.token.set(unlocked && tokens > 0);
    }
    const eggs = ctx.state.eggs;
    const sig = eggs.length + ':' + (eggs.length ? eggs[eggs.length - 1].id : 0);
    if (sig !== this.sig) {
      this.sig = sig;
      this.ownedHead.set(t('eggs.owned') + (eggs.length ? ' (' + eggs.length + ')' : ''));
      this.ownedSec.style.setProperty('order', eggs.length > 0 ? '0' : '1');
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
  /** Roadmap Phase 3: the pet whose merge confirm is open (-1 = none), and focus it once built. */
  private asking = -1;
  private focusAsk = false;
  /** After "Keep them", keyboard focus goes back to that pet's Merge button (-1 = none). */
  private focusMerge = -1;
  /** After a merge: the kept pet, whose main button takes focus once the list is rebuilt. */
  private focusPet = -1;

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
    // The rendered portraits arrived: the next refresh rebuilds the list with them.
    kit.ctx.bus.on('portraits:ready', () => {
      this.sig = '';
    });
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

  /** Roadmap Phase 3: open (or close, -1) the merge confirm on a pet's card. */
  private ask(petId: number): void {
    if (petId < 0 && this.asking >= 0) this.focusMerge = this.asking;
    this.asking = petId;
    this.focusAsk = petId >= 0;
    this.sig = '';
    this.refresh();
  }

  private merge(petId: number): void {
    const ctx = this.kit.ctx;
    this.asking = -1;
    const pet = ctx.pets.merge(petId);
    // The confirm that had focus is rebuilt away: hand focus to the kept pet's card.
    this.focusPet = pet ? pet.id : -1;
    if (pet) {
      const sp = SPECIES[pet.species] ?? SPECIES[0];
      const pct = Math.round(ctx.balance.pets.starBonus * pet.stars * 100);
      this.kit.toast('toast.merged', { name: t('pet.' + sp.key), stars: t('pets.stars', { n: pet.stars }), pct }, 'epic');
    }
    this.sig = '';
    this.refresh();
  }

  /** Would merging into petId empty an equip slot? (The kept pet keeps or inherits one.) */
  private mergeEmptiesSlot(petId: number, partners: readonly number[]): boolean {
    const eq = this.kit.ctx.state.equipped;
    const need = Math.max(1, this.kit.ctx.balance.p2.merge.partners | 0);
    let equippedUsed = 0;
    for (let k = 0; k < partners.length && k < need; k++) if (eq.indexOf(partners[k]) >= 0) equippedUsed++;
    return eq.indexOf(petId) >= 0 ? equippedUsed > 0 : equippedUsed > 1;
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
        el.appendChild(petPortrait(this.kit, pet.species));
        const stars = pet.stars | 0;
        if (stars > 0) el.appendChild(starRow(doc, stars, 'dh-stars dh-slot__stars'));
        el.setAttribute('aria-label', t('pets.unequip') + ': ' + t('pet.' + sp.key) + (stars > 0 ? ', ' + t('pets.stars', { n: stars }) : ''));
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
    let focusEl: HTMLButtonElement | null = null;
    for (let k = st.pets.length - 1; k >= 0; k--) {
      const pet = st.pets[k];
      const sp = SPECIES[pet.species] ?? SPECIES[0];
      const r = Math.max(0, Math.min(4, pet.rarity));
      const stars = pet.stars | 0;
      const tile = h(doc, 'div', 'dh-tile dh-pet dh-r' + r);
      const ic = h(doc, 'div', 'dh-tile__icon dh-tile__pic');
      ic.appendChild(petPortrait(this.kit, pet.species));
      const name = h(doc, 'div', 'dh-tile__name', t('pet.' + sp.key));
      if (stars > 0) name.appendChild(starRow(doc, stars, 'dh-stars'));
      name.appendChild(h(doc, 'small', 'dh-rar', t('rarity.' + RARITY_KEYS[r])));
      const desc = h(doc, 'div', 'dh-tile__desc', t('ability.' + sp.ability) + ': ' + t('ability.' + sp.ability + '.desc'));
      const on = st.equipped.indexOf(pet.id) >= 0;
      if (on) tile.classList.add('is-owned');
      const id = pet.id;
      const btn = button(doc, on ? 'dh-btn--dark' : 'dh-btn--primary', on ? t('pets.unequip') : t('pets.equip'), () => (on ? this.unequipPet(id) : this.equip(id)), this.kit.unlock);
      const acts = h(doc, 'div', 'dh-acts');
      acts.appendChild(btn);
      if (this.focusPet === id) focusEl = btn;
      // Roadmap Phase 3: merge three of a kind (this pet is the one kept).
      const partners = ctx.pets.mergePartners(id);
      const canMerge = partners.length >= Math.max(1, ctx.balance.p2.merge.partners | 0);
      const rarityName = t('rarity.' + RARITY_KEYS[r]);
      const petName = t('pet.' + sp.key);
      const nextStars = t('pets.stars', { n: stars + 1 });
      if (canMerge) {
        const mb = button(doc, 'dh-btn--primary dh-mergebtn', t('pets.merge'), () => this.ask(this.asking === id ? -1 : id), this.kit.unlock);
        testid(mb, 'pet-merge-' + id);
        mb.setAttribute('aria-label', t('pets.merge.aria', { rarity: rarityName, name: petName, stars: nextStars }));
        mb.setAttribute('aria-expanded', this.asking === id ? 'true' : 'false');
        acts.appendChild(mb);
        if (this.focusMerge === id) focusEl = mb;
      }
      add(tile, ic, name, acts, desc);
      if (canMerge && this.asking === id) {
        tile.classList.add('is-asking');
        const askEl = h(doc, 'div', 'dh-mergeask');
        askEl.setAttribute('role', 'group');
        const key = this.mergeEmptiesSlot(id, partners) ? 'pets.merge.ask.slot' : 'pets.merge.ask';
        const q = h(doc, 'p', 'dh-mergeask__q', t(key, { rarity: rarityName, name: petName, stars: nextStars }));
        const qid = 'dh-mergeask-' + id;
        q.setAttribute('id', qid);
        askEl.setAttribute('aria-labelledby', qid);
        const go = button(doc, 'dh-btn--primary', t('pets.merge.go'), () => this.merge(id), this.kit.unlock);
        testid(go, 'pet-merge-confirm');
        const no = button(doc, 'dh-btn--dark', t('pets.merge.cancel'), () => this.ask(-1), this.kit.unlock);
        testid(no, 'pet-merge-cancel');
        const row = h(doc, 'div', 'dh-mergeask__btns');
        add(row, go, no);
        add(askEl, q, row);
        tile.appendChild(askEl);
        // Focus lands on the safe choice: a stray Space or Enter must not confirm a merge.
        if (this.focusAsk) focusEl = no;
      }
      this.list.appendChild(tile);
    }
    if (this.asking >= 0 && !focusEl && !st.pets.some((p) => p.id === this.asking)) this.asking = -1;
    // Keyboard users land on the confirm (it replaced the button they pressed).
    if (focusEl && typeof focusEl.focus === 'function') focusEl.focus();
    this.focusAsk = false;
    this.focusMerge = -1;
    this.focusPet = -1;
  }

  refresh(): void {
    const st = this.kit.ctx.state;
    let stars = 0;
    for (let i = 0; i < st.pets.length; i++) stars += st.pets[i].stars | 0;
    const sig = st.pets.length + ':' + stars + ':' + st.equipped.join(',') + ':' + this.asking;
    if (sig === this.sig) return;
    this.sig = sig;
    this.rebuild();
  }
}
