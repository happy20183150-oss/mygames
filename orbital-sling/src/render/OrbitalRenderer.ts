import type { IOrbitalRenderer } from '../shared/contracts';
import type { AudioReactiveFrame, CometState, MotionFxMode, RenderSnapshot, TrackPalette } from '../shared/types';
import { OrbitCamera, type Point, type View } from './camera';
import { DemoScene } from './demo';
import { EffectSystem, drawString } from './effects';
import { drawNotes, drawRails, drawTrail } from './notes';
import {
  DEEP_GOLD, GOLD, ICE, JUDGMENT_COLOR, TAU,
  astrolabe, blit, clamp, clamp01, glow, lerp, mix, mulberry, nebula, rgba, star, vignette,
} from './sprites';

const MAX_DPR = 2;
const TRAIL_SEC = 0.6;

interface SkyStar { x: number; y: number; z: number; size: number; phase: number }
interface TrailPoint { x: number; y: number; t: number }

export class OrbitalRenderer implements IOrbitalRenderer {
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private container: HTMLElement | null = null;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private fx: MotionFxMode = 'full';
  private readonly camera = new OrbitCamera();
  private readonly effects = new EffectSystem();
  private readonly demo = new DemoScene();
  private sky: SkyStar[] = [];
  private bg: { key: string; fill: CanvasGradient } | null = null;
  private clock = 0;
  private trailClock = 0;
  private trail: TrailPoint[] = [];
  private lastMode = '';
  private lastSong = 0;
  private lastEventId = -1;
  private overdrive = 0;
  private lastAnchor: Point | null = null;

  mount(container: HTMLElement): void {
    this.container = container;
    if (!this.canvas) {
      const canvas = document.createElement('canvas');
      canvas.setAttribute('aria-hidden', 'true');
      canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none;';
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d', { alpha: false });
    }
    if (this.canvas.parentElement !== container) container.appendChild(this.canvas);
    this.measure();
  }

  private measure(): void {
    if (!this.container) return;
    const { clientWidth, clientHeight } = this.container;
    if (clientWidth > 1 && clientHeight > 1) this.resize(clientWidth, clientHeight);
  }

  resize(width: number, height: number): void {
    if (!this.canvas || !(width > 1) || !(height > 1)) return;
    const dpr = clamp(window.devicePixelRatio || 1, 1, MAX_DPR);
    const pw = Math.round(width * dpr);
    const ph = Math.round(height * dpr);
    if (this.w === width && this.h === height && this.canvas.width === pw && this.canvas.height === ph) return;
    this.w = width;
    this.h = height;
    this.dpr = dpr;
    this.canvas.width = pw;
    this.canvas.height = ph;
    this.bg = null;
    const rnd = mulberry(20260);
    const count = Math.round(clamp((width * height) / 4200, 70, 210));
    this.sky = Array.from({ length: count }, () => {
      const z = Math.pow(rnd(), 2.2);
      return { x: rnd(), y: rnd(), z, size: 0.5 + z * 1.5, phase: rnd() * TAU };
    });
    this.camera.reset();
    this.trail = [];
  }

  setMotionFx(mode: MotionFxMode): void {
    this.fx = mode;
    this.camera.setMode(mode);
    this.effects.intensity = mode === 'full' ? 1 : mode === 'reduced' ? 0.55 : 0.25;
  }

  dispose(): void {
    this.canvas?.remove();
    this.canvas = null;
    this.ctx = null;
    this.container = null;
    this.effects.clear();
    this.trail = [];
    this.w = 0;
    this.h = 0;
  }

  render(snap: RenderSnapshot, audio: AudioReactiveFrame, dtSec: number): void {
    const c = this.ctx;
    if (!c) return;
    if (this.w === 0) this.measure();
    if (this.w === 0) return;
    const frozen = snap.mode === 'paused';
    const dt = frozen ? 0 : clamp(Number.isFinite(dtSec) ? dtSec : 0, 0, 0.05);
    this.clock += dt * (this.fx === 'calm' ? 0.6 : 1);

    const scene = snap.mode === 'paused' ? 'playing' : snap.mode;
    if (scene !== this.lastMode) {
      this.lastMode = scene;
      this.effects.clear();
      this.camera.reset();
      this.trail = [];
      this.lastEventId = -1;
    }
    if (snap.songTimeSec < this.lastSong - 0.5) {
      this.effects.clear();
      this.trail = [];
      this.lastEventId = -1;
    }
    this.lastSong = snap.songTimeSec;
    this.effects.update(dt);

    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';
    if (scene === 'playing') this.drawPlaying(c, snap, audio, dt);
    else this.drawBackdrop(c, snap, audio, dt, scene === 'result');
  }

  // ---------------------------------------------------------------- scenes

  private drawPlaying(c: CanvasRenderingContext2D, snap: RenderSnapshot, audio: AudioReactiveFrame, dt: number): void {
    const { w, h } = this;
    const { palette, comet } = snap;
    const view = this.camera.update(snap, w, h, dt);
    const { u } = view;
    this.overdrive += ((snap.overdriveActive ? 1 : 0) - this.overdrive) * (1 - Math.exp(-dt * 5));

    const anchor = comet.isOrbiting && comet.activeStarX !== null && comet.activeStarY !== null
      ? { x: comet.activeStarX, y: comet.activeStarY } : null;
    for (const ev of snap.events) {
      if (ev.id <= this.lastEventId) continue;
      this.lastEventId = ev.id;
      const note = snap.visibleNotes.find((n) => n.note.orbit && Math.hypot(n.note.exitX - ev.x, n.note.exitY - ev.y) < 1);
      const from = note?.note.orbit
        ? { x: note.note.orbit.centerX, y: note.note.orbit.centerY } : anchor ?? this.lastAnchor;
      this.effects.spawn(ev, ev.kind === 'tether_release' && note ? note.note.exitHeadingRad : comet.headingRad, from);
      this.camera.punch(
        ev.judgment === 'miss' ? 0 : ev.kind === 'binary' || ev.kind === 'overdrive_start' ? 1.5
          : ev.kind === 'tether_release' ? 1.05 : ev.kind === 'flick' ? 0.9 : 0.5,
      );
    }
    if (anchor) this.lastAnchor = anchor;

    this.drawSky(c, palette, audio, view.ox, view.oy, { x: w / 2, y: h * 0.44 }, Math.min(w * 1.25, h * 0.95), 0.6);

    c.save();
    c.translate(w / 2, h / 2);
    c.rotate(this.camera.roll);
    c.scale(this.camera.zoom, this.camera.zoom);
    c.translate(-w / 2, -h / 2);
    c.globalCompositeOperation = 'lighter';
    drawTrail(c, snap.constellationTrail, view, 0.42);
    drawRails(c, snap.visibleSegments, snap.songTimeSec, view, palette.primary, snap.songTimeSec, 1);
    c.globalCompositeOperation = 'source-over';
    drawNotes(c, snap.visibleNotes, view, { clock: this.clock, beat: audio.beatPulse, hints: snap.showActionHints, rings: 1 });
    c.globalCompositeOperation = 'lighter';
    if (anchor) {
      const holding = snap.visibleNotes.some((n) => n.state === 'orbiting' && n.activeHold);
      this.drawTether(c, comet, anchor, view, holding ? 1 : 0.22);
    }
    this.effects.drawGlow(c, view);
    this.drawComet(c, comet, view, palette, dt);
    c.globalCompositeOperation = 'source-over';
    this.effects.drawPopups(c, view);
    c.restore();

    this.drawTouches(c, snap, u);
    this.drawEdges(c, snap, audio);
  }

  private drawBackdrop(c: CanvasRenderingContext2D, snap: RenderSnapshot, audio: AudioReactiveFrame, dt: number, result: boolean): void {
    const { w, h } = this;
    const { palette } = snap;
    this.overdrive = 0;
    const u = clamp(Math.min(w / 390, h / 640), 0.8, 1.5);
    const view: View = { w, h, s: 1, ox: 0, oy: 0, u };
    const d = this.demo.frame(w, h, dt * (this.fx === 'calm' ? 0.5 : 1));
    const drift = this.clock * 5;
    const center = result ? { x: w / 2, y: h * 0.4 } : d.hero;
    this.drawSky(c, palette, audio, drift * 0.6, drift, center, result ? Math.min(w, h) * 1.1 : d.hero.r * 4.1, result ? 0.55 : 1);
    if (result) return;

    c.globalCompositeOperation = 'lighter';
    this.drawMesh(c, palette);
    drawTrail(c, d.trail, view, 0.8);
    drawRails(c, d.segments, d.now, view, palette.primary, this.clock * 0.5, 0.72);
    c.globalCompositeOperation = 'source-over';
    drawNotes(c, d.notes, view, { clock: this.clock, beat: audio.beatPulse, hints: false, rings: 0 });
    c.globalCompositeOperation = 'lighter';
    // the hero star is the focal point of the title and portal thumbnail
    const beat = 1 + audio.beatPulse * 0.08;
    blit(c, glow(DEEP_GOLD), d.hero.x, d.hero.y, d.hero.r * 2.4 * beat, 0.42);
    blit(c, star(GOLD), d.hero.x, d.hero.y, d.hero.r * 0.98 * beat, 0.95, Math.sin(this.clock * 0.3) * 0.12);
    blit(c, star('#ffffff'), d.hero.x, d.hero.y, d.hero.r * 0.4, 0.4, Math.PI / 4);
    if (d.released) {
      const { at, star: from, heading } = d.released;
      this.effects.snapString(from, at, GOLD);
      this.effects.ring(at.x, at.y, 8, 46, GOLD, 0.5, 2.5);
      this.effects.burst(at.x, at.y, 14, GOLD, 210, heading, 0.45);
    }
    if (d.comet.activeStarX !== null && d.comet.activeStarY !== null) {
      this.drawTether(c, d.comet, { x: d.comet.activeStarX, y: d.comet.activeStarY }, view, 0.85);
    }
    this.effects.drawGlow(c, view);
    this.drawComet(c, d.comet, view, palette, dt);
    c.globalCompositeOperation = 'source-over';
  }

  // ------------------------------------------------------------------- sky

  private drawSky(
    c: CanvasRenderingContext2D, palette: TrackPalette, audio: AudioReactiveFrame,
    px: number, py: number, center: Point, dialSize: number, dial: number,
  ): void {
    const { w, h, clock } = this;
    const key = palette.bgTop + palette.bgBottom;
    if (this.bg?.key !== key) {
      const g = c.createLinearGradient(0, 0, w * 0.18, h);
      g.addColorStop(0, palette.bgTop);
      g.addColorStop(0.55, mix(palette.bgTop, palette.bgBottom, 0.6));
      g.addColorStop(1, palette.bgBottom);
      this.bg = { key, fill: g };
    }
    c.fillStyle = this.bg.fill;
    c.fillRect(0, 0, w, h);

    c.globalCompositeOperation = 'lighter';
    const big = Math.max(w, h);
    const lift = 0.7 + audio.energy * 0.35 + this.overdrive * 0.3;
    const wisps: ReadonlyArray<readonly [string, number, number, number, number]> = [
      [palette.nebula, 0.2, 0.22, 1.15, 0.5],
      [palette.secondary, 0.88, 0.5, 0.95, 0.26],
      [palette.primary, 0.3, 0.92, 1, 0.2],
    ];
    wisps.forEach(([color, fx, fy, size, a], i) => {
      const x = fx * w + Math.sin(clock * 0.05 + i * 2) * w * 0.05 + wrap(px * 0.012 * (i + 1), w * 0.3);
      const y = fy * h + Math.cos(clock * 0.04 + i) * h * 0.03 + wrap(py * 0.012 * (i + 1), h * 0.3);
      blit(c, nebula(color, i + 1, true), x, y, big * size, a * lift, clock * 0.008 * (i % 2 ? -1 : 1) + i);
    });

    for (const s of this.sky) {
      const depth = 0.03 + s.z * 0.2;
      const x = mod(s.x * (w + 40) + px * depth, w + 40) - 20;
      const y = mod(s.y * (h + 40) + py * depth, h + 40) - 20;
      const tw = 0.62 + 0.38 * Math.sin(clock * (0.7 + s.z * 1.6) + s.phase);
      const a = (0.25 + s.z * 0.65) * tw * (0.85 + audio.beatPulse * 0.3 * s.z);
      if (s.z > 0.72) {
        blit(c, star(s.phase > 4 ? GOLD : ICE), x, y, 9 + s.size * 5, a * 0.8);
      } else {
        c.globalAlpha = clamp01(a);
        c.fillStyle = '#dfe8ff';
        c.fillRect(x - s.size / 2, y - s.size / 2, s.size, s.size);
        c.globalAlpha = 1;
      }
    }

    const line = mix(palette.primary, '#ffffff', 0.25);
    const a = dial * (0.32 + audio.beatPulse * 0.09 + this.overdrive * 0.16);
    const size = dialSize * (1 + audio.bass * 0.012);
    blit(c, astrolabe(0, line, GOLD), center.x, center.y, size, a, clock * 0.02);
    blit(c, astrolabe(1, line, GOLD), center.x, center.y, size, a * 0.9, -clock * 0.035);
    blit(c, astrolabe(2, line, GOLD), center.x, center.y, size, a, clock * 0.06);
    c.globalCompositeOperation = 'source-over';
  }

  /** Distant constellation that slowly changes shape behind the demo orbit. */
  private drawMesh(c: CanvasRenderingContext2D, palette: TrackPalette): void {
    const { w, h, clock } = this;
    const n = 13;
    const at = (i: number): Point => ({
      x: w * (0.5 + 0.56 * Math.cos(i * 2.399 + clock * 0.017) * Math.sqrt((i + 0.6) / n)),
      y: h * (0.5 + 0.54 * Math.sin(i * 2.399 + clock * 0.021) * Math.sqrt((i + 0.6) / n)),
    });
    c.beginPath();
    for (let i = 0; i < n; i++) {
      const p = at(i);
      for (const j of [i + 3, i + 5]) {
        if (j >= n) continue;
        const q = at(j);
        c.moveTo(p.x, p.y);
        c.lineTo(q.x, q.y);
      }
    }
    c.strokeStyle = rgba(mix(palette.primary, '#ffffff', 0.4), 0.09);
    c.lineWidth = 1;
    c.stroke();
    for (let i = 0; i < n; i++) {
      const p = at(i);
      blit(c, star(i % 3 ? ICE : GOLD), p.x, p.y, 13 + (i % 4) * 4, 0.34 + 0.2 * Math.sin(clock * 0.9 + i));
    }
  }

  // ----------------------------------------------------------------- comet

  private drawTether(c: CanvasRenderingContext2D, comet: CometState, anchor: Point, v: View, strength: number): void {
    const tension = clamp01(comet.tension);
    const amp = (2.2 + 4.2 * (1 - tension)) * v.u * Math.sin(this.clock * (26 + tension * 30));
    drawString(
      c, anchor.x * v.s + v.ox, anchor.y * v.s + v.oy, comet.x * v.s + v.ox, comet.y * v.s + v.oy,
      amp, 3, mix(GOLD, ICE, tension * 0.6), strength * (0.6 + tension * 0.4), v.u,
    );
  }

  private drawComet(c: CanvasRenderingContext2D, comet: CometState, v: View, palette: TrackPalette, dt: number): void {
    const { u } = v;
    const od = this.overdrive;
    this.trailClock += dt;
    const last = this.trail[this.trail.length - 1];
    if (last && Math.hypot(comet.x - last.x, comet.y - last.y) * v.s > 260) this.trail = [];
    if (dt > 0) this.trail.push({ x: comet.x, y: comet.y, t: this.trailClock });
    while (this.trail.length > 0 && this.trail[0].t < this.trailClock - TRAIL_SEC) this.trail.shift();

    const lead = od > 0.5 ? GOLD : palette.primary;
    this.ribbon(c, v, 0, 18 * u, lead, 0.2);
    this.ribbon(c, v, 8 * u, 5.5 * u, od > 0.5 ? DEEP_GOLD : palette.secondary, 0.7);
    this.ribbon(c, v, -8 * u, 5.5 * u, palette.accent, 0.65);
    this.ribbon(c, v, 0, 5 * u, mix(lead, '#ffffff', 0.4), 0.6);

    const x = comet.x * v.s + v.ox;
    const y = comet.y * v.s + v.oy;
    const slip = clamp01(comet.slipFlash);
    const core = slip > 0.4 ? JUDGMENT_COLOR.miss : lead;
    const stretch = 1.12 + clamp(comet.speed / 900, 0, 0.5);
    if (od > 0.02) {
      blit(c, glow(GOLD), x, y, 128 * u, od * 0.6);
      for (let i = 0; i < 2; i++) {
        const a = this.clock * (i ? -3.1 : 2.4);
        c.beginPath();
        c.arc(x, y, (21 + i * 6) * u, a, a + 3.6);
        c.strokeStyle = rgba(i ? ICE : GOLD, od * 0.85);
        c.lineWidth = 1.8 * u;
        c.stroke();
      }
    }
    blit(c, glow(core), x, y, 84 * u, 0.85);
    blit(c, glow('#ffffff'), x, y, 32 * u, 1, comet.headingRad, stretch * 1.2);
    blit(c, star(mix(core, '#ffffff', 0.5)), x, y, 38 * u, 0.95, comet.headingRad + Math.PI / 2);
    c.beginPath();
    c.ellipse(x, y, 6.6 * u * stretch, 5.6 * u, comet.headingRad, 0, TAU);
    c.fillStyle = '#ffffff';
    c.fill();
  }

  /** One tapered polygon per ribbon: no overlapping segments, so no beading under additive blending. */
  private ribbon(c: CanvasRenderingContext2D, v: View, offset: number, width: number, color: string, alpha: number): void {
    const pts = this.trail;
    const n = pts.length;
    if (n < 3) return;
    const left: number[] = [];
    const right: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = pts[Math.max(0, i - 1)];
      const b = pts[Math.min(n - 1, i + 1)];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const k = clamp01(1 - (this.trailClock - pts[i].t) / TRAIL_SEC);
      const wave = offset * Math.sin(pts[i].t * 13 + Math.sign(offset)) * (1 - k * 0.65);
      const half = (width * k * k) / 2;
      const px = pts[i].x * v.s + v.ox;
      const py = pts[i].y * v.s + v.oy;
      left.push(px + (-dy / len) * (wave + half), py + (dx / len) * (wave + half));
      right.push(px + (-dy / len) * (wave - half), py + (dx / len) * (wave - half));
    }
    c.beginPath();
    c.moveTo(left[0], left[1]);
    for (let i = 2; i < left.length; i += 2) c.lineTo(left[i], left[i + 1]);
    for (let i = right.length - 2; i >= 0; i -= 2) c.lineTo(right[i], right[i + 1]);
    c.closePath();
    c.fillStyle = rgba(color, alpha);
    c.fill();
  }

  // --------------------------------------------------------------- overlays

  private drawTouches(c: CanvasRenderingContext2D, snap: RenderSnapshot, u: number): void {
    if (snap.activeTouches.length === 0) return;
    c.globalCompositeOperation = 'lighter';
    for (const t of snap.activeTouches) {
      const x = t.normX * this.w;
      const y = t.normY * this.h;
      const color = t.isHoldingTether ? GOLD : ICE;
      const grow = 1 - Math.exp(-t.ageSec * 14);
      const breathe = t.isHoldingTether ? 4 * Math.sin(this.clock * 9) : 0;
      blit(c, glow(color), x, y, 150 * u * grow, 0.3);
      c.beginPath();
      c.arc(x, y, (30 + 18 * grow + breathe) * u, 0, TAU);
      c.strokeStyle = rgba(color, t.isHoldingTether ? 0.75 : 0.5);
      c.lineWidth = 2 * u;
      c.stroke();
      const wave = clamp01(t.ageSec / 0.45);
      if (wave < 1) {
        c.beginPath();
        c.arc(x, y, lerp(34, 92, wave) * u, 0, TAU);
        c.strokeStyle = rgba(color, (1 - wave) * 0.5);
        c.stroke();
      }
    }
    c.globalCompositeOperation = 'source-over';
  }

  private drawEdges(c: CanvasRenderingContext2D, snap: RenderSnapshot, audio: AudioReactiveFrame): void {
    const cover = (color: string, a: number): void => {
      if (a <= 0.01) return;
      c.globalAlpha = clamp01(a);
      c.drawImage(vignette(color), 0, 0, this.w, this.h);
      c.globalAlpha = 1;
    };
    c.globalCompositeOperation = 'lighter';
    const flash = this.fx === 'calm' ? 0.35 : 1;
    cover(DEEP_GOLD, this.overdrive * (0.3 + audio.beatPulse * 0.22 * flash));
    cover(JUDGMENT_COLOR.miss, clamp01(snap.comet.slipFlash) * 0.32 * flash);
    if (!snap.isNoFail && snap.shield < 30) cover(JUDGMENT_COLOR.miss, (1 - snap.shield / 30) * (0.16 + audio.beatPulse * 0.12 * flash));
    c.globalCompositeOperation = 'source-over';
  }
}

function mod(x: number, m: number): number {
  return ((x % m) + m) % m;
}

/** Triangle wave in ±range: endless parallax without a seam. */
function wrap(x: number, range: number): number {
  const p = mod(x / (range * 4) + 0.25, 1);
  return (p < 0.5 ? p * 4 - 1 : 3 - p * 4) * range;
}
