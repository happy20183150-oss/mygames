import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');
const artifactsDir = path.join(__dirname, 'artifacts');
fs.mkdirSync(artifactsDir, { recursive: true });

const PORT = 4181;
const URL = `http://127.0.0.1:${PORT}/`;
const STORAGE_KEY = 'parfait_parade_save_v1';

function resolveExecutablePath() {
  const chromePath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  if (fs.existsSync(chromePath)) return chromePath;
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

async function checkCanvasNotBlank(page, selector = '[data-testid="game-canvas"]') {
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

async function checkNoOverflow(page, label) {
  const overflow = await page.evaluate(() => ({
    scrollW: document.documentElement.scrollWidth,
    clientW: document.documentElement.clientWidth,
    scrollH: document.documentElement.scrollHeight,
    clientH: document.documentElement.clientHeight,
  }));
  assert(
    overflow.scrollW <= overflow.clientW + 1 && overflow.scrollH <= overflow.clientH + 1,
    `${label} overflow detected: ${JSON.stringify(overflow)}`,
  );
  return overflow;
}

async function dragOnCanvas(page, dx = 90, dy = -60, steps = 10) {
  const box = await page.locator('[data-testid="game-canvas"]').boundingBox();
  assert(box && box.width > 100 && box.height > 100, 'canvas bounding box missing');
  const cx = box.x + box.width * 0.5;
  const cy = box.y + box.height * 0.56;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + dx, cy + dy, { steps });
  await page.waitForTimeout(350);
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
  const errors = [];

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

    // ---- 1. Mobile 390x844 ----
    const mobileCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      hasTouch: true,
      isMobile: true,
    });
    const page = await mobileCtx.newPage();
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`mobile console.error: ${msg.text()}`);
    });
    page.on('response', (res) => {
      if (res.status() >= 400) errors.push(`mobile HTTP ${res.status()}: ${res.url()}`);
    });
    page.on('pageerror', (err) => {
      errors.push(`mobile pageerror: ${err.message}`);
    });

    await page.goto(URL, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="title-screen"]', { state: 'visible' });
    await page.waitForTimeout(600);
    await checkNoOverflow(page, 'mobile-title');
    const titleCanvas = await checkCanvasNotBlank(page);
    assert(titleCanvas.ok, `title canvas blank: ${JSON.stringify(titleCanvas)}`);
    await page.screenshot({ path: path.join(artifactsDir, '01-title-mobile.png') });
    console.log('✓ 01-title-mobile.png', titleCanvas);

    // Atelier purchase & persistence across reload
    await page.getByTestId('open-atelier').click();
    await page.getByTestId('buy-sweet_power').waitFor({ state: 'visible' });
    await page.getByTestId('buy-sweet_power').click();
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(artifactsDir, '02-atelier-mobile.png') });
    console.log('✓ 02-atelier-mobile.png');

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="title-screen"]', { state: 'visible' });
    const persisted = await page.evaluate((key) => {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    }, STORAGE_KEY);
    assert(persisted, 'save data missing from localStorage after reload');
    assert(persisted.atelierLevels?.sweet_power === 1, `expected sweet_power=1, got ${JSON.stringify(persisted.atelierLevels)}`);
    assert(persisted.coins === 25, `expected coins=25, got ${persisted.coins}`);
    console.log('✓ persistence verified:', { sweet_power: persisted.atelierLevels.sweet_power, coins: persisted.coins });

    // Encyclopedia & Missions smoke check
    await page.getByTestId('open-encyclopedia').click();
    await page.getByRole('dialog').waitFor({ state: 'visible' });
    await page.waitForTimeout(200);
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'hidden' });

    await page.getByTestId('open-missions').click();
    await page.getByRole('dialog').waitFor({ state: 'visible' });
    await page.waitForTimeout(200);
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    console.log('✓ encyclopedia & missions sheets opened and closed');

    // Start gameplay & move + dash
    await page.getByTestId('start-button').click();
    await page.getByTestId('hud').waitFor({ state: 'visible' });
    const p0 = await page.evaluate(() => {
      const s = window.__PARFAIT_DEBUG__.getSnapshot();
      return { x: s.player.x, y: s.player.y, phase: s.phase };
    });
    assert(p0.phase === 'playing', `expected playing phase, got ${p0.phase}`);

    await dragOnCanvas(page, 95, -75, 10);
    await page.getByTestId('dash-button').click();
    await page.waitForTimeout(1000);

    const p1 = await page.evaluate(() => {
      const s = window.__PARFAIT_DEBUG__.getSnapshot();
      return {
        x: s.player.x,
        y: s.player.y,
        elapsed: s.elapsedSec,
        enemies: s.enemies.length,
        phase: s.phase,
      };
    });
    const dist = Math.hypot(p1.x - p0.x, p1.y - p0.y);
    assert(dist > 20, `expected player movement > 20px, got ${dist.toFixed(1)} (${JSON.stringify({ p0, p1 })})`);
    const playCanvas = await checkCanvasNotBlank(page);
    assert(playCanvas.ok, `gameplay canvas blank: ${JSON.stringify(playCanvas)}`);
    await page.screenshot({ path: path.join(artifactsDir, '03-gameplay-mobile.png') });
    console.log('✓ 03-gameplay-mobile.png', { dist: Math.round(dist), enemies: p1.enemies });

    // Level-Up Draft modal
    await page.evaluate(() => window.__PARFAIT_DEBUG__.trigger('levelup'));
    await page.getByTestId('levelup-modal').waitFor({ state: 'visible' });
    await page.waitForTimeout(520); // past 0.42s accidental-tap guard
    await page.screenshot({ path: path.join(artifactsDir, '04-levelup-mobile.png') });
    await page.getByTestId('draft-card-0').click();
    await page.getByTestId('levelup-modal').waitFor({ state: 'hidden' });
    const afterDraft = await page.evaluate(() => window.__PARFAIT_DEBUG__.getSnapshot().phase);
    assert(afterDraft === 'playing', `expected playing after draft pick, got ${afterDraft}`);
    console.log('✓ 04-levelup-mobile.png');

    // Mid-Boss + Fever + Boss Guard Break
    await page.evaluate(() => {
      window.__PARFAIT_DEBUG__.trigger('midboss');
      window.__PARFAIT_DEBUG__.trigger('fever');
      window.__PARFAIT_DEBUG__.trigger('boss_break');
    });
    await page.getByTestId('boss-hud').waitFor({ state: 'visible' });
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(artifactsDir, '05-boss-fever-mobile.png') });
    console.log('✓ 05-boss-fever-mobile.png');

    // 5-Slot Jackpot Chest Roulette
    await page.evaluate(() => window.__PARFAIT_DEBUG__.trigger('chest5'));
    await page.getByTestId('chest-modal').waitFor({ state: 'visible' });
    // Tap modal scrim to lock all reels immediately if still spinning, wait for confirm enabled
    await page.waitForTimeout(250);
    await page.getByTestId('chest-modal').click({ position: { x: 20, y: 20 } });
    await page.waitForFunction(() => {
      const btn = document.querySelector('[data-testid="chest-confirm"]');
      return btn && !btn.disabled;
    }, { timeout: 4000 });
    await page.waitForTimeout(350);
    await page.screenshot({ path: path.join(artifactsDir, '06-chest-jackpot-mobile.png') });
    await page.getByTestId('chest-confirm').click();
    await page.getByTestId('chest-modal').waitFor({ state: 'hidden' });
    console.log('✓ 06-chest-jackpot-mobile.png');

    // Victory result modal
    await page.evaluate(() => window.__PARFAIT_DEBUG__.trigger('victory'));
    await page.getByTestId('result-modal').waitFor({ state: 'visible' });
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(artifactsDir, '07-victory-mobile.png') });
    console.log('✓ 07-victory-mobile.png');

    // Endless -> Pause -> Quit Confirmation -> Title
    await page.getByTestId('endless-button').click();
    await page.getByTestId('hud').waitFor({ state: 'visible' });
    await page.getByTestId('pause-button').click();
    await page.getByTestId('pause-modal').waitFor({ state: 'visible' });
    await page.getByTestId('quit-button').click();
    await page.getByTestId('confirm-title').waitFor({ state: 'visible' });
    await page.getByTestId('confirm-title').click();
    await page.getByTestId('title-screen').waitFor({ state: 'visible' });
    console.log('✓ endless -> pause -> quit confirmation -> title verified');

    await checkNoOverflow(page, 'mobile-final');
    await mobileCtx.close();

    // ---- 2. Desktop 1280x800 ----
    const desktopCtx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 2,
    });
    const dPage = await desktopCtx.newPage();
    dPage.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`desktop console.error: ${msg.text()}`);
    });
    dPage.on('pageerror', (err) => {
      errors.push(`desktop pageerror: ${err.message}`);
    });

    await dPage.goto(URL, { waitUntil: 'domcontentloaded' });
    await dPage.waitForSelector('[data-testid="title-screen"]', { state: 'visible' });
    await dPage.getByTestId('start-button').click();
    await dPage.getByTestId('hud').waitFor({ state: 'visible' });
    await dragOnCanvas(dPage, 65, -45, 8);
    await dPage.evaluate(() => window.__PARFAIT_DEBUG__.trigger('midboss'));
    await dPage.waitForTimeout(550);
    await checkNoOverflow(dPage, 'desktop-gameplay');
    const deskCanvas = await checkCanvasNotBlank(dPage);
    assert(deskCanvas.ok, `desktop canvas blank: ${JSON.stringify(deskCanvas)}`);
    await dPage.screenshot({ path: path.join(artifactsDir, '08-desktop-gameplay.png') });
    console.log('✓ 08-desktop-gameplay.png', deskCanvas);

    await desktopCtx.close();

    assert(errors.length === 0, `Errors captured:\n${errors.join('\n')}`);
    console.log('\nALL E2E CHECKS PASSED WITH 0 ERRORS!');
  } catch (err) {
    console.error('\nE2E FAILED:', err);
    if (serverLogs) {
      console.error('Server logs:\n', serverLogs);
    }
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
    preview.kill('SIGTERM');
  }
}

main();
