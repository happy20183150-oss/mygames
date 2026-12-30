import type { BossEntity, BossKind, EnemyEntity, EnemyKind, ExpressionState } from '../shared';
import { CONFETTI, FEVER_RAINBOW, INK, darken, lighten, rainbowAt, withAlpha } from './palette';
import {
  TAU,
  bow,
  crown,
  drawFace,
  ellipse,
  getFlashSprite,
  getSprite,
  glow,
  gloss,
  groundShadow,
  hash,
  hGrad,
  heartPath,
  isBlinking,
  jellyGrad,
  makeCanvas,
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
import type { Ctx, Sprite } from './draw';

// All enemies are illustrated for a nominal collision radius of 20.
const DESIGN_R = 20;
const BOX = 76;

const GUMMY = [
  ['#ffc0d2', '#ff7096', '#e03c6c'],
  ['#d3f7c8', '#8adf8f', '#4cb56f'],
  ['#ffe3ae', '#ffb84f', '#ee8a2b'],
] as const;

const TRAIN = [
  ['#ff9ac4', '#ff72ab'],
  ['#c792ff', '#a56df0'],
  ['#86d8ff', '#53b4f0'],
  ['#ffd36e', '#f5ab3d'],
  ['#8ee6bf', '#56c497'],
] as const;

function feet(ctx: Ctx, gap: number, y: number, color: string, r = 4.4): void {
  for (const d of [-1, 1]) {
    ellipse(ctx, d * gap, y, r, r * 0.66);
    paint(ctx, color, 1.7);
  }
}

function marshmallow(ctx: Ctx, e: ExpressionState, blink: boolean, variant: number): void {
  const tint = ['#ffd3e2', '#cfe9ff', '#fff0c4'][variant % 3];
  feet(ctx, 7.4, 17.6, tint);
  for (const d of [-1, 1]) {
    ellipse(ctx, d * 18.6, 4, 3.8, 4.8, d * 0.5);
    paint(ctx, '#ffffff', 1.8);
  }
  rrect(ctx, -18, -17, 36, 34, 15);
  paint(ctx, vGrad(ctx, -17, 17, '#ffffff', '#fffafc', tint), 2.4);
  // Pillow-top lid gives it the toasted-marshmallow cylinder read
  ellipse(ctx, 0, -11.4, 14.6, 5);
  ctx.fillStyle = 'rgba(255,255,255,.95)';
  ctx.fill();
  ctx.strokeStyle = withAlpha(darken(tint, 0.2), 0.55);
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.ellipse(0, -11.4, 14.6, 5, 0, 0.25, Math.PI - 0.25);
  ctx.stroke();
  bow(ctx, 9.4, -15, 5.2, ['#ff8db8', '#7cc0ff', '#ffb84f'][variant % 3], 0.3, 1.5);
  drawFace(ctx, e, { gap: 6.8, eye: 3.7, y: 1.4, blink, iris: '#c9577f', spin: 0.4 });
  gloss(ctx, -11.8, -5.4, 1.7, 3.8, 0.15, 0.95);
}

function donut(ctx: Ctx, e: ExpressionState, blink: boolean, variant: number): void {
  const icing = [
    ['#ffc4dc', '#ff94c0', '#f06ca2'],
    ['#d5c4ff', '#b498ff', '#8f70e8'],
    ['#bff3e0', '#83dfc0', '#51bd99'],
  ][variant % 3];
  ellipse(ctx, 0, 1, 21, 20);
  paint(ctx, jellyGrad(ctx, 0, 0, 22, '#ffe5b4', '#f5bd78', '#d58d4a'), 2.4);
  // Dripping glaze
  ctx.beginPath();
  const n = 9;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + 0.2;
    const a2 = ((i + 1) / n) * TAU + 0.2;
    const r1 = i % 2 ? 18.6 : 15.6;
    const r2 = (i + 1) % 2 && i + 1 < n ? 15.6 : 18.6;
    const px = Math.cos(a) * r1;
    const py = Math.sin(a) * r1 - 1.6;
    if (i === 0) ctx.moveTo(px, py);
    const am = (a + a2) / 2;
    ctx.quadraticCurveTo(Math.cos(am) * 19.4, Math.sin(am) * 19.4 - 1.6, Math.cos(a2) * r2, Math.sin(a2) * r2 - 1.6);
  }
  ctx.closePath();
  paint(ctx, jellyGrad(ctx, 0, -2, 20, icing[0], icing[1], icing[2]), 1.8);
  // The hole is tucked high like a cute topknot so the face keeps the glaze
  ellipse(ctx, 0, -7.4, 4.6, 3.6);
  paint(ctx, vGrad(ctx, -11, -4, '#a86238', '#f0b679'), 1.6);
  const sprinkle = ['#fff7c2', '#ff6f9f', '#7cc8ff', '#ffffff', '#ffc857', '#9aebb0'];
  for (let i = 0; i < 15; i++) {
    const a = (i / 15) * TAU + hash(i) * 0.3;
    const r = 11.6 + hash(i + 30) * 4.6;
    const sx = Math.cos(a) * r;
    const sy = Math.sin(a) * r - 1.6;
    if (sy > -3 && Math.abs(sx) < 13) continue;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(hash(i + 4) * 3);
    rrect(ctx, -2, -0.85, 4, 1.7, 0.85);
    ctx.fillStyle = sprinkle[i % sprinkle.length];
    ctx.fill();
    ctx.restore();
  }
  drawFace(ctx, e, { gap: 6.8, eye: 3.7, y: 3, blink, iris: '#a8447a', spin: 0.4 });
  gloss(ctx, -11, -11, 3.8, 1.6, -0.75, 0.88);
}

function gummyBear(ctx: Ctx, e: ExpressionState, blink: boolean, variant: number): void {
  const [light, base, shade] = GUMMY[variant % 3];
  const line = darken(shade, 0.45);
  ctx.globalAlpha = 0.93;
  for (const d of [-1, 1]) {
    ellipse(ctx, d * 11.4, -16.4, 6, 5.8);
    paint(ctx, jellyGrad(ctx, d * 11.4, -16.4, 6, light, base, shade), 2.1, line);
    ellipse(ctx, d * 11.4, -16, 2.8, 2.7);
    ctx.fillStyle = withAlpha(light, 0.85);
    ctx.fill();
    ellipse(ctx, d * 8.6, 17.4, 6.2, 4.9);
    paint(ctx, jellyGrad(ctx, d * 8.6, 17, 6, light, base, shade), 2.1, line);
    ellipse(ctx, d * 16.4, 8, 4.6, 6, d * -0.6);
    paint(ctx, jellyGrad(ctx, d * 16.4, 8, 6, light, base, shade), 2.1, line);
  }
  mochi(ctx, 0, 9, 29, 23);
  paint(ctx, jellyGrad(ctx, 0, 8, 17, light, base, shade), 2.1, line);
  mochi(ctx, 0, -6, 37, 27);
  paint(ctx, jellyGrad(ctx, 0, -7, 20, light, base, shade), 2.3, line);
  ctx.globalAlpha = 1;
  // Internal refraction: light pooling through translucent jelly
  const g = ctx.createRadialGradient(6, 12, 0, 6, 12, 11);
  g.addColorStop(0, withAlpha('#ffffff', 0.62));
  g.addColorStop(1, withAlpha('#ffffff', 0));
  ctx.fillStyle = g;
  ellipse(ctx, 5, 12, 10, 7);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.4)';
  ellipse(ctx, 0, 0, 7, 4.4);
  ctx.fill();
  drawFace(ctx, e, { gap: 7.4, eye: 3.8, y: -5.6, blink, iris: shade, catMouth: true, blush: '#ff5f8c', spin: 0.4 });
  gloss(ctx, -9.8, -14, 4.6, 1.9, -0.45, 0.94);
  ctx.fillStyle = 'rgba(255,255,255,.85)';
  ellipse(ctx, -10, 6, 1.4, 3.6, 0.3);
  ctx.fill();
}

function teacup(ctx: Ctx, e: ExpressionState, blink: boolean): void {
  // Saucer
  ellipse(ctx, 0, 16.4, 23, 6.4);
  paint(ctx, vGrad(ctx, 10, 23, '#ffffff', '#d5f4fb', '#a7dcee'), 2.2);
  ellipse(ctx, 0, 15, 15, 3.4);
  ctx.fillStyle = 'rgba(122,196,222,.45)';
  ctx.fill();
  // Handle
  ctx.beginPath();
  ctx.ellipse(18.4, 0, 6.4, 7.2, 0.2, -1.7, 2);
  ctx.lineWidth = 7.4;
  ctx.strokeStyle = INK;
  ctx.stroke();
  ctx.lineWidth = 3.4;
  ctx.strokeStyle = '#bdeef8';
  ctx.stroke();
  // Bowl
  ctx.beginPath();
  ctx.moveTo(-18.4, -9);
  ctx.bezierCurveTo(-18.4, 9, -11, 17, 0, 17);
  ctx.bezierCurveTo(11, 17, 18.4, 9, 18.4, -9);
  ctx.closePath();
  paint(ctx, vGrad(ctx, -10, 17, '#ffffff', '#c9f3fb', '#8adbef'), 2.3);
  ctx.save();
  ctx.clip();
  ctx.fillStyle = 'rgba(255,158,199,.9)';
  for (let i = -3; i <= 3; i++) {
    ellipse(ctx, i * 6, -7.4, 3.4, 2.4);
    ctx.fill();
  }
  ctx.restore();
  // Rim + milk tea + cream
  ellipse(ctx, 0, -9.4, 18.6, 5.8);
  paint(ctx, '#ffffff', 2.2);
  ellipse(ctx, 0, -9, 15, 4);
  ctx.fillStyle = '#e8b18a';
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(-9, -10);
  ctx.bezierCurveTo(-11, -16, -4.6, -17, -3.4, -17.4);
  ctx.bezierCurveTo(-3.4, -21, 0.6, -21, 2.4, -24.4);
  ctx.bezierCurveTo(4.6, -21, 4, -19, 3.8, -17.4);
  ctx.bezierCurveTo(8.8, -16.8, 10.6, -13, 9, -10);
  ctx.quadraticCurveTo(0, -7, -9, -10);
  ctx.closePath();
  paint(ctx, vGrad(ctx, -24, -9, '#ffffff', '#fff3f7', '#ffd5e4'), 1.9);
  heartPath(ctx, 8.4, -17.4, 3.2);
  paint(ctx, '#ff6f9f', 1.2);
  drawFace(ctx, e, { gap: 6.8, eye: 3.7, y: 2.4, blink, iris: '#2f8fc0', spin: 0.4 });
  ctx.fillStyle = 'rgba(255,255,255,.92)';
  ellipse(ctx, -13.8, -0.4, 1.4, 4.4, 0.18);
  ctx.fill();
}

function biscuit(ctx: Ctx, e: ExpressionState, blink: boolean, shield: boolean): void {
  feet(ctx, 8, 18.6, '#c98a4c', 4.8);
  // Scalloped petit-beurre edge
  const pts: Array<[number, number]> = [];
  const half = 17.4;
  const per = 5;
  for (let side = 0; side < 4; side++) {
    for (let i = 0; i < per; i++) {
      const t = -half + (i / per) * half * 2;
      if (side === 0) pts.push([t, -half]);
      else if (side === 1) pts.push([half, t]);
      else if (side === 2) pts.push([-t, half]);
      else pts.push([-half, -t]);
    }
  }
  ctx.beginPath();
  pts.forEach(([x, y], i) => {
    const [nx, ny] = pts[(i + 1) % pts.length];
    if (i === 0) ctx.moveTo(x, y);
    const mx = (x + nx) / 2;
    const my = (y + ny) / 2;
    const l = Math.max(Math.abs(mx), Math.abs(my));
    const out = (l + 5) / l;
    ctx.quadraticCurveTo(Math.abs(mx) >= half - 0.1 ? mx * out : mx, Math.abs(my) >= half - 0.1 ? my * out : my, nx, ny);
  });
  ctx.closePath();
  paint(ctx, jellyGrad(ctx, 0, 0, 25, '#ffeac2', '#f2c98c', '#d39c58'), 2.4);
  rrect(ctx, -13.6, -13.6, 27.2, 27.2, 7);
  ctx.strokeStyle = withAlpha('#a96a33', 0.5);
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.fillStyle = withAlpha('#a96a33', 0.5);
  for (const [x, y] of [
    [-10, 10.4],
    [10, 10.4],
    [0, 11.4],
    [-10.6, -3],
    [10.6, -3],
  ]) {
    ellipse(ctx, x, y, 0.95, 0.95);
    ctx.fill();
  }
  // Chocolate helm with plume
  ctx.beginPath();
  ctx.moveTo(-17, -8.6);
  ctx.bezierCurveTo(-18, -25, 18, -25, 17, -8.6);
  ctx.quadraticCurveTo(12, -5.4, 8.4, -8.8);
  ctx.quadraticCurveTo(4, -5.8, 0, -8.8);
  ctx.quadraticCurveTo(-4, -5.8, -8.4, -8.8);
  ctx.quadraticCurveTo(-12, -5.4, -17, -8.6);
  ctx.closePath();
  paint(ctx, vGrad(ctx, -22, -7, '#b9764f', '#8d5138', '#74402f'), 2.1);
  gloss(ctx, -8, -15.6, 3.8, 1.5, -0.45, 0.75);
  ctx.beginPath();
  ctx.moveTo(0, -20);
  ctx.bezierCurveTo(-2, -30, 9, -33, 13, -26);
  ctx.bezierCurveTo(9, -27, 7, -23, 4, -20);
  ctx.closePath();
  paint(ctx, vGrad(ctx, -31, -19, '#ffd0e2', '#ff7fae'), 1.7);
  drawFace(ctx, e, { gap: 6.8, eye: 3.6, y: 0.4, blink, iris: '#8a5a2c', spin: 0.4 });
  if (shield) {
    ctx.save();
    ctx.translate(-14.6, 8.4);
    ctx.rotate(-0.1);
    const outline = (): void => {
      ctx.beginPath();
      ctx.moveTo(-10, -10);
      ctx.quadraticCurveTo(0, -14.4, 10, -10);
      ctx.bezierCurveTo(11, 3, 6, 10.4, 0, 13);
      ctx.bezierCurveTo(-6, 10.4, -11, 3, -10, -10);
      ctx.closePath();
    };
    outline();
    ctx.save();
    paint(ctx, vGrad(ctx, -12, 12, '#ffe7ba', '#f6bf72'), 2.2);
    ctx.clip();
    ctx.strokeStyle = withAlpha('#b0713a', 0.55);
    ctx.lineWidth = 1.3;
    for (let i = -5; i <= 5; i++) {
      ctx.beginPath();
      ctx.moveTo(i * 5 - 14, -14);
      ctx.lineTo(i * 5 + 14, 14);
      ctx.moveTo(i * 5 + 14, -14);
      ctx.lineTo(i * 5 - 14, 14);
      ctx.stroke();
    }
    ctx.restore();
    outline();
    paint(ctx, null, 2.2);
    heartPath(ctx, 0, 0, 4.6);
    paint(ctx, jellyGrad(ctx, 0, 0, 5, '#ffc1d5', '#ff6b9d', '#e63f77'), 1.5);
    gloss(ctx, -5.6, -7.4, 2.2, 1, -0.4, 0.92);
    ctx.restore();
  }
}

function train(ctx: Ctx, e: ExpressionState, blink: boolean, index: number): void {
  const engine = index === 0;
  const [base, shade] = TRAIN[index % TRAIN.length];
  const wheel = (x: number): void => {
    ellipse(ctx, x, 15.6, 5.2, 5.2);
    paint(ctx, '#fff6e6', 2);
    ellipse(ctx, x, 15.6, 2.2, 2.2);
    paint(ctx, '#ff8fb8', 1.1);
  };
  rrect(ctx, -20, -9, 40, 23, 8);
  paint(ctx, vGrad(ctx, -9, 14, lighten(base, 0.5), base, shade), 2.3);
  // Candy-cane belt
  ctx.save();
  rrect(ctx, -18.8, 7.6, 37.6, 5.4, 2.7);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.clip();
  ctx.strokeStyle = shade;
  ctx.lineWidth = 2.8;
  for (let i = -5; i < 6; i++) {
    ctx.beginPath();
    ctx.moveTo(i * 7, 14);
    ctx.lineTo(i * 7 + 5, 6);
    ctx.stroke();
  }
  ctx.restore();
  // Frosting roof
  ctx.beginPath();
  ctx.moveTo(-20.6, -6);
  ctx.bezierCurveTo(-22, -17, -14, -17, 0, -17);
  ctx.bezierCurveTo(14, -17, 22, -17, 20.6, -6);
  for (let i = 0; i < 5; i++) ctx.quadraticCurveTo(16.5 - i * 8.24, -0.4, 12.4 - i * 8.24, -6);
  ctx.closePath();
  paint(ctx, vGrad(ctx, -17, -3, '#ffffff', '#fff5fa', '#ffdbe8'), 2);
  if (engine) {
    ctx.beginPath();
    ctx.moveTo(6.6, -15);
    ctx.lineTo(5, -25);
    ctx.lineTo(15.4, -25);
    ctx.lineTo(13.6, -15);
    ctx.closePath();
    paint(ctx, vGrad(ctx, -25, -15, '#ffe38c', '#ffba4d'), 1.9);
    ellipse(ctx, 10.2, -25.2, 6.6, 2.5);
    paint(ctx, '#fff3c4', 1.8);
    starPath(ctx, -10, -18.6, 5, 5, 0.55);
    paint(ctx, '#ffe066', 1.4);
  } else {
    [-9, 0, 9].forEach((x, i) => {
      ellipse(ctx, x, -18, 4.6, 4.4);
      const c = CONFETTI[(i + index) % 5];
      paint(ctx, jellyGrad(ctx, x, -18, 5, lighten(c, 0.6), c, darken(c, 0.14)), 1.6);
    });
  }
  wheel(-11.6);
  wheel(11.6);
  drawFace(ctx, e, { gap: 6.4, eye: 3.4, y: 0.2, blink, iris: darken(shade, 0.2), spin: 0.4 });
  gloss(ctx, -13.4, -12.6, 3.6, 1.3, -0.15, 0.95);
}

function pinata(ctx: Ctx, e: ExpressionState, blink: boolean): void {
  feet(ctx, 9, 20.4, '#ff9ec7', 4.6);
  const tier = (y: number, w: number, h: number, a: string, b: string): void => {
    rrect(ctx, -w / 2, y, w, h, 6);
    paint(ctx, vGrad(ctx, y, y + h, lighten(a, 0.5), a, b), 2.3);
    ctx.save();
    ctx.clip();
    // Layered paper fringe
    for (let row = 0; row < 3; row++) {
      ctx.fillStyle = withAlpha(FEVER_RAINBOW[(row * 2 + 1) % 7], 0.75);
      const fy = y + h - 4.6 - row * 5;
      ctx.beginPath();
      ctx.moveTo(-w / 2, fy);
      for (let i = 0; i * 4 < w; i++) {
        ctx.lineTo(-w / 2 + i * 4 + 2, fy + 4.6);
        ctx.lineTo(-w / 2 + i * 4 + 4, fy);
      }
      ctx.closePath();
      if (row !== 1) ctx.fill();
    }
    ctx.restore();
  };
  tier(-3, 40, 22, '#ffe066', '#ffb74f');
  tier(-17, 28, 15, '#ffb1d2', '#ff83b4');
  // Icing swags
  for (const [y, w, n] of [
    [-3, 40, 5],
    [-17, 28, 4],
  ]) {
    ctx.beginPath();
    ctx.moveTo(-w / 2 - 0.6, y + 1);
    ctx.quadraticCurveTo(-w / 2, y - 3, -w / 2 + 5, y - 2.6);
    ctx.lineTo(w / 2 - 5, y - 2.6);
    ctx.quadraticCurveTo(w / 2, y - 3, w / 2 + 0.6, y + 1);
    for (let i = 0; i < n; i++) {
      const x1 = w / 2 - ((i + 1) / n) * w;
      ctx.quadraticCurveTo(x1 + w / n / 2, y + 7, x1, y + 1);
    }
    ctx.closePath();
    paint(ctx, '#ffffff', 1.7);
  }
  strawberry(ctx, 0, -23, 5.6, 1.6);
  for (const d of [-1, 1]) {
    rrect(ctx, d * 9 - 1.3, -27, 2.6, 8, 1.3);
    paint(ctx, '#a9e4ff', 1.2);
    ctx.beginPath();
    ctx.moveTo(d * 9, -33);
    ctx.quadraticCurveTo(d * 9 + 3, -28.4, d * 9, -27.4);
    ctx.quadraticCurveTo(d * 9 - 3, -28.4, d * 9, -33);
    paint(ctx, '#ffd45d', 1.1, '#e07b3a');
  }
  drawFace(ctx, e, { gap: 7.4, eye: 3.9, y: 7.2, blink, iris: '#d0609a', spin: 0.4 });
  gloss(ctx, -15.4, 6, 1.4, 3.6, 0.1, 0.9);
}

function enemyArt(ctx: Ctx, kind: EnemyKind, expr: ExpressionState, blink: boolean, variant: number, shield: boolean): void {
  switch (kind) {
    case 'marshmallow': return marshmallow(ctx, expr, blink, variant);
    case 'donut': return donut(ctx, expr, blink, variant);
    case 'gummy_bear': return gummyBear(ctx, expr, blink, variant);
    case 'teacup_sprite': return teacup(ctx, expr, blink);
    case 'biscuit_knight': return biscuit(ctx, expr, blink, shield);
    case 'candy_train': return train(ctx, expr, blink, variant);
    case 'pinata_cake': return pinata(ctx, expr, blink);
  }
}

function enemyVariant(kind: EnemyKind, id: number, trainIndex?: number): number {
  if (kind === 'candy_train') return trainIndex === undefined || trainIndex === 0 ? 0 : 1 + ((trainIndex - 1) % 4);
  if (kind === 'marshmallow' || kind === 'donut' || kind === 'gummy_bear') return Math.abs(id) % 3;
  return 0;
}

function enemySprite(kind: EnemyKind, expr: ExpressionState, blink: boolean, variant: number, shield: boolean): [string, Sprite] {
  const key = `en:${kind}:${expr}:${blink ? 1 : 0}:${variant}:${shield ? 1 : 0}`;
  return [key, getSprite(key, BOX, BOX, (c) => enemyArt(c, kind, expr, blink, variant, shield))];
}

/** Encyclopedia portrait. */
export function drawEnemyIcon(ctx: Ctx, kind: EnemyKind, x: number, y: number, scale: number, time = 0): void {
  const [, s] = enemySprite(kind, 'happy', isBlinking(time, kind.length), 0, true);
  ctx.save();
  ctx.translate(x, y);
  const b = Math.sin(time * 3 + kind.length) * 0.03;
  ctx.scale(scale * (1 + b), scale * (1 - b));
  stamp(ctx, s, 0, 2);
  ctx.restore();
}

export function drawEnemy(ctx: Ctx, e: EnemyEntity, time: number, shadow = '#a34e78', shadowAlpha = 0.26): void {
  const s = (e.radius / DESIGN_R) * 1.12;
  const hop = e.kind === 'candy_train' ? 0 : Math.abs(Math.sin(e.bouncePhase));
  const pulse = Math.max(0, Math.min(1, e.hitFlash * 5));
  const sq = e.kind === 'candy_train' ? Math.sin(e.bouncePhase * 2) * 0.03 : (0.42 - hop) * 0.17 + pulse * 0.16;
  const roll =
    e.kind === 'donut' ? Math.sin(e.bouncePhase) * 0.24
    : e.kind === 'marshmallow' ? Math.sin(e.bouncePhase) * 0.08
    : e.kind === 'teacup_sprite' ? Math.sin(time * 2 + e.id) * 0.07
    : 0;
  const flip = e.vx < -4 ? -1 : 1;
  const blink = isBlinking(time, e.id % 97);
  const [key, sprite] = enemySprite(e.kind, e.expression, blink, enemyVariant(e.kind, e.id, e.trainIndex), e.shieldHp > 0);

  groundShadow(ctx, e.x, e.y + 19 * s, 17 * s * (1 - hop * 0.16), shadow, shadowAlpha);
  ctx.save();
  ctx.translate(e.x, e.y - hop * 5 * s);
  if (e.isElite) {
    glow(ctx, 0, 0, 36 * s, '#ffd451', 0.5 + Math.sin(time * 5) * 0.12);
    ctx.fillStyle = '#fff2ad';
    for (let i = 0; i < 5; i++) {
      const a = time * 1.4 + (i / 5) * TAU;
      twinklePath(ctx, Math.cos(a) * 28 * s, Math.sin(a) * 22 * s, 3.4 + Math.sin(time * 6 + i * 2) * 1.6);
      ctx.fill();
    }
  } else if (e.kind === 'pinata_cake') {
    glow(ctx, 0, 0, 38 * s, rainbowAt(time * 0.3), 0.4);
  }
  ctx.translate(0, 19 * s);
  ctx.rotate(roll);
  ctx.scale(s * flip * (1 + sq), s * (1 - sq));
  stamp(ctx, sprite, 0, -19);
  if (e.hitFlash > 0.01) {
    ctx.globalAlpha *= Math.min(0.9, 0.3 + pulse * 0.6);
    stamp(ctx, getFlashSprite(key, sprite), 0, -19);
    ctx.globalAlpha /= Math.min(0.9, 0.3 + pulse * 0.6);
  }
  if (e.isElite) {
    crown(ctx, 0, e.kind === 'pinata_cake' ? -56 : e.kind === 'biscuit_knight' ? -48 : -43, 17, '#7cc8ff', 0.08 * flip, 1.6);
  }
  ctx.restore();

  if (e.slowSec > 0) {
    ctx.strokeStyle = 'rgba(200,150,255,.7)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 2; i++) {
      ctx.beginPath();
      ctx.ellipse(e.x, e.y + 13 * s, (17 + i * 5) * s, (5.4 + i * 1.6) * s, 0, time * 5 + i * 2, time * 5 + i * 2 + 3.6);
      ctx.stroke();
    }
  }
  if (e.kind === 'pinata_cake') {
    for (let i = 0; i < 7; i++) {
      const p = (time * 0.55 + i / 7) % 1;
      const a = i * 2.4;
      ctx.save();
      ctx.globalAlpha *= Math.sin(p * Math.PI);
      ctx.translate(e.x + Math.cos(a) * (12 + p * 26) * s, e.y - 8 * s - Math.sin(p * Math.PI) * 24 * s + p * 14);
      ctx.rotate(time * 4 + i);
      rrect(ctx, -2.6, -1.4, 5.2, 2.8, 1);
      ctx.fillStyle = CONFETTI[i % 5];
      ctx.fill();
      ctx.restore();
    }
  }
  // Tougher sweets get a small candy HP bar once damaged.
  if (e.hp < e.maxHp && (e.isElite || e.kind === 'pinata_cake' || e.kind === 'biscuit_knight')) {
    const w = 34 * s;
    const x = e.x - w / 2;
    const y = e.y + 25 * s;
    rrect(ctx, x - 1.6, y - 1.6, w + 3.2, 7.2, 3.6);
    ctx.fillStyle = INK;
    ctx.fill();
    rrect(ctx, x, y, Math.max(4, w * Math.max(0, e.hp / e.maxHp)), 4, 2);
    ctx.fillStyle = e.isElite ? '#ffd451' : '#ff86b0';
    ctx.fill();
  }
}

// ---------------------------------------------------------------------------
// Bosses: live-drawn from multiple independently jiggling parts
// ---------------------------------------------------------------------------

interface BossPose {
  time: number;
  phase: number;
  expr: ExpressionState;
  dizzy: boolean;
  windup: boolean;
  enraged: boolean;
  lookX: number;
  lookY: number;
}

function dizzyStars(ctx: Ctx, y: number, rx: number, time: number): void {
  for (let i = 0; i < 6; i++) {
    const a = time * 3.2 + (i / 6) * TAU;
    const depth = 0.75 + Math.sin(a) * 0.3;
    const x = Math.cos(a) * rx;
    const py = y + Math.sin(a) * rx * 0.26;
    if (i % 2) {
      starPath(ctx, x, py, 8 * depth, 5, 0.55, time * 2);
      paint(ctx, '#ffe15f', 1.8);
    } else {
      ctx.beginPath();
      for (let k = 0; k < 16; k++) {
        const t = k / 15;
        const r = t * 7 * depth;
        ctx.lineTo(x + Math.cos(t * 11 + time * 5) * r, py + Math.sin(t * 11 + time * 5) * r);
      }
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.strokeStyle = '#b06be8';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
}

function kingPudding(ctx: Ctx, o: BossPose): void {
  const t = o.time;
  const j = Math.sin(o.phase * 2) * 2.6;
  const j2 = Math.sin(o.phase * 2 - 0.9) * 2.2;
  // Royal porcelain platter
  ellipse(ctx, 0, 48, 66, 15);
  paint(ctx, vGrad(ctx, 34, 63, '#ffffff', '#fff2f6', '#ffc6da'), 3);
  ellipse(ctx, 0, 45, 55, 10);
  ctx.fillStyle = 'rgba(240,130,165,.28)';
  ctx.fill();
  for (let i = 0; i < 11; i++) {
    const a = 0.25 + (i / 10) * (Math.PI - 0.5);
    ellipse(ctx, Math.cos(a) * 61, 48 + Math.sin(a) * 11.4, 2.7, 2.2);
    paint(ctx, '#ffd45d', 1.1, '#a8683a');
  }
  // Whipped-cream cuffs
  for (const d of [-1, 1]) {
    ctx.save();
    ctx.translate(d * (54 + j * 0.4), 10 + (o.windup ? -16 : 0) + Math.sin(t * 3 + d) * 2);
    ctx.rotate(d * (o.windup ? -0.9 : -0.2));
    ellipse(ctx, 0, 0, 10, 12.5);
    paint(ctx, jellyGrad(ctx, 0, 0, 13, '#fff6bd', '#ffd75f', '#eda63d'), 2.8);
    scallopPath(ctx, -d * 2, -8, 8.6, 5, 7, 1.6);
    paint(ctx, '#ffffff', 2);
    ctx.restore();
  }
  // Custard body
  ctx.beginPath();
  ctx.moveTo(-34 + j2, -36);
  ctx.quadraticCurveTo(j2, -45, 34 + j2, -36);
  ctx.bezierCurveTo(42 + j2, -14, 54 + j, 14, 55 + j, 33);
  ctx.bezierCurveTo(55 + j, 50, 30, 53, 0, 53);
  ctx.bezierCurveTo(-30, 53, -55 - j, 50, -55 - j, 33);
  ctx.bezierCurveTo(-54 - j, 14, -42 + j2, -14, -34 + j2, -36);
  ctx.closePath();
  paint(ctx, jellyGrad(ctx, 0, 4, 60, '#fff8cf', '#ffdc6c', '#f0a53a'), 3.4);
  const inner = ctx.createRadialGradient(10, 36, 2, 10, 36, 36);
  inner.addColorStop(0, 'rgba(255,255,255,.62)');
  inner.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = inner;
  ellipse(ctx, 8, 34, 38, 15);
  ctx.fill();
  // Dripping glaze, each drip breathing on its own phase
  const drip = [22, 9, 27, 6, 15, 7, 20];
  ctx.beginPath();
  ctx.moveTo(-36 + j2, -34);
  ctx.bezierCurveTo(-26 + j2, -56, 26 + j2, -56, 36 + j2, -34);
  ctx.bezierCurveTo(41 + j2, -24, 43 + j2, -14, 43 + j2, -10);
  const n = drip.length;
  for (let i = 0; i < n; i++) {
    const x0 = 43 - (i / n) * 86 + j2;
    const x1 = 43 - ((i + 1) / n) * 86 + j2;
    const len = drip[i] + Math.sin(t * 1.7 + i * 1.9) * 2.4;
    const base = -14 - Math.cos(((i + 0.5) / n - 0.5) * Math.PI) * 3;
    ctx.bezierCurveTo(x0, base + len, x1 + 1.4, base + len, x1, base);
  }
  ctx.bezierCurveTo(-42 + j2, -18, -40 + j2, -26, -36 + j2, -34);
  ctx.closePath();
  paint(ctx, vGrad(ctx, -52, 8, '#e0944d', '#b8662c', '#86401e'), 3);
  gloss(ctx, -20 + j2, -38, 11, 3.8, -0.3, 0.82);
  ctx.fillStyle = 'rgba(255,214,160,.5)';
  ellipse(ctx, 19 + j2, -36, 8, 2.4, 0.3);
  ctx.fill();
  const expr = o.dizzy ? 'dizzy' : o.expr;
  drawFace(ctx, expr, {
    gap: 18, eye: 8.4, y: 9, x: j2 * 0.5, blink: isBlinking(t, 5), iris: '#b8632a', blush: '#ff8a62',
    blushGap: 34, noMouth: !o.dizzy, mouthY: 20, lookX: o.lookX, lookY: o.lookY, spin: t * 6,
  });
  if (!o.dizzy) {
    if (o.windup || expr === 'surprised' || expr === 'excited') {
      ellipse(ctx, j2 * 0.5, 31, 5.4, 5);
      paint(ctx, '#a53357', 2.2);
    }
    // Regal curled moustache
    for (const d of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(j2 * 0.5, 21);
      ctx.bezierCurveTo(d * 7, 17, d * 13, 21, d * 17, 25);
      ctx.bezierCurveTo(d * 21, 28, d * 26, 25, d * 23.4, 20.4);
      ctx.bezierCurveTo(d * 30, 22, d * 27, 32, d * 18, 31.4);
      ctx.bezierCurveTo(d * 9, 31, d * 4, 28, j2 * 0.5, 25.6);
      ctx.closePath();
      paint(ctx, vGrad(ctx, 17, 32, '#ffffff', '#ffe6d2'), 2.2);
    }
  }
  if (o.enraged && !o.dizzy) {
    ctx.strokeStyle = '#8f3f2a';
    ctx.lineWidth = 3.6;
    for (const d of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(d * 9, -3);
      ctx.quadraticCurveTo(d * 17, -8.4, d * 27, -7);
      ctx.stroke();
    }
  }
  // Crown rides the slowest part of the jiggle
  ctx.save();
  ctx.translate(j2 * 1.25, -58 + (o.dizzy ? 3 : 0));
  ctx.rotate((o.dizzy ? 0.3 : 0.05) + j2 * 0.012);
  scallopPath(ctx, 0, 10, 24, 4.6, 12, 1.4);
  paint(ctx, '#ffffff', 2.2);
  crown(ctx, 0, 0, 45, '#ff5c8a', 0, 2.8);
  for (const [gx, c] of [
    [-14, '#7cd9ff'],
    [14, '#a8efbf'],
  ] as const) {
    ellipse(ctx, gx, 5.4, 3.2, 3);
    paint(ctx, c, 1.4, '#8a4b2b');
  }
  const tw = Math.sin(t * 3) * 0.5 + 0.5;
  twinklePath(ctx, 17, -14, 5 + tw * 4);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.restore();
}

function macaronQueen(ctx: Ctx, o: BossPose): void {
  const t = o.time;
  const flap = Math.sin(t * (o.windup ? 9 : 3.4)) * (o.dizzy ? 0.05 : 0.17);
  // Lacy whipped-cream wings
  for (const d of [-1, 1]) {
    ctx.save();
    ctx.translate(d * 38, -6);
    ctx.rotate(d * (flap + (o.dizzy ? 0.5 : -0.12)));
    ctx.scale(d, 1);
    const feather: Array<[number, number, number, number, number]> = [
      [26, 18, 20, 10, 0.55],
      [34, 2, 26, 11.5, 0.05],
      [28, -17, 27, 12, -0.45],
    ];
    for (const [fx, fy, rx, ry, rot] of feather) {
      ctx.save();
      ctx.translate(fx, fy);
      ctx.rotate(rot);
      scallopPath(ctx, 0, 0, rx, ry, 11, 2.6);
      paint(ctx, hGrad(ctx, -rx, rx, '#ffe1ef', '#ffffff', '#e4d6ff'), 2.6);
      ctx.strokeStyle = 'rgba(255,133,184,.6)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([2.4, 3.2]);
      ellipse(ctx, 0, 0, rx * 0.76, ry * 0.6);
      ctx.stroke();
      ctx.setLineDash([]);
      for (let i = -1; i <= 1; i++) {
        heartPath(ctx, i * rx * 0.42, 0, 2.5);
        ctx.fillStyle = 'rgba(255,133,184,.7)';
        ctx.fill();
      }
      ctx.restore();
    }
    ctx.restore();
  }
  const layers: Array<{ y: number; w: number; h: number; c: [string, string, string]; cream: string }> = [
    { y: 40, w: 104, h: 25, c: ['#e9dcff', '#c9b0ff', '#a283ea'], cream: '#fff3fa' },
    { y: 15, w: 96, h: 25, c: ['#dafaea', '#a4ebcc', '#6fcaa4'], cream: '#fff8e2' },
  ];
  layers.forEach((L, i) => {
    const sx = Math.sin(o.phase * 2 - i * 0.7) * (o.dizzy ? 4.6 : 1.9);
    const macH = L.h;
    rrect(ctx, -L.w / 2 + sx, L.y - macH * 0.06, L.w, macH * 0.52, 11);
    paint(ctx, vGrad(ctx, L.y, L.y + macH * 0.5, L.c[1], L.c[2]), 2.9);
    scallopPath(ctx, sx, L.y - macH * 0.12, L.w * 0.47, 4.4, 22, 1.5);
    paint(ctx, L.cream, 2.1);
    ctx.beginPath();
    ctx.moveTo(-L.w / 2 + sx, L.y - macH * 0.2);
    ctx.bezierCurveTo(-L.w / 2 - 1 + sx, L.y - macH * 0.86, L.w / 2 + 1 + sx, L.y - macH * 0.86, L.w / 2 + sx, L.y - macH * 0.2);
    ctx.quadraticCurveTo(sx, L.y - macH * 0.02, -L.w / 2 + sx, L.y - macH * 0.2);
    ctx.closePath();
    paint(ctx, vGrad(ctx, L.y - macH * 0.8, L.y, L.c[0], L.c[1]), 2.9);
    gloss(ctx, -L.w * 0.35 + sx, L.y - macH * 0.42, 6, 2, -0.16, 0.85);
  });
  // Pink head macaron
  const hx = Math.sin(o.phase * 2 - 1.5) * (o.dizzy ? 6 : 2.4);
  ctx.save();
  ctx.translate(hx, 0);
  rrect(ctx, -46, -14, 92, 17, 11);
  paint(ctx, vGrad(ctx, -14, 3, '#ff9ecb', '#ee74aa'), 3);
  scallopPath(ctx, 0, -14, 44, 4.8, 21, 1.6);
  paint(ctx, '#fffaf2', 2.2);
  ctx.beginPath();
  ctx.moveTo(-47, -16);
  ctx.bezierCurveTo(-50, -68, 50, -68, 47, -16);
  ctx.quadraticCurveTo(0, -9, -47, -16);
  ctx.closePath();
  paint(ctx, jellyGrad(ctx, 0, -36, 50, '#ffeaf4', '#ffb6d8', '#f585b7'), 3.3);
  gloss(ctx, -26, -46, 9.4, 3.8, -0.5, 0.92);
  drawFace(ctx, o.dizzy ? 'dizzy' : o.expr, {
    gap: 17, eye: 8, y: -31, blink: isBlinking(t, 11), iris: '#a04bd0', blush: '#ff5d97', blushGap: 31,
    lashes: true, mouthY: 14.4, lookX: o.lookX, lookY: o.lookY, spin: t * 6,
  });
  if (o.enraged && !o.dizzy) {
    ctx.strokeStyle = '#a03e78';
    ctx.lineWidth = 3;
    for (const d of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(d * 9, -43);
      ctx.quadraticCurveTo(d * 17, -47, d * 25, -45);
      ctx.stroke();
    }
  }
  // Whipped updo, tiara, bow
  ctx.save();
  ctx.translate(0, -55);
  ctx.beginPath();
  ctx.moveTo(-19, 3);
  ctx.bezierCurveTo(-24, -8, -13, -12, -10, -12);
  ctx.bezierCurveTo(-10, -21, 2, -20, 5, -30);
  ctx.bezierCurveTo(12, -22, 11, -16, 10, -12);
  ctx.bezierCurveTo(19, -11, 23, -5, 19, 3);
  ctx.quadraticCurveTo(0, 8, -19, 3);
  ctx.closePath();
  paint(ctx, vGrad(ctx, -30, 5, '#ffffff', '#fff4fa', '#ffd2e6'), 2.7);
  ctx.strokeStyle = 'rgba(240,140,185,.6)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-10, -11);
  ctx.quadraticCurveTo(0, -8, 9, -13);
  ctx.stroke();
  crown(ctx, 0, 1, 34, '#7cd9ff', o.dizzy ? 0.24 : 0, 2.4);
  ctx.restore();
  bow(ctx, 36, -47, 12, '#ff7fb4', 0.5, 2.4);
  ctx.restore();
  // Orbiting sugar crystals
  for (let i = 0; i < 5; i++) {
    const a = t * (o.dizzy ? 0.4 : 1.1) + (i / 5) * TAU;
    const x = Math.cos(a) * 82;
    const y = Math.sin(a) * 30 + (o.dizzy ? 26 : -2) + Math.sin(t * 3 + i) * 3;
    const c = FEVER_RAINBOW[(i + 3) % 7];
    glow(ctx, x, y, 17, c, 0.6);
    ctx.beginPath();
    ctx.moveTo(x, y - 9.6);
    ctx.lineTo(x + 6.8, y - 2.6);
    ctx.lineTo(x + 4.4, y + 7.4);
    ctx.lineTo(x - 4.4, y + 7.4);
    ctx.lineTo(x - 6.8, y - 2.6);
    ctx.closePath();
    paint(ctx, vGrad(ctx, y - 10, y + 8, '#ffffff', lighten(c, 0.4), c), 2);
    ctx.strokeStyle = 'rgba(255,255,255,.95)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(x, y - 8);
    ctx.lineTo(x - 1.6, y + 6);
    ctx.stroke();
  }
}

let bossFlash: { canvas: HTMLCanvasElement; ctx: Ctx } | null = null;
const BF = 640;

export function drawBossIcon(ctx: Ctx, kind: BossKind, x: number, y: number, scale: number, time = 0): void {
  const pose: BossPose = {
    time, phase: time * 1.6, expr: 'happy', dizzy: false, windup: false, enraged: false, lookX: 0, lookY: 0,
  };
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  if (kind === 'king_pudding') kingPudding(ctx, pose);
  else macaronQueen(ctx, pose);
  ctx.restore();
}

export function drawBoss(
  ctx: Ctx, b: BossEntity, time: number, target: { x: number; y: number }, shadow = '#a34e78', shadowAlpha = 0.3,
): void {
  const king = b.kind === 'king_pudding';
  const s = b.radius / (king ? 53 : 58);
  const dizzy = b.attackState === 'dizzy' || b.brokenSec > 0;
  const windup = b.attackState === 'windup';
  const hop = dizzy ? 0 : Math.abs(Math.sin(b.bouncePhase));
  const crouch = windup ? 0.1 + Math.sin(time * 32) * 0.012 : 0;
  const sq = (0.4 - hop) * 0.07 + crouch + (dizzy ? Math.sin(time * 4) * 0.035 : 0);
  const float = king ? 0 : 7 + Math.sin(time * 2.2) * 5;
  const a = Math.atan2(target.y - b.y, target.x - b.x);
  const pose: BossPose = {
    time, phase: b.bouncePhase || time * 2, expr: b.expression, dizzy, windup,
    enraged: b.phaseIndex === 2, lookX: Math.cos(a), lookY: Math.sin(a),
  };
  const lift = hop * 7 * s + (dizzy ? 0 : float);

  groundShadow(ctx, b.x, b.y + 54 * s, 62 * s * (1 - lift * 0.006), shadow, shadowAlpha);
  if (b.phaseIndex === 2 && !dizzy) glow(ctx, b.x, b.y, 118 * s, king ? '#ff9a4d' : '#c77dff', 0.4 + Math.sin(time * 5) * 0.1);
  if (dizzy) glow(ctx, b.x, b.y, 124 * s, '#ffe15f', 0.42 + Math.sin(time * 8) * 0.12);

  const render = (c: Ctx): void => {
    c.save();
    c.translate(0, 54);
    c.rotate(dizzy ? Math.sin(time * 2.6) * 0.09 : Math.sin(b.bouncePhase) * 0.025);
    c.scale(1 + sq, 1 - sq);
    c.translate(0, -54);
    if (king) kingPudding(c, pose);
    else macaronQueen(c, pose);
    if (dizzy) dizzyStars(c, king ? -72 : -82, 46, time);
    c.restore();
  };

  ctx.save();
  ctx.translate(b.x, b.y - lift);
  ctx.scale(s, s);
  if (b.hitFlash > 0.02) {
    if (!bossFlash) {
      const [canvas, c] = makeCanvas(BF, BF);
      bossFlash = { canvas, ctx: c };
    }
    const c = bossFlash.ctx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalCompositeOperation = 'source-over';
    c.clearRect(0, 0, BF, BF);
    c.setTransform(2.2, 0, 0, 2.2, BF / 2, BF / 2 + 30);
    render(c);
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalCompositeOperation = 'source-atop';
    // Bosses are hit constantly, so the flash is a tint rather than a strobe.
    c.fillStyle = `rgba(255,250,240,${Math.min(0.24, 0.06 + b.hitFlash * 1.4)})`;
    c.fillRect(0, 0, BF, BF);
    const w = BF / 2.2;
    ctx.drawImage(bossFlash.canvas, -w / 2, -w / 2 - 30 / 2.2, w, w);
  } else {
    render(ctx);
  }
  ctx.restore();
}

