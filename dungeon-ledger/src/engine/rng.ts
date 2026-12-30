import type { GameState } from '../shared/types';

type RngHolder = Pick<GameState, 'rngState'>;

/** Mulberry32. The cursor lives in the game state so saves resume identically. */
export function nextUint(holder: RngHolder): number {
  const cursor = (holder.rngState + 0x6d2b79f5) >>> 0;
  holder.rngState = cursor;
  let t = cursor;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return (t ^ (t >>> 14)) >>> 0;
}

/** Uniform in [0, 1). */
export function random(holder: RngHolder): number {
  return nextUint(holder) / 4294967296;
}

export function randomRange(holder: RngHolder, min: number, max: number): number {
  return min + random(holder) * (max - min);
}

/** Inclusive integer range. */
export function randomInt(holder: RngHolder, min: number, max: number): number {
  return Math.floor(randomRange(holder, min, max + 1));
}

export function chance(holder: RngHolder, probability: number): boolean {
  return random(holder) < probability;
}

export function pick<T>(holder: RngHolder, list: readonly T[]): T {
  return list[Math.floor(random(holder) * list.length)];
}

export function makeId(holder: RngHolder, prefix: string): string {
  return `${prefix}_${nextUint(holder).toString(36)}${(nextUint(holder) & 0xfff).toString(36)}`;
}
