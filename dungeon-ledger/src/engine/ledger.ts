import type { ActionResult, GameState } from '../shared/types';
import { fail } from './util';

/**
 * Every intraday cash movement goes through `earn` / `spend`. Amounts are
 * integers and always mirrored in `todayTransactions`, which is what makes
 * `cashBefore + revenue.total - expenses.total === cashAfter` hold exactly.
 */
export type RevenueBucket =
  | 'marketSales'
  | 'blackMarketSales'
  | 'farmSales'
  | 'shopSales'
  | 'lootCash';
export type ExpenseBucket = 'repairs' | 'investments' | 'sideBusinessExpense';

export function earn(state: GameState, bucket: RevenueBucket, amount: number): number {
  const value = Math.max(0, Math.round(amount));
  state.cash += value;
  state.todayTransactions[bucket] += value;
  return value;
}

export function spend(state: GameState, bucket: ExpenseBucket, amount: number): number {
  const value = Math.max(0, Math.round(amount));
  state.cash -= value;
  state.todayTransactions[bucket] += value;
  return value;
}

export function spendSideBusiness(
  state: GameState,
  business: 'farm' | 'shop',
  amount: number,
): number {
  const value = spend(state, 'sideBusinessExpense', amount);
  state[business].totalExpense += value;
  return value;
}

/** Returns a failure when the player cannot pay, otherwise null. */
export function requireCash(state: GameState, amount: number): ActionResult | null {
  return state.cash >= amount
    ? null
    : fail(`資金が足りません（必要 ${amount} G／所持 ${state.cash} G）。`);
}

export function freshTransactions(dayStartCash: number): GameState['todayTransactions'] {
  return {
    dayStartCash,
    marketSales: 0,
    blackMarketSales: 0,
    farmSales: 0,
    shopSales: 0,
    lootCash: 0,
    repairs: 0,
    investments: 0,
    sideBusinessExpense: 0,
    highlights: [],
  };
}
