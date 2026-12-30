import {
  FACILITY_DEFS,
  PROVISIONAL_CONFIG,
  SHOP_LOCATION_DEFS,
  TRAP_DEFS,
} from '../shared/config';
import type {
  FinancialForecast,
  GameState,
  ItemCategory,
  MarketNewsEvent,
  MarketState,
} from '../shared/types';
import { allTiles, facilityDailyCost, totalTrapRepairCost } from './facilities';
import { inventoryValue } from './items';
import { chance, makeId, pick, random, randomInt } from './rng';
import { clamp, highlight } from './util';

export const CATEGORIES: readonly ItemCategory[] = [
  'weapon',
  'armor',
  'material',
  'relic',
  'remains',
  'crop',
  'merchandise',
];
const HISTORY_DAYS = 30;

export interface FixedExpenses {
  facilityUpkeep: number;
  trapUpkeep: number;
  staffWages: number;
  sideBusinessUpkeep: number;
  debtInterest: number;
  total: number;
}

/** Single source of truth for daily bills: used by both forecast and settlement. */
export function computeFixedExpenses(state: GameState): FixedExpenses {
  const facilityUpkeep = Math.round(
    state.facilities.reduce((sum, facility) => sum + facilityDailyCost(state, facility), 0),
  );
  let trapUpkeep = 0;
  for (const tile of allTiles(state)) {
    if (tile.trap) trapUpkeep += TRAP_DEFS[tile.trap.type].dailyUpkeep;
    if (tile.kind === 'barricade') trapUpkeep += PROVISIONAL_CONFIG.barricadeDailyUpkeep;
  }
  const staffWages = state.staff.reduce((sum, member) => sum + member.dailyWage, 0);
  const sideBusinessUpkeep = farmUpkeep(state) + shopRent(state);
  const debtInterest =
    state.cash < 0 ? Math.ceil(-state.cash * PROVISIONAL_CONFIG.debtInterestRate) : 0;
  return {
    facilityUpkeep,
    trapUpkeep,
    staffWages,
    sideBusinessUpkeep,
    debtInterest,
    total: facilityUpkeep + trapUpkeep + staffWages + sideBusinessUpkeep + debtInterest,
  };
}

export function farmUpkeep(state: GameState): number {
  return state.farm.plots.length * PROVISIONAL_CONFIG.farmPlotDailyUpkeep;
}

export function shopRent(state: GameState): number {
  return state.shop.isOpen ? SHOP_LOCATION_DEFS[state.shop.locationId].dailyRent : 0;
}

/** Liquidation estimate of rooms and traps (illiquid: it never pays the bills). */
export function facilityAssetValue(state: GameState): number {
  let total = 0;
  for (const facility of state.facilities) {
    const def = FACILITY_DEFS[facility.type];
    const upgrades = (def.upgradeBaseCost * facility.level * (facility.level - 1)) / 2;
    total += (def.buildCost + upgrades) * 0.6 * (0.5 + 0.5 * (facility.durability / facility.maxDurability));
  }
  for (const tile of allTiles(state)) {
    if (!tile.trap) continue;
    const ratio = tile.trap.durability / tile.trap.maxDurability;
    total += TRAP_DEFS[tile.trap.type].buildCost * 0.5 * (0.3 + 0.7 * ratio);
  }
  return Math.round(total);
}

export function computeForecast(state: GameState): FinancialForecast {
  const fixed = computeFixedExpenses(state);
  const repairs = totalTrapRepairCost(state);
  const stock = inventoryValue(state);
  const projected = state.cash - fixed.total;
  const tight = state.cash < fixed.total * PROVISIONAL_CONFIG.liquidityWarningCashRatio;
  const assetRich = stock > fixed.total * PROVISIONAL_CONFIG.liquidityWarningInventoryRatio;
  let warningMessage: string | null = null;
  if (state.cash < 0) {
    warningMessage = `債務超過中（${state.debtDays} 日目）。日利 10% の利子が発生します。在庫の売却で現金を確保してください。`;
  } else if (tight && assetRich) {
    warningMessage = `在庫資産は約 ${stock} G ありますが、手元現金が維持費 ${fixed.total} G に対して不足気味です。売却を検討してください。`;
  } else if (projected < 0) {
    warningMessage = `このままでは本日の固定費で現金が ${projected} G になります。`;
  }
  return {
    cash: state.cash,
    facilityUpkeep: fixed.facilityUpkeep,
    trapUpkeep: fixed.trapUpkeep,
    staffWages: fixed.staffWages,
    sideBusinessUpkeep: fixed.sideBusinessUpkeep,
    debtInterest: fixed.debtInterest,
    totalFixedExpenses: fixed.total,
    damagedTrapsRepairCost: repairs,
    estimatedInventoryValue: stock,
    estimatedFacilityValue: facilityAssetValue(state),
    projectedCashAfterFixed: projected,
    liquidityWarning: warningMessage !== null,
    warningMessage,
  };
}

// ---------------------------------------------------------------- market

type NewsTemplate = Pick<MarketNewsEvent, 'headline' | 'detail' | 'categoryImpact'>;

const NEWS_TEMPLATES: readonly NewsTemplate[] = [
  {
    headline: '灰嶺の前線で武器不足',
    detail: 'ソルナ連合の守備隊が白石街道沿いで中古武器を買い集めている。',
    categoryImpact: { weapon: 0.35, material: 0.1 },
  },
  {
    headline: '旧式装備の大量払い下げ',
    detail: 'ソルナ軍の蔵出しでケイル宿場周辺の武具相場が緩んでいる。',
    categoryImpact: { weapon: -0.28, armor: -0.25 },
  },
  {
    headline: '白石街道の防具徴発',
    detail: 'ヴァルグ帝国の動きを受け、街道警備の増員で防具が品薄。',
    categoryImpact: { armor: 0.38 },
  },
  {
    headline: '霧橋に蒐集家が滞在',
    detail: '先の大戦の遺物を求める蒐集家が宿場へ現れた。',
    categoryImpact: { relic: 0.4 },
  },
  {
    headline: '霧橋で贋作騒動',
    detail: '偽の黒鷲章と方位盤が出回り、買い手が慎重になっている。',
    categoryImpact: { relic: -0.3 },
  },
  {
    headline: '軍病院の薬草買い付け',
    detail: 'ソルナ連合の野戦病院が灰陰苔と加工軟膏を求めている。',
    categoryImpact: { crop: 0.35, merchandise: 0.18 },
  },
  {
    headline: '灰嶺峠の荷止め',
    detail: '悪天候で白石街道の商隊が足止めされ、作物と店頭品が鈍い。',
    categoryImpact: { crop: -0.25, merchandise: -0.22, relic: -0.1 },
  },
  {
    headline: '鋳潰し商人の巡回',
    detail: '帝国兵装の残骸や鉄材をまとめて引き取る商人がケイルへ来た。',
    categoryImpact: { remains: 0.45, material: 0.15 },
  },
];

export function createMarket(): MarketState {
  const fill = <T>(make: () => T): Record<ItemCategory, T> =>
    Object.fromEntries(CATEGORIES.map((key) => [key, make()])) as Record<ItemCategory, T>;
  return {
    demandByCategory: fill(() => 1),
    historyByCategory: fill(() => [1]),
    saturationByCategory: fill(() => 0),
    blackMarketHeat: 0,
    news: [],
  };
}

/** Overnight market drift. Demand mean-reverts toward 1 + the sum of live news impacts. */
export function tickMarket(state: GameState): void {
  const market = state.market;
  const tomorrow = state.day + 1;
  market.news = market.news.filter((event) => tomorrow < event.day + event.durationDays);
  if (market.news.length < 3 && chance(state, 0.4)) {
    const live = new Set(market.news.map((event) => event.headline));
    const template = pick(
      state,
      NEWS_TEMPLATES.filter((entry) => !live.has(entry.headline)),
    );
    market.news.push({
      id: makeId(state, 'news'),
      day: tomorrow,
      headline: template.headline,
      detail: template.detail,
      categoryImpact: { ...template.categoryImpact },
      durationDays: randomInt(state, 2, 4),
    });
    highlight(state, `市況：${template.headline}`);
  }
  for (const key of CATEGORIES) {
    const target = market.news.reduce((sum, event) => sum + (event.categoryImpact[key] ?? 0), 1);
    const noise = (random(state) - 0.5) * 0.14;
    const demand = market.demandByCategory[key];
    const next = clamp(demand + (target - demand) * 0.45 + noise, 0.55, 1.65);
    market.demandByCategory[key] = Math.round(next * 1000) / 1000;
    market.historyByCategory[key].push(market.demandByCategory[key]);
    if (market.historyByCategory[key].length > HISTORY_DAYS) market.historyByCategory[key].shift();
    const saturation = market.saturationByCategory[key] * 0.6;
    market.saturationByCategory[key] = saturation < 0.01 ? 0 : Math.round(saturation * 1000) / 1000;
  }
  market.blackMarketHeat = Math.max(0, market.blackMarketHeat - 6);
}
