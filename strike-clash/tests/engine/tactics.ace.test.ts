import { describe, expect, it } from 'vitest';
import { play, scenario, withTactics } from './helpers';

describe('ace focus', () => {
  const base = scenario('quad_4v4');

  it.each([0, 1])('protect_ace funnels possession and goals to ace slot %i', (slot) => {
    const share = (ace: number | null) => {
      const c = withTactics(base, 'protect_ace', 'balanced');
      c.teamA.tactics.aceSlotIndex = ace;
      const r = play(c);
      const sum = (id: string, k: 'possessionSec' | 'goals') => r.reduce((n, s) => n + s.playerStats[id][k], 0);
      const team = (k: 'possessionSec' | 'goals') => ['A0', 'A1', 'A2', 'A3'].reduce((n, id) => n + sum(id, k), 0);
      return { touch: sum(`A${slot}`, 'possessionSec') / team('possessionSec'), goal: sum(`A${slot}`, 'goals') / team('goals') };
    };
    const on = share(slot);
    const off = share(null);
    expect(on.touch).toBeGreaterThan(off.touch + 0.05);
    expect(on.goal).toBeGreaterThan(off.goal);
  });
});
