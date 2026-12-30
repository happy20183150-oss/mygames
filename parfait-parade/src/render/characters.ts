import type { BuddyFollower, CharacterId, ExpressionState, WeaponId } from '../shared';
import { BUDDY_PALETTES, CHARACTER_PALETTES, FEVER_RAINBOW, INK, darken, rainbowAt, withAlpha } from './palette';
import {
  TAU,
  bow,
  cherry,
  crown,
  drawFace,
  ellipse,
  getSprite,
  glow,
  gloss,
  groundShadow,
  heartPath,
  isBlinking,
  jellyGrad,
  mochi,
  paint,
  rrect,
  scallopPath,
  stamp,
  starPath,
  strawberry,
  twinklePath,
  vGrad,
} from './draw';
import type { Ctx } from './draw';

export interface CharacterDrawOptions {
  x: number;
  y: number;
  /** 1 = about 64 world units tall. */
  scale: number;
  time: number;
  expression: ExpressionState;
  facingAngle?: number;
  walkPhase?: number;
  /** 0..1 how fast the character is travelling. */
  speed?: number;
  dashing?: boolean;
  hitFlash?: number;
  alpha?: number;
  shadowColor?: string;
  shadowAlpha?: number;
  /** Portraits skip the cushion and ground shadow. */
  bust?: boolean;
  seed?: number;
}

function cushion(ctx: Ctx, time: number, lean: number): void {
  ctx.save();
  ctx.translate(0, 25);
  ctx.rotate(lean * 0.4);
  // Ruffled skirt: two offset rows of cream frills.
  scallopPath(ctx, 0, 3.4, 24, 8.6, 13, 2.5, Math.sin(time * 1.6) * 0.05);
  paint(ctx, vGrad(ctx, -6, 14, '#ffd3e2', '#ff9dbf', '#f0759f'), 2);
  scallopPath(ctx, 0, 0.4, 22, 7.2, 12, 2, 0.2);
  paint(ctx, vGrad(ctx, -8, 9, '#ffffff', '#fff1f5', '#ffd3e0'), 1.6);
  ellipse(ctx, 0, -1.8, 19.5, 6);
  paint(ctx, vGrad(ctx, -8, 5, '#ffb9d1', '#ff8fb5'), 1.4);
  ctx.fillStyle = 'rgba(255,255,255,.62)';
  ellipse(ctx, -10.5, -3.6, 5, 1.3, -0.16);
  ctx.fill();
  for (const d of [-1, 1]) {
    heartPath(ctx, d * 13.5, 6.8, 2.1);
    ctx.fillStyle = '#ff6d9c';
    ctx.fill();
  }
  strawberry(ctx, 0, 7.6, 4.4, 1.3);
  ctx.restore();
}

function paws(ctx: Ctx, color: string, shade: string, swing: number, y = 14): void {
  for (const d of [-1, 1]) {
    ctx.save();
    ctx.translate(d * 11.6, y);
    ctx.rotate(d * (-0.5 + swing * 0.5));
    ellipse(ctx, 0, 1.6, 3.9, 5);
    paint(ctx, vGrad(ctx, -4, 7, color, shade), 1.8);
    ctx.restore();
  }
}

function milfy(ctx: Ctx, o: CharacterDrawOptions, sway: number, bob: number): void {
  const p = CHARACTER_PALETTES.milfy;
  // Lop ears: rise from the crown, then flop outward clear of the cheeks
  for (const d of [-1, 1]) {
    ctx.save();
    ctx.translate(d * 9, -20);
    ctx.rotate(d * bob * 0.05 - sway * 0.16 + (d < 0 ? 0.08 : -0.02));
    ctx.beginPath();
    ctx.moveTo(-d * 5, 2);
    ctx.bezierCurveTo(-d * 1, -17, d * 21, -20, d * 23.5, 3);
    ctx.bezierCurveTo(d * 25, 15, d * 25, 28, d * 18, 28.6);
    ctx.bezierCurveTo(d * 11, 29, d * 12, 15, d * 11, 7);
    ctx.quadraticCurveTo(d * 9, 2, d * 3, 6);
    ctx.closePath();
    paint(ctx, vGrad(ctx, -14, 28, p.light, p.base, p.shade), 2.3);
    ctx.beginPath();
    ctx.moveTo(d * 13.6, -4);
    ctx.bezierCurveTo(d * 20.6, -2, d * 21.6, 22, d * 18, 24);
    ctx.bezierCurveTo(d * 13.8, 22, d * 16.4, 6, d * 13.6, -4);
    ctx.fillStyle = '#ff9fc0';
    ctx.fill();
    ctx.restore();
  }
  mochi(ctx, 0, 14, 23, 22);
  paint(ctx, vGrad(ctx, 4, 25, '#ffffff', p.shade), 2);
  // Pâtissier apron
  ctx.beginPath();
  ctx.moveTo(-7.4, 9);
  ctx.lineTo(7.4, 9);
  ctx.quadraticCurveTo(10.6, 18, 8.4, 22.5);
  ctx.quadraticCurveTo(0, 26, -8.4, 22.5);
  ctx.quadraticCurveTo(-10.6, 18, -7.4, 9);
  paint(ctx, vGrad(ctx, 8, 24, '#ffabc8', '#ff7ba9'), 1.6);
  heartPath(ctx, 0, 17.6, 3);
  ctx.fillStyle = '#fff';
  ctx.fill();
  paws(ctx, '#ffffff', p.shade, bob);
  mochi(ctx, 0, -7, 42, 34);
  paint(ctx, jellyGrad(ctx, 0, -8, 23, p.light, p.base, p.shade), 2.4);
  drawFace(ctx, o.expression, faceOpts(o, { gap: 8.4, eye: 4.4, y: -4.4, mouthY: 5.4, catMouth: true, iris: '#d6457d', lashes: true }));
  // Tilted strawberry beret
  ctx.save();
  ctx.translate(-6.4, -21.6);
  ctx.rotate(-0.3 - sway * 0.05);
  ctx.beginPath();
  ctx.moveTo(-14.5, 3);
  ctx.bezierCurveTo(-18, -9, -7, -14, 1, -13);
  ctx.bezierCurveTo(12, -13, 18, -5, 14.6, 3);
  ctx.quadraticCurveTo(0, 8.4, -14.5, 3);
  ctx.closePath();
  paint(ctx, jellyGrad(ctx, 0, -4, 17, '#ff9ebb', '#ff5583', '#de2f60'), 2.2);
  ctx.fillStyle = '#ffeaa8';
  for (const [sx, sy] of [
    [-9.5, -2],
    [-3.6, -1],
    [4, -1.4],
    [10, -2.4],
    [-6, -7],
    [7, -6.8],
  ]) {
    ellipse(ctx, sx, sy, 0.8, 1.25, 0.2);
    ctx.fill();
  }
  ctx.beginPath();
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU - 0.4;
    ctx.moveTo(0, -11.6);
    ctx.quadraticCurveTo(Math.cos(a) * 5, -12.6 + Math.sin(a) * 3, Math.cos(a + 0.4) * 8, -11 + Math.sin(a + 0.4) * 3.6);
    ctx.quadraticCurveTo(Math.cos(a + 0.9) * 4.6, -11 + Math.sin(a + 0.9) * 2, 0, -11.6);
  }
  paint(ctx, '#84dc93', 1.3, '#3f7f5c');
  ctx.beginPath();
  ctx.moveTo(0, -12);
  ctx.quadraticCurveTo(1, -16, 4, -17);
  ctx.lineWidth = 2.6;
  ctx.strokeStyle = '#4f9a68';
  ctx.stroke();
  gloss(ctx, -8, -8.6, 3.2, 1.6, -0.6, 0.82);
  ctx.restore();
  bow(ctx, 14.6, -19.6, 6.2, '#ff86b4', 0.42 + sway * 0.1);
}

function pomupomu(ctx: Ctx, o: CharacterDrawOptions, sway: number, bob: number): void {
  const p = CHARACTER_PALETTES.pomupomu;
  const flap = Math.sin(o.time * 9) * 0.16 * (0.4 + (o.speed ?? 0)) + bob * 0.1;
  for (const d of [-1, 1]) {
    ctx.save();
    ctx.translate(d * 20.5, 4);
    ctx.rotate(d * (0.5 - flap * 2));
    ctx.beginPath();
    ctx.moveTo(-d * 3, -6);
    ctx.bezierCurveTo(d * 9, -8, d * 13, 2, d * 8.6, 7.6);
    ctx.quadraticCurveTo(d * 7, 4.6, d * 5.6, 8.6);
    ctx.quadraticCurveTo(d * 3.6, 5.6, d * 1.6, 8.4);
    ctx.quadraticCurveTo(-d * 4, 4, -d * 3, -6);
    ctx.closePath();
    paint(ctx, vGrad(ctx, -7, 9, p.base, p.shade), 2);
    ctx.restore();
  }
  for (const d of [-1, 1]) {
    ellipse(ctx, d * 7, 23.4, 5, 2.7);
    paint(ctx, '#ff9d4f', 1.6);
  }
  // Pudding body with a wobbling waist
  const w = 1 + bob * 0.03;
  ctx.beginPath();
  ctx.moveTo(-15.5 / w, -19);
  ctx.quadraticCurveTo(0, -23.5, 15.5 / w, -19);
  ctx.bezierCurveTo(19, -10, 24 * w, 5, 24.4 * w, 14);
  ctx.bezierCurveTo(24.4 * w, 22, 14, 24.4, 0, 24.4);
  ctx.bezierCurveTo(-14, 24.4, -24.4 * w, 22, -24.4 * w, 14);
  ctx.bezierCurveTo(-24 * w, 5, -19, -10, -15.5 / w, -19);
  ctx.closePath();
  paint(ctx, jellyGrad(ctx, 0, 0, 27, p.light, p.base, p.shade), 2.4);
  ctx.fillStyle = 'rgba(255,255,255,.4)';
  ellipse(ctx, 0, 17, 13, 5.6);
  ctx.fill();
  // Caramel cap
  ctx.beginPath();
  ctx.moveTo(-15.6, -18.6);
  ctx.bezierCurveTo(-11, -28, 11, -28, 15.6, -18.6);
  ctx.bezierCurveTo(18.6, -13, 18.4, -6.6, 15.8, -6.6);
  ctx.bezierCurveTo(12.6, -6.6, 13.4, -12.4, 10, -12.4);
  ctx.bezierCurveTo(6.8, -12.4, 7.6, -9, 4.4, -9);
  ctx.bezierCurveTo(1.2, -9, 1.6, -13, -1.8, -13);
  ctx.bezierCurveTo(-5.4, -13, -4.6, -5.6, -8.2, -5.6);
  ctx.bezierCurveTo(-11.8, -5.6, -10.6, -11.6, -13.4, -11);
  ctx.bezierCurveTo(-18.6, -10, -18, -15, -15.6, -18.6);
  ctx.closePath();
  paint(ctx, vGrad(ctx, -26, -6, '#d98a45', '#b3642b', '#8f4520'), 2.2);
  gloss(ctx, -8.4, -19.6, 4.6, 1.8, -0.35, 0.8);
  ctx.fillStyle = 'rgba(255,220,170,.55)';
  ellipse(ctx, 8, -17.4, 3.4, 1.2, 0.4);
  ctx.fill();
  // Tuft
  ctx.save();
  ctx.translate(0, -24.6);
  ctx.rotate(-sway * 0.3 + Math.sin(o.time * 5) * 0.08);
  for (const a of [-0.62, 0.62, 0]) {
    ctx.save();
    ctx.rotate(a);
    ctx.beginPath();
    ctx.moveTo(-2.2, 1);
    ctx.quadraticCurveTo(-3.4, -6, 0, -10 + Math.abs(a) * 3);
    ctx.quadraticCurveTo(3.4, -6, 2.2, 1);
    ctx.closePath();
    paint(ctx, vGrad(ctx, -9, 1, '#fff2a8', '#ffd05a'), 1.7);
    ctx.restore();
  }
  ctx.restore();
  drawFace(ctx, o.expression, faceOpts(o, { gap: 9, eye: 4.3, y: 1.4, iris: '#b5602a', blush: '#ff8f5c', noMouth: true, blushGap: 15 }));
  const open = o.expression === 'excited' || o.expression === 'bliss' || o.expression === 'surprised' ? 2.4 : 0.4;
  if (open > 1) {
    ellipse(ctx, 0, 7.6, 3, 1.6 + open * 0.7);
    paint(ctx, '#c2455f', 1.4);
  }
  ctx.beginPath();
  ctx.moveTo(-4, 5.2);
  ctx.quadraticCurveTo(0, 1.6, 4, 5.2);
  ctx.quadraticCurveTo(0, 9, -4, 5.2);
  ctx.closePath();
  paint(ctx, vGrad(ctx, 3, 8, '#ffc36b', '#ff9340'), 1.5);
}

function luna(ctx: Ctx, o: CharacterDrawOptions, sway: number, bob: number): void {
  const p = CHARACTER_PALETTES.luna;
  // Starry tail
  ctx.save();
  ctx.translate(12, 17);
  const wag = Math.sin(o.time * 3.2) * 0.22 - sway * 0.2;
  ctx.rotate(wag);
  ctx.beginPath();
  ctx.moveTo(0, 3);
  ctx.bezierCurveTo(13, 6, 17, -4, 14, -13);
  ctx.lineWidth = 9.6;
  ctx.strokeStyle = INK;
  ctx.stroke();
  ctx.lineWidth = 5.6;
  ctx.strokeStyle = p.base;
  ctx.stroke();
  glow(ctx, 14, -17, 12, '#fff0a0', 0.65);
  starPath(ctx, 14, -17, 7.6, 5, 0.56, -Math.PI / 2 + wag);
  paint(ctx, vGrad(ctx, -25, -10, '#fff8c4', '#ffd451'), 1.8);
  gloss(ctx, 12.2, -19.2, 1.5, 0.9, -0.5, 0.95);
  ctx.restore();
  // Ears sit behind the head
  for (const d of [-1, 1]) {
    ctx.save();
    ctx.translate(d * 13.4, -18);
    ctx.rotate(d * (0.18 + bob * 0.05) - sway * 0.08);
    ctx.beginPath();
    ctx.moveTo(-8.4, 6);
    ctx.quadraticCurveTo(-6.4, -10, d * 1.4 - 1, -15);
    ctx.quadraticCurveTo(d * 1.4, -16.6, d * 1.4 + 1, -15);
    ctx.quadraticCurveTo(6.4, -10, 8.4, 6);
    ctx.closePath();
    paint(ctx, vGrad(ctx, -16, 6, p.light, p.base), 2.2);
    ctx.beginPath();
    ctx.moveTo(-4.4, 4);
    ctx.quadraticCurveTo(-3.6, -6, d, -9.6);
    ctx.quadraticCurveTo(3.8, -6, 4.4, 4);
    ctx.closePath();
    ctx.fillStyle = '#ffb3d4';
    ctx.fill();
    ctx.restore();
  }
  mochi(ctx, 0, 14, 22, 22);
  paint(ctx, vGrad(ctx, 4, 25, p.light, p.shade), 2);
  ellipse(ctx, 0, 17.4, 6, 6);
  ctx.fillStyle = 'rgba(255,255,255,.62)';
  ctx.fill();
  paws(ctx, p.light, p.shade, bob);
  mochi(ctx, 0, -7, 43, 33);
  paint(ctx, jellyGrad(ctx, 0, -8, 23, p.light, p.base, p.shade), 2.4);
  // Muzzle + forehead star
  ctx.fillStyle = 'rgba(255,255,255,.55)';
  ellipse(ctx, 0, 2.6, 8, 4.8);
  ctx.fill();
  starPath(ctx, 0, -16.4, 4, 5, 0.54);
  paint(ctx, '#fff3a3', 1.2, '#7a68c4');
  drawFace(ctx, o.expression, faceOpts(o, { gap: 9, eye: 4.5, y: -4.6, mouthY: 6, catMouth: true, iris: '#3e8fe0', blush: '#ff8cc0' }));
  ctx.beginPath();
  ctx.moveTo(-1.7, -0.7);
  ctx.quadraticCurveTo(0, -1.7, 1.7, -0.7);
  ctx.quadraticCurveTo(0.8, 1.2, 0, 1.2);
  ctx.quadraticCurveTo(-0.8, 1.2, -1.7, -0.7);
  ctx.fillStyle = '#ff7fa9';
  ctx.fill();
  ctx.strokeStyle = withAlpha(INK, 0.55);
  ctx.lineWidth = 1;
  for (const d of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(d * 18, 0.4);
    ctx.lineTo(d * 25, -1.4 + bob);
    ctx.moveTo(d * 18, 3.4);
    ctx.lineTo(d * 24.6, 4.2 + bob);
    ctx.stroke();
  }
  // Collar + crescent bell
  ctx.beginPath();
  ctx.moveTo(-10, 9);
  ctx.quadraticCurveTo(0, 14.4, 10, 9);
  ctx.lineWidth = 5;
  ctx.strokeStyle = INK;
  ctx.stroke();
  ctx.lineWidth = 2.6;
  ctx.strokeStyle = '#6f7be8';
  ctx.stroke();
  ctx.save();
  ctx.translate(0, 14.4);
  ctx.rotate(Math.sin(o.time * 6) * 0.14 - sway * 0.2);
  ctx.beginPath();
  ctx.arc(0, 0, 4.8, -0.9, Math.PI + 0.9 + 1.2);
  ctx.arc(1.4, -2.4, 3.4, Math.PI + 1.2, -0.3, true);
  ctx.closePath();
  paint(ctx, vGrad(ctx, -4, 5, '#fff5b8', '#ffc83d'), 1.4);
  ctx.restore();
}

function sugar(ctx: Ctx, o: CharacterDrawOptions, sway: number, bob: number): void {
  const p = CHARACTER_PALETTES.sugar;
  const mane = ['#ffaacb', '#ffd0a1', '#fff0a0', '#b0f0d0', '#a9dcff', '#d3baff'];
  // Tail
  ctx.save();
  ctx.translate(-12, 16);
  ctx.rotate(Math.sin(o.time * 2.8) * 0.16 + sway * 0.2);
  for (let i = 4; i >= 0; i--) {
    ellipse(ctx, -4 - i * 2.7, 2 - i * 3.3 + Math.sin(o.time * 3 + i) * 0.6, 6.2 - i * 0.55, 5.6 - i * 0.5);
    paint(ctx, mane[(i + 2) % 6], 1.8);
  }
  ctx.restore();
  // Back mane puffs
  for (let i = 0; i < 6; i++) {
    const a = -2.5 + i * 0.3;
    const wob = Math.sin(o.time * 2.6 + i) * 0.7;
    ellipse(ctx, 15 + i * 1.8 - (i > 3 ? (i - 3) * 2.6 : 0) + sway * 1.4, -20 + i * 6.4 + wob, 7.6 + Math.cos(a) * 0.6, 6.8);
    paint(ctx, jellyGrad(ctx, 15 + i * 1.6, -22 + i * 6.4, 9, '#ffffff', mane[i], darken(mane[i], 0.12)), 1.9);
  }
  for (const d of [-1, 1]) {
    ctx.save();
    ctx.translate(d * 14, -20);
    ctx.rotate(d * (0.42 + bob * 0.06));
    ctx.beginPath();
    ctx.moveTo(-4.6, 4);
    ctx.quadraticCurveTo(-5, -7, 0, -10.6);
    ctx.quadraticCurveTo(5, -7, 4.6, 4);
    ctx.closePath();
    paint(ctx, vGrad(ctx, -10, 4, p.light, p.base), 2);
    ctx.beginPath();
    ctx.moveTo(-2, 2.4);
    ctx.quadraticCurveTo(-2.2, -4, 0, -6.4);
    ctx.quadraticCurveTo(2.2, -4, 2, 2.4);
    ctx.fillStyle = '#ffc1dc';
    ctx.fill();
    ctx.restore();
  }
  mochi(ctx, 0, 14, 23, 22);
  paint(ctx, vGrad(ctx, 4, 25, p.light, p.shade), 2);
  paws(ctx, p.light, p.shade, bob);
  for (const d of [-1, 1]) {
    ellipse(ctx, d * 12.4, 18.6, 3, 1.9);
    ctx.fillStyle = '#c9a5f5';
    ctx.fill();
  }
  mochi(ctx, 0, -7, 41, 34);
  paint(ctx, jellyGrad(ctx, 0, -8, 23, p.light, p.base, p.shade), 2.4);
  ellipse(ctx, 0, 4.2, 10, 5.2);
  ctx.fillStyle = 'rgba(255,205,226,.6)';
  ctx.fill();
  drawFace(ctx, o.expression, faceOpts(o, { gap: 8.8, eye: 4.4, y: -4.6, mouthY: 7, iris: '#8d5ee0', lashes: true, blush: '#ff94c8' }));
  // Pearlescent spiral horn
  ctx.save();
  ctx.translate(0, -21.4);
  ctx.rotate(-sway * 0.05);
  glow(ctx, 0, -9, 15, '#fff2b0', 0.5);
  ctx.beginPath();
  ctx.moveTo(-5, 1.4);
  ctx.quadraticCurveTo(-2, -12, -0.7, -17.6);
  ctx.quadraticCurveTo(0, -19, 0.7, -17.6);
  ctx.quadraticCurveTo(2, -12, 5, 1.4);
  ctx.quadraticCurveTo(0, 3.6, -5, 1.4);
  ctx.closePath();
  const hg = ctx.createLinearGradient(-4, -18, 4, 2);
  ['#fffbe0', '#ffe49a', '#ffc4de', '#cdbcff', '#a8ecff'].forEach((c, i) => hg.addColorStop(i / 4, c));
  paint(ctx, hg, 2);
  ctx.strokeStyle = 'rgba(255,255,255,.92)';
  ctx.lineWidth = 1.3;
  for (let i = 0; i < 4; i++) {
    const hw = 3.9 - i * 0.85;
    ctx.beginPath();
    ctx.moveTo(-hw, -1.6 - i * 4);
    ctx.quadraticCurveTo(0, -1 - i * 4, hw, -4 - i * 4);
    ctx.stroke();
  }
  ctx.restore();
  // Fringe puffs
  const fringe: Array<[number, number, number, number]> = [
    [-13, -18.4, 5.8, 0],
    [-7.4, -20.6, 6.2, 1],
    [6.8, -20.4, 5.6, 3],
    [12.6, -18.4, 6, 4],
  ];
  for (const [fx, fy, fr, ci] of fringe) {
    ellipse(ctx, fx, fy, fr, fr * 0.9);
    paint(ctx, jellyGrad(ctx, fx, fy, fr, '#ffffff', mane[ci], darken(mane[ci], 0.1)), 1.8);
  }
  const tw = 0.7 + Math.sin(o.time * 4.4) * 0.3;
  twinklePath(ctx, 4.4, -40, 4.4 * tw);
  paint(ctx, '#ffffff', 0.8, '#ffcf63');
  twinklePath(ctx, 24, -26, 3 * (1.3 - tw));
  paint(ctx, '#ffffff', 0.6, '#b693ff');
}

function faceOpts(
  o: CharacterDrawOptions,
  base: Parameters<typeof drawFace>[2],
): Parameters<typeof drawFace>[2] {
  const a = o.facingAngle ?? Math.PI / 2;
  const s = 0.35 + 0.65 * Math.min(1, o.speed ?? 0);
  return {
    ...base,
    // Faces drawn mirrored need the horizontal gaze un-mirrored.
    lookX: Math.abs(Math.cos(a)) * s,
    lookY: Math.sin(a) * s,
    blink: isBlinking(o.time, o.seed ?? 1),
    spin: o.time * 5,
  };
}

const CHARACTER_ART: Record<CharacterId, (ctx: Ctx, o: CharacterDrawOptions, sway: number, bob: number) => void> = {
  milfy,
  pomupomu,
  luna,
  sugar,
};

/** Shared offscreen used only for the brief frames when the hero flashes white. */
let flashLayer: { canvas: HTMLCanvasElement; ctx: Ctx } | null = null;

export function drawCharacter(ctx: Ctx, id: CharacterId, o: CharacterDrawOptions): void {
  const t = o.time;
  const speed = Math.min(1, o.speed ?? 0);
  const facing = o.facingAngle ?? Math.PI / 2;
  const dirX = Math.cos(facing);
  const flip = dirX < -0.15 ? -1 : 1;
  const phase = o.walkPhase ?? t * 4;
  const bob = Math.sin(phase * (speed > 0.1 ? 1 : 0.6) + (o.seed ?? 0));
  const hover = Math.sin(t * 2.4 + (o.seed ?? 0) * 2) * 1.8;
  const lean = dirX * flip * speed * 0.14 + (o.dashing ? 0.22 : 0);
  const sway = speed * Math.abs(dirX) + (o.dashing ? 0.9 : 0) + Math.sin(t * 2.1) * 0.12;
  // Volume-preserving squash & stretch
  const sq = bob * (0.028 + speed * 0.045) + (o.dashing ? -0.13 : 0);
  const s = o.scale;

  ctx.save();
  ctx.globalAlpha *= o.alpha ?? 1;
  if (!o.bust) groundShadow(ctx, o.x, o.y + 33 * s, 23 * s * (1 - hover * 0.02), o.shadowColor ?? '#a34e78', o.shadowAlpha ?? 0.3);

  const flash = o.hitFlash ?? 0;
  const render = (c: Ctx): void => {
    c.save();
    c.scale(flip, 1);
    c.translate(0, hover - 2);
    if (!o.bust) cushion(c, t, lean);
    c.translate(0, 22);
    c.rotate(lean);
    c.scale(1 + sq, 1 - sq);
    c.translate(0, -22 - Math.max(0, bob) * 1.6);
    CHARACTER_ART[id](c, o, sway, bob);
    c.restore();
  };

  ctx.translate(o.x, o.y);
  ctx.scale(s, s);
  if (flash > 0.02) {
    if (!flashLayer) {
      const canvas = document.createElement('canvas');
      canvas.width = 360;
      canvas.height = 360;
      const c = canvas.getContext('2d');
      if (c) flashLayer = { canvas, ctx: c };
    }
    if (flashLayer) {
      const c = flashLayer.ctx;
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalCompositeOperation = 'source-over';
      c.clearRect(0, 0, 360, 360);
      c.setTransform(3, 0, 0, 3, 180, 190);
      render(c);
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalCompositeOperation = 'source-atop';
      c.fillStyle = `rgba(255,104,150,${Math.min(0.62, 0.2 + flash * 1.6)})`;
      c.fillRect(0, 0, 360, 360);
      ctx.drawImage(flashLayer.canvas, -60, -190 / 3, 120, 120);
    }
  } else {
    render(ctx);
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Parade buddies
// ---------------------------------------------------------------------------

function buddyArt(ctx: Ctx, id: WeaponId, expr: ExpressionState, blink: boolean): void {
  const p = BUDDY_PALETTES[id];
  const face = (gap: number, eye: number, y: number, extra: Partial<Parameters<typeof drawFace>[2]> = {}): void =>
    drawFace(ctx, expr, { gap, eye, y, blink, spin: 0.6, ...extra });
  for (const d of [-1, 1]) {
    ellipse(ctx, d * 5, 12.4, 3.2, 2.2);
    paint(ctx, p.shade, 1.4);
  }
  switch (id) {
    case 'strawberry_wand':
      strawberry(ctx, 0, 0.6, 12.4, 2);
      face(4.6, 2.6, 0.6, { iris: '#ff9ab5', blush: '#ffd0dc' });
      break;
    case 'pudding_bomb':
      ctx.beginPath();
      ctx.moveTo(-8.4, -9);
      ctx.quadraticCurveTo(0, -12, 8.4, -9);
      ctx.bezierCurveTo(11, -2, 13.6, 4, 13.4, 8);
      ctx.bezierCurveTo(13, 13, -13, 13, -13.4, 8);
      ctx.bezierCurveTo(-13.6, 4, -11, -2, -8.4, -9);
      ctx.closePath();
      paint(ctx, jellyGrad(ctx, 0, 1, 14, p.light, p.base, p.shade), 2);
      ctx.beginPath();
      ctx.moveTo(-8.6, -8.8);
      ctx.bezierCurveTo(-5, -14.4, 5, -14.4, 8.6, -8.8);
      ctx.bezierCurveTo(11, -4, 9.4, -1.6, 7.6, -2.6);
      ctx.bezierCurveTo(5.6, -4, 5.8, -5.6, 3.4, -5.4);
      ctx.bezierCurveTo(1, -5.2, 1.6, -2.4, -1, -2.8);
      ctx.bezierCurveTo(-3.4, -3.2, -3, -5.4, -5.2, -4.8);
      ctx.bezierCurveTo(-7.4, -4, -8, -1.4, -9.6, -3);
      ctx.bezierCurveTo(-10.8, -4.4, -9.8, -7, -8.6, -8.8);
      ctx.closePath();
      paint(ctx, vGrad(ctx, -13, -2, '#d08040', '#99502a'), 1.7);
      gloss(ctx, -4, -9.8, 2.4, 1, -0.4, 0.85);
      face(4.8, 2.6, 2.6, { iris: '#b5602a' });
      cherry(ctx, 1, -14.2, 3, 1.3);
      break;
    case 'macaron_boomerang':
      rrect(ctx, -13, 1.4, 26, 10.4, 6);
      paint(ctx, vGrad(ctx, 1, 12, p.base, p.shade), 2);
      scallopPath(ctx, 0, 0.6, 12.2, 2.4, 14, 0.9);
      paint(ctx, '#fff2f8', 1.4);
      ctx.beginPath();
      ctx.moveTo(-13, -0.6);
      ctx.bezierCurveTo(-14, -15, 14, -15, 13, -0.6);
      ctx.quadraticCurveTo(0, 2.4, -13, -0.6);
      ctx.closePath();
      paint(ctx, jellyGrad(ctx, 0, -5, 14, '#ffffff', p.base, p.shade), 2);
      gloss(ctx, -6, -8.4, 2.8, 1.3, -0.5, 0.92);
      face(4.6, 2.5, -4.4, { iris: '#3a9c7e', mouthY: 3.2 });
      bow(ctx, 8.4, -10.6, 4, p.accent, 0.4, 1.3);
      break;
    case 'whip_orbit':
      ctx.beginPath();
      ctx.moveTo(-12.6, 7);
      ctx.bezierCurveTo(-15, 1, -10, -1.4, -9.4, -2);
      ctx.bezierCurveTo(-11.4, -7, -5, -8, -4.6, -8.4);
      ctx.bezierCurveTo(-5, -13, 1, -13, 2.6, -17.4);
      ctx.bezierCurveTo(6, -13, 4.8, -10, 4.6, -8.4);
      ctx.bezierCurveTo(9.4, -8, 10.6, -5, 9.4, -2);
      ctx.bezierCurveTo(14, 0, 14.6, 4, 12.6, 7);
      ctx.bezierCurveTo(10, 13.4, -10, 13.4, -12.6, 7);
      ctx.closePath();
      paint(ctx, jellyGrad(ctx, 0, 0, 16, p.light, p.base, p.shade), 2);
      ctx.strokeStyle = withAlpha('#ef9dbd', 0.7);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-9, -2);
      ctx.quadraticCurveTo(0, 0.4, 7.4, -3);
      ctx.moveTo(-4.4, -8.6);
      ctx.quadraticCurveTo(0, -7, 3.6, -9.4);
      ctx.stroke();
      face(4.8, 2.6, 3.6, { iris: '#e0598b' });
      break;
    case 'ramune_beam':
      rrect(ctx, -9.6, -6, 19.2, 19, 7.4);
      paint(ctx, vGrad(ctx, -6, 13, '#e4fbff', '#9beaff', '#56c3ef'), 2);
      rrect(ctx, -4.6, -13, 9.2, 9, 3);
      paint(ctx, vGrad(ctx, -13, -4, '#e9fcff', '#a7ecff'), 1.8);
      ellipse(ctx, 0, -13.8, 4.4, 3.2);
      paint(ctx, jellyGrad(ctx, 0, -14, 4, '#ffffff', '#ffb4d8', '#f07fb6'), 1.6);
      ctx.fillStyle = 'rgba(255,255,255,.85)';
      ellipse(ctx, -6.2, 0, 1.3, 4);
      ctx.fill();
      for (const [bx, by, br] of [
        [6, 9.4, 1.2],
        [4, 6.6, 0.8],
        [-5, 9.6, 0.9],
      ]) {
        ellipse(ctx, bx, by, br, br);
        ctx.fill();
      }
      face(4, 2.5, 2, { iris: '#2f86d8' });
      ctx.beginPath();
      ctx.moveTo(10, -11);
      ctx.lineTo(6.6, -5.4);
      ctx.lineTo(9.6, -5.6);
      ctx.lineTo(8, -0.6);
      ctx.lineTo(13.4, -7.4);
      ctx.lineTo(10.2, -7.2);
      ctx.lineTo(13, -11);
      ctx.closePath();
      paint(ctx, '#ffe066', 1.3);
      break;
    case 'cotton_vortex':
      rrect(ctx, -1.7, 6, 3.4, 11, 1.6);
      paint(ctx, '#fff4e0', 1.4);
      scallopPath(ctx, 0, -1, 11, 10, 9, 2.5);
      paint(ctx, jellyGrad(ctx, 0, -1, 15, '#ffffff', p.base, p.shade), 2);
      ctx.strokeStyle = 'rgba(255,255,255,.85)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(-4.6, -6.6, 3.2, 2.4, 5.6);
      ctx.moveTo(9, -5);
      ctx.arc(6.2, -5.6, 2.8, 0.2, 3.2, true);
      ctx.stroke();
      face(4.6, 2.6, 0.4, { iris: '#8a53d8', blush: '#ff8fcb' });
      break;
  }
}

const buddySprite = (id: WeaponId, expr: ExpressionState, blink: boolean) =>
  getSprite(`bud:${id}:${expr}:${blink ? 1 : 0}`, 48, 48, (c) => buddyArt(c, id, expr, blink));

/** Static buddy portrait, also used as the weapon icon throughout the UI. */
export function drawBuddyIcon(ctx: Ctx, id: WeaponId, x: number, y: number, scale: number, evolved: boolean, time = 0): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  if (evolved) haloAndCrown(ctx, time, true);
  stamp(ctx, buddySprite(id, evolved ? 'excited' : 'happy', isBlinking(time, id.length)));
  if (evolved) haloAndCrown(ctx, time, false);
  ctx.restore();
}

function haloAndCrown(ctx: Ctx, time: number, behind: boolean): void {
  if (behind) {
    glow(ctx, 0, 0, 27, rainbowAt(time * 0.25), 0.55);
    ctx.lineWidth = 2;
    for (let i = 0; i < FEVER_RAINBOW.length; i++) {
      const a = time * 1.3 + (i / FEVER_RAINBOW.length) * TAU;
      ctx.beginPath();
      ctx.arc(0, 0, 19, a, a + 0.72);
      ctx.strokeStyle = FEVER_RAINBOW[i];
      ctx.stroke();
    }
    return;
  }
  crown(ctx, 0, -17.4 + Math.sin(time * 4) * 0.8, 13, '#ff6b9d', -0.06, 1.3);
  for (let i = 0; i < 3; i++) {
    const a = -time * 1.7 + (i / 3) * TAU;
    const r = 2.2 + Math.sin(time * 6 + i * 2) * 1.2;
    twinklePath(ctx, Math.cos(a) * 19, Math.sin(a) * 15, r + 1);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
  }
}

export function drawBuddy(ctx: Ctx, b: BuddyFollower, time: number, shadow = '#a34e78', shadowAlpha = 0.26): void {
  const hop = Math.abs(Math.sin(b.bouncePhase));
  const sq = (0.5 - hop) * 0.2;
  const flip = Math.cos(b.facingAngle) < -0.1 ? -1 : 1;
  groundShadow(ctx, b.x, b.y + 13, 12 - hop * 2.4, shadow, shadowAlpha);
  ctx.save();
  ctx.translate(b.x, b.y - hop * 7 + 12);
  if (b.evolved) {
    ctx.save();
    ctx.translate(0, -12);
    haloAndCrown(ctx, time, true);
    ctx.restore();
  }
  ctx.save();
  ctx.scale(flip * (1 + sq), 1 - sq);
  stamp(ctx, buddySprite(b.weaponId, b.expression, isBlinking(time, b.weaponId.length + b.id.length * 3)), 0, -12);
  ctx.restore();
  if (b.evolved) {
    ctx.translate(0, -12);
    haloAndCrown(ctx, time, false);
  }
  ctx.restore();
}
