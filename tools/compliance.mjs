// SPEC §20.6: COMPLIANCE.md must exist and contain no ❌ on a P0 line.
import fs from 'node:fs';

if (!fs.existsSync('COMPLIANCE.md')) { console.error('COMPLIANCE.md missing'); process.exit(1); }
const lines = fs.readFileSync('COMPLIANCE.md', 'utf8').split(/\r?\n/);
const items = lines.filter((l) => /^\s*[-*|]/.test(l) && /(✅|❌)/.test(l));
const p0Fail = items.filter((l) => l.includes('❌') && /\bP0\b/.test(l));
console.log(`COMPLIANCE.md: ${items.length} items, ${items.filter((l) => l.includes('✅')).length} ✅, ${items.filter((l) => l.includes('❌')).length} ❌ (${p0Fail.length} on P0)`);
for (const l of p0Fail) console.error('  P0 FAIL: ' + l.trim());
if (items.length === 0 || p0Fail.length > 0) process.exit(1);
