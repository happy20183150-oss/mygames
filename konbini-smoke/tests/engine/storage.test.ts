import { expect, it, vi } from 'vitest';
import { createKonbiniEngine } from '../../src/engine';
import { defaultSave } from '../../src/engine/storage';
import { DEFAULT_LOADOUT, INITIAL_UNLOCKED_ITEMS, SAVE_STORAGE_KEY } from '../../src/shared/catalog';
import { finish } from './play';

function memory(initial: string | null = null) {
  const values = new Map([[SAVE_STORAGE_KEY, initial]]);
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  };
}

it('round-trips wins, best scores, ranks, unlocks, ending order and mute on the versioned key', () => {
  const storage = memory();
  const e = createKonbiniEngine({ storage, seed: 1 });
  e.setMuted(true);
  expect(createKonbiniEngine({ storage }).getSnapshot().save.muted).toBe(true);
  for (const stage of ['stage-4', 'stage-1', 'stage-4'] as const) {
    e.startStage(stage);
    finish(e);
  }
  e.setMuted(false);
  const save = e.getSnapshot().save;
  expect(save.totalRuns).toBe(3);
  expect(save.totalWins).toBe(3);
  expect(save.clearedStages).toEqual(['stage-4', 'stage-1']);
  expect(JSON.parse(storage.getItem('konbini_38sai_save_v1')!)).toEqual(save);
  expect(createKonbiniEngine({ storage }).getSnapshot().save).toEqual(save);
});

it.each(['{oops', 'null', '[]', 'false', '42', '"bad"', '{}'])('safely recovers %s', initial => {
  expect(createKonbiniEngine({ storage: memory(initial) }).getSnapshot().save).toEqual(defaultSave());
});

it('keeps valid fields of a partial save and restores missing rewards for cleared stages', () => {
  const storage = memory(JSON.stringify({
    version: 4, totalRuns: -1, endlessBestScore: '3', endlessBestStores: 6, muted: 'yes',
    clearedStages: ['stage-2', 'stage-2', 'stage-99'], unlockedItems: ['missing', 'bald-wig'],
    unlockedEndings: ['win-perfect', 'unknown', 'win-perfect'],
    stageBestScores: { 'stage-1': 881, 'stage-2': -7, bad: 30 },
    stageBestRanks: { 'stage-1': 'C', 'stage-2': 'broken', bad: 'SSS' },
  }));
  expect(createKonbiniEngine({ storage }).getSnapshot().save).toEqual({
    ...defaultSave(), endlessBestStores: 6, clearedStages: ['stage-2'], unlockedEndings: ['win-perfect'],
    unlockedItems: [...INITIAL_UNLOCKED_ITEMS, 'bald-wig', 'workman-vest', 'fake-id-sketch'],
    stageBestScores: { 'stage-1': 881 }, stageBestRanks: { 'stage-1': 'C' },
  });
});

it('survives read/write failures and a throwing global localStorage getter', () => {
  const deny = () => { throw new Error('Storage denied'); };
  const storage = { getItem: deny, setItem: deny };
  const e = createKonbiniEngine({ storage });
  e.setMuted(true);
  e.startStage();
  expect(finish(e).victory).toBe(true);
  expect(e.getSnapshot().save.muted).toBe(true);
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  try {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: deny });
    expect(createKonbiniEngine().getSnapshot().save).toEqual(defaultSave());
  } finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});

it('uses browser storage by default', () => {
  const storage = memory();
  vi.stubGlobal('localStorage', storage);
  try {
    createKonbiniEngine().setMuted(true);
    expect(createKonbiniEngine().getSnapshot().save.muted).toBe(true);
  } finally {
    vi.unstubAllGlobals();
  }
});

it('resets an active run, equipment, pending events and persisted progress', () => {
  const storage = memory();
  const e = createKonbiniEngine({ storage });
  e.startStage('stage-2');
  finish(e);
  e.setLoadout({ prop: 'fake-id-sketch' });
  e.setMuted(true);
  e.startEndless();
  e.resetSave();
  expect(e.drainEvents()).toEqual([]);
  expect(e.getSnapshot()).toEqual(createKonbiniEngine({ storage: memory() }).getSnapshot());
  expect(e.getSnapshot().loadout).toEqual(DEFAULT_LOADOUT);
  expect(JSON.parse(storage.getItem(SAVE_STORAGE_KEY)!)).toEqual(defaultSave());
});
