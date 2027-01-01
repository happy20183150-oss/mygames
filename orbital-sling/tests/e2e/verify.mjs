import fs from 'node:fs';
import os from 'node:os';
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

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

function findChromeExecutable() {
  const macChrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  if (fs.existsSync(macChrome)) return macChrome;

  const pwDir = path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright');
  if (fs.existsSync(pwDir)) {
    for (const entry of fs.readdirSync(pwDir)) {
      if (!entry.startsWith('chromium')) continue;
      const candidates = [
        path.join(pwDir, entry, 'chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'),
        path.join(pwDir, entry, 'chrome-mac', 'Chromium.app', 'Contents', 'MacOS', 'Chromium'),
        path.join(pwDir, entry, 'chrome-mac-arm64', 'Chromium.app', 'Contents', 'MacOS', 'Chromium'),
      ];
      for (const c of candidates) {
        if (fs.existsSync(c)) return c;
      }
    }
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

function isFontUrl(url) {
  return url.includes('fonts.googleapis.com') || url.includes('fonts.gstatic.com');
}

function attachMonitors(page, bucket) {
  page.on('pageerror', (err) => {
    bucket.pageErrors.push(err.stack || err.message || String(err));
  });
  page.on('response', (res) => {
    const status = res.status();
    const url = res.url();
    if (status >= 400 && url.startsWith(URL)) {
      bucket.localHttpErrors.push(`${status} ${url}`);
    }
  });
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    const loc = msg.location()?.url || '';
    if (isFontUrl(loc) || isFontUrl(text)) return;
    if (text.includes('Failed to load resource') && loc && !loc.startsWith(URL)) return;
    bucket.consoleErrors.push(loc ? `${text} (${loc})` : text);
  });
}

async function waitRaf(page, ms = 350) {
  await page.evaluate(async (waitMs) => {
    await new Promise((r) => setTimeout(r, waitMs));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  }, ms);
}

async function checkCanvasNonBlank(page, selector) {
  return page.evaluate((sel) => {
    const canvas = document.querySelector(sel);
    if (!canvas) return { ok: false, reason: `missing canvas ${sel}` };
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 40 || rect.height < 40) {
      return { ok: false, reason: `canvas too small: ${rect.width}x${rect.height}` };
    }
    const off = document.createElement('canvas');
    off.width = 96;
    off.height = 96;
    const ctx = off.getContext('2d');
    ctx.drawImage(canvas, 0, 0, 96, 96);
    const data = ctx.getImageData(0, 0, 96, 96).data;
    const colors = new Set();
    let nonEmptyAlpha = 0;
    for (let i = 0; i < data.length; i += 16) {
      if (data[i + 3] > 0) nonEmptyAlpha++;
      colors.add(`${data[i] >> 3},${data[i + 1] >> 3},${data[i + 2] >> 3}`);
    }
    return {
      ok: nonEmptyAlpha > 20 && colors.size > 8,
      nonEmptyAlpha,
      uniqueBuckets: colors.size,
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

async function runManualTouchLoop(page, durationMs = 7000) {
  return page.evaluate(async (runMs) => {
    const layer = document.querySelector('[data-testid="gameplay-touch-layer"]');
    if (!layer) throw new Error('missing gameplay-touch-layer');
    const rect = layer.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.72;

    const fire = (type, pointerId, x = cx, y = cy) => {
      const target = type === 'pointerdown' ? layer : window;
      target.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerId,
          pointerType: 'touch',
          isPrimary: pointerId === 11,
          button: 0,
          buttons: type === 'pointerup' ? 0 : 1,
          clientX: x,
          clientY: y,
        }),
      );
    };

    const heldTethers = new Map();
    const pressedNotes = new Set();
    const startWall = performance.now();
    let capturedDuringHold = false;

    while (performance.now() - startWall < runMs) {
      const dbg = window.__ORBITA_DEBUG__;
      if (!dbg || dbg.getScreen() !== 'playing') break;
      const t = dbg.getSongTimeSec();

      // Release held tethers on exit beat
      for (const [noteId, info] of Array.from(heldTethers.entries())) {
        if (t >= info.endTimeSec - 0.022) {
          fire('pointerup', info.pointerId);
          heldTethers.delete(noteId);
        }
      }

      const orbit = dbg.getActiveOrbitNote();
      if (orbit && orbit.activeHold && !capturedDuringHold) {
        capturedDuringHold = true;
      }

      const next = dbg.getNextUpcomingNote();
      if (next && !pressedNotes.has(next.id)) {
        const dt = next.timeSec - t;
        if (dt <= 0.024 && dt >= -0.09) {
          pressedNotes.add(next.id);
          if (next.kind === 'tether') {
            fire('pointerdown', 11);
            heldTethers.set(next.id, { pointerId: 11, endTimeSec: next.endTimeSec });
          } else if (next.kind === 'pulse') {
            fire('pointerdown', 12);
            await new Promise((r) => setTimeout(r, 25));
            fire('pointerup', 12);
          } else if (next.kind === 'binary') {
            fire('pointerdown', 13, cx - 40, cy);
            fire('pointerdown', 14, cx + 40, cy);
            await new Promise((r) => setTimeout(r, 25));
            fire('pointerup', 13, cx - 40, cy);
            fire('pointerup', 14, cx + 40, cy);
          }
        }
      }

      await new Promise((r) => setTimeout(r, 12));
    }

    for (const [, info] of heldTethers) {
      fire('pointerup', info.pointerId);
    }

    const dbg = window.__ORBITA_DEBUG__;
    return {
      screen: dbg?.getScreen(),
      songTimeSec: dbg?.getSongTimeSec(),
      score: dbg?.getScore(),
      combo: dbg?.getCombo(),
      accuracy: dbg?.getAccuracy(),
      counts: dbg?.getCounts(),
      pressedCount: pressedNotes.size,
      capturedDuringHold,
    };
  }, durationMs);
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
  preview.stdout.on('data', (chunk) => { serverLogs += chunk.toString(); });
  preview.stderr.on('data', (chunk) => { serverLogs += chunk.toString(); });

  const errors = { pageErrors: [], localHttpErrors: [], consoleErrors: [] };
  let browser;

  try {
    await waitForServer(URL);
    const executablePath = findChromeExecutable();
    console.log(`[e2e] Launching browser: ${executablePath || 'playwright chromium'}`);
    browser = await chromium.launch({
      executablePath,
      headless: true,
      args: [
        '--autoplay-policy=no-user-gesture-required',
        '--no-sandbox',
      ],
    });

    // ===================== MOBILE PORTRAIT (390x844) =====================
    console.log('[e2e] Mobile portrait 390x844...');
    const mobileCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      hasTouch: true,
      isMobile: true,
    });
    const mPage = await mobileCtx.newPage();
    attachMonitors(mPage, errors);

    await mPage.goto(URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await mPage.waitForSelector('[data-testid="title-screen"]', { timeout: 10000 });
    await waitRaf(mPage, 900);

    const titleCanvas = await checkCanvasNonBlank(mPage, '.stage-host canvas');
    assert(titleCanvas.ok, `Mobile title canvas blank: ${JSON.stringify(titleCanvas)}`);
    await checkNoOverflow(mPage, 'mobile-title');
    await mPage.screenshot({ path: path.join(artifactsDir, '01-mobile-title.png') });
    console.log('[e2e] 01-mobile-title.png ok', titleCanvas);

    // Song Select
    await mPage.click('[data-testid="title-play-btn"]');
    await mPage.waitForSelector('[data-testid="select-screen"]', { timeout: 5000 });
    await waitRaf(mPage, 500);
    await checkNoOverflow(mPage, 'mobile-select');

    const previewCanvas = await checkCanvasNonBlank(
      mPage,
      '[data-testid="track-card-velvet-apogee"] canvas',
    );
    assert(previewCanvas.ok, `Track preview canvas blank: ${JSON.stringify(previewCanvas)}`);

    // Switch difficulty and track to confirm interactivity
    await mPage.click('[data-testid="difficulty-tab-groove"]');
    await waitRaf(mPage, 250);
    await mPage.click('[data-testid="track-card-solar-slingshot"]');
    await waitRaf(mPage, 350);
    await mPage.click('[data-testid="track-card-velvet-apogee"]');
    await mPage.click('[data-testid="difficulty-tab-drift"]');
    await waitRaf(mPage, 350);
    await mPage.screenshot({ path: path.join(artifactsDir, '02-mobile-select.png') });
    console.log('[e2e] 02-mobile-select.png ok', previewCanvas);

    // How-To-Play Sheet
    await mPage.click('[data-testid="select-howto-btn"]');
    await mPage.waitForSelector('[data-testid="howto-sheet"]', { timeout: 5000 });
    await waitRaf(mPage, 300);
    await mPage.screenshot({ path: path.join(artifactsDir, '03-mobile-howto.png') });
    await mPage.click('[data-testid="howto-close-btn"]');
    await mPage.waitForSelector('[data-testid="howto-sheet"]', { state: 'detached', timeout: 5000 });
    console.log('[e2e] 03-mobile-howto.png ok');

    // Settings Sheet
    await mPage.click('[data-testid="select-settings-btn"]');
    await mPage.waitForSelector('[data-testid="settings-sheet"]', { timeout: 5000 });
    await waitRaf(mPage, 300);
    await mPage.screenshot({ path: path.join(artifactsDir, '04-mobile-settings.png') });
    await mPage.click('[data-testid="settings-close-btn"]');
    await mPage.waitForSelector('[data-testid="settings-sheet"]', { state: 'detached', timeout: 5000 });
    console.log('[e2e] 04-mobile-settings.png ok');

    // Ensure Autoplay is OFF before manual touch play
    const autoPressed = await mPage.getAttribute('[data-testid="select-autoplay-toggle"]', 'aria-pressed');
    if (autoPressed === 'true') {
      await mPage.click('[data-testid="select-autoplay-toggle"]');
    }

    // Launch manual play: velvet-apogee / drift
    await mPage.click('[data-testid="select-launch-btn"]');
    await mPage.waitForSelector('[data-testid="gameplay-touch-layer"]', { timeout: 5000 });
    await waitRaf(mPage, 100);

    // Run manual loop ~4.2s, screenshot mid-play, then continue ~3s more
    const part1 = await runManualTouchLoop(mPage, 4600);
    await mPage.screenshot({ path: path.join(artifactsDir, '05-mobile-gameplay-manual.png') });
    const part2 = await runManualTouchLoop(mPage, 3000);
    console.log('[e2e] Manual play stats:', { part1, part2 });

    const hits =
      (part2.counts?.prism || 0) +
      (part2.counts?.perfect || 0) +
      (part2.counts?.great || 0);
    assert(part2.score > 0, `Expected manual play score > 0, got ${part2.score}`);
    assert(hits >= 2, `Expected >= 2 manual hits, got ${JSON.stringify(part2.counts)}`);

    // Pause -> Select
    await mPage.click('[data-testid="hud-pause-btn"]');
    await mPage.waitForSelector('[data-testid="pause-overlay"]', { timeout: 5000 });
    await mPage.click('[data-testid="pause-select-btn"]');
    await mPage.waitForSelector('[data-testid="select-screen"]', { timeout: 5000 });
    await waitRaf(mPage, 250);

    // Autoplay Singularity: singularity-halo / singularity
    await mPage.click('[data-testid="track-card-singularity-halo"]');
    await mPage.click('[data-testid="difficulty-tab-singularity"]');
    const autoNow = await mPage.getAttribute('[data-testid="select-autoplay-toggle"]', 'aria-pressed');
    if (autoNow !== 'true') {
      await mPage.click('[data-testid="select-autoplay-toggle"]');
    }
    await waitRaf(mPage, 200);
    await mPage.click('[data-testid="select-launch-btn"]');
    await mPage.waitForSelector('[data-testid="gameplay-touch-layer"]', { timeout: 5000 });
    await mPage.waitForTimeout(4800);

    const autoStats = await mPage.evaluate(() => {
      const dbg = window.__ORBITA_DEBUG__;
      return {
        screen: dbg.getScreen(),
        songTimeSec: dbg.getSongTimeSec(),
        score: dbg.getScore(),
        combo: dbg.getCombo(),
        accuracy: dbg.getAccuracy(),
        counts: dbg.getCounts(),
      };
    });
    console.log('[e2e] Autoplay singularity stats:', autoStats);
    assert(autoStats.score > 0, `Expected autoplay score > 0, got ${autoStats.score}`);
    assert(autoStats.combo >= 3, `Expected autoplay combo >= 3, got ${autoStats.combo}`);
    await mPage.screenshot({ path: path.join(artifactsDir, '06-mobile-singularity-auto.png') });

    // Finish run -> Result screen & constellation canvas
    await mPage.evaluate(() => window.__ORBITA_DEBUG__.finishCurrentRunForTest());
    await mPage.waitForSelector('[data-testid="result-screen"]', { timeout: 5000 });
    await waitRaf(mPage, 500);

    const resultCanvas = await checkCanvasNonBlank(mPage, '[data-testid="result-constellation-canvas"]');
    assert(resultCanvas.ok, `Result constellation canvas blank: ${JSON.stringify(resultCanvas)}`);
    const resultGrade = await mPage.textContent('[data-testid="result-grade"]');
    const resultScore = await mPage.textContent('[data-testid="result-score"]');
    assert(resultGrade && resultGrade.trim().length > 0, 'Result grade empty');
    assert(resultScore && resultScore.trim().length > 0, 'Result score empty');
    await mPage.screenshot({ path: path.join(artifactsDir, '07-mobile-result.png') });
    console.log('[e2e] 07-mobile-result.png ok', { resultGrade, resultScore, resultCanvas });

    await mobileCtx.close();

    // ===================== DESKTOP LANDSCAPE (1280x800) =====================
    console.log('[e2e] Desktop landscape 1280x800...');
    const deskCtx = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 1,
    });
    const dPage = await deskCtx.newPage();
    attachMonitors(dPage, errors);

    await dPage.goto(URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await dPage.waitForSelector('[data-testid="title-screen"]', { timeout: 10000 });
    await waitRaf(dPage, 900);
    await checkNoOverflow(dPage, 'desktop-title');
    await dPage.screenshot({ path: path.join(artifactsDir, '08-desktop-title.png') });
    console.log('[e2e] 08-desktop-title.png ok');

    await dPage.click('[data-testid="title-play-btn"]');
    await dPage.waitForSelector('[data-testid="select-screen"]', { timeout: 5000 });
    await dPage.click('[data-testid="difficulty-tab-overdrive"]');
    await dPage.click('[data-testid="select-autoplay-toggle"]');
    await dPage.click('[data-testid="select-launch-btn"]');
    await dPage.waitForSelector('[data-testid="gameplay-touch-layer"]', { timeout: 5000 });
    await dPage.waitForTimeout(4200);
    await checkNoOverflow(dPage, 'desktop-gameplay');
    await dPage.screenshot({ path: path.join(artifactsDir, '09-desktop-gameplay.png') });
    console.log('[e2e] 09-desktop-gameplay.png ok');

    await deskCtx.close();

    assert(errors.pageErrors.length === 0, `Page errors: ${errors.pageErrors.join('\n')}`);
    assert(errors.localHttpErrors.length === 0, `Local HTTP errors: ${errors.localHttpErrors.join('\n')}`);
    assert(errors.consoleErrors.length === 0, `Console errors: ${errors.consoleErrors.join('\n')}`);
    console.log('[e2e] ALL CHECKS PASSED (0 errors)!');
  } finally {
    await browser?.close();
    preview.kill('SIGTERM');
    if (errors.pageErrors.length || errors.localHttpErrors.length || errors.consoleErrors.length) {
      console.error('[e2e] Errors captured:', errors);
    }
    if (serverLogs && process.env.DEBUG_SERVER) {
      console.error('[e2e] Server logs:\n', serverLogs);
    }
  }
}

main().catch((err) => {
  console.error('[e2e] FAILED:', err);
  process.exit(1);
});
