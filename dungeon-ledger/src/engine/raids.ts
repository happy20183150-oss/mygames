import { ENEMY_DEFS, ERA_DEFS, PROVISIONAL_CONFIG } from '../shared/config';
import type { EnemyArchetype, EraId, GameState, PendingSpawn, RaidForecast } from '../shared/types';
import { chance, pick, randomRange } from './rng';

type Intensity = 'recon' | 'assault' | 'siege';

const ERA1_SCHEDULE: ReadonlyArray<RaidForecast['intensity']> = [
  'recon', 'none', 'recon', 'assault', 'none', 'assault',
];
const ERA2_CYCLE: ReadonlyArray<RaidForecast['intensity']> = [
  'recon', 'assault', 'none', 'siege', 'recon', 'none', 'assault', 'siege',
];
const ERA3_CYCLE: ReadonlyArray<RaidForecast['intensity']> = [
  'recon', 'assault', 'none', 'assault', 'siege', 'none',
];

/** Guaranteed members first; the rest of the wave is drawn from the same list. */
const COMPOSITION: Record<EraId, Record<Intensity, readonly EnemyArchetype[]>> = {
  1: {
    recon: ['scout', 'infantry'],
    assault: ['infantry', 'scout', 'sapper'],
    siege: ['infantry', 'infantry', 'sapper', 'scout'],
  },
  2: {
    recon: ['scout', 'infantry', 'sapper'],
    assault: ['infantry', 'heavy_trooper', 'sapper', 'grenadier'],
    siege: ['heavy_trooper', 'infantry', 'grenadier', 'sapper', 'heavy_trooper'],
  },
  3: {
    recon: ['infantry', 'artillery_spotter', 'sapper'],
    assault: ['heavy_trooper', 'artillery_spotter', 'infantry', 'grenadier'],
    siege: ['heavy_trooper', 'artillery_spotter', 'vanguard_knight', 'grenadier', 'sapper'],
  },
};

const RAID_NAMES: Record<Intensity, string> = {
  recon: 'ヴァルグ偵察隊の浸透',
  assault: 'ヴァルグ鉄甲中隊の侵攻',
  siege: 'ヴァルグ攻囲旅団の総攻撃',
};

const SPAWN_INTERVAL: Record<Intensity, number> = { recon: 2.4, assault: 1.9, siege: 1.6 };

export function eraForDay(day: number): EraId {
  if (day >= ERA_DEFS[3].minDay) return 3;
  if (day >= ERA_DEFS[2].minDay) return 2;
  return 1;
}

function scheduledIntensity(day: number): RaidForecast['intensity'] {
  if (day < ERA_DEFS[2].minDay) return ERA1_SCHEDULE[day - 1] ?? 'recon';
  if (day < ERA_DEFS[3].minDay) return ERA2_CYCLE[(day - ERA_DEFS[2].minDay) % ERA2_CYCLE.length];
  return ERA3_CYCLE[(day - ERA_DEFS[3].minDay) % ERA3_CYCLE.length];
}

function waveSize(day: number, intensity: Intensity): number {
  if (intensity === 'recon') return Math.min(7, 3 + Math.floor((day - 1) / 7));
  if (intensity === 'assault') return Math.min(12, 5 + Math.floor((day - 1) / 5));
  return Math.min(16, 7 + Math.floor((day - 1) / 6));
}

export function buildForecast(
  day: number,
  intensity: RaidForecast['intensity'],
  heat = 0,
): RaidForecast {
  if (intensity === 'none') {
    return {
      isRaidDay: false,
      intensity: 'none',
      raidName: '静穏日',
      estimatedCount: 0,
      archetypes: [],
    };
  }
  const era = eraForDay(day);
  const archetypes = [...new Set(COMPOSITION[era][intensity])];
  const hot = heat >= PROVISIONAL_CONFIG.blackMarketRaidHeatThreshold;
  const forecast: RaidForecast = {
    isRaidDay: true,
    intensity,
    raidName: `${RAID_NAMES[intensity]}（${day}日目）`,
    estimatedCount: waveSize(day, intensity) + (hot ? 1 : 0),
    archetypes,
  };
  const warnings: string[] = [];
  if (archetypes.includes('artillery_spotter')) {
    warnings.push('砲撃観測兵を確認。対砲撃遮蔽ノードの有無に注意。');
  }
  if (archetypes.includes('heavy_trooper')) warnings.push('重装歩兵を確認。');
  if (archetypes.includes('sapper')) warnings.push('工兵が罠と防柵を破壊します。');
  if (hot) warnings.push('闇市場の警戒度が高く、敵が増強されています。');
  if (warnings.length > 0) forecast.warning = warnings.join(' ');
  return forecast;
}

/** Rolls the forecast for `day`; black-market heat can escalate the schedule. */
export function rollForecast(state: GameState, day: number): RaidForecast {
  let intensity = scheduledIntensity(day);
  const heat = state.market.blackMarketHeat;
  if (heat >= PROVISIONAL_CONFIG.blackMarketRaidHeatThreshold) {
    const pressure = (heat - 30) / 100;
    if (intensity === 'none' && chance(state, pressure)) intensity = 'recon';
    else if (intensity === 'recon' && chance(state, pressure * 0.6)) intensity = 'assault';
  }
  return buildForecast(day, intensity, heat);
}

export function buildSpawnQueue(
  state: GameState,
  forecast: RaidForecast & { intensity: Intensity },
): PendingSpawn[] {
  const template = COMPOSITION[eraForDay(state.day)][forecast.intensity];
  const wave: EnemyArchetype[] = template.slice(0, forecast.estimatedCount);
  // Cheap troops fill the ranks more often than elites.
  const pool = template.flatMap((archetype) =>
    ENEMY_DEFS[archetype].maxHp < 100 ? [archetype, archetype] : [archetype],
  );
  while (wave.length < forecast.estimatedCount) wave.push(pick(state, pool));
  let at = 0.8;
  return wave.map((archetype) => {
    const spawn = { archetype, spawnAtSeconds: Math.round(at * 100) / 100 };
    at += SPAWN_INTERVAL[forecast.intensity] * randomRange(state, 0.8, 1.25);
    return spawn;
  });
}
