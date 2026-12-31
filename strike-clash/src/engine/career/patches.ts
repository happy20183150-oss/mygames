import { CHARACTERS, CHARACTER_IDS } from '../../shared/characters';
import type { CareerState, MetaPatchEntry } from '../../shared/careerTypes';
import type { BalancePatch, CharacterId, CharacterPatchOverride, TacticalPresetId } from '../../shared/types';
import type { Rng } from '../rng';
import { rngFor } from './util';

type StatKey = 'moveSpeedMult' | 'attackPowerMult' | 'durabilityMult' | 'ballControlMult' | 'evasionMult';
type Tilt = Partial<Record<CharacterId, readonly StatKey[]>>;

interface MetaTheme {
  key: string;
  title: string;
  metaTag: string;
  lead: string;
  buffs: Tilt;
  nerfs: Tilt;
  styles: TacticalPresetId[];
}

const THEMES: MetaTheme[] = [
  {
    key: 'gale', title: '疾風アップデート', metaTag: '高速カウンター環境',
    lead: '機動力の高いキャラが前線を支配する速攻環境へ。',
    buffs: { kaze: ['moveSpeedMult', 'ballControlMult'], nyx: ['evasionMult'] },
    nerfs: { garo: ['moveSpeedMult'], terra: ['moveSpeedMult'] }, styles: ['counter_strike', 'high_press'],
  },
  {
    key: 'ironfist', title: '剛腕アップデート', metaTag: '格闘ラッシュ環境',
    lead: 'K.O.による数的優位が勝敗を分ける肉弾戦環境へ。',
    buffs: { garo: ['attackPowerMult', 'durabilityMult'], volt: ['attackPowerMult'] },
    nerfs: { kaze: ['durabilityMult'], pulse: ['evasionMult'] }, styles: ['brawl_rush', 'high_press'],
  },
  {
    key: 'bastion', title: '城塞アップデート', metaTag: '堅守防衛環境',
    lead: '守護型の復権により、一点の重みが増す守備的環境へ。',
    buffs: { terra: ['durabilityMult', 'ballControlMult'], pulse: ['durabilityMult'] },
    nerfs: { nyx: ['attackPowerMult'], kaze: ['evasionMult'] }, styles: ['counter_strike', 'protect_ace'],
  },
  {
    key: 'thunder', title: '雷鳴アップデート', metaTag: '中盤制圧環境',
    lead: '設置スキルでの陣取りが鍵を握るコントロール環境へ。',
    buffs: { volt: ['moveSpeedMult', 'durabilityMult'], terra: ['attackPowerMult'] },
    nerfs: { garo: ['durabilityMult'], kaze: ['ballControlMult'] }, styles: ['balanced', 'high_press'],
  },
  {
    key: 'eclipse', title: '月蝕アップデート', metaTag: '奇襲アサシン環境',
    lead: '背後からの奪取が猛威を振るうスリリングな環境へ。',
    buffs: { nyx: ['attackPowerMult', 'moveSpeedMult'], volt: ['evasionMult'] },
    nerfs: { pulse: ['ballControlMult'], terra: ['durabilityMult'] }, styles: ['high_press', 'brawl_rush'],
  },
  {
    key: 'symphony', title: '交響アップデート', metaTag: '高速パスワーク環境',
    lead: '磁場とテンポを生かした連携サッカーが主流となる環境へ。',
    buffs: { pulse: ['ballControlMult', 'moveSpeedMult'], kaze: ['ballControlMult'] },
    nerfs: { volt: ['attackPowerMult'], garo: ['attackPowerMult'] }, styles: ['tiki_taka', 'protect_ace'],
  },
  {
    key: 'titan', title: '巨神アップデート', metaTag: '重量級支配環境',
    lead: 'タフな重量級が中央を占拠するパワー環境へ。',
    buffs: { garo: ['durabilityMult', 'moveSpeedMult'], terra: ['moveSpeedMult', 'attackPowerMult'] },
    nerfs: { nyx: ['durabilityMult'], volt: ['durabilityMult'] }, styles: ['brawl_rush', 'protect_ace'],
  },
  {
    key: 'vanguard', title: '先鋒アップデート', metaTag: 'エース個人技環境',
    lead: '一人のエースが試合を決めるスター主義の環境へ。',
    buffs: { kaze: ['attackPowerMult', 'evasionMult'], garo: ['ballControlMult'] },
    nerfs: { pulse: ['moveSpeedMult'], terra: ['ballControlMult'] }, styles: ['protect_ace', 'tiki_taka'],
  },
];

const STAT_LABEL: Record<StatKey, string> = {
  moveSpeedMult: '移動速度', attackPowerMult: '攻撃力', durabilityMult: '耐久力', ballControlMult: 'ボール制御', evasionMult: '回避',
};

const pct = (mult: number): string => `${mult >= 1 ? '+' : ''}${Math.round((mult - 1) * 100)}%`;

function describe(id: CharacterId, o: CharacterPatchOverride): string {
  const parts = (Object.keys(STAT_LABEL) as StatKey[])
    .filter((k) => o[k] !== undefined)
    .map((k) => `${STAT_LABEL[k]}${pct(o[k]!)}`);
  if (o.skillCooldownMult !== undefined) parts.push(`スキルCT${pct(o.skillCooldownMult)}`);
  return `${CHARACTERS[id].name}（${parts.join('・')}）`;
}

function tilt(rng: Rng, t: Tilt, dir: 1 | -1): Partial<Record<CharacterId, CharacterPatchOverride>> {
  const out: Partial<Record<CharacterId, CharacterPatchOverride>> = {};
  // Multipliers are always relative to the launch version, so patches never compound over seasons.
  const roll = (lo: number, hi: number): number => int100(1 + dir * rng.range(lo, hi));
  for (const id of CHARACTER_IDS) {
    const stats = t[id];
    if (!stats) continue;
    const o: CharacterPatchOverride = {};
    for (const s of stats) o[s] = roll(0.04, 0.1);
    o.skillCooldownMult = int100(1 - dir * rng.range(0.05, 0.13));
    out[id] = o;
  }
  return out;
}

const int100 = (v: number): number => Math.round(v * 100) / 100;

/** Rotates the meta; a theme never returns within the four latest patches. */
export function generatePatch(state: CareerState, season: number): MetaPatchEntry {
  const rng = rngFor(state, 'patch', season);
  const recent = new Set(state.patchHistory.slice(-4).map((p) => p.metaTag));
  const theme = rng.pick(THEMES.filter((t) => !recent.has(t.metaTag)));
  const buffs = tilt(rng, theme.buffs, 1);
  const nerfs = tilt(rng, theme.nerfs, -1);
  const lines = (o: typeof buffs): string =>
    CHARACTER_IDS.filter((c) => o[c]).map((c) => describe(c, o[c]!)).join('、');
  const patch: BalancePatch = {
    id: `v${season}_0_${theme.key}`,
    name: `v${season}.0 ${theme.title}`,
    notes: `${theme.lead}【強化】${lines(buffs)}　【弱体】${lines(nerfs)}`,
    overrides: { ...buffs, ...nerfs },
  };
  return { season, patch, metaTag: theme.metaTag, dominantStyles: [...theme.styles] };
}
