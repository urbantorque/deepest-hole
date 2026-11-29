/**
 * Lane D. FTUE hint views (SPEC §13). Logic (once-only, conditions) is in logic/ftue.ts.
 *  - player hint: bouncing pill above the miner ("Hold Click or Space" / "Hold to dig", then
 *    "Gems in the walls: dig sideways", desktop "Hold ↑ to float"), positioned through
 *    render.worldToScreen at the HUD rate (pure maths, no layout reads).
 *  - lift hint: "Backpack full: ride up!" anchored under the pulsing lift button.
 *  - float hint (touch): anchored above the ▲ float button.
 * The Pickaxe highlight and the Eggs-tab hint live in the hub (hub.ts reads Ftue.isActive).
 */
import type { Ctx } from '../core/context';
import { TextSlot, VarSlot, Vis, add, h, icon } from './dom';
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
    add(lift, h(doc, 'span', 'dh-hint__box', t('hint.backpackFull')), icon(doc, ICON_UP, 'dh-ico dh-hint__arrow'));
    liftAnchor.appendChild(lift);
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

  update10(panelOpen: boolean): void {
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

    this.liftVis.set(f.isActive('backpackFull') && !blocked && !p.atSurface);
    const floatOn = f.isActive('float') && touch && !blocked;
    if (floatOn) this.floatTxt.set(t('hint.float.touch'));
    this.floatVis.set(floatOn);
  }
}
