import { describe, expect, it, vi } from 'vitest';
import { createSportEngine } from '../../src/engine/createSportEngine';
import { FIXED_DT } from '../../src/shared/api';
import { SHOWCASE_SCENARIOS } from '../../src/shared/presets';
import { scenario } from './helpers';

describe('determinism', () => {
  it.each(SHOWCASE_SCENARIOS.map((s) => [s.id]))('%s: same config + seed gives an identical match', (id) => {
    const a = createSportEngine(scenario(id));
    const b = createSportEngine(scenario(id));
    expect(a.simulateToEnd()).toEqual(b.simulateToEnd());
    expect(a.getMatchState().phase).toBe('finished');
  });

  it('is independent of how time is sliced', () => {
    const a = createSportEngine(scenario('quad_4v4'));
    const b = createSportEngine(scenario('quad_4v4'));
    a.stepTicks(1200);
    for (let i = 0; i < 300; i++) b.step(FIXED_DT * 4);
    expect(b.getMatchState()).toEqual(a.getMatchState());
  });

  it('different seeds diverge and restart reproduces the match', () => {
    const e = createSportEngine(scenario('quad_4v4'));
    const first = e.simulateToEnd();
    e.restartMatch(first.seed + 1);
    expect(e.simulateToEnd().events).not.toEqual(first.events);
    e.restartMatch(first.seed);
    expect(e.getMatchState().tick).toBe(0);
    expect(e.simulateToEnd()).toEqual(first);
  });

  it('never uses ambient randomness', () => {
    const spy = vi.spyOn(Math, 'random');
    createSportEngine(scenario('duo_2v2')).simulateToEnd();
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe('engine api', () => {
  it('defaults to the first showcase and clamps dt spikes', () => {
    const e = createSportEngine();
    expect(e.getMatchConfig().teamA.name).toBe(SHOWCASE_SCENARIOS[0].config.teamA.name);
    e.step(1000);
    expect(e.getMatchState().tick).toBe(15);
    e.step(Number.NaN);
    e.step(-1);
    expect(e.getMatchState().tick).toBe(15);
  });

  it('snapshots handed to consumers are never mutated afterwards', () => {
    const e = createSportEngine();
    e.stepTicks(200);
    const snap = e.getMatchState();
    const copy = structuredClone(snap);
    e.stepTicks(200);
    expect(snap).toEqual(copy);
    expect(e.getMatchState()).not.toBe(snap);
  });

  it('batch runs neither touch the live match nor notify subscribers', () => {
    const e = createSportEngine();
    e.stepTicks(300);
    const before = structuredClone(e.getMatchState());
    const config = scenario('duo_2v2');
    const frozen = structuredClone(config);
    const listener = vi.fn();
    const off = e.subscribe(listener);
    const r = e.runBatchSimulation(config, 4, 99);
    expect(listener).not.toHaveBeenCalled();
    expect(e.getMatchState()).toEqual(before);
    expect(config).toEqual(frozen);
    expect(r.winsA + r.winsB + r.draws).toBe(4);
    expect(r.matches).toHaveLength(4);
    expect(r.playerAggregates.reduce((n, p) => n + p.mvpCount, 0)).toBe(4);
    expect(e.runBatchSimulation(config, 4, 99)).toEqual(r);
    e.stepTicks(1);
    expect(listener).toHaveBeenCalledTimes(1);
    off();
    e.stepTicks(1);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
