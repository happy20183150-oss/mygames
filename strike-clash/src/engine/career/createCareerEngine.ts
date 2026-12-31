import type { SportEngineApi } from '../../shared/api';
import type { CareerEngineApi } from '../../shared/careerApi';
import { buildCareerEngine } from './careerEngine';

/**
 * Career mode entry point. Restores `savedJson` when it is a valid save of the current version,
 * otherwise starts a brand-new Season 1 career.
 */
export function createCareerEngine(sportEngine: SportEngineApi, savedJson?: string): CareerEngineApi {
  return buildCareerEngine(sportEngine, savedJson);
}
