import type { FlickDirection, GameFeedbackEvent, JudgmentKind } from '../shared/types';
import type { Point, View } from './camera';
import {
  FONT_JP, GOLD, ICE, JUDGMENT_COLOR, NOTE_COLOR, TAU,
  blit, clamp, clamp01, glow, label, rgba, star,
} from './sprites';

export const DIR_ANGLE: Record<FlickDirection, number> = {
  up: -Math.PI / 2, down: Math.PI / 2, left: Math.PI, right: 0,
};

const POPUP: Record<JudgmentKind, { text: string; colors: string[]; px: number }> = {
  prism: { text: 'PRISM', colors: ['#fff3c9', '#ffd070', '#8df5ff'], px: 23 },
  perfect: { text: 'PERFECT', colors: ['#e6feff', '#4fe9ff'], px: 20 },
  great: { text: 'GREAT', colors: ['#efe6ff', '#a986ff'], px: 18 },
  good: { text: 'GOOD', colors: ['#e4ecf8', '#94aed4'], px: 17 },
  miss: { text: 'MISS', colors: ['#ffb3bf', '#ff5573'], px: 17 },
};

interface Particle {
  x: number; y: number; vx: number; vy: number;
  life: number; ttl: number; size: number; color: string; spin: number;
}
interface Ring { x: number; y: number; life: number; ttl: number; from: number; to: number; width: number; color: string }
interface Slash { x: number; y: number; angle: number; life: number }
interface Popup { x: number; y: number; life: number; judgment: JudgmentKind; tag: string; sub: string }
interface SnapString { ax: number; ay: number; bx: number; by: number; life: number; color: string }

const MAX_PARTICLES = 170;
const POPUP_TTL = 0.62;
const STRING_TTL = 0.5;

/** Every transient spawned by feedback events. Positions are world units, sizes are UI units. */
export class EffectSystem {
  intensity = 1;
  private readonly pool: Particle[] = [];
  private live = 0;
  private rings: Ring[] = [];
  private slashes: Slash[] = [];
  private popups: Popup[] = [];
  private strings: SnapString[] = [];

  clear(): void {
    this.live = 0;
    this.rings = [];
    this.slashes = [];
    this.popups = [];
    this.strings = [];
  }

  burst(x: number, y: number, count: number, color: string, speed: number, angle?: number, spread = 0.7): void {
    const n = Math.round(count * this.intensity);
    for (let i = 0; i < n; i++) {
      if (this.live >= MAX_PARTICLES) return;
      let p = this.pool[this.live];
      if (!p) {
        p = { x: 0, y: 0, vx: 0, vy: 0, life: 0, ttl: 1, size: 1, color, spin: 0 };
        this.pool[this.live] = p;
      }
      this.live++;
      const a = angle === undefined ? Math.random() * TAU : angle + (Math.random() - 0.5) * 2 * spread;
      const v = speed * (0.35 + Math.random() * 0.9);
      p.x = x;
      p.y = y;
      p.vx = Math.cos(a) * v;
      p.vy = Math.sin(a) * v;
      p.life = 0;
      p.ttl = 0.32 + Math.random() * 0.42;
      p.size = 5 + Math.random() * 9;
      p.color = color;
      p.spin = Math.random() * TAU;
    }
  }

  ring(x: number, y: number, from: number, to: number, color: string, ttl = 0.42, width = 3): void {
    this.rings.push({ x, y, life: 0, ttl, from, to, width, color });
    if (this.rings.length > 14) this.rings.shift();
  }

  snapString(anchor: Point, end: Point, color: string): void {
    this.strings.push({ ax: anchor.x, ay: anchor.y, bx: end.x, by: end.y, life: 0, color });
    if (this.strings.length > 4) this.strings.shift();
  }

  /** `heading` is the comet's current travel direction, `anchor` the star it was tethered to (if any). */
  spawn(ev: GameFeedbackEvent, heading: number, anchor: Point | null, quiet = false): void {
    const { x, y, judgment } = ev;
    const color = JUDGMENT_COLOR[judgment];
    const strong = judgment === 'prism' || judgment === 'perfect';
    if (ev.kind === 'overdrive_start') {
      this.ring(x, y, 16, 330, GOLD, 0.9, 6);
      this.ring(x, y, 10, 230, ICE, 0.7, 3);
      this.burst(x, y, 34, GOLD, 330);
      return;
    }
    if (ev.kind === 'miss' || judgment === 'miss') {
      this.ring(x, y, 20, 34, JUDGMENT_COLOR.miss, 0.3, 2);
      this.burst(x, y, 6, JUDGMENT_COLOR.miss, 80);
    } else if (ev.kind === 'tether_capture') {
      this.ring(x, y, 14, 46, color, 0.34);
      this.burst(x, y, 7, color, 130);
      if (anchor) this.ring(anchor.x, anchor.y, 46, 16, GOLD, 0.3, 2);
    } else if (ev.kind === 'tether_release') {
      this.ring(x, y, 12, 74, color, 0.44, 3.5);
      this.burst(x, y, strong ? 18 : 10, color, 340, heading, 0.42);
      this.burst(x, y, 7, ICE, 170);
      if (anchor) this.snapString(anchor, ev, GOLD);
    } else if (ev.kind === 'pulse') {
      this.ring(x, y, 12, 56, color, 0.36);
      this.burst(x, y, strong ? 12 : 7, NOTE_COLOR.pulse, 210);
    } else if (ev.kind === 'flick') {
      const a = DIR_ANGLE[ev.flickDir ?? 'up'];
      this.slashes.push({ x, y, angle: a, life: 0 });
      if (this.slashes.length > 4) this.slashes.shift();
      this.ring(x, y, 16, 60, color, 0.34);
      this.burst(x, y, 15, NOTE_COLOR.flick, 370, a, 0.3);
    } else {
      this.ring(x, y, 20, 150, color, 0.55, 5);
      this.ring(x, y, 10, 96, NOTE_COLOR.binary, 0.44, 3);
      this.burst(x, y, 22, NOTE_COLOR.binary, 290);
      this.burst(x, y, 9, GOLD, 200);
    }
    if (quiet) return;
    const showTiming = judgment !== 'miss' && judgment !== 'prism' && Math.abs(ev.deltaMs) >= 1;
    this.popups.push({
      x, y, life: 0, judgment,
      tag: showTiming ? (ev.deltaMs < 0 ? 'EARLY' : 'LATE') : '',
      sub: ev.subLabel ?? '',
    });
    if (this.popups.length > 4) this.popups.shift();
  }

  update(dt: number): void {
    const drag = Math.exp(-dt * 3.4);
    for (let i = 0; i < this.live; i++) {
      const p = this.pool[i];
      p.life += dt;
      if (p.life >= p.ttl) {
        this.live--;
        this.pool[i] = this.pool[this.live];
        this.pool[this.live] = p;
        i--;
        continue;
      }
      p.vx *= drag;
      p.vy *= drag;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    const age = <T extends { life: number }>(list: T[], ttl: (item: T) => number): T[] => {
      for (const item of list) item.life += dt;
      return list.some((i) => i.life >= ttl(i)) ? list.filter((i) => i.life < ttl(i)) : list;
    };
    this.rings = age(this.rings, (r) => r.ttl);
    this.slashes = age(this.slashes, () => 0.34);
    this.popups = age(this.popups, () => POPUP_TTL);
    this.strings = age(this.strings, () => STRING_TTL);
  }

  /** Additive layer under the comet. */
  drawGlow(c: CanvasRenderingContext2D, v: View): void {
    const { s, ox, oy, u } = v;
    for (const st of this.strings) {
      const k = st.life / STRING_TTL;
      const amp = 24 * u * Math.exp(-k * 4) * Math.sin(st.life * 62);
      drawString(c, st.ax * s + ox, st.ay * s + oy, st.bx * s + ox, st.by * s + oy, amp, 3, st.color, (1 - k) * 0.9, u);
    }
    for (const r of this.rings) {
      const k = r.life / r.ttl;
      const e = 1 - Math.pow(1 - k, 3);
      const x = r.x * s + ox;
      const y = r.y * s + oy;
      const rad = (r.from + (r.to - r.from) * e) * u;
      c.beginPath();
      c.arc(x, y, Math.max(0.5, rad), 0, TAU);
      c.strokeStyle = rgba(r.color, (1 - k) * 0.22);
      c.lineWidth = r.width * 3.4 * u * (1 - k * 0.6);
      c.stroke();
      c.strokeStyle = rgba(r.color, (1 - k) * 0.95);
      c.lineWidth = Math.max(0.6, r.width * u * (1 - k));
      c.stroke();
    }
    for (const sl of this.slashes) {
      const k = sl.life / 0.34;
      const e = 1 - Math.pow(1 - k, 4);
      const len = 118 * u * (0.4 + e);
      const wid = 9 * u * (1 - k);
      c.save();
      c.translate(sl.x * s + ox, sl.y * s + oy);
      c.rotate(sl.angle);
      // three offset blades split like light through a prism
      for (const [off, col] of [[-5, '#ff5fae'], [5, '#58e9ff'], [0, '#ffffff']] as const) {
        c.beginPath();
        c.moveTo(-len * 0.8 * (1 - e * 0.5), off * u * e);
        c.quadraticCurveTo(0, off * u * e - wid, len, off * u * e);
        c.quadraticCurveTo(0, off * u * e + wid, -len * 0.8 * (1 - e * 0.5), off * u * e);
        c.fillStyle = rgba(col, (1 - k) * (off === 0 ? 1 : 0.7));
        c.fill();
      }
      c.restore();
    }
    for (let i = 0; i < this.live; i++) {
      const p = this.pool[i];
      const k = p.life / p.ttl;
      blit(c, star(p.color), p.x * s + ox, p.y * s + oy, p.size * u * (1.5 - k), 1 - k * k, p.spin + k * 1.5);
    }
  }

  /** Judgment text, drawn last over the world. */
  drawPopups(c: CanvasRenderingContext2D, v: View): void {
    const { u } = v;
    const newest = this.popups.length - 1;
    this.popups.forEach((p, i) => {
      const k = p.life / POPUP_TTL;
      const spec = POPUP[p.judgment];
      const pop = k < 0.14 ? 0.72 + (k / 0.14) * 0.4 : 1.12 - clamp01((k - 0.14) / 0.12) * 0.12;
      // superseded popups clear out quickly so dense passages stay readable
      const alpha = clamp01((1 - k) * 3) * Math.pow(0.45, newest - i);
      const x = clamp(p.x * v.s + v.ox, 62 * u, v.w - 62 * u);
      const y = clamp(p.y * v.s + v.oy - (40 + 16 * (1 - Math.pow(1 - k, 3))) * u, 96 * u, v.h - 40);
      const img = label(spec.text, spec.px, spec.colors);
      blit(c, img, x, y, (img.width / 2) * u * pop, alpha);
      const small = p.sub || p.tag;
      if (small) {
        const col = p.sub ? '#ffc7d2' : p.tag === 'EARLY' ? '#8fdcff' : '#ffc48a';
        const t = label(small, 10, [col], FONT_JP);
        blit(c, t, x, y + 16 * u, (t.width / 2) * u, alpha * 0.95);
      }
    });
  }
}

/** A plucked line between two screen points: `nodes` half-waves, amplitude pinned to zero at both ends. */
export function drawString(
  c: CanvasRenderingContext2D, ax: number, ay: number, bx: number, by: number,
  amp: number, nodes: number, color: string, alpha: number, u: number,
): void {
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy);
  if (len < 1 || alpha <= 0.01) return;
  const nx = -dy / len;
  const ny = dx / len;
  const steps = 22;
  c.beginPath();
  c.moveTo(ax, ay);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const o = Math.sin(t * Math.PI * nodes) * Math.sin(t * Math.PI) * amp;
    c.lineTo(ax + dx * t + nx * o, ay + dy * t + ny * o);
  }
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.strokeStyle = rgba(color, alpha * 0.16);
  c.lineWidth = 11 * u;
  c.stroke();
  c.strokeStyle = rgba(color, alpha * 0.5);
  c.lineWidth = 4 * u;
  c.stroke();
  c.strokeStyle = rgba('#ffffff', alpha * 0.95);
  c.lineWidth = 1.5 * u;
  c.stroke();
  blit(c, glow(color), ax, ay, 26 * u, alpha * 0.8);
}
