export type TeamSide = 'A' | 'B';

export type CharacterId = 'kaze' | 'garo' | 'terra' | 'pulse' | 'nyx' | 'volt';

export type TacticalRole = 'auto' | 'striker' | 'playmaker' | 'enforcer' | 'sweeper';

export type TacticalPresetId =
  | 'balanced'
  | 'high_press'
  | 'counter_strike'
  | 'brawl_rush'
  | 'tiki_taka'
  | 'protect_ace';

export type OvertimeMode = 'golden_goal' | 'draw';

export type GrowthCurve = 'early' | 'standard' | 'late' | 'prodigy';

export type PersonalityTrait =
  | 'clutch'
  | 'lone_wolf'
  | 'captain'
  | 'specialist'
  | 'hot_blooded'
  | 'calm';

export interface ProPlayer {
  id: string;
  name: string;
  handle: string;
  tag: string;
  /** Core human attributes (1..100). */
  reaction: number;
  mechanics: number;
  decision: number;
  tactics: number;
  teamwork: number;
  mental: number;
  /** Character-specific mastery (0..100). */
  mastery: Record<CharacterId, number>;
  /** Phase 6 career / management hooks. */
  age: number;
  potential: number;
  growthCurve: GrowthCurve;
  salary: number;
  marketValue: number;
  contractYears: number;
  trait: PersonalityTrait;
  bio: string;
}

export interface CharacterSkillSpec {
  id: ActiveZoneKind;
  name: string;
  enName: string;
  cooldownSec: number;
  description: string;
  tacticalHint: string;
}

export interface CharacterSpec {
  id: CharacterId;
  name: string;
  enName: string;
  archetype: string;
  roleHint: TacticalRole;
  /** Base chassis attributes (1..100). */
  moveSpeed: number;
  attackPower: number;
  durability: number;
  attackRange: number;
  ballControl: number;
  evasion: number;
  /** Combat frame data. */
  attackWindupSec: number;
  attackActiveSec: number;
  attackRecoverySec: number;
  attackArcDeg: number;
  attackCooldownSec: number;
  knockbackBase: number;
  poise: number;
  skill: CharacterSkillSpec;
  /** Explicit symmetric matchup table: 1 = favorable, 0 = even, -1 = unfavorable. */
  matchups: Record<CharacterId, -1 | 0 | 1>;
  /** Visual identity. */
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  summary: string;
}

export interface CharacterPatchOverride {
  moveSpeedMult?: number;
  attackPowerMult?: number;
  durabilityMult?: number;
  ballControlMult?: number;
  evasionMult?: number;
  skillCooldownMult?: number;
}

export interface BalancePatch {
  id: string;
  name: string;
  notes: string;
  overrides: Partial<Record<CharacterId, CharacterPatchOverride>>;
}

export interface MatchRules {
  teamSize: 2 | 3 | 4;
  matchDurationSec: number;
  /** 0 = no score cap; match runs for full duration. */
  scoreLimit: number;
  overtimeMode: OvertimeMode;
  fieldWidth: number;
  fieldHeight: number;
  goalWidth: number;
  hpScale: number;
  knockbackScale: number;
  respawnSec: number;
  ballSpeedScale: number;
  skillCooldownScale: number;
  staminaRegenScale: number;
}

export interface TeamTactics {
  preset: TacticalPresetId;
  /** 0..100 */
  pressHeight: number;
  /** 0..100 */
  combatAggression: number;
  /** 0..100 */
  passTendency: number;
  /** 0..100 */
  peelPriority: number;
  /** 0..100 */
  skillDiscipline: number;
  /** Optional designated Ace slot index (0..teamSize-1). */
  aceSlotIndex: number | null;
}

export interface LineupSlot {
  player: ProPlayer;
  characterId: CharacterId;
  role: TacticalRole;
}

export interface TeamSetup {
  name: string;
  shortName: string;
  primaryColor: string;
  accentColor: string;
  lineup: LineupSlot[];
  tactics: TeamTactics;
}

export interface MatchConfig {
  seed: number;
  rules: MatchRules;
  teamA: TeamSetup;
  teamB: TeamSetup;
  patch: BalancePatch;
}

export interface EffectiveProfile {
  baseOvr: number;
  characterMastery: number;
  effectiveOvr: number;
  effectiveReaction: number;
  effectiveMechanics: number;
  effectiveDecision: number;
  effectiveTactics: number;
  effectiveTeamwork: number;
  effectiveMental: number;
  pilotEfficiency: number;
  skillEfficiency: number;
  reactionIntervalTicks: number;
  specialistBonus: number;
}

export type UnitActionState =
  | 'idle'
  | 'move'
  | 'attack_windup'
  | 'attack_active'
  | 'attack_recovery'
  | 'dodge'
  | 'skill'
  | 'hitstun'
  | 'knocked_down'
  | 'respawning';

export type AiIntentType =
  | 'DRIBBLE'
  | 'PASS'
  | 'FLY_PASS'
  | 'SHOOT'
  | 'MAKE_RUN'
  | 'PEEL_GUARD'
  | 'PRESS_CARRIER'
  | 'INTERCEPT'
  | 'GOAL_GUARD'
  | 'BRAWL_KO'
  | 'CHASE_BALL'
  | 'AERIAL_CONTEST'
  | 'RECOVER'
  | 'KICKOFF';

export interface UnitState {
  id: string;
  team: TeamSide;
  slotIndex: number;
  playerId: string;
  playerName: string;
  playerHandle: string;
  characterId: CharacterId;
  role: TacticalRole;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: number;
  radius: number;
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  actionState: UnitActionState;
  actionTimer: number;
  actionDuration: number;
  attackCooldown: number;
  dodgeCooldown: number;
  skillCooldown: number;
  skillMaxCooldown: number;
  invulnTimer: number;
  respawnTimer: number;
  slowTimer: number;
  buffTimer: number;
  /** -1 (tilted) to +1 (in the zone). */
  composure: number;
  baseOvr: number;
  effectiveOvr: number;
  mastery: number;
  aiIntent: AiIntentType;
  intentTargetX: number;
  intentTargetY: number;
  intentTargetUnitId: string | null;
  animPhase: number;
}

export interface BallState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Altitude above pitch in world units (0 = grounded). */
  z: number;
  /** Vertical velocity in world units/sec. */
  vz: number;
  /** True while ball is on a lofted flight (fly pass). */
  isLob: boolean;
  /** Predicted ground touchdown point while airborne (null when grounded). */
  landingX: number | null;
  landingY: number | null;
  /** Exact catch / aerial contest radius around (landingX, landingY). */
  landingRadius: number;
  /** Remaining flight time in seconds until touchdown (0 when grounded). */
  timeToLandSec: number;
  /** Initial flight duration in seconds for the current lob (for UI countdown ring). */
  lobTotalSec: number;
  /** Takeoff origin on the pitch (for parabolic trajectory rendering). */
  lobOriginX: number | null;
  lobOriginY: number | null;
  radius: number;
  spin: number;
  carrierId: string | null;
  lastTouchUnitId: string | null;
  lastTouchTeam: TeamSide | null;
  assistCandidateUnitId: string | null;
  isPowerShot: boolean;
  powerShotTeam: TeamSide | null;
  trail: Array<{ x: number; y: number; z: number }>;
}

export type ActiveZoneKind =
  | 'aegis_wall'
  | 'gravity_vortex'
  | 'thunder_cage'
  | 'meteor_shockwave'
  | 'sonic_trail'
  | 'shadow_blink';

export interface ActiveZone {
  id: string;
  kind: ActiveZoneKind;
  team: TeamSide;
  ownerUnitId: string;
  x: number;
  y: number;
  facing: number;
  radius: number;
  width?: number;
  height?: number;
  targetX?: number;
  targetY?: number;
  remainingSec: number;
  durationSec: number;
}

export type VfxCueKind =
  | 'hit'
  | 'heavy_hit'
  | 'perfect_dodge'
  | 'steal'
  | 'knockdown'
  | 'kick'
  | 'fly_pass'
  | 'aerial_win'
  | 'volley_shot'
  | 'power_shot'
  | 'save'
  | 'skill_cast'
  | 'goal'
  | 'whistle'
  | 'wall_bounce';

export interface VfxCue {
  id: number;
  tick: number;
  kind: VfxCueKind;
  x: number;
  y: number;
  angle?: number;
  team?: TeamSide;
  characterId?: CharacterId;
  intensity?: number;
  label?: string;
}

export type MatchEventKind =
  | 'kickoff'
  | 'goal'
  | 'save'
  | 'steal'
  | 'knockdown'
  | 'perfect_dodge'
  | 'skill_cast'
  | 'fly_pass'
  | 'aerial_win'
  | 'volley_shot'
  | 'power_shot'
  | 'overtime'
  | 'tactics_change'
  | 'match_end';

export interface MatchEvent {
  id: number;
  tick: number;
  clockText: string;
  kind: MatchEventKind;
  team?: TeamSide;
  actorUnitId?: string;
  targetUnitId?: string;
  text: string;
}

export interface GoalRecord {
  id: number;
  tick: number;
  clockText: string;
  team: TeamSide;
  scorerUnitId: string;
  scorerHandle: string;
  scorerCharacterId: CharacterId;
  assisterUnitId: string | null;
  assisterHandle: string | null;
  isPowerShot: boolean;
  isVolley: boolean;
  isOvertime: boolean;
}

export interface PlayerMatchStats {
  unitId: string;
  team: TeamSide;
  playerHandle: string;
  playerName: string;
  characterId: CharacterId;
  baseOvr: number;
  mastery: number;
  effectiveOvr: number;
  goals: number;
  assists: number;
  shots: number;
  shotsOnTarget: number;
  volleyShots: number;
  volleyGoals: number;
  passesAttempted: number;
  passesCompleted: number;
  flyPassesAttempted: number;
  flyPassesCompleted: number;
  aerialContestsWon: number;
  steals: number;
  saves: number;
  damageDealt: number;
  knockdownsDealt: number;
  timesKnockedDown: number;
  perfectDodges: number;
  skillsUsed: number;
  possessionSec: number;
  mvpScore: number;
}

export interface TeamMatchStats {
  score: number;
  possessionSec: number;
  possessionPct: number;
  shots: number;
  shotsOnTarget: number;
  volleyShots: number;
  volleyGoals: number;
  passesAttempted: number;
  passesCompleted: number;
  flyPassesAttempted: number;
  flyPassesCompleted: number;
  aerialContestsWon: number;
  steals: number;
  saves: number;
  damageDealt: number;
  knockdownsDealt: number;
  perfectDodges: number;
  skillsUsed: number;
}

export type MatchPhase =
  | 'kickoff'
  | 'playing'
  | 'goal_scored'
  | 'overtime_kickoff'
  | 'finished';

export interface MatchState {
  seed: number;
  tick: number;
  fixedDt: number;
  phase: MatchPhase;
  phaseTimer: number;
  clockSec: number;
  elapsedSec: number;
  isOvertime: boolean;
  rules: MatchRules;
  teamAName: string;
  teamAShort: string;
  teamAColor: string;
  teamATactics: TeamTactics;
  teamBName: string;
  teamBShort: string;
  teamBColor: string;
  teamBTactics: TeamTactics;
  scoreA: number;
  scoreB: number;
  winner: TeamSide | 'draw' | null;
  units: UnitState[];
  ball: BallState;
  activeZones: ActiveZone[];
  vfxCues: VfxCue[];
  goals: GoalRecord[];
  lastGoal: GoalRecord | null;
  events: MatchEvent[];
  playerStats: Record<string, PlayerMatchStats>;
  teamStats: { A: TeamMatchStats; B: TeamMatchStats };
  mvpUnitId: string | null;
}

export interface BatchMatchSeedSummary {
  seed: number;
  scoreA: number;
  scoreB: number;
  winner: TeamSide | 'draw';
  totalKnockdowns: number;
  mvpHandle: string;
  mvpTeam: TeamSide;
}

export interface BatchPlayerAggregate {
  key: string;
  team: TeamSide;
  playerHandle: string;
  characterId: CharacterId;
  baseOvr: number;
  mastery: number;
  effectiveOvr: number;
  avgGoals: number;
  avgAssists: number;
  avgSteals: number;
  avgKnockdowns: number;
  avgSaves: number;
  avgMvpScore: number;
  mvpCount: number;
}

export interface BatchSimulationReport {
  matchCount: number;
  winsA: number;
  winsB: number;
  draws: number;
  winRateA: number;
  winRateB: number;
  avgScoreA: number;
  avgScoreB: number;
  avgTotalGoals: number;
  avgKnockdowns: number;
  avgPassesPerMatch: number;
  avgStealsPerMatch: number;
  playerAggregates: BatchPlayerAggregate[];
  matches: BatchMatchSeedSummary[];
}

export interface ShowcaseScenario {
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  description: string;
  highlightNote: string;
  config: MatchConfig;
}
