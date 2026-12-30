import type { ActionResult, GameState, GoalMetric } from '../shared/types';
import { facilityAssetValue } from './economy';
import { bestFacility } from './facilities';
import { inventoryValue } from './items';
import { makeId } from './rng';
import { fail, notify, ok } from './util';

const MAX_GOALS = 12;
const METRICS: readonly GoalMetric[] = [
  'cash',
  'net_worth',
  'day',
  'workshop_level',
  'masterwork_sold',
  'defeated_enemies',
];

function measure(state: GameState, metric: GoalMetric): number {
  switch (metric) {
    case 'cash':
      return state.cash;
    case 'net_worth':
      return state.cash + inventoryValue(state) + facilityAssetValue(state);
    case 'day':
      return state.day;
    case 'workshop_level':
      return bestFacility(state, 'workshop')?.level ?? 0;
    case 'masterwork_sold':
      return state.lifetimeStats.masterworkSold;
    case 'defeated_enemies':
      return state.lifetimeStats.defeatedEnemies;
  }
}

/** Completion is sticky: reaching 1000 G once counts even if it is spent later. */
export function updateGoals(state: GameState): void {
  for (const goal of state.goals) {
    goal.currentValue = measure(state, goal.metric);
    if (!goal.completed && goal.currentValue >= goal.targetValue) {
      goal.completed = true;
      notify(state, `目標達成：「${goal.title}」`);
    }
  }
}

export function addGoal(
  state: GameState,
  title: string,
  metric: GoalMetric,
  targetValue: number,
): ActionResult {
  const name = title.trim().slice(0, 60);
  if (!name) return fail('目標名を入力してください。');
  if (!METRICS.includes(metric)) return fail('不明な指標です。');
  if (!Number.isFinite(targetValue) || targetValue <= 0) return fail('目標値は正の数で指定してください。');
  if (state.goals.length >= MAX_GOALS) return fail(`目標は ${MAX_GOALS} 件までです。`);
  state.goals.push({
    id: makeId(state, 'goal'),
    title: name,
    metric,
    targetValue: Math.round(targetValue),
    currentValue: 0,
    completed: false,
  });
  return ok(`目標「${name}」を追加しました。`);
}

export function removeGoal(state: GameState, goalId: string): ActionResult {
  if (!state.goals.some((goal) => goal.id === goalId)) return fail('目標が見つかりません。');
  state.goals = state.goals.filter((goal) => goal.id !== goalId);
  return ok('目標を削除しました。');
}
