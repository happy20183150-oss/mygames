import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '../..');
const artifactsDir = path.join(__dirname, 'artifacts');
fs.mkdirSync(artifactsDir, { recursive: true });

const PORT = 4185;
const URL = `http://127.0.0.1:${PORT}/`;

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

async function checkCanvasStats(page, selector = '[data-testid="game-canvas"]') {
  return page.evaluate((sel) => {
    const canvas = document.querySelector(sel);
    if (!canvas) return { ok: false, reason: 'missing canvas' };
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 100 || rect.height < 100) {
      return { ok: false, reason: `canvas too small: ${rect.width}x${rect.height}` };
    }
    const off = document.createElement('canvas');
    off.width = 96;
    off.height = 54;
    const ctx = off.getContext('2d');
    ctx.drawImage(canvas, 0, 0, 96, 54);
    const data = ctx.getImageData(0, 0, 96, 54).data;
    const samples = new Set();
    let checksum = 0;
    for (let i = 0; i < data.length; i += 16) {
      samples.add(`${data[i]},${data[i + 1]},${data[i + 2]}`);
      checksum = (checksum + data[i] * 3 + data[i + 1] * 5 + data[i + 2] * 7) >>> 0;
    }
    return {
      ok: samples.size > 15,
      uniqueColors: samples.size,
      checksum,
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

const CHANNEL_KEY = {
  railL: 'KeyS',
  lane0: 'KeyD',
  lane1: 'KeyF',
  lane2: 'KeyJ',
  lane3: 'KeyK',
  railR: 'KeyL',
  slam: 'Space',
};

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
  preview.stdout.on('data', (chunk) => { serverLogs += chunk.toString(); });
  preview.stderr.on('data', (chunk) => { serverLogs += chunk.toString(); });

  let browser;
  const pageErrors = [];
  const consoleErrors = [];

  try {
    await waitForServer(URL);

    browser = await chromium.launch({
      executablePath: resolveExecutablePath(),
      headless: true,
      args: [
        '--use-gl=angle',
        '--use-angle=metal',
        '--enable-webgl',
        '--ignore-gpu-blocklist',
        '--autoplay-policy=no-user-gesture-required',
        '--no-sandbox',
      ],
    });

    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 1,
      acceptDownloads: true,
    });
    const page = await context.newPage();

    page.on('pageerror', (err) => {
      const msg = err.stack || err.message || String(err);
      console.error('[PAGEERROR]', msg);
      pageErrors.push(msg);
    });
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        console.error('[CONSOLE ERROR]', msg.text());
        consoleErrors.push(msg.text());
      }
    });

    await page.goto(URL, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="title-overlay"]', { timeout: 6000 });
    await page.waitForSelector('[data-testid="game-canvas"]', { timeout: 15000 });
    await page.waitForTimeout(1400);

    // 1. Title screen checks
    const backend = await page.evaluate(() => window.__CHRONO_PRISM_DEBUG__.getBackend());
    const titleStats = await checkCanvasStats(page);
    console.log('[title]', { backend, titleStats });
    assert(backend === 'webgl', `Expected WebGL backend, got ${backend}`);
    assert(titleStats.ok, `Title canvas blank or flat: ${JSON.stringify(titleStats)}`);
    await checkNoOverflow(page, 'title');
    await page.screenshot({ path: path.join(artifactsDir, '01-title.png') });

    // 2. Song select — easy (neon-horizon / drift)
    await page.click('[data-testid="title-enter-btn"]');
    await page.waitForSelector('[data-testid="select-overlay"]', { timeout: 10000 });

    const trackIds = [
      'neon-horizon',
      'mirage-arcade',
      'cybernetic-pulse',
      'astral-lattice',
      'quantum-fracture',
      'seraphim-protocol',
      'event-horizon-zero',
    ];
    for (const id of trackIds) {
      await page.waitForSelector(`[data-testid="track-card-${id}"]`, { timeout: 5000 });
    }
    const diffs = ['drift', 'pulse', 'hyper', 'overdrive', 'singularity'];
    for (const d of diffs) {
      await page.waitForSelector(`[data-testid="diff-btn-${d}"]`, { timeout: 5000 });
    }

    await page.click('[data-testid="track-card-neon-horizon"]');
    await page.click('[data-testid="diff-btn-drift"]');
    await page.waitForTimeout(900);
    const driftLevelText = await page.locator('[data-testid="select-level-badge"]').innerText();
    const driftNpsText = await page.locator('[data-testid="select-nps-value"]').innerText();
    console.log('[select drift]', { driftLevelText, driftNpsText });
    await checkNoOverflow(page, 'select-drift');
    await page.screenshot({ path: path.join(artifactsDir, '02-select-drift.png') });

    // 2b. Song select — new track #1 (mirage-arcade / hyper)
    await page.click('[data-testid="track-card-mirage-arcade"]');
    await page.click('[data-testid="diff-btn-hyper"]');
    await page.waitForTimeout(900);
    const mirageLevelText = await page.locator('[data-testid="select-level-badge"]').innerText();
    const mirageNpsText = await page.locator('[data-testid="select-nps-value"]').innerText();
    console.log('[select mirage]', { mirageLevelText, mirageNpsText });
    await checkNoOverflow(page, 'select-mirage');
    await page.screenshot({ path: path.join(artifactsDir, '02b-select-mirage.png') });

    // 3. Song select — ultra-hard (event-horizon-zero / singularity)
    await page.click('[data-testid="track-card-event-horizon-zero"]');
    await page.click('[data-testid="diff-btn-singularity"]');
    await page.waitForTimeout(900);
    const singLevelText = await page.locator('[data-testid="select-level-badge"]').innerText();
    const singNpsText = await page.locator('[data-testid="select-nps-value"]').innerText();
    const driftLv = Number(driftLevelText.replace(/\D+/g, ''));
    const singLv = Number(singLevelText.replace(/\D+/g, ''));
    console.log('[select singularity]', { singLevelText, singNpsText, driftLv, singLv });
    assert(singLv > driftLv, `Expected singularity level (${singLv}) > drift level (${driftLv})`);
    await checkNoOverflow(page, 'select-singularity');
    await page.screenshot({ path: path.join(artifactsDir, '03-select-singularity.png') });

    // 3b. Song select — new track #2 (seraphim-protocol / singularity)
    await page.click('[data-testid="track-card-seraphim-protocol"]');
    await page.click('[data-testid="diff-btn-singularity"]');
    await page.waitForTimeout(900);
    const seraphimLevelText = await page.locator('[data-testid="select-level-badge"]').innerText();
    const seraphimNpsText = await page.locator('[data-testid="select-nps-value"]').innerText();
    console.log('[select seraphim]', { seraphimLevelText, seraphimNpsText });
    await checkNoOverflow(page, 'select-seraphim');
    await page.screenshot({ path: path.join(artifactsDir, '03b-select-seraphim.png') });

    // 4. Settings & Calibration modal
    await page.click('[data-testid="select-settings-btn"]');
    await page.waitForSelector('[data-testid="settings-modal"]', { timeout: 5000 });
    await page.waitForSelector('[data-testid="settings-hispeed"]', { timeout: 5000 });
    await page.waitForSelector('[data-testid="settings-offset"]', { timeout: 5000 });
    await page.waitForSelector('[data-testid="settings-music-vol"]', { timeout: 5000 });
    await page.waitForSelector('[data-testid="settings-hitsound-vol"]', { timeout: 5000 });
    await page.waitForSelector('[data-testid="settings-camerafx-full"]', { timeout: 5000 });
    await page.click('[data-testid="calib-start-btn"]');
    await page.waitForTimeout(350);
    await page.click('[data-testid="calib-tap-btn"]');
    await page.waitForTimeout(600);
    await page.click('[data-testid="calib-tap-btn"]');
    await page.waitForTimeout(250);
    await checkNoOverflow(page, 'settings');
    await page.screenshot({ path: path.join(artifactsDir, '04-settings.png') });
    await page.click('[data-testid="settings-close-btn"]');
    await page.waitForSelector('[data-testid="settings-modal"]', { state: 'detached', timeout: 5000 });

    // 5. Real manual gameplay (neon-horizon / drift)
    await page.click('[data-testid="track-card-neon-horizon"]');
    await page.click('[data-testid="diff-btn-drift"]');
    const autoplayPressed = await page.getAttribute('[data-testid="select-autoplay-toggle"]', 'aria-checked');
    if (autoplayPressed === 'true') {
      await page.click('[data-testid="select-autoplay-toggle"]');
    }
    await page.click('[data-testid="select-launch-btn"]');
    await page.waitForSelector('[data-testid="hud-overlay"]', { timeout: 10000 });
    await page.waitForTimeout(1600);

    const t0 = await page.evaluate(() => window.__CHRONO_PRISM_DEBUG__.getSongTimeSec());
    const c0 = await checkCanvasStats(page);

    // Sample & play real keyboard presses over ~3.5s
    const startLoop = Date.now();
    let presses = 0;
    while (Date.now() - startLoop < 3600) {
      const next = await page.evaluate(() => window.__CHRONO_PRISM_DEBUG__.getNextUpcomingNote());
      if (next && next.headProgress >= 0.85) {
        const key = CHANNEL_KEY[next.channel] || 'KeyD';
        await page.keyboard.down(key);
        await page.waitForTimeout(55);
        await page.keyboard.up(key);
        presses += 1;
      } else {
        await page.waitForTimeout(75);
      }
    }
    const t1 = await page.evaluate(() => window.__CHRONO_PRISM_DEBUG__.getSongTimeSec());
    const c1 = await checkCanvasStats(page);
    const manualScore = await page.evaluate(() => window.__CHRONO_PRISM_DEBUG__.getScore());
    const manualNotes = await page.evaluate(() => window.__CHRONO_PRISM_DEBUG__.getVisibleNoteCount());
    console.log('[gameplay drift]', { t0, t1, presses, manualScore, manualNotes, changed: c0.checksum !== c1.checksum });
    assert(t1 > t0 + 1.0, `Expected songTimeSec to advance: t0=${t0}, t1=${t1}`);
    assert(c0.checksum !== c1.checksum, 'Expected canvas pixels to animate during gameplay');
    await checkNoOverflow(page, 'gameplay-drift');
    await page.screenshot({ path: path.join(artifactsDir, '05-gameplay-drift.png') });

    // Pause & resume verification
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-testid="pause-overlay"]', { timeout: 5000 });
    await page.click('[data-testid="pause-resume-btn"]');
    await page.waitForSelector('[data-testid="pause-overlay"]', { state: 'detached', timeout: 5000 });
    await page.waitForTimeout(250);

    // Quit back to select
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-testid="pause-overlay"]', { timeout: 5000 });
    await page.click('[data-testid="pause-quit-btn"]');
    await page.waitForSelector('[data-testid="select-overlay"]', { timeout: 10000 });

    // 6. New track showcase (seraphim-protocol / singularity autoplay)
    await page.click('[data-testid="track-card-seraphim-protocol"]');
    await page.click('[data-testid="diff-btn-singularity"]');
    const apSeraphim = await page.getAttribute('[data-testid="select-autoplay-toggle"]', 'aria-checked');
    if (apSeraphim !== 'true') {
      await page.click('[data-testid="select-autoplay-toggle"]');
    }
    await page.click('[data-testid="select-launch-btn"]');
    await page.waitForSelector('[data-testid="hud-overlay"]', { timeout: 10000 });
    const seraphimStart = Date.now();
    let seraphimStats = null;
    while (Date.now() - seraphimStart < 18000) {
      seraphimStats = await page.evaluate(() => ({
        t: window.__CHRONO_PRISM_DEBUG__.getSongTimeSec(),
        combo: window.__CHRONO_PRISM_DEBUG__.getCombo(),
        score: window.__CHRONO_PRISM_DEBUG__.getScore(),
        accuracy: window.__CHRONO_PRISM_DEBUG__.getAccuracy(),
        grade: window.__CHRONO_PRISM_DEBUG__.getGrade(),
        visible: window.__CHRONO_PRISM_DEBUG__.getVisibleNoteCount(),
      }));
      if (seraphimStats.t >= 11.5 && seraphimStats.combo >= 15) break;
      await page.waitForTimeout(250);
    }
    console.log('[gameplay seraphim]', seraphimStats);
    assert(seraphimStats && seraphimStats.combo >= 15, `Expected combo >= 15 on Seraphim autoplay, got ${JSON.stringify(seraphimStats)}`);
    assert(seraphimStats.score > 10000, `Expected score > 10000 on Seraphim autoplay, got ${JSON.stringify(seraphimStats)}`);
    await checkNoOverflow(page, 'gameplay-seraphim');
    await page.screenshot({ path: path.join(artifactsDir, '06b-gameplay-seraphim.png') });

    // Quit back to select for boss showcase
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-testid="pause-overlay"]', { timeout: 5000 });
    await page.click('[data-testid="pause-quit-btn"]');
    await page.waitForSelector('[data-testid="select-overlay"]', { timeout: 10000 });

    // 6b. Boss autoplay showcase (event-horizon-zero / singularity)
    await page.click('[data-testid="track-card-event-horizon-zero"]');
    await page.click('[data-testid="diff-btn-singularity"]');
    const ap2 = await page.getAttribute('[data-testid="select-autoplay-toggle"]', 'aria-checked');
    if (ap2 !== 'true') {
      await page.click('[data-testid="select-autoplay-toggle"]');
    }
    await page.click('[data-testid="select-launch-btn"]');
    await page.waitForSelector('[data-testid="hud-overlay"]', { timeout: 10000 });

    // Wait until deep into intense streams/rails/slams
    const waitStart = Date.now();
    let bossStats = null;
    while (Date.now() - waitStart < 18000) {
      bossStats = await page.evaluate(() => ({
        screen: window.__CHRONO_PRISM_DEBUG__.getScreen(),
        track: window.__CHRONO_PRISM_DEBUG__.getSelectedTrackId(),
        diff: window.__CHRONO_PRISM_DEBUG__.getSelectedDifficulty(),
        t: window.__CHRONO_PRISM_DEBUG__.getSongTimeSec(),
        combo: window.__CHRONO_PRISM_DEBUG__.getCombo(),
        score: window.__CHRONO_PRISM_DEBUG__.getScore(),
        accuracy: window.__CHRONO_PRISM_DEBUG__.getAccuracy(),
        grade: window.__CHRONO_PRISM_DEBUG__.getGrade(),
        visible: window.__CHRONO_PRISM_DEBUG__.getVisibleNoteCount(),
      }));
      if (bossStats.t >= 11.5 && bossStats.combo >= 15) break;
      await page.waitForTimeout(250);
    }
    console.log('[gameplay singularity]', bossStats);
    assert(bossStats && bossStats.combo >= 15, `Expected combo >= 15 on Singularity autoplay, got ${JSON.stringify(bossStats)}`);
    assert(bossStats.score > 10000, `Expected score > 10000 on Singularity autoplay, got ${JSON.stringify(bossStats)}`);
    await checkNoOverflow(page, 'gameplay-singularity');
    await page.screenshot({ path: path.join(artifactsDir, '06-gameplay-singularity.png') });

    // 7. Result screen & PNG card export
    await page.evaluate(() => window.__CHRONO_PRISM_DEBUG__.finishCurrentRunForTest());
    await page.waitForSelector('[data-testid="result-overlay"]', { timeout: 5000 });
    await page.waitForTimeout(600);
    const resultGrade = await page.locator('[data-testid="result-grade"]').innerText();
    const resultScore = await page.locator('[data-testid="result-score"]').innerText();
    const resultAcc = await page.locator('[data-testid="result-accuracy"]').innerText();
    console.log('[result]', { resultGrade: resultGrade.trim(), resultScore, resultAcc });
    assert(resultScore.length > 0 && resultAcc.includes('%'), 'Result screen stats missing');
    await checkNoOverflow(page, 'result');

    await page.click('[data-testid="result-export-card-btn"]');
    await page.waitForSelector('[data-testid="result-toast"]', { timeout: 5000 });
    const toastText = await page.locator('[data-testid="result-toast"]').innerText();
    console.log('[export toast]', toastText);
    await page.screenshot({ path: path.join(artifactsDir, '07-result.png') });

    // Assert no JS/console errors across the whole run
    assert(pageErrors.length === 0, `Page errors detected:\n${pageErrors.join('\n')}`);
    assert(consoleErrors.length === 0, `Console errors detected:\n${consoleErrors.join('\n')}`);

    console.log('ALL E2E CHECKS PASSED CLEANLY!');
  } finally {
    if (browser) await browser.close();
    preview.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 300));
    if (!preview.killed) preview.kill('SIGKILL');
    if (serverLogs && pageErrors.length + consoleErrors.length > 0) {
      console.error('Server logs:\n', serverLogs);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
