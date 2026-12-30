import {
  CROP_DEFS,
  PRODUCT_RECIPES,
  PROVISIONAL_CONFIG,
  SHOP_LOCATION_DEFS,
} from '../shared/config';
import type {
  ActionResult,
  CropType,
  FarmPlot,
  GameState,
  ProductRecipeId,
  ShopLocationId,
  StaffMember,
} from '../shared/types';
import { hasStorage, hasTech } from './facilities';
import { addSaturation, consumeMaterials, createItem, removeItem, retailPrice } from './items';
import { earn, requireCash, spendSideBusiness } from './ledger';
import { chance, makeId, random, randomInt } from './rng';
import { effectiveness, grantXp, merchantMultiplier } from './staff';
import { clamp, fail, highlight, notify, ok } from './util';

const MAX_STRAIN_GRADE = 8;
const SOIL_DRAIN: Record<CropType, number> = { shadow_moss: 10, ironroot: 15, azure_bloom: 24 };
/**
 * Daily chance for one fairly priced listing. Tuned so a well-run shop is a
 * modest supplement: it must never out-earn defending the bastion.
 */
const BASE_SALE_CHANCE = 0.055;
const SHOP_SATURATION_DRAG = 0.75;
const MARKUP_MIN = -20;
const MARKUP_MAX = 40;

function bestAssigned(
  state: GameState,
  kind: 'farm' | 'shop',
  stat: 'agronomy' | 'commerce',
): StaffMember | null {
  let best: StaffMember | null = null;
  for (const member of state.staff) {
    if (member.assignment.kind === kind && (!best || member.stats[stat] > best.stats[stat])) best = member;
  }
  return best;
}

function findPlot(state: GameState, plotId: string): FarmPlot | null {
  return state.farm.plots.find((plot) => plot.id === plotId) ?? null;
}

// ---------------------------------------------------------------- farm

export function unlockPlot(state: GameState): ActionResult {
  if (state.farm.plots.length >= state.farm.maxPlots) return fail('農園区画は上限に達しています。');
  const cost = PROVISIONAL_CONFIG.farmPlotUnlockCost;
  const shortage = requireCash(state, cost);
  if (shortage) return shortage;
  spendSideBusiness(state, 'farm', cost);
  state.farm.plots.push({
    id: makeId(state, 'plot'),
    soilQuality: 40,
    cropType: null,
    daysGrown: 0,
    daysRequired: 0,
    strainGrade: 1,
    fertilizedWithCompost: false,
    readyToHarvest: false,
  });
  return ok(`農園区画を整備しました（維持費 ${PROVISIONAL_CONFIG.farmPlotDailyUpkeep} G/日）。`);
}

export function improveSoil(state: GameState, plotId: string, useCompost: boolean): ActionResult {
  const plot = findPlot(state, plotId);
  if (!plot) return fail('区画が見つかりません。');
  if (plot.soilQuality >= 100) return fail('土壌はすでに最良の状態です。');
  const farmer = bestAssigned(state, 'farm', 'agronomy');
  const skill = 1 + (farmer ? farmer.stats.agronomy * 0.005 : 0);
  let gain: number;
  if (useCompost) {
    const missing = consumeMaterials(state, {
      ration_scraps: PROVISIONAL_CONFIG.farmSoilImproveCompostCost,
    });
    if (missing) return missing;
    gain = 16 * skill;
    plot.fertilizedWithCompost = true;
  } else {
    const cost = PROVISIONAL_CONFIG.farmSoilImproveCashCost;
    const shortage = requireCash(state, cost);
    if (shortage) return shortage;
    spendSideBusiness(state, 'farm', cost);
    gain = 10 * skill;
  }
  const before = plot.soilQuality;
  plot.soilQuality = Math.min(100, Math.round(plot.soilQuality + gain));
  return ok(
    `${useCompost ? '食べ残しを堆肥化し、' : ''}土壌を改良しました（${before} → ${plot.soilQuality}）。`,
  );
}

export function plantCrop(state: GameState, plotId: string, cropType: CropType): ActionResult {
  const plot = findPlot(state, plotId);
  const def = CROP_DEFS[cropType];
  if (!plot || !def) return fail('区画または作物が見つかりません。');
  if (plot.cropType) return fail('この区画では作物を育成中です。');
  if (plot.soilQuality < def.minSoilQuality) {
    return fail(`土壌の質が足りません（必要 ${def.minSoilQuality}／現在 ${plot.soilQuality}）。`);
  }
  const shortage = requireCash(state, def.seedCost);
  if (shortage) return shortage;
  spendSideBusiness(state, 'farm', def.seedCost);
  plot.cropType = cropType;
  plot.daysGrown = 0;
  plot.daysRequired = def.daysRequired;
  plot.strainGrade = state.farm.strainGrades[cropType];
  plot.readyToHarvest = false;
  return ok(`${def.name}を植え付けました（収穫まで ${def.daysRequired} 日）。`);
}

export function harvestPlot(state: GameState, plotId: string): ActionResult {
  const plot = findPlot(state, plotId);
  if (!plot || !plot.cropType) return fail('収穫できる作物がありません。');
  if (!plot.readyToHarvest) return fail('まだ収穫できる状態ではありません。');
  if (!hasStorage(state)) return fail('倉庫が満杯のため収穫できません。');
  const cropType = plot.cropType;
  const def = CROP_DEFS[cropType];
  const farmer = bestAssigned(state, 'farm', 'agronomy');
  const agronomy = farmer ? farmer.stats.agronomy * effectiveness(farmer) : 0;
  const bonusYield =
    agronomy * 0.008 +
    (plot.fertilizedWithCompost ? 0.25 : 0) +
    (hasTech(state, 'hybrid_agronomy') ? 0.35 : 0);
  const wanted = 1 + Math.floor(random(state) + bonusYield);
  let harvested = 0;
  while (harvested < wanted && hasStorage(state)) {
    const quality = plot.soilQuality * 0.5 + agronomy * 0.35 + plot.strainGrade * 5 + randomInt(state, 0, 10);
    const item = createItem(state, def.templateId, {
      quality: Math.round(clamp(quality, 5, 100)),
      condition: 100,
      potential: 50,
      appraised: true,
    });
    // Improved strains are worth more per crate.
    item.baseValue = Math.round(item.baseValue * (1 + 0.14 * (plot.strainGrade - 1)));
    state.inventory.push(item);
    harvested += 1;
  }
  plot.soilQuality = Math.max(0, plot.soilQuality - SOIL_DRAIN[cropType]);
  plot.cropType = null;
  plot.daysGrown = 0;
  plot.daysRequired = 0;
  plot.readyToHarvest = false;
  plot.fertilizedWithCompost = false;
  if (farmer) grantXp(state, farmer, 14);
  return ok(`${def.name}を ${harvested} 束収穫しました（土壌 ${plot.soilQuality} に低下）。`);
}

export function breedCrop(state: GameState, cropType: CropType): ActionResult {
  const def = CROP_DEFS[cropType];
  if (!def) return fail('不明な作物です。');
  if (state.farm.plots.length === 0) return fail('品種改良には農園区画が必要です。');
  const grade = state.farm.strainGrades[cropType];
  if (grade >= MAX_STRAIN_GRADE) return fail('これ以上の品種改良はできません。');
  const cost = PROVISIONAL_CONFIG.farmBreedCost;
  const shortage = requireCash(state, cost);
  if (shortage) return shortage;
  spendSideBusiness(state, 'farm', cost);
  const farmer = bestAssigned(state, 'farm', 'agronomy');
  const success = clamp(
    1 -
      def.breedDifficulty +
      (farmer ? farmer.stats.agronomy * 0.004 : -0.1) +
      (hasTech(state, 'hybrid_agronomy') ? 0.2 : 0) -
      (grade - 1) * 0.06,
    0.05,
    0.92,
  );
  if (farmer) grantXp(state, farmer, 10);
  // Failure is still a completed (and paid) action, hence ok: true.
  if (!chance(state, success)) {
    return ok(`${def.name}の交配は失敗しました（成功率 ${Math.round(success * 100)}%・-${cost} G）。`);
  }
  state.farm.strainGrades[cropType] = grade + 1;
  return ok(`${def.name}の品種改良に成功！ 系統等級 ${grade + 1} になりました。`);
}

export function tickFarm(state: GameState): void {
  const farmer = bestAssigned(state, 'farm', 'agronomy');
  for (const plot of state.farm.plots) {
    if (!plot.cropType) {
      // Fallow land recovers slowly, but never beyond a mediocre level by itself.
      if (plot.soilQuality < 45) plot.soilQuality += 1;
      continue;
    }
    if (plot.readyToHarvest) continue;
    plot.daysGrown = Math.min(plot.daysRequired, plot.daysGrown + 1);
    if (plot.daysGrown >= plot.daysRequired) {
      plot.readyToHarvest = true;
      highlight(state, `${CROP_DEFS[plot.cropType].name}が収穫可能`);
    }
  }
  if (farmer) grantXp(state, farmer, 6);
}

// ---------------------------------------------------------------- shop

export function openShop(state: GameState, locationId: ShopLocationId): ActionResult {
  const location = SHOP_LOCATION_DEFS[locationId];
  if (!location) return fail('不明な立地です。');
  if (state.shop.isOpen) return fail('店舗はすでに開業しています。');
  const cost = PROVISIONAL_CONFIG.shopOpenCost;
  const shortage = requireCash(state, cost);
  if (shortage) return shortage;
  spendSideBusiness(state, 'shop', cost);
  state.shop.isOpen = true;
  state.shop.locationId = locationId;
  return ok(`${location.name}に店舗を開業しました（家賃 ${location.dailyRent} G/日）。`);
}

/** Moving costs one day of rent at the destination. */
export function changeShopLocation(state: GameState, locationId: ShopLocationId): ActionResult {
  const location = SHOP_LOCATION_DEFS[locationId];
  if (!location) return fail('不明な立地です。');
  if (!state.shop.isOpen) return fail('店舗がまだ開業していません。');
  if (state.shop.locationId === locationId) return fail('すでにその立地で営業しています。');
  const shortage = requireCash(state, location.dailyRent);
  if (shortage) return shortage;
  spendSideBusiness(state, 'shop', location.dailyRent);
  state.shop.locationId = locationId;
  state.shop.reputation = Math.max(0, state.shop.reputation - 5);
  return ok(`店舗を${location.name}へ移転しました（移転費 ${location.dailyRent} G）。`);
}

export function listShopItem(state: GameState, itemId: string, markupPercent: number): ActionResult {
  if (!state.shop.isOpen) return fail('店舗がまだ開業していません。');
  if (!Number.isFinite(markupPercent) || markupPercent < MARKUP_MIN || markupPercent > MARKUP_MAX) {
    return fail(`値付けは ${MARKUP_MIN}%〜+${MARKUP_MAX}% の範囲で指定してください。`);
  }
  const item = state.inventory.find((entry) => entry.id === itemId);
  if (!item) return fail('その品は在庫にありません。');
  if (item.lockedByJobId) return fail('工房で作業中の品です。');
  if (item.equippedByStaffId) return fail('装備中の品は出品できません。');
  if (item.listedInShopId) return fail('すでに出品中です。');
  if (state.shop.listings.length >= PROVISIONAL_CONFIG.shopMaxListings) {
    return fail(`出品枠（${PROVISIONAL_CONFIG.shopMaxListings}）がいっぱいです。`);
  }
  const base = retailPrice(state, item);
  const listing = {
    id: makeId(state, 'list'),
    itemId: item.id,
    itemName: item.name,
    category: item.category,
    quality: item.quality,
    baseMarketPrice: base,
    markupPercent: Math.round(markupPercent),
    askingPrice: Math.max(1, Math.round(base * (1 + Math.round(markupPercent) / 100))),
    daysListed: 0,
  };
  state.shop.listings.push(listing);
  item.listedInShopId = listing.id;
  return ok(`「${item.name}」を ${listing.askingPrice} G で出品しました。`);
}

export function unlistShopItem(state: GameState, listingId: string): ActionResult {
  const listing = state.shop.listings.find((entry) => entry.id === listingId);
  if (!listing) return fail('出品が見つかりません。');
  state.shop.listings = state.shop.listings.filter((entry) => entry.id !== listingId);
  const item = state.inventory.find((entry) => entry.id === listing.itemId);
  if (item) delete item.listedInShopId;
  return ok(`「${listing.itemName}」の出品を取り下げました。`);
}

export function craftProduct(state: GameState, recipeId: ProductRecipeId): ActionResult {
  const recipe = PRODUCT_RECIPES[recipeId];
  if (!recipe) return fail('不明なレシピです。');
  if (!state.shop.isOpen) return fail('商品開発には店舗の開業が必要です。');
  const cropTemplate = recipe.requiredCropCategory
    ? CROP_DEFS[recipe.requiredCropCategory].templateId
    : null;
  const crop = cropTemplate
    ? state.inventory
        .filter((item) => item.templateId === cropTemplate && !item.listedInShopId)
        .sort((a, b) => a.quality - b.quality)[0]
    : undefined;
  if (recipe.requiredCropCategory && !crop) {
    return fail(`原料の「${CROP_DEFS[recipe.requiredCropCategory].name}」が在庫にありません。`);
  }
  if (!crop && !hasStorage(state)) return fail('倉庫が満杯のため製作できません。');
  const shortage = requireCash(state, recipe.cashCost);
  if (shortage) return shortage;
  const missing = consumeMaterials(state, recipe.materials);
  if (missing) return missing;
  spendSideBusiness(state, 'shop', recipe.cashCost);
  if (crop) removeItem(state, crop);
  const maker = state.staff.reduce<StaffMember | null>((best, member) => {
    const skill = member.stats.craft + member.stats.commerce;
    return !best || skill > best.stats.craft + best.stats.commerce ? member : best;
  }, null);
  const skill = maker ? (maker.stats.craft + maker.stats.commerce) / 2 : 0;
  const quality = 32 + skill * 0.5 + (crop ? crop.quality * 0.25 : 6) + randomInt(state, 0, 10);
  const item = createItem(state, recipe.templateId, {
    quality: Math.round(clamp(quality, 10, 100)),
    condition: 100,
    appraised: true,
    investedCost: recipe.cashCost,
  });
  state.inventory.push(item);
  return ok(`「${item.name}」を製作しました（品質 ${item.quality}）。`);
}

/** Resolves one trading day; called exactly once per settlement. */
export function tickShop(state: GameState): void {
  const shop = state.shop;
  shop.lastDaySalesCount = 0;
  shop.lastDayRevenue = 0;
  if (!shop.isOpen) return;
  const location = SHOP_LOCATION_DEFS[shop.locationId];
  const clerk = bestAssigned(state, 'shop', 'commerce');
  const service = clerk ? 1 + clerk.stats.commerce * 0.007 * effectiveness(clerk) : 0.6;
  let overpriced = 0;
  for (const listing of [...shop.listings]) {
    const item = state.inventory.find((entry) => entry.id === listing.itemId);
    if (!item) {
      shop.listings = shop.listings.filter((entry) => entry.id !== listing.id);
      continue;
    }
    listing.daysListed += 1;
    // Compare the sticker against today's fair price, so stale listings can go out of date.
    const priceRatio = listing.askingPrice / (retailPrice(state, item) * location.priceTolerance);
    const priceAppeal = clamp(1.2 - (priceRatio - 1) * 2.4, 0.05, 1.7);
    if (priceRatio > 1.2) overpriced += 1;
    const probability = clamp(
      BASE_SALE_CHANCE *
        location.trafficMultiplier *
        (location.preferredCategories.includes(listing.category) ? 1.35 : 0.7) *
        (0.6 + shop.reputation / 125) *
        state.market.demandByCategory[listing.category] *
        (1 - SHOP_SATURATION_DRAG * state.market.saturationByCategory[listing.category]) *
        (0.8 + listing.quality / 250) *
        service *
        merchantMultiplier(state) *
        priceAppeal,
      0.01,
      0.9,
    );
    if (!chance(state, probability)) continue;
    const income = earn(state, 'shopSales', listing.askingPrice);
    shop.totalRevenue += income;
    shop.lastDayRevenue += income;
    shop.lastDaySalesCount += 1;
    shop.reputation = clamp(shop.reputation + (listing.quality >= 45 ? 2 : -1), 0, 100);
    addSaturation(state, item.category, income);
    if (item.rarity === 'masterwork') state.lifetimeStats.masterworkSold += 1;
    if (shop.locationId === 'black_alley') {
      state.market.blackMarketHeat = clamp(state.market.blackMarketHeat + 3, 0, 100);
    }
    removeItem(state, item);
    if (clerk) grantXp(state, clerk, 9);
    highlight(state, `店舗で「${listing.itemName}」が ${income} G で売れた`);
  }
  if (overpriced > 0 || shop.listings.length + shop.lastDaySalesCount === 0) {
    shop.reputation = Math.max(0, shop.reputation - 1);
  }
  if (clerk) grantXp(state, clerk, 4);
  if (shop.lastDaySalesCount > 0) {
    notify(state, `店舗で ${shop.lastDaySalesCount} 点、計 ${shop.lastDayRevenue} G を売り上げました。`);
  }
}
