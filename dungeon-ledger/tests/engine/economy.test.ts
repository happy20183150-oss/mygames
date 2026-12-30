import { describe, expect, it } from 'vitest';
import { ITEM_TEMPLATES, PRODUCT_RECIPES, PROVISIONAL_CONFIG } from '../../src/shared/config';
import type { ItemInstance, ItemRarity, MaterialType } from '../../src/shared/types';
import { addItem, engineWith, expectBalanced, must, patch, refused } from './helpers';

const calm = { isRaidDay: false, intensity: 'none', raidName: '静穏日', estimatedCount: 0, archetypes: [] } as const;

describe('item valuation', () => {
  it('makes low-potential refining a loss for every workable template, tier and market', () => {
    const ids: string[] = [];
    const engine = engineWith((state) => {
      state.unlockedTechs = ['precision_refining', 'supply_chain'];
      for (const key of ['weapon', 'armor', 'relic'] as const) state.market.demandByCategory[key] = 1.65;
      state.materials.iron_scrap = 99;
      state.materials.timber_stone = 99;
      state.materials.ether_shard = 99;
      state.materials.rare_alloy = 99;
      for (const template of Object.values(ITEM_TEMPLATES)) {
        if (!['weapon', 'armor', 'relic'].includes(template.category)) continue;
        for (const rarity of ['common', 'uncommon', 'rare', 'masterwork'] as ItemRarity[]) {
          for (const upgradeStage of [0, 1, 2] as const) {
            for (const condition of [20, 100]) {
              const item = addItem(state, template.templateId, {
                rarity, upgradeStage, condition, quality: 40, potential: 35, appraised: true,
              });
              ids.push(item.id);
            }
          }
        }
      }
    });
    expect(ids.length).toBeGreaterThan(100);
    for (const id of ids) {
      const valuation = engine.getItemValuation(id)!;
      expect(valuation.projectedRefineNetGain).toBeLessThan(0);
      expect(valuation.isLikelyProfitableToRefine).toBe(false);
    }
  });

  it('makes high-potential raw loot profitable to refine', () => {
    const ids: string[] = [];
    const engine = engineWith((state) => {
      for (const template of Object.values(ITEM_TEMPLATES)) {
        if (!['weapon', 'armor', 'relic'].includes(template.category)) continue;
        for (const potential of [70, 95]) {
          for (const condition of [30, 80]) {
            ids.push(addItem(state, template.templateId, { quality: 45, condition, potential, appraised: true }).id);
          }
        }
      }
    });
    for (const id of ids) {
      const valuation = engine.getItemValuation(id)!;
      expect(valuation.projectedRefineNetGain).toBeGreaterThan(0);
      expect(valuation.isLikelyProfitableToRefine).toBe(true);
    }
  });

  it('does not leak hidden potential before appraisal', () => {
    let low!: ItemInstance;
    let high!: ItemInstance;
    const engine = engineWith((state) => {
      low = addItem(state, 'iron_blade', { potential: 12 });
      high = addItem(state, 'iron_blade', { potential: 95 });
    });
    const project = (item: ItemInstance) => engine.getItemValuation(item.id)!.projectedRefineNetGain;
    expect(project(low)).toBe(project(high));
    must(engine, { type: 'APPRAISE_ITEM', itemId: low.id });
    must(engine, { type: 'APPRAISE_ITEM', itemId: high.id });
    expect(project(low)).toBeLessThan(0);
    expect(project(high)).toBeGreaterThan(0);
    refused(engine, { type: 'APPRAISE_ITEM', itemId: high.id });
  });

  it('starts with one gem and one dud, and actual refining matches the projection', () => {
    const engine = engineWith((state) => {
      state.nextRaidForecast = { ...calm, archetypes: [] };
    });
    const [spear, mail] = engine.getState().inventory;
    for (const item of [spear, mail]) must(engine, { type: 'APPRAISE_ITEM', itemId: item.id });
    const spearQuote = engine.getItemValuation(spear.id)!;
    expect(spearQuote.isLikelyProfitableToRefine).toBe(true);
    expect(engine.getItemValuation(mail.id)!.isLikelyProfitableToRefine).toBe(false);

    const ironBefore = engine.getState().materials.iron_scrap;
    const cashBefore = engine.getState().cash;
    for (const item of [spear, mail]) must(engine, { type: 'START_WORKSHOP_JOB', itemId: item.id, kind: 'refine' });
    expect(engine.getState().cash).toBeLessThan(cashBefore);
    expect(engine.getState().materials.iron_scrap).toBeLessThan(ironBefore);
    refused(engine, { type: 'SELL_ITEM', itemId: spear.id, channel: 'normal' });

    const days = engine.getState().workshopJobs[0].totalDays;
    for (let i = 0; i < days; i++) {
      patch(engine, (state) => {
        state.nextRaidForecast = { ...calm, archetypes: [] };
      });
      must(engine, { type: 'START_DAY' });
      must(engine, { type: 'FINISH_SETTLEMENT' });
    }
    const after = engine.getState();
    expect(after.workshopJobs).toHaveLength(0);
    const refinedSpear = after.inventory.find((item) => item.id === spear.id)!;
    const refinedMail = after.inventory.find((item) => item.id === mail.id)!;
    expect(refinedSpear.lockedByJobId).toBeUndefined();
    expect(refinedSpear.upgradeStage).toBe(1);
    expect(refinedSpear.quality - spear.quality).toBeGreaterThan(20);
    expect(refinedMail.upgradeStage).toBe(0);
    expect(refinedMail.quality - mail.quality).toBeLessThanOrEqual(2);
    expect(refinedMail.investedCost).toBeGreaterThan(PROVISIONAL_CONFIG.appraiseCost);
  });
});

describe('market', () => {
  it('follows demand, and repeated sales saturate the category', () => {
    const ids: string[] = [];
    const engine = engineWith((state) => {
      for (let i = 0; i < 4; i++) ids.push(addItem(state, 'iron_blade', {}).id);
    });
    const base = engine.getItemValuation(ids[0])!.normalPrice;
    patch(engine, (state) => { state.market.demandByCategory.weapon = 1.5; });
    expect(engine.getItemValuation(ids[0])!.normalPrice / base).toBeCloseTo(1.5, 1);
    patch(engine, (state) => { state.market.demandByCategory.weapon = 1; });

    const prices: number[] = [];
    for (const id of ids) {
      const price = engine.getItemValuation(id)!.normalPrice;
      const cash = engine.getState().cash;
      must(engine, { type: 'SELL_ITEM', itemId: id, channel: 'normal' });
      expect(engine.getState().cash - cash).toBe(price);
      prices.push(price);
    }
    expect(prices).toEqual([...prices].sort((a, b) => b - a));
    expect(prices[3]).toBeLessThan(prices[0]);
  });

  it('pays a black-market premium but raises heat and fees', () => {
    const engine = engineWith((state) => {
      for (let i = 0; i < 10; i++) addItem(state, 'a_nation_carbine', { quality: 80 });
    });
    const carbines = engine.getState().inventory.filter((item) => item.templateId === 'a_nation_carbine');
    const first = engine.getItemValuation(carbines[0].id)!;
    expect(first.blackMarketPrice).toBeGreaterThan(first.normalPrice);
    const feeRate = (id: string): number => {
      const quote = engine.getItemValuation(id)!;
      return quote.blackMarketFee / (quote.blackMarketFee + quote.blackMarketPrice);
    };
    const rateBefore = feeRate(carbines[9].id);
    const cash = engine.getState().cash;
    must(engine, { type: 'SELL_ITEM', itemId: carbines[0].id, channel: 'black_market' });
    expect(engine.getState().cash - cash).toBe(first.blackMarketPrice);
    expect(engine.getState().todayTransactions.blackMarketSales).toBe(first.blackMarketPrice);
    for (let i = 1; i < 9; i++) must(engine, { type: 'SELL_ITEM', itemId: carbines[i].id, channel: 'black_market' });
    expect(engine.getState().market.blackMarketHeat).toBeGreaterThan(PROVISIONAL_CONFIG.blackMarketRaidHeatThreshold);
    expect(feeRate(carbines[9].id)).toBeGreaterThan(rateBefore);
  });

  it('turns calm days into raids when black-market heat is high', () => {
    const raidsOnCalmDayTwo = (heat: number): number => {
      let raids = 0;
      for (let seed = 1; seed <= 20; seed++) {
        const engine = engineWith((state) => { state.market.blackMarketHeat = heat; }, seed);
        must(engine, { type: 'START_DAY' });
        engine.skipToSettlement();
        expect(engine.getState().market.blackMarketHeat).toBeLessThan(Math.max(1, heat));
        if (engine.getState().nextRaidForecast.isRaidDay) raids += 1;
      }
      return raids;
    };
    expect(raidsOnCalmDayTwo(0)).toBe(0);
    expect(raidsOnCalmDayTwo(100)).toBeGreaterThan(5);
  });

  it('counts masterwork sales and offers no craft-and-dump arbitrage', () => {
    const engine = engineWith((state) => {
      state.cash = 2000;
      state.shop.isOpen = true;
      // Worst case: a craft genius, every price bonus and a booming market.
      state.staff[0].stats = { ...state.staff[0].stats, craft: 100, commerce: 100, appraise: 100 };
      state.market.demandByCategory.merchandise = 1.65;
      state.unlockedTechs = ['supply_chain'];
      state.materials.iron_scrap = 0;
      state.materials.timber_stone = 0;
      addItem(state, 'artisan_blade', { id: 'gem', rarity: 'masterwork', quality: 95 });
    });
    must(engine, { type: 'SELL_ITEM', itemId: 'gem', channel: 'normal' });
    expect(engine.getState().lifetimeStats.masterworkSold).toBe(1);

    for (const channel of ['normal', 'black_market'] as const) {
      for (const recipeId of ['field_kit', 'refurbished_arms'] as const) {
        const cash = engine.getState().cash;
        for (const [material, amount] of Object.entries(PRODUCT_RECIPES[recipeId].materials)) {
          must(engine, { type: 'BUY_MATERIAL', material: material as MaterialType, amount });
        }
        must(engine, { type: 'CRAFT_SHOP_PRODUCT', recipeId });
        const goods = engine.getState().inventory.at(-1)!;
        must(engine, { type: 'SELL_ITEM', itemId: goods.id, channel });
        expect(engine.getState().cash, `${recipeId} via ${channel}`).toBeLessThan(cash);
      }
    }
  });
});

describe('ledger', () => {
  it('reconciles exactly on a day that touches every bucket', () => {
    const engine = engineWith((state) => {
      state.cash = 3000;
      state.todayTransactions.dayStartCash = 3000;
      state.materials.ration_scraps = 10;
      state.dungeon.tiles[5][4].trap!.durability = 33.3;
      addItem(state, 'iron_blade', { id: 'a' });
      addItem(state, 'a_nation_insignia', { id: 'b' });
      addItem(state, 'shadow_moss_bundle', { id: 'c' });
      addItem(state, 'iron_blade', { id: 'd' });
    });
    must(engine, { type: 'REPAIR_ALL_TRAPS' });
    must(engine, { type: 'PLACE_TRAP', x: 7, y: 5, trapType: 'dart_turret' });
    must(engine, { type: 'SELL_ITEM', itemId: 'a', channel: 'normal' });
    must(engine, { type: 'SELL_ITEM', itemId: 'b', channel: 'black_market' });
    must(engine, { type: 'SELL_ITEM', itemId: 'c', channel: 'normal' });
    must(engine, { type: 'START_WORKSHOP_JOB', itemId: 'd', kind: 'refine' });
    must(engine, { type: 'BUY_MATERIAL', material: 'timber_stone', amount: 3 });
    must(engine, { type: 'SELL_MATERIAL', material: 'iron_scrap', amount: 1 });
    must(engine, { type: 'HIRE_STAFF', candidateId: engine.getState().candidates[0].id });
    must(engine, { type: 'UNLOCK_FARM_PLOT' });
    must(engine, { type: 'PLANT_CROP', plotId: engine.getState().farm.plots[0].id, cropType: 'shadow_moss' });
    must(engine, { type: 'OPEN_SHOP', locationId: 'military_road' });
    must(engine, { type: 'START_DAY' });
    engine.skipToSettlement();
    const record = engine.getState().lastSettlement!;
    expectBalanced(record);
    expect(record.cashBefore).toBe(3000);
    expect(record.cashAfter).toBe(engine.getState().cash);
    for (const key of ['marketSales', 'blackMarketSales', 'farmSales', 'lootCash'] as const) {
      expect(record.revenue[key], key).toBeGreaterThan(0);
    }
    for (const key of ['facilityUpkeep', 'trapUpkeep', 'staffWages', 'repairs', 'investments', 'sideBusinessUpkeep'] as const) {
      expect(record.expenses[key], key).toBeGreaterThan(0);
    }
    // Repairs ordered while closing the books belong to the next day.
    must(engine, { type: 'FINISH_SETTLEMENT', repairAllTraps: true });
    const state = engine.getState();
    expect(state.todayTransactions.dayStartCash).toBe(record.cashAfter);
    expect(state.cash).toBe(record.cashAfter - state.todayTransactions.repairs);
    expect(state.todayTransactions.repairs).toBeGreaterThan(0);
  });

  it('forecasts the exact bill of a calm day, including debt interest', () => {
    for (const cash of [380, -200]) {
      const engine = engineWith((state) => {
        state.cash = cash;
        state.todayTransactions.dayStartCash = cash;
        state.nextRaidForecast = { ...calm, archetypes: [] };
        state.unlockedTechs = ['supply_chain'];
      });
      const forecast = engine.getFinancialForecast();
      expect(forecast.debtInterest).toBe(cash < 0 ? 20 : 0);
      must(engine, { type: 'START_DAY' });
      expect(engine.getState().phase).toBe('settlement');
      expect(engine.getState().cash).toBe(forecast.projectedCashAfterFixed);
      expectBalanced(engine.getState().lastSettlement!);
    }
  });

  it('warns when wealth is locked in inventory but cash is short', () => {
    const engine = engineWith((state) => {
      state.cash = 30;
      for (let i = 0; i < 4; i++) addItem(state, 'artisan_blade', { quality: 80 });
    });
    const poor = engine.getFinancialForecast();
    expect(poor.estimatedInventoryValue).toBeGreaterThan(poor.totalFixedExpenses * 5);
    expect(poor.liquidityWarning).toBe(true);
    expect(poor.warningMessage).toContain('在庫資産');
    patch(engine, (state) => { state.cash = 2000; });
    expect(engine.getFinancialForecast().liquidityWarning).toBe(false);
    expect(engine.getFinancialForecast().warningMessage).toBeNull();
  });

  it('goes bankrupt past the debt limit or after too many days in debt', () => {
    const deep = engineWith((state) => {
      state.cash = -480;
      state.nextRaidForecast = { ...calm, archetypes: [] };
    });
    must(deep, { type: 'START_DAY' });
    expect(deep.getState().phase).toBe('bankrupt');
    refused(deep, { type: 'START_DAY' });
    refused(deep, { type: 'FINISH_SETTLEMENT' });

    const slow = engineWith((state) => { state.cash = -10; });
    for (let day = 1; day <= 4; day++) {
      patch(slow, (state) => {
        state.cash = -10;
        state.todayTransactions.dayStartCash = -10;
        state.nextRaidForecast = { ...calm, archetypes: [] };
      });
      must(slow, { type: 'START_DAY' });
      expect(slow.getState().debtDays).toBe(day);
      expect(slow.getState().phase).toBe(day > PROVISIONAL_CONFIG.maxDebtDaysBeforeBankrupt ? 'bankrupt' : 'settlement');
      if (day < 4) must(slow, { type: 'FINISH_SETTLEMENT' });
    }
  });
});
