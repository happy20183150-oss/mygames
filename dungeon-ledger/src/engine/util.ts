import type { ActionResult, GameState, GridPos } from '../shared/types';

export const ok = (message: string): ActionResult => ({ ok: true, message });
export const fail = (message: string): ActionResult => ({ ok: false, message });

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function distance(a: GridPos, b: GridPos): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function tileKey(x: number, y: number): string {
  return `${x},${y}`;
}

/** Deep clone for plain JSON-like data (the whole GameState is plain data). */
export function deepClone<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    const source = value as unknown[];
    const out = new Array<unknown>(source.length);
    for (let i = 0; i < source.length; i++) out[i] = deepClone(source[i]);
    return out as T;
  }
  const source = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(source)) out[key] = deepClone(source[key]);
  return out as T;
}

/**
 * Creates a mutable draft. Ledger records are never mutated once written, so
 * they are shared between snapshots to keep per-frame battle clones cheap.
 */
export function createDraft(state: GameState): GameState {
  const { ledger, lastSettlement, ...rest } = state;
  return { ...deepClone(rest), ledger: ledger.slice(), lastSettlement };
}

const MAX_NOTIFICATIONS = 12;

export function notify(state: GameState, message: string): void {
  state.notifications.push(message);
  if (state.notifications.length > MAX_NOTIFICATIONS) {
    state.notifications.splice(0, state.notifications.length - MAX_NOTIFICATIONS);
  }
}

/** Daily highlight shown on the settlement sheet. */
export function highlight(state: GameState, message: string): void {
  if (state.todayTransactions.highlights.length < 24) {
    state.todayTransactions.highlights.push(message);
  }
}
