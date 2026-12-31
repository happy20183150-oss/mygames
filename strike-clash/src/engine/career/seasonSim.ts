import type {
  CareerState, Club, CompetitionKind, Fixture, FixtureMatchResult, PendingCareerMatch, TournamentBracket,
  TournamentMatch, TransferOffer,
} from '../../shared/careerTypes';
import type { MatchState, TeamSide } from '../../shared/types';
import { MatchSim } from '../matchEngine';
import { tickPlayers } from './development';
import { joinedThisSeason, matchPrize, roundCosts } from './economy';
import { buildMatchConfig, refreshCpuLineup } from './lineup';
import { enterOffseason } from './offseason';
import { computeStandings } from './standings';
import { CPU_MAX_ROSTER, refreshMarketValues, wouldStart } from './transfers';
import {
  MASTERS_AFTER_ROUND, MIN_ROSTER, addNews, matchSeed, postLedger, rngFor, rosterOf, shiftReputation, userClub, yen,
} from './util';

type Playable = Fixture | TournamentMatch;

// ---------------------------------------------------------------- what is on right now

function leagueFixtures(state: CareerState): Fixture[] {
  return state.fixtures.filter(
    (f) => f.round === state.round && (f.competition === 'league_div1' || f.competition === 'league_div2'),
  );
}

export function activeBracket(state: CareerState): TournamentBracket | null {
  return state.phase === 'masters_cup' ? state.masters : state.phase === 'worlds' ? state.worlds : null;
}

/** Matches of the earliest unfinished stage. */
export function currentStage(bracket: TournamentBracket): TournamentMatch[] {
  for (const stage of ['qf', 'sf', 'final'] as const) {
    const ms = bracket.matches.filter((m) => m.stage === stage);
    if (ms.some((m) => !m.result)) return ms;
  }
  return [];
}

/** Every official match that has to be decided before the calendar can move on. */
function openMatches(state: CareerState): Playable[] {
  if (state.phase === 'regular_season') return leagueFixtures(state).filter((f) => !f.result);
  if (state.phase === 'playoff') return state.fixtures.filter((f) => f.competition === 'playoff' && !f.result);
  const bracket = activeBracket(state);
  return bracket ? currentStage(bracket).filter((m) => !m.result) : [];
}

function competitionOf(state: CareerState, m: Playable): CompetitionKind {
  return 'competition' in m ? m.competition : state.phase === 'masters_cup' ? 'masters' : 'worlds';
}

const prizeOf = (competition: CompetitionKind, m: Playable): { win: number; participation: number } =>
  matchPrize(competition, 'stage' in m ? m.stage : undefined);

/** pendingMatch is a pure function of the world: call after anything that can influence line-ups. */
export function refreshPendingMatch(state: CareerState): void {
  const me = state.userClubId;
  const m = openMatches(state).find((x) => x.homeClubId === me || x.awayClubId === me);
  if (!m || !m.homeClubId || !m.awayClubId) {
    state.pendingMatch = null;
    return;
  }
  const userSide: TeamSide = m.homeClubId === me ? 'A' : 'B';
  const opponent = state.clubs[userSide === 'A' ? m.awayClubId : m.homeClubId];
  const competition = competitionOf(state, m);
  const prize = prizeOf(competition, m);
  const bracket = activeBracket(state);
  const pending: PendingCareerMatch = {
    fixtureId: m.id,
    competition,
    stageLabel: 'stageLabel' in m ? m.stageLabel : `${bracket!.title} ${m.label}`,
    opponentClubId: opponent.id,
    opponentName: opponent.name,
    userSide,
    config: buildMatchConfig(state, m.homeClubId, m.awayClubId, m.seed),
    prizeWin: prize.win,
    prizeParticipation: prize.participation,
  };
  state.pendingMatch = pending;
}

// ---------------------------------------------------------------- recording results

/**
 * Knockout ties cannot end level. In the rare case golden goal produces nothing, the judges decide on
 * what actually happened on the pitch, never on a dice roll.
 */
function knockoutWinner(s: MatchState): TeamSide {
  const { A, B } = s.teamStats;
  const diff =
    A.shotsOnTarget - B.shotsOnTarget || A.knockdownsDealt - B.knockdownsDealt || A.possessionSec - B.possessionSec;
  return diff >= 0 ? 'A' : 'B';
}

function toResult(s: MatchState, knockout: boolean): FixtureMatchResult {
  const mvp = s.units.find((u) => u.id === s.mvpUnitId) ?? s.units[0];
  const { A, B } = s.teamStats;
  const winner = s.winner ?? 'draw';
  return {
    scoreA: s.scoreA,
    scoreB: s.scoreB,
    winner: winner === 'draw' && knockout ? knockoutWinner(s) : winner,
    mvpPlayerId: mvp.playerId,
    mvpHandle: mvp.playerHandle,
    totalKnockdowns: A.knockdownsDealt + B.knockdownsDealt,
    totalAerialWins: A.aerialContestsWon + B.aerialContestsWon,
    totalVolleyGoals: A.volleyGoals + B.volleyGoals,
    seed: s.seed,
  };
}

function recordPlayerStats(state: CareerState, s: MatchState, result: FixtureMatchResult): void {
  for (const u of s.units) {
    const cp = state.players[u.playerId];
    if (!cp) continue;
    const p = s.playerStats[u.id];
    for (const t of [cp.seasonStats, cp.careerStats]) {
      t.matches += 1;
      t.wins += result.winner === u.team ? 1 : 0;
      t.goals += p.goals;
      t.assists += p.assists;
      t.volleyGoals += p.volleyGoals;
      t.volleyShots += p.volleyShots;
      t.aerialWins += p.aerialContestsWon;
      t.flyPassesCompleted += p.flyPassesCompleted;
      t.steals += p.steals;
      t.saves += p.saves;
      t.knockdowns += p.knockdownsDealt;
      t.mvpCount += u.playerId === result.mvpPlayerId ? 1 : 0;
      t.totalMvpScore = Math.round((t.totalMvpScore + p.mvpScore) * 10) / 10;
    }
  }
}

/** Run or accept one match, store everything it produced and return the winner's club id. */
function settleMatch(state: CareerState, m: Playable, live: MatchState | null, played: Map<string, string>): void {
  const competition = competitionOf(state, m);
  const knockout = competition !== 'league_div1' && competition !== 'league_div2';
  const s = live ?? new MatchSim(buildMatchConfig(state, m.homeClubId!, m.awayClubId!, m.seed), m.seed).runToEnd();
  const result = toResult(s, knockout);
  m.result = result;
  recordPlayerStats(state, s, result);
  for (const u of s.units) played.set(u.playerId, u.characterId);

  const prize = prizeOf(competition, m);
  for (const side of ['A', 'B'] as const) {
    const club = state.clubs[side === 'A' ? m.homeClubId! : m.awayClubId!];
    const won = result.winner === side;
    if (club.isUser) reportUserMatch(state, m, competition, club, side, prize, result);
    else club.cash += won ? prize.win : prize.participation;
  }

  const mvp = state.players[result.mvpPlayerId];
  if (mvp && mvp.originClubId === state.userClubId && mvp.clubId && mvp.clubId !== state.userClubId) {
    addNews(state, 'match', `クラブ出身の${mvp.player.handle}が${state.clubs[mvp.clubId].name}でMVPの活躍！`);
  }
}

function reportUserMatch(
  state: CareerState, m: Playable, competition: CompetitionKind, club: Club, side: TeamSide,
  prize: { win: number; participation: number }, result: FixtureMatchResult,
): void {
  const label = state.pendingMatch?.stageLabel ?? '公式戦';
  const won = result.winner === side;
  const rival = state.clubs[side === 'A' ? m.awayClubId! : m.homeClubId!];
  postLedger(state, 'prize', `${label} ${won ? '勝利賞金' : '出場賞金'}`, won ? prize.win : prize.participation);
  if (won) {
    postLedger(state, 'sponsor', `${state.activeSponsor.name} 勝利ボーナス`, state.activeSponsor.winBonus);
    shiftReputation(club, competition === 'league_div2' ? (rival.reputation >= club.reputation ? 1 : 0) : 1);
  }
  const [gf, ga] = side === 'A' ? [result.scoreA, result.scoreB] : [result.scoreB, result.scoreA];
  const verdict = result.winner === 'draw' ? '引き分け' : won ? '勝利' : '敗戦';
  const judged = result.winner !== 'draw' && gf === ga ? '（判定）' : '';
  addNews(state, 'match', `${label}：${rival.name}に${gf}-${ga}で${verdict}${judged}。MVPは${result.mvpHandle}。`);
}

// ---------------------------------------------------------------- weekly world tick

function postRoundFinances(state: CareerState): void {
  const costs = roundCosts(state);
  postLedger(state, 'sponsor', `${state.activeSponsor.name} 協賛金`, state.activeSponsor.perRoundIncome);
  postLedger(state, 'salary', '選手年俸（1節分）', -costs.wages);
  postLedger(state, 'coach', 'コーチ報酬（1節分）', -costs.coaches);
  postLedger(state, 'facility', '施設維持費（1節分）', -costs.facilities);
  for (const club of Object.values(state.clubs)) {
    if (club.isUser) continue;
    const wages = rosterOf(state, club).reduce((a, p) => a + p.player.salary, 0) / state.totalRounds;
    // Bigger names attract bigger backers; CPU clubs always stay solvent.
    club.cash = Math.max(300, Math.round(club.cash + 60 + club.reputation ** 2 * 0.17 - wages));
  }
}

function tickWorld(state: CareerState, played: ReadonlyMap<string, string>, league: boolean): void {
  tickPlayers(state, played, league ? 1 : 0.5);
  if (league) postRoundFinances(state);
  refreshMarketValues(state);
}

/** Now and then a richer club knocks on the door for one of the user's standouts. */
function updateTransferOffers(state: CareerState): void {
  state.incomingOffers = state.incomingOffers.filter((o) => o.expiresRound >= state.round);
  const club = userClub(state);
  if (state.round < 2 || state.round > 9 || club.rosterIds.length <= MIN_ROSTER || state.incomingOffers.length >= 2) return;
  const rng = rngFor(state, 'offer', state.phase, state.round);
  if (!rng.chance(0.38)) return;
  const already = new Set(state.incomingOffers.map((o) => o.playerId));
  const target = rosterOf(state, club)
    .filter((p) => !already.has(p.id) && !joinedThisSeason(state, p))
    .map((p) => {
      const s = p.seasonStats;
      return { p, heat: p.player.marketValue * (1 + s.mvpCount * 0.25 + s.goals * 0.04) * rng.range(0.7, 1.3) };
    })
    .sort((a, b) => b.heat - a.heat)[0]?.p;
  if (!target) return;
  const fee = Math.round((target.player.marketValue * rng.range(1.08, 1.5)) / 10) * 10;
  const suitors = Object.values(state.clubs).filter(
    (c) => !c.isUser && c.reputation > club.reputation && c.cash >= fee * 1.2 && c.rosterIds.length < CPU_MAX_ROSTER,
  );
  if (suitors.length === 0) return;
  // Clubs with a place in the team for the target come first; collectors of talent only as a last resort.
  const keen = suitors.filter((c) => wouldStart(state, c, target));
  const buyer = rng.pick(keen.length > 0 ? keen : suitors);
  const offer: TransferOffer = {
    id: `offer_s${state.season}_r${state.round}_${target.id}`, season: state.season, round: state.round,
    playerId: target.id, playerHandle: target.player.handle, fromClubId: buyer.id, fromClubName: buyer.name, fee,
    expiresRound: state.round + 1,
    message: `${buyer.name}が${target.player.handle}の獲得を希望。移籍金${yen(fee)}（市場価値${yen(target.player.marketValue)}）を提示しています。`,
  };
  state.incomingOffers.push(offer);
  addNews(state, 'transfer', `${buyer.name}から${target.player.handle}へ${yen(fee)}の獲得オファーが届いた。`);
}

// ---------------------------------------------------------------- cups

function internationalClubs(state: CareerState): Club[] {
  return Object.values(state.clubs)
    .filter((c) => c.isInternational)
    .sort((a, b) => b.reputation - a.reputation || a.id.localeCompare(b.id));
}

function makeBracket(
  state: CareerState, competition: 'masters' | 'worlds', title: string, pairs: Array<[string, string]>,
): TournamentBracket {
  const key = `s${state.season}_${competition}`;
  const make = (stage: TournamentMatch['stage'], n: number, label: string, pair?: [string, string]): TournamentMatch => {
    const id = `${key}_${stage}${n}`;
    return {
      id, stage, label, homeClubId: pair?.[0] ?? null, awayClubId: pair?.[1] ?? null, seed: matchSeed(state, id), result: null,
    };
  };
  const matches: TournamentMatch[] = [];
  if (pairs.length === 4) {
    pairs.forEach((p, i) => matches.push(make('qf', i + 1, `準々決勝 第${i + 1}試合`, p)));
    matches.push(make('sf', 1, '準決勝 第1試合'), make('sf', 2, '準決勝 第2試合'));
  } else {
    pairs.forEach((p, i) => matches.push(make('sf', i + 1, `準決勝 第${i + 1}試合`, p)));
  }
  matches.push(make('final', 1, '決勝'));
  return { competition, season: state.season, title, matches, championClubId: null, completed: false };
}

function startMasters(state: CareerState): void {
  const [d1, d2] = state.standings.div1.map((r) => r.clubId);
  const intl = internationalClubs(state).map((c) => c.id);
  // The top overseas club is invited every year; the second ticket rotates.
  const guest = rngFor(state, 'mastersGuest').pick(intl.slice(1));
  state.masters = makeBracket(state, 'masters', `Masters Cup S${state.season}`, [[d1, guest], [intl[0], d2]]);
  state.phase = 'masters_cup';
  addNews(state, 'award', `Masters Cup開幕！${state.clubs[d1].name}と${state.clubs[d2].name}が海外勢を迎え撃つ。`);
}

function startWorlds(state: CareerState): void {
  const [d1, d2] = state.standings.div1.map((r) => r.clubId);
  const i = internationalClubs(state).map((c) => c.id);
  state.worlds = makeBracket(state, 'worlds', `World Championship S${state.season}`, [
    [d1, i[5]], [i[1], i[2]], [i[0], i[4]], [d2, i[3]],
  ]);
  state.phase = 'worlds';
  addNews(state, 'award', `世界大会が開幕！国内代表は${state.clubs[d1].name}と${state.clubs[d2].name}。`);
}

function winnerId(m: Playable): string {
  return (m.result!.winner === 'B' ? m.awayClubId : m.homeClubId)!;
}

/** Feed stage winners forward, or crown the champion after the final. */
function progressBracket(state: CareerState, bracket: TournamentBracket): void {
  const done = (stage: TournamentMatch['stage']): TournamentMatch[] =>
    bracket.matches.filter((m) => m.stage === stage && m.result);
  const link = (from: TournamentMatch['stage'], to: TournamentMatch['stage']): void => {
    const src = done(from);
    bracket.matches.filter((m) => m.stage === to).forEach((m, i) => {
      if (src[i * 2]) m.homeClubId ??= winnerId(src[i * 2]);
      if (src[i * 2 + 1]) m.awayClubId ??= winnerId(src[i * 2 + 1]);
    });
  };
  link('qf', 'sf');
  link('sf', 'final');
  const [final] = done('final');
  if (!final) return;
  const champion = state.clubs[winnerId(final)];
  bracket.championClubId = champion.id;
  bracket.completed = true;
  const world = bracket.competition === 'worlds';
  if (world) champion.titlesWorlds++;
  else champion.titlesMasters++;
  shiftReputation(champion, world ? 12 : 6);
  if (champion.isUser) {
    postLedger(state, 'sponsor', `${state.activeSponsor.name} タイトルボーナス`, state.activeSponsor.titleBonus);
  }
  addNews(
    state, 'award',
    world && champion.isUser
      ? `世界制覇！！${champion.name}が世界の頂点に立った！だが物語は終わらない、王者としての新シーズンが待っている。`
      : `${champion.name}が${bracket.title}を制覇！`,
  );
}

// ---------------------------------------------------------------- end of the league

function finishLeague(state: CareerState): void {
  const { div1, div2 } = state.standings;
  const up = state.clubs[div2[0].clubId];
  const down = state.clubs[div1[div1.length - 1].clubId];
  for (const champ of [state.clubs[div1[0].clubId], up]) {
    // Winning the second tier brings promotion and prize money, not a national title.
    if (champ !== up) champ.titlesDomestic++;
    if (champ.isUser) {
      postLedger(state, 'sponsor', `${state.activeSponsor.name} タイトルボーナス`, state.activeSponsor.titleBonus);
    }
    shiftReputation(champ, champ === up ? 4 : 6);
  }
  addNews(state, 'award', `国内1部は${div1[0].clubName}、2部は${div2[0].clubName}が優勝！`);
  up.division = 1;
  down.division = 2;
  shiftReputation(up, 4);
  shiftReputation(down, -6);
  addNews(state, 'award', `${up.name}がDiv.1へ自動昇格、${down.name}がDiv.2へ降格。`);

  const id = `s${state.season}_playoff`;
  state.fixtures.push({
    id, season: state.season, round: state.totalRounds + 1, competition: 'playoff', stageLabel: '昇降格プレーオフ',
    homeClubId: div1[div1.length - 2].clubId, awayClubId: div2[1].clubId, seed: matchSeed(state, id), result: null,
  });
  state.incomingOffers = [];
  state.phase = 'playoff';
}

function finishPlayoff(state: CareerState): void {
  const f = state.fixtures.find((x) => x.competition === 'playoff')!;
  const upper = state.clubs[f.homeClubId];
  const lower = state.clubs[f.awayClubId];
  if (winnerId(f) === lower.id) {
    lower.division = 1;
    upper.division = 2;
    shiftReputation(lower, 6);
    shiftReputation(upper, -5);
    addNews(state, 'award', `プレーオフを制した${lower.name}がDiv.1昇格！${upper.name}は無念の降格。`);
  } else {
    addNews(state, 'award', `${upper.name}がプレーオフを制しDiv.1残留。${lower.name}の昇格はならず。`);
  }
}

// ---------------------------------------------------------------- the one way forward

/**
 * Decide every open match of the current round or stage with the real engine, run the world tick and move
 * the calendar. `live` is the finished user match, or null when the user is not involved.
 */
export function resolveStage(state: CareerState, live: MatchState | null): void {
  const league = state.phase === 'regular_season';
  const played = new Map<string, string>();
  const matches = openMatches(state);
  const pendingId = state.pendingMatch?.fixtureId;
  // The user's match goes first so that its report leads the news.
  for (const m of [...matches].sort((a, b) => Number(b.id === pendingId) - Number(a.id === pendingId))) {
    settleMatch(state, m, m.id === pendingId ? live : null, played);
  }
  if (league) state.standings = computeStandings(state);
  state.pendingMatch = null;
  tickWorld(state, played, league);

  switch (state.phase) {
    case 'regular_season':
      if (state.round === MASTERS_AFTER_ROUND && !state.masters) startMasters(state);
      else if (state.round >= state.totalRounds) finishLeague(state);
      else {
        state.round++;
        updateTransferOffers(state);
      }
      break;
    case 'masters_cup':
      progressBracket(state, state.masters!);
      if (state.masters!.completed) {
        state.phase = 'regular_season';
        state.round = MASTERS_AFTER_ROUND + 1;
        updateTransferOffers(state);
      }
      break;
    case 'playoff':
      finishPlayoff(state);
      startWorlds(state);
      break;
    case 'worlds':
      progressBracket(state, state.worlds!);
      if (state.worlds!.completed) enterOffseason(state);
      break;
    case 'offseason':
      break;
  }
  // Line-ups are picked for the round that comes next, once the calendar has moved.
  for (const club of Object.values(state.clubs)) refreshCpuLineup(state, club);
  refreshPendingMatch(state);
}

