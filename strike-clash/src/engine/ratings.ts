import { CHARACTERS, DEFAULT_PATCH } from '../shared/characters';
import { computeBaseOvr } from '../shared/presets';
import type {
  BalancePatch,
  CharacterId,
  CharacterPatchOverride,
  EffectiveProfile,
  MatchRules,
  ProPlayer,
} from '../shared/types';
import { clamp, round1 } from './math';

/** Small, bounded OVR shift so the lab reflects how a patch moves a character's strength. */
function patchOvrShift(o: CharacterPatchOverride | undefined): number {
  if (!o) return 0;
  const sum =
    ((o.moveSpeedMult ?? 1) - 1) * 14 +
    ((o.attackPowerMult ?? 1) - 1) * 9 +
    ((o.durabilityMult ?? 1) - 1) * 9 +
    ((o.ballControlMult ?? 1) - 1) * 9 +
    ((o.evasionMult ?? 1) - 1) * 6 +
    (1 - (o.skillCooldownMult ?? 1)) * 8;
  return clamp(sum, -4, 4);
}

/**
 * Human attributes and character mastery are independent inputs: mastery decides how much of
 * the human's skill actually reaches the character (and adds character-specific know-how).
 */
export function evaluatePlayerForCharacter(
  player: ProPlayer,
  characterId: CharacterId,
  patch: BalancePatch = DEFAULT_PATCH,
): EffectiveProfile {
  const mastery = clamp(player.mastery[characterId] ?? 0, 0, 100);
  const M = mastery / 100;
  const eff = (v: number, a: number, b: number, c: number, p: number): number =>
    clamp(v * (a + b * M) + c * Math.pow(M, p), 10, 115);

  const effectiveReaction = eff(player.reaction, 0.72, 0.32, 26, 1.8);
  const effectiveMechanics = eff(player.mechanics, 0.68, 0.34, 32, 1.7);
  const effectiveDecision = eff(player.decision, 0.76, 0.26, 22, 1.8);
  const effectiveTactics = eff(player.tactics, 0.82, 0.2, 14, 1.6);
  const effectiveTeamwork = eff(player.teamwork, 0.86, 0.16, 8, 1.5);
  const effectiveMental = eff(player.mental, 0.88, 0.14, 8, 1.4);

  const baseOvr = computeBaseOvr(player);
  const effectiveOvr = round1(
    (effectiveReaction +
      effectiveMechanics +
      effectiveDecision +
      effectiveTactics +
      effectiveTeamwork +
      effectiveMental) /
      6 +
      patchOvrShift(patch.overrides[characterId]),
  );

  return {
    baseOvr,
    characterMastery: mastery,
    effectiveOvr,
    effectiveReaction,
    effectiveMechanics,
    effectiveDecision,
    effectiveTactics,
    effectiveTeamwork,
    effectiveMental,
    pilotEfficiency: 0.8 + 0.26 * M + 0.08 * (effectiveMechanics / 100),
    skillEfficiency: 0.65 + 0.57 * Math.pow(M, 1.25),
    reactionIntervalTicks: Math.round(clamp(16 - (effectiveReaction / 115) * 12, 3, 18)),
    specialistBonus: round1(effectiveOvr - baseOvr),
  };
}

/** In-match numbers obtained from chassis x patch x rules x pilot. */
export interface DerivedStats {
  maxHp: number;
  radius: number;
  moveSpeed: number;
  damage: number;
  knockback: number;
  /** 0..~1.2 */
  ballControl: number;
  /** 0..~1.2 */
  evasion: number;
  skillCooldownSec: number;
  skillPower: number;
  skillRadius: number;
  skillDuration: number;
}

export function deriveStats(
  characterId: CharacterId,
  profile: EffectiveProfile,
  rules: MatchRules,
  patch: BalancePatch,
): DerivedStats {
  const c = CHARACTERS[characterId];
  const o = patch.overrides[characterId] ?? {};
  const pilot = profile.pilotEfficiency;
  // Skill efficiency is felt in cooldown, potency, size and duration at once, so each is softened.
  const skill = 0.66 + 0.34 * profile.skillEfficiency;
  return {
    maxHp: Math.max(1, Math.round((98 + c.durability * 0.86) * (o.durabilityMult ?? 1) * rules.hpScale)),
    radius: 18 + c.durability * 0.06,
    moveSpeed: (128 + c.moveSpeed * 1.4) * (o.moveSpeedMult ?? 1) * (0.9 + 0.1 * pilot),
    damage: (14.5 + c.attackPower * 0.105) * (o.attackPowerMult ?? 1) * (0.6 + 0.4 * pilot),
    knockback: c.knockbackBase * (0.7 + 0.3 * pilot) * rules.knockbackScale,
    ballControl: (c.ballControl / 100) * (o.ballControlMult ?? 1) * (0.7 + 0.3 * pilot),
    evasion: (c.evasion / 100) * (o.evasionMult ?? 1) * (0.7 + 0.3 * pilot),
    skillCooldownSec:
      (c.skill.cooldownSec * rules.skillCooldownScale * (o.skillCooldownMult ?? 1)) /
      (0.55 + 0.45 * skill),
    skillPower: skill,
    skillRadius: 0.78 + 0.22 * skill,
    skillDuration: 0.75 + 0.25 * skill,
  };
}
