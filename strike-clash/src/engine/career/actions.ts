import type { CareerAction, CareerActionResult, CareerPlayer, CareerState } from '../../shared/careerTypes';
import { CHARACTERS } from '../../shared/characters';
import { TACTICAL_PRESETS, computeBaseOvr } from '../../shared/presets';
import { clamp } from '../math';
import { makeFacility, marketInfo, scoutCostFor, sponsorEligible } from './economy';
import { defaultSlot } from './lineup';
import { startNextSeason } from './offseason';
import { toCareerPlayer } from './playerGen';
import { refreshPendingMatch, resolveStage } from './seasonSim';
import { computeStandings } from './standings';
import { findBuyer, movePlayer, pushTransferRecord } from './transfers';
import {
  MAX_COACHES, MAX_ROSTER, MIN_ROSTER, TRANSFER_FREEZE_CASH, addNews, postLedger, userClub, yen,
} from './util';
import { sanitizeClubName, sanitizeShortName } from './worldGen';

const ROLES = ['auto', 'striker', 'playmaker', 'enforcer', 'sweeper'];
const FOCUSES = ['balanced', 'mechanics', 'tactics', 'mental', 'character', 'rest'];

const ok = (message: string): CareerActionResult => ({ ok: true, message });
const fail = (message: string): CareerActionResult => ({ ok: false, message });

/** Why the club may not spend this amount right now, or null when it may. */
function blocked(state: CareerState, cost: number): string | null {
  const cash = userClub(state).cash;
  if (cash < TRANSFER_FREEZE_CASH) return `負債が${yen(-TRANSFER_FREEZE_CASH)}を超えているため、支出は凍結されています。`;
  if (cost > cash) return `資金が足りません（必要 ${yen(cost)} / 所持 ${yen(cash)}）。`;
  return null;
}

function ownPlayer(state: CareerState, id: string): CareerPlayer | null {
  return userClub(state).rosterIds.includes(id) ? state.players[id] : null;
}

const NOT_OWN = '自クラブの所属選手ではありません。';
const ROSTER_FULL = `ロスターは最大${MAX_ROSTER}名です。先に枠を空けてください。`;
const ROSTER_MIN = `公式戦には${MIN_ROSTER}名必要なため、これ以上選手を手放せません。`;

/** Mutates the given draft. The caller discards the draft whenever the result is not ok. */
export function applyAction(state: CareerState, action: CareerAction): CareerActionResult {
  const result = run(state, action);
  if (result.ok && action.type !== 'advance_non_user_phase') refreshPendingMatch(state);
  return result;
}

function run(state: CareerState, action: CareerAction): CareerActionResult {
  const club = userClub(state);
  const slotOf = (i: number) => (Number.isInteger(i) ? club.starters[i] : undefined);

  switch (action.type) {
    // ------------------------------------------------------------ line-up
    case 'set_starter_slot': {
      const slot = slotOf(action.slotIndex);
      if (!slot) return fail('存在しないスタメン枠です。');
      const cp = ownPlayer(state, action.playerId);
      if (!cp) return fail(NOT_OWN);
      if (action.characterId !== undefined && !Object.hasOwn(CHARACTERS, action.characterId)) return fail('存在しないキャラクターです。');
      if (action.role !== undefined && !ROLES.includes(action.role)) return fail('存在しない役割です。');
      const other = club.starters.findIndex((s) => s.playerId === cp.id);
      let next = slot;
      if (other < 0) next = defaultSlot(state, cp);
      else if (other !== action.slotIndex) {
        // Both players keep the character and role they already prepared.
        next = club.starters[other];
        club.starters[other] = slot;
      }
      club.starters[action.slotIndex] = {
        playerId: cp.id, characterId: action.characterId ?? next.characterId, role: action.role ?? next.role,
      };
      return ok(`${cp.player.handle}をスタメン${action.slotIndex + 1}番に起用しました。`);
    }
    case 'set_slot_character': {
      const slot = slotOf(action.slotIndex);
      if (!slot || !Object.hasOwn(CHARACTERS, action.characterId)) return fail('スタメン枠またはキャラクターの指定が不正です。');
      slot.characterId = action.characterId;
      const cp = state.players[slot.playerId];
      return ok(`${cp.player.handle}の使用キャラを${CHARACTERS[action.characterId].name}に変更しました（熟練度${cp.player.mastery[action.characterId]}）。`);
    }
    case 'set_slot_role': {
      const slot = slotOf(action.slotIndex);
      if (!slot || !ROLES.includes(action.role)) return fail('スタメン枠または役割の指定が不正です。');
      slot.role = action.role;
      return ok(`${state.players[slot.playerId].player.handle}の役割を変更しました。`);
    }
    case 'update_user_tactics': {
      const t = { ...club.tactics };
      const { preset, aceSlotIndex } = action.tactics;
      if (preset !== undefined) {
        if (!Object.hasOwn(TACTICAL_PRESETS, preset)) return fail('存在しない戦術プリセットです。');
        t.preset = preset;
      }
      for (const k of ['pressHeight', 'combatAggression', 'passTendency', 'peelPriority', 'skillDiscipline'] as const) {
        const v = action.tactics[k];
        if (v === undefined) continue;
        if (!Number.isFinite(v)) return fail('戦術の値が不正です。');
        t[k] = clamp(v, 0, 100);
      }
      if (aceSlotIndex !== undefined) {
        if (aceSlotIndex !== null && !slotOf(aceSlotIndex)) return fail('エースの指定が不正です。');
        t.aceSlotIndex = aceSlotIndex;
      }
      club.tactics = t;
      return ok('チーム戦術を更新しました。');
    }
    case 'set_player_training': {
      const cp = ownPlayer(state, action.playerId);
      if (!cp) return fail(NOT_OWN);
      const { focus, targetCharacterId } = action.training;
      if (!FOCUSES.includes(focus) || !Object.hasOwn(CHARACTERS, targetCharacterId)) return fail('トレーニング指定が不正です。');
      cp.training = { focus, targetCharacterId };
      return ok(
        focus === 'character'
          ? `${cp.player.handle}が${CHARACTERS[targetCharacterId].name}の特訓を開始します。`
          : `${cp.player.handle}のトレーニング方針を変更しました。`,
      );
    }
    case 'rename_club': {
      const name = sanitizeClubName(action.name);
      const short = sanitizeShortName(action.shortName);
      if (!name || !short) return fail('クラブ名は1〜24文字、略称は1〜4文字で入力してください。');
      if (Object.values(state.clubs).some((c) => !c.isUser && (c.name === name || c.shortName === short))) {
        return fail('その名前または略称は他クラブが使用しています。');
      }
      const old = club.name;
      club.name = name;
      club.shortName = short;
      // Trophies stay with the club, whatever it is called.
      for (const s of state.offseasonSummary ? [...state.seasonHistory, state.offseasonSummary] : state.seasonHistory) {
        if (s.div1ChampionId === club.id) s.div1ChampionName = name;
        if (s.div2ChampionId === club.id) s.div2ChampionName = name;
        if (s.worldsChampionId === club.id) s.worldsChampionName = name;
        if (s.mastersChampionName === old) s.mastersChampionName = name;
        if (s.seasonMvpClubName === old) s.seasonMvpClubName = name;
      }
      state.standings = computeStandings(state);
      return ok(`クラブ名を「${name}（${short}）」に変更しました。`);
    }

    // ------------------------------------------------------------ scouting
    case 'scout_prospect': {
      const p = state.scoutPool.find((x) => x.id === action.prospectId);
      if (!p) return fail('候補選手が見つかりません。');
      if (p.scouted) return fail(`${p.player.handle}は調査済みです。`);
      let how = '無料枠を使用';
      if (state.freeScoutsLeft > 0) state.freeScoutsLeft--;
      else {
        const cost = scoutCostFor(state, p.scoutCost);
        const why = blocked(state, cost);
        if (why) return fail(why);
        postLedger(state, 'scout', `${p.player.handle} スカウト調査`, -cost);
        how = `費用${yen(cost)}`;
      }
      const ovr = computeBaseOvr(p.player);
      p.scouted = true;
      p.estimatedOvrMin = Math.floor(ovr);
      p.estimatedOvrMax = Math.ceil(ovr);
      p.specialistHint = p.favoriteCharacterId;
      const mastery = p.player.mastery[p.favoriteCharacterId];
      p.tagHint = `潜在能力${p.player.potential}・${CHARACTERS[p.favoriteCharacterId].name}熟練度${mastery}`;
      return ok(`${p.player.handle}を調査しました（${how}）。総合${ovr}、${p.tagHint}。`);
    }
    case 'sign_prospect': {
      const p = state.scoutPool.find((x) => x.id === action.prospectId);
      if (!p) return fail('候補選手が見つかりません。');
      if (club.rosterIds.length >= MAX_ROSTER) return fail(ROSTER_FULL);
      const why = blocked(state, p.askingFee);
      if (why) return fail(why);
      const cp = toCareerPlayer(p.player, club.id, club.id);
      state.players[cp.id] = cp;
      club.rosterIds.push(cp.id);
      pushTransferRecord(state, cp, { id: null, name: 'スカウト' }, { id: club.id, name: club.name }, p.askingFee);
      postLedger(state, 'transfer_out', `${p.player.handle} 契約金`, -p.askingFee);
      state.scoutPool = state.scoutPool.filter((x) => x !== p);
      addNews(state, 'youth', `${club.name}が${p.player.handle}（${p.player.age}歳）と契約。`);
      return ok(`${p.player.handle}と契約しました（${yen(p.askingFee)}）。`);
    }

    // ------------------------------------------------------------ transfers
    case 'buy_player': {
      const info = marketInfo(state, action.playerId);
      if (!info) return fail('獲得できない選手です。');
      const cp = state.players[action.playerId];
      if (cp.clubId === club.id) return fail('すでに自クラブの選手です。');
      if (club.rosterIds.length >= MAX_ROSTER) return fail(ROSTER_FULL);
      const why = blocked(state, info.buyPrice);
      if (why) return fail(why);
      const seller = cp.clubId ? state.clubs[cp.clubId].name : '自由契約';
      movePlayer(state, cp.id, club.id, info.buyPrice);
      postLedger(state, 'transfer_out', `${cp.player.handle} 獲得（${seller}）`, -info.buyPrice);
      addNews(state, 'transfer', `${club.name}が${seller}の${cp.player.handle}を${yen(info.buyPrice)}で獲得！`);
      return ok(`${cp.player.handle}を${yen(info.buyPrice)}で獲得しました（年俸${yen(cp.player.salary)}）。`);
    }
    case 'sell_player': {
      const cp = ownPlayer(state, action.playerId);
      if (!cp) return fail(NOT_OWN);
      if (club.rosterIds.length <= MIN_ROSTER) return fail(ROSTER_MIN);
      const fee = marketInfo(state, cp.id)!.sellPrice;
      return sellTo(state, cp, findBuyer(state, cp, fee).id, fee);
    }
    case 'release_player': {
      const cp = ownPlayer(state, action.playerId);
      if (!cp) return fail(NOT_OWN);
      if (club.rosterIds.length <= MIN_ROSTER) return fail(ROSTER_MIN);
      movePlayer(state, cp.id, null, 0);
      addNews(state, 'transfer', `${cp.player.handle}が${club.name}を退団し、自由契約に。`);
      return ok(`${cp.player.handle}との契約を解除しました。`);
    }
    case 'respond_transfer_offer': {
      const offer = state.incomingOffers.find((o) => o.id === action.offerId);
      if (!offer) return fail('このオファーは既に無効です。');
      if (!action.accept) {
        state.incomingOffers = state.incomingOffers.filter((o) => o !== offer);
        return ok(`${offer.fromClubName}からの${offer.playerHandle}へのオファーを断りました。`);
      }
      const cp = ownPlayer(state, offer.playerId);
      if (!cp) return fail(NOT_OWN);
      if (club.rosterIds.length <= MIN_ROSTER) return fail(ROSTER_MIN);
      return sellTo(state, cp, offer.fromClubId, offer.fee);
    }
    case 'renew_contract': {
      const cp = ownPlayer(state, action.playerId);
      if (!cp) return fail(NOT_OWN);
      if (![1, 2, 3].includes(action.years)) return fail('契約年数は1〜3年で指定してください。');
      const years = cp.player.contractYears + action.years;
      if (years > 5) return fail('契約期間は最長5年です。');
      cp.player.salary = marketInfo(state, cp.id)!.renewalSalary;
      cp.player.contractYears = years;
      state.expiringPlayerIds = state.expiringPlayerIds.filter((id) => id !== cp.id);
      return ok(`${cp.player.handle}と契約を更新しました（残り${years}年・年俸${yen(cp.player.salary)}）。`);
    }

    // ------------------------------------------------------------ club
    case 'hire_coach': {
      const coach = state.availableCoaches.find((c) => c.id === action.coachId);
      if (!coach) return fail('そのコーチは現在契約できません。');
      if (state.hiredCoaches.length >= MAX_COACHES) return fail(`コーチは最大${MAX_COACHES}名までです。`);
      const why = blocked(state, coach.hireFee);
      if (why) return fail(why);
      postLedger(state, 'coach', `${coach.name} 契約金`, -coach.hireFee);
      state.availableCoaches = state.availableCoaches.filter((c) => c !== coach);
      state.hiredCoaches.push(coach);
      return ok(`${coach.title}の${coach.name}を招聘しました。`);
    }
    case 'fire_coach': {
      const coach = state.hiredCoaches.find((c) => c.id === action.coachId);
      if (!coach) return fail('雇用中のコーチではありません。');
      state.hiredCoaches = state.hiredCoaches.filter((c) => c !== coach);
      state.availableCoaches.push(coach);
      return ok(`${coach.name}との契約を終了しました。`);
    }
    case 'upgrade_facility': {
      if (!Object.hasOwn(state.facilities, action.facilityId)) return fail('存在しない施設です。');
      const f = state.facilities[action.facilityId];
      if (f.nextUpgradeCost === null) return fail(`${f.name}は最大レベルです。`);
      const why = blocked(state, f.nextUpgradeCost);
      if (why) return fail(why);
      postLedger(state, 'facility', `${f.name} Lv${f.level + 1}へ増築`, -f.nextUpgradeCost);
      state.facilities[f.id] = makeFacility(f.id, f.level + 1);
      return ok(`${f.name}をLv${f.level + 1}に強化しました。`);
    }
    case 'select_sponsor': {
      const deal = state.sponsorOffers.find((d) => d.id === action.sponsorId);
      if (!deal) return fail('提示されていないスポンサーです。');
      if (deal.id === state.activeSponsor.id) return fail(`${deal.name}とは契約済みです。`);
      if (state.phase !== 'offseason' && state.round > 1) return fail('スポンサーはオフシーズンか開幕前にのみ変更できます。');
      if (!sponsorEligible(club, deal)) {
        return fail(`契約条件（Div.${deal.minDivision}以上・評判${deal.minReputation}以上）を満たしていません。`);
      }
      // The offer stays listed so the board can still show it as the signed deal.
      state.activeSponsor = structuredClone(deal);
      addNews(state, 'finance', `${club.name}が${deal.name}とスポンサー契約を締結。`);
      return ok(`${deal.name}と${deal.remainingSeasons}シーズンの契約を結びました。`);
    }

    // ------------------------------------------------------------ calendar
    case 'advance_non_user_phase': {
      if (state.pendingMatch) return fail('先に自クラブの公式戦を消化してください。');
      if (state.phase === 'offseason') return fail('オフシーズンです。準備ができたら次のシーズンを開始してください。');
      resolveStage(state, null);
      return ok('他クラブの試合が終了し、日程が進みました。');
    }
    case 'start_next_season': {
      if (state.phase !== 'offseason') return fail('シーズンはまだ終わっていません。');
      startNextSeason(state);
      return ok(`Season ${state.season}が開幕しました！`);
    }
    default:
      return fail('不明な操作です。');
  }
}

function sellTo(state: CareerState, cp: CareerPlayer, buyerId: string, fee: number): CareerActionResult {
  const buyer = state.clubs[buyerId];
  movePlayer(state, cp.id, buyerId, fee);
  postLedger(state, 'transfer_in', `${cp.player.handle} 売却（${buyer.name}）`, fee);
  addNews(state, 'transfer', `${cp.player.handle}が${yen(fee)}で${buyer.name}へ移籍。新天地での活躍に期待。`);
  return ok(`${cp.player.handle}を${buyer.name}へ${yen(fee)}で売却しました。`);
}
