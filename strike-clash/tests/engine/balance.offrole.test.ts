import { describe, expect, it } from 'vitest';
import { runBatchSimulation } from '../../src/engine/batch';
import { scenario } from './helpers';

describe('mastery off role', () => {
  it('the same specialists lose their edge on characters they never practised', () => {
    const c = scenario('specialist_vs_stars');
    for (const l of c.teamA.lineup) l.player.mastery[l.characterId] = 18;
    const off = runBatchSimulation(c, 20, 4242);
    const on = runBatchSimulation(scenario('specialist_vs_stars'), 20, 4242);
    expect(on.winRateA).toBeGreaterThan(off.winRateA + 20);
  });
});
