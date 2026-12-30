import type { TrackSummary } from '../shared/types';
import { buildAllTracks } from './tracks';
import { buildChartsForTrack } from './charts';

export { buildAllTracks, buildChartsForTrack };
export { RhythmEngine } from './RhythmEngine';
export { loadSaveData, saveSaveData, recordPlayResult } from './storage';

export const TRACK_CATALOG: TrackSummary[] = buildAllTracks().map(track => ({
  track, charts: buildChartsForTrack(track),
}));

export function getTrackSummary(id: string): TrackSummary | undefined {
  return TRACK_CATALOG.find(summary => summary.track.id === id);
}
