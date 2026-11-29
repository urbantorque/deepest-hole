// `npm run verify`: SPEC §20, every step in order, stops at the first failure.
import { spawnSync } from 'node:child_process';

const steps = ['typecheck', 'test', 'sim', 'build', 'size', 'e2e', 'compliance', 'package'];
const env = { ...process.env, NODE_OPTIONS: '--max-old-space-size=2048' };
for (const s of steps) {
  console.log(`\n=== npm run ${s} ===`);
  const t0 = Date.now();
  const r = spawnSync('npm', ['run', s], { stdio: 'inherit', shell: true, env });
  console.log(`=== ${s}: ${r.status === 0 ? 'PASS' : 'FAIL'} (${((Date.now() - t0) / 1000).toFixed(1)}s) ===`);
  if (r.status !== 0) process.exit(r.status ?? 1);
}
console.log('\nVERIFY: ALL STEPS PASSED');
