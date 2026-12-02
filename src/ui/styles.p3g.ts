/**
 * Roadmap Phase 3, lane G stylesheet, appended after the main sheet (styles.ts injectStyles).
 * Scope every rule under .dh-ui; include its own prefers-reduced-motion overrides.
 *
 * The Gerald finale overlay (src/ui/panels/finale.ts) and the Rebirth tab's twist picker
 * (src/ui/panels/rebirthTab.ts). Same tokens, radii, outline and buttons as styles.ts.
 * The timing ring's keyframes are built from BALANCE.ladder.finale: the ring closes on the button
 * at beatAt of a breath and the glow covers exactly the +-windowS press window of each breath
 * length, so the picture and the rules (src/characters/finale.ts) cannot drift apart.
 * Motion: transforms and opacity only; reduced motion drops the ring, the wobble and the bounces
 * (the press window's glow stays: it is a light, not a movement).
 */
import { BALANCE } from '../config/balance';

const F = BALANCE.ladder.finale;
const pct = (v: number): string => (Math.max(0, Math.min(100, v * 100)).toFixed(2) + '%');
const BEAT = F.beatAt;

/** The press window's glow for one breath length (two copies, a and b, so Replay can restart it). */
function glowKeyframes(name: string, cycleS: number): string {
  const lo = BEAT - F.windowS / cycleS;
  const hi = BEAT + F.windowS / cycleS;
  const body = `{0%,${pct(lo - 0.002)}{opacity:0}${pct(lo)}{opacity:.75}${pct(BEAT)}{opacity:1}${pct(hi)}{opacity:.75}${pct(hi + 0.002)},100%{opacity:0}}`;
  return `@keyframes ${name}-a${body}@keyframes ${name}-b${body}`;
}

const RING = `{0%{opacity:.15;transform:scale(2.3)}${pct(BEAT)}{opacity:1;transform:scale(1)}${pct(BEAT + 0.08)}{opacity:.45;transform:scale(.95)}100%{opacity:0;transform:scale(.9)}}`;

export const P3G_CSS = `
/* ---------- Roadmap Phase 3 (lane G): the Gerald finale ---------- */
.dh-ui.is-finale>*:not(.dh-finale):not(.dh-toasts):not(.dh-bubble){opacity:0!important;visibility:hidden!important;pointer-events:none!important;transition:opacity .3s,visibility 0s .3s}
.dh-ui .dh-finale{position:absolute;inset:0;z-index:5;pointer-events:none}
/* The Inspector's bubble stays (his lines are part of it), lifted clear of the rain's walk buttons. */
.dh-ui.is-finale .dh-bubble{bottom:calc(var(--pad) + var(--sab) + var(--tap) * 1.45 + .6em)}
.dh-ui .dh-finale__hit{position:absolute;inset:0;pointer-events:auto;touch-action:none}
.dh-ui .dh-finale.is-feed .dh-finale__hit,.dh-ui .dh-finale.is-wake .dh-finale__hit{cursor:pointer}
.dh-ui .dh-finale.is-rain .dh-finale__hit{cursor:ew-resize}
.dh-ui .dh-finale__top{position:absolute;top:calc(var(--pad) + var(--sat));left:50%;transform:translateX(-50%);width:min(28em,calc(100% - 2 * (var(--pad) + 7.5em)));
display:flex;flex-direction:column;align-items:center;gap:.15em;text-align:center;pointer-events:none}
.dh-ui .dh-finale__title{font-size:.92em;font-weight:900;text-transform:uppercase;letter-spacing:.08em;color:var(--accent);text-shadow:var(--outline)}
.dh-ui .dh-finale__prompt{font-size:1.35em;font-weight:900;line-height:1.1;text-shadow:var(--outline);text-wrap:balance}
.dh-ui .dh-finale.is-roar .dh-finale__prompt{font-size:2.6em;color:var(--accent);letter-spacing:.06em}
.dh-ui .dh-finale__sub{min-height:1.2em;font-size:.95em;color:var(--ink-dim);text-shadow:var(--outline)}
.dh-ui .dh-finale__pips{display:flex;gap:.35em;margin-top:.1em}
.dh-ui .dh-finale__pip{width:.85em;height:.85em;border-radius:999px;background:rgba(0,0,0,.45);border:.14em solid var(--edge)}
.dh-ui .dh-finale__pip.is-on{background:var(--accent)}
.dh-ui .dh-finale__fb{min-height:1.3em;font-size:1.15em;font-weight:900;color:#ffd0c4;text-shadow:var(--outline);opacity:0}
.dh-ui .dh-finale__fb.is-good{color:var(--good)}
.dh-ui .dh-ffb-a{animation:dh-ffb-a 1.1s ease-out forwards}
.dh-ui .dh-ffb-b{animation:dh-ffb-b 1.1s ease-out forwards}
@keyframes dh-ffb-a{0%{opacity:0;transform:translateY(.4em) scale(.9)}15%{opacity:1;transform:none}75%{opacity:1}100%{opacity:0}}
@keyframes dh-ffb-b{0%{opacity:0;transform:translateY(.4em) scale(.9)}15%{opacity:1;transform:none}75%{opacity:1}100%{opacity:0}}

/* The action: a round button bottom right, the timing ring closing on it, the window's glow. */
.dh-ui .dh-finale__act{position:absolute;right:calc(var(--pad) + var(--sar) + .8em);bottom:calc(var(--pad) + var(--sab) + .8em);width:7.4em;height:7.4em;
display:none;align-items:center;justify-content:center;pointer-events:none}
.dh-ui .dh-finale.is-feed .dh-finale__act,.dh-ui .dh-finale.is-wake .dh-finale__act{display:flex}
.dh-ui .dh-finale__btn{position:relative;z-index:2;width:5.4em;height:5.4em;min-height:0;margin:0;padding:0;border-radius:999px;font-size:1.05em;pointer-events:auto}
.dh-ui .dh-finale__ring{position:absolute;inset:1em;border-radius:999px;border:.3em solid var(--accent);opacity:0;pointer-events:none;will-change:transform,opacity}
.dh-ui .dh-finale__glow{position:absolute;inset:.35em;border-radius:999px;background:radial-gradient(circle,rgba(255,197,49,.6) 0 58%,rgba(255,197,49,0) 72%);opacity:0;pointer-events:none}
.dh-ui .dh-fring-a{animation:dh-fring-a var(--cyc,2s) linear forwards}
.dh-ui .dh-fring-b{animation:dh-fring-b var(--cyc,2s) linear forwards}
@keyframes dh-fring-a${RING}
@keyframes dh-fring-b${RING}
.dh-ui .dh-finale.is-feed .dh-fglow-a{animation:dh-fglow-feed-a var(--cyc,2s) linear forwards}
.dh-ui .dh-finale.is-feed .dh-fglow-b{animation:dh-fglow-feed-b var(--cyc,2s) linear forwards}
.dh-ui .dh-finale.is-wake .dh-fglow-a{animation:dh-fglow-wake-a var(--cyc,2s) linear forwards}
.dh-ui .dh-finale.is-wake .dh-fglow-b{animation:dh-fglow-wake-b var(--cyc,2s) linear forwards}
${glowKeyframes('dh-fglow-feed', F.feedCycleS)}
${glowKeyframes('dh-fglow-wake', F.wakeCycleS)}

/* The ore rain: walk buttons at the bottom corners and the catch count between them. */
.dh-ui .dh-finale__walk{position:absolute;bottom:calc(var(--pad) + var(--sab));display:none;width:calc(var(--tap) * 1.45);height:calc(var(--tap) * 1.45);pointer-events:auto;touch-action:none}
.dh-ui .dh-finale__walk .dh-ico{width:1.7em;height:1.7em}
.dh-ui .dh-finale__walk--l{left:calc(var(--pad) + var(--sal))}
.dh-ui .dh-finale__walk--r{right:calc(var(--pad) + var(--sar))}
.dh-ui .dh-finale.is-rain .dh-finale__walk{display:inline-flex}
.dh-ui .dh-finale__count{position:absolute;left:50%;bottom:calc(var(--pad) + var(--sab) + .3em);transform:translateX(-50%);display:none;font-size:1.4em;font-weight:900;
color:var(--accent);text-shadow:var(--outline);pointer-events:none}
.dh-ui .dh-finale.is-rain .dh-finale__count{display:block}

/* The roar's board moment: every crew on the board wobbles. */
.dh-ui .dh-finale__crews{position:absolute;left:50%;top:calc(var(--pad) + var(--sat) + 6.4em);transform:translateX(-50%);width:min(38em,calc(100% - 2 * var(--pad)));
display:none;flex-wrap:wrap;justify-content:center;gap:.3em;pointer-events:none}
.dh-ui .dh-finale.is-roar .dh-finale__crews{display:flex}
.dh-ui .dh-finale__crew{padding:.2em .6em .2em .75em;border-radius:999px;background:var(--panel-solid);border:.14em solid var(--edge);font-weight:900;font-size:.9em;
white-space:nowrap;box-shadow:inset .32em 0 0 var(--crew,#e8b04a),0 .15em 0 rgba(0,0,0,.35);animation:dh-fwob .3s ease-in-out calc(var(--i,0) * 45ms) 5 alternate both}
.dh-ui .dh-finale__crew.is-you{background:var(--accent);color:var(--ink-dark)}
@keyframes dh-fwob{0%{transform:rotate(-7deg)}100%{transform:rotate(7deg) translateY(-.2em)}}

.dh-ui .dh-finale__skip{position:absolute;top:calc(var(--pad) + var(--sat));right:calc(var(--pad) + var(--sar));pointer-events:auto;min-height:44px;margin:0}
.dh-ui .dh-finale.is-reward .dh-finale__skip{display:none}

/* The reward card: Gerald's keepsake and what came with it. */
.dh-ui .dh-finale__card{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:min(22em,calc(100% - 2 * var(--pad)));max-height:calc(100% - 2 * var(--pad));
overflow-y:auto;overscroll-behavior:contain;padding:.9em 1em 1em;display:none;flex-direction:column;align-items:center;gap:.3em;text-align:center;pointer-events:auto}
.dh-ui .dh-finale.is-reward .dh-finale__card{display:flex;animation:dh-fcard .45s cubic-bezier(.2,1.4,.4,1) both}
/* Lead (browser pass): the step prompt (e.g. "Snack 2 of 3" after Skip) is stale once the card is up. */
.dh-ui .dh-finale.is-reward .dh-finale__top{visibility:hidden}
@keyframes dh-fcard{0%{opacity:0;transform:translate(-50%,-44%) scale(.86)}100%{opacity:1;transform:translate(-50%,-50%)}}
.dh-ui .dh-finale__pic{width:4.4em;height:4.4em;flex:none}
.dh-ui .dh-finale__pic .dh-ico{width:100%;height:100%}
.dh-ui .dh-finale__kicker{font-size:.92em;font-weight:900;text-transform:uppercase;letter-spacing:.06em;color:var(--accent)}
.dh-ui .dh-finale__kname{margin:0;font-size:1.45em;font-weight:900;line-height:1.1;text-shadow:var(--outline);text-wrap:balance}
.dh-ui .dh-finale__kdesc{color:var(--ink-dim);font-size:.98em;line-height:1.25;text-wrap:pretty}
.dh-ui .dh-finale__spare{font-size:.92em;font-weight:900;color:#bfe9ff}
.dh-ui .dh-finale__gains{list-style:none;margin:.3em 0 .45em;padding:0;display:flex;flex-direction:column;align-items:center;gap:.25em;font-weight:900}
.dh-ui .dh-finale__gains li{padding:.2em .75em;border-radius:999px;background:var(--panel-2);border:.13em solid var(--edge)}
.dh-ui .dh-finale__cont{min-width:10em}

/* 800x450 and narrow screens: a smaller action cluster, no portrait on the card. */
.dh-ui.is-short .dh-finale__act{width:6.2em;height:6.2em}
.dh-ui.is-short .dh-finale__btn{width:4.6em;height:4.6em}
.dh-ui.is-short .dh-finale__ring{inset:.8em}
.dh-ui.is-short .dh-finale__prompt{font-size:1.15em}
.dh-ui.is-short .dh-finale.is-roar .dh-finale__prompt{font-size:2em}
.dh-ui.is-short .dh-finale__crews{top:calc(var(--pad) + var(--sat) + 5em)}
.dh-ui.is-short .dh-finale__pic{display:none}
.dh-ui.is-narrow .dh-finale__top{width:min(28em,calc(100% - 2 * (var(--pad) + 5.5em)))}

/* ---------- Roadmap Phase 3 (lane G): the Rebirth tab's twist picker ---------- */
.dh-ui .dh-rebirth__now{margin-top:.25em;font-weight:900;color:#bfe9ff}
.dh-ui .dh-twists{grid-column:1/3;display:flex;flex-direction:column;gap:.4em;padding:.5em .6em .6em;border-radius:10px;background:var(--panel-2)}
.dh-ui .dh-twists__head{display:flex;flex-wrap:wrap;align-items:baseline;gap:.2em .6em}
.dh-ui .dh-twists__title{color:var(--accent)}
.dh-ui .dh-twists__note{font-size:.92em;color:var(--ink-dim)}
.dh-ui .dh-twists__row{display:grid;grid-template-columns:1fr 1fr;gap:.5em}
.dh-ui .dh-twist{position:relative;display:flex;flex-direction:column;align-items:flex-start;justify-content:flex-start;gap:.2em;min-height:var(--tap);height:auto;
padding:.5em .65em .55em;text-align:left;white-space:normal;line-height:1.2}
.dh-ui .dh-twist__name{font-size:1.05em}
.dh-ui .dh-twist__desc{font-size:.92em;font-weight:700;color:var(--ink-dim)}
.dh-ui .dh-twist__badge{align-self:flex-end;margin-top:auto;padding:.1em .55em;border-radius:999px;border:.13em solid var(--edge);font-size:.85em;font-weight:900;
background:var(--panel-2);color:var(--ink-dim)}
.dh-ui .dh-twist.is-picked{background:var(--panel-3);box-shadow:0 0 0 .16em var(--accent),0 .22em 0 #1c130d}
.dh-ui .dh-twist.is-picked .dh-twist__badge{background:var(--accent);color:var(--ink-dark)}
@media (max-aspect-ratio:1/1){.dh-ui .dh-twists__row{grid-template-columns:1fr}}

@media (prefers-reduced-motion:reduce){
.dh-ui .dh-finale__ring{display:none!important}
.dh-ui .dh-finale__crew{animation:none!important}
.dh-ui .dh-finale.is-reward .dh-finale__card{animation:dh-rm-in .2s ease-out both}
.dh-ui .dh-ffb-a,.dh-ui .dh-ffb-b{animation-name:dh-rm-inout!important}
}
`;
