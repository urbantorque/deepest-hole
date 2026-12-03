/**
 * Lane U. The display font (ROADMAP opportunity 4): Nunito, the variable Latin subset, shipped
 * inline as a woff2 data URL (Vite `?inline`), so the type looks the same on every device and the
 * build stays at two files. Before it, Windows with Office drew the UI in Arial Rounded (where ’
 * looks like an acute accent: "aren´t") and ChromeOS and Android fell back to Roboto.
 *
 * Source: @fontsource-variable/nunito 5.3.0 (devDependency), file nunito-latin-wght-normal.woff2,
 * Copyright 2014 The Nunito Project Authors (https://github.com/googlefonts/nunito), licensed
 * under the SIL Open Font License 1.1 (bundled unmodified with the game; the CSS family name is
 * only a local alias). The unicode-range below is copied from that
 * package's index.css (the nunito-latin-wght-normal block): glyphs outside it (→, ▲, ★...) fall
 * through to the next font in the stack.
 */
import NUNITO_LATIN_WOFF2 from '@fontsource-variable/nunito/files/nunito-latin-wght-normal.woff2?inline';
// Roadmap Phase 5: Turkish (ğ ş İ) and Polish (ą ć ę ł ń ś ź ż) need Latin Extended-A. A second face with
// its own unicode-range: the browser only uses its glyphs where a string needs them (35 KB inline).
import NUNITO_LATIN_EXT_WOFF2 from '@fontsource-variable/nunito/files/nunito-latin-ext-wght-normal.woff2?inline';

/** Our own family name, so a locally installed "Nunito" can never stand in for the shipped file. */
export const FONT_FAMILY = 'DH Nunito';

/** Copied from the package's index.css (the nunito-latin-ext-wght-normal block). */
export const NUNITO_LATIN_EXT_RANGE =
  'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF';

export const NUNITO_LATIN_RANGE =
  'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';

/**
 * The @font-face rule, first in the injected sheet. font-display: block: the data URL decodes at
 * once, so there is no fallback flash and no swap that would move HUD text after the first frame.
 */
export const FONT_CSS =
  '/* Nunito, Copyright 2014 The Nunito Project Authors, SIL Open Font License 1.1 */\n' +
  '@font-face{font-family:"' +
  FONT_FAMILY +
  '";font-style:normal;font-weight:200 1000;font-display:block;src:url("' +
  NUNITO_LATIN_WOFF2 +
  '") format(\'woff2-variations\');unicode-range:' +
  NUNITO_LATIN_RANGE +
  '}\n' +
  '@font-face{font-family:"' +
  FONT_FAMILY +
  '";font-style:normal;font-weight:200 1000;font-display:block;src:url("' +
  NUNITO_LATIN_EXT_WOFF2 +
  '") format(\'woff2-variations\');unicode-range:' +
  NUNITO_LATIN_EXT_RANGE +
  '}\n';
