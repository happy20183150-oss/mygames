import {
  getCritterSpec,
  type CritterMood,
  type CritterSilhouette,
  type CritterSpec,
  type HatId,
  type TierId,
} from '../shared';
import {
  RAINBOW,
  TAU,
  cachedGradient,
  circle,
  clamp,
  ellipse,
  fillStroke,
  heartPath,
  mix,
  rainbowAt,
  sparklePath,
  starPath,
  type Ctx,
} from './draw-utils';
import { drawHaloRing, drawHat } from './hats';

export interface CritterDrawOptions {
  tier: TierId;
  x: number;
  y: number;
  radius: number;
  angle?: number;
  squashX?: number;
  squashY?: number;
  mood?: CritterMood;
  hatId?: HatId;
  timeSec?: number;
  blinkOffset?: number;
}

interface FaceLayout {
  eyeX: number;
  eyeY: number;
  eye: number;
  mouthY: number;
  cheekX: number;
  cheekY: number;
}

interface Parts {
  ctx: Ctx;
  spec: CritterSpec;
  t: number;
  lw: number;
  hat: HatId;
  mood: CritterMood;
}

/** Everything below is authored in unit space: the physics circle is exactly radius 1. */
const FACES: Record<CritterSilhouette, FaceLayout> = {
  chick: { eyeX: 0.36, eyeY: -0.1, eye: 0.17, mouthY: 0.14, cheekX: 0.62, cheekY: 0.16 },
  hamster: { eyeX: 0.33, eyeY: -0.08, eye: 0.16, mouthY: 0.2, cheekX: 0.66, cheekY: 0.24 },
  frog: { eyeX: 0.47, eyeY: -0.62, eye: 0.165, mouthY: -0.12, cheekX: 0.62, cheekY: -0.04 },
  bunny: { eyeX: 0.36, eyeY: -0.02, eye: 0.155, mouthY: 0.26, cheekX: 0.62, cheekY: 0.24 },
  cat: { eyeX: 0.38, eyeY: -0.04, eye: 0.155, mouthY: 0.24, cheekX: 0.63, cheekY: 0.24 },
  penguin: { eyeX: 0.33, eyeY: -0.08, eye: 0.145, mouthY: 0.16, cheekX: 0.56, cheekY: 0.17 },
  shiba: { eyeX: 0.37, eyeY: -0.08, eye: 0.14, mouthY: 0.25, cheekX: 0.64, cheekY: 0.2 },
  bear: { eyeX: 0.38, eyeY: -0.02, eye: 0.135, mouthY: 0.31, cheekX: 0.64, cheekY: 0.24 },
  unicorn: { eyeX: 0.37, eyeY: 0.06, eye: 0.15, mouthY: 0.34, cheekX: 0.62, cheekY: 0.32 },
  angel: { eyeX: 0.36, eyeY: 0.04, eye: 0.145, mouthY: 0.3, cheekX: 0.6, cheekY: 0.29 },
};

/** How far each silhouette reaches past the unit circle; used to fit icons in their frames. */
const EXTENTS: Record<CritterSilhouette, { top: number; side: number; bottom: number }> = {
  chick: { top: 1.32, side: 1.12, bottom: 1.1 },
  hamster: { top: 1.12, side: 1.08, bottom: 1.02 },
  frog: { top: 1.12, side: 1.06, bottom: 1.02 },
  bunny: { top: 1.72, side: 1.1, bottom: 1.02 },
  cat: { top: 1.3, side: 1.26, bottom: 1.02 },
  penguin: { top: 1.24, side: 1.16, bottom: 1.1 },
  shiba: { top: 1.26, side: 1.2, bottom: 1.02 },
  bear: { top: 1.12, side: 1.06, bottom: 1.02 },
  unicorn: { top: 1.62, side: 1.16, bottom: 1.04 },
  angel: { top: 1.44, side: 1.62, bottom: 1.04 },
};

const HAT_TOP: Record<HatId, number> = {
  none: 0,
  ribbon: 1.24,
  star_clip: 1.16,
  strawberry_leaf: 1.28,
  flower_crown: 1.2,
  crown: 1.58,
  angel_halo: 1.36,
};

/** Radius + vertical offset that make a critter (ears, wings, hat and all) fill a square box. */
export function fitCritter(
  tier: TierId,
  hatId: HatId,
  boxSize: number,
): { radius: number; offsetY: number } {
  const sil = getCritterSpec(tier).silhouette;
  const e = EXTENTS[sil];
  const hatTop = sil === 'angel' && hatId === 'angel_halo' ? 1.74 : HAT_TOP[hatId];
  const top = Math.max(e.top, hatTop);
  const radius = Math.min(boxSize / (top + e.bottom), boxSize / (e.side * 2)) * 0.95;
  return { radius, offsetY: ((top - e.bottom) / 2) * radius };
}

/**
 * Bodies roll freely in the physics, but a face that ends up upside-down stops being cute.
 * Behave like an okiagari-koboshi doll instead: roll motion becomes a wobble that always
 * finds its way back upright.
 */
const wobble = (angle: number): number => Math.sin(angle) * 0.4;

export function drawCritter(ctx: Ctx, o: CritterDrawOptions): void {
  const spec = getCritterSpec(o.tier);
  const t = o.timeSec ?? 0;
  const blink = o.blinkOffset ?? 0;
  const r = o.radius;
  const breathe = 1 + Math.sin(t * 2.6 + blink * 5) * 0.013;
  ctx.save();
  ctx.translate(o.x, o.y);
  ctx.scale((o.squashX ?? 1) * r, (o.squashY ?? 1) * breathe * r);
  ctx.rotate(wobble(o.angle ?? 0));
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const p: Parts = {
    ctx,
    spec,
    t: t + blink,
    lw: (1.05 + r * 0.02) / r,
    hat: o.hatId ?? 'none',
    mood: o.mood ?? 'happy',
  };
  BACK[spec.silhouette](p);
  drawBody(p);
  FRONT[spec.silhouette](p);
  drawGloss(p);
  drawFace(p, FACES[spec.silhouette], t + blink);
  drawHat(ctx, p.hat, spec.silhouette, t, p.lw);
  // The horn pokes through whatever headwear is on.
  if (spec.silhouette === 'unicorn') drawHorn(p);
  ctx.restore();
}

export function drawCritterIcon(
  ctx: Ctx,
  tier: TierId,
  radius: number,
  hatId: HatId,
  timeSec = 0,
): void {
  drawCritter(ctx, { tier, x: 0, y: 0, radius, hatId, timeSec, blinkOffset: tier * 0.37 });
}

// ---------------------------------------------------------------------------
// Body
// ---------------------------------------------------------------------------

function mochiPath(ctx: Ctx): void {
  ctx.beginPath();
  ctx.moveTo(0, -0.98);
  ctx.bezierCurveTo(0.57, -0.98, 1, -0.52, 1, 0.08);
  ctx.bezierCurveTo(1, 0.68, 0.62, 0.98, 0, 0.98);
  ctx.bezierCurveTo(-0.62, 0.98, -1, 0.68, -1, 0.08);
  ctx.bezierCurveTo(-1, -0.52, -0.57, -0.98, 0, -0.98);
  ctx.closePath();
}

function bodyTones(spec: CritterSpec): { base: string; shade: string } {
  if (spec.silhouette === 'penguin') return { base: '#7FB9EC', shade: '#5C8FD0' };
  return { base: spec.bodyColor, shade: mix(spec.bodyColor, spec.accentColor, 0.5) };
}

function bodyFill(ctx: Ctx, spec: CritterSpec): CanvasGradient {
  const { base, shade } = bodyTones(spec);
  return cachedGradient(ctx, `body:${spec.id}`, () => {
    const g = ctx.createRadialGradient(-0.3, -0.42, 0.05, 0, 0.02, 1.12);
    g.addColorStop(0, mix(toHex(base), '#FFFFFF', 0.62));
    g.addColorStop(0.42, base);
    g.addColorStop(0.8, mix(toHex(base), toHex(shade), 0.5));
    g.addColorStop(1, shade);
    return g;
  });
}

/** `mix` returns rgb() strings; bring them back to hex so they can be mixed again. */
function toHex(c: string): string {
  if (c.startsWith('#')) return c;
  const m = c.match(/\d+/g) ?? ['255', '255', '255'];
  return `#${m
    .slice(0, 3)
    .map((v) => Number(v).toString(16).padStart(2, '0'))
    .join('')}`;
}

function drawBody({ ctx, spec, lw }: Parts): void {
  mochiPath(ctx);
  fillStroke(ctx, bodyFill(ctx, spec), spec.outlineColor, lw);
}

function drawBelly({ ctx, spec }: Parts, y: number, rx: number, ry: number, key: string): void {
  ctx.fillStyle = cachedGradient(ctx, `belly:${spec.id}:${key}`, () => {
    const g = ctx.createRadialGradient(0, y - ry * 0.2, 0.02, 0, y, Math.max(rx, ry));
    g.addColorStop(0, spec.bellyColor);
    g.addColorStop(0.72, spec.bellyColor);
    g.addColorStop(1, mix(spec.bellyColor, spec.bodyColor, 0.55));
    return g;
  });
  ellipse(ctx, 0, y, rx, ry);
  ctx.fill();
}

function drawGloss({ ctx }: Parts): void {
  // Bounce light hugging the lower-right rim gives the translucent gyuhi feel.
  ctx.beginPath();
  ctx.arc(0, 0.03, 0.86, 0.35, 1.25);
  ctx.strokeStyle = 'rgba(255,255,255,.42)';
  ctx.lineWidth = 0.07;
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,.82)';
  ellipse(ctx, -0.5, -0.56, 0.22, 0.1, -0.74);
  ctx.fill();
  circle(ctx, -0.75, -0.27, 0.05);
  ctx.fill();
}

function pawPair({ ctx, spec, lw }: Parts, y: number, x: number, fill: string): void {
  for (const s of [-1, 1]) {
    ellipse(ctx, s * x, y, 0.15, 0.115, s * -0.25);
    fillStroke(ctx, fill, spec.outlineColor, lw * 0.85);
  }
}

function whiskers({ ctx, spec, lw }: Parts, y: number): void {
  ctx.strokeStyle = mix(spec.outlineColor, spec.bodyColor, 0.25);
  ctx.lineWidth = lw * 0.75;
  ctx.beginPath();
  for (const s of [-1, 1]) {
    ctx.moveTo(s * 0.8, y);
    ctx.lineTo(s * 1.06, y - 0.06);
    ctx.moveTo(s * 0.79, y + 0.12);
    ctx.lineTo(s * 1.04, y + 0.15);
  }
  ctx.stroke();
}

// ---------------------------------------------------------------------------
// Per-species parts: BACK is painted behind the body, FRONT on top of it.
// ---------------------------------------------------------------------------

function roundEar(p: Parts, x: number, y: number, r: number, inner: string): void {
  const { ctx, spec, lw } = p;
  for (const s of [-1, 1]) {
    circle(ctx, s * x, y, r);
    fillStroke(ctx, mix(toHex(bodyTones(spec).base), spec.accentColor, 0.16), spec.outlineColor, lw);
    circle(ctx, s * x, y + r * 0.08, r * 0.58);
    ctx.fillStyle = inner;
    ctx.fill();
  }
}

/** Triangular ear with soft tips; the base is hidden behind the body. */
function pointyEar(
  p: Parts,
  tipX: number,
  tipY: number,
  inner: string,
  baseIn = 0.2,
  baseOut = 0.98,
): void {
  const { ctx, spec, lw } = p;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(s * baseIn, -0.8);
    ctx.quadraticCurveTo(s * (tipX - 0.24), tipY + 0.06, s * (tipX - 0.05), tipY);
    ctx.quadraticCurveTo(s * (tipX + 0.06), tipY - 0.03, s * (tipX + 0.09), tipY + 0.1);
    ctx.quadraticCurveTo(s * (baseOut + 0.04), -0.7, s * baseOut, -0.3);
    ctx.closePath();
    fillStroke(ctx, spec.bodyColor, spec.outlineColor, lw);
    ctx.beginPath();
    ctx.moveTo(s * (baseIn + 0.2), -0.78);
    ctx.quadraticCurveTo(s * (tipX - 0.14), tipY + 0.18, s * (tipX - 0.02), tipY + 0.16);
    ctx.quadraticCurveTo(s * (baseOut - 0.1), -0.76, s * (baseOut - 0.13), -0.46);
    ctx.closePath();
    ctx.fillStyle = inner;
    ctx.fill();
  }
}

function curlTail({ ctx, spec, lw }: Parts, draw: () => void, width: number): void {
  ctx.beginPath();
  draw();
  ctx.strokeStyle = spec.outlineColor;
  ctx.lineWidth = width + lw * 2;
  ctx.stroke();
  ctx.strokeStyle = mix(spec.bodyColor, spec.accentColor, 0.22);
  ctx.lineWidth = width;
  ctx.stroke();
}

const BACK: Record<CritterSilhouette, (p: Parts) => void> = {
  chick(p) {
    const { ctx, spec, lw, hat, t } = p;
    for (const s of [-1, 1]) {
      ellipse(ctx, s * 0.3, 0.97, 0.17, 0.1);
      fillStroke(ctx, spec.accentColor, spec.outlineColor, lw * 0.9);
    }
    if (hat === 'none' || hat === 'angel_halo' || hat === 'star_clip') {
      const sway = Math.sin(t * 3) * 0.08;
      for (const [rot, len] of [
        [-0.6, 0.3],
        [0.6, 0.28],
        [0, 0.38],
      ] as const) {
        ctx.save();
        ctx.translate(0, -0.9);
        ctx.rotate(rot + sway);
        ctx.beginPath();
        ctx.moveTo(-0.08, 0.06);
        ctx.bezierCurveTo(-0.17, -len * 0.5, -0.1, -len, 0, -len);
        ctx.bezierCurveTo(0.1, -len, 0.17, -len * 0.5, 0.08, 0.06);
        fillStroke(ctx, '#FFE68A', spec.outlineColor, lw * 0.95);
        ctx.restore();
      }
    }
  },
  hamster(p) {
    roundEar(p, 0.62, -0.76, 0.3, '#FF9DBB');
  },
  frog({ ctx, spec, lw }) {
    for (const s of [-1, 1]) {
      circle(ctx, s * 0.47, -0.68, 0.38);
      fillStroke(ctx, spec.bodyColor, spec.outlineColor, lw);
    }
  },
  bunny(p) {
    const { ctx, spec, lw, t } = p;
    // Cotton tail
    ctx.fillStyle = spec.outlineColor;
    const puffs = [
      [0.92, 0.5, 0.16],
      [1.0, 0.64, 0.14],
      [0.86, 0.72, 0.16],
    ] as const;
    for (const [x, y, r] of puffs) {
      circle(ctx, x, y, r + lw * 0.6);
      ctx.fill();
    }
    ctx.fillStyle = '#FFFFFF';
    for (const [x, y, r] of puffs) {
      circle(ctx, x, y, r - lw * 0.4);
      ctx.fill();
    }
    // Left ear perks up, right ear folds over halfway.
    ctx.save();
    ctx.translate(-0.36, -0.74);
    ctx.rotate(-0.14 + Math.sin(t * 1.9) * 0.05);
    ctx.beginPath();
    ctx.moveTo(-0.2, 0.1);
    ctx.bezierCurveTo(-0.34, -0.5, -0.2, -0.92, 0, -0.92);
    ctx.bezierCurveTo(0.2, -0.92, 0.32, -0.5, 0.2, 0.1);
    fillStroke(ctx, spec.bodyColor, spec.outlineColor, lw);
    ellipse(ctx, 0, -0.4, 0.11, 0.35);
    ctx.fillStyle = '#FFB6CD';
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.translate(0.38, -0.74);
    ctx.rotate(0.16 + Math.sin(t * 1.9 + 1) * 0.04);
    ctx.beginPath();
    ctx.moveTo(-0.2, 0.1);
    ctx.bezierCurveTo(-0.3, -0.42, -0.16, -0.76, 0.06, -0.76);
    ctx.bezierCurveTo(0.24, -0.76, 0.28, -0.4, 0.2, 0.1);
    fillStroke(ctx, spec.bodyColor, spec.outlineColor, lw);
    ellipse(ctx, 0.02, -0.26, 0.1, 0.24);
    ctx.fillStyle = '#FFB6CD';
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-0.1, -0.68);
    ctx.bezierCurveTo(0.14, -0.96, 0.58, -0.7, 0.58, -0.28);
    ctx.bezierCurveTo(0.56, -0.1, 0.36, -0.12, 0.3, -0.26);
    ctx.bezierCurveTo(0.24, -0.46, 0.08, -0.56, -0.1, -0.68);
    ctx.closePath();
    fillStroke(ctx, '#FFFFFF', spec.outlineColor, lw);
    ctx.restore();
  },
  cat(p) {
    const { ctx, t } = p;
    const w = Math.sin(t * 2) * 0.05;
    curlTail(
      p,
      () => {
        ctx.moveTo(0.7, 0.66);
        ctx.bezierCurveTo(1.16, 0.72, 1.22 + w, 0.3, 1.04 + w, 0.14);
      },
      0.18,
    );
    pointyEar(p, 0.74, -1.24, '#FF9FB6');
  },
  penguin({ ctx, spec, lw, t }) {
    for (const s of [-1, 1]) {
      ellipse(ctx, s * 0.32, 0.96, 0.2, 0.11);
      fillStroke(ctx, '#FFC94F', spec.outlineColor, lw * 0.9);
      ctx.save();
      ctx.translate(s * 0.9, 0.12);
      ctx.rotate(s * (-0.42 + Math.sin(t * 3.2) * 0.1));
      ellipse(ctx, 0, 0.2, 0.16, 0.34);
      fillStroke(ctx, '#5F96D6', spec.outlineColor, lw);
      ctx.restore();
    }
    // Teardrop hood tip
    ctx.beginPath();
    ctx.moveTo(-0.24, -0.88);
    ctx.quadraticCurveTo(-0.04, -1.0, 0.06, -1.18);
    ctx.quadraticCurveTo(0.2, -1.14, 0.12, -1.02);
    ctx.quadraticCurveTo(0.14, -0.96, 0.28, -0.88);
    ctx.closePath();
    fillStroke(ctx, '#7FB9EC', spec.outlineColor, lw);
  },
  shiba(p) {
    const { ctx, spec, lw } = p;
    curlTail(
      p,
      () => {
        ctx.moveTo(0.78, 0.5);
        ctx.bezierCurveTo(1.22, 0.42, 1.2, -0.04, 0.96, 0.0);
      },
      0.24,
    );
    pointyEar(p, 0.7, -1.18, '#FFC2C8', 0.24, 0.98);
    // Folded-over tips
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(s * 0.46, -1.02);
      ctx.quadraticCurveTo(s * 0.64, -1.26, s * 0.8, -1.12);
      ctx.quadraticCurveTo(s * 0.9, -0.94, s * 0.86, -0.82);
      ctx.quadraticCurveTo(s * 0.66, -0.84, s * 0.46, -1.02);
      ctx.closePath();
      fillStroke(ctx, mix(spec.bodyColor, spec.accentColor, 0.42), spec.outlineColor, lw * 0.9);
    }
  },
  bear(p) {
    roundEar(p, 0.64, -0.74, 0.31, '#FFE9BF');
  },
  unicorn(p) {
    const { ctx, spec, lw, t } = p;
    // Long wavy locks tumbling down both sides
    const locks = [
      [-1, 0.94, 0.46, 0.26, '#A8DEFF'],
      [-1, 0.98, 0.08, 0.27, '#B5F0DA'],
      [-1, 0.86, -0.3, 0.28, '#FFB9DA'],
      [1, 0.94, 0.46, 0.26, '#FFB9DA'],
      [1, 0.98, 0.08, 0.27, '#A8DEFF'],
      [1, 0.86, -0.3, 0.28, '#B5F0DA'],
    ] as const;
    locks.forEach(([s, x, y, r, c], i) => {
      circle(ctx, s * (x + Math.sin(t * 2 + i) * 0.02), y, r);
      fillStroke(ctx, c, spec.outlineColor, lw * 0.9);
    });
    pointyEar(p, 0.7, -1.16, '#FFB9DA', 0.34, 0.92);
  },
  angel(p) {
    const { ctx, spec, lw, t, hat } = p;
    // Warm aura
    ctx.fillStyle = cachedGradient(ctx, 'angel:aura', () => {
      const g = ctx.createRadialGradient(0, 0, 0.7, 0, 0, 1.5);
      g.addColorStop(0, 'rgba(255,236,160,.6)');
      g.addColorStop(0.5, 'rgba(255,206,236,.28)');
      g.addColorStop(1, 'rgba(255,220,240,0)');
      return g;
    });
    circle(ctx, 0, 0, 1.5);
    ctx.fill();
    const flap = Math.sin(t * 2.6) * 0.09;
    for (const s of [-1, 1]) {
      ctx.save();
      ctx.scale(s, 1);
      ctx.translate(0.78, 0.06);
      ctx.rotate(-0.1 - flap);
      // Feathers fan from bottom to top, each overlapping the last.
      const feathers = [
        [0.18, 0.34, 0.34, 0.16, 0.55, '#E3D3FF'],
        [0.32, 0.2, 0.42, 0.17, 0.24, '#D3E8FF'],
        [0.4, 0.0, 0.46, 0.18, -0.1, '#FFDCEE'],
        [0.36, -0.22, 0.48, 0.19, -0.5, '#FFFFFF'],
      ] as const;
      for (const [x, y, rx, ry, rot, c] of feathers) {
        ellipse(ctx, x, y, rx, ry, rot);
        fillStroke(ctx, c, mix(spec.outlineColor, '#FFFFFF', 0.25), lw * 0.9);
      }
      ctx.strokeStyle = 'rgba(255,255,255,.9)';
      ctx.lineWidth = 0.04;
      ctx.beginPath();
      ctx.arc(0.5, -0.34, 0.16, -2.2, -0.8);
      ctx.stroke();
      ctx.restore();
    }
    ctx.save();
    ctx.translate(0, -1.2 + Math.sin(t * 2.2) * 0.025);
    drawHaloRing(ctx, 0.56, 0.15, t, lw);
    if (hat !== 'crown') {
      ctx.translate(0, -0.02);
      ellipse(ctx, 0, 0, 0.36, 0.085);
      ctx.strokeStyle = 'rgba(255,245,190,.95)';
      ctx.lineWidth = 0.045;
      ctx.stroke();
    }
    ctx.restore();
  },
};

const FRONT: Record<CritterSilhouette, (p: Parts) => void> = {
  chick(p) {
    const { ctx, spec, lw, t } = p;
    drawBelly(p, 0.56, 0.54, 0.36, 'a');
    const flap = p.mood === 'excited' || p.mood === 'bliss' ? Math.sin(t * 16) * 0.28 : 0;
    for (const s of [-1, 1]) {
      ctx.save();
      ctx.translate(s * 0.86, 0.3);
      ctx.rotate(s * (0.42 + flap));
      ctx.beginPath();
      ctx.moveTo(-0.13, -0.18);
      ctx.bezierCurveTo(-0.24, 0.12, -0.08, 0.28, 0.04, 0.24);
      ctx.bezierCurveTo(0.24, 0.2, 0.24, -0.1, 0.13, -0.18);
      ctx.quadraticCurveTo(0, -0.26, -0.13, -0.18);
      ctx.closePath();
      fillStroke(ctx, '#FFE387', spec.outlineColor, lw * 0.9);
      ctx.restore();
    }
  },
  hamster(p) {
    const { ctx, spec, lw, hat } = p;
    // Chubby pouches spill just past the body line
    for (const s of [-1, 1]) {
      ellipse(ctx, s * 0.62, 0.32, 0.42, 0.36);
      ctx.fillStyle = spec.bellyColor;
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(s * 0.62, 0.32, 0.42, 0.36, 0, s > 0 ? -0.75 : Math.PI - 0.95, s > 0 ? 0.95 : Math.PI + 0.75);
      ctx.strokeStyle = spec.outlineColor;
      ctx.lineWidth = lw;
      ctx.stroke();
    }
    ctx.fillStyle = spec.bellyColor;
    ellipse(ctx, 0, 0.4, 0.48, 0.42);
    ctx.fill();
    pawPair(p, 0.66, 0.2, '#FFD3E0');
    whiskers(p, 0.14);
    if (hat === 'none' || hat === 'angel_halo' || hat === 'star_clip') {
      ctx.fillStyle = '#FFF3B0';
      for (const [x, y] of [
        [0, -0.72],
        [-0.17, -0.58],
        [0.17, -0.58],
      ] as const) {
        ellipse(ctx, x, y, 0.045, 0.07);
        ctx.fill();
      }
      for (const rot of [-0.7, 0, 0.7]) {
        ctx.save();
        ctx.translate(0, -0.98);
        ctx.rotate(rot);
        ellipse(ctx, 0, -0.06, 0.06, 0.13);
        fillStroke(ctx, '#8ED88A', '#4B8556', lw * 0.7);
        ctx.restore();
      }
    }
  },
  frog(p) {
    const { ctx, spec, lw, hat } = p;
    // Re-fill the domes' lower halves so they melt into the head
    ctx.fillStyle = cachedGradient(ctx, 'frog:dome', () => {
      const g = ctx.createLinearGradient(0, -1.06, 0, -0.36);
      g.addColorStop(0, '#C6F8E4');
      g.addColorStop(0.7, spec.bodyColor);
      g.addColorStop(1, 'rgba(168,240,212,0)');
      return g;
    });
    for (const s of [-1, 1]) {
      circle(ctx, s * 0.47, -0.68, 0.38 - lw * 0.5);
      ctx.fill();
      circle(ctx, s * 0.47, -0.64, 0.27);
      ctx.save();
      ctx.fillStyle = 'rgba(255,255,255,.85)';
      ctx.fill();
      ctx.restore();
    }
    drawBelly(p, 0.5, 0.6, 0.4, 'a');
    // Pudding wobble rings on the belly
    ctx.strokeStyle = 'rgba(94,212,174,.4)';
    ctx.lineWidth = 0.04;
    for (const y of [0.52, 0.68]) {
      ctx.beginPath();
      ctx.arc(0, y - 0.3, 0.36, Math.PI * 0.3, Math.PI * 0.7);
      ctx.stroke();
    }
    pawPair(p, 0.78, 0.44, '#C9F8E6');
    if (hat === 'none' || hat === 'angel_halo') {
      for (const s of [-1, 1]) {
        ctx.save();
        ctx.translate(0, -0.9);
        ctx.rotate(s * 0.95);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.bezierCurveTo(-0.16, -0.12, -0.1, -0.3, 0, -0.34);
        ctx.bezierCurveTo(0.1, -0.3, 0.16, -0.12, 0, 0);
        fillStroke(ctx, '#5CCB8F', spec.outlineColor, lw * 0.8);
        ctx.restore();
      }
    }
  },
  bunny(p) {
    drawBelly(p, 0.58, 0.5, 0.34, 'a');
    const { ctx, lw } = p;
    // Chest fluff
    ctx.beginPath();
    ctx.moveTo(-0.22, 0.58);
    ctx.quadraticCurveTo(-0.14, 0.72, -0.08, 0.6);
    ctx.quadraticCurveTo(0, 0.78, 0.08, 0.6);
    ctx.quadraticCurveTo(0.14, 0.72, 0.22, 0.58);
    ctx.strokeStyle = 'rgba(255,170,196,.75)';
    ctx.lineWidth = lw;
    ctx.stroke();
    pawPair(p, 0.8, 0.42, '#FFFFFF');
  },
  cat(p) {
    const { ctx, spec } = p;
    drawBelly(p, 0.5, 0.58, 0.42, 'a');
    ctx.strokeStyle = '#F39A72';
    ctx.lineWidth = 0.09;
    ctx.beginPath();
    ctx.moveTo(0, -0.82);
    ctx.lineTo(0, -0.54);
    ctx.moveTo(-0.2, -0.78);
    ctx.lineTo(-0.16, -0.6);
    ctx.moveTo(0.2, -0.78);
    ctx.lineTo(0.16, -0.6);
    for (const s of [-1, 1]) {
      ctx.moveTo(s * 0.9, -0.12);
      ctx.lineTo(s * 0.76, -0.1);
      ctx.moveTo(s * 0.92, 0.52);
      ctx.lineTo(s * 0.74, 0.5);
    }
    ctx.stroke();
    whiskers(p, 0.14);
    pawPair(p, 0.76, 0.3, spec.bellyColor);
  },
  penguin(p) {
    const { ctx, spec } = p;
    ctx.fillStyle = cachedGradient(ctx, 'penguin:heart', () => {
      const g = ctx.createLinearGradient(0, -0.5, 0, 0.9);
      g.addColorStop(0, '#FFFFFF');
      g.addColorStop(0.7, spec.bellyColor);
      g.addColorStop(1, '#D6ECFF');
      return g;
    });
    // One big cream heart is both the face mask and the tummy
    ctx.beginPath();
    ctx.moveTo(0, -0.36);
    ctx.bezierCurveTo(0.16, -0.68, 0.8, -0.6, 0.79, -0.02);
    ctx.bezierCurveTo(0.8, 0.5, 0.46, 0.87, 0, 0.88);
    ctx.bezierCurveTo(-0.46, 0.87, -0.8, 0.5, -0.79, -0.02);
    ctx.bezierCurveTo(-0.8, -0.6, -0.16, -0.68, 0, -0.36);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(92,143,208,.3)';
    ctx.lineWidth = p.lw;
    ctx.stroke();
    // Ramune bubbles
    ctx.strokeStyle = '#9AD6FF';
    ctx.lineWidth = 0.035;
    for (const [x, y, r] of [
      [-0.18, 0.64, 0.07],
      [0.04, 0.56, 0.05],
      [0.2, 0.68, 0.06],
    ] as const) {
      circle(ctx, x, y, r);
      ctx.stroke();
    }
  },
  shiba(p) {
    const { ctx, spec } = p;
    drawBelly(p, 0.62, 0.52, 0.32, 'a');
    ctx.fillStyle = spec.bellyColor;
    for (const s of [-1, 1]) {
      ellipse(ctx, s * 0.52, 0.24, 0.36, 0.28, s * -0.3);
      ctx.fill();
      ellipse(ctx, s * 0.36, -0.44, 0.13, 0.085, s * 0.28);
      ctx.fill();
    }
    // Heart muzzle
    heartPath(ctx, 0, 0.24, 0.3);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    pawPair(p, 0.78, 0.34, spec.bellyColor);
  },
  bear(p) {
    const { ctx, spec, lw } = p;
    drawBelly(p, 0.66, 0.5, 0.28, 'a');
    // Honey glaze: clipped to the body so the drips always follow the head
    ctx.save();
    mochiPath(ctx);
    ctx.clip();
    ctx.beginPath();
    ctx.moveTo(-1.1, -1.1);
    ctx.lineTo(1.1, -1.1);
    ctx.lineTo(1.1, -0.34);
    ctx.bezierCurveTo(0.98, -0.14, 0.82, -0.2, 0.78, -0.4);
    ctx.bezierCurveTo(0.72, -0.58, 0.56, -0.56, 0.52, -0.42);
    ctx.bezierCurveTo(0.46, -0.28, 0.32, -0.32, 0.28, -0.48);
    ctx.bezierCurveTo(0.22, -0.64, 0.1, -0.62, 0.06, -0.46);
    ctx.bezierCurveTo(0.02, -0.24, -0.16, -0.24, -0.2, -0.46);
    ctx.bezierCurveTo(-0.26, -0.64, -0.42, -0.6, -0.48, -0.44);
    ctx.bezierCurveTo(-0.56, -0.26, -0.7, -0.32, -0.76, -0.46);
    ctx.bezierCurveTo(-0.84, -0.56, -0.96, -0.36, -1.1, -0.3);
    ctx.closePath();
    ctx.fillStyle = cachedGradient(ctx, 'bear:honey', () => {
      const g = ctx.createLinearGradient(0, -1, 0, -0.2);
      g.addColorStop(0, '#FFDB7A');
      g.addColorStop(0.6, '#F7A93E');
      g.addColorStop(1, '#E98B2C');
      return g;
    });
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,248,214,.8)';
    ctx.lineWidth = lw * 1.1;
    ctx.beginPath();
    ctx.moveTo(-0.14, -0.4);
    ctx.quadraticCurveTo(-0.09, -0.33, -0.03, -0.38);
    ctx.moveTo(0.36, -0.42);
    ctx.quadraticCurveTo(0.41, -0.37, 0.46, -0.42);
    ctx.stroke();
    ctx.restore();
    mochiPath(ctx);
    ctx.strokeStyle = spec.outlineColor;
    ctx.lineWidth = lw;
    ctx.stroke();
    ellipse(ctx, 0, 0.3, 0.34, 0.25);
    ctx.fillStyle = spec.bellyColor;
    ctx.fill();
    pawPair(p, 0.76, 0.42, '#FFD9A3');
  },
  unicorn(p) {
    const { ctx, spec, lw } = p;
    drawBelly(p, 0.62, 0.52, 0.32, 'a');
    // Layered bangs, back to front
    const bangs = [
      [-0.62, -0.4, '#A8DEFF', 0.62],
      [0.62, -0.4, '#FFB9DA', -0.62],
      [-0.34, -0.56, '#B5F0DA', 0.42],
      [0.36, -0.56, '#A8DEFF', -0.42],
      [0.02, -0.62, '#FFB9DA', 0.18],
    ] as const;
    ctx.save();
    mochiPath(ctx);
    ctx.clip();
    for (const [x, y, c, rot] of bangs) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.beginPath();
      ctx.moveTo(-0.26, -0.44);
      ctx.bezierCurveTo(-0.34, 0.04, -0.12, 0.3, 0.06, 0.32);
      ctx.bezierCurveTo(0.0, 0.18, 0.1, 0.08, 0.2, 0.0);
      ctx.bezierCurveTo(0.32, -0.14, 0.32, -0.3, 0.26, -0.44);
      ctx.closePath();
      fillStroke(ctx, c, mix(spec.outlineColor, c, 0.35), lw * 0.8);
      ctx.beginPath();
      ctx.moveTo(-0.12, -0.26);
      ctx.quadraticCurveTo(-0.14, 0.0, -0.02, 0.12);
      ctx.strokeStyle = 'rgba(255,255,255,.75)';
      ctx.lineWidth = 0.045;
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
    mochiPath(ctx);
    ctx.strokeStyle = spec.outlineColor;
    ctx.lineWidth = lw;
    ctx.stroke();
    pawPair(p, 0.8, 0.38, '#F1E2FF');
  },
  angel(p) {
    const { ctx, spec, lw, t, hat } = p;
    drawBelly(p, 0.6, 0.54, 0.34, 'a');
    // Whipped-cream curls along the forehead
    ctx.save();
    mochiPath(ctx);
    ctx.clip();
    const curls = [
      [-0.78, -0.42, 0.24],
      [-0.44, -0.62, 0.27],
      [0.44, -0.62, 0.27],
      [0.78, -0.42, 0.24],
      [0, -0.7, 0.29],
    ] as const;
    for (const [x, y, r] of curls) {
      circle(ctx, x, y, r);
      fillStroke(ctx, '#FFE9B8', 'rgba(201,142,110,.6)', lw * 0.8);
      ctx.beginPath();
      ctx.arc(x, y, r * 0.5, 0.4, 4.2);
      ctx.strokeStyle = 'rgba(232,176,112,.65)';
      ctx.lineWidth = lw * 0.8;
      ctx.stroke();
    }
    ctx.restore();
    mochiPath(ctx);
    ctx.strokeStyle = spec.outlineColor;
    ctx.lineWidth = lw;
    ctx.stroke();
    if (hat === 'none' || hat === 'angel_halo') {
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(0, -0.7);
        ctx.bezierCurveTo(s * 0.12, -0.92, s * 0.4, -0.9, s * 0.38, -0.7);
        ctx.bezierCurveTo(s * 0.38, -0.5, s * 0.12, -0.54, 0, -0.7);
        fillStroke(ctx, '#FFB3D6', '#A85C86', lw * 0.8);
      }
      starPath(ctx, 0, -0.71, 0.2, 0.56);
      fillStroke(ctx, '#FFE066', '#B5782C', lw * 0.8);
    }
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU + t * 0.5;
      const tw = 0.5 + 0.5 * Math.sin(t * 3 + i * 2);
      sparklePath(ctx, Math.cos(a) * 1.22, Math.sin(a) * 1.02, 0.05 + tw * 0.09);
      ctx.fillStyle = i % 2 === 0 ? '#FFFFFF' : '#FFE99A';
      ctx.fill();
    }
  },
};

function hornPath(ctx: Ctx): void {
  ctx.beginPath();
  ctx.moveTo(-0.19, 0.05);
  ctx.quadraticCurveTo(-0.06, -0.4, 0, -0.7);
  ctx.quadraticCurveTo(0.06, -0.4, 0.19, 0.05);
  ctx.quadraticCurveTo(0, 0.13, -0.19, 0.05);
  ctx.closePath();
}

function drawHorn({ ctx, spec, lw, t }: Parts): void {
  ctx.save();
  ctx.translate(0, -0.86);
  ctx.save();
  hornPath(ctx);
  ctx.clip();
  ctx.translate(0, 0.1);
  for (let i = 0; i < 6; i++) {
    ctx.fillStyle = RAINBOW[i] as string;
    ctx.beginPath();
    ctx.moveTo(-0.3, -i * 0.145);
    ctx.lineTo(0.3, -i * 0.145 - 0.12);
    ctx.lineTo(0.3, -i * 0.145 - 0.3);
    ctx.lineTo(-0.3, -i * 0.145 - 0.18);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
  hornPath(ctx);
  ctx.strokeStyle = spec.outlineColor;
  ctx.lineWidth = lw;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,.8)';
  ctx.lineWidth = 0.035;
  ctx.beginPath();
  ctx.moveTo(-0.07, -0.08);
  ctx.lineTo(-0.02, -0.4);
  ctx.stroke();
  sparklePath(ctx, 0.05, -0.68, 0.07 + 0.08 * (0.5 + 0.5 * Math.sin(t * 3.4)));
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Faces
// ---------------------------------------------------------------------------

const EYE = '#4B2B38';

function drawFace(p: Parts, f: FaceLayout, clock: number): void {
  const { ctx, spec, mood, lw } = p;
  const pen = Math.max(0.062, lw * 1.05);

  // Cheeks sit under everything else so they read as a blush, not a sticker
  const rosy = mood === 'excited' || mood === 'bliss';
  ctx.globalAlpha = rosy ? 0.85 : 0.58;
  ctx.fillStyle = spec.cheekColor;
  const cr = rosy ? 0.185 : 0.16;
  for (const s of [-1, 1]) {
    ellipse(ctx, s * f.cheekX, f.cheekY, cr, cr * 0.66);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  if (rosy) {
    ctx.strokeStyle = 'rgba(255,255,255,.75)';
    ctx.lineWidth = pen * 0.5;
    ctx.beginPath();
    for (const s of [-1, 1]) {
      for (const d of [-0.05, 0.03]) {
        ctx.moveTo(s * f.cheekX + d + 0.03, f.cheekY - 0.045);
        ctx.lineTo(s * f.cheekX + d - 0.01, f.cheekY + 0.045);
      }
    }
    ctx.stroke();
  }
  if (spec.silhouette === 'unicorn') {
    starPath(ctx, f.cheekX + 0.03, f.cheekY - 0.02, 0.13, 0.56, 0.2);
    ctx.fillStyle = '#FFE36E';
    ctx.fill();
  }

  switch (mood) {
    case 'happy':
      drawGlossyEyes(ctx, f, blinkAmount(clock), pen);
      break;
    case 'excited':
      drawTwinkleEyes(ctx, f, clock, spec.tier % 2 === 0);
      break;
    case 'nervous':
      drawSqueezedEyes(ctx, f, pen);
      break;
    case 'bliss':
      drawCurvedEyes(ctx, f, pen);
      break;
  }

  drawMouth(p, f, pen, clock);

  if (mood === 'nervous') {
    const slide = (clock * 0.7) % 1;
    const x = f.eyeX + 0.38;
    const y = Math.max(-0.62, f.eyeY - 0.34) + slide * 0.34;
    ctx.globalAlpha = 1 - Math.max(0, slide - 0.65) / 0.35;
    ctx.beginPath();
    ctx.moveTo(x, y - 0.19);
    ctx.bezierCurveTo(x + 0.05, y - 0.07, x + 0.12, y, x + 0.1, y + 0.06);
    ctx.bezierCurveTo(x + 0.07, y + 0.16, x - 0.07, y + 0.16, x - 0.1, y + 0.06);
    ctx.bezierCurveTo(x - 0.12, y, x - 0.05, y - 0.07, x, y - 0.19);
    fillStroke(ctx, '#A9E1FF', '#5AA6D8', pen * 0.55);
    ctx.fillStyle = '#FFFFFF';
    circle(ctx, x - 0.035, y + 0.04, 0.026);
    ctx.fill();
    ctx.globalAlpha = 1;
  } else if (mood === 'bliss') {
    for (const [s, off] of [
      [-1, 0],
      [1, 0.5],
    ] as const) {
      const k = (clock * 0.6 + off) % 1;
      ctx.globalAlpha = Math.sin(k * Math.PI) * 0.95;
      heartPath(ctx, s * (f.cheekX + 0.08), f.cheekY - 0.24 - k * 0.42, 0.09 + k * 0.05);
      ctx.fillStyle = '#FF7FAE';
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  } else if (mood === 'excited') {
    const k = 0.5 + 0.5 * Math.sin(clock * 6);
    ctx.fillStyle = '#FFFFFF';
    sparklePath(ctx, f.eyeX + 0.3, f.eyeY - 0.26, 0.07 + k * 0.1);
    ctx.fill();
    ctx.fillStyle = '#FFF0A0';
    sparklePath(ctx, -f.eyeX - 0.3, f.eyeY - 0.2, 0.05 + (1 - k) * 0.09);
    ctx.fill();
  }
}

/** 0 = open, 1 = closed. Mostly single blinks with the occasional sleepy double. */
function blinkAmount(clock: number): number {
  const cycle = 3.7;
  const c = ((clock % cycle) + cycle) % cycle;
  const pulse = (at: number): number => {
    const d = Math.abs(c - at) / 0.1;
    return d < 1 ? Math.cos((d * Math.PI) / 2) : 0;
  };
  const double = Math.floor(clock / cycle) % 3 === 0 ? pulse(0.42) : 0;
  return clamp(Math.max(pulse(0.14), double), 0, 1);
}

function drawGlossyEyes(ctx: Ctx, f: FaceLayout, closed: number, pen: number): void {
  if (closed > 0.8) {
    ctx.strokeStyle = EYE;
    ctx.lineWidth = pen;
    ctx.beginPath();
    for (const s of [-1, 1]) {
      ctx.moveTo(s * f.eyeX - f.eye * 0.75, f.eyeY + 0.03);
      ctx.quadraticCurveTo(s * f.eyeX, f.eyeY + 0.12, s * f.eyeX + f.eye * 0.75, f.eyeY + 0.03);
    }
    ctx.stroke();
    return;
  }
  const e = f.eye;
  for (const s of [-1, 1]) {
    ctx.save();
    ctx.translate(s * f.eyeX, f.eyeY);
    ctx.scale(1, 1 - closed * 0.9);
    ellipse(ctx, 0, 0, e * 0.86, e * 1.08);
    ctx.fillStyle = cachedGradient(ctx, `eye:${e}`, () => {
      const g = ctx.createLinearGradient(0, -e, 0, e * 1.1);
      g.addColorStop(0, '#3A1F2C');
      g.addColorStop(0.55, '#5A3342');
      g.addColorStop(1, '#A8657A');
      return g;
    });
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    circle(ctx, -e * 0.26, -e * 0.4, e * 0.36);
    ctx.fill();
    circle(ctx, e * 0.3, e * 0.36, e * 0.18);
    ctx.fill();
    ctx.restore();
  }
}

function drawTwinkleEyes(ctx: Ctx, f: FaceLayout, clock: number, stars: boolean): void {
  const pulse = 1 + Math.sin(clock * 9) * 0.09;
  const e = f.eye * 1.42 * pulse;
  for (const s of [-1, 1]) {
    const x = s * f.eyeX;
    if (stars) {
      starPath(ctx, x, f.eyeY, e, 0.52, Math.sin(clock * 4) * 0.12);
      fillStroke(ctx, '#FFD84F', '#8A5A2E', f.eye * 0.24);
    } else {
      heartPath(ctx, x, f.eyeY, e * 0.86);
      fillStroke(ctx, '#FF6F9F', '#8E3558', f.eye * 0.24);
    }
    ctx.fillStyle = '#FFFFFF';
    circle(ctx, x - e * 0.24, f.eyeY - e * 0.2, e * 0.2);
    ctx.fill();
  }
}

function drawSqueezedEyes(ctx: Ctx, f: FaceLayout, pen: number): void {
  const e = f.eye;
  ctx.strokeStyle = EYE;
  ctx.lineWidth = pen * 1.1;
  ctx.beginPath();
  for (const s of [-1, 1]) {
    const x = s * f.eyeX;
    ctx.moveTo(x + s * e * 0.8, f.eyeY - e * 0.72);
    ctx.lineTo(x - s * e * 0.66, f.eyeY);
    ctx.lineTo(x + s * e * 0.8, f.eyeY + e * 0.72);
  }
  ctx.stroke();
}

function drawCurvedEyes(ctx: Ctx, f: FaceLayout, pen: number): void {
  const e = f.eye;
  ctx.strokeStyle = EYE;
  ctx.lineWidth = pen * 1.15;
  ctx.beginPath();
  for (const s of [-1, 1]) {
    const x = s * f.eyeX;
    ctx.moveTo(x - e, f.eyeY + e * 0.45);
    ctx.quadraticCurveTo(x, f.eyeY - e * 1.15, x + e, f.eyeY + e * 0.45);
  }
  ctx.stroke();
}

function openMouth(ctx: Ctx, y: number, w: number, h: number, pen: number): void {
  ctx.beginPath();
  ctx.moveTo(-w, y);
  ctx.quadraticCurveTo(0, y + 0.05, w, y);
  ctx.bezierCurveTo(w * 0.95, y + h, w * 0.4, y + h * 1.2, 0, y + h * 1.2);
  ctx.bezierCurveTo(-w * 0.4, y + h * 1.2, -w * 0.95, y + h, -w, y);
  ctx.closePath();
  fillStroke(ctx, '#B8475F', EYE, pen * 0.8);
  ctx.fillStyle = '#FF9DB0';
  ellipse(ctx, 0, y + h * 0.88, w * 0.52, h * 0.27);
  ctx.fill();
}

function drawMouth({ ctx, spec, mood, lw }: Parts, f: FaceLayout, pen: number, clock: number): void {
  const y = f.mouthY;
  const sil = spec.silhouette;
  ctx.strokeStyle = EYE;
  ctx.lineWidth = pen * 0.9;

  if (sil === 'chick' || sil === 'penguin') {
    drawBeak(ctx, y, sil === 'chick' ? 0.16 : 0.2, mood === 'excited', spec.outlineColor, lw);
    return;
  }

  // Noses
  if (sil === 'bunny' || sil === 'cat' || sil === 'hamster') {
    ellipse(ctx, 0, y - 0.09, 0.065, 0.048);
    ctx.fillStyle = '#FF8FAE';
    ctx.fill();
  } else if (sil === 'shiba' || sil === 'bear') {
    ellipse(ctx, 0, y - 0.11, 0.1, 0.07);
    ctx.fillStyle = '#6B4038';
    ctx.fill();
    ellipse(ctx, -0.03, y - 0.135, 0.03, 0.018);
    ctx.fillStyle = 'rgba(255,255,255,.85)';
    ctx.fill();
  }

  if (mood === 'excited') {
    openMouth(ctx, y, sil === 'frog' ? 0.22 : 0.16, 0.17, pen);
    return;
  }
  if (mood === 'nervous') {
    const j = Math.sin(clock * 18) * 0.014;
    ctx.beginPath();
    ctx.moveTo(-0.17, y + 0.04 + j);
    ctx.quadraticCurveTo(-0.11, y - 0.04, -0.055, y + 0.04 - j);
    ctx.quadraticCurveTo(0, y + 0.11, 0.055, y + 0.04 + j);
    ctx.quadraticCurveTo(0.11, y - 0.04, 0.17, y + 0.04 - j);
    ctx.stroke();
    return;
  }
  if (sil === 'frog') {
    ctx.beginPath();
    ctx.moveTo(-0.24, y - 0.02);
    ctx.quadraticCurveTo(0, y + 0.2, 0.24, y - 0.02);
    ctx.stroke();
    return;
  }
  if (sil === 'unicorn' || sil === 'angel') {
    if (mood === 'bliss') {
      openMouth(ctx, y - 0.02, 0.12, 0.11, pen);
      return;
    }
    ctx.beginPath();
    ctx.moveTo(-0.13, y - 0.01);
    ctx.quadraticCurveTo(0, y + 0.14, 0.13, y - 0.01);
    ctx.stroke();
    return;
  }
  // ω
  ctx.beginPath();
  ctx.moveTo(-0.18, y);
  ctx.bezierCurveTo(-0.17, y + 0.11, -0.01, y + 0.11, 0, y - 0.01);
  ctx.bezierCurveTo(0.01, y + 0.11, 0.17, y + 0.11, 0.18, y);
  ctx.stroke();
}

function drawBeak(
  ctx: Ctx,
  y: number,
  w: number,
  open: boolean,
  outline: string,
  lw: number,
): void {
  if (open) {
    ellipse(ctx, 0, y + 0.1, w * 0.72, 0.13);
    fillStroke(ctx, '#E5708A', outline, lw * 0.9);
  }
  ctx.beginPath();
  ctx.moveTo(-w, y + 0.01);
  ctx.quadraticCurveTo(-w * 0.55, y - 0.12, 0, y - 0.12);
  ctx.quadraticCurveTo(w * 0.55, y - 0.12, w, y + 0.01);
  ctx.quadraticCurveTo(w * 0.5, y + 0.14, 0, y + (open ? 0.08 : 0.16));
  ctx.quadraticCurveTo(-w * 0.5, y + 0.14, -w, y + 0.01);
  ctx.closePath();
  fillStroke(ctx, '#FFB648', outline, lw * 0.9);
  ctx.fillStyle = 'rgba(255,255,255,.7)';
  ellipse(ctx, -w * 0.3, y - 0.055, w * 0.26, 0.026, -0.2);
  ctx.fill();
}

// ---------------------------------------------------------------------------
// Rainbow star
// ---------------------------------------------------------------------------

export function drawRainbowStar(
  ctx: Ctx,
  o: {
    x: number;
    y: number;
    radius: number;
    angle?: number;
    squashX?: number;
    squashY?: number;
    timeSec?: number;
  },
): void {
  const t = o.timeSec ?? 0;
  const r = o.radius;
  ctx.save();
  ctx.translate(o.x, o.y);
  ctx.scale((o.squashX ?? 1) * r, (o.squashY ?? 1) * r);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  ctx.fillStyle = cachedGradient(ctx, 'star:glow', () => {
    const g = ctx.createRadialGradient(0, 0, 0.4, 0, 0, 1.55);
    g.addColorStop(0, 'rgba(255,246,190,.85)');
    g.addColorStop(0.55, 'rgba(255,196,232,.32)');
    g.addColorStop(1, 'rgba(255,220,250,0)');
    return g;
  });
  circle(ctx, 0, 0, 1.55);
  ctx.fill();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + t * 1.1;
    const s = 0.1 + 0.08 * Math.sin(t * 5 + i * 1.7);
    sparklePath(ctx, Math.cos(a) * 1.3, Math.sin(a) * 1.3, s + 0.04);
    ctx.fillStyle = i % 2 === 0 ? '#FFFFFF' : rainbowAt(i / 6 + t * 0.2);
    ctx.fill();
  }

  ctx.rotate(wobble(o.angle ?? 0) + Math.sin(t * 2) * 0.06);
  const g = ctx.createLinearGradient(-0.9, -0.9, 0.9, 0.9);
  for (let i = 0; i <= 5; i++) g.addColorStop(i / 5, rainbowAt(i / 7 + t * 0.22));
  starPath(ctx, 0, 0.04, 1.3, 0.66);
  fillStroke(ctx, g, '#8A5580', (1.1 + r * 0.02) / r);
  starPath(ctx, 0, 0.02, 1.02, 0.66);
  ctx.fillStyle = 'rgba(255,255,255,.28)';
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.88)';
  ellipse(ctx, -0.3, -0.48, 0.17, 0.08, -0.85);
  ctx.fill();

  // Winking face
  ctx.fillStyle = 'rgba(255,111,159,.6)';
  for (const s of [-1, 1]) {
    ellipse(ctx, s * 0.5, 0.2, 0.15, 0.1);
    ctx.fill();
  }
  ctx.fillStyle = EYE;
  ellipse(ctx, -0.26, 0, 0.13, 0.17);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  circle(ctx, -0.3, -0.065, 0.058);
  ctx.fill();
  circle(ctx, -0.21, 0.06, 0.028);
  ctx.fill();
  ctx.strokeStyle = EYE;
  ctx.lineWidth = 0.08;
  ctx.beginPath();
  ctx.moveTo(0.38, -0.1);
  ctx.lineTo(0.16, 0.0);
  ctx.lineTo(0.38, 0.1);
  ctx.moveTo(-0.15, 0.22);
  ctx.bezierCurveTo(-0.14, 0.32, -0.01, 0.32, 0, 0.21);
  ctx.bezierCurveTo(0.01, 0.32, 0.14, 0.32, 0.15, 0.22);
  ctx.stroke();
  ctx.restore();
}

export function drawRainbowStarIcon(ctx: Ctx, radius: number, timeSec = 0): void {
  drawRainbowStar(ctx, { x: 0, y: 0, radius, timeSec });
}
