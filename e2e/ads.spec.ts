/**
 * Lane A (Phase 4 round 2): CrazyGames ad paths in a real browser (SPEC §16, COMPLIANCE.md L52, L53,
 * L57). The CrazyGames SDK script is blocked, so MockPlatform runs; its URL flags stand in for the
 * real platform:
 *  - ?mockAds=basic: real Basic Launch (QA R2-04). The SDK gives no up-front signal, so rewarded
 *    buttons show; the first rewarded request errors with 'adsDisabled'. The toast must say video
 *    rewards are off for the session, every [data-ad] button must be gone for the session, the coin
 *    twin must still work and the inline notice must show.
 *  - ?mockAds=ok: the ride's rewarded Skip tells the SDK gameplay stopped while the ride keeps
 *    running (QA R2-05); the blocking return card (QA R2-11, R2-33 at 800x450 touch).
 *  - ?mockAds=ok&mockAdblock=1: the ride overlay names the ad blocker (QA R2-25).
 * Reaches the hub through the window.__dh test hooks, like e2e/game.spec.ts. About 40 s in all.
 */
import { expect, test, type Page } from '@playwright/test';
import { setWallClock } from './wallClock';

/** window.__dh (src/main.ts debug hooks); loosely typed, like e2e/game.spec.ts. */
type W = { __dh: any };

async function boot(page: Page, url: string): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => {
    // The SDK request is blocked on purpose (MockPlatform path); its load failure is expected.
    if (m.type() === 'error' && !/crazygames/i.test(m.location().url)) errors.push('console: ' + m.text());
  });
  await page.route(/sdk\.crazygames\.com/, (r) => r.abort());
  await page.goto(url);
  await page.waitForFunction(() => {
    const dh = (window as unknown as W).__dh;
    return !!dh && !!dh.ctx && dh.ctx.gameplay.active === true;
  }, null, { timeout: 30_000 });
  return errors;
}

async function toHub(page: Page): Promise<void> {
  await page.evaluate(() => {
    const dh = (window as unknown as W).__dh;
    dh.setDepth(12);
    dh.fillBackpack();
  });
  await page.waitForTimeout(400);
  await page.evaluate(() => (window as unknown as W).__dh.ctx.player.callLift());
  await page.waitForFunction(() => {
    const c = (window as unknown as W).__dh.ctx;
    return c.player.atSurface && c.player.lift.state === 'none';
  }, null, { timeout: 40_000 });
  await expect(page.getByTestId('hub')).toBeVisible({ timeout: 20_000 });
}

/** Start a ride up from `m` metres (ride time = m / lift speed, over 6 s for the Skip offer). */
async function rideUpFrom(page: Page, m: number): Promise<void> {
  await page.evaluate((d) => (window as unknown as W).__dh.setDepth(d), m);
  await page.waitForTimeout(400);
  await page.evaluate(() => (window as unknown as W).__dh.ctx.player.callLift());
  await page.waitForFunction(() => (window as unknown as W).__dh.ctx.player.lift.state === 'up', null, { timeout: 5_000 });
}

test.describe('CrazyGames ad paths', () => {
  test('Basic Launch (?mockAds=basic): one tap, an honest toast, no rewarded button for the session, coins still work', async ({ page }) => {
    const errors = await boot(page, '/?mockAds=basic');
    await toHub(page);
    // No up-front signal on real CrazyGames: the 2x Ore rewarded button is there at first.
    const adBtn = page.locator('[data-ad="oreBoost"]');
    await expect(adBtn).toBeVisible({ timeout: 5_000 });
    await page.evaluate(() => {
      const dh = (window as unknown as W).__dh;
      dh.grant(dh.ctx.economy.oreBoostCoinCost() + 50);
    });
    await adBtn.click();
    // The toast matches what happens next (not "try again later").
    await expect(page.getByTestId('toast')).toContainText(/Video rewards aren.t available this session\./, { timeout: 5_000 });
    await expect(page.getByTestId('toast')).not.toContainText(/try again later/i);
    await expect(page.getByTestId('ad-busy')).toBeHidden({ timeout: 5_000 });
    // Every rewarded button is gone for the session; the coin twin and the inline notice stay.
    await page.waitForTimeout(300);
    expect(await page.locator('[data-ad]:visible').count()).toBe(0);
    await expect(page.getByText(/Video rewards aren.t available this session\. Coin options below\./).first()).toBeVisible();
    const state = await page.evaluate(() => {
      const c = (window as unknown as W).__dh.ctx;
      return { hidden: c.ads.hiddenReason, off: c.ads.sessionDisabled, boost: c.economy.oreBoostActive(), watched: c.state.trip.rewardedWatched, left: c.ads.cooldownLeftS('oreBoost') };
    });
    expect(state).toMatchObject({ hidden: 'disabled', off: true, boost: false, watched: false, left: Infinity });
    const coinTwin = page.locator('[data-ad-alt="oreBoost"]').first();
    await expect(coinTwin).toBeVisible();
    await coinTwin.click();
    await expect.poll(() => page.evaluate(() => (window as unknown as W).__dh.ctx.economy.oreBoostActive())).toBe(true);
    await page.screenshot({ path: 'screenshots/ads-basic-launch-hub.png' });
    // Every other rewarded placement is off for the session too.
    const offered = await page.evaluate(() => {
      const c = (window as unknown as W).__dh.ctx;
      return ['oreBoost', 'skipRide', 'keepBackpack', 'offlineDouble'].filter((p) => c.ads.rewardedVisible(p));
    });
    expect(offered).toEqual([]);
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('ride Skip (?mockAds=ok): SDK told gameplay stopped while the ride keeps running; declining starts it again', async ({ page }) => {
    const errors = await boot(page, '/?mockAds=ok');
    // Roadmap Phase 8: the offer shows for the first lift.skipOfferS (3 s) of a ride up; this test is
    // about the hold and the decline, and its checks and screenshot can outlast 3 s on a busy machine
    // (tests/d-rhythm.test.ts covers the window itself).
    await page.evaluate(() => void ((window as unknown as W).__dh.ctx.balance.lift.skipOfferS = 30));
    await rideUpFrom(page, 45);
    const skip = page.locator('[data-ad="skipRide"]');
    await expect(skip).toBeVisible({ timeout: 3_000 });
    await page.waitForTimeout(200);
    const during = await page.evaluate(() => {
      const c = (window as unknown as W).__dh.ctx;
      return { sdkPlaying: c.gameplay.sdkPlaying, active: c.gameplay.active, d: c.player.depth() };
    });
    expect(during.sdkPlaying).toBe(false); // SDK-only hold
    expect(during.active).toBe(true); // the simulation keeps running
    await page.waitForTimeout(600);
    expect(await page.evaluate(() => (window as unknown as W).__dh.ctx.player.depth())).toBeLessThan(during.d);
    await page.screenshot({ path: 'screenshots/ads-ride-skip.png' });
    await page.locator('[data-ad-alt="skipRide"]').click();
    await expect(skip).toBeHidden({ timeout: 2_000 });
    await expect.poll(() => page.evaluate(() => (window as unknown as W).__dh.ctx.gameplay.sdkPlaying)).toBe(true);
    expect(await page.evaluate(() => (window as unknown as W).__dh.ctx.player.lift.state)).toBe('up');
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('ride with an ad blocker (?mockAds=ok&mockAdblock=1): no Skip, a notice that names the ad blocker', async ({ page }) => {
    const errors = await boot(page, '/?mockAds=ok&mockAdblock=1');
    await rideUpFrom(page, 45);
    await expect(page.getByTestId('ride-notice')).toBeVisible({ timeout: 3_000 });
    await expect(page.getByTestId('ride-notice')).toContainText(/ad blocker/i);
    expect(await page.locator('[data-ad]:visible').count()).toBe(0);
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('800x450 touch: the return card blocks play, keeps its twins equal and clear of the touch buttons; Collect resumes', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 800, height: 450 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    const page = await context.newPage();
    const t0 = new Date('2026-06-01T10:00:00Z').getTime();
    await setWallClock(page, t0);
    const errors = await boot(page, '/?mockAds=ok');
    await page.evaluate(() => {
      const dh = (window as unknown as W).__dh;
      const c = dh.ctx;
      dh.grant(c.pets.eggPrice('dirt') + 10);
      c.pets.buyEgg('dirt');
      const egg = c.state.eggs[c.state.eggs.length - 1];
      const pet = c.pets.hatch(egg.id);
      if (pet) c.pets.equip(pet.id, 0);
      c.save.save('e2e', true);
    });
    await page.goto('about:blank');
    await setWallClock(page, t0 + 3600 * 1000);
    await page.goto('/?mockAds=ok');
    await page.waitForFunction(() => !!(window as unknown as W).__dh && !!(window as unknown as W).__dh.ctx, null, { timeout: 30_000 });
    const card = page.getByTestId('return-card');
    await expect(card).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('return-double')).toBeVisible({ timeout: 5_000 });
    await page.waitForTimeout(500);
    // Blocking: the sim is stopped and the touch controls (◀ ▶ ▲) step aside, so the card never
    // covers one (QA R2-33); the SDK has not been told gameplay started.
    expect(await page.evaluate(() => (window as unknown as W).__dh.ctx.gameplay.active)).toBe(false);
    expect(await page.evaluate(() => (window as unknown as W).__dh.ctx.gameplay.sdkPlaying)).toBe(false);
    for (const id of ['touch-left', 'touch-right', 'touch-float']) await expect(page.getByTestId(id)).toBeHidden();
    // Collect and Watch ad: ×2 are the same size.
    const a = await page.getByTestId('return-collect').boundingBox();
    const b = await page.getByTestId('return-double').boundingBox();
    expect(a && b).toBeTruthy();
    expect(Math.abs(a!.width - b!.width)).toBeLessThan(1);
    expect(Math.abs(a!.height - b!.height)).toBeLessThan(1);
    // The card stays inside the screen.
    const box = (await card.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(450);
    expect(box.x + box.width).toBeLessThanOrEqual(800);
    await page.screenshot({ path: 'screenshots/ads-return-card-800x450.png' });
    await page.getByTestId('return-collect').click();
    await expect(card).toBeHidden({ timeout: 2_000 });
    expect(await page.evaluate(() => (window as unknown as W).__dh.ctx.gameplay.active)).toBe(true);
    expect(await page.evaluate(() => (window as unknown as W).__dh.ctx.gameplay.sdkPlaying)).toBe(true);
    // Play resumes with the touch controls back and the card out of the way.
    await expect(page.getByTestId('touch-right')).toBeVisible({ timeout: 2_000 });
    await expect(page.getByTestId('touch-left')).toBeVisible();
    expect(errors, errors.join('\n')).toEqual([]);
    await context.close();
  });
  test('keyboard: Space on a focused return-card or hub button presses it (lead review of QA R2-11)', async ({ page }) => {
    const t0 = new Date('2026-06-01T10:00:00Z').getTime();
    await setWallClock(page, t0);
    const errors = await boot(page, '/?mockAds=ok');
    await page.evaluate(() => {
      const dh = (window as unknown as W).__dh;
      const c = dh.ctx;
      dh.grant(c.pets.eggPrice('dirt') + 10);
      c.pets.buyEgg('dirt');
      const egg = c.state.eggs[c.state.eggs.length - 1];
      const pet = c.pets.hatch(egg.id);
      if (pet) c.pets.equip(pet.id, 0);
      c.save.save('e2e', true);
    });
    await page.goto('about:blank');
    await setWallClock(page, t0 + 3600 * 1000);
    await page.goto('/?mockAds=ok');
    await page.waitForFunction(() => !!(window as unknown as W).__dh && !!(window as unknown as W).__dh.ctx, null, { timeout: 30_000 });
    const card = page.getByTestId('return-card');
    await expect(page.getByTestId('return-double')).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(500);
    const coins0 = await page.evaluate(() => (window as unknown as W).__dh.ctx.state.coins as number);
    // Tab-style focus on "Watch ad: x2", then Space: the ad plays (mock: 1.5 s) and pays.
    await page.getByTestId('return-double').focus();
    await page.keyboard.press('Space');
    await expect(card).toBeHidden({ timeout: 8_000 });
    const coins1 = await page.evaluate(() => (window as unknown as W).__dh.ctx.state.coins as number);
    expect(coins1).toBeGreaterThan(coins0);
    await page.waitForFunction(() => (window as unknown as W).__dh.ctx.gameplay.active === true, null, { timeout: 5_000 });
    // The hub: Space on a focused Sell all sells (the dig key's cancelled default used to swallow it).
    // Roadmap Phase 8: the ride's ore sold on arrival; ore added in the hub (a debug fill) brings
    // Sell all back.
    await toHub(page);
    await page.evaluate(() => (window as unknown as W).__dh.fillBackpack());
    await expect(page.getByTestId('sell-all')).toBeVisible({ timeout: 3_000 });
    const before = await page.evaluate(() => (window as unknown as W).__dh.ctx.state.backpack.count as number);
    expect(before).toBeGreaterThan(0);
    await page.getByTestId('sell-all').focus();
    await page.keyboard.press('Space');
    await expect.poll(() => page.evaluate(() => (window as unknown as W).__dh.ctx.state.backpack.count as number), { timeout: 3_000 }).toBe(0);
    expect(errors, errors.join('\n')).toEqual([]);
  });
});
