import type { CareerPlayer, CareerState, Club, ClubLineupSlot } from '../../shared/careerTypes';
import { CHARACTERS, CHARACTER_IDS } from '../../shared/characters';
import { DEFAULT_RULES, TACTICAL_PRESETS } from '../../shared/presets';
import type {
  CharacterId, MatchConfig, ProPlayer, TacticalPresetId, TacticalRole, TeamSetup, TeamTactics,
} from '../../shared/types';
import { clamp, round1 } from '../math';
import { evaluatePlayerForCharacter } from '../ratings';
import { bestCharacter, hashSeed, rngFor, rosterOf } from './util';

export const FATIGUE_THRESHOLD = 70;

/** Tired players react and execute worse on match day; permanent attributes stay untouched. */
export function matchDayPlayer(cp: CareerPlayer): ProPlayer {
  const player = structuredClone(cp.player);
  if (cp.fatigue >= FATIGUE_THRESHOLD) {
    const drop = Math.min(10, (cp.fatigue - 65) * 0.28);
    for (const k of ['reaction', 'mechanics', 'mental'] as const) player[k] = Math.max(1, round1(player[k] - drop));
  }
  return player;
}

function teamSetup(state: CareerState, club: Club): TeamSetup {
  return {
    name: club.name,
    shortName: club.shortName,
    primaryColor: club.primaryColor,
    accentColor: club.accentColor,
    lineup: club.starters.map((s) => ({
      player: matchDayPlayer(state.players[s.playerId]), characterId: s.characterId, role: s.role,
    })),
    tactics: { ...club.tactics },
  };
}

export function buildMatchConfig(state: CareerState, homeId: string, awayId: string, seed: number): MatchConfig {
  return {
    seed,
    rules: { ...DEFAULT_RULES },
    teamA: teamSetup(state, state.clubs[homeId]),
    teamB: teamSetup(state, state.clubs[awayId]),
    patch: structuredClone(state.activePatch),
  };
}

// ---------------------------------------------------------------- CPU selection

interface Option {
  cp: CareerPlayer;
  characterId: CharacterId;
  value: number;
}

function optionsFor(state: CareerState, cp: CareerPlayer): Option[] {
  const tired = Math.max(0, cp.fatigue - 58) * 0.45;
  return CHARACTER_IDS.map((characterId) => ({
    cp,
    characterId,
    value: evaluatePlayerForCharacter(cp.player, characterId, state.activePatch).effectiveOvr - tired,
  }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 3);
}

/**
 * Best four players and characters: raw strength, minus stacking penalties, plus a proper back line.
 * `mustPlay` names a squad member who starts no matter what.
 */
export function pickBestLineup(state: CareerState, club: Club, mustPlay?: string): ClubLineupSlot[] {
  const pool = rosterOf(state, club)
    .map((cp) => optionsFor(state, cp).map((o) => (cp.id === mustPlay ? { ...o, value: o.value + 200 } : o)))
    .sort((a, b) => b[0].value - a[0].value)
    .slice(0, 7);
  let best: Option[] = [];
  let bestScore = -Infinity;
  const chosen: Option[] = [];
  const visit = (from: number, sum: number): void => {
    if (chosen.length === 4) {
      const chars = new Set(chosen.map((o) => o.characterId));
      const score =
        sum - (4 - chars.size) * 7 + (chars.has('terra') ? 3 : 0) + (chars.has('pulse') || chars.has('volt') ? 2 : 0) +
        (chars.has('kaze') || chars.has('nyx') ? 2 : 0);
      if (score > bestScore) {
        bestScore = score;
        best = [...chosen];
      }
      return;
    }
    for (let i = from; i <= pool.length - (4 - chosen.length); i++) {
      for (const o of pool[i]) {
        chosen.push(o);
        visit(i + 1, sum + o.value);
        chosen.pop();
      }
    }
  };
  visit(0, 0);

  const roles: TacticalRole[] = best.map((o) => CHARACTERS[o.characterId].roleHint);
  if (!roles.includes('sweeper')) {
    // Somebody has to stay home: the sturdiest chassis drops back.
    let deep = 0;
    best.forEach((o, i) => {
      if (CHARACTERS[o.characterId].durability > CHARACTERS[best[deep].characterId].durability) deep = i;
    });
    roles[deep] = 'sweeper';
  }
  const order: Record<TacticalRole, number> = { striker: 0, playmaker: 1, enforcer: 2, auto: 3, sweeper: 4 };
  return best
    .map((o, i) => ({ playerId: o.cp.id, characterId: o.characterId, role: roles[i] }))
    .sort((a, b) => order[a.role] - order[b.role]);
}

/** Every club has a house style, but bends towards its line-up and the current meta. */
export function adaptCpuTactics(state: CareerState, club: Club): void {
  const rng = rngFor(state, 'tactics', club.id);
  const chars = club.starters.map((s) => s.characterId);
  const count = (...ids: CharacterId[]): number => chars.filter((c) => ids.includes(c)).length;
  const meta = state.patchHistory.at(-1)?.dominantStyles ?? [];
  const presets = Object.keys(TACTICAL_PRESETS) as TacticalPresetId[];
  const house = presets[hashSeed(state.seed, club.id, 'style') % presets.length];
  const slots = club.starters.map((s) => state.players[s.playerId].player);
  const teamwork = slots.reduce((a, p) => a + p.teamwork, 0) / slots.length;
  const score: Record<TacticalPresetId, number> = {
    balanced: 1,
    high_press: count('nyx', 'volt', 'garo') * 0.6,
    counter_strike: count('terra') * 0.7 + count('kaze', 'nyx') * 0.5,
    brawl_rush: count('garo', 'volt') * 0.7 - 0.3,
    tiki_taka: count('pulse') * 0.9 + (teamwork > 72 ? 0.6 : 0),
    protect_ace: count('terra', 'pulse') * 0.5 + (slots.some((p) => p.trait === 'lone_wolf' || p.trait === 'clutch') ? 0.3 : 0),
  };
  for (const p of presets) score[p] += (p === house ? 1.3 : 0) + (meta.includes(p) ? 0.9 : 0) + rng.range(0, 0.5);
  const preset = presets.reduce((a, b) => (score[b] > score[a] ? b : a));
  const base = TACTICAL_PRESETS[preset].tactics;
  const jitter = (v: number): number => Math.round(clamp(v + rng.range(-6, 6), 0, 100));
  const tactics: TeamTactics = {
    preset,
    pressHeight: jitter(base.pressHeight),
    combatAggression: jitter(base.combatAggression),
    passTendency: jitter(base.passTendency),
    peelPriority: jitter(base.peelPriority),
    skillDiscipline: jitter(base.skillDiscipline),
    aceSlotIndex: null,
  };
  club.tactics = tactics;
  assignCpuAce(state, club);
}

function assignCpuAce(state: CareerState, club: Club): void {
  if (club.tactics.preset !== 'protect_ace') {
    club.tactics.aceSlotIndex = null;
    return;
  }
  const eff = club.starters.map(
    (s) =>
      evaluatePlayerForCharacter(state.players[s.playerId].player, s.characterId, state.activePatch).effectiveOvr -
      (s.role === 'sweeper' ? 12 : 0),
  );
  club.tactics.aceSlotIndex = eff.indexOf(Math.max(...eff));
}

export function refreshCpuLineup(state: CareerState, club: Club): void {
  if (club.isUser) return;
  club.starters = pickBestLineup(state, club);
  // Squad rotation: every third league round one of the substitutes gets a start (never in knockout football).
  const turn = state.round + (hashSeed(club.id, 'rota') % 3);
  if (state.phase === 'regular_season' && turn % 3 === 0) {
    const regulars = new Set(club.starters.map((s) => s.playerId));
    const bench = club.rosterIds.filter((id) => !regulars.has(id));
    if (bench.length > 0) club.starters = pickBestLineup(state, club, bench[(turn / 3) % bench.length]);
  }
  assignCpuAce(state, club);
}

// ---------------------------------------------------------------- user line-up

export function defaultSlot(state: CareerState, cp: CareerPlayer): ClubLineupSlot {
  const characterId = bestCharacter(state, cp);
  return { playerId: cp.id, characterId, role: CHARACTERS[characterId].roleHint };
}

/** Fill any hole left in the user's line-up with the strongest available substitute. */
export function repairUserLineup(state: CareerState, club: Club): void {
  const roster = new Set(club.rosterIds);
  const used = new Set(club.starters.filter((s) => roster.has(s.playerId)).map((s) => s.playerId));
  const bench = rosterOf(state, club)
    .filter((cp) => !used.has(cp.id))
    .map((cp) => ({ cp, o: optionsFor(state, cp)[0].value }))
    .sort((a, b) => b.o - a.o)
    .map((x) => x.cp);
  club.starters = club.starters.flatMap((s) => {
    if (roster.has(s.playerId)) return [s];
    const sub = bench.shift();
    return sub ? [defaultSlot(state, sub)] : [];
  });
  while (club.starters.length < 4 && bench.length > 0) club.starters.push(defaultSlot(state, bench.shift()!));
}
