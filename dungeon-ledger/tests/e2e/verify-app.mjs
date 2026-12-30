import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';

const PROJECT_DIR = path.resolve(import.meta.dirname, '..', '..');
const SCRATCH_DIR =
  '/Users/hirosetakuto/.t3/userdata/providers/antigravity/ac0a3dfd6dddb20962cecff6ee5fe65e19d3923be20e52c5ab52ff877f7e4c32/antigravity-acp/brain/5dcb1712-070c-47d1-a2f7-d52fb8cee888/scratch';
const PREVIEW_URL = 'http://127.0.0.1:4173';
const GRID_W = 16;
const GRID_H = 10;

function findExecutable() {
  const candidates = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];
  const pwDir = path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright');
  if (fs.existsSync(pwDir)) {
    for (const entry of fs.readdirSync(pwDir)) {
      if (entry.startsWith('chromium')) {
        candidates.push(
          path.join(pwDir, entry, 'chrome-mac', 'Chromium.app', 'Contents', 'MacOS', 'Chromium'),
          path.join(pwDir, entry, 'chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'),
          path.join(pwDir, entry, 'chrome-mac-arm64', 'Chromium.app', 'Contents', 'MacOS', 'Chromium'),
        );
      }
    }
  }
  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) throw new Error(`No Chromium/Chrome executable found. Checked:\n${candidates.join('\n')}`);
  return found;
}

async function waitForServer(url, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Preview server did not respond 200 at ${url} within ${timeoutMs}ms`);
}

function parseGold(text) {
  const m = text.replace(/,/g, '').match(/-?\d+/);
  if (!m) throw new Error(`Could not parse number from: ${JSON.stringify(text)}`);
  return Number(m[0]);
}

async function assertNoPlaceholders(page, label) {
  const text = await page.locator('body').innerText();
  for (const banned of ['A国', 'B国', '仮称', '仮仕様', '時代1', '時代2', '時代3', '空腹度', '満腹度', '食糧消費']) {
    assert.ok(!text.includes(banned), `${label}: forbidden placeholder term "${banned}" found`);
  }
}

async function navigateRoom(page, roomId) {
  const tab = page.locator(`[data-testid="tab-${roomId}"]`);
  if (!(await tab.isVisible().catch(() => false))) {
    await page.locator('[data-testid="dock-toggle-btn"]').click();
    await tab.waitFor({ state: 'visible', timeout: 3000 });
  }
  await tab.click();
  await page.waitForTimeout(250);
  // Selecting a room should auto-collapse the bottom dock
  assert.equal(await tab.isVisible().catch(() => false), false, `Dock should auto-collapse after navigating to ${roomId}`);
}

async function clickTile(page, tx, ty) {
  const canvas = page.locator('[data-testid="dungeon-canvas"]');
  const box = await canvas.boundingBox();
  assert.ok(box && box.width > 0 && box.height > 0, 'Canvas bounding box must be non-empty');
  const cx = box.x + ((tx + 0.5) / GRID_W) * box.width;
  const cy = box.y + ((ty + 0.5) / GRID_H) * box.height;
  await page.mouse.move(cx, cy);
  await page.waitForTimeout(80);
  await page.mouse.click(cx, cy);
  await page.waitForTimeout(120);
}

async function checkNoOverflow(page, label) {
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  assert.ok(
    overflow.scrollWidth <= overflow.innerWidth + 2,
    `Horizontal overflow on ${label}: scrollWidth=${overflow.scrollWidth} > innerWidth=${overflow.innerWidth}`,
  );
  return overflow;
}

async function checkLockedViewport(page, label) {
  const metrics = await page.evaluate(() => ({
    scrollHeight: document.documentElement.scrollHeight,
    innerHeight: window.innerHeight,
  }));
  assert.ok(
    metrics.scrollHeight <= metrics.innerHeight + 4,
    `Desktop viewport should be locked on ${label}: scrollHeight=${metrics.scrollHeight} > innerHeight=${metrics.innerHeight}`,
  );
}

async function assertPixelCanvas(page, selector, expectedW, expectedH, label) {
  const info = await page.evaluate((sel) => {
    const c = document.querySelector(sel);
    if (!c) return { ok: false };
    const ctx = c.getContext('2d');
    const data = ctx.getImageData(0, 0, c.width, c.height).data;
    const colors = new Set();
    for (let i = 0; i < data.length; i += 16) colors.add(`${data[i]},${data[i + 1]},${data[i + 2]}`);
    return {
      ok: true,
      w: c.width,
      h: c.height,
      imageRendering: getComputedStyle(c).imageRendering,
      colors: colors.size,
    };
  }, selector);
  assert.ok(info.ok, `${label}: canvas missing`);
  assert.equal(info.w, expectedW, `${label}: expected width ${expectedW}, got ${info.w}`);
  assert.equal(info.h, expectedH, `${label}: expected height ${expectedH}, got ${info.h}`);
  assert.match(info.imageRendering, /pixelated|crisp-edges/, `${label}: expected pixelated rendering`);
  assert.ok(info.colors >= 8 && info.colors <= 64, `${label}: expected limited palette (8..64), got ${info.colors}`);
  return info;
}

async function main() {
  fs.mkdirSync(SCRATCH_DIR, { recursive: true });
  const executablePath = findExecutable();
  console.log(`Using browser: ${executablePath}`);

  const server = spawn('npx', ['vite', 'preview', '--port', '4173', '--strictPort', '--host', '127.0.0.1'], {
    cwd: PROJECT_DIR,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let browser;
  const consoleErrors = [];
  const pageErrors = [];
  let naturalCompletion = false;

  try {
    await waitForServer(PREVIEW_URL);
    console.log(`Preview server ready at ${PREVIEW_URL}`);

    browser = await chromium.launch({ executablePath, headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();

    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(`${msg.text()} (${msg.location()?.url ?? ''})`);
    });
    page.on('response', (res) => {
      if (res.status() >= 400) consoleErrors.push(`HTTP ${res.status()} ${res.url()}`);
    });
    page.on('pageerror', (err) => {
      pageErrors.push(String(err));
    });

    // 1. Title & Story Lore Check
    await page.goto(PREVIEW_URL, { waitUntil: 'networkidle' });
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="title-screen"]');
    await page.waitForTimeout(250);
    await assertNoPlaceholders(page, 'Title');
    assert.ok((await page.locator('[data-testid="title-screen"]').innerText()).includes('グレイル'), 'Title should mention グレイル');

    await page.locator('[data-testid="title-new-btn"]').click();
    await page.waitForSelector('[data-testid="story-screen"]');
    await page.waitForTimeout(250);
    const s1 = await page.locator('[data-testid="story-screen"]').innerText();
    assert.ok(s1.includes('ヴァルグ') && s1.includes('ソルナ') && s1.includes('グレイル'), 'Story Act 1 should include crafted lore');
    await assertNoPlaceholders(page, 'Story Act 1');

    await page.locator('[data-testid="story-next-btn"]').click();
    await page.waitForTimeout(200);
    const s2 = await page.locator('[data-testid="story-screen"]').innerText();
    assert.ok(s2.includes('食扶持の約定') && s2.includes('カレン＝グレイ'), 'Story Act 2 should include 食扶持の約定 & カレン＝グレイ');
    await page.screenshot({ path: path.join(SCRATCH_DIR, '44-story-lore.png'), fullPage: false });
    await assertNoPlaceholders(page, 'Story Act 2');

    await page.locator('[data-testid="story-next-btn"]').click();
    await page.waitForTimeout(150);
    await assertNoPlaceholders(page, 'Story Act 3');
    await page.locator('[data-testid="story-start-tutorial-btn"]').click();
    await page.waitForSelector('[data-testid="dungeon-canvas"]');
    await page.waitForTimeout(350);
    console.log('Title & Story world-building verified (zero placeholder strings).');

    // 2. Day 1 Dungeon: BOTH Bottom Dock AND Right Palette MUST start minimized!
    assert.ok((await page.locator('header.mast').innerText()).includes('斥候戦期'), 'Header should show 斥候戦期');
    await assertNoPlaceholders(page, 'Dungeon');
    await assertPixelCanvas(page, '[data-testid="dungeon-canvas"]', 256, 160, 'Dungeon');
    await checkLockedViewport(page, 'Dungeon minimal 1440x900');

    assert.ok(await page.locator('[data-testid="dock-toggle-btn"]').isVisible(), 'dock-toggle-btn must be visible');
    assert.equal(await page.locator('[data-testid="tab-vault"]').isVisible().catch(() => false), false, 'Bottom dock must start collapsed');
    assert.ok(await page.locator('[data-testid="palette-toggle-btn"]').isVisible(), 'palette-toggle-btn must be visible');
    assert.equal(await page.locator('.tools button', { hasText: '掘削' }).isVisible().catch(() => false), false, 'Right build palette must start collapsed');
    await page.screenshot({ path: path.join(SCRATCH_DIR, '40-minimal-dungeon.png'), fullPage: false });
    console.log('Initial minimized Dungeon verified (dock & palette collapsed).');

    // 3. Expand BOTH drawers & verify
    await page.locator('[data-testid="palette-toggle-btn"]').click();
    await page.waitForTimeout(200);
    assert.ok(await page.locator('.tools button', { hasText: '掘削' }).isVisible(), 'Build tools should appear when expanded');
    await page.locator('[data-testid="dock-toggle-btn"]').click();
    await page.waitForTimeout(200);
    assert.ok(await page.locator('[data-testid="tab-vault"]').isVisible(), 'Room buttons should appear when dock expanded');
    await page.screenshot({ path: path.join(SCRATCH_DIR, '41-expanded-drawers.png'), fullPage: false });
    console.log('Expanded bottom dock & right build palette verified.');

    // 4. Navigate to Vault -> dock auto-collapses AND right drawer starts minimized!
    await page.locator('[data-testid="tab-vault"]').click();
    await page.waitForTimeout(350);
    assert.equal(await page.locator('[data-testid="tab-vault"]').isVisible().catch(() => false), false, 'Dock should auto-collapse after selecting Vault');
    assert.equal(await page.locator('[data-testid="hud-cash"]').isVisible().catch(() => false), false, 'Vault right drawer should start minimized');
    await assertPixelCanvas(page, '[data-testid="room-canvas"]', 240, 180, 'Vault');
    await page.screenshot({ path: path.join(SCRATCH_DIR, '42-minimal-vault.png'), fullPage: false });

    // Click Vault picture hotspot -> drawer auto-opens!
    await page.locator('[data-testid="hotspot-vault-treasury"]').click();
    await page.waitForTimeout(700);
    assert.ok(await page.locator('[data-testid="hud-cash"]').isVisible(), 'Vault hotspot click should auto-open right drawer');
    assert.equal(parseGold(await page.locator('[data-testid="hud-cash"]').innerText()), 380, 'Expected 380 G');
    await page.screenshot({ path: path.join(SCRATCH_DIR, '43-vault-opened.png'), fullPage: false });
    await page.locator('[data-testid="hotspot-vault-ledger"]').click();
    await page.waitForTimeout(150);
    assert.ok((await page.locator('main').innerText()).includes('日次帳簿'), 'Vault ledger hotspot failed');
    await page.locator('[data-testid="hotspot-vault-goals"]').click();
    await page.waitForTimeout(150);
    assert.ok((await page.locator('main').innerText()).includes('自由目標'), 'Vault goals hotspot failed');
    await page.locator('[data-testid="room-drawer-toggle-btn"]').click();
    await page.waitForTimeout(200);
    assert.equal(await page.locator('main').innerText().then((t) => t.includes('自由目標')), false, 'Vault drawer should collapse');
    console.log('Vault minimal start, picture auto-open, hotspots, and collapse verified.');

    // 5. Return to Dungeon, open palette, excavate (3,4) & place spike trap (7,5) -> Battle -> Day 2
    await navigateRoom(page, 'dungeon');
    await page.locator('[data-testid="palette-toggle-btn"]').click();
    await page.waitForTimeout(200);
    await page.locator('.tools button', { hasText: '掘削' }).click();
    await clickTile(page, 3, 4);
    await page.locator('.trap-card', { hasText: '鉄杭の床罠' }).click();
    await clickTile(page, 7, 5);
    await page.waitForTimeout(200);
    assert.ok((await page.locator('[data-testid="tutorial-guide"]').innerText()).includes('3/4'), 'Expected tutorial 3/4');

    await page.locator('[data-testid="start-day-btn"]').click();
    await page.waitForSelector('button:has-text("4x")');
    await page.locator('button:has-text("4x")').click();
    try {
      await page.waitForSelector('[data-testid="settlement-modal"]', { timeout: 14000 });
      naturalCompletion = true;
    } catch {
      await page.locator('[data-testid="skip-battle-btn"]').click();
      await page.waitForSelector('[data-testid="settlement-modal"]', { timeout: 5000 });
    }
    const setText = await page.locator('[data-testid="settlement-modal"]').innerText();
    assert.ok(setText.includes('ヴァルグ'), 'Settlement battle summary should reference ヴァルグ');
    await assertNoPlaceholders(page, 'Settlement');
    await page.locator('[data-testid="finish-settlement-btn"]').click();
    await page.waitForTimeout(250);
    assert.match(await page.locator('[data-testid="hud-day"]').innerText(), /2/, 'Expected Day 2');
    await page.locator('[data-testid="tutorial-finish-btn"]').click();
    await page.waitForTimeout(150);
    console.log(`Battle -> Settlement -> Day 2 verified with new lore (natural=${naturalCompletion}).`);

    // 6. Visit remaining 5 rooms via collapsible dock + auto-open via picture hotspots
    await navigateRoom(page, 'workshop');
    await page.locator('[data-testid="hotspot-workshop-storage"]').click();
    await page.waitForTimeout(200);
    assert.ok((await page.locator('main').innerText()).includes('帝国'), 'Workshop item should use crafted empire lore');
    await page.locator('main button', { hasText: /^鑑定\s/ }).first().click();
    await page.waitForTimeout(150);
    await assertNoPlaceholders(page, 'Workshop');

    await navigateRoom(page, 'market');
    await page.locator('[data-testid="hotspot-market-normal"]').click();
    await page.waitForTimeout(200);
    await page.locator('main button', { hasText: /売却/ }).first().click();
    await page.waitForTimeout(150);
    await page.locator('[data-testid="hotspot-market-board"]').click();
    await page.waitForTimeout(150);
    await assertNoPlaceholders(page, 'Market');

    await navigateRoom(page, 'quarters');
    await page.locator('[data-testid="hotspot-quarters-roster"]').click();
    await page.waitForTimeout(150);
    assert.ok((await page.locator('main').innerText()).includes('カレン＝グレイ'), 'Quarters should show カレン＝グレイ');
    await page.locator('[data-testid="hotspot-quarters-research"]').click();
    await page.waitForTimeout(150);
    assert.ok((await page.locator('main').innerText()).includes('技術系統図'), 'Quarters research hotspot failed');
    await assertNoPlaceholders(page, 'Quarters');

    await navigateRoom(page, 'farm');
    await page.locator('[data-testid="hotspot-farm-breed"]').click();
    await page.waitForTimeout(150);
    assert.ok((await page.locator('main').innerText()).includes('品種改良'), 'Farm breed hotspot failed');

    await navigateRoom(page, 'shop');
    await page.locator('[data-testid="hotspot-shop-location"]').click();
    await page.waitForTimeout(150);
    const shopText = await page.locator('main').innerText();
    assert.ok(shopText.includes('ケイル') && shopText.includes('白石街道') && shopText.includes('霧橋'), 'Shop locations should use crafted names');
    await assertNoPlaceholders(page, 'Shop');
    console.log('All 5 rooms navigated via collapsible dock & auto-opened via picture hotspots.');

    // 7. System Menu -> verify 砦の規約 -> Save -> Reload -> Continue (斥候戦期) -> Vault exact cash
    await navigateRoom(page, 'vault');
    await page.locator('[data-testid="hotspot-vault-treasury"]').click();
    await page.waitForTimeout(750);
    const expectedDay = await page.locator('[data-testid="hud-day"]').innerText();
    const expectedCash = await page.locator('[data-testid="hud-cash"]').innerText();

    await page.locator('[data-testid="system-menu-btn"]').click();
    await page.waitForSelector('[data-testid="system-menu-modal"]');
    await page.waitForTimeout(150);
    const menuText = await page.locator('[data-testid="system-menu-modal"]').innerText();
    assert.ok(menuText.includes('砦の規約') && !menuText.includes('仮仕様'), 'System menu should show 砦の規約 instead of 仮仕様');
    await page.locator('[data-testid="save-btn"]').click();
    await page.waitForTimeout(150);

    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="title-continue-btn"]');
    const continueText = await page.locator('[data-testid="title-continue-btn"]').innerText();
    assert.ok(continueText.includes('斥候戦期'), `Continue button should display 斥候戦期, got: ${continueText}`);
    await page.locator('[data-testid="title-continue-btn"]').click();
    await page.waitForSelector('[data-testid="dungeon-canvas"]');
    await navigateRoom(page, 'vault');
    await page.locator('[data-testid="hotspot-vault-treasury"]').click();
    await page.waitForTimeout(800);
    assert.equal(await page.locator('[data-testid="hud-day"]').innerText(), expectedDay, 'Day did not persist');
    assert.equal(await page.locator('[data-testid="hud-cash"]').innerText(), expectedCash, 'Cash did not persist');
    console.log(`Save -> Continue verified: "${continueText.replace(/\s+/g, ' ')}" cash="${expectedCash}"`);

    // 8. Mobile 390x844 overflow check
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(250);
    await navigateRoom(page, 'dungeon');
    const dungeonMob = await checkNoOverflow(page, 'Dungeon mobile 390px');
    await page.screenshot({ path: path.join(SCRATCH_DIR, '45-mobile-clean.png'), fullPage: false });
    await navigateRoom(page, 'vault');
    const vaultMob = await checkNoOverflow(page, 'Vault mobile 390px');
    console.log(`Mobile verified: Dungeon ${dungeonMob.scrollWidth}/${dungeonMob.innerWidth}, Vault ${vaultMob.scrollWidth}/${vaultMob.innerWidth}`);

    assert.equal(consoleErrors.length, 0, `Console/HTTP errors:\n${consoleErrors.join('\n')}`);
    assert.equal(pageErrors.length, 0, `Page errors:\n${pageErrors.join('\n')}`);
    console.log(`ALL MINIMAL DRAWERS & WORLD-LORE E2E CHECKS PASSED (naturalBattleCompletion=${naturalCompletion}).`);
  } finally {
    if (browser) await browser.close();
    server.kill('SIGTERM');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
