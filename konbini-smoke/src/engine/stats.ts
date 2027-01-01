import { DISGUISE_BY_ID, SYNERGIES } from '../shared/catalog';
import type { DisguiseLoadout, LoadoutStats, StatModifiers, SynergyDef } from '../shared/types';

export function clamp(value: number, min = 0, max = 1) {
  return Number.isNaN(value) ? min : Math.max(min, Math.min(max, value));
}

export function computeStats({ head, body, prop }: DisguiseLoadout): LoadoutStats {
  let best: SynergyDef | undefined;
  for (const synergy of SYNERGIES) {
    // Catalog order wins ties.
    if (synergy.headIds.includes(head) && synergy.bodyIds.includes(body) &&
        synergy.propIds.includes(prop) && (!best || synergy.scoreMultiplier > best.scoreMultiplier)) {
      best = synergy;
    }
  }
  const sum = (key: keyof StatModifiers) =>
    DISGUISE_BY_ID[head].stats[key] + DISGUISE_BY_ID[body].stats[key] +
    DISGUISE_BY_ID[prop].stats[key] + (best?.bonusStats[key] ?? 0);
  return {
    dandyPower: sum('dandyPower'),
    stability: sum('stability'),
    sweatResist: sum('sweatResist'),
    stealth: sum('stealth'),
    scoreMultiplier: best?.scoreMultiplier ?? 1,
    gadgetCharges: (DISGUISE_BY_ID[prop].gadgetCharges ?? 2) + (best?.extraGadgetCharges ?? 0),
    activeSynergyId: best?.id ?? null,
  };
}

// Keep the actual equipment totals for the prep screen. Physics uses bounded ratios.
export function tuning(stats: LoadoutStats, intensity: number, prop?: DisguiseLoadout['prop']) {
  const difficulty = clamp((intensity - 0.35) / 0.53, 0, 1.35);
  const stability = clamp(stats.stability / 100);
  const voice = clamp(stats.dandyPower / 100);
  return {
    difficulty,
    stability,
    voice,
    sweatRate: 1 - 0.55 * clamp(stats.sweatResist / 100),
    suspicionRate: 1 - 0.55 * clamp(stats.stealth / 100),
    balanceWidth: 0.48 - 0.2 * difficulty + 0.14 * (stability - 0.3),
    voiceWidth: 0.18 - 0.06 * difficulty + 0.045 * (voice - 0.78) + (prop === 'voice-lozenge' ? 0.035 : 0),
    gazeWidth: 0.3 - 0.12 * difficulty,
  };
}
