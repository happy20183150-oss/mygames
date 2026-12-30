import {
  CRITTER_CATALOG, GACHA_COST_STARS, GACHA_DUPLICATE_REFUND, HAT_CATALOG,
  PROFILE_VERSION, STORAGE_KEY, THEME_CATALOG, createDefaultProfile,
  type GachaRollResult, type PersistedProfile, type StorageAdapter,
} from '../shared';

function defaultStorage(): StorageAdapter | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

function owned<T>(stored: unknown, valid: T[], initial: T[]): T[] {
  if (!Array.isArray(stored)) return initial;
  return [...new Set([...initial, ...stored.filter(id => valid.includes(id))])];
}

export class ProfileStore {
  constructor(private storage = defaultStorage()) {}

  load(): PersistedProfile {
    const p = createDefaultProfile();
    try {
      const raw = this.storage?.getItem(STORAGE_KEY);
      if (!raw) return p;
      const saved: Partial<PersistedProfile> = JSON.parse(raw);
      if (saved?.version !== PROFILE_VERSION) return p;
      for (const key of ['bestScore', 'starCandies', 'lifetimeMerges', 'lifetimeGames', 'bestCombo'] as const) {
        const n = saved[key];
        if (n !== undefined && Number.isSafeInteger(n) && n >= 0) p[key] = n;
      }
      p.discoveredTiers = owned(saved.discoveredTiers, CRITTER_CATALOG.map(c => c.tier), p.discoveredTiers);
      p.unlockedThemes = owned(saved.unlockedThemes, THEME_CATALOG.map(t => t.id), p.unlockedThemes);
      p.unlockedHats = owned(saved.unlockedHats, HAT_CATALOG.map(h => h.id), p.unlockedHats);
      if (saved.selectedTheme && p.unlockedThemes.includes(saved.selectedTheme)) p.selectedTheme = saved.selectedTheme;
      if (saved.selectedHat && p.unlockedHats.includes(saved.selectedHat)) p.selectedHat = saved.selectedHat;
      if (typeof saved.muted === 'boolean') p.muted = saved.muted;
      if (typeof saved.bgmEnabled === 'boolean') p.bgmEnabled = saved.bgmEnabled;
    } catch {
      // Malformed saves and disabled storage should still let the player start.
      return createDefaultProfile();
    }
    return p;
  }

  save(profile: PersistedProfile) {
    try {
      this.storage?.setItem(STORAGE_KEY, JSON.stringify(profile));
    } catch {
      // Keep playing with the session profile when storage is blocked or full.
    }
  }
}

const pool = [
  ...THEME_CATALOG.map(t => ({ ...t, kind: 'theme' as const })),
  ...HAT_CATALOG.map(h => ({ ...h, kind: 'hat' as const })),
].filter(item => item.unlockSource === 'gacha');

export function drawGacha(profile: PersistedProfile, random: () => number): GachaRollResult {
  if (profile.starCandies < GACHA_COST_STARS) return { ok: false, reason: 'insufficient_stars' };
  const locked = pool.filter(item => item.kind === 'theme'
    ? !profile.unlockedThemes.includes(item.id)
    : !profile.unlockedHats.includes(item.id));
  const choices = locked.length && random() < 0.8 ? locked : pool;
  const prize = choices[Math.floor(random() * choices.length)];
  const isNew = locked.includes(prize);
  const duplicateRefundStars = isNew ? 0 : GACHA_DUPLICATE_REFUND;
  profile.starCandies += duplicateRefundStars - GACHA_COST_STARS;
  const { nameJa, rarity, kind, id } = prize;
  const details = { nameJa, rarity, isNew, duplicateRefundStars };
  if (kind === 'theme') {
    if (isNew) profile.unlockedThemes.push(id);
    return { ok: true, item: { kind, id, ...details } };
  }
  if (isNew) profile.unlockedHats.push(id);
  return { ok: true, item: { kind, id, ...details } };
}
