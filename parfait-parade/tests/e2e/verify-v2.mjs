import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');
const artifactsDir = path.join(__dirname, 'artifacts-v2');
fs.mkdirSync(artifactsDir, { recursive: true });

const PORT = 4181;
const URL = `http://127.0.0.1:${PORT}/`;

function resolveExecutablePath() {
  const chromePath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  return fs.existsSync(chromePath) ? chromePath : undefined;
}

async function waitForServer(url, timeoutMs = 15000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry until ready
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Preview server did not respond at ${url} within ${timeoutMs}ms`);
}

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

async function checkCanvasNotBlank(page, selector) {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    const canvas = el?.tagName === 'CANVAS' ? el : el?.querySelector('canvas');
    if (!canvas) return { ok: false, reason: 'missing canvas' };
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 30 || rect.height < 30) {
      return { ok: false, reason: `canvas too small: ${rect.width}x${rect.height}` };
    }
    const off = document.createElement('canvas');
    off.width = 48;
    off.height = 64;
    const ctx = off.getContext('2d');
    ctx.drawImage(canvas, 0, 0, 48, 64);
    const data = ctx.getImageData(0, 0, 48, 64).data;
    const samples = new Set();
    for (let i = 0; i < data.length; i += 16) {
      samples.add(`${data[i]},${data[i + 1]},${data[i + 2]}`);
    }
    return {
      ok: samples.size > 4,
      uniqueColors: samples.size,
      width: Math.round(rect.width),
      height: Math.round(rect.height),
    };
  }, selector);
}

async function waitForEnabledConfirm(page, timeoutMs = 4000) {
  await page.waitForFunction(
    () => {
      const btn = document.querySelector('[data-testid="chest-confirm"]');
      return btn instanceof HTMLButtonElement && !btn.disabled;
    },
    null,
    { timeout: timeoutMs },
  );
}

async function readReelSymbols(page) {
  return page.evaluate(() =>
    [0, 1, 2].map((i) => document.querySelector(`[data-testid="reel-${i}"]`)?.getAttribute('data-symbol')),
  );
}

async function main() {
  const preview = spawn(
    'npx',
    ['vite', 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'],
    { cwd: rootDir, stdio: ['ignore', 'pipe', 'pipe'], env: process.env },
  );

  const executablePath = resolveExecutablePath();
  let browser;

  try {
    await waitForServer(URL);
    browser = await chromium.launch({
      headless: true,
      ...(executablePath ? { executablePath } : {}),
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--autoplay-policy=no-user-gesture-required',
      ],
    });

    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      hasTouch: true,
      isMobile: true,
    });
    const page = await context.newPage();
    const consoleErrors = [];
    const pageErrors = [];
    const failedUrls = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', (res) => {
      if (res.status() >= 400) failedUrls.push(`${res.status()} ${res.url()}`);
    });

    await page.goto(URL, { waitUntil: 'networkidle' });
    await page.waitForTimeout(500);

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      scrollHeight: document.documentElement.scrollHeight,
      innerHeight: window.innerHeight,
    }));
    console.log('Mobile viewport metrics:', overflow);
    assert(overflow.scrollWidth <= overflow.innerWidth, `Horizontal overflow: ${JSON.stringify(overflow)}`);

    // Verify 4-stage selector
    const stageButtons = await page.locator('[data-testid="stage-selector"] button').count();
    console.log('Stage buttons count:', stageButtons);
    assert(stageButtons === 4, `Expected 4 stage buttons, got ${stageButtons}`);

    // Switch to matcha_garden
    await page.getByTestId('stage-matcha_garden').click();
    await page.waitForTimeout(450);
    await page.screenshot({ path: path.join(artifactsDir, '01-title-matcha.png') });

    // Switch to galaxy_patisserie
    await page.getByTestId('stage-galaxy_patisserie').click();
    await page.waitForTimeout(450);
    await page.screenshot({ path: path.join(artifactsDir, '02-title-galaxy.png') });

    // Start game on matcha_garden
    await page.getByTestId('stage-matcha_garden').click();
    await page.waitForTimeout(200);
    await page.getByTestId('start-button').click();
    await page.waitForTimeout(400);

    // Move briefly to spawn & show lively minimap
    await page.keyboard.down('ArrowRight');
    await page.waitForTimeout(700);
    await page.keyboard.up('ArrowRight');
    await page.keyboard.down('ArrowDown');
    await page.waitForTimeout(700);
    await page.keyboard.up('ArrowDown');
    await page.waitForTimeout(400);

    const minimapCheck = await checkCanvasNotBlank(page, '[data-testid="minimap"]');
    console.log('Minimap check:', minimapCheck);
    assert(minimapCheck.ok, `Minimap check failed: ${JSON.stringify(minimapCheck)}`);
    await page.screenshot({ path: path.join(artifactsDir, '03-gameplay-minimap.png') });

    // Spawn midboss and verify minimap does not overlap boss-hud
    await page.evaluate(() => window.__PARFAIT_DEBUG__.trigger('midboss'));
    await page.waitForTimeout(550);
    const bossBox = await page.getByTestId('boss-hud').boundingBox();
    const mapBox = await page.getByTestId('minimap').boundingBox();
    console.log('Boss HUD box:', bossBox, 'Minimap box:', mapBox);
    assert(bossBox && mapBox, 'Expected both boss-hud and minimap boxes');
    assert(
      mapBox.y >= bossBox.y + bossBox.height - 2,
      `Minimap overlaps boss-hud: minimap.y=${mapBox.y}, bossBottom=${bossBox.y + bossBox.height}`,
    );
    await page.screenshot({ path: path.join(artifactsDir, '04-boss-minimap.png') });

    // Test 1/99 slot MISS
    const beforeMiss = await page.evaluate(() => {
      const s = window.__PARFAIT_DEBUG__.getSnapshot();
      return {
        runCoins: s.runCoins,
        hp: s.player.hp,
        weapons: s.player.equippedWeapons.reduce((sum, w) => sum + w.level + (w.evolved ? 10 : 0), 0),
        charms: s.player.equippedCharms.reduce((sum, c) => sum + c.level, 0),
      };
    });
    await page.evaluate(() => window.__PARFAIT_DEBUG__.trigger('chest_miss'));
    await waitForEnabledConfirm(page, 4500);

    const oddsText = await page.getByTestId('chest-odds').innerText();
    const missTitle = await page.getByTestId('chest-title').innerText();
    const missLootCount = await page.getByTestId('chest-loot').count();
    const missBonusCount = await page.getByTestId('chest-bonus').count();
    const missReels = await readReelSymbols(page);
    console.log('Miss slot:', { oddsText, missTitle, missLootCount, missBonusCount, missReels });
    assert(oddsText.includes('1/99'), `Expected 1/99 odds badge, got ${oddsText}`);
    assert(missTitle.includes('ハズレ'), `Expected ハズレ title, got ${missTitle}`);
    assert(missLootCount === 0 && missBonusCount === 0, 'Expected no loot/bonus on miss');
    assert(new Set(missReels).size >= 2, `Expected non-matching reels on miss, got ${missReels}`);
    await page.screenshot({ path: path.join(artifactsDir, '05-slot-miss.png') });

    await page.getByTestId('chest-confirm').click();
    await page.waitForTimeout(250);
    const afterMiss = await page.evaluate(() => {
      const s = window.__PARFAIT_DEBUG__.getSnapshot();
      return {
        runCoins: s.runCoins,
        hp: s.player.hp,
        weapons: s.player.equippedWeapons.reduce((sum, w) => sum + w.level + (w.evolved ? 10 : 0), 0),
        charms: s.player.equippedCharms.reduce((sum, c) => sum + c.level, 0),
      };
    });
    console.log('Before/After miss:', { beforeMiss, afterMiss });
    assert(
      beforeMiss.runCoins === afterMiss.runCoins &&
        beforeMiss.hp === afterMiss.hp &&
        beforeMiss.weapons === afterMiss.weapons &&
        beforeMiss.charms === afterMiss.charms,
      `Miss chest mutated player state: ${JSON.stringify({ beforeMiss, afterMiss })}`,
    );

    // Test 1/99 slot WIN (5-slot jackpot)
    await page.evaluate(() => window.__PARFAIT_DEBUG__.trigger('chest5'));
    await waitForEnabledConfirm(page, 4500);

    const winTitle = await page.getByTestId('chest-title').innerText();
    const winLootCount = await page.getByTestId('chest-loot').count();
    const winBonusCount = await page.getByTestId('chest-bonus').count();
    const winReels = await readReelSymbols(page);
    console.log('Win slot:', { winTitle, winLootCount, winBonusCount, winReels });
    assert(winTitle.includes('大当たり'), `Expected 大当たり title, got ${winTitle}`);
    assert(winLootCount === 1 && winBonusCount === 1, 'Expected loot and bonus on win');
    assert(new Set(winReels).size === 1 && Boolean(winReels[0]), `Expected 3 matching reels on win, got ${winReels}`);
    await page.screenshot({ path: path.join(artifactsDir, '06-slot-win.png') });

    await page.getByTestId('chest-confirm').click();
    await page.waitForTimeout(250);
    const afterWinCoins = await page.evaluate(() => window.__PARFAIT_DEBUG__.getSnapshot().runCoins);
    console.log('Coins after win:', afterWinCoins);
    assert(afterWinCoins > afterMiss.runCoins + 100, `Expected big coin reward after win: ${afterWinCoins}`);

    assert(consoleErrors.length === 0, `Console errors: ${consoleErrors.join(' | ')} | URLs: ${failedUrls.join(' | ')}`);
    assert(pageErrors.length === 0, `Page errors: ${pageErrors.join(' | ')}`);
    assert(failedUrls.length === 0, `Failed URLs: ${failedUrls.join(' | ')}`);
    await context.close();

    console.log('ALL PARFAIT-PARADE V2 E2E CHECKS PASSED');
  } finally {
    if (browser) await browser.close();
    preview.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 300));
    if (!preview.killed) preview.kill('SIGKILL');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
