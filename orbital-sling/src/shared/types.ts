export type DifficultyId = 'drift' | 'groove' | 'overdrive' | 'singularity';

export type NoteKind = 'tether' | 'pulse' | 'flick' | 'binary';

export type FlickDirection = 'up' | 'down' | 'left' | 'right';

export type JudgmentKind = 'prism' | 'perfect' | 'great' | 'good' | 'miss';

export type Grade = 'SSS+' | 'SSS' | 'SS' | 'S' | 'A' | 'B' | 'C' | 'F';

export type GameScreen = 'title' | 'select' | 'playing' | 'paused' | 'result';

export type RenderMode = 'backdrop' | 'playing' | 'paused' | 'result';

export type MotionFxMode = 'full' | 'reduced' | 'calm';

export type SynthProfileId =
  | 'celestial_pop'
  | 'glass_house'
  | 'starlight_funk'
  | 'liquid_dnb'
  | 'artcore_waltz'
  | 'hyper_halo';

export interface TrackPalette {
  primary: string;
  secondary: string;
  accent: string;
  bgTop: string;
  bgBottom: string;
  nebula: string;
}

/**
 * 16-step bar pattern for a 4-beat bar.
 * - `chords`: 1, 2, or 4 chords divided evenly across the bar (each chord is MIDI note numbers).
 * - `bass`, `lead`, `arp`: 16-element arrays of MIDI notes or null.
 * - `kick`, `snare`, `hat`: 16-element velocity arrays in [0, 1].
 */
export interface BarPattern {
  chords: number[][];
  bass: (number | null)[];
  lead: (number | null)[];
  arp: (number | null)[];
  kick: number[];
  snare: number[];
  hat: number[];
}

export interface TrackSection {
  name: string;
  startBeat: number;
  endBeat: number;
  intensity: number;
  pattern: BarPattern;
  riser?: boolean;
  dropHit?: boolean;
}

export interface TrackScore {
  id: string;
  title: string;
  subtitle: string;
  genre: string;
  bpm: number;
  durationSec: number;
  leadInSec: number;
  previewStartSec: number;
  rootMidi: number;
  scaleIntervals: number[];
  synthProfile: SynthProfileId;
  palette: TrackPalette;
  sections: TrackSection[];
}

/**
 * Coordinate convention (Canvas 2D):
 * - `+x` points right, `+y` points down.
 * - Default forward travel is UP (`headingRad = -Math.PI / 2`).
 * - For `arc` segments: angle `theta` is measured from `(centerX, centerY)`:
 *   `x = centerX + radius * Math.cos(theta)`
 *   `y = centerY + radius * Math.sin(theta)`
 * - `sweepRad > 0` sweeps clockwise on screen (tangent heading = `theta + Math.PI / 2`).
 * - `sweepRad < 0` sweeps counter-clockwise on screen (tangent heading = `theta - Math.PI / 2`).
 */
export interface LinePathSegment {
  type: 'line';
  startTimeSec: number;
  endTimeSec: number;
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  headingRad: number;
}

export interface ArcPathSegment {
  type: 'arc';
  startTimeSec: number;
  endTimeSec: number;
  centerX: number;
  centerY: number;
  radius: number;
  startAngleRad: number;
  sweepRad: number;
  noteId: number;
}

export type PathSegment = LinePathSegment | ArcPathSegment;

export interface OrbitGeometry {
  centerX: number;
  centerY: number;
  radius: number;
  startAngleRad: number;
  sweepRad: number;
}

export interface OrbitalNote {
  id: number;
  kind: NoteKind;
  timeSec: number;
  endTimeSec: number;
  beat: number;
  x: number;
  y: number;
  exitX: number;
  exitY: number;
  entryHeadingRad: number;
  exitHeadingRad: number;
  orbit?: OrbitGeometry;
  flickDir?: FlickDirection;
  binarySpan?: number;
  midiNote: number;
  accent: boolean;
  hintLabel?: string;
}

export interface ChartStats {
  level: number;
  totalNotes: number;
  totalJudgments: number;
  tetherCount: number;
  pulseCount: number;
  flickCount: number;
  binaryCount: number;
  peakNps: number;
}

export interface CompiledChart {
  trackId: string;
  difficulty: DifficultyId;
  leadInSec: number;
  durationSec: number;
  segments: PathSegment[];
  notes: OrbitalNote[];
  previewPoints: Array<{ x: number; y: number }>;
  stats: ChartStats;
}

export type NoteRuntimeState = 'upcoming' | 'orbiting' | 'completed' | 'missed';

export interface VisibleNoteState {
  note: OrbitalNote;
  state: NoteRuntimeState;
  /** `0` at `note.timeSec - approachWindowSec`, `1` at `note.timeSec`, `> 1` briefly after */
  approachProgress: number;
  /** `0..1` while orbiting through a tether arc */
  releaseProgress: number;
  activeHold: boolean;
  judgment?: JudgmentKind;
  releaseJudgment?: JudgmentKind;
}

export interface CometState {
  x: number;
  y: number;
  headingRad: number;
  speed: number;
  isOrbiting: boolean;
  activeNoteId: number | null;
  activeStarX: number | null;
  activeStarY: number | null;
  orbitProgress: number;
  tension: number;
  slipFlash: number;
}

export interface ConstellationNode {
  x: number;
  y: number;
  exitX: number;
  exitY: number;
  kind: NoteKind;
  judgment: JudgmentKind;
  orbit?: OrbitGeometry;
}

export type FeedbackEventKind =
  | 'tether_capture'
  | 'tether_release'
  | 'pulse'
  | 'flick'
  | 'binary'
  | 'miss'
  | 'overdrive_start';

export interface GameFeedbackEvent {
  id: number;
  kind: FeedbackEventKind;
  judgment: JudgmentKind;
  deltaMs: number;
  x: number;
  y: number;
  midiNote: number;
  combo: number;
  subLabel?: string;
  flickDir?: FlickDirection;
}

export interface ActiveTouchMarker {
  pointerId: number;
  normX: number;
  normY: number;
  ageSec: number;
  isHoldingTether: boolean;
}

export interface AudioReactiveFrame {
  bass: number;
  mid: number;
  high: number;
  energy: number;
  beatPulse: number;
  bins: number[];
}

export interface JudgmentCounts {
  prism: number;
  perfect: number;
  great: number;
  good: number;
  miss: number;
}

export interface LastJudgmentInfo {
  kind: JudgmentKind;
  deltaMs: number;
  subLabel?: string;
  atSongTimeSec: number;
}

export interface RenderSnapshot {
  mode: RenderMode;
  songTimeSec: number;
  durationSec: number;
  progress: number;
  beatPhase: number;
  bpm: number;
  sectionName: string;
  sectionIntensity: number;
  trackId: string;
  trackTitle: string;
  difficulty: DifficultyId;
  difficultyLabel: string;
  level: number;
  palette: TrackPalette;
  comet: CometState;
  visibleSegments: PathSegment[];
  visibleNotes: VisibleNoteState[];
  constellationTrail: ConstellationNode[];
  events: GameFeedbackEvent[];
  activeTouches: ActiveTouchMarker[];
  score: number;
  combo: number;
  maxCombo: number;
  accuracy: number;
  grade: Grade;
  shield: number;
  overdriveGauge: number;
  overdriveActive: boolean;
  overdriveRemainingSec: number;
  multiplier: number;
  lastJudgment: LastJudgmentInfo | null;
  counts: JudgmentCounts;
  isAutoplay: boolean;
  isOneHandMode: boolean;
  isNoFail: boolean;
  showActionHints: boolean;
}

export interface GameSettings {
  audioOffsetMs: number;
  musicVolume: number;
  hitsoundVolume: number;
  oneHandMode: boolean;
  noFail: boolean;
  autoplay: boolean;
  showActionHints: boolean;
  motionFx: MotionFxMode;
  playbackRate: number;
  /** Scales preview look-ahead window (`0.8..1.4`, default `1.0`). Higher = faster visual approach. */
  approachSpeed: number;
}

export interface TrackRecord {
  bestScore: number;
  bestAccuracy: number;
  bestGrade: Grade;
  maxCombo: number;
  fullCombo: boolean;
  allPrism: boolean;
  cleared: boolean;
  plays: number;
  updatedAt: string;
}

export interface SaveData {
  version: 1;
  settings: GameSettings;
  records: Record<string, TrackRecord>;
}

export interface PlayResult {
  trackId: string;
  trackTitle: string;
  trackSubtitle: string;
  difficulty: DifficultyId;
  difficultyLabel: string;
  level: number;
  score: number;
  accuracy: number;
  grade: Grade;
  maxCombo: number;
  totalJudgments: number;
  counts: JudgmentCounts;
  timingDeltasMs: number[];
  meanOffsetMs: number;
  earlyCount: number;
  lateCount: number;
  isFullCombo: boolean;
  isAllPrism: boolean;
  isFailed: boolean;
  isAutoplay: boolean;
  isOneHandMode: boolean;
  isNewBest: boolean;
  previousBestScore: number | null;
  constellation: ConstellationNode[];
  palette: TrackPalette;
  playedAt: string;
}

export interface TrackSummary {
  track: TrackScore;
  charts: Record<DifficultyId, CompiledChart>;
}

export interface PointerInputPayload {
  pointerId: number;
  clientX: number;
  clientY: number;
  normX: number;
  normY: number;
  songTimeSec: number;
}
