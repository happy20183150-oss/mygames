export type Ctx = CanvasRenderingContext2D;

export const TAU = Math.PI * 2;

/** Pastel rainbow used everywhere something should feel "にじいろ". */
export const RAINBOW = ['#FF9EC4', '#FFC48A', '#FFE88A', '#A6EFC0', '#97DBFF', '#CDB2FF'] as const;

export const FONT_STACK =
  "'M PLUS Rounded 1c', 'Hiragino Maru Gothic ProN', 'Yu Gothic Rounded', sans-serif";

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const rand = (lo: number, hi: number): number => lo + Math.random() * (hi - lo);

export function pick<T>(list: readonly T[]): T {
  return list[Math.floor(Math.random() * list.length)] as T;
}

export const easeOutCubic = (t: number): number => 1 - Math.pow(1 - t, 3);

export function easeOutBack(t: number): number {
  const c = 1.9;
  return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
}

/** Deterministic pseudo random in [0, 1) — keeps ambient art stable between frames. */
export function hash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

const rgbCache = new Map<string, readonly [number, number, number]>();

function toRgb(hex: string): readonly [number, number, number] {
  const cached = rgbCache.get(hex);
  if (cached) return cached;
  const n = parseInt(hex.slice(1), 16);
  const rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255] as const;
  rgbCache.set(hex, rgb);
  return rgb;
}

/** Blend two #rrggbb colours, optionally with alpha. */
export function mix(a: string, b: string, t: number, alpha = 1): string {
  const [ar, ag, ab] = toRgb(a);
  const [br, bg, bb] = toRgb(b);
  const r = Math.round(lerp(ar, br, t));
  const g = Math.round(lerp(ag, bg, t));
  const bl = Math.round(lerp(ab, bb, t));
  return alpha >= 1 ? `rgb(${r},${g},${bl})` : `rgba(${r},${g},${bl},${alpha})`;
}

export const withAlpha = (hex: string, alpha: number): string => mix(hex, hex, 0, alpha);

export function rainbowAt(t: number, alpha = 1): string {
  const n = RAINBOW.length;
  const f = (((t % 1) + 1) % 1) * n;
  const i = Math.floor(f) % n;
  return mix(RAINBOW[i] as string, RAINBOW[(i + 1) % n] as string, f - Math.floor(f), alpha);
}

export function rainbowLinear(
  ctx: Ctx,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  phase: number,
  alpha = 1,
): CanvasGradient {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  for (let i = 0; i <= 6; i++) g.addColorStop(i / 6, rainbowAt(i / 6 + phase, alpha));
  return g;
}

/**
 * Gradients are defined in a critter's own unit space, so each one only ever has to be
 * built once per canvas context.
 */
const gradientCache = new WeakMap<Ctx, Map<string, CanvasGradient>>();

export function cachedGradient(ctx: Ctx, key: string, build: () => CanvasGradient): CanvasGradient {
  let map = gradientCache.get(ctx);
  if (!map) {
    map = new Map();
    gradientCache.set(ctx, map);
  }
  let g = map.get(key);
  if (!g) {
    g = build();
    map.set(key, g);
  }
  return g;
}

export function ellipse(ctx: Ctx, x: number, y: number, rx: number, ry: number, rot = 0): void {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, rot, 0, TAU);
}

export function circle(ctx: Ctx, x: number, y: number, r: number): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
}

export function heartPath(ctx: Ctx, x: number, y: number, s: number): void {
  ctx.beginPath();
  ctx.moveTo(x, y + s * 0.9);
  ctx.bezierCurveTo(x - s * 1.5, y - s * 0.05, x - s * 0.85, y - s * 1.1, x, y - s * 0.38);
  ctx.bezierCurveTo(x + s * 0.85, y - s * 1.1, x + s * 1.5, y - s * 0.05, x, y + s * 0.9);
  ctx.closePath();
}

/** Plump star: every tip and valley is rounded with quadratic curves. */
export function starPath(
  ctx: Ctx,
  x: number,
  y: number,
  r: number,
  inner = 0.56,
  rot = 0,
  points = 5,
): void {
  const n = points * 2;
  const px = (i: number): number => {
    const a = rot - Math.PI / 2 + (i * Math.PI) / points;
    return x + Math.cos(a) * (i % 2 === 0 ? r : r * inner);
  };
  const py = (i: number): number => {
    const a = rot - Math.PI / 2 + (i * Math.PI) / points;
    return y + Math.sin(a) * (i % 2 === 0 ? r : r * inner);
  };
  ctx.beginPath();
  ctx.moveTo((px(0) + px(n - 1)) / 2, (py(0) + py(n - 1)) / 2);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    ctx.quadraticCurveTo(px(i), py(i), (px(i) + px(j)) / 2, (py(i) + py(j)) / 2);
  }
  ctx.closePath();
}

/** Four-pointed twinkle. */
export function sparklePath(ctx: Ctx, x: number, y: number, r: number): void {
  const k = r * 0.12;
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.quadraticCurveTo(x + k, y - k, x + r, y);
  ctx.quadraticCurveTo(x + k, y + k, x, y + r);
  ctx.quadraticCurveTo(x - k, y + k, x - r, y);
  ctx.quadraticCurveTo(x - k, y - k, x, y - r);
  ctx.closePath();
}

export function roundRectPath(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  const q = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + q, y);
  ctx.arcTo(x + w, y, x + w, y + h, q);
  ctx.arcTo(x + w, y + h, x, y + h, q);
  ctx.arcTo(x, y + h, x, y, q);
  ctx.arcTo(x, y, x + w, y, q);
  ctx.closePath();
}

/** Puffy cloud silhouette, `w` wide and centred on (x, y). */
export function cloudPath(ctx: Ctx, x: number, y: number, w: number): void {
  const u = w / 2;
  ctx.beginPath();
  ctx.moveTo(x - u * 0.72, y + u * 0.36);
  ctx.bezierCurveTo(x - u * 1.12, y + u * 0.34, x - u * 1.1, y - u * 0.16, x - u * 0.7, y - u * 0.14);
  ctx.bezierCurveTo(x - u * 0.68, y - u * 0.52, x - u * 0.24, y - u * 0.56, x - u * 0.12, y - u * 0.32);
  ctx.bezierCurveTo(x + u * 0.08, y - u * 0.62, x + u * 0.6, y - u * 0.5, x + u * 0.62, y - u * 0.12);
  ctx.bezierCurveTo(x + u * 1.08, y - u * 0.18, x + u * 1.12, y + u * 0.36, x + u * 0.72, y + u * 0.36);
  ctx.bezierCurveTo(x + u * 0.4, y + u * 0.5, x - u * 0.4, y + u * 0.5, x - u * 0.72, y + u * 0.36);
  ctx.closePath();
}

export function fillStroke(ctx: Ctx, fill: string | CanvasGradient, stroke: string, lw: number): void {
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lw;
  ctx.stroke();
}
