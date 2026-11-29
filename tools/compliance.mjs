// SPEC §20.6 / §0.4: COMPLIANCE.md must exist and contain no ❌ on a P0 line.
//
// Tier rules (QA R2-28: P0 is decided from the tier token alone; no word in a line's text can
// exempt it, as "deviation" used to):
//  - A checklist item is a list or table line ("-", "*" or "|") that carries a mark: ✅ met,
//    ⚠️ partial or ❌ not met. The tier token must follow the mark: P0, P1, P2 or Guideline.
//    An item without one fails (so a P0 line cannot hide behind a typo).
//  - ❌ on a P0 line fails.
//  - ⚠️ on a P0 line passes only when the same line names the DECISIONS.md decision that records
//    the limitation, as  Recorded limitation: DECISIONS.md "<decision title>"  (straight or curly
//    quotes), and DECISIONS.md has a decision with that title: a "- **topic**" line whose bold
//    topic contains it, or a heading that does (a mention in some other decision's prose does
//    not count). Every such line is printed as a warning.
//    A ⚠️ P0 line without that reference, or naming a decision DECISIONS.md lacks, fails.
//  - P1, P2 and Guideline lines never fail the check; their ⚠️ / ❌ lines are listed.
//
// `node tools/compliance.mjs --self-check` runs only the built-in self-check (no test framework);
// every normal run does the self-check first and stops if the checker itself is broken.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MARK = '(✅|⚠️?|❌)';
const ITEM_LINE = /^\s*[-*|]/;
const HAS_MARK = new RegExp(MARK, 'u');
const TIERED = new RegExp('^\\s*[-*|]\\s*' + MARK + '\\s*(P0|P1|P2|Guideline)(?![\\w-])', 'u');
const REF = /Recorded limitation:\s*DECISIONS\.md\s*["“”'‘’]([^"“”‘’]+?)["“”'‘’]/;

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * DECISIONS.md records a decision titled `title`: a list line whose bold topic contains it
 * ("- **Basic Launch first tap**: ..." or "- **SPEC §16, 'Basic Launch first tap'**: ..."), or a
 * heading that contains it. A word that only appears in some decision's prose is not a decision.
 */
export function hasDecision(decisions, title) {
  if (decisions === null || decisions === undefined || !title) return false;
  const t = escapeRe(title);
  const topic = new RegExp('^\\s*(?:[-*]\\s+)?\\*\\*[^*\\n]*' + t + '[^*\\n]*\\*\\*', 'm');
  const heading = new RegExp('^#{1,6}[^\\n]*' + t, 'm');
  const text = String(decisions);
  return topic.test(text) || heading.test(text);
}

const kind = (mark) => (mark === '✅' ? 'met' : mark === '❌' ? 'failed' : 'partial');

/**
 * Check a COMPLIANCE.md text. `decisions` is the DECISIONS.md text (null when the file is missing:
 * then no recorded limitation can be verified and every ⚠️ P0 line fails).
 */
export function checkCompliance(text, decisions) {
  const out = { items: 0, met: 0, partial: 0, failed: 0, p0NotMet: 0, warnings: [], notes: [], failures: [] };
  for (const raw of String(text).split(/\r?\n/)) {
    if (!ITEM_LINE.test(raw) || !HAS_MARK.test(raw)) continue;
    const line = raw.trim();
    out.items++;
    const m = TIERED.exec(raw);
    if (!m) {
      out.failures.push('no tier token (P0, P1, P2 or Guideline) right after the mark: ' + line);
      continue;
    }
    const k = kind(m[1]);
    const tier = m[2];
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
      out.failures.push(`P0 partial names a decision DECISIONS.md does not record ("${title}": it needs a line "- **${title}**: ..." or a heading with that title): ` + line);
      continue;
    }
    out.warnings.push(`recorded limitation ("${title}"): ` + line);
  }
  if (out.items === 0) out.failures.push('no checklist items found');
  return out;
}

/** The checker's own self-check: returns a list of problems (empty = the checker works). */
export function selfCheck() {
  const D = '# Decisions\n- **Known gap**: why it cannot be done.\n';
  const cases = [
    // [name, compliance text, decisions, expect pass, expected warnings]
    ['a met P0 line passes', '- ✅ P0 · fine. `src/x.ts`.', D, true, 0],
    ['a not-met P0 line fails', '- ❌ P0 · broken.', D, false, 0],
    ['a partial P0 line without a reference fails', '- ⚠️ P0 · mostly works.', D, false, 0],
    ['the old "deviation" loophole is closed', '- ⚠️ P0 · deviation: mostly works.', D, false, 0],
    ['"deviation" cannot hide a not-met P0 line either', '- ❌ P0 · deviation: broken.', D, false, 0],
    ['a partial P0 line naming a recorded decision passes with a warning', '- ⚠️ P0 · one gap. Recorded limitation: DECISIONS.md "Known gap".', D, true, 1],
    ['curly quotes work too', '- ⚠️ P0 · one gap. Recorded limitation: DECISIONS.md “Known gap”.', D, true, 1],
    ['single quotes work too', "- ⚠️ P0 · one gap. Recorded limitation: DECISIONS.md 'Known gap'.", D, true, 1],
    ['a reference to a decision that is not there fails', '- ⚠️ P0 · one gap. Recorded limitation: DECISIONS.md "Imaginary".', D, false, 0],
    ['a title that only appears in a decision\'s prose is not a decision', '- ⚠️ P0 · one gap. Recorded limitation: DECISIONS.md "cannot be done".', D, false, 0],
    ['a title inside a longer bold topic counts', '- ⚠️ P0 · one gap. Recorded limitation: DECISIONS.md "Basic tap".', "- **SPEC §16, 'Basic tap' (QA)**: why.\n", true, 1],
    ['a title in a heading counts', '- ⚠️ P0 · one gap. Recorded limitation: DECISIONS.md "Basic tap".', '## Lane A\n### Basic tap\nWhy.\n', true, 1],
    ['a title between two bold spans is not a topic', '- ⚠️ P0 · one gap. Recorded limitation: DECISIONS.md "Basic tap".', '- **Other**: see Basic tap and **this**.\n', false, 0],
    ['regex characters in a title are literal', '- ⚠️ P0 · one gap. Recorded limitation: DECISIONS.md "Gap (v3)".', '- **Gap (v3)**: why.\n', true, 1],
    ['a regex-like title does not match by pattern', '- ⚠️ P0 · one gap. Recorded limitation: DECISIONS.md "Gap.*".', '- **Gap (v3)**: why.\n', false, 0],
    ['an empty title fails', '- ⚠️ P0 · one gap. Recorded limitation: DECISIONS.md "".', D, false, 0],
    ['no DECISIONS.md: a partial P0 line fails', '- ⚠️ P0 · one gap. Recorded limitation: DECISIONS.md "Known gap".', null, false, 0],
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
  ];
  const problems = [];
  for (const [name, text, decisions, pass, warnings] of cases) {
    const r = checkCompliance(text, decisions);
    const ok = r.failures.length === 0;
    if (ok !== pass) problems.push(`${name}: expected ${pass ? 'pass' : 'fail'}, got ${ok ? 'pass' : 'fail'} (${r.failures.join(' | ')})`);
    if (r.warnings.length !== warnings) problems.push(`${name}: expected ${warnings} warning(s), got ${r.warnings.length}`);
  }
  const counted = checkCompliance('- ✅ P0 · a.\n- ⚠️ P1 · b.\n* ❌ P2 · c.\n| ✅ Guideline | d |', D);
  if (counted.items !== 4 || counted.met !== 2 || counted.partial !== 1 || counted.failed !== 1 || counted.notes.length !== 2) {
    problems.push('counting: ' + JSON.stringify({ items: counted.items, met: counted.met, partial: counted.partial, failed: counted.failed, notes: counted.notes.length }));
  }
  return { cases: cases.length + 1, problems };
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
