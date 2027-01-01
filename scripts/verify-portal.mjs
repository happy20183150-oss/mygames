import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { GAMES } from '../games.config.mjs';
import { startServer } from './serve.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const artifactsDir = path.join(rootDir, '.verify-artifacts');
const PORT = 4176;

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

function loadPlaywright() {
  const require = createRequire(import.meta.url);
  const candidates = ['chrono-prism', 'dungeon-ledger', 'mochi-pop', 'parfait-parade', 'strike-clash'];
  for (const dir of candidates) {
    const pkgPath = path.join(rootDir, dir, 'node_modules', 'playwright-core');
    if (fs.existsSync(pkgPath)) {
      return require(pkgPath);
    }
  }
  throw new Error('Could not find playwright-core in any game node_modules directory.');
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

function isExternalFontUrl(url) {
  return url.includes('fonts.googleapis.com') || url.includes('fonts.gstatic.com');
}

function attachMonitors(page, bucket) {
  const onPageError = (err) => {
    bucket.pageErrors.push(err.stack || err.message || String(err));
  };
  const onResponse = (res) => {
    const status = res.status();
    const url = res.url();
    if (status >= 400) {
      if (url.startsWith(`http://127.0.0.1:${PORT}`)) {
        bucket.localHttpErrors.push(`${status} ${url}`);
      } else if (isExternalFontUrl(url)) {
        console.warn(`[verify] (warn) external font HTTP ${status}: ${url}`);
      } else {
        console.warn(`[verify] (warn) external HTTP ${status}: ${url}`);
      }
    }
  };
  const onConsole = (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    const loc = msg.location()?.url || '';
    if (isExternalFontUrl(loc) || text.includes('fonts.googleapis.com') || text.includes('fonts.gstatic.com')) {
      console.warn(`[verify] (warn) font console error: ${text}`);
      return;
    }
    if (text.includes('Failed to load resource') && loc && !loc.startsWith(`http://127.0.0.1:${PORT}`)) {
      console.warn(`[verify] (warn) external resource error: ${text} (${loc})`);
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

function freshBucket() {
  return { pageErrors: [], localHttpErrors: [], consoleErrors: [] };
}

async function waitRaf(page, ms = 400) {
  await page.evaluate(async (waitMs) => {
    await new Promise((r) => setTimeout(r, waitMs));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  }, ms);
}

async function main() {
  fs.rmSync(artifactsDir, { recursive: true, force: true });
  fs.mkdirSync(artifactsDir, { recursive: true });

  const expectedTotal = GAMES.length;
  const expectedPcSlugs = GAMES.filter((g) => g.platform === 'pc').map((g) => g.slug).sort();
  const expectedMobileSlugs = GAMES.filter((g) => g.platform === 'mobile').map((g) => g.slug).sort();
  const expectedUpdatingSlugs = GAMES.filter((g) => g.status === 'updating').map((g) => g.slug).sort();

  const { chromium } = loadPlaywright();
  const executablePath = findChromeExecutable();
  const server = await startServer({ port: PORT });
  const baseUrl = server.url;

  let browser;
  try {
    console.log(`[verify] Server at ${baseUrl}`);
    browser = await chromium.launch({
      executablePath,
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
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();

    // 1. Portal Desktop (1440x900)
    console.log('[verify] 1/5 Portal Desktop (1440x900)');
    const portalErrors = freshBucket();
    let detach = attachMonitors(page, portalErrors);

    await page.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForSelector('#arcade-floor .cabinet', { timeout: 10000 });
    await waitRaf(page, 600);

    const desktopCheck = await page.evaluate(() => {
      const cards = Array.from(document.querySelectorAll('#arcade-floor .cabinet'));
      const pcSection = document.querySelector('.floor-section[data-platform="pc"]');
      const mobileSection = document.querySelector('.floor-section[data-platform="mobile"]');
      const thumbs = cards.map((card) => {
        const img = card.querySelector('.cab-screen img');
        return {
          slug: card.getAttribute('data-slug'),
          hasImg: Boolean(img),
          complete: Boolean(img && img.complete),
          naturalWidth: img ? img.naturalWidth : 0,
        };
      });
      const updatingSlugs = cards
        .filter((c) => Boolean(c.querySelector('.badge-updating')))
        .map((c) => c.getAttribute('data-slug'))
        .sort();
      const pcSlugs = pcSection
        ? Array.from(pcSection.querySelectorAll('.cabinet')).map((c) => c.getAttribute('data-slug')).sort()
        : [];
      const mobileSlugs = mobileSection
        ? Array.from(mobileSection.querySelectorAll('.cabinet')).map((c) => c.getAttribute('data-slug')).sort()
        : [];
      return {
        cardCount: cards.length,
        pcSlugs,
        mobileSlugs,
        pcTop: pcSection ? pcSection.getBoundingClientRect().top : null,
        mobileTop: mobileSection ? mobileSection.getBoundingClientRect().top : null,
        thumbs,
        updatingSlugs,
        scrollW: document.documentElement.scrollWidth,
        clientW: document.documentElement.clientWidth,
      };
    });

    assert(desktopCheck.cardCount === expectedTotal, `Expected ${expectedTotal} cabinet cards, got ${desktopCheck.cardCount}`);
    assert(
      JSON.stringify(desktopCheck.pcSlugs) === JSON.stringify(expectedPcSlugs),
      `Unexpected PC floor slugs: ${JSON.stringify(desktopCheck.pcSlugs)} (expected ${JSON.stringify(expectedPcSlugs)})`,
    );
    assert(
      JSON.stringify(desktopCheck.mobileSlugs) === JSON.stringify(expectedMobileSlugs),
      `Unexpected mobile floor slugs: ${JSON.stringify(desktopCheck.mobileSlugs)} (expected ${JSON.stringify(expectedMobileSlugs)})`,
    );
    assert(
      desktopCheck.pcTop !== null && desktopCheck.mobileTop !== null && desktopCheck.pcTop < desktopCheck.mobileTop,
      `Desktop should show PC floor before mobile floor (pcTop=${desktopCheck.pcTop}, mobileTop=${desktopCheck.mobileTop})`,
    );
    for (const t of desktopCheck.thumbs) {
      assert(t.hasImg && t.complete && t.naturalWidth > 100, `Thumbnail broken for ${t.slug}: ${JSON.stringify(t)}`);
    }
    assert(
      JSON.stringify(desktopCheck.updatingSlugs) === JSON.stringify(expectedUpdatingSlugs),
      `Expected UPDATING badges on ${JSON.stringify(expectedUpdatingSlugs)}, got ${JSON.stringify(desktopCheck.updatingSlugs)}`,
    );
    assert(
      desktopCheck.scrollW <= desktopCheck.clientW + 1,
      `Desktop horizontal overflow: scrollW=${desktopCheck.scrollW}, clientW=${desktopCheck.clientW}`,
    );

    await page.screenshot({ path: path.join(artifactsDir, 'portal-desktop.png'), fullPage: true });

    // 2. Portal Interactions
    console.log('[verify] 2/5 Portal Interactions (platform filters, coin, modal)');
    await page.click('[data-category="mobile"]');
    let filterState = await page.evaluate(() => ({
      sections: Array.from(document.querySelectorAll('#arcade-floor .floor-section')).map((s) => s.getAttribute('data-platform')),
      slugs: Array.from(document.querySelectorAll('#arcade-floor .cabinet')).map((c) => c.getAttribute('data-slug')).sort(),
    }));
    assert(
      JSON.stringify(filterState.sections) === JSON.stringify(['mobile']) &&
        JSON.stringify(filterState.slugs) === JSON.stringify(expectedMobileSlugs),
      `Mobile filter mismatch: ${JSON.stringify(filterState)}`,
    );

    await page.click('[data-category="pc"]');
    filterState = await page.evaluate(() => ({
      sections: Array.from(document.querySelectorAll('#arcade-floor .floor-section')).map((s) => s.getAttribute('data-platform')),
      slugs: Array.from(document.querySelectorAll('#arcade-floor .cabinet')).map((c) => c.getAttribute('data-slug')).sort(),
    }));
    assert(
      JSON.stringify(filterState.sections) === JSON.stringify(['pc']) &&
        JSON.stringify(filterState.slugs) === JSON.stringify(expectedPcSlugs),
      `PC filter mismatch: ${JSON.stringify(filterState)}`,
    );

    await page.click('[data-category="updating"]');
    filterState = await page.evaluate(() => ({
      slugs: Array.from(document.querySelectorAll('#arcade-floor .cabinet')).map((c) => c.getAttribute('data-slug')).sort(),
    }));
    assert(
      JSON.stringify(filterState.slugs) === JSON.stringify(expectedUpdatingSlugs),
      `UPDATING filter mismatch: ${JSON.stringify(filterState)}`,
    );

    await page.click('[data-category="all"]');
    filterState = await page.evaluate(() => ({
      sections: Array.from(document.querySelectorAll('#arcade-floor .floor-section')).length,
      cards: document.querySelectorAll('#arcade-floor .cabinet').length,
    }));
    assert(
      filterState.sections === 2 && filterState.cards === expectedTotal,
      `ALL filter expected 2 sections & ${expectedTotal} cards, got ${JSON.stringify(filterState)}`,
    );

    const beforeCredit = Number(await page.textContent('#credit-value'));
    await page.click('#btn-coin');
    const afterCredit = Number(await page.textContent('#credit-value'));
    assert(afterCredit === (beforeCredit >= 99 ? 1 : beforeCredit + 1), `Credit did not increment: ${beforeCredit} -> ${afterCredit}`);

    await page.click('[data-detail-btn="dungeon-ledger"]');
    await page.waitForSelector('#detail-modal:not([hidden])', { timeout: 5000 });
    await waitRaf(page, 250);
    await page.screenshot({ path: path.join(artifactsDir, 'portal-modal.png') });
    await page.keyboard.press('Escape');
    const modalHidden = await page.locator('#detail-modal').getAttribute('hidden');
    assert(modalHidden !== null, 'Modal did not close on Escape');

    assert(portalErrors.localHttpErrors.length === 0, `Portal local HTTP errors: ${portalErrors.localHttpErrors.join(', ')}`);
    assert(portalErrors.pageErrors.length === 0, `Portal page errors: ${portalErrors.pageErrors.join('\n')}`);
    assert(portalErrors.consoleErrors.length === 0, `Portal console errors: ${portalErrors.consoleErrors.join('\n')}`);

    // 3. Portal Mobile (390x844)
    console.log('[verify] 3/5 Portal Mobile (390x844)');
    await page.setViewportSize({ width: 390, height: 844 });
    await waitRaf(page, 400);
    const mobileCheck = await page.evaluate(() => {
      const pcSection = document.querySelector('.floor-section[data-platform="pc"]');
      const mobileSection = document.querySelector('.floor-section[data-platform="mobile"]');
      return {
        scrollW: document.documentElement.scrollWidth,
        clientW: document.documentElement.clientWidth,
        pcTop: pcSection ? pcSection.getBoundingClientRect().top : null,
        mobileTop: mobileSection ? mobileSection.getBoundingClientRect().top : null,
      };
    });
    assert(
      mobileCheck.scrollW <= mobileCheck.clientW + 1,
      `Mobile horizontal overflow: scrollW=${mobileCheck.scrollW}, clientW=${mobileCheck.clientW}`,
    );
    assert(
      mobileCheck.mobileTop !== null && mobileCheck.pcTop !== null && mobileCheck.mobileTop < mobileCheck.pcTop,
      `Mobile should show mobile floor before PC floor (mobileTop=${mobileCheck.mobileTop}, pcTop=${mobileCheck.pcTop})`,
    );
    await page.screenshot({ path: path.join(artifactsDir, 'portal-mobile.png'), fullPage: true });
    detach();

    // 4. Trailing-slash redirect check
    console.log('[verify] 4/5 Trailing-slash redirect check');
    const redirectRes = await fetch(`${baseUrl}games/chrono-prism`, { redirect: 'manual' });
    assert(
      redirectRes.status === 301 && redirectRes.headers.get('location') === '/games/chrono-prism/',
      `Expected 301 to /games/chrono-prism/, got ${redirectRes.status} (${redirectRes.headers.get('location')})`,
    );

    // 5. All Games check
    console.log(`[verify] 5/5 Verifying all ${expectedTotal} games & ARCADE back pill`);
    for (const game of GAMES) {
      const vp = game.thumb ? { width: game.thumb.width, height: game.thumb.height } : { width: 1280, height: 800 };
      const gameUrl = `${baseUrl}games/${game.slug}/`;
      const bucket = freshBucket();
      detach = attachMonitors(page, bucket);

      await page.setViewportSize(vp);
      await page.goto(gameUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForFunction(() => !document.getElementById('boot-loader'), { timeout: 15000 }).catch(() => {});
      await waitRaf(page, game.thumb?.waitMs || 1000);

      if (game.slug === 'keiba-game') {
        const closeBtn = page.locator('#btn-close');
        await closeBtn.waitFor({ state: 'visible', timeout: 2000 }).catch(() => {});
        if (await closeBtn.isVisible().catch(() => false)) {
          await closeBtn.click();
          await waitRaf(page, 250);
        }
      }

      const gameCheck = await page.evaluate(() => {
        const host = document.getElementById('arcade-portal-return-root');
        const anchor = host?.shadowRoot?.querySelector('a[data-arcade-home]');
        const anchorRect = anchor?.getBoundingClientRect();
        const bodyRect = document.body.getBoundingClientRect();
        const canvases = Array.from(document.querySelectorAll('canvas'));
        const hasBigCanvas = canvases.some((c) => {
          const r = c.getBoundingClientRect();
          return r.width >= 100 && r.height >= 100;
        });
        const textLen = (document.body.innerText || '').trim().length;
        return {
          hasHost: Boolean(host),
          hasAnchor: Boolean(anchor),
          anchorHref: anchor?.getAttribute('href') || '',
          anchorVisible: Boolean(anchorRect && anchorRect.width > 20 && anchorRect.height > 12),
          rendered: hasBigCanvas || (bodyRect.width >= 200 && bodyRect.height >= 200 && textLen > 20),
          hasBigCanvas,
          textLen,
        };
      });

      assert(gameCheck.rendered, `${game.slug} did not render meaningful content: ${JSON.stringify(gameCheck)}`);
      assert(
        gameCheck.hasHost && gameCheck.hasAnchor && gameCheck.anchorVisible,
        `${game.slug} missing visible ARCADE back pill: ${JSON.stringify(gameCheck)}`,
      );
      assert(
        gameCheck.anchorHref === baseUrl,
        `${game.slug} back pill href mismatch: expected ${baseUrl}, got ${gameCheck.anchorHref}`,
      );
      assert(bucket.localHttpErrors.length === 0, `${game.slug} local HTTP errors: ${bucket.localHttpErrors.join(', ')}`);
      assert(bucket.pageErrors.length === 0, `${game.slug} page errors: ${bucket.pageErrors.join('\n')}`);
      assert(bucket.consoleErrors.length === 0, `${game.slug} console errors: ${bucket.consoleErrors.join('\n')}`);

      await page.screenshot({ path: path.join(artifactsDir, `game-${game.slug}.png`) });

      // Click back pill inside Shadow DOM and verify return to portal
      await page.locator('#arcade-portal-return-root a[data-arcade-home]').click();
      await page.waitForURL(baseUrl, { timeout: 10000 });
      await page.waitForSelector('#arcade-floor .cabinet', { timeout: 10000 });
      detach();
      console.log(`[verify]   OK ${game.slug} (back pill returned to portal)`);
    }

    console.log('\n[verify] ALL CHECKS PASSED!');
  } finally {
    await browser?.close();
    await server.close();
  }
}

main().catch((err) => {
  console.error('\n[verify] FAILED:', err);
  process.exit(1);
});
