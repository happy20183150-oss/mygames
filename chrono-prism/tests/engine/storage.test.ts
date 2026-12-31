import { afterEach, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, SAVE_VERSION, STORAGE_KEY, makeRecordKey } from '../../src/shared/constants';
import { getTrackSummary, loadSaveData, recordPlayResult, RhythmEngine, saveSaveData } from '../../src/engine';
import type { PlayResult } from '../../src/shared/types';

afterEach(() => vi.unstubAllGlobals());

function mockStorage(json?: string) {
  const data = new Map<string, string>();
  if (json) data.set(STORAGE_KEY, json);
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
  });
  return data;
}

function result(partial: Partial<PlayResult> = {}): PlayResult {
  const { track, charts } = getTrackSummary('neon-horizon')!;
  const engine = new RhythmEngine();
  engine.loadChart(track, charts.drift, { ...DEFAULT_SETTINGS, autoplay: true });
  engine.start();
  engine.update(track.durationSec, 0);
  return { ...engine.buildResult(), isAutoplay: false, ...partial };
}

it('works without storage and does not mutate the default bindings', () => {
  vi.stubGlobal('localStorage', undefined);
  const save = loadSaveData();
  save.settings.keyBindings.lane0 = 'KeyA';
  expect(() => saveSaveData(save)).not.toThrow();
  expect(loadSaveData().settings.keyBindings.lane0).toBe('KeyD');
});

it('round-trips a custom setting, key binding and cleared record', () => {
  const data = mockStorage();
  const save = loadSaveData();
  save.settings.hiSpeed = 11.5;
  save.settings.keyBindings.slam = 'Enter';
  const play = result();
  recordPlayResult(save, play);
  saveSaveData(save);
  expect(data.has(STORAGE_KEY)).toBe(true);
  const loaded = loadSaveData();
  expect(loaded).toEqual(save);
  expect(loaded.records[makeRecordKey(play.trackId, play.difficulty)]).toEqual({
    plays: 1, bestScore: 1_000_000, bestGrade: 'SSS+', bestAccuracy: 100,
    maxCombo: play.totalNotes, fullCombo: true, allPerfect: true,
  });
});

it('repairs partial settings, ignores invalid records and handles corrupt or blocked storage', () => {
  const data = mockStorage(JSON.stringify({
    version: SAVE_VERSION,
    settings: { musicVolume: 0, autoplay: 'yes', cameraFx: 'static', keyBindings: { railL: 'KeyQ' } },
    records: { bad: { bestScore: 'NaN' } },
  }));
  expect(loadSaveData()).toEqual({
    version: SAVE_VERSION, records: {},
    settings: { ...DEFAULT_SETTINGS, musicVolume: 0, cameraFx: 'static', keyBindings: { ...DEFAULT_SETTINGS.keyBindings, railL: 'KeyQ' } },
  });
  data.set(STORAGE_KEY, '{');
  expect(loadSaveData().settings).toEqual(DEFAULT_SETTINGS);
  const blocked = () => { throw Error('storage disabled'); };
  vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked });
  expect(() => saveSaveData(loadSaveData())).not.toThrow();
});

it('rejects showcases, counts manual attempts and preserves personal achievements independently', () => {
  mockStorage();
  const save = loadSaveData();
  const show = result({ isAutoplay: true });
  recordPlayResult(save, show);
  expect(save.records).toEqual({});
  const key = makeRecordKey(show.trackId, show.difficulty);
  recordPlayResult(save, result({ score: 940000, accuracy: 94, grade: 'S', isAllPerfect: false }));
  recordPlayResult(save, show);
  expect(save.records[key]).toMatchObject({ plays: 1, bestScore: 940000, allPerfect: false });
  recordPlayResult(save, result({ score: 965000, accuracy: 96.5, grade: 'SS', maxCombo: 40, isFullCombo: false, isAllPerfect: false }));
  recordPlayResult(save, result({ isCleared: false }));
  expect(save.records[key]).toEqual({
    plays: 3, bestScore: 965000, bestAccuracy: 96.5, bestGrade: 'SS',
    maxCombo: show.totalNotes, fullCombo: true, allPerfect: false,
  });
});

it('keeps a run marked as assisted after autoplay is disabled', () => {
  const { track, charts } = getTrackSummary('neon-horizon')!;
  const engine = new RhythmEngine();
  engine.loadChart(track, charts.drift, DEFAULT_SETTINGS);
  engine.start();
  engine.updateSettings({ autoplay: true });
  engine.update(track.durationSec, 0);
  engine.updateSettings({ autoplay: false });
  expect(engine.buildResult()).toMatchObject({ isAutoplay: true, isNewRecord: false });
});
