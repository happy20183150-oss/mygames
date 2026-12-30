import { getThemeSpec, type ThemeId } from '../shared';
import {
  TAU,
  circle,
  cloudPath,
  ellipse,
  hash,
  heartPath,
  sparklePath,
  starPath,
  withAlpha,
  type Ctx,
} from './draw-utils';

/**
 * A theme world is split into a static layer (gradients, patterns — painted once into an
 * offscreen canvas) and a light animated layer painted every frame.
 */
export function drawThemeStatic(ctx: Ctx, themeId: ThemeId, w: number, h: number): void {
  const spec = getThemeSpec(themeId);
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, spec.bgGradient[0]);
  g.addColorStop(0.55, spec.bgGradient[1]);
  g.addColorStop(1, spec.bgGradient[2]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  const u = Math.max(w, h * 0.5) / 400;

  switch (themeId) {
    case 'strawberry_milk': {
      const step = 46 * u;
      let row = 0;
      for (let y = 0; y < h + step; y += step * 0.6, row++) {
        for (let x = row % 2 === 0 ? 0 : step / 2; x < w + step; x += step) {
          ctx.fillStyle = (row + Math.round(x / step)) % 3 === 0 ? 'rgba(255,150,188,.24)' : 'rgba(255,255,255,.62)';
          circle(ctx, x, y, 5 * u);
          ctx.fill();
        }
      }
      // Milk pooling along the bottom
      ctx.fillStyle = 'rgba(255,255,255,.55)';
      wave(ctx, w, h, h - 74 * u, 10 * u, 90 * u, 0);
      ctx.fillStyle = 'rgba(255,255,255,.75)';
      wave(ctx, w, h, h - 46 * u, 8 * u, 70 * u, 1.4);
      break;
    }
    case 'dreamy_starlight': {
      const glow = ctx.createRadialGradient(w * 0.82, h * 0.12, 4 * u, w * 0.82, h * 0.12, 150 * u);
      glow.addColorStop(0, 'rgba(255,240,196,.55)');
      glow.addColorStop(1, 'rgba(255,220,250,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);
      // Crescent moon
      ctx.save();
      ctx.translate(w * 0.82, h * 0.12);
      ctx.beginPath();
      ctx.arc(0, 0, 30 * u, 0.5, 4.9);
      ctx.bezierCurveTo(-16 * u, -16 * u, -10 * u, 16 * u, 26 * u, 14 * u);
      ctx.closePath();
      ctx.fillStyle = '#FFF0B8';
      ctx.fill();
      ctx.restore();
      for (let i = 0; i < 90; i++) {
        ctx.fillStyle = `rgba(255,250,255,${0.25 + hash(i) * 0.5})`;
        circle(ctx, hash(i + 9) * w, hash(i + 40) * h * 0.95, (0.5 + hash(i + 80)) * u);
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(255,190,232,.28)';
      cloudBank(ctx, w, h, h - 78 * u, 40 * u, 3);
      ctx.fillStyle = 'rgba(214,184,255,.45)';
      cloudBank(ctx, w, h, h - 40 * u, 34 * u, 17);
      break;
    }
    case 'matcha_cafe': {
      // Café gingham cloth
      const s = 34 * u;
      ctx.fillStyle = 'rgba(255,255,255,.26)';
      for (let x = 0; x < w; x += s * 2) ctx.fillRect(x, 0, s, h);
      for (let y = 0; y < h; y += s * 2) ctx.fillRect(0, y, w, s);
      ctx.fillStyle = 'rgba(151,192,118,.34)';
      wave(ctx, w, h, h - 62 * u, 12 * u, 120 * u, 0.6);
      ctx.fillStyle = 'rgba(255,252,238,.8)';
      wave(ctx, w, h, h - 34 * u, 7 * u, 76 * u, 2);
      break;
    }
    case 'soda_beach': {
      const sun = ctx.createRadialGradient(w * 0.18, h * 0.08, 4 * u, w * 0.18, h * 0.08, 190 * u);
      sun.addColorStop(0, 'rgba(255,250,214,.95)');
      sun.addColorStop(0.18, 'rgba(255,248,206,.6)');
      sun.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = sun;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(255,241,200,.95)';
      wave(ctx, w, h, h - 52 * u, 6 * u, 170 * u, 0);
      for (let i = 0; i < 26; i++) {
        ctx.fillStyle = 'rgba(232,190,130,.45)';
        circle(ctx, hash(i) * w, h - hash(i + 5) * 40 * u, 1.4 * u);
        ctx.fill();
      }
      break;
    }
  }
}

export function drawThemeAnimated(ctx: Ctx, themeId: ThemeId, w: number, h: number, t: number): void {
  const u = Math.max(w, h * 0.5) / 400;
  switch (themeId) {
    case 'strawberry_milk':
      clouds(ctx, w, h, t, u, 'rgba(255,255,255,.62)', 3);
      for (let i = 0; i < 9; i++) {
        const [x, y] = rising(i, w, h, t, 13 * u);
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(Math.sin(t * 0.7 + i) * 0.4);
        if (i % 3 === 0) strawberry(ctx, 11 * u);
        else {
          heartPath(ctx, 0, 0, (5 + hash(i) * 5) * u);
          ctx.fillStyle = i % 2 === 0 ? 'rgba(255,133,176,.42)' : 'rgba(255,255,255,.85)';
          ctx.fill();
        }
        ctx.restore();
      }
      break;
    case 'dreamy_starlight': {
      for (let i = 0; i < 22; i++) {
        const tw = 0.5 + 0.5 * Math.sin(t * (1.2 + hash(i)) + i * 2.1);
        const x = hash(i + 3) * w;
        const y = hash(i + 57) * h * 0.85;
        ctx.globalAlpha = 0.25 + tw * 0.75;
        ctx.fillStyle = ['#FFF6C8', '#FFD0F0', '#CFE4FF'][i % 3] as string;
        if (i % 4 === 0) starPath(ctx, x, y, (4 + tw * 2.5) * u, 0.55, t * 0.2 + i);
        else sparklePath(ctx, x, y, (3 + tw * 5) * u);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      const k = (t / 6.5) % 1;
      if (k < 0.16) {
        const p = k / 0.16;
        const n = Math.floor(t / 6.5);
        const x = (0.1 + hash(n) * 0.5 + p * 0.5) * w;
        const y = (0.04 + hash(n + 1) * 0.2 + p * 0.16) * h;
        const tail = ctx.createLinearGradient(x, y, x - 90 * u, y - 40 * u);
        tail.addColorStop(0, `rgba(255,255,255,${Math.sin(p * Math.PI)})`);
        tail.addColorStop(1, 'rgba(255,200,240,0)');
        ctx.strokeStyle = tail;
        ctx.lineWidth = 2.4 * u;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x - 90 * u, y - 40 * u);
        ctx.stroke();
      }
      clouds(ctx, w, h, t, u, 'rgba(226,198,255,.24)', 3);
      break;
    }
    case 'matcha_cafe':
      clouds(ctx, w, h, t, u, 'rgba(255,255,255,.55)', 2);
      for (let i = 0; i < 12; i++) {
        const k = (t * (0.028 + hash(i) * 0.02) + hash(i + 11)) % 1;
        const x = hash(i + 31) * w + Math.sin(t * 0.8 + i * 2) * 22 * u;
        ctx.save();
        ctx.translate(x, k * (h + 40 * u) - 20 * u);
        ctx.rotate(Math.sin(t * 0.9 + i) * 1.1 + i);
        if (i % 4 === 0) blossom(ctx, 7 * u);
        else leaf(ctx, (9 + hash(i) * 5) * u, i % 2 === 0 ? '#9CCB74' : '#7FB865');
        ctx.restore();
      }
      break;
    case 'soda_beach':
      clouds(ctx, w, h, t, u, 'rgba(255,255,255,.8)', 3);
      ctx.fillStyle = 'rgba(120,212,245,.4)';
      wave(ctx, w, h - 44 * u, h - (92 + Math.sin(t * 0.8) * 5) * u, 7 * u, 90 * u, t * 0.7);
      ctx.fillStyle = 'rgba(190,240,255,.6)';
      wave(ctx, w, h - 40 * u, h - (72 + Math.sin(t * 0.8 + 1) * 6) * u, 6 * u, 70 * u, -t * 0.9);
      for (let i = 0; i < 18; i++) {
        const [x, y] = rising(i, w, h, t, 24 * u);
        bubble(ctx, x, y, (3 + hash(i) * 7) * u);
      }
      break;
  }
}

/** Quiet pattern printed on the back glass of the jar (arena coordinates, already clipped). */
export function drawJarAmbient(ctx: Ctx, themeId: ThemeId, w: number, h: number, t: number): void {
  switch (themeId) {
    case 'strawberry_milk':
      ctx.fillStyle = 'rgba(255,170,202,.17)';
      for (let r = 0; r < 9; r++) {
        for (let c = 0; c < 7; c++) {
          const x = 30 + c * 52 + (r % 2) * 26;
          const y = 104 + r * 46;
          if ((r + c) % 2 === 0) circle(ctx, x, y, 5);
          else heartPath(ctx, x, y, 5);
          ctx.fill();
        }
      }
      break;
    case 'dreamy_starlight':
      for (let i = 0; i < 34; i++) {
        const tw = 0.5 + 0.5 * Math.sin(t * 1.6 + i * 1.9);
        ctx.fillStyle = `rgba(255,236,255,${0.1 + tw * 0.32})`;
        sparklePath(ctx, 14 + hash(i + 7) * (w - 28), 76 + hash(i + 21) * (h - 100), 2 + hash(i) * 4);
        ctx.fill();
      }
      break;
    case 'matcha_cafe':
      for (let i = 0; i < 20; i++) {
        ctx.save();
        ctx.globalAlpha = 0.2;
        ctx.translate(30 + (i % 5) * 76 + (Math.floor(i / 5) % 2) * 26, 116 + Math.floor(i / 5) * 100);
        ctx.rotate(i * 1.3 + Math.sin(t * 0.6 + i) * 0.15);
        leaf(ctx, 12, '#8FC26B');
        ctx.restore();
      }
      break;
    case 'soda_beach':
      for (let i = 0; i < 16; i++) {
        const k = (t * (0.05 + hash(i) * 0.05) + hash(i + 4)) % 1;
        ctx.globalAlpha = 0.6 * Math.sin(k * Math.PI);
        bubble(ctx, 20 + hash(i + 12) * (w - 40) + Math.sin(t + i) * 5, h - 14 - k * (h - 90), 3 + hash(i) * 6);
      }
      ctx.globalAlpha = 1;
      break;
  }
}

/** Small self-contained theme preview used for swatches in the dress-up modal. */
export function drawThemePreview(ctx: Ctx, themeId: ThemeId, w: number, h: number, t: number): void {
  drawThemeStatic(ctx, themeId, w, h);
  drawThemeAnimated(ctx, themeId, w, h, t);
  ctx.fillStyle = withAlpha(getThemeSpec(themeId).jarBorder, 0.35);
  ctx.fillRect(0, h - 3, w, 3);
}

// --- little motifs --------------------------------------------------------

function rising(i: number, w: number, h: number, t: number, speed: number): [number, number] {
  const k = ((t * speed * (0.6 + hash(i))) / h + hash(i + 13)) % 1;
  return [hash(i + 71) * w + Math.sin(t * 0.8 + i * 1.7) * 12, h + 20 - k * (h + 40)];
}

function clouds(ctx: Ctx, w: number, h: number, t: number, u: number, fill: string, n: number): void {
  ctx.fillStyle = fill;
  for (let i = 0; i < n; i++) {
    const cw = (90 + hash(i + 2) * 60) * u;
    const span = w + cw * 2;
    const x = ((hash(i + 8) * span + t * (5 + i * 2) * u) % span) - cw;
    cloudPath(ctx, x, h * (0.08 + i * 0.17 + hash(i) * 0.05), cw);
    ctx.fill();
  }
}

function wave(ctx: Ctx, w: number, bottom: number, y: number, amp: number, len: number, phase: number): void {
  ctx.beginPath();
  ctx.moveTo(0, bottom);
  for (let x = 0; x <= w + 8; x += 8) ctx.lineTo(x, y + Math.sin((x / len) * TAU + phase) * amp);
  ctx.lineTo(w, bottom);
  ctx.closePath();
  ctx.fill();
}

function cloudBank(ctx: Ctx, w: number, h: number, y: number, r: number, seed: number): void {
  // One path, so translucent puffs do not darken where they overlap
  ctx.beginPath();
  for (let x = -r, i = 0; x < w + r; x += r * 0.9, i++) {
    const rr = r * (0.75 + hash(i + seed) * 0.6);
    ctx.moveTo(x + rr, y + r * 0.5);
    ctx.arc(x, y + r * 0.5, rr, 0, TAU);
  }
  ctx.rect(0, y + r * 0.5, w, h - y);
  ctx.fill();
}

function strawberry(ctx: Ctx, s: number): void {
  ctx.globalAlpha = 0.75;
  ctx.beginPath();
  ctx.moveTo(0, s);
  ctx.bezierCurveTo(-s * 1.1, s * 0.3, -s, -s * 0.7, 0, -s * 0.55);
  ctx.bezierCurveTo(s, -s * 0.7, s * 1.1, s * 0.3, 0, s);
  ctx.fillStyle = '#FF7FA6';
  ctx.fill();
  ctx.fillStyle = '#FFF0B0';
  for (const [x, y] of [[-0.35, -0.1], [0.35, -0.1], [0, 0.25]] as const) {
    ellipse(ctx, x * s, y * s, s * 0.07, s * 0.12);
    ctx.fill();
  }
  ctx.fillStyle = '#8ED49A';
  for (const r of [-0.9, 0, 0.9]) {
    ellipse(ctx, Math.sin(r) * s * 0.36, -s * 0.62, s * 0.14, s * 0.32, r);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function leaf(ctx: Ctx, s: number, color: string): void {
  ctx.beginPath();
  ctx.moveTo(-s, 0);
  ctx.quadraticCurveTo(0, -s * 0.75, s, 0);
  ctx.quadraticCurveTo(0, s * 0.75, -s, 0);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,.65)';
  ctx.lineWidth = s * 0.09;
  ctx.beginPath();
  ctx.moveTo(-s * 0.7, 0);
  ctx.lineTo(s * 0.7, 0);
  ctx.stroke();
}

function blossom(ctx: Ctx, s: number): void {
  ctx.fillStyle = '#FFC6D9';
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU;
    circle(ctx, Math.cos(a) * s * 0.6, Math.sin(a) * s * 0.6, s * 0.52);
    ctx.fill();
  }
  ctx.fillStyle = '#FFF0B0';
  circle(ctx, 0, 0, s * 0.36);
  ctx.fill();
}

function bubble(ctx: Ctx, x: number, y: number, r: number): void {
  circle(ctx, x, y, r);
  ctx.fillStyle = 'rgba(255,255,255,.24)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,.85)';
  ctx.lineWidth = Math.max(0.8, r * 0.14);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,.95)';
  circle(ctx, x - r * 0.35, y - r * 0.38, r * 0.2);
  ctx.fill();
}
