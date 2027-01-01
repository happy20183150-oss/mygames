import { describe, expect, it } from 'vitest';
import {
  ALL_DISGUISE_ITEMS, BODY_IDS, DEFAULT_LOADOUT, DISGUISE_BY_ID, HEAD_IDS, PROP_IDS, SYNERGIES,
} from '../../src/shared/catalog';
import type { DisguiseLoadout } from '../../src/shared/types';
import { computeStats, tuning } from '../../src/engine/stats';
import { freshEngine } from './play';

describe('disguise stats', () => {
  it('sums all 15 items correctly across all 125 outfits', () => {
    expect(ALL_DISGUISE_ITEMS).toHaveLength(15);
    for (const head of HEAD_IDS) for (const body of BODY_IDS) for (const prop of PROP_IDS) {
      const stats = computeStats({ head, body, prop });
      const synergy = SYNERGIES.find(s => s.id === stats.activeSynergyId);
      for (const key of ['stability', 'dandyPower', 'stealth', 'sweatResist'] as const) {
        const base = [head, body, prop].reduce((sum, id) => sum + DISGUISE_BY_ID[id].stats[key], 0);
        expect(stats[key]).toBe(base + (synergy?.bonusStats[key] ?? 0));
      }
      expect(stats.gadgetCharges).toBe((DISGUISE_BY_ID[prop].gadgetCharges ?? 2) + (synergy?.extraGadgetCharges ?? 0));
      expect(stats.scoreMultiplier).toBe(synergy?.scoreMultiplier ?? 1);
    }
  });

  it.each(SYNERGIES)('applies $id', s => {
    const stats = computeStats({ head: s.headIds[0], body: s.bodyIds[0], prop: s.propIds[0] });
    expect(stats.activeSynergyId).toBe(s.id);
    expect(stats.scoreMultiplier).toBe(s.scoreMultiplier);
  });

  it('resolves overlapping synergies without adding both bonuses', () => {
    expect(computeStats({ head: 'cardboard-dandy', body: 'muscle-balloon', prop: 'fake-id-sketch' }))
      .toEqual({ activeSynergyId: 'synergy-century-end', dandyPower: 122, stability: 59,
        sweatResist: 74, stealth: 94, scoreMultiplier: 1.45, gadgetCharges: 2 });
  });

  it('rejects locked, invalid and wrong-slot gear while applying valid partial changes', () => {
    const e = freshEngine();
    e.openPrep();
    e.setLoadout({ head: 'bald-wig', body: 'dad-oversize-suit', prop: 'fake-id-sketch' });
    e.setLoadout({ body: 'taped-mustache', prop: 'missing' } as unknown as DisguiseLoadout);
    const expected = { ...DEFAULT_LOADOUT, body: 'dad-oversize-suit' } as const;
    expect(e.getSnapshot().loadout).toEqual(expected);
    expect(e.getSnapshot().computedStats).toEqual(computeStats(expected));
    expect(e.getSnapshot().computedStats.activeSynergyId).toBeNull();
    e.startStage();
    e.setLoadout(DEFAULT_LOADOUT);
    expect(e.getSnapshot().loadout).toEqual(expected);
  });

  it.each([-1e20, NaN, Infinity, 1e20])('keeps derived rates and zones usable with extreme input %s', value => {
    const params = tuning({ ...computeStats(DEFAULT_LOADOUT), dandyPower: value, stability: value,
      stealth: value, sweatResist: value }, value);
    for (const rate of [params.sweatRate, params.suspicionRate, params.balanceWidth, params.voiceWidth, params.gazeWidth]) {
      expect(rate).toBeGreaterThan(0);
      expect(rate).toBeLessThanOrEqual(1);
    }
  });
});
