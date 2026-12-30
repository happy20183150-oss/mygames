export type Pen = CanvasRenderingContext2D;
export const U = 16;
export const P = {
  k: '#09090e',
  n: '#161622',
  d: '#252638',
  s: '#3c3f56',
  l: '#686c87',
  h: '#a7abc2',
  w: '#f2ebd9',
  b: '#472814',
  m: '#7a461e',
  a: '#b5752e',
  g: '#ecc04b',
  y: '#fff3a8',
  r: '#5e1722',
  R: '#b83227',
  o: '#e87a24',
  c: '#113b54',
  t: '#228cb8',
  C: '#7ee8ff',
  f: '#163d28',
  e: '#2f7d48',
  G: '#82d46e',
  v: '#4f2e6e',
  V: '#aa72d6',
};
export type Ink = keyof typeof P;
export function pen(node: HTMLCanvasElement) {
  const p = node.getContext('2d')!;
  p.imageSmoothingEnabled = false;
  return p;
}
export function box(p: Pen, c: string, x: number, y: number, w = 1, h = 1) {
  p.fillStyle = c;
  p.fillRect(Math.floor(x), Math.floor(y), Math.floor(w), Math.floor(h));
}
export function frame(p: Pen, c: string, x: number, y: number, w: number, h: number) {
  box(p, c, x, y, w);
  box(p, c, x, y + h - 1, w);
  box(p, c, x, y, 1, h);
  box(p, c, x + w - 1, y, 1, h);
}
export function line(p: Pen, c: string, x: number, y: number, X: number, Y: number) {
  const n = Math.max(1, Math.ceil(Math.max(Math.abs(X - x), Math.abs(Y - y))));
  for (let i = 0; i <= n; i++) box(p, c, x + ((X - x) * i) / n, y + ((Y - y) * i) / n);
}
export function ditherRect(
  p: Pen,
  c: string,
  x: number,
  y: number,
  w: number,
  h: number,
  step = 2,
) {
  p.fillStyle = c;
  for (let j = 0; j < h; j++)
    for (let i = j % step; i < w; i += step) p.fillRect(Math.floor(x + i), Math.floor(y + j), 1, 1);
}
export function ditherGlow(p: Pen, c: string, x: number, y: number, r: number) {
  const size = Math.floor(r);
  for (let j = -size; j <= size; j++) {
    const half = Math.floor(Math.sqrt(size * size - j * j));
    const start = -half + ((half + j) & 1);
    p.fillStyle = c;
    for (let i = start; i <= half; i += 2) {
      if ((i * i + j * j) * 2 > size * size && (i + j) & 2) continue;
      p.fillRect(Math.floor(x + i), Math.floor(y + j), 1, 1);
    }
  }
}
export function corners(
  p: Pen,
  c: string,
  x: number,
  y: number,
  w: number,
  h: number,
  n = 6,
  b = 2,
) {
  for (const dx of [0, 1])
    for (const dy of [0, 1]) {
      box(p, P.k, x + dx * (w - n) - 1, y + dy * (h - b) - 1, n + 2, b + 2);
      box(p, P.k, x + dx * (w - b) - 1, y + dy * (h - n) - 1, b + 2, n + 2);
      box(p, c, x + dx * (w - n), y + dy * (h - b), n, b);
      box(p, c, x + dx * (w - b), y + dy * (h - n), b, n);
    }
}
export function spark(p: Pen, x: number, y: number, c = P.y, r = 2) {
  box(p, c, x - r, y, r * 2 + 1);
  box(p, c, x, y - r, 1, r * 2 + 1);
}
export function bar(p: Pen, value: number, max: number, color: string, x = 1, y = 14, w = 14) {
  box(p, P.k, x - 1, y - 1, w + 2, 3);
  box(p, P.s, x, y, w);
  box(p, color, x, y, Math.ceil(w * Math.max(0, Math.min(1, value / max))));
  for (let i = 3; i < w; i += 4) box(p, P.k, x + i, y);
}

// Compact horizontal runs shared by the canvas blitter and SVG icons.
type Run = [x: number, y: number, width: number, key: Ink];
const masks = new Map<string, Run[]>();
export function runs(bitmap: string) {
  const cached = masks.get(bitmap);
  if (cached) return cached;
  const result: Run[] = [];
  bitmap
    .trim()
    .split(/\s+/)
    .forEach((row, y) => {
      for (let x = 0; x < row.length;) {
        const key = row[x] as Ink;
        let i = x + 1;
        while (row[i] === key) i++;
        if (key in P) result.push([x, y, i - x, key]);
        x = i;
      }
    });
  masks.set(bitmap, result);
  return result;
}
export function stamp(
  p: Pen,
  bitmap: string,
  x: number,
  y: number,
  scale = 1,
  tint: Partial<typeof P> = {},
) {
  for (const [dx, dy, w, k] of runs(bitmap))
    box(p, tint[k] ?? P[k], x + dx * scale, y + dy * scale, w * scale, scale);
}
export const digits = [
  '75557',
  '26227',
  '71747',
  '71717',
  '55711',
  '74717',
  '74757',
  '71111',
  '75757',
  '75717',
];
export function digit(p: Pen, n: number, x: number, y: number, c = P.y) {
  const rows = digits[n];
  for (let j = 0; j < 5; j++)
    for (let i = 0; i < 3; i++) if (Number(rows[j]) & (4 >> i)) box(p, c, x + i, y + j);
}

// Rasterize each short-lived label once. Quantizing coverage keeps the enlarged
// glyphs and their one-pixel outline on the same grid as the sprites.
const captions = new Map<string, HTMLCanvasElement>();
export function caption(p: Pen, text: string, x: number, y: number, color: string, size = 11) {
  const key = size + color + text;
  let glyph = captions.get(key);
  if (!glyph) {
    glyph = document.createElement('canvas');
    const g = pen(glyph),
      font = 'bold ' + size + 'px monospace';
    g.font = font;
    glyph.width = Math.ceil(g.measureText(text).width) + 6;
    glyph.height = size + 6;
    g.imageSmoothingEnabled = false;
    g.font = font;
    g.fillStyle = color;
    g.fillText(text, 3, size + 1);
    const { width: w, height: h } = glyph;
    const data = g.getImageData(0, 0, w, h).data;
    g.clearRect(0, 0, w, h);
    for (const outline of [true, false]) {
      for (let i = 0; i < w * h; i++)
        if (data[i * 4 + 3] >= 100) {
          const u = i % w,
            v = Math.floor(i / w);
          if (outline) box(g, P.k, u - 1, v - 1, 3, 3);
          else box(g, color, u, v);
        }
    }
    if (captions.size >= 64) captions.clear();
    captions.set(key, glyph);
  }
  p.drawImage(
    glyph,
    Math.max(0, Math.min(p.canvas.width - glyph.width, Math.floor(x - glyph.width / 2))),
    Math.max(0, Math.floor(y - size)),
  );
}
