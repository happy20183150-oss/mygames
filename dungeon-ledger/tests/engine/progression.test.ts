import { describe, expect, it } from 'vitest';
import { FACILITY_DEFS, PROVISIONAL_CONFIG } from '../../src/shared/config';
import type { GameState } from '../../src/shared/types';
import { createGameEngine } from '../../src/engine/createGameEngine';
import { addItem, cloneStaff, engineWith, expectBalanced, must, patch, refused } from './helpers';

const rich = (state: GameState): void => {
  state.cash = 5000;
  state.todayTransactions.dayStartCash = 5000;
};

function passCalmDay(engine: ReturnType<typeof createGameEngine>): void {
  patch(engine, (state) => {
    state.nextRaidForecast = { isRaidDay: false, intensity: 'none', raidName: '', estimatedCount: 0, archetypes: [] };
  });
  must(engine, { type: 'START_DAY' });
  expectBalanced(engine.getState().lastSettlement!);
  must(engine, { type: 'FINISH_SETTLEMENT' });
}

describe('dungeon layout', () => {
  it('starts with a 16×10 map, a direct route and the core recorded as a facility', () => {
    const { dungeon, facilities, phase, day } = engineWith().getState();
    expect([dungeon.width, dungeon.height, dungeon.tiles.length, dungeon.tiles[0].length]).toEqual([16, 10, 10, 16]);
    expect(dungeon.entrance).toEqual({ x: 0, y: 5 });
    expect(dungeon.core).toEqual({ x: 13, y: 5 });
    expect(facilities.map((facility) => facility.type)).toEqual(['core', 'workshop', 'warehouse']);
    expect([phase, day]).toEqual(['planning', 1]);
    const path = engineWith().getPreviewPath();
    expect(path[0]).toEqual(dungeon.entrance);
    expect(path.at(-1)).toEqual(dungeon.core);
    expect(path).toHaveLength(14);
  });

  it('refuses to seal the core but allows a facility when a detour exists', () => {
    const engine = engineWith(rich);
    expect(refused(engine, { type: 'BUILD_FACILITY', x: 10, y: 5, facilityType: 'barracks' })).toContain('経路');
    // (7,5) has the side cavern as a bypass.
    must(engine, { type: 'BUILD_FACILITY', x: 7, y: 5, facilityType: 'barracks' });
    expect(engine.getPreviewPath()).toContainEqual({ x: 7, y: 4 });
    // Now the cavern is the only way through.
    refused(engine, { type: 'BUILD_FACILITY', x: 7, y: 4, facilityType: 'barracks' });
  });

  it('routes around barricades when a cheap detour exists', () => {
    const engine = engineWith(rich);
    must(engine, { type: 'PLACE_BARRICADE', x: 7, y: 5 });
    expect(engine.getPreviewPath()).not.toContainEqual({ x: 7, y: 5 });
    must(engine, { type: 'PLACE_BARRICADE', x: 10, y: 5 });
    expect(engine.getPreviewPath()).toContainEqual({ x: 10, y: 5 });
  });

  it('validates excavation, trap placement and demolition', () => {
    const engine = engineWith(rich);
    refused(engine, { type: 'EXCAVATE_TILE', x: 14, y: 0 });
    refused(engine, { type: 'EXCAVATE_TILE', x: 99, y: -1 });
    must(engine, { type: 'EXCAVATE_TILE', x: 2, y: 4 });
    refused(engine, { type: 'PLACE_TRAP', x: 4, y: 5, trapType: 'spike_trap' });
    refused(engine, { type: 'PLACE_TRAP', x: 5, y: 5, trapType: 'shock_coil' });
    must(engine, { type: 'PLACE_TRAP', x: 2, y: 4, trapType: 'dart_turret' });
    must(engine, { type: 'DEMOLISH_TILE', x: 2, y: 4 });
    expect(engine.getState().dungeon.tiles[4][2].trap).toBeNull();
    refused(engine, { type: 'DEMOLISH_TILE', x: 13, y: 5 });
    refused(engine, { type: 'DEMOLISH_TILE', x: 0, y: 5 });
  });
});

describe('staff', () => {
  it('levels up along aptitude and growth focus', () => {
    const grow = (focus: 'ace_combat' | 'appraiser') => {
      const engine = engineWith(rich);
      must(engine, { type: 'SET_STAFF_GROWTH_FOCUS', staffId: 'staff_johan', focus });
      for (let i = 0; i < 15; i++) must(engine, { type: 'TRAIN_STAFF', staffId: 'staff_johan' });
      return engine.getState().staff.find((member) => member.id === 'staff_johan')!;
    };
    const ace = grow('ace_combat');
    const appraiser = grow('appraiser');
    expect(ace.level).toBeGreaterThan(3);
    expect(ace.xp).toBeLessThan(ace.xpToNext);
    expect(ace.stats.combat).toBeGreaterThan(appraiser.stats.combat);
    expect(appraiser.stats.appraise).toBeGreaterThan(ace.stats.appraise);
    expect(ace.dailyWage).toBe(18 + ace.level - 1);
  });

  it('hires, equips exclusively and cleans up references on dismissal', () => {
    const engine = engineWith((state) => {
      rich(state);
      addItem(state, 'iron_blade', { id: 'blade' });
    });
    const candidate = engine.getState().candidates[0];
    must(engine, { type: 'HIRE_STAFF', candidateId: candidate.id });
    expect(engine.getState().candidates).toHaveLength(3);
    const hired = engine.getState().staff.at(-1)!;
    must(engine, { type: 'EQUIP_ITEM', staffId: hired.id, itemId: 'blade', slot: 'weapon' });
    refused(engine, { type: 'EQUIP_ITEM', staffId: hired.id, itemId: 'blade', slot: 'armor' });
    must(engine, { type: 'EQUIP_ITEM', staffId: 'staff_johan', itemId: 'blade', slot: 'weapon' });
    expect(engine.getState().staff.find((member) => member.id === hired.id)!.equippedWeaponId).toBeNull();
    must(engine, { type: 'DISMISS_STAFF', staffId: 'staff_johan' });
    expect(engine.getState().inventory.find((item) => item.id === 'blade')!.equippedByStaffId).toBeUndefined();
    refused(engine, { type: 'DISMISS_STAFF', staffId: 'staff_karen' });
    refused(engine, { type: 'ASSIGN_STAFF', staffId: hired.id, assignment: { kind: 'tile', x: 0, y: 0 } });
    refused(engine, { type: 'ASSIGN_STAFF', staffId: hired.id, assignment: { kind: 'shop' } });
  });

  it('retires hired veterans with a mentor bonus but keeps the family head', () => {
    const engine = engineWith((state) => {
      rich(state);
      state.staff[0].ageDays = 200;
      state.staff[1].ageDays = 39;
      state.staff.push(cloneStaff(state.staff[1], { id: 'heir', name: 'heir', ageDays: 0, assignment: { kind: 'idle' } }));
    });
    const heirBefore = engine.getState().staff[2];
    passCalmDay(engine);
    const state = engine.getState();
    expect(state.staff.map((member) => member.id)).toEqual(['staff_karen', 'heir']);
    expect(state.staff[0].careerStage).toBe('veteran');
    expect(state.lifetimeStats.retirements).toBe(1);
    const heir = state.staff[1];
    expect(heir.level > heirBefore.level || heir.xp > heirBefore.xp).toBe(true);
  });
});

describe('facilities and technology', () => {
  it('upgrades raise capability and upkeep together', () => {
    const engine = engineWith(rich);
    const workshop = () => engine.getState().facilities.find((facility) => facility.type === 'workshop')!;
    const before = workshop();
    must(engine, { type: 'UPGRADE_FACILITY', facilityId: before.id });
    const after = workshop();
    expect(engine.getState().cash).toBe(5000 - FACILITY_DEFS.workshop.upgradeBaseCost);
    for (const key of ['level', 'maxDurability', 'productionCapacity', 'efficiency', 'dailyUpkeep'] as const) {
      expect(after[key], key).toBeGreaterThan(before[key]);
    }
    expect(engine.getState().goals.find((goal) => goal.metric === 'workshop_level')!.completed).toBe(true);
    for (let i = 0; i < 3; i++) {
      patch(engine, rich);
      must(engine, { type: 'UPGRADE_FACILITY', facilityId: before.id });
    }
    refused(engine, { type: 'UPGRADE_FACILITY', facilityId: before.id });
  });

  it('limits concurrent jobs to workshop capacity', () => {
    const engine = engineWith((state) => {
      rich(state);
      for (const id of ['a', 'b', 'c']) addItem(state, 'iron_blade', { id, condition: 40 });
    });
    must(engine, { type: 'START_WORKSHOP_JOB', itemId: 'a', kind: 'repair' });
    must(engine, { type: 'START_WORKSHOP_JOB', itemId: 'b', kind: 'research' });
    refused(engine, { type: 'START_WORKSHOP_JOB', itemId: 'c', kind: 'repair' });
    passCalmDay(engine);
    const state = engine.getState();
    expect(state.inventory.find((item) => item.id === 'a')!.condition).toBeGreaterThan(85);
    expect(state.inventory.some((item) => item.id === 'b')).toBe(false);
    expect(state.researchPoints).toBeGreaterThan(0);
  });

  it('enforces research prerequisites and applies unlock effects', () => {
    const engine = engineWith((state) => { rich(state); state.researchPoints = 200; });
    refused(engine, { type: 'UNLOCK_TECH', techId: 'shock_engineering' });
    must(engine, { type: 'UNLOCK_TECH', techId: 'reinforced_traps' });
    expect(engine.getState().dungeon.tiles[5][4].trap!.maxDurability).toBe(125);
    must(engine, { type: 'UNLOCK_TECH', techId: 'shock_engineering' });
    must(engine, { type: 'PLACE_TRAP', x: 5, y: 5, trapType: 'shock_coil' });
    must(engine, { type: 'UNLOCK_TECH', techId: 'supply_chain' });
    expect(engine.getFinancialForecast().facilityUpkeep).toBe(Math.round(16 * 0.88));
    must(engine, { type: 'EXCAVATE_TILE', x: 7, y: 3 });
    must(engine, { type: 'BUILD_FACILITY', x: 7, y: 3, facilityType: 'research_lab' });
    const points = engine.getState().researchPoints;
    passCalmDay(engine);
    expect(engine.getState().researchPoints).toBeGreaterThan(points);
  });

  it('advances eras on schedule', () => {
    const engine = engineWith((state) => { rich(state); state.day = 6; });
    passCalmDay(engine);
    expect(engine.getState().era).toBe(2);
    patch(engine, (state) => { state.day = 14; });
    passCalmDay(engine);
    expect(engine.getState().era).toBe(3);
  });

  it('lets the player provoke a recon raid on a calm day', () => {
    const engine = engineWith((state) => {
      state.nextRaidForecast = { isRaidDay: false, intensity: 'none', raidName: '', estimatedCount: 0, archetypes: [] };
    });
    must(engine, { type: 'START_DAY', provokeRaid: true });
    expect(engine.getState().phase).toBe('battle');
    engine.skipToSettlement();
    expect(engine.getState().lastSettlement!.raidIntensity).toBe('recon');
  });
});

describe('farm side business', () => {
  it('runs the compost → plant → harvest → sell loop and exhausts the soil', () => {
    const engine = engineWith(rich);
    must(engine, { type: 'UNLOCK_FARM_PLOT' });
    const plot = () => engine.getState().farm.plots[0];
    refused(engine, { type: 'PLANT_CROP', plotId: plot().id, cropType: 'azure_bloom' });
    const cash = engine.getState().cash;
    const soil = plot().soilQuality;
    must(engine, { type: 'IMPROVE_PLOT_SOIL', plotId: plot().id, useCompost: true });
    must(engine, { type: 'IMPROVE_PLOT_SOIL', plotId: plot().id, useCompost: true });
    expect(engine.getState().cash).toBe(cash);
    expect(engine.getState().materials.ration_scraps).toBe(0);
    refused(engine, { type: 'IMPROVE_PLOT_SOIL', plotId: plot().id, useCompost: true });
    expect(plot().soilQuality).toBeGreaterThan(soil);
    must(engine, { type: 'PLANT_CROP', plotId: plot().id, cropType: 'ironroot' });
    refused(engine, { type: 'HARVEST_PLOT', plotId: plot().id });
    for (let i = 0; i < 3; i++) passCalmDay(engine);
    const fertile = plot().soilQuality;
    must(engine, { type: 'HARVEST_PLOT', plotId: plot().id });
    expect(plot().soilQuality).toBeLessThan(fertile);
    const crop = engine.getState().inventory.find((item) => item.category === 'crop')!;
    must(engine, { type: 'SELL_ITEM', itemId: crop.id, channel: 'normal' });
    expect(engine.getState().todayTransactions.farmSales).toBeGreaterThan(0);
    expect(engine.getState().farm.totalRevenue).toBe(engine.getState().todayTransactions.farmSales);
  });

  it('charges for breeding whether or not it succeeds', () => {
    const outcomes = { success: 0, failure: 0 };
    for (let seed = 1; seed <= 40; seed++) {
      const engine = engineWith(rich, seed);
      must(engine, { type: 'UNLOCK_FARM_PLOT' });
      const cash = engine.getState().cash;
      must(engine, { type: 'BREED_CROP', cropType: 'ironroot' });
      expect(engine.getState().cash).toBe(cash - PROVISIONAL_CONFIG.farmBreedCost);
      if (engine.getState().farm.strainGrades.ironroot === 2) outcomes.success += 1;
      else outcomes.failure += 1;
    }
    expect(outcomes.success).toBeGreaterThan(3);
    expect(outcomes.failure).toBeGreaterThan(outcomes.success);
  });
});

describe('shop side business', () => {
  const openWithStock = (markup: number, seed: number) => {
    const engine = engineWith((state) => {
      rich(state);
      for (let i = 0; i < 8; i++) addItem(state, 'field_kit_goods', { id: `kit${i}`, appraised: true });
    }, seed);
    must(engine, { type: 'OPEN_SHOP', locationId: 'frontier_post' });
    for (let i = 0; i < 8; i++) must(engine, { type: 'LIST_SHOP_ITEM', itemId: `kit${i}`, markupPercent: markup });
    return engine;
  };

  it('validates listings and locks listed goods', () => {
    const engine = openWithStock(10, 1);
    const listing = engine.getState().shop.listings[0];
    expect(listing.askingPrice).toBe(Math.round(listing.baseMarketPrice * 1.1));
    refused(engine, { type: 'LIST_SHOP_ITEM', itemId: 'kit0', markupPercent: 0 });
    must(engine, { type: 'UNLIST_SHOP_ITEM', listingId: listing.id });
    refused(engine, { type: 'LIST_SHOP_ITEM', itemId: 'kit0', markupPercent: 41 });
    refused(engine, { type: 'LIST_SHOP_ITEM', itemId: 'kit0', markupPercent: -21 });
    refused(engine, { type: 'LIST_SHOP_ITEM', itemId: 'kit0', markupPercent: Number.NaN });
    must(engine, { type: 'CHANGE_SHOP_LOCATION', locationId: 'military_road' });
    expect(engine.getFinancialForecast().sideBusinessUpkeep).toBe(48);
  });

  it('sells less at a steep markup and books sales and rent in the ledger', () => {
    const sales = { fair: 0, steep: 0 };
    for (let seed = 1; seed <= 15; seed++) {
      for (const [key, markup] of [['fair', 0], ['steep', 40]] as const) {
        const engine = openWithStock(markup, seed);
        passCalmDay(engine);
        const { shop, lastSettlement } = engine.getState();
        expect(lastSettlement!.revenue.shopSales).toBe(shop.lastDayRevenue);
        expect(shop.lastDayNet).toBe(shop.lastDayRevenue - 22);
        expect(shop.listings).toHaveLength(8 - shop.lastDaySalesCount);
        expect(lastSettlement!.expenses.sideBusinessUpkeep).toBe(PROVISIONAL_CONFIG.shopOpenCost + 22);
        sales[key] += shop.lastDaySalesCount;
      }
    }
    expect(sales.fair).toBeGreaterThan(sales.steep * 2);
  });

  it('crafts from crops and materials', () => {
    const engine = engineWith((state) => {
      rich(state);
      state.shop.isOpen = true;
      addItem(state, 'shadow_moss_bundle', { id: 'moss' });
    });
    const timber = engine.getState().materials.timber_stone;
    must(engine, { type: 'CRAFT_SHOP_PRODUCT', recipeId: 'herbal_salve' });
    const state = engine.getState();
    expect(state.inventory.some((item) => item.id === 'moss')).toBe(false);
    expect(state.inventory.at(-1)!.templateId).toBe('herbal_salve_goods');
    expect(state.materials.timber_stone).toBe(timber - 1);
    refused(engine, { type: 'CRAFT_SHOP_PRODUCT', recipeId: 'herbal_salve' });
  });
});

describe('goals', () => {
  it('tracks custom goals and keeps completion sticky', () => {
    const engine = engineWith(rich);
    must(engine, { type: 'ADD_GOAL', title: '貯蓄', metric: 'cash', targetValue: 5000 });
    expect(engine.getState().goals.at(-1)!.completed).toBe(true);
    must(engine, { type: 'BUY_MATERIAL', material: 'iron_scrap', amount: 1 });
    expect(engine.getState().goals.at(-1)!.completed).toBe(true);
    refused(engine, { type: 'ADD_GOAL', title: ' ', metric: 'cash', targetValue: 1 });
    must(engine, { type: 'REMOVE_GOAL', goalId: engine.getState().goals[0].id });
    must(engine, { type: 'CLEAR_NOTIFICATION' });
    expect(engine.getState().notifications).toEqual([]);
  });
});

describe('persistence', () => {
  it('round-trips exactly, even mid-battle, and continues identically', () => {
    const original = engineWith(rich);
    must(original, { type: 'UNLOCK_FARM_PLOT' });
    must(original, { type: 'START_DAY' });
    for (let i = 0; i < 200; i++) original.stepBattle(0.05);
    const save = original.exportSave();
    const restored = createGameEngine(save);
    expect(restored.getState()).toStrictEqual(original.getState());
    for (const engine of [original, restored]) {
      engine.skipToSettlement();
      must(engine, { type: 'FINISH_SETTLEMENT', repairAllTraps: true });
      must(engine, { type: 'START_DAY' });
      engine.skipToSettlement();
    }
    expect(restored.getState()).toStrictEqual(original.getState());
  });

  it('rejects malformed saves without touching the current game', () => {
    const engine = engineWith();
    const before = engine.getState();
    const good = JSON.parse(engine.exportSave()) as { version: number; state: GameState };
    const broken: Array<[string, (save: typeof good) => void]> = [
      ['version', (save) => { save.version = 99; }],
      ['cash', (save) => { save.state.cash = null as unknown as number; }],
      ['grid', (save) => { save.state.dungeon.tiles.pop(); }],
      ['row', (save) => { save.state.dungeon.tiles[2].pop(); }],
      ['sealed core', (save) => { save.state.dungeon.tiles[5][10].kind = 'rock'; }],
      ['staff', (save) => { delete (save.state as Partial<GameState>).staff; }],
      ['item', (save) => { save.state.inventory[0].templateId = 'constructor'; }],
      ['battle', (save) => { save.state.phase = 'battle'; }],
    ];
    for (const [label, corrupt] of broken) {
      const copy = structuredClone(good);
      corrupt(copy);
      expect(engine.importSave(JSON.stringify(copy)).ok, label).toBe(false);
    }
    for (const junk of ['', 'not json', 'null', '[]', '{}', '{"version":1}']) {
      expect(engine.importSave(junk).ok).toBe(false);
    }
    expect(engine.getState()).toBe(before);
    const fallback = createGameEngine('garbage').getState();
    expect(fallback.day).toBe(1);
    expect(fallback.notifications).toHaveLength(1);
  });
});
