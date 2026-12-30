import type { ActId, BuddyFollower, EnemyEntity, GameSnapshot, StageId } from '../shared';
import { CHARACTER_BY_ID } from '../shared';
import {
  INK, STAGE_DECOR, STAGE_PALETTES, actPosition, lighten, mixColor, rainbowAt, stagePaletteAt, withAlpha,
} from './palette';
import type { ActPalette } from './palette';
import {
  TAU, bow, clamp, ellipse, getSprite, glow, gloss, hash, heartPath, jellyGrad, makeCanvas, paint, rrect, scallopPath,
  stamp, starPath, twinklePath, vGrad,
} from './draw';
import type { Ctx, Sprite } from './draw';
import {
  drawBoss, drawBossIcon, drawBuddy, drawCharacter, drawEnemy, drawEnemyIcon, drawLightning, drawPickup, drawPickupIcon,
  drawProjectile, drawTelegraph, drawZone,
} from './sprites';
import { blossom, bonbon, drawMote, drawStageMotif, leaf, planet } from './stageArt';
import type { VfxManager } from './vfx';

const MAX_DPR = 2;
const TILE = 128;
/** How far the view may drift past the world edge so the hero never hides under the HUD. */
const OVERSCROLL = { x: 46, top: 176, topBoss: 236, bottom: 132 };

type Drawable =
  | { y: number; kind: 'enemy'; ref: EnemyEntity }
  | { y: number; kind: 'buddy'; ref: BuddyFollower }
  | { y: number; kind: 'boss' }
  | { y: number; kind: 'player' };

interface Decor {
  x: number;
  y: number;
  kind: number;
  rot: number;
  scale: number;
}

function gingham(stage: StageId, act: ActId): HTMLCanvasElement {
  const p = STAGE_PALETTES[stage][act];
  const res = 2;
  const [canvas, c] = makeCanvas(TILE * res, TILE * res);
  c.scale(res, res);
  c.fillStyle = p.floorA;
  c.fillRect(0, 0, TILE, TILE);
  // Two translucent bands per tile; overlaps create the woven third tone.
  c.fillStyle = withAlpha(p.floorCheck, act === 2 ? 0.42 : 0.34);
  for (const o of [0, 64]) {
    c.fillRect(o, 0, 32, TILE);
    c.fillRect(0, o, TILE, 32);
  }
  c.strokeStyle = withAlpha(p.floorDot, 0.4);
  c.lineWidth = 1.2;
  c.setLineDash([3.2, 4.8]);
  for (const o of [2.5, 29.5, 66.5, 93.5]) {
    c.beginPath();
    c.moveTo(o, 0);
    c.lineTo(o, TILE);
    c.moveTo(0, o);
    c.lineTo(TILE, o);
    c.stroke();
  }
  c.setLineDash([]);
  c.fillStyle = withAlpha(p.floorDot, act === 2 ? 0.7 : 0.95);
  heartPath(c, 48, 48, 5.4);
  c.fill();
  starPath(c, 112, 112, 6);
  c.fill();
  for (const [x, y] of [[112, 48], [48, 112]]) {
    ellipse(c, x, y, 3.4, 3.4);
    c.fill();
  }
  return canvas;
}

/** Large soft polka bokeh drifting at a different rate from the floor. */
function bokeh(stage: StageId, act: ActId): HTMLCanvasElement {
  const p = STAGE_PALETTES[stage][act];
  const haze = STAGE_DECOR[stage].haze;
  const [canvas, c] = makeCanvas(256, 256);
  for (let i = 0; i < 7; i++) {
    const r = 20 + hash(i + act * 10) * 24;
    const x = 48 + hash(i * 3 + 1) * 160;
    const y = 48 + hash(i * 5 + 2) * 160;
    glow(c, x, y, r, act === 2 ? haze : i % 2 ? '#ffffff' : p.trimShade, act === 2 ? 0.22 : 0.42);
  }
  if (act === 2) {
    for (let i = 0; i < 16; i++) {
      twinklePath(c, hash(i + 60) * 240 + 8, hash(i + 90) * 240 + 8, 1.8 + hash(i) * 3.4);
      c.fillStyle = withAlpha(['#ffe89a', '#ffffff', '#ffb3dc', '#a8e6ff'][i % 4], 0.75);
      c.fill();
    }
  }
  return canvas;
}

/** Tone-on-tone floor props. No cocoa outline: that is reserved for things that matter. */
function decorSprite(stage: StageId, kind: number, night: boolean): Sprite {
  return getSprite(`decor:${stage}:${kind}:${night}`, 72, 72, (c) => {
    const pal = STAGE_DECOR[stage][night ? 'night' : 'day'];
    const { main: a, light: b, edge: d, accent: y } = pal;
    // Two of the six props are swapped for something only this world grows.
    if (stage === 'matcha_garden' && kind === 0) {
      blossom(c, 0, 0, 15, y, b, 1.3, night ? '#a8718a' : '#f2a5bf');
      return;
    }
    if (stage === 'matcha_garden' && kind === 5) {
      leaf(c, -8, 2, 14, a, 1.5, d, -0.8);
      leaf(c, 8, 1, 12, b, 1.5, d, 0.7);
      return;
    }
    if (stage === 'choco_volcano' && (kind === 0 || kind === 5)) {
      bonbon(c, 0, 0, kind ? 15 : 12, a, kind ? y : b, 1.6, d);
      return;
    }
    if (stage === 'galaxy_patisserie' && (kind === 0 || kind === 5)) {
      planet(c, 0, 0, kind ? 17 : 13, a, y, 1.3, d, kind ? -0.35 : 0.3);
      return;
    }
    switch (kind) {
      case 0:
        for (let i = 0; i < 5; i++) {
          const t = (i / 5) * TAU;
          ellipse(c, Math.cos(t) * 8, Math.sin(t) * 8, 6.6, 5.2, t);
          paint(c, b, 1.3, d);
        }
        ellipse(c, 0, 0, 5, 5);
        paint(c, y, 1.3, d);
        break;
      case 1:
        for (let i = 0; i < 7; i++) {
          c.save();
          c.translate((hash(i) - 0.5) * 48, (hash(i + 9) - 0.5) * 40);
          c.rotate(hash(i + 4) * 3);
          rrect(c, -5, -1.9, 10, 3.8, 1.9);
          c.fillStyle = [a, y, pal.sprinkleA, pal.sprinkleB][i % 4];
          c.fill();
          c.restore();
        }
        break;
      case 2:
        heartPath(c, 0, 0, 14);
        paint(c, jellyGrad(c, 0, 0, 16, b, a, a), 1.8, d);
        c.setLineDash([2.6, 3.4]);
        heartPath(c, 0, 0, 9.6);
        paint(c, null, 1.4, b);
        break;
      case 3:
        scallopPath(c, 0, 4, 21, 13, 9, 3);
        c.fillStyle = d;
        c.fill();
        scallopPath(c, 0, 1, 20, 12, 9, 3);
        c.fillStyle = b;
        c.fill();
        scallopPath(c, 0, -5, 11, 7, 7, 2);
        c.fillStyle = night ? lighten(b, 0.12) : mixColor(b, a, 0.16);
        c.fill();
        c.strokeStyle = withAlpha(d, 0.6);
        c.lineWidth = 1.4;
        c.stroke();
        break;
      case 4:
        starPath(c, 0, 0, 14);
        paint(c, jellyGrad(c, 0, 0, 14, b, y, y), 1.6, d);
        gloss(c, -4, -4, 2.4, 1.3, -0.6, 0.8);
        break;
      case 5:
        ellipse(c, 0, 0, 18, 15);
        paint(c, jellyGrad(c, 0, 0, 19, night ? '#c8a987' : '#fff0d6', night ? '#a5846b' : '#ffe0b5', night ? '#8c6f61' : '#f7cf9c'), 1.6, night ? '#6d5562' : '#ecbf8e');
        for (let i = 0; i < 6; i++) {
          ellipse(c, Math.cos(i * 1.9) * (4 + i * 1.6), Math.sin(i * 1.9) * (3 + i * 1.3), 2.1, 1.7);
          c.fillStyle = night ? '#6b4a52' : '#d9a27c';
          c.fill();
        }
        break;
    }
  }, 2);
}

function fencePuff(stage: StageId, act: ActId): Sprite {
  const p = STAGE_PALETTES[stage][act];
  return getSprite(`fence:puff:${stage}:${act}`, 96, 88, (c) => {
    const blobs: Array<[number, number, number]> = [[-20, 8, 19], [20, 9, 18], [0, -6, 25]];
    const shape = (dy: number, fill: string | CanvasGradient): void => {
      c.beginPath();
      for (const [x, y, r] of blobs) {
        c.moveTo(x + r, y + dy);
        c.arc(x, y + dy, r, 0, TAU);
      }
      c.fillStyle = fill;
      c.fill();
    };
    shape(6, withAlpha(p.shadow, 0.24));
    shape(3, p.trimShade);
    shape(0, vGrad(c, -30, 26, '#ffffff', p.trim, act === 2 ? mixColor(p.trim, p.trimShade, 0.4) : p.trim));
    c.strokeStyle = withAlpha(p.trimShade, 0.95);
    c.lineWidth = 2;
    c.beginPath();
    c.arc(-6, 4, 11, 0.4, 2.2);
    c.moveTo(24, 12);
    c.arc(16, 8, 8, 0.3, 2);
    c.stroke();
    c.fillStyle = 'rgba(255,255,255,.95)';
    ellipse(c, -8, -20, 7, 3.2, -0.4);
    c.fill();
  }, 2);
}

function fencePost(stage: StageId, act: ActId, i: number): Sprite {
  const p = STAGE_PALETTES[stage][act];
  return getSprite(`fence:post:${stage}:${act}:${i % 3}`, 60, 76, (c) => {
    if (i % 3 === 0) drawStageMotif(c, stage, 0, -8, 13);
    else if (i % 3 === 1) {
      ellipse(c, 0, -9, 14, 14);
      paint(c, jellyGrad(c, 0, -9, 15, '#ffffff', p.ribbon, p.ribbonDark), 2);
      c.beginPath();
      for (let k = 0; k <= 30; k++) {
        const t = k / 30;
        c.lineTo(Math.cos(t * 11) * t * 11, -9 + Math.sin(t * 11) * t * 11);
      }
      c.strokeStyle = 'rgba(255,255,255,.95)';
      c.lineWidth = 2.8;
      c.stroke();
    } else {
      starPath(c, 0, -9, 15);
      paint(c, jellyGrad(c, 0, -9, 15, '#fffbe0', '#ffe066', '#ffb733'), 2);
      gloss(c, -4, -14, 2.8, 1.4, -0.6, 0.95);
    }
    bow(c, 0, 11, 10, p.ribbon, 0, 1.8);
  }, 2);
}

export class GameRenderer {
  readonly ctx: Ctx;
  width = 0;
  height = 0;
  private dpr = 1;
  private quality = 1;
  private slowFrames = 0;
  private frameAvg = 1 / 60;
  private avgAtStep = 0;
  private adaptLocked = false;
  private readonly patterns = new Map<string, CanvasPattern>();
  private decor: Decor[] = [];
  private decorKey = '';
  private queue: Drawable[] = [];
  private headroom = OVERSCROLL.top;
  /** Vertical band the title menu leaves free, in CSS pixels. */
  titleBand: { top: number; bottom: number } | null = null;

  constructor(private readonly canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Canvas 2D is unavailable');
    this.ctx = ctx;
  }

  /** Matches the backing store to the CSS box. Returns true when the size changed. */
  resize(): boolean {
    const w = Math.max(1, this.canvas.clientWidth);
    const h = Math.max(1, this.canvas.clientHeight);
    const dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1) * this.quality;
    const pw = Math.round(w * dpr);
    const ph = Math.round(h * dpr);
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
    const changed = w !== this.width || h !== this.height;
    this.width = w;
    this.height = h;
    this.dpr = dpr;
    return changed;
  }

  /**
   * Sheds resolution when a device cannot keep up. If that buys nothing, the cap
   * is not ours (30fps low-power mode, say), so full sharpness comes back for good.
   */
  private adapt(dt: number): void {
    if (this.adaptLocked || dt <= 0 || dt > 0.12) return;
    this.frameAvg += (dt - this.frameAvg) * 0.03;
    this.slowFrames = this.frameAvg > 0.0225 ? this.slowFrames + 1 : 0;
    if (this.slowFrames < 90) return;
    this.slowFrames = 0;
    if (this.quality < 1 && this.frameAvg > this.avgAtStep * 0.9) {
      this.quality = 1;
      this.adaptLocked = true;
    } else {
      this.avgAtStep = this.frameAvg;
      this.quality -= 0.15;
      this.adaptLocked = this.quality < 0.66;
    }
    this.resize();
  }

  render(snap: Readonly<GameSnapshot>, vfx: VfxManager, time: number, dt: number): void {
    const { ctx, width: w, height: h } = this;
    this.adapt(dt);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    if (snap.phase === 'title') {
      vfx.renderTitle(ctx, w, h, snap.save.selectedCharacter, snap.stageId, this.titleBand ?? { top: h * 0.25, bottom: h * 0.57 });
      return;
    }

    const pos = actPosition(snap.actId, snap.actBlend);
    const pal = stagePaletteAt(snap.stageId, pos);
    // Shadow sprites are cached per colour, so snap them to the nearest act.
    const night = pos > 1.5;
    const near = STAGE_PALETTES[snap.stageId][Math.round(pos) as ActId];
    const shadow = near.shadow;
    const shadowA = night ? 0.5 : 0.27;

    const p = snap.player;
    this.headroom += ((snap.boss ? OVERSCROLL.topBoss : OVERSCROLL.top) - this.headroom) * Math.min(1, dt * 4);
    const cam = this.cameraFor(snap);
    const shake = snap.camera.shake * (vfx.reducedMotion ? 0.2 : 0.85);
    const sx = Math.sin(time * 71) * shake;
    const sy = Math.cos(time * 83) * shake;
    const zoom = 1 + (vfx.reducedMotion ? 0 : vfx.punch);
    const left = cam.x - w / 2 / zoom;
    const top = cam.y - h / 2 / zoom;

    this.drawSky(pal, time, night);

    ctx.save();
    ctx.translate(w / 2 + sx, h / 2 + sy);
    ctx.scale(zoom, zoom);
    ctx.translate(-cam.x, -cam.y);

    const view = { l: left - 16, t: top - 16, r: left + w / zoom + 16, b: top + h / zoom + 16 };
    const sees = (x: number, y: number, m: number): boolean =>
      x > view.l - m && x < view.r + m && y > view.t - m && y < view.b + m;

    this.drawFloor(snap, pos, cam, view, time, sees);
    this.drawMotes(snap.stageId, night, view, vfx.reducedMotion ? 0 : time);

    for (const z of snap.zones) if (sees(z.x, z.y, z.radius)) drawZone(ctx, z, time);
    for (const t of snap.telegraphs) drawTelegraph(ctx, t, time);
    this.drawFence(snap, pos, view, time, false);
    vfx.renderUnder(ctx);
    for (const q of snap.pickups) if (sees(q.x, q.y, 50)) drawPickup(ctx, q, time, shadow, shadowA * 0.8);

    const queue = this.queue;
    queue.length = 0;
    for (const e of snap.enemies) if (e.hp > 0 && sees(e.x, e.y, 70)) queue.push({ y: e.y + e.radius, kind: 'enemy', ref: e });
    if (snap.boss) queue.push({ y: snap.boss.y + snap.boss.radius, kind: 'boss' });
    queue.sort((a, b) => a.y - b.y);
    for (const d of queue) {
      if (d.kind === 'enemy') drawEnemy(ctx, d.ref, time, shadow, shadowA);
      else if (d.kind === 'boss' && snap.boss) drawBoss(ctx, snap.boss, time, p, shadow, shadowA);
    }

    for (const q of snap.projectiles) if (q.owner === 'player' && sees(q.x, q.y, 60)) drawProjectile(ctx, q, time);
    for (const a of snap.lightningArcs) drawLightning(ctx, a, time);
    // The hero's own party rides above friendly fireworks: never lose yourself on screen.
    queue.length = 0;
    for (const b of snap.buddies) queue.push({ y: b.y + 12, kind: 'buddy', ref: b });
    queue.push({ y: p.y + p.radius, kind: 'player' });
    queue.sort((a, b) => a.y - b.y);
    for (const d of queue) {
      if (d.kind === 'buddy') drawBuddy(ctx, d.ref, time, shadow, shadowA);
      else if (d.kind === 'player') this.drawPlayer(snap, time, night, shadow, shadowA);
    }
    this.drawFence(snap, pos, view, time, true);
    // Hostile shots are always topmost: readability beats depth here.
    for (const q of snap.projectiles) if (q.owner === 'enemy' && sees(q.x, q.y, 60)) drawProjectile(ctx, q, time);
    vfx.renderWorld(ctx);
    ctx.restore();

    this.drawVignette(pal, night);
    if (snap.phase === 'playing') this.drawPointers(snap, cam, time);
    // Keep announcements off the boss: whichever half it is not in gets the banner.
    const bossHigh = snap.boss !== null && snap.boss.y - cam.y < 40;
    // It also has to clear the minimap; screens too short for that use the lower half.
    const clear = Math.max(snap.boss ? 325 : 265, h * 0.27);
    vfx.renderOverlay(ctx, w, h, bossHigh || clear > h * 0.42 ? h * 0.69 : clear);
    if (snap.stick.active) this.drawStick(snap, time);
  }

  private cameraFor(snap: Readonly<GameSnapshot>): { x: number; y: number } {
    const { camera: c, player: p, worldWidth: ww, worldHeight: wh } = snap;
    const hw = this.width / 2;
    const hh = this.height / 2;
    const ease = (d: number, half: number): number => clamp(1 - d / half, 0, 1) ** 2;
    return {
      x: c.x - OVERSCROLL.x * ease(p.x, hw) + OVERSCROLL.x * ease(ww - p.x, hw),
      y: c.y - this.headroom * ease(p.y, hh) + OVERSCROLL.bottom * ease(wh - p.y, hh),
    };
  }

  private drawSky(pal: ActPalette, time: number, night: boolean): void {
    const { ctx, width: w, height: h } = this;
    ctx.fillStyle = vGrad(ctx, 0, h, pal.skyTop, pal.skyMid, pal.skyBottom);
    ctx.fillRect(0, 0, w, h);
    if (!night) return;
    ctx.fillStyle = pal.sparkle;
    for (let i = 0; i < 18; i++) {
      ctx.globalAlpha = 0.4 + 0.5 * Math.sin(time * 2 + i * 1.9);
      if (ctx.globalAlpha <= 0) continue;
      twinklePath(ctx, hash(i) * w, hash(i + 30) * h, 2 + hash(i + 60) * 4);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  /** Floor textures are baked once per stage and act, then reused for the whole session. */
  private pattern(kind: 'floor' | 'bokeh', stage: StageId, act: ActId): CanvasPattern | null {
    const key = `${kind}:${stage}:${act}`;
    let pt = this.patterns.get(key);
    if (!pt) {
      const made = this.ctx.createPattern((kind === 'floor' ? gingham : bokeh)(stage, act), 'repeat');
      if (!made) return null;
      made.setTransform(new DOMMatrix().scale(kind === 'floor' ? 0.5 : 1));
      this.patterns.set(key, made);
      pt = made;
    }
    return pt;
  }

  /** Petals, sprinkles or stardust drifting just above the floor, under everything that matters. */
  private drawMotes(stage: StageId, night: boolean, view: { l: number; t: number; r: number; b: number }, time: number): void {
    if (stage === 'parfait_promenade') return;
    const { ctx } = this;
    const w = view.r - view.l;
    const h = view.b - view.t;
    for (let i = 0; i < 14; i++) {
      const x = hash(i + 700) * w + time * (9 + hash(i + 710) * 12) - view.l * 0.8;
      const y = hash(i + 720) * h + time * (13 + hash(i + 730) * 16) - view.t * 0.8;
      ctx.save();
      ctx.translate(view.l + (((x % w) + w) % w) + Math.sin(time + i) * 8, view.t + (((y % h) + h) % h));
      ctx.rotate(time * (0.3 + hash(i + 740) * 0.5) + i);
      ctx.globalAlpha = night ? 0.5 : 0.62;
      drawMote(ctx, stage, i, 3.2 + hash(i + 750) * 2.2);
      ctx.restore();
    }
  }

  private drawFloor(
    snap: Readonly<GameSnapshot>, pos: number, cam: { x: number; y: number },
    view: { l: number; t: number; r: number; b: number }, time: number,
    sees: (x: number, y: number, m: number) => boolean,
  ): void {
    const { ctx } = this;
    const { worldWidth: ww, worldHeight: wh, stageId: stage } = snap;
    const lo = Math.min(2, Math.floor(pos)) as ActId;
    const mix = pos - lo;
    const x0 = Math.max(0, view.l);
    const y0 = Math.max(0, view.t);
    const x1 = Math.min(ww, view.r);
    const y1 = Math.min(wh, view.b);
    const layers: Array<[ActId, number]> = mix > 0.001 && lo < 2 ? [[lo, 1], [(lo + 1) as ActId, mix]] : [[lo, 1]];

    for (const [act, alpha] of layers) {
      const floor = this.pattern('floor', stage, act);
      ctx.globalAlpha = alpha;
      if (floor) {
        ctx.fillStyle = floor;
        ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
      }
      const far = this.pattern('bokeh', stage, act);
      if (far) {
        const ox = cam.x * 0.28 + time * 5;
        const oy = cam.y * 0.28;
        ctx.save();
        ctx.translate(ox, oy);
        ctx.fillStyle = far;
        ctx.fillRect(x0 - ox, y0 - oy, x1 - x0, y1 - y0);
        ctx.restore();
      }
    }

    const key = `${ww}x${wh}`;
    if (this.decorKey !== key) {
      this.decorKey = key;
      this.decor = [];
      const cols = 10;
      const rows = 13;
      for (let i = 0; i < cols * rows; i++) {
        if (hash(i + 500) < 0.24) continue;
        this.decor.push({
          x: ((i % cols) + 0.18 + hash(i) * 0.64) * (ww / cols),
          y: (Math.floor(i / cols) + 0.18 + hash(i + 200) * 0.64) * (wh / rows),
          kind: Math.floor(hash(i + 300) * 6),
          rot: (hash(i + 400) - 0.5) * 0.7,
          scale: 0.72 + hash(i + 600) * 0.42,
        });
      }
    }
    const nightMix = clamp(pos - 1, 0, 1);
    for (const d of this.decor) {
      if (!sees(d.x, d.y, 40)) continue;
      ctx.save();
      ctx.translate(d.x, d.y);
      ctx.rotate(d.rot);
      if (nightMix < 1) {
        ctx.globalAlpha = (d.kind > 3 ? 0.5 : 0.76) * (1 - nightMix);
        stamp(ctx, decorSprite(stage, d.kind, false), 0, 0, d.scale);
      }
      if (nightMix > 0) {
        ctx.globalAlpha = (d.kind > 3 ? 0.42 : 0.62) * nightMix;
        stamp(ctx, decorSprite(stage, d.kind, true), 0, 0, d.scale);
      }
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  private drawFence(
    snap: Readonly<GameSnapshot>, pos: number, view: { l: number; t: number; r: number; b: number }, time: number, front: boolean,
  ): void {
    const { ctx } = this;
    const { worldWidth: ww, worldHeight: wh, stageId: stage } = snap;
    const lo = Math.min(2, Math.floor(pos)) as ActId;
    const mix = pos - lo;
    const acts: Array<[ActId, number]> = mix > 0.001 && lo < 2 ? [[lo, 1], [(lo + 1) as ActId, mix]] : [[lo, 1]];
    const step = 44;
    const post = 176;

    const edge = (horizontal: boolean, fixed: number, max: number, from: number, to: number, seed: number): void => {
      const a = Math.max(0, Math.floor(from / step) * step);
      const b = Math.min(max, to + step);
      for (const [act, alpha] of acts) {
        ctx.globalAlpha = alpha;
        const puff = fencePuff(stage, act);
        for (let q = a; q <= b; q += step) {
          const i = q / step + seed;
          const j = (hash(i) - 0.5) * 9;
          const breathe = 0.86 + hash(i + 3) * 0.24 + Math.sin(time * 1.6 + i) * 0.02;
          stamp(ctx, puff, horizontal ? q : fixed + j, horizontal ? fixed + j : q, breathe);
        }
      }
      ctx.globalAlpha = 1;
      const act = (mix > 0.5 && lo < 2 ? lo + 1 : lo) as ActId;
      const pal = STAGE_PALETTES[stage][act];
      const pa = Math.max(0, Math.floor(from / post) * post);
      for (let q = pa; q < Math.min(max, to + post); q += post) {
        const e = Math.min(max, q + post);
        const m = (q + e) / 2;
        const sag = 22 + Math.sin(time * 1.3 + q) * 2.4;
        for (const [lw, col] of [[8.6, withAlpha(pal.shadow, 0.35)], [6.4, pal.ribbon], [1.8, 'rgba(255,255,255,.8)']] as const) {
          ctx.beginPath();
          if (horizontal) {
            ctx.moveTo(q, fixed + 4);
            ctx.quadraticCurveTo(m, fixed + 4 + sag, e, fixed + 4);
          } else {
            ctx.moveTo(fixed, q);
            ctx.quadraticCurveTo(fixed + (fixed > 0 ? -sag : sag), m, fixed, e);
          }
          ctx.lineWidth = lw;
          ctx.strokeStyle = col;
          ctx.stroke();
        }
      }
      for (let q = pa; q <= Math.min(max, to + post); q += post) {
        stamp(ctx, fencePost(stage, act, Math.round(q / post) + seed), horizontal ? q : fixed, horizontal ? fixed - 4 : q, 1);
      }
    };

    if (front) {
      if (view.b > wh - 60) edge(true, wh + 6, ww, view.l, view.r, 40);
      return;
    }
    if (view.t < 60) edge(true, -6, ww, view.l, view.r, 0);
    if (view.l < 60) edge(false, -6, wh, view.t, view.b, 80);
    if (view.r > ww - 60) edge(false, ww + 6, wh, view.t, view.b, 120);
  }

  private drawPlayer(snap: Readonly<GameSnapshot>, time: number, night: boolean, shadow: string, shadowA: number): void {
    const { ctx } = this;
    const p = snap.player;
    const def = CHARACTER_BY_ID[p.characterId];
    if (night) glow(ctx, p.x, p.y, 62, '#fff1d6', 0.26);
    if (snap.fever.active) {
      glow(ctx, p.x, p.y, 66, rainbowAt(time * 0.5), 0.62);
      ctx.lineWidth = 3;
      for (let i = 0; i < 7; i++) {
        const a = time * 3 + (i / 7) * TAU;
        ctx.strokeStyle = rainbowAt(i / 7);
        ctx.beginPath();
        ctx.ellipse(p.x, p.y + 6, 42, 39, 0, a, a + 0.7);
        ctx.stroke();
      }
    }
    if (p.parryHintNearby) {
      const k = 0.5 + 0.5 * Math.sin(time * 17);
      ctx.lineWidth = 5.4;
      ctx.strokeStyle = 'rgba(255,255,255,.95)';
      ellipse(ctx, p.x, p.y + 4, 46 + k * 5, 46 + k * 5);
      ctx.stroke();
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = '#ff2f8e';
      ctx.stroke();
    }
    const speed = clamp(Math.hypot(p.vx, p.vy) / def.baseSpeed, 0, 1);
    const recovering = p.invulnSec > 0 && p.dashActiveSec <= 0;
    drawCharacter(ctx, p.characterId, {
      x: p.x, y: p.y - 5, scale: (p.radius / 19) * 1.06, time, expression: p.expression, facingAngle: p.facingAngle,
      walkPhase: p.walkPhase * 1.1, speed, dashing: p.dashActiveSec > 0, hitFlash: p.hitFlash,
      alpha: recovering ? 0.72 + 0.28 * Math.sin(time * 26) : 1, shadowColor: shadow, shadowAlpha: shadowA,
    });
  }

  private drawVignette(pal: ActPalette, night: boolean): void {
    const { ctx, width: w, height: h } = this;
    const g = ctx.createRadialGradient(w / 2, h * 0.52, Math.min(w, h) * 0.5, w / 2, h * 0.52, Math.hypot(w, h) * 0.6);
    g.addColorStop(0, withAlpha(pal.vignette, 0));
    g.addColorStop(1, withAlpha(pal.vignette, night ? 0.5 : 0.24));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  /** Candy bubbles on the rim pointing at an off-screen boss, piñata or chest. */
  private drawPointers(snap: Readonly<GameSnapshot>, cam: { x: number; y: number }, time: number): void {
    const { ctx, width: w, height: h } = this;
    const targets: Array<{ x: number; y: number; draw: () => void; color: string }> = [];
    const boss = snap.boss;
    if (boss) targets.push({ x: boss.x, y: boss.y, color: '#ff8db8', draw: () => drawBossIcon(ctx, boss.kind, 0, 2, 0.2, time) });
    for (const e of snap.enemies) {
      if (e.kind === 'pinata_cake') targets.push({ x: e.x, y: e.y, color: '#ffd451', draw: () => drawEnemyIcon(ctx, 'pinata_cake', 0, 2, 0.52, time) });
    }
    for (const q of snap.pickups) {
      if (q.kind === 'chest') targets.push({ x: q.x, y: q.y, color: '#ffd451', draw: () => drawPickupIcon(ctx, 'chest', 0, 1, 0.56, q.bossChest) });
    }
    for (const t of targets.slice(0, 5)) {
      const x = t.x - cam.x + w / 2;
      const y = t.y - cam.y + h / 2;
      if (x > -14 && x < w + 14 && y > 96 && y < h + 14) continue;
      let px = clamp(x, 30, w - 30);
      const roof = snap.boss ? 198 : 142;
      let py = clamp(y, roof, h - 126);
      // Slide out from behind the corner minimap along whichever rim we are on.
      const mapFoot = roof + 104;
      if (px < 112 && py < mapFoot) {
        if (py > roof) py = mapFoot;
        else px = 112;
      }
      const a = Math.atan2(y - py, x - px);
      const k = 1 + Math.sin(time * 6) * 0.05;
      ctx.save();
      ctx.translate(px, py);
      ctx.scale(k, k);
      ctx.save();
      ctx.rotate(a);
      ctx.beginPath();
      ctx.moveTo(29, 0);
      ctx.lineTo(16, -9);
      ctx.lineTo(16, 9);
      ctx.closePath();
      paint(ctx, t.color, 2.4);
      ctx.restore();
      ellipse(ctx, 0, 0, 20, 20);
      paint(ctx, 'rgba(255,255,255,.94)', 2.6, t.color);
      t.draw();
      ctx.restore();
    }
  }

  private drawStick(snap: Readonly<GameSnapshot>, time: number): void {
    const { ctx } = this;
    const s = snap.stick;
    const mag = clamp(Math.hypot(s.dx, s.dy), 0, 1);
    ctx.save();
    ctx.translate(s.originX, s.originY);
    ctx.globalAlpha = 0.62;
    scallopPath(ctx, 0, 0, 53, 53, 16, 3, time * 0.3);
    paint(ctx, 'rgba(255,255,255,.4)', 3, '#ffffff');
    ellipse(ctx, 0, 0, 42, 42);
    paint(ctx, 'rgba(255,190,218,.36)', 2, 'rgba(255,143,184,.9)');
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU;
      heartPath(ctx, Math.cos(a) * 43, Math.sin(a) * 43, 4.4);
      ctx.fillStyle = '#ff8fb8';
      ctx.fill();
    }
    ctx.globalAlpha = 0.95;
    ctx.translate(s.currentX - s.originX, s.currentY - s.originY);
    ctx.fillStyle = withAlpha(INK, 0.2);
    ellipse(ctx, 0, 4, 25, 25);
    ctx.fill();
    ctx.scale(1 + mag * 0.05, 1 + mag * 0.05);
    ellipse(ctx, 0, 0, 24, 24);
    paint(ctx, jellyGrad(ctx, 0, 0, 26, '#ffffff', '#ffc4dc', '#ff92bd'), 2.6, '#ffffff');
    starPath(ctx, 0, 1, 10);
    paint(ctx, '#ffffff', 1.5, '#ff7fae');
    gloss(ctx, -9, -13, 5.4, 2.7, -0.5, 0.95);
    ctx.restore();
  }
}
