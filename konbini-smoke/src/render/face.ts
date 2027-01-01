import { INK, clamp, curve, ellipse, ink, line, roundRect, type Ctx } from './draw';

export interface EyeStyle {
  open: number;
  /** pupil offset, -1..1 */
  dx: number;
  dy: number;
  pupil: number;
  rx: number;
  ry: number;
  lash?: boolean;
  star?: boolean;
  iris?: string;
}

export function eye(ctx: Ctx, x: number, y: number, s: EyeStyle): void {
  const open = clamp(s.open, 0, 1.2);
  if (open < 0.14) {
    curve(ctx, [x - s.rx, y], [x, y + s.ry * 0.55], [x + s.rx, y], 5);
    return;
  }
  const ry = s.ry * Math.min(open, 1.1);
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(x, y, s.rx, ry, 0, 0, Math.PI * 2);
  ink(ctx, '#ffffff', 4);
  ctx.clip();
  const px = x + s.dx * s.rx * 0.5;
  const py = y + s.dy * s.ry * 0.5;
  if (s.star) {
    ellipse(ctx, px, py, s.pupil * 1.35, s.pupil * 1.35, s.iris ?? '#7c3aed', 0);
    ellipse(ctx, px - 3, py - 4, s.pupil * 0.55, s.pupil * 0.55, '#ffffff', 0);
    ellipse(ctx, px + 4, py + 4, s.pupil * 0.28, s.pupil * 0.28, '#ffffff', 0);
  } else {
    ellipse(ctx, px, py, s.pupil, s.pupil, s.iris ?? INK, 0);
    ellipse(ctx, px - s.pupil * 0.3, py - s.pupil * 0.35, s.pupil * 0.32, s.pupil * 0.32, '#ffffff', 0);
  }
  ctx.restore();
  // Heavy upper lid gives a half-closed stare its deadpan look.
  if (open < 0.85) line(ctx, [[x - s.rx - 2, y - ry * 0.72], [x + s.rx + 2, y - ry * 0.72]], 6);
  if (s.lash) {
    line(ctx, [[x + s.rx, y - ry * 0.5], [x + s.rx + 8, y - ry * 0.5 - 6]], 4);
    line(ctx, [[x + s.rx - 3, y - ry * 0.8], [x + s.rx + 4, y - ry * 0.8 - 8]], 4);
  }
}

/** angle > 0 pinches the brows inwards (angry); < 0 lifts them (worried). */
export function brow(ctx: Ctx, x: number, y: number, side: -1 | 1, len: number, angle: number, lw: number, color = INK): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-side * angle);
  line(ctx, [[-len / 2, 0], [len / 2, 0]], lw, color);
  ctx.restore();
}

export type MouthKind = 'flat' | 'smile' | 'smirk' | 'frown' | 'wavy' | 'o' | 'shout' | 'grin' | 'teeth' | 'agape';

export function mouth(ctx: Ctx, kind: MouthKind, x: number, y: number, w: number, t: number): void {
  switch (kind) {
    case 'flat':
      line(ctx, [[x - w * 0.4, y], [x + w * 0.4, y]], 5);
      break;
    case 'smile':
      curve(ctx, [x - w * 0.5, y - 3], [x, y + w * 0.38], [x + w * 0.5, y - 3], 5);
      break;
    case 'smirk':
      curve(ctx, [x - w * 0.4, y + 3], [x + w * 0.15, y + 8], [x + w * 0.5, y - 8], 5);
      break;
    case 'frown':
      curve(ctx, [x - w * 0.45, y + 6], [x, y - w * 0.28], [x + w * 0.45, y + 6], 5);
      break;
    case 'wavy': {
      ctx.beginPath();
      for (let i = 0; i <= 14; i += 1) {
        const px = x - w * 0.5 + (i / 14) * w;
        const py = y + Math.sin(i * 1.35 + t * 0.012) * 4.5;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ink(ctx, null, 5);
      break;
    }
    case 'o':
      ellipse(ctx, x, y + 2, w * 0.17, w * 0.2, '#7f1d1d', 4.5);
      break;
    case 'grin':
      ctx.beginPath();
      ctx.moveTo(x - w * 0.5, y - 6);
      ctx.quadraticCurveTo(x, y - 2, x + w * 0.5, y - 6);
      ctx.quadraticCurveTo(x + w * 0.38, y + w * 0.52, x, y + w * 0.52);
      ctx.quadraticCurveTo(x - w * 0.38, y + w * 0.52, x - w * 0.5, y - 6);
      ink(ctx, '#991b1b', 5);
      ellipse(ctx, x, y + w * 0.38, w * 0.2, w * 0.1, '#fb7185', 0);
      break;
    case 'shout': {
      const j = Math.sin(t * 0.05) * 2;
      roundRect(ctx, x - w * 0.5, y - 12 + j, w, w * 0.72, 12, '#7f1d1d', 5);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x - w * 0.5 + 5, y - 9 + j, w - 10, 9);
      ellipse(ctx, x, y + w * 0.44 + j, w * 0.26, w * 0.12, '#fb7185', 0);
      break;
    }
    case 'teeth': {
      const j = Math.sin(t * 0.06) * 1.5;
      roundRect(ctx, x - w * 0.5, y - 9 + j, w, 20, 7, '#ffffff', 5);
      line(ctx, [[x - w * 0.5, y + 1 + j], [x + w * 0.5, y + 1 + j]], 3);
      for (let i = -2; i <= 2; i += 1) line(ctx, [[x + i * w * 0.17, y - 8 + j], [x + i * w * 0.17, y + 10 + j]], 3);
      break;
    }
    case 'agape':
      ellipse(ctx, x, y + w * 0.2, w * 0.34, w * 0.44, '#450a0a', 5);
      break;
  }
}

/** Classic cross-shaped anger vein. */
export function angerMark(ctx: Ctx, x: number, y: number, s: number, t: number): void {
  ctx.save();
  ctx.translate(x, y);
  const k = s * (1 + Math.sin(t * 0.015) * 0.12);
  ctx.scale(k, k);
  for (let i = 0; i < 4; i += 1) {
    ctx.rotate(Math.PI / 2);
    curve(ctx, [4, 15], [5, 5], [15, 4], 6, '#dc2626');
  }
  ctx.restore();
}

export function blush(ctx: Ctx, x: number, y: number, r: number, color = 'rgba(244,63,94,.38)'): void {
  ellipse(ctx, x, y, r * 1.35, r * 0.8, color, 0);
}
