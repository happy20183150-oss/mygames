import { Engine } from '../../src/engine/engine';
import {
  FIXED_DT, STORAGE_KEY, createDefaultProfile,
  type GameEvent, type MochiGameEngine, type PersistedProfile, type StorageAdapter, type TierId,
} from '../../src/shared';

export class MemoryStorage implements StorageAdapter {
  value: string | null = null;

  constructor(profile?: Partial<PersistedProfile>) {
    if (profile) this.value = JSON.stringify({ ...createDefaultProfile(), ...profile });
  }

  getItem(key: string) {
    return key === STORAGE_KEY ? this.value : null;
  }

  setItem(key: string, value: string) {
    if (key === STORAGE_KEY) this.value = value;
  }
}

export function ticks(game: MochiGameEngine, n: number) {
  const events: GameEvent[] = [];
  for (let i = 0; i < n; i++) events.push(...game.step(FIXED_DT));
  return events;
}

// Set up precise collision geometry without adding debug commands to the public API.
export class Arena extends Engine {
  constructor(storage = new MemoryStorage(), seed = 0) {
    super({ storage, seed });
    this.startNewGame();
  }

  get live() { return this.state; }

  put(tier: TierId | 'star', x = 180, y = 250) {
    const b = this.makeBody(tier === 'star'
      ? { kind: 'rainbow_star', tier: 0 }
      : { kind: 'critter', tier }, x, y);
    this.state.bodies.push(b);
    return b;
  }

  pair(a: TierId | 'star', b: TierId | 'star' = a) {
    this.live.bodies = [];
    this.put(a, 170);
    this.put(b, 190);
    return this.step(FIXED_DT);
  }
}
