import type {
  DifficultyId,
  GameSettings,
  Grade,
  InputChannel,
  Judgment,
  KeyBindings,
} from './types';

export const DIFFICULTY_ORDER: readonly DifficultyId[] = [
  'drift',
  'pulse',
  'hyper',
  'overdrive',
  'singularity',
] as const;

export interface DifficultyMetaInfo {
  id: DifficultyId;
  label: string;
  subtitleJa: string;
  color: string;
  glow: string;
  keyScheme: '4K' | '4K+SLAM' | '6K+SLAM';
  description: string;
}

export const DIFFICULTY_META: Record<DifficultyId, DifficultyMetaInfo> = {
  drift: {
    id: 'drift',
    label: 'DRIFT',
    subtitleJa: '入門',
    color: '#3ef2ff',
    glow: 'rgba(62, 242, 255, 0.45)',
    keyScheme: '4K',
    description: '4キーのみの安心入門。基本のタップ＆ホールドで未来のビートに乗ろう。',
  },
  pulse: {
    id: 'pulse',
    label: 'PULSE',
    subtitleJa: '標準',
    color: '#6bff8a',
    glow: 'rgba(107, 255, 138, 0.45)',
    keyScheme: '4K+SLAM',
    description: 'SPACE の PRISM SLAM が解禁。ドロップの衝撃波を全身で感じろ。',
  },
  hyper: {
    id: 'hyper',
    label: 'HYPER',
    subtitleJa: '上級',
    color: '#ffd166',
    glow: 'rgba(255, 209, 102, 0.45)',
    keyScheme: '6K+SLAM',
    description: '左右の立体 FLUX レール (S / L) が登場。16分グルーヴとカメラ傾斜が開花。',
  },
  overdrive: {
    id: 'overdrive',
    label: 'OVERDRIVE',
    subtitleJa: '激ムズ',
    color: '#ff5d8f',
    glow: 'rgba(255, 93, 143, 0.5)',
    keyScheme: '6K+SLAM',
    description: '高速ストリーム・コード・両手レール連動。指先が光を追い越す激ムズ譜面。',
  },
  singularity: {
    id: 'singularity',
    label: 'SINGULARITY',
    subtitleJa: '人間の限界',
    color: '#c77dff',
    glow: 'rgba(199, 125, 255, 0.55)',
    keyScheme: '6K+SLAM',
    description: '超高密度・コードスラム・動的フェーズワープ。AUTOPLAY観賞もおすすめ。',
  },
};

export const CORE_LANES: readonly InputChannel[] = [
  'lane0',
  'lane1',
  'lane2',
  'lane3',
] as const;

export const ALL_CHANNELS: readonly InputChannel[] = [
  'railL',
  'lane0',
  'lane1',
  'lane2',
  'lane3',
  'railR',
  'slam',
] as const;

export const DEFAULT_KEY_BINDINGS: KeyBindings = {
  railL: 'KeyS',
  lane0: 'KeyD',
  lane1: 'KeyF',
  lane2: 'KeyJ',
  lane3: 'KeyK',
  railR: 'KeyL',
  slam: 'Space',
};

export const DEFAULT_SETTINGS: GameSettings = {
  hiSpeed: 6.5,
  audioOffsetMs: 0,
  musicVolume: 0.85,
  hitsoundVolume: 0.75,
  cameraFx: 'full',
  autoplay: false,
  noFail: false,
  playbackRate: 1.0,
  keyBindings: { ...DEFAULT_KEY_BINDINGS },
};

export const TIMING_WINDOWS_MS: Record<Judgment, number> = {
  prism: 25,
  perfect: 50,
  great: 90,
  good: 135,
  miss: 155,
};

export const JUDGMENT_META: Record<
  Judgment,
  { label: string; color: string; weight: number }
> = {
  prism: { label: 'PRISM', color: '#e6fbff', weight: 1.0 },
  perfect: { label: 'PERFECT', color: '#45f3ff', weight: 0.96 },
  great: { label: 'GREAT', color: '#7dff9e', weight: 0.72 },
  good: { label: 'GOOD', color: '#ffd166', weight: 0.4 },
  miss: { label: 'MISS', color: '#ff4d6d', weight: 0.0 },
};

export const GRADE_ORDER: readonly Grade[] = [
  'F',
  'C',
  'B',
  'A',
  'S',
  'SS',
  'SSS',
  'SSS+',
] as const;

export const GRADE_COLOR: Record<Grade, string> = {
  'SSS+': '#fff4b8',
  SSS: '#6cf9ff',
  SS: '#c77dff',
  S: '#ffd166',
  A: '#6bff8a',
  B: '#5da9ff',
  C: '#ff9e66',
  F: '#ff4d6d',
};

export const PLAYBACK_RATE_OPTIONS: readonly number[] = [0.75, 0.9, 1.0, 1.1, 1.25] as const;

export const MAX_SCORE = 1_000_000;
export const OVERDRIVE_DURATION_SEC = 8.0;
export const STORAGE_KEY = 'chrono_prism_save_v1';
export const SAVE_VERSION = 1;

export const RECORD_KEY_SEPARATOR = '::';

export function makeRecordKey(trackId: string, difficulty: DifficultyId): string {
  return `${trackId}${RECORD_KEY_SEPARATOR}${difficulty}`;
}

export function computeApproachTimeSec(hiSpeed: number): number {
  const safeSpeed = Math.max(2.0, Math.min(18.0, hiSpeed));
  return Math.max(0.38, Math.min(2.2, 6.5 / safeSpeed));
}

export function computeGradeFromAccuracy(accuracy: number, isFailed = false): Grade {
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

export function formatKeyCode(code: string): string {
  if (code === 'Space') return 'SPACE';
  if (code.startsWith('Key')) return code.slice(3).toUpperCase();
  if (code.startsWith('Digit')) return code.slice(5);
  if (code === 'ShiftLeft') return 'L-SHIFT';
  if (code === 'ShiftRight') return 'R-SHIFT';
  if (code === 'ControlLeft') return 'L-CTRL';
  if (code === 'ControlRight') return 'R-CTRL';
  if (code === 'AltLeft') return 'L-ALT';
  if (code === 'AltRight') return 'R-ALT';
  if (code === 'ArrowLeft') return '←';
  if (code === 'ArrowRight') return '→';
  if (code === 'ArrowUp') return '↑';
  if (code === 'ArrowDown') return '↓';
  if (code === 'Semicolon') return ';';
  if (code === 'Quote') return "'";
  if (code === 'Comma') return ',';
  if (code === 'Period') return '.';
  if (code === 'Slash') return '/';
  return code.toUpperCase();
}
