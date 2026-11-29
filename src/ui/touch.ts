/**
 * Lane D. Touch controls (SPEC §2): large ◀ ▶ bottom-left / bottom-right (walk, or dig sideways
 * when blocked), the lift button top-right (the HUD one, enlarged; tagged touch-lift), and a
 * ▲ float button in the Void. All >= 48 px (68 px here). Hold-to-dig on the playfield itself is
 * handled by Lane B's input on the canvas. Buttons drive ctx.input.setVirtual().
 * No fullscreen button and no external links (SPEC §15).
 */
import type { Ctx } from '../core/context';
import { Flag, Vis, h, icon, testid } from './dom';
import { ICON_LEFT, ICON_RIGHT, ICON_UP } from './icons';
import { t } from './i18n';

type VKey = 'left' | 'right' | 'up';

export class TouchControls {
  readonly root: HTMLElement;
  private readonly rootVis: Vis;
  private readonly leftVis: Vis;
  private readonly rightVis: Vis;
  private readonly floatVis: Vis;
  readonly floatBtn: HTMLElement;
  private readonly held: Record<VKey, boolean> = { left: false, right: false, up: false };
  private readonly downFlags: Record<VKey, Flag>;

  constructor(
    private readonly ctx: Ctx,
    doc: Document,
    parent: HTMLElement,
    private readonly unlock: () => void,
    private readonly onFloat: () => void,
  ) {
    this.root = h(doc, 'div', 'dh-touchpad');
    const left = this.make(doc, 'left', 'dh-tbtn--left', ICON_LEFT, 'touch-left', t('touch.left'));
    const right = this.make(doc, 'right', 'dh-tbtn--right', ICON_RIGHT, 'touch-right', t('touch.right'));
    this.floatBtn = this.make(doc, 'up', 'dh-tbtn--float', ICON_UP, 'touch-float', t('touch.float'));
    this.root.appendChild(left);
    this.root.appendChild(right);
    this.root.appendChild(this.floatBtn);
    parent.appendChild(this.root);
    this.rootVis = new Vis(this.root);
    this.leftVis = new Vis(left);
    this.rightVis = new Vis(right);
    this.floatVis = new Vis(this.floatBtn);
    this.downFlags = { left: new Flag(left, 'is-down'), right: new Flag(right, 'is-down'), up: new Flag(this.floatBtn, 'is-down') };
    this.rootVis.set(false);
    this.floatVis.set(false);
  }

  private make(doc: Document, key: VKey, cls: string, ico: string, id: string, label: string): HTMLElement {
    const b = testid(doc.createElement('button'), id);
    (b as HTMLButtonElement).type = 'button';
    b.className = 'dh-btn dh-tbtn ' + cls;
    b.setAttribute('aria-label', label);
    b.appendChild(icon(doc, ico));
    const down = (ev: Event): void => {
      if ((ev as Event & { cancelable?: boolean }).cancelable !== false) ev.preventDefault();
      this.unlock();
      this.press(key, true);
      if (key === 'up') this.onFloat();
    };
    const up = (ev: Event): void => {
      if ((ev as Event & { cancelable?: boolean }).cancelable !== false) ev.preventDefault();
      this.press(key, false);
    };
    b.addEventListener('pointerdown', down);
    b.addEventListener('pointerup', up);
    b.addEventListener('pointercancel', up);
    b.addEventListener('pointerleave', up);
    b.addEventListener('lostpointercapture', up);
    b.addEventListener('contextmenu', (ev: Event) => ev.preventDefault());
    return b;
  }

  private press(key: VKey, down: boolean): void {
    if (this.held[key] === down) return;
    this.held[key] = down;
    this.downFlags[key].set(down);
    this.ctx.input.setVirtual(key, down);
  }

  releaseAll(): void {
    this.press('left', false);
    this.press('right', false);
    this.press('up', false);
  }

  update10(enabled: boolean, panelOpen: boolean): void {
    const p = this.ctx.player;
    const riding = p.lift.state !== 'none';
    const on = enabled && !panelOpen && !riding && p.mode !== 'autoWalk' && p.mode !== 'frozen';
    this.rootVis.set(on);
    if (!on) {
      this.releaseAll();
      return;
    }
    this.leftVis.set(true);
    this.rightVis.set(true);
    const voidRow = this.ctx.balance.layers[6].startDepth;
    const inVoid = !p.atSurface && p.y >= voidRow;
    this.floatVis.set(inVoid);
    if (!inVoid) this.press('up', false);
  }
}
