import { describe, expect, it } from 'vitest';
import { createMochiGameEngine } from '../../src/engine';
import { createRng } from '../../src/engine/rng';
import {
  ARENA_FLOOR_Y, ARENA_LEFT, ARENA_RIGHT, DROP_COOLDOWN_SEC, FIXED_DT, MAX_DT,
  MAX_SPAWN_TIER, RAINBOW_STAR_RADIUS, SPAWN_Y, createDefaultProfile, getDropRadius,
  type MochiBody,
} from '../../src/shared';
import { Arena, MemoryStorage, ticks } from './fixtures';

describe('replay and input', () => {
  it('generates stable Mulberry32 samples, including seed zero', () => {
    const sample = (seed: number) => Array.from({ length: 1000 }, createRng(seed));
    const values = sample(0);
    expect(values[0]).toBe(0.26642920868471265);
    expect(values).toEqual(sample(0));
    expect(values).not.toEqual(sample(1));
    expect(values.every(v => v >= 0 && v < 1)).toBe(true);
  });

  it('replays the entire state and event stream including skills and gacha', () => {
    function run(seed: number) {
      const game = new Arena(new MemoryStorage(), seed);
      const prize = game.rollGacha();
      const frames = [];
      for (let i = 0; i < 16; i++) {
        game.setCraneX(50 + (i * 81) % 260);
        game.dropCurrent();
        if (i % 5 === 0) game.activatePuniShake();
        frames.push([ticks(game, 30), game.getState()]);
      }
      return { prize, frames };
    }
    const first = run(12);
    expect(first).toEqual(run(12));
    expect(first).not.toEqual(run(13));
  });

  it('starts on the title, gates inputs, pauses time, and resets run stats', () => {
    const game = createMochiGameEngine({ seed: 0, storage: new MemoryStorage() });
    expect(game.getState()).toMatchObject({
      phase: 'title', profile: createDefaultProfile(), bodies: [], elapsedSec: 0,
    });
    expect(game.dropCurrent()).toBe(false);
    game.setPaused(false);
    expect(game.getState().phase).toBe('title');
    game.startNewGame();
    expect(game.dropCurrent()).toBe(true);
    game.setPaused(true);
    const paused = game.getState();
    expect(paused.phase).toBe('paused');
    expect(game.dropCurrent()).toBe(false);
    expect(game.activateRainbowStar()).toBe(false);
    expect(game.activatePuniShake()).toBe(false);
    expect(game.toggleSparklePopMode()).toBe(false);
    expect(game.tryPopAt(180, SPAWN_Y)).toBe(false);
    ticks(game, 60);
    expect(game.getState()).toEqual(paused);
    game.setPaused(false);
    game.step(FIXED_DT);
    expect(game.getState().elapsedSec).toBe(FIXED_DT);
    game.returnToTitle();
    expect(game.getState().phase).toBe('title');
    game.startNewGame();
    expect(game.getState()).toMatchObject({
      phase: 'playing', bodies: [], stats: { score: 0, totalDrops: 0 }, profile: paused.profile,
    });
  });

  it('isolates every nested object in snapshots', () => {
    const game = new Arena();
    game.dropCurrent();
    const before = game.getState(), snapshot = game.getState();
    snapshot.bodies[0].x = -90;
    snapshot.currentDrop.kind = 'rainbow_star';
    snapshot.nextDrop.tier = 9;
    snapshot.profile.discoveredTiers.push(9);
    snapshot.profile.unlockedThemes.push('soda_beach');
    snapshot.profile.unlockedHats.push('crown');
    snapshot.stats.newDiscoveriesThisRun.push(8);
    snapshot.skills.shakeCharges = 10;
    snapshot.missions[0].progress = 99;
    expect(game.getState()).toEqual(before);
  });

  it('clamps the crane on movement and drop changes and previews the first contact', () => {
    const game = new Arena();
    const { kind, tier } = game.live.currentDrop;
    const r = getDropRadius(kind, tier);
    game.setCraneX(-100);
    expect(game.live.craneX).toBe(ARENA_LEFT + r);
    game.moveCraneBy(500);
    expect(game.live.craneX).toBe(ARENA_RIGHT - r);
    game.setCraneX(NaN);
    expect(game.getLandingPreviewY()).toBe(ARENA_FLOOR_Y - r);
    game.setCraneX(180);
    game.put(2, 180, 380);
    const target = game.put(0, 200, 220);
    game.put(0, 295, 110);
    expect(game.getLandingPreviewY()).toBeCloseTo(220 - Math.sqrt((r + target.radius) ** 2 - 400));
    game.put(1, 180, SPAWN_Y + 5);
    expect(game.getLandingPreviewY()).toBe(SPAWN_Y);
    game.live.currentDrop = { kind: 'critter', tier: 0 };
    game.setCraneX(-1);
    game.activateRainbowStar();
    expect(game.live.craneX).toBe(ARENA_LEFT + RAINBOW_STAR_RADIUS);
    game.live.nextDrop = { kind: 'critter', tier: 4 };
    game.dropCurrent();
    expect(game.live.craneX).toBe(ARENA_LEFT + 38);
  });

  it('uses the queue, enforces a full cooldown and drains action events once', () => {
    const game = new Arena();
    const { nextDrop, currentDrop } = game.getState();
    expect(game.dropCurrent()).toBe(true);
    expect(game.live.bodies[0]).toMatchObject({ ...currentDrop, y: SPAWN_Y, hasCollided: false });
    expect(game.live.currentDrop).toEqual(nextDrop);
    expect(game.live.dropCooldownSec).toBe(DROP_COOLDOWN_SEC);
    expect(game.drainEvents()[0]).toMatchObject({ type: 'drop', ...currentDrop });
    expect(game.drainEvents()).toEqual([]);
    expect(ticks(game, DROP_COOLDOWN_SEC / FIXED_DT - 1)).toEqual([]);
    expect(game.dropCurrent()).toBe(false);
    game.step(FIXED_DT);
    expect(game.dropCurrent()).toBe(true);
    expect(game.step(FIXED_DT).filter(e => e.type === 'drop')).toHaveLength(1);
    expect(game.drainEvents()).toEqual([]);
    expect(game.live.stats.totalDrops).toBe(2);
  });
});

describe('fixed step physics', () => {
  it('ignores invalid time, caps large deltas, and accumulates fractional ticks', () => {
    const game = new Arena();
    const control = new Arena();
    for (const dt of [-1, 0, NaN, Infinity, -Infinity]) game.step(dt);
    expect(game.getState()).toEqual(control.getState());
    game.dropCurrent();
    control.dropCurrent();
    game.step(10);
    ticks(control, MAX_DT / FIXED_DT);
    expect(game.getState()).toEqual(control.getState());
    game.step(FIXED_DT / 2);
    expect(game.getState()).toEqual(control.getState());
    game.step(FIXED_DT / 2);
    control.step(FIXED_DT);
    expect(game.getState()).toEqual(control.getState());
  });

  it('emits one notable bounce per frame, squashes, rebounds and settles quietly', () => {
    const game = new Arena();
    const a = game.put(0, 100, 473), b = game.put(1, 240, 468);
    a.vy = 600;
    b.vy = 700;
    const events = game.step(MAX_DT);
    expect(events.filter(e => e.type === 'bounce')).toHaveLength(1);
    expect(a.squashX).toBeGreaterThan(1);
    expect(a.squashY).toBeLessThan(1);
    expect(a.vy).toBeLessThan(0);
    ticks(game, 120);
    expect(ticks(game, 120)).toEqual([]);
    expect(a).toMatchObject({ vy: 0, y: ARENA_FLOOR_Y - a.radius, squashX: 1, squashY: 1, hasCollided: true });
  });

  it('bounces off both walls and relaxes horizontal compression', () => {
    const game = new Arena();
    const left = game.put(0, ARENA_LEFT + 16);
    const right = game.put(0, ARENA_RIGHT - 16);
    left.vx = -400;
    right.vx = 400;
    expect(game.step(FIXED_DT).filter(e => e.type === 'bounce')).toHaveLength(1);
    expect(left.vx).toBeGreaterThan(0);
    expect(right.vx).toBeLessThan(0);
    expect(left.squashX).toBeLessThan(1);
    expect(right.squashY).toBeGreaterThan(1);
    ticks(game, 180);
    expect(left.squashX).toBe(1);
    expect(right.squashY).toBe(1);
  });

  it('transfers momentum and spin, moving a lighter body farther', () => {
    const game = new Arena();
    const small = game.put(0, 110), big = game.put(5, 155);
    small.vx = 200;
    small.vy = 80;
    game.step(FIXED_DT);
    expect(small.x).toBeLessThan(110 - (big.x - 155));
    expect(small.vx).toBeLessThan(0);
    expect(big.vx).toBeGreaterThan(0);
    expect(small.angularVel).not.toBe(0);
    expect(big.hasCollided).toBe(true);
    expect(small.hasCollided).toBe(true);
  });

  it('recovers nonfinite motion and exact overlaps inside the arena', () => {
    const game = new Arena();
    const bad = game.put(2);
    Object.assign(bad, { vx: Infinity, vy: NaN, x: NaN, angle: Infinity, y: -Infinity, squashX: NaN, radius: NaN });
    game.put(4, 180, SPAWN_Y);
    game.step(FIXED_DT);
    expect(game.live.bodies.every(validBody)).toBe(true);
  });

  it('keeps continuous seeded drops, merges and shakes bounded for 3600 ticks', () => {
    const game = new Arena();
    const rng = createRng(7820);
    let drops = 0, shakes = 0, merges = 0;
    for (let i = 0; i < 3600; i++) {
      if (game.live.phase === 'gameover') game.startNewGame();
      if (i % 24 === 0) {
        game.setCraneX(rng() * 420 - 30);
        if (game.dropCurrent()) drops++;
        if (game.activatePuniShake()) shakes++;
      }
      const events = game.step(FIXED_DT);
      merges += events.filter(e => e.type === 'merge').length;
      if (!game.live.bodies.every(validBody)) throw new Error('Invalid body at tick ' + i);
      expect(game.live.nextDrop.tier).toBeLessThanOrEqual(MAX_SPAWN_TIER);
    }
    expect(drops).toBe(150);
    expect(shakes).toBeGreaterThan(10);
    expect(merges).toBeGreaterThan(50);
  });
});

function validBody(b: MochiBody) {
  return Object.values(b).every(v => typeof v !== 'number' || Number.isFinite(v))
    && b.x >= ARENA_LEFT + b.radius && b.x <= ARENA_RIGHT - b.radius
    && b.y >= b.radius && b.y <= ARENA_FLOOR_Y - b.radius;
}
