import type { CritterSilhouette, HatId } from '../shared';
import {
  TAU,
  cachedGradient,
  circle,
  ellipse,
  fillStroke,
  heartPath,
  sparklePath,
  starPath,
  type Ctx,
} from './draw-utils';

/**
 * Hats are drawn in unit space (critter radius = 1). `y` is where the crown of the head sits
 * for each silhouette and `s` how large a hat that head can carry.
 */
interface HatSeat {
  y: number;
  s: number;
  sideX: number;
  sideY: number;
}

const SEATS: Record<CritterSilhouette, HatSeat> = {
  chick: { y: -0.9, s: 1, sideX: 0.46, sideY: -0.76 },
  hamster: { y: -0.92, s: 0.98, sideX: 0.52, sideY: -0.78 },
  frog: { y: -0.88, s: 0.8, sideX: 0.02, sideY: -0.94 },
  bunny: { y: -0.88, s: 0.92, sideX: 0.4, sideY: -0.82 },
  cat: { y: -0.92, s: 0.94, sideX: 0.52, sideY: -0.8 },
  penguin: { y: -0.95, s: 1, sideX: 0.46, sideY: -0.82 },
  shiba: { y: -0.92, s: 0.94, sideX: 0.52, sideY: -0.8 },
  bear: { y: -0.92, s: 0.96, sideX: 0.52, sideY: -0.8 },
  unicorn: { y: -0.9, s: 1, sideX: 0.54, sideY: -0.76 },
  angel: { y: -0.9, s: 1, sideX: 0.52, sideY: -0.78 },
};

export function drawHat(
  ctx: Ctx,
  hatId: HatId,
  silhouette: CritterSilhouette,
  timeSec: number,
  lw: number,
): void {
  if (hatId === 'none') return;
  const seat = SEATS[silhouette];
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  switch (hatId) {
    case 'ribbon':
      ctx.translate(seat.sideX, seat.sideY);
      ctx.rotate(silhouette === 'frog' ? 0 : 0.42);
      ctx.scale(seat.s, seat.s);
      drawRibbon(ctx, lw);
      break;
    case 'star_clip':
      ctx.translate(seat.sideX, seat.sideY + 0.06);
      ctx.scale(seat.s, seat.s);
      drawStarClip(ctx, timeSec, lw);
      break;
    case 'strawberry_leaf':
      ctx.translate(0, seat.y);
      ctx.scale(seat.s, seat.s);
      drawStrawberryLeaf(ctx, lw);
      break;
    case 'flower_crown':
      ctx.translate(0, seat.y);
      ctx.scale(seat.s, seat.s);
      drawFlowerCrown(ctx, lw);
      break;
    case 'crown':
      ctx.translate(0.06, seat.y + 0.03);
      ctx.rotate(0.09);
      ctx.scale(seat.s, seat.s);
      drawCrown(ctx, timeSec, lw);
      break;
    case 'angel_halo': {
      // The angel already owns a halo, so its bonus ring floats one storey higher.
      const lift = silhouette === 'angel' ? -0.62 : -0.24;
      ctx.translate(0, seat.y + lift + Math.sin(timeSec * 2.4) * 0.03);
      ctx.scale(seat.s, seat.s);
      drawHaloRing(ctx, 0.46, 0.13, timeSec, lw);
      break;
    }
  }
  ctx.restore();
}

function drawRibbon(ctx: Ctx, lw: number): void {
  const outline = '#A83A66';
  const fill = cachedGradient(ctx, 'hat:ribbon', () => {
    const g = ctx.createLinearGradient(0, -0.34, 0, 0.34);
    g.addColorStop(0, '#FFB3D0');
    g.addColorStop(1, '#FF6FA3');
    return g;
  });
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(0, 0.02);
    ctx.quadraticCurveTo(s * 0.12, 0.34, s * 0.3, 0.4);
    ctx.lineTo(s * 0.26, 0.24);
    ctx.lineTo(s * 0.4, 0.2);
    ctx.quadraticCurveTo(s * 0.22, 0.12, 0, 0.02);
    ctx.closePath();
    fillStroke(ctx, '#FF86B2', outline, lw * 0.9);
  }
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(s * 0.12, -0.32, s * 0.5, -0.38, s * 0.5, -0.06);
    ctx.bezierCurveTo(s * 0.5, 0.26, s * 0.16, 0.2, 0, 0);
    ctx.closePath();
    fillStroke(ctx, fill, outline, lw * 0.9);
    ctx.fillStyle = 'rgba(255,255,255,.65)';
    ellipse(ctx, s * 0.3, -0.16, 0.09, 0.04, s * -0.3);
    ctx.fill();
  }
  ellipse(ctx, 0, 0, 0.12, 0.14);
  fillStroke(ctx, '#FF86B2', outline, lw * 0.9);
  ctx.fillStyle = 'rgba(255,255,255,.7)';
  circle(ctx, -0.03, -0.05, 0.035);
  ctx.fill();
}

function drawStarClip(ctx: Ctx, t: number, lw: number): void {
  // Little rainbow comet tail, then the star itself.
  const tail = ['#FFB3D0', '#FFE08A', '#A8E8D0'];
  tail.forEach((c, i) => {
    ctx.strokeStyle = c;
    ctx.lineWidth = 0.075;
    ctx.beginPath();
    ctx.moveTo(-0.04, 0.02 + i * 0.07);
    ctx.quadraticCurveTo(-0.24, -0.06 + i * 0.07, -0.46, 0.06 + i * 0.08);
    ctx.stroke();
  });
  const fill = cachedGradient(ctx, 'hat:clip', () => {
    const g = ctx.createLinearGradient(0, -0.3, 0, 0.3);
    g.addColorStop(0, '#FFF3AE');
    g.addColorStop(1, '#FFC94D');
    return g;
  });
  starPath(ctx, 0.04, 0.02, 0.36, 0.58, 0.18);
  fillStroke(ctx, fill, '#B5782C', lw * 0.9);
  ctx.fillStyle = 'rgba(255,255,255,.85)';
  ellipse(ctx, -0.04, -0.1, 0.075, 0.04, -0.5);
  ctx.fill();
  const tw = Math.max(0, Math.sin(t * 3));
  sparklePath(ctx, 0.32, -0.24, 0.05 + tw * 0.12);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
}

function drawStrawberryLeaf(ctx: Ctx, lw: number): void {
  const outline = '#3F7A48';
  ctx.beginPath();
  ctx.moveTo(-0.01, -0.02);
  ctx.quadraticCurveTo(0.0, -0.24, 0.15, -0.3);
  ctx.strokeStyle = outline;
  ctx.lineWidth = 0.12 + lw * 1.6;
  ctx.stroke();
  ctx.strokeStyle = '#8FD67C';
  ctx.lineWidth = 0.12;
  ctx.stroke();
  const fill = cachedGradient(ctx, 'hat:leaf', () => {
    const g = ctx.createLinearGradient(0, -0.1, 0, 0.36);
    g.addColorStop(0, '#A9E68E');
    g.addColorStop(1, '#5FBE6A');
    return g;
  });
  const leaves: [number, number][] = [
    [-1.32, 0.56],
    [1.32, 0.56],
    [-0.66, 0.5],
    [0.66, 0.5],
    [0, 0.44],
  ];
  for (const [rot, len] of leaves) {
    ctx.save();
    ctx.rotate(rot);
    ctx.beginPath();
    ctx.moveTo(-0.05, -0.06);
    ctx.bezierCurveTo(-0.22, len * 0.4, -0.1, len * 0.8, 0, len);
    ctx.bezierCurveTo(0.1, len * 0.8, 0.22, len * 0.4, 0.05, -0.06);
    ctx.closePath();
    fillStroke(ctx, fill, outline, lw * 0.9);
    ctx.strokeStyle = 'rgba(255,255,255,.5)';
    ctx.lineWidth = lw * 0.8;
    ctx.beginPath();
    ctx.moveTo(0, len * 0.22);
    ctx.lineTo(0, len * 0.66);
    ctx.stroke();
    ctx.restore();
  }
}

const FLOWERS: readonly [number, string, string, number][] = [
  [-0.84, '#FFD1E3', '#FFC94D', 0.13],
  [0.84, '#CFE6FF', '#FFE28A', 0.13],
  [-0.44, '#FFF2B8', '#FF9EB5', 0.155],
  [0.44, '#E0CCFF', '#FFE28A', 0.155],
  [0, '#FF9EC2', '#FFF3B8', 0.19],
];

function drawFlowerCrown(ctx: Ctx, lw: number): void {
  // Vine follows the curve of the head.
  const at = (a: number): [number, number] => [Math.sin(a) * 0.72, 0.8 - Math.cos(a) * 0.8];
  ctx.strokeStyle = '#7CC58A';
  ctx.lineWidth = 0.08;
  ctx.beginPath();
  for (let i = 0; i <= 12; i++) {
    const [x, y] = at(-0.98 + (i / 12) * 1.96);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  for (const a of [-0.64, -0.22, 0.22, 0.64]) {
    const [x, y] = at(a);
    ellipse(ctx, x, y - 0.06, 0.055, 0.12, a + 0.5);
    fillStroke(ctx, '#A6E3A0', '#5B9D6C', lw * 0.6);
  }
  for (const [a, petal, core, r] of FLOWERS) {
    const [x, y] = at(a);
    // Petals first as one outlined blob so there are no seams between them.
    ctx.fillStyle = '#A8617C';
    for (let i = 0; i < 5; i++) {
      const p = (i / 5) * TAU - Math.PI / 2;
      circle(ctx, x + Math.cos(p) * r * 0.62, y + Math.sin(p) * r * 0.62, r * 0.56 + lw * 0.55);
      ctx.fill();
    }
    ctx.fillStyle = petal;
    for (let i = 0; i < 5; i++) {
      const p = (i / 5) * TAU - Math.PI / 2;
      circle(ctx, x + Math.cos(p) * r * 0.62, y + Math.sin(p) * r * 0.62, r * 0.56);
      ctx.fill();
    }
    ctx.fillStyle = core;
    circle(ctx, x, y, r * 0.42);
    ctx.fill();
  }
}

function drawCrown(ctx: Ctx, t: number, lw: number): void {
  const fill = cachedGradient(ctx, 'hat:crown', () => {
    const g = ctx.createLinearGradient(-0.4, -0.45, 0.4, 0.15);
    g.addColorStop(0, '#FFF2A6');
    g.addColorStop(0.55, '#FFD254');
    g.addColorStop(1, '#FFB13D');
    return g;
  });
  const outline = '#A8682A';
  ctx.beginPath();
  ctx.moveTo(-0.42, 0.06);
  ctx.lineTo(-0.5, -0.36);
  ctx.quadraticCurveTo(-0.34, -0.14, -0.23, -0.16);
  ctx.quadraticCurveTo(-0.08, -0.3, 0, -0.52);
  ctx.quadraticCurveTo(0.08, -0.3, 0.23, -0.16);
  ctx.quadraticCurveTo(0.34, -0.14, 0.5, -0.36);
  ctx.lineTo(0.42, 0.06);
  ctx.quadraticCurveTo(0, 0.2, -0.42, 0.06);
  ctx.closePath();
  fillStroke(ctx, fill, outline, lw);
  const tips: [number, number, string][] = [
    [-0.5, -0.38, '#FF9EC4'],
    [0, -0.55, '#97DBFF'],
    [0.5, -0.38, '#C6A6FF'],
  ];
  for (const [x, y, c] of tips) {
    circle(ctx, x, y, 0.075);
    fillStroke(ctx, c, outline, lw * 0.8);
  }
  heartPath(ctx, 0, -0.04, 0.1);
  fillStroke(ctx, '#FF6F9F', outline, lw * 0.6);
  ctx.fillStyle = 'rgba(255,255,255,.75)';
  ellipse(ctx, -0.29, -0.06, 0.05, 0.08, 0.15);
  ctx.fill();
  sparklePath(ctx, 0.3, -0.12, 0.05 + 0.09 * Math.max(0, Math.sin(t * 2.6 + 1)));
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
}

/** Glowing golden ring, shared by the halo hat and the angel critter. */
export function drawHaloRing(
  ctx: Ctx,
  rx: number,
  ry: number,
  t: number,
  lw: number,
): void {
  const glow = 0.3 + 0.12 * Math.sin(t * 3);
  ellipse(ctx, 0, 0, rx, ry);
  ctx.strokeStyle = `rgba(255,232,130,${glow})`;
  ctx.lineWidth = 0.24;
  ctx.stroke();
  ctx.strokeStyle = '#D9983F';
  ctx.lineWidth = 0.09 + lw * 1.3;
  ctx.stroke();
  ctx.strokeStyle = '#FFE070';
  ctx.lineWidth = 0.09;
  ctx.stroke();
  // Highlight travelling round the ring.
  const a = t * 1.8;
  ctx.beginPath();
  ctx.ellipse(0, 0, rx, ry, 0, a, a + 0.9);
  ctx.strokeStyle = 'rgba(255,255,255,.95)';
  ctx.lineWidth = 0.05;
  ctx.stroke();
}
