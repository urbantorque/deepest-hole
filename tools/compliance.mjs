// SPEC §20.6 / §0.4: COMPLIANCE.md must exist and contain no ❌ on a P0 line.
//
// Tier rules (QA R2-28: P0 is decided from the tier token alone; no word in a line's text can
// exempt it, as "deviation" used to):
//  - A checklist item is any list item ("-", "*", "+", "1." or "1)") or table row ("|") that
//    starts with a mark or a tier token (QA R3-25: numbered and "+" items count too). The mark is
//    ✅ met, ⚠️ partial or ❌ not met, and the tier token must follow it: P0, P1, P2 or Guideline.
//    An item with a tier token but a missing or unknown mark (✔️, ✖, ✓, [x], ...) fails; so does
//    an item with a mark but no tier token right after it, and a list line with a mark anywhere
//    else (a P0 line cannot hide behind a typo or a look-alike glyph). Quoted ("> - ...") items
//    count, and so does any other line (a paragraph, a heading, a "•" bullet) that starts with a
//    mark or a look-alike followed by a tier token (review of QA R3-25).
//  - ❌ on a P0 line fails.
//  - ⚠️ on a P0 line passes only when the same line names the DECISIONS.md decision that records
//    the limitation, as  Recorded limitation: DECISIONS.md "<decision title>"  (straight or curly
//    quotes), and DECISIONS.md has a decision with exactly that title: a "- **topic**" line whose
//    whole bold topic is the title (a trailing parenthetical inside the bold, like
//    "(SPEC §16 / COMPLIANCE L67, R2-04)", may follow it), or a heading whose whole text is the
//    title (same rule). The title needs at least 3 words (QA R3-25: "e", "Ad" or "Lane" used to
//    match any topic or heading containing them). A mention in some other decision's prose does
//    not count. Every such line is printed as a warning.
//    A ⚠️ P0 line without that reference, or naming a decision DECISIONS.md lacks, fails.
//  - P1, P2 and Guideline lines never fail the check; their ⚠️ / ❌ lines are listed.
//
// `node tools/compliance.mjs --self-check` runs only the built-in self-check (no test framework);
// every normal run does the self-check first and stops if the checker itself is broken.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** A list item ("-", "*", "+", "1." or "1)") or a table row, and the text after its marker. */
const ITEM = /^\s*(?:[-*+]|\d{1,3}[.)]|\|)\s*(.*)$/u;
/** Blockquote markers and a heading's #s in front of a line ("> - ❌ P0", "### ❌ P0"): read past them. */
const LEAD = /^\s*(?:>\s*)*(?:#{1,6}\s+)?/u;
const TIER = '(P0|P1|P2|Guideline)(?![\\w-])';
/** An item's start: a run of mark-like characters (maybe none), then a tier token. */
const HEAD = new RegExp('^([^\\s\\w|·]*)\\s*' + TIER, 'u');
/**
 * Any other line (a paragraph, a heading, a quote, a "•" or dash bullet) that starts with a mark or
 * a look-alike and then a tier token is an item too (review of QA R3-25: "❌ P0 · broken." on a line
 * of its own used to be skipped). A line that starts with a bare tier word is prose ("P0 lines ...").
 */
const BARE = new RegExp('^\\s*(?:[•◦▪‣∙–—]\\s*)?([^\\s\\w|·•◦▪‣∙–—]+)\\s*' + TIER, 'u');
/** Our three marks (an emoji variation selector after one is ignored). */
const KNOWN = { '✅': 'met', '⚠': 'partial', '❌': 'failed' };
/** One of our marks anywhere in a line: a list line with one is an item, whatever else it says. */
const HAS_MARK = /[✅⚠❌]/u;
/** Look-alike marks and task boxes: an item that starts with one is an item with an unknown mark. */
const LOOKALIKE = /^(?:[✓✔✕✖✗✘☑☒❎⛔⭕❗❓🟢🟡🟠🔴🚫]️?|\[[ xX]\])/u;
const REF = /Recorded limitation:\s*DECISIONS\.md\s*["“”'‘’]([^"“”‘’]+?)["“”'‘’]/;

/** Least words in a decision title named by a recorded limitation (QA R3-25). */
export const MIN_TITLE_WORDS = 3;

const squash = (s) => String(s).replace(/\s+/g, ' ').trim();
const wordCount = (s) => squash(s).split(' ').filter(Boolean).length;

/** A topic or heading without its trailing parentheticals ("Title (SPEC §16, R2-04)" -> "Title"). */
function withoutTrailingParens(s) {
  let t = squash(s);
  for (let i = 0; i < 3; i++) {
    const n = t.replace(/\s*\([^()]*\)$/, '').trim();
    if (n === t || !n) break;
    t = n;
  }
  return t;
}

/**
 * DECISIONS.md records a decision titled `title` (at least MIN_TITLE_WORDS words): a line whose
 * leading bold topic is exactly that title ("- **Basic Launch first tap**: ...", or with a trailing
 * parenthetical inside the bold: "- **Basic Launch first tap (SPEC §16, R2-04)**: ..."), or a heading
 * whose whole text is. Part of a topic or heading, or words in some decision's prose, are not a decision.
 */
export function hasDecision(decisions, title) {
  if (decisions === null || decisions === undefined || !title) return false;
  const want = squash(title);
  if (wordCount(want) < MIN_TITLE_WORDS) return false;
  for (const line of String(decisions).split(/\r?\n/)) {
    const topic = /^\s*(?:(?:[-*+]|\d{1,3}[.)])\s+)?\*\*([^*\n]+)\*\*/.exec(line);
    const heading = /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    for (const m of [topic, heading]) {
      if (!m) continue;
      const have = squash(m[1]);
      if (have === want || withoutTrailingParens(have) === want) return true;
    }
  }
  return false;
}

/**
 * One line of COMPLIANCE.md: null when it is not a checklist item; else { mark, tier } with mark
 * 'met' | 'partial' | 'failed', or { error } for an item the checker cannot accept.
 */
export function readItem(raw) {
  const text = String(raw).replace(LEAD, '');
  const m = ITEM.exec(text);
  if (!m) {
    // Only a real mark or a look-alike opens a bare item, so prose like "(P0 lines ...)" is left alone.
    const bare = BARE.exec(text);
    if (!bare || !(/^[✅⚠❌]/u.test(bare[1]) || LOOKALIKE.test(bare[1]))) return null;
    return markOf(bare[1], bare[2]);
  }
  const rest = m[1];
  const head = HEAD.exec(rest);
  if (head) {
    const glyphs = head[1];
    if (!glyphs) return { error: 'no mark (✅, ⚠️ or ❌) before the tier token' };
    return markOf(glyphs, head[2]);
  }
  if (LOOKALIKE.test(rest)) return { error: 'unknown mark (use ✅, ⚠️ or ❌), and no tier token' };
  if (HAS_MARK.test(text)) return { error: 'no tier token (P0, P1, P2 or Guideline) right after the mark' };
  return null;
}

/** { mark, tier } for one of our marks (VS16 ignored), else an unknown-mark error. */
function markOf(glyphs, tier) {
  const mark = KNOWN[glyphs.replace(/️/g, '')];
  if (!mark) return { error: `unknown mark "${glyphs}" (use ✅, ⚠️ or ❌)` };
  return { mark, tier };
}

/**
 * Check a COMPLIANCE.md text. `decisions` is the DECISIONS.md text (null when the file is missing:
 * then no recorded limitation can be verified and every ⚠️ P0 line fails).
 */
export function checkCompliance(text, decisions) {
  const out = { items: 0, met: 0, partial: 0, failed: 0, p0NotMet: 0, warnings: [], notes: [], failures: [] };
  for (const raw of String(text).split(/\r?\n/)) {
    const item = readItem(raw);
    if (!item) continue;
    const line = raw.trim();
    out.items++;
    if (item.error) {
      out.failures.push(item.error + ': ' + line);
      continue;
    }
    const k = item.mark;
    const tier = item.tier;
    out[k]++;
    if (tier !== 'P0') {
      if (k !== 'met') out.notes.push(`${tier} ${k}: ${line.slice(0, 140)}`);
      continue;
    }
    if (k === 'met') continue;
    if (k === 'failed') {
      out.p0NotMet++;
      out.failures.push('P0 not met: ' + line);
      continue;
    }
    const ref = REF.exec(raw);
    if (!ref) {
      out.p0NotMet++;
      out.failures.push('P0 partial without `Recorded limitation: DECISIONS.md "<title>"`: ' + line);
      continue;
    }
    const title = ref[1].trim();
    if (!hasDecision(decisions, title)) {
      out.p0NotMet++;
      out.failures.push(
        `P0 partial names a decision DECISIONS.md does not record ("${title}": it needs a line "- **${title}**: ..." or a heading with exactly that title, of at least ${MIN_TITLE_WORDS} words): ` +
          line,
      );
      continue;
    }
    out.warnings.push(`recorded limitation ("${title}"): ` + line);
  }
  if (out.items === 0) out.failures.push('no checklist items found');
  return out;
}

/** The checker's own self-check: returns a list of problems (empty = the checker works). */
export function selfCheck() {
  const D = '# Decisions\n- **A known gap here**: why it cannot be done.\n';
  const REAL = '## Phase 4 round 2 (lanes W/A/U/R, reviewers, lead)\n- **Basic Launch first tap (SPEC §16 / COMPLIANCE L67, R2-04)**: why.\n';
  const partial = (title) => `- ⚠️ P0 · one gap. Recorded limitation: DECISIONS.md "${title}".`;
  const cases = [
    // [name, compliance text, decisions, expect pass, expected warnings]
    ['a met P0 line passes', '- ✅ P0 · fine. `src/x.ts`.', D, true, 0],
    ['a not-met P0 line fails', '- ❌ P0 · broken.', D, false, 0],
    ['a partial P0 line without a reference fails', '- ⚠️ P0 · mostly works.', D, false, 0],
    ['the old "deviation" loophole is closed', '- ⚠️ P0 · deviation: mostly works.', D, false, 0],
    ['"deviation" cannot hide a not-met P0 line either', '- ❌ P0 · deviation: broken.', D, false, 0],
    ['a partial P0 line naming a recorded decision passes with a warning', partial('A known gap here'), D, true, 1],
    ['curly quotes work too', '- ⚠️ P0 · one gap. Recorded limitation: DECISIONS.md “A known gap here”.', D, true, 1],
    ['single quotes work too', "- ⚠️ P0 · one gap. Recorded limitation: DECISIONS.md 'A known gap here'.", D, true, 1],
    ['a reference to a decision that is not there fails', partial('An imaginary decision title'), D, false, 0],
    ["a title that only appears in a decision's prose is not a decision", partial('it cannot be done'), D, false, 0],
    // QA R3-25: whole topics and headings only, and a title of at least 3 words.
    ['R3-25: a one-letter title is not a decision, though a topic contains it', partial('e'), D, false, 0],
    ['R3-25: "Ad" is not a decision', partial('Ad'), '- **Ad error toasts by code**: why.\n', false, 0],
    ['R3-25: "Lane" (part of a heading) is not a decision', partial('Lane'), '## Lane A (world)\n- **Other**: x.\n', false, 0],
    ['R3-25: a two-word title fails even when it is a whole topic', partial('Known gap'), '- **Known gap**: why.\n', false, 0],
    ['R3-25: part of a bold topic is not the title', partial('Launch first tap'), REAL, false, 0],
    ['R3-25: part of a heading is not the title', partial('Phase 4 round'), REAL, false, 0],
    ['the whole bold topic counts, its trailing parenthetical ignored (the DECISIONS.md form)', partial('Basic Launch first tap'), REAL, true, 1],
    ['the whole bold topic with its parenthetical counts too', partial('Basic Launch first tap (SPEC §16 / COMPLIANCE L67, R2-04)'), REAL, true, 1],
    ['a whole heading counts, its trailing parenthetical ignored', partial('Phase 4 round 2'), REAL, true, 1],
    ['a whole heading counts', partial('Basic Launch first tap'), '## Lane A\n### Basic Launch first tap\nWhy.\n', true, 1],
    ['a title between two bold spans is not a topic', partial('Basic first tap'), '- **Other topic here**: see Basic first tap and **this**.\n', false, 0],
    ['regex characters in a title are literal', partial('Known gap (v3) here'), '- **Known gap (v3) here**: why.\n', true, 1],
    ['a regex-like title does not match by pattern', partial('Known gap.* here'), '- **Known gap (v3) here**: why.\n', false, 0],
    ['an empty title fails', partial(''), D, false, 0],
    ['no DECISIONS.md: a partial P0 line fails', partial('A known gap here'), null, false, 0],
    ['a bare warning sign (no VS16) still counts as partial', '- ⚠ P0 · mostly works.', D, false, 0],
    ['a Guideline deviation passes', '- ⚠️ Guideline · deviation: Esc is used.', D, true, 0],
    ['a not-met P1 line passes (only P0 gates)', '- ❌ P1 · not built.', D, true, 0],
    ['a P1 line that mentions P0 in its text is still P1', '- ⚠️ P1 · the P0 part works.', D, true, 0],
    ['a P0 line that says P1 in its text is still P0', '- ❌ P0 · like the P1 line.', D, false, 0],
    ['an item without a tier token fails', '- ✅ · no tier here.', D, false, 0],
    ['a tier token later in the line does not count', '- ✅ fine, P0.', D, false, 0],
    ['"P0x" is not a tier token', '- ❌ P0x · odd.', D, false, 0],
    ['a table row is an item too', '| ❌ P0 | broken |', D, false, 0],
    ['prose with a mark is not an item', 'The tool fails on any ❌ on a P0 line.\n- ✅ P0 · fine.', D, true, 0],
    ['an empty checklist fails', '# Compliance\nNothing here.', D, false, 0],
    ['CRLF line endings work', '- ✅ P0 · a.\r\n- ❌ P0 · b.\r\n', D, false, 0],
    // QA R3-25: every list marker, and missing or unknown marks.
    ['R3-25: a numbered item is an item', '1. ❌ P0 · broken.', D, false, 0],
    ['R3-25: a "1)" numbered item is an item', '2) ❌ P0 · broken.', D, false, 0],
    ['R3-25: a "+" item is an item', '+ ❌ P0 · broken.', D, false, 0],
    ['R3-25: a numbered met item passes', '1. ✅ P0 · fine.\n2. ✅ P1 · fine.', D, true, 0],
    ['R3-25: a look-alike check mark fails', '- ✔️ P0 · fine.', D, false, 0],
    ['R3-25: a look-alike cross fails', '- ✖ P0 · broken.', D, false, 0],
    ['R3-25: a look-alike mark fails even on a P1 line', '* ✓ P1 · fine.', D, false, 0],
    ['R3-25: a look-alike mark with no tier token fails', '- ✔ fine.', D, false, 0],
    ['R3-25: a task box is not a mark', '- [x] P0 · done.', D, false, 0],
    ['R3-25: a P0 item with no mark fails', '- P0 · no mark at all.', D, false, 0],
    ['R3-25: a numbered P0 item with no mark fails', '3. P0 · no mark.', D, false, 0],
    ['R3-25: a table row with a tier but no mark fails', '| P0 | broken |', D, false, 0],
    ['R3-25: a mark later in a numbered line fails', '4. Fine, ✅ P0.', D, false, 0],
    ['a mark with an emoji variation selector works', '- ✅️ P0 · fine.', D, true, 0],
    ['a rule line and a table separator are not items', '---\n|---|---|\n- ✅ P0 · fine.', D, true, 0],
    // Review of QA R3-25: an item cannot hide by leaving out its list marker either.
    ['R3-25 review: a bare line with a mark and a tier is an item', '❌ P0 · broken.\n- ✅ P0 · fine.', D, false, 0],
    ['R3-25 review: an indented bare line is an item', '  ❌ P0 · broken.\n- ✅ P0 · fine.', D, false, 0],
    ['R3-25 review: a quoted item is an item', '> - ❌ P0 · broken.\n- ✅ P0 · fine.', D, false, 0],
    ['R3-25 review: a heading with a mark and a tier is an item', '### ❌ P0 · broken\n- ✅ P0 · fine.', D, false, 0],
    ['R3-25 review: a "•" bullet is an item', '• ❌ P0 · broken.\n- ✅ P0 · fine.', D, false, 0],
    ['R3-25 review: an en-dash bullet is an item', '– ❌ P0 · broken.\n- ✅ P0 · fine.', D, false, 0],
    ['R3-25 review: a bare look-alike mark fails', '✔️ P0 · fine.\n- ✅ P0 · fine.', D, false, 0],
    ['R3-25 review: a bare partial P0 needs its decision too', '⚠️ P0 · one gap.\n- ✅ P0 · fine.', D, false, 0],
    ['R3-25 review: prose that starts with a mark or a tier word is not an item', '✅ met, ⚠️ partial, ❌ not met.\nP0 lines fail when not met.\n(P0 is read from the token.)\n## §16 SDK v3\n- ✅ P0 · fine.', D, true, 0],
  ];
  const problems = [];
  for (const [name, text, decisions, pass, warnings] of cases) {
    const r = checkCompliance(text, decisions);
    const ok = r.failures.length === 0;
    if (ok !== pass) problems.push(`${name}: expected ${pass ? 'pass' : 'fail'}, got ${ok ? 'pass' : 'fail'} (${r.failures.join(' | ')})`);
    if (r.warnings.length !== warnings) problems.push(`${name}: expected ${warnings} warning(s), got ${r.warnings.length}`);
  }
  const counted = checkCompliance('- ✅ P0 · a.\n- ⚠️ P1 · b.\n* ❌ P2 · c.\n| ✅ Guideline | d |\n+ ✅ P1 · e.\n1. ❌ P1 · f.', D);
  if (counted.items !== 6 || counted.met !== 3 || counted.partial !== 1 || counted.failed !== 2 || counted.notes.length !== 3) {
    problems.push('counting: ' + JSON.stringify({ items: counted.items, met: counted.met, partial: counted.partial, failed: counted.failed, notes: counted.notes.length }));
  }
  // Bare, quoted and "•" items are counted like list items (review of QA R3-25).
  const bareCount = checkCompliance('✅ P0 · a.\n> - ✅ P1 · b.\n• ❌ P2 · c.\n## §15 UI\nProse, P0 in it.', D);
  if (bareCount.items !== 3 || bareCount.met !== 2 || bareCount.failed !== 1 || bareCount.failures.length !== 0) {
    problems.push('counting bare items: ' + JSON.stringify({ items: bareCount.items, met: bareCount.met, failed: bareCount.failed, failures: bareCount.failures }));
  }
  return { cases: cases.length + 2, problems };
}

function main() {
  const st = selfCheck();
  if (st.problems.length) {
    console.error(`compliance self-check FAILED (${st.problems.length} of ${st.cases}):`);
    for (const p of st.problems) console.error('  ' + p);
    process.exit(2);
  }
  console.log(`compliance self-check: ${st.cases} cases ok`);
  if (process.argv.includes('--self-check')) return;

  if (!fs.existsSync('COMPLIANCE.md')) {
    console.error('COMPLIANCE.md missing');
    process.exit(1);
  }
  const text = fs.readFileSync('COMPLIANCE.md', 'utf8');
  const decisions = fs.existsSync('DECISIONS.md') ? fs.readFileSync('DECISIONS.md', 'utf8') : null;
  const r = checkCompliance(text, decisions);
  console.log(`COMPLIANCE.md: ${r.items} items, ${r.met} ✅, ${r.partial} ⚠️, ${r.failed} ❌ (${r.p0NotMet} P0 not met, ${r.warnings.length} P0 recorded limitations)`);
  for (const w of r.warnings) console.warn('  P0 WARNING, ' + w);
  for (const n of r.notes) console.log('  ' + n);
  for (const f of r.failures) console.error('  FAIL: ' + f);
  if (r.failures.length > 0) process.exit(1);
}

/** Run only as a script (`node tools/compliance.mjs`), not when imported for checkCompliance(). */
function isMainModule() {
  try {
    const argv1 = process.argv[1];
    return !!argv1 && path.resolve(argv1).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
  } catch {
    return false;
  }
}

if (isMainModule()) main();
