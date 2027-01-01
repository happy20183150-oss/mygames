import type { BodyId, DisguiseLoadout, HeadId, PropId, ProtagonistExpression } from '../shared';
import {
  FONT_BODY,
  INK,
  TAU,
  blob,
  clamp,
  curve,
  ellipse,
  hash,
  ink,
  limb,
  line,
  poly,
  roundRect,
  sparkle,
  text,
  type Ctx,
  type Pt,
} from './draw';
import { blush, brow, eye, mouth } from './face';

export interface HeroPose {
  loadout: DisguiseLoadout;
  expression: ProtagonistExpression;
  /** -1..1 */
  tilt: number;
  /** 0..1 */
  mustachePeel: number;
  /** 0..1 */
  beardDrip: number;
  /** 0..1 */
  inflation: number;
  /** 0..1 */
  brotherPeek: number;
  /** 0..100 */
  sweat: number;
  /** signed wind, roughly -1..1 */
  wind: number;
  t: number;
  talking: boolean;
  /** 0..1 prop thrust forward (gadget) */
  flourish: number;
  jolt: number;
}

interface BodyRig {
  neckY: number;
  shoulder: Pt;
  hand: Pt;
  sleeve: string;
  sleeveW: number;
}

export const HERO_HEIGHT: Record<BodyId, number> = {
  'trenchcoat-stack': 500,
  'dad-oversize-suit': 400,
  'platform-geta': 486,
  'workman-vest': 412,
  'muscle-balloon': 424,
};

const SKIN = '#ffe0bd';
const SKIN_SHADE = '#f6c391';
const HAIR = '#1f2937';

const RIGS: Record<BodyId, BodyRig> = {
  'trenchcoat-stack': { neckY: -372, shoulder: [58, -338], hand: [118, -246], sleeve: '#d3ab6d', sleeveW: 38 },
  'dad-oversize-suit': { neckY: -272, shoulder: [92, -238], hand: [122, -176], sleeve: '#5b5f8d', sleeveW: 48 },
  'platform-geta': { neckY: -358, shoulder: [50, -322], hand: [112, -254], sleeve: '#1e3a8a', sleeveW: 42 },
  'workman-vest': { neckY: -284, shoulder: [58, -250], hand: [116, -196], sleeve: '#64748b', sleeveW: 32 },
  'muscle-balloon': { neckY: -296, shoulder: [84, -262], hand: [128, -204], sleeve: '#f59a62', sleeveW: 32 },
};

/* ------------------------------- bodies ------------------------------- */

function sneaker(ctx: Ctx, x: number, y: number, color: string): void {
  blob(ctx, [[x - 20, y], [x - 20, y - 20], [x + 4, y - 21], [x + 27, y - 10], [x + 28, y]], color, 5);
  line(ctx, [[x - 19, y - 2], [x + 26, y - 2]], 5, '#ffffff');
  line(ctx, [[x + 2, y - 17], [x + 9, y - 11]], 3, '#ffffff');
}

/** Little brother peering out of a coat gap he is holding open with both hands. */
function brotherEyes(ctx: Ctx, p: HeroPose): void {
  const open = clamp(p.brotherPeek, 0, 1);
  const w = 34 + open * 14;
  const h = 13 + open * 23;
  ctx.save();
  ctx.translate(2, -178);
  ctx.beginPath();
  ctx.moveTo(-w - 8, 0);
  ctx.bezierCurveTo(-w * 0.6, -h * 1.35, w * 0.6, -h * 1.35, w + 8, 0);
  ctx.bezierCurveTo(w * 0.6, h * 1.35, -w * 0.6, h * 1.35, -w - 8, 0);
  ctx.closePath();
  ink(ctx, '#1b1230', 6);
  ctx.save();
  ctx.clip();
  // the face only catches the light once he leans out
  if (open > 0.5) {
    ctx.globalAlpha = (open - 0.5) * 2;
    ellipse(ctx, 0, 8, 38, 34, SKIN, 0);
    poly(ctx, [[-44, -34], [44, -34], [40, -10], [26, -16], [14, -9], [0, -17], [-14, -9], [-26, -16], [-40, -10]], HAIR, 0);
    blush(ctx, -26, 13, 6);
    blush(ctx, 26, 13, 6);
    if (open > 0.8) mouth(ctx, 'o', 0, 19, 24, p.t);
    else curve(ctx, [-7, 17], [0, 22], [7, 17], 3.5);
    ctx.globalAlpha = 1;
  }
  const blink = Math.sin(p.t * 0.0033) > 0.97;
  const dx = Math.sin(p.t * 0.0013) * 0.8;
  for (const x of [-15, 15]) eye(ctx, x, 0, { open: blink ? 0 : 1, dx, dy: 0, pupil: 5, rx: 10, ry: 7 + open * 5 });
  ctx.restore();
  // fingers hooked over the edges
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i += 1) ellipse(ctx, s * (w + 5 - i * 1.5), -7 + i * 8, 7, 5, SKIN, 3.5);
  }
  ctx.restore();
}

function trench(ctx: Ctx, p: HeroPose): void {
  const flap = Math.sin(p.t * 0.004) * 4 + p.wind * 16;
  // little brother's legs doing all the work
  const quake = Math.sin(p.t * 0.05) * (1 + Math.abs(p.tilt) * 3.5);
  limb(ctx, [-25 + quake, -60], [-26, -40], [-27, -14], 15, SKIN);
  limb(ctx, [25 - quake, -60], [26, -40], [23, -14], 15, SKIN);
  sneaker(ctx, -30, 0, '#ef4444');
  sneaker(ctx, 24, 0, '#ef4444');
  const coat = '#d3ab6d';
  blob(
    ctx,
    [[-46, -366], [46, -366], [82, -338], [78, -250], [70, -196], [96 + flap, -46], [40 + flap * 0.6, -36], [0, -40], [-44 + flap * 0.4, -36], [-92 + flap * 0.4, -46], [-70, -196], [-78, -250], [-82, -338]],
    coat,
    6,
  );
  // cel shadow
  blob(ctx, [[-70, -330], [-46, -330], [-48, -200], [-56, -50], [-86 + flap * 0.4, -52], [-66, -196], [-72, -260]], '#b98d4c', 0);
  line(ctx, [[4, -300], [2, -40]], 5);
  brotherEyes(ctx, p);
  // belt across the seam
  roundRect(ctx, -76, -252, 152, 24, 4, '#a5793b', 5);
  roundRect(ctx, -16, -256, 34, 32, 5, '#facc15', 5);
  roundRect(ctx, -7, -249, 16, 18, 3, '#a5793b', 3);
  // lapels, shirt and a school tie nobody mentions
  poly(ctx, [[-28, -370], [30, -370], [4, -292]], '#ffffff', 5);
  poly(ctx, [[-7, -356], [9, -356], [13, -306], [2, -292], [-9, -306]], '#1d4ed8', 4);
  poly(ctx, [[-30, -374], [-60, -340], [-40, -322], [-48, -308], [0, -274], [2, -294]], '#e2bf86', 5);
  poly(ctx, [[32, -374], [62, -340], [42, -322], [50, -308], [6, -274], [4, -294]], '#e2bf86', 5);
  for (const [x, y] of [[-32, -272], [36, -272], [-38, -112], [42, -112], [-40, -72], [44, -72]] as const) {
    ellipse(ctx, x, y, 7, 7, '#7c4a1c', 3.5);
  }
  // epaulettes
  line(ctx, [[-74, -340], [-48, -352]], 9, '#a5793b');
  line(ctx, [[74, -340], [48, -352]], 9, '#a5793b');
}

function suit(ctx: Ctx, p: HeroPose): void {
  const sway = Math.sin(p.t * 0.003) * 3;
  const cloth = '#5b5f8d';
  // trousers pool on the floor like a vacuum hose
  blob(ctx, [[-52, -130], [2, -130], [0, -40], [10, -6], [-18, 2], [-108, 2], [-104, -20], [-62, -40]], '#4a4e78', 6);
  blob(ctx, [[-2, -130], [54, -130], [62, -40], [112, -20], [118, 2], [30, 2], [-4, -4], [2, -40]], '#4a4e78', 6);
  for (let i = 0; i < 3; i += 1) {
    curve(ctx, [-86 + i * 6, -14 - i * 11], [-46, -4 - i * 12], [-14, -14 - i * 11], 3.5, '#2f3257');
    curve(ctx, [94 - i * 6, -14 - i * 11], [54, -4 - i * 12], [20, -14 - i * 11], 3.5, '#2f3257');
  }
  ellipse(ctx, -58, -2, 9, 5, INK, 0);
  // jacket with bubble-era pads that enter the room first
  blob(
    ctx,
    [[-40, -268], [40, -268], [104, -284], [142, -262], [138, -222], [92, -196], [84, -120], [90, -84], [0, -78], [-90, -84], [-84, -120], [-92, -196], [-138, -222], [-142, -262], [-104, -284]],
    cloth,
    6,
  );
  blob(ctx, [[-126, -250], [-94, -236], [-70, -180], [-66, -92], [-84, -92], [-82, -130], [-88, -196], [-128, -226]], '#464a75', 0);
  for (let i = -5; i <= 5; i += 1) line(ctx, [[i * 15, -244], [i * 15.6, -92]], 1.6, 'rgba(255,255,255,.28)');
  curve(ctx, [-136, -262], [-104, -278], [-66, -262], 4, '#9da1cf');
  curve(ctx, [136, -262], [104, -278], [66, -262], 4, '#9da1cf');
  poly(ctx, [[-30, -272], [30, -272], [0, -168]], '#ffe4f1', 5);
  poly(ctx, [[-30, -274], [-58, -238], [-40, -224], [0, -150], [0, -168]], '#6f74a8', 5);
  poly(ctx, [[30, -274], [58, -238], [40, -224], [0, -150], [0, -168]], '#6f74a8', 5);
  // a tie long enough to trip over
  poly(ctx, [[-10, -262], [10, -262], [8, -246], [-8, -246]], '#e11d48', 4);
  poly(ctx, [[-8, -246], [8, -246], [17 + sway, -64], [sway, -40], [-15 + sway, -64]], '#e11d48', 5);
  for (let i = 0; i < 5; i += 1) line(ctx, [[-9 + sway * i * 0.2, -210 + i * 32], [10 + sway * i * 0.2, -222 + i * 32]], 5, '#fde047');
  for (const [x, y] of [[-34, -140], [34, -140], [-36, -108], [36, -108]] as const) ellipse(ctx, x, y, 7, 7, '#fde047', 3.5);
  // shoulder pad price tag, never removed
  ctx.save();
  ctx.translate(-126, -224);
  ctx.rotate(Math.sin(p.t * 0.005) * 0.2);
  line(ctx, [[0, 0], [0, 12]], 2.5);
  roundRect(ctx, -14, 12, 28, 19, 3, '#fffdf4', 3);
  text(ctx, '父用', 0, 22, 11, { font: FONT_BODY, fill: '#dc2626' });
  ctx.restore();
}

function geta(ctx: Ctx, p: HeroPose): void {
  const wob = Math.sin(p.t * 0.006) * 0.035 + p.tilt * 0.05;
  for (const side of [-1, 1] as const) {
    ctx.save();
    ctx.translate(side * 32, 0);
    ctx.rotate(wob * side);
    // comically tall teeth
    roundRect(ctx, -23, -112, 15, 112, 3, '#b45309', 5);
    roundRect(ctx, 9, -112, 15, 112, 3, '#b45309', 5);
    line(ctx, [[-19, -96], [-19, -14]], 2.5, '#f0a558');
    line(ctx, [[13, -96], [13, -14]], 2.5, '#f0a558');
    roundRect(ctx, -34, -130, 72, 22, 7, '#d97706', 5);
    line(ctx, [[-24, -122], [24, -122]], 3, '#fbbf6b');
    limb(ctx, [0, -196], [side * 3, -170], [0, -146], 19, SKIN);
    ellipse(ctx, 6, -138, 24, 12, SKIN, 5);
    line(ctx, [[4, -150], [16, -130]], 7, '#dc2626');
    line(ctx, [[-8, -148], [16, -130]], 7, '#dc2626');
    ctx.restore();
  }
  // yukata
  const flap = p.wind * 12;
  blob(ctx, [[-40, -354], [40, -354], [70, -326], [62, -250], [68 + flap, -176], [40, -168], [-40, -168], [-66 + flap * 0.4, -176], [-62, -250], [-70, -326]], '#1e3a8a', 6);
  for (let i = 0; i < 11; i += 1) {
    const x = -48 + (i % 4) * 32 + (i % 2) * 6;
    const y = -330 + Math.floor(i / 4) * 58 + (i % 3) * 7;
    ellipse(ctx, x, y, 8, 8, null, 3, 0, '#93c5fd');
    ellipse(ctx, x, y, 2.5, 2.5, '#93c5fd', 0);
  }
  poly(ctx, [[-30, -358], [30, -358], [8, -296]], SKIN, 5);
  line(ctx, [[-32, -360], [14, -262]], 15, INK);
  line(ctx, [[-32, -360], [14, -262]], 8, '#ffffff');
  line(ctx, [[32, -360], [0, -278]], 15, INK);
  line(ctx, [[32, -360], [0, -278]], 8, '#ffffff');
  roundRect(ctx, -66, -262, 132, 36, 6, '#facc15', 5);
  text(ctx, '祭', 28, -243, 24, { fill: '#dc2626' });
}

function workman(ctx: Ctx, p: HeroPose): void {
  // nikkapokka trousers and jikatabi
  blob(ctx, [[-50, -132], [2, -132], [-2, -62], [-16, -26], [-46, -26], [-74, -60]], '#374151', 6);
  blob(ctx, [[-2, -132], [50, -132], [74, -60], [46, -26], [18, -26], [2, -62]], '#374151', 6);
  for (const x of [-31, 32]) {
    roundRect(ctx, x - 13, -34, 27, 26, 4, '#111827', 4);
    blob(ctx, [[x - 17, 0], [x - 17, -16], [x + 8, -17], [x + 26, -7], [x + 26, 0]], '#1e293b', 5);
    line(ctx, [[x + 13, -11], [x + 13, -2]], 3, '#94a3b8');
  }
  blob(ctx, [[-42, -282], [42, -282], [76, -256], [68, -180], [64, -126], [-64, -126], [-68, -180], [-76, -256]], '#64748b', 6);
  // hi-vis vest
  poly(ctx, [[-60, -270], [-26, -280], [-8, -210], [-8, -124], [-64, -124]], '#ff7a18', 5);
  poly(ctx, [[60, -270], [26, -280], [8, -210], [8, -124], [64, -124]], '#ff7a18', 5);
  const shine = 0.5 + 0.5 * Math.sin(p.t * 0.004);
  const tape = shine > 0.85 ? '#ffffff' : '#e7ff5c';
  for (const y of [-218, -162]) {
    line(ctx, [[-61, y], [-10, y + 2]], 13, tape);
    line(ctx, [[61, y], [10, y + 2]], 13, tape);
  }
  line(ctx, [[-44, -268], [-40, -132]], 9, tape);
  line(ctx, [[44, -268], [40, -132]], 9, tape);
  // towel
  blob(ctx, [[-48, -286], [0, -262], [48, -286], [44, -260], [26, -210], [10, -214], [14, -252], [0, -244], [-14, -252], [-10, -214], [-28, -210], [-44, -260]], '#ffffff', 5);
  line(ctx, [[-24, -222], [-14, -223]], 4, '#38bdf8');
  line(ctx, [[14, -223], [24, -222]], 4, '#38bdf8');
  // tool belt, 8kg
  roundRect(ctx, -72, -138, 144, 23, 5, '#92400e', 5);
  roundRect(ctx, -13, -141, 26, 28, 4, '#facc15', 4);
  const sw = Math.sin(p.t * 0.005) * 0.12 + p.tilt * 0.4;
  const tool = (x: number, draw: () => void): void => {
    ctx.save();
    ctx.translate(x, -120);
    ctx.rotate(sw);
    draw();
    ctx.restore();
  };
  tool(-54, () => {
    line(ctx, [[0, 0], [0, 50]], 12);
    line(ctx, [[0, 0], [0, 50]], 6, '#d6a45f');
    roundRect(ctx, -17, 44, 34, 16, 3, '#94a3b8', 4);
  });
  tool(-30, () => {
    roundRect(ctx, -9, 0, 18, 28, 4, '#dc2626', 4);
  });
  tool(38, () => {
    ellipse(ctx, 0, 14, 17, 17, '#facc15', 5);
    ellipse(ctx, 0, 14, 6, 6, '#111827', 0);
  });
  tool(62, () => {
    line(ctx, [[0, 0], [0, 38]], 13);
    line(ctx, [[0, 0], [0, 38]], 7, '#cbd5e1');
    ellipse(ctx, 0, 42, 10, 9, '#cbd5e1', 4);
    ellipse(ctx, 0, 45, 4, 5, INK, 0);
  });
}

function muscles(ctx: Ctx, p: HeroPose): void {
  const k = clamp(p.inflation, 0, 1);
  const wob = Math.sin(p.t * 0.009) * 2.5 * k;
  const skin = '#f59a62';
  const gloss = (x: number, y: number, r: number, rot: number): void => {
    ellipse(ctx, x, y, r, r * 0.42, `rgba(255,255,255,${0.35 + k * 0.5})`, 0, rot);
  };
  // real legs. they have not been to the gym.
  limb(ctx, [-20, -96], [-22, -50], [-22, -14], 15, SKIN);
  limb(ctx, [22, -96], [24, -50], [22, -14], 15, SKIN);
  sneaker(ctx, -26, 0, '#ffffff');
  sneaker(ctx, 22, 0, '#ffffff');
  blob(ctx, [[-46, -128], [46, -128], [50, -78], [6, -74], [0, -90], [-6, -74], [-50, -78]], '#1d4ed8', 6);
  line(ctx, [[-42, -124], [-46, -80]], 5, '#ffffff');
  // left arm balloon
  const a = 14 + k * 30;
  limb(ctx, [-78 - k * 16, -250], [-112 - k * 22, -210], [-96 - k * 8, -150], 22 + k * 12, skin, 5);
  ellipse(ctx, -92 - k * 24, -234 + (1 - k) * 22, a + wob, a * 0.9 + 6, skin, 6, -0.3);
  gloss(-104 - k * 26, -250 + (1 - k) * 22, a * 0.4, -0.6);
  ellipse(ctx, -96 - k * 8, -144, 15, 14, SKIN, 5);
  // torso
  const w = 48 + k * 38;
  blob(ctx, [[-36, -290], [36, -290], [w + 12, -276 + (1 - k) * 12], [w + 6 + wob, -218], [50, -160], [48, -118], [-48, -118], [-50, -160], [-w - 6 - wob, -218], [-w - 12, -276 + (1 - k) * 12]], skin, 6);
  // pecs + abs
  const pr = 24 + k * 14;
  for (const s of [-1, 1] as const) {
    ellipse(ctx, s * (20 + k * 14), -234 + (1 - k) * 12, pr + wob * 0.5, pr * (0.55 + k * 0.25), skin, 5, s * 0.12);
    gloss(s * (20 + k * 14) - 9, -248 + (1 - k) * 12, pr * 0.42, -0.35);
    ellipse(ctx, s * (24 + k * 17), -224 + (1 - k) * 16, 4, 4, '#c2410c', 0);
  }
  if (k > 0.35) {
    for (let r = 0; r < 3; r += 1) {
      for (const s of [-1, 1] as const) ellipse(ctx, s * 15, -188 + r * 23, 14, 10.5, skin, 4);
    }
  } else {
    for (let i = 0; i < 5; i += 1) curve(ctx, [-34 + i * 7, -200 + i * 14], [0, -188 + i * 14], [34 - i * 5, -202 + i * 14], 3.5, '#c2622b');
  }
  // valve
  ellipse(ctx, 50, -150, 9, 7, '#fde047', 4);
  if (k < 0.92) {
    for (let i = 0; i < 3; i += 1) {
      const q = (p.t * 0.0016 + i / 3) % 1;
      ctx.globalAlpha = (1 - q) * 0.95;
      ellipse(ctx, 62 + q * 44, -150 - q * 18 + Math.sin(i * 4) * 8, 5 + q * 11, 4 + q * 9, '#ffffff', 3);
    }
    ctx.globalAlpha = 1;
    if (Math.sin(p.t * 0.002) > 0.2) text(ctx, 'プスー', 92, -178, 19, { fill: '#38bdf8', stroke: INK, lw: 6 });
  }
}

const BODIES: Record<BodyId, (ctx: Ctx, p: HeroPose) => void> = {
  'trenchcoat-stack': trench,
  'dad-oversize-suit': suit,
  'platform-geta': geta,
  'workman-vest': workman,
  'muscle-balloon': muscles,
};

/* ------------------------------- heads ------------------------------- */

function face(ctx: Ctx, p: HeroPose): void {
  const { t, expression: ex } = p;
  const jit = ex === 'panic' ? Math.sin(t * 0.06) * 1.6 : 0;
  const L = -20 + jit;
  const R = 32 + jit;
  const y = 0;
  if (ex === 'busted') {
    for (const x of [L, R]) {
      ellipse(ctx, x, y, 19, 21, '#ffffff', 5);
      ctx.beginPath();
      for (let i = 0; i <= 26; i += 1) {
        const r = (i / 26) * 14;
        const a = i * 0.55 + t * 0.006;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
      }
      ink(ctx, null, 3);
    }
  } else if (ex === 'panic') {
    eye(ctx, L, y, { open: 1.1, dx: Math.sin(t * 0.03) * 0.5, dy: 0, pupil: 3.6, rx: 18, ry: 21 });
    eye(ctx, R, y, { open: 1.1, dx: Math.sin(t * 0.03) * 0.5, dy: 0, pupil: 3.6, rx: 18, ry: 21 });
  } else if (ex === 'sweating') {
    const dart = Math.sin(t * 0.0016) > 0 ? 0.85 : -0.75;
    eye(ctx, L, y, { open: 0.95, dx: dart, dy: 0, pupil: 6.5, rx: 16, ry: 18 });
    eye(ctx, R, y, { open: 0.95, dx: dart, dy: 0, pupil: 6.5, rx: 16, ry: 18 });
  } else {
    const dandy = ex === 'dandy';
    eye(ctx, L, y, { open: dandy ? 0.42 : 0.66, dx: 0.6, dy: 0, pupil: 8, rx: 17, ry: 19, lash: false });
    eye(ctx, R, y, { open: dandy ? 0.42 : 0.66, dx: 0.6, dy: 0, pupil: 8, rx: 17, ry: 19, lash: dandy });
  }
  const worried = ex === 'panic' || ex === 'sweating' || ex === 'busted';
  brow(ctx, L - 1, worried ? -30 : -25, -1, 30, worried ? -0.38 : 0.12, 7, HAIR);
  brow(ctx, R + 1, worried ? -30 : ex === 'cool' ? -33 : -25, 1, 30, worried ? -0.38 : 0.12, 7, HAIR);
  // button nose
  curve(ctx, [12, 9], [21, 17], [11, 19], 4.5, '#c47a45');
  const my = 43;
  if (p.talking && ex !== 'busted') mouth(ctx, Math.sin(t * 0.024) > 0 ? 'o' : 'flat', 8, my - 1, 34, t);
  else if (ex === 'cool') mouth(ctx, 'smirk', 8, my, 32, t);
  else if (ex === 'dandy') mouth(ctx, 'smirk', 8, my, 38, t);
  else if (ex === 'sweating') mouth(ctx, 'wavy', 8, my, 36, t);
  else if (ex === 'panic') mouth(ctx, 'teeth', 8, my, 40, t);
  else mouth(ctx, 'agape', 8, my - 7, 40, t);
  if (ex === 'dandy') {
    // gekiga cheek hatching
    for (let i = 0; i < 4; i += 1) line(ctx, [[-48 + i * 6, 16 + i * 3], [-40 + i * 6, 34 + i * 3]], 2.5, '#a8683a');
  } else {
    blush(ctx, -42, 24, 9);
    blush(ctx, 50, 24, 9);
  }
  if (worried) {
    // drained blue forehead
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(0, 0, 60, 58, 0, 0, TAU);
    ctx.clip();
    for (let i = 0; i < 6; i += 1) line(ctx, [[-50 + i * 9, -56], [-50 + i * 9, -26 + (i % 2) * 7]], 3, 'rgba(59,130,246,.55)');
    ctx.restore();
  }
}

function baseHead(ctx: Ctx, p: HeroPose, hair: boolean): void {
  const pale = p.expression === 'busted' ? '#eef2ff' : SKIN;
  // back hair
  if (hair) blob(ctx, [[-66, 14], [-72, -34], [-44, -68], [4, -78], [50, -66], [72, -32], [64, 12], [40, 6], [-44, 6]], HAIR, 6);
  // ears stick out like handles
  ellipse(ctx, -62, 8, 14, 17, pale, 6);
  ellipse(ctx, 66, 8, 11, 15, pale, 6);
  curve(ctx, [-68, 3], [-59, 6], [-64, 15], 3.5, '#c47a45');
  blob(ctx, [[-54, -46], [2, -62], [58, -46], [68, 14], [42, 60], [4, 68], [-38, 60], [-66, 14]], pale, 6);
  if (hair) {
    const lift = p.wind * 7;
    poly(ctx, [[-64, -12], [-62, -46], [-26, -72], [26, -72], [62, -44], [66, -10], [54, -32], [42, -18], [28, -40 - lift], [12, -20], [-4, -42 - lift], [-20, -20], [-34, -40], [-48, -16], [-54, -30]], HAIR, 5);
    // cowlick antenna
    curve(ctx, [2, -70], [-4 + lift, -96], [18 + lift * 2, -98 + Math.sin(p.t * 0.006) * 3], 8, HAIR);
    curve(ctx, [-34, -54], [-12, -64], [12, -60], 4, '#64748b');
  }
}

/** Handlebar mustache, pivoting on the taped left corner. */
function tapedMustache(ctx: Ctx, p: HeroPose): void {
  const peel = clamp(p.mustachePeel, 0, 1);
  const flutter = Math.sin(p.t * 0.03) * (0.03 + peel * 0.16 + Math.abs(p.wind) * 0.1);
  ctx.save();
  ctx.translate(-30, 27);
  ctx.rotate(-peel * 1.05 + flutter);
  ctx.translate(38, 0);
  ctx.scale(1, 1 - peel * 0.12);
  ctx.beginPath();
  ctx.moveTo(0, -8);
  ctx.bezierCurveTo(16, -18, 34, -8, 46, -2);
  ctx.bezierCurveTo(54, 2, 58, -8, 54, -14);
  ctx.bezierCurveTo(68, -6, 60, 14, 42, 15);
  ctx.bezierCurveTo(24, 16, 10, 12, 0, 4);
  ctx.bezierCurveTo(-10, 12, -24, 16, -42, 15);
  ctx.bezierCurveTo(-60, 14, -68, -6, -54, -14);
  ctx.bezierCurveTo(-58, -8, -54, 2, -46, -2);
  ctx.bezierCurveTo(-34, -8, -16, -18, 0, -8);
  ctx.closePath();
  ink(ctx, '#0b1020', 5);
  curve(ctx, [-34, 4], [-18, -4], [-6, 1], 3, '#475569');
  curve(ctx, [8, 1], [22, -4], [36, 4], 3, '#475569');
  // loose tape end, sticky side up
  ctx.save();
  ctx.translate(47, 1);
  ctx.rotate(0.5 - peel * 0.8);
  roundRect(ctx, -9, -8, 34, 16, 2, 'rgba(224,244,255,.86)', 3);
  line(ctx, [[-3, -4], [10, -4]], 3, '#ffffff');
  ctx.restore();
  ctx.restore();
  // anchored tape on the cheek
  ctx.save();
  ctx.translate(-37, 25);
  ctx.rotate(-0.5);
  roundRect(ctx, -17, -8, 34, 16, 2, 'rgba(224,244,255,.86)', 3);
  line(ctx, [[-11, -3], [4, -3]], 3, '#ffffff');
  ctx.restore();
  const g = (p.t * 0.0006) % 1;
  if (g < 0.2) sparkle(ctx, 40, 14 - peel * 60, 17 * Math.sin((g / 0.2) * Math.PI) + 0.5, '#ffffff', 2.5);
}

function markerBeard(ctx: Ctx, p: HeroPose): void {
  const d = clamp(p.beardDrip, 0, 1);
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(3, 30, 58, 39, 0, 0, TAU);
  ctx.clip();
  // scribbled jaw wash
  ctx.globalAlpha = 0.34 + d * 0.2;
  blob(ctx, [[-60, 14], [-42, 24], [-26, 30], [36, 30], [50, 24], [66, 12], [58, 50], [30, 70], [-26, 70], [-56, 48]], '#1e293b', 0);
  ctx.globalAlpha = 1;
  for (let i = 0; i < 96; i += 1) {
    const x = -56 + hash(i * 1.7) * 118;
    const y = 26 + hash(i * 4.3) * 42;
    if (x > -14 && x < 30 && y > 32 && y < 54) continue;
    ellipse(ctx, x, y, 2.3, 2.7, '#0b1020', 0);
  }
  ctx.restore();
  // hand-drawn upper lip strokes
  for (let i = 0; i < 9; i += 1) line(ctx, [[-20 + i * 6.6, 23], [-23 + i * 7.2, 31]], 3.6, '#0b1020');
  // black tears
  if (d > 0.04) {
    const xs = [-44, -30, -12, 26, 42, 55];
    xs.forEach((x, i) => {
      const len = d * (34 + hash(i + 9) * 52);
      const start = i % 2 ? 14 : 30;
      const wig = Math.sin(p.t * 0.003 + i) * 2;
      curve(ctx, [x, start], [x + wig, start + len * 0.5], [x + wig * 0.5, start + len], 7 - (i % 3), '#0b1020');
      ellipse(ctx, x + wig * 0.5, start + len, 5.4, 7, '#0b1020', 0);
      ellipse(ctx, x + wig * 0.5 - 1.6, start + len - 2, 1.6, 2, '#94a3b8', 0);
      if (d > 0.45) {
        const q = (p.t * 0.0011 + i * 0.21) % 1;
        ctx.globalAlpha = 1 - q;
        ellipse(ctx, x, start + len + q * 120, 4, 6, '#0b1020', 0);
        ctx.globalAlpha = 1;
      }
    });
  }
}

function sunglasses(ctx: Ctx, p: HeroPose): void {
  const slide = clamp(p.sweat / 100, 0, 1) * 21 + clamp(p.mustachePeel, 0, 1) * 13 + Math.sin(p.t * 0.003) * 1.5;
  ctx.save();
  ctx.translate(5, -2 + slide);
  ctx.rotate(p.expression === 'panic' || p.expression === 'busted' ? 0.13 : 0.02);
  line(ctx, [[-46, -9], [-66, 2 - slide * 0.7]], 6, '#b45309');
  line(ctx, [[52, -9], [62, 0 - slide * 0.7]], 6, '#b45309');
  const lens = (s: -1 | 1): void => {
    ctx.beginPath();
    ctx.moveTo(s * 5, -15);
    ctx.quadraticCurveTo(s * 32, -23, s * 52, -13);
    ctx.quadraticCurveTo(s * 56, 14, s * 33, 24);
    ctx.quadraticCurveTo(s * 10, 24, s * 5, -15);
    ctx.closePath();
    const g = ctx.createLinearGradient(0, -20, 0, 24);
    g.addColorStop(0, '#451a03');
    g.addColorStop(1, 'rgba(217,119,6,.86)');
    ink(ctx, g, 9);
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#fbbf24';
    ctx.stroke();
  };
  lens(-1);
  lens(1);
  line(ctx, [[-7, -14], [7, -14]], 9);
  line(ctx, [[-7, -14], [7, -14]], 4, '#fbbf24');
  poly(ctx, [[-42, -12], [-30, -14], [-38, 10], [-46, 4]], 'rgba(255,255,255,.75)', 0);
  poly(ctx, [[16, -13], [26, -15], [18, 8], [12, 2]], 'rgba(255,255,255,.75)', 0);
  const g = (p.t * 0.0005) % 1;
  if (g < 0.18) sparkle(ctx, 48, -14, 22 * Math.sin((g / 0.18) * Math.PI) + 0.5, '#ffffff', 3);
  ctx.restore();
}

function baldWig(ctx: Ctx, p: HeroPose): void {
  const lift = clamp(p.mustachePeel * 0.9 + Math.abs(p.wind) * 0.35, 0, 1);
  const flap = Math.sin(p.t * 0.028) * lift * 0.12;
  // the truth underneath
  if (lift > 0.05) {
    poly(ctx, [[-56, -30], [-46, -56], [-10, -68], [36, -64], [60, -34], [44, -40], [28, -30], [10, -42], [-10, -30], [-30, -42], [-44, -28]], HAIR, 5);
  }
  ctx.save();
  ctx.translate(-60, -26);
  ctx.rotate(-lift * 0.62 + flap);
  ctx.translate(60, 26);
  // rubber scalp, slightly the wrong colour
  blob(ctx, [[-70, -14], [-68, -62], [-24, -94], [34, -92], [72, -60], [74, -14], [40, -34], [-38, -34]], '#fbc78f', 6);
  ellipse(ctx, 22, -72, 19, 8, 'rgba(255,255,255,.85)', 0, 0.25);
  // side tufts
  blob(ctx, [[-76, 10], [-80, -30], [-64, -48], [-54, -26], [-58, 8]], '#475569', 5);
  blob(ctx, [[78, 8], [80, -28], [68, -44], [58, -26], [62, 6]], '#475569', 5);
  // barcode comb-over
  for (let i = 0; i < 7; i += 1) {
    const x = -44 + i * 14;
    const wave = Math.sin(p.t * 0.01 + i) * (1.5 + lift * 9);
    const tip = lift * (18 + i * 3);
    curve(ctx, [-62 + i * 2, -44 - i * 2], [x - 4, -98 - tip * 0.6 + wave], [x + 34, -66 + i * 3 - tip + wave], i % 3 === 0 ? 7 : 4, '#1f2937');
  }
  ctx.restore();
  // price sticker visible on the seam
  if (lift > 0.3) {
    ctx.save();
    ctx.translate(-20, -76);
    ctx.rotate(-0.2);
    roundRect(ctx, -22, -9, 44, 18, 3, '#facc15', 3);
    text(ctx, '¥980', 0, 1, 12, { fill: '#dc2626', font: FONT_BODY });
    ctx.restore();
  }
}

function cardboardMask(ctx: Ctx, p: HeroPose): void {
  const slip = clamp(p.mustachePeel, 0, 1) * 0.22 + Math.sin(p.t * 0.004) * 0.015;
  // rubber bands
  line(ctx, [[-74, -2], [-54, 0]], 9);
  line(ctx, [[-74, -2], [-54, 0]], 5, '#f59e0b');
  line(ctx, [[74, -2], [58, 0]], 9);
  line(ctx, [[74, -2], [58, 0]], 5, '#f59e0b');
  ctx.save();
  ctx.translate(4, 0);
  ctx.rotate(slip);
  poly(ctx, [[-60, -78], [58, -82], [66, 66], [30, 84], [-34, 82], [-66, 62]], '#d9a263', 6);
  // corrugated side: it is very, very flat
  poly(ctx, [[58, -82], [66, -78], [74, 64], [66, 66]], '#a56b2f', 4);
  for (let i = 0; i < 9; i += 1) line(ctx, [[61 + i * 0.5, -70 + i * 15], [69 + i * 0.4, -62 + i * 15]], 2.5, '#6b3f17');
  // gekiga hair
  poly(ctx, [[-60, -78], [58, -82], [61, -28], [44, -52], [22, -44], [2, -58], [-20, -42], [-40, -52], [-56, -20]], '#0b1020', 4);
  line(ctx, [[-36, -70], [10, -74]], 4, '#e5e7eb');
  line(ctx, [[-24, -62], [16, -66]], 3, '#e5e7eb');
  // brows as thick as regret
  poly(ctx, [[-50, -32], [-8, -20], [-8, -10], [-50, -20]], '#0b1020', 2);
  poly(ctx, [[54, -34], [14, -20], [14, -10], [54, -22]], '#0b1020', 2);
  // cut-out eye holes: the only honest part
  for (const x of [-27, 33]) {
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(x, 1, 19, 12, 0, 0, TAU);
    ink(ctx, SKIN, 5);
    ctx.clip();
    const panic = p.expression === 'panic' || p.expression === 'busted';
    const dx = p.expression === 'sweating' ? Math.sin(p.t * 0.004) : 0.4;
    ellipse(ctx, x, 1, 15, 11, '#ffffff', 0);
    ellipse(ctx, x + dx * 7, 1, panic ? 3 : 7, panic ? 3 : 7, INK, 0);
    ctx.restore();
  }
  // nose, creases, five-o'clock shadow
  line(ctx, [[2, 2], [-4, 30], [12, 32]], 4.5);
  curve(ctx, [-20, 28], [-32, 44], [-24, 62], 4);
  curve(ctx, [28, 28], [40, 44], [32, 62], 4);
  for (let i = 0; i < 7; i += 1) line(ctx, [[-56 + i * 5, 24 + i * 5], [-46 + i * 5, 16 + i * 5]], 2.5);
  for (let i = 0; i < 5; i += 1) line(ctx, [[58 - i * 5, 24 + i * 5], [48 - i * 5, 16 + i * 5]], 2.5);
  curve(ctx, [-14, 50], [4, 44], [24, 48], 5);
  line(ctx, [[-4, 62], [12, 62]], 3.5);
  // seam tape + delivery stamp
  ctx.save();
  ctx.globalAlpha = 0.85;
  ctx.translate(-46, -72);
  ctx.rotate(-0.6);
  roundRect(ctx, -20, -7, 40, 14, 1, '#f3e3b7', 3);
  ctx.restore();
  ctx.save();
  ctx.translate(40, 66);
  ctx.rotate(-0.12);
  text(ctx, 'われもの', 0, 0, 11, { fill: '#dc2626', font: FONT_BODY });
  ctx.restore();
  ctx.restore();
}

function drawHead(ctx: Ctx, head: HeadId, p: HeroPose): void {
  if (head === 'bald-wig') {
    baseHead(ctx, p, false);
    face(ctx, p);
    baldWig(ctx, p);
  } else if (head === 'cardboard-dandy') {
    baseHead(ctx, p, true);
    cardboardMask(ctx, p);
  } else {
    baseHead(ctx, p, true);
    face(ctx, p);
    if (head === 'taped-mustache') tapedMustache(ctx, p);
    else if (head === 'oil-marker-beard') markerBeard(ctx, p);
    else sunglasses(ctx, p);
  }
}

/* ------------------------------- props ------------------------------- */

/** Raises each prop so the hand grips its lower edge instead of covering the label. */
const GRIP_LIFT: Record<PropId, number> = {
  'fake-car-keys': 0,
  'nikkei-newspaper': 34,
  'voice-lozenge': 46,
  'fake-id-sketch': 34,
  'canned-black-coffee': 34,
};

function drawProp(ctx: Ctx, prop: PropId, p: HeroPose): void {
  const t = p.t;
  switch (prop) {
    case 'fake-car-keys': {
      const sw = Math.sin(t * 0.009) * 0.3;
      ctx.save();
      ctx.rotate(sw);
      ellipse(ctx, 0, 6, 12, 12, null, 8);
      ellipse(ctx, 0, 6, 12, 12, null, 4, 0, '#cbd5e1');
      line(ctx, [[0, 18], [-9, 46]], 8);
      line(ctx, [[0, 18], [-9, 46]], 4, '#facc15');
      // crumpled-foil fob
      blob(ctx, [[2, 18], [26, 20], [32, 44], [24, 70], [2, 72], [-8, 46]], '#cbd5e1', 5);
      poly(ctx, [[6, 28], [18, 26], [12, 42]], '#ffffff', 0);
      poly(ctx, [[20, 46], [26, 60], [10, 62]], '#94a3b8', 0);
      ellipse(ctx, 12, 46, 9, 9, '#f8fafc', 3);
      line(ctx, [[12, 38], [12, 46]], 2.5);
      line(ctx, [[12, 46], [5, 51]], 2.5);
      line(ctx, [[12, 46], [19, 51]], 2.5);
      ctx.restore();
      const g = 0.5 + 0.5 * Math.sin(t * 0.008);
      sparkle(ctx, 32, 14, 8 + g * 12, '#fef9c3', 3);
      sparkle(ctx, -14, 60, 5 + (1 - g) * 9, '#ffffff', 2.5);
      break;
    }
    case 'nikkei-newspaper': {
      ctx.save();
      ctx.rotate(-0.08 + Math.sin(t * 0.003) * 0.03);
      poly(ctx, [[-58, -50], [2, -40], [2, 58], [-58, 46]], '#f6e7d2', 5);
      poly(ctx, [[2, -40], [60, -52], [60, 46], [2, 58]], '#fff6e6', 5);
      // everything printed upside-down, on purpose
      ctx.save();
      ctx.translate(31, 34);
      ctx.rotate(Math.PI - 0.12);
      text(ctx, '日計新聞', 0, 0, 13.5);
      ctx.restore();
      ctx.save();
      ctx.translate(-28, 30);
      ctx.rotate(Math.PI + 0.12);
      text(ctx, '円安ッ!!', 0, 0, 13, { fill: '#dc2626' });
      ctx.restore();
      for (let i = 0; i < 4; i += 1) {
        line(ctx, [[10, -28 + i * 11], [52, -36 + i * 11]], 2.5, '#94a3b8');
        line(ctx, [[-50, -36 + i * 9], [-8, -29 + i * 9]], 2.5, '#94a3b8');
      }
      line(ctx, [[-48, 6], [-38, 14], [-30, 4], [-20, 16], [-10, 2]], 3.5, '#dc2626');
      ctx.restore();
      break;
    }
    case 'voice-lozenge': {
      const g = 0.5 + 0.5 * Math.sin(t * 0.007);
      ctx.save();
      ctx.shadowColor = '#22e6ff';
      ctx.shadowBlur = 12 + g * 18;
      ctx.rotate(-0.16);
      roundRect(ctx, -26, -14, 52, 70, 8, '#06b6d4', 5);
      ctx.shadowBlur = 0;
      poly(ctx, [[-26, -4], [26, -14], [26, 8], [-26, 18]], '#ffffff', 3);
      text(ctx, '激辛', 0, 3, 17, { fill: '#dc2626' });
      text(ctx, 'のど飴', 0, 33, 13, { fill: '#ffffff', stroke: INK, lw: 4 });
      ctx.restore();
      for (let i = 0; i < 3; i += 1) {
        const q = (t * 0.0007 + i / 3) % 1;
        ctx.globalAlpha = 1 - q;
        sparkle(ctx, -20 + i * 20, -20 - q * 36, 7, '#a5f3fc', 2);
      }
      ctx.globalAlpha = 1;
      break;
    }
    case 'fake-id-sketch': {
      ctx.save();
      ctx.rotate(-0.1 + Math.sin(t * 0.004) * 0.05);
      roundRect(ctx, -46, -26, 100, 66, 7, '#d9f7e7', 5);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(-42, -22, 92, 11);
      text(ctx, 'うんてんめんきょ', 4, -16, 9.5, { font: FONT_BODY });
      // crayon portrait
      roundRect(ctx, 20, -6, 27, 38, 2, '#ffffff', 2.5);
      ellipse(ctx, 33, 6, 7, 7, null, 2.5, 0, '#dc2626');
      line(ctx, [[33, 13], [33, 23]], 2.5, '#dc2626');
      line(ctx, [[26, 17], [40, 17]], 2.5, '#1d4ed8');
      line(ctx, [[33, 23], [27, 30]], 2.5, '#dc2626');
      line(ctx, [[33, 23], [39, 30]], 2.5, '#dc2626');
      line(ctx, [[29, 9], [37, 9]], 3.5, INK);
      text(ctx, '38さい', -14, 2, 16, { fill: '#dc2626' });
      text(ctx, '1988年くらい', -13, 17, 9, { font: FONT_BODY });
      text(ctx, '有効:ずっと', -13, 30, 9, { font: FONT_BODY, fill: '#1d4ed8' });
      ctx.restore();
      break;
    }
    case 'canned-black-coffee': {
      ctx.save();
      ctx.rotate(0.1);
      roundRect(ctx, -22, -30, 44, 76, 9, '#1c1917', 5);
      ctx.fillStyle = '#d97706';
      ctx.fillRect(-19, -12, 38, 34);
      ellipse(ctx, 0, -30, 20, 6, '#d6d3d1', 4);
      ellipse(ctx, 3, -31, 7, 3, INK, 0);
      text(ctx, 'BLACK', 0, -2, 12, { fill: '#ffffff', stroke: INK, lw: 3.5 });
      text(ctx, '無糖', 0, 13, 12, { fill: '#fef3c7', stroke: INK, lw: 3.5 });
      line(ctx, [[-14, -20], [-14, 38]], 3.5, 'rgba(255,255,255,.5)');
      // the drip is unmistakably barley tea
      const q = (t * 0.0009) % 1;
      ellipse(ctx, 21, -24 + q * 74, 4, 6, '#e8a33d', 2.5);
      // sticky note from mum
      ctx.rotate(-0.24);
      roundRect(ctx, 5, 25, 33, 17, 1, '#fef08a', 2.5);
      text(ctx, '麦茶', 21, 34, 11, { fill: '#92400e', font: FONT_BODY });
      ctx.restore();
      break;
    }
  }
}

/* ------------------------------- compose ------------------------------- */

function drawSweat(ctx: Ctx, p: HeroPose, neckY: number): void {
  const amount = clamp(p.sweat / 100, 0, 1);
  if (amount < 0.06) return;
  const n = Math.round(2 + amount * 12);
  for (let i = 0; i < n; i += 1) {
    const q = (p.t * (0.0007 + amount * 0.0006) + hash(i * 3.3)) % 1;
    const side = i % 2 ? 1 : -1;
    const spread = 50 + hash(i * 9.1) * (30 + amount * 74);
    const x = side * (46 + q * spread);
    const y = neckY - 74 - hash(i * 5.7) * 46 - Math.sin(q * Math.PI) * 40 + q * q * 150;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(side * (0.9 - q * 1.2));
    ctx.globalAlpha = q > 0.8 ? (1 - q) * 5 : 1;
    const s = 0.7 + amount * 0.7;
    ctx.scale(s, s);
    ctx.beginPath();
    ctx.moveTo(0, -14);
    ctx.quadraticCurveTo(11, 2, 0, 9);
    ctx.quadraticCurveTo(-11, 2, 0, -14);
    ink(ctx, '#7dd3fc', 3.5);
    ellipse(ctx, -2.5, 2, 1.8, 2.6, '#ffffff', 0);
    ctx.restore();
  }
}

/** Skew + lean applied to the whole figure for a given tilt. */
export function heroLean(body: BodyId, tilt: number): { rot: number; skew: number } {
  const k = body === 'trenchcoat-stack' ? 1 : body === 'platform-geta' ? 0.85 : 0.62;
  return { rot: tilt * 0.15 * k, skew: tilt * 0.17 * k };
}

export function headAnchor(body: BodyId, tilt: number): Pt {
  const { rot, skew } = heroLean(body, tilt);
  const y = RIGS[body].neckY - 54;
  const x = -skew * y;
  return [x * Math.cos(rot) - y * Math.sin(rot), x * Math.sin(rot) + y * Math.cos(rot)];
}

/** Origin: between the feet, on the floor. */
export function drawHero(ctx: Ctx, p: HeroPose): void {
  const { body, head, prop } = p.loadout;
  const rig = RIGS[body];
  const { rot, skew } = heroLean(body, p.tilt);
  const t = p.t;

  // contact shadow + sweat puddle
  ellipse(ctx, 0, 2, body === 'dad-oversize-suit' ? 122 : 84, 13, 'rgba(17,24,39,.28)', 0);
  if (p.sweat > 45) {
    const r = (p.sweat - 45) / 55;
    ellipse(ctx, 8, 8, 50 + r * 92, 8 + r * 12, 'rgba(56,189,248,.72)', 4);
    ellipse(ctx, -14, 5, 16 + r * 20, 3, 'rgba(255,255,255,.8)', 0);
  }

  ctx.save();
  ctx.rotate(rot);
  ctx.transform(1, 0, -skew, 1, 0, 0);
  const squash = 1 + Math.sin(t * 0.003) * 0.006 - p.jolt * 0.05;
  ctx.scale(1 / Math.sqrt(squash), squash);

  const F = p.flourish;
  const drift = Math.sin(t * 0.0027) * 4;
  const hx = rig.hand[0] + F * 26;
  const hy = rig.hand[1] - F * 66 + drift;

  // back arm hangs, buried in sleeve
  if (body !== 'muscle-balloon') {
    const sx = -rig.shoulder[0];
    const sy = rig.shoulder[1];
    const drop = body === 'dad-oversize-suit' ? 122 : 92;
    limb(ctx, [sx, sy], [sx - 30, sy + drop * 0.5], [sx - 16, sy + drop], rig.sleeveW, rig.sleeve, 5);
    if (body !== 'dad-oversize-suit') ellipse(ctx, sx - 15, sy + drop + rig.sleeveW * 0.42, 12, 12, SKIN, 5);
    else curve(ctx, [sx - 36, sy + drop + 14], [sx - 16, sy + drop + 26], [sx + 4, sy + drop + 14], 5);
  }

  BODIES[body](ctx, p);

  // neck
  roundRect(ctx, -15, rig.neckY - 14, 32, 32, 8, SKIN_SHADE, 5);

  // head bobs a beat behind the body
  ctx.save();
  ctx.translate(2, rig.neckY - 54 + Math.sin(t * 0.003 + 0.7) * 2);
  ctx.rotate(p.tilt * 0.12 + Math.sin(t * 0.0021) * 0.02 + (p.expression === 'dandy' ? -0.07 : 0));
  drawHead(ctx, head, p);
  if (p.expression === 'dandy') {
    sparkle(ctx, 74, -44, 15 + Math.sin(t * 0.009) * 6, '#fde047', 3);
    sparkle(ctx, 88, -14, 9 + Math.cos(t * 0.009) * 4, '#ffffff', 3);
  }
  if (p.expression === 'busted') {
    // soul departs
    const q = (t * 0.0004) % 1;
    ctx.globalAlpha = 0.95 - q * 0.6;
    const gx = 46 + Math.sin(t * 0.004) * 9;
    const gy = -84 - q * 44;
    blob(ctx, [[gx - 18, gy], [gx, gy - 24], [gx + 20, gy - 4], [gx + 14, gy + 22], [gx - 10, gy + 42], [gx - 2, gy + 20]], '#ffffff', 4);
    ellipse(ctx, gx - 6, gy - 5, 2.6, 3.6, INK, 0);
    ellipse(ctx, gx + 7, gy - 5, 2.6, 3.6, INK, 0);
    ctx.globalAlpha = 1;
  }
  ctx.restore();

  // front arm + prop
  if (body === 'muscle-balloon') {
    const k = clamp(p.inflation, 0, 1);
    const a = 14 + k * 28;
    limb(ctx, [rig.shoulder[0], rig.shoulder[1] + 6], [rig.shoulder[0] + 46, rig.shoulder[1] + 60], [hx, hy], 22 + k * 10, rig.sleeve, 5);
    ellipse(ctx, rig.shoulder[0] + 18 + k * 10, rig.shoulder[1] + 26, a, a * 0.92 + 5, rig.sleeve, 6, 0.4);
    ellipse(ctx, rig.shoulder[0] + 8 + k * 6, rig.shoulder[1] + 10, a * 0.42, a * 0.18, `rgba(255,255,255,${0.35 + k * 0.5})`, 0, -0.5);
  } else {
    limb(ctx, [rig.shoulder[0], rig.shoulder[1] + 4], [rig.shoulder[0] + 34, (rig.shoulder[1] + hy) / 2 + 44], [hx - 8, hy + 4], rig.sleeveW, rig.sleeve, 5);
  }
  ctx.save();
  ctx.translate(hx + 8, hy - 6);
  const ps = 1 + F * 0.45;
  ctx.scale(ps, ps);
  ctx.translate(0, -GRIP_LIFT[prop]);
  drawProp(ctx, prop, p);
  ctx.restore();
  ellipse(ctx, hx + 4, hy, 14, 13, SKIN, 5);
  curve(ctx, [hx + 2, hy - 6], [hx + 14, hy - 4], [hx + 15, hy + 2], 3.5, '#c47a45');

  drawSweat(ctx, p, rig.neckY);
  ctx.restore();
}
