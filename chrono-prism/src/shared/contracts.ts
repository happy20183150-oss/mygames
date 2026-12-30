import type {
  AudioReactiveFrame,
  CameraFxMode,
  CompiledChart,
  DifficultyId,
  GameFeedbackEvent,
  GameScreen,
  GameSettings,
  InputChannel,
  PlayResult,
  RenderSnapshot,
  TrackRecord,
  TrackScore,
  TrackSummary,
} from './types';

export interface IRhythmEngine {
  loadChart(track: TrackScore, chart: CompiledChart, settings: GameSettings): void;
  start(): void;
  update(songTimeSec: number, dtSec: number): void;
  handleInputDown(channel: InputChannel, songTimeSec: number): void;
  handleInputUp(channel: InputChannel, songTimeSec: number): void;
  getSnapshot(): RenderSnapshot;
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
  triggerHitsound(event: GameFeedbackEvent): void;
  playMetronomeTick(): void;
  sampleReactiveFrame(): AudioReactiveFrame;
  dispose(): void;
}

export interface IStageRenderer {
  mount(container: HTMLElement): void;
  resize(width: number, height: number): void;
  render(snapshot: RenderSnapshot, audio: AudioReactiveFrame, dtSec: number): void;
  setCameraFx(mode: CameraFxMode): void;
  getRendererBackend(): 'webgl' | 'canvas2d';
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
  rendererBackend: 'webgl' | 'canvas2d';
  settingsOpen: boolean;
  helpOpen: boolean;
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
  resetKeyBindings(): void;
  openSettings(): void;
  closeSettings(): void;
  openHelp(): void;
  closeHelp(): void;
  playCalibrationPulse(): void;
  triggerChannelInput(channel: InputChannel, isDown: boolean): void;
  exportResultCardPng(): Promise<string | null>;
  copyShareText(): Promise<boolean>;
  showToast(message: string): void;
}

export interface ChronoPrismDebugHandle {
  getScreen(): GameScreen;
  getBackend(): 'webgl' | 'canvas2d';
  getSongTimeSec(): number;
  getDurationSec(): number;
  getScore(): number;
  getCombo(): number;
  getAccuracy(): number;
  getGrade(): string;
  getSelectedTrackId(): string;
  getSelectedDifficulty(): DifficultyId;
  getVisibleNoteCount(): number;
  getActiveChannels(): Record<InputChannel, boolean>;
  getNextUpcomingNote(): {
    channel: InputChannel;
    kind: string;
    headProgress: number;
  } | null;
  finishCurrentRunForTest(): void;
}
