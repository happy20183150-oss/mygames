import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  EUROPEAN_ROULETTE_WHEEL,
  JUGGLER_REELS,
  JUGGLER_REEL_STOPS,
  SLOT_DRUM_STOPS,
  SLOT_SYMBOLS,
  type JugglerDataLampState,
  type JugglerSymbol,
  type PlayingCard,
  type RouletteBetType
} from '../types/contracts';

/* ------------------------------------------------------------------ */
/* Small deterministic helpers                                         */
/* ------------------------------------------------------------------ */

export type Rng = () => number;

/** Deterministic PRNG so the city looks identical on every load. */
export function createRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function css(color: number): string {
  return `#${color.toString(16).padStart(6, '0')}`;
}

type DrawFn = (ctx: CanvasRenderingContext2D, w: number, h: number, rnd: Rng) => void;

/** Requested everywhere; three.js clamps it to what the GPU supports. */
const ANISOTROPY = 16;

function makeCanvasTexture(w: number, h: number, seed: number, draw: DrawFn): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) draw(ctx, w, h, createRng(seed));
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = ANISOTROPY;
  return tex;
}

function speckle(ctx: CanvasRenderingContext2D, w: number, h: number, rnd: Rng, count: number, alpha: number, max = 2): void {
  for (let i = 0; i < count; i++) {
    const light = rnd() > 0.5;
    ctx.fillStyle = light ? `rgba(255,255,255,${alpha * rnd()})` : `rgba(0,0,0,${alpha * rnd()})`;
    const s = 0.6 + rnd() * max;
    ctx.fillRect(rnd() * w, rnd() * h, s, s);
  }
}

/* ------------------------------------------------------------------ */
/* Paired PBR tiles: albedo + tangent-space normal + roughness         */
/* ------------------------------------------------------------------ */

/** Major tiles are authored at this size; roughness is stored at half of it. */
const TILE_PX = 1024;

/**
 * A tile is painted onto two canvases at once: `a` holds near-white albedo (tinted by
 * `material.color`) and `d` holds surface data, height in red and roughness in green.
 */
interface TileCanvas {
  a: CanvasRenderingContext2D;
  d: CanvasRenderingContext2D;
  s: number;
  rnd: Rng;
}

interface TileRecipe {
  /** Metres covered by one repeat. */
  tile: number;
  /** Slope multiplier of the Sobel pass. */
  relief: number;
  /** Per-pixel grain: height, albedo and roughness contribution. */
  grain: [number, number, number];
  /** Soft cloudy variation: height, albedo and roughness contribution. */
  cloud: [number, number, number];
  /** Long-wave tone drift sampled across several repeats, hiding the tiling of big grounds. */
  macro?: number;
  /** Macro lows turn into slightly damp, glossier patches. */
  damp?: boolean;
  draw: (t: TileCanvas) => void;
}

/** Data-canvas colour: height and roughness in 0..1. */
function hr(height: number, rough: number, alpha = 1): string {
  return `rgba(${Math.round(clamp01(height) * 255)},${Math.round(clamp01(rough) * 255)},0,${alpha})`;
}

function base(t: TileCanvas, albedo: string, height: number, rough: number): void {
  t.a.fillStyle = albedo;
  t.a.fillRect(0, 0, t.s, t.s);
  t.d.fillStyle = hr(height, rough);
  t.d.fillRect(0, 0, t.s, t.s);
}

/** Soft blotches on both canvases, wrapped at the borders so the tile keeps repeating. */
function blots(t: TileCanvas, count: number, rgb: string, alpha: number, data: [number, number, number] | null = null, scale = 1): void {
  const { a, d, s, rnd } = t;
  for (let i = 0; i < count; i++) {
    const x = rnd() * s;
    const y = rnd() * s;
    const r = (0.05 + rnd() * 0.16) * s * scale;
    for (const ox of [-s, 0, s]) {
      for (const oy of [-s, 0, s]) {
        const cx = x + ox;
        const cy = y + oy;
        if (cx + r < 0 || cx - r > s || cy + r < 0 || cy - r > s) continue;
        const g = a.createRadialGradient(cx, cy, 0, cx, cy, r);
        g.addColorStop(0, `rgba(${rgb},${alpha})`);
        g.addColorStop(0.55, `rgba(${rgb},${alpha * 0.55})`);
        g.addColorStop(1, `rgba(${rgb},0)`);
        a.fillStyle = g;
        a.fillRect(cx - r, cy - r, r * 2, r * 2);
        if (data) {
          const dg = d.createRadialGradient(cx, cy, 0, cx, cy, r);
          dg.addColorStop(0, hr(data[0], data[1], data[2]));
          dg.addColorStop(1, hr(data[0], data[1], 0));
          d.fillStyle = dg;
          d.fillRect(cx - r, cy - r, r * 2, r * 2);
        }
      }
    }
  }
}

/** Small stones / pits: a flick of tone plus a matching bump. */
function pebbles(t: TileCanvas, count: number, min: number, max: number, tone: [number, number], alpha: number, height: number, rough: number): void {
  const { a, d, s, rnd } = t;
  for (let i = 0; i < count; i++) {
    const x = rnd() * s;
    const y = rnd() * s;
    const r = min + rnd() * (max - min);
    const v = Math.round(tone[0] + rnd() * (tone[1] - tone[0]));
    a.fillStyle = `rgba(${v},${v},${Math.round(v * 0.97)},${alpha * (0.4 + rnd() * 0.6)})`;
    d.fillStyle = hr(height, rough, 0.35 + rnd() * 0.5);
    if (r < 1.6) {
      a.fillRect(x, y, r * 1.6, r * 1.6);
      d.fillRect(x, y, r * 1.6, r * 1.6);
    } else {
      const rot = rnd() * Math.PI;
      const k = 0.6 + rnd() * 0.4;
      for (const c of [a, d]) {
        c.beginPath();
        c.ellipse(x, y, r, r * k, rot, 0, Math.PI * 2);
        c.fill();
      }
    }
  }
}

/** Jagged line on both canvases; `closed` runs edge to edge so it carries on into the next repeat. */
function crack(t: TileCanvas, across: boolean, wander: number, width: number, color: string, height: number, rough: number, alpha = 1): void {
  const { a, d, s, rnd } = t;
  const start = s * (0.12 + rnd() * 0.76);
  const n = 26;
  const pts: number[] = [start];
  for (let i = 1; i < n; i++) {
    // Pulled back to the start so both ends meet at the seam
    const pull = i / n;
    pts.push(pts[i - 1] + (rnd() - 0.5) * wander + (start - pts[i - 1]) * pull * pull * 0.6);
  }
  pts.push(start);
  for (const c of [a, d]) {
    c.lineJoin = 'round';
    c.lineWidth = width;
    c.strokeStyle = c === a ? color : hr(height, rough, alpha);
    c.beginPath();
    pts.forEach((p, i) => {
      const along = (i / n) * s;
      const x = across ? along : p;
      const y = across ? p : along;
      if (i === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    });
    c.stroke();
  }
}

/** Slab with a chamfered rim: bright lip, dark joint, worn edges. */
function slab(t: TileCanvas, x: number, y: number, w: number, h: number, joint: number, color: string, height: number, rough: number): void {
  const { a, d } = t;
  a.fillStyle = color;
  a.fillRect(x + joint, y + joint, w - joint * 2, h - joint * 2);
  const rim = joint * 1.6;
  for (let i = 0; i < 3; i++) {
    const k = joint + (rim * i) / 3;
    d.fillStyle = hr(height * (0.55 + i * 0.225), rough);
    d.fillRect(x + k, y + k, w - k * 2, h - k * 2);
  }
  a.strokeStyle = 'rgba(255,255,255,0.22)';
  a.lineWidth = Math.max(1, joint * 0.5);
  a.strokeRect(x + joint * 1.6, y + joint * 1.6, w - joint * 3.2, h - joint * 3.2);
}

export type SurfaceKind =
  | 'asphalt' | 'concrete' | 'pavers' | 'stucco' | 'tile' | 'marble' | 'wood' | 'sand' | 'dirt' | 'grass' | 'brick' | 'metal';

const TILES: Record<SurfaceKind, TileRecipe> = {
  // Bitumen with exposed aggregate, tar-sealed cracks and damp, slightly glossy patches
  asphalt: {
    tile: 9,
    relief: 1.35,
    grain: [0.3, 0.2, 0.1],
    cloud: [0.12, 0.16, 0.12],
    macro: 0.55,
    damp: true,
    draw: (t) => {
      base(t, '#85827f', 0.42, 0.94);
      blots(t, 16, '30,30,36', 0.2, [0.4, 0.7, 0.35]);
      blots(t, 10, '196,176,146', 0.12, [0.44, 0.98, 0.4]);
      blots(t, 5, '22,24,30', 0.3, [0.36, 0.42, 0.6], 0.7);
      pebbles(t, 26000, 0.6, 1.4, [150, 226], 0.42, 0.72, 0.9);
      pebbles(t, 12000, 0.6, 1.5, [24, 60], 0.4, 0.2, 0.98);
      pebbles(t, 1500, 1.6, 2.6, [168, 220], 0.34, 0.8, 0.82);
      crack(t, true, 60, 2, 'rgba(26,26,30,0.7)', 0.06, 1);
      crack(t, false, 70, 1.6, 'rgba(26,26,30,0.6)', 0.1, 1);
      // Tar seam: raised, dark and noticeably shinier than the road
      crack(t, false, 44, 9, 'rgba(30,29,32,0.82)', 0.62, 0.36);
      crack(t, true, 40, 7, 'rgba(32,31,34,0.72)', 0.6, 0.4);
    }
  },
  concrete: {
    tile: 4,
    relief: 2.2,
    grain: [0.12, 0.09, 0.08],
    cloud: [0.08, 0.09, 0.1],
    macro: 0.4,
    draw: (t) => {
      const { a, d, s, rnd } = t;
      base(t, '#7d7164', 0.05, 1);
      const half = s / 2;
      for (let gx = 0; gx < 2; gx++) {
        for (let gy = 0; gy < 2; gy++) {
          const v = 228 + rnd() * 16;
          slab(t, gx * half, gy * half, half, half, 4, `rgb(${v},${v * 0.982},${v * 0.95})`, 0.56, 0.92);
        }
      }
      // Broom finish
      for (let i = 0; i < 900; i++) {
        const y = rnd() * s;
        const x = rnd() * s;
        const len = 40 + rnd() * 160;
        a.fillStyle = `rgba(96,84,70,${0.02 + rnd() * 0.05})`;
        a.fillRect(x, y, len, 1);
        d.fillStyle = hr(0.46, 0.95, 0.2);
        d.fillRect(x, y, len, 1);
      }
      blots(t, 14, '130,112,90', 0.13, [0.54, 0.84, 0.3]);
      blots(t, 6, '255,250,238', 0.16);
      pebbles(t, 5000, 0.6, 1.5, [120, 240], 0.2, 0.42, 1);
      // Old chewing gum, chipped corners and hairline cracks
      pebbles(t, 34, 4, 8, [96, 128], 0.45, 0.6, 0.72);
      for (let i = 0; i < 12; i++) {
        const x = Math.round(rnd() * 2) * half + (rnd() - 0.5) * 10;
        const y = rnd() * s;
        a.fillStyle = 'rgba(112,98,82,0.55)';
        d.fillStyle = hr(0.24, 1, 0.8);
        for (const c of [a, d]) {
          c.beginPath();
          c.ellipse(x, y, 4 + rnd() * 7, 5 + rnd() * 12, rnd() * 3, 0, Math.PI * 2);
          c.fill();
        }
      }
      crack(t, true, 44, 1.4, 'rgba(82,72,62,0.5)', 0.2, 1);
    }
  },
  pavers: {
    tile: 5,
    relief: 2.4,
    grain: [0.14, 0.1, 0.08],
    cloud: [0.08, 0.1, 0.1],
    macro: 0.35,
    draw: (t) => {
      const { s, rnd } = t;
      base(t, '#9c8b72', 0.05, 1);
      const n = 8;
      const cell = s / n;
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
          const v = 208 + rnd() * 40;
          slab(t, i * cell, j * cell, cell, cell, 3, `rgb(${v},${v * 0.945},${v * 0.86})`, 0.5 + rnd() * 0.12, 0.86 + rnd() * 0.1);
        }
      }
      blots(t, 10, '120,90,60', 0.13, [0.52, 0.8, 0.25]);
      pebbles(t, 7000, 0.6, 1.6, [110, 245], 0.22, 0.4, 1);
    }
  },
  // Trowelled render: sun-bleached, with rain streaks and a few hairline cracks
  stucco: {
    tile: 3.2,
    relief: 1.7,
    grain: [0.3, 0.05, 0.05],
    cloud: [0.42, 0.07, 0.07],
    draw: (t) => {
      const { a, d, s, rnd } = t;
      base(t, '#f7f4ee', 0.5, 0.96);
      blots(t, 12, '150,118,86', 0.055);
      blots(t, 9, '255,255,250', 0.3, [0.5, 1, 0.3]);
      for (let i = 0; i < 900; i++) {
        const x = rnd() * s;
        const y = rnd() * s;
        const r = 7 + rnd() * 22;
        const from = rnd() * Math.PI * 2;
        d.strokeStyle = hr(rnd() > 0.5 ? 0.62 : 0.4, 0.94, 0.16);
        d.lineWidth = 2 + rnd() * 5;
        d.beginPath();
        d.arc(x, y, r, from, from + 0.8 + rnd() * 1.2);
        d.stroke();
      }
      pebbles(t, 6500, 1, 2.4, [226, 255], 0.2, 0.68, 0.96);
      for (let i = 0; i < 26; i++) {
        const x = rnd() * s;
        const w = 3 + rnd() * 14;
        a.fillStyle = `rgba(120,96,70,${0.012 + rnd() * 0.028})`;
        a.fillRect(x, 0, w, s);
      }
      crack(t, false, 46, 1.1, 'rgba(120,102,84,0.22)', 0.34, 1, 0.7);
    }
  },
  brick: {
    tile: 2.4,
    relief: 2.8,
    grain: [0.2, 0.12, 0.06],
    cloud: [0.1, 0.1, 0.06],
    draw: (t) => {
      const { s, rnd } = t;
      base(t, '#b9b0a4', 0.14, 1);
      const rows = 28;
      const cols = 10;
      const bh = s / rows;
      const bw = s / cols;
      for (let r = 0; r < rows; r++) {
        const shift = r % 2 ? bw / 2 : 0;
        for (let c = 0; c <= cols; c++) {
          if (c === cols && !shift) continue;
          // The brick straddling the seam reuses one tone on both sides
          const tone = createRng((c % cols) * 131 + r * 977);
          const v = 0.74 + tone() * 0.26;
          const x = c * bw - shift;
          slab(t, x, r * bh, bw, bh, 2.4, `rgb(${246 * v},${226 * v},${212 * v})`, 0.52 + tone() * 0.2, 0.84 + tone() * 0.14);
        }
      }
      blots(t, 12, '70,50,40', 0.12);
      blots(t, 5, '255,252,244', 0.2);
      pebbles(t, 6000, 0.7, 2, [90, 230], 0.2, 0.3, 1);
    }
  },
  // Brushed sheet with faint panel dents and scuffs
  metal: {
    tile: 2,
    relief: 0.7,
    grain: [0.04, 0.03, 0.08],
    cloud: [0.3, 0.05, 0.22],
    draw: (t) => {
      const { a, d, s, rnd } = t;
      base(t, '#e9ebee', 0.5, 0.78);
      for (let i = 0; i < 2600; i++) {
        const y = rnd() * s;
        const light = rnd() > 0.5;
        a.fillStyle = `rgba(${light ? '255,255,255' : '96,102,112'},${0.03 + rnd() * 0.09})`;
        a.fillRect(0, y, s, 0.6 + rnd());
        d.fillStyle = hr(light ? 0.6 : 0.4, light ? 0.62 : 0.94, 0.12);
        d.fillRect(0, y, s, 0.6 + rnd());
      }
      blots(t, 7, '120,104,84', 0.08, [0.46, 1, 0.3]);
      for (let i = 0; i < 40; i++) {
        const x = rnd() * s;
        const y = rnd() * s;
        a.strokeStyle = `rgba(90,94,100,${0.1 + rnd() * 0.2})`;
        d.strokeStyle = hr(0.2, 1, 0.5);
        const dx = (rnd() - 0.5) * 90;
        const dy = (rnd() - 0.5) * 40;
        for (const c of [a, d]) {
          c.lineWidth = 0.8 + rnd();
          c.beginPath();
          c.moveTo(x, y);
          c.lineTo(x + dx, y + dy);
          c.stroke();
        }
      }
    }
  },
  tile: {
    tile: 3,
    relief: 1.5,
    grain: [0.03, 0.03, 0.08],
    cloud: [0.05, 0.04, 0.22],
    draw: (t) => {
      const { s, rnd } = t;
      base(t, '#b8b2a7', 0.12, 1);
      const n = 4;
      const cell = s / n;
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
          const v = ((i + j) % 2 ? 250 : 230) + (rnd() - 0.5) * 6;
          slab(t, i * cell, j * cell, cell, cell, 3, `rgb(${v},${v},${v - 4})`, 0.6, 0.62);
        }
      }
      blots(t, 9, '110,96,80', 0.05, [0.6, 0.86, 0.35]);
      pebbles(t, 1500, 0.6, 1.4, [130, 255], 0.12, 0.58, 0.8);
    }
  },
  // Honed slabs: drifting clouds, feathered veins and hair-thin branches
  marble: {
    tile: 5,
    relief: 0.8,
    grain: [0.015, 0.02, 0.06],
    cloud: [0.03, 0.06, 0.2],
    draw: (t) => {
      const { a, d, s, rnd } = t;
      base(t, '#f8f6f2', 0.6, 0.6);
      blots(t, 16, '150,140,130', 0.15);
      blots(t, 8, '196,170,134', 0.1);
      const half = s / 2;
      for (let gx = 0; gx < 2; gx++) {
        for (let gy = 0; gy < 2; gy++) {
          for (const c of [a, d]) {
            c.save();
            c.beginPath();
            c.rect(gx * half, gy * half, half, half);
            c.clip();
          }
          const lean = rnd() * Math.PI;
          for (let i = 0; i < 11; i++) {
            const major = i < 4;
            let x = gx * half + rnd() * half;
            let y = gy * half + rnd() * half;
            let ang = lean + (rnd() - 0.5) * 0.9;
            const pts: [number, number][] = [[x - Math.cos(ang) * 300, y - Math.sin(ang) * 300]];
            x = pts[0][0];
            y = pts[0][1];
            for (let k = 0; k < 34; k++) {
              ang += (rnd() - 0.5) * 0.5;
              ang += (lean - ang) * 0.12;
              x += Math.cos(ang) * 20;
              y += Math.sin(ang) * 20;
              pts.push([x, y]);
            }
            const passes: [number, number][] = major ? [[16, 0.05], [7, 0.1], [2.2, 0.32]] : [[1 + rnd(), 0.12 + rnd() * 0.2]];
            for (const [lw, al] of passes) {
              a.strokeStyle = `rgba(112,100,92,${al})`;
              a.lineWidth = lw;
              a.lineJoin = 'round';
              a.beginPath();
              pts.forEach(([px, py], k) => (k ? a.lineTo(px, py) : a.moveTo(px, py)));
              a.stroke();
            }
            if (major) {
              d.strokeStyle = hr(0.56, 0.9, 0.6);
              d.lineWidth = 2.4;
              d.beginPath();
              pts.forEach(([px, py], k) => (k ? d.lineTo(px, py) : d.moveTo(px, py)));
              d.stroke();
            }
          }
          for (const c of [a, d]) c.restore();
          a.strokeStyle = 'rgba(120,104,84,0.6)';
          a.lineWidth = 3.5;
          a.strokeRect(gx * half, gy * half, half, half);
          d.strokeStyle = hr(0.2, 1);
          d.lineWidth = 3.5;
          d.strokeRect(gx * half, gy * half, half, half);
        }
      }
    }
  },
  wood: {
    tile: 2.4,
    relief: 1.7,
    grain: [0.06, 0.06, 0.06],
    cloud: [0.06, 0.08, 0.14],
    draw: (t) => {
      const { a, d, s, rnd } = t;
      base(t, '#4c3524', 0.04, 1);
      const planks = 8;
      const ph = s / planks;
      for (let p = 0; p < planks; p++) {
        const cut = s * (0.2 + rnd() * 0.6);
        // Two boards per row; both wrap round the seam as one
        for (const [x0, x1, seed] of [[0, cut, 1], [cut, s, 2]] as const) {
          const tone = createRng(p * 71 + seed * 13);
          const v = 0.78 + tone() * 0.22;
          a.save();
          d.save();
          for (const c of [a, d]) {
            c.beginPath();
            c.rect(x0 + (seed === 2 ? 2 : 0), p * ph + 1.5, x1 - x0 - (seed === 1 ? 0 : 2), ph - 3);
            c.clip();
          }
          a.fillStyle = `rgb(${238 * v},${216 * v},${188 * v})`;
          a.fillRect(x0, p * ph, x1 - x0, ph);
          d.fillStyle = hr(0.56 + tone() * 0.1, 0.84);
          d.fillRect(x0, p * ph, x1 - x0, ph);
          const kx = x0 + tone() * (x1 - x0);
          const ky = p * ph + ph * (0.25 + tone() * 0.5);
          const bulge = tone() > 0.45 ? 9 + tone() * 12 : 0;
          for (let i = 0; i < 40; i++) {
            const y = p * ph + tone() * ph;
            const al = 0.05 + tone() * 0.17;
            const lw = 0.5 + tone() * 1.5;
            const off = Math.sign(y - ky || 1) * bulge * Math.exp(-Math.abs(y - ky) / 16);
            const w1 = (tone() - 0.5) * 9;
            for (const c of [a, d]) {
              c.strokeStyle = c === a ? `rgba(88,54,26,${al})` : hr(0.36, 1, al * 2);
              c.lineWidth = lw;
              c.beginPath();
              c.moveTo(x0, y);
              c.bezierCurveTo(kx - 130, y + w1, kx - 40, y + off, kx, y + off);
              c.bezierCurveTo(kx + 40, y + off, kx + 130, y - w1, x1, y);
              c.stroke();
            }
          }
          if (bulge) {
            a.fillStyle = 'rgba(74,42,20,0.6)';
            a.beginPath();
            a.ellipse(kx, ky, bulge * 0.8, bulge * 0.45, 0, 0, Math.PI * 2);
            a.fill();
          }
          a.restore();
          d.restore();
        }
      }
    }
  },
  sand: {
    tile: 11,
    relief: 2.4,
    grain: [0.16, 0.1, 0.04],
    cloud: [0.3, 0.1, 0.04],
    macro: 0.4,
    draw: (t) => {
      const { a, d, s, rnd } = t;
      base(t, '#f6e6c6', 0.5, 0.98);
      blots(t, 24, '176,134,84', 0.16, [0.36, 0.96, 0.35]);
      blots(t, 14, '255,250,232', 0.24, [0.66, 1, 0.35]);
      // Wind ripples that close on themselves across the seam
      const n = 46;
      for (let i = 0; i < n; i++) {
        const p1 = rnd() * 6.28;
        for (const [off, h, col] of [[0, 0.68, 'rgba(255,250,232,0.12)'], [s / n / 2, 0.32, 'rgba(140,100,58,0.1)']] as const) {
          for (const c of [a, d]) {
            c.strokeStyle = c === a ? col : hr(h, 0.98, 0.42);
            c.lineWidth = s / n / 2.4;
            c.beginPath();
            for (let x = 0; x <= s; x += 16) {
              const u = (x / s) * Math.PI * 2;
              const y = (i / n) * s + off + Math.sin(u * 2 + 1.1) * 13 + Math.sin(u * 5 + 0.4) * 6 + Math.sin(u * 9 + p1) * 1.6;
              if (x === 0) c.moveTo(x, y);
              else c.lineTo(x, y);
            }
            c.stroke();
          }
        }
      }
      pebbles(t, 9000, 0.6, 1.5, [120, 255], 0.25, 0.62, 0.9);
      pebbles(t, 60, 3, 6, [214, 250], 0.4, 0.8, 0.7);
      // Trodden dimples
      for (let i = 0; i < 46; i++) {
        const x = 24 + rnd() * (s - 48);
        const y = 24 + rnd() * (s - 48);
        const rot = rnd() * Math.PI;
        for (const c of [a, d]) {
          c.fillStyle = c === a ? 'rgba(150,108,64,0.14)' : hr(0.2, 0.98, 0.55);
          c.beginPath();
          c.ellipse(x, y, 13, 7, rot, 0, Math.PI * 2);
          c.fill();
        }
      }
    }
  },
  grass: {
    tile: 9,
    relief: 2,
    grain: [0.12, 0.1, 0.04],
    cloud: [0.2, 0.12, 0.04],
    macro: 0.45,
    draw: (t) => {
      const { a, d, s, rnd } = t;
      base(t, '#d3dfb2', 0.3, 0.97);
      blots(t, 22, '96,122,52', 0.18);
      blots(t, 12, '232,214,140', 0.2);
      for (let i = 0; i < 26000; i++) {
        const v = 0.62 + rnd() * 0.5;
        const x = rnd() * s;
        const y = rnd() * s;
        const x1 = x + (rnd() - 0.5) * 9;
        const y1 = y - 4 - rnd() * 9;
        a.strokeStyle = `rgba(${Math.round(152 * v)},${Math.round(186 * v)},${Math.round(84 * v)},0.4)`;
        d.strokeStyle = hr(0.3 + v * 0.45, 0.92, 0.6);
        for (const c of [a, d]) {
          c.lineWidth = 1.1;
          c.beginPath();
          c.moveTo(x, y);
          c.lineTo(x1, y1);
          c.stroke();
        }
      }
    }
  },
  dirt: {
    tile: 14,
    relief: 2.6,
    grain: [0.2, 0.12, 0.04],
    cloud: [0.4, 0.12, 0.05],
    macro: 0.5,
    draw: (t) => {
      base(t, '#eed3ac', 0.46, 0.98);
      blots(t, 26, '146,92,52', 0.1, [0.32, 0.98, 0.3]);
      blots(t, 12, '150,146,86', 0.08);
      pebbles(t, 13000, 0.6, 1.8, [70, 245], 0.26, 0.66, 0.95);
      pebbles(t, 700, 2, 5, [120, 214], 0.45, 0.86, 0.86);
      crack(t, true, 90, 1.6, 'rgba(120,76,44,0.3)', 0.2, 1);
      crack(t, false, 90, 1.6, 'rgba(120,76,44,0.3)', 0.2, 1);
    }
  }
};

/** Seamless noise shared by every tile: `fine` is per-pixel grain, `soft` is cloudy fbm. */
let noiseCache: { fine: Float32Array; soft: Float32Array } | null = null;

function tileNoise(): { fine: Float32Array; soft: Float32Array } {
  if (noiseCache) return noiseCache;
  const s = TILE_PX;
  const rnd = createRng(90210);
  const white = new Float32Array(s * s);
  for (let i = 0; i < white.length; i++) white[i] = rnd();
  const fine = new Float32Array(s * s);
  for (let y = 0; y < s; y++) {
    const down = ((y + 1) % s) * s;
    for (let x = 0; x < s; x++) {
      const r = (x + 1) % s;
      fine[y * s + x] = white[y * s + x] * 0.5 + (white[y * s + r] + white[down + x] + white[down + r]) * 0.1667 - 0.5;
    }
  }
  const soft = new Float32Array(s * s);
  let amp = 0.5;
  for (const cells of [6, 13, 27, 56, 114]) {
    const lattice = new Float32Array(cells * cells);
    for (let i = 0; i < lattice.length; i++) lattice[i] = rnd() - 0.5;
    const at = new Int32Array(s);
    const next = new Int32Array(s);
    const frac = new Float32Array(s);
    for (let i = 0; i < s; i++) {
      const p = (i / s) * cells;
      at[i] = Math.floor(p);
      next[i] = (at[i] + 1) % cells;
      const f = p - at[i];
      frac[i] = f * f * (3 - 2 * f);
    }
    for (let y = 0; y < s; y++) {
      const r0 = at[y] * cells;
      const r1 = next[y] * cells;
      const fy = frac[y];
      for (let x = 0; x < s; x++) {
        const fx = frac[x];
        const top = lattice[r0 + at[x]] * (1 - fx) + lattice[r0 + next[x]] * fx;
        const bot = lattice[r1 + at[x]] * (1 - fx) + lattice[r1 + next[x]] * fx;
        soft[y * s + x] += (top * (1 - fy) + bot * fy) * amp * 1.6;
      }
    }
    amp *= 0.55;
  }
  noiseCache = { fine, soft };
  return noiseCache;
}

/**
 * Tangent-space normal map from a wrapped height field (Sobel). Rows are written bottom-up so
 * the result lines up with canvas textures, which three.js flips on upload.
 */
function sobelNormals(height: Float32Array, s: number, strength: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(s * s * 4);
  for (let y = 0; y < s; y++) {
    const up = ((y - 1 + s) % s) * s;
    const mid = y * s;
    const down = ((y + 1) % s) * s;
    const row = (s - 1 - y) * s * 4;
    for (let x = 0; x < s; x++) {
      const l = (x - 1 + s) % s;
      const r = (x + 1) % s;
      const gx = height[up + r] + 2 * height[mid + r] + height[down + r] - height[up + l] - 2 * height[mid + l] - height[down + l];
      const gv = height[up + l] + 2 * height[up + x] + height[up + r] - height[down + l] - 2 * height[down + x] - height[down + r];
      const nx = -gx * 0.25 * strength;
      const ny = -gv * 0.25 * strength;
      const inv = 1 / Math.sqrt(nx * nx + ny * ny + 1);
      const o = row + x * 4;
      out[o] = (nx * inv * 0.5 + 0.5) * 255;
      out[o + 1] = (ny * inv * 0.5 + 0.5) * 255;
      out[o + 2] = (inv * 0.5 + 0.5) * 255;
      out[o + 3] = 255;
    }
  }
  return out;
}

function dataTexture(data: Uint8Array<ArrayBuffer>, s: number, format: THREE.PixelFormat = THREE.RGBAFormat): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, s, s, format);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = ANISOTROPY;
  tex.needsUpdate = true;
  return tex;
}

interface SurfaceSet {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
  /** Average linear brightness of the albedo, used to keep macro variation neutral. */
  mean: number;
}

function buildSurfaceSet(kind: SurfaceKind): SurfaceSet {
  const recipe = TILES[kind];
  const s = TILE_PX;
  const canvases = [0, 1].map(() => {
    const c = document.createElement('canvas');
    c.width = c.height = s;
    return c;
  });
  const a = canvases[0].getContext('2d', { willReadFrequently: true });
  const d = canvases[1].getContext('2d', { willReadFrequently: true });
  const height = new Float32Array(s * s);
  // three.js reads roughness from green, so two channels carry it at full resolution for half the memory
  const rough = new Uint8Array(s * s * 2).fill(255);
  let mean = 0.6;
  if (a && d) {
    recipe.draw({ a, d, s, rnd: createRng(kind.length * 7919 + kind.charCodeAt(0)) });
    const { fine, soft } = tileNoise();
    const albedo = a.getImageData(0, 0, s, s);
    const px = albedo.data;
    const data = d.getImageData(0, 0, s, s).data;
    const [gh, ga, gr] = recipe.grain;
    const [ch, ca, cr] = recipe.cloud;
    let sum = 0;
    for (let i = 0; i < height.length; i++) {
      const o = i * 4;
      const f = fine[i];
      const c = soft[i];
      height[i] = data[o] / 255 + f * gh + c * ch;
      const k = 1 + f * ga * 2 + c * ca * 2;
      px[o] *= k;
      px[o + 1] *= k;
      px[o + 2] *= k;
      sum += px[o + 1];
      const x = i % s;
      const y = (i / s) | 0;
      rough[((s - 1 - y) * s + x) * 2 + 1] = clamp01(data[o + 1] / 255 + f * gr + c * cr) * 255;
    }
    a.putImageData(albedo, 0, 0);
    mean = Math.pow(sum / height.length / 255, 2.2);
  }
  const map = new THREE.CanvasTexture(canvases[0]);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = ANISOTROPY;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  const normalMap = dataTexture(sobelNormals(height, s, recipe.relief), s);
  const roughnessMap = dataTexture(rough, s, THREE.RGFormat);
  for (const tex of [map, normalMap, roughnessMap]) tex.repeat.set(1 / recipe.tile, 1 / recipe.tile);
  return { map, normalMap, roughnessMap, mean };
}

/* ------------------------------------------------------------------ */
/* Micro detail: what a surface is made of, seen from arm's length      */
/* ------------------------------------------------------------------ */

const MICRO_PX = 512;

/** Packs a height field's slopes in RG, with an albedo tone in B and a roughness tone in A (all centred on 0.5). */
function packDetail(height: Float32Array, tone: Float32Array, gloss: Float32Array, s: number, strength: number): Uint8Array<ArrayBuffer> {
  const out = sobelNormals(height, s, strength);
  const mean = (f: Float32Array): number => f.reduce((sum, v) => sum + v, 0) / f.length;
  const mt = mean(tone);
  const mg = mean(gloss);
  for (let y = 0; y < s; y++) {
    const row = (s - 1 - y) * s * 4;
    for (let x = 0; x < s; x++) {
      out[row + x * 4 + 2] = clamp01(0.5 + tone[y * s + x] - mt) * 255;
      out[row + x * 4 + 3] = clamp01(0.5 + gloss[y * s + x] - mg) * 255;
    }
  }
  return out;
}

/** Jittered cells on a torus. Calls back per pixel with the distance to the nearest seed (in cells) and that seed's index. */
function eachCell(s: number, cells: number, rnd: Rng, fn: (i: number, distance: number, cell: number) => void): void {
  const jx = Float32Array.from({ length: cells * cells }, () => rnd());
  const jy = Float32Array.from({ length: cells * cells }, () => rnd());
  for (let y = 0; y < s; y++) {
    const cy = (y / s) * cells;
    for (let x = 0; x < s; x++) {
      const cx = (x / s) * cells;
      let best = 9;
      let cell = 0;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const gx = Math.floor(cx) + ox;
          const gy = Math.floor(cy) + oy;
          const c = ((gy + cells) % cells) * cells + ((gx + cells) % cells);
          const dx = gx + jx[c] - cx;
          const dy = gy + jy[c] - cy;
          const d = dx * dx + dy * dy;
          if (d < best) {
            best = d;
            cell = c;
          }
        }
      }
      fn(y * s + x, Math.sqrt(best), cell);
    }
  }
}

/** Seamless aggregate: rounded pebbles in a gritty binder, with the odd bright or dark mineral. */
function drawMicro(): Uint8Array<ArrayBuffer> {
  const s = MICRO_PX;
  const rnd = createRng(60606);
  const cells = 44;
  const size = Float32Array.from({ length: cells * cells }, () => Math.pow(rnd(), 1.6));
  const shade = Float32Array.from({ length: cells * cells }, () => {
    const mineral = rnd();
    return mineral > 0.95 ? 0.34 : mineral < 0.06 ? -0.32 : (rnd() - 0.5) * 0.22;
  });
  const { fine, soft } = tileNoise();
  const height = new Float32Array(s * s);
  const tone = new Float32Array(s * s);
  const gloss = new Float32Array(s * s);
  eachCell(s, cells, rnd, (i, d, c) => {
    // Every other texel of the shared 1024 px noise still wraps
    const n = ((i / s) | 0) * 2 * TILE_PX + (i % s) * 2;
    const pebble = Math.max(0, 1 - (d / 0.62) ** 2) * size[c];
    height[i] = pebble * 0.62 + fine[n] * 0.3 + soft[n] * 0.35;
    tone[i] = shade[c] * Math.min(1, pebble * 3) + pebble * 0.14 + fine[n] * 0.34 + soft[n] * 0.2;
    gloss[i] = fine[n] * 0.4 - pebble * 0.3 + soft[n] * 0.25;
  });
  return packDetail(height, tone, gloss, s, 5);
}

/** Metallic flake: every cell is a tiny mirror tipped its own way. */
function drawFlakes(): Uint8Array<ArrayBuffer> {
  const s = 256;
  const rnd = createRng(4711);
  const cells = 72;
  const tilt = Array.from({ length: cells * cells }, () => {
    const a = rnd() * Math.PI * 2;
    const r = Math.pow(rnd(), 1.5);
    return [Math.cos(a) * r, Math.sin(a) * r, rnd()];
  });
  const out = new Uint8Array(s * s * 4);
  eachCell(s, cells, rnd, (i, _d, c) => {
    out[i * 4] = (tilt[c][0] * 0.5 + 0.5) * 255;
    out[i * 4 + 1] = (tilt[c][1] * 0.5 + 0.5) * 255;
    out[i * 4 + 2] = tilt[c][2] * 255;
    out[i * 4 + 3] = 128;
  });
  return out;
}

/** Ribbed knit: interlocking V stitches. */
function drawKnit(): Uint8Array<ArrayBuffer> {
  const s = 256;
  const height = new Float32Array(s * s);
  const tone = new Float32Array(s * s);
  const { fine } = tileNoise();
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const u = ((x / s) * 10) % 1;
      const across = Math.abs(u - 0.5) * 2;
      const v = ((y / s) * 14 + across * 0.55) % 1;
      const strand = Math.sin(Math.PI * v) * Math.sqrt(Math.sin(Math.PI * Math.min(0.98, across * 0.9 + 0.08)));
      const i = y * s + x;
      height[i] = strand + fine[y * 4 * TILE_PX + x * 4] * 0.35;
      tone[i] = strand * 0.5 + fine[y * 4 * TILE_PX + x * 4] * 0.3;
    }
  }
  return packDetail(height, tone, tone.map((v) => -v * 0.3), s, 4);
}

/** Micro layer per surface: repeats per tile, then strength of its relief, albedo grain and roughness grain. */
const MICRO: Record<SurfaceKind, [repeat: number, relief: number, albedo: number, rough: number]> = {
  asphalt: [9, 0.55, 0.5, 0.3],
  concrete: [7, 0.32, 0.3, 0.26],
  pavers: [8, 0.34, 0.32, 0.26],
  stucco: [7, 0.45, 0.24, 0.2],
  brick: [7, 0.42, 0.34, 0.24],
  metal: [7, 0.05, 0.08, 0.2],
  tile: [9, 0.035, 0.07, 0.12],
  marble: [11, 0.02, 0.06, 0.1],
  wood: [7, 0.13, 0.18, 0.2],
  sand: [11, 0.5, 0.3, 0.16],
  grass: [9, 0.3, 0.34, 0.2],
  dirt: [11, 0.5, 0.42, 0.24]
};

interface SurfaceDetail {
  micro: THREE.Texture;
  kind: SurfaceKind;
  /** Average brightness of the albedo, so tone drift stays neutral. */
  mean: number;
}

/**
 * Two scales on top of the tile. Far: slow tone drift over many metres, with optional damp sheen in the dark
 * patches. Near: a fine second normal and grain layer that fades out before it could shimmer.
 */
function addSurfaceDetail(mat: THREE.MeshStandardMaterial, { micro, kind, mean }: SurfaceDetail): void {
  const { macro, damp: wet } = TILES[kind];
  const [repeat, relief, albedo, rough] = MICRO[kind];
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.microMap = { value: micro };
    let fragment = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D microMap;');
    if (macro) {
      fragment = fragment
        .replace('#include <map_fragment>', /* glsl */ `#include <map_fragment>
        float macroTone = dot(texture2D(map, vMapUv * 0.171 + vec2(0.31, 0.57), 3.0).rgb, vec3(0.3333)) / ${mean.toFixed(4)};
        macroTone = mix(macroTone, dot(texture2D(map, vMapUv.yx * 0.053 + 0.13, 3.0).rgb, vec3(0.3333)) / ${mean.toFixed(4)}, 0.5);
        diffuseColor.rgb *= mix(1.0, clamp(macroTone, 0.6, 1.4), ${macro.toFixed(3)});`)
        .replace('#include <roughnessmap_fragment>', wet ? /* glsl */ `#include <roughnessmap_fragment>
        float damp = smoothstep(0.98, 0.84, macroTone);
        roughnessFactor *= 1.0 - 0.42 * damp;
        diffuseColor.rgb *= 1.0 - 0.16 * damp;` : '#include <roughnessmap_fragment>');
    }
    // Derivatives are taken outside the branch, where they are defined
    shader.fragmentShader = fragment.replace('#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps.replace('mapN.xy *= normalScale;', /* glsl */ `mapN.xy *= normalScale;
        vec2 microUv = vMapUv * ${repeat.toFixed(1)};
        vec2 microDx = dFdx(microUv);
        vec2 microDy = dFdy(microUv);
        float microFade = 1.0 - smoothstep(8.0, 28.0, length(vViewPosition));
        if (microFade > 0.01) {
          // A second tap, turned and finer, hides the repeat of the first
          const mat2 turn = mat2(1.93, -1.27, 1.27, 1.93);
          vec4 coarse = textureGrad(microMap, microUv, microDx, microDy) * 2.0 - 1.0;
          vec4 grit = textureGrad(microMap, turn * microUv + 0.37, turn * microDx, turn * microDy) * 2.0 - 1.0;
          grit.xy = grit.xy * turn * 0.433;
          vec4 micro = (coarse * 0.62 + grit * 0.48) * microFade;
          mapN.xy += micro.xy * ${relief.toFixed(3)};
          diffuseColor.rgb *= 1.0 + micro.b * ${albedo.toFixed(3)};
          roughnessFactor = clamp(roughnessFactor + micro.a * ${rough.toFixed(3)}, 0.04, 1.0);
        }`));
  };
  mat.customProgramCacheKey = () => `surface:${kind}:${mean.toFixed(3)}`;
}

interface BodyDetail {
  map: THREE.Texture;
  /** Metres per repeat. */
  tile: number;
  relief: number;
  albedo: number;
  rough: number;
  /** Distances (m) over which the layer fades out. */
  near: number;
  far: number;
  /** Leaves bright vertex colours alone, so skin and eyes set into a dark knit stay smooth. */
  darkOnly?: boolean;
}

/**
 * Fine detail for vertex-coloured models, which carry no usable UVs: projected in object space along the
 * dominant axis, so it sticks to moving parts. Bends the base normal only; a clear coat stays mirror smooth.
 */
function addBodyDetail(mat: THREE.MeshStandardMaterial, d: BodyDetail): void {
  const f = (v: number): string => v.toFixed(4);
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.detailMap = { value: d.map };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDetailPos;\nvarying vec3 vDetailNormal;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvDetailPos = position * ${f(1 / d.tile)};\nvDetailNormal = normal;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D detailMap;\nvarying vec3 vDetailPos;\nvarying vec3 vDetailNormal;')
      .replace('#include <normal_fragment_maps>', /* glsl */ `#include <normal_fragment_maps>
        vec3 detailPx = dFdx(vDetailPos), detailPy = dFdy(vDetailPos);
        vec3 detailVx = dFdx(-vViewPosition), detailVy = dFdy(-vViewPosition);
        float detailFade = 1.0 - smoothstep(${f(d.near)}, ${f(d.far)}, length(vViewPosition));
        if (detailFade > 0.01) {
          vec3 facing = abs(vDetailNormal);
          bool flatTop = facing.y > max(facing.x, facing.z);
          bool sideways = facing.x > facing.z;
          vec2 duv = flatTop ? vDetailPos.xz : sideways ? vDetailPos.zy : vDetailPos.xy;
          vec2 ddx = flatTop ? detailPx.xz : sideways ? detailPx.zy : detailPx.xy;
          vec2 ddy = flatTop ? detailPy.xz : sideways ? detailPy.zy : detailPy.xy;
          vec4 detail = (textureGrad(detailMap, duv, ddx, ddy) * 2.0 - 1.0) * detailFade${d.darkOnly ? ' * (1.0 - smoothstep(0.2, 0.42, vColor.r))' : ''};
          vec3 q0 = cross(normal, detailVx), q1 = cross(detailVy, normal);
          vec3 dT = q1 * ddx.x + q0 * ddy.x;
          vec3 dB = q1 * ddx.y + q0 * ddy.y;
          float dLen = max(dot(dT, dT), dot(dB, dB));
          if (dLen > 0.0) normal = normalize(normal + (dT * detail.x + dB * detail.y) * inversesqrt(dLen) * ${f(d.relief)});
          diffuseColor.rgb *= 1.0 + detail.b * ${f(d.albedo)};
          roughnessFactor = clamp(roughnessFactor + detail.a * ${f(d.rough)}, 0.04, 1.0);
        }`);
  };
  const key = `body:${d.tile}:${d.relief}:${d.albedo}:${d.rough}:${d.near}:${d.far}:${d.darkOnly ?? false}`;
  mat.customProgramCacheKey = () => key;
}

/** Copies the shader patches that `Material.clone` leaves behind. */
function cloneWithHooks<T extends THREE.Material>(base: T): T {
  const m = base.clone();
  m.onBeforeCompile = base.onBeforeCompile;
  m.customProgramCacheKey = base.customProgramCacheKey;
  return m;
}

export interface SignStyle {
  /** World size of the board (metres); used for the canvas aspect ratio. */
  width: number;
  height: number;
  background: string;
  color: string;
  border?: string;
  glow?: string;
  font?: 'block' | 'serif' | 'script';
  emissive?: number;
}

const SIGN_FONTS: Record<NonNullable<SignStyle['font']>, string> = {
  block: '900 {s}px "Arial Black", "Helvetica Neue", Impact, sans-serif',
  serif: '700 {s}px "Times New Roman", Georgia, serif',
  script: 'italic 800 {s}px "Brush Script MT", "Snell Roundhand", Georgia, serif'
};

/** Texture height of a sign face; long boards trade height for width. */
const SIGN_PX = 384;

function drawSign(ctx: CanvasRenderingContext2D, cw: number, ch: number, text: string, style: SignStyle): void {
  const u = ch / 256;
  ctx.fillStyle = style.background;
  ctx.fillRect(0, 0, cw, ch);
  const shade = ctx.createLinearGradient(0, 0, 0, ch);
  shade.addColorStop(0, 'rgba(255,255,255,0.12)');
  shade.addColorStop(1, 'rgba(0,0,0,0.22)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, cw, ch);
  if (style.border) {
    if (style.glow) {
      ctx.shadowColor = style.glow;
      ctx.shadowBlur = 22 * u;
    }
    ctx.strokeStyle = style.border;
    ctx.lineWidth = 9 * u;
    ctx.strokeRect(14 * u, 14 * u, cw - 28 * u, ch - 28 * u);
    ctx.shadowBlur = 0;
    if (style.glow) {
      ctx.strokeStyle = 'rgba(255,255,255,0.75)';
      ctx.lineWidth = 2.5 * u;
      ctx.strokeRect(14 * u, 14 * u, cw - 28 * u, ch - 28 * u);
    }
  }
  const font = SIGN_FONTS[style.font ?? 'block'];
  let size = ch * 0.62;
  ctx.font = font.replace('{s}', String(size));
  const maxWidth = cw - 90 * u;
  const measured = ctx.measureText(text).width;
  if (measured > maxWidth) {
    size *= maxWidth / measured;
    ctx.font = font.replace('{s}', String(size));
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const x = cw / 2;
  const y = ch / 2 + 6 * u;
  if (style.glow) {
    // Halo on the board, coloured tube, then a hot core
    ctx.shadowColor = style.glow;
    ctx.fillStyle = style.glow;
    for (const blur of [54, 26]) {
      ctx.shadowBlur = blur * u;
      ctx.fillText(text, x, y);
    }
    ctx.shadowBlur = 10 * u;
    ctx.strokeStyle = style.glow;
    ctx.lineWidth = Math.max(2, size * 0.05);
    ctx.strokeText(text, x, y);
    ctx.shadowBlur = 0;
  } else {
    // Raised lettering: soft drop shadow and a lit top edge
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillText(text, x + size * 0.02, y + size * 0.035);
  }
  ctx.fillStyle = style.color;
  ctx.fillText(text, x, y);
}

/* ------------------------------------------------------------------ */
/* Golden Palm gaming tables: printed surfaces                         */
/* ------------------------------------------------------------------ */

export const RED_NUMBERS: ReadonlySet<number> = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const POCKET_RED = '#c8172c';
const POCKET_BLACK = '#121116';
const POCKET_GREEN = '#0c9a55';
const pocketColor = (n: number): string => (n === 0 ? POCKET_GREEN : RED_NUMBERS.has(n) ? POCKET_RED : POCKET_BLACK);

/** Radii of the roulette rotor in metres; the texture and the brass frets are cut from the same numbers. */
export const ROTOR = { rim: 0.84, digits: 0.742, ring: 0.637, pocket: 0.49 } as const;

/** Half-moon blackjack felt: printed area in metres and where its hot spots sit, in table space (x east, z south of the table centre). */
export const BJ_FELT = { radius: 2.24, top: -1.14, bet: { x: 0.55, z: 0.74, r: 0.17 }, double: { x: 0.9, z: 0.64 } } as const;

/** Roulette layout, metres: u runs right for a player facing the table, v runs away from them. */
export const ROULETTE_FELT = { w: 3.0, d: 2.1 } as const;
export const ROULETTE_ZONES: Record<RouletteBetType, { u0: number; u1: number; v0: number; v1: number; label: string }> = {
  green: { u0: 0.08, u1: 0.5, v0: 0.1, v1: 2.0, label: '0' },
  low12: { u0: 0.5, u1: 1.306, v0: 0.72, v1: 1.3, label: '1-12' },
  mid12: { u0: 1.306, u1: 2.112, v0: 0.72, v1: 1.3, label: '13-24' },
  high12: { u0: 2.112, u1: 2.918, v0: 0.72, v1: 1.3, label: '25-36' },
  red: { u0: 0.5, u1: 1.1045, v0: 0.1, v1: 0.72, label: 'RED' },
  black: { u0: 1.1045, u1: 1.709, v0: 0.1, v1: 0.72, label: 'BLACK' },
  even: { u0: 1.709, u1: 2.3135, v0: 0.1, v1: 0.72, label: 'EVEN' },
  odd: { u0: 2.3135, u1: 2.918, v0: 0.1, v1: 0.72, label: 'ODD' }
};
/** Centre of a single number's box on the layout. */
export function rouletteCell(n: number): { u: number; v: number } {
  if (n === 0) return { u: 0.29, v: 1.62 };
  return { u: 0.5 + (Math.floor((n - 1) / 3) + 0.5) * (2.418 / 12), v: 1.3 + (((n - 1) % 3) + 0.5) * (0.7 / 3) };
}

function feltGround(ctx: CanvasRenderingContext2D, w: number, h: number, rnd: Rng): void {
  ctx.fillStyle = '#0d7048';
  ctx.fillRect(0, 0, w, h);
  speckle(ctx, w, h, rnd, 9000, 0.1);
}

function drawRotor(ctx: CanvasRenderingContext2D, w: number): void {
  const c = w / 2;
  const px = c / ROTOR.rim;
  const step = (Math.PI * 2) / EUROPEAN_ROULETTE_WHEEL.length;
  ctx.fillStyle = '#4a2413';
  ctx.fillRect(0, 0, w, w);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // Pocket `i` is centred on `i * step`; canvas angles run clockwise exactly like the wheel seen from above
  EUROPEAN_ROULETTE_WHEEL.forEach((n, i) => {
    const a = i * step;
    const wedge = (r: number, fill: string): void => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(c, c);
      ctx.arc(c, c, r * px, a - step / 2 - 0.002, a + step / 2 + 0.002);
      ctx.closePath();
      ctx.fill();
    };
    wedge(ROTOR.rim, pocketColor(n));
    wedge(ROTOR.ring, n === 0 ? '#0a7d45' : RED_NUMBERS.has(n) ? '#a01022' : '#0a090c');
  });
  ctx.strokeStyle = '#efc766';
  ctx.lineWidth = 3;
  for (let i = 0; i < EUROPEAN_ROULETTE_WHEEL.length; i++) {
    const a = (i + 0.5) * step;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * ROTOR.pocket * px, c + Math.sin(a) * ROTOR.pocket * px);
    ctx.lineTo(c + Math.cos(a) * c, c + Math.sin(a) * c);
    ctx.stroke();
  }
  ctx.lineWidth = 6;
  for (const r of [ROTOR.rim - 0.005, ROTOR.ring, ROTOR.pocket]) {
    ctx.beginPath();
    ctx.arc(c, c, r * px, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 72px "Arial Narrow", "Helvetica Neue", Arial, sans-serif';
  EUROPEAN_ROULETTE_WHEEL.forEach((n, i) => {
    ctx.save();
    ctx.translate(c, c);
    ctx.rotate(i * step);
    ctx.translate(ROTOR.digits * px, 0);
    ctx.rotate(Math.PI / 2);
    ctx.fillText(String(n), 0, 3);
    ctx.restore();
  });
}

function drawRouletteFelt(ctx: CanvasRenderingContext2D, w: number, h: number, rnd: Rng): void {
  feltGround(ctx, w, h, rnd);
  const px = w / ROULETTE_FELT.w;
  const box = (u0: number, u1: number, v0: number, v1: number, fill: string | null, label: string, size: number, shift = 0): void => {
    const y = h - v1 * px;
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fillRect(u0 * px, y, (u1 - u0) * px, (v1 - v0) * px);
    }
    ctx.strokeRect(u0 * px, y, (u1 - u0) * px, (v1 - v0) * px);
    ctx.font = `800 ${size}px "Arial Narrow", "Helvetica Neue", Arial, sans-serif`;
    ctx.fillStyle = '#ffffff';
    ctx.fillText(label, ((u0 + u1) / 2 - shift) * px, y + ((v1 - v0) / 2) * px + size * 0.05);
  };
  ctx.strokeStyle = '#fff3cf';
  ctx.lineWidth = 6;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let n = 1; n <= 36; n++) {
    const { u, v } = rouletteCell(n);
    box(u - 0.10075, u + 0.10075, v - 0.1167, v + 0.1167, pocketColor(n), String(n), 74);
  }
  for (const [type, z] of Object.entries(ROULETTE_ZONES)) {
    const fill = type === 'red' ? POCKET_RED : type === 'black' ? POCKET_BLACK : type === 'green' ? POCKET_GREEN : null;
    box(z.u0, z.u1, z.v0, z.v1, fill, z.label, type === 'green' ? 190 : type.endsWith('12') ? 128 : 84, type === 'green' ? 0 : 0.09); // chips land right of the print
  }
}

function drawBlackjackFelt(ctx: CanvasRenderingContext2D, w: number, h: number, rnd: Rng): void {
  feltGround(ctx, w, h, rnd);
  const px = w / (BJ_FELT.radius * 2);
  const X = (x: number): number => (x + BJ_FELT.radius) * px;
  const Z = (z: number): number => (z - BJ_FELT.top) * px;
  const gold = '#ffd978';
  ctx.strokeStyle = gold;
  ctx.fillStyle = gold;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // Printed on the open cloth east of the hands, where nothing stands between it and the camera
  for (const [text, z, size] of [['BLACKJACK', -0.78, 96], ['PAYS 3 TO 2', -0.56, 84], ['DEALER MUST', -0.32, 54], ['STAND ON 17', -0.18, 54]] as const) {
    ctx.font = `800 ${size}px Georgia, "Times New Roman", serif`;
    ctx.fillText(text, X(1.5), Z(z));
  }
  const ring = (x: number, z: number, r: number, line: number): void => {
    ctx.lineWidth = line;
    ctx.beginPath();
    ctx.arc(X(x), Z(z), r * px, 0, Math.PI * 2);
    ctx.stroke();
  };
  const { bet, double } = BJ_FELT;
  ring(bet.x, bet.z, bet.r, 10);
  ring(bet.x, bet.z, bet.r - 0.035, 3);
  ctx.setLineDash([16, 12]);
  ring(double.x, double.z, 0.13, 4);
  // Card outlines for the empty places either side of the player
  ctx.lineWidth = 4;
  for (const [x, z, r] of [[-1.45, 0.02, 0.62], [-1.12, 0.36, 0.42], [1.38, 0.2, -0.5]] as const) {
    ctx.save();
    ctx.translate(X(x), Z(z));
    ctx.rotate(r);
    ctx.strokeRect(-0.125 * px, -0.178 * px, 0.25 * px, 0.356 * px);
    ctx.restore();
  }
  ctx.setLineDash([]);
}

/** Centre-pip columns and rows for the spot cards, in card units (0..1 from the middle). */
const PIPS: Record<string, Array<[number, number]>> = (() => {
  const L = -0.5;
  const R = 0.5;
  const four: Array<[number, number]> = [[L, -1], [R, -1], [L, 1], [R, 1]];
  const six: Array<[number, number]> = [...four, [L, 0], [R, 0]];
  const eight: Array<[number, number]> = [...four, [L, -0.34], [R, -0.34], [L, 0.34], [R, 0.34]];
  return {
    2: [[0, -1], [0, 1]], 3: [[0, -1], [0, 0], [0, 1]], 4: four, 5: [...four, [0, 0]], 6: six, 7: [...six, [0, -0.5]],
    8: [...six, [0, -0.5], [0, 0.5]], 9: [...eight, [0, 0]], 10: [...eight, [0, -0.67], [0, 0.67]]
  };
})();

function drawCardFace(ctx: CanvasRenderingContext2D, w: number, h: number, card: PlayingCard): void {
  ctx.fillStyle = '#fffdf6';
  ctx.fillRect(0, 0, w, h);
  const red = card.suit === '♥' || card.suit === '♦';
  const ink = red ? '#cf1126' : '#101116';
  // The variation selector keeps suits as text glyphs instead of colour emoji
  const suit = `${card.suit}\ufe0e`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const glyph = (text: string, x: number, y: number, size: number, flip = false, family = 'Georgia, "Times New Roman", serif'): void => {
    ctx.save();
    ctx.translate(x, y);
    if (flip) ctx.rotate(Math.PI);
    ctx.font = `700 ${size}px ${family}`;
    ctx.fillText(text, 0, 0);
    ctx.restore();
  };
  const pips = PIPS[card.rank];
  const mid = w * 0.69;
  if (pips) {
    ctx.fillStyle = ink;
    for (const [x, y] of pips) glyph(suit, mid + x * w * 0.29, h / 2 + y * h * 0.35, 66, y > 0);
  } else if (card.rank === 'A') {
    ctx.fillStyle = ink;
    glyph(suit, w * 0.67, h * 0.5, 210);
  } else {
    // Court cards: gilt panel, crown and a monogram
    const g = ctx.createLinearGradient(0, h * 0.14, w, h * 0.86);
    g.addColorStop(0, red ? '#fbe0c4' : '#dfe6f4');
    g.addColorStop(1, red ? '#f3b7a0' : '#aebcdc');
    ctx.fillStyle = g;
    ctx.fillRect(w * 0.43, h * 0.07, w * 0.5, h * 0.86);
    ctx.strokeStyle = '#c9952c';
    ctx.lineWidth = 7;
    ctx.strokeRect(w * 0.43, h * 0.07, w * 0.5, h * 0.86);
    ctx.fillStyle = '#d9a336';
    ctx.beginPath();
    const cx = w * 0.68;
    const cy = h * 0.24;
    ctx.moveTo(cx - 54, cy + 26);
    for (const [x, y] of [[-62, -30], [-30, 0], [0, -46], [30, 0], [62, -30], [54, 26]]) ctx.lineTo(cx + x, cy + y);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = ink;
    glyph(card.rank, cx, h * 0.55, 170);
    glyph(suit, cx, h * 0.77, 80);
  }
  // Jumbo index down the left edge: it must read from over the shoulder, even when fanned
  ctx.fillStyle = ink;
  const wide = card.rank.length > 1;
  const narrow = '"Arial Narrow", "Helvetica Neue", Arial, sans-serif';
  if (wide) {
    ctx.save();
    ctx.translate(66, 88);
    ctx.scale(0.72, 1);
    glyph(card.rank, 0, 0, 158, false, narrow);
    ctx.restore();
  } else glyph(card.rank, 64, 88, 168, false, narrow);
  glyph(suit, 64, 212, 124);
  if (pips || card.rank === 'A') return;
  glyph(suit, w * 0.83, h * 0.86, 46, true);
}

function drawCardBack(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = '#fffdf6';
  ctx.fillRect(0, 0, w, h);
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, '#8e1230');
  g.addColorStop(1, '#4e0718');
  ctx.fillStyle = g;
  ctx.fillRect(16, 16, w - 32, h - 32);
  const foil = ctx.createLinearGradient(0, 0, w, h);
  for (const [at, c] of [[0, '#ffe9a6'], [0.35, '#d99e2f'], [0.55, '#fff2c0'], [1, '#c98a22']] as const) foil.addColorStop(at, c);
  ctx.strokeStyle = foil;
  ctx.fillStyle = foil;
  ctx.save();
  ctx.beginPath();
  ctx.rect(30, 30, w - 60, h - 60);
  ctx.clip();
  ctx.lineWidth = 2.5;
  for (let i = -h; i < w + h; i += 30) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + h, h);
    ctx.moveTo(i, h);
    ctx.lineTo(i + h, 0);
    ctx.stroke();
  }
  ctx.restore();
  ctx.lineWidth = 6;
  ctx.strokeRect(29, 29, w - 58, h - 58);
  // Palm medallion
  ctx.fillStyle = '#5c0a1e';
  ctx.beginPath();
  ctx.ellipse(w / 2, h / 2, 100, 134, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = foil;
  ctx.lineWidth = 11;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(w / 2 - 6, h / 2 + 46);
  ctx.quadraticCurveTo(w / 2 + 12, h / 2, w / 2, h / 2 - 34);
  ctx.stroke();
  ctx.lineWidth = 9;
  for (const [dx, dy] of [[-62, -14], [-50, -56], [-16, -78], [22, -76], [54, -52], [62, -10]]) {
    ctx.beginPath();
    ctx.moveTo(w / 2, h / 2 - 34);
    ctx.quadraticCurveTo(w / 2 + dx * 0.6, h / 2 - 46 + dy * 0.5, w / 2 + dx, h / 2 - 24 + dy * 0.6);
    ctx.stroke();
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 25px Georgia, serif';
  ctx.fillText('GOLDEN', w / 2, h / 2 + 70);
  ctx.fillText('PALM', w / 2, h / 2 + 97);
}

/**
 * The strip wrapped round a slot drum. Stop `k` fills the k-th tenth counted from the bottom of the
 * canvas, i.e. texture v in [k/10, (k+1)/10]; `drumGeometry` in cityBuilder maps that to drum angle k * 2PI/10.
 */
function drawReelStrip(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const cell = h / SLOT_DRUM_STOPS;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let k = 0; k < SLOT_DRUM_STOPS; k++) {
    const symbol = SLOT_SYMBOLS[k % SLOT_SYMBOLS.length];
    const y = h - (k + 0.5) * cell;
    ctx.fillStyle = k % 2 ? '#fffaf0' : '#fff3dc';
    ctx.fillRect(0, y - cell / 2, w, cell + 1);
    ctx.fillStyle = 'rgba(176,120,30,0.55)';
    ctx.fillRect(0, y - cell / 2 - 2, w, 4);
    if (symbol === '7️⃣') {
      // The keycap emoji is a blue tile; a reel wants the classic flaming seven
      ctx.font = 'italic 900 228px "Arial Black", Impact, sans-serif';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 20;
      ctx.strokeStyle = '#ffc83a';
      ctx.strokeText('7', w / 2 - 8, y + 8);
      ctx.lineWidth = 6;
      ctx.strokeStyle = '#5a0612';
      ctx.strokeText('7', w / 2 - 8, y + 8);
      ctx.fillStyle = '#e0112b';
      ctx.fillText('7', w / 2 - 8, y + 8);
    } else {
      ctx.fillStyle = '#1a1014';
      ctx.font = '192px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
      // Emoji ascents differ per platform: centre the inked box, not the baseline
      const m = ctx.measureText(symbol);
      ctx.fillText(symbol, w / 2 + (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 2, y + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
    }
  }
  ctx.fillStyle = 'rgba(150,100,30,0.35)';
  ctx.fillRect(0, 0, 6, h);
  ctx.fillRect(w - 6, 0, 6, h);
}

function drawSlotMarquee(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const g = ctx.createRadialGradient(w / 2, h * 0.6, 20, w / 2, h * 0.6, w * 0.62);
  g.addColorStop(0, '#e0182f');
  g.addColorStop(0.55, '#8c0c22');
  g.addColorStop(1, '#3a0410');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.translate(w / 2, h * 0.98);
  ctx.fillStyle = 'rgba(255,190,70,0.16)';
  for (let i = 0; i < 18; i++) {
    const a = Math.PI + (i / 18) * Math.PI;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, w, a, a + Math.PI / 36);
    ctx.fill();
  }
  ctx.restore();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const word = (text: string, y: number, font: string, line: number, fill: string): void => {
    ctx.font = font;
    ctx.lineWidth = line;
    ctx.strokeStyle = '#4a0612';
    ctx.strokeText(text, w / 2, y);
    ctx.fillStyle = fill;
    ctx.fillText(text, w / 2, y);
  };
  word('777', h * 0.46, 'italic 900 268px "Arial Black", Impact, sans-serif', 30, '#ffd23c');
  word('GOLDEN PALM', h * 0.83, '800 92px Georgia, "Times New Roman", serif', 14, '#fff1c4');
}

/* ------------------------------------------------------------------ */
/* Sculpted surfaces                                                   */
/* ------------------------------------------------------------------ */

/**
 * Grid mesh over a function of (u, v). Seen from outside, u runs to the right and v up.
 * `closed` joins the u = 0 and u = 1 edges so the shading runs through the seam.
 */
export function surfaceGeometry(cols: number, rows: number, at: (u: number, v: number, out: THREE.Vector3) => void, closed = false, uvScale: [number, number] = [1, 1]): THREE.BufferGeometry {
  const row = cols + 1;
  const pos = new Float32Array(row * (rows + 1) * 3);
  const uv = new Float32Array(row * (rows + 1) * 2);
  const p = new THREE.Vector3();
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
    const k = j * row + i;
    at(i / cols, j / rows, p);
    pos.set([p.x, p.y, p.z], k * 3);
    uv.set([(i / cols) * uvScale[0], (j / rows) * uvScale[1]], k * 2);
  }
  const index: number[] = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const a = j * row + i;
    index.push(a, a + 1, a + row, a + 1, a + row + 1, a + row);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(index);
  geo.computeVertexNormals();
  if (closed) {
    const n = geo.getAttribute('normal');
    for (let j = 0; j <= rows; j++) {
      const a = j * row;
      const b = a + cols;
      p.set(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize();
      n.setXYZ(a, p.x, p.y, p.z);
      n.setXYZ(b, p.x, p.y, p.z);
    }
  }
  return geo;
}

const smooth = (lo: number, hi: number, v: number): number => {
  const k = clamp01((v - lo) / (hi - lo));
  return k * k * (3 - 2 * k);
};
/** Gaussian bump in two axes. */
const bump = (x: number, sx: number, y: number, sy: number): number => Math.exp(-0.5 * ((x / sx) ** 2 + (y / sy) ** 2));

/** Smooth curve through (position, value) pairs; clamps at both ends. */
export function profile(points: ReadonlyArray<readonly [number, number]>, at: number): number {
  const last = points.length - 1;
  if (at <= points[0][0]) return points[0][1];
  if (at >= points[last][0]) return points[last][1];
  let i = 0;
  while (at > points[i + 1][0]) i++;
  const [x0, y0] = points[i];
  const [x1, y1] = points[i + 1];
  const slope = (a: number, b: number): number => (points[b][1] - points[a][1]) / (points[b][0] - points[a][0]);
  const m = slope(i, i + 1);
  const limit = (s: number): number => (s * m <= 0 ? 0 : Math.sign(m) * Math.min(Math.abs(s), 3 * Math.abs(m)));
  const d = x1 - x0;
  const a = limit(i > 0 ? slope(i - 1, i + 1) : m) * d;
  const b = limit(i + 1 < last ? slope(i, i + 2) : m) * d;
  const t = (at - x0) / d;
  return y0 + t * (a + t * (3 * (y1 - y0) - 2 * a - b + t * (2 * (y0 - y1) + a + b)));
}

/* ------------------------------------------------------------------ */
/* The protagonist: shapes shared by his meshes and his textures       */
/* ------------------------------------------------------------------ */

/** Turns a wrapped texture coordinate into an angle round the body, 0 in front, giving the front more texels. */
const wrapAngle = (u: number, gain: number): number => {
  const f = Math.abs(u - 0.5) * 2;
  return Math.sign(u - 0.5) * Math.PI * (1 - (1 - f) ** (1 / gain));
};
const wrapU = (a: number, gain: number): number => 0.5 + Math.sign(a) * 0.5 * (1 - (1 - Math.abs(a) / Math.PI) ** gain);

/** Skull half-extents in metres; `cy` is the eye line above the neck joint. */
export const HEAD = { cy: 0.148, hw: 0.08, hh: 0.121, hd: 0.1, eye: { x: 0.0315, z: -0.0752, r: 0.0125 } } as const;
const HEAD_GAIN = 1.6;
/** Balaclava opening around the eyes: half width, and height range about the eye line. */
const EYE_SLOT = { x: 0.058, lo: -0.015, hi: 0.026 } as const;

/** Undetailed skull at an angle and a height over the eye line. */
function skull(a: number, y: number): { x: number; z: number } {
  const t = Math.min(1, Math.abs(y) / HEAD.hh);
  const ring = (p: number): number => Math.max(0, 1 - t ** p) ** (1 / p);
  const low = y < 0;
  const jaw = smooth(-0.025, -0.118, y);
  const kx = low ? ring(3.1) * (1 - 0.27 * jaw) : ring(2.25);
  const back = Math.cos(a) < 0;
  const kz = low ? ring(3.1) * (back ? 1 - 0.42 * smooth(-0.005, -0.09, y) : 1 - 0.07 * jaw) : ring(2.3);
  const s = Math.sin(a);
  // Flatter cheeks and temples than an ellipse would give
  return { x: -Math.sign(s) * Math.abs(s) ** 0.9 * HEAD.hw * kx, z: -Math.cos(a) * HEAD.hd * kz };
}

/** Texture coordinates of a point on the front of the face. */
export function faceUv(x: number, y: number): { u: number; v: number } {
  let lo = 0;
  let hi = Math.PI / 2;
  for (let i = 0; i < 22; i++) {
    const mid = (lo + hi) / 2;
    if (Math.abs(skull(mid, y).x) < Math.abs(x)) lo = mid;
    else hi = mid;
  }
  return { u: wrapU(-Math.sign(x) * lo, HEAD_GAIN), v: 0.5 + Math.asin(Math.max(-1, Math.min(1, y / HEAD.hh))) / Math.PI };
}

/** Skin surface of the head. `soft` levels the features under cloth, `offset` lifts the surface off the bone. */
export function headSurface(u: number, v: number, out: THREE.Vector3, offset = 0, soft = 0): THREE.Vector3 {
  const a = wrapAngle(u, HEAD_GAIN);
  const y = HEAD.hh * Math.sin((v - 0.5) * Math.PI);
  const { x, z } = skull(a, y);
  const m = Math.abs(x);
  const front = smooth(0.05, 0.5, Math.cos(a));
  const nose = y > -0.034 ? profile([[-0.034, 0.0245], [-0.02, 0.0175], [-0.004, 0.0095], [0.012, 0.004], [0.03, 0]], y) : 0.0245 * smooth(-0.0475, -0.035, y);
  const bridge = 0.0062 + 0.0026 * smooth(0.005, -0.034, y);
  let f = nose * Math.exp(-0.5 * (x / bridge) ** 2) * (1 - 0.45 * soft);
  const detail =
    0.0062 * bump(m - 0.029, 0.017, y - 0.0215, 0.0068) + 0.0034 * bump(x, 0.011, y - 0.021, 0.008)
    - 0.0118 * bump(m - 0.0315, 0.0135, y + 0.0005, 0.0098)
    + 0.0042 * bump(m - 0.046, 0.014, y + 0.022, 0.011) - 0.005 * bump(m - 0.044, 0.012, y + 0.057, 0.014)
    + 0.0098 * bump(m - 0.0132, 0.005, y + 0.0375, 0.0052)
    + 0.0052 * bump(x, 0.021, y + 0.063, 0.014)
    + 0.0042 * bump(x, 0.0145, y + 0.0622, 0.003) + 0.0052 * bump(x, 0.0125, y + 0.0728, 0.0036) - 0.0046 * bump(x, 0.02, y + 0.0674, 0.0015)
    - 0.0036 * bump(x, 0.014, y + 0.083, 0.0046)
    + 0.0115 * bump(x, 0.018, y + 0.1, 0.0095) - 0.0016 * bump(x, 0.003, y + 0.109, 0.006);
  f += detail * (1 - soft * 0.85);
  // Square corners to the jaw, and a hollow above it
  const side = bump(Math.abs(a) - 1.15, 0.34, y + 0.073, 0.016) * 0.0052 - bump(Math.abs(a) - 1.1, 0.3, y - 0.035, 0.02) * 0.002;
  const nx = x / HEAD.hw ** 2;
  const ny = y / HEAD.hh ** 2;
  const nz = z / HEAD.hd ** 2;
  const k = offset / (Math.hypot(nx, ny, nz) || 1);
  return out.set(x + Math.sign(x) * side + nx * k, HEAD.cy + y + ny * k, z - f * front + nz * k);
}

/** Trunk cross-sections by height over the hip joint. */
export const TRUNK = { y0: 0.04, y1: 0.68 } as const;
const TRUNK_GAIN = 1.45;
const TRUNK_X = [[0.04, 0.15], [0.12, 0.147], [0.2, 0.153], [0.28, 0.169], [0.36, 0.187], [0.42, 0.194], [0.465, 0.196], [0.495, 0.184], [0.52, 0.152], [0.545, 0.112], [0.565, 0.083], [0.59, 0.069], [0.63, 0.066], [0.68, 0.062]] as const;
const TRUNK_Z = [[0.04, 0.11], [0.12, 0.104], [0.2, 0.106], [0.28, 0.114], [0.36, 0.121], [0.42, 0.119], [0.465, 0.11], [0.495, 0.098], [0.52, 0.087], [0.545, 0.077], [0.565, 0.071], [0.59, 0.067], [0.63, 0.066], [0.68, 0.062]] as const;

const trunkX = (a: number, y: number): number => -Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** 0.88 * profile(TRUNK_X, y);

export function trunkUv(x: number, y: number): { u: number; v: number } {
  const k = Math.min(1, Math.abs(x) / profile(TRUNK_X, y)) ** (1 / 0.88);
  return { u: wrapU(-Math.sign(x) * Math.asin(k), TRUNK_GAIN), v: (y - TRUNK.y0) / (TRUNK.y1 - TRUNK.y0) };
}

/** Chest, back, shoulders and neck. `cloth` swaps bone and groove for the drape of jersey. */
export function trunkSurface(u: number, v: number, out: THREE.Vector3, offset = 0, cloth = false): THREE.Vector3 {
  const a = wrapAngle(u, TRUNK_GAIN);
  const y = TRUNK.y0 + (TRUNK.y1 - TRUNK.y0) * v;
  const x = trunkX(a, y);
  const m = Math.abs(x);
  const cos = Math.cos(a);
  const front = smooth(0.02, 0.45, cos);
  const back = smooth(0.02, 0.45, -cos);
  // Thick at the shoulders, where the arms have to meet it
  let z = -Math.sign(cos) * Math.abs(cos) ** (0.9 - 0.42 * Math.exp(-0.5 * ((y - 0.47) / 0.045) ** 2)) * profile(TRUNK_Z, y) + profile([[0.42, 0], [0.56, 0.014], [0.68, 0.01]], y);
  z -= front * (0.0135 * bump(m - 0.078, 0.042, y - 0.398, 0.036) - 0.0045 * bump(x, 0.012, y - 0.39, 0.06) - 0.004 * bump(m - 0.07, 0.05, y - 0.338, 0.012));
  z += back * (0.008 * bump(m - 0.085, 0.036, y - 0.41, 0.05) - 0.0065 * bump(x, 0.014, y - 0.34, 0.14));
  // Collarbones, the notch between them and the cords of the neck. Jersey drapes over the same bones
  const bone = 0.506 + 0.16 * m;
  z -= front * (0.0056 * Math.exp(-0.5 * ((y - bone) / 0.0066) ** 2) * smooth(0.012, 0.03, m) * smooth(0.15, 0.11, m) - 0.006 * bump(x, 0.011, y - 0.506, 0.01));
  z -= front * 0.0048 * Math.exp(-0.5 * ((m - 0.012 - (y - 0.51) * 0.28) / 0.0075) ** 2) * smooth(0.515, 0.54, y);
  z -= front * 0.0038 * bump(x, 0.009, y - 0.595, 0.011);
  if (cloth) {
    const loose = smooth(0.33, 0.1, y);
    const fold = Math.sin(a * 5 + y * 34) * 0.0022 + Math.sin(a * 9 - y * 21 + 1.3) * 0.0015 + Math.sin(a * 3 + y * 75) * 0.0012;
    offset += loose * (0.004 + fold) + 0.0009 * Math.sin(a * 13 + y * 50) * (1 - loose);
  }
  const k = offset / (Math.hypot(x, z) || 1);
  return out.set(x * (1 + k), y, z * (1 + k));
}

/** Metres from a point on the trunk to the nearest edge of the tank top; negative where the skin shows. */
function tankMargin(x: number, y: number, front: boolean): number {
  const m = Math.abs(x);
  const arm = profile([[0.33, 0.25], [0.37, 0.196], [0.41, 0.161], [0.45, 0.137], [0.49, 0.122], [0.53, 0.115], [0.6, 0.11]], y) - m;
  const scoop = front ? 0.446 : 0.5;
  const neck = y < scoop ? scoop - y : m - 0.068 * ((y - scoop) / (front ? 0.11 : 0.06)) ** 0.42;
  return Math.min(arm, neck);
}

/** Cheap lattice noise, 0..1. */
function lattice(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const h = (i: number, j: number): number => {
    let n = Math.imul(i, 374761393) + Math.imul(j, 668265263);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const top = h(ix, iy) * (1 - sx) + h(ix + 1, iy) * sx;
  return top * (1 - sy) + (h(ix, iy + 1) * (1 - sx) + h(ix + 1, iy + 1) * sx) * sy;
}
const cloud = (x: number, y: number): number => lattice(x, y) * 0.55 + lattice(x * 2.1 + 7, y * 2.1) * 0.3 + lattice(x * 4.3, y * 4.3 + 3) * 0.15;

type Rgba = [r: number, g: number, b: number, a: number];
/** Runs a per-texel painter; v counts up from the bottom edge like texture coordinates do. */
function paintTexels(ctx: CanvasRenderingContext2D, w: number, h: number, fn: (u: number, v: number, out: Rgba) => void): void {
  const img = ctx.createImageData(w, h);
  const c: Rgba = [0, 0, 0, 255];
  for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o += 4) {
    c[3] = 255;
    fn((x + 0.5) / w, 1 - (y + 0.5) / h, c);
    img.data[o] = c[0];
    img.data[o + 1] = c[1];
    img.data[o + 2] = c[2];
    img.data[o + 3] = c[3];
  }
  ctx.putImageData(img, 0, 0);
}
function tintTo(c: Rgba, r: number, g: number, b: number, k: number): void {
  c[0] += (r - c[0]) * k;
  c[1] += (g - c[1]) * k;
  c[2] += (b - c[2]) * k;
}
function shade(c: Rgba, k: number): void {
  c[0] *= k;
  c[1] *= k;
  c[2] *= k;
}

/** Sun-tanned skin; face and limbs are mixed from this one tone so they match where they meet. */
const TAN = [192, 139, 106] as const;

interface FaceZones {
  hair: number;
  beard: number;
  lips: number;
}
/** What grows where on the head. */
function faceZones(a: number, x: number, y: number): FaceZones {
  const m = Math.abs(a);
  const ragged = (cloud(a * 26 + 40, y * 420) - 0.5) * 0.008;
  const line = profile([[0, 0.064], [0.3, 0.066], [0.56, 0.072], [0.78, 0.056], [0.96, 0.05], [1.1, 0.012], [1.2, -0.012], [1.42, -0.014], [1.5, 0.026], [1.86, 0.028], [2, -0.03], [2.4, -0.056], [3.15, -0.06]], m);
  const hair = smooth(line - 0.004, line + 0.007, y + ragged);
  const ax = Math.abs(x);
  const top = profile([[0, -0.0475], [0.022, -0.05], [0.034, -0.062], [0.046, -0.05], [0.06, -0.034], [0.073, -0.012], [0.08, 0]], ax);
  const around = smooth(top + 0.003, top - 0.008, y + ragged * 0.6) * smooth(1.52, 1.4, m);
  const upper = y > -0.0674 ? 0.0595 + 0.0016 * Math.cos((ax / 0.006) * Math.PI) * (ax < 0.009 ? 1 : 0) : 0.0782;
  const half = 0.0245;
  const mouth = ax < half ? Math.sqrt(1 - (ax / half) ** 2) : 0;
  const lips = y > -0.0674 ? smooth(-0.0674 + (0.0674 - upper) * mouth + 0.0009, -0.0674 + (0.0674 - upper) * mouth - 0.0009, y) * (mouth > 0 ? 1 : 0) : smooth(-0.0674 - (upper - 0.0674) * mouth - 0.001, -0.0674 - (upper - 0.0674) * mouth + 0.001, y) * (mouth > 0 ? 1 : 0);
  const soul = y < -0.0795 && y > -0.088 ? bump(ax - 0.014, 0.006, y + 0.083, 0.005) : 0;
  return { hair, beard: around * (1 - lips) * (1 - 0.55 * soul), lips };
}

function drawFace(ctx: CanvasRenderingContext2D, w: number, h: number, rnd: Rng): void {
  paintTexels(ctx, w, h, (u, v, c) => {
    const a = wrapAngle(u, HEAD_GAIN);
    const y = HEAD.hh * Math.sin((v - 0.5) * Math.PI);
    const { x } = skull(a, y);
    const m = Math.abs(x);
    const face = Math.cos(a) > 0 ? 1 : 0;
    const blotch = cloud(a * 14 + 9, y * 150) - 0.5;
    c[0] = TAN[0] + blotch * 22;
    c[1] = TAN[1] + blotch * 20;
    c[2] = TAN[2] + blotch * 18;
    // Sun on nose, cheekbones and brow
    const sun = face * (0.8 * bump(m - 0.043, 0.017, y + 0.024, 0.014) + 0.85 * bump(x, 0.009, y + 0.03, 0.013) + 0.35 * bump(x, 0.04, y - 0.05, 0.014));
    c[0] += 5 * sun;
    c[1] -= 10 * sun;
    c[2] -= 10 * sun;
    const zone = faceZones(a, x, y);
    const fold = face * Math.exp(-0.5 * ((m - 0.02 - (-0.042 - y) * 0.42) / 0.0026) ** 2) * smooth(-0.036, -0.046, y) * smooth(-0.072, -0.058, y);
    const dark =
      0.16 * bump(m - 0.0165, 0.004, y - 0.002, 0.006) + 0.15 * bump(m - 0.0315, 0.015, y + 0.001, 0.0075) + 0.16 * bump(m - 0.033, 0.013, y + 0.013, 0.0035)
      + 0.16 * bump(x, 0.012, y + 0.0478, 0.0022) + 0.7 * bump(m - 0.0074, 0.0024, y + 0.0462, 0.0014) + 0.26 * bump(m - 0.0185, 0.0018, y + 0.038, 0.005)
      + 0.17 * fold + 0.16 * bump(x, 0.015, y + 0.0835, 0.003) + 0.07 * Math.max(0, bump(x, 0.03, y - 0.041 - x * x * 2, 0.0008) + bump(x, 0.034, y - 0.049 - x * x * 2.4, 0.0008));
    shade(c, 1 - face * Math.min(0.9, dark));
    shade(c, 1 - 0.3 * smooth(-0.1, -0.12, y));
    tintTo(c, 158, 88, 76, zone.lips * 0.62);
    shade(c, 1 - face * 0.66 * bump(x, 0.0185, y + 0.0674, 0.0009));
    // Stubble: a cool cast under individual dark hairs
    const dot = rnd();
    tintTo(c, 112, 82, 66, zone.beard * 0.46);
    if (dot > 0.6) tintTo(c, 52, 37, 30, zone.beard * 0.5 * ((dot - 0.6) / 0.4));
    const fade = zone.hair * (0.66 + 0.34 * smooth(0.005, 0.055, y));
    const grain = 0.82 + 0.3 * rnd();
    tintTo(c, 50 * grain, 35 * grain, 26 * grain, fade * (dot > 0.9 ? 0.8 : 0.95));
    shade(c, 0.97 + dot * 0.06);
  });
  const at = (x: number, y: number): [number, number] => {
    const p = faceUv(x, y);
    return [p.u * w, (1 - p.v) * h];
  };
  ctx.lineCap = 'round';
  for (const s of [-1, 1]) {
    // Brows: short hairs leaning outwards, dense in the middle
    for (let i = 0; i < 420; i++) {
      const k = rnd();
      const x = 0.0125 + k * 0.04;
      const thick = 0.0042 * (1 - 0.55 * k) * (k < 0.08 ? 0.7 : 1);
      const y = 0.0158 + 0.0046 * Math.sin(Math.min(1, k / 0.72) * Math.PI * 0.5) - 0.005 * smooth(0.68, 1, k) + (rnd() - 0.5) * 2 * thick;
      ctx.strokeStyle = `rgba(${38 + rnd() * 16},${25 + rnd() * 10},${18 + rnd() * 8},${0.5 + rnd() * 0.4})`;
      ctx.lineWidth = 1.1 + rnd() * 0.9;
      ctx.beginPath();
      ctx.moveTo(...at(s * x, y));
      ctx.lineTo(...at(s * (x + 0.0032), y + 0.0026 * (1 - 1.5 * k)));
      ctx.stroke();
    }
    // Crow's feet and a faint scar through the left brow
    ctx.strokeStyle = 'rgba(96,58,40,0.24)';
    ctx.lineWidth = 1.4;
    for (const o of [-0.004, 0.0005, 0.005]) {
      ctx.beginPath();
      ctx.moveTo(...at(s * 0.05, o * 0.6));
      ctx.lineTo(...at(s * 0.0585, o * 1.7));
      ctx.stroke();
    }
  }
  for (let i = 0; i < 26; i++) {
    const [px, py] = at((rnd() - 0.5) * 0.1, -0.05 + rnd() * 0.06);
    ctx.fillStyle = `rgba(118,70,46,${0.1 + rnd() * 0.16})`;
    ctx.beginPath();
    ctx.arc(px, py, 0.8 + rnd() * 1.3, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Height in red, roughness in green. */
function drawFaceRelief(ctx: CanvasRenderingContext2D, w: number, h: number, rnd: Rng): void {
  paintTexels(ctx, w, h, (u, v, c) => {
    const a = wrapAngle(u, HEAD_GAIN);
    const y = HEAD.hh * Math.sin((v - 0.5) * Math.PI);
    const { x } = skull(a, y);
    const zone = faceZones(a, x, y);
    const rough = zone.hair + zone.beard;
    const pores = (cloud(a * 150, y * 1500) - 0.5) * 34;
    c[0] = 128 + pores + (rnd() - 0.5) * (14 + 150 * zone.hair + 84 * zone.beard) - zone.lips * 26 * Math.abs(Math.sin(a * 190));
    const oil = Math.cos(a) > 0 ? 0.55 * bump(x, 0.012, y + 0.02, 0.025) + 0.35 * bump(x, 0.035, y - 0.048, 0.014) : 0;
    c[1] = 255 * clamp01(0.6 - 0.15 * oil - 0.14 * zone.lips + 0.3 * Math.min(1, rough) + (pores / 34) * 0.1);
    c[2] = 0;
  });
}

/** Alpha holds how long the hair at a texel is, so a few lifted shells cut at rising thresholds read as cropped hair. */
function drawStubble(ctx: CanvasRenderingContext2D, w: number, h: number, rnd: Rng): void {
  const cell = 2;
  const cols = Math.ceil(w / cell);
  const long = Float32Array.from({ length: cols * Math.ceil(h / cell) }, () => rnd());
  paintTexels(ctx, w, h, (u, v, c) => {
    const px = Math.floor(u * w);
    const py = Math.floor(v * h);
    const gx = Math.floor(px / cell);
    const gy = Math.floor(py / cell);
    const length = long[gy * cols + gx] ?? 0;
    const a = wrapAngle(u, HEAD_GAIN);
    const y = HEAD.hh * Math.sin((v - 0.5) * Math.PI);
    const zone = faceZones(a, skull(a, y).x, y);
        const grow = zone.hair * (0.45 + 0.55 * smooth(0, 0.06, y)) + zone.beard * 0.34 * (length > 0.72 ? 1 : 0);
    const tone = 0.8 + length * 0.6;
    c[0] = 56 * tone;
    c[1] = 39 * tone;
    c[2] = 29 * tone;
    c[3] = 255 * clamp01(grow * (0.3 + 0.7 * length));
  });
}

/** Tanned body skin: freckles, fine hair and a hint of veins. Repeats in both directions. */
function drawSkin(ctx: CanvasRenderingContext2D, w: number, h: number, rnd: Rng): void {
  ctx.fillStyle = `rgb(${TAN.join(',')})`;
  ctx.fillRect(0, 0, w, h);
  const wrapped = (x: number, y: number, r: number, fn: (x: number, y: number) => void): void => {
    for (const ox of [-w, 0, w]) for (const oy of [-h, 0, h]) if (x + ox > -r && x + ox < w + r && y + oy > -r && y + oy < h + r) fn(x + ox, y + oy);
  };
  for (let i = 0; i < 90; i++) {
    const r = 20 + rnd() * 70;
    const warm = rnd() > 0.5;
    wrapped(rnd() * w, rnd() * h, r, (x, y) => {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, warm ? 'rgba(206,122,86,0.13)' : 'rgba(226,176,136,0.13)');
      g.addColorStop(1, 'rgba(200,140,104,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    });
  }
  ctx.lineCap = 'round';
  for (let i = 0; i < 520; i++) {
    const x = rnd() * w;
    const y = rnd() * h;
    ctx.strokeStyle = `rgba(92,58,38,${0.03 + rnd() * 0.07})`;
    ctx.lineWidth = 0.5 + rnd() * 0.4;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + 4, y + 7, x + 2 + rnd() * 9, y + 10 + rnd() * 9);
    ctx.stroke();
  }
  for (let i = 0; i < 150; i++) {
    ctx.fillStyle = `rgba(122,72,46,${0.1 + rnd() * 0.2})`;
    ctx.beginPath();
    ctx.arc(rnd() * w, rnd() * h, 0.7 + rnd() * 1.5, 0, Math.PI * 2);
    ctx.fill();
  }
  speckle(ctx, w, h, rnd, 9000, 0.05, 1.2);
}

function drawSkinRelief(ctx: CanvasRenderingContext2D, w: number, h: number, rnd: Rng): void {
  paintTexels(ctx, w, h, (u, v, c) => {
    const n = lattice(u * 128, v * 128) * 0.5 + rnd() * 0.5;
    c[0] = 112 + n * 32;
    c[1] = 255 * (0.52 + 0.13 * lattice(u * 32, v * 32));
    c[2] = 0;
  });
}

/** Left sleeve: palms and a low sun over a grinning skull, framed by surf and a rope band. Original linework. */
function drawTattoo(ctx: CanvasRenderingContext2D, w: number, h: number, rnd: Rng): void {
  drawSkin(ctx, w, h, rnd);
  const ink = (alpha: number): string => `rgba(30,35,44,${alpha})`;
  ctx.save();
  // Outer arm, turned a little towards the front
  ctx.translate(w * 0.69, h * 0.45);
  ctx.scale(1.02, 1.22);
  ctx.lineCap = ctx.lineJoin = 'round';
  // Half-sun with cut lines
  ctx.fillStyle = ink(0.5);
  ctx.beginPath();
  ctx.arc(0, -86, 74, Math.PI, 0);
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
  ctx.strokeStyle = `rgb(${TAN.join(',')})`;
  for (let i = 0; i < 5; i++) {
    ctx.lineWidth = 3 + i;
    ctx.beginPath();
    ctx.moveTo(-76, -92 - i * 13);
    ctx.lineTo(76, -92 - i * 13);
    ctx.stroke();
  }
  const frond = (x: number, y: number, size: number, lean: number): void => {
    ctx.strokeStyle = ink(0.88);
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(x + lean, y + size * 1.15);
    ctx.quadraticCurveTo(x + lean * 0.3, y + size * 0.5, x, y);
    ctx.stroke();
    for (let i = 0; i < 8; i++) {
      const t = -Math.PI + (i / 7) * Math.PI * 1.06;
      const ex = x + Math.cos(t) * size * 0.72;
      const ey = y + Math.sin(t) * size * 0.34 + size * 0.24;
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + Math.cos(t) * size * 0.42, y + Math.sin(t) * size * 0.5 - 6, ex, ey);
      ctx.stroke();
      ctx.lineWidth = 1.7;
      for (let k = 0.3; k < 1; k += 0.14) {
        const bx = x + (ex - x) * k;
        const by = y + (ey - y) * k - Math.sin(k * Math.PI) * size * 0.14;
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(bx + Math.cos(t) * 5, by + 15);
        ctx.stroke();
      }
    }
  };
  frond(-62, -150, 74, 14);
  frond(66, -136, 62, -12);
  // Skull: shaded dome, sockets, teeth
  const dome = ctx.createRadialGradient(-10, -24, 8, 0, 6, 78);
  dome.addColorStop(0, ink(0.06));
  dome.addColorStop(0.7, ink(0.34));
  dome.addColorStop(1, ink(0.78));
  ctx.fillStyle = dome;
  ctx.strokeStyle = ink(0.92);
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(-36, 64);
  ctx.bezierCurveTo(-40, 42, -64, 38, -62, 0);
  ctx.bezierCurveTo(-60, -74, 60, -74, 62, 0);
  ctx.bezierCurveTo(64, 38, 40, 42, 36, 64);
  ctx.bezierCurveTo(30, 92, -30, 92, -36, 64);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = ink(0.92);
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(s * 25, 8, 17, 15, s * 0.25, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.beginPath();
  ctx.moveTo(0, 22);
  ctx.lineTo(-9, 40);
  ctx.lineTo(9, 40);
  ctx.fill();
  ctx.lineWidth = 2.4;
  for (let i = -4; i <= 4; i++) {
    ctx.beginPath();
    ctx.moveTo(i * 7, 52);
    ctx.lineTo(i * 6.4, 74);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(-32, 62);
  ctx.quadraticCurveTo(0, 70, 32, 62);
  ctx.stroke();
  // Surf and a rope band that runs right round the arm
  for (let r = 0; r < 3; r++) {
    ctx.strokeStyle = ink(0.85 - r * 0.18);
    ctx.lineWidth = 4 - r;
    for (let i = -3; i < 3; i++) {
      ctx.beginPath();
      ctx.arc(i * 36 + 18 + r * 12, 122 + r * 15, 18, Math.PI * 1.05, Math.PI * 1.95);
      ctx.stroke();
    }
  }
  ctx.restore();
  ctx.fillStyle = ink(0.78);
  ctx.fillRect(0, h * 0.835, w, 4);
  ctx.fillRect(0, h * 0.895, w, 4);
  ctx.strokeStyle = ink(0.78);
  ctx.lineWidth = 5;
  for (let x = 0; x < w; x += 16) {
    ctx.beginPath();
    ctx.moveTo(x, h * 0.888);
    ctx.lineTo(x + 14, h * 0.848);
    ctx.stroke();
  }
  // Ink sits in the skin: soften it
  ctx.fillStyle = `rgba(${TAN.join(',')},0.1)`;
  ctx.fillRect(0, 0, w, h);
}

const TANK_TOP = (u: number, v: number): { x: number; y: number; a: number; front: boolean } => {
  const a = wrapAngle(u, TRUNK_GAIN);
  const y = TRUNK.y0 + (TRUNK.y1 - TRUNK.y0) * v;
  return { x: trunkX(a, y), y, a, front: Math.cos(a) > 0 };
};

/** Washed-out black jersey, cut to shape by its alpha, with a cracked print on the chest. */
function drawTank(ctx: CanvasRenderingContext2D, w: number, h: number, rnd: Rng): void {
  paintTexels(ctx, w, h, (u, v, c) => {
    const { x, y, a, front } = TANK_TOP(u, v);
    const d = tankMargin(x, y, front);
    const wash = cloud(a * 7, y * 46);
    const rib = Math.sin(u * w * 1.05) * 2.2;
    const tone = 31 + (wash - 0.5) * 26 + rib + (rnd() - 0.5) * 9 + 15 * smooth(0.02, 0, d) * (wash > 0.5 ? 1 : 0.5);
    c[0] = tone * 1.02;
    c[1] = tone;
    c[2] = tone * 1.02;
    // Bound edges with a row of stitches
    if (d < 0.0075) shade(c, 0.74);
    if (d > 0.0062 && d < 0.0079 && Math.sin((Math.abs(x) + y) * 2100) > -0.1) tintTo(c, 104, 100, 98, 0.75);
    if (y < 0.1 && y > 0.0965 && Math.sin(u * 900) > -0.1) tintTo(c, 96, 92, 90, 0.7);
    if (d <= 0 || y < 0.086) c[3] = 0;
  });
  const print = document.createElement('canvas');
  print.width = 900;
  print.height = 760;
  const g = print.getContext('2d');
  if (g) {
    g.translate(450, 400);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    // Setting sun in four bars
    const sky = g.createLinearGradient(0, -190, 0, 90);
    sky.addColorStop(0, '#f2c27e');
    sky.addColorStop(0.55, '#e88a6c');
    sky.addColorStop(1, '#c65f86');
    g.fillStyle = sky;
    for (const [y, t] of [[-180, 92], [-76, 40], [-26, 30], [12, 22], [42, 14]]) {
      g.save();
      g.beginPath();
      g.rect(-240, y, 480, t);
      g.clip();
      g.beginPath();
      g.arc(0, -10, 176, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
    const palm = (x: number, top: number, size: number, lean: number): void => {
      g.strokeStyle = g.fillStyle = '#e9e3d6';
      g.lineCap = 'round';
      g.lineWidth = size * 0.07;
      g.beginPath();
      g.moveTo(x + lean, 92);
      g.quadraticCurveTo(x + lean * 0.2, top * 0.3, x, top);
      g.stroke();
      for (let i = 0; i < 9; i++) {
        const t = -Math.PI * 1.05 + (i / 8) * Math.PI * 1.1;
        const ex = x + Math.cos(t) * size * 0.66;
        const ey = top + Math.sin(t) * size * 0.3 + size * 0.26;
        g.beginPath();
        g.moveTo(x, top);
        g.quadraticCurveTo(x + Math.cos(t) * size * 0.5, top + Math.sin(t) * size * 0.56, ex, ey);
        g.quadraticCurveTo(x + Math.cos(t) * size * 0.34, top + Math.sin(t) * size * 0.3 + 10, x, top);
        g.fill();
      }
    };
    palm(-118, -168, 190, 34);
    palm(128, -120, 150, -22);
    // Skyline under the sun
    g.fillStyle = '#e9e3d6';
    const towers = [26, 44, 34, 62, 40, 78, 52, 36, 58, 30, 46, 24];
    towers.forEach((t, i) => g.fillRect(-196 + i * 33, 92 - t, 27, t));
    g.fillRect(-216, 96, 432, 6);
    // Arched lettering above, straight line below
    const arch = 'PALM BAY';
    g.font = '900 136px "Arial Black", Impact, sans-serif';
    g.fillStyle = '#ece5d6';
    [...arch].forEach((ch, i) => {
      const t = (i - (arch.length - 1) / 2) * 0.205;
      g.save();
      g.rotate(t);
      g.translate(0, -296 + Math.abs(t) * 6);
      g.scale(0.72, 1);
      g.fillText(ch, 0, 0);
      g.restore();
    });
    g.font = '800 46px "Arial Narrow", "Helvetica Neue", Arial, sans-serif';
    g.fillText('S U N S E T   S Y N D I C A T E', 0, 142, 430);
    g.font = '700 30px "Arial Narrow", Arial, sans-serif';
    g.fillText('EST. 86  ·  FLORIDA COAST', 0, 188);
    // Cracks and wear eat into the ink
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 2600; i++) {
      g.fillStyle = `rgba(0,0,0,${0.25 + rnd() * 0.75})`;
      const s = 1 + rnd() * rnd() * 7;
      g.fillRect(rnd() * 900, rnd() * 760, s, s * (0.4 + rnd()));
    }
    g.lineCap = 'round';
    for (let i = 0; i < 170; i++) {
      let x = rnd() * 900;
      let y = rnd() * 760;
      g.strokeStyle = `rgba(0,0,0,${0.5 + rnd() * 0.5})`;
      g.lineWidth = 0.8 + rnd() * 1.8;
      g.beginPath();
      g.moveTo(x, y);
      for (let k = 0; k < 6; k++) g.lineTo((x += (rnd() - 0.5) * 34), (y += (rnd() - 0.5) * 26));
      g.stroke();
    }
  }
  const at = (x: number, y: number): [number, number] => {
    const p = trunkUv(x, y);
    return [p.u * w, (1 - p.v) * h];
  };
  // The chest turns away at its sides, so the print is laid on in narrow strips
  const strips = 60;
  const width = 0.25;
  const [top, bottom] = [0.404, 0.404 - (width * 760) / 900];
  ctx.globalAlpha = 0.74;
  ctx.globalCompositeOperation = 'source-atop';
  for (let i = 0; i < strips; i++) {
    // Mirrored: his left is the viewer's right
    const x0 = width / 2 - (i / strips) * width;
    const x1 = x0 - width / strips;
    const [l, t] = at(x0, top);
    const [r] = at(x1, top);
    const [, b] = at(x0, bottom);
    ctx.drawImage(print, (i / strips) * 900, 0, 900 / strips, 760, l, t, r - l + 0.8, b - t);
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  print.width = print.height = 0;
}

/** Ripstop cotton in faded olive khaki. */
function drawCargo(ctx: CanvasRenderingContext2D, w: number, h: number, rnd: Rng): void {
  paintTexels(ctx, w, h, (u, v, c) => {
    const fade = lattice(u * 8, v * 8) * 0.5 + lattice(u * 16, v * 16) * 0.3 + lattice(u * 32, v * 32) * 0.2;
    const twill = Math.sin(((u + v) * w * Math.PI) / 4) * 5;
    const rip = (Math.floor(u * w) % 32 < 2 ? 7 : 0) + (Math.floor(v * h) % 32 < 2 ? 7 : 0);
    const k = (fade - 0.5) * 30 + twill + rip + (rnd() - 0.5) * 12;
    c[0] = 128 + k;
    c[1] = 116 + k * 0.97;
    c[2] = 82 + k * 0.84;
  });
}
function drawCargoRelief(ctx: CanvasRenderingContext2D, w: number, h: number, rnd: Rng): void {
  paintTexels(ctx, w, h, (u, v, c) => {
    c[0] = 128 + Math.sin(((u + v) * w * Math.PI) / 4) * 46 + (Math.floor(u * w) % 32 < 2 || Math.floor(v * h) % 32 < 2 ? 40 : 0) + (rnd() - 0.5) * 18;
    c[1] = 226 + rnd() * 20;
    c[2] = 0;
  });
}

const slotMargin = (x: number, y: number): number => {
  const mid = (EYE_SLOT.lo + EYE_SLOT.hi) / 2;
  const half = (EYE_SLOT.hi - EYE_SLOT.lo) / 2;
  // Rounded opening that dips slightly over the nose bridge
  return Math.hypot(Math.max(0, Math.abs(x) - (EYE_SLOT.x - half)), y - mid + 0.0035 * Math.exp(-0.5 * (x / 0.012) ** 2)) - half;
};

/** Point on the rim of the balaclava's opening, t once round. */
export function eyeSlotRim(t: number): { u: number; v: number } {
  const half = (EYE_SLOT.hi - EYE_SLOT.lo) / 2;
  const mid = (EYE_SLOT.lo + EYE_SLOT.hi) / 2;
  const flat = (EYE_SLOT.x - half) * 2;
  const arc = Math.PI * half;
  let d = (t % 1) * 2 * (flat + arc);
  let x: number;
  let y: number;
  if (d < flat) [x, y] = [-flat / 2 + d, half];
  else if ((d -= flat) < arc) [x, y] = [flat / 2 + Math.sin(d / half) * half, Math.cos(d / half) * half];
  else if ((d -= arc) < flat) [x, y] = [flat / 2 - d, -half];
  else [x, y] = [-flat / 2 - Math.sin((d - flat) / half) * half, -Math.cos((d - flat) / half) * half];
  return faceUv(x, mid + y - 0.0035 * Math.exp(-0.5 * (x / 0.012) ** 2));
}

/** Matte black rib knit; the opening is cut by alpha. */
function drawBalaclava(ctx: CanvasRenderingContext2D, w: number, h: number, rnd: Rng): void {
  paintTexels(ctx, w, h, (u, v, c) => {
    const a = wrapAngle(u, HEAD_GAIN);
    const y = HEAD.hh * Math.sin((v - 0.5) * Math.PI);
    const { x } = skull(a, y);
    const d = Math.cos(a) > 0 ? slotMargin(x, y) : 1;
    const rib = Math.abs(Math.sin(u * 300)) * 10;
    const loop = Math.sin(v * 1500 + Math.sin(u * 600) * 0.9) * 4;
    const tone = 19 + rib + loop + (cloud(a * 9, y * 60) - 0.5) * 10 + (rnd() - 0.5) * 6;
    c[0] = tone;
    c[1] = tone * 1.02;
    c[2] = tone * 1.08;
    if (d < 0.0055) shade(c, 0.68);
    if (d > 0.0055 && d < 0.0068 && Math.sin((x + y) * 2600) > 0) tintTo(c, 78, 80, 86, 0.7);
    // Crown seam and the panel line down each cheek
    if (Math.abs(x) < 0.0007 && y > 0.03) shade(c, 0.5);
    if (d <= 0) c[3] = 0;
  });
}
function drawBalaclavaRelief(ctx: CanvasRenderingContext2D, w: number, h: number, rnd: Rng): void {
  paintTexels(ctx, w, h, (u, v, c) => {
    c[0] = 60 + Math.abs(Math.sin(u * 300)) * 130 + Math.sin(v * 1500 + Math.sin(u * 600) * 0.9) * 40 + (rnd() - 0.5) * 16;
    c[1] = 236 + rnd() * 16;
    c[2] = 0;
  });
}

/** Front half of an eyeball in parallel projection. */
function drawEye(ctx: CanvasRenderingContext2D, w: number, h: number, rnd: Rng): void {
  const c = w / 2;
  const white = ctx.createRadialGradient(c, c, w * 0.2, c, c, w * 0.5);
  white.addColorStop(0, '#f0ebe4');
  white.addColorStop(0.75, '#e2d6cc');
  white.addColorStop(1, '#c79f92');
  ctx.fillStyle = white;
  ctx.fillRect(0, 0, w, h);
  ctx.lineCap = 'round';
  for (let i = 0; i < 26; i++) {
    const t = rnd() * Math.PI * 2;
    const r = w * 0.49;
    ctx.strokeStyle = `rgba(178,62,54,${0.1 + rnd() * 0.18})`;
    ctx.lineWidth = 0.8 + rnd();
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(t) * r, c + Math.sin(t) * r);
    ctx.quadraticCurveTo(c + Math.cos(t + 0.14) * r * 0.8, c + Math.sin(t + 0.14) * r * 0.8, c + Math.cos(t + 0.04) * r * 0.62, c + Math.sin(t + 0.04) * r * 0.62);
    ctx.stroke();
  }
  const R = w * 0.235;
  const iris = ctx.createRadialGradient(c, c, R * 0.25, c, c, R);
  iris.addColorStop(0, '#9c6b33');
  iris.addColorStop(0.5, '#6d4a28');
  iris.addColorStop(0.86, '#43301f');
  iris.addColorStop(1, '#1b130e');
  ctx.fillStyle = iris;
  ctx.beginPath();
  ctx.arc(c, c, R, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 150; i++) {
    const t = (i / 150) * Math.PI * 2 + rnd() * 0.03;
    ctx.strokeStyle = rnd() > 0.5 ? `rgba(206,152,86,${0.12 + rnd() * 0.34})` : `rgba(38,24,14,${0.16 + rnd() * 0.3})`;
    ctx.lineWidth = 0.8 + rnd() * 1.2;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(t) * R * 0.42, c + Math.sin(t) * R * 0.42);
    ctx.lineTo(c + Math.cos(t + 0.03) * R * (0.74 + rnd() * 0.2), c + Math.sin(t + 0.03) * R * (0.74 + rnd() * 0.2));
    ctx.stroke();
  }
  ctx.fillStyle = '#060506';
  ctx.beginPath();
  ctx.arc(c, c, R * 0.42, 0, Math.PI * 2);
  ctx.fill();
  // The lid's shadow, then the catchlights a wet eye always has
  const lid = ctx.createLinearGradient(0, h * 0.24, 0, h * 0.52);
  lid.addColorStop(0, 'rgba(20,10,8,0.72)');
  lid.addColorStop(1, 'rgba(20,10,8,0)');
  ctx.fillStyle = lid;
  ctx.fillRect(0, 0, w, h * 0.55);
  ctx.fillStyle = 'rgba(255,255,255,0.96)';
  ctx.beginPath();
  ctx.ellipse(c - R * 0.34, c - R * 0.36, R * 0.2, R * 0.16, -0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.beginPath();
  ctx.arc(c + R * 0.36, c + R * 0.4, R * 0.09, 0, Math.PI * 2);
  ctx.fill();
}

/* ------------------------------------------------------------------ */
/* Shared cache                                                        */
/* ------------------------------------------------------------------ */

type GlowMaterial = THREE.MeshStandardMaterial | THREE.MeshBasicMaterial | THREE.PointsMaterial;

/* ------------------------------------------------------------------ */
/* Pachislot artwork                                                   */
/* ------------------------------------------------------------------ */

export const REEL_NAMES = ['left', 'center', 'right'] as const;
export type ReelName = (typeof REEL_NAMES)[number];
/** Prints that ship as image files; each has a drawn stand-in for the moments (or contexts) without it. */
const PACHISLOT_ART = ['reel-left', 'reel-center', 'reel-right', 'gogo-lamp-off', 'gogo-lamp-on', 'waist-panel'] as const;
type PachislotArt = (typeof PACHISLOT_ART)[number];

/** One reel symbol inside a `w` x `h` cell centred on the origin. Plain vector shapes only. */
function drawJugglerSymbol(ctx: CanvasRenderingContext2D, kind: JugglerSymbol, w: number, h: number): void {
  const r = h * 0.42;
  const disc = (x: number, y: number, rad: number, fill: string, line = ''): void => {
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    if (line) {
      ctx.strokeStyle = line;
      ctx.stroke();
    }
  };
  const poly = (pts: Array<[number, number]>, fill: string, line = ''): void => {
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (line) {
      ctx.strokeStyle = line;
      ctx.stroke();
    }
  };
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineWidth = h * 0.035;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  switch (kind) {
    case 'seven':
      poly([[-r * 1.5, -r], [r * 1.5, -r], [r * 1.45, -r * 0.55], [r * 0.2, r], [-r * 0.75, r], [r * 0.45, -r * 0.35], [-r * 0.95, -r * 0.35], [-r * 1.1, 0], [-r * 1.55, 0]], '#d81a2c', '#5e0712');
      poly([[-r * 1.3, -r * 0.85], [r * 1.25, -r * 0.85], [r * 1.2, -r * 0.68], [-r * 1.35, -r * 0.68]], 'rgba(255,255,255,0.55)');
      break;
    case 'bar':
      ctx.beginPath();
      ctx.roundRect(-r * 1.8, -r * 0.72, r * 3.6, r * 1.44, r * 0.2);
      ctx.fillStyle = '#1a1420';
      ctx.fill();
      ctx.strokeStyle = '#d9a63a';
      ctx.stroke();
      ctx.fillStyle = '#ffd257';
      ctx.font = `900 ${r * 1.15}px "Arial Black", sans-serif`;
      ctx.fillText('BAR', 0, r * 0.06);
      break;
    case 'replay':
      ctx.beginPath();
      ctx.ellipse(0, -r * 0.1, r * 1.4, r * 0.85, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#4aa6e8';
      ctx.fill();
      ctx.strokeStyle = '#123a72';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, -r * 0.2, r * 0.42, 0.6, Math.PI * 1.75);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = h * 0.07;
      ctx.stroke();
      poly([[-r * 1.6, r * 0.35], [r * 1.6, r * 0.35], [r * 1.45, r * 0.92], [-r * 1.45, r * 0.92]], '#1a4fa0');
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 ${r * 0.52}px "Arial Black", sans-serif`;
      ctx.fillText('REPLAY', 0, r * 0.66);
      break;
    case 'grape':
      for (let row = 0; row < 4; row++) for (let k = 0; k < 4 - row; k++) {
        const x = (k - (3 - row) / 2) * r * 0.58;
        const y = -r * 0.45 + row * r * 0.44;
        disc(x, y, r * 0.3, '#5cb82a', '#1f5a12');
        disc(x - r * 0.08, y - r * 0.09, r * 0.08, '#e6ffc0');
      }
      poly([[0, -r * 0.7], [-r * 0.95, -r * 1.02], [-r * 1.15, -r * 0.7], [-r * 0.5, -r * 0.52]], '#3a9a42', '#17521f');
      break;
    case 'cherry':
      ctx.strokeStyle = '#3a8a3c';
      ctx.lineWidth = h * 0.05;
      ctx.beginPath();
      ctx.moveTo(-r * 0.6, 0);
      ctx.quadraticCurveTo(-r * 0.2, -r * 0.8, r * 0.3, -r * 0.95);
      ctx.quadraticCurveTo(r * 0.5, -r * 0.5, r * 0.65, 0);
      ctx.stroke();
      ctx.lineWidth = h * 0.03;
      for (const s of [-1, 1]) {
        disc(s * r * 0.65, r * 0.4, r * 0.55, '#d4142a', '#5e0712');
        disc(s * r * 0.65 - r * 0.18, r * 0.2, r * 0.13, '#ffc8cf');
      }
      break;
    case 'bell': {
      const g = ctx.createLinearGradient(-r, 0, r, 0);
      g.addColorStop(0, '#f6b92a');
      g.addColorStop(0.4, '#fff0a0');
      g.addColorStop(1, '#d68a10');
      disc(0, r * 0.82, r * 0.18, '#d68a10', '#6b420a');
      ctx.beginPath();
      ctx.moveTo(-r * 1.2, r * 0.7);
      ctx.bezierCurveTo(-r * 0.6, r * 0.3, -r * 0.8, -r * 0.85, 0, -r * 0.9);
      ctx.bezierCurveTo(r * 0.8, -r * 0.85, r * 0.6, r * 0.3, r * 1.2, r * 0.7);
      ctx.closePath();
      ctx.fillStyle = g;
      ctx.fill();
      ctx.strokeStyle = '#6b420a';
      ctx.stroke();
      break;
    }
    case 'pierrot':
      poly([[-r * 0.6, -r * 0.1], [-r * 1.5, -r * 0.25], [-r * 0.9, -r * 0.95], [0, -r * 0.5]], '#d4142a', '#3a0a14');
      poly([[r * 0.6, -r * 0.1], [r * 1.5, -r * 0.25], [r * 0.9, -r * 0.95], [0, -r * 0.5]], '#2a6fd0', '#0a1c3e');
      for (const s of [-1, 1]) disc(s * r * 1.5, -r * 0.2, r * 0.15, '#ffd257', '#7a5410');
      disc(0, r * 0.25, r * 0.7, '#ffeadb', '#3a0a14');
      for (const s of [-1, 1]) disc(s * r * 0.26, r * 0.08, r * 0.1, '#1a1a22');
      disc(0, r * 0.3, r * 0.15, '#e01a2e');
      ctx.beginPath();
      ctx.arc(0, r * 0.35, r * 0.38, 0.35, Math.PI - 0.35);
      ctx.strokeStyle = '#c4142a';
      ctx.stroke();
      break;
  }
  ctx.restore();
}

/** Cell k sits k-th from the bottom, the order the drum's UVs expect. */
function drawJugglerStrip(ctx: CanvasRenderingContext2D, w: number, h: number, reel: ReelName): void {
  const cell = h / JUGGLER_REEL_STOPS;
  const g = ctx.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0, '#e6ddca');
  g.addColorStop(0.12, '#fffdf4');
  g.addColorStop(0.88, '#fffdf4');
  g.addColorStop(1, '#e6ddca');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  JUGGLER_REELS[reel].forEach((kind, k) => {
    ctx.save();
    ctx.translate(w / 2, h - (k + 0.5) * cell);
    drawJugglerSymbol(ctx, kind, w, cell);
    ctx.restore();
  });
}

function drawGogoLamp(ctx: CanvasRenderingContext2D, w: number, h: number, lit: boolean): void {
  ctx.fillStyle = '#07060f';
  ctx.fillRect(0, 0, w, h);
  ctx.translate(w / 2, h / 2);
  ctx.beginPath();
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2 - Math.PI / 2;
    const r = w * (i % 2 ? 0.33 : 0.46);
    ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath();
  ctx.lineJoin = 'round';
  ctx.fillStyle = lit ? '#7a0348' : '#14121c';
  ctx.strokeStyle = lit ? '#ff2fa0' : '#2c2934';
  ctx.lineWidth = w * 0.016;
  if (lit) {
    ctx.shadowColor = '#ff2fa0';
    ctx.shadowBlur = w * 0.06;
  }
  ctx.fill();
  ctx.stroke();
  ctx.rotate(-0.14);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const [text, y, size] of [['GOGO!', -0.03, 0.25], ['CHANCE', 0.17, 0.125]] as const) {
    ctx.font = `900 ${w * size}px "Arial Black", sans-serif`;
    ctx.strokeStyle = lit ? '#ff2fa0' : '#0b0a12';
    ctx.lineWidth = w * 0.035;
    ctx.strokeText(text, 0, w * y, w * 0.86);
    ctx.fillStyle = lit ? '#fff0fa' : '#3a3744';
    ctx.fillText(text, 0, w * y, w * 0.86);
  }
}

const PACHISLOT_DRAW: Record<PachislotArt, { w: number; h: number; draw: DrawFn }> = {
  'reel-left': { w: 256, h: 2100, draw: (c, w, h) => drawJugglerStrip(c, w, h, 'left') },
  'reel-center': { w: 256, h: 2100, draw: (c, w, h) => drawJugglerStrip(c, w, h, 'center') },
  'reel-right': { w: 256, h: 2100, draw: (c, w, h) => drawJugglerStrip(c, w, h, 'right') },
  'gogo-lamp-off': { w: 256, h: 256, draw: (c, w, h) => drawGogoLamp(c, w, h, false) },
  'gogo-lamp-on': { w: 256, h: 256, draw: (c, w, h) => drawGogoLamp(c, w, h, true) },
  'waist-panel': { w: 1024, h: 512, draw: (c, w, h) => drawWaistPanel(c, w, h) }
};

/** Lit strokes of a seven-segment digit: top, upper right, lower right, bottom, lower left, upper left, middle. */
const SEGMENTS: Record<string, number> = { '0': 0x3f, '1': 0x06, '2': 0x5b, '3': 0x4f, '4': 0x66, '5': 0x6d, '6': 0x7d, '7': 0x07, '8': 0x7f, '9': 0x6f, '-': 0x40, ' ': 0 };

/** One LED figure after another from `x`, `dh` tall; unlit strokes stay faintly visible. */
function sevenSegments(ctx: CanvasRenderingContext2D, text: string, left: number, top: number, dh: number, lit = '#ff3322', dark = '#260606'): void {
  const dw = dh * 0.52;
  const t = dh * 0.15;
  const half = dh / 2;
  const bar = (x: number, y: number, len: number, flat: boolean): void => {
    ctx.beginPath();
    const pts: Array<[number, number]> = [[t * 0.12, 0], [t / 2, -t / 2], [len - t / 2, -t / 2], [len - t * 0.12, 0], [len - t / 2, t / 2], [t / 2, t / 2]];
    pts.forEach(([a, b], i) => {
      const px = x + (flat ? a : b);
      const py = y + (flat ? b : a);
      if (i) ctx.lineTo(px, py);
      else ctx.moveTo(px, py);
    });
    ctx.closePath();
    ctx.fill();
  };
  [...text].forEach((ch, i) => {
    const x = left + i * dw * 1.42;
    const on = SEGMENTS[ch] ?? 0;
    const strokes: Array<[number, number, number, boolean]> = [
      [x, top, dw, true], [x + dw, top, half, false], [x + dw, top + half, half, false], [x, top + dh, dw, true],
      [x, top + half, half, false], [x, top, half, false], [x, top + half, dw, true]
    ];
    strokes.forEach((stroke, k) => {
      ctx.fillStyle = (on >> k) & 1 ? lit : dark;
      bar(...stroke);
    });
  });
}

/** Face of the medal counter: an emerald count over the two steps it walks a guest through. */
function drawCounterPanel(ctx: CanvasRenderingContext2D, w: number, h: number, count: string, printing: boolean): void {
  ctx.fillStyle = '#020a07';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#0f5f40';
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, w - 20, h - 20);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.font = '800 40px "Hiragino Sans", "Yu Gothic", sans-serif';
  ctx.fillStyle = '#57f0ac';
  ctx.fillText('計数', 44, 62);
  ctx.textAlign = 'right';
  ctx.fillText('枚', w - 44, 62);
  const dh = h * 0.43;
  const pitch = dh * 0.52 * 1.42;
  ctx.save();
  ctx.shadowColor = '#19ff96';
  ctx.shadowBlur = 16;
  sevenSegments(ctx, count, w / 2 - (pitch * count.length - dh * 0.52 * 0.42) / 2, h * 0.25, dh, '#2dffa0', '#06251a');
  ctx.restore();
  ctx.textAlign = 'center';
  ctx.font = '800 34px "Hiragino Sans", "Yu Gothic", sans-serif';
  for (const [label, x, on] of [['メダル投入', w * 0.27, !printing], ['レシート発行', w * 0.73, printing]] as const) {
    ctx.fillStyle = on ? '#18c97e' : '#08291d';
    ctx.beginPath();
    ctx.roundRect(x - w * 0.2, h * 0.79, w * 0.4, h * 0.135, 12);
    ctx.fill();
    ctx.fillStyle = on ? '#02130c' : '#3f9a74';
    ctx.fillText(label, x, h * 0.79 + h * 0.07);
  }
}

/** Five-pointed star as a path, so no glyph on the cabinet depends on a font. */
function star(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string, line = '', width = 2): void {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI) / 5 - Math.PI / 2;
    const k = i % 2 ? r * 0.42 : r;
    ctx.lineTo(x + Math.cos(a) * k, y + Math.sin(a) * k);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (!line) return;
  ctx.lineWidth = width;
  ctx.strokeStyle = line;
  ctx.stroke();
}

/** Lettering with nested outlines, widest first. */
function outlined(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, fill: string | CanvasGradient, rings: ReadonlyArray<readonly [string, number]>, max?: number): void {
  ctx.lineJoin = 'round';
  for (const [tone, width] of rings) {
    ctx.strokeStyle = tone;
    ctx.lineWidth = width;
    ctx.strokeText(text, x, y, max);
  }
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y, max);
}

function chromeFill(ctx: CanvasRenderingContext2D, y: number, size: number): CanvasGradient {
  const g = ctx.createLinearGradient(0, y - size / 2, 0, y + size / 2);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.42, '#c9ced6');
  g.addColorStop(0.52, '#7c838e');
  g.addColorStop(0.66, '#d9dde3');
  g.addColorStop(1, '#ffffff');
  return g;
}

/** Gold glint: four long points, four short. */
function sparkle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill = '#ffe27a'): void {
  ctx.beginPath();
  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI) / 8;
    const k = i % 2 ? r * 0.16 : i % 4 ? r * 0.42 : r;
    ctx.lineTo(x + Math.cos(a) * k, y + Math.sin(a) * k);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

/** Wedges fanning out from a point, alternating through `tones`. Clip before calling. */
function burst(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, count: number, tones: readonly string[]): void {
  for (let i = 0; i < count; i++) {
    const a = (i - 0.5) * ((Math.PI * 2) / count) - Math.PI / 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
    // A hair of overlap, or the seams between wedges show
    const b = a + (Math.PI * 2) / count + 0.004;
    ctx.lineTo(x + Math.cos(b) * r, y + Math.sin(b) * r);
    ctx.fillStyle = tones[i % tones.length];
    ctx.fill();
  }
}

/** The house clown, `h` tall from chin to hat brim and crown: striped topper, yellow curls, white face, a very wide grin. */
function clown(ctx: CanvasRenderingContext2D, x: number, y: number, h: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(h, h);
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#14080c';
  ctx.lineWidth = 0.018;
  const blob = (bx: number, by: number, rx: number, ry: number, fill: string, line = true): void => {
    ctx.beginPath();
    ctx.ellipse(bx, by, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    if (line) ctx.stroke();
  };
  for (const s of [-1, 1]) for (const [bx, by, r] of [[0.3, 0.06, 0.1], [0.37, 0.18, 0.1], [0.31, 0.3, 0.09]]) blob(s * bx, by, r, r, '#ffc61c');
  blob(0, 0.18, 0.29, 0.3, '#fffaf4');
  for (const s of [-1, 1]) {
    blob(s * 0.115, 0.08, 0.085, 0.11, '#ff9fb4', false);
    blob(s * 0.11, 0.09, 0.034, 0.062, '#14080c', false);
  }
  // Grin
  ctx.beginPath();
  ctx.moveTo(-0.25, 0.23);
  ctx.quadraticCurveTo(0, 0.34, 0.25, 0.23);
  ctx.quadraticCurveTo(0.17, 0.48, 0, 0.48);
  ctx.quadraticCurveTo(-0.17, 0.48, -0.25, 0.23);
  ctx.closePath();
  ctx.fillStyle = '#e8101e';
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-0.15, 0.315);
  ctx.quadraticCurveTo(0, 0.36, 0.15, 0.315);
  ctx.quadraticCurveTo(0.08, 0.42, 0, 0.42);
  ctx.quadraticCurveTo(-0.08, 0.42, -0.15, 0.315);
  ctx.fillStyle = '#3a040a';
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(-0.045, 0.335, 0.09, 0.035);
  blob(0, 0.2, 0.075, 0.062, '#f01424');
  blob(-0.022, 0.18, 0.018, 0.013, '#ffd5d8', false);
  // Topper: flared crown in red and white, starred band, curled brim
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(-0.22, -0.06);
  ctx.lineTo(-0.28, -0.47);
  ctx.quadraticCurveTo(0, -0.53, 0.28, -0.47);
  ctx.lineTo(0.22, -0.06);
  ctx.closePath();
  ctx.clip();
  for (let i = 0; i < 7; i++) {
    ctx.fillStyle = i % 2 ? '#ffffff' : '#e0121f';
    ctx.beginPath();
    ctx.moveTo((i / 7 - 0.5) * 0.58, -0.54);
    ctx.lineTo(((i + 1) / 7 - 0.5) * 0.58, -0.54);
    ctx.lineTo(((i + 1) / 7 - 0.5) * 0.44, -0.04);
    ctx.lineTo((i / 7 - 0.5) * 0.44, -0.04);
    ctx.fill();
  }
  ctx.fillStyle = '#1a3fae';
  ctx.fillRect(-0.3, -0.17, 0.6, 0.12);
  ctx.restore();
  for (const k of [-0.14, 0, 0.14]) star(ctx, k, -0.11, 0.04, '#ffffff');
  ctx.beginPath();
  ctx.moveTo(-0.22, -0.06);
  ctx.lineTo(-0.28, -0.47);
  ctx.quadraticCurveTo(0, -0.53, 0.28, -0.47);
  ctx.lineTo(0.22, -0.06);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-0.42, -0.1);
  ctx.quadraticCurveTo(0, 0.05, 0.42, -0.1);
  ctx.quadraticCurveTo(0.34, 0.05, 0, 0.045);
  ctx.quadraticCurveTo(-0.34, 0.05, -0.42, -0.1);
  ctx.closePath();
  ctx.fillStyle = '#f4f6fc';
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

/** The clown with a brass trumpet, `dir` is the way the horn points. */
function trumpeter(ctx: CanvasRenderingContext2D, x: number, y: number, h: number, dir: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(dir * h, h);
  ctx.lineJoin = 'round';
  clown(ctx, -0.1, 0.02, 0.96);
  ctx.beginPath();
  ctx.moveTo(0, 0.27);
  ctx.lineTo(0.46, 0.13);
  ctx.quadraticCurveTo(0.6, 0.06, 0.68, -0.13);
  ctx.lineTo(0.82, 0.3);
  ctx.quadraticCurveTo(0.64, 0.2, 0.48, 0.2);
  ctx.lineTo(0.02, 0.34);
  ctx.closePath();
  const brass = ctx.createLinearGradient(0, -0.1, 0, 0.34);
  brass.addColorStop(0, '#fff3a8');
  brass.addColorStop(0.5, '#ffc61c');
  brass.addColorStop(1, '#b86a08');
  ctx.fillStyle = brass;
  ctx.strokeStyle = '#5a2c04';
  ctx.lineWidth = 0.02;
  ctx.fill();
  ctx.stroke();
  // White glove over the valves
  ctx.fillStyle = '#ffffff';
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.ellipse(0.2 + i * 0.075, 0.23 - i * 0.02, 0.042, 0.075, 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

/** Show seven: slanted, glossy red, ringed in white and gold. `w` x `h` around the centre. */
function showSeven(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.transform(1, 0, -0.2, 1, 0, 0);
  ctx.beginPath();
  ctx.moveTo(-0.5 * w, -0.5 * h);
  ctx.lineTo(0.5 * w, -0.5 * h);
  ctx.lineTo(0.47 * w, -0.2 * h);
  ctx.bezierCurveTo(0.24 * w, 0, 0.14 * w, 0.2 * h, 0.12 * w, 0.5 * h);
  ctx.lineTo(-0.24 * w, 0.5 * h);
  ctx.bezierCurveTo(-0.2 * w, 0.2 * h, 0, -0.02 * h, 0.16 * w, -0.16 * h);
  ctx.lineTo(-0.32 * w, -0.16 * h);
  ctx.lineTo(-0.38 * w, 0.04 * h);
  ctx.lineTo(-0.52 * w, 0.04 * h);
  ctx.closePath();
  ctx.lineJoin = 'round';
  for (const [tone, width] of [['#5c0410', 0.26], ['#ffcf2e', 0.2], ['#ffffff', 0.11]] as const) {
    ctx.strokeStyle = tone;
    ctx.lineWidth = h * width;
    ctx.stroke();
  }
  const g = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
  g.addColorStop(0, '#ff4a50');
  g.addColorStop(0.3, '#e80c1c');
  g.addColorStop(1, '#a4000e');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.clip();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
  ctx.beginPath();
  ctx.moveTo(-0.46 * w, -0.44 * h);
  ctx.lineTo(0.46 * w, -0.44 * h);
  ctx.lineTo(0.44 * w, -0.34 * h);
  ctx.quadraticCurveTo(0, -0.27 * h, -0.47 * w, -0.33 * h);
  ctx.fill();
  ctx.restore();
}

const SLAB = '"Rockwell", "Georgia", "Times New Roman", serif';

/** The reel glass in the cabinet's own frame (metres). Everything printed or lit on it is cut from one starburst. */
export const JUGGLER_GLASS = { w: 0.978, top: 1.531, bottom: 1.082, focus: 1.351 } as const;
interface GlassSpot {
  x: number;
  y: number;
  w: number;
  h: number;
}
export const JUGGLER_SPOTS = {
  legend: { x: 0, y: 1.5152, w: 0.94, h: 0.0325 },
  stars: { x: -0.332, y: 1.146, w: 0.05, h: 0.0917 },
  mascot: { x: 0.43, y: 1.1465, w: 0.11, h: 0.11 },
  readout: { x: 0, y: 1.1435, w: 0.6, h: 0.1031 }
} as const satisfies Record<string, GlassSpot>;
/** The glass is lit this strongly; brighter parts darken their share of the starburst so no edge shows. */
const GLASS_GLOW = 0.5;
const GLASS_TINT = 0xb4b4b4;
const GLASS_LIT_GLOW = 0.8;
const GLASS_LIT_TINT = 0xdedede;
const GLASS_LIT_SHADE = 'rgba(0, 0, 0, 0.193)';

/** Crimson rays over the reels, royal blue under them, a gold ribbon where they meet. Mirrors about x = 0. */
function drawStarburst(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  const G = JUGGLER_GLASS;
  const m = w / G.w;
  const [cx, cy] = [w / 2, (G.top - G.focus) * m];
  const reach = w * 0.8;
  burst(ctx, cx, cy, reach, 48, ['#e8141f', '#ad0714']);
  const edge = (): void => {
    ctx.beginPath();
    ctx.moveTo(-4, h * 0.53);
    ctx.quadraticCurveTo(w * 0.1, h * 0.69, w * 0.24, h * 0.72);
    ctx.quadraticCurveTo(cx, h * 0.8, w * 0.76, h * 0.72);
    ctx.quadraticCurveTo(w * 0.9, h * 0.69, w + 4, h * 0.53);
  };
  ctx.save();
  edge();
  ctx.lineTo(w + 4, h + 4);
  ctx.lineTo(-4, h + 4);
  ctx.closePath();
  ctx.clip();
  burst(ctx, cx, cy, reach, 48, ['#1d55d6', '#0e2f92']);
  ctx.restore();
  edge();
  ctx.lineWidth = w * 0.0065;
  ctx.strokeStyle = '#ffd23c';
  ctx.stroke();
  // Metres from the centre line; each glint has a twin on the other side
  for (const [x, y, r] of [[0.478, 1.405, 0.011], [0.387, 1.362, 0.008], [0.476, 1.24, 0.014], [0.394, 1.226, 0.009], [0.36, 1.2, 0.006], [0.318, 1.095, 0.007], [0.365, 1.1, 0.01], [0.48, 1.088, 0.008], [0.386, 1.492, 0.006]]) {
    for (const s of [-1, 1]) sparkle(ctx, cx + s * x * m, (G.top - y) * m, r * m);
  }
}

/** Fills a print with the piece of starburst that lies behind it on the glass. */
function glassBehind(ctx: CanvasRenderingContext2D, w: number, h: number, at: GlassSpot, lit = false): void {
  const G = JUGGLER_GLASS;
  const sx = w / at.w;
  const sy = h / at.h;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, w, h);
  ctx.clip();
  ctx.scale(sx / 1000, sy / 1000);
  ctx.translate((-at.x + at.w / 2 - G.w / 2) * 1000, (at.y + at.h / 2 - G.top) * 1000);
  drawStarburst(ctx, G.w * 1000, (G.top - G.bottom) * 1000);
  ctx.restore();
  if (lit) {
    ctx.fillStyle = GLASS_LIT_SHADE;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
}

function goldFill(ctx: CanvasRenderingContext2D, top: number, bottom: number): CanvasGradient {
  const g = ctx.createLinearGradient(0, top, 0, bottom);
  g.addColorStop(0, '#fff6b0');
  g.addColorStop(0.45, '#ffd02a');
  g.addColorStop(1, '#e08a06');
  return g;
}

/** Stand-in for the waist glass until its artwork has loaded. */
function drawWaistPanel(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  burst(ctx, w / 2, h * 0.56, w, 40, ['#ee1620', '#c40a16']);
  ctx.strokeStyle = '#e2b64a';
  ctx.lineWidth = 10;
  ctx.strokeRect(22, 22, w - 44, h - 44);
  for (const s of [-1, 1]) for (const [x, y, r] of [[394, 166, 62], [416, 396, 46], [326, 92, 20], [300, 300, 16], [450, 270, 18]]) sparkle(ctx, w / 2 + s * x, y, r);
  ctx.beginPath();
  ctx.arc(w / 2, h * 0.5, h * 0.39, 0, Math.PI * 2);
  ctx.fillStyle = '#101c5c';
  ctx.fill();
  ctx.lineWidth = 26;
  ctx.strokeStyle = goldFill(ctx, h * 0.1, h * 0.9);
  ctx.stroke();
  clown(ctx, w / 2, h * 0.49, h * 0.72);
  ctx.fillStyle = goldFill(ctx, h * 0.72, h * 0.93);
  ctx.strokeStyle = '#4a2604';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(w * 0.27, h * 0.74);
  ctx.quadraticCurveTo(w / 2, h * 0.82, w * 0.73, h * 0.74);
  ctx.lineTo(w * 0.71, h * 0.89);
  ctx.quadraticCurveTo(w / 2, h * 0.97, w * 0.29, h * 0.89);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 62px ${SLAB}`;
  ctx.fillStyle = '#3a1a04';
  ctx.fillText("I'm JUGGLER", w / 2, h * 0.86, w * 0.38);
}

/** Every flat print on the parlour cabinet except the waist glass, which ships as artwork. */
const JUGGLER_PRINT: Record<'big-chance' | 'logo' | 'legend' | 'surround' | 'stars' | 'grille' | 'mascot', { w: number; h: number; glow: number; draw: DrawFn }> = {
  'big-chance': {
    w: 2048, h: 250, glow: 0.62, draw: (ctx, w, h) => {
      // Big-top canvas: red and gold stripes running up to the title
      burst(ctx, w / 2, -h * 1.5, w * 1.4, 150, ['#d80f1c', '#d80f1c', '#f0a01c', '#a80612', '#a80612', '#f0a01c']);
      const dusk = ctx.createRadialGradient(w / 2, h * 0.6, h * 0.5, w / 2, h * 0.6, w * 0.42);
      dusk.addColorStop(0, 'rgba(140, 4, 14, 0.94)');
      dusk.addColorStop(0.72, 'rgba(150, 4, 14, 0.7)');
      dusk.addColorStop(1, 'rgba(150, 4, 14, 0)');
      ctx.fillStyle = dusk;
      ctx.fillRect(0, 0, w, h);
      // Scalloped curtain along the top, fringed in gold
      const swag = w / 16;
      for (let i = 0; i < 16; i++) {
        // Parted in the middle for the title
        if (i > 4 && i < 11) continue;
        const x = i * swag;
        const fold = ctx.createLinearGradient(x, 0, x + swag, 0);
        fold.addColorStop(0, '#7c040e');
        fold.addColorStop(0.5, '#ff2f38');
        fold.addColorStop(1, '#7c040e');
        ctx.beginPath();
        ctx.moveTo(x, -4);
        ctx.lineTo(x, 20);
        ctx.quadraticCurveTo(x + swag / 2, 62, x + swag, 20);
        ctx.lineTo(x + swag, -4);
        ctx.fillStyle = fold;
        ctx.fill();
        ctx.lineWidth = 7;
        ctx.strokeStyle = '#ffce34';
        ctx.stroke();
      }
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (let i = 0; i < 3; i++) {
        showSeven(ctx, w / 2 + (i - 1) * 372, 178, 280, 100);
        sparkle(ctx, w / 2 + (i - 1) * 372 + 126, 142, 28, '#fffbe0');
      }
      ctx.font = `900 88px ${SLAB}`;
      outlined(ctx, 'BIG CHANCE!', w / 2, 70, goldFill(ctx, 36, 104), [['#4a020a', 20]], 700);
      for (const s of [-1, 1]) for (let i = 0; i < 3; i++) star(ctx, w / 2 + s * (396 + i * 58), 72, 25 - i * 3, '#ffd83a', '#7c040e', 4);
      trumpeter(ctx, 196, 140, 196, -1);
      trumpeter(ctx, w - 196, 140, 196, 1);
      ctx.lineWidth = 10;
      ctx.strokeStyle = '#e0a82a';
      ctx.strokeRect(5, 5, w - 10, h - 10);
    }
  },
  logo: {
    w: 1408, h: 76, glow: 0.3, draw: (ctx, w, h) => {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#f1f3f7');
      g.addColorStop(0.5, '#b4b8c1');
      g.addColorStop(1, '#7b808a');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      // Louvres either side of the badge
      for (const s of [0, 1]) {
        ctx.save();
        if (s) {
          ctx.translate(w, 0);
          ctx.scale(-1, 1);
        }
        ctx.fillStyle = '#101014';
        ctx.beginPath();
        ctx.moveTo(26, 14);
        ctx.lineTo(414, 14);
        ctx.lineTo(450, h - 14);
        ctx.lineTo(26, h - 14);
        ctx.fill();
        ctx.fillStyle = '#4a4d56';
        for (let y = 23; y < h - 18; y += 10) ctx.fillRect(38, y, 362 + y * 0.6, 3);
        ctx.restore();
      }
      ctx.fillStyle = '#09090c';
      ctx.beginPath();
      ctx.moveTo(440, 3);
      ctx.lineTo(w - 440, 3);
      ctx.lineTo(w - 482, h - 3);
      ctx.lineTo(482, h - 3);
      ctx.fill();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 62px ${SLAB}`;
      outlined(ctx, 'JUGGLER', w / 2, h / 2 + 3, chromeFill(ctx, h / 2, 54), [['#5b606b', 5]], 400);
    }
  },
  surround: { w: 2048, h: 940, glow: GLASS_GLOW, draw: drawStarburst },
  legend: {
    w: 2082, h: 72, glow: GLASS_GLOW, draw: (ctx, w, h) => {
      glassBehind(ctx, w, h, JUGGLER_SPOTS.legend);
      const plate = (x: number, y: number, pw: number, ph: number, fill: string): void => {
        ctx.beginPath();
        ctx.roundRect(x, y, pw, ph, 12);
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#ffd23c';
        ctx.stroke();
      };
      const icons = (x: number, kinds: readonly JugglerSymbol[], size: number, step: number): void => kinds.forEach((kind, i) => {
        ctx.save();
        ctx.translate(x + i * step, h / 2);
        drawJugglerSymbol(ctx, kind, size * 1.3, size);
        ctx.restore();
      });
      const text = (t: string, x: number, size: number, tone: string): void => {
        ctx.font = `900 ${size}px "Arial Black", "Hiragino Sans", sans-serif`;
        ctx.fillStyle = tone;
        ctx.fillText(t, x, h / 2 + 3);
      };
      // Small wins outside, the two bonuses in the middle
      for (const [x, pw, pay, kinds] of [[14, 250, '8', ['grape', 'grape', 'grape']], [278, 150, '2', ['cherry']], [1554, 250, '14', ['bell', 'bell', 'bell']], [1818, 250, '10', ['pierrot', 'pierrot', 'pierrot']]] as const) {
        plate(x, 5, pw, h - 10, '#fff6e0');
        icons(x + 38, kinds, 46, 57);
        text(pay, x + pw - 38, 44, '#b00613');
      }
      plate(442, 5, 544, h - 10, '#ffd83a');
      icons(492, ['seven', 'seven', 'seven'], 54, 76);
      text('BIG', 742, 42, '#b00613');
      text('280枚', 890, 46, '#1a0a0c');
      plate(1000, 5, 540, h - 10, '#dbe8ff');
      icons(1048, ['seven', 'seven', 'bar'], 54, 82);
      text('REG', 1312, 42, '#123a9e');
      text('98枚', 1452, 46, '#1a0a0c');
    }
  },
  stars: {
    w: 96, h: 176, glow: GLASS_GLOW, draw: (ctx, w, h) => {
      glassBehind(ctx, w, h, JUGGLER_SPOTS.stars);
      for (const [x, y, r] of [[0.5, 0.2, 21], [0.32, 0.5, 15], [0.64, 0.78, 25]]) sparkle(ctx, w * x, h * y, r, '#ffe27a');
    }
  },
  mascot: {
    w: 256, h: 256, glow: GLASS_GLOW, draw: (ctx, w, h) => {
      glassBehind(ctx, w, h, JUGGLER_SPOTS.mascot);
      const disc = new Path2D();
      disc.arc(w / 2, h / 2, w * 0.46, 0, Math.PI * 2);
      ctx.save();
      ctx.clip(disc);
      burst(ctx, w / 2, h / 2, w, 24, ['#e8141f', '#b80814']);
      ctx.restore();
      ctx.lineWidth = 9;
      ctx.strokeStyle = '#ffd23c';
      ctx.stroke(disc);
      clown(ctx, w / 2, h * 0.5, h * 0.8);
    }
  },
  grille: {
    w: 512, h: 128, glow: 0, draw: (ctx, w, h) => {
      ctx.fillStyle = '#15151a';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#4a4c55';
      for (let y = 10; y < h; y += 13) for (let x = 10 + ((y / 13) % 2 | 0) * 6; x < w; x += 13) {
        ctx.beginPath();
        ctx.arc(x, y, 3.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
};
export type JugglerPrint = keyof typeof JUGGLER_PRINT | 'waist';

/** Backlit captions: bet numerals on the left bezel, play status on the right. */
const JUGGLER_TILES = {
  '3': '#ff4450', '2': '#ff9a2e', '1': '#ffe23a', START: '#ff4450', REPLAY: '#4aa8ff', WAIT: '#a4e84a', 'INSERT|MEDALS': '#dfe4ee'
} as const;
export type JugglerTile = keyof typeof JUGGLER_TILES;

/** Where each caption sits on the glass. */
export const JUGGLER_TILE_SPOT = {
  '3': { x: -0.436, y: 1.44, w: 0.095, h: 0.076 },
  '2': { x: -0.436, y: 1.358, w: 0.095, h: 0.076 },
  '1': { x: -0.436, y: 1.276, w: 0.095, h: 0.076 },
  START: { x: 0.437, y: 1.45, w: 0.1, h: 0.061 },
  REPLAY: { x: 0.437, y: 1.379, w: 0.1, h: 0.061 },
  WAIT: { x: 0.437, y: 1.308, w: 0.1, h: 0.061 },
  'INSERT|MEDALS': { x: 0.437, y: 1.237, w: 0.1, h: 0.061 }
} as const satisfies Record<JugglerTile, GlassSpot>;

function drawJugglerTile(ctx: CanvasRenderingContext2D, w: number, h: number, label: JugglerTile, lit: boolean): void {
  glassBehind(ctx, w, h, JUGGLER_TILE_SPOT[label], lit);
  const tone = JUGGLER_TILES[label];
  const lines = label.split('|');
  const numeral = lines[0].length === 1;
  const inset = h * 0.05;
  ctx.beginPath();
  ctx.roundRect(inset, inset, w - inset * 2, h - inset * 2, h * 0.16);
  // Smoked glass until the bulb behind it comes on
  ctx.fillStyle = numeral ? (lit ? '#3a0206' : '#0c0a12') : lit ? tone : '#0c0a12';
  ctx.fill();
  ctx.lineWidth = h * 0.04;
  ctx.strokeStyle = lit ? '#ffffff' : '#8a6a20';
  ctx.stroke();
  const size = numeral ? h * 0.9 : lines.length > 1 ? h * 0.34 : h * 0.46;
  ctx.font = `900 ${size}px ${numeral ? SLAB : '"Arial Black", sans-serif'}`;
  lines.forEach((text, i) => {
    const y = h / 2 + (i - (lines.length - 1) / 2) * size * 1.06 + size * 0.05;
    if (numeral) {
      ctx.globalAlpha = lit ? 1 : 0.42;
      outlined(ctx, text, w / 2, y, lit ? tone : '#1a1620', [[lit ? '#ffffff' : tone, h * 0.1], [lit ? '#4a0a0a' : '#0c0a12', h * 0.03]]);
    } else {
      ctx.globalAlpha = lit ? 1 : 0.5;
      outlined(ctx, text, w / 2, y, lit ? '#0b0b10' : tone, [], w * 0.84);
    }
  });
  ctx.globalAlpha = 1;
}

/** CREDIT, COUNT and PAYOUT: three framed LED windows with their captions underneath. */
function drawJugglerReadout(ctx: CanvasRenderingContext2D, w: number, h: number, credit: string, count: string, payout: string): void {
  glassBehind(ctx, w, h, JUGGLER_SPOTS.readout, true);
  const frame = h * 0.7;
  for (const [text, label, at, wide] of [[credit, 'CREDIT', 0.15, 0.24], [count, 'COUNT', 0.5, 0.33], [payout, 'PAYOUT', 0.85, 0.24]] as const) {
    const fw = wide * w;
    const x = at * w - fw / 2;
    ctx.beginPath();
    ctx.roundRect(x, 5, fw, frame, h * 0.11);
    ctx.fillStyle = '#0c0203';
    ctx.fill();
    ctx.lineWidth = 8;
    ctx.strokeStyle = '#f2f2f5';
    ctx.stroke();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#ffc61c';
    ctx.stroke();
    const dh = frame * 0.66;
    const dw = dh * 0.52;
    const span = dw * (1 + 1.42 * (text.length - 1));
    sevenSegments(ctx, text, at * w - span / 2, 5 + (frame - dh) / 2, dh);
    ctx.font = `900 ${h * 0.2}px "Arial Black", sans-serif`;
    outlined(ctx, label, at * w, h * 0.885, '#ffffff', [['#08133c', 8]], fw);
  }
}

/* ------------------------------------------------------------------ */
/* Data lamp: the public history over each machine                     */
/* ------------------------------------------------------------------ */

const LAMP_W = 1536;
const LAMP_H = 496;

function drawDataLamp(ctx: CanvasRenderingContext2D, w: number, h: number, d: JugglerDataLampState, number: number): void {
  const jp = (size: number, weight = 900): string => `${weight} ${size}px "Hiragino Sans", "Noto Sans JP", sans-serif`;
  const num = (size: number): string => `italic 900 ${size}px "Arial Black", sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  // Glittering magenta surround
  const pink = ctx.createLinearGradient(0, 0, w, h);
  pink.addColorStop(0, '#ff4fc0');
  pink.addColorStop(0.5, '#b3148a');
  pink.addColorStop(1, '#ff4fc0');
  ctx.fillStyle = pink;
  ctx.fillRect(0, 0, w, h);
  const rnd = createRng(number);
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = `rgba(255,${190 + Math.floor(rnd() * 60)},245,${0.12 + rnd() * 0.5})`;
    ctx.fillRect(rnd() * w, rnd() * h, 2 + rnd() * 2, 2 + rnd() * 2);
  }
  const panel = (x: number, y: number, pw: number, ph: number, plain = false): void => {
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, pw, ph, 10);
    const g = ctx.createLinearGradient(x, y, x + pw, y + ph);
    g.addColorStop(0, plain ? '#07060f' : '#2b1280');
    g.addColorStop(1, plain ? '#0d0a1e' : '#3c0a5e');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.clip();
    if (!plain) for (let i = -2; i < 9; i++) {
      ctx.fillStyle = 'rgba(140,20,110,0.32)';
      ctx.beginPath();
      ctx.moveTo(x + i * 120, y + ph);
      ctx.lineTo(x + i * 120 + 46, y + ph);
      ctx.lineTo(x + i * 120 + 190, y);
      ctx.lineTo(x + i * 120 + 120, y);
      ctx.fill();
    }
    ctx.restore();
    ctx.beginPath();
    ctx.roundRect(x, y, pw, ph, 10);
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#ffd3f2';
    ctx.stroke();
  };
  const pill = (text: string, x: number, y: number): void => {
    ctx.beginPath();
    ctx.roundRect(x - 42, y - 14, 84, 28, 14);
    ctx.fillStyle = '#2456c8';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#d4e6ff';
    ctx.stroke();
    ctx.font = jp(21);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(text, x, y + 1);
  };
  const hot: Array<[string, number]> = [['#ffffff', 16], ['#7a0612', 7]];
  const soft: Array<[string, number]> = [['#ffffff', 11], ['#a30a68', 5]];
  const show = (n: number): string => String(Math.max(0, Math.floor(n)));

  // Lamp count, today and the two days before
  panel(14, 14, 430, 182);
  ctx.font = jp(38);
  outlined(ctx, 'ペカリ回数', 229, 42, '#ffffff', [['#5a0a70', 8]]);
  ctx.font = num(104);
  outlined(ctx, show(d.pekaCount), 120, 130, '#ff2338', hot, 190);
  for (const [text, n, x] of [['1日前', d.prevDay1Peka, 278], ['2日前', d.prevDay2Peka, 384]] as const) {
    pill(text, x, 84);
    ctx.font = num(58);
    outlined(ctx, show(n), x, 142, '#ff5cc2', soft, 96);
  }
  panel(456, 14, 306, 182);
  ctx.font = `italic 900 42px ${SLAB}`;
  outlined(ctx, 'BB', 609, 42, '#ffe08a', [['#4a2a00', 8]]);
  ctx.font = num(74);
  outlined(ctx, show(d.bbCount), 522, 134, '#ff2338', hot, 108);
  for (const [text, n, x] of [['1日前', d.prevDay1Bb, 628], ['2日前', d.prevDay2Bb, 714]] as const) {
    pill(text, x, 84);
    ctx.font = num(48);
    outlined(ctx, show(n), x, 140, '#ff5cc2', soft, 74);
  }
  // Odds so far
  panel(14, 206, 748, 104);
  const odds = (hits: number): string => (hits > 0 && d.totalGames > 0 ? show(Math.round(d.totalGames / hits)) : '---');
  for (const [text, hits, x] of [['BB確率', d.bbCount, 138], ['RB確率', d.rbCount, 388], ['合成', d.bbCount + d.rbCount, 638]] as const) {
    ctx.font = jp(28);
    outlined(ctx, text, x, 228, '#ffe23a', [['#5a2a00', 6]]);
    ctx.font = num(50);
    outlined(ctx, `1/${odds(hits)}`, x, 276, '#ff7ad0', soft, 226);
  }
  // Games: the running total, and the big counter since the last bonus
  panel(14, 320, 748, 162);
  ctx.font = jp(40);
  outlined(ctx, 'ゲーム', 108, 354, '#9dff8a', [['#0a4a1a', 8]]);
  ctx.fillStyle = '#08060e';
  ctx.fillRect(28, 388, 236, 74);
  ctx.font = jp(26);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'left';
  ctx.fillText('累計', 38, 426);
  ctx.textAlign = 'right';
  ctx.font = num(40);
  outlined(ctx, show(d.totalGames), 226, 427, '#ff8ad8', [], 122);
  ctx.font = jp(24);
  ctx.fillText('回', 258, 428);
  ctx.textAlign = 'center';
  [...show(Math.min(9999, d.currentGames)).padStart(4, '0')].forEach((ch, i) => {
    const x = 282 + i * 108;
    const cell = ctx.createLinearGradient(0, 330, 0, 472);
    cell.addColorStop(0, '#7a2fe0');
    cell.addColorStop(1, '#3a0f8a');
    ctx.fillStyle = cell;
    ctx.fillRect(x, 332, 100, 138);
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#e6c8ff';
    ctx.strokeRect(x, 332, 100, 138);
    ctx.font = '900 122px "Arial Black", sans-serif';
    outlined(ctx, ch, x + 50, 408, '#ff4fb8', [['#ffffff', 15], ['#8a0a5a', 6]], 84);
  });
  ctx.font = jp(34);
  outlined(ctx, '回', 734, 446, '#ffffff', [['#5a0a70', 7]]);

  // Bonus intervals, newest on the left beside the run in progress
  const gx = 838;
  const gw = w - gx - 26;
  panel(774, 14, w - 788, 232, true);
  ctx.textAlign = 'left';
  ctx.font = jp(25);
  ctx.fillStyle = '#ffd3f2';
  ctx.fillText('ボーナス履歴', gx, 36);
  const base = 212;
  const tall = 150;
  const top = 1000;
  ctx.font = '700 20px Arial, sans-serif';
  ctx.textAlign = 'right';
  for (const v of [0, 500, 1000]) {
    const y = base - (v / top) * tall;
    ctx.fillStyle = v ? '#5a5470' : '#d8d2ea';
    ctx.fillRect(gx, y, gw, v ? 1.5 : 2.5);
    ctx.fillStyle = '#e8e4f4';
    ctx.fillText(String(v), gx - 8, y);
  }
  const bars = [d.currentGames, ...[...d.bonusHistoryBars].slice(-12).reverse()];
  const step = gw / 13;
  bars.forEach((v, i) => {
    const bh = Math.max(3, (Math.min(top, Math.max(0, v)) / top) * tall);
    const g = ctx.createLinearGradient(0, base, 0, base - tall);
    g.addColorStop(0, i ? '#ff3aa8' : '#22c8ff');
    g.addColorStop(1, i ? '#ffd23a' : '#d8f6ff');
    ctx.fillStyle = g;
    ctx.fillRect(gx + i * step + 8, base - bh, step - 16, bh);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.font = '800 19px Arial, sans-serif';
    ctx.fillText(show(v), gx + (i + 0.5) * step, base - bh - 13, step - 4);
    ctx.font = jp(17, 700);
    ctx.fillStyle = i ? '#a79fc4' : '#7fe2ff';
    ctx.fillText(i ? String(i) : '現在', gx + (i + 0.5) * step, base + 17);
  });

  // Net medals over the day, mirrored about the zero line
  panel(774, 256, w - 788, 226, true);
  ctx.textAlign = 'left';
  ctx.font = jp(25);
  ctx.fillStyle = '#ffd3f2';
  ctx.fillText('スランプグラフ', gx, 278);
  const points = d.slumpPoints.length > 0 ? d.slumpPoints : [0];
  const peak = Math.max(1, ...points.map(Math.abs));
  const span = [100, 200, 500, 1000, 2000, 3000, 5000, 10000, 20000].find((v) => v >= peak) ?? peak;
  const mid = 382;
  const reach = 78;
  ctx.font = '700 20px Arial, sans-serif';
  ctx.textAlign = 'right';
  for (const k of [-1, -0.5, 0, 0.5, 1]) {
    const y = mid - k * reach;
    ctx.fillStyle = k ? '#3d3856' : '#ffffff';
    ctx.fillRect(gx, y - (k ? 0.75 : 1.5), gw, k ? 1.5 : 3);
    if (Math.abs(k) === 0.5) continue;
    ctx.fillStyle = '#e8e4f4';
    ctx.fillText(k ? `${k > 0 ? '+' : '-'}${span}` : '0', gx - 6, y, 54);
  }
  const at = (v: number, i: number): [number, number] => [gx + (points.length > 1 ? i / Math.max(points.length - 1, 23) : 0) * (gw - 14), mid - (v / span) * reach];
  ctx.beginPath();
  points.forEach((v, i) => ctx.lineTo(...at(v, i)));
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.lineWidth = 9;
  ctx.strokeStyle = 'rgba(255,210,58,0.28)';
  ctx.stroke();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#ffe23a';
  ctx.stroke();
  const [lx, ly] = at(points[points.length - 1], points.length - 1);
  ctx.beginPath();
  ctx.arc(lx, ly, 8, 0, Math.PI * 2);
  ctx.fillStyle = '#ff3aa8';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  // Party dressing in the corners
  for (const [x, y, r, tone] of [[18, 20, 17, '#ffd23a'], [440, 200, 15, '#7fe2ff'], [768, 252, 18, '#ffd23a'], [w - 18, 20, 16, '#ffd23a'], [w - 18, h - 18, 15, '#7fe2ff'], [16, h - 16, 16, '#9dff8a']] as const) star(ctx, x, y, r, tone, '#ffffff', 3);
}

/* ------------------------------------------------------------------ */
/* Card room                                                           */
/* ------------------------------------------------------------------ */

/** Printed size of the two card tables and where things lie on them, metres from the table's centre. */
export const POKER_FELT = { w: 4.4, d: 2.2, board: { z: -0.16, gap: 0.37 }, pot: { x: -1.25, z: -0.12 }, bet: { x: -0.72, z: 0.55 } } as const;
export const BACCARAT_FELT = {
  w: 4.4, d: 2.2,
  player: { x: -0.95, z: -0.22 }, banker: { x: 0.55, z: -0.22 },
  bet: { player: { x: -1.05, z: 0.56 }, tie: { x: 0, z: 0.56 }, banker: { x: 1.05, z: 0.56 } }
} as const;

function drawPokerFelt(ctx: CanvasRenderingContext2D, w: number, h: number, rnd: Rng): void {
  ctx.fillStyle = '#0c5a3c';
  ctx.fillRect(0, 0, w, h);
  const vignette = ctx.createRadialGradient(w / 2, h / 2, h * 0.2, w / 2, h / 2, w * 0.55);
  vignette.addColorStop(0, 'rgba(40,160,104,0.55)');
  vignette.addColorStop(1, 'rgba(0,20,14,0.45)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, w, h);
  speckle(ctx, w, h, rnd, 9000, 0.1);
  const px = w / POKER_FELT.w;
  const X = (x: number): number => w / 2 + x * px;
  const Z = (z: number): number => h / 2 + z * px;
  ctx.strokeStyle = '#e9c66a';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.roundRect(h * 0.13, h * 0.13, w - h * 0.26, h * 0.74, h * 0.37);
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#e9c66a';
  ctx.font = `800 62px Georgia, "Times New Roman", serif`;
  ctx.fillText("GOLDEN PALM  TEXAS HOLD'EM", X(0), Z(0.2));
  ctx.lineWidth = 4;
  for (let i = 0; i < 5; i++) ctx.strokeRect(X((i - 2) * POKER_FELT.board.gap - 0.165), Z(POKER_FELT.board.z - 0.23), 0.33 * px, 0.46 * px);
  for (const [spot, label] of [[POKER_FELT.pot, 'POT'], [POKER_FELT.bet, 'BET']] as const) {
    ctx.beginPath();
    ctx.arc(X(spot.x), Z(spot.z), 0.17 * px, 0, Math.PI * 2);
    ctx.stroke();
    ctx.font = '800 42px Georgia, serif';
    ctx.fillText(label, X(spot.x), Z(spot.z + 0.245));
  }
}

function drawBaccaratFelt(ctx: CanvasRenderingContext2D, w: number, h: number, rnd: Rng): void {
  ctx.fillStyle = '#12358c';
  ctx.fillRect(0, 0, w, h);
  const vignette = ctx.createRadialGradient(w / 2, h / 2, h * 0.2, w / 2, h / 2, w * 0.55);
  vignette.addColorStop(0, 'rgba(60,110,230,0.6)');
  vignette.addColorStop(1, 'rgba(4,10,50,0.5)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, w, h);
  speckle(ctx, w, h, rnd, 9000, 0.1);
  const px = w / BACCARAT_FELT.w;
  const X = (x: number): number => w / 2 + x * px;
  const Z = (z: number): number => h / 2 + z * px;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.strokeStyle = '#f0cf7a';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.roundRect(h * 0.05, h * 0.05, w - h * 0.1, h * 0.9, h * 0.16);
  ctx.stroke();
  // Where the hands are laid out
  for (const [spot, label, tone] of [[BACCARAT_FELT.player, 'PLAYER', '#8fc4ff'], [BACCARAT_FELT.banker, 'BANKER', '#ff8f98']] as const) {
    ctx.strokeStyle = tone;
    ctx.lineWidth = 5;
    ctx.strokeRect(X(spot.x - 0.24), Z(spot.z - 0.27), 1.14 * px, 0.54 * px);
    ctx.font = '800 64px Georgia, serif';
    ctx.fillStyle = tone;
    ctx.fillText(label, X(spot.x + 0.33), Z(spot.z - 0.42));
  }
  // Betting zones along the players' edge
  for (const [side, label, pays, tone, wide] of [['player', 'PLAYER', '1 : 1', '#1f63d8', 1.06], ['tie', 'TIE', '8 : 1', '#12895a', 0.92], ['banker', 'BANKER', '0.95 : 1', '#c0202e', 1.06]] as const) {
    const spot = BACCARAT_FELT.bet[side];
    ctx.beginPath();
    ctx.roundRect(X(spot.x - wide / 2), Z(spot.z - 0.24), (wide - 0.04) * px, 0.5 * px, 26);
    ctx.fillStyle = tone;
    ctx.fill();
    ctx.strokeStyle = '#f0cf7a';
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 84px Georgia, serif';
    ctx.fillText(label, X(spot.x + 0.14), Z(spot.z - 0.05), 0.62 * px);
    ctx.font = '700 46px Georgia, serif';
    ctx.fillStyle = '#ffe9b4';
    ctx.fillText(pays, X(spot.x + 0.14), Z(spot.z + 0.13));
  }
}

/* ------------------------------------------------------------------ */
/* Shop goods and household prints                                     */
/* ------------------------------------------------------------------ */

/** Label sheets are 4 columns by 2 rows. Cell i counts from the top left. */
export const SHEET = { cols: 4, rows: 2 } as const;
export const DRINK = { cola: 0, volt: 1, orange: 2, coffee: 3, tea: 4, sport: 5, lemon: 6, peach: 7 } as const;
export type GoodsSheet = 'drinks' | 'snacks' | 'medicine';

const sheetCells = (w: number, h: number, draw: (i: number, cw: number, ch: number) => void, ctx: CanvasRenderingContext2D): void => {
  const cw = w / SHEET.cols;
  const ch = h / SHEET.rows;
  for (let i = 0; i < SHEET.cols * SHEET.rows; i++) {
    ctx.save();
    ctx.beginPath();
    ctx.rect((i % SHEET.cols) * cw, Math.floor(i / SHEET.cols) * ch, cw, ch);
    ctx.clip();
    ctx.translate((i % SHEET.cols) * cw, Math.floor(i / SHEET.cols) * ch);
    draw(i, cw, ch);
    ctx.restore();
  }
};

const JP_BOLD = '"Hiragino Sans", "Noto Sans JP", sans-serif';
const LATIN_BOLD = '"Arial Black", "Hiragino Sans", sans-serif';

function barcode(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = '#111111';
  for (let i = 0; i < 24; i++) if ((i * 7 + ((i * i) % 5)) % 3) ctx.fillRect(x + w * (0.06 + i * 0.037), y + h * 0.1, w * (i % 4 ? 0.016 : 0.028), h * 0.66);
  ctx.font = `${h * 0.18}px Menlo, monospace`;
  ctx.textAlign = 'center';
  ctx.fillText('4 901987 210315', x + w / 2, y + h * 0.94, w * 0.9);
}

interface DrinkArt {
  ground: [string, string];
  ink: string;
  accent: string;
  name: string;
  sub: string;
  motif: 'wave' | 'bolt' | 'slice' | 'palm' | 'leaf' | 'stripe' | 'bubbles' | 'peach';
}
const DRINK_ART: DrinkArt[] = [
  { ground: ['#d8141f', '#8d0812'], ink: '#ffffff', accent: '#ffffff', name: 'BAY COLA', sub: 'ORIGINAL TASTE', motif: 'wave' },
  { ground: ['#15181c', '#050607'], ink: '#b6ff2e', accent: '#7dff1a', name: 'VOLT', sub: 'ENERGY  エナジー', motif: 'bolt' },
  { ground: ['#ff8a1c', '#e85a08'], ink: '#ffffff', accent: '#ffd23c', name: 'SUNNY', sub: 'オレンジソーダ', motif: 'slice' },
  { ground: ['#4a2a18', '#22110a'], ink: '#f3d9a2', accent: '#d9a441', name: 'PALM', sub: '微糖コーヒー', motif: 'palm' },
  { ground: ['#2f8a3e', '#135424'], ink: '#ffffff', accent: '#c6e86a', name: '緑茶', sub: 'MIDORI GREEN TEA', motif: 'leaf' },
  { ground: ['#f4f9ff', '#bfe0ff'], ink: '#0c56b8', accent: '#1a86f0', name: 'AQUA', sub: 'スポーツドリンク', motif: 'stripe' },
  { ground: ['#ffe63c', '#f5b90c'], ink: '#1c6b2e', accent: '#ffffff', name: 'LEMON', sub: 'FIZZ  炭酸', motif: 'bubbles' },
  { ground: ['#ffb8b0', '#f0747c'], ink: '#8a1a34', accent: '#fff2e6', name: 'PEACH', sub: '白桃ティー', motif: 'peach' }
];

function drawDrinkMotif(ctx: CanvasRenderingContext2D, art: DrinkArt, w: number, h: number): void {
  ctx.fillStyle = art.accent;
  ctx.strokeStyle = art.accent;
  switch (art.motif) {
    case 'wave':
      ctx.beginPath();
      ctx.moveTo(-w * 0.25, h * 0.2);
      ctx.bezierCurveTo(-w * 0.1, h * 0.05, w * 0.08, h * 0.36, w * 0.25, h * 0.18);
      ctx.lineTo(w * 0.25, h * 0.24);
      ctx.bezierCurveTo(w * 0.08, h * 0.44, -w * 0.1, h * 0.1, -w * 0.25, h * 0.28);
      ctx.fill();
      break;
    case 'bolt':
      ctx.beginPath();
      for (const [x, y] of [[0.03, -0.4], [-0.08, -0.17], [-0.005, -0.17], [-0.05, 0.02], [0.09, -0.24], [0.01, -0.24], [0.07, -0.4]]) ctx.lineTo(x * w, y * h);
      ctx.fill();
      break;
    case 'slice':
      ctx.beginPath();
      ctx.arc(0, -h * 0.25, h * 0.14, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ff7a10';
      for (let i = 0; i < 8; i++) {
        ctx.beginPath();
        ctx.moveTo(0, -h * 0.25);
        ctx.arc(0, -h * 0.25, h * 0.115, i * 0.785 + 0.08, i * 0.785 + 0.7);
        ctx.fill();
      }
      break;
    case 'palm':
      ctx.lineWidth = h * 0.018;
      ctx.beginPath();
      ctx.moveTo(-h * 0.02, -h * 0.1);
      ctx.quadraticCurveTo(h * 0.03, -h * 0.2, 0, -h * 0.32);
      ctx.stroke();
      for (let i = 0; i < 6; i++) {
        const a = Math.PI + (i / 5) * Math.PI;
        ctx.beginPath();
        ctx.moveTo(0, -h * 0.32);
        ctx.quadraticCurveTo(Math.cos(a) * h * 0.1, -h * 0.32 + Math.sin(a) * h * 0.1 - h * 0.02, Math.cos(a) * h * 0.15, -h * 0.28 + Math.sin(a) * h * 0.05);
        ctx.stroke();
      }
      break;
    case 'leaf':
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.ellipse(s * h * 0.07, -h * 0.25, h * 0.1, h * 0.04, s * -0.6, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    case 'stripe':
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.moveTo(-w * 0.25, h * (0.18 + i * 0.07));
        ctx.lineTo(w * 0.25, h * (0.06 + i * 0.07));
        ctx.lineTo(w * 0.25, h * (0.09 + i * 0.07));
        ctx.lineTo(-w * 0.25, h * (0.215 + i * 0.07));
        ctx.fill();
      }
      break;
    case 'bubbles':
      for (let i = 0; i < 16; i++) {
        ctx.beginPath();
        ctx.arc(Math.sin(i * 4.1) * w * 0.2, -h * 0.4 + ((i * 0.37) % 1) * h * 0.28, h * (0.012 + (i % 4) * 0.009), 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    case 'peach':
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(s * h * 0.045, -h * 0.25, h * 0.1, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#6fae52';
      ctx.beginPath();
      ctx.ellipse(h * 0.07, -h * 0.37, h * 0.07, h * 0.025, -0.5, 0, Math.PI * 2);
      ctx.fill();
      break;
  }
}

/** Wrap-around labels: the front face repeats twice so a can reads from any side; seam carries the small print. */
function drawDrinkSheet(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  sheetCells(w, h, (i, cw, ch) => {
    const art = DRINK_ART[i];
    const g = ctx.createLinearGradient(0, 0, 0, ch);
    g.addColorStop(0, art.ground[0]);
    g.addColorStop(1, art.ground[1]);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, cw, ch);
    for (const side of [0.25, 0.75]) {
      ctx.save();
      ctx.translate(cw * side, ch * 0.5);
      drawDrinkMotif(ctx, art, cw, ch);
      ctx.fillStyle = art.ink;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 ${ch * 0.17}px ${LATIN_BOLD}`;
      ctx.fillText(art.name, 0, 0, cw * 0.4);
      ctx.font = `700 ${ch * 0.06}px ${JP_BOLD}`;
      ctx.fillText(art.sub, 0, ch * 0.13, cw * 0.4);
      ctx.font = `600 ${ch * 0.042}px ${JP_BOLD}`;
      ctx.fillText('350ml  PALM BAY BEVERAGE', 0, ch * 0.43, cw * 0.38);
      ctx.restore();
    }
    barcode(ctx, cw * 0.455, ch * 0.66, cw * 0.09, ch * 0.16);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillRect(cw * 0.965, ch * 0.3, cw * 0.05, ch * 0.34);
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    for (let k = 0; k < 9; k++) ctx.fillRect(cw * 0.97, ch * (0.325 + k * 0.034), cw * 0.026, ch * 0.01);
    // Thin bare rings where the print stops short of the seams
    ctx.fillStyle = 'rgba(235,240,244,0.9)';
    ctx.fillRect(0, 0, cw, ch * 0.014);
    ctx.fillRect(0, ch * 0.986, cw, ch * 0.014);
  }, ctx);
}

const SNACKS: Array<[ground: string, ink: string, blob: string, title: string, sub: string]> = [
  ['#e8b21c', '#a3130f', '#fff0b0', 'PALM CHIPS', 'うすしお味  60g'],
  ['#5a2a1a', '#ffdf9a', '#8a4a2a', 'CHOCO WAVE', 'ミルクチョコ 12枚'],
  ['#d63a22', '#ffffff', '#ffb52e', '濃厚カップ麺', '海鮮しょうゆ 熱湯3分'],
  ['#2f9e78', '#ffffff', '#bff0d8', 'MINT DROPS', 'のど飴  18粒'],
  ['#3b6fc4', '#ffffff', '#ffd84a', 'SUNNY COOKIE', 'バター香る 10枚入'],
  ['#d9478a', '#ffffff', '#ffc4de', 'CANDY POP', 'いちごミルク'],
  ['#f4ede0', '#8a1a22', '#e0c89a', 'おせんべい', '醤油 じっくり焼き'],
  ['#2a2d33', '#9dff3c', '#4a5058', 'JERKY KING', 'ビーフジャーキー']
];
const MEDICINES: Array<[ground: string, ink: string, blob: string, title: string, sub: string]> = [
  ['#ffffff', '#d3202c', '#ffd2d2', 'ペインオフ', '頭痛・生理痛に 24錠'],
  ['#f2f8ff', '#0a5fb0', '#9fd2ff', 'カゼブロック', '総合かぜ薬 30包'],
  ['#ffd93c', '#c0420c', '#fff3b0', 'VITA C 1000', 'ビタミンC 60粒'],
  ['#e9f7ee', '#157a46', '#a5e0bd', '胃腸薬 S', '食べすぎ・胸やけ'],
  ['#dff3fb', '#0a7fa8', '#7fd0ea', 'CLEAR EYES', '目薬  15ml'],
  ['#f6ecff', '#6a34a8', '#d3b4f5', 'アレルストップ', '鼻炎・花粉 48錠'],
  ['#e6fbfb', '#0c8a8a', '#90e0e0', 'COOL 湿布', '温感・冷感 20枚'],
  ['#ffffff', '#3a5a78', '#d4e2ec', 'MASK 50', '不織布マスク 50枚']
];

/** Carton fronts. The outer eighth on the left is plain ground, which the sides and top of a box sample. */
function drawCartonSheet(ctx: CanvasRenderingContext2D, w: number, h: number, art: typeof SNACKS, medical: boolean): void {
  sheetCells(w, h, (i, cw, ch) => {
    const [ground, ink, blob, title, sub] = art[i];
    ctx.fillStyle = ground;
    ctx.fillRect(0, 0, cw, ch);
    const x0 = cw * 0.125;
    const fw = cw - x0;
    ctx.translate(x0, 0);
    ctx.fillStyle = blob;
    ctx.beginPath();
    if (medical) ctx.rect(0, ch * 0.56, fw, ch * 0.12);
    else ctx.ellipse(fw * 0.5, ch * 0.66, fw * 0.42, ch * 0.24, -0.1, 0, Math.PI * 2);
    ctx.fill();
    if (medical) {
      ctx.fillStyle = ink;
      ctx.fillRect(0, 0, fw, ch * 0.12);
      ctx.beginPath();
      for (let k = 0; k < 2; k++) {
        ctx.moveTo(fw * (0.62 + k * 0.17) + ch * 0.065, ch * 0.8);
        ctx.ellipse(fw * (0.62 + k * 0.17), ch * 0.8, ch * 0.065, ch * 0.035, 0.5, 0, Math.PI * 2);
      }
      ctx.fill();
      barcode(ctx, fw * 0.07, ch * 0.73, fw * 0.34, ch * 0.18);
    } else {
      // Serving suggestion: a pile of what is inside
      for (let k = 0; k < 15; k++) {
        const a = k * 2.4;
        const r = Math.sqrt(k / 15);
        ctx.fillStyle = k % 3 ? ink : '#ffffff';
        ctx.globalAlpha = 0.82;
        ctx.beginPath();
        ctx.ellipse(fw * 0.5 + Math.cos(a) * r * fw * 0.28, ch * 0.68 + Math.sin(a) * r * ch * 0.13, fw * 0.085, ch * 0.05, a, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.font = `900 ${ch * 0.19}px ${LATIN_BOLD}`;
    if (!medical) {
      ctx.strokeStyle = ground;
      ctx.lineWidth = ch * 0.04;
      ctx.strokeText(title, fw / 2, ch * 0.26, fw * 0.88);
    }
    ctx.fillText(title, fw / 2, ch * (medical ? 0.34 : 0.26), fw * 0.88);
    ctx.font = `700 ${ch * 0.075}px ${JP_BOLD}`;
    ctx.fillText(sub, fw / 2, ch * (medical ? 0.49 : 0.43), fw * 0.86);
    if (!medical) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(fw * 0.06, ch * 0.9, fw * 0.88, ch * 0.006);
    }
  }, ctx);
}

/** Two metres of shelf edge: a tag every 20 cm. Repeats. */
function drawPriceRail(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = '#e6ebee';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#9aa6ae';
  ctx.fillRect(0, 0, w, h * 0.07);
  ctx.fillRect(0, h * 0.93, w, h * 0.07);
  const prices = ['$1.28', '$2.48', '$0.98', '$3.20', '$1.68', '$2.10', '$4.98', '$1.08', '$2.78', '$1.98'];
  prices.forEach((p, i) => {
    const x = (i / prices.length) * w + w * 0.006;
    const cw = w * 0.082;
    const sale = i % 4 === 1;
    ctx.fillStyle = sale ? '#ffe23c' : '#ffffff';
    ctx.fillRect(x, h * 0.12, cw, h * 0.76);
    ctx.fillStyle = sale ? '#d3141f' : '#16191d';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${h * 0.5}px ${LATIN_BOLD}`;
    ctx.fillText(p, x + cw * 0.96, h * 0.56, cw * 0.66);
    ctx.fillStyle = '#59636b';
    for (let k = 0; k < 9; k++) ctx.fillRect(x + cw * (0.05 + k * 0.024), h * 0.24, cw * 0.012, h * 0.3);
    ctx.fillRect(x + cw * 0.05, h * 0.62, cw * 0.2, h * 0.05);
    ctx.fillRect(x + cw * 0.05, h * 0.73, cw * 0.15, h * 0.05);
  });
}

/** Blueprint of the Central Bank with the crew's own additions in red. Portrait. */
function drawBlueprintMap(ctx: CanvasRenderingContext2D, w: number, h: number, rnd: Rng): void {
  ctx.fillStyle = '#1b4a78';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(200,228,255,0.14)';
  ctx.lineWidth = 1;
  for (let x = 0; x < w; x += w / 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 0; y < h; y += w / 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  ctx.strokeStyle = '#e4f1ff';
  ctx.fillStyle = '#e4f1ff';
  ctx.lineWidth = w * 0.008;
  ctx.strokeRect(w * 0.03, h * 0.03, w * 0.94, h * 0.94);
  const room = (x: number, y: number, rw: number, rh: number, name: string): void => {
    ctx.strokeRect(w * x, h * y, w * rw, h * rh);
    ctx.font = `700 ${w * 0.036}px ${JP_BOLD}`;
    ctx.textAlign = 'center';
    ctx.fillText(name, w * (x + rw / 2), h * (y + rh / 2));
  };
  room(0.12, 0.14, 0.76, 0.66, '');
  room(0.3, 0.18, 0.4, 0.2, '大金庫');
  room(0.15, 0.18, 0.13, 0.2, '警備室');
  room(0.72, 0.18, 0.13, 0.2, '支店長');
  room(0.15, 0.44, 0.7, 0.08, '窓口');
  ctx.fillText('ロビー', w * 0.5, h * 0.66);
  ctx.font = `800 ${w * 0.05}px ${LATIN_BOLD}`;
  ctx.fillText('CENTRAL BANK  1F', w * 0.5, h * 0.095);
  ctx.lineWidth = w * 0.004;
  for (const [x, y] of [[0.24, 0.57], [0.38, 0.57], [0.62, 0.57], [0.76, 0.57], [0.24, 0.73], [0.76, 0.73]]) {
    ctx.beginPath();
    ctx.arc(w * x, h * y, w * 0.018, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.strokeRect(w * 0.6, h * 0.85, w * 0.34, h * 0.09);
  ctx.font = `600 ${w * 0.026}px Menlo, monospace`;
  ctx.fillText('PALM BAY / 1:100', w * 0.77, h * 0.905);
  // Red marker: way in, cameras, the vault
  ctx.strokeStyle = '#ff3526';
  ctx.fillStyle = '#ff3526';
  ctx.lineCap = 'round';
  ctx.lineWidth = w * 0.012;
  for (const [x, y, r] of [[0.5, 0.28, 0.13], [0.215, 0.28, 0.075], [0.82, 0.76, 0.05]]) {
    ctx.beginPath();
    for (let i = 0; i <= 40; i++) {
      const a = (i / 40) * Math.PI * 2.12;
      const k = r * (1 + Math.sin(a * 2) * 0.05 + i * 0.0012);
      ctx.lineTo(w * (x + Math.cos(a) * k), h * y + w * Math.sin(a) * k);
    }
    ctx.stroke();
  }
  ctx.setLineDash([w * 0.03, w * 0.024]);
  ctx.beginPath();
  ctx.moveTo(w * 0.82, h * 0.8);
  ctx.bezierCurveTo(w * 0.78, h * 0.6, w * 0.5, h * 0.66, w * 0.5, h * 0.4);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.font = `italic 900 ${w * 0.046}px ${JP_BOLD}`;
  ctx.fillText('02:30 ここから', w * 0.68, h * 0.715);
  ctx.fillText('CAM!', w * 0.21, h * 0.42);
  // Folds and a coffee ring
  for (const [x0, y0, x1, y1] of [[0.5, 0, 0.5, 1], [0, 0.34, 1, 0.34], [0, 0.67, 1, 0.67]]) {
    ctx.lineWidth = w * 0.004;
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.beginPath();
    ctx.moveTo(w * x0, h * y0);
    ctx.lineTo(w * x1, h * y1);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(0,10,30,0.28)';
    ctx.beginPath();
    ctx.moveTo(w * x0 + w * 0.005, h * y0 + w * 0.005);
    ctx.lineTo(w * x1 + w * 0.005, h * y1 + w * 0.005);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(96,58,26,0.5)';
  ctx.lineWidth = w * 0.009;
  ctx.beginPath();
  ctx.arc(w * 0.2, h * 0.88, w * 0.065, 0.2, Math.PI * 1.85);
  ctx.stroke();
  speckle(ctx, w, h, rnd, 1400, 0.08);
}

function drawPizza(ctx: CanvasRenderingContext2D, w: number, h: number, rnd: Rng): void {
  ctx.translate(w / 2, h / 2);
  const disc = (r: number, fill: string): void => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
  };
  disc(w * 0.5, '#c98a44');
  for (let i = 0; i < 220; i++) {
    const a = rnd() * Math.PI * 2;
    ctx.fillStyle = rnd() > 0.55 ? 'rgba(110,58,18,0.45)' : 'rgba(244,206,140,0.5)';
    ctx.beginPath();
    ctx.arc(Math.cos(a) * w * (0.44 + rnd() * 0.055), Math.sin(a) * w * (0.44 + rnd() * 0.055), w * (0.004 + rnd() * 0.012), 0, Math.PI * 2);
    ctx.fill();
  }
  disc(w * 0.43, '#b8341a');
  disc(w * 0.415, '#f2c14e');
  for (let i = 0; i < 260; i++) {
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(rnd()) * w * 0.4;
    ctx.fillStyle = ['rgba(255,236,170,0.7)', 'rgba(214,120,30,0.5)', 'rgba(190,60,24,0.45)', 'rgba(255,214,110,0.8)'][Math.floor(rnd() * 4)];
    ctx.beginPath();
    ctx.ellipse(Math.cos(a) * r, Math.sin(a) * r, w * (0.01 + rnd() * 0.028), w * (0.008 + rnd() * 0.016), rnd() * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 8; i++) for (const r of [0.17, 0.32]) {
    const a = (i + 0.5) * (Math.PI / 4) + (r > 0.2 ? 0.14 : -0.1);
    const x = Math.cos(a) * r * w;
    const y = Math.sin(a) * r * w;
    ctx.fillStyle = '#7d1610';
    ctx.beginPath();
    ctx.arc(x, y, w * 0.044, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#b92c1e';
    ctx.beginPath();
    ctx.arc(x, y, w * 0.038, 0, Math.PI * 2);
    ctx.fill();
    for (let k = 0; k < 6; k++) {
      ctx.fillStyle = 'rgba(244,168,120,0.6)';
      ctx.fillRect(x + (rnd() - 0.5) * w * 0.05, y + (rnd() - 0.5) * w * 0.05, w * 0.006, w * 0.006);
    }
  }
  ctx.fillStyle = '#3d7a2c';
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4;
    ctx.beginPath();
    ctx.ellipse(Math.cos(a) * w * (0.08 + i * 0.033), Math.sin(a) * w * (0.08 + i * 0.033), w * 0.03, w * 0.014, a * 2, 0, Math.PI * 2);
    ctx.fill();
  }
}

const TEXTILE: Record<'duvet' | 'throw' | 'sofa' | 'cushion' | 'sheet', DrawFn> = {
  // Each is greyscale-to-tinted cloth; material colour does the rest where it matters
  sheet: (ctx, w, h, rnd) => {
    ctx.fillStyle = '#f7f6f2';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < w; i += 2) {
      ctx.fillStyle = `rgba(90,96,110,${0.02 + rnd() * 0.035})`;
      ctx.fillRect(i, 0, 1, h);
      ctx.fillRect(0, i, w, 1);
    }
  },
  duvet: (ctx, w, h, rnd) => {
    ctx.fillStyle = '#4a6d90';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < w; i += 2) {
      ctx.fillStyle = `rgba(${rnd() > 0.5 ? '225,238,255' : '8,18,34'},${0.03 + rnd() * 0.05})`;
      ctx.fillRect(i, 0, 1, h);
      ctx.fillRect(0, i, w, 1);
    }
    // Woven pinstripe, in pairs
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = 'rgba(232,240,250,0.5)';
      ctx.fillRect((i / 8) * w, 0, 3, h);
      ctx.fillStyle = 'rgba(16,30,52,0.35)';
      ctx.fillRect((i / 8) * w + 8, 0, 2, h);
    }
  },
  throw: (ctx, w, h, rnd) => {
    ctx.fillStyle = '#c8742c';
    ctx.fillRect(0, 0, w, h);
    const band = (y: number, t: number, c: string): void => {
      ctx.fillStyle = c;
      ctx.fillRect(0, y * h, w, t * h);
    };
    band(0.08, 0.05, '#f0e0bc');
    band(0.16, 0.02, '#7d2f1c');
    band(0.82, 0.02, '#7d2f1c');
    band(0.87, 0.05, '#f0e0bc');
    ctx.fillStyle = '#f0e0bc';
    for (let i = 0; i < 8; i++) for (const y of [0.34, 0.64]) {
      ctx.beginPath();
      ctx.moveTo((i + 0.5) * (w / 8), (y - 0.09) * h);
      ctx.lineTo((i + 0.9) * (w / 8), y * h);
      ctx.lineTo((i + 0.5) * (w / 8), (y + 0.09) * h);
      ctx.lineTo((i + 0.1) * (w / 8), y * h);
      ctx.fill();
    }
    // Chunky knit rows
    for (let y = 0; y < h; y += 8) for (let x = 0; x < w; x += 8) {
      ctx.fillStyle = (x / 8 + y / 8) % 2 ? 'rgba(0,0,0,0.13)' : 'rgba(255,255,255,0.1)';
      ctx.fillRect(x, y, 8, 7);
      ctx.fillStyle = `rgba(40,14,4,${0.14 + rnd() * 0.1})`;
      ctx.fillRect(x, y + 7, 8, 1);
    }
  },
  sofa: (ctx, w, h, rnd) => {
    ctx.fillStyle = '#56637a';
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 4) for (let x = 0; x < w; x += 4) {
      const v = rnd();
      ctx.fillStyle = (x / 4 + y / 4) % 2 ? `rgba(210,220,238,${0.05 + v * 0.13})` : `rgba(12,16,26,${0.06 + v * 0.16})`;
      ctx.fillRect(x, y, 4, 4);
    }
  },
  cushion: (ctx, w, h, rnd) => {
    ctx.fillStyle = '#f1e4c8';
    ctx.fillRect(0, 0, w, h);
    const n = 4;
    const s = w / n;
    for (let i = 0; i < n; i++) for (let k = 0; k < n; k++) {
      ctx.save();
      ctx.translate((i + 0.5) * s, (k + 0.5) * s);
      ctx.fillStyle = (i + k) % 2 ? '#c8553d' : '#1f6f78';
      for (let r = 0; r < 4; r++) {
        ctx.rotate(Math.PI / 2);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.quadraticCurveTo(s * 0.1, -s * 0.34, 0, -s * 0.46);
        ctx.quadraticCurveTo(-s * 0.2, -s * 0.26, 0, 0);
        ctx.fill();
      }
      ctx.restore();
    }
    speckle(ctx, w, h, rnd, 5000, 0.12);
  }
};

/** Owns every texture and shared material; `dispose()` releases them all. */
export class MaterialLibrary {
  private readonly textures = new Map<string, THREE.Texture>();
  private readonly materials = new Map<string, THREE.Material>();
  private readonly surfaces = new Map<SurfaceKind, SurfaceSet>();
  /** Prefiltered sky; set before building the world so shiny materials can weight it individually. */
  environment: THREE.Texture | null = null;
  /** Lights that respond to the hour: value by day and by night. */
  private readonly glows: Array<{ mat: GlowMaterial; day: number; night: number }> = [];
  private night = 0;

  /** Registers a lamp, sign or lit window whose strength follows the clock. Emissive strength, or opacity for unlit cards. */
  nightGlow<T extends GlowMaterial>(mat: T, day: number, night: number): T {
    const old = this.glows.find((g) => g.mat === mat);
    if (old) Object.assign(old, { day, night });
    else this.glows.push({ mat, day, night });
    this.applyGlow(mat, day + (night - day) * this.night);
    return mat;
  }

  private applyGlow(mat: GlowMaterial, v: number): void {
    if ('emissiveIntensity' in mat) mat.emissiveIntensity = v;
    else {
      mat.opacity = v;
      // Additive cards cost fill rate even when black
      mat.visible = v > 0.004;
    }
  }

  /** 0 = broad daylight, 1 = the city runs on neon. */
  setNight(level: number): void {
    if (Math.abs(level - this.night) < 0.002 && level !== 0 && level !== 1) return;
    if (level === this.night) return;
    this.night = level;
    for (const g of this.glows) this.applyGlow(g.mat, g.day + (g.night - g.day) * level);
  }

  texture(key: string, create: () => THREE.Texture): THREE.Texture {
    let tex = this.textures.get(key);
    if (!tex) {
      tex = create();
      this.textures.set(key, tex);
    }
    return tex;
  }

  material<T extends THREE.Material>(key: string, create: () => T): T {
    let mat = this.materials.get(key);
    if (!mat) {
      mat = create();
      this.materials.set(key, mat);
    }
    return mat as T;
  }

  private surfaceSet(kind: SurfaceKind): SurfaceSet {
    let set = this.surfaces.get(kind);
    if (!set) {
      set = buildSurfaceSet(kind);
      this.surfaces.set(kind, set);
    }
    return set;
  }

  /** One 512 px aggregate shared by every surface: normal in RG, albedo grain in B, roughness grain in A. */
  private microDetail(): THREE.Texture {
    return this.texture('micro-detail', () => dataTexture(drawMicro(), MICRO_PX));
  }

  /** Tiled PBR surface; geometry must carry metre-scaled UVs (see `applyWorldUv`). */
  surface(kind: SurfaceKind, color = 0xffffff, roughness = 0.92, metalness = 0): THREE.MeshStandardMaterial {
    return this.material(`surface:${kind}:${color}:${roughness}:${metalness}`, () => {
      const { map, normalMap, roughnessMap, mean } = this.surfaceSet(kind);
      const mat = new THREE.MeshStandardMaterial({ map, normalMap, roughnessMap, color, roughness, metalness });
      addSurfaceDetail(mat, { micro: this.microDetail(), kind, mean });
      return mat;
    });
  }

  /** Copy of a ground material pulled toward the viewer so stacked paving never z-fights. */
  overlay(base: THREE.MeshStandardMaterial, level = 1): THREE.MeshStandardMaterial {
    return this.material(`overlay:${base.uuid}:${level}`, () => {
      const m = cloneWithHooks(base);
      m.userData.renderOrder = base.userData.renderOrder;
      m.polygonOffset = true;
      m.polygonOffsetFactor = -1.5 * level;
      m.polygonOffsetUnits = -6 * level;
      return m;
    });
  }

  flat(color: number, roughness = 0.75, metalness = 0): THREE.MeshStandardMaterial {
    return this.material(
      `flat:${color}:${roughness}:${metalness}`,
      () => new THREE.MeshStandardMaterial({ color, roughness, metalness })
    );
  }

  emissive(color: number, intensity = 1.5): THREE.MeshStandardMaterial {
    return this.material(
      `emissive:${color}:${intensity}`,
      () => this.nightGlow(new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: intensity, roughness: 0.5 }), intensity, intensity * 1.35)
    );
  }

  /** Dark glass by day, a lamp-lit room by night. */
  roomWindow(color: number, night: number): THREE.MeshStandardMaterial {
    return this.material(`room:${color}:${night}`, () =>
      this.nightGlow(
        new THREE.MeshStandardMaterial({ color: 0x27404e, emissive: color, roughness: 0.12, metalness: 0.4, envMap: this.environment, envMapIntensity: 0.9 }),
        0.02,
        night
      )
    );
  }

  /** Neon tube: a saturated line by day, well past the bloom threshold at night. */
  neon(color: number, night = 3.2, day = 0.9): THREE.MeshStandardMaterial {
    return this.material(`neon:${color}:${night}:${day}`, () =>
      this.nightGlow(new THREE.MeshStandardMaterial({ color, emissive: color, roughness: 0.4 }), day, night)
    );
  }

  /** Additive pool of lamplight on the ground; invisible by day. */
  streetPool(color: number, night: number): THREE.MeshBasicMaterial {
    return this.material(`street-pool:${color}:${night}`, () => {
      const mat = this.lightPool(color, 0.001).clone();
      return this.nightGlow(mat, 0, night);
    });
  }

  /** Vertex-coloured material used by all PartBuilder meshes. */
  painted(roughness = 0.78, metalness = 0): THREE.MeshStandardMaterial {
    return this.material(`painted:${roughness}:${metalness}`, () => {
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness, metalness });
      // Cast and brushed metal shows its grain in the sheen, everything else in the tone
      const metal = metalness > 0.3;
      addBodyDetail(mat, { map: this.microDetail(), tile: 0.32, relief: metal ? 0.05 : 0.12, albedo: metal ? 0.1 : 0.16, rough: 0.2, near: 3, far: 14 });
      return mat;
    });
  }

  /** Vertex-coloured knit for masks, gloves and bags. */
  cloth(roughness = 0.94): THREE.MeshStandardMaterial {
    return this.material(`cloth:${roughness}`, () => {
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness, metalness: 0 });
      const map = this.texture('knit', () => dataTexture(drawKnit(), 256));
      addBodyDetail(mat, { map, tile: 0.06, relief: 0.55, albedo: 0.9, rough: 0.1, near: 2, far: 9, darkOnly: true });
      return mat;
    });
  }

  /** Woven rug: the knit at yarn scale, readable from standing height. */
  carpet(color: number): THREE.MeshStandardMaterial {
    return this.material(`carpet:${color}`, () => {
      const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.97, metalness: 0 });
      const map = this.texture('knit', () => dataTexture(drawKnit(), 256));
      addBodyDetail(mat, { map, tile: 0.3, relief: 0.8, albedo: 0.95, rough: 0.05, near: 4, far: 16 });
      return mat;
    });
  }

  /** Ambient-occlusion bands (see `ContactShade`): black with a per-vertex alpha, laid over every paving layer. */
  contactBand(): THREE.MeshBasicMaterial {
    return this.material('contact-band', () => {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x000000, vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
        polygonOffset: true, polygonOffsetFactor: -8.5, polygonOffsetUnits: -36
      });
      mat.userData.renderOrder = -1;
      return mat;
    });
  }

  /** Soft shadow decal under something that stands (`blob`) or parks (`chassis`) on the ground. */
  contactShadow(shape: 'blob' | 'chassis', opacity: number): THREE.MeshBasicMaterial {
    return this.material(`contact:${shape}:${opacity}`, () => {
      const alphaMap = this.texture(`contact:${shape}`, () => {
        const w = 128;
        const h = shape === 'blob' ? 128 : 256;
        const tex = makeCanvasTexture(w, h, 1, (ctx) => {
          const img = ctx.createImageData(w, h);
          for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
              const u = Math.abs(((x + 0.5) / w) * 2 - 1);
              const v = Math.abs(((y + 0.5) / h) * 2 - 1);
              // Chassis: distance outside a rounded core, so the shadow keeps the car's outline
              const d = shape === 'blob' ? Math.hypot(u, v) : Math.hypot(Math.max(0, u - 0.6) / 0.4, Math.max(0, v - 0.8) / 0.2);
              // Both keep a solid core: the falloff has to start outside the shoes or the sills to be seen
              const k = clamp01((1 - d) / (shape === 'blob' ? 0.72 : 1));
              const a = k * k * (3 - 2 * k) * 255;
              const o = (y * w + x) * 4;
              img.data[o] = img.data[o + 1] = img.data[o + 2] = a;
              img.data[o + 3] = 255;
            }
          }
          ctx.putImageData(img, 0, 0);
        });
        tex.colorSpace = THREE.NoColorSpace;
        return tex;
      });
      const mat = new THREE.MeshBasicMaterial({
        color: 0x000000, alphaMap, transparent: true, opacity, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -30
      });
      mat.userData.renderOrder = -1;
      return mat;
    });
  }

  /**
   * Reflective pane. No `transmission` (that costs a second scene pass): the coat is blended over
   * the background by its own reflectance, so glints stay solid while the pane stays clear.
   */
  glass(tint = 0xa9dbe6, opacity = 0.26, reflect = 0.75): THREE.MeshPhysicalMaterial {
    return this.material(`glass:${tint}:${opacity}:${reflect}`, () => {
      const mat = new THREE.MeshPhysicalMaterial({
        color: tint,
        transparent: true,
        opacity,
        roughness: 0.05,
        metalness: 0,
        ior: 1.62,
        envMap: this.environment,
        envMapIntensity: reflect,
        depthWrite: false
      });
      mat.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', /* glsl */ `
          vec3 paneGlint = max(outgoingLight - totalDiffuse, vec3(0.0));
          float paneAlpha = clamp(diffuseColor.a + dot(paneGlint, vec3(0.2126, 0.7152, 0.0722)) * 0.55, 0.0, 0.92);
          outgoingLight = (totalDiffuse * diffuseColor.a * 0.55 + paneGlint) / max(paneAlpha, 0.02);
          diffuseColor.a = paneAlpha;
          #include <opaque_fragment>`);
      };
      mat.customProgramCacheKey = () => 'pane';
      return mat;
    });
  }

  /** Jagged leftovers in a smashed frame: tinted faces with bright cut edges (vertex colours). */
  glassShard(): THREE.MeshPhysicalMaterial {
    return this.material(
      'glass-shard',
      () =>
        new THREE.MeshPhysicalMaterial({
          vertexColors: true,
          transparent: true,
          opacity: 0.6,
          roughness: 0.06,
          ior: 1.7,
          envMap: this.environment,
          envMapIntensity: 1.7,
          side: THREE.DoubleSide,
          depthWrite: false
        })
    );
  }

  /** Sun-control glazing for windows with nothing modelled behind them. */
  tintedWindow(color = 0x1f4354): THREE.MeshPhysicalMaterial {
    return this.material(
      `window:${color}`,
      () =>
        new THREE.MeshPhysicalMaterial({
          color,
          roughness: 0.07,
          metalness: 0.55,
          clearcoat: 1,
          clearcoatRoughness: 0.03,
          envMap: this.environment,
          envMapIntensity: 1.15
        })
    );
  }

  /** Road paint scuffed by tyres; blended, and drawn before glass so panes still cover it. */
  wornPaint(color: number, wear = 0.5): THREE.MeshStandardMaterial {
    return this.material(`paint:${color}:${wear}`, () => {
      const alphaMap = this.texture(`paint-wear:${wear}`, () => {
        const tex = makeCanvasTexture(512, 512, 31, (ctx, w, h, rnd) => {
          ctx.fillStyle = '#f6f6f6';
          ctx.fillRect(0, 0, w, h);
          for (let i = 0; i < 9000; i++) {
            const v = Math.round(20 + rnd() * 90);
            ctx.fillStyle = `rgba(${v},${v},${v},${wear * (0.2 + rnd() * 0.7)})`;
            ctx.beginPath();
            ctx.ellipse(rnd() * w, rnd() * h, 0.4 + Math.pow(rnd(), 4) * 4, 0.4 + rnd() * 1.1, rnd() * 3, 0, Math.PI * 2);
            ctx.fill();
          }
          for (let i = 0; i < 22; i++) {
            ctx.strokeStyle = `rgba(30,30,30,${wear * (0.15 + rnd() * 0.45)})`;
            ctx.lineWidth = 1 + rnd() * 9;
            const x = rnd() * w;
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, h);
            ctx.stroke();
          }
        });
        tex.colorSpace = THREE.NoColorSpace;
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(1 / 3.7, 1 / 3.7);
        return tex;
      });
      const mat = new THREE.MeshStandardMaterial({ color, alphaMap, transparent: true, depthWrite: false, roughness: 0.7 });
      mat.userData.renderOrder = -2;
      return mat;
    });
  }

  /** Round soft falloff used by lamp halos and light pools. */
  softGlow(): THREE.Texture {
    return this.texture('soft-glow', () =>
      makeCanvasTexture(128, 128, 1, (ctx, w, h) => {
        const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
        g.addColorStop(0, 'rgba(255,255,255,1)');
        g.addColorStop(0.18, 'rgba(255,255,255,0.5)');
        g.addColorStop(0.5, 'rgba(255,255,255,0.13)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      })
    );
  }

  /** Additive light pool painted on a wall or floor; free compared with a real light. */
  lightPool(color: number, opacity: number): THREE.MeshBasicMaterial {
    return this.material(
      `pool:${color}:${opacity}`,
      () =>
        new THREE.MeshBasicMaterial({
          color, map: this.softGlow(), transparent: true, opacity, depthWrite: false, fog: false, blending: THREE.AdditiveBlending,
          polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -12
        })
    );
  }

  /** Seamless ripple normals for the bay: a wind-aligned bundle of sines plus cloudy noise. */
  waterNormals(): THREE.Texture {
    return this.texture('water-normals', () => {
      const s = 512;
      const rnd = createRng(808);
      const waves = Array.from({ length: 22 }, (_, i) => {
        const f = 2 + Math.floor(i * 1.25);
        const a = 0.5 + (rnd() - 0.5) * 2.6;
        const kx = Math.round(Math.cos(a) * f);
        const ky = Math.round(Math.sin(a) * f) || 1;
        return { kx, ky, phase: rnd() * Math.PI * 2, amp: 0.55 / Math.hypot(kx, ky) };
      });
      const { soft } = tileNoise();
      const height = new Float32Array(s * s);
      for (let y = 0; y < s; y++) {
        for (let x = 0; x < s; x++) {
          let h = soft[y * 2 * TILE_PX + x * 2] * 0.5;
          for (const w of waves) {
            const c = Math.sin(((w.kx * x + w.ky * y) / s) * Math.PI * 2 + w.phase);
            // Sharpened crests, rounded troughs
            h += w.amp * (1 - Math.abs(c)) * 1.2;
          }
          height[y * s + x] = h;
        }
      }
      return dataTexture(sobelNormals(height, s, 16), s);
    });
  }

  /** Vertex-coloured car body: metallic base under a glossy lacquer coat. */
  carPaint(roughness = 0.34, metalness = 0.42): THREE.MeshPhysicalMaterial {
    return this.material(`carpaint:${roughness}:${metalness}`, () => {
      const mat = new THREE.MeshPhysicalMaterial({
        vertexColors: true,
        roughness,
        metalness,
        clearcoat: 1,
        clearcoatRoughness: 0.08,
        envMap: this.environment,
        envMapIntensity: 0.95
      });
      const map = this.texture('paint-flake', () => dataTexture(drawFlakes(), 256));
      addBodyDetail(mat, { map, tile: 0.2, relief: 0.1, albedo: 0.12, rough: 0, near: 2.5, far: 11 });
      return mat;
    });
  }

  /** Wheels in one draw: dark vertex colours stay rubber, bright ones become polished rim. */
  wheel(): THREE.MeshStandardMaterial {
    return this.material('wheel', () => {
      const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0, envMap: this.environment, envMapIntensity: 1.2 });
      mat.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace('#include <metalnessmap_fragment>', /* glsl */ `#include <metalnessmap_fragment>
          float rimShine = smoothstep(0.1, 0.42, dot(vColor.rgb, vec3(0.3333)));
          metalnessFactor = rimShine;
          roughnessFactor = mix(0.86, 0.17, rimShine);`);
      };
      mat.customProgramCacheKey = () => 'wheel';
      return mat;
    });
  }

  /** Lacquer for traffic: white-modelled body panels multiplied by the car's own colour. */
  trafficPaint(color: number): THREE.MeshPhysicalMaterial {
    return this.material(`traffic-paint:${color}`, () => {
      const mat = cloneWithHooks(this.carPaint(0.28, 0.35));
      mat.color.setHex(color);
      return mat;
    });
  }

  /** Vertex-coloured bright metal for rims, bumpers, handles and exhaust tips. */
  chrome(roughness = 0.14): THREE.MeshStandardMaterial {
    return this.material(
      `chrome:${roughness}`,
      () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness, metalness: 1, envMap: this.environment, envMapIntensity: 1.35 })
    );
  }

  /** Polished plate for batched (uncoloured) geometry. */
  plate(color = 0xe4e9ed, roughness = 0.14): THREE.MeshStandardMaterial {
    return this.material(
      `plate:${color}:${roughness}`,
      () => new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.72, envMap: this.environment, envMapIntensity: 0.5 })
    );
  }

  gold(): THREE.MeshStandardMaterial {
    return this.material('gold', () => {
      const map = this.texture('gold-bars', () =>
        makeCanvasTexture(256, 128, 5, (ctx, w, h, rnd) => {
          const g = ctx.createLinearGradient(0, 0, w, h);
          g.addColorStop(0, '#ffe9a0');
          g.addColorStop(0.5, '#ffc93a');
          g.addColorStop(1, '#ffdf7a');
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, w, h);
          speckle(ctx, w, h, rnd, 700, 0.12);
          ctx.strokeStyle = 'rgba(130,82,10,0.6)';
          ctx.lineWidth = 5;
          ctx.strokeRect(18, 18, w - 36, h - 36);
          ctx.fillStyle = 'rgba(122,74,6,0.75)';
          ctx.font = '900 38px Arial, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('999.9', w / 2, h / 2);
        })
      );
      return new THREE.MeshStandardMaterial({
        map,
        color: 0xffd257,
        roughness: 0.24,
        metalness: 0.85,
        emissive: 0x7a4a00,
        emissiveIntensity: 0.35
      });
    });
  }

  /** Colour map plus a packed relief map (height in red, roughness in green). */
  private character(key: string, map: THREE.Texture, relief: THREE.Texture, bumpScale: number, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
    return this.material(`hero:${key}`, () => new THREE.MeshStandardMaterial({ map, bumpMap: relief, bumpScale, roughnessMap: relief, roughness: 1, metalness: 0, ...extra }));
  }

  private painting(key: string, w: number, h: number, draw: DrawFn, data = false, repeat = false): THREE.Texture {
    return this.texture(`hero:${key}`, () => {
      const tex = makeCanvasTexture(w, h, 4242, draw);
      if (data) tex.colorSpace = THREE.NoColorSpace;
      if (repeat) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      return tex;
    });
  }

  heroFace(): THREE.MeshStandardMaterial {
    return this.character('face', this.painting('face', 1024, 1024, drawFace), this.painting('face-relief', 1024, 1024, drawFaceRelief, true), 1.1);
  }

  /** One lifted layer of cropped hair; higher layers keep only the longest hairs. */
  heroStubble(layer: number): THREE.MeshStandardMaterial {
    return this.material(`hero:stubble:${layer}`, () => new THREE.MeshStandardMaterial({
      map: this.painting('stubble', 1024, 1024, drawStubble), alphaTest: 0.16 + layer * 0.15, roughness: 0.88, side: THREE.DoubleSide
    }));
  }

  heroSkin(): THREE.MeshStandardMaterial {
    return this.character('skin', this.painting('skin', 512, 512, drawSkin, false, true), this.painting('skin-relief', 512, 512, drawSkinRelief, true, true), 0.7);
  }

  /** Skin that takes a vertex tint, for folds too small to paint. */
  heroTintedSkin(): THREE.MeshStandardMaterial {
    return this.character('skin-tint', this.painting('skin', 512, 512, drawSkin, false, true), this.painting('skin-relief', 512, 512, drawSkinRelief, true, true), 0.5, { vertexColors: true });
  }

  /** Mirrored lens, amber over blue. */
  aviatorLens(): THREE.MeshStandardMaterial {
    return this.material('hero:lens', () => new THREE.MeshStandardMaterial({
      map: this.painting('lens', 128, 128, (ctx, w, h) => {
        const g = ctx.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, '#6f8fb8');
        g.addColorStop(0.45, '#d98a5a');
        g.addColorStop(1, '#f0c06a');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }),
      roughness: 0.04, metalness: 1, envMap: this.environment, envMapIntensity: 1.6, side: THREE.DoubleSide
    }));
  }

  heroTattoo(): THREE.MeshStandardMaterial {
    return this.character('tattoo', this.painting('tattoo', 1024, 1024, drawTattoo, false, true), this.painting('skin-relief', 512, 512, drawSkinRelief, true, true), 0.7);
  }

  heroTank(): THREE.MeshStandardMaterial {
    return this.material('hero:tank', () => new THREE.MeshStandardMaterial({ map: this.painting('tank', 2048, 1024, drawTank), alphaTest: 0.5, roughness: 0.94, side: THREE.DoubleSide }));
  }

  heroCargo(): THREE.MeshStandardMaterial {
    return this.character('cargo', this.painting('cargo', 512, 512, drawCargo, false, true), this.painting('cargo-relief', 512, 512, drawCargoRelief, true, true), 0.8);
  }

  heroBalaclava(): THREE.MeshStandardMaterial {
    return this.character('balaclava', this.painting('balaclava', 1024, 1024, drawBalaclava), this.painting('balaclava-relief', 1024, 1024, drawBalaclavaRelief, true), 1.4, { alphaTest: 0.5, side: THREE.DoubleSide });
  }

  heroEye(): THREE.MeshStandardMaterial {
    return this.material('hero:eye', () => new THREE.MeshStandardMaterial({ map: this.painting('eye', 512, 512, drawEye), roughness: 0.06, metalness: 0, envMap: this.environment, envMapIntensity: 0.9 }));
  }

  /** Numbered face of the roulette rotor. Pocket `i` of `EUROPEAN_ROULETTE_WHEEL` is centred on angle `i * 2PI/37`, clockwise from +X. */
  rouletteRotor(): THREE.MeshStandardMaterial {
    return this.printed('roulette-rotor', 1024, 1024, drawRotor, 0.22);
  }

  rouletteFelt(): THREE.MeshStandardMaterial {
    return this.printed('roulette-felt', 1536, 1075, drawRouletteFelt, 0.16);
  }

  blackjackFelt(): THREE.MeshStandardMaterial {
    return this.printed('blackjack-felt', 2048, 1024, drawBlackjackFelt, 0.12);
  }

  slotReel(): THREE.MeshStandardMaterial {
    return this.printed('slot-reel', 340, 2560, drawReelStrip, 0.1);
  }

  slotMarquee(): THREE.MeshStandardMaterial {
    return this.printed('slot-marquee', 1024, 560, drawSlotMarquee, 0.5);
  }

  /** Cabinet print: drawn at once, replaced by the image file as soon as it has arrived. */
  private pachislotArt(name: PachislotArt): THREE.Texture {
    const key = `pachislot:${name}`;
    return this.texture(key, () => {
      const { w, h, draw } = PACHISLOT_DRAW[name];
      const tex: THREE.Texture = makeCanvasTexture(w, h, 7, draw);
      tex.anisotropy = 16;
      new THREE.TextureLoader().load(
        new URL(`textures/juggler/${name}.png`, document.baseURI).href,
        (file) => {
          // The library may have been disposed while the file was on its way
          if (this.textures.get(key) === tex) {
            // Different dimensions need new storage, so the old upload has to go first
            tex.dispose();
            tex.image = file.image;
            tex.needsUpdate = true;
          }
          file.dispose();
        },
        undefined,
        () => undefined
      );
      return tex;
    });
  }

  /** Backlit reel strip. Cell k of 21 covers v = k/21..(k+1)/21. */
  jugglerReel(reel: ReelName): THREE.MeshStandardMaterial {
    return this.material(`juggler-reel:${reel}`, () => {
      const map = this.pachislotArt(`reel-${reel}`);
      return new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.42, color: 0xb9b4aa, roughness: 0.5 });
    });
  }

  jugglerPrint(name: JugglerPrint): THREE.MeshStandardMaterial {
    if (name === 'waist') {
      return this.material('juggler-print:waist', () => {
        const map = this.pachislotArt('waist-panel');
        return new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.42, color: GLASS_TINT, roughness: 0.24 });
      });
    }
    const { w, h, glow, draw } = JUGGLER_PRINT[name];
    const mat = this.printed(`juggler-print:${name}`, w, h, draw, glow, GLASS_TINT);
    mat.roughness = name === 'logo' ? 0.35 : 0.24;
    (mat.map as THREE.Texture).anisotropy = ANISOTROPY;
    return mat;
  }

  /** Lit and unlit faces of a bezel caption are shared by every machine; a cabinet just swaps between them. */
  jugglerTile(label: JugglerTile, lit: boolean): THREE.MeshStandardMaterial {
    const single = label.length === 1;
    const mat = this.printed(`juggler-tile:${label}:${lit}`, single ? 200 : 320, single ? 160 : 195, (c, w, h) => drawJugglerTile(c, w, h, label, lit), lit ? GLASS_LIT_GLOW : GLASS_GLOW, lit ? GLASS_LIT_TINT : GLASS_TINT);
    mat.roughness = 0.24;
    return mat;
  }

  /** The lamp's dark face, with the lit print waiting in its emissive channel. `id` keeps neighbours unlit. */
  gogoLamp(id: string): THREE.MeshStandardMaterial {
    return this.material(`gogo-lamp:${id}`, () =>
      new THREE.MeshStandardMaterial({ map: this.pachislotArt('gogo-lamp-off'), emissiveMap: this.pachislotArt('gogo-lamp-on'), emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.3 })
    );
  }

  /** Injection-moulded red plastic of a parlour's medal box, polished by a thousand hands. */
  dolubakoPlastic(): THREE.MeshPhysicalMaterial {
    return this.material('dolubako-plastic', () => new THREE.MeshPhysicalMaterial({
      color: 0xd92020, emissive: 0x5a0404, emissiveIntensity: 0.45, roughness: 0.3, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.1,
      envMap: this.environment, envMapIntensity: 0.85, side: THREE.DoubleSide
    }));
  }

  /** Stainless sheet with a horizontal grain. */
  brushedSteel(): THREE.MeshStandardMaterial {
    return this.material('brushed-steel', () => {
      const map = this.texture('brushed-steel', () => {
        const tex = makeCanvasTexture(512, 512, 31, (ctx, w, h, rnd) => {
          ctx.fillStyle = '#c6ccd2';
          ctx.fillRect(0, 0, w, h);
          for (let i = 0; i < 2600; i++) {
            ctx.fillStyle = `rgba(${rnd() > 0.5 ? '255,255,255' : '84,92,102'},${0.02 + rnd() * 0.05})`;
            const len = 60 + rnd() * 300;
            const x = rnd() * w;
            const y = rnd() * h;
            ctx.fillRect(x, y, len, 1);
            ctx.fillRect(x - w, y, len, 1);
          }
        });
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        return tex;
      });
      return new THREE.MeshStandardMaterial({ map, color: 0xe6ebef, roughness: 0.3, metalness: 0.74, envMap: this.environment, envMapIntensity: 0.75, side: THREE.DoubleSide });
    });
  }

  /** Display of the medal counter; `show` repaints only when something on it changes. */
  counterPanel(): { mat: THREE.MeshStandardMaterial; show: (count: number, printing: boolean) => void } {
    let last = '';
    const mat = this.canvas('medal-counter', 1024, 448, (ctx, w, h) => drawCounterPanel(ctx, w, h, '     0', false), 1.15);
    mat.roughness = 0.25;
    return {
      mat,
      show: (count, printing) => {
        const text = String(Math.max(0, Math.floor(count))).slice(-6).padStart(6, ' ');
        const now = `${text}|${printing}`;
        if (now === last) return;
        last = now;
        const tex = mat.map as THREE.CanvasTexture;
        const canvas = tex.image as HTMLCanvasElement;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        drawCounterPanel(ctx, canvas.width, canvas.height, text, printing);
        tex.needsUpdate = true;
      }
    };
  }

  /** Word over the protagonist's head: bold, letter-spaced, rimmed in near-black so it holds on sky and neon alike. */
  nameTag(text: string, color: string): THREE.CanvasTexture {
    return this.texture(`name-tag:${text}:${color}`, () => {
      const tex = makeCanvasTexture(768, 320, 1, (ctx, w, h) => {
        ctx.font = '800 190px "Helvetica Neue", Arial, "Hiragino Sans", sans-serif';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        const gap = 20;
        const widths = [...text].map((c) => ctx.measureText(c).width);
        const left = (w - widths.reduce((a, b) => a + b, 0) - gap * (text.length - 1)) / 2;
        const each = (fn: (c: string, x: number) => void): void => {
          let x = left;
          [...text].forEach((c, i) => {
            fn(c, x);
            x += widths[i] + gap;
          });
        };
        ctx.strokeStyle = 'rgba(8, 10, 16, 0.28)';
        ctx.lineWidth = 34;
        each((c, x) => ctx.strokeText(c, x, h / 2 + 3));
        ctx.strokeStyle = '#0a0c12';
        ctx.lineWidth = 20;
        each((c, x) => ctx.strokeText(c, x, h / 2));
        ctx.fillStyle = color;
        each((c, x) => ctx.fillText(c, x, h / 2));
      });
      tex.generateMipmaps = true;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      return tex;
    }) as THREE.CanvasTexture;
  }

  /** Crimson urushi under a hard clear coat. */
  lacquer(color: number): THREE.MeshPhysicalMaterial {
    return this.material(`lacquer:${color}`, () =>
      new THREE.MeshPhysicalMaterial({ color, roughness: 0.34, metalness: 0.25, clearcoat: 1, clearcoatRoughness: 0.06, envMap: this.environment, envMapIntensity: 0.7 })
    );
  }

  /** Seven-segment print on black: a bedside clock. `fields` are digits and their left edge as a share of the width. */
  ledPrint(key: string, w: number, h: number, fields: Array<[text: string, at: number]>): THREE.MeshStandardMaterial {
    return this.material(`led:${key}`, () => {
      const map = this.texture(`led:${key}`, () => makeCanvasTexture(w, h, 1, (ctx) => {
        ctx.fillStyle = '#0a0203';
        ctx.fillRect(0, 0, w, h);
        for (const [text, at] of fields) sevenSegments(ctx, text, at * w, h * 0.13, h * 0.74);
      }));
      return new THREE.MeshStandardMaterial({ map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 1.5, roughness: 0.2 });
    });
  }

  /** The three LED windows of one machine; `show` repaints only when a figure changes. */
  jugglerReadout(id: string): { mat: THREE.MeshStandardMaterial; show: (credit: string, count: string, payout: string) => void } {
    let last = '';
    const mat = this.canvas(`juggler-led:${id}`, 1024, 176, (ctx, w, h) => drawJugglerReadout(ctx, w, h, '00', '   ', '  '), GLASS_LIT_GLOW);
    mat.roughness = 0.24;
    mat.color.setHex(GLASS_LIT_TINT);
    return {
      mat,
      show: (credit, count, payout) => {
        const now = `${credit}|${count}|${payout}`;
        if (now === last) return;
        last = now;
        const tex = mat.map as THREE.CanvasTexture;
        const canvas = tex.image as HTMLCanvasElement;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        drawJugglerReadout(ctx, canvas.width, canvas.height, credit, count, payout);
        tex.needsUpdate = true;
      }
    };
  }

  /** One machine's data lamp. The canvas is redrawn when its figures change and at no other time. */
  dataLamp(id: string, number: number): { mat: THREE.MeshStandardMaterial; show: (d: JugglerDataLampState) => void } {
    let last = '';
    const empty: JugglerDataLampState = { totalGames: 0, currentGames: 0, bbCount: 0, rbCount: 0, pekaCount: 0, prevDay1Peka: 0, prevDay2Peka: 0, prevDay1Bb: 0, prevDay2Bb: 0, bonusHistoryBars: [], slumpPoints: [0] };
    const mat = this.canvas(`data-lamp:${id}`, LAMP_W, LAMP_H, (ctx, w, h) => drawDataLamp(ctx, w, h, empty, number), 0.8);
    // A backlit panel: hall lights must not wash out the print
    mat.roughness = 1;
    mat.color.setHex(0x000000);
    (mat.map as THREE.Texture).anisotropy = ANISOTROPY;
    return {
      mat,
      show: (d) => {
        const now = `${d.totalGames},${d.currentGames},${d.bbCount},${d.rbCount},${d.pekaCount},${d.prevDay1Peka},${d.prevDay2Peka},${d.prevDay1Bb},${d.prevDay2Bb};${d.bonusHistoryBars.join()};${d.slumpPoints.join()}`;
        if (now === last) return;
        last = now;
        const tex = mat.map as THREE.CanvasTexture;
        const ctx = (tex.image as HTMLCanvasElement).getContext('2d');
        if (!ctx) return;
        drawDataLamp(ctx, LAMP_W, LAMP_H, d, number);
        tex.needsUpdate = true;
      }
    };
  }

  pokerFelt(): THREE.MeshStandardMaterial {
    return this.printed('poker-felt', 2048, 1024, drawPokerFelt, 0.12);
  }

  baccaratFelt(): THREE.MeshStandardMaterial {
    return this.printed('baccarat-felt', 2048, 1024, drawBaccaratFelt, 0.14);
  }

  /** Printed label sheets; drinks carry the sheen of ink over aluminium. */
  goods(sheet: GoodsSheet): THREE.MeshStandardMaterial {
    return this.material(`goods:${sheet}`, () => {
      const map = this.texture(`goods:${sheet}`, () =>
        sheet === 'drinks' ? makeCanvasTexture(2048, 1024, 31, drawDrinkSheet) : makeCanvasTexture(1536, 768, 32, (c, w, h) => drawCartonSheet(c, w, h, sheet === 'snacks' ? SNACKS : MEDICINES, sheet === 'medicine'))
      );
      return sheet === 'drinks'
        ? new THREE.MeshStandardMaterial({ map, roughness: 0.3, metalness: 0.42, envMap: this.environment, envMapIntensity: 0.55 })
        : new THREE.MeshStandardMaterial({ map, roughness: sheet === 'snacks' ? 0.38 : 0.55 });
    });
  }

  /** Paper or film label on a bottle: same print, no metal underneath. */
  bottleLabel(): THREE.MeshStandardMaterial {
    return this.material('bottle-label', () => new THREE.MeshStandardMaterial({ map: this.goods('drinks').map, roughness: 0.42 }));
  }

  /** Tinted drink seen through its bottle. Keeps writing depth so rows of bottles sort themselves. */
  liquid(color: number, opacity = 0.86): THREE.MeshPhysicalMaterial {
    return this.material(`liquid:${color}:${opacity}`, () =>
      new THREE.MeshPhysicalMaterial({ color, emissive: color, emissiveIntensity: 0.12, roughness: 0.07, clearcoat: 1, clearcoatRoughness: 0.04, transparent: true, opacity, envMap: this.environment, envMapIntensity: 0.6 })
    );
  }

  /** Shelf-edge price tags; U runs 1 per two metres. */
  priceRail(): THREE.MeshStandardMaterial {
    return this.material('price-rail', () => {
      const map = this.texture('price-rail', () => {
        const t = makeCanvasTexture(2048, 64, 33, drawPriceRail);
        t.wrapS = THREE.RepeatWrapping;
        return t;
      });
      return new THREE.MeshStandardMaterial({ map, roughness: 0.4, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.12 });
    });
  }

  blueprint(): THREE.MeshStandardMaterial {
    return this.canvas('blueprint-map', 768, 1024, drawBlueprintMap, 0.06);
  }

  pizza(): THREE.MeshStandardMaterial {
    return this.material('pizza', () => new THREE.MeshStandardMaterial({ map: this.texture('pizza', () => makeCanvasTexture(512, 512, 34, drawPizza)), roughness: 0.48 }));
  }

  /** Woven household cloth; UVs tile. */
  textile(kind: keyof typeof TEXTILE): THREE.MeshStandardMaterial {
    return this.material(`textile:${kind}`, () => {
      const map = this.texture(`textile:${kind}`, () => {
        const t = makeCanvasTexture(512, 512, 35, TEXTILE[kind]);
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        return t;
      });
      return new THREE.MeshStandardMaterial({ map, bumpMap: map, bumpScale: kind === 'throw' ? 1.6 : 0.5, roughness: 0.94, side: kind === 'duvet' || kind === 'throw' ? THREE.DoubleSide : THREE.FrontSide });
    });
  }

  cardFace(card: PlayingCard): THREE.MeshStandardMaterial {
    return this.printed(`card:${card.rank}${card.suit}`, 320, 454, (ctx, w, h) => drawCardFace(ctx, w, h, card), 0, 0xd2cfc8);
  }

  cardBack(): THREE.MeshStandardMaterial {
    return this.printed('card-back', 320, 454, drawCardBack, 0.06, 0xe0e0e0);
  }

  /** Printed surface lit a little from within, so it stays legible in a dim hall. */
  private printed(key: string, w: number, h: number, draw: DrawFn, glow: number, tint = 0xffffff): THREE.MeshStandardMaterial {
    const mat = this.canvas(key, w, h, draw, glow);
    mat.roughness = 0.55;
    // White stock under the table lamps would otherwise bloom its own print away
    mat.color.setHex(tint);
    return mat;
  }

  /** Woven casino carpet: crimson ground, gold lattice, palm-fan medallions. Tiles every 3.2 m. */
  casinoCarpet(): THREE.MeshStandardMaterial {
    return this.material('casino-carpet', () => {
      const map = this.texture('casino-carpet', () => {
        const tex = makeCanvasTexture(512, 512, 77, (ctx, w, h, rnd) => {
          ctx.fillStyle = '#6d0f1d';
          ctx.fillRect(0, 0, w, h);
          const medallion = (x: number, y: number, r: number): void => {
            ctx.save();
            ctx.translate(x, y);
            ctx.fillStyle = '#430813';
            ctx.beginPath();
            ctx.arc(0, 0, r, 0, Math.PI * 2);
            ctx.fill();
            ctx.lineWidth = 5;
            ctx.strokeStyle = '#d8a13a';
            ctx.stroke();
            for (let i = 0; i < 12; i++) {
              ctx.rotate(Math.PI / 6);
              ctx.fillStyle = i % 2 ? '#e2ad45' : '#a21f2f';
              ctx.beginPath();
              ctx.ellipse(0, -r * 0.55, r * 0.12, r * 0.36, 0, 0, Math.PI * 2);
              ctx.fill();
            }
            ctx.fillStyle = '#f2c661';
            ctx.beginPath();
            ctx.arc(0, 0, r * 0.15, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          };
          ctx.strokeStyle = '#c08a2c';
          ctx.lineWidth = 7;
          for (const o of [-w, 0, w]) for (const d of [1, -1]) {
            ctx.beginPath();
            ctx.moveTo(o + (d > 0 ? 0 : w), 0);
            ctx.lineTo(o + (d > 0 ? w : 0), h);
            ctx.stroke();
          }
          for (const [x, y] of [[0, h / 2], [w, h / 2], [w / 2, 0], [w / 2, h]]) medallion(x, y, 92);
          medallion(w / 2, h / 2, 62);
          for (const [x, y] of [[0, 0], [w, 0], [0, h], [w, h]]) medallion(x, y, 62);
          speckle(ctx, w, h, rnd, 9000, 0.12);
        });
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.anisotropy = ANISOTROPY;
        tex.repeat.set(1 / 3.2, 1 / 3.2);
        return tex;
      });
      return new THREE.MeshStandardMaterial({ map, roughness: 0.96 });
    });
  }

  cash(): THREE.MeshStandardMaterial {
    return this.material('cash', () => {
      const map = this.texture('cash-bills', () =>
        makeCanvasTexture(256, 128, 9, (ctx, w, h, rnd) => {
          ctx.fillStyle = '#9fd3a4';
          ctx.fillRect(0, 0, w, h);
          speckle(ctx, w, h, rnd, 900, 0.12);
          ctx.strokeStyle = '#2f7a49';
          ctx.lineWidth = 6;
          ctx.strokeRect(10, 10, w - 20, h - 20);
          ctx.fillStyle = '#2f7a49';
          ctx.beginPath();
          ctx.ellipse(w / 2, h / 2, 34, 42, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#d9f5d8';
          ctx.font = '900 56px Georgia, serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('$', w / 2, h / 2 + 3);
          ctx.fillStyle = '#f3ead0';
          ctx.fillRect(w * 0.76, 0, 22, h);
        })
      );
      return new THREE.MeshStandardMaterial({ map, roughness: 0.85 });
    });
  }

  /** Storefront sign face drawn with Canvas 2D. Text shrinks to fit its board. */
  sign(text: string, style: SignStyle): THREE.MeshStandardMaterial {
    const key = `sign:${text}:${JSON.stringify(style)}`;
    return this.material(key, () => {
      const map = this.texture(key, () => {
        const aspect = style.width / style.height;
        const h = Math.min(SIGN_PX, Math.floor(3072 / aspect));
        const w = Math.max(256, Math.round(aspect * h));
        return makeCanvasTexture(w, h, 3, (ctx, cw, ch) => drawSign(ctx, cw, ch, text, style));
      });
      // Neon faces are pushed past the bloom threshold; painted boards stay just below it
      const strength = style.emissive ?? 0.55;
      const mat = new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, roughness: 0.42 });
      return this.nightGlow(mat, strength * (style.glow ? 0.78 : 0.8), strength * (style.glow ? 1.7 : 1.05));
    });
  }

  /** Unlit neon glyph on a transparent card. */
  glyph(text: string, color: string, glow: string): THREE.MeshBasicMaterial {
    return this.material(`glyph:${text}:${color}`, () => {
      const map = this.texture(`glyph:${text}:${color}`, () => glyphTexture(text, color, glow));
      return new THREE.MeshBasicMaterial({ map, transparent: true, side: THREE.DoubleSide, depthWrite: false, toneMapped: false });
    });
  }

  /** Arbitrary one-off painted canvas (posters, screens, decals). */
  canvas(key: string, w: number, h: number, draw: DrawFn, emissive = 0): THREE.MeshStandardMaterial {
    return this.material(`canvas:${key}`, () => {
      const map = this.texture(`canvas:${key}`, () => makeCanvasTexture(w, h, 21, draw));
      return new THREE.MeshStandardMaterial({
        map,
        roughness: 0.7,
        emissive: emissive > 0 ? 0xffffff : 0x000000,
        emissiveMap: emissive > 0 ? map : null,
        emissiveIntensity: emissive
      });
    });
  }

  dispose(): void {
    for (const m of this.materials.values()) m.dispose();
    for (const t of this.textures.values()) t.dispose();
    for (const set of this.surfaces.values()) {
      set.map.dispose();
      set.normalMap.dispose();
      set.roughnessMap.dispose();
    }
    this.surfaces.clear();
    noiseCache = null;
    this.materials.clear();
    this.textures.clear();
    this.glows.length = 0;
  }
}

/** Bold label with a soft halo; shared by world signs and navigation beacons. */
export function glyphTexture(text: string, color: string, glow: string): THREE.CanvasTexture {
  return makeCanvasTexture(256, 256, 1, (ctx, w, h) => {
    let size = 190;
    const font = (px: number): string => `900 ${px}px "Arial Black", "Hiragino Sans", "Noto Sans JP", Georgia, sans-serif`;
    ctx.font = font(size);
    const measured = ctx.measureText(text).width;
    if (measured > w - 44) size *= (w - 44) / measured;
    ctx.font = font(size);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = glow;
    ctx.shadowBlur = 26;
    ctx.fillStyle = color;
    ctx.fillText(text, w / 2, h / 2 + size * 0.05);
    ctx.fillText(text, w / 2, h / 2 + size * 0.05);
  });
}

/** Releases every geometry (and any material not owned by a library) below `root`. */
export function disposeObject(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
    else if (mat) mat.dispose();
    if (obj instanceof THREE.InstancedMesh) obj.dispose();
  });
}

/* ------------------------------------------------------------------ */
/* Geometry batching                                                   */
/* ------------------------------------------------------------------ */

/** Planar-projects metre-scaled UVs from position so adjoining boxes tile seamlessly. */
export function applyWorldUv(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const pos = geo.getAttribute('position');
  const nor = geo.getAttribute('normal');
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(nor.getX(i));
    const ny = Math.abs(nor.getY(i));
    const nz = Math.abs(nor.getZ(i));
    if (ny >= nx && ny >= nz) {
      uv[i * 2] = pos.getX(i);
      uv[i * 2 + 1] = pos.getZ(i);
    } else if (nx >= nz) {
      uv[i * 2] = pos.getZ(i);
      uv[i * 2 + 1] = pos.getY(i);
    } else {
      uv[i * 2] = pos.getX(i);
      uv[i * 2 + 1] = pos.getY(i);
    }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

function normalizeForMerge(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  if (!geo.getIndex()) {
    const count = geo.getAttribute('position').count;
    const idx = new Uint32Array(count);
    for (let i = 0; i < count; i++) idx[i] = i;
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
  }
  for (const name of Object.keys(geo.attributes)) {
    if (name !== 'position' && name !== 'normal' && name !== 'uv' && name !== 'color') geo.deleteAttribute(name);
  }
  geo.morphAttributes = {};
  return geo;
}

export interface Placement {
  rx?: number;
  ry?: number;
  rz?: number;
}

const tmpMatrix = new THREE.Matrix4();
const tmpQuat = new THREE.Quaternion();
const tmpEuler = new THREE.Euler();
const tmpPos = new THREE.Vector3();
const ONE = new THREE.Vector3(1, 1, 1);

function place(geo: THREE.BufferGeometry, x: number, y: number, z: number, p?: Placement): THREE.BufferGeometry {
  tmpEuler.set(p?.rx ?? 0, p?.ry ?? 0, p?.rz ?? 0);
  tmpMatrix.compose(tmpPos.set(x, y, z), tmpQuat.setFromEuler(tmpEuler), ONE);
  return geo.applyMatrix4(tmpMatrix);
}

interface BatchOptions extends Placement {
  cast?: boolean;
  receive?: boolean;
  /** Keep the geometry's own 0..1 UVs (signs, decals) instead of metre-scaled ones. */
  keepUv?: boolean;
}

/** Local-to-world frame with a yaw, used to build fixtures in their own space. */
function yawFrame(x: number, y: number, z: number, yaw: number): THREE.Matrix4 {
  return new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z);
}

/** Groups geometry by ground cell so big maps can be frustum culled piecewise. */
function splitByCell(geos: THREE.BufferGeometry[], cell: number): THREE.BufferGeometry[][] {
  if (cell <= 0) return [geos];
  const cells = new Map<string, THREE.BufferGeometry[]>();
  for (const g of geos) {
    g.computeBoundingBox();
    const b = g.boundingBox;
    const key = b ? `${Math.floor((b.min.x + b.max.x) / 2 / cell)}:${Math.floor((b.min.z + b.max.z) / 2 / cell)}` : '';
    const list = cells.get(key);
    if (list) list.push(g);
    else cells.set(key, [g]);
  }
  return [...cells.values()];
}

/** Collects static geometry per material and emits one merged mesh for each. */
export class GeometryBatch {
  private frame: THREE.Matrix4 | null = null;
  private readonly groups = new Map<
    string,
    { mat: THREE.Material; cast: boolean; receive: boolean; geos: THREE.BufferGeometry[] }
  >();

  /** Runs `fn` with every added shape expressed in a yawed local frame. */
  at(x: number, y: number, z: number, yaw: number, fn: () => void): this {
    const previous = this.frame;
    this.frame = yawFrame(x, y, z, yaw);
    if (previous) this.frame.premultiply(previous);
    fn();
    this.frame = previous;
    return this;
  }

  add(mat: THREE.Material, geo: THREE.BufferGeometry, x = 0, y = 0, z = 0, o: BatchOptions = {}): this {
    place(geo, x, y, z, o);
    if (this.frame) geo.applyMatrix4(this.frame);
    if (!o.keepUv) applyWorldUv(geo);
    const cast = o.cast ?? true;
    const receive = o.receive ?? true;
    const key = `${mat.uuid}:${cast}:${receive}`;
    let g = this.groups.get(key);
    if (!g) {
      g = { mat, cast, receive, geos: [] };
      this.groups.set(key, g);
    }
    g.geos.push(normalizeForMerge(geo));
    return this;
  }

  box(mat: THREE.Material, x: number, y: number, z: number, sx: number, sy: number, sz: number, o?: BatchOptions): this {
    return this.add(mat, new THREE.BoxGeometry(sx, sy, sz), x, y, z, o);
  }

  cyl(mat: THREE.Material, x: number, y: number, z: number, rTop: number, rBot: number, h: number, seg = 12, o?: BatchOptions): this {
    return this.add(mat, new THREE.CylinderGeometry(rTop, rBot, h, seg), x, y, z, o);
  }

  /** Upward-facing rectangle on the ground plane. */
  ground(mat: THREE.Material, x0: number, x1: number, z0: number, z1: number, y: number): this {
    const geo = new THREE.PlaneGeometry(x1 - x0, z1 - z0);
    geo.rotateX(-Math.PI / 2);
    return this.add(mat, geo, (x0 + x1) / 2, y, (z0 + z1) / 2, { cast: false });
  }

  build(parent: THREE.Object3D, cell = 0): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    for (const g of this.groups.values()) {
      for (const geos of splitByCell(g.geos, cell)) {
        const merged = mergeGeometries(geos, false);
        geos.forEach((geo) => geo.dispose());
        const mesh = new THREE.Mesh(merged, g.mat);
        mesh.castShadow = g.cast;
        mesh.receiveShadow = g.receive;
        mesh.renderOrder = (g.mat.userData.renderOrder as number | undefined) ?? 0;
        parent.add(mesh);
        out.push(mesh);
      }
    }
    this.groups.clear();
    return out;
  }
}

/** Merges coloured primitives into a single vertex-coloured geometry (one draw call). */
export class PartBuilder {
  private readonly geos: THREE.BufferGeometry[] = [];
  private frame: THREE.Matrix4 | null = null;

  /** Runs `fn` with every added shape expressed in a yawed local frame. */
  at(x: number, y: number, z: number, yaw: number, fn: () => void): this {
    const previous = this.frame;
    this.frame = yawFrame(x, y, z, yaw);
    if (previous) this.frame.premultiply(previous);
    fn();
    this.frame = previous;
    return this;
  }

  get isEmpty(): boolean {
    return this.geos.length === 0;
  }

  add(geo: THREE.BufferGeometry, color: number, x = 0, y = 0, z = 0, p?: Placement): this {
    place(geo, x, y, z, p);
    if (this.frame) geo.applyMatrix4(this.frame);
    normalizeForMerge(geo);
    const c = new THREE.Color(color);
    const count = geo.getAttribute('position').count;
    const arr = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      arr[i * 3] = c.r;
      arr[i * 3 + 1] = c.g;
      arr[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    this.geos.push(geo);
    return this;
  }

  /** Repaints the shape added last, vertex by vertex. */
  shade(fn: (at: THREE.Vector3, color: THREE.Color) => void): this {
    const geo = this.geos[this.geos.length - 1];
    const pos = geo.getAttribute('position');
    const col = geo.getAttribute('color');
    const at = new THREE.Vector3();
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      c.setRGB(col.getX(i), col.getY(i), col.getZ(i), THREE.ColorManagement.workingColorSpace);
      fn(at.fromBufferAttribute(pos, i), c);
      col.setXYZ(i, c.r, c.g, c.b);
    }
    return this;
  }

  box(color: number, x: number, y: number, z: number, sx: number, sy: number, sz: number, p?: Placement): this {
    return this.add(new THREE.BoxGeometry(sx, sy, sz), color, x, y, z, p);
  }

  cyl(color: number, x: number, y: number, z: number, rTop: number, rBot: number, h: number, seg = 10, p?: Placement): this {
    return this.add(new THREE.CylinderGeometry(rTop, rBot, h, seg), color, x, y, z, p);
  }

  sphere(color: number, x: number, y: number, z: number, r: number, sx = 1, sy = 1, sz = 1, seg = 12): this {
    const geo = new THREE.SphereGeometry(r, seg, Math.max(6, Math.round(seg * 0.7)));
    geo.scale(sx, sy, sz);
    return this.add(geo, color, x, y, z);
  }

  capsule(color: number, x: number, y: number, z: number, r: number, len: number, p?: Placement): this {
    return this.add(new THREE.CapsuleGeometry(r, len, 6, 16), color, x, y, z, p);
  }

  build(): THREE.BufferGeometry {
    const merged = mergeGeometries(this.geos, false);
    this.geos.forEach((g) => g.dispose());
    this.geos.length = 0;
    return merged;
  }

  mesh(mat: THREE.Material, cast = true, receive = true): THREE.Mesh {
    const mesh = new THREE.Mesh(this.build(), mat);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    return mesh;
  }

  /** Emits one mesh per ground cell; empties the builder. */
  buildInto(parent: THREE.Object3D, mat: THREE.Material, cell = 0): void {
    for (const geos of splitByCell(this.geos, cell)) {
      if (geos.length === 0) continue;
      const mesh = new THREE.Mesh(mergeGeometries(geos, false), mat);
      geos.forEach((g) => g.dispose());
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
    }
    this.geos.length = 0;
  }
}

type Point = [x: number, y: number, z: number];

/** Dark gradient bands where walls and furniture meet the floor. One draw call per map. */
export class ContactShade {
  /** Distance and remaining strength of each row: a quick falloff with a long tail. */
  private static readonly ROWS: ReadonlyArray<[t: number, k: number]> = [[0, 1], [0.2, 0.64], [0.52, 0.24], [1, 0]];
  private readonly pos: number[] = [];
  private readonly rgba: number[] = [];
  private readonly index: number[] = [];

  /** Band from the dark edge a-b out to the clear edge a2-b2. `ka` and `kb` weigh the two ends. */
  band(a: Point, b: Point, a2: Point, b2: Point, strength: number, ka = 1, kb = 1): this {
    const first = this.pos.length / 3;
    for (const [t, k] of ContactShade.ROWS) {
      for (const [p, q, e] of [[a, a2, ka], [b, b2, kb]] as const) {
        this.pos.push(p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t);
        this.rgba.push(1, 1, 1, strength * k * e);
      }
    }
    for (let r = 0; r < ContactShade.ROWS.length - 1; r++) {
      const o = first + r * 2;
      this.index.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
    }
    return this;
  }

  /** Mitred band on the floor around a box footprint; `filled` darkens the footprint too, for things standing on legs. */
  ring(cx: number, cz: number, sx: number, sz: number, y: number, reach: number, strength: number, yaw = 0, filled = false): this {
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const corner = (kx: number, kz: number, grow: number): Point => {
      const x = kx * (sx / 2 + grow);
      const z = kz * (sz / 2 + grow);
      return [cx + x * cos + z * sin, y, cz - x * sin + z * cos];
    };
    const at = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (let i = 0; i < 4; i++) {
      const [a, b] = [at[i], at[(i + 1) % 4]];
      this.band(corner(a[0], a[1], 0), corner(b[0], b[1], 0), corner(a[0], a[1], reach), corner(b[0], b[1], reach), strength);
    }
    if (filled) {
      const o = this.pos.length / 3;
      for (const [x, z] of at) {
        this.pos.push(...corner(x, z, 0));
        this.rgba.push(1, 1, 1, strength);
      }
      this.index.push(o, o + 1, o + 2, o, o + 2, o + 3);
    }
    return this;
  }

  /** Round pool under a post or trunk of radius `r`. */
  disc(cx: number, cz: number, r: number, y: number, reach: number, strength: number): this {
    const n = 12;
    const at = (i: number, d: number): Point => [cx + Math.cos((i / n) * Math.PI * 2) * d, y, cz + Math.sin((i / n) * Math.PI * 2) * d];
    for (let i = 0; i < n; i++) this.band(at(i, r * 0.8), at(i + 1, r * 0.8), at(i, r + reach), at(i + 1, r + reach), strength);
    return this;
  }

  /** Bands climbing the four faces of a box, starting at height `y`. */
  skirt(cx: number, cz: number, sx: number, sz: number, y: number, height: number, strength: number): this {
    const e = 0.004;
    const [x0, x1, z0, z1] = [cx - sx / 2 - e, cx + sx / 2 + e, cz - sz / 2 - e, cz + sz / 2 + e];
    const c = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
    for (let i = 0; i < 4; i++) {
      const [ax, az] = c[i];
      const [bx, bz] = c[(i + 1) % 4];
      this.band([ax, y, az], [bx, y, bz], [ax, y + height, az], [bx, y + height, bz], strength);
    }
    return this;
  }

  build(parent: THREE.Object3D, lib: MaterialLibrary): void {
    if (this.index.length === 0) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.rgba, 4));
    geo.setIndex(this.index);
    const mat = lib.contactBand();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = mat.userData.renderOrder as number;
    parent.add(mesh);
    this.pos.length = this.rgba.length = this.index.length = 0;
  }
}

/* ------------------------------------------------------------------ */
/* Weapon models (hands, first-person view and the safehouse rack)      */
/* ------------------------------------------------------------------ */

/** Picatinny rail: a flat bed with evenly cut teeth, running along Z on top (or below, with `up` = -1). */
function rail(pb: PartBuilder, y: number, z0: number, z1: number, width = 0.021, up = 1): void {
  const pitch = 0.0125;
  pb.box(0x191c20, 0, y, (z0 + z1) / 2, width * 0.78, 0.006, Math.abs(z1 - z0));
  for (let z = Math.min(z0, z1) + pitch / 2; z < Math.max(z0, z1); z += pitch) pb.box(0x22262b, 0, y + up * 0.0045, z, width, 0.0045, pitch * 0.56);
}

/** Two-chamber muzzle brake ending at `z`, with dark ports cut through both sides. */
function muzzleBrake(pb: PartBuilder, y: number, z: number, r: number): void {
  const rx = Math.PI / 2;
  pb.cyl(0x2b2f34, 0, y, z + 0.03, r, r, 0.06, 18, { rx });
  for (let i = 0; i < 3; i++) {
    pb.box(0x060708, 0, y, z + 0.013 + i * 0.016, r * 2.03, r * 0.95, 0.0085);
    pb.cyl(0x3a3f46, 0, y, z + 0.005 + i * 0.016, r * 1.07, r * 1.07, 0.003, 18, { rx });
  }
  pb.cyl(0x050606, 0, y, z - 0.0004, r * 0.55, r * 0.55, 0.002, 14, { rx });
}

/** Gun models point along -Z with the grip near the origin. */
export function buildPistol(): THREE.BufferGeometry {
  const pb = new PartBuilder();
  pb.box(0x2b2f35, 0, 0.055, -0.07, 0.034, 0.042, 0.215);
  pb.box(0x15181c, 0, 0.022, -0.055, 0.03, 0.026, 0.17);
  pb.box(0x4b3224, 0, -0.045, 0.012, 0.034, 0.125, 0.052, { rx: -0.2 });
  pb.box(0x15181c, 0, -0.012, -0.05, 0.012, 0.01, 0.055);
  pb.cyl(0x0c0d0f, 0, 0.056, -0.182, 0.012, 0.012, 0.02, 10, { rx: Math.PI / 2 });
  pb.box(0xf2f2f2, 0, 0.081, -0.168, 0.007, 0.012, 0.01);
  for (const s of [-1, 1]) pb.box(0x15181c, s * 0.011, 0.081, 0.028, 0.008, 0.012, 0.012);
  for (let i = 0; i < 4; i++) pb.box(0x191c20, 0, 0.055, 0.005 + i * 0.009, 0.0355, 0.036, 0.003);
  // Front serrations, ejection port with the barrel hood showing, slide stop, magazine release
  for (let i = 0; i < 4; i++) pb.box(0x191c20, 0, 0.055, -0.158 + i * 0.008, 0.0353, 0.034, 0.0028);
  pb.box(0x8d949c, 0.0135, 0.068, -0.072, 0.008, 0.0185, 0.042);
  pb.box(0x0c0d0f, 0.0165, 0.056, -0.072, 0.0018, 0.004, 0.044);
  pb.box(0x0d0f11, -0.0165, 0.031, -0.022, 0.004, 0.006, 0.03);
  pb.cyl(0x0d0f11, -0.018, 0.008, -0.012, 0.0045, 0.0045, 0.005, 12, { rz: Math.PI / 2 });
  // Accessory rail, trigger and guard, hammer
  rail(pb, 0.0085, -0.138, -0.092, 0.024, -1);
  pb.box(0x2a2d31, 0, 0.0, -0.043, 0.006, 0.022, 0.006, { rx: 0.3 });
  pb.box(0x15181c, 0, 0.004, -0.0795, 0.011, 0.03, 0.005);
  pb.box(0x0d0f11, 0, 0.06, 0.041, 0.009, 0.02, 0.01, { rx: 0.35 });
  // Chequered grip panels and the magazine's floor plate
  for (const s of [-1, 1]) for (let i = 0; i < 7; i++) pb.box(0x38241a, s * 0.0172, -0.012 - i * 0.011, 0.0055 + i * 0.0022, 0.0018, 0.0045, 0.038, { rx: -0.2 });
  pb.box(0x101215, 0, -0.109, 0.026, 0.036, 0.009, 0.058, { rx: -0.2 });
  pb.cyl(0x050606, 0, 0.056, -0.1925, 0.0075, 0.0075, 0.002, 14, { rx: Math.PI / 2 });
  for (const s of [-1, 1]) pb.sphere(0xe8f5df, s * 0.011, 0.082, 0.0345, 0.0019);
  return pb.build();
}

export function buildSmg(): THREE.BufferGeometry {
  const pb = new PartBuilder();
  pb.box(0x2a2e34, 0, 0.06, -0.09, 0.05, 0.075, 0.33);
  pb.box(0x181b1f, 0, 0.055, -0.3, 0.042, 0.052, 0.13);
  pb.cyl(0x0f1113, 0, 0.062, -0.405, 0.013, 0.013, 0.1, 10, { rx: Math.PI / 2 });
  muzzleBrake(pb, 0.062, -0.4675, 0.0185);
  pb.box(0x1b1e22, 0, -0.045, 0.012, 0.036, 0.13, 0.05, { rx: -0.2 });
  pb.box(0x111316, 0, -0.085, -0.13, 0.03, 0.22, 0.048, { rx: 0.12 });
  pb.box(0x1b1e22, 0, -0.01, -0.29, 0.03, 0.08, 0.034);
  rail(pb, 0.1, -0.22, 0.02);
  // Vented shroud, ejection port, charging handle and fire selector
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) pb.box(0x08090a, s * 0.0212, 0.058, -0.253 - i * 0.028, 0.0015, 0.021, 0.013);
  pb.box(0x7d848c, 0.0252, 0.072, -0.1, 0.002, 0.021, 0.062);
  pb.cyl(0x3a3f46, -0.034, 0.083, -0.19, 0.0055, 0.0055, 0.022, 12, { rz: Math.PI / 2 });
  pb.box(0xb8322a, -0.0256, 0.036, 0.022, 0.0025, 0.006, 0.006);
  pb.box(0x3a3f46, -0.0265, 0.036, 0.012, 0.004, 0.006, 0.018);
  // Magazine ribs, trigger, folding-stock hinge
  for (let i = 0; i < 6; i++) pb.box(0x1d2024, 0, -0.05 - i * 0.022, -0.1265 - i * 0.0027, 0.0315, 0.005, 0.0495, { rx: 0.12 });
  pb.box(0x2a2d31, 0, 0.006, -0.045, 0.006, 0.026, 0.006, { rx: 0.3 });
  pb.box(0x15181c, 0, -0.012, -0.05, 0.012, 0.006, 0.07);
  pb.cyl(0x34383f, 0, 0.05, 0.072, 0.017, 0.017, 0.032, 14);
  // Open reflex sight so the ADS view stays clear
  for (const s of [-1, 1]) pb.box(0x15181c, s * 0.021, 0.134, -0.12, 0.004, 0.042, 0.018);
  pb.box(0x15181c, 0, 0.156, -0.12, 0.046, 0.004, 0.018);
  pb.box(0x15181c, 0, 0.114, -0.12, 0.046, 0.005, 0.03);
  pb.box(0xff4a30, 0, 0.136, -0.121, 0.0022, 0.0022, 0.001);
  pb.box(0x24282d, 0, 0.05, 0.15, 0.026, 0.026, 0.2);
  pb.box(0x181b1f, 0, 0.015, 0.25, 0.03, 0.13, 0.024);
  return pb.build();
}

/** Pump-action: long tube magazine under the barrel, walnut furniture. */
export function buildShotgun(): THREE.BufferGeometry {
  const pb = new PartBuilder();
  const rx = Math.PI / 2;
  pb.box(0x26292e, 0, 0.055, -0.08, 0.046, 0.074, 0.25);
  pb.box(0x4a4f57, 0.0235, 0.066, -0.1, 0.002, 0.028, 0.085);
  pb.cyl(0x1c1f23, 0, 0.07, -0.48, 0.0145, 0.0145, 0.58, 12, { rx });
  pb.cyl(0x24272c, 0, 0.034, -0.41, 0.0165, 0.0165, 0.44, 12, { rx });
  pb.cyl(0x0a0b0c, 0, 0.07, -0.771, 0.011, 0.011, 0.004, 10, { rx });
  pb.box(0x1a1d21, 0, 0.05, -0.62, 0.02, 0.06, 0.018);
  // Ribbed pump
  pb.cyl(0x6d4326, 0, 0.034, -0.36, 0.028, 0.028, 0.17, 12, { rx });
  for (let i = 0; i < 6; i++) pb.cyl(0x4b2c17, 0, 0.034, -0.295 - i * 0.026, 0.0292, 0.0292, 0.007, 12, { rx });
  pb.sphere(0xf2d06a, 0, 0.09, -0.755, 0.0055);
  pb.box(0x1a1d21, 0, 0.096, -0.02, 0.012, 0.012, 0.05);
  pb.box(0x15181c, 0, -0.006, -0.045, 0.012, 0.01, 0.08);
  pb.box(0x6d4326, 0, -0.03, 0.03, 0.036, 0.105, 0.052, { rx: -0.42 });
  pb.box(0x744829, 0, 0.018, 0.17, 0.036, 0.072, 0.25, { rx: 0.2 });
  pb.box(0x17191c, 0, -0.012, 0.3, 0.038, 0.115, 0.022, { rx: 0.1 });
  // Ventilated rib with its posts, barrel clamp, crowned muzzle
  pb.box(0x202327, 0, 0.0895, -0.47, 0.0075, 0.003, 0.55);
  for (let i = 0; i < 11; i++) pb.box(0x15181c, 0, 0.0862, -0.22 - i * 0.05, 0.006, 0.005, 0.008);
  for (const s of [-1, 1]) pb.cyl(0x5a6068, s * 0.0115, 0.052, -0.62, 0.0035, 0.0035, 0.02, 10, { rx });
  pb.cyl(0x30343a, 0, 0.07, -0.762, 0.0162, 0.0162, 0.014, 18, { rx });
  // Side saddle with spare shells, trigger, checkered wrist, sling stud
  pb.box(0x14161a, -0.0245, 0.06, -0.09, 0.004, 0.044, 0.125);
  for (let i = 0; i < 5; i++) {
    pb.cyl(0xb3262c, -0.0335, 0.066, -0.14 + i * 0.025, 0.0098, 0.0098, 0.046, 14);
    pb.cyl(0xc79a45, -0.0335, 0.038, -0.14 + i * 0.025, 0.0104, 0.0104, 0.012, 14);
  }
  pb.box(0x2a2d31, 0, 0.012, -0.045, 0.006, 0.026, 0.006, { rx: 0.3 });
  for (const s of [-1, 1]) for (let i = 0; i < 6; i++) pb.box(0x4b2c17, s * 0.0184, 0.0 - i * 0.012, 0.018 + i * 0.0054, 0.0016, 0.004, 0.036, { rx: -0.42 });
  pb.cyl(0x5a6068, 0, -0.03, 0.262, 0.004, 0.004, 0.014, 10);
  return pb.build();
}

/** Carbine with a railed handguard, curved magazine and an open holographic sight. */
export function buildRifle(): THREE.BufferGeometry {
  const pb = new PartBuilder();
  const rx = Math.PI / 2;
  pb.box(0x2a2e33, 0, 0.062, -0.09, 0.046, 0.062, 0.27);
  pb.box(0x202327, 0, 0.022, -0.06, 0.04, 0.036, 0.19);
  pb.box(0x34383f, 0, 0.062, -0.35, 0.05, 0.056, 0.27);
  for (let i = 0; i < 6; i++) for (const s of [-1, 1]) pb.box(0x111316, s * 0.0255, 0.062, -0.25 - i * 0.04, 0.002, 0.024, 0.022);
  pb.cyl(0x15171a, 0, 0.062, -0.56, 0.0105, 0.0105, 0.17, 10, { rx });
  muzzleBrake(pb, 0.062, -0.6825, 0.016);
  rail(pb, 0.097, -0.46, 0.04);
  rail(pb, 0.0315, -0.475, -0.39, 0.021, -1);
  // Magazine in two raked segments reads as a curve
  pb.box(0x17191d, 0, -0.045, -0.135, 0.027, 0.12, 0.062, { rx: 0.12 });
  pb.box(0x17191d, 0, -0.135, -0.158, 0.027, 0.095, 0.06, { rx: 0.34 });
  pb.box(0x1b1e22, 0, -0.045, 0.018, 0.034, 0.12, 0.046, { rx: -0.3 });
  pb.box(0x15181c, 0, -0.005, -0.045, 0.011, 0.01, 0.07);
  pb.box(0x1b1e22, 0, 0.0, -0.36, 0.028, 0.075, 0.03, { rx: 0.1 });
  // Buffer tube and stock
  pb.cyl(0x1f2226, 0, 0.055, 0.12, 0.016, 0.016, 0.16, 10, { rx });
  pb.box(0x26292e, 0, 0.032, 0.21, 0.034, 0.075, 0.12);
  pb.box(0x15171a, 0, 0.012, 0.277, 0.036, 0.13, 0.016);
  // Holo sight: thin hood, clear window, a red dot
  pb.box(0x15181c, 0, 0.11, -0.1, 0.044, 0.014, 0.07);
  for (const s of [-1, 1]) pb.box(0x15181c, s * 0.0215, 0.137, -0.115, 0.0035, 0.046, 0.03);
  pb.box(0x15181c, 0, 0.1605, -0.115, 0.0465, 0.0035, 0.03);
  pb.box(0xff4a30, 0, 0.138, -0.116, 0.0022, 0.0022, 0.001);
  // Front post on the gas block
  pb.box(0x15181c, 0, 0.09, -0.475, 0.014, 0.03, 0.014);
  // Ejection port and its open dust cover, brass deflector, forward assist, charging handle, selector
  pb.box(0x868d95, 0.0232, 0.07, -0.085, 0.002, 0.021, 0.066);
  pb.box(0x202327, 0.0275, 0.055, -0.085, 0.009, 0.002, 0.066, { rz: -0.35 });
  pb.box(0x2f3339, 0.027, 0.071, -0.043, 0.009, 0.022, 0.013, { ry: 0.5 });
  pb.cyl(0x3a3f46, 0.029, 0.074, -0.018, 0.0068, 0.0068, 0.018, 14, { rx: Math.PI / 2, rz: 0.35 });
  pb.box(0x15181c, 0, 0.089, 0.045, 0.05, 0.008, 0.014);
  pb.cyl(0x3a3f46, -0.0215, 0.022, -0.012, 0.006, 0.006, 0.005, 12, { rz: Math.PI / 2 });
  pb.box(0x3a3f46, -0.024, 0.022, -0.021, 0.004, 0.005, 0.02);
  pb.box(0x2a2d31, 0, 0.008, -0.045, 0.006, 0.024, 0.006, { rx: 0.3 });
  // Magazine ribs, castle nut, stock vents, take-down pins
  for (let i = 0; i < 4; i++) pb.box(0x202327, 0, -0.03 - i * 0.02, -0.1335 - i * 0.0024, 0.0285, 0.0045, 0.0635, { rx: 0.12 });
  for (let i = 0; i < 3; i++) pb.box(0x202327, 0, -0.115 - i * 0.019, -0.151 - i * 0.0065, 0.0285, 0.0045, 0.0615, { rx: 0.34 });
  pb.cyl(0x34383f, 0, 0.055, 0.052, 0.0195, 0.0195, 0.01, 8, { rx });
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) pb.box(0x0b0c0e, s * 0.0173, 0.036, 0.178 + i * 0.028, 0.001, 0.03, 0.013);
    for (const z of [-0.135, 0.02]) pb.cyl(0x4a4f57, s * 0.0205, 0.034, z, 0.0036, 0.0036, 0.003, 10, { rz: Math.PI / 2 });
  }
  return pb.build();
}

/** Threaded can, modelled along -Z with its rear face at the origin. */
export const SUPPRESSOR_LENGTH = 0.17;
export function buildSuppressor(): THREE.BufferGeometry {
  const pb = new PartBuilder();
  const rx = Math.PI / 2;
  pb.cyl(0x1a1c20, 0, 0, -SUPPRESSOR_LENGTH / 2, 0.021, 0.021, SUPPRESSOR_LENGTH, 16, { rx });
  for (let i = 0; i < 5; i++) pb.cyl(0x34383f, 0, 0, -0.035 - i * 0.025, 0.0225, 0.0225, 0.007, 16, { rx });
  pb.cyl(0x4a4f57, 0, 0, -0.006, 0.0165, 0.0165, 0.016, 12, { rx });
  pb.cyl(0x060708, 0, 0, -SUPPRESSOR_LENGTH - 0.001, 0.009, 0.009, 0.006, 10, { rx });
  return pb.build();
}
