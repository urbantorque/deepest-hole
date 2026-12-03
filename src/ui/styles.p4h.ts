/**
 * Roadmap Phase 4, lane H stylesheet, appended after the main sheet and the Phase 3 sheets
 * (styles.ts injectStyles). Scope every rule under .dh-ui; include its own reduced-motion overrides.
 *
 * - Portraits (src/ui/portrait.ts): the model render fills the icon box it replaces.
 * - The hatch (src/ui/panels/hatch.ts), stage look: no backdrop over the 3D scene but a spotlight
 *   vignette that deepens with the build-up (--hx-dim), the hub sheet on the right (--dh-sheet-w)
 *   dims, and a caption card sits at the bottom of the uncovered part: the
 *   rarity build-up meter (one pip per rarity, lit in its colour as the light climbs), the egg and
 *   then the pet (rarity, name, ability), and one button (Skip, then Continue in the accent colour).
 *   The card's top band takes the current rarity colour (--rc). Sticker look (no WebGL): the same
 *   card, centred, with lane D's 2D stage on top.
 */
export const P4H_CSS = `
/* ---------- Roadmap Phase 4 (lane H): portraits ---------- */
.dh-ui .dh-portrait>.dh-portrait__img{display:block;width:100%;height:100%;object-fit:contain;pointer-events:none;-webkit-user-drag:none;user-select:none}

/* ---------- Roadmap Phase 4 (lane H): the hatch caption card ---------- */
.dh-ui .dh-hatchx-root{cursor:pointer}
.dh-ui .dh-hatchx-root.is-stage{background:none;align-items:flex-end;justify-content:center;
padding-right:calc(var(--pad) + var(--sar) + var(--dh-sheet-w,0px))}
.dh-ui .dh-hatchx-root.is-stage::before{content:"";position:absolute;top:0;right:0;bottom:0;width:var(--dh-sheet-w,0px);background:rgba(12,7,4,.45);pointer-events:none}
/* A spotlight on the pedestal: the lawn around it darkens a little more with each step of the build-up (--hx-dim). */
.dh-ui .dh-hatchx-root.is-stage::after{content:"";position:absolute;top:0;left:0;bottom:0;right:var(--dh-sheet-w,0px);pointer-events:none;
background:radial-gradient(ellipse 75% 85% at 50% 40%,rgba(12,7,4,0) 30%,rgba(12,7,4,.55) 100%);opacity:var(--hx-dim,.45);transition:opacity .35s}
.dh-ui .dh-hatchx{z-index:1;width:min(30em,100%);background:var(--panel-solid);overflow:visible;
display:grid;grid-template-columns:minmax(0,1fr) auto;grid-template-areas:"meter go" "text go";align-items:center;gap:.5em 1em;
padding:.8em .9em .8em 1em;text-align:left;
box-shadow:inset 0 .3em 0 var(--rc,rgba(255,244,226,.35)),0 .35em 0 rgba(0,0,0,.45)}
.dh-ui .dh-hatchx:focus{outline:none}
.dh-ui .dh-hatchx:focus-visible{outline:3px solid #7fd3ff;outline-offset:2px}
.dh-ui .dh-hatchx .dh-hatch__stage{grid-area:stage}
.dh-ui .dh-hatchx.is-stage .dh-hatch__stage{display:none}
.dh-ui .dh-hatchx.is-sticker{width:min(26em,100%);overflow:hidden;grid-template-columns:minmax(0,1fr);
grid-template-areas:"stage" "meter" "text" "go";justify-items:center;text-align:center}
.dh-ui .dh-hatchx.is-sticker.is-build .dh-hatch__beam{opacity:.35}
.dh-ui .dh-hatchx.is-sticker.is-reveal .dh-hatch__beam{opacity:.75}

/* The build-up meter: Common .. Legendary, each pip in its own rarity colour once the light reaches it. */
.dh-ui .dh-hatchx__meter{grid-area:meter;display:flex;gap:.3em;padding-top:.15em}
.dh-ui .dh-hatchx__pip{width:1.7em;height:.55em;border-radius:999px;background:rgba(255,244,226,.13);box-shadow:inset 0 0 0 .1em rgba(18,11,7,.85)}
.dh-ui .dh-hatchx__pip.is-on{background:var(--rc)}
.dh-ui .dh-hatchx__pip.is-top{animation:dh-hx-pip .45s cubic-bezier(.2,1.6,.4,1)}
@keyframes dh-hx-pip{0%{transform:scale(1.8,2.1)}100%{transform:none}}

/* Text: the egg before the reveal, the pet after it, stacked in one cell and cross-faded. */
.dh-ui .dh-hatchx__text{grid-area:text;display:grid;min-width:0}
.dh-ui .dh-hatchx__head,.dh-ui .dh-hatchx .dh-hatch__info{grid-area:1/1;min-width:0}
.dh-ui .dh-hatchx__head{display:flex;flex-direction:column;gap:.1em;transition:opacity .2s,visibility 0s}
.dh-ui .dh-hatchx.is-reveal .dh-hatchx__head{opacity:0;visibility:hidden;transition:opacity .2s,visibility 0s .2s}
.dh-ui .dh-hatchx__kicker{font-weight:800;color:var(--ink-dim)}
.dh-ui .dh-hatchx__egg{font-size:1.5em;font-weight:900;line-height:1.1}
.dh-ui .dh-hatchx .dh-hatch__info{min-height:0;align-items:flex-start;gap:.1em;transition:opacity .25s .12s}
.dh-ui .dh-hatchx .dh-hatch__name{line-height:1.1}
.dh-ui .dh-hatchx .dh-hatch__ability{color:var(--ink-dim);max-width:26em}
.dh-ui .dh-hatchx.is-sticker .dh-hatchx__head,.dh-ui .dh-hatchx.is-sticker .dh-hatch__info{align-items:center}

/* One button: Skip (cream) from 1 s, then Continue / Next egg in the accent colour. */
.dh-ui .dh-hatchx__go{grid-area:go;min-width:6.4em;margin:0}
.dh-ui .dh-hatchx.is-reveal .dh-hatchx__go{background:var(--accent);box-shadow:0 .22em 0 var(--accent-lip)}
.dh-ui .dh-hatchx.is-sticker .dh-hatchx__go{margin-top:.2em}

@media (prefers-reduced-motion:reduce){
.dh-ui .dh-hatchx__pip.is-top{animation:none}
.dh-ui .dh-hatchx-root>.dh-hatchx,.dh-ui .dh-hatchx-root.is-stage::after{transition:none}
.dh-ui .dh-hatchx__head,.dh-ui .dh-hatchx.is-reveal .dh-hatchx__head,.dh-ui .dh-hatchx .dh-hatch__info{transition-duration:.01ms;transition-delay:0s}
.dh-ui .dh-hatchx.is-sticker.is-build .dh-hatch__beam{animation:none}
}
/* Lead (browser pass): the lawn signposts (hubSigns.ts) hide while the 3D hatch plays on the pedestal. */
.dh-ui:has(.dh-hatchx-root.is-stage:not(.dh-off)) .dh-signs{visibility:hidden}
`;
