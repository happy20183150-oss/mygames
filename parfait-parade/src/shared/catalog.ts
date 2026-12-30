import type {
  AchievementId,
  ActId,
  AtelierUpgradeId,
  BossKind,
  CharacterId,
  CharmId,
  EnemyKind,
  EvolutionId,
  SlotSymbolId,
  StageId,
  WeaponId,
} from './types';

export const WORLD_WIDTH = 1320;
export const WORLD_HEIGHT = 1760;
export const RUN_DURATION_SEC = 210;
export const MAX_WEAPON_SLOTS = 4;
export const MAX_CHARM_SLOTS = 4;
export const MAX_ITEM_LEVEL = 5;
export const FEVER_MAX_GAUGE = 100;
export const FEVER_DURATION_SEC = 10;
export const COMBO_WINDOW_SEC = 3.2;
export const PLAYER_RADIUS = 19;
export const STORAGE_KEY = 'parfait_parade_save_v1';
export const INITIAL_WELCOME_COINS = 50;
export const EVOLUTION_REQUIRED_WEAPON_LEVEL = 3;
export const EVOLUTION_REQUIRED_CHARM_LEVEL = 1;
export const SLOT_WIN_ODDS = 99;

export interface SlotSymbolDef {
  id: SlotSymbolId;
  name: string;
  emoji: string;
  color: string;
}

export const SLOT_SYMBOLS: SlotSymbolDef[] = [
  { id: 'berry', name: 'いちご', emoji: '🍓', color: '#ff6b9d' },
  { id: 'pudding', name: 'ぷりん', emoji: '🍮', color: '#ffd45d' },
  { id: 'macaron', name: 'マカロン', emoji: '🧁', color: '#a8e6cf' },
  { id: 'star', name: 'おほしさま', emoji: '⭐', color: '#74c0fc' },
  { id: 'crown', name: 'おうかん', emoji: '👑', color: '#ffb703' },
  { id: 'rainbow', name: 'にじ', emoji: '🌈', color: '#d0b3ff' },
];

export const SLOT_SYMBOL_BY_ID: Record<SlotSymbolId, SlotSymbolDef> = {
  berry: SLOT_SYMBOLS[0],
  pudding: SLOT_SYMBOLS[1],
  macaron: SLOT_SYMBOLS[2],
  star: SLOT_SYMBOLS[3],
  crown: SLOT_SYMBOLS[4],
  rainbow: SLOT_SYMBOLS[5],
};

export interface StageDef {
  id: StageId;
  name: string;
  shortName: string;
  subtitle: string;
  description: string;
  difficulty: 1 | 2 | 3 | 4;
  enemyHpMult: number;
  enemyDmgMult: number;
  enemySpeedMult: number;
  spawnRateMult: number;
  bossHpMult: number;
  coinMult: number;
  scoreMult: number;
  primaryColor: string;
  accentColor: string;
  icon: string;
  actTitles: readonly [string, string, string];
}

export const STAGES: StageDef[] = [
  {
    id: 'parfait_promenade',
    name: 'パフェ・プロムナード',
    shortName: 'パフェ草原',
    subtitle: '★1・いちごミルクの定番コース',
    description: 'ふんわり甘い草原でパレードの腕だめし！',
    difficulty: 1,
    enemyHpMult: 1.0,
    enemyDmgMult: 1.0,
    enemySpeedMult: 1.0,
    spawnRateMult: 1.0,
    bossHpMult: 1.0,
    coinMult: 1.0,
    scoreMult: 1.0,
    primaryColor: '#ff9ec7',
    accentColor: '#ff5f96',
    icon: '🍓',
    actTitles: ['いちごミルクの朝', 'ソーダキャンディの夕暮れ', '星空パフェの夜'],
  },
  {
    id: 'matcha_garden',
    name: 'まっちゃ・スイーツ庭園',
    shortName: 'まっちゃ庭園',
    subtitle: '★2・お茶目な弾幕いっぱい和カフェ',
    description: 'ティーカップ妖精やビスケット騎士がぞくぞく登場！',
    difficulty: 2,
    enemyHpMult: 1.35,
    enemyDmgMult: 1.25,
    enemySpeedMult: 1.12,
    spawnRateMult: 1.18,
    bossHpMult: 1.4,
    coinMult: 1.35,
    scoreMult: 1.3,
    primaryColor: '#a8e6a3',
    accentColor: '#56a35c',
    icon: '🍵',
    actTitles: ['新茶クリームの朝露', 'さくら抹茶の夕茶会', '月見だんごの夜庭園'],
  },
  {
    id: 'choco_volcano',
    name: 'とろけるチョコ・カーニバル',
    shortName: 'チョコ祭',
    subtitle: '★3・超スピードお菓子トレイン襲来',
    description: 'グミベアとお菓子列車が猛ダッシュで押し寄せる！',
    difficulty: 3,
    enemyHpMult: 1.75,
    enemyDmgMult: 1.5,
    enemySpeedMult: 1.22,
    spawnRateMult: 1.32,
    bossHpMult: 1.85,
    coinMult: 1.75,
    scoreMult: 1.65,
    primaryColor: '#d99b66',
    accentColor: '#8c4b27',
    icon: '🍫',
    actTitles: ['ミルクチョコの広場', 'キャラメル噴水の夕暮れ', 'ビターガナッシュの祝祭'],
  },
  {
    id: 'galaxy_patisserie',
    name: 'ゆめかわ銀河パティスリー',
    shortName: '銀河パティスリー',
    subtitle: '★4・全種ミックス＆エリート祭',
    description: 'いちばん手ごわい星屑の決戦！コイン＆スコア大爆発！',
    difficulty: 4,
    enemyHpMult: 2.25,
    enemyDmgMult: 1.8,
    enemySpeedMult: 1.32,
    spawnRateMult: 1.48,
    bossHpMult: 2.4,
    coinMult: 2.2,
    scoreMult: 2.1,
    primaryColor: '#c79bff',
    accentColor: '#7a52d4',
    icon: '🌌',
    actTitles: ['わたあめ星雲の入口', 'オーロラキャンディ街道', '虹色ミルキーウェイ城'],
  },
];

export const STAGE_BY_ID: Record<StageId, StageDef> = {
  parfait_promenade: STAGES[0],
  matcha_garden: STAGES[1],
  choco_volcano: STAGES[2],
  galaxy_patisserie: STAGES[3],
};

export interface CharacterDef {
  id: CharacterId;
  name: string;
  title: string;
  description: string;
  unlockCost: number;
  starterWeapon: WeaponId;
  baseHp: number;
  baseSpeed: number;
  baseAtkMult: number;
  baseCritChance: number;
  baseMagnetRadius: number;
  dashCooldown: number;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  icon: string;
}

export const CHARACTERS: CharacterDef[] = [
  {
    id: 'milfy',
    name: 'ミルフィ',
    title: 'うさぎパティシエ',
    description: '均衡型。ダッシュ後にクリーム弾を残して追撃するよ！',
    unlockCost: 0,
    starterWeapon: 'strawberry_wand',
    baseHp: 110,
    baseSpeed: 235,
    baseAtkMult: 1.0,
    baseCritChance: 0.1,
    baseMagnetRadius: 110,
    dashCooldown: 1.45,
    primaryColor: '#ff9ec7',
    secondaryColor: '#fff5fa',
    accentColor: '#ff5f96',
    icon: '🐰',
  },
  {
    id: 'pomupomu',
    name: 'ぽむぽむ',
    title: 'プリンひよこ',
    description: '高HPで安定感バツグン！ぷりんボムで広範囲をぽよん爆撃。',
    unlockCost: 80,
    starterWeapon: 'pudding_bomb',
    baseHp: 145,
    baseSpeed: 220,
    baseAtkMult: 1.05,
    baseCritChance: 0.08,
    baseMagnetRadius: 120,
    dashCooldown: 1.55,
    primaryColor: '#ffd45d',
    secondaryColor: '#fff8db',
    accentColor: '#a85a26',
    icon: '🍮',
  },
  {
    id: 'luna',
    name: 'るな',
    title: '星空こねこ',
    description: '足が速くマグネット広め！ラムネビームで連鎖感電。',
    unlockCost: 140,
    starterWeapon: 'ramune_beam',
    baseHp: 98,
    baseSpeed: 262,
    baseAtkMult: 1.08,
    baseCritChance: 0.14,
    baseMagnetRadius: 155,
    dashCooldown: 1.32,
    primaryColor: '#91a7ff',
    secondaryColor: '#edf2ff',
    accentColor: '#7be3ff',
    icon: '🐱',
  },
  {
    id: 'sugar',
    name: 'しゅがー',
    title: 'パステルユニコーン',
    description: '高会心＆ダッシュ回転速！虹マカロンで画面いっぱいに乱舞。',
    unlockCost: 220,
    starterWeapon: 'macaron_boomerang',
    baseHp: 115,
    baseSpeed: 252,
    baseAtkMult: 1.18,
    baseCritChance: 0.22,
    baseMagnetRadius: 135,
    dashCooldown: 1.15,
    primaryColor: '#d0b3ff',
    secondaryColor: '#fff0fb',
    accentColor: '#63e6be',
    icon: '🦄',
  },
];

export const CHARACTER_BY_ID: Record<CharacterId, CharacterDef> = {
  milfy: CHARACTERS[0],
  pomupomu: CHARACTERS[1],
  luna: CHARACTERS[2],
  sugar: CHARACTERS[3],
};

export interface WeaponDef {
  id: WeaponId;
  name: string;
  buddyName: string;
  description: string;
  color: string;
  accentColor: string;
  icon: string;
  pairedCharm: CharmId;
  evolutionId: EvolutionId;
  damage: readonly [number, number, number, number, number];
  cooldown: readonly [number, number, number, number, number];
  count: readonly [number, number, number, number, number];
}

export const WEAPONS: WeaponDef[] = [
  {
    id: 'strawberry_wand',
    name: 'いちごワンド',
    buddyName: 'いちごちゃん',
    description: 'いちばん近い敵へ甘酸っぱい苺ハート弾を連射するよ。',
    color: '#ff6b9d',
    accentColor: '#ffd4e5',
    icon: '🍓',
    pairedCharm: 'heart_ribbon',
    evolutionId: 'evo_strawberry_meteor',
    damage: [18, 25, 34, 44, 58],
    cooldown: [0.68, 0.6, 0.54, 0.47, 0.4],
    count: [1, 2, 2, 3, 4],
  },
  {
    id: 'pudding_bomb',
    name: 'ぷりんボム',
    buddyName: 'ぷりんくん',
    description: 'ぷるんと着弾してカラメル水たまりを残す範囲爆弾。',
    color: '#ffca4b',
    accentColor: '#9b5220',
    icon: '🍮',
    pairedCharm: 'caramel_crown',
    evolutionId: 'evo_royal_pudding',
    damage: [28, 38, 50, 64, 82],
    cooldown: [1.65, 1.5, 1.36, 1.24, 1.1],
    count: [1, 1, 2, 2, 3],
  },
  {
    id: 'macaron_boomerang',
    name: 'マカロンブーメラン',
    buddyName: 'まかろん',
    description: 'くるくる飛び出して往復で何度も敵を切り裂くよ。',
    color: '#a8e6cf',
    accentColor: '#ff9ec7',
    icon: '🧁',
    pairedCharm: 'rainbow_spoon',
    evolutionId: 'evo_macaron_galaxy',
    damage: [22, 30, 40, 52, 66],
    cooldown: [1.28, 1.16, 1.05, 0.94, 0.82],
    count: [1, 2, 2, 3, 4],
  },
  {
    id: 'whip_orbit',
    name: 'ホイップオービット',
    buddyName: 'ほいっぷ',
    description: '自分の周りをふわふわ周回して近づく敵も弾もガード！',
    color: '#fff5fb',
    accentColor: '#ff85b3',
    icon: '🍦',
    pairedCharm: 'sugar_bell',
    evolutionId: 'evo_angel_barrier',
    damage: [14, 20, 27, 36, 48],
    cooldown: [0.35, 0.33, 0.3, 0.28, 0.25],
    count: [2, 3, 4, 5, 6],
  },
  {
    id: 'ramune_beam',
    name: 'ラムネビーム',
    buddyName: 'らむねっち',
    description: 'しゅわっと弾ける稲妻が敵から敵へチェーン感電！',
    color: '#6ce5ff',
    accentColor: '#e3faff',
    icon: '⚡',
    pairedCharm: 'star_pierce',
    evolutionId: 'evo_star_constellation',
    damage: [24, 33, 44, 58, 76],
    cooldown: [1.35, 1.22, 1.1, 0.98, 0.86],
    count: [2, 3, 4, 5, 6],
  },
  {
    id: 'cotton_vortex',
    name: 'わたあめボルテックス',
    buddyName: 'わたあめ',
    description: '甘い渦を発生させて周囲の敵をぎゅっと吸い寄せダメージ！',
    color: '#e0b3ff',
    accentColor: '#ffe3fb',
    icon: '🍭',
    pairedCharm: 'fluffy_wing',
    evolutionId: 'evo_dream_blackhole',
    damage: [12, 17, 23, 30, 40],
    cooldown: [2.8, 2.55, 2.35, 2.1, 1.85],
    count: [1, 1, 2, 2, 3],
  },
];

export const WEAPON_BY_ID: Record<WeaponId, WeaponDef> = {
  strawberry_wand: WEAPONS[0],
  pudding_bomb: WEAPONS[1],
  macaron_boomerang: WEAPONS[2],
  whip_orbit: WEAPONS[3],
  ramune_beam: WEAPONS[4],
  cotton_vortex: WEAPONS[5],
};

export interface CharmDef {
  id: CharmId;
  name: string;
  description: string;
  color: string;
  icon: string;
  pairedWeapon: WeaponId;
  bonusLabel: string;
  bonusPerLevel: readonly [number, number, number, number, number];
}

export const CHARMS: CharmDef[] = [
  {
    id: 'heart_ribbon',
    name: 'ハートリボン',
    description: '攻撃力アップ！最大Lvでラブパワー全開。',
    color: '#ff7aa8',
    icon: '🎀',
    pairedWeapon: 'strawberry_wand',
    bonusLabel: '攻撃力',
    bonusPerLevel: [0.12, 0.24, 0.36, 0.5, 0.65],
  },
  {
    id: 'caramel_crown',
    name: 'キャラメルクラウン',
    description: '最大HPと自然回復力がアップ！',
    color: '#f5b041',
    icon: '👑',
    pairedWeapon: 'pudding_bomb',
    bonusLabel: '最大HP',
    bonusPerLevel: [18, 36, 56, 78, 105],
  },
  {
    id: 'rainbow_spoon',
    name: '虹スプーン',
    description: '会心率とスコア獲得量がグングン上昇。',
    color: '#76e4c1',
    icon: '🥄',
    pairedWeapon: 'macaron_boomerang',
    bonusLabel: '会心率',
    bonusPerLevel: [0.06, 0.12, 0.18, 0.25, 0.33],
  },
  {
    id: 'sugar_bell',
    name: 'シュガーベル',
    description: '攻撃クールタイムが短縮して手数が爆増！',
    color: '#ffe066',
    icon: '🔔',
    pairedWeapon: 'whip_orbit',
    bonusLabel: '攻撃速度',
    bonusPerLevel: [0.07, 0.14, 0.2, 0.26, 0.32],
  },
  {
    id: 'star_pierce',
    name: 'スターピアス',
    description: '星ジェム吸引範囲とFEVER上昇量がアップ！',
    color: '#74c0fc',
    icon: '⭐',
    pairedWeapon: 'ramune_beam',
    bonusLabel: '吸引範囲',
    bonusPerLevel: [0.22, 0.44, 0.68, 0.94, 1.25],
  },
  {
    id: 'fluffy_wing',
    name: 'ふわふわウイング',
    description: '移動速度とダッシュ回転率がアップして軽やかに回避！',
    color: '#d0bfff',
    icon: '🪽',
    pairedWeapon: 'cotton_vortex',
    bonusLabel: '移動速度',
    bonusPerLevel: [0.08, 0.15, 0.22, 0.29, 0.36],
  },
];

export const CHARM_BY_ID: Record<CharmId, CharmDef> = {
  heart_ribbon: CHARMS[0],
  caramel_crown: CHARMS[1],
  rainbow_spoon: CHARMS[2],
  sugar_bell: CHARMS[3],
  star_pierce: CHARMS[4],
  fluffy_wing: CHARMS[5],
};

export interface EvolutionDef {
  id: EvolutionId;
  name: string;
  description: string;
  weaponId: WeaponId;
  charmId: CharmId;
  color: string;
  accentColor: string;
  icon: string;
}

export const EVOLUTIONS: EvolutionDef[] = [
  {
    id: 'evo_strawberry_meteor',
    name: 'いちごメテオシャワー',
    description: '巨大な苺ケーキ隕石が降り注ぎ、着弾ごとに甘い衝撃波が炸裂！',
    weaponId: 'strawberry_wand',
    charmId: 'heart_ribbon',
    color: '#ff4f8b',
    accentColor: '#ffe0ec',
    icon: '☄️',
  },
  {
    id: 'evo_royal_pudding',
    name: 'ロイヤルぷりん大爆発',
    description: '王冠ぷりんが巨大なカラメル爆破＆回復ノヴァを巻き起こす！',
    weaponId: 'pudding_bomb',
    charmId: 'caramel_crown',
    color: '#ffb703',
    accentColor: '#7f3c0d',
    icon: '👑',
  },
  {
    id: 'evo_macaron_galaxy',
    name: 'マカロンギャラクシー',
    description: '虹色マカロンが全方向へ高速乱舞して画面中をきらめき掃討！',
    weaponId: 'macaron_boomerang',
    charmId: 'rainbow_spoon',
    color: '#ff8ad8',
    accentColor: '#7ef9ff',
    icon: '🌈',
  },
  {
    id: 'evo_angel_barrier',
    name: 'エンジェルクリーム結界',
    description: '天使の羽つきクリームが高速周回し、敵弾を消して守護するよ！',
    weaponId: 'whip_orbit',
    charmId: 'sugar_bell',
    color: '#ffffff',
    accentColor: '#ffb3d9',
    icon: '👼',
  },
  {
    id: 'evo_star_constellation',
    name: 'ほしぞらコンステレーション',
    description: '星空の電撃が広範囲の敵を星座のように結んで一斉浄化！',
    weaponId: 'ramune_beam',
    charmId: 'star_pierce',
    color: '#4dabf7',
    accentColor: '#ffe066',
    icon: '🌌',
  },
  {
    id: 'evo_dream_blackhole',
    name: 'ゆめいろブラックホール',
    description: '巨大な夢色ボルテックスが敵も宝石も一網打尽に吸い込む！',
    weaponId: 'cotton_vortex',
    charmId: 'fluffy_wing',
    color: '#9b5de5',
    accentColor: '#ff99c8',
    icon: '🪐',
  },
];

export const EVOLUTION_BY_ID: Record<EvolutionId, EvolutionDef> = {
  evo_strawberry_meteor: EVOLUTIONS[0],
  evo_royal_pudding: EVOLUTIONS[1],
  evo_macaron_galaxy: EVOLUTIONS[2],
  evo_angel_barrier: EVOLUTIONS[3],
  evo_star_constellation: EVOLUTIONS[4],
  evo_dream_blackhole: EVOLUTIONS[5],
};

export interface EnemyDef {
  kind: EnemyKind;
  name: string;
  description: string;
  baseHp: number;
  baseSpeed: number;
  radius: number;
  damage: number;
  score: number;
  xp: number;
  coinChance: number;
  actUnlock: ActId;
  color: string;
  icon: string;
}

export const ENEMIES: EnemyDef[] = [
  {
    kind: 'marshmallow',
    name: 'ぷにマシュマロ',
    description: 'いちばん人懐っこいふわふわのスイーツ精霊。群れでぽよぽよ近づくよ。',
    baseHp: 42,
    baseSpeed: 84,
    radius: 17,
    damage: 14,
    score: 25,
    xp: 2,
    coinChance: 0.14,
    actUnlock: 0,
    color: '#fff0f6',
    icon: '🍡',
  },
  {
    kind: 'donut',
    name: 'スプリンクルドーナツ',
    description: 'リング状の隊列でくるくる転がるカラフルドーナツ！',
    baseHp: 72,
    baseSpeed: 108,
    radius: 20,
    damage: 17,
    score: 40,
    xp: 3,
    coinChance: 0.2,
    actUnlock: 0,
    color: '#ff9ec7',
    icon: '🍩',
  },
  {
    kind: 'gummy_bear',
    name: 'つやつやグミベア',
    description: '弾力バツグンの元気なグミ。ノックバックに強いよ。',
    baseHp: 135,
    baseSpeed: 78,
    radius: 24,
    damage: 22,
    score: 65,
    xp: 5,
    coinChance: 0.26,
    actUnlock: 0,
    color: '#ff7096',
    icon: '🧸',
  },
  {
    kind: 'teacup_sprite',
    name: 'ティーカップ妖精',
    description: 'パリィできるピンクキャンディ弾を撃ってくるお茶目さん！',
    baseHp: 84,
    baseSpeed: 74,
    radius: 20,
    damage: 17,
    score: 80,
    xp: 6,
    coinChance: 0.3,
    actUnlock: 0,
    color: '#91e5f6',
    icon: '🫖',
  },
  {
    kind: 'biscuit_knight',
    name: 'ビスケットナイト',
    description: 'ウエハースの盾で最初の攻撃を防ぐちょっぴり頑丈な騎士。',
    baseHp: 210,
    baseSpeed: 72,
    radius: 26,
    damage: 26,
    score: 110,
    xp: 8,
    coinChance: 0.38,
    actUnlock: 1,
    color: '#e6b87d',
    icon: '🛡️',
  },
  {
    kind: 'candy_train',
    name: 'キャンディトレイン',
    description: '連なって走るにぎやかなお菓子列車！まとめて倒すと超爽快！',
    baseHp: 115,
    baseSpeed: 128,
    radius: 21,
    damage: 21,
    score: 75,
    xp: 5,
    coinChance: 0.28,
    actUnlock: 1,
    color: '#c792ff',
    icon: '🚂',
  },
  {
    kind: 'pinata_cake',
    name: 'ごほうびピニャータ',
    description: '攻撃すると星とコイン、さらにスロット宝箱を落とすラッキーケーキ！',
    baseHp: 240,
    baseSpeed: 42,
    radius: 30,
    damage: 10,
    score: 350,
    xp: 20,
    coinChance: 1.0,
    actUnlock: 0,
    color: '#ffe066',
    icon: '🎂',
  },
];

export const ENEMY_BY_ID: Record<EnemyKind, EnemyDef> = {
  marshmallow: ENEMIES[0],
  donut: ENEMIES[1],
  gummy_bear: ENEMIES[2],
  teacup_sprite: ENEMIES[3],
  biscuit_knight: ENEMIES[4],
  candy_train: ENEMIES[5],
  pinata_cake: ENEMIES[6],
};

export interface BossDef {
  kind: BossKind;
  name: string;
  title: string;
  spawnSec: number;
  baseHp: number;
  maxGuard: number;
  radius: number;
  rewardCoins: number;
  score: number;
  color: string;
  icon: string;
}

export const BOSSES: BossDef[] = [
  {
    kind: 'king_pudding',
    name: 'キングぷりん王',
    title: '中ボス・カラメル帝国の王さま',
    spawnSec: 70,
    baseHp: 2600,
    maxGuard: 180,
    radius: 56,
    rewardCoins: 45,
    score: 2500,
    color: '#ffd43b',
    icon: '👑',
  },
  {
    kind: 'macaron_queen',
    name: 'マカロン女王',
    title: '大ボス・星屑パティスリーの支配者',
    spawnSec: 185,
    baseHp: 6200,
    maxGuard: 270,
    radius: 64,
    rewardCoins: 90,
    score: 6000,
    color: '#ff9de2',
    icon: '👸',
  },
];

export const BOSS_BY_ID: Record<BossKind, BossDef> = {
  king_pudding: BOSSES[0],
  macaron_queen: BOSSES[1],
};

export interface SkyActDef {
  id: ActId;
  title: string;
  subtitle: string;
  startSec: number;
  endSec: number;
}

export const SKY_ACTS: SkyActDef[] = [
  {
    id: 0,
    title: 'いちごミルクの朝',
    subtitle: 'ACT 1・ふわもこプロムナード',
    startSec: 0,
    endSec: 60,
  },
  {
    id: 1,
    title: 'ソーダキャンディの夕暮れ',
    subtitle: 'ACT 2・ぷるぷるカーニバル',
    startSec: 60,
    endSec: 135,
  },
  {
    id: 2,
    title: '星空パフェの夜',
    subtitle: 'ACT 3・きらめきフィナーレ',
    startSec: 135,
    endSec: RUN_DURATION_SEC,
  },
];

export interface AtelierUpgradeDef {
  id: AtelierUpgradeId;
  name: string;
  description: string;
  icon: string;
  color: string;
  maxLevel: number;
  costs: readonly [number, number, number, number, number];
  bonusText: (level: number) => string;
}

export const ATELIER_UPGRADES: AtelierUpgradeDef[] = [
  {
    id: 'sweet_power',
    name: 'スイートパワー',
    description: '全武器の基本ダメージを永続アップ！',
    icon: '🍰',
    color: '#ff7aa8',
    maxLevel: 5,
    costs: [25, 50, 90, 145, 220],
    bonusText: (lv) => `攻撃力 +${lv * 8}%`,
  },
  {
    id: 'fluffy_heart',
    name: 'ふわもこハート',
    description: '最大HPと回復効果をアップ！',
    icon: '💖',
    color: '#ff8fab',
    maxLevel: 5,
    costs: [25, 50, 90, 145, 220],
    bonusText: (lv) => `最大HP +${lv * 16}`,
  },
  {
    id: 'ribbon_dash',
    name: 'リボンダッシュ',
    description: '移動速度とダッシュ回転率をアップ！',
    icon: '🎀',
    color: '#c792ff',
    maxLevel: 5,
    costs: [25, 50, 90, 145, 220],
    bonusText: (lv) => `速度+${lv * 4}% / CT-${lv * 6}%`,
  },
  {
    id: 'star_magnet',
    name: 'スターマグネット',
    description: '星ジェムとコインの吸引範囲を永続拡大！',
    icon: '🧲',
    color: '#74c0fc',
    maxLevel: 5,
    costs: [25, 50, 90, 145, 220],
    bonusText: (lv) => `吸引範囲 +${lv * 16}%`,
  },
  {
    id: 'kirakira_luck',
    name: 'きらきらラック',
    description: '会心率・コイン獲得量・宝箱ドロップ率アップ！',
    icon: '🍀',
    color: '#63e6be',
    maxLevel: 5,
    costs: [25, 50, 90, 145, 220],
    bonusText: (lv) => `幸運 +${lv * 5}%`,
  },
  {
    id: 'parfait_fever',
    name: 'パフェフィーバー',
    description: 'FEVERゲージ上昇量と持続時間がアップ！',
    icon: '🍨',
    color: '#ffd43b',
    maxLevel: 5,
    costs: [25, 50, 90, 145, 220],
    bonusText: (lv) => `FEVER +${lv * 10}%`,
  },
];

export const ATELIER_UPGRADE_BY_ID: Record<AtelierUpgradeId, AtelierUpgradeDef> = {
  sweet_power: ATELIER_UPGRADES[0],
  fluffy_heart: ATELIER_UPGRADES[1],
  ribbon_dash: ATELIER_UPGRADES[2],
  star_magnet: ATELIER_UPGRADES[3],
  kirakira_luck: ATELIER_UPGRADES[4],
  parfait_fever: ATELIER_UPGRADES[5],
};

export interface AchievementDef {
  id: AchievementId;
  title: string;
  description: string;
  target: number;
  rewardCoins: number;
  icon: string;
}

export const ACHIEVEMENTS: AchievementDef[] = [
  {
    id: 'first_parade',
    title: 'はじめてのパレード',
    description: '1回パレードに出発する',
    target: 1,
    rewardCoins: 25,
    icon: '🎉',
  },
  {
    id: 'parry_sparkle',
    title: 'きらめきパリィ職人',
    description: '累計5回ピンク弾パリィを決める',
    target: 5,
    rewardCoins: 45,
    icon: '✨',
  },
  {
    id: 'combo_100',
    title: 'スイーツ連鎖マスター',
    description: '100コンボに到達する',
    target: 100,
    rewardCoins: 60,
    icon: '🔥',
  },
  {
    id: 'first_evolution',
    title: 'ミラクルパティシエ',
    description: 'はじめて武器をミラクル進化させる',
    target: 1,
    rewardCoins: 55,
    icon: '💖',
  },
  {
    id: 'fever_dancer',
    title: 'フィーバーダンサー',
    description: '累計5回 FEVER PARADE を発動する',
    target: 5,
    rewardCoins: 50,
    icon: '🌈',
  },
  {
    id: 'jackpot_lucky',
    title: '虹色ジャックポット！',
    description: '1/99スロット宝箱で大当たりを引く！',
    target: 1,
    rewardCoins: 75,
    icon: '🎰',
  },
  {
    id: 'king_pudding_clear',
    title: 'ぷりん王のおともだち',
    description: '中ボス「キングぷりん王」を撃破する',
    target: 1,
    rewardCoins: 60,
    icon: '🍮',
  },
  {
    id: 'macaron_queen_clear',
    title: 'パレード優勝！',
    description: '大ボス「マカロン女王」を撃破する',
    target: 1,
    rewardCoins: 120,
    icon: '👑',
  },
  {
    id: 'evo_collector',
    title: '伝説のレシピ制覇',
    description: '全6種のミラクル進化を発見する',
    target: 6,
    rewardCoins: 180,
    icon: '📖',
  },
  {
    id: 'boss_breaker',
    title: 'ブレイク・スター！',
    description: 'ボスのガードブレイクを累計3回決める',
    target: 3,
    rewardCoins: 65,
    icon: '💥',
  },
];

export const ACHIEVEMENT_BY_ID: Record<AchievementId, AchievementDef> = {
  first_parade: ACHIEVEMENTS[0],
  parry_sparkle: ACHIEVEMENTS[1],
  combo_100: ACHIEVEMENTS[2],
  first_evolution: ACHIEVEMENTS[3],
  fever_dancer: ACHIEVEMENTS[4],
  jackpot_lucky: ACHIEVEMENTS[5],
  king_pudding_clear: ACHIEVEMENTS[6],
  macaron_queen_clear: ACHIEVEMENTS[7],
  evo_collector: ACHIEVEMENTS[8],
  boss_breaker: ACHIEVEMENTS[9],
};

export interface ComboMilestoneDef {
  combo: number;
  label: string;
}

export const COMBO_MILESTONES: ComboMilestoneDef[] = [
  { combo: 15, label: 'ふわもこ！' },
  { combo: 30, label: 'きゅん連鎖！' },
  { combo: 50, label: 'スイート爆発！！' },
  { combo: 80, label: 'キラキラ最高潮！！' },
  { combo: 120, label: 'ゆめかわ無双！！' },
  { combo: 200, label: 'パフェ神降臨！！！' },
  { combo: 300, label: '宇宙級あまあま伝説！！！' },
];

export function createInitialAtelierLevels(): Record<AtelierUpgradeId, number> {
  return {
    sweet_power: 0,
    fluffy_heart: 0,
    ribbon_dash: 0,
    star_magnet: 0,
    kirakira_luck: 0,
    parfait_fever: 0,
  };
}

export function createInitialAchievementProgress(): Record<AchievementId, number> {
  return {
    first_parade: 0,
    parry_sparkle: 0,
    combo_100: 0,
    first_evolution: 0,
    fever_dancer: 0,
    jackpot_lucky: 0,
    king_pudding_clear: 0,
    macaron_queen_clear: 0,
    evo_collector: 0,
    boss_breaker: 0,
  };
}
