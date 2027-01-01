import type { JudgmentKind, NoteKind } from '../shared/types';

export type RGB = readonly [number, number, number];

export const TAU = Math.PI * 2;
export const GOLD = '#ffd98a';
export const DEEP_GOLD = '#f0ac4c';
export const ICE = '#9ff6ff';

export const FONT_NUM = '"Space Grotesk", "Outfit", system-ui, sans-serif';
export const FONT_DISPLAY = '"Outfit", "Noto Sans JP", system-ui, sans-serif';
export const FONT_JP = '"Noto Sans JP", "Hiragino Sans", "Outfit", system-ui, sans-serif';

/** Judgment hues are fixed across tracks so players learn them once. */
export const JUDGMENT_COLOR: Record<JudgmentKind, string> = {
  prism: '#ffdf94',
  perfect: '#63f0ff',
  great: '#b294ff',
  good: '#9fb9dc',
  miss: '#ff5573',
};

/** Same for note hues: gold = hold, cyan = tap, rose = flick, violet = two fingers. */
export const NOTE_COLOR: Record<NoteKind, string> = {
  tether: GOLD,
  pulse: '#6ff3ff',
  flick: '#ff86c8',
  binary: '#b7a0ff',
};

export const clamp = (x: number, lo: number, hi: number): number => (x < lo ? lo : x > hi ? hi : x);
export const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

const parsed = new Map<string, RGB>();

/** Accepts #rgb, #rrggbb(aa) and rgb()/rgba(); anything else falls back to a soft blue. */
export function parseColor(css: string): RGB {
  const hit = parsed.get(css);
  if (hit) return hit;
  let out: RGB = [140, 170, 255];
  const hex = /^#([0-9a-f]{3,8})$/i.exec(css.trim());
  if (hex) {
    const h = hex[1];
    const at = (i: number): number =>
      h.length < 6 ? parseInt(h[i] + h[i], 16) : parseInt(h.slice(i * 2, i * 2 + 2), 16);
    out = [at(0), at(1), at(2)];
  } else {
    const nums = css.match(/[\d.]+/g);
    if (/^rgb/i.test(css) && nums && nums.length >= 3) out = [Number(nums[0]), Number(nums[1]), Number(nums[2])];
  }
  parsed.set(css, out);
  return out;
}

export function rgba(css: string, a: number): string {
  const [r, g, b] = parseColor(css);
  return `rgba(${r},${g},${b},${clamp01(a).toFixed(3)})`;
}

export function mix(a: string, b: string, t: number): string {
  const x = parseColor(a);
  const y = parseColor(b);
  const c = (i: number): string => Math.round(lerp(x[i], y[i], t)).toString(16).padStart(2, '0');
  return `#${c(0)}${c(1)}${c(2)}`;
}

/** Deterministic PRNG so skies and card art are stable between redraws. */
export function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type Sprite = HTMLCanvasElement;

const cache = new Map<string, Sprite>();
const MAX_SPRITES = 160;

function bake(key: string, w: number, h: number, paint: (c: CanvasRenderingContext2D) => void): Sprite {
  const hit = cache.get(key);
  if (hit) return hit;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const c = canvas.getContext('2d');
  if (c) paint(c);
  // palettes change between tracks; drop the oldest rather than growing without bound
  if (cache.size >= MAX_SPRITES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, canvas);
  return canvas;
}

/** Draw a sprite centred on (x, y). */
export function blit(
  c: CanvasRenderingContext2D, s: Sprite, x: number, y: number, size: number, alpha = 1, rot = 0, stretch = 1,
): void {
  if (alpha <= 0.004 || size <= 0.2 || s.width === 0) return;
  const prev = c.globalAlpha;
  c.globalAlpha = prev * Math.min(1, alpha);
  const w = size * stretch;
  const h = (size * s.height) / s.width;
  if (rot === 0) {
    c.drawImage(s, x - w / 2, y - h / 2, w, h);
  } else {
    c.save();
    c.translate(x, y);
    c.rotate(rot);
    c.drawImage(s, -w / 2, -h / 2, w, h);
    c.restore();
  }
  c.globalAlpha = prev;
}

/** Soft radial bloom with a faint hot centre. */
export function glow(color: string): Sprite {
  return bake(`glow${color}`, 128, 128, (c) => {
    const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, rgba(mix(color, '#ffffff', 0.55), 0.9));
    g.addColorStop(0.12, rgba(mix(color, '#ffffff', 0.2), 0.6));
    g.addColorStop(0.32, rgba(color, 0.24));
    g.addColorStop(0.62, rgba(color, 0.07));
    g.addColorStop(1, rgba(color, 0));
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  });
}

function flarePath(c: CanvasRenderingContext2D, cx: number, cy: number, long: number, short: number, waist: number): void {
  c.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 ? waist : i % 4 ? short : long;
    const a = (i * Math.PI) / 4 - Math.PI / 2;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) c.moveTo(x, y);
    else c.lineTo(x, y);
  }
  c.closePath();
}

/** Four-point observatory star with a hot core. */
export function star(color: string): Sprite {
  return bake(`star${color}`, 160, 160, (c) => {
    const halo = c.createRadialGradient(80, 80, 0, 80, 80, 80);
    halo.addColorStop(0, rgba(color, 0.55));
    halo.addColorStop(0.3, rgba(color, 0.15));
    halo.addColorStop(1, rgba(color, 0));
    c.fillStyle = halo;
    c.fillRect(0, 0, 160, 160);
    const g = c.createRadialGradient(80, 80, 0, 80, 80, 74);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.25, mix(color, '#ffffff', 0.6));
    g.addColorStop(0.7, color);
    g.addColorStop(1, rgba(color, 0));
    c.fillStyle = g;
    flarePath(c, 80, 80, 76, 52, 9);
    c.fill();
    c.beginPath();
    c.arc(80, 80, 9, 0, TAU);
    c.fillStyle = '#ffffff';
    c.fill();
  });
}

/** Faceted diamond prism. */
export function crystal(color: string): Sprite {
  return bake(`crystal${color}`, 128, 128, (c) => {
    const p = (x: number, y: number): readonly [number, number] => [64 + x, 64 + y];
    const top = p(0, -54);
    const right = p(38, 0);
    const bottom = p(0, 54);
    const left = p(-38, 0);
    const mid = p(-6, -6);
    const facet = (pts: ReadonlyArray<readonly [number, number]>, fill: string): void => {
      c.beginPath();
      pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
      c.closePath();
      c.fillStyle = fill;
      c.fill();
    };
    facet([top, mid, left], mix(color, '#ffffff', 0.82));
    facet([top, right, mid], mix(color, '#ffffff', 0.42));
    facet([left, mid, bottom], mix(color, '#ffffff', 0.12));
    facet([mid, right, bottom], mix(color, '#141a4a', 0.38));
    c.beginPath();
    [top, right, bottom, left].forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.closePath();
    c.lineJoin = 'round';
    c.lineWidth = 3;
    c.strokeStyle = 'rgba(255,255,255,0.95)';
    c.stroke();
  });
}

/**
 * Cloudy wisp built from overlapping blooms. `opaque` bakes it on black for additive use over a filled
 * canvas, which avoids the banding that premultiplied low-alpha pixels show when enlarged.
 */
export function nebula(color: string, seed: number, opaque = false): Sprite {
  const S = 512;
  return bake(`neb${color}${seed}${opaque}`, S, S, (c) => {
    const rnd = mulberry(seed * 977 + 13);
    if (opaque) {
      c.fillStyle = '#000';
      c.fillRect(0, 0, S, S);
    }
    c.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 18; i++) {
      const t = (i + 1) / 18;
      const a = t * 5.2 + seed;
      const d = Math.sqrt(t) * 128;
      const x = S / 2 + Math.cos(a) * d + (rnd() - 0.5) * 60;
      const y = S / 2 + Math.sin(a) * d * 0.7 + (rnd() - 0.5) * 60;
      const r = Math.min(90 + rnd() * 100, x, y, S - x, S - y);
      if (r < 12) continue;
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      const peak = 0.09 + rnd() * 0.09;
      g.addColorStop(0, rgba(color, peak));
      g.addColorStop(0.5, rgba(color, peak * 0.36));
      g.addColorStop(1, rgba(color, 0));
      c.fillStyle = g;
      c.fillRect(x - r, y - r, r * 2, r * 2);
    }
  });
}

/** Edge light used for overdrive and damage; stretched over the viewport. */
export function vignette(color: string): Sprite {
  return bake(`vig${color}`, 128, 128, (c) => {
    const g = c.createRadialGradient(64, 64, 40, 64, 64, 90);
    g.addColorStop(0, rgba(color, 0));
    g.addColorStop(0.55, rgba(color, 0.16));
    g.addColorStop(1, rgba(color, 0.85));
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  });
}

/** Engraved astrolabe plates. `plate` 0 = degree limb, 1 = ecliptic circles, 2 = inner hour ring. */
export function astrolabe(plate: 0 | 1 | 2, line: string, gold: string): Sprite {
  const S = 1024;
  return bake(`astro${plate}${line}${gold}`, S, S, (c) => {
    const m = S / 2;
    c.translate(m, m);
    const ring = (r: number, w: number, color: string, a: number, dash: number[] = []): void => {
      c.setLineDash(dash);
      c.beginPath();
      c.arc(0, 0, r, 0, TAU);
      c.lineWidth = w;
      c.strokeStyle = rgba(color, a);
      c.stroke();
      c.setLineDash([]);
    };
    const ticks = (n: number, r0: number, r1: number, w: number, color: string, a: number, skip = 0): void => {
      c.beginPath();
      for (let i = 0; i < n; i++) {
        if (skip && i % skip === 0) continue;
        const t = (i / n) * TAU;
        c.moveTo(Math.cos(t) * r0, Math.sin(t) * r0);
        c.lineTo(Math.cos(t) * r1, Math.sin(t) * r1);
      }
      c.lineWidth = w;
      c.strokeStyle = rgba(color, a);
      c.stroke();
    };
    if (plate === 0) {
      ring(500, 1.6, gold, 0.75);
      ring(470, 1, gold, 0.4);
      ticks(180, 484, 499, 1, gold, 0.4, 5);
      ticks(36, 470, 499, 1.8, gold, 0.8);
      ring(456, 1, line, 0.28, [2, 9]);
      c.fillStyle = rgba(gold, 0.7);
      c.font = `500 15px ${FONT_NUM}`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      for (let i = 0; i < 12; i++) {
        c.save();
        c.rotate((i / 12) * TAU);
        c.fillText(String(i * 30).padStart(3, '0'), 0, -446);
        c.restore();
      }
    } else if (plate === 1) {
      ring(396, 1.4, line, 0.5);
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * TAU;
        c.beginPath();
        c.arc(Math.cos(a) * 132, Math.sin(a) * 132, 264, 0, TAU);
        c.lineWidth = 1.2;
        c.strokeStyle = rgba(i === 0 ? gold : line, i === 0 ? 0.55 : 0.3);
        c.stroke();
      }
      ticks(24, 384, 408, 1.4, line, 0.55);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU + 0.26;
        const x = Math.cos(a) * 396;
        const y = Math.sin(a) * 396;
        c.beginPath();
        c.arc(x, y, i % 2 ? 4 : 6.5, 0, TAU);
        c.fillStyle = rgba(i % 2 ? line : gold, 0.95);
        c.fill();
      }
    } else {
      ring(300, 1.4, gold, 0.6);
      ring(286, 1, line, 0.35, [16, 10]);
      ticks(60, 300, 310, 1.2, line, 0.55);
      ticks(12, 300, 322, 2, gold, 0.8);
      c.beginPath();
      for (let k = 0; k < 2; k++) {
        for (let i = 0; i < 4; i++) {
          const a = (i / 3) * TAU + (k * Math.PI) / 3;
          if (i === 0) c.moveTo(Math.cos(a) * 286, Math.sin(a) * 286);
          else c.lineTo(Math.cos(a) * 286, Math.sin(a) * 286);
        }
      }
      c.lineWidth = 1;
      c.strokeStyle = rgba(line, 0.26);
      c.stroke();
    }
  });
}

/** Text with its bloom baked in, so popups cost one drawImage. Returned at 2x density. */
export function label(text: string, px: number, colors: readonly string[], font = FONT_NUM, weight = 700): Sprite {
  return bake(`label${text}|${px}|${colors.join()}|${font}|${weight}`, Math.ceil((text.length * px * 1.15 + px * 2) * 2), px * 5, (c) => {
    const w = c.canvas.width;
    const h = c.canvas.height;
    c.font = `${weight} ${px * 2}px ${font}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const tw = c.measureText(text).width;
    const g = c.createLinearGradient(w / 2 - tw / 2, 0, w / 2 + tw / 2, 0);
    colors.forEach((col, i) => g.addColorStop(colors.length > 1 ? i / (colors.length - 1) : 0, col));
    c.shadowColor = rgba(colors[0], 0.9);
    c.shadowBlur = px * 0.9;
    c.fillStyle = g;
    c.fillText(text, w / 2, h / 2);
    c.shadowBlur = 0;
    c.lineWidth = px * 0.16;
    c.strokeStyle = 'rgba(6,9,28,0.55)';
    c.strokeText(text, w / 2, h / 2);
    c.fillText(text, w / 2, h / 2);
  });
}
