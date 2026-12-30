export type GamePhase =
  | 'planning'
  | 'battle'
  | 'settlement'
  | 'collapsed'
  | 'bankrupt';

export type EraId = 1 | 2 | 3;

export interface GridPos {
  x: number;
  y: number;
}

export type TileKind =
  | 'rock'
  | 'floor'
  | 'entrance'
  | 'core'
  | 'barricade'
  | 'facility';

export type TrapType =
  | 'spike_trap'
  | 'tar_pit'
  | 'dart_turret'
  | 'flame_vent'
  | 'shock_coil'
  | 'aegis_node';

export type FacilityType =
  | 'core'
  | 'workshop'
  | 'warehouse'
  | 'barracks'
  | 'maintenance_bay'
  | 'research_lab';

export type MaterialType =
  | 'iron_scrap'
  | 'ether_shard'
  | 'timber_stone'
  | 'ration_scraps'
  | 'rare_alloy';

export type ItemCategory =
  | 'weapon'
  | 'armor'
  | 'material'
  | 'relic'
  | 'remains'
  | 'crop'
  | 'merchandise';

export type ItemRarity = 'common' | 'uncommon' | 'rare' | 'masterwork';

export type StaffRole =
  | 'defender'
  | 'artisan'
  | 'manager'
  | 'hauler'
  | 'farmer'
  | 'clerk';

export type GrowthFocus =
  | 'ace_combat'
  | 'tactician'
  | 'master_smith'
  | 'appraiser'
  | 'logistics_lead'
  | 'merchant';

export type TechId =
  | 'reinforced_traps'
  | 'precision_refining'
  | 'shock_engineering'
  | 'aegis_shielding'
  | 'hybrid_agronomy'
  | 'supply_chain';

export type CropType = 'shadow_moss' | 'ironroot' | 'azure_bloom';

export type ShopLocationId = 'frontier_post' | 'military_road' | 'black_alley';

export type ProductRecipeId =
  | 'field_kit'
  | 'herbal_salve'
  | 'azure_tonic'
  | 'refurbished_arms';

export type EnemyArchetype =
  | 'scout'
  | 'infantry'
  | 'sapper'
  | 'heavy_trooper'
  | 'grenadier'
  | 'artillery_spotter'
  | 'vanguard_knight';

export type GoalMetric =
  | 'cash'
  | 'net_worth'
  | 'day'
  | 'workshop_level'
  | 'masterwork_sold'
  | 'defeated_enemies';

export interface TrapInstance {
  type: TrapType;
  durability: number;
  maxDurability: number;
  triggersTotal: number;
}

export interface DungeonTile {
  x: number;
  y: number;
  kind: TileKind;
  trap: TrapInstance | null;
  facilityId: string | null;
  barricadeHp?: number;
  barricadeMaxHp?: number;
}

export interface DungeonMap {
  width: number;
  height: number;
  entrance: GridPos;
  core: GridPos;
  /** Row-major array: tiles[y][x] */
  tiles: DungeonTile[][];
}

export interface FacilityInstance {
  id: string;
  type: FacilityType;
  x: number;
  y: number;
  level: number;
  maxLevel: number;
  durability: number;
  maxDurability: number;
  dailyUpkeep: number;
  productionCapacity: number;
  efficiency: number;
}

export interface ItemInstance {
  id: string;
  templateId: string;
  name: string;
  description: string;
  category: ItemCategory;
  era: EraId;
  baseValue: number;
  /** 1..100 */
  quality: number;
  /** 1..100 */
  condition: number;
  /** 1..100 (hidden when appraised === false) */
  potential: number;
  appraised: boolean;
  rarity: ItemRarity;
  upgradeStage: 0 | 1 | 2 | 3;
  investedCost: number;
  blackMarketPreferred: boolean;
  combatBonus?: { attack: number; defense: number };
  lockedByJobId?: string;
  equippedByStaffId?: string;
  listedInShopId?: string;
}

export interface WorkshopJob {
  id: string;
  itemId: string;
  kind: 'repair' | 'refine' | 'research';
  assignedStaffId: string | null;
  daysRemaining: number;
  totalDays: number;
  upfrontCost: number;
  materialCost: Partial<Record<MaterialType, number>>;
}

export interface StaffStats {
  combat: number;
  craft: number;
  appraise: number;
  logistics: number;
  commerce: number;
  agronomy: number;
}

export type StaffAssignment =
  | { kind: 'idle' }
  | { kind: 'tile'; x: number; y: number }
  | { kind: 'facility'; facilityId: string }
  | { kind: 'farm' }
  | { kind: 'shop' };

export type CareerStage = 'rookie' | 'prime' | 'veteran' | 'retiring';

export interface StaffMember {
  id: string;
  name: string;
  title: string;
  isFamily: boolean;
  role: StaffRole;
  aptitude: StaffRole;
  growthFocus: GrowthFocus;
  level: number;
  xp: number;
  xpToNext: number;
  dailyWage: number;
  /** 0..100 */
  morale: number;
  stats: StaffStats;
  ageDays: number;
  careerMaxDays: number;
  careerStage: CareerStage;
  equippedWeaponId: string | null;
  equippedArmorId: string | null;
  assignment: StaffAssignment;
}

export interface StaffCandidate {
  id: string;
  name: string;
  title: string;
  aptitude: StaffRole;
  hireCost: number;
  dailyWage: number;
  stats: StaffStats;
  careerMaxDays: number;
}

export interface MarketNewsEvent {
  id: string;
  day: number;
  headline: string;
  detail: string;
  categoryImpact: Partial<Record<ItemCategory, number>>;
  durationDays: number;
}

export interface MarketState {
  demandByCategory: Record<ItemCategory, number>;
  historyByCategory: Record<ItemCategory, number[]>;
  saturationByCategory: Record<ItemCategory, number>;
  /** 0..100 */
  blackMarketHeat: number;
  news: MarketNewsEvent[];
}

export interface FarmPlot {
  id: string;
  /** 0..100 */
  soilQuality: number;
  cropType: CropType | null;
  daysGrown: number;
  daysRequired: number;
  strainGrade: number;
  fertilizedWithCompost: boolean;
  readyToHarvest: boolean;
}

export interface FarmState {
  plots: FarmPlot[];
  maxPlots: number;
  strainGrades: Record<CropType, number>;
  totalRevenue: number;
  totalExpense: number;
  lastDayNet: number;
}

export interface ShopListing {
  id: string;
  itemId: string;
  itemName: string;
  category: ItemCategory;
  quality: number;
  baseMarketPrice: number;
  markupPercent: number;
  askingPrice: number;
  daysListed: number;
}

export interface ShopState {
  isOpen: boolean;
  locationId: ShopLocationId;
  listings: ShopListing[];
  /** 0..100 */
  reputation: number;
  totalRevenue: number;
  totalExpense: number;
  lastDaySalesCount: number;
  lastDayRevenue: number;
  lastDayNet: number;
}

export interface PendingSpawn {
  archetype: EnemyArchetype;
  spawnAtSeconds: number;
}

export interface BattleEnemy {
  id: string;
  archetype: EnemyArchetype;
  name: string;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  armor: number;
  attack: number;
  speed: number;
  range: number;
  attackCooldown: number;
  state:
    | 'advancing'
    | 'fighting'
    | 'attacking_core'
    | 'bombarding'
    | 'retreating'
    | 'dead';
  slowTimer: number;
  shockTimer: number;
  burnTimer: number;
  pathIndex: number;
  path: GridPos[];
  facing: number;
}

export interface BattleDefender {
  staffId: string;
  name: string;
  role: StaffRole;
  x: number;
  y: number;
  homeX: number;
  homeY: number;
  hp: number;
  maxHp: number;
  attack: number;
  defense: number;
  attackCooldown: number;
  state: 'guarding' | 'fighting' | 'collecting' | 'returning' | 'downed';
  carryingLootId: string | null;
}

export interface BattleLootDrop {
  id: string;
  x: number;
  y: number;
  label: string;
  category: ItemCategory | 'cash';
  cashAmount: number;
  itemInstance: ItemInstance | null;
  materialGrant?: Partial<Record<MaterialType, number>>;
  collected: boolean;
  collectorStaffId: string | null;
}

export interface BattleProjectile {
  id: string;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  progress: number;
  kind: 'dart' | 'flame' | 'shock' | 'shell' | 'slash';
}

export interface BattleVisualEffect {
  id: string;
  x: number;
  y: number;
  kind:
    | 'hit'
    | 'trap_spike'
    | 'trap_tar'
    | 'trap_flame'
    | 'trap_shock'
    | 'loot_pickup'
    | 'bombard_warn'
    | 'bombard_hit'
    | 'aegis_block';
  ttl: number;
  maxTtl: number;
  text?: string;
}

export interface BattleLogEntry {
  time: number;
  text: string;
  severity: 'info' | 'combat' | 'loot' | 'warning';
}

export interface BattleStats {
  totalEnemies: number;
  defeated: number;
  escaped: number;
  coreDamage: number;
  cashLooted: number;
  itemsDropped: number;
  itemsCollected: number;
  trapsTriggered: number;
  bombardmentsBlocked: number;
  bombardmentsHit: number;
}

export interface BattleState {
  waveNumber: number;
  raidName: string;
  raidIntensity: 'recon' | 'assault' | 'siege';
  elapsedSeconds: number;
  speed: 0 | 1 | 2 | 4;
  stage: 'active' | 'cleanup' | 'finished';
  spawnQueue: PendingSpawn[];
  enemies: BattleEnemy[];
  defenders: BattleDefender[];
  lootDrops: BattleLootDrop[];
  projectiles: BattleProjectile[];
  effects: BattleVisualEffect[];
  trapRuntime: Record<string, { cooldown: number; activeFlash: number }>;
  stats: BattleStats;
  log: BattleLogEntry[];
}

export interface RaidForecast {
  isRaidDay: boolean;
  intensity: 'none' | 'recon' | 'assault' | 'siege';
  raidName: string;
  estimatedCount: number;
  archetypes: EnemyArchetype[];
  warning?: string;
}

export interface SettlementBattleSummary {
  raidName: string;
  intensity: 'recon' | 'assault' | 'siege';
  defeated: number;
  totalEnemies: number;
  escaped: number;
  coreDamage: number;
  cashLooted: number;
  recoveredItems: Array<{
    id: string;
    name: string;
    category: ItemCategory;
    rarity: ItemRarity;
    condition: number;
  }>;
  recoveredMaterials: Partial<Record<MaterialType, number>>;
  trapsTriggered: number;
  estimatedTrapRepairCost: number;
  bombardmentsBlocked: number;
  bombardmentsHit: number;
}

export interface DailyLedgerRecord {
  day: number;
  era: EraId;
  hadRaid: boolean;
  raidIntensity: 'none' | 'recon' | 'assault' | 'siege';
  cashBefore: number;
  cashAfter: number;
  revenue: {
    lootCash: number;
    marketSales: number;
    blackMarketSales: number;
    farmSales: number;
    shopSales: number;
    total: number;
  };
  expenses: {
    facilityUpkeep: number;
    trapUpkeep: number;
    staffWages: number;
    repairs: number;
    investments: number;
    sideBusinessUpkeep: number;
    debtInterest: number;
    total: number;
  };
  netProfit: number;
  inventoryAssetValue: number;
  facilityAssetValue: number;
  totalNetWorth: number;
  battleSummary: SettlementBattleSummary | null;
  highlights: string[];
}

export interface TodayTransactions {
  dayStartCash: number;
  marketSales: number;
  blackMarketSales: number;
  farmSales: number;
  shopSales: number;
  lootCash: number;
  repairs: number;
  investments: number;
  sideBusinessExpense: number;
  highlights: string[];
}

export interface SandboxGoal {
  id: string;
  title: string;
  metric: GoalMetric;
  targetValue: number;
  currentValue: number;
  completed: boolean;
}

export interface FinancialForecast {
  cash: number;
  facilityUpkeep: number;
  trapUpkeep: number;
  staffWages: number;
  sideBusinessUpkeep: number;
  debtInterest: number;
  totalFixedExpenses: number;
  damagedTrapsRepairCost: number;
  estimatedInventoryValue: number;
  estimatedFacilityValue: number;
  projectedCashAfterFixed: number;
  liquidityWarning: boolean;
  warningMessage: string | null;
}

export interface ItemValuation {
  itemId: string;
  normalPrice: number;
  blackMarketPrice: number;
  blackMarketFee: number;
  repairCost: number;
  repairMaterials: Partial<Record<MaterialType, number>>;
  refineCost: number;
  refineMaterials: Partial<Record<MaterialType, number>>;
  projectedNormalAfterRepair: number;
  projectedNormalAfterRefine: number;
  projectedRefineNetGain: number;
  isLikelyProfitableToRefine: boolean;
  currentProfitVsInvested: number;
}

export interface LifetimeStats {
  defeatedEnemies: number;
  masterworkSold: number;
  totalRevenue: number;
  totalExpenses: number;
  retirements: number;
}

export interface GameState {
  version: number;
  seed: number;
  rngState: number;
  day: number;
  era: EraId;
  phase: GamePhase;
  cash: number;
  debtDays: number;
  coreHp: number;
  coreMaxHp: number;
  researchPoints: number;
  unlockedTechs: TechId[];
  dungeon: DungeonMap;
  facilities: FacilityInstance[];
  inventory: ItemInstance[];
  materials: Record<MaterialType, number>;
  workshopJobs: WorkshopJob[];
  staff: StaffMember[];
  candidates: StaffCandidate[];
  market: MarketState;
  farm: FarmState;
  shop: ShopState;
  battle: BattleState | null;
  nextRaidForecast: RaidForecast;
  todayTransactions: TodayTransactions;
  ledger: DailyLedgerRecord[];
  lastSettlement: DailyLedgerRecord | null;
  goals: SandboxGoal[];
  lifetimeStats: LifetimeStats;
  notifications: string[];
}

export type GameAction =
  // Dungeon editing
  | { type: 'EXCAVATE_TILE'; x: number; y: number }
  | { type: 'PLACE_BARRICADE'; x: number; y: number }
  | { type: 'PLACE_TRAP'; x: number; y: number; trapType: TrapType }
  | { type: 'BUILD_FACILITY'; x: number; y: number; facilityType: Exclude<FacilityType, 'core'> }
  | { type: 'DEMOLISH_TILE'; x: number; y: number }
  | { type: 'REPAIR_TRAP'; x: number; y: number }
  | { type: 'REPAIR_ALL_TRAPS' }
  | { type: 'REPAIR_CORE' }
  // Facilities & research
  | { type: 'UPGRADE_FACILITY'; facilityId: string }
  | { type: 'REPAIR_FACILITY'; facilityId: string }
  | { type: 'UNLOCK_TECH'; techId: TechId }
  // Time & battle
  | { type: 'START_DAY'; provokeRaid?: boolean }
  | { type: 'SET_BATTLE_SPEED'; speed: 0 | 1 | 2 | 4 }
  | { type: 'FINISH_SETTLEMENT'; repairAllTraps?: boolean }
  | { type: 'EMERGENCY_REBUILD' }
  // Items & workshop & market
  | { type: 'APPRAISE_ITEM'; itemId: string }
  | { type: 'START_WORKSHOP_JOB'; itemId: string; kind: 'repair' | 'refine' | 'research'; staffId?: string | null }
  | { type: 'DISMANTLE_ITEM'; itemId: string }
  | { type: 'SELL_ITEM'; itemId: string; channel: 'normal' | 'black_market' }
  | { type: 'BUY_MATERIAL'; material: MaterialType; amount: number }
  | { type: 'SELL_MATERIAL'; material: MaterialType; amount: number }
  // Staff
  | { type: 'HIRE_STAFF'; candidateId: string }
  | { type: 'REFRESH_CANDIDATES' }
  | { type: 'DISMISS_STAFF'; staffId: string }
  | { type: 'SET_STAFF_ROLE'; staffId: string; role: StaffRole }
  | { type: 'SET_STAFF_GROWTH_FOCUS'; staffId: string; focus: GrowthFocus }
  | { type: 'ASSIGN_STAFF'; staffId: string; assignment: StaffAssignment }
  | { type: 'TRAIN_STAFF'; staffId: string }
  | { type: 'EQUIP_ITEM'; staffId: string; itemId: string; slot: 'weapon' | 'armor' }
  | { type: 'UNEQUIP_ITEM'; staffId: string; slot: 'weapon' | 'armor' }
  // Farm (side business — crops are commercial goods, never family food)
  | { type: 'UNLOCK_FARM_PLOT' }
  | { type: 'IMPROVE_PLOT_SOIL'; plotId: string; useCompost: boolean }
  | { type: 'PLANT_CROP'; plotId: string; cropType: CropType }
  | { type: 'HARVEST_PLOT'; plotId: string }
  | { type: 'BREED_CROP'; cropType: CropType }
  // Shop (side business)
  | { type: 'OPEN_SHOP'; locationId: ShopLocationId }
  | { type: 'CHANGE_SHOP_LOCATION'; locationId: ShopLocationId }
  | { type: 'LIST_SHOP_ITEM'; itemId: string; markupPercent: number }
  | { type: 'UNLIST_SHOP_ITEM'; listingId: string }
  | { type: 'CRAFT_SHOP_PRODUCT'; recipeId: ProductRecipeId }
  // Sandbox goals & misc
  | { type: 'ADD_GOAL'; title: string; metric: GoalMetric; targetValue: number }
  | { type: 'REMOVE_GOAL'; goalId: string }
  | { type: 'CLEAR_NOTIFICATION' };

export interface ActionResult {
  ok: boolean;
  message: string;
}

export interface SaveData {
  version: number;
  savedAt: string;
  state: GameState;
}
