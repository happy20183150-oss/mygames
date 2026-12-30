import { FACILITY_DEFS, PROVISIONAL_CONFIG as C, TRAP_DEFS } from '../shared/config';
import type { DungeonTile, FacilityType, GameAction, GameState, GridPos, TrapType } from '../shared/types';

export type Tool =
  | 'inspect'
  | 'excavate'
  | 'barricade'
  | 'repair'
  | 'demolish'
  | `trap:${TrapType}`
  | `facility:${Exclude<FacilityType, 'core'>}`
  | `assign:${string}`;
export const names = {
  inspect: '調査',
  excavate: '掘削',
  barricade: '防柵',
  repair: '修理',
  demolish: '撤去',
};
export const kinds = {
  floor: '石畳',
  rock: '岩盤',
  entrance: '侵入口',
  core: '蒼脈核',
  facility: '施設',
  barricade: '防柵',
};
export const coords = ({ x, y }: GridPos) => String.fromCharCode(65 + x) + (y + 1);
export function facilityAt(s: GameState, t: DungeonTile) {
  return s.facilities.find((f) => f.id === t.facilityId || (f.x === t.x && f.y === t.y));
}
export function tileLabel(s: GameState, t: DungeonTile) {
  const f = facilityAt(s, t);
  return t.trap ? TRAP_DEFS[t.trap.type].name : f ? FACILITY_DEFS[f.type].name : kinds[t.kind];
}
export function toolInfo(s: GameState, tool: Tool) {
  const id = tool.slice(tool.indexOf(':') + 1);
  if (tool.startsWith('trap:')) {
    const d = TRAP_DEFS[id as TrapType];
    return { name: d.name, cost: d.buildCost, upkeep: d.dailyUpkeep, range: d.range };
  }
  if (tool.startsWith('facility:')) {
    const d = FACILITY_DEFS[id as FacilityType];
    return { name: d.name, cost: d.buildCost, upkeep: d.baseUpkeep };
  }
  if (tool.startsWith('assign:'))
    return { name: (s.staff.find((a) => a.id === id)?.name ?? '人材') + 'を配置' };
  if (tool === 'excavate') return { name: names.excavate, cost: C.excavateCost, upkeep: 0 };
  if (tool === 'barricade')
    return { name: names.barricade, cost: C.barricadeCost, upkeep: C.barricadeDailyUpkeep };
  return { name: names[tool as keyof typeof names] };
}

export function tileAction(s: GameState, t: DungeonTile, tool: Tool): GameAction | null {
  const { x, y } = t;
  switch (tool) {
    case 'inspect':
      return null;
    case 'excavate':
      return { type: 'EXCAVATE_TILE', x, y };
    case 'barricade':
      return { type: 'PLACE_BARRICADE', x, y };
    case 'demolish':
      return { type: 'DEMOLISH_TILE', x, y };
    case 'repair': {
      if (t.kind === 'core') return { type: 'REPAIR_CORE' };
      const f = facilityAt(s, t);
      if (f) return { type: 'REPAIR_FACILITY', facilityId: f.id };
      return { type: 'REPAIR_TRAP', x, y };
    }
    default:
      if (tool.startsWith('assign:'))
        return { type: 'ASSIGN_STAFF', staffId: tool.slice(7), assignment: { kind: 'tile', x, y } };
      if (tool.startsWith('trap:'))
        return { type: 'PLACE_TRAP', x, y, trapType: tool.slice(5) as TrapType };
      return { type: 'BUILD_FACILITY', x, y, facilityType: tool.slice(9) as Exclude<FacilityType, 'core'> };
  }
}

// Simulate closing one square for the placement preview. The engine validates the real edit.
function hasRoute(s: GameState, blocked: DungeonTile) {
  const { entrance, tiles } = s.dungeon;
  const queue = [tiles[entrance.y][entrance.x]],
    seen = new Set(queue);
  for (const { x, y, kind } of queue) {
    if (kind === 'core') return true;
    for (const tile of [tiles[y - 1]?.[x], tiles[y + 1]?.[x], tiles[y][x - 1], tiles[y][x + 1]]) {
      if (
        tile &&
        tile !== blocked &&
        !seen.has(tile) &&
        ['floor', 'core', 'entrance', 'barricade'].includes(tile.kind)
      ) {
        queue.push(tile);
        seen.add(tile);
      }
    }
  }
  return false;
}
export function canPlace(s: GameState, t: DungeonTile, tool: Tool) {
  const info = toolInfo(s, tool);
  if (info.cost && info.cost > s.cash) return false;
  if (tool === 'inspect') return true;
  if (tool === 'excavate') {
    const { x, y } = t,
      { tiles } = s.dungeon;
    return (
      t.kind === 'rock' &&
      [tiles[y - 1]?.[x], tiles[y + 1]?.[x], tiles[y][x - 1], tiles[y][x + 1]].some(
        (a) => a && a.kind !== 'rock',
      )
    );
  }
  if (tool === 'demolish') {
    const f = facilityAt(s, t);
    if ((f?.type === 'workshop' || f?.type === 'research_lab') && s.workshopJobs.length) return false;
    return !!t.trap || t.kind === 'barricade' || t.kind === 'facility';
  }
  if (tool === 'repair') {
    if (t.kind === 'barricade') return (t.barricadeHp ?? 0) < (t.barricadeMaxHp ?? 0);
    const f = facilityAt(s, t);
    return t.kind === 'core'
      ? s.coreHp < s.coreMaxHp
      : t.trap
        ? t.trap.durability < t.trap.maxDurability
        : !!f && f.durability < f.maxDurability;
  }
  if (tool.startsWith('assign:')) return ['floor', 'barricade', 'entrance'].includes(t.kind);
  return t.kind === 'floor' && !t.trap && (!tool.startsWith('facility:') || hasRoute(s, t));
}
