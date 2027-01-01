export type GamePhase = 'title' | 'prep' | 'battle' | 'result';

export type BattleSubPhase = 'intro' | 'wave_transition' | 'minigame' | 'outro';

export type MinigameKind = 'balance' | 'voice' | 'interrogation' | 'gaze' | 'touchpanel';

export type DisguiseSlot = 'head' | 'body' | 'prop';

export type HeadId =
  | 'taped-mustache'
  | 'oil-marker-beard'
  | 'papa-sunglasses'
  | 'bald-wig'
  | 'cardboard-dandy';

export type BodyId =
  | 'trenchcoat-stack'
  | 'dad-oversize-suit'
  | 'platform-geta'
  | 'workman-vest'
  | 'muscle-balloon';

export type PropId =
  | 'fake-car-keys'
  | 'nikkei-newspaper'
  | 'voice-lozenge'
  | 'fake-id-sketch'
  | 'canned-black-coffee';

export type DisguiseItemId = HeadId | BodyId | PropId;

export type SynergyId =
  | 'synergy-hardboiled'
  | 'synergy-salaryman'
  | 'synergy-suspicious'
  | 'synergy-oyakata'
  | 'synergy-century-end';

export interface DisguiseLoadout {
  head: HeadId;
  body: BodyId;
  prop: PropId;
}

export interface StatModifiers {
  dandyPower: number;
  stability: number;
  sweatResist: number;
  stealth: number;
}

export interface DisguiseItemDef {
  id: DisguiseItemId;
  slot: DisguiseSlot;
  name: string;
  subtitle: string;
  description: string;
  stats: StatModifiers;
  unlockStageId: StageId | null;
  gadgetName?: string;
  gadgetSuspicionDrop?: number;
  gadgetSweatDrop?: number;
  gadgetCharges?: number;
  accentColor: string;
}

export interface SynergyDef {
  id: SynergyId;
  name: string;
  tagline: string;
  description: string;
  headIds: HeadId[];
  bodyIds: BodyId[];
  propIds: PropId[];
  bonusStats: Partial<StatModifiers>;
  scoreMultiplier: number;
  extraGadgetCharges: number;
}

export interface LoadoutStats {
  dandyPower: number;
  stability: number;
  sweatResist: number;
  stealth: number;
  scoreMultiplier: number;
  gadgetCharges: number;
  activeSynergyId: SynergyId | null;
}

export type StageId = 'stage-1' | 'stage-2' | 'stage-3' | 'stage-4' | 'stage-5';

export type ClerkThemeId =
  | 'night-parttimer'
  | 'veteran-auntie'
  | 'detective-student'
  | 'konbini-manager'
  | 'ai-judge';

export interface StageWaveBlueprint {
  kind: MinigameKind;
  intensity: number;
  durationMs: number;
  title: string;
}

export interface StageDef {
  id: StageId;
  number: number;
  clerkName: string;
  clerkTitle: string;
  shiftLabel: string;
  storeName: string;
  clerkTheme: ClerkThemeId;
  cigaretteOrderLine: string;
  difficultyStars: 1 | 2 | 3 | 4 | 5;
  accentColor: string;
  accentColor2: string;
  suspicionBaseRate: number;
  waves: StageWaveBlueprint[];
  unlocksOnClear: DisguiseItemId[];
  receiptProductName: string;
  receiptPrice: number;
}

export type EndingId =
  | 'win-cocoa'
  | 'win-dandy'
  | 'win-suspicious-legend'
  | 'win-boss-clear'
  | 'win-perfect'
  | 'fail-mustache'
  | 'fail-stack-collapse'
  | 'fail-voice-crack'
  | 'fail-interrogation'
  | 'fail-touchpanel'
  | 'fail-mom'
  | 'fail-sweat';

export interface EndingDef {
  id: EndingId;
  number: number;
  title: string;
  tag: string;
  victory: boolean;
  summary: string;
  stampText: string;
}

export type RankGrade = 'SSS' | 'SS' | 'S' | 'A' | 'B' | 'C' | 'F';

export type ClerkMood = 'calm' | 'curious' | 'suspicious' | 'furious' | 'impressed';

export type ProtagonistExpression = 'cool' | 'sweating' | 'panic' | 'dandy' | 'busted';

export type InterrogationTone = 'dandy' | 'safe' | 'gamble';

export interface InterrogationChoiceDef {
  index: 0 | 1 | 2;
  text: string;
  tone: InterrogationTone;
  suspicionDelta: number;
  scoreDelta: number;
  bluffSuccessChance?: number;
  bluffFailSuspicion?: number;
}

export interface InterrogationQuestionDef {
  id: string;
  clerkAffinity: ClerkThemeId[];
  questionText: string;
  choices: [InterrogationChoiceDef, InterrogationChoiceDef, InterrogationChoiceDef];
}

export interface BalanceState {
  kind: 'balance';
  tilt: number;
  tiltVelocity: number;
  sweetHalfWidth: number;
  windForce: number;
  brotherSneezeWarningMs: number;
  mustachePeel: number;
  mustacheNeedsFix: boolean;
  stabilityProgress: number;
  timeLeftMs: number;
  durationMs: number;
  steerDir: -1 | 0 | 1;
}

export type VoiceZone = 'falsetto' | 'dandy' | 'demon';

export interface VoiceState {
  kind: 'voice';
  pitch: number;
  sweetMin: number;
  sweetMax: number;
  targetLine: string;
  spokenProgress: number;
  isHolding: boolean;
  zone: VoiceZone;
  timeLeftMs: number;
  durationMs: number;
  crackCount: number;
}

export type InterrogationOutcome =
  | 'dandy'
  | 'safe'
  | 'bluff_win'
  | 'bluff_fail'
  | 'blunder'
  | 'timeout';

export interface InterrogationState {
  kind: 'interrogation';
  questionId: string;
  questionText: string;
  choices: Array<{
    index: 0 | 1 | 2;
    text: string;
    tone: InterrogationTone;
  }>;
  timeLeftMs: number;
  durationMs: number;
  answeredIndex: number | null;
  lastOutcome: InterrogationOutcome | null;
  roundIndex: number;
  totalRounds: number;
}

export type GazeJudgment = 'perfect' | 'good' | 'miss';

export interface GazeState {
  kind: 'gaze';
  scanPos: number;
  scanDir: -1 | 1;
  scanSpeed: number;
  weakSpotStart: number;
  weakSpotEnd: number;
  strikesRemaining: number;
  dodgesLanded: number;
  dodgesRequired: number;
  cooldownMs: number;
  lastJudgment: GazeJudgment | null;
  timeLeftMs: number;
  durationMs: number;
}

export type TouchPanelDecoyKind = 'minor' | 'errand' | 'mom';

export interface TouchPanelButton {
  id: string;
  label: string;
  isTarget: boolean;
  decoyKind?: TouchPanelDecoyKind;
  x: number;
  y: number;
  w: number;
  h: number;
  vx: number;
  vy: number;
  slotIndex: 1 | 2 | 3 | 4;
  exhaustedMs: number;
  dodgeCharges: number;
}

export interface TouchPanelState {
  kind: 'touchpanel';
  promptTitle: string;
  stepIndex: number;
  totalSteps: number;
  buttons: TouchPanelButton[];
  timeLeftMs: number;
  durationMs: number;
  lastFeedback: string | null;
}

export type MinigameState =
  | BalanceState
  | VoiceState
  | InterrogationState
  | GazeState
  | TouchPanelState;

export interface BattleState {
  mode: 'stage' | 'endless';
  stageId: StageId;
  endlessWave: number;
  subPhase: BattleSubPhase;
  subPhaseTimerMs: number;
  suspicion: number;
  sweat: number;
  progress: number;
  score: number;
  combo: number;
  maxCombo: number;
  dandyMeter: number;
  gadgetChargesLeft: number;
  gadgetActiveMs: number;
  waveIndex: number;
  totalWaves: number;
  activeMinigame: MinigameState | null;
  paused: boolean;
  elapsedMs: number;
  mistakeCounts: Record<MinigameKind, number>;
  clerkMood: ClerkMood;
  protagonistExpression: ProtagonistExpression;
  beardDripLevel: number;
  suitInflation: number;
  brotherPeekAmount: number;
}

export interface ReceiptItem {
  name: string;
  price: number;
}

export interface ResultSummary {
  victory: boolean;
  endingId: EndingId;
  stageId: StageId;
  mode: 'stage' | 'endless';
  endlessCleared: number;
  score: number;
  rank: RankGrade;
  maxCombo: number;
  finalSuspicion: number;
  elapsedMs: number;
  loadout: DisguiseLoadout;
  activeSynergyId: SynergyId | null;
  newlyUnlockedItems: DisguiseItemId[];
  isNewEnding: boolean;
  isNewBest: boolean;
  receiptItems: ReceiptItem[];
}

export interface SaveData {
  version: 1;
  clearedStages: StageId[];
  stageBestScores: Partial<Record<StageId, number>>;
  stageBestRanks: Partial<Record<StageId, RankGrade>>;
  endlessBestStores: number;
  endlessBestScore: number;
  unlockedEndings: EndingId[];
  unlockedItems: DisguiseItemId[];
  muted: boolean;
  totalRuns: number;
  totalWins: number;
}

export interface GameSnapshot {
  phase: GamePhase;
  selectedStageId: StageId;
  loadout: DisguiseLoadout;
  computedStats: LoadoutStats;
  battle: BattleState | null;
  result: ResultSummary | null;
  save: SaveData;
}

export type EngineInput =
  | { type: 'balance_steer'; dir: -1 | 0 | 1 }
  | { type: 'balance_fix_mustache' }
  | { type: 'voice_hold'; holding: boolean }
  | { type: 'interrogation_answer'; choiceIndex: 0 | 1 | 2 }
  | { type: 'gaze_dodge' }
  | { type: 'touchpanel_tap'; buttonId: string }
  | { type: 'touchpanel_miss' }
  | { type: 'touchpanel_pointer'; x: number; y: number }
  | { type: 'use_gadget' }
  | { type: 'skip_intro' };

export type GameEvent =
  | { type: 'door_chime'; stageId: StageId }
  | { type: 'wave_start'; waveIndex: number; kind: MinigameKind; title: string }
  | { type: 'mustache_peel_warn'; peel: number }
  | { type: 'mustache_fixed' }
  | { type: 'brother_sneeze'; intensity: number }
  | { type: 'voice_crack'; zone: 'falsetto' }
  | { type: 'voice_demon'; zone: 'demon' }
  | { type: 'voice_dandy_hit'; progress: number }
  | { type: 'interrogation_result'; outcome: InterrogationOutcome; choiceIndex: number | null; scoreDelta: number; suspicionDelta: number }
  | { type: 'gaze_result'; judgment: GazeJudgment; dodgesLanded: number; dodgesRequired: number }
  | { type: 'touchpanel_step_hit'; stepIndex: number; totalSteps: number }
  | { type: 'touchpanel_decoy_hit'; decoyKind: TouchPanelDecoyKind; label: string }
  | { type: 'touchpanel_dodge'; buttonId: string }
  | { type: 'gadget_activated'; propId: PropId; suspicionDrop: number }
  | { type: 'suspicion_danger'; suspicion: number }
  | { type: 'wave_cleared'; waveIndex: number; kind: MinigameKind; scoreBonus: number }
  | { type: 'battle_finished'; victory: boolean; endingId: EndingId; rank: RankGrade; score: number };

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}
