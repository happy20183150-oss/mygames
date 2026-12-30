import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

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
/* Shared cache                                                        */
/* ------------------------------------------------------------------ */

/** Owns every texture and shared material; `dispose()` releases them all. */
export class MaterialLibrary {
  private readonly textures = new Map<string, THREE.Texture>();
  private readonly materials = new Map<string, THREE.Material>();
  private readonly surfaces = new Map<SurfaceKind, SurfaceSet>();
  /** Prefiltered sky; set before building the world so shiny materials can weight it individually. */
  environment: THREE.Texture | null = null;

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
      () => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: intensity, roughness: 0.5 })
    );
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
      return new THREE.MeshStandardMaterial({
        map,
        emissiveMap: map,
        emissive: 0xffffff,
        emissiveIntensity: style.glow ? strength * 0.78 : strength * 0.8,
        roughness: 0.42
      });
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
