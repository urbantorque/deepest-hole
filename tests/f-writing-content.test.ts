/**
 * Lane F (writing): the written content and the content data tables (SPEC §10, §11, §12, §21).
 * Pure data checks: no other lane's implementation is imported.
 */
import { describe, expect, it } from 'vitest';
import contentMd from '../CONTENT.md?raw';
import { BALANCE } from '../src/config/balance';
import { emptyCell } from '../src/core/contracts';
import { DIG_MAX_X, DIG_MIN_X, fieldSeed } from '../src/core/field';
import { GRADES, LAYER, SPECIAL } from '../src/core/ids';
import { FIND_COUNT, FOSSIL_PIECES, FOSSIL_SET_COUNT, ROOM_IDS } from '../src/core/state';
import { buildContentMarkdown, contentCounts } from '../src/content/doc';
import { FINDS } from '../src/content/finds';
import { FOSSIL_SETS } from '../src/content/fossils';
import { GRADE_VARIANTS, INSPECTOR_TRIGGERS } from '../src/content/inspector';
import { ROOM_DEFS } from '../src/content/rooms';
import { CREWS } from '../src/rivals/crews';
import { en } from '../src/ui/i18n/en';
import { enContent } from '../src/ui/i18n/en.content';
// Pure generator (allowed cross-lane import): checks the bands above are actually placeable.
import { generateCell } from '../src/world/generation';

const MAX_LINE_WORDS = 14;
const MAX_DESC_WORDS = 12;
/** Crew names are two words ("Drill Sergeants"), so {crew} counts as two. */
function words(s: string): number {
  return s.replace(/\{crew\}/g, 'Two Words').trim().split(/\s+/).filter(Boolean).length;
}
/** "Never mention ads at all" (SPEC §11.3, §16). */
const AD_WORDS = /\b(ads?|adverts?|advertis\w*|videos?|commercials?|sponsor\w*)\b/i;

function layerOfDepth(m: number): number {
  let l = 0;
  for (let i = 0; i < BALANCE.layers.length; i++) if (BALANCE.layers[i].startDepth <= m) l = i;
  return l;
}

const inspKeys = Object.keys(enContent).filter((k) => k.startsWith('insp.'));
const findOneOffKeys = FINDS.map((f) => 'insp.find.' + f.key).filter((k) => k in enContent);

// SPEC §10.1 / §11.3 / §10.3 seed text, kept verbatim (typographic quotes as in en.content.ts).
const SEED_FINDS: [string, string, string][] = [
  ['rubberDuck', 'Rubber Duck', 'Unbothered. Moisturised. Underground.'],
  ['carKeys', 'Car Keys', 'Someone, somewhere, is still checking their pockets.'],
  ['halfSandwich', 'Half a Sandwich', 'Still warm. Don’t think about it.'],
  ['singleSock', 'Single Sock', 'Found it. The other one is still missing.'],
  ['oldPhone', 'Old Phone', 'One bar of signal at 40 metres. Incredible.'],
  ['gardenGnome', 'Garden Gnome', 'Looks like it was trying to escape.'],
  ['messageBottle', 'Message in a Bottle', 'It says ‘dig deeper’. Rude.'],
  ['treasureMap', 'Treasure Map', 'X marks the spot. The spot is ‘down’.'],
  ['timeCapsule', 'Time Capsule (1997)', 'Contains a yo-yo and very strong opinions.'],
  ['dinoToothbrush', 'Dinosaur Toothbrush', 'Bristles: worn. Owner: extinct.'],
  ['tinyDoor', 'Tiny Door', 'Locked. Nobody answers. Probably for the best.'],
  ['ladder', 'A Ladder', 'Would have been useful 300 metres ago.'],
  ['snowGlobe', 'Snow Globe', 'There’s a tiny hole inside it. With a tiny you.'],
  ['lavaLamp', 'Lava Lamp', 'Found in the Magma layer. Somewhat redundant.'],
  ['bottomSign', 'Sign Reading ‘BOTTOM’', 'It isn’t.'],
];
const SEED_LINES: Record<string, string> = {
  'insp.firstDig.0': 'Ah. A hole. I’ll need to see some depth before I get excited.',
  'insp.depth10.0': 'Ten metres. My nan’s garden has deeper bits.',
  'insp.firstSell.0': 'Money for dirt. Don’t tell anyone how easy this is.',
  'insp.overtaken.0': '{crew} just passed you. They look like they’re having fun.',
  'insp.overtook.0': 'You passed {crew}. Noting that on my clipboard. In pen.',
  'insp.layer.clay.0': 'Clay. Wonderful. Mind your boots.',
  'insp.layer.stone.0': 'Stone. Now it’s a proper hole.',
  'insp.mech.fault.0': 'Ooh. That one went all the way along. Do it again.',
  'insp.caveIn.0': 'That’s a cave-in. That’s a form. That’s my afternoon.',
  'insp.rumbleEscape.0': 'Close one. I’d already started the paperwork.',
  'insp.find.rubberDuck': 'A rubber duck. Filing it under ‘why’.',
  'insp.event.goldRush.0': 'Gold Rush! Everything’s shiny for ninety seconds. Act natural.',
  'insp.event.wormMigration.0': 'That was Wendy. She’s harmless. Mostly.',
  'insp.idle.0': 'Holes don’t dig themselves. Well. Your pets are having a go.',
  'insp.gerald.reveal.0': 'Ah. That’s Gerald. We don’t wake Gerald.',
  'grade.B.0': 'Straight sides. Lacks ambition.',
  'cert.100.title': 'This hole is officially Quite Deep',
  'room.minersCamp.note': 'Gone for lunch. Back soon. 1962.',
  'room.rowboat.note': 'How?',
  'room.snackCupboard.note': 'G’s. Do not touch.',
};
/** Trigger ids other lanes were given in Phase 0: never rename or drop these. */
const PHASE0_TRIGGERS = [
  'firstDig', 'depth10', 'firstSell', 'layer.clay', 'layer.stone', 'layer.basalt', 'layer.crystal', 'layer.magma',
  'layer.void', 'mech.worm', 'mech.pot', 'mech.fault', 'mech.gas', 'mech.crystal', 'mech.heat', 'mech.void',
  'overtaken', 'overtook', 'rumbleEscape', 'caveIn', 'rareOre', 'find', 'room.minersCamp', 'room.dinoNest',
  'room.rowboat', 'event.goldRush', 'event.crystalRain', 'event.wormMigration', 'gerald.knock', 'gerald.near',
  'gerald.reveal', 'rebirth', 'idle', 'certificate', 'fossil', 'fossilSet', 'hatch', 'record',
];

describe('Lane F writing: Weird Finds (SPEC §10.1)', () => {
  it('has exactly 40 finds with unique keys, the 15 seeds first and in order', () => {
    expect(FINDS.length).toBe(FIND_COUNT);
    expect(new Set(FINDS.map((f) => f.key)).size).toBe(FINDS.length);
    SEED_FINDS.forEach(([key], i) => expect(FINDS[i].key, `seed ${i}`).toBe(key));
    expect(FINDS[0]).toMatchObject({ key: 'rubberDuck', minDepth: 0, maxDepth: 8 });
    for (const f of FINDS) expect(f.key, 'no placeholder keys left').not.toMatch(/^find\d+$/);
  });

  it('keeps the SPEC seed names and descriptions verbatim', () => {
    for (const [key, name, desc] of SEED_FINDS) {
      expect(enContent[`find.${key}.name`]).toBe(name);
      expect(enContent[`find.${key}.desc`]).toBe(desc);
    }
  });

  it('every find has a name and a description of at most 12 words', () => {
    for (const f of FINDS) {
      const name = enContent[`find.${f.key}.name`];
      const desc = enContent[`find.${f.key}.desc`];
      expect(name, f.key).toBeTruthy();
      expect(desc, f.key).toBeTruthy();
      expect(words(desc), `${f.key}: "${desc}"`).toBeLessThanOrEqual(MAX_DESC_WORDS);
      expect(words(name), `${f.key} name`).toBeLessThanOrEqual(5);
    }
    const descs = FINDS.map((f) => enContent[`find.${f.key}.desc`]);
    expect(new Set(descs).size).toBe(descs.length);
  });

  it('depth bands are valid, hold at least two rows and avoid Gerald’s cavern', () => {
    const top = BALANCE.gerald.cavernTopRow;
    const end = top + BALANCE.gerald.cavernRows;
    for (const f of FINDS) {
      const lo = f.minDepth;
      const hi = f.maxDepth - 1; // rows y with minDepth <= y and y + 1 <= maxDepth
      expect(lo, f.key).toBeGreaterThanOrEqual(0);
      expect(hi - lo, `${f.key} band too thin`).toBeGreaterThanOrEqual(1);
      expect(hi < top || lo >= end, `${f.key} touches the cavern`).toBe(true);
      if (lo >= top) expect(lo, `${f.key}: Void finds start at 1020 m`).toBeGreaterThanOrEqual(1020);
      expect(f.maxDepth, `${f.key} unreasonably deep`).toBeLessThanOrEqual(1300);
      expect(Number.isInteger(f.tier) && f.tier >= 0 && f.tier <= 6, f.key).toBe(true);
      expect(f.icon.length, f.key).toBeGreaterThan(0);
    }
  });

  it('generation places every find exactly once, inside its band, in the diggable area', () => {
    const c = emptyCell();
    const deepest = Math.max(...FINDS.map((f) => f.maxDepth));
    for (const field of [1, 2]) {
      const seed = fieldSeed(field);
      const at = new Map<number, number[]>();
      for (let y = 0; y < deepest; y++)
        for (let x = DIG_MIN_X; x <= DIG_MAX_X; x++) {
          generateCell(seed, x, y, c);
          if (c.special === SPECIAL.Find && c.findId >= 0) {
            const list = at.get(c.findId) ?? [];
            list.push(y);
            at.set(c.findId, list);
          }
        }
      FINDS.forEach((f, id) => {
        const rows = at.get(id) ?? [];
        expect(rows.length, `field ${field}: ${f.key} placed once`).toBe(1);
        expect(rows[0] >= f.minDepth && rows[0] + 1 <= f.maxDepth, `field ${field}: ${f.key} row ${rows[0]} in band`).toBe(true);
      });
    }
  });

  it('tier follows the layer of the band, and the new finds get deeper in order', () => {
    for (const f of FINDS) expect(f.tier, f.key).toBe(layerOfDepth(f.minDepth));
    for (let i = 15; i < FINDS.length; i++) {
      const f = FINDS[i];
      expect(layerOfDepth(f.maxDepth - 1), `${f.key} band stays inside one layer`).toBe(layerOfDepth(f.minDepth));
      if (i > 15) expect(f.minDepth, `${f.key} order`).toBeGreaterThanOrEqual(FINDS[i - 1].minDepth);
    }
    // Every layer gets at least two finds; the first two layers (the first minutes) at least four.
    const perLayer = new Array(BALANCE.layers.length).fill(0);
    for (const f of FINDS) perLayer[layerOfDepth(f.minDepth)]++;
    for (let l = 0; l < perLayer.length; l++) expect(perLayer[l], `layer ${l}`).toBeGreaterThanOrEqual(l <= 1 ? 4 : 2);
  });
});

describe('Lane F writing: Inspector lines (SPEC §11.2, §11.3)', () => {
  it('trigger ids are unique and every Phase 0 trigger still exists', () => {
    const ids = INSPECTOR_TRIGGERS.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of PHASE0_TRIGGERS) expect(ids, id).toContain(id);
  });

  it('every trigger has 3+ variants and every insp.<trigger>.<n> key exists', () => {
    for (const tr of INSPECTOR_TRIGGERS) {
      expect(tr.variants, tr.id).toBeGreaterThanOrEqual(3);
      for (let n = 0; n < tr.variants; n++) expect(enContent[`insp.${tr.id}.${n}`], `insp.${tr.id}.${n}`).toBeTruthy();
    }
    expect(INSPECTOR_TRIGGERS.find((t) => t.id === 'find')!.variants).toBeGreaterThanOrEqual(4);
  });

  it('has no orphan insp keys (every key belongs to a trigger variant or a find one-off)', () => {
    const valid = new Set<string>();
    for (const tr of INSPECTOR_TRIGGERS) for (let n = 0; n < tr.variants; n++) valid.add(`insp.${tr.id}.${n}`);
    for (const f of FINDS) valid.add('insp.find.' + f.key);
    expect(inspKeys.filter((k) => !valid.has(k))).toEqual([]);
  });

  it('keeps the SPEC seed lines verbatim, as variant 0', () => {
    for (const [k, v] of Object.entries(SEED_LINES)) expect(enContent[k], k).toBe(v);
  });

  it('80+ lines in total, one-off lines for 20+ finds', () => {
    expect(inspKeys.length).toBeGreaterThanOrEqual(80);
    expect(findOneOffKeys.length).toBeGreaterThanOrEqual(20);
    expect(contentCounts().inspectorTotal).toBe(inspKeys.length);
  });

  it('every line is at most 14 words, ends like a sentence and never mentions ads', () => {
    for (const k of inspKeys) {
      const s = enContent[k];
      expect(words(s), `${k}: "${s}"`).toBeLessThanOrEqual(MAX_LINE_WORDS);
      expect(s, k).toMatch(/[.!?’]$/);
      expect(AD_WORDS.test(s), `${k} mentions ads: "${s}"`).toBe(false);
    }
  });

  it('no two lines are the same (no repeats even across triggers)', () => {
    const texts = inspKeys.map((k) => enContent[k]);
    const dup = texts.filter((s, i) => texts.indexOf(s) !== i);
    expect(dup).toEqual([]);
  });

  it('placeholders appear only where the trigger declares them', () => {
    for (const tr of INSPECTOR_TRIGGERS) {
      const allowed = new Set<string>(tr.params ?? []);
      let used = 0;
      for (let n = 0; n < tr.variants; n++) {
        const s = enContent[`insp.${tr.id}.${n}`];
        for (const m of s.matchAll(/\{(\w+)\}/g)) {
          expect(allowed.has(m[1]), `insp.${tr.id}.${n} uses {${m[1]}}`).toBe(true);
          used++;
        }
      }
      if (allowed.size) expect(used, `${tr.id} declares params but no line uses them`).toBeGreaterThan(0);
    }
    for (const f of FINDS) {
      const s = enContent['insp.find.' + f.key];
      if (s) expect(s, f.key).not.toMatch(/\{/);
    }
  });
});

describe('Lane F writing: grades, certificates, fossils, rooms', () => {
  it(`Hole Grade verdicts: ${GRADE_VARIANTS} per letter D..S, one short line each (no repeats in a session, R1-15)`, () => {
    expect(GRADES).toEqual(['D', 'C', 'B', 'A', 'S']);
    expect(GRADE_VARIANTS).toBeGreaterThanOrEqual(8);
    const seen = new Set<string>();
    for (const g of GRADES)
      for (let n = 0; n < GRADE_VARIANTS; n++) {
        const s = enContent[`grade.${g}.${n}`];
        expect(s, `grade.${g}.${n}`).toBeTruthy();
        expect(words(s), `grade.${g}.${n}`).toBeLessThanOrEqual(MAX_LINE_WORDS);
        expect(AD_WORDS.test(s)).toBe(false);
        expect(seen.has(s), `duplicate verdict "${s}"`).toBe(false);
        seen.add(s);
      }
    expect(Object.keys(enContent).filter((k) => k.startsWith('grade.')).length).toBe(GRADES.length * GRADE_VARIANTS);
  });

  it('a certificate title and body for every certificate depth', () => {
    for (const d of BALANCE.inspector.certificateDepths) {
      expect(enContent[`cert.${d}.title`], `cert.${d}.title`).toMatch(/^This hole is officially /);
      expect(enContent[`cert.${d}.body`], `cert.${d}.body`).toBeTruthy();
    }
    expect(Object.keys(enContent).filter((k) => k.startsWith('cert.')).length).toBe(BALANCE.inspector.certificateDepths.length * 2);
  });

  it('4 fossil sets x 5 named pieces, one set per deep layer', () => {
    expect(FOSSIL_SETS.length).toBe(FOSSIL_SET_COUNT);
    expect(FOSSIL_SETS.map((s) => s.layer)).toEqual([LAYER.Stone, LAYER.Basalt, LAYER.Crystal, LAYER.Magma]);
    const names = ['Mole-asaurus Rex', 'Great Earth Eel', 'Crystal Penguin', 'Lava Lizard King'];
    FOSSIL_SETS.forEach((s, i) => {
      expect(enContent[`fossil.${s.key}.name`]).toBe(names[i]);
      expect(enContent[`fossil.${s.key}.desc`], s.key).toBeTruthy();
      expect(words(enContent[`fossil.${s.key}.desc`])).toBeLessThanOrEqual(MAX_DESC_WORDS);
      expect(s.pieces.length).toBe(FOSSIL_PIECES);
      expect(new Set(s.pieces).size, s.key).toBe(FOSSIL_PIECES);
      for (const p of s.pieces) expect(enContent[`fossil.${s.key}.piece.${p}`], `${s.key}.${p}`).toBeTruthy();
    });
  });

  // Roadmap Phase 3 (lane P): the P2 rooms are on, and the Crystal Temple is a 9-wide hall with
  // chimes ('H') and a sealed chest ('S') in its border (solid room cells, so breaking in still
  // always discovers the room; the top row stays all shell).
  it('rooms: order matches ROOM_IDS, 7x5 templates (9x5 for the temple) in the legend, names and notes', () => {
    expect(ROOM_DEFS.map((r) => r.key)).toEqual([...ROOM_IDS]);
    for (const r of ROOM_DEFS) {
      const puzzle = r.template.join('').includes('H');
      expect([r.w, r.h], r.key).toEqual(puzzle ? [9, 5] : [7, 5]);
      expect(r.template.length, r.key).toBe(r.h);
      for (const row of r.template) {
        expect(row.length, r.key).toBe(r.w);
        expect(row, r.key).toMatch(puzzle ? /^[#.HS]+$/ : /^[#.CEF]+$/);
      }
      // Solid all round, so breaking in always discovers the room.
      expect(r.template[0]).toBe('#'.repeat(r.w));
      expect(r.template[r.h - 1]).not.toContain('.');
      for (const row of r.template) expect(row[0] + row[r.w - 1], r.key).not.toContain('.');
      if (!puzzle) {
        expect(r.template[r.h - 1]).toBe('#'.repeat(r.w));
        for (const row of r.template) expect(row[0] + row[r.w - 1], r.key).toBe('##');
      }
      expect(enContent[`room.${r.key}.name`], r.key).toBeTruthy();
      expect(enContent[`room.${r.key}.note`], r.key).toBeTruthy();
      expect(words(enContent[`room.${r.key}.note`])).toBeLessThanOrEqual(MAX_DESC_WORDS);
      // Props inside the footprint, off the shell; every room has its scrawled note.
      for (const p of r.props) {
        expect(p.cx >= 0 && p.cx < r.w && p.cy >= 0 && p.cy < r.h, `${r.key} ${p.kind}`).toBe(true);
        expect(r.template[p.cy][p.cx], `${r.key} ${p.kind} on the shell`).not.toBe('#');
      }
      expect(r.props.some((p) => p.kind === 'note'), `${r.key} note prop`).toBe(true);
    }
    const flags = ROOM_DEFS.map((r) => [r.p1, r.enabled]);
    expect(flags).toEqual([[true, true], [true, true], [true, true], [false, true], [false, true], [false, true]]);
    const nest = ROOM_DEFS[1];
    expect(nest.template.join('')).toContain('E');
    expect(nest.template.join('')).toContain('F');
    expect(nest.fossil).toEqual({ set: 0, piece: 0 });
    expect(nest.loot.fossilEgg).toBe(true);
    const d = BALANCE.discoveries.roomDepths;
    expect([ROOM_DEFS[0].depth, ROOM_DEFS[1].depth, ROOM_DEFS[2].depth]).toEqual([d.minersCamp, d.dinoNest, d.rowboat]);
    for (const r of ROOM_DEFS) expect(r.template.join('').split('C').length - 1, r.key).toBeLessThanOrEqual(1);
  });
});

/** Lower-case words, possessive ’s dropped, punctuation stripped, hyphens split. */
function wordList(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/’s\b/g, '')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/[\s-]+/)
    .filter(Boolean);
}
const NAME_STOP = new Set(['one', 'the', 'for', 'and', 'reading']);
/** Every value in en.ts that is not written content (Lane D UI strings). */
const uiEntries = Object.entries(en).filter(([k]) => !(k in enContent));
function countIn(values: readonly string[], re: RegExp): number {
  let n = 0;
  for (const s of values) n += (s.match(new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g')) ?? []).length;
  return n;
}

describe('Lane F writing: QA round 1 fixes (QA_REPORT.md, Writing)', () => {
  it('one-off find lines do not repeat the card’s title, which sits right above them (R3-07; reverses R1-12)', () => {
    // Since round 2 the line is shown inside the find's card, under its name and description, so
    // opening on the name ("Car keys. …") says it twice. The SPEC seed duck line and two deliberate
    // callbacks (the stone duck, the boss's clipboard) keep the name.
    const KEEP_NAME = new Set(['rubberDuck', 'stoneDuck', 'headInspectorClipboard']);
    expect(enContent['insp.find.rubberDuck']).toBe(SEED_LINES['insp.find.rubberDuck']);
    for (const f of FINDS) {
      const line = enContent['insp.find.' + f.key];
      expect(line, f.key).toBeTruthy();
      if (KEEP_NAME.has(f.key)) continue;
      const name = enContent[`find.${f.key}.name`];
      // The name's words without articles or years: "Time Capsule (1997)" -> time capsule.
      const nameWords = wordList(name).filter((w) => !NAME_STOP.has(w) && !['a', 'an', 'in', 'of', 'to'].includes(w) && !/^\d+$/.test(w));
      const head = nameWords[nameWords.length - 1];
      const lineWords = wordList(line);
      // Neither its head noun ("keys", "sock", "door") nor the whole name.
      expect(lineWords.includes(head), `${f.key}: "${line}" repeats “${name}”`).toBe(false);
      expect(lineWords.join(' ').includes(nameWords.join(' ')), `${f.key}: "${line}" repeats “${name}”`).toBe(false);
    }
  });

  it('one-off find lines never repeat their own card’s wording (R1-26)', () => {
    for (const f of FINDS) {
      const d = wordList(enContent[`find.${f.key}.desc`]);
      const l = wordList(enContent['insp.find.' + f.key]).join(' ');
      for (let i = 0; i + 2 < d.length; i++) {
        const tri = d[i] + ' ' + d[i + 1] + ' ' + d[i + 2];
        expect(l.includes(tri), `${f.key} repeats "${tri}" from its card`).toBe(false);
      }
    }
  });

  it('the generic find pool is for duplicates only and never promises a new exhibit (R1-27)', () => {
    expect(INSPECTOR_TRIGGERS.find((t) => t.id === 'find')!.when).toMatch(/^duplicates only/);
    const n = INSPECTOR_TRIGGERS.find((t) => t.id === 'find')!.variants;
    for (let i = 0; i < n; i++) expect(enContent[`insp.find.${i}`], `insp.find.${i}`).not.toMatch(/going (in|on)|if you’ve got one/i);
  });

  it('rare ore lines never name a rarity: the toast does, and they fire for Legendary and up (R1-28)', () => {
    const tr = INSPECTOR_TRIGGERS.find((t) => t.id === 'rareOre')!;
    for (let i = 0; i < tr.variants; i++) {
      expect(enContent[`insp.rareOre.${i}`]).not.toMatch(/\b(common|uncommon|rare|epic|legendary|mythic|secret)\b/i);
    }
  });

  it('pet lines are flagged, and players with no pet get a pet-free idle line first (R1-14)', () => {
    const idle = INSPECTOR_TRIGGERS.find((t) => t.id === 'idle')!;
    expect(idle.petVariants).toContain(0);
    expect(idle.noPetVariant).toBeDefined();
    for (const tr of INSPECTOR_TRIGGERS) {
      for (const n of tr.petVariants ?? []) {
        expect(n, tr.id).toBeLessThan(tr.variants);
        expect(enContent[`insp.${tr.id}.${n}`], `${tr.id}.${n} is flagged as a pet line`).toMatch(/\bpets?\b/i);
      }
      if (tr.noPetVariant !== undefined) {
        expect(tr.noPetVariant, tr.id).toBeLessThan(tr.variants);
        expect(tr.petVariants ?? [], tr.id).not.toContain(tr.noPetVariant);
        expect(enContent[`insp.${tr.id}.${tr.noPetVariant}`], tr.id).not.toMatch(/\bpets?\b/i);
      }
    }
    // Pet lines outside the flagged variants only play once a pet exists (hatch, guard, offline).
    const petSafe = /^insp\.(hatch|caveIn\.guard|welcomeBack)\./;
    for (const k of inspKeys) {
      if (petSafe.test(k)) continue;
      const m = /^insp\.(.+)\.(\d+)$/.exec(k);
      const flagged = m ? (INSPECTOR_TRIGGERS.find((t) => t.id === m[1])?.petVariants ?? []).includes(Number(m[2])) : false;
      if (!flagged) expect(enContent[k], `${k} mentions pets but is not flagged`).not.toMatch(/\bpets?\b/i);
    }
  });

  it('one name for the Magma coolant (blue frost rocks), and no pickaxe in late layers (R1-31)', () => {
    const all = Object.entries(en);
    for (const [k, s] of all) {
      expect(s, k).not.toMatch(/geode|something blue|\bblue rocks?\b/i);
    }
    for (const k of inspKeys.filter((key) => /^insp\.(heat|mech\.heat|layer\.magma)/.test(key))) expect(enContent[k], k).not.toMatch(/pickaxe/i);
    expect(en['hint.mech.heat']).toMatch(/blue frost rocks/);
  });

  it('verbal tics stay rare across every string (R1-33, R1-41, R1-42)', () => {
    const values = Object.values(en);
    expect(countIn(values, /\bMostly\b/i), 'Mostly').toBeLessThanOrEqual(4);
    expect(countIn(values, /Somewhere,/), 'Somewhere,').toBeLessThanOrEqual(1);
    expect(countIn(values, /waiting (ages|a very long time)/i), 'waiting ages').toBe(0);
    expect(countIn(values, /sit down/i), 'sit down').toBeLessThanOrEqual(1);
    expect(countIn(values, /professional/i), 'professional').toBeLessThanOrEqual(1);
    expect(countIn(values, /\bmind you\b/i), 'mind you').toBe(0);
    expect(countIn(values, /\bmind (the|your|out|how)\b/i), 'Mind the…').toBeLessThanOrEqual(4);
    // The Wendy seed line owns "harmless. Mostly.".
    expect(countIn(values, /harmless/i), 'harmless').toBe(1);
  });

  it('UI copy reads right on desktop and touch (R1-22, R1-23, R1-36)', () => {
    for (const [k, s] of uiEntries) {
      // A string every platform sees never says "Tap" without "Click", nor "Click" without "tap".
      if (!k.endsWith('.touch') && /\btap\b/i.test(s)) expect(s, k).toMatch(/\bclick\b/i);
      if (!k.endsWith('.desktop') && /\bclick\b/i.test(s) && !/\bhold click\b/i.test(s)) expect(s, k).toMatch(/\btap\b/i);
      // "Hold up" reads as "wait".
      expect(s, k).not.toMatch(/\bhold up\b/i);
    }
    expect(en['hint.dig.desktop']).toMatch(/\bdig\b/i);
    expect(en['hint.dig.touch']).toMatch(/\bdig\b/i);
    for (const k of ['hint.float.desktop', 'hint.mech.void.desktop']) expect(en[k], k).toMatch(/↑/);
    for (const k of ['hint.float.touch', 'hint.mech.void.touch']) {
      expect(en[k], k).toMatch(/▲/);
      expect(en[k], k).not.toMatch(/↑|\bW\b/);
    }
    for (const k of ['hint.float.desktop', 'hint.mech.void.desktop']) expect(en[k], k).not.toMatch(/▲/);
    expect(en['hint.mech.void']).toMatch(/↑/);
    expect(en['hint.mech.void']).toMatch(/▲/);
    // The crystal combo hint names the 4 s window (SPEC §3.1) and drops the ambiguous "in a row".
    expect(en['hint.mech.crystal']).toMatch(/4 seconds/);
    expect(en['hint.mech.crystal']).not.toMatch(/in a row/i);
  });

  it('one label per concept, one multiplier format, title-case museum headers (R1-40, R1-44, R1-45)', () => {
    expect(en['board.record']).toBe(en['hud.record']);
    for (const [k, s] of Object.entries(en)) expect(s, `${k}: use ×N`).not.toMatch(/\dx\b|\bx(\d|\{)/i);
    expect(en['museum.fossils']).toBe('Fossil Sets');
    for (const k of ['museum.rooms', 'museum.certs', 'museum.fossils']) {
      for (const w of en[k].split(' ')) expect(w[0], k).toBe(w[0].toUpperCase());
    }
    expect(en['cavein.value']).toMatch(/\{value\} coins/);
    expect(en['return.ok']).not.toBe('Nice');
    expect(en['return.and']).toContain('{first}');
    expect(en['return.and']).toContain('{last}');
    expect(en['pop.phased']).not.toMatch(/phased/i);
    expect(en['tools.nextLevel']).not.toMatch(/tune/i);
  });

  it('keys other lanes asked for exist (R1-19, R1-21)', () => {
    for (const k of ['toast.notEnoughCoins', 'ads.hiddenNotice', 'ads.adblockNotice', 'ads.unavailableNotice', 'board.youBadge', 'ui.playfield', 'ui.signBottom']) {
      expect(en[k], k).toBeTruthy();
    }
    // The CrazyGames adblock rule: the notice says the cause.
    expect(en['ads.adblockNotice']).toMatch(/ad blocker/i);
    expect(en['board.youBadge']).toMatch(/^[A-Z]{2}$/);
    for (const c of CREWS) expect(en[`crew.${c.key}.badge`], c.key).toBe(c.badge);
  });
});

describe('Lane F writing: house style and CONTENT.md', () => {
  it('every content key belongs to a known family', () => {
    const fam = /^(insp\.|find\.\w+\.(name|desc)$|fossil\.\w+\.(name|desc|piece\.\w+)$|room\.\w+\.(name|note)$|cert\.\d+\.(title|body)$|grade\.[DCBAS]\.\d+$|keepsake\.\d+\.(name|desc)$)/;
    expect(Object.keys(enContent).filter((k) => !fam.test(k))).toEqual([]);
    const findKeys = new Set(FINDS.map((f) => f.key));
    for (const k of Object.keys(enContent)) {
      const m = /^find\.(\w+)\./.exec(k);
      if (m) expect(findKeys.has(m[1]), k).toBe(true);
    }
  });

  it('typography: curly quotes, no dashes, no stray spaces, balanced braces, no ads anywhere', () => {
    for (const [k, s] of Object.entries(enContent)) {
      expect(s, `${k} straight quote`).not.toMatch(/['"]/);
      expect(s, `${k} em/en dash`).not.toMatch(/[–—]/);
      expect(s, `${k} spacing`).toBe(s.trim());
      expect(s, `${k} double space`).not.toMatch(/ {2}/);
      expect((s.match(/\{/g) ?? []).length, k).toBe((s.match(/\}/g) ?? []).length);
      expect(AD_WORDS.test(s), `${k}: "${s}"`).toBe(false);
    }
  });

  it('PEGI 12 (CrazyGames: the game must be PEGI 12 compliant; SPEC §10.1, §11.3): no swearing, gore, drugs, gambling, insults or brands', () => {
    const BANNED: [string, RegExp][] = [
      ['bad language', /\b(damn\w*|hell|bloody|crap\w*|shit\w*|piss\w*|bastard\w*|arse\w*|ass|asses|bitch\w*|fuck\w*|bugger\w*|sod|wtf)\b/i],
      ['gore and weapons', /\b(blood\w*|gore|gory|kill\w*|murder\w*|corpses?|guns?|shoot\w*|stab\w*|knif(e|es)|knives|weapons?|bombs?|suicide)\b/i],
      ['drugs, alcohol and tobacco', /\b(beers?|wines?|vodka|whiske?y|drunk\w*|alcohol\w*|booze\w*|pints?|cigar\w*|smok(e|es|ed|ing)|drugs?|weed|stoned)\b/i],
      ['gambling', /\b(casinos?|gambl\w*|bet|bets|betting|poker|jackpots?|lotter(y|ies))\b/i],
      ['sexual content', /\b(sex\w*|naked|nude)\b/i],
      ['insults (never mean to the player)', /\b(stupid|idiot\w*|dumb|loser\w*)\b/i],
      ['real brands', /\b(lego|coca|cola|pepsi|iphone|nokia|nintendo|playstation|xbox|mcdonald\w*|disney|minecraft|roblox|fortnite|tesla)\b/i],
    ];
    for (const [k, s] of Object.entries(en)) for (const [what, re] of BANNED) expect(re.test(s), `${k} (${what}): "${s}"`).toBe(false);
  });

  it('CONTENT.md matches the code exactly (regenerate: node tools/run-ts.mjs src/content/writeDoc.ts)', () => {
    const want = buildContentMarkdown();
    const have = contentMd.replace(/\r\n/g, '\n');
    if (have !== want) {
      const a = have.split('\n');
      const b = want.split('\n');
      let i = 0;
      while (i < a.length && i < b.length && a[i] === b[i]) i++;
      expect(`line ${i + 1}: ${a[i] ?? '(end)'}`).toBe(`line ${i + 1}: ${b[i] ?? '(end)'}`);
    }
    expect(have).toBe(want);
    // Every string in en.content.ts appears in the document.
    for (const [k, s] of Object.entries(enContent)) expect(have.includes(s), k).toBe(true);
  });
});
