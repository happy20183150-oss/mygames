import type { ConstellationNode, OrbitalNote, PathSegment, VisibleNoteState } from '../shared/types';
import { pointOnSegment, samplePath, segmentProgress, type View } from './camera';
import { DIR_ANGLE } from './effects';
import {
  FONT_JP, GOLD, ICE, JUDGMENT_COLOR, NOTE_COLOR, TAU,
  blit, clamp, clamp01, crystal, glow, lerp, mix, rgba, smooth, star,
} from './sprites';

type Ctx = CanvasRenderingContext2D;

export interface NoteDrawOptions {
  /** seconds, free running, for idle motion */
  clock: number;
  beat: number;
  hints: boolean;
  /** 0 hides approach rings and gates (menu backdrop) */
  rings: number;
}

function tracePart(c: Ctx, seg: PathSegment, v: View, from: number, to: number): void {
  const a = pointOnSegment(seg, from);
  c.beginPath();
  c.moveTo(a.x * v.s + v.ox, a.y * v.s + v.oy);
  if (seg.type === 'line') {
    const b = pointOnSegment(seg, to);
    c.lineTo(b.x * v.s + v.ox, b.y * v.s + v.oy);
  } else {
    c.arc(
      seg.centerX * v.s + v.ox, seg.centerY * v.s + v.oy, Math.max(0.1, seg.radius * v.s),
      seg.startAngleRad + seg.sweepRad * from, seg.startAngleRad + seg.sweepRad * to, seg.sweepRad < 0,
    );
  }
}

/** The road ahead: translucent glass rail, hairline core and light pulses running towards the next note. */
export function drawRails(c: Ctx, segs: readonly PathSegment[], now: number, v: View, color: string, clock: number, strength: number): void {
  c.lineCap = 'butt';
  for (const seg of segs) {
    const p = segmentProgress(seg, now);
    if (p > 0.002) {
      tracePart(c, seg, v, 0, p);
      c.strokeStyle = rgba(color, 0.1 * strength);
      c.lineWidth = 1.2 * v.u;
      c.stroke();
    }
    if (p >= 0.998) continue;
    const near = 1 - clamp01((seg.startTimeSec - now) / 1.7);
    tracePart(c, seg, v, p, 1);
    c.strokeStyle = rgba(color, (0.05 + 0.09 * near) * strength);
    c.lineWidth = 13 * v.u;
    c.stroke();
    c.strokeStyle = rgba(mix(color, '#ffffff', 0.45), (0.16 + 0.5 * near) * strength);
    c.lineWidth = 1.7 * v.u;
    c.stroke();
  }
  if (segs.length === 0) return;
  const end = segs[segs.length - 1].endTimeSec;
  const img = glow(color);
  for (let k = 0; k < 3; k++) {
    const f = (clock * 0.9 + k / 3) % 1;
    const t = now + f * 1.25;
    if (t > end) continue;
    const q = samplePath(segs, t);
    if (q) blit(c, img, q.x * v.s + v.ox, q.y * v.s + v.oy, 20 * v.u, Math.sin(f * Math.PI) * 0.85 * strength);
  }
}

/** The part of the sky already woven. */
export function drawTrail(c: Ctx, nodes: readonly ConstellationNode[], v: View, strength: number): void {
  const first = Math.max(0, nodes.length - 26);
  c.lineCap = 'round';
  for (let i = first; i < nodes.length; i++) {
    const n = nodes[i];
    const age = (nodes.length - 1 - i) / 26;
    const a = (1 - age) * strength;
    const color = JUDGMENT_COLOR[n.judgment];
    const x = n.x * v.s + v.ox;
    const y = n.y * v.s + v.oy;
    const ex = n.exitX * v.s + v.ox;
    const ey = n.exitY * v.s + v.oy;
    const broken = n.judgment === 'miss';
    c.setLineDash(broken ? [3 * v.u, 6 * v.u] : []);
    c.beginPath();
    if (i > first) {
      const q = nodes[i - 1];
      c.moveTo(q.exitX * v.s + v.ox, q.exitY * v.s + v.oy);
      c.lineTo(x, y);
    } else {
      c.moveTo(x, y);
    }
    if (n.orbit && !broken) {
      const o = n.orbit;
      c.arc(o.centerX * v.s + v.ox, o.centerY * v.s + v.oy, Math.max(0.1, o.radius * v.s), o.startAngleRad, o.startAngleRad + o.sweepRad, o.sweepRad < 0);
    } else {
      c.lineTo(ex, ey);
    }
    c.strokeStyle = rgba(color, a * 0.13);
    c.lineWidth = 6 * v.u;
    c.stroke();
    c.strokeStyle = rgba(color, a * 0.62);
    c.lineWidth = 1.3 * v.u;
    c.stroke();
    if (n.orbit && !broken) {
      const cx = n.orbit.centerX * v.s + v.ox;
      const cy = n.orbit.centerY * v.s + v.oy;
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(cx, cy);
      c.lineTo(ex, ey);
      c.strokeStyle = rgba(color, a * 0.2);
      c.lineWidth = v.u;
      c.stroke();
      blit(c, star(color), cx, cy, 22 * v.u, a * 0.8);
      blit(c, glow(color), ex, ey, 18 * v.u, a * 0.9);
    }
    blit(c, glow(color), x, y, (broken ? 12 : 24) * v.u, a);
  }
  c.setLineDash([]);
}

/** Shrinks onto the node: the shared "act when the rings meet" cue. */
function approachRing(c: Ctx, x: number, y: number, r: number, p: number, color: string, alpha: number, u: number): void {
  if (p <= 0.02 || p > 1.02 || alpha <= 0.01) return;
  const k = clamp01(p);
  const a = alpha * smooth(0.02, 0.45, k);
  const rad = r * lerp(3.6, 1, k);
  c.beginPath();
  c.arc(x, y, rad, 0, TAU);
  c.strokeStyle = rgba(color, a * 0.2);
  c.lineWidth = 8 * u;
  c.stroke();
  c.strokeStyle = rgba(mix(color, '#ffffff', 0.35 + 0.5 * smooth(0.8, 1, k)), a * 0.95);
  c.lineWidth = lerp(1.4, 3, k) * u;
  c.stroke();
}

function target(c: Ctx, x: number, y: number, r: number, color: string, a: number, u: number): void {
  c.beginPath();
  c.arc(x, y, r, 0, TAU);
  c.fillStyle = `rgba(8,12,36,${(0.55 * a).toFixed(3)})`;
  c.fill();
  c.strokeStyle = rgba(color, a);
  c.lineWidth = 2.2 * u;
  c.stroke();
}

function drawTether(c: Ctx, vn: VisibleNoteState, v: View, a: number, o: NoteDrawOptions): void {
  const { note } = vn;
  const orb = note.orbit;
  if (!orb) return;
  const { u } = v;
  const cx = orb.centerX * v.s + v.ox;
  const cy = orb.centerY * v.s + v.oy;
  const r = Math.max(1, orb.radius * v.s);
  const x = note.x * v.s + v.ox;
  const y = note.y * v.s + v.oy;
  const ex = note.exitX * v.s + v.ox;
  const ey = note.exitY * v.s + v.oy;
  const held = vn.state === 'orbiting' && vn.activeHold;
  const slipped = vn.state === 'orbiting' && !vn.activeHold;
  const color = slipped ? '#8b93b8' : GOLD;
  const cool = slipped ? '#8b93b8' : ICE;
  const ccw = orb.sweepRad < 0;
  const end = orb.startAngleRad + orb.sweepRad;

  // gravity well: the full circle, faint, plus slowly turning halo arcs
  c.beginPath();
  c.arc(cx, cy, r, 0, TAU);
  c.fillStyle = rgba(color, 0.035 * a);
  c.fill();
  c.strokeStyle = rgba(color, 0.13 * a);
  c.lineWidth = u;
  c.stroke();
  const spin = o.clock * (ccw ? -1.1 : 1.1) * (held ? 2.4 : 1);
  c.lineCap = 'round';
  for (let i = 0; i < 3; i++) {
    const s0 = spin + (i / 3) * TAU;
    c.beginPath();
    c.arc(cx, cy, 20 * u + (held ? 2 * u * o.beat : 0), s0, s0 + 1.15);
    c.strokeStyle = rgba(i === 0 ? cool : color, 0.75 * a);
    c.lineWidth = 1.7 * u;
    c.stroke();
  }

  // sweep the player has to hold through
  c.lineCap = 'round';
  c.beginPath();
  c.arc(cx, cy, r, orb.startAngleRad, end, ccw);
  c.strokeStyle = rgba(color, 0.17 * a);
  c.lineWidth = 15 * u;
  c.stroke();
  c.strokeStyle = rgba(color, 0.78 * a);
  c.lineWidth = 2.4 * u;
  c.stroke();
  if (held && vn.releaseProgress > 0) {
    c.beginPath();
    c.arc(cx, cy, r, orb.startAngleRad, orb.startAngleRad + orb.sweepRad * clamp01(vn.releaseProgress), ccw);
    c.strokeStyle = rgba(cool, 0.34 * a);
    c.lineWidth = 16 * u;
    c.stroke();
    c.strokeStyle = rgba('#fff6dc', a);
    c.lineWidth = 4.2 * u;
    c.stroke();
  }

  const flare = 1 + 0.12 * o.beat + (held ? 0.22 : 0);
  blit(c, glow(color), cx, cy, 92 * u * flare, a * 0.75);
  blit(c, star(color), cx, cy, 50 * u * flare, a, o.clock * 0.35);

  if (o.rings <= 0) return;

  // exit gate: a dart along the tangent inside a radial timer
  const rel = clamp01(vn.releaseProgress);
  const gate = 13 * u;
  const ga = a * (held ? 1 : 0.72);
  target(c, ex, ey, gate, cool, ga, u);
  if (held) {
    c.beginPath();
    c.arc(ex, ey, gate + 5 * u, -Math.PI / 2, -Math.PI / 2 + TAU * rel);
    c.strokeStyle = rgba(ICE, a);
    c.lineWidth = 3.4 * u;
    c.stroke();
    approachRing(c, ex, ey, gate, rel, ICE, a, u);
  }
  c.save();
  c.translate(ex, ey);
  c.rotate(note.exitHeadingRad);
  for (let i = 0; i < 2; i++) {
    const off = (i * 8 - 4 + ((o.clock * 1.6) % 1) * 3) * u;
    c.beginPath();
    c.moveTo(off - 3.4 * u, -5.4 * u);
    c.lineTo(off + 2.6 * u, 0);
    c.lineTo(off - 3.4 * u, 5.4 * u);
    c.strokeStyle = rgba(cool, ga * (i ? 1 : 0.6));
    c.lineWidth = 2.4 * u;
    c.lineJoin = 'round';
    c.stroke();
  }
  c.restore();

  if (vn.state === 'upcoming') {
    target(c, x, y, 13 * u, GOLD, a, u);
    blit(c, glow(GOLD), x, y, 30 * u, a);
    approachRing(c, x, y, 13 * u, vn.approachProgress, GOLD, a, u);
  }
}

function drawPulse(c: Ctx, vn: VisibleNoteState, v: View, a: number, o: NoteDrawOptions): void {
  const { note } = vn;
  const { u } = v;
  const x = note.x * v.s + v.ox;
  const y = note.y * v.s + v.oy;
  const col = NOTE_COLOR.pulse;
  blit(c, glow(col), x, y, (note.accent ? 84 : 68) * u, a * (0.6 + 0.25 * o.beat));
  // glint pair along the bisector of the ricochet
  const bis = (note.entryHeadingRad + note.exitHeadingRad) / 2;
  c.beginPath();
  for (const d of [-1, 1]) {
    c.moveTo(x + Math.cos(bis) * 20 * u * d, y + Math.sin(bis) * 20 * u * d);
    c.lineTo(x + Math.cos(bis) * 29 * u * d, y + Math.sin(bis) * 29 * u * d);
  }
  c.strokeStyle = rgba('#ffffff', 0.7 * a);
  c.lineWidth = 1.6 * u;
  c.lineCap = 'round';
  c.stroke();
  blit(c, crystal(col), x, y, (note.accent ? 40 : 35) * u, a);
  if (o.rings > 0) approachRing(c, x, y, 18 * u, vn.approachProgress, col, a, u);
}

function drawFlick(c: Ctx, vn: VisibleNoteState, v: View, a: number, o: NoteDrawOptions): void {
  const { note } = vn;
  const { u } = v;
  const x = note.x * v.s + v.ox;
  const y = note.y * v.s + v.oy;
  const col = NOTE_COLOR.flick;
  blit(c, glow(col), x, y, 96 * u, a * 0.7);
  target(c, x, y, 25 * u, col, a, u);
  // electric rim
  c.setLineDash([5 * u, 7 * u]);
  c.lineDashOffset = -o.clock * 46 * u;
  c.beginPath();
  c.arc(x, y, 30 * u, 0, TAU);
  c.strokeStyle = rgba('#ffd3ec', 0.75 * a);
  c.lineWidth = 1.7 * u;
  c.stroke();
  c.setLineDash([]);
  c.save();
  c.translate(x, y);
  c.rotate(DIR_ANGLE[note.flickDir ?? 'up']);
  c.lineCap = 'round';
  c.lineJoin = 'round';
  const run = (o.clock * 1.9) % 1;
  for (let i = 0; i < 3; i++) {
    const off = (i - 1) * 11 * u + 1.5 * u;
    const lit = 0.45 + 0.55 * Math.max(0, 1 - Math.abs(((run * 3 - i + 3) % 3) - 0.5));
    c.beginPath();
    c.moveTo(off - 5 * u, -10 * u);
    c.lineTo(off + 5 * u, 0);
    c.lineTo(off - 5 * u, 10 * u);
    c.strokeStyle = rgba(col, a * lit * 0.5);
    c.lineWidth = 8 * u;
    c.stroke();
    c.strokeStyle = rgba('#ffffff', a * lit);
    c.lineWidth = 3.6 * u;
    c.stroke();
  }
  c.restore();
  if (o.rings > 0) approachRing(c, x, y, 25 * u, vn.approachProgress, col, a, u);
}

function drawBinary(c: Ctx, vn: VisibleNoteState, v: View, a: number, o: NoteDrawOptions): void {
  const { note } = vn;
  const { u } = v;
  const x = note.x * v.s + v.ox;
  const y = note.y * v.s + v.oy;
  const col = NOTE_COLOR.binary;
  const half = clamp(((note.binarySpan ?? 120) * v.s) / 2, 42 * u, 92 * u);
  const nx = Math.cos(note.entryHeadingRad + Math.PI / 2) * half;
  const ny = Math.sin(note.entryHeadingRad + Math.PI / 2) * half;
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(x - nx, y - ny);
  c.lineTo(x + nx, y + ny);
  c.strokeStyle = rgba(col, (0.24 + 0.14 * o.beat) * a);
  c.lineWidth = 15 * u;
  c.stroke();
  c.strokeStyle = rgba('#efe8ff', 0.9 * a);
  c.lineWidth = 2.2 * u;
  c.stroke();
  // light shuttles between the twins
  const f = 0.5 + 0.5 * Math.sin(o.clock * 6);
  blit(c, glow('#ffffff'), x + nx * (f * 2 - 1), y + ny * (f * 2 - 1), 22 * u, a);
  for (const d of [-1, 1]) {
    const sx = x + nx * d;
    const sy = y + ny * d;
    target(c, sx, sy, 17 * u, col, a, u);
    blit(c, glow(col), sx, sy, 70 * u, a * 0.8);
    blit(c, star(col), sx, sy, 42 * u, a, o.clock * 0.6 * d);
    if (o.rings > 0) approachRing(c, sx, sy, 17 * u, vn.approachProgress, col, a, u);
  }
}

function drawHint(c: Ctx, note: OrbitalNote, v: View, a: number): void {
  if (!note.hintLabel || a <= 0.02) return;
  const { u } = v;
  c.font = `700 ${Math.round(12.5 * u)}px ${FONT_JP}`;
  const w = c.measureText(note.hintLabel).width + 22 * u;
  const h = 25 * u;
  const x = note.x * v.s + v.ox;
  const y = note.y * v.s + v.oy;
  // sit on the outside of the orbit so the pill never covers the arc
  const road = Math.cos(note.exitHeadingRad) - Math.cos(note.entryHeadingRad);
  const out = note.orbit ? Math.sign(note.x - note.orbit.centerX) || 1 : road > 0 ? -1 : 1;
  const reach = note.kind === 'binary' ? 86 : note.kind === 'flick' ? 42 : 30;
  const px = clamp(x + out * (w / 2 + reach * u), w / 2 + 8, v.w - w / 2 - 8);
  const covers = Math.abs(px - x) < w / 2 + 18 * u;
  const py = y + (covers ? 42 * u : 0);
  c.beginPath();
  c.roundRect(px - w / 2, py - h / 2, w, h, h / 2);
  c.fillStyle = `rgba(10,14,40,${(0.78 * a).toFixed(3)})`;
  c.fill();
  c.strokeStyle = rgba(NOTE_COLOR[note.kind], 0.8 * a);
  c.lineWidth = 1.2 * u;
  c.stroke();
  c.fillStyle = rgba('#ffffff', a);
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(note.hintLabel, px, py + 0.5);
}

const DRAW = { tether: drawTether, pulse: drawPulse, flick: drawFlick, binary: drawBinary } as const;
/** Emphasis by queue position: the next note is always the brightest thing ahead. */
const QUEUE = [1, 0.8, 0.56, 0.4, 0.3];

export function drawNotes(c: Ctx, notes: readonly VisibleNoteState[], v: View, o: NoteDrawOptions): void {
  const active = notes.filter((n) => n.state === 'upcoming' || n.state === 'orbiting');
  for (let i = active.length - 1; i >= 0; i--) {
    const vn = active[i];
    const a = smooth(0, 0.2, vn.approachProgress) * (QUEUE[i] ?? 0.24);
    if (a <= 0.01) continue;
    DRAW[vn.note.kind](c, vn, v, a, o);
    if (o.hints && i < 2) drawHint(c, vn.note, v, a * (vn.state === 'orbiting' ? 1 - clamp01(vn.releaseProgress * 2) : 1));
  }
  for (const vn of notes) {
    if (vn.state !== 'missed') continue;
    const x = vn.note.x * v.s + v.ox;
    const y = vn.note.y * v.s + v.oy;
    const r = 9 * v.u;
    c.beginPath();
    c.moveTo(x - r, y - r);
    c.lineTo(x + r, y + r);
    c.moveTo(x + r, y - r);
    c.lineTo(x - r, y + r);
    c.strokeStyle = rgba(JUDGMENT_COLOR.miss, 0.45);
    c.lineWidth = 1.8 * v.u;
    c.stroke();
  }
}
