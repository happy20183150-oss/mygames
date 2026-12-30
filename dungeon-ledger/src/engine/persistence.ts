import { SAVE_VERSION } from '../shared/api';
import {
  ENEMY_DEFS,
  FACILITY_DEFS,
  ITEM_TEMPLATES,
  MATERIAL_DEFS,
  PROVISIONAL_CONFIG,
  ROLE_LABELS,
  SHOP_LOCATION_DEFS,
  TRAP_DEFS,
} from '../shared/config';
import type { GameState, SaveData } from '../shared/types';
import { CATEGORIES } from './economy';
import { findInvasionPath } from './pathfinding';

const PHASES = ['planning', 'battle', 'settlement', 'collapsed', 'bankrupt'];
const TILE_KINDS = ['rock', 'floor', 'entrance', 'core', 'barricade', 'facility'];

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isString = (value: unknown): value is string => typeof value === 'string';
const allNumbers = (source: unknown, keys: readonly string[]): boolean =>
  isObject(source) && keys.every((key) => isNumber(source[key]));
const isKeyOf = (table: object, key: unknown): boolean =>
  isString(key) && Object.prototype.hasOwnProperty.call(table, key);

export function serializeSave(state: GameState): string {
  const save: SaveData = { version: SAVE_VERSION, savedAt: new Date().toISOString(), state };
  return JSON.stringify(save);
}

type ParseResult = { ok: true; state: GameState } | { ok: false; message: string };

export function parseSave(json: string): ParseResult {
  const reject = (reason: string): ParseResult => ({
    ok: false,
    message: `セーブデータを読み込めません：${reason}`,
  });
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return reject('JSON の形式が正しくありません。');
  }
  if (!isObject(data)) return reject('データ構造が不正です。');
  if (data.version !== SAVE_VERSION) {
    return reject(`対応していないバージョンです（${String(data.version)}）。`);
  }
  if (!isObject(data.state)) return reject('state がありません。');
  const problem = findProblem(data.state);
  if (problem) return reject(`${problem} が不正です。`);
  return { ok: true, state: data.state as unknown as GameState };
}

/** Returns the name of the first invalid section, or null when usable. */
function findProblem(state: Json): string | null {
  const scalars = [
    'version', 'seed', 'rngState', 'day', 'cash', 'debtDays', 'coreHp', 'coreMaxHp', 'researchPoints',
  ];
  for (const key of scalars) if (!isNumber(state[key])) return key;
  if (![1, 2, 3].includes(state.era as number)) return 'era';
  if (!PHASES.includes(state.phase as string)) return 'phase';
  const arrays = [
    'unlockedTechs', 'facilities', 'inventory', 'workshopJobs', 'staff', 'candidates', 'ledger', 'goals',
    'notifications',
  ];
  for (const key of arrays) if (!Array.isArray(state[key])) return key;
  if (!isValidDungeon(state.dungeon)) return 'dungeon';
  if (!allNumbers(state.materials, Object.keys(MATERIAL_DEFS))) return 'materials';

  const facilities = state.facilities as unknown[];
  const facilityOk = facilities.every(
    (entry) =>
      isObject(entry) &&
      isString(entry.id) &&
      isKeyOf(FACILITY_DEFS, entry.type) &&
      allNumbers(entry, ['x', 'y', 'level', 'durability', 'maxDurability', 'dailyUpkeep', 'productionCapacity', 'efficiency']),
  );
  if (!facilityOk || !facilities.some((entry) => (entry as Json).type === 'core')) return 'facilities';

  const itemOk = (state.inventory as unknown[]).every(
    (entry) =>
      isObject(entry) &&
      isString(entry.id) &&
      isKeyOf(ITEM_TEMPLATES, entry.templateId) &&
      CATEGORIES.includes(entry.category as never) &&
      ['common', 'uncommon', 'rare', 'masterwork'].includes(entry.rarity as string) &&
      [0, 1, 2, 3].includes(entry.upgradeStage as number) &&
      allNumbers(entry, ['baseValue', 'quality', 'condition', 'potential', 'investedCost']),
  );
  if (!itemOk) return 'inventory';

  const statKeys = ['combat', 'craft', 'appraise', 'logistics', 'commerce', 'agronomy'];
  const staffOk = (state.staff as unknown[]).every(
    (entry) =>
      isObject(entry) &&
      isString(entry.id) &&
      isKeyOf(ROLE_LABELS, entry.role) &&
      isObject(entry.assignment) &&
      allNumbers(entry.stats, statKeys) &&
      allNumbers(entry, ['level', 'xp', 'xpToNext', 'dailyWage', 'morale', 'ageDays', 'careerMaxDays']) &&
      (entry.xpToNext as number) > 0,
  );
  if (!staffOk) return 'staff';

  const market = state.market;
  if (
    !isObject(market) ||
    !allNumbers(market.demandByCategory, CATEGORIES) ||
    !allNumbers(market.saturationByCategory, CATEGORIES) ||
    !isObject(market.historyByCategory) ||
    !CATEGORIES.every((key) => Array.isArray((market.historyByCategory as Json)[key])) ||
    !isNumber(market.blackMarketHeat) ||
    !Array.isArray(market.news)
  ) {
    return 'market';
  }
  if (!isObject(state.farm) || !Array.isArray(state.farm.plots) || !isObject(state.farm.strainGrades)) return 'farm';
  if (
    !isObject(state.shop) ||
    !Array.isArray(state.shop.listings) ||
    !isKeyOf(SHOP_LOCATION_DEFS, state.shop.locationId)
  ) {
    return 'shop';
  }
  if (!isObject(state.nextRaidForecast) || !Array.isArray(state.nextRaidForecast.archetypes)) return 'nextRaidForecast';
  const tx = ['dayStartCash', 'marketSales', 'blackMarketSales', 'farmSales', 'shopSales', 'lootCash', 'repairs', 'investments', 'sideBusinessExpense'];
  if (!allNumbers(state.todayTransactions, tx) || !Array.isArray((state.todayTransactions as Json).highlights)) {
    return 'todayTransactions';
  }
  if (!isObject(state.lifetimeStats)) return 'lifetimeStats';
  if (!isValidBattle(state)) return 'battle';
  if (state.phase === 'settlement' && !isObject(state.lastSettlement)) return 'lastSettlement';
  return null;
}

function isValidBattle(state: Json): boolean {
  if (state.battle === null) return state.phase !== 'battle';
  const battle = state.battle;
  return (
    isObject(battle) &&
    allNumbers(battle, ['elapsedSeconds', 'speed']) &&
    ['active', 'cleanup', 'finished'].includes(battle.stage as string) &&
    ['spawnQueue', 'enemies', 'defenders', 'lootDrops', 'projectiles', 'effects', 'log'].every((key) =>
      Array.isArray(battle[key]),
    ) &&
    (battle.enemies as unknown[]).every((enemy) => isObject(enemy) && isKeyOf(ENEMY_DEFS, enemy.archetype)) &&
    isObject(battle.trapRuntime) &&
    isObject(battle.stats)
  );
}

function isValidDungeon(dungeon: unknown): boolean {
  if (!isObject(dungeon)) return false;
  const { gridWidth, gridHeight } = PROVISIONAL_CONFIG;
  if (dungeon.width !== gridWidth || dungeon.height !== gridHeight) return false;
  if (!Array.isArray(dungeon.tiles) || dungeon.tiles.length !== gridHeight) return false;
  const tilesOk = dungeon.tiles.every(
    (row: unknown, y) =>
      Array.isArray(row) &&
      row.length === gridWidth &&
      row.every(
        (tile: unknown, x) =>
          isObject(tile) &&
          tile.x === x &&
          tile.y === y &&
          TILE_KINDS.includes(tile.kind as string) &&
          (tile.trap === null ||
            (isObject(tile.trap) &&
              isKeyOf(TRAP_DEFS, tile.trap.type) &&
              allNumbers(tile.trap, ['durability', 'maxDurability']))),
      ),
  );
  if (!tilesOk) return false;
  if (!allNumbers(dungeon.entrance, ['x', 'y']) || !allNumbers(dungeon.core, ['x', 'y'])) return false;
  // A sealed core can never be produced by the engine, so treat it as corruption.
  return findInvasionPath(dungeon as unknown as GameState['dungeon']) !== null;
}
