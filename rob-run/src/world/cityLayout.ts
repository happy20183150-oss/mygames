import type {
  AABB,
  DecorativeBuildingSpec,
  EnterableBuildingId,
  EnterableBuildingSpec,
  HeistNodeSpec,
  MapId,
  NpcSpawnSpec,
  RoadRect,
  SecurityCameraSpec,
  Vec3,
  WallSegment,
  WaypointNode
} from '../types/contracts';

/* ============================================================================
 * MAP 1: HOME SAFEHOUSE & GARAGE (Preparation Only — No Laundering!)
 * Playable: X in [-22, 22], Z in [-18, 18]
 * ============================================================================ */

export const HOME_WORLD_BOUNDS = {
  minX: -22,
  maxX: 22,
  minZ: -18,
  maxZ: 18
} as const;

export const HOME_PLAYER_SPAWN = {
  pos: { x: -6, y: 0, z: -1 } as Vec3,
  yaw: 0.4
};

export const HOME_CAR_SPAWN = {
  pos: { x: 8, y: 0, z: -2.5 } as Vec3,
  /** Math.PI faces +Z (South) straight out the open garage bay. */
  yaw: Math.PI
};

const HOME_HOUSE_WALLS: WallSegment[] = [
  // North exterior wall
  { x1: -14, z1: -10, x2: 14, z2: -10, height: 4.4, thickness: 0.5, hasWindow: true },
  // West exterior wall
  { x1: -14, z1: -10, x2: -14, z2: 4, height: 4.4, thickness: 0.5, hasWindow: true },
  // East exterior wall
  { x1: 14, z1: -10, x2: 14, z2: 4, height: 4.4, thickness: 0.5, hasWindow: true },
  // South exterior wall: living-room door X in [-8, -4], garage bay X in [4, 12]
  { x1: -14, z1: 4, x2: -8, z2: 4, height: 4.4, thickness: 0.5, hasWindow: true },
  { x1: -4, z1: 4, x2: 4, z2: 4, height: 4.4, thickness: 0.5 },
  { x1: 12, z1: 4, x2: 14, z2: 4, height: 4.4, thickness: 0.5 },
  // Interior wall separating Living Room and Garage (full height, doorway Z in [-5, -1])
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
    floorColor: 0xb99d79,
    wallColor: 0xefe2cc,
    accentColor: 0xd46a43,
    roofColor: 0x6f4a3a,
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
    label: '闇市場ノートPC (装備・武器購入)',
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
    label: 'ガレージ整備台 (逃走車アップグレード)',
    itemName: 'ガレージ整備台',
    value: 0,
    weight: 0,
    durationSec: 0,
    requiresMask: false,
    alarmRisk: 0
  },
  {
    id: 'home_depart',
    type: 'depart_city',
    pos: { x: 8, y: 0, z: 6.2 },
    radius: 4.2,
    label: 'Looty Bayへ出撃 (街マップへ)',
    itemName: '街へ出撃',
    value: 0,
    weight: 0,
    durationSec: 0,
    requiresMask: false,
    alarmRisk: 0
  }
];

export const HOME_LAYOUT = {
  worldBounds: HOME_WORLD_BOUNDS,
  playerSpawn: HOME_PLAYER_SPAWN,
  getawayCarSpawn: HOME_CAR_SPAWN,
  roads: [{ id: 'home_driveway', minX: 4, maxX: 12, minZ: 4, maxZ: 18, orientation: 'NS' }] as RoadRect[],
  enterableBuildings: HOME_ENTERABLE_BUILDINGS,
  decorativeBuildings: [] as DecorativeBuildingSpec[],
  heistNodes: HOME_HEIST_NODES
} as const;

/* ============================================================================
 * MAP 2: LOOTY BAY CITY (Expanded 420m × 360m Open World)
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
  /** -Math.PI / 2 faces +X (East) straight down Midtown St. */
  yaw: -Math.PI / 2
};

export const GETAWAY_CAR_SPAWN = {
  pos: { x: -178, y: 0, z: 20 } as Vec3,
  yaw: -Math.PI / 2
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
  { id: 'police_car_4', pos: { x: -50, y: 0, z: 113 }, yaw: -Math.PI / 2, startWaypoint: 'wp_c_3' }
];

export const ROAD_RECTS: RoadRect[] = [
  // North-South Avenues (14m wide)
  { id: 'west_blvd', minX: -147, maxX: -133, minZ: -168, maxZ: 120, orientation: 'NS' },
  { id: 'market_st', minX: -57, maxX: -43, minZ: -168, maxZ: 120, orientation: 'NS' },
  { id: 'bayview_ave', minX: 43, maxX: 57, minZ: -168, maxZ: 120, orientation: 'NS' },
  { id: 'harbor_dr', minX: 133, maxX: 147, minZ: -168, maxZ: 120, orientation: 'NS' },
  // East-West Boulevards (14m wide)
  { id: 'north_hwy', minX: -195, maxX: 195, minZ: -168, maxZ: -154, orientation: 'EW' },
  { id: 'uptown_ave', minX: -195, maxX: 195, minZ: -77, maxZ: -63, orientation: 'EW' },
  { id: 'midtown_st', minX: -195, maxX: 195, minZ: 13, maxZ: 27, orientation: 'EW' },
  { id: 'coastal_blvd', minX: -195, maxX: 195, minZ: 106, maxZ: 120, orientation: 'EW' }
];

export const ROAD_WAYPOINTS: WaypointNode[] = [
  // Row N: z = -161
  { id: 'wp_n_w', x: -186, z: -161, neighbors: ['wp_n_1'] },
  { id: 'wp_n_1', x: -140, z: -161, neighbors: ['wp_n_w', 'wp_n_2', 'wp_u_1'] },
  { id: 'wp_n_2', x: -50, z: -161, neighbors: ['wp_n_1', 'wp_n_3', 'wp_u_2'] },
  { id: 'wp_n_3', x: 50, z: -161, neighbors: ['wp_n_2', 'wp_n_4', 'wp_u_3'] },
  { id: 'wp_n_4', x: 140, z: -161, neighbors: ['wp_n_3', 'wp_n_e', 'wp_u_4'] },
  { id: 'wp_n_e', x: 186, z: -161, neighbors: ['wp_n_4'] },
  // Row U: z = -70
  { id: 'wp_u_w', x: -186, z: -70, neighbors: ['wp_u_1'] },
  { id: 'wp_u_1', x: -140, z: -70, neighbors: ['wp_u_w', 'wp_n_1', 'wp_u_2', 'wp_m_1'] },
  { id: 'wp_u_2', x: -50, z: -70, neighbors: ['wp_u_1', 'wp_n_2', 'wp_u_3', 'wp_m_2'] },
  { id: 'wp_u_3', x: 50, z: -70, neighbors: ['wp_u_2', 'wp_n_3', 'wp_u_4', 'wp_m_3'] },
  { id: 'wp_u_4', x: 140, z: -70, neighbors: ['wp_u_3', 'wp_n_4', 'wp_u_e', 'wp_m_4'] },
  { id: 'wp_u_e', x: 186, z: -70, neighbors: ['wp_u_4'] },
  // Row M: z = 20
  { id: 'wp_m_w', x: -186, z: 20, neighbors: ['wp_m_1'] },
  { id: 'wp_m_1', x: -140, z: 20, neighbors: ['wp_m_w', 'wp_u_1', 'wp_m_2', 'wp_c_1'] },
  { id: 'wp_m_2', x: -50, z: 20, neighbors: ['wp_m_1', 'wp_u_2', 'wp_m_3', 'wp_c_2'] },
  { id: 'wp_m_3', x: 50, z: 20, neighbors: ['wp_m_2', 'wp_u_3', 'wp_m_4', 'wp_c_3'] },
  { id: 'wp_m_4', x: 140, z: 20, neighbors: ['wp_m_3', 'wp_u_4', 'wp_m_e', 'wp_c_4'] },
  { id: 'wp_m_e', x: 186, z: 20, neighbors: ['wp_m_4'] },
  // Row C: z = 113
  { id: 'wp_c_w', x: -186, z: 113, neighbors: ['wp_c_1'] },
  { id: 'wp_c_1', x: -140, z: 113, neighbors: ['wp_c_w', 'wp_m_1', 'wp_c_2'] },
  { id: 'wp_c_2', x: -50, z: 113, neighbors: ['wp_c_1', 'wp_m_2', 'wp_c_3'] },
  { id: 'wp_c_3', x: 50, z: 113, neighbors: ['wp_c_2', 'wp_m_3', 'wp_c_4'] },
  { id: 'wp_c_4', x: 140, z: 113, neighbors: ['wp_c_3', 'wp_m_4', 'wp_c_e'] },
  { id: 'wp_c_e', x: 186, z: 113, neighbors: ['wp_c_4'] }
];

/* Enterable City Buildings — ALL interior partition walls are FULL CEILING HEIGHT! */

const CORNER_STORE_WALLS: WallSegment[] = [
  // North wall split around back door X in [-103.3, -100.7]
  { x1: -112, z1: 44, x2: -103.3, z2: 44, height: 4.8, thickness: 0.5 },
  { x1: -100.7, z1: 44, x2: -90, z2: 44, height: 4.8, thickness: 0.5 },
  { x1: -112, z1: 44, x2: -112, z2: 62, height: 4.8, thickness: 0.5 },
  { x1: -90, z1: 44, x2: -90, z2: 62, height: 4.8, thickness: 0.5, hasWindow: true },
  // South wall split around doorway X in [-103, -99]
  { x1: -112, z1: 62, x2: -103, z2: 62, height: 4.8, thickness: 0.5, isGlass: true, glassId: 'glass_corner_store_0' },
  { x1: -99, z1: 62, x2: -90, z2: 62, height: 4.8, thickness: 0.5, isGlass: true, glassId: 'glass_corner_store_1' }
];

const PHARMACY_WALLS: WallSegment[] = [
  // North wall split around back door X in [-108.3, -105.7]
  { x1: -112, z1: -46, x2: -108.3, z2: -46, height: 5.0, thickness: 0.5 },
  { x1: -105.7, z1: -46, x2: -88, z2: -46, height: 5.0, thickness: 0.5 },
  { x1: -112, z1: -46, x2: -112, z2: -26, height: 5.0, thickness: 0.5, hasWindow: true },
  { x1: -88, z1: -46, x2: -88, z2: -26, height: 5.0, thickness: 0.5, hasWindow: true },
  // South wall split around doorway X in [-102, -98]
  { x1: -112, z1: -26, x2: -102, z2: -26, height: 5.0, thickness: 0.5, isGlass: true, glassId: 'glass_pharmacy_0' },
  { x1: -98, z1: -26, x2: -88, z2: -26, height: 5.0, thickness: 0.5, isGlass: true, glassId: 'glass_pharmacy_1' },
  // Full-height back dispensary wall at Z = -37, doorway X in [-102, -98]
  { x1: -112, z1: -37, x2: -102, z2: -37, height: 5.0, thickness: 0.45 },
  { x1: -98, z1: -37, x2: -88, z2: -37, height: 5.0, thickness: 0.45 }
];

const PAWN_SHOP_WALLS: WallSegment[] = [
  // North wall split around back door X in [-15.3, -12.7]
  { x1: -30, z1: 44, x2: -15.3, z2: 44, height: 5.0, thickness: 0.5 },
  { x1: -12.7, z1: 44, x2: -6, z2: 44, height: 5.0, thickness: 0.5 },
  { x1: -30, z1: 44, x2: -30, z2: 64, height: 5.0, thickness: 0.5, hasWindow: true },
  { x1: -6, z1: 44, x2: -6, z2: 64, height: 5.0, thickness: 0.5, hasWindow: true },
  // South wall split around doorway X in [-20, -16]
  { x1: -30, z1: 64, x2: -20, z2: 64, height: 5.0, thickness: 0.5, isGlass: true, glassId: 'glass_pawn_shop_0' },
  { x1: -16, z1: 64, x2: -6, z2: 64, height: 5.0, thickness: 0.5, isGlass: true, glassId: 'glass_pawn_shop_1' },
  // Full-height back office wall at Z = 51, doorway X in [-20, -16]
  { x1: -30, z1: 51, x2: -20, z2: 51, height: 5.0, thickness: 0.45 },
  { x1: -16, z1: 51, x2: -6, z2: 51, height: 5.0, thickness: 0.45 }
];

const JEWELRY_STORE_WALLS: WallSegment[] = [
  // North wall split around back door X in [80.7, 83.3]
  { x1: 76, z1: 44, x2: 80.7, z2: 44, height: 5.2, thickness: 0.5 },
  { x1: 83.3, z1: 44, x2: 102, z2: 44, height: 5.2, thickness: 0.5 },
  { x1: 76, z1: 44, x2: 76, z2: 64, height: 5.2, thickness: 0.5, hasWindow: true },
  { x1: 102, z1: 44, x2: 102, z2: 64, height: 5.2, thickness: 0.5, hasWindow: true },
  // South wall split around doorway X in [87, 91]
  { x1: 76, z1: 64, x2: 87, z2: 64, height: 5.2, thickness: 0.5, isGlass: true, glassId: 'glass_jewelry_store_0' },
  { x1: 91, z1: 64, x2: 102, z2: 64, height: 5.2, thickness: 0.5, isGlass: true, glassId: 'glass_jewelry_store_1' },
  // FULL-HEIGHT interior back-room wall at Z = 50.5 (clips camera LOS completely!)
  { x1: 76, z1: 50.5, x2: 86, z2: 50.5, height: 5.2, thickness: 0.48 },
  { x1: 92, z1: 50.5, x2: 102, z2: 50.5, height: 5.2, thickness: 0.48 }
];

const ART_GALLERY_WALLS: WallSegment[] = [
  // North wall split around back door X in [77.7, 80.3]
  { x1: 74, z1: -48, x2: 77.7, z2: -48, height: 6.2, thickness: 0.55 },
  { x1: 80.3, z1: -48, x2: 106, z2: -48, height: 6.2, thickness: 0.55 },
  { x1: 74, z1: -48, x2: 74, z2: -22, height: 6.2, thickness: 0.55, hasWindow: true },
  { x1: 106, z1: -48, x2: 106, z2: -22, height: 6.2, thickness: 0.55, hasWindow: true },
  // South wall split around grand entrance X in [87.5, 92.5]
  { x1: 74, z1: -22, x2: 87.5, z2: -22, height: 6.2, thickness: 0.55, isGlass: true, glassId: 'glass_art_gallery_0' },
  { x1: 92.5, z1: -22, x2: 106, z2: -22, height: 6.2, thickness: 0.55, isGlass: true, glassId: 'glass_art_gallery_1' },
  // Full-height museum hall partition at Z = -35 with West [78..83] and East [97..102] archways
  { x1: 74, z1: -35, x2: 78, z2: -35, height: 6.2, thickness: 0.5 },
  { x1: 83, z1: -35, x2: 97, z2: -35, height: 6.2, thickness: 0.5 },
  { x1: 102, z1: -35, x2: 106, z2: -35, height: 6.2, thickness: 0.5 }
];

const BANK_WALLS: WallSegment[] = [
  // Outer North wall split around rear service back door X in [16.7, 19.3]
  { x1: -24, z1: -138, x2: 16.7, z2: -138, height: 7.2, thickness: 0.65 },
  { x1: 19.3, z1: -138, x2: 24, z2: -138, height: 7.2, thickness: 0.65 },
  { x1: -24, z1: -138, x2: -24, z2: -98, height: 7.2, thickness: 0.65, hasWindow: true },
  { x1: 24, z1: -138, x2: 24, z2: -98, height: 7.2, thickness: 0.65, hasWindow: true },
  // South grand entrance X in [-3, 3]
  { x1: -24, z1: -98, x2: -3, z2: -98, height: 7.2, thickness: 0.65, isGlass: true, glassId: 'glass_bank_0' },
  { x1: 3, z1: -98, x2: 24, z2: -98, height: 7.2, thickness: 0.65, isGlass: true, glassId: 'glass_bank_1' },
  // FULL-HEIGHT interior security partition at Z = -118 (hallway X in [-2.8, 2.8])
  { x1: -24, z1: -118, x2: -2.8, z2: -118, height: 7.2, thickness: 0.55 },
  { x1: 2.8, z1: -118, x2: 24, z2: -118, height: 7.2, thickness: 0.55 },
  // FULL-HEIGHT Vault outer walls enclosing X in [-12, 12], Z in [-136, -122]
  { x1: -12, z1: -136, x2: 12, z2: -136, height: 7.2, thickness: 0.65 },
  { x1: -12, z1: -136, x2: -12, z2: -122, height: 7.2, thickness: 0.65 },
  { x1: 12, z1: -136, x2: 12, z2: -122, height: 7.2, thickness: 0.65 },
  // Vault South wall split around vault door X in [-2.4, 2.4]
  { x1: -12, z1: -122, x2: -2.4, z2: -122, height: 7.2, thickness: 0.65 },
  { x1: 2.4, z1: -122, x2: 12, z2: -122, height: 7.2, thickness: 0.65 }
];

const LAUNDROMAT_WALLS: WallSegment[] = [
  { x1: -30, z1: -46, x2: -10, z2: -46, height: 4.6, thickness: 0.45 },
  { x1: -30, z1: -46, x2: -30, z2: -28, height: 4.6, thickness: 0.45, hasWindow: true },
  { x1: -10, z1: -46, x2: -10, z2: -28, height: 4.6, thickness: 0.45, hasWindow: true },
  // South doorway X in [-22, -18]
  { x1: -30, z1: -28, x2: -22, z2: -28, height: 4.6, thickness: 0.45, isGlass: true, glassId: 'glass_laundromat_0' },
  { x1: -18, z1: -28, x2: -10, z2: -28, height: 4.6, thickness: 0.45, isGlass: true, glassId: 'glass_laundromat_1' }
];

const SHELL_OFFICE_WALLS: WallSegment[] = [
  { x1: 160, z1: 44, x2: 182, z2: 44, height: 5.0, thickness: 0.5 },
  { x1: 182, z1: 44, x2: 182, z2: 62, height: 5.0, thickness: 0.5, hasWindow: true },
  { x1: 160, z1: 62, x2: 182, z2: 62, height: 5.0, thickness: 0.5, hasWindow: true },
  // West doorway Z in [51, 55]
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
      { kind: 'counter', pos: { x: -109, y: 0.55, z: 47.5 }, size: { x: 1.8, y: 1.1, z: 1.8 }, color: 0x434a54, solid: false }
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
    name: 'Looty Bay National Bank (★★★ 中央銀行)',
    displaySign: 'LOOTY BAY BANK',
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
    name: 'Suds & Spin (資金洗浄 15%)',
    displaySign: 'LAUNDROMAT',
    tier: 0,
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
    name: 'Harbor Shell Corp (資金洗浄 5%)',
    displaySign: 'SHELL CORP',
    tier: 0,
    bounds: { minX: 160, maxX: 182, minZ: 44, maxZ: 62 },
    height: 5.0,
    floorColor: 0x334155,
    wallColor: 0xcbd5e1,
    accentColor: 0x10b981,
    roofColor: 0x1e293b,
    doorCenter: { x: 160, y: 0, z: 53 },
    doorFacing: 'W',
    walls: SHELL_OFFICE_WALLS,
    interiorProps: [
      { kind: 'desk', pos: { x: 175.5, y: 0.45, z: 53 }, size: { x: 1.8, y: 0.9, z: 3.8 }, color: 0x1e293b, solid: true },
      { kind: 'pillar', pos: { x: 168, y: 2.5, z: 48 }, size: { x: 0.8, y: 5.0, z: 0.8 }, color: 0x64748b, solid: true },
      { kind: 'pillar', pos: { x: 168, y: 2.5, z: 58 }, size: { x: 0.8, y: 5.0, z: 0.8 }, color: 0x64748b, solid: true }
    ]
  }
];

export const DECORATIVE_BUILDINGS: DecorativeBuildingSpec[] = [
  {
    id: 'police_precinct',
    name: 'Looty Bay Police HQ',
    sign: 'POLICE',
    bounds: { minX: 160, maxX: 194, minZ: -138, maxZ: -98 },
    height: 10.0,
    wallColor: 0xd4dbe3,
    accentColor: 0x1d4ed8,
    roofColor: 0x334155,
    isPolicePrecinct: true
  },
  {
    id: 'palm_towers',
    name: 'Palm Towers',
    sign: 'PALM TOWERS',
    bounds: { minX: -190, maxX: -158, minZ: -138, maxZ: -98 },
    height: 16.0,
    wallColor: 0xe9cfa9,
    accentColor: 0xc26c51,
    roofColor: 0x7c4d3e
  },
  {
    id: 'west_apts',
    name: 'Westside Apartments',
    sign: 'WESTSIDE',
    bounds: { minX: -190, maxX: -158, minZ: -48, maxZ: -20 },
    height: 11.5,
    wallColor: 0xebd7bc,
    accentColor: 0xe07a5f,
    roofColor: 0x6b4f44
  },
  {
    id: 'west_diner',
    name: 'Sunset Diner',
    sign: 'SUNSET DINER',
    bounds: { minX: -190, maxX: -158, minZ: 44, maxZ: 72 },
    height: 5.8,
    wallColor: 0xf5e9d3,
    accentColor: 0xd94848,
    roofColor: 0x475569
  },
  {
    id: 'mid_office_nw',
    name: 'Pacific Commerce',
    sign: 'PACIFIC',
    bounds: { minX: -118, maxX: -72, minZ: -136, maxZ: -100 },
    height: 13.0,
    wallColor: 0xcad3de,
    accentColor: 0x2563eb,
    roofColor: 0x334155
  },
  {
    id: 'mid_shops_s',
    name: 'Midtown Strip',
    sign: 'SHOPS',
    bounds: { minX: -114, maxX: -72, minZ: 76, maxZ: 94 },
    height: 6.0,
    wallColor: 0xf1e5cf,
    accentColor: 0xd97706,
    roofColor: 0x475569
  },
  {
    id: 'alley_shops_c',
    name: 'Central Arcade',
    sign: 'ARCADE',
    bounds: { minX: 6, maxX: 32, minZ: 44, maxZ: 64 },
    height: 7.2,
    wallColor: 0xdcd4c8,
    accentColor: 0xbe123c,
    roofColor: 0x374151
  },
  {
    id: 'uptown_plaza_c',
    name: 'Uptown Plaza',
    sign: 'PLAZA',
    bounds: { minX: 4, maxX: 32, minZ: -48, maxZ: -24 },
    height: 12.5,
    wallColor: 0xe6dfd3,
    accentColor: 0x0d9488,
    roofColor: 0x334155
  },
  {
    id: 'harbor_hotel',
    name: 'Oceanview Resort',
    sign: 'OCEANVIEW',
    bounds: { minX: 160, maxX: 190, minZ: -48, maxZ: -16 },
    height: 17.5,
    wallColor: 0xf2e8d9,
    accentColor: 0x0ea5a4,
    roofColor: 0x475569
  },
  {
    id: 'north_east_condo',
    name: 'Bay Condos',
    sign: 'BAY CONDOS',
    bounds: { minX: 74, maxX: 118, minZ: -136, maxZ: -100 },
    height: 12.0,
    wallColor: 0xe5d3be,
    accentColor: 0xb45309,
    roofColor: 0x57534e
  },
  {
    id: 'east_auto',
    name: 'Harbor Auto',
    sign: 'HARBOR AUTO',
    bounds: { minX: 76, maxX: 118, minZ: 76, maxZ: 94 },
    height: 6.2,
    wallColor: 0xcfd6dc,
    accentColor: 0xe07a24,
    roofColor: 0x3f4b56
  },
  {
    id: 'dock_warehouse',
    name: 'Dock Warehouse',
    sign: 'PIER STORAGE',
    bounds: { minX: 158, maxX: 192, minZ: 132, maxZ: 148 },
    height: 5.5,
    wallColor: 0xb7bcc2,
    accentColor: 0x2f855a,
    roofColor: 0x374151
  }
];

export const HEIST_NODES: HeistNodeSpec[] = [
  // Corner Store (Tangible Goods)
  {
    id: 'store_goods_1',
    type: 'goods_shelf',
    buildingId: 'corner_store',
    pos: { x: -95.5, y: 1.15, z: 54.5 },
    radius: 2.6,
    label: '高級酒コーナー',
    itemName: '高級ウイスキー箱',
    itemCategory: 'consumables',
    value: 1100,
    weight: 6,
    durationSec: 1.8,
    requiresMask: true,
    alarmRisk: 0.2
  },
  {
    id: 'store_goods_2',
    type: 'goods_shelf',
    buildingId: 'corner_store',
    pos: { x: -95.5, y: 1.15, z: 50.2 },
    radius: 2.6,
    label: 'カウンター棚',
    itemName: '輸入タバコカートン',
    itemCategory: 'consumables',
    value: 1000,
    weight: 5,
    durationSec: 1.8,
    requiresMask: true,
    alarmRisk: 0.2
  },
  {
    id: 'store_safe',
    type: 'safe',
    buildingId: 'corner_store',
    pos: { x: -109, y: 1.0, z: 47.5 },
    radius: 2.6,
    label: 'バックヤード金庫',
    itemName: '切手＆金券フォルダ',
    itemCategory: 'consumables',
    value: 3200,
    weight: 8,
    durationSec: 8.0,
    requiresTool: 'lockpick',
    requiresMask: true,
    alarmRisk: 0.35
  },
  // Pharmacy
  {
    id: 'pharm_goods_1',
    type: 'goods_shelf',
    buildingId: 'pharmacy',
    pos: { x: -106, y: 1.1, z: -31.5 },
    radius: 2.6,
    label: 'コスメ展示棚',
    itemName: '高級コスメセット',
    itemCategory: 'medical',
    value: 1800,
    weight: 6,
    durationSec: 1.7,
    requiresMask: true,
    alarmRisk: 0.25
  },
  {
    id: 'pharm_goods_2',
    type: 'goods_shelf',
    buildingId: 'pharmacy',
    pos: { x: -94, y: 1.1, z: -31.5 },
    radius: 2.6,
    label: '調剤棚',
    itemName: '希少鎮痛剤パック',
    itemCategory: 'medical',
    value: 2400,
    weight: 6,
    durationSec: 1.8,
    requiresMask: true,
    alarmRisk: 0.35
  },
  {
    id: 'pharm_safe',
    type: 'safe',
    buildingId: 'pharmacy',
    pos: { x: -100, y: 1.05, z: -41.5 },
    radius: 2.7,
    label: '薬品保管庫',
    itemName: '規制医療キット',
    itemCategory: 'medical',
    value: 4800,
    weight: 9,
    durationSec: 8.0,
    requiresTool: 'lockpick',
    requiresMask: true,
    alarmRisk: 0.45
  },
  // Pawn Shop (Electronics)
  {
    id: 'pawn_case_1',
    type: 'jewelry_case',
    buildingId: 'pawn_shop',
    pos: { x: -24, y: 1.1, z: 57 },
    radius: 2.6,
    label: 'PCショーケース',
    itemName: '最新ゲーミングPC',
    itemCategory: 'electronics',
    value: 2800,
    weight: 8,
    durationSec: 1.6,
    requiresMask: true,
    alarmRisk: 0.35
  },
  {
    id: 'pawn_case_2',
    type: 'jewelry_case',
    buildingId: 'pawn_shop',
    pos: { x: -18, y: 1.1, z: 55.5 },
    radius: 2.6,
    label: 'カメラ展示台',
    itemName: 'ヴィンテージカメラ',
    itemCategory: 'electronics',
    value: 2600,
    weight: 6,
    durationSec: 1.5,
    requiresMask: true,
    alarmRisk: 0.35
  },
  {
    id: 'pawn_case_3',
    type: 'jewelry_case',
    buildingId: 'pawn_shop',
    pos: { x: -12, y: 1.1, z: 57 },
    radius: 2.6,
    label: '音響ケース',
    itemName: '高級オーディオ機器',
    itemCategory: 'electronics',
    value: 2500,
    weight: 7,
    durationSec: 1.5,
    requiresMask: true,
    alarmRisk: 0.35
  },
  {
    id: 'pawn_safe',
    type: 'safe',
    buildingId: 'pawn_shop',
    pos: { x: -24.5, y: 1.05, z: 47.5 },
    radius: 2.7,
    label: '質屋の耐火金庫',
    itemName: '暗号ハードウォレット',
    itemCategory: 'electronics',
    value: 6200,
    weight: 5,
    durationSec: 8.0,
    requiresTool: 'lockpick',
    requiresMask: true,
    alarmRisk: 0.5
  },
  // Jewelry Store
  {
    id: 'breaker_jewelry',
    type: 'breaker_box',
    pos: { x: 75.2, y: 1.3, z: 52 },
    radius: 2.6,
    label: '宝石店ブレーカー (カメラ停止45秒)',
    itemName: 'ブレーカー',
    value: 0,
    weight: 0,
    durationSec: 2.0,
    requiresMask: false,
    alarmRisk: 0
  },
  {
    id: 'jewel_case_1',
    type: 'jewelry_case',
    buildingId: 'jewelry_store',
    pos: { x: 83, y: 1.1, z: 57.2 },
    radius: 2.6,
    label: 'ショーケース #1',
    itemName: 'ダイヤのネックレス',
    itemCategory: 'jewelry',
    value: 3200,
    weight: 5,
    durationSec: 1.5,
    requiresMask: true,
    alarmRisk: 0.4
  },
  {
    id: 'jewel_case_2',
    type: 'jewelry_case',
    buildingId: 'jewelry_store',
    pos: { x: 89, y: 1.1, z: 55.2 },
    radius: 2.6,
    label: '中央ショーケース',
    itemName: 'プラチナ腕時計',
    itemCategory: 'jewelry',
    value: 3600,
    weight: 5,
    durationSec: 1.5,
    requiresMask: true,
    alarmRisk: 0.45
  },
  {
    id: 'jewel_case_3',
    type: 'jewelry_case',
    buildingId: 'jewelry_store',
    pos: { x: 95, y: 1.1, z: 57.2 },
    radius: 2.6,
    label: 'ショーケース #3',
    itemName: 'エメラルドリング',
    itemCategory: 'jewelry',
    value: 3200,
    weight: 4,
    durationSec: 1.5,
    requiresMask: true,
    alarmRisk: 0.4
  },
  {
    id: 'jewel_safe',
    type: 'safe',
    buildingId: 'jewelry_store',
    pos: { x: 89, y: 1.0, z: 46.5 },
    radius: 2.8,
    label: '宝飾店奥金庫',
    itemName: '未加工ダイヤ原石袋',
    itemCategory: 'jewelry',
    value: 7500,
    weight: 10,
    durationSec: 8.0,
    requiresTool: 'lockpick',
    requiresMask: true,
    alarmRisk: 0.55
  },
  // Art Gallery
  {
    id: 'breaker_gallery',
    type: 'breaker_box',
    pos: { x: 106.8, y: 1.3, z: -36 },
    radius: 2.6,
    label: '美術館ブレーカー (カメラ停止45秒)',
    itemName: 'ブレーカー',
    value: 0,
    weight: 0,
    durationSec: 2.0,
    requiresMask: false,
    alarmRisk: 0
  },
  {
    id: 'art_piece_1',
    type: 'art_piece',
    buildingId: 'art_gallery',
    pos: { x: 83, y: 1.25, z: -29 },
    radius: 2.8,
    label: '絵画展示台',
    itemName: '名画「夕暮れの湾」',
    itemCategory: 'art',
    value: 8500,
    weight: 12,
    durationSec: 2.2,
    requiresMask: true,
    alarmRisk: 0.5
  },
  {
    id: 'art_piece_2',
    type: 'art_piece',
    buildingId: 'art_gallery',
    pos: { x: 90, y: 1.25, z: -29 },
    radius: 2.8,
    label: '彫刻台座',
    itemName: '古代ブロンズ像',
    itemCategory: 'art',
    value: 7800,
    weight: 16,
    durationSec: 2.3,
    requiresMask: true,
    alarmRisk: 0.5
  },
  {
    id: 'art_piece_3',
    type: 'art_piece',
    buildingId: 'art_gallery',
    pos: { x: 97, y: 1.25, z: -29 },
    radius: 2.8,
    label: '版画ケース',
    itemName: '現代アート限定版画',
    itemCategory: 'art',
    value: 6400,
    weight: 9,
    durationSec: 2.0,
    requiresMask: true,
    alarmRisk: 0.45
  },
  {
    id: 'gallery_safe',
    type: 'safe',
    buildingId: 'art_gallery',
    pos: { x: 90, y: 1.0, z: -45.5 },
    radius: 2.9,
    label: '館長室の保管庫',
    itemName: '館長室の秘蔵宝石',
    itemCategory: 'art',
    value: 12000,
    weight: 10,
    durationSec: 8.0,
    requiresTool: 'lockpick',
    requiresMask: true,
    alarmRisk: 0.65
  },
  // Bank
  {
    id: 'breaker_bank',
    type: 'breaker_box',
    pos: { x: -24.8, y: 1.3, z: -112 },
    radius: 2.8,
    label: '中央銀行ブレーカー (カメラ停止45秒)',
    itemName: 'ブレーカー',
    value: 0,
    weight: 0,
    durationSec: 2.2,
    requiresMask: false,
    alarmRisk: 0
  },
  {
    id: 'bank_teller_1',
    type: 'register_valuables',
    buildingId: 'bank',
    pos: { x: -11, y: 1.25, z: -108 },
    radius: 2.9,
    label: '貸金庫トレイ (西)',
    itemName: '貸金庫の金貨セット',
    itemCategory: 'bullion',
    value: 3400,
    weight: 9,
    durationSec: 2.0,
    requiresMask: true,
    alarmRisk: 0.5
  },
  {
    id: 'bank_teller_2',
    type: 'register_valuables',
    buildingId: 'bank',
    pos: { x: 11, y: 1.25, z: -108 },
    radius: 2.9,
    label: '貸金庫トレイ (東)',
    itemName: '無記名債券ファイル',
    itemCategory: 'bullion',
    value: 3400,
    weight: 6,
    durationSec: 2.0,
    requiresMask: true,
    alarmRisk: 0.5
  },
  {
    id: 'bank_vault_door',
    type: 'vault_door',
    buildingId: 'bank',
    pos: { x: 0, y: 1.7, z: -122 },
    radius: 3.6,
    label: '中央銀行 大金庫扉',
    itemName: '大金庫扉',
    value: 0,
    weight: 0,
    durationSec: 12.0,
    requiresTool: 'mini_drill',
    requiresMask: true,
    alarmRisk: 1.0
  },
  {
    id: 'bank_gold_1',
    type: 'gold_stack',
    buildingId: 'bank',
    pos: { x: -6.5, y: 1.0, z: -131 },
    radius: 3.0,
    label: '金塊パレット (西)',
    itemName: '純金インゴット箱 (西)',
    itemCategory: 'bullion',
    value: 16500,
    weight: 28,
    durationSec: 2.6,
    requiresMask: true,
    alarmRisk: 0.4
  },
  {
    id: 'bank_gold_2',
    type: 'gold_stack',
    buildingId: 'bank',
    pos: { x: 6.5, y: 1.0, z: -131 },
    radius: 3.0,
    label: '金塊パレット (東)',
    itemName: '純金インゴット箱 (東)',
    itemCategory: 'bullion',
    value: 16500,
    weight: 28,
    durationSec: 2.6,
    requiresMask: true,
    alarmRisk: 0.4
  },
  {
    id: 'bank_bullion',
    type: 'bullion_case',
    buildingId: 'bank',
    pos: { x: 0, y: 1.0, z: -133 },
    radius: 3.0,
    label: '機密ケース台',
    itemName: '機密プラチナ＆ダイヤ箱',
    itemCategory: 'bullion',
    value: 14000,
    weight: 20,
    durationSec: 2.4,
    requiresMask: true,
    alarmRisk: 0.35
  },
  // Locked Silent Back Doors (accessible from rear alleys and inside)
  {
    id: 'backdoor_corner_store',
    type: 'back_door',
    pos: { x: -102, y: 1.3, z: 44 },
    radius: 2.8,
    label: 'コンビニ 裏口 (ピッキング侵入)',
    itemName: '裏口',
    value: 0,
    weight: 0,
    durationSec: 9.0,
    requiresTool: 'lockpick',
    requiresMask: false,
    alarmRisk: 0
  },
  {
    id: 'backdoor_pharmacy',
    type: 'back_door',
    pos: { x: -107, y: 1.3, z: -46 },
    radius: 2.8,
    label: '薬局 裏口 (ピッキング侵入)',
    itemName: '裏口',
    value: 0,
    weight: 0,
    durationSec: 9.0,
    requiresTool: 'lockpick',
    requiresMask: false,
    alarmRisk: 0
  },
  {
    id: 'backdoor_pawn_shop',
    type: 'back_door',
    pos: { x: -14, y: 1.3, z: 44 },
    radius: 2.8,
    label: '電器・質屋 裏口 (ピッキング侵入)',
    itemName: '裏口',
    value: 0,
    weight: 0,
    durationSec: 9.0,
    requiresTool: 'lockpick',
    requiresMask: false,
    alarmRisk: 0
  },
  {
    id: 'backdoor_jewelry_store',
    type: 'back_door',
    pos: { x: 82, y: 1.3, z: 44 },
    radius: 2.8,
    label: '宝石店 裏口 (ピッキング侵入)',
    itemName: '裏口',
    value: 0,
    weight: 0,
    durationSec: 9.0,
    requiresTool: 'lockpick',
    requiresMask: false,
    alarmRisk: 0
  },
  {
    id: 'backdoor_art_gallery',
    type: 'back_door',
    pos: { x: 79, y: 1.3, z: -48 },
    radius: 2.8,
    label: '美術館 裏口 (ピッキング侵入)',
    itemName: '裏口',
    value: 0,
    weight: 0,
    durationSec: 9.0,
    requiresTool: 'lockpick',
    requiresMask: false,
    alarmRisk: 0
  },
  {
    id: 'backdoor_bank',
    type: 'back_door',
    pos: { x: 18, y: 1.3, z: -138 },
    radius: 2.8,
    label: '中央銀行 裏口 (ピッキング侵入)',
    itemName: '裏口',
    value: 0,
    weight: 0,
    durationSec: 9.0,
    requiresTool: 'lockpick',
    requiresMask: false,
    alarmRisk: 0
  },
  // City-Only Laundering Locations (NOT at Home! Mask required, $10,000 per batch!)
  {
    id: 'launder_coin',
    type: 'launder_fast',
    buildingId: 'laundromat',
    pos: { x: -20, y: 1.0, z: -36 },
    radius: 3.2,
    label: 'コインランドリー資金洗浄 (手数料15% / $10,000ずつ)',
    itemName: '資金洗浄',
    value: 0,
    weight: 0,
    durationSec: 3.4,
    requiresMask: true,
    alarmRisk: 0,
    feeRate: 0.15
  },
  {
    id: 'launder_shell',
    type: 'launder_risky',
    buildingId: 'shell_office',
    pos: { x: 175.5, y: 1.0, z: 53 },
    radius: 3.4,
    label: 'フロント企業資金洗浄 (手数料5% / $10,000ずつ)',
    itemName: '大口洗浄',
    value: 0,
    weight: 0,
    durationSec: 4.4,
    requiresMask: true,
    alarmRisk: 0.2,
    feeRate: 0.05
  },
  // Fences (Buy Stolen Goods -> Dirty Cash, Mask required, $10,000 per batch!)
  {
    id: 'fence_van',
    type: 'fence',
    pos: { x: 128, y: 0, z: 134 },
    radius: 5.0,
    label: '埠頭の故買屋バン ($ / 全盗品100% / $10,000ずつ)',
    itemName: '故買屋',
    value: 0,
    weight: 0,
    durationSec: 3.2,
    requiresMask: true,
    alarmRisk: 0
  },
  {
    id: 'fence_alley',
    type: 'fence_premium',
    pos: { x: 18, y: 0, z: 74 },
    radius: 4.5,
    label: '路地裏の闇鑑定商 ($+ / 宝石・美術・電子+15% / $10,000ずつ)',
    itemName: '闇鑑定商',
    value: 0,
    weight: 0,
    durationSec: 3.2,
    requiresMask: true,
    alarmRisk: 0
  },
  // Highway Return Gates (Back to Home Map — No Auto-Laundering!)
  {
    id: 'extract_west',
    type: 'extract_gate',
    pos: { x: -192, y: 0, z: 20 },
    radius: 8.5,
    label: '西ハイウェイ帰還ゲート (おうちへ帰る)',
    itemName: '帰還ゲート',
    value: 0,
    weight: 0,
    durationSec: 0,
    requiresMask: false,
    alarmRisk: 0
  },
  {
    id: 'extract_north',
    type: 'extract_gate',
    pos: { x: 0, y: 0, z: -168 },
    radius: 8.5,
    label: '北ハイウェイ帰還ゲート (おうちへ帰る)',
    itemName: '帰還ゲート',
    value: 0,
    weight: 0,
    durationSec: 0,
    requiresMask: false,
    alarmRisk: 0
  }
];

export const SECURITY_CAMERAS: SecurityCameraSpec[] = [
  {
    id: 'cam_pharmacy',
    buildingId: 'pharmacy',
    pos: { x: -90, y: 3.4, z: -27.5 },
    baseYaw: Math.PI * 0.25,
    sweepHalfAngle: 0.45,
    sweepSpeed: 0.65,
    range: 13.0,
    fovHalfAngle: 0.4
  },
  {
    id: 'cam_pawn',
    buildingId: 'pawn_shop',
    pos: { x: -8, y: 3.4, z: 62.5 },
    baseYaw: Math.PI * 0.22,
    sweepHalfAngle: 0.48,
    sweepSpeed: 0.72,
    range: 14.0,
    fovHalfAngle: 0.4
  },
  {
    id: 'cam_jewelry',
    buildingId: 'jewelry_store',
    pos: { x: 100.5, y: 3.5, z: 52.0 },
    baseYaw: Math.PI * 0.78, // inside showroom, strictly South of Z=50.5 full-height wall
    sweepHalfAngle: 0.52,
    sweepSpeed: 0.75,
    range: 15.0,
    fovHalfAngle: 0.42
  },
  {
    id: 'cam_gallery_1',
    buildingId: 'art_gallery',
    pos: { x: 76, y: 4.2, z: -23.5 },
    baseYaw: -Math.PI * 0.25,
    sweepHalfAngle: 0.5,
    sweepSpeed: 0.68,
    range: 16.5,
    fovHalfAngle: 0.42
  },
  {
    id: 'cam_gallery_2',
    buildingId: 'art_gallery',
    pos: { x: 104, y: 4.2, z: -46.5 },
    baseYaw: Math.PI * 0.75,
    sweepHalfAngle: 0.5,
    sweepSpeed: 0.72,
    range: 16.0,
    fovHalfAngle: 0.42
  },
  {
    id: 'cam_bank_lobby',
    buildingId: 'bank',
    pos: { x: 22.0, y: 4.6, z: -100.0 },
    baseYaw: Math.PI * 0.26,
    sweepHalfAngle: 0.58,
    sweepSpeed: 0.7,
    range: 20.0,
    fovHalfAngle: 0.44
  },
  {
    id: 'cam_bank_vault',
    buildingId: 'bank',
    pos: { x: -21.0, y: 4.2, z: -119.8 },
    baseYaw: -Math.PI * 0.42, // strictly North of Z=-118 full-height security wall
    sweepHalfAngle: 0.42,
    sweepSpeed: 0.78,
    range: 17.5,
    fovHalfAngle: 0.38
  }
];

export const NPC_SPAWNS: NpcSpawnSpec[] = [
  // Clerks (9 across 6 heist buildings — Bank clerks positioned close enough for [Q] shout or sweep!)
  { id: 'clerk_store_1', role: 'clerk', buildingId: 'corner_store', pos: { x: -93.5, y: 0, z: 52.5 }, yaw: Math.PI / 2 },
  { id: 'clerk_pharm_1', role: 'clerk', buildingId: 'pharmacy', pos: { x: -100, y: 0, z: -43.2 }, yaw: Math.PI },
  { id: 'clerk_pawn_1', role: 'clerk', buildingId: 'pawn_shop', pos: { x: -16, y: 0, z: 54 }, yaw: Math.PI },
  { id: 'clerk_jewel_1', role: 'clerk', buildingId: 'jewelry_store', pos: { x: 85, y: 0, z: 53.5 }, yaw: Math.PI },
  { id: 'clerk_jewel_2', role: 'clerk', buildingId: 'jewelry_store', pos: { x: 93, y: 0, z: 53.5 }, yaw: Math.PI },
  { id: 'clerk_gallery_1', role: 'clerk', buildingId: 'art_gallery', pos: { x: 86.5, y: 0, z: -26.5 }, yaw: Math.PI },
  { id: 'clerk_gallery_2', role: 'clerk', buildingId: 'art_gallery', pos: { x: 93.5, y: 0, z: -26.5 }, yaw: Math.PI },
  { id: 'clerk_bank_1', role: 'clerk', buildingId: 'bank', pos: { x: -7.5, y: 0, z: -110.5 }, yaw: Math.PI },
  { id: 'clerk_bank_2', role: 'clerk', buildingId: 'bank', pos: { x: 7.5, y: 0, z: -110.5 }, yaw: Math.PI },

  // Seated Cruiser Officers (1 per initial cruiser — exit & re-enter vehicles dynamically!)
  { id: 'cop_driver_1', role: 'police', pos: { x: -140, y: 0, z: -70 }, yaw: -Math.PI / 2, assignedVehicleId: 'police_car_1' },
  { id: 'cop_driver_2', role: 'police', pos: { x: 50, y: 0, z: -161 }, yaw: Math.PI / 2, assignedVehicleId: 'police_car_2' },
  { id: 'cop_driver_3', role: 'police', pos: { x: 140, y: 0, z: 20 }, yaw: Math.PI, assignedVehicleId: 'police_car_3' },
  { id: 'cop_driver_4', role: 'police', pos: { x: -50, y: 0, z: 113 }, yaw: -Math.PI / 2, assignedVehicleId: 'police_car_4' },

  // 10 Roaming Foot Patrol Police Officers (wide multi-block routes across the 420×360m city!)
  {
    id: 'cop_foot_nw',
    role: 'police',
    pos: { x: -130, y: 0, z: -82 },
    yaw: -Math.PI / 2,
    patrolRoute: [{ x: -130, z: -82 }, { x: -62, z: -82 }, { x: -62, z: -148 }, { x: -130, z: -148 }]
  },
  {
    id: 'cop_foot_bank_plaza',
    role: 'police',
    pos: { x: -32, y: 0, z: -84 },
    yaw: -Math.PI / 2,
    patrolRoute: [{ x: -32, z: -84 }, { x: 32, z: -84 }, { x: 32, z: -92 }, { x: -32, z: -92 }]
  },
  {
    id: 'cop_foot_ne',
    role: 'police',
    pos: { x: 64, y: 0, z: -84 },
    yaw: -Math.PI / 2,
    patrolRoute: [{ x: 64, z: -84 }, { x: 126, z: -84 }, { x: 126, z: -146 }, { x: 64, z: -146 }]
  },
  {
    id: 'cop_foot_west_mid',
    role: 'police',
    pos: { x: -124, y: 0, z: -56 },
    yaw: Math.PI,
    patrolRoute: [{ x: -124, z: -56 }, { x: -64, z: -56 }, { x: -64, z: 4 }, { x: -124, z: 4 }]
  },
  {
    id: 'cop_foot_center_mid',
    role: 'police',
    pos: { x: -36, y: 0, z: 4 },
    yaw: -Math.PI / 2,
    patrolRoute: [{ x: -36, z: 4 }, { x: 36, z: 4 }, { x: 36, z: -56 }, { x: -36, z: -56 }]
  },
  {
    id: 'cop_foot_gallery',
    role: 'police',
    pos: { x: 64, y: 0, z: -12 },
    yaw: -Math.PI / 2,
    patrolRoute: [{ x: 64, z: -12 }, { x: 122, z: -12 }, { x: 122, z: -56 }, { x: 64, z: -56 }]
  },
  {
    id: 'cop_foot_store',
    role: 'police',
    pos: { x: -124, y: 0, z: 36 },
    yaw: -Math.PI / 2,
    patrolRoute: [{ x: -124, z: 36 }, { x: -64, z: 36 }, { x: -64, z: 98 }, { x: -124, z: 98 }]
  },
  {
    id: 'cop_foot_pawn',
    role: 'police',
    pos: { x: -36, y: 0, z: 98 },
    yaw: -Math.PI / 2,
    patrolRoute: [{ x: -36, z: 98 }, { x: 36, z: 98 }, { x: 36, z: 36 }, { x: -36, z: 36 }]
  },
  {
    id: 'cop_foot_jewelry',
    role: 'police',
    pos: { x: 64, y: 0, z: 36 },
    yaw: -Math.PI / 2,
    patrolRoute: [{ x: 64, z: 36 }, { x: 124, z: 36 }, { x: 124, z: 98 }, { x: 64, z: 98 }]
  },
  {
    id: 'cop_foot_docks',
    role: 'police',
    pos: { x: 152, y: 0, z: 98 },
    yaw: Math.PI / 2,
    patrolRoute: [{ x: 152, z: 98 }, { x: 152, z: 36 }, { x: 192, z: 36 }, { x: 192, z: 98 }]
  },

  // 12 Roaming Civilians across neighborhoods
  { id: 'civ_1', role: 'civilian', pos: { x: -102, y: 0, z: 68 }, yaw: -Math.PI / 2, patrolRoute: [{ x: -120, z: 68 }, { x: -72, z: 68 }] },
  { id: 'civ_2', role: 'civilian', pos: { x: -100, y: 0, z: -18 }, yaw: Math.PI / 2, patrolRoute: [{ x: -120, z: -18 }, { x: -72, z: -18 }] },
  { id: 'civ_3', role: 'civilian', pos: { x: -18, y: 0, z: 72 }, yaw: -Math.PI / 2, patrolRoute: [{ x: -36, z: 72 }, { x: 4, z: 72 }] },
  { id: 'civ_4', role: 'civilian', pos: { x: 88, y: 0, z: 70 }, yaw: Math.PI / 2, patrolRoute: [{ x: 68, z: 70 }, { x: 122, z: 70 }] },
  { id: 'civ_5', role: 'civilian', pos: { x: 90, y: 0, z: -16 }, yaw: -Math.PI / 2, patrolRoute: [{ x: 68, z: -16 }, { x: 122, z: -16 }] },
  { id: 'civ_6', role: 'civilian', pos: { x: -20, y: 0, z: -20 }, yaw: Math.PI / 2, patrolRoute: [{ x: -36, z: -20 }, { x: 4, z: -20 }] },
  { id: 'civ_7', role: 'civilian', pos: { x: -152, y: 0, z: -12 }, yaw: 0, patrolRoute: [{ x: -152, z: -56 }, { x: -152, z: 36 }] },
  { id: 'civ_8', role: 'civilian', pos: { x: -152, y: 0, z: 80 }, yaw: Math.PI, patrolRoute: [{ x: -152, z: 40 }, { x: -152, z: 100 }] },
  { id: 'civ_9', role: 'civilian', pos: { x: -8, y: 0, z: -88 }, yaw: -Math.PI / 2, patrolRoute: [{ x: -30, z: -88 }, { x: 30, z: -88 }] },
  { id: 'civ_10', role: 'civilian', pos: { x: 152, y: 0, z: -10 }, yaw: 0, patrolRoute: [{ x: 152, z: -56 }, { x: 152, z: 32 }] },
  { id: 'civ_11', role: 'civilian', pos: { x: -80, y: 0, z: 128 }, yaw: -Math.PI / 2, patrolRoute: [{ x: -120, z: 128 }, { x: 20, z: 128 }] },
  { id: 'civ_12', role: 'civilian', pos: { x: 80, y: 0, z: 128 }, yaw: Math.PI / 2, patrolRoute: [{ x: 40, z: 128 }, { x: 118, z: 128 }] }
];

function wallSegmentToAABB(seg: WallSegment, buildingId: string): AABB {
  const halfT = seg.thickness * 0.5;
  const isGlass = Boolean(seg.isGlass && seg.glassId);
  return {
    minX: Math.min(seg.x1, seg.x2) - halfT,
    maxX: Math.max(seg.x1, seg.x2) + halfT,
    minY: 0,
    maxY: seg.height,
    minZ: Math.min(seg.z1, seg.z2) - halfT,
    maxZ: Math.max(seg.z1, seg.z2) + halfT,
    tag: isGlass ? 'glass' : 'wall',
    buildingId,
    ...(isGlass ? { dynamicId: seg.glassId } : {})
  };
}

export function buildStaticColliders(map: MapId = 'city'): AABB[] {
  const layout = map === 'home' ? HOME_LAYOUT : CITY_LAYOUT;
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
        // Full ceiling height so LOS cannot sneak over the closed vault door frame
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
  const list = map === 'home' ? HOME_LAYOUT.enterableBuildings : CITY_LAYOUT.enterableBuildings;
  for (const b of list) {
    if (x >= b.bounds.minX && x <= b.bounds.maxX && z >= b.bounds.minZ && z <= b.bounds.maxZ) {
      return b.id;
    }
  }
  return null;
}

export function getBuildingWallSegments(buildingId: EnterableBuildingId, map: MapId = 'city'): WallSegment[] {
  const list = map === 'home' ? HOME_LAYOUT.enterableBuildings : CITY_LAYOUT.enterableBuildings;
  const found = list.find(b => b.id === buildingId);
  return found ? found.walls : [];
}

export const CITY_LAYOUT = {
  worldBounds: WORLD_BOUNDS,
  playerSpawn: PLAYER_SPAWN,
  getawayCarSpawn: GETAWAY_CAR_SPAWN,
  policePrecinctSpawns: POLICE_PRECINCT_SPAWNS,
  initialPatrolCruisers: INITIAL_PATROL_CRUISERS,
  roads: ROAD_RECTS,
  roadWaypoints: ROAD_WAYPOINTS,
  enterableBuildings: ENTERABLE_BUILDINGS,
  decorativeBuildings: DECORATIVE_BUILDINGS,
  heistNodes: HEIST_NODES,
  securityCameras: SECURITY_CAMERAS,
  npcSpawns: NPC_SPAWNS
} as const;
