/**
 * Lane D. Hub tab: the Museum (SPEC §10.4). Finds Journal (silhouettes for unfound items, each
 * entry tagged journal-entry-<findKey> with data-found), fossil sets, Buried Rooms, Hole
 * Certificates, and the total collection % from ctx.museum.collectionPercent().
 * Built once; refresh only touches entries when the collection signature changes.
 *
 * Roadmap Phase 3 (lane O): two shelves after the certificates. The Inspector's stamp book: one
 * stamp per Work Order design (src/orders/defs.ts), inked red once that design was claimed
 * (state.stamps), blank otherwise, with a count. The keepsake shelf: state.keepsakes from the
 * Gerald finale (lane G writes keepsake.<i>.name / .desc; "???" while a string is missing or the
 * keepsake is not earned). Neither counts towards collectionPercent().
 *
 * Roadmap Phase 4 (lane S): Journal entries show each find as its portrait (ui/portrait.ts
 * findPortrait; lane H renders them from the find models), swapped in once on 'portraits:ready'.
 */
import { FINDS } from '../../content/finds';
import { KEEPSAKE_COUNT } from '../../core/state';
import { ORDER_DEFS, ORDER_STAMP } from '../../orders/defs';
import { FOSSIL_SETS } from '../../content/fossils';
import { ROOM_DEFS } from '../../content/rooms';
import { Flag, NumSlot, TextSlot, VarSlot, add, clear, h, icon, testid } from '../dom';
import { ICON_BONE, ICON_CERT, ICON_LOCK, ICON_NOTE, ICON_STAR } from '../icons';
import { has, t } from '../i18n';
import { groupInt } from '../logic/core';
import { tf, type Kit } from '../kit';
import { findPortrait } from '../portrait';
import type { HubTab } from '../hub';

interface Entry {
  id: number;
  el: HTMLElement;
  /** Holds the find's portrait (replaced when the rendered portraits arrive). */
  pic: HTMLElement;
  name: TextSlot;
  unfound: Flag;
  found: boolean | null;
}

export class MuseumTab implements HubTab {
  readonly root: HTMLElement;
  private readonly pct: NumSlot;
  private readonly bar: VarSlot;
  private readonly findsHead: TextSlot;
  private readonly entries: Entry[] = [];
  private readonly detail: TextSlot;
  private selected = -1;
  private readonly fossils: { set: number; el: HTMLElement; done: Flag; pieces: { name: TextSlot; have: Flag }[] }[] = [];
  private readonly rooms: { idx: number; name: TextSlot; note: TextSlot; known: Flag }[] = [];
  private readonly certs: { depth: number; name: TextSlot; have: Flag }[] = [];
  /** Roadmap Phase 3 (lane O): the stamp book and the keepsake shelf. */
  private readonly stamps: { def: number; el: HTMLElement; name: TextSlot; inked: Flag }[] = [];
  private readonly stampCount: TextSlot;
  private readonly stampHint: Flag;
  private readonly keeps: { idx: number; name: TextSlot; desc: TextSlot; have: Flag }[] = [];
  private readonly keepCount: TextSlot;
  private sig = '';

  constructor(private readonly kit: Kit) {
    const doc = kit.doc;
    this.root = h(doc, 'div');

    const prog = h(doc, 'div', 'dh-progress');
    const pctEl = h(doc, 'span', 'dh-num');
    const bar = h(doc, 'div', 'dh-progress__bar');
    bar.appendChild(h(doc, 'i'));
    add(prog, pctEl, bar);
    this.pct = new NumSlot(pctEl, (n) => t('museum.collection', { pct: n }));
    this.bar = new VarSlot(bar, '--p');

    const fHead = h(doc, 'div', 'dh-h2');
    this.findsHead = new TextSlot(fHead);
    const journal = h(doc, 'div', 'dh-journal');
    for (let i = 0; i < FINDS.length; i++) {
      const def = FINDS[i];
      const el = doc.createElement('button');
      el.type = 'button';
      el.className = 'dh-jentry';
      testid(el, 'journal-entry-' + def.key);
      el.setAttribute('data-found', 'false');
      el.setAttribute('aria-pressed', 'false');
      const pic = h(doc, 'span', 'dh-jentry__pic');
      pic.setAttribute('aria-hidden', 'true');
      pic.appendChild(findPortrait(kit, i));
      el.appendChild(pic);
      const nm = h(doc, 'span', 'dh-jentry__name');
      el.appendChild(nm);
      const id = i;
      el.addEventListener('click', (ev: Event) => {
        kit.unlock();
        this.pick(id);
        if ((ev as MouseEvent).detail > 0 && typeof el.blur === 'function') el.blur();
      });
      journal.appendChild(el);
      this.entries.push({ id: i, el, pic, name: new TextSlot(nm), unfound: new Flag(el, 'is-unfound'), found: null });
    }
    const detail = h(doc, 'div', 'dh-jdetail', t('museum.pick'));
    this.detail = new TextSlot(detail);

    const fsHead = h(doc, 'div', 'dh-h2', t('museum.fossils'));
    fsHead.style.setProperty('margin-top', '.8em');
    const fgrid = h(doc, 'div', 'dh-fossils');
    for (let s = 0; s < FOSSIL_SETS.length; s++) {
      const def = FOSSIL_SETS[s];
      const el = h(doc, 'div', 'dh-fset');
      const name = h(doc, 'div', 'dh-fset__name', tf('fossil.' + def.key + '.name', 'card.fossil.fallbackName'));
      const pcs = h(doc, 'div', 'dh-fset__pieces');
      const pieces: { name: TextSlot; have: Flag }[] = [];
      for (let p = 0; p < def.pieces.length; p++) {
        const chip = h(doc, 'span', 'dh-fpiece');
        chip.appendChild(icon(doc, ICON_BONE));
        const nm = h(doc, 'span');
        chip.appendChild(nm);
        pcs.appendChild(chip);
        pieces.push({ name: new TextSlot(nm), have: new Flag(chip, 'is-have') });
      }
      add(el, name, pcs);
      fgrid.appendChild(el);
      this.fossils.push({ set: s, el, done: new Flag(el, 'is-done'), pieces });
    }

    const rHead = h(doc, 'div', 'dh-h2', t('museum.rooms'));
    rHead.style.setProperty('margin-top', '.8em');
    const rgrid = h(doc, 'div', 'dh-grid');
    for (let r = 0; r < ROOM_DEFS.length; r++) {
      const def = ROOM_DEFS[r];
      if (!def.p1 && !def.enabled) continue;
      const tile = h(doc, 'div', 'dh-tile');
      const ic = h(doc, 'div', 'dh-tile__icon');
      ic.appendChild(icon(doc, ICON_NOTE));
      const name = h(doc, 'div', 'dh-tile__name');
      const note = h(doc, 'div', 'dh-tile__desc');
      add(tile, ic, name, note);
      rgrid.appendChild(tile);
      this.rooms.push({ idx: r, name: new TextSlot(name), note: new TextSlot(note), known: new Flag(tile, 'is-owned') });
    }

    const cHead = h(doc, 'div', 'dh-h2', t('museum.certs'));
    cHead.style.setProperty('margin-top', '.8em');
    const cgrid = h(doc, 'div', 'dh-grid');
    for (const depth of kit.ctx.balance.inspector.certificateDepths) {
      const tile = h(doc, 'div', 'dh-tile');
      const ic = h(doc, 'div', 'dh-tile__icon');
      ic.appendChild(icon(doc, ICON_CERT));
      const name = h(doc, 'div', 'dh-tile__name');
      const sub = h(doc, 'div', 'dh-tile__desc', t('unit.m', { n: groupInt(depth) }));
      add(tile, ic, name, sub);
      cgrid.appendChild(tile);
      this.certs.push({ depth, name: new TextSlot(name), have: new Flag(tile, 'is-owned') });
    }
    void ICON_LOCK;

    // ---- Roadmap Phase 3 (lane O): the Inspector's stamp book ----
    const sHead = h(doc, 'div', 'dh-section__head dh-mshelf');
    const sCount = h(doc, 'span', 'dh-sub dh-num');
    add(sHead, h(doc, 'div', 'dh-h2', t('orders.museum.stamps')), sCount);
    this.stampCount = new TextSlot(sCount);
    const sHint = h(doc, 'div', 'dh-mstamps__hint', t('orders.museum.stampHint'));
    this.stampHint = new Flag(sHint, 'dh-gone');
    const sgrid = h(doc, 'div', 'dh-mstamps');
    for (let i = 0; i < ORDER_DEFS.length; i++) {
      const el = h(doc, 'div', 'dh-mstamp');
      el.setAttribute('role', 'img');
      const nm = h(doc, 'span', 'dh-mstamp__name');
      el.appendChild(nm);
      sgrid.appendChild(el);
      this.stamps.push({ def: i, el, name: new TextSlot(nm), inked: new Flag(el, 'is-inked') });
    }

    // ---- the keepsake shelf (lane G grants them at the end of the Gerald finale) ----
    const kHead = h(doc, 'div', 'dh-section__head dh-mshelf');
    const kCount = h(doc, 'span', 'dh-sub dh-num');
    add(kHead, h(doc, 'div', 'dh-h2', t('orders.museum.keepsakes')), kCount);
    this.keepCount = new TextSlot(kCount);
    const kgrid = h(doc, 'div', 'dh-grid');
    for (let i = 0; i < KEEPSAKE_COUNT; i++) {
      const tile = h(doc, 'div', 'dh-tile dh-keep');
      const ic = h(doc, 'div', 'dh-tile__icon');
      ic.appendChild(icon(doc, ICON_STAR));
      const name = h(doc, 'div', 'dh-tile__name');
      const desc = h(doc, 'div', 'dh-tile__desc');
      add(tile, ic, name, desc);
      kgrid.appendChild(tile);
      this.keeps.push({ idx: i, name: new TextSlot(name), desc: new TextSlot(desc), have: new Flag(tile, 'is-owned') });
    }
    add(this.root, prog, fHead, journal, detail, fsHead, fgrid, rHead, rgrid, cHead, cgrid, sHead, sHint, sgrid, kHead, kgrid);
    // The rendered portraits arrived (lane H): swap them in once (a one-off event).
    kit.ctx.bus.on('portraits:ready', () => {
      for (const e of this.entries) {
        clear(e.pic);
        e.pic.appendChild(findPortrait(kit, e.id));
      }
    });
  }

  private pick(id: number): void {
    const def = FINDS[id];
    if (!def) return;
    if (this.selected >= 0 && this.entries[this.selected]) this.entries[this.selected].el.setAttribute('aria-pressed', 'false');
    this.selected = id;
    this.entries[id].el.setAttribute('aria-pressed', 'true');
    const found = this.kit.ctx.state.finds[id] === true;
    this.detail.set(
      found
        ? tf('find.' + def.key + '.name', 'card.find.fallbackName') + ': ' + tf('find.' + def.key + '.desc', 'card.find.fallbackDesc')
        : t('museum.lockedFind', { depth: groupInt(Math.max(1, def.minDepth)) }),
    );
  }

  refresh(): void {
    const ctx = this.kit.ctx;
    const st = ctx.state;
    const p = Math.max(0, Math.min(100, Math.floor(ctx.museum.collectionPercent())));
    this.pct.set(p);
    this.bar.set(p / 100);

    let nf = 0;
    for (const f of st.finds) if (f) nf++;
    let nfos = 0;
    for (const set of st.fossils) for (const x of set) if (x) nfos++;
    let nr = 0;
    for (const r of st.rooms) if (r) nr++;
    let ns = 0;
    for (let i = 0; i < ORDER_DEFS.length; i++) if (st.stamps[i]) ns++;
    let nk = 0;
    for (let i = 0; i < KEEPSAKE_COUNT; i++) if (st.keepsakes[i]) nk++;
    const sig = nf + '/' + nfos + '/' + nr + '/' + st.certificates.length + '/' + ns + '/' + nk;
    if (sig === this.sig) return;
    this.sig = sig;

    this.findsHead.set(t('museum.finds', { n: nf, total: FINDS.length }));
    for (const e of this.entries) {
      const found = st.finds[e.id] === true;
      if (found === e.found) continue;
      e.found = found;
      const def = FINDS[e.id];
      e.el.setAttribute('data-found', found ? 'true' : 'false');
      e.unfound.set(!found);
      e.name.set(found ? tf('find.' + def.key + '.name', 'card.find.fallbackName') : t('museum.unfound'));
      e.el.setAttribute('aria-label', found ? tf('find.' + def.key + '.name', 'card.find.fallbackName') : t('museum.undiscovered'));
    }
    for (const fs of this.fossils) {
      const def = FOSSIL_SETS[fs.set];
      const have = st.fossils[fs.set] ?? [];
      let all = true;
      for (let k = 0; k < fs.pieces.length; k++) {
        const got = have[k] === true;
        if (!got) all = false;
        fs.pieces[k].have.set(got);
        fs.pieces[k].name.set(got ? tf('fossil.' + def.key + '.piece.' + def.pieces[k], 'museum.piece', { n: k + 1 }) : t('museum.unfound'));
      }
      fs.done.set(all);
    }
    for (const r of this.rooms) {
      const def = ROOM_DEFS[r.idx];
      const known = st.rooms[r.idx] === true || st.roomsEver?.[r.idx] === true;
      r.known.set(known);
      r.name.set(known ? tf('room.' + def.key + '.name', 'card.room.fallbackName') : t('museum.unfound'));
      r.note.set(known ? tf('room.' + def.key + '.note', 'card.room.fallbackNote') : t('museum.roomUnknown', { depth: groupInt(def.depth) }));
    }
    for (const c of this.certs) {
      const have = st.certificates.indexOf(c.depth) >= 0;
      c.have.set(have);
      c.name.set(have ? tf('cert.' + c.depth + '.title', 'card.cert.fallbackTitle') : t('museum.certLocked', { depth: groupInt(c.depth) }));
    }
    // Roadmap Phase 3 (lane O): stamps and keepsakes.
    this.stampCount.set(t('orders.museum.count', { n: ns, total: ORDER_DEFS.length }));
    this.stampHint.set(ns >= ORDER_DEFS.length);
    for (const sp of this.stamps) {
      const inked = st.stamps[sp.def] === true;
      sp.inked.set(inked);
      const label = inked ? t(ORDER_STAMP[sp.def]) : t('museum.unfound');
      sp.name.set(label);
      sp.el.setAttribute('aria-label', inked ? label : t('orders.museum.stampBlank'));
    }
    this.keepCount.set(t('orders.museum.count', { n: nk, total: KEEPSAKE_COUNT }));
    for (const k of this.keeps) {
      const have = st.keepsakes[k.idx] === true;
      const nameKey = 'keepsake.' + k.idx + '.name';
      const descKey = 'keepsake.' + k.idx + '.desc';
      k.have.set(have);
      k.name.set(have && has(nameKey) ? t(nameKey) : t('museum.unfound'));
      k.desc.set(have ? (has(descKey) ? t(descKey) : t('museum.unfound')) : t('orders.museum.keepsakeEmpty'));
    }
    if (this.selected >= 0) this.pick(this.selected);
  }
}
