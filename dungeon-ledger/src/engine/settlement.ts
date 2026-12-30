import { ERA_DEFS, PROVISIONAL_CONFIG } from '../shared/config';
import type {
  ActionResult,
  BattleState,
  DailyLedgerRecord,
  GameState,
  MaterialType,
  SettlementBattleSummary,
} from '../shared/types';
import { applyBattleAftermath } from './battle';
import { computeFixedExpenses, facilityAssetValue, farmUpkeep, shopRent, tickMarket } from './economy';
import {
  damageFacility,
  dailyResearchPoints,
  repairAllTraps,
  syncCoreFacility,
  totalTrapRepairCost,
} from './facilities';
import { inventoryValue, normalPrice, removeItem, tickWorkshop } from './items';
import { freshTransactions, spend } from './ledger';
import { buildForecast, eraForDay, rollForecast } from './raids';
import { tickFarm, tickShop } from './sideBusiness';
import { ageStaff, grantXp, refillCandidates, updateMorale } from './staff';
import { fail, highlight, notify, ok } from './util';

const CANDIDATE_ROTATION_DAYS = 3;
const FACILITY_DAILY_WEAR = 1;
/** Looting on collapse: share of materials and number of best items taken. */
const PILLAGE_MATERIAL_RATIO = 0.25;
const PILLAGE_ITEMS = 2;

function summariseBattle(state: GameState, battle: BattleState): SettlementBattleSummary {
  const recovered = battle.lootDrops.filter((drop) => drop.collected);
  const recoveredMaterials: Partial<Record<MaterialType, number>> = {};
  for (const drop of recovered) {
    for (const [key, amount] of Object.entries(drop.materialGrant ?? {}) as Array<[MaterialType, number]>) {
      recoveredMaterials[key] = (recoveredMaterials[key] ?? 0) + amount;
    }
  }
  return {
    raidName: battle.raidName,
    intensity: battle.raidIntensity,
    defeated: battle.stats.defeated,
    totalEnemies: battle.stats.totalEnemies,
    escaped: battle.stats.escaped,
    coreDamage: battle.stats.coreDamage,
    cashLooted: battle.stats.cashLooted,
    recoveredItems: recovered.flatMap(({ itemInstance: item }) =>
      item
        ? [{ id: item.id, name: item.name, category: item.category, rarity: item.rarity, condition: item.condition }]
        : [],
    ),
    recoveredMaterials,
    trapsTriggered: battle.stats.trapsTriggered,
    estimatedTrapRepairCost: totalTrapRepairCost(state),
    bombardmentsBlocked: battle.stats.bombardmentsBlocked,
    bombardmentsHit: battle.stats.bombardmentsHit,
  };
}

function pillage(state: GameState): void {
  for (const key of Object.keys(state.materials) as MaterialType[]) {
    state.materials[key] -= Math.floor(state.materials[key] * PILLAGE_MATERIAL_RATIO);
  }
  const taken = state.inventory
    .filter((item) => !item.lockedByJobId && !item.equippedByStaffId && !item.listedInShopId)
    .sort((a, b) => normalPrice(state, b) - normalPrice(state, a))
    .slice(0, PILLAGE_ITEMS);
  for (const item of taken) removeItem(state, item);
  highlight(
    state,
    taken.length > 0
      ? `防衛崩壊：${taken.map((item) => `「${item.name}」`).join('')}と資材の一部を奪われた`
      : '防衛崩壊：資材の一部を奪われた',
  );
}

/**
 * Closes the books for the current day exactly once. Order matters: income and
 * production first, then fixed bills, then everything that prepares tomorrow.
 */
export function settleDay(state: GameState, coreLost: boolean): void {
  const battle = state.battle;
  if (battle) {
    applyBattleAftermath(state, battle, coreLost);
    for (const facility of state.facilities) {
      if (facility.type !== 'core') damageFacility(facility, FACILITY_DAILY_WEAR);
    }
  }
  if (coreLost) pillage(state);

  tickWorkshop(state);
  const research = dailyResearchPoints(state);
  if (research > 0) {
    state.researchPoints += research;
    highlight(state, `技術研究室が ${research} RP を生成`);
  }
  tickFarm(state);
  tickShop(state);

  const fixed = computeFixedExpenses(state);
  state.cash -= fixed.total;
  const tx = state.todayTransactions;
  const farmNet = tx.farmSales - farmUpkeep(state);
  const rent = shopRent(state);
  state.farm.totalExpense += farmUpkeep(state);
  state.shop.totalExpense += rent;
  state.farm.lastDayNet = farmNet;
  state.shop.lastDayNet = state.shop.lastDayRevenue - rent;

  const inDebt = state.cash < 0;
  state.debtDays = inDebt ? state.debtDays + 1 : 0;
  for (const member of state.staff) {
    if (member.assignment.kind === 'facility') grantXp(state, member, 5);
  }
  updateMorale(state, inDebt);
  ageStaff(state);

  const revenue = {
    lootCash: tx.lootCash,
    marketSales: tx.marketSales,
    blackMarketSales: tx.blackMarketSales,
    farmSales: tx.farmSales,
    shopSales: tx.shopSales,
    total: tx.lootCash + tx.marketSales + tx.blackMarketSales + tx.farmSales + tx.shopSales,
  };
  const sideBusinessUpkeep = tx.sideBusinessExpense + fixed.sideBusinessUpkeep;
  const expenses = {
    facilityUpkeep: fixed.facilityUpkeep,
    trapUpkeep: fixed.trapUpkeep,
    staffWages: fixed.staffWages,
    repairs: tx.repairs,
    investments: tx.investments,
    sideBusinessUpkeep,
    debtInterest: fixed.debtInterest,
    total: 0,
  };
  expenses.total =
    expenses.facilityUpkeep +
    expenses.trapUpkeep +
    expenses.staffWages +
    expenses.repairs +
    expenses.investments +
    expenses.sideBusinessUpkeep +
    expenses.debtInterest;
  state.lifetimeStats.totalRevenue += revenue.total;
  state.lifetimeStats.totalExpenses += expenses.total;

  const bankrupt =
    state.cash <= PROVISIONAL_CONFIG.bankruptDebtLimit ||
    state.debtDays > PROVISIONAL_CONFIG.maxDebtDaysBeforeBankrupt;
  if (bankrupt) highlight(state, '債務の返済見込みが立たず、砦は破産した');
  else if (inDebt) highlight(state, `現金がマイナス（債務 ${state.debtDays} 日目）`);

  const inventoryAssetValue = inventoryValue(state);
  const facilityValue = facilityAssetValue(state);
  tickMarket(state);
  state.nextRaidForecast = coreLost
    ? buildForecast(state.day + 1, 'none')
    : rollForecast(state, state.day + 1);

  const record: DailyLedgerRecord = {
    day: state.day,
    era: state.era,
    hadRaid: battle !== null,
    raidIntensity: battle ? battle.raidIntensity : 'none',
    cashBefore: tx.dayStartCash,
    cashAfter: state.cash,
    revenue,
    expenses,
    netProfit: revenue.total - expenses.total,
    inventoryAssetValue,
    facilityAssetValue: facilityValue,
    totalNetWorth: state.cash + inventoryAssetValue + facilityValue,
    battleSummary: battle ? summariseBattle(state, battle) : null,
    highlights: [...tx.highlights],
  };
  state.ledger.push(record);
  state.lastSettlement = record;
  // Bankruptcy is terminal, so it outranks a (recoverable) collapse.
  state.phase = bankrupt ? 'bankrupt' : coreLost ? 'collapsed' : 'settlement';
}

function advanceDay(state: GameState): void {
  state.day += 1;
  state.battle = null;
  state.phase = 'planning';
  state.todayTransactions = freshTransactions(state.cash);
  const era = eraForDay(state.day);
  if (era !== state.era) {
    state.era = era;
    notify(state, `${ERA_DEFS[era].name}に突入しました。${ERA_DEFS[era].description}`);
  }
  if ((state.day - 1) % CANDIDATE_ROTATION_DAYS === 0) refillCandidates(state);
}

export function finishSettlement(state: GameState, repairAll: boolean): ActionResult {
  if (state.phase !== 'settlement') return fail('決算中ではありません。');
  advanceDay(state);
  let message = `${state.day} 日目の準備を開始しました。`;
  // The books for yesterday are closed; repairs are booked to the new day.
  if (repairAll && totalTrapRepairCost(state) > 0) {
    const repaired = repairAllTraps(state);
    message += ` ${repaired.message}`;
    if (!repaired.ok) notify(state, repaired.message);
  }
  return ok(message);
}

export function emergencyRebuild(state: GameState): ActionResult {
  if (state.phase !== 'collapsed') return fail('緊急再建が必要な状況ではありません。');
  advanceDay(state);
  // Rebuilding is mandatory, so it may push the household into debt.
  spend(state, 'repairs', PROVISIONAL_CONFIG.emergencyRebuildCost);
  state.coreHp = Math.round(state.coreMaxHp * PROVISIONAL_CONFIG.emergencyRebuildHpRatio);
  syncCoreFacility(state);
  if (state.cash <= PROVISIONAL_CONFIG.bankruptDebtLimit) {
    state.phase = 'bankrupt';
    return ok('緊急再建費を賄えず、砦は破産しました。');
  }
  return ok(`蒼脈核を緊急再建しました（-${PROVISIONAL_CONFIG.emergencyRebuildCost} G）。`);
}
