import type { AABB, CameraRigState, GameSnapshot, PlayerState } from '../types/contracts';
import { direction, elevated, forward, offset, raycastAABB, right, type OpenDoors } from './physics';
import { CITY_LAYOUT, HOME_LAYOUT } from '../world/cityLayout';

export const eye = (p: PlayerState) => elevated(p.pos, p.isCrouching ? 1.06 : 1.62);

const ceilings = (layout: typeof CITY_LAYOUT | typeof HOME_LAYOUT): AABB[] => layout.enterableBuildings.map(b => ({
  ...b.bounds, minY: b.height - 0.1, maxY: b.height + 0.3, tag: 'wall', buildingId: b.id
}));

export const homeCeilings = ceilings(HOME_LAYOUT);
export const cityCeilings = ceilings(CITY_LAYOUT);

export function updateCamera(s: GameSnapshot, dt: number, boxes: readonly AABB[], open: OpenDoors,
                             impulse = 0, snap = false): CameraRigState {
  const p = s.player, prev = s.camera;
  const { cameraShake, reduceMotion, fov } = s.settings;
  const shake = cameraShake ? Math.min(0.45, prev.shake * Math.exp(-9 * dt) + impulse) : 0;
  if (s.phase === 'title') {
    const theta = s.elapsedSec * (reduceMotion ? 0.025 : 0.078) + 0.45;
    const home = s.currentMap === 'home';
    const radius = home ? 24 : 146;
    const lookAt = { x: 0, y: home ? 1.5 : 3, z: home ? -3 : -12 };
    return { pos: { x: radius * Math.sin(theta), y: (home ? 10 : 64) + radius * 0.05 * Math.cos(theta),
      z: lookAt.z + radius * Math.cos(theta) }, lookAt, fov, isFirstPerson: false, shake: 0 };
  }
  const car = s.vehicles.find(v => v.id === p.inVehicleId);
  if (p.isFirstPersonAds && !car) {
    const pos = eye(p);
    return { pos, lookAt: offset(pos, forward(p.yaw, p.pitch), 30), fov: fov - 18, isFirstPerson: true, shake };
  }
  const aim = p.isAiming && !car;
  const speed = car ? Math.min(1.5, Math.abs(car.speed) / 30) : 0;
  const boost = car?.boosting ? 1 : 0;
  const focus = car ? elevated(car.pos, 1.45) : eye(p);
  const yaw = car?.yaw ?? p.yaw;
  const dir = forward(yaw, car ? -0.24 : p.pitch);
  const length = car ? 6.8 + 1.9 * speed + boost : aim ? 1.85 : 4.25;
  const shoulder = car ? 0 : aim ? 0.52 : 0.69;
  const target = elevated(offset(offset(focus, dir, -length), right(yaw), shoulder), car ? 0.55 : aim ? 0.13 : 0.68);
  target.y = Math.max(0.3, target.y);
  const smooth = snap || prev.isFirstPerson ? 1 : 1 - Math.exp(-dt * (car ? 9 : 17) * (reduceMotion ? 0.65 : 1));
  // Smooth extension, then constrain the actual interpolated arm every frame.
  // This also covers rapid rotations and walking around an inside corner.
  const pos = {
    x: prev.pos.x + (target.x - prev.pos.x) * smooth,
    y: prev.pos.y + (target.y - prev.pos.y) * smooth,
    z: prev.pos.z + (target.z - prev.pos.z) * smooth
  };
  const ray = direction(focus, pos);
  const arm = Math.hypot(pos.x - focus.x, pos.y - focus.y, pos.z - focus.z);
  const hit = raycastAABB(focus, ray, arm, boxes, open, 0.19);
  const safe = hit ? offset(focus, ray, Math.max(0, hit.t - 0.03)) : pos;
  const targetFov = fov + (car ? (reduceMotion ? 0 : 3 + speed * 7 + boost * 6) : aim ? -14 : 0);
  return { pos: safe, lookAt: offset(safe, dir, 30), fov: prev.fov + (targetFov - prev.fov) * smooth,
    isFirstPerson: false, shake };
}
