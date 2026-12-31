import type { CareerState, CompetitionKind, StandingRow } from '../../shared/careerTypes';

/** League tables are always derived from played fixtures, so they can never drift from the results. */
function table(state: CareerState, competition: CompetitionKind): StandingRow[] {
  const fixtures = state.fixtures.filter((f) => f.competition === competition);
  const rows = new Map<string, StandingRow>();
  for (const id of fixtures.flatMap((f) => [f.homeClubId, f.awayClubId])) {
    if (rows.has(id)) continue;
    const c = state.clubs[id];
    rows.set(id, {
      clubId: id, clubName: c.name, shortName: c.shortName, isUser: c.isUser, played: 0, wins: 0, losses: 0, draws: 0,
      goalsFor: 0, goalsAgainst: 0, goalDiff: 0, points: 0, form: [],
    });
  }
  for (const f of [...fixtures].sort((a, b) => a.round - b.round)) {
    const r = f.result;
    if (!r) continue;
    for (const side of ['A', 'B'] as const) {
      const row = rows.get(side === 'A' ? f.homeClubId : f.awayClubId)!;
      const [gf, ga] = side === 'A' ? [r.scoreA, r.scoreB] : [r.scoreB, r.scoreA];
      const mark = r.winner === 'draw' ? 'D' : r.winner === side ? 'W' : 'L';
      row.played++;
      row.goalsFor += gf;
      row.goalsAgainst += ga;
      row.goalDiff = row.goalsFor - row.goalsAgainst;
      if (mark === 'W') row.wins++;
      else if (mark === 'D') row.draws++;
      else row.losses++;
      row.points = row.wins * 3 + row.draws;
      row.form = [...row.form, mark as 'W' | 'L' | 'D'].slice(-5);
    }
  }
  return [...rows.values()].sort(
    (a, b) =>
      b.points - a.points || b.goalDiff - a.goalDiff || b.goalsFor - a.goalsFor || b.wins - a.wins ||
      a.clubId.localeCompare(b.clubId),
  );
}

export function computeStandings(state: CareerState): CareerState['standings'] {
  return { div1: table(state, 'league_div1'), div2: table(state, 'league_div2') };
}
