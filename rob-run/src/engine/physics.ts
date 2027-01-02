import type { AABB, SmokeCloudState, Vec2, Vec3, VehicleKind } from '../types/contracts';

export const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max));
export const distance = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.z - b.z);
export const yawTo = (a: Vec2, b: Vec2) => Math.atan2(a.x - b.x, a.z - b.z);
export const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));
export const elevated = (v: Vec3, h: number): Vec3 => ({ ...v, y: v.y + h });
export const offset = (a: Vec3, d: Vec3, t: number): Vec3 =>
  ({ x: a.x + d.x * t, y: a.y + d.y * t, z: a.z + d.z * t });
export const forward = (yaw: number, pitch = 0): Vec3 =>
  ({ x: -Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: -Math.cos(yaw) * Math.cos(pitch) });
export const right = (yaw: number): Vec3 => ({ x: Math.cos(yaw), y: 0, z: -Math.sin(yaw) });
export const direction = (a: Vec3, b: Vec3): Vec3 => {
  const x = b.x - a.x, y = b.y - a.y, z = b.z - a.z;
  const length = Math.hypot(x, y, z) || 1;
  return { x: x / length, y: y / length, z: z / length };
};

// Each hull is a capsule sampled at the axle centers and midpoint.
function hull(halfWidth: number, halfLength: number) {
  const axle = halfLength - halfWidth;
  return { halfWidth, halfLength, discs: [-axle, 0, axle] };
}
const sedan = hull(1.08, 2.23), motorcycle = hull(0.45, 1.15), tank = hull(1.9, 3.1);
export const vehicleHull = (kind: VehicleKind) => kind === 'motorcycle' ? motorcycle : kind === 'tank' ? tank : sedan;

export const PLAYER_RADIUS = 0.39;
export const NPC_RADIUS = 0.34;

export function separateCircle(pos: Vec3, other: Vec3, gap: number, share = 1): Vec3 {
  const dx = pos.x - other.x, dz = pos.z - other.z;
  if (dx*dx + dz*dz >= gap*gap - 1e-10 || Math.abs(pos.y - other.y) >= 1.8) return pos;
  const d = Math.hypot(dx, dz), push = (gap - d) * share;
  return { x: pos.x + (d ? dx / d : 1) * push, y: pos.y, z: pos.z + (d ? dz / d : 0) * push };
}

export type OpenDoors = ReadonlySet<string>;

// Static geometry is immutable. Cache each 12 m tile with a 6 m apron so
// local sweeps and projections need just one lookup, even across a tile edge.
// Door/upgrade state is still evaluated on every contact.
const tiles = new WeakMap<readonly AABB[], Map<string, AABB[]>>();
export function localSolids(boxes: readonly AABB[], x: number, z: number, reach: number): readonly AABB[] {
  if (boxes.length < 64 || reach > 6) return boxes;
  let grid = tiles.get(boxes);
  if (!grid) {
    grid = new Map();
    tiles.set(boxes, grid);
  }
  const left = Math.floor(x / 12) * 12, top = Math.floor(z / 12) * 12;
  const key = left + ',' + top;
  let tile = grid.get(key);
  if (!tile) {
    tile = boxes.filter(b => b.minX <= left + 18 && b.maxX >= left - 6 && b.minZ <= top + 18 && b.maxZ >= top - 6);
    grid.set(key, tile);
  }
  return tile;
}

/** Project a moved circle out of solids. Only the penetrating normal component
 * is removed, so the remaining tangential motion slides along the surface. */
export function resolveCircleAABB(pos: Vec3, radius: number, height: number,
                                  boxes: readonly AABB[], open: OpenDoors): Vec3 {
  let { x, y, z } = pos;
  for (let pass = 0; pass < 8; pass++) {
    let deepest = 0, pushX = 0, pushZ = 0;
    for (const b of localSolids(boxes, x, z, radius)) {
      if (x <= b.minX - radius || x >= b.maxX + radius || z <= b.minZ - radius || z >= b.maxZ + radius ||
          b.minY >= y + height || b.maxY <= y || (b.dynamicId && open.has(b.dynamicId))) continue;
      const dx = x - clamp(x, b.minX, b.maxX), dz = z - clamp(z, b.minZ, b.maxZ);
      const d2 = dx * dx + dz * dz;
      if (d2 >= radius * radius - 1e-10) continue;
      if (d2 > 0) {
        const d = Math.sqrt(d2);
        if (radius - d <= deepest) continue;
        deepest = radius - d;
        pushX = dx * deepest / d;
        pushZ = dz * deepest / d;
      } else {
        const min = Math.min(x - b.minX, b.maxX - x, z - b.minZ, b.maxZ - z);
        if (radius + min <= deepest) continue;
        deepest = radius + min;
        pushX = min === x - b.minX ? -deepest : min === b.maxX - x ? deepest : 0;
        pushZ = pushX ? 0 : min === z - b.minZ ? -deepest : deepest;
      }
    }
    if (!deepest) break;
    x += pushX;
    z += pushZ;
  }
  return { x, y, z };
}

/** Sweep the center through each short step, then project the full circle.
 * Keep the original step vector so blocked motion never accumulates at a corner. */
export function moveCircleSubstepped(from: Vec3, to: Vec3, radius: number, height: number,
                                     boxes: readonly AABB[], open: OpenDoors, maxStep = 0.15): Vec3 {
  const steps = Math.max(1, Math.ceil(distance(from, to) / (maxStep > 0 ? maxStep : 0.15)));
  const dx = (to.x - from.x) / steps, dz = (to.z - from.z) / steps;
  let pos = from;
  for (let i = 1; i <= steps; i++) {
    const y = i === steps ? to.y : from.y + (to.y - from.y) * i / steps;
    const next = { x: pos.x + dx, y, z: pos.z + dz };
    if (dx || dz) {
      const hit = raycastAABB({ x: pos.x, y, z: pos.z }, { x: dx, y: 0, z: dz }, 1,
        boxes, open, 0, 'movement', height);
      if (hit?.normal.x) next.x = hit.point.x + hit.normal.x * radius;
      if (hit?.normal.z) next.z = hit.point.z + hit.normal.z * radius;
    }
    pos = resolveCircleAABB(next, radius, height, boxes, open);
  }
  return pos;
}

export interface RayHit extends Pick<AABB, 'tag' | 'buildingId' | 'dynamicId'> {
  t: number;
  point: Vec3;
  normal: Vec3;
}

const axes = [['x', 'minX', 'maxX'], ['y', 'minY', 'maxY'], ['z', 'minZ', 'maxZ']] as const;

/** Slab intersection. Use a normalized direction for world-space distances.
 * Padding inflates the boxes for a camera near plane or an agent's radius. */
export function raycastAABB(origin: Vec3, dir: Vec3, maxT: number, boxes: readonly AABB[],
                            open: OpenDoors, padding = 0, mode: 'solid' | 'sight' | 'movement' = 'solid',
                            height = 0): RayHit | null {
  let closest: RayHit | null = null;
  const endX = origin.x + maxT * dir.x, endZ = origin.z + maxT * dir.z;
  const x0 = Math.min(origin.x, endX) - padding, x1 = Math.max(origin.x, endX) + padding;
  const z0 = Math.min(origin.z, endZ) - padding, z1 = Math.max(origin.z, endZ) + padding;
  const reach = Math.max(Math.abs(endX - origin.x), Math.abs(endZ - origin.z)) + padding;
  next: for (const b of localSolids(boxes, origin.x, origin.z, reach)) {
    if (b.minX > x1 || b.maxX < x0 || b.minZ > z1 || b.maxZ < z0) continue;
    if (mode === 'movement' && (b.tag === 'prop' || b.maxY <= origin.y || b.minY >= origin.y + height)) continue;
    if (mode === 'sight' && b.tag === 'glass') continue;
    if (b.dynamicId && open.has(b.dynamicId)) continue;
    let near = 0, far = closest?.t ?? maxT;
    let axis: keyof Vec3 = 'x', sign = 0;
    for (const [key, min, max] of axes) {
      if (mode === 'movement' && key === 'y') continue;
      const d = dir[key], p = origin[key], lo = b[min] - padding, hi = b[max] + padding;
      if (Math.abs(d) < 1e-10) {
        if (p < lo || p > hi) continue next;
        continue;
      }
      const enter = ((d > 0 ? lo : hi) - p) / d;
      const exit = ((d > 0 ? hi : lo) - p) / d;
      if (enter >= near) {
        near = enter;
        axis = key;
        sign = d > 0 ? -1 : 1;
      }
      far = Math.min(far, exit);
      if (far < near) continue next;
    }
    const normal = { x: 0, y: 0, z: 0 };
    normal[axis] = sign;
    closest = { t: near, point: offset(origin, dir, near), normal, tag: b.tag,
      buildingId: b.buildingId, dynamicId: b.dynamicId };
  }
  return closest;
}

/** Closest point on the finite sightline, including either endpoint in smoke. */
export function rayIntersectsSmoke(from: Vec3, to: Vec3, clouds: readonly SmokeCloudState[]): boolean {
  const x = to.x - from.x, y = to.y - from.y, z = to.z - from.z;
  const length2 = x*x + y*y + z*z;
  for (const cloud of clouds) {
    if (cloud.remainingSec <= 0) continue;
    const dx = cloud.pos.x - from.x, dy = cloud.pos.y - from.y, dz = cloud.pos.z - from.z;
    const t = length2 ? clamp((dx*x + dy*y + dz*z) / length2, 0, 1) : 0;
    if ((dx - t*x)**2 + (dy - t*y)**2 + (dz - t*z)**2 <= cloud.radius**2) return true;
  }
  return false;
}

/** Physical reach, navigation and projectiles still collide with intact panes. */
export function hasClearPath(from: Vec3, to: Vec3, boxes: readonly AABB[], open: OpenDoors,
                             padding = 0, mode: 'solid' | 'sight' = 'solid'): boolean {
  const delta = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z };
  return !raycastAABB(from, delta, 1, boxes, open, padding, mode);
}

export function hasLineOfSight(from: Vec3, to: Vec3, boxes: readonly AABB[], open: OpenDoors,
                               padding = 0, clouds: readonly SmokeCloudState[] = []): boolean {
  return hasClearPath(from, to, boxes, open, padding, 'sight') && !rayIntersectsSmoke(from, to, clouds);
}

export function inCone(from: Vec3, yaw: number, target: Vec3, range: number, halfAngle: number) {
  const d = distance(from, target);
  return d <= range && (d < 0.01 || Math.abs(wrap(yawTo(from, target) - yaw)) <= halfAngle);
}
