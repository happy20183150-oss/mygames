import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { CATEGORIES, GAMES, PLATFORMS } from '../games.config.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const portalDir = path.join(rootDir, 'portal');
const distDir = path.join(rootDir, 'dist');
const distGamesDir = path.join(distDir, 'games');

const SKIP_DIRS = new Set(['node_modules', 'dist', 'tests', 'test', '.git', 'artifacts']);
const TRACKED_NAMES = new Set(['src', 'js', 'public', 'index.html', 'style.css', 'package.json', 'vite.config.ts', 'vite.config.js']);
const PORTAL_FILES = ['index.html', 'styles.css', 'app.js', 'arcade-back.js'];

function latestMtimeMs(targetPath) {
  if (!fs.existsSync(targetPath)) return 0;
  const stat = fs.statSync(targetPath);
  if (!stat.isDirectory()) return stat.mtimeMs;

  let max = 0;
  for (const entry of fs.readdirSync(targetPath, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const childMax = latestMtimeMs(path.join(targetPath, entry.name));
    if (childMax > max) max = childMax;
  }
  return max;
}

function getGameUpdatedAt(game) {
  const gameDir = path.join(rootDir, game.dir);
  let maxMs = 0;
  for (const name of TRACKED_NAMES) {
    const candidate = path.join(gameDir, name);
    const mtime = latestMtimeMs(candidate);
    if (mtime > maxMs) maxMs = mtime;
  }
  return new Date(maxMs || Date.now()).toISOString();
}

const DEFAULT_FAVICON_TAG =
  `<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='14' fill='%23070812' stroke='%2300f5ff' stroke-width='4'/%3E%3Cpath d='M18 42V22h8l12 14V22h8v20h-8L26 28v14z' fill='%23ff2a9d'/%3E%3C/svg%3E" />`;

function injectBackPill(game) {
  const indexPath = path.join(distGamesDir, game.slug, 'index.html');
  if (!fs.existsSync(indexPath)) return;

  let html = fs.readFileSync(indexPath, 'utf8');
  let changed = false;

  if (!/rel=["'](?:shortcut )?icon["']/i.test(html)) {
    html = /<\/head>/i.test(html)
      ? html.replace(/<\/head>/i, `    ${DEFAULT_FAVICON_TAG}\n  </head>`)
      : `${DEFAULT_FAVICON_TAG}\n${html}`;
    changed = true;
  }

  if (!html.includes('arcade-back.js')) {
    const scriptTag = `<script src="../../arcade-back.js" data-game-slug="${game.slug}" data-pos="${game.backPos || 'bottom-left'}" defer></script>`;
    html = /<\/body>/i.test(html)
      ? html.replace(/<\/body>/i, `  ${scriptTag}\n</body>`)
      : `${html}\n${scriptTag}\n`;
    changed = true;
  }

  if (changed) {
    fs.writeFileSync(indexPath, html, 'utf8');
  }
}

function buildGame(game) {
  const gameDir = path.join(rootDir, game.dir);
  const outDir = path.join(distGamesDir, game.slug);

  if (!fs.existsSync(gameDir)) {
    throw new Error(`Game directory not found: ${gameDir}`);
  }

  console.log(`\n[build] ${game.cabinetNo} ${game.slug} (${game.type})`);
  fs.rmSync(outDir, { recursive: true, force: true });

  if (game.type === 'vite') {
    const nodeModulesDir = path.join(gameDir, 'node_modules');
    if (!fs.existsSync(nodeModulesDir)) {
      console.log(`[build] Installing dependencies for ${game.slug} via npm ci...`);
      execFileSync('npm', ['ci'], { cwd: gameDir, stdio: 'inherit' });
    }
    execFileSync('npm', ['run', 'build'], { cwd: gameDir, stdio: 'inherit' });

    const gameDist = path.join(gameDir, 'dist');
    if (!fs.existsSync(gameDist)) {
      throw new Error(`Expected Vite build output not found: ${gameDist}`);
    }
    fs.cpSync(gameDist, outDir, { recursive: true });
  } else if (game.type === 'static') {
    fs.mkdirSync(outDir, { recursive: true });
    for (const item of game.copyItems) {
      const srcPath = path.join(gameDir, item);
      if (!fs.existsSync(srcPath)) {
        throw new Error(`Static game item not found: ${srcPath}`);
      }
      fs.cpSync(srcPath, path.join(outDir, item), { recursive: true });
    }
  } else {
    throw new Error(`Unsupported game type "${game.type}" for ${game.slug}`);
  }

  injectBackPill(game);
}

function syncPortal() {
  fs.mkdirSync(distDir, { recursive: true });
  for (const file of PORTAL_FILES) {
    const src = path.join(portalDir, file);
    if (!fs.existsSync(src)) {
      throw new Error(`Missing portal file: ${src}`);
    }
    fs.copyFileSync(src, path.join(distDir, file));
  }

  const portalThumbsDir = path.join(portalDir, 'thumbs');
  const distThumbsDir = path.join(distDir, 'thumbs');
  if (fs.existsSync(portalThumbsDir)) {
    fs.rmSync(distThumbsDir, { recursive: true, force: true });
    fs.cpSync(portalThumbsDir, distThumbsDir, { recursive: true });
  }

  const manifest = {
    generatedAt: new Date().toISOString(),
    categories: CATEGORIES,
    platforms: PLATFORMS,
    games: GAMES.map((game) => {
      const thumbPath = path.join(distDir, 'thumbs', `${game.slug}.png`);
      return {
        slug: game.slug,
        cabinetNo: game.cabinetNo,
        title: game.title,
        subtitle: game.subtitle,
        genre: game.genre,
        platform: game.platform,
        category: game.category,
        status: game.status,
        statusNote: game.statusNote || null,
        description: game.description,
        controls: game.controls,
        device: game.device,
        storageKey: game.storageKey,
        accent: game.accent,
        accent2: game.accent2,
        url: `./games/${game.slug}/`,
        thumbUrl: `./thumbs/${game.slug}.png`,
        hasThumb: fs.existsSync(thumbPath),
        updatedAt: getGameUpdatedAt(game),
      };
    }),
  };

  fs.writeFileSync(path.join(distDir, 'games-manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  fs.writeFileSync(path.join(distDir, '.nojekyll'), '', 'utf8');
}

function main() {
  const args = process.argv.slice(2);
  const portalOnly = args.includes('--portal-only');
  const requestedSlugs = args.filter((arg) => !arg.startsWith('--'));
  const gamesBySlug = new Map(GAMES.map((g) => [g.slug, g]));

  if (portalOnly) {
    console.log('[build] Refreshing portal files and manifest only...');
    syncPortal();
    for (const game of GAMES) injectBackPill(game);
    console.log('[build] Portal refresh complete.');
    return;
  }

  if (requestedSlugs.length > 0) {
    for (const slug of requestedSlugs) {
      if (!gamesBySlug.has(slug)) {
        const known = GAMES.map((g) => g.slug).join(', ');
        throw new Error(`Unknown game slug "${slug}". Known slugs: ${known}`);
      }
    }
    fs.mkdirSync(distGamesDir, { recursive: true });
    for (const slug of requestedSlugs) {
      buildGame(gamesBySlug.get(slug));
    }
    syncPortal();
    for (const game of GAMES) injectBackPill(game);
    console.log(`\n[build] Rebuilt selected games: ${requestedSlugs.join(', ')}`);
    return;
  }

  console.log('[build] Clean-building all games and arcade portal into dist/...');
  fs.rmSync(distDir, { recursive: true, force: true });
  fs.mkdirSync(distGamesDir, { recursive: true });

  for (const game of GAMES) {
    buildGame(game);
  }
  syncPortal();
  console.log('\n[build] Full arcade build complete -> dist/');
}

main();
