import { CHARACTERS, CHARACTER_IDS } from '../../shared/characters';
import { computeBaseOvr } from '../../shared/presets';
import type { CareerPlayer, CareerState, ClubRegion } from '../../shared/careerTypes';
import type { CharacterId, GrowthCurve, PersonalityTrait, ProPlayer } from '../../shared/types';
import type { Rng } from '../rng';
import { fairSalary, marketValueOf } from './economy';
import { clampInt, emptyStats, int, shuffle } from './util';

const HANDLES = [
  'KURO', 'RIN', 'HAYATE', 'ITSUKI', 'NAGI', 'SHIN', 'RAIKO', 'TSUBAKI', 'HIBIKI', 'ASAGI', 'KOTETSU', 'SENA', 'YUZU',
  'MADOKA', 'OBORO', 'KAGURA', 'HOKUTO', 'RINDOU', 'SAKUYA', 'TENMA', 'MIKADO', 'SHIDEN', 'KOHAKU', 'AOI', 'CHIAKI',
  'HOTARU', 'IBUKI', 'JINPACHI', 'KANADE', 'MASATO', 'NATSU', 'RYUSEI', 'SHIGURE', 'TAIGA', 'UKYO', 'YAMATO', 'ZANKI',
  'FUBUKI', 'GINJI', 'HISUI', 'KIRIYA', 'MINATO', 'NOZOMI', 'ROKKA', 'SOUTA', 'TSUMUGI', 'WATARU', 'YORU', 'AZUSA',
  'GLITCH', 'NIMBUS', 'QUARTZ', 'RIFT', 'VORTEX', 'ONYX', 'PRISM', 'ZEPHYR', 'ECHOES', 'FABLEX', 'KITE', 'LYNXE',
  'MARROW', 'NOCTIS', 'ORBIT', 'PYREX', 'RAVN', 'SABLE', 'TALON', 'UMBRA', 'VIXEN', 'WARDEN', 'XENOS', 'YARROW',
  'ZENITH', 'ARGUS', 'BLITZEN', 'CINDER', 'DRIFTR', 'EMBER', 'FROSTY', 'GRIMM', 'HALCYON', 'IGNIS', 'JOLT', 'KARMA',
  'LUMEN', 'MIRAGE', 'NEXA', 'OBELISK', 'PHLOX', 'QUILL', 'RUNE', 'SPECTER', 'TEMPO', 'ULTRA', 'VERSE', 'WISP',
  'ZODIAC', 'BYEOL', 'HANEUL', 'DOKKAEBI', 'BARAM', 'LONGWEI', 'XIAOYU', 'BAIHU', 'FENGLI', 'MAKARA', 'NAGA', 'SINGHA',
  'TUCANO', 'JAGUAR', 'CAPOEIRA', 'SABIA', 'CONDOR', 'FALKE', 'NORDLYS', 'EISEN', 'LUCEN', 'VESPER',
] as const;
const SYL_A = ['KA', 'RE', 'SHI', 'TO', 'MI', 'ZA', 'NO', 'RU', 'HA', 'YU', 'GA', 'VE', 'LI', 'DO', 'KE', 'SO'] as const;
const SYL_B = ['RO', 'XA', 'NE', 'RI', 'KU', 'VI', 'TA', 'MO', 'SE', 'LU', 'JI', 'NA', 'DE', 'YA', 'ZO', 'FI'] as const;
const SYL_C = ['N', 'S', 'X', 'TO', 'RA', 'K', 'ZE', 'MI', 'RU', '', '', ''] as const;

const NAMES: Record<ClubRegion, { given: readonly string[]; family: readonly string[] }> = {
  JP: {
    given: ['颯太', '凛', '樹', '悠真', '紬', '湊', '葵', '陸斗', '千景', '朔', '暁', '楓', '伊織', '澪', '蒼', '結月', '隼', '奏', '梓', '嵐', '柊', '真白', '玲', '虎太郎', '詩', '慧', '茜', '拓海', '雫', '晴'],
    family: ['ミナセ', 'カンザキ', 'イチノセ', 'ハヤミ', 'トウドウ', 'シラカワ', 'オオトリ', 'ナルカミ', 'アサギリ', 'フジサキ', 'ヒイラギ', 'カツラギ', 'ツキシマ', 'ムラサメ', 'ワカバヤシ', 'アマノ', 'クジョウ', 'サカキ', 'ニシキ', 'ユウキ', 'マキシマ', 'ホウジョウ', 'スメラギ', 'オリハラ'],
  },
  KR: { given: ['ジフン', 'ソユン', 'ミンジェ', 'ハユン', 'ドヒョン', 'イェジュン', 'ソジン', 'テヤン'], family: ['キム', 'ハン', 'ユン', 'ペク', 'ソ', 'カン', 'チャ', 'ナム'] },
  CN: { given: ['ハオラン', 'ズーシュエン', 'イーチェン', 'ユートン', 'ジンイー', 'ルイ', 'メイリン', 'ボーウェン'], family: ['リン', 'ジャオ', 'シュー', 'グオ', 'ルオ', 'タン', 'フォン', 'シャオ'] },
  EU: { given: ['ルーカス', 'エミール', 'マティス', 'フレイヤ', 'ニコライ', 'イングリッド', 'テオ', 'アストリッド'], family: ['ヴァイス', 'ベルクマン', 'ノヴァク', 'リンドホルム', 'モロー', 'ファルケ', 'ハルトマン', 'コヴァチ'] },
  NA: { given: ['イーサン', 'メイソン', 'ハーパー', 'ローガン', 'ゾーイ', 'カーター', 'ライリー', 'デクスター'], family: ['ブルックス', 'ヘイズ', 'サリヴァン', 'マーサー', 'リード', 'コール', 'ウィンターズ', 'グラント'] },
  SEA: { given: ['アティット', 'ナロン', 'プリム', 'カウィン', 'リザル', 'マリカ', 'ティエン', 'バユ'], family: ['スワンナ', 'チャイヤ', 'サントソ', 'グエン', 'ラマ', 'ウォンサ', 'レイエス', 'プラタマ'] },
  BR: { given: ['ラファエル', 'チアゴ', 'ルアナ', 'カイオ', 'ブルーナ', 'ダヴィ', 'エンゾ', 'イザベラ'], family: ['モラエス', 'カルドーゾ', 'アラウージョ', 'テイシェイラ', 'バルボーザ', 'メンデス', 'ピント', 'ロシャ'] },
};

const TRAITS: PersonalityTrait[] = ['clutch', 'lone_wolf', 'captain', 'specialist', 'hot_blooded', 'calm'];
const CURVES: GrowthCurve[] = ['early', 'standard', 'standard', 'late', 'prodigy'];

const TAGS: Record<CharacterId, readonly string[]> = {
  kaze: ['疾走ストライカー', '裏抜けの名手', '最速の切り込み役'],
  garo: ['剛腕ファイター', '重戦車エンフォーサー', '破壊の一撃'],
  terra: ['不動の守護神', '最終防衛ライン', '反射角の魔術師'],
  pulse: ['磁場のタクト', 'パスの設計士', '中盤の指揮者'],
  nyx: ['背後の影', '奪取のスペシャリスト', '夜襲アタッカー'],
  volt: ['雷域の支配者', '中盤の制圧者', '電撃コントローラー'],
};
const TRAIT_BIO: Record<PersonalityTrait, string> = {
  clutch: '大一番になるほど集中力が研ぎ澄まされる勝負師。',
  lone_wolf: '群れることを嫌い、個の力で局面を打開する一匹狼。',
  captain: '声と背中でチームをまとめる精神的支柱。',
  specialist: '一つのキャラクターを突き詰める求道者。',
  hot_blooded: '闘志むき出しのプレーで試合の熱を引き上げる。',
  calm: 'どんな展開でも表情を変えない沈着な試合巧者。',
};

type AttrKey = 'reaction' | 'mechanics' | 'decision' | 'tactics' | 'teamwork' | 'mental';
export const ATTR_KEYS: readonly AttrKey[] = ['reaction', 'mechanics', 'decision', 'tactics', 'teamwork', 'mental'];

export interface PlayerSpec {
  id: string;
  region: ClubRegion;
  ovr: number;
  age: number;
  potential: number;
  main?: CharacterId;
  /** Mastery of the main character. */
  mastery?: number;
  curve?: GrowthCurve;
  trait?: PersonalityTrait;
}

export function uniqueHandle(rng: Rng, used: ReadonlySet<string>): string {
  const free = HANDLES.filter((h) => !used.has(h));
  if (free.length > 0) return rng.pick(free);
  for (let i = 0; i < 200; i++) {
    const h = rng.pick(SYL_A) + rng.pick(SYL_B) + rng.pick(SYL_C);
    if (!used.has(h)) return h;
  }
  let n = 2;
  const base = rng.pick(HANDLES);
  while (used.has(`${base}${n}`)) n++;
  return `${base}${n}`;
}

export function generateProPlayer(rng: Rng, spec: PlayerSpec, used: Set<string>): ProPlayer {
  const handle = uniqueHandle(rng, used);
  used.add(handle);
  const names = NAMES[spec.region];
  const main = spec.main ?? rng.pick(CHARACTER_IDS);
  const trait = spec.trait ?? rng.pick(TRAITS);

  // Spread around the target, then re-centre so the overall lands where it was asked to.
  const role = CHARACTERS[main].roleHint;
  const bias: Record<AttrKey, number> = { reaction: 0, mechanics: 0, decision: 0, tactics: 0, teamwork: 0, mental: 0 };
  if (role === 'striker') Object.assign(bias, { reaction: 5, mechanics: 4, tactics: -4, teamwork: -4 });
  if (role === 'playmaker') Object.assign(bias, { decision: 4, teamwork: 5, reaction: -3, mechanics: -2 });
  if (role === 'sweeper') Object.assign(bias, { tactics: 4, mental: 4, reaction: -3 });
  if (role === 'enforcer') Object.assign(bias, { mechanics: 4, mental: 2, teamwork: -3 });
  if (trait === 'captain') bias.teamwork += 4;
  if (trait === 'lone_wolf') bias.teamwork -= 6;
  if (trait === 'calm') bias.mental += 4;
  const raw = ATTR_KEYS.map((k) => bias[k] + rng.gauss() * 3.5);
  const mean = raw.reduce((a, b) => a + b, 0) / raw.length;
  const attrs = Object.fromEntries(
    ATTR_KEYS.map((k, i) => [k, clampInt(spec.ovr + raw[i] - mean, 25, 98)]),
  ) as Record<AttrKey, number>;

  const mastery = {} as Record<CharacterId, number>;
  const second = rng.pick(CHARACTER_IDS.filter((c) => c !== main));
  const mainMastery = spec.mastery ?? clampInt(58 + (spec.ovr - 55) * 0.7 + rng.gauss() * 5, 45, 94);
  const specialist = trait === 'specialist';
  for (const c of CHARACTER_IDS) mastery[c] = specialist ? int(rng, 12, 28) : int(rng, 22, 46);
  mastery[second] = Math.min(mainMastery - 4, specialist ? int(rng, 30, 44) : int(rng, 48, 70));
  mastery[main] = clampInt(mainMastery, 0, 100);

  const player: ProPlayer = {
    id: spec.id,
    name: `${rng.pick(names.given)}・${rng.pick(names.family)}`,
    handle,
    tag: rng.pick(TAGS[main]),
    ...attrs,
    mastery,
    age: spec.age,
    potential: 0,
    growthCurve: spec.curve ?? rng.pick(CURVES),
    salary: 0,
    marketValue: 0,
    contractYears: int(rng, 1, 3),
    trait,
    bio: `${CHARACTERS[main].name}を主戦場とする${spec.age}歳。${TRAIT_BIO[trait]}`,
  };
  player.potential = clampInt(Math.max(spec.potential, computeBaseOvr(player)), 40, 99);
  player.salary = fairSalary(player);
  player.marketValue = marketValueOf(player, null);
  return player;
}

export function favoriteOf(player: ProPlayer): CharacterId {
  return CHARACTER_IDS.reduce((a, b) => (player.mastery[b] > player.mastery[a] ? b : a));
}

export function toCareerPlayer(player: ProPlayer, clubId: string | null, originClubId: string | null): CareerPlayer {
  const fav = favoriteOf(player);
  return {
    id: player.id,
    player,
    clubId,
    originClubId,
    favoriteCharacterId: fav,
    fatigue: 0,
    training: { focus: 'balanced', targetCharacterId: fav },
    seasonStats: emptyStats(),
    careerStats: emptyStats(),
    retiredSeason: null,
    transferHistory: [],
    peakOvr: computeBaseOvr(player),
    peakMastery: player.mastery[fav],
  };
}

export function usedHandles(state: Pick<CareerState, 'players' | 'scoutPool'>): Set<string> {
  return new Set([
    ...Object.values(state.players).map((p) => p.player.handle),
    ...state.scoutPool.map((s) => s.player.handle),
  ]);
}

/** First free generated id of the current season. */
export function nextPlayerId(state: Pick<CareerState, 'players' | 'scoutPool' | 'season'>): string {
  const taken = new Set(state.scoutPool.map((s) => s.player.id));
  for (let n = 1; ; n++) {
    const id = `gen_s${state.season}_${n}`;
    if (!(id in state.players) && !taken.has(id)) return id;
  }
}

/** Mostly home-grown talent with the occasional import. */
export function pickRegion(rng: Rng, home: ClubRegion): ClubRegion {
  return rng.chance(0.86) ? home : rng.pick(shuffle(rng, Object.keys(NAMES) as ClubRegion[]));
}
