/**
 * Roadmap Phase 5, lane W. Hub section: the weekly World Depth Board (NEXT.md #2). Built only
 * while a World server is configured (ctx.online.enabled); the hub adds its rail tab then.
 *
 *  - Opening the section asks for the board (ctx.online.refreshBoard: skipped while a fetch from
 *    the last few seconds is fresh); nothing polls while it is closed.
 *  - This week's top rows (50) in one ordered list, your row highlighted, your rank line above the
 *    list, and your own row below it when you are outside the top rows.
 *  - Guests (no CrazyGames account signed in) read the board and get one line: sign in to join.
 *  - Loading shows placeholder rows the list's own shape; an error says so with a Try again button
 *    and keeps any rows already shown. When the week ends the countdown says so.
 * DOM is built once (51 row nodes); refresh() compares the board's version and rewrites rows only
 * when it changed; the countdown text changes once a minute.
 */
import type { WorldBoardView } from '../../core/contracts';
import { Flag, NumSlot, TextSlot, Vis, add, button, h, icon, testid } from '../dom';
import { ICON_HARDHAT } from '../icons';
import { t } from '../i18n';
import { groupInt } from '../logic/core';
import { fmtDepth, type Kit } from '../kit';
import type { HubTab } from '../hub';

const INK = '#1b120c';
/** The World section's glyph: a globe in the icon set's chunky outlined style (icons.ts conventions). */
export const ICON_GLOBE =
  `<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg" focusable="false">` +
  `<circle cx="16" cy="16" r="12.5" fill="#5fb7e8" stroke="${INK}" stroke-width="2.2"/>` +
  `<path d="M8.5 9.5 Q12 8 13.5 11 Q12 14.5 9 14 Q6.8 13 8.5 9.5 Z M17 6.5 Q21.5 6 24 10 Q22.5 12.5 19.5 12 Q16.5 10.5 17 6.5 Z ` +
  `M13 17 Q17.5 15.5 21 18 Q22 22.5 18 26 Q15.5 26.5 15 23 Q12.5 21 13 17 Z" fill="#7ce37c" stroke="${INK}" stroke-width="1.4" stroke-linejoin="round"/>` +
  `<ellipse cx="16" cy="16" rx="12.5" ry="12.5" fill="none" stroke="${INK}" stroke-width="2.2"/>` +
  `</svg>`;

/** Rows shown in the list (the server's BOARD_ROWS default). */
export const WORLD_ROWS = 50;
/** Placeholder rows while the first fetch runs. */
const SKELETON_ROWS = 8;

interface WorldRowNode {
  el: HTMLElement;
  rank: NumSlot;
  name: TextSlot;
  reb: TextSlot;
  rebVis: Vis;
  depth: NumSlot;
  you: Flag;
  skel: Flag;
  vis: Vis;
  aria: string;
}

/** "2d 5h", "5h 12m" or "12m" until `endsAt` (never under 1 minute). */
export function timeLeftText(ms: number): string {
  const mins = Math.max(1, Math.ceil(ms / 60000));
  const d = Math.floor(mins / 1440);
  const hrs = Math.floor((mins % 1440) / 60);
  const m = mins % 60;
  if (d > 0) return t('world.time.dh', { d, h: hrs });
  if (hrs > 0) return t('world.time.hm', { h: hrs, m });
  return t('world.time.m', { m });
}

export class WorldTab implements HubTab {
  readonly root: HTMLElement;
  private readonly rows: WorldRowNode[] = [];
  private readonly mine: WorldRowNode;
  private readonly mineWrap: Vis;
  private readonly resetsTxt: TextSlot;
  private readonly resetsVis: Vis;
  private readonly youTxt: TextSlot;
  private readonly youVis: Vis;
  private readonly guest: Flag;
  private readonly statusTxt: TextSlot;
  private readonly statusVis: Vis;
  private readonly retryVis: Vis;
  private readonly list: HTMLElement;
  private lastVersion = -1;
  private lastMinute = -1;
  private lastBusy: boolean | null = null;

  constructor(private readonly kit: Kit) {
    const doc = kit.doc;
    this.root = testid(h(doc, 'div', 'dh-world'), 'world-panel');

    const head = h(doc, 'div', 'dh-world__head');
    const text = h(doc, 'div', 'dh-world__headtxt');
    add(text, h(doc, 'h3', 'dh-h1', t('world.title')), h(doc, 'div', 'dh-sub', t('world.sub')));
    const resets = h(doc, 'div', 'dh-world__resets dh-num');
    add(head, icon(doc, ICON_GLOBE, 'dh-ico dh-world__globe'), text, resets);
    this.resetsTxt = new TextSlot(resets);
    this.resetsVis = new Vis(resets);
    this.resetsVis.set(false);

    // Your place, or the guest line. A polite live region: a new rank is announced once.
    const you = testid(h(doc, 'div', 'dh-world__you'), 'world-you');
    you.setAttribute('role', 'status');
    you.setAttribute('aria-live', 'polite');
    this.youTxt = new TextSlot(you);
    this.youVis = new Vis(you);
    this.youVis.set(false);
    this.guest = new Flag(you, 'is-guest');

    // Loading / error line with Try again.
    const status = testid(h(doc, 'div', 'dh-world__status'), 'world-status');
    const statusTxt = h(doc, 'span');
    const retry = button(doc, 'dh-btn--dark dh-world__retry', t('world.retry'), () => kit.ctx.online.refreshBoard(), kit.unlock);
    testid(retry, 'world-retry');
    add(status, statusTxt, retry);
    this.statusTxt = new TextSlot(statusTxt);
    this.statusVis = new Vis(status);
    this.statusVis.set(false);
    this.retryVis = new Vis(retry);
    this.retryVis.set(false);

    this.list = h(doc, 'ol', 'dh-world__list');
    this.list.setAttribute('aria-label', t('world.list'));
    for (let i = 0; i < WORLD_ROWS; i++) {
      const node = this.row(doc, 'li');
      this.list.appendChild(node.el);
      this.rows.push(node);
    }
    // Your row when you are below the top rows.
    const mineWrap = h(doc, 'div', 'dh-world__mine');
    mineWrap.setAttribute('aria-label', t('world.yourRow'));
    mineWrap.setAttribute('role', 'group');
    this.mine = this.row(doc, 'div', false);
    this.mine.you.set(true);
    this.mine.vis.set(true);
    this.mine.name.set(t('board.you'));
    mineWrap.appendChild(this.mine.el);
    testid(mineWrap, 'world-mine');
    this.mineWrap = new Vis(mineWrap);
    this.mineWrap.set(false);

    add(this.root, head, you, status, this.list, mineWrap);
  }

  private row(doc: Document, tag: string, usernames = true): WorldRowNode {
    const el = h(doc, tag, 'dh-wrow');
    const rank = h(doc, 'span', 'dh-wrow__rank dh-num');
    const hat = icon(doc, ICON_HARDHAT, 'dh-ico dh-wrow__hat');
    const name = h(doc, 'span', 'dh-wrow__name');
    // CrazyGames usernames: never machine-translated by the browser.
    if (usernames) name.setAttribute('translate', 'no');
    const reb = h(doc, 'span', 'dh-wrow__reb dh-num');
    const depth = h(doc, 'span', 'dh-wrow__depth dh-num');
    // The row reads as one sentence (aria-label); its parts are presentational.
    for (const part of [rank, name, reb, depth]) part.setAttribute('aria-hidden', 'true');
    add(el, rank, hat, name, reb, depth);
    const node: WorldRowNode = {
      el,
      rank: new NumSlot(rank, (n) => (n > 0 ? groupInt(n) : '')),
      name: new TextSlot(name),
      reb: new TextSlot(reb),
      rebVis: new Vis(reb),
      depth: new NumSlot(depth, (n) => (n >= 0 ? fmtDepth(n) : '')),
      you: new Flag(el, 'is-you'),
      skel: new Flag(el, 'is-skel'),
      vis: new Vis(el),
      aria: '',
    };
    node.vis.set(false);
    node.rebVis.set(false);
    return node;
  }

  private fill(nd: WorldRowNode, rank: number, name: string, depth: number, reb: number, you: boolean): void {
    nd.skel.set(false);
    nd.rank.set(rank);
    nd.name.set(name);
    nd.depth.set(depth);
    nd.rebVis.set(reb > 0);
    if (reb > 0) nd.reb.set(reb === 1 ? '★' : '★' + reb);
    nd.you.set(you);
    const aria =
      reb > 0
        ? t('world.rowAriaReb', { rank, name, depth: fmtDepth(depth), reb })
        : t('world.rowAria', { rank, name, depth: fmtDepth(depth) });
    if (aria !== nd.aria) {
      nd.aria = aria;
      nd.el.setAttribute('aria-label', aria);
    }
    nd.vis.set(true);
  }

  private skeleton(nd: WorldRowNode): void {
    nd.skel.set(true);
    nd.you.set(false);
    nd.rank.set(-1);
    nd.name.set('');
    nd.depth.set(-1);
    nd.rebVis.set(false);
    if (nd.aria !== '') {
      nd.aria = '';
      nd.el.removeAttribute('aria-label');
    }
    nd.vis.set(true);
  }

  private render(v: WorldBoardView): void {
    const first = v.count === 0 && (v.status === 'loading' || v.status === 'idle');
    // Rows: the board, or placeholder rows on the very first fetch.
    let youInTop = false;
    for (let i = 0; i < WORLD_ROWS; i++) {
      const nd = this.rows[i];
      if (i < v.count) {
        const r = v.rows[i];
        if (r.you) youInTop = true;
        this.fill(nd, r.rank, r.name, r.depth, r.rebirths, r.you);
      } else if (first && i < SKELETON_ROWS) this.skeleton(nd);
      else nd.vis.set(false);
    }
    // Loading / error / empty line.
    if (first) {
      this.statusTxt.set(t('world.loading'));
      this.statusVis.set(true);
      this.retryVis.set(false);
    } else if (v.status === 'error') {
      this.statusTxt.set(t('world.error'));
      this.statusVis.set(true);
      this.retryVis.set(!v.busy);
    } else if (v.status === 'ok' && v.count === 0) {
      this.statusTxt.set(t('world.empty'));
      this.statusVis.set(true);
      this.retryVis.set(false);
    } else this.statusVis.set(false);
    // Your place, or the guest line.
    if (v.guest === true) {
      this.youTxt.set(t('world.guest'));
      this.guest.set(true);
      this.youVis.set(true);
    } else if (v.you) {
      this.youTxt.set(t('world.you', { rank: groupInt(v.you.rank), total: groupInt(Math.max(v.total, v.you.rank)) }));
      this.guest.set(false);
      this.youVis.set(true);
    } else if (v.status === 'ok') {
      this.youTxt.set(t('world.youNone'));
      this.guest.set(false);
      this.youVis.set(true);
    } else this.youVis.set(false);
    // Your own row under the list when you are past the top rows.
    const below = !!v.you && !youInTop && v.you.rank > v.count && v.count > 0;
    if (below && v.you) this.fill(this.mine, v.you.rank, t('board.you'), v.you.depth, v.you.rebirths, true);
    this.mineWrap.set(below);
  }

  /** The countdown to the next board (rewritten once a minute). */
  private clock(v: WorldBoardView): void {
    if (!(v.endsAt > 0)) {
      this.resetsVis.set(false);
      return;
    }
    const left = v.endsAt - this.kit.ctx.clock.now();
    const minute = Math.max(0, Math.ceil(left / 60000));
    if (minute === this.lastMinute) return;
    this.lastMinute = minute;
    this.resetsTxt.set(t('world.resets', { time: timeLeftText(left) }));
    this.resetsVis.set(true);
  }

  onShow(): void {
    this.kit.ctx.online.refreshBoard();
  }

  refresh(): void {
    const v = this.kit.ctx.online.board();
    if (v.version !== this.lastVersion) {
      this.lastVersion = v.version;
      this.render(v);
    }
    if (v.busy !== this.lastBusy) {
      this.lastBusy = v.busy;
      this.list.setAttribute('aria-busy', v.busy ? 'true' : 'false');
    }
    this.clock(v);
  }
}
