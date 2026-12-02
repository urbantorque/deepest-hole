/**
 * Roadmap Phase 3, lane O stylesheet, appended after the main sheet (styles.ts injectStyles).
 * Scope every rule under .dh-ui; include its own prefers-reduced-motion overrides.
 *
 * Work Orders: the hub header's "Orders" button (the X button's height, so the header never
 * grows), the Inspector's clipboard in the tab pane (cream paper, his world, like his notes and
 * certificates; a red rubber "Signed" stamp like the grade and certificate stamps), and the
 * Museum's stamp book and keepsake shelf. Tokens and sizes follow styles.ts: 10 px inner radii,
 * pills for chips, .16em dark outlines, nothing below .92em of the root (nesting included).
 */
export const P3O_CSS = `
/* ---------- hub header: the Orders button ---------- */
.dh-ui .dh-ordbtn{position:relative;flex:none;gap:.35em;padding:0 .7em 0 .45em}
.dh-ui .dh-ordbtn .dh-ico{width:1.55em;height:1.55em}
.dh-ui .dh-ordbtn[aria-pressed="true"]{background:var(--panel-2);box-shadow:inset 0 0 0 .14em var(--accent),0 .22em 0 #1c130d}
.dh-ui .dh-ordbtn__badge{display:inline-flex;align-items:center;justify-content:center;min-width:1.5em;height:1.5em;padding:0 .3em;border-radius:999px;
background:var(--good);color:#10260f;border:.12em solid var(--edge);font-size:.92em;font-weight:900;line-height:1}
.dh-ui .dh-ordbtn__new{padding:.1em .45em;border-radius:999px;background:#bfe9ff;color:#0d2a3a;border:.12em solid var(--edge);font-size:.92em;font-weight:900;
text-transform:uppercase;letter-spacing:.05em;line-height:1.1}
/* Something to claim: the Best buy green ring, and a soft glow breathing on its own layer (opacity only). */
.dh-ui .dh-ordbtn.is-ready{box-shadow:0 0 0 .16em rgba(124,227,124,.85),0 .22em 0 #1c130d}
.dh-ui .dh-ordbtn.is-ready::after{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;box-shadow:0 0 1.2em .15em rgba(124,227,124,.5);
opacity:.35;animation:dh-ordglow 2.4s ease-in-out infinite}
@keyframes dh-ordglow{50%{opacity:1}}
.dh-ui.is-narrow .dh-ordbtn__label{display:none}

/* ---------- the Inspector's clipboard (hub pane) ---------- */
.dh-ui .dh-orders{display:flex;flex-direction:column;gap:.55em}
.dh-ui .dh-orders__head{display:flex;align-items:center;gap:.55em}
.dh-ui .dh-orders__face{width:2.6em;height:2.6em;flex:none}
.dh-ui .dh-orders__face svg{border-radius:8px}
.dh-ui .dh-orders__headtxt{flex:1;min-width:0}
.dh-ui .dh-orders__title{margin:0;font-size:1.1em;font-weight:900;line-height:1.15;color:var(--accent)}
.dh-ui .dh-orders__title:focus-visible{outline:3px solid #7fd3ff;outline-offset:2px;border-radius:4px}
.dh-ui .dh-orders__sub{font-size:.95em;font-weight:800;color:var(--ink-dim);text-wrap:pretty}
.dh-ui .dh-orders__tokens{flex:none;display:inline-flex;align-items:center;gap:.3em;padding:.12em .65em .12em .3em;border-radius:999px;background:#1a110b;
border:.13em solid var(--edge);font-weight:900}
.dh-ui .dh-orders__tokens .dh-ico{width:1.35em;height:1.35em}
.dh-ui .dh-orders__sheet{padding:.3em .65em .4em;border-radius:10px;background:var(--cream);color:var(--ink-dark);border:.16em solid var(--edge);
box-shadow:0 .22em 0 var(--cream-lip)}
.dh-ui .dh-orders__label{margin:.35em 0 .05em;font-size:.92em;font-weight:900;color:#3c6b8f;text-transform:uppercase;letter-spacing:.05em}
/* A row: tick box, the order and its meta, and an action column that keeps its width in every state. */
.dh-ui .dh-order{display:grid;grid-template-columns:auto minmax(0,1fr) 6em;gap:.2em .55em;align-items:center;padding:.4em .2em;border-top:.1em dashed rgba(42,26,12,.3)}
.dh-ui .dh-orders__label+.dh-order{border-top:0}
.dh-ui .dh-order.is-done{border-radius:8px;background:rgba(124,227,124,.2)}
.dh-ui .dh-order__box{display:flex;align-items:center;justify-content:center;width:1.35em;height:1.35em;border-radius:4px;border:.14em solid var(--ink-dark);background:#fffaf0}
.dh-ui .dh-order.is-done .dh-order__box,.dh-ui .dh-order.is-claimed .dh-order__box{background:var(--good)}
.dh-ui .dh-order.is-done .dh-order__box::after,.dh-ui .dh-order.is-claimed .dh-order__box::after{content:"";width:.32em;height:.62em;border:solid var(--ink-dark);
border-width:0 .16em .16em 0;transform:translateY(-.06em) rotate(45deg)}
.dh-ui .dh-order__body{min-width:0}
.dh-ui .dh-order__text{font-weight:800;line-height:1.25;text-wrap:pretty}
.dh-ui .dh-order__meta{display:flex;flex-wrap:wrap;align-items:center;gap:.25em .45em;margin-top:.3em}
.dh-ui .dh-order__bar{flex:1 1 4em;min-width:3.5em;max-width:10em;height:.6em;border-radius:999px;background:rgba(42,26,12,.14);border:.1em solid rgba(42,26,12,.4);overflow:hidden}
.dh-ui .dh-order__bar i{display:block;width:100%;height:100%;transform-origin:left;transform:scaleX(var(--p,0));background:linear-gradient(90deg,#ffc531,#7ce37c);
transition:transform .25s ease-out}
.dh-ui .dh-order__count{font-size:.95em;font-weight:900;color:#5a4128}
.dh-ui .dh-rchip{display:inline-flex;align-items:center;gap:.2em;padding:.06em .5em .06em .25em;border-radius:999px;background:var(--panel-2);color:var(--ink);
font-size:.92em;font-weight:900;line-height:1.2;white-space:nowrap}
.dh-ui .dh-rchip .dh-ico{width:1.1em;height:1.1em}
.dh-ui .dh-rchip--token{background:#3b2370;color:#e6d7ff}
.dh-ui .dh-rchip--stamp{padding:.06em .5em;background:#e0453a;color:#fff}
.dh-ui .dh-order.is-claimed .dh-order__text{color:#6a5640}
.dh-ui .dh-order.is-claimed .dh-order__bar,.dh-ui .dh-order.is-claimed .dh-order__count,.dh-ui .dh-order.is-claimed .dh-rchip{opacity:.6}
.dh-ui .dh-order__act{display:flex;align-items:center;justify-content:flex-end;min-width:0}
.dh-ui .dh-order__claim{min-width:5.4em;padding:0 .6em}
.dh-ui .dh-order__signed{display:inline-block;padding:.08em .45em;border:.16em solid #e0453a;border-radius:8px;color:#d0352b;font-weight:900;font-size:.95em;
letter-spacing:.08em;text-transform:uppercase;transform:rotate(-8deg)}
.dh-ui .dh-ordstamp-a{animation:dh-ordthump-a .45s cubic-bezier(.3,1.6,.5,1) both}
.dh-ui .dh-ordstamp-b{animation:dh-ordthump-b .45s cubic-bezier(.3,1.6,.5,1) both}
@keyframes dh-ordthump-a{0%{opacity:0;transform:rotate(-22deg) scale(2.2)}60%{opacity:1;transform:rotate(-6deg) scale(.92)}100%{transform:rotate(-8deg) scale(1)}}
@keyframes dh-ordthump-b{0%{opacity:0;transform:rotate(-22deg) scale(2.2)}60%{opacity:1;transform:rotate(-6deg) scale(.92)}100%{transform:rotate(-8deg) scale(1)}}
.dh-ui .dh-orders__foot{display:flex;flex-wrap:wrap;justify-content:space-between;gap:.3em .8em;font-size:.95em;font-weight:800;color:var(--ink-dim)}

/* ---------- Museum: the stamp book and the keepsake shelf ---------- */
.dh-ui .dh-mshelf{margin-top:.8em}
.dh-ui .dh-mstamps__hint{margin:-.15em 0 .45em;font-size:.95em;font-weight:700;color:var(--ink-dim)}
.dh-ui .dh-mstamps{display:grid;grid-template-columns:repeat(auto-fill,minmax(6.2em,1fr));gap:.45em}
.dh-ui .dh-mstamp{display:flex;align-items:center;justify-content:center;min-height:5.6em;padding:.4em;border-radius:999px;border:.16em dashed #7a6450;
background:rgba(0,0,0,.18);text-align:center}
.dh-ui .dh-mstamp__name{font-size:.92em;font-weight:900;line-height:1.1;letter-spacing:.03em;text-transform:uppercase;color:#8f7b66;overflow-wrap:anywhere}
.dh-ui .dh-mstamp.is-inked{border:.2em solid #e0453a;background:var(--cream);box-shadow:inset 0 0 0 .2em var(--cream),inset 0 0 0 .32em rgba(224,69,58,.55);
transform:rotate(-6deg)}
.dh-ui .dh-mstamp.is-inked:nth-child(3n+2){transform:rotate(4deg)}
.dh-ui .dh-mstamp.is-inked:nth-child(3n){transform:rotate(-2deg)}
.dh-ui .dh-mstamp.is-inked .dh-mstamp__name{color:#d0352b}
.dh-ui .dh-keep:not(.is-owned) .dh-tile__icon .dh-ico{filter:brightness(0) opacity(.5)}

@media (prefers-reduced-motion:reduce){
.dh-ui .dh-ordbtn.is-ready::after{animation:none!important}
.dh-ui .dh-ordstamp-a,.dh-ui .dh-ordstamp-b{animation-name:dh-rm-in!important}
.dh-ui .dh-order__bar i{transition:none!important}
}
`;
