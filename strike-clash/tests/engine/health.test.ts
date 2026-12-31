import { describe, expect, it } from 'vitest';
import { MatchSim } from '../../src/engine/matchEngine';
import { SEEDS, mean, play, scenario } from './helpers';

function assertFinite(value: unknown, path: string): void {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error(`${path} = ${value}`);
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) assertFinite(v, `${path}.${k}`);
  }
}

describe('simulation health', () => {
  it.each(['classic_3v3', 'duo_2v2', 'quad_4v4'])('%s: no NaN, nothing leaves the court, ball never stalls', (id) => {
    for (const seed of SEEDS.slice(0, 5)) {
      const m = new MatchSim(scenario(id), seed);
      const { fieldWidth: W, fieldHeight: H } = m.state.rules;
      let still = 0;
      let last = { x: 0, y: 0 };
      while (m.state.phase !== 'finished') {
        m.tick();
        const { ball, units } = m.state;
        if (m.state.tick % 30 === 0) assertFinite(m.state, 'state');
        // Ball centre may cross the goal line by at most one sub-step.
        if (ball.x < -20 || ball.x > W + 20 || ball.y < 0 || ball.y > H) throw new Error(`ball ${ball.x},${ball.y}`);
        for (const u of units) {
          if (u.x < 0 || u.x > W || u.y < 0 || u.y > H) throw new Error(`${u.id} ${u.x},${u.y}`);
          if (u.hp < 0 || u.hp > u.maxHp || u.stamina < 0) throw new Error(`${u.id} hp ${u.hp} st ${u.stamina}`);
        }
        still = m.state.phase === 'playing' && Math.hypot(ball.x - last.x, ball.y - last.y) < 0.5 ? still + 1 : 0;
        last = { x: ball.x, y: ball.y };
        // Plain throws: expect() on every tick would dominate the run time.
        if (still >= 60 * 5) throw new Error(`ball stalled at ${ball.x},${ball.y}`);
        if (m.state.vfxCues.length >= 80) throw new Error(`${m.state.vfxCues.length} vfx cues`);
        if (m.state.events.length > 80) throw new Error(`${m.state.events.length} events`);
        if (ball.z < 0 || (!ball.isLob && ball.z !== 0)) throw new Error(`ball altitude ${ball.z}`);
      }
      expect(m.state.phase).toBe('finished');
    }
  });

  it.each([['quad_4v4', 24], ['classic_3v3', 18]])('%s is lively: goals, passes, steals, saves and K.O.s in healthy ranges', (id, maxKo) => {
    const r = play(scenario(id));
    const both = (k: 'passesCompleted' | 'steals' | 'saves' | 'knockdownsDealt') =>
      mean(r.map((s) => s.teamStats.A[k] + s.teamStats.B[k]));
    const goals = mean(r.map((s) => s.scoreA + s.scoreB));
    expect(goals).toBeGreaterThanOrEqual(2);
    expect(goals).toBeLessThanOrEqual(7.5);
    expect(both('knockdownsDealt')).toBeGreaterThanOrEqual(3);
    expect(both('knockdownsDealt')).toBeLessThanOrEqual(maxKo);
    expect(both('passesCompleted')).toBeGreaterThan(15);
    expect(both('steals')).toBeGreaterThan(5);
    expect(both('saves')).toBeGreaterThan(3);
    expect(r.every((s) => s.scoreA + s.scoreB > 0)).toBe(true);
  });

  it('stats are internally consistent', () => {
    for (const s of play(scenario('quad_4v4'), SEEDS.slice(0, 8))) {
      expect(s.teamStats.A.possessionPct + s.teamStats.B.possessionPct).toBeCloseTo(100, 5);
      expect(s.goals).toHaveLength(s.scoreA + s.scoreB);
      for (const side of ['A', 'B'] as const) {
        const t = s.teamStats[side];
        const ps = Object.values(s.playerStats).filter((p) => p.team === side);
        for (const k of ['shots', 'shotsOnTarget', 'volleyShots', 'volleyGoals', 'passesAttempted', 'passesCompleted', 'flyPassesAttempted', 'flyPassesCompleted', 'aerialContestsWon', 'steals', 'saves', 'knockdownsDealt', 'perfectDodges', 'skillsUsed'] as const) {
          expect(ps.reduce((n, p) => n + p[k], 0)).toBe(t[k]);
        }
        expect(ps.reduce((n, p) => n + p.goals, 0)).toBe(t.score);
        expect(t.score).toBe(side === 'A' ? s.scoreA : s.scoreB);
        expect(t.score).toBeLessThanOrEqual(t.shotsOnTarget);
        expect(t.shotsOnTarget).toBeLessThanOrEqual(t.shots);
        expect(t.volleyShots).toBeLessThanOrEqual(t.shots);
        expect(t.volleyGoals).toBeLessThanOrEqual(t.volleyShots);
        expect(s.goals.filter((g) => g.team === side && g.isVolley)).toHaveLength(t.volleyGoals);
        expect(t.passesCompleted).toBeLessThanOrEqual(t.passesAttempted);
        expect(t.flyPassesCompleted).toBeLessThanOrEqual(t.flyPassesAttempted);
        expect(t.flyPassesAttempted).toBeLessThanOrEqual(t.passesAttempted);
        expect(t.flyPassesCompleted).toBeLessThanOrEqual(t.passesCompleted);
      }
    }
  });
});
