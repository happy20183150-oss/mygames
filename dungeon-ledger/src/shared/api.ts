import type {
  ActionResult,
  FinancialForecast,
  GameAction,
  GameState,
  GridPos,
  ItemValuation,
} from './types';

export const SAVE_VERSION = 1;
export const STORAGE_KEY = 'dungeon_ledger_save_v1';

export interface GameEngine {
  /** Returns the current immutable-by-convention game state snapshot. */
  getState(): GameState;
  /** Subscribe to state updates (triggered on dispatch, battle step ticks, load, reset). */
  subscribe(listener: (state: GameState) => void): () => void;
  /** Dispatch a player action and return a user-facing status result. */
  dispatch(action: GameAction): ActionResult;
  /** Advance real-time battle simulation by dtSeconds (scaled internally by battle.speed). */
  stepBattle(dtSeconds: number): void;
  /** Fast-forward an active battle directly into settlement with full loot resolution. */
  skipToSettlement(): void;
  /** Compute current cashflow & fixed upkeep forecast for planning HUD and warnings. */
  getFinancialForecast(): FinancialForecast;
  /** Compute sale prices, repair/refine costs, and projected profit/loss for an item. */
  getItemValuation(itemId: string): ItemValuation | null;
  /** Compute the current primary invader route from entrance to core. */
  getPreviewPath(): GridPos[];
  /** Serialize state as JSON string matching SaveData schema. */
  exportSave(): string;
  /** Validate and load state from JSON string. */
  importSave(json: string): ActionResult;
  /** Reset to a fresh Day 1 game state. */
  resetGame(seed?: number): void;
}
