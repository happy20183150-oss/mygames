import type {
  CareerPlayer, CareerState, Club, HallOfFameEntry, SeasonAwardSummary, StandingRow,
} from '../../shared/careerTypes';
import { computeBaseOvr } from '../../shared/presets';
import { agePlayer } from './development';
import {
  RANK_PRIZES, bestEligibleSponsor, fairSalary, freeScouts, makeCoaches, makeSponsorOffers, matchPrize, renewalSalaryOf,
} from './economy';
import { repairUserLineup } from './lineup';
import { generatePatch } from './patches';
import { computeStandings } from './standings';
import {
  CPU_MIN_ROSTER, cpuTransferWindow, ensureDepth, freeAgents, managePrep, movePlayer, refreshMarketValues, signRookie, trimCpuSquad,
} from './transfers';
import {
  MIN_ROSTER, addNews, bestEffectiveOvr, clampInt, emptyStats, int, postLedger, rngFor, rosterOf, shiftReputation, userClub, yen,
} from './util';
import { makeScoutPool, makeSeasonFixtures } from './worldGen';

const HALL_CAP = 200;
const FREE_AGENT_CAP = 24;

// ---------------------------------------------------------------- awards

function userPrizeTotal(state: CareerState): number {
  const me = state.userClubId;
  let sum = 0;
  const add = (home: string | null, away: string | null, winner: string | undefined, p: { win: number; participation: number }): void => {
    const side = home === me ? 'A' : away === me ? 'B' : null;
    if (side && winner !== undefined) sum += winner === side ? p.win : p.participation;
  };
  for (const f of state.fixtures) add(f.homeClubId, f.awayClubId, f.result?.winner, matchPrize(f.competition));
  for (const b of [state.masters, state.worlds]) {
    for (const m of b?.matches ?? []) add(m.homeClubId, m.awayClubId, m.result?.winner, matchPrize(b!.competition, m.stage));
  }
  return sum;
}

function buildAwards(state: CareerState): SeasonAwardSummary {
  const { div1, div2 } = state.standings;
  const inDiv1 = div1.findIndex((r) => r.clubId === state.userClubId);
  const table: StandingRow[] = inDiv1 >= 0 ? div1 : div2;
  const userDivision = inDiv1 >= 0 ? 1 : 2;
  const rank = table.findIndex((r) => r.clubId === state.userClubId) + 1;

  let rankPrize = 0;
  ([[1, div1], [2, div2]] as const).forEach(([division, rows]) =>
    rows.forEach((r, i) => {
      const amount = RANK_PRIZES[division][i] ?? 0;
      if (r.isUser) {
        rankPrize = amount;
        postLedger(state, 'prize', `Div.${division} ${i + 1}位 シーズン賞金`, amount);
      } else state.clubs[r.clubId].cash += amount;
    }),
  );

  const active = Object.values(state.players).filter((p) => p.seasonStats.matches > 0);
  const by = (f: (p: CareerPlayer) => number): CareerPlayer =>
    active.reduce((a, b) => (f(b) > f(a) || (f(b) === f(a) && b.id < a.id) ? b : a));
  const mvp = by((p) => p.seasonStats.totalMvpScore + p.seasonStats.mvpCount * 12 + p.seasonStats.wins * 3);
  const scorer = by((p) => p.seasonStats.goals * 1000 + p.seasonStats.assists);
  const name = (id: string | null | undefined): string | null => (id ? state.clubs[id].name : null);
  return {
    season: state.season,
    div1ChampionId: div1[0].clubId,
    div1ChampionName: div1[0].clubName,
    div2ChampionId: div2[0].clubId,
    div2ChampionName: div2[0].clubName,
    promotedClubIds: div2.filter((r) => state.clubs[r.clubId].division === 1).map((r) => r.clubId),
    relegatedClubIds: div1.filter((r) => state.clubs[r.clubId].division === 2).map((r) => r.clubId),
    mastersChampionName: name(state.masters?.championClubId),
    worldsChampionId: state.worlds?.championClubId ?? null,
    worldsChampionName: name(state.worlds?.championClubId),
    seasonMvpHandle: mvp.player.handle,
    seasonMvpClubName: name(mvp.clubId) ?? '自由契約',
    topScorerHandle: scorer.player.handle,
    topScorerGoals: scorer.seasonStats.goals,
    userDivision,
    userFinalRank: rank,
    userPrizeTotal: userPrizeTotal(state) + rankPrize,
  };
}

// ---------------------------------------------------------------- retirement

/** Club a player belonged to when the given season ended (null = none or unknown). */
function clubAtEndOf(state: CareerState, cp: CareerPlayer, season: number): string | null {
  const first = cp.transferHistory[0];
  let club = first ? first.fromClubId : cp.clubId;
  for (const t of cp.transferHistory) {
    if (t.season < season || (t.season === season && t.round <= state.totalRounds)) club = t.toClubId;
  }
  return club;
}

function titlesOf(state: CareerState, cp: CareerPlayer): number {
  let n = 0;
  for (const s of state.seasonHistory) {
    const club = clubAtEndOf(state, cp, s.season);
    if (!club) continue;
    n += Number(s.div1ChampionId === club) + Number(s.worldsChampionId === club) +
      Number(s.mastersChampionName === state.clubs[club].name);
  }
  return n;
}

function retirePlayers(state: CareerState): void {
  state.offseasonRetirements = [];
  for (const cp of Object.values(state.players)) {
    if (cp.retiredSeason !== null || cp.player.age < 32) continue;
    const p = cp.player;
    let chance = 0.1 + (p.age - 32) * 0.17 + (cp.clubId === null ? 0.35 : 0);
    if (computeBaseOvr(p) >= 82) chance -= 0.08;
    if (p.age < 37 && !rngFor(state, 'retire', cp.id).chance(chance)) continue;

    const club = cp.clubId ? state.clubs[cp.clubId] : null;
    const ties = cp.originClubId === state.userClubId || cp.clubId === state.userClubId ||
      cp.transferHistory.some((t) => t.toClubId === state.userClubId);
    const titles = titlesOf(state, cp);
    const s = cp.careerStats;
    cp.retiredSeason = state.season;
    if (club) club.rosterIds = club.rosterIds.filter((id) => id !== cp.id);
    cp.clubId = null;

    if (cp.peakOvr >= 85 || titles >= 2 || s.goals >= 40 || s.mvpCount >= 8 || (cp.peakMastery >= 98 && s.matches >= 30)) {
      const entry: HallOfFameEntry = {
        playerId: cp.id, name: p.name, handle: p.handle, favoriteCharacterId: cp.favoriteCharacterId,
        retiredSeason: state.season, finalAge: p.age, lastClubName: club?.name ?? '自由契約', wasUserPlayer: ties,
        peakOvr: cp.peakOvr, peakMastery: cp.peakMastery, careerStats: { ...s }, titlesWon: titles,
      };
      state.hallOfFame.push(entry);
      if (state.hallOfFame.length > HALL_CAP) {
        const drop = state.hallOfFame.findIndex((h) => !h.wasUserPlayer);
        state.hallOfFame.splice(Math.max(0, drop), 1);
      }
      addNews(state, 'retirement', `${p.handle}が${p.age}歳で引退。その功績を称え殿堂入り！`);
    } else if (club?.isUser) {
      addNews(state, 'retirement', `${p.handle}が${p.age}歳で現役を引退。クラブに尽くした日々に感謝を。`);
    }
    if (club && (club.isUser || club.division === 1 || club.isInternational)) {
      state.offseasonRetirements.push({ playerHandle: p.handle, clubName: club.name, age: p.age, wasUserClub: club.isUser });
    }
  }
}

/** Whatever happens, the user can always field four players. */
function guaranteeUserSquad(state: CareerState): void {
  const club = userClub(state);
  while (club.rosterIds.length < MIN_ROSTER) {
    const cp = signRookie(state, club);
    addNews(state, 'youth', `選手不足のため、アカデミーから${cp.player.handle}（${cp.player.age}歳）が緊急昇格。`);
  }
  repairUserLineup(state, club);
}

// ---------------------------------------------------------------- season N -> off-season

export function enterOffseason(state: CareerState): void {
  const awards = buildAwards(state);
  state.phase = 'offseason';
  state.seasonHistory.push(awards);
  state.offseasonSummary = awards;
  addNews(state, 'award', `シーズンMVPは${awards.seasonMvpHandle}（${awards.seasonMvpClubName}）、得点王は${awards.topScorerHandle}（${awards.topScorerGoals}得点）！`);

  for (const cp of Object.values(state.players)) {
    if (cp.retiredSeason !== null) continue;
    agePlayer(state, cp);
    cp.player.contractYears = Math.max(0, cp.player.contractYears - 1);
  }
  retirePlayers(state);
  for (const club of Object.values(state.clubs)) if (!club.isUser) ensureDepth(state, club, MIN_ROSTER);
  guaranteeUserSquad(state);
  refreshMarketValues(state);

  const club = userClub(state);
  state.expiringPlayerIds = rosterOf(state, club).filter((p) => p.player.contractYears === 0).map((p) => p.id);
  state.activeSponsor.remainingSeasons = Math.max(0, state.activeSponsor.remainingSeasons - 1);
  state.nextSeasonPatchPreview = generatePatch(state, state.season + 1);
  state.sponsorOffers = makeSponsorOffers(state.seed, state.season + 1, club);
  state.incomingOffers = [];
  for (const c of Object.values(state.clubs)) if (!c.isUser) managePrep(state, c);
  addNews(state, 'patch', `来季パッチ「${state.nextSeasonPatchPreview.patch.name}」が発表。${state.nextSeasonPatchPreview.metaTag}の到来か。`);
}

// ---------------------------------------------------------------- off-season -> season N+1

function settleUserContracts(state: CareerState): void {
  const club = userClub(state);
  const starters = new Set(club.starters.map((s) => s.playerId));
  const expiring = rosterOf(state, club)
    .filter((p) => p.player.contractYears === 0)
    .sort((a, b) => Number(starters.has(b.id)) - Number(starters.has(a.id)) || bestEffectiveOvr(state, b) - bestEffectiveOvr(state, a));
  let staying = club.rosterIds.length - expiring.length;
  for (const cp of expiring) {
    if (starters.has(cp.id) || staying < MIN_ROSTER) {
      cp.player.salary = renewalSalaryOf(state, cp);
      cp.player.contractYears = 1;
      staying++;
      addNews(state, 'transfer', `${cp.player.handle}と年俸${yen(cp.player.salary)}で1年の自動更新。`);
    } else {
      movePlayer(state, cp.id, null, 0);
      addNews(state, 'transfer', `${cp.player.handle}が契約満了で退団し、自由契約に。`);
    }
  }
  state.expiringPlayerIds = [];
}

function manageCpuClub(state: CareerState, club: Club): void {
  const rng = rngFor(state, 'cpu', club.id);
  // Freshen up ageing squads with one academy talent a year, then keep the most useful group.
  const squad = rosterOf(state, club);
  const meanAge = squad.reduce((a, p) => a + p.player.age, 0) / squad.length;
  if (rng.chance(meanAge >= 25 ? 0.75 : 0.35)) signRookie(state, club);
  trimCpuSquad(state, club, int(rng, CPU_MIN_ROSTER, CPU_MIN_ROSTER + 1));
  ensureDepth(state, club);
  for (const cp of rosterOf(state, club)) {
    if (cp.player.contractYears > 0) continue;
    cp.player.contractYears = int(rng, 1, 3);
    cp.player.salary = fairSalary(cp.player, state.activePatch);
  }
  // Surplus cash goes into arenas and academies instead of piling up forever.
  const reserve = 3000 + club.reputation * 200;
  if (club.cash > reserve) club.cash = Math.round(reserve + (club.cash - reserve) * 0.4);
  // Reputation drifts slowly back to where the club plays its football.
  const home = club.isInternational ? 82 : club.division === 1 ? 60 : 34;
  shiftReputation(club, clampInt((home - club.reputation) * 0.08, -3, 3));
}

/** Keep endless saves lean: forget anonymous retirees and hopeless free agents, never user or famous names. */
function prunePlayers(state: CareerState): void {
  const famous = new Set(state.hallOfFame.map((h) => h.playerId));
  const keep = (p: CareerPlayer): boolean =>
    famous.has(p.id) || p.originClubId === state.userClubId || p.transferHistory.some((t) => t.toClubId === state.userClubId);
  const idle = freeAgents(state).filter((p) => !keep(p)).sort((a, b) => a.player.marketValue - b.player.marketValue);
  for (const p of idle.slice(0, Math.max(0, idle.length - FREE_AGENT_CAP))) p.retiredSeason = state.season;
  for (const p of Object.values(state.players)) {
    if (p.retiredSeason !== null && p.retiredSeason <= state.season - 3 && !keep(p)) delete state.players[p.id];
  }
}

export function startNextSeason(state: CareerState): void {
  settleUserContracts(state);
  guaranteeUserSquad(state);
  if (state.activeSponsor.remainingSeasons <= 0) {
    state.activeSponsor = bestEligibleSponsor(state);
    addNews(state, 'finance', `${state.activeSponsor.name}と新たなスポンサー契約を締結。`);
  }

  // The new patch goes live before CPU clubs plan, so they build for the coming meta.
  const entry = state.nextSeasonPatchPreview ?? generatePatch(state, state.season + 1);
  state.patchHistory.push(entry);
  state.activePatch = structuredClone(entry.patch);
  state.nextSeasonPatchPreview = null;

  const cpu = Object.values(state.clubs).filter((c) => !c.isUser);
  cpuTransferWindow(state);
  for (const club of [...cpu].sort((a, b) => b.reputation - a.reputation || a.id.localeCompare(b.id))) manageCpuClub(state, club);
  prunePlayers(state);

  state.season += 1;
  state.round = 1;
  state.phase = 'regular_season';
  state.masters = null;
  state.worlds = null;
  state.offseasonSummary = null;
  state.offseasonRetirements = [];
  state.incomingOffers = [];
  for (const cp of Object.values(state.players)) {
    cp.seasonStats = emptyStats();
    cp.fatigue = 0;
  }
  refreshMarketValues(state);
  for (const club of cpu) managePrep(state, club);
  state.freeScoutsLeft = freeScouts(state.facilities.youth_academy.level);
  state.scoutPool = makeScoutPool(state);
  state.availableCoaches = makeCoaches(state.seed, state.season, state.hiredCoaches);
  state.fixtures = makeSeasonFixtures(state);
  state.standings = computeStandings(state);
  addNews(state, 'patch', `${entry.patch.name}が適用！${entry.metaTag}でSeason ${state.season}が開幕。`);
}
