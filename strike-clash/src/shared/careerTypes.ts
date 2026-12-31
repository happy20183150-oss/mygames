import type {
  BalancePatch,
  CharacterId,
  MatchConfig,
  ProPlayer,
  TacticalPresetId,
  TacticalRole,
  TeamSide,
  TeamTactics,
} from './types';

export type DivisionId = 1 | 2;

export type ClubRegion = 'JP' | 'KR' | 'CN' | 'EU' | 'NA' | 'SEA' | 'BR';

export type CompetitionKind =
  | 'league_div1'
  | 'league_div2'
  | 'playoff'
  | 'masters'
  | 'worlds';

export type CareerPhase =
  | 'regular_season'
  | 'masters_cup'
  | 'playoff'
  | 'worlds'
  | 'offseason';

export type TrainingFocus =
  | 'balanced'
  | 'mechanics'
  | 'tactics'
  | 'mental'
  | 'character'
  | 'rest';

export type CoachSpecialty =
  | 'mechanics'
  | 'tactics'
  | 'mastery'
  | 'mental'
  | 'scouting';

export type FacilityId =
  | 'gaming_house'
  | 'training_rig'
  | 'analytics_lab'
  | 'youth_academy';

export interface TrainingAssignment {
  focus: TrainingFocus;
  targetCharacterId: CharacterId;
}

export interface CareerPlayerStats {
  matches: number;
  wins: number;
  goals: number;
  assists: number;
  volleyGoals: number;
  volleyShots: number;
  aerialWins: number;
  flyPassesCompleted: number;
  steals: number;
  saves: number;
  knockdowns: number;
  mvpCount: number;
  totalMvpScore: number;
}

export interface TransferRecord {
  season: number;
  round: number;
  fromClubId: string | null;
  fromClubName: string;
  toClubId: string | null;
  toClubName: string;
  fee: number;
}

export interface CareerPlayer {
  id: string;
  player: ProPlayer;
  clubId: string | null;
  /** Tracks players originally developed by a club even after transfer. */
  originClubId: string | null;
  favoriteCharacterId: CharacterId;
  fatigue: number;
  training: TrainingAssignment;
  seasonStats: CareerPlayerStats;
  careerStats: CareerPlayerStats;
  retiredSeason: number | null;
  transferHistory: TransferRecord[];
  peakOvr: number;
  peakMastery: number;
}

export interface ScoutProspect {
  id: string;
  player: ProPlayer;
  favoriteCharacterId: CharacterId;
  askingFee: number;
  scouted: boolean;
  scoutCost: number;
  estimatedOvrMin: number;
  estimatedOvrMax: number;
  tagHint: string;
  specialistHint: CharacterId | null;
}

export interface TransferOffer {
  id: string;
  season: number;
  round: number;
  playerId: string;
  playerHandle: string;
  fromClubId: string;
  fromClubName: string;
  fee: number;
  expiresRound: number;
  message: string;
}

export interface Coach {
  id: string;
  name: string;
  title: string;
  specialty: CoachSpecialty;
  rating: number;
  salary: number;
  hireFee: number;
  description: string;
}

export interface FacilityState {
  id: FacilityId;
  name: string;
  level: number;
  maxLevel: number;
  upkeepPerSeason: number;
  nextUpgradeCost: number | null;
  effectSummary: string;
}

export interface SponsorDeal {
  id: string;
  name: string;
  tagline: string;
  perRoundIncome: number;
  winBonus: number;
  titleBonus: number;
  minDivision: DivisionId;
  minReputation: number;
  remainingSeasons: number;
}

export type LedgerCategory =
  | 'sponsor'
  | 'prize'
  | 'transfer_in'
  | 'transfer_out'
  | 'salary'
  | 'facility'
  | 'coach'
  | 'scout'
  | 'other';

export interface LedgerEntry {
  id: number;
  season: number;
  round: number;
  category: LedgerCategory;
  label: string;
  amount: number;
  balanceAfter: number;
}

export interface FinanceForecast {
  cash: number;
  perRoundIncome: number;
  perRoundWages: number;
  perRoundStaffUpkeep: number;
  perRoundNet: number;
  projectedSeasonEndCash: number;
  totalRosterSalary: number;
  totalCoachSalary: number;
  totalFacilityUpkeep: number;
  inDebt: boolean;
  transferFrozen: boolean;
}

export interface ClubLineupSlot {
  playerId: string;
  characterId: CharacterId;
  role: TacticalRole;
}

export interface Club {
  id: string;
  name: string;
  shortName: string;
  region: ClubRegion;
  isUser: boolean;
  isInternational: boolean;
  division: DivisionId | null;
  primaryColor: string;
  accentColor: string;
  cash: number;
  reputation: number;
  tactics: TeamTactics;
  starters: ClubLineupSlot[];
  rosterIds: string[];
  titlesDomestic: number;
  titlesMasters: number;
  titlesWorlds: number;
}

export interface FixtureMatchResult {
  scoreA: number;
  scoreB: number;
  winner: TeamSide | 'draw';
  mvpPlayerId: string;
  mvpHandle: string;
  totalKnockdowns: number;
  totalAerialWins: number;
  totalVolleyGoals: number;
  seed: number;
}

export interface Fixture {
  id: string;
  season: number;
  round: number;
  competition: CompetitionKind;
  stageLabel: string;
  homeClubId: string;
  awayClubId: string;
  seed: number;
  result: FixtureMatchResult | null;
}

export interface StandingRow {
  clubId: string;
  clubName: string;
  shortName: string;
  isUser: boolean;
  played: number;
  wins: number;
  losses: number;
  draws: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDiff: number;
  points: number;
  form: Array<'W' | 'L' | 'D'>;
}

export interface TournamentMatch {
  id: string;
  stage: 'qf' | 'sf' | 'final';
  label: string;
  homeClubId: string | null;
  awayClubId: string | null;
  seed: number;
  result: FixtureMatchResult | null;
}

export interface TournamentBracket {
  competition: 'masters' | 'worlds';
  season: number;
  title: string;
  matches: TournamentMatch[];
  championClubId: string | null;
  completed: boolean;
}

export interface MetaPatchEntry {
  season: number;
  patch: BalancePatch;
  metaTag: string;
  dominantStyles: TacticalPresetId[];
}

export interface SeasonAwardSummary {
  season: number;
  div1ChampionId: string;
  div1ChampionName: string;
  div2ChampionId: string;
  div2ChampionName: string;
  promotedClubIds: string[];
  relegatedClubIds: string[];
  mastersChampionName: string | null;
  worldsChampionId: string | null;
  worldsChampionName: string | null;
  seasonMvpHandle: string;
  seasonMvpClubName: string;
  topScorerHandle: string;
  topScorerGoals: number;
  userDivision: DivisionId;
  userFinalRank: number;
  userPrizeTotal: number;
}

export interface HallOfFameEntry {
  playerId: string;
  name: string;
  handle: string;
  favoriteCharacterId: CharacterId;
  retiredSeason: number;
  finalAge: number;
  lastClubName: string;
  wasUserPlayer: boolean;
  peakOvr: number;
  peakMastery: number;
  careerStats: CareerPlayerStats;
  titlesWon: number;
}

export interface TransferRecordHighlight {
  season: number;
  playerHandle: string;
  fromClubName: string;
  toClubName: string;
  fee: number;
}

export type NewsKind =
  | 'match'
  | 'transfer'
  | 'patch'
  | 'award'
  | 'youth'
  | 'retirement'
  | 'finance';

export interface NewsItem {
  id: number;
  season: number;
  round: number;
  kind: NewsKind;
  text: string;
}

export interface PendingCareerMatch {
  fixtureId: string;
  competition: CompetitionKind;
  stageLabel: string;
  opponentClubId: string;
  opponentName: string;
  userSide: TeamSide;
  config: MatchConfig;
  prizeWin: number;
  prizeParticipation: number;
}

export interface RetirementNotice {
  playerHandle: string;
  clubName: string;
  age: number;
  wasUserClub: boolean;
}

export interface CareerState {
  saveVersion: number;
  seed: number;
  season: number;
  round: number;
  totalRounds: number;
  phase: CareerPhase;
  userClubId: string;
  clubs: Record<string, Club>;
  players: Record<string, CareerPlayer>;
  activePatch: BalancePatch;
  patchHistory: MetaPatchEntry[];
  fixtures: Fixture[];
  standings: { div1: StandingRow[]; div2: StandingRow[] };
  masters: TournamentBracket | null;
  worlds: TournamentBracket | null;
  pendingMatch: PendingCareerMatch | null;
  scoutPool: ScoutProspect[];
  freeScoutsLeft: number;
  availableCoaches: Coach[];
  hiredCoaches: Coach[];
  facilities: Record<FacilityId, FacilityState>;
  activeSponsor: SponsorDeal;
  sponsorOffers: SponsorDeal[];
  incomingOffers: TransferOffer[];
  ledger: LedgerEntry[];
  news: NewsItem[];
  seasonHistory: SeasonAwardSummary[];
  hallOfFame: HallOfFameEntry[];
  recordTransfer: TransferRecordHighlight | null;
  expiringPlayerIds: string[];
  offseasonSummary: SeasonAwardSummary | null;
  offseasonRetirements: RetirementNotice[];
  nextSeasonPatchPreview: MetaPatchEntry | null;
}

export type CareerAction =
  | {
      type: 'set_starter_slot';
      slotIndex: number;
      playerId: string;
      characterId?: CharacterId;
      role?: TacticalRole;
    }
  | { type: 'set_slot_character'; slotIndex: number; characterId: CharacterId }
  | { type: 'set_slot_role'; slotIndex: number; role: TacticalRole }
  | { type: 'update_user_tactics'; tactics: Partial<TeamTactics> }
  | { type: 'set_player_training'; playerId: string; training: TrainingAssignment }
  | { type: 'scout_prospect'; prospectId: string }
  | { type: 'sign_prospect'; prospectId: string }
  | { type: 'buy_player'; playerId: string }
  | { type: 'sell_player'; playerId: string }
  | { type: 'release_player'; playerId: string }
  | { type: 'respond_transfer_offer'; offerId: string; accept: boolean }
  | { type: 'renew_contract'; playerId: string; years: 1 | 2 | 3 }
  | { type: 'hire_coach'; coachId: string }
  | { type: 'fire_coach'; coachId: string }
  | { type: 'upgrade_facility'; facilityId: FacilityId }
  | { type: 'select_sponsor'; sponsorId: string }
  | { type: 'advance_non_user_phase' }
  | { type: 'start_next_season' }
  | { type: 'rename_club'; name: string; shortName: string };

export interface CareerActionResult {
  ok: boolean;
  message: string;
}
