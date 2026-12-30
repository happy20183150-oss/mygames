import type { ActId, CharacterId, GameEvent, GameSnapshot, StageId } from '../shared';
import { BOSS_BY_ID, CHARACTER_BY_ID, STAGE_BY_ID } from '../shared';
import { CONFETTI, FEVER_RAINBOW, INK_DEEP, lighten, rainbowAt, withAlpha } from './palette';
import {
  FONT_STACK, TAU, clamp, easeOutBack, easeOutCubic, ellipse, getSprite, heartPath, jellyGrad, makeCanvas, paint,
  rrect, scallopPath, stamp, starPath, twinklePath,
} from './draw';
import type { Ctx, Sprite } from './draw';
import { drawTitleBackdrop } from './titleBackdrop';

type Shape = 'star5' | 'star4' | 'heart' | 'ribbon' | 'puff' | 'note' | 'dot';

interface Particle {
  shape: Shape;
  x: number;
  y: number;
  vx: number;
  vy: number;
  gravity: number;
  drag: number;
  life: number;
  max: number;
  size: number;
  rot: number;
  vr: number;
  color: string;
}

interface Ring {
  x: number;
  y: number;
  from: number;
  to: number;
  life: number;
  max: number;
  width: number;
  color: string;
  rainbow: boolean;
}

type NumberStyle = 'hit' | 'crit' | 'boss' | 'hurt' | 'heal';

interface FloatText {
  text: string;
  number: NumberStyle | null;
  label: LabelStyle;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  scale: number;
}

type LabelStyle = 'gold' | 'pink' | 'rainbow' | 'white' | 'mint';

interface Banner {
  text: string;
  sub?: string;
  style: LabelStyle;
  size: number;
  life: number;
  max: number;
  priority: number;
  rays: boolean;
}

const MAX_PARTICLES = 340;
const MAX_TEXTS = 36;

const LABEL_FILL: Record<LabelStyle, string[]> = {
  gold: ['#fffbd0', '#ffe15c', '#ffab2e'],
  pink: ['#ffffff', '#ffb3d4', '#ff5f9d'],
  rainbow: [...FEVER_RAINBOW],
  white: ['#ffffff', '#ffffff', '#ffe1ee'],
  mint: ['#ffffff', '#a9f5cf', '#4fcf9b'],
};

const NUMBER_FILL: Record<NumberStyle, string[]> = {
  hit: ['#ffffff', '#ffffff', '#ffe6f0'],
  crit: ['#fffbd0', '#ffe15c', '#ff9f2e'],
  boss: ['#ffffff', '#fff1c9', '#ffcf7a'],
  hurt: ['#ffe3ea', '#ff86a4', '#f23d6d'],
  heal: ['#ffffff', '#baf7cf', '#58cf8c'],
};

const rand = (lo: number, hi: number): number => lo + Math.random() * (hi - lo);
const pick = <T,>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];

/** Pre-rendered candy lettering. Regenerated once the webfont arrives. */
class TypeFoundry {
  private cache = new Map<string, Sprite & { advance: number }>();

  constructor() {
    if (typeof document !== 'undefined' && 'fonts' in document) {
      document.fonts.addEventListener?.('loadingdone', () => this.cache.clear());
      // Ask for the heavy weight up front so the first hit already looks right.
      document.fonts.load(`900 40px ${FONT_STACK}`, '0123456789!パレードCRIT').catch(() => undefined);
    }
  }

  get(text: string, fill: string[], size: number, horizontal = false): Sprite & { advance: number } {
    const key = `${text}|${fill[1]}|${size}`;
    let s = this.cache.get(key);
    if (s) return s;
    if (this.cache.size > 260) this.cache.clear();
    const res = 2;
    const probe = this.probe();
    probe.font = `900 ${size}px ${FONT_STACK}`;
    const advance = probe.measureText(text).width;
    const pad = size * 0.34;
    const w = advance + pad * 2;
    const h = size * 1.5 + pad;
    const [canvas, c] = makeCanvas(w * res, h * res);
    c.scale(res, res);
    c.translate(w / 2, h / 2);
    c.font = `900 ${size}px ${FONT_STACK}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineJoin = 'round';
    c.strokeStyle = 'rgba(255,255,255,.95)';
    c.lineWidth = size * 0.36;
    c.strokeText(text, 0, 0);
    c.strokeStyle = INK_DEEP;
    c.lineWidth = size * 0.215;
    c.strokeText(text, 0, size * 0.035);
    const g = horizontal
      ? c.createLinearGradient(-advance / 2, 0, advance / 2, 0)
      : c.createLinearGradient(0, -size * 0.46, 0, size * 0.46);
    fill.forEach((f, i) => g.addColorStop(i / (fill.length - 1), f));
    c.fillStyle = g;
    c.fillText(text, 0, 0);
    s = { canvas, w, h, advance };
    this.cache.set(key, s);
    return s;
  }

  private probeCtx: Ctx | null = null;
  private probe(): Ctx {
    this.probeCtx ??= makeCanvas(4, 4)[1];
    return this.probeCtx;
  }
}

function particleSprite(shape: Shape, color: string): Sprite {
  return getSprite(`fx:${shape}:${color}`, 30, 30, (c) => {
    const line = withAlpha(INK_DEEP, 0.5);
    switch (shape) {
      case 'star5':
        starPath(c, 0, 0, 12, 5, 0.56);
        paint(c, jellyGrad(c, 0, 0, 12, '#ffffff', lighten(color, 0.2), color), 1.5, line);
        break;
      case 'star4':
        twinklePath(c, 0, 0, 13.4);
        c.shadowColor = color;
        c.shadowBlur = 8;
        c.fillStyle = lighten(color, 0.55);
        c.fill();
        break;
      case 'heart':
        heartPath(c, 0, 0, 10.4);
        paint(c, jellyGrad(c, 0, 0, 11, '#ffffff', lighten(color, 0.15), color), 1.5, line);
        break;
      case 'puff':
        scallopPath(c, 0, 0, 9, 8.6, 7, 2);
        c.fillStyle = jellyGrad(c, 0, 0, 13, '#ffffff', lighten(color, 0.65), lighten(color, 0.25));
        c.fill();
        break;
      case 'ribbon':
        c.beginPath();
        c.moveTo(-10, -3);
        c.bezierCurveTo(-4, -8, 3, 4, 10, -2);
        c.lineTo(10, 3);
        c.bezierCurveTo(3, 9, -4, -3, -10, 2);
        c.closePath();
        c.fillStyle = color;
        c.fill();
        break;
      case 'note':
        ellipse(c, -4.6, 7, 4.2, 3.2, -0.4);
        paint(c, color, 1.4, line);
        ellipse(c, 6, 5, 4.2, 3.2, -0.4);
        paint(c, color, 1.4, line);
        c.beginPath();
        c.moveTo(-1, 6);
        c.lineTo(-1, -9);
        c.lineTo(9.6, -11);
        c.lineTo(9.6, 4);
        c.lineWidth = 2.6;
        c.strokeStyle = color;
        c.stroke();
        break;
      case 'dot':
        ellipse(c, 0, 0, 8, 8);
        c.fillStyle = jellyGrad(c, 0, 0, 9, '#ffffff', lighten(color, 0.3), color);
        c.fill();
        break;
    }
  }, 2);
}

export class VfxManager {
  private particles: Particle[] = [];
  private rings: Ring[] = [];
  private texts: FloatText[] = [];
  private banners: Banner[] = [];
  private trail: Array<{ x: number; y: number; life: number }> = [];
  private type = new TypeFoundry();
  private time = 0;
  private feverGlow = 0;
  private lowHp = 0;
  private wasTitle = true;
  private ambient = 0;
  private showBanner = true;
  /** Extra zoom for impact beats, consumed by the renderer. */
  punch = 0;
  readonly reducedMotion: boolean;

  constructor() {
    this.reducedMotion =
      typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  reset(): void {
    this.particles.length = 0;
    this.rings.length = 0;
    this.texts.length = 0;
    this.banners.length = 0;
    this.trail.length = 0;
    this.punch = 0;
    this.feverGlow = 0;
  }

  // --- emitters -----------------------------------------------------------

  private emit(p: Partial<Particle> & Pick<Particle, 'shape' | 'x' | 'y' | 'color'>): void {
    if (this.particles.length >= MAX_PARTICLES) this.particles.splice(0, 12);
    const max = p.max ?? 0.7;
    this.particles.push({
      vx: 0, vy: 0, gravity: 0, drag: 2.4, size: 8, rot: rand(0, TAU), vr: rand(-5, 5), ...p, life: max, max,
    });
  }

  private burst(
    x: number, y: number, n: number, shapes: readonly Shape[], colors: readonly string[],
    speed: number, size: number, max = 0.75, gravity = 170,
  ): void {
    const count = this.reducedMotion ? Math.ceil(n / 2) : n;
    const offset = Math.random() * TAU;
    for (let i = 0; i < count; i++) {
      const a = offset + (i / count) * TAU + rand(-0.25, 0.25);
      const v = speed * rand(0.45, 1.15);
      this.emit({
        shape: shapes[i % shapes.length], color: pick(colors), x, y,
        vx: Math.cos(a) * v, vy: Math.sin(a) * v - speed * 0.18,
        size: size * rand(0.6, 1.25), max: max * rand(0.7, 1.2), gravity,
      });
    }
  }

  private ring(x: number, y: number, to: number, color: string, max = 0.45, width = 9, rainbow = false, from = 8): void {
    if (this.rings.length > 26) this.rings.shift();
    this.rings.push({ x, y, from, to, life: max, max, width, color, rainbow });
  }

  private float(t: Partial<FloatText> & Pick<FloatText, 'text' | 'x' | 'y'>): void {
    if (this.texts.length >= MAX_TEXTS) this.texts.shift();
    const max = t.max ?? 0.75;
    this.texts.push({ number: null, label: 'white', vx: 0, vy: -70, scale: 1, ...t, life: max, max });
  }

  private banner(b: Omit<Banner, 'life'>): void {
    const current = this.banners[0];
    // Minor banners yield to bigger moments instead of queueing up stale praise.
    if (current && b.priority > current.priority) this.banners = [{ ...b, life: b.max }];
    else if (!current || b.priority === current.priority) {
      this.banners = this.banners.slice(0, 2);
      this.banners.push({ ...b, life: b.max });
      if (current) current.life = Math.min(current.life, current.max * 0.35);
    } else if (b.priority >= 3) this.banners.push({ ...b, life: b.max });
  }

  // --- events ---------------------------------------------------------------

  ingestEvents(events: readonly GameEvent[], snap: Readonly<GameSnapshot>): void {
    let hits = 0;
    for (const e of events) {
      switch (e.type) {
        case 'hit': {
          hits++;
          if (e.damage <= 0) {
            this.float({ text: 'ガード', x: e.x, y: e.y - 26, scale: 0.42, max: 0.5 });
            this.burst(e.x, e.y, 3, ['dot'], ['#f5c98a', '#ffe7ba'], 90, 5, 0.4);
            break;
          }
          this.float({
            text: String(Math.round(e.damage)),
            number: e.crit ? 'crit' : e.isBoss ? 'boss' : 'hit',
            x: e.x + rand(-13, 13), y: e.y - (e.isBoss ? 48 : 22) + rand(-7, 7),
            vx: rand(-26, 26), vy: e.crit ? -118 : -88, scale: e.crit ? 0.84 : 0.54, max: e.crit ? 0.86 : 0.62,
          });
          if (e.crit) {
            this.burst(e.x, e.y, 5, ['star4', 'star5'], ['#ffe15c', '#ffffff', '#ffb84f'], 170, 8, 0.5);
            if (hits < 5) this.float({ text: 'CRIT!!', label: 'gold', x: e.x, y: e.y - (e.isBoss ? 84 : 56), scale: 0.4, max: 0.6, vy: -60 });
          } else if (hits < 10) {
            this.burst(e.x, e.y, 2, ['dot', 'star4'], ['#ffffff', '#ffb3d1'], 110, 5, 0.34);
          }
          break;
        }
        case 'ko': {
          const n = e.isElite ? 20 : 8;
          this.burst(e.x, e.y, n, ['puff', 'star5', 'heart', 'ribbon'], CONFETTI, e.isElite ? 250 : 165, e.isElite ? 11 : 8.4, 0.7);
          this.ring(e.x, e.y, e.isElite ? 92 : 40, e.isElite ? '#ffd451' : '#ffffff', 0.32, e.isElite ? 10 : 6, e.isElite);
          if (e.isElite || e.enemyKind === 'pinata_cake') {
            this.float({ text: `+${e.scoreGained}`, label: 'gold', x: e.x, y: e.y - 36, scale: 0.5, max: 1 });
            this.burst(e.x, e.y, 22, ['ribbon', 'star5'], CONFETTI, 300, 9, 1.2, 330);
          }
          break;
        }
        case 'parry': {
          this.float({ text: '✨PARRY!!', label: 'rainbow', x: e.x, y: e.y - 62, scale: 0.98, max: 1.05, vy: -48 });
          if (e.reflectedCount > 1) this.float({ text: `×${e.reflectedCount}`, label: 'gold', x: e.x + 62, y: e.y - 24, scale: 0.7, max: 1 });
          this.ring(e.x, e.y, 150, '#ffffff', 0.5, 16, true);
          this.ring(e.x, e.y, 88, '#ff7fb8', 0.36, 9);
          this.burst(e.x, e.y, 24, ['star4', 'star5', 'heart'], [...FEVER_RAINBOW, '#ffffff'], 330, 11, 0.85, 90);
          this.punch = Math.max(this.punch, 0.055);
          break;
        }
        case 'dash': {
          const c = CHARACTER_BY_ID[e.characterId];
          this.ring(e.x, e.y + 14, 52, c.accentColor, 0.34, 8);
          for (let i = 0; i < 9; i++) {
            const a = e.angle + Math.PI + rand(-0.6, 0.6);
            const v = rand(70, 210);
            this.emit({
              shape: i % 3 ? 'puff' : 'star4', color: i % 2 ? c.primaryColor : '#ffffff', x: e.x, y: e.y + 12,
              vx: Math.cos(a) * v, vy: Math.sin(a) * v, size: rand(7, 13), max: rand(0.35, 0.65), drag: 3.6,
            });
          }
          break;
        }
        case 'pickup': {
          const color = {
            xp_small: '#7fe0ff', xp_big: '#c79bff', coin: '#ffd451', heart: '#ff86ab', magnet_star: '#ffe066', chest: '#ffd451',
          }[e.kind];
          const small = e.kind === 'xp_small';
          this.burst(e.x, e.y, small ? 2 : 7, small ? ['star4'] : ['star4', 'star5'], [color, '#ffffff'], small ? 60 : 130, small ? 6 : 8, 0.42, 0);
          if (e.kind === 'heart') this.float({ text: `+${e.value}`, number: 'heal', x: e.x, y: e.y - 34, scale: 0.72, max: 0.95 });
          if (e.kind === 'coin') this.float({ text: `+${e.value}`, number: 'crit', x: e.x, y: e.y - 26, scale: 0.46, max: 0.6 });
          if (e.kind === 'magnet_star') {
            this.ring(e.x, e.y, 420, '#ffe066', 0.8, 14, true);
            this.float({ text: 'ぜんぶ吸引！', label: 'gold', x: e.x, y: e.y - 48, scale: 0.6, max: 1.1 });
          }
          if (e.kind === 'chest') this.ring(e.x, e.y, 120, '#ffd451', 0.5, 12, true);
          break;
        }
        case 'levelup': {
          const p = snap.player;
          this.float({ text: 'LEVEL UP!', label: 'mint', x: p.x, y: p.y - 60, scale: 0.72, max: 1.2, vy: -40 });
          for (let i = 0; i < 3; i++) this.ring(p.x, p.y, 74 + i * 42, i % 2 ? '#ffe15c' : '#8df0c3', 0.45 + i * 0.13, 8);
          this.burst(p.x, p.y, 20, ['star5', 'star4', 'heart'], ['#8df0c3', '#ffe15c', '#ffffff', '#ffb3d1'], 240, 10, 1, -60);
          break;
        }
        case 'evolution':
          this.banner({ text: '💖ミラクル進化!!', sub: e.name, style: 'rainbow', size: 46, max: 2.5, priority: 5, rays: true });
          this.ring(e.x, e.y, 320, '#ffffff', 0.95, 24, true);
          this.ring(e.x, e.y, 200, '#ff8ad8', 0.7, 14, true);
          this.burst(e.x, e.y, 46, ['heart', 'star5', 'ribbon', 'star4'], [...FEVER_RAINBOW, '#ffffff'], 420, 13, 1.5, 120);
          this.punch = 0.08;
          break;
        case 'fever_start': {
          const p = snap.player;
          this.banner({ text: 'FEVER PARADE!!', sub: '星ジェム全吸引＆スコア2倍！', style: 'rainbow', size: 44, max: 2, priority: 4, rays: true });
          this.ring(p.x, p.y, 460, '#ffffff', 1, 26, true);
          this.burst(p.x, p.y, 40, ['note', 'star5', 'heart', 'ribbon'], FEVER_RAINBOW, 400, 13, 1.5, 60);
          this.punch = 0.06;
          break;
        }
        case 'fever_end':
          this.burst(snap.player.x, snap.player.y, 12, ['star4', 'note'], FEVER_RAINBOW, 160, 9, 0.9, 40);
          break;
        case 'boss_spawn':
          this.banner({ text: e.name, sub: BOSS_BY_ID[e.bossKind].title, style: 'pink', size: 42, max: 2.6, priority: 4, rays: true });
          if (snap.boss) this.ring(snap.boss.x, snap.boss.y, 300, '#ffb3d4', 1, 20, true);
          break;
        case 'boss_break':
          this.banner({ text: '💥BREAK!!', sub: 'いまだ！ダメージ2倍チャンス！', style: 'gold', size: 62, max: 1.9, priority: 5, rays: true });
          this.ring(e.x, e.y, 300, '#ffe15c', 0.8, 26, true);
          this.ring(e.x, e.y, 170, '#ffffff', 0.5, 16);
          this.burst(e.x, e.y, 46, ['star5', 'star4', 'puff', 'ribbon'], ['#ffe15c', '#ffb84f', '#ffffff', '#ff8fb8'], 440, 14, 1.3, 220);
          this.punch = 0.1;
          break;
        case 'boss_ko':
          this.banner({ text: 'だいしょうり！！', sub: `こんぺいとう +${e.coins}`, style: 'gold', size: 48, max: 2.4, priority: 5, rays: true });
          for (let i = 0; i < 4; i++) this.ring(e.x, e.y, 160 + i * 90, FEVER_RAINBOW[i * 2 % 7], 0.6 + i * 0.2, 20, i % 2 === 0);
          this.burst(e.x, e.y, 80, ['ribbon', 'star5', 'heart', 'puff', 'star4'], CONFETTI, 560, 14, 2, 260);
          this.punch = 0.1;
          break;
        case 'chest_open':
          // Same sparkle for every chest: the reels must be the ones to break the news.
          this.burst(snap.player.x, snap.player.y, 24, ['ribbon', 'star5', 'star4'], CONFETTI, 380, 12, 1.4, 240);
          break;
        case 'player_hit':
          this.float({ text: String(Math.round(e.damage)), number: 'hurt', x: e.x, y: e.y - 40, scale: 0.9, max: 0.9 });
          this.ring(e.x, e.y, 70, '#ff6b97', 0.36, 11);
          this.burst(e.x, e.y, 9, ['heart', 'puff'], ['#ff86a4', '#ffc4d4', '#ffffff'], 200, 9, 0.6);
          break;
        case 'stage_act_change':
          this.actBanner(snap, e.actId, 2.8);
          break;
        case 'combo_milestone':
          this.banner({ text: e.label, sub: `${e.combo} COMBO`, style: e.combo >= 80 ? 'rainbow' : 'pink', size: e.combo >= 80 ? 44 : 38, max: 1.35, priority: 2, rays: e.combo >= 80 });
          this.burst(snap.player.x, snap.player.y - 20, 12, ['heart', 'star4'], CONFETTI, 230, 9, 0.8, 40);
          break;
        case 'bowling_hit':
          this.ring(e.x, e.y, 46, '#ffe15c', 0.26, 8);
          this.burst(e.x, e.y, 5, ['star5', 'puff'], ['#ffe15c', '#ffffff', '#ffb3d1'], 230, 9, 0.5);
          this.float({ text: 'ストライク！', label: 'gold', x: e.x, y: e.y - 44, scale: 0.4, max: 0.6 });
          break;
      }
    }
  }

  private actBanner(snap: Readonly<GameSnapshot>, act: ActId, max: number): void {
    const stage = STAGE_BY_ID[snap.stageId];
    this.banner({ text: stage.actTitles[act], sub: `ACT ${act + 1}・${stage.name}`, style: 'white', size: 33, max, priority: 3, rays: false });
  }

  // --- simulation ----------------------------------------------------------

  update(dt: number, snap: Readonly<GameSnapshot>, viewW: number, viewH: number): void {
    this.time += dt;
    const title = snap.phase === 'title';
    if (title !== this.wasTitle) {
      this.reset();
      this.wasTitle = title;
      if (!title) this.actBanner(snap, snap.actId, 2.3);
    }
    if (title) return;
    this.punch *= Math.exp(-7 * dt);

    const live = snap.phase === 'playing';
    const p = snap.player;
    if (live && p.dashActiveSec > 0) {
      const last = this.trail[this.trail.length - 1];
      if (!last || Math.hypot(last.x - p.x, last.y - p.y) > 6) this.trail.push({ x: p.x, y: p.y + 10, life: 0.42 });
      if (Math.random() < dt * 60) {
        this.emit({ shape: 'puff', color: pick(FEVER_RAINBOW), x: p.x + rand(-8, 8), y: p.y + rand(4, 20), size: rand(7, 12), max: 0.5, drag: 1, vy: rand(-20, 20) });
      }
    }
    for (const t of this.trail) t.life -= dt;
    while (this.trail.length && this.trail[0].life <= 0) this.trail.shift();

    const fever = snap.fever.active ? 1 : 0;
    this.feverGlow += (fever - this.feverGlow) * (1 - Math.exp(-6 * dt));
    if (fever && live) {
      this.ambient += dt * (this.reducedMotion ? 5 : 13);
      while (this.ambient > 1) {
        this.ambient--;
        const c = snap.camera;
        this.emit({
          shape: pick(['note', 'star4', 'star5', 'heart'] as const), color: pick(FEVER_RAINBOW),
          x: c.x + rand(-viewW / 2, viewW / 2), y: c.y + rand(-viewH * 0.1, viewH / 2 + 20),
          vx: rand(-14, 14), vy: rand(-110, -55), drag: 0, size: rand(6, 11), max: rand(1, 1.8), vr: rand(-1.5, 1.5),
        });
      }
    }
    const danger = live && p.maxHp > 0 && p.hp / p.maxHp <= 0.3 && p.hp > 0 ? 1 : 0;
    this.lowHp += (danger - this.lowHp) * (1 - Math.exp(-4 * dt));

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const q = this.particles[i];
      q.life -= dt;
      if (q.life <= 0) {
        this.particles[i] = this.particles[this.particles.length - 1];
        this.particles.pop();
        continue;
      }
      const d = Math.exp(-q.drag * dt);
      q.vx *= d;
      q.vy = q.vy * d + q.gravity * dt;
      q.x += q.vx * dt;
      q.y += q.vy * dt;
      q.rot += q.vr * dt;
    }
    this.rings = this.rings.filter((r) => (r.life -= dt) > 0);
    this.texts = this.texts.filter((t) => {
      t.life -= dt;
      t.x += t.vx * dt;
      t.y += t.vy * dt;
      t.vy *= Math.exp(-3.2 * dt);
      return t.life > 0;
    });
    // Announcements wait politely behind menus, and never outlive the run itself.
    this.showBanner = live;
    if (snap.phase === 'victory' || snap.phase === 'gameover') this.banners.length = 0;
    else if (live && this.banners[0] && (this.banners[0].life -= dt) <= 0) this.banners.shift();
  }

  // --- drawing ---------------------------------------------------------------

  /** Below entities: the rainbow cream ribbon left by a dash. */
  renderUnder(ctx: Ctx): void {
    const n = this.trail.length;
    if (n < 2) return;
    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 1; i < n; i++) {
      const a = this.trail[i - 1];
      const b = this.trail[i];
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const nx = -(b.y - a.y) / len;
      const ny = (b.x - a.x) / len;
      const k = clamp(b.life / 0.42, 0, 1);
      ctx.globalAlpha = k * 0.9;
      const w = 5.4 * (0.35 + k * 0.65);
      ctx.lineWidth = w * 7.4;
      ctx.strokeStyle = 'rgba(255,255,255,.55)';
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.lineWidth = w * 1.12;
      for (let s = 0; s < 6; s++) {
        const o = (s - 2.5) * w;
        ctx.strokeStyle = FEVER_RAINBOW[s];
        ctx.beginPath();
        ctx.moveTo(a.x + nx * o, a.y + ny * o);
        ctx.lineTo(b.x + nx * o, b.y + ny * o);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  /** Above entities, in world coordinates. */
  renderWorld(ctx: Ctx): void {
    ctx.save();
    for (const r of this.rings) {
      const t = 1 - r.life / r.max;
      const rad = r.from + (r.to - r.from) * easeOutCubic(t);
      const w = r.width * (1 - t);
      ctx.globalAlpha = (1 - t) * 0.92;
      if (r.rainbow) {
        for (let i = 0; i < 5; i++) {
          ctx.lineWidth = w * 0.36;
          ctx.strokeStyle = rainbowAt(i / 5 + this.time * 0.6);
          ellipse(ctx, r.x, r.y, Math.max(1, rad - i * w * 0.32), Math.max(1, rad - i * w * 0.32));
          ctx.stroke();
        }
      } else {
        ctx.lineWidth = w;
        ctx.strokeStyle = r.color;
        ellipse(ctx, r.x, r.y, rad, rad);
        ctx.stroke();
      }
      ctx.lineWidth = Math.max(0.6, w * 0.25);
      ctx.strokeStyle = '#ffffff';
      ellipse(ctx, r.x, r.y, rad + w * 0.4, rad + w * 0.4);
      ctx.stroke();
    }
    for (const q of this.particles) {
      const k = q.life / q.max;
      ctx.globalAlpha = Math.min(1, k * 2.2);
      const grow = Math.min(1, (1 - k) * 8 + 0.35);
      const s = (q.size / 12) * grow * (0.5 + k * 0.5);
      const turn = q.shape === 'ribbon' ? Math.cos(q.rot * 2.3) : 1;
      const cos = Math.cos(q.rot);
      const sin = Math.sin(q.rot);
      ctx.save();
      ctx.transform(cos * s, sin * s, -sin * s * turn, cos * s * turn, q.x, q.y);
      stamp(ctx, particleSprite(q.shape, q.color));
      ctx.restore();
    }
    for (const t of this.texts) {
      const age = 1 - t.life / t.max;
      const pop = age < 0.24 ? easeOutBack(age / 0.24, 3) : 1;
      ctx.globalAlpha = clamp(t.life / (t.max * 0.32), 0, 1);
      const s = t.scale * Math.max(0.01, pop);
      if (t.number) this.drawNumber(ctx, t.text, t.number, t.x, t.y, s);
      else stamp(ctx, this.type.get(t.text, LABEL_FILL[t.label], 40, t.label === 'rainbow'), t.x, t.y, s);
    }
    ctx.restore();
  }

  private drawNumber(ctx: Ctx, text: string, style: NumberStyle, x: number, y: number, s: number): void {
    const glyphs = [...text].map((ch) => this.type.get(ch, NUMBER_FILL[style], 38));
    const track = 0.94;
    const width = glyphs.reduce((sum, g) => sum + g.advance * track, 0) * s;
    let cx = x - width / 2;
    glyphs.forEach((g, i) => {
      const adv = g.advance * track * s;
      // Digits sit on a tiny arc: friendlier than a flat baseline.
      const lift = (i - (glyphs.length - 1) / 2) ** 2 * 1.1 * s;
      stamp(ctx, g, cx + adv / 2, y + lift, s);
      cx += adv;
    });
  }

  /** Screen-space overlays: vignettes, FEVER frame, banners. */
  renderOverlay(ctx: Ctx, w: number, h: number, bannerY: number): void {
    if (this.lowHp > 0.02) {
      const beat = this.time * 1.25 % 1;
      const thump = Math.max(0, Math.sin(beat * TAU)) ** 3 + 0.55 * Math.max(0, Math.sin((beat - 0.22) * TAU)) ** 3;
      const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.38, w / 2, h / 2, Math.hypot(w, h) * 0.53);
      g.addColorStop(0, 'rgba(255,110,160,0)');
      g.addColorStop(1, `rgba(255,86,140,${(0.3 + thump * 0.24) * this.lowHp})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }
    if (this.feverGlow > 0.02) this.renderFeverFrame(ctx, w, h);
    const b = this.banners[0];
    if (b && this.showBanner) this.renderBanner(ctx, b, w, bannerY);
  }

  private renderFeverFrame(ctx: Ctx, w: number, h: number): void {
    const a = this.feverGlow;
    ctx.save();
    ctx.globalAlpha = a;
    let stroke: CanvasGradient;
    if (typeof ctx.createConicGradient === 'function') {
      stroke = ctx.createConicGradient(this.time * 1.4, w / 2, h / 2);
    } else {
      stroke = ctx.createLinearGradient(0, 0, w, h);
    }
    for (let i = 0; i <= 7; i++) stroke.addColorStop(i / 7, FEVER_RAINBOW[i % 7]);
    ctx.strokeStyle = stroke;
    // Three nested strokes read as a soft prism bevel without costly blur.
    ctx.globalAlpha = a * 0.2;
    ctx.lineWidth = 58;
    ctx.strokeRect(0, 0, w, h);
    ctx.globalAlpha = a * 0.34;
    ctx.lineWidth = 34;
    ctx.strokeRect(0, 0, w, h);
    ctx.globalAlpha = a;
    ctx.lineWidth = 13;
    ctx.strokeRect(0, 0, w, h);
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255,255,255,.95)';
    rrect(ctx, 8, 8, w - 16, h - 16, 20);
    ctx.stroke();
    const per = 2 * (w + h);
    for (let i = 0; i < 16; i++) {
      let d = ((i / 16 + this.time * 0.045) % 1) * per;
      let x = 0;
      let y = 0;
      if (d < w) x = d;
      else if ((d -= w) < h) { x = w; y = d; }
      else if ((d -= h) < w) { x = w - d; y = h; }
      else { d -= w; y = h - d; }
      const s = 0.55 + 0.35 * Math.sin(this.time * 6 + i * 1.7);
      stamp(ctx, particleSprite(i % 4 === 0 ? 'heart' : i % 2 ? 'star4' : 'star5', FEVER_RAINBOW[i % 7]), clamp(x, 9, w - 9), clamp(y, 9, h - 9), s);
    }
    ctx.restore();
  }

  private renderBanner(ctx: Ctx, b: Banner, w: number, y: number): void {
    const age = b.max - b.life;
    const enter = clamp(age / 0.34, 0, 1);
    const exit = clamp(b.life / 0.3, 0, 1);
    const s = Math.max(0.01, easeOutBack(enter, 2.4)) * (0.8 + exit * 0.2);
    const art = this.type.get(b.text, LABEL_FILL[b.style], b.size, b.style === 'rainbow');
    const fit = Math.min(1, (w - 18) / art.w);
    ctx.save();
    ctx.translate(w / 2, y - (1 - exit) * 26);
    ctx.globalAlpha = exit;
    if (b.rays) {
      ctx.save();
      ctx.scale(s, s);
      ctx.rotate(this.time * 0.5);
      const R = w * 0.62;
      for (let i = 0; i < 14; i++) {
        const g = ctx.createLinearGradient(0, 0, 0, -R);
        const c = FEVER_RAINBOW[i % 7];
        g.addColorStop(0, withAlpha(c, 0.62));
        g.addColorStop(1, withAlpha(c, 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(-R * 0.1, -R);
        ctx.lineTo(R * 0.1, -R);
        ctx.closePath();
        ctx.fill();
        ctx.rotate(TAU / 14);
      }
      ctx.restore();
    }
    ctx.rotate(-0.025 + Math.sin(this.time * 7) * 0.012 * exit);
    ctx.scale(s, s);
    if (b.sub) {
      const sub = this.type.get(b.sub, ['#ffffff', '#ffffff', '#fff1f7'], 17);
      const sw = Math.min(w - 30, sub.w + 26);
      const sy = art.h * fit * 0.5 + 5;
      // Candy ribbon carrying the subtitle
      for (const d of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(d * (sw / 2 - 8), sy - 7);
        ctx.lineTo(d * (sw / 2 + 15), sy - 4);
        ctx.lineTo(d * (sw / 2 + 7), sy + 7);
        ctx.lineTo(d * (sw / 2 + 15), sy + 18);
        ctx.lineTo(d * (sw / 2 - 8), sy + 16);
        ctx.closePath();
        paint(ctx, '#e8568e', 2, INK_DEEP);
      }
      rrect(ctx, -sw / 2, sy - 13, sw, 26, 10);
      const rg = ctx.createLinearGradient(0, sy - 13, 0, sy + 13);
      rg.addColorStop(0, '#ff9fc6');
      rg.addColorStop(1, '#ff6fa6');
      paint(ctx, rg, 2.2, INK_DEEP);
      stamp(ctx, sub, 0, sy, Math.min(0.86, (sw - 14) / sub.w));
    }
    stamp(ctx, art, 0, -4, fit);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU + this.time * 1.2;
      const k = 0.5 + 0.4 * Math.sin(this.time * 7 + i * 2);
      stamp(ctx, particleSprite(i % 2 ? 'star4' : 'heart', FEVER_RAINBOW[i]), Math.cos(a) * art.w * fit * 0.5, Math.sin(a) * art.h * fit * 0.62, k);
    }
    ctx.restore();
  }

  renderTitle(ctx: Ctx, w: number, h: number, selected: CharacterId, stage: StageId, band: { top: number; bottom: number }): void {
    drawTitleBackdrop(ctx, w, h, this.time, selected, stage, band, this.reducedMotion);
  }
}
