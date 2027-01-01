import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';

const PROJECT_DIR = path.resolve(import.meta.dirname, '..', '..');
const ARTIFACTS_DIR = path.join(PROJECT_DIR, '.verify-artifacts');
const PREVIEW_URL = 'http://127.0.0.1:4174';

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
  if (!found) {
    throw new Error(`No Chromium/Chrome executable found. Checked:\n${candidates.join('\n')}`);
  }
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

async function checkNoOverflow(page, label) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  assert.ok(
    metrics.scrollWidth <= metrics.innerWidth + 2,
    `Horizontal overflow on ${label}: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`,
  );
}

async function assertImagesLoaded(page, containerSelector, label) {
  const result = await page.evaluate((sel) => {
    const imgs = [...document.querySelectorAll(`${sel} img`)];
    return imgs.map((img) => ({
      src: img.getAttribute('src'),
      complete: img.complete,
      naturalWidth: img.naturalWidth,
      naturalHeight: img.naturalHeight,
    }));
  }, containerSelector);
  assert.ok(result.length > 0, `${label}: expected at least 1 <img> inside ${containerSelector}`);
  for (const img of result) {
    assert.ok(img.complete && img.naturalWidth > 0, `${label}: image failed to load: ${JSON.stringify(img)}`);
  }
}

async function checkNoViewportScroll(page, label) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    scrollHeight: document.documentElement.scrollHeight,
    innerHeight: window.innerHeight,
  }));
  assert.ok(
    metrics.scrollWidth <= metrics.innerWidth + 2,
    `Horizontal overflow on ${label}: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`,
  );
  assert.ok(
    metrics.scrollHeight <= metrics.innerHeight + 4,
    `Vertical overflow on ${label}: scrollHeight=${metrics.scrollHeight} > innerHeight=${metrics.innerHeight}`,
  );
}

async function main() {
  fs.mkdirSync(ARTIFACTS_DIR, { recursive: true });
  const executablePath = findExecutable();
  console.log(`Using browser: ${executablePath}`);

  const server = spawn('npx', ['vite', 'preview', '--port', '4174', '--strictPort', '--host', '127.0.0.1'], {
    cwd: PROJECT_DIR,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let browser;
  const consoleErrors = [];
  const pageErrors = [];

  try {
    await waitForServer(PREVIEW_URL);
    console.log(`Preview server ready at ${PREVIEW_URL}`);

    browser = await chromium.launch({ executablePath, headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(`${msg.text()} (${msg.location()?.url ?? ''})`);
      }
    });
    page.on('response', (res) => {
      if (res.status() >= 400) {
        consoleErrors.push(`HTTP ${res.status()} ${res.url()}`);
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(String(err));
    });

    // Clear storage to guarantee fresh start on Title Screen
    await page.goto(PREVIEW_URL, { waitUntil: 'networkidle' });
    await page.evaluate(() => window.localStorage.clear());
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="title-screen"]');
    await page.waitForTimeout(450);

    // 0a. Flow 0a: Title Screen (fresh, no save)
    await assertImagesLoaded(page, '[data-testid="title-screen"]', 'Title Screen');
    await checkNoViewportScroll(page, 'Title Screen 1440x900');
    await page.screenshot({ path: path.join(ARTIFACTS_DIR, '00-title-screen.png'), fullPage: false });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(200);
    await checkNoViewportScroll(page, 'Title Screen 1280x800');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(200);
    console.log('Flow 0a OK: Title Screen rendered hero art cleanly with zero overflow at 1440x900 & 1280x800');

    // 0b. Flow 0b: 5-Act Story Cinema & Club Founding
    await page.locator('[data-testid="title-new-btn"]').click();
    await page.waitForSelector('[data-testid="story-screen"]');
    await page.waitForTimeout(350);
    await assertImagesLoaded(page, '[data-testid="story-screen"]', 'Story Act 1');
    await checkNoViewportScroll(page, 'Story Act 1 1440x900');
    await page.screenshot({ path: path.join(ARTIFACTS_DIR, '00b-story-act1.png'), fullPage: false });

    await page.locator('[data-testid="story-next-btn"]').click();
    await page.waitForTimeout(350);
    await assertImagesLoaded(page, '[data-testid="story-screen"]', 'Story Act 2');
    await page.screenshot({ path: path.join(ARTIFACTS_DIR, '00c-story-act2.png'), fullPage: false });

    await page.locator('[data-testid="story-next-btn"]').click();
    await page.waitForTimeout(300);
    await assertImagesLoaded(page, '[data-testid="story-screen"]', 'Story Act 3');

    await page.locator('[data-testid="story-next-btn"]').click();
    await page.waitForTimeout(300);
    await assertImagesLoaded(page, '[data-testid="story-screen"]', 'Story Act 4');

    await page.locator('[data-testid="story-next-btn"]').click();
    await page.waitForSelector('[data-testid="story-start-btn"]');
    await page.waitForTimeout(350);
    await assertImagesLoaded(page, '[data-testid="story-screen"]', 'Story Act 5 (Founding)');
    await checkNoViewportScroll(page, 'Story Act 5 1440x900');
    const clubNameInput = page.locator('[data-testid="story-screen"] input').first();
    await clubNameInput.fill('KIBOU RISING');
    await page.screenshot({ path: path.join(ARTIFACTS_DIR, '00d-story-founding.png'), fullPage: false });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(150);
    await checkNoViewportScroll(page, 'Story Act 5 1280x800');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(150);

    await page.locator('[data-testid="story-start-btn"]').click();
    await page.waitForSelector('.overview');
    await page.waitForTimeout(450);
    console.log('Flow 0b OK: 5-Act Story Cinema loaded all artworks and founded KIBOU RISING');

    // 1. Flow 1: Club Home (Career Dashboard)
    const homeText = await page.locator('main').innerText();
    assert.ok(homeText.includes('KIBOU RISING'), 'Expected underdog club KIBOU RISING');
    assert.ok(homeText.includes('Div.2'), 'Expected Div.2 start');
    assert.ok(homeText.includes('2,800'), `Expected starting cash ¥2,800万, got:\n${homeText.slice(0, 300)}`);
    assert.ok(homeText.includes('NEXT MATCH'), 'Expected NEXT MATCH panel');
    assert.ok(homeText.includes('適用パッチ'), 'Expected Active Meta Patch card');
    await checkNoOverflow(page, 'Club Home 1440x900');
    await page.screenshot({ path: path.join(ARTIFACTS_DIR, '01-career-home.png'), fullPage: true });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(150);
    await checkNoOverflow(page, 'Club Home 1280x800');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(150);
    console.log('Flow 1 OK: Club Home loaded (KIBOU RISING, Div.2, ¥2,800万, NEXT MATCH, Meta Patch)');

    // 2. Flow 2: Squad & Tactics
    await page.locator('header nav button', { hasText: '選手・戦術' }).click();
    await page.waitForSelector('.squad-card');
    await page.waitForTimeout(250);
    assert.ok((await page.locator('.squad-card').count()) >= 5, 'Expected >= 5 roster players (4 starters + bench)');
    const trainingSelect = page.locator('label', { hasText: '個別トレーニング' }).locator('select');
    await trainingSelect.selectOption('character');
    await page.waitForTimeout(150);
    assert.ok(await page.locator('label', { hasText: '特訓キャラ' }).isVisible(), 'Expected target character selector for キャラ別特訓');
    await checkNoOverflow(page, 'Squad 1440x900');
    await page.screenshot({ path: path.join(ARTIFACTS_DIR, '02-career-squad.png'), fullPage: true });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(150);
    await checkNoOverflow(page, 'Squad 1280x800');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(150);
    console.log('Flow 2 OK: Squad & Tactics rendered 4 starters + bench and configured キャラ別特訓');

    // 3. Flow 3: Market, Scouting & Facilities
    await page.locator('header nav button', { hasText: 'スカウト・経営' }).click();
    await page.waitForSelector('.prospect');
    await page.waitForTimeout(250);
    const scoutBtn = page.getByRole('button', { name: '調査する' }).first();
    await scoutBtn.click();
    await page.waitForTimeout(200);
    const scoutedText = await page.locator('main').innerText();
    assert.ok(scoutedText.includes('潜在能力') && scoutedText.includes('獲得する'), 'Scouting should reveal potential and enable signing');
    await checkNoOverflow(page, 'Market Scout 1440x900');
    await page.screenshot({ path: path.join(ARTIFACTS_DIR, '03-career-market.png'), fullPage: true });

    await page.getByRole('button', { name: '移籍市場・オファー' }).click();
    await page.waitForTimeout(200);
    assert.ok((await page.locator('main').innerText()).includes('出身選手の活躍'), 'Expected Alumni tracker section');
    await checkNoOverflow(page, 'Market Transfers 1440x900');

    await page.getByRole('button', { name: 'コーチ・施設・財務' }).click();
    await page.waitForTimeout(200);
    const upgradeBtn = page.getByRole('button', { name: /強化|アップグレード/ }).first();
    await upgradeBtn.click();
    await page.waitForTimeout(250);
    const opsText = await page.locator('main').innerText();
    assert.ok(opsText.includes('取引履歴') || opsText.includes('財務') || opsText.includes('Lv'), 'Expected facilities and financial ledger');
    await checkNoOverflow(page, 'Market Facilities 1440x900');
    await page.screenshot({ path: path.join(ARTIFACTS_DIR, '03b-career-facilities.png'), fullPage: true });
    console.log('Flow 3 OK: Scouted prospect, checked Alumni tracker, upgraded facility & updated ledger');

    // 4. Flow 4: Official Career Live Match -> Fast Forward -> Commit Round
    await page.locator('header nav button', { hasText: 'クラブ経営' }).click();
    await page.waitForSelector('.match-cta');
    await page.waitForTimeout(200);
    await page.getByRole('button', { name: '試合をリアルタイム観戦' }).click();
    await page.waitForSelector('canvas.arena');
    await page.waitForTimeout(1600);
    await checkNoOverflow(page, 'Official Match 1440x900');
    const spectatorLabel = await page.locator('.match-label').innerText();
    assert.ok(spectatorLabel.includes('4 vs 4'), `Expected 4 vs 4 official match, got "${spectatorLabel}"`);
    await page.screenshot({ path: path.join(ARTIFACTS_DIR, '04-career-live-match.png'), fullPage: false });

    await page.getByRole('button', { name: '結果まで早送り' }).click();
    await page.waitForSelector('dialog.post[open]', { timeout: 10000 });
    await page.waitForTimeout(250);
    const commitBtn = page.locator('dialog.post button', { hasText: '試合結果を確定して経営へ戻る' });
    assert.ok(await commitBtn.isVisible(), 'Expected official match commit button in PostMatchModal');
    await page.screenshot({ path: path.join(ARTIFACTS_DIR, '04b-career-post-match.png'), fullPage: false });
    await commitBtn.click();
    // Wait for modal close + synchronous round simulation commit
    await page.waitForSelector('.overview', { timeout: 25000 });
    await page.waitForTimeout(700);
    const headerAfter = await page.locator('header').innerText();
    assert.ok(headerAfter.includes('第2節'), `Expected header to advance to 第2節, got:\n${headerAfter}`);
    const afterHomeText = await page.locator('main').innerText();
    assert.ok(afterHomeText.includes('第2節'), 'Expected home view to show 第2節 after commit');
    console.log('Flow 4 OK: Official 4v4 live match committed, round advanced to 第2節');

    // 5. Flow 5: World & Records
    await page.locator('header nav button', { hasText: 'リーグ・記録' }).click();
    await page.waitForTimeout(250);
    const domesticText = await page.locator('main').innerText();
    assert.ok(domesticText.includes('Div.1') && domesticText.includes('Div.2') && domesticText.includes('国内リーグ日程'), 'Expected Div 1 & Div 2 standings and schedule');
    await checkNoOverflow(page, 'World Domestic 1440x900');
    await page.screenshot({ path: path.join(ARTIFACTS_DIR, '05-career-world-records.png'), fullPage: true });

    await page.getByRole('button', { name: '国際大会・世界大会' }).click();
    await page.waitForTimeout(200);
    assert.ok((await page.locator('main').innerText()).includes('Masters'), 'Expected Masters / Worlds bracket view');

    await page.getByRole('button', { name: 'ランキング・歴代記録' }).click();
    await page.waitForTimeout(200);
    assert.ok((await page.locator('main').innerText()).includes('MVP'), 'Expected Player Rankings leaderboard');
    console.log('Flow 5 OK: World & Records rendered standings, brackets, and player rankings');

    // 6. Flow 6: Sandbox & Encyclopedia preserved under 観戦・ラボ
    await page.locator('header nav button', { hasText: '観戦・ラボ' }).click();
    await page.waitForSelector('canvas.arena');
    await page.waitForTimeout(250);
    await page.getByRole('button', { name: '競技・キャラ図鑑' }).click();
    await page.waitForSelector('.characters .character');
    await page.waitForTimeout(250);
    assert.equal(await page.locator('.characters .character').count(), 6, 'Expected 6 characters in Encyclopedia');
    await checkNoOverflow(page, 'Sandbox Encyclopedia 1440x900');
    await page.screenshot({ path: path.join(ARTIFACTS_DIR, '06-sandbox-and-encyclopedia.png'), fullPage: true });

    // Confirm Rules Lab & Team Lab also work
    await page.getByRole('button', { name: '編成ラボ' }).click();
    await page.waitForSelector('.scenarios');
    await page.getByRole('button', { name: 'ルール＆検証ラボ' }).click();
    await page.waitForSelector('section.batch');
    console.log('Flow 6 OK: Sandbox Spectator, Team Lab, Rules Lab & Encyclopedia preserved cleanly');

    // 7. Flow 7: localStorage auto-save -> reload lands on Title Screen with Continue button showing 第2節
    await page.waitForTimeout(450);
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="title-screen"]');
    await page.waitForTimeout(400);
    const continueBtn = page.locator('[data-testid="title-continue-btn"]');
    assert.ok(await continueBtn.isVisible(), 'Expected Continue button on Title Screen after reload');
    const continueText = await continueBtn.innerText();
    assert.ok(continueText.includes('第2節'), `Expected Continue preview to show 第2節, got:\n${continueText}`);
    await page.screenshot({ path: path.join(ARTIFACTS_DIR, '07-title-continue.png'), fullPage: false });
    await continueBtn.click();
    await page.waitForSelector('.overview');
    await page.waitForTimeout(300);
    const reloadedHeader = await page.locator('header').innerText();
    assert.ok(reloadedHeader.includes('第2節'), `Expected persisted 第2節 after continuing, got:\n${reloadedHeader}`);
    console.log('Flow 7 OK: Reloaded to Title Screen with 第2節 save preview and resumed cleanly');

    assert.equal(consoleErrors.length, 0, `Console/HTTP errors:\n${consoleErrors.join('\n')}`);
    assert.equal(pageErrors.length, 0, `Page errors:\n${pageErrors.join('\n')}`);
    console.log('ALL STRIKE CLASH STEP 6 CAREER & SANDBOX E2E CHECKS PASSED.');
  } finally {
    if (browser) await browser.close();
    server.kill('SIGTERM');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
