import { CRITTER_CATALOG, type Rarity } from '../shared';

export const DISCOVERY_TOTAL = CRITTER_CATALOG.length;

export const RARITY_LABEL: Record<Rarity, string> = {
  common: 'コモン',
  rare: 'レア',
  super_rare: 'スーパーレア',
};
