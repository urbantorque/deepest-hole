// CrazyGames covers from ?capture=1&title=1: landscape 1920x1080, portrait 800x1200, square 800x800.
// Usage: node tools/covers.mjs [OUTDIR] (default art/covers). Uses the GPU via ANGLE/D3D11 where available, so the Void
// starfield (off on software WebGL) shows; elsewhere Chromium picks its own backend.
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import { createServer } from 'vite';

const OUT = process.argv[2] ?? 'art/covers';
fs.mkdirSync(OUT, { recursive: true });
const server = await createServer({ server: { port: 4802, strictPort: true, hmr: false }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
try {
  for (const [name, w, h] of [['landscape-1920x1080', 1920, 1080], ['portrait-800x1200', 800, 1200], ['square-800x800', 800, 800]]) {
    const page = await (await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 })).newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    page.on('console', (m) => m.type() === 'error' && !/crazygames|ERR_FAILED/i.test(m.text()) && errs.push(m.text()));
    await page.route(/sdk\.crazygames\.com/, (r) => r.abort());
    await page.goto('http://localhost:4802/?capture=1&title=1');
    await page.waitForFunction(() => !!window.__dh?.ctx, null, { timeout: 90_000 });
    await page.waitForTimeout(4500);
    const gl = await page.evaluate(() => {
      const c = document.querySelector('canvas');
      const g = c && (c.getContext('webgl2') || c.getContext('webgl'));
      const ext = g && g.getExtension('WEBGL_debug_renderer_info');
      return ext ? g.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown';
    });
    await page.screenshot({ path: `${OUT}/cover-${name}.png` });
    console.log(name, 'gl:', gl, 'errors:', JSON.stringify(errs));
    await page.context().close();
  }
} finally {
  await browser.close();
  await server.close();
}
