import { expect } from 'vitest';
import type { GameEngine } from '../../src/shared/api';
import type {
  DailyLedgerRecord,
  GameAction,
  GameState,
  ItemInstance,
  StaffMember,
  TrapType,
} from '../../src/shared/types';
import { createGameEngine } from '../../src/engine/createGameEngine';
import { createItem } from '../../src/engine/items';

/** Builds an engine from a tweaked initial state, going through the real save path. */
export function engineWith(mutate: (state: GameState) => void = () => {}, seed = 7): GameEngine {
  const engine = createGameEngine();
  engine.resetGame(seed);
  return patch(engine, mutate);
}

export function patch(engine: GameEngine, mutate: (state: GameState) => void): GameEngine {
  const save = JSON.parse(engine.exportSave()) as { state: GameState };
  mutate(save.state);
  const result = engine.importSave(JSON.stringify(save));
  expect(result.ok, result.message).toBe(true);
  return engine;
}

export function must(engine: GameEngine, action: GameAction): string {
  const result = engine.dispatch(action);
  expect(result.ok, `${action.type}: ${result.message}`).toBe(true);
  return result.message;
}

export function refused(engine: GameEngine, action: GameAction): string {
  const before = engine.getState();
  const result = engine.dispatch(action);
  expect(result.ok, `${action.type} should be refused`).toBe(false);
  expect(engine.getState()).toBe(before);
  return result.message;
}

export function addItem(
  state: GameState,
  templateId: string,
  overrides: Partial<ItemInstance>,
): ItemInstance {
  const item = createItem(state, templateId, overrides);
  state.inventory.push(item);
  return item;
}

export function setTrap(state: GameState, x: number, y: number, type: TrapType, durability = 100): void {
  state.dungeon.tiles[y][x].trap = { type, durability, maxDurability: 100, triggersTotal: 0 };
}

export function clearTraps(state: GameState): void {
  for (const tile of state.dungeon.tiles.flat()) tile.trap = null;
}

export function cloneStaff(source: StaffMember, overrides: Partial<StaffMember>): StaffMember {
  return { ...structuredClone(source), ...overrides };
}

/** Forces the coming raid to consist of exactly one enemy type. */
export function forceRaid(
  state: GameState,
  archetype: GameState['nextRaidForecast']['archetypes'][number],
  count = 1,
): void {
  state.nextRaidForecast = {
    isRaidDay: true,
    intensity: 'recon',
    raidName: 'test',
    estimatedCount: count,
    archetypes: [archetype],
  };
}

/** Starts the day, then swaps the generated wave for a controlled one. */
export function startWith(
  engine: GameEngine,
  archetype: GameState['nextRaidForecast']['archetypes'][number],
  count = 1,
): GameEngine {
  must(engine, { type: 'START_DAY' });
  return patch(engine, (state) => {
    state.battle!.spawnQueue = Array.from({ length: count }, (_, i) => ({
      archetype,
      spawnAtSeconds: 0.1 + i * 1.5,
    }));
    state.battle!.stats.totalEnemies = count;
  });
}

/** Steps like a UI would, until `done` or the time budget runs out. */
export function stepUntil(engine: GameEngine, done: (state: GameState) => boolean, maxSeconds = 120): boolean {
  for (let t = 0; t < maxSeconds; t += 0.05) {
    if (done(engine.getState())) return true;
    engine.stepBattle(0.05);
  }
  return done(engine.getState());
}

export function expectBalanced(record: DailyLedgerRecord): void {
  const { revenue, expenses } = record;
  expect(record.cashBefore + revenue.total - expenses.total).toBe(record.cashAfter);
  expect(revenue.total).toBe(
    revenue.lootCash + revenue.marketSales + revenue.blackMarketSales + revenue.farmSales + revenue.shopSales,
  );
  expect(expenses.total).toBe(
    expenses.facilityUpkeep +
      expenses.trapUpkeep +
      expenses.staffWages +
      expenses.repairs +
      expenses.investments +
      expenses.sideBusinessUpkeep +
      expenses.debtInterest,
  );
  expect(record.netProfit).toBe(revenue.total - expenses.total);
  expect(Number.isInteger(record.cashAfter)).toBe(true);
}

export function expectNoBadNumbers(value: unknown, path = 'state'): void {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error(`${path} is ${value}`);
  } else if (Array.isArray(value)) {
    value.forEach((entry, i) => expectNoBadNumbers(entry, `${path}[${i}]`));
  } else if (value && typeof value === 'object') {
    for (const [key, entry] of Object.entries(value)) expectNoBadNumbers(entry, `${path}.${key}`);
  }
}
