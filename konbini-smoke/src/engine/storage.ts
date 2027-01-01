import {
  ALL_DISGUISE_ITEMS, ENDINGS, INITIAL_UNLOCKED_ITEMS, SAVE_STORAGE_KEY, STAGES,
} from '../shared/catalog';
import type { RankGrade, SaveData, StorageLike } from '../shared/types';

export const GRADES: RankGrade[] = ['F', 'C', 'B', 'A', 'S', 'SS', 'SSS'];

export function defaultSave(): SaveData {
  return {
    version: 1, clearedStages: [], stageBestRanks: {}, stageBestScores: {},
    endlessBestScore: 0, endlessBestStores: 0, unlockedEndings: [],
    unlockedItems: [...INITIAL_UNLOCKED_ITEMS], muted: false, totalRuns: 0, totalWins: 0,
  };
}

export function browserStorage(): StorageLike | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

function counter(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

function knownIds<T extends string>(raw: unknown, catalog: readonly { id: T }[]): T[] {
  if (!Array.isArray(raw)) return [];
  const valid = new Set(catalog.map(entry => entry.id));
  return [...new Set(raw.filter((id): id is T => valid.has(id)))];
}

export function readSave(storage?: StorageLike): SaveData {
  const save = defaultSave();
  try {
    const raw = JSON.parse(storage?.getItem(SAVE_STORAGE_KEY) ?? 'null');
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return save;
    save.muted = raw.muted === true;
    save.totalWins = counter(raw.totalWins);
    save.totalRuns = Math.max(save.totalWins, counter(raw.totalRuns));
    save.endlessBestStores = counter(raw.endlessBestStores);
    save.endlessBestScore = counter(raw.endlessBestScore);
    save.clearedStages = knownIds(raw.clearedStages, STAGES);
    save.unlockedEndings = knownIds(raw.unlockedEndings, ENDINGS);
    const items = new Set([...INITIAL_UNLOCKED_ITEMS, ...knownIds(raw.unlockedItems, ALL_DISGUISE_ITEMS)]);
    for (const { id, unlocksOnClear } of STAGES) {
      if (save.clearedStages.includes(id)) {
        for (const item of unlocksOnClear) items.add(item);
      }
      const rank = raw.stageBestRanks?.[id];
      if (GRADES.includes(rank)) save.stageBestRanks[id] = rank;
      const score = raw.stageBestScores?.[id];
      if (counter(score) || score === 0) save.stageBestScores[id] = score;
    }
    save.unlockedItems = [...items];
    return save;
  } catch {
    return defaultSave();
  }
}

export function writeSave(storage: StorageLike | undefined, save: SaveData) {
  try {
    storage?.setItem(SAVE_STORAGE_KEY, JSON.stringify(save));
  } catch {
    // Quota and privacy restrictions must not interrupt the current run.
  }
}
