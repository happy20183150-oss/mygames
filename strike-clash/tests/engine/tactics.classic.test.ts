import { describe, expect, it } from 'vitest';
import type { MatchState } from '../../src/shared/types';
import { mean, play, scenario, withTactics } from './helpers';

describe('tactical identity (3v3 comparison rules)', () => {
  const perMinute = (r: MatchState[], f: (s: MatchState) => number): number =>
    mean(r.map((s) => (f(s) / s.elapsedSec) * 60));
  const base = scenario('classic_3v3');

  it('tiki_taka passes far more; brawl_rush hits harder and scores more K.O.s', () => {
    const tiki = play(withTactics(base, 'tiki_taka', 'tiki_taka'));
    const brawl = play(withTactics(base, 'brawl_rush', 'brawl_rush'));
    const total = (k: 'passesCompleted' | 'damageDealt' | 'knockdownsDealt') => (s: MatchState) =>
      s.teamStats.A[k] + s.teamStats.B[k];
    expect(perMinute(tiki, total('passesCompleted'))).toBeGreaterThan(perMinute(brawl, total('passesCompleted')) * 2);
    expect(perMinute(brawl, total('damageDealt'))).toBeGreaterThan(perMinute(tiki, total('damageDealt')) * 1.15);
    expect(perMinute(brawl, total('knockdownsDealt'))).toBeGreaterThan(perMinute(tiki, total('knockdownsDealt')) * 1.1);
  });
});
