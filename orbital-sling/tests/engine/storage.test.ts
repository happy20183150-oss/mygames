import { afterEach, expect, it, vi } from 'vitest';
import { loadSaveData, OrbitalEngine, recordPlayResult, saveSaveData, TRACK_CATALOG } from '../../src/engine';
import { DEFAULT_SETTINGS, makeRecordKey, STORAGE_KEY } from '../../src/shared/constants';

const { track, charts } = TRACK_CATALOG[0];
const key = makeRecordKey(track.id, 'drift');
const defaults = { version: 1, settings: DEFAULT_SETTINGS, records: {} };

function fakeStorage() {
  const values = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => values.get(k) ?? null,
    setItem: (k: string, value: string) => values.set(k, value),
  });
  return values;
}

function run() {
  const engine = new OrbitalEngine();
  engine.loadChart(track, charts.drift, { ...DEFAULT_SETTINGS, autoplay: true });
  engine.update(track.durationSec, 0);
  return engine.buildResult();
}

afterEach(() => vi.unstubAllGlobals());

it('returns independent defaults when storage is absent or inaccessible', () => {
  vi.stubGlobal('localStorage', undefined);
  const save = loadSaveData();
  expect(save).toEqual(defaults);
  save.settings.oneHandMode = true;
  expect(loadSaveData()).toEqual(defaults);
  expect(() => saveSaveData(save)).not.toThrow();
  const denied = () => { throw new Error('storage blocked'); };
  vi.stubGlobal('localStorage', { getItem: denied, setItem: denied });
  expect(loadSaveData()).toEqual(defaults);
  expect(() => saveSaveData(save)).not.toThrow();
});

it('round-trips settings and records under the versioned storage key', () => {
  const values = fakeStorage();
  const save = recordPlayResult(loadSaveData(), { ...run(), isAutoplay: false });
  save.settings.audioOffsetMs = 85;
  save.settings.oneHandMode = true;
  saveSaveData(save);
  expect(values.has(STORAGE_KEY)).toBe(true);
  expect(loadSaveData()).toEqual(save);
});

it('ignores malformed JSON and repairs partial or invalid data', () => {
  const values = fakeStorage();
  values.set(STORAGE_KEY, '{bad');
  expect(loadSaveData()).toEqual(defaults);
  values.set(STORAGE_KEY, JSON.stringify({
    version: 1, settings: { noFail: true, approachSpeed: 0, motionFx: 'bad', autoplay: 'yes' },
    records: { [key]: { bestScore: 'bad' } },
  }));
  expect(loadSaveData()).toEqual({ ...defaults, settings: { ...DEFAULT_SETTINGS, noFail: true, approachSpeed: 0.8 } });
});

it('keeps the strongest score and achievements, counts human plays, and excludes autoplay', () => {
  fakeStorage();
  const initial = loadSaveData();
  const auto = run();
  const human = { ...auto, isAutoplay: false };
  const low = { ...human, score: 900000, accuracy: 90, grade: 'A' as const, maxCombo: 8, isFullCombo: false, isAllPrism: false };
  expect(recordPlayResult(initial, auto)).toEqual(initial);
  const first = recordPlayResult(initial, low);
  expect(initial.records).toEqual({});
  expect(first.records[key]).toMatchObject({ bestScore: 900000, plays: 1, allPrism: false });
  expect(recordPlayResult(first, auto)).toEqual(first);
  const best = recordPlayResult(first, human);
  expect(best.records[key]).toMatchObject({ bestScore: 1000000, bestAccuracy: 100, bestGrade: 'SSS+', plays: 2, allPrism: true });
  expect(recordPlayResult(best, low).records[key]).toEqual({ ...best.records[key], plays: 3 });
});
