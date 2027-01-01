import type {
  DisguiseLoadout,
  EngineInput,
  GameEvent,
  GameSnapshot,
  StageId,
} from './types';

export interface KonbiniEngine {
  /** Returns an immutable snapshot without mutating engine state or draining events. */
  getSnapshot(): GameSnapshot;
  /** Returns and clears all events emitted since the previous drain call. */
  drainEvents(): GameEvent[];
  /** Selects a stage on the prep screen. */
  selectStage(stageId: StageId): void;
  /** Updates one or more slots of the disguise loadout (unlocked items only). */
  setLoadout(partial: Partial<DisguiseLoadout>): void;
  /** Moves from title/result to the prep screen. */
  openPrep(stageId?: StageId): void;
  /** Starts a normal stage battle. */
  startStage(stageId?: StageId): void;
  /** Starts endless consecutive-store run. */
  startEndless(): void;
  /** Advances the simulation by dtMs milliseconds (clamped safely internally). */
  step(dtMs: number): void;
  /** Dispatches a player input action into the active battle. */
  dispatch(input: EngineInput): void;
  /** Pauses or resumes the active battle. */
  setPaused(paused: boolean): void;
  /** Persists audio mute preference. */
  setMuted(muted: boolean): void;
  /** Returns to the title screen cleanly. */
  returnToTitle(): void;
  /** Clears saved progress and resets defaults. */
  resetSave(): void;
}
