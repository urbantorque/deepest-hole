/**
 * Roadmap Phase 4 (lane H) debug hooks, spread into window.__dh by src/main.ts ([P4-H debug]):
 *   __dh.hatch(kind?, rarity?, species?, sticker?)  play a hatch reveal without hatching anything
 *       (no pet, save, Work Order or Inspector line). kind: dirt | stone | crystal | void | fossil
 *       (default dirt); rarity 0..4 (default 4, Legendary); species: SPECIES index (default the
 *       egg's first species); sticker: force the 2D look. On the lawn with WebGL it is the 3D stage.
 *       Call it several times in a row to see the queue.
 *   __dh.portraits(show?)  the portrait bake's numbers (ready counts, ms per portrait, bytes); with
 *       show = true every portrait is laid out over the game on a checkerboard (click it to close).
 */
import type { Ctx } from '../core/context';
import { EGG_KINDS, type EggKind } from '../core/ids';
import { FINDS } from '../content/finds';
import { SPECIES } from '../pets/species';
import { portraitMeter } from './portraits';

export function showcaseDebug(ctx: Ctx) {
  return {
    hatch(kind: string = 'dirt', rarity = 4, species = -1, sticker = false) {
      const k = (EGG_KINDS as readonly string[]).indexOf(kind) >= 0 ? (kind as EggKind) : 'dirt';
      let sp = species;
      if (!(sp >= 0 && sp < SPECIES.length)) {
        sp = SPECIES.findIndex((s) => s.egg === k);
        if (sp < 0) sp = 0;
      }
      const r = Math.max(0, Math.min(4, Math.floor(rarity) || 0));
      ctx.bus.emit('hatch:preview', { kind: k, species: sp, rarity: r, sticker: !!sticker });
      return { kind: k, species: SPECIES[sp].key, rarity: r, sticker: !!sticker };
    },
    portraits(show = false) {
      const m = portraitMeter;
      const n = m.pets + m.finds;
      const stats = {
        pets: m.pets + ' / ' + SPECIES.length,
        finds: m.finds + ' / ' + FINDS.length,
        failed: m.failed,
        done: m.done,
        msTotal: Math.round(m.ms * 10) / 10,
        msPerPortrait: n + m.failed > 0 ? Math.round((m.ms / (n + m.failed)) * 10) / 10 : 0,
        msLongest: Math.round(m.maxMs * 10) / 10,
        msLongestCall: Math.round(m.maxPhaseMs * 10) / 10,
        idleCallbacks: m.slices,
        kb: Math.round(m.bytes / 102.4) / 10,
      };
      if (show && typeof document !== 'undefined') {
        const doc = document;
        const box = doc.createElement('div');
        box.style.cssText =
          'position:fixed;inset:12px;z-index:99;overflow:auto;padding:12px;border-radius:14px;display:grid;gap:6px;' +
          'grid-template-columns:repeat(auto-fill,minmax(96px,1fr));background:repeating-conic-gradient(#3a2a1e 0 25%,#2b1e15 0 50%) 0 0/24px 24px;' +
          'font:700 11px system-ui,sans-serif;color:#fff4e2;cursor:pointer';
        const tile = (url: string | null, label: string): void => {
          const c = doc.createElement('figure');
          c.style.cssText = 'margin:0;display:flex;flex-direction:column;align-items:center;gap:2px;text-align:center';
          if (url) {
            const img = doc.createElement('img');
            img.src = url;
            img.alt = label;
            img.width = 96;
            img.height = 96;
            c.appendChild(img);
          } else {
            const ph = doc.createElement('div');
            ph.style.cssText = 'width:96px;height:96px;border:1px dashed #e8d5b8;border-radius:10px';
            c.appendChild(ph);
          }
          const cap = doc.createElement('figcaption');
          cap.textContent = label;
          c.appendChild(cap);
          box.appendChild(c);
        };
        for (let i = 0; i < SPECIES.length; i++) tile(ctx.render.petPortrait(i), SPECIES[i].key);
        for (let i = 0; i < FINDS.length; i++) tile(ctx.render.findPortrait(i), FINDS[i].key);
        box.addEventListener('click', () => box.remove());
        doc.body.appendChild(box);
      }
      return stats;
    },
  };
}
