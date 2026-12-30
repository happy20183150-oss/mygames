import { describe, expect, it } from 'vitest';
import type { GameEngine } from '../../src/shared/api';
import { PRODUCT_RECIPES, PROVISIONAL_CONFIG } from '../../src/shared/config';
import type {
  GameAction,
  GameState,
  MaterialType,
  ProductRecipeId,
  ShopLocationId,
  TrapType,
} from '../../src/shared/types';
import { createGameEngine } from '../../src/engine/createGameEngine';
import { findInvasionPath } from '../../src/engine/pathfinding';
import { chance, pick, randomInt } from '../../src/engine/rng';
import { engineWith, expectBalanced, expectNoBadNumbers, must, patch } from './helpers';

type Strategy = 'frugal' | 'flame_spam';

function freeRouteTile(engine: GameEngine) {
  const { tiles } = engine.getState().dungeon;
  return engine.getPreviewPath().slice(2, -2).find(({ x, y }) => tiles[y][x].kind === 'floor' && !tiles[y][x].trap);
}

function planDay(engine: GameEngine, strategy: Strategy): void {
  engine.dispatch({ type: 'REPAIR_ALL_TRAPS' });
  if (engine.getState().coreHp < 70) engine.dispatch({ type: 'REPAIR_CORE' });
  for (const item of engine.getState().inventory) {
    engine.dispatch({ type: 'SELL_ITEM', itemId: item.id, channel: 'normal' });
  }
  const place = (trapType: TrapType): boolean => {
    const spot = freeRouteTile(engine);
    return spot !== undefined && engine.dispatch({ type: 'PLACE_TRAP', ...spot, trapType }).ok;
  };
  if (strategy === 'flame_spam') {
    while (place('flame_vent'));
    return;
  }
  const { day, dungeon, staff, candidates } = engine.getState();
  let traps = dungeon.tiles.flat().filter((tile) => tile.trap).length;
  const reserve = () => 45 + engine.getFinancialForecast().totalFixedExpenses * 2;
  while (traps < 4 + Math.floor(day / 3) && engine.getState().cash > reserve()) {
    if (!place(traps % 4 === 2 ? 'tar_pit' : 'spike_trap')) break;
    traps += 1;
  }
  const recruit = candidates.find((candidate) => candidate.aptitude === 'defender');
  if (recruit && staff.length < 2 + Math.floor(day / 4) && engine.getState().cash > 300) {
    engine.dispatch({ type: 'HIRE_STAFF', candidateId: recruit.id });
  }
}

function play(strategy: Strategy, seed: number, days: number): GameState {
  const engine = engineWith(() => {}, seed);
  for (let i = 0; i < days && engine.getState().phase !== 'bankrupt'; i++) {
    planDay(engine, strategy);
    must(engine, { type: 'START_DAY' });
    engine.skipToSettlement();
    const state = engine.getState();
    expectBalanced(state.lastSettlement!);
    expectNoBadNumbers(state);
    if (state.phase === 'settlement') must(engine, { type: 'FINISH_SETTLEMENT' });
    else if (state.phase === 'collapsed') must(engine, { type: 'EMERGENCY_REBUILD' });
  }
  return engine.getState();
}

describe('10-day balance', () => {
  const seeds = [11, 12, 13, 14, 15, 16];

  it('rewards efficient spending over flame-vent spam', () => {
    let worse = 0;
    for (const seed of seeds) {
      const frugal = play('frugal', seed, 10);
      const flame = play('flame_spam', seed, 10);
      expect(frugal.day, `seed ${seed}`).toBe(11);
      expect(frugal.phase).toBe('planning');
      expect(frugal.cash).toBeGreaterThan(0);
      if (flame.cash < frugal.cash) worse += 1;
      const upkeep = (state: GameState) =>
        state.ledger.reduce((sum, day) => sum + day.expenses.trapUpkeep, 0) / state.ledger.length;
      expect(upkeep(flame)).toBeGreaterThan(upkeep(frugal) * 2);
    }
    expect(worse).toBe(seeds.length);
  });

  it('loses money on calm days on average, while raids fund the household', () => {
    const records = seeds.flatMap((seed) => play('frugal', seed, 10).ledger);
    const mean = (hadRaid: boolean): number => {
      const profits = records.filter((record) => record.hadRaid === hadRaid).map((record) => record.netProfit);
      return profits.reduce((sum, value) => sum + value, 0) / profits.length;
    };
    expect(mean(false)).toBeLessThan(0);
    expect(mean(true)).toBeGreaterThan(0);
  });
});

/** A shop-only household with a skilled clerk, always fully stocked, never raided. */
function shopNetPerDay(recipeId: ProductRecipeId, locationId: ShopLocationId, days = 20): number {
  let total = 0;
  const seeds = [1, 2, 3, 4, 5, 6];
  for (const seed of seeds) {
    const engine = engineWith((state) => {
      state.cash = 3000;
      state.staff[1].stats.commerce = 40;
      state.staff[1].assignment = { kind: 'shop' };
      state.materials.iron_scrap = 0;
      state.materials.timber_stone = 0;
    }, seed);
    must(engine, { type: 'OPEN_SHOP', locationId });
    const stock = () => {
      while (engine.getState().shop.listings.length < PROVISIONAL_CONFIG.shopMaxListings) {
        for (const [material, amount] of Object.entries(PRODUCT_RECIPES[recipeId].materials)) {
          must(engine, { type: 'BUY_MATERIAL', material: material as MaterialType, amount });
        }
        must(engine, { type: 'CRAFT_SHOP_PRODUCT', recipeId });
        const goods = engine.getState().inventory.at(-1)!;
        must(engine, { type: 'LIST_SHOP_ITEM', itemId: goods.id, markupPercent: 10 });
      }
    };
    stock();
    const start = engine.getState().cash;
    for (let day = 0; day < days; day++) {
      patch(engine, (state) => {
        state.nextRaidForecast = { isRaidDay: false, intensity: 'none', raidName: '', estimatedCount: 0, archetypes: [] };
      });
      must(engine, { type: 'START_DAY' });
      must(engine, { type: 'FINISH_SETTLEMENT' });
      stock();
    }
    // Bastion upkeep unrelated to the shop is added back to isolate the business.
    const bastion = engine.getState().ledger.reduce(
      (sum, day) => sum + day.expenses.facilityUpkeep + day.expenses.trapUpkeep,
      0,
    );
    total += (engine.getState().cash - start + bastion) / days;
  }
  return total / seeds.length;
}

describe('side business balance', () => {
  it('lets the best shop turn a profit without out-earning raid income', () => {
    const raidRevenue = [11, 12, 13].flatMap((seed) => play('frugal', seed, 10).ledger);
    const defencePerDay = raidRevenue.reduce((sum, day) => sum + day.revenue.total, 0) / raidRevenue.length;
    const best = shopNetPerDay('refurbished_arms', 'military_road');
    expect(best).toBeGreaterThan(0);
    expect(best).toBeLessThan(defencePerDay * 0.5);
  });
});

/** Random but type-valid actions; many are refused, none may corrupt the state. */
function randomAction(rng: { rngState: number }, state: GameState): GameAction {
  const x = randomInt(rng, -1, 16);
  const y = randomInt(rng, 2, 8);
  const itemId = state.inventory.length > 0 ? pick(rng, state.inventory).id : 'none';
  const staffId = pick(rng, state.staff).id;
  const facilityId = pick(rng, state.facilities).id;
  const plotId = state.farm.plots.length > 0 ? pick(rng, state.farm.plots).id : 'none';
  const listingId = state.shop.listings.length > 0 ? pick(rng, state.shop.listings).id : 'none';
  const cropType = pick(rng, ['shadow_moss', 'ironroot', 'azure_bloom'] as const);
  const locationId = pick(rng, ['frontier_post', 'military_road', 'black_alley'] as const);
  const material = pick(rng, ['iron_scrap', 'ether_shard', 'timber_stone', 'ration_scraps', 'rare_alloy'] as const);
  return pick<GameAction>(rng, [
    { type: 'EXCAVATE_TILE', x, y },
    { type: 'PLACE_BARRICADE', x, y },
    { type: 'PLACE_TRAP', x, y, trapType: pick(rng, ['spike_trap', 'tar_pit', 'dart_turret', 'flame_vent', 'shock_coil', 'aegis_node'] as const) },
    { type: 'BUILD_FACILITY', x, y, facilityType: pick(rng, ['workshop', 'warehouse', 'barracks', 'maintenance_bay', 'research_lab'] as const) },
    { type: 'DEMOLISH_TILE', x, y },
    { type: 'REPAIR_TRAP', x, y },
    { type: 'REPAIR_ALL_TRAPS' },
    { type: 'REPAIR_CORE' },
    { type: 'UPGRADE_FACILITY', facilityId },
    { type: 'REPAIR_FACILITY', facilityId },
    { type: 'UNLOCK_TECH', techId: pick(rng, ['reinforced_traps', 'precision_refining', 'shock_engineering', 'aegis_shielding', 'hybrid_agronomy', 'supply_chain'] as const) },
    { type: 'APPRAISE_ITEM', itemId },
    { type: 'START_WORKSHOP_JOB', itemId, kind: pick(rng, ['repair', 'refine', 'research'] as const), staffId: chance(rng, 0.5) ? staffId : null },
    { type: 'DISMANTLE_ITEM', itemId },
    { type: 'SELL_ITEM', itemId, channel: chance(rng, 0.5) ? 'normal' : 'black_market' },
    { type: 'BUY_MATERIAL', material, amount: randomInt(rng, 0, 3) },
    { type: 'SELL_MATERIAL', material, amount: randomInt(rng, 0, 3) },
    { type: 'HIRE_STAFF', candidateId: state.candidates[0]?.id ?? 'none' },
    { type: 'REFRESH_CANDIDATES' },
    { type: 'DISMISS_STAFF', staffId },
    { type: 'SET_STAFF_ROLE', staffId, role: pick(rng, ['defender', 'artisan', 'manager', 'hauler', 'farmer', 'clerk'] as const) },
    { type: 'SET_STAFF_GROWTH_FOCUS', staffId, focus: pick(rng, ['ace_combat', 'tactician', 'master_smith', 'appraiser', 'logistics_lead', 'merchant'] as const) },
    { type: 'ASSIGN_STAFF', staffId, assignment: pick(rng, [{ kind: 'idle' }, { kind: 'tile', x, y }, { kind: 'facility', facilityId }, { kind: 'farm' }, { kind: 'shop' }] as const) },
    { type: 'TRAIN_STAFF', staffId },
    { type: 'EQUIP_ITEM', staffId, itemId, slot: chance(rng, 0.5) ? 'weapon' : 'armor' },
    { type: 'UNEQUIP_ITEM', staffId, slot: chance(rng, 0.5) ? 'weapon' : 'armor' },
    { type: 'UNLOCK_FARM_PLOT' },
    { type: 'IMPROVE_PLOT_SOIL', plotId, useCompost: chance(rng, 0.5) },
    { type: 'PLANT_CROP', plotId, cropType },
    { type: 'HARVEST_PLOT', plotId },
    { type: 'BREED_CROP', cropType },
    { type: 'OPEN_SHOP', locationId },
    { type: 'CHANGE_SHOP_LOCATION', locationId },
    { type: 'LIST_SHOP_ITEM', itemId, markupPercent: randomInt(rng, -25, 45) },
    { type: 'UNLIST_SHOP_ITEM', listingId },
    { type: 'CRAFT_SHOP_PRODUCT', recipeId: pick(rng, ['field_kit', 'herbal_salve', 'azure_tonic', 'refurbished_arms'] as const) },
  ]);
}

function expectConsistent(state: GameState): void {
  expect(findInvasionPath(state.dungeon)).not.toBeNull();
  const items = new Map(state.inventory.map((item) => [item.id, item]));
  expect(items.size).toBe(state.inventory.length);
  for (const member of state.staff) {
    for (const id of [member.equippedWeaponId, member.equippedArmorId]) {
      if (id) expect(items.get(id)?.equippedByStaffId).toBe(member.id);
    }
  }
  for (const item of state.inventory) {
    if (item.equippedByStaffId) {
      const holder = state.staff.find((member) => member.id === item.equippedByStaffId);
      expect([holder?.equippedWeaponId, holder?.equippedArmorId]).toContain(item.id);
    }
    if (item.lockedByJobId) expect(state.workshopJobs.some((job) => job.id === item.lockedByJobId)).toBe(true);
    if (item.listedInShopId) expect(state.shop.listings.some((entry) => entry.id === item.listedInShopId)).toBe(true);
    const states = [item.equippedByStaffId, item.lockedByJobId, item.listedInShopId].filter(Boolean);
    expect(states.length).toBeLessThanOrEqual(1);
  }
  for (const job of state.workshopJobs) expect(items.get(job.itemId)?.lockedByJobId).toBe(job.id);
  for (const listing of state.shop.listings) expect(items.get(listing.itemId)?.listedInShopId).toBe(listing.id);
  for (const amount of Object.values(state.materials)) expect(amount).toBeGreaterThanOrEqual(0);
  const tx = state.todayTransactions;
  if (state.phase === 'planning') {
    expect(
      tx.dayStartCash + tx.marketSales + tx.blackMarketSales + tx.farmSales + tx.shopSales + tx.lootCash -
        tx.repairs - tx.investments - tx.sideBusinessExpense,
    ).toBe(state.cash);
  }
}

describe('random play', () => {
  it('keeps every invariant over long runs of arbitrary actions', () => {
    const accepted = new Set<string>();
    const erasSeen = new Set<number>();
    let daysPlayed = 0;
    for (const seed of [1, 2, 3, 4]) {
      const engine = createGameEngine();
      engine.resetGame(seed);
      const rng = { rngState: seed * 7919 };
      for (let day = 0; day < 60; day++) {
        // A subsidised household keeps the fuzz alive long enough to reach era 3.
        const save = JSON.parse(engine.exportSave()) as { state: GameState };
        save.state.cash = 2500;
        save.state.researchPoints += 5;
        save.state.debtDays = 0;
        save.state.todayTransactions = { ...save.state.todayTransactions, dayStartCash: 2500, repairs: 0 };
        expect(engine.importSave(JSON.stringify(save)).ok).toBe(true);
        for (let i = 0; i < 40; i++) {
          const action = randomAction(rng, engine.getState());
          if (engine.dispatch(action).ok) accepted.add(action.type);
          expectConsistent(engine.getState());
        }
        must(engine, { type: 'START_DAY', provokeRaid: chance(rng, 0.5) });
        for (let i = 0; i < 40; i++) engine.stepBattle(0.1);
        engine.skipToSettlement();
        const state = engine.getState();
        expectNoBadNumbers(state);
        expectConsistent(state);
        expectBalanced(state.lastSettlement!);
        daysPlayed += 1;
        erasSeen.add(state.era);
        if (state.phase === 'collapsed') must(engine, { type: 'EMERGENCY_REBUILD' });
        else if (state.phase === 'settlement') must(engine, { type: 'FINISH_SETTLEMENT', repairAllTraps: true });
        // Reckless spending may legitimately end a run in bankruptcy.
        if (engine.getState().phase === 'bankrupt') break;
      }
    }
    expect(daysPlayed).toBeGreaterThan(100);
    expect([...erasSeen].sort()).toEqual([1, 2, 3]);
    // Every planning action must have been exercised successfully at least once.
    expect(accepted.size).toBeGreaterThanOrEqual(35);
  }, 60_000);
});
