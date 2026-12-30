import {
  CROP_DEFS,
  ITEM_TEMPLATES,
  MATERIAL_DEFS,
  PRODUCT_RECIPES,
  PROVISIONAL_CONFIG,
} from '../shared/config';
import type {
  ActionResult,
  GameState,
  ItemCategory,
  ItemInstance,
  ItemRarity,
  ItemValuation,
  MaterialType,
  StaffMember,
  WorkshopJob,
} from '../shared/types';
import {
  bestFacility,
  effectiveEfficiency,
  facilitiesOf,
  hasTech,
} from './facilities';
import { earn, requireCash, spend } from './ledger';
import { chance, makeId, randomInt } from './rng';
import {
  appraiserSaleMultiplier,
  effectiveness,
  findStaff,
  grantXp,
  merchantMultiplier,
  unequipItem,
} from './staff';
import { clamp, fail, highlight, notify, ok } from './util';

type Materials = Partial<Record<MaterialType, number>>;

export const RARITY_MULTIPLIER: Record<ItemRarity, number> = {
  common: 1,
  uncommon: 1.25,
  rare: 1.65,
  masterwork: 2.35,
};
const STAGE_MULTIPLIER = [1, 1.28, 1.62, 2.05] as const;
/** Finished goods need a storefront; wholesalers pay only a fraction of the retail value. */
const MERCHANDISE_WHOLESALE = 0.42;
const SATURATION_PRICE_PENALTY = 0.5;
/** Below this potential, refining polishes the surface but never adds a stage. */
const STAGE_POTENTIAL: readonly number[] = [40, 52, 64];
const WORKABLE: ReadonlyArray<ItemCategory> = ['weapon', 'armor', 'relic'];

export function createItem(
  state: GameState,
  templateId: string,
  overrides: Partial<ItemInstance> = {},
): ItemInstance {
  const template = ITEM_TEMPLATES[templateId];
  if (!template) throw new Error(`Unknown item template: ${templateId}`);
  const item: ItemInstance = {
    id: makeId(state, 'item'),
    templateId,
    name: template.name,
    description: template.description,
    category: template.category,
    era: template.era,
    baseValue: template.baseValue,
    quality: 50,
    condition: 100,
    potential: 50,
    appraised: false,
    rarity: 'common',
    upgradeStage: 0,
    investedCost: 0,
    blackMarketPreferred: template.blackMarketPreferred,
  };
  if (template.combatBonus) item.combatBonus = { ...template.combatBonus };
  return Object.assign(item, overrides);
}

// ---------------------------------------------------------------- valuation

type ValueParts = Pick<
  ItemInstance,
  | 'templateId'
  | 'baseValue'
  | 'quality'
  | 'condition'
  | 'rarity'
  | 'upgradeStage'
  | 'category'
  | 'blackMarketPreferred'
>;

/** Value of a perfectly maintained copy, before market effects. */
function intrinsicValue(item: ValueParts): number {
  return (
    item.baseValue *
    (0.55 + (item.quality / 100) * 1.15) *
    RARITY_MULTIPLIER[item.rarity] *
    STAGE_MULTIPLIER[item.upgradeStage]
  );
}

function conditionFactor(condition: number): number {
  return 0.35 + 0.65 * (condition / 100);
}

/** Demand-adjusted value shared by every sales channel. */
function demandValue(state: GameState, item: ValueParts): number {
  return (
    intrinsicValue(item) *
    conditionFactor(item.condition) *
    state.market.demandByCategory[item.category] *
    appraiserSaleMultiplier(state) *
    (item.category === 'crop' ? merchantMultiplier(state) : 1)
  );
}

/**
 * Wholesale bids for finished goods stay below 90% of their input cost, so
 * "buy materials, craft, dump on the market" never pays at any demand level.
 */
const WHOLESALE_CAP: Readonly<Record<string, number>> = Object.fromEntries(
  Object.values(PRODUCT_RECIPES).map((recipe) => {
    const materials = (Object.entries(recipe.materials) as Array<[MaterialType, number]>).reduce(
      (sum, [key, amount]) => sum + MATERIAL_DEFS[key].buyPrice * amount,
      0,
    );
    const crop = recipe.requiredCropCategory
      ? ITEM_TEMPLATES[CROP_DEFS[recipe.requiredCropCategory].templateId].baseValue
      : 0;
    return [recipe.templateId, (recipe.cashCost + materials + crop) * 0.9];
  }),
);

function wholesaleBid(item: ValueParts, price: number): number {
  if (item.category !== 'merchandise') return price;
  return Math.min(price * MERCHANDISE_WHOLESALE, WHOLESALE_CAP[item.templateId] ?? Infinity);
}

export function normalPrice(state: GameState, item: ValueParts): number {
  const saturation = state.market.saturationByCategory[item.category];
  const price = wholesaleBid(
    item,
    demandValue(state, item) *
      (1 - SATURATION_PRICE_PENALTY * saturation) *
      (hasTech(state, 'supply_chain') ? 1.08 : 1),
  );
  return Math.max(1, Math.round(price));
}

/** Storefront reference price: no wholesale cut and no bulk-sale saturation. */
export function retailPrice(state: GameState, item: ValueParts): number {
  return Math.max(1, Math.round(demandValue(state, item)));
}

function blackMarketQuote(state: GameState, item: ValueParts): { net: number; fee: number } {
  const saturation = state.market.saturationByCategory[item.category];
  const gross =
    wholesaleBid(item, demandValue(state, item) * (1 - SATURATION_PRICE_PENALTY * 0.5 * saturation)) *
    (item.blackMarketPreferred ? 1.45 : 1.12);
  const rate = clamp(
    PROVISIONAL_CONFIG.blackMarketBaseFeeRate +
      state.market.blackMarketHeat * PROVISIONAL_CONFIG.blackMarketHeatFeeFactor,
    0,
    0.6,
  );
  const fee = Math.round(gross * rate);
  return { net: Math.max(1, Math.round(gross) - fee), fee };
}

/** Owned stock is valued at its resale price, shortages at the purchase price. */
function materialsValue(state: GameState, materials: Materials): number {
  let total = 0;
  for (const [key, needed] of Object.entries(materials) as Array<[MaterialType, number]>) {
    const owned = Math.min(needed, state.materials[key]);
    total += owned * MATERIAL_DEFS[key].sellPrice + (needed - owned) * MATERIAL_DEFS[key].buyPrice;
  }
  return total;
}

export function workshopArtisan(state: GameState): StaffMember | null {
  const workshops = new Set(facilitiesOf(state, 'workshop').map((facility) => facility.id));
  let best: StaffMember | null = null;
  for (const member of state.staff) {
    const post = member.assignment;
    if (post.kind !== 'facility' || !workshops.has(post.facilityId)) continue;
    if (!best || member.stats.craft > best.stats.craft) best = member;
  }
  return best;
}

function qualityBonus(state: GameState, artisan: StaffMember | null): number {
  const workshop = bestFacility(state, 'workshop');
  return (
    1 +
    (artisan ? artisan.stats.craft * 0.003 * effectiveness(artisan) : 0) +
    (state.staff.some((member) => member.growthFocus === 'master_smith') ? 0.12 : 0) +
    (workshop ? effectiveEfficiency(workshop) - 1 : 0) * 0.5 +
    (hasTech(state, 'precision_refining') ? 0.2 : 0)
  );
}

type RefineResult = Pick<ItemInstance, 'quality' | 'condition' | 'rarity' | 'upgradeStage'>;

/**
 * Potential governs everything: at 35 or less only a token polish happens,
 * so the fixed processing cost can never be recovered.
 */
export function refineOutcome(item: ItemInstance, potential: number, bonus: number): RefineResult {
  const growth = clamp((potential - 35) / 65, 0, 1);
  const quality = Math.round(clamp(item.quality + 1 + growth * 34 * Math.max(0.5, bonus), 1, 100));
  const condition = Math.round(clamp(item.condition + 3 + growth * 45, 1, 100));
  let upgradeStage = item.upgradeStage;
  if (upgradeStage < 3 && potential >= STAGE_POTENTIAL[upgradeStage]) {
    upgradeStage = (upgradeStage + 1) as ItemInstance['upgradeStage'];
  }
  let rarity = item.rarity;
  if (rarity === 'common' && potential >= 70 && quality >= 62) rarity = 'uncommon';
  else if (rarity === 'uncommon' && potential >= 78 && quality >= 80 && upgradeStage >= 2) rarity = 'rare';
  else if (rarity === 'rare' && potential >= 85 && quality >= 92 && upgradeStage === 3) rarity = 'masterwork';
  return { quality, condition, rarity, upgradeStage };
}

function repairedCondition(item: ItemInstance, artisan: StaffMember | null): number {
  return Math.max(item.condition, Math.round(clamp(86 + (artisan?.stats.craft ?? 0) * 0.15, 86, 100)));
}

function processingDiscount(state: GameState): number {
  const workshop = bestFacility(state, 'workshop');
  const facility = workshop ? 1 - clamp((workshop.efficiency - 1) * 0.35, 0, 0.2) : 1;
  return facility * (hasTech(state, 'precision_refining') ? 0.85 : 1);
}

function quoteRepair(state: GameState, item: ItemInstance): { cost: number; materials: Materials } {
  const missing = 100 - item.condition;
  if (!WORKABLE.includes(item.category) || missing <= 0) return { cost: 0, materials: {} };
  const intrinsic = intrinsicValue(item);
  const cost = Math.ceil((3 + intrinsic * 0.0018 * missing) * processingDiscount(state));
  const amount = clamp(Math.round((intrinsic * missing) / 14000), 1, 3);
  const materials: Materials =
    item.category === 'relic' ? { timber_stone: amount } : { iron_scrap: amount };
  return { cost, materials };
}

function quoteRefine(state: GameState, item: ItemInstance): { cost: number; materials: Materials } {
  if (!WORKABLE.includes(item.category)) return { cost: 0, materials: {} };
  const intrinsic = intrinsicValue(item);
  const cost = Math.ceil((8 + intrinsic * 0.16) * processingDiscount(state));
  const amount = clamp(Math.round(intrinsic / 75), 1, 3);
  const materials: Materials =
    item.category === 'relic' ? { timber_stone: amount } : { iron_scrap: amount };
  if (intrinsic > 400) materials.ether_shard = 1;
  if (intrinsic > 1100) materials.rare_alloy = 1;
  return { cost, materials };
}

export function valueItem(state: GameState, itemId: string): ItemValuation | null {
  const item = state.inventory.find((entry) => entry.id === itemId);
  if (!item) return null;
  const artisan = workshopArtisan(state);
  const current = normalPrice(state, item);
  const black = blackMarketQuote(state, item);
  const repair = quoteRepair(state, item);
  const refine = quoteRefine(state, item);
  const workable = WORKABLE.includes(item.category);
  const afterRepair = workable
    ? normalPrice(state, { ...item, condition: repairedCondition(item, artisan) })
    : current;
  // Unappraised goods are projected with an average potential so nothing leaks.
  const assumedPotential = item.appraised ? item.potential : 50;
  const canRefine = workable && item.upgradeStage < 3;
  const afterRefine = canRefine
    ? normalPrice(state, {
        ...item,
        ...refineOutcome(item, assumedPotential, qualityBonus(state, artisan)),
      })
    : current;
  const netGain = workable
    ? Math.round(afterRefine - current - refine.cost - materialsValue(state, refine.materials))
    : 0;
  return {
    itemId,
    normalPrice: current,
    blackMarketPrice: black.net,
    blackMarketFee: black.fee,
    repairCost: repair.cost,
    repairMaterials: repair.materials,
    refineCost: refine.cost,
    refineMaterials: refine.materials,
    projectedNormalAfterRepair: afterRepair,
    projectedNormalAfterRefine: afterRefine,
    projectedRefineNetGain: netGain,
    isLikelyProfitableToRefine: netGain > 0,
    currentProfitVsInvested: current - item.investedCost,
  };
}

export function inventoryValue(state: GameState): number {
  const items = state.inventory.reduce((sum, item) => sum + normalPrice(state, item), 0);
  const materials = (Object.keys(MATERIAL_DEFS) as MaterialType[]).reduce(
    (sum, key) => sum + state.materials[key] * MATERIAL_DEFS[key].sellPrice,
    0,
  );
  return items + materials;
}

// ---------------------------------------------------------------- actions

function busyReason(item: ItemInstance): string | null {
  if (item.lockedByJobId) return '工房で作業中の品です。';
  return null;
}

/** Detaches an item from equipment / shop shelves so it can leave the inventory. */
export function releaseItem(state: GameState, item: ItemInstance): void {
  if (item.equippedByStaffId) {
    const holder = findStaff(state, item.equippedByStaffId);
    if (holder?.equippedWeaponId === item.id) unequipItem(state, holder.id, 'weapon');
    if (holder?.equippedArmorId === item.id) unequipItem(state, holder.id, 'armor');
    delete item.equippedByStaffId;
  }
  if (item.listedInShopId) {
    state.shop.listings = state.shop.listings.filter((listing) => listing.itemId !== item.id);
    delete item.listedInShopId;
  }
}

export function removeItem(state: GameState, item: ItemInstance): void {
  releaseItem(state, item);
  state.inventory = state.inventory.filter((entry) => entry.id !== item.id);
}

export function addSaturation(state: GameState, category: ItemCategory, price: number): void {
  const step = 0.06 + Math.min(0.09, price / 2500);
  const next = state.market.saturationByCategory[category] + step;
  state.market.saturationByCategory[category] = Math.round(clamp(next, 0, 1) * 1000) / 1000;
}

export function sellItem(
  state: GameState,
  itemId: string,
  channel: 'normal' | 'black_market',
): ActionResult {
  const item = state.inventory.find((entry) => entry.id === itemId);
  if (!item) return fail('その品は在庫にありません。');
  const busy = busyReason(item);
  if (busy) return fail(busy);
  let price: number;
  if (channel === 'black_market') {
    price = blackMarketQuote(state, item).net;
    earn(state, 'blackMarketSales', price);
    const heat = 5 + price / 30 + (item.blackMarketPreferred ? 2 : 0);
    state.market.blackMarketHeat = Math.round(clamp(state.market.blackMarketHeat + heat, 0, 100));
  } else {
    price = normalPrice(state, item);
    earn(state, item.category === 'crop' ? 'farmSales' : 'marketSales', price);
  }
  if (item.category === 'crop') state.farm.totalRevenue += price;
  addSaturation(state, item.category, price);
  if (item.rarity === 'masterwork') state.lifetimeStats.masterworkSold += 1;
  removeItem(state, item);
  return ok(
    channel === 'black_market'
      ? `「${item.name}」を闇市場で ${price} G で売却しました（警戒度 ${state.market.blackMarketHeat}）。`
      : `「${item.name}」を ${price} G で売却しました。`,
  );
}

export function appraiseItem(state: GameState, itemId: string): ActionResult {
  const item = state.inventory.find((entry) => entry.id === itemId);
  if (!item) return fail('その品は在庫にありません。');
  if (item.appraised) return fail('すでに鑑定済みです。');
  const shortage = requireCash(state, PROVISIONAL_CONFIG.appraiseCost);
  if (shortage) return shortage;
  spend(state, 'investments', PROVISIONAL_CONFIG.appraiseCost);
  item.appraised = true;
  item.investedCost += PROVISIONAL_CONFIG.appraiseCost;
  const expert = [...state.staff].sort((a, b) => b.stats.appraise - a.stats.appraise)[0];
  if (expert) grantXp(state, expert, 5);
  return ok(`「${item.name}」を鑑定しました：潜在価値 ${item.potential}。`);
}

export function workshopCapacity(state: GameState): number {
  return facilitiesOf(state, 'workshop').reduce((sum, f) => sum + f.productionCapacity, 0);
}

function missingMaterials(state: GameState, materials: Materials): string[] {
  return (Object.entries(materials) as Array<[MaterialType, number]>)
    .filter(([key, amount]) => state.materials[key] < amount)
    .map(([key, amount]) => `${MATERIAL_DEFS[key].name}×${amount}`);
}

/** Takes materials from stock, or reports what is missing without touching anything. */
export function consumeMaterials(state: GameState, materials: Materials): ActionResult | null {
  const missing = missingMaterials(state, materials);
  if (missing.length > 0) return fail(`資材が足りません（必要：${missing.join('、')}）。`);
  for (const [key, amount] of Object.entries(materials) as Array<[MaterialType, number]>) {
    state.materials[key] -= amount;
  }
  return null;
}

export function startWorkshopJob(
  state: GameState,
  itemId: string,
  kind: WorkshopJob['kind'],
  staffId?: string | null,
): ActionResult {
  const item = state.inventory.find((entry) => entry.id === itemId);
  if (!item) return fail('その品は在庫にありません。');
  const busy = busyReason(item);
  if (busy) return fail(busy);
  if (item.equippedByStaffId) return fail('装備中の品は加工できません。先に外してください。');
  if (item.listedInShopId) return fail('出品中の品は加工できません。');
  const workshopSlots = workshopCapacity(state);
  const labSlots = facilitiesOf(state, 'research_lab').reduce((s, f) => s + f.productionCapacity, 0);
  const benchJobs = state.workshopJobs.filter((job) => job.kind !== 'research').length;
  const slots = kind === 'research' ? workshopSlots + labSlots : workshopSlots;
  if (slots === 0) return fail('作業できる工房がありません。');
  if (state.workshopJobs.length >= workshopSlots + labSlots || (kind !== 'research' && benchJobs >= workshopSlots)) {
    return fail('作業枠がいっぱいです。');
  }
  let quote: { cost: number; materials: Materials };
  let baseDays: number;
  if (kind === 'repair') {
    if (!WORKABLE.includes(item.category)) return fail('修復できる種類の品ではありません。');
    if (item.condition >= 95) return fail('修復の必要がない状態です。');
    quote = quoteRepair(state, item);
    baseDays = 1;
  } else if (kind === 'refine') {
    if (!WORKABLE.includes(item.category)) return fail('加工できる種類の品ではありません。');
    if (item.upgradeStage >= 3) return fail('これ以上は加工できません。');
    quote = quoteRefine(state, item);
    baseDays = 3;
  } else if (kind === 'research') {
    if (!WORKABLE.includes(item.category) && item.category !== 'remains') {
      return fail('研究対象になる品ではありません。');
    }
    quote = { cost: 10, materials: {} };
    baseDays = 1;
  } else {
    return fail('不明な作業です。');
  }
  const artisan = staffId ? findStaff(state, staffId) : workshopArtisan(state);
  if (staffId && !artisan) return fail('担当者が見つかりません。');
  const shortage = requireCash(state, quote.cost);
  if (shortage) return shortage;
  const materialValue = materialsValue(state, quote.materials);
  const missing = consumeMaterials(state, quote.materials);
  if (missing) return missing;
  spend(state, 'investments', quote.cost);

  let days = baseDays;
  if (kind === 'refine') {
    if (artisan?.role === 'artisan' && artisan.stats.craft >= 30) days -= 1;
    if ((bestFacility(state, 'workshop')?.level ?? 1) >= 3) days -= 1;
  }
  days = Math.max(1, days);
  const job: WorkshopJob = {
    id: makeId(state, 'job'),
    itemId,
    kind,
    assignedStaffId: artisan?.id ?? null,
    daysRemaining: days,
    totalDays: days,
    upfrontCost: quote.cost,
    materialCost: quote.materials,
  };
  state.workshopJobs.push(job);
  item.lockedByJobId = job.id;
  item.investedCost += quote.cost + materialValue;
  const label = { repair: '修復', refine: '加工育成', research: '研究分解' }[kind];
  return ok(`「${item.name}」の${label}を開始しました（${days}日・${quote.cost} G）。`);
}

function researchYield(state: GameState, item: ItemInstance): number {
  const lab = bestFacility(state, 'research_lab');
  const base = 3 + (item.baseValue * RARITY_MULTIPLIER[item.rarity]) / 24;
  return Math.max(
    1,
    Math.round(base * (item.category === 'relic' ? 1.4 : 1) * (lab ? 1.2 + lab.level * 0.12 : 1)),
  );
}

/** Advances jobs by one day; called exactly once per settlement. */
export function tickWorkshop(state: GameState): void {
  const remaining: WorkshopJob[] = [];
  for (const job of state.workshopJobs) {
    job.daysRemaining -= 1;
    if (job.daysRemaining > 0) {
      remaining.push(job);
      continue;
    }
    const item = state.inventory.find((entry) => entry.id === job.itemId);
    if (!item) continue;
    delete item.lockedByJobId;
    const artisan = findStaff(state, job.assignedStaffId);
    let message: string;
    if (job.kind === 'repair') {
      item.condition = repairedCondition(item, artisan);
      message = `「${item.name}」の修復が完了（状態 ${item.condition}）`;
    } else if (job.kind === 'refine') {
      const before = normalPrice(state, item);
      Object.assign(item, refineOutcome(item, item.potential, qualityBonus(state, artisan)));
      const gain = normalPrice(state, item) - before;
      message = `「${item.name}」の加工が完了（品質 ${item.quality}・相場 +${gain} G／費用 ${job.upfrontCost} G＋資材）`;
    } else {
      const points = researchYield(state, item);
      state.researchPoints += points;
      removeItem(state, item);
      message = `「${item.name}」の研究分解で ${points} RP を獲得`;
    }
    notify(state, `${message}。`);
    highlight(state, message);
    if (artisan) grantXp(state, artisan, job.kind === 'refine' ? 26 : 14);
  }
  state.workshopJobs = remaining;
}

/** Abstract conversion of battlefield goods into reusable materials. */
export function salvageYield(state: GameState, item: ItemInstance): Materials {
  const value = intrinsicValue(item) * conditionFactor(item.condition);
  switch (item.category) {
    case 'weapon':
    case 'armor': {
      const out: Materials = { iron_scrap: clamp(1 + Math.round(value / 45), 1, 5) };
      if (item.era >= 2 && chance(state, 0.4)) out.rare_alloy = 1;
      return out;
    }
    case 'relic':
      return { ether_shard: value > 180 ? 2 : 1, iron_scrap: 1 };
    default:
      return { iron_scrap: randomInt(state, 1, 2), timber_stone: 1 };
  }
}

export function grantMaterials(state: GameState, materials: Materials): void {
  for (const [key, amount] of Object.entries(materials) as Array<[MaterialType, number]>) {
    state.materials[key] += amount;
  }
}

export function describeMaterials(materials: Materials): string {
  return (Object.entries(materials) as Array<[MaterialType, number]>)
    .map(([key, amount]) => `${MATERIAL_DEFS[key].name}×${amount}`)
    .join('、');
}

export function dismantleItem(state: GameState, itemId: string): ActionResult {
  const item = state.inventory.find((entry) => entry.id === itemId);
  if (!item) return fail('その品は在庫にありません。');
  const busy = busyReason(item);
  if (busy) return fail(busy);
  if (item.equippedByStaffId || item.listedInShopId) return fail('装備中・出品中の品は分解できません。');
  if (!WORKABLE.includes(item.category) && item.category !== 'remains') {
    return fail('分解できる種類の品ではありません。');
  }
  const materials = salvageYield(state, item);
  grantMaterials(state, materials);
  removeItem(state, item);
  return ok(`「${item.name}」を分解し、${describeMaterials(materials)} を得ました。`);
}

export function buyMaterial(state: GameState, material: MaterialType, amount: number): ActionResult {
  const def = MATERIAL_DEFS[material];
  if (!def) return fail('不明な資材です。');
  if (!Number.isInteger(amount) || amount <= 0 || amount > 999) return fail('数量が正しくありません。');
  const cost = def.buyPrice * amount;
  const shortage = requireCash(state, cost);
  if (shortage) return shortage;
  spend(state, 'investments', cost);
  state.materials[material] += amount;
  return ok(`${def.name}を ${amount} 個購入しました（-${cost} G）。`);
}

export function sellMaterial(state: GameState, material: MaterialType, amount: number): ActionResult {
  const def = MATERIAL_DEFS[material];
  if (!def) return fail('不明な資材です。');
  if (!Number.isInteger(amount) || amount <= 0) return fail('数量が正しくありません。');
  if (state.materials[material] < amount) return fail(`${def.name}の在庫が足りません。`);
  state.materials[material] -= amount;
  const income = earn(state, 'marketSales', def.sellPrice * amount);
  return ok(`${def.name}を ${amount} 個売却しました（+${income} G）。`);
}
