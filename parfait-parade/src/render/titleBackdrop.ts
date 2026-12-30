import type { CharacterId, StageId } from '../shared';
import { CHARACTERS } from '../shared';
import { withAlpha } from './palette';
import {
  TAU, bow, cherry, clamp, ellipse, getSprite, glow, gloss, hash, heartPath, jellyGrad, lerp, makeCanvas, paint, rrect,
  scallopPath, stamp, starPath, twinklePath, vGrad,
} from './draw';
import type { Ctx, Sprite } from './draw';
import { drawBuddyIcon, drawCharacter } from './characters';
import { drawMote, drawStageMotif } from './stageArt';

type Trio = readonly [string, string, string];

/** Everything about the title diorama that belongs to a stage rather than to the game. */
interface TitleTheme {
  /** Milky outline for scenery, one step back from the cast's cocoa ink. */
  edge: string;
  sky: readonly string[];
  halo: string;
  /** Top, bottom, rim light. */
  hillBack: Trio;
  hillFront: Trio;
  road: Trio;
  tower: readonly [string, string];
  parapets: readonly [string, string];
  roofs: readonly [string, string];
  /** Seven parfait layers from rim to stem. */
  strata: readonly string[];
  cream: Trio;
  flag: string;
  lollies: readonly [string, string, string, string];
  clouds: readonly [string, string, string];
  shadow: string;
  stars: boolean;
}

const THEMES: Record<StageId, TitleTheme> = {
  parfait_promenade: {
    edge: '#d58bab',
    sky: ['#ffc4de', '#ffd9ea', '#fff0e4', '#fff6d9', '#ffe4ee', '#ffd3e4'],
    halo: '#ffffff',
    hillBack: ['#ffe0ec', '#ffc9dd', '#ffffff'],
    hillFront: ['#fff8fb', '#ffe2ed', '#ffd0e1'],
    road: ['#ffe9c9', '#ffd9b8', '#ffcfcf'],
    tower: ['#fff3d6', '#ffdca6'],
    parapets: ['#bdf0d8', '#d8c4ff'],
    roofs: ['#ffd6e6', '#e4f3ff'],
    strata: ['#fff8f2', '#ffb3cd', '#ffffff', '#ffd993', '#fff6e6', '#ff9fc0', '#c9a8f5'],
    cream: ['#ffffff', '#fff0f6', '#ffd3e3'],
    flag: '#ff8db8',
    lollies: ['#ffb3d0', '#bfe6ff', '#d8c4ff', '#c0f0d6'],
    clouds: ['#ffd3e6', '#dfe6ff', '#ffe0d2'],
    shadow: '#c76a92',
    stars: false,
  },
  matcha_garden: {
    edge: '#8fae7c',
    sky: ['#b4dfa6', '#d6efc4', '#f6fae0', '#fff6df', '#ffe6ee', '#e2f2cf'],
    halo: '#fffff2',
    hillBack: ['#cfe9b8', '#a9d692', '#f8ffe9'],
    hillFront: ['#eefadd', '#cde9b6', '#b3da9b'],
    road: ['#fff2d2', '#f0dfb2', '#dcd9a4'],
    tower: ['#fff6dc', '#ead9a8'],
    parapets: ['#ffc6d9', '#a6d68e'],
    roofs: ['#bfe3a8', '#ffd9e5'],
    strata: ['#fdfff5', '#9fd07f', '#ffffff', '#c98d6b', '#fbf5dc', '#86bf69', '#ffbdd2'],
    cream: ['#fbfff2', '#e3f3cf', '#b9dc9f'],
    flag: '#ff9dbd',
    lollies: ['#ffc1d6', '#b9e3a0', '#f3dc9c', '#ffd7e4'],
    clouds: ['#d5ecc3', '#ffdde8', '#f3ecc8'],
    shadow: '#7a9a62',
    stars: false,
  },
  choco_volcano: {
    edge: '#b57f5e',
    sky: ['#e9b588', '#f7d2ab', '#ffe9cf', '#ffe3d6', '#ffd3d8', '#f3c39c'],
    halo: '#fff6e4',
    hillBack: ['#d9a57c', '#b97a54', '#ffe9d2'],
    hillFront: ['#f3cfa9', '#d99f73', '#ffe2c4'],
    road: ['#ffe3bd', '#f0b98a', '#e39a80'],
    tower: ['#e9bd92', '#c98a5e'],
    parapets: ['#ff9fb7', '#ffc56e'],
    roofs: ['#b87650', '#ffd3b0'],
    strata: ['#fff3e2', '#9d5d3c', '#ffd9e0', '#f5ae5a', '#fff0da', '#7f4630', '#ff93ab'],
    cream: ['#fff6ea', '#e6b489', '#b8754e'],
    flag: '#ff7f9f',
    lollies: ['#ffb067', '#ff9db4', '#c98a5e', '#ffd894'],
    clouds: ['#f7cfae', '#ffd5d5', '#ffe2b4'],
    shadow: '#91543a',
    stars: false,
  },
  galaxy_patisserie: {
    edge: '#9a80d8',
    sky: ['#8f7be6', '#b49cf7', '#dcc0fb', '#ffcdec', '#d9d4ff', '#b7e6ee'],
    halo: '#fff0ff',
    hillBack: ['#c6aefb', '#a48ced', '#f3e6ff'],
    hillFront: ['#efe4ff', '#cfbbfb', '#b6f0e6'],
    road: ['#fbe0ff', '#cdbcff', '#a9d5f7'],
    tower: ['#f2e6ff', '#c9b2f8'],
    parapets: ['#a4efe0', '#ffb5e0'],
    roofs: ['#a99bff', '#ffc4ea'],
    strata: ['#fff6ff', '#b196ff', '#ffffff', '#8fe6e0', '#fdeaff', '#ff9fdb', '#7f8cf5'],
    cream: ['#ffffff', '#efe2ff', '#c3aefc'],
    flag: '#ffd66b',
    lollies: ['#ffa9e0', '#97ece0', '#ffe08a', '#b9a4ff'],
    clouds: ['#d9c8ff', '#ffd0ee', '#c6ecf4'],
    shadow: '#6f54b8',
    stars: true,
  },
};

function cloud(tint: string): Sprite {
  return getSprite(`title:cloud:${tint}`, 190, 96, (c) => {
    const puffs: Array<[number, number, number]> = [
      [-58, 16, 22], [-30, -2, 30], [6, -14, 33], [40, 2, 27], [64, 18, 19], [0, 20, 34],
    ];
    const layer = (dy: number, fill: string): void => {
      c.fillStyle = fill;
      c.beginPath();
      for (const [x, y, r] of puffs) {
        c.moveTo(x + r, y + dy);
        c.arc(x, y + dy, r, 0, TAU);
      }
      c.fill();
    };
    c.save();
    c.beginPath();
    c.rect(-95, -48, 190, 84);
    c.clip();
    layer(5, tint);
    layer(0, '#ffffff');
    c.restore();
    c.fillStyle = withAlpha(tint, 0.5);
    for (const [x, y, r] of [[-34, 14, 14], [14, 8, 17], [48, 18, 10]]) {
      c.beginPath();
      c.ellipse(x, y, r, r * 0.42, 0, 0, Math.PI);
      c.fill();
    }
  }, 2);
}

/** The Parfait Castle: a sundae-glass keep with soft-serve towers. */
function castle(c: Ctx, stage: StageId): void {
  const th = THEMES[stage];
  const SOFT = th.edge;
  const lw = 2;
  for (const d of [-1, 1]) {
    // Wafer side towers with macaron parapets and cone roofs
    rrect(c, d * 62 - 17, -40, 34, 100, 6);
    paint(c, vGrad(c, -40, 60, ...th.tower), lw, SOFT);
    c.strokeStyle = withAlpha(SOFT, 0.45);
    c.lineWidth = 1.3;
    for (let i = 0; i < 5; i++) {
      c.beginPath();
      c.moveTo(d * 62 - 17, -26 + i * 19);
      c.lineTo(d * 62 + 17, -16 + i * 19);
      c.moveTo(d * 62 + 17, -26 + i * 19);
      c.lineTo(d * 62 - 17, -16 + i * 19);
      c.stroke();
    }
    rrect(c, d * 62 - 22, -50, 44, 13, 6.5);
    paint(c, th.parapets[d < 0 ? 0 : 1], lw, SOFT);
    c.beginPath();
    c.moveTo(d * 62 - 19, -50);
    c.bezierCurveTo(d * 62 - 24, -68, d * 62 - 8, -70, d * 62 - 7, -76);
    c.bezierCurveTo(d * 62 - 6, -88, d * 62 + 2, -88, d * 62 + 3, -98);
    c.bezierCurveTo(d * 62 + 10, -88, d * 62 + 8, -82, d * 62 + 7, -76);
    c.bezierCurveTo(d * 62 + 12, -68, d * 62 + 24, -66, d * 62 + 19, -50);
    c.closePath();
    paint(c, vGrad(c, -98, -50, '#ffffff', th.roofs[d < 0 ? 0 : 1]), lw, SOFT);
    c.beginPath();
    c.arc(d * 62, 2, 7, Math.PI, 0);
    c.lineTo(d * 62 + 7, 15);
    c.lineTo(d * 62 - 7, 15);
    c.closePath();
    paint(c, '#fff6c2', lw * 0.8, SOFT);
  }
  // Glass keep with strawberry, cream and cornflake strata
  const glass = (): void => {
    c.beginPath();
    c.moveTo(-48, -62);
    c.bezierCurveTo(-46, 0, -34, 34, -30, 62);
    c.lineTo(30, 62);
    c.bezierCurveTo(34, 34, 46, 0, 48, -62);
    c.closePath();
  };
  glass();
  c.save();
  c.clip();
  const strata = [-62, -40, -22, -4, 14, 30, 48];
  strata.forEach((y, i) => {
    c.fillStyle = th.strata[i];
    c.beginPath();
    c.moveTo(-60, y + 4);
    for (let k = 0; k < 6; k++) c.quadraticCurveTo(-50 + k * 20, y + (i % 2 ? -7 : 9), -40 + k * 20, y + 3);
    c.lineTo(60, 80);
    c.lineTo(-60, 80);
    c.closePath();
    c.fill();
  });
  for (let i = 0; i < 8; i++) drawStageMotif(c, stage, -32 + i * 9.4, -30 + (i % 2) * 5, 5.4, 0.8);
  c.fillStyle = 'rgba(255,255,255,.5)';
  c.fillRect(-36, -60, 8, 130);
  c.fillRect(-24, -60, 3, 130);
  c.restore();
  glass();
  paint(c, null, lw * 1.2, SOFT);
  // Arched biscuit gate
  c.beginPath();
  c.arc(0, 42, 14, Math.PI, 0);
  c.lineTo(14, 63);
  c.lineTo(-14, 63);
  c.closePath();
  paint(c, vGrad(c, 28, 63, '#ffe9c4', '#f7c27f'), lw, SOFT);
  heartPath(c, 0, 48, 5);
  c.fillStyle = '#ff7fa8';
  c.fill();
  // Whipped crown
  scallopPath(c, 0, -64, 47, 11, 11, 3.4);
  paint(c, vGrad(c, -80, -50, th.cream[0], th.cream[1]), lw, SOFT);
  c.beginPath();
  c.moveTo(-34, -68);
  c.bezierCurveTo(-42, -90, -20, -92, -19, -96);
  c.bezierCurveTo(-22, -112, -6, -112, -4, -118);
  c.bezierCurveTo(-3, -128, 4, -130, 6, -140);
  c.bezierCurveTo(16, -128, 14, -122, 12, -117);
  c.bezierCurveTo(24, -112, 22, -100, 19, -96);
  c.bezierCurveTo(34, -92, 42, -86, 34, -68);
  c.closePath();
  paint(c, vGrad(c, -140, -66, ...th.cream), lw, SOFT);
  c.strokeStyle = withAlpha(SOFT, 0.5);
  c.lineWidth = 2.2;
  c.beginPath();
  c.moveTo(-20, -94);
  c.quadraticCurveTo(4, -86, 20, -98);
  c.moveTo(-6, -116);
  c.quadraticCurveTo(4, -110, 13, -118);
  c.stroke();
  cherry(c, 6, -142, 8.5, 1.8);
  drawStageMotif(c, stage, -27, -76, 9.6, 1.6, -0.3);
  drawStageMotif(c, stage, 27, -76, 9.6, 1.6, 0.3);
  // Pocky banner
  c.beginPath();
  c.moveTo(36, -72);
  c.lineTo(47, -134);
  c.lineWidth = 5.4;
  c.strokeStyle = '#8d5138';
  c.stroke();
  c.beginPath();
  c.moveTo(47, -133);
  c.quadraticCurveTo(60, -142, 74, -131);
  c.quadraticCurveTo(66, -126, 72, -117);
  c.quadraticCurveTo(58, -124, 44.6, -117);
  c.closePath();
  paint(c, th.flag, lw * 0.8, SOFT);
}

/** Painted dioramas for the current geometry, so flipping between stages is instant. */
const dioramas = { key: '', byStage: new Map<StageId, HTMLCanvasElement>() };
const FADE_SEC = 0.35;
const shown: { stage: StageId | null; from: StageId | null; at: number } = { stage: null, from: null, at: 0 };

/** Everything that never moves is painted once per viewport size. */
function buildStage(stage: StageId, w: number, h: number, cy: number): HTMLCanvasElement {
  const th = THEMES[stage];
  const SOFT = th.edge;
  const res = 2;
  const [canvas, c] = makeCanvas(w * res, h * res);
  c.scale(res, res);
  c.lineJoin = 'round';
  c.fillStyle = vGrad(c, 0, h, ...th.sky);
  c.fillRect(0, 0, w, h);
  if (th.stars) {
    // A milky band and pin-prick stars, clear of the logo's white halo.
    c.save();
    c.translate(w / 2, h * 0.24);
    c.rotate(-0.5);
    for (let i = 0; i < 9; i++) glow(c, (i - 4) * w * 0.17, Math.sin(i * 1.7) * 16, w * 0.2, ['#ffc4ec', '#b9f3ee', '#ffffff'][i % 3], 0.34);
    c.restore();
    for (let i = 0; i < 46; i++) {
      twinklePath(c, hash(i + 120) * w, hash(i + 170) * h * 0.62, 1.4 + hash(i + 220) * 4);
      c.fillStyle = withAlpha(['#ffffff', '#fff2b8', '#ffd9f3'][i % 3], 0.9);
      c.fill();
    }
  }
  glow(c, w / 2, cy - h * 0.09, w * 0.72, th.halo, th.stars ? 0.72 : 0.95);
  // Candy rainbow
  const cols = ['#ffb0c9', '#ffd0a6', '#fff0ac', '#bdf0cf', '#b5e4ff', '#d5c3ff'];
  c.globalAlpha = 0.62;
  cols.forEach((col, i) => {
    c.beginPath();
    c.arc(w / 2, cy + 26, w * 0.52 - i * 9, Math.PI, 0);
    c.lineWidth = 9.6;
    c.strokeStyle = col;
    c.stroke();
  });
  c.globalAlpha = 0.9;
  c.save();
  c.translate(w / 2, cy - h * 0.052);
  const cs = Math.min(1.06, w / 370) * Math.min(1, h / 780);
  c.scale(cs, cs);
  castle(c, stage);
  c.restore();
  c.globalAlpha = 1;
  const hill = (y: number, amp: number, n: number, off: number, top: string, bottom: string, edge: string): void => {
    c.beginPath();
    c.moveTo(-20, h);
    c.lineTo(-20, y);
    for (let i = 0; i <= n; i++) {
      const x0 = -20 + ((w + 40) * i) / n;
      const x1 = -20 + ((w + 40) * (i + 1)) / n;
      c.quadraticCurveTo((x0 + x1) / 2 + off, y - amp * (1 + (i % 2) * 0.5), x1, y + (i % 2 ? 0 : 5));
    }
    c.lineTo(w + 20, h);
    c.closePath();
    c.fillStyle = vGrad(c, y - amp, y + 150, top, bottom);
    c.fill();
    c.lineWidth = 3.4;
    c.strokeStyle = edge;
    c.stroke();
  };
  hill(cy + 24, 26, 5, 8, ...th.hillBack);
  hill(cy + 54, 21, 6, -6, ...th.hillFront);
  // Biscuit-tile parade road receding to the gate
  c.beginPath();
  c.moveTo(w * 0.455, cy + 26);
  c.bezierCurveTo(w * 0.42, cy + 66, w * 0.1, cy + 90, -w * 0.12, h);
  c.lineTo(w * 1.12, h);
  c.bezierCurveTo(w * 0.9, cy + 90, w * 0.58, cy + 66, w * 0.545, cy + 26);
  c.closePath();
  c.save();
  c.fillStyle = vGrad(c, cy + 24, h, ...th.road);
  c.fill();
  c.clip();
  c.strokeStyle = 'rgba(255,255,255,.72)';
  c.lineWidth = 3;
  for (let i = 0; i < 11; i++) {
    const y = cy + 30 + i ** 1.75 * 8;
    c.beginPath();
    c.moveTo(-60, y);
    c.quadraticCurveTo(w / 2, y + 9, w + 60, y);
    c.stroke();
  }
  for (let i = -4; i <= 4; i++) {
    c.beginPath();
    c.moveTo(w / 2 + i * 4.6, cy + 26);
    c.quadraticCurveTo(w / 2 + i * 27, cy + 90, w / 2 + i * w * 0.32, h);
    c.stroke();
  }
  c.restore();
  // Verge planting: lollipop trees and berries
  const lolly = (x: number, y: number, s: number, col: string): void => {
    c.save();
    c.translate(x, y);
    c.scale(s, s);
    rrect(c, -2.3, 0, 4.6, 38, 2);
    paint(c, '#ffffff', 1.6, SOFT);
    ellipse(c, 0, -10, 17, 17);
    paint(c, jellyGrad(c, 0, -10, 18, '#ffffff', col, col), 2, SOFT);
    c.beginPath();
    for (let i = 0; i <= 40; i++) {
      const t = i / 40;
      c.lineTo(Math.cos(t * 13) * t * 14, -10 + Math.sin(t * 13) * t * 14);
    }
    c.strokeStyle = 'rgba(255,255,255,.95)';
    c.lineWidth = 3.4;
    c.stroke();
    gloss(c, -8, -18, 4, 2, -0.6, 0.95);
    bow(c, 0, 9, 7, th.flag, 0, 1.4);
    c.restore();
  };
  lolly(w * 0.07, cy + 22, 1, th.lollies[0]);
  lolly(w * 0.94, cy + 26, 1.1, th.lollies[1]);
  lolly(w * 0.19, cy + 12, 0.62, th.lollies[2]);
  lolly(w * 0.82, cy + 12, 0.62, th.lollies[3]);
  for (let i = 0; i < 16; i++) {
    const side = i % 2 ? 1 : 0;
    const x = side ? w - hash(i) * w * 0.13 : hash(i) * w * 0.13;
    const y = cy + 74 + hash(i + 40) * (h - cy - 90);
    const kind = i % 4;
    if (kind === 0) drawStageMotif(c, stage, x, y, 9, 1.6, hash(i) - 0.5);
    else if (kind === 1) {
      starPath(c, x, y, 7, 5, 0.6, hash(i) * 3);
      paint(c, '#ffe48c', 1.4, SOFT);
    } else if (kind === 2) {
      heartPath(c, x, y, 6);
      paint(c, '#ffb0cc', 1.4, SOFT);
    } else {
      scallopPath(c, x, y, 7, 7, 6, 2);
      paint(c, '#ffffff', 1.3, SOFT);
      ellipse(c, x, y, 2.6, 2.6);
      c.fillStyle = '#ffd45d';
      c.fill();
    }
  }
  return canvas;
}

export function drawTitleBackdrop(
  ctx: Ctx, w: number, h: number, time: number, selected: CharacterId, stage: StageId, band: { top: number; bottom: number }, calm = false,
): void {
  const room = Math.max(40, band.bottom - band.top);
  const scale = Math.max(0.62, Math.min((w / 390) * 1.18, room / 122));
  // Everyone stands just above the menu; the horizon is set back from their feet.
  const ground = band.bottom - 32 * scale;
  const cy = ground - 48 * scale;
  const key = `${Math.round(w)}x${Math.round(h)}@${Math.round(cy)}`;
  if (dioramas.key !== key) {
    dioramas.key = key;
    dioramas.byStage.clear();
  }
  const diorama = (id: StageId): HTMLCanvasElement => {
    let canvas = dioramas.byStage.get(id);
    if (!canvas) dioramas.byStage.set(id, (canvas = buildStage(id, w, h, cy)));
    return canvas;
  };
  if (time < shown.at) shown.at = time;
  if (shown.stage !== stage) {
    shown.from = shown.stage;
    shown.stage = stage;
    shown.at = time;
  }
  const th = THEMES[stage];
  const fade = clamp((time - shown.at) / FADE_SEC, 0, 1);
  if (shown.from && fade < 1) ctx.drawImage(diorama(shown.from), 0, 0, w, h);
  else shown.from = null;
  ctx.globalAlpha = shown.from ? fade : 1;
  ctx.drawImage(diorama(stage), 0, 0, w, h);
  ctx.globalAlpha = 1;
  const t = calm ? time * 0.4 : time;

  // Sunbeams breathing behind the logo
  ctx.save();
  ctx.translate(w / 2, h * 0.2);
  ctx.rotate(t * 0.06);
  for (let i = 0; i < 14; i++) {
    const g = ctx.createLinearGradient(0, 0, 0, -h * 0.55);
    g.addColorStop(0, 'rgba(255,255,255,.36)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-w * 0.07, -h * 0.55);
    ctx.lineTo(w * 0.07, -h * 0.55);
    ctx.closePath();
    ctx.fill();
    ctx.rotate(TAU / 14);
  }
  ctx.restore();

  const clouds: Array<[number, number, number, number, string]> = [
    [0.1, 0.11, 0.9, 7, th.clouds[0]], [0.72, 0.07, 0.68, 11, th.clouds[1]], [0.45, 0.19, 0.5, 15, th.clouds[2]],
    [0.95, 0.24, 0.95, 9, th.clouds[0]], [0.25, 0.27, 0.4, 13, th.clouds[1]],
  ];
  clouds.forEach(([fx, fy, s, v, tint], i) => {
    const span = w + 220 * s;
    const x = ((fx * w + t * v) % span) - 110 * s;
    ctx.globalAlpha = 0.92;
    stamp(ctx, cloud(tint), x, fy * (band.top + 60) * 3.2 + Math.sin(t * 0.7 + i) * 5, s);
  });
  ctx.globalAlpha = 1;

  // Balloon-like sweets floating by on their own drift paths
  const floaters = [
    ['macaron_boomerang', 0.12, 0.3, 1.05], ['cotton_vortex', 0.9, 0.35, 1], ['whip_orbit', 0.06, 0.44, 0.85],
    ['strawberry_wand', 0.93, 0.16, 0.85], ['ramune_beam', 0.95, 0.47, 0.8],
  ] as const;
  floaters.forEach(([id, fx, fy, s], i) => {
    ctx.save();
    ctx.translate(fx * w + Math.sin(t * 0.8 + i * 2) * 9, band.top + (fy - 0.28) * room * 2.2 + Math.sin(t * 1.3 + i * 1.6) * 11);
    ctx.rotate(Math.sin(t + i) * 0.16);
    drawBuddyIcon(ctx, id, 0, 0, s, false, time + i);
    ctx.restore();
  });
  for (let i = 0; i < 26; i++) {
    const p = (hash(i) + t * (0.018 + hash(i + 9) * 0.03)) % 1;
    const x = hash(i + 50) * w + Math.sin(t * 1.1 + i) * 16;
    const y = -20 + p * (h + 40);
    const s = 3 + hash(i + 80) * 4.4;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(t * (0.5 + hash(i)) + i);
    ctx.globalAlpha = 0.85;
    drawMote(ctx, stage, i, s);
    ctx.restore();
  }

  // The parade itself: everyone hops on the same beat, half a beat apart.
  const beat = t * (136 / 60) * Math.PI * 0.5;
  const order = CHARACTERS.map((c, i) => ({ c, i })).sort((a, b) => Number(a.c.id === selected) - Number(b.c.id === selected));
  for (const { c, i } of order) {
    const chosen = c.id === selected;
    const u = (i + 0.5) / 4;
    const hop = Math.abs(Math.sin(beat + i * 0.55));
    const x = lerp(w * 0.045, w * 0.955, u) + Math.sin(t * 0.9 + i) * 3;
    const foot = ground - (1 - Math.sin(u * Math.PI)) * 12 * scale;
    const s = scale * (chosen ? 1.24 : 1);
    if (chosen) {
      glow(ctx, x, foot, 74 * s, '#fff0a6', 0.85);
      for (let k = 0; k < 5; k++) {
        const a = time * 1.3 + (k / 5) * TAU;
        twinklePath(ctx, x + Math.cos(a) * 45 * s, foot - 8 + Math.sin(a) * 38 * s, (4 + Math.sin(time * 5 + k) * 2.4) * s);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
      }
    }
    const lift = hop * (chosen ? 25 : 16) * s;
    drawCharacter(ctx, c.id, {
      x, y: foot - lift, scale: s, time: time + i * 0.4, expression: chosen ? (Math.sin(time * 0.7) > 0.3 ? 'bliss' : 'excited') : 'happy',
      facingAngle: Math.PI / 2, walkPhase: (beat + i * 0.55) * 2, speed: 0.35, seed: i + 2, shadowColor: th.shadow, shadowAlpha: 0.3 * (1 - hop * 0.5),
    });
  }
}
