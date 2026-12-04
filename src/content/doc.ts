/**
 * Renders CONTENT.md (SPEC §21): every Inspector line, Weird Find, fossil set, room note,
 * certificate and grade verdict in one readable document, straight from the code tables, so
 * the writing can be reviewed without opening TypeScript. Lane F owns. Never imported by the game.
 *
 * Regenerate: node tools/run-ts.mjs src/content/writeDoc.ts
 * tests/f-writing-content.test.ts fails if CONTENT.md and this output drift apart.
 */
import { BALANCE } from '../config/balance';
import { GRADES } from '../core/ids';
import { KEEPSAKE_COUNT, ROOM_IDS } from '../core/state';
import { enContent } from '../ui/i18n/en.content';
import { FINDS } from './finds';
import { FOSSIL_SETS } from './fossils';
import { GRADE_VARIANTS, INSPECTOR_TRIGGERS } from './inspector';
import { ROOM_DEFS } from './rooms';

/** Layer display names for this document only (the game reads `layer.<key>` from en.ts). */
const LAYER_NAMES = ['Topsoil', 'Clay', 'Stone', 'Basalt', 'Crystal Caverns', 'Magma', 'The Void'];

function layerNameAt(depthM: number): string {
  let i = 0;
  for (let l = 0; l < BALANCE.layers.length; l++) if (BALANCE.layers[l].startDepth <= depthM) i = l;
  return LAYER_NAMES[i];
}

function str(key: string): string {
  const s = enContent[key];
  return s === undefined ? `(missing: ${key})` : s;
}

/** Table-cell safe. */
function cell(s: string): string {
  return s.replace(/\|/g, '\\|');
}

function plainWhen(s: string): string {
  return s.replace(/'/g, '`');
}

export interface ContentCounts {
  triggerLines: number;
  findLines: number;
  inspectorTotal: number;
  triggers: number;
}

export function contentCounts(): ContentCounts {
  let triggerLines = 0;
  for (const tr of INSPECTOR_TRIGGERS) triggerLines += tr.variants;
  let findLines = 0;
  for (const f of FINDS) if (('insp.find.' + f.key) in enContent) findLines++;
  return { triggerLines, findLines, inspectorTotal: triggerLines + findLines, triggers: INSPECTOR_TRIGGERS.length };
}

export function buildContentMarkdown(): string {
  const out: string[] = [];
  const push = (...lines: string[]): void => {
    for (const l of lines) out.push(l);
  };
  const counts = contentCounts();

  push(
    '# Deepest Hole: written content',
    '',
    'Every Inspector line, Weird Find, fossil set, room note, certificate and Hole Grade verdict, in one place (SPEC §21).',
    '',
    '- **Source of truth:** `src/ui/i18n/en.ts`, `enContent` section (strings) and `src/content/{inspector,finds,fossils,rooms}.ts` (tables).',
    '- **This file is generated:** `node tools/run-ts.mjs src/content/writeDoc.ts`. `tests/f-writing-content.test.ts` fails if it drifts from the code, so edit the strings, regenerate, and review here.',
    '- **Voice (SPEC §11.3):** dry, deadpan, slightly weary, secretly proud of you. Every line must earn a smile. Bland copy is a bug.',
    '- **Rules:** Inspector lines and grade verdicts at most 14 words; find descriptions at most 12. PEGI 12, no brands, no real people, no mean jokes, never a word about ads. Curly quotes, no em dashes. The only placeholder is `{crew}` (overtakes).',
    '- **Variant 0** of each trigger is the canonical line, said the first time the trigger fires (all SPEC seed lines are variant 0). After that the Inspector picks unused variants: no line repeats within a session.',
    '',
    `**Counts:** ${counts.inspectorTotal} Inspector lines (${counts.triggerLines} across ${counts.triggers} triggers, plus ${counts.findLines} one-off find lines), ${FINDS.length} Weird Finds, ${FOSSIL_SETS.length} fossil sets of ${FOSSIL_SETS[0]?.pieces.length ?? 0} pieces, ${ROOM_DEFS.length} Buried Rooms, ${BALANCE.inspector.certificateDepths.length} certificates, ${GRADES.length * GRADE_VARIANTS} grade verdicts.`,
    '',
    '## Contents',
    '',
    '1. [The Hole Inspector](#1-the-hole-inspector)',
    '2. [One-off Weird Find lines](#2-one-off-weird-find-lines)',
    '3. [Hole Grade verdicts](#3-hole-grade-verdicts)',
    '4. [Hole Certificates](#4-hole-certificates)',
    '5. [Weird Finds](#5-weird-finds)',
    '6. [Fossil sets](#6-fossil-sets)',
    '7. [Buried Rooms](#7-buried-rooms)',
    '8. [Gerald’s keepsakes](#8-geralds-keepsakes)',
    '',
  );

  // ---- 1. Inspector ---------------------------------------------------------------------
  push('## 1. The Hole Inspector', '', 'Keys: `insp.<trigger>.<n>`. Milestone triggers may jump the 20 s queue.', '');
  for (const tr of INSPECTOR_TRIGGERS) {
    const tags: string[] = [];
    if (tr.milestone) tags.push('milestone');
    if (tr.params && tr.params.length) tags.push('params: ' + tr.params.map((p) => '`{' + p + '}`').join(', '));
    if (tr.petVariants && tr.petVariants.length) tags.push('needs a pet: ' + tr.petVariants.map((n) => '#' + n).join(', '));
    if (tr.noPetVariant !== undefined) tags.push('no pet yet: #' + tr.noPetVariant + ' first');
    push(`### \`${tr.id}\`${tags.length ? ' (' + tags.join('; ') + ')' : ''}`, '');
    if (tr.when) push(`When: ${plainWhen(tr.when)}.`, '');
    push('| # | Line |', '|---|---|');
    for (let n = 0; n < tr.variants; n++) push(`| ${n} | ${cell(str(`insp.${tr.id}.${n}`))} |`);
    push('');
  }

  // ---- 2. One-off find lines -------------------------------------------------------------------
  push(
    '## 2. One-off Weird Find lines',
    '',
    'Keys: `insp.find.<findKey>`. Said once, the first time that find is dug up, inside the find’s card (the Inspector’s reaction, shown with the card, never in the speech bubble). The card’s name and joke sit right above the line, so it never repeats either: no line opens on the find’s name (only the Rubber Duck’s SPEC line, the Stone Duck and the boss’s clipboard name theirs, on purpose). Duplicates use the generic `find` trigger above, and room cards use their `room.*` trigger.',
    '',
    '| Find | Line |',
    '|---|---|',
  );
  for (const f of FINDS) {
    const k = 'insp.find.' + f.key;
    if (k in enContent) push(`| ${cell(str(`find.${f.key}.name`))} | ${cell(str(k))} |`);
  }
  push('');

  // ---- 3. Grades ----------------------------------------------------------------------------
  push(
    '## 3. Hole Grade verdicts',
    '',
    `Keys: \`grade.<letter>.<n>\`. Stamped on every surface return; the UI shows “Hole grade” and the letter, this is the verdict under it. ${GRADE_VARIANTS} per letter, so a session rarely hears one twice. Roadmap Phase 8: the big stamp shows for the first stamp and for record trips (with a “Personal best” ribbon); other trips show the same verdict on the short stamp in the top-left corner.`,
    '',
    '| Grade | # | Verdict |',
    '|---|---|---|',
  );
  for (const g of GRADES) for (let n = 0; n < GRADE_VARIANTS; n++) push(`| ${g} | ${n} | ${cell(str(`grade.${g}.${n}`))} |`);
  push('');

  // ---- 4. Certificates --------------------------------------------------------------------------
  push('## 4. Hole Certificates', '', 'Keys: `cert.<depth>.title` / `.body`.', '', '| Depth | Title | Body |', '|---|---|---|');
  for (const d of BALANCE.inspector.certificateDepths) push(`| ${d} m | ${cell(str(`cert.${d}.title`))} | ${cell(str(`cert.${d}.body`))} |`);
  push('');

  // ---- 5. Finds -------------------------------------------------------------------------------
  push(
    '## 5. Weird Finds',
    '',
    'Keys: `find.<key>.name` / `.desc`. Index = find id (saved bitset order). Depth band in metres; the find sits in a cell inside it. Icon = hint for the code-drawn icon.',
    '',
    '| # | Name | Description | Depth band | Layer | Tier | Icon |',
    '|---|---|---|---|---|---|---|',
  );
  FINDS.forEach((f, i) => {
    push(
      `| ${i} | ${cell(str(`find.${f.key}.name`))} | ${cell(str(`find.${f.key}.desc`))} | ${f.minDepth}–${f.maxDepth} m | ${layerNameAt(f.minDepth)} | ${f.tier} | \`${f.icon}\` |`,
    );
  });
  push('');

  // ---- 6. Fossils --------------------------------------------------------------------------------
  push('## 6. Fossil sets', '', 'Keys: `fossil.<set>.name`, `.desc`, `.piece.<piece>`. Five pieces per set, one set per layer.', '');
  for (const s of FOSSIL_SETS) {
    push(`### ${str(`fossil.${s.key}.name`)} (${LAYER_NAMES[s.layer]})`, '');
    const desc = enContent[`fossil.${s.key}.desc`];
    if (desc !== undefined) push(`*${desc}*`, '');
    push('| Piece | Name |', '|---|---|');
    for (const p of s.pieces) push(`| \`${p}\` | ${cell(str(`fossil.${s.key}.piece.${p}`))} |`);
    push('');
  }

  // ---- 7. Rooms --------------------------------------------------------------------------------
  push(
    '## 7. Buried Rooms',
    '',
    'Keys: `room.<key>.name` / `.note`. The note is the scrawled note found inside.',
    '',
    '| Room | Depth | Layer | Ships | Note |',
    '|---|---|---|---|---|',
  );
  for (const key of ROOM_IDS) {
    const r = ROOM_DEFS.find((d) => d.key === key);
    if (!r) continue;
    const ships = r.p1 ? 'P1' : r.enabled ? 'P2 (on)' : 'P2 (off)';
    push(`| ${cell(str(`room.${key}.name`))} | ${r.depth} m | ${LAYER_NAMES[r.layer]} | ${ships} | ${cell(str(`room.${key}.note`))} |`);
  }
  push('');

  // ---- 8. Keepsakes (Roadmap Phase 3, lane G) -----------------------------------------------------
  push(
    '## 8. Gerald’s keepsakes',
    '',
    'Keys: `keepsake.<i>.name` / `.desc`. One per Gerald finale, in this order (the reward card, then the Museum shelf).',
    '',
    '| # | Name | Description |',
    '|---|---|---|',
  );
  for (let i = 0; i < KEEPSAKE_COUNT; i++) push(`| ${i} | ${cell(str(`keepsake.${i}.name`))} | ${cell(str(`keepsake.${i}.desc`))} |`);
  push('');

  return out.join('\n');
}
