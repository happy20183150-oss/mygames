/** Small Canvas 2D toolkit: thick ink outlines, flat cel colours, comic lettering. */

export type Ctx = CanvasRenderingContext2D;
export type Pt = readonly [number, number];

export const INK = '#111827';
export const CREAM = '#fffdf4';
export const FONT_POP = "'Dela Gothic One','M PLUS Rounded 1c','Hiragino Maru Gothic ProN','Yu Gothic',sans-serif";
export const FONT_BODY = "'M PLUS Rounded 1c','Hiragino Maru Gothic ProN','Yu Gothic',sans-serif";
/** Dela Gothic fills in on dense kanji runs, so those fall back to the rounded face. */
export const comicFont = (str: string): string => (/[\u4e00-\u9fff]{2,}/.test(str) ? FONT_BODY : FONT_POP);
export const TAU = Math.PI * 2;

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Deterministic hash noise in [0, 1). */
export function hash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

export function ink(ctx: Ctx, fill: string | CanvasGradient | null, lw = 5, stroke: string = INK): void {
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (lw > 0) {
    ctx.lineWidth = lw;
    ctx.strokeStyle = stroke;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();
  }
}

export function ellipse(
  ctx: Ctx,
  x: number,
  y: number,
  rx: number,
  ry: number,
  fill: string | CanvasGradient | null,
  lw = 5,
  rot = 0,
  stroke: string = INK,
): void {
  ctx.beginPath();
  ctx.ellipse(x, y, Math.max(0.01, rx), Math.max(0.01, ry), rot, 0, TAU);
  ink(ctx, fill, lw, stroke);
}

export function roundRect(
  ctx: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill: string | CanvasGradient | null,
  lw = 5,
  stroke: string = INK,
): void {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
  ink(ctx, fill, lw, stroke);
}

export function poly(ctx: Ctx, pts: readonly Pt[], fill: string | CanvasGradient | null, lw = 5, stroke: string = INK): void {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
  ink(ctx, fill, lw, stroke);
}

/** Closed shape smoothed through the midpoints of its control polygon. */
export function blob(ctx: Ctx, pts: readonly Pt[], fill: string | CanvasGradient | null, lw = 5, stroke: string = INK): void {
  const n = pts.length;
  const last = pts[n - 1]!;
  const first = pts[0]!;
  ctx.beginPath();
  ctx.moveTo((last[0] + first[0]) / 2, (last[1] + first[1]) / 2);
  for (let i = 0; i < n; i += 1) {
    const p = pts[i]!;
    const q = pts[(i + 1) % n]!;
    ctx.quadraticCurveTo(p[0], p[1], (p[0] + q[0]) / 2, (p[1] + q[1]) / 2);
  }
  ctx.closePath();
  ink(ctx, fill, lw, stroke);
}

export function line(ctx: Ctx, pts: readonly Pt[], lw = 4, color: string = INK): void {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.lineWidth = lw;
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke();
}

export function curve(ctx: Ctx, a: Pt, c: Pt, b: Pt, lw = 4, color: string = INK): void {
  ctx.beginPath();
  ctx.moveTo(a[0], a[1]);
  ctx.quadraticCurveTo(c[0], c[1], b[0], b[1]);
  ctx.lineWidth = lw;
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  ctx.stroke();
}

/** A limb: thick inked stroke with a flat colour core. */
export function limb(ctx: Ctx, a: Pt, c: Pt, b: Pt, width: number, color: string, outline = 5): void {
  curve(ctx, a, c, b, width + outline * 2, INK);
  curve(ctx, a, c, b, width, color);
}

export interface TextOpts {
  fill?: string;
  stroke?: string;
  lw?: number;
  font?: string;
  weight?: number;
  align?: CanvasTextAlign;
  baseline?: CanvasTextBaseline;
}

export function text(ctx: Ctx, str: string, x: number, y: number, size: number, o: TextOpts = {}): void {
  ctx.font = `${o.weight ?? 900} ${size}px ${o.font ?? FONT_POP}`;
  ctx.textAlign = o.align ?? 'center';
  ctx.textBaseline = o.baseline ?? 'middle';
  if (o.stroke && (o.lw ?? 0) > 0) {
    ctx.lineJoin = 'round';
    ctx.strokeStyle = o.stroke;
    ctx.lineWidth = o.lw ?? 0;
    ctx.strokeText(str, x, y);
  }
  ctx.fillStyle = o.fill ?? INK;
  ctx.fillText(str, x, y);
}

export function starPath(ctx: Ctx, x: number, y: number, outer: number, inner: number, points: number, rot = 0): void {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i += 1) {
    const r = i % 2 === 0 ? outer : inner;
    const a = rot + (i / (points * 2)) * TAU - Math.PI / 2;
    const px = x + Math.cos(a) * r;
    const py = y + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

/** Irregular comic explosion balloon. */
export function burstPath(ctx: Ctx, rx: number, ry: number, points: number, seed: number): void {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i += 1) {
    const jitter = hash(seed + i * 3.7) * 0.22;
    const k = i % 2 === 0 ? 1 + jitter : 0.72 + jitter * 0.4;
    const a = (i / (points * 2)) * TAU;
    const px = Math.cos(a) * rx * k;
    const py = Math.sin(a) * ry * k;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

export function sparkle(ctx: Ctx, x: number, y: number, r: number, color = '#ffffff', lw = 2.5): void {
  starPath(ctx, x, y, r, r * 0.26, 4);
  ink(ctx, color, lw);
}

export function halftone(
  ctx: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  step: number,
  fade: 'down' | 'up' | 'right' | 'left',
  maxR = step * 0.48,
): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  let row = 0;
  for (let py = 0; py <= h; py += step * 0.86, row += 1) {
    for (let px = row % 2 ? step / 2 : 0; px <= w; px += step) {
      const u = px / w;
      const v = py / h;
      const k = fade === 'down' ? v : fade === 'up' ? 1 - v : fade === 'right' ? u : 1 - u;
      const r = maxR * k;
      if (r < 0.4) continue;
      ctx.moveTo(x + px + r, y + py);
      ctx.arc(x + px, y + py, r, 0, TAU);
    }
  }
  ctx.fill();
}

/** 集中線: wedges converging on (cx, cy), leaving an oval hole in the middle. */
export function focusLines(
  ctx: Ctx,
  w: number,
  h: number,
  cx: number,
  cy: number,
  hole: number,
  color: string,
  seed: number,
  count = 70,
): void {
  const far = Math.hypot(w, h);
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < count; i += 1) {
    const a = ((i + hash(seed + i)) / count) * TAU;
    const width = 0.006 + hash(seed + i * 2.3) * 0.026;
    const start = hole * (0.85 + hash(seed + i * 5.1) * 0.5);
    const sx = cx + Math.cos(a) * start * 1.25;
    const sy = cy + Math.sin(a) * start;
    ctx.moveTo(sx, sy);
    ctx.lineTo(cx + Math.cos(a - width) * far, cy + Math.sin(a - width) * far);
    ctx.lineTo(cx + Math.cos(a + width) * far, cy + Math.sin(a + width) * far);
    ctx.closePath();
  }
  ctx.fill();
}

/** Japanese-aware greedy wrap: any character may break, except before closing punctuation. */
const NO_LINE_START = new Set([...'、。，．・：；？！…ー〜～」』）】〉》!?)♡ぁぃぅぇぉっゃゅょァィゥェォッャュョ']);
export function wrapText(ctx: Ctx, str: string, maxWidth: number): string[] {
  const out: string[] = [];
  let cur = '';
  for (const ch of str) {
    if (ch === '\n') {
      out.push(cur);
      cur = '';
      continue;
    }
    if (cur && ctx.measureText(cur + ch).width > maxWidth && !NO_LINE_START.has(ch)) {
      out.push(cur);
      cur = ch;
    } else {
      cur += ch;
    }
  }
  if (cur) out.push(cur);
  return out;
}
