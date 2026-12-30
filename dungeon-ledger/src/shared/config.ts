import type {
  CropType,
  EnemyArchetype,
  EraId,
  FacilityType,
  GrowthFocus,
  ItemCategory,
  MaterialType,
  ProductRecipeId,
  ShopLocationId,
  StaffRole,
  TechId,
  TrapType,
} from './types';

/**
 * すべての数値・固有名詞・バランス定数は初回バーティカルスライス用の「仮仕様」。
 * 決定事項と混同しないよう、調整時は本ファイルを中心に変更する。
 */
export const PROVISIONAL_CONFIG = {
  isProvisional: true,
  title: '境界砦の帳簿 — Bastion Ledger',
  coreResourceName: '蒼脈核',
  gridWidth: 16,
  gridHeight: 10,
  startingCash: 380,
  excavateCost: 15,
  barricadeCost: 20,
  barricadeMaxHp: 90,
  barricadeDailyUpkeep: 1,
  coreMaxHp: 100,
  coreRepairCostPerHp: 1.8,
  debtInterestRate: 0.1,
  bankruptDebtLimit: -500,
  maxDebtDaysBeforeBankrupt: 3,
  emergencyRebuildCost: 120,
  emergencyRebuildHpRatio: 0.6,
  warehouseBaseCapacity: 18,
  warehousePerLevelCapacity: 8,
  appraiseCost: 12,
  candidateRefreshCost: 25,
  trainStaffCost: 60,
  farmMaxPlots: 6,
  farmPlotUnlockCost: 180,
  farmPlotDailyUpkeep: 8,
  farmSoilImproveCashCost: 20,
  farmSoilImproveCompostCost: 2,
  farmBreedCost: 65,
  shopOpenCost: 250,
  shopMaxListings: 8,
  blackMarketBaseFeeRate: 0.08,
  blackMarketHeatFeeFactor: 0.003,
  blackMarketRaidHeatThreshold: 55,
  defaultBattleMaxSeconds: 90,
  defaultCleanupSeconds: 4.5,
  /** 資金繰りの逼迫警告：手元現金がこの倍率の維持費を下回り、かつ在庫資産が大きい場合 */
  liquidityWarningCashRatio: 1.2,
  liquidityWarningInventoryRatio: 1.8,
} as const;

export interface TrapDef {
  type: TrapType;
  name: string;
  shortTag: string;
  description: string;
  buildCost: number;
  dailyUpkeep: number;
  damage: number;
  cooldown: number;
  range: number;
  aoeRadius: number;
  maxDurability: number;
  wearPerTrigger: number;
  repairCostPerPoint: number;
  slowFactor?: number;
  slowDuration?: number;
  burnDamage?: number;
  burnDuration?: number;
  armorShred?: number;
  shockDuration?: number;
  interceptRadius?: number;
  era: EraId;
  requiredTech?: TechId;
  color: string;
}

export const TRAP_DEFS: Record<TrapType, TrapDef> = {
  spike_trap: {
    type: 'spike_trap',
    name: '鉄杭の床罠',
    shortTag: '',
    description: '踏んだ敵を下から突き上げる鉄杭の仕掛け。',
    buildCost: 45,
    dailyUpkeep: 3,
    damage: 16,
    cooldown: 1.1,
    range: 0.7,
    aoeRadius: 0.6,
    maxDurability: 100,
    wearPerTrigger: 6,
    repairCostPerPoint: 0.35,
    era: 1,
    color: '#9aa5b1',
  },
  tar_pit: {
    type: 'tar_pit',
    name: '瀝青の泥沼',
    shortTag: '',
    description: '粘度の高い瀝青を床に広げ、侵入者の足を取る。',
    buildCost: 40,
    dailyUpkeep: 2,
    damage: 0,
    cooldown: 0.6,
    range: 0.8,
    aoeRadius: 0.8,
    maxDurability: 120,
    wearPerTrigger: 4,
    repairCostPerPoint: 0.25,
    slowFactor: 0.5,
    slowDuration: 3.0,
    era: 1,
    color: '#5b4b3e',
  },
  dart_turret: {
    type: 'dart_turret',
    name: '連射矢台',
    shortTag: '',
    description: '一定の調子で短矢を放つ据え置き弩。',
    buildCost: 120,
    dailyUpkeep: 10,
    damage: 14,
    cooldown: 0.95,
    range: 3.2,
    aoeRadius: 0,
    maxDurability: 100,
    wearPerTrigger: 5,
    repairCostPerPoint: 0.65,
    era: 1,
    color: '#c9a25e',
  },
  flame_vent: {
    type: 'flame_vent',
    name: '火炎噴射孔',
    shortTag: '',
    description: '油圧で通路一帯へ火炎を吹き出す噴射孔。',
    buildCost: 220,
    dailyUpkeep: 24,
    damage: 34,
    cooldown: 2.1,
    range: 1.5,
    aoeRadius: 1.3,
    maxDurability: 80,
    wearPerTrigger: 12,
    repairCostPerPoint: 1.4,
    burnDamage: 7,
    burnDuration: 3.0,
    era: 1,
    color: '#e0643b',
  },
  shock_coil: {
    type: 'shock_coil',
    name: '雷紋コイル',
    shortTag: '',
    description: '蒼素を通じて高圧の電撃を放つ雷紋装置。',
    buildCost: 320,
    dailyUpkeep: 30,
    damage: 28,
    cooldown: 1.5,
    range: 2.8,
    aoeRadius: 0.9,
    maxDurability: 90,
    wearPerTrigger: 10,
    repairCostPerPoint: 1.6,
    armorShred: 0.45,
    shockDuration: 1.6,
    era: 2,
    requiredTech: 'shock_engineering',
    color: '#4fc3f7',
  },
  aegis_node: {
    type: 'aegis_node',
    name: '対砲撃遮蔽ノード',
    shortTag: '',
    description: '上空からの砲撃を受け止める地下防盾の節点。',
    buildCost: 280,
    dailyUpkeep: 26,
    damage: 0,
    cooldown: 4.0,
    range: 4.5,
    aoeRadius: 4.5,
    maxDurability: 100,
    wearPerTrigger: 14,
    repairCostPerPoint: 1.5,
    interceptRadius: 4.5,
    era: 3,
    requiredTech: 'aegis_shielding',
    color: '#6ce0b8',
  },
};

export interface FacilityDef {
  type: FacilityType;
  name: string;
  description: string;
  buildCost: number;
  baseUpkeep: number;
  upgradeBaseCost: number;
  maxLevel: number;
  baseCapacity: number;
  maxDurability: number;
  color: string;
}

export const FACILITY_DEFS: Record<FacilityType, FacilityDef> = {
  core: {
    type: 'core',
    name: '蒼脈核（保管中枢）',
    description: '一家が守り抜く希少資源。',
    buildCost: 0,
    baseUpkeep: 0,
    upgradeBaseCost: 300,
    maxLevel: 5,
    baseCapacity: 1,
    maxDurability: 100,
    color: '#38bdf8',
  },
  workshop: {
    type: 'workshop',
    name: '加工工房',
    description: '戦利品の修復と加工を行う作業場。',
    buildCost: 140,
    baseUpkeep: 10,
    upgradeBaseCost: 180,
    maxLevel: 5,
    baseCapacity: 2,
    maxDurability: 100,
    color: '#d99a4e',
  },
  warehouse: {
    type: 'warehouse',
    name: '戦利品倉庫',
    description: '戦利品を納める地下蔵。Lvごとに保管枠が拡張される。',
    buildCost: 110,
    baseUpkeep: 6,
    upgradeBaseCost: 150,
    maxLevel: 5,
    baseCapacity: 18,
    maxDurability: 100,
    color: '#8f9b78',
  },
  barracks: {
    type: 'barracks',
    name: '詰所・訓練房',
    description: '防衛担当の寝泊まりと鍛錬に使う詰所。',
    buildCost: 160,
    baseUpkeep: 12,
    upgradeBaseCost: 190,
    maxLevel: 5,
    baseCapacity: 3,
    maxDurability: 100,
    color: '#b8685c',
  },
  maintenance_bay: {
    type: 'maintenance_bay',
    name: '保線詰所',
    description: '罠と設備の点検・補修を担う保線所。',
    buildCost: 150,
    baseUpkeep: 11,
    upgradeBaseCost: 175,
    maxLevel: 5,
    baseCapacity: 2,
    maxDurability: 100,
    color: '#6ca0b8',
  },
  research_lab: {
    type: 'research_lab',
    name: '技術研究室',
    description: '戦利品の解析と新たな機構の設計を行う研究室。',
    buildCost: 210,
    baseUpkeep: 16,
    upgradeBaseCost: 230,
    maxLevel: 5,
    baseCapacity: 1,
    maxDurability: 100,
    color: '#9b7ed9',
  },
};

export interface MaterialDef {
  id: MaterialType;
  name: string;
  description: string;
  buyPrice: number;
  sellPrice: number;
}

export const MATERIAL_DEFS: Record<MaterialType, MaterialDef> = {
  iron_scrap: {
    id: 'iron_scrap',
    name: '鉄屑',
    description: '武具修復・罠補修の基礎資材。',
    buyPrice: 14,
    sellPrice: 8,
  },
  timber_stone: {
    id: 'timber_stone',
    name: '坑木と石材',
    description: '防柵や地下構造物の補修・加工に用いる。',
    buyPrice: 12,
    sellPrice: 7,
  },
  ether_shard: {
    id: 'ether_shard',
    name: '蒼素の欠片',
    description: '上位加工や研究、雷紋・遮蔽設備に使う蒼素片。',
    buyPrice: 48,
    sellPrice: 30,
  },
  ration_scraps: {
    id: 'ration_scraps',
    name: '食べ残し資材',
    description: '侵入者が落とした携帯食料の残り。地下農園の堆肥に回せる。',
    buyPrice: 10,
    sellPrice: 4,
  },
  rare_alloy: {
    id: 'rare_alloy',
    name: '特殊軍用合金',
    description: '鉄甲戦期以降の精鋭装備から採れる帝国軍用合金。',
    buyPrice: 85,
    sellPrice: 54,
  },
};

export interface ItemTemplate {
  templateId: string;
  name: string;
  description: string;
  category: ItemCategory;
  era: EraId;
  baseValue: number;
  blackMarketPreferred: boolean;
  combatBonus?: { attack: number; defense: number };
}

export const ITEM_TEMPLATES: Record<string, ItemTemplate> = {
  rusty_spear: {
    templateId: 'rusty_spear',
    name: '錆びた帝国歩兵槍',
    description: 'ヴァルグ帝国歩兵の支給槍。穂先に赤錆が浮いている。',
    category: 'weapon',
    era: 1,
    baseValue: 75,
    blackMarketPreferred: false,
    combatBonus: { attack: 5, defense: 1 },
  },
  iron_blade: {
    templateId: 'iron_blade',
    name: '白石の軍用直剣',
    description: '街道の守備隊にも出回る標準的な鋼の直剣。',
    category: 'weapon',
    era: 1,
    baseValue: 135,
    blackMarketPreferred: false,
    combatBonus: { attack: 9, defense: 2 },
  },
  a_nation_carbine: {
    templateId: 'a_nation_carbine',
    name: 'ヴァルグ式騎銃',
    description: 'ヴァルグ帝国騎兵が携行する短銃身の後装銃。',
    category: 'weapon',
    era: 2,
    baseValue: 260,
    blackMarketPreferred: true,
    combatBonus: { attack: 16, defense: 1 },
  },
  artisan_blade: {
    templateId: 'artisan_blade',
    name: '灰嶺鍛造の銘刀',
    description: '茎に古い鍛冶銘が刻まれた戦刀。出来の振れ幅が大きい。',
    category: 'weapon',
    era: 2,
    baseValue: 320,
    blackMarketPreferred: true,
    combatBonus: { attack: 20, defense: 4 },
  },
  tattered_mail: {
    templateId: 'tattered_mail',
    name: '傷んだ鉄鎖帷子',
    description: '環が所々切れた基礎的な鎖帷子。',
    category: 'armor',
    era: 1,
    baseValue: 88,
    blackMarketPreferred: false,
    combatBonus: { attack: 0, defense: 5 },
  },
  siege_cuirass: {
    templateId: 'siege_cuirass',
    name: '帝国攻城胸甲',
    description: '厚い鋼板を重ねたヴァルグ重装兵の胸甲。',
    category: 'armor',
    era: 2,
    baseValue: 240,
    blackMarketPreferred: false,
    combatBonus: { attack: 1, defense: 12 },
  },
  ether_lens: {
    templateId: 'ether_lens',
    name: '蒼脈導光レンズ',
    description: '帝国観測具から外された蒼脈加工の光学レンズ。',
    category: 'relic',
    era: 2,
    baseValue: 210,
    blackMarketPreferred: true,
  },
  ancient_compass: {
    templateId: 'ancient_compass',
    name: '灰嶺の旧式方位盤',
    description: '先の大戦の測量に使われた真鍮製の方位盤。',
    category: 'relic',
    era: 1,
    baseValue: 160,
    blackMarketPreferred: true,
  },
  a_nation_insignia: {
    templateId: 'a_nation_insignia',
    name: 'ヴァルグ黒鷲章',
    description: '帝国部隊の所属を示す黒鉄の徽章。',
    category: 'relic',
    era: 1,
    baseValue: 145,
    blackMarketPreferred: true,
  },
  battlefield_remains: {
    templateId: 'battlefield_remains',
    name: '戦場の残骸',
    description: '回収した兵装・装備の破片。分解か処分に回せる。',
    category: 'remains',
    era: 1,
    baseValue: 42,
    blackMarketPreferred: false,
  },
  shadow_moss_bundle: {
    templateId: 'shadow_moss_bundle',
    name: '灰陰苔の薬草束',
    description: '暗所で育つ販売用の薬草束。',
    category: 'crop',
    era: 1,
    baseValue: 55,
    blackMarketPreferred: false,
  },
  ironroot_crate: {
    templateId: 'ironroot_crate',
    name: '鉄根芋の木箱',
    description: '繊維質の根菜を詰めた販売用の木箱。',
    category: 'crop',
    era: 1,
    baseValue: 82,
    blackMarketPreferred: false,
  },
  azure_bloom_bundle: {
    templateId: 'azure_bloom_bundle',
    name: '蒼露花の花束',
    description: '冷涼な土を好む販売用の花束。',
    category: 'crop',
    era: 2,
    baseValue: 145,
    blackMarketPreferred: true,
  },
  field_kit_goods: {
    templateId: 'field_kit_goods',
    name: 'グレイル印の野戦修理袋',
    description: '鉄屑と坑木を束ねた店頭用の修理袋。',
    category: 'merchandise',
    era: 1,
    baseValue: 115,
    blackMarketPreferred: false,
  },
  herbal_salve_goods: {
    templateId: 'herbal_salve_goods',
    name: '灰陰苔の練り軟膏',
    description: '陰苔を練り上げた店頭用の軟膏。',
    category: 'merchandise',
    era: 1,
    baseValue: 155,
    blackMarketPreferred: false,
  },
  azure_tonic_goods: {
    templateId: 'azure_tonic_goods',
    name: '蒼露の精製薬瓶',
    description: '蒼露花と蒼素を調合した小瓶入りの薬液。',
    category: 'merchandise',
    era: 2,
    baseValue: 265,
    blackMarketPreferred: true,
  },
  refurbished_arms_goods: {
    templateId: 'refurbished_arms_goods',
    name: '再生兵装パック',
    description: '補修した古武具をまとめた軍装パック。',
    category: 'merchandise',
    era: 1,
    baseValue: 175,
    blackMarketPreferred: false,
  },
};

export interface EnemyDef {
  archetype: EnemyArchetype;
  name: string;
  era: EraId;
  maxHp: number;
  armor: number;
  attack: number;
  speed: number;
  range: number;
  attackCooldown: number;
  cashDropMin: number;
  cashDropMax: number;
  coreDamage: number;
  xpValue: number;
  color: string;
}

export const ENEMY_DEFS: Record<EnemyArchetype, EnemyDef> = {
  scout: {
    archetype: 'scout',
    name: '斥候兵',
    era: 1,
    maxHp: 46,
    armor: 0.05,
    attack: 7,
    speed: 1.55,
    range: 0.75,
    attackCooldown: 1.0,
    cashDropMin: 20,
    cashDropMax: 34,
    coreDamage: 10,
    xpValue: 18,
    color: '#e59a54',
  },
  infantry: {
    archetype: 'infantry',
    name: '正規歩兵',
    era: 1,
    maxHp: 78,
    armor: 0.14,
    attack: 11,
    speed: 1.15,
    range: 0.8,
    attackCooldown: 1.15,
    cashDropMin: 28,
    cashDropMax: 46,
    coreDamage: 15,
    xpValue: 26,
    color: '#d96b66',
  },
  sapper: {
    archetype: 'sapper',
    name: '工兵（罠破壊）',
    era: 1,
    maxHp: 68,
    armor: 0.1,
    attack: 14,
    speed: 1.08,
    range: 0.9,
    attackCooldown: 1.3,
    cashDropMin: 34,
    cashDropMax: 52,
    coreDamage: 12,
    xpValue: 30,
    color: '#c9a644',
  },
  heavy_trooper: {
    archetype: 'heavy_trooper',
    name: '重装歩兵',
    era: 2,
    maxHp: 155,
    armor: 0.36,
    attack: 16,
    speed: 0.82,
    range: 0.85,
    attackCooldown: 1.4,
    cashDropMin: 50,
    cashDropMax: 78,
    coreDamage: 22,
    xpValue: 44,
    color: '#8f9bad',
  },
  grenadier: {
    archetype: 'grenadier',
    name: '擲弾兵',
    era: 2,
    maxHp: 105,
    armor: 0.18,
    attack: 22,
    speed: 1.02,
    range: 2.2,
    attackCooldown: 2.0,
    cashDropMin: 58,
    cashDropMax: 90,
    coreDamage: 18,
    xpValue: 48,
    color: '#e07b42',
  },
  artillery_spotter: {
    archetype: 'artillery_spotter',
    name: '砲撃観測兵',
    era: 3,
    maxHp: 118,
    armor: 0.2,
    attack: 28,
    speed: 0.92,
    range: 4.5,
    attackCooldown: 4.8,
    cashDropMin: 82,
    cashDropMax: 128,
    coreDamage: 24,
    xpValue: 68,
    color: '#b07de8',
  },
  vanguard_knight: {
    archetype: 'vanguard_knight',
    name: '精鋭先遣騎士',
    era: 3,
    maxHp: 240,
    armor: 0.42,
    attack: 25,
    speed: 0.96,
    range: 1.0,
    attackCooldown: 1.25,
    cashDropMin: 110,
    cashDropMax: 165,
    coreDamage: 30,
    xpValue: 90,
    color: '#f0c659',
  },
};

export interface TechDef {
  id: TechId;
  name: string;
  description: string;
  rpCost: number;
  cashCost: number;
  eraHint: EraId;
  prerequisite?: TechId;
}

export const TECH_DEFS: Record<TechId, TechDef> = {
  reinforced_traps: {
    id: 'reinforced_traps',
    name: '機構強化',
    description: '全罠の最大耐久+25%、損耗率-20%。',
    rpCost: 20,
    cashCost: 90,
    eraHint: 1,
  },
  precision_refining: {
    id: 'precision_refining',
    name: '精密再生工学',
    description: '工房の加工品質上昇量+20%、加工費-15%。',
    rpCost: 24,
    cashCost: 110,
    eraHint: 1,
  },
  supply_chain: {
    id: 'supply_chain',
    name: '補給帳簿術',
    description: '施設維持費-12%、通常売却価格+8%。',
    rpCost: 28,
    cashCost: 130,
    eraHint: 1,
  },
  shock_engineering: {
    id: 'shock_engineering',
    name: '雷紋放電工学',
    description: '雷紋コイルを製作可能にする。',
    rpCost: 35,
    cashCost: 160,
    eraHint: 2,
    prerequisite: 'reinforced_traps',
  },
  hybrid_agronomy: {
    id: 'hybrid_agronomy',
    name: '地下交配農法',
    description: '副業農業の品種改良成功率+20%、収穫量ボーナス。',
    rpCost: 30,
    cashCost: 120,
    eraHint: 2,
  },
  aegis_shielding: {
    id: 'aegis_shielding',
    name: '対砲撃遮蔽理論',
    description: '対砲撃遮蔽ノードを製作可能にする。',
    rpCost: 48,
    cashCost: 220,
    eraHint: 3,
    prerequisite: 'shock_engineering',
  },
};

export interface CropDef {
  id: CropType;
  name: string;
  description: string;
  seedCost: number;
  daysRequired: number;
  templateId: string;
  minSoilQuality: number;
  breedDifficulty: number;
}

export const CROP_DEFS: Record<CropType, CropDef> = {
  shadow_moss: {
    id: 'shadow_moss',
    name: '陰苔（販売用）',
    description: '地下でも育つ販売用の陰苔。',
    seedCost: 16,
    daysRequired: 2,
    templateId: 'shadow_moss_bundle',
    minSoilQuality: 25,
    breedDifficulty: 0.45,
  },
  ironroot: {
    id: 'ironroot',
    name: '鉄根（販売用）',
    description: '繊維質が強く軍需向けに取引される根菜。',
    seedCost: 28,
    daysRequired: 3,
    templateId: 'ironroot_crate',
    minSoilQuality: 45,
    breedDifficulty: 0.58,
  },
  azure_bloom: {
    id: 'azure_bloom',
    name: '蒼露花の花束',
    description: '土壌の養分をよく吸う希少花。',
    seedCost: 52,
    daysRequired: 4,
    templateId: 'azure_bloom_bundle',
    minSoilQuality: 65,
    breedDifficulty: 0.7,
  },
};

export interface ShopLocationDef {
  id: ShopLocationId;
  name: string;
  description: string;
  dailyRent: number;
  trafficMultiplier: number;
  priceTolerance: number;
  preferredCategories: ItemCategory[];
}

export const SHOP_LOCATION_DEFS: Record<ShopLocationId, ShopLocationDef> = {
  frontier_post: {
    id: 'frontier_post',
    name: '灰嶺の宿場町・ケイル',
    description: '灰嶺峠の麓にある小さな宿場。賃料は控えめ。',
    dailyRent: 22,
    trafficMultiplier: 0.78,
    priceTolerance: 0.92,
    preferredCategories: ['crop', 'merchandise'],
  },
  military_road: {
    id: 'military_road',
    name: 'ソルナ軍用幹線・白石街道',
    description: '前線へ兵站を運ぶ荷馬車の往来が多い幹線路。',
    dailyRent: 48,
    trafficMultiplier: 1.28,
    priceTolerance: 1.08,
    preferredCategories: ['weapon', 'armor', 'merchandise'],
  },
  black_alley: {
    id: 'black_alley',
    name: '霧橋の裏夜市',
    description: '両国の目が届きにくい渓谷橋のたもとに立つ夜市。',
    dailyRent: 36,
    trafficMultiplier: 1.05,
    priceTolerance: 1.22,
    preferredCategories: ['relic', 'weapon', 'crop'],
  },
};

export interface ProductRecipeDef {
  id: ProductRecipeId;
  name: string;
  description: string;
  templateId: string;
  cashCost: number;
  materials: Partial<Record<MaterialType, number>>;
  requiredCropCategory?: CropType;
}

export const PRODUCT_RECIPES: Record<ProductRecipeId, ProductRecipeDef> = {
  field_kit: {
    id: 'field_kit',
    name: 'グレイル印の野戦修理袋',
    description: '鉄屑と坑木石材で仕立てる野戦修理袋。',
    templateId: 'field_kit_goods',
    cashCost: 22,
    materials: { iron_scrap: 2, timber_stone: 2 },
  },
  herbal_salve: {
    id: 'herbal_salve',
    name: '灰陰苔の練り軟膏',
    description: '陰苔を坑木容器へ詰めた軟膏。',
    templateId: 'herbal_salve_goods',
    cashCost: 28,
    materials: { timber_stone: 1 },
    requiredCropCategory: 'shadow_moss',
  },
  azure_tonic: {
    id: 'azure_tonic',
    name: '蒼露の精製薬瓶',
    description: '蒼露花と蒼素の欠片を合わせた薬液。',
    templateId: 'azure_tonic_goods',
    cashCost: 45,
    materials: { ether_shard: 1 },
    requiredCropCategory: 'azure_bloom',
  },
  refurbished_arms: {
    id: 'refurbished_arms',
    name: '再生兵装パック',
    description: '鉄屑を束ね直した軍装パック。',
    templateId: 'refurbished_arms_goods',
    cashCost: 34,
    materials: { iron_scrap: 4 },
  },
};

export const ERA_DEFS: Record<
  EraId,
  { id: EraId; name: string; minDay: number; description: string }
> = {
  1: {
    id: 1,
    name: '斥候戦期',
    minDay: 1,
    description: 'ヴァルグ帝国の斥候や歩兵が灰嶺峠から探りを入れてくる戦局。',
  },
  2: {
    id: 2,
    name: '鉄甲戦期',
    minDay: 7,
    description: 'ヴァルグ帝国が重装歩兵と擲弾兵を投入し始める本格侵攻期。',
  },
  3: {
    id: 3,
    name: '遠砲戦期',
    minDay: 15,
    description: '帝国の砲撃観測兵が尾根から地下砦へ遠距離砲撃を誘導する総力戦期。',
  },
};

export const ROLE_LABELS: Record<StaffRole, string> = {
  defender: '防衛担当',
  artisan: '職人',
  manager: '管理人',
  hauler: '回収・運搬',
  farmer: '農園担当',
  clerk: '店舗店員',
};

export const GROWTH_FOCUS_DEFS: Record<
  GrowthFocus,
  { id: GrowthFocus; name: string; description: string }
> = {
  ace_combat: {
    id: 'ace_combat',
    name: '前線特化',
    description: '攻撃・耐久の伸びを重視する。',
  },
  tactician: {
    id: 'tactician',
    name: '戦術指揮',
    description: '防衛隊全体へ攻撃・防御の補正を与える。',
  },
  master_smith: {
    id: 'master_smith',
    name: '鍛冶修練',
    description: '加工品質の上限・上昇量に補正を与える。',
  },
  appraiser: {
    id: 'appraiser',
    name: '目利き・相場',
    description: '鑑定精度と売却単価に補正を与える。',
  },
  logistics_lead: {
    id: 'logistics_lead',
    name: '保線・兵站',
    description: '回収速度と罠修理費に補正を与える。',
  },
  merchant: {
    id: 'merchant',
    name: '商務・農商',
    description: '店舗の成約率と作物売価に補正を与える。',
  },
};

export const CATEGORY_LABELS: Record<ItemCategory, string> = {
  weapon: '武器',
  armor: '防具',
  material: '素材',
  relic: '遺物',
  remains: '戦場の残骸',
  crop: '換金作物',
  merchandise: '店舗商品',
};
