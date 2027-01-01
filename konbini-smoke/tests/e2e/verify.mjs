import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const gameRoot = path.resolve(__dirname, '../..');
const distDir = path.join(gameRoot, 'dist');
const screenshotDir =
  '/Users/hirosetakuto/.t3/userdata/providers/antigravity/ac0a3dfd6dddb20962cecff6ee5fe65e19d3923be20e52c5ab52ff877f7e4c32/antigravity-acp/brain/8adcbfc5-ecc4-4c8c-a0b3-d8e5bbc02173/scratch/screenshots';
const PORT = 4179;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
};

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

function loadPlaywright() {
  const require = createRequire(import.meta.url);
  return require(path.join(gameRoot, 'node_modules', 'playwright-core'));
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

function startStaticServer(root, port) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const reqPath = (req.url || '/').split('?')[0];
      const rel = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
      const full = path.resolve(root, rel);
      if (!full.startsWith(root + path.sep) && full !== root) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      if (!fs.existsSync(full) || fs.statSync(full).isDirectory()) {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }
      const ext = path.extname(full).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      fs.createReadStream(full).pipe(res);
    });
    server.on('error', reject);
    server.listen(port, '127.0.0.1', () => {
      resolve({
        url: `http://127.0.0.1:${port}/`,
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

function isExternalFontUrl(url) {
  return url.includes('fonts.googleapis.com') || url.includes('fonts.gstatic.com');
}

function attachMonitors(page, bucket, baseUrl) {
  const onPageError = (err) => bucket.pageErrors.push(err.stack || err.message || String(err));
  const onResponse = (res) => {
    const status = res.status();
    const url = res.url();
    if (status >= 400) {
      if (url.startsWith(baseUrl)) {
        bucket.localHttpErrors.push(`${status} ${url}`);
      } else if (!isExternalFontUrl(url)) {
        console.warn(`[e2e] (warn) external HTTP ${status}: ${url}`);
      }
    }
  };
  const onConsole = (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    const loc = msg.location()?.url || '';
    if (isExternalFontUrl(loc) || text.includes('fonts.googleapis.com') || text.includes('fonts.gstatic.com')) {
      return;
    }
    if (text.includes('Failed to load resource') && loc && !loc.startsWith(baseUrl)) {
      return;
    }
    bucket.consoleErrors.push(loc ? `${text} (${loc})` : text);
  };
  page.on('pageerror', onPageError);
  page.on('response', onResponse);
  page.on('console', onConsole);
  return () => {
    page.off('pageerror', onPageError);
    page.off('response', onResponse);
    page.off('console', onConsole);
  };
}

function assertCleanBucket(bucket, label) {
  assert(bucket.pageErrors.length === 0, `${label} pageErrors: ${bucket.pageErrors.join(' | ')}`);
  assert(bucket.localHttpErrors.length === 0, `${label} localHttpErrors: ${bucket.localHttpErrors.join(' | ')}`);
  assert(bucket.consoleErrors.length === 0, `${label} consoleErrors: ${bucket.consoleErrors.join(' | ')}`);
}

async function waitForCanvasRendered(page) {
  await page.evaluate(async () => {
    if (document.fonts?.ready) {
      await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 2000))]).catch(() => {});
    }
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
  await page.waitForTimeout(350);
  const stats = await page.evaluate(() => {
    const canvas = document.querySelector('canvas');
    if (!canvas || canvas.width < 10 || canvas.height < 10) return { ok: false, reason: 'no/tiny canvas' };
    const ctx = canvas.getContext('2d');
    if (!ctx) return { ok: false, reason: 'no 2d context' };
    const data = ctx.getImageData(0, 0, Math.min(canvas.width, 400), Math.min(canvas.height, 300)).data;
    const colors = new Set();
    for (let i = 0; i < data.length; i += 4 * 97) {
      colors.add(`${data[i]},${data[i + 1]},${data[i + 2]}`);
      if (colors.size >= 12) break;
    }
    return { ok: colors.size >= 8, width: canvas.width, height: canvas.height, uniqueSampled: colors.size };
  });
  assert(stats.ok, `Canvas should render varied non-blank art: ${JSON.stringify(stats)}`);
}

async function assertNoHorizontalOverflow(page, label) {
  const { scrollWidth, innerWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  assert(scrollWidth <= innerWidth + 1, `${label}: horizontal overflow (${scrollWidth} > ${innerWidth})`);
}

async function playStage1ToResult(page, { captureBattlePath, checkGadgetDoubleGuard }) {
  let capturedBattle = false;
  let checkedGadget = false;
  let holdingVoice = false;
  let steering = null;

  const setSteer = async (dir) => {
    if (steering === dir) return;
    if (steering === -1) await page.keyboard.up('KeyA');
    if (steering === 1) await page.keyboard.up('KeyD');
    steering = dir;
    if (dir === -1) await page.keyboard.down('KeyA');
    if (dir === 1) await page.keyboard.down('KeyD');
  };

  const releaseAll = async () => {
    await setSteer(null);
    if (holdingVoice) {
      await page.keyboard.up('Space');
      holdingVoice = false;
    }
  };

  try {
    const start = Date.now();
    while (Date.now() - start < 55000) {
      const resultVisible = await page.locator('[data-testid="result-screen"]').isVisible().catch(() => false);
      if (resultVisible) {
        await releaseAll();
        return;
      }

      const panel = page.locator('[data-testid="minigame-panel"]');
      const info = await panel.evaluate((el) => {
        const sub = el.getAttribute('data-sub');
        const kind = el.getAttribute('data-kind');
        const tiltEl = el.querySelector('.mg--balance .gauge');
        const pitchEl = el.querySelector('.mg--voice .pitch');
        const fixBtn = el.querySelector('[data-testid="fix-mustache"]');
        const gadgetBtn = el.querySelector('[data-testid="gadget-button"]');
        const targetBtn = el.querySelector('[data-target="true"]');
        return {
          sub,
          kind,
          tilt: tiltEl ? Number(tiltEl.getAttribute('aria-valuenow')) : 0,
          pitch: pitchEl ? Number(pitchEl.getAttribute('aria-valuenow')) : 50,
          needsFix: fixBtn ? fixBtn.classList.contains('pad--hot') : false,
          gadgetText: gadgetBtn ? gadgetBtn.textContent || '' : '',
          gadgetDisabled: gadgetBtn ? gadgetBtn.hasAttribute('disabled') : true,
          hasTarget: Boolean(targetBtn),
          targetSlot: targetBtn ? targetBtn.querySelector('kbd')?.textContent?.trim() : null,
        };
      }).catch(() => null);

      if (!info) {
        await page.waitForTimeout(80);
        continue;
      }

      if (info.sub === 'intro') {
        await page.keyboard.press('Space');
        await page.waitForTimeout(120);
        continue;
      }

      if (info.sub !== 'minigame') {
        await releaseAll();
        await page.waitForTimeout(100);
        continue;
      }

      if (checkGadgetDoubleGuard && !checkedGadget && info.kind === 'balance') {
        checkedGadget = true;
        const beforeText = await page.locator('[data-testid="gadget-button"] b').textContent();
        assert(beforeText?.includes('×2'), `Expected initial gadget charges ×2, got: ${beforeText}`);
        await page.keyboard.press('KeyQ');
        await page.waitForTimeout(60);
        await page.keyboard.press('KeyE');
        await page.waitForTimeout(100);
        const afterText = await page.locator('[data-testid="gadget-button"] b').textContent();
        const isDisabled = await page.locator('[data-testid="gadget-button"]').isDisabled();
        assert(afterText?.includes('×1'), `Double Q+E should only spend 1 charge (expected ×1, got: ${afterText})`);
        assert(isDisabled, 'Gadget button must be disabled while gadget is active');
        console.log('[e2e] Gadget double-spend guard verified (×2 -> ×1, disabled while active)');
      }

      if (captureBattlePath && !capturedBattle && info.kind === 'balance') {
        capturedBattle = true;
        await page.waitForTimeout(250);
        await page.screenshot({ path: captureBattlePath });
      }

      if (info.kind === 'balance') {
        if (holdingVoice) {
          await page.keyboard.up('Space');
          holdingVoice = false;
        }
        if (info.needsFix) {
          await page.keyboard.press('Space');
        }
        if (info.tilt > 0.14) await setSteer(-1);
        else if (info.tilt < -0.14) await setSteer(1);
        else await setSteer(null);
      } else if (info.kind === 'voice') {
        await setSteer(null);
        if (info.pitch > 54 && !holdingVoice) {
          await page.keyboard.down('Space');
          holdingVoice = true;
        } else if (info.pitch < 46 && holdingVoice) {
          await page.keyboard.up('Space');
          holdingVoice = false;
        }
      } else if (info.kind === 'touchpanel') {
        await releaseAll();
        if (info.targetSlot && ['1', '2', '3', '4'].includes(info.targetSlot)) {
          await page.keyboard.press(`Digit${info.targetSlot}`);
          await page.waitForTimeout(160);
          continue;
        }
      } else if (info.kind === 'interrogation') {
        await releaseAll();
        await page.keyboard.press('Digit1');
        await page.waitForTimeout(200);
        continue;
      } else if (info.kind === 'gaze') {
        await releaseAll();
        await page.keyboard.press('Space');
        await page.waitForTimeout(200);
        continue;
      }

      await page.waitForTimeout(75);
    }
    throw new Error('Timed out waiting for Stage 1 result screen');
  } finally {
    await releaseAll();
  }
}

async function main() {
  assert(fs.existsSync(path.join(distDir, 'index.html')), `Missing dist/index.html at ${distDir}`);
  fs.mkdirSync(screenshotDir, { recursive: true });

  const { chromium } = loadPlaywright();
  const executablePath = findChromeExecutable();
  const server = await startStaticServer(distDir, PORT);
  let browser;

  try {
    console.log(`[e2e] Serving dist on ${server.url}`);
    browser = await chromium.launch({
      executablePath,
      headless: true,
      args: [
        '--autoplay-policy=no-user-gesture-required',
        '--no-sandbox',
      ],
    });

    // 1. Desktop (1280x800)
    {
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
      const page = await context.newPage();
      const bucket = { pageErrors: [], localHttpErrors: [], consoleErrors: [] };
      attachMonitors(page, bucket, server.url);

      await page.goto(server.url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.locator('[data-testid="title-screen"]').waitFor({ state: 'visible' });
      await waitForCanvasRendered(page);
      await assertNoHorizontalOverflow(page, 'desktop-title');
      await page.screenshot({ path: path.join(screenshotDir, 'desktop-title.png') });
      console.log('[e2e] Desktop title OK');

      // Encyclopedia modal open & close (verify 12 ending cards)
      await page.locator('[data-testid="encyclopedia-button"]').click();
      await page.locator('[data-testid="encyclopedia-modal"]').waitFor({ state: 'visible' });
      const cardCount = await page.locator('[data-testid="encyclopedia-modal"] .cards li').count();
      assert(cardCount === 12, `Expected 12 encyclopedia ending cards, got ${cardCount}`);
      await page.locator('[data-testid="close-encyclopedia"]').click();
      await page.locator('[data-testid="encyclopedia-modal"]').waitFor({ state: 'hidden' });
      console.log('[e2e] Desktop encyclopedia modal OK (12 endings)');

      // Prep screen & synergy update
      await page.locator('[data-testid="play-button"]').click();
      await page.locator('[data-testid="prep-screen"]').waitFor({ state: 'visible' });
      await waitForCanvasRendered(page);
      await assertNoHorizontalOverflow(page, 'desktop-prep');
      const synDefault = await page.locator('[data-testid="synergy-card"]').textContent();
      assert(synDefault?.includes('シナジー発動'), `Default loadout should trigger synergy, got: ${synDefault}`);
      await page.locator('[data-testid="item-oil-marker-beard"]').click();
      const synChanged = await page.locator('[data-testid="synergy-card"]').textContent();
      assert(synChanged !== synDefault, 'Synergy card should update when switching head item');
      await page.locator('[data-testid="item-taped-mustache"]').click();
      await page.waitForTimeout(250);
      await page.screenshot({ path: path.join(screenshotDir, 'desktop-prep.png') });
      console.log('[e2e] Desktop prep & synergy OK');

      // Start Stage 1 battle, test gadget double-press guard, play through to receipt
      await page.locator('[data-testid="start-battle"]').click();
      await page.locator('[data-testid="battle-hud"]').waitFor({ state: 'visible' });
      await playStage1ToResult(page, {
        captureBattlePath: path.join(screenshotDir, 'desktop-battle.png'),
        checkGadgetDoubleGuard: true,
      });

      await page.locator('[data-testid="result-screen"]').waitFor({ state: 'visible' });
      const endingId = await page.locator('[data-testid="result-screen"]').getAttribute('data-ending');
      const scoreText = await page.locator('[data-testid="result-score"]').textContent();
      assert(Boolean(endingId) && Boolean(scoreText?.trim()), 'Result receipt should show ending and score');
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(screenshotDir, 'desktop-result.png') });
      console.log(`[e2e] Desktop Stage 1 result OK (ending=${endingId}, score=${scoreText})`);

      // Verify Endless mode HUD shows "1店目"
      await page.locator('[data-testid="to-title"]').click();
      await page.locator('[data-testid="title-screen"]').waitFor({ state: 'visible' });
      await page.locator('[data-testid="endless-button"]').click();
      await page.locator('[data-testid="battle-hud"]').waitFor({ state: 'visible' });
      const hudText = await page.locator('[data-testid="battle-hud"]').textContent();
      assert(hudText?.includes('1店目'), `Endless HUD should start at 1店目, got: ${hudText}`);
      assert(!hudText?.includes('0店目'), `Endless HUD must NOT show 0店目, got: ${hudText}`);
      console.log('[e2e] Desktop Endless HUD 1店目 OK');

      assertCleanBucket(bucket, 'desktop');
      await context.close();
    }

    // 2. Mobile Portrait (390x844, touch)
    {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        hasTouch: true,
        isMobile: true,
      });
      const page = await context.newPage();
      const bucket = { pageErrors: [], localHttpErrors: [], consoleErrors: [] };
      attachMonitors(page, bucket, server.url);

      await page.goto(server.url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.locator('[data-testid="title-screen"]').waitFor({ state: 'visible' });
      await waitForCanvasRendered(page);
      await assertNoHorizontalOverflow(page, 'mobile-390-title');
      await page.screenshot({ path: path.join(screenshotDir, 'mobile-title.png') });

      await page.locator('[data-testid="play-button"]').tap();
      await page.locator('[data-testid="prep-screen"]').waitFor({ state: 'visible' });
      await waitForCanvasRendered(page);
      await assertNoHorizontalOverflow(page, 'mobile-390-prep');
      await page.screenshot({ path: path.join(screenshotDir, 'mobile-prep.png') });

      await page.locator('[data-testid="start-battle"]').tap();
      await page.locator('[data-testid="battle-hud"]').waitFor({ state: 'visible' });
      await page.locator('[data-testid="skip-intro"]').tap();
      await page.locator('[data-testid="steer-left"]').waitFor({ state: 'visible', timeout: 5000 });
      await assertNoHorizontalOverflow(page, 'mobile-390-battle');

      // Ensure key battle buttons lie cleanly inside viewport
      const boundsOk = await page.evaluate(() => {
        const ids = ['steer-left', 'fix-mustache', 'steer-right', 'gadget-button'];
        return ids.every((id) => {
          const el = document.querySelector(`[data-testid="${id}"]`);
          if (!el) return false;
          const r = el.getBoundingClientRect();
          return r.left >= -1 && r.top >= -1 && r.right <= window.innerWidth + 1 && r.bottom <= window.innerHeight + 1;
        });
      });
      assert(boundsOk, 'Mobile 390x844 battle controls must fit completely inside viewport');

      // Touch hold test on steer-right
      const sr = await page.locator('[data-testid="steer-right"]').boundingBox();
      assert(sr, 'Missing steer-right bounding box');
      await page.touchscreen.tap(sr.x + sr.width / 2, sr.y + sr.height / 2);
      await page.waitForTimeout(250);
      await page.screenshot({ path: path.join(screenshotDir, 'mobile-battle.png') });
      console.log('[e2e] Mobile portrait 390x844 OK');

      assertCleanBucket(bucket, 'mobile-390');
      await context.close();
    }

    // 3. Small Mobile (375x667, touch)
    {
      const context = await browser.newContext({
        viewport: { width: 375, height: 667 },
        deviceScaleFactor: 2,
        hasTouch: true,
        isMobile: true,
      });
      const page = await context.newPage();
      const bucket = { pageErrors: [], localHttpErrors: [], consoleErrors: [] };
      attachMonitors(page, bucket, server.url);

      await page.goto(server.url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.locator('[data-testid="title-screen"]').waitFor({ state: 'visible' });
      await waitForCanvasRendered(page);
      await assertNoHorizontalOverflow(page, 'mobile-375-title');

      await page.locator('[data-testid="play-button"]').tap();
      await page.locator('[data-testid="prep-screen"]').waitFor({ state: 'visible' });
      await assertNoHorizontalOverflow(page, 'mobile-375-prep');

      await page.locator('[data-testid="start-battle"]').tap();
      await page.locator('[data-testid="battle-hud"]').waitFor({ state: 'visible' });
      await page.locator('[data-testid="skip-intro"]').tap();
      await page.locator('[data-testid="steer-left"]').waitFor({ state: 'visible', timeout: 5000 });
      await assertNoHorizontalOverflow(page, 'mobile-375-battle');
      const boundsOk = await page.evaluate(() => {
        const ids = ['steer-left', 'fix-mustache', 'steer-right', 'gadget-button'];
        return ids.every((id) => {
          const el = document.querySelector(`[data-testid="${id}"]`);
          if (!el) return false;
          const r = el.getBoundingClientRect();
          return r.left >= -1 && r.top >= -1 && r.right <= window.innerWidth + 1 && r.bottom <= window.innerHeight + 1;
        });
      });
      assert(boundsOk, 'Small mobile 375x667 battle controls must fit completely inside viewport');
      console.log('[e2e] Small mobile 375x667 OK');

      assertCleanBucket(bucket, 'mobile-375');
      await context.close();
    }

    // 4. Mobile Landscape (844x390, touch) — regression check for H1 Prep scroll
    {
      const context = await browser.newContext({
        viewport: { width: 844, height: 390 },
        deviceScaleFactor: 2,
        hasTouch: true,
        isMobile: true,
      });
      const page = await context.newPage();
      const bucket = { pageErrors: [], localHttpErrors: [], consoleErrors: [] };
      attachMonitors(page, bucket, server.url);

      await page.goto(server.url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.locator('[data-testid="play-button"]').tap();
      await page.locator('[data-testid="prep-screen"]').waitFor({ state: 'visible' });
      await waitForCanvasRendered(page);
      await assertNoHorizontalOverflow(page, 'mobile-844-prep');

      const fifthItem = page.locator('[data-testid="item-cardboard-dandy"]');
      await fifthItem.scrollIntoViewIfNeeded();
      await page.waitForTimeout(200);
      const scrollCheck = await page.evaluate(() => {
        const body = document.querySelector('.prep__body');
        const stats = document.querySelector('.stats');
        const fifth = document.querySelector('[data-testid="item-cardboard-dandy"]');
        if (!body || !stats || !fifth) return { ok: false, reason: 'missing elements' };
        const br = body.getBoundingClientRect();
        const fr = fifth.getBoundingClientRect();
        stats.scrollIntoView({ block: 'nearest' });
        const sr = stats.getBoundingClientRect();
        return {
          ok: body.scrollHeight > body.clientHeight && fr.bottom <= br.bottom + 8 && sr.top >= br.top - 8,
          scrollHeight: body.scrollHeight,
          clientHeight: body.clientHeight,
          fifthBottom: Math.round(fr.bottom),
          bodyBottom: Math.round(br.bottom),
          statsTop: Math.round(sr.top),
          statsBottom: Math.round(sr.bottom),
        };
      });
      assert(scrollCheck.ok, `Landscape Prep scroll check failed (H1 regression): ${JSON.stringify(scrollCheck)}`);
      await page.screenshot({ path: path.join(screenshotDir, 'mobile-landscape-prep.png') });
      console.log(`[e2e] Mobile landscape 844x390 Prep scroll OK (${JSON.stringify(scrollCheck)})`);

      assertCleanBucket(bucket, 'mobile-844');
      await context.close();
    }

    console.log('\n[e2e] ALL PLAYWRIGHT E2E CHECKS PASSED!');
  } finally {
    await browser?.close();
    await server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
