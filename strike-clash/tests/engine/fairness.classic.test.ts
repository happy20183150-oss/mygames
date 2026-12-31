import { describe, expect, it } from 'vitest';
import { runBatchSimulation } from '../../src/engine/batch';
import { scenario } from './helpers';

// Separate file from the 4v4 check so both long batches run in parallel workers.
describe('fairness (3v3 comparison rules)', () => {
  it('neither side of the court is favoured in a mirror match', () => {
    const c = scenario('classic_3v3');
    c.teamB = structuredClone(c.teamA);
    const r = runBatchSimulation(c, 120, 31337);
    expect(r.winRateA).toBeGreaterThan(35);
    expect(r.winRateA).toBeLessThan(65);
  });
});
