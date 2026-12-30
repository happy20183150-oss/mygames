import { FACILITY_DEFS, PROVISIONAL_CONFIG, TECH_DEFS, TRAP_DEFS } from '../shared/config';
import type {
  ActionResult,
  DungeonTile,
  FacilityInstance,
  FacilityType,
  GameState,
  TechId,
  TrapInstance,
  TrapType,
} from '../shared/types';
import { requireCash, spend } from './ledger';
import { getTile, neighbours, wouldSealCore } from './pathfinding';
import { chance, makeId } from './rng';
import { logisticsRepairMultiplier } from './staff';
import { clamp, fail, ok, round1 } from './util';

const BARRICADE_REPAIR_PER_HP = 0.18;
const FACILITY_REPAIR_PER_POINT = 0.6;
/** Storage left when every warehouse has been demolished. */
const NO_WAREHOUSE_CAPACITY = 10;

export function hasTech(state: GameState, tech: TechId): boolean {
  return state.unlockedTechs.includes(tech);
}

export function facilitiesOf(state: GameState, type: FacilityType): FacilityInstance[] {
  return state.facilities.filter((facility) => facility.type === type);
}

/** Damaged rooms work at reduced efficiency until repaired. */
export function effectiveEfficiency(facility: FacilityInstance): number {
  return facility.efficiency * (0.5 + 0.5 * (facility.durability / facility.maxDurability));
}

export function bestFacility(state: GameState, type: FacilityType): FacilityInstance | null {
  let best: FacilityInstance | null = null;
  for (const facility of facilitiesOf(state, type)) {
    if (!best || facility.level > best.level) best = facility;
  }
  return best;
}

export function facilityUpkeepAt(type: FacilityType, level: number): number {
  return Math.round(FACILITY_DEFS[type].baseUpkeep * (1 + 0.35 * (level - 1)));
}

function capacityAt(type: FacilityType, level: number): number {
  const base = FACILITY_DEFS[type].baseCapacity;
  return type === 'warehouse'
    ? base + PROVISIONAL_CONFIG.warehousePerLevelCapacity * (level - 1)
    : base + (level - 1);
}

export function createFacility(
  id: string,
  type: FacilityType,
  x: number,
  y: number,
): FacilityInstance {
  const def = FACILITY_DEFS[type];
  return {
    id,
    type,
    x,
    y,
    level: 1,
    maxLevel: def.maxLevel,
    durability: def.maxDurability,
    maxDurability: def.maxDurability,
    dailyUpkeep: def.baseUpkeep,
    productionCapacity: def.baseCapacity,
    efficiency: 1,
  };
}

export function inventoryCapacity(state: GameState): number {
  const total = facilitiesOf(state, 'warehouse').reduce((sum, f) => sum + f.productionCapacity, 0);
  return total > 0 ? total : NO_WAREHOUSE_CAPACITY;
}

/** Equipped gear and shop stock do not occupy warehouse racks. */
export function inventoryUsed(state: GameState): number {
  return state.inventory.filter((item) => !item.equippedByStaffId && !item.listedInShopId).length;
}

export function hasStorage(state: GameState, count = 1): boolean {
  return inventoryUsed(state) + count <= inventoryCapacity(state);
}

export function trapMaxDurability(state: GameState, type: TrapType): number {
  const base = TRAP_DEFS[type].maxDurability;
  return hasTech(state, 'reinforced_traps') ? Math.round(base * 1.25) : base;
}

function maintenanceStrength(state: GameState): number {
  const bay = bestFacility(state, 'maintenance_bay');
  return bay ? clamp(0.08 + bay.level * 0.06, 0, 0.38) * effectiveEfficiency(bay) : 0;
}

export function trapWear(state: GameState, type: TrapType): number {
  const tech = hasTech(state, 'reinforced_traps') ? 0.8 : 1;
  return TRAP_DEFS[type].wearPerTrigger * tech * (1 - clamp(maintenanceStrength(state), 0, 0.5));
}

function repairMultiplier(state: GameState): number {
  return (1 - clamp(maintenanceStrength(state), 0, 0.5)) * logisticsRepairMultiplier(state);
}

export function trapRepairCost(state: GameState, trap: TrapInstance): number {
  const missing = trap.maxDurability - trap.durability;
  if (missing <= 0) return 0;
  return Math.max(
    1,
    Math.ceil(missing * TRAP_DEFS[trap.type].repairCostPerPoint * repairMultiplier(state)),
  );
}

/** Repair cost for whatever defensive work sits on the tile (trap or barricade). */
export function tileRepairCost(state: GameState, tile: DungeonTile): number {
  if (tile.trap) return trapRepairCost(state, tile.trap);
  if (tile.kind === 'barricade') {
    const missing = (tile.barricadeMaxHp ?? 0) - (tile.barricadeHp ?? 0);
    return missing > 0
      ? Math.max(1, Math.ceil(missing * BARRICADE_REPAIR_PER_HP * repairMultiplier(state)))
      : 0;
  }
  return 0;
}

export function allTiles(state: GameState): DungeonTile[] {
  return state.dungeon.tiles.flat();
}

export function totalTrapRepairCost(state: GameState): number {
  return allTiles(state).reduce((sum, tile) => sum + tileRepairCost(state, tile), 0);
}

function restoreTile(tile: DungeonTile): void {
  if (tile.trap) tile.trap.durability = tile.trap.maxDurability;
  else if (tile.kind === 'barricade') tile.barricadeHp = tile.barricadeMaxHp ?? 0;
}

export function syncCoreFacility(state: GameState): void {
  const core = state.facilities.find((facility) => facility.type === 'core');
  if (!core) return;
  core.durability = state.coreHp;
  core.maxDurability = state.coreMaxHp;
}

// ---------------------------------------------------------------- dungeon editing

export function excavateTile(state: GameState, x: number, y: number): ActionResult {
  const tile = getTile(state.dungeon, x, y);
  if (!tile || tile.kind !== 'rock') return fail('掘削できる岩盤ではありません。');
  if (!neighbours(state.dungeon, x, y).some((near) => near.kind !== 'rock')) {
    return fail('既存の通路や部屋に隣接した岩盤だけ掘削できます。');
  }
  const shortage = requireCash(state, PROVISIONAL_CONFIG.excavateCost);
  if (shortage) return shortage;
  spend(state, 'investments', PROVISIONAL_CONFIG.excavateCost);
  tile.kind = 'floor';
  if (chance(state, 0.3)) {
    state.materials.timber_stone += 1;
    return ok('岩盤を掘削し、石材を 1 つ確保しました。');
  }
  return ok('岩盤を掘削しました。');
}

export function placeBarricade(state: GameState, x: number, y: number): ActionResult {
  const tile = getTile(state.dungeon, x, y);
  if (!tile || tile.kind !== 'floor') return fail('防柵は床にのみ設置できます。');
  if (tile.trap) return fail('罠のあるマスには防柵を置けません。');
  const shortage = requireCash(state, PROVISIONAL_CONFIG.barricadeCost);
  if (shortage) return shortage;
  spend(state, 'investments', PROVISIONAL_CONFIG.barricadeCost);
  tile.kind = 'barricade';
  tile.barricadeHp = PROVISIONAL_CONFIG.barricadeMaxHp;
  tile.barricadeMaxHp = PROVISIONAL_CONFIG.barricadeMaxHp;
  return ok('防柵を設置しました。');
}

export function placeTrap(
  state: GameState,
  x: number,
  y: number,
  trapType: TrapType,
): ActionResult {
  const def = TRAP_DEFS[trapType];
  if (!def) return fail('不明な罠です。');
  const tile = getTile(state.dungeon, x, y);
  if (!tile || tile.kind !== 'floor') return fail('罠は床にのみ設置できます。');
  if (tile.trap) return fail('すでに罠が設置されています。');
  if (def.requiredTech && !hasTech(state, def.requiredTech)) {
    return fail(`技術「${TECH_DEFS[def.requiredTech].name}」が必要です。`);
  }
  const shortage = requireCash(state, def.buildCost);
  if (shortage) return shortage;
  spend(state, 'investments', def.buildCost);
  const maxDurability = trapMaxDurability(state, trapType);
  tile.trap = { type: trapType, durability: maxDurability, maxDurability, triggersTotal: 0 };
  return ok(`${def.name}を設置しました（維持費 ${def.dailyUpkeep} G/日）。`);
}

export function buildFacility(
  state: GameState,
  x: number,
  y: number,
  facilityType: Exclude<FacilityType, 'core'>,
): ActionResult {
  const def = FACILITY_DEFS[facilityType];
  if (!def || (facilityType as FacilityType) === 'core') return fail('不明な施設です。');
  const tile = getTile(state.dungeon, x, y);
  if (!tile || tile.kind !== 'floor' || tile.trap) {
    return fail('施設は罠のない床にのみ建設できます。');
  }
  if (wouldSealCore(state.dungeon, x, y)) {
    return fail('入口から蒼脈核への経路を完全に塞ぐ配置はできません。');
  }
  const shortage = requireCash(state, def.buildCost);
  if (shortage) return shortage;
  spend(state, 'investments', def.buildCost);
  const facility = createFacility(makeId(state, 'fac'), facilityType, x, y);
  state.facilities.push(facility);
  tile.kind = 'facility';
  tile.facilityId = facility.id;
  for (const member of state.staff) {
    const post = member.assignment;
    if (post.kind === 'tile' && post.x === x && post.y === y) member.assignment = { kind: 'idle' };
  }
  return ok(`${def.name}を建設しました。`);
}

export function demolishTile(state: GameState, x: number, y: number): ActionResult {
  const tile = getTile(state.dungeon, x, y);
  if (!tile) return fail('範囲外です。');
  if (tile.trap) {
    const name = TRAP_DEFS[tile.trap.type].name;
    tile.trap = null;
    state.materials.iron_scrap += 1;
    return ok(`${name}を撤去し、鉄屑を 1 つ回収しました。`);
  }
  if (tile.kind === 'barricade') {
    tile.kind = 'floor';
    delete tile.barricadeHp;
    delete tile.barricadeMaxHp;
    return ok('防柵を撤去しました。');
  }
  if (tile.kind === 'facility') {
    const facility = state.facilities.find((entry) => entry.id === tile.facilityId);
    if (!facility) return fail('施設が見つかりません。');
    if (
      (facility.type === 'workshop' || facility.type === 'research_lab') &&
      state.workshopJobs.length > 0
    ) {
      return fail('作業中の品があるため撤去できません。');
    }
    state.facilities = state.facilities.filter((entry) => entry.id !== facility.id);
    tile.kind = 'floor';
    tile.facilityId = null;
    for (const member of state.staff) {
      const post = member.assignment;
      if (post.kind === 'facility' && post.facilityId === facility.id) {
        member.assignment = { kind: 'idle' };
      }
    }
    state.materials.timber_stone += 2;
    return ok(`${FACILITY_DEFS[facility.type].name}を撤去し、坑木と石材を 2 つ回収しました。`);
  }
  return fail('撤去できる設備がありません。');
}

export function repairTile(state: GameState, x: number, y: number): ActionResult {
  const tile = getTile(state.dungeon, x, y);
  if (!tile || (!tile.trap && tile.kind !== 'barricade')) return fail('修理できる設備がありません。');
  const cost = tileRepairCost(state, tile);
  if (cost <= 0) return fail('損傷はありません。');
  const shortage = requireCash(state, cost);
  if (shortage) return shortage;
  spend(state, 'repairs', cost);
  restoreTile(tile);
  return ok(`設備を修理しました（-${cost} G）。`);
}

/** Repairs cheapest-first so a tight budget restores as many works as possible. */
export function repairAllTraps(state: GameState): ActionResult {
  const damaged = allTiles(state)
    .map((tile) => ({ tile, cost: tileRepairCost(state, tile) }))
    .filter((entry) => entry.cost > 0)
    .sort((a, b) => a.cost - b.cost);
  if (damaged.length === 0) return fail('修理が必要な罠・防柵はありません。');
  let repaired = 0;
  let total = 0;
  for (const { tile, cost } of damaged) {
    if (state.cash < cost) break;
    spend(state, 'repairs', cost);
    restoreTile(tile);
    repaired += 1;
    total += cost;
  }
  if (repaired === 0) return fail('資金不足のため修理できませんでした。');
  return ok(
    repaired === damaged.length
      ? `罠・防柵 ${repaired} 基を修理しました（-${total} G）。`
      : `資金の範囲で ${repaired}/${damaged.length} 基を修理しました（-${total} G）。`,
  );
}

export function repairCore(state: GameState): ActionResult {
  const missing = state.coreMaxHp - state.coreHp;
  if (missing <= 0) return fail('蒼脈核は損傷していません。');
  if (state.cash < Math.ceil(PROVISIONAL_CONFIG.coreRepairCostPerHp)) {
    return fail('資金が足りません。');
  }
  // Partial repair keeps a cash-poor household able to recover gradually.
  const affordable = Math.floor(state.cash / PROVISIONAL_CONFIG.coreRepairCostPerHp);
  const restored = Math.min(missing, affordable);
  const cost = Math.min(state.cash, Math.ceil(restored * PROVISIONAL_CONFIG.coreRepairCostPerHp));
  spend(state, 'repairs', cost);
  state.coreHp = Math.min(state.coreMaxHp, state.coreHp + restored);
  syncCoreFacility(state);
  return ok(`蒼脈核を ${Math.round(restored)} 回復しました（-${cost} G）。`);
}

// ---------------------------------------------------------------- facilities & research

export function facilityUpgradeCost(facility: FacilityInstance): number {
  return FACILITY_DEFS[facility.type].upgradeBaseCost * facility.level;
}

export function upgradeFacility(state: GameState, facilityId: string): ActionResult {
  const facility = state.facilities.find((entry) => entry.id === facilityId);
  if (!facility) return fail('施設が見つかりません。');
  if (facility.level >= facility.maxLevel) return fail('すでに最大レベルです。');
  const cost = facilityUpgradeCost(facility);
  const shortage = requireCash(state, cost);
  if (shortage) return shortage;
  spend(state, 'investments', cost);
  facility.level += 1;
  facility.dailyUpkeep = facilityUpkeepAt(facility.type, facility.level);
  facility.productionCapacity = capacityAt(facility.type, facility.level);
  facility.efficiency = Math.round((1 + 0.12 * (facility.level - 1)) * 100) / 100;
  if (facility.type === 'core') {
    state.coreMaxHp += 25;
    state.coreHp += 25;
    syncCoreFacility(state);
  } else {
    facility.maxDurability += 20;
    facility.durability = Math.min(facility.maxDurability, facility.durability + 20);
  }
  return ok(`${FACILITY_DEFS[facility.type].name}を Lv${facility.level} に拡張しました（-${cost} G）。`);
}

export function facilityRepairCost(state: GameState, facility: FacilityInstance): number {
  const missing = facility.maxDurability - facility.durability;
  return missing > 0
    ? Math.max(1, Math.ceil(missing * FACILITY_REPAIR_PER_POINT * repairMultiplier(state)))
    : 0;
}

export function repairFacility(state: GameState, facilityId: string): ActionResult {
  const facility = state.facilities.find((entry) => entry.id === facilityId);
  if (!facility) return fail('施設が見つかりません。');
  if (facility.type === 'core') return repairCore(state);
  const cost = facilityRepairCost(state, facility);
  if (cost <= 0) return fail('損傷はありません。');
  const shortage = requireCash(state, cost);
  if (shortage) return shortage;
  spend(state, 'repairs', cost);
  facility.durability = facility.maxDurability;
  return ok(`${FACILITY_DEFS[facility.type].name}を修理しました（-${cost} G）。`);
}

export function damageFacility(facility: FacilityInstance, amount: number): void {
  facility.durability = round1(Math.max(0, facility.durability - amount));
}

export function unlockTech(state: GameState, techId: TechId): ActionResult {
  const def = TECH_DEFS[techId];
  if (!def) return fail('不明な技術です。');
  if (hasTech(state, techId)) return fail('すでに習得済みです。');
  if (def.prerequisite && !hasTech(state, def.prerequisite)) {
    return fail(`前提技術「${TECH_DEFS[def.prerequisite].name}」が必要です。`);
  }
  if (state.researchPoints < def.rpCost) {
    return fail(`研究点が足りません（必要 ${def.rpCost} RP／所持 ${state.researchPoints} RP）。`);
  }
  const shortage = requireCash(state, def.cashCost);
  if (shortage) return shortage;
  spend(state, 'investments', def.cashCost);
  state.researchPoints -= def.rpCost;
  state.unlockedTechs.push(techId);
  if (techId === 'reinforced_traps') {
    for (const tile of allTiles(state)) {
      if (!tile.trap) continue;
      const max = trapMaxDurability(state, tile.trap.type);
      // A broken trap stays broken until someone actually repairs it.
      if (tile.trap.durability > 0) tile.trap.durability += max - tile.trap.maxDurability;
      tile.trap.maxDurability = max;
    }
  }
  return ok(`技術「${def.name}」を習得しました。`);
}

/** Per-facility upkeep after tech and on-site manager savings. */
export function facilityDailyCost(state: GameState, facility: FacilityInstance): number {
  let bestManager = 0;
  for (const member of state.staff) {
    const post = member.assignment;
    if (member.role === 'manager' && post.kind === 'facility' && post.facilityId === facility.id) {
      bestManager = Math.max(bestManager, member.stats.logistics);
    }
  }
  const tech = hasTech(state, 'supply_chain') ? 0.88 : 1;
  return facility.dailyUpkeep * tech * (1 - clamp(bestManager * 0.004, 0, 0.3));
}

export function dailyResearchPoints(state: GameState): number {
  let total = 0;
  for (const lab of facilitiesOf(state, 'research_lab')) {
    const helper = state.staff
      .filter((m) => m.assignment.kind === 'facility' && m.assignment.facilityId === lab.id)
      .reduce((best, m) => Math.max(best, m.stats.craft, m.stats.appraise), 0);
    total += (2 + lab.level * 2) * effectiveEfficiency(lab) * (1 + helper * 0.012);
  }
  return Math.round(total);
}
