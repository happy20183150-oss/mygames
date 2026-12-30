import type { GameAction, GameState } from '../shared/types';
import { P, caption, box, ditherGlow, stamp, spark, U, type Pen } from './pixel';
import { starCoin } from './pixelSprites';
import { signed } from './common';

type Effect =
  | 'dust'
  | 'spark'
  | 'shard'
  | 'glint'
  | 'ring'
  | 'coins'
  | 'crate'
  | 'slash'
  | 'recruit'
  | 'leaf'
  | 'sprout'
  | 'harvest'
  | 'bloom'
  | 'list';
export type RoomFxEvent = {
  id: number;
  started: number;
  kind: Effect;
  label: string;
  x: number;
  y: number;
  color: string;
};
let sequence = 0;
export function bedPosition(index: number) {
  return { x: 48 + (index % 3) * 72, y: 101 + Math.floor(index / 3) * 42 };
}
export function staffPosition(index: number, count: number) {
  const cols = Math.min(6, count),
    col = index % cols,
    n = Math.min(cols, count - index + col);
  return {
    x: 120 + (2 * col - n + 1) * 18,
    y: count > 6 ? 111 + Math.floor(index / cols) * 34 : 129,
  };
}
export function shelfPosition(i: number) {
  return { x: 113 + (i % 4) * 18, y: 45 + Math.floor(i / 4) * 26 };
}
export function actionFx(
  a: GameAction,
  before: GameState,
  s: GameState,
  room: string,
): RoomFxEvent | null {
  const delta = signed(s.cash - before.cash);
  const make = (kind: Effect, label: string, x: number, y: number, color = P.g): RoomFxEvent => ({
    id: ++sequence,
    started: performance.now(),
    kind,
    label,
    x,
    y,
    color,
  });
  if (room === 'dungeon') {
    const target =
      'x' in a
        ? a
        : a.type === 'REPAIR_CORE'
          ? s.dungeon.core
          : a.type === 'REPAIR_FACILITY'
            ? s.facilities.find((f) => f.id === a.facilityId)
            : a.type === 'REPAIR_ALL_TRAPS'
              ? before.dungeon.tiles
                  .flat()
                  .find((t) => t.trap && t.trap.durability < t.trap.maxDurability)
              : null;
    return target
      ? make(
          a.type === 'EXCAVATE_TILE' || a.type === 'DEMOLISH_TILE' ? 'dust' : 'spark',
          s.cash === before.cash ? '完了' : delta,
          (target.x + 0.5) * U,
          (target.y + 0.5) * U,
        )
      : null;
  }
  switch (a.type) {
    case 'APPRAISE_ITEM':
      return make(
        'glint',
        '潜在 ' + s.inventory.find((i) => i.id === a.itemId)?.potential,
        73,
        112,
      );
    case 'START_WORKSHOP_JOB':
      return a.kind === 'research'
        ? make('ring', '研究消費', 73, 112, P.V)
        : make('spark', a.kind === 'repair' ? '修復' : '加工', 73, 112, P.o);
    case 'DISMANTLE_ITEM':
      return make('shard', '分解', 73, 112, P.C);
    case 'SELL_ITEM':
      return make('coins', delta, a.channel === 'black_market' ? 36 : 114, 108);
    case 'BUY_MATERIAL':
    case 'SELL_MATERIAL':
      return make('crate', delta, 198, 120, P.g);
    case 'TRAIN_STAFF':
    case 'HIRE_STAFF': {
      const i =
        a.type === 'HIRE_STAFF' ? s.staff.length - 1 : s.staff.findIndex((m) => m.id === a.staffId);
      const { x, y } = staffPosition(i, s.staff.length);
      if (a.type === 'HIRE_STAFF') return make('recruit', s.staff[i].name, x, y);
      const old = before.staff[i],
        next = s.staff[i];
      const gain = next.xp - old.xp + (old.level === next.level ? 0 : old.xpToNext);
      return make('slash', '+' + gain + ' XP', x, y, P.C);
    }
    case 'UPGRADE_FACILITY':
    case 'REPAIR_CORE':
    case 'REPAIR_FACILITY':
      return make('spark', a.type === 'UPGRADE_FACILITY' ? '施設増強' : '修理', 191, 60);
    case 'UNLOCK_TECH':
      return make('ring', '研究解禁', 193, 57, P.C);
    case 'BREED_CROP':
      return make('ring', '品種等級 ' + s.farm.strainGrades[a.cropType], 57, 48, P.G);
    case 'UNLOCK_FARM_PLOT':
    case 'IMPROVE_PLOT_SOIL':
    case 'PLANT_CROP':
    case 'HARVEST_PLOT': {
      const i =
        a.type === 'UNLOCK_FARM_PLOT'
          ? s.farm.plots.length - 1
          : s.farm.plots.findIndex((p) => p.id === a.plotId);
      const { x, y } = bedPosition(i);
      if (a.type === 'UNLOCK_FARM_PLOT') return make('dust', '開拓', x, y);
      if (a.type === 'PLANT_CROP') return make('sprout', '作付', x, y, P.G);
      if (a.type === 'HARVEST_PLOT') return make('harvest', '+収穫', x, y, P.y);
      return make('leaf', '土壌 ' + s.farm.plots[i].soilQuality, x, y, P.G);
    }
    case 'OPEN_SHOP':
    case 'CHANGE_SHOP_LOCATION':
      return make('bloom', a.type === 'OPEN_SHOP' ? '開業' : '移転', 44, 49);
    case 'LIST_SHOP_ITEM': {
      const { x, y } = shelfPosition(s.shop.listings.length - 1);
      return make('list', '出品', x, y);
    }
    case 'CRAFT_SHOP_PRODUCT':
      return make('glint', '製作', 57, 116);
    case 'ADD_GOAL':
    case 'REMOVE_GOAL':
      return make('glint', a.type === 'ADD_GOAL' ? '目標を追加' : '目標を削除', 193, 57);
    default:
      return null;
  }
}

export function progress(fx: RoomFxEvent | null, now: number) {
  return fx ? Math.min(1, Math.max(0, (now - fx.started) / 1050)) : 1;
}
export function drawFx(p: Pen, fx: RoomFxEvent, f: number) {
  if (f >= 1) return;
  const { x, y, kind, label, color } = fx;
  const step = Math.floor(f * 12);
  if (step < 4) ditherGlow(p, kind === 'ring' ? P.v : P.a, x, y, 15 - step * 3);
  for (let i = 0; i < 9; i++) {
    const u = (step - (i % 3)) / 10;
    if (u < 0 || u > 1) continue;
    const dx = Math.floor((i - 4) * u * 8);
    const dy = Math.floor(-u * (1 - u) * (68 + (i % 4) * 14) + u * 6);
    if (kind === 'coins') stamp(p, starCoin, x + dx - 3, y + dy);
    else if (kind === 'dust' || kind === 'crate') box(p, P.h, x + dx, y + dy, 2, 2);
    else spark(p, x + dx, y + dy, i % 2 ? color : P.w, 1);
  }
  caption(p, label, x, y - 7 - step * 2, color);
}
