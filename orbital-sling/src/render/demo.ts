import type { ArcPathSegment, CometState, ConstellationNode, PathSegment, VisibleNoteState } from '../shared/types';
import { pointOnSegment, segmentProgress, type Point } from './camera';
import { TAU } from './sprites';

/** x/y as viewport fractions, r as a fraction of the short side, dir +1 = clockwise on screen. */
type Star = readonly [x: number, y: number, r: number, dir: 1 | -1];

// The title text sits at the top in portrait and on the left in landscape, so the hero orbit avoids both.
const PORTRAIT: readonly Star[] = [
  [0.49, 0.515, 0.245, 1], [0.85, 0.655, 0.09, -1], [0.55, 0.705, 0.06, 1], [0.15, 0.66, 0.1, -1], [0.13, 0.415, 0.08, 1], [0.84, 0.385, 0.095, 1],
];
const LANDSCAPE: readonly Star[] = [
  [0.745, 0.48, 0.25, 1], [0.925, 0.8, 0.095, -1], [0.75, 0.885, 0.06, 1], [0.575, 0.78, 0.1, -1], [0.58, 0.2, 0.08, 1], [0.925, 0.19, 0.11, 1],
];

const mod = (x: number, m: number): number => ((x % m) + m) % m;

export interface DemoFrame {
  now: number;
  segments: PathSegment[];
  notes: VisibleNoteState[];
  trail: ConstellationNode[];
  comet: CometState;
  hero: Point & { r: number };
  /** set on the frame a tether lets go */
  released: { at: Point; star: Point; heading: number } | null;
}

/**
 * Self-playing comet for menus. Stars are joined by the exact common tangents of their orbits (a belt
 * around pulleys), so the loop is line/arc, tangent-continuous, and drawn by the same code as gameplay.
 */
export class DemoScene {
  private clock = 0;
  private lap = 0;
  private lastArc = -1;

  frame(w: number, h: number, dt: number): DemoFrame {
    this.clock += dt;
    const short = Math.min(w, h);
    const layout = w > h ? LANDSCAPE : PORTRAIT;
    const stars = layout.map(([x, y, r, dir], i) => ({
      x: x * w + Math.sin(this.clock * 0.21 + i * 1.7) * short * 0.012,
      y: y * h + Math.cos(this.clock * 0.17 + i * 2.3) * short * 0.012,
      r: r * short,
      dir,
    }));
    const n = stars.length;
    const headings = stars.map((a, i) => {
      const b = stars[(i + 1) % n];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const k = (b.dir * b.r - a.dir * a.r) / Math.max(1, Math.hypot(dx, dy));
      return Math.atan2(dy, dx) - Math.asin(Math.max(-1, Math.min(1, k)));
    });

    // one lap in path length first, then mapped to time at constant speed
    const speed = short * 0.42;
    const pieces: PathSegment[] = [];
    let t = 0;
    for (let i = 0; i < n; i++) {
      const s = stars[i];
      const inH = headings[(i + n - 1) % n];
      const outH = headings[i];
      const start = inH - (s.dir * Math.PI) / 2;
      const sweep = s.dir * mod(s.dir * (outH - inH), TAU);
      const arc: ArcPathSegment = {
        type: 'arc', startTimeSec: t, endTimeSec: t + (Math.abs(sweep) * s.r) / speed,
        centerX: s.x, centerY: s.y, radius: s.r, startAngleRad: start, sweepRad: sweep, noteId: i,
      };
      const from = pointOnSegment(arc, 1);
      const next = stars[(i + 1) % n];
      const na = outH - (next.dir * Math.PI) / 2;
      const to = { x: next.x + next.r * Math.cos(na), y: next.y + next.r * Math.sin(na) };
      const lineEnd = arc.endTimeSec + Math.hypot(to.x - from.x, to.y - from.y) / speed;
      pieces.push(arc, {
        type: 'line', startTimeSec: arc.endTimeSec, endTimeSec: lineEnd,
        startX: from.x, startY: from.y, endX: to.x, endY: to.y, headingRad: outH,
      });
      t = lineEnd;
    }
    const lapSec = Math.max(0.01, t);
    // progress is stored in laps so drifting stars or a resize never teleport the comet
    this.lap = (this.lap + dt / lapSec) % 1;
    const now = this.lap * lapSec;

    let current = pieces.findIndex((s) => now < s.endTimeSec);
    if (current < 0) current = pieces.length - 1;
    const segments: PathSegment[] = [];
    for (let k = 0; k < pieces.length; k++) {
      const idx = (current + k) % pieces.length;
      const shift = idx < current ? lapSec : 0;
      const s = pieces[idx];
      segments.push({ ...s, startTimeSec: s.startTimeSec + shift, endTimeSec: s.endTimeSec + shift });
    }

    const seg = pieces[current];
    const p = segmentProgress(seg, now);
    const pos = pointOnSegment(seg, p);
    const onArc = seg.type === 'arc';
    const heading = onArc ? seg.startAngleRad + seg.sweepRad * p + (Math.sign(seg.sweepRad) * Math.PI) / 2 : seg.headingRad;
    const comet: CometState = {
      x: pos.x, y: pos.y, headingRad: heading, speed, isOrbiting: onArc,
      activeNoteId: onArc ? seg.noteId : null,
      activeStarX: onArc ? seg.centerX : null, activeStarY: onArc ? seg.centerY : null,
      orbitProgress: onArc ? p : 0, tension: onArc ? 0.35 + p * 0.65 : 0, slipFlash: 0,
    };

    const node = (arc: ArcPathSegment): ConstellationNode => {
      const a = pointOnSegment(arc, 0);
      const b = pointOnSegment(arc, 1);
      return { x: a.x, y: a.y, exitX: b.x, exitY: b.y, kind: 'tether', judgment: 'perfect', orbit: arc };
    };
    const arcs = pieces.filter((s): s is ArcPathSegment => s.type === 'arc');
    const notes = arcs.map((arc): VisibleNoteState => {
      const active = seg === arc;
      const g = node(arc);
      return {
        note: {
          id: arc.noteId, kind: 'tether', timeSec: arc.startTimeSec, endTimeSec: arc.endTimeSec, beat: 0,
          x: g.x, y: g.y, exitX: g.exitX, exitY: g.exitY,
          entryHeadingRad: 0, exitHeadingRad: headings[arc.noteId], orbit: arc, midiNote: 60, accent: false,
        },
        state: active ? 'orbiting' : 'upcoming', approachProgress: 1, releaseProgress: active ? p : 0, activeHold: active,
      };
    });
    // hero first so queue dimming favours it
    const trail: ConstellationNode[] = [];
    const arcNow = Math.floor(current / 2);
    for (let k = n - 1; k >= 1; k--) {
      const idx = arcNow - k + (onArc ? 0 : 1);
      trail.push(node(arcs[mod(idx, n)]));
    }

    let released: DemoFrame['released'] = null;
    if (onArc) {
      this.lastArc = seg.noteId;
    } else if (this.lastArc >= 0) {
      const s = stars[this.lastArc];
      const arc = arcs[this.lastArc];
      released = { at: pointOnSegment(arc, 1), star: { x: s.x, y: s.y }, heading };
      this.lastArc = -1;
    }
    return { now, segments, notes, trail, comet, hero: { x: stars[0].x, y: stars[0].y, r: stars[0].r }, released };
  }
}
