import type {
  FieldZone, LightningArc, PickupEntity, PickupKind, ProjectileEntity, TelegraphZone,
} from '../shared';
import { FEVER_RAINBOW, INK, withAlpha } from './palette';
import {
  TAU, bow, cherry, clamp, crown, ellipse, easeOutCubic, getSprite, glow, gloss, groundShadow, hash,
  heartPath, hGrad, jellyGrad, paint, rrect, scallopPath, stamp, starPath, strawberry, twinklePath, vGrad,
} from './draw';
import type { Ctx, Sprite } from './draw';

// ---------------------------------------------------------------------------
// Projectiles (illustrated at radius 10)
// ---------------------------------------------------------------------------

function halo(color: string, r = 26, alpha = 0.7): Sprite {
  return getSprite(`halo:${color}:${r}:${alpha}`, r * 2, r * 2, (c) => glow(c, 0, 0, r, color, alpha), 1.5);
}

function berryHeart(c: Ctx): void {
  heartPath(c, 0, 0.6, 10.4);
  paint(c, jellyGrad(c, 0, 0, 12, '#ffc0d2', '#ff5f8c', '#e0315f'), 2.1);
  c.fillStyle = '#ffeaa8';
  for (const [x, y] of [[-4.4, 1], [0.4, 3], [4.6, 0.6], [0, -2.4], [-1.2, 7]]) {
    ellipse(c, x, y, 0.75, 1.1);
    c.fill();
  }
  c.beginPath();
  c.moveTo(0, -4);
  c.quadraticCurveTo(-5.4, -9.6, -5.6, -5.6);
  c.quadraticCurveTo(-2, -3, 0, -4);
  c.quadraticCurveTo(5.4, -9.6, 5.6, -5.6);
  c.quadraticCurveTo(2, -3, 0, -4);
  paint(c, '#84dc93', 1.2, '#3f7f5c');
  gloss(c, -5.6, -3, 2, 1.2, -0.6, 0.92);
}

function cakeMeteor(c: Ctx): void {
  rrect(c, -10.5, -3, 21, 13, 4);
  paint(c, vGrad(c, -3, 10, '#ffeec4', '#ffd08a'), 1.9);
  c.fillStyle = '#ff7ba6';
  c.fillRect(-9.6, 2.4, 19.2, 2.6);
  c.fillStyle = '#ffffff';
  c.fillRect(-9.6, 0.8, 19.2, 1.7);
  c.beginPath();
  c.moveTo(-11.4, 0);
  c.bezierCurveTo(-13, -8.6, 13, -8.6, 11.4, 0);
  for (let i = 0; i < 4; i++) c.quadraticCurveTo(8.6 - i * 5.7, 4.6, 5.7 - i * 5.7, 0);
  c.closePath();
  paint(c, vGrad(c, -7, 3, '#ffffff', '#ffe4ee'), 1.8);
  strawberry(c, 0, -8, 5.6, 1.6);
}

function puddingShot(c: Ctx, royal: boolean): void {
  c.beginPath();
  c.moveTo(-6.4, -7);
  c.quadraticCurveTo(0, -9, 6.4, -7);
  c.bezierCurveTo(8.6, -1, 11, 4, 10.8, 6.6);
  c.bezierCurveTo(10, 10, -10, 10, -10.8, 6.6);
  c.bezierCurveTo(-11, 4, -8.6, -1, -6.4, -7);
  c.closePath();
  paint(c, jellyGrad(c, 0, 1, 12, '#fff6c9', '#ffd75f', '#f0a53a'), 2);
  c.beginPath();
  c.moveTo(-6.8, -6.8);
  c.bezierCurveTo(-4, -11, 4, -11, 6.8, -6.8);
  c.bezierCurveTo(9, -2, 6.4, 1, 5, -1.6);
  c.quadraticCurveTo(3, -4, 1.4, -0.8);
  c.quadraticCurveTo(0, 2, -1.8, -1.4);
  c.quadraticCurveTo(-3.8, -3.6, -5.2, -0.8);
  c.bezierCurveTo(-7.4, 1, -8.6, -3, -6.8, -6.8);
  c.closePath();
  paint(c, vGrad(c, -10, 0, '#d98a45', '#99502a'), 1.6);
  gloss(c, -3.4, -7.4, 1.9, 0.8, -0.3, 0.88);
  c.fillStyle = '#4a2840';
  for (const d of [-1, 1]) {
    ellipse(c, d * 3.4, 3.6, 1.1, 1.4);
    c.fill();
  }
  if (royal) crown(c, 0, -13, 12, '#ff5c8a', 0, 1.4);
}

function macaronShot(c: Ctx, rainbow: boolean): void {
  const top = rainbow ? hGrad(c, -11, 11, '#ff9dc4', '#ffd58a', '#a5edc0', '#8fdcff', '#c9adff') : vGrad(c, -9, 0, '#dbf9ea', '#93e0bf');
  const bottom = rainbow ? hGrad(c, -11, 11, '#c9adff', '#8fdcff', '#a5edc0', '#ffd58a', '#ff9dc4') : vGrad(c, 0, 9, '#ffb9d6', '#ff8bbb');
  rrect(c, -11, 0.6, 22, 7.6, 5);
  paint(c, bottom, 1.9);
  scallopPath(c, 0, 0, 10.4, 2, 12, 0.8);
  paint(c, '#fffaf0', 1.3);
  c.beginPath();
  c.moveTo(-11, -1);
  c.bezierCurveTo(-12, -11.4, 12, -11.4, 11, -1);
  c.quadraticCurveTo(0, 1, -11, -1);
  c.closePath();
  paint(c, top, 1.9);
  gloss(c, -5, -5.8, 2.6, 1.1, -0.35, 0.95);
}

function creamOrb(c: Ctx): void {
  scallopPath(c, 0, 1.6, 8.6, 7, 8, 1.7);
  paint(c, jellyGrad(c, 0, 1, 11, '#ffffff', '#fff6fa', '#ffd3e3'), 1.9);
  c.strokeStyle = 'rgba(243,150,188,.7)';
  c.lineWidth = 1.3;
  c.beginPath();
  for (let i = 0; i <= 18; i++) {
    const t = i / 18;
    const r = 1 + t * 6;
    const a = t * TAU * 1.35;
    c.lineTo(Math.cos(a) * r, 2 + Math.sin(a) * r * 0.75);
  }
  c.stroke();
  cherry(c, 0, -6, 3.7, 1.4);
}

function angelCream(c: Ctx): void {
  for (const d of [-1, 1]) {
    for (const [x, y, rx, ry, rot] of [[12, 3.4, 5.6, 2.7, 0.5], [14, -0.4, 7.4, 3, 0.05], [12.6, -4.6, 7.4, 3, -0.45]]) {
      ellipse(c, d * x, y, rx, ry, d * rot);
      paint(c, hGrad(c, -20, 20, '#e8dcff', '#ffffff', '#ffe1ef'), 1.4, '#a57ab5');
    }
  }
  creamOrb(c);
  c.beginPath();
  c.ellipse(0, -14, 6, 1.9, 0, 0, TAU);
  c.lineWidth = 3;
  c.strokeStyle = '#c98a2e';
  c.stroke();
  c.lineWidth = 1.7;
  c.strokeStyle = '#ffe27a';
  c.stroke();
}

function counterStar(c: Ctx): void {
  starPath(c, 0, 0, 13, 5, 0.54);
  paint(c, jellyGrad(c, 0, 0, 13, '#fffbe0', '#ffdc55', '#ffab2e'), 2.1);
  gloss(c, -3.6, -4, 2.3, 1.2, -0.6, 0.98);
  heartPath(c, 0.4, 1.4, 3.5);
  c.fillStyle = '#ff6ba0';
  c.fill();
}

function pinkCandy(c: Ctx): void {
  // Wrapped-candy silhouette: no other shape in the game has twin wrapper fans.
  for (const d of [-1, 1]) {
    c.beginPath();
    c.moveTo(d * 6.4, 0);
    c.lineTo(d * 15, -6.4);
    c.quadraticCurveTo(d * 13.4, -3, d * 16, -0.4);
    c.quadraticCurveTo(d * 13.4, 2.6, d * 15, 6.4);
    c.closePath();
    paint(c, '#ff7ab8', 2.8, '#ffffff');
    paint(c, null, 1.1, '#c2185b');
  }
  ellipse(c, 0, 0, 9.4, 9);
  paint(c, jellyGrad(c, 0, 0, 10, '#ff9ecb', '#ff2f8e', '#d80f6c'), 2.6, '#ffffff');
  ellipse(c, 0, 0, 10.8, 10.4);
  paint(c, null, 1.2, '#c2185b');
  c.save();
  ellipse(c, 0, 0, 7.7, 7.3);
  c.clip();
  c.strokeStyle = 'rgba(255,255,255,.88)';
  c.lineWidth = 1.7;
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + 0.5;
    c.beginPath();
    c.moveTo(0, 0);
    c.quadraticCurveTo(Math.cos(a) * 5, Math.sin(a) * 5, Math.cos(a + 0.9) * 10, Math.sin(a + 0.9) * 10);
    c.stroke();
  }
  c.restore();
  gloss(c, -3.6, -4, 2.3, 1.3, -0.6, 1);
}

function custard(c: Ctx): void {
  c.beginPath();
  c.moveTo(13, 0);
  c.bezierCurveTo(9, 9, -2, 10, -7, 6);
  c.bezierCurveTo(-12, 2, -12, -2, -7, -6);
  c.bezierCurveTo(-2, -10, 9, -9, 13, 0);
  c.closePath();
  paint(c, jellyGrad(c, 2, 0, 11, '#fff0a6', '#ffb52e', '#e67512'), 2.6, '#7b2f3e');
  gloss(c, 0.6, -4, 2.8, 1.3, 0.1, 0.92);
}

const projectileArt: Record<ProjectileEntity['visual'], (c: Ctx) => void> = {
  strawberry: berryHeart,
  strawberry_meteor: cakeMeteor,
  pudding: (c) => puddingShot(c, false),
  royal_pudding: (c) => puddingShot(c, true),
  macaron: (c) => macaronShot(c, false),
  rainbow_macaron: (c) => macaronShot(c, true),
  cream_orb: creamOrb,
  angel_wing: angelCream,
  counter_star: counterStar,
  pink_candy: pinkCandy,
  custard_drop: custard,
  dash_cream: (c) => {
    scallopPath(c, 0, 0, 8, 7.4, 7, 1.8);
    paint(c, jellyGrad(c, 0, 0, 11, '#ffffff', '#fff4f9', '#ffc9de'), 1.8);
    heartPath(c, 0.4, 0.8, 3);
    c.fillStyle = '#ff86b4';
    c.fill();
    gloss(c, -3.6, -3.8, 1.9, 1, -0.5, 0.95);
  },
};

function tail(ctx: Ctx, len: number, w: number, color: string, tip: string): void {
  const g = ctx.createLinearGradient(-len, 0, 0, 0);
  g.addColorStop(0, withAlpha(tip, 0));
  g.addColorStop(1, withAlpha(color, 0.78));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(0, -w);
  ctx.quadraticCurveTo(-len * 0.5, -w * 0.72, -len, 0);
  ctx.quadraticCurveTo(-len * 0.5, w * 0.72, 0, w);
  ctx.closePath();
  ctx.fill();
}

/** Big evolved shots are drawn tighter than their hit area so the hero stays readable. */
const ART_SCALE: Partial<Record<ProjectileEntity['visual'], number>> = {
  pink_candy: 1.08, strawberry_meteor: 0.86, royal_pudding: 0.8, rainbow_macaron: 0.78, angel_wing: 0.68, cream_orb: 0.94,
};

export function drawProjectile(ctx: Ctx, p: ProjectileEntity, time: number): void {
  const s = p.radius / 10;
  const v = p.visual;
  const sprite = getSprite(`pj:${v}`, 46, 46, projectileArt[v]);
  const fade = clamp(p.life / 0.12, 0, 1);
  ctx.save();
  if (v !== 'strawberry_meteor' && v !== 'pudding' && v !== 'royal_pudding') ctx.globalAlpha *= fade;
  ctx.translate(p.x, p.y);
  switch (v) {
    case 'strawberry': {
      ctx.rotate(p.angle);
      tail(ctx, 26 * s, 7 * s, '#ff8fb5', '#ffd4e5');
      ctx.rotate(Math.PI / 2);
      break;
    }
    case 'strawberry_meteor': {
      ctx.rotate(p.angle);
      tail(ctx, 72 * s, 13 * s, '#ff8a3c', '#ff4f8b');
      tail(ctx, 48 * s, 8 * s, '#fff0a0', '#ffb84f');
      for (let i = 0; i < 4; i++) {
        const q = (time * 5 + i / 4) % 1;
        ellipse(ctx, -14 * s - q * 48 * s, Math.sin(i * 9 + time * 12) * 8 * s, (1 - q) * 4 * s, (1 - q) * 4 * s);
        ctx.fillStyle = i % 2 ? '#ffd45d' : '#ff86b4';
        ctx.fill();
      }
      ctx.rotate(-p.angle + Math.sin(time * 14) * 0.2);
      break;
    }
    case 'pudding':
    case 'royal_pudding': {
      const t = 1 - clamp(p.life / p.maxLife, 0, 1);
      const height = Math.sin(t * Math.PI) * 74;
      groundShadow(ctx, 0, 10 * s, 10 * s * (1 - height * 0.005), '#5c3348', 0.3);
      ctx.translate(0, -height);
      if (v === 'royal_pudding') stamp(ctx, halo('#ffd451', 28), 0, 0, s * 0.95);
      ctx.rotate(Math.sin(t * Math.PI * 2) * 0.4);
      const j = Math.sin(time * 26) * 0.09;
      ctx.scale(1 + j, 1 - j);
      break;
    }
    case 'macaron':
      ctx.rotate(p.angle);
      tail(ctx, 28 * s, 8 * s, '#a8e6cf', '#ffc4de');
      ctx.rotate(time * 15 + p.id);
      break;
    case 'rainbow_macaron':
      ctx.rotate(p.angle);
      for (let i = 0; i < 5; i++) {
        ctx.save();
        ctx.translate(0, (i - 2) * 3.3 * s);
        tail(ctx, 46 * s, 2.3 * s, FEVER_RAINBOW[i], FEVER_RAINBOW[i]);
        ctx.restore();
      }
      ctx.rotate(time * 18 + p.id);
      break;
    case 'cream_orb':
    case 'angel_wing': {
      stamp(ctx, halo(v === 'angel_wing' ? '#fff0b8' : '#ffffff', 24, 0.6), 0, 0, s);
      const b = Math.sin(time * 7 + p.id) * 0.06;
      ctx.scale(1 + b, 1 - b);
      break;
    }
    case 'counter_star':
      stamp(ctx, halo('#ffe066', 34, 0.8), 0, 0, s);
      ctx.rotate(p.angle);
      tail(ctx, 58 * s, 10 * s, '#ffe066', '#ff8ad8');
      ctx.rotate(time * 13);
      break;
    case 'pink_candy': {
      const pulse = 0.5 + 0.5 * Math.sin(time * 11 + p.id);
      stamp(ctx, halo('#ff2f8e', 34, 0.9), 0, 0, s * (0.95 + pulse * 0.25));
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = `rgba(255,255,255,${0.95 - pulse * 0.5})`;
      ellipse(ctx, 0, 0, (17.4 + pulse * 4) * s, (17.4 + pulse * 4) * s);
      ctx.stroke();
      ctx.lineWidth = 1.3;
      ctx.strokeStyle = `rgba(255,47,142,${0.9 - pulse * 0.4})`;
      ellipse(ctx, 0, 0, (19.4 + pulse * 4) * s, (19.4 + pulse * 4) * s);
      ctx.stroke();
      ctx.rotate(time * 4 + p.id);
      ctx.scale(1 + pulse * 0.1, 1 + pulse * 0.1);
      break;
    }
    case 'custard_drop':
      stamp(ctx, halo('#ff7a3c', 22, 0.6), 0, 0, s);
      ctx.rotate(p.angle);
      break;
    case 'dash_cream': {
      const b = Math.sin(time * 9 + p.id) * 0.08;
      ctx.scale(1 + b, 1 - b);
      break;
    }
  }
  stamp(ctx, sprite, 0, 0, s * (ART_SCALE[v] ?? 1.12));
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Field zones
// ---------------------------------------------------------------------------

export function drawZone(ctx: Ctx, z: FieldZone, time: number): void {
  const age = 1 - clamp(z.life / z.maxLife, 0, 1);
  const fadeOut = clamp(z.life / (z.maxLife * 0.22), 0, 1);
  const grow = easeOutCubic(clamp(age / 0.12, 0, 1));
  ctx.save();
  ctx.translate(z.x, z.y);
  switch (z.kind) {
    case 'caramel_puddle': {
      ctx.globalAlpha *= (z.evolved ? 0.66 : 0.8) * fadeOut;
      const r = z.radius * grow * 0.94;
      ctx.scale(1, 0.66);
      const sprite = getSprite(`zone:caramel:${z.evolved}`, 220, 220, (c) => {
        scallopPath(c, 0, 4, 88, 88, 9, 6);
        c.fillStyle = 'rgba(92,51,72,.24)';
        c.fill();
        // Glassy in the middle, thick at the rim: a glaze you can see the floor through
        const sauce = c.createRadialGradient(-12, -14, 10, 0, 0, 98);
        sauce.addColorStop(0, 'rgba(255,226,160,.4)');
        sauce.addColorStop(0.62, 'rgba(250,184,92,.66)');
        sauce.addColorStop(1, 'rgba(214,120,44,.98)');
        scallopPath(c, 0, 0, 86, 86, 9, 6);
        paint(c, sauce, 3, '#a8592c');
        scallopPath(c, 0, -2, 62, 60, 8, 5, 0.4);
        c.fillStyle = 'rgba(255,240,196,.26)';
        c.fill();
        gloss(c, -38, -46, 21, 8, -0.6, 0.9);
        gloss(c, 38, 34, 9, 4, -0.5, 0.5);
        if (z.evolved) {
          for (let i = 0; i < 6; i++) {
            starPath(c, Math.cos(i * 1.047) * 54, Math.sin(i * 1.047) * 54, 8.4);
            c.fillStyle = 'rgba(255,236,150,.95)';
            c.fill();
          }
        }
      }, 1.5);
      stamp(ctx, sprite, 0, 0, r / 90);
      for (let i = 0; i < 4; i++) {
        const q = (time * 0.8 + hash(z.id + i)) % 1;
        const a = hash(z.id * 3 + i) * TAU;
        const d = r * 0.6 * hash(z.id + i * 7);
        ellipse(ctx, Math.cos(a) * d, Math.sin(a) * d, q * 7, q * 7);
        ctx.strokeStyle = `rgba(255,232,186,${1 - q})`;
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }
      break;
    }
    case 'cotton_vortex': {
      ctx.globalAlpha *= 0.9 * fadeOut;
      const r = z.radius * grow;
      glow(ctx, 0, 0, r * 1.06, '#e6a8ff', 0.55);
      ctx.lineCap = 'round';
      const cols = ['#ffb4dd', '#d8b2ff', '#ffffff', '#a9dcff'];
      for (let arm = 0; arm < 4; arm++) {
        ctx.beginPath();
        for (let i = 0; i <= 18; i++) {
          const t = i / 18;
          const a = z.spinAngle * 1.3 + (arm * TAU) / 4 + t * 3.5;
          ctx.lineTo(Math.cos(a) * r * (0.12 + t * 0.8), Math.sin(a) * r * (0.12 + t * 0.8) * 0.82);
        }
        ctx.strokeStyle = withAlpha(cols[arm], 0.34);
        ctx.lineWidth = r * 0.22;
        ctx.stroke();
        ctx.strokeStyle = withAlpha(cols[arm], 0.92);
        ctx.lineWidth = r * 0.075;
        ctx.stroke();
      }
      const puff = getSprite('zone:cottonpuff', 44, 44, (c) => {
        scallopPath(c, 0, 0, 13, 12, 8, 3);
        paint(c, jellyGrad(c, 0, 0, 18, '#ffffff', '#f4cfff', '#cf9ef5'), 2);
        gloss(c, -5, -6, 3.2, 1.6, -0.5, 0.95);
      });
      stamp(ctx, puff, 0, 0, (r / 110) * (1.35 + Math.sin(time * 9) * 0.08));
      for (let i = 0; i < 5; i++) {
        const q = (time * 0.9 + i / 5) % 1;
        const a = z.spinAngle * 1.3 + i * 1.7 - q * 3;
        stamp(ctx, puff, Math.cos(a) * r * (1 - q * 0.85), Math.sin(a) * r * (1 - q * 0.85) * 0.82, 0.42 * (1 - q * 0.6));
      }
      break;
    }
    case 'dream_blackhole': {
      ctx.globalAlpha *= fadeOut;
      const r = z.radius * grow;
      glow(ctx, 0, 0, r * 1.12, '#b06bff', 0.7);
      for (let i = 0; i < 7; i++) {
        const rr = r * (0.97 - i * 0.082);
        ctx.save();
        ctx.rotate(z.spinAngle * (0.55 + i * 0.1) + i);
        ctx.beginPath();
        ctx.ellipse(0, 0, rr, rr * 0.86, 0, 0, TAU * 0.76);
        ctx.strokeStyle = withAlpha(FEVER_RAINBOW[i], 0.82);
        ctx.lineWidth = 7.4 - i * 0.5;
        ctx.stroke();
        ctx.restore();
      }
      const core = ctx.createRadialGradient(0, 0, r * 0.04, 0, 0, r * 0.4);
      core.addColorStop(0, '#fff3ff');
      core.addColorStop(0.24, '#ff9fe0');
      core.addColorStop(0.55, '#6d3bc4');
      core.addColorStop(1, '#2f1c6b');
      ellipse(ctx, 0, 0, r * 0.38, r * 0.36);
      paint(ctx, core, 3, '#ffd9ff');
      for (let i = 0; i < 12; i++) {
        const q = (time * 0.7 + i / 12) % 1;
        const a = i * 2.4 + q * 4.6 + z.spinAngle * 0.4;
        const d = r * (1.02 - q * 0.8);
        ctx.fillStyle = i % 2 ? '#ffffff' : FEVER_RAINBOW[i % 7];
        twinklePath(ctx, Math.cos(a) * d, Math.sin(a) * d * 0.88, 7.4 * (1 - q * 0.6));
        ctx.fill();
      }
      break;
    }
    case 'heal_nova': {
      const t = easeOutCubic(age);
      ctx.globalAlpha *= 1 - age;
      glow(ctx, 0, 0, z.radius * t, '#a9f5c4', 0.7);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 9 * (1 - age);
      ellipse(ctx, 0, 0, z.radius * t, z.radius * t);
      ctx.stroke();
      ctx.strokeStyle = '#7fe3a8';
      ctx.lineWidth = 4.4 * (1 - age);
      ctx.stroke();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU + age;
        heartPath(ctx, Math.cos(a) * z.radius * t * 0.8, Math.sin(a) * z.radius * t * 0.8 - age * 22, 8.4);
        paint(ctx, i % 2 ? '#ff9cc0' : '#9af0bb', 1.8, '#ffffff');
      }
      break;
    }
    case 'meteor_impact': {
      const t = easeOutCubic(age);
      ctx.globalAlpha *= 1 - age * age;
      glow(ctx, 0, 0, z.radius * 1.2, '#ff9d5c', 0.75 * (1 - age));
      ctx.lineWidth = 3;
      scallopPath(ctx, 0, 0, z.radius * (0.3 + t * 0.66), z.radius * (0.3 + t * 0.66), 12, z.radius * 0.07, age * 0.6);
      paint(ctx, withAlpha('#fff0b0', 0.85 * (1 - age)), 4, '#ff7fae');
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * TAU + z.id;
        const d = z.radius * t * (0.8 + hash(i) * 0.4);
        ellipse(ctx, Math.cos(a) * d, Math.sin(a) * d, 10 * (1 - age), 10 * (1 - age));
        paint(ctx, i % 3 ? '#ffffff' : '#ff86b0', 1.6, '#ffb6d0');
      }
      break;
    }
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Pickups
// ---------------------------------------------------------------------------

function starCandy(c: Ctx, big: boolean): void {
  starPath(c, 0, 0, big ? 13 : 8.6, 5, 0.6);
  if (big) paint(c, jellyGrad(c, 0, 0, 13, '#f4e4ff', '#c79bff', '#8f63ec'), 2.1);
  else paint(c, jellyGrad(c, 0, 0, 9, '#e9fbff', '#79dcff', '#42aef0'), 1.8);
  const k = big ? 1.4 : 1;
  gloss(c, -2.5 * k, -2.9 * k, 1.7 * k, 0.9 * k, -0.6, 0.98);
  if (big) {
    c.fillStyle = '#4a2840';
    for (const d of [-1, 1]) {
      ellipse(c, d * 3, 1.4, 1.05, 1.5);
      c.fill();
    }
    c.fillStyle = 'rgba(255,120,175,.75)';
    for (const d of [-1, 1]) {
      ellipse(c, d * 5.2, 3.8, 1.5, 0.95);
      c.fill();
    }
  }
}

/** Konpeito: a many-bumped sugar star with an embossed star, turning like a coin. */
function konpeito(c: Ctx): void {
  scallopPath(c, 0, 0, 7.7, 7.7, 10, 1.4);
  paint(c, jellyGrad(c, 0, 0, 10, '#fffbd6', '#ffd451', '#f5a02a'), 1.9, '#9a5a2a');
  starPath(c, 0, 0.2, 4.5, 5, 0.54);
  paint(c, '#fff5b4', 0.9, '#e3952b');
  gloss(c, -3.6, -4, 1.9, 0.9, -0.6, 0.98);
}

function heartJelly(c: Ctx): void {
  heartPath(c, 0, 0, 11);
  paint(c, jellyGrad(c, 0, 0, 12, '#ffd0df', '#ff6b97', '#e8386f'), 2.2);
  gloss(c, -5, -5, 2.9, 1.7, -0.6, 0.98);
  c.fillStyle = 'rgba(255,255,255,.38)';
  ellipse(c, 2.6, 4, 4, 2, -0.7);
  c.fill();
}

function magnetStar(c: Ctx): void {
  starPath(c, 0, 0, 13.4, 5, 0.6);
  paint(c, jellyGrad(c, 0, 0, 13, '#fff9d0', '#ffe066', '#ffb733'), 2.1);
  c.lineCap = 'butt';
  for (const [w, col] of [[7.4, INK], [4, '#ff5f8f']] as const) {
    c.beginPath();
    c.moveTo(-3.6, 5);
    c.lineTo(-3.6, 0);
    c.arc(0, 0, 3.6, Math.PI, 0);
    c.lineTo(3.6, 5);
    c.lineWidth = w * 0.72;
    c.strokeStyle = col;
    c.stroke();
  }
  c.fillStyle = '#ffffff';
  c.fillRect(-5, 3.4, 2.8, 2);
  c.fillRect(2.2, 3.4, 2.8, 2);
}

function chest(c: Ctx, boss: boolean): void {
  const wood: [string, string, string] = boss ? ['#ffd8f0', '#e79bff', '#a96be8'] : ['#ffd0df', '#ff9dbb', '#e8749b'];
  rrect(c, -18, -3, 36, 20, 6);
  paint(c, vGrad(c, -3, 17, ...wood), 2.5);
  c.beginPath();
  c.moveTo(-19.4, -1);
  c.bezierCurveTo(-20.4, -20, 20.4, -20, 19.4, -1);
  c.closePath();
  paint(c, vGrad(c, -16, 0, '#fffafd', wood[0], wood[1]), 2.5);
  // Cream trim where the lid meets the box
  c.beginPath();
  c.moveTo(-20, -2);
  c.lineTo(20, -2);
  for (let i = 0; i < 7; i++) c.quadraticCurveTo(17.1 - i * 5.72, 5, 14.3 - i * 5.72, 0);
  c.closePath();
  paint(c, '#fffdf4', 1.7);
  c.fillStyle = '#ffce4f';
  c.strokeStyle = '#9a5a2a';
  c.lineWidth = 1.7;
  rrect(c, -4, -15.6, 8, 32.4, 1.6);
  c.fill();
  c.stroke();
  ellipse(c, 0, 4.4, 5.4, 5.6);
  paint(c, jellyGrad(c, 0, 4, 6, '#fff7c2', '#ffd451', '#eda02c'), 1.9, '#9a5a2a');
  heartPath(c, 0, 4.6, 2.7);
  c.fillStyle = '#ff5f8f';
  c.fill();
  bow(c, 0, -14.6, 9, '#ffc941', 0, 2);
  gloss(c, -12, -10, 3.4, 1.4, -0.5, 0.95);
  if (boss) crown(c, 0, -25, 14, '#ff5c8a', 0, 1.5);
}

const pickupArt: Record<PickupKind, (c: Ctx) => void> = {
  xp_small: (c) => starCandy(c, false),
  xp_big: (c) => starCandy(c, true),
  coin: konpeito,
  heart: heartJelly,
  magnet_star: magnetStar,
  chest: (c) => chest(c, false),
};

const PICKUP_GLOW: Record<PickupKind, string> = {
  xp_small: '#7fe0ff',
  xp_big: '#c79bff',
  coin: '#ffd451',
  heart: '#ff86ab',
  magnet_star: '#ffe066',
  chest: '#ffd451',
};

export function drawPickupIcon(ctx: Ctx, kind: PickupKind, x: number, y: number, scale: number, boss = false): void {
  const sprite = boss && kind === 'chest'
    ? getSprite('pk:chest:boss', 64, 72, (c) => chest(c, true))
    : getSprite(`pk:${kind}`, kind === 'chest' ? 60 : 36, kind === 'chest' ? 60 : 36, pickupArt[kind]);
  stamp(ctx, sprite, x, y, scale);
}

export function drawPickup(ctx: Ctx, p: PickupEntity, time: number, shadow = '#a34e78', shadowAlpha = 0.2): void {
  const big = p.kind === 'chest';
  const bob = Math.sin(time * (big ? 2.6 : 3.8) + p.bobPhase);
  if (!p.magnetized) groundShadow(ctx, p.x, p.y + (big ? 21 : 12), big ? 20 : 7.4 - bob, shadow, shadowAlpha);
  ctx.save();
  ctx.translate(p.x, p.y - bob * 3 - 2);
  const pulse = 1 + Math.sin(time * 5 + p.bobPhase) * 0.12;
  const r = big ? 46 : p.kind === 'xp_big' || p.kind === 'magnet_star' || p.kind === 'heart' ? 22 : 15;
  stamp(ctx, halo(PICKUP_GLOW[p.kind], r, 0.55), 0, 0, pulse);
  if (big) {
    ctx.save();
    ctx.rotate(time * 0.5);
    for (let i = 0; i < 8; i++) {
      ctx.rotate(TAU / 8);
      const g = ctx.createLinearGradient(0, 0, 0, -48);
      const c = p.bossChest ? FEVER_RAINBOW[i % 7] : '#fff0a6';
      g.addColorStop(0, withAlpha(c, 0.75));
      g.addColorStop(1, withAlpha(c, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-7, -48);
      ctx.lineTo(7, -48);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    const j = Math.max(0, Math.sin(time * 5 + p.bobPhase)) ** 6 * 0.12;
    ctx.scale(1 + j, 1 - j);
    ctx.rotate(Math.sin(time * 20) * j * 0.5);
  } else if (p.kind === 'coin') {
    const turn = Math.cos(time * 4.4 + p.bobPhase);
    ctx.scale(Math.sign(turn || 1) * Math.max(0.24, Math.abs(turn)), 1);
  } else if (p.kind === 'heart') {
    const b = Math.max(0, Math.sin(time * 6)) * 0.14;
    ctx.scale(1 + b, 1 + b);
  } else {
    ctx.rotate(Math.sin(time * 2.4 + p.bobPhase) * 0.3);
  }
  drawPickupIcon(ctx, p.kind, 0, 0, 1, p.bossChest);
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Telegraphs: lace doilies and ribbon lanes
// ---------------------------------------------------------------------------

export function drawTelegraph(ctx: Ctx, z: TelegraphZone, time: number): void {
  const p = clamp(z.progress, 0, 1);
  const urgent = p > 0.72 ? 0.5 + 0.5 * Math.sin(time * 34) : 0;
  const hot = '#ff3f80';
  ctx.save();
  if (z.shape === 'circle') {
    ctx.translate(z.x, z.y);
    const r = z.radius;
    const lace = getSprite('tele:lace', 240, 240, (c) => {
      scallopPath(c, 0, 0, 98, 98, 22, 4);
      c.fillStyle = 'rgba(255,120,165,.24)';
      c.fill();
      c.lineWidth = 5.4;
      c.strokeStyle = '#ffffff';
      c.stroke();
      c.lineWidth = 2.6;
      c.strokeStyle = hot;
      c.stroke();
      for (let i = 0; i < 22; i++) {
        const a = (i / 22) * TAU;
        ellipse(c, Math.cos(a) * 95, Math.sin(a) * 95, 3.1, 3.1);
        c.fillStyle = '#ffffff';
        c.fill();
        if (i % 2 === 0) {
          c.save();
          c.rotate(a);
          c.translate(0, -78);
          heartPath(c, 0, 0, 5);
          c.fillStyle = 'rgba(255,255,255,.85)';
          c.fill();
          c.restore();
        }
      }
      c.setLineDash([5, 6]);
      c.lineWidth = 2;
      c.strokeStyle = 'rgba(255,255,255,.9)';
      ellipse(c, 0, 0, 64, 64);
      c.stroke();
    }, 1.8);
    ctx.save();
    ctx.rotate(time * 0.35);
    stamp(ctx, lace, 0, 0, r / 100);
    ctx.restore();
    ellipse(ctx, 0, 0, r * p, r * p);
    ctx.fillStyle = withAlpha(hot, 0.26 + urgent * 0.24);
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
  } else {
    const ex = z.endX ?? z.x;
    const ey = z.endY ?? z.y;
    const len = Math.hypot(ex - z.x, ey - z.y);
    const w = z.width ?? z.radius * 2;
    ctx.translate(z.x, z.y);
    ctx.rotate(Math.atan2(ey - z.y, ex - z.x));
    rrect(ctx, 0, -w / 2, len, w, Math.min(18, w / 2));
    ctx.fillStyle = 'rgba(255,120,165,.24)';
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = withAlpha(hot, 0.28 + urgent * 0.24);
    ctx.fillRect(0, (-w / 2) * p, len, w * p);
    // Marching ribbon chevrons make the firing direction readable at a glance
    ctx.strokeStyle = 'rgba(255,255,255,.75)';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let x = ((time * 110) % 48) - 48; x < len; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, -w * 0.27);
      ctx.lineTo(x + 15, 0);
      ctx.lineTo(x, w * 0.27);
      ctx.stroke();
    }
    ctx.restore();
    for (const d of [-1, 1]) {
      ctx.setLineDash([1, 10]);
      ctx.lineCap = 'round';
      ctx.lineWidth = 8.4;
      ctx.strokeStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(0, (d * w) / 2);
      ctx.lineTo(len, (d * w) / 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = hot;
      ctx.stroke();
    }
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Prismatic chain lightning
// ---------------------------------------------------------------------------

export function drawLightning(ctx: Ctx, a: LightningArc, time: number): void {
  const n = a.points.length;
  if (n < 2) return;
  const alpha = clamp(a.life / a.maxLife, 0, 1);
  const first = a.points[0];
  const last = a.points[n - 1];
  const trace = (jitter: number, seed: number): void => {
    ctx.beginPath();
    ctx.moveTo(first.x, first.y);
    for (let i = 1; i < n; i++) {
      const q = a.points[i];
      const k = i === n - 1 ? 0 : jitter;
      const f = Math.floor(time * 30);
      ctx.lineTo(q.x + (hash(i * 7 + seed + f) - 0.5) * k, q.y + (hash(i * 13 + seed + f) - 0.5) * k);
    }
  };
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const g = ctx.createLinearGradient(first.x, first.y, last.x + 0.01, last.y);
  const cols = a.evolved ? ['#ffe066', '#ff9be6', '#86dcff', '#ffe066'] : ['#7fe9ff', '#b8a4ff', '#7fe9ff'];
  cols.forEach((c, i) => g.addColorStop(i / (cols.length - 1), c));
  const w = a.evolved ? 1.4 : 1;
  ctx.strokeStyle = g;
  trace(5, a.id);
  ctx.globalAlpha *= 0.34;
  ctx.lineWidth = 17 * w;
  ctx.stroke();
  ctx.globalAlpha /= 0.34;
  ctx.lineWidth = 6.6 * w;
  ctx.stroke();
  ctx.lineWidth = 2.5 * w;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  ctx.lineWidth = 1.6 * w;
  ctx.strokeStyle = g;
  trace(26, a.id + 50);
  ctx.stroke();
  const r = (a.evolved ? 15 : 10) * (0.7 + alpha * 0.5);
  for (const q of a.evolved ? [first, last] : [last]) {
    if (a.evolved) starPath(ctx, q.x, q.y, r, 5, 0.5, time * 6);
    else twinklePath(ctx, q.x, q.y, r * 1.5);
    paint(ctx, '#ffffff', 2.4, a.evolved ? '#ffc93f' : '#5fcfff');
  }
  ctx.restore();
}

