import { CAREER_SAVE_VERSION } from '../../shared/careerApi';
import type {
  CareerPlayer, CareerState, Club, ClubRegion, DivisionId, Fixture, ScoutProspect,
} from '../../shared/careerTypes';
import { CHARACTERS, CHARACTER_IDS, DEFAULT_PATCH } from '../../shared/characters';
import { PRESET_PLAYERS, TACTICAL_PRESETS, computeBaseOvr } from '../../shared/presets';
import type { CharacterId, ProPlayer } from '../../shared/types';
import { Rng } from '../rng';
import {
  STARTER_SPONSOR, fairSalary, freeScouts, makeCoaches, makeFacility, makeSponsorOffers, marketValueOf,
} from './economy';
import { defaultSlot } from './lineup';
import { favoriteOf, generateProPlayer, nextPlayerId, pickRegion, toCareerPlayer, usedHandles } from './playerGen';
import { computeStandings } from './standings';
import { managePrep } from './transfers';
import { TOTAL_ROUNDS, addNews, clampInt, hashSeed, int, matchSeed, rngFor, shuffle } from './util';

export const USER_CLUB_ID = 'kbr';
export const DEFAULT_USER_NAME = 'KIBOU RISING';
export const DEFAULT_USER_SHORT = 'KBR';

interface ClubSeed {
  id: string;
  name: string;
  short: string;
  region: ClubRegion;
  division: DivisionId | null;
  colors: [string, string];
  cash: number;
  reputation: number;
  /** Average overall of generated squad members. */
  ovr: number;
  size: number;
  presets?: string[];
}

const CLUBS: ClubSeed[] = [
  { id: 'azr', name: 'AZURIA APEX', short: 'AZR', region: 'JP', division: 1, colors: ['#22d3ee', '#38bdf8'], cash: 7200, reputation: 66, ovr: 72, size: 6, presets: ['p_kai', 'p_yui', 'p_haru'] },
  { id: 'crm', name: 'CRIMSON REIGN', short: 'CRM', region: 'JP', division: 1, colors: ['#fb7185', '#f97316'], cash: 6800, reputation: 64, ovr: 73, size: 6, presets: ['p_zero', 'p_toma'] },
  { id: 'glx', name: 'GALAXY ALL-STARS', short: 'GLX', region: 'JP', division: 1, colors: ['#f43f5e', '#fda4af'], cash: 14000, reputation: 77, ovr: 70, size: 6, presets: ['p_leon', 'p_rei', 'p_sora'] },
  { id: 'nva', name: 'NOVA SYMPHONY', short: 'NVA', region: 'JP', division: 1, colors: ['#60a5fa', '#facc15'], cash: 6000, reputation: 61, ovr: 71, size: 6, presets: ['p_akira', 'p_naomi', 'p_daisuke'] },
  { id: 'irn', name: 'IRON OUTLAWS', short: 'IRN', region: 'JP', division: 1, colors: ['#fb923c', '#ef4444'], cash: 5400, reputation: 57, ovr: 70, size: 6, presets: ['p_vex'] },
  { id: 'vgt', name: 'VANGUARD TOKYO', short: 'VGT', region: 'JP', division: 1, colors: ['#a3e635', '#22c55e'], cash: 5000, reputation: 54, ovr: 71, size: 6 },
  { id: USER_CLUB_ID, name: DEFAULT_USER_NAME, short: DEFAULT_USER_SHORT, region: 'JP', division: 2, colors: ['#fbbf24', '#f472b6'], cash: 2800, reputation: 22, ovr: 59, size: 5 },
  { id: 'crf', name: 'CRAFT UNDERDOGS', short: 'CRF', region: 'JP', division: 2, colors: ['#2dd4bf', '#a7f3d0'], cash: 2600, reputation: 38, ovr: 59, size: 5, presets: ['p_ren', 'p_mira', 'p_suzu', 'p_gen'] },
  { id: 'shv', name: 'SHIBUYA VOLTAGE', short: 'SHV', region: 'JP', division: 2, colors: ['#818cf8', '#e879f9'], cash: 3600, reputation: 40, ovr: 63, size: 6 },
  { id: 'osb', name: 'OSAKA BREAKERS', short: 'OSB', region: 'JP', division: 2, colors: ['#f87171', '#fde047'], cash: 3000, reputation: 35, ovr: 61, size: 5 },
  { id: 'spf', name: 'SAPPORO FROST', short: 'SPF', region: 'JP', division: 2, colors: ['#bae6fd', '#3b82f6'], cash: 2700, reputation: 31, ovr: 59, size: 5 },
  { id: 'fkf', name: 'FUKUOKA FLARE', short: 'FKF', region: 'JP', division: 2, colors: ['#fb7185', '#fdba74'], cash: 2500, reputation: 28, ovr: 58, size: 6 },
  { id: 'slm', name: 'SEOUL PHANTOM', short: 'SLM', region: 'KR', division: null, colors: ['#c084fc', '#f0abfc'], cash: 24000, reputation: 92, ovr: 83, size: 6 },
  { id: 'sht', name: 'SHANGHAI TITAN', short: 'SHT', region: 'CN', division: null, colors: ['#ef4444', '#facc15'], cash: 26000, reputation: 89, ovr: 82, size: 6 },
  { id: 'bla', name: 'BERLIN AETHER', short: 'BLA', region: 'EU', division: null, colors: ['#94a3b8', '#e2e8f0'], cash: 18000, reputation: 84, ovr: 80, size: 6 },
  { id: 'lan', name: 'LOS ANGELES NOVA', short: 'LAN', region: 'NA', division: null, colors: ['#f59e0b', '#8b5cf6'], cash: 22000, reputation: 81, ovr: 79, size: 6 },
  { id: 'bks', name: 'BANGKOK SPARK', short: 'BKS', region: 'SEA', division: null, colors: ['#10b981', '#fde68a'], cash: 12000, reputation: 75, ovr: 77, size: 6 },
  { id: 'spv', name: 'SAO PAULO VOLT', short: 'SPV', region: 'BR', division: null, colors: ['#4ade80', '#fef08a'], cash: 12500, reputation: 77, ovr: 78, size: 6 },
];

/** Hand-written founding members: the underdog story has to feel personal from minute one. */
function foundingSquad(): ProPlayer[] {
  const mastery = (base: number, over: Partial<Record<CharacterId, number>>): Record<CharacterId, number> => ({
    kaze: base, garo: base, terra: base, pulse: base, nyx: base, volt: base, ...over,
  });
  const finish = (p: Omit<ProPlayer, 'salary' | 'marketValue'>): ProPlayer => {
    const player: ProPlayer = { ...p, salary: 0, marketValue: 0 };
    player.salary = fairSalary(player);
    player.marketValue = marketValueOf(player, null);
    return player;
  };
  return [
    finish({
      id: 'kbr_hinata', name: '陽向・カミシロ', handle: 'HINATA', tag: '原石の17歳',
      reaction: 61, mechanics: 58, decision: 52, tactics: 48, teamwork: 57, mental: 54,
      mastery: mastery(24, { kaze: 58, nyx: 47, volt: 34 }), age: 17, potential: 92, growthCurve: 'prodigy', contractYears: 3,
      trait: 'clutch', bio: '地方大会で見いだされた17歳。粗削りだが、一瞬の加速には誰も追いつけない。',
    }),
    finish({
      id: 'kbr_tetsu', name: '鉄心・ダイモン', handle: 'TETSU', tag: 'テラ一筋の職人',
      reaction: 55, mechanics: 57, decision: 61, tactics: 60, teamwork: 58, mental: 57,
      mastery: mastery(16, { terra: 93, garo: 33 }), age: 25, potential: 70, growthCurve: 'late', contractYears: 2,
      trait: 'specialist', bio: '総合評価は最下位級。それでもイージスウォールだけは一部リーグのエースを何度も止めてきた。',
    }),
    finish({
      id: 'kbr_mio', name: '澪・ツキシロ', handle: 'MIO', tag: '弱小を束ねる主将',
      reaction: 58, mechanics: 60, decision: 66, tactics: 67, teamwork: 71, mental: 62,
      mastery: mastery(30, { pulse: 69, volt: 52, terra: 44 }), age: 26, potential: 74, growthCurve: 'standard', contractYears: 2,
      trait: 'captain', bio: '消滅寸前のクラブに残り続けた主将。視野の広さと声かけでチームをつなぐ。',
    }),
    finish({
      id: 'kbr_riku', name: '陸・アラガキ', handle: 'RIKU', tag: '荒削りの雷撃手',
      reaction: 63, mechanics: 64, decision: 57, tactics: 56, teamwork: 58, mental: 61,
      mastery: mastery(28, { volt: 67, garo: 57 }), age: 21, potential: 79, growthCurve: 'standard', contractYears: 1,
      trait: 'hot_blooded', bio: '負けん気の強さが売りの前衛。勢いに乗ると手がつけられない。',
    }),
    finish({
      id: 'kbr_shiori', name: '栞・ヒムロ', handle: 'SHIORI', tag: '静かなる控えの影',
      reaction: 60, mechanics: 58, decision: 54, tactics: 53, teamwork: 52, mental: 57,
      mastery: mastery(26, { nyx: 64, kaze: 46 }), age: 19, potential: 81, growthCurve: 'late', contractYears: 2,
      trait: 'calm', bio: '寡黙な控えアタッカー。練習量はチーム随一で、出番を静かに待つ。',
    }),
  ];
}

// ---------------------------------------------------------------- fixtures

/** Circle-method double round robin: 5 pairings, then the same with home advantage reversed. */
export function makeSeasonFixtures(state: CareerState): Fixture[] {
  const out: Fixture[] = [];
  for (const division of [1, 2] as const) {
    const rng = rngFor(state, 'fixtures', division);
    const ids = shuffle(rng, Object.values(state.clubs).filter((c) => c.division === division).map((c) => c.id).sort());
    const n = ids.length;
    for (let r = 0; r < n - 1; r++) {
      const ring = [ids[0], ...ids.slice(1).map((_, i) => ids[1 + ((i + r) % (n - 1))])];
      for (let i = 0; i < n / 2; i++) {
        const pair: [string, string] = [ring[i], ring[n - 1 - i]];
        if ((r + i) % 2 === 1) pair.reverse();
        for (const leg of [0, 1]) {
          const round = r + 1 + leg * (n - 1);
          const id = `s${state.season}_d${division}_r${round}_${i}`;
          out.push({
            id, season: state.season, round, competition: division === 1 ? 'league_div1' : 'league_div2',
            stageLabel: `Div.${division} 第${round}節`, homeClubId: pair[leg], awayClubId: pair[1 - leg],
            seed: matchSeed(state, id), result: null,
          });
        }
      }
    }
  }
  return out.sort((a, b) => a.round - b.round || a.id.localeCompare(b.id));
}

// ---------------------------------------------------------------- scouting

type Kind = 'unknown' | 'gem' | 'specialist' | 'steady';

export function makeScoutPool(state: CareerState): ScoutProspect[] {
  const kinds: Kind[] = ['gem', 'specialist', 'unknown', 'gem', 'specialist', 'steady', 'unknown', 'specialist'];
  const academy = state.facilities.youth_academy.level - 1;
  const scoutEye = state.hiredCoaches.some((c) => c.specialty === 'scouting') ? 1.5 : 0;
  const lift = academy * 1.4 + scoutEye + (state.clubs[state.userClubId].division === 1 ? 4 : 0);
  const pool: ScoutProspect[] = [];
  const used = usedHandles({ players: state.players, scoutPool: [] });
  kinds.forEach((kind, i) => {
    const id = nextPlayerId({ players: state.players, scoutPool: pool, season: state.season });
    const rng = rngFor(state, 'scout', id);
    const main = rng.pick(CHARACTER_IDS);
    const spec = {
      unknown: { age: int(rng, 18, 25), ovr: rng.range(47, 57), pot: rng.range(60, 82), mastery: rng.range(48, 66) },
      gem: { age: int(rng, 16, 18), ovr: rng.range(51, 60), pot: rng.range(84, 95), mastery: rng.range(48, 64) },
      specialist: { age: int(rng, 19, 27), ovr: rng.range(51, 59), pot: rng.range(64, 78), mastery: rng.range(88, 95) },
      steady: { age: int(rng, 23, 28), ovr: rng.range(60, 66), pot: rng.range(68, 76), mastery: rng.range(66, 76) },
    }[kind];
    const player = generateProPlayer(
      rng,
      {
        id, region: pickRegion(rng, 'JP'), age: spec.age, ovr: spec.ovr + lift, potential: Math.min(97, spec.pot + academy),
        main, mastery: clampInt(spec.mastery, 0, 97), trait: kind === 'specialist' ? 'specialist' : undefined,
        curve: kind === 'gem' ? 'prodigy' : undefined,
      },
      used,
    );
    player.contractYears = 2;
    const centre = computeBaseOvr(player) + rng.range(-3, 3);
    const charName = CHARACTERS[main].name;
    pool.push({
      id: `prospect_s${state.season}_${i}`,
      player,
      favoriteCharacterId: favoriteOf(player),
      askingFee: Math.max(40, Math.round((player.marketValue * rng.range(0.6, 0.95)) / 10) * 10),
      scouted: false,
      scoutCost: kind === 'steady' ? 40 : 60,
      estimatedOvrMin: Math.floor(centre - 5),
      estimatedOvrMax: Math.ceil(centre + 5),
      tagHint: {
        unknown: '実力未知数の無名選手', gem: '光るものを感じる若き原石', specialist: `${charName}だけは別格との噂`, steady: '計算の立つ即戦力候補',
      }[kind],
      // Even the rumours about a specialist's character are reliable; the rest is guesswork.
      specialistHint: kind === 'specialist' ? main : null,
    });
  });
  return shuffle(rngFor(state, 'scoutOrder'), pool);
}

// ---------------------------------------------------------------- new career

export function sanitizeClubName(name: string): string | null {
  const v = name.replace(/\s+/g, ' ').trim();
  return v.length >= 1 && [...v].length <= 24 ? v : null;
}

export function sanitizeShortName(name: string): string | null {
  const v = name.replace(/\s+/g, '').toUpperCase();
  return v.length >= 1 && [...v].length <= 4 ? v : null;
}

export function createWorld(seed: number, options: { clubName?: string; shortName?: string } = {}): CareerState {
  const patch = structuredClone(DEFAULT_PATCH);
  const clubs: Record<string, Club> = {};
  const players: Record<string, CareerPlayer> = {};
  for (const c of CLUBS) {
    clubs[c.id] = {
      id: c.id, name: c.name, shortName: c.short, region: c.region, isUser: c.id === USER_CLUB_ID,
      isInternational: c.division === null, division: c.division, primaryColor: c.colors[0], accentColor: c.colors[1],
      cash: c.cash, reputation: c.reputation, tactics: { ...TACTICAL_PRESETS.balanced.tactics }, starters: [], rosterIds: [],
      titlesDomestic: 0, titlesMasters: 0, titlesWorlds: 0,
    };
  }
  const taken = new Set(CLUBS.map((c) => c.name));
  const name = sanitizeClubName(options.clubName ?? '');
  if (name && !taken.has(name)) clubs[USER_CLUB_ID].name = name;
  const short = sanitizeShortName(options.shortName ?? '');
  if (short && !CLUBS.some((c) => c.short === short)) clubs[USER_CLUB_ID].shortName = short;

  const state: CareerState = {
    saveVersion: CAREER_SAVE_VERSION,
    seed, season: 1, round: 1, totalRounds: TOTAL_ROUNDS, phase: 'regular_season', userClubId: USER_CLUB_ID,
    clubs, players, activePatch: patch,
    patchHistory: [{ season: 1, patch: structuredClone(patch), metaTag: '均衡環境', dominantStyles: ['balanced', 'tiki_taka'] }],
    fixtures: [], standings: { div1: [], div2: [] }, masters: null, worlds: null, pendingMatch: null,
    scoutPool: [], freeScoutsLeft: freeScouts(1), availableCoaches: makeCoaches(seed, 1, []), hiredCoaches: [],
    facilities: {
      gaming_house: makeFacility('gaming_house', 1),
      training_rig: makeFacility('training_rig', 1),
      analytics_lab: makeFacility('analytics_lab', 1),
      youth_academy: makeFacility('youth_academy', 1),
    },
    activeSponsor: { ...STARTER_SPONSOR }, sponsorOffers: makeSponsorOffers(seed, 1, clubs[USER_CLUB_ID]),
    incomingOffers: [], ledger: [], news: [], seasonHistory: [], hallOfFame: [], recordTransfer: null,
    expiringPlayerIds: [], offseasonSummary: null, offseasonRetirements: [], nextSeasonPatchPreview: null,
  };

  const add = (club: Club, player: ProPlayer): void => {
    players[player.id] = toCareerPlayer(player, club.id, club.id);
    club.rosterIds.push(player.id);
  };
  // Named professionals first, so generated handles can never collide with theirs.
  for (const p of foundingSquad()) add(clubs[USER_CLUB_ID], p);
  for (const c of CLUBS) {
    for (const id of c.presets ?? []) add(clubs[c.id], structuredClone(PRESET_PLAYERS.find((p) => p.id === id)!));
  }
  const used = usedHandles(state);
  for (const p of PRESET_PLAYERS) used.add(p.handle);
  for (const c of CLUBS) {
    const club = clubs[c.id];
    const rng = new Rng(hashSeed(seed, 'squad', c.id));
    // Cover characters the squad is still missing so every club can field a balanced four.
    const covered = new Set(club.rosterIds.map((id) => players[id].favoriteCharacterId));
    const wanted = shuffle(rng, CHARACTER_IDS.filter((ch) => !covered.has(ch)));
    if (!covered.has('terra')) wanted.unshift(...wanted.splice(wanted.indexOf('terra'), 1));
    for (let i = 0; club.rosterIds.length < c.size; i++) {
      const youngster = club.rosterIds.length === c.size - 1;
      const age = youngster ? int(rng, 16, 19) : int(rng, 19, 31);
      const ovr = c.ovr + rng.gauss() * 2.6 - (youngster ? 5 : 0);
      const specialist = !youngster && rng.chance(0.16);
      add(
        club,
        generateProPlayer(
          rng,
          {
            id: nextPlayerId(state), region: pickRegion(rng, c.region), age, ovr: specialist ? ovr - 6 : ovr,
            potential: ovr + (youngster ? rng.range(14, 26) : Math.max(1, (28 - age) * rng.range(0.8, 2.2))),
            main: wanted[i % Math.max(1, wanted.length)],
            mastery: specialist ? rng.range(90, 97) : undefined,
            trait: specialist ? 'specialist' : undefined,
          },
          used,
        ),
      );
    }
  }

  const user = clubs[USER_CLUB_ID];
  // The founding line-up starts the prodigy: learning by playing is the whole point of this club.
  user.starters = ['kbr_hinata', 'kbr_mio', 'kbr_riku', 'kbr_tetsu'].map((id) => defaultSlot(state, players[id]));
  for (const club of Object.values(clubs)) if (!club.isUser) managePrep(state, club);
  state.scoutPool = makeScoutPool(state);
  state.fixtures = makeSeasonFixtures(state);
  state.standings = computeStandings(state);
  addNews(state, 'patch', `${patch.name}の環境でSeason 1が開幕！`);
  addNews(state, 'youth', `${user.name}、資金${user.cash}万円からの挑戦が始まる。17歳のHINATAに注目が集まる。`);
  return state;
}
