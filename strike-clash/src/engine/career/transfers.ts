import type { CareerPlayer, CareerState, Club, TransferRecord } from '../../shared/careerTypes';
import { computeBaseOvr } from '../../shared/presets';
import { fairSalary, marketInfo, marketValueOf } from './economy';
import { adaptCpuTactics, pickBestLineup, refreshCpuLineup, repairUserLineup } from './lineup';
import { generateProPlayer, nextPlayerId, pickRegion, toCareerPlayer, usedHandles } from './playerGen';
import { addNews, bestEffectiveOvr, int, recordRound, rngFor, rosterOf, yen } from './util';

export const CPU_MIN_ROSTER = 5;
export const CPU_MAX_ROSTER = 8;

export function pushTransferRecord(
  state: CareerState, cp: CareerPlayer, from: { id: string | null; name: string }, to: { id: string | null; name: string }, fee: number,
): void {
  const rec: TransferRecord = {
    season: state.season, round: recordRound(state), fromClubId: from.id, fromClubName: from.name,
    toClubId: to.id, toClubName: to.name, fee,
  };
  cp.transferHistory.push(rec);
}

/** Drop every dangling reference to a player who has just left the given club. */
function detach(state: CareerState, cp: CareerPlayer, club: Club): void {
  club.rosterIds = club.rosterIds.filter((id) => id !== cp.id);
  if (club.isUser) {
    state.expiringPlayerIds = state.expiringPlayerIds.filter((id) => id !== cp.id);
    state.incomingOffers = state.incomingOffers.filter((o) => o.playerId !== cp.id);
  }
}

/**
 * Single path for every change of club (buy, sell, release, CPU deals). Club cash of CPU sides is settled
 * here; the user's side of the money is posted to the ledger by the caller.
 */
export function movePlayer(state: CareerState, playerId: string, toClubId: string | null, fee: number): void {
  const cp = state.players[playerId];
  const from = cp.clubId ? state.clubs[cp.clubId] : null;
  const to = toClubId ? state.clubs[toClubId] : null;
  pushTransferRecord(
    state, cp,
    { id: from?.id ?? null, name: from?.name ?? '自由契約' },
    { id: to?.id ?? null, name: to?.name ?? '自由契約' }, fee,
  );
  if (from) {
    detach(state, cp, from);
    if (!from.isUser) from.cash += fee;
  }
  cp.clubId = toClubId;
  if (to) {
    to.rosterIds.push(cp.id);
    if (!to.isUser) to.cash = Math.max(0, to.cash - fee);
    cp.player.contractYears = to.isUser ? 2 : int(rngFor(state, 'contract', cp.id, state.round), 2, 3);
    cp.player.salary = fairSalary(cp.player, state.activePatch);
    cp.training = { focus: 'balanced', targetCharacterId: cp.favoriteCharacterId };
  } else {
    cp.player.contractYears = 0;
  }

  if (from) {
    if (from.isUser) repairUserLineup(state, from);
    else {
      ensureDepth(state, from);
      refreshCpuLineup(state, from);
    }
  }
  if (to && !to.isUser) refreshCpuLineup(state, to);

  if (from && to && fee > 0 && fee > (state.recordTransfer?.fee ?? 0)) {
    state.recordTransfer = {
      season: state.season, playerHandle: cp.player.handle, fromClubName: from.name, toClubName: to.name, fee,
    };
    addNews(state, 'transfer', `史上最高額を更新！${cp.player.handle}が${yen(fee)}で${from.name}から${to.name}へ。`);
  }
}

/** Typical overall of a newcomer for each tier of club. */
function tierOvr(club: Club): number {
  return club.isInternational ? 74 : club.division === 1 ? 67 : 58;
}

export function signRookie(state: CareerState, club: Club): CareerPlayer {
  const id = nextPlayerId(state);
  const rng = rngFor(state, 'rookie', id);
  const player = generateProPlayer(
    rng,
    {
      id, region: pickRegion(rng, club.region), age: int(rng, 16, 20), ovr: tierOvr(club) + rng.range(-3, 5),
      potential: tierOvr(club) + rng.range(7, 20),
    },
    usedHandles(state),
  );
  player.contractYears = 3;
  const cp = toCareerPlayer(player, club.id, club.id);
  state.players[id] = cp;
  club.rosterIds.push(id);
  pushTransferRecord(state, cp, { id: null, name: 'ユース' }, { id: club.id, name: club.name }, 0);
  return cp;
}

export function freeAgents(state: CareerState): CareerPlayer[] {
  return Object.values(state.players).filter((p) => p.clubId === null && p.retiredSeason === null);
}

/** CPU clubs never run short: a good free agent first, otherwise a youngster from their own academy. */
export function ensureDepth(state: CareerState, club: Club, target = CPU_MIN_ROSTER): void {
  while (club.rosterIds.length < target) {
    const squad = rosterOf(state, club).map((p) => bestEffectiveOvr(state, p)).sort((a, b) => b - a);
    const bar = (squad[Math.min(3, squad.length - 1)] ?? tierOvr(club)) - 6;
    const candidate = freeAgents(state)
      .filter((p) => bestEffectiveOvr(state, p) >= bar && p.player.age <= 31)
      .sort((a, b) => bestEffectiveOvr(state, b) - bestEffectiveOvr(state, a))[0];
    if (candidate) {
      movePlayer(state, candidate.id, club.id, marketInfo(state, candidate.id)!.buyPrice);
      addNews(state, 'transfer', `${club.name}が自由契約の${candidate.player.handle}を獲得。`);
    } else {
      signRookie(state, club);
    }
  }
}

/** Would this club's own line-up selection put a (rested) newcomer on the pitch right away? */
export function wouldStart(state: CareerState, club: Club, cp: CareerPlayer): boolean {
  const { fatigue } = cp;
  cp.fatigue = 0;
  const starts = pickBestLineup(state, { ...club, rosterIds: [...club.rosterIds, cp.id] }).some((s) => s.playerId === cp.id);
  cp.fatigue = fatigue;
  return starts;
}

/** The CPU club where a player sold by the user would really get to play. */
export function findBuyer(state: CareerState, cp: CareerPlayer, fee: number): Club {
  const value = bestEffectiveOvr(state, cp);
  const scored = Object.values(state.clubs)
    .filter((c) => !c.isUser)
    .map((club) => {
      const better = rosterOf(state, club).filter((p) => bestEffectiveOvr(state, p) > value).length;
      // Regular football first, then the most ambitious side that can pay and has a free locker.
      const score =
        (wouldStart(state, club, cp) ? 1000 : -better * 60) + (club.cash >= fee ? 400 : 0) +
        (club.rosterIds.length < CPU_MAX_ROSTER ? 200 : 0) + (club.isInternational ? -150 : 0) + club.reputation;
      return { club, score };
    })
    .sort((a, b) => b.score - a.score || a.club.id.localeCompare(b.club.id));
  return scored[0].club;
}

export function refreshMarketValues(state: CareerState): void {
  for (const cp of Object.values(state.players)) {
    if (cp.retiredSeason !== null) continue;
    cp.player.marketValue = marketValueOf(cp.player, cp.seasonStats, state.activePatch);
    cp.peakOvr = Math.max(cp.peakOvr, computeBaseOvr(cp.player));
    cp.peakMastery = Math.max(cp.peakMastery, ...Object.values(cp.player.mastery));
  }
}

/** Ambitious CPU clubs upgrade their weakest regular from a smaller CPU rival. */
export function cpuTransferWindow(state: CareerState): void {
  const cpu = Object.values(state.clubs).filter((c) => !c.isUser);
  const buyers = [...cpu].sort((a, b) => b.cash - a.cash).slice(0, 7);
  let deals = 0;
  for (const buyer of buyers) {
    if (deals >= 4) return;
    if (buyer.rosterIds.length >= CPU_MAX_ROSTER) continue;
    const squad = rosterOf(state, buyer).map((p) => bestEffectiveOvr(state, p)).sort((a, b) => b - a);
    const weakest = squad[3];
    const target = cpu
      .filter((c) => c.reputation < buyer.reputation - 4)
      .flatMap((c) => rosterOf(state, c))
      .map((p) => ({ p, v: bestEffectiveOvr(state, p), fee: marketInfo(state, p.id)!.buyPrice }))
      .filter((x) => x.v > weakest + 3 && x.fee <= buyer.cash * 0.6 && x.p.player.age <= 28)
      .sort((a, b) => b.v - a.v)[0];
    if (!target) continue;
    const seller = state.clubs[target.p.clubId!].name;
    movePlayer(state, target.p.id, buyer.id, target.fee);
    addNews(state, 'transfer', `${buyer.name}が${seller}から${target.p.player.handle}を${yen(target.fee)}で獲得。`);
    deals++;
  }
}

/** Trim oversized CPU squads: the least useful players return to the market. */
export function trimCpuSquad(state: CareerState, club: Club, target: number): void {
  while (club.rosterIds.length > target) {
    const worst = rosterOf(state, club)
      .map((p) => ({ p, v: bestEffectiveOvr(state, p) + Math.max(0, p.player.potential - computeBaseOvr(p.player)) * (p.player.age <= 21 ? 0.7 : 0.1) }))
      .sort((a, b) => a.v - b.v)[0].p;
    movePlayer(state, worst.id, null, 0);
  }
}

export function managePrep(state: CareerState, club: Club): void {
  refreshCpuLineup(state, club);
  adaptCpuTactics(state, club);
}
