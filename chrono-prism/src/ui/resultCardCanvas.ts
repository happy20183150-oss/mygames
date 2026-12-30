import { DIFFICULTY_META, GRADE_COLOR, JUDGMENT_META } from '../shared/constants';
import type { Judgment, PlayResult, TrackPalette } from '../shared/types';
import { binTiming, clamp, formatMs, formatPct, formatRate, formatScore, num } from './format';
import { layoutGlyphs } from './glyphs';

const W = 1200;
const H = 630;
const TECH = '"Bahnschrift","DIN Alternate","Avenir Next","Segoe UI","Hiragino Sans","Yu Gothic UI",sans-serif';
const DEFAULT_PALETTE: TrackPalette = {
  primary: '#26f7ff', secondary: '#ff3fb4', accent: '#ffd166', bgDeep: '#040718', fogColor: '#0a0f2e',
};
const ORDER: readonly Judgment[] = ['prism', 'perfect', 'great', 'good', 'miss'];

type G = CanvasRenderingContext2D;

function alpha(hex: string, a: number): string {
  const v = Number.parseInt(hex.slice(1, 7), 16);
  return Number.isFinite(v) ? `rgba(${(v >> 16) & 255},${(v >> 8) & 255},${v & 255},${a})` : `rgba(255,255,255,${a})`;
}

/** Deterministic noise so exporting the same result twice yields the same card. */
function random(seed: number): () => number {
  let s = (Math.floor(num(seed)) >>> 0) || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function text(g: G, str: string, x: number, y: number, size: number, color: string, opts: { align?: CanvasTextAlign; weight?: number; max?: number } = {}): void {
  g.font = `${opts.weight ?? 700} ${size}px ${TECH}`;
  g.textAlign = opts.align ?? 'left';
  g.textBaseline = 'alphabetic';
  g.fillStyle = color;
  let s = size;
  while (opts.max && g.measureText(str).width > opts.max && s > 14) {
    s -= 1;
    g.font = `${opts.weight ?? 700} ${s}px ${TECH}`;
  }
  g.fillText(str, x, y);
}

function glyphs(g: G, str: string, x: number, y: number, height: number, stroke: number, gap: number, style: string | CanvasGradient, glow?: string): number {
  const { glyphs: list, width } = layoutGlyphs(str, gap);
  const k = height / 60;
  g.save();
  g.translate(x, y);
  g.scale(k, k);
  g.lineWidth = stroke;
  g.lineJoin = 'miter';
  g.miterLimit = 3;
  g.strokeStyle = style;
  if (glow) {
    g.shadowColor = glow;
    g.shadowBlur = 38;
  }
  for (const item of list) {
    g.save();
    g.translate(item.x, 0);
    g.stroke(new Path2D(item.d));
    g.restore();
  }
  g.restore();
  return width * k;
}

function backdrop(g: G, p: TrackPalette, rnd: () => number): void {
  g.fillStyle = p.bgDeep;
  g.fillRect(0, 0, W, H);
  const cx = 610;
  const cy = 262;
  const glow = (x: number, y: number, r: number, c: string, a: number): void => {
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, alpha(c, a));
    grad.addColorStop(1, alpha(c, 0));
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);
  };
  g.globalCompositeOperation = 'lighter';
  glow(cx, cy, 560, p.secondary, 0.34);
  glow(0, H, 620, p.primary, 0.2);
  for (let i = 1; i < 11; i++) {
    const r = 40 * Math.pow(1.36, i);
    g.beginPath();
    for (let s = 0; s <= 6; s++) {
      const a = (s / 6) * Math.PI * 2 + Math.PI / 6;
      if (s === 0) g.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      else g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    }
    g.strokeStyle = alpha(i % 3 === 0 ? p.accent : i % 2 ? p.primary : p.secondary, 0.07 + i * 0.022);
    g.lineWidth = 1 + i * 0.12;
    g.stroke();
  }
  for (let i = 0; i < 130; i++) {
    const a = rnd() * Math.PI * 2;
    const r = 120 + rnd() * 620;
    const len = 4 + (r / 620) * 34 * rnd();
    g.strokeStyle = `rgba(210,235,255,${0.08 + 0.4 * rnd()})`;
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    g.lineTo(cx + Math.cos(a) * (r + len), cy + Math.sin(a) * (r + len));
    g.stroke();
  }
  g.globalCompositeOperation = 'source-over';
}

function crystal(g: G, p: TrackPalette, x: number, y: number, R: number): void {
  const ring = [0, 1, 2, 3].map((i) => {
    const a = 0.5 + (i * Math.PI) / 2;
    return [x + Math.cos(a) * R * 0.6, y + Math.sin(a) * R * 0.15] as const;
  });
  g.save();
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 4; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % 4];
    for (const dir of [-1, 1]) {
      const grad = g.createLinearGradient(a[0], y + dir * R, b[0], b[1]);
      grad.addColorStop(0, alpha(dir < 0 ? p.primary : p.secondary, 0.42));
      grad.addColorStop(1, alpha(i % 2 ? p.accent : p.primary, 0.12));
      g.beginPath();
      g.moveTo(x, y + dir * R);
      g.lineTo(a[0], a[1]);
      g.lineTo(b[0], b[1]);
      g.closePath();
      g.fillStyle = grad;
      g.fill();
      g.strokeStyle = 'rgba(235,248,255,0.62)';
      g.lineWidth = 1.5;
      g.stroke();
    }
  }
  g.lineWidth = 3;
  g.strokeStyle = alpha(p.accent, 0.85);
  g.beginPath();
  g.ellipse(x, y, R * 1.05, R * 0.22, -0.2, 0.3, Math.PI * 1.75);
  g.stroke();
  g.restore();
}

/** Draws the 1200×630 share card and resolves to a PNG data URL. */
export async function renderResultCardPng(result: PlayResult, palette: TrackPalette = DEFAULT_PALETTE): Promise<string> {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d');
  if (!g) throw new Error('Canvas 2D is unavailable, so the play card cannot be drawn.');
  const p = palette;
  const ink = '#f4f8ff';
  const dim = 'rgba(214,226,250,0.72)';
  const gradeColor = GRADE_COLOR[result.grade];
  const diff = DIFFICULTY_META[result.difficulty];

  backdrop(g, p, random(result.timestamp || result.score));
  crystal(g, p, 610, 262, 158);

  // left column: identity + grade + score
  const shade = g.createLinearGradient(0, 0, 560, 0);
  shade.addColorStop(0, 'rgba(3,5,16,0.82)');
  shade.addColorStop(1, 'rgba(3,5,16,0)');
  g.fillStyle = shade;
  g.fillRect(0, 0, 560, H);
  text(g, result.trackTitle, 56, 84, 40, ink, { max: 480 });
  g.fillStyle = diff.color;
  g.fillRect(56, 104, 5, 26);
  text(g, `${result.difficultyLabel}  LV ${result.level}${result.playbackRate !== 1 ? `  ${formatRate(result.playbackRate)}` : ''}`, 74, 126, 24, ink, { max: 440 });

  const fill = g.createLinearGradient(0, 0, 0, 60);
  fill.addColorStop(0, '#ffffff');
  fill.addColorStop(0.55, gradeColor);
  fill.addColorStop(1, gradeColor);
  const gw = layoutGlyphs(result.grade, 18).width / 60;
  const gh = Math.min(156, 350 / gw);
  glyphs(g, result.grade, 64, 178 + (156 - gh) / 2, gh, 11, 18, fill, gradeColor);

  const tags = [
    !result.isCleared && 'TRACK FAILED',
    result.isAllPerfect ? 'ALL PERFECT' : result.isFullCombo && 'FULL COMBO',
    result.isNewRecord && 'NEW RECORD',
    result.isAutoplay && 'AUTOPLAY SHOWCASE',
  ].filter(Boolean).join('  /  ');
  if (tags) text(g, tags, 58, 382, 22, p.accent, { max: 420 });
  text(g, formatScore(result.score), 52, 474, 92, ink, { max: 470 });
  text(g, 'ACCURACY', 58, 520, 16, dim);
  text(g, formatPct(result.accuracy), 58, 553, 30, ink);
  text(g, 'MAX COMBO', 246, 520, 16, dim);
  text(g, `${result.maxCombo} / ${result.totalNotes}`, 246, 553, 30, ink, { max: 220 });

  // right column: judgments + timing
  const px = 772;
  const pw = 372;
  g.fillStyle = 'rgba(5,8,22,0.78)';
  g.strokeStyle = alpha(p.primary, 0.5);
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(px, 56);
  g.lineTo(px + pw - 26, 56);
  g.lineTo(px + pw, 82);
  g.lineTo(px + pw, 560);
  g.lineTo(px + 26, 560);
  g.lineTo(px, 534);
  g.closePath();
  g.fill();
  g.stroke();
  const total = Math.max(1, result.totalNotes);
  ORDER.forEach((j, i) => {
    const y = 104 + i * 40;
    text(g, JUDGMENT_META[j].label, px + 28, y, 19, ink);
    g.fillStyle = 'rgba(255,255,255,0.1)';
    g.fillRect(px + 134, y - 10, 138, 6);
    g.fillStyle = JUDGMENT_META[j].color;
    g.fillRect(px + 134, y - 10, 138 * clamp(result.counts[j] / total, 0, 1), 6);
    text(g, String(result.counts[j]), px + pw - 28, y, 22, ink, { align: 'right' });
  });

  const hx = px + 28;
  const hw = pw - 56;
  const base = 462;
  const { bins, max } = binTiming(result.timingErrorsMs);
  const slot = hw / bins.length;
  g.fillStyle = 'rgba(255,255,255,0.07)';
  g.fillRect(hx + hw / 2 - (25 / 280) * hw, 312, (50 / 280) * hw, base - 312);
  bins.forEach((b, i) => {
    if (max === 0 || b.count === 0) return;
    const bh = Math.max(2, (b.count / max) * (base - 326));
    g.fillStyle = p.primary;
    g.fillRect(hx + i * slot + 1, base - bh, slot - 2, bh);
  });
  g.fillStyle = 'rgba(255,255,255,0.35)';
  g.fillRect(hx, base, hw, 1);
  g.fillRect(hx + hw / 2, 312, 1, base - 312);
  text(g, 'EARLY', hx, base + 22, 14, dim);
  text(g, '0 ms', hx + hw / 2, base + 22, 14, dim, { align: 'center' });
  text(g, 'LATE', hx + hw, base + 22, 14, dim, { align: 'right' });
  text(g, `MEAN ${formatMs(result.meanOffsetMs)} ms`, hx, base + 66, 20, ink);
  text(g, `SD ${Math.abs(num(result.stdDevMs)).toFixed(1)} ms`, hx + hw, base + 66, 20, ink, { align: 'right' });

  // watermark
  const mark = g.createLinearGradient(0, 0, 500, 0);
  mark.addColorStop(0, '#ffffff');
  mark.addColorStop(1, p.primary);
  const w1 = glyphs(g, 'CHRONO PRISM', px, 584, 17.5, 8, 20, mark);
  glyphs(g, '// OVERDRIVE', px + w1 + 14, 584, 17.5, 6, 20, p.accent);

  return canvas.toDataURL('image/png');
}
