import type { DungeonMap, DungeonTile, GridPos } from '../shared/types';

export const BARRICADE_PATH_COST = 8;

const NEIGHBOURS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [0, -1],
  [0, 1],
  [-1, 0],
];

export function getTile(dungeon: DungeonMap, x: number, y: number): DungeonTile | null {
  if (!Number.isInteger(x) || !Number.isInteger(y)) return null;
  return dungeon.tiles[y]?.[x] ?? null;
}

export function neighbours(dungeon: DungeonMap, x: number, y: number): DungeonTile[] {
  const out: DungeonTile[] = [];
  for (const [dx, dy] of NEIGHBOURS) {
    const tile = getTile(dungeon, x + dx, y + dy);
    if (tile) out.push(tile);
  }
  return out;
}

export function isWalkable(tile: DungeonTile | null): tile is DungeonTile {
  return tile !== null && tile.kind !== 'rock' && tile.kind !== 'facility';
}

/**
 * Dijkstra over the 4-connected grid. Friendly staff open barricades freely
 * (`barricadeCost = 1`), invaders treat them as an expensive detour.
 */
export function findPath(
  dungeon: DungeonMap,
  from: GridPos,
  to: GridPos,
  barricadeCost: number = BARRICADE_PATH_COST,
): GridPos[] | null {
  if (!isWalkable(getTile(dungeon, from.x, from.y))) return null;
  if (!isWalkable(getTile(dungeon, to.x, to.y))) return null;
  const { width, height } = dungeon;
  const size = width * height;
  const cost = new Array<number>(size).fill(Infinity);
  const previous = new Array<number>(size).fill(-1);
  const start = from.y * width + from.x;
  const goal = to.y * width + to.x;
  cost[start] = 0;
  // Edge costs are small integers, so buckets give an O(cells) ordered queue.
  const buckets: number[][] = [[start]];
  for (let level = 0; level < buckets.length; level++) {
    const bucket = buckets[level];
    if (!bucket) continue;
    for (let i = 0; i < bucket.length; i++) {
      const index = bucket[i];
      if (cost[index] !== level) continue;
      if (index === goal) {
        const path: GridPos[] = [];
        for (let at = goal; at !== -1; at = previous[at]) {
          path.push({ x: at % width, y: Math.floor(at / width) });
        }
        return path.reverse();
      }
      for (const tile of neighbours(dungeon, index % width, Math.floor(index / width))) {
        if (!isWalkable(tile)) continue;
        const nextCost = level + (tile.kind === 'barricade' ? barricadeCost : 1);
        const nextIndex = tile.y * width + tile.x;
        if (nextCost >= cost[nextIndex]) continue;
        cost[nextIndex] = nextCost;
        previous[nextIndex] = index;
        (buckets[nextCost] ??= []).push(nextIndex);
      }
    }
  }
  return null;
}

export function findInvasionPath(dungeon: DungeonMap): GridPos[] | null {
  return findPath(dungeon, dungeon.entrance, dungeon.core);
}

/** True when turning (x, y) into an impassable tile would seal the core. */
export function wouldSealCore(dungeon: DungeonMap, x: number, y: number): boolean {
  const tile = getTile(dungeon, x, y);
  if (!tile) return true;
  const original = tile.kind;
  tile.kind = 'rock';
  const sealed = findInvasionPath(dungeon) === null;
  tile.kind = original;
  return sealed;
}
