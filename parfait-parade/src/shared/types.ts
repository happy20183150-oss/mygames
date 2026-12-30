export type CharacterId = 'milfy' | 'pomupomu' | 'luna' | 'sugar';

export type WeaponId =
  | 'strawberry_wand'
  | 'pudding_bomb'
  | 'macaron_boomerang'
  | 'whip_orbit'
  | 'ramune_beam'
  | 'cotton_vortex';

export type CharmId =
  | 'heart_ribbon'
  | 'caramel_crown'
  | 'rainbow_spoon'
  | 'sugar_bell'
  | 'star_pierce'
  | 'fluffy_wing';

export type EvolutionId =
  | 'evo_strawberry_meteor'
  | 'evo_royal_pudding'
  | 'evo_macaron_galaxy'
  | 'evo_angel_barrier'
  | 'evo_star_constellation'
  | 'evo_dream_blackhole';

export type EnemyKind =
  | 'marshmallow'
  | 'donut'
  | 'gummy_bear'
  | 'teacup_sprite'
  | 'biscuit_knight'
  | 'candy_train'
  | 'pinata_cake';

export type BossKind = 'king_pudding' | 'macaron_queen';

export type ActId = 0 | 1 | 2;

export type StageId =
  | 'parfait_promenade'
  | 'matcha_garden'
  | 'choco_volcano'
  | 'galaxy_patisserie';

export type SlotSymbolId =
  | 'berry'
  | 'pudding'
  | 'macaron'
  | 'star'
  | 'crown'
  | 'rainbow';

export type GamePhase =
  | 'title'
  | 'playing'
  | 'levelup'
  | 'chest'
  | 'paused'
  | 'victory'
  | 'gameover';

export type ExpressionState =
  | 'happy'
  | 'excited'
  | 'surprised'
  | 'dizzy'
  | 'bliss'
  | 'nervous';

export type AtelierUpgradeId =
  | 'sweet_power'
  | 'fluffy_heart'
  | 'ribbon_dash'
  | 'star_magnet'
  | 'kirakira_luck'
  | 'parfait_fever';

export type AchievementId =
  | 'first_parade'
  | 'parry_sparkle'
  | 'combo_100'
  | 'first_evolution'
  | 'fever_dancer'
  | 'jackpot_lucky'
  | 'king_pudding_clear'
  | 'macaron_queen_clear'
  | 'evo_collector'
  | 'boss_breaker';

export type ProjectileVisual =
  | 'strawberry'
  | 'strawberry_meteor'
  | 'pudding'
  | 'royal_pudding'
  | 'macaron'
  | 'rainbow_macaron'
  | 'cream_orb'
  | 'angel_wing'
  | 'counter_star'
  | 'pink_candy'
  | 'custard_drop'
  | 'dash_cream';

export type ZoneKind =
  | 'caramel_puddle'
  | 'cotton_vortex'
  | 'dream_blackhole'
  | 'heal_nova'
  | 'meteor_impact';

export type PickupKind =
  | 'xp_small'
  | 'xp_big'
  | 'coin'
  | 'heart'
  | 'magnet_star'
  | 'chest';

export interface EquippedWeaponState {
  id: WeaponId;
  level: number;
  evolved: boolean;
  evolutionId?: EvolutionId;
}

export interface EquippedCharmState {
  id: CharmId;
  level: number;
}

export interface PlayerSnapshot {
  x: number;
  y: number;
  vx: number;
  vy: number;
  facingAngle: number;
  radius: number;
  hp: number;
  maxHp: number;
  characterId: CharacterId;
  level: number;
  xp: number;
  xpToNext: number;
  dashCooldown: number;
  dashMaxCooldown: number;
  dashActiveSec: number;
  invulnSec: number;
  hitFlash: number;
  expression: ExpressionState;
  walkPhase: number;
  parryHintNearby: boolean;
  equippedWeapons: EquippedWeaponState[];
  equippedCharms: EquippedCharmState[];
}

export interface BuddyFollower {
  id: string;
  weaponId: WeaponId;
  evolved: boolean;
  x: number;
  y: number;
  facingAngle: number;
  bouncePhase: number;
  expression: ExpressionState;
}

export interface EnemyEntity {
  id: number;
  kind: EnemyKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  hp: number;
  maxHp: number;
  hitFlash: number;
  bouncePhase: number;
  facingAngle: number;
  expression: ExpressionState;
  slowSec: number;
  shieldHp: number;
  trainIndex?: number;
  isElite: boolean;
}

export interface BossEntity {
  id: number;
  kind: BossKind;
  name: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  hp: number;
  maxHp: number;
  guard: number;
  maxGuard: number;
  brokenSec: number;
  phaseIndex: 1 | 2;
  hitFlash: number;
  bouncePhase: number;
  expression: ExpressionState;
  attackState: 'idle' | 'windup' | 'attack' | 'dizzy';
}

export interface ProjectileEntity {
  id: number;
  owner: 'player' | 'enemy';
  visual: ProjectileVisual;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  angle: number;
  life: number;
  maxLife: number;
  parryable: boolean;
  evolved: boolean;
  bouncesLeft?: number;
}

export interface LightningArc {
  id: number;
  points: Array<{ x: number; y: number }>;
  life: number;
  maxLife: number;
  evolved: boolean;
}

export interface FieldZone {
  id: number;
  kind: ZoneKind;
  x: number;
  y: number;
  radius: number;
  life: number;
  maxLife: number;
  evolved: boolean;
  spinAngle: number;
}

export interface TelegraphZone {
  id: number;
  shape: 'circle' | 'beam';
  x: number;
  y: number;
  radius: number;
  endX?: number;
  endY?: number;
  width?: number;
  progress: number;
  kind: 'slam' | 'beam' | 'ring';
}

export interface PickupEntity {
  id: number;
  kind: PickupKind;
  x: number;
  y: number;
  value: number;
  magnetized: boolean;
  bobPhase: number;
  bossChest?: boolean;
}

export interface StickVisualState {
  active: boolean;
  originX: number;
  originY: number;
  currentX: number;
  currentY: number;
  dx: number;
  dy: number;
}

export interface FeverState {
  gauge: number;
  maxGauge: number;
  active: boolean;
  remainingSec: number;
  durationSec: number;
}

export type DraftCardKind = 'weapon' | 'charm' | 'evolution' | 'treat';
export type DraftCardRarity = 'common' | 'rare' | 'ssr' | 'evolution';

export interface DraftCard {
  id: string;
  kind: DraftCardKind;
  rarity: DraftCardRarity;
  title: string;
  description: string;
  icon: string;
  color: string;
  weaponId?: WeaponId;
  charmId?: CharmId;
  evolutionId?: EvolutionId;
  currentLevel: number;
  nextLevel: number;
  isNew: boolean;
  synergyLabel?: string;
}

export interface DraftOffer {
  cards: DraftCard[];
  rerollsLeft: number;
  levelReached: number;
}

export interface ChestRewardItem {
  id: string;
  kind: 'weapon' | 'charm' | 'evolution' | 'coins' | 'heal';
  title: string;
  subtitle: string;
  icon: string;
  color: string;
  weaponId?: WeaponId;
  charmId?: CharmId;
  evolutionId?: EvolutionId;
  amount?: number;
}

export interface ChestRouletteState {
  won: boolean;
  isReach: boolean;
  reels: [SlotSymbolId, SlotSymbolId, SlotSymbolId];
  oddsDenominator: number;
  slotCount: 0 | 3 | 5;
  rewards: ChestRewardItem[];
  bonusCoins: number;
  isJackpot: boolean;
}

export interface RunSummary {
  victory: boolean;
  endlessMode: boolean;
  stageId: StageId;
  score: number;
  bestScore: number;
  isNewRecord: boolean;
  elapsedSec: number;
  levelReached: number;
  koCount: number;
  maxCombo: number;
  parryCount: number;
  bossBreakCount: number;
  runCoins: number;
  totalCoins: number;
  evolutionsUnlocked: EvolutionId[];
}

export interface SaveData {
  coins: number;
  bestScore: number;
  totalRuns: number;
  unlockedCharacters: CharacterId[];
  selectedCharacter: CharacterId;
  selectedStage: StageId;
  clearedStages: StageId[];
  atelierLevels: Record<AtelierUpgradeId, number>;
  discoveredEvolutions: EvolutionId[];
  discoveredEnemies: EnemyKind[];
  discoveredBosses: BossKind[];
  achievementProgress: Record<AchievementId, number>;
  claimedAchievements: AchievementId[];
  soundMuted: boolean;
}

export interface GameSnapshot {
  worldWidth: number;
  worldHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  camera: { x: number; y: number; shake: number };
  phase: GamePhase;
  stageId: StageId;
  elapsedSec: number;
  runDurationSec: number;
  endlessMode: boolean;
  actId: ActId;
  actBlend: number;
  hitStopSec: number;
  player: PlayerSnapshot;
  buddies: BuddyFollower[];
  enemies: EnemyEntity[];
  boss: BossEntity | null;
  projectiles: ProjectileEntity[];
  lightningArcs: LightningArc[];
  zones: FieldZone[];
  telegraphs: TelegraphZone[];
  pickups: PickupEntity[];
  stick: StickVisualState;
  combo: number;
  maxCombo: number;
  comboTimer: number;
  comboWindowSec: number;
  fever: FeverState;
  score: number;
  runCoins: number;
  koCount: number;
  parryCount: number;
  bossBreakCount: number;
  activeDraft: DraftOffer | null;
  activeChest: ChestRouletteState | null;
  runSummary: RunSummary | null;
  save: Readonly<SaveData>;
  uiRevision: number;
}

export type GameEvent =
  | { type: 'hit'; x: number; y: number; damage: number; crit: boolean; isBoss: boolean }
  | {
      type: 'ko';
      x: number;
      y: number;
      enemyKind: EnemyKind;
      isElite: boolean;
      scoreGained: number;
      combo: number;
    }
  | { type: 'parry'; x: number; y: number; reflectedCount: number; feverGain: number }
  | { type: 'dash'; x: number; y: number; angle: number; characterId: CharacterId }
  | { type: 'pickup'; x: number; y: number; kind: PickupKind; value: number; comboChain: number }
  | { type: 'levelup'; level: number }
  | { type: 'evolution'; evolutionId: EvolutionId; name: string; x: number; y: number }
  | { type: 'fever_start' }
  | { type: 'fever_end' }
  | { type: 'boss_spawn'; bossKind: BossKind; name: string }
  | { type: 'boss_break'; bossKind: BossKind; x: number; y: number }
  | { type: 'boss_ko'; bossKind: BossKind; x: number; y: number; coins: number }
  | { type: 'chest_open'; won: boolean; slotCount: 0 | 3 | 5; isJackpot: boolean }
  | { type: 'player_hit'; x: number; y: number; damage: number; hpAfter: number }
  | { type: 'stage_act_change'; actId: ActId; title: string }
  | { type: 'combo_milestone'; combo: number; label: string }
  | { type: 'bowling_hit'; x: number; y: number; damage: number };

export type DebugTriggerAction =
  | 'levelup'
  | 'fever'
  | 'chest_miss'
  | 'chest3'
  | 'chest5'
  | 'midboss'
  | 'finalboss'
  | 'boss_break'
  | 'victory'
  | 'gameover';

export interface StickInputVisual {
  active: boolean;
  originX: number;
  originY: number;
  currentX: number;
  currentY: number;
}

export interface GameEngineAPI {
  step(dtSec: number): void;
  getSnapshot(): Readonly<GameSnapshot>;
  consumeEvents(): GameEvent[];
  setViewport(width: number, height: number): void;
  setMoveInput(dx: number, dy: number, stickVisual?: StickInputVisual): void;
  triggerDash(): void;
  selectCharacter(id: CharacterId): boolean;
  selectStage(id: StageId): boolean;
  unlockCharacter(id: CharacterId): boolean;
  startRun(characterId?: CharacterId, stageId?: StageId): void;
  pickDraftCard(index: number): void;
  rerollDraft(): boolean;
  confirmChest(): void;
  togglePause(): void;
  continueEndless(): void;
  returnToTitle(): void;
  buyAtelierUpgrade(id: AtelierUpgradeId): boolean;
  claimAchievement(id: AchievementId): boolean;
  toggleMute(): void;
  debugTrigger?(action: DebugTriggerAction): void;
}
