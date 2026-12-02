/**
 * Roadmap Phase 3, lane P stylesheet, appended after the main sheet (styles.ts injectStyles).
 * Scope every rule under .dh-ui; include its own prefers-reduced-motion overrides.
 *  - The Mother Lode race plaque (src/ui/hud.ts), on top of the bottom-centre column: same plaque,
 *    bar track and type as the heat bar, ringed in Mythic pink; your bar in the accent gold, the
 *    nemesis's in its crew colour (--nc). It pulses red for the last quarter of the race.
 *  - The event chip's Mother Lode colour.
 *  - Eggs tab: the egg-token line and the "Use a token" button under an egg's price.
 *  - Pets tab: merge stars, the Merge button and its inline confirm strip.
 */
export const P3P_CSS = `
/* ---------- Roadmap Phase 3 (lane P): Mother Lode race ---------- */
.dh-ui .dh-lode{padding:.3em .55em .4em;display:flex;flex-direction:column;gap:.2em;font-size:.9em;--you:0;--nem:0;--nc:#ff4fb8;
box-shadow:0 0 0 .14em rgba(255,79,184,.5),0 .2em 0 rgba(0,0,0,.35)}
.dh-ui .dh-lode.dh-off{display:none}
.dh-ui .dh-lode__head{display:flex;align-items:center;gap:.35em;font-weight:900;min-width:0}
.dh-ui .dh-lode__head>.dh-ico{width:1.3em;height:1.3em}
.dh-ui .dh-lode__title{flex:1;min-width:0;text-transform:uppercase;letter-spacing:.05em;color:#ffb3e0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dh-ui .dh-lode__dir{display:inline-flex;flex:none;transform:rotate(var(--ang,90deg));transition:transform .2s ease-out}
.dh-ui .dh-lode__dir .dh-ico{width:1.05em;height:1.05em}
.dh-ui .dh-lode__dist{color:var(--ink-dim);white-space:nowrap}
.dh-ui .dh-lode__time{min-width:2.6em;text-align:right;color:var(--accent);text-shadow:var(--outline)}
.dh-ui .dh-lode__row{display:grid;grid-template-columns:5.4em 1fr;align-items:center;gap:.4em}
.dh-ui .dh-lode__who{font-size:.92em;font-weight:900;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dh-ui .dh-lode__row.is-nem .dh-lode__who{color:var(--nc)}
.dh-ui .dh-lode__track{height:.7em;border-radius:999px;background:#1a110b;border:.12em solid var(--edge);overflow:hidden}
.dh-ui .dh-lode__fill{display:block;height:100%;width:100%;transform-origin:left center;transition:transform .15s linear}
.dh-ui .dh-lode__row.is-you .dh-lode__fill{transform:scaleX(var(--you));background:linear-gradient(90deg,#ffd877,var(--accent))}
.dh-ui .dh-lode__row.is-nem .dh-lode__fill{transform:scaleX(var(--nem));background:var(--nc)}
.dh-ui .dh-lode.is-close .dh-lode__time{color:#ff8a7a}
.dh-ui .dh-lode.is-close{animation:dh-lode-pulse 1s ease-in-out infinite}
@keyframes dh-lode-pulse{50%{box-shadow:0 0 0 .25em rgba(255,90,74,.55),0 .2em 0 rgba(0,0,0,.35)}}
.dh-ui.is-short .dh-lode{font-size:.84em;gap:.12em;padding:.22em .5em .3em}
.dh-chip.is-live.k-motherLode{background:#5e1a47;color:#ffd1ec;box-shadow:0 0 0 .15em rgba(255,79,184,.55)}

/* ---------- Roadmap Phase 3 (lane P): egg tokens, merge stars, merging ---------- */
.dh-ui .dh-acts{grid-column:3;grid-row:1/3;display:flex;flex-direction:column;align-items:stretch;gap:.2em}
.dh-ui .dh-acts>.dh-btn{min-width:5.4em}
.dh-ui .dh-tokens{display:flex;align-items:center;flex-wrap:wrap;gap:.15em .5em;margin:0 0 .55em;padding:.35em .6em;border-radius:10px;
background:rgba(124,227,124,.12);border:.13em solid rgba(124,227,124,.5);font-weight:900}
.dh-ui .dh-tokens.dh-off{display:none}
.dh-ui .dh-tokens .dh-ico{width:1.45em;height:1.45em}
.dh-ui .dh-tokens__n{color:var(--good)}
.dh-ui .dh-tokens__hint{flex-basis:100%;font-size:.92em;color:var(--ink-dim);font-weight:700}
.dh-ui .dh-tokenbtn{font-size:.92em}
/* Hidden token buttons (no tokens, the usual case) must not leave a blank gap under Buy. */
.dh-ui .dh-acts>.dh-off{display:none!important}
.dh-ui .dh-stars{display:inline-flex;gap:.05em;margin-left:.3em;vertical-align:-.12em}
.dh-ui .dh-stars .dh-ico{width:.95em;height:.95em}
.dh-ui .dh-slot__stars{position:absolute;right:.2em;bottom:.2em;margin:0}
.dh-ui .dh-slot__stars .dh-ico{width:.8em;height:.8em}
/* The hidden "no pets yet" line (.dh-off keeps its space) left a blank band above the pet cards. */
.dh-ui .dh-empty.dh-off{display:none!important}
.dh-ui .dh-tile.is-asking{box-shadow:inset 0 0 0 .14em rgba(255,197,49,.75)}
.dh-ui .dh-mergeask{grid-column:1/-1;margin-top:.35em;padding:.45em .5em .15em;border-radius:8px;background:rgba(0,0,0,.25);
border:.13em solid rgba(255,197,49,.55)}
.dh-ui .dh-mergeask__q{margin:0 0 .4em;font-size:.95em;line-height:1.25;color:var(--ink)}
.dh-ui .dh-mergeask__btns{display:flex;flex-wrap:wrap;gap:.45em}
.dh-ui .dh-mergeask__btns .dh-btn{flex:1 1 auto;min-width:6em}

@media (prefers-reduced-motion:reduce){
.dh-ui .dh-lode.is-close{animation:none}
.dh-ui .dh-lode__fill,.dh-ui .dh-lode__dir{transition:none}
}
`;
