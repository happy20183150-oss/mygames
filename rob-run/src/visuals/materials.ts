import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { EUROPEAN_ROULETTE_WHEEL, SLOT_DRUM_STOPS, SLOT_SYMBOLS, type PlayingCard, type RouletteBetType } from '../types/contracts';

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

function dataTexture(data: Uint8Array<ArrayBuffer>, s: number): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, s, s, THREE.RGBAFormat);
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
  const half = s / 2;
  const rough = new Uint8Array(half * half * 4).fill(255);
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
      if (!(x & 1) && !(y & 1)) {
        const r = (half - 1 - (y >> 1)) * half * 4 + (x >> 1) * 4;
        rough[r + 1] = clamp01(data[o + 1] / 255 + f * gr + c * cr) * 255;
      }
    }
    a.putImageData(albedo, 0, 0);
    mean = Math.pow(sum / height.length / 255, 2.2);
  }
  const map = new THREE.CanvasTexture(canvases[0]);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = ANISOTROPY;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  const normalMap = dataTexture(sobelNormals(height, s, recipe.relief), s);
  const roughnessMap = dataTexture(rough, half);
  for (const tex of [map, normalMap, roughnessMap]) tex.repeat.set(1 / recipe.tile, 1 / recipe.tile);
  return { map, normalMap, roughnessMap, mean };
}

/** Slow tone drift over many metres, plus optional damp sheen in the dark patches. */
function addMacro(mat: THREE.MeshStandardMaterial, strength: number, mean: number, wet: boolean): void {
  const key = `macro:${strength}:${mean.toFixed(3)}:${wet}`;
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_fragment>', /* glsl */ `#include <map_fragment>
        float macroTone = dot(texture2D(map, vMapUv * 0.171 + vec2(0.31, 0.57), 3.0).rgb, vec3(0.3333)) / ${mean.toFixed(4)};
        macroTone = mix(macroTone, dot(texture2D(map, vMapUv.yx * 0.053 + 0.13, 3.0).rgb, vec3(0.3333)) / ${mean.toFixed(4)}, 0.5);
        diffuseColor.rgb *= mix(1.0, clamp(macroTone, 0.6, 1.4), ${strength.toFixed(3)});`)
      .replace('#include <roughnessmap_fragment>', wet ? /* glsl */ `#include <roughnessmap_fragment>
        float damp = smoothstep(0.98, 0.84, macroTone);
        roughnessFactor *= 1.0 - 0.42 * damp;
        diffuseColor.rgb *= 1.0 - 0.16 * damp;` : '#include <roughnessmap_fragment>');
  };
  mat.customProgramCacheKey = () => key;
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
/* Shared cache                                                        */
/* ------------------------------------------------------------------ */

type GlowMaterial = THREE.MeshStandardMaterial | THREE.MeshBasicMaterial | THREE.PointsMaterial;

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

  /** Tiled PBR surface; geometry must carry metre-scaled UVs (see `applyWorldUv`). */
  surface(kind: SurfaceKind, color = 0xffffff, roughness = 0.92, metalness = 0): THREE.MeshStandardMaterial {
    return this.material(`surface:${kind}:${color}:${roughness}:${metalness}`, () => {
      const { map, normalMap, roughnessMap, mean } = this.surfaceSet(kind);
      const mat = new THREE.MeshStandardMaterial({ map, normalMap, roughnessMap, color, roughness, metalness });
      const { macro, damp: wet } = TILES[kind];
      if (macro) addMacro(mat, macro, mean, wet ?? false);
      return mat;
    });
  }

  /** Copy of a ground material pulled toward the viewer so stacked paving never z-fights. */
  overlay(base: THREE.MeshStandardMaterial, level = 1): THREE.MeshStandardMaterial {
    return this.material(`overlay:${base.uuid}:${level}`, () => {
      const m = base.clone();
      // `clone` leaves shader patches behind
      m.onBeforeCompile = base.onBeforeCompile;
      m.customProgramCacheKey = base.customProgramCacheKey;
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
    return this.material(
      `painted:${roughness}:${metalness}`,
      () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness, metalness })
    );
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
    return this.material(
      `carpaint:${roughness}:${metalness}`,
      () =>
        new THREE.MeshPhysicalMaterial({
          vertexColors: true,
          roughness,
          metalness,
          clearcoat: 1,
          clearcoatRoughness: 0.08,
          envMap: this.environment,
          envMapIntensity: 0.95
        })
    );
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
      const mat = this.carPaint(0.28, 0.35).clone();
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
    return this.add(new THREE.CapsuleGeometry(r, len, 4, 10), color, x, y, z, p);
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

/* ------------------------------------------------------------------ */
/* Weapon models (hands, first-person view and the safehouse rack)      */
/* ------------------------------------------------------------------ */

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
  return pb.build();
}

export function buildSmg(): THREE.BufferGeometry {
  const pb = new PartBuilder();
  pb.box(0x2a2e34, 0, 0.06, -0.09, 0.05, 0.075, 0.33);
  pb.box(0x181b1f, 0, 0.055, -0.3, 0.042, 0.052, 0.13);
  pb.cyl(0x0f1113, 0, 0.062, -0.405, 0.013, 0.013, 0.1, 10, { rx: Math.PI / 2 });
  pb.cyl(0x26292e, 0, 0.062, -0.44, 0.019, 0.019, 0.045, 10, { rx: Math.PI / 2 });
  pb.box(0x1b1e22, 0, -0.045, 0.012, 0.036, 0.13, 0.05, { rx: -0.2 });
  pb.box(0x111316, 0, -0.085, -0.13, 0.03, 0.22, 0.048, { rx: 0.12 });
  pb.box(0x1b1e22, 0, -0.01, -0.29, 0.03, 0.08, 0.034);
  pb.box(0x22262b, 0, 0.102, -0.1, 0.02, 0.01, 0.24);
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
  pb.cyl(0x24272b, 0, 0.062, -0.655, 0.0165, 0.0165, 0.055, 10, { rx });
  pb.box(0x1b1e22, 0, 0.099, -0.2, 0.02, 0.01, 0.52);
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
