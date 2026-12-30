import { describe, expect, it, vi } from 'vitest';
import { createMochiGameEngine } from '../../src/engine';
import { Missions } from '../../src/engine/missions';
import { drawGacha } from '../../src/engine/profile';
import {
  GACHA_COST_STARS, GACHA_DUPLICATE_REFUND, HAT_CATALOG, INITIAL_WELCOME_STARS,
  MISSION_TEMPLATES, THEME_CATALOG, createDefaultProfile,
} from '../../src/shared';
import { Arena, MemoryStorage } from './fixtures';

describe('progression', () => {
  it('discovers a tier once across spawns, merges, restarts and reloads', () => {
    const storage = new MemoryStorage();
    const game = new Arena(storage);
    game.live.currentDrop = { kind: 'critter', tier: 2 };
    game.dropCurrent();
    expect(game.drainEvents()).toContainEqual({ type: 'new_discovery', tier: 2 });
    expect(game.pair(1).filter(e => e.type === 'new_discovery')).toHaveLength(0);
    expect(game.pair(3)).toContainEqual({ type: 'new_discovery', tier: 4 });
    expect(game.live.stats).toMatchObject({ highestTierReached: 4, newDiscoveriesThisRun: [2, 4] });
    game.startNewGame();
    expect(game.live.stats.newDiscoveriesThisRun).toEqual([]);
    const restored = new Arena(storage);
    expect(restored.live.profile.discoveredTiers).toEqual([0, 2, 4]);
    expect(restored.pair(3).filter(e => e.type === 'new_discovery')).toHaveLength(0);
    expect(restored.live.stats.highestTierReached).toBe(4);
  });

  it('awards multiple completions, replenishes slots, and saves both balances', () => {
    const storage = new MemoryStorage();
    const game = new Arena(storage);
    expect(game.live.missions.map(m => m.id)).toEqual(MISSION_TEMPLATES.slice(0, 3).map(m => m.id));
    game.pair(0);
    expect(game.live.missions.map(m => m.progress)).toEqual([1, 1, 0]);
    const events = game.pair(2);
    expect(events.filter(e => e.type === 'mission_complete')).toMatchObject([
      { missionId: 'm_combo_2', rewardStars: 15 },
      { missionId: 'm_tier_3', rewardStars: 15 },
    ]);
    expect(game.live.missions.map(m => m.id)).toEqual(['m_merge_3', 'm_score_1000', 'm_fever_1']);
    expect(game.pair(0).find(e => e.type === 'mission_complete')).toMatchObject({ missionId: 'm_merge_3' });
    game.activatePuniShake();
    expect(game.drainEvents().find(e => e.type === 'mission_complete')).toMatchObject({ missionId: 'm_skill_1' });
    expect(game.live.stats.starsEarnedThisRun).toBe(50);
    expect(game.live.profile.starCandies).toBe(INITIAL_WELCOME_STARS + 50);
    expect(new Arena(storage).live.profile.starCandies).toBe(INITIAL_WELCOME_STARS + 50);
  });

  it.each(['rainbow', 'shake', 'pop'])('counts actual %s usage, never mere targeting', skill => {
    const game = new Arena();
    game.pair(0);
    game.pair(2);
    game.pair(1);
    game.toggleSparklePopMode();
    expect(game.drainEvents()).toEqual([]);
    if (skill === 'pop') game.tryPopAt(180, 250);
    if (skill === 'rainbow') game.activateRainbowStar();
    if (skill === 'shake') game.activatePuniShake();
    expect(game.drainEvents().filter(e => e.type === 'mission_complete')).toMatchObject([{ missionId: 'm_skill_1' }]);
  });

  it('cycles all mission types with three distinct uncompleted slots', () => {
    const missions = new Missions();
    const ids: string[] = [];
    for (let i = 0; i < 60; i++) {
      const created = ([3, 5, 7] as const)[i % 3];
      missions.advance({ kind: 'merge', created, combo: 5, score: 8000, startedFever: true }, m => ids.push(m.id));
      missions.advance({ kind: 'skill' }, m => ids.push(m.id));
      expect(new Set(missions.active.map(m => m.id)).size).toBe(3);
      expect(missions.active.every(m => !m.completed && m.progress < m.target)).toBe(true);
    }
    for (const mission of MISSION_TEMPLATES) {
      expect(ids.filter(id => id === mission.id).length).toBeGreaterThan(1);
    }
  });
});

describe('profile and gacha', () => {
  it('allows one welcome roll, persists its unlock, and refuses spending beyond the balance', () => {
    const storage = new MemoryStorage();
    const game = new Arena(storage);
    expect(game.selectTheme('soda_beach')).toBe(false);
    expect(game.selectHat('crown')).toBe(false);
    const result = game.rollGacha();
    if (!result.ok) throw new Error('Welcome roll failed');
    expect(result.item).toMatchObject({ isNew: true, duplicateRefundStars: 0 });
    expect(game.live.profile.starCandies).toBe(INITIAL_WELCOME_STARS - GACHA_COST_STARS);
    expect(game.rollGacha()).toEqual({ ok: false, reason: 'insufficient_stars' });
    const restored = new Arena(storage);
    expect(restored.live.profile).toEqual(game.live.profile);
    if (result.item.kind === 'theme') expect(restored.selectTheme(result.item.id)).toBe(true);
    else expect(restored.selectHat(result.item.id)).toBe(true);
  });

  it('prefers locked items below 80% and uses the full pool at the threshold', () => {
    function draw(roll: number) {
      const profile = createDefaultProfile();
      profile.unlockedThemes.push('dreamy_starlight');
      let samples = 0;
      const result = drawGacha(profile, () => samples++ === 0 ? roll : 0);
      return { result, profile };
    }
    const locked = draw(0.799);
    expect(locked.result).toMatchObject({ ok: true, item: { isNew: true, id: 'matcha_cafe' } });
    expect(locked.profile.unlockedThemes).toContain('matcha_cafe');
    const duplicate = draw(0.8);
    expect(duplicate.result).toMatchObject({
      ok: true, item: { isNew: false, id: 'dreamy_starlight', duplicateRefundStars: GACHA_DUPLICATE_REFUND },
    });
    expect(duplicate.profile.starCandies).toBe(GACHA_DUPLICATE_REFUND);
    expect(duplicate.profile.unlockedThemes).toHaveLength(2);
  });

  it('can unlock and select the full catalog and refunds all subsequent duplicates', () => {
    const storage = new MemoryStorage({ starCandies: 1500 });
    const game = new Arena(storage);
    for (let i = 0; i < 25; i++) {
      const result = game.rollGacha();
      if (!result.ok) throw new Error('Roll unexpectedly failed');
      const { item } = result;
      if (item.kind === 'hat') expect(game.selectHat(item.id)).toBe(true);
      else expect(game.selectTheme(item.id)).toBe(true);
    }
    const before = game.getState().profile;
    expect(new Set(before.unlockedThemes)).toEqual(new Set(THEME_CATALOG.map(t => t.id)));
    expect(new Set(before.unlockedHats)).toEqual(new Set(HAT_CATALOG.map(h => h.id)));
    expect(game.rollGacha()).toMatchObject({
      ok: true, item: { isNew: false, duplicateRefundStars: GACHA_DUPLICATE_REFUND },
    });
    expect(new Arena(storage).live.profile).toEqual({
      ...before, starCandies: before.starCandies - GACHA_COST_STARS + GACHA_DUPLICATE_REFUND,
    });
  });

  it('persists individual audio preferences and tolerates disabled or corrupt storage', () => {
    const storage = new MemoryStorage();
    const game = new Arena(storage);
    game.setAudioSettings({ muted: true });
    game.setAudioSettings({ bgmEnabled: false });
    expect(new Arena(storage).live.profile).toMatchObject({ muted: true, bgmEnabled: false });
    for (const value of ['bad json', 'null', '{"version":99}', '{"version":1,"starCandies":-5,"unlockedHats":[42],"selectedHat":"crown"}']) {
      storage.value = value;
      expect(new Arena(storage).live.profile).toEqual(createDefaultProfile());
    }
    const blocked = createMochiGameEngine({ storage: {
      getItem() { throw new Error('disabled'); },
      setItem() { throw new Error('quota'); },
    } });
    expect(blocked.rollGacha().ok).toBe(true);
    blocked.setAudioSettings({ muted: true });
    expect(blocked.getState().profile.muted).toBe(true);
  });

  it('uses ambient storage when available and works without it in Node', () => {
    try {
      vi.stubGlobal('localStorage', undefined);
      expect(createMochiGameEngine().getState().profile).toEqual(createDefaultProfile());
      vi.stubGlobal('localStorage', new MemoryStorage());
      createMochiGameEngine().setAudioSettings({ muted: true });
      expect(createMochiGameEngine().getState().profile.muted).toBe(true);
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        get() { throw new Error('access denied'); },
      });
      expect(createMochiGameEngine().getState().profile).toEqual(createDefaultProfile());
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
