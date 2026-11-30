/**
 * Lane D. FTUE hint views (SPEC §13). Logic (once-only, conditions) is in logic/ftue.ts.
 *  - player hint: bouncing pill above the miner ("Hold Click or Space" / "Hold to dig", then
 *    "Gems in the walls: dig sideways", desktop "Hold ↑ to float"), positioned through
 *    render.worldToScreen at the HUD rate (pure maths, no layout reads).
 *  - lift hint: "Backpack full: ride up!" anchored under the pulsing lift button (the first trip);
 *    from the second trip "Overflow full: new ore is lost. Ride up!" in the same place when the
 *    overflow fills (Roadmap Phase 2).
 *  - float hint (touch): anchored above the ▲ float button.
 * The Pickaxe highlight and the Eggs-tab hint live in the hub (hub.ts reads Ftue.isActive).
 */
import type { Ctx } from '../core/context';
import { Announcer, TextSlot, VarSlot, Vis, add, h, icon } from './dom';
import { ICON_DOWN, ICON_UP } from './icons';
import { t } from './i18n';
import type { Ftue } from './logic/ftue';

export class HintViews {
  private readonly player: HTMLElement;
  private readonly playerTxt: TextSlot;
  private readonly playerVis: Vis;
  private readonly hx: VarSlot;
  private readonly hy: VarSlot;
  private readonly liftVis: Vis;
  private readonly liftTxt: TextSlot;
  /** Always-rendered live region for the lift hint; the text it last announced. */
  private readonly liftLive: Announcer;
  private liftSaid = '';
  private readonly floatVis: Vis;
  private readonly floatTxt: TextSlot;
  private readonly pt = { x: 0, y: 0 };

  constructor(
    private readonly ctx: Ctx,
    doc: Document,
    parent: HTMLElement,
    liftAnchor: HTMLElement,
    private readonly ftue: Ftue,
    private readonly isTouch: () => boolean,
  ) {
    this.player = h(doc, 'div', 'dh-hint dh-off');
    this.player.setAttribute('role', 'status');
    const box = h(doc, 'span', 'dh-hint__box');
    add(this.player, box, icon(doc, ICON_DOWN, 'dh-ico dh-hint__arrow'));
    parent.appendChild(this.player);
    this.playerTxt = new TextSlot(box);
    this.playerVis = new Vis(this.player);
    this.playerVis.set(false);
    this.hx = new VarSlot(this.player, '--hx', 'px');
    this.hy = new VarSlot(this.player, '--hy', 'px');

    const lift = h(doc, 'div', 'dh-hint dh-hint--lift dh-off');
    // Announced when it appears (it says ore is being lost), through an always-rendered live region:
    // the hint itself toggles visibility (web-design-guidelines review, Roadmap Phase 2).
    this.liftLive = new Announcer(doc);
    liftAnchor.appendChild(this.liftLive.el);
    const liftBox = h(doc, 'span', 'dh-hint__box');
    add(lift, liftBox, icon(doc, ICON_UP, 'dh-ico dh-hint__arrow'));
    liftAnchor.appendChild(lift);
    this.liftTxt = new TextSlot(liftBox);
    this.liftTxt.set(t('hint.backpackFull'));
    this.liftVis = new Vis(lift);
    this.liftVis.set(false);

    const fl = h(doc, 'div', 'dh-hint dh-hint--float dh-off');
    const flBox = h(doc, 'span', 'dh-hint__box');
    add(fl, flBox, icon(doc, ICON_DOWN, 'dh-ico dh-hint__arrow'));
    this.floatEl = fl;
    this.floatTxt = new TextSlot(flBox);
    this.floatVis = new Vis(fl);
    this.floatVis.set(false);
  }

  /** The float hint is mounted by the touch controls (above the ▲ button). */
  readonly floatEl: HTMLElement;

  /**
   * overflowFull: the urgent "Overflow full: new ore is lost. Ride up!" is up (logic/rhythm.ts
   * TripHints, Roadmap Phase 2). It shares the lift anchor with the first trip's "Backpack full:
   * ride up!", which wins if both are up (they never are: one needs the overflow closed, one open).
   */
  update10(panelOpen: boolean, overflowFull = false): void {
    const f = this.ftue;
    const p = this.ctx.player;
    const touch = this.isTouch();
    const riding = p.lift.state !== 'none';
    const blocked = panelOpen || riding;

    let key: string | null = null;
    if (f.isActive('dig')) key = touch ? 'hint.dig.touch' : 'hint.dig.desktop';
    else if (f.isActive('sideways')) key = touch ? 'hint.sideways.touch' : 'hint.sideways.desktop';
    else if (f.isActive('float') && !touch) key = 'hint.float.desktop';

    if (key && !blocked && this.ctx.render.worldToScreen(p.renderX, p.renderY + 0.9, this.pt)) {
      this.playerTxt.set(t(key));
      this.hx.set(Math.round(this.pt.x));
      this.hy.set(Math.round(this.pt.y));
      this.playerVis.set(true);
    } else this.playerVis.set(false);

    const ftueLift = f.isActive('backpackFull');
    const liftOn = (ftueLift || overflowFull) && !blocked && !p.atSurface;
    const liftText = liftOn ? (ftueLift ? t('hint.backpackFull') : t('hint.overflowFull')) : '';
    if (liftOn) this.liftTxt.set(liftText);
    if (liftText !== this.liftSaid) {
      this.liftSaid = liftText;
      if (liftText) this.liftLive.say(liftText);
      else this.liftLive.clear();
    }
    this.liftVis.set(liftOn);
    const floatOn = f.isActive('float') && touch && !blocked;
    if (floatOn) this.floatTxt.set(t('hint.float.touch'));
    this.floatVis.set(floatOn);
  }
}
