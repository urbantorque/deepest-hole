/**
 * Lane D. The one stylesheet for the DOM overlay (injected once as a single <style>).
 *
 * Art direction (SPEC §14/§15): chunky, bright, saturated, readable at 800x450. Dark "packed dirt"
 * plaques with thick dark outlines, hard-hat yellow as the single action accent, cream paper for
 * the Inspector's world (speech, notes, certificates), rarity colours only where they mean rarity.
 *
 * Scale: everything is in em off one root size that tracks the viewport (13.2 px at 800x450,
 * ~17 px at 1216x684, 18 px max), so no text drops below ~12 px: the smallest effective size is
 * 0.92 of the root, including nesting (a .95em row holding .97em badges), and no small-screen
 * rule shrinks text (QA R1-09; tests/d-ui.test.ts checks the sheet).
 * Hidden parts of rows, pairs and cards (dh-off) take no space; parked cards (dh-park) leave the
 * cards column's layout once they have slid out.
 * Shapes: outer panels 14 px radius, inner tiles and buttons 10 px, chips and round buttons pill.
 * Layers (z-index): 1 screen fx, 2 world pops, 3 HUD, 4 hints/cards/banners, 5 full panels,
 * 6 stamp/bubble/toasts (must read over the hub), 7 ad spinner.
 * Motion: transforms and opacity only; prefers-reduced-motion removes bounces, pulses and shakes.
 * Type: "DH Nunito" (src/ui/font.ts: the variable Latin subset inlined as woff2, SIL OFL 1.1)
 * first, the old rounded stack after it. Body 700; headings, labels and numbers 800-900.
 */
import { FONT_CSS } from './font';

import { P3G_CSS } from './styles.p3g';
import { P3O_CSS } from './styles.p3o';
import { P3P_CSS } from './styles.p3p';
import { P4H_CSS } from './styles.p4h';
import { P4S_CSS } from './styles.p4s';
import { P5W_CSS } from './styles.p5w'; // [P5-W]
import { P7F_CSS } from './styles.p7f';
import { P8_CSS } from './styles.p8';

export const CSS = `
/* Display font: Nunito (SIL Open Font License 1.1), shipped inline as "DH Nunito" (src/ui/font.ts). */
.dh-ui{--fs:clamp(13px,calc(min(1.6vh,0.9vw) + 6px),18px);font-size:var(--fs);line-height:1.2;
font-family:"DH Nunito",ui-rounded,"Arial Rounded MT Bold","Nunito","Segoe UI","Trebuchet MS",system-ui,sans-serif;font-weight:700;
color:var(--ink);--ink:#fff4e2;--ink-dim:#e8d5b8;--ink-dark:#2a1a0c;--edge:#120b07;--panel:rgba(36,24,16,.9);
--panel-solid:#2b1e15;--panel-2:#3f2d20;--panel-3:#523b2a;--accent:#ffc531;--accent-lip:#9c6a06;--cream:#fff1d0;
--cream-lip:#b38f62;--danger:#ff5a4a;--good:#7ce37c;--tap:2.9em;--pad:calc(.5em + 4px);
--sat:env(safe-area-inset-top,0px);--sar:env(safe-area-inset-right,0px);--sab:env(safe-area-inset-bottom,0px);--sal:env(safe-area-inset-left,0px);
--outline:0 .09em 0 var(--edge),.07em .07em 0 var(--edge),-.07em .07em 0 var(--edge),.07em -.07em 0 var(--edge),-.07em -.07em 0 var(--edge);
color-scheme:dark;-webkit-font-smoothing:antialiased;-webkit-user-select:none;user-select:none;-webkit-tap-highlight-color:transparent}
.dh-ui.is-touch{--tap:52px}
.dh-ui.is-capture{display:none!important}
.dh-ui.is-cinematic>*:not(.dh-cineskip):not(.dh-toasts){opacity:0!important;visibility:hidden!important;pointer-events:none!important;transition:opacity .3s,visibility 0s .3s}
.dh-cineskip{position:absolute;z-index:8;right:calc(var(--pad) + var(--sar));bottom:calc(var(--pad) + var(--sab));pointer-events:auto;min-height:48px;padding:0 1.1em}
.dh-ui *{box-sizing:border-box}
.dh-ui .dh-off{visibility:hidden!important;opacity:0!important;pointer-events:none!important}
.dh-ui .dh-gone{display:none!important}
.dh-ico{display:inline-flex;width:1.25em;height:1.25em;flex:none}
.dh-ico svg{width:100%;height:100%;display:block;overflow:visible}
.dh-num{font-variant-numeric:tabular-nums}
.dh-layer-abs{position:absolute;pointer-events:none}

/* ---------- buttons ---------- */
.dh-btn{appearance:none;-webkit-appearance:none;font:inherit;font-weight:900;color:var(--ink-dark);background:var(--cream);
border:.16em solid var(--edge);border-radius:10px;box-shadow:0 .22em 0 var(--cream-lip);min-height:var(--tap);padding:0 .85em;
display:inline-flex;align-items:center;justify-content:center;gap:.4em;white-space:nowrap;cursor:pointer;pointer-events:auto;
touch-action:manipulation;transition:transform .08s ease-out,box-shadow .08s ease-out,filter .15s;line-height:1.05;margin-bottom:.22em}
.dh-btn:active{transform:translateY(.17em);box-shadow:0 .05em 0 var(--cream-lip)}
.dh-btn:focus-visible{outline:3px solid #7fd3ff;outline-offset:2px}
.dh-btn--primary{background:var(--accent);box-shadow:0 .22em 0 var(--accent-lip)}
.dh-btn--primary:active{box-shadow:0 .05em 0 var(--accent-lip)}
.dh-btn--dark{background:var(--panel-3);color:var(--ink);box-shadow:0 .22em 0 #1c130d}
.dh-btn--dark:active{box-shadow:0 .05em 0 #1c130d}
.dh-btn.is-poor{background:#9c8d7c;color:#2a1d12;box-shadow:0 .22em 0 #5e5145}
.dh-btn[disabled]{cursor:default;filter:saturate(.25) brightness(.82)}
.dh-btn[disabled]:active{transform:none}
@media (hover:hover){.dh-btn:not([disabled]):hover{filter:brightness(1.07)}}
.dh-btn .dh-ico{width:1.3em;height:1.3em}
.dh-btn small{font-size:.92em;font-weight:800;opacity:.85}
.dh-iconbtn{width:var(--tap);padding:0;border-radius:999px;background:var(--panel-3);color:var(--ink);box-shadow:0 .2em 0 #1c130d}
.dh-iconbtn .dh-ico{width:1.45em;height:1.45em}

/* ---------- plaques ---------- */
.dh-plaque{background:var(--panel);border:.16em solid var(--edge);border-radius:14px;box-shadow:0 .2em 0 rgba(0,0,0,.35)}

/* ---------- top-left stats ---------- */
.dh-left{position:absolute;z-index:3;top:calc(var(--pad) + var(--sat));left:calc(var(--pad) + var(--sal));width:16.5em;
display:flex;flex-direction:column;gap:.45em;pointer-events:none}
.dh-stats{padding:.3em .7em .45em;display:grid;grid-template-columns:1fr auto;column-gap:.5em;align-items:end}
.dh-depth{font-size:2.35em;font-weight:900;letter-spacing:-.02em;line-height:1;text-shadow:var(--outline);grid-column:1/3}
.dh-depth small{font-size:.5em;margin-left:.08em;color:var(--ink-dim)}
.dh-layername{font-size:1em;font-weight:900;color:var(--accent);text-transform:uppercase;letter-spacing:.04em}
.dh-record{font-size:.92em;color:var(--ink-dim);text-align:right}
.dh-coins{grid-column:1/3;display:flex;align-items:center;gap:.35em;font-size:1.3em;font-weight:900;margin-top:.15em;
transform-origin:left center}
.dh-coins .dh-ico{width:1.15em;height:1.15em}
.dh-bump-a{animation:dh-bump-a .32s ease-out}.dh-bump-b{animation:dh-bump-b .32s ease-out}
@keyframes dh-bump-a{40%{transform:scale(1.16)}}@keyframes dh-bump-b{40%{transform:scale(1.16)}}
.dh-status{display:flex;flex-wrap:wrap;gap:.3em}
.dh-pill{display:inline-flex;align-items:center;gap:.3em;border-radius:999px;padding:.18em .6em .18em .35em;font-size:.92em;font-weight:900;
background:var(--panel);border:.14em solid var(--edge);white-space:nowrap}
.dh-pill .dh-ico{width:1.2em;height:1.2em}
.dh-pill--boost{background:#5a3f00;color:#ffe08a}
.dh-pill--worm{background:#20481f;color:#b9f5a8}
.dh-pill--guard{background:#123c55;color:#c4ecff}

/* ---------- board ---------- */
.dh-board{pointer-events:auto;overflow:hidden;--rowh:1.75em}
.dh-ui.is-short .dh-board{--rowh:1.5em}
.dh-board__head{all:unset;box-sizing:border-box;display:flex;align-items:center;gap:.4em;width:100%;padding:.35em .6em;cursor:pointer;
font-weight:900;font-size:.95em;color:var(--ink);min-height:2.2em}
.dh-ui.is-touch .dh-board__head{min-height:48px}
.dh-board__head:focus-visible{outline:3px solid #7fd3ff;outline-offset:-3px}
.dh-board__title{flex:1;text-transform:uppercase;letter-spacing:.05em;color:var(--ink-dim)}
.dh-board__rank{color:var(--accent)}
.dh-board__chev{width:1em;height:1em;transition:transform .2s}
.dh-board.is-collapsed .dh-board__chev{transform:rotate(-90deg)}
.dh-board__rows{position:relative;height:calc(var(--n,8) * var(--rowh));margin:0 .3em}
/* On the lawn: your row and your nemesis only, so the Museum and its plinths show (QA R2-31). */
.dh-board.is-compact .dh-board__foot{display:none}
.dh-board.is-collapsed .dh-board__rows,.dh-board.is-collapsed .dh-board__foot{display:none}
.dh-brow{position:absolute;left:0;right:0;top:0;height:var(--rowh);display:flex;align-items:center;gap:.35em;padding:0 .35em;
border-radius:8px;font-size:.95em;transform:translateY(calc(var(--i,0) * var(--rowh)));transition:transform .5s cubic-bezier(.2,.9,.3,1.15)}
.dh-brow .dh-off{display:none}
.dh-brow.is-you{background:rgba(255,197,49,.22);box-shadow:inset 0 0 0 .12em rgba(255,197,49,.65)}
.dh-brow__rank{width:1em;flex:none;text-align:right;color:var(--ink-dim);font-weight:900}
.dh-badge{display:inline-flex;align-items:center;justify-content:center;min-width:1.8em;height:1.42em;padding:0 .2em;flex:none;border-radius:999px;
font-size:.97em;line-height:1;font-weight:900;color:#1b120c;border:.12em solid var(--edge)}
.dh-brow__hat{width:1.55em;height:1.55em}
.dh-avatar{width:1.35em;height:1.35em;border-radius:999px;border:.12em solid var(--edge);flex:none;object-fit:cover}
.dh-brow__name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dh-brow.is-you .dh-brow__name{font-weight:900;color:#fff}
.dh-brow__nem{width:1.05em;height:1.05em}
.dh-brow__reb{color:#d7b8ff;flex:none}
.dh-brow__depth{font-weight:900;font-variant-numeric:tabular-nums;flex:none}
.dh-board__foot{display:flex;justify-content:space-between;gap:.5em;padding:.2em .7em .45em;font-size:.92em;color:var(--ink-dim)}

/* ---------- top-right cluster ---------- */
.dh-right{position:absolute;z-index:3;top:calc(var(--pad) + var(--sat));right:calc(var(--pad) + var(--sar));display:flex;flex-direction:column;
align-items:flex-end;gap:.5em;pointer-events:none}
.dh-right__row{display:flex;align-items:center;gap:.4em}
/* Under a full panel the top-right cluster is unclickable behind the backdrop: hide it so the panel's
   close button is the only round button up there (QA R1-18). */
.dh-ui.has-panel .dh-right{visibility:hidden}
.dh-chip{pointer-events:none;display:inline-flex;align-items:center;gap:.4em;max-width:17em;min-height:2.3em;padding:.2em .75em;border-radius:999px;
background:var(--panel);border:.15em solid var(--edge);font-weight:900;font-size:.95em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dh-chip span{overflow:hidden;text-overflow:ellipsis}
.dh-chip.is-live{background:#6b2f0a;color:#ffe2a0;box-shadow:0 0 0 .15em rgba(255,197,49,.5)}
.dh-chip.is-live.k-crystalRain{background:#3b2370;color:#e6d7ff}
.dh-chip.is-live.k-wormMigration{background:#5a1f33;color:#ffd0dc}
.dh-liftwrap{position:relative;pointer-events:none}
.dh-lift{flex-direction:column;gap:.1em;min-width:5.6em;min-height:4.6em;padding:.35em .6em;font-size:1em}
.dh-ui.is-touch .dh-lift{min-width:84px;min-height:84px}
.dh-lift .dh-ico{width:2.1em;height:2.1em}
.dh-lift__label{font-size:.95em;letter-spacing:.04em}
.dh-lift__key{font-size:.92em;opacity:.7}
.dh-ui.is-touch .dh-lift__key{display:none}
.dh-lift.is-full{animation:dh-pulse 0.9s ease-in-out infinite}
.dh-lift.is-rumble{background:var(--danger);color:#fff;box-shadow:0 .22em 0 #8a1d14;animation:dh-shake .32s linear infinite}
@keyframes dh-pulse{50%{transform:scale(1.09)}}
@keyframes dh-shake{25%{transform:translate(-2px,1px) rotate(-2deg)}75%{transform:translate(2px,-1px) rotate(2deg)}}

/* ---------- inspector bubble ---------- */
.dh-bubble{position:absolute;z-index:6;left:calc(var(--pad) + var(--sal));bottom:calc(var(--pad) + var(--sab));display:flex;align-items:flex-end;gap:.45em;
max-width:min(23em,31vw);pointer-events:none;transition:opacity .2s,transform .25s cubic-bezier(.2,.9,.3,1.3),visibility 0s;transform-origin:left bottom}
/* Landscape: the bubble ends left of the bottom-centre backpack column (min(24em,38vw) wide), with
   a gap; at 800x450 and 821x462 31vw ran ~11 px into the backpack bar (QA R3-23). */
@media (min-aspect-ratio:1/1){.dh-bubble{max-width:min(23em,31vw,calc(50vw - min(12em,19vw) - var(--pad) - var(--sal) - .6em))}}
.dh-bubble.dh-off{transform:translateY(.6em) scale(.92);transition:opacity .2s,transform .2s,visibility 0s .2s}
.dh-ui.is-touch .dh-bubble{bottom:calc(var(--pad) + var(--sab) + 96px)}
/* Wide touch screens (tablets): beside the ◀ button, not above it, so it clears the expanded
   board (QA R1-18); its width stops short of the bottom-centre backpack column. */
@media (min-width:960px){.dh-ui.is-touch .dh-bubble:not(.is-surface){left:calc(var(--pad) + var(--sal) + max(68px,4.9em) + 16px);
bottom:calc(var(--pad) + var(--sab) + 4px);max-width:min(23em,calc(50vw - 11em - max(68px,4.9em) - var(--pad) - 2.2em))}}
.dh-radio{position:relative;flex:none;width:3.5em;height:3.5em;border-radius:12px;border:.16em solid var(--edge);background:#2c3640;padding:.14em;
box-shadow:0 .18em 0 rgba(0,0,0,.4)}
.dh-radio::before{content:"";position:absolute;right:.45em;top:-1.05em;width:.22em;height:1em;background:#2c3640;border:.12em solid var(--edge);border-radius:3px}
.dh-radio .dh-ico{width:100%;height:100%}
.dh-radio svg{border-radius:8px}
.dh-speech{text-wrap:pretty;position:relative;background:var(--cream);color:var(--ink-dark);border:.16em solid var(--edge);border-radius:14px;padding:.45em .7em;
font-size:1.02em;font-weight:800;line-height:1.25;box-shadow:0 .18em 0 rgba(0,0,0,.35)}
.dh-speech::after{content:"";position:absolute;left:-.55em;bottom:.7em;width:.8em;height:.8em;background:var(--cream);border-left:.16em solid var(--edge);
border-bottom:.16em solid var(--edge);transform:rotate(45deg)}
.dh-speech__who{display:block;font-size:.92em;font-weight:900;color:#3c6b8f;text-transform:uppercase;letter-spacing:.05em;margin-bottom:.1em}
.dh-bubble.is-surface{left:50%;top:auto;bottom:calc(var(--pad) + var(--sab) + 4.4em);transform:translateX(-50%);max-width:min(26em,44vw);flex-direction:row;
transform-origin:center top}
.dh-bubble.is-surface.dh-off{transform:translateX(-50%) translateY(-.5em) scale(.94)}
.dh-ui.has-panel .dh-bubble.is-surface{top:auto;left:auto;bottom:calc(var(--pad) + var(--sab));right:calc(var(--pad) + var(--sar));transform:none;max-width:min(20em,34vw)}
.dh-ui.has-panel .dh-bubble.is-surface.dh-off{transform:translateY(.5em) scale(.94)}
/* Short screens (800x450, QA R2-09): beside the Inspector above the grass line, on the side away
   from the miner. ui.ts sets --bx/--by (the corner nearest him) from render.worldToScreen. */
.dh-ui.is-short:not(.has-panel) .dh-bubble.is-surface.is-anchored{left:auto;right:calc(100% - var(--bx));top:auto;bottom:calc(100% - var(--by));transform:none;
transform-origin:right bottom;max-width:min(19em,calc(var(--bx) - var(--pad) - var(--sal)))}
.dh-ui.is-short:not(.has-panel) .dh-bubble.is-surface.is-anchored.is-anchor-right{left:var(--bx);right:auto;transform-origin:left bottom;
max-width:min(19em,calc(100% - var(--bx) - var(--pad) - var(--sar)))}
.dh-ui.is-short:not(.has-panel) .dh-bubble.is-surface.is-anchored.dh-off{transform:translateY(.4em) scale(.94)}
.dh-bubble.is-surface .dh-radio{width:2.8em;height:2.8em}
.dh-bubble.is-surface .dh-radio::before{display:none}

/* ---------- bottom centre ---------- */
.dh-bc{position:absolute;z-index:3;left:50%;bottom:calc(var(--pad) + var(--sab));transform:translateX(-50%);width:min(24em,38vw);
display:flex;flex-direction:column;align-items:stretch;gap:.4em;pointer-events:none}
.dh-pack{padding:.3em .5em .4em;display:grid;grid-template-columns:auto 1fr auto;gap:.15em .45em;align-items:center}
.dh-pack .dh-ico{width:1.5em;height:1.5em;grid-row:1/3}
.dh-pack__label{font-size:.92em;color:var(--ink-dim);text-transform:uppercase;letter-spacing:.05em;font-weight:900}
.dh-pack__count{font-weight:900;font-variant-numeric:tabular-nums;text-align:right}
.dh-pack__bar{grid-column:2/4;display:flex;height:.85em;border-radius:999px;overflow:hidden;background:#1a110b;border:.12em solid var(--edge)}
.dh-pack__seg{flex:0 0 auto;flex-grow:0;height:100%;min-width:0;transition:flex-grow .25s ease-out}
.dh-pack__rest{flex:1 1 0;flex-grow:1}
.dh-pack.is-full{animation:dh-pulse-red .8s ease-in-out infinite}
.dh-pack.is-full .dh-pack__count{color:#ff8a7a}
/* Roadmap Phase 2 overflow: a hatched, dimmer part after the main bar (ore there is worth half),
   as wide as its capacity next to the main part's. Hidden (dh-gone) until the overflow opens. */
.dh-pack__over{flex:0 0 0;flex-grow:0;display:flex;height:100%;min-width:0;border-left:.12em solid var(--edge);
background:repeating-linear-gradient(-45deg,rgba(255,224,138,.12) 0 .18em,transparent .18em .36em)}
.dh-pack__ofill{flex:0 0 0;flex-grow:0;height:100%;min-width:0;opacity:.8;
background:repeating-linear-gradient(-45deg,#ffd877 0 .18em,#9c7a2a .18em .36em);transition:flex-grow .25s ease-out}
.dh-pack__orest{flex:0 0 0;flex-grow:0;min-width:0}
/* Full with the overflow open: the long label takes the row (the icon still says backpack) in calm
   amber; it turns red (and pulses) only when the overflow is full too and ore is being lost. */
.dh-pack.is-over .dh-pack__label{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.dh-pack.is-over .dh-pack__count{grid-column:2/4;color:#ffe08a}
.dh-pack.is-over.is-full .dh-pack__count{color:#ff8a7a}
@keyframes dh-pulse-red{50%{box-shadow:0 0 0 .25em rgba(255,90,74,.55),0 .2em 0 rgba(0,0,0,.35)}}
/* An ore gem landed (Phase 1): the bar and its icon tick. Own elements, so the pack's pulse and blink keep running. */
.dh-pack__bar.dh-tick-a{animation:dh-tickbar-a .26s ease-out}.dh-pack__bar.dh-tick-b{animation:dh-tickbar-b .26s ease-out}
@keyframes dh-tickbar-a{35%{transform:scale(1.03,1.5)}}@keyframes dh-tickbar-b{35%{transform:scale(1.03,1.5)}}
.dh-pack>.dh-ico.dh-tick-a{animation:dh-tickico-a .3s ease-out}.dh-pack>.dh-ico.dh-tick-b{animation:dh-tickico-b .3s ease-out}
@keyframes dh-tickico-a{35%{transform:scale(1.22) rotate(-8deg)}}@keyframes dh-tickico-b{35%{transform:scale(1.22) rotate(-8deg)}}
.dh-pack.is-blink-a{animation:dh-pblink-a .5s ease-out}.dh-pack.is-blink-b{animation:dh-pblink-b .5s ease-out}
@keyframes dh-pblink-a{30%{transform:scale(1.05);box-shadow:0 0 0 .3em rgba(255,90,74,.7)}}
@keyframes dh-pblink-b{30%{transform:scale(1.05);box-shadow:0 0 0 .3em rgba(255,90,74,.7)}}
.dh-heat{padding:.25em .5em;display:flex;align-items:center;gap:.45em}
.dh-heat .dh-ico{width:1.3em;height:1.3em}
.dh-heat__bar{flex:1;height:.8em;border-radius:999px;background:#1a110b;border:.12em solid var(--edge);overflow:hidden}
.dh-heat__fill{height:100%;width:100%;transform-origin:left center;transform:scaleX(var(--heat,0));background:linear-gradient(90deg,#ffb347,#ff5a1f);transition:transform .15s linear}
.dh-heat.is-hot .dh-heat__fill{background:linear-gradient(90deg,#ff7a2f,#ff2f2f)}
.dh-heat__txt{font-size:.92em;font-weight:900;white-space:nowrap}
.dh-combo{align-self:center;display:flex;align-items:center;gap:.4em;padding:.2em .8em;border-radius:999px;background:var(--panel);
border:.15em solid var(--edge);font-weight:900}
.dh-heat.dh-off,.dh-combo.dh-off{display:none}
/* Gerald's reveal: the camera holds on his face with the miner low in frame (QA R1-17). */
.dh-ui.is-reveal .dh-bc{opacity:0;visibility:hidden;transition:opacity .3s,visibility 0s .3s}
.dh-combo__mult{font-size:1.5em;color:var(--cc,#c9a7ff);text-shadow:var(--outline)}
.dh-combo__bar{width:4.5em;height:.55em;border-radius:999px;background:#1a110b;overflow:hidden}
.dh-combo__fill{height:100%;width:100%;transform-origin:left;transform:scaleX(var(--ct,0));background:var(--cc,#c9a7ff);transition:transform .1s linear}

/* ---------- screen fx ---------- */
.dh-fx{position:absolute;inset:0;z-index:1;pointer-events:none}
.dh-fx--heat{opacity:var(--heat,0);background:radial-gradient(ellipse at 50% 50%,transparent 52%,rgba(255,120,30,.38) 78%,rgba(255,70,10,.7) 100%);transition:opacity .3s}
.dh-fx--heat::after{content:"";position:absolute;inset:0;opacity:0;background:radial-gradient(ellipse at 50% 50%,transparent 60%,rgba(255,170,40,.5) 100%)}
.dh-fx--heat.is-hot::after{animation:dh-heatwave 1.6s ease-in-out infinite}
@keyframes dh-heatwave{50%{opacity:1}}
.dh-fx--rumble{background:radial-gradient(ellipse at 50% 50%,transparent 45%,rgba(255,30,20,.35) 75%,rgba(200,0,0,.7) 100%);
transition:opacity .2s,visibility 0s;animation:dh-rumblefx .45s ease-in-out infinite}
.dh-fx--rumble.dh-off{transition:opacity .3s,visibility 0s .3s}
@keyframes dh-rumblefx{50%{opacity:.55}}
/* Above the miner (who sits at ~37% height), never over him (QA R1-17); the lift button itself turns red. */
.dh-rumbleprompt{position:absolute;z-index:4;left:50%;top:22%;translate:-50% -50%;font-size:2.2em;font-weight:900;color:#fff;
text-shadow:var(--outline),0 0 .5em rgba(255,40,30,.8);letter-spacing:.03em;pointer-events:none;animation:dh-shake .28s linear infinite;white-space:nowrap}

/* ---------- world pops ---------- */
.dh-pops{position:absolute;inset:0;z-index:2;pointer-events:none;overflow:hidden}
/* Over a full panel the pops layer rises above it: the sell shower and burst play over the hub
   (they flew under its sheet before). Nothing in the world pops while a panel pauses the game. */
.dh-ui.has-panel .dh-pops{z-index:6}
.dh-pop{position:absolute;left:0;top:0;display:flex;flex-direction:column;align-items:center;opacity:0;white-space:nowrap;
font-weight:900;font-size:1.25em;color:var(--rc,#fff);text-shadow:var(--outline);will-change:transform,opacity}
.dh-pop__tag{font-size:.74em;letter-spacing:.06em;color:#fff}
.dh-pop.is-big{font-size:1.6em}
.dh-pop.is-coin{--rc:#ffc531}.dh-pop.is-good{--rc:#9cff8a}.dh-pop.is-warn{--rc:#ff8a7a}.dh-pop.is-info{--rc:#bfe9ff}.dh-pop.is-crystal{--rc:#d9b8ff}
/* Roadmap Phase 2: an overflow ore's pop (half value) is a little dimmer, its "HALF" tag amber. */
.dh-pop.is-half .dh-pop__val{opacity:.78}
.dh-pop.is-half .dh-pop__tag{color:#ffe08a}
.dh-pop-a{animation:dh-pop-a .95s cubic-bezier(.2,.8,.3,1) forwards}.dh-pop-b{animation:dh-pop-b .95s cubic-bezier(.2,.8,.3,1) forwards}
@keyframes dh-pop-a{0%{opacity:0;transform:translate(calc(var(--x) - 50%),calc(var(--y) - 30%)) scale(.5)}
15%{opacity:1;transform:translate(calc(var(--x) - 50%),calc(var(--y) - 80%)) scale(1.15)}
70%{opacity:1}100%{opacity:0;transform:translate(calc(var(--x) - 50%),calc(var(--y) - 50% - 2.6em)) scale(1)}}
@keyframes dh-pop-b{0%{opacity:0;transform:translate(calc(var(--x) - 50%),calc(var(--y) - 30%)) scale(.5)}
15%{opacity:1;transform:translate(calc(var(--x) - 50%),calc(var(--y) - 80%)) scale(1.15)}
70%{opacity:1}100%{opacity:0;transform:translate(calc(var(--x) - 50%),calc(var(--y) - 50% - 2.6em)) scale(1)}}
.dh-rainbow{background:linear-gradient(90deg,#ff5f6d,#ffc371,#7ce37c,#4a9dff,#c86bff);-webkit-background-clip:text;background-clip:text;color:transparent!important;
text-shadow:none!important;-webkit-text-stroke:.05em var(--edge)}
.dh-fly{position:absolute;left:0;top:0;opacity:0;width:1.4em;height:1.4em}
.dh-fly>i{display:block;width:100%;height:100%}
.dh-fly .dh-ico{width:100%;height:100%}
.dh-fly-a{animation:dh-flyx-a .75s linear var(--d,0ms) forwards}.dh-fly-b{animation:dh-flyx-b .75s linear var(--d,0ms) forwards}
.dh-fly-a>i{animation:dh-flyy-a .75s cubic-bezier(.45,-0.5,.8,.6) var(--d,0ms) forwards}.dh-fly-b>i{animation:dh-flyy-b .75s cubic-bezier(.45,-0.5,.8,.6) var(--d,0ms) forwards}
@keyframes dh-flyx-a{0%{opacity:1;transform:translateX(var(--x0))}90%{opacity:1}100%{opacity:0;transform:translateX(var(--x1))}}
@keyframes dh-flyx-b{0%{opacity:1;transform:translateX(var(--x0))}90%{opacity:1}100%{opacity:0;transform:translateX(var(--x1))}}
@keyframes dh-flyy-a{0%{transform:translateY(var(--y0)) scale(.7)}100%{transform:translateY(var(--y1)) scale(1)}}
@keyframes dh-flyy-b{0%{transform:translateY(var(--y0)) scale(.7)}100%{transform:translateY(var(--y1)) scale(1)}}
/* The sell burst (Phase 1): a big "+amount" that thumps up from the Sell button over the hub. */
.dh-pop.is-sell{--rc:#ffc531;font-size:2.4em}
.dh-pop.is-sell.dh-pop-a{animation:dh-popsell-a 1.25s cubic-bezier(.2,.9,.3,1.2) forwards}.dh-pop.is-sell.dh-pop-b{animation:dh-popsell-b 1.25s cubic-bezier(.2,.9,.3,1.2) forwards}
@keyframes dh-popsell-a{0%{opacity:0;transform:translate(calc(var(--x) - 50%),calc(var(--y) - 50%)) scale(.4)}
18%{opacity:1;transform:translate(calc(var(--x) - 50%),calc(var(--y) - 115%)) scale(1.2)}30%{transform:translate(calc(var(--x) - 50%),calc(var(--y) - 115%)) scale(1)}
75%{opacity:1}100%{opacity:0;transform:translate(calc(var(--x) - 50%),calc(var(--y) - 115% - 1em)) scale(1)}}
@keyframes dh-popsell-b{0%{opacity:0;transform:translate(calc(var(--x) - 50%),calc(var(--y) - 50%)) scale(.4)}
18%{opacity:1;transform:translate(calc(var(--x) - 50%),calc(var(--y) - 115%)) scale(1.2)}30%{transform:translate(calc(var(--x) - 50%),calc(var(--y) - 115%)) scale(1)}
75%{opacity:1}100%{opacity:0;transform:translate(calc(var(--x) - 50%),calc(var(--y) - 115% - 1em)) scale(1)}}
/* Ore gems flying to the backpack bar (Phase 1): above the HUD, so they land on the bar. The outer
   node moves along X, its <i> along Y (popping up out of the block, then down), the <b> is the gem. */
.dh-gems{position:absolute;inset:0;z-index:4;pointer-events:none;overflow:hidden}
.dh-gem{position:absolute;left:0;top:0;opacity:0;width:.95em;height:.95em;will-change:transform,opacity}
.dh-gem>i{display:block;width:100%;height:100%}
.dh-gem>i>b{display:block;width:100%;height:100%;border-radius:.2em;background:var(--rc,#fff);border:.14em solid var(--edge);
box-shadow:inset .14em .14em 0 rgba(255,255,255,.55);transform:rotate(45deg) scale(.82)}
.dh-gem.dh-r6>i>b{background:linear-gradient(135deg,#ff5f6d,#ffc371,#7ce37c,#4a9dff,#c86bff)}
/* An overflow ore's gem (Roadmap Phase 2) is dimmer, like the overflow part it lands in. */
.dh-gem.is-half>i>b{opacity:.65}
.dh-gem-a{animation:dh-gemx-a .55s linear forwards}.dh-gem-b{animation:dh-gemx-b .55s linear forwards}
.dh-gem-a>i{animation:dh-gemy-a .55s cubic-bezier(.3,-0.9,.75,.55) forwards}.dh-gem-b>i{animation:dh-gemy-b .55s cubic-bezier(.3,-0.9,.75,.55) forwards}
@keyframes dh-gemx-a{0%{opacity:1;transform:translateX(calc(var(--x0) - 50%))}88%{opacity:1}100%{opacity:0;transform:translateX(calc(var(--x1) - 50%))}}
@keyframes dh-gemx-b{0%{opacity:1;transform:translateX(calc(var(--x0) - 50%))}88%{opacity:1}100%{opacity:0;transform:translateX(calc(var(--x1) - 50%))}}
@keyframes dh-gemy-a{0%{transform:translateY(calc(var(--y0) - 50%)) scale(1.25)}100%{transform:translateY(calc(var(--y1) - 50%)) scale(.7)}}
@keyframes dh-gemy-b{0%{transform:translateY(calc(var(--y0) - 50%)) scale(1.25)}100%{transform:translateY(calc(var(--y1) - 50%)) scale(.7)}}

/* ---------- toasts, banners, reward ---------- */
.dh-toasts{position:absolute;z-index:6;top:calc(var(--pad) + var(--sat));left:50%;width:min(24em,46vw);transform:translateX(-50%);pointer-events:none}
.dh-toast{position:absolute;left:0;right:0;top:0;display:flex;align-items:center;justify-content:center;gap:.4em;padding:.4em .8em;border-radius:14px;
background:var(--panel-solid);border:.15em solid var(--edge);font-weight:900;text-align:center;box-shadow:0 .2em 0 rgba(0,0,0,.4);
transform:translateY(calc(var(--slot,0) * 2.9em));transition:transform .25s cubic-bezier(.2,.9,.3,1.2),opacity .2s,visibility 0s}
.dh-toast.dh-off{transform:translateY(calc(var(--slot,0) * 2.9em - .6em));transition:transform .2s,opacity .2s,visibility 0s .2s}
/* Short or narrow screens (800x450, 821x462; QA R2-12): under the top HUD row and between the left
   column and the lift, so a toast never covers the event chip; back in the top band over a panel
   (clear of its close button). Toasts wait out a big banner there (ui.ts). */
.dh-ui.is-short .dh-toasts,.dh-ui.is-narrow .dh-toasts{top:calc(var(--pad) + var(--sat) + var(--tap) + .7em);
width:max(13em,min(24em,calc(100% - 2 * (var(--pad) + var(--sal) + 16.5em + .45em))))}
.dh-ui.is-short.has-panel .dh-toasts,.dh-ui.is-narrow.has-panel .dh-toasts{top:calc(var(--pad) + var(--sat))}
.dh-ui.is-short .dh-toast{transform:translateY(calc(var(--slot,0) * 3.5em))}
.dh-ui.is-short .dh-toast.dh-off{transform:translateY(calc(var(--slot,0) * 3.5em - .6em))}
.dh-toast.t-good{background:#1f4a22;color:#d4ffc8}
.dh-toast.t-epic{background:#3d1f63;color:#f1e2ff;box-shadow:0 0 0 .15em rgba(180,92,255,.6),0 .2em 0 rgba(0,0,0,.4)}
.dh-toast.t-warn{background:#5a1d14;color:#ffd8d0}
/* Big banners stay inside the band between the left column (depth panel and board, 16.5em) and
   its mirror on the right, so they never cross the depth panel, the board or the lift (QA R3-22:
   "HERE COMES WENDY" ran over the depth panel at 800x450 and 821x462). A long title shrinks to fit:
   --bn is its length in characters (Banners), ~.75em per character, .8 with a margin; past that it
   wraps rather than overlap. */
.dh-banner{position:absolute;z-index:4;left:50%;top:21%;transform:translate(-50%,-50%);text-align:center;pointer-events:none;width:max-content;
max-width:calc(100% - 2 * (var(--pad) + max(var(--sal),var(--sar)) + 17.1em))}
.dh-banner__main{display:block;font-size:clamp(1.4em,calc((100vw - 2 * (var(--pad) + max(var(--sal),var(--sar)) + 17.1em)) / (var(--bn,8) * .8)),2.7em);
font-weight:900;letter-spacing:.04em;line-height:1.15;color:#fff;text-shadow:var(--outline),0 .12em .3em rgba(0,0,0,.5);text-wrap:balance}
.dh-banner__sub{display:inline-block;margin-top:.2em;font-size:1.05em;font-weight:900;padding:.15em .7em;border-radius:999px;background:var(--panel);border:.14em solid var(--edge);
text-wrap:balance}
.dh-banner.is-record .dh-banner__main{color:var(--accent)}
.dh-banner-a{animation:dh-banner-a 2.4s ease-out forwards}.dh-banner-b{animation:dh-banner-b 2.4s ease-out forwards}
@keyframes dh-banner-a{0%{opacity:0;transform:translate(-50%,-50%) scale(1.6)}10%{opacity:1;transform:translate(-50%,-50%) scale(.95)}16%{transform:translate(-50%,-50%) scale(1)}
82%{opacity:1}100%{opacity:0;transform:translate(-50%,-60%) scale(1)}}
@keyframes dh-banner-b{0%{opacity:0;transform:translate(-50%,-50%) scale(1.6)}10%{opacity:1;transform:translate(-50%,-50%) scale(.95)}16%{transform:translate(-50%,-50%) scale(1)}
82%{opacity:1}100%{opacity:0;transform:translate(-50%,-60%) scale(1)}}
/* Gerald's title during his face shot (QA R3-28): low, in the backpack column's slot (.is-reveal
   hides that column), so it never crosses his eyes and stays clear of the Inspector's bubble. */
.dh-caption{position:absolute;z-index:4;left:50%;bottom:calc(var(--pad) + var(--sab));transform:translateX(-50%);width:max-content;max-width:min(24em,38vw);
text-align:center;pointer-events:none}
.dh-ui.is-touch .dh-caption{max-width:min(22em,calc(100vw - 2 * max(68px,4.9em) - 4em))}
.dh-caption__main{display:block;font-size:clamp(1.4em,calc(min(24em,38vw) / (var(--bn,8) * .8)),2.2em);font-weight:900;letter-spacing:.04em;line-height:1.1;color:#fff;
text-shadow:var(--outline),0 .12em .3em rgba(0,0,0,.5)}
.dh-caption__sub{display:inline-block;margin-top:.15em;font-size:.95em;font-weight:900;padding:.12em .6em;border-radius:999px;background:var(--panel);border:.14em solid var(--edge);
text-wrap:balance}
.dh-caption-a{animation:dh-caption-a 3s ease-out forwards}.dh-caption-b{animation:dh-caption-b 3s ease-out forwards}
@keyframes dh-caption-a{0%{opacity:0;transform:translate(-50%,.6em)}12%{opacity:1;transform:translate(-50%,0)}85%{opacity:1}100%{opacity:0;transform:translate(-50%,0)}}
@keyframes dh-caption-b{0%{opacity:0;transform:translate(-50%,.6em)}12%{opacity:1;transform:translate(-50%,0)}85%{opacity:1}100%{opacity:0;transform:translate(-50%,0)}}
.dh-reward{position:absolute;z-index:6;left:50%;top:44%;transform:translate(-50%,-50%);pointer-events:none;display:flex;align-items:center;gap:.5em;
font-size:1.7em;font-weight:900;color:var(--accent);text-shadow:var(--outline);white-space:nowrap;opacity:0}
.dh-reward .dh-ico{width:1.6em;height:1.6em}
.dh-reward-a{animation:dh-reward-a 1.6s cubic-bezier(.2,.9,.3,1.2) forwards}.dh-reward-b{animation:dh-reward-b 1.6s cubic-bezier(.2,.9,.3,1.2) forwards}
@keyframes dh-reward-a{0%{opacity:0;transform:translate(-50%,-50%) scale(.3) rotate(-8deg)}18%{opacity:1;transform:translate(-50%,-50%) scale(1.15) rotate(3deg)}
30%{transform:translate(-50%,-50%) scale(1) rotate(0)}80%{opacity:1}100%{opacity:0;transform:translate(-50%,-90%) scale(1)}}
@keyframes dh-reward-b{0%{opacity:0;transform:translate(-50%,-50%) scale(.3) rotate(-8deg)}18%{opacity:1;transform:translate(-50%,-50%) scale(1.15) rotate(3deg)}
30%{transform:translate(-50%,-50%) scale(1) rotate(0)}80%{opacity:1}100%{opacity:0;transform:translate(-50%,-90%) scale(1)}}
.dh-mechhint{align-self:center;max-width:100%;text-align:center;padding:.35em .9em;border-radius:14px;background:#1d3b52;color:#dff3ff;border:.15em solid var(--edge);
font-weight:900;box-shadow:0 .2em 0 rgba(0,0,0,.35);transition:opacity .25s,transform .25s,visibility 0s}
.dh-mechhint.dh-off{transform:translateY(.5em);transition:opacity .25s,transform .25s,visibility 0s .25s}
.dh-mechhint b{color:var(--accent)}

/* ---------- FTUE hints ---------- */
.dh-hint{position:absolute;z-index:4;left:0;top:0;pointer-events:none;display:flex;flex-direction:column;align-items:center;gap:.15em;
transform:translate(calc(var(--hx,50vw) - 50%),calc(var(--hy,60vh) - 100%));transition:opacity .25s,visibility 0s}
.dh-hint.dh-off{transition:opacity .25s,visibility 0s .25s}
.dh-hint__box{padding:.4em .9em;border-radius:999px;background:var(--accent);color:var(--ink-dark);border:.16em solid var(--edge);font-weight:900;font-size:1.12em;
white-space:nowrap;box-shadow:0 .2em 0 var(--accent-lip);animation:dh-bounce 1.1s ease-in-out infinite}
.dh-hint__arrow{width:1.4em;height:1.4em;color:var(--accent);filter:drop-shadow(0 .1em 0 var(--edge));animation:dh-bounce 1.1s ease-in-out infinite}
.dh-hint.is-up{flex-direction:column-reverse}
@keyframes dh-bounce{50%{transform:translateY(-.35em)}}
.dh-hint--lift{position:absolute;left:auto;right:0;top:100%;margin-top:.5em;transform:none;flex-direction:column-reverse;align-items:flex-end}
.dh-hint--lift .dh-hint__arrow{margin-right:1.6em}
.dh-hint--lift .dh-hint__box{white-space:normal;max-width:min(17em,42vw);text-wrap:balance;text-align:right}
.dh-hint--float{position:absolute;left:auto;top:auto;right:0;bottom:100%;margin-bottom:.4em;transform:none;align-items:flex-end}
/* Above its tab, in the header strip, never over the shop tiles below (QA R1-13). .97em of a .95em tab. */
.dh-tabhint{position:absolute;left:50%;bottom:calc(100% + .3em);translate:-50% 0;z-index:2;padding:.3em .7em;border-radius:999px;background:var(--accent);
color:var(--ink-dark);border:.15em solid var(--edge);font-size:.97em;font-weight:900;white-space:nowrap;pointer-events:none;animation:dh-bounce 1.1s ease-in-out infinite}
.is-hint{position:relative;animation:dh-hintglow 1.1s ease-in-out infinite}
@keyframes dh-hintglow{50%{box-shadow:0 0 0 .3em rgba(255,197,49,.85),0 .2em 0 rgba(0,0,0,.3)}}

/* ---------- cards (find / room / certificate / fossil set / return) ---------- */
.dh-cards{position:absolute;z-index:4;right:calc(var(--pad) + var(--sar));top:52%;transform:translateY(-50%);width:min(19em,34vw);
display:flex;flex-direction:column;gap:.5em;pointer-events:none}
.dh-cards>.dh-park{position:absolute;top:0;right:0;width:100%}
.dh-card .dh-off,.dh-return .dh-off{display:none}
.dh-card{pointer-events:auto;cursor:pointer;display:grid;grid-template-columns:auto 1fr;gap:.2em .6em;align-items:center;padding:.6em .75em;border-radius:14px;
background:var(--cream);color:var(--ink-dark);border:.16em solid var(--edge);box-shadow:0 .22em 0 rgba(0,0,0,.4);
transition:transform .3s cubic-bezier(.2,.9,.3,1.25),opacity .25s,visibility 0s}
.dh-card.dh-off{transform:translateX(115%);transition:transform .25s ease-in,opacity .25s,visibility 0s .25s}
.dh-card__icon{grid-row:1/4;width:3.2em;height:3.2em;border-radius:10px;background:#f3dfae;border:.13em solid var(--edge);display:flex;align-items:center;justify-content:center}
.dh-card__icon .dh-ico{width:2.5em;height:2.5em}
.dh-card__kicker{font-size:.92em;font-weight:900;text-transform:uppercase;letter-spacing:.05em;color:#8a5a2c}
.dh-card__title{font-size:1.15em;font-weight:900;line-height:1.1}
.dh-card__body{font-size:.95em;font-weight:700;line-height:1.25;color:#4a3420}
.dh-card__coins{grid-column:2;display:inline-flex;align-items:center;gap:.25em;font-weight:900;color:#8a5a00}
.dh-card.is-room{background:#f6e6c0;transform:rotate(-1.2deg)}
.dh-card.is-room .dh-card__body{font-family:"Segoe Print","Bradley Hand","Comic Sans MS",cursive;font-size:1.05em;color:#3b2a18}
.dh-card.is-cert{background:#fff8e6;box-shadow:0 0 0 .2em #e0453a inset,0 .22em 0 rgba(0,0,0,.4)}
.dh-card.is-cert .dh-card__title{color:#b52a20}
/* The Inspector's reaction on find and room cards (QA R2-07): portrait, name, line. */
.dh-card__say{grid-column:1/3;display:flex;align-items:flex-start;gap:.45em;margin-top:.25em;padding:.3em .5em .35em .35em;border-radius:10px;
background:#fffaf0;border:.12em solid rgba(18,11,7,.45)}
.dh-card__face{width:2.1em;height:2.1em;flex:none}
.dh-card__face svg{border-radius:6px}
.dh-card__saybody{min-width:0}
.dh-card__who{display:block;font-size:.92em;font-weight:900;color:#3c6b8f;text-transform:uppercase;letter-spacing:.05em;line-height:1.1}
.dh-card__sayline{display:block;font-size:.95em;font-weight:800;line-height:1.25;color:#2a1a0c;text-wrap:pretty}
.dh-ui.is-short .dh-card__who{display:none}
.dh-ui.is-short .dh-card__face{width:1.7em;height:1.7em}
/* Short screens: a tighter strip (same font sizes), so a find card with his line still ends above
   the ▲ float button on 800x450 touch (cards hang under the lift there; ▲ starts ~285 px down). */
.dh-ui.is-short .dh-card__say{margin-top:.1em;padding:.2em .4em .25em .3em}
.dh-ui.is-short .dh-card__sayline{line-height:1.15}
.dh-card.is-epic{box-shadow:0 0 0 .2em rgba(180,92,255,.7),0 .22em 0 rgba(0,0,0,.4)}
.dh-certstamp{grid-column:2;justify-self:end;margin-top:.1em;padding:.1em .5em;border:.16em solid #e0453a;border-radius:8px;color:#e0453a;font-weight:900;
letter-spacing:.08em;transform:rotate(-8deg);font-size:.95em}
.dh-return{pointer-events:auto;padding:.7em .8em;border-radius:14px;background:var(--panel-solid);border:.16em solid var(--edge);box-shadow:0 .22em 0 rgba(0,0,0,.4);
display:flex;flex-direction:column;gap:.5em;transition:transform .35s cubic-bezier(.2,.9,.3,1.2),opacity .25s,visibility 0s}
.dh-return.dh-off{transform:translateX(115%);transition:transform .25s ease-in,opacity .25s,visibility 0s .25s}
.dh-return__title{display:flex;align-items:center;gap:.4em;font-size:1.05em;font-weight:900;line-height:1.25}
.dh-return__title .dh-ico{width:1.6em;height:1.6em}
.dh-return__passed{font-size:.95em;color:#ffc9b8}
.dh-return__timer{height:.3em;border-radius:999px;background:#1a110b;overflow:hidden}
.dh-return__timer i{display:block;height:100%;background:var(--accent);transform-origin:left;transform:scaleX(var(--rt,1));transition:transform .1s linear}
.dh-pair{display:grid;grid-template-columns:1fr 1fr;gap:.45em}
.dh-pair.dh-off,.dh-pair>.dh-off{display:none}
.dh-pair>.dh-btn{width:100%;padding:0 .5em;min-width:0}
.dh-pair.is-single{grid-template-columns:1fr}
.dh-return .dh-pair{grid-template-columns:1fr}
.dh-pair>.dh-btn>span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dh-notice{font-size:.92em;font-weight:800;color:var(--ink-dim);line-height:1.2}
.dh-notice.dh-off{display:none}
.dh-ui.is-short .dh-return{padding:.5em .6em;gap:.35em}
.dh-notice.is-paper{color:#6a4e32}

/* ---------- ride overlay ---------- */
.dh-ride{pointer-events:auto;padding:.45em .6em .5em;display:flex;flex-direction:column;gap:.4em;transition:opacity .2s,transform .25s,visibility 0s}
.dh-ride.dh-off{transform:translateY(.6em);transition:opacity .2s,transform .2s,visibility 0s .2s}
.dh-ride__top{display:flex;align-items:center;justify-content:space-between;gap:.5em;font-weight:900}
.dh-ride__depth{font-size:1.35em;font-variant-numeric:tabular-nums}
.dh-ride__bar{height:.6em;border-radius:999px;background:#1a110b;overflow:hidden;border:.12em solid var(--edge)}
.dh-ride__bar i{display:block;height:100%;width:100%;transform-origin:left;transform:scaleX(var(--rp,0));background:linear-gradient(90deg,#ffc531,#ffe38a);transition:transform .1s linear}

/* ---------- grade stamp ---------- */
.dh-stamp{position:absolute;z-index:6;left:50%;top:40%;transform:translate(-50%,-50%);display:flex;flex-direction:column;align-items:center;gap:.6em;
pointer-events:none;transition:opacity .25s,visibility 0s}
.dh-stamp.dh-off{transition:opacity .3s,visibility 0s .3s}
.dh-stamp__ring{width:7.2em;height:7.2em;border-radius:999px;border:.42em solid #e0453a;background:rgba(255,248,230,.94);display:flex;flex-direction:column;
align-items:center;justify-content:center;color:#d0352b;transform:rotate(-12deg);box-shadow:0 0 0 .2em rgba(255,248,230,.94),0 .35em 0 rgba(0,0,0,.35)}
.dh-stamp__label{font-size:.92em;font-weight:900;letter-spacing:.12em;text-transform:uppercase}
.dh-stamp__letter{font-size:4.2em;font-weight:900;line-height:.95}
.dh-stamp-a .dh-stamp__ring{animation:dh-thump-a .5s cubic-bezier(.3,1.6,.5,1) both}.dh-stamp-b .dh-stamp__ring{animation:dh-thump-b .5s cubic-bezier(.3,1.6,.5,1) both}
@keyframes dh-thump-a{0%{opacity:0;transform:rotate(-24deg) scale(2.4)}60%{opacity:1;transform:rotate(-10deg) scale(.92)}100%{transform:rotate(-12deg) scale(1)}}
@keyframes dh-thump-b{0%{opacity:0;transform:rotate(-24deg) scale(2.4)}60%{opacity:1;transform:rotate(-10deg) scale(.92)}100%{transform:rotate(-12deg) scale(1)}}
.dh-stamp__verdict{max-width:min(22em,70vw);text-align:center;padding:.45em .9em;border-radius:10px;background:var(--cream);color:var(--ink-dark);
border:.16em solid var(--edge);font-weight:900;font-size:1.08em;box-shadow:0 .2em 0 rgba(0,0,0,.35)}
.dh-stamp__verdict small{display:block;font-size:.86em;color:#3c6b8f;text-transform:uppercase;letter-spacing:.06em}

/* ---------- full panels ---------- */
.dh-modal{position:absolute;inset:0;z-index:5;display:flex;align-items:center;justify-content:center;pointer-events:auto;background:rgba(12,7,4,.5);
padding:calc(var(--pad) + var(--sat)) calc(var(--pad) + var(--sar)) calc(var(--pad) + var(--sab)) calc(var(--pad) + var(--sal));transition:opacity .2s,visibility 0s}
.dh-modal.dh-off{transition:opacity .2s,visibility 0s .2s}
.dh-modal>.dh-sheet{transition:transform .3s cubic-bezier(.2,.9,.3,1.15)}
.dh-modal.dh-off>.dh-sheet{transform:translateY(1.5em) scale(.97)}
.dh-sheet{position:relative;background:var(--panel-solid);border:.18em solid var(--edge);border-radius:14px;box-shadow:0 .35em 0 rgba(0,0,0,.45);color:var(--ink)}
/* The hub close button sits in the header row (QA R1-18: it used to hang over the tabs and the HUD sound toggle). */
.dh-x{flex:none;margin:0;color:var(--ink)}
.dh-h1{font-size:1.5em;font-weight:900;letter-spacing:.02em;margin:0;text-shadow:var(--outline)}
.dh-h2{font-size:1.1em;font-weight:900;margin:0 0 .35em;color:var(--accent)}
.dh-sub{color:var(--ink-dim);font-weight:700;font-size:.95em}

/* hub (Roadmap Phase 4, lane S): the stall counter, a sheet docked on the right (--dh-hub-w, from
   hub.ts hubSheetSize), full height, sliding in while the lawn shifts left beside it (no backdrop).
   Header; a rail of four sections; the main column (a two-view switch for Shop and Pets, the pane,
   the Inspector strip); the counter footer (2x Ore, then SELL ALL and Ride down, bottom-anchored). */
.dh-modal.dh-hubwrap{display:block;padding:0;background:none}
.dh-hub{position:absolute;top:calc(var(--pad) + var(--sat));bottom:calc(var(--pad) + var(--sab));right:calc(var(--pad) + var(--sar));width:var(--dh-hub-w,32em);
display:grid;grid-template-columns:auto minmax(0,1fr);grid-template-rows:auto minmax(0,1fr) auto}
.dh-modal.dh-hubwrap>.dh-hub{transition:transform .32s cubic-bezier(.2,.9,.3,1)}
.dh-modal.dh-hubwrap.dh-off{transition:opacity .3s ease-in,visibility 0s .3s}
.dh-modal.dh-hubwrap.dh-off>.dh-hub{transform:translateX(calc(100% + var(--pad) + var(--sar) + 1em))}
.dh-hub__head{grid-column:1/3;display:flex;align-items:center;gap:.55em;padding:.3em .4em .3em .8em;border-bottom:.15em solid var(--edge);background:var(--panel-2);border-radius:11px 11px 0 0}
.dh-hub__title{font-size:1.3em;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dh-hub__coins{display:inline-flex;align-items:center;gap:.3em;font-size:1.35em;font-weight:900;margin-left:auto;padding:.1em .7em .1em .35em;border-radius:999px;
background:#1a110b;border:.13em solid var(--edge)}
.dh-hub__coins .dh-ico{width:1.2em;height:1.2em}
/* The rail: vertical index tabs joined to the content on their right; the selected one wears the yellow edge. */
.dh-hub__rail{grid-row:2;display:flex;flex-direction:column;gap:.3em;padding:.5em 0 .5em .4em;background:rgba(0,0,0,.18);border-right:.15em solid var(--edge);min-height:0}
.dh-rtab{all:unset;box-sizing:border-box;position:relative;flex:none;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:.12em;width:4.7em;
min-height:max(var(--tap),3.4em);padding:.3em .2em;border-radius:10px 0 0 10px;background:var(--panel-2);color:var(--ink-dim);border:.13em solid var(--edge);border-right:0;
font-weight:900;text-align:center;cursor:pointer;touch-action:manipulation}
.dh-rtab .dh-ico{width:1.5em;height:1.5em}
.dh-rtab__label{font-size:.92em;line-height:1.1;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dh-rtab[aria-selected="true"]{background:var(--panel-3);color:#fff;box-shadow:inset .22em 0 0 var(--accent)}
.dh-rtab:focus-visible{outline:3px solid #7fd3ff;outline-offset:-3px}
.dh-rtab__lock{display:none}
.dh-rtab.is-locked{color:#b49c84}
.dh-rtab.is-locked .dh-rtab__ico{display:none}
.dh-rtab.is-locked .dh-rtab__lock{display:inline-flex}
/* The egg hint beside its rail tab, out on the lawn edge with an arrow at the tab (the sheet does not
   clip), never over the pane where the Best buy is. */
.dh-rtab .dh-tabhint{left:auto;right:calc(100% + 1.3em);bottom:auto;top:50%;translate:0 -50%}
.dh-rtab .dh-tabhint::after{content:"";position:absolute;left:100%;top:50%;margin:-.45em 0 0 -.1em;border:.45em solid transparent;border-left:.55em solid var(--edge)}
.dh-hub__main{grid-row:2;display:flex;flex-direction:column;min-width:0;min-height:0}
/* The two-view switch (Shop: Tools / Upgrades; Pets: Eggs / Your pets): pill segments. */
.dh-seg{flex:none;display:flex;gap:.35em;padding:.45em .55em;border-bottom:.15em solid var(--edge);background:rgba(0,0,0,.1)}
.dh-segtab{all:unset;box-sizing:border-box;position:relative;flex:1 1 0;min-width:0;min-height:var(--tap);display:flex;align-items:center;justify-content:center;gap:.35em;
padding:0 .7em;border-radius:999px;background:var(--panel-2);color:var(--ink-dim);border:.13em solid var(--edge);font-weight:900;white-space:nowrap;cursor:pointer;touch-action:manipulation}
.dh-segtab .dh-ico{width:1.3em;height:1.3em}
.dh-segtab__label{min-width:0;overflow:hidden;text-overflow:ellipsis}
.dh-segtab[aria-selected="true"]{background:var(--panel-3);color:#fff;box-shadow:inset 0 0 0 .14em var(--accent)}
.dh-segtab:focus-visible{outline:3px solid #7fd3ff;outline-offset:2px}
@media (hover:hover){.dh-rtab:not([aria-selected="true"]):hover,.dh-segtab:not([aria-selected="true"]):hover{color:var(--ink);background:#4a3626}}
/* The Best buy waits in this view or section (Phase 1): the Best buy green. */
.dh-tab__dot{position:absolute;right:.3em;top:.25em;width:.6em;height:.6em;border-radius:999px;background:var(--good);border:.1em solid var(--edge)}
.dh-segtab .dh-tab__dot{right:.55em;top:50%;margin-top:-.3em}
/* The counter: the 2x Ore offer in one row (title and status or notice, then its same-size pair),
   then SELL ALL (the backpack count or the overflow line under its label) and Ride down. */
.dh-hub__foot{grid-column:1/3;display:flex;flex-direction:column;gap:.4em;padding:.45em .55em .5em;border-top:.15em solid var(--edge);background:var(--panel-2);border-radius:0 0 11px 11px}
.dh-offer{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:.1em .5em;padding:.25em .35em .25em .5em;border-radius:10px;background:#3a2c08;
border:.13em solid var(--edge)}
.dh-offer__ico{width:1.45em;height:1.45em}
.dh-offer__txt{min-width:0;display:flex;flex-direction:column;gap:.05em}
.dh-offer__title{font-weight:900;color:#ffe08a;line-height:1.15}
.dh-offer__status{font-size:.95em;font-weight:800;color:#ffe9b0}
.dh-offer .dh-pair{grid-template-columns:none;grid-auto-flow:column;grid-auto-columns:1fr}
.dh-offer .dh-pair>.dh-btn{padding:0 .8em;margin-bottom:.22em}
.dh-counter{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:.5em;align-items:stretch}
.dh-sell{width:100%;min-height:calc(var(--tap) + .6em);padding:.15em .7em;gap:.5em;white-space:normal}
.dh-sell .dh-ico{width:1.55em;height:1.55em}
.dh-sell__txt{display:flex;flex-direction:column;align-items:flex-start;min-width:0;line-height:1.05;text-align:left}
/* The label wraps inside the button on narrow sheets rather than clip (800x450: "Backpack empty", QA R2-22). */
.dh-sell__main{font-size:1.2em;overflow-wrap:break-word}
.dh-sell__sub{font-size:.92em;font-weight:800;opacity:.82;margin-top:.15em}
.dh-sell__sub.dh-sellbox__over{opacity:1;color:#5a3a00}
.dh-ridedown{min-height:calc(var(--tap) + .6em);padding:0 1em;font-size:1.05em}
/* The Inspector's first-sell / first-purchase line (QA R3-06): the cards' strip, below the tab
   pane. Only the scrolling pane's bottom edge moves while it shows; no tile or button moves. The
   wrapper is the always-rendered live region (no box of its own while the strip is gone). */
.dh-hubsay-live{flex:none}
.dh-hubsay{margin:0 .6em .45em;animation:dh-rm-in .25s ease-out}
.dh-pane{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:#7a5a3c transparent;padding:.6em .6em 1em;-webkit-overflow-scrolling:touch}
.dh-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(15.5em,1fr));gap:.5em}
.dh-tile{position:relative;display:grid;grid-template-columns:auto 1fr auto;gap:.15em .55em;align-items:center;padding:.5em .55em;border-radius:10px;background:var(--panel-2);
border:.13em solid var(--edge)}
/* Best buy (Phase 1): one card, a green ribbon and a soft green glow (the FTUE "Start here!" is
   yellow and wins on the Pickaxe). "New": a card's first appearance this session, until the hub closes. */
.dh-tile.is-best,.dh-hero.is-best{box-shadow:0 0 0 .16em rgba(124,227,124,.8),0 0 .9em rgba(124,227,124,.25)}
/* The soft glow breathes on its own layer (opacity only, no box-shadow animation). */
.dh-tile.is-best::after,.dh-hero.is-best::after{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;
box-shadow:0 0 1.4em .2em rgba(124,227,124,.45);opacity:.35;animation:dh-bestglow 2.4s ease-in-out infinite}
@keyframes dh-bestglow{50%{opacity:1}}
.dh-tile__ribbon,.dh-tile__new{position:absolute;z-index:1;top:-.62em;padding:.12em .55em;border-radius:999px;border:.14em solid var(--edge);font-weight:900;font-size:.92em;
line-height:1.1;white-space:nowrap;pointer-events:none}
.dh-tile__ribbon{right:.6em;background:var(--good);color:#10260f}
.dh-tile__new{left:.6em;background:#bfe9ff;color:#0d2a3a;text-transform:uppercase;letter-spacing:.05em}
.dh-tile .dh-btn:focus-visible{position:relative;z-index:2}
.dh-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.dh-more{grid-column:1/-1;padding:.35em .6em;color:var(--ink-dim);font-weight:700;font-size:.95em;text-align:center}
.dh-more.dh-off{display:none}
.dh-tile__icon{grid-row:1/3;width:2.6em;height:2.6em;display:flex;align-items:center;justify-content:center;border-radius:10px;background:#1f150e}
.dh-tile__icon .dh-ico{width:2.1em;height:2.1em}
/* Names wrap (up to three lines) instead of clipping ("Cooling Suit", certificate titles: QA R1-40). */
.dh-tile__name{font-weight:900;min-width:0;overflow:hidden;line-height:1.15;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow-wrap:anywhere}
.dh-tile__name small{font-size:.92em;color:var(--ink-dim);margin-left:.3em;white-space:nowrap}
.dh-tile__desc{grid-column:2;font-size:.92em;color:var(--ink-dim);font-weight:700;line-height:1.2}
.dh-tile__val{grid-column:2;font-size:.95em;font-weight:900;color:#bfe9ff}
.dh-tile .dh-btn{grid-column:3;grid-row:1/3;min-width:5.4em}
.dh-tile.is-locked{opacity:.75}
.dh-tile.is-owned{box-shadow:inset 0 0 0 .13em rgba(124,227,124,.55)}
.dh-cost{display:inline-flex;align-items:center;gap:.2em}
.dh-cost .dh-ico{width:1.1em;height:1.1em}
.dh-hero{display:grid;grid-template-columns:auto 1fr;gap:.3em .8em;align-items:center;padding:.7em;border-radius:10px;background:var(--panel-2);border:.13em solid var(--edge);margin-bottom:.6em}
.dh-hero__icon{grid-row:1/4;width:4.2em;height:4.2em;border-radius:12px;background:#1f150e;display:flex;align-items:center;justify-content:center}
.dh-hero__icon .dh-ico{width:3.3em;height:3.3em}
.dh-hero__name{font-size:1.35em;font-weight:900}
.dh-hero__stat{color:#bfe9ff;font-weight:900}
.dh-hero .dh-btn{grid-column:2;justify-self:start;min-width:9em}
.dh-hero__ribbon{position:absolute;right:.6em;top:-.7em;padding:.15em .6em;border-radius:999px;background:var(--accent);color:var(--ink-dark);border:.14em solid var(--edge);
font-weight:900;font-size:.92em}
.dh-hero__ribbon.is-best{z-index:1;background:var(--good);color:#10260f}
.dh-ladder{display:flex;flex-wrap:wrap;gap:.35em}
.dh-rung{display:inline-flex;align-items:center;gap:.25em;padding:.2em .55em;border-radius:999px;background:#1f150e;border:.12em solid var(--edge);font-size:.92em;color:var(--ink-dim)}
.dh-rung.is-have{color:var(--good)}
.dh-rung.is-now{background:var(--panel-3);color:#fff;box-shadow:inset 0 0 0 .12em var(--accent)}
/* Roadmap Phase 2 tool gate: "for Magma" on the rung a reached layer needs, and the line under the hero. */
.dh-rung__for{color:#ffb38a;font-weight:900}
.dh-gateline{margin:-.2em 0 .6em;padding:.4em .65em;border-radius:10px;background:rgba(255,138,90,.12);border:.12em solid rgba(255,138,90,.5);
color:#ffd2b8;font-weight:800;font-size:.95em;line-height:1.25}
.dh-section{margin:.2em 0 .7em}
.dh-section__head{display:flex;align-items:baseline;justify-content:space-between;gap:.5em;margin-bottom:.4em}
.dh-empty{padding:.8em;border-radius:10px;background:rgba(0,0,0,.18);color:var(--ink-dim);font-weight:800;text-align:center;line-height:1.3}
.dh-slots{display:flex;gap:.45em;flex-wrap:wrap;margin-bottom:.6em}
.dh-slot{appearance:none;font:inherit;color:var(--ink-dim);padding:0;cursor:pointer;width:4.4em;height:4.4em;border-radius:12px;border:.14em dashed #7a6450;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.2);position:relative}
.dh-slot.is-filled{border-style:solid;border-color:var(--edge);background:#1f150e}
.dh-slot .dh-ico{width:3.2em;height:3.2em}
.dh-slot:focus-visible{outline:3px solid #7fd3ff;outline-offset:2px}
.dh-ui.is-touch .dh-slot{min-width:52px;min-height:52px}
.dh-slot__n{position:absolute;left:.3em;top:.15em;font-size:.92em;color:var(--ink-dim)}
.dh-r0{--rc:#b8bcc4}.dh-r1{--rc:#5fd35f}.dh-r2{--rc:#4a9dff}.dh-r3{--rc:#b45cff}.dh-r4{--rc:#ff9a2e}.dh-r5{--rc:#ff4fb8}.dh-r6{--rc:#ffffff}
.dh-rar{color:var(--rc);font-weight:900}
.dh-tile.dh-pet{border-color:var(--edge);box-shadow:inset .3em 0 0 var(--rc)}
.dh-journal{display:grid;grid-template-columns:repeat(auto-fill,minmax(6.2em,1fr));gap:.4em}
.dh-jentry{all:unset;box-sizing:border-box;display:flex;flex-direction:column;align-items:center;gap:.2em;padding:.35em .25em;border-radius:10px;background:var(--panel-2);
border:.12em solid var(--edge);cursor:pointer;min-height:5.4em;text-align:center}
.dh-jentry .dh-ico{width:2.4em;height:2.4em}
.dh-jentry.is-unfound .dh-ico{filter:brightness(0) opacity(.55)}
.dh-jentry__name{font-size:.92em;line-height:1.1;font-weight:800;color:var(--ink-dim);display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.dh-jentry[aria-pressed="true"]{box-shadow:inset 0 0 0 .14em var(--accent)}
.dh-jentry:focus-visible{outline:3px solid #7fd3ff;outline-offset:1px}
.dh-jdetail{margin:.5em 0 0;padding:.5em .7em;border-radius:10px;background:var(--cream);color:var(--ink-dark);font-weight:800;line-height:1.25;min-height:2.6em}
.dh-progress{display:flex;align-items:center;gap:.6em;margin-bottom:.6em;font-weight:900}
.dh-progress__bar{flex:1;height:.75em;border-radius:999px;background:#1a110b;border:.12em solid var(--edge);overflow:hidden}
.dh-progress__bar i{display:block;height:100%;width:100%;transform-origin:left;transform:scaleX(var(--p,0));background:linear-gradient(90deg,#ffc531,#7ce37c)}
.dh-fossils{display:grid;grid-template-columns:repeat(auto-fill,minmax(14em,1fr));gap:.45em}
.dh-fset{padding:.45em .55em;border-radius:10px;background:var(--panel-2);border:.12em solid var(--edge)}
.dh-fset.is-done{box-shadow:inset 0 0 0 .14em rgba(124,227,124,.6)}
.dh-fset__name{font-weight:900;margin-bottom:.3em}
.dh-fset__pieces{display:flex;flex-wrap:wrap;gap:.25em}
.dh-fpiece{display:inline-flex;align-items:center;gap:.2em;padding:.12em .45em;border-radius:999px;font-size:.92em;background:#1f150e;color:#8f7b66}
.dh-fpiece.is-have{color:#f3e6c8;background:#4b3a26}
.dh-fpiece .dh-ico{width:1em;height:1em}
.dh-rebirth{display:grid;grid-template-columns:auto 1fr;gap:.5em 1em;align-items:center}
.dh-rebirth__gerald{width:7.5em;height:7.5em}
.dh-rebirth__gerald .dh-ico{width:100%;height:100%}
.dh-rebirth.is-locked .dh-rebirth__gerald{filter:brightness(.25)}
.dh-keeplist{grid-column:1/3;display:grid;grid-template-columns:1fr 1fr;gap:.5em}
.dh-keeplist div{padding:.45em .6em;border-radius:10px;background:var(--panel-2);font-size:.95em;line-height:1.3}
.dh-keeplist b{display:block;color:var(--accent);margin-bottom:.15em}
.dh-wake{min-width:12em;font-size:1.15em}
.dh-wake.is-confirm{background:var(--danger);color:#fff;box-shadow:0 .22em 0 #8a1d14}

/* cave-in */
.dh-cavein{width:min(27em,100%);padding:1em 1.1em 1.1em;display:flex;flex-direction:column;gap:.6em;text-align:center;border-color:#5a1d14;
box-shadow:0 0 0 .2em rgba(255,90,74,.5),0 .35em 0 rgba(0,0,0,.45)}
.dh-cavein .dh-h1{color:#ff8a7a}
.dh-cavein__value{display:inline-flex;align-items:center;justify-content:center;gap:.35em;font-size:1.25em;font-weight:900}
.dh-cavein__amt{white-space:nowrap}
.dh-cavein__amt .dh-ico{width:1.1em;height:1.1em;vertical-align:-.2em;margin-right:.15em}
.dh-cavein__opts{display:grid;grid-auto-rows:1fr;gap:.5em}
.dh-cavein__opts .dh-btn{width:100%}

/* hatch */
.dh-hatch{width:min(26em,100%);padding:1.1em;display:flex;flex-direction:column;align-items:center;gap:.5em;text-align:center;overflow:hidden;background:#1d1430;cursor:pointer}
.dh-hatch__stage{position:relative;width:10em;height:10em;display:flex;align-items:center;justify-content:center}
.dh-hatch__beam{position:absolute;inset:-40%;opacity:0;background:conic-gradient(from 0deg,transparent 0 8%,var(--rc,#fff) 10% 14%,transparent 16% 33%,var(--rc,#fff) 35% 39%,
transparent 41% 58%,var(--rc,#fff) 60% 64%,transparent 66% 83%,var(--rc,#fff) 85% 89%,transparent 91%);-webkit-mask:radial-gradient(circle,#000 20%,transparent 68%);
mask:radial-gradient(circle,#000 20%,transparent 68%);transition:opacity .4s}
.dh-hatch.is-reveal .dh-hatch__beam{opacity:.75;animation:dh-spin 6s linear infinite}
@keyframes dh-spin{to{transform:rotate(360deg)}}
.dh-hatch__egg,.dh-hatch__pet{position:absolute;width:7em;height:7em}
.dh-hatch__egg .dh-ico,.dh-hatch__pet .dh-ico{width:100%;height:100%}
.dh-hatch__egg{animation:dh-wobble .5s ease-in-out infinite;transform-origin:50% 90%}
.dh-hatch.is-crack .dh-hatch__egg{animation:dh-wobble .18s ease-in-out infinite}
.dh-hatch__crack{position:absolute;inset:0;opacity:0}
.dh-hatch__crack svg{width:100%;height:100%;display:block}
.dh-hatch.is-crack .dh-hatch__crack{opacity:1}
.dh-hatch.is-reveal .dh-hatch__egg{animation:dh-burst .35s ease-out forwards}
.dh-hatch__pet{opacity:0;transform:scale(.2)}
.dh-hatch.is-reveal .dh-hatch__pet{animation:dh-reveal .6s cubic-bezier(.2,1.5,.4,1) .15s forwards}
@keyframes dh-wobble{0%,100%{transform:rotate(-6deg)}50%{transform:rotate(6deg)}}
@keyframes dh-burst{to{opacity:0;transform:scale(1.8)}}
@keyframes dh-reveal{to{opacity:1;transform:scale(var(--ps,1))}}
.dh-hatch__info{min-height:4.6em;display:flex;flex-direction:column;align-items:center;gap:.2em;opacity:0;transition:opacity .3s .3s}
.dh-hatch.is-reveal .dh-hatch__info{opacity:1}
.dh-hatch__name{font-size:1.5em;font-weight:900}
.dh-hatch__ability{font-weight:800;color:#e6dcff;max-width:20em}
.dh-hatch__tap{font-size:.92em;color:#bfb0dd;font-weight:800}

/* ad busy */
.dh-busy{position:absolute;inset:0;z-index:7;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:.8em;pointer-events:auto;
background:rgba(10,6,4,.72);color:var(--ink);font-weight:900;transition:opacity .15s,visibility 0s}
.dh-busy.dh-off{transition:opacity .15s,visibility 0s .15s}
.dh-spinner{width:3.4em;height:3.4em;border-radius:999px;border:.45em solid rgba(255,244,226,.2);border-top-color:var(--accent);animation:dh-spin .8s linear infinite}

/* touch controls */
.dh-touchpad{position:absolute;inset:0;z-index:3;pointer-events:none}
.dh-tbtn{position:absolute;width:max(68px,4.9em);height:max(68px,4.9em);border-radius:999px;padding:0;color:#fff;background:rgba(36,24,16,.72);
border:.18em solid rgba(18,11,7,.9);box-shadow:0 .22em 0 rgba(0,0,0,.45);touch-action:none;margin:0}
.dh-tbtn>.dh-ico{width:46%;height:46%}
.dh-tbtn.is-down{transform:translateY(.15em) scale(.95);background:rgba(255,197,49,.85);color:var(--ink-dark)}
.dh-tbtn--left{left:calc(var(--pad) + var(--sal) + 4px);bottom:calc(var(--pad) + var(--sab) + 4px)}
.dh-tbtn--right{right:calc(var(--pad) + var(--sar) + 4px);bottom:calc(var(--pad) + var(--sab) + 4px)}
.dh-tbtn--float{right:calc(var(--pad) + var(--sar) + 4px);bottom:calc(var(--pad) + var(--sab) + max(68px,4.9em) + 18px)}
.dh-ui.is-touch .dh-bc{width:min(22em,calc(100vw - 2 * max(68px,4.9em) - 4em))}
.dh-ui.is-touch .dh-cards{top:46%}
/* Short touch screens (800x450): cards hang under the lift button, compact, clear of the ▶ and ▲
   buttons in the bottom-right corner (QA R1-18). Lift: 52px sound row + .5em + 84px button. */
.dh-ui.is-touch.is-short .dh-cards{top:calc(var(--pad) + var(--sat) + 52px + .5em + 84px + .5em);transform:none;width:min(24em,40vw)}
.dh-ui.is-short .dh-card{padding:.45em .6em;gap:.1em .5em}
.dh-ui.is-short .dh-card__icon{width:2.5em;height:2.5em}
.dh-ui.is-short .dh-card__icon .dh-ico{width:2em;height:2em}
.dh-ui.is-short .dh-certstamp{margin-top:0}

/* small screens */
.dh-ui.is-short .dh-depth{font-size:2.05em}
.dh-ui.is-short .dh-stamp__ring{width:6em;height:6em}
.dh-ui.is-short .dh-stamp__letter{font-size:3.5em}
@media (max-aspect-ratio:1/1){.dh-left{width:14em}.dh-bc{width:min(24em,60vw)}}

@media (prefers-reduced-motion:reduce){
.dh-ui .dh-lift.is-full,.dh-ui .dh-lift.is-rumble,.dh-ui .dh-pack.is-full,.dh-ui .dh-hint__box,.dh-ui .dh-hint__arrow,.dh-ui .dh-tabhint,.dh-ui .is-hint,
.dh-ui .dh-rumbleprompt,.dh-ui .dh-fx--rumble,.dh-ui .dh-fx--heat.is-hot::after,.dh-ui .dh-hatch__egg,.dh-ui .dh-hatch.is-reveal .dh-hatch__beam{animation:none!important}
.dh-ui .dh-brow,.dh-ui .dh-card,.dh-ui .dh-return,.dh-ui .dh-toast{transition-duration:.01ms!important}
.dh-ui .dh-fly-a,.dh-ui .dh-fly-b,.dh-ui .dh-fly-a>i,.dh-ui .dh-fly-b>i{animation:none!important;opacity:0!important}
.dh-ui .dh-gem-a,.dh-ui .dh-gem-b,.dh-ui .dh-gem-a>i,.dh-ui .dh-gem-b>i{animation:none!important;opacity:0!important}
.dh-ui .dh-pack__bar,.dh-ui .dh-pack>.dh-ico,.dh-ui .is-best::after{animation:none!important}
.dh-ui .dh-pack__seg,.dh-ui .dh-pack__ofill{transition:none!important}
.dh-ui .dh-pop.is-sell{transform:translate(calc(var(--x) - 50%),calc(var(--y) - 115%))}
.dh-ui .dh-pop.is-sell.dh-pop-a,.dh-ui .dh-pop.is-sell.dh-pop-b{animation-name:dh-rm-inout!important}
.dh-ui .dh-hatch.is-reveal .dh-hatch__egg{opacity:0}
.dh-ui .dh-banner-a,.dh-ui .dh-banner-b,.dh-ui .dh-caption-a,.dh-ui .dh-caption-b,.dh-ui .dh-reward-a,.dh-ui .dh-reward-b{animation-name:dh-rm-inout!important}
.dh-ui .dh-stamp-a .dh-stamp__ring,.dh-ui .dh-stamp-b .dh-stamp__ring,.dh-ui .dh-hatch.is-reveal .dh-hatch__pet{animation-name:dh-rm-in!important}
}
@keyframes dh-rm-in{from{opacity:0}to{opacity:1}}
@keyframes dh-rm-inout{0%{opacity:0}10%{opacity:1}85%{opacity:1}100%{opacity:0}}
`;

/** Inject the stylesheet once per document. */
export function injectStyles(doc: Document): void {
  const id = 'dh-ui-style';
  const head = doc.head ?? doc.body;
  if (!head) return;
  if (typeof doc.getElementById === 'function' && doc.getElementById(id)) return;
  const el = doc.createElement('style');
  el.setAttribute('id', id);
  // The @font-face rule (the inline Nunito woff2) goes first, then the UI sheet.
  el.textContent = FONT_CSS + CSS + P3O_CSS + P3P_CSS + P3G_CSS + P4S_CSS + P4H_CSS + P5W_CSS + P7F_CSS + P8_CSS; // [P5-W] + P5W_CSS, Roadmap Phase 7 + P7F_CSS, Phase 8 + P8_CSS
  head.appendChild(el);
}
