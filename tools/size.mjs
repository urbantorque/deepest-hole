// Fails if dist/ exceeds the SPEC §18 bundle budget: <= 3 MB total and <= 30 files.
import fs from 'node:fs';
import path from 'node:path';

const MAX_BYTES = 3 * 1024 * 1024;
const MAX_FILES = 30;
const root = path.resolve('dist');
if (!fs.existsSync(root)) { console.error('dist/ missing: run `npm run build` first'); process.exit(1); }
const files = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p); else files.push({ p: path.relative(root, p), size: fs.statSync(p).size });
  }
})(root);
const total = files.reduce((a, f) => a + f.size, 0);
for (const f of files.sort((a, b) => b.size - a.size)) console.log(`${(f.size / 1024).toFixed(1).padStart(9)} KB  ${f.p}`);
console.log(`total ${(total / 1024).toFixed(1)} KB in ${files.length} files (budget ${MAX_BYTES / 1024} KB, ${MAX_FILES} files)`);
if (total > MAX_BYTES || files.length > MAX_FILES) { console.error('SIZE BUDGET EXCEEDED'); process.exit(1); }
