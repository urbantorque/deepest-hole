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
}

interface FlyNode {
  el: HTMLElement;
  anim: Replay;
}

const PENDING = 16;
const FLY_POOL = 14;

export class Popups {
  readonly root: HTMLElement;
  private readonly pops: PopNode[] = [];
  private next = 0;
  private readonly pending: Pending[] = [];
  private readonly flies: FlyNode[] = [];
  private nextFly = 0;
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
      this.pops.push({ el, val: new TextSlot(val), tag: new TextSlot(tag), anim: new Replay(el, 'dh-pop'), cls: '', big: false, rainbow: false });
    }
    for (let i = 0; i < FLY_POOL; i++) {
      const el = h(doc, 'div', 'dh-fly');
      const inner = h(doc, 'i');
      inner.appendChild(icon(doc, ICON_COIN));
      el.appendChild(inner);
      this.root.appendChild(el);
      this.flies.push({ el, anim: new Replay(el, 'dh-fly') });
    }
    for (let i = 0; i < PENDING; i++) this.pending.push({ used: false, x: 0, y: 0, rarity: 0, mutation: 0, goldRush: false, value: 0, lucky: false });
    parent.appendChild(this.root);
  }

  /** Spawn a pop at screen px. cls: rarity class 'dh-r<n>' or 'is-coin' / 'is-good' / 'is-warn' / 'is-info'. */
  spawnAt(px: number, py: number, text: string, tag: string, cls: string, big = false): void {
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
  spawnCell(x: number, y: number, text: string, tag: string, cls: string, big = false): void {
    if (!this.ctx.render.worldToScreen(x + 0.5, -(y + 0.5), this.pt)) return;
    this.spawnAt(this.pt.x, this.pt.y, text, tag, cls, big);
  }

  /** Spawn beside the miner (combo counter, chain, worm boost). */
  spawnPlayer(text: string, tag: string, cls: string, big = false): void {
    const p = this.ctx.player;
    if (!this.ctx.render.worldToScreen(p.renderX + 0.9, p.renderY + 0.6, this.pt)) return;
    this.spawnAt(this.pt.x, this.pt.y, text, tag, cls, big);
  }

  // ---- ore pops with Luck detection ----------------------------------------------------------

  queueOre(x: number, y: number, rarity: number, mutation: MutationId, goldRush: boolean, value: number, lucky = false): void {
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
      const tag = p.lucky ? t('pop.lucky') : mutationTag(p.mutation, p.goldRush);
      this.spawnCell(p.x, p.y, t('pop.value', { v: fmtCoins(p.value) }), tag, 'dh-r' + Math.max(0, Math.min(6, p.rarity)), p.rarity >= 3);
    }
  }

  // ---- coins flying to the counter -------------------------------------------------------------

  flyCoins(fromX: number, fromY: number, toX: number, toY: number, count: number): void {
    const n = Math.max(1, Math.min(10, count | 0));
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
      s.setProperty('--d', k * 45 + 'ms');
      f.anim.play();
    }
  }

  flyCoinsFromCell(x: number, y: number, toX: number, toY: number, count: number): void {
    if (!this.ctx.render.worldToScreen(x + 0.5, -(y + 0.5), this.pt)) return;
    this.flyCoins(this.pt.x, this.pt.y, toX, toY, count);
  }
}

function mutationTag(m: MutationId, goldRush: boolean): string {
  if (m === MUTATION.Golden) return t('pop.golden');
  if (m === MUTATION.Rainbow) return t('pop.rainbow');
  if (m === MUTATION.Crystal) return t('pop.crystal');
  return goldRush ? t('pop.goldRush') : '';
}
