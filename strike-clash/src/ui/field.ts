import type { MatchRules, MatchState, TeamSide } from '../shared/types';
import { colors } from './pixelSprites';

export type Context = CanvasRenderingContext2D;
export const padX = 68,
  padY = 48,
  tau = Math.PI * 2;
export function arc(
  c: Context,
  x: number,
  y: number,
  r: number,
  color: string,
  width = 2,
  start = 0,
  end = tau,
) {
  c.beginPath();
  c.arc(x, y, Math.max(0, r), start, end);
  c.strokeStyle = color;
  c.lineWidth = width;
  c.stroke();
}
export function line(c: Context, points: number[], color: string, width = 2, fill = false) {
  c.beginPath();
  for (let i = 0; i < points.length; i += 2) c.lineTo(points[i], points[i + 1]);
  if (fill) {
    c.fillStyle = color;
    c.fill();
  } else {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.stroke();
  }
}
export function glow(c: Context, x: number, y: number, r: number, color: string) {
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(1, color.slice(0, 7) + '00');
  c.fillStyle = g;
  c.fillRect(x - r, y - r, 2 * r, 2 * r);
}

export function paintStadium(c: Context, r: MatchRules) {
  const { fieldWidth: w, fieldHeight: h, goalWidth: g } = r;
  const mid = h / 2,
    circle = Math.min(h * 0.165, w * 0.14);
  c.fillStyle = '#080f22';
  c.fillRect(-padX, -padY, w + padX * 2, h + padY * 2);
  let seed = 47;
  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  for (let y = -46; y < h + 48; y += 7)
    for (let x = -66; x < w + 65; x += 7) {
      if (y > -25 && y < h + 22 && x > -28 && x < w + 25) continue;
      const col = x < w / 2 ? '#45ddff' : '#ff6483';
      c.fillStyle = random() < 0.12 ? '#e2ecff' : col;
      c.globalAlpha = 0.09 + random() ** 3 * 0.58;
      c.fillRect(x + Math.floor(random() * 3), y, 4, random() > 0.75 ? 6 : 3);
    }
  c.globalAlpha = 1;
  c.lineJoin = 'bevel';
  for (const side of ['A', 'B'] as const) {
    c.save();
    if (side === 'B') {
      c.translate(w, h);
      c.rotate(Math.PI);
    }
    const col = colors[side];
    for (const edge of [0, h]) {
      const sign = edge === 0 ? -1 : 1;
      c.fillStyle = '#192942';
      c.fillRect(-21, edge, w / 2 + 21, sign * 23);
      c.fillStyle = '#0c162d';
      c.fillRect(-17, edge + sign * 4, w / 2 + 17, sign * 15);
      for (let x = 0; x < w / 2 - 15; x += 20) {
        line(c, [x, edge + sign * 16, x + 6, edge + sign * 7], col + '56', 6);
      }
      c.shadowColor = col;
      c.shadowBlur = 9;
      for (let j = 0; j < 3; j++) {
        c.fillStyle = col;
        c.fillRect((j * w) / 6 + 8, edge + sign * 21, w / 6 - 17, sign * 3);
      }
      c.shadowBlur = 0;
    }
    c.fillStyle = '#172441';
    c.fillRect(-24, -16, 24, h + 32);
    c.fillStyle = '#0f1931';
    c.fillRect(-20, -12, 15, h + 24);
    for (let y = 6; y < h; y += 17) {
      c.fillStyle = col + '6a';
      c.fillRect(-17, y, 9, 4);
    }
    for (const y of [0, h]) {
      const s = y === 0 ? 1 : -1;
      line(c, [-24, y + s * 52, -24, y - s * 8, -9, y - s * 23, 52, y - s * 23], col, 5);
      line(c, [-17, y + s * 27, -17, y, -1, y - s * 16, 28, y - s * 16], col + '99', 3);
    }
    c.restore();
  }
  // Cool layered turf with staggered pixel tufts and fine illuminated markings.
  const bg = c.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#10364c');
  bg.addColorStop(0.45, '#135366');
  bg.addColorStop(1, '#0e344c');
  c.fillStyle = bg;
  c.fillRect(0, 0, w, h);
  for (let i = 0; i < 12; i += 2) {
    c.fillStyle = '#53d8ca10';
    c.fillRect((w * i) / 12, 0, w / 12, h);
  }
  for (let i = 0; i < (w * h) / 78; i++) {
    c.fillStyle = i % 2 ? '#b6ffef0b' : '#00172f1f';
    c.fillRect(Math.floor(random() * w), Math.floor(random() * h), random() > 0.8 ? 6 : 3, 2);
  }
  for (let y = 20; y < h; y += 40)
    for (let x = 20; x < w; x += 40) {
      c.fillStyle = '#a1fff124';
      c.fillRect(x, y, 2, 2);
    }
  const white = '#8de4e5a8';
  c.strokeStyle = white;
  c.lineWidth = 3;
  c.strokeRect(1, 1, w - 2, h - 2);
  line(c, [w / 2, 0, w / 2, h], white, 3);
  arc(c, w / 2, mid, circle, white, 3);
  arc(c, w / 2, mid, circle - 9, '#9cffff43', 1);
  arc(c, w / 2, mid, 5, '#cdffff', 7);
  for (const side of ['A', 'B'] as TeamSide[]) {
    c.save();
    if (side === 'B') {
      c.translate(w, h);
      c.rotate(Math.PI);
    }
    const col = colors[side];
    const areaW = Math.min(w * 0.155, h * 0.29),
      areaH = Math.min(h * 0.82, g + h * 0.24);
    const grad = c.createLinearGradient(0, 0, w * 0.35, 0);
    grad.addColorStop(0, col + '32');
    grad.addColorStop(1, col + '00');
    c.fillStyle = grad;
    c.fillRect(0, 0, w * 0.35, h);
    c.fillStyle = col + '0e';
    c.fillRect(0, mid - areaH / 2, areaW, areaH);
    c.strokeStyle = white;
    c.lineWidth = 3;
    c.strokeRect(1, mid - areaH / 2, areaW, areaH);
    c.strokeRect(1, mid - g / 2 - 18, areaW * 0.36, g + 36);
    arc(c, areaW * 0.72, mid, areaW * 0.5, white, 3, -0.97, 0.97);
    arc(c, areaW * 0.72, mid, 3, white, 5);
    for (const y of [0, h]) {
      const s = y === 0 ? 1 : -1;
      arc(c, 0, y, 34, white, 3, y ? Math.PI * 1.5 : 0, y ? tau : Math.PI / 2);
      line(c, [0, y + s * 59, 0, y, 59, y], col, 5);
      for (let i = 0; i < 3; i++) line(c, [12 + i * 12, y + s * 54, 24 + i * 12, y + s * 42], col + '90', 4);
    }
    c.setLineDash([7, 11]);
    line(c, [w * 0.25, 0, w * 0.25, h], '#98ffff38', 2);
    c.setLineDash([]);
    for (const y of [h * 0.1, h * 0.9])
      for (let i = 0; i < 3; i++) {
        const x = w * 0.33 + i * 18;
        line(c, [x, y - 9, x + 9, y, x, y + 9], col + '45', 6);
      }
    c.restore();
  }
}

export function animateStadium(c: Context, s: MatchState, t: number) {
  const { fieldWidth: w, fieldHeight: h, goalWidth: g } = s.rules;
  for (let n = 0; n < 80; n++) {
    const x = (n * 179.5) % w;
    c.fillStyle = x < w / 2 ? '#ccffff' : '#ffd3e0';
    c.globalAlpha = Math.max(0, Math.sin(n * 47 + t * 4)) ** 5;
    c.fillRect(x, n % 2 ? h + 32 + (n % 11) : -32 - (n % 11), 4, 4);
  }
  c.globalAlpha = 1;
  for (const side of ['A', 'B'] as const) {
    c.save();
    if (side === 'B') {
      c.translate(w, h);
      c.rotate(Math.PI);
    }
    const col = colors[side],
      scored = s.phase === 'goal_scored' && s.lastGoal?.team !== side;
    c.translate(0, h / 2 - g / 2);
    glow(c, 0, g / 2, g * 0.98, col + (scored ? '99' : '3a'));
    const net = (p: number) => -48 - (scored ? Math.sin(t * 28 + 4 * p) * 7 + 7 : 0) * Math.sin(Math.PI * p);
    const points = [0, 0];
    for (let i = 0; i <= 16; i++) points.push(net(i / 16), (g * i) / 16);
    points.push(0, g);
    line(c, points, '#080f22', 10);
    line(c, points, col + '42', 1, true);
    for (let i = 1; i < 16; i++) line(c, [0, (g * i) / 16, net(i / 16), (g * i) / 16], col + '92', 1.5);
    for (let k = 1; k <= 4; k++) {
      const rib: number[] = [];
      for (let i = 0; i <= 16; i++) rib.push((net(i / 16) * k) / 5, (g * i) / 16);
      line(c, rib, col + 'aa', 1.4);
    }
    c.shadowBlur = scored ? 24 : 12;
    c.shadowColor = col;
    line(c, points, col, 7);
    line(c, points, '#fbffff', 2.5);
    line(c, [0, 0, 0, g], col, 5);
    for (const y of [0, g]) {
      c.fillStyle = '#fff';
      c.fillRect(-6, y - 6, 12, 12);
    }
    c.restore();
  }
}
