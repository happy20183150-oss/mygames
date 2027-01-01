import type { ClerkThemeId, StageDef } from '../shared';
import {
  CREAM,
  FONT_BODY,
  INK,
  TAU,
  blob,
  ellipse,
  halftone,
  hash,
  ink,
  line,
  poly,
  roundRect,
  sparkle,
  text,
  type Ctx,
} from './draw';

/**
 * Store geometry in "scene units": origin = floor centre between the two actors,
 * +x right, -y up. The visible extents vary per aspect ratio.
 */
export interface StoreLayout {
  left: number;
  right: number;
  top: number;
  bottom: number;
  ceiling: number;
  heroX: number;
  clerkX: number;
  counterX: number;
  doorL: number;
  doorR: number;
}

export const COUNTER_TOP = -205;
export const WALL_BASE = -92;
const DOOR_TOP = -480;

interface Palette {
  wall: string;
  wallDot: string;
  floorA: string;
  floorB: string;
  counter: string;
  counterDark: string;
  shelf: string;
  sky: [string, string, string];
  light: string;
  glow: string;
  bands: [string, string, string];
  sign: string;
}

export const PALETTES: Record<ClerkThemeId, Palette> = {
  'night-parttimer': {
    wall: '#c9f2de', wallDot: '#a4e3c6', floorA: '#f3fbf6', floorB: '#cfeadd',
    counter: '#00b86b', counterDark: '#008f55', shelf: '#0b7a4d',
    sky: ['#0d1440', '#2a3a8c', '#5b61c4'], light: '#f4fff9', glow: '#ffffff',
    bands: ['#00b86b', '#ff7a18', '#1d4ed8'], sign: '#ffffff',
  },
  'veteran-auntie': {
    wall: '#ffe6bd', wallDot: '#ffd391', floorA: '#fff8ea', floorB: '#fbdcae',
    counter: '#f97316', counterDark: '#c2540a', shelf: '#b4530d',
    sky: ['#ff5f57', '#ff9a4d', '#ffd97a'], light: '#fff7dd', glow: '#fff6cf',
    bands: ['#f97316', '#facc15', '#00b86b'], sign: '#ffffff',
  },
  'detective-student': {
    wall: '#5f7fc4', wallDot: '#4d6cb2', floorA: '#b9c9ec', floorB: '#8fa6d8',
    counter: '#1e3a8a', counterDark: '#152a68', shelf: '#172554',
    sky: ['#070b24', '#172a63', '#3c5bb0'], light: '#dfeaff', glow: '#cfe0ff',
    bands: ['#2563eb', '#06b6d4', '#facc15'], sign: '#eef4ff',
  },
  'konbini-manager': {
    wall: '#ffb38a', wallDot: '#ff9a66', floorA: '#ffe7c4', floorB: '#f6b98a',
    counter: '#c81e1e', counterDark: '#8f1313', shelf: '#7f1d1d',
    sky: ['#2a0710', '#7a1420', '#e0532a'], light: '#fff0c9', glow: '#ffe49a',
    bands: ['#dc2626', '#f59e0b', '#111827'], sign: '#fff7e0',
  },
  'ai-judge': {
    wall: '#5a2fc2', wallDot: '#7447e0', floorA: '#8b6bf0', floorB: '#4b2aa8',
    counter: '#2b1573', counterDark: '#1b0c50', shelf: '#1d0f57',
    sky: ['#0a0630', '#3b0f8f', '#ff3fb4'], light: '#c9fbff', glow: '#7df3ff',
    bands: ['#06b6d4', '#ff3fb4', '#7c3aed'], sign: '#12083d',
  },
};

const PACK_COLORS = ['#e11d48', '#1d4ed8', '#ffffff', '#00b86b', '#facc15', '#111827', '#ff7a18', '#7dd3fc', '#a855f7', '#d6b36a'];

function drawPack(ctx: Ctx, x: number, y: number, w: number, h: number, n: number): void {
  const base = PACK_COLORS[(n * 7 + 3) % PACK_COLORS.length]!;
  const accent = PACK_COLORS[(n * 3 + 1) % PACK_COLORS.length]!;
  roundRect(ctx, x, y, w, h, 2, base, 2);
  ctx.fillStyle = accent === base ? '#ffffff' : accent;
  if (n % 3 === 0) ctx.fillRect(x + 1, y + h * 0.42, w - 2, h * 0.22);
  else if (n % 3 === 1) {
    ctx.beginPath();
    ctx.moveTo(x + 1, y + 1);
    ctx.lineTo(x + w - 1, y + 1);
    ctx.lineTo(x + w / 2, y + h * 0.52);
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.arc(x + w / 2, y + h * 0.45, w * 0.24, 0, TAU);
    ctx.fill();
  }
}

function drawPackWall(ctx: Ctx, L: StoreLayout, pal: Palette): void {
  const x0 = L.doorR + 34;
  const x1 = L.right + 30;
  const bottom = -262;
  const roomH = bottom - (L.ceiling + 82);
  // Shrink the packs until all 40 numbers fit between the counter and the sign.
  let k = 1;
  let cols = 0;
  let rows = 0;
  for (; k > 0.5; k -= 0.05) {
    cols = Math.max(4, Math.floor((x1 - x0 - 16) / (47 * k)));
    rows = Math.ceil(40 / cols);
    if (rows * 62 * k <= roomH) break;
  }
  const cellW = 47 * k;
  const cellH = 62 * k;
  const shown = Math.max(rows, Math.min(Math.floor(roomH / cellH), 6));
  const top = bottom - shown * cellH;
  roundRect(ctx, x0, top - 14, x1 - x0, shown * cellH + 26, 8, pal.shelf, 5);
  for (let r = 0; r < shown; r += 1) {
    const sy = top + r * cellH;
    ctx.fillStyle = 'rgba(255,255,255,.14)';
    ctx.fillRect(x0 + 6, sy, x1 - x0 - 12, cellH - 16 * k);
    for (let c = 0; c < cols; c += 1) {
      const n = r * cols + c + 1;
      ctx.save();
      ctx.translate(x0 + 11 + c * cellW, sy);
      ctx.scale(k, k);
      if (n <= 40) {
        drawPack(ctx, 4, 5, 15, 39, n);
        drawPack(ctx, 20, 5, 15, 39, n);
        roundRect(ctx, 6, 40, 28, 16, 3, n === 38 ? '#facc15' : '#ffffff', 2);
        text(ctx, String(n), 20, 48.5, 12, { font: FONT_BODY });
      } else {
        // Overflow slots: the shop ran out of brands and stocked cocoa candy.
        roundRect(ctx, 5, 9, 30, 35, 3, '#6b3a1e', 2);
        text(ctx, 'ココア', 20, 26, 8.5, { fill: '#ffe6bd', font: FONT_BODY });
      }
      ctx.restore();
    }
    ctx.fillStyle = INK;
    ctx.fillRect(x0 + 4, sy + cellH - 6 * k, x1 - x0 - 8, 3);
  }
}

function drawSky(ctx: Ctx, L: StoreLayout, theme: ClerkThemeId, pal: Palette): void {
  const { doorL: x0, doorR: x1 } = L;
  const w = x1 - x0;
  const g = ctx.createLinearGradient(0, DOOR_TOP, 0, WALL_BASE);
  g.addColorStop(0, pal.sky[0]);
  g.addColorStop(0.6, pal.sky[1]);
  g.addColorStop(1, pal.sky[2]);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, DOOR_TOP, w, WALL_BASE - DOOR_TOP);
  ctx.clip();
  ctx.fillStyle = g;
  ctx.fillRect(x0, DOOR_TOP, w, WALL_BASE - DOOR_TOP);
  const moonX = x0 + w * 0.16;
  if (theme === 'veteran-auntie') {
    ellipse(ctx, x0 + w * 0.2, -250, 52, 52, '#fff1a8', 4);
    halftone(ctx, x0, -330, w, 240, 'rgba(255,255,255,.35)', 15, 'down', 6);
    line(ctx, [[x0 + w * 0.8, -400], [x0 + w * 0.84, -392], [x0 + w * 0.88, -402]], 4);
    line(ctx, [[x0 + w * 0.68, -430], [x0 + w * 0.71, -424], [x0 + w * 0.74, -431]], 3);
  } else {
    for (let i = 0; i < 26; i += 1) {
      const sx = x0 + hash(i * 3.1) * w;
      const sy = DOOR_TOP + hash(i * 7.7) * 230;
      if (i % 5 === 0) sparkle(ctx, sx, sy, 7, '#fff6b8', 0);
      else ellipse(ctx, sx, sy, 2, 2, '#ffffff', 0);
    }
    ellipse(ctx, moonX, -410, 30, 30, theme === 'konbini-manager' ? '#ff8a4c' : '#ffe98a', 4);
    ellipse(ctx, moonX + 12, -417, 24, 24, pal.sky[0], 0);
  }
  // Danchi / city silhouettes with a few lit windows.
  const sil = theme === 'ai-judge' ? '#17064a' : theme === 'veteran-auntie' ? '#8c2f39' : '#0a1030';
  for (let i = 0; i < 9; i += 1) {
    const bw = 34 + hash(i + 2) * 34;
    const bh = 60 + hash(i * 2.2 + 5) * 130;
    const bx = x0 + (i / 8) * w - 20;
    ctx.fillStyle = sil;
    ctx.fillRect(bx, WALL_BASE - bh, bw, bh);
    for (let k = 0; k < 8; k += 1) {
      if (hash(i * 11 + k) < 0.45) continue;
      ctx.fillStyle = theme === 'ai-judge' ? (k % 2 ? '#22e6ff' : '#ff4fc0') : '#ffd75e';
      ctx.fillRect(bx + 7 + (k % 2) * 15, WALL_BASE - bh + 12 + Math.floor(k / 2) * 22, 8, 10);
    }
  }
  ctx.restore();
}

function drawFridge(ctx: Ctx, L: StoreLayout): void {
  const x1 = L.doorL - 30;
  const x0 = L.left - 40;
  if (x1 - x0 < 60) return;
  const top = -486;
  roundRect(ctx, x0, top, x1 - x0, WALL_BASE - top, 8, '#e8f6ff', 6);
  roundRect(ctx, x0 + 8, top + 8, x1 - x0 - 16, 42, 4, '#1d4ed8', 4);
  text(ctx, 'つめた〜い', Math.max(L.left + 90, (x0 + x1) / 2), top + 31, 23, { fill: '#ffffff' });
  const cans = ['#00b86b', '#ff7a18', '#e11d48', '#38bdf8', '#6b3a1e', '#facc15', '#ffffff'];
  for (let r = 0; r < 4; r += 1) {
    const sy = top + 62 + r * 82;
    ctx.fillStyle = '#b9e3fb';
    ctx.fillRect(x0 + 8, sy, x1 - x0 - 16, 72);
    for (let x = x1 - 38; x > L.left - 30; x -= 27) {
      const c = cans[Math.floor(hash(x + r * 31) * cans.length)]!;
      roundRect(ctx, x, sy + 22, 20, 46, 6, c, 3);
      roundRect(ctx, x + 5, sy + 10, 10, 14, 3, '#f8fafc', 2.5);
      ctx.fillStyle = 'rgba(255,255,255,.55)';
      ctx.fillRect(x + 4, sy + 30, 4, 26);
    }
    ctx.fillStyle = INK;
    ctx.fillRect(x0 + 4, sy + 70, x1 - x0 - 8, 4);
  }
  ctx.globalAlpha = 0.35;
  poly(ctx, [[x1 - 60, top + 56], [x1 - 30, top + 56], [x1 - 150, WALL_BASE - 6], [x1 - 190, WALL_BASE - 6]], '#ffffff', 0);
  ctx.globalAlpha = 1;
}

function poster(ctx: Ctx, x: number, y: number, w: number, h: number, rot: number, bg: string, l1: string, l2: string): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  roundRect(ctx, -w / 2, -h / 2, w, h, 4, bg, 4);
  text(ctx, l1, 0, -h * 0.14, h * 0.3, { fill: '#ffffff', stroke: INK, lw: 5, font: FONT_BODY });
  text(ctx, l2, 0, h * 0.26, h * 0.21, { fill: '#fff7ae', stroke: INK, lw: 3.5, font: FONT_BODY });
  ctx.restore();
}

/** Everything behind the clerk that never moves. Rendered once into an offscreen cache. */
export function drawStoreBack(ctx: Ctx, L: StoreLayout, stage: StageDef): void {
  const theme = stage.clerkTheme;
  const pal = PALETTES[theme];
  const W = L.right - L.left;

  // Wall
  ctx.fillStyle = pal.wall;
  ctx.fillRect(L.left, L.top, W, L.bottom - L.top);
  halftone(ctx, L.left, L.ceiling, W, WALL_BASE - L.ceiling, pal.wallDot, 26, 'up', 10);

  // Ceiling slab in perspective with fluorescent strips
  ctx.fillStyle = theme === 'ai-judge' ? '#1a0b52' : theme === 'detective-student' ? '#2f4a92' : '#f8fafc';
  ctx.fillRect(L.left, L.top, W, L.ceiling - L.top);
  if (L.ceiling - L.top > 14) {
    const depth = L.ceiling - L.top;
    for (let i = -3; i <= 3; i += 1) {
      const nx = i * 230;
      const k = 1 + depth / 420;
      poly(
        ctx,
        [[nx - 62, L.ceiling - depth * 0.14], [nx + 62, L.ceiling - depth * 0.14], [nx * k + 90 * k, L.ceiling - depth * 0.62], [nx * k - 90 * k, L.ceiling - depth * 0.62]],
        pal.light,
        4,
      );
    }
  }

  // Store fascia with the tri-colour stripes
  const signH = 64;
  ctx.fillStyle = pal.sign;
  ctx.fillRect(L.left, L.ceiling, W, signH);
  pal.bands.forEach((c, i) => {
    ctx.fillStyle = c;
    ctx.fillRect(L.left, L.ceiling + signH - 21 + i * 7, W, 7);
  });
  line(ctx, [[L.left - 9, L.ceiling], [L.right + 9, L.ceiling]], 5);
  line(ctx, [[L.left - 9, L.ceiling + signH], [L.right + 9, L.ceiling + signH]], 5);
  text(ctx, stage.storeName, (L.heroX + L.clerkX) / 2, L.ceiling + 23, 31, {
    font: FONT_BODY,
    fill: theme === 'ai-judge' ? '#7df3ff' : stage.accentColor,
  });

  drawFridge(ctx, L);
  drawSky(ctx, L, theme, pal);
  drawPackWall(ctx, L, pal);

  // Themed wall dressing in whatever gap is left above the pack shelf
  const gapY = L.ceiling + 118;
  if (theme === 'konbini-manager') {
    poster(ctx, L.doorR + 4, -530, 118, 74, -0.05, '#111827', '接客道', '声・圧・眉');
  } else if (theme === 'detective-student') {
    poster(ctx, L.doorR + 4, -530, 112, 70, 0.05, '#7c3aed', '容疑者募集', '時給1,100円');
  } else if (theme === 'veteran-auntie') {
    poster(ctx, L.doorR + 4, -530, 112, 70, -0.05, '#00b86b', '盆おどり', '町内会 必着');
  } else if (theme === 'ai-judge') {
    ctx.strokeStyle = 'rgba(125,243,255,.35)';
    ctx.lineWidth = 2;
    for (let x = Math.ceil(L.left / 60) * 60; x < L.right; x += 60) {
      ctx.beginPath();
      ctx.moveTo(x, L.ceiling + signH);
      ctx.lineTo(x, Math.min(gapY + 40, DOOR_TOP));
      ctx.stroke();
    }
  } else {
    poster(ctx, L.doorR + 4, -530, 112, 70, 0.05, '#ff7a18', '肉まん', '今なら熱い');
  }

  // Skirting + checker floor in perspective
  ctx.fillStyle = pal.floorA;
  ctx.fillRect(L.left, WALL_BASE, W, L.bottom - WALL_BASE);
  const vanish = -420;
  const xAt = (u: number, y: number): number => u * ((y - vanish) / (0 - vanish));
  const rowsY: number[] = [WALL_BASE];
  let step = 26;
  for (let y = WALL_BASE; y < L.bottom; ) {
    y += step;
    step *= 1.35;
    rowsY.push(y);
  }
  ctx.fillStyle = pal.floorB;
  const reach = Math.ceil(Math.max(-L.left, L.right) / 70) + 2;
  for (let r = 0; r < rowsY.length - 1; r += 1) {
    const a = rowsY[r]!;
    const b = rowsY[r + 1]!;
    for (let c = -reach; c < reach; c += 1) {
      if ((c + r) % 2 === 0) continue;
      ctx.beginPath();
      ctx.moveTo(xAt(c * 90, a), a);
      ctx.lineTo(xAt((c + 1) * 90, a), a);
      ctx.lineTo(xAt((c + 1) * 90, b), b);
      ctx.lineTo(xAt(c * 90, b), b);
      ctx.fill();
    }
  }
  ctx.fillStyle = pal.counterDark;
  ctx.fillRect(L.left, WALL_BASE - 10, L.doorL - L.left, 10);
  line(ctx, [[L.left, WALL_BASE], [L.right, WALL_BASE]], 5);

  // Door mat
  poly(
    ctx,
    [[L.doorL + 40, WALL_BASE + 8], [L.doorR - 30, WALL_BASE + 8], [L.doorR - 6, WALL_BASE + 44], [L.doorL + 6, WALL_BASE + 44]],
    pal.bands[2],
    4,
  );
}

/** Sliding glass panels; `open` 0..1 */
export function drawDoor(ctx: Ctx, L: StoreLayout, open: number): void {
  const { doorL, doorR } = L;
  const mid = (doorL + doorR) / 2;
  const half = (doorR - doorL) / 2;
  const slide = open * half * 0.86;
  ctx.save();
  ctx.beginPath();
  ctx.rect(doorL, DOOR_TOP, doorR - doorL, WALL_BASE - DOOR_TOP);
  ctx.clip();
  for (const dir of [-1, 1]) {
    const x0 = dir < 0 ? doorL - slide : mid + slide;
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = '#e0f7ff';
    ctx.fillRect(x0, DOOR_TOP, half, WALL_BASE - DOOR_TOP);
    ctx.globalAlpha = 0.25;
    poly(ctx, [[x0 + half * 0.55, DOOR_TOP], [x0 + half * 0.8, DOOR_TOP], [x0 + half * 0.4, WALL_BASE], [x0 + half * 0.15, WALL_BASE]], '#ffffff', 0);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 16;
    ctx.strokeRect(x0 + 4, DOOR_TOP + 4, half - 8, WALL_BASE - DOOR_TOP - 8);
    ctx.strokeStyle = '#dbe4ee';
    ctx.lineWidth = 8;
    ctx.strokeRect(x0 + 4, DOOR_TOP + 4, half - 8, WALL_BASE - DOOR_TOP - 8);
    roundRect(ctx, x0 + half / 2 - 24, -214, 48, 20, 5, dir < 0 ? '#ff7a18' : '#00b86b', 3);
    text(ctx, '自動', x0 + half / 2, -203.5, 13, { fill: '#fff', font: FONT_BODY });
  }
  ctx.restore();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 6;
  ctx.strokeRect(doorL, DOOR_TOP, doorR - doorL, WALL_BASE - DOOR_TOP);
  roundRect(ctx, mid - 48, DOOR_TOP - 20, 96, 26, 8, '#111827', 0);
  ellipse(ctx, mid - 30, DOOR_TOP - 7, 6, 6, open > 0.1 ? '#4ade80' : '#ef4444', 0);
  text(ctx, '出入口', mid + 10, DOOR_TOP - 6, 14, { fill: '#fff', font: FONT_BODY });
}

/** Live ambience behind the clerk (hologram rings, light flicker). */
export function drawAmbience(ctx: Ctx, L: StoreLayout, theme: ClerkThemeId, t: number): void {
  if (theme === 'ai-judge') {
    ctx.save();
    ctx.translate(L.clerkX, -360);
    for (let i = 0; i < 4; i += 1) {
      const p = (t * 0.00025 + i / 4) % 1;
      ctx.globalAlpha = (1 - p) * 0.75;
      ctx.strokeStyle = i % 2 ? '#ff4fc0' : '#36e9ff';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.ellipse(0, 0, 70 + p * 190, 40 + p * 120, Math.sin(t * 0.0004 + i) * 0.5, 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
  } else if (theme === 'night-parttimer') {
    // One dying fluorescent tube, as is tradition.
    const flick = hash(Math.floor(t / 90)) > 0.93;
    if (flick) {
      ctx.fillStyle = 'rgba(10,40,60,.10)';
      ctx.fillRect(L.left, L.top, L.right - L.left, L.bottom - L.top);
    }
  } else if (theme === 'detective-student') {
    ctx.save();
    ctx.globalAlpha = 0.14;
    const sway = Math.sin(t * 0.0005) * 30;
    poly(ctx, [[L.clerkX - 40, L.ceiling], [L.clerkX + 40, L.ceiling], [L.clerkX + 250 + sway, 0], [L.clerkX - 330 + sway, 0]], '#fff4b0', 0);
    ctx.restore();
  } else if (theme === 'konbini-manager') {
    ctx.save();
    ctx.translate(L.clerkX, -330);
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = '#fff1a8';
    for (let i = 0; i < 12; i += 1) {
      const a = (i / 12) * TAU + t * 0.00012;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * 420, Math.sin(a) * 420);
      ctx.lineTo(Math.cos(a + 0.24) * 420, Math.sin(a + 0.24) * 420);
      ctx.fill();
    }
    ctx.restore();
  }
}

export interface CounterFx {
  t: number;
  posText: string;
  posColor: string;
}

/** Counter with POS and hot-snack case. Drawn over the clerk's lower half. */
export function drawCounter(ctx: Ctx, L: StoreLayout, stage: StageDef, fx: CounterFx): void {
  const pal = PALETTES[stage.clerkTheme];
  const x0 = L.counterX;
  const x1 = L.right + 40;
  const base = -34;

  ctx.fillStyle = 'rgba(17,24,39,.22)';
  ctx.beginPath();
  ctx.ellipse(x0 + 20, base + 2, 70, 14, 0, 0, TAU);
  ctx.fill();

  // front
  poly(ctx, [[x0, COUNTER_TOP], [x1, COUNTER_TOP], [x1, base], [x0 + 12, base]], pal.counter, 6);
  ctx.fillStyle = pal.counterDark;
  ctx.fillRect(x0 + 13, base - 26, x1 - x0, 23);
  ctx.fillStyle = CREAM;
  ctx.fillRect(x0 + 6, COUNTER_TOP + 58, x1 - x0, 34);
  pal.bands.forEach((c, i) => {
    ctx.fillStyle = c;
    ctx.fillRect(x0 + 6, COUNTER_TOP + 62 + i * 9, x1 - x0, 9);
  });
  // "Age check in progress" notice
  ctx.save();
  ctx.translate(x0 + 92, COUNTER_TOP + 112);
  ctx.rotate(-0.05);
  roundRect(ctx, -66, -23, 132, 46, 4, '#fff27a', 4);
  text(ctx, '年齢確認', 0, -6, 21, { fill: '#dc2626', font: FONT_BODY });
  text(ctx, '実施中（ガチ）', 0, 12, 12, { font: FONT_BODY });
  ctx.restore();

  // top slab
  roundRect(ctx, x0 - 14, COUNTER_TOP - 14, x1 - x0 + 20, 22, 7, CREAM, 5);

  // Hot snack case hugging the right edge
  const cw = 132;
  const cx = Math.max(L.clerkX + 84, L.right - cw - 14);
  const cy = COUNTER_TOP - 14;
  roundRect(ctx, cx, cy - 112, cw, 112, 8, '#ffd27a', 5);
  ctx.fillStyle = 'rgba(255,120,24,.35)';
  ctx.fillRect(cx + 5, cy - 82, cw - 10, 76);
  roundRect(ctx, cx, cy - 112, cw, 28, 6, '#e11d48', 5);
  text(ctx, 'ホットスナック', cx + cw / 2, cy - 97, 15, { fill: '#fff', font: FONT_BODY });
  for (let i = 0; i < 4; i += 1) {
    const nx = cx + 23 + i * 29;
    ellipse(ctx, nx, cy - 58, 13, 9, i % 2 ? '#b45309' : '#d97706', 3);
    line(ctx, [[nx - 4, cy - 61], [nx + 3, cy - 58]], 2, '#7c2d12');
  }
  line(ctx, [[cx + 4, cy - 44], [cx + cw - 4, cy - 44]], 4);
  for (let i = 0; i < 3; i += 1) {
    const nx = cx + 28 + i * 38;
    ellipse(ctx, nx, cy - 19, 17, 13, '#fffaf0', 3);
    line(ctx, [[nx - 4, cy - 28], [nx, cy - 24], [nx + 4, cy - 28]], 2);
  }
  ctx.globalAlpha = 0.5;
  for (let i = 0; i < 3; i += 1) {
    const p = (fx.t * 0.0005 + i * 0.33) % 1;
    ctx.globalAlpha = 0.5 * (1 - p);
    line(
      ctx,
      [0, 1, 2, 3].map((k) => [cx + 32 + i * 34 + Math.sin(k * 1.7 + fx.t * 0.004) * 5, cy - 116 - p * 28 - k * 7] as const),
      4,
      '#ffffff',
    );
  }
  ctx.globalAlpha = 1;
  ctx.save();
  ctx.globalAlpha = 0.4;
  poly(ctx, [[cx + 18, cy - 82], [cx + 38, cy - 82], [cx + 14, cy - 8], [cx + 6, cy - 8], [cx + 6, cy - 50]], '#ffffff', 0);
  ctx.restore();

  // POS register: customer-facing age-check screen
  const px = x0 + 26;
  const py = COUNTER_TOP - 14;
  roundRect(ctx, px + 24, py - 26, 34, 28, 4, '#94a3b8', 4);
  roundRect(ctx, px - 10, py - 98, 104, 76, 9, '#1f2937', 5);
  const pulse = 0.5 + 0.5 * Math.sin(fx.t * 0.005);
  ctx.save();
  ctx.shadowColor = fx.posColor;
  ctx.shadowBlur = 14 + pulse * 14;
  roundRect(ctx, px - 2, py - 90, 88, 60, 5, fx.posColor, 0);
  ctx.restore();
  text(ctx, fx.posText, px + 42, py - 70, 17, { fill: '#fff', stroke: INK, lw: 4, font: FONT_BODY });
  roundRect(ctx, px + 6, py - 55, 34, 17, 4, '#ffffff', 2);
  text(ctx, 'はい', px + 23, py - 46, 11, { font: FONT_BODY });
  roundRect(ctx, px + 45, py - 55, 34, 17, 4, '#ffffff', 2);
  text(ctx, '中2', px + 62, py - 46, 11, { font: FONT_BODY });

  // Coin tray + lone bag of candy
  blob(ctx, [[px + 104, py + 2], [px + 106, py - 10], [px + 150, py - 10], [px + 152, py + 2]], '#38bdf8', 4);
  ctx.beginPath();
  ctx.arc(px + 128, py - 8, 5, 0, TAU);
  ink(ctx, '#facc15', 2.5);
}
