import type {
  CritterSpec,
  DropItemKind,
  HatId,
  HatSpec,
  MissionTemplate,
  PersistedProfile,
  ThemeId,
  ThemeSpec,
  TierId,
} from './types';

// 論理アリーナ寸法（内側X: [10, 350], 内側底Y: 490）
export const ARENA_WIDTH = 360;
export const ARENA_HEIGHT = 500;
export const WALL_THICKNESS = 10;
export const ARENA_LEFT = WALL_THICKNESS;
export const ARENA_RIGHT = ARENA_WIDTH - WALL_THICKNESS;
export const ARENA_FLOOR_Y = ARENA_HEIGHT - WALL_THICKNESS;
export const SPAWN_Y = 44;
export const DANGER_LINE_Y = 92;
export const RAINBOW_STAR_RADIUS = 22;

// 物理・ゲームバランス定数
export const GRAVITY = 980;
export const PHYSICS_SUBSTEPS = 6;
export const FIXED_DT = 1 / 60;
export const MAX_DT = 0.05;
export const DROP_COOLDOWN_SEC = 0.4;
export const COMBO_WINDOW_SEC = 1.65;

export const FEVER_DURATION_SEC = 10.0;
export const FEVER_MULTIPLIER = 2.0;
export const FEVER_MAGNET_RANGE_EXTRA = 52;
export const FEVER_MAGNET_FORCE = 240;

export const DANGER_GRACE_SEC = 2.8;

export const RAINBOW_STAR_SCORE_STEP = 1200;
export const RAINBOW_STAR_MAX_CHARGES = 2;
export const SHAKE_COOLDOWN_DROPS = 10;
export const SHAKE_MAX_CHARGES = 2;
export const SPARKLE_POP_INITIAL_CHARGES = 2;
export const SPARKLE_POP_MAX_CHARGES = 3;
export const SPARKLE_POP_MAX_TIER: TierId = 4;
export const SPARKLE_POP_BONUS_STARS = 5;

export const GACHA_COST_STARS = 30;
export const GACHA_DUPLICATE_REFUND = 15;
export const INITIAL_WELCOME_STARS = 30;

export const MIRACLE_BIG_BANG_SCORE = 5000;
export const MIRACLE_BIG_BANG_STARS = 40;

export const STORAGE_KEY = 'mochi_fuwa_paradise_v1';
export const PROFILE_VERSION = 1;

export const MAX_SPAWN_TIER: TierId = 4;
export const MAX_TIER: TierId = 9;

export const CRITTER_CATALOG: readonly CritterSpec[] = [
  {
    tier: 0,
    id: 'sugar_piyo',
    nameJa: 'しゅがーぴよ',
    subtitleJa: 'ちいさなふわふわひよこ',
    radius: 16,
    mass: 1.0,
    mergeScore: 10,
    feverGain: 6,
    bodyColor: '#FFF1A8',
    bellyColor: '#FFFBE0',
    accentColor: '#FFB36B',
    cheekColor: '#FF9EB5',
    outlineColor: '#7A5448',
    silhouette: 'chick',
  },
  {
    tier: 1,
    id: 'ichigo_hamu',
    nameJa: 'いちごハム',
    subtitleJa: 'ほっぺぷっくりあまえんぼ',
    radius: 21,
    mass: 1.5,
    mergeScore: 25,
    feverGain: 8,
    bodyColor: '#FFB7CE',
    bellyColor: '#FFF0F5',
    accentColor: '#FF7FA8',
    cheekColor: '#FF85A6',
    outlineColor: '#7A485B',
    silhouette: 'hamster',
  },
  {
    tier: 2,
    id: 'mint_purin',
    nameJa: 'みんとぷりん',
    subtitleJa: 'ぷるぷるさわやかかえる',
    radius: 26,
    mass: 2.2,
    mergeScore: 50,
    feverGain: 10,
    bodyColor: '#A8F0D4',
    bellyColor: '#E9FFF6',
    accentColor: '#5ED4AE',
    cheekColor: '#FF9EB8',
    outlineColor: '#3F6A5F',
    silhouette: 'frog',
  },
  {
    tier: 3,
    id: 'vanilla_usa',
    nameJa: 'ばにらうさ',
    subtitleJa: 'おみみぴょこんミルク味',
    radius: 32,
    mass: 3.2,
    mergeScore: 90,
    feverGain: 12,
    bodyColor: '#FFF8F2',
    bellyColor: '#FFFFFF',
    accentColor: '#FFC4D6',
    cheekColor: '#FF9EB8',
    outlineColor: '#7A585A',
    silhouette: 'bunny',
  },
  {
    tier: 4,
    id: 'momo_neko',
    nameJa: 'ももねこ',
    subtitleJa: 'ごきげんすやすやにゃんこ',
    radius: 38,
    mass: 4.4,
    mergeScore: 150,
    feverGain: 14,
    bodyColor: '#FFD1A8',
    bellyColor: '#FFF3E6',
    accentColor: '#FF9E8A',
    cheekColor: '#FF8FA8',
    outlineColor: '#7B4F46',
    silhouette: 'cat',
  },
  {
    tier: 5,
    id: 'ramune_pen',
    nameJa: 'らむねペン',
    subtitleJa: 'しゅわしゅわソーダっ子',
    radius: 45,
    mass: 5.8,
    mergeScore: 240,
    feverGain: 16,
    bodyColor: '#A8DCFF',
    bellyColor: '#F2FAFF',
    accentColor: '#FFD966',
    cheekColor: '#FF9EBC',
    outlineColor: '#415F7C',
    silhouette: 'penguin',
  },
  {
    tier: 6,
    id: 'matcha_shiba',
    nameJa: 'まっちゃしば',
    subtitleJa: 'まったりおさんぽ大好き',
    radius: 52,
    mass: 7.5,
    mergeScore: 360,
    feverGain: 18,
    bodyColor: '#D4E8A8',
    bellyColor: '#F8FBE8',
    accentColor: '#8FB866',
    cheekColor: '#FF9EB2',
    outlineColor: '#526242',
    silhouette: 'shiba',
  },
  {
    tier: 7,
    id: 'bear_purin',
    nameJa: 'べあーぷりん',
    subtitleJa: 'はちみつたっぷりとろける',
    radius: 60,
    mass: 9.6,
    mergeScore: 520,
    feverGain: 20,
    bodyColor: '#F5C78E',
    bellyColor: '#FFF1D9',
    accentColor: '#D98E4B',
    cheekColor: '#FF96A8',
    outlineColor: '#6D4736',
    silhouette: 'bear',
  },
  {
    tier: 8,
    id: 'yume_uni',
    nameJa: 'ゆめユニ',
    subtitleJa: 'にじいろたてがみゆめかわ',
    radius: 68,
    mass: 12.0,
    mergeScore: 760,
    feverGain: 24,
    bodyColor: '#DCC2FF',
    bellyColor: '#FAF2FF',
    accentColor: '#FFAED8',
    cheekColor: '#FF91C2',
    outlineColor: '#5E477A',
    silhouette: 'unicorn',
  },
  {
    tier: 9,
    id: 'kirameki_angel',
    nameJa: 'きらめきエンジェルふわ',
    subtitleJa: 'しあわせを呼ぶ伝説のもち',
    radius: 76,
    mass: 15.0,
    mergeScore: 1200,
    feverGain: 30,
    bodyColor: '#FFF5FD',
    bellyColor: '#FFFFFF',
    accentColor: '#FFE066',
    cheekColor: '#FF96C0',
    outlineColor: '#785175',
    silhouette: 'angel',
  },
] as const;

export const THEME_CATALOG: readonly ThemeSpec[] = [
  {
    id: 'strawberry_milk',
    nameJa: 'いちごミルク',
    descriptionJa: 'あまくてとろける王道ピンク',
    unlockSource: 'default',
    rarity: 'common',
    bgGradient: ['#FFE4EE', '#FFD1E4', '#FFF3F7'],
    jarBg: 'rgba(255, 250, 252, 0.72)',
    jarBorder: '#FF9FBE',
    accentColor: '#FF5E99',
    accentSoft: '#FFE0EC',
    textColor: '#6A364B',
  },
  {
    id: 'dreamy_starlight',
    nameJa: 'ゆめかわ夜空',
    descriptionJa: 'おほしさま舞うパステルナイト',
    unlockSource: 'gacha',
    rarity: 'super_rare',
    bgGradient: ['#2E2556', '#563D85', '#9C7CC4'],
    jarBg: 'rgba(42, 34, 78, 0.58)',
    jarBorder: '#D4B8FF',
    accentColor: '#FF9DE2',
    accentSoft: '#4A3A73',
    textColor: '#FFF4FF',
  },
  {
    id: 'matcha_cafe',
    nameJa: 'まっちゃカフェ',
    descriptionJa: 'ほっこり癒やされる和スイーツ',
    unlockSource: 'gacha',
    rarity: 'rare',
    bgGradient: ['#E5F2CE', '#CBE4B0', '#F9F4E4'],
    jarBg: 'rgba(252, 253, 244, 0.74)',
    jarBorder: '#97C076',
    accentColor: '#5D9B51',
    accentSoft: '#E2F0D3',
    textColor: '#3E5535',
  },
  {
    id: 'soda_beach',
    nameJa: 'ソーダビーチ',
    descriptionJa: 'しゅわっと爽やかきらめく海辺',
    unlockSource: 'gacha',
    rarity: 'rare',
    bgGradient: ['#C9F2FF', '#9BE0FF', '#FFF5D6'],
    jarBg: 'rgba(244, 252, 255, 0.74)',
    jarBorder: '#69C4F0',
    accentColor: '#2B9CE8',
    accentSoft: '#DCF3FF',
    textColor: '#2E5673',
  },
] as const;

export const HAT_CATALOG: readonly HatSpec[] = [
  {
    id: 'none',
    nameJa: 'なし',
    descriptionJa: 'そのままのもちふわ姿',
    unlockSource: 'default',
    rarity: 'common',
  },
  {
    id: 'ribbon',
    nameJa: 'ぴんくリボン',
    descriptionJa: 'みんなでおそろいキュートな蝶リボン',
    unlockSource: 'gacha',
    rarity: 'common',
  },
  {
    id: 'strawberry_leaf',
    nameJa: 'いちごのヘタ',
    descriptionJa: 'フルーツみたいな甘酸っぱさ',
    unlockSource: 'gacha',
    rarity: 'common',
  },
  {
    id: 'star_clip',
    nameJa: 'おほしさまピン',
    descriptionJa: 'ぴかっと光る流れ星ヘアピン',
    unlockSource: 'gacha',
    rarity: 'rare',
  },
  {
    id: 'flower_crown',
    nameJa: 'はなかんむり',
    descriptionJa: '春色のお花でふわふわおめかし',
    unlockSource: 'gacha',
    rarity: 'rare',
  },
  {
    id: 'crown',
    nameJa: 'ミニおうかん',
    descriptionJa: 'きらきら輝くスイートプリンセス',
    unlockSource: 'gacha',
    rarity: 'super_rare',
  },
  {
    id: 'angel_halo',
    nameJa: '天使のわっか',
    descriptionJa: '頭の上にぽわっと光るリング',
    unlockSource: 'gacha',
    rarity: 'super_rare',
  },
] as const;

export const MISSION_TEMPLATES: readonly MissionTemplate[] = [
  {
    id: 'm_merge_3',
    titleJa: '3回くっつけよう',
    kind: 'merge_count',
    target: 3,
    rewardStars: 10,
  },
  {
    id: 'm_combo_2',
    titleJa: '2連鎖をきめよう',
    kind: 'reach_combo',
    target: 2,
    rewardStars: 15,
  },
  {
    id: 'm_tier_3',
    titleJa: 'ばにらうさ誕生',
    kind: 'create_tier',
    target: 1,
    targetTier: 3,
    rewardStars: 15,
  },
  {
    id: 'm_score_1000',
    titleJa: 'スコア1000点達成',
    kind: 'reach_score',
    target: 1000,
    rewardStars: 15,
  },
  {
    id: 'm_fever_1',
    titleJa: 'FEVERを発動しよう',
    kind: 'trigger_fever',
    target: 1,
    rewardStars: 20,
  },
  {
    id: 'm_skill_1',
    titleJa: 'お助けスキルを使う',
    kind: 'use_skill',
    target: 1,
    rewardStars: 10,
  },
  {
    id: 'm_combo_3',
    titleJa: '3連鎖できゅんっ！',
    kind: 'reach_combo',
    target: 3,
    rewardStars: 25,
  },
  {
    id: 'm_tier_5',
    titleJa: 'らむねペン誕生',
    kind: 'create_tier',
    target: 1,
    targetTier: 5,
    rewardStars: 25,
  },
  {
    id: 'm_score_3000',
    titleJa: 'スコア3000点達成',
    kind: 'reach_score',
    target: 3000,
    rewardStars: 25,
  },
  {
    id: 'm_merge_15',
    titleJa: '15回くっつけよう',
    kind: 'merge_count',
    target: 15,
    rewardStars: 20,
  },
  {
    id: 'm_tier_7',
    titleJa: 'べあーぷりん誕生',
    kind: 'create_tier',
    target: 1,
    targetTier: 7,
    rewardStars: 35,
  },
  {
    id: 'm_score_6000',
    titleJa: 'スコア6000点達成',
    kind: 'reach_score',
    target: 6000,
    rewardStars: 40,
  },
] as const;

export function getCritterSpec(tier: TierId): CritterSpec {
  return CRITTER_CATALOG[tier] ?? CRITTER_CATALOG[0];
}

export function getThemeSpec(themeId: ThemeId): ThemeSpec {
  return THEME_CATALOG.find((theme) => theme.id === themeId) ?? THEME_CATALOG[0];
}

export function getHatSpec(hatId: HatId): HatSpec {
  return HAT_CATALOG.find((hat) => hat.id === hatId) ?? HAT_CATALOG[0];
}

export function getDropRadius(kind: DropItemKind, tier: TierId): number {
  return kind === 'rainbow_star' ? RAINBOW_STAR_RADIUS : getCritterSpec(tier).radius;
}

export function createDefaultProfile(): PersistedProfile {
  return {
    version: PROFILE_VERSION,
    bestScore: 0,
    starCandies: INITIAL_WELCOME_STARS,
    discoveredTiers: [0],
    unlockedThemes: ['strawberry_milk'],
    unlockedHats: ['none'],
    selectedTheme: 'strawberry_milk',
    selectedHat: 'none',
    lifetimeMerges: 0,
    lifetimeGames: 0,
    bestCombo: 0,
    muted: false,
    bgmEnabled: true,
  };
}
