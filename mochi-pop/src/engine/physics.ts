import {
  ARENA_FLOOR_Y, ARENA_LEFT, ARENA_RIGHT, FEVER_MAGNET_FORCE, FEVER_MAGNET_RANGE_EXTRA,
  GRAVITY, SPAWN_Y, getCritterSpec, getDropRadius,
  type GameEvent, type MochiBody,
} from '../shared';

export const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max));
const finite = (n: number, fallback = 0) => Number.isFinite(n) ? n : fallback;
const restitution = (speed: number) => speed >= 48 ? 0.26 : 0;
const maxSpeed = 1200;

export function constrain(body: MochiBody) {
  const r = body.radius = getDropRadius(body.kind, body.tier);
  body.x = clamp(finite(body.x, (ARENA_LEFT + ARENA_RIGHT) / 2), ARENA_LEFT + r, ARENA_RIGHT - r);
  body.y = clamp(finite(body.y, SPAWN_Y), r, ARENA_FLOOR_Y - r);
  body.vx = clamp(finite(body.vx), -maxSpeed, maxSpeed);
  body.vy = clamp(finite(body.vy), -maxSpeed, maxSpeed);
  body.angularVel = clamp(finite(body.angularVel), -12, 12);
  body.angle = finite(body.angle) % (2 * Math.PI);
  body.squashX = clamp(finite(body.squashX, 1), 0.6, 1.5);
  body.squashY = clamp(finite(body.squashY, 1), 0.6, 1.5);
  body.ageSec = Math.max(0, finite(body.ageSec));
  body.justMergedSec = Math.max(0, finite(body.justMergedSec));
  body.dangerTimerSec = Math.max(0, finite(body.dangerTimerSec));
  body.blinkOffset = finite(body.blinkOffset);
}

type Bounce = Extract<GameEvent, { type: 'bounce' }>;

export class Physics {
  // Visual springs never change the collision radius or leak into state snapshots.
  private springs = new WeakMap<MochiBody, { vx: number; vy: number }>();
  private strongest?: Bounce;

  takeBounce() {
    const event = this.strongest;
    this.strongest = undefined;
    return event;
  }

  squash(b: MochiBody, amount: number) {
    b.squashX = 1 + amount;
    b.squashY = 1 - amount * 0.88;
    this.springs.delete(b);
  }

  private impact(b: MochiBody, speed: number, vertical: number) {
    if (speed < 80) return;
    const intensity = Math.min(speed / 750, 1);
    this.squash(b, (vertical >= 0.5 ? 1 : -1) * (0.05 + intensity * 0.25));
    if (!this.strongest || intensity > this.strongest.intensity) {
      this.strongest = { type: 'bounce', x: b.x, y: b.y, tier: b.tier, intensity };
    }
  }

  integrate(b: MochiBody, dt: number) {
    b.ageSec += dt;
    b.justMergedSec = Math.max(0, b.justMergedSec - dt);
    b.vy += GRAVITY * dt;
    b.vx *= Math.exp(-0.45 * dt);
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.angularVel *= Math.exp(-3 * dt);
    b.angle += b.angularVel * dt;

    if (b.squashX !== 1 || b.squashY !== 1) {
      let spring = this.springs.get(b);
      if (!spring) {
        spring = { vx: 0, vy: 0 };
        this.springs.set(b, spring);
      }
      spring.vx += (640 * (1 - b.squashX) - 25 * spring.vx) * dt;
      spring.vy += (640 * (1 - b.squashY) - 25 * spring.vy) * dt;
      b.squashX += spring.vx * dt;
      b.squashY += spring.vy * dt;
      if (Math.abs(b.squashX - 1) + Math.abs(b.squashY - 1)
          + Math.abs(spring.vx) + Math.abs(spring.vy) < 0.001) {
        b.squashX = b.squashY = 1;
        this.springs.delete(b);
      }
    }
    this.boundaries(b, dt);
  }

  boundaries(b: MochiBody, dt: number) {
    const r = b.radius;
    if ((b.x <= ARENA_LEFT + r && b.vx < 0) || (b.x >= ARENA_RIGHT - r && b.vx > 0)) {
      b.hasCollided = true;
      this.impact(b, Math.abs(b.vx), 0);
      b.vx *= -restitution(Math.abs(b.vx));
      b.vy *= 0.97;
    }
    if (b.y >= ARENA_FLOOR_Y - r && b.vy >= 0) {
      b.hasCollided = true;
      this.impact(b, b.vy, 1);
      b.vy *= -restitution(b.vy);
      b.vx *= Math.exp(-7 * dt);
      if (Math.abs(b.vx) < 0.25) b.vx = 0;
      b.angularVel += (b.vx / r - b.angularVel) * 12 * dt;
    }
    if (b.y < r && b.vy < 0) b.vy = 0;
    constrain(b);
  }

  // Return true only for a pair to be consumed by the merge pass.
  contact(a: MochiBody, b: MochiBody, fever: boolean, dt: number): boolean {
    const dx = b.x - a.x, dy = b.y - a.y;
    const rr = a.radius + b.radius;
    const attract = fever && a.tier === b.tier && a.kind === 'critter' && b.kind === 'critter';
    const range = attract ? rr + FEVER_MAGNET_RANGE_EXTRA : rr;
    const d2 = dx * dx + dy * dy;
    if (d2 > range * range) return false;
    const d = Math.sqrt(d2);
    const nx = d ? dx / d : 1, ny = d ? dy / d : 0;
    if (d > rr) {
      const pull = FEVER_MAGNET_FORCE * dt;
      a.vx += nx * pull;
      a.vy += ny * pull;
      b.vx -= nx * pull;
      b.vy -= ny * pull;
      return false;
    }
    if (a.tier === b.tier || a.kind === 'rainbow_star' || b.kind === 'rainbow_star') return true;

    a.hasCollided = b.hasCollided = true;
    const ma = getCritterSpec(a.tier).mass, mb = getCritterSpec(b.tier).mass;
    const wa = mb / (ma + mb), wb = ma / (ma + mb);
    const overlap = rr - d;
    a.x -= nx * overlap * wa;
    a.y -= ny * overlap * wa;
    b.x += nx * overlap * wb;
    b.y += ny * overlap * wb;

    const vx = a.vx - b.vx, vy = a.vy - b.vy;
    const closing = vx * nx + vy * ny;
    if (closing > 0) {
      const normal = (1 + restitution(closing)) * closing;
      const tangent = clamp((vy * nx - vx * ny) * 0.16, -0.25 * normal, 0.25 * normal);
      const ix = nx * normal - ny * tangent, iy = ny * normal + nx * tangent;
      a.vx -= ix * wa;
      a.vy -= iy * wa;
      b.vx += ix * wb;
      b.vy += iy * wb;
      a.angularVel -= tangent * wa / a.radius;
      b.angularVel -= tangent * wb / b.radius;
      this.impact(a, closing, Math.abs(ny));
      this.impact(b, closing, Math.abs(ny));
    }
    return false;
  }
}
