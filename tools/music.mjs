// Roadmap Phase 6 (the Deep Score): render the score offline in Chromium, write WAV previews to
// audio-previews/ (not shipped, git-ignored) and check the mix. `node tools/music.mjs`
//   --levels-only   skip the WAV previews (measure every place at every level)
//   --previews-only skip the level table
//   --only=<name>   one scene (e.g. --only=descent, --only=stone.L2)
// Starts Vite's dev server on 127.0.0.1:4793 and one headless Chromium, and stops both at the end.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const PORT = 4793;
const URL = `http://127.0.0.1:${PORT}/`;
const OUT = path.resolve('audio-previews');
const args = new Set(process.argv.slice(2));
const only = [...args].find((a) => a.startsWith('--only='))?.slice(7) ?? null;

/** Checks (dBFS after the limiter; see src/audio/dev/scoreRender.ts). */
const LIMITS = {
  /** Nothing over this sample peak. */
  peakDb: -1,
  /** The score never drops out for longer than this (seconds under QUIET_DB). */
  quietS: 2.5,
  /** A busier level is not quieter than the one below it (tolerance, dB). */
  levelOrderTolDb: 1,
  /** The Singing Hole's loudest moments stand this far over the score at Groove (median). */
  oreOverScoreDb: 3,
  /** The low end (<120 Hz) stays under the whole by at least this much. */
  lowDb: -3,
  /**
   * The game's voice budget (SCORE.maxVoices) plays the arrangement: at most this share of notes
   * steal a voice. Render speed is printed but not checked: in headless Chromium it is mostly the
   * suspend round trips (an empty graph renders at about 5x real time, and two identical runs can
   * differ 2x), so the cost guards are the voice budget and the perf probe.
   */
  stolenShare: 0.02,
};

function killTree(p) {
  if (!p || p.exitCode !== null) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(p.pid), '/T', '/F'], { stdio: 'ignore' });
  else p.kill('SIGTERM');
}

async function waitFor(url, ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch {
      /* not yet */
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`server did not start at ${url}`);
}

const server = spawn('npx', ['vite', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], { shell: true, stdio: 'ignore' });
let browser = null;
let failed = false;
try {
  await waitFor(URL, 60_000);
  browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(URL);
  await page.waitForFunction(() => !!window.__dh && typeof window.__dh.scoreRender === 'function', null, { timeout: 60_000 });
  const names = await page.evaluate(() => window.__dh.scoreScenes());
  fs.mkdirSync(OUT, { recursive: true });
  const rows = [];
  const previews = only ? names.previews.filter((n) => n === only) : args.has('--levels-only') ? [] : names.previews;
  const levels = only ? names.levels.filter((n) => n === only) : args.has('--previews-only') ? [] : names.levels;
  for (const name of previews) {
    const t0 = Date.now();
    const r = await page.evaluate((n) => window.__dh.scoreRender(n, true), name);
    fs.writeFileSync(path.join(OUT, `${name}.wav`), Buffer.from(r.wav, 'base64'));
    rows.push(r.row);
    console.log(`  ${name}.wav  ${r.row.seconds.toFixed(0)} s  (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  }
  for (const name of levels) {
    const r = await page.evaluate((n) => window.__dh.scoreRender(n, false), name);
    rows.push(r.row);
  }
  console.table(rows.map((r) => ({ name: r.name, peak: r.peakDb, med: r.medDb, max: r.maxDb, min: r.minDb, low: r.lowDb, quietS: r.quietS, speed: r.speed, notes: r.notes, stolen: r.stolen, ore: r.oreNotes })));

  // ---- checks ----
  const problems = [];
  const by = new Map(rows.map((r) => [r.name, r]));
  for (const r of rows) {
    if (r.peakDb > LIMITS.peakDb) problems.push(`${r.name}: peak ${r.peakDb} dBFS over ${LIMITS.peakDb}`);
    if (r.notes > 0 && r.stolen / r.notes > LIMITS.stolenShare) problems.push(`${r.name}: ${r.stolen} of ${r.notes} notes stole a voice (over ${LIMITS.stolenShare * 100}%)`);
    if (r.name.startsWith('ore.')) continue;
    if (r.quietS > LIMITS.quietS) problems.push(`${r.name}: drops out for ${r.quietS} s`);
    if (r.lowDb > LIMITS.lowDb) problems.push(`${r.name}: low end ${r.lowDb} dB of the whole (over ${LIMITS.lowDb})`);
  }
  const places = [...new Set(rows.filter((r) => /\.L\d$/.test(r.name)).map((r) => r.name.split('.')[0]))];
  for (const p of places) {
    for (let l = 1; l <= 3; l++) {
      const a = by.get(`${p}.L${l - 1}`);
      const b = by.get(`${p}.L${l}`);
      if (a && b && b.medDb < a.medDb - LIMITS.levelOrderTolDb) problems.push(`${p}: level ${l} (${b.medDb}) is quieter than level ${l - 1} (${a.medDb})`);
    }
    const ore = by.get(`ore.${p}`);
    const g = by.get(`${p}.L2`);
    if (ore && g && ore.maxDb - g.medDb < LIMITS.oreOverScoreDb) problems.push(`${p}: ore notes (max ${ore.maxDb}) only ${(ore.maxDb - g.medDb).toFixed(1)} dB over the Groove (median ${g.medDb})`);
  }
  if (errors.length) problems.push(...errors.map((e) => `page error: ${e}`));
  fs.writeFileSync(path.join(OUT, 'summary.json'), JSON.stringify({ limits: LIMITS, rows, problems }, null, 2));
  if (problems.length) {
    failed = true;
    console.error(`\nMUSIC: ${problems.length} problem(s)`);
    for (const p of problems) console.error('  - ' + p);
  } else console.log(`\nMUSIC: ${rows.length} renders, all checks pass. Previews in ${path.relative(process.cwd(), OUT)}/`);
} catch (err) {
  failed = true;
  console.error(err);
} finally {
  if (browser) await browser.close().catch(() => undefined);
  killTree(server);
}
process.exit(failed ? 1 : 0);
