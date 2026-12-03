/**
 * Roadmap Phase 5, lane W stylesheet, appended after the other lane sheets (styles.ts
 * injectStyles). Every rule is scoped under .dh-ui and follows styles.ts tokens: packed-dirt
 * panels, hard-hat yellow as the one accent, cream ink, 10 px inner radii, nothing under .92em.
 *
 *  - The World section (panels/world.ts): a head (globe, title, one line, the countdown pill),
 *    your place (yellow; the guest line in the notice style), then the week's top rows as one
 *    ordered list. Rows sit on alternate faint bands, not a hairline under each; your row wears
 *    the Depth Board's own "you" highlight. Placeholder rows breathe while the first fetch runs
 *    (opacity only; still under reduced motion).
 *  - Real players on the Depth Board (board.ts, row.real): hard-hat instead of a crew badge, name
 *    in full white like yours.
 *  - The rail with a fifth tab: tabs give up a little height so all five fit at 800x450.
 */
export const P5W_CSS = `
/* ---------- the rail with the World tab ---------- */
.dh-ui .dh-hub__rail.has-world{gap:.25em}
.dh-ui .dh-hub__rail.has-world .dh-rtab{min-height:max(var(--tap),3.1em)}
.dh-ui.is-touch.is-short .dh-hub__rail.has-world .dh-rtab{min-height:44px;padding:.15em .2em}

/* ---------- the World section ---------- */
.dh-ui .dh-world{display:flex;flex-direction:column;gap:.55em}
.dh-ui .dh-world__head{display:grid;grid-template-columns:auto minmax(0,1fr);column-gap:.6em;row-gap:.35em;align-items:center}
.dh-ui .dh-world__globe{width:2.4em;height:2.4em}
.dh-ui .dh-world__headtxt{min-width:0}
.dh-ui .dh-world__headtxt .dh-h1{font-size:1.3em}
.dh-ui .dh-world__resets{grid-column:1/3;justify-self:start;display:inline-flex;align-items:center;min-height:1.9em;padding:.1em .7em;border-radius:999px;
background:#1a110b;border:.13em solid var(--edge);color:var(--ink-dim);font-size:.92em;font-weight:900}
.dh-ui .dh-world__resets.dh-off{display:none}
.dh-ui .dh-world__you{padding:.5em .7em;border-radius:10px;background:rgba(255,197,49,.16);border:.13em solid var(--edge);
box-shadow:inset 0 0 0 .12em rgba(255,197,49,.45);font-weight:900;color:#fff}
.dh-ui .dh-world__you.is-guest{background:var(--panel-2);box-shadow:none;color:var(--ink)}
.dh-ui .dh-world__you.dh-off,.dh-ui .dh-world__status.dh-off,.dh-ui .dh-world__mine.dh-off{display:none}
.dh-ui .dh-world__status{display:flex;flex-wrap:wrap;align-items:center;gap:.5em .8em;color:var(--ink-dim);font-weight:800}
.dh-ui .dh-world__status .dh-off{display:none}
.dh-ui .dh-world__retry{min-height:var(--tap);margin-bottom:.22em}
.dh-ui .dh-world__list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:.12em}
.dh-ui .dh-world__mine{padding-top:.45em;border-top:.13em dashed rgba(232,213,184,.35)}

/* One board row: rank, hard-hat, name, stars, depth. */
.dh-ui .dh-wrow{display:flex;align-items:center;gap:.45em;min-height:2.1em;padding:.15em .55em;border-radius:8px;font-size:.97em}
.dh-ui .dh-wrow:nth-child(odd){background:rgba(255,241,208,.045)}
.dh-ui .dh-wrow.dh-off{display:none}
.dh-ui .dh-wrow .dh-off{display:none}
.dh-ui .dh-wrow__rank{flex:none;min-width:2.1em;text-align:right;color:var(--ink-dim);font-weight:900}
.dh-ui .dh-wrow__hat{width:1.35em;height:1.35em}
.dh-ui .dh-wrow__name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dh-ui .dh-wrow__reb{flex:none;color:#d7b8ff;font-weight:900}
.dh-ui .dh-wrow__depth{flex:none;font-weight:900}
.dh-ui .dh-wrow.is-you{background:rgba(255,197,49,.22);box-shadow:inset 0 0 0 .12em rgba(255,197,49,.65)}
.dh-ui .dh-wrow.is-you .dh-wrow__name{font-weight:900;color:#fff}
/* The top three keep the accent on their rank. */
.dh-ui .dh-world__list .dh-wrow:nth-child(-n+3):not(.is-skel) .dh-wrow__rank{color:var(--accent)}
/* Placeholder rows (first fetch): the row's own shape, a soft breathing bar where the name goes. */
.dh-ui .dh-wrow.is-skel .dh-wrow__hat{opacity:.25}
.dh-ui .dh-wrow.is-skel .dh-wrow__name{height:.8em;max-width:55%;border-radius:999px;background:rgba(255,241,208,.12);animation:dh-p5w-skel 1.4s ease-in-out infinite}
.dh-ui .dh-wrow.is-skel .dh-wrow__depth{width:3em;height:.8em;border-radius:999px;background:rgba(255,241,208,.08)}
@keyframes dh-p5w-skel{50%{opacity:.45}}

/* ---------- real players on the Depth Board (shared fields) ---------- */
.dh-ui .dh-brow.is-real .dh-brow__name{color:#fff}

@media (prefers-reduced-motion:reduce){
.dh-ui .dh-wrow.is-skel .dh-wrow__name{animation:none}
}
`;
