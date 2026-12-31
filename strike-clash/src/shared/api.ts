import type {
  BalancePatch,
  BatchSimulationReport,
  CharacterId,
  EffectiveProfile,
  MatchConfig,
  MatchState,
  ProPlayer,
  TeamSide,
  TeamTactics,
} from './types';

export const FIXED_DT = 1 / 60;

export interface SportEngineApi {
  /** Return the current live match snapshot. */
  getMatchState(): MatchState;
  /** Return a deep copy of the active match configuration. */
  getMatchConfig(): MatchConfig;
  /** Subscribe to match state updates (emitted on load, restart, tactics update, batch-independent steps). */
  subscribe(listener: (state: MatchState) => void): () => void;
  /** Load a new match configuration (optionally overriding seed) and reset to kickoff. */
  loadMatch(config: MatchConfig, seed?: number): void;
  /** Restart current match config with same or specified seed. */
  restartMatch(seed?: number): void;
  /** Advance simulation by dtSeconds using internal fixed-timestep accumulator (60Hz). */
  step(dtSeconds: number): void;
  /** Advance simulation by an exact number of fixed 60Hz ticks. */
  stepTicks(ticks: number): void;
  /** Fast-forward the live match until phase === 'finished'. */
  simulateToEnd(): MatchState;
  /** Live mid-match coach tactics override (takes effect on next simulation tick). */
  updateTeamTactics(team: TeamSide, tactics: Partial<TeamTactics>): void;
  /** Compute effective performance of a human pro player piloting a specific character. */
  evaluatePlayerForCharacter(
    player: ProPlayer,
    characterId: CharacterId,
    patch?: BalancePatch,
  ): EffectiveProfile;
  /** Run headless multi-seed validation without mutating the active live match state. */
  runBatchSimulation(
    config: MatchConfig,
    matchCount: number,
    baseSeed?: number,
  ): BatchSimulationReport;
}
