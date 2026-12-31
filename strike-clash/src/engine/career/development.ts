import type { CareerPlayer, CareerState, Club, TrainingAssignment } from '../../shared/careerTypes';
import { computeBaseOvr } from '../../shared/presets';
import type { GrowthCurve, ProPlayer } from '../../shared/types';
import { clamp } from '../math';
import type { Rng } from '../rng';
import { coachBoost } from './economy';
import { ATTR_KEYS } from './playerGen';
import { clampInt, rngFor, rosterOf, stochasticRound } from './util';

type AttrKey = (typeof ATTR_KEYS)[number];

const PHYSICAL: readonly AttrKey[] = ['reaction', 'mechanics'];

/** Growth speed by age for each development curve. */
const CURVE: Record<GrowthCurve, ReadonlyArray<readonly [maxAge: number, factor: number]>> = {
  early: [[20, 1.35], [23, 1.0], [26, 0.5], [28, 0.2], [99, 0.05]],
  standard: [[19, 1.1], [23, 1.0], [26, 0.7], [28, 0.35], [99, 0.1]],
  late: [[20, 0.75], [24, 1.0], [28, 1.0], [31, 0.5], [99, 0.12]],
  prodigy: [[19, 1.5], [22, 1.25], [25, 0.7], [28, 0.3], [99, 0.08]],
};

export function growthFactor(player: ProPlayer): number {
  const age = CURVE[player.growthCurve].find(([max]) => player.age <= max)![1];
  const room = clamp((player.potential - computeBaseOvr(player)) / 14, 0, 1.6);
  return age * room;
}

/** Spend `ovr` points of overall growth across attributes according to weights. */
export function growAttributes(
  rng: Rng, player: ProPlayer, ovr: number, weights: Partial<Record<AttrKey, number>>,
): void {
  const total = ATTR_KEYS.reduce((a, k) => a + (weights[k] ?? 0), 0);
  for (const k of ATTR_KEYS) {
    let share = (ovr * ATTR_KEYS.length * (weights[k] ?? 0)) / total;
    if (PHYSICAL.includes(k) && player.age >= 29) share = 0;
    // The last few points towards 99 are the hardest.
    share *= clamp((102 - player[k]) / 14, 0.1, 1);
    player[k] = clampInt(player[k] + stochasticRound(rng, share), 1, 99);
  }
}

const FOCUS_WEIGHTS: Record<TrainingAssignment['focus'], { power: number; weights: Partial<Record<AttrKey, number>> }> = {
  balanced: { power: 1, weights: { reaction: 1, mechanics: 1, decision: 1, tactics: 1, teamwork: 1, mental: 1 } },
  mechanics: { power: 1.1, weights: { reaction: 4, mechanics: 4, decision: 0.5, mental: 0.5 } },
  tactics: { power: 1.1, weights: { decision: 3, tactics: 3, teamwork: 2.5, mental: 0.5 } },
  mental: { power: 1.1, weights: { mental: 5, teamwork: 2, decision: 1.5 } },
  character: { power: 0.3, weights: { reaction: 1, mechanics: 2, decision: 1 } },
  rest: { power: 0, weights: { mental: 1 } },
};

/** Per-round mastery gain: about +4 for a novice, +2 around 60, tapering to almost nothing at the summit. */
export function masteryGain(player: ProPlayer, current: number): number {
  const age = player.age <= 20 ? 1.12 : player.age <= 26 ? 1 : 0.9;
  const trait = player.trait === 'specialist' ? 1.15 : 1;
  return Math.max(0.2, 4.9 * (1 - current / 107)) * age * trait;
}

function trainPlayer(state: CareerState, cp: CareerPlayer, club: Club, intensity: number): void {
  const rng = rngFor(state, 'train', state.phase, state.round, stageSalt(state), cp.id);
  const { focus, targetCharacterId } = cp.training;
  if (focus === 'rest') return;

  let attrBoost = 0.6; // CPU clubs train themselves, modestly.
  let masteryBoost = 0.85;
  if (club.isUser) {
    const rig = (state.facilities.training_rig.level - 1) * 0.1;
    const lab = (state.facilities.analytics_lab.level - 1) * 0.1;
    const mech = coachBoost(state, 'mechanics');
    const tac = coachBoost(state, 'tactics');
    const men = coachBoost(state, 'mental');
    attrBoost =
      1 +
      { balanced: (rig + lab) / 2 + (mech + tac + men) / 4, mechanics: rig + mech, tactics: lab + tac, mental: lab / 2 + men, character: rig, rest: 0 }[focus];
    masteryBoost = 1 + lab + coachBoost(state, 'mastery');
  }
  const { power, weights } = FOCUS_WEIGHTS[focus];
  growAttributes(rng, cp.player, 0.2 * growthFactor(cp.player) * power * attrBoost * intensity, weights);

  if (focus === 'character') {
    const m = cp.player.mastery[targetCharacterId];
    let gain = stochasticRound(rng, masteryGain(cp.player, m) * masteryBoost * intensity);
    // A full week of dedicated drills always shows below expert level.
    if (club.isUser && intensity >= 1 && m < 75) gain = Math.max(gain, m < 60 ? 2 : 1);
    cp.player.mastery[targetCharacterId] = clampInt(m + gain, 0, 100);
  }
}

/** Distinguishes several cup stages played within the same calendar round. */
function stageSalt(state: CareerState): number {
  const done = (b: CareerState['masters']): number => b?.matches.filter((m) => m.result).length ?? 0;
  return done(state.masters) * 16 + done(state.worlds);
}

/** CPU staff decide week by week whether a player drills a character or the fundamentals. */
function planCpuTraining(state: CareerState, cp: CareerPlayer, club: Club): void {
  const slot = club.starters.find((s) => s.playerId === cp.id);
  const target = slot?.characterId ?? cp.favoriteCharacterId;
  const drill = cp.player.mastery[target] < 86 && (state.round + cp.id.length) % 2 === 0;
  cp.training = { focus: cp.fatigue >= 85 ? 'rest' : drill ? 'character' : 'balanced', targetCharacterId: target };
}

/**
 * One week of world time for everybody. `played` maps player id to the character used in the
 * matches that were just decided; everyone else rested.
 */
export function tickPlayers(state: CareerState, played: ReadonlyMap<string, string>, intensity: number): void {
  const house = state.facilities.gaming_house.level - 1;
  const mentalCare = coachBoost(state, 'mental') * 4;
  for (const club of Object.values(state.clubs)) {
    for (const cp of rosterOf(state, club)) {
      if (!club.isUser) planCpuTraining(state, cp, club);
      trainPlayer(state, cp, club, intensity);

      const character = played.get(cp.id) as keyof ProPlayer['mastery'] | undefined;
      if (character) {
        // Official matches are practice too.
        const rng = rngFor(state, 'matchxp', state.phase, state.round, stageSalt(state), cp.id);
        const m = cp.player.mastery[character];
        cp.player.mastery[character] = clampInt(m + stochasticRound(rng, 0.45 * (1 - m / 104)), 0, 100);
      }

      const easier = club.isUser ? house * 2 : 2;
      const resting = cp.training.focus === 'rest';
      let delta = character ? 15 - easier : resting ? -(42 + easier) : -(28 + easier);
      if (character && resting) delta -= 42;
      if (club.isUser) delta -= mentalCare;
      cp.fatigue = clampInt(cp.fatigue + delta, 0, 100);
    }
  }
  for (const cp of Object.values(state.players)) if (cp.clubId === null) cp.fatigue = 0;
}

/** Off-season birthday: youth fill out, veterans slow down but keep learning the game. */
export function agePlayer(state: CareerState, cp: CareerPlayer): void {
  const p = cp.player;
  const rng = rngFor(state, 'age', cp.id);
  p.age += 1;
  if (p.age <= 22) {
    const user = cp.clubId === state.userClubId;
    const academy = user ? 1 + (state.facilities.youth_academy.level - 1) * 0.1 : 1;
    growAttributes(rng, p, 1.3 * growthFactor(p) * academy, FOCUS_WEIGHTS.balanced.weights);
  } else if (p.age >= 29) {
    const slow = p.growthCurve === 'late' ? 0.55 : p.growthCurve === 'early' ? 1.25 : 1;
    const decay = (0.8 + (p.age - 29) * 0.4) * slow;
    for (const k of PHYSICAL) p[k] = clampInt(p[k] - stochasticRound(rng, decay * rng.range(0.7, 1.4)), 20, 99);
    if (p.age <= 35) {
      for (const k of ['decision', 'tactics', 'mental'] as const) {
        p[k] = clampInt(p[k] + stochasticRound(rng, rng.range(0, 0.9)), 1, 97);
      }
    }
  } else {
    growAttributes(rng, p, 0.3 * growthFactor(p), FOCUS_WEIGHTS.balanced.weights);
  }
  p.potential = Math.max(p.potential, Math.ceil(computeBaseOvr(p)));
  p.bio = p.bio.replace(/とする\d+歳。/, `とする${p.age}歳。`);
  cp.fatigue = 0;
}
