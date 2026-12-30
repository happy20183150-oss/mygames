/**
 * ROB RUN: Looty Bay Heist 3D (v2.0) — Shared Single Source of Truth Contracts
 *
 * COORDINATE & YAW CONVENTION (Three.js right-handed Y-up standard):
 * - +Y is up. Ground level is y = 0.
 * - `yaw = 0` faces `-Z` (North).
 * - Forward vector: `(-Math.sin(yaw), 0, -Math.cos(yaw))`
 * - Right vector:   `( Math.cos(yaw), 0, -Math.sin(yaw))`
 * - Positive `yaw` rotates counter-clockwise when viewed from +Y (Westward from North).
 *   Example: yaw =  Math.PI / 2 faces -X (West)
 *            yaw = -Math.PI / 2 faces +X (East)
 *            yaw =  Math.PI     faces +Z (South)
 * - In Three.js meshes built facing `-Z` locally, set `mesh.rotation.y = yaw`.
 */

export type MapId = 'home' | 'city';

export interface Vec2 {
  x: number;
  z: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type ColliderTag = 'wall' | 'building' | 'prop' | 'vault_door' | 'boundary' | 'glass' | 'back_door';

export interface AABB {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  tag: ColliderTag;
  buildingId?: string;
  /** If set, physics filters this collider out when the matching heist node is opened/looted. */
  dynamicId?: string;
}

export interface WallSegment {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  height: number;
  thickness: number;
  isGlass?: boolean;
  glassId?: string;
  hasWindow?: boolean;
}

export type InteriorPropKind =
  | 'counter'
  | 'shelf'
  | 'pillar'
  | 'desk'
  | 'display_pedestal'
  | 'vault_frame'
  | 'bed'
  | 'sofa'
  | 'table'
  | 'workbench'
  | 'weapon_rack'
  | 'washer'
  | 'pedestal_art'
  | 'rug'
  | 'corkboard';

export interface InteriorPropSpec {
  kind: InteriorPropKind;
  pos: Vec3;
  size: Vec3;
  color: number;
  solid?: boolean;
}

export type EnterableBuildingId =
  | 'home_house'
  | 'corner_store'
  | 'pharmacy'
  | 'pawn_shop'
  | 'jewelry_store'
  | 'art_gallery'
  | 'bank'
  | 'laundromat'
  | 'shell_office';

export interface VaultDoorSpec {
  id: string;
  center: Vec3;
  width: number;
  height: number;
  thickness: number;
}

export interface BackDoorSpec {
  id: string;
  center: Vec3;
  width: number;
  height: number;
  thickness: number;
  facing: 'N' | 'S' | 'E' | 'W';
}

export interface EnterableBuildingSpec {
  id: EnterableBuildingId;
  name: string;
  displaySign: string;
  tier: 0 | 1 | 2 | 3;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  height: number;
  floorColor: number;
  wallColor: number;
  accentColor: number;
  roofColor: number;
  doorCenter: Vec3;
  doorFacing: 'N' | 'S' | 'E' | 'W';
  walls: WallSegment[];
  interiorProps: InteriorPropSpec[];
  vaultDoor?: VaultDoorSpec;
  backDoor?: BackDoorSpec;
}

export interface DecorativeBuildingSpec {
  id: string;
  name: string;
  sign?: string;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  height: number;
  wallColor: number;
  accentColor: number;
  roofColor: number;
  isPolicePrecinct?: boolean;
}

export interface RoadRect {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  orientation: 'NS' | 'EW';
}

export interface WaypointNode {
  id: string;
  x: number;
  z: number;
  neighbors: string[];
}

export type LootCategory = 'consumables' | 'medical' | 'electronics' | 'jewelry' | 'art' | 'bullion';

export type HeistNodeType =
  | 'goods_shelf'
  | 'register_valuables'
  | 'jewelry_case'
  | 'art_piece'
  | 'safe'
  | 'vault_door'
  | 'back_door'
  | 'gold_stack'
  | 'bullion_case'
  | 'breaker_box'
  | 'laptop'
  | 'garage_bench'
  | 'depart_city'
  | 'fence'
  | 'fence_premium'
  | 'launder_fast'
  | 'launder_risky'
  | 'extract_gate';

export interface HeistNodeSpec {
  id: string;
  type: HeistNodeType;
  buildingId?: EnterableBuildingId;
  pos: Vec3;
  radius: number;
  label: string;
  itemName: string;
  itemCategory?: LootCategory;
  value: number;
  weight: number;
  durationSec: number;
  requiresTool?: ToolId;
  requiresMask: boolean;
  alarmRisk: number;
  /** Laundering fee ratio (e.g. 0.15 = 15%, 0.05 = 5%). */
  feeRate?: number;
}

export interface SecurityCameraSpec {
  id: string;
  buildingId: EnterableBuildingId;
  pos: Vec3;
  /** Center yaw using the shared Three.js yaw convention (0 = -Z). */
  baseYaw: number;
  sweepHalfAngle: number;
  sweepSpeed: number;
  range: number;
  fovHalfAngle: number;
}

export type NpcRole = 'clerk' | 'civilian' | 'police';

export interface NpcSpawnSpec {
  id: string;
  role: NpcRole;
  buildingId?: EnterableBuildingId;
  pos: Vec3;
  yaw: number;
  patrolRoute?: Vec2[];
  assignedVehicleId?: string;
}

export type WeaponId = 'none' | 'pistol' | 'smg';
export type ToolId =
  | 'lockpick'
  | 'mini_drill'
  | 'quiet_drill'
  | 'suppressor'
  | 'zip_ties'
  | 'smoke_grenade';
export type UpgradeId =
  | 'bag_mk2'
  | 'bag_mk3'
  | 'armor_vest'
  | 'car_engine_1'
  | 'car_engine_2'
  | 'car_chassis'
  | 'car_tires';

export type ShopCategory = 'tool' | 'weapon' | 'stealth' | 'upgrade' | 'vehicle';

export interface ShopItemSpec {
  id: ToolId | WeaponId | UpgradeId;
  category: ShopCategory;
  name: string;
  description: string;
  price: number;
  ownedByDefault?: boolean;
  repeatable?: boolean;
  requires?: Array<ToolId | WeaponId | UpgradeId>;
  maxCharges?: number;
}

export const SHOP_CATALOG: ShopItemSpec[] = [
  // Weapons
  {
    id: 'pistol',
    category: 'weapon',
    name: '9mm ポケットピストル',
    description: '初期装備。店員への威嚇・監視カメラ破壊・護身に使用可能。',
    price: 0,
    ownedByDefault: true
  },
  {
    id: 'smg',
    category: 'weapon',
    name: 'コンパクト SMG',
    description: '高速連射。エイム中に [V]/[B] で一人称ADS視点に切替可能！',
    price: 4800
  },
  // Stealth Gear
  {
    id: 'suppressor',
    category: 'stealth',
    name: 'サプレッサー (消音器)',
    description: '銃声の騒音範囲を 48m → 7m に激減。[X] で着脱でき、通報されずにカメラ破壊や制圧が可能。',
    price: 1500
  },
  {
    id: 'zip_ties',
    category: 'stealth',
    name: '結束バンド ×4 補充',
    description: '威嚇した店員・目撃者を [T] で無音拘束。警報を永久に防ぐ（最大6本、初期2本所持）。',
    price: 600,
    repeatable: true,
    maxCharges: 6
  },
  {
    id: 'smoke_grenade',
    category: 'stealth',
    name: 'スモークグレネード ×2 補充',
    description: '[G] で煙幕投擲。警官＆監視カメラの視線を12秒間遮断する（最大3個）。',
    price: 1100,
    repeatable: true,
    maxCharges: 3
  },
  // Heist Tools
  {
    id: 'lockpick',
    category: 'tool',
    name: 'ロックピックセット',
    description: '金庫破りが2.5倍速＆静音化。店舗・宝石店・美術館で大活躍。',
    price: 900
  },
  {
    id: 'mini_drill',
    category: 'tool',
    name: 'ミニドリル',
    description: '中央銀行の大金庫扉を突破するための必須ツール。',
    price: 2800
  },
  {
    id: 'quiet_drill',
    category: 'tool',
    name: '静音高速ドリル改修',
    description: '銀行大金庫の開錠を7秒化＆ジャム無し＆騒音を大幅軽減。',
    price: 5500,
    requires: ['mini_drill']
  },
  // Gear Upgrades
  {
    id: 'bag_mk2',
    category: 'upgrade',
    name: '大型ダッフルバッグ',
    description: '盗品の積載容量を 40 → 85 に拡張。',
    price: 2400
  },
  {
    id: 'bag_mk3',
    category: 'upgrade',
    name: '強盗用特大バッグ',
    description: '盗品の積載容量を 150 に拡張。美術品や金塊ケースをまとめて運搬！',
    price: 6500
  },
  {
    id: 'armor_vest',
    category: 'upgrade',
    name: 'ケブラー防弾ベスト',
    description: 'アーマー値を即座に 100 まで回復・補充する消耗品。',
    price: 1800,
    repeatable: true
  },
  // Vehicle Tuning (Garage)
  {
    id: 'car_engine_1',
    category: 'vehicle',
    name: 'スポーツエンジン換装',
    description: '最高速 18.5 → 23.5 m/s、ブースト強化。パトカーと渡り合える足回りに！',
    price: 3500
  },
  {
    id: 'car_engine_2',
    category: 'vehicle',
    name: 'V8ツインターボ改修',
    description: '最高速 30 m/s＆強ブースト。直線でパトカーを振り切る怪力マシンに進化！',
    price: 9500,
    requires: ['car_engine_1']
  },
  {
    id: 'car_chassis',
    category: 'vehicle',
    name: '強化バンパー＆装甲フレーム',
    description: '耐久 80 → 220、衝突ダメージ60%軽減＆質量UP。パトカーに物理で競り勝てる！',
    price: 5500
  },
  {
    id: 'car_tires',
    category: 'vehicle',
    name: 'レーシングスリック＆ドリフト足回り',
    description: 'コーナリング性能＆ドリフト時の安定性を大幅に向上。',
    price: 3000
  }
];

export interface LootItem {
  nodeId: string;
  name: string;
  category: LootCategory;
  value: number;
  weight: number;
}

export interface CarTuningState {
  engineTier: 0 | 1 | 2;
  hasChassis: boolean;
  hasTires: boolean;
}

export interface SmokeCloudState {
  id: string;
  pos: Vec3;
  radius: number;
  remainingSec: number;
  maxSec: number;
}

export type GraphicsQuality = 'high' | 'standard';

export interface GameSettings {
  mouseSensitivity: number;
  masterVolume: number;
  fov: number;
  cameraShake: boolean;
  reduceMotion: boolean;
  graphicsQuality: GraphicsQuality;
}

export const DEFAULT_SETTINGS: GameSettings = {
  mouseSensitivity: 0.75,
  masterVolume: 0.7,
  fov: 65,
  cameraShake: true,
  reduceMotion: false,
  graphicsQuality: 'high'
};

export interface WeaponRuntimeState {
  id: WeaponId;
  magAmmo: number;
  magSize: number;
  reserveAmmo: number;
  reloading: boolean;
  reloadProgress: number;
}

export interface PlayerState {
  pos: Vec3;
  vel: Vec3;
  yaw: number;
  pitch: number;
  grounded: boolean;
  hp: number;
  maxHp: number;
  armor: number;
  maxArmor: number;
  stamina: number;
  maxStamina: number;
  isMasked: boolean;
  isCriminal: boolean;
  isCrouching: boolean;
  isAiming: boolean;
  isFirstPersonAds: boolean;
  moveSpeedRatio: number;
  inVehicleId: string | null;
  equippedWeapon: WeaponId;
  ownedWeapons: WeaponId[];
  ownedTools: ToolId[];
  upgrades: UpgradeId[];
  suppressorAttached: boolean;
  zipTieCount: number;
  maxZipTies: number;
  smokeCount: number;
  maxSmokes: number;
  shoutCooldown: number;
  carTuning: CarTuningState;
  subduePrompt: string | null;
  weaponState: WeaponRuntimeState;
  cleanCash: number;
  dirtyCash: number;
  lootBag: LootItem[];
  lootWeight: number;
  maxLootWeight: number;
  lootValue: number;
  wantedLevel: 0 | 1 | 2 | 3 | 4;
  heat: number;
  heatCooldown: number;
  heatCooldownMax: number;
  hasLineOfSight: boolean;
  activeBuildingId: EnterableBuildingId | null;
  suppressedClerkCount: number;
  totalClerkCountInBuilding: number;
}

export type VehicleKind = 'getaway' | 'police';

export interface VehicleState {
  id: string;
  kind: VehicleKind;
  pos: Vec3;
  yaw: number;
  speed: number;
  steerAngle: number;
  drifting: boolean;
  boosting: boolean;
  sirenOn: boolean;
  hasTurbo: boolean;
  tuning: CarTuningState;
  occupantDriverId: string | null;
  doorOpenProgress: number;
  hp: number;
  maxHp: number;
  driver: 'none' | 'player' | 'ai';
}

export type NpcAnimState =
  | 'idle'
  | 'walk'
  | 'run'
  | 'hands_up'
  | 'alarm_call'
  | 'aim_shoot'
  | 'tied'
  | 'seated'
  | 'subdued'
  | 'down';

export interface NpcState {
  id: string;
  role: NpcRole;
  buildingId?: EnterableBuildingId;
  pos: Vec3;
  yaw: number;
  hp: number;
  maxHp: number;
  moveSpeedRatio: number;
  animState: NpcAnimState;
  alerted: boolean;
  alarmProgress: number;
  suppressedRemaining: number;
  tied: boolean;
  subdued: boolean;
  seatedInVehicleId: string | null;
  assignedVehicleId?: string;
  alive: boolean;
  variant: number;
}

export interface SecurityCameraState {
  id: string;
  buildingId: EnterableBuildingId;
  pos: Vec3;
  currentYaw: number;
  range: number;
  fovHalfAngle: number;
  alertLevel: number;
  disabled: boolean;
  powerOffRemaining: number;
}

export type HeistNodeStatus = 'ready' | 'active' | 'drilling' | 'jammed' | 'looted';

export interface HeistNodeState {
  id: string;
  type: HeistNodeType;
  buildingId?: EnterableBuildingId;
  pos: Vec3;
  status: HeistNodeStatus;
  progress: number;
  value: number;
  label: string;
  itemCategory?: LootCategory;
  requiresTool?: ToolId;
  requiresMask: boolean;
  feeRate?: number;
}

export interface ActiveInteraction {
  nodeId: string;
  label: string;
  hint: string;
  progress: number;
  status: 'prompt' | 'progress' | 'jammed' | 'blocked';
  blockedReason?: string;
}

export interface CaughtOffer {
  bribeCost: number;
  canAffordBribe: boolean;
  lootAtRiskValue: number;
  dirtyCashAtRisk: number;
  timeRemainingSec: number;
  totalTimeSec: number;
}

export type GamePhase = 'title' | 'playing' | 'paused' | 'shop' | 'caught' | 'gameover';

export interface GameStats {
  heistsCompleted: number;
  totalCleanEarned: number;
  timesBusted: number;
  camerasDisabled: number;
  copsDowned: number;
  itemsFenced: number;
  rankTitle: string;
  nextRankCash: number | null;
  buildingsHit: Record<EnterableBuildingId, boolean>;
}

export type ToastTone = 'info' | 'warning' | 'danger' | 'success';

export type GameEvent =
  | { type: 'map_changed'; map: MapId }
  | { type: 'mask_toggle'; isMasked: boolean }
  | {
      type: 'gunshot';
      pos: Vec3;
      dir: Vec3;
      endPos: Vec3;
      weapon: WeaponId | 'police_pistol';
      fromPlayer: boolean;
      suppressed?: boolean;
    }
  | { type: 'hit_spark'; pos: Vec3; normal: Vec3 }
  | { type: 'glass_shatter'; pos: Vec3; glassId?: string; heavy?: boolean }
  | { type: 'drill_sparks'; pos: Vec3 }
  | { type: 'drill_jam'; pos: Vec3; nodeId: string }
  | { type: 'vault_open'; pos: Vec3; nodeId: string }
  | { type: 'back_door_open'; pos: Vec3; nodeId: string }
  | { type: 'loot_grabbed'; pos: Vec3; name: string; value: number }
  | { type: 'alarm_triggered'; buildingId: EnterableBuildingId; reason: string }
  | { type: 'fence_sold'; pos: Vec3; count: number; earned: number }
  | { type: 'laundered'; pos: Vec3; dirtySpent: number; cleanGained: number; feeRate: number }
  | { type: 'extracted'; pos: Vec3; laundered: number; lootSold: number }
  | { type: 'shout'; pos: Vec3; affectedCount: number }
  | { type: 'npc_subdued'; pos: Vec3; method: 'zip_tie' | 'takedown' }
  | { type: 'smoke_deployed'; pos: Vec3 }
  | { type: 'breaker_tripped'; buildingId: EnterableBuildingId; pos: Vec3; durationSec: number }
  | { type: 'vehicle_door'; vehicleId: string; pos: Vec3; entering: boolean; isPlayer: boolean }
  | { type: 'wanted_changed'; level: 0 | 1 | 2 | 3 | 4; previous: 0 | 1 | 2 | 3 | 4 }
  | { type: 'player_damaged'; amount: number; source: 'bullet' | 'tackle' | 'crash' }
  | { type: 'player_busted'; method: 'surrender' | 'bribe' | 'death' }
  | { type: 'purchase'; itemId: ShopItemSpec['id']; name: string; price: number }
  | { type: 'toast'; message: string; tone: ToastTone };

export interface CameraRigState {
  pos: Vec3;
  lookAt: Vec3;
  fov: number;
  isFirstPerson: boolean;
  shake: number;
}

export interface GameSnapshot {
  phase: GamePhase;
  currentMap: MapId;
  shopMode: 'laptop' | 'garage';
  elapsedSec: number;
  hasSaveData: boolean;
  player: PlayerState;
  vehicles: VehicleState[];
  npcs: NpcState[];
  cameras: SecurityCameraState[];
  nodes: HeistNodeState[];
  brokenGlassIds: string[];
  smokeClouds: SmokeCloudState[];
  activeInteraction: ActiveInteraction | null;
  vehiclePrompt: string | null;
  caughtOffer: CaughtOffer | null;
  alarms: Record<EnterableBuildingId, boolean>;
  stats: GameStats;
  settings: GameSettings;
  camera: CameraRigState;
}

export interface InputState {
  forward: number;
  right: number;
  sprint: boolean;
  crouch: boolean;
  jump: boolean;
  handbrake: boolean;
  interactHeld: boolean;
  interactPressed: boolean;
  vehicleTogglePressed: boolean;
  maskTogglePressed: boolean;
  shoutPressed: boolean;
  subduePressed: boolean;
  suppressorTogglePressed: boolean;
  smokePressed: boolean;
  fireHeld: boolean;
  firePressed: boolean;
  aimHeld: boolean;
  reloadPressed: boolean;
  firstPersonTogglePressed: boolean;
  weaponSlotPressed: 1 | 2 | null;
  lookDeltaYaw: number;
  lookDeltaPitch: number;
}

export interface HudCallbacks {
  onStartNewGame: () => void;
  onContinueGame: () => void;
  onResume: () => void;
  onTogglePause: () => void;
  onCloseShop: () => void;
  onBuyItem: (itemId: ShopItemSpec['id']) => void;
  onCaughtChoice: (choice: 'surrender' | 'bribe' | 'fight') => void;
  onUpdateSettings: (patch: Partial<GameSettings>) => void;
  onToggleMute: () => void;
  onResetSave: () => void;
}

export interface IGameSimulation {
  step(dt: number, input: InputState): GameEvent[];
  getSnapshot(): GameSnapshot;
  getCameraState(): CameraRigState;
  getPhase(): GamePhase;
  getSettings(): GameSettings;
  updateSettings(patch: Partial<GameSettings>): void;
  startNewGame(): void;
  continueGame(): void;
  togglePause(): void;
  setPaused(paused: boolean): void;
  closeShop(): void;
  buyItem(itemId: ShopItemSpec['id']): { ok: boolean; reason?: string };
  resolveCaught(choice: 'surrender' | 'bribe' | 'fight'): void;
  resetSave(): void;
  hasSaveData(): boolean;
}

export interface IWorldRenderer {
  update(snapshot: GameSnapshot, events: GameEvent[], dt: number): void;
  resize(width: number, height: number): void;
  dispose(): void;
}

export interface IHudController {
  update(snapshot: GameSnapshot, events: GameEvent[], isMuted: boolean): void;
  dispose(): void;
}

export interface ISoundEngine {
  unlock(): void;
  setMuted(muted: boolean): void;
  isMuted(): boolean;
  toggleMute(): boolean;
  setVolume(volume: number): void;
  getVolume(): number;
  update(snapshot: GameSnapshot, events: GameEvent[], dt: number): void;
  dispose(): void;
}
