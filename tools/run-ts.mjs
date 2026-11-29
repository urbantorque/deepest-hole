// Runs a TypeScript entry (e.g. tools/sim.ts) through Vite's SSR module loader, so
// extensionless imports and TS syntax work exactly as in the app. No server is opened.
// The entry may export `main()`; a thrown error or a falsy/`{ ok:false }` result exits 1.
import { createServer } from 'vite';
import path from 'node:path';

const entry = process.argv[2];
if (!entry) { console.error('usage: node tools/run-ts.mjs <file.ts>'); process.exit(2); }
const server = await createServer({
  configFile: false,
  logLevel: 'error',
  server: { middlewareMode: true, hmr: false, watch: null },
  appType: 'custom',
  optimizeDeps: { noDiscovery: true, include: [] },
});
let code = 0;
try {
  const mod = await server.ssrLoadModule('/' + path.relative(process.cwd(), path.resolve(entry)).split(path.sep).join('/'));
  if (typeof mod.main === 'function') {
    const res = await mod.main(process.argv.slice(3));
    if (res === false || (res && typeof res === 'object' && res.ok === false)) code = 1;
  }
} catch (err) {
  console.error(err);
  code = 1;
} finally {
  await server.close();
}
process.exit(code);
