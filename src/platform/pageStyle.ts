/**
 * Lane A (QA R3-04). CrazyGames technical requirements: put `user-select: none` on the body with
 * the -webkit-, -moz- and -ms- prefixes, so a long press or a drag never selects text. index.html
 * has all four declarations on `html, body`, but the build's CSS minifier drops the prefixes its
 * browser targets do not need. This rule is a JS string (the CSS minifier never sees it), applied
 * at boot by src/main.ts before anything else, so the shipped page always carries all four.
 */

/** id of the injected <style> element (one per document). */
export const PAGE_STYLE_ID = 'dh-page-style';

/** The page rule: every user-select spelling the CrazyGames page lists, on html and body. */
export const PAGE_STYLE_CSS =
  'html,body{-webkit-user-select:none;-moz-user-select:none;-ms-user-select:none;user-select:none;-webkit-touch-callout:none}';

/** The slice of Document this needs (a fake in tests). */
export interface PageStyleDoc {
  getElementById(id: string): unknown;
  createElement(tag: 'style'): { id: string; textContent: string | null };
  readonly head: { appendChild(node: never): unknown } | null;
}

/**
 * Add the page rule once. Returns true when it is in the document (added now or already there).
 * Never throws: a page without a head simply keeps index.html's own rule.
 */
export function applyPageStyle(doc: PageStyleDoc | null | undefined): boolean {
  try {
    if (!doc) return false;
    if (doc.getElementById(PAGE_STYLE_ID)) return true;
    const head = doc.head;
    if (!head) return false;
    const el = doc.createElement('style');
    el.id = PAGE_STYLE_ID;
    el.textContent = PAGE_STYLE_CSS;
    head.appendChild(el as never);
    return true;
  } catch {
    return false;
  }
}
