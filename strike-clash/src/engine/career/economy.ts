import type { PlayerMarketInfo } from '../../shared/careerApi';
import type {
  CareerPlayer, CareerPlayerStats, CareerState, Club, Coach, CompetitionKind, FacilityId, FacilityState,
  FinanceForecast, SponsorDeal,
} from '../../shared/careerTypes';
import { CHARACTER_IDS, DEFAULT_PATCH } from '../../shared/characters';
import { computeBaseOvr } from '../../shared/presets';
import type { BalancePatch, ProPlayer } from '../../shared/types';
import { clamp } from '../math';
import { evaluatePlayerForCharacter } from '../ratings';
import { Rng } from '../rng';
import { MASTERS_AFTER_ROUND, TRANSFER_FREEZE_CASH, hashSeed, rosterOf, shuffle, userClub } from './util';

// ---------------------------------------------------------------- player valuation

const tens = (v: number): number => Math.max(10, Math.round(v / 10) * 10);

function strength(player: ProPlayer, patch: BalancePatch): number {
  const best = Math.max(...CHARACTER_IDS.map((c) => evaluatePlayerForCharacter(player, c, patch).effectiveOvr));
  return computeBaseOvr(player) * 0.75 + best * 0.25;
}

/** Hot form lifts the price, a quiet season drags it down a little. */
function formMultiplier(stats: CareerPlayerStats | null): number {
  if (!stats || stats.matches < 3) return 1;
  const m = stats.matches;
  const confidence = Math.min(1, m / 8);
  const score =
    (stats.mvpCount / m) * 0.55 + (stats.goals / m) * 0.09 + (stats.assists / m) * 0.06 + (stats.wins / m - 0.5) * 0.22;
  return clamp(1 + (score - 0.12) * confidence, 0.85, 1.45);
}

export function marketValueOf(
  player: ProPlayer, stats: CareerPlayerStats | null, patch: BalancePatch = DEFAULT_PATCH,
): number {
  const ovr = computeBaseOvr(player);
  const base = 170 * Math.exp(0.13 * (strength(player, patch) - 60));
  const youth = clamp((27 - player.age) / 9, 0, 1.1);
  const upside = 1 + Math.max(0, player.potential - ovr) * 0.04 * youth;
  const age = player.age <= 26 ? 1 : clamp(1 - (player.age - 26) * 0.09, 0.2, 1);
  return tens(base * upside * age * formMultiplier(stats));
}

export function fairSalary(player: ProPlayer, patch: BalancePatch = DEFAULT_PATCH): number {
  const youthDiscount = player.age <= 19 ? 0.68 : player.age <= 21 ? 0.88 : 1;
  return tens(230 * Math.exp(0.08 * (strength(player, patch) - 62)) * youthDiscount);
}

export function renewalSalaryOf(state: CareerState, cp: CareerPlayer): number {
  const fair = fairSalary(cp.player, state.activePatch) * formMultiplier(cp.seasonStats);
  return tens(fair * 0.75 + cp.player.salary * 0.25);
}

export function joinedThisSeason(state: CareerState, cp: CareerPlayer): boolean {
  const last = cp.transferHistory.at(-1);
  return last !== undefined && last.toClubId === cp.clubId && last.season === state.season;
}

export function marketInfo(state: CareerState, playerId: string): PlayerMarketInfo | null {
  const cp = Object.hasOwn(state.players, playerId) ? state.players[playerId] : undefined;
  if (!cp || cp.retiredSeason !== null) return null;
  const mv = cp.player.marketValue;
  const club = cp.clubId ? state.clubs[cp.clubId] : null;
  let buy = mv * 0.55; // Free agents only cost a signing fee.
  if (club) {
    const ranked = rosterOf(state, club).sort((a, b) => b.player.marketValue - a.player.marketValue);
    const rank = ranked.indexOf(cp);
    const isStarter = club.starters.some((s) => s.playerId === cp.id);
    // Clubs cling to their stars, and expiring deals weaken their hand.
    const willingness =
      1.12 + (rank === 0 ? 0.35 : rank === 1 ? 0.2 : 0) + (isStarter ? 0.12 : 0) + (club.isInternational ? 0.15 : 0) -
      (cp.player.contractYears <= 1 ? 0.12 : 0);
    buy = mv * willingness;
  }
  // A player who has only just arrived cannot be flipped for a quick profit.
  const sell = mv * (joinedThisSeason(state, cp) ? 0.5 : 0.92);
  return { marketValue: mv, buyPrice: tens(buy), sellPrice: tens(sell), renewalSalary: renewalSalaryOf(state, cp) };
}

// ---------------------------------------------------------------- prizes

const MATCH_PRIZES: Record<string, { win: number; participation: number }> = {
  league_div1: { win: 220, participation: 80 },
  league_div2: { win: 110, participation: 40 },
  playoff: { win: 600, participation: 150 },
  masters_sf: { win: 400, participation: 200 },
  masters_final: { win: 1200, participation: 450 },
  worlds_qf: { win: 500, participation: 300 },
  worlds_sf: { win: 900, participation: 500 },
  worlds_final: { win: 3500, participation: 1200 },
};

export function matchPrize(competition: CompetitionKind, stage?: string): { win: number; participation: number } {
  return MATCH_PRIZES[stage ? `${competition}_${stage}` : competition];
}

export const RANK_PRIZES: Record<1 | 2, readonly number[]> = {
  1: [1800, 1200, 900, 700, 550, 450],
  2: [800, 550, 400, 300, 220, 180],
};

// ---------------------------------------------------------------- facilities

const UPGRADE_COST = [400, 850, 1600, 2800] as const;
const UPKEEP = [60, 110, 180, 280, 400] as const;
const FACILITY_NAMES: Record<FacilityId, string> = {
  gaming_house: 'ゲーミングハウス',
  training_rig: 'トレーニングリグ',
  analytics_lab: 'アナリティクスラボ',
  youth_academy: 'ユースアカデミー',
};

function effectSummary(id: FacilityId, lv: number): string {
  switch (id) {
    case 'gaming_house':
      return `出場時の疲労 -${(lv - 1) * 2}・休養回復 +${(lv - 1) * 2}`;
    case 'training_rig':
      return `反応・操作系の育成効率 +${(lv - 1) * 10}%`;
    case 'analytics_lab':
      return `戦術・キャラ熟練度の育成効率 +${(lv - 1) * 10}%`;
    case 'youth_academy':
      return `若手の成長 +${(lv - 1) * 10}%・スカウト候補の質 Lv${lv}・無料スカウト ${freeScouts(lv)}回`;
  }
}

export function makeFacility(id: FacilityId, level: number): FacilityState {
  return {
    id,
    name: FACILITY_NAMES[id],
    level,
    maxLevel: 5,
    upkeepPerSeason: UPKEEP[level - 1],
    nextUpgradeCost: level < 5 ? UPGRADE_COST[level - 1] : null,
    effectSummary: effectSummary(id, level),
  };
}

export function freeScouts(academyLevel: number): number {
  return 2 + Math.floor(academyLevel / 2);
}

// ---------------------------------------------------------------- staff

/** Combined boost of all hired coaches of one specialty (0 = nobody), with diminishing returns. */
export function coachBoost(state: CareerState, specialty: Coach['specialty']): number {
  return state.hiredCoaches
    .filter((c) => c.specialty === specialty)
    .sort((a, b) => b.rating - a.rating)
    .reduce((sum, c, i) => sum + (c.rating / 100) * 0.55 * 0.5 ** i, 0);
}

export function scoutCostFor(state: CareerState, baseCost: number): number {
  return Math.round(baseCost * (1 - Math.min(0.6, coachBoost(state, 'scouting'))));
}

// ---------------------------------------------------------------- sponsors

type SponsorTemplate = Omit<SponsorDeal, 'id'>;

export const STARTER_SPONSOR: SponsorDeal = {
  id: 'sp_starter',
  name: 'ミナト駅前商店街',
  tagline: '地元の星を、みんなの手で。',
  perRoundIncome: 190,
  winBonus: 60,
  titleBonus: 450,
  minDivision: 2,
  minReputation: 0,
  remainingSeasons: 1,
};

const SPONSORS: SponsorTemplate[] = [
  { name: 'ツバメ食堂グループ', tagline: '勝っても負けても、腹いっぱい。', perRoundIncome: 200, winBonus: 50, titleBonus: 400, minDivision: 2, minReputation: 0, remainingSeasons: 1 },
  { name: 'NEKOMARU PC', tagline: '挑戦者にこそ、最高の一台を。', perRoundIncome: 150, winBonus: 130, titleBonus: 700, minDivision: 2, minReputation: 15, remainingSeasons: 1 },
  { name: 'HIBIKI AUDIO', tagline: '足音ひとつ、聴き逃さない。', perRoundIncome: 240, winBonus: 80, titleBonus: 800, minDivision: 2, minReputation: 30, remainingSeasons: 2 },
  { name: 'アオゾラ通信', tagline: '遅延ゼロの未来へ。', perRoundIncome: 310, winBonus: 90, titleBonus: 1000, minDivision: 2, minReputation: 42, remainingSeasons: 2 },
  { name: 'RAIJIN ENERGY', tagline: '最後の一秒まで、全開。', perRoundIncome: 340, winBonus: 190, titleBonus: 1400, minDivision: 1, minReputation: 30, remainingSeasons: 1 },
  { name: 'ORBITAL WEAR', tagline: '重力を脱ぎ捨てろ。', perRoundIncome: 460, winBonus: 140, titleBonus: 1500, minDivision: 1, minReputation: 45, remainingSeasons: 2 },
  { name: 'ZENITH MOTORS', tagline: '頂点だけを見据えて。', perRoundIncome: 620, winBonus: 200, titleBonus: 2200, minDivision: 1, minReputation: 62, remainingSeasons: 2 },
  { name: 'GRAND NEXUS GLOBAL', tagline: '世界はひとつのアリーナだ。', perRoundIncome: 850, winBonus: 280, titleBonus: 3200, minDivision: 1, minReputation: 80, remainingSeasons: 3 },
];

export function sponsorEligible(club: Club, deal: SponsorDeal): boolean {
  return (club.division ?? 1) <= deal.minDivision && club.reputation >= deal.minReputation;
}

/** Three signable deals at most (always at least one) plus the next tier up as something to aim for. */
export function makeSponsorOffers(seed: number, season: number, club: Club): SponsorDeal[] {
  const rng = new Rng(hashSeed(seed, season, 'sponsors'));
  const deals = SPONSORS.map((s, i) => {
    const k = rng.range(0.94, 1.08);
    return {
      ...s,
      id: `sp_s${season}_${i}`,
      perRoundIncome: tens(s.perRoundIncome * k),
      winBonus: tens(s.winBonus * k),
    };
  });
  const open = deals.filter((d) => sponsorEligible(club, d));
  const locked = deals.filter((d) => !sponsorEligible(club, d));
  return [...open.slice(-3), ...locked.slice(0, 1)];
}

export function bestEligibleSponsor(state: CareerState): SponsorDeal {
  const club = userClub(state);
  const open = state.sponsorOffers.filter((d) => sponsorEligible(club, d));
  open.sort((a, b) => b.perRoundIncome + b.winBonus * 0.4 - (a.perRoundIncome + a.winBonus * 0.4));
  return structuredClone(open[0] ?? { ...STARTER_SPONSOR, id: `sp_s${state.season}_starter` });
}

// ---------------------------------------------------------------- forecast

export function roundCosts(state: CareerState): { wages: number; coaches: number; facilities: number } {
  const roster = rosterOf(state, userClub(state)).reduce((a, p) => a + p.player.salary, 0);
  const coach = state.hiredCoaches.reduce((a, c) => a + c.salary, 0);
  const upkeep = Object.values(state.facilities).reduce((a, f) => a + f.upkeepPerSeason, 0);
  return {
    wages: Math.round(roster / state.totalRounds),
    coaches: Math.round(coach / state.totalRounds),
    facilities: Math.round(upkeep / state.totalRounds),
  };
}

/** Only guaranteed money is projected: prizes and win bonuses are upside. */
export function financeForecast(state: CareerState): FinanceForecast {
  const club = userClub(state);
  const costs = roundCosts(state);
  const income = state.activeSponsor.perRoundIncome;
  const staff = costs.coaches + costs.facilities;
  const net = income - costs.wages - staff;
  const remaining =
    state.phase === 'regular_season'
      ? state.totalRounds - state.round + 1
      : state.phase === 'masters_cup'
        ? state.totalRounds - MASTERS_AFTER_ROUND
        : 0;
  return {
    cash: club.cash,
    perRoundIncome: income,
    perRoundWages: costs.wages,
    perRoundStaffUpkeep: staff,
    perRoundNet: net,
    projectedSeasonEndCash: club.cash + net * remaining,
    totalRosterSalary: rosterOf(state, club).reduce((a, p) => a + p.player.salary, 0),
    totalCoachSalary: state.hiredCoaches.reduce((a, c) => a + c.salary, 0),
    totalFacilityUpkeep: Object.values(state.facilities).reduce((a, f) => a + f.upkeepPerSeason, 0),
    inDebt: club.cash < 0,
    transferFrozen: club.cash < TRANSFER_FREEZE_CASH,
  };
}

// ---------------------------------------------------------------- coaches

const COACH_NAMES = [
  '榊原 剛', '水無瀬 透子', '黒田 雷蔵', '早乙女 ミレイ', 'ダニエル・クロフト', '白鳥 玄', '東雲 沙羅', 'ヴィクトル・レーン',
  '神楽坂 仁', '桐生 弥生', 'マルコ・ベネット', '葛城 静流', '鷹野 蓮司', 'ソフィア・リンド', '五十嵐 修平', '藤堂 千歳',
  'イ・ソンホ', '南雲 理央', 'オスカー・ヴェルナー', '真壁 宗一郎', '橘 小夜子', 'カルロス・ドゥアルテ',
] as const;
const COACH_INFO: Record<Coach['specialty'], { titles: readonly string[]; description: string }> = {
  mechanics: { titles: ['操作精度コーチ', '反応速度トレーナー'], description: '反応・操作系トレーニングの効果を高める。' },
  tactics: { titles: ['戦術アナリスト', 'ゲームプランナー'], description: '判断・戦術・連携トレーニングの効果を高める。' },
  mastery: { titles: ['キャラクター研究家', '熟練度マイスター'], description: 'キャラ別特訓の熟練度上昇を大きく高める。' },
  mental: { titles: ['メンタルトレーナー', 'スポーツ心理士'], description: 'メンタルトレーニングの効果を高め、疲労も和らげる。' },
  scouting: { titles: ['チーフスカウト', '育成発掘ディレクター'], description: 'スカウト費用を割り引き、有望株を見つけやすくする。' },
};

export function makeCoaches(seed: number, season: number, hired: readonly Coach[]): Coach[] {
  const rng = new Rng(hashSeed(seed, season, 'coaches'));
  const taken = new Set(hired.map((c) => c.name));
  const names = shuffle(rng, COACH_NAMES.filter((n) => !taken.has(n)));
  const all: Array<Coach['specialty']> = ['mechanics', 'tactics', 'mastery', 'mental', 'scouting'];
  return [...all, ...shuffle(rng, all).slice(0, 3)].map((specialty, i) => {
    // First pass of specialties is affordable, the extra three are premium hires.
    const rating = Math.round(i < all.length ? rng.range(42, 70) : rng.range(72, 95));
    const salary = tens(70 * Math.exp((rating - 40) * 0.038));
    return {
      id: `coach_s${season}_${i}`,
      name: names[i],
      title: rng.pick(COACH_INFO[specialty].titles),
      specialty,
      rating,
      salary,
      hireFee: tens(salary * 0.8),
      description: COACH_INFO[specialty].description,
    };
  });
}
