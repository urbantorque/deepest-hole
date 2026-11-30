/**
 * Lane D. World Depth Board (SPEC §8, §15 left side): 8 rows ranked by depth from
 * ctx.rivals.rows() (a LeaderboardSource), your row highlighted with your CrazyGames username and
 * avatar (or "You"), crew badges so rivals read as computer crews (never "online"), a nemesis
 * marker, animated row swaps (rows slide via a CSS transform on --i), record depth and rebirths.
 * Collapsible (collapsed by default on short touch screens).
 * Compact at the surface (QA R2-31: at 1280x720 the full board hid the Museum and its plinths):
 * on the lawn it shows only your row and your nemesis (or the crew just ahead or behind), with
 * their real ranks; underground the whole race is back. Pressing the header while compact (or
 * collapsed) shows the full board until you leave the lawn; pressing it again collapses it.
 * Built once: 8 row nodes keyed by row id; updates at the HUD rate write only what changed.
 */
import type { Ctx } from '../core/context';
import type { BoardRow } from '../core/contracts';
import { CREWS } from '../rivals/crews';
import { Flag, NumSlot, TextSlot, VarSlot, Vis, add, h, hex, icon, testid } from './dom';
import { ICON_DOWN, ICON_FLAME, ICON_HARDHAT } from './icons';
import { has, t } from './i18n';
import { groupInt } from './logic/core';
import { displayName, fmtDepth } from './kit';

const ROWS = 8;

interface RowNode {
  el: HTMLElement;
  rank: NumSlot;
  badge: HTMLElement;
  badgeColor: number;
  badgeText: TextSlot;
  avatar: HTMLImageElement;
  avatarVis: Vis;
  badgeVis: Vis;
  avatarUrl: string | null;
  /** Your row without an avatar: a hard-hat badge (no initials to translate, QA R1-21). */
  hatVis: Vis;
  name: TextSlot;
  lastName: string;
  /** Your row: the raw name last shown (the display name is looked up only when it changes). */
  lastRaw: string | null;
  lastReb: number;
  nem: Vis;
  reb: TextSlot;
  rebVis: Vis;
  depth: NumSlot;
  you: Flag;
  pos: VarSlot;
  vis: Vis;
}

export class Board {
  readonly el: HTMLElement;
  private readonly nodes: RowNode[] = [];
  /** Row id -> node index; ids are -1 (player) and 0..6. */
  private readonly nodeOf = new Map<number, number>();
  private readonly order: number[] = [];
  /** Rows placed this update (reused): visibility is written once per row, only on change. */
  private readonly placed: boolean[] = [];
  private readonly rankTxt: TextSlot;
  private readonly recordTxt: TextSlot;
  private readonly rebTxt: TextSlot;
  private readonly badgeOf = new Map<string, string>();
  private collapsed = false;
  /** Surface mode: only your row and the nemesis (set by ui.ts each HUD tick). */
  private compact = false;
  /** The player opened the full board on the lawn (until compact mode ends). */
  private expandedHere = false;
  private readonly compactFlag: Flag;
  private readonly rowsN: VarSlot;
  /** Row index (into rows()) shown in compact mode, by rank order; reused. */
  private readonly show: boolean[] = [];
  private lastRank = -1;
  private lastTotal = -1;
  private lastRecord = -1;
  private lastReb = -1;
  private readonly fallbackRow: BoardRow = {
    id: -1, name: '', avatarUrl: null, depth: 0, isPlayer: true, isNemesis: false, color: 0xffc531, lane: 3, rebirths: 0,
  };
  private readonly fallbackRows: BoardRow[] = [this.fallbackRow];

  constructor(
    private readonly ctx: Ctx,
    doc: Document,
    parent: HTMLElement,
    collapsedByDefault: boolean,
    unlock: () => void,
  ) {
    for (const c of CREWS) {
      // Badge letters come from en.ts when present (crew.<key>.badge, QA R1-21), else from CREWS.
      const bk = 'crew.' + c.key + '.badge';
      const badge = has(bk) ? t(bk) : c.badge;
      this.badgeOf.set(c.key, badge);
      this.badgeOf.set('crew.' + c.key, badge);
      if (has('crew.' + c.key)) this.badgeOf.set(t('crew.' + c.key), badge);
    }
    this.el = testid(h(doc, 'section', 'dh-board dh-plaque'), 'board');
    this.el.setAttribute('aria-label', t('board.title'));
    const head = doc.createElement('button');
    head.type = 'button';
    head.className = 'dh-board__head';
    head.setAttribute('aria-label', t('board.toggle'));
    this.head = head;
    const chev = icon(doc, ICON_DOWN, 'dh-ico dh-board__chev');
    const title = h(doc, 'span', 'dh-board__title', t('board.title'));
    const rank = h(doc, 'span', 'dh-board__rank');
    add(head, chev, title, rank);
    head.addEventListener('click', (ev: Event) => {
      unlock();
      if (this.collapsed) {
        this.setCollapsed(false);
        if (this.compact) this.expandedHere = true; // asked to see the board: all of it
      } else if (this.compact && !this.expandedHere) this.expandedHere = true;
      else this.setCollapsed(true);
      this.update();
      if ((ev as MouseEvent).detail > 0 && typeof head.blur === 'function') head.blur();
    });
    const rows = h(doc, 'div', 'dh-board__rows');
    for (let i = 0; i < ROWS; i++) {
      const el = h(doc, 'div', 'dh-brow');
      const rk = h(doc, 'span', 'dh-brow__rank');
      const badge = h(doc, 'span', 'dh-badge');
      const avatar = doc.createElement('img') as HTMLImageElement;
      avatar.className = 'dh-avatar';
      avatar.alt = '';
      avatar.setAttribute('width', '24');
      avatar.setAttribute('height', '24');
      avatar.setAttribute('decoding', 'async');
      avatar.setAttribute('referrerpolicy', 'no-referrer');
      const hat = icon(doc, ICON_HARDHAT, 'dh-ico dh-brow__hat');
      const name = h(doc, 'span', 'dh-brow__name');
      const nem = icon(doc, ICON_FLAME, 'dh-ico dh-brow__nem');
      nem.setAttribute('aria-hidden', 'false');
      nem.setAttribute('role', 'img');
      nem.setAttribute('aria-label', t('board.nemesis'));
      const reb = h(doc, 'span', 'dh-brow__reb');
      const depth = h(doc, 'span', 'dh-brow__depth');
      add(el, rk, badge, hat, avatar, name, nem, reb, depth);
      rows.appendChild(el);
      const node: RowNode = {
        el,
        rank: new NumSlot(rk, (n) => String(n)),
        badge,
        badgeColor: -1,
        badgeText: new TextSlot(badge),
        avatar,
        avatarVis: new Vis(avatar),
        badgeVis: new Vis(badge),
        avatarUrl: null,
        hatVis: new Vis(hat),
        name: new TextSlot(name),
        lastName: '#',
        lastRaw: null,
        lastReb: -1,
        nem: new Vis(nem),
        reb: new TextSlot(reb),
        rebVis: new Vis(reb),
        depth: new NumSlot(depth, fmtDepth),
        you: new Flag(el, 'is-you'),
        pos: new VarSlot(el, '--i'),
        vis: new Vis(el),
      };
      node.avatarVis.set(false);
      node.hatVis.set(false);
      node.nem.set(false);
      node.rebVis.set(false);
      node.vis.set(false);
      this.nodes.push(node);
      this.order.push(0);
      this.placed.push(false);
      this.show.push(true);
    }
    const foot = h(doc, 'div', 'dh-board__foot');
    const rec = h(doc, 'span');
    const rb = h(doc, 'span');
    add(foot, rec, rb);
    add(this.el, head, rows, foot);
    parent.appendChild(this.el);
    this.rankTxt = new TextSlot(rank);
    this.recordTxt = new TextSlot(rec);
    this.rebTxt = new TextSlot(rb);
    this.compactFlag = new Flag(this.el, 'is-compact');
    this.rowsN = new VarSlot(rows, '--n');
    this.rowsN.set(ROWS);
    this.setCollapsed(collapsedByDefault);
  }

  /** Surface mode on or off (ui.ts, HUD rate). Leaving the lawn forgets a manual expand. */
  setCompact(on: boolean): void {
    if (!on) this.expandedHere = false;
    this.compact = on;
  }

  /** Compact rows are showing right now (tests). */
  get isCompact(): boolean {
    return this.compact && !this.expandedHere;
  }

  setCollapsed(on: boolean): void {
    this.collapsed = on;
    this.el.classList.toggle('is-collapsed', on);
    this.syncExpanded();
  }
  private head: HTMLButtonElement | null = null;
  private ariaExpanded = '';

  /**
   * aria-expanded is "true" only while the full board shows: collapsed and the 2-row compact lawn
   * view both read as "false", so the press from compact to full is announced (lead review).
   */
  private syncExpanded(): void {
    const v = !this.collapsed && !(this.compact && !this.expandedHere) ? 'true' : 'false';
    if (!this.head || v === this.ariaExpanded) return;
    this.ariaExpanded = v;
    this.head.setAttribute('aria-expanded', v);
  }

  /** Node index for a row id (assigned on first sight), or -1 when all 8 are taken. */
  private node(id: number): number {
    let idx = this.nodeOf.get(id);
    if (idx === undefined) {
      if (this.nodeOf.size >= ROWS) return -1;
      idx = this.nodeOf.size;
      this.nodeOf.set(id, idx);
    }
    return idx;
  }

  update(): void {
    const ctx = this.ctx;
    const st = ctx.state;
    let rows: readonly BoardRow[] = ctx.rivals.rows();
    if (!rows || rows.length === 0) {
      const f = this.fallbackRow;
      f.depth = ctx.player.depth();
      f.rebirths = st.rebirths;
      rows = this.fallbackRows;
    }
    const n = Math.min(ROWS, rows.length);
    // Insertion sort of indices by depth (desc), into a reused array: zero allocation.
    for (let i = 0; i < n; i++) {
      let j = i;
      const d = rows[i].depth;
      while (j > 0 && rows[this.order[j - 1]].depth < d) {
        this.order[j] = this.order[j - 1];
        j--;
      }
      this.order[j] = i;
    }
    for (let i = 0; i < ROWS; i++) this.placed[i] = false;
    // Compact (lawn): your row plus the nemesis, or the crew just ahead (just behind when you lead).
    const compact = this.compact && !this.expandedHere;
    this.compactFlag.set(compact);
    this.syncExpanded();
    let shown = n;
    if (compact) {
      let pr = -1;
      let nr = -1;
      for (let r = 0; r < n; r++) {
        const row = rows[this.order[r]];
        if (row.isPlayer) pr = r;
        else if (row.isNemesis && nr < 0) nr = r;
      }
      const other = nr >= 0 ? nr : pr > 0 ? pr - 1 : pr + 1 < n ? pr + 1 : -1;
      shown = 0;
      for (let r = 0; r < n; r++) {
        this.show[r] = pr < 0 || r === pr || r === other;
        if (this.show[r]) shown++;
      }
    }
    this.rowsN.set(compact ? Math.max(1, shown) : ROWS);
    let myRank = 0;
    let slot = 0;
    for (let r = 0; r < n; r++) {
      const row = rows[this.order[r]];
      if (compact && !this.show[r]) {
        if (row.isPlayer) myRank = r + 1;
        continue;
      }
      const idx = this.node(row.isPlayer ? -1 : row.id);
      if (idx < 0) continue;
      const nd = this.nodes[idx];
      this.placed[idx] = true;
      nd.vis.set(true);
      nd.pos.set(compact ? slot : r);
      slot++;
      nd.rank.set(r + 1);
      nd.depth.set(Math.floor(row.depth));
      nd.you.set(row.isPlayer);
      nd.nem.set(!row.isPlayer && row.isNemesis);
      if (row.isPlayer) {
        myRank = r + 1;
        // Name lookups (string building) only when the name changes (QA R3-02: nothing is built
        // at the HUD rate when nothing changed).
        if (row.name !== nd.lastRaw) {
          nd.lastRaw = row.name;
          const nm = row.name && row.name !== 'You' ? displayName(row.name) : t('board.you');
          nd.name.set(nm);
          nd.lastName = nm;
        }
        const url = row.avatarUrl ?? null;
        if (url !== nd.avatarUrl) {
          nd.avatarUrl = url;
          if (url) nd.avatar.src = url;
        }
        nd.avatarVis.set(!!url);
        nd.hatVis.set(!url);
        nd.badgeVis.set(false);
      } else {
        if (row.name !== nd.lastName) {
          nd.lastName = row.name;
          const dn = displayName(row.name);
          nd.name.set(dn);
          nd.badgeText.set(this.badgeOf.get(row.name) ?? initials(dn));
        }
        nd.avatarVis.set(false);
        nd.hatVis.set(false);
        nd.badgeVis.set(true);
      }
      if (nd.badgeColor !== row.color) {
        nd.badgeColor = row.color;
        nd.badge.style.setProperty('background', hex(row.color));
      }
      const rb = row.rebirths | 0;
      nd.rebVis.set(rb > 0);
      if (rb > 0 && rb !== nd.lastReb) nd.reb.set(rb === 1 ? '★' : '★' + rb);
      nd.lastReb = rb;
    }
    for (let i = 0; i < ROWS; i++) if (!this.placed[i]) this.nodes[i].vis.set(false);
    if (myRank !== this.lastRank || n !== this.lastTotal) {
      this.lastRank = myRank;
      this.lastTotal = n;
      this.rankTxt.set(myRank > 0 ? t('board.rank', { rank: myRank, total: n }) : '');
    }
    const rec = Math.floor(st.recordDepth);
    if (rec !== this.lastRecord) {
      this.lastRecord = rec;
      this.recordTxt.set(t('board.record', { depth: groupInt(rec) }));
    }
    if (st.rebirths !== this.lastReb) {
      this.lastReb = st.rebirths;
      this.rebTxt.set(t('board.rebirths', { n: st.rebirths }));
    }
  }
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase();
}
