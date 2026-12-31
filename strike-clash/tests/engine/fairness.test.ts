import { describe, expect, it } from 'vitest';
import { runBatchSimulation } from '../../src/engine/batch';
import { scenario } from './helpers';

describe('fairness', () => {
  it('neither side of the court is favoured in an official 4v4 mirror match', () => {
    const c = scenario('quad_4v4');
    c.teamB = structuredClone(c.teamA);
    const r = runBatchSimulation(c, 120, 31337);
    expect(r.winRateA).toBeGreaterThan(35);
    expect(r.winRateA).toBeLessThan(65);
  });
});
