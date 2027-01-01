import type { ConstellationNode, JudgmentKind, PlayResult, TrackPalette } from '../shared/types';
import { DIFFICULTY_META } from '../shared/constants';
import {
  FONT_DISPLAY, FONT_JP, FONT_NUM, GOLD, ICE, JUDGMENT_COLOR, TAU,
  astrolabe, blit, clamp, glow, mix, mulberry, nebula, rgba, star,
} from './sprites';

type Ctx = CanvasRenderingContext2D;
interface XY { x: number; y: number }

/** Backing store for a CSS-sized canvas; falls back to its attributes when it has no layout yet. */
function prepare(canvas: HTMLCanvasElement): { c: Ctx; w: number; h: number } | null {
  const w = canvas.clientWidth || canvas.width || 300;
  const h = canvas.clientHeight || canvas.height || 150;
  const dpr = clamp(window.devicePixelRatio || 1, 1, 2);
  canvas.width = Math.max(1, Math.round(w * dpr));
  canvas.height = Math.max(1, Math.round(h * dpr));
  const c = canvas.getContext('2d');
  if (!c) return null;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, w, h);
  return { c, w, h };
}

function bounds(pts: readonly XY[]): { x: number; y: number; w: number; h: number } {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of pts) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Fits points into a box, keeping proportions but allowing up to 2x stretch to fill it. */
function fit(pts: readonly XY[], cx: number, cy: number, bw: number, bh: number): XY[] {
  const b = bounds(pts);
  let sx = bw / Math.max(1e-6, b.w);
  let sy = bh / Math.max(1e-6, b.h);
  sx = Math.min(sx, sy * 2);
  sy = Math.min(sy, sx * 2);
  return pts.map((p) => ({ x: cx + (p.x - b.x - b.w / 2) * sx, y: cy + (p.y - b.y - b.h / 2) * sy }));
}

export function drawConstellationPreview(
  canvas: HTMLCanvasElement, points: ReadonlyArray<{ x: number; y: number }>, palette: TrackPalette,
): void {
  const p = prepare(canvas);
  if (!p) return;
  const { c, w, h } = p;
  const m = Math.min(w, h);
  c.globalCompositeOperation = 'lighter';
  blit(c, nebula(palette.nebula, 2), w / 2, h / 2, Math.max(w, h) * 1.25, 0.65);
  blit(c, astrolabe(2, palette.primary, GOLD), w / 2, h / 2, m * 1.7, 0.2);
  const rnd = mulberry(points.length * 31 + 7);
  for (let i = 0; i < 26; i++) {
    c.fillStyle = `rgba(225,235,255,${(0.12 + rnd() * 0.4).toFixed(2)})`;
    const s = 0.6 + rnd();
    c.fillRect(rnd() * w, rnd() * h, s, s);
  }
  if (points.length < 2) return;
  const pad = Math.max(8, m * 0.13);
  // the top strip is left free for card badges
  const head = Math.min(30, h * 0.12);
  const pts = fit(points, w / 2, (h + head) / 2, w - pad * 2, h - pad * 2 - head);
  const g = c.createLinearGradient(0, h, w, 0);
  g.addColorStop(0, palette.primary);
  g.addColorStop(0.55, palette.secondary);
  g.addColorStop(1, palette.accent);
  c.beginPath();
  pts.forEach((q, i) => (i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y)));
  c.lineJoin = 'round';
  c.lineCap = 'round';
  c.strokeStyle = g;
  c.globalAlpha = 0.16;
  c.lineWidth = 6;
  c.stroke();
  c.globalAlpha = 0.95;
  c.lineWidth = 1.3;
  c.stroke();
  c.globalAlpha = 1;
  const every = Math.max(1, Math.round(pts.length / 11));
  pts.forEach((q, i) => {
    const major = i % every === 0 || i === pts.length - 1;
    blit(c, major ? star(i % (every * 3) ? palette.primary : GOLD) : glow(palette.primary), q.x, q.y, major ? 15 : 6, major ? 1 : 0.6);
  });
}

interface WovenNode { entry: XY; exit: XY; center: XY | null; r: number; judgment: JudgmentKind }

/**
 * A full run travels tens of screens upward, so drawn to scale it would be a vertical thread.
 * The journey is coiled into a spiral instead: progress becomes angle, sideways drift becomes radius.
 * Every entry, exit and orbit still comes from the player's own path.
 */
function weave(nodes: readonly ConstellationNode[], cx: number, cy: number, w: number, h: number): WovenNode[] {
  const raw: XY[] = [];
  for (const n of nodes) raw.push({ x: n.x, y: n.y }, { x: n.exitX, y: n.exitY });
  const b = bounds(raw);
  const plain = nodes.length < 14 || b.h < b.w * 2.4;
  let placed: XY[];
  if (plain) {
    placed = fit(raw, cx, cy, w, h);
  } else {
    const turns = clamp(nodes.length / 62, 0.94, 2.7);
    // cumulative distance keeps spacing even when the path doubles back
    const dist: number[] = [0];
    for (let i = 1; i < raw.length; i++) dist.push(dist[i - 1] + Math.hypot(raw[i].x - raw[i - 1].x, raw[i].y - raw[i - 1].y));
    const total = Math.max(1e-6, dist[dist.length - 1]);
    const lane = 0.62 / turns;
    // local mean removes slow drift so each turn stays inside its own lane
    const span = Math.max(6, Math.round(raw.length / (turns * 7)));
    const dev = raw.map((p, i) => {
      let s = 0;
      let k = 0;
      for (let j = Math.max(0, i - span); j <= Math.min(raw.length - 1, i + span); j++) {
        s += raw[j].x;
        k++;
      }
      return p.x - s / k;
    });
    const maxDev = Math.max(1, ...dev.map(Math.abs));
    placed = raw.map((_, i) => {
      const f = Math.sqrt(0.1 + 0.9 * (dist[i] / total));
      const a = -Math.PI / 2 + f * turns * TAU;
      const r = clamp(0.3 + (0.86 - 0.3) * ((f - 0.316) / 0.684) + (dev[i] / maxDev) * lane * 0.42, 0.12, 1);
      return { x: cx + Math.cos(a) * r * (w / 2), y: cy + Math.sin(a) * r * (h / 2) };
    });
  }
  const cap = Math.min(w, h) * (nodes.length > 160 ? 0.022 : nodes.length > 80 ? 0.032 : 0.055);
  return nodes.map((n, i) => {
    const entry = placed[i * 2];
    const exit = placed[i * 2 + 1];
    if (!n.orbit) return { entry, exit, center: null, r: 0, judgment: n.judgment };
    const r = clamp((n.orbit.radius / 100) * cap, cap * 0.55, cap * 1.4);
    return { entry, exit, center: { x: (entry.x + exit.x) / 2, y: (entry.y + exit.y) / 2 }, r, judgment: n.judgment };
  });
}

function paintConstellation(
  c: Ctx, nodes: readonly ConstellationNode[], palette: TrackPalette, cx: number, cy: number, w: number, h: number, u: number,
): void {
  c.save();
  c.globalCompositeOperation = 'lighter';
  const m = Math.min(w, h);
  // everything stays inside the box so an unframed canvas shows no cut edges
  blit(c, nebula(palette.nebula, 3), cx, cy, m, 0.85);
  blit(c, nebula(palette.primary, 5), cx, cy, m, 0.28);
  const line = mix(palette.primary, '#ffffff', 0.3);
  blit(c, astrolabe(0, line, GOLD), cx, cy, m, 0.5);
  blit(c, astrolabe(1, line, GOLD), cx, cy, m, 0.13, 0.3);
  blit(c, astrolabe(2, line, GOLD), cx, cy, m, 0.15);
  const rnd = mulberry(nodes.length * 17 + 91);
  for (let i = 0; i < 110; i++) {
    const s = (0.5 + rnd() * 1.1) * u;
    c.fillStyle = `rgba(226,234,255,${(0.08 + rnd() * 0.42).toFixed(2)})`;
    const a = rnd() * TAU;
    const d = Math.sqrt(rnd()) * m * 0.48;
    c.fillRect(cx + Math.cos(a) * d, cy + Math.sin(a) * d, s, s);
  }
  if (nodes.length === 0) {
    blit(c, star(GOLD), cx, cy, 60 * u, 0.8);
    c.restore();
    return;
  }

  const woven = weave(nodes, cx, cy, m * 0.93, m * 0.93);
  const dense = clamp(70 / woven.length, 0.5, 1);
  c.lineCap = 'round';
  c.lineJoin = 'round';
  // normal blending from here: stacked additive strokes would bleach the judgment colours to white
  c.globalCompositeOperation = 'source-over';
  woven.forEach((n, i) => {
    const color = JUDGMENT_COLOR[n.judgment];
    const miss = n.judgment === 'miss';
    c.setLineDash(miss ? [2 * u, 4 * u] : []);
    c.beginPath();
    if (i > 0) {
      const q = woven[i - 1];
      c.moveTo(q.exit.x, q.exit.y);
      if (miss) {
        // fractured: the thread jumps sideways halfway
        const mx = (q.exit.x + n.entry.x) / 2;
        const my = (q.exit.y + n.entry.y) / 2;
        c.lineTo(mx + 3 * u, my - 3 * u);
        c.moveTo(mx - 3 * u, my + 3 * u);
      }
      c.lineTo(n.entry.x, n.entry.y);
    } else {
      c.moveTo(n.entry.x, n.entry.y);
    }
    c.lineTo(n.exit.x, n.exit.y);
    c.strokeStyle = rgba(color, 0.15);
    c.lineWidth = 5.5 * u * dense;
    c.stroke();
    c.strokeStyle = rgba(color, miss ? 0.6 : 0.85);
    c.lineWidth = 1.25 * u;
    c.stroke();
    if (n.center && !miss) {
      c.beginPath();
      c.arc(n.center.x, n.center.y, n.r, 0, TAU);
      c.strokeStyle = rgba(n.judgment === 'prism' ? ICE : color, 0.5);
      c.lineWidth = u;
      c.stroke();
    }
  });
  c.setLineDash([]);
  woven.forEach((n) => {
    const color = JUDGMENT_COLOR[n.judgment];
    if (n.judgment === 'miss') {
      blit(c, glow(color), n.entry.x, n.entry.y, 12 * u, 0.7);
      return;
    }
    const major = n.center !== null;
    const at = n.center ?? n.entry;
    blit(c, glow(color), at.x, at.y, (major ? 34 : 18) * u * dense, 0.55);
    blit(c, star(color), at.x, at.y, (major ? 27 : 12) * u * dense, 1, n.judgment === 'prism' ? 0 : Math.PI / 4);
  });
  c.restore();
}

export function drawConstellationArt(
  canvas: HTMLCanvasElement, nodes: readonly ConstellationNode[], palette: TrackPalette,
): void {
  const p = prepare(canvas);
  if (!p) return;
  paintConstellation(p.c, nodes, palette, p.w / 2, p.h / 2, p.w, p.h, clamp(Math.min(p.w, p.h) / 320, 0.7, 1.7));
}

const W = 1080;
const H = 1350;

function fitText(c: Ctx, text: string, weight: number, px: number, family: string, max: number): void {
  c.font = `${weight} ${px}px ${family}`;
  const w = c.measureText(text).width;
  if (w > max) c.font = `${weight} ${Math.floor((px * max) / w)}px ${family}`;
}

/** 1080×1350 share card as a PNG data URL. */
export async function renderConstellationCardPng(result: PlayResult): Promise<string> {
  try {
    await document.fonts?.ready;
  } catch {
    /* system fallbacks are fine */
  }
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext('2d');
  if (!c) throw new Error('2D canvas unavailable');
  const { palette } = result;
  const diff = DIFFICULTY_META[result.difficulty];

  const bg = c.createLinearGradient(0, 0, W * 0.3, H);
  bg.addColorStop(0, palette.bgTop);
  bg.addColorStop(1, palette.bgBottom);
  c.fillStyle = bg;
  c.fillRect(0, 0, W, H);
  c.globalCompositeOperation = 'lighter';
  blit(c, nebula(palette.secondary, 4), 900, 260, 1100, 0.35);
  blit(c, nebula(palette.primary, 6), 150, 1150, 1100, 0.3);
  c.globalCompositeOperation = 'source-over';

  paintConstellation(c, result.constellation, palette, W / 2, 590, 780, 780, 2.05);

  // engraved double frame
  c.strokeStyle = rgba(GOLD, 0.75);
  c.lineWidth = 3;
  c.beginPath();
  c.roundRect(30, 30, W - 60, H - 60, 34);
  c.stroke();
  c.strokeStyle = rgba(GOLD, 0.28);
  c.lineWidth = 1.5;
  c.beginPath();
  c.roundRect(44, 44, W - 88, H - 88, 26);
  c.stroke();

  c.textBaseline = 'alphabetic';
  c.textAlign = 'left';
  c.fillStyle = '#ffffff';
  c.font = `800 46px ${FONT_DISPLAY}`;
  c.fillText('ORBITA', 84, 124);
  c.fillStyle = rgba(GOLD, 0.95);
  c.font = `700 24px ${FONT_JP}`;
  c.fillText('星弦スリング', 86, 160);

  c.font = `700 28px ${FONT_NUM}`;
  const badge = `${diff.label}  Lv.${result.level}`;
  const bw = c.measureText(badge).width + 48;
  c.beginPath();
  c.roundRect(W - 84 - bw, 86, bw, 56, 28);
  c.fillStyle = rgba(diff.color, 0.16);
  c.fill();
  c.strokeStyle = diff.color;
  c.lineWidth = 2.5;
  c.stroke();
  c.fillStyle = diff.color;
  c.textAlign = 'center';
  c.fillText(badge, W - 84 - bw / 2, 124);

  // lower panel keeps text legible over the brightest skies
  const shade = c.createLinearGradient(0, 960, 0, 1090);
  shade.addColorStop(0, 'rgba(5,8,26,0)');
  shade.addColorStop(1, 'rgba(5,8,26,0.72)');
  c.fillStyle = shade;
  c.beginPath();
  c.roundRect(46, 960, W - 92, H - 1006, [0, 0, 24, 24]);
  c.fill();

  c.textAlign = 'left';
  c.fillStyle = '#ffffff';
  fitText(c, result.trackTitle, 800, 58, FONT_DISPLAY, 620);
  c.fillText(result.trackTitle, 84, 1068);
  c.fillStyle = 'rgba(214,224,255,0.72)';
  fitText(c, result.trackSubtitle, 600, 25, FONT_JP, 620);
  c.fillText(result.trackSubtitle, 86, 1108);

  c.textAlign = 'right';
  const gradeFill = c.createLinearGradient(0, 960, 0, 1110);
  gradeFill.addColorStop(0, '#fff6d8');
  gradeFill.addColorStop(0.55, GOLD);
  gradeFill.addColorStop(1, '#e8953f');
  c.save();
  c.shadowColor = rgba(GOLD, 0.7);
  c.shadowBlur = 40;
  c.fillStyle = result.grade === 'F' ? JUDGMENT_COLOR.miss : gradeFill;
  c.font = `800 150px ${FONT_DISPLAY}`;
  c.fillText(result.grade, W - 84, 1108);
  c.restore();

  const stat = (label: string, value: string, x: number, align: CanvasTextAlign): void => {
    c.textAlign = align;
    c.fillStyle = 'rgba(190,205,245,0.7)';
    c.font = `700 20px ${FONT_NUM}`;
    c.fillText(label, x, 1168);
    c.fillStyle = '#ffffff';
    c.font = `700 46px ${FONT_NUM}`;
    c.fillText(value, x, 1216);
  };
  stat('SCORE', Math.round(result.score).toLocaleString('en-US'), 84, 'left');
  stat('ACCURACY', `${result.accuracy.toFixed(2)}%`, W / 2 + 30, 'center');
  stat('MAX COMBO', String(result.maxCombo), W - 84, 'right');

  const ribbon = result.isAllPrism ? 'ALL PRISM' : result.isFullCombo ? 'FULL COMBO' : '';
  const tags = [ribbon, result.isAutoplay ? 'AUTOPLAY' : ''].filter(Boolean).join('  /  ');
  c.textAlign = 'left';
  if (tags) {
    c.font = `700 25px ${FONT_NUM}`;
    const tw = c.measureText(tags).width + 44;
    c.beginPath();
    c.roundRect(84, 1244, tw, 46, 23);
    c.fillStyle = ribbon ? gradeSolid(c, 84, tw) : 'rgba(160,180,230,0.22)';
    c.fill();
    c.fillStyle = ribbon ? '#1a1436' : '#ffffff';
    c.fillText(tags, 106, 1276);
  }
  c.textAlign = 'right';
  c.fillStyle = rgba(ICE, 0.95);
  c.font = `700 30px ${FONT_NUM}`;
  c.fillText('#ORBITA', W - 84, 1278);

  return canvas.toDataURL('image/png');
}

function gradeSolid(c: Ctx, x: number, w: number): CanvasGradient {
  const g = c.createLinearGradient(x, 0, x + w, 0);
  g.addColorStop(0, '#fff0c2');
  g.addColorStop(0.6, GOLD);
  g.addColorStop(1, ICE);
  return g;
}
