import { CAREER_SAVE_VERSION } from '../../shared/careerApi';
import type { CareerPlayerStats, CareerState } from '../../shared/careerTypes';
import { CHARACTER_IDS } from '../../shared/characters';
import { ATTR_KEYS } from './playerGen';
import { refreshPendingMatch } from './seasonSim';
import { computeStandings } from './standings';
import { emptyStats } from './util';

type Obj = Record<string, unknown>;

class SaveError extends Error {}

const need = (cond: unknown, what: string): void => {
  if (!cond) throw new SaveError(what);
};
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const obj = (v: unknown, what: string): Obj => {
  need(isObj(v), what);
  return v as Obj;
};
const list = (v: unknown, what: string): unknown[] => {
  need(Array.isArray(v), what);
  return v as unknown[];
};
const nums = (o: Obj, keys: readonly string[], what: string): void => {
  for (const k of keys) need(Number.isFinite(o[k]), `${what}.${k}`);
};
const strs = (o: Obj, keys: readonly string[], what: string): void => {
  for (const k of keys) need(typeof o[k] === 'string', `${what}.${k}`);
};
const oneOf = (v: unknown, options: readonly unknown[], what: string): void => need(options.includes(v), what);

const PRESETS = ['balanced', 'high_press', 'counter_strike', 'brawl_rush', 'tiki_taka', 'protect_ace'];
const ROLES = ['auto', 'striker', 'playmaker', 'enforcer', 'sweeper'];
const STAT_KEYS = Object.keys(emptyStats()) as Array<keyof CareerPlayerStats>;

function checkPro(v: unknown, what: string): void {
  const p = obj(v, what);
  strs(p, ['id', 'name', 'handle', 'tag', 'bio', 'growthCurve', 'trait'], what);
  nums(p, [...ATTR_KEYS, 'age', 'potential', 'salary', 'marketValue', 'contractYears'], what);
  oneOf(p.growthCurve, ['early', 'standard', 'late', 'prodigy'], `${what}.growthCurve`);
  nums(obj(p.mastery, `${what}.mastery`), CHARACTER_IDS, `${what}.mastery`);
}

function checkPatch(v: unknown, what: string): void {
  const p = obj(v, what);
  strs(p, ['id', 'name', 'notes'], what);
  for (const [id, o] of Object.entries(obj(p.overrides, `${what}.overrides`))) {
    oneOf(id, CHARACTER_IDS, `${what}.overrides`);
    for (const mult of Object.values(obj(o, `${what}.${id}`))) need(Number.isFinite(mult) && (mult as number) > 0, `${what}.${id}`);
  }
}

function checkResult(v: unknown, what: string): void {
  if (v === null) return;
  const r = obj(v, what);
  nums(r, ['scoreA', 'scoreB', 'totalKnockdowns', 'totalAerialWins', 'totalVolleyGoals', 'seed'], what);
  oneOf(r.winner, ['A', 'B', 'draw'], `${what}.winner`);
}

function checkItems(s: Obj, key: string, stringKeys: string[], numberKeys: string[]): void {
  for (const v of list(s[key], key)) {
    const o = obj(v, key);
    strs(o, stringKeys, key);
    nums(o, numberKeys, key);
  }
}

function check(raw: unknown): CareerState {
  const s = obj(raw, 'root');
  need(s.saveVersion === CAREER_SAVE_VERSION, 'saveVersion');
  nums(s, ['seed', 'season', 'round', 'totalRounds', 'freeScoutsLeft'], 'state');
  need((s.season as number) >= 1 && (s.round as number) >= 1 && (s.round as number) <= (s.totalRounds as number), 'round');
  oneOf(s.phase, ['regular_season', 'masters_cup', 'playoff', 'worlds', 'offseason'], 'phase');

  const clubs = obj(s.clubs, 'clubs');
  const players = obj(s.players, 'players');
  for (const [id, v] of Object.entries(players)) {
    const cp = obj(v, `players.${id}`);
    need(cp.id === id, `players.${id}.id`);
    checkPro(cp.player, `players.${id}.player`);
    nums(cp, ['fatigue', 'peakOvr', 'peakMastery'], `players.${id}`);
    oneOf(cp.favoriteCharacterId, CHARACTER_IDS, `players.${id}.favorite`);
    need(cp.clubId === null || (typeof cp.clubId === 'string' && Object.hasOwn(clubs, cp.clubId)), `players.${id}.clubId`);
    need(cp.originClubId === null || typeof cp.originClubId === 'string', `players.${id}.originClubId`);
    need(cp.retiredSeason === null || Number.isFinite(cp.retiredSeason), `players.${id}.retiredSeason`);
    const t = obj(cp.training, `players.${id}.training`);
    oneOf(t.focus, ['balanced', 'mechanics', 'tactics', 'mental', 'character', 'rest'], `players.${id}.training`);
    oneOf(t.targetCharacterId, CHARACTER_IDS, `players.${id}.training`);
    nums(obj(cp.seasonStats, `players.${id}.seasonStats`), STAT_KEYS, `players.${id}.seasonStats`);
    nums(obj(cp.careerStats, `players.${id}.careerStats`), STAT_KEYS, `players.${id}.careerStats`);
    list(cp.transferHistory, `players.${id}.transferHistory`).forEach((r) =>
      nums(obj(r, 'transferHistory'), ['season', 'round', 'fee'], 'transferHistory'));
  }
  const assigned = new Set<string>();
  for (const [id, v] of Object.entries(clubs)) {
    const c = obj(v, `clubs.${id}`);
    need(c.id === id, `clubs.${id}.id`);
    strs(c, ['name', 'shortName', 'region', 'primaryColor', 'accentColor'], `clubs.${id}`);
    nums(c, ['cash', 'reputation', 'titlesDomestic', 'titlesMasters', 'titlesWorlds'], `clubs.${id}`);
    need(typeof c.isUser === 'boolean' && typeof c.isInternational === 'boolean', `clubs.${id}.flags`);
    oneOf(c.division, [1, 2, null], `clubs.${id}.division`);
    const t = obj(c.tactics, `clubs.${id}.tactics`);
    oneOf(t.preset, PRESETS, `clubs.${id}.tactics`);
    nums(t, ['pressHeight', 'combatAggression', 'passTendency', 'peelPriority', 'skillDiscipline'], `clubs.${id}.tactics`);
    need(t.aceSlotIndex === null || oneOfSlots(t.aceSlotIndex), `clubs.${id}.tactics.ace`);
    const roster = list(c.rosterIds, `clubs.${id}.rosterIds`);
    for (const pid of roster) {
      need(typeof pid === 'string' && Object.hasOwn(players, pid) && !assigned.has(pid), `clubs.${id}.rosterIds`);
      assigned.add(pid as string);
      need((players[pid as string] as Obj).clubId === id, `clubs.${id}.rosterIds`);
    }
    const starters = list(c.starters, `clubs.${id}.starters`).map((x) => obj(x, `clubs.${id}.starters`));
    need(starters.length === 4 && new Set(starters.map((x) => x.playerId)).size === 4, `clubs.${id}.starters`);
    for (const x of starters) {
      need(roster.includes(x.playerId), `clubs.${id}.starters`);
      oneOf(x.characterId, CHARACTER_IDS, `clubs.${id}.starters`);
      oneOf(x.role, ROLES, `clubs.${id}.starters`);
    }
  }
  for (const [id, v] of Object.entries(players)) {
    need(((v as Obj).clubId === null) === !assigned.has(id), `players.${id}.clubId`);
  }
  need(typeof s.userClubId === 'string' && Object.hasOwn(clubs, s.userClubId), 'userClubId');
  const userIds = Object.values(clubs).filter((c) => (c as Obj).isUser).map((c) => (c as Obj).id);
  need(userIds.length === 1 && userIds[0] === s.userClubId, 'userClubId');
  const club = (v: unknown): boolean => typeof v === 'string' && Object.hasOwn(clubs, v);

  checkPatch(s.activePatch, 'activePatch');
  need(list(s.patchHistory, 'patchHistory').length > 0, 'patchHistory');
  for (const e of [...(s.patchHistory as unknown[]), ...(s.nextSeasonPatchPreview === null ? [] : [s.nextSeasonPatchPreview])]) {
    const o = obj(e, 'patchHistory');
    nums(o, ['season'], 'patchHistory');
    strs(o, ['metaTag'], 'patchHistory');
    checkPatch(o.patch, 'patchHistory');
    list(o.dominantStyles, 'patchHistory').forEach((p) => oneOf(p, PRESETS, 'patchHistory'));
  }
  for (const v of list(s.fixtures, 'fixtures')) {
    const f = obj(v, 'fixtures');
    strs(f, ['id', 'stageLabel'], 'fixtures');
    nums(f, ['season', 'round', 'seed'], 'fixtures');
    oneOf(f.competition, ['league_div1', 'league_div2', 'playoff'], 'fixtures');
    need(club(f.homeClubId) && club(f.awayClubId), 'fixtures.club');
    checkResult(f.result, 'fixtures.result');
  }
  need(['league_div1', 'league_div2'].every((c) => (s.fixtures as Obj[]).filter((f) => f.competition === c).length === 30), 'fixtures');
  for (const key of ['masters', 'worlds'] as const) {
    if (s[key] === null) {
      need(s.phase !== (key === 'masters' ? 'masters_cup' : 'worlds'), key);
      continue;
    }
    const b = obj(s[key], key);
    strs(b, ['title'], key);
    nums(b, ['season'], key);
    need(b.competition === key && typeof b.completed === 'boolean', key);
    need(b.championClubId === null || club(b.championClubId), key);
    need(list(b.matches, key).length === (key === 'masters' ? 3 : 7), key);
    for (const v of b.matches as unknown[]) {
      const m = obj(v, key);
      strs(m, ['id', 'label'], key);
      nums(m, ['seed'], key);
      oneOf(m.stage, ['qf', 'sf', 'final'], key);
      need([m.homeClubId, m.awayClubId].every((id) => id === null || club(id)), key);
      checkResult(m.result, key);
    }
  }
  need(s.phase !== 'playoff' || (s.fixtures as Obj[]).some((f) => f.competition === 'playoff' && !f.result), 'playoff');

  checkItems(s, 'scoutPool', ['id', 'tagHint'], ['askingFee', 'scoutCost', 'estimatedOvrMin', 'estimatedOvrMax']);
  for (const v of s.scoutPool as Obj[]) {
    checkPro(v.player, 'scoutPool.player');
    oneOf(v.favoriteCharacterId, CHARACTER_IDS, 'scoutPool.favorite');
  }
  const coach = [['id', 'name', 'title', 'specialty', 'description'], ['rating', 'salary', 'hireFee']];
  checkItems(s, 'availableCoaches', coach[0], coach[1]);
  checkItems(s, 'hiredCoaches', coach[0], coach[1]);
  const facilities = obj(s.facilities, 'facilities');
  for (const id of ['gaming_house', 'training_rig', 'analytics_lab', 'youth_academy']) {
    const f = obj(facilities[id], `facilities.${id}`);
    nums(f, ['level', 'maxLevel', 'upkeepPerSeason'], `facilities.${id}`);
    need(Number.isInteger(f.level) && (f.level as number) >= 1 && (f.level as number) <= 5, `facilities.${id}.level`);
    need(f.nextUpgradeCost === null || Number.isFinite(f.nextUpgradeCost), `facilities.${id}.cost`);
  }
  const sponsorNums = ['perRoundIncome', 'winBonus', 'titleBonus', 'minDivision', 'minReputation', 'remainingSeasons'];
  strs(obj(s.activeSponsor, 'activeSponsor'), ['id', 'name', 'tagline'], 'activeSponsor');
  nums(s.activeSponsor as Obj, sponsorNums, 'activeSponsor');
  checkItems(s, 'sponsorOffers', ['id', 'name', 'tagline'], sponsorNums);
  checkItems(s, 'incomingOffers', ['id', 'playerId', 'playerHandle', 'fromClubId', 'fromClubName', 'message'], ['season', 'round', 'fee', 'expiresRound']);
  need((s.incomingOffers as Obj[]).every((o) => club(o.fromClubId)), 'incomingOffers');
  checkItems(s, 'ledger', ['category', 'label'], ['id', 'season', 'round', 'amount', 'balanceAfter']);
  checkItems(s, 'news', ['kind', 'text'], ['id', 'season', 'round']);
  checkItems(s, 'seasonHistory', ['div1ChampionName', 'div2ChampionName', 'seasonMvpHandle', 'topScorerHandle'], ['season', 'userDivision', 'userFinalRank', 'userPrizeTotal', 'topScorerGoals']);
  checkItems(s, 'hallOfFame', ['playerId', 'name', 'handle', 'lastClubName'], ['retiredSeason', 'finalAge', 'peakOvr', 'peakMastery', 'titlesWon']);
  for (const h of s.hallOfFame as Obj[]) nums(obj(h.careerStats, 'hallOfFame.careerStats'), STAT_KEYS, 'hallOfFame.careerStats');
  if (s.recordTransfer !== null) nums(obj(s.recordTransfer, 'recordTransfer'), ['season', 'fee'], 'recordTransfer');
  if (s.offseasonSummary !== null) obj(s.offseasonSummary, 'offseasonSummary');
  list(s.offseasonRetirements, 'offseasonRetirements').forEach((r) => obj(r, 'offseasonRetirements'));
  need(
    list(s.expiringPlayerIds, 'expiringPlayerIds').every((id) => typeof id === 'string' && (players[id] as Obj | undefined)?.clubId === s.userClubId),
    'expiringPlayerIds',
  );
  need(s.pendingMatch === null || isObj(s.pendingMatch), 'pendingMatch');
  return raw as CareerState;
}

function oneOfSlots(v: unknown): boolean {
  return v === 0 || v === 1 || v === 2 || v === 3;
}

/** Parse untrusted JSON into a playable state, or explain why it was rejected. */
export function parseSave(json: string): { state: CareerState } | { error: string } {
  try {
    const state = check(JSON.parse(json));
    // Derived data is rebuilt, never trusted.
    state.standings = computeStandings(state);
    refreshPendingMatch(state);
    if (state.phase === 'regular_season') need(state.pendingMatch, 'pendingMatch');
    return { state };
  } catch (e) {
    if (e instanceof SaveError) {
      return { error: e.message === 'saveVersion' ? '対応していないバージョンのセーブデータです。' : `セーブデータが破損しています（${e.message}）。` };
    }
    return { error: 'セーブデータを読み込めませんでした。JSON形式が不正です。' };
  }
}
