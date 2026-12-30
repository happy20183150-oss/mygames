import type { ExpressionState } from '../shared';
import { INK, INK_DEEP, darken, lighten, withAlpha } from './palette';

export type Ctx = CanvasRenderingContext2D;
export const TAU = Math.PI * 2;

export const FONT_STACK =
  '"M PLUS Rounded 1c","Hiragino Maru Gothic ProN","Rounded Mplus 1c","Yu Gothic",system-ui,sans-serif';

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const easeOutCubic = (t: number): number => 1 - (1 - t) ** 3;
export const easeOutBack = (t: number, s = 1.9): number => 1 + (s + 1) * (t - 1) ** 3 + s * (t - 1) ** 2;
export const easeOutElastic = (t: number): number =>
  t <= 0 ? 0 : t >= 1 ? 1 : 2 ** (-9 * t) * Math.sin(((t * 8 - 0.75) * TAU) / 3) + 1;

/** Stable hash noise in 0..1, used for decoration that must not flicker. */
export function hash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

// ---------------------------------------------------------------------------
// Sprite cache: every repeated entity is illustrated once at high resolution,
// then stamped. That is what lets each marshmallow afford real gradients.
// ---------------------------------------------------------------------------

export interface Sprite {
  canvas: HTMLCanvasElement;
  w: number;
  h: number;
}

const SPRITE_RES = 3;
const spriteCache = new Map<string, Sprite>();

export function makeCanvas(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(w));
  canvas.height = Math.max(1, Math.ceil(h));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D is unavailable');
  return [canvas, ctx];
}

/** Returns a cached sprite of `w`x`h` world units whose origin is its centre. */
export function getSprite(
  key: string,
  w: number,
  h: number,
  draw: (ctx: Ctx) => void,
  res = SPRITE_RES,
): Sprite {
  let s = spriteCache.get(key);
  if (!s) {
    const [canvas, ctx] = makeCanvas(w * res, h * res);
    ctx.scale(res, res);
    ctx.translate(w / 2, h / 2);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    draw(ctx);
    s = { canvas, w, h };
    spriteCache.set(key, s);
  }
  return s;
}

/** Milky-white silhouette of a sprite, for hit flashes. */
export function getFlashSprite(key: string, src: Sprite): Sprite {
  const k = `flash:${key}`;
  let s = spriteCache.get(k);
  if (!s) {
    const [canvas, ctx] = makeCanvas(src.canvas.width, src.canvas.height);
    ctx.drawImage(src.canvas, 0, 0);
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = 'rgba(255,250,253,0.86)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    s = { canvas, w: src.w, h: src.h };
    spriteCache.set(k, s);
  }
  return s;
}

export function stamp(ctx: Ctx, s: Sprite, x = 0, y = 0, scale = 1): void {
  ctx.drawImage(s.canvas, x - (s.w * scale) / 2, y - (s.h * scale) / 2, s.w * scale, s.h * scale);
}

// ---------------------------------------------------------------------------
// Paint helpers
// ---------------------------------------------------------------------------

export function vGrad(ctx: Ctx, y0: number, y1: number, ...colors: string[]): CanvasGradient {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  colors.forEach((c, i) => g.addColorStop(i / Math.max(1, colors.length - 1), c));
  return g;
}

export function hGrad(ctx: Ctx, x0: number, x1: number, ...colors: string[]): CanvasGradient {
  const g = ctx.createLinearGradient(x0, 0, x1, 0);
  colors.forEach((c, i) => g.addColorStop(i / Math.max(1, colors.length - 1), c));
  return g;
}

/** Off-centre radial, lit from the upper left like every object in the game. */
export function jellyGrad(
  ctx: Ctx,
  x: number,
  y: number,
  r: number,
  light: string,
  base: string,
  shade: string,
): CanvasGradient {
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.45, r * 0.08, x, y, r * 1.12);
  g.addColorStop(0, light);
  g.addColorStop(0.5, base);
  g.addColorStop(1, shade);
  return g;
}

export function glow(ctx: Ctx, x: number, y: number, r: number, color: string, alpha: number): void {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, withAlpha(color, alpha));
  g.addColorStop(0.5, withAlpha(color, alpha * 0.42));
  g.addColorStop(1, withAlpha(color, 0));
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

export function paint(
  ctx: Ctx,
  fill: string | CanvasGradient | null,
  lineWidth = 2.2,
  stroke: string = INK,
): void {
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (lineWidth > 0) {
    ctx.lineWidth = lineWidth;
    ctx.strokeStyle = stroke;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();
  }
}

export function ellipse(ctx: Ctx, x: number, y: number, rx: number, ry: number, rot = 0): void {
  ctx.beginPath();
  ctx.ellipse(x, y, Math.max(0.01, rx), Math.max(0.01, ry), rot, 0, TAU);
}

export function rrect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  const q = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + q, y);
  ctx.arcTo(x + w, y, x + w, y + h, q);
  ctx.arcTo(x + w, y + h, x, y + h, q);
  ctx.arcTo(x, y + h, x, y, q);
  ctx.arcTo(x, y, x + w, y, q);
  ctx.closePath();
}

/** Mochi: the plump, bottom-heavy cheek shape shared by the whole cast. */
export function mochi(ctx: Ctx, cx: number, cy: number, w: number, h: number, puff = 0.16): void {
  const hw = w / 2;
  const hh = h / 2;
  const low = cy + hh * puff;
  ctx.beginPath();
  ctx.moveTo(cx, cy - hh);
  ctx.bezierCurveTo(cx + hw * 0.72, cy - hh, cx + hw * 0.98, cy - hh * 0.42, cx + hw, low);
  ctx.bezierCurveTo(cx + hw * 1.02, cy + hh * 0.78, cx + hw * 0.62, cy + hh, cx, cy + hh);
  ctx.bezierCurveTo(cx - hw * 0.62, cy + hh, cx - hw * 1.02, cy + hh * 0.78, cx - hw, low);
  ctx.bezierCurveTo(cx - hw * 0.98, cy - hh * 0.42, cx - hw * 0.72, cy - hh, cx, cy - hh);
  ctx.closePath();
}

export function heartPath(ctx: Ctx, x: number, y: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x, y + r * 0.95);
  ctx.bezierCurveTo(x - r * 0.5, y + r * 0.62, x - r * 1.12, y + r * 0.12, x - r * 1.05, y - r * 0.38);
  ctx.bezierCurveTo(x - r * 0.98, y - r * 0.98, x - r * 0.24, y - r * 1.05, x, y - r * 0.42);
  ctx.bezierCurveTo(x + r * 0.24, y - r * 1.05, x + r * 0.98, y - r * 0.98, x + r * 1.05, y - r * 0.38);
  ctx.bezierCurveTo(x + r * 1.12, y + r * 0.12, x + r * 0.5, y + r * 0.62, x, y + r * 0.95);
  ctx.closePath();
}

/** Star with softly pillowed points (quadratic through the valleys). */
export function starPath(
  ctx: Ctx,
  x: number,
  y: number,
  r: number,
  points = 5,
  inner = 0.56,
  rot = -Math.PI / 2,
): void {
  const n = points * 2;
  const vx: number[] = [];
  const vy: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = rot + (i * Math.PI) / points;
    const rr = i % 2 === 0 ? r : r * inner;
    vx.push(x + Math.cos(a) * rr);
    vy.push(y + Math.sin(a) * rr);
  }
  ctx.beginPath();
  ctx.moveTo((vx[n - 1] + vx[0]) / 2, (vy[n - 1] + vy[0]) / 2);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    // Tips are rounded only near the point; valleys use the wide midpoint.
    const k = i % 2 === 0 ? 0.3 : 0.7;
    ctx.quadraticCurveTo(vx[i], vy[i], lerp(vx[i], vx[j], k), lerp(vy[i], vy[j], k));
  }
  ctx.closePath();
}

/** Classic four-point twinkle. */
export function twinklePath(ctx: Ctx, x: number, y: number, r: number, pinch = 0.14): void {
  const q = r * pinch;
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.quadraticCurveTo(x + q, y - q, x + r, y);
  ctx.quadraticCurveTo(x + q, y + q, x, y + r);
  ctx.quadraticCurveTo(x - q, y + q, x - r, y);
  ctx.quadraticCurveTo(x - q, y - q, x, y - r);
  ctx.closePath();
}

/** Scalloped cloud/cream ring. */
export function scallopPath(
  ctx: Ctx,
  x: number,
  y: number,
  rx: number,
  ry: number,
  bumps: number,
  depth: number,
  rot = 0,
): void {
  ctx.beginPath();
  for (let i = 0; i < bumps; i++) {
    const a0 = rot + ((i - 0.5) / bumps) * TAU;
    const a1 = rot + (i / bumps) * TAU;
    const px = x + Math.cos(a1 + TAU / bumps / 2) * rx;
    const py = y + Math.sin(a1 + TAU / bumps / 2) * ry;
    if (i === 0) ctx.moveTo(x + Math.cos(a0) * rx, y + Math.sin(a0) * ry);
    ctx.quadraticCurveTo(
      x + Math.cos(a1) * (rx + depth * 2),
      y + Math.sin(a1) * (ry + depth * 2 * (ry / rx)),
      px,
      py,
    );
  }
  ctx.closePath();
}

export function gloss(
  ctx: Ctx,
  x: number,
  y: number,
  rx: number,
  ry: number,
  rot = -0.5,
  alpha = 0.85,
): void {
  ctx.fillStyle = `rgba(255,255,255,${alpha})`;
  ellipse(ctx, x, y, rx, ry, rot);
  ctx.fill();
  const d = rx * 1.55;
  ellipse(ctx, x + Math.cos(rot + Math.PI) * d, y + Math.sin(rot + Math.PI) * d + ry * 0.4, ry * 0.62, ry * 0.62);
  ctx.fill();
}

export function groundShadow(ctx: Ctx, x: number, y: number, rx: number, color: string, alpha = 0.26): void {
  const soft = getSprite(`shadow:${color}`, 64, 64, (c) => {
    const g = c.createRadialGradient(0, 0, 0, 0, 0, 32);
    g.addColorStop(0, withAlpha(color, 1));
    g.addColorStop(0.55, withAlpha(color, 0.82));
    g.addColorStop(1, withAlpha(color, 0));
    c.fillStyle = g;
    c.fillRect(-32, -32, 64, 64);
  }, 1);
  const w = Math.max(0.1, rx) * 2.3;
  const prev = ctx.globalAlpha;
  ctx.globalAlpha = prev * Math.min(1, alpha * 1.35);
  ctx.drawImage(soft.canvas, x - w / 2, y - w * 0.18, w, w * 0.36);
  ctx.globalAlpha = prev;
}

export function bow(ctx: Ctx, x: number, y: number, s: number, color: string, rot = 0, lw = 1.8): void {
  const dark = darken(color, 0.28);
  const lite = lighten(color, 0.45);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  for (const d of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(d * s * 0.1, s * 0.1);
    ctx.quadraticCurveTo(d * s * 0.34, s * 0.7, d * s * 0.3, s * 1.05);
    ctx.lineTo(d * s * 0.62, s * 0.86);
    ctx.quadraticCurveTo(d * s * 0.62, s * 0.4, d * s * 0.2, s * 0.02);
    ctx.closePath();
    paint(ctx, dark, lw);
  }
  for (const d of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(d * s * 0.5, -s * 0.95, d * s * 1.25, -s * 0.75, d * s * 1.12, 0);
    ctx.bezierCurveTo(d * s * 1.2, s * 0.62, d * s * 0.5, s * 0.6, 0, 0);
    ctx.closePath();
    paint(ctx, vGrad(ctx, -s * 0.8, s * 0.6, lite, color, dark), lw);
    ctx.strokeStyle = withAlpha(dark, 0.75);
    ctx.lineWidth = lw * 0.6;
    ctx.beginPath();
    ctx.moveTo(d * s * 0.24, 0);
    ctx.lineTo(d * s * 0.62, -s * 0.1);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.75)';
    ellipse(ctx, d * s * 0.74, -s * 0.38, s * 0.18, s * 0.09, d * 0.3);
    ctx.fill();
  }
  ellipse(ctx, 0, 0, s * 0.27, s * 0.3);
  paint(ctx, vGrad(ctx, -s * 0.3, s * 0.3, lite, color), lw);
  ctx.restore();
}

export function crown(ctx: Ctx, x: number, y: number, w: number, jewel = '#ff6b9d', rot = 0, lw = 1.6): void {
  const h = w * 0.62;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.beginPath();
  ctx.moveTo(-w * 0.44, h * 0.42);
  ctx.quadraticCurveTo(0, h * 0.62, w * 0.44, h * 0.42);
  ctx.lineTo(w * 0.54, -h * 0.34);
  ctx.quadraticCurveTo(w * 0.36, h * 0.12, w * 0.25, -h * 0.02);
  ctx.quadraticCurveTo(w * 0.1, -h * 0.3, 0, -h * 0.66);
  ctx.quadraticCurveTo(-w * 0.1, -h * 0.3, -w * 0.25, -h * 0.02);
  ctx.quadraticCurveTo(-w * 0.36, h * 0.12, -w * 0.54, -h * 0.34);
  ctx.closePath();
  paint(ctx, vGrad(ctx, -h * 0.6, h * 0.6, '#fff6bd', '#ffd34e', '#f0a02c'), lw, '#8a4b2b');
  for (const [px, py] of [
    [-0.54, -0.36],
    [0, -0.68],
    [0.54, -0.36],
  ]) {
    ellipse(ctx, px * w, py * h, w * 0.095, w * 0.095);
    paint(ctx, '#fff3b0', lw * 0.8, '#8a4b2b');
  }
  ellipse(ctx, 0, h * 0.22, w * 0.11, w * 0.1);
  paint(ctx, jewel, lw * 0.7, '#8a4b2b');
  ctx.fillStyle = 'rgba(255,255,255,.9)';
  ellipse(ctx, -w * 0.03, h * 0.16, w * 0.035, w * 0.028);
  ctx.fill();
  ellipse(ctx, -w * 0.3, h * 0.14, w * 0.04, w * 0.1, -0.2);
  ctx.fill();
  ctx.restore();
}

export function strawberry(ctx: Ctx, x: number, y: number, r: number, lw = 1.8, rot = 0): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.beginPath();
  ctx.moveTo(0, r * 1.12);
  ctx.bezierCurveTo(-r * 0.72, r * 0.86, -r * 1.2, r * 0.02, -r * 0.94, -r * 0.5);
  ctx.bezierCurveTo(-r * 0.68, -r * 0.94, -r * 0.2, -r * 0.8, 0, -r * 0.68);
  ctx.bezierCurveTo(r * 0.2, -r * 0.8, r * 0.68, -r * 0.94, r * 0.94, -r * 0.5);
  ctx.bezierCurveTo(r * 1.2, r * 0.02, r * 0.72, r * 0.86, 0, r * 1.12);
  ctx.closePath();
  paint(ctx, jellyGrad(ctx, 0, 0, r * 1.1, '#ffa3bd', '#ff5c86', '#e2325f'), lw);
  ctx.fillStyle = '#ffeaa8';
  for (const [sx, sy] of [
    [-0.5, -0.08],
    [0.08, -0.22],
    [0.56, 0.02],
    [-0.22, 0.36],
    [0.34, 0.42],
    [0.02, 0.76],
  ]) {
    ellipse(ctx, sx * r, sy * r, r * 0.07, r * 0.11);
    ctx.fill();
  }
  ctx.beginPath();
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + (i - 2) * 0.62;
    ctx.moveTo(0, -r * 0.62);
    ctx.quadraticCurveTo(Math.cos(a - 0.4) * r * 0.5, -r * 0.62 + Math.sin(a - 0.4) * r * 0.36,
      Math.cos(a) * r * 0.86, -r * 0.5 + Math.sin(a) * r * 0.42);
    ctx.quadraticCurveTo(Math.cos(a + 0.4) * r * 0.5, -r * 0.42 + Math.sin(a + 0.4) * r * 0.2, 0, -r * 0.5);
  }
  paint(ctx, '#79d68a', lw * 0.8, '#3f7f5c');
  gloss(ctx, -r * 0.48, -r * 0.34, r * 0.2, r * 0.12, -0.7, 0.88);
  ctx.restore();
}

export function cherry(ctx: Ctx, x: number, y: number, r: number, lw = 1.6): void {
  ctx.strokeStyle = '#7a9b52';
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(x, y - r * 0.7);
  ctx.quadraticCurveTo(x + r * 0.3, y - r * 1.7, x + r * 1.1, y - r * 2);
  ctx.stroke();
  ellipse(ctx, x, y, r, r * 0.96);
  paint(ctx, jellyGrad(ctx, x, y, r, '#ff9fb4', '#f9466e', '#c81f4e'), lw);
  gloss(ctx, x - r * 0.36, y - r * 0.36, r * 0.28, r * 0.17, -0.6, 0.92);
}

// ---------------------------------------------------------------------------
// Faces
// ---------------------------------------------------------------------------

export interface FaceOptions {
  /** Half distance between the eyes. */
  gap: number;
  /** Eye half-height. Everything else scales from it. */
  eye: number;
  x?: number;
  y?: number;
  blink?: boolean;
  /** Gaze direction, -1..1. */
  lookX?: number;
  lookY?: number;
  blush?: string;
  blushGap?: number;
  mouthY?: number;
  /** Draw no mouth (beaks and moustaches provide their own). */
  noMouth?: boolean;
  catMouth?: boolean;
  iris?: string;
  lashes?: boolean;
  /** Spiral rotation for dizzy eyes. */
  spin?: number;
}

function spiral(ctx: Ctx, x: number, y: number, r: number, dir: number, spin: number, lw: number): void {
  ctx.fillStyle = 'rgba(255,255,255,.85)';
  ellipse(ctx, x, y, r * 1.1, r * 1.1);
  ctx.fill();
  ctx.beginPath();
  const steps = 26;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = dir * (t * TAU * 1.9 + spin);
    const rr = r * (0.06 + t * 0.94);
    const px = x + Math.cos(a) * rr;
    const py = y + Math.sin(a) * rr;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.strokeStyle = INK_DEEP;
  ctx.lineWidth = lw;
  ctx.stroke();
}

function openEye(ctx: Ctx, x: number, y: number, e: number, o: FaceOptions, sparkle: boolean): void {
  const iris = o.iris ?? '#a8486f';
  const lx = (o.lookX ?? 0) * e * 0.16;
  const ly = (o.lookY ?? 0) * e * 0.12;
  ellipse(ctx, x + lx, y + ly, e * 0.8, e);
  const g = ctx.createLinearGradient(0, y - e, 0, y + e);
  g.addColorStop(0, INK_DEEP);
  g.addColorStop(0.45, INK_DEEP);
  g.addColorStop(1, iris);
  ctx.fillStyle = g;
  ctx.fill();
  // Reflected light pooled at the bottom of the iris, then two catchlights.
  ctx.fillStyle = withAlpha(lighten(iris, 0.6), 0.75);
  ellipse(ctx, x + lx, y + ly + e * 0.62, e * 0.42, e * 0.22);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  if (sparkle) {
    starPath(ctx, x + lx * 1.6 - e * 0.18, y + ly - e * 0.28, e * 0.54, 5, 0.52);
    ctx.fill();
  } else {
    ellipse(ctx, x + lx * 1.6 - e * 0.24, y + ly - e * 0.36, e * 0.34, e * 0.36);
    ctx.fill();
  }
  ellipse(ctx, x + lx * 1.6 + e * 0.32, y + ly + e * 0.26, e * 0.16, e * 0.16);
  ctx.fill();
}

export function drawFace(ctx: Ctx, expr: ExpressionState, o: FaceOptions): void {
  const e = o.eye;
  const fx = o.x ?? 0;
  const fy = o.y ?? 0;
  const lw = Math.max(1, e * 0.34);
  const mouthY = fy + (o.mouthY ?? e * 1.35);
  const blushGap = o.blushGap ?? o.gap + e * 1.15;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const blush = o.blush ?? '#ff7fa8';
  const blushA = expr === 'bliss' || expr === 'excited' ? 0.78 : 0.56;
  for (const d of [-1, 1]) {
    const bx = fx + d * blushGap;
    const by = fy + e * 1.02;
    ctx.fillStyle = withAlpha(blush, blushA);
    ellipse(ctx, bx, by, e * 0.74, e * 0.44);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.6)';
    ellipse(ctx, bx - e * 0.24, by - e * 0.14, e * 0.16, e * 0.09, -0.4);
    ctx.fill();
  }

  ctx.strokeStyle = INK_DEEP;
  ctx.lineWidth = lw;

  const canBlink = expr === 'happy' || expr === 'excited' || expr === 'nervous';
  for (const d of [-1, 1]) {
    const ex = fx + d * o.gap;
    if (expr === 'dizzy') {
      spiral(ctx, ex, fy, e * 0.98, d, o.spin ?? 0, lw * 0.72);
    } else if (expr === 'bliss' || (canBlink && o.blink)) {
      const up = expr === 'bliss' ? 1 : -0.55;
      ctx.beginPath();
      ctx.moveTo(ex - e * 0.78, fy + e * 0.24 * up);
      ctx.quadraticCurveTo(ex, fy - e * 0.98 * up, ex + e * 0.78, fy + e * 0.24 * up);
      ctx.stroke();
    } else if (expr === 'surprised') {
      ellipse(ctx, ex, fy, e * 0.92, e * 1.08);
      paint(ctx, '#ffffff', lw * 0.7, INK_DEEP);
      ellipse(ctx, ex + (o.lookX ?? 0) * e * 0.2, fy + (o.lookY ?? 0) * e * 0.2, e * 0.42, e * 0.5);
      ctx.fillStyle = INK_DEEP;
      ctx.fill();
      ellipse(ctx, ex - e * 0.12, fy - e * 0.18, e * 0.16, e * 0.16);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = INK_DEEP;
      ctx.lineWidth = lw;
    } else {
      openEye(ctx, ex, fy, e, o, expr === 'excited');
      if (o.lashes) {
        ctx.strokeStyle = INK_DEEP;
        ctx.lineWidth = lw * 0.62;
        ctx.beginPath();
        ctx.moveTo(ex + d * e * 0.6, fy - e * 0.6);
        ctx.lineTo(ex + d * e * 1.14, fy - e * 0.94);
        ctx.moveTo(ex + d * e * 0.76, fy - e * 0.2);
        ctx.lineTo(ex + d * e * 1.26, fy - e * 0.38);
        ctx.stroke();
      }
      ctx.lineWidth = lw;
      if (expr === 'nervous') {
        ctx.strokeStyle = INK;
        ctx.lineWidth = lw * 0.72;
        ctx.beginPath();
        ctx.moveTo(ex + d * e * 0.72, fy - e * 1.18);
        ctx.lineTo(ex - d * e * 0.4, fy - e * 1.58);
        ctx.stroke();
      }
    }
  }

  if (!o.noMouth) {
    ctx.strokeStyle = INK_DEEP;
    ctx.lineWidth = lw * 0.82;
    const m = e * 0.62;
    if (expr === 'excited' || expr === 'bliss') {
      const s = expr === 'excited' ? 1.12 : 0.9;
      ctx.beginPath();
      ctx.moveTo(fx - m * s, mouthY - m * 0.35);
      ctx.quadraticCurveTo(fx, mouthY - m * 0.1, fx + m * s, mouthY - m * 0.35);
      ctx.bezierCurveTo(fx + m * s, mouthY + m * 1.25, fx - m * s, mouthY + m * 1.25, fx - m * s, mouthY - m * 0.35);
      ctx.closePath();
      ctx.save();
      ctx.fillStyle = '#a53357';
      ctx.fill();
      ctx.clip();
      ctx.fillStyle = '#ff92ac';
      ellipse(ctx, fx, mouthY + m * 0.82, m * 0.72, m * 0.52);
      ctx.fill();
      ctx.restore();
      ctx.stroke();
    } else if (expr === 'surprised') {
      ellipse(ctx, fx, mouthY + m * 0.12, m * 0.4, m * 0.54);
      paint(ctx, '#c44a70', lw * 0.7, INK_DEEP);
    } else if (expr === 'dizzy' || expr === 'nervous') {
      ctx.beginPath();
      ctx.moveTo(fx - m * 1.05, mouthY);
      ctx.quadraticCurveTo(fx - m * 0.7, mouthY - m * 0.6, fx - m * 0.35, mouthY);
      ctx.quadraticCurveTo(fx, mouthY + m * 0.6, fx + m * 0.35, mouthY);
      ctx.quadraticCurveTo(fx + m * 0.7, mouthY - m * 0.6, fx + m * 1.05, mouthY);
      ctx.stroke();
    } else if (o.catMouth) {
      ctx.beginPath();
      ctx.moveTo(fx - m, mouthY - m * 0.2);
      ctx.quadraticCurveTo(fx - m * 0.55, mouthY + m * 0.72, fx, mouthY - m * 0.12);
      ctx.quadraticCurveTo(fx + m * 0.55, mouthY + m * 0.72, fx + m, mouthY - m * 0.2);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(fx - m * 0.72, mouthY - m * 0.18);
      ctx.quadraticCurveTo(fx, mouthY + m * 0.78, fx + m * 0.72, mouthY - m * 0.18);
      ctx.stroke();
    }
  }

  if (expr === 'bliss') {
    for (const [hx, hy, hr] of [
      [1.7, -1.5, 0.42],
      [-1.9, -1.2, 0.3],
    ]) {
      heartPath(ctx, fx + o.gap * hx, fy + e * hy, e * hr * 1.4);
      paint(ctx, '#ff6f9f', lw * 0.45, '#ffffff');
    }
  } else if (expr === 'nervous') {
    const sx = fx + o.gap + e * 1.5;
    const sy = fy - e * 1.3;
    ctx.beginPath();
    ctx.moveTo(sx, sy - e * 0.72);
    ctx.bezierCurveTo(sx + e * 0.66, sy + e * 0.1, sx + e * 0.42, sy + e * 0.62, sx, sy + e * 0.62);
    ctx.bezierCurveTo(sx - e * 0.42, sy + e * 0.62, sx - e * 0.66, sy + e * 0.1, sx, sy - e * 0.72);
    paint(ctx, '#a6e6ff', lw * 0.5, '#4a8fc0');
    ctx.fillStyle = '#ffffff';
    ellipse(ctx, sx - e * 0.16, sy + e * 0.16, e * 0.12, e * 0.18);
    ctx.fill();
  }
  ctx.restore();
}

/** Natural blink cadence: brief closes with an occasional double blink. */
export function isBlinking(time: number, seed: number): boolean {
  const period = 2.8 + hash(seed) * 2.1;
  const p = (time + hash(seed + 9.3) * period) % period;
  return p < 0.13 || (p > 0.24 && p < 0.33 && hash(seed + Math.floor(time / period)) > 0.6);
}
