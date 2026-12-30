import { describe, expect, it } from 'vitest';
import {
  ARENA_FLOOR_Y, ARENA_LEFT, COMBO_WINDOW_SEC, DANGER_GRACE_SEC, FEVER_DURATION_SEC,
  FEVER_MAGNET_RANGE_EXTRA, FEVER_MULTIPLIER, FIXED_DT, MIRACLE_BIG_BANG_SCORE,
  MIRACLE_BIG_BANG_STARS, RAINBOW_STAR_MAX_CHARGES, RAINBOW_STAR_SCORE_STEP,
  SHAKE_COOLDOWN_DROPS, SHAKE_MAX_CHARGES, SPAWN_Y, SPARKLE_POP_BONUS_STARS,
  SPARKLE_POP_INITIAL_CHARGES, getCritterSpec,
} from '../../src/shared';
import { Arena, MemoryStorage, ticks } from './fixtures';

describe('merge resolution', () => {
  it('consumes a contacting pair once, leaving the third body intact', () => {
    const game = new Arena();
    game.put(0, 148);
    game.put(0, 180);
    const survivor = game.put(0, 212);
    const events = game.step(FIXED_DT);
    expect(events.filter(e => e.type === 'merge')).toHaveLength(1);
    expect(game.live.bodies).toHaveLength(2);
    expect(game.live.bodies).toContain(survivor);
    const child = game.live.bodies.find(b => b.tier === 1)!;
    expect(child).toMatchObject({ x: 164, hasCollided: true, mood: 'bliss' });
    expect(child.vy).toBeLessThan(-70);
    expect(child.squashX).toBeGreaterThan(1.2);
    expect(child.squashY).toBeLessThan(0.8);
    expect(child.justMergedSec).toBeCloseTo(0.44, 2);
    expect(game.live.stats.totalMerges).toBe(1);
    expect(game.drainEvents()).toEqual([]);
  });

  it('clamps the upgraded radius on both wall and floor', () => {
    const game = new Arena();
    game.put(3, ARENA_LEFT + 32, ARENA_FLOOR_Y - 32);
    game.put(3, ARENA_LEFT + 32, ARENA_FLOOR_Y - 32);
    const merge = game.step(FIXED_DT).find(e => e.type === 'merge');
    expect(merge).toMatchObject({ x: ARENA_LEFT + 38, y: ARENA_FLOOR_Y - 38, toTier: 4 });
  });

  it('chains new children on subsequent substeps and expires the combo window exactly', () => {
    const game = new Arena();
    game.put(0, 160);
    game.put(0, 180);
    game.put(1, 190);
    const merges = game.step(FIXED_DT).filter(e => e.type === 'merge');
    expect(merges).toMatchObject([
      { fromTier: 0, toTier: 1, combo: 1, points: 10, isWildcard: false },
      { fromTier: 1, toTier: 2, combo: 2, points: Math.round(25 * 1.35) },
    ]);
    expect(game.live.stats).toMatchObject({ score: 44, displayCombo: 2, maxCombo: 2 });
    expect(game.live.profile.bestCombo).toBe(2);
    ticks(game, Math.round(COMBO_WINDOW_SEC / FIXED_DT) - 1);
    expect(game.live.stats.displayCombo).toBe(2);
    game.step(FIXED_DT);
    expect(game.live.stats.displayCombo).toBe(0);
    expect(game.pair(2).find(e => e.type === 'merge')).toMatchObject({ combo: 1, points: 50 });
    expect(game.live.stats.maxCombo).toBe(2);
  });

  for (const tier of [0, 1, 2, 3, 4, 5, 6, 7, 8] as const) {
    it('upgrades tier ' + tier + ' with the wildcard in either order', () => {
      for (const first of [true, false]) {
        const game = new Arena();
        const events = first ? game.pair('star', tier) : game.pair(tier, 'star');
        expect(events.find(e => e.type === 'merge')).toMatchObject({
          fromTier: tier, toTier: tier + 1, isWildcard: true, points: getCritterSpec(tier).mergeScore,
        });
        expect(game.live.bodies).toMatchObject([{ tier: tier + 1, kind: 'critter' }]);
        expect(game.live.feverGauge).toBe(getCritterSpec(tier).feverGain);
      }
    });
  }

  it.each([9, 'star'] as const)('explodes tier 9 with %s and pushes neighbors outward', second => {
    const game = new Arena();
    game.put(9, 100);
    game.put(second, 195);
    const neighbor = game.put(1, 256, 130);
    const events = game.step(FIXED_DT);
    expect(events.find(e => e.type === 'miracle_big_bang')).toMatchObject({
      points: MIRACLE_BIG_BANG_SCORE, bonusStars: MIRACLE_BIG_BANG_STARS,
    });
    expect(game.live.bodies).toEqual([neighbor]);
    expect(neighbor.vx).toBeGreaterThan(0);
    expect(neighbor.vy).toBeLessThan(0);
    expect(game.live.stats).toMatchObject({
      score: MIRACLE_BIG_BANG_SCORE, starsEarnedThisRun: MIRACLE_BIG_BANG_STARS, totalMerges: 1,
    });
  });

  it('consumes two stars with their distinct bonus', () => {
    const game = new Arena();
    expect(game.pair('star')).toMatchObject([{ type: 'miracle_big_bang', points: 300, bonusStars: 10 }]);
    expect(game.live.bodies).toHaveLength(0);
    expect(game.live.stats).toMatchObject({ score: 300, starsEarnedThisRun: 10 });
    expect(game.live.feverGauge).toBe(25);
  });
});

describe('Fever', () => {
  it('charges on merges, boosts the next merge, then pays the pool exactly once', () => {
    const game = new Arena();
    for (let i = 0; i < 3; i++) game.pair(8);
    expect(game.live.feverGauge).toBe(78);
    const start = game.pair(8);
    expect(start.find(e => e.type === 'merge')).toMatchObject({ isFever: false });
    expect(start.find(e => e.type === 'fever_start')).toEqual({ type: 'fever_start', durationSec: FEVER_DURATION_SEC });
    expect(game.live).toMatchObject({ feverGauge: 100, feverActive: true, stats: { feverCount: 1 } });
    const expected = Math.round(150 * 2.4 * FEVER_MULTIPLIER);
    expect(game.pair(4).find(e => e.type === 'merge')).toMatchObject({
      isFever: true, combo: 5, points: expected,
    });
    const pool = game.live.feverBonusPool;
    expect(pool).toBeGreaterThan(0);
    const { score, starsEarnedThisRun } = game.getState().stats;
    ticks(game, Math.round(FEVER_DURATION_SEC / FIXED_DT) - 2);
    expect(game.live.feverActive).toBe(true);
    expect(game.step(FIXED_DT)).toContainEqual({ type: 'fever_end', bonusPoints: pool, bonusStars: 8 });
    expect(game.live).toMatchObject({
      feverActive: false, feverRemainingSec: 0, feverGauge: 0, feverBonusPool: 0,
      stats: { score: score + pool, starsEarnedThisRun: starsEarnedThisRun + 8 },
    });
    expect(ticks(game, 30)).toEqual([]);
  });

  it('pulls only nearby matching critters together, even on the floor', () => {
    const game = new Arena();
    const a = game.put(0, 45, 474), b = game.put(0, 110, 474);
    const far = game.put(0, 145 + FEVER_MAGNET_RANGE_EXTRA, 474);
    const other = game.put(1, 245, 469);
    game.step(FIXED_DT);
    expect(a.vx).toBe(0);
    game.live.feverActive = true;
    game.live.feverRemainingSec = FEVER_DURATION_SEC;
    game.step(FIXED_DT);
    expect(a.vx).toBeGreaterThan(0);
    expect(b.vx).toBeLessThan(0);
    expect(far.vx).toBe(0);
    expect(other.vx).toBe(0);
    expect(other.mood).toBe('bliss');
    expect(ticks(game, 120).some(e => e.type === 'merge')).toBe(true);
  });
});

describe('skills', () => {
  it('arms only once, uses the next drop and recharges across multiple score steps', () => {
    const game = new Arena();
    const next = game.getState().nextDrop;
    expect(game.activateRainbowStar()).toBe(true);
    expect(game.activateRainbowStar()).toBe(false);
    expect(game.live.currentDrop).toEqual({ kind: 'rainbow_star', tier: 0 });
    expect(game.drainEvents()).toEqual([{ type: 'skill_rainbow_armed' }]);
    game.dropCurrent();
    expect(game.live.bodies[0].kind).toBe('rainbow_star');
    expect(game.live.currentDrop).toEqual(next);
    expect(game.activateRainbowStar()).toBe(false);
    game.pair(9);
    expect(game.live.skills).toMatchObject({
      rainbowStarCharges: RAINBOW_STAR_MAX_CHARGES, rainbowStarNextScore: RAINBOW_STAR_SCORE_STEP * 5,
    });
    expect(game.activateRainbowStar()).toBe(true);
    expect(game.activateRainbowStar()).toBe(false);
    expect(game.live.skills.rainbowStarCharges).toBe(1);
  });

  it('shakes every body, recharges on successful drops only, and caps charges', () => {
    const game = new Arena();
    game.put(1);
    game.put(4, 60);
    expect(game.activatePuniShake()).toBe(true);
    for (const b of game.live.bodies) {
      expect(b.vy).toBeLessThan(0);
      expect(b.vx).not.toBe(0);
      expect(b.squashX).toBeGreaterThan(1);
    }
    expect(game.activatePuniShake()).toBe(false);
    expect(game.drainEvents()).toEqual([{ type: 'skill_shake' }]);
    for (let i = 1; i <= SHAKE_COOLDOWN_DROPS * 3; i++) {
      game.setCraneX(45 + (i * 87) % 270);
      expect(game.dropCurrent()).toBe(true);
      expect(game.dropCurrent()).toBe(false);
      expect(game.live.skills.shakeCooldownDrops).toBe(SHAKE_COOLDOWN_DROPS - i % SHAKE_COOLDOWN_DROPS);
      expect(game.live.skills.shakeCharges).toBe(Math.min(SHAKE_MAX_CHARGES, Math.floor(i / SHAKE_COOLDOWN_DROPS)));
      ticks(game, 24);
    }
  });

  it('requires targeting, filters tiers and stars, and accepts the inclusive hit margin', () => {
    const game = new Arena();
    const high = game.put(5, 60), star = game.put('star', 300);
    game.put(4, 170);
    expect(game.live.skills.sparklePopCharges).toBe(SPARKLE_POP_INITIAL_CHARGES);
    expect(game.tryPopAt(170, 250)).toBe(false);
    expect(game.toggleSparklePopMode()).toBe(true);
    expect(game.tryPopAt(60, 250)).toBe(false);
    expect(game.tryPopAt(300, 250)).toBe(false);
    expect(game.tryPopAt(219, 250)).toBe(false);
    expect(game.live.skills.sparklePopTargeting).toBe(true);
    expect(game.tryPopAt(218, 250)).toBe(true);
    expect(game.live.bodies).toEqual([high, star]);
    expect(game.live.skills.sparklePopTargeting).toBe(false);
    expect(game.live.stats.starsEarnedThisRun).toBe(SPARKLE_POP_BONUS_STARS);
    expect(game.drainEvents()).toMatchObject([{ type: 'skill_pop', tier: 4, bonusStars: SPARKLE_POP_BONUS_STARS }]);
    const farther = game.put(1, 150);
    game.put(0, 190);
    game.toggleSparklePopMode();
    expect(game.tryPopAt(174, 250)).toBe(true);
    expect(game.live.bodies).toContain(farther);
    expect(game.toggleSparklePopMode()).toBe(false);
  });
});

describe('danger and mood', () => {
  it('ignores airborne and young bodies, warns near the line, and decays smoothly', () => {
    const game = new Arena();
    const b = game.put(0, 140, SPAWN_Y);
    b.ageSec = 1;
    game.step(FIXED_DT);
    expect(b.dangerTimerSec).toBe(0);
    expect(b.mood).toBe('happy');
    b.ageSec = 0;
    b.hasCollided = true;
    game.step(FIXED_DT);
    expect(b.dangerTimerSec).toBe(0);
    expect(b.mood).toBe('nervous');
    b.ageSec = 1;
    b.dangerTimerSec = 1;
    expect(game.step(FIXED_DT)).toMatchObject([{ type: 'danger_warning' }]);
    expect(game.step(FIXED_DT)).toEqual([]);
    const timer = b.dangerTimerSec;
    b.y = 300;
    game.put(0, 190, 300);
    game.step(FIXED_DT);
    expect(b.mood).toBe('excited');
    expect(b.dangerTimerSec).toBeCloseTo(timer - FIXED_DT * 1.8);
    b.justMergedSec = 0.2;
    game.step(FIXED_DT);
    expect(b.mood).toBe('bliss');
  });

  it('waits the full grace period, then persists the run once and freezes the board', () => {
    const storage = new MemoryStorage();
    const game = new Arena(storage);
    game.pair(1);
    game.pair(2);
    game.live.bodies = [];
    // A stable column of alternating tiers with its top above the danger line.
    let floor = ARENA_FLOOR_Y;
    for (const tier of [4, 5, 4, 5, 4] as const) {
      const r = getCritterSpec(tier).radius;
      const b = game.put(tier, 180, floor - r);
      b.ageSec = 1;
      b.hasCollided = true;
      floor -= 2 * r;
    }
    const before = ticks(game, Math.round(DANGER_GRACE_SEC / FIXED_DT) - 1);
    expect(before.filter(e => e.type === 'danger_warning')).toHaveLength(2);
    expect(game.live.phase).toBe('playing');
    const { score, starsEarnedThisRun } = game.getState().stats;
    expect(game.step(FIXED_DT)).toContainEqual({
      type: 'game_over', isNewBest: true, score, starsEarned: starsEarnedThisRun + 5,
    });
    const final = game.getState();
    expect(final).toMatchObject({
      phase: 'gameover', dangerRatio: 1,
      profile: { lifetimeGames: 1, lifetimeMerges: 2, bestCombo: 2, bestScore: score },
    });
    expect(ticks(game, 120)).toEqual([]);
    expect(game.getState()).toEqual(final);
    expect(new Arena(storage).live.profile).toEqual(final.profile);
  });
});
