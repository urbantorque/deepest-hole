/**
 * Lane D. World Depth Board (SPEC §8, §15 left side): 8 rows ranked by depth from
 * ctx.rivals.rows() (a LeaderboardSource), your row highlighted with your CrazyGames username and
 * avatar (or "You"), crew badges so rivals read as computer crews (never "online"), a nemesis
 * marker, animated row swaps (rows slide via a CSS transform on --i), record depth and rebirths.
 * Collapsible (collapsed by default on short touch screens).
 *
 * Compact by default, everywhere:
 *  - On the lawn (QA R2-31: at 1280x720 the full board hid the Museum and its plinths): your row
 *    and your nemesis (or the crew just ahead or behind), with their real ranks.
 *  - Underground (ROADMAP Phase 1: the full board covered a fifth of the width and a third of the
 *    height while digging): three rows with their real ranks, the crew just above you, you, and
 *    the crew just below (two rows when you lead or trail).
 *  - A rival passing you underground shows the full board for OVERTAKE_FULL_S, then it compacts
 *    again; the rows slide between their compact and real places. Your own passes do not open it:
 *    the crew you just passed is already the row below you, and early on you pass a crew every few
 *    seconds, so opening on those kept the board full (lead browser check, Phase 1).
 * Pressing the header cycles compact -> full -> collapsed -> compact. "Full" holds for the rest of
 * the session, lawn included (the player asked for the whole race); collapsing returns to compact.
 * Built once: 8 row nodes keyed by row id; updates at the HUD rate write only what changed.
 * Roadmap Phase 5 (lane W), shared fields: a lane a real player holds (row.real) shows their
 * CrazyGames username (or "Guest 1234") as written, never translated, with a hard-hat (they dig
 * like you) instead of a crew badge, and a hidden "player" label for screen readers; crews keep
 * their badges, so a crew is never mistaken for a person.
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
/** Seconds the full board shows after an overtake underground (ROADMAP Phase 1: "about 4 s"). */
export const OVERTAKE_FULL_S = 4;

/** Where the miner is (ui.ts sets it at the HUD rate): the lawn or anywhere else (digging, riding). */
export type BoardScene = 'lawn' | 'dig';
/** What the board shows right now. */
export type BoardView = 'full' | 'lawn' | 'dig';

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
  /** Lane W: a real player's row (hard-hat, raw name, the screen-reader "player" note). */
  real: Flag;
  realNote: Vis;
  wasReal: boolean;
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
  /** Lawn or underground (set by ui.ts each HUD tick). */
  private scene: BoardScene = 'lawn';
  /** The player pressed the header to the full board: it stays full for the session. */
  private pinnedFull = false;
  /** Seconds left of the full board after an overtake underground. */
  private burstLeft = 0;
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
      // compact -> full (for the session) -> collapsed -> compact. A full board that is only the
      // overtake burst counts as compact: the press keeps it full.
      if (this.collapsed) {
        this.pinnedFull = false;
        this.setCollapsed(false);
      } else if (!this.pinnedFull) {
        this.pinnedFull = true;
        this.burstLeft = 0;
      } else {
        this.pinnedFull = false;
        this.setCollapsed(true);
      }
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
      // Lane W: "player" for screen readers on a real player's row (the hard-hat is decorative).
      const realNote = h(doc, 'span', 'dh-sr', t('board.realPlayer'));
      const nem = icon(doc, ICON_FLAME, 'dh-ico dh-brow__nem');
      nem.setAttribute('aria-hidden', 'false');
      nem.setAttribute('role', 'img');
      nem.setAttribute('aria-label', t('board.nemesis'));
      const reb = h(doc, 'span', 'dh-brow__reb');
      const depth = h(doc, 'span', 'dh-brow__depth');
      add(el, rk, badge, hat, avatar, name, realNote, nem, reb, depth);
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
        real: new Flag(el, 'is-real'),
        realNote: new Vis(realNote),
        wasReal: false,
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
      node.realNote.set(false);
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

  /** Lawn or underground (ui.ts, HUD rate). Back on the lawn, an overtake burst ends. */
  setScene(scene: BoardScene): void {
    if (scene === 'lawn') this.burstLeft = 0;
    this.scene = scene;
  }

  /** HUD-rate timer step (seconds since the last pass). */
  tick(dt: number): void {
    if (this.burstLeft > 0) this.burstLeft = Math.max(0, this.burstLeft - (dt > 0 ? dt : 0));
  }

  /** 'rival:overtake': underground, a rival passing you shows the full race for a moment. */
  onOvertake(byPlayer: boolean): void {
    if (this.scene === 'dig' && !byPlayer) this.burstLeft = OVERTAKE_FULL_S;
  }

  /** What the board shows (collapsed or not): the full race, the lawn pair or the dig trio. */
  get view(): BoardView {
    if (this.pinnedFull) return 'full';
    if (this.scene === 'lawn') return 'lawn';
    return this.burstLeft > 0 ? 'full' : 'dig';
  }

  /** Compact rows are showing right now (tests). */
  get isCompact(): boolean {
    return this.view !== 'full';
  }

  get isCollapsed(): boolean {
    return this.collapsed;
  }

  setCollapsed(on: boolean): void {
    this.collapsed = on;
    this.el.classList.toggle('is-collapsed', on);
    this.syncExpanded();
  }
  private head: HTMLButtonElement | null = null;
  private ariaExpanded = '';

  /**
   * aria-expanded is "true" only while the full board shows: collapsed and the compact lawn and
   * dig views read as "false", so the press from compact to full is announced (lead review).
   */
  private syncExpanded(): void {
    const v = !this.collapsed && this.view === 'full' ? 'true' : 'false';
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
    const view = this.view;
    const compact = view !== 'full';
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
      shown = 0;
      if (view === 'lawn') {
        // Lawn: your row plus the nemesis, or the crew just ahead (just behind when you lead).
        const other = nr >= 0 ? nr : pr > 0 ? pr - 1 : pr + 1 < n ? pr + 1 : -1;
        for (let r = 0; r < n; r++) {
          this.show[r] = pr < 0 || r === pr || r === other;
          if (this.show[r]) shown++;
        }
      } else {
        // Digging: the crew just above you, you, the crew just below (no player row: the top 3).
        const lo = pr < 0 ? 0 : pr - 1;
        const hi = pr < 0 ? 2 : pr + 1;
        for (let r = 0; r < n; r++) {
          this.show[r] = r >= lo && r <= hi;
          if (this.show[r]) shown++;
        }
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
      const real = !row.isPlayer && row.real === true;
      nd.real.set(real);
      nd.realNote.set(real);
      if (real !== nd.wasReal) {
        // The lane changed hands (crew <-> player): the name and badge are rewritten below. A
        // username is never machine-translated by the browser; a crew name may be.
        nd.wasReal = real;
        nd.lastName = '#';
        if (real) nd.name.el.setAttribute('translate', 'no');
        else nd.name.el.removeAttribute('translate');
      }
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
      } else if (real) {
        // A real player: their name exactly as CrazyGames has it (never looked up as a string key).
        if (row.name !== nd.lastName) {
          nd.lastName = row.name;
          nd.name.set(row.name);
        }
        nd.avatarVis.set(false);
        nd.hatVis.set(true);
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
