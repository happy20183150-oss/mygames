import type {
  CareerAction,
  CareerActionResult,
  CareerState,
  FinanceForecast,
  PendingCareerMatch,
} from './careerTypes';
import type { MatchState } from './types';

export const CAREER_SAVE_VERSION = 1;
export const CAREER_STORAGE_KEY = 'strike_clash_career_v1';

export interface PlayerMarketInfo {
  marketValue: number;
  buyPrice: number;
  sellPrice: number;
  renewalSalary: number;
}

export interface CareerEngineApi {
  getState(): CareerState;
  subscribe(listener: (state: CareerState) => void): () => void;
  dispatch(action: CareerAction): CareerActionResult;
  /** Prepare the active official user match and load it into the live SportEngineApi. */
  prepareUserMatch(): PendingCareerMatch | null;
  /** Commit a finished live MatchState from SportEngineApi into the career world & simulate the rest of the round. */
  commitUserMatchResult(finalState: MatchState): CareerActionResult;
  /** Run the active official user match headlessly via MatchSim and commit the full round. */
  simulateUserMatchNow(): CareerActionResult;
  /** Compute current per-round & seasonal financial projection. */
  getFinanceForecast(): FinanceForecast;
  /** Estimate transfer buying price (for non-user players), selling value (for user players), and renewal salary. */
  getPlayerMarketInfo(playerId: string): PlayerMarketInfo | null;
  /** Serialize career state to JSON for persistence/backup. */
  exportSave(): string;
  /** Validate and load career state from JSON. */
  importSave(json: string): CareerActionResult;
  /** Start a brand new endless career from Season 1 Div.2. */
  newCareer(options?: { clubName?: string; shortName?: string; seed?: number }): CareerState;
}
