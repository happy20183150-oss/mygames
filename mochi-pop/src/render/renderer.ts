import {
  ARENA_FLOOR_Y,
  ARENA_HEIGHT,
  ARENA_LEFT,
  ARENA_RIGHT,
  ARENA_WIDTH,
  COMBO_WINDOW_SEC,
  DROP_COOLDOWN_SEC,
  SPARKLE_POP_MAX_TIER,
  SPAWN_Y,
  getDropRadius,
  getThemeSpec,
  type GameState,
  type HatId,
  type MochiBody,
  type ThemeSpec,
  type TierId,
} from '../shared';
import { drawCritter, drawRainbowStar } from './critters';
import { DemoWorld } from './demo';
import {
  FONT_STACK,
  TAU,
  circle,
  clamp,
  cloudPath,
  easeOutBack,
  ellipse,
  fillStroke,
  rainbowLinear,
  roundRectPath,
  sparklePath,
  withAlpha,
  type Ctx,
} from './draw-utils';
import { drawJarAmbient } from './themes';
import type { VfxEngine } from './vfx';

/** Lip of the jar. Everything above it is open sky for the cloud crane. */
const RIM_Y = 68;
/** Tall-eared drops tuck in while held so their ears stay inside the canvas. */
const HELD_SCALE: Partial<Record<TierId, number>> = { 3: 0.84, 4: 0.91 };
const INNER_R = 18;
const OUTER_R = 30;

export interface FrameInfo {
  dt: number;
  time: number;
  landingY: number;
}

export class MochiRenderer {
  private readonly ctx: Ctx | null;
  private readonly demo = new DemoWorld();
  private craneX = ARENA_WIDTH / 2;
  private craneSway = 0;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly vfx: VfxEngine,
  ) {
    this.ctx = canvas.getContext('2d');
  }

  resize(cssWidth: number, cssHeight: number, dpr: number): void {
    const ratio = clamp(dpr, 1, 3);
    const w = Math.max(1, Math.round(cssWidth * ratio));
    const h = Math.max(1, Math.round(cssHeight * ratio));
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;
  }

  pokeDemo(x: number, y: number): boolean {
    return this.demo.poke(x, y);
  }

  render(state: GameState, frame: FrameInfo): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const { canvas, vfx } = this;
    const { dt, time: t } = frame;
    const theme = getThemeSpec(state.profile.selectedTheme);
    const hat = state.profile.selectedHat;
    const isTitle = state.phase === 'title';
    const fever = !isTitle && state.feverActive;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(canvas.width / ARENA_WIDTH, 0, 0, canvas.height / ARENA_HEIGHT, 0, 0);

    ctx.save();
    const cam = vfx.getCamera();
    ctx.translate(ARENA_WIDTH / 2 + cam.x, ARENA_HEIGHT * 0.6 + cam.y);
    ctx.rotate(cam.rot);
    ctx.scale(cam.scale, cam.scale);
    ctx.translate(-ARENA_WIDTH / 2, -ARENA_HEIGHT * 0.6);

    this.drawJarBack(ctx, theme, t, fever);

    if (isTitle) {
      this.demo.update(dt);
      const order = [...this.demo.critters].reverse();
      for (const c of order) {
        drawCritter(ctx, {
          tier: c.tier,
          x: c.x,
          y: c.y,
          radius: c.radius,
          angle: c.angle,
          squashX: 1 + c.squash,
          squashY: 1 - c.squash,
          mood: c.mood,
          hatId: hat,
          timeSec: t,
          blinkOffset: c.blinkOffset,
        });
      }
    } else {
      this.drawDangerLine(ctx, state, t);
      const targeting = state.skills.sparklePopTargeting;
      const canDrop = state.phase === 'playing' && !targeting;
      if (canDrop) this.drawGuide(ctx, state, theme, frame);
      this.drawBodies(ctx, state, hat, t);
      this.drawCombo(ctx, state);
      if (state.phase !== 'gameover') this.drawCrane(ctx, state, hat, t, dt, targeting);
    }

    this.drawJarFront(ctx, theme, t, fever);
    vfx.drawWorld(ctx);
    ctx.restore();
    vfx.drawOverlay(ctx);
  }

  // --- jar ----------------------------------------------------------------

  private innerJarPath(ctx: Ctx): void {
    ctx.beginPath();
    ctx.moveTo(ARENA_LEFT, RIM_Y);
    ctx.lineTo(ARENA_RIGHT, RIM_Y);
    ctx.lineTo(ARENA_RIGHT, ARENA_FLOOR_Y - INNER_R);
    ctx.arcTo(ARENA_RIGHT, ARENA_FLOOR_Y, ARENA_RIGHT - INNER_R, ARENA_FLOOR_Y, INNER_R);
    ctx.lineTo(ARENA_LEFT + INNER_R, ARENA_FLOOR_Y);
    ctx.arcTo(ARENA_LEFT, ARENA_FLOOR_Y, ARENA_LEFT, ARENA_FLOOR_Y - INNER_R, INNER_R);
    ctx.closePath();
  }

  private drawJarBack(ctx: Ctx, theme: ThemeSpec, t: number, fever: boolean): void {
    ctx.save();
    this.innerJarPath(ctx);
    ctx.clip();
    ctx.fillStyle = theme.jarBg;
    ctx.fillRect(0, RIM_Y, ARENA_WIDTH, ARENA_HEIGHT);
    drawJarAmbient(ctx, theme.id, ARENA_WIDTH, ARENA_HEIGHT, t);
    if (fever) {
      ctx.fillStyle = rainbowLinear(ctx, 0, RIM_Y, ARENA_WIDTH, ARENA_HEIGHT, t * 0.25, 0.36);
      ctx.fillRect(0, RIM_Y, ARENA_WIDTH, ARENA_HEIGHT);
      // Slow sunburst from the bottom of the jar
      ctx.fillStyle = 'rgba(255,255,255,.2)';
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * TAU + t * 0.22;
        ctx.beginPath();
        ctx.moveTo(ARENA_WIDTH / 2, 330);
        ctx.arc(ARENA_WIDTH / 2, 330, 420, a, a + 0.3);
        ctx.closePath();
        ctx.fill();
      }
    }
    // Rounder, deeper feel towards the base
    const g = ctx.createLinearGradient(0, 380, 0, ARENA_FLOOR_Y);
    g.addColorStop(0, withAlpha(theme.jarBorder, 0));
    g.addColorStop(1, withAlpha(theme.jarBorder, 0.26));
    ctx.fillStyle = g;
    ctx.fillRect(0, 380, ARENA_WIDTH, 120);
    ctx.restore();
  }

  private drawJarFront(ctx: Ctx, theme: ThemeSpec, t: number, fever: boolean): void {
    // Glass reflections
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(255,255,255,.5)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(22, 128);
    ctx.lineTo(22, 292);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(22, 310);
    ctx.lineTo(22, 326);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,.28)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(339, 250);
    ctx.lineTo(339, 430);
    ctx.stroke();

    // Candy wall: a U-shaped band around the arena
    const wall = fever
      ? rainbowLinear(ctx, 0, ARENA_HEIGHT, ARENA_WIDTH, RIM_Y, t * 0.5)
      : theme.jarBorder;
    if (fever) {
      // Inner glow only: an outer one would be cut square by the canvas edge
      ctx.save();
      this.innerJarPath(ctx);
      ctx.clip();
      this.uPath(ctx, 8);
      ctx.strokeStyle = rainbowLinear(ctx, 0, RIM_Y, ARENA_WIDTH, ARENA_HEIGHT, -t * 0.5, 0.4 + 0.15 * Math.sin(t * 6));
      ctx.lineWidth = 26;
      ctx.stroke();
      ctx.restore();
    }
    ctx.lineCap = 'butt';
    this.uPath(ctx, 5.5);
    ctx.strokeStyle = wall;
    ctx.lineWidth = 9;
    ctx.stroke();
    this.uPath(ctx, 3.6);
    ctx.strokeStyle = 'rgba(255,255,255,.62)';
    ctx.lineWidth = 2;
    ctx.stroke();
    // Travelling candy stripes
    this.uPath(ctx, 6);
    ctx.setLineDash([9, 22]);
    ctx.lineDashOffset = fever ? -t * 46 : 0;
    ctx.strokeStyle = 'rgba(255,255,255,.34)';
    ctx.lineWidth = 7;
    ctx.stroke();
    ctx.setLineDash([]);

    // Scalloped icing along the lip
    ctx.fillStyle = 'rgba(255,255,255,.5)';
    ctx.beginPath();
    ctx.moveTo(ARENA_LEFT, RIM_Y);
    const n = 17;
    const sw = (ARENA_RIGHT - ARENA_LEFT) / n;
    for (let i = 0; i < n; i++) {
      const x = ARENA_LEFT + i * sw;
      ctx.quadraticCurveTo(x + sw / 2, RIM_Y + 15, x + sw, RIM_Y);
    }
    ctx.closePath();
    ctx.fill();
    roundRectPath(ctx, 1, RIM_Y - 8, ARENA_WIDTH - 2, 10, 5);
    ctx.fillStyle = fever ? wall : withAlpha(theme.jarBorder, 0.5);
    ctx.fill();
    roundRectPath(ctx, 7, RIM_Y - 6, ARENA_WIDTH - 14, 2.6, 1.3);
    ctx.fillStyle = 'rgba(255,255,255,.75)';
    ctx.fill();
    for (const x of [6.5, ARENA_WIDTH - 6.5]) {
      circle(ctx, x, RIM_Y - 3, 6.4);
      ctx.fillStyle = wall;
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.8)';
      circle(ctx, x - 1.8, RIM_Y - 5, 1.9);
      ctx.fill();
    }
    ctx.restore();
  }

  private uPath(ctx: Ctx, inset: number): void {
    const l = inset;
    const r = ARENA_WIDTH - inset;
    const b = ARENA_HEIGHT - inset;
    const c = OUTER_R - inset;
    ctx.beginPath();
    ctx.moveTo(l, RIM_Y);
    ctx.lineTo(l, b - c);
    ctx.arcTo(l, b, l + c, b, c);
    ctx.lineTo(r - c, b);
    ctx.arcTo(r, b, r, b - c, c);
    ctx.lineTo(r, RIM_Y);
  }

  private drawDangerLine(ctx: Ctx, s: GameState, t: number): void {
    const y = s.dangerLineY;
    const danger = s.dangerRatio;
    ctx.save();
    ctx.lineCap = 'round';
    if (danger <= 0) {
      ctx.strokeStyle = 'rgba(255,140,175,.5)';
      ctx.lineWidth = 2.4;
      ctx.setLineDash([1, 9]);
      ctx.beginPath();
      ctx.moveTo(ARENA_LEFT + 8, y);
      ctx.lineTo(ARENA_RIGHT - 8, y);
      ctx.stroke();
      ctx.restore();
      return;
    }
    const pulse = 0.6 + 0.4 * Math.sin(t * (6 + danger * 6));
    const strength = 0.35 + danger * 0.65;
    const g = ctx.createLinearGradient(0, y - 24, 0, y + 90);
    g.addColorStop(0, `rgba(255,96,112,${0.42 * strength * pulse})`);
    g.addColorStop(1, 'rgba(255,96,112,0)');
    ctx.fillStyle = g;
    ctx.fillRect(ARENA_LEFT, y - 24, ARENA_RIGHT - ARENA_LEFT, 114);
    ctx.beginPath();
    for (let x = ARENA_LEFT; x <= ARENA_RIGHT; x += 5) {
      ctx.lineTo(x, y + Math.sin(x * 0.11 + t * 7) * (1.5 + danger * 3));
    }
    ctx.strokeStyle = `rgba(255,255,255,${0.8 * pulse})`;
    ctx.lineWidth = 7;
    ctx.stroke();
    ctx.strokeStyle = `rgba(255,94,110,${0.55 + 0.45 * pulse})`;
    ctx.lineWidth = 3.6;
    ctx.stroke();
    ctx.restore();
  }

  // --- critters -----------------------------------------------------------

  private drawBodies(ctx: Ctx, s: GameState, hat: HatId, t: number): void {
    // Big ones first: a stable order that never flickers and keeps small faces visible.
    const order = [...s.bodies].sort((a, b) => b.radius - a.radius || a.id - b.id);
    if (!s.skills.sparklePopTargeting) {
      for (const b of order) this.drawBody(ctx, b, hat, t);
      return;
    }
    const eligible = (b: MochiBody): boolean => b.kind === 'critter' && b.tier <= SPARKLE_POP_MAX_TIER;
    for (const b of order) if (!eligible(b)) this.drawBody(ctx, b, hat, t);
    ctx.save();
    this.innerJarPath(ctx);
    ctx.fillStyle = 'rgba(255,246,251,.6)';
    ctx.fill();
    ctx.restore();
    for (const b of order) if (eligible(b)) this.drawBody(ctx, b, hat, t);
    for (const b of order) if (eligible(b)) this.drawTarget(ctx, b, t);
  }

  private drawBody(ctx: Ctx, b: MochiBody, hat: HatId, t: number): void {
    if (b.kind === 'rainbow_star') {
      drawRainbowStar(ctx, { ...b, timeSec: t });
      return;
    }
    if (b.justMergedSec > 0) {
      const k = clamp(b.justMergedSec / 0.45, 0, 1);
      const r = b.radius * (1.2 + (1 - k) * 0.25);
      const g = ctx.createRadialGradient(b.x, b.y, b.radius * 0.7, b.x, b.y, r);
      g.addColorStop(0, `rgba(255,255,255,${k})`);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      circle(ctx, b.x, b.y, r);
      ctx.fill();
    }
    drawCritter(ctx, { ...b, hatId: hat, timeSec: t });
  }

  private drawTarget(ctx: Ctx, b: MochiBody, t: number): void {
    const r = b.radius + 4 + Math.sin(t * 6 + b.id) * 1.6;
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.strokeStyle = 'rgba(255,255,255,.95)';
    ctx.lineWidth = 5;
    circle(ctx, 0, 0, r);
    ctx.stroke();
    ctx.rotate(t * 1.2);
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#FF5E99';
    ctx.lineWidth = 2.8;
    const seg = (TAU * r) / 12;
    ctx.setLineDash([seg * 0.55, seg * 0.45]);
    ctx.stroke();
    ctx.setLineDash([]);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU;
      sparklePath(ctx, Math.cos(a) * r, Math.sin(a) * r, 6.5);
      ctx.fillStyle = '#FFD24D';
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
    ctx.restore();
  }

  // --- crane --------------------------------------------------------------

  private drawGuide(ctx: Ctx, s: GameState, theme: ThemeSpec, { time: t, landingY }: FrameInfo): void {
    const r = getDropRadius(s.currentDrop.kind, s.currentDrop.tier);
    const x = s.craneX;
    const ready = s.dropCooldownSec <= 0;
    ctx.save();
    ctx.globalAlpha = ready ? 1 : 0.35;
    const top = SPAWN_Y + r + 8;
    const bottom = landingY - r;
    for (let y = top + ((t * 34) % 13); y < bottom; y += 13) {
      circle(ctx, x, y, 3);
      ctx.fillStyle = 'rgba(255,255,255,.95)';
      ctx.fill();
      circle(ctx, x, y, 1.8);
      ctx.fillStyle = theme.accentColor;
      ctx.fill();
    }
    const sq = Math.sin(t * 5) * 0.05;
    ellipse(ctx, x, landingY, r * (1 + sq), r * (1 - sq));
    ctx.fillStyle = withAlpha(theme.accentColor, 0.13);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.85)';
    ctx.lineWidth = 3.4;
    ctx.stroke();
    ctx.setLineDash([5, 5]);
    ctx.lineDashOffset = -t * 14;
    ctx.strokeStyle = withAlpha(theme.accentColor, 0.75);
    ctx.lineWidth = 1.7;
    ctx.stroke();
    ctx.restore();
  }

  private drawCrane(ctx: Ctx, s: GameState, hat: HatId, t: number, dt: number, idle: boolean): void {
    const dx = s.craneX - this.craneX;
    this.craneX = s.craneX;
    const target = clamp(dx / Math.max(dt, 0.004) / 900, -1, 1);
    this.craneSway += (target - this.craneSway) * Math.min(1, dt * 12);
    const sway = this.craneSway;
    const x = s.craneX;
    const cy = 16 + Math.sin(t * 2.2) * 1.6;
    const r = getDropRadius(s.currentDrop.kind, s.currentDrop.tier);
    const wait = clamp(s.dropCooldownSec / DROP_COOLDOWN_SEC, 0, 1);
    const pop = wait > 0.6 ? 0 : easeOutBack(1 - wait / 0.6);

    ctx.save();
    if (idle) ctx.globalAlpha = 0.35;
    if (pop > 0.01) {
      const stretch = Math.sin(t * 3) * 0.02;
      const item = {
        x,
        y: SPAWN_Y,
        radius: r * pop * (HELD_SCALE[s.currentDrop.tier] ?? 1),
        angle: -sway * 0.9,
        squashX: 1 - Math.abs(sway) * 0.08 + stretch,
        squashY: 1 + Math.abs(sway) * 0.08 - stretch,
        timeSec: t,
      };
      if (s.currentDrop.kind === 'rainbow_star') drawRainbowStar(ctx, item);
      else drawCritter(ctx, { ...item, tier: s.currentDrop.tier, hatId: hat });
    }

    const outline = '#8E7BA8';
    // Mitts cling to the sides of the passenger and fling open right after a drop
    const hold = Math.min(1, pop);
    for (const side of [-1, 1]) {
      const mx = x + side * (r * 0.72 + (1 - hold) * 9);
      const my = SPAWN_Y - r * 0.62 - (1 - hold) * 6;
      circle(ctx, mx, Math.max(my, cy + 7), 5);
      fillStroke(ctx, '#FFFFFF', outline, 1.5);
    }
    ctx.translate(x - sway * 4, cy);
    ctx.rotate(sway * 0.14);
    cloudPath(ctx, 0, 0, 60);
    const g = ctx.createLinearGradient(0, -18, 0, 14);
    g.addColorStop(0, '#FFFFFF');
    g.addColorStop(1, '#E6E4FF');
    ctx.lineJoin = 'round';
    fillStroke(ctx, g, outline, 1.8);
    ctx.fillStyle = 'rgba(255,150,190,.65)';
    for (const side of [-1, 1]) {
      ellipse(ctx, side * 13, 4, 3.6, 2.2);
      ctx.fill();
    }
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#5B4569';
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    for (const side of [-1, 1]) {
      ctx.moveTo(side * 8 - 2.6, 0.6);
      ctx.quadraticCurveTo(side * 8, -3.2, side * 8 + 2.6, 0.6);
    }
    ctx.moveTo(-3, 3.4);
    ctx.quadraticCurveTo(0, 6.8, 3, 3.4);
    ctx.stroke();
    ctx.restore();
  }

  private drawCombo(ctx: Ctx, s: GameState): void {
    if (s.comboCount < 2 || s.comboTimerSec <= 0) return;
    const k = clamp(s.comboTimerSec / COMBO_WINDOW_SEC, 0, 1);
    ctx.save();
    ctx.translate(28, 104);
    ctx.globalAlpha = Math.min(1, k * 4);
    roundRectPath(ctx, 0, 0, 72, 27, 13.5);
    ctx.fillStyle = 'rgba(255,255,255,.93)';
    ctx.fill();
    ctx.fillStyle = '#E8407D';
    ctx.font = `900 14px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${s.comboCount}連鎖`, 36, 11.5);
    roundRectPath(ctx, 12, 20, 48, 3.4, 1.7);
    ctx.fillStyle = '#FFE0EC';
    ctx.fill();
    roundRectPath(ctx, 12, 20, 48 * k, 3.4, 1.7);
    ctx.fillStyle = '#FF7FA8';
    ctx.fill();
    ctx.restore();
  }
}
