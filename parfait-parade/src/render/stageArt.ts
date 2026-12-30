import type { SlotSymbolId, StageId } from '../shared';
import { SLOT_SYMBOL_BY_ID } from '../shared';
import { INK, lighten, withAlpha } from './palette';
import {
  TAU, crown, ellipse, getSprite, gloss, heartPath, jellyGrad, paint, rrect, scallopPath, stamp, starPath,
  strawberry, twinklePath, vGrad,
} from './draw';
import type { Ctx } from './draw';
import { drawBuddyIcon } from './characters';

// ---------------------------------------------------------------------------
// Stage motifs: one signature treat per world, reused on fences, floors and
// the title backdrop so each stage is recognisable from any corner of it.
// ---------------------------------------------------------------------------

export function blossom(c: Ctx, x: number, y: number, r: number, petal: string, heart: string, lw: number, edge: string, rot = 0): void {
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  for (let i = 0; i < 5; i++) {
    c.save();
    c.rotate((i / 5) * TAU);
    c.beginPath();
    c.moveTo(0, 0);
    c.bezierCurveTo(-r * 0.72, -r * 0.4, -r * 0.5, -r * 1.05, -r * 0.13, -r);
    c.lineTo(0, -r * 0.84);
    c.lineTo(r * 0.13, -r);
    c.bezierCurveTo(r * 0.5, -r * 1.05, r * 0.72, -r * 0.4, 0, 0);
    paint(c, petal, lw, edge);
    c.restore();
  }
  ellipse(c, 0, 0, r * 0.24, r * 0.24);
  paint(c, heart, lw * 0.7, edge);
  c.restore();
}

export function leaf(c: Ctx, x: number, y: number, r: number, fill: string, lw: number, edge: string, rot = 0): void {
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  c.beginPath();
  c.moveTo(0, r);
  c.bezierCurveTo(-r * 0.95, r * 0.35, -r * 0.6, -r * 0.7, 0, -r);
  c.bezierCurveTo(r * 0.6, -r * 0.7, r * 0.95, r * 0.35, 0, r);
  c.closePath();
  paint(c, fill, lw, edge);
  c.beginPath();
  c.moveTo(0, r * 0.95);
  c.quadraticCurveTo(r * 0.1, 0, 0, -r * 0.5);
  c.lineWidth = Math.max(0.8, lw * 0.7);
  c.strokeStyle = edge;
  c.stroke();
  c.restore();
}

export function bonbon(c: Ctx, x: number, y: number, r: number, base: string, drizzle: string, lw: number, edge: string, rot = 0): void {
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  rrect(c, -r, -r * 0.86, r * 2, r * 1.72, r * 0.5);
  c.save();
  paint(c, jellyGrad(c, 0, 0, r * 1.1, lighten(base, 0.35), base, base), 0);
  c.clip();
  c.beginPath();
  c.moveTo(-r * 1.1, -r * 0.15);
  for (let i = 0; i < 5; i++) c.lineTo(-r * 0.8 + i * r * 0.44, i % 2 ? r * 0.42 : -r * 0.5);
  c.lineWidth = r * 0.24;
  c.lineJoin = 'round';
  c.strokeStyle = drizzle;
  c.stroke();
  c.restore();
  rrect(c, -r, -r * 0.86, r * 2, r * 1.72, r * 0.5);
  paint(c, null, lw, edge);
  c.restore();
}

export function planet(c: Ctx, x: number, y: number, r: number, base: string, ring: string, lw: number, edge: string, rot = -0.35): void {
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  const band = (from: number, to: number): void => {
    for (const [w, col] of [[r * 0.3 + lw * 2, edge], [r * 0.3, ring]] as const) {
      c.beginPath();
      c.ellipse(0, 0, r * 1.3, r * 0.42, 0, from, to);
      c.lineWidth = w;
      c.strokeStyle = col;
      c.stroke();
    }
  };
  band(Math.PI, TAU);
  ellipse(c, 0, 0, r * 0.82, r * 0.82);
  paint(c, jellyGrad(c, 0, 0, r * 0.9, '#ffffff', base, base), lw, edge);
  band(0, Math.PI);
  c.restore();
}

/** The stage's signature treat, drawn with the outline used by props that matter. */
export function drawStageMotif(c: Ctx, stage: StageId, x: number, y: number, r: number, lw = 2, rot = 0, edge = INK): void {
  switch (stage) {
    case 'parfait_promenade':
      strawberry(c, x, y, r, lw, rot);
      break;
    case 'matcha_garden':
      leaf(c, x - r * 0.72, y + r * 0.38, r * 0.72, '#8fcb74', lw * 0.8, edge, -1 + rot);
      leaf(c, x + r * 0.72, y + r * 0.38, r * 0.72, '#a9da8c', lw * 0.8, edge, 1 + rot);
      blossom(c, x, y - r * 0.1, r * 0.92, '#ffd0e0', '#fff0a8', lw * 0.8, edge, rot);
      break;
    case 'choco_volcano':
      bonbon(c, x, y, r, '#a5633f', '#ffd9e2', lw, edge, rot - 0.12);
      gloss(c, x - r * 0.5, y - r * 0.55, r * 0.22, r * 0.11, -0.5, 0.8);
      break;
    case 'galaxy_patisserie':
      planet(c, x, y, r, '#c79bff', '#ffe08a', lw * 0.8, edge, rot - 0.35);
      break;
  }
}

/** One weightless scrap of stage weather at the origin. Caller sets the alpha. */
export function drawMote(c: Ctx, stage: StageId, i: number, s: number): void {
  switch (stage) {
    case 'parfait_promenade':
      c.fillStyle = ['#ffb0cc', '#ffe09a', '#bfe3ff'][i % 3];
      if (i % 3) heartPath(c, 0, 0, s);
      else starPath(c, 0, 0, s * 1.2);
      break;
    case 'matcha_garden':
      if (i % 3 === 0) {
        c.fillStyle = '#9ccf80';
        c.beginPath();
        c.ellipse(0, 0, s * 0.55, s * 1.25, 0, 0, TAU);
      } else {
        // A single notched sakura petal
        c.fillStyle = i % 2 ? '#ffb7cf' : '#ffd2e0';
        c.beginPath();
        c.moveTo(0, s * 1.2);
        c.bezierCurveTo(-s * 1.2, s * 0.2, -s * 0.8, -s * 1.1, -s * 0.2, -s);
        c.lineTo(0, -s * 0.66);
        c.lineTo(s * 0.2, -s);
        c.bezierCurveTo(s * 0.8, -s * 1.1, s * 1.2, s * 0.2, 0, s * 1.2);
      }
      break;
    case 'choco_volcano':
      c.fillStyle = ['#b5734c', '#ff9ab2', '#ffc36b', '#fff1dc'][i % 4];
      rrect(c, -s * 1.25, -s * 0.42, s * 2.5, s * 0.84, s * 0.42);
      break;
    case 'galaxy_patisserie':
      c.fillStyle = ['#ffe89a', '#ffffff', '#ffb3e0', '#a8f0ea'][i % 4];
      if (i % 4 === 0) starPath(c, 0, 0, s * 1.2);
      else twinklePath(c, 0, 0, s * 1.5);
      break;
  }
  c.fill();
}

// ---------------------------------------------------------------------------
// Slot reel symbols
// ---------------------------------------------------------------------------

function symbolArt(c: Ctx, id: SlotSymbolId): void {
  const tint = SLOT_SYMBOL_BY_ID[id].color;
  // Scalloped candy medallion so all six read as one family.
  scallopPath(c, 0, 1.5, 28, 28, 14, 2.4);
  c.fillStyle = withAlpha(tint, 0.9);
  c.fill();
  scallopPath(c, 0, 0, 28, 28, 14, 2.4);
  paint(c, jellyGrad(c, 0, 0, 32, '#ffffff', lighten(tint, 0.7), lighten(tint, 0.4)), 1.8);
  switch (id) {
    case 'berry':
      strawberry(c, 0, 1, 17, 2.2, 0.1);
      break;
    case 'pudding':
      drawBuddyIcon(c, 'pudding_bomb', 0, 1, 1.22, false, 0.9);
      break;
    case 'macaron':
      drawBuddyIcon(c, 'macaron_boomerang', 0, 1, 1.22, false, 0.9);
      break;
    case 'star':
      starPath(c, 0, 1, 21, 5, 0.58);
      paint(c, jellyGrad(c, 0, 0, 21, '#fffde6', '#ffe25e', '#ffb52e'), 2.2);
      gloss(c, -6, -5, 3.6, 1.8, -0.6, 0.95);
      break;
    case 'crown':
      crown(c, 0, 2, 35, '#ff6b9d', 0, 2.2);
      break;
    case 'rainbow': {
      const cols = ['#ff8fb8', '#ffc078', '#ffe978', '#97e6b0', '#86cfff', '#bda4ff'];
      c.lineCap = 'butt';
      c.beginPath();
      c.arc(0, 9, 14.7, Math.PI, 0);
      c.lineWidth = 18.4;
      c.strokeStyle = INK;
      c.stroke();
      cols.forEach((col, i) => {
        c.beginPath();
        c.arc(0, 9, 20.6 - i * 2.35, Math.PI, 0);
        c.lineWidth = 2.7;
        c.strokeStyle = col;
        c.stroke();
      });
      for (const d of [-1, 1]) {
        scallopPath(c, d * 14.6, 10, 7.4, 5.2, 7, 1.7);
        paint(c, vGrad(c, 3, 16, '#ffffff', '#e9f2ff'), 1.8);
      }
      break;
    }
  }
}

export function drawSlotSymbol(ctx: Ctx, id: SlotSymbolId, x: number, y: number, scale: number): void {
  stamp(ctx, getSprite(`slot:${id}`, 72, 72, (c) => symbolArt(c, id)), x, y, scale);
}

