/**
 * SPEC §20.5 end-to-end suite (headless Chromium against `vite preview`).
 * The CrazyGames SDK script is blocked so MockPlatform runs (deterministic; the real SDK is
 * exercised in the CrazyGames QA tool). Debug hooks: window.__dh (environment !== 'crazygames').
 */
import { expect, test, type Page } from '@playwright/test';
import { setWallClock } from './wallClock';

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
  perfWorst(k: number): unknown[];
  canvasVariance(): Promise<number>;
  renderStats(): Record<string, number>;
  clearNews(): void;
  advance(seconds: number): void;
  score(): { place: string; level: number; music: boolean; notes: number } | null;
  fever(v?: number): { unlocked: boolean; level: number; full: boolean; active: boolean; leftS: number; canFire: boolean; pts: number; fired: number };
  fireFever(): boolean;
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
    // Find and room lines ride on their discovery card (QA R2-07): logged as card:<key>.
    window.__dh.ctx.bus.on('inspector:card', (p: { key: string }) => window.__lines.push('card:' + p.key));
    // First sell and first purchase lines show in the hub strip (QA R3-06): logged as hub:<key>.
    window.__dh.ctx.bus.on('inspector:hub', (p: { key: string }) => window.__lines.push('hub:' + p.key));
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

  test('FTUE: dig 20 s, ride up, sold on arrival, grade, buy Pickaxe, reload restores', async ({ page }) => {
    const errors = await boot(page);
    let bubbleSeen = false;
    // QA R3-01: a new player tries the walk keys first. Tap D on the fresh lawn (~400 ms), then hold
    // Space: the first hole must still be the FTUE column x = 25 (duck, first ore, worm).
    type W = { __firstBreak: { x: number; y: number } | null; __topRowsX: number[] };
    await page.evaluate(() => {
      const w = window as unknown as W;
      w.__firstBreak = null;
      w.__topRowsX = [];
      window.__dh.ctx.bus.on('block:broken', (p: { x: number; y: number; cause: string }) => {
        if (p.cause === 'dig' && !w.__firstBreak) w.__firstBreak = { x: p.x, y: p.y };
      });
      // The miner's column while he is in the first rows of the hole.
      window.__dh.ctx.bus.on('player:moved', (p: { x: number; y: number }) => {
        if (p.y >= 0 && p.y <= 6) w.__topRowsX.push(p.x);
      });
    });
    const x0 = await page.evaluate(() => window.__dh.ctx.player.x as number);
    await page.keyboard.down('KeyD');
    await page.waitForTimeout(400);
    await page.keyboard.up('KeyD');
    await page.waitForFunction(() => window.__dh.ctx.player.mode === 'idle', null, { timeout: 5_000 });
    const xStep = await page.evaluate(() => window.__dh.ctx.player.x as number);
    console.log(`lawn step: x ${x0} -> ${xStep}`);
    expect(xStep).not.toBe(x0);
    expect(await page.evaluate(() => (window as unknown as W).__firstBreak)).toBeNull(); // walking digs nothing
    await page.keyboard.down('Space');
    for (let i = 0; i < 40; i++) {
      await page.waitForTimeout(500);
      if (!bubbleSeen) bubbleSeen = await page.getByTestId('inspector-bubble').isVisible().catch(() => false);
    }
    await page.keyboard.up('Space');
    await page.screenshot({ path: `${SHOTS}/ftue-20s.png` });
    const s1 = await state(page);
    const d1 = await depth(page);
    const hole = await page.evaluate(() => {
      const w = window as unknown as W;
      const world = window.__dh.ctx.world;
      return { first: w.__firstBreak, xs: [...new Set(w.__topRowsX)], open25: !world.isSolid(25, 0), lawnOff: [21, 22, 23, 24, 26, 27, 28, 29].filter((x) => !world.isSolid(x, 0)) };
    });
    console.log(`after 20 s: depth ${d1} m, backpack ${s1.backpack.count}, finds[0] ${s1.finds[0]}, first hole ${JSON.stringify(hole)}, lines ${await page.evaluate(() => window.__lines.join(','))}`);
    expect(hole.first).toEqual({ x: 25, y: 0 }); // the first hole is the spawn column...
    expect(hole.open25).toBe(true);
    expect(hole.lawnOff).toEqual([]); // ...and no other lawn cell was dug
    expect(hole.xs).toEqual([25]); // the miner stayed in column 25 through the first rows
    expect(d1).toBeGreaterThan(5);
    expect(s1.backpack.count).toBeGreaterThan(0);
    expect(await page.evaluate(() => window.__lines.length)).toBeGreaterThan(0);
    expect(bubbleSeen).toBe(true);
    expect(s1.finds[0]).toBe(true); // Rubber Duck in the Journal

    // Ride up -> Hole Grade -> hub.
    await page.keyboard.press('KeyE');
    await expect(page.getByTestId('grade-stamp')).toBeVisible({ timeout: 45_000 });
    await page.screenshot({ path: `${SHOTS}/grade-stamp.png` });
    // Roadmap Phase 8: the ore sold itself on arrival; the hub's one tap is Buy and ride down.
    const sold = await state(page);
    console.log(`coins after the arrival sale: ${sold.coins}`);
    expect(sold.backpack.count).toBe(0);
    expect(sold.coins).toBeGreaterThan(0);
    await waitSurfaceHub(page);
    await page.screenshot({ path: `${SHOTS}/hub.png` });
    await expect(page.getByTestId('sell-all')).toBeHidden();
    await expect(page.getByTestId('buy-ride')).toBeVisible();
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

  test('hold-Space player who follows the sideways hint once: the loop keeps paying (3 min, first sell by 1:30, >= 2 sells, no purchase gap over 4 min)', async ({ page }) => {
    test.setTimeout(300_000);
    const errors = await boot(page);
    const t0 = Date.now();
    let sells = 0;
    let lastBuy = t0;
    let maxGap = 0;
    type W = { __sells: number; __sideAt: number; __firstSellAt: number };
    const pageT0 = await page.evaluate(() => {
      const w = window as unknown as W;
      w.__sells = 0;
      w.__sideAt = -1;
      w.__firstSellAt = -1;
      window.__dh.ctx.bus.on('sell', () => {
        w.__sells += 1;
        if (w.__firstSellAt < 0) w.__firstSellAt = performance.now();
      });
      // QA R2-01: the "dig sideways" hint. A new player follows it once; so does this test.
      window.__dh.ctx.bus.on('hint:show', (p: { id: string }) => {
        if (p.id === 'sideways' && w.__sideAt < 0) w.__sideAt = performance.now();
      });
      return performance.now();
    });
    let followedHint = false;
    let hintLog = 'never shown';
    let stepX: { from: number; to: number } | null = null;
    while (Date.now() - t0 < 180_000) {
      const s = await page.evaluate(() => {
        const c = window.__dh.ctx;
        const side = (window as unknown as W).__sideAt >= 0;
        return { full: c.state.backpack.count >= c.economy.backpackCapacity(), surf: c.player.atSurface, lift: c.player.lift.state, hub: c.ui.isFullPanelOpen(), side };
      });
      if (s.side && !followedHint && !s.hub && !s.surf && s.lift === 'none') {
        // Hold D (Space stays held) until the miner has stepped one column over (a Clay block takes
        // about 1 s with the Pickaxe; at most 4 s), then back to holding Space only (QA R2-01).
        followedHint = true;
        const x0 = await page.evaluate(() => window.__dh.ctx.player.x as number);
        await page.keyboard.down('Space');
        await page.keyboard.down('KeyD');
        for (let k = 0; k < 40; k++) {
          await page.waitForTimeout(100);
          if ((await page.evaluate(() => window.__dh.ctx.player.x as number)) !== x0) break;
        }
        await page.keyboard.up('KeyD');
        await page.waitForTimeout(400);
        stepX = { from: x0, to: await page.evaluate(() => window.__dh.ctx.player.x as number) };
        const r = await page.evaluate(() => {
          const w = window as unknown as W;
          return { side: w.__sideAt, sell: w.__firstSellAt, x: window.__dh.ctx.player.x as number, d: window.__dh.ctx.player.depth() as number };
        });
        const at = (v: number) => (v < 0 ? 'never' : ((v - pageT0) / 1000).toFixed(1) + ' s');
        hintLog = `shown at ${at(r.side)} (first sell at ${at(r.sell)}), D pressed: x ${x0} -> ${r.x} at ${r.d} m`;
        continue;
      }
      if (s.hub) {
        await page.keyboard.up('Space');
        // Roadmap Phase 8: the ore sold itself on arrival.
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
    const w = await page.evaluate(() => {
      const x = window as unknown as W;
      return { sells: x.__sells, side: x.__sideAt, sell: x.__firstSellAt };
    });
    sells = w.sells;
    maxGap = Math.max(maxGap, Date.now() - lastBuy);
    const st = await state(page);
    console.log(`hold-Space 3 min: sells ${sells}, depth ${await depth(page)} m, tool tier ${st.tool.tier}, max purchase gap ${(maxGap / 1000).toFixed(0)} s`);
    console.log(`hold-Space 3 min: sideways hint ${hintLog}`);
    await page.screenshot({ path: `${SHOTS}/hold-space-3min.png` });
    // A player who followed the hint one column over and then only holds Space: the first sell
    // comes inside SPEC §4's 1:30, the loop keeps paying (no purchase gap over 4 min), and a second
    // sell lands inside the 3 minutes (sim profile columnSidestep: sells at 0:37, 1:58, 4:23).
    expect(w.sell >= 0 && w.sell - pageT0 <= 90_000, `first sell at ${w.sell - pageT0} ms`).toBe(true);
    expect(sells).toBeGreaterThanOrEqual(2);
    expect(maxGap).toBeLessThanOrEqual(240_000);
    if (stepX) expect(stepX.to, 'the miner stepped one column over at the hint').not.toBe(stepX.from);
    // QA R2-01: the sideways hint never comes before the first real sale.
    if (w.side >= 0) expect(w.sell >= 0 && w.side > w.sell, `sideways hint at ${w.side}, first sell at ${w.sell}`).toBe(true);
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('offline 3 h: return card shows capped offline earnings', async ({ page }) => {
    const t0 = new Date('2026-06-01T10:00:00Z').getTime();
    await setWallClock(page, t0);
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
    await setWallClock(page, t0 + 3 * 3600 * 1000 + 60_000);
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
    // The welcome card holds play until it is collected (QA R2-11): Collect closes it.
    await page.getByTestId('return-collect').click();
    await expect(card).toBeHidden({ timeout: 5_000 });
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
      // Forced errors use code 'adsDisabled', whose toast is now the session-wide wording (QA R2-04).
      await expect(page.getByTestId('toast')).toContainText(/No ad available|available this session|ad blocker/i, { timeout: 10_000 });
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
    // Shots show what a player sees (QA R3-26): dig the first block so the dig hint is done, and
    // clear cards, banners and toasts queued by the previous teleport before each stop.
    await page.keyboard.down('Space');
    await page.waitForFunction(() => window.__dh.ctx.state.stats.blocksBroken > 0, null, { timeout: 10_000 });
    await page.keyboard.up('Space');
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
      await page.evaluate(() => window.__dh.clearNews());
      await page.evaluate((d) => window.__dh.setDepth(d), m);
      await page.waitForTimeout(2200);
      // Layer shots show the layer, not the certificate or banner the teleport queued; the Gerald
      // shot keeps its reveal caption (the camera is on his face for 3.5 s).
      if (name !== 'gerald') {
        await page.evaluate(() => window.__dh.clearNews());
        await page.waitForTimeout(150);
      }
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
      // Fast-forward the ride up in sim time (the ride itself is covered by the FTUE test): six real
      // 60 m rides were most of this test's 2.4 min, and e2e must stay well inside SPEC §0.3's 10 min.
      await page.evaluate(() => {
        const dh = window.__dh;
        dh.ctx.player.callLift();
        for (let i = 0; i < 90 && !(dh.ctx.player.atSurface && dh.ctx.player.lift.state === 'none'); i++) dh.advance(1);
      });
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
    await setWallClock(page, t0);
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
    await setWallClock(page, t0 + 3 * 3600 * 1000 + 60_000);
    await page.goto('/');
    await page.waitForFunction(() => !!window.__dh && !!window.__dh.ctx, null, { timeout: 30_000 });
    await expect(page.getByTestId('return-card')).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${SHOTS}/small-800x450-return-card.png` });
    tiny.push(...(await tinyText(11.5)).map((s) => 'return card: ' + s));
    // The welcome card holds play until collected (QA R2-11, R2-33): close it with Collect, so it
    // never lingers over the hub or the ▲ button in the Void step below.
    await page.getByTestId('return-collect').click();
    await expect(page.getByTestId('return-card')).toBeHidden({ timeout: 5_000 });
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
    // First Void entry: the record jumps past every certificate depth, so certificate cards queue.
    // They wait out Gerald's reveal hold (3.5 s), then the first one slides in (QA R2-33).
    await page.evaluate(() => window.__dh.setDepth(1120));
    await expect(page.locator('.dh-card.is-cert')).toBeVisible({ timeout: 12_000 });
    await page.waitForTimeout(500); // slide-in done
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
    const worst = await page.evaluate(() => window.__dh.perfWorst(5));
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    const f = (v: number | undefined) => (typeof v === 'number' ? v.toFixed(2) : 'n/a');
    console.log(
      `PERF (4x throttle): frames ${r.frames}; sim update avg ${f(r.avgUpdate)} ms p95 ${f(r.p95Update)} ms max ${f(r.maxUpdate)} ms; ` +
        `game JS (sim + render hook) avg ${f(r.avgGameJs)} ms p95 ${f(r.p95GameJs)} ms max ${f(r.maxGameJs)} ms; ` +
        `three.js draw avg ${f(r.avgDraw)} ms p95 ${f(r.p95Draw)} ms; render hook avg ${f(r.avgRender)} ms p95 ${f(r.p95Render)} ms; ` +
        `total avg ${f(r.avgTotal)} ms p95 ${f(r.p95Total)} ms; frames over 16 ms ${r.over16Total}; ` +
        `hook parts p95 ui ${f(r.p95Ui)} chars ${f(r.p95Chars)} rivals ${f(r.p95Rivals)} renderJs ${f(r.p95RenderJs)} audio ${f(r.p95Audio)}`,
    );
    console.log(
      `PERF parts p95/max: ui hud ${f(r.p95UiHud)}/${f(r.maxUiHud)} board ${f(r.p95UiBoard)}/${f(r.maxUiBoard)} toasts ${f(r.p95UiToasts)}/${f(r.maxUiToasts)} ` +
        `bubble ${f(r.p95UiBubble)}/${f(r.maxUiBubble)} cards ${f(r.p95UiCards)}/${f(r.maxUiCards)} panels ${f(r.p95UiPanels)}/${f(r.maxUiPanels)} ` +
        `hints ${f(r.p95UiHints)}/${f(r.maxUiHints)} pops ${f(r.p95UiPops)}/${f(r.maxUiPops)} focus ${f(r.p95UiFocus)}/${f(r.maxUiFocus)}; ` +
        `renderJs chunks ${f(r.p95RenderChunks)}/${f(r.maxRenderChunks)} contents ${f(r.p95RenderContents)}/${f(r.maxRenderContents)} ` +
        `particles ${f(r.p95RenderParticles)}/${f(r.maxRenderParticles)}; idle per frame p95 ${f(r.p95Idle)} max ${f(r.maxIdle)}; ` +
        `idle total ${f(r.idleMs)} ms: chunks ${r.idleChunksN}x ${f(r.idleChunksMs)} (max ${f(r.idleChunksMax)}), ` +
        `jobs ${r.idleJobsN}x ${f(r.idleJobsMs)} (max ${f(r.idleJobsMax)}), museum ${r.idleMuseumN}x ${f(r.idleMuseumMs)} (max ${f(r.idleMuseumMax)}), ` +
        `audio ${r.idleAudioN}x ${f(r.idleAudioMs)} (max ${f(r.idleAudioMax)})`,
    );
    console.log(`PERF worst frames: ${JSON.stringify(worst)}`);
    test.info().annotations.push({ type: 'perf', description: JSON.stringify(r) });
    // Soft gate (SPEC §20.5): average JS frame time < 8 ms, read as all game JS per frame (sim steps
    // plus the render hook's game code, three.js excluded). The draw (GPU-bound in headless) is reported only.
    expect.soft(r.avgUpdate).toBeLessThan(8);
    expect.soft(r.avgGameJs ?? 0).toBeLessThan(8);
  });

  test('Dig Fever: F fires it, the big button fires it, the score jumps to Peak, the meter survives a reload', async ({ page }) => {
    const errors = await boot(page);
    await page.evaluate(() => {
      window.__dh.ctx.state.stats.trips = window.__dh.ctx.balance.fever.unlockTrips; // the meter unlocks after unlockTrips trips
      window.__dh.setDepth(40);
    });
    await page.waitForTimeout(500);
    // A key press starts the audio (autoplay rule); then fill the meter.
    await page.keyboard.press('KeyD');
    await page.evaluate(() => window.__dh.fever(1));
    await expect(page.getByTestId('fever-gauge')).toBeVisible();
    await expect(page.getByTestId('fever-button')).toBeVisible();

    // 1. The F key.
    await page.keyboard.press('KeyF');
    await page.waitForFunction(() => window.__dh.fever().active, null, { timeout: 3000 });
    expect((await page.evaluate(() => window.__dh.fever())).fired).toBe(1);
    await expect(page.getByTestId('fever-button')).toBeHidden();
    // The score holds Peak while it burns (when the browser lets audio run at all).
    const sc = await page.evaluate(() => window.__dh.score());
    console.log('score when the Fever fired: ' + JSON.stringify(sc));
    if (sc && sc.music) {
      await page.waitForFunction(() => (window.__dh.score()?.level ?? 0) === 3, null, { timeout: 6000 });
      console.log('score during the Fever: ' + JSON.stringify(await page.evaluate(() => window.__dh.score())));
    }
    // Dig through it: the 3-wide tunnel breaks cells with cause 'fever'.
    await page.evaluate(() => {
      (window as unknown as { __feverBreaks: number }).__feverBreaks = 0;
      window.__dh.ctx.bus.on('block:broken', (c: { cause: string }) => {
        if (c.cause === 'fever') (window as unknown as { __feverBreaks: number }).__feverBreaks++;
      });
    });
    await page.keyboard.down('Space');
    await page.waitForFunction(() => !window.__dh.fever().active, null, { timeout: 12_000 });
    await page.keyboard.up('Space');
    expect(await page.evaluate(() => (window as unknown as { __feverBreaks: number }).__feverBreaks)).toBeGreaterThan(0);

    // 2. The big button (the touch control).
    await page.evaluate(() => window.__dh.fever(1));
    await page.getByTestId('fever-button').click();
    await page.waitForFunction(() => window.__dh.fever().active, null, { timeout: 3000 });
    expect((await page.evaluate(() => window.__dh.fever())).fired).toBe(2);
    await page.waitForFunction(() => !window.__dh.fever().active, null, { timeout: 12_000 });

    // 3. The meter and the count are saved; a reload never resumes a Fever.
    await page.evaluate(() => {
      window.__dh.fever(0.5);
      window.__dh.ctx.save.save('e2e', true);
    });
    await page.reload();
    await page.waitForFunction(() => !!window.__dh && window.__dh.ctx.gameplay !== undefined, null, { timeout: 30_000 });
    const after = await page.evaluate(() => window.__dh.fever());
    expect(after.level).toBeCloseTo(0.5, 1);
    expect(after.fired).toBe(2);
    expect(after.active).toBe(false);
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('perf probe: 4x CPU throttle, 10 s of Dig Fever in Basalt (3-wide tunnel, gas, sparkles)', async ({ page, context }) => {
    await boot(page);
    await page.evaluate(() => {
      window.__dh.ctx.state.stats.trips = window.__dh.ctx.balance.fever.unlockTrips;
      window.__dh.setDepth(200);
      window.__dh.grant(5_000_000);
    });
    await page.waitForTimeout(1500);
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await page.evaluate(() => window.__dh.perfStart());
    await page.evaluate(() => window.__dh.fireFever());
    await page.keyboard.down('Space');
    for (let i = 0; i < 10; i++) {
      // Sideways too (cracks above and below), and a fresh Fever as soon as one ends.
      await page.keyboard.down(i % 2 ? 'KeyA' : 'KeyD');
      await page.waitForTimeout(1000);
      await page.keyboard.up(i % 2 ? 'KeyA' : 'KeyD');
      await page.evaluate(() => {
        if (!window.__dh.fever().active) window.__dh.fireFever();
      });
    }
    await page.keyboard.up('Space');
    const r = await page.evaluate(() => window.__dh.perfStop());
    const fv = await page.evaluate(() => window.__dh.fever());
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    const f = (v: number | undefined) => (typeof v === 'number' ? v.toFixed(2) : 'n/a');
    console.log(
      `PERF FEVER (4x throttle): fevers ${fv.fired}; frames ${r.frames}; sim update avg ${f(r.avgUpdate)} ms p95 ${f(r.p95Update)} ms max ${f(r.maxUpdate)} ms; ` +
        `game JS avg ${f(r.avgGameJs)} ms p95 ${f(r.p95GameJs)} ms max ${f(r.maxGameJs)} ms; three.js draw avg ${f(r.avgDraw)} ms p95 ${f(r.p95Draw)} ms; ` +
        `particles p95/max ${f(r.p95RenderParticles)}/${f(r.maxRenderParticles)}; ui hud p95/max ${f(r.p95UiHud)}/${f(r.maxUiHud)}; frames over 16 ms ${r.over16Total}`,
    );
    test.info().annotations.push({ type: 'perf-fever', description: JSON.stringify(r) });
    expect(fv.fired).toBeGreaterThanOrEqual(2);
    expect.soft(r.avgUpdate).toBeLessThan(8);
    expect.soft(r.avgGameJs ?? 0).toBeLessThan(8);
  });

  // ---- Roadmap Phase 8: less waiting, more playing ----

  test('Phase 8: the ore sells on arrival; a later, plainer trip gets the short stamp in the corner; Buy and ride down', async ({ page }) => {
    const errors = await boot(page);
    // First trip: 12 m with a full backpack. Sold on arrival, the first stamp ever is the big one.
    await page.evaluate(() => {
      window.__dh.setDepth(12);
      window.__dh.fillBackpack();
      type S = { __sales: number[]; __stamps: { full?: boolean; record?: boolean }[] };
      const w = window as unknown as S;
      w.__sales = [];
      w.__stamps = [];
      window.__dh.ctx.bus.on('sell', (p: { amount: number }) => w.__sales.push(p.amount));
      window.__dh.ctx.bus.on('grade:stamped', (p: { full?: boolean; record?: boolean }) => w.__stamps.push({ full: p.full, record: p.record }));
    });
    await page.waitForTimeout(400);
    await page.keyboard.press('KeyE');
    await expect(page.getByTestId('grade-stamp')).toBeVisible({ timeout: 30_000 });
    const s1 = await state(page);
    expect(s1.backpack.count).toBe(0);
    expect(s1.coins).toBeGreaterThan(0);
    await waitSurfaceHub(page);
    await expect(page.getByTestId('sell-all')).toBeHidden();
    const buy = page.getByTestId('buy-ride');
    await expect(buy).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/p8-hub-buy-ride.png` });

    // Second trip: no new depth, a backpack of the same ore. Not a record: the short stamp.
    await page.getByTestId('ride-down').click();
    await page.waitForFunction(() => !window.__dh.ctx.player.atSurface && window.__dh.ctx.player.lift.state === 'none', null, { timeout: 20_000 });
    await page.evaluate(() => window.__dh.fillBackpack());
    const t0 = Date.now();
    await page.keyboard.press('KeyE');
    await expect(page.getByTestId('grade-chip')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('grade-stamp')).toBeHidden();
    await expect(page.getByTestId('hub')).toBeVisible({ timeout: 5_000 });
    await page.screenshot({ path: `${SHOTS}/p8-short-stamp.png` });
    const r = await page.evaluate(() => {
      const w = window as unknown as { __sales: number[]; __stamps: { full?: boolean }[] };
      return { __sales: w.__sales, __stamps: w.__stamps };
    });
    console.log(`arrival sales ${JSON.stringify(r.__sales)}, stamps ${JSON.stringify(r.__stamps)}, ride + visit to hub ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    expect(r.__sales.length).toBe(2);
    expect(r.__stamps.map((s) => s.full)).toEqual([true, false]);
    // The chip goes on its own; the hub stays.
    await expect(page.getByTestId('grade-chip')).toBeHidden({ timeout: 6_000 });
    await expect(page.getByTestId('hub')).toBeVisible();

    // One tap: buy the Best buy (when one is affordable) and ride down.
    await page.evaluate(() => window.__dh.grant(5_000));
    await expect(buy).toBeEnabled({ timeout: 3_000 });
    const coinsBefore = (await state(page)).coins;
    await buy.click();
    await page.waitForFunction(() => window.__dh.ctx.player.lift.state === 'down' || !window.__dh.ctx.player.atSurface, null, { timeout: 10_000 });
    expect((await state(page)).coins).toBeLessThan(coinsBefore);
    await expect(page.getByTestId('hub')).toBeHidden();
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('Phase 8: Ride Catch: an item drifts past the cage on a ride up, Space at the crossing catches it', async ({ page }) => {
    const errors = await boot(page);
    await page.evaluate(() => {
      window.__dh.setDepth(25); // a 5 s ride: two items, no Skip offer (rides over 6 s)
      type C = { __caught: { perfect: boolean; value: number }[]; __spawned: number; __coinsBefore: number };
      const w = window as unknown as C;
      w.__caught = [];
      w.__spawned = 0;
      const ctx = window.__dh.ctx;
      ctx.bus.on('catch:spawn', () => w.__spawned++);
      ctx.bus.on('catch:caught', (p: { perfect: boolean; value: number }) => w.__caught.push({ perfect: p.perfect, value: p.value }));
      // Press Space (a real keydown on window, through the game's input) as the first item crosses:
      // the page's own frame loop times it (a round trip from the test would add its latency).
      const loop = (): void => {
        const rc = ctx.rideCatch;
        const it = rc && rc.items[0];
        if (it && it.on && it.state === 0 && ctx.clock.gameS >= it.crossAt - 0.02) {
          window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', key: ' ' }));
          window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space', key: ' ' }));
          return;
        }
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    });
    await page.waitForTimeout(400);
    const coins0 = (await state(page)).coins;
    await page.keyboard.press('KeyE');
    await page.waitForFunction(() => (window as unknown as { __spawned: number }).__spawned > 0, null, { timeout: 10_000 });
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${SHOTS}/p8-ride-catch.png` });
    await page.waitForFunction(() => (window as unknown as { __caught: unknown[] }).__caught.length > 0, null, { timeout: 10_000 });
    const caught = await page.evaluate(() => (window as unknown as { __caught: { perfect: boolean; value: number }[] }).__caught);
    console.log(`caught ${JSON.stringify(caught)}`);
    expect(caught[0].value).toBeGreaterThan(0);
    const s = await state(page);
    expect(s.stats.catches).toBeGreaterThanOrEqual(1);
    expect(s.coins).toBeGreaterThanOrEqual(coins0 + caught[0].value);
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('perf probe: 4x CPU throttle, rides up with Ride Catch (items, catch bursts, a pacing crew)', async ({ page, context }) => {
    await boot(page);
    await page.evaluate(() => {
      window.__dh.ctx.state.stats.trips = 3;
      window.__dh.grant(50_000);
    });
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await page.evaluate(() => {
      window.__dh.perfStart();
      const ctx = window.__dh.ctx;
      (window as unknown as { __n: number }).__n = 0;
      ctx.bus.on('catch:caught', () => (window as unknown as { __n: number }).__n++);
      // Catch every item at its crossing (the page's frame loop, as in the catch test).
      const loop = (): void => {
        const rc = ctx.rideCatch;
        if (rc) for (const it of rc.items)
          if (it.on && it.state === 0 && ctx.clock.gameS >= it.crossAt - 0.02) {
            window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', key: ' ' }));
            window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space', key: ' ' }));
            break;
          }
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    });
    for (let i = 0; i < 2; i++) {
      await page.evaluate(() => window.__dh.setDepth(28));
      await page.waitForTimeout(600);
      await page.evaluate(() => window.__dh.ctx.player.callLift());
      await page.waitForFunction(() => window.__dh.ctx.player.atSurface && window.__dh.ctx.player.lift.state === 'none', null, { timeout: 30_000 });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(400);
    }
    const r = await page.evaluate(() => window.__dh.perfStop());
    const worst = await page.evaluate(() => window.__dh.perfWorst(3));
    const n = await page.evaluate(() => (window as unknown as { __n: number }).__n);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    const f = (v: number | undefined) => (typeof v === 'number' ? v.toFixed(2) : 'n/a');
    console.log(
      `PERF CATCH (4x throttle): catches ${n}; frames ${r.frames}; sim update avg ${f(r.avgUpdate)} ms p95 ${f(r.p95Update)} ms max ${f(r.maxUpdate)} ms; ` +
        `game JS avg ${f(r.avgGameJs)} ms p95 ${f(r.p95GameJs)} ms max ${f(r.maxGameJs)} ms; three.js draw avg ${f(r.avgDraw)} ms p95 ${f(r.p95Draw)} ms; ` +
        `particles p95/max ${f(r.p95RenderParticles)}/${f(r.maxRenderParticles)}; ui hud p95/max ${f(r.p95UiHud)}/${f(r.maxUiHud)}; frames over 16 ms ${r.over16Total}`,
    );
    console.log(`PERF CATCH worst frames: ${JSON.stringify(worst)}`);
    test.info().annotations.push({ type: 'perf-catch', description: JSON.stringify(r) });
    expect(n).toBeGreaterThanOrEqual(2);
    expect.soft(r.avgUpdate).toBeLessThan(8);
    expect.soft(r.avgGameJs ?? 0).toBeLessThan(8);
  });
});
