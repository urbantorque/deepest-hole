// Zips dist/ into deepest-hole-crazygames.zip with index.html at the zip root (SPEC §21).
import fs from 'node:fs';
import path from 'node:path';
import { zipSync } from 'fflate';

const root = path.resolve('dist');
if (!fs.existsSync(path.join(root, 'index.html'))) { console.error('dist/index.html missing: build first'); process.exit(1); }
const entries = {};
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else entries[path.relative(root, p).split(path.sep).join('/')] = [new Uint8Array(fs.readFileSync(p)), { level: 9 }];
  }
})(root);
const zip = zipSync(entries);
fs.writeFileSync('deepest-hole-crazygames.zip', zip);
console.log(`deepest-hole-crazygames.zip: ${Object.keys(entries).length} files, ${(zip.length / 1024).toFixed(1)} KB`);
