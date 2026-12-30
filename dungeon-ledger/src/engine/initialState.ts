import { PROVISIONAL_CONFIG } from '../shared/config';
import { SAVE_VERSION } from '../shared/api';
import type {
  DungeonMap,
  DungeonTile,
  GameState,
  SandboxGoal,
  StaffMember,
} from '../shared/types';
import { createMarket } from './economy';
import { createFacility } from './facilities';
import { createItem } from './items';
import { freshTransactions } from './ledger';
import { buildForecast } from './raids';
import { createCandidate, xpForLevel } from './staff';

export const DEFAULT_SEED = 20260401;

function createDungeon(): DungeonMap {
  const { gridWidth: width, gridHeight: height } = PROVISIONAL_CONFIG;
  const tiles: DungeonTile[][] = [];
  for (let y = 0; y < height; y++) {
    const row: DungeonTile[] = [];
    for (let x = 0; x < width; x++) row.push({ x, y, kind: 'rock', trap: null, facilityId: null });
    tiles.push(row);
  }
  const entrance = { x: 0, y: 5 };
  const core = { x: 13, y: 5 };
  for (let x = entrance.x; x <= core.x; x++) tiles[5][x].kind = 'floor';
  // Side cavern above the corridor linking the starter rooms.
  for (let x = 5; x <= 8; x++) tiles[4][x].kind = 'floor';
  tiles[entrance.y][entrance.x].kind = 'entrance';
  tiles[core.y][core.x].kind = 'core';
  return { width, height, entrance, core, tiles };
}

function createFamilyHead(): StaffMember {
  return {
    id: 'staff_karen',
    name: '家主・カレン＝グレイ',
    title: 'グレイル砦を継いだ帳簿の主',
    isFamily: true,
    role: 'artisan',
    aptitude: 'artisan',
    growthFocus: 'appraiser',
    level: 1,
    xp: 0,
    xpToNext: xpForLevel(1),
    dailyWage: 0,
    morale: 80,
    stats: { combat: 22, craft: 34, appraise: 30, logistics: 24, commerce: 24, agronomy: 16 },
    ageDays: 6,
    careerMaxDays: 45,
    careerStage: 'rookie',
    equippedWeaponId: null,
    equippedArmorId: null,
    assignment: { kind: 'facility', facilityId: 'fac_workshop' },
  };
}

function createFirstDefender(): StaffMember {
  return {
    id: 'staff_johan',
    name: '鉄壁のヨハン',
    title: '元ソルナ辺境守備隊の盾役',
    isFamily: false,
    role: 'defender',
    aptitude: 'defender',
    growthFocus: 'ace_combat',
    level: 1,
    xp: 0,
    xpToNext: xpForLevel(1),
    dailyWage: 18,
    morale: 75,
    stats: { combat: 36, craft: 14, appraise: 10, logistics: 20, commerce: 9, agronomy: 11 },
    ageDays: 8,
    careerMaxDays: 40,
    careerStage: 'rookie',
    equippedWeaponId: null,
    equippedArmorId: null,
    assignment: { kind: 'tile', x: 10, y: 5 },
  };
}

function createGoals(): SandboxGoal[] {
  return [
    { id: 'goal_cash', title: '手元資金 1000 G を確保する', metric: 'cash', targetValue: 1000, currentValue: PROVISIONAL_CONFIG.startingCash, completed: false },
    { id: 'goal_workshop', title: '加工工房を Lv2 に育てる', metric: 'workshop_level', targetValue: 2, currentValue: 1, completed: false },
    { id: 'goal_defeat', title: '侵入者を 15 名撃退する', metric: 'defeated_enemies', targetValue: 15, currentValue: 0, completed: false },
  ];
}

export function createInitialState(seed: number = DEFAULT_SEED): GameState {
  const normalizedSeed = Math.trunc(Number.isFinite(seed) ? seed : DEFAULT_SEED) >>> 0;
  const dungeon = createDungeon();
  const facilities = [
    createFacility('fac_core', 'core', dungeon.core.x, dungeon.core.y),
    createFacility('fac_workshop', 'workshop', 6, 3),
    createFacility('fac_warehouse', 'warehouse', 8, 3),
  ];
  for (const facility of facilities) {
    const tile = dungeon.tiles[facility.y][facility.x];
    tile.facilityId = facility.id;
    if (facility.type !== 'core') tile.kind = 'facility';
  }
  dungeon.tiles[5][4].trap = { type: 'spike_trap', durability: 100, maxDurability: 100, triggersTotal: 0 };

  const state: GameState = {
    version: SAVE_VERSION,
    seed: normalizedSeed,
    rngState: normalizedSeed,
    day: 1,
    era: 1,
    phase: 'planning',
    cash: PROVISIONAL_CONFIG.startingCash,
    debtDays: 0,
    coreHp: PROVISIONAL_CONFIG.coreMaxHp,
    coreMaxHp: PROVISIONAL_CONFIG.coreMaxHp,
    researchPoints: 0,
    unlockedTechs: [],
    dungeon,
    facilities,
    inventory: [],
    materials: { iron_scrap: 8, ether_shard: 1, timber_stone: 10, ration_scraps: 4, rare_alloy: 0 },
    workshopJobs: [],
    staff: [createFamilyHead(), createFirstDefender()],
    candidates: [],
    market: createMarket(),
    farm: {
      plots: [],
      maxPlots: PROVISIONAL_CONFIG.farmMaxPlots,
      strainGrades: { shadow_moss: 1, ironroot: 1, azure_bloom: 1 },
      totalRevenue: 0,
      totalExpense: 0,
      lastDayNet: 0,
    },
    shop: {
      isOpen: false,
      locationId: 'frontier_post',
      listings: [],
      reputation: 30,
      totalRevenue: 0,
      totalExpense: 0,
      lastDaySalesCount: 0,
      lastDayRevenue: 0,
      lastDayNet: 0,
    },
    battle: null,
    nextRaidForecast: buildForecast(1, 'recon'),
    todayTransactions: freshTransactions(PROVISIONAL_CONFIG.startingCash),
    ledger: [],
    lastSettlement: null,
    goals: createGoals(),
    lifetimeStats: { defeatedEnemies: 0, masterworkSold: 0, totalRevenue: 0, totalExpenses: 0, retirements: 0 },
    notifications: [],
  };
  // One hidden gem and one dud: appraisal is what tells them apart.
  state.inventory.push(
    createItem(state, 'rusty_spear', { quality: 42, condition: 38, potential: 88 }),
    createItem(state, 'tattered_mail', { quality: 46, condition: 44, potential: 22 }),
  );
  for (const role of ['hauler', 'artisan', 'defender', 'farmer'] as const) {
    state.candidates.push(createCandidate(state, role));
  }
  return state;
}
