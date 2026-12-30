import {
  ARENA_FLOOR_Y,
  ARENA_LEFT,
  ARENA_RIGHT,
  CRITTER_CATALOG,
  type CritterMood,
  type TierId,
} from '../shared';
import { clamp, rand } from './draw-utils';

export interface DemoCritter {
  tier: TierId;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  angle: number;
  squash: number;
  squashVel: number;
  hopIn: number;
  mood: CritterMood;
  moodFor: number;
  blinkOffset: number;
}

const GRAVITY = 620;
const STEP = 1 / 90;

/**
 * Attract-mode toy box for the title screen: one of every critter, tumbling in and hopping
 * about. Purely decorative, so it keeps its own tiny circle solver and never touches the engine.
 */
export class DemoWorld {
  readonly critters: DemoCritter[];
  private acc = 0;

  constructor() {
    this.critters = CRITTER_CATALOG.map((spec, i) => ({
      tier: spec.tier,
      x: 60 + ((i * 137) % 240),
      // Heaviest first so the big ones settle at the bottom and the babies ride on top.
      y: 400 - (9 - i) * 74,
      vx: rand(-30, 30),
      vy: 0,
      radius: spec.radius * 0.94,
      angle: rand(-0.4, 0.4),
      squash: 0,
      squashVel: 0,
      hopIn: rand(1.5, 6),
      mood: 'happy',
      moodFor: 0,
      blinkOffset: i * 0.61,
    }));
  }

  /** A tap on the title jar tickles whoever is underneath. */
  poke(x: number, y: number): boolean {
    const hit = this.critters.find((c) => Math.hypot(c.x - x, c.y - y) < c.radius);
    if (!hit) return false;
    hit.vy = -230;
    hit.vx += rand(-60, 60);
    hit.squashVel += 6;
    hit.mood = 'bliss';
    hit.moodFor = 1.6;
    return true;
  }

  update(dt: number): void {
    this.acc = Math.min(this.acc + dt, 0.1);
    while (this.acc >= STEP) {
      this.acc -= STEP;
      this.tick(STEP);
    }
  }

  private tick(dt: number): void {
    for (const c of this.critters) {
      c.hopIn -= dt;
      if (c.hopIn <= 0) {
        c.hopIn = rand(3, 8);
        c.vy -= rand(110, 210) * (c.radius > 55 ? 0.55 : 1);
        c.vx += rand(-50, 50);
        c.squashVel += 3;
        c.mood = Math.random() < 0.5 ? 'excited' : 'bliss';
        c.moodFor = 1.3;
      }
      if (c.moodFor > 0 && (c.moodFor -= dt) <= 0) c.mood = 'happy';
      c.vy += GRAVITY * dt;
      c.vx *= 1 - 1.4 * dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.angle += (c.vx / c.radius) * dt * 0.8;
      c.squashVel += (-c.squash * 190 - c.squashVel * 9) * dt;
      c.squash = clamp(c.squash + c.squashVel * dt, -0.2, 0.26);
    }
    for (let pass = 0; pass < 4; pass++) {
      for (let i = 0; i < this.critters.length; i++) {
        const a = this.critters[i] as DemoCritter;
        for (let j = i + 1; j < this.critters.length; j++) collide(a, this.critters[j] as DemoCritter);
        walls(a);
      }
    }
  }
}

function collide(a: DemoCritter, b: DemoCritter): void {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = Math.hypot(dx, dy) || 0.01;
  const overlap = a.radius + b.radius - d;
  if (overlap <= 0) return;
  const nx = dx / d;
  const ny = dy / d;
  const ma = a.radius * a.radius;
  const mb = b.radius * b.radius;
  const wa = mb / (ma + mb);
  const wb = 1 - wa;
  a.x -= nx * overlap * wa * 0.8;
  a.y -= ny * overlap * wa * 0.8;
  b.x += nx * overlap * wb * 0.8;
  b.y += ny * overlap * wb * 0.8;
  const closing = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
  if (closing >= 0) return;
  const impulse = -closing * 1.18;
  a.vx -= nx * impulse * wa;
  a.vy -= ny * impulse * wa;
  b.vx += nx * impulse * wb;
  b.vy += ny * impulse * wb;
  if (closing < -70) {
    a.squashVel += Math.min(3, -closing * 0.012) * wa;
    b.squashVel += Math.min(3, -closing * 0.012) * wb;
  }
}

function walls(c: DemoCritter): void {
  if (c.x < ARENA_LEFT + c.radius) {
    c.x = ARENA_LEFT + c.radius;
    c.vx = Math.abs(c.vx) * 0.4;
  } else if (c.x > ARENA_RIGHT - c.radius) {
    c.x = ARENA_RIGHT - c.radius;
    c.vx = -Math.abs(c.vx) * 0.4;
  }
  if (c.y > ARENA_FLOOR_Y - c.radius) {
    c.y = ARENA_FLOOR_Y - c.radius;
    if (c.vy > 60) c.squashVel += Math.min(5, c.vy * 0.016);
    c.vy = c.vy > 60 ? -c.vy * 0.25 : 0;
  }
}
