/**
 * Roadmap Phase 8 stylesheet: quicker surface visits, appended after the other lane sheets
 * (styles.ts injectStyles). Every rule is scoped under .dh-ui and follows styles.ts tokens:
 * packed-dirt plaques, hard-hat yellow as the one action accent, the stamp's own red ink, cream
 * ink, nothing under .92em of the root.
 *
 *  - Buy and ride down (hub.ts): shares the Sell button's cell, one of the two at a time, so the
 *    Ride down button beside it never moves. While nothing is affordable it reads "Saving up" and
 *    is disabled (the house disabled look: desaturated, no press).
 *  - The short stamp (panels/grade.ts GradeChip): a small red ring and the verdict slip in the
 *    top-left corner, where the HUD's plaque steps aside while the hub is open. Under the hub's
 *    own layer (z 4 < 5), above the world. It thumps in, smaller than the big stamp, and fades.
 *  - The big stamp's "Personal best" ribbon: hard-hat yellow, between the ring and the verdict;
 *    gone (no gap) on the first stamp ever.
 * prefers-reduced-motion: the chip and the ribbon fade in, no thump.
 */
export const P8_CSS = `
/* ---------- Roadmap Phase 8: Buy and ride down ---------- */
.dh-ui .dh-counter__main{display:flex;min-width:0}
.dh-ui .dh-counter__main>.dh-btn{flex:1 1 auto;min-width:0}
.dh-ui .dh-buyride .dh-sell__sub{opacity:.9}

/* ---------- the short stamp ---------- */
.dh-ui .dh-gchip{position:absolute;z-index:4;top:calc(var(--pad) + var(--sat));left:calc(var(--pad) + var(--sal));display:flex;align-items:center;gap:.6em;
max-width:min(20em,calc(100% - var(--dh-sheet-w,0px) - 2 * var(--pad) - var(--sal)));pointer-events:none;transition:opacity .25s,visibility 0s}
.dh-ui .dh-gchip.dh-off{transition:opacity .4s,visibility 0s .4s}
.dh-ui .dh-gchip__ring{flex:none;width:3.3em;height:3.3em;border-radius:999px;border:.26em solid #e0453a;background:rgba(255,248,230,.94);
display:flex;align-items:center;justify-content:center;color:#d0352b;transform:rotate(-12deg);
box-shadow:0 0 0 .14em rgba(255,248,230,.94),0 .22em 0 rgba(0,0,0,.35)}
.dh-ui .dh-gchip__letter{font-size:1.95em;font-weight:900;line-height:1}
.dh-ui .dh-gchip__verdict{min-width:0;padding:.35em .75em;border-radius:10px;background:var(--cream);color:var(--ink-dark);border:.16em solid var(--edge);
font-weight:900;line-height:1.2;box-shadow:0 .2em 0 rgba(0,0,0,.35);overflow-wrap:break-word}
.dh-ui .dh-gchip__verdict small{display:block;font-size:.92em;color:#3c6b8f;text-transform:uppercase;letter-spacing:.06em}
.dh-ui .dh-gchip-a .dh-gchip__ring{animation:dh-gthump-a .42s cubic-bezier(.3,1.6,.5,1) both}
.dh-ui .dh-gchip-b .dh-gchip__ring{animation:dh-gthump-b .42s cubic-bezier(.3,1.6,.5,1) both}
.dh-ui .dh-gchip-a .dh-gchip__verdict{animation:dh-gslip-a .3s .12s ease-out both}
.dh-ui .dh-gchip-b .dh-gchip__verdict{animation:dh-gslip-b .3s .12s ease-out both}
@keyframes dh-gthump-a{0%{opacity:0;transform:rotate(-24deg) scale(1.9)}60%{opacity:1;transform:rotate(-10deg) scale(.94)}100%{transform:rotate(-12deg) scale(1)}}
@keyframes dh-gthump-b{0%{opacity:0;transform:rotate(-24deg) scale(1.9)}60%{opacity:1;transform:rotate(-10deg) scale(.94)}100%{transform:rotate(-12deg) scale(1)}}
@keyframes dh-gslip-a{from{opacity:0;transform:translateX(-.6em)}to{opacity:1;transform:none}}
@keyframes dh-gslip-b{from{opacity:0;transform:translateX(-.6em)}to{opacity:1;transform:none}}

/* ---------- the big stamp's record ribbon ---------- */
.dh-ui .dh-stamp__best{padding:.22em .85em;border-radius:6px;background:var(--accent);color:var(--ink-dark);border:.14em solid var(--edge);
font-weight:900;text-transform:uppercase;letter-spacing:.08em;box-shadow:0 .18em 0 rgba(0,0,0,.35);transform:rotate(-3deg)}
.dh-ui .dh-stamp__best.dh-off{display:none}
.dh-ui .dh-stamp-a .dh-stamp__best{animation:dh-gbest-a .35s .3s cubic-bezier(.3,1.6,.5,1) both}
.dh-ui .dh-stamp-b .dh-stamp__best{animation:dh-gbest-b .35s .3s cubic-bezier(.3,1.6,.5,1) both}
@keyframes dh-gbest-a{from{opacity:0;transform:rotate(-3deg) scale(.6)}to{opacity:1;transform:rotate(-3deg) scale(1)}}
@keyframes dh-gbest-b{from{opacity:0;transform:rotate(-3deg) scale(.6)}to{opacity:1;transform:rotate(-3deg) scale(1)}}

@media (prefers-reduced-motion:reduce){
.dh-ui .dh-gchip-a .dh-gchip__ring,.dh-ui .dh-gchip-b .dh-gchip__ring,.dh-ui .dh-gchip-a .dh-gchip__verdict,.dh-ui .dh-gchip-b .dh-gchip__verdict,
.dh-ui .dh-stamp-a .dh-stamp__best,.dh-ui .dh-stamp-b .dh-stamp__best{animation-name:dh-rm-in!important}
}
`;
