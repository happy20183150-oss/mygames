import type {
  AudioReactiveFrame,
  CometState,
  CompiledChart,
  DifficultyId,
  FlickDirection,
  GameFeedbackEvent,
  GameScreen,
  GameSettings,
  Grade,
  JudgmentCounts,
  MotionFxMode,
  NoteKind,
  NoteRuntimeState,
  PlayResult,
  PointerInputPayload,
  RenderSnapshot,
  TrackRecord,
  TrackScore,
  TrackSummary,
} from './types';

export interface IOrbitalEngine {
  loadChart(track: TrackScore, chart: CompiledChart, settings: GameSettings): void;
  start(): void;
  update(songTimeSec: number, dtSec: number): void;
  handlePointerDown(input: PointerInputPayload): void;
  handlePointerMove(input: PointerInputPayload): void;
  handlePointerUp(input: PointerInputPayload): void;
  handlePointerCancel(pointerId: number, songTimeSec: number): void;
  handleDirectionalFlick(dir: FlickDirection, songTimeSec: number): void;
  handleBinaryTrigger(songTimeSec: number): void;
  /** Pure read-only snapshot; does NOT drain pending feedback events. */
  getSnapshot(): RenderSnapshot;
  /** Explicitly consumes and returns feedback events emitted since the previous drain. */
  drainEvents(): GameFeedbackEvent[];
  isFinished(): boolean;
  isFailed(): boolean;
  buildResult(previousBest?: TrackRecord): PlayResult;
  updateSettings(partial: Partial<GameSettings>): void;
}

export interface IAudioEngine {
  unlock(): Promise<void>;
  startTrack(track: TrackScore, playbackRate: number, startOffsetSec?: number): void;
  startPreview(track: TrackScore): void;
  stopPreview(): void;
  pause(): void;
  resume(): void;
  stop(): void;
  getSongTimeSec(): number;
  isPlaying(): boolean;
  setVolumes(music: number, hitsound: number): void;
  setOrbitResonance(active: boolean, progress: number, overdrive: boolean): void;
  triggerHitsound(event: GameFeedbackEvent): void;
  playMetronomeTick(): void;
  sampleReactiveFrame(): AudioReactiveFrame;
  dispose(): void;
}

export interface IOrbitalRenderer {
  mount(container: HTMLElement): void;
  resize(width: number, height: number): void;
  render(snapshot: RenderSnapshot, audio: AudioReactiveFrame, dtSec: number): void;
  setMotionFx(mode: MotionFxMode): void;
  dispose(): void;
}

export interface UIState {
  screen: GameScreen;
  tracks: TrackSummary[];
  selectedTrackId: string;
  selectedDifficulty: DifficultyId;
  settings: GameSettings;
  records: Record<string, TrackRecord>;
  snapshot: RenderSnapshot;
  lastResult: PlayResult | null;
  settingsOpen: boolean;
  howToPlayOpen: boolean;
  audioUnlocked: boolean;
  toastMessage: string | null;
}

export interface AppController {
  subscribe(listener: () => void): () => void;
  getState(): UIState;
  mountStage(container: HTMLElement | null): void;
  goToTitle(): void;
  goToSelect(): void;
  selectTrack(trackId: string): void;
  selectDifficulty(difficulty: DifficultyId): void;
  startGame(overrides?: {
    trackId?: string;
    difficulty?: DifficultyId;
    autoplay?: boolean;
  }): void;
  pauseGame(): void;
  resumeGame(): void;
  restartGame(): void;
  quitToSelect(): void;
  updateSettings(partial: Partial<GameSettings>): void;
  openSettings(): void;
  closeSettings(): void;
  openHowToPlay(): void;
  closeHowToPlay(): void;
  playCalibrationPulse(): void;
  onStagePointerDown(pointerId: number, clientX: number, clientY: number, normX: number, normY: number): void;
  onStagePointerMove(pointerId: number, clientX: number, clientY: number, normX: number, normY: number): void;
  onStagePointerUp(pointerId: number, clientX: number, clientY: number, normX: number, normY: number): void;
  onStagePointerCancel(pointerId: number): void;
  exportConstellationPng(): Promise<string | null>;
  copyShareText(): Promise<boolean>;
  showToast(message: string): void;
}

export interface OrbitaDebugHandle {
  getScreen(): GameScreen;
  getSongTimeSec(): number;
  getDurationSec(): number;
  getScore(): number;
  getCombo(): number;
  getAccuracy(): number;
  getGrade(): Grade;
  getSelectedTrackId(): string;
  getSelectedDifficulty(): DifficultyId;
  getCounts(): JudgmentCounts;
  getCometState(): CometState;
  getNextUpcomingNote(): {
    id: number;
    kind: NoteKind;
    state: NoteRuntimeState;
    timeSec: number;
    endTimeSec: number;
    flickDir?: FlickDirection;
  } | null;
  getActiveOrbitNote(): {
    id: number;
    timeSec: number;
    endTimeSec: number;
    activeHold: boolean;
    releaseProgress: number;
  } | null;
  finishCurrentRunForTest(): void;
}
