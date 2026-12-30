import { ALL_CHANNELS, JUDGMENT_META } from '../shared/constants';
import type { IStageRenderer } from '../shared/contracts';
import { TEST_IDS } from '../shared/testids';
import type {
  AudioReactiveFrame, CameraFxMode, GameFeedbackEvent, RenderNoteState, RenderSnapshot, TrackPalette,
} from '../shared/types';
import {
  CHANNEL_COLOR, CHANNEL_X, HIGHWAY_HALF, HIGHWAY_LENGTH, LANE_WIDTH, NOTE_COLOR, RAIL_X, RAIL_Y,
  clamp, damp, readStageFocus,
} from './layout';

const CAM_Y = 5.15;
const CAM_Z = 7.4;
const PITCH = 0.285;
const SIN = Math.sin(PITCH);
const COS = Math.cos(PITCH);

interface Spark { x: number; y: number; vx: number; vy: number; life: number; max: number; color: string }
interface Ring { x: number; y: number; r: number; life: number; max: number; color: string }

type RGB = [number, number, number];
const parse = (hex: string): RGB => {
  const v = Number.parseInt(hex.replace('#', '').slice(0, 6), 16);
  return Number.isFinite(v) ? [(v >> 16) & 255, (v >> 8) & 255, v & 255] : [255, 255, 255];
};
const css = (c: RGB, a = 1): string => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;

/** Neon perspective stage for browsers without WebGL. Same camera and layout as the 3D version. */
export class CanvasFallbackRenderer implements IStageRenderer {
  private readonly canvas = document.createElement('canvas');
  private readonly g: CanvasRenderingContext2D | null;
  private container: HTMLElement | null = null;
  private observer: ResizeObserver | null = null;
  private w = 1;
  private h = 1;
  private f = 1;
  private cx = 0;
  private cy = 0;
  private fx: CameraFxMode = 'full';
  private time = 0;
  private stage = 0;
  private focus = 0.6;
  private flash = 0;
  private roll = 0;
  private rails = 0;
  private readonly pal: Record<keyof TrackPalette, RGB> = {
    primary: [38, 247, 255], secondary: [255, 63, 180], accent: [255, 209, 102], bgDeep: [4, 7, 24], fogColor: [10, 15, 46],
  };
  private readonly stars = Array.from({ length: 190 }, () => ({
    a: Math.random() * Math.PI * 2, r: 8 + Math.random() * 18, z: Math.random(), s: 0.5 + Math.random(),
  }));
  private sparks: Spark[] = [];
  private rings: Ring[] = [];
  private readonly seen = new WeakSet<GameFeedbackEvent>();

  constructor() {
    this.g = this.canvas.getContext('2d', { alpha: false });
    this.canvas.setAttribute('data-testid', TEST_IDS.gameCanvas);
    this.canvas.setAttribute('aria-hidden', 'true');
    Object.assign(this.canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', display: 'block' });
  }

  mount(container: HTMLElement): void {
    if (this.container === container) return;
    this.observer?.disconnect();
    this.container = container;
    container.appendChild(this.canvas);
    this.observer = new ResizeObserver(() => this.resize(container.clientWidth, container.clientHeight));
    this.observer.observe(container);
    this.resize(container.clientWidth, container.clientHeight);
  }

  resize(width: number, height: number): void {
    this.w = Math.max(1, Math.floor(width));
    this.h = Math.max(1, Math.floor(height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = Math.round(this.w * dpr);
    const ch = Math.round(this.h * dpr);
    if (this.canvas.width !== cw) this.canvas.width = cw;
    if (this.canvas.height !== ch) this.canvas.height = ch;
    this.f = Math.min(this.h / 2 / Math.tan((29 * Math.PI) / 180), (this.w / 2) * 1.25);
    this.cx = this.w / 2;
    this.cy = this.h / 2;
  }

  setCameraFx(mode: CameraFxMode): void {
    this.fx = mode;
  }

  getRendererBackend(): 'webgl' | 'canvas2d' {
    return 'canvas2d';
  }

  dispose(): void {
    this.observer?.disconnect();
    this.observer = null;
    this.canvas.remove();
    this.container = null;
  }

  /** World → screen; returns [x, y, pixels per unit]. */
  private project(x: number, y: number, z: number): [number, number, number] {
    const dy = y - CAM_Y;
    const dz = CAM_Z - z;
    const depth = Math.max(0.35, dz * COS - dy * SIN);
    const up = dy * COS + dz * SIN;
    const k = this.f / depth;
    return [this.cx + x * k, this.cy - up * k, k];
  }

  private quad(x0: number, x1: number, y: number, z0: number, z1: number, y1 = y): void {
    const g = this.g!;
    const a = this.project(x0, y, z0);
    const b = this.project(x1, y1, z0);
    const c = this.project(x1, y1, z1);
    const d = this.project(x0, y, z1);
    g.beginPath();
    g.moveTo(a[0], a[1]);
    g.lineTo(b[0], b[1]);
    g.lineTo(c[0], c[1]);
    g.lineTo(d[0], d[1]);
    g.closePath();
  }

  render(snap: RenderSnapshot, audio: AudioReactiveFrame, dtSec: number): void {
    const g = this.g;
    if (!g) return;
    const dt = clamp(Number.isFinite(dtSec) ? dtSec : 0.016, 0, 0.1);
    const playing = snap.mode === 'playing' || snap.mode === 'paused';
    this.time += dt;
    this.stage += ((playing ? 1 : 0) - this.stage) * damp(3, dt);
    this.rails += ((playing && snap.usesRails ? 1 : 0) - this.rails) * damp(4, dt);
    this.flash *= 1 - damp(6.5, dt);
    this.focus += (readStageFocus(this.container) - this.focus) * damp(3.5, dt);
    for (const key of Object.keys(this.pal) as Array<keyof TrackPalette>) {
      const to = parse(snap.palette[key]);
      const k = damp(3.2, dt);
      for (let i = 0; i < 3; i++) this.pal[key][i] += (to[i] - this.pal[key][i]) * k;
    }
    if (snap.mode !== 'paused') for (const ev of snap.events) this.consume(ev);

    const beat = Math.pow(1 - (snap.beatPhase || 0), 2.6);
    const dpr = this.canvas.width / this.w;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const bg = g.createLinearGradient(0, 0, 0, this.h);
    bg.addColorStop(0, css(this.pal.bgDeep));
    bg.addColorStop(0.32, css(this.pal.fogColor));
    bg.addColorStop(1, css(this.pal.bgDeep));
    g.fillStyle = bg;
    g.fillRect(0, 0, this.w, this.h);

    const wantRoll = this.fx === 'static' ? 0 : clamp(snap.cameraTarget.rollRad - snap.cameraTarget.tiltRad * 0.7, -0.5, 0.5);
    this.roll += (wantRoll * this.stage - this.roll) * damp(9, dt);
    g.save();
    g.translate(this.cx, this.cy);
    g.rotate(-this.roll);
    g.translate(-this.cx, -this.cy);
    this.drawTunnel(snap, audio, beat);
    this.drawPillars(audio);
    this.drawHighway(snap, beat);
    if (playing) this.drawNotes(snap);
    this.drawFx(dt);
    g.restore();
    if (this.stage < 0.95) this.drawPrism(beat, 1 - this.stage);
    this.drawOverlay(snap);
  }

  private consume(ev: GameFeedbackEvent): void {
    if (this.seen.has(ev)) return;
    this.seen.add(ev);
    const ch = ev.channel ?? 'lane1';
    const rail = ch === 'railL' || ch === 'railR';
    const [x, y] = this.project(CHANNEL_X[ch], rail ? RAIL_Y : 0, 0);
    const color = ev.type === 'miss' ? JUDGMENT_META.miss.color : CHANNEL_COLOR[ch];
    const burst = (n: number, power: number, spread: number): void => {
      for (let i = 0; i < n && this.sparks.length < 320; i++) {
        const a = -Math.PI * Math.random();
        const v = power * (0.3 + Math.random());
        const max = 0.3 + Math.random() * 0.35;
        this.sparks.push({ x: x + (Math.random() - 0.5) * spread, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: max, max, color });
      }
    };
    if (ev.type === 'slam') {
      this.flash = 1;
      burst(60, 460, this.w * 0.42);
      this.rings.push({ x, y, r: this.w * 0.5, life: 0.6, max: 0.6, color: NOTE_COLOR.slam });
    } else if (ev.type === 'hit' && ch !== 'slam') {
      burst(12, 300, 50);
      this.rings.push({ x, y, r: 100, life: 0.32, max: 0.32, color });
    } else if (ev.type === 'overdriveStart') {
      this.flash = 0.7;
      this.rings.push({ x: this.cx, y: this.h * 0.4, r: this.w * 0.7, life: 0.9, max: 0.9, color: css(this.pal.accent) });
    } else if (ev.type === 'miss' || ev.type === 'holdTick') burst(4, 160, 40);
  }

  private drawTunnel(snap: RenderSnapshot, audio: AudioReactiveFrame, beat: number): void {
    const g = this.g!;
    const intensity = snap.sectionIntensity;
    const travel = this.time * (0.12 + 0.35 * intensity * this.stage);
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 9; i++) {
      const p = (i / 9 + travel) % 1;
      const z = -190 * (1 - p);
      const [x, y, k] = this.project(0, 3, z);
      g.beginPath();
      for (let s = 0; s <= 6; s++) {
        const a = (s / 6) * Math.PI * 2 + Math.PI / 6;
        const px = x + Math.cos(a) * 24 * k;
        const py = y + Math.sin(a) * 24 * k;
        if (s === 0) g.moveTo(px, py);
        else g.lineTo(px, py);
      }
      const col = i % 3 === 0 ? this.pal.secondary : this.pal.primary;
      g.strokeStyle = css(col, p * (0.16 + 0.24 * audio.energy + 0.16 * beat));
      g.lineWidth = 1 + p * 2;
      g.stroke();
    }
    for (const s of this.stars) {
      const p = (s.z + travel * s.s) % 1;
      const z = -170 * (1 - p);
      const [x0, y0] = this.project(Math.cos(s.a) * s.r, 3 + Math.sin(s.a) * s.r, z);
      const [x1, y1] = this.project(Math.cos(s.a) * s.r, 3 + Math.sin(s.a) * s.r, z - 2 - 7 * intensity * this.stage);
      g.strokeStyle = css([190, 225, 255], p * 0.65);
      g.lineWidth = 0.6 + p;
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(x1, y1);
      g.stroke();
    }
    const [hx, hy] = this.project(0, 7, -170);
    const glow = g.createRadialGradient(hx, hy, 0, hx, hy, this.h * 0.4);
    glow.addColorStop(0, css(this.pal.secondary, 0.26 + 0.2 * audio.bass));
    glow.addColorStop(1, css(this.pal.secondary, 0));
    g.fillStyle = glow;
    g.fillRect(0, 0, this.w, this.h);
    g.globalCompositeOperation = 'source-over';
  }

  private drawPillars(audio: AudioReactiveFrame): void {
    const g = this.g!;
    for (let row = 15; row >= 0; row--) {
      const z = -5 - row * 5;
      for (const side of [-1, 1]) {
        const v = clamp(audio.fftBins[row * 2 + (side < 0 ? 0 : 1)] || 0, 0, 1);
        const [x, y0, k] = this.project(side * 11.5, -3, z);
        const height = (1.1 + v * 9) * k;
        const width = 0.9 * k;
        const fade = 1 - row / 20;
        const grad = g.createLinearGradient(0, y0, 0, y0 - height);
        grad.addColorStop(0, css(this.pal.primary, 0.04 * fade));
        grad.addColorStop(1, css(this.pal.secondary, (0.25 + 0.5 * v) * fade));
        g.fillStyle = grad;
        g.fillRect(x - width / 2, y0 - height, width, height);
        g.fillStyle = css([235, 248, 255], (0.35 + 0.6 * v) * fade);
        g.fillRect(x - width / 2, y0 - height, width, Math.max(1, 0.12 * k));
      }
    }
  }

  private drawHighway(snap: RenderSnapshot, beat: number): void {
    const g = this.g!;
    const far = -HIGHWAY_LENGTH;
    this.quad(-HIGHWAY_HALF, HIGHWAY_HALF, 0, 4, far);
    const [, yFar] = this.project(0, 0, far);
    const body = g.createLinearGradient(0, yFar, 0, this.h);
    body.addColorStop(0, css(this.pal.fogColor, 0.75));
    body.addColorStop(0.35, 'rgba(3,5,14,0.93)');
    body.addColorStop(1, 'rgba(3,5,14,0.96)');
    g.fillStyle = body;
    g.fill();

    ALL_CHANNELS.forEach((ch) => {
      if (!ch.startsWith('lane')) return;
      const p = Math.max(snap.channelPressFlash[ch] ?? 0, snap.activeChannels[ch] ? 0.6 : 0) * this.stage;
      if (p < 0.02) return;
      const x = CHANNEL_X[ch];
      this.quad(x - LANE_WIDTH / 2, x + LANE_WIDTH / 2, 0, 0.6, -22);
      const [, a] = this.project(0, 0, 0.6);
      const [, b] = this.project(0, 0, -22);
      const grad = g.createLinearGradient(0, a, 0, b);
      grad.addColorStop(0, css(parse(CHANNEL_COLOR[ch]), 0.5 * p));
      grad.addColorStop(1, css(parse(CHANNEL_COLOR[ch]), 0));
      g.fillStyle = grad;
      g.fill();
    });

    const line = (x: number, y: number, color: string, width: number): void => {
      const [x0, y0] = this.project(x, y, 4);
      const [x1, y1] = this.project(x, y, far);
      g.strokeStyle = color;
      g.lineWidth = width;
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(x1, y1);
      g.stroke();
    };
    for (const x of [-LANE_WIDTH, 0, LANE_WIDTH]) line(x, 0, css([170, 205, 255], 0.2 + 0.1 * beat), 1);
    const spacing = 14;
    for (let i = 0; i < 5; i++) {
      const z = -(i + 1 - (snap.beatPhase || 0)) * spacing;
      if (z < far) break;
      const [x0, y0] = this.project(-HIGHWAY_HALF, 0, z);
      const [x1] = this.project(HIGHWAY_HALF, 0, z);
      g.strokeStyle = css(this.pal.primary, 0.22 * (1 + z / HIGHWAY_LENGTH));
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(x1, y0);
      g.stroke();
    }
    g.save();
    g.shadowBlur = 14;
    g.shadowColor = css(this.pal.primary);
    line(-HIGHWAY_HALF, 0, css(this.pal.primary, 0.95), 2.5);
    g.shadowColor = css(this.pal.secondary);
    line(HIGHWAY_HALF, 0, css(this.pal.secondary, 0.95), 2.5);
    if (this.rails > 0.02) {
      for (const [side, ch] of [[-1, 'railL'], [1, 'railR']] as const) {
        const col = parse(CHANNEL_COLOR[ch]);
        g.shadowColor = css(col);
        for (const o of [-0.6, 0.6]) line(RAIL_X * side + o, RAIL_Y, css(col, 0.75 * this.rails), 1.6);
        this.quad(RAIL_X * side - 0.6, RAIL_X * side + 0.6, RAIL_Y, 0.15, -0.15);
        g.fillStyle = css([255, 255, 255], 0.85 * this.rails);
        g.fill();
      }
    }
    if (this.stage > 0.05) {
      this.quad(-HIGHWAY_HALF, HIGHWAY_HALF, 0.01, 0.13, -0.13);
      g.shadowBlur = 18 + 14 * beat;
      g.shadowColor = css(this.pal.primary);
      g.fillStyle = css([235, 250, 255], this.stage);
      g.fill();
    }
    g.restore();
  }

  private drawNotes(snap: RenderSnapshot): void {
    const notes = snap.visibleNotes;
    // far to near so closer prisms overlap correctly
    for (let i = notes.length - 1; i >= 0; i--) this.drawNote(notes[i], notes);
  }

  private drawNote(n: RenderNoteState, notes: readonly RenderNoteState[]): void {
    if (n.state === 'hit') return;
    const g = this.g!;
    const L = HIGHWAY_LENGTH;
    const missed = n.state === 'missed';
    const holding = n.state === 'holding';
    const rail = n.kind === 'rail';
    const y = rail ? RAIL_Y : 0;
    const x = CHANNEL_X[n.channel];
    const z = ((holding ? 1 : n.headProgress) - 1) * L;
    if (z > 5) return;
    const hex = missed ? NOTE_COLOR.missed : CHANNEL_COLOR[n.channel];
    const col = parse(hex);
    const alpha = clamp(n.headProgress / 0.09, 0, 1) * (missed ? 0.5 : 1);
    const slam = n.kind === 'slam';
    const half = slam ? HIGHWAY_HALF : rail ? 0.6 : LANE_WIDTH * 0.45;

    if (n.kind === 'hold' || rail) {
      const zt = (clamp(n.tailProgress, 0, 1.1) - 1) * L;
      if (z - zt > 0.05) {
        this.quad(x - half * 0.72, x + half * 0.72, y, z, zt);
        g.fillStyle = css(col, (holding ? 0.62 : 0.36) * (missed ? 0.4 : 1));
        g.fill();
        g.strokeStyle = css(col, 0.9 * (missed ? 0.4 : 1));
        g.lineWidth = 1.4;
        g.stroke();
        this.quad(x - half * 0.1, x + half * 0.1, y, z, zt);
        g.fillStyle = css([255, 255, 255], missed ? 0.2 : 0.85);
        g.fill();
      }
    }
    if (n.chordGroup !== undefined && !slam && n.state === 'upcoming') {
      for (const m of notes) {
        if (m === n || m.chordGroup !== n.chordGroup || m.kind === 'slam' || CHANNEL_X[m.channel] <= x) continue;
        const a = this.project(x, y + 0.2, z);
        const b = this.project(CHANNEL_X[m.channel], (m.kind === 'rail' ? RAIL_Y : 0) + 0.2, z);
        g.strokeStyle = css([225, 240, 255], 0.55 * alpha);
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(a[0], a[1]);
        g.lineTo(b[0], b[1]);
        g.stroke();
      }
    }
    const d = holding ? 0.32 : 0.5;
    const top = 0.36;
    g.globalAlpha = alpha;
    // front face, then lit top with a white rim
    const a = this.project(x - half, y, z + d);
    const b = this.project(x + half, y, z + d);
    const c = this.project(x + half * 0.93, y + top, z + d * 0.75);
    const e = this.project(x - half * 0.93, y + top, z + d * 0.75);
    g.beginPath();
    g.moveTo(a[0], a[1]);
    g.lineTo(b[0], b[1]);
    g.lineTo(c[0], c[1]);
    g.lineTo(e[0], e[1]);
    g.closePath();
    g.fillStyle = css([col[0] * 0.5, col[1] * 0.5, col[2] * 0.5]);
    g.fill();
    this.quad(x - half * 0.93, x + half * 0.93, y + top, z + d * 0.75, z - d * 0.75);
    g.fillStyle = css(col);
    g.fill();
    g.strokeStyle = missed ? css(col) : '#ffffff';
    g.lineWidth = clamp(e[2] * 0.03, 0.8, 2.6);
    g.stroke();
    if (slam) {
      const s = this.project(0, y + 1.9, z);
      const f = this.project(0, y + top, z);
      const grad = g.createLinearGradient(0, f[1], 0, s[1]);
      grad.addColorStop(0, css(col, 0.42));
      grad.addColorStop(1, css(col, 0));
      g.fillStyle = grad;
      g.fillRect(f[0] - half * f[2], s[1], half * 2 * f[2], f[1] - s[1]);
    }
    g.globalAlpha = 1;
  }

  private drawFx(dt: number): void {
    const g = this.g!;
    g.globalCompositeOperation = 'lighter';
    let w = 0;
    for (const s of this.sparks) {
      s.life -= dt;
      if (s.life <= 0) continue;
      s.vy += 700 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      const k = s.life / s.max;
      g.globalAlpha = k;
      g.fillStyle = s.color;
      const r = 1.5 + 3 * k;
      g.fillRect(s.x - r / 2, s.y - r / 2, r, r);
      this.sparks[w++] = s;
    }
    this.sparks.length = w;
    w = 0;
    for (const r of this.rings) {
      r.life -= dt;
      if (r.life <= 0) continue;
      const k = 1 - r.life / r.max;
      g.globalAlpha = (1 - k) * 0.85;
      g.strokeStyle = r.color;
      g.lineWidth = 1 + 5 * (1 - k);
      const rad = r.r * (1 - Math.pow(1 - k, 3));
      g.beginPath();
      g.ellipse(r.x, r.y, rad, rad * 0.42, 0, 0, Math.PI * 2);
      g.stroke();
      this.rings[w++] = r;
    }
    this.rings.length = w;
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
  }

  private drawPrism(beat: number, alpha: number): void {
    const g = this.g!;
    const x = this.w * this.focus;
    const y = this.h * 0.47 + Math.sin(this.time * 0.8) * 6;
    const R = Math.min(this.h * 0.27, this.w * 0.2) * (1 + beat * 0.03);
    const eq: Array<[number, number, number]> = [];
    for (let i = 0; i < 4; i++) {
      const a = this.time * 0.42 + (i * Math.PI) / 2;
      eq.push([x + Math.cos(a) * R * 0.62, y + Math.sin(a) * R * 0.16, Math.sin(a)]);
    }
    g.save();
    g.globalAlpha = alpha;
    g.globalCompositeOperation = 'lighter';
    const halo = g.createRadialGradient(x, y, 0, x, y, R * 1.9);
    halo.addColorStop(0, css(this.pal.secondary, 0.4));
    halo.addColorStop(0.5, css(this.pal.primary, 0.12));
    halo.addColorStop(1, css(this.pal.primary, 0));
    g.fillStyle = halo;
    g.fillRect(x - R * 2, y - R * 2, R * 4, R * 4);
    for (let i = 0; i < 4; i++) {
      const a = eq[i];
      const b = eq[(i + 1) % 4];
      const front = (a[2] + b[2]) / 2;
      for (const dir of [-1, 1]) {
        g.beginPath();
        g.moveTo(x, y + dir * R);
        g.lineTo(a[0], a[1]);
        g.lineTo(b[0], b[1]);
        g.closePath();
        const grad = g.createLinearGradient(a[0], y + dir * R, b[0], b[1]);
        grad.addColorStop(0, css(dir < 0 ? this.pal.primary : this.pal.secondary, 0.16 + 0.14 * (front + 1)));
        grad.addColorStop(1, css(i % 2 ? this.pal.accent : this.pal.primary, 0.1));
        g.fillStyle = grad;
        g.fill();
        g.strokeStyle = css([225, 245, 255], 0.3 + 0.3 * (front + 1));
        g.lineWidth = 1.3;
        g.stroke();
      }
    }
    for (let i = 0; i < 2; i++) {
      g.strokeStyle = css(i ? this.pal.accent : this.pal.primary, 0.6);
      g.lineWidth = 1.4;
      g.beginPath();
      g.ellipse(x, y, R * (1.05 + i * 0.2), R * (0.24 + i * 0.06), Math.sin(this.time * 0.3 + i) * 0.2, 0, Math.PI * (i ? 1.6 : 2));
      g.stroke();
    }
    g.restore();
  }

  private drawOverlay(snap: RenderSnapshot): void {
    const g = this.g!;
    if (this.flash > 0.02 && this.fx !== 'static') {
      g.fillStyle = css(parse(NOTE_COLOR.slam), 0.1 * this.flash);
      g.fillRect(0, 0, this.w, this.h);
    }
    if (snap.overdriveActive) {
      const hue = (this.time * 90) % 360;
      g.save();
      g.shadowBlur = 34;
      g.shadowColor = `hsl(${hue} 100% 60%)`;
      g.strokeStyle = `hsl(${hue} 100% 72%)`;
      g.lineWidth = 3;
      g.strokeRect(1, 1, this.w - 2, this.h - 2);
      g.restore();
    }
    const v = g.createRadialGradient(this.cx, this.cy, this.h * 0.45, this.cx, this.cy, this.w * 0.68);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, 'rgba(0,0,0,0.5)');
    g.fillStyle = v;
    g.fillRect(0, 0, this.w, this.h);
  }
}
