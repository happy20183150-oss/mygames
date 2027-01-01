import type { MotionFxMode, PathSegment, RenderSnapshot } from '../shared/types';
import { clamp, lerp } from './sprites';

/** World → screen mapping. `u` is the UI unit used for stroke widths and note sizes. */
export interface View {
  w: number;
  h: number;
  s: number;
  ox: number;
  oy: number;
  u: number;
}

export interface Point {
  x: number;
  y: number;
}

/** Exact position on a line/arc segment at progress `t` in 0..1. */
export function pointOnSegment(seg: PathSegment, t: number): Point {
  if (seg.type === 'line') return { x: lerp(seg.startX, seg.endX, t), y: lerp(seg.startY, seg.endY, t) };
  const a = seg.startAngleRad + seg.sweepRad * t;
  return { x: seg.centerX + seg.radius * Math.cos(a), y: seg.centerY + seg.radius * Math.sin(a) };
}

export function segmentProgress(seg: PathSegment, time: number): number {
  const d = seg.endTimeSec - seg.startTimeSec;
  return d > 1e-6 ? clamp((time - seg.startTimeSec) / d, 0, 1) : time >= seg.endTimeSec ? 1 : 0;
}

/** Position at `time` along the visible path, clamped to its ends; null when there is no path. */
export function samplePath(segments: readonly PathSegment[], time: number): Point | null {
  if (segments.length === 0) return null;
  for (const seg of segments) {
    if (time <= seg.endTimeSec) return pointOnSegment(seg, segmentProgress(seg, time));
  }
  return pointOnSegment(segments[segments.length - 1], 1);
}

const FX: Record<MotionFxMode, { punch: number; sway: number }> = {
  full: { punch: 1, sway: 1 },
  reduced: { punch: 0.4, sway: 0.25 },
  calm: { punch: 0, sway: 0 },
};

const PAST_SEC = 0.5;

/**
 * Follows a moving average of the trajectory instead of the comet itself, so orbits read as the comet
 * swinging around a star rather than the whole sky swirling. The average is centred on "now", which
 * keeps the comet near its anchor height without the lag a plain spring would add.
 */
export class OrbitCamera {
  zoom = 1;
  roll = 0;
  private mode: MotionFxMode = 'full';
  private history: Array<{ t: number; x: number; y: number }> = [];
  private lastTime = Number.NaN;
  private tx = 0;
  private ty = 0;
  private vx = 0;
  private vy = 0;
  private ex = 0;
  private ey = 0;
  private scale = 0;
  private punchPos = 0;
  private punchVel = 0;
  private clock = 0;

  setMode(mode: MotionFxMode): void {
    this.mode = mode;
  }

  reset(): void {
    this.history = [];
    this.lastTime = Number.NaN;
    this.scale = 0;
    this.punchPos = 0;
    this.punchVel = 0;
  }

  punch(strength: number): void {
    this.punchVel += strength * FX[this.mode].punch * 0.62;
  }

  private past(t: number): Point {
    const h = this.history;
    for (let i = h.length - 1; i > 0; i--) {
      const a = h[i - 1];
      const b = h[i];
      if (t >= a.t) {
        const k = b.t > a.t ? clamp((t - a.t) / (b.t - a.t), 0, 1) : 1;
        return { x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k) };
      }
    }
    return h[0];
  }

  update(snap: RenderSnapshot, w: number, h: number, dt: number): View {
    const { comet, visibleSegments: segs, songTimeSec: now } = snap;
    const landscape = w > h;
    const base = Math.min(w / 390, h / 780);
    const u = clamp(base, 0.8, 1.3);
    this.clock += dt;

    const jumped = !(Math.abs(now - this.lastTime) < 0.6) || now < this.lastTime - 0.02;
    if (jumped) this.reset();
    const step = jumped ? 0 : Math.max(0, now - this.lastTime);
    this.lastTime = now;
    if (step > 0 || jumped) this.history.push({ t: now, x: comet.x, y: comet.y });
    while (this.history.length > 2 && this.history[1].t < now - PAST_SEC) this.history.shift();

    const ahead = (t: number): Point => samplePath(segs, now + t) ?? comet;
    // before any history exists, mirror the future through the comet so the average stays centred
    const at = (t: number): Point => {
      if (t > 0) return ahead(t);
      if (now + t >= this.history[0].t) return this.past(now + t);
      const f = ahead(-t);
      return { x: 2 * comet.x - f.x, y: 2 * comet.y - f.y };
    };

    let fx = 0;
    let fy = 0;
    let minY = comet.y;
    let minX = comet.x;
    let maxX = comet.x;
    const N = 12;
    for (let i = 0; i <= N; i++) {
      const px = at(lerp(-0.25, 1.05, i / N));
      fx += px.x / (N + 1);
      fy += at(lerp(-PAST_SEC, PAST_SEC, i / N)).y / (N + 1);
      minY = Math.min(minY, px.y);
      minX = Math.min(minX, px.x);
      maxX = Math.max(maxX, px.x);
    }

    // exponential error absorbs target jumps (path window edges, slips) without lagging real motion
    if (jumped) {
      this.vx = 0;
      this.vy = 0;
      this.ex = 0;
      this.ey = 0;
    } else if (step > 0) {
      const dx = fx - this.tx - this.vx * step;
      const dy = fy - this.ty - this.vy * step;
      const lim = 1.5 + 900 * step * step * 10;
      if (Math.abs(dx) > lim) this.ex -= dx - Math.sign(dx) * lim;
      if (Math.abs(dy) > lim) this.ey -= dy - Math.sign(dy) * lim;
      const k = 1 - Math.exp(-step * 12);
      this.vx += (clamp((fx - this.tx) / step, -900, 900) - this.vx) * k;
      this.vy += (clamp((fy - this.ty) / step, -900, 900) - this.vy) * k;
    }
    this.tx = fx;
    this.ty = fy;
    const decay = Math.exp(-dt * 5);
    this.ex *= decay;
    this.ey *= decay;

    const wantX = (w * 0.86) / (maxX - minX + 110);
    const wantY = (h * 0.5) / Math.max(60, comet.y - minY);
    const target = clamp(Math.min(wantX, wantY), base * 0.74, base * (landscape ? 1.15 : 1.12));
    if (this.scale <= 0) this.scale = target;
    this.scale += (target - this.scale) * (1 - Math.exp(-dt * 0.9));
    const s = this.scale;

    let ox = w / 2 - (fx + this.ex) * s;
    let oy = h * (landscape ? 0.6 : 0.62) - (fy + this.ey) * s;
    const sx = comet.x * s + ox;
    const sy = comet.y * s + oy;
    ox += clamp(sx, w * 0.13, w * 0.87) - sx;
    oy += clamp(sy, h * 0.4, h * 0.76) - sy;

    // hit punch: stiff, well-damped zoom spring
    const sub = Math.min(dt, 0.033) / 2;
    for (let i = 0; i < 2; i++) {
      this.punchVel += (-this.punchPos * 420 - this.punchVel * 26) * sub;
      this.punchPos += this.punchVel * sub;
    }
    const fxm = FX[this.mode];
    this.zoom = 1 + clamp(this.punchPos, -0.03, 0.05);
    this.roll = fxm.sway * (0.006 * Math.sin(this.clock * 0.5) + clamp(this.vx * 0.000035, -0.012, 0.012));
    return { w, h, s, ox, oy, u };
  }
}
