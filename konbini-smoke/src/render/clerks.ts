import type { ClerkMood, ClerkThemeId } from '../shared';
import {
  FONT_BODY,
  INK,
  TAU,
  blob,
  curve,
  ellipse,
  halftone,
  ink,
  limb,
  line,
  poly,
  roundRect,
  sparkle,
  text,
  type Ctx,
} from './draw';
import { angerMark, blush, brow, eye, mouth, type EyeStyle, type MouthKind } from './face';

export interface ClerkPose {
  mood: ClerkMood;
  t: number;
  /** 0..1 how hard the clerk is staring (gaze minigame) */
  stare: number;
  /** squash impulse from recent events */
  jolt: number;
  talking: boolean;
}

interface FaceParams {
  open: number;
  browAngle: number;
  browLift: number;
  mouth: MouthKind;
  pupil: number;
  star: boolean;
}

const MOODS: Record<ClerkMood, FaceParams> = {
  calm: { open: 0.85, browAngle: 0, browLift: 0, mouth: 'smile', pupil: 7, star: false },
  curious: { open: 1.05, browAngle: -0.15, browLift: 6, mouth: 'o', pupil: 6.5, star: false },
  suspicious: { open: 0.5, browAngle: 0.28, browLift: -2, mouth: 'frown', pupil: 6, star: false },
  furious: { open: 1.1, browAngle: 0.5, browLift: -5, mouth: 'teeth', pupil: 4, star: false },
  impressed: { open: 1.1, browAngle: -0.2, browLift: 7, mouth: 'grin', pupil: 9, star: true },
};

const SKIN = '#ffdcb8';

function faceFor(p: ClerkPose): FaceParams {
  const f = { ...MOODS[p.mood] };
  if (p.stare > 0.3 && p.mood !== 'impressed') {
    f.open = 1.1;
    f.pupil = 4.5;
    f.browAngle = Math.max(f.browAngle, 0.35);
    f.mouth = 'frown';
  }
  if (p.talking && Math.sin(p.t * 0.022) > 0) f.mouth = p.mood === 'furious' ? 'shout' : 'o';
  return f;
}

/** The clerk looks towards the customer at screen-left. */
function eyes(ctx: Ctx, f: FaceParams, gap: number, y: number, rx: number, ry: number, extra: Partial<EyeStyle> = {}): void {
  const s: EyeStyle = { open: f.open, dx: -0.7, dy: 0.1, pupil: f.pupil, rx, ry, star: f.star, ...extra };
  eye(ctx, -8 - gap, y, s);
  eye(ctx, -8 + gap, y, s);
}

function moodMarks(ctx: Ctx, mood: ClerkMood, x: number, y: number, t: number): void {
  if (mood === 'furious') angerMark(ctx, x, y, 1.25, t);
  else if (mood === 'curious') text(ctx, '?', x, y - 6 + Math.sin(t * 0.006) * 4, 42, { fill: '#facc15', stroke: INK, lw: 9 });
  else if (mood === 'suspicious') {
    for (let i = 0; i < 3; i += 1) line(ctx, [[x - 14 + i * 11, y - 14], [x - 14 + i * 11, y + 12 - i * 4]], 4, '#4338ca');
  } else if (mood === 'impressed') {
    sparkle(ctx, x, y, 17 + Math.sin(t * 0.01) * 4, '#fde047', 3);
    sparkle(ctx, x + 20, y + 24, 10, '#fda4af', 3);
  }
}

function torso(ctx: Ctx, shirt: string, apron: string, half: number, y0: number): void {
  blob(ctx, [[-half * 0.5, y0], [half * 0.5, y0], [half, y0 + 18], [half + 8, 60], [-half - 8, 60], [-half, y0 + 18]], shirt, 6);
  poly(ctx, [[-half * 0.55, y0 + 40], [half * 0.55, y0 + 40], [half * 0.68, 60], [-half * 0.68, 60]], apron, 5);
  line(ctx, [[-half * 0.5, y0 + 40], [-half * 0.34, y0 + 6]], 10, INK);
  line(ctx, [[half * 0.5, y0 + 40], [half * 0.34, y0 + 6]], 10, INK);
  line(ctx, [[-half * 0.5, y0 + 40], [-half * 0.34, y0 + 6]], 5, apron);
  line(ctx, [[half * 0.5, y0 + 40], [half * 0.34, y0 + 6]], 5, apron);
}

function nameTag(ctx: Ctx, x: number, y: number, name: string, color: string): void {
  roundRect(ctx, x - 25, y - 11, 50, 22, 3, '#ffffff', 3);
  ctx.fillStyle = color;
  ctx.fillRect(x - 23, y - 9, 46, 5);
  text(ctx, name, x, y + 4, 11.5, { font: FONT_BODY });
}

/* ---------------------------- 佐藤くん ---------------------------- */

function sato(ctx: Ctx, p: ClerkPose): void {
  const f = faceFor(p);
  const sleepy = p.mood === 'calm' || p.mood === 'curious';
  const nod = p.mood === 'calm' && p.stare < 0.3 ? Math.max(0, Math.sin(p.t * 0.0016)) ** 3 : 0;
  torso(ctx, '#f8fafc', '#00b86b', 74, -88);
  nameTag(ctx, 26, -26, '佐藤', '#00b86b');
  // slumped arm propping the cheek
  ctx.save();
  ctx.translate(0, -148 + nod * 17);
  ctx.rotate(-0.07 + nod * 0.15);
  // bedhead back
  blob(ctx, [[-66, 16], [-76, -30], [-58, -62], [-66, -86], [-30, -74], [-8, -102], [10, -76], [44, -92], [46, -62], [78, -50], [66, -14], [70, 18]], '#3f3a46', 6);
  ellipse(ctx, 62, 8, 13, 16, SKIN, 5);
  blob(ctx, [[-60, -34], [0, -56], [60, -34], [62, 22], [36, 62], [-8, 70], [-46, 56], [-64, 18]], SKIN, 6);
  // fringe
  poly(ctx, [[-62, -30], [-48, -58], [8, -66], [62, -40], [56, -16], [38, -34], [26, -10], [10, -36], [-6, -12], [-22, -36], [-36, -14], [-46, -30]], '#3f3a46', 5);
  const open = sleepy ? 0.36 - nod * 0.36 : f.open * 0.85;
  eyes(ctx, { ...f, open }, 26, 2, 15, 16);
  // eye bags are load-bearing
  curve(ctx, [-48, 20], [-34, 27], [-20, 20], 3, '#8b7aa8');
  curve(ctx, [4, 20], [18, 27], [32, 20], 3, '#8b7aa8');
  if (!sleepy) {
    brow(ctx, -36, -24, -1, 26, f.browAngle, 6);
    brow(ctx, 20, -24, 1, 26, f.browAngle, 6);
  }
  mouth(ctx, sleepy && !p.talking ? 'flat' : f.mouth, -10, 40, 30, p.t);
  if (nod > 0.4) {
    ctx.beginPath();
    ctx.ellipse(-26, 46, 5, 10 * nod, 0, 0, TAU);
    ink(ctx, '#bae6fd', 3);
  }
  if (p.mood === 'impressed') {
    blush(ctx, -46, 26, 10);
    blush(ctx, 34, 26, 10);
  }
  ctx.restore();
  if (p.mood === 'calm') {
    for (let i = 0; i < 3; i += 1) {
      const k = (p.t * 0.0004 + i / 3) % 1;
      ctx.globalAlpha = 1 - k;
      text(ctx, 'Z', 66 + k * 30 + Math.sin(k * 7) * 6, -200 - k * 54, 18 + k * 18, { fill: '#ffffff', stroke: INK, lw: 7 });
    }
    ctx.globalAlpha = 1;
  } else moodMarks(ctx, p.mood, 78, -218, p.t);
}

/* -------------------------- 山田おばちゃん ------------------------- */

function yamada(ctx: Ctx, p: ClerkPose): void {
  const f = faceFor(p);
  torso(ctx, '#fef08a', '#f97316', 88, -84);
  // flower print
  for (const [x, y] of [[-72, -30], [74, -40], [-80, 6], [80, 0]] as const) {
    for (let i = 0; i < 5; i += 1) ellipse(ctx, x + Math.cos((i / 5) * TAU) * 6, y + Math.sin((i / 5) * TAU) * 6, 4, 4, '#fb7185', 0);
    ellipse(ctx, x, y, 3.5, 3.5, '#ffffff', 0);
  }
  nameTag(ctx, 24, -24, '山田', '#f97316');
  ctx.save();
  ctx.translate(0, -146 + Math.sin(p.t * 0.003) * 2);
  // perm: a crown of overlapping curls
  for (let i = 0; i < 13; i += 1) {
    const a = Math.PI * 0.93 + (i / 12) * Math.PI * 1.14;
    ellipse(ctx, Math.cos(a) * 66, Math.sin(a) * 60 - 6, 25, 24, '#7c3f58', 5);
  }
  ellipse(ctx, 0, -28, 66, 50, '#7c3f58', 0);
  blob(ctx, [[-62, -30], [0, -46], [62, -30], [68, 22], [42, 60], [-6, 68], [-50, 58], [-70, 22]], '#ffd9b5', 6);
  for (let i = 0; i < 6; i += 1) {
    const x = -52 + i * 21;
    ellipse(ctx, x, -42 + Math.abs(i - 2.5) * 4, 16, 15, '#7c3f58', 5);
    curve(ctx, [x - 7, -44], [x, -52], [x + 6, -42], 3, '#b56a86');
  }
  // glasses
  const glint = Math.sin(p.t * 0.0022) > 0.9;
  for (const x of [-36, 20]) ellipse(ctx, x, 2, 24, 22, 'rgba(255,255,255,.75)', 0);
  eyes(ctx, f, 28, 3, 13, 14);
  for (const x of [-36, 20]) {
    ellipse(ctx, x, 2, 25, 23, null, 5, 0, '#dc2626');
    if (glint || p.stare > 0.4) poly(ctx, [[x - 4, -18], [x + 8, -18], [x - 6, 20], [x - 16, 18]], 'rgba(255,255,255,.85)', 0);
  }
  line(ctx, [[-12, 0], [-4, 0]], 5, '#dc2626');
  brow(ctx, -36, -28 - f.browLift * 0.3, -1, 26, f.browAngle, 5, '#5b2b3f');
  brow(ctx, 20, -28 - f.browLift * 0.3, 1, 26, f.browAngle, 5, '#5b2b3f');
  blush(ctx, -50, 32, 11, 'rgba(251,113,133,.55)');
  blush(ctx, 38, 32, 11, 'rgba(251,113,133,.55)');
  mouth(ctx, f.mouth, -8, 42, 34, p.t);
  curve(ctx, [-34, 40], [-38, 46], [-34, 54], 3, '#c48a63');
  curve(ctx, [20, 40], [25, 46], [20, 54], 3, '#c48a63');
  // earring
  ellipse(ctx, 70, 26, 6, 6, '#ffffff', 3);
  ctx.restore();
  moodMarks(ctx, p.mood, 90, -218, p.t);
}

/* ---------------------------- 黒崎リョウ --------------------------- */

function kurosaki(ctx: Ctx, p: ClerkPose): void {
  const f = faceFor(p);
  torso(ctx, '#e2e8f0', '#1e40af', 72, -88);
  // red bow tie, he is committed to the bit
  poly(ctx, [[-26, -84], [-4, -73], [-26, -60]], '#dc2626', 4);
  poly(ctx, [[22, -84], [0, -73], [22, -60]], '#dc2626', 4);
  ellipse(ctx, -2, -73, 6, 7, '#dc2626', 4);
  nameTag(ctx, 26, -22, '黒崎', '#2563eb');
  ctx.save();
  ctx.translate(0, -148);
  ctx.rotate(p.mood === 'suspicious' ? -0.08 : 0);
  blob(ctx, [[-66, 20], [-68, -30], [0, -60], [66, -30], [68, 26], [54, 34], [-52, 32]], '#1f2a44', 6);
  ellipse(ctx, 61, 8, 12, 15, SKIN, 5);
  blob(ctx, [[-56, -34], [0, -50], [58, -34], [58, 22], [26, 60], [-10, 72], [-38, 56], [-60, 18]], SKIN, 6);
  poly(ctx, [[-58, -30], [58, -34], [62, 2], [44, -20], [20, -22], [-2, 2], [-14, -22], [-34, -6], [-44, -22], [-58, 0]], '#1f2a44', 5);
  const f2 = { ...f, open: p.mood === 'calm' ? 0.6 : f.open };
  eyes(ctx, f2, 25, 6, 14, 15);
  brow(ctx, -34, -16, -1, 26, f.browAngle + 0.1, 6);
  brow(ctx, 18, -16 - (p.mood === 'curious' ? 8 : 0), 1, 26, f.browAngle + 0.1, 6);
  mouth(ctx, p.mood === 'calm' ? 'smirk' : f.mouth, -8, 42, 28, p.t);
  // deerstalker
  blob(ctx, [[-74, -30], [-64, -78], [0, -106], [64, -78], [76, -30], [0, -44]], '#a9784a', 6);
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(-66, -36);
  ctx.quadraticCurveTo(-50, -100, 0, -100);
  ctx.quadraticCurveTo(50, -100, 68, -36);
  ctx.quadraticCurveTo(0, -56, -66, -36);
  ctx.clip();
  for (let i = -4; i <= 4; i += 1) {
    line(ctx, [[i * 20 - 14, -110], [i * 20 + 10, -20]], 3, 'rgba(91,52,24,.6)');
    line(ctx, [[-90, -100 + (i + 4) * 14], [90, -100 + (i + 4) * 14]], 3, 'rgba(255,230,180,.4)');
  }
  ctx.restore();
  blob(ctx, [[-98, -20], [-60, -48], [0, -46], [-20, -24], [-64, -14]], '#8a5a31', 5);
  ellipse(ctx, 0, -101, 9, 7, '#dc2626', 4);
  ctx.restore();
  // magnifying glass held up to the customer
  const lift = p.stare > 0.3 || p.mood === 'suspicious' || p.mood === 'furious' ? 1 : 0.25;
  const mx = -82 - lift * 6;
  const my = -62 - lift * 76 + Math.sin(p.t * 0.003) * 4;
  limb(ctx, [-62, -34], [-104, -10], [mx + 8, my + 44], 20, '#e2e8f0');
  line(ctx, [[mx + 8, my + 58], [mx, my + 26]], 15, INK);
  line(ctx, [[mx + 8, my + 58], [mx, my + 26]], 8, '#92400e');
  ellipse(ctx, mx + 7, my + 47, 13, 12, SKIN, 5);
  ellipse(ctx, mx, my, 31, 31, 'rgba(186,230,253,.72)', 9);
  ellipse(ctx, mx, my, 31, 31, null, 4, 0, '#facc15');
  if (lift === 1) {
    eye(ctx, mx, my + 2, { open: 1, dx: -0.4, dy: 0, pupil: 9, rx: 20, ry: 18 });
  }
  poly(ctx, [[mx - 18, my - 14], [mx - 6, my - 22], [mx - 14, my + 4], [mx - 21, my + 4]], 'rgba(255,255,255,.9)', 0);
  const g = (p.t * 0.0007) % 1;
  if (g < 0.25) sparkle(ctx, mx + 20, my - 24, 26 * Math.sin((g / 0.25) * Math.PI) + 1, '#ffffff', 3);
  moodMarks(ctx, p.mood, 82, -232, p.t);
}

/* ---------------------------- 権藤オーナー -------------------------- */

function gondo(ctx: Ctx, p: ClerkPose): void {
  const f = faceFor(p);
  const pump = Math.sin(p.t * 0.005) * 3 + p.jolt * 8;
  const skin = p.mood === 'furious' ? '#ff9a76' : '#f5b98a';
  // absurd shoulders
  blob(ctx, [[-60, -96], [60, -96], [122 + pump, -78], [134 + pump, -10], [118, 60], [-118, 60], [-134 - pump, -10], [-122 - pump, -78]], '#ffffff', 6);
  curve(ctx, [-100, -44], [-88, -16], [-100, 6], 4, '#94a3b8');
  curve(ctx, [100, -44], [88, -16], [100, 6], 4, '#94a3b8');
  poly(ctx, [[-60, -56], [60, -56], [76, 60], [-76, 60]], '#dc2626', 6);
  line(ctx, [[-58, -56], [-40, -92]], 9);
  line(ctx, [[58, -56], [40, -92]], 9);
  text(ctx, '漢', 0, -18, 52, { fill: '#fde047', stroke: INK, lw: 7, font: FONT_BODY });
  // crossed forearms on the counter
  limb(ctx, [-126, 2], [-90, 34], [-24, 8], 34, skin);
  limb(ctx, [126, 2], [90, 34], [24, 8], 34, skin);
  ctx.save();
  ctx.translate(0, -158 + pump * 0.4);
  ellipse(ctx, 68, 8, 14, 18, skin, 5);
  ellipse(ctx, -70, 8, 10, 16, skin, 5);
  blob(ctx, [[-60, -44], [0, -58], [60, -44], [68, 16], [62, 58], [20, 80], [-24, 80], [-64, 58], [-70, 16]], skin, 6);
  // stubble
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(-2, 52, 52, 24, 0, 0, TAU);
  ctx.clip();
  halftone(ctx, -60, 26, 120, 56, 'rgba(30,41,59,.4)', 7, 'down', 3);
  ctx.restore();
  // regent pompadour
  blob(ctx, [[62, -34], [70, -66], [30, -84], [-30, -100], [-104, -92], [-112, -62], [-88, -44], [-40, -46], [0, -40], [40, -42]], '#0f172a', 6);
  curve(ctx, [-98, -76], [-40, -92], [22, -70], 5, '#64748b');
  curve(ctx, [-92, -62], [-40, -74], [18, -58], 3, '#64748b');
  // sideburns
  poly(ctx, [[52, -40], [66, -36], [62, 20], [50, 10]], '#0f172a', 4);
  eyes(ctx, f, 29, 6, 15, 12);
  // eyebrows with their own gravity
  const bl = f.browLift * 0.5;
  for (const [x, side] of [[-39, -1], [24, 1]] as const) {
    ctx.save();
    ctx.translate(x, -20 - bl);
    ctx.rotate(-side * (0.22 + f.browAngle * 0.6));
    poly(ctx, [[-27, -8], [27, -13], [30, 2], [24, 10], [-25, 7]], '#0f172a', 4);
    ctx.restore();
  }
  curve(ctx, [-8, 8], [-20, 28], [-4, 28], 5);
  mouth(ctx, p.mood === 'calm' && !p.talking ? 'grin' : p.talking ? 'shout' : f.mouth, -8, 48, 46, p.t);
  if (p.mood === 'impressed') {
    // manly tears
    for (const x of [-44, 26]) {
      const d = (p.t * 0.06) % 26;
      line(ctx, [[x, 20], [x - 3, 40 + d * 0.6]], 9, '#7dd3fc');
    }
  }
  if (p.mood === 'furious') {
    for (let i = 0; i < 2; i += 1) {
      const k = (p.t * 0.0014 + i * 0.5) % 1;
      ctx.globalAlpha = 1 - k;
      ellipse(ctx, (i ? 84 : -88) + (i ? k * 40 : -k * 40), -8 - k * 14, 10 + k * 14, 8 + k * 11, '#ffffff', 4);
    }
    ctx.globalAlpha = 1;
  }
  ctx.restore();
  moodMarks(ctx, p.mood, 92, -238, p.t);
}

/* ----------------------- AGE-JUDGE Ω & SVエリカ --------------------- */

function erika(ctx: Ctx, p: ClerkPose): void {
  const f = faceFor(p);
  ctx.save();
  ctx.translate(74, 6);
  ctx.scale(0.86, 0.86);
  blob(ctx, [[-32, -86], [32, -86], [62, -66], [70, 60], [-70, 60], [-62, -66]], '#111827', 6);
  poly(ctx, [[-20, -86], [20, -86], [0, -28]], '#ffffff', 4);
  line(ctx, [[0, -74], [0, -40]], 8, '#ff3fb4');
  ctx.translate(0, -146);
  blob(ctx, [[-66, 46], [-70, -20], [-48, -68], [0, -80], [48, -68], [70, -20], [66, 46], [40, 40], [-40, 40]], '#3b0764', 6);
  blob(ctx, [[-48, -30], [0, -44], [50, -30], [50, 20], [22, 54], [-8, 62], [-34, 48], [-52, 16]], '#ffe4cf', 6);
  poly(ctx, [[-56, 6], [-54, -46], [0, -62], [56, -46], [58, 8], [46, -22], [-30, -26], [-46, -14]], '#3b0764', 5);
  eyes(ctx, { ...f, open: p.mood === 'calm' ? 0.6 : f.open }, 21, 6, 12, 11, { lash: true, iris: '#7c3aed' });
  // half-rim glasses
  for (const x of [-29, 13]) {
    roundRect(ctx, x - 16, -6, 32, 23, 6, null, 4, '#ff3fb4');
  }
  brow(ctx, -29, -15, -1, 22, 0.18 + f.browAngle, 4.5);
  brow(ctx, 13, -15, 1, 22, 0.18 + f.browAngle, 4.5);
  mouth(ctx, p.mood === 'calm' ? 'flat' : f.mouth, -8, 37, 22, p.t);
  ctx.restore();
}

function ageJudge(ctx: Ctx, p: ClerkPose): void {
  erika(ctx, p);
  const bob = Math.sin(p.t * 0.0028) * 7;
  const colors: Record<ClerkMood, string> = {
    calm: '#22e6ff',
    curious: '#fde047',
    suspicious: '#fb923c',
    furious: '#ff3355',
    impressed: '#ff7ad9',
  };
  const c = p.stare > 0.3 ? '#ff3355' : colors[p.mood];
  ctx.save();
  ctx.translate(-34, -142 + bob);
  ctx.rotate(Math.sin(p.t * 0.0019) * 0.05 + (p.mood === 'furious' ? Math.sin(p.t * 0.06) * 0.04 : 0));
  // orbiting halo, back half
  ctx.save();
  ctx.scale(1, 0.32);
  ctx.beginPath();
  ctx.arc(0, -250, 62, 0, TAU);
  ctx.restore();
  ink(ctx, null, 13);
  ink(ctx, null, 6, '#fde047');
  // arms
  limb(ctx, [-76, 26], [-110, 44], [-92, 76], 10, '#cbd5e1', 4);
  limb(ctx, [76, 26], [100, 44], [90, 76], 10, '#cbd5e1', 4);
  // CRT body
  roundRect(ctx, -84, -66, 168, 128, 26, '#f1f5f9', 6);
  roundRect(ctx, -70, -53, 140, 90, 18, '#12083d', 5);
  poly(ctx, [[-26, 60], [26, 60], [40, 84], [-40, 84]], '#94a3b8', 5);
  line(ctx, [[0, 84], [0, 130]], 12, INK);
  line(ctx, [[0, 84], [0, 130]], 5, c);
  text(ctx, 'AGE-JUDGE Ω', 0, 49, 12, { fill: '#7c3aed' });
  // LED face
  ctx.save();
  ctx.shadowColor = c;
  ctx.shadowBlur = 16;
  ctx.strokeStyle = c;
  ctx.fillStyle = c;
  ctx.lineWidth = 8;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const stroke = (pts: readonly (readonly [number, number])[]): void => {
    ctx.beginPath();
    pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
  };
  const blink = Math.sin(p.t * 0.0021) > 0.985;
  if (p.stare > 0.3) {
    ctx.beginPath();
    ctx.arc(-8, -14, 24, 0, TAU);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(-14, -14, 10 + Math.sin(p.t * 0.02) * 3, 0, TAU);
    ctx.fill();
  } else if (p.mood === 'furious') {
    stroke([[-52, -34], [-22, -18], [-50, -6]]);
    stroke([[40, -34], [10, -18], [38, -6]]);
    stroke([[-32, 20], [-20, 8], [-8, 20], [4, 8], [18, 20]]);
  } else if (p.mood === 'suspicious') {
    stroke([[-52, -18], [-20, -18]]);
    stroke([[8, -18], [40, -18]]);
    stroke([[-22, 16], [14, 10]]);
  } else if (p.mood === 'impressed') {
    for (const x of [-34, 24]) {
      ctx.beginPath();
      ctx.moveTo(x, -4);
      ctx.bezierCurveTo(x - 28, -26, x - 10, -44, x, -28);
      ctx.bezierCurveTo(x + 10, -44, x + 28, -26, x, -4);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(-5, 6, 16, 0.1, Math.PI - 0.1);
    ctx.stroke();
  } else {
    if (blink) {
      stroke([[-46, -18], [-24, -18]]);
      stroke([[14, -18], [36, -18]]);
    } else {
      ctx.fillRect(-44, -36, 15, 34);
      ctx.fillRect(18, -36, 15, 34);
    }
    if (p.mood === 'curious') {
      ctx.beginPath();
      ctx.arc(-5, 16, 9, 0, TAU);
      ctx.stroke();
    } else stroke([[-20, 14], [10, 14]]);
  }
  ctx.restore();
  // scanlines
  ctx.fillStyle = 'rgba(255,255,255,.09)';
  for (let i = 0; i < 11; i += 1) ctx.fillRect(-68, -50 + i * 8, 136, 2.5);
  poly(ctx, [[-60, -46], [-34, -46], [-58, -10], [-64, -14]], 'rgba(255,255,255,.35)', 0);
  // readout
  const readout =
    p.mood === 'furious' ? '判定:中2' : p.mood === 'impressed' ? '貫禄:∞' : p.mood === 'suspicious' ? '14歳? 38歳?' : '査定中…';
  roundRect(ctx, -58, -100, 116, 28, 8, '#12083d', 4);
  text(ctx, readout, 0, -85, 16, { fill: c });
  ctx.restore();
}

const DRAW: Record<ClerkThemeId, (ctx: Ctx, p: ClerkPose) => void> = {
  'night-parttimer': sato,
  'veteran-auntie': yamada,
  'detective-student': kurosaki,
  'konbini-manager': gondo,
  'ai-judge': ageJudge,
};

/** Origin: centre of the clerk at counter height. */
export function drawClerk(ctx: Ctx, theme: ClerkThemeId, p: ClerkPose): void {
  ctx.save();
  const breathe = 1 + Math.sin(p.t * 0.0026) * 0.008 + p.jolt * 0.07;
  ctx.scale(1 / Math.sqrt(breathe), breathe);
  if (p.mood === 'furious') ctx.translate(Math.sin(p.t * 0.07) * 2.4, 0);
  DRAW[theme](ctx, p);
  ctx.restore();
}

/** Where the scan beam leaves the clerk's face, relative to the clerk origin. */
export function clerkEye(theme: ClerkThemeId): readonly [number, number] {
  if (theme === 'ai-judge') return [-48, -156];
  if (theme === 'detective-student') return [-88, -138];
  return [-30, -146];
}
