import type {
  AABB,
  DecorativeBuildingSpec,
  EnterableBuildingId,
  EnterableBuildingSpec,
  ExteriorPropSpec,
  HeistNodeSpec,
  HomeDynamicPropSpec,
  JugglerMachineSpec,
  MapId,
  NpcSpawnSpec,
  RoadRect,
  SecurityCameraSpec,
  Vec3,
  WallSegment,
  WaypointNode
} from '../types/contracts';

/* ============================================================================
 * MAP 1: HOME SAFEHOUSE & GARAGE (Shack → Modern House → Coastal Villa!)
 * Playable: X in [-24, 24], Z in [-20, 22]
 * ============================================================================ */

export const HOME_WORLD_BOUNDS = {
  minX: -24,
  maxX: 34,
  minZ: -20,
  maxZ: 22
} as const;

export const HOME_PLAYER_SPAWN = {
  pos: { x: -6, y: 0, z: -1 } as Vec3,
  yaw: 0.4
};

export const HOME_CAR_SPAWN = {
  pos: { x: 8, y: 0, z: -2.5 } as Vec3,
  yaw: Math.PI
};

export const HOME_GARAGE_BAYS: Array<{ bayIndex: number; pos: Vec3; yaw: number; minTier: 0 | 1 | 2 }> = [
  { bayIndex: 0, pos: { x: 8, y: 0, z: -2.5 }, yaw: Math.PI, minTier: 0 },
  { bayIndex: 1, pos: { x: 16.5, y: 0, z: -2.5 }, yaw: Math.PI, minTier: 1 },
  { bayIndex: 2, pos: { x: 20.5, y: 0, z: -2.5 }, yaw: Math.PI, minTier: 1 },
  { bayIndex: 3, pos: { x: 25.5, y: 0, z: -2.5 }, yaw: Math.PI, minTier: 2 },
  { bayIndex: 4, pos: { x: 29.5, y: 0, z: -2.5 }, yaw: Math.PI, minTier: 2 }
];

/** Front yard defensive barricade (blocks raiders while barricadeHp > 0; dynamicId: 'home_barricade'). */
export const HOME_BARRICADE_SPEC = {
  id: 'home_barricade',
  minX: -14,
  maxX: 14,
  minZ: 4.9,
  maxZ: 5.5,
  height: 2.2
} as const;

export const HOME_RAIDER_SPAWNS: Vec3[] = [
  { x: -12, y: 0, z: 18 },
  { x: -6, y: 0, z: 19 },
  { x: 0, y: 0, z: 19 },
  { x: 6, y: 0, z: 18.5 },
  { x: 11, y: 0, z: 18 },
  { x: -16, y: 0, z: 15 }
];

const HOME_HOUSE_WALLS: WallSegment[] = [
  // North exterior wall
  { x1: -14, z1: -10, x2: 14, z2: -10, height: 4.4, thickness: 0.5, hasWindow: true },
  // West exterior wall
  { x1: -14, z1: -10, x2: -14, z2: 4, height: 4.4, thickness: 0.5, hasWindow: true },
  // East exterior wall (opens when garageTier >= 1)
  { x1: 14, z1: -10, x2: 14, z2: 4, height: 4.4, thickness: 0.5, hasWindow: true, dynamicId: 'garage_wall_tier0' },
  // Lv.1 Garage Extension walls (active when garageTier >= 1; east opens when garageTier >= 2)
  { x1: 14, z1: -10, x2: 22.5, z2: -10, height: 4.4, thickness: 0.5, dynamicId: 'garage_ext1_north' },
  { x1: 22.5, z1: -10, x2: 22.5, z2: 4, height: 4.4, thickness: 0.5, dynamicId: 'garage_ext1_east' },
  // Lv.2 Garage Showroom Extension walls (active when garageTier >= 2)
  { x1: 22.5, z1: -10, x2: 31.5, z2: -10, height: 4.4, thickness: 0.5, dynamicId: 'garage_ext2_north' },
  { x1: 31.5, z1: -10, x2: 31.5, z2: 4, height: 4.4, thickness: 0.5, dynamicId: 'garage_ext2_east' },
  // South exterior wall: living-room door X in [-8, -4], garage bay X in [4, 12]
  { x1: -14, z1: 4, x2: -8, z2: 4, height: 4.4, thickness: 0.5, hasWindow: true },
  { x1: -4, z1: 4, x2: 4, z2: 4, height: 4.4, thickness: 0.5 },
  { x1: 12, z1: 4, x2: 14, z2: 4, height: 4.4, thickness: 0.5 },
  // Interior wall separating Living Room and Garage (doorway Z in [-5, -1])
  { x1: 2, z1: -10, x2: 2, z2: -5, height: 4.4, thickness: 0.45 },
  { x1: 2, z1: -1, x2: 2, z2: 4, height: 4.4, thickness: 0.45 }
];

const HOME_ENTERABLE_BUILDINGS: EnterableBuildingSpec[] = [
  {
    id: 'home_house',
    name: 'おうち（隠れ家＆ガレージ）',
    displaySign: 'SAFEHOUSE',
    tier: 0,
    bounds: { minX: -14, maxX: 14, minZ: -10, maxZ: 4 },
    height: 4.4,
    floorColor: 0x8d7253,
    wallColor: 0xd8c5a8,
    accentColor: 0xb85c3d,
    roofColor: 0x5c4234,
    doorCenter: { x: -6, y: 0, z: 4 },
    doorFacing: 'S',
    walls: HOME_HOUSE_WALLS,
    interiorProps: [
      { kind: 'rug', pos: { x: -6.5, y: 0.02, z: -1.5 }, size: { x: 6.2, y: 0.04, z: 4.2 }, color: 0x7c3e33, solid: false },
      { kind: 'desk', pos: { x: -10, y: 0.45, z: -6.5 }, size: { x: 2.8, y: 0.9, z: 1.4 }, color: 0x5d4030, solid: true },
      { kind: 'bed', pos: { x: -11.2, y: 0.35, z: 0.8 }, size: { x: 2.6, y: 0.7, z: 3.6 }, color: 0x3f648a, solid: true },
      { kind: 'sofa', pos: { x: -2.2, y: 0.42, z: -1.5 }, size: { x: 1.2, y: 0.84, z: 3.0 }, color: 0x4c5868, solid: true },
      { kind: 'table', pos: { x: -5.2, y: 0.28, z: -1.5 }, size: { x: 1.2, y: 0.56, z: 1.8 }, color: 0x6f4e37, solid: true },
      { kind: 'weapon_rack', pos: { x: -4, y: 1.35, z: -9.35 }, size: { x: 3.6, y: 2.1, z: 0.45 }, color: 0x2d333b, solid: true },
      { kind: 'corkboard', pos: { x: -10, y: 1.9, z: -9.65 }, size: { x: 2.8, y: 1.4, z: 0.14 }, color: 0xb68652, solid: false },
      { kind: 'workbench', pos: { x: 12.2, y: 0.52, z: -6.5 }, size: { x: 1.6, y: 1.04, z: 3.6 }, color: 0x3d4854, solid: true }
    ]
  }
];

const HOME_HEIST_NODES: HeistNodeSpec[] = [
  {
    id: 'home_laptop',
    type: 'laptop',
    buildingId: 'home_house',
    pos: { x: -10, y: 1.0, z: -6.5 },
    radius: 2.8,
    label: '闇市場ノートPC (武器・家・金庫・投資)',
    itemName: '闇市場PC',
    value: 0,
    weight: 0,
    durationSec: 0,
    requiresMask: false,
    alarmRisk: 0
  },
  {
    id: 'home_garage',
    type: 'garage_bench',
    buildingId: 'home_house',
    pos: { x: 12.2, y: 1.0, z: -6.5 },
    radius: 3.4,
    label: 'ガレージ整備台 (逃走車チューニング)',
    itemName: 'ガレージ整備台',
    value: 0,
    weight: 0,
    durationSec: 0,
    requiresMask: false,
    alarmRisk: 0
  },
  {
    id: 'home_safe_node',
    type: 'home_safe',
    buildingId: 'home_house',
    pos: { x: -12.2, y: 0.85, z: -2.6 },
    radius: 2.8,
    label: 'おうち金庫 (お金の安全保管・引き出し)',
    itemName: 'おうち金庫',
    value: 0,
    weight: 0,
    durationSec: 0,
    requiresMask: false,
    alarmRisk: 0
  },
  {
    id: 'home_bed',
    type: 'home_bed',
    buildingId: 'home_house',
    pos: { x: -11.2, y: 0.7, z: 0.8 },
    radius: 2.9,
    label: 'ベッド (朝まで寝る / 深夜襲撃を待つ)',
    itemName: 'ベッド',
    value: 0,
    weight: 0,
    durationSec: 0,
    requiresMask: false,
    alarmRisk: 0
  },
  {
    id: 'home_jukebox_node',
    type: 'home_jukebox',
    buildingId: 'home_house',
    pos: { x: -1.4, y: 1.0, z: -8.6 },
    radius: 2.6,
    label: 'ジュークボックス (BGM再生/停止)',
    itemName: 'ジュークボックス',
    value: 0,
    weight: 0,
    durationSec: 0,
    requiresMask: false,
    alarmRisk: 0
  },
  {
    id: 'home_bar_node',
    type: 'home_bar',
    buildingId: 'home_house',
    pos: { x: -6.8, y: 1.0, z: -8.6 },
    radius: 2.6,
    label: 'プライベートバー (スタミナ+25%バフ)',
    itemName: 'バー',
    value: 0,
    weight: 0,
    durationSec: 0,
    requiresMask: false,
    alarmRisk: 0
  },
  {
    id: 'home_depart',
    type: 'depart_city',
    pos: { x: 8, y: 0, z: 7.4 },
    radius: 4.2,
    label: 'Palm Bayへ出撃 (街マップへ)',
    itemName: '街へ出撃',
    value: 0,
    weight: 0,
    durationSec: 0,
    requiresMask: false,
    alarmRisk: 0
  },
  {
    id: 'home_to_casino',
    type: 'home_to_casino',
    pos: { x: -6, y: 0, z: 7.4 },
    radius: 3.4,
    label: 'Golden Palm カジノへ行く',
    itemName: 'カジノへ',
    value: 0,
    weight: 0,
    durationSec: 0,
    requiresMask: false,
    alarmRisk: 0
  }
];

export const HOME_DYNAMIC_PROPS: HomeDynamicPropSpec[] = [
  { id: 'home_safe', upgradeId: 'home_safe', minX: -13.75, maxX: -12.55, minY: 0, maxY: 1.25, minZ: -3.2, maxZ: -2.0 },
  { id: 'home_safe_mk2', upgradeId: 'home_safe_mk2', minX: -13.8, maxX: -12.3, minY: 0, maxY: 1.65, minZ: -3.38, maxZ: -1.82 },
  { id: 'home_jukebox', upgradeId: 'home_jukebox', minX: -1.92, maxX: -0.88, minY: 0, maxY: 1.62, minZ: -9.65, maxZ: -8.98 },
  { id: 'home_bar', upgradeId: 'home_bar', minX: -8.22, maxX: -5.98, minY: 0, maxY: 1.12, minZ: -8.92, maxZ: -8.18 },
  { id: 'home_arcade', upgradeId: 'home_arcade', minX: 0.9, maxX: 1.72, minY: 0, maxY: 1.92, minZ: -6.82, maxZ: -5.98 },
  { id: 'home_gold_statue', upgradeId: 'home_gold_statue', minX: -0.15, maxX: 1.35, minY: 0, maxY: 2.65, minZ: 7.55, maxZ: 9.05 },
  { id: 'auto_turret', upgradeId: 'auto_turret', minX: -0.45, maxX: 0.45, minY: 0, maxY: 3.5, minZ: 4.2, maxZ: 5.1 }
];

export const HOME_LAYOUT = {
  worldBounds: HOME_WORLD_BOUNDS,
  playerSpawn: HOME_PLAYER_SPAWN,
  getawayCarSpawn: HOME_CAR_SPAWN,
  garageBays: HOME_GARAGE_BAYS,
  barricadeSpec: HOME_BARRICADE_SPEC,
  raiderSpawns: HOME_RAIDER_SPAWNS,
  roads: [{ id: 'home_driveway', minX: 4, maxX: 12, minZ: 4, maxZ: 22, orientation: 'NS' }] as RoadRect[],
  enterableBuildings: HOME_ENTERABLE_BUILDINGS,
  decorativeBuildings: [] as DecorativeBuildingSpec[],
  heistNodes: HOME_HEIST_NODES,
  dynamicProps: HOME_DYNAMIC_PROPS
} as const;

/* ============================================================================
 * MAP 2: GOLDEN PALM CASINO (Expanded Parlor — 9 Jugglers + Poker + Baccarat + 3-Point Exchange)
 * Playable: X in [-32, 32], Z in [-24, 26]
 * ============================================================================ */

export const CASINO_WORLD_BOUNDS = {
  minX: -32,
  maxX: 32,
  minZ: -24,
  maxZ: 26
} as const;

export const CASINO_PLAYER_SPAWN = {
  pos: { x: 0, y: 0, z: 17 } as Vec3,
  yaw: 0
};

export const JUGGLER_MACHINE_SPECS: JugglerMachineSpec[] = [
  // 20スロ ($20 / medal)
  { id: 'juggler_20_1', machineNumber: 101, denom: 20, pos: { x: -22.2, y: 0, z: -12.5 }, seatPos: { x: -20.15, y: 0, z: -12.5 }, seatYaw: Math.PI / 2 },
  { id: 'juggler_20_2', machineNumber: 102, denom: 20, pos: { x: -22.2, y: 0, z: -10.0 }, seatPos: { x: -20.15, y: 0, z: -10.0 }, seatYaw: Math.PI / 2 },
  { id: 'juggler_20_3', machineNumber: 103, denom: 20, pos: { x: -22.2, y: 0, z: -7.5 }, seatPos: { x: -20.15, y: 0, z: -7.5 }, seatYaw: Math.PI / 2 },
  // 100スロ ($100 / medal)
  { id: 'juggler_100_1', machineNumber: 201, denom: 100, pos: { x: -22.2, y: 0, z: -2.0 }, seatPos: { x: -20.15, y: 0, z: -2.0 }, seatYaw: Math.PI / 2 },
  { id: 'juggler_100_2', machineNumber: 202, denom: 100, pos: { x: -22.2, y: 0, z: 0.5 }, seatPos: { x: -20.15, y: 0, z: 0.5 }, seatYaw: Math.PI / 2 },
  { id: 'juggler_100_3', machineNumber: 203, denom: 100, pos: { x: -22.2, y: 0, z: 3.0 }, seatPos: { x: -20.15, y: 0, z: 3.0 }, seatYaw: Math.PI / 2 },
  // 500スロ ($500 / medal)
  { id: 'juggler_500_1', machineNumber: 301, denom: 500, pos: { x: -22.2, y: 0, z: 8.5 }, seatPos: { x: -20.15, y: 0, z: 8.5 }, seatYaw: Math.PI / 2 },
  { id: 'juggler_500_2', machineNumber: 302, denom: 500, pos: { x: -22.2, y: 0, z: 11.0 }, seatPos: { x: -20.15, y: 0, z: 11.0 }, seatYaw: Math.PI / 2 },
  { id: 'juggler_500_3', machineNumber: 303, denom: 500, pos: { x: -22.2, y: 0, z: 13.5 }, seatPos: { x: -20.15, y: 0, z: 13.5 }, seatYaw: Math.PI / 2 }
];

const CASINO_WALLS: WallSegment[] = [
  { x1: -28, z1: -20, x2: 28, z2: -20, height: 7.0, thickness: 0.6 },
  { x1: -28, z1: -20, x2: -28, z2: 22, height: 7.0, thickness: 0.6 },
  { x1: 28, z1: -20, x2: 28, z2: 22, height: 7.0, thickness: 0.6 },
  // South entrance X in [-4, 4]
  { x1: -28, z1: 22, x2: -4, z2: 22, height: 7.0, thickness: 0.6, isGlass: true, glassId: 'glass_casino_0' },
  { x1: 4, z1: 22, x2: 28, z2: 22, height: 7.0, thickness: 0.6, isGlass: true, glassId: 'glass_casino_1' }
];

const CASINO_BUILDINGS: EnterableBuildingSpec[] = [
  {
    id: 'casino_hall',
    name: 'Golden Palm Casino',
    displaySign: 'GOLDEN PALM CASINO',
    tier: 0,
    bounds: { minX: -28, maxX: 28, minZ: -20, maxZ: 22 },
    height: 7.0,
    floorColor: 0x3b1219,
    wallColor: 0x241620,
    accentColor: 0xf5b942,
    roofColor: 0x160f14,
    doorCenter: { x: 0, y: 0, z: 22 },
    doorFacing: 'S',
    walls: CASINO_WALLS,
    interiorProps: [
      { kind: 'rug', pos: { x: 0, y: 0.02, z: 1.5 }, size: { x: 34, y: 0.04, z: 24 }, color: 0x6f111c, solid: false },
      { kind: 'slot_bank', pos: { x: -11.0, y: 1.0, z: -17.5 }, size: { x: 9.0, y: 2.0, z: 1.8 }, color: 0x2b1d2e, solid: true },
      // 3 Juggler islands (20 / 100 / 500) along west wall facing +X
      { kind: 'juggler_bank', pos: { x: -22.2, y: 1.0, z: -10.0 }, size: { x: 1.6, y: 2.0, z: 7.4 }, color: 0x3a0c18, solid: true },
      { kind: 'juggler_bank', pos: { x: -22.2, y: 1.0, z: 0.5 }, size: { x: 1.6, y: 2.0, z: 7.4 }, color: 0x3a0c18, solid: true },
      { kind: 'juggler_bank', pos: { x: -22.2, y: 1.0, z: 11.0 }, size: { x: 1.6, y: 2.0, z: 7.4 }, color: 0x3a0c18, solid: true },
      // Center table floor
      { kind: 'bj_table', pos: { x: 0, y: 0.5, z: -11.0 }, size: { x: 4.8, y: 1.0, z: 2.4 }, color: 0x156b43, solid: true },
      { kind: 'poker_table', pos: { x: -6.5, y: 0.5, z: 2.0 }, size: { x: 4.8, y: 1.0, z: 2.6 }, color: 0x125a3d, solid: true },
      { kind: 'baccarat_table', pos: { x: 6.5, y: 0.5, z: 2.0 }, size: { x: 4.8, y: 1.0, z: 2.6 }, color: 0x1d3f6b, solid: true },
      // East wall: Roulette, Medal Counter, Prize Exchange Counter & IC Settlement Machine
      { kind: 'roulette_table', pos: { x: 19.5, y: 0.5, z: -8.0 }, size: { x: 3.2, y: 1.0, z: 6.2 }, color: 0x115e3b, solid: true },
      { kind: 'medal_counter', pos: { x: 24.5, y: 0.9, z: -1.5 }, size: { x: 1.6, y: 1.8, z: 2.6 }, color: 0x2a3444, solid: true },
      { kind: 'prize_exchange', pos: { x: 24.5, y: 0.65, z: 4.0 }, size: { x: 2.0, y: 1.3, z: 5.2 }, color: 0x5c3c1e, solid: true },
      { kind: 'settlement_machine', pos: { x: 25.0, y: 1.05, z: 11.5 }, size: { x: 1.3, y: 2.1, z: 1.8 }, color: 0x263345, solid: true },
      { kind: 'bar_counter', pos: { x: 4.0, y: 0.58, z: -17.6 }, size: { x: 12.0, y: 1.16, z: 1.4 }, color: 0x4b2c20, solid: true },
      { kind: 'pillar', pos: { x: -13.5, y: 3.5, z: 11 }, size: { x: 1.2, y: 7.0, z: 1.2 }, color: 0xd9a84e, solid: true },
      { kind: 'pillar', pos: { x: 13.5, y: 3.5, z: 11 }, size: { x: 1.2, y: 7.0, z: 1.2 }, color: 0xd9a84e, solid: true },
      { kind: 'pillar', pos: { x: -13.5, y: 3.5, z: -11 }, size: { x: 1.2, y: 7.0, z: 1.2 }, color: 0xd9a84e, solid: true },
      { kind: 'pillar', pos: { x: 13.5, y: 3.5, z: -11 }, size: { x: 1.2, y: 7.0, z: 1.2 }, color: 0xd9a84e, solid: true }
    ]
  }
];

const CASINO_JUGGLER_NODES: HeistNodeSpec[] = JUGGLER_MACHINE_SPECS.map((m) => ({
  id: m.id,
  type: 'casino_juggler',
  buildingId: 'casino_hall',
  pos: { x: m.seatPos.x, y: 1.0, z: m.seatPos.z },
  radius: 2.0,
  label: `ジャグラー #${m.machineNumber} (${m.denom}スロ)`,
  itemName: `${m.denom}スロ #${m.machineNumber}`,
  value: 0,
  weight: 0,
  durationSec: 0,
  requiresMask: false,
  alarmRisk: 0
}));

const CASINO_NODES: HeistNodeSpec[] = [
  {
    id: 'casino_slots',
    type: 'casino_slots',
    buildingId: 'casino_hall',
    pos: { x: -11.0, y: 1.0, z: -15.4 },
    radius: 3.4,
    label: 'スロットマシン (最大25倍!)',
    itemName: 'スロット',
    value: 0,
    weight: 0,
    durationSec: 0,
    requiresMask: false,
    alarmRisk: 0
  },
  ...CASINO_JUGGLER_NODES,
  {
    id: 'casino_blackjack',
    type: 'casino_blackjack',
    buildingId: 'casino_hall',
    pos: { x: 0, y: 1.0, z: -8.8 },
    radius: 3.4,
    label: 'ブラックジャック 21',
    itemName: 'ブラックジャック',
    value: 0,
    weight: 0,
    durationSec: 0,
    requiresMask: false,
    alarmRisk: 0
  },
  {
    id: 'casino_poker',
    type: 'casino_poker',
    buildingId: 'casino_hall',
    pos: { x: -6.5, y: 1.0, z: 4.4 },
    radius: 3.4,
    label: 'テキサス・ホールデム ポーカー',
    itemName: 'ポーカー',
    value: 0,
    weight: 0,
    durationSec: 0,
    requiresMask: false,
    alarmRisk: 0
  },
  {
    id: 'casino_baccarat',
    type: 'casino_baccarat',
    buildingId: 'casino_hall',
    pos: { x: 6.5, y: 1.0, z: 4.4 },
    radius: 3.4,
    label: 'バカラ (PLAYER / BANKER / TIE)',
    itemName: 'バカラ',
    value: 0,
    weight: 0,
    durationSec: 0,
    requiresMask: false,
    alarmRisk: 0
  },
  {
    id: 'casino_roulette',
    type: 'casino_roulette',
    buildingId: 'casino_hall',
    pos: { x: 16.8, y: 1.0, z: -8.0 },
    radius: 3.4,
    label: 'ハイローラールーレット (最大14倍!)',
    itemName: 'ルーレット',
    value: 0,
    weight: 0,
    durationSec: 0,
    requiresMask: false,
    alarmRisk: 0
  },
  {
    id: 'casino_medal_counter',
    type: 'casino_medal_counter',
    buildingId: 'casino_hall',
    pos: { x: 22.4, y: 1.0, z: -1.5 },
    radius: 3.2,
    label: 'メダル計数機 (ドル箱 → レシート)',
    itemName: 'メダル計数機',
    value: 0,
    weight: 0,
    durationSec: 0,
    requiresMask: false,
    alarmRisk: 0
  },
  {
    id: 'casino_prize_exchange',
    type: 'casino_prize_exchange',
    buildingId: 'casino_hall',
    pos: { x: 22.4, y: 1.0, z: 4.0 },
    radius: 3.2,
    label: '景品交換所 (レシート → 金景品)',
    itemName: '景品交換所',
    value: 0,
    weight: 0,
    durationSec: 0,
    requiresMask: false,
    alarmRisk: 0
  },
  {
    id: 'casino_settlement',
    type: 'casino_settlement',
    buildingId: 'casino_hall',
    pos: { x: 23.0, y: 1.0, z: 11.5 },
    radius: 3.0,
    label: '精算機 (ICカード残高 → 現金)',
    itemName: '精算機',
    value: 0,
    weight: 0,
    durationSec: 0,
    requiresMask: false,
    alarmRisk: 0
  },
  {
    id: 'casino_exit_city',
    type: 'exit_casino_city',
    pos: { x: -3.0, y: 0, z: 21.2 },
    radius: 3.6,
    label: 'Palm Bay 街マップへ戻る',
    itemName: '街へ戻る',
    value: 0,
    weight: 0,
    durationSec: 0,
    requiresMask: false,
    alarmRisk: 0
  },
  {
    id: 'casino_exit_home',
    type: 'exit_casino_home',
    pos: { x: 3.0, y: 0, z: 21.2 },
    radius: 3.6,
    label: 'おうちへ帰る',
    itemName: 'おうちへ',
    value: 0,
    weight: 0,
    durationSec: 0,
    requiresMask: false,
    alarmRisk: 0
  }
];

const CASINO_NPCS: NpcSpawnSpec[] = [
  { id: 'dealer_bj', role: 'dealer', buildingId: 'casino_hall', pos: { x: 0, y: 0, z: -13.1 }, yaw: Math.PI },
  { id: 'dealer_poker', role: 'dealer', buildingId: 'casino_hall', pos: { x: -6.5, y: 0, z: -0.2 }, yaw: Math.PI },
  { id: 'dealer_baccarat', role: 'dealer', buildingId: 'casino_hall', pos: { x: 6.5, y: 0, z: -0.2 }, yaw: Math.PI },
  { id: 'dealer_roulette', role: 'dealer', buildingId: 'casino_hall', pos: { x: 22.0, y: 0, z: -8.0 }, yaw: Math.PI / 2 },
  { id: 'dealer_exchange', role: 'dealer', buildingId: 'casino_hall', pos: { x: 26.2, y: 0, z: 4.0 }, yaw: Math.PI / 2 },
  { id: 'dealer_bar', role: 'dealer', buildingId: 'casino_hall', pos: { x: 4.0, y: 0, z: -18.8 }, yaw: Math.PI },
  { id: 'guest_1', role: 'civilian', buildingId: 'casino_hall', pos: { x: -16.2, y: 0, z: -11.0 }, yaw: Math.PI / 2 },
  { id: 'guest_2', role: 'civilian', buildingId: 'casino_hall', pos: { x: -16.2, y: 0, z: -1.5 }, yaw: Math.PI / 2 },
  { id: 'guest_3', role: 'civilian', buildingId: 'casino_hall', pos: { x: -16.2, y: 0, z: 9.0 }, yaw: Math.PI / 2 },
  { id: 'guest_4', role: 'civilian', buildingId: 'casino_hall', pos: { x: -11.5, y: 0, z: 14.0 }, yaw: -1.1 },
  { id: 'guest_5', role: 'civilian', buildingId: 'casino_hall', pos: { x: 11.5, y: 0, z: 13.5 }, yaw: 1.2 },
  { id: 'guest_6', role: 'civilian', buildingId: 'casino_hall', pos: { x: 1.5, y: 0, z: 9.5 }, yaw: -0.4 },
  { id: 'guest_7', role: 'civilian', buildingId: 'casino_hall', pos: { x: -1.5, y: 0, z: -5.5 }, yaw: 0.2 },
  { id: 'guest_8', role: 'civilian', buildingId: 'casino_hall', pos: { x: 15.6, y: 0, z: -10.5 }, yaw: -Math.PI / 2 },
  { id: 'guest_9', role: 'civilian', buildingId: 'casino_hall', pos: { x: 9.5, y: 0, z: -14.8 }, yaw: 0 },
  { id: 'guest_10', role: 'civilian', buildingId: 'casino_hall', pos: { x: -1.0, y: 0, z: -14.8 }, yaw: 0 },
  { id: 'guest_11', role: 'civilian', buildingId: 'casino_hall', pos: { x: 18.0, y: 0, z: 6.5 }, yaw: -1.4 },
  { id: 'guest_12', role: 'civilian', buildingId: 'casino_hall', pos: { x: -15.5, y: 0, z: 4.5 }, yaw: Math.PI / 2 }
];

export const CASINO_LAYOUT = {
  worldBounds: CASINO_WORLD_BOUNDS,
  playerSpawn: CASINO_PLAYER_SPAWN,
  jugglerMachines: JUGGLER_MACHINE_SPECS,
  roads: [] as RoadRect[],
  enterableBuildings: CASINO_BUILDINGS,
  decorativeBuildings: [] as DecorativeBuildingSpec[],
  heistNodes: CASINO_NODES,
  npcSpawns: CASINO_NPCS
} as const;

/* ============================================================================
 * MAP 3: LOOTY BAY CITY (Bustling 420m × 360m Open World)
 * Playable: X in [-210, 210], Z in [-185, 175]
 * ============================================================================ */

export const WORLD_BOUNDS = {
  minX: -210,
  maxX: 210,
  minZ: -185,
  maxZ: 175
} as const;

export const PLAYER_SPAWN = {
  pos: { x: -174, y: 0, z: 23.5 } as Vec3,
  yaw: -Math.PI / 2
};

export const GETAWAY_CAR_SPAWN = {
  pos: { x: -178, y: 0, z: 20 } as Vec3,
  yaw: -Math.PI / 2
};

export const CASINO_PLAZA_RETURN = {
  pos: { x: 0, y: 0, z: 123 } as Vec3,
  yaw: 0
};

export const POLICE_PRECINCT_SPAWNS: Array<{ pos: Vec3; yaw: number }> = [
  { pos: { x: 152, y: 0, z: -108 }, yaw: Math.PI },
  { pos: { x: 152, y: 0, z: -120 }, yaw: Math.PI },
  { pos: { x: 152, y: 0, z: -132 }, yaw: Math.PI },
  { pos: { x: 152, y: 0, z: -96 }, yaw: Math.PI }
];

export const INITIAL_PATROL_CRUISERS: Array<{ id: string; pos: Vec3; yaw: number; startWaypoint: string }> = [
  { id: 'police_car_1', pos: { x: -140, y: 0, z: -70 }, yaw: -Math.PI / 2, startWaypoint: 'wp_u_2' },
  { id: 'police_car_2', pos: { x: 50, y: 0, z: -161 }, yaw: Math.PI / 2, startWaypoint: 'wp_n_2' },
  { id: 'police_car_3', pos: { x: 140, y: 0, z: 20 }, yaw: Math.PI, startWaypoint: 'wp_c_4' },
  { id: 'police_car_4', pos: { x: -50, y: 0, z: 113 }, yaw: -Math.PI / 2, startWaypoint: 'wp_c_3' },
  { id: 'police_car_5', pos: { x: -50, y: 0, z: -70 }, yaw: 0, startWaypoint: 'wp_n_2' }
];

export const INITIAL_CIVILIAN_CARS: Array<{ id: string; pos: Vec3; yaw: number; startWaypoint: string; colorHex: number }> = [
  { id: 'civ_car_1', pos: { x: -100, y: 0, z: 20 }, yaw: -Math.PI / 2, startWaypoint: 'wp_m_2', colorHex: 0x2563eb },
  { id: 'civ_car_2', pos: { x: 10, y: 0, z: 20 }, yaw: Math.PI / 2, startWaypoint: 'wp_m_2', colorHex: 0x10b981 },
  { id: 'civ_car_3', pos: { x: 95, y: 0, z: -70 }, yaw: -Math.PI / 2, startWaypoint: 'wp_u_4', colorHex: 0xf59e0b },
  { id: 'civ_car_4', pos: { x: -100, y: 0, z: -70 }, yaw: Math.PI / 2, startWaypoint: 'wp_u_1', colorHex: 0xe2e8f0 },
  { id: 'civ_car_5', pos: { x: 50, y: 0, z: 65 }, yaw: 0, startWaypoint: 'wp_m_3', colorHex: 0xec4899 },
  { id: 'civ_car_6', pos: { x: -140, y: 0, z: 65 }, yaw: Math.PI, startWaypoint: 'wp_c_1', colorHex: 0x6366f1 },
  { id: 'civ_car_7', pos: { x: 140, y: 0, z: -115 }, yaw: 0, startWaypoint: 'wp_n_4', colorHex: 0x14b8a6 },
  { id: 'civ_car_8', pos: { x: -95, y: 0, z: 113 }, yaw: -Math.PI / 2, startWaypoint: 'wp_c_2', colorHex: 0xf97316 },
  { id: 'civ_car_9', pos: { x: 95, y: 0, z: 113 }, yaw: Math.PI / 2, startWaypoint: 'wp_c_3', colorHex: 0x64748b },
  { id: 'civ_car_10', pos: { x: -100, y: 0, z: -161 }, yaw: -Math.PI / 2, startWaypoint: 'wp_n_2', colorHex: 0xfacc15 }
];

export const INITIAL_CIVILIAN_MOTORCYCLES: Array<{ id: string; pos: Vec3; yaw: number; startWaypoint: string; colorHex: number }> = [
  { id: 'moto_1', pos: { x: -100, y: 0, z: 16.5 }, yaw: -Math.PI / 2, startWaypoint: 'wp_m_2', colorHex: 0x16a34a },
  { id: 'moto_2', pos: { x: 8, y: 0, z: -73.5 }, yaw: Math.PI / 2, startWaypoint: 'wp_u_2', colorHex: 0xef4444 },
  { id: 'moto_3', pos: { x: -46.5, y: 0, z: 58 }, yaw: 0, startWaypoint: 'wp_m_2', colorHex: 0x0ea5e9 },
  { id: 'moto_4', pos: { x: 46.5, y: 0, z: -26 }, yaw: Math.PI, startWaypoint: 'wp_u_3', colorHex: 0xf59e0b },
  { id: 'moto_5', pos: { x: 136.5, y: 0, z: 72 }, yaw: 0, startWaypoint: 'wp_m_4', colorHex: 0xe2e8f0 },
  { id: 'moto_6', pos: { x: -136.5, y: 0, z: -118 }, yaw: Math.PI, startWaypoint: 'wp_u_1', colorHex: 0xa855f7 }
];

export const ROAD_RECTS: RoadRect[] = [
  { id: 'west_blvd', minX: -147, maxX: -133, minZ: -168, maxZ: 120, orientation: 'NS' },
  { id: 'market_st', minX: -57, maxX: -43, minZ: -168, maxZ: 120, orientation: 'NS' },
  { id: 'bayview_ave', minX: 43, maxX: 57, minZ: -168, maxZ: 120, orientation: 'NS' },
  { id: 'harbor_dr', minX: 133, maxX: 147, minZ: -168, maxZ: 120, orientation: 'NS' },
  { id: 'north_hwy', minX: -195, maxX: 195, minZ: -168, maxZ: -154, orientation: 'EW' },
  { id: 'uptown_ave', minX: -195, maxX: 195, minZ: -77, maxZ: -63, orientation: 'EW' },
  { id: 'midtown_st', minX: -195, maxX: 195, minZ: 13, maxZ: 27, orientation: 'EW' },
  { id: 'coastal_blvd', minX: -195, maxX: 195, minZ: 106, maxZ: 120, orientation: 'EW' }
];

export const ROAD_WAYPOINTS: WaypointNode[] = [
  { id: 'wp_n_w', x: -186, z: -161, neighbors: ['wp_n_1'] },
  { id: 'wp_n_1', x: -140, z: -161, neighbors: ['wp_n_w', 'wp_n_2', 'wp_u_1'] },
  { id: 'wp_n_2', x: -50, z: -161, neighbors: ['wp_n_1', 'wp_n_3', 'wp_u_2'] },
  { id: 'wp_n_3', x: 50, z: -161, neighbors: ['wp_n_2', 'wp_n_4', 'wp_u_3'] },
  { id: 'wp_n_4', x: 140, z: -161, neighbors: ['wp_n_3', 'wp_n_e', 'wp_u_4'] },
  { id: 'wp_n_e', x: 186, z: -161, neighbors: ['wp_n_4'] },

  { id: 'wp_u_w', x: -186, z: -70, neighbors: ['wp_u_1'] },
  { id: 'wp_u_1', x: -140, z: -70, neighbors: ['wp_u_w', 'wp_n_1', 'wp_u_2', 'wp_m_1'] },
  { id: 'wp_u_2', x: -50, z: -70, neighbors: ['wp_u_1', 'wp_n_2', 'wp_u_3', 'wp_m_2'] },
  { id: 'wp_u_3', x: 50, z: -70, neighbors: ['wp_u_2', 'wp_n_3', 'wp_u_4', 'wp_m_3'] },
  { id: 'wp_u_4', x: 140, z: -70, neighbors: ['wp_u_3', 'wp_n_4', 'wp_u_e', 'wp_m_4'] },
  { id: 'wp_u_e', x: 186, z: -70, neighbors: ['wp_u_4'] },

  { id: 'wp_m_w', x: -186, z: 20, neighbors: ['wp_m_1'] },
  { id: 'wp_m_1', x: -140, z: 20, neighbors: ['wp_m_w', 'wp_u_1', 'wp_m_2', 'wp_c_1'] },
  { id: 'wp_m_2', x: -50, z: 20, neighbors: ['wp_m_1', 'wp_u_2', 'wp_m_3', 'wp_c_2'] },
  { id: 'wp_m_3', x: 50, z: 20, neighbors: ['wp_m_2', 'wp_u_3', 'wp_m_4', 'wp_c_3'] },
  { id: 'wp_m_4', x: 140, z: 20, neighbors: ['wp_m_3', 'wp_u_4', 'wp_m_e', 'wp_c_4'] },
  { id: 'wp_m_e', x: 186, z: 20, neighbors: ['wp_m_4'] },

  { id: 'wp_c_w', x: -186, z: 113, neighbors: ['wp_c_1'] },
  { id: 'wp_c_1', x: -140, z: 113, neighbors: ['wp_c_w', 'wp_m_1', 'wp_c_2'] },
  { id: 'wp_c_2', x: -50, z: 113, neighbors: ['wp_c_1', 'wp_m_2', 'wp_c_3'] },
  { id: 'wp_c_3', x: 50, z: 113, neighbors: ['wp_c_2', 'wp_m_3', 'wp_c_4'] },
  { id: 'wp_c_4', x: 140, z: 113, neighbors: ['wp_c_3', 'wp_m_4', 'wp_c_e'] },
  { id: 'wp_c_e', x: 186, z: 113, neighbors: ['wp_c_4'] }
];

/** Connected 32-node sidewalk graph so pedestrians & foot police roam randomly across the entire city! */
export const SIDEWALK_WAYPOINTS: WaypointNode[] = [
  // Row 0: z = -146 (South of North Hwy)
  { id: 'sw_0_0', x: -152, z: -146, neighbors: ['sw_0_1', 'sw_1_0'] },
  { id: 'sw_0_1', x: -124, z: -146, neighbors: ['sw_0_0', 'sw_0_2', 'sw_1_1'] },
  { id: 'sw_0_2', x: -64, z: -146, neighbors: ['sw_0_1', 'sw_0_3', 'sw_1_2'] },
  { id: 'sw_0_3', x: -36, z: -146, neighbors: ['sw_0_2', 'sw_0_4', 'sw_1_3'] },
  { id: 'sw_0_4', x: 36, z: -146, neighbors: ['sw_0_3', 'sw_0_5', 'sw_1_4'] },
  { id: 'sw_0_5', x: 64, z: -146, neighbors: ['sw_0_4', 'sw_0_6', 'sw_1_5'] },
  { id: 'sw_0_6', x: 126, z: -146, neighbors: ['sw_0_5', 'sw_0_7', 'sw_1_6'] },
  { id: 'sw_0_7', x: 152, z: -146, neighbors: ['sw_0_6', 'sw_1_7'] },

  // Row 1: z = -84 (North of Uptown Ave)
  { id: 'sw_1_0', x: -152, z: -84, neighbors: ['sw_0_0', 'sw_1_1', 'sw_2_0'] },
  { id: 'sw_1_1', x: -124, z: -84, neighbors: ['sw_1_0', 'sw_0_1', 'sw_1_2', 'sw_2_1'] },
  { id: 'sw_1_2', x: -64, z: -84, neighbors: ['sw_1_1', 'sw_0_2', 'sw_1_3', 'sw_2_2'] },
  { id: 'sw_1_3', x: -36, z: -84, neighbors: ['sw_1_2', 'sw_0_3', 'sw_1_4', 'sw_2_3'] },
  { id: 'sw_1_4', x: 36, z: -84, neighbors: ['sw_1_3', 'sw_0_4', 'sw_1_5', 'sw_2_4'] },
  { id: 'sw_1_5', x: 64, z: -84, neighbors: ['sw_1_4', 'sw_0_5', 'sw_1_6', 'sw_2_5'] },
  { id: 'sw_1_6', x: 126, z: -84, neighbors: ['sw_1_5', 'sw_0_6', 'sw_1_7', 'sw_2_6'] },
  { id: 'sw_1_7', x: 152, z: -84, neighbors: ['sw_1_6', 'sw_0_7', 'sw_2_7'] },

  // Row 2: z = -56 (South of Uptown Ave)
  { id: 'sw_2_0', x: -152, z: -56, neighbors: ['sw_1_0', 'sw_2_1', 'sw_3_0'] },
  { id: 'sw_2_1', x: -124, z: -56, neighbors: ['sw_2_0', 'sw_1_1', 'sw_2_2', 'sw_3_1'] },
  { id: 'sw_2_2', x: -64, z: -56, neighbors: ['sw_2_1', 'sw_1_2', 'sw_2_3', 'sw_3_2'] },
  { id: 'sw_2_3', x: -36, z: -56, neighbors: ['sw_2_2', 'sw_1_3', 'sw_2_4', 'sw_3_3'] },
  { id: 'sw_2_4', x: 36, z: -56, neighbors: ['sw_2_3', 'sw_1_4', 'sw_2_5', 'sw_3_4'] },
  { id: 'sw_2_5', x: 64, z: -56, neighbors: ['sw_2_4', 'sw_1_5', 'sw_2_6', 'sw_3_5'] },
  { id: 'sw_2_6', x: 126, z: -56, neighbors: ['sw_2_5', 'sw_1_6', 'sw_2_7', 'sw_3_6'] },
  { id: 'sw_2_7', x: 152, z: -56, neighbors: ['sw_2_6', 'sw_1_7', 'sw_3_7'] },

  // Row 3: z = 6 (North of Midtown St)
  { id: 'sw_3_0', x: -152, z: 6, neighbors: ['sw_2_0', 'sw_3_1', 'sw_4_0'] },
  { id: 'sw_3_1', x: -124, z: 6, neighbors: ['sw_3_0', 'sw_2_1', 'sw_3_2', 'sw_4_1'] },
  { id: 'sw_3_2', x: -64, z: 6, neighbors: ['sw_3_1', 'sw_2_2', 'sw_3_3', 'sw_4_2'] },
  { id: 'sw_3_3', x: -36, z: 6, neighbors: ['sw_3_2', 'sw_2_3', 'sw_3_4', 'sw_4_3'] },
  { id: 'sw_3_4', x: 36, z: 6, neighbors: ['sw_3_3', 'sw_2_4', 'sw_3_5', 'sw_4_4'] },
  { id: 'sw_3_5', x: 64, z: 6, neighbors: ['sw_3_4', 'sw_2_5', 'sw_3_6', 'sw_4_5'] },
  { id: 'sw_3_6', x: 126, z: 6, neighbors: ['sw_3_5', 'sw_2_6', 'sw_3_7', 'sw_4_6'] },
  { id: 'sw_3_7', x: 152, z: 6, neighbors: ['sw_3_6', 'sw_2_7', 'sw_4_7'] },

  // Row 4: z = 34 (South of Midtown St)
  { id: 'sw_4_0', x: -152, z: 34, neighbors: ['sw_3_0', 'sw_4_1', 'sw_5_0'] },
  { id: 'sw_4_1', x: -124, z: 34, neighbors: ['sw_4_0', 'sw_3_1', 'sw_4_2', 'sw_5_1'] },
  { id: 'sw_4_2', x: -64, z: 34, neighbors: ['sw_4_1', 'sw_3_2', 'sw_4_3', 'sw_5_2'] },
  { id: 'sw_4_3', x: -36, z: 34, neighbors: ['sw_4_2', 'sw_3_3', 'sw_4_4', 'sw_5_3'] },
  { id: 'sw_4_4', x: 36, z: 34, neighbors: ['sw_4_3', 'sw_3_4', 'sw_4_5', 'sw_5_4'] },
  { id: 'sw_4_5', x: 64, z: 34, neighbors: ['sw_4_4', 'sw_3_5', 'sw_4_6', 'sw_5_5'] },
  { id: 'sw_4_6', x: 126, z: 34, neighbors: ['sw_4_5', 'sw_3_6', 'sw_4_7', 'sw_5_6'] },
  { id: 'sw_4_7', x: 152, z: 34, neighbors: ['sw_4_6', 'sw_3_7', 'sw_5_7'] },

  // Row 5: z = 99 (North of Coastal Blvd)
  { id: 'sw_5_0', x: -152, z: 99, neighbors: ['sw_4_0', 'sw_5_1', 'sw_6_0'] },
  { id: 'sw_5_1', x: -124, z: 99, neighbors: ['sw_5_0', 'sw_4_1', 'sw_5_2', 'sw_6_1'] },
  { id: 'sw_5_2', x: -64, z: 99, neighbors: ['sw_5_1', 'sw_4_2', 'sw_5_3', 'sw_6_2'] },
  { id: 'sw_5_3', x: -36, z: 99, neighbors: ['sw_5_2', 'sw_4_3', 'sw_5_4', 'sw_6_3'] },
  { id: 'sw_5_4', x: 36, z: 99, neighbors: ['sw_5_3', 'sw_4_4', 'sw_5_5', 'sw_6_4'] },
  { id: 'sw_5_5', x: 64, z: 99, neighbors: ['sw_5_4', 'sw_4_5', 'sw_5_6', 'sw_6_5'] },
  { id: 'sw_5_6', x: 126, z: 99, neighbors: ['sw_5_5', 'sw_4_6', 'sw_5_7', 'sw_6_6'] },
  { id: 'sw_5_7', x: 152, z: 99, neighbors: ['sw_5_6', 'sw_4_7', 'sw_6_7'] },

  // Row 6: z = 126 (Beachfront boardwalk south of Coastal Blvd)
  { id: 'sw_6_0', x: -152, z: 126, neighbors: ['sw_5_0', 'sw_6_1'] },
  { id: 'sw_6_1', x: -124, z: 126, neighbors: ['sw_6_0', 'sw_5_1', 'sw_6_2'] },
  { id: 'sw_6_2', x: -64, z: 126, neighbors: ['sw_6_1', 'sw_5_2', 'sw_6_3'] },
  { id: 'sw_6_3', x: -36, z: 126, neighbors: ['sw_6_2', 'sw_5_3', 'sw_6_4'] },
  { id: 'sw_6_4', x: 36, z: 126, neighbors: ['sw_6_3', 'sw_5_4', 'sw_6_5'] },
  { id: 'sw_6_5', x: 64, z: 126, neighbors: ['sw_6_4', 'sw_5_5', 'sw_6_6'] },
  { id: 'sw_6_6', x: 126, z: 126, neighbors: ['sw_6_5', 'sw_5_6', 'sw_6_7'] },
  { id: 'sw_6_7', x: 152, z: 126, neighbors: ['sw_6_6', 'sw_5_7'] }
];

/* Enterable City Buildings */

const CORNER_STORE_WALLS: WallSegment[] = [
  { x1: -112, z1: 44, x2: -103.3, z2: 44, height: 4.8, thickness: 0.5 },
  { x1: -100.7, z1: 44, x2: -90, z2: 44, height: 4.8, thickness: 0.5 },
  { x1: -112, z1: 44, x2: -112, z2: 62, height: 4.8, thickness: 0.5 },
  { x1: -90, z1: 44, x2: -90, z2: 62, height: 4.8, thickness: 0.5, hasWindow: true },
  { x1: -112, z1: 62, x2: -103, z2: 62, height: 4.8, thickness: 0.5, isGlass: true, glassId: 'glass_corner_store_0' },
  { x1: -99, z1: 62, x2: -90, z2: 62, height: 4.8, thickness: 0.5, isGlass: true, glassId: 'glass_corner_store_1' }
];

const PHARMACY_WALLS: WallSegment[] = [
  { x1: -112, z1: -46, x2: -108.3, z2: -46, height: 5.0, thickness: 0.5 },
  { x1: -105.7, z1: -46, x2: -88, z2: -46, height: 5.0, thickness: 0.5 },
  { x1: -112, z1: -46, x2: -112, z2: -26, height: 5.0, thickness: 0.5, hasWindow: true },
  { x1: -88, z1: -46, x2: -88, z2: -26, height: 5.0, thickness: 0.5, hasWindow: true },
  { x1: -112, z1: -26, x2: -102, z2: -26, height: 5.0, thickness: 0.5, isGlass: true, glassId: 'glass_pharmacy_0' },
  { x1: -98, z1: -26, x2: -88, z2: -26, height: 5.0, thickness: 0.5, isGlass: true, glassId: 'glass_pharmacy_1' },
  { x1: -112, z1: -37, x2: -102, z2: -37, height: 5.0, thickness: 0.45 },
  { x1: -98, z1: -37, x2: -88, z2: -37, height: 5.0, thickness: 0.45 }
];

const PAWN_SHOP_WALLS: WallSegment[] = [
  { x1: -30, z1: 44, x2: -15.3, z2: 44, height: 5.0, thickness: 0.5 },
  { x1: -12.7, z1: 44, x2: -6, z2: 44, height: 5.0, thickness: 0.5 },
  { x1: -30, z1: 44, x2: -30, z2: 64, height: 5.0, thickness: 0.5, hasWindow: true },
  { x1: -6, z1: 44, x2: -6, z2: 64, height: 5.0, thickness: 0.5, hasWindow: true },
  { x1: -30, z1: 64, x2: -20, z2: 64, height: 5.0, thickness: 0.5, isGlass: true, glassId: 'glass_pawn_shop_0' },
  { x1: -16, z1: 64, x2: -6, z2: 64, height: 5.0, thickness: 0.5, isGlass: true, glassId: 'glass_pawn_shop_1' },
  { x1: -30, z1: 51, x2: -20, z2: 51, height: 5.0, thickness: 0.45 },
  { x1: -16, z1: 51, x2: -6, z2: 51, height: 5.0, thickness: 0.45 }
];

const JEWELRY_STORE_WALLS: WallSegment[] = [
  { x1: 76, z1: 44, x2: 80.7, z2: 44, height: 5.2, thickness: 0.5 },
  { x1: 83.3, z1: 44, x2: 102, z2: 44, height: 5.2, thickness: 0.5 },
  { x1: 76, z1: 44, x2: 76, z2: 64, height: 5.2, thickness: 0.5, hasWindow: true },
  { x1: 102, z1: 44, x2: 102, z2: 64, height: 5.2, thickness: 0.5, hasWindow: true },
  { x1: 76, z1: 64, x2: 87, z2: 64, height: 5.2, thickness: 0.5, isGlass: true, glassId: 'glass_jewelry_store_0' },
  { x1: 91, z1: 64, x2: 102, z2: 64, height: 5.2, thickness: 0.5, isGlass: true, glassId: 'glass_jewelry_store_1' },
  { x1: 76, z1: 50.5, x2: 86, z2: 50.5, height: 5.2, thickness: 0.48 },
  { x1: 92, z1: 50.5, x2: 102, z2: 50.5, height: 5.2, thickness: 0.48 }
];

const ART_GALLERY_WALLS: WallSegment[] = [
  { x1: 74, z1: -48, x2: 77.7, z2: -48, height: 6.2, thickness: 0.55 },
  { x1: 80.3, z1: -48, x2: 106, z2: -48, height: 6.2, thickness: 0.55 },
  { x1: 74, z1: -48, x2: 74, z2: -22, height: 6.2, thickness: 0.55, hasWindow: true },
  { x1: 106, z1: -48, x2: 106, z2: -22, height: 6.2, thickness: 0.55, hasWindow: true },
  { x1: 74, z1: -22, x2: 87.5, z2: -22, height: 6.2, thickness: 0.55, isGlass: true, glassId: 'glass_art_gallery_0' },
  { x1: 92.5, z1: -22, x2: 106, z2: -22, height: 6.2, thickness: 0.55, isGlass: true, glassId: 'glass_art_gallery_1' },
  { x1: 74, z1: -35, x2: 78, z2: -35, height: 6.2, thickness: 0.5 },
  { x1: 83, z1: -35, x2: 97, z2: -35, height: 6.2, thickness: 0.5 },
  { x1: 102, z1: -35, x2: 106, z2: -35, height: 6.2, thickness: 0.5 }
];

const BANK_WALLS: WallSegment[] = [
  { x1: -24, z1: -138, x2: 16.7, z2: -138, height: 7.2, thickness: 0.65 },
  { x1: 19.3, z1: -138, x2: 24, z2: -138, height: 7.2, thickness: 0.65 },
  { x1: -24, z1: -138, x2: -24, z2: -98, height: 7.2, thickness: 0.65, hasWindow: true },
  { x1: 24, z1: -138, x2: 24, z2: -98, height: 7.2, thickness: 0.65, hasWindow: true },
  { x1: -24, z1: -98, x2: -3, z2: -98, height: 7.2, thickness: 0.65, isGlass: true, glassId: 'glass_bank_0' },
  { x1: 3, z1: -98, x2: 24, z2: -98, height: 7.2, thickness: 0.65, isGlass: true, glassId: 'glass_bank_1' },
  { x1: -24, z1: -118, x2: -2.8, z2: -118, height: 7.2, thickness: 0.55 },
  { x1: 2.8, z1: -118, x2: 24, z2: -118, height: 7.2, thickness: 0.55 },
  { x1: -12, z1: -136, x2: 12, z2: -136, height: 7.2, thickness: 0.65 },
  { x1: -12, z1: -136, x2: -12, z2: -122, height: 7.2, thickness: 0.65 },
  { x1: 12, z1: -136, x2: 12, z2: -122, height: 7.2, thickness: 0.65 },
  { x1: -12, z1: -122, x2: -2.4, z2: -122, height: 7.2, thickness: 0.65 },
  { x1: 2.4, z1: -122, x2: 12, z2: -122, height: 7.2, thickness: 0.65 }
];

const LAUNDROMAT_WALLS: WallSegment[] = [
  { x1: -30, z1: -46, x2: -10, z2: -46, height: 4.6, thickness: 0.45 },
  { x1: -30, z1: -46, x2: -30, z2: -28, height: 4.6, thickness: 0.45, hasWindow: true },
  { x1: -10, z1: -46, x2: -10, z2: -28, height: 4.6, thickness: 0.45, hasWindow: true },
  { x1: -30, z1: -28, x2: -22, z2: -28, height: 4.6, thickness: 0.45, isGlass: true, glassId: 'glass_laundromat_0' },
  { x1: -18, z1: -28, x2: -10, z2: -28, height: 4.6, thickness: 0.45, isGlass: true, glassId: 'glass_laundromat_1' }
];

const SHELL_OFFICE_WALLS: WallSegment[] = [
  // North wall split around back door X in [168.7, 171.3]
  { x1: 160, z1: 44, x2: 168.7, z2: 44, height: 5.0, thickness: 0.5 },
  { x1: 171.3, z1: 44, x2: 182, z2: 44, height: 5.0, thickness: 0.5 },
  { x1: 182, z1: 44, x2: 182, z2: 62, height: 5.0, thickness: 0.5, hasWindow: true },
  { x1: 160, z1: 62, x2: 182, z2: 62, height: 5.0, thickness: 0.5, hasWindow: true },
  { x1: 160, z1: 44, x2: 160, z2: 51, height: 5.0, thickness: 0.5, isGlass: true, glassId: 'glass_shell_office_0' },
  { x1: 160, z1: 55, x2: 160, z2: 62, height: 5.0, thickness: 0.5, isGlass: true, glassId: 'glass_shell_office_1' }
];

export const ENTERABLE_BUILDINGS: EnterableBuildingSpec[] = [
  {
    id: 'corner_store',
    name: 'QuickStop 24/7 (★ 初級)',
    displaySign: 'QUICKSTOP 24/7',
    tier: 1,
    bounds: { minX: -112, maxX: -90, minZ: 44, maxZ: 62 },
    height: 4.8,
    floorColor: 0xd9d4c7,
    wallColor: 0xf4ecd8,
    accentColor: 0x22a66f,
    roofColor: 0x4b5563,
    doorCenter: { x: -101, y: 0, z: 62 },
    doorFacing: 'S',
    walls: CORNER_STORE_WALLS,
    backDoor: { id: 'backdoor_corner_store', center: { x: -102, y: 1.3, z: 44 }, width: 2.6, height: 2.6, thickness: 0.5, facing: 'N' },
    interiorProps: [
      { kind: 'counter', pos: { x: -95.5, y: 0.55, z: 52.5 }, size: { x: 1.4, y: 1.1, z: 7.2 }, color: 0x3b8267, solid: true },
      { kind: 'shelf', pos: { x: -104, y: 1.0, z: 56 }, size: { x: 5.2, y: 2.0, z: 1.0 }, color: 0x7b8794, solid: true },
      { kind: 'shelf', pos: { x: -104, y: 1.0, z: 51.5 }, size: { x: 5.2, y: 2.0, z: 1.0 }, color: 0x7b8794, solid: true },
      { kind: 'counter', pos: { x: -109, y: 0.55, z: 47.5 }, size: { x: 1.8, y: 1.1, z: 1.8 }, color: 0x434a54, solid: true }
    ]
  },
  {
    id: 'pharmacy',
    name: 'Bayview Pharmacy (★〜★★ 薬局)',
    displaySign: 'PHARMACY',
    tier: 1,
    bounds: { minX: -112, maxX: -88, minZ: -46, maxZ: -26 },
    height: 5.0,
    floorColor: 0xe6edf0,
    wallColor: 0xf5f9fb,
    accentColor: 0x0ea5e9,
    roofColor: 0x334155,
    doorCenter: { x: -100, y: 0, z: -26 },
    doorFacing: 'S',
    walls: PHARMACY_WALLS,
    backDoor: { id: 'backdoor_pharmacy', center: { x: -107, y: 1.3, z: -46 }, width: 2.6, height: 2.6, thickness: 0.5, facing: 'N' },
    interiorProps: [
      { kind: 'shelf', pos: { x: -106, y: 1.0, z: -31.5 }, size: { x: 4.4, y: 2.0, z: 0.9 }, color: 0xcbd5e1, solid: true },
      { kind: 'shelf', pos: { x: -94, y: 1.0, z: -31.5 }, size: { x: 4.4, y: 2.0, z: 0.9 }, color: 0xcbd5e1, solid: true },
      { kind: 'counter', pos: { x: -100, y: 0.55, z: -41.5 }, size: { x: 7.0, y: 1.1, z: 1.2 }, color: 0x0284c7, solid: true }
    ]
  },
  {
    id: 'pawn_shop',
    name: 'Pixel & Pawn (★★ 電器・質屋)',
    displaySign: 'PIXEL & PAWN',
    tier: 2,
    bounds: { minX: -30, maxX: -6, minZ: 44, maxZ: 64 },
    height: 5.0,
    floorColor: 0xcfd2d6,
    wallColor: 0xe9e2d8,
    accentColor: 0xf59e0b,
    roofColor: 0x3f3f46,
    doorCenter: { x: -18, y: 0, z: 64 },
    doorFacing: 'S',
    walls: PAWN_SHOP_WALLS,
    backDoor: { id: 'backdoor_pawn_shop', center: { x: -14, y: 1.3, z: 44 }, width: 2.6, height: 2.6, thickness: 0.5, facing: 'N' },
    interiorProps: [
      { kind: 'display_pedestal', pos: { x: -24, y: 0.5, z: 57 }, size: { x: 2.4, y: 1.0, z: 1.4 }, color: 0x27272a, solid: true },
      { kind: 'display_pedestal', pos: { x: -18, y: 0.5, z: 55.5 }, size: { x: 2.4, y: 1.0, z: 1.4 }, color: 0x27272a, solid: true },
      { kind: 'display_pedestal', pos: { x: -12, y: 0.5, z: 57 }, size: { x: 2.4, y: 1.0, z: 1.4 }, color: 0x27272a, solid: true },
      { kind: 'counter', pos: { x: -24.5, y: 0.55, z: 47.5 }, size: { x: 3.6, y: 1.1, z: 1.2 }, color: 0x52525b, solid: true }
    ]
  },
  {
    id: 'jewelry_store',
    name: 'Aurelia Jewelry (★★ 宝石店)',
    displaySign: 'AURELIA JEWELRY',
    tier: 2,
    bounds: { minX: 76, maxX: 102, minZ: 44, maxZ: 64 },
    height: 5.2,
    floorColor: 0xebe5dc,
    wallColor: 0xfaf5ee,
    accentColor: 0xd4a028,
    roofColor: 0x2f3b4c,
    doorCenter: { x: 89, y: 0, z: 64 },
    doorFacing: 'S',
    walls: JEWELRY_STORE_WALLS,
    backDoor: { id: 'backdoor_jewelry_store', center: { x: 82, y: 1.3, z: 44 }, width: 2.6, height: 2.6, thickness: 0.5, facing: 'N' },
    interiorProps: [
      { kind: 'display_pedestal', pos: { x: 83, y: 0.5, z: 57.2 }, size: { x: 2.4, y: 1.0, z: 1.4 }, color: 0x2d3748, solid: true },
      { kind: 'display_pedestal', pos: { x: 89, y: 0.5, z: 55.2 }, size: { x: 2.8, y: 1.0, z: 1.4 }, color: 0x2d3748, solid: true },
      { kind: 'display_pedestal', pos: { x: 95, y: 0.5, z: 57.2 }, size: { x: 2.4, y: 1.0, z: 1.4 }, color: 0x2d3748, solid: true },
      { kind: 'pillar', pos: { x: 81.5, y: 2.6, z: 60.5 }, size: { x: 0.9, y: 5.2, z: 0.9 }, color: 0xdcd2c0, solid: true },
      { kind: 'pillar', pos: { x: 96.5, y: 2.6, z: 60.5 }, size: { x: 0.9, y: 5.2, z: 0.9 }, color: 0xdcd2c0, solid: true }
    ]
  },
  {
    id: 'art_gallery',
    name: 'Harbor Art Gallery (★★★ 美術館)',
    displaySign: 'ART GALLERY',
    tier: 3,
    bounds: { minX: 74, maxX: 106, minZ: -48, maxZ: -22 },
    height: 6.2,
    floorColor: 0xf2eee7,
    wallColor: 0xfbf9f4,
    accentColor: 0x9b2c2c,
    roofColor: 0x1f2937,
    doorCenter: { x: 90, y: 0, z: -22 },
    doorFacing: 'S',
    walls: ART_GALLERY_WALLS,
    backDoor: { id: 'backdoor_art_gallery', center: { x: 79, y: 1.3, z: -48 }, width: 2.6, height: 2.6, thickness: 0.55, facing: 'N' },
    interiorProps: [
      { kind: 'pedestal_art', pos: { x: 83, y: 0.55, z: -29 }, size: { x: 1.8, y: 1.1, z: 1.8 }, color: 0xe5e0d8, solid: true },
      { kind: 'pedestal_art', pos: { x: 90, y: 0.55, z: -29 }, size: { x: 1.8, y: 1.1, z: 1.8 }, color: 0xe5e0d8, solid: true },
      { kind: 'pedestal_art', pos: { x: 97, y: 0.55, z: -29 }, size: { x: 1.8, y: 1.1, z: 1.8 }, color: 0xe5e0d8, solid: true },
      { kind: 'pillar', pos: { x: 83, y: 3.1, z: -41 }, size: { x: 1.0, y: 6.2, z: 1.0 }, color: 0xd8d2c7, solid: true },
      { kind: 'pillar', pos: { x: 97, y: 3.1, z: -41 }, size: { x: 1.0, y: 6.2, z: 1.0 }, color: 0xd8d2c7, solid: true }
    ]
  },
  {
    id: 'bank',
    name: 'Palm Bay National Bank (★★★ 中央銀行)',
    displaySign: 'PALM BAY BANK',
    tier: 3,
    bounds: { minX: -24, maxX: 24, minZ: -138, maxZ: -98 },
    height: 7.2,
    floorColor: 0xded9cf,
    wallColor: 0xece6d8,
    accentColor: 0xc29833,
    roofColor: 0x3b4453,
    doorCenter: { x: 0, y: 0, z: -98 },
    doorFacing: 'S',
    walls: BANK_WALLS,
    interiorProps: [
      { kind: 'counter', pos: { x: -11, y: 0.6, z: -108 }, size: { x: 10.5, y: 1.2, z: 1.4 }, color: 0x5d442b, solid: true },
      { kind: 'counter', pos: { x: 11, y: 0.6, z: -108 }, size: { x: 10.5, y: 1.2, z: 1.4 }, color: 0x5d442b, solid: true },
      { kind: 'pillar', pos: { x: -11, y: 3.6, z: -102 }, size: { x: 1.3, y: 7.2, z: 1.3 }, color: 0xd8d0be, solid: true },
      { kind: 'pillar', pos: { x: 11, y: 3.6, z: -102 }, size: { x: 1.3, y: 7.2, z: 1.3 }, color: 0xd8d0be, solid: true },
      { kind: 'vault_frame', pos: { x: 0, y: 2.2, z: -122 }, size: { x: 5.8, y: 4.4, z: 0.8 }, color: 0x4b5563, solid: false }
    ],
    vaultDoor: {
      id: 'bank_vault_door',
      center: { x: 0, y: 2.0, z: -122 },
      width: 4.8,
      height: 4.0,
      thickness: 0.75
    },
    backDoor: { id: 'backdoor_bank', center: { x: 18, y: 1.3, z: -138 }, width: 2.6, height: 2.6, thickness: 0.65, facing: 'N' }
  },
  {
    id: 'laundromat',
    name: 'Suds & Spin コインランドリー (★)',
    displaySign: 'LAUNDROMAT',
    tier: 1,
    bounds: { minX: -30, maxX: -10, minZ: -46, maxZ: -28 },
    height: 4.6,
    floorColor: 0xdbeafe,
    wallColor: 0xf1f5f9,
    accentColor: 0x06b6d4,
    roofColor: 0x334155,
    doorCenter: { x: -20, y: 0, z: -28 },
    doorFacing: 'S',
    walls: LAUNDROMAT_WALLS,
    interiorProps: [
      { kind: 'washer', pos: { x: -25.5, y: 0.65, z: -43.5 }, size: { x: 6.2, y: 1.3, z: 1.2 }, color: 0xe2e8f0, solid: true },
      { kind: 'washer', pos: { x: -14.5, y: 0.65, z: -43.5 }, size: { x: 6.2, y: 1.3, z: 1.2 }, color: 0xe2e8f0, solid: true },
      { kind: 'table', pos: { x: -20, y: 0.45, z: -36 }, size: { x: 3.4, y: 0.9, z: 1.2 }, color: 0x94a3b8, solid: true }
    ]
  },
  {
    id: 'shell_office',
    name: 'ハーバー社 / HARBOR CORP (★★〜★★★ 企業オフィス)',
    displaySign: 'HARBOR CORP / ハーバー社',
    tier: 2,
    bounds: { minX: 160, maxX: 182, minZ: 44, maxZ: 62 },
    height: 5.0,
    floorColor: 0x334155,
    wallColor: 0xcbd5e1,
    accentColor: 0x10b981,
    roofColor: 0x1e293b,
    doorCenter: { x: 160, y: 0, z: 53 },
    doorFacing: 'W',
    walls: SHELL_OFFICE_WALLS,
    backDoor: { id: 'backdoor_shell_office', center: { x: 170, y: 1.3, z: 44 }, width: 2.6, height: 2.6, thickness: 0.5, facing: 'N' },
    interiorProps: [
      { kind: 'desk', pos: { x: 175.5, y: 0.45, z: 53 }, size: { x: 1.8, y: 0.9, z: 3.8 }, color: 0x1e293b, solid: true },
      { kind: 'display_pedestal', pos: { x: 169, y: 0.5, z: 58 }, size: { x: 2.2, y: 1.0, z: 1.4 }, color: 0x27272a, solid: true },
      { kind: 'pillar', pos: { x: 168, y: 2.5, z: 48 }, size: { x: 0.8, y: 5.0, z: 0.8 }, color: 0x64748b, solid: true }
    ]
  },
  {
    id: 'girls_bar',
    name: 'VELVET PALM ガールズバー',
    displaySign: 'VELVET PALM',
    tier: 0,
    bounds: { minX: -112, maxX: -74, minZ: 76, maxZ: 94 },
    height: 5.4,
    floorColor: 0x281420,
    wallColor: 0x20101b,
    accentColor: 0xf43f5e,
    roofColor: 0x140a11,
    doorCenter: { x: -93, y: 0, z: 76 },
    doorFacing: 'N',
    walls: [
      { x1: -112, z1: 76, x2: -95.5, z2: 76, height: 5.4, thickness: 0.5, hasWindow: true },
      { x1: -90.5, z1: 76, x2: -74, z2: 76, height: 5.4, thickness: 0.5, hasWindow: true },
      { x1: -112, z1: 76, x2: -112, z2: 94, height: 5.4, thickness: 0.5 },
      { x1: -74, z1: 76, x2: -74, z2: 94, height: 5.4, thickness: 0.5 },
      { x1: -112, z1: 94, x2: -74, z2: 94, height: 5.4, thickness: 0.5 }
    ],
    interiorProps: [
      { kind: 'bar_counter', pos: { x: -93, y: 0.58, z: 88.5 }, size: { x: 16.0, y: 1.16, z: 1.3 }, color: 0x3b1829, solid: true },
      { kind: 'bottle_shelf', pos: { x: -93, y: 1.5, z: 92.8 }, size: { x: 15.0, y: 3.0, z: 0.7 }, color: 0x1f0d19, solid: true },
      { kind: 'bar_booth', pos: { x: -105, y: 0.45, z: 84 }, size: { x: 5.2, y: 0.9, z: 3.0 }, color: 0x6b1534, solid: true },
      { kind: 'bar_booth', pos: { x: -81, y: 0.45, z: 84 }, size: { x: 5.2, y: 0.9, z: 3.0 }, color: 0x6b1534, solid: true },
      { kind: 'bar_booth', pos: { x: -105, y: 0.45, z: 90 }, size: { x: 5.2, y: 0.9, z: 3.0 }, color: 0x6b1534, solid: true },
      { kind: 'neon_stage', pos: { x: -81, y: 0.25, z: 90.5 }, size: { x: 6.0, y: 0.5, z: 3.5 }, color: 0x2c0e24, solid: true }
    ]
  }
];

export const DECORATIVE_BUILDINGS: DecorativeBuildingSpec[] = [
  // Original core landmarks
  { id: 'police_precinct', name: 'Palm Bay Police HQ', sign: 'POLICE', bounds: { minX: 160, maxX: 194, minZ: -138, maxZ: -98 }, height: 10.0, wallColor: 0xd4dbe3, accentColor: 0x1d4ed8, roofColor: 0x334155, isPolicePrecinct: true },
  { id: 'casino_landmark', name: 'Golden Palm Casino', sign: 'GOLDEN PALM CASINO', bounds: { minX: -22, maxX: 22, minZ: 132, maxZ: 148 }, height: 14.5, wallColor: 0x241724, accentColor: 0xf5b942, roofColor: 0x140d14, isCasinoFacade: true },
  { id: 'palm_towers', name: 'Palm Towers', sign: 'PALM TOWERS', bounds: { minX: -190, maxX: -158, minZ: -138, maxZ: -98 }, height: 16.0, wallColor: 0xe9cfa9, accentColor: 0xc26c51, roofColor: 0x7c4d3e },
  { id: 'west_apts', name: 'Westside Apartments', sign: 'WESTSIDE', bounds: { minX: -190, maxX: -158, minZ: -48, maxZ: -20 }, height: 11.5, wallColor: 0xebd7bc, accentColor: 0xe07a5f, roofColor: 0x6b4f44 },
  { id: 'west_diner', name: 'Sunset Diner', sign: 'SUNSET DINER', bounds: { minX: -190, maxX: -158, minZ: 44, maxZ: 72 }, height: 5.8, wallColor: 0xf5e9d3, accentColor: 0xd94848, roofColor: 0x475569 },
  { id: 'mid_office_nw', name: 'Pacific Commerce', sign: 'PACIFIC', bounds: { minX: -118, maxX: -72, minZ: -136, maxZ: -100 }, height: 13.0, wallColor: 0xcad3de, accentColor: 0x2563eb, roofColor: 0x334155 },
  { id: 'alley_shops_c', name: 'Central Arcade', sign: 'ARCADE', bounds: { minX: 6, maxX: 32, minZ: 44, maxZ: 64 }, height: 7.2, wallColor: 0xdcd4c8, accentColor: 0xbe123c, roofColor: 0x374151 },
  { id: 'uptown_plaza_c', name: 'Uptown Plaza', sign: 'PLAZA', bounds: { minX: 4, maxX: 32, minZ: -48, maxZ: -24 }, height: 12.5, wallColor: 0xe6dfd3, accentColor: 0x0d9488, roofColor: 0x334155 },
  { id: 'harbor_hotel', name: 'Oceanview Resort', sign: 'OCEANVIEW', bounds: { minX: 160, maxX: 190, minZ: -48, maxZ: -16 }, height: 17.5, wallColor: 0xf2e8d9, accentColor: 0x0ea5a4, roofColor: 0x475569 },
  { id: 'north_east_condo', name: 'Bay Condos', sign: 'BAY CONDOS', bounds: { minX: 74, maxX: 118, minZ: -136, maxZ: -100 }, height: 12.0, wallColor: 0xe5d3be, accentColor: 0xb45309, roofColor: 0x57534e },
  { id: 'east_auto', name: 'Harbor Auto', sign: 'HARBOR AUTO', bounds: { minX: 76, maxX: 118, minZ: 76, maxZ: 94 }, height: 6.2, wallColor: 0xcfd6dc, accentColor: 0xe07a24, roofColor: 0x3f4b56 },
  { id: 'dock_warehouse', name: 'Dock Warehouse', sign: 'PIER STORAGE', bounds: { minX: 158, maxX: 192, minZ: 132, maxZ: 148 }, height: 5.5, wallColor: 0xb7bcc2, accentColor: 0x2f855a, roofColor: 0x374151 },

  // Dense Urban Fill Buildings (zero overlap with roads/sidewalks/doorways!)
  { id: 'west_mid_cafe', name: 'Coral Cafe', sign: 'CORAL CAFE', bounds: { minX: -190, maxX: -158, minZ: -14, maxZ: 4 }, height: 6.4, wallColor: 0xf5e0d3, accentColor: 0xf43f5e, roofColor: 0x475569 },
  { id: 'west_south_condo', name: 'Laguna Suites', sign: 'LAGUNA', bounds: { minX: -190, maxX: -158, minZ: 78, maxZ: 98 }, height: 13.5, wallColor: 0xeadac4, accentColor: 0x0284c7, roofColor: 0x334155 },
  { id: 'nw_bodega', name: 'Uptown Deli', sign: 'DELI', bounds: { minX: -116, maxX: -84, minZ: -14, maxZ: 2 }, height: 5.6, wallColor: 0xefe3ce, accentColor: 0x16a34a, roofColor: 0x52525b },
  { id: 'mid_clinic', name: 'Bayview Tower', sign: 'BAYVIEW', bounds: { minX: -80, maxX: -66, minZ: -44, maxZ: -12 }, height: 14.2, wallColor: 0xdbe3ea, accentColor: 0x0ea5e9, roofColor: 0x334155 },
  { id: 'mid_market_b', name: 'Bayside Records', sign: 'RECORDS', bounds: { minX: -82, maxX: -66, minZ: 46, maxZ: 68 }, height: 7.4, wallColor: 0xe6d4df, accentColor: 0x9333ea, roofColor: 0x3f3f46 },
  { id: 'midtown_cinema', name: 'Starlight Cinema', sign: 'CINEMA', bounds: { minX: -30, maxX: 30, minZ: -14, maxZ: 2 }, height: 9.2, wallColor: 0x2d2438, accentColor: 0xf59e0b, roofColor: 0x1f2937 },
  { id: 'south_arcade_annex', name: 'Retro Mall', sign: 'MALL', bounds: { minX: -30, maxX: -2, minZ: 76, maxZ: 94 }, height: 8.4, wallColor: 0xe7e1d8, accentColor: 0xec4899, roofColor: 0x475569 },
  { id: 'downtown_bistro', name: 'Bistro 99', sign: 'BISTRO 99', bounds: { minX: 6, maxX: 32, minZ: 80, maxZ: 94 }, height: 6.2, wallColor: 0xf4e8d2, accentColor: 0xea580c, roofColor: 0x57534e },
  { id: 'gallery_bistro', name: 'Soho Coffee', sign: 'COFFEE', bounds: { minX: 74, maxX: 118, minZ: -14, maxZ: 2 }, height: 6.8, wallColor: 0xede2d4, accentColor: 0x854d0e, roofColor: 0x44403c },
  { id: 'east_boutique', name: 'Sol Boutique', sign: 'BOUTIQUE', bounds: { minX: 108, maxX: 124, minZ: 44, maxZ: 68 }, height: 7.6, wallColor: 0xf5eae3, accentColor: 0xdb2777, roofColor: 0x475569 },
  { id: 'east_tower_n', name: 'Marina Tower', sign: 'MARINA', bounds: { minX: 160, maxX: 192, minZ: -10, maxZ: 6 }, height: 15.0, wallColor: 0xd9e4eb, accentColor: 0x06b6d4, roofColor: 0x1e293b },
  { id: 'harbor_lofts', name: 'Harbor Lofts', sign: 'LOFTS', bounds: { minX: 160, maxX: 192, minZ: 74, maxZ: 96 }, height: 10.5, wallColor: 0xd5cec6, accentColor: 0x4f46e5, roofColor: 0x334155 },
  { id: 'west_beach_lounge', name: 'Palm Lounge', sign: 'LOUNGE', bounds: { minX: -120, maxX: -72, minZ: 132, maxZ: 146 }, height: 6.0, wallColor: 0xf3e4cc, accentColor: 0x14b8a6, roofColor: 0x57534e },
  { id: 'east_beach_club', name: 'Tiki Club', sign: 'TIKI CLUB', bounds: { minX: 68, maxX: 104, minZ: 132, maxZ: 146 }, height: 5.8, wallColor: 0xe6d2b5, accentColor: 0xf97316, roofColor: 0x713f12 }
];

export const HEIST_NODES: HeistNodeSpec[] = [
  // Corner Store
  { id: 'store_goods_1', type: 'goods_shelf', buildingId: 'corner_store', pos: { x: -95.5, y: 1.15, z: 54.5 }, radius: 2.6, label: '高級酒コーナー', itemName: '高級ウイスキー箱', itemCategory: 'consumables', value: 1400, weight: 6, durationSec: 0, requiresMask: true, alarmRisk: 0.2 },
  { id: 'store_goods_2', type: 'goods_shelf', buildingId: 'corner_store', pos: { x: -95.5, y: 1.15, z: 50.2 }, radius: 2.6, label: 'カウンター棚', itemName: '輸入タバコカートン', itemCategory: 'consumables', value: 1200, weight: 5, durationSec: 0, requiresMask: true, alarmRisk: 0.2 },
  { id: 'store_safe', type: 'safe', buildingId: 'corner_store', pos: { x: -109, y: 1.0, z: 47.5 }, radius: 2.6, label: 'バックヤード金庫', itemName: '切手＆金券フォルダ', itemCategory: 'consumables', value: 3600, weight: 8, durationSec: 8.0, requiresTool: 'lockpick', requiresMask: true, alarmRisk: 0.35 },
  // Pharmacy
  { id: 'pharm_goods_1', type: 'goods_shelf', buildingId: 'pharmacy', pos: { x: -106, y: 1.1, z: -31.5 }, radius: 2.6, label: 'コスメ展示棚', itemName: '高級コスメセット', itemCategory: 'medical', value: 2100, weight: 6, durationSec: 0, requiresMask: true, alarmRisk: 0.25 },
  { id: 'pharm_goods_2', type: 'goods_shelf', buildingId: 'pharmacy', pos: { x: -94, y: 1.1, z: -31.5 }, radius: 2.6, label: '調剤棚', itemName: '希少鎮痛剤パック', itemCategory: 'medical', value: 2800, weight: 6, durationSec: 0, requiresMask: true, alarmRisk: 0.35 },
  { id: 'pharm_safe', type: 'safe', buildingId: 'pharmacy', pos: { x: -100, y: 1.05, z: -41.5 }, radius: 2.7, label: '薬品保管庫', itemName: '規制医療キット', itemCategory: 'medical', value: 5200, weight: 9, durationSec: 8.0, requiresTool: 'lockpick', requiresMask: true, alarmRisk: 0.45 },
  // Pawn Shop
  { id: 'pawn_case_1', type: 'jewelry_case', buildingId: 'pawn_shop', pos: { x: -24, y: 1.1, z: 57 }, radius: 2.6, label: 'PCショーケース', itemName: '最新ゲーミングPC', itemCategory: 'electronics', value: 3200, weight: 8, durationSec: 0, requiresMask: true, alarmRisk: 0.35 },
  { id: 'pawn_case_2', type: 'jewelry_case', buildingId: 'pawn_shop', pos: { x: -18, y: 1.1, z: 55.5 }, radius: 2.6, label: 'カメラ展示台', itemName: 'ヴィンテージカメラ', itemCategory: 'electronics', value: 2900, weight: 6, durationSec: 0, requiresMask: true, alarmRisk: 0.35 },
  { id: 'pawn_case_3', type: 'jewelry_case', buildingId: 'pawn_shop', pos: { x: -12, y: 1.1, z: 57 }, radius: 2.6, label: '音響ケース', itemName: '高級オーディオ機器', itemCategory: 'electronics', value: 2800, weight: 7, durationSec: 0, requiresMask: true, alarmRisk: 0.35 },
  { id: 'pawn_safe', type: 'safe', buildingId: 'pawn_shop', pos: { x: -24.5, y: 1.05, z: 47.5 }, radius: 2.7, label: '質屋の耐火金庫', itemName: '暗号ハードウォレット', itemCategory: 'electronics', value: 6800, weight: 5, durationSec: 8.0, requiresTool: 'lockpick', requiresMask: true, alarmRisk: 0.5 },
  // Laundromat coin safe
  { id: 'laundromat_safe', type: 'safe', buildingId: 'laundromat', pos: { x: -20, y: 1.0, z: -36 }, radius: 2.8, label: '両替機＆売上金庫', itemName: '硬貨パック箱', itemCategory: 'consumables', value: 2400, weight: 10, durationSec: 6.5, requiresTool: 'lockpick', requiresMask: true, alarmRisk: 0.3 },
  // Corporate Office (former shell_office)
  { id: 'shell_case_1', type: 'register_valuables', buildingId: 'shell_office', pos: { x: 169, y: 1.1, z: 58 }, radius: 2.8, label: '機密サンプル台', itemName: '試作半導体モジュール', itemCategory: 'electronics', value: 5200, weight: 7, durationSec: 0, requiresMask: true, alarmRisk: 0.45 },
  { id: 'shell_safe', type: 'safe', buildingId: 'shell_office', pos: { x: 175.5, y: 1.05, z: 53 }, radius: 3.1, label: '役員室金庫', itemName: '企業機密ドライブ＆金貨', itemCategory: 'bullion', value: 9800, weight: 9, durationSec: 8.0, requiresTool: 'lockpick', requiresMask: true, alarmRisk: 0.55 },
  // Jewelry Store
  { id: 'breaker_jewelry', type: 'breaker_box', pos: { x: 75.2, y: 1.3, z: 52 }, radius: 2.6, label: '宝石店ブレーカー (カメラ停止45秒)', itemName: 'ブレーカー', value: 0, weight: 0, durationSec: 2.0, requiresMask: false, alarmRisk: 0 },
  { id: 'jewel_case_1', type: 'jewelry_case', buildingId: 'jewelry_store', pos: { x: 83, y: 1.1, z: 57.2 }, radius: 2.6, label: 'ショーケース #1', itemName: 'ダイヤのネックレス', itemCategory: 'jewelry', value: 3600, weight: 5, durationSec: 0, requiresMask: true, alarmRisk: 0.4 },
  { id: 'jewel_case_2', type: 'jewelry_case', buildingId: 'jewelry_store', pos: { x: 89, y: 1.1, z: 55.2 }, radius: 2.6, label: '中央ショーケース', itemName: 'プラチナ腕時計', itemCategory: 'jewelry', value: 4100, weight: 5, durationSec: 0, requiresMask: true, alarmRisk: 0.45 },
  { id: 'jewel_case_3', type: 'jewelry_case', buildingId: 'jewelry_store', pos: { x: 95, y: 1.1, z: 57.2 }, radius: 2.6, label: 'ショーケース #3', itemName: 'エメラルドリング', itemCategory: 'jewelry', value: 3600, weight: 4, durationSec: 0, requiresMask: true, alarmRisk: 0.4 },
  { id: 'jewel_safe', type: 'safe', buildingId: 'jewelry_store', pos: { x: 89, y: 1.0, z: 46.5 }, radius: 2.8, label: '宝飾店奥金庫', itemName: '未加工ダイヤ原石袋', itemCategory: 'jewelry', value: 8200, weight: 10, durationSec: 8.0, requiresTool: 'lockpick', requiresMask: true, alarmRisk: 0.55 },
  // Art Gallery
  { id: 'breaker_gallery', type: 'breaker_box', pos: { x: 106.8, y: 1.3, z: -36 }, radius: 2.6, label: '美術館ブレーカー (カメラ停止45秒)', itemName: 'ブレーカー', value: 0, weight: 0, durationSec: 2.0, requiresMask: false, alarmRisk: 0 },
  { id: 'art_piece_1', type: 'art_piece', buildingId: 'art_gallery', pos: { x: 83, y: 1.25, z: -29 }, radius: 2.8, label: '絵画展示台', itemName: '名画「夕暮れの湾」', itemCategory: 'art', value: 9200, weight: 12, durationSec: 0, requiresMask: true, alarmRisk: 0.5 },
  { id: 'art_piece_2', type: 'art_piece', buildingId: 'art_gallery', pos: { x: 90, y: 1.25, z: -29 }, radius: 2.8, label: '彫刻台座', itemName: '古代ブロンズ像', itemCategory: 'art', value: 8600, weight: 16, durationSec: 0, requiresMask: true, alarmRisk: 0.5 },
  { id: 'art_piece_3', type: 'art_piece', buildingId: 'art_gallery', pos: { x: 97, y: 1.25, z: -29 }, radius: 2.8, label: '版画ケース', itemName: '現代アート限定版画', itemCategory: 'art', value: 7200, weight: 9, durationSec: 0, requiresMask: true, alarmRisk: 0.45 },
  { id: 'gallery_safe', type: 'safe', buildingId: 'art_gallery', pos: { x: 90, y: 1.0, z: -45.5 }, radius: 2.9, label: '館長室の保管庫', itemName: '館長室の秘蔵宝石', itemCategory: 'art', value: 13500, weight: 10, durationSec: 8.0, requiresTool: 'lockpick', requiresMask: true, alarmRisk: 0.65 },
  // Bank
  { id: 'breaker_bank', type: 'breaker_box', pos: { x: -24.8, y: 1.3, z: -112 }, radius: 2.8, label: '中央銀行ブレーカー (カメラ停止45秒)', itemName: 'ブレーカー', value: 0, weight: 0, durationSec: 2.2, requiresMask: false, alarmRisk: 0 },
  { id: 'bank_teller_1', type: 'register_valuables', buildingId: 'bank', pos: { x: -11, y: 1.25, z: -108 }, radius: 2.9, label: '貸金庫トレイ (西)', itemName: '貸金庫の金貨セット', itemCategory: 'bullion', value: 3800, weight: 9, durationSec: 0, requiresMask: true, alarmRisk: 0.5 },
  { id: 'bank_teller_2', type: 'register_valuables', buildingId: 'bank', pos: { x: 11, y: 1.25, z: -108 }, radius: 2.9, label: '貸金庫トレイ (東)', itemName: '無記名債券ファイル', itemCategory: 'bullion', value: 3800, weight: 6, durationSec: 0, requiresMask: true, alarmRisk: 0.5 },
  { id: 'bank_vault_door', type: 'vault_door', buildingId: 'bank', pos: { x: 0, y: 1.7, z: -122 }, radius: 3.6, label: '中央銀行 大金庫扉', itemName: '大金庫扉', value: 0, weight: 0, durationSec: 12.0, requiresTool: 'mini_drill', requiresMask: true, alarmRisk: 1.0 },
  { id: 'bank_gold_1', type: 'gold_stack', buildingId: 'bank', pos: { x: -6.5, y: 1.0, z: -131 }, radius: 3.0, label: '金塊パレット (西)', itemName: '純金インゴット箱 (西)', itemCategory: 'bullion', value: 17500, weight: 28, durationSec: 0, requiresMask: true, alarmRisk: 0.4 },
  { id: 'bank_gold_2', type: 'gold_stack', buildingId: 'bank', pos: { x: 6.5, y: 1.0, z: -131 }, radius: 3.0, label: '金塊パレット (東)', itemName: '純金インゴット箱 (東)', itemCategory: 'bullion', value: 17500, weight: 28, durationSec: 0, requiresMask: true, alarmRisk: 0.4 },
  { id: 'bank_bullion', type: 'bullion_case', buildingId: 'bank', pos: { x: 0, y: 1.0, z: -133 }, radius: 3.0, label: '機密ケース台', itemName: '機密プラチナ＆ダイヤ箱', itemCategory: 'bullion', value: 15000, weight: 20, durationSec: 0, requiresMask: true, alarmRisk: 0.35 },
  // Locked Silent Back Doors (7 venues)
  { id: 'backdoor_corner_store', type: 'back_door', pos: { x: -102, y: 1.3, z: 44 }, radius: 2.8, label: 'コンビニ 裏口 (ピッキング侵入)', itemName: '裏口', value: 0, weight: 0, durationSec: 9.0, requiresTool: 'lockpick', requiresMask: false, alarmRisk: 0 },
  { id: 'backdoor_pharmacy', type: 'back_door', pos: { x: -107, y: 1.3, z: -46 }, radius: 2.8, label: '薬局 裏口 (ピッキング侵入)', itemName: '裏口', value: 0, weight: 0, durationSec: 9.0, requiresTool: 'lockpick', requiresMask: false, alarmRisk: 0 },
  { id: 'backdoor_pawn_shop', type: 'back_door', pos: { x: -14, y: 1.3, z: 44 }, radius: 2.8, label: '電器・質屋 裏口 (ピッキング侵入)', itemName: '裏口', value: 0, weight: 0, durationSec: 9.0, requiresTool: 'lockpick', requiresMask: false, alarmRisk: 0 },
  { id: 'backdoor_jewelry_store', type: 'back_door', pos: { x: 82, y: 1.3, z: 44 }, radius: 2.8, label: '宝石店 裏口 (ピッキング侵入)', itemName: '裏口', value: 0, weight: 0, durationSec: 9.0, requiresTool: 'lockpick', requiresMask: false, alarmRisk: 0 },
  { id: 'backdoor_art_gallery', type: 'back_door', pos: { x: 79, y: 1.3, z: -48 }, radius: 2.8, label: '美術館 裏口 (ピッキング侵入)', itemName: '裏口', value: 0, weight: 0, durationSec: 9.0, requiresTool: 'lockpick', requiresMask: false, alarmRisk: 0 },
  { id: 'backdoor_bank', type: 'back_door', pos: { x: 18, y: 1.3, z: -138 }, radius: 2.8, label: '中央銀行 裏口 (ピッキング侵入)', itemName: '裏口', value: 0, weight: 0, durationSec: 9.0, requiresTool: 'lockpick', requiresMask: false, alarmRisk: 0 },
  { id: 'backdoor_shell_office', type: 'back_door', pos: { x: 170, y: 1.3, z: 44 }, radius: 2.8, label: '企業オフィス 裏口 (ピッキング侵入)', itemName: '裏口', value: 0, weight: 0, durationSec: 9.0, requiresTool: 'lockpick', requiresMask: false, alarmRisk: 0 },
  // Casino Portal on Waterfront Plaza
  { id: 'enter_casino', type: 'enter_casino', pos: { x: 0, y: 0, z: 128 }, radius: 5.0, label: 'GOLDEN PALM カジノへ入る', itemName: 'カジノ', value: 0, weight: 0, durationSec: 0, requiresMask: false, alarmRisk: 0 },
  // Outside TUC Prize Cashout Booth (三点方式)
  { id: 'tuc_exchange', type: 'tuc_exchange', pos: { x: 30, y: 1.0, z: 133.5 }, radius: 3.8, label: 'TUC 景品交換所 (金景品 → 現金)', itemName: 'TUC交換所', value: 0, weight: 0, durationSec: 0, requiresMask: false, alarmRisk: 0 },
  // Girls Bar (VELVET PALM)
  { id: 'girls_bar_seat', type: 'girls_bar_seat', buildingId: 'girls_bar', pos: { x: -93, y: 1.0, z: 84.5 }, radius: 4.0, label: 'VELVET PALM ガールズバー (席につく)', itemName: 'ガールズバー', value: 0, weight: 0, durationSec: 0, requiresMask: false, alarmRisk: 0 },
  // Silent Wanted Bulletin Boards
  { id: 'wanted_board_precinct', type: 'wanted_board', pos: { x: 152.5, y: 1.1, z: -96 }, radius: 3.0, label: '指名手配掲示板を見る', itemName: '掲示板', value: 0, weight: 0, durationSec: 0, requiresMask: false, alarmRisk: 0 },
  { id: 'wanted_board_plaza', type: 'wanted_board', pos: { x: -34, y: 1.1, z: 7.6 }, radius: 3.0, label: '街の掲示板を見る', itemName: '掲示板', value: 0, weight: 0, durationSec: 0, requiresMask: false, alarmRisk: 0 },
  // Fences (Unified Cash payout in $10,000 chunks, mask required!)
  { id: 'fence_van', type: 'fence', pos: { x: 128, y: 0, z: 134 }, radius: 5.0, label: '埠頭の故買屋バン ($ / 全盗品100% / $10,000ずつ)', itemName: '故買屋', value: 0, weight: 0, durationSec: 3.2, requiresMask: true, alarmRisk: 0 },
  { id: 'fence_alley', type: 'fence_premium', pos: { x: 18, y: 0, z: 74 }, radius: 4.5, label: '路地裏の闇鑑定商 ($+ / 宝石・美術・電子+15% / $10,000ずつ)', itemName: '闇鑑定商', value: 0, weight: 0, durationSec: 3.2, requiresMask: true, alarmRisk: 0 },
  // Highway Return Gates (Back to Home Map)
  { id: 'extract_west', type: 'extract_gate', pos: { x: -192, y: 0, z: 20 }, radius: 8.5, label: '西ハイウェイ帰還ゲート (おうちへ帰る)', itemName: '帰還ゲート', value: 0, weight: 0, durationSec: 0, requiresMask: false, alarmRisk: 0 },
  { id: 'extract_north', type: 'extract_gate', pos: { x: 0, y: 0, z: -168 }, radius: 8.5, label: '北ハイウェイ帰還ゲート (おうちへ帰る)', itemName: '帰還ゲート', value: 0, weight: 0, durationSec: 0, requiresMask: false, alarmRisk: 0 }
];

export const SECURITY_CAMERAS: SecurityCameraSpec[] = [
  { id: 'cam_pharmacy', buildingId: 'pharmacy', pos: { x: -90, y: 3.4, z: -27.5 }, baseYaw: Math.PI * 0.25, sweepHalfAngle: 0.45, sweepSpeed: 0.65, range: 13.0, fovHalfAngle: 0.4 },
  { id: 'cam_pawn', buildingId: 'pawn_shop', pos: { x: -8, y: 3.4, z: 62.5 }, baseYaw: Math.PI * 0.22, sweepHalfAngle: 0.48, sweepSpeed: 0.72, range: 14.0, fovHalfAngle: 0.4 },
  { id: 'cam_shell', buildingId: 'shell_office', pos: { x: 180.5, y: 3.5, z: 45.5 }, baseYaw: Math.PI * 0.72, sweepHalfAngle: 0.46, sweepSpeed: 0.68, range: 14.0, fovHalfAngle: 0.4 },
  { id: 'cam_jewelry', buildingId: 'jewelry_store', pos: { x: 100.5, y: 3.5, z: 52.0 }, baseYaw: Math.PI * 0.78, sweepHalfAngle: 0.52, sweepSpeed: 0.75, range: 15.0, fovHalfAngle: 0.42 },
  { id: 'cam_gallery_1', buildingId: 'art_gallery', pos: { x: 76, y: 4.2, z: -23.5 }, baseYaw: -Math.PI * 0.25, sweepHalfAngle: 0.5, sweepSpeed: 0.68, range: 16.5, fovHalfAngle: 0.42 },
  { id: 'cam_gallery_2', buildingId: 'art_gallery', pos: { x: 104, y: 4.2, z: -46.5 }, baseYaw: Math.PI * 0.75, sweepHalfAngle: 0.5, sweepSpeed: 0.72, range: 16.0, fovHalfAngle: 0.42 },
  { id: 'cam_bank_lobby', buildingId: 'bank', pos: { x: 22.0, y: 4.6, z: -100.0 }, baseYaw: Math.PI * 0.26, sweepHalfAngle: 0.58, sweepSpeed: 0.7, range: 20.0, fovHalfAngle: 0.44 },
  { id: 'cam_bank_vault', buildingId: 'bank', pos: { x: -21.0, y: 4.2, z: -119.8 }, baseYaw: -Math.PI * 0.42, sweepHalfAngle: 0.42, sweepSpeed: 0.78, range: 17.5, fovHalfAngle: 0.38 }
];

// Generate 36 bustling randomly-roaming civilians across the sidewalk network!
const CIVILIAN_SPAWNS: NpcSpawnSpec[] = Array.from({ length: 36 }, (_, idx) => {
  const sw = SIDEWALK_WAYPOINTS[(idx * 3 + Math.floor(idx / 7)) % SIDEWALK_WAYPOINTS.length];
  return {
    id: `civ_${idx + 1}`,
    role: 'civilian',
    pos: { x: sw.x + ((idx % 3) - 1) * 1.4, y: 0, z: sw.z + ((Math.floor(idx / 3) % 3) - 1) * 1.2 },
    yaw: (idx * 1.1) % (Math.PI * 2)
  };
});

export const NPC_SPAWNS: NpcSpawnSpec[] = [
  // 10 Clerks across all heist buildings
  { id: 'clerk_store_1', role: 'clerk', buildingId: 'corner_store', pos: { x: -93.5, y: 0, z: 52.5 }, yaw: Math.PI / 2 },
  { id: 'clerk_pharm_1', role: 'clerk', buildingId: 'pharmacy', pos: { x: -100, y: 0, z: -43.2 }, yaw: Math.PI },
  { id: 'clerk_pawn_1', role: 'clerk', buildingId: 'pawn_shop', pos: { x: -16, y: 0, z: 54 }, yaw: Math.PI },
  { id: 'clerk_shell_1', role: 'clerk', buildingId: 'shell_office', pos: { x: 173.2, y: 0, z: 53 }, yaw: Math.PI / 2 },
  { id: 'clerk_jewel_1', role: 'clerk', buildingId: 'jewelry_store', pos: { x: 85, y: 0, z: 53.5 }, yaw: Math.PI },
  { id: 'clerk_jewel_2', role: 'clerk', buildingId: 'jewelry_store', pos: { x: 93, y: 0, z: 53.5 }, yaw: Math.PI },
  { id: 'clerk_gallery_1', role: 'clerk', buildingId: 'art_gallery', pos: { x: 86.5, y: 0, z: -26.5 }, yaw: Math.PI },
  { id: 'clerk_gallery_2', role: 'clerk', buildingId: 'art_gallery', pos: { x: 93.5, y: 0, z: -26.5 }, yaw: Math.PI },
  { id: 'clerk_bank_1', role: 'clerk', buildingId: 'bank', pos: { x: -7.5, y: 0, z: -110.5 }, yaw: Math.PI },
  { id: 'clerk_bank_2', role: 'clerk', buildingId: 'bank', pos: { x: 7.5, y: 0, z: -110.5 }, yaw: Math.PI },

  // 5 Seated Cruiser Officers
  { id: 'cop_driver_1', role: 'police', pos: { x: -140, y: 0, z: -70 }, yaw: -Math.PI / 2, assignedVehicleId: 'police_car_1' },
  { id: 'cop_driver_2', role: 'police', pos: { x: 50, y: 0, z: -161 }, yaw: Math.PI / 2, assignedVehicleId: 'police_car_2' },
  { id: 'cop_driver_3', role: 'police', pos: { x: 140, y: 0, z: 20 }, yaw: Math.PI, assignedVehicleId: 'police_car_3' },
  { id: 'cop_driver_4', role: 'police', pos: { x: -50, y: 0, z: 113 }, yaw: -Math.PI / 2, assignedVehicleId: 'police_car_4' },
  { id: 'cop_driver_5', role: 'police', pos: { x: -50, y: 0, z: -70 }, yaw: 0, assignedVehicleId: 'police_car_5' },

  // 12 Roaming Foot Patrol Police Officers (wander randomly across SIDEWALK_WAYPOINTS!)
  { id: 'cop_foot_nw', role: 'police', pos: { x: -124, y: 0, z: -84 }, yaw: -Math.PI / 2 },
  { id: 'cop_foot_bank_plaza', role: 'police', pos: { x: -36, y: 0, z: -84 }, yaw: -Math.PI / 2 },
  { id: 'cop_foot_ne', role: 'police', pos: { x: 64, y: 0, z: -84 }, yaw: -Math.PI / 2 },
  { id: 'cop_foot_west_mid', role: 'police', pos: { x: -124, y: 0, z: -56 }, yaw: Math.PI },
  { id: 'cop_foot_center_mid', role: 'police', pos: { x: -36, y: 0, z: 6 }, yaw: -Math.PI / 2 },
  { id: 'cop_foot_gallery', role: 'police', pos: { x: 64, y: 0, z: -56 }, yaw: -Math.PI / 2 },
  { id: 'cop_foot_store', role: 'police', pos: { x: -124, y: 0, z: 34 }, yaw: -Math.PI / 2 },
  { id: 'cop_foot_pawn', role: 'police', pos: { x: -36, y: 0, z: 99 }, yaw: -Math.PI / 2 },
  { id: 'cop_foot_jewelry', role: 'police', pos: { x: 64, y: 0, z: 34 }, yaw: -Math.PI / 2 },
  { id: 'cop_foot_docks', role: 'police', pos: { x: 152, y: 0, z: 99 }, yaw: Math.PI / 2 },
  { id: 'cop_foot_casino', role: 'police', pos: { x: -36, y: 0, z: 126 }, yaw: -Math.PI / 2 },
  { id: 'cop_foot_east_hwy', role: 'police', pos: { x: 126, y: 0, z: -146 }, yaw: Math.PI },

  // Girls Bar Cast (VELVET PALM)
  { id: 'cast_reina', role: 'cast', buildingId: 'girls_bar', pos: { x: -97.5, y: 0, z: 90.2 }, yaw: Math.PI },
  { id: 'cast_miyu', role: 'cast', buildingId: 'girls_bar', pos: { x: -93.0, y: 0, z: 90.2 }, yaw: Math.PI },
  { id: 'cast_karen', role: 'cast', buildingId: 'girls_bar', pos: { x: -88.5, y: 0, z: 90.2 }, yaw: Math.PI },

  // 36 Random-Roaming Civilians
  ...CIVILIAN_SPAWNS
];

function wallSegmentToAABB(seg: WallSegment, buildingId: string): AABB {
  const halfT = seg.thickness * 0.5;
  const isGlass = Boolean(seg.isGlass && seg.glassId);
  const dynamicId = seg.dynamicId ?? (isGlass ? seg.glassId : undefined);
  return {
    minX: Math.min(seg.x1, seg.x2) - halfT,
    maxX: Math.max(seg.x1, seg.x2) + halfT,
    minY: 0,
    maxY: seg.height,
    minZ: Math.min(seg.z1, seg.z2) - halfT,
    maxZ: Math.max(seg.z1, seg.z2) + halfT,
    tag: isGlass ? 'glass' : 'wall',
    buildingId,
    ...(dynamicId ? { dynamicId } : {})
  };
}

function makeLayoutRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pointInRect(r: { minX: number; maxX: number; minZ: number; maxZ: number }, x: number, z: number, pad = 0): boolean {
  return x >= r.minX - pad && x <= r.maxX + pad && z >= r.minZ - pad && z <= r.maxZ + pad;
}

function distToSegment(x: number, z: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const denom = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / denom));
  return Math.hypot(x - ax - dx * t, z - az - dz * t);
}

const CITY_DIR_VEC = {
  N: { x: 0, z: -1 },
  S: { x: 0, z: 1 },
  E: { x: 1, z: 0 },
  W: { x: -1, z: 0 }
} as const;

const DECOR_PROP_FACING: Record<string, keyof typeof CITY_DIR_VEC> = {
  police_precinct: 'W',
  palm_towers: 'E',
  west_apts: 'E',
  west_diner: 'E',
  harbor_hotel: 'W',
  alley_shops_c: 'N',
  east_auto: 'N',
  dock_warehouse: 'N',
  west_mid_cafe: 'E',
  west_south_condo: 'E',
  mid_clinic: 'E',
  mid_market_b: 'E',
  east_boutique: 'E',
  east_tower_n: 'W',
  harbor_lofts: 'W',
  west_beach_lounge: 'N',
  east_beach_club: 'N'
};

const CITY_PARKING_RECTS = [{ minX: 151.4, maxX: 158.6, minZ: -141, maxZ: -90 }] as const;
const CITY_GLASS_WALLS = ENTERABLE_BUILDINGS.flatMap((b) => b.walls.filter((w) => w.isGlass));

function isOnRoad(x: number, z: number, pad = 0): boolean {
  return ROAD_RECTS.some((r) => pointInRect(r, x, z, pad));
}

function isNearAnySpawn(x: number, z: number, pad: number): boolean {
  if (Math.hypot(x - PLAYER_SPAWN.pos.x, z - PLAYER_SPAWN.pos.z) < pad) return true;
  if (Math.hypot(x - GETAWAY_CAR_SPAWN.pos.x, z - GETAWAY_CAR_SPAWN.pos.z) < pad) return true;
  if (Math.hypot(x - CASINO_PLAZA_RETURN.pos.x, z - CASINO_PLAZA_RETURN.pos.z) < pad) return true;
  for (const s of POLICE_PRECINCT_SPAWNS) if (Math.hypot(x - s.pos.x, z - s.pos.z) < pad) return true;
  for (const c of INITIAL_PATROL_CRUISERS) if (Math.hypot(x - c.pos.x, z - c.pos.z) < pad) return true;
  for (const c of INITIAL_CIVILIAN_CARS) if (Math.hypot(x - c.pos.x, z - c.pos.z) < pad) return true;
  for (const m of INITIAL_CIVILIAN_MOTORCYCLES) if (Math.hypot(x - m.pos.x, z - m.pos.z) < pad) return true;
  for (const n of NPC_SPAWNS) if (!n.buildingId && Math.hypot(x - n.pos.x, z - n.pos.z) < Math.min(pad, 2.2)) return true;
  return false;
}

function isInQuickStopWalkCorridor(x: number, z: number): boolean {
  return (x >= -123.5 && x <= -118.5 && z >= 21 && z <= 67.5) ||
    (z >= 62.5 && z <= 67.5 && x >= -123.5 && x <= -89);
}

function buildCityExteriorProps(): ExteriorPropSpec[] {
  const props: ExteriorPropSpec[] = [];
  const rnd = makeLayoutRng(6022026);
  const occupied: Array<{ x: number; z: number; r: number }> = [];

  const reserve = (spec: ExteriorPropSpec, r?: number) => {
    props.push(spec);
    if (spec.solid !== false) {
      occupied.push({ x: spec.pos.x, z: spec.pos.z, r: r ?? Math.hypot(spec.size.x, spec.size.z) * 0.5 });
    }
  };

  const overlapsOccupied = (x: number, z: number, pad = 0.5) =>
    occupied.some((o) => Math.hypot(x - o.x, z - o.z) < o.r + pad);

  const isClearProp = (
    x: number,
    z: number,
    opts: {
      roadPad: number;
      buildingPad: number;
      doorPad: number;
      backDoorPad: number;
      glassPad: number;
      swPad: number;
      nodePad: number;
      spawnPad: number;
      selfPad?: number;
      skipParking?: boolean;
      skipQuickStop?: boolean;
      skipBuildings?: boolean;
    }
  ): boolean => {
    if (x < WORLD_BOUNDS.minX + 1.5 || x > WORLD_BOUNDS.maxX - 1.5 || z < WORLD_BOUNDS.minZ + 1.5 || z > WORLD_BOUNDS.maxZ - 1.5) {
      return false;
    }
    if (isOnRoad(x, z, opts.roadPad)) return false;
    if (opts.skipParking && CITY_PARKING_RECTS.some((p) => pointInRect(p, x, z, 0.5))) return false;
    if (opts.skipQuickStop && isInQuickStopWalkCorridor(x, z)) return false;
    if (!opts.skipBuildings) {
      for (const b of DECORATIVE_BUILDINGS) if (pointInRect(b.bounds, x, z, opts.buildingPad)) return false;
      for (const b of ENTERABLE_BUILDINGS) if (pointInRect(b.bounds, x, z, opts.buildingPad)) return false;
    }
    for (const b of ENTERABLE_BUILDINGS) {
      const v = CITY_DIR_VEC[b.doorFacing];
      if (distToSegment(x, z, b.doorCenter.x, b.doorCenter.z, b.doorCenter.x + v.x * 11, b.doorCenter.z + v.z * 11) < opts.doorPad) {
        return false;
      }
      if (b.backDoor && Math.hypot(x - b.backDoor.center.x, z - b.backDoor.center.z) < opts.backDoorPad) {
        return false;
      }
    }
    if (opts.glassPad > 0) {
      for (const w of CITY_GLASS_WALLS) {
        if (distToSegment(x, z, w.x1, w.z1, w.x2, w.z2) < opts.glassPad) return false;
      }
    }
    for (const sw of SIDEWALK_WAYPOINTS) if (Math.hypot(x - sw.x, z - sw.z) < opts.swPad) return false;
    for (const n of HEIST_NODES) {
      if (n.buildingId || n.type === 'fence' || n.type === 'fence_premium' || n.type === 'extract_gate' || n.type === 'enter_casino') continue;
      if (Math.hypot(x - n.pos.x, z - n.pos.z) < opts.nodePad) return false;
    }
    if (opts.spawnPad > 0 && isNearAnySpawn(x, z, opts.spawnPad)) return false;
    if (overlapsOccupied(x, z, opts.selfPad ?? 0.45)) return false;
    return true;
  };

  // Fixed hero props (exact coordinates shared with cityBuilder.ts)
  reserve({ id: 'prop_fence_van', kind: 'fence_van', pos: { x: 128, y: 0, z: 134 }, size: { x: 5.4, y: 2.4, z: 2.15 }, yaw: -0.12 }, 2.9);
  reserve({ id: 'prop_fence_booth', kind: 'fence_booth', pos: { x: 18, y: 0, z: 74 }, size: { x: 4.7, y: 2.9, z: 3.1 } }, 2.8);
  reserve({ id: 'prop_tuc_booth', kind: 'tuc_booth', pos: { x: 30, y: 0, z: 136 }, size: { x: 4.2, y: 3.0, z: 3.2 } }, 3.4);
  reserve({ id: 'prop_wanted_board_precinct', kind: 'wanted_board', pos: { x: 154, y: 0, z: -96 }, size: { x: 2.2, y: 2.5, z: 0.55 }, yaw: Math.PI / 2 }, 1.8);
  reserve({ id: 'prop_wanted_board_plaza', kind: 'wanted_board', pos: { x: -34, y: 0, z: 6 }, size: { x: 2.2, y: 2.5, z: 0.55 }, yaw: 0 }, 1.8);
  reserve({ id: 'prop_casino_pillar_w', kind: 'casino_pillar', pos: { x: -4.6, y: 0, z: 129.6 }, size: { x: 1.2, y: 4.2, z: 1.2 } }, 0.9);
  reserve({ id: 'prop_casino_pillar_e', kind: 'casino_pillar', pos: { x: 4.6, y: 0, z: 129.6 }, size: { x: 1.2, y: 4.2, z: 1.2 } }, 0.9);
  reserve({ id: 'prop_gate_west_n', kind: 'gate_pylon', pos: { x: -192, y: 0, z: 10.6 }, size: { x: 1.5, y: 7.4, z: 1.5 } }, 1.1);
  reserve({ id: 'prop_gate_west_s', kind: 'gate_pylon', pos: { x: -192, y: 0, z: 29.4 }, size: { x: 1.5, y: 7.4, z: 1.5 } }, 1.1);
  reserve({ id: 'prop_gate_north_w', kind: 'gate_pylon', pos: { x: -9.4, y: 0, z: -168 }, size: { x: 1.5, y: 7.4, z: 1.5 } }, 1.1);
  reserve({ id: 'prop_gate_north_e', kind: 'gate_pylon', pos: { x: 9.4, y: 0, z: -168 }, size: { x: 1.5, y: 7.4, z: 1.5 } }, 1.1);

  // Decorative-building front planters (never in front of enterable glass storefronts)
  let planterSeq = 0;
  for (const b of DECORATIVE_BUILDINGS) {
    if (b.bounds.minZ > 122) continue;
    const dir = DECOR_PROP_FACING[b.id] ?? 'S';
    const v = CITY_DIR_VEC[dir];
    const cx = (b.bounds.minX + b.bounds.maxX) * 0.5;
    const cz = (b.bounds.minZ + b.bounds.maxZ) * 0.5;
    const fx = v.x === 0 ? cx : v.x > 0 ? b.bounds.maxX : b.bounds.minX;
    const fz = v.z === 0 ? cz : v.z > 0 ? b.bounds.maxZ : b.bounds.minZ;
    const fLen = v.x === 0 ? b.bounds.maxX - b.bounds.minX : b.bounds.maxZ - b.bounds.minZ;
    const alongX = v.x === 0;
    const len = Math.min(4.6, fLen * 0.2);
    for (const s of [-1, 1]) {
      const o = s * Math.max(4.6, fLen * 0.32);
      const px = fx + v.x * 1.5 + (alongX ? o : 0);
      const pz = fz + v.z * 1.5 + (alongX ? 0 : o);
      if (isOnRoad(px, pz, 0.8)) continue;
      if (isInQuickStopWalkCorridor(px, pz)) continue;
      if (SIDEWALK_WAYPOINTS.some((sw) => Math.hypot(px - sw.x, pz - sw.z) < 2.0)) continue;
      if (HEIST_NODES.some((n) => Math.hypot(px - n.pos.x, pz - n.pos.z) < 3.0)) continue;
      if (CITY_GLASS_WALLS.some((w) => distToSegment(px, pz, w.x1, w.z1, w.x2, w.z2) < 4.0)) continue;
      if (isNearAnySpawn(px, pz, 2.5)) continue;
      if (overlapsOccupied(px, pz, len * 0.5 + 0.3)) continue;
      reserve({
        id: `prop_planter_${planterSeq++}`,
        kind: 'planter',
        pos: { x: px, y: 0, z: pz },
        size: { x: alongX ? len : 0.8, y: 0.85, z: alongX ? 0.8 : len }
      }, len * 0.5 + 0.2);
    }
  }

  // Traffic signals at intersection corners
  const nsRoads = ROAD_RECTS.filter((r) => r.orientation === 'NS');
  const ewRoads = ROAD_RECTS.filter((r) => r.orientation === 'EW');
  let signalSeq = 0;
  const trySignal = (x: number, z: number, dx: number, dz: number) => {
    if (!isClearProp(x, z, {
      roadPad: 0.4,
      buildingPad: 1.0,
      doorPad: 3.8,
      backDoorPad: 2.8,
      glassPad: 4.0,
      swPad: 1.8,
      nodePad: 2.5,
      spawnPad: 2.5,
      selfPad: 0.5,
      skipParking: true,
      skipQuickStop: true
    })) return;
    reserve({
      id: `prop_signal_${signalSeq++}`,
      kind: 'signal',
      pos: { x, y: 0, z },
      size: { x: 0.42, y: 5.8, z: 0.42 },
      dir: { x: dx, z: dz }
    }, 0.5);
  };
  for (const v of nsRoads) for (const e of ewRoads) {
    trySignal(v.maxX + 1, e.maxZ + 1, -1, 0);
    trySignal(v.minX - 1, e.minZ - 1, 1, 0);
  }

  // Streetlamps alternating along roads
  let lampSeq = 0;
  const tryLamp = (x: number, z: number, dx: number, dz: number) => {
    if (Math.hypot(x - 128, z - 134) < 5.2 || Math.hypot(x - 18, z - 74) < 4.5 || Math.hypot(x, z - 128) < 6.0) return;
    if (!isClearProp(x, z, {
      roadPad: 0.4,
      buildingPad: 1.0,
      doorPad: 3.8,
      backDoorPad: 2.8,
      glassPad: 4.0,
      swPad: 1.8,
      nodePad: 2.5,
      spawnPad: 2.5,
      selfPad: 0.55,
      skipParking: true,
      skipQuickStop: true
    })) return;
    reserve({
      id: `prop_lamp_${lampSeq++}`,
      kind: 'lamp',
      pos: { x, y: 0, z },
      size: { x: 0.44, y: 6.6, z: 0.44 },
      dir: { x: dx, z: dz }
    }, 0.55);
  };
  for (const r of ROAD_RECTS) {
    const ns = r.orientation === 'NS';
    const a0 = ns ? r.minZ : r.minX;
    const a1 = ns ? r.maxZ : r.maxX;
    let flip = false;
    for (let a = a0 + 11; a < a1 - 4; a += 23) {
      flip = !flip;
      if (ns) tryLamp(flip ? r.minX - 0.9 : r.maxX + 0.9, a, flip ? 1 : -1, 0);
      else tryLamp(a, flip ? r.minZ - 0.9 : r.maxZ + 0.9, 0, flip ? 1 : -1);
    }
  }

  // Promenade benches facing the sea
  let benchSeq = 0;
  for (let x = -196; x <= 104; x += 20) {
    if (Math.abs(x) < 10) continue;
    if (!isClearProp(x, 131.6, {
      roadPad: 0.6,
      buildingPad: 0.9,
      doorPad: 3.4,
      backDoorPad: 2.8,
      glassPad: 3.5,
      swPad: 1.8,
      nodePad: 2.8,
      spawnPad: 2.8,
      selfPad: 1.0,
      skipParking: true,
      skipQuickStop: true
    })) continue;
    reserve({
      id: `prop_bench_${benchSeq++}`,
      kind: 'bench',
      pos: { x, y: 0, z: 131.6 },
      size: { x: 1.9, y: 0.95, z: 0.6 },
      yaw: 0
    }, 1.15);
  }

  // Promenade bollards with beach stair gaps every 24m
  let bollardSeq = 0;
  for (let x = -206; x < 108 - 2; x += 4) {
    if (Math.abs(x) < 12) continue;
    if (((x + 206) % 24) === 0 || ((x + 206) % 24) === 4) continue;
    if (DECORATIVE_BUILDINGS.some((b) => pointInRect(b.bounds, x, 133.2, 1.0))) continue;
    if (overlapsOccupied(x, 133.2, 0.55)) continue;
    if (SIDEWALK_WAYPOINTS.some((sw) => Math.hypot(x - sw.x, 133.2 - sw.z) < 1.5)) continue;
    reserve({
      id: `prop_bollard_${bollardSeq++}`,
      kind: 'bollard',
      pos: { x, y: 0, z: 133.2 },
      size: { x: 0.34, y: 0.85, z: 0.34 }
    }, 0.45);
  }

  // Palm tree trunks (coastal double row, avenue kerbs, beach palms)
  let palmSeq = 0;
  const tryPalm = (x: number, z: number) => {
    if (Math.hypot(x - 128, z - 134) < 6.2 || Math.hypot(x - 18, z - 74) < 5.5 || Math.hypot(x, z - 128) < 7.0) return;
    if (Math.hypot(x + 192, z - 20) < 12 || Math.hypot(x, z + 168) < 12) return;
    if (!isClearProp(x, z, {
      roadPad: 1.1,
      buildingPad: 2.0,
      doorPad: 4.5,
      backDoorPad: 3.2,
      glassPad: 4.5,
      swPad: 2.0,
      nodePad: 3.2,
      spawnPad: 4.0,
      selfPad: 0.9,
      skipParking: true,
      skipQuickStop: true
    })) return;
    reserve({
      id: `prop_palm_${palmSeq++}`,
      kind: 'palm',
      pos: { x, y: 0, z },
      size: { x: 0.56, y: 6.2, z: 0.56 }
    }, 0.85);
  };
  for (let x = WORLD_BOUNDS.minX + 6; x <= WORLD_BOUNDS.maxX - 6; x += 13) {
    tryPalm(x, 121.6);
    tryPalm(x + 6.5, 104.6);
  }
  for (const r of ROAD_RECTS) {
    if (r.id === 'coastal_blvd') continue;
    const ns = r.orientation === 'NS';
    const end = ns ? 100 : r.maxX;
    let flip = r.id.length % 2 === 0;
    for (let a = (ns ? r.minZ : r.minX) + 22; a < end; a += 25) {
      flip = !flip;
      const across = flip ? (ns ? r.minX : r.minZ) - 1.7 : (ns ? r.maxX : r.maxZ) + 1.7;
      tryPalm(ns ? across : a, ns ? a : across);
    }
  }
  for (let i = 0; i < 22; i++) {
    const x = -196 + i * 13.6 + rnd() * 5;
    if (Math.abs(x) > 12 && x < 104) tryPalm(x, 137 + rnd() * 9);
  }

  return props;
}

export const CITY_EXTERIOR_PROPS: ExteriorPropSpec[] = buildCityExteriorProps();

function getLayoutForMap(map: MapId) {
  if (map === 'home') return HOME_LAYOUT;
  if (map === 'casino') return CASINO_LAYOUT;
  return CITY_LAYOUT;
}

export function buildStaticColliders(map: MapId = 'city'): AABB[] {
  const layout = getLayoutForMap(map);
  const colliders: AABB[] = [];

  for (const b of layout.enterableBuildings) {
    for (const wall of b.walls) {
      colliders.push(wallSegmentToAABB(wall, b.id));
    }
    for (const prop of b.interiorProps) {
      if (!prop.solid) continue;
      colliders.push({
        minX: prop.pos.x - prop.size.x * 0.5,
        maxX: prop.pos.x + prop.size.x * 0.5,
        minY: prop.pos.y - prop.size.y * 0.5,
        maxY: prop.pos.y + prop.size.y * 0.5,
        minZ: prop.pos.z - prop.size.z * 0.5,
        maxZ: prop.pos.z + prop.size.z * 0.5,
        tag: 'prop',
        buildingId: b.id
      });
    }
    if (b.vaultDoor) {
      const vd = b.vaultDoor;
      colliders.push({
        minX: vd.center.x - vd.width * 0.5,
        maxX: vd.center.x + vd.width * 0.5,
        minY: 0,
        maxY: b.height,
        minZ: vd.center.z - vd.thickness * 0.5,
        maxZ: vd.center.z + vd.thickness * 0.5,
        tag: 'vault_door',
        buildingId: b.id,
        dynamicId: vd.id
      });
    }
    if (b.backDoor) {
      const bd = b.backDoor;
      colliders.push({
        minX: bd.center.x - bd.width * 0.5,
        maxX: bd.center.x + bd.width * 0.5,
        minY: 0,
        maxY: b.height,
        minZ: bd.center.z - bd.thickness * 0.5,
        maxZ: bd.center.z + bd.thickness * 0.5,
        tag: 'back_door',
        buildingId: b.id,
        dynamicId: bd.id
      });
    }
  }

  for (const d of layout.decorativeBuildings) {
    colliders.push({
      minX: d.bounds.minX,
      maxX: d.bounds.maxX,
      minY: 0,
      maxY: d.height,
      minZ: d.bounds.minZ,
      maxZ: d.bounds.maxZ,
      tag: 'building',
      buildingId: d.id
    });
  }

  if (map === 'home') {
    const bar = HOME_BARRICADE_SPEC;
    colliders.push({
      minX: bar.minX,
      maxX: bar.maxX,
      minY: 0,
      maxY: bar.height,
      minZ: bar.minZ,
      maxZ: bar.maxZ,
      tag: 'barricade',
      dynamicId: bar.id
    });
    for (const p of HOME_DYNAMIC_PROPS) {
      colliders.push({
        minX: p.minX,
        maxX: p.maxX,
        minY: p.minY,
        maxY: p.maxY,
        minZ: p.minZ,
        maxZ: p.maxZ,
        tag: 'prop',
        buildingId: 'home_house',
        dynamicId: `upgrade:${p.upgradeId}`
      });
    }
  }

  if (map === 'city') {
    for (const p of CITY_EXTERIOR_PROPS) {
      if (p.solid === false) continue;
      colliders.push({
        minX: p.pos.x - p.size.x * 0.5,
        maxX: p.pos.x + p.size.x * 0.5,
        minY: 0,
        maxY: p.size.y,
        minZ: p.pos.z - p.size.z * 0.5,
        maxZ: p.pos.z + p.size.z * 0.5,
        tag: 'prop'
      });
    }
  }

  const wb = layout.worldBounds;
  const t = 4;
  colliders.push(
    { minX: wb.minX - t, maxX: wb.minX, minY: 0, maxY: 24, minZ: wb.minZ - t, maxZ: wb.maxZ + t, tag: 'boundary' },
    { minX: wb.maxX, maxX: wb.maxX + t, minY: 0, maxY: 24, minZ: wb.minZ - t, maxZ: wb.maxZ + t, tag: 'boundary' },
    { minX: wb.minX - t, maxX: wb.maxX + t, minY: 0, maxY: 24, minZ: wb.minZ - t, maxZ: wb.minZ, tag: 'boundary' },
    { minX: wb.minX - t, maxX: wb.maxX + t, minY: 0, maxY: 24, minZ: wb.maxZ, maxZ: wb.maxZ + t, tag: 'boundary' }
  );

  return colliders;
}

export function getBuildingAt(x: number, z: number, map: MapId = 'city'): EnterableBuildingId | null {
  const list = getLayoutForMap(map).enterableBuildings;
  for (const b of list) {
    if (x >= b.bounds.minX && x <= b.bounds.maxX && z >= b.bounds.minZ && z <= b.bounds.maxZ) {
      return b.id;
    }
  }
  return null;
}

export function getBuildingWallSegments(buildingId: EnterableBuildingId, map: MapId = 'city'): WallSegment[] {
  const list = getLayoutForMap(map).enterableBuildings;
  const found = list.find(b => b.id === buildingId);
  return found ? found.walls : [];
}

export const CITY_LAYOUT = {
  worldBounds: WORLD_BOUNDS,
  playerSpawn: PLAYER_SPAWN,
  getawayCarSpawn: GETAWAY_CAR_SPAWN,
  casinoPlazaReturn: CASINO_PLAZA_RETURN,
  policePrecinctSpawns: POLICE_PRECINCT_SPAWNS,
  initialPatrolCruisers: INITIAL_PATROL_CRUISERS,
  initialCivilianCars: INITIAL_CIVILIAN_CARS,
  initialCivilianMotorcycles: INITIAL_CIVILIAN_MOTORCYCLES,
  roads: ROAD_RECTS,
  roadWaypoints: ROAD_WAYPOINTS,
  sidewalkWaypoints: SIDEWALK_WAYPOINTS,
  enterableBuildings: ENTERABLE_BUILDINGS,
  decorativeBuildings: DECORATIVE_BUILDINGS,
  heistNodes: HEIST_NODES,
  securityCameras: SECURITY_CAMERAS,
  npcSpawns: NPC_SPAWNS,
  exteriorProps: CITY_EXTERIOR_PROPS
} as const;
