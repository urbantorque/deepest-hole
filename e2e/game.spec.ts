/**
 * SPEC §20.5 end-to-end suite (headless Chromium against `vite preview`).
 * The CrazyGames SDK script is blocked so MockPlatform runs (deterministic; the real SDK is
 * exercised in the CrazyGames QA tool). Debug hooks: window.__dh (environment !== 'crazygames').
 */
import { expect, test, type Page } from '@playwright/test';

type Dh = {
  ctx: any;
  setDepth(m: number): number;
  grant(c: number): void;
  triggerEvent(n: string): void;
  spawnFind(id: number): void;
  fillBackpack(): void;
  forceAdErrors(on?: boolean): void;
  perfStart(): void;
  perfStop(): Record<string, number>;
  canvasVariance(): Promise<number>;
  renderStats(): Record<string, number>;
};
declare global {
  interface Window {
    __dh: Dh;
    __lines: string[];
    __errors: string[];
  }
}

const SHOTS = 'screenshots';

async function boot(page: Page, url = '/'): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => {
    // The SDK request is blocked on purpose (MockPlatform path); its load failure is expected.
    if (m.type() === 'error' && !/crazygames/i.test(m.location().url)) errors.push('console: ' + m.text());
  });
  await page.route(/sdk\.crazygames\.com/, (r) => r.abort());
  await page.goto(url);
  // Capture mode keeps the sim paused on purpose (staged hero shot).
  const paused = url.includes('capture=1');
  await page.waitForFunction((p) => !!window.__dh && !!window.__dh.ctx && (p || window.__dh.ctx.gameplay.active === true), paused, { timeout: 30_000 });
  await page.evaluate(() => {
    window.__lines = [];
    window.__dh.ctx.bus.on('inspector:say', (p: { key: string }) => window.__lines.push(p.key));
  });
  return errors;
}

const state = (page: Page) => page.evaluate(() => window.__dh.ctx.state);
const depth = (page: Page) => page.evaluate(() => window.__dh.ctx.player.depth() as number);

async function waitSurfaceHub(page: Page): Promise<void> {
  await page.waitForFunction(() => window.__dh.ctx.player.atSurface && window.__dh.ctx.player.lift.state === 'none', null, { timeout: 60_000 });
  await expect(page.getByTestId('hub')).toBeVisible({ timeout: 20_000 });
}

test.describe('Deepest Hole e2e', () => {
  test('boots with zero uncaught errors and a non-blank canvas', async ({ page }) => {
    const errors = await boot(page);
    await page.waitForTimeout(1500);
    const variance = await page.evaluate(() => window.__dh.canvasVariance());
    console.log(`canvas luminance variance: ${variance.toFixed(1)}`);
    expect(variance).toBeGreaterThan(20);
    expect(errors, errors.join('\n')).toEqual([]);
    await page.screenshot({ path: `${SHOTS}/boot.png` });
  });

  test('FTUE: dig 20 s, ride up, grade, sell, buy Pickaxe, reload restores', async ({ page }) => {
    const errors = await boot(page);
    let bubbleSeen = false;
    await page.keyboard.down('Space');
    for (let i = 0; i < 40; i++) {
      await page.waitForTimeout(500);
      if (!bubbleSeen) bubbleSeen = await page.getByTestId('inspector-bubble').isVisible().catch(() => false);
    }
    await page.keyboard.up('Space');
    await page.screenshot({ path: `${SHOTS}/ftue-20s.png` });
    const s1 = await state(page);
    const d1 = await depth(page);
    console.log(`after 20 s: depth ${d1} m, backpack ${s1.backpack.count}, finds[0] ${s1.finds[0]}, lines ${await page.evaluate(() => window.__lines.join(','))}`);
    expect(d1).toBeGreaterThan(5);
    expect(s1.backpack.count).toBeGreaterThan(0);
    expect(await page.evaluate(() => window.__lines.length)).toBeGreaterThan(0);
    expect(bubbleSeen).toBe(true);
    expect(s1.finds[0]).toBe(true); // Rubber Duck in the Journal

    // Ride up -> Hole Grade -> hub.
    await page.keyboard.press('KeyE');
    await expect(page.getByTestId('grade-stamp')).toBeVisible({ timeout: 45_000 });
    await page.screenshot({ path: `${SHOTS}/grade-stamp.png` });
    await waitSurfaceHub(page);
    await page.screenshot({ path: `${SHOTS}/hub.png` });
    await page.getByTestId('sell-all').click();
    await page.waitForTimeout(400);
    const coins = (await state(page)).coins;
    console.log(`coins after first sell: ${coins}`);
    expect(coins).toBeGreaterThan(0);
    await page.getByTestId('shop-tab-tools').click();
    await page.getByTestId('shop-buy-tool').click();
    await page.waitForTimeout(300);
    const s2 = await state(page);
    expect(s2.tool.tier).toBeGreaterThanOrEqual(1); // Pickaxe
    // Journal shows the duck.
    await page.getByTestId('shop-tab-museum').click();
    await expect(page.getByTestId('journal-entry-rubberDuck')).toHaveAttribute('data-found', 'true');

    // Reload -> state restored.
    await page.evaluate(() => window.__dh.ctx.save.save('e2e', true));
    await page.reload();
    await page.waitForFunction(() => !!window.__dh && window.__dh.ctx.gameplay !== undefined, null, { timeout: 30_000 });
    const s3 = await state(page);
    expect(s3.tool.tier).toBe(s2.tool.tier);
    expect(s3.coins).toBe(s2.coins);
    expect(s3.recordDepth).toBe(s2.recordDepth);
    expect(s3.finds[0]).toBe(true);
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('hold-Space player: the loop keeps paying (3 min, >= 3 sells, no purchase gap over 4 min)', async ({ page }) => {
    test.setTimeout(300_000);
    const errors = await boot(page);
    const t0 = Date.now();
    let sells = 0;
    let lastBuy = t0;
    let maxGap = 0;
    await page.evaluate(() => {
      (window as unknown as { __sells: number }).__sells = 0;
      window.__dh.ctx.bus.on('sell', () => ((window as unknown as { __sells: number }).__sells += 1));
    });
    while (Date.now() - t0 < 180_000) {
      const s = await page.evaluate(() => {
        const c = window.__dh.ctx;
        return { full: c.state.backpack.count >= c.economy.backpackCapacity(), surf: c.player.atSurface, lift: c.player.lift.state, hub: c.ui.isFullPanelOpen() };
      });
      if (s.hub) {
        await page.keyboard.up('Space');
        await page.getByTestId('sell-all').click().catch(() => {});
        // Buy whatever the shop offers first (tool, then the cheapest upgrade), like a new player would.
        const bought = await page.evaluate(() => {
          const c = window.__dh.ctx;
          let n = 0;
          while (c.economy.buy('tool')) n++;
          for (const k of ['backpack', 'liftSpeed', 'lamp'] as const) if (c.economy.buy(k)) n++;
          return n;
        });
        if (bought > 0) {
          maxGap = Math.max(maxGap, Date.now() - lastBuy);
          lastBuy = Date.now();
        }
        await page.getByTestId('ride-down').click().catch(() => {});
        await page.waitForTimeout(500);
      } else if (s.full && !s.surf && s.lift === 'none') {
        await page.keyboard.up('Space');
        await page.keyboard.press('KeyE');
        await page.waitForTimeout(500);
      } else if (s.lift === 'none') {
        await page.keyboard.down('Space');
        await page.waitForTimeout(400);
      } else await page.waitForTimeout(400);
    }
    await page.keyboard.up('Space');
    sells = await page.evaluate(() => (window as unknown as { __sells: number }).__sells);
    maxGap = Math.max(maxGap, Date.now() - lastBuy);
    const st = await state(page);
    console.log(`hold-Space 3 min: sells ${sells}, depth ${await depth(page)} m, tool tier ${st.tool.tier}, max purchase gap ${(maxGap / 1000).toFixed(0)} s`);
    await page.screenshot({ path: `${SHOTS}/hold-space-3min.png` });
    expect(sells).toBeGreaterThanOrEqual(3);
    expect(maxGap).toBeLessThanOrEqual(240_000);
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('offline 3 h: return card shows capped offline earnings', async ({ page }) => {
    const t0 = new Date('2026-06-01T10:00:00Z').getTime();
    await page.clock.install({ time: t0 });
    await boot(page);
    // Equip a pet so there is something to earn offline.
    await page.evaluate(() => {
      const c = window.__dh.ctx;
      window.__dh.grant(c.pets.eggPrice('dirt') + 10);
      c.pets.buyEgg('dirt');
      const egg = c.state.eggs[c.state.eggs.length - 1];
      const pet = c.pets.hatch(egg.id);
      if (pet) c.pets.equip(pet.id, 0);
      c.save.save('e2e', true);
    });
    const expected = await page.evaluate(() => Math.floor(window.__dh.ctx.economy.offlineEarnings(window.__dh.ctx.economy.offlineCapS())));
    expect(expected).toBeGreaterThan(0);
    // Close the game (pagehide saves lastSeen), come back 3 h later.
    await page.goto('about:blank');
    await page.clock.setSystemTime(t0 + 3 * 3600 * 1000 + 60_000);
    await page.goto('/');
    await page.waitForFunction(() => !!window.__dh && !!window.__dh.ctx, null, { timeout: 30_000 });
    const card = page.getByTestId('return-card');
    await expect(card).toBeVisible({ timeout: 15_000 });
    await page.screenshot({ path: `${SHOTS}/return-card.png` });
    const text = (await card.textContent()) ?? '';
    const fmt = await page.evaluate((n) => {
      const u = ['', 'K', 'M', 'B', 'T'];
      let v = n,
        i = 0;
      while (v >= 1000 && i < 4) {
        v /= 1000;
        i++;
      }
      return i === 0 ? String(Math.floor(v)) : (v >= 100 ? String(Math.floor(v)) : (Math.floor(v * 10) / 10).toFixed(1).replace(/\.0$/, '')) + u[i];
    }, expected);
    console.log(`offline card: "${text.trim()}" expected ${expected} (${fmt}) for a 2 h cap`);
    expect(text.replace(/,/g, '')).toContain(fmt.replace(/,/g, ''));
  });

  test('every ad call errors: game continues, no reward, no dead buttons', async ({ page }) => {
    const errors = await boot(page);
    await page.evaluate(() => window.__dh.forceAdErrors(true));
    await page.evaluate(() => {
      window.__dh.setDepth(12);
      window.__dh.fillBackpack();
    });
    await page.waitForTimeout(500);
    await page.evaluate(() => window.__dh.ctx.player.callLift());
    await waitSurfaceHub(page);
    const adBtn = page.locator('[data-ad="oreBoost"]');
    if (await adBtn.isVisible().catch(() => false)) {
      await adBtn.click();
      await expect(page.getByTestId('toast')).toContainText(/No ad available/i, { timeout: 10_000 });
    }
    const s = await state(page);
    expect(await page.evaluate(() => window.__dh.ctx.economy.oreBoostActive())).toBe(false);
    expect(s.trip.rewardedWatched).toBe(false);
    // No dead buttons: rewarded buttons are hidden, their coin twins are present.
    await page.waitForTimeout(300);
    expect(await page.locator('[data-ad]:visible').count()).toBe(0);
    expect(await page.locator('[data-ad-alt="oreBoost"]').first().isVisible()).toBe(true);
    await page.screenshot({ path: `${SHOTS}/ads-error-hub.png` });
    // Game continues: close the hub, ride down, dig.
    await page.getByTestId('ride-down').click();
    await page.waitForFunction(() => !window.__dh.ctx.player.atSurface && window.__dh.ctx.player.lift.state === 'none', null, { timeout: 40_000 });
    const before = (await state(page)).stats.blocksBroken;
    await page.keyboard.down('Space');
    await page.waitForTimeout(4000);
    await page.keyboard.up('Space');
    expect((await state(page)).stats.blocksBroken).toBeGreaterThan(before);
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('touch emulation at 800x450: hold-to-dig works', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 800, height: 450 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    const page = await context.newPage();
    await boot(page);
    await page.screenshot({ path: `${SHOTS}/touch-800x450.png` });
    const cdp = await context.newCDPSession(page);
    const pt = [{ x: 400, y: 300 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt });
    for (let i = 0; i < 8; i++) {
      await page.waitForTimeout(500);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    const s = await state(page);
    console.log(`touch: blocks broken ${s.stats.blocksBroken}, depth ${await depth(page)}`);
    expect(s.stats.blocksBroken).toBeGreaterThan(0);
    await context.close();
  });

  test('Worm Migration: Wendy crosses and tunnels through your lane', async ({ page }) => {
    await boot(page);
    await page.evaluate(() => window.__dh.setDepth(30));
    await page.waitForTimeout(500);
    await page.evaluate(() => window.__dh.triggerEvent('wormMigration'));
    await page.waitForTimeout(300);
    const w = await page.evaluate(() => window.__dh.ctx.events.wendy());
    expect(w).not.toBeNull();
    await page.waitForTimeout(3500);
    await page.screenshot({ path: `${SHOTS}/wendy.png` });
    await page.waitForTimeout(6000);
    const masks = await page.evaluate((y) => [window.__dh.ctx.state.dug.rowMask(y), window.__dh.ctx.state.dug.rowMask(y + 1)], w!.y);
    console.log(`Wendy row ${w!.y}: masks ${masks.map((m) => m.toString(2)).join(' / ')}`);
    expect(masks[0]).not.toBe(0);
    expect(masks[1]).not.toBe(0);
  });

  test('every layer and Gerald: screenshots', async ({ page }) => {
    await boot(page);
    const stops: [string, number][] = [
      ['layer-1-topsoil', 14],
      ['layer-2-clay', 50],
      ['layer-3-stone', 120],
      ['layer-4-basalt', 260],
      ['layer-5-crystal', 480],
      ['layer-6-magma', 820],
      ['gerald', 1014],
      ['layer-7-void', 1120],
    ];
    for (const [name, m] of stops) {
      await page.evaluate((d) => window.__dh.setDepth(d), m);
      await page.waitForTimeout(2200);
      await page.screenshot({ path: `${SHOTS}/${name}.png` });
      const st = await page.evaluate(() => window.__dh.renderStats());
      console.log(`${name}: ${JSON.stringify(st)}`);
      expect(st.drawCalls).toBeLessThanOrEqual(150);
      expect(st.triangles).toBeLessThanOrEqual(150_000);
    }
  });

  test('screenshots at every SPEC §15 size', async ({ browser }) => {
    test.setTimeout(480_000);
    const sizes: [number, number, boolean][] = [
      [821, 462, false],
      [1216, 684, false],
      [1280, 720, false],
      [1920, 1080, false],
      [800, 450, true],
      [1080, 607, true],
    ];
    for (const [w, h, touch] of sizes) {
      const context = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch && w < 900 });
      const page = await context.newPage();
      await boot(page);
      await page.waitForTimeout(1200);
      await page.screenshot({ path: `${SHOTS}/size-${w}x${h}-surface.png` });
      await page.evaluate(() => {
        window.__dh.setDepth(60);
        window.__dh.fillBackpack();
      });
      await page.waitForTimeout(1500);
      await page.screenshot({ path: `${SHOTS}/size-${w}x${h}-underground.png` });
      await page.evaluate(() => window.__dh.ctx.player.callLift());
      await waitSurfaceHub(page);
      await page.waitForTimeout(600);
      await page.screenshot({ path: `${SHOTS}/size-${w}x${h}-hub.png` });
      await context.close();
    }
  });

  test('800x450 touch: return card, hub and Void certificate stay legible (no text under 11.5 px)', async ({ browser }) => {
    test.setTimeout(240_000);
    const context = await browser.newContext({ viewport: { width: 800, height: 450 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    const page = await context.newPage();
    const t0 = new Date('2026-06-01T10:00:00Z').getTime();
    await page.clock.install({ time: t0 });
    const errors = await boot(page);
    /** Visible text in the UI layer rendered below minPx CSS pixels (SPEC §15: nothing below about 12 px at 800x450). */
    const tinyText = (minPx: number) =>
      page.evaluate((min) => {
        const out: string[] = [];
        const root = document.getElementById('ui');
        if (!root) return out;
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          const text = (n.textContent ?? '').trim();
          const el = n.parentElement;
          if (!text || !el || el.closest('svg')) continue;
          const r = el.getBoundingClientRect();
          if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
          let hidden = false;
          for (let a: Element | null = el; a; a = a.parentElement) {
            const s = getComputedStyle(a);
            if (s.display === 'none' || s.visibility === 'hidden' || parseFloat(s.opacity) < 0.05) {
              hidden = true;
              break;
            }
          }
          if (hidden) continue;
          const px = parseFloat(getComputedStyle(el).fontSize);
          if (px < min) out.push(`${px.toFixed(1)}px "${text.slice(0, 32)}" (${el.className || el.tagName})`);
        }
        return out;
      }, minPx);
    const tiny: string[] = [];
    tiny.push(...(await tinyText(11.5)).map((s) => 'surface: ' + s));
    // Return card after 3 h away (pet equipped so there is something to collect).
    await page.evaluate(() => {
      const c = window.__dh.ctx;
      window.__dh.grant(c.pets.eggPrice('dirt') + 10);
      c.pets.buyEgg('dirt');
      const egg = c.state.eggs[c.state.eggs.length - 1];
      const pet = c.pets.hatch(egg.id);
      if (pet) c.pets.equip(pet.id, 0);
      c.save.save('e2e', true);
    });
    await page.goto('about:blank');
    await page.clock.setSystemTime(t0 + 3 * 3600 * 1000 + 60_000);
    await page.goto('/');
    await page.waitForFunction(() => !!window.__dh && !!window.__dh.ctx, null, { timeout: 30_000 });
    await expect(page.getByTestId('return-card')).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${SHOTS}/small-800x450-return-card.png` });
    tiny.push(...(await tinyText(11.5)).map((s) => 'return card: ' + s));
    // Hub with a full panel open.
    await page.evaluate(() => {
      window.__dh.setDepth(12);
      window.__dh.fillBackpack();
    });
    await page.waitForTimeout(500);
    await page.evaluate(() => window.__dh.ctx.player.callLift());
    await waitSurfaceHub(page);
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${SHOTS}/small-800x450-hub.png` });
    tiny.push(...(await tinyText(11.5)).map((s) => 'hub: ' + s));
    const toolsTab = page.getByTestId('shop-tab-tools');
    if (await toolsTab.isVisible().catch(() => false)) {
      await toolsTab.click();
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${SHOTS}/small-800x450-shop.png` });
      tiny.push(...(await tinyText(11.5)).map((s) => 'shop: ' + s));
    }
    await page.getByTestId('ride-down').click();
    await page.waitForFunction(() => !window.__dh.ctx.player.atSurface && window.__dh.ctx.player.lift.state === 'none', null, { timeout: 40_000 });
    // First Void entry: the layer certificate card.
    await page.evaluate(() => window.__dh.setDepth(1120));
    await page.waitForTimeout(1600);
    await page.screenshot({ path: `${SHOTS}/small-800x450-void-certificate.png` });
    tiny.push(...(await tinyText(11.5)).map((s) => 'void: ' + s));
    console.log(`800x450 tiny text: ${tiny.length ? tiny.join(' | ') : 'none'}`);
    expect(tiny, tiny.join('\n')).toEqual([]);
    expect(errors, errors.join('\n')).toEqual([]);
    await context.close();
  });

  test('capture mode hero shot (?capture=1)', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    const page = await context.newPage();
    await boot(page, '/?capture=1');
    await page.waitForTimeout(3000);
    await page.screenshot({ path: `${SHOTS}/capture-hero.png` });
    await context.close();
  });

  test('perf probe: 4x CPU throttle, 10 s digging in Stone with fault chains', async ({ page, context }) => {
    await boot(page);
    await page.evaluate(() => {
      window.__dh.setDepth(90);
      window.__dh.grant(5000);
    });
    await page.waitForTimeout(1500);
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await page.evaluate(() => window.__dh.perfStart());
    // Dig and set off fault-line chains next to the player every ~2 s.
    const chainTimer = page.evaluate(async () => {
      const c = window.__dh.ctx;
      const cell = { x: 0, y: 0, solid: false, special: 0, faultId: -1 } as any;
      for (let k = 0; k < 5; k++) {
        await new Promise((r) => setTimeout(r, 2000));
        const py = c.player.y;
        outer: for (let y = py; y < py + 30; y++)
          for (let x = 21; x <= 29; x++) {
            c.world.getCell(x, y, cell);
            if (cell.solid && cell.special === 3) {
              c.world.breakCell(x, y, 'dig');
              break outer;
            }
          }
      }
    });
    await page.keyboard.down('Space');
    for (let i = 0; i < 10; i++) {
      await page.keyboard.down(i % 2 ? 'KeyA' : 'KeyD');
      await page.waitForTimeout(1000);
      await page.keyboard.up(i % 2 ? 'KeyA' : 'KeyD');
    }
    await page.keyboard.up('Space');
    await chainTimer;
    const r = await page.evaluate(() => window.__dh.perfStop());
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    console.log(
      `PERF (4x throttle): frames ${r.frames}; JS update avg ${r.avgUpdate.toFixed(2)} ms p95 ${r.p95Update.toFixed(2)} ms; ` +
        `render-call avg ${r.avgRender.toFixed(2)} ms p95 ${r.p95Render.toFixed(2)} ms; total avg ${r.avgTotal.toFixed(2)} ms p95 ${r.p95Total.toFixed(2)} ms`,
    );
    test.info().annotations.push({ type: 'perf', description: JSON.stringify(r) });
    // Soft gate (SPEC §20.5): average JS frame time < 8 ms. Render (GPU-bound in headless) is reported only.
    expect.soft(r.avgUpdate).toBeLessThan(8);
  });
});
