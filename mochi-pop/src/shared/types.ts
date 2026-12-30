export type TierId = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

export type CritterSilhouette =
  | 'chick'
  | 'hamster'
  | 'frog'
  | 'bunny'
  | 'cat'
  | 'penguin'
  | 'shiba'
  | 'bear'
  | 'unicorn'
  | 'angel';

export type ThemeId =
  | 'strawberry_milk'
  | 'dreamy_starlight'
  | 'matcha_cafe'
  | 'soda_beach';

export type HatId =
  | 'none'
  | 'ribbon'
  | 'crown'
  | 'strawberry_leaf'
  | 'angel_halo'
  | 'flower_crown'
  | 'star_clip';

export type Rarity = 'common' | 'rare' | 'super_rare';

export type GamePhase = 'title' | 'playing' | 'paused' | 'gameover';

export type DropItemKind = 'critter' | 'rainbow_star';

export type SkillId = 'rainbow_star' | 'puni_shake' | 'sparkle_pop';

export type CritterMood = 'happy' | 'excited' | 'nervous' | 'bliss';

export interface CritterSpec {
  tier: TierId;
  id: string;
  nameJa: string;
  subtitleJa: string;
  radius: number;
  mass: number;
  mergeScore: number;
  feverGain: number;
  bodyColor: string;
  bellyColor: string;
  accentColor: string;
  cheekColor: string;
  outlineColor: string;
  silhouette: CritterSilhouette;
}

export interface ThemeSpec {
  id: ThemeId;
  nameJa: string;
  descriptionJa: string;
  unlockSource: 'default' | 'gacha';
  rarity: Rarity;
  bgGradient: [string, string, string];
  jarBg: string;
  jarBorder: string;
  accentColor: string;
  accentSoft: string;
  textColor: string;
}

export interface HatSpec {
  id: HatId;
  nameJa: string;
  descriptionJa: string;
  unlockSource: 'default' | 'gacha';
  rarity: Rarity;
}

export type MissionKind =
  | 'reach_score'
  | 'reach_combo'
  | 'merge_count'
  | 'create_tier'
  | 'trigger_fever'
  | 'use_skill';

export interface MissionTemplate {
  id: string;
  titleJa: string;
  kind: MissionKind;
  target: number;
  targetTier?: TierId;
  rewardStars: number;
}

export interface MochiBody {
  id: number;
  kind: DropItemKind;
  tier: TierId;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  angle: number;
  angularVel: number;
  squashX: number;
  squashY: number;
  ageSec: number;
  justMergedSec: number;
  hasCollided: boolean;
  dangerTimerSec: number;
  mood: CritterMood;
  blinkOffset: number;
}

export interface ActiveMission {
  id: string;
  titleJa: string;
  kind: MissionKind;
  target: number;
  targetTier?: TierId;
  progress: number;
  rewardStars: number;
  completed: boolean;
}

export interface SkillState {
  rainbowStarCharges: number;
  rainbowStarNextScore: number;
  shakeCharges: number;
  shakeCooldownDrops: number;
  sparklePopCharges: number;
  sparklePopTargeting: boolean;
}

export interface RunStats {
  score: number;
  displayCombo: number;
  maxCombo: number;
  totalMerges: number;
  totalDrops: number;
  feverCount: number;
  highestTierReached: TierId;
  starsEarnedThisRun: number;
  newDiscoveriesThisRun: TierId[];
}

export type GachaItem =
  | {
      kind: 'theme';
      id: ThemeId;
      nameJa: string;
      rarity: Rarity;
      isNew: boolean;
      duplicateRefundStars: number;
    }
  | {
      kind: 'hat';
      id: HatId;
      nameJa: string;
      rarity: Rarity;
      isNew: boolean;
      duplicateRefundStars: number;
    };

export interface PersistedProfile {
  version: number;
  bestScore: number;
  starCandies: number;
  discoveredTiers: TierId[];
  unlockedThemes: ThemeId[];
  unlockedHats: HatId[];
  selectedTheme: ThemeId;
  selectedHat: HatId;
  lifetimeMerges: number;
  lifetimeGames: number;
  bestCombo: number;
  muted: boolean;
  bgmEnabled: boolean;
}

export interface DropPreview {
  kind: DropItemKind;
  tier: TierId;
}

export interface GameState {
  phase: GamePhase;
  elapsedSec: number;
  bodies: readonly MochiBody[];
  craneX: number;
  currentDrop: DropPreview;
  nextDrop: DropPreview;
  dropCooldownSec: number;
  comboCount: number;
  comboTimerSec: number;
  feverGauge: number;
  feverActive: boolean;
  feverRemainingSec: number;
  feverBonusPool: number;
  dangerRatio: number;
  dangerLineY: number;
  skills: SkillState;
  stats: RunStats;
  missions: readonly ActiveMission[];
  profile: PersistedProfile;
}

export type GameEvent =
  | { type: 'drop'; x: number; y: number; kind: DropItemKind; tier: TierId }
  | { type: 'bounce'; x: number; y: number; tier: TierId; intensity: number }
  | {
      type: 'merge';
      x: number;
      y: number;
      fromTier: TierId;
      toTier: TierId;
      points: number;
      combo: number;
      isFever: boolean;
      isWildcard: boolean;
    }
  | { type: 'miracle_big_bang'; x: number; y: number; points: number; bonusStars: number }
  | { type: 'fever_start'; durationSec: number }
  | { type: 'fever_end'; bonusPoints: number; bonusStars: number }
  | { type: 'skill_shake' }
  | { type: 'skill_pop'; x: number; y: number; tier: TierId; bonusStars: number }
  | { type: 'skill_rainbow_armed' }
  | { type: 'new_discovery'; tier: TierId }
  | { type: 'mission_complete'; missionId: string; titleJa: string; rewardStars: number }
  | { type: 'danger_warning'; ratio: number }
  | { type: 'game_over'; score: number; isNewBest: boolean; starsEarned: number };

export interface StorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface EngineOptions {
  seed?: number;
  storage?: StorageAdapter;
}

export type GachaRollResult =
  | { ok: true; item: GachaItem }
  | { ok: false; reason: 'insufficient_stars' };

export interface MochiGameEngine {
  getState(): GameState;
  drainEvents(): GameEvent[];
  startNewGame(): void;
  returnToTitle(): void;
  setPaused(paused: boolean): void;
  setCraneX(worldX: number): void;
  moveCraneBy(deltaX: number): void;
  dropCurrent(): boolean;
  activateRainbowStar(): boolean;
  activatePuniShake(): boolean;
  toggleSparklePopMode(): boolean;
  tryPopAt(worldX: number, worldY: number): boolean;
  step(dtSec: number): GameEvent[];
  getLandingPreviewY(): number;
  rollGacha(): GachaRollResult;
  selectTheme(themeId: ThemeId): boolean;
  selectHat(hatId: HatId): boolean;
  setAudioSettings(settings: { muted?: boolean; bgmEnabled?: boolean }): void;
}
