import {
  RAINBOW,
  circle,
  clamp,
  cachedGradient,
  easeOutBack,
  easeOutCubic,
  ellipse,
  fillStroke,
  hash,
  heartPath,
  roundRectPath,
  sparklePath,
  starPath,
  type Ctx,
} from './draw-utils';

export const GACHA_W = 240;
export const GACHA_H = 236;

export type GachaStage = 'idle' | 'spinning' | 'capsule';

const OUTLINE = '#8A4A6A';

const CAPSULES = [
  [84, 118], [112, 124], [141, 122], [165, 108], [70, 98], [98, 101], [127, 102],
  [153, 88], [80, 76], [109, 79], [137, 74], [165, 74], [95, 57], [122, 55],
] as const;

export function drawGachaMachine(ctx: Ctx, stage: GachaStage, progress: number, t: number): void {
  const spinning = stage === 'spinning';
  const shake = spinning ? Math.sin(t * 46) * 1.8 * Math.sin(progress * Math.PI) : 0;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.translate(shake, spinning ? Math.abs(Math.sin(t * 18)) * -2 : 0);

  ctx.fillStyle = 'rgba(138,74,106,.16)';
  ellipse(ctx, 120, 228, 84, 7);
  ctx.fill();

  // Cat ears on the lid
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(120 + s * 20, 26);
    ctx.quadraticCurveTo(120 + s * 38, -2, 120 + s * 46, 4);
    ctx.quadraticCurveTo(120 + s * 58, 18, 120 + s * 56, 46);
    ctx.closePath();
    fillStroke(ctx, '#FF9FC3', OUTLINE, 2.6);
    ctx.beginPath();
    ctx.moveTo(120 + s * 33, 24);
    ctx.quadraticCurveTo(120 + s * 42, 8, 120 + s * 45, 13);
    ctx.quadraticCurveTo(120 + s * 50, 24, 120 + s * 49, 34);
    ctx.closePath();
    ctx.fillStyle = '#FFE0EC';
    ctx.fill();
  }

  // Glass dome with capsules
  circle(ctx, 120, 84, 68);
  fillStroke(ctx, '#F4FBFF', OUTLINE, 2.8);
  ctx.save();
  circle(ctx, 120, 84, 66);
  ctx.clip();
  CAPSULES.forEach(([x, y], i) => {
    const j = spinning ? 7 * Math.sin(progress * Math.PI) : 0.5;
    const px = x + Math.sin(t * (spinning ? 21 : 1.4) + i * 2.3) * j;
    const py = y + Math.cos(t * (spinning ? 25 : 1.1) + i * 1.7) * j - (spinning ? j * 0.8 : 0);
    drawCapsule(ctx, px, py, 14.5, RAINBOW[i % 6] as string, hash(i) * 6 + (spinning ? t * 5 : 0));
  });
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,255,255,.9)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(120, 84, 55, 3.5, 4.25);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(120, 84, 55, 4.42, 4.5);
  ctx.stroke();

  // Body
  roundRectPath(ctx, 46, 134, 148, 90, 26);
  fillStroke(
    ctx,
    cachedGradient(ctx, 'gacha:body', () => {
      const g = ctx.createLinearGradient(0, 134, 0, 224);
      g.addColorStop(0, '#FFB8D3');
      g.addColorStop(1, '#FF82AF');
      return g;
    }),
    OUTLINE,
    2.8,
  );
  roundRectPath(ctx, 38, 126, 164, 18, 9);
  fillStroke(ctx, '#FFF4F8', OUTLINE, 2.6);
  for (let i = 0; i < 9; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#FFC6DA' : '#FFE99A';
    circle(ctx, 52 + i * 17, 135, 3.4);
    ctx.fill();
  }
  ctx.fillStyle = 'rgba(255,255,255,.55)';
  ellipse(ctx, 64, 158, 5, 9, 0.35);
  ctx.fill();

  // Face
  for (const s of [-1, 1]) {
    const x = 120 + s * 42;
    ctx.fillStyle = '#5A3342';
    if (spinning) {
      ctx.strokeStyle = '#5A3342';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x + s * 6, 157);
      ctx.lineTo(x - s * 5, 163);
      ctx.lineTo(x + s * 6, 169);
      ctx.stroke();
    } else {
      ellipse(ctx, x, 163, 6, 7.4);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      circle(ctx, x - 1.8, 160.4, 2.4);
      ctx.fill();
      circle(ctx, x + 2, 166, 1.2);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,72,130,.42)';
    ellipse(ctx, x + s * 5, 177, 8, 5);
    ctx.fill();
  }

  // Handle
  ctx.save();
  ctx.translate(120, 169);
  circle(ctx, 0, 0, 20);
  fillStroke(ctx, '#FFF7DA', OUTLINE, 2.6);
  ctx.rotate(spinning ? easeOutCubic(progress) * Math.PI * 4 : 0);
  roundRectPath(ctx, -17, -5.5, 34, 11, 5.5);
  fillStroke(ctx, '#FFCB52', OUTLINE, 2.2);
  starPath(ctx, 0, 0, 7);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.restore();

  // Chute
  roundRectPath(ctx, 96, 196, 48, 24, 11);
  fillStroke(ctx, '#A84A72', OUTLINE, 2.6);
  ctx.fillStyle = 'rgba(255,255,255,.28)';
  roundRectPath(ctx, 101, 199, 38, 4, 2);
  ctx.fill();
  ctx.restore();

  if (stage === 'capsule') {
    const k = clamp(progress / 0.55, 0, 1);
    const wob = progress > 0.5 ? Math.sin(progress * 60) * 0.22 : 0;
    const y = 208 - easeOutCubic(k) * 104;
    const r = 13 + easeOutBack(k) * 41;
    ctx.save();
    ctx.globalAlpha = k * 0.55;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, GACHA_W, GACHA_H);
    ctx.restore();
    drawCapsule(ctx, 120, y, r, '#FF8DB6', wob);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + t * 2;
      const d = r + 14 + Math.sin(t * 8 + i) * 5;
      ctx.fillStyle = RAINBOW[i % 6] as string;
      if (i % 2 === 0) sparklePath(ctx, 120 + Math.cos(a) * d, y + Math.sin(a) * d, 8 * k);
      else heartPath(ctx, 120 + Math.cos(a) * d, y + Math.sin(a) * d, 5 * k);
      ctx.fill();
    }
  }
}

function drawCapsule(ctx: Ctx, x: number, y: number, r: number, color: string, rot: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  circle(ctx, 0, 0, r);
  fillStroke(ctx, '#FFFFFF', OUTLINE, Math.max(1.4, r * 0.055));
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.94, Math.PI, 0);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.fillStyle = 'rgba(138,74,106,.35)';
  ctx.fillRect(-r * 0.94, -r * 0.05, r * 1.88, r * 0.1);
  ctx.restore();
  ctx.fillStyle = 'rgba(255,255,255,.8)';
  ellipse(ctx, x - r * 0.4, y - r * 0.5, r * 0.22, r * 0.12, -0.7);
  ctx.fill();
}
