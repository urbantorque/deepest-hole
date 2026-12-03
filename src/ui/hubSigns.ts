/**
 * Roadmap Phase 4 (lane S): the lawn as navigation. While the hub's docked sheet is open, small
 * wooden signposts float over the lawn's places (ROADMAP opportunity 4, "stalls on the lawn"):
 * the Museum building, the egg pedestal, the lift tower (ride down), the sell stand (sell all: the
 * "+amount" bursts from the sign, the coins fly to the sheet's pill; the sign leaves with the ore)
 * and the shop hut (tools and upgrades). They are a second way in; the sheet's own navigation stays
 * complete. Each is a real <button> (labelled, in the Tab order after the sheet, data-testid
 * hub-place-<id>); the place whose section shows is highlighted (hard-hat yellow), the shop's sign
 * carries the Best buy dot while another section shows, the egg pedestal's glows with the FTUE egg
 * hint.
 *
 * Position: each sign's post stands on a world anchor above its prop (PLACE_ANCHORS, from
 * SURFACE_LAYOUT). The props stand behind the cut plane (z < 0.5), so the anchor is carried along
 * the camera ray to the cut plane and projected with render.worldToScreen (which follows the view
 * inset). Computed at the HUD rate (10 Hz) while the hub is open; DOM writes happen only when a
 * rounded position changes (a few times while the camera eases after the sheet opens, then never).
 * A sign whose anchor falls under the sheet or off screen hides; one near an edge slides inside the
 * open lawn while its post keeps pointing at the prop (--sdx). Sizes are estimated from the label
 * length and the UI font size, so no layout is ever read.
 */
import type { RenderApi } from '../core/contracts';
import { SURFACE_LAYOUT } from '../core/field';
import { Flag, Vis, add, button, h, icon, testid } from './dom';
import { ICON_COIN, ICON_DOWN, ICON_MUSEUM, ICON_SHOP, eggIcon } from './icons';
import { t } from './i18n';
import type { Kit } from './kit';

export type PlaceId = 'museum' | 'eggs' | 'ride' | 'sell' | 'shop';
/** Left to right on the lawn (and the Tab order). */
export const PLACE_IDS: readonly PlaceId[] = ['museum', 'eggs', 'ride', 'sell', 'shop'];

/** World anchor of each signpost's foot: just above its prop (x, height above the lawn, z). */
export const PLACE_ANCHORS: Readonly<Record<PlaceId, { readonly x: number; readonly y: number; readonly z: number }>> = {
  // Over the right half of the pediment (~3.3 high there), at the building's front: the building
  // stands at the lawn's left edge, so its right half is what stays on screen beside the sheet.
  museum: { x: SURFACE_LAYOUT.museum.x + 1.3, y: 3.6, z: SURFACE_LAYOUT.museum.z + 1.2 },
  // The egg on its pedestal (~1.6 high).
  eggs: { x: SURFACE_LAYOUT.eggPedestal.x, y: 1.95, z: SURFACE_LAYOUT.eggPedestal.z },
  // Above the lift wheel (4.45 high), on the tower's plane.
  ride: { x: SURFACE_LAYOUT.liftTowerX, y: 5.05, z: 0.36 },
  // The stand's coin sign (~2.5 high).
  sell: { x: SURFACE_LAYOUT.sellStand.x, y: 2.75, z: SURFACE_LAYOUT.sellStand.z },
  // The hut's roof ridge (~2.9 high), at its front.
  shop: { x: SURFACE_LAYOUT.shopHut.x, y: 3.15, z: SURFACE_LAYOUT.shopHut.z + 1 },
};

/** Sign geometry in em of the UI font: post length, fixed part of the width (icon, gap, padding, borders), per character. */
export const SIGN_EM = { post: 1.1, fixed: 3.3, perChar: 0.58, minHeight: 2.6, margin: 0.5 } as const;
/** How far (in sign half-widths) an anchor may sit outside the open lawn and still show its sign, slid inside. */
export const SIGN_REACH = 0.9;

/**
 * Project a world point at any depth: the camera ray through it meets the cut plane (z = 0.5,
 * where worldToScreen works) at the same screen point. False when it cannot be placed.
 */
export function projectPlace(render: RenderApi, x: number, y: number, z: number, out: { x: number; y: number }): boolean {
  let wx = x;
  let wy = y;
  const cam = render.camera as { position?: { x: number; y: number; z: number } } | undefined;
  const p = cam ? cam.position : undefined;
  if (p) {
    const dz = p.z - z;
    if (!(dz > 0.05)) return false;
    const k = (p.z - 0.5) / dz;
    wx = p.x + (x - p.x) * k;
    wy = p.y + (y - p.y) * k;
  }
  out.x = Number.NaN;
  out.y = Number.NaN;
  // worldToScreen answers false for points just off screen but still writes them (an edge sign
  // slides inside); a stub that writes nothing leaves NaN: no sign.
  render.worldToScreen(wx, wy, out);
  return Number.isFinite(out.x) && Number.isFinite(out.y);
}

export interface SignSpot {
  /** The post's foot (CSS px, rounded) and the body's sideways shift that keeps it inside the open lawn. */
  x: number;
  y: number;
  dx: number;
  on: boolean;
}

/**
 * Where a sign goes: anchor (ax, ay) in CSS px, its half width and full height (post included),
 * the open lawn's width (screen minus the sheet) and the screen height, and an edge margin.
 */
export function placeSign(ax: number, ay: number, halfW: number, height: number, openW: number, screenH: number, margin: number, out: SignSpot): SignSpot {
  out.on = false;
  if (!Number.isFinite(ax) || !Number.isFinite(ay)) return out;
  const reach = halfW * SIGN_REACH;
  if (ax < -reach || ax > openW + reach) return out;
  if (ay - height < margin || ay > screenH - margin) return out;
  const lo = margin + halfW;
  const hi = openW - margin - halfW;
  if (hi < lo) return out;
  const cx = ax < lo ? lo : ax > hi ? hi : ax;
  out.x = Math.round(ax);
  out.y = Math.round(ay);
  out.dx = Math.round(cx - ax);
  out.on = true;
  return out;
}

interface Sign {
  id: PlaceId;
  btn: HTMLButtonElement;
  label: HTMLElement;
  vis: Vis;
  active: Flag;
  /** Estimated half width (px) for the current label and font size, and its inputs. */
  halfW: number;
  chars: number;
  /** The place has something to offer now (Sell: ore in the backpack). */
  avail: boolean;
  /** Last written position (rounded px) and visibility. */
  x: number;
  y: number;
  dx: number;
  shown: boolean;
  placed: boolean;
}

export interface SignHooks {
  press(id: PlaceId): void;
}

export class HubSigns {
  readonly el: HTMLElement;
  private readonly signs: Sign[] = [];
  private readonly spot: SignSpot = { x: 0, y: 0, dx: 0, on: false };
  private readonly pt = { x: 0, y: 0 };
  private readonly dot: Vis;
  private readonly hint: Flag;
  private fs = 17;
  private tap = 50;

  constructor(
    private readonly kit: Kit,
    hooks: SignHooks,
  ) {
    const doc = kit.doc;
    this.el = h(doc, 'div', 'dh-signs');
    this.el.setAttribute('role', 'group');
    this.el.setAttribute('aria-label', t('hub.places'));
    let dotEl: HTMLElement | null = null;
    let eggBtn: HTMLElement | null = null;
    for (const id of PLACE_IDS) {
      const btn = button(doc, 'dh-sign dh-off', null, () => hooks.press(id), kit.unlock);
      testid(btn, 'hub-place-' + id);
      const label = h(doc, 'span', 'dh-sign__label', t('hub.sign.' + id, { v: '0' }));
      add(btn, icon(doc, PLACE_ICON[id]), label);
      if (id === 'shop') {
        // The Best buy waits in the shop (another section shows): the tabs' green dot.
        dotEl = h(doc, 'span', 'dh-tab__dot');
        dotEl.setAttribute('aria-hidden', 'true');
        btn.appendChild(dotEl);
      }
      if (id === 'eggs') eggBtn = btn;
      btn.setAttribute('aria-label', t('hub.sign.' + id + '.aria', { v: '0' }));
      this.el.appendChild(btn);
      this.signs.push({
        id, btn, label, vis: new Vis(btn), active: new Flag(btn, 'is-active'), halfW: 0, chars: label.textContent ? label.textContent.length : 4,
        avail: id !== 'sell', x: Number.NaN, y: Number.NaN, dx: 0, shown: false, placed: false,
      });
    }
    this.dot = new Vis(dotEl!);
    this.dot.set(false);
    this.hint = new Flag(eggBtn!, 'is-hint');
  }

  private sign(id: PlaceId): Sign {
    for (const s of this.signs) if (s.id === id) return s;
    return this.signs[0];
  }

  /** The place whose section shows (null: none, e.g. the clipboard). */
  setActive(id: PlaceId | null): void {
    for (const s of this.signs) {
      const on = s.id === id;
      s.active.set(on);
      s.btn.setAttribute('aria-current', on ? 'true' : 'false');
    }
  }

  /** The shop's sign carries the Best buy dot. */
  setBestDot(on: boolean): void {
    this.dot.set(on);
  }

  /** The egg pedestal's sign glows with the FTUE egg hint. */
  setEggHint(on: boolean): void {
    this.hint.set(on);
  }

  /** The sell stand's sign: "Sell +1.2K" while the backpack holds ore; hidden when it is empty. */
  setSell(value: string | null): void {
    const s = this.sign('sell');
    s.avail = value !== null;
    if (value === null) return;
    const txt = t('hub.sign.sell', { v: value });
    if (s.label.textContent !== txt) {
      s.label.textContent = txt;
      s.btn.setAttribute('aria-label', t('hub.sign.sell.aria', { v: value }));
      s.chars = txt.length;
      s.halfW = 0;
    }
  }

  /** A place's signpost button (focus moves, tests). */
  button(id: PlaceId): HTMLButtonElement {
    return this.sign(id).btn;
  }

  /** Is this sign on screen now? */
  isShown(id: PlaceId): boolean {
    return this.sign(id).shown;
  }

  /** UI font size (px) and tap size for the size estimates; the caller passes them on open and resize. */
  setScale(fs: number, tap: number): void {
    if (fs === this.fs && tap === this.tap) return;
    this.fs = fs;
    this.tap = tap;
    for (const s of this.signs) s.halfW = 0;
  }

  /** Hide every sign (the hub closed, or no lawn to stand on). */
  hideAll(): void {
    for (const s of this.signs) {
      if (!s.shown) continue;
      s.shown = false;
      s.vis.set(false);
    }
  }

  /**
   * Place the signs (HUD rate, while the hub is open): openW is the lawn left of the sheet. Writes
   * only when a rounded position or a visibility changes.
   */
  update(render: RenderApi, openW: number, screenH: number): void {
    const fs = this.fs;
    const margin = Math.round(SIGN_EM.margin * fs + 4);
    const height = Math.max(this.tap, SIGN_EM.minHeight * fs) + SIGN_EM.post * fs;
    for (const s of this.signs) {
      if (s.halfW <= 0) {
        // Lead (Phase 5): measure the rendered sign once per label change; the per-character estimate
        // ran short in German and French and let the sell sign slide under the sheet. The estimate
        // stays as the fallback where there is no layout (tests, a sign not yet rendered).
        const w = typeof s.btn.offsetWidth === 'number' ? s.btn.offsetWidth : 0;
        s.halfW = w > 0 ? Math.ceil(w / 2) + 1 : Math.ceil(((SIGN_EM.fixed + SIGN_EM.perChar * s.chars) * fs) / 2);
      }
      const a = PLACE_ANCHORS[s.id];
      let on = false;
      if (s.avail && projectPlace(render, a.x, a.y, a.z, this.pt)) on = placeSign(this.pt.x, this.pt.y, s.halfW, height, openW, screenH, margin, this.spot).on;
      if (on) {
        const sp = this.spot;
        if (sp.x !== s.x || sp.y !== s.y) {
          s.x = sp.x;
          s.y = sp.y;
          s.btn.style.setProperty('--sx', sp.x + 'px');
          s.btn.style.setProperty('--sy', sp.y + 'px');
        }
        if (sp.dx !== s.dx) {
          s.dx = sp.dx;
          s.btn.style.setProperty('--sdx', sp.dx + 'px');
        }
        // Moves ease between HUD-rate updates once the sign has a first position (it never flies in from 0,0).
        if (!s.placed && s.shown) {
          s.placed = true;
          s.btn.classList.add('is-placed');
        }
      }
      if (on !== s.shown) {
        s.shown = on;
        s.vis.set(on);
        if (!on) {
          s.placed = false;
          s.btn.classList.remove('is-placed');
        }
      }
    }
  }
}

const PLACE_ICON: Record<PlaceId, string> = {
  museum: ICON_MUSEUM,
  eggs: eggIcon('dirt'),
  ride: ICON_DOWN,
  sell: ICON_COIN,
  shop: ICON_SHOP,
};
