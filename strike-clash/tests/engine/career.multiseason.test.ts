import { describe, expect, it } from 'vitest';
import { createCareerEngine } from '../../src/engine/career/createCareerEngine';
import { createSportEngine } from '../../src/engine/createSportEngine';
import type { CareerPhase, CareerState, TournamentBracket } from '../../src/shared/careerTypes';
import { computeBaseOvr } from '../../src/shared/presets';

const SEASONS = 3;

/** Every number anywhere in the world must be finite, and every club able to field a team. */
function assertHealthy(s: CareerState): void {
  const walk = (v: unknown, path: string): void => {
    if (typeof v === 'number' && !Number.isFinite(v)) throw new Error(`non-finite number at ${path}`);
    if (v === undefined) throw new Error(`undefined at ${path}`);
    if (typeof v === 'object' && v !== null) for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`);
  };
  walk(s, 'state');
  const owners = new Map<string, string>();
  for (const c of Object.values(s.clubs)) {
    expect(new Set(c.starters.map((x) => x.playerId)).size, c.name).toBe(4);
    expect(c.starters.every((x) => c.rosterIds.includes(x.playerId)), c.name).toBe(true);
    for (const id of c.rosterIds) {
      expect(owners.has(id)).toBe(false);
      owners.set(id, c.id);
      expect(s.players[id]).toMatchObject({ clubId: c.id, retiredSeason: null });
      expect(s.players[id].fatigue).toBeGreaterThanOrEqual(0);
      expect(s.players[id].fatigue).toBeLessThanOrEqual(100);
    }
  }
  const domestic = (d: 1 | 2): number => Object.values(s.clubs).filter((c) => c.division === d).length;
  expect([domestic(1), domestic(2)]).toEqual([6, 6]);
  expect(s.ledger.length).toBeLessThanOrEqual(100);
  expect(s.news.length).toBeLessThanOrEqual(80);
  expect(s.ledger.at(-1)?.balanceAfter ?? s.clubs[s.userClubId].cash).toBe(s.clubs[s.userClubId].cash);
}

function assertBracket(b: TournamentBracket | null, size: number): void {
  expect(b).toMatchObject({ completed: true });
  expect(b!.matches).toHaveLength(size);
  for (const m of b!.matches) {
    expect(m.result, m.id).not.toBeNull();
    expect(m.result!.winner).not.toBe('draw');
  }
  const final = b!.matches.at(-1)!;
  expect(b!.championClubId).toBe(final.result!.winner === 'A' ? final.homeClubId : final.awayClubId);
}

describe('endless career', () => {
  it(`plays ${SEASONS} full seasons through the real match engine`, () => {
    const career = createCareerEngine(createSportEngine());
    career.newCareer({ seed: 4 });
    const kept = career.getState().players.kbr_hinata.id;
    let offers = 0;
    let lastCareerMatches = 0;

    for (let season = 1; season <= SEASONS; season++) {
      const opening = career.getState();
      expect(opening).toMatchObject({ season, round: 1, phase: 'regular_season', masters: null, worlds: null });
      expect(opening.patchHistory).toHaveLength(season);
      expect(opening.activePatch).toEqual(opening.patchHistory.at(-1)!.patch);
      expect(Object.values(opening.players).every((p) => p.seasonStats.matches === 0)).toBe(true);
      assertHealthy(opening);
      const ages = new Map(Object.values(opening.players).map((p) => [p.id, p.player.age]));

      const phases: CareerPhase[] = [opening.phase];
      for (let steps = 0; career.getState().phase !== 'offseason'; steps++) {
        expect(steps).toBeLessThan(30);
        const s = career.getState();
        const r = s.pendingMatch ? career.simulateUserMatchNow() : career.dispatch({ type: 'advance_non_user_phase' });
        expect(r, r.message).toMatchObject({ ok: true });
        const next = career.getState();
        assertHealthy(next);
        offers += next.incomingOffers.filter((o) => o.round === next.round && next.round !== s.round).length;
        if (next.phase !== phases.at(-1)) {
          phases.push(next.phase);
          if (next.phase === 'masters_cup') expect(next.round).toBe(5);
          if (next.phase === 'regular_season') expect(next.round).toBe(6);
        }
      }
      expect(phases).toEqual(['regular_season', 'masters_cup', 'regular_season', 'playoff', 'worlds', 'offseason']);

      // --- season review
      const end = career.getState();
      const league = end.fixtures.filter((f) => f.competition !== 'playoff');
      const playoff = end.fixtures.find((f) => f.competition === 'playoff')!;
      expect(league).toHaveLength(60);
      expect(end.fixtures.every((f) => f.result)).toBe(true);
      expect(end.standings.div1.every((r) => r.played === 10 && r.form.length === 5)).toBe(true);
      assertBracket(end.masters, 3);
      assertBracket(end.worlds, 7);
      // Goals in the record books are exactly the goals scored in all 71 matches.
      const results = [...end.fixtures, ...end.masters!.matches, ...end.worlds!.matches].map((m) => m.result!);
      expect(results).toHaveLength(71);
      expect(Object.values(end.players).reduce((a, p) => a + p.seasonStats.goals, 0)).toBe(
        results.reduce((a, r) => a + r.scoreA + r.scoreB, 0),
      );
      expect(Object.values(end.players).reduce((a, p) => a + p.seasonStats.matches, 0)).toBe(71 * 8);

      // --- promotion and relegation
      const summary = end.seasonHistory.at(-1)!;
      expect(end.seasonHistory).toHaveLength(season);
      expect(end.clubs[end.standings.div2[0].clubId].division).toBe(1);
      expect(end.clubs[end.standings.div1[5].clubId].division).toBe(2);
      expect([playoff.homeClubId, playoff.awayClubId]).toEqual([end.standings.div1[4].clubId, end.standings.div2[1].clubId]);
      const lowerWon = playoff.result!.winner === 'B';
      expect(end.clubs[playoff.awayClubId].division).toBe(lowerWon ? 1 : 2);
      expect(summary.promotedClubIds).toHaveLength(lowerWon ? 2 : 1);
      expect(summary.relegatedClubIds).toHaveLength(lowerWon ? 2 : 1);
      expect(summary.worldsChampionId).toBe(end.worlds!.championClubId);

      // --- time passes
      for (const [id, age] of ages) if (end.players[id]?.retiredSeason === null) expect(end.players[id].player.age).toBe(age + 1);
      expect(end.nextSeasonPatchPreview).toMatchObject({ season: season + 1 });
      expect(end.sponsorOffers.length).toBeGreaterThan(0);

      // Season 1 ends with a careful owner; later summers are left entirely to the automatic safety net.
      if (season === 1) {
        for (const id of end.expiringPlayerIds) {
          expect(career.dispatch({ type: 'renew_contract', playerId: id, years: 2 }).ok).toBe(true);
        }
        expect(career.getState().expiringPlayerIds).toEqual([]);
        expect(end.sponsorOffers.some((d) => career.dispatch({ type: 'select_sponsor', sponsorId: d.id }).ok)).toBe(true);
      }
      expect(career.dispatch({ type: 'start_next_season' }).ok).toBe(true);
      const matches = career.getState().players[kept].careerStats.matches;
      expect(matches).toBeGreaterThan(lastCareerMatches);
      lastCareerMatches = matches;
    }

    // --- three seasons later
    const s = career.getState();
    assertHealthy(s);
    expect(s).toMatchObject({ season: SEASONS + 1, phase: 'regular_season', round: 1 });
    expect(s.pendingMatch).not.toBeNull();
    expect(s.activeSponsor.remainingSeasons).toBeGreaterThan(0);
    expect(new Set(s.patchHistory.map((p) => p.patch.id)).size).toBe(SEASONS + 1);
    expect(new Set(s.patchHistory.map((p) => p.metaTag)).size).toBe(SEASONS + 1);
    expect(s.patchHistory.slice(1).every((p) => p.patch.name.startsWith(`v${p.season}.0 `) && p.patch.notes.length > 0)).toBe(true);
    expect(s.recordTransfer).not.toBeNull();
    expect(offers).toBeGreaterThan(0);
    // The teenage prodigy who kept playing has become the star everyone hoped for.
    const prodigy = s.players[kept];
    expect(prodigy.player.age).toBe(20);
    expect(computeBaseOvr(prodigy.player)).toBeGreaterThan(65);
    expect(prodigy.careerStats.goals).toBeGreaterThan(0);

    const json = career.exportSave();
    const restored = createCareerEngine(createSportEngine());
    expect(restored.importSave(json)).toMatchObject({ ok: true });
    expect(restored.exportSave()).toBe(json);
    expect(restored.getState()).toEqual(s);
  }, 120_000);
});
