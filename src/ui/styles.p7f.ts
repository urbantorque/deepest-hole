/**
 * Roadmap Phase 7 stylesheet: Dig Fever (src/ui/hud.ts), appended after the other lane sheets
 * (styles.ts injectStyles). Every rule is scoped under .dh-ui and follows styles.ts tokens:
 * packed-dirt plaques, hard-hat yellow as the one action accent (the Fever is an action, so its
 * charge, its button and its glow are all that yellow), cream ink, nothing under .92em.
 *
 *  - The meter: a plaque like the heat bar (icon, label, bar, "62%"). Full: the label, the text
 *    and the bar's end light up yellow. Burning: a yellow ring and the bar drains.
 *  - The button: the lift button's chunky primary style, bigger, with a yellow ring swelling off it
 *    while it waits (the button never moves: a steady target); the "F" key cap hides on touch,
 *    where the button grows to 68 px.
 *  - The screen fx: a warm yellow edge glow under the HUD while the Fever burns, breathing gently.
 * prefers-reduced-motion: no swelling ring, no breathing (a still ring and the glow stay).
 */
export const P7F_CSS = `
/* ---------- Roadmap Phase 7: the Dig Fever meter ---------- */
.dh-ui .dh-fever{padding:.25em .5em;display:flex;align-items:center;gap:.45em}
.dh-ui .dh-fever.dh-off,.dh-ui .dh-feverbtn.dh-off{display:none}
.dh-ui .dh-fever>.dh-ico{width:1.4em;height:1.4em}
.dh-ui .dh-fever__label{font-size:.92em;font-weight:900;text-transform:uppercase;letter-spacing:.05em;color:var(--ink-dim);white-space:nowrap}
.dh-ui .dh-fever__bar{flex:1;min-width:3em;height:.8em;border-radius:999px;background:#1a110b;border:.12em solid var(--edge);overflow:hidden}
.dh-ui .dh-fever__fill{height:100%;width:100%;transform-origin:left center;transform:scaleX(var(--fv,0));
background:linear-gradient(90deg,#a27612,var(--accent));transition:transform .15s linear}
.dh-ui .dh-fever__txt{min-width:2.8em;text-align:right;font-size:.92em;font-weight:900;white-space:nowrap}
.dh-ui .dh-fever.is-full .dh-fever__label,.dh-ui .dh-fever.is-full .dh-fever__txt,.dh-ui .dh-fever.is-on .dh-fever__label{color:var(--accent)}
.dh-ui .dh-fever.is-full .dh-fever__fill{background:linear-gradient(90deg,var(--accent),#fff1a6)}
.dh-ui .dh-fever.is-on{border-color:var(--accent);box-shadow:0 0 0 .18em rgba(255,197,49,.45),0 .2em 0 rgba(0,0,0,.35)}
.dh-ui .dh-fever.is-on .dh-fever__fill{background:linear-gradient(90deg,#fff1a6,var(--accent));transition:transform .1s linear}

/* ---------- the big button (it fires the Fever; it is the touch control too) ---------- */
.dh-ui .dh-feverbtn{position:relative;align-self:center;min-height:3.3em;padding:0 1.2em;font-size:1.12em;gap:.45em;text-transform:uppercase;letter-spacing:.03em}
/* The call to action: a ring that swells off the button and fades. The button itself stays still
   (a steady target to tap, and its box never moves). */
.dh-ui .dh-feverbtn::after{content:"";position:absolute;inset:-.22em;border-radius:14px;border:.2em solid var(--accent);pointer-events:none;
opacity:0;animation:dh-feverring 1.2s ease-out infinite}
.dh-ui .dh-feverbtn .dh-ico{width:1.7em;height:1.7em}
.dh-ui .dh-feverbtn__key{min-width:1.7em;height:1.7em;display:inline-flex;align-items:center;justify-content:center;border-radius:6px;
background:rgba(42,26,12,.14);border:.1em solid rgba(42,26,12,.55);font-size:.92em}
.dh-ui.is-touch .dh-feverbtn{min-height:68px;padding:0 1.5em}
.dh-ui.is-touch .dh-feverbtn__key{display:none}
@keyframes dh-feverring{0%{opacity:.95;transform:scale(1)}100%{opacity:0;transform:scale(1.12,1.35)}}

/* ---------- the screen while it burns ---------- */
.dh-ui .dh-fx--fever{background:radial-gradient(ellipse at 50% 50%,transparent 56%,rgba(255,197,49,.26) 80%,rgba(255,226,130,.55) 100%);
transition:opacity .25s,visibility 0s;animation:dh-feverfx .45s ease-in-out infinite alternate}
.dh-ui .dh-fx--fever.dh-off{transition:opacity .4s,visibility 0s .4s}
@keyframes dh-feverfx{to{opacity:.65}}

@media (prefers-reduced-motion:reduce){
.dh-ui .dh-feverbtn::after,.dh-ui .dh-fx--fever{animation:none!important}
.dh-ui .dh-feverbtn::after{opacity:.6}
.dh-ui .dh-fever__fill{transition:none!important}
}
`;
