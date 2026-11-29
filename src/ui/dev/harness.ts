/**
 * Lane D. Test harness: createUi() on the fake DOM with the lead's no-op systems (createTestCtx),
 * a recording gameplay gate and a projecting render stub. Never imported by production code.
 */
import type { Ctx } from '../../core/context';
import type { AdsApi } from '../../core/contracts';
import type { RewardedPlacement } from '../../core/ids';
import { createTestCtx } from '../../core/testing';
import { createUi, type UiImpl } from '../ui';
import { byTestId, fakeRoot, type FakeDocument, type FakeElement } from './fakeDom';

export interface Harness {
  ctx: Ctx;
  ui: UiImpl;
  doc: FakeDocument;
  root: FakeElement;
  gate: string[];
  calls: string[];
  frames(seconds: number, fps?: number): void;
  tid(id: string): FakeElement | null;
}

export function harness(opts: { adsVisible?: boolean; touch?: boolean; configure?: (ctx: Ctx, calls: string[]) => void } = {}): Harness {
  const ctx = createTestCtx();
  const gate: string[] = [];
  const calls: string[] = [];
  ctx.gameplay = { block: (r) => void gate.push('+' + r), unblock: (r) => void gate.push('-' + r), active: true, begin: () => {} };
  ctx.ads = {
    busy: false,
    adsHidden: false,
    hiddenReason: null,
    rewardedVisible: () => opts.adsVisible ?? false,
    cooldownLeftS: () => 0,
    requestRewarded: (p: RewardedPlacement, ok: () => void) => {
      calls.push('ad:' + p);
      ok();
    },
    forceErrors: () => {},
  } as AdsApi;
  // Project world -> screen 1:1 (x * 10 px) so world pops and hints can be placed.
  ctx.render.worldToScreen = (wx, wy, out) => {
    out.x = wx * 10;
    out.y = -wy * 10;
    return true;
  };
  if (opts.touch) (ctx.input as { isTouch: boolean }).isTouch = true;
  if (opts.configure) opts.configure(ctx, calls);
  const ui = createUi(ctx);
  ctx.ui = ui;
  const { doc, root, asHtml } = fakeRoot(1280, 720);
  ui.init(asHtml);
  return {
    ctx,
    ui,
    doc,
    root,
    gate,
    calls,
    frames(seconds: number, fps = 60): void {
      for (let i = 0; i < Math.round(seconds * fps); i++) ui.update(1 / fps);
    },
    tid: (id: string) => byTestId(root, id),
  };
}

/** First element carrying a class. */
export function byClass(root: FakeElement, cls: string): FakeElement | null {
  for (const e of root.walk()) if (e.classList.contains(cls)) return e;
  return null;
}

export function allByClass(root: FakeElement, cls: string): FakeElement[] {
  const out: FakeElement[] = [];
  for (const e of root.walk()) if (e.classList.contains(cls)) out.push(e);
  return out;
}
