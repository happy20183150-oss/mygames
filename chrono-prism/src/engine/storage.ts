import {
  ALL_CHANNELS, DEFAULT_SETTINGS, GRADE_ORDER, MAX_SCORE, SAVE_VERSION, STORAGE_KEY, makeRecordKey,
} from '../shared/constants';
import type { GameSettings, PlayResult, SaveData, TrackRecord } from '../shared/types';

function freshSave(): SaveData {
  return {
    version: SAVE_VERSION,
    settings: { ...DEFAULT_SETTINGS, keyBindings: { ...DEFAULT_SETTINGS.keyBindings } },
    records: {},
  };
}

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function mergeSettings(target: GameSettings, raw: Record<string, unknown>) {
  for (const key of ['audioOffsetMs', 'hiSpeed', 'hitsoundVolume', 'musicVolume', 'playbackRate'] as const) {
    const value = raw[key];
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    if (key === 'playbackRate' && value <= 0) continue;
    if (key === 'hiSpeed' && (value < 2 || value > 18)) continue;
    if ((key === 'musicVolume' || key === 'hitsoundVolume') && (value < 0 || value > 1)) continue;
    target[key] = value;
  }
  for (const key of ['autoplay', 'noFail'] as const)
    if (typeof raw[key] === 'boolean') target[key] = raw[key];
  const fx = raw.cameraFx;
  if (fx === 'static' || fx === 'full' || fx === 'reduced') target.cameraFx = fx;
  if (object(raw.keyBindings)) {
    for (const channel of ALL_CHANNELS) {
      const code = raw.keyBindings[channel];
      if (typeof code === 'string' && code.length) target.keyBindings[channel] = code;
    }
  }
}

function validRecord(record: unknown): record is TrackRecord {
  if (!object(record)) return false;
  for (const key of ['bestScore', 'bestAccuracy', 'plays', 'maxCombo']) {
    const value = record[key];
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return false;
  }
  return Number(record.bestScore) <= MAX_SCORE && Number(record.bestAccuracy) <= 100
    && GRADE_ORDER.some(grade => grade === record.bestGrade)
    && typeof record.fullCombo === 'boolean' && typeof record.allPerfect === 'boolean';
}

export function loadSaveData(): SaveData {
  const save = freshSave();
  try {
    const json = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (!json) return save;
    const raw: unknown = JSON.parse(json);
    if (!object(raw) || (raw.version !== undefined && raw.version !== SAVE_VERSION)) return save;
    if (object(raw.settings)) mergeSettings(save.settings, raw.settings);
    if (object(raw.records)) {
      const entries = Object.entries(raw.records);
      save.records = Object.fromEntries(entries.filter((entry): entry is [string, TrackRecord] => validRecord(entry[1])));
    }
  } catch {
    // Disabled storage and malformed JSON both leave a playable local session.
  }
  return save;
}

export function saveSaveData(save: SaveData): void {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(save));
  } catch {
    // Quota or privacy restrictions should never interrupt the results screen.
  }
}

// Update the in-memory save. The caller decides when to persist it. Showcases
// earn neither play counts nor records, including runs switched to manual.
export function recordPlayResult(save: SaveData, result: PlayResult): SaveData {
  if (result.isAutoplay) return save;
  const key = makeRecordKey(result.trackId, result.difficulty);
  const previous = save.records[key] ?? {
    bestScore: 0, bestAccuracy: 0, bestGrade: 'F', maxCombo: 0, plays: 0, fullCombo: false, allPerfect: false,
  };
  const record = { ...previous, plays: previous.plays + 1 };
  if (result.isCleared) {
    if (result.score > previous.bestScore) {
      record.bestScore = result.score;
      record.bestAccuracy = result.accuracy;
      record.bestGrade = result.grade;
    }
    record.maxCombo = Math.max(previous.maxCombo, result.maxCombo);
    record.fullCombo ||= result.isFullCombo;
    record.allPerfect ||= result.isAllPerfect;
  }
  save.records = { ...save.records, [key]: record };
  return save;
}
