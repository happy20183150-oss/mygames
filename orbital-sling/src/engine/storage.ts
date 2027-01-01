import { DEFAULT_SETTINGS, makeRecordKey, MAX_SCORE, STORAGE_KEY } from '../shared/constants';
import type { GameSettings, PlayResult, SaveData, TrackRecord } from '../shared/types';

const bounds = {
  audioOffsetMs: [-300, 300], musicVolume: [0, 1], hitsoundVolume: [0, 1],
  playbackRate: [0.75, 1.25], approachSpeed: [0.8, 1.4],
} as const;

export function mergeSettings(base: GameSettings, patch: Partial<GameSettings>): GameSettings {
  const settings = { ...base };
  for (const key of Object.keys(bounds) as Array<keyof typeof bounds>) {
    const value = patch[key];
    const [min, max] = bounds[key];
    if (typeof value === 'number' && Number.isFinite(value)) settings[key] = Math.max(min, Math.min(max, value));
  }
  for (const key of ['oneHandMode', 'noFail', 'autoplay', 'showActionHints'] as const) {
    if (typeof patch[key] === 'boolean') settings[key] = patch[key];
  }
  const mode = patch.motionFx;
  if (mode === 'full' || mode === 'reduced' || mode === 'calm') settings.motionFx = mode;
  return settings;
}

function validRecord(r: TrackRecord): boolean {
  return !!r && Number.isInteger(r.bestScore) && r.bestScore >= 0 && r.bestScore <= MAX_SCORE
    && Number.isFinite(r.bestAccuracy) && r.bestAccuracy >= 0 && r.bestAccuracy <= 100
    && ['SSS+', 'SSS', 'SS', 'S', 'A', 'B', 'C', 'F'].includes(r.bestGrade)
    && Number.isInteger(r.maxCombo) && r.maxCombo >= 0 && Number.isInteger(r.plays) && r.plays >= 0
    && typeof r.fullCombo === 'boolean' && typeof r.allPrism === 'boolean'
    && typeof r.cleared === 'boolean' && typeof r.updatedAt === 'string';
}

export function loadSaveData(): SaveData {
  const save: SaveData = { version: 1, settings: { ...DEFAULT_SETTINGS }, records: {} };
  try {
    const value = JSON.parse(globalThis.localStorage?.getItem(STORAGE_KEY) ?? 'null');
    if (value?.version !== 1) return save;
    save.settings = mergeSettings(DEFAULT_SETTINGS, value.settings ?? {});
    save.records = Object.fromEntries(Object.entries<TrackRecord>(value.records ?? {})
      .filter(([key, record]) => key.includes('::') && validRecord(record)));
  } catch {
    // Storage may be blocked by the browser, or contain a truncated save.
  }
  return save;
}

export function saveSaveData(data: SaveData): void {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Private browsing and quota limits should never interrupt a play.
  }
}

export function recordPlayResult(save: SaveData, result: PlayResult): SaveData {
  if (result.isAutoplay) return save;
  const key = makeRecordKey(result.trackId, result.difficulty);
  const old = save.records[key];
  const improved = !old || result.score > old.bestScore;
  const record: TrackRecord = {
    bestScore: improved ? result.score : old.bestScore,
    bestAccuracy: improved ? result.accuracy : old.bestAccuracy,
    bestGrade: improved ? result.grade : old.bestGrade,
    maxCombo: Math.max(result.maxCombo, old?.maxCombo ?? 0),
    fullCombo: result.isFullCombo || !!old?.fullCombo,
    allPrism: result.isAllPrism || !!old?.allPrism,
    cleared: !result.isFailed || !!old?.cleared,
    plays: (old?.plays ?? 0) + 1,
    updatedAt: result.playedAt,
  };
  return { ...save, records: { ...save.records, [key]: record } };
}
