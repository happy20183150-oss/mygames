import type { AABB, CarTuningState, GameEvent, InputState, NpcState, Vec3, VehicleState } from '../types/contracts';
import { clamp, distance, elevated, forward, hasClearPath, localSolids, offset, PLAYER_RADIUS,
  resolveCircleAABB, right, vehicleHull, wrap, type OpenDoors } from './physics';

type Controls = Pick<InputState, 'forward' | 'right' | 'handbrake' | 'sprint'>;

const engines = [
  { top: 18.5, boost: 3.5 }, { top: 23.5, boost: 5.5 }, { top: 30, boost: 9 }
];

export function vehicleSpecs(car: Pick<VehicleState, 'kind' | 'tuning'>) {
  if (car.kind === 'motorcycle') return { top: 28, boost: 0, mass: 0.3, hp: 55, damageScale: 1.3 };
  if (car.kind === 'tank') return { top: 11.5, boost: 0, mass: 12, hp: 900, damageScale: 0.15 };
  if (car.kind === 'police') return { top: 25.5, boost: 0, mass: 1.45, hp: 140, damageScale: 1 };
  if (car.kind === 'civilian') return { top: 14, boost: 0, mass: 1, hp: 90, damageScale: 1 };
  const { engineTier, hasChassis } = car.tuning;
  return { ...(car.tuning.isSupercar ? { top: 34, boost: 10 } : engines[engineTier]), mass: hasChassis ? 1.95 : 0.75,
    hp: hasChassis ? 220 : 80, damageScale: hasChassis ? 0.4 : 1 };
}

export function applyTuning(car: VehicleState, tuning: CarTuningState) {
  car.tuning = { ...tuning };
  car.hasTurbo = tuning.engineTier === 2;
  const hp = vehicleSpecs(car).hp;
  if (hp !== car.maxHp) car.hp = car.maxHp = hp;
}

export function setDriver(car: VehicleState, id: string | null, events: GameEvent[]) {
  const isPlayer = id === 'player' || car.occupantDriverId === 'player';
  car.driver = id === null ? 'none' : isPlayer ? 'player' : 'ai';
  car.occupantDriverId = id;
  car.doorOpenProgress = 1;
  events.push({ type: 'vehicle_door', vehicleId: car.id, pos: { ...car.pos }, entering: id !== null, isPlayer });
}

export function makeVehicle(id: string, kind: VehicleState['kind'], spawn: { pos: Vec3; yaw: number }): VehicleState {
  const tuning = { engineTier: 0, hasChassis: false, hasTires: false, isSupercar: false } as const;
  const hp = vehicleSpecs({ kind, tuning }).hp;
  return { id, kind, tuning, ...(kind === 'motorcycle' ? { leanAngle: 0 } : kind === 'tank' ? { turretYaw: spawn.yaw } : {}), occupantDriverId: null, doorOpenProgress: 0, pos: { ...spawn.pos }, yaw: spawn.yaw, speed: 0, steerAngle: 0,
    drifting: false, boosting: false, sirenOn: false, hasTurbo: false, hp, maxHp: hp, driver: 'none' };
}

// Lateral momentum decays as the tires regain grip.
const slip = new WeakMap<VehicleState, number>();

export type GlassImpact = { glassId: string; pos: Vec3; buildingId?: string };

/** Conservative footprints for the two-meter pedestrian routing grid. */
export function vehicleFootprint(car: VehicleState): AABB[] {
  const axis = forward(car.yaw);
  const { discs, halfWidth: hullRadius } = vehicleHull(car.kind);
  return discs.map(shift => {
    const c = offset(car.pos, axis, shift);
    return { minX: c.x - hullRadius, maxX: c.x + hullRadius, minZ: c.z - hullRadius,
      maxZ: c.z + hullRadius, minY: c.y, maxY: c.y + 1.55, tag: 'prop' };
  });
}

/** The exposed arc of each inflated hull disc ends halfway to the next one.
 * Clamp to that seam when a radial push would still be inside its neighbor. */
export function resolveCircleVehicles(pos: Vec3, radius: number, vehicles: readonly VehicleState[],
                                      ignoreVehicleId?: string | null): Vec3 {
  for (let pass = 0; pass < 4; pass++) {
    let changed = false;
    for (const car of vehicles) {
      const { discs, halfWidth } = vehicleHull(car.kind);
      const reach = radius + halfWidth;
      const x = pos.x - car.pos.x, z = pos.z - car.pos.z;
      if (car.id === ignoreVehicleId || x*x + z*z > (reach + discs[2]) ** 2 ||
          pos.y >= car.pos.y + 1.55 || pos.y + 1.8 <= car.pos.y) continue;
      const axis = forward(car.yaw);
      const along = x * axis.x + z * axis.z, side = z * axis.x - x * axis.z;
      const half = discs[2] / 2;
      const center = along < -half ? discs[0] : along > half ? discs[2] : discs[1];
      const d = Math.hypot(along - center, side);
      if (d >= reach - 1e-8) continue;
      const longitudinal = clamp(d ? reach * (along - center) / d : 0,
        center === discs[0] ? -reach : -half, center === discs[2] ? reach : half);
      const lateral = (side < 0 ? -1 : 1) * Math.sqrt(Math.max(0, reach*reach - longitudinal*longitudinal));
      pos = { x: car.pos.x + axis.x * (center + longitudinal) - axis.z * lateral, y: pos.y,
        z: car.pos.z + axis.z * (center + longitudinal) + axis.x * lateral };
      changed = true;
    }
    if (!changed) break;
  }
  return pos;
}

function ramGlass(car: VehicleState, target: Vec3, boxes: readonly AABB[], open: Set<string>,
                  onBreak?: (impact: GlassImpact) => void) {
  if (car.kind === 'civilian' && car.driver !== 'player') return;
  const { discs, halfWidth: hullRadius } = vehicleHull(car.kind);
  const threshold = car.kind === 'police' ? 8 : car.tuning.hasChassis ? 4.5 : 6.5;
  if (Math.abs(car.speed) < threshold) return;
  const axis = forward(car.yaw);
  for (const b of boxes) {
    if (b.tag !== 'glass' || !b.dynamicId || open.has(b.dynamicId) ||
        b.minY >= target.y + 1.55 || b.maxY <= target.y) continue;
    for (const shift of discs) {
      const x = target.x + axis.x * shift, z = target.z + axis.z * shift;
      const hitX = clamp(x, b.minX, b.maxX), hitZ = clamp(z, b.minZ, b.maxZ);
      if ((x - hitX) ** 2 + (z - hitZ) ** 2 >= hullRadius ** 2 - 1e-10) continue;
      open.add(b.dynamicId);
      car.speed *= 0.76;
      if (!car.tuning.hasChassis) car.hp = Math.max(0, car.hp - 4);
      onBreak?.({ glassId: b.dynamicId, pos: { x: hitX, y: target.y + 0.8, z: hitZ }, buildingId: b.buildingId });
      if (Math.abs(car.speed) < threshold) return;
      break;
    }
  }
}

// Three overlapping discs approximate the nose, cabin and tail.
function projectCar(pos: Vec3, car: VehicleState, boxes: readonly AABB[], open: OpenDoors) {
  const axis = forward(car.yaw);
  const { discs, halfWidth: hullRadius } = vehicleHull(car.kind);
  for (let pass = 0; pass < 6; pass++) {
    let hit = false;
    for (const shift of discs) {
      const center = offset(pos, axis, shift);
      const resolved = resolveCircleAABB(center, hullRadius, 1.55, boxes, open);
      if (distance(center, resolved) < 1e-6) continue;
      pos = { x: pos.x + resolved.x - center.x, z: pos.z + resolved.z - center.z, y: pos.y };
      hit = true;
    }
    if (!hit) break;
  }
  return pos;
}

function safeRotation(car: VehicleState, turn: number, boxes: readonly AABB[], open: OpenDoors) {
  if (!turn || !boxes.length) return turn;
  const axis = forward(car.yaw + turn);
  const { discs, halfWidth: hullRadius } = vehicleHull(car.kind);
  for (const shift of [discs[0], discs[2]]) {
    const center = offset(car.pos, axis, shift);
    if (distance(center, resolveCircleAABB(center, hullRadius, 1.55, boxes, open)) > 0.08) return 0;
  }
  return turn;
}

/** Mutates the vehicle. Returns occupant damage for a hard impact. */
export function driveVehicle(car: VehicleState, input: Controls, dt: number, boxes: readonly AABB[],
                             open: Set<string>, onBreak?: (impact: GlassImpact) => void,
                             onMove?: (car: VehicleState) => boolean): number {
  const throttle = clamp(input.forward, -1, 1);
  const speed = Math.abs(car.speed);
  const { top, boost, damageScale } = vehicleSpecs(car);
  const bike = car.kind === 'motorcycle', tank = car.kind === 'tank';
  const tires = car.tuning.hasTires || bike;
  car.boosting = boost > 0 && input.sprint && throttle > 0 && !input.handbrake && car.speed >= 0;
  car.drifting = input.handbrake && speed > 5 && Math.abs(input.right) > 0.1;
  const limit = top + (car.boosting ? boost : 0);
  const braking = throttle * car.speed < 0;
  const accel = braking ? 26 : throttle < 0 ? 9 : bike ? 21 : tank ? 6 : 13 + (car.boosting ? 13 : 0);
  car.speed += throttle * accel * dt;
  const drag = input.handbrake ? 20 : !throttle ? 5 : 0.8;
  car.speed = Math.sign(car.speed) * Math.max(0, Math.abs(car.speed) - drag * dt);
  car.speed = clamp(car.speed, -10, Math.max(limit, speed - dt * 10));
  const steer = clamp(input.right, -1, 1);
  car.steerAngle += (steer * (bike ? 0.87 : tank ? 0.31 : 0.56) - car.steerAngle) * (1 - Math.exp(-(tires ? 15 : 10) * dt));
  const turn = -car.steerAngle * clamp(car.speed / 4, -1, 1) * (tires ? 1.23 : 1) * (car.drifting ? 7.5 : 4.5) / (1 + speed * 0.035);
  const lateral = slip.get(car) ?? 0;
  slip.set(car, lateral * Math.exp(-(tires ? 6 : 4) * dt));
  const travel = (Math.abs(car.speed) + Math.abs(lateral)) * dt;
  const steps = Math.max(1, Math.ceil(travel / 0.22));
  boxes = localSolids(boxes, car.pos.x, car.pos.z, travel + vehicleHull(car.kind).halfLength + 0.5);
  let damage = 0;
  for (let i = 0; i < steps; i++) {
    const previous = car.pos, previousYaw = car.yaw;
    car.yaw = wrap(car.yaw + safeRotation(car, turn * dt / steps, boxes, open));
    const axis = forward(car.yaw - (car.drifting ? turn * (tires ? 0.065 : 0.16) : 0));
    const target = offset(offset(car.pos, axis, car.speed * dt / steps), right(car.yaw), lateral * dt / steps);
    ramGlass(car, target, boxes, open, onBreak);
    const projected = projectCar(target, car, boxes, open);
    car.pos = projected;
    // A pedestrian pinned against a wall leaves no room for the chassis.
    if (onMove && !onMove(car)) {
      car.pos = previous;
      car.yaw = previousYaw;
      car.speed = 0;
      slip.delete(car);
      break;
    }
    const correction = distance(projected, target);
    if (correction < 1e-5) continue;
    const inward = -(axis.x * (projected.x - target.x) + axis.z * (projected.z - target.z)) / correction;
    const impact = inward * car.speed;
    if (impact <= 0) continue;
    if (impact > 9) {
      damage = Math.max(damage, Math.round((impact - 8) * 0.85));
    }
    car.speed *= 1 - 1.16 * inward * inward;
  }
  if (bike) car.leanAngle = clamp(-car.steerAngle * Math.min(Math.abs(car.speed) / 12, 1) * 0.55, -0.52, 0.52);
  damage = Math.round(damage * damageScale);
  car.hp = Math.max(0, car.hp - damage * 2);
  return damage;
}

export function findSafeExitPosition(car: VehicleState, boxes: readonly AABB[], open: OpenDoors,
                                     vehicles: readonly VehicleState[] = []): Vec3 | null {
  const side = right(car.yaw), front = forward(car.yaw);
  for (const [lateral, longitudinal] of [[-1.9, 0], [1.9, 0], [0, -3], [0, 3],
    [-1.8, -1.6], [1.8, -1.6], [-1.8, 1.6], [1.8, 1.6]]) {
    const candidate = offset(offset(car.pos, side, lateral), front, longitudinal);
    if (distance(candidate, resolveCircleAABB(candidate, PLAYER_RADIUS + 0.1, 1.85, boxes, open)) > 1e-6) continue;
    if (resolveCircleVehicles(candidate, PLAYER_RADIUS + 0.1, vehicles, car.id) !== candidate) continue;
    if (hasClearPath(elevated(car.pos, 0.6), elevated(candidate, 0.6), boxes, open, PLAYER_RADIUS)) return candidate;
  }
  return null;
}

// Resolve only the deepest contact of each pair, so overlapping hull discs
// never count the same impact twice. Return damage to the player at the wheel.
export function resolveVehicleCollisions(cars: readonly VehicleState[], boxes: readonly AABB[] = [],
                                         open: OpenDoors = new Set()): number {
  let playerDamage = 0;
  const push = (car: VehicleState, normal: Vec3, amount: number) => {
    const start = car.pos;
    const steps = Math.max(1, Math.ceil(Math.abs(amount) / 0.22));
    for (let step = 0; step < steps; step++) {
      car.pos = projectCar(offset(car.pos, normal, amount / steps), car, boxes, open);
    }
    return Math.abs(amount - (car.pos.x - start.x) * normal.x - (car.pos.z - start.z) * normal.z);
  };
  for (let pass = 0; pass < 3; pass++) {
    for (const car of cars) car.pos = projectCar(car.pos, car, boxes, open);
    for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i], b = cars[j];
      const ha = vehicleHull(a.kind), hb = vehicleHull(b.kind);
      if (distance(a.pos, b.pos) > ha.halfLength + hb.halfLength) continue;
      const gap = ha.halfWidth + hb.halfWidth;
      const fa = forward(a.yaw), fb = forward(b.yaw);
      let depth = 0, nx = 0, nz = 0, armA = 0, armB = 0;
      for (const u of ha.discs) for (const v of hb.discs) {
        const dx = b.pos.x + fb.x*v - a.pos.x - fa.x*u;
        const dz = b.pos.z + fb.z*v - a.pos.z - fa.z*u;
        const d = Math.hypot(dx, dz);
        if (gap - d <= depth) continue;
        depth = gap - d;
        nx = d > 1e-6 ? dx/d : fa.x;
        nz = d > 1e-6 ? dz/d : fa.z;
        armA = u;
        armB = v;
      }
      if (depth < 1e-8) continue;
      const sa = vehicleSpecs(a), sb = vehicleSpecs(b);
      const normal = { x: nx, y: 0, z: nz };
      const shareA = -sb.mass / (sa.mass + sb.mass), shareB = 1 + shareA;
      const blockedA = push(a, normal, depth * shareA), blockedB = push(b, normal, depth * shareB);
      if (blockedA > 1e-8 && blockedB <= 0.02) push(b, normal, blockedA);
      if (blockedB > 1e-8 && blockedA <= 0.02) push(a, normal, -blockedB);
      const normalSpeed = (car: VehicleState, f: Vec3) =>
        car.speed * (f.x*nx + f.z*nz) + (slip.get(car) ?? 0) * (f.x*nz - f.z*nx);
      const closing = Math.max(0, normalSpeed(a, fa) - normalSpeed(b, fb));
      const resolve = (car: VehicleState, f: Vec3, arm: number, share: number, scale: number) => {
        if (!closing || pass > 0) return;
        const impulse = 1.1 * closing * share;
        const side = impulse * (f.x*nz - f.z*nx);
        const along = car.speed + impulse * (f.x*nx + f.z*nz);
        const across = (slip.get(car) ?? 0) + side;
        const yawImpulse = safeRotation(car, -clamp(arm * side * 0.018, -0.45, 0.45), boxes, open);
        car.yaw = wrap(car.yaw + yawImpulse);
        // Reproject into the rotated chassis frame without rotating momentum.
        car.speed = along * Math.cos(yawImpulse) - across * Math.sin(yawImpulse);
        slip.set(car, across * Math.cos(yawImpulse) + along * Math.sin(yawImpulse));
        const damage = Math.round(Math.max(0, closing - 3) * Math.abs(share) * 3 * scale);
        car.hp = Math.max(0, car.hp - damage);
        if (car.driver === 'player') playerDamage += Math.round(damage * 0.3);
      };
      resolve(a, fa, armA, shareA, sa.damageScale);
      resolve(b, fb, armB, shareB, sb.damageScale);
    }
  }
  return playerDamage;
}


// Limit speed by the clear distance in the current lane. Cars on the opposite
// side of the street and vehicles behind the driver are outside this corridor.
export function trafficSpeed(car: VehicleState, vehicles: VehicleState[], pedestrian: Vec3 | null, desired: number,
                             walkers: readonly NpcState[] = []) {
  const axis = forward(car.yaw);
  const yieldTo = (pos: Vec3, gap: number) => {
    const dx = pos.x - car.pos.x, dz = pos.z - car.pos.z;
    const ahead = dx * axis.x + dz * axis.z;
    if (ahead <= 0 || ahead > 20 || Math.abs(dx * axis.z - dz * axis.x) > 2.1) return;
    desired = Math.min(desired, Math.max(0, (ahead - gap) * 1.35));
  };
  for (const other of vehicles) if (car !== other) yieldTo(other.pos, 5);
  if (pedestrian) yieldTo(pedestrian, 3.5);
  for (const n of walkers) {
    if (!n.alive || n.seatedInVehicleId || Math.abs(n.pos.x - car.pos.x) > 26 || Math.abs(n.pos.z - car.pos.z) > 26) continue;
    const dx = n.pos.x - car.pos.x, dz = n.pos.z - car.pos.z;
    // A walker beside the cabin is already outside the braking corridor.
    if (dx * axis.x + dz * axis.z < 2.6 && Math.abs(dx * axis.z - dz * axis.x) > 1.45) continue;
    yieldTo(n.pos, 3.5);
    // Start braking before a walker steps off the curb into this lane.
    if (n.moveSpeedRatio > 0) yieldTo(offset(n.pos, forward(n.yaw), 7 * n.moveSpeedRatio), 3.5);
  }
  return desired;
}
