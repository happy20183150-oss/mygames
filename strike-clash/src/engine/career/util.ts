import { CHARACTER_IDS } from '../../shared/characters';
import type {
  CareerPlayer, CareerPlayerStats, CareerState, Club, LedgerCategory, NewsKind,
} from '../../shared/careerTypes';
import type { CharacterId } from '../../shared/types';
import { clamp } from '../math';
import { evaluatePlayerForCharacter } from '../ratings';
import { Rng } from '../rng';

export const LEDGER_CAP = 100;
export const NEWS_CAP = 80;
export const TOTAL_ROUNDS = 10;
export const MASTERS_AFTER_ROUND = 5;
export const MIN_ROSTER = 4;
export const MAX_ROSTER = 10;
export const MAX_COACHES = 3;
/** Below this balance the club may not spend on players, staff or buildings. */
export const TRANSFER_FREEZE_CASH = -300;

/** FNV-1a over any mix of keys, so every random decision is a pure function of the save data. */
export function hashSeed(...parts: Array<string | number>): number {
  let h = 0x811c9dc5;
  for (const ch of parts.join('|')) {
    h ^= ch.codePointAt(0)!;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d) >>> 0;
  return (h ^ (h >>> 13)) >>> 0;
}

export function rngFor(state: Pick<CareerState, 'seed' | 'season'>, ...parts: Array<string | number>): Rng {
  return new Rng(hashSeed(state.seed, state.season, ...parts));
}

/** Positive match seed (never 0, never collides in practice). */
export function matchSeed(state: Pick<CareerState, 'seed' | 'season'>, fixtureId: string): number {
  return (hashSeed(state.seed, state.season, 'match', fixtureId) % 2_000_000_000) + 1;
}

/** Integer in [min, max]. */
export function int(rng: Rng, min: number, max: number): number {
  return min + Math.floor(rng.next() * (max - min + 1));
}

/** Rounds up or down at random so that small fractional gains add up while attributes stay integers. */
export function stochasticRound(rng: Rng, v: number): number {
  const base = Math.floor(v);
  return base + (rng.next() < v - base ? 1 : 0);
}

export function shuffle<T>(rng: Rng, items: readonly T[]): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export const clampInt = (v: number, lo: number, hi: number): number => Math.round(clamp(v, lo, hi));

export function emptyStats(): CareerPlayerStats {
  return {
    matches: 0, wins: 0, goals: 0, assists: 0, volleyGoals: 0, volleyShots: 0, aerialWins: 0,
    flyPassesCompleted: 0, steals: 0, saves: 0, knockdowns: 0, mvpCount: 0, totalMvpScore: 0,
  };
}

export function userClub(state: CareerState): Club {
  return state.clubs[state.userClubId];
}

export function rosterOf(state: CareerState, club: Club): CareerPlayer[] {
  return club.rosterIds.map((id) => state.players[id]);
}

export function bestCharacter(state: Pick<CareerState, 'activePatch'>, cp: CareerPlayer): CharacterId {
  let best: CharacterId = cp.favoriteCharacterId;
  let top = -1;
  for (const c of CHARACTER_IDS) {
    const v = evaluatePlayerForCharacter(cp.player, c, state.activePatch).effectiveOvr;
    if (v > top) {
      top = v;
      best = c;
    }
  }
  return best;
}

export function bestEffectiveOvr(state: Pick<CareerState, 'activePatch'>, cp: CareerPlayer): number {
  return Math.max(...CHARACTER_IDS.map((c) => evaluatePlayerForCharacter(cp.player, c, state.activePatch).effectiveOvr));
}

/** Off-season dealings are stamped after the final round so they never count towards the finished season. */
export function recordRound(state: CareerState): number {
  return state.phase === 'offseason' ? state.totalRounds + 1 : state.round;
}

export function addNews(state: CareerState, kind: NewsKind, text: string): void {
  const id = (state.news.at(-1)?.id ?? 0) + 1;
  state.news.push({ id, season: state.season, round: recordRound(state), kind, text });
  if (state.news.length > NEWS_CAP) state.news.splice(0, state.news.length - NEWS_CAP);
}

/** The only way user money moves: cash and ledger can therefore never disagree. */
export function postLedger(state: CareerState, category: LedgerCategory, label: string, amount: number): void {
  const value = Math.round(amount);
  if (value === 0) return;
  const club = userClub(state);
  club.cash += value;
  const id = (state.ledger.at(-1)?.id ?? 0) + 1;
  state.ledger.push({
    id, season: state.season, round: recordRound(state), category, label, amount: value, balanceAfter: club.cash,
  });
  if (state.ledger.length > LEDGER_CAP) state.ledger.splice(0, state.ledger.length - LEDGER_CAP);
}

export function shiftReputation(club: Club, delta: number): void {
  club.reputation = clampInt(club.reputation + delta, 5, 99);
}

export const yen = (v: number): string => `¥${Math.round(v).toLocaleString('en-US')}万`;
