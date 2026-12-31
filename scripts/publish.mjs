import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { GAMES } from '../games.config.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distGamesDir = path.join(rootDir, 'dist', 'games');
const portalThumbsDir = path.join(rootDir, 'portal', 'thumbs');
const verifyArtifactsDir = path.join(rootDir, '.verify-artifacts');

const LIVE_URL = 'https://jsdfojhas.takuto0o2020.workers.dev/';
const PORTAL_PATHS = [
  '.gitignore',
  'wrangler.jsonc',
  'package.json',
  'games.config.mjs',
  'ARCADE_README.md',
  'portal',
  'scripts',
];

function parseArgs(argv) {
  const opts = {
    all: false,
    skipThumbs: false,
    skipVerify: false,
    noPush: false,
    dryRun: false,
    message: null,
    slugs: [],
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--all') opts.all = true;
    else if (arg === '--skip-thumbs') opts.skipThumbs = true;
    else if (arg === '--skip-verify') opts.skipVerify = true;
    else if (arg === '--no-push') opts.noPush = true;
    else if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '-m' || arg === '--message') {
      const next = argv[i + 1];
      if (!next) throw new Error(`Missing commit message after ${arg}`);
      opts.message = next;
      i += 1;
    } else if (arg.startsWith('--')) {
      throw new Error(`Unknown option: ${arg}`);
    } else {
      opts.slugs.push(arg);
    }
  }

  return opts;
}

function run(cmd, args, { env = process.env } = {}) {
  console.log(`\n[publish] $ ${cmd} ${args.join(' ')}`);
  execFileSync(cmd, args, { cwd: rootDir, stdio: 'inherit', env });
}

function runCapture(cmd, args, { env = process.env } = {}) {
  return execFileSync(cmd, args, { cwd: rootDir, encoding: 'utf8', env }).trim();
}

function getChangedPaths() {
  const raw = execFileSync('git', ['status', '--porcelain', '-uall'], {
    cwd: rootDir,
    encoding: 'utf8',
  });
  const paths = [];
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    let filePath = line.slice(3).trim();
    if (filePath.includes(' -> ')) {
      filePath = filePath.split(' -> ').pop().trim();
    }
    if (filePath.startsWith('"') && filePath.endsWith('"')) {
      filePath = filePath.slice(1, -1);
    }
    paths.push(filePath);
  }
  return paths;
}

function isPortalPath(relPath) {
  return PORTAL_PATHS.some((p) => relPath === p || relPath.startsWith(`${p}/`));
}

function checkViteBase(game) {
  if (game.type !== 'vite') return;
  const gameDir = path.join(rootDir, game.dir);
  const candidates = ['vite.config.ts', 'vite.config.js', 'vite.config.mjs'];
  const configPath = candidates.map((name) => path.join(gameDir, name)).find((p) => fs.existsSync(p));
  if (!configPath) {
    throw new Error(`Missing Vite config for "${game.slug}" in ${gameDir}`);
  }
  const content = fs.readFileSync(configPath, 'utf8');
  if (!/\bbase\s*:/.test(content)) {
    throw new Error(
      `Game "${game.slug}" (${path.relative(rootDir, configPath)}) is missing "base: './',". Please add it so subpath hosting works.`,
    );
  }
}

function aheadCommitCount() {
  try {
    const out = runCapture('git', ['rev-list', '--count', 'origin/main..HEAD']);
    return Number(out) || 0;
  } catch {
    return 0;
  }
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const gamesBySlug = new Map(GAMES.map((g) => [g.slug, g]));

  for (const slug of opts.slugs) {
    if (!gamesBySlug.has(slug)) {
      throw new Error(`Unknown game slug "${slug}". Known: ${GAMES.map((g) => g.slug).join(', ')}`);
    }
  }

  for (const game of GAMES) {
    checkViteBase(game);
  }

  const changedPaths = getChangedPaths();
  const detectedGameSlugs = new Set();
  let portalChanged = false;

  for (const rel of changedPaths) {
    if (isPortalPath(rel)) portalChanged = true;
    for (const game of GAMES) {
      if (rel === game.dir || rel.startsWith(`${game.dir}/`)) {
        detectedGameSlugs.add(game.slug);
      }
    }
  }

  const missingDistSlugs = GAMES.filter(
    (g) => !fs.existsSync(path.join(distGamesDir, g.slug, 'index.html')),
  ).map((g) => g.slug);

  const missingThumbSlugs = GAMES.filter(
    (g) => !fs.existsSync(path.join(portalThumbsDir, `${g.slug}.png`)),
  ).map((g) => g.slug);

  const buildSet = new Set(missingDistSlugs);
  const thumbSet = new Set(missingThumbSlugs);

  if (opts.all) {
    GAMES.forEach((g) => {
      buildSet.add(g.slug);
      thumbSet.add(g.slug);
    });
  } else if (opts.slugs.length > 0) {
    opts.slugs.forEach((slug) => {
      buildSet.add(slug);
      thumbSet.add(slug);
    });
  } else {
    detectedGameSlugs.forEach((slug) => {
      buildSet.add(slug);
      thumbSet.add(slug);
    });
  }

  const buildSlugs = GAMES.map((g) => g.slug).filter((s) => buildSet.has(s));
  const thumbSlugs = opts.skipThumbs ? [] : GAMES.map((g) => g.slug).filter((s) => thumbSet.has(s));
  const fullBuild = opts.all || buildSlugs.length === GAMES.length;

  console.log('[publish] Summary:');
  console.log(`  Registered games : ${GAMES.length}`);
  console.log(`  Changed games    : ${detectedGameSlugs.size ? Array.from(detectedGameSlugs).join(', ') : '(none)'}`);
  console.log(`  Portal changed   : ${portalChanged ? 'yes' : 'no'}`);
  console.log(`  Build target     : ${fullBuild ? 'ALL (clean build)' : buildSlugs.length ? buildSlugs.join(', ') : portalChanged ? 'portal-only' : '(none)'}`);
  console.log(`  Thumb capture    : ${opts.skipThumbs ? '(skipped)' : thumbSlugs.length ? thumbSlugs.join(', ') : '(none)'}`);
  console.log(`  Verify E2E       : ${opts.skipVerify ? 'skip' : 'yes'}`);
  console.log(`  Git push         : ${opts.noPush ? 'skip' : 'origin main'}`);

  const stagePaths = [
    ...PORTAL_PATHS.filter((p) => fs.existsSync(path.join(rootDir, p))),
    ...GAMES.map((g) => g.dir).filter((d) => fs.existsSync(path.join(rootDir, d))),
  ];

  const defaultMessage =
    detectedGameSlugs.size > 0
      ? `Update arcade: ${Array.from(detectedGameSlugs).sort().join(', ')}`
      : opts.slugs.length > 0
        ? `Update arcade: ${opts.slugs.join(', ')}`
        : 'Update arcade portal';
  const commitMessage = opts.message || defaultMessage;

  if (opts.dryRun) {
    console.log(`\n[publish] (dry-run) Would stage: ${stagePaths.join(', ')}`);
    console.log(`[publish] (dry-run) Commit message: "${commitMessage}"`);
    return;
  }

  // 1. Build
  if (fullBuild) {
    run('node', ['scripts/build-site.mjs']);
  } else if (buildSlugs.length > 0) {
    run('node', ['scripts/build-site.mjs', ...buildSlugs]);
  } else if (portalChanged) {
    run('node', ['scripts/build-site.mjs', '--portal-only']);
  } else {
    console.log('\n[publish] No build needed.');
  }

  // 2. Capture thumbnails & refresh manifest
  if (thumbSlugs.length > 0) {
    run('node', ['scripts/capture-thumbs.mjs', ...thumbSlugs]);
    run('node', ['scripts/build-site.mjs', '--portal-only']);
  }

  // 3. Verify portal & all games
  if (!opts.skipVerify) {
    run('node', ['scripts/verify-portal.mjs']);
    fs.rmSync(verifyArtifactsDir, { recursive: true, force: true });
  }

  // 4. Stage only registered arcade & game paths
  run('git', ['add', '--', ...stagePaths]);

  let hasStagedChanges = false;
  try {
    execFileSync('git', ['diff', '--cached', '--quiet'], { cwd: rootDir });
  } catch {
    hasStagedChanges = true;
  }

  if (hasStagedChanges) {
    run('git', ['commit', '-m', commitMessage]);
  } else {
    console.log('\n[publish] No changes to commit.');
  }

  // 5. Push to origin main
  if (!opts.noPush) {
    const ahead = aheadCommitCount();
    if (ahead > 0 || hasStagedChanges) {
      run('git', ['push', 'origin', 'main'], {
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
      });
      console.log(`\n[publish] Pushed to origin/main! Cloudflare will auto-deploy shortly:\n  ${LIVE_URL}`);
    } else {
      console.log('\n[publish] Already up to date with origin/main.');
    }
  } else {
    console.log('\n[publish] Local commit complete (--no-push).');
  }
}

main();
