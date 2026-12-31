import { FIXED_DT } from '../shared/api';
import type { SportEngineApi } from '../shared/api';
import { SHOWCASE_SCENARIOS, cloneMatchConfig } from '../shared/presets';
import type { MatchConfig, MatchState } from '../shared/types';
import { runBatchSimulation } from './batch';
import { MatchSim, snapshotState } from './matchEngine';
import { evaluatePlayerForCharacter } from './ratings';

/** Longest slice of real time one step() call may simulate (prevents spiral-of-death). */
const MAX_STEP_SEC = 0.25;

export function createSportEngine(initialConfig: MatchConfig = SHOWCASE_SCENARIOS[0].config): SportEngineApi {
  let match = new MatchSim(initialConfig);
  let accumulator = 0;
  let snapshot: MatchState | null = null;
  const listeners = new Set<(state: MatchState) => void>();

  const finished = (): boolean => match.state.phase === 'finished';
  const current = (): MatchState => (snapshot ??= snapshotState(match.state));
  const changed = (): void => {
    snapshot = null;
    if (listeners.size === 0) return;
    const s = current();
    for (const l of [...listeners]) l(s);
  };
  const advance = (ticks: number): void => {
    if (ticks <= 0 || finished()) return;
    for (let i = 0; i < ticks && !finished(); i++) match.tick();
    changed();
  };
  const load = (config: MatchConfig, seed?: number): void => {
    match = new MatchSim(config, seed ?? config.seed);
    accumulator = 0;
    changed();
  };

  return {
    getMatchState: current,
    getMatchConfig: () => cloneMatchConfig(match.config),
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    loadMatch: load,
    restartMatch: (seed) => load(match.config, seed),
    step(dtSeconds) {
      if (!Number.isFinite(dtSeconds) || dtSeconds <= 0) return;
      accumulator += Math.min(dtSeconds, MAX_STEP_SEC);
      const ticks = Math.floor(accumulator / FIXED_DT + 1e-6);
      accumulator = Math.max(0, accumulator - ticks * FIXED_DT);
      advance(ticks);
    },
    stepTicks(ticks) {
      advance(Number.isFinite(ticks) ? Math.floor(ticks) : 0);
    },
    simulateToEnd() {
      if (!finished()) {
        match.runToEnd();
        changed();
      }
      return current();
    },
    updateTeamTactics(team, tactics) {
      match.updateTactics(team, tactics);
      changed();
    },
    evaluatePlayerForCharacter,
    runBatchSimulation,
  };
}
