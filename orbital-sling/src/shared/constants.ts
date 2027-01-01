import type { DifficultyId, GameSettings, Grade, JudgmentKind } from './types';

export const STORAGE_KEY = 'orbital_sling_save_v1';

export const DIFFICULTY_ORDER: DifficultyId[] = [
  'drift',
  'groove',
  'overdrive',
  'singularity',
];

export const DIFFICULTY_META: Record<
  DifficultyId,
  { label: string; jp: string; color: string; desc: string }
> = {
  drift: {
    label: 'DRIFT',
    jp: '入門',
    color: '#45f3ff',
    desc: '片手OK・軌道スリング入門',
  },
  groove: {
    label: 'GROOVE',
    jp: '標準',
    color: '#6bffb8',
    desc: 'フリック解禁・爽快リズム',
  },
  overdrive: {
    label: 'OVERDRIVE',
    jp: '上級',
    color: '#ffd166',
    desc: '連星2本指＆高速スリング',
  },
  singularity: {
    label: 'SINGULARITY',
    jp: '極限',
    color: '#ff4d9d',
    desc: '超高密度・星弦の極致',
  },
};

export const JUDGMENT_WINDOWS_MS: Record<JudgmentKind, number> = {
  prism: 32,
  perfect: 64,
  great: 108,
  good: 150,
  miss: 165,
};

export const JUDGMENT_WEIGHTS: Record<JudgmentKind, number> = {
  prism: 1.0,
  perfect: 0.96,
  great: 0.72,
  good: 0.4,
  miss: 0,
};

export const BINARY_CHORD_GRACE_MS = 75;
export const FLICK_MIN_PX = 22;
export const BASE_APPROACH_SEC = 1.45;
export const OVERDRIVE_DURATION_SEC = 8.0;
export const MAX_SCORE = 1_000_000;

export const DEFAULT_SETTINGS: GameSettings = {
  audioOffsetMs: 0,
  musicVolume: 0.85,
  hitsoundVolume: 0.9,
  oneHandMode: false,
  noFail: false,
  autoplay: false,
  showActionHints: true,
  motionFx: 'full',
  playbackRate: 1.0,
  approachSpeed: 1.0,
};

export function makeRecordKey(trackId: string, difficulty: DifficultyId): string {
  return `${trackId}::${difficulty}`;
}

export function computeGrade(accuracy: number, isFailed: boolean): Grade {
  if (isFailed) return 'F';
  if (accuracy >= 99.5) return 'SSS+';
  if (accuracy >= 98.5) return 'SSS';
  if (accuracy >= 96.0) return 'SS';
  if (accuracy >= 92.0) return 'S';
  if (accuracy >= 85.0) return 'A';
  if (accuracy >= 75.0) return 'B';
  if (accuracy >= 60.0) return 'C';
  return 'F';
}
