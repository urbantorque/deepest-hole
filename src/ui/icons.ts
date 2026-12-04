/**
 * Lane D. Inline SVG icons drawn in code (no image files, no icon dependency: SPEC §19 allows
 * no runtime deps besides three). Chunky flat shapes with a dark outline so they read at
 * 800x450 over any layer colour (SPEC §14 art direction).
 * All markup strings are built once at module load (or once per panel build for tinted pets).
 */
const INK = '#1b120c';
const sv = (body: string, vb = 32): string =>
  `<svg viewBox="0 0 ${vb} ${vb}" xmlns="http://www.w3.org/2000/svg" focusable="false">${body}</svg>`;
const st = (w = 2.2): string => `stroke="${INK}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"`;

// --------------------------------------------------------------------------------------------
// UI glyphs
// --------------------------------------------------------------------------------------------

export const ICON_COIN = sv(
  `<circle cx="16" cy="16" r="12.5" fill="#ffc531" ${st(2.4)}/>` +
    `<circle cx="16" cy="16" r="8" fill="none" stroke="#d48f0a" stroke-width="2"/>` +
    `<path d="M11.5 11.6 Q15.5 8.8 19.6 11" fill="none" stroke="#fff3b8" stroke-width="2" stroke-linecap="round"/>`,
);

/** Rewarded marker (SPEC §16: every rewarded button has a video icon). */
export const ICON_VIDEO = sv(
  `<rect x="3" y="6.5" width="26" height="19" rx="5" fill="#ff4f6d" ${st(2.4)}/>` +
    `<path d="M13 11.2 L21.4 16 L13 20.8 Z" fill="#fff8ec" ${st(1.6)}/>`,
);

export const ICON_SOUND_ON = sv(
  `<path d="M5 12 H10 L17 6 V26 L10 20 H5 Z" fill="#fff4e2" ${st()}/>` +
    `<path d="M21 11.5 Q24.5 16 21 20.5" fill="none" stroke="#fff4e2" stroke-width="2.6" stroke-linecap="round"/>` +
    `<path d="M24 8 Q30 16 24 24" fill="none" stroke="#fff4e2" stroke-width="2.6" stroke-linecap="round"/>`,
);

export const ICON_SOUND_OFF = sv(
  `<path d="M5 12 H10 L17 6 V26 L10 20 H5 Z" fill="#cbb79b" ${st()}/>` +
    `<path d="M21 12 L28 20 M28 12 L21 20" stroke="#ff6b5a" stroke-width="3" stroke-linecap="round"/>`,
);

/** Roadmap Phase 6: the Music toggle (two beamed notes; off = dimmed with a red slash). */
const NOTES = (fill: string): string =>
  `<path d="M11.6 22 V8.4 L24.6 5 V18.6" fill="none" stroke="${INK}" stroke-width="5.2" stroke-linejoin="round" stroke-linecap="round"/>` +
  `<path d="M11.6 22 V8.4 L24.6 5 V18.6" fill="none" stroke="${fill}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>` +
  `<ellipse cx="8.4" cy="22.6" rx="4.4" ry="3.3" transform="rotate(-22 8.4 22.6)" fill="${fill}" ${st()}/>` +
  `<ellipse cx="21.4" cy="19.2" rx="4.4" ry="3.3" transform="rotate(-22 21.4 19.2)" fill="${fill}" ${st()}/>`;

export const ICON_MUSIC_ON = sv(NOTES('#fff4e2'));

export const ICON_MUSIC_OFF = sv(
  NOTES('#cbb79b') +
    `<path d="M5.5 27 L27 5.5" stroke="${INK}" stroke-width="5.4" stroke-linecap="round"/>` +
    `<path d="M5.5 27 L27 5.5" stroke="#ff6b5a" stroke-width="3" stroke-linecap="round"/>`,
);

export const ICON_LIFT = sv(
  `<path d="M16 2 V7" stroke="#fff4e2" stroke-width="2.4"/>` +
    `<rect x="6" y="7" width="20" height="22" rx="3" fill="#7a5a3c" ${st()}/>` +
    `<path d="M11 7 V29 M16 7 V29 M21 7 V29" stroke="#4b3424" stroke-width="1.6"/>` +
    `<path d="M16 11 L23 19 H19 V25 H13 V19 H9 Z" fill="#ffc531" ${st(1.8)}/>`,
);

export const ICON_SHOP = sv(
  `<path d="M4 13 L7 5 H25 L28 13 Z" fill="#ff7b54" ${st()}/>` +
    `<path d="M10 5 L9 13 M16 5 V13 M22 5 L23 13" stroke="${INK}" stroke-width="1.6"/>` +
    `<rect x="6" y="13" width="20" height="14" rx="2" fill="#ffe2a8" ${st()}/>` +
    `<rect x="13" y="18" width="6" height="9" fill="#a8622e" ${st(1.6)}/>`,
);

export const ICON_CLOSE = sv(`<path d="M8 8 L24 24 M24 8 L8 24" stroke="currentColor" stroke-width="4" stroke-linecap="round"/>`);

export const ICON_BACKPACK = sv(
  `<path d="M11 8 Q11 3 16 3 Q21 3 21 8" fill="none" ${st(2.4)}/>` +
    `<rect x="6" y="8" width="20" height="21" rx="6" fill="#c9773b" ${st()}/>` +
    `<rect x="10" y="17" width="12" height="8" rx="2.5" fill="#a85e2a" ${st(1.6)}/>` +
    `<path d="M10 13 H22" stroke="${INK}" stroke-width="1.6"/>`,
);

export const ICON_SHIELD = sv(
  `<path d="M16 3 L27 7 V15 Q27 25 16 29.5 Q5 25 5 15 V7 Z" fill="#5fc9ff" ${st(2.4)}/>` +
    `<path d="M16 7 L23 9.5 V15 Q23 22 16 25.5 Z" fill="#c4ecff"/>`,
);

export const ICON_LEFT = sv(`<path d="M20 6 L9 16 L20 26" fill="none" stroke="currentColor" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>`);
export const ICON_RIGHT = sv(`<path d="M12 6 L23 16 L12 26" fill="none" stroke="currentColor" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>`);
export const ICON_UP = sv(`<path d="M6 21 L16 10 L26 21" fill="none" stroke="currentColor" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>`);
export const ICON_DOWN = sv(`<path d="M6 11 L16 22 L26 11" fill="none" stroke="currentColor" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/>`);

export const ICON_LOCK = sv(
  `<path d="M10 14 V10 Q10 4 16 4 Q22 4 22 10 V14" fill="none" ${st(2.6)}/>` +
    `<rect x="6" y="14" width="20" height="15" rx="3.5" fill="#9b8a76" ${st()}/>` +
    `<circle cx="16" cy="21" r="2.4" fill="${INK}"/>`,
);

export const ICON_STAR = sv(`<path d="M16 3 L19.8 11.4 L29 12.4 L22 18.5 L24 27.6 L16 22.8 L8 27.6 L10 18.5 L3 12.4 L12.2 11.4 Z" fill="#ffc531" ${st(2)}/>`);

/** Nemesis marker: a small flame. */
export const ICON_FLAME = sv(
  `<path d="M16 3 Q24 11 23.5 19 Q23 28 16 29 Q9 28 8.5 20 Q8.5 14 13 10 Q13.5 15 16 16 Q15 9 16 3 Z" fill="#ff7a2f" ${st(2)}/>` +
    `<path d="M16 18 Q20 21 19 25 Q17.5 27 16 27 Q13 26.5 13.5 23 Q14 20 16 18 Z" fill="#ffd15c"/>`,
);

export const ICON_BONE = sv(
  `<path d="M9 7 Q5 5 4.5 9 Q4 12 7 12.5 L19.5 25 Q20 28 23 27.5 Q27 27 25 23 Q28 24 28.5 20.5 Q28.5 17 24.5 17.5 L12.5 5.5 Q12 2 8.5 3 Q5.5 4.5 9 7 Z" fill="#f3e6c8" ${st(2)}/>`,
);

export const ICON_NOTE = sv(
  `<path d="M7 4 H21 L26 9 V28 H7 Z" fill="#fff1d0" ${st(2)}/>` +
    `<path d="M11 13 H22 M11 17.5 H20 M11 22 H17" stroke="#8a6a48" stroke-width="1.8" stroke-linecap="round"/>`,
);

export const ICON_CERT = sv(
  `<rect x="4" y="5" width="24" height="18" rx="2" fill="#fff1d0" ${st(2)}/>` +
    `<path d="M8 10 H20 M8 14 H17" stroke="#8a6a48" stroke-width="1.8" stroke-linecap="round"/>` +
    `<circle cx="22" cy="21" r="5.5" fill="#e0453a" ${st(2)}/>` +
    `<path d="M19 26 L18 30.5 L22 28.5 L26 30.5 L25 26" fill="#e0453a" ${st(1.6)}/>`,
);

export const ICON_EGG_GENERIC = egg('#e9d2a8', '#c7a979');

export const ICON_PICK = sv(
  `<path d="M5 11 Q16 2 27 11 Q16 7 5 11 Z" fill="#c8d0da" ${st(2)}/>` +
    `<path d="M16 8 L16 29" stroke="#9a6a3c" stroke-width="3.6" stroke-linecap="round"/>` +
    `<path d="M16 8 L16 29" stroke="${INK}" stroke-width="1" stroke-opacity="0.35"/>`,
);

/** The player's board badge when there is no avatar (a hard hat: no text to translate, QA R1-21). */
export const ICON_HARDHAT = sv(
  `<path d="M5.5 22 Q5.5 9.5 16 9.5 Q26.5 9.5 26.5 22 Z" fill="#ffc531" ${st(2.2)}/>` +
    `<path d="M16 9.5 V18" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>` +
    `<rect x="3" y="21" width="26" height="4.5" rx="2.2" fill="#e8a400" ${st(2)}/>`,
);

export const ICON_UPGRADE = sv(`<path d="M16 3 L27 15 H20.5 V28 H11.5 V15 H5 Z" fill="#7ee07e" ${st(2.2)}/>`);
export const ICON_PAW = sv(
  `<ellipse cx="16" cy="21" rx="7" ry="6" fill="#ffb3c7" ${st(2)}/>` +
    `<circle cx="8.5" cy="12.5" r="3" fill="#ffb3c7" ${st(1.8)}/><circle cx="14" cy="8.5" r="3" fill="#ffb3c7" ${st(1.8)}/>` +
    `<circle cx="19.5" cy="8.5" r="3" fill="#ffb3c7" ${st(1.8)}/><circle cx="24.5" cy="12.5" r="3" fill="#ffb3c7" ${st(1.8)}/>`,
);
export const ICON_MUSEUM = sv(
  `<path d="M3 12 L16 4 L29 12 Z" fill="#e9d2a8" ${st(2)}/>` +
    `<path d="M7 13 V24 M12.5 13 V24 M19.5 13 V24 M25 13 V24" stroke="#e9d2a8" stroke-width="3"/>` +
    `<path d="M7 13 V24 M12.5 13 V24 M19.5 13 V24 M25 13 V24" stroke="${INK}" stroke-width="1" stroke-opacity="0.5"/>` +
    `<rect x="4" y="24" width="24" height="4" rx="1" fill="#e9d2a8" ${st(2)}/>`,
);
export const ICON_REBIRTH = sv(
  `<path d="M25 10 A11 11 0 1 0 27 18" fill="none" stroke="#b98cff" stroke-width="3.6" stroke-linecap="round"/>` +
    `<path d="M20 9 L26.5 9.5 L26 3" fill="none" stroke="#b98cff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>`,
);
export const ICON_BOOST = sv(
  `<path d="M18 3 L7 18 H15 L13 29 L25 13 H17 Z" fill="#ffd84a" ${st(2)}/>`,
);
/** Roadmap Phase 7: Dig Fever, a pick head with a bolt through it (the meter, its button). */
export const ICON_FEVER = sv(
  `<path d="M4 12 Q15 3 26 9 Q15 8.5 4 12 Z" fill="#c8d0da" ${st(2)}/>` +
    `<path d="M15 8 L11 28" stroke="#9a6a3c" stroke-width="3.6" stroke-linecap="round"/>` +
    `<path d="M22 11 L16.5 20 H21 L18 29 L27 17 H22.5 L25.5 11 Z" fill="#fff1a6" ${st(1.8)}/>`,
);
export const ICON_WORM = sv(
  `<path d="M5 22 Q9 12 15 18 Q21 24 25 13" fill="none" stroke="${INK}" stroke-width="8" stroke-linecap="round"/>` +
    `<path d="M5 22 Q9 12 15 18 Q21 24 25 13" fill="none" stroke="#ff9fb4" stroke-width="5" stroke-linecap="round"/>` +
    `<circle cx="25.5" cy="11.5" r="1.3" fill="${INK}"/>`,
);
export const ICON_HEAT = sv(
  `<path d="M16 3 Q25 12 24 20 Q23 29 16 29 Q9 29 8 20 Q8 13 16 3 Z" fill="#ff6a2b" ${st(2)}/>` +
    `<path d="M16 15 Q20 19 19.5 23 Q19 26 16 26 Q13 26 12.5 23 Q12.5 19 16 15 Z" fill="#ffd25c"/>`,
);

export const ICON_LAMP = sv(
  `<path d="M6 17 Q6 6 16 6 Q26 6 26 17 Z" fill="#ffc531" ${st(2.2)}/><rect x="4" y="16" width="24" height="4" rx="2" fill="#ffd75e" ${st(1.8)}/>` +
    `<circle cx="16" cy="12" r="3.2" fill="#fff8d0" ${st(1.6)}/><path d="M16 22 V29 M10 21 L7 27 M22 21 L25 27" stroke="#ffe38a" stroke-width="2.4" stroke-linecap="round"/>`,
);
export const ICON_CLOVER = sv(
  `<circle cx="11" cy="11" r="5.4" fill="#5fd35f" ${st(2)}/><circle cx="21" cy="11" r="5.4" fill="#5fd35f" ${st(2)}/>` +
    `<circle cx="11" cy="20" r="5.4" fill="#5fd35f" ${st(2)}/><circle cx="21" cy="20" r="5.4" fill="#5fd35f" ${st(2)}/>` +
    `<path d="M16 16 Q19 24 24 29" fill="none" stroke="${INK}" stroke-width="2.4" stroke-linecap="round"/>`,
);
export const ICON_BEAM = sv(
  `<rect x="4" y="5" width="24" height="5" rx="1.5" fill="#c98a4a" ${st(2)}/><rect x="7" y="10" width="5" height="18" rx="1.5" fill="#c98a4a" ${st(2)}/>` +
    `<rect x="20" y="10" width="5" height="18" rx="1.5" fill="#c98a4a" ${st(2)}/>`,
);
export const ICON_SNOW = sv(
  `<path d="M16 3 V29 M4.7 9.5 L27.3 22.5 M27.3 9.5 L4.7 22.5" stroke="#9fe8ff" stroke-width="3.4" stroke-linecap="round"/>` +
    `<path d="M16 3 V29 M4.7 9.5 L27.3 22.5 M27.3 9.5 L4.7 22.5" stroke="${INK}" stroke-width="1" stroke-opacity="0.35"/>` +
    `<circle cx="16" cy="16" r="3.4" fill="#e9fbff" ${st(1.6)}/>`,
);
export const ICON_MOON = sv(`<path d="M21 4 Q9 6 9 17 Q9 27 21 28 Q13 24 13 16 Q13 8 21 4 Z" fill="#ffe38a" ${st(2.2)}/><circle cx="24" cy="10" r="1.4" fill="#fff4e2"/><circle cx="26" cy="19" r="1" fill="#fff4e2"/>`);

// --------------------------------------------------------------------------------------------
// Characters: the Hole Inspector (SPEC §11.1) and Gerald (§12). Original designs.
// --------------------------------------------------------------------------------------------

export const PORTRAIT_INSPECTOR = sv(
  `<rect x="0" y="0" width="48" height="48" rx="10" fill="#3c6b8f"/>` +
    `<path d="M10 48 Q10 38 24 37 Q38 38 38 48 Z" fill="#e8823a" ${st(2)}/>` +
    `<path d="M20 37.5 L24 44 L28 37.5" fill="#fff4e2" ${st(1.4)}/>` +
    `<circle cx="24" cy="26" r="11.5" fill="#f2c29b" ${st(2.2)}/>` +
    `<path d="M11 19 Q24 3 37 19 Z" fill="#ffc531" ${st(2.2)}/>` +
    `<rect x="8" y="17.5" width="32" height="4.6" rx="2.3" fill="#ffd75e" ${st(2)}/>` +
    `<rect x="22.2" y="8" width="3.6" height="8.5" rx="1.4" fill="#e0a417"/>` +
    `<path d="M17 25.2 H21.6 M26.4 25.2 H31" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>` +
    `<circle cx="19.3" cy="27" r="1.3" fill="${INK}"/><circle cx="28.7" cy="27" r="1.3" fill="${INK}"/>` +
    `<ellipse cx="24" cy="29.6" rx="2.3" ry="1.9" fill="#e39a76"/>` +
    `<path d="M15.5 33.4 Q19.6 29.8 24 32.4 Q28.4 29.8 32.5 33.4 Q28.4 36.2 24 34.4 Q19.6 36.2 15.5 33.4 Z" fill="#6b3d1e" ${st(1.4)}/>` +
    `<rect x="31" y="34" width="10" height="13" rx="1.5" fill="#d9b98a" ${st(1.6)}/>` +
    `<rect x="33.5" y="32.6" width="5" height="2.6" rx="1" fill="#9aa3ad" ${st(1)}/>` +
    `<path d="M33.5 39 H38.5 M33.5 42 H37" stroke="#7a5a3c" stroke-width="1.2"/>`,
  48,
);

export const PORTRAIT_GERALD = sv(
  `<ellipse cx="32" cy="38" rx="29" ry="23" fill="#8e7f9e" ${st(2.6)}/>` +
    `<ellipse cx="32" cy="44" rx="19" ry="13" fill="#b3a5c2"/>` +
    `<path d="M18 31 Q22 34 26 31" fill="none" stroke="${INK}" stroke-width="2.4" stroke-linecap="round"/>` +
    `<path d="M38 31 Q42 34 46 31" fill="none" stroke="${INK}" stroke-width="2.4" stroke-linecap="round"/>` +
    `<ellipse cx="32" cy="39" rx="6" ry="4.4" fill="#ff9fb4" ${st(2)}/>` +
    `<ellipse cx="14" cy="38" rx="3.4" ry="2.2" fill="#ffb3c7" opacity="0.8"/>` +
    `<ellipse cx="50" cy="38" rx="3.4" ry="2.2" fill="#ffb3c7" opacity="0.8"/>` +
    `<path d="M47 10 H53 L47 17 H53" fill="none" stroke="#fff4e2" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>` +
    `<path d="M55 3 H59 L55 8 H59" fill="none" stroke="#fff4e2" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`,
  64,
);

// --------------------------------------------------------------------------------------------
// Eggs (SPEC §7)
// --------------------------------------------------------------------------------------------

function egg(fill: string, spot: string, extra = ''): string {
  return sv(
    `<path d="M16 3 C9.5 3 5.5 13 5.5 19 C5.5 25.5 10 29.5 16 29.5 C22 29.5 26.5 25.5 26.5 19 C26.5 13 22.5 3 16 3 Z" fill="${fill}" ${st(2.2)}/>` +
      `<ellipse cx="11.5" cy="17" rx="2.2" ry="2.8" fill="${spot}"/><ellipse cx="19.5" cy="22.5" rx="2.6" ry="2" fill="${spot}"/>` +
      `<ellipse cx="19" cy="12" rx="1.6" ry="1.8" fill="${spot}"/>` +
      `<path d="M10 11 Q11.5 7.5 14 6.5" fill="none" stroke="#fff" stroke-opacity="0.55" stroke-width="2" stroke-linecap="round"/>` +
      extra,
  );
}

const EGGS: Record<string, string> = {
  dirt: egg('#b98552', '#7c522c'),
  stone: egg('#a9b1ba', '#6c757e'),
  crystal: egg('#b28cff', '#e5d6ff', `<path d="M16 9 L20 15 L16 21 L12 15 Z" fill="#7a4fe0" opacity="0.6"/>`),
  void: egg('#2f2748', '#4d3f78', `<circle cx="12" cy="22" r="0.9" fill="#fff"/><circle cx="21" cy="16" r="0.8" fill="#fff"/><circle cx="15" cy="13" r="0.7" fill="#fff"/>`),
  fossil: egg('#ffb347', '#e07f1a', `<path d="M11 19 L21 19" stroke="#fff4e2" stroke-width="2.4" stroke-linecap="round"/><circle cx="10.5" cy="19" r="1.8" fill="#fff4e2"/><circle cx="21.5" cy="19" r="1.8" fill="#fff4e2"/>`),
};

export function eggIcon(kind: string): string {
  return EGGS[kind] ?? ICON_EGG_GENERIC;
}

// --------------------------------------------------------------------------------------------
// Pets (SPEC §7): one tiny code-drawn critter per species shape, tinted by species colour.
// --------------------------------------------------------------------------------------------

function shade(hexColor: string, f: number): string {
  const n = parseInt(hexColor.slice(1), 16);
  const r = Math.max(0, Math.min(255, Math.round(((n >> 16) & 255) * f)));
  const g = Math.max(0, Math.min(255, Math.round(((n >> 8) & 255) * f)));
  const b = Math.max(0, Math.min(255, Math.round((n & 255) * f)));
  return '#' + ((r << 16) | (g << 8) | b).toString(16).padStart(6, '0');
}

const eye = (x: number, y: number, r = 1.5): string => `<circle cx="${x}" cy="${y}" r="${r}" fill="${INK}"/><circle cx="${x + r * 0.35}" cy="${y - r * 0.4}" r="${r * 0.35}" fill="#fff"/>`;

type PetDraw = (c: string, d: string) => string;

const PETS: Record<string, PetDraw> = {
  mole: (c, d) =>
    `<ellipse cx="15" cy="19" rx="11" ry="9" fill="${c}" ${st()}/><ellipse cx="25.5" cy="19.5" rx="3.6" ry="2.8" fill="#ff9fb4" ${st(1.8)}/>` +
    `${eye(19, 16, 1.2)}<path d="M8 27 l-2 3 M12 28 l-1 3 M18 28 l1 3" stroke="${d}" stroke-width="2" stroke-linecap="round"/>`,
  beetle: (c, d) =>
    `<path d="M6 14 l-3 -2 M6 19 l-3 0 M6 24 l-3 2 M26 14 l3 -2 M26 19 l3 0 M26 24 l3 2" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>` +
    `<ellipse cx="16" cy="19" rx="10" ry="10" fill="${c}" ${st()}/><path d="M16 9.5 V29" stroke="${d}" stroke-width="2"/>` +
    `<circle cx="16" cy="8" r="4.5" fill="${d}" ${st(1.8)}/><path d="M16 4 L16 0.8" stroke="#c8d0da" stroke-width="2.6" stroke-linecap="round"/>${eye(14, 8, 1)}${eye(18, 8, 1)}`,
  hound: (c, d) =>
    `<rect x="5" y="8" width="20" height="18" rx="8" fill="${c}" ${st()}/><path d="M8 9 Q2 14 6 22 Q10 19 10 11 Z" fill="${d}" ${st(1.8)}/>` +
    `<ellipse cx="25" cy="19" rx="4.5" ry="3.6" fill="${c}" ${st(1.8)}/><circle cx="28.5" cy="18" r="1.9" fill="${INK}"/>${eye(18, 14)}`,
  pig: (c, d) =>
    `<path d="M7 9 L9 3 L13 8 Z M25 9 L23 3 L19 8 Z" fill="${d}" ${st(1.8)}/><circle cx="16" cy="17" r="11" fill="${c}" ${st()}/>` +
    `<ellipse cx="16" cy="20.5" rx="5" ry="3.6" fill="${d}" ${st(1.8)}/><circle cx="14.3" cy="20.5" r="1" fill="${INK}"/><circle cx="17.7" cy="20.5" r="1" fill="${INK}"/>${eye(11.5, 14)}${eye(20.5, 14)}`,
  worm: (c, d) =>
    `<circle cx="6.5" cy="23" r="4" fill="${d}" ${st(1.8)}/><circle cx="11.5" cy="19.5" r="4.6" fill="${c}" ${st(1.8)}/>` +
    `<circle cx="17" cy="18" r="5" fill="${d}" ${st(1.8)}/><circle cx="23" cy="14" r="6" fill="${c}" ${st(2)}/>${eye(21.5, 12.5, 1.3)}${eye(25.5, 12.5, 1.3)}` +
    `<circle cx="23" cy="14" r="9" fill="${c}" opacity="0.18"/>`,
  moth: (c, d) =>
    `<ellipse cx="9.5" cy="15" rx="7.5" ry="9" fill="${c}" ${st()} transform="rotate(-20 9.5 15)"/>` +
    `<ellipse cx="22.5" cy="15" rx="7.5" ry="9" fill="${c}" ${st()} transform="rotate(20 22.5 15)"/>` +
    `<circle cx="9" cy="15" r="2.4" fill="${d}"/><circle cx="23" cy="15" r="2.4" fill="${d}"/>` +
    `<ellipse cx="16" cy="18" rx="3" ry="9" fill="${d}" ${st(1.8)}/><path d="M14.5 9.5 Q12 4 9.5 4 M17.5 9.5 Q20 4 22.5 4" fill="none" stroke="${INK}" stroke-width="1.6" stroke-linecap="round"/>`,
  newt: (c, d) =>
    `<path d="M4 22 Q2 16 8 18" fill="none" stroke="${c}" stroke-width="4" stroke-linecap="round"/>` +
    `<ellipse cx="15" cy="20" rx="10" ry="5.5" fill="${c}" ${st()}/><circle cx="24.5" cy="17.5" r="5" fill="${c}" ${st()}/>` +
    `<path d="M10 25 l-1 4 M19 25 l1 4" stroke="${INK}" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="18.5" r="1.4" fill="${d}"/><circle cx="16.5" cy="21" r="1.4" fill="${d}"/>${eye(25.5, 16.5, 1.3)}`,
  hedgehog: (c, d) =>
    `<path d="M3 24 L5 16 L8 19 L9 10 L13 15 L16 7 L19 14 L23 9 L24 17 L28 15 L27 24 Z" fill="${d}" ${st(1.8)}/>` +
    `<ellipse cx="17" cy="22" rx="11" ry="6" fill="${c}" ${st()}/><circle cx="28" cy="22" r="1.6" fill="${INK}"/>${eye(23, 20, 1.2)}`,
  armadillo: (c, d) =>
    `<path d="M4 25 Q4 9 17 9 Q28 9 28 25 Z" fill="${c}" ${st()}/><path d="M10 11.5 Q8 18 9 25 M16 9.5 V25 M22 11 Q24 18 23 25" fill="none" stroke="${d}" stroke-width="2"/>` +
    `<ellipse cx="28" cy="22" rx="3.6" ry="3" fill="${d}" ${st(1.6)}/>${eye(28.5, 21, 0.9)}`,
  crab: (c, d) =>
    `<circle cx="5" cy="12" r="3.6" fill="${c}" ${st(1.8)}/><circle cx="27" cy="12" r="3.6" fill="${c}" ${st(1.8)}/>` +
    `<path d="M7 15 L10 18 M25 15 L22 18 M9 25 l-3 3 M23 25 l3 3" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>` +
    `<ellipse cx="16" cy="21" rx="9.5" ry="6.5" fill="${c}" ${st()}/><path d="M13 15 V11 M19 15 V11" stroke="${INK}" stroke-width="1.6"/>${eye(13, 10.5, 1.4)}${eye(19, 10.5, 1.4)}<path d="M12 23 Q16 25.5 20 23" fill="none" stroke="${d}" stroke-width="1.8"/>`,
  rat: (c, d) =>
    `<path d="M5 22 Q0 24 2 29" fill="none" stroke="#ff9fb4" stroke-width="2.2" stroke-linecap="round"/>` +
    `<ellipse cx="14" cy="21" rx="10" ry="7" fill="${c}" ${st()}/><circle cx="21" cy="12" r="4.2" fill="${d}" ${st(1.8)}/>` +
    `<path d="M21 15 Q30 17 27 23 Q24 23 21 20 Z" fill="${c}" ${st(1.8)}/><circle cx="27.6" cy="21.8" r="1.4" fill="#ff9fb4"/>${eye(23.5, 18, 1.1)}` +
    `<rect x="6" y="11" width="7" height="6" rx="2" fill="#c79a5a" ${st(1.4)}/>`,
  cricket: (c, d) =>
    `<path d="M19 10 Q24 2 30 4 M17 10 Q19 3 24 1" fill="none" stroke="${INK}" stroke-width="1.5" stroke-linecap="round"/>` +
    `<ellipse cx="14" cy="18" rx="10" ry="6" fill="${c}" ${st()}/><path d="M10 18 L4 10 L8 26" fill="none" stroke="${d}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>` +
    `<circle cx="22" cy="14" r="4.2" fill="${d}" ${st(1.8)}/>${eye(23.5, 13.5, 1.1)}<path d="M15 23 l-1 5 M20 22 l2 5" stroke="${INK}" stroke-width="1.8" stroke-linecap="round"/>`,
  golem: (c, d) =>
    `<path d="M6 12 L11 5 H21 L26 12 V24 L21 29 H11 L6 24 Z" fill="${c}" ${st()}/><path d="M11 5 L14 12 H18 L21 5 M6 12 H26 M14 12 L11 29 M18 12 L21 29" fill="none" stroke="${d}" stroke-width="1.5"/>` +
    `<rect x="10.5" y="15" width="3.6" height="3" rx="1" fill="#fff6a8"/><rect x="18" y="15" width="3.6" height="3" rx="1" fill="#fff6a8"/>`,
  snail: (c, d) =>
    `<path d="M3 26 Q3 21 10 21 H27 Q30 21 29 26 Z" fill="#e8d9b0" ${st(1.8)}/><path d="M24 21 L25 14 M28 21 L29.5 15" stroke="${INK}" stroke-width="1.5" stroke-linecap="round"/>` +
    `<circle cx="25" cy="13.5" r="1.3" fill="${INK}"/><circle cx="29.5" cy="14.5" r="1.3" fill="${INK}"/>` +
    `<circle cx="14" cy="15" r="9" fill="${c}" ${st()}/><path d="M14 15 m-4 0 a4 4 0 1 1 4 4 a2 2 0 1 1 -2 -2" fill="none" stroke="${d}" stroke-width="2"/>` +
    `<path d="M14 6.5 q-2.5 -3 0 -4 q2.5 1 0 4" fill="#3fbf5a" ${st(1)}/>`,
  slug: (c, d) =>
    `<path d="M3 25 Q4 15 14 15 Q24 15 27 21 Q30 25 27 26 Z" fill="${c}" ${st()}/><path d="M22 16 L23 9 M26 18 L28.5 11.5" stroke="${INK}" stroke-width="1.6" stroke-linecap="round"/>` +
    `<circle cx="23" cy="8.5" r="1.5" fill="${INK}"/><circle cx="28.8" cy="11" r="1.5" fill="${INK}"/><path d="M8 20 Q12 18 16 20" fill="none" stroke="${d}" stroke-width="1.8"/>` +
    `<circle cx="5" cy="11" r="1.4" fill="#e9fbff"/><circle cx="9" cy="8" r="1" fill="#e9fbff"/>`,
  axolotl: (c, d) =>
    `<path d="M5 9 l-3 -2 M5 13 l-3.5 0 M5 17 l-3 2 M27 9 l3 -2 M27 13 l3.5 0 M27 17 l3 2" stroke="#ff8fb0" stroke-width="2.4" stroke-linecap="round"/>` +
    `<ellipse cx="16" cy="14" rx="11" ry="8.5" fill="${c}" ${st()}/><ellipse cx="16" cy="26" rx="7" ry="4.5" fill="${d}" ${st(1.8)}/>` +
    `${eye(11.5, 13, 1.4)}${eye(20.5, 13, 1.4)}<path d="M13 17.5 Q16 19.5 19 17.5" fill="none" stroke="${INK}" stroke-width="1.6" stroke-linecap="round"/>`,
};

/** Code-drawn pet portrait for a species shape (SpeciesDef.shape), tinted by its colour. */
export function petIcon(shape: string, color: number): string {
  const c = '#' + (color & 0xffffff).toString(16).padStart(6, '0');
  const d = shade(c, 0.72);
  const draw = PETS[shape] ?? PETS.mole;
  return sv(draw(c, d));
}

// --------------------------------------------------------------------------------------------
// Weird Finds (SPEC §10.1): code-drawn icons by FindDef.icon; unknown icons use a mystery parcel.
// --------------------------------------------------------------------------------------------

const FINDS: Record<string, string> = {
  duck:
    `<ellipse cx="15" cy="22" rx="11" ry="7" fill="#ffd83d" ${st()}/><circle cx="21" cy="12" r="6" fill="#ffd83d" ${st()}/>` +
    `<path d="M26 12 L31 13.5 L26 15.5 Z" fill="#ff8a2a" ${st(1.6)}/>${eye(22, 10.5, 1.3)}<path d="M9 20 Q13 17 16 21" fill="none" stroke="#e3b000" stroke-width="2"/>`,
  keys:
    `<circle cx="10" cy="10" r="6" fill="none" stroke="#ffc531" stroke-width="3.4"/><circle cx="10" cy="10" r="6" fill="none" ${st(1)}/>` +
    `<path d="M14 14 L26 26 M21 21 L24 18 M24 24 L27 21" stroke="#c8d0da" stroke-width="3.2" stroke-linecap="round"/>`,
  sandwich:
    `<path d="M4 19 L16 7 L28 19 Z" fill="#f4d394" ${st()}/><path d="M5 19 H27 V22 H5 Z" fill="#7ac74f" ${st(1.6)}/>` +
    `<path d="M5 22 H27 V25 H5 Z" fill="#ff7b6a" ${st(1.6)}/><path d="M4 25 H28 L16 28 Z" fill="#f4d394" ${st(1.8)}/>`,
  sock:
    `<path d="M10 3 H20 V17 L26 21 Q29 24 26 27.5 Q23 30 19 27 L11 21 Q9 19.5 10 16 Z" fill="#7fb8ff" ${st()}/>` +
    `<path d="M10 7 H20 M10 11 H20" stroke="#fff" stroke-width="2.4"/>`,
  phone:
    `<rect x="9" y="3" width="14" height="26" rx="3" fill="#5a6270" ${st()}/><rect x="11.5" y="7" width="9" height="13" rx="1" fill="#9fd6a2"/>` +
    `<circle cx="16" cy="24.5" r="1.8" fill="#c8d0da"/><path d="M23 6 V1.5" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>`,
  gnome:
    `<path d="M16 2 L24 15 H8 Z" fill="#ff4f4f" ${st()}/><circle cx="16" cy="17" r="5" fill="#f2c29b" ${st(1.8)}/>` +
    `<path d="M10 19 Q16 31 22 19 Q19 23 16 22 Q13 23 10 19 Z" fill="#fff4e2" ${st(1.6)}/><rect x="9" y="25" width="14" height="5" rx="2" fill="#3f7fd9" ${st(1.6)}/>`,
  bottle:
    `<rect x="13" y="2" width="6" height="5" rx="1" fill="#a8622e" ${st(1.6)}/><path d="M12 7 H20 V11 Q25 13 25 18 V28 H7 V18 Q7 13 12 11 Z" fill="#8fe0c8" fill-opacity="0.85" ${st()}/>` +
    `<rect x="10" y="17" width="12" height="7" rx="1" fill="#fff1d0" ${st(1.2)} transform="rotate(-8 16 20)"/>`,
  map:
    `<path d="M3 7 L11 4 L21 7 L29 4 V25 L21 28 L11 25 L3 28 Z" fill="#f3dfae" ${st()}/><path d="M11 4 V25 M21 7 V28" stroke="#c4a46a" stroke-width="1.6"/>` +
    `<path d="M13 16 L18 21 M18 16 L13 21" stroke="#e0453a" stroke-width="2.6" stroke-linecap="round"/>`,
  capsule:
    `<rect x="7" y="6" width="18" height="22" rx="3" fill="#c8d0da" ${st()}/><rect x="5" y="4" width="22" height="6" rx="2" fill="#9aa3ad" ${st(1.8)}/>` +
    `<text x="16" y="22" font-size="8" font-weight="900" text-anchor="middle" fill="${INK}" font-family="sans-serif">97</text>`,
  toothbrush:
    `<path d="M5 27 L22 10" stroke="#5fd35f" stroke-width="4.5" stroke-linecap="round"/><path d="M5 27 L22 10" stroke="${INK}" stroke-width="1" stroke-opacity="0.4"/>` +
    `<rect x="20" y="3" width="8" height="10" rx="1.5" fill="#fff4e2" ${st(1.8)} transform="rotate(45 24 8)"/>`,
  door:
    `<path d="M8 29 V9 Q8 3 16 3 Q24 3 24 9 V29 Z" fill="#a8622e" ${st()}/><path d="M12 12 H20 M12 17 H20 M12 22 H20" stroke="#7c4520" stroke-width="1.6"/>` +
    `<circle cx="20.5" cy="19" r="1.6" fill="#ffc531" ${st(1)}/>`,
  ladder:
    `<path d="M9 2 V30 M23 2 V30" stroke="#c98a4a" stroke-width="3.6" stroke-linecap="round"/><path d="M9 8 H23 M9 14 H23 M9 20 H23 M9 26 H23" stroke="#c98a4a" stroke-width="2.8"/>` +
    `<path d="M9 2 V30 M23 2 V30" stroke="${INK}" stroke-width="1" stroke-opacity="0.4"/>`,
  globe:
    `<circle cx="16" cy="13" r="10" fill="#cfefff" fill-opacity="0.9" ${st()}/><path d="M9 17 Q16 12 23 17 V20 H9 Z" fill="#fff"/>` +
    `<rect x="14.5" y="12" width="3" height="5" fill="#8a5a3c"/><path d="M7 23 H25 L23 29 H9 Z" fill="#a8622e" ${st(1.8)}/>`,
  lavalamp:
    `<path d="M12 2 H20 L23 22 H9 Z" fill="#ff6a8a" fill-opacity="0.9" ${st()}/><circle cx="15" cy="9" r="2.4" fill="#ffd25c"/><circle cx="17.5" cy="16" r="3" fill="#ffd25c"/>` +
    `<path d="M9 22 H23 L25 29 H7 Z" fill="#9aa3ad" ${st(1.8)}/>`,
  sign:
    `<path d="M15 14 V30" stroke="#a8622e" stroke-width="3.4"/><rect x="3" y="4" width="26" height="11" rx="2" fill="#f3dfae" ${st()}/>` +
    // Scrawled lettering and a down arrow instead of an English word (QA R1-21: no text in icons).
    `<path d="M7 8 H17 M7 11.4 H14.5" stroke="${INK}" stroke-width="1.7" stroke-linecap="round"/>` +
    `<path d="M23 6.6 V12.4 M20.6 10.2 L23 12.6 L25.4 10.2" fill="none" stroke="#d0352b" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`,
  // --- Lane F finds (indices 15..39) ---
  remote:
    `<g transform="rotate(-14 16 16)"><rect x="10" y="3" width="12" height="26" rx="4" fill="#4a5262" ${st()}/><circle cx="16" cy="7.5" r="2.2" fill="#ff4f4f" ${st(1.4)}/>` +
    `<circle cx="16" cy="13.5" r="3" fill="#5fc9ff" ${st(1.4)}/><path d="M12.8 19.5h.01M16 19.5h.01M19.2 19.5h.01M12.8 23.5h.01M16 23.5h.01M19.2 23.5h.01" stroke="#ffc531" stroke-width="2.4" stroke-linecap="round"/></g>`,
  jigsaw:
    `<path d="M4.5 10 H10.5 A3.5 3.5 0 1 1 16.5 10 H22.5 V16 A3.5 3.5 0 1 1 22.5 22 V28 H4.5 V22 A3.5 3.5 0 1 0 4.5 16 Z" fill="#6fc3ff" ${st()}/>` +
    `<path d="M9.5 25 Q8.5 21.5 12 21.5 Q13.5 18.5 16.5 20 Q20 19.5 19.5 25 Z" fill="#fff"/>`,
  boot:
    `<path d="M7.5 3.5 H18.5 V17 Q27 17.5 27 25 V28 H7 Z" fill="#3fbf5a" ${st()}/><path d="M11 10 V20" stroke="#bff5bf" stroke-width="2" stroke-linecap="round"/>` +
    `<rect x="6.5" y="3" width="13" height="4.5" rx="1.5" fill="#7ee07e" ${st(1.8)}/><rect x="5.5" y="25.5" width="23" height="3.8" rx="1.5" fill="#2f6b3d" ${st(1.8)}/>`,
  calculator:
    `<rect x="7" y="3" width="18" height="26" rx="3" fill="#3f7fd9" ${st()}/><rect x="15.5" y="5.4" width="6.5" height="2.4" rx="0.6" fill="#3a2a4a"/>` +
    `<rect x="10" y="9.5" width="12" height="5.5" rx="1.2" fill="#c6f08a" ${st(1.4)}/>` +
    `<path d="M12 19h.01M16 19h.01M20 19h.01M12 22.6h.01M16 22.6h.01M20 22.6h.01M12 26.2h.01M16 26.2h.01M20 26.2h.01" stroke="#fff4e2" stroke-width="2.6" stroke-linecap="round"/>`,
  kite:
    `<path d="M15 23 Q11 26.5 16 27.5 T22 30" fill="none" stroke="${INK}" stroke-width="1.6" stroke-linecap="round"/><path d="M15 2 L25 10 L15 23 L5 10 Z" fill="#ff4f6d"/>` +
    `<path d="M15 2 L25 10 H15 Z M15 10 V23 L5 10 Z" fill="#ffd84a"/><path d="M15 2 L25 10 L15 23 L5 10 Z M15 2 V23 M5 10 H25" fill="none" ${st(2)}/>` +
    `<path d="M11.5 24.4 L15 27.4 V24.4 L11.5 27.4 Z M18.25 27.1 L21.75 30.1 V27.1 L18.25 30.1 Z" fill="#5fc9ff" ${st(1.2)}/>`,
  stoneduck:
    `<ellipse cx="15" cy="22" rx="11" ry="7" fill="#aab3bd" ${st()}/><circle cx="21" cy="12" r="6" fill="#aab3bd" ${st()}/>` +
    `<path d="M26 12 L31 13.5 L26 15.5 Z" fill="#7d858f" ${st(1.6)}/><circle cx="22" cy="10.5" r="1.3" fill="${INK}"/>` +
    `<path d="M7.5 18.5 L10.5 21.5 L9 25 M18 24.5 L21.5 26.5 M17.5 8 L19 10" fill="none" stroke="#6c757e" stroke-width="1.6" stroke-linecap="round"/>`,
  sundial:
    `<path d="M11 21 H21 L23 29 H9 Z" fill="#b9a58a" ${st()}/><ellipse cx="16" cy="19" rx="12" ry="4.5" fill="#ffc531" ${st()}/>` +
    `<path d="M6.5 19 H8 M24 19 H25.5 M16 21.6 V23" stroke="#a86a08" stroke-width="1.4" stroke-linecap="round"/><path d="M10 19 H21 L10 9 Z" fill="#d48f0a" ${st(1.8)}/>` +
    `<path d="M27.5 2.5 Q22 3.5 22 8 Q22 12.5 27.5 13 Q25.5 11 25.5 7.75 Q25.5 4.5 27.5 2.5 Z" fill="#fff4e2" ${st(1.4)}/>`,
  bowling:
    `<circle cx="16" cy="16" r="12.5" fill="#5a4fe0" ${st(2.4)}/><path d="M7.8 13.5 Q8.5 8.5 12 6.8" fill="none" stroke="#a99cff" stroke-width="2.4" stroke-linecap="round"/>` +
    `<circle cx="16" cy="9.3" r="1.9" fill="${INK}"/><circle cx="21" cy="10.8" r="1.9" fill="${INK}"/><circle cx="17.8" cy="15.5" r="2.3" fill="${INK}"/>`,
  painting:
    `<path d="M4 9 L11 4 L24 4.5 L29 10 L28 25 L19 29 L6 27.5 L3 18 Z" fill="#dcc092" ${st()}/><circle cx="12" cy="10.5" r="2.3" fill="#c8402a"/>` +
    `<path d="M12 13 V20 L9 25.5 M12 20 L15 25.5 M12 15.5 L20.4 15 M19 9 L22 22" fill="none" stroke="#c8402a" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>` +
    `<path d="M20 21.5 L24.5 20.5 L25.5 24.5 Q23.5 27 21.5 25.5 Z" fill="#c8402a"/>`,
  trophy:
    `<path d="M9.5 7 Q4 7 4.5 11 Q5 14.5 10 14.5 M22.5 7 Q28 7 27.5 11 Q27 14.5 22 14.5" fill="none" ${st(2.4)}/><path d="M9 4 H23 V10 Q23 18 16 19 Q9 18 9 10 Z" fill="#c8d0da" ${st()}/>` +
    `<path d="M14 18.5 H18 L19 23 H13 Z" fill="#aab3bd" ${st(1.8)}/><rect x="9" y="23" width="14" height="6" rx="1.5" fill="#7a5a3c" ${st()}/>` +
    `<rect x="12.5" y="24.8" width="7" height="2.4" rx="0.6" fill="#c8d0da"/><path d="M12.5 7 V12" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-opacity="0.8"/>`,
  book:
    `<rect x="8" y="5" width="19" height="23" rx="1.5" fill="#fff1d0" ${st(1.8)}/><path d="M17 24 V30.5 L18.5 29 L20 30.5 V24" fill="#ffc531" ${st(1.4)}/>` +
    `<rect x="5" y="3" width="19" height="23" rx="2" fill="#e0453a" ${st()}/><path d="M9.5 3.5 V25.5" stroke="#a52a20" stroke-width="2.2"/>` +
    `<rect x="12.5" y="8" width="8" height="5.5" rx="1" fill="#fff1d0" ${st(1.4)}/>`,
  tablet:
    `<g transform="rotate(-6 16 16)"><path d="M5 7 Q5 4 8 4 H24 Q27 4 27 7 V21 L23.5 24 L25 29 H8 Q5 29 5 26 Z" fill="#d68a57" ${st()}/>` +
    `<path d="M9 10 H23 M9 14.5 H22 M9 19 H20.5 M9 23.5 H17" stroke="#8a4f2a" stroke-width="2.2" stroke-dasharray="2.6 1.6"/></g>`,
  tooth:
    `<path d="M7 6 Q7 3 11 3 Q14 3 16 5 Q18 3 21 3 Q25 3 25 7 Q25 13 23 17 L21.5 27 Q21 29 19.5 28 L17.5 20 Q16 18.5 14.5 20 L12.5 28 Q11 29 10.5 27 L9 17 Q7 13 7 6 Z" fill="#fff8ec" ${st()}/>` +
    `<path d="M20.5 7.5 Q22.5 11.5 20.5 15.5" fill="none" stroke="#e3cfa8" stroke-width="2" stroke-linecap="round"/>` +
    `<path d="M27.5 19 Q27.9 21.6 30.5 22 Q27.9 22.4 27.5 25 Q27.1 22.4 24.5 22 Q27.1 21.6 27.5 19 Z" fill="#ffc531" ${st(1)}/>`,
  tuningfork:
    `<path d="M5.5 5 Q3 9 5.5 13 M26.5 5 Q29 9 26.5 13" fill="none" stroke="#48a8ff" stroke-width="2.4" stroke-linecap="round"/>` +
    `<path d="M11 4 V14 Q11 20 16 20 Q21 20 21 14 V4 M16 20 V26" fill="none" stroke="${INK}" stroke-width="5.4" stroke-linecap="round"/>` +
    `<path d="M11 4 V14 Q11 20 16 20 Q21 20 21 14 V4 M16 20 V26" fill="none" stroke="#c8d0da" stroke-width="3" stroke-linecap="round"/><circle cx="16" cy="27" r="2.6" fill="#c8d0da" ${st(1.8)}/>`,
  bowtie:
    `<path d="M15 14 L5 8 Q2 16 5 24 L15 18 Z M17 14 L27 8 Q30 16 27 24 L17 18 Z" fill="#ff4f6d" ${st()}/>` +
    `<path d="M8.5 13h.01M8 19.5h.01M23.5 13h.01M24 19.5h.01" stroke="#fff4e2" stroke-width="2.6" stroke-linecap="round"/><rect x="13" y="12" width="6" height="8" rx="2" fill="#d12f4d" ${st(1.8)}/>`,
  crystalball:
    `<circle cx="16" cy="12.5" r="10" fill="#b28cff" ${st()}/><ellipse cx="16" cy="16.5" rx="4.2" ry="1.7" fill="#4d3f78"/>` +
    `<path d="M10 10 Q10.8 6.2 14.5 5.2" fill="none" stroke="#f1e8ff" stroke-width="2.2" stroke-linecap="round"/><path d="M8.5 22 Q16 26 23.5 22 L26 29 H6 Z" fill="#ffc531" ${st(1.8)}/>` +
    `<path d="M25.5 2 Q26 5 29 5.5 Q26 6 25.5 9 Q25 6 22 5.5 Q25 5 25.5 2 Z" fill="#fff4e2" ${st(1)}/>`,
  disco:
    `<path d="M16 1.5 V7.5" stroke="${INK}" stroke-width="2" stroke-linecap="round"/><circle cx="16" cy="18" r="11" fill="#c8d0da" ${st()}/>` +
    `<path d="M10.8 13.6 H15.4 V17.4 H10.8 Z" fill="#7fd3ff"/><path d="M16.6 18.6 H21.8 V22.4 H16.6 Z" fill="#ff9fe0"/><path d="M6 2 Q6.6 5.4 10 6 Q6.6 6.6 6 10 Q5.4 6.6 2 6 Q5.4 5.4 6 2 Z" fill="#fff4e2" ${st(1)}/>` +
    `<path d="M6.2 13 H25.8 M5 18 H27 M6.2 23 H25.8 M16 7 V29 M10.5 8.5 Q6 18 10.5 27.5 M21.5 8.5 Q26 18 21.5 27.5" fill="none" stroke="#7d8794" stroke-width="1.3"/>`,
  thermometer:
    `<rect x="11.5" y="2.5" width="7" height="20" rx="3.5" fill="#fff4e2" ${st()}/><circle cx="15" cy="24.5" r="5" fill="#ff4f4f" ${st()}/>` +
    `<path d="M15 6 V22" stroke="#ff4f4f" stroke-width="3" stroke-linecap="round"/><circle cx="12.8" cy="24" r="1.2" fill="#ffb3b3"/>` +
    `<path d="M20.5 7 H23 M20.5 11 H23 M20.5 15 H23" stroke="${INK}" stroke-width="1.8" stroke-linecap="round"/>`,
  extinguisher:
    `<path d="M10.5 6.5 L5.5 4.5 M16.5 7.5 Q24.5 7 24.5 14 V21" fill="none" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/>` +
    `<rect x="8" y="10" width="12" height="19" rx="4" fill="#e0453a" ${st()}/><rect x="10.5" y="5.5" width="7" height="5" rx="1.2" fill="#9aa3ad" ${st(1.8)}/>` +
    `<rect x="10.5" y="16" width="7" height="7" rx="1" fill="#fff4e2" ${st(1.2)}/><path d="M23 21 H26 L27 25.5 H22 Z" fill="${INK}"/><circle cx="27" cy="28.5" r="1.8" fill="#e9e2d6" ${st(1)}/>`,
  icecube:
    `<path d="M5 11 L11 5 H27 L21 11 Z" fill="#e9fbff" ${st(2)}/><path d="M21 11 L27 5 V21 L21 27 Z" fill="#6fcbe8" ${st(2)}/><path d="M5 11 H21 V27 H5 Z" fill="#9fe8ff" ${st(2)}/>` +
    `${eye(10, 18.5, 1.3)}${eye(16, 18.5, 1.3)}<path d="M7.5 15.5 L11.5 16.5 M18.5 15.5 L14.5 16.5 M10.5 23 H15.5" stroke="${INK}" stroke-width="1.6" stroke-linecap="round"/>`,
  alarmclock:
    `<path d="M10 24 L7 29.5 M22 24 L25 29.5" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/><path d="M5 13 A5.8 5.8 0 0 1 13 5 Z M27 13 A5.8 5.8 0 0 0 19 5 Z" fill="#ffc531" ${st(1.8)}/>` +
    `<circle cx="16" cy="17" r="10" fill="#ff4f6d" ${st()}/><circle cx="16" cy="17" r="7" fill="#fff4e2" ${st(1.4)}/>` +
    `<path d="M16 17 V12.5 M16 17 L19.5 18.5" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>`,
  manual:
    `<rect x="7" y="3" width="19" height="26" rx="2" fill="#7a5cff" ${st()}/><path d="M4.5 7.5 H9.5 M4.5 13 H9.5 M4.5 18.5 H9.5 M4.5 24 H9.5" stroke="${INK}" stroke-width="3.6" stroke-linecap="round"/>` +
    `<path d="M4.5 7.5 H9.5 M4.5 13 H9.5 M4.5 18.5 H9.5 M4.5 24 H9.5" stroke="#dfe5ec" stroke-width="1.6" stroke-linecap="round"/>` +
    `<path d="M17.5 7.5 V18.5 M13 14 L17.5 18.5 L22 14 M12 23.5 H23" fill="none" stroke="#fff4e2" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>`,
  blackhole:
    `<g transform="rotate(-15 16 16)"><ellipse cx="16" cy="16" rx="14" ry="5" fill="#ff9a3c" ${st(2)}/><circle cx="16" cy="14.5" r="6" fill="#140c24" stroke="#c79bff" stroke-width="2.4"/>` +
    `<path d="M2.6 17 Q16 25 29.4 17 Q16 20.5 2.6 17 Z" fill="#ffd25c" ${st(1.6)}/></g>`,
  form:
    `<path d="M7 3 H21 L26 8 V29 H7 Z" fill="#fff1d0" ${st(2)}/><path d="M10.5 9.5 h3.5 v3.5 h-3.5 Z M10.5 15.5 h3.5 v3.5 h-3.5 Z" fill="#fff" ${st(1.3)}/>` +
    `<path d="M16.5 11.25 H22.5 M16.5 17.25 H22.5 M10.5 23.5 H14.5" stroke="#8a6a48" stroke-width="1.8" stroke-linecap="round"/><circle cx="20.5" cy="24" r="3" fill="#b98cff" ${st(1.4)}/>` +
    `<ellipse cx="20.5" cy="24" rx="5.2" ry="1.5" fill="none" stroke="#ff7b54" stroke-width="1.6" transform="rotate(-20 20.5 24)"/>`,
  clipboard:
    `<rect x="6" y="4" width="20" height="26" rx="2.5" fill="#c98a4a" ${st()}/><rect x="9" y="6.5" width="14" height="21" rx="1" fill="#fff4e2" ${st(1.4)}/>` +
    `<rect x="11.5" y="2" width="9" height="5" rx="1.5" fill="#c8d0da" ${st(1.8)}/><path d="M11.5 11 H20.5 M11.5 14.5 H18" stroke="#8a6a48" stroke-width="1.6" stroke-linecap="round"/>` +
    `<path d="M16 17.1 L17.4 20.1 L20.7 20.5 L18.2 22.7 L18.9 25.8 L16 24.2 L13.1 25.8 L13.8 22.7 L11.3 20.5 L14.6 20.1 Z" fill="#ffc531" ${st(1.2)}/>`,
};

const FIND_GENERIC =
  `<rect x="5" y="9" width="22" height="18" rx="3" fill="#d9a066" ${st()}/><path d="M5 15 H27 M16 9 V27" stroke="#a8622e" stroke-width="2"/>` +
  `<text x="16" y="7.5" font-size="9" font-weight="900" text-anchor="middle" fill="#ffc531" stroke="${INK}" stroke-width="0.8" font-family="sans-serif">?</text>`;

export function findIcon(iconKey: string): string {
  return sv(FINDS[iconKey] ?? FIND_GENERIC);
}
