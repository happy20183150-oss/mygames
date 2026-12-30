export type DifficultyId = 'drift' | 'pulse' | 'hyper' | 'overdrive' | 'singularity';

export type InputChannel =
  | 'railL'
  | 'lane0'
  | 'lane1'
  | 'lane2'
  | 'lane3'
  | 'railR'
  | 'slam';

export type NoteKind = 'tap' | 'hold' | 'rail' | 'slam';

export interface ChartNote {
  id: string;
  kind: NoteKind;
  channel: InputChannel;
  timeSec: number;
  durationSec: number;
  chordGroup?: number;
  accent?: boolean;
}

export type CameraCueKind =
  | 'tiltLeft'
  | 'tiltRight'
  | 'zoomIn'
  | 'zoomPulse'
  | 'rollFlip'
  | 'tunnelWarp'
  | 'reset';

export interface CameraCue {
  timeSec: number;
  durationSec: number;
  kind: CameraCueKind;
  intensity: number;
}

export type TrackSectionName =
  | 'INTRO'
  | 'VERSE'
  | 'BUILD'
  | 'DROP'
  | 'BRIDGE'
  | 'FINAL'
  | 'OUTRO';

export interface TrackSection {
  name: TrackSectionName;
  startSec: number;
  endSec: number;
  intensity: number;
  bpm: number;
}

export type SynthVoice =
  | 'kick'
  | 'snare'
  | 'clap'
  | 'hihatClosed'
  | 'hihatOpen'
  | 'crash'
  | 'bassSub'
  | 'bassAcid'
  | 'bassReese'
  | 'padSupersaw'
  | 'leadCrystal'
  | 'leadCyber'
  | 'leadArtcore'
  | 'leadHyper'
  | 'arpPluck'
  | 'riser';

export interface SynthEvent {
  timeSec: number;
  voice: SynthVoice;
  midi?: number;
  midiChord?: number[];
  durationSec: number;
  velocity: number;
  pan?: number;
}

export interface TrackPalette {
  primary: string;
  secondary: string;
  accent: string;
  bgDeep: string;
  fogColor: string;
}

export interface TrackScore {
  id: string;
  title: string;
  subtitle: string;
  artist: string;
  genre: string;
  bpm: number;
  bpmDisplay: string;
  durationSec: number;
  previewStartSec: number;
  palette: TrackPalette;
  sections: TrackSection[];
  synthEvents: SynthEvent[];
}

export interface ChartRadar {
  stream: number;
  tech: number;
  chord: number;
  rail: number;
  slam: number;
}

export interface ChartStats {
  level: number;
  totalNotes: number;
  avgNps: number;
  peakNps: number;
  radar: ChartRadar;
  densityBuckets: number[];
  usesRails: boolean;
  usesSlam: boolean;
}

export interface CompiledChart {
  trackId: string;
  difficulty: DifficultyId;
  difficultyLabel: string;
  notes: ChartNote[];
  cameraCues: CameraCue[];
  stats: ChartStats;
}

export type Judgment = 'prism' | 'perfect' | 'great' | 'good' | 'miss';

export type Grade = 'SSS+' | 'SSS' | 'SS' | 'S' | 'A' | 'B' | 'C' | 'F';

export type GameScreen = 'title' | 'select' | 'playing' | 'paused' | 'result';

export type CameraFxMode = 'full' | 'reduced' | 'static';

export type KeyBindings = Record<InputChannel, string>;

export interface GameSettings {
  hiSpeed: number;
  audioOffsetMs: number;
  musicVolume: number;
  hitsoundVolume: number;
  cameraFx: CameraFxMode;
  autoplay: boolean;
  noFail: boolean;
  playbackRate: number;
  keyBindings: KeyBindings;
}

export type RenderNoteStatus = 'upcoming' | 'holding' | 'hit' | 'missed';

export interface RenderNoteState {
  id: string;
  kind: NoteKind;
  channel: InputChannel;
  /** 0 = spawn horizon, 1 = judgment line, >1 = past judgment line */
  headProgress: number;
  /** 0 = spawn horizon, 1 = judgment line, >1 = past judgment line */
  tailProgress: number;
  state: RenderNoteStatus;
  chordGroup?: number;
  accent?: boolean;
}

export type GameFeedbackEventType =
  | 'hit'
  | 'holdTick'
  | 'slam'
  | 'miss'
  | 'overdriveStart'
  | 'sectionChange';

export interface GameFeedbackEvent {
  type: GameFeedbackEventType;
  channel?: InputChannel;
  judgment?: Judgment;
  intensity?: number;
  combo?: number;
  sectionName?: TrackSectionName;
}

export interface CameraTargetState {
  tiltRad: number;
  rollRad: number;
  zoomOffset: number;
  warpIntensity: number;
}

export interface RecentJudgmentState {
  judgment: Judgment;
  /** Negative = early (ms), positive = late (ms) */
  deltaMs: number;
  timestampSec: number;
  seq: number;
}

export type RenderMode = 'backdrop' | 'playing' | 'paused' | 'result';

export interface RenderSnapshot {
  mode: RenderMode;
  songTimeSec: number;
  durationSec: number;
  beatPhase: number;
  bpm: number;
  sectionName: TrackSectionName;
  sectionIntensity: number;
  palette: TrackPalette;
  visibleNotes: RenderNoteState[];
  activeChannels: Record<InputChannel, boolean>;
  channelPressFlash: Record<InputChannel, number>;
  overdriveMeter: number;
  overdriveActive: boolean;
  multiplier: number;
  combo: number;
  maxCombo: number;
  score: number;
  accuracy: number;
  health: number;
  grade: Grade;
  cameraTarget: CameraTargetState;
  recentJudgment: RecentJudgmentState | null;
  recentTimingDeltas: number[];
  events: GameFeedbackEvent[];
  usesRails: boolean;
  usesSlam: boolean;
  trackTitle: string;
  difficultyLabel: string;
  level: number;
  autoplay: boolean;
}

export interface PlayResult {
  trackId: string;
  trackTitle: string;
  difficulty: DifficultyId;
  difficultyLabel: string;
  level: number;
  score: number;
  accuracy: number;
  grade: Grade;
  maxCombo: number;
  totalNotes: number;
  counts: Record<Judgment, number>;
  isFullCombo: boolean;
  isAllPerfect: boolean;
  isAutoplay: boolean;
  isCleared: boolean;
  isNewRecord: boolean;
  meanOffsetMs: number;
  stdDevMs: number;
  timingErrorsMs: number[];
  overdrivePeak: number;
  playbackRate: number;
  timestamp: number;
}

export interface TrackRecord {
  bestScore: number;
  bestAccuracy: number;
  bestGrade: Grade;
  maxCombo: number;
  fullCombo: boolean;
  allPerfect: boolean;
  plays: number;
}

export interface SaveData {
  version: number;
  settings: GameSettings;
  records: Record<string, TrackRecord>;
}

export interface AudioReactiveFrame {
  bass: number;
  mid: number;
  high: number;
  energy: number;
  fftBins: Float32Array;
}

export interface TrackSummary {
  track: TrackScore;
  charts: Record<DifficultyId, CompiledChart>;
}
