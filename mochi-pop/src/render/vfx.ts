import {
  ARENA_FLOOR_Y,
  ARENA_HEIGHT,
  ARENA_LEFT,
  ARENA_RIGHT,
  ARENA_WIDTH,
  DANGER_LINE_Y,
  getCritterSpec,
  type GameEvent,
} from '../shared';
import {
  FONT_STACK,
  RAINBOW,
  TAU,
  circle,
  clamp,
  easeOutBack,
  easeOutCubic,
  ellipse,
  heartPath,
  pick,
  rainbowAt,
  rainbowLinear,
  rand,
  roundRectPath,
  sparklePath,
  starPath,
  type Ctx,
} from './draw-utils';

type ParticleShape = 'star' | 'heart' | 'droplet' | 'confetti' | 'sparkle' | 'puff';
type Emblem = 'heart' | 'sparkle' | 'star' | 'rainbow';

interface Particle {
  shape: ParticleShape;
  x: number;
  y: number;
  vx: number;
  vy: number;
  gravity: number;
  drag: number;
  size: number;
  rot: number;
  spin: number;
  color: string;
  age: number;
  life: number;
}

interface Ring {
  x: number;
  y: number;
  from: number;
  to: number;
  width: number;
  color: string;
  age: number;
  life: number;
}

interface FloatText {
  text: string;
  emblem?: Emblem;
  x: number;
  y: number;
  size: number;
  fill: string | 'rainbow';
  stroke: string;
  rise: number;
  age: number;
  life: number;
}

interface Banner {
  text: string;
  sub?: string;
  y: number;
  age: number;
  life: number;
}

export interface CameraOffset {
  x: number;
  y: number;
  rot: number;
  scale: number;
}

const MAX_PARTICLES = 420;

export function getMergeCallout(combo: number, isWildcard: boolean): string {
  if (isWildcard) return 'にじいろ進化!!✨';
  switch (combo) {
    case 1:
      return 'ぷにっ♡';
    case 2:
      return '2連鎖 ふわぁ✨';
    case 3:
      return '3連鎖 きゅんっ💖';
    case 4:
      return '4連鎖 もち爆発!!🌟';
    default:
      return `${combo}連鎖 超神コンボ!!🌈`;
  }
}

const EMBLEMS: Record<string, Emblem> = {
  '♡': 'heart',
  '💖': 'heart',
  '✨': 'sparkle',
  '🌟': 'star',
  '🌈': 'rainbow',
};

/**
 * Emoji look different on every OS and cannot take the sticker outline, so the trailing one
 * is swapped for a hand-drawn emblem.
 */
function splitEmblem(text: string): { text: string; emblem?: Emblem } {
  for (const [glyph, emblem] of Object.entries(EMBLEMS)) {
    if (text.endsWith(glyph)) return { text: text.slice(0, -glyph.length), emblem };
  }
  return { text };
}

export class VfxEngine {
  /** Set for prefers-reduced-motion: keeps the colour, drops the camera movement. */
  reducedMotion = false;

  private particles: Particle[] = [];
  private rings: Ring[] = [];
  private scores: FloatText[] = [];
  private callout: FloatText | null = null;
  private banner: Banner | null = null;
  private trauma = 0;
  private punch = 0;
  private wobble = 0;
  private shimmer = 0;
  private flash = 0;
  private flashLife = 1;
  private feverTick = 0;
  private stormLeft = 0;
  private stormTick = 0;
  private time = 0;

  reset(): void {
    this.particles = [];
    this.rings = [];
    this.scores = [];
    this.callout = null;
    this.banner = null;
    this.trauma = this.punch = this.wobble = this.shimmer = this.flash = 0;
    this.stormLeft = 0;
  }

  handleEvents(events: readonly GameEvent[]): void {
    for (const e of events) this.handle(e);
  }

  private handle(e: GameEvent): void {
    switch (e.type) {
      case 'drop':
        this.burst(e.x, e.y + 14, 4, ['puff'], ['#FFFFFF'], 26, 60, 0.4, -10);
        break;
      case 'bounce':
        if (e.intensity > 0.45) {
          this.burst(e.x, e.y, 2, ['puff'], [getCritterSpec(e.tier).bellyColor], 18, 50, 0.35, 20);
        }
        break;
      case 'merge':
        this.merge(e);
        break;
      case 'miracle_big_bang':
        this.bigBang(e.x, e.y, e.points, e.bonusStars);
        break;
      case 'fever_start':
        this.setBanner('FEVER!!', 'スコア2ばい♡ くっつきやすいよ', 1.7);
        this.flashNow(0.7);
        this.stormLeft = 1.1;
        this.trauma = Math.max(this.trauma, 0.45);
        for (let i = 0; i < 3; i++) this.ring(ARENA_WIDTH / 2, 260, 30, 260 + i * 50, 12, rainbowAt(i / 3), 0.9 + i * 0.15);
        break;
      case 'fever_end':
        this.setBanner(
          'FEVERボーナス',
          `${e.bonusPoints > 0 ? `+${e.bonusPoints.toLocaleString()}  ` : ''}★+${e.bonusStars}`,
          1.5,
        );
        this.stormLeft = 0.5;
        break;
      case 'skill_shake':
        this.wobble = 1;
        for (let i = 0; i < 18; i++) {
          this.spawn('puff', rand(ARENA_LEFT + 10, ARENA_RIGHT - 10), ARENA_FLOOR_Y - 4, rand(-40, 40), rand(-150, -40), pick(RAINBOW), rand(4, 9), 0.7, 60);
        }
        break;
      case 'skill_pop':
        this.burst(e.x, e.y, 24, ['sparkle', 'star', 'puff'], ['#FFE27A', '#FFFFFF', '#FFB9DA', '#BFE4FF'], 60, 210, 0.8, 90);
        this.ring(e.x, e.y, 8, getCritterSpec(e.tier).radius + 40, 9, '#FFF0A8', 0.45);
        this.score(`+${e.bonusStars}★`, e.x, e.y - 10, 22, '#FFB020', 1.1);
        break;
      case 'skill_rainbow_armed':
        this.burst(ARENA_WIDTH / 2, 44, 16, ['sparkle', 'star'], RAINBOW, 60, 190, 0.8, 60);
        break;
      default:
        break;
    }
  }

  private merge(e: Extract<GameEvent, { type: 'merge' }>): void {
    const spec = getCritterSpec(e.toTier);
    const from = getCritterSpec(e.fromTier);
    const heat = Math.min(6, e.combo);
    const n = Math.min(46, 9 + e.toTier * 2 + heat * 4);
    const palette = [from.bodyColor, spec.bodyColor, spec.accentColor, '#FFFFFF', '#FFE27A'];
    const shapes: ParticleShape[] = ['star', 'heart', 'droplet', 'sparkle'];
    if (e.combo >= 2 || e.isFever || e.isWildcard) shapes.push('confetti');
    const speed = 100 + spec.radius * 1.3 + heat * 14;
    this.burst(e.x, e.y, n, shapes, palette, speed * 0.35, speed, 0.75, 170, spec.radius * 0.45);
    if (e.combo >= 3 || e.isWildcard) {
      this.burst(e.x, e.y, 10, ['confetti', 'star'], RAINBOW, 120, speed * 1.4, 1.05, 220, spec.radius * 0.4);
    }
    this.ring(e.x, e.y, spec.radius * 0.7, spec.radius * 1.55 + heat * 6, 8 + heat, spec.accentColor, 0.42);
    if (e.combo >= 2) this.ring(e.x, e.y, spec.radius * 0.5, spec.radius * 2.1 + heat * 8, 6, rainbowAt(e.combo / 6), 0.58);

    this.score(`+${e.points.toLocaleString()}`, e.x, e.y + 6, clamp(15 + e.toTier + heat * 1.4, 16, 32), e.isFever ? 'rainbow' : '#FF5E99', 0.95);

    // A lone "ぷにっ♡" must not wipe out the big callout of a chain that only just ended.
    const showing = this.callout;
    const important = e.combo > 1 || e.isWildcard;
    if (!showing || important || showing.age > 0.7) {
      const parts = splitEmblem(getMergeCallout(e.combo, e.isWildcard));
      this.callout = {
        ...parts,
        x: e.x,
        y: Math.max(DANGER_LINE_Y + 22, e.y - spec.radius - 20),
        size: e.isWildcard ? 25 : [17, 21, 24, 27, 30][Math.min(4, e.combo - 1)] ?? 17,
        fill: e.combo >= 5 || e.isWildcard ? 'rainbow' : (['#FF7FA8', '#FF8A4C', '#FF4F8E', '#A05BE8'][e.combo - 1] ?? '#FF7FA8'),
        stroke: '#FFFFFF',
        rise: 26,
        age: 0,
        life: important ? 1.25 : 0.8,
      };
    }
    this.trauma = Math.max(this.trauma, clamp(0.08 + e.toTier * 0.035 + (heat - 1) * 0.09, 0, 0.6));
    this.punch = Math.max(this.punch, clamp(0.15 + e.toTier * 0.05 + (heat - 1) * 0.14, 0, 1));
    if (e.combo >= 2 || e.toTier >= 6) this.shimmer = Math.max(this.shimmer, clamp(0.14 + heat * 0.06, 0, 0.5));
  }

  private bigBang(x: number, y: number, points: number, stars: number): void {
    this.flashNow(1.5);
    this.setBanner('MIRACLE BIG BANG!!', `+${points.toLocaleString()}  ★+${stars}`, 2.8);
    this.trauma = 0.95;
    this.punch = 1;
    this.stormLeft = 2.2;
    for (let i = 0; i < 5; i++) this.ring(x, y, 20, 180 + i * 70, 18 - i * 2, RAINBOW[i] as string, 0.8 + i * 0.16);
    this.burst(x, y, 70, ['star', 'heart', 'confetti', 'sparkle'], RAINBOW, 140, 460, 1.5, 190, 30, 1.7);
  }

  /** Advance the simulation; `fever` keeps ambient sparkles drifting through the jar. */
  update(dt: number, fever: boolean): void {
    this.time += dt;
    for (const p of this.particles) {
      p.age += dt;
      p.vy += p.gravity * dt;
      const k = Math.exp(-p.drag * dt);
      p.vx *= k;
      p.vy *= k;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.spin * dt;
    }
    this.particles = this.particles.filter((p) => p.age < p.life);
    for (const r of this.rings) r.age += dt;
    this.rings = this.rings.filter((r) => r.age < r.life);
    for (const s of this.scores) s.age += dt;
    this.scores = this.scores.filter((s) => s.age < s.life);
    if (this.callout && (this.callout.age += dt) >= this.callout.life) this.callout = null;
    if (this.banner && (this.banner.age += dt) >= this.banner.life) this.banner = null;

    this.trauma = Math.max(0, this.trauma - dt * 1.9);
    this.punch = Math.max(0, this.punch - dt * 5.5);
    this.wobble = Math.max(0, this.wobble - dt * 1.35);
    this.shimmer = Math.max(0, this.shimmer - dt * 2.4);
    this.flash = Math.max(0, this.flash - dt);

    if (this.stormLeft > 0) {
      this.stormLeft -= dt;
      this.stormTick -= dt;
      while (this.stormTick <= 0) {
        this.stormTick += 0.014;
        this.spawn(pick(['heart', 'star', 'confetti', 'sparkle'] as const), rand(0, ARENA_WIDTH), -14, rand(-30, 30), rand(90, 210), pick(RAINBOW), rand(6, 13), 2.4, 50, 0.2);
      }
    }
    if (fever) {
      this.feverTick -= dt;
      if (this.feverTick <= 0) {
        this.feverTick = 0.09;
        this.spawn(pick(['sparkle', 'heart', 'star'] as const), rand(ARENA_LEFT + 6, ARENA_RIGHT - 6), ARENA_FLOOR_Y - 4, rand(-14, 14), rand(-130, -60), pick(RAINBOW), rand(3, 7), rand(1.8, 3), -8, 0.15);
      }
    }
  }

  getCamera(): CameraOffset {
    const s = this.reducedMotion ? 0 : this.trauma * this.trauma;
    const w = this.reducedMotion ? 0 : this.wobble;
    const t = this.time;
    // Low-frequency sines rather than noise: reads as jelly, not as an earthquake.
    return {
      x: Math.sin(t * 41) * s * 7 + Math.sin(t * 24) * w * 8,
      y: Math.sin(t * 47 + 1.3) * s * 5 - Math.abs(Math.sin(t * 17)) * w * 6,
      rot: Math.sin(t * 29) * s * 0.012 + Math.sin(t * 21) * w * 0.026,
      scale: 1 + (this.reducedMotion ? 0 : this.punch * this.punch * 0.016),
    };
  }

  /** Particles, rings and small texts; painted inside the camera transform. */
  drawWorld(ctx: Ctx): void {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const r of this.rings) {
      const k = r.age / r.life;
      ctx.globalAlpha = (1 - k) * 0.75;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = Math.max(0.5, r.width * (1 - k));
      circle(ctx, r.x, r.y, r.from + (r.to - r.from) * easeOutCubic(k));
      ctx.stroke();
    }
    for (const p of this.particles) drawParticle(ctx, p);
    ctx.globalAlpha = 1;
    for (const s of this.scores) this.drawText(ctx, s);
    if (this.callout) this.drawText(ctx, this.callout);
    ctx.restore();
  }

  /** Full-arena light and banners; painted outside the camera transform so text stays legible. */
  drawOverlay(ctx: Ctx): void {
    ctx.save();
    // Light fills the jar, not the canvas rectangle
    roundRectPath(ctx, 1, DANGER_LINE_Y - 32, ARENA_WIDTH - 2, ARENA_HEIGHT - DANGER_LINE_Y + 31, 28);
    ctx.clip();
    if (this.shimmer > 0) {
      const g = ctx.createLinearGradient(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
      const c = clamp(1 - this.shimmer * 1.8, 0.05, 0.9);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(c, `rgba(255,255,255,${this.shimmer * 0.75})`);
      g.addColorStop(Math.min(1, c + 0.1), 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, DANGER_LINE_Y - 26, ARENA_WIDTH, ARENA_HEIGHT);
    }
    if (this.flash > 0) {
      const k = this.flash / this.flashLife;
      ctx.globalAlpha = k * k * 0.72;
      ctx.fillStyle = rainbowLinear(ctx, 0, 0, ARENA_WIDTH, ARENA_HEIGHT, this.time * 0.6);
      ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
      ctx.globalAlpha = 1;
    }
    ctx.restore();
    if (this.banner) this.drawBanner(ctx, this.banner);
  }

  // --- spawning -----------------------------------------------------------

  private spawn(
    shape: ParticleShape,
    x: number,
    y: number,
    vx: number,
    vy: number,
    color: string,
    size: number,
    life: number,
    gravity: number,
    drag = 1.6,
  ): void {
    if (this.particles.length >= MAX_PARTICLES) this.particles.shift();
    this.particles.push({ shape, x, y, vx, vy, gravity, drag, size, color, life, age: 0, rot: rand(0, TAU), spin: rand(-5, 5) });
  }

  private burst(
    x: number,
    y: number,
    count: number,
    shapes: readonly ParticleShape[],
    colors: readonly string[],
    minSpeed: number,
    maxSpeed: number,
    life: number,
    gravity: number,
    startRadius = 0,
    sizeScale = 1,
  ): void {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * TAU + rand(-0.25, 0.25);
      const v = rand(minSpeed, maxSpeed);
      const shape = pick(shapes);
      const size = (shape === 'puff' ? rand(3, 7) : shape === 'confetti' ? rand(5, 8) : rand(4, 8.5)) * sizeScale;
      this.spawn(shape, x + Math.cos(a) * startRadius, y + Math.sin(a) * startRadius, Math.cos(a) * v, Math.sin(a) * v - 30, pick(colors), size, life * rand(0.7, 1.2), gravity);
    }
  }

  private ring(x: number, y: number, from: number, to: number, width: number, color: string, life: number): void {
    this.rings.push({ x, y, from, to, width, color, life, age: 0 });
  }

  private score(text: string, x: number, y: number, size: number, fill: string, life: number): void {
    if (this.scores.length > 6) this.scores.shift();
    this.scores.push({ text, x, y, size, fill, stroke: '#FFFFFF', rise: 40, life, age: 0 });
  }

  private setBanner(text: string, sub: string, life: number): void {
    // Nothing is allowed to interrupt a miracle.
    if (this.banner?.text.startsWith('MIRACLE') && this.banner.age < 1.6) return;
    this.banner = { text, sub, life, age: 0, y: 206 };
  }

  private flashNow(life: number): void {
    this.flash = this.flashLife = this.reducedMotion ? life * 0.4 : life;
  }

  // --- text ---------------------------------------------------------------

  private drawText(ctx: Ctx, f: FloatText): void {
    const k = f.age / f.life;
    const pop = easeOutBack(clamp(f.age / 0.24, 0, 1));
    const emblemW = f.emblem ? f.size * 1.05 : 0;
    ctx.save();
    ctx.font = `900 ${f.size}px ${FONT_STACK}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const textW = ctx.measureText(f.text).width;
    const total = textW + emblemW;
    const fit = Math.min(1, (ARENA_WIDTH - 24) / total);
    const half = (total * fit) / 2 + 6;
    ctx.globalAlpha = k > 0.72 ? 1 - (k - 0.72) / 0.28 : 1;
    ctx.translate(clamp(f.x, half, ARENA_WIDTH - half), f.y - easeOutCubic(k) * f.rise);
    ctx.scale(pop * fit, pop * fit);
    ctx.lineJoin = 'round';
    const x0 = -total / 2;
    ctx.strokeStyle = 'rgba(122,54,90,.28)';
    ctx.lineWidth = f.size * 0.36;
    ctx.strokeText(f.text, x0, 1.5);
    ctx.strokeStyle = f.stroke;
    ctx.lineWidth = f.size * 0.28;
    ctx.strokeText(f.text, x0, 0);
    ctx.fillStyle = f.fill === 'rainbow' ? deepRainbow(ctx, x0, x0 + textW, this.time) : f.fill;
    ctx.fillText(f.text, x0, 0);
    if (f.emblem) drawEmblem(ctx, f.emblem, x0 + textW + f.size * 0.62, -f.size * 0.04, f.size * 0.44);
    ctx.restore();
  }

  private drawBanner(ctx: Ctx, b: Banner): void {
    const inK = easeOutBack(clamp(b.age / 0.35, 0, 1));
    const out = clamp((b.life - b.age) / 0.3, 0, 1);
    ctx.save();
    ctx.globalAlpha = out;
    ctx.translate(ARENA_WIDTH / 2, b.y - (1 - out) * 16);
    ctx.scale(inK, inK);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    // Soft ribbon so the words hold up over a busy jar
    ctx.save();
    ctx.translate(0, 6);
    ctx.scale(1, 0.32);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 190);
    g.addColorStop(0, 'rgba(255,255,255,.94)');
    g.addColorStop(0.6, 'rgba(255,255,255,.82)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    circle(ctx, 0, 0, 190);
    ctx.fill();
    ctx.restore();
    ctx.font = `900 44px ${FONT_STACK}`;
    const fit = Math.min(1, 316 / ctx.measureText(b.text).width);
    ctx.save();
    ctx.scale(fit, fit);
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 13;
    ctx.strokeText(b.text, 0, -4);
    const w = ctx.measureText(b.text).width / 2;
    ctx.fillStyle = deepRainbow(ctx, -w, w, this.time);
    ctx.fillText(b.text, 0, -4);
    ctx.restore();
    if (b.sub) {
      ctx.font = `800 16px ${FONT_STACK}`;
      ctx.fillStyle = '#8A3F66';
      ctx.fillText(b.sub, 0, 30);
    }
    ctx.restore();
  }
}

/** Saturated enough to stay readable as text on white, unlike the pastel rainbow. */
function deepRainbow(ctx: Ctx, x0: number, x1: number, t: number): CanvasGradient {
  const stops = ['#FF4F8E', '#FF7A3D', '#E8A100', '#1FAE7A', '#2F8FE8', '#9A5BEA'];
  const g = ctx.createLinearGradient(x0, 0, x1, 0);
  const shift = Math.floor(t * 8) % stops.length;
  stops.forEach((_, i) => g.addColorStop(i / 5, stops[(i + shift) % stops.length] as string));
  return g;
}

function drawParticle(ctx: Ctx, p: Particle): void {
  const k = p.age / p.life;
  ctx.globalAlpha = k > 0.6 ? 1 - (k - 0.6) / 0.4 : 1;
  ctx.fillStyle = p.color;
  const s = p.size * (k < 0.12 ? k / 0.12 : 1 - k * 0.35);
  if (p.shape === 'puff') {
    circle(ctx, p.x, p.y, s * (1 + k * 0.6));
    ctx.globalAlpha *= 0.7;
    ctx.fill();
    return;
  }
  if (p.shape === 'sparkle') {
    sparklePath(ctx, p.x, p.y, s * (1 + 0.35 * Math.sin(p.age * 18)) * 1.35);
    ctx.fill();
    return;
  }
  ctx.save();
  ctx.translate(p.x, p.y);
  switch (p.shape) {
    case 'star':
      ctx.rotate(p.rot);
      starPath(ctx, 0, 0, s * 1.2);
      break;
    case 'heart':
      ctx.rotate(Math.sin(p.rot) * 0.5);
      heartPath(ctx, 0, 0, s);
      break;
    case 'droplet':
      ctx.rotate(Math.atan2(p.vy, p.vx));
      ellipse(ctx, 0, 0, s * 1.05, s * 0.68);
      break;
    case 'confetti':
      ctx.rotate(p.rot);
      ctx.scale(1, Math.cos(p.age * 11 + p.rot));
      ctx.beginPath();
      ctx.moveTo(-s, -s * 0.38);
      ctx.quadraticCurveTo(0, -s * 0.8, s, -s * 0.38);
      ctx.lineTo(s, s * 0.38);
      ctx.quadraticCurveTo(0, -s * 0.05, -s, s * 0.38);
      ctx.closePath();
      break;
  }
  ctx.fill();
  if (p.shape !== 'confetti') {
    ctx.strokeStyle = 'rgba(255,255,255,.8)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
  ctx.restore();
}

function drawEmblem(ctx: Ctx, e: Emblem, x: number, y: number, s: number): void {
  const paint = (fill: string): void => {
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = s * 0.5;
    ctx.stroke();
    ctx.fillStyle = fill;
    ctx.fill();
  };
  switch (e) {
    case 'heart':
      heartPath(ctx, x, y, s * 0.86);
      paint('#FF5E99');
      break;
    case 'sparkle':
      sparklePath(ctx, x, y, s * 1.15);
      paint('#FFC02E');
      break;
    case 'star':
      starPath(ctx, x, y, s * 1.15);
      paint('#FFC02E');
      break;
    case 'rainbow':
      ctx.lineCap = 'butt';
      ['#FF7FA8', '#FFB84D', '#6FD6A0', '#6FBEFF', '#B28CFF'].forEach((c, i) => {
        ctx.beginPath();
        ctx.arc(x, y + s * 0.55, s * (1.2 - i * 0.2), Math.PI, TAU);
        ctx.strokeStyle = c;
        ctx.lineWidth = s * 0.22;
        ctx.stroke();
      });
      break;
  }
}
