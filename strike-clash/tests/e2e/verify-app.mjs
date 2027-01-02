import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';

const PROJECT_DIR = path.resolve(import.meta.dirname, '..', '..');
const ARTIFACTS_DIR = path.join(PROJECT_DIR, '.verify-artifacts');
const PREVIEW_URL = 'http://127.0.0.1:4174';

const EXPECTED_ART_FILES = [
  'title-hero.png',
  'story-01-arena.png',
  'story-02-clubhouse.png',
  'story-03-clash.png',
  'story-04-dawn.png',
  'char-kaze.png',
  'char-garo.png',
  'char-terra.png',
  'char-pulse.png',
  'char-nyx.png',
  'char-volt.png',
  'hub-trophy.png',
  'hub-press.png',
];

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

async function assertZeroSelects(page, label) {
  const count = await page.evaluate(() => document.querySelectorAll('select').length);
  assert.equal(count, 0, `${label}: expected 0 native <select> elements, found ${count}`);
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
  // Confirm all 13 bespoke PNG assets are present in dist/art/
  for (const file of EXPECTED_ART_FILES) {
    const full = path.join(PROJECT_DIR, 'dist', 'art', file);
    assert.ok(fs.existsSync(full), `Missing built art asset: ${full}`);
  }
  console.log(`Art check OK: all ${EXPECTED_ART_FILES.length} PNGs present in dist/art/`);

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

    // Verify all 13 art files serve 200 over HTTP
    for (const file of EXPECTED_ART_FILES) {
      const res = await fetch(`${PREVIEW_URL}/art/${file}`);
      assert.equal(res.status, 200, `Art file /art/${file} returned HTTP ${res.status}`);
    }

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

    // Flow 0a: Title Screen (fresh, no save)
    await assertImagesLoaded(page, '[data-testid="title-screen"]', 'Title Screen');
    await checkNoViewportScroll(page, 'Title Screen 1440x900');
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(200);
    await checkNoViewportScroll(page, 'Title Screen 1280x800');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(200);
    console.log('Flow 0a OK: Title Screen clean at 1440x900 & 1280x800');

    // Flow 0b: 5-Act Story Cinema & Club Founding
    await page.locator('[data-testid="title-new-btn"]').click();
    await page.waitForSelector('[data-testid="story-screen"]');
    await page.waitForTimeout(300);
    for (let act = 1; act <= 4; act++) {
      await assertImagesLoaded(page, '[data-testid="story-screen"]', `Story Act ${act}`);
      await page.locator('[data-testid="story-next-btn"]').click();
      await page.waitForTimeout(250);
    }
    await page.waitForSelector('[data-testid="story-start-btn"]');
    await assertImagesLoaded(page, '[data-testid="story-screen"]', 'Story Act 5 (Founding)');
    await page.locator('[data-testid="story-screen"] input').first().fill('KIBOU RISING');
    await page.locator('[data-testid="story-start-btn"]').click();
    await page.waitForSelector('.hub');
    await page.waitForTimeout(500);
    console.log('Flow 0b OK: 5-Act Story Cinema completed and founded KIBOU RISING');

    // Flow 1: 日程進行 (Club Hub)
    await assertZeroSelects(page, 'Club Hub');
    await assertImagesLoaded(page, '.hub', 'Club Hub');
    const hubText = `${await page.locator('header').innerText()}\n${await page.locator('main').innerText()}`;
    assert.ok(hubText.includes('KIBOU RISING'), 'Expected underdog club KIBOU RISING');
    assert.ok(hubText.includes('Div.2'), 'Expected Div.2 start');
    assert.ok(hubText.includes('2,800'), `Expected starting cash ¥2,800万, got:\n${hubText.slice(0, 300)}`);
    assert.ok(hubText.includes('NEXT MATCH'), 'Expected NEXT MATCH panel');
    assert.ok(hubText.includes('SC NEWS'), 'Expected SC NEWS ticker');

    // Verify spotlight carousel switching [1] -> [2] -> [3] -> [1]
    await page.locator('[aria-label="2 CLUB PRESS"]').click();
    await page.waitForTimeout(200);
    const pressBg = await page.locator('.feature-art').getAttribute('style');
    assert.ok(pressBg?.includes('hub-press.png'), `Expected hub-press.png on slide 2, got ${pressBg}`);
    await page.screenshot({ path: path.join(ARTIFACTS_DIR, '01b-hub-press.png'), fullPage: false });

    await page.locator('[aria-label="3 META REPORT"]').click();
    await page.waitForTimeout(200);
    const patchBg = await page.locator('.feature-art').getAttribute('style');
    assert.ok(patchBg?.includes('story-02-clubhouse.png'), `Expected story-02-clubhouse.png on slide 3, got ${patchBg}`);

    await page.locator('[aria-label="1 MATCHDAY"]').click();
    await page.waitForTimeout(250);
    await checkNoOverflow(page, 'Club Hub 1440x900');
    await page.screenshot({ path: path.join(ARTIFACTS_DIR, '01-hub.png'), fullPage: false });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(150);
    await checkNoOverflow(page, 'Club Hub 1280x800');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(150);
    console.log('Flow 1 OK: Club Hub broadcast layout, spotlight carousel, 0 <select>, zero overflow');

    // Flow 2: チーム編成・育成 (Formation Pitch, Hero Stat Sheet, Visual Training & Tactics)
    await page.locator('header nav button', { hasText: 'チーム編成・育成' }).click();
    await page.waitForSelector('.squad-screen');
    await page.waitForTimeout(350);
    await assertZeroSelects(page, 'Squad Formation');
    await assertImagesLoaded(page, '.squad-screen', 'Squad Formation');
    assert.equal(await page.locator('.formation .fighter-node').count(), 4, 'Expected 4 starters on formation pitch');
    assert.ok((await page.locator('.reserve').count()) >= 1, 'Expected at least 1 bench reserve');

    // Click キャラ別特訓 tile & pick target character pill
    await page.locator('[aria-label="個別トレーニング"] button', { hasText: 'キャラ別特訓' }).click();
    await page.waitForTimeout(200);
    const targetPicker = page.locator('[aria-label="特訓キャラ"]');
    assert.ok(await targetPicker.isVisible(), 'Expected target character picker pills for キャラ別特訓');
    await targetPicker.locator('button', { hasText: 'テラ' }).click();
    await page.waitForTimeout(200);
    await assertImagesLoaded(page, '.squad-screen', 'Squad Formation (after char training)');

    // Capture formation & stat sheet before checking swap
    await checkNoOverflow(page, 'Squad Formation 1440x900');
    await page.screenshot({ path: path.join(ARTIFACTS_DIR, '02-squad-formation.png'), fullPage: true });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(150);
    await checkNoOverflow(page, 'Squad Formation 1280x800');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(150);

    // Test bench click-to-swap
    const benchPlayer = page.locator('.reserve').first();
    const benchName = (await benchPlayer.locator(':scope > b:not(.rating)').innerText()).trim();
    const firstNode = page.locator('.formation .fighter-node').first();
    const origStarterName = (await firstNode.locator('.node-tag b').innerText()).replace('★', '').trim();
    await benchPlayer.click();
    await page.waitForTimeout(150);
    await firstNode.click();
    await page.waitForTimeout(250);
    const swappedStarterName = (await page.locator('.formation .fighter-node').first().locator('.node-tag b').innerText()).replace('★', '').trim();
    assert.equal(swappedStarterName, benchName, `Expected starter swap to ${benchName}, got ${swappedStarterName}`);
    // Swap back so original lineup remains clean
    await page.locator('.reserve', { hasText: origStarterName }).click();
    await page.waitForTimeout(150);
    await page.locator('.formation .fighter-node').first().click();
    await page.waitForTimeout(200);

    // Switch to チーム戦術 sub-mode
    await page.locator('.squad-screen .career-tabs button', { hasText: 'チーム戦術' }).click();
    await page.waitForSelector('.tactic-board');
    await page.waitForTimeout(250);
    await assertZeroSelects(page, 'Squad Tactics (TacticsEditor)');
    await page.locator('[aria-label="戦術プリセット"] button').nth(2).click();
    await page.waitForTimeout(200);
    await checkNoOverflow(page, 'Squad Tactics 1440x900');
    await page.screenshot({ path: path.join(ARTIFACTS_DIR, '02b-squad-tactics.png'), fullPage: true });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(150);
    await checkNoOverflow(page, 'Squad Tactics 1280x800');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(150);
    console.log('Flow 2 OK: Formation pitch swap, Hero Stat Sheet, キャラ別特訓 pills, TacticsEditor 0 <select>');

    // Flow 3: スカウト・交渉 (Scouting, Transfers, Facilities & Coaches)
    await page.locator('header nav button', { hasText: 'スカウト・交渉' }).click();
    await page.waitForSelector('.prospect');
    await page.waitForTimeout(300);
    await assertZeroSelects(page, 'Market Scout');
    await assertImagesLoaded(page, 'main', 'Scout View');
    await page.locator('[aria-label="スカウト調査"]').first().click();
    await page.waitForTimeout(250);
    const scoutedText = await page.locator('main').innerText();
    assert.ok(scoutedText.includes('潜在能力') && scoutedText.includes('獲得する'), 'Scouting should reveal potential and enable signing');
    await checkNoOverflow(page, 'Market Scout 1440x900');
    await page.screenshot({ path: path.join(ARTIFACTS_DIR, '03-scout.png'), fullPage: true });

    await page.getByRole('button', { name: '移籍市場・オファー' }).click();
    await page.waitForTimeout(250);
    await assertZeroSelects(page, 'Market Transfers');
    assert.ok((await page.locator('main').innerText()).includes('出身選手の活躍'), 'Expected Alumni tracker section');
    await page.locator('[aria-label="所属で絞り込み"] button', { hasText: 'フリー選手' }).click();
    await page.waitForTimeout(150);
    await page.locator('[aria-label="所属で絞り込み"] button', { hasText: 'すべての所属' }).click();
    await page.waitForTimeout(150);
    await checkNoOverflow(page, 'Market Transfers 1440x900');

    await page.getByRole('button', { name: 'コーチ・施設・財務' }).click();
    await page.waitForTimeout(250);
    await assertZeroSelects(page, 'Market Facilities & Coaches');
    const upgradeBtn = page.getByRole('button', { name: /強化|アップグレード/ }).first();
    await upgradeBtn.click();
    await page.waitForTimeout(250);
    const opsText = await page.locator('main').innerText();
    assert.ok(opsText.includes('収支履歴') || opsText.includes('Lv'), 'Expected facilities and financial ledger');
    await checkNoOverflow(page, 'Market Facilities 1440x900');
    await page.screenshot({ path: path.join(ARTIFACTS_DIR, '03b-facilities.png'), fullPage: true });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(150);
    await checkNoOverflow(page, 'Market Facilities 1280x800');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(150);
    console.log('Flow 3 OK: Scouted prospect, checked Transfers & Alumni pills, upgraded facility, 0 <select>');

    // Flow 4: Official 4v4 Live Match -> Fast Forward -> Commit Round -> 第2節
    await page.locator('header nav button', { hasText: '日程進行' }).click();
    await page.waitForSelector('.advance');
    await page.waitForTimeout(200);
    await page.getByRole('button', { name: '試合をリアルタイム観戦' }).click();
    await page.waitForSelector('canvas.arena');
    await page.waitForTimeout(1600);
    await checkNoOverflow(page, 'Official Match 1440x900');
    const spectatorLabel = await page.locator('.match-label').innerText();
    assert.ok(spectatorLabel.includes('4 vs 4'), `Expected 4 vs 4 official match, got "${spectatorLabel}"`);

    await page.getByRole('button', { name: '結果まで早送り' }).click();
    await page.waitForSelector('dialog.post[open]', { timeout: 10000 });
    await page.waitForTimeout(250);
    const commitBtn = page.locator('dialog.post button', { hasText: '試合結果を確定して経営へ戻る' });
    assert.ok(await commitBtn.isVisible(), 'Expected official match commit button in PostMatchModal');
    await commitBtn.click();
    await page.waitForSelector('.hub', { timeout: 25000 });
    await page.waitForTimeout(700);
    const headerAfter = await page.locator('header').innerText();
    assert.ok(headerAfter.includes('第2節'), `Expected header to advance to 第2節, got:\n${headerAfter}`);
    console.log('Flow 4 OK: Official 4v4 live match committed, round advanced to 第2節');

    // Flow 5: リーグ・大会・記録
    await page.locator('header nav button', { hasText: 'リーグ・大会・記録' }).click();
    await page.waitForTimeout(300);
    await assertZeroSelects(page, 'World Domestic');
    const domesticText = await page.locator('main').innerText();
    assert.ok(domesticText.includes('Div.1') && domesticText.includes('Div.2') && domesticText.includes('国内リーグ日程'), 'Expected Div 1 & Div 2 standings and schedule');
    await checkNoOverflow(page, 'World Domestic 1440x900');

    await page.getByRole('button', { name: '国際大会・世界大会' }).click();
    await page.waitForTimeout(250);
    await assertZeroSelects(page, 'World Brackets');
    assert.ok((await page.locator('.cup-banner').count()) >= 1, 'Expected trophy cup banner on tournament view');
    assert.ok((await page.locator('main').innerText()).includes('Masters'), 'Expected Masters / Worlds bracket view');
    await checkNoOverflow(page, 'World Brackets 1440x900');
    await page.screenshot({ path: path.join(ARTIFACTS_DIR, '05-world-cup.png'), fullPage: true });

    await page.getByRole('button', { name: 'ランキング・歴代記録' }).click();
    await page.waitForTimeout(250);
    await assertZeroSelects(page, 'World Rankings');
    assert.ok((await page.locator('main').innerText()).includes('MVP'), 'Expected Player Rankings leaderboard');
    await checkNoOverflow(page, 'World Rankings 1440x900');
    await page.screenshot({ path: path.join(ARTIFACTS_DIR, '05b-rankings.png'), fullPage: true });
    console.log('Flow 5 OK: Standings, trophy cup brackets, and rankings clean with 0 <select>');

    // Flow 6: 観戦・ラボ & キャラ図鑑 + システム modal
    await page.locator('header nav button', { hasText: '観戦・ラボ' }).click();
    await page.waitForSelector('canvas.arena');
    await page.waitForTimeout(250);

    await page.locator('.sandbox-tabs button', { hasText: 'キャラ図鑑' }).click();
    await page.waitForSelector('.characters .character');
    await page.waitForTimeout(300);
    assert.equal(await page.locator('.characters .character').count(), 6, 'Expected 6 characters in Encyclopedia');
    await assertImagesLoaded(page, '.characters', 'Encyclopedia');
    await checkNoOverflow(page, 'Encyclopedia 1440x900');
    await page.screenshot({ path: path.join(ARTIFACTS_DIR, '06-encyclopedia.png'), fullPage: true });

    await page.locator('.sandbox-tabs button', { hasText: '編成・戦術ラボ' }).click();
    await page.waitForSelector('.scenarios');
    await page.locator('.sandbox-tabs button', { hasText: 'ルール・検証' }).click();
    await page.waitForSelector('section.batch');

    // Open システム modal from header
    await page.locator('header nav button', { hasText: 'システム' }).click();
    await page.waitForSelector('dialog[open]');
    await page.waitForTimeout(250);
    const modalText = await page.locator('dialog[open]').innerText();
    assert.ok(modalText.includes('タイトルへ') && modalText.includes('序章を再生'), 'Expected Title & Story Replay links inside System dialog');
    await page.screenshot({ path: path.join(ARTIFACTS_DIR, '06b-system-modal.png'), fullPage: false });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    console.log('Flow 6 OK: Encyclopedia (6 hero portraits), Team/Rules Labs, and System modal verified');

    // Flow 7: localStorage auto-save -> reload to Title Screen Continue showing 第2節
    await page.waitForTimeout(450);
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('[data-testid="title-screen"]');
    await page.waitForTimeout(400);
    const continueBtn = page.locator('[data-testid="title-continue-btn"]');
    assert.ok(await continueBtn.isVisible(), 'Expected Continue button on Title Screen after reload');
    const continueText = await continueBtn.innerText();
    assert.ok(continueText.includes('第2節'), `Expected Continue preview to show 第2節, got:\n${continueText}`);
    await continueBtn.click();
    await page.waitForSelector('.hub');
    await page.waitForTimeout(300);
    const reloadedHeader = await page.locator('header').innerText();
    assert.ok(reloadedHeader.includes('第2節'), `Expected persisted 第2節 after continuing, got:\n${reloadedHeader}`);
    console.log('Flow 7 OK: Reloaded to Title Screen with 第2節 save preview and resumed cleanly');

    assert.equal(consoleErrors.length, 0, `Console/HTTP errors:\n${consoleErrors.join('\n')}`);
    assert.equal(pageErrors.length, 0, `Page errors:\n${pageErrors.join('\n')}`);
    console.log('ALL STRIKE CLASH CONSOLE UI OVERHAUL E2E CHECKS PASSED.');
  } finally {
    if (browser) await browser.close();
    server.kill('SIGTERM');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
