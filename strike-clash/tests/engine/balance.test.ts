import { describe, expect, it } from 'vitest';
import { runBatchSimulation } from '../../src/engine/batch';
import { scenario } from './helpers';

describe('mastery', () => {
  it('low-OVR specialists genuinely compete with off-role stars', () => {
    const r = runBatchSimulation(scenario('specialist_vs_stars'), 40, 4242);
    expect(r.winRateA).toBeGreaterThanOrEqual(35);
    expect(r.winsB).toBeGreaterThan(0); // stars are not helpless either
    expect(r.avgScoreA).toBeGreaterThan(r.avgScoreB * 0.7);
  });
});
