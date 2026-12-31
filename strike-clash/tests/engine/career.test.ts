import { describe, expect, it } from 'vitest';
import { createCareerEngine } from '../../src/engine/career/createCareerEngine';
import { createSportEngine } from '../../src/engine/createSportEngine';
import { MatchSim } from '../../src/engine/matchEngine';
import type { SportEngineApi } from '../../src/shared/api';
import { CAREER_SAVE_VERSION } from '../../src/shared/careerApi';
import type { CareerEngineApi } from '../../src/shared/careerApi';
import type { CareerAction, CareerState, Club, TransferOffer } from '../../src/shared/careerTypes';
import { CHARACTER_IDS } from '../../src/shared/characters';
import { DEFAULT_RULES, computeBaseOvr } from '../../src/shared/presets';
import type { LineupSlot, MatchConfig } from '../../src/shared/types';

function setup(seed = 11): { sport: SportEngineApi; career: CareerEngineApi } {
  const sport = createSportEngine();
  const career = createCareerEngine(sport);
  career.newCareer({ seed });
  return { sport, career };
}

const user = (s: CareerState): Club => s.clubs[s.userClubId];
const must = (career: CareerEngineApi, action: CareerAction): string => {
  const r = career.dispatch(action);
  expect(r, r.message).toMatchObject({ ok: true });
  expect(r.message.length).toBeGreaterThan(0);
  return r.message;
};
const refuse = (career: CareerEngineApi, action: CareerAction): void => {
  const before = career.exportSave();
  const r = career.dispatch(action);
  expect(r.ok, JSON.stringify(action)).toBe(false);
  expect(r.message.length).toBeGreaterThan(0);
  expect(career.exportSave()).toBe(before);
};
/** Edit the world through the public save format. */
const patchSave = (career: CareerEngineApi, edit: (s: CareerState) => void): void => {
  const s = JSON.parse(career.exportSave()) as CareerState;
  edit(s);
  const r = career.importSave(JSON.stringify(s));
  expect(r, r.message).toMatchObject({ ok: true });
};
const mySlots = (c: MatchConfig, side: 'A' | 'B'): LineupSlot[] => (side === 'A' ? c.teamA : c.teamB).lineup;

function expectLedgerConsistent(s: CareerState, startCash: number): void {
  let balance = startCash;
  for (const e of s.ledger) {
    balance += e.amount;
    expect(e.balanceAfter).toBe(balance);
  }
  expect(user(s).cash).toBe(balance);
}

describe('career world generation', () => {
  it('builds 18 clubs in three tiers with legal squads and unique people', () => {
    const s = setup().career.getState();
    const clubs = Object.values(s.clubs);
    expect(clubs).toHaveLength(18);
    expect(clubs.filter((c) => c.division === 1)).toHaveLength(6);
    expect(clubs.filter((c) => c.division === 2)).toHaveLength(6);
    expect(clubs.filter((c) => c.isInternational && c.division === null)).toHaveLength(6);
    expect(new Set(clubs.map((c) => c.shortName)).size).toBe(18);

    const all = Object.values(s.players);
    expect(all.length).toBeGreaterThanOrEqual(95);
    expect(all.length).toBeLessThanOrEqual(110);
    expect(new Set(all.map((p) => p.player.handle)).size).toBe(all.length);
    expect(clubs.flatMap((c) => c.rosterIds)).toHaveLength(all.length);
    for (const c of clubs) {
      expect(c.rosterIds.length).toBeGreaterThanOrEqual(5);
      expect(new Set(c.starters.map((x) => x.playerId)).size).toBe(4);
      expect(c.starters.every((x) => c.rosterIds.includes(x.playerId))).toBe(true);
      for (const id of c.rosterIds) expect(s.players[id]).toMatchObject({ clubId: c.id, originClubId: c.id });
    }
  });

  it('starts the user as a Div.2 underdog with a prodigy and a one-character specialist', () => {
    const { career } = setup();
    const s = career.getState();
    const club = user(s);
    expect(club).toMatchObject({ name: 'KIBOU RISING', shortName: 'KBR', division: 2, cash: 2800, reputation: 22 });
    expect(s.hiredCoaches).toEqual([]);
    expect(Object.values(s.facilities).map((f) => f.level)).toEqual([1, 1, 1, 1]);
    expect(s.activeSponsor).toMatchObject({ perRoundIncome: 190, winBonus: 60, titleBonus: 450, remainingSeasons: 1 });
    const squad = club.rosterIds.map((id) => s.players[id]);
    expect(squad).toHaveLength(5);
    for (const p of squad) {
      expect(computeBaseOvr(p.player)).toBeGreaterThanOrEqual(54);
      expect(computeBaseOvr(p.player)).toBeLessThanOrEqual(65);
    }
    expect(squad.some((p) => p.player.age === 17 && p.player.potential >= 89 && p.player.growthCurve === 'prodigy')).toBe(true);
    const ace = squad.find((p) => p.player.trait === 'specialist')!;
    expect(computeBaseOvr(ace.player)).toBeLessThanOrEqual(60);
    expect(Math.max(...Object.values(ace.player.mastery))).toBeGreaterThanOrEqual(91);
  });

  it('schedules a double round robin and stocks the scouting and coaching markets', () => {
    const s = setup().career.getState();
    for (const competition of ['league_div1', 'league_div2'] as const) {
      const fs = s.fixtures.filter((f) => f.competition === competition);
      expect(fs).toHaveLength(30);
      expect(new Set(fs.map((f) => `${f.homeClubId}>${f.awayClubId}`)).size).toBe(30);
      for (let r = 1; r <= 10; r++) {
        const round = fs.filter((f) => f.round === r);
        expect(new Set(round.flatMap((f) => [f.homeClubId, f.awayClubId])).size).toBe(6);
      }
    }
    expect(s.scoutPool).toHaveLength(8);
    expect(s.scoutPool.every((p) => !p.scouted)).toBe(true);
    expect(s.availableCoaches).toHaveLength(8);
    expect(new Set(s.availableCoaches.map((c) => c.specialty)).size).toBe(5);
  });

  it('is deterministic per seed and honours a custom club name', () => {
    const a = setup(5).career;
    const b = setup(5).career;
    expect(a.exportSave()).toBe(b.exportSave());
    expect(setup(6).career.exportSave()).not.toBe(a.exportSave());
    expect(user(a.newCareer({ clubName: '青空ストライカーズ', shortName: 'aoz', seed: 5 }))).toMatchObject({
      name: '青空ストライカーズ', shortName: 'AOZ',
    });
  });
});

describe('career matches', () => {
  it('prepares official 4v4 rules in the live engine and commits the finished live match', () => {
    const { sport, career } = setup();
    const before = career.getState();
    const pending = career.prepareUserMatch()!;
    expect(pending.config.rules).toEqual(DEFAULT_RULES);
    expect(sport.getMatchState().teamAName).toBe(pending.config.teamA.name);
    expect(career.commitUserMatchResult(sport.getMatchState())).toMatchObject({ ok: false });

    const final = sport.simulateToEnd();
    let emitted = 0;
    const off = career.subscribe(() => emitted++);
    const r = career.commitUserMatchResult(final);
    off();
    expect(r, r.message).toMatchObject({ ok: true });
    expect(emitted).toBe(1);

    const s = career.getState();
    expect(s.round).toBe(2);
    const round = s.fixtures.filter((f) => f.round === 1);
    expect(round).toHaveLength(6);
    expect(round.every((f) => f.result !== null)).toBe(true);
    expect(round.find((f) => f.id === pending.fixtureId)!.result).toMatchObject({
      scoreA: final.scoreA, scoreB: final.scoreB, winner: final.winner, seed: pending.config.seed,
    });
    for (const u of final.units) {
      const m = final.playerStats[u.id];
      const { seasonStats, careerStats } = s.players[u.playerId];
      expect(seasonStats).toEqual(careerStats);
      expect(seasonStats).toMatchObject({
        matches: 1, wins: final.winner === u.team ? 1 : 0, goals: m.goals, assists: m.assists, volleyGoals: m.volleyGoals,
        volleyShots: m.volleyShots, aerialWins: m.aerialContestsWon, flyPassesCompleted: m.flyPassesCompleted, steals: m.steals,
        saves: m.saves, knockdowns: m.knockdownsDealt, mvpCount: u.id === final.mvpUnitId ? 1 : 0, totalMvpScore: m.mvpScore,
      });
    }
    const goals = Object.values(s.players).reduce((a, p) => a + p.seasonStats.goals, 0);
    expect(goals).toBe(round.reduce((a, f) => a + f.result!.scoreA + f.result!.scoreB, 0));
    for (const rows of [s.standings.div1, s.standings.div2]) {
      expect(rows.reduce((a, x) => a + x.goalDiff, 0)).toBe(0);
      expect(rows.every((x) => x.played === 1 && x.form.length === 1 && x.points === x.wins * 3 + x.draws)).toBe(true);
    }
    expect(s.ledger.map((e) => e.category)).toEqual(expect.arrayContaining(['prize', 'sponsor', 'salary', 'facility']));
    expectLedgerConsistent(s, user(before).cash);

    // The same result cannot be cashed in twice.
    expect(career.commitUserMatchResult(final).ok).toBe(false);
  });

  it('refuses a finished match that is not the pending official fixture', () => {
    const { sport, career } = setup();
    const before = career.exportSave();
    expect(career.commitUserMatchResult(sport.simulateToEnd()).ok).toBe(false);
    expect(career.commitUserMatchResult(new MatchSim(career.getState().pendingMatch!.config, 999).runToEnd()).ok).toBe(false);
    expect(career.exportSave()).toBe(before);
  });

  it('skipping a match gives exactly the same world as watching it', () => {
    const live = setup(21);
    const skip = setup(21);
    live.career.prepareUserMatch();
    expect(live.career.commitUserMatchResult(live.sport.simulateToEnd()).ok).toBe(true);
    expect(skip.career.simulateUserMatchNow().ok).toBe(true);
    expect(skip.career.exportSave()).toBe(live.career.exportSave());
  });

  it('tired starters lose sharpness on match day only, and rest brings them back', () => {
    const { career } = setup();
    const id = user(career.getState()).starters[0].playerId;
    patchSave(career, (s) => {
      s.players[id].fatigue = 100;
    });
    const s = career.getState();
    const real = s.players[id].player;
    const p = career.prepareUserMatch()!;
    const tired = mySlots(p.config, p.userSide)[0].player;
    expect(real.reaction - tired.reaction).toBeCloseTo(9.8, 1);
    expect(tired.tactics).toBe(real.tactics);

    const bench = user(s).rosterIds.find((x) => !user(s).starters.some((y) => y.playerId === x))!;
    must(career, { type: 'set_starter_slot', slotIndex: 0, playerId: bench });
    must(career, { type: 'set_player_training', playerId: id, training: { focus: 'rest', targetCharacterId: 'kaze' } });
    expect(career.simulateUserMatchNow().ok).toBe(true);
    const after = career.getState();
    expect(after.players[id].fatigue).toBe(58);
    expect(after.players[bench].fatigue).toBe(15);
    expect(after.players[id].player.reaction).toBeGreaterThanOrEqual(real.reaction);
  });
});

describe('career squad management', () => {
  it('character drills raise mastery and the effective overall of the next match', () => {
    const { sport, career } = setup();
    const first = career.prepareUserMatch()!;
    const slot = 1;
    const { playerId, characterId } = user(career.getState()).starters[slot];
    const evaluate = (c: MatchConfig, side: 'A' | 'B'): number => {
      const x = mySlots(c, side)[slot];
      return sport.evaluatePlayerForCharacter(x.player, x.characterId, c.patch).effectiveOvr;
    };
    const start = career.getState().players[playerId].player.mastery[characterId];
    const ovr = evaluate(first.config, first.userSide);
    must(career, { type: 'set_player_training', playerId, training: { focus: 'character', targetCharacterId: characterId } });
    for (let i = 0; i < 3; i++) expect(career.simulateUserMatchNow().ok).toBe(true);
    expect(career.getState().players[playerId].player.mastery[characterId]).toBeGreaterThanOrEqual(start + 3);
    const next = career.prepareUserMatch()!;
    expect(evaluate(next.config, next.userSide)).toBeGreaterThan(ovr);
  });

  it('a mastery coach and analytics lab speed up character drills', () => {
    const gain = (boosted: boolean): number => {
      const { career } = setup(3);
      const id = 'kbr_riku';
      patchSave(career, (s) => {
        s.clubs[s.userClubId].cash = 20000;
        s.players[id].player.mastery.kaze = 20;
      });
      if (boosted) {
        must(career, { type: 'hire_coach', coachId: career.getState().availableCoaches.find((c) => c.specialty === 'mastery')!.id });
        for (let i = 0; i < 4; i++) must(career, { type: 'upgrade_facility', facilityId: 'analytics_lab' });
      }
      must(career, { type: 'set_player_training', playerId: id, training: { focus: 'character', targetCharacterId: 'kaze' } });
      for (let i = 0; i < 2; i++) career.simulateUserMatchNow();
      return career.getState().players[id].player.mastery.kaze - 20;
    };
    const plain = gain(false);
    expect(plain).toBeGreaterThanOrEqual(4);
    expect(gain(true)).toBeGreaterThan(plain);
  });

  it('keeps the pending match in step with line-up, character, role and tactics changes', () => {
    const { career } = setup();
    const s0 = career.getState();
    const [a, b] = user(s0).starters;
    must(career, { type: 'set_starter_slot', slotIndex: 0, playerId: b.playerId, characterId: 'volt', role: 'auto' });
    must(career, { type: 'set_slot_character', slotIndex: 2, characterId: 'garo' });
    must(career, { type: 'set_slot_role', slotIndex: 2, role: 'striker' });
    must(career, { type: 'update_user_tactics', tactics: { preset: 'protect_ace', pressHeight: 140, aceSlotIndex: 1 } });
    const s = career.getState();
    expect(user(s).starters[0]).toEqual({ playerId: b.playerId, characterId: 'volt', role: 'auto' });
    expect(user(s).starters[1]).toEqual(a);
    const { config, userSide } = s.pendingMatch!;
    expect(mySlots(config, userSide).map((x) => x.player.id)).toEqual(user(s).starters.map((x) => x.playerId));
    expect(mySlots(config, userSide)[2]).toMatchObject({ characterId: 'garo', role: 'striker' });
    expect((userSide === 'A' ? config.teamA : config.teamB).tactics).toMatchObject({ preset: 'protect_ace', pressHeight: 100, aceSlotIndex: 1 });

    must(career, { type: 'rename_club', name: '  暁 FC ', shortName: 'akt' });
    const renamed = career.getState();
    expect(renamed.standings.div2.find((r) => r.isUser)).toMatchObject({ clubName: '暁 FC', shortName: 'AKT' });
    expect(userSide === 'A' ? renamed.pendingMatch!.config.teamA.name : renamed.pendingMatch!.config.teamB.name).toBe('暁 FC');

    refuse(career, { type: 'set_starter_slot', slotIndex: 9, playerId: a.playerId });
    refuse(career, { type: 'set_starter_slot', slotIndex: 0, playerId: 'p_leon' });
    refuse(career, { type: 'update_user_tactics', tactics: { pressHeight: NaN } });
    refuse(career, { type: 'rename_club', name: 'AZURIA APEX', shortName: 'ZZZ' });
    refuse(career, { type: 'rename_club', name: '  ', shortName: 'ZZZ' });
  });

  it('snapshots are isolated from the live world', () => {
    const { career } = setup();
    const save = career.exportSave();
    const s = career.getState();
    user(s).cash = 999999;
    s.pendingMatch!.config.teamA.lineup.length = 0;
    expect(career.exportSave()).toBe(save);
  });
});

describe('career markets', () => {
  it('scouts for free first, then pays, and signs a prospect as a home-grown player', () => {
    const { career } = setup();
    const { scoutPool, freeScoutsLeft } = career.getState();
    expect(freeScoutsLeft).toBeGreaterThan(0);
    for (let i = 0; i < freeScoutsLeft; i++) must(career, { type: 'scout_prospect', prospectId: scoutPool[i].id });
    expect(user(career.getState()).cash).toBe(2800);
    const paid = scoutPool[freeScoutsLeft];
    must(career, { type: 'scout_prospect', prospectId: paid.id });
    expect(user(career.getState()).cash).toBe(2800 - paid.scoutCost);
    refuse(career, { type: 'scout_prospect', prospectId: paid.id });

    const first = career.getState().scoutPool.find((p) => p.id === scoutPool[0].id)!;
    expect(first.scouted).toBe(true);
    expect(first.estimatedOvrMax - first.estimatedOvrMin).toBeLessThanOrEqual(1);
    expect(scoutPool[0].estimatedOvrMin).toBeLessThanOrEqual(computeBaseOvr(first.player));
    expect(scoutPool[0].estimatedOvrMax).toBeGreaterThanOrEqual(computeBaseOvr(first.player));

    must(career, { type: 'sign_prospect', prospectId: first.id });
    const s = career.getState();
    expect(s.players[first.player.id]).toMatchObject({ clubId: s.userClubId, originClubId: s.userClubId });
    expect(s.scoutPool.some((p) => p.id === first.id)).toBe(false);
    expect(user(s).cash).toBe(2800 - paid.scoutCost - first.askingFee);
    expectLedgerConsistent(s, 2800);
  });

  it('buys from a rival, who immediately regroups with a legal squad', () => {
    const { career } = setup();
    const target = 'p_ren';
    const info = career.getPlayerMarketInfo(target)!;
    expect(info.buyPrice).toBeGreaterThan(info.marketValue);
    must(career, { type: 'buy_player', playerId: target });
    const s = career.getState();
    expect(s.players[target]).toMatchObject({ clubId: s.userClubId, originClubId: 'crf' });
    expect(s.players[target].transferHistory.at(-1)).toMatchObject({ fromClubId: 'crf', toClubId: s.userClubId, fee: info.buyPrice });
    expect(user(s).cash).toBe(2800 - info.buyPrice);
    expect(s.clubs.crf.rosterIds).not.toContain(target);
    expect(s.clubs.crf.rosterIds.length).toBeGreaterThanOrEqual(5);
    expect(s.clubs.crf.starters.every((x) => s.clubs.crf.rosterIds.includes(x.playerId))).toBe(true);
    expect(s.recordTransfer).toMatchObject({ playerHandle: 'REN', fee: info.buyPrice });
    // No instant flipping for profit.
    expect(career.getPlayerMarketInfo(target)!.sellPrice).toBeLessThan(info.buyPrice);
    refuse(career, { type: 'buy_player', playerId: 'p_leon' });
    refuse(career, { type: 'buy_player', playerId: 'nobody' });
    expect(career.getPlayerMarketInfo('nobody')).toBeNull();
  });

  it('a sold player remains an alumnus and keeps building real statistics elsewhere', () => {
    const { career } = setup();
    const id = 'kbr_mio';
    const { sellPrice } = career.getPlayerMarketInfo(id)!;
    must(career, { type: 'sell_player', playerId: id });
    const s0 = career.getState();
    const alumnus = s0.players[id];
    expect(alumnus.originClubId).toBe(s0.userClubId);
    expect(alumnus.clubId).not.toBe(s0.userClubId);
    expect(s0.clubs[alumnus.clubId!].isUser).toBe(false);
    expect(user(s0).cash).toBe(2800 + sellPrice);
    expect(user(s0).starters).toHaveLength(4);
    expect(user(s0).starters.every((x) => user(s0).rosterIds.includes(x.playerId))).toBe(true);

    for (let i = 0; i < 3; i++) expect(career.simulateUserMatchNow().ok).toBe(true);
    const s = career.getState();
    const { careerStats, seasonStats } = s.players[id];
    expect(careerStats.matches).toBeGreaterThan(0);
    expect(careerStats.totalMvpScore).toBeGreaterThan(0);
    expect(seasonStats).toEqual(careerStats);

    // Four players left: nobody else may leave.
    refuse(career, { type: 'sell_player', playerId: user(s).rosterIds[0] });
    refuse(career, { type: 'release_player', playerId: user(s).rosterIds[0] });
  });

  it('released players become free agents and can be signed back cheaply', () => {
    const { career } = setup();
    must(career, { type: 'release_player', playerId: 'kbr_shiori' });
    expect(career.getState().players.kbr_shiori.clubId).toBeNull();
    const info = career.getPlayerMarketInfo('kbr_shiori')!;
    expect(info.buyPrice).toBeLessThan(info.marketValue);
    must(career, { type: 'buy_player', playerId: 'kbr_shiori' });
    expect(user(career.getState()).rosterIds).toContain('kbr_shiori');
  });

  it('accepts and rejects incoming transfer offers', () => {
    const offer: TransferOffer = {
      id: 'offer_test', season: 1, round: 1, playerId: 'kbr_hinata', playerHandle: 'HINATA', fromClubId: 'glx',
      fromClubName: 'GALAXY ALL-STARS', fee: 1500, expiresRound: 2, message: 'test',
    };
    const { career } = setup();
    const inject = (): void => patchSave(career, (s) => void (s.incomingOffers = [offer]));
    inject();
    must(career, { type: 'respond_transfer_offer', offerId: offer.id, accept: false });
    expect(career.getState().incomingOffers).toEqual([]);
    expect(career.getState().players.kbr_hinata.clubId).toBe('kbr');
    refuse(career, { type: 'respond_transfer_offer', offerId: offer.id, accept: true });

    inject();
    must(career, { type: 'respond_transfer_offer', offerId: offer.id, accept: true });
    const s = career.getState();
    expect(s.players.kbr_hinata).toMatchObject({ clubId: 'glx', originClubId: 'kbr' });
    expect(s.incomingOffers).toEqual([]);
    expect(s.recordTransfer).toMatchObject({ playerHandle: 'HINATA', toClubName: 'GALAXY ALL-STARS', fee: 1500 });
    expect(user(s).cash).toBe(4300);
    expect(s.news.some((n) => n.kind === 'transfer' && n.text.includes('HINATA'))).toBe(true);
  });
});

describe('career club operations', () => {
  it('hires and fires coaches, builds facilities and forecasts what the ledger then shows', () => {
    const { career } = setup();
    const base = career.getFinanceForecast();
    const coach = career.getState().availableCoaches.reduce((a, b) => (b.hireFee < a.hireFee ? b : a));
    must(career, { type: 'hire_coach', coachId: coach.id });
    must(career, { type: 'upgrade_facility', facilityId: 'training_rig' });
    const s = career.getState();
    expect(s.hiredCoaches).toHaveLength(1);
    expect(s.facilities.training_rig).toMatchObject({ level: 2 });
    const f = career.getFinanceForecast();
    expect(f.totalCoachSalary).toBe(coach.salary);
    expect(f.perRoundStaffUpkeep).toBeGreaterThan(base.perRoundStaffUpkeep);
    expect(f.perRoundNet).toBe(f.perRoundIncome - f.perRoundWages - f.perRoundStaffUpkeep);
    expect(f.projectedSeasonEndCash).toBe(f.cash + f.perRoundNet * 10);

    expect(career.simulateUserMatchNow().ok).toBe(true);
    const after = career.getState();
    expectLedgerConsistent(after, 2800);
    const fixed = after.ledger
      .filter((e) => /協賛金|1節分/.test(e.label))
      .reduce((a, e) => a + e.amount, 0);
    expect(fixed).toBe(f.perRoundNet);

    must(career, { type: 'fire_coach', coachId: coach.id });
    expect(career.getState().hiredCoaches).toEqual([]);
    expect(career.getFinanceForecast().totalCoachSalary).toBe(0);
    refuse(career, { type: 'fire_coach', coachId: coach.id });
  });

  it('caps staff at three and freezes spending while deep in debt', () => {
    const { career } = setup();
    patchSave(career, (s) => void (s.clubs.kbr.cash = 9000));
    for (const c of career.getState().availableCoaches.slice(0, 3)) must(career, { type: 'hire_coach', coachId: c.id });
    refuse(career, { type: 'hire_coach', coachId: career.getState().availableCoaches[0].id });

    patchSave(career, (s) => void (s.clubs.kbr.cash = -301));
    expect(career.getFinanceForecast()).toMatchObject({ inDebt: true, transferFrozen: true });
    refuse(career, { type: 'sign_prospect', prospectId: career.getState().scoutPool[0].id });
    refuse(career, { type: 'buy_player', playerId: 'p_ren' });
    refuse(career, { type: 'upgrade_facility', facilityId: 'gaming_house' });
    // Selling stays possible: it is the way out.
    must(career, { type: 'sell_player', playerId: 'kbr_shiori' });
  });

  it('renews contracts and enforces sponsor requirements', () => {
    const { career } = setup();
    const { contractYears } = career.getState().players.kbr_riku.player;
    const { renewalSalary } = career.getPlayerMarketInfo('kbr_riku')!;
    must(career, { type: 'renew_contract', playerId: 'kbr_riku', years: 2 });
    expect(career.getState().players.kbr_riku.player).toMatchObject({ contractYears: contractYears + 2, salary: renewalSalary });
    refuse(career, { type: 'renew_contract', playerId: 'p_ren', years: 1 });

    const { sponsorOffers } = career.getState();
    const club = user(career.getState());
    const eligible = sponsorOffers.filter((d) => d.minDivision === 2 && d.minReputation <= club.reputation);
    const locked = sponsorOffers.find((d) => !eligible.includes(d))!;
    refuse(career, { type: 'select_sponsor', sponsorId: locked.id });
    must(career, { type: 'select_sponsor', sponsorId: eligible[0].id });
    expect(career.getState().activeSponsor.id).toBe(eligible[0].id);
  });

  it('only lets the calendar move when it is allowed to', () => {
    const { career } = setup();
    refuse(career, { type: 'advance_non_user_phase' });
    refuse(career, { type: 'start_next_season' });
  });
});

describe('career saves', () => {
  it('restores a save through the entry point and falls back to a fresh career on garbage', () => {
    const { career } = setup();
    career.simulateUserMatchNow();
    const json = career.exportSave();
    const restored = createCareerEngine(createSportEngine(), json);
    expect(restored.exportSave()).toBe(json);
    restored.simulateUserMatchNow();
    career.simulateUserMatchNow();
    expect(restored.exportSave()).toBe(career.exportSave());
    for (const bad of ['', '{oops', '{}', 'null']) {
      expect(createCareerEngine(createSportEngine(), bad).getState()).toMatchObject({ season: 1, round: 1 });
    }
  });

  it('rejects corrupt saves without touching the active career', () => {
    const { career } = setup();
    career.simulateUserMatchNow();
    const good = career.exportSave();
    let emitted = 0;
    career.subscribe(() => emitted++);
    const corrupt = (edit: (s: CareerState) => void): string => {
      const s = JSON.parse(good) as CareerState;
      edit(s);
      return JSON.stringify(s);
    };
    const loose = (s: CareerState): Record<string, unknown> => s as unknown as Record<string, unknown>;
    const bad: string[] = [
      '', 'not json', '[]', 'null', '42', good.slice(0, -40),
      corrupt((s) => void (s.saveVersion = CAREER_SAVE_VERSION + 1)),
      corrupt((s) => void delete loose(s).players),
      corrupt((s) => void delete loose(s).ledger),
      corrupt((s) => void (s.userClubId = 'ghost')),
      corrupt((s) => void s.clubs.kbr.starters.pop()),
      corrupt((s) => void (s.clubs.kbr.rosterIds[0] = 'ghost')),
      corrupt((s) => void (s.clubs.kbr.cash = NaN)),
      corrupt((s) => void (s.players.kbr_mio.player.reaction = 'x' as unknown as number)),
      corrupt((s) => void delete (s.players.kbr_mio.player.mastery as Partial<Record<string, number>>)[CHARACTER_IDS[0]]),
      corrupt((s) => void (s.fixtures[0].homeClubId = 'ghost')),
      corrupt((s) => void (loose(s).phase = 'lunch')),
      corrupt((s) => void (s.phase = 'worlds')),
    ];
    for (const json of bad) {
      const r = career.importSave(json);
      expect(r.ok, json.slice(0, 80)).toBe(false);
      expect(r.message.length).toBeGreaterThan(0);
    }
    expect(career.exportSave()).toBe(good);
    expect(emitted).toBe(0);
    expect(career.importSave(good).ok).toBe(true);
    expect(emitted).toBe(1);
  });
});
