import type { BatchPlayerAggregate, BatchSimulationReport, MatchConfig } from '../shared/types';
import { round1 } from './math';
import { MatchSim } from './matchEngine';

/** Run independent headless matches; every match owns its config copy, state and RNG. */
export function runBatchSimulation(
  config: MatchConfig, matchCount: number, baseSeed: number = config.seed,
): BatchSimulationReport {
  const count = Math.max(0, Math.floor(Number.isFinite(matchCount) ? matchCount : 0));
  const per = (v: number, d = 2): number => {
    const k = 10 ** d;
    return count > 0 ? Math.round((v / count) * k) / k : 0;
  };
  const agg = new Map<string, BatchPlayerAggregate>();
  const report: BatchSimulationReport = {
    matchCount: count, winsA: 0, winsB: 0, draws: 0, winRateA: 0, winRateB: 0, avgScoreA: 0, avgScoreB: 0,
    avgTotalGoals: 0, avgKnockdowns: 0, avgPassesPerMatch: 0, avgStealsPerMatch: 0, playerAggregates: [], matches: [],
  };
  let a = 0;
  let b = 0;
  let kos = 0;
  let passes = 0;
  let steals = 0;

  for (let i = 0; i < count; i++) {
    const seed = baseSeed + i * 7919;
    const s = new MatchSim(config, seed).runToEnd();
    const winner = s.winner ?? 'draw';
    if (winner === 'A') report.winsA++;
    else if (winner === 'B') report.winsB++;
    else report.draws++;
    const { A, B } = s.teamStats;
    const matchKos = A.knockdownsDealt + B.knockdownsDealt;
    a += s.scoreA;
    b += s.scoreB;
    kos += matchKos;
    passes += A.passesCompleted + B.passesCompleted;
    steals += A.steals + B.steals;
    const mvpId = s.mvpUnitId ?? s.units[0].id;
    const mvp = s.playerStats[mvpId];
    report.matches.push({
      seed, scoreA: s.scoreA, scoreB: s.scoreB, winner, totalKnockdowns: matchKos,
      mvpHandle: mvp.playerHandle, mvpTeam: mvp.team,
    });
    for (const u of s.units) {
      const p = s.playerStats[u.id];
      let e = agg.get(u.id);
      if (!e) {
        e = {
          key: u.id, team: u.team, playerHandle: u.playerHandle, characterId: u.characterId, baseOvr: u.baseOvr,
          mastery: u.mastery, effectiveOvr: u.effectiveOvr, avgGoals: 0, avgAssists: 0, avgSteals: 0,
          avgKnockdowns: 0, avgSaves: 0, avgMvpScore: 0, mvpCount: 0,
        };
        agg.set(u.id, e);
      }
      e.avgGoals += p.goals;
      e.avgAssists += p.assists;
      e.avgSteals += p.steals;
      e.avgKnockdowns += p.knockdownsDealt;
      e.avgSaves += p.saves;
      e.avgMvpScore += p.mvpScore;
      if (u.id === mvpId) e.mvpCount++;
    }
  }

  // Win rates are percentages (0..100) over all matches, draws included.
  report.winRateA = count > 0 ? round1((report.winsA / count) * 100) : 0;
  report.winRateB = count > 0 ? round1((report.winsB / count) * 100) : 0;
  report.avgScoreA = per(a);
  report.avgScoreB = per(b);
  report.avgTotalGoals = per(a + b);
  report.avgKnockdowns = per(kos);
  report.avgPassesPerMatch = per(passes);
  report.avgStealsPerMatch = per(steals);
  report.playerAggregates = [...agg.values()].map((e) => ({
    ...e,
    avgGoals: per(e.avgGoals), avgAssists: per(e.avgAssists), avgSteals: per(e.avgSteals),
    avgKnockdowns: per(e.avgKnockdowns), avgSaves: per(e.avgSaves), avgMvpScore: per(e.avgMvpScore),
  }));
  return report;
}
