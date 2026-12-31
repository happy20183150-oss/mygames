import { describe, expect, it } from 'vitest';
import { MatchSim } from '../../src/engine/matchEngine';
import type { MatchState } from '../../src/shared/types';
import { mean, play, scenario, withTactics } from './helpers';

describe('tactical identity', () => {
  const perMinute = (r: MatchState[], f: (s: MatchState) => number): number =>
    mean(r.map((s) => (f(s) / s.elapsedSec) * 60));
  const base = scenario('quad_4v4');

  it('tiki_taka passes far more; brawl_rush hits harder and scores more K.O.s', () => {
    const tiki = play(withTactics(base, 'tiki_taka', 'tiki_taka'));
    const brawl = play(withTactics(base, 'brawl_rush', 'brawl_rush'));
    const total = (k: 'passesCompleted' | 'damageDealt' | 'knockdownsDealt') => (s: MatchState) =>
      s.teamStats.A[k] + s.teamStats.B[k];
    // Two extra outlets lift passing for everybody in 4v4, so the gap is narrower than in 3v3.
    expect(perMinute(tiki, total('passesCompleted'))).toBeGreaterThan(perMinute(brawl, total('passesCompleted')) * 1.6);
    expect(perMinute(brawl, total('damageDealt'))).toBeGreaterThan(perMinute(tiki, total('damageDealt')) * 1.15);
    expect(perMinute(brawl, total('knockdownsDealt'))).toBeGreaterThan(perMinute(tiki, total('knockdownsDealt')) * 1.1);
  });

  it('AI intents are varied and always point inside the court', () => {
    const m = new MatchSim(base);
    const { fieldWidth: W, fieldHeight: H } = m.state.rules;
    const seen = new Set<string>();
    while (m.state.phase !== 'finished') {
      m.tick();
      for (const u of m.state.units) {
        seen.add(u.aiIntent);
        if (m.state.phase === 'playing') {
          if (u.intentTargetX < 0 || u.intentTargetX > W || u.intentTargetY < 0 || u.intentTargetY > H) {
            throw new Error(`${u.id} ${u.aiIntent} ${u.intentTargetX},${u.intentTargetY}`);
          }
        }
      }
    }
    for (const i of ['DRIBBLE', 'PASS', 'SHOOT', 'MAKE_RUN', 'PRESS_CARRIER', 'INTERCEPT', 'GOAL_GUARD', 'CHASE_BALL', 'FLY_PASS', 'AERIAL_CONTEST']) {
      expect(seen).toContain(i);
    }
  });
});
