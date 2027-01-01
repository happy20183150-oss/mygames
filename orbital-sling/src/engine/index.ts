import type { TrackSummary } from '../shared/types';
import { compileChart } from './charts';
import { TRACKS } from './tracks';

export const TRACK_CATALOG: TrackSummary[] = TRACKS.map(track => ({
  track,
  charts: {
    drift: compileChart(track, 'drift'),
    groove: compileChart(track, 'groove'),
    overdrive: compileChart(track, 'overdrive'),
    singularity: compileChart(track, 'singularity'),
  },
}));

export function getTrackSummary(trackId: string): TrackSummary {
  return TRACK_CATALOG.find(item => item.track.id === trackId) ?? TRACK_CATALOG[0];
}

export { sampleTrajectory } from './pathBuilder';
export { OrbitalEngine } from './OrbitalEngine';
export { loadSaveData, saveSaveData, recordPlayResult } from './storage';
