/**
 * Lane D. World-anchored juice (SPEC §14): floating "+value" pops at the broken cell, coloured by
 * rarity, with mutation tags (GOLDEN / RAINBOW / CRYSTAL), "LUCKY!" bumps, and coins flying into
 * the coin counter (pot bursts, selling).
 *
 * Pooling (SPEC §18): BALANCE.perf.maxPopups nodes, reused round-robin. A pop is fire-and-forget:
 * spawning writes its text and position once and restarts a CSS keyframe (two alternating
 * keyframe names, no reflow); nothing is written per frame.
 *
 * "LUCKY!" detection: 'ore:collected' carries no luck flag, so ore pops wait one beat in a small
 * pending ring. The matching 'block:broken' / 'ore:pulled' (delivered to us right after the
 * economy's collect) carries the cell's generated rarity; a collected rarity above it was bumped
 * by Luck (ARCHITECTURE §12). Pending pops flush on the next frame either way.
 *
 * Phase 1 "Feel" (Lane U):
 *  - Ore gems: a collected ore can fly as a small rarity-coloured gem from its cell to the
 *    backpack bar (flyGem). At most GEM_POOL are in flight; each is fire-and-forget like a pop
 *    (nested nodes animate X and Y with CSS keyframes, nothing is written per frame). A fixed
 *    timer per node says when it lands (updateGems, allocation-free), so the HUD bar ticks up on
 *    arrival instead of jumping when the ore is collected.
 *  - The coin shower takes up to FLY_POOL coins; its stagger tightens so a big one still leaves
 *    within about half a second.
 *  - spawnAt also draws the big "+amount" sell burst (class 'is-sell').
 *
 * Roadmap Phase 2 "Rhythm" (Lane U2): an overflow ore (half value) pops with a "HALF" tag and a
 * dimmer value, and its gem flies, dimmer, to the overflow part of the backpack bar.
 */
import type { Ctx } from '../core/context';
import { MUTATION, type MutationId } from '../core/ids';
import { Replay, TextSlot, h, icon } from './dom';
import { ICON_COIN } from './icons';
import { t } from './i18n';
import { fmtCoins } from './kit';

interface PopNode {
  el: HTMLElement;
  /** Text writers that skip unchanged strings (most tags are '', many values repeat). */
  val: TextSlot;
  tag: TextSlot;
  anim: Replay;
  cls: string;
  big: boolean;
  rainbow: boolean;
  /** Roadmap Phase 2: an overflow ore's pop (half value: "HALF" tag, dimmer value). */
  half: boolean;
}

interface Pending {
  used: boolean;
  x: number;
  y: number;
  rarity: number;
  mutation: MutationId;
  goldRush: boolean;
  value: number;
  lucky: boolean;
  overflow: boolean;
}

interface FlyNode {
  el: HTMLElement;
  anim: Replay;
}

interface GemNode {
  el: HTMLElement;
  anim: Replay;
  /** Rarity class written last ('dh-r<n>'). */
  cls: string;
  /** Seconds until it lands; <= 0 = idle. */
  left: number;
  rarity: number;
  /** Bound for the overflow part of the bar (Roadmap Phase 2); 'is-half' written last. */
  over: boolean;
  half: boolean;
}

const PENDING = 16;
/** Coins in flight at once (a big sell shower uses up to this many). */
export const FLY_POOL = 20;
/** Ore gems in flight at once (ROADMAP Phase 1); ore beyond that just updates the bar. */
export const GEM_POOL = 12;
/** Seconds a gem takes from the block to the backpack bar (the .dh-gem keyframes last as long). */
export const GEM_FLY_S = 0.55;
/** A coin shower's stagger budget: the last coin leaves at most this long after the first. */
const SHOWER_SPREAD_MS = 520;

export class Popups {
  readonly root: HTMLElement;
  private readonly pops: PopNode[] = [];
  private next = 0;
  private readonly pending: Pending[] = [];
  private readonly flies: FlyNode[] = [];
  private nextFly = 0;
  private readonly gems: GemNode[] = [];
  private gemsUp = 0;
  /** Called when a gem reaches the bar, with its rarity and whether it was bound for the overflow. Set once by ui.ts. */
  onGemLanded: ((rarity: number, overflow: boolean) => void) | null = null;
  private readonly pt = { x: 0, y: 0 };

  constructor(
    private readonly ctx: Ctx,
    doc: Document,
    parent: HTMLElement,
    poolSize: number,
  ) {
    this.root = h(doc, 'div', 'dh-pops');
    this.root.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < Math.max(4, poolSize); i++) {
      const el = h(doc, 'div', 'dh-pop');
      const val = h(doc, 'span', 'dh-pop__val');
      const tag = h(doc, 'span', 'dh-pop__tag');
      el.appendChild(val);
      el.appendChild(tag);
      this.root.appendChild(el);
      this.pops.push({ el, val: new TextSlot(val), tag: new TextSlot(tag), anim: new Replay(el, 'dh-pop'), cls: '', big: false, rainbow: false, half: false });
    }
    for (let i = 0; i < FLY_POOL; i++) {
      const el = h(doc, 'div', 'dh-fly');
      const inner = h(doc, 'i');
      inner.appendChild(icon(doc, ICON_COIN));
      el.appendChild(inner);
      this.root.appendChild(el);
      this.flies.push({ el, anim: new Replay(el, 'dh-fly') });
    }
    // Gems get their own layer above the HUD (z 4), so they land on the backpack bar, not under it.
    const gemRoot = h(doc, 'div', 'dh-gems');
    gemRoot.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < GEM_POOL; i++) {
      // .dh-gem moves along X, its <i> along Y (an arc), the <b> inside is the rotated gem.
      const el = h(doc, 'div', 'dh-gem');
      const mid = h(doc, 'i');
      mid.appendChild(h(doc, 'b'));
      el.appendChild(mid);
      gemRoot.appendChild(el);
      this.gems.push({ el, anim: new Replay(el, 'dh-gem'), cls: '', left: 0, rarity: 0, over: false, half: false });
    }
    for (let i = 0; i < PENDING; i++) {
      this.pending.push({ used: false, x: 0, y: 0, rarity: 0, mutation: 0, goldRush: false, value: 0, lucky: false, overflow: false });
    }
    parent.appendChild(this.root);
    parent.appendChild(gemRoot);
  }

  /**
   * Spawn a pop at screen px. cls: rarity class 'dh-r<n>' or 'is-coin' / 'is-good' / 'is-warn' / 'is-info'.
   * half: an overflow ore's pop (Roadmap Phase 2), drawn a little dimmer ('is-half').
   */
  spawnAt(px: number, py: number, text: string, tag: string, cls: string, big = false, half = false): void {
    const p = this.pops[this.next];
    this.next = (this.next + 1) % this.pops.length;
    if (p.cls !== cls) {
      if (p.cls) p.el.classList.remove(p.cls);
      p.el.classList.add(cls);
      p.cls = cls;
    }
    if (p.big !== big) {
      p.big = big;
      p.el.classList.toggle('is-big', big);
    }
    if (p.half !== half) {
      p.half = half;
      p.el.classList.toggle('is-half', half);
    }
    p.val.set(text);
    p.tag.set(tag);
    const rainbow = cls === 'dh-r6';
    if (p.rainbow !== rainbow) {
      p.rainbow = rainbow;
      p.val.el.classList.toggle('dh-rainbow', rainbow);
    }
    p.el.style.setProperty('--x', Math.round(px) + 'px');
    p.el.style.setProperty('--y', Math.round(py) + 'px');
    p.anim.play();
  }

  /** Spawn at a cell (cell centre). Off-screen cells are skipped. */
  spawnCell(x: number, y: number, text: string, tag: string, cls: string, big = false, half = false): void {
    if (!this.ctx.render.worldToScreen(x + 0.5, -(y + 0.5), this.pt)) return;
    this.spawnAt(this.pt.x, this.pt.y, text, tag, cls, big, half);
  }

  /** Spawn beside the miner (combo counter, chain, worm boost). */
  spawnPlayer(text: string, tag: string, cls: string, big = false): void {
    const p = this.ctx.player;
    if (!this.ctx.render.worldToScreen(p.renderX + 0.9, p.renderY + 0.6, this.pt)) return;
    this.spawnAt(this.pt.x, this.pt.y, text, tag, cls, big);
  }

  // ---- ore pops with Luck detection ----------------------------------------------------------

  /** overflow: the ore went into the overflow at half value (Roadmap Phase 2): its pop says "HALF". */
  queueOre(x: number, y: number, rarity: number, mutation: MutationId, goldRush: boolean, value: number, lucky = false, overflow = false): void {
    let slot: Pending | null = null;
    for (const p of this.pending)
      if (!p.used) {
        slot = p;
        break;
      }
    if (!slot) {
      this.flush();
      slot = this.pending[0];
    }
    slot.used = true;
    slot.x = x;
    slot.y = y;
    slot.rarity = rarity;
    slot.mutation = mutation;
    slot.goldRush = goldRush;
    slot.value = value;
    // 'ore:collected'.lucky is authoritative; noteSource() still infers it for older emitters.
    slot.lucky = lucky;
    slot.overflow = overflow;
  }

  /** The cell's generated ore rarity (from block:broken / ore:pulled). */
  noteSource(x: number, y: number, sourceRarity: number): void {
    if (sourceRarity < 0) return;
    for (const p of this.pending) if (p.used && p.x === x && p.y === y && p.rarity > sourceRarity) p.lucky = true;
  }

  flush(): void {
    for (const p of this.pending) {
      if (!p.used) continue;
      p.used = false;
      const base = p.lucky ? t('pop.lucky') : mutationTag(p.mutation, p.goldRush);
      // Overflow ore (half value): "HALF" joins whatever tag it already has ("GOLDEN · HALF").
      const tag = p.overflow ? (base ? base + ' · ' + t('pop.half') : t('pop.half')) : base;
      this.spawnCell(p.x, p.y, t('pop.value', { v: fmtCoins(p.value) }), tag, 'dh-r' + Math.max(0, Math.min(6, p.rarity)), p.rarity >= 3, p.overflow);
    }
  }

  // ---- coins flying to the counter -------------------------------------------------------------

  flyCoins(fromX: number, fromY: number, toX: number, toY: number, count: number): void {
    const n = Math.max(1, Math.min(FLY_POOL, count | 0));
    // 45 ms apart for small showers (as before); tighter for big ones.
    const gap = Math.min(45, Math.floor(SHOWER_SPREAD_MS / n));
    for (let k = 0; k < n; k++) {
      const f = this.flies[this.nextFly];
      this.nextFly = (this.nextFly + 1) % this.flies.length;
      const jx = ((k * 37) % 23) - 11;
      const jy = ((k * 53) % 19) - 9;
      const s = f.el.style;
      s.setProperty('--x0', Math.round(fromX + jx) + 'px');
      s.setProperty('--y0', Math.round(fromY + jy) + 'px');
      s.setProperty('--x1', Math.round(toX) + 'px');
      s.setProperty('--y1', Math.round(toY) + 'px');
      s.setProperty('--d', k * gap + 'ms');
      f.anim.play();
    }
  }

  flyCoinsFromCell(x: number, y: number, toX: number, toY: number, count: number): void {
    if (!this.ctx.render.worldToScreen(x + 0.5, -(y + 0.5), this.pt)) return;
    this.flyCoins(this.pt.x, this.pt.y, toX, toY, count);
  }

  // ---- ore gems flying to the backpack bar (ROADMAP Phase 1) ----------------------------------

  /** Gems in flight right now. */
  get gemsInFlight(): number {
    return this.gemsUp;
  }

  /**
   * Fly a gem from cell (x, y) to screen point (toX, toY). False (nothing launched: the caller
   * shows the ore in the bar at once) when the cell is off screen or GEM_POOL are in flight.
   * over: an overflow ore (Roadmap Phase 2), bound for the overflow part: a dimmer gem ('is-half').
   */
  flyGem(x: number, y: number, rarity: number, toX: number, toY: number, over = false): boolean {
    if (this.gemsUp >= this.gems.length) return false;
    if (!this.ctx.render.worldToScreen(x + 0.5, -(y + 0.5), this.pt)) return false;
    let g: GemNode | null = null;
    for (let i = 0; i < this.gems.length; i++)
      if (this.gems[i].left <= 0) {
        g = this.gems[i];
        break;
      }
    if (!g) return false;
    const r = Math.max(0, Math.min(6, rarity | 0));
    const cls = 'dh-r' + r;
    if (g.cls !== cls) {
      if (g.cls) g.el.classList.remove(g.cls);
      g.el.classList.add(cls);
      g.cls = cls;
    }
    if (g.half !== over) {
      g.half = over;
      g.el.classList.toggle('is-half', over);
    }
    const s = g.el.style;
    s.setProperty('--x0', Math.round(this.pt.x) + 'px');
    s.setProperty('--y0', Math.round(this.pt.y) + 'px');
    s.setProperty('--x1', Math.round(toX) + 'px');
    s.setProperty('--y1', Math.round(toY) + 'px');
    g.anim.play();
    g.left = GEM_FLY_S;
    g.rarity = r;
    g.over = over;
    this.gemsUp++;
    return true;
  }

  /** Per render frame: land the gems whose flight is over (no DOM writes, no allocation). */
  updateGems(dt: number): void {
    if (this.gemsUp === 0) return;
    for (let i = 0; i < this.gems.length; i++) {
      const g = this.gems[i];
      if (g.left <= 0) continue;
      g.left -= dt > 0 ? dt : 0;
      if (g.left > 0) continue;
      g.left = 0;
      this.gemsUp--;
      if (this.onGemLanded) this.onGemLanded(g.rarity, g.over);
    }
  }
}

function mutationTag(m: MutationId, goldRush: boolean): string {
  if (m === MUTATION.Golden) return t('pop.golden');
  if (m === MUTATION.Rainbow) return t('pop.rainbow');
  if (m === MUTATION.Crystal) return t('pop.crystal');
  return goldRush ? t('pop.goldRush') : '';
}
