import type { BattleState, DisguiseLoadout, GameEvent, StageDef } from '../shared';
import type { CutInCopy } from '../ui/comedyCopy';
import { clerkEye, drawClerk, type ClerkPose } from './clerks';
import {
  FONT_BODY,
  INK,
  TAU,
  burstPath,
  clamp,
  comicFont,
  focusLines,
  hash,
  ink,
  lerp,
  text,
  wrapText,
  type Ctx,
} from './draw';
import { playEventVfx } from './eventVfx';
import { drawHero, headAnchor, HERO_HEIGHT, type HeroPose } from './protagonist';
import { COUNTER_TOP, drawAmbience, drawCounter, drawDoor, drawStoreBack, type StoreLayout } from './store';

export interface SceneFrame {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type SceneView = 'title' | 'prep' | 'battle' | 'result';

export interface SceneState {
  view: SceneView;
  stage: StageDef;
  loadout: DisguiseLoadout;
  battle: BattleState | null;
  /** Result screen only */
  victory: boolean | null;
  /** Region (CSS px, canvas-relative) that must contain both actors. Null = whole canvas. */
  frame: SceneFrame | null;
}

export type PopAnchor = 'heroHead' | 'heroBelly' | 'clerkHead' | 'center' | 'top' | 'door';

export interface PopStyle {
  color: string;
  size: number;
  /** Fill colour of a spiky balloon behind the lettering */
  burst?: string;
}

interface Pop extends PopStyle {
  text: string;
  anchor: PopAnchor;
  jx: number;
  jy: number;
  rot: number;
  seed: number;
  age: number;
  life: number;
}

interface Bubble {
  who: 'hero' | 'clerk';
  text: string;
  age: number;
  life: number;
}

interface CutIn extends CutInCopy {
  color: string;
  age: number;
  life: number;
  seed: number;
}

/** How far left of his feet the hero's head can swing at full lean, in scene units. */
const HERO_LEAN = 240;
/** Units kept free left of the hero: his full lean plus room for the screen shake. */
const HERO_ROOM = HERO_LEAN + 45;
/** Units kept free right of the clerk. */
const CLERK_ROOM = 177;
/** Half the distance between the actors: tightest and roomiest. */
const SEP_MIN = 164;
const SEP_MAX = 212;
/** Minimum scene units that must stay visible around the two actors. */
const NEED_W = HERO_ROOM + SEP_MIN * 2 + CLERK_ROOM;
const NEED_H = 572;
/** Half-width of the hero's stance, used to keep his feet off the arcade pill. */
const HERO_FEET = 88;
/** Bottom-left corner of the page (CSS px) covered by the arcade portal's pill. */
const PILL_W = 140;
const PILL_H = 46;
const MAX_DPR = 2;

const SWEAT_IDLE = 22;

interface Metrics extends StoreLayout {
  s: number;
  ox: number;
  oy: number;
  frame: SceneFrame;
}

/** `fullPage`: the canvas covers the page, so the arcade pill sits on its bottom-left corner. */
function computeMetrics(w: number, h: number, frame: SceneFrame, fullPage: boolean): Metrics {
  const s = Math.max(0.05, Math.min(frame.w / NEED_W, frame.h / NEED_H));
  const slack = Math.max(0, frame.h - NEED_H * s);
  let oy = frame.y + frame.h - 20 * s - slack * 0.42;
  const spare = Math.max(0, frame.w / s - NEED_W);
  let sep = clamp(SEP_MIN + spare / 2, SEP_MIN, SEP_MAX);
  // The hero leans further out than the clerk does, so the pair sits right of centre.
  let ox = frame.x + frame.w / 2 + ((HERO_ROOM - CLERK_ROOM) / 2) * s;
  if (fullPage && frame.x < PILL_W && oy > h - PILL_H) {
    // Step the hero right of the pill as far as the clerk's side allows...
    const short = PILL_W + HERO_FEET * s - (ox - sep * s);
    if (short > 0) {
      const closer = Math.min(short, (sep - SEP_MIN) * 2 * s);
      sep -= closer / (2 * s);
      ox += closer / 2;
      ox += clamp(frame.x + frame.w - (sep + CLERK_ROOM) * s - ox, 0, short - closer);
    }
    // ...and lift the floor above it with whatever headroom is left.
    if (ox - (sep + HERO_FEET) * s < PILL_W - 1) oy = Math.max(h - PILL_H, oy - slack * 0.5);
  }
  const heroX = -sep;
  const clerkX = sep;
  return {
    s,
    ox,
    oy,
    frame,
    left: -ox / s,
    right: (w - ox) / s,
    top: -oy / s,
    bottom: (h - oy) / s,
    ceiling: -clamp(oy / s - 12, 592, 780),
    heroX,
    clerkX,
    counterX: clerkX - 212,
    doorL: heroX - 178,
    doorR: heroX + 176,
  };
}

/**
 * Self-contained manga renderer. Owns no timers or listeners: the host calls
 * `attach`, `resize`, `handleEvent` and `render`, and `detach` drops every
 * canvas reference.
 */
export class KonbiniScene {
  private canvas: HTMLCanvasElement | null = null;
  private ctx: Ctx | null = null;
  private w = 0;
  private h = 0;
  private dpr = 1;

  private back: HTMLCanvasElement | null = null;
  private backKey = '';
  private fontEpoch = 0;

  private t = 0;
  private seed = 1;
  private pops: Pop[] = [];
  private bubble: Bubble | null = null;
  private cut: CutIn | null = null;
  private shakeAmp = 0;
  private flashColor = '#ffffff';
  private flashAmt = 0;
  private focusMs = 0;
  private doorMs = 0;
  private flourishMs = 0;
  private heroJolt = 0;
  private clerkJolt = 0;
  private lastFired = new Map<string, number>();
  private lastLoadout = '';
  private lastView: SceneView | null = null;
  private readonly calm: boolean;

  constructor(reducedMotion = false) {
    this.calm = reducedMotion;
  }

  attach(canvas: HTMLCanvasElement): void {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.backKey = '';
  }

  detach(canvas?: HTMLCanvasElement): void {
    if (canvas && canvas !== this.canvas) return;
    this.canvas = null;
    this.ctx = null;
    this.back = null;
    this.backKey = '';
  }

  resize(cssW: number, cssH: number, dpr: number): void {
    if (!this.canvas) return;
    this.w = Math.max(1, Math.round(cssW));
    this.h = Math.max(1, Math.round(cssH));
    this.dpr = clamp(dpr || 1, 1, MAX_DPR);
    const pw = Math.round(this.w * this.dpr);
    const ph = Math.round(this.h * this.dpr);
    if (this.canvas.width !== pw) this.canvas.width = pw;
    if (this.canvas.height !== ph) this.canvas.height = ph;
  }

  /** Call when web fonts finish loading so cached signage is re-lettered. */
  invalidate(): void {
    this.fontEpoch += 1;
  }

  /** Drops transient effects, e.g. when a new run starts. */
  clearFx(): void {
    this.pops = [];
    this.bubble = null;
    this.cut = null;
    this.shakeAmp = 0;
    this.flashAmt = 0;
    this.focusMs = 0;
    this.flourishMs = 0;
    this.lastFired.clear();
  }

  /* ------------------------------ fx API ------------------------------ */

  nextSeed(): number {
    this.seed = (this.seed + 1) % 100000;
    return this.seed;
  }

  throttle(key: string, ms: number): boolean {
    const last = this.lastFired.get(key);
    if (last !== undefined && this.t - last < ms) return false;
    this.lastFired.set(key, this.t);
    return true;
  }

  handleEvent(ev: GameEvent, stage: StageDef): void {
    playEventVfx(this, ev, stage.id);
  }

  pop(str: string, anchor: PopAnchor, style: PopStyle): void {
    const seed = this.nextSeed();
    if (this.pops.length > 7) this.pops.shift();
    this.pops.push({
      ...style,
      text: str,
      anchor,
      jx: (hash(seed) - 0.5) * 70,
      jy: (hash(seed + 0.5) - 0.5) * 46,
      rot: (hash(seed + 0.9) - 0.5) * 0.42,
      seed,
      age: 0,
      life: 950,
    });
  }

  say(who: 'hero' | 'clerk', str: string, ms: number): void {
    if (str) this.bubble = { who, text: str, age: 0, life: ms };
  }

  cutIn(copy: CutInCopy, color: string, ms: number): void {
    this.cut = { ...copy, color, age: 0, life: ms, seed: this.nextSeed() };
  }

  shake(amount: number): void {
    if (!this.calm) this.shakeAmp = Math.min(24, Math.max(this.shakeAmp, amount));
  }

  flash(color: string, amount: number): void {
    this.flashColor = color;
    this.flashAmt = this.calm ? amount * 0.3 : amount;
  }

  focus(ms: number): void {
    this.focusMs = Math.max(this.focusMs, ms);
  }

  openDoor(): void {
    this.doorMs = 2100;
  }

  flourish(): void {
    this.flourishMs = 1300;
  }

  jolt(who: 'hero' | 'clerk'): void {
    if (who === 'hero') this.heroJolt = 1;
    else this.clerkJolt = 1;
  }

  /* ------------------------------ frame ------------------------------- */

  private advance(dt: number, frozen: boolean): void {
    if (frozen) return;
    this.t += dt;
    const step = (v: number): number => Math.max(0, v - dt);
    this.doorMs = step(this.doorMs);
    this.flourishMs = step(this.flourishMs);
    this.focusMs = step(this.focusMs);
    const decay = Math.exp(-dt / 130);
    this.shakeAmp = this.shakeAmp < 0.3 ? 0 : this.shakeAmp * decay;
    this.heroJolt *= decay;
    this.clerkJolt *= decay;
    this.flashAmt = this.flashAmt < 0.02 ? 0 : this.flashAmt * Math.exp(-dt / 110);
    for (const p of this.pops) p.age += dt;
    this.pops = this.pops.filter((p) => p.age < p.life);
    if (this.bubble && (this.bubble.age += dt) > this.bubble.life) this.bubble = null;
    if (this.cut && (this.cut.age += dt) > this.cut.life) this.cut = null;
  }

  render(state: SceneState, dtMs: number): void {
    const ctx = this.ctx;
    if (!ctx || this.w < 2 || this.h < 2) return;
    const paused = state.battle?.paused ?? false;
    this.advance(clamp(dtMs, 0, 64), paused);

    const frame = state.frame && state.frame.w > 40 && state.frame.h > 40 ? state.frame : { x: 0, y: 0, w: this.w, h: this.h };
    const M = computeMetrics(this.w, this.h, frame, frame === state.frame);

    // Battle chatter must not follow the hero home or into the dressing room.
    if (state.view !== this.lastView) {
      if (state.view === 'title' || state.view === 'prep') this.clearFx();
      this.lastView = state.view;
    }

    if (state.view === 'prep') {
      const key = `${state.loadout.head}|${state.loadout.body}|${state.loadout.prop}`;
      if (this.lastLoadout && this.lastLoadout !== key) {
        this.pops = [];
        this.pop('ジャーン!!', 'top', { color: '#facc15', size: 58 });
        this.jolt('hero');
        this.flourishMs = 700;
      }
      this.lastLoadout = key;
    } else this.lastLoadout = '';

    this.paintBack(ctx, M, state.stage);

    const hero = this.heroPose(state);
    const clerk = this.clerkPose(state);
    const mg = state.battle?.subPhase === 'minigame' ? state.battle.activeMinigame : null;

    // Never shake a fully leaning hero past the left edge.
    const roomL = Math.max(0, M.ox + (M.heroX - HERO_LEAN) * M.s);
    const sx = this.shakeAmp ? Math.max(-roomL, Math.sin(this.t * 0.09) * this.shakeAmp) : 0;
    const sy = this.shakeAmp ? Math.cos(this.t * 0.113) * this.shakeAmp * 0.7 : 0;
    const k = this.dpr * M.s;
    const unit = (): void => ctx.setTransform(k, 0, 0, k, M.ox * this.dpr + sx * this.dpr, M.oy * this.dpr + sy * this.dpr);

    unit();
    const autoDoor = state.view === 'title' ? Math.max(0, Math.sin(this.t * 0.0007 - 1.2) * 3 - 2) : 0;
    const doorP = this.doorMs > 0 ? Math.min(1, (2100 - this.doorMs) / 260, this.doorMs / 420) : 0;
    drawDoor(ctx, M, Math.max(autoDoor, doorP));
    drawAmbience(ctx, M, state.stage.clerkTheme, this.t);

    ctx.save();
    ctx.translate(M.clerkX, COUNTER_TOP - 8);
    ctx.scale(1.08, 1.08);
    drawClerk(ctx, state.stage.clerkTheme, clerk);
    ctx.restore();

    const danger = (state.battle?.suspicion ?? 0) >= 70 || state.victory === false;
    drawCounter(ctx, M, state.stage, {
      t: this.t,
      posText: danger ? '中2では?' : state.victory ? '承認!!' : mg?.kind === 'touchpanel' ? '確認中…' : '20歳以上?',
      posColor: danger ? '#ef4444' : state.victory ? '#22c55e' : '#1d4ed8',
    });

    if (mg?.kind === 'balance') this.paintWind(ctx, M, mg.windForce);

    ctx.save();
    ctx.translate(M.heroX, 0);
    drawHero(ctx, hero);
    ctx.restore();

    if (mg?.kind === 'gaze') this.paintBeam(ctx, M, state, mg.scanPos, mg.scanPos >= mg.weakSpotStart && mg.scanPos <= mg.weakSpotEnd);
    if (mg?.kind === 'voice') this.paintVoice(ctx, M, state, hero.tilt, mg.zone, mg.pitch);

    this.paintPops(ctx, M, state, hero.tilt);

    // Screen-space overlays
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.paintMoodOverlay(ctx, M, state);
    if (this.bubble && !this.cut) this.paintBubble(ctx, M, state, hero.tilt);
    if (this.cut) this.paintCutIn(ctx, M);
    if (this.flashAmt > 0) {
      ctx.globalAlpha = Math.min(0.8, this.flashAmt);
      ctx.fillStyle = this.flashColor;
      ctx.fillRect(0, 0, this.w, this.h);
      ctx.globalAlpha = 1;
    }
  }

  private paintBack(ctx: Ctx, M: Metrics, stage: StageDef): void {
    const key = [stage.id, this.w, this.h, this.dpr, M.s.toFixed(4), M.ox.toFixed(1), M.oy.toFixed(1), this.fontEpoch].join('|');
    if (this.backKey !== key || !this.back) {
      const c = this.back ?? document.createElement('canvas');
      c.width = Math.round(this.w * this.dpr);
      c.height = Math.round(this.h * this.dpr);
      const b = c.getContext('2d');
      if (!b) return;
      const k = this.dpr * M.s;
      b.setTransform(k, 0, 0, k, M.ox * this.dpr, M.oy * this.dpr);
      drawStoreBack(b, M, stage);
      this.back = c;
      this.backKey = key;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.back, 0, 0);
  }

  private heroPose(state: SceneState): HeroPose {
    const { battle: b, loadout, view } = state;
    const t = this.t;
    const f = this.flourishMs > 0 ? Math.sin(Math.min(1, this.flourishMs / 1300) * Math.PI) : 0;
    const base = {
      loadout,
      t,
      flourish: Math.max(0, f),
      jolt: this.heroJolt,
      talking: this.bubble?.who === 'hero',
    };
    if (b) {
      const mg = b.activeMinigame;
      const bal = mg?.kind === 'balance' ? mg : null;
      const finishedLose = b.subPhase === 'outro' && b.suspicion >= 100;
      return {
        ...base,
        expression: finishedLose ? 'busted' : b.protagonistExpression,
        tilt: bal ? clamp(bal.tilt, -1.1, 1.1) : Math.sin(t * 0.0016) * 0.1,
        mustachePeel: bal ? bal.mustachePeel : 0.05,
        beardDrip: clamp(b.beardDripLevel, 0, 1),
        inflation: clamp(b.suitInflation, 0, 1),
        brotherPeek: clamp(bal && bal.brotherSneezeWarningMs > 0 ? Math.max(0.9, b.brotherPeekAmount) : b.brotherPeekAmount, 0, 1),
        sweat: b.sweat,
        wind: bal ? normWind(bal.windForce) : 0,
        talking: base.talking || (mg?.kind === 'voice' && b.subPhase === 'minigame'),
      };
    }
    const lost = state.victory === false;
    const cyc = (t * 0.00016) % 1;
    const peelIdle = view === 'title' ? clamp(Math.sin(cyc * TAU) * 1.5 - 0.62, 0, 0.75) : 0.08;
    return {
      ...base,
      expression: view === 'result' ? (lost ? 'busted' : 'dandy') : view === 'title' ? (Math.sin(t * 0.0009) > 0.15 ? 'sweating' : 'cool') : 'cool',
      tilt: view === 'title' ? Math.sin(t * 0.0013) * 0.4 : view === 'prep' ? Math.sin(t * 0.0014) * 0.12 : lost ? Math.sin(t * 0.004) * 0.24 : 0,
      mustachePeel: lost ? 0.8 : peelIdle,
      beardDrip: lost ? 0.8 : 0.08,
      inflation: lost ? 0.15 : view === 'title' ? 0.8 + Math.sin(t * 0.001) * 0.2 : 1,
      brotherPeek: lost ? 1 : view === 'title' ? 0.45 + 0.45 * Math.sin(t * 0.0008) : 0.4,
      sweat: lost ? 90 : view === 'result' ? 0 : view === 'title' ? SWEAT_IDLE + 14 : 6,
      wind: view === 'title' ? peelIdle * 0.8 : 0,
    };
  }

  private clerkPose(state: SceneState): ClerkPose {
    const b = state.battle;
    const base = { t: this.t, jolt: this.clerkJolt, talking: this.bubble?.who === 'clerk' && this.bubble.age < this.bubble.life * 0.7 };
    if (b) {
      return {
        ...base,
        mood: b.clerkMood,
        stare: b.subPhase === 'minigame' && b.activeMinigame?.kind === 'gaze' ? 1 : 0,
      };
    }
    if (state.view === 'result') return { ...base, mood: state.victory ? 'impressed' : 'furious', stare: 0 };
    if (state.view === 'title') {
      const phase = Math.sin(this.t * 0.0006);
      return { ...base, mood: phase > -0.35 ? 'suspicious' : 'curious', stare: 0 };
    }
    return { ...base, mood: 'calm', stare: 0 };
  }

  /* ------------------------------ effects ------------------------------ */

  private paintWind(ctx: Ctx, M: Metrics, windForce: number): void {
    const w = normWind(windForce);
    const a = Math.abs(w);
    if (a < 0.06) return;
    const dir = Math.sign(w);
    const n = Math.round(5 + a * 14);
    ctx.lineCap = 'round';
    for (let i = 0; i < n; i += 1) {
      const p = (this.t * (0.0009 + a * 0.0012) + hash(i * 2.7)) % 1;
      const y = -90 - hash(i * 6.1) * 440;
      const x = M.heroX + dir * (-320 + p * 640);
      const len = 50 + a * 95;
      ctx.globalAlpha = Math.sin(p * Math.PI) * 0.95;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + (dir * len) / 2, y - 12, x + dir * len, y);
      if (i % 4 === 0) ctx.arc(x + dir * len, y - 12, 12, Math.PI / 2, dir > 0 ? -Math.PI : Math.PI * 2, dir > 0);
      ctx.lineWidth = 9;
      ctx.strokeStyle = 'rgba(17,24,39,.55)';
      ctx.stroke();
      ctx.lineWidth = 5;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    text(ctx, 'ビュオォ', M.heroX - dir * 150, -486, 28 + a * 18, { fill: '#ffffff', stroke: INK, lw: 9 });
  }

  private paintBeam(ctx: Ctx, M: Metrics, state: SceneState, scan: number, onSpot: boolean): void {
    const [ex, ey] = clerkEye(state.stage.clerkTheme);
    const x0 = M.clerkX + ex * 1.08;
    const y0 = COUNTER_TOP - 8 + ey * 1.08;
    const top = -HERO_HEIGHT[state.loadout.body] + 6;
    const y1 = lerp(top, -24, clamp(scan, 0, 1));
    const c = onSpot ? '34,197,94' : '239,68,68';
    const x1 = M.heroX - 92;
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, `rgba(${c},.95)`);
    g.addColorStop(1, `rgba(${c},.3)`);
    ctx.beginPath();
    ctx.moveTo(x0, y0 - 5);
    ctx.lineTo(x1, y1 - 30);
    ctx.lineTo(x1, y1 + 30);
    ctx.lineTo(x0, y0 + 5);
    ctx.closePath();
    ctx.fillStyle = g;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    // reticle on the hero
    const rx = M.heroX;
    const ry = lerp(y0, y1, (x0 - rx) / Math.max(1, x0 - x1));
    ctx.translate(rx, ry);
    ctx.rotate(this.t * 0.004);
    ctx.lineWidth = 11;
    ctx.strokeStyle = INK;
    for (let pass = 0; pass < 2; pass += 1) {
      ctx.beginPath();
      ctx.arc(0, 0, 36, 0, TAU);
      for (let i = 0; i < 4; i += 1) {
        const a = (i / 4) * TAU;
        ctx.moveTo(Math.cos(a) * 24, Math.sin(a) * 24);
        ctx.lineTo(Math.cos(a) * 52, Math.sin(a) * 52);
      }
      ctx.stroke();
      ctx.lineWidth = 6;
      ctx.strokeStyle = `rgb(${c})`;
    }
    ctx.restore();
  }

  private paintVoice(ctx: Ctx, M: Metrics, state: SceneState, tilt: number, zone: 'falsetto' | 'dandy' | 'demon', pitch: number): void {
    const [hx, hy] = headAnchor(state.loadout.body, tilt);
    const x = M.heroX + hx + 16;
    const y = hy + 42;
    const col = zone === 'falsetto' ? '#ff5fa8' : zone === 'dandy' ? '#facc15' : '#a21caf';
    for (let i = 0; i < 4; i += 1) {
      const p = (this.t * (0.0006 + pitch * 0.0012) + i / 4) % 1;
      const r = 30 + p * 190;
      ctx.globalAlpha = 1 - p;
      ctx.beginPath();
      for (let k = 0; k <= 30; k += 1) {
        const a = -0.95 + (k / 30) * 1.9;
        const wob =
          zone === 'falsetto' ? Math.sin(k * 3.1 + this.t * 0.04) * 8 : zone === 'demon' ? (k % 2 ? 11 : -11) : Math.sin(k * 0.6 + this.t * 0.006) * 3;
        const px = x + Math.cos(a) * (r + wob);
        const py = y + Math.sin(a) * (r + wob);
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ink(ctx, null, 15);
      ink(ctx, null, 8, col);
    }
    ctx.globalAlpha = 1;
  }

  private paintPops(ctx: Ctx, M: Metrics, state: SceneState, tilt: number): void {
    const [hx, hy] = headAnchor(state.loadout.body, tilt);
    const topY = Math.max(M.top + 60, -500);
    const at: Record<PopAnchor, readonly [number, number]> = {
      heroHead: [M.heroX + hx + 96, hy - 26],
      heroBelly: [M.heroX + 66, -168],
      clerkHead: [M.clerkX - 70, COUNTER_TOP - 210],
      center: [0, -330],
      top: [0, topY],
      door: [M.heroX - 80, -130],
    };
    const minX = (M.frame.x - M.ox) / M.s + 20;
    const maxX = (M.frame.x + M.frame.w - M.ox) / M.s - 20;
    const lim = (maxX - minX) / 2;
    for (const p of this.pops) {
      const [ax, ay] = at[p.anchor];
      const q = p.age / p.life;
      const inK = Math.min(1, p.age / 130);
      const scale = inK < 1 ? 0.3 + inK * 1.05 : 1.12 - Math.min(0.12, (p.age - 130) / 900);
      ctx.save();
      const font = comicFont(p.text);
      ctx.font = `900 ${p.size}px ${font}`;
      const tw = ctx.measureText(p.text).width;
      const halfW = Math.min(lim, tw / 2 + (p.burst ? 26 : 6));
      const x = clamp(ax + p.jx, minX + halfW, maxX - halfW);
      ctx.translate(x, ay + p.jy - q * 34);
      ctx.rotate(p.rot);
      const fit = Math.min(1, (lim * 1.9) / Math.max(1, tw));
      ctx.scale(scale * fit, scale * fit);
      ctx.globalAlpha = q > 0.75 ? (1 - q) * 4 : 1;
      if (p.burst) {
        burstPath(ctx, tw * 0.64 + 34, p.size * 1.15, 13, p.seed);
        ink(ctx, p.burst, 6);
      }
      // drop shadow, ink outline, fill
      text(ctx, p.text, 5, 6, p.size, { fill: INK, stroke: INK, lw: p.size * 0.26, font });
      text(ctx, p.text, 0, 0, p.size, { fill: p.color, stroke: INK, lw: p.size * 0.24, font });
      ctx.restore();
    }
  }

  private paintMoodOverlay(ctx: Ctx, M: Metrics, state: SceneState): void {
    const sus = state.battle?.suspicion ?? 0;
    const cx = M.frame.x + M.frame.w / 2;
    const cy = M.frame.y + M.frame.h * 0.5;
    const hole = Math.min(M.frame.w, M.frame.h) * 0.62;
    const tick = this.calm ? 1 : Math.floor(this.t / 70);
    if (this.focusMs > 0) {
      ctx.globalAlpha = Math.min(1, this.focusMs / 200) * 0.8;
      focusLines(ctx, this.w, this.h, cx, cy, hole * 0.82, INK, tick, 90);
      ctx.globalAlpha = 1;
    }
    if (sus >= 70) {
      const k = clamp((sus - 70) / 30, 0, 1);
      const pulse = 0.5 + 0.5 * Math.sin(this.t * 0.009);
      ctx.globalAlpha = 0.28 + k * 0.4;
      focusLines(ctx, this.w, this.h, cx, cy, hole * (1.05 - k * 0.15), '#b91c1c', tick + 40, 60);
      ctx.globalAlpha = 1;
      const g = ctx.createRadialGradient(cx, cy, hole * 0.7, cx, cy, Math.max(this.w, this.h) * 0.75);
      g.addColorStop(0, 'rgba(220,38,38,0)');
      g.addColorStop(1, `rgba(220,38,38,${(0.25 + k * 0.35) * (0.6 + pulse * 0.4)})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, this.w, this.h);
    }
  }

  private paintBubble(ctx: Ctx, M: Metrics, state: SceneState, tilt: number): void {
    const b = this.bubble;
    if (!b) return;
    const f = M.frame;
    const px = clamp(Math.round(17 * M.s + 4), 12, 21);
    ctx.font = `800 ${px}px ${FONT_BODY}`;
    // Even out line lengths so a lone trailing character never wraps by itself.
    const maxW = clamp(f.w * 0.44, 116, 280);
    const full = ctx.measureText(b.text).width;
    const count = Math.ceil(full / maxW);
    const lines = wrapText(ctx, b.text, count > 1 ? Math.min(maxW, full / count + px * 1.2) : maxW);
    const tw = Math.max(...lines.map((l) => ctx.measureText(l).width));
    const lh = px * 1.32;
    const w = tw + px * 1.7;
    const h = lines.length * lh + px * 1.05;
    const [hx, hy] = headAnchor(state.loadout.body, tilt);
    const heroTip = { x: M.ox + (M.heroX + hx + 78) * M.s, y: M.oy + (hy + 8) * M.s };
    const clerkTip = { x: M.ox + (M.clerkX + 4) * M.s, y: M.oy + (COUNTER_TOP - 268) * M.s };
    const tip = b.who === 'hero' ? heroTip : clerkTip;
    const cx = clamp(M.ox + (M.clerkX - 14) * M.s, f.x + w / 2 + 6, f.x + f.w - w / 2 - 6);
    const bottom = Math.max(f.y + h + 5, Math.min(clerkTip.y - 14, f.y + f.h * 0.5));
    const cy = bottom - h / 2;
    const pop = Math.min(1, b.age / 120);
    const fade = clamp((b.life - b.age) / 160, 0, 1);
    ctx.save();
    ctx.globalAlpha = fade;
    ctx.translate(cx, cy);
    const sc = 0.6 + pop * 0.4;
    ctx.scale(sc, sc);
    const rx = w / 2;
    const ry = h / 2;
    const tx = tip.x - cx;
    const ty = tip.y - cy;
    const lw = clamp(5 * M.s, 2.5, 4.5);
    const spiky = b.who === 'clerk' && (state.battle?.clerkMood === 'furious' || state.stage.id === 'stage-4');
    const shape = (): void => {
      if (spiky) burstPath(ctx, rx * 1.22, ry * 1.5, 16, 7);
      else {
        const r = Math.min(ry, px * 1.1);
        ctx.beginPath();
        ctx.moveTo(-rx + r, -ry);
        ctx.arcTo(rx, -ry, rx, ry, r);
        ctx.arcTo(rx, ry, -rx, ry, r);
        ctx.arcTo(-rx, ry, -rx, -ry, r);
        ctx.arcTo(-rx, -ry, rx, -ry, r);
        ctx.closePath();
      }
    };
    const tail = (): void => {
      const side = b.who === 'hero';
      ctx.beginPath();
      if (side) {
        ctx.moveTo(-rx + 5, -px * 0.45);
        ctx.lineTo(Math.min(tx, -rx - 6), clamp(ty, -ry, ry + 34));
        ctx.lineTo(-rx + 5, px * 0.45);
      } else {
        const bx = clamp(tx, -rx * 0.6, rx * 0.6);
        ctx.moveTo(bx - px * 0.5, ry - 4);
        ctx.lineTo(tx, Math.max(ty, ry + 5));
        ctx.lineTo(bx + px * 0.5, ry - 4);
      }
    };
    tail();
    ink(ctx, null, lw * 2);
    shape();
    ink(ctx, '#ffffff', lw * 2);
    shape();
    ctx.fill();
    tail();
    ctx.fill();
    lines.forEach((l, i) => text(ctx, l, 0, (i - (lines.length - 1) / 2) * lh + 1, px, { font: FONT_BODY, weight: 800 }));
    ctx.restore();
  }

  private paintCutIn(ctx: Ctx, M: Metrics): void {
    const c = this.cut;
    if (!c) return;
    const f = M.frame;
    const inP = Math.min(1, c.age / 170);
    const outP = clamp((c.life - c.age) / 170, 0, 1);
    const ease = 1 - (1 - inP) ** 3;
    const bandH = clamp(f.h * 0.38, 92, 220) * Math.min(ease, outP);
    // Low enough that both faces stay readable above the band.
    const cy = f.y + f.h * 0.76;
    const cx = f.x + f.w / 2;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-0.06);
    const far = this.w + this.h;
    ctx.beginPath();
    ctx.rect(-far, -bandH / 2, far * 2, bandH);
    ctx.fillStyle = c.color;
    ctx.fill();
    ctx.save();
    ctx.clip();
    // horizontal speed streaks
    for (let i = 0; i < 26; i += 1) {
      const y = (hash(c.seed + i) - 0.5) * bandH;
      const len = 90 + hash(c.seed + i * 3) * 320;
      const speed = 1.2 + hash(i) * 1.6;
      const x = far * 0.5 - ((c.age * speed + hash(i * 7) * far) % (far * 1.2));
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = i % 3 ? '#ffffff' : INK;
      ctx.fillRect(x, y, len, 1.5 + hash(i * 5) * 5);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(-far, -bandH / 2);
    ctx.lineTo(far, -bandH / 2);
    ctx.moveTo(-far, bandH / 2);
    ctx.lineTo(far, bandH / 2);
    ctx.stroke();

    if (outP > 0.3) {
      const slide = (1 - ease) * f.w * 0.8;
      const fit = (str: string, want: number, room: number): number => {
        ctx.font = `900 ${want}px ${comicFont(str)}`;
        return Math.min(want, (want * room) / Math.max(1, ctx.measureText(str).width));
      };
      const room = f.w * 0.88;
      const hs = fit(c.headline, clamp(f.h * 0.15, 28, 76), room);
      const ss = fit(c.sub, clamp(f.h * 0.062, 13, 28), room);
      const fs = fit(c.sfx, clamp(f.h * 0.12, 24, 64), room * 0.6);
      text(ctx, c.sfx, -slide * 1.4 - f.w * 0.17, -bandH * 0.5 - fs * 0.16, fs, { fill: '#ffffff', stroke: INK, lw: fs * 0.26 });
      text(ctx, c.headline, slide + 4, -hs * 0.12 + 5, hs, { fill: INK, stroke: INK, lw: hs * 0.24, font: comicFont(c.headline) });
      text(ctx, c.headline, slide, -hs * 0.12, hs, { fill: '#ffffff', stroke: INK, lw: hs * 0.22, font: comicFont(c.headline) });
      text(ctx, c.sub, slide * 1.3, hs * 0.5 + ss * 0.85, ss, { fill: '#fff9c4', stroke: INK, lw: ss * 0.32, font: FONT_BODY });
    }
    ctx.restore();
  }
}

/** Compresses any engine wind magnitude into roughly -1..1. */
function normWind(force: number): number {
  return Math.tanh(force * 1.4);
}
