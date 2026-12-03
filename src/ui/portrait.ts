/**
 * Roadmap Phase 4 (lane H): pet and find portraits for the DOM. Each helper returns a span (the
 * caller's class plus `dh-portrait`, aria-hidden like the icons: the name is always written next
 * to it) holding the portrait rendered from the 3D model (RenderApi.petPortrait / findPortrait, an
 * <img> whose alt is the pet or find name) when render has it, else the 2D code-drawn icon. An icon
 * element is upgraded in place (its child swapped for the <img>, class `is-3d` added) when
 * 'portraits:ready' fires, so callers keep their reference and do nothing per frame. No WebGL (or
 * tests): the icons stay.
 *
 * Bookkeeping: elements still waiting are held weakly (WeakRef) per event bus and dropped once
 * upgraded, garbage-collected or past PENDING_CAP, so a hub that rebuilds its tiles never leaks.
 */
import type { EventBus } from '../core/events';
import { FINDS } from '../content/finds';
import { SPECIES } from '../pets/species';
import { icon } from './dom';
import { has, t } from './i18n';
import { findIcon, petIcon } from './icons';
import type { Kit } from './kit';

const PET = 0;
const FIND = 1;
/** Most elements remembered for an upgrade at once (the oldest go first). */
export const PENDING_CAP = 256;

interface Holder {
  deref(): HTMLElement | undefined;
}

interface Pending {
  ref: Holder;
  kind: number;
  id: number;
}

/** Strong holder where WeakRef is missing (old browsers): the cap bounds what it keeps. */
class Strong implements Holder {
  constructor(private readonly el: HTMLElement) {}
  deref(): HTMLElement {
    return this.el;
  }
}

function hold(el: HTMLElement): Holder {
  const W = (globalThis as { WeakRef?: new (v: HTMLElement) => Holder }).WeakRef;
  return typeof W === 'function' ? new W(el) : new Strong(el);
}

class Registry {
  readonly pending: Pending[] = [];
  constructor(private readonly kit: Kit) {
    kit.ctx.bus.on('portraits:ready', () => this.flush());
  }

  add(el: HTMLElement, kind: number, id: number): void {
    if (this.pending.length >= PENDING_CAP) {
      this.prune();
      if (this.pending.length >= PENDING_CAP) this.pending.shift();
    }
    this.pending.push({ ref: hold(el), kind, id });
  }

  /** Drop entries whose element is gone. */
  private prune(): void {
    let w = 0;
    for (let i = 0; i < this.pending.length; i++) {
      const p = this.pending[i];
      if (p.ref.deref()) this.pending[w++] = p;
    }
    this.pending.length = w;
  }

  /** 'portraits:ready': upgrade every waiting element whose portrait exists now. */
  flush(): void {
    let w = 0;
    for (let i = 0; i < this.pending.length; i++) {
      const p = this.pending[i];
      const el = p.ref.deref();
      if (!el) continue;
      const url = urlOf(this.kit, p.kind, p.id);
      if (url) {
        upgrade(this.kit.doc, el, url, altOf(p.kind, p.id));
        continue;
      }
      this.pending[w++] = p;
    }
    this.pending.length = w;
  }
}

const REG = new WeakMap<EventBus, Registry>();

function registry(kit: Kit): Registry {
  const bus = kit.ctx.bus;
  let r = REG.get(bus);
  if (!r) {
    r = new Registry(kit);
    REG.set(bus, r);
  }
  return r;
}

function urlOf(kit: Kit, kind: number, id: number): string | null {
  try {
    const r = kit.ctx.render;
    return (kind === PET ? r.petPortrait(id) : r.findPortrait(id)) || null;
  } catch {
    return null;
  }
}

function altOf(kind: number, id: number): string {
  if (kind === PET) {
    const sp = SPECIES[id];
    return sp ? t('pet.' + sp.key) : '';
  }
  const f = FINDS[id];
  const key = f ? 'find.' + f.key + '.name' : '';
  return key && has(key) ? t(key) : '';
}

function upgrade(doc: Document, el: HTMLElement, url: string, alt: string): void {
  const img = doc.createElement('img') as HTMLImageElement;
  img.className = 'dh-portrait__img';
  img.alt = alt;
  img.setAttribute('draggable', 'false');
  // Intrinsic size (the bake's, square); CSS scales it to the box it replaces, so nothing shifts.
  img.setAttribute('width', '128');
  img.setAttribute('height', '128');
  img.src = url;
  el.innerHTML = '';
  el.appendChild(img);
  el.classList.add('is-3d');
}

function make(kit: Kit, kind: number, id: number, cls: string, markup: string): HTMLElement {
  const url = urlOf(kit, kind, id);
  const el = icon(kit.doc, url ? '' : markup, cls + ' dh-portrait');
  if (url) upgrade(kit.doc, el, url, altOf(kind, id));
  else registry(kit).add(el, kind, id);
  return el;
}

/** A pet species' portrait element (the 3D render when ready, else its icon, upgraded in place). */
export function petPortrait(kit: Kit, species: number, cls = 'dh-ico'): HTMLElement {
  const sp = SPECIES[species] ?? SPECIES[0];
  return make(kit, PET, SPECIES[species] ? species : 0, cls, petIcon(sp.shape, sp.color));
}

/** A Weird Find's portrait element (the 3D render when ready, else its icon, upgraded in place). */
export function findPortrait(kit: Kit, findId: number, cls = 'dh-ico'): HTMLElement {
  const def = FINDS[findId];
  return make(kit, FIND, findId, cls, findIcon(def ? def.icon : ''));
}

/** Elements waiting for 'portraits:ready' on this kit's bus (tests). */
export function pendingPortraits(kit: Kit): number {
  const r = REG.get(kit.ctx.bus);
  return r ? r.pending.length : 0;
}
