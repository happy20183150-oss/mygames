import { describe, expect, it } from 'vitest';
import type { TeamMatchStats } from '../../src/shared/types';
import { mean, play, scenario } from './helpers';

describe('direct volley balance', () => {
  it('official 4v4: volleys happen on their own, stay rare and do not inflate the score', () => {
    const seeds = Array.from({ length: 40 }, (_, i) => 1009 + i * 7919);
    const r = play(scenario('quad_4v4'), seeds);
    const both = (k: keyof TeamMatchStats) => mean(r.map((s) => s.teamStats.A[k] + s.teamStats.B[k]));
    expect(both('score')).toBeGreaterThan(3.5);
    expect(both('score')).toBeLessThanOrEqual(7.2);
    expect(both('volleyShots')).toBeGreaterThan(0.4);
    expect(both('volleyShots')).toBeLessThan(both('flyPassesAttempted') * 0.45);
    expect(both('volleyShots')).toBeLessThan(3.5);
    expect(both('volleyGoals')).toBeGreaterThan(0);
    expect(both('volleyGoals')).toBeLessThan(both('volleyShots'));
  });
});
