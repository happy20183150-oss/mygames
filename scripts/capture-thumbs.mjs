import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { GAMES } from '../games.config.mjs';
import { startServer } from './serve.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const portalThumbsDir = path.join(rootDir, 'portal', 'thumbs');
const distThumbsDir = path.join(rootDir, 'dist', 'thumbs');
const PORT = 4175;

function loadPlaywright() {
  const require = createRequire(import.meta.url);
  const candidates = ['chrono-prism', 'dungeon-ledger', 'mochi-pop', 'parfait-parade'];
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

async function main() {
  const requestedSlugs = process.argv.slice(2).filter((arg) => !arg.startsWith('--'));
  const targets = requestedSlugs.length > 0
    ? GAMES.filter((g) => requestedSlugs.includes(g.slug))
    : GAMES;

  if (targets.length === 0) {
    throw new Error(`No matching games found for: ${requestedSlugs.join(', ')}`);
  }

  fs.mkdirSync(portalThumbsDir, { recursive: true });
  fs.mkdirSync(distThumbsDir, { recursive: true });

  const { chromium } = loadPlaywright();
  const executablePath = findChromeExecutable();
  console.log(`[thumbs] Starting static server on port ${PORT}...`);
  const server = await startServer({ port: PORT });

  let browser;
  try {
    console.log(`[thumbs] Launching browser: ${executablePath || 'default playwright chromium'}`);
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
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();

    for (const game of targets) {
      const thumb = game.thumb || { width: 1280, height: 800, waitMs: 1000 };
      const gameUrl = `${server.url}games/${game.slug}/`;
      console.log(`[thumbs] Capturing ${game.slug} (${thumb.width}x${thumb.height}, wait ${thumb.waitMs}ms)...`);

      await page.setViewportSize({ width: thumb.width, height: thumb.height });
      await page.goto(gameUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.addStyleTag({ content: '#arcade-portal-return-root { display: none !important; }' });
      await page.waitForFunction(() => !document.getElementById('boot-loader'), { timeout: 15000 }).catch(() => {});

      if (game.slug === 'keiba-game') {
        const closeBtn = page.locator('#btn-close');
        await closeBtn.waitFor({ state: 'visible', timeout: 2000 }).catch(() => {});
        if (await closeBtn.isVisible().catch(() => false)) {
          await closeBtn.click().catch(() => {});
          await page.waitForTimeout(300);
        }
      }

      await page.evaluate(async (waitMs) => {
        if (document.fonts && document.fonts.ready) {
          try {
            await Promise.race([
              document.fonts.ready,
              new Promise((r) => setTimeout(r, 3000)),
            ]);
          } catch {
            // ignore font readiness failure
          }
        }
        await new Promise((r) => setTimeout(r, waitMs));
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      }, thumb.waitMs);

      const outPortal = path.join(portalThumbsDir, `${game.slug}.png`);
      const outDist = path.join(distThumbsDir, `${game.slug}.png`);
      await page.screenshot({ path: outPortal, type: 'png' });
      fs.copyFileSync(outPortal, outDist);
      console.log(`[thumbs] Saved ${outPortal}`);
    }
  } finally {
    await browser?.close();
    await server.close();
  }
}

main().catch((err) => {
  console.error('[thumbs] Failed:', err);
  process.exit(1);
});
