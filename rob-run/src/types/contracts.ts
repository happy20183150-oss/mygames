/**
 * SUNSET SYNDICATE: Palm Bay Heist 3D (v7.0) — Shared Single Source of Truth Contracts
 *
 * COORDINATE & YAW CONVENTION (Three.js right-handed Y-up standard):
 * - +Y is up. Ground level is y = 0.
 * - `yaw = 0` faces `-Z` (North).
 * - Forward vector: `(-Math.sin(yaw), 0, -Math.cos(yaw))`
 * - Right vector:   `( Math.cos(yaw), 0, -Math.sin(yaw))`
 * - Positive `yaw` rotates counter-clockwise when viewed from +Y (Westward from North).
 */

export type MapId = 'home' | 'city' | 'casino';

export interface Vec2 {
  x: number;
  z: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type ColliderTag =
  | 'wall'
  | 'building'
  | 'prop'
  | 'vault_door'
  | 'boundary'
  | 'glass'
  | 'back_door'
  | 'barricade';

export interface AABB {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  tag: ColliderTag;
  buildingId?: string;
  /** If set, physics filters this collider out when the matching id is in `open`. */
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
  /** If set, physics filters this collider out when the matching id is in `open`. */
  dynamicId?: string;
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
  | 'corkboard'
  | 'slot_bank'
  | 'juggler_bank'
  | 'bj_table'
  | 'roulette_table'
  | 'poker_table'
  | 'baccarat_table'
  | 'prize_exchange'
  | 'settlement_machine'
  | 'medal_counter'
  | 'bar_counter'
  | 'bar_booth'
  | 'neon_stage'
  | 'bottle_shelf';

export interface InteriorPropSpec {
  kind: InteriorPropKind;
  pos: Vec3;
  size: Vec3;
  color: number;
  solid?: boolean;
}

export type ExteriorPropKind =
  | 'lamp'
  | 'signal'
  | 'planter'
  | 'bench'
  | 'bollard'
  | 'palm'
  | 'fence_van'
  | 'fence_booth'
  | 'casino_pillar'
  | 'gate_pylon'
  | 'tuc_booth'
  | 'wanted_board';

export interface ExteriorPropSpec {
  id: string;
  kind: ExteriorPropKind;
  pos: Vec3;
  size: Vec3;
  yaw?: number;
  /** For streetlamps / signals: unit vector pointing toward the road. */
  dir?: Vec2;
  solid?: boolean;
}

export interface HomeDynamicPropSpec {
  id: string;
  upgradeId: UpgradeId;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export type EnterableBuildingId =
  | 'home_house'
  | 'casino_hall'
  | 'corner_store'
  | 'pharmacy'
  | 'pawn_shop'
  | 'jewelry_store'
  | 'art_gallery'
  | 'bank'
  | 'laundromat'
  | 'shell_office'
  | 'girls_bar';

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
  isCasinoFacade?: boolean;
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
export type LootRarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';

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
  | 'home_safe'
  | 'home_stash'
  | 'home_bed'
  | 'home_bar'
  | 'home_jukebox'
  | 'home_to_casino'
  | 'enter_casino'
  | 'exit_casino_city'
  | 'exit_casino_home'
  | 'casino_slots'
  | 'casino_juggler'
  | 'casino_blackjack'
  | 'casino_roulette'
  | 'casino_poker'
  | 'casino_baccarat'
  | 'casino_prize_exchange'
  | 'casino_medal_counter'
  | 'casino_settlement'
  | 'tuc_exchange'
  | 'girls_bar_seat'
  | 'wanted_board'
  | 'fence'
  | 'fence_premium'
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
  feeRate?: number;
}

export interface SecurityCameraSpec {
  id: string;
  buildingId: EnterableBuildingId;
  pos: Vec3;
  baseYaw: number;
  sweepHalfAngle: number;
  sweepSpeed: number;
  range: number;
  fovHalfAngle: number;
}

export type NpcRole = 'clerk' | 'civilian' | 'police' | 'raider' | 'dealer' | 'cast';

export interface NpcSpawnSpec {
  id: string;
  role: NpcRole;
  buildingId?: EnterableBuildingId;
  pos: Vec3;
  yaw: number;
  patrolRoute?: Vec2[];
  assignedVehicleId?: string;
}

export type WeaponId = 'none' | 'pistol' | 'smg' | 'shotgun' | 'rifle';

export type ToolId =
  | 'lockpick'
  | 'mini_drill'
  | 'quiet_drill'
  | 'suppressor'
  | 'zip_ties'
  | 'smoke_grenade'
  | 'medkit'
  | 'ammo_pack';

export type BusinessId = 'biz_diner' | 'biz_auto' | 'biz_hotel' | 'biz_yacht';

export type UpgradeId =
  | 'bag_mk2'
  | 'bag_mk3'
  | 'armor_vest'
  | 'car_engine_1'
  | 'car_engine_2'
  | 'car_chassis'
  | 'car_tires'
  | 'car_super'
  | 'home_safe'
  | 'home_safe_mk2'
  | 'house_tier_1'
  | 'house_tier_2'
  | 'garage_expand_1'
  | 'garage_expand_2'
  | 'barricade_wood'
  | 'barricade_steel'
  | 'auto_turret'
  | 'alarm_sensor'
  | 'home_arcade'
  | 'home_jukebox'
  | 'home_bar'
  | 'home_gold_statue'
  | BusinessId;

export type ShopCategory =
  | 'weapon'
  | 'stealth'
  | 'tool'
  | 'upgrade'
  | 'vehicle'
  | 'home'
  | 'defense'
  | 'lifestyle'
  | 'business';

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
  {
    id: 'shotgun',
    category: 'weapon',
    name: 'タクティカル・ショットガン',
    description: '近距離5発散弾で高威力！ ガラス破砕や深夜襲撃の防衛戦で無双。',
    price: 7500
  },
  {
    id: 'rifle',
    category: 'weapon',
    name: 'アサルトライフル',
    description: '30発・高精度・長射程。一人称ADS対応で警察や襲撃隊にも正面対応！',
    price: 14000
  },
  // Stealth & Consumables
  {
    id: 'suppressor',
    category: 'stealth',
    name: 'サプレッサー (消音器)',
    description: '銃声の騒音範囲を 48m → 7m に激減。[X] で着脱。',
    price: 1500
  },
  {
    id: 'zip_ties',
    category: 'stealth',
    name: '結束バンド ×4 補充',
    description: '威嚇した店員・目撃者を [T] で無音拘束（最大6本、初期2本）。',
    price: 600,
    repeatable: true,
    maxCharges: 6
  },
  {
    id: 'smoke_grenade',
    category: 'stealth',
    name: 'スモークグレネード ×2 補充',
    description: '[G] で煙幕投擲。警官＆カメラの視線を12秒遮断（最大3個）。',
    price: 1100,
    repeatable: true,
    maxCharges: 3
  },
  {
    id: 'medkit',
    category: 'stealth',
    name: '救急キット (HP+60)',
    description: '[H] またはインベントリから即座に HP を 60 回復（最大3個所持）。',
    price: 900,
    repeatable: true,
    maxCharges: 3
  },
  {
    id: 'ammo_pack',
    category: 'stealth',
    name: '弾薬クレート補充',
    description: '所持しているすべての銃の予備弾薬を満タンに補充。',
    price: 500,
    repeatable: true
  },
  // Tools & Gear
  {
    id: 'lockpick',
    category: 'tool',
    name: 'ロックピックセット',
    description: '金庫破り・裏口解錠が高速化＆静音化。',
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
    description: '盗品の積載容量を 150 に拡張。美術品や金塊ケースも楽々運搬！',
    price: 6500
  },
  {
    id: 'armor_vest',
    category: 'upgrade',
    name: 'ケブラー防弾ベスト',
    description: 'アーマー値を即座に 100 まで回復・補充。',
    price: 1800,
    repeatable: true
  },
  // Vehicle Tuning (Garage)
  {
    id: 'car_engine_1',
    category: 'vehicle',
    name: 'スポーツエンジン換装',
    description: '最高速 18.5 → 23.5 m/s、ブースト強化。パトカーと渡り合える！',
    price: 3500
  },
  {
    id: 'car_engine_2',
    category: 'vehicle',
    name: 'V8ツインターボ改修',
    description: '最高速 30 m/s＆強ブースト。直線でパトカーを振り切る！',
    price: 9500,
    requires: ['car_engine_1']
  },
  {
    id: 'car_chassis',
    category: 'vehicle',
    name: '強化バンパー＆装甲フレーム',
    description: '耐久 80 → 220、衝突ダメージ60%軽減＆質量UP。物理で競り勝てる！',
    price: 5500
  },
  {
    id: 'car_tires',
    category: 'vehicle',
    name: 'レーシングスリック足回り',
    description: 'コーナリング性能＆ドリフト時の安定性を大幅に向上。',
    price: 3000
  },
  {
    id: 'car_super',
    category: 'vehicle',
    name: 'バイス・スーパーカー改造',
    description: '最高速 34 m/s＆エキゾチック超低車高ボディ＋アンダーネオン！',
    price: 35000,
    requires: ['car_engine_2']
  },
  // Home & Safe
  {
    id: 'home_safe',
    category: 'home',
    name: 'おうち金庫 (小型)',
    description: 'お金をおうちに安全保管！ 街で逮捕・ダウンしても金庫のお金は守られる。',
    price: 2000
  },
  {
    id: 'home_safe_mk2',
    category: 'home',
    name: '重装甲ゴールド金庫',
    description: '深夜0時の襲撃で奪われる金庫資金の割合を大幅に軽減！',
    price: 10000,
    requires: ['home_safe']
  },
  {
    id: 'house_tier_1',
    category: 'home',
    name: '家のリノベーション (中級ハウス)',
    description: 'ボロ家を清潔なモダン隠れ家へ改築！ 内装・外装が一新される。',
    price: 12000
  },
  {
    id: 'house_tier_2',
    category: 'home',
    name: 'ラグジュアリー豪邸化 (要塞ヴィラ)',
    description: '大理石＆ガラス＆間接照明の最高級ヴィラへ完全アップグレード！',
    price: 45000,
    requires: ['house_tier_1']
  },
  {
    id: 'garage_expand_1',
    category: 'home',
    name: 'ガレージ拡張リフォーム (2台増設・計3台収容)',
    description: 'おうちの東側に駐車場を2台分増設。盗んだ車やバイクを自宅に保管できる！',
    price: 28000
  },
  {
    id: 'garage_expand_2',
    category: 'home',
    name: '大型ショールーム駐車場 (計5台収容・ガラス屋根)',
    description: 'さらに2台分拡張した豪華ショールーム駐車場。計5台を自宅に並べて保管可能！',
    price: 75000,
    requires: ['garage_expand_1']
  },
  // Home Defense (Midnight 00:00 Raids)
  {
    id: 'barricade_wood',
    category: 'defense',
    name: '木製バリケード防壁',
    description: '家の正面を防衛する耐久 180 の防壁を設置。深夜0時の襲撃を足止め！',
    price: 2500
  },
  {
    id: 'barricade_steel',
    category: 'defense',
    name: '強化スチール防壁',
    description: '耐久 520 の重装甲フェンス防壁へ強化。襲撃隊の侵入を徹底ブロック！',
    price: 8500,
    requires: ['barricade_wood']
  },
  {
    id: 'auto_turret',
    category: 'defense',
    name: '自動迎撃タレット',
    description: '庭にセントリーガン設置。深夜襲撃の敵を自動ロックオンして迎撃！',
    price: 18000
  },
  {
    id: 'alarm_sensor',
    category: 'defense',
    name: '外周センサー警報',
    description: '襲撃隊を事前検知し、留守中の防衛力も底上げ。',
    price: 3000
  },
  // Lifestyle / Non-Heist Fun
  {
    id: 'home_jukebox',
    category: 'lifestyle',
    name: 'ネオン・ジュークボックス',
    description: 'おうちでチルなシンセウェーブBGMを再生/停止できる！',
    price: 3200
  },
  {
    id: 'home_arcade',
    category: 'lifestyle',
    name: 'レトロ・アーケード筐体',
    description: 'リビングを彩る発光ゲーム筐体。',
    price: 4500
  },
  {
    id: 'home_bar',
    category: 'lifestyle',
    name: 'プライベート・バーカウンター',
    description: 'おうちで一杯！ スタミナ上限/回復バフ（+25%）を付与。',
    price: 6000
  },
  {
    id: 'home_gold_statue',
    category: 'lifestyle',
    name: '純金トロフィー像',
    description: '成功者の証。リビングに輝く超豪華ゴールドオブジェを飾る。',
    price: 30000
  },
  // Passive Income Businesses (paid at 06:00 every morning!)
  {
    id: 'biz_diner',
    category: 'business',
    name: 'サンセット・ダイナー買収',
    description: '毎朝06:00に不労所得 +$1,800 を自動振込！',
    price: 15000
  },
  {
    id: 'biz_auto',
    category: 'business',
    name: 'ハーバー整備工場買収',
    description: '毎朝06:00に +$4,200 ＆ 逃走車のダメージを自動無料修理！',
    price: 32000
  },
  {
    id: 'biz_hotel',
    category: 'business',
    name: 'オーシャンビューホテル買収',
    description: '毎朝06:00に +$12,000 のホテル収益が入る！',
    price: 80000
  },
  {
    id: 'biz_yacht',
    category: 'business',
    name: 'プライベート豪華ヨット購入',
    description: 'Palm Bayの海に豪華ヨットが出現＆毎朝 +$20,000！',
    price: 150000
  }
];

export interface LootItem {
  id: string;
  nodeId: string;
  name: string;
  category: LootCategory;
  rarity: LootRarity;
  value: number;
  weight: number;
}

export interface ContainerSlot {
  slotId: string;
  item: LootItem;
  revealed: boolean;
  revealProgress: number;
  taken: boolean;
}

export interface ActiveContainerState {
  nodeId: string;
  label: string;
  slots: ContainerSlot[];
  activeSlotIndex: number;
  allRevealed: boolean;
}

export interface CarTuningState {
  engineTier: 0 | 1 | 2;
  hasChassis: boolean;
  hasTires: boolean;
  isSupercar: boolean;
}

export interface SmokeCloudState {
  id: string;
  pos: Vec3;
  radius: number;
  remainingSec: number;
  maxSec: number;
}

export interface TimeState {
  dayCount: number;
  /** 0..24 fractional in-game hour. */
  hour: number;
  formatted: string;
  isNight: boolean;
  hoursUntilRaid: number;
}

export interface RaidState {
  active: boolean;
  wave: number;
  raidersTotal: number;
  raidersAlive: number;
  timeLeftSec: number;
  barricadeTier: 0 | 1 | 2;
  barricadeHp: number;
  barricadeMaxHp: number;
  hasTurret: boolean;
  stolenCashInFlight: number;
  turretTargetPos: Vec3 | null;
  lastSummary: string | null;
}

export type CasinoGameKind = 'slots' | 'juggler' | 'blackjack' | 'roulette' | 'poker' | 'baccarat';
export type RouletteBetType = 'red' | 'black' | 'even' | 'odd' | 'green' | 'low12' | 'mid12' | 'high12';
export type BaccaratBetSide = 'player' | 'banker' | 'tie';

export type JugglerDenom = 20 | 100 | 500;

export interface JugglerMachineSpec {
  id: string;
  machineNumber: number;
  denom: JugglerDenom;
  pos: Vec3;
  seatPos: Vec3;
  seatYaw: number;
}

export interface DolubakoItem {
  id: string;
  denom: JugglerDenom;
  medals: number;
}

export interface JugglerReceipt {
  id: string;
  denom: JugglerDenom;
  medals: number;
  value: number;
  issuedDay: number;
}

export interface JugglerDataLampState {
  totalGames: number;
  currentGames: number;
  bbCount: number;
  rbCount: number;
  pekaCount: number;
  prevDay1Peka: number;
  prevDay2Peka: number;
  prevDay1Bb: number;
  prevDay2Bb: number;
  /** Last 12 bonus game-interval lengths for the bar graph. */
  bonusHistoryBars: number[];
  /** Net medal trajectory checkpoints every ~10 games (up to 48 points) for the slump line graph. */
  slumpPoints: number[];
}

export interface JugglerStatusLamps {
  start: boolean;
  replay: boolean;
  wait: boolean;
  insertMedals: boolean;
}

export type JugglerPremiumEffect = 'none' | 'rainbow' | 'chance_only' | 'silent_start' | 'late_gako';
export type JugglerSpecialBgm = 'none' | 'gunkan' | 'destiny';

export interface JugglerMachineState {
  id: string;
  machineNumber: number;
  denom: JugglerDenom;
  pos: Vec3;
  seatPos: Vec3;
  seatYaw: number;
  phase: 'idle' | 'waiting' | 'spinning' | 'payout';
  /** 0..50 hard cap inside the machine. */
  credit: number;
  /** 3-digit COUNT display: medals acquired during current BIG/REG. */
  bonusCountDisplay: number;
  /** 2-digit PAYOUT display: remaining medals draining on current payout. */
  payoutDisplay: number;
  /** Internal drain counter for 1-by-1 payout. */
  payoutRemaining: number;
  /** Lower tray medal count. */
  trayMedals: number;
  /** Medals stored in this machine's Dolubako sitting between cabinet and Data Lamp. */
  dolubakoMedals: number;
  /** $0 or $1,000..$10,000 loaded on this machine's sand unit IC card. */
  icCardBalance: number;
  betMedals: 0 | 1 | 2 | 3;
  isReplayBet: boolean;
  /** 4.1s regulation countdown before reels start spinning. */
  waitRemainingSec: number;
  statusLamps: JugglerStatusLamps;
  reelAngles: [number, number, number];
  reelStoppedIndex: [number | null, number | null, number | null];
  reelSpinning: [boolean, boolean, boolean];
  reelSlipFrames: [number, number, number];
  leverPull: number;
  buttonPress: [number, number, number];
  ejectButtonPress: number;
  gogoLit: boolean;
  gogoPreAnnounced: boolean;
  premiumEffect: JugglerPremiumEffect;
  specialBgm: JugglerSpecialBgm;
  pendingBonus: 'big' | 'reg' | null;
  activeBonus: 'big' | 'reg' | null;
  bonusMedalsRemaining: number;
  bonusMedalsWon: number;
  lastCherryKind: 'none' | 'single' | 'double';
  gogoTriggerId: number;
  /** NPC currently seated and playing this machine, or null. */
  occupantNpcId: string | null;
  /** True when the player left medals/credit/dolubako on this machine. */
  playerOwnedMedals: boolean;
  /** Public Data Lamp stats (NEVER contains machine setting!). */
  dataLamp: JugglerDataLampState;
}

export const SLOT_SYMBOLS = ['🍒', '🍋', '🔔', '💎', '7️⃣'] as const;
/** Each 3D reel drum repeats the 5 symbols twice evenly every 2π / 10 rad. */
export const SLOT_DRUM_STOPS = 10;

export type JugglerSymbol = 'seven' | 'bar' | 'cherry' | 'grape' | 'replay' | 'bell' | 'pierrot';
export const JUGGLER_REEL_STOPS = 21;
export const JUGGLER_SETTING_MODES = ['vip', 'real6'] as const;
export type JugglerSettingMode = (typeof JUGGLER_SETTING_MODES)[number];
export type JugglerFlag =
  | 'miss'
  | 'replay'
  | 'grape'
  | 'cherry_single'
  | 'cherry_double'
  | 'bell'
  | 'pierrot'
  | 'big_solo'
  | 'reg_solo'
  | 'big_cherry_single'
  | 'reg_cherry_single'
  | 'big_cherry_double'
  | 'reg_cherry_double'
  | 'bonus_grape';

/**
 * Authentic S I'm Juggler EX 21-koma reel strips stored in exact spin-arrival order.
 * At drum angle `k * (2π / 21)`: Middle = k, Upper = (k + 1) % 21, Lower = (k + 20) % 21.
 * PNG strip cell k is drawn right-side-up at rowFromTop = 20 - k (k = 0 at bottom -> k = 20 at top),
 * so positive increasing rotation.x scrolls symbols smoothly top-to-bottom.
 */
export const JUGGLER_REELS: Record<'left' | 'center' | 'right', readonly JugglerSymbol[]> = {
  left: [
    'grape', 'replay', 'grape', 'bar', 'cherry', 'grape', 'replay',
    'grape', 'pierrot', 'seven', 'grape', 'replay', 'grape', 'cherry',
    'bar', 'grape', 'replay', 'grape', 'replay', 'seven', 'bell'
  ],
  center: [
    'pierrot', 'cherry', 'grape', 'bar', 'replay', 'cherry', 'grape',
    'bell', 'replay', 'cherry', 'grape', 'bar', 'replay', 'cherry',
    'grape', 'bell', 'replay', 'cherry', 'grape', 'seven', 'replay'
  ],
  right: [
    'replay', 'bell', 'pierrot', 'grape', 'replay', 'bell', 'pierrot',
    'grape', 'replay', 'bell', 'pierrot', 'grape', 'replay', 'bell',
    'pierrot', 'grape', 'replay', 'bell', 'bar', 'seven', 'grape'
  ]
};

export interface JugglerState {
  phase: 'idle' | 'ready' | 'spinning' | 'payout';
  mode: JugglerSettingMode;
  /** Cash per 1 medal ($20 / $100 / $500). */
  coinValue: number;
  /** Medals bet on current spin (0, 1, or 3). */
  betMedals: 0 | 1 | 3;
  /** True if current bet came from a free Replay. */
  isReplayBet: boolean;
  /** Continuous reel angles in radians [left, center, right]; positive increases scroll top-to-bottom. */
  reelAngles: [number, number, number];
  /** Stopped center-row stop index (0..20) per reel, or null while spinning. */
  reelStoppedIndex: [number | null, number | null, number | null];
  /** Whether each reel is currently spinning. */
  reelSpinning: [boolean, boolean, boolean];
  /** Slip frames applied on each reel stop (0..4). */
  reelSlipFrames: [number, number, number];
  /** 0..1 lever animation pull. */
  leverPull: number;
  /** Button press visual feedback 0..1 for [left, center, right]. */
  buttonPress: [number, number, number];
  /** True when the iconic GOGO! CHANCE lamp is lit. */
  gogoLit: boolean;
  /** True when this bonus had pre-announced GOGO! on lever-on. */
  gogoPreAnnounced: boolean;
  /** Pending established bonus carried over until player aligns 7-7-7 or 7-7-BAR. */
  pendingBonus: 'big' | 'reg' | null;
  /** Active bonus digestion state, or null during normal play. */
  activeBonus: 'big' | 'reg' | null;
  /** Remaining medals to pay out in the active bonus (BIG = 252 net, REG = 96 net). */
  bonusMedalsRemaining: number;
  /** Total net medals won so far in current bonus. */
  bonusMedalsWon: number;
  /** Last settled role / win label (NO EMOJI). */
  lastRoleLabel: string;
  /** Last spin payout in medals. */
  lastPayoutMedals: number;
  /** Last spin cash delta. */
  lastPayoutCash: number;
  /** Machine data counter stats. */
  totalGames: number;
  gamesSinceBonus: number;
  bigCount: number;
  regCount: number;
  /** Increments each time GOGO! lights up so audio/VFX triggers cleanly. */
  gogoTriggerId: number;
}

/** Clockwise/angular pocket ordering of the 37-pocket European Roulette wheel. */
export const EUROPEAN_ROULETTE_WHEEL = [
  0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10,
  5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26
] as const;

export interface PokerState {
  phase: 'idle' | 'preflop' | 'flop' | 'turn' | 'river' | 'showdown';
  pot: number;
  currentBet: number;
  playerBet: number;
  dealerBet: number;
  ante: number;
  playerCards: PlayingCard[];
  dealerCards: PlayingCard[];
  dealerCardsHidden: boolean;
  communityCards: PlayingCard[];
  playerHandName: string;
  dealerHandName: string;
  resultText: string;
  lastDelta: number;
  canCheck: boolean;
  callAmount: number;
  minRaise: number;
  dealAnim: number;
}

export interface BaccaratState {
  phase: 'idle' | 'dealing' | 'settled';
  bet: number;
  betSide: BaccaratBetSide | null;
  playerCards: PlayingCard[];
  bankerCards: PlayingCard[];
  playerTotal: number;
  bankerTotal: number;
  winner: BaccaratBetSide | null;
  lastDelta: number;
  resultText: string;
  dealAnim: number;
}

export const CASINO_STATIONS: Record<CasinoGameKind, { playerPos: Vec3; playerYaw: number; focus: Vec3 }> = {
  slots: {
    playerPos: { x: -11.0, y: 0, z: -15.4 },
    playerYaw: 0,
    focus: { x: -11.0, y: 1.42, z: -17.5 }
  },
  juggler: {
    playerPos: { x: -20.15, y: 0, z: -12.5 },
    playerYaw: Math.PI / 2,
    focus: { x: -22.2, y: 1.42, z: -12.5 }
  },
  blackjack: {
    playerPos: { x: 0, y: 0, z: -8.8 },
    playerYaw: 0,
    focus: { x: 0, y: 1.05, z: -11.0 }
  },
  poker: {
    playerPos: { x: -6.5, y: 0, z: 4.4 },
    playerYaw: 0,
    focus: { x: -6.5, y: 1.02, z: 2.0 }
  },
  baccarat: {
    playerPos: { x: 6.5, y: 0, z: 4.4 },
    playerYaw: 0,
    focus: { x: 6.5, y: 1.02, z: 2.0 }
  },
  roulette: {
    playerPos: { x: 16.8, y: 0, z: -8.0 },
    playerYaw: -Math.PI / 2,
    focus: { x: 19.5, y: 1.08, z: -8.0 }
  }
};

export interface PlayingCard {
  rank: string;
  suit: '♠' | '♥' | '♦' | '♣';
  value: number;
}

export interface CasinoState {
  activeGame: CasinoGameKind;
  busy: boolean;
  playerAction: 'idle' | 'pull_lever' | 'place_chips' | 'celebrate' | 'shrug';
  playerActionTimer: number;
  lastMessage: string;
  lastDelta: number;
  // Slots (3D rotating drums + articulated lever)
  slotsPhase: 'idle' | 'pulling' | 'spinning' | 'payout';
  slotsElapsedSec: number;
  slotsBet: number;
  slotsLeverPull: number;
  slotsReelAngles: [number, number, number];
  slotsReelLocked: [boolean, boolean, boolean];
  slotsWinGlow: number;
  slotsReels: [string, string, string];
  slotsSpinId: number;
  // Roulette (3D spinning wheel + counter-rotating ivory ball + felt chip placement)
  roulettePhase: 'idle' | 'spinning' | 'dropping' | 'settled';
  rouletteElapsedSec: number;
  rouletteBet: number;
  rouletteBetType: RouletteBetType | null;
  rouletteWheelAngle: number;
  rouletteBallAngle: number;
  rouletteBallRadius: number;
  rouletteBallHeight: number;
  rouletteNumber: number | null;
  rouletteColor: 'red' | 'black' | 'green' | null;
  rouletteSpinId: number;
  // Blackjack (3D flying cards + dealer hole card flip + stacked chips)
  bjPhase: 'idle' | 'dealing' | 'player_turn' | 'dealer_reveal' | 'dealer_draw' | 'settled';
  bjActive: boolean;
  bjBet: number;
  bjDoubled: boolean;
  bjDealerHoleHidden: boolean;
  bjHoleFlipProgress: number;
  bjPlayerHand: PlayingCard[];
  bjDealerHand: PlayingCard[];
  bjPlayerCardAnim: number[];
  bjDealerCardAnim: number[];
  bjPlayerTotal: number;
  bjDealerTotal: number;
  bjDealerVisibleTotal: number;
  bjDealerReach: number;
  bjStatus: 'idle' | 'playing' | 'win' | 'blackjack' | 'lose' | 'push';
  // Authentic 9-machine 21-koma Juggler parlor (20/100/500 x 3 each)
  activeJugglerId: string | null;
  jugglerMachines: JugglerMachineState[];
  // Poker (Texas Hold'em) & Baccarat (Punto Banco)
  poker: PokerState;
  baccarat: BaccaratState;
}

export type GraphicsQuality = 'ultra' | 'high' | 'standard';

export type KeyAction =
  | 'moveForward' | 'moveBack' | 'moveLeft' | 'moveRight'
  | 'sprint' | 'jump' | 'crouch'
  | 'interact' | 'vehicle' | 'mask'
  | 'fire' | 'aim' | 'meleePunch' | 'meleeKick'
  | 'shout' | 'subdue' | 'suppressor' | 'smoke' | 'medkit'
  | 'reload' | 'firstPerson' | 'inventory' | 'weaponWheel' | 'holster'
  | 'weapon1' | 'weapon2' | 'weapon3' | 'weapon4'
  | 'mute'
  | 'casinoLeave'
  | 'jugglerLever' | 'jugglerStop1' | 'jugglerStop2' | 'jugglerStop3'
  | 'jugglerInsertMedal' | 'jugglerMaxBet' | 'jugglerSingleBet' | 'jugglerEject'
  | 'jugglerCashIn1k' | 'jugglerCashIn10k' | 'jugglerDispense' | 'jugglerCardEject' | 'jugglerDolubako';

export type KeybindMap = Record<KeyAction, string>;

export const DEFAULT_KEYBINDS: KeybindMap = {
  moveForward: 'KeyW',
  moveBack: 'KeyS',
  moveLeft: 'KeyA',
  moveRight: 'KeyD',
  sprint: 'ShiftLeft',
  jump: 'Space',
  crouch: 'KeyC',
  interact: 'KeyE',
  vehicle: 'KeyF',
  mask: 'KeyM',
  fire: 'Mouse0',
  aim: 'Mouse2',
  meleePunch: 'KeyZ',
  meleeKick: 'KeyK',
  shout: 'KeyQ',
  subdue: 'KeyT',
  suppressor: 'KeyX',
  smoke: 'KeyG',
  medkit: 'KeyH',
  reload: 'KeyR',
  firstPerson: 'KeyV',
  inventory: 'Tab',
  weaponWheel: 'KeyB',
  holster: 'KeyN',
  weapon1: 'Digit1',
  weapon2: 'Digit2',
  weapon3: 'Digit3',
  weapon4: 'Digit4',
  mute: 'KeyU',
  casinoLeave: 'KeyL',
  jugglerLever: 'Space',
  jugglerStop1: 'KeyA',
  jugglerStop2: 'KeyS',
  jugglerStop3: 'KeyD',
  jugglerInsertMedal: 'KeyF',
  jugglerMaxBet: 'KeyB',
  jugglerSingleBet: 'KeyV',
  jugglerEject: 'KeyR',
  jugglerCashIn1k: 'Digit1',
  jugglerCashIn10k: 'Digit2',
  jugglerDispense: 'Digit3',
  jugglerCardEject: 'Digit4',
  jugglerDolubako: 'KeyG'
};

export function formatKeyCode(code: string): string {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  if (/^Numpad[0-9]$/.test(code)) return `Num${code.slice(6)}`;
  const special: Record<string, string> = {
    Mouse0: '左クリック',
    Mouse1: '中クリック',
    Mouse2: '右クリック',
    Mouse3: 'サイド戻',
    Mouse4: 'サイド進',
    ShiftLeft: 'Shift',
    ShiftRight: 'RShift',
    ControlLeft: 'Ctrl',
    ControlRight: 'RCtrl',
    AltLeft: 'Alt',
    AltRight: 'RAlt',
    Space: 'Space',
    Tab: 'Tab',
    Enter: 'Enter',
    Backspace: 'BS',
    ArrowUp: '↑',
    ArrowDown: '↓',
    ArrowLeft: '←',
    ArrowRight: '→',
    Minus: '-',
    Equal: '=',
    BracketLeft: '[',
    BracketRight: ']',
    Semicolon: ';',
    Quote: "'",
    Comma: ',',
    Period: '.',
    Slash: '/',
    Backslash: '\\',
    Backquote: '`'
  };
  return special[code] ?? code;
}

export interface GameSettings {
  mouseSensitivity: number;
  masterVolume: number;
  fov: number;
  cameraShake: boolean;
  reduceMotion: boolean;
  graphicsQuality: GraphicsQuality;
  keybinds: KeybindMap;
}

export const DEFAULT_SETTINGS: GameSettings = {
  mouseSensitivity: 0.75,
  masterVolume: 0.7,
  fov: 65,
  cameraShake: true,
  reduceMotion: false,
  graphicsQuality: 'ultra',
  keybinds: { ...DEFAULT_KEYBINDS }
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
  medkitCount: number;
  maxMedkits: number;
  shoutCooldown: number;
  carTuning: CarTuningState;
  subduePrompt: string | null;
  weaponState: WeaponRuntimeState;
  /** Unified carried money — usable anywhere, at risk when busted/KO'd in the city! */
  cash: number;
  /** Pocket Juggler medals grouped by denomination (20 / 100 / 500). */
  medals: Record<JugglerDenom, number>;
  /** Carried red Dolubako trays heaped with medals (NOT cashable directly — pour into Medal Counter!). */
  dolubakoItems: DolubakoItem[];
  /** Thermal paper receipts printed by the Medal Counter (exchange at Prize Exchange for gold prizes). */
  jugglerReceipts: JugglerReceipt[];
  /** $5,000 large gold special prizes obtained at Casino Prize Exchange. */
  goldPrizesLarge: number;
  /** $1,000 medium gold special prizes obtained at Casino Prize Exchange. */
  goldPrizesMedium: number;
  /** $500 small gold special prizes obtained at Casino Prize Exchange. */
  goldPrizesSmall: number;
  /** Ejected IC card cash waiting to be refunded at the Settlement Machine. */
  icCardBalance: number;
  /** If time.dayCount <= persuasionDebuffUntilDay, persuasion checks are severely penalized. */
  persuasionDebuffUntilDay: number;
  meleeAnim: 'none' | 'punch' | 'kick';
  meleeAnimTimer: number;
  activeBrawlNpcId: string | null;
  activeBrawlOrigin: 'none' | 'bribe' | 'persuade' | 'fight' | 'thief';
  activeBrawlBribeAmount: number;
  activeJugglerId: string | null;
  nearbyDolubakoMachineId: string | null;
  nearbyConfrontNpcId: string | null;
  /** Silently flipped to true once police sightings/notoriety pass threshold (NO HUD notification!). */
  isWantedCriminal: boolean;
  policeSightings: number;
  notorietyScore: number;
  garageTier: 0 | 1 | 2;
  storedVehicles: Array<{ kind: 'civilian' | 'motorcycle'; colorHex: number; bayIndex: number }>;
  /** Safe money stored inside the Home Safe — protected from street busts! */
  vaultCash: number;
  hasHomeSafe: boolean;
  hasHomeSafeMk2: boolean;
  houseTier: 0 | 1 | 2;
  homeStash: LootItem[];
  jukeboxPlaying: boolean;
  barBuffRemainingSec: number;
  ownedBusinesses: BusinessId[];
  lastSavedAt: number | null;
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

export type VehicleKind = 'getaway' | 'police' | 'civilian' | 'motorcycle' | 'tank';

export interface VehicleState {
  id: string;
  kind: VehicleKind;
  colorHex?: number;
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
  turretYaw?: number;
  leanAngle?: number;
  storedInHome?: boolean;
}

export type NpcArchetype = 'bruiser' | 'agile_elder' | 'weak_elder' | 'average';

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
  | 'melee_punch'
  | 'melee_kick'
  | 'hurt'
  | 'down';

export interface NpcState {
  id: string;
  role: NpcRole;
  archetype: NpcArchetype;
  displayName: string;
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
  occupiedJugglerId: string | null;
  stolenMedals: { denom: JugglerDenom; count: number } | null;
  brawlActive: boolean;
  meleeAnim: 'none' | 'punch' | 'kick' | 'hurt';
  meleeAnimTimer: number;
  harassWinCount: number;
  alive: boolean;
  variant: number;
}

export interface ActiveConfrontation {
  npcId: string;
  npcName: string;
  archetype: NpcArchetype;
  context: 'casino_seat' | 'casino_thief' | 'street';
  machineId: string | null;
  message: string;
  persuasionDebuffed: boolean;
  bribeAvailable: boolean;
  persuadeAvailable: boolean;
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
  cashAtRisk: number;
  timeRemainingSec: number;
  totalTimeSec: number;
}

export type GamePhase =
  | 'title'
  | 'playing'
  | 'paused'
  | 'shop'
  | 'inventory'
  | 'looting'
  | 'casino'
  | 'confront'
  | 'exchange'
  | 'settlement'
  | 'girls_bar'
  | 'wanted_board'
  | 'caught'
  | 'gameover';

export type GirlsBarGirlId = 'reina' | 'miyu' | 'karen';
export type GirlsBarDrinkId = 'cast_drink' | 'cocktail' | 'champagne' | 'dom_perignon' | 'champagne_tower';
export type GirlsBarEnding = 'none' | 'customer_only' | 'tease_friendzone' | 'take_home_success';

export interface GirlsBarChoice {
  id: string;
  text: string;
}

export interface GirlsBarGirlProgress {
  id: GirlsBarGirlId;
  name: string;
  title: string;
  visits: number;
  lastVisitDay: number;
  affection: number;
  trust: number;
  totalSpent: number;
  conquered: boolean;
}

export interface GirlsBarState {
  activeGirlId: GirlsBarGirlId | null;
  turnIndex: number;
  maxTurnsPerVisit: number;
  dialogue: string;
  choices: GirlsBarChoice[];
  girls: Record<GirlsBarGirlId, GirlsBarGirlProgress>;
  visitedToday: Record<GirlsBarGirlId, boolean>;
  lastEnding: GirlsBarEnding;
  endingMessage: string | null;
  canInviteAfter: boolean;
}

export interface WantedBoardState {
  visible: boolean;
  playerListed: boolean;
  bountyAmount: number;
  charges: string[];
  sightingsCount: number;
  otherFugitives: Array<{ name: string; bounty: number; crime: string }>;
}

export interface HelicopterState {
  active: boolean;
  pos: Vec3;
  yaw: number;
  rotorAngle: number;
  spotlightTarget: Vec3;
  hp: number;
  maxHp: number;
  firing: boolean;
}

export interface GameStats {
  heistsCompleted: number;
  totalCashEarned: number;
  timesBusted: number;
  raidsSurvived: number;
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
  | { type: 'saved' }
  | { type: 'mask_toggle'; isMasked: boolean }
  | {
      type: 'gunshot';
      pos: Vec3;
      dir: Vec3;
      endPos: Vec3;
      weapon: WeaponId | 'police_pistol' | 'raider_rifle' | 'turret';
      fromPlayer: boolean;
      suppressed?: boolean;
    }
  | { type: 'hit_spark'; pos: Vec3; normal: Vec3 }
  | { type: 'glass_shatter'; pos: Vec3; glassId?: string; heavy?: boolean }
  | { type: 'drill_sparks'; pos: Vec3 }
  | { type: 'drill_jam'; pos: Vec3; nodeId: string }
  | { type: 'vault_open'; pos: Vec3; nodeId: string }
  | { type: 'back_door_open'; pos: Vec3; nodeId: string }
  | { type: 'loot_revealed'; pos: Vec3; item: LootItem }
  | { type: 'loot_grabbed'; pos: Vec3; name: string; value: number }
  | { type: 'alarm_triggered'; buildingId: EnterableBuildingId; reason: string }
  | { type: 'fence_sold'; pos: Vec3; count: number; earned: number }
  | { type: 'extracted'; pos: Vec3; cashCarried: number; lootCount: number }
  | { type: 'shout'; pos: Vec3; affectedCount: number }
  | { type: 'npc_subdued'; pos: Vec3; method: 'zip_tie' | 'takedown' }
  | { type: 'smoke_deployed'; pos: Vec3 }
  | { type: 'breaker_tripped'; buildingId: EnterableBuildingId; pos: Vec3; durationSec: number }
  | { type: 'vehicle_door'; vehicleId: string; pos: Vec3; entering: boolean; isPlayer: boolean }
  | { type: 'wanted_changed'; level: 0 | 1 | 2 | 3 | 4; previous: 0 | 1 | 2 | 3 | 4 }
  | { type: 'raid_started'; wave: number; raiderCount: number }
  | { type: 'raid_ended'; victory: boolean; reward: number; stolenCash: number }
  | { type: 'barricade_hit'; pos: Vec3; remainingHp: number; maxHp: number }
  | { type: 'turret_fire'; from: Vec3; to: Vec3 }
  | { type: 'casino_result'; game: CasinoGameKind; delta: number; jackpot?: boolean }
  | {
      type: 'casino_sfx';
      kind:
        | 'lever_pull'
        | 'reel_stop'
        | 'coin_drop'
        | 'chip_place'
        | 'card_slide'
        | 'card_flip'
        | 'wheel_launch'
        | 'ball_tick'
        | 'ball_drop'
        | 'juggler_bet'
        | 'juggler_lever'
        | 'juggler_stop'
        | 'juggler_gako'
        | 'juggler_payout'
        | 'juggler_replay'
        | 'juggler_fanfare_big'
        | 'juggler_fanfare_reg'
        | 'juggler_fanfare_gunkan'
        | 'juggler_fanfare_destiny'
        | 'juggler_wait'
        | 'juggler_medal_in'
        | 'juggler_eject'
        | 'juggler_dolubako'
        | 'juggler_sand_dispense'
        | 'juggler_card_eject'
        | 'juggler_payout_tick'
        | 'juggler_counter_pour'
        | 'juggler_receipt_print'
        | 'poker_chip'
        | 'baccarat_deal';
      pos: Vec3;
    }
  | { type: 'melee_swing'; pos: Vec3; kind: 'punch' | 'kick'; hit: boolean; fromPlayer: boolean }
  | { type: 'brawl_result'; victory: boolean; fine: number; message: string }
  | { type: 'tank_cannon'; from: Vec3; to: Vec3; explosionPos: Vec3 }
  | { type: 'heli_fire'; from: Vec3; to: Vec3 }
  | { type: 'roadkill'; pos: Vec3; role: NpcRole }
  | { type: 'girls_bar_sfx'; kind: 'pour' | 'champagne_pop' | 'heart' | 'awkward' }
  | { type: 'medkit_used'; healed: number }
  | { type: 'income_paid'; amount: number; day: number }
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
  time: TimeState;
  raid: RaidState;
  activeContainer: ActiveContainerState | null;
  inventoryHomeAccess: boolean;
  casino: CasinoState;
  activeConfrontation: ActiveConfrontation | null;
  exchangeMode: 'casino_medal_counter' | 'casino_prize' | 'tuc_cash' | 'ic_settlement' | null;
  helicopter: HelicopterState | null;
  girlsBar: GirlsBarState;
  wantedBoard: WantedBoardState | null;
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
  medkitPressed: boolean;
  meleePunchPressed: boolean;
  meleeKickPressed: boolean;
  jugglerInsertHeld: boolean;
  jugglerInsertPressed: boolean;
  fireHeld: boolean;
  firePressed: boolean;
  aimHeld: boolean;
  reloadPressed: boolean;
  firstPersonTogglePressed: boolean;
  weaponSlotPressed: 1 | 2 | 3 | 4 | null;
  lookDeltaYaw: number;
  lookDeltaPitch: number;
}

export interface HudCallbacks {
  onStartNewGame: () => void;
  onContinueGame: () => void;
  onResume: () => void;
  onTogglePause: () => void;
  onManualSave: () => void;
  onReturnToTitle: () => void;
  onCloseShop: () => void;
  onBuyItem: (itemId: ShopItemSpec['id']) => void;
  onOpenInventory: () => void;
  onCloseInventory: () => void;
  onEquipWeapon: (id: WeaponId) => void;
  onToggleHolster: () => void;
  onToggleSuppressor: () => void;
  onUseMedkit: () => void;
  onDropLootItem: (itemId: string) => void;
  onStashLootItem: (itemId: string) => void;
  onTakeStashItem: (itemId: string) => void;
  onDepositVault: (amount: number) => void;
  onWithdrawVault: (amount: number) => void;
  onTakeContainerSlot: (slotId: string) => void;
  onTakeAllRevealed: () => void;
  onCloseContainer: () => void;
  onRepairBarricade: () => void;
  onSleepToHour: (hour: number) => void;
  onCloseCasino: () => void;
  onPlaySlots: (bet: number) => void;
  onJugglerCashIn: (amount: 1000 | 10000) => void;
  onJugglerDispenseMedals: () => void;
  onJugglerEjectCard: () => void;
  onJugglerInsertMedalStep: () => void;
  onJugglerBet: (medals: 1 | 2 | 3) => void;
  onJugglerLever: () => void;
  onJugglerStop: (reelIndex: 0 | 1 | 2) => void;
  onJugglerEjectCredits: () => void;
  onJugglerTransferTrayToDolubako: (machineId: string) => void;
  onJugglerPickupDolubako: (machineId: string) => void;
  onJugglerPourDolubakoToTray: (dolubakoId: string) => void;
  onJugglerCollectTray: (machineId: string) => void;
  onPlayRoulette: (bet: number, betType: RouletteBetType) => void;
  onBjStart: (bet: number) => void;
  onBjHit: () => void;
  onBjStand: () => void;
  onBjDouble: () => void;
  onPokerStart: (ante: number) => void;
  onPokerCheckCall: () => void;
  onPokerRaise: (amount: number) => void;
  onPokerFold: () => void;
  onBaccaratPlay: (bet: number, side: BaccaratBetSide) => void;
  onCloseExchange: () => void;
  onCountDolubakoToReceipt: (dolubakoId?: string) => void;
  onExchangeReceiptsForPrizes: () => void;
  onExchangeMedalsForPrizes: (denom?: JugglerDenom) => void;
  onExchangePrizesForCash: () => void;
  onSettleIcCard: () => void;
  onConfrontPersuade: () => void;
  onConfrontBribe: (amount: number) => void;
  onConfrontFight: () => void;
  onCloseConfrontation: () => void;
  onStreetConfrontExtort: () => void;
  onGirlsBarSelectGirl: (girlId: GirlsBarGirlId) => void;
  onGirlsBarChoose: (choiceId: string) => void;
  onGirlsBarOrderDrink: (drinkId: GirlsBarDrinkId) => void;
  onGirlsBarInviteAfter: () => void;
  onCloseGirlsBar: () => void;
  onCloseWantedBoard: () => void;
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
  manualSave(): void;
  returnToTitle(): void;
  togglePause(): void;
  setPaused(paused: boolean): void;
  closeShop(): void;
  buyItem(itemId: ShopItemSpec['id']): { ok: boolean; reason?: string };
  openInventory(): void;
  closeInventory(): void;
  equipWeapon(id: WeaponId): void;
  toggleHolster(): void;
  toggleSuppressor(): void;
  useMedkit(): void;
  dropLootItem(itemId: string): void;
  stashLootItem(itemId: string): void;
  takeStashItem(itemId: string): void;
  depositVault(amount: number): void;
  withdrawVault(amount: number): void;
  takeContainerSlot(slotId: string): void;
  takeAllRevealed(): void;
  closeContainer(): void;
  repairBarricade(): void;
  sleepToHour(hour: number): void;
  closeCasino(): void;
  playSlots(bet: number): void;
  jugglerCashIn(amount: 1000 | 10000): void;
  jugglerDispenseMedals(): void;
  jugglerEjectCard(): void;
  jugglerInsertMedalStep(): void;
  jugglerBet(medals: 1 | 2 | 3): void;
  jugglerLever(): void;
  jugglerStop(reelIndex: 0 | 1 | 2): void;
  jugglerEjectCredits(): void;
  jugglerTransferTrayToDolubako(machineId: string): void;
  jugglerPickupDolubako(machineId: string): void;
  jugglerPourDolubakoToTray(dolubakoId: string): void;
  jugglerCollectTray(machineId: string): void;
  playRoulette(bet: number, betType: RouletteBetType): void;
  bjStart(bet: number): void;
  bjHit(): void;
  bjStand(): void;
  bjDouble(): void;
  pokerStart(ante: number): void;
  pokerCheckCall(): void;
  pokerRaise(amount: number): void;
  pokerFold(): void;
  baccaratPlay(bet: number, side: BaccaratBetSide): void;
  closeExchange(): void;
  countDolubakoToReceipt(dolubakoId?: string): void;
  exchangeReceiptsForPrizes(): void;
  exchangeMedalsForPrizes(denom?: JugglerDenom): void;
  exchangePrizesForCash(): void;
  settleIcCard(): void;
  confrontPersuade(): void;
  confrontBribe(amount: number): void;
  confrontFight(): void;
  closeConfrontation(): void;
  streetConfrontExtort(): void;
  girlsBarSelectGirl(girlId: GirlsBarGirlId): void;
  girlsBarChoose(choiceId: string): void;
  girlsBarOrderDrink(drinkId: GirlsBarDrinkId): void;
  girlsBarInviteAfter(): void;
  closeGirlsBar(): void;
  closeWantedBoard(): void;
  resolveCaught(choice: 'surrender' | 'bribe' | 'fight'): void;
  resetSave(): void;
  hasSaveData(): boolean;
}

export interface LoadingOverlayState {
  visible: boolean;
  title?: string;
  detail?: string;
  progress?: number;
  tip?: string;
}

export interface IWorldRenderer {
  update(snapshot: GameSnapshot, events: GameEvent[], dt: number): void;
  prepareView?(snapshot: GameSnapshot): void;
  pickCasinoObject?(ndcX: number, ndcY: number): { kind: 'dolubako' | 'juggler_eject'; machineId: string } | null;
  resize(width: number, height: number): void;
  dispose(): void;
}

export interface IHudController {
  update(snapshot: GameSnapshot, events: GameEvent[], isMuted: boolean): void;
  setLoading?(state: LoadingOverlayState): void;
  openDolubakoPrompt?(machineId: string): void;
  setWeaponWheelOpen?(open: boolean): void;
  moveWeaponWheel?(dx: number, dy: number): void;
  confirmWeaponWheel?(): void;
  isWeaponWheelOpen?(): boolean;
  isCapturingKeybind?(): boolean;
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

export const LOOT_ICON_MAP: Record<string, string> = {
  '高級ウイスキー箱': 'whiskey_case',
  '輸入タバコカートン': 'cigarette_carton',
  '切手＆金券フォルダ': 'stamp_voucher_folder',
  '高級コスメセット': 'luxury_cosmetics',
  '希少鎮痛剤パック': 'rare_painkillers',
  '規制医療キット': 'regulated_medkit',
  '商品券': 'gift_voucher',
  '限定コイン': 'limited_coin',
  '高級葉巻': 'luxury_cigar',
  '消毒液': 'antiseptic_bottle',
  '栄養剤': 'energy_tonic',
  '医療器具': 'surgical_tools',
  '最新ゲーミングPC': 'gaming_pc',
  'ヴィンテージカメラ': 'vintage_camera',
  '高級オーディオ機器': 'hifi_audio',
  '暗号ハードウォレット': 'crypto_wallet',
  'メモリカード': 'memory_card',
  '小型SSD': 'compact_ssd',
  '限定チップ': 'limited_microchip',
  '試作半導体モジュール': 'prototype_chip_module',
  '企業機密ドライブ＆金貨': 'secret_drive_gold',
  '硬貨パック箱': 'coin_pack_box',
  'ダイヤのネックレス': 'diamond_necklace',
  'プラチナ腕時計': 'platinum_watch',
  'エメラルドリング': 'emerald_ring',
  '未加工ダイヤ原石袋': 'raw_diamond_pouch',
  '銀のピアス': 'silver_earrings',
  '真珠のブローチ': 'pearl_brooch',
  'ルビーの指輪': 'ruby_ring',
  '館長室の秘蔵宝石': 'curator_treasured_gem',
  '名画「夕暮れの湾」': 'sunset_bay_painting',
  '古代ブロンズ像': 'ancient_bronze_statue',
  '現代アート限定版画': 'modern_art_print',
  '図録': 'art_catalog',
  '署名入り素描': 'signed_sketch',
  '限定リトグラフ': 'limited_lithograph',
  '貸金庫の金貨セット': 'safe_gold_coins',
  '無記名債券ファイル': 'bearer_bonds_file',
  '純金インゴット箱 (西)': 'gold_ingot_box',
  '純金インゴット箱 (東)': 'gold_ingot_box',
  '機密プラチナ＆ダイヤ箱': 'platinum_diamond_case',
  '銀貨ロール': 'silver_coin_roll',
  '記念金貨': 'commemorative_gold_coin',
  'プラチナバー': 'platinum_bar'
};

const LOOT_CATEGORY_FALLBACK: Record<LootCategory, string> = {
  consumables: 'gift_voucher',
  medical: 'regulated_medkit',
  electronics: 'compact_ssd',
  jewelry: 'emerald_ring',
  art: 'sunset_bay_painting',
  bullion: 'gold_ingot_box'
};

export function getLootIconKey(itemName: string, category?: LootCategory): string {
  const direct = LOOT_ICON_MAP[itemName];
  if (direct) return direct;
  if (itemName.startsWith('純金インゴット箱')) return 'gold_ingot_box';
  return category ? LOOT_CATEGORY_FALLBACK[category] : 'gold_ingot_box';
}
