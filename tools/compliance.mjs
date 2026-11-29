// SPEC §20.6: COMPLIANCE.md must exist and contain no ❌ on a P0 line.
// A partial line is marked ⚠️. A P0 line that is only partly met fails too (QA round 1: marking a
// partial P0 line ✅ overstated the build), so ⚠️ is reserved for P1/P2 lines and noted deviations.
import fs from 'node:fs';

if (!fs.existsSync('COMPLIANCE.md')) { console.error('COMPLIANCE.md missing'); process.exit(1); }
const lines = fs.readFileSync('COMPLIANCE.md', 'utf8').split(/\r?\n/);
const items = lines.filter((l) => /^\s*[-*|]/.test(l) && /(✅|❌|⚠️)/.test(l));
const count = (mark) => items.filter((l) => l.includes(mark)).length;
const isP0 = (l) => /\bP0\b/.test(l) && !/\bdeviation\b/i.test(l);
const p0Fail = items.filter((l) => isP0(l) && (l.includes('❌') || l.includes('⚠️')));
console.log(`COMPLIANCE.md: ${items.length} items, ${count('✅')} ✅, ${count('⚠️')} ⚠️, ${count('❌')} ❌ (${p0Fail.length} P0 not met)`);
for (const l of items.filter((l) => l.includes('⚠️') && !p0Fail.includes(l))) console.log('  partial: ' + l.trim().slice(0, 140));
for (const l of p0Fail) console.error('  P0 FAIL: ' + l.trim());
if (items.length === 0 || p0Fail.length > 0) process.exit(1);
