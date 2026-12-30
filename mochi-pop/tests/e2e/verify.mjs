import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');
const artifactsDir = path.join(__dirname, 'artifacts');
fs.mkdirSync(artifactsDir, { recursive: true });

const PORT = 4179;
const URL = `http://127.0.0.1:${PORT}/`;
const STORAGE_KEY = 'mochi_fuwa_paradise_v1';

function resolveExecutablePath() {
  const chromePath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  if (fs.existsSync(chromePath)) {
    return chromePath;
  }
  return undefined;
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
    const canvas = document.querySelector(sel);
    if (!canvas) return { ok: false, reason: 'missing canvas' };
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 100 || rect.height < 100) {
      return { ok: false, reason: `canvas too small: ${rect.width}x${rect.height}` };
    }
    const off = document.createElement('canvas');
    off.width = 64;
    off.height = 64;
    const ctx = off.getContext('2d');
    ctx.drawImage(canvas, 0, 0, 64, 64);
    const data = ctx.getImageData(0, 0, 64, 64).data;
    const samples = new Set();
    for (let i = 0; i < data.length; i += 16) {
      samples.add(`${data[i]},${data[i + 1]},${data[i + 2]},${data[i + 3]}`);
    }
    return {
      ok: samples.size > 10,
      uniqueColors: samples.size,
      width: Math.round(rect.width),
      height: Math.round(rect.height),
    };
  }, selector);
}

async function dragDropOnCanvas(page, box, startRatioX, endRatioX, yRatio = 0.25) {
  const y = box.y + box.height * yRatio;
  const x0 = box.x + box.width * startRatioX;
  const x1 = box.x + box.width * endRatioX;
  await page.mouse.move(x0, y);
  await page.mouse.down();
  await page.mouse.move(x1, y, { steps: 6 });
  await page.mouse.up();
}

async function main() {
  const preview = spawn(
    'npx',
    ['vite', 'preview', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'],
    {
      cwd: rootDir,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: process.env,
    },
  );

  let serverLogs = '';
  preview.stdout.on('data', (chunk) => {
    serverLogs += chunk.toString();
  });
  preview.stderr.on('data', (chunk) => {
    serverLogs += chunk.toString();
  });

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

    // ---- Mobile 390x844 ----
    const mobileCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      hasTouch: true,
      isMobile: true,
    });
    const page = await mobileCtx.newPage();
    const consoleErrors = [];
    const failedUrls = [];
    const pageErrors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('response', (res) => {
      if (res.status() >= 400) failedUrls.push(`${res.status()} ${res.url()}`);
    });
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto(URL, { waitUntil: 'networkidle' });
    await page.waitForTimeout(700);

    const overflowMobile = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      scrollHeight: document.documentElement.scrollHeight,
      innerHeight: window.innerHeight,
    }));
    console.log('Mobile viewport metrics:', overflowMobile);
    assert(
      overflowMobile.scrollWidth <= overflowMobile.innerWidth,
      `Horizontal overflow on mobile: ${overflowMobile.scrollWidth} > ${overflowMobile.innerWidth}`,
    );

    await page.screenshot({ path: path.join(artifactsDir, '01-title-mobile.png') });

    // Open Mochi Zukan
    await page.getByRole('button', { name: /もち図鑑/ }).click();
    await page.waitForTimeout(450);
    const zukanCanvases = await page.locator('canvas').count();
    console.log('Zukan canvases count:', zukanCanvases);
    assert(zukanCanvases >= 2, 'Expected critter icon canvases in Zukan modal');
    await page.screenshot({ path: path.join(artifactsDir, '04-zukan.png') });
    await page.getByRole('button', { name: /とじる/ }).click();
    await page.waitForTimeout(250);

    // Open Gacha & Dress-up, roll once with welcome 30 stars
    await page.getByRole('button', { name: /ガチャ/ }).click();
    await page.waitForTimeout(350);
    const rollBtn = page.getByRole('button', { name: /まわす|ガチャをひく|30/ }).first();
    await rollBtn.click();
    await page.waitForTimeout(2800);
    await page.screenshot({ path: path.join(artifactsDir, '05-gacha.png') });

    const profileAfterGacha = await page.evaluate((key) => {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    }, STORAGE_KEY);
    console.log('Profile after gacha:', profileAfterGacha);
    assert(profileAfterGacha !== null, 'Expected persisted profile after gacha');
    assert(
      profileAfterGacha.starCandies < 30 ||
        profileAfterGacha.unlockedThemes.length > 1 ||
        profileAfterGacha.unlockedHats.length > 1,
      'Expected gacha roll to consume stars and unlock an item',
    );
    await page.getByRole('button', { name: /とじる/ }).click();
    await page.waitForTimeout(250);

    // Start gameplay
    await page.getByRole('button', { name: /あそぶ！/ }).click();
    await page.waitForTimeout(500);
    const canvasCheck = await checkCanvasNotBlank(page, 'canvas.jar');
    console.log('Gameplay canvas check:', canvasCheck);
    assert(canvasCheck.ok, `Gameplay canvas invalid: ${JSON.stringify(canvasCheck)}`);
    await page.screenshot({ path: path.join(artifactsDir, '02-gameplay-start.png') });

    const jarBox = await page.locator('canvas.jar').boundingBox();
    assert(jarBox && jarBox.width > 200 && jarBox.height > 200, 'Invalid jar bounding box');

    // Drop 14 critters across center and sides to induce physics bounces & merges
    const drops = [
      [0.5, 0.5],
      [0.5, 0.52],
      [0.45, 0.48],
      [0.3, 0.32],
      [0.7, 0.68],
      [0.5, 0.5],
      [0.35, 0.38],
      [0.65, 0.62],
      [0.45, 0.45],
      [0.55, 0.55],
      [0.25, 0.28],
      [0.75, 0.72],
      [0.5, 0.46],
      [0.4, 0.54],
    ];
    for (const [s, e] of drops) {
      await dragDropOnCanvas(page, jarBox, s, e, 0.25);
      await page.waitForTimeout(480);
    }

    // Trigger Puni Shake skill
    const shakeBtn = page.getByRole('button', { name: /ぷるシェイク/ });
    await shakeBtn.click();
    await page.waitForTimeout(650);
    await page.screenshot({ path: path.join(artifactsDir, '03-gameplay-active.png') });

    // Confirm localStorage persistence across reload
    const beforeReloadRaw = await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY);
    assert(beforeReloadRaw, 'localStorage profile missing before reload');
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForTimeout(400);
    const afterReloadRaw = await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY);
    assert(afterReloadRaw, 'localStorage profile missing after reload');
    const beforeParsed = JSON.parse(beforeReloadRaw);
    const afterParsed = JSON.parse(afterReloadRaw);
    assert(
      afterParsed.unlockedThemes.length === beforeParsed.unlockedThemes.length &&
        afterParsed.unlockedHats.length === beforeParsed.unlockedHats.length,
      'Unlocked items did not persist across reload',
    );

    assert(
      consoleErrors.length === 0,
      `Mobile console errors: ${consoleErrors.join(' | ')} | URLs: ${failedUrls.join(' | ')}`,
    );
    assert(pageErrors.length === 0, `Mobile page errors: ${pageErrors.join(' | ')}`);
    await mobileCtx.close();

    // ---- Desktop 1280x800 ----
    const desktopCtx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 2,
    });
    const dPage = await desktopCtx.newPage();
    const dConsoleErrors = [];
    const dPageErrors = [];
    dPage.on('console', (msg) => {
      if (msg.type() === 'error') dConsoleErrors.push(msg.text());
    });
    dPage.on('pageerror', (err) => dPageErrors.push(err.message));

    await dPage.goto(URL, { waitUntil: 'networkidle' });
    await dPage.waitForTimeout(400);
    await dPage.getByRole('button', { name: /あそぶ！/ }).click();
    await dPage.waitForTimeout(450);
    const dBox = await dPage.locator('canvas.jar').boundingBox();
    assert(dBox, 'Desktop jar canvas missing');
    for (const [s, e] of [
      [0.5, 0.45],
      [0.45, 0.55],
      [0.35, 0.35],
      [0.65, 0.65],
      [0.5, 0.5],
      [0.4, 0.42],
    ]) {
      await dragDropOnCanvas(dPage, dBox, s, e, 0.25);
      await dPage.waitForTimeout(480);
    }
    await dPage.waitForTimeout(350);
    await dPage.screenshot({ path: path.join(artifactsDir, '06-desktop.png') });

    assert(dConsoleErrors.length === 0, `Desktop console errors: ${dConsoleErrors.join(' | ')}`);
    assert(dPageErrors.length === 0, `Desktop page errors: ${dPageErrors.join(' | ')}`);
    await desktopCtx.close();

    console.log('ALL E2E CHECKS PASSED');
  } finally {
    if (browser) await browser.close();
    preview.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 300));
    if (!preview.killed) preview.kill('SIGKILL');
    if (serverLogs && serverLogs.includes('error')) {
      console.log('Preview logs:', serverLogs);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
