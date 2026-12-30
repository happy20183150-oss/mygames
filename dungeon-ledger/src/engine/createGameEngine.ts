import type { GameEngine } from '../shared/api';
import type { ActionResult, GameAction, GameState } from '../shared/types';
import { MAX_FRAME_SECONDS, MAX_SUBSTEP_SECONDS, simulate, startBattle } from './battle';
import { computeForecast } from './economy';
import {
  buildFacility,
  demolishTile,
  excavateTile,
  placeBarricade,
  placeTrap,
  repairAllTraps,
  repairCore,
  repairFacility,
  repairTile,
  unlockTech,
  upgradeFacility,
} from './facilities';
import { addGoal, removeGoal, updateGoals } from './goals';
import { createInitialState } from './initialState';
import {
  appraiseItem,
  buyMaterial,
  dismantleItem,
  sellItem,
  sellMaterial,
  startWorkshopJob,
  valueItem,
} from './items';
import { findInvasionPath } from './pathfinding';
import { parseSave, serializeSave } from './persistence';
import { buildForecast } from './raids';
import { emergencyRebuild, finishSettlement, settleDay } from './settlement';
import {
  breedCrop,
  changeShopLocation,
  craftProduct,
  harvestPlot,
  improveSoil,
  listShopItem,
  openShop,
  plantCrop,
  unlistShopItem,
  unlockPlot,
} from './sideBusiness';
import {
  assignStaff,
  dismissStaff,
  equipItem,
  hireStaff,
  refreshCandidates,
  setGrowthFocus,
  setStaffRole,
  trainStaff,
  unequipItem,
} from './staff';
import { createDraft, fail, notify, ok } from './util';

/** Hard stop for fast-forwarding; far above the 90 s battle limit. */
const MAX_SKIP_STEPS = 6000;

/** Actions that are legal outside the planning phase. */
const ANYTIME_ACTIONS: ReadonlySet<GameAction['type']> = new Set([
  'SET_BATTLE_SPEED',
  'FINISH_SETTLEMENT',
  'EMERGENCY_REBUILD',
  'ADD_GOAL',
  'REMOVE_GOAL',
  'CLEAR_NOTIFICATION',
]);

const PHASE_REFUSAL: Record<GameState['phase'], string> = {
  planning: '',
  battle: '戦闘中は実行できません。',
  settlement: '決算を締めてから実行してください。',
  collapsed: '防衛崩壊中です。緊急再建かロードを選んでください。',
  bankrupt: '破産しました。ロードするか新しく始めてください。',
};

export function createGameEngine(initialSave?: string): GameEngine {
  const listeners = new Set<(state: GameState) => void>();
  let state = createInitialState();
  if (initialSave !== undefined) {
    const parsed = parseSave(initialSave);
    if (parsed.ok) state = parsed.state;
    else notify(state, parsed.message);
  }

  /** Publishes a new snapshot; previously handed-out snapshots stay untouched. */
  function commit(next: GameState): void {
    updateGoals(next);
    state = next;
    for (const listener of [...listeners]) listener(state);
  }

  return {
    getState: () => state,

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    dispatch(action) {
      if (state.phase !== 'planning' && !ANYTIME_ACTIONS.has(action.type)) {
        return fail(PHASE_REFUSAL[state.phase]);
      }
      // Work on a draft so a refused action can never leave partial changes.
      const draft = createDraft(state);
      const result = applyAction(draft, action);
      if (result.ok) commit(draft);
      return result;
    },

    stepBattle(dtSeconds) {
      const battle = state.battle;
      if (state.phase !== 'battle' || !battle || battle.speed === 0) return;
      if (!Number.isFinite(dtSeconds) || dtSeconds <= 0) return;
      const draft = createDraft(state);
      const outcome = simulate(draft, Math.min(dtSeconds, MAX_FRAME_SECONDS) * battle.speed);
      if (outcome !== 'ongoing') settleDay(draft, outcome === 'core_destroyed');
      commit(draft);
    },

    skipToSettlement() {
      if (state.phase !== 'battle') return;
      const draft = createDraft(state);
      let outcome = simulate(draft, MAX_SUBSTEP_SECONDS);
      for (let step = 0; outcome === 'ongoing' && step < MAX_SKIP_STEPS; step++) {
        outcome = simulate(draft, MAX_SUBSTEP_SECONDS);
      }
      settleDay(draft, outcome === 'core_destroyed');
      commit(draft);
    },

    getFinancialForecast: () => computeForecast(state),
    getItemValuation: (itemId) => valueItem(state, itemId),
    getPreviewPath: () => findInvasionPath(state.dungeon) ?? [],
    exportSave: () => serializeSave(state),

    importSave(json) {
      const parsed = parseSave(json);
      if (!parsed.ok) return fail(parsed.message);
      state = parsed.state;
      for (const listener of [...listeners]) listener(state);
      return ok(`${state.day} 日目のデータを読み込みました。`);
    },

    resetGame(seed) {
      commit(createInitialState(seed ?? Date.now()));
    },
  };
}

function startDay(state: GameState, provokeRaid: boolean): ActionResult {
  const forecast =
    state.nextRaidForecast.isRaidDay || !provokeRaid
      ? state.nextRaidForecast
      : { ...buildForecast(state.day, 'recon', state.market.blackMarketHeat), raidName: '誘引したヴァルグ斥候隊' };
  const { intensity } = forecast;
  if (intensity === 'none') {
    settleDay(state, false);
    return ok('静かな一日が過ぎました。決算を確認してください。');
  }
  startBattle(state, { ...forecast, intensity });
  return ok(`${forecast.raidName}との戦闘を開始しました。`);
}

function applyAction(state: GameState, action: GameAction): ActionResult {
  switch (action.type) {
    case 'EXCAVATE_TILE':
      return excavateTile(state, action.x, action.y);
    case 'PLACE_BARRICADE':
      return placeBarricade(state, action.x, action.y);
    case 'PLACE_TRAP':
      return placeTrap(state, action.x, action.y, action.trapType);
    case 'BUILD_FACILITY':
      return buildFacility(state, action.x, action.y, action.facilityType);
    case 'DEMOLISH_TILE':
      return demolishTile(state, action.x, action.y);
    case 'REPAIR_TRAP':
      return repairTile(state, action.x, action.y);
    case 'REPAIR_ALL_TRAPS':
      return repairAllTraps(state);
    case 'REPAIR_CORE':
      return repairCore(state);
    case 'UPGRADE_FACILITY':
      return upgradeFacility(state, action.facilityId);
    case 'REPAIR_FACILITY':
      return repairFacility(state, action.facilityId);
    case 'UNLOCK_TECH':
      return unlockTech(state, action.techId);
    case 'START_DAY':
      return startDay(state, action.provokeRaid ?? false);
    case 'SET_BATTLE_SPEED':
      if (!state.battle || state.phase !== 'battle') return fail('戦闘中ではありません。');
      if (![0, 1, 2, 4].includes(action.speed)) return fail('不明な速度です。');
      state.battle.speed = action.speed;
      return ok(action.speed === 0 ? '一時停止しました。' : `戦闘速度 ×${action.speed}`);
    case 'FINISH_SETTLEMENT':
      return finishSettlement(state, action.repairAllTraps ?? false);
    case 'EMERGENCY_REBUILD':
      return emergencyRebuild(state);
    case 'APPRAISE_ITEM':
      return appraiseItem(state, action.itemId);
    case 'START_WORKSHOP_JOB':
      return startWorkshopJob(state, action.itemId, action.kind, action.staffId);
    case 'DISMANTLE_ITEM':
      return dismantleItem(state, action.itemId);
    case 'SELL_ITEM':
      return sellItem(state, action.itemId, action.channel);
    case 'BUY_MATERIAL':
      return buyMaterial(state, action.material, action.amount);
    case 'SELL_MATERIAL':
      return sellMaterial(state, action.material, action.amount);
    case 'HIRE_STAFF':
      return hireStaff(state, action.candidateId);
    case 'REFRESH_CANDIDATES':
      return refreshCandidates(state);
    case 'DISMISS_STAFF':
      return dismissStaff(state, action.staffId);
    case 'SET_STAFF_ROLE':
      return setStaffRole(state, action.staffId, action.role);
    case 'SET_STAFF_GROWTH_FOCUS':
      return setGrowthFocus(state, action.staffId, action.focus);
    case 'ASSIGN_STAFF':
      return assignStaff(state, action.staffId, action.assignment);
    case 'TRAIN_STAFF':
      return trainStaff(state, action.staffId);
    case 'EQUIP_ITEM':
      return equipItem(state, action.staffId, action.itemId, action.slot);
    case 'UNEQUIP_ITEM':
      return unequipItem(state, action.staffId, action.slot);
    case 'UNLOCK_FARM_PLOT':
      return unlockPlot(state);
    case 'IMPROVE_PLOT_SOIL':
      return improveSoil(state, action.plotId, action.useCompost);
    case 'PLANT_CROP':
      return plantCrop(state, action.plotId, action.cropType);
    case 'HARVEST_PLOT':
      return harvestPlot(state, action.plotId);
    case 'BREED_CROP':
      return breedCrop(state, action.cropType);
    case 'OPEN_SHOP':
      return openShop(state, action.locationId);
    case 'CHANGE_SHOP_LOCATION':
      return changeShopLocation(state, action.locationId);
    case 'LIST_SHOP_ITEM':
      return listShopItem(state, action.itemId, action.markupPercent);
    case 'UNLIST_SHOP_ITEM':
      return unlistShopItem(state, action.listingId);
    case 'CRAFT_SHOP_PRODUCT':
      return craftProduct(state, action.recipeId);
    case 'ADD_GOAL':
      return addGoal(state, action.title, action.metric, action.targetValue);
    case 'REMOVE_GOAL':
      return removeGoal(state, action.goalId);
    case 'CLEAR_NOTIFICATION':
      state.notifications = [];
      return ok('通知を消去しました。');
    default:
      return fail('不明な操作です。');
  }
}
