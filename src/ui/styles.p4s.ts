/**
 * Roadmap Phase 4, lane S stylesheet, appended after the main sheet and the Phase 3 sheets
 * (styles.ts injectStyles). Scope every rule under .dh-ui; include its own reduced-motion overrides.
 *
 * The docked hub sheet's surroundings (its own layout lives with the hub rules in styles.ts):
 *  - While it is open the UI root carries is-hub and --dh-sheet-w (the strip it covers, px, set by
 *    hub.ts): the left HUD (depth plaque, board) and the backpack bar step aside (the sheet carries
 *    the coins and the backpack), and toasts, banners, the surface bubble and cards centre on the
 *    open lawn instead of running under the sheet.
 *  - The lawn's signposts (hubSigns.ts): small wooden boards on posts, the props' own wood
 *    (#8a5a33, cream ink 5.4:1), hard-hat yellow for the place whose section shows. Placed with a
 *    transform from --sx/--sy (the post's foot) and --sdx (the board's slide inside the open lawn);
 *    the appear pop and the press nudge use the separate `translate` property, so they never
 *    fight the placement. Between HUD-rate updates a move eases over .1 s.
 *  - Pet and find portraits (ui/portrait.ts, lane H) at ~40-56 px in tiles, slots and the Journal.
 * Tokens follow styles.ts: 10 px inner radii, .16em dark outlines, nothing under .92em of the root.
 */
export const P4S_CSS = `
/* ---------- the sheet on short touch screens: 46 px targets (over 44) leave the pane room ---------- */
.dh-ui.is-touch.is-short .dh-hub{--tap:46px}
.dh-ui .dh-focusguard{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}

/* ---------- around the open sheet ---------- */
.dh-ui .dh-left,.dh-ui .dh-bc{transition:opacity .25s,visibility 0s}
.dh-ui.is-hub .dh-left,.dh-ui.is-hub .dh-bc{opacity:0;visibility:hidden;transition:opacity .2s,visibility 0s .2s}
.dh-ui.is-hub .dh-toasts{top:calc(var(--pad) + var(--sat));left:calc((100% - var(--dh-sheet-w,0px)) / 2);
width:min(24em,calc(100% - var(--dh-sheet-w,0px) - 2 * var(--pad) - var(--sal)))}
.dh-ui.is-hub .dh-banner{left:calc((100% - var(--dh-sheet-w,0px)) / 2);max-width:calc(100% - var(--dh-sheet-w,0px) - 2 * var(--pad) - 1em)}
.dh-ui.is-hub .dh-bubble.is-surface{top:auto;right:auto;left:calc(var(--pad) + var(--sal));bottom:calc(var(--pad) + var(--sab));transform:none;transform-origin:left bottom;
max-width:min(22em,calc(100% - var(--dh-sheet-w,0px) - 2 * var(--pad) - var(--sal)))}
.dh-ui.is-hub .dh-bubble.is-surface.dh-off{transform:translateY(.5em) scale(.94)}
.dh-ui.is-hub .dh-cards{right:calc(var(--dh-sheet-w,0px) + var(--pad) + var(--sar))}

/* ---------- the lawn's signposts ---------- */
.dh-ui .dh-signs{position:absolute;inset:0;overflow:hidden;pointer-events:none}
.dh-ui .dh-sign{position:absolute;left:0;top:0;margin:0;pointer-events:auto;min-height:max(var(--tap),2.6em);gap:.35em;padding:.1em .8em .1em .5em;
background:#8a5a33;color:var(--ink);border-radius:10px;box-shadow:0 .22em 0 #4f321b;
transform:translate(calc(var(--sx,0px) - 50% + var(--sdx,0px)),calc(var(--sy,0px) - 100% - 1.32em));
transition:opacity .2s .1s,translate .3s cubic-bezier(.2,.9,.3,1.3) .1s,visibility 0s,filter .15s}
.dh-ui .dh-sign.is-placed{transition:transform .1s linear,opacity .2s .1s,translate .3s cubic-bezier(.2,.9,.3,1.3) .1s,visibility 0s,filter .15s}
.dh-ui .dh-sign.dh-off{translate:0 .6em;transition:opacity .15s,translate .15s,visibility 0s .15s}
/* .dh-btn's press moves with transform: here it is the translate property (the transform places the sign). */
.dh-ui .dh-sign:active{transform:translate(calc(var(--sx,0px) - 50% + var(--sdx,0px)),calc(var(--sy,0px) - 100% - 1.32em));translate:0 .12em;box-shadow:0 .08em 0 #4f321b}
.dh-ui .dh-sign:focus-visible{outline:3px solid #7fd3ff;outline-offset:2px}
.dh-ui .dh-sign .dh-ico{width:1.35em;height:1.35em}
/* The post: from under the board down to the prop (it keeps pointing there when the board slides). */
.dh-ui .dh-sign::after{content:"";position:absolute;left:calc(50% - var(--sdx,0px));top:calc(100% + .16em);width:.42em;height:1.32em;margin-left:-.21em;
background:#5e3b20;border:.12em solid var(--edge);border-top:0;border-radius:0 0 .2em .2em;pointer-events:none}
.dh-ui .dh-sign.is-active{background:var(--accent);color:var(--ink-dark);box-shadow:0 .22em 0 var(--accent-lip)}
.dh-ui .dh-sign .dh-tab__dot{right:-.35em;top:-.35em;width:.75em;height:.75em}
.dh-ui .dh-sign.is-hint{position:absolute}

/* ---------- views inside the narrower sheet ---------- */
.dh-ui .dh-eggs{display:flex;flex-direction:column}
/* Orders button on short screens: the badge says it all while something waits, so "New" steps aside
   and the title keeps its room. */
.dh-ui.is-short .dh-ordbtn__badge:not(.dh-gone)~.dh-ordbtn__new{display:none}
.dh-ui.is-short .dh-hub .dh-rebirth__gerald{width:5.5em;height:5.5em}

/* ---------- portraits (lane H renders them; the element is opaque) ---------- */
.dh-ui .dh-jentry__pic{display:flex;align-items:center;justify-content:center;width:2.6em;height:2.6em;flex:none}
.dh-ui .dh-jentry__pic>*{width:100%;height:100%}
.dh-ui .dh-jentry.is-unfound .dh-jentry__pic>*{filter:brightness(0) opacity(.55)}
.dh-ui .dh-tile__icon.dh-tile__pic{width:3.3em;height:3.3em}
.dh-ui .dh-tile__icon.dh-tile__pic>*{width:2.85em;height:2.85em}

@media (prefers-reduced-motion:reduce){
.dh-ui .dh-modal.dh-hubwrap>.dh-hub{transition:none}
.dh-ui .dh-modal.dh-hubwrap.dh-off>.dh-hub{transform:none}
.dh-ui .dh-sign,.dh-ui .dh-sign.is-placed{transition:opacity .15s,visibility 0s}
.dh-ui .dh-sign.dh-off{translate:none}
.dh-ui .dh-sign:active{translate:none}
.dh-ui .dh-sign.is-hint{animation:none}
}
`;
