import { CASINO_STATIONS } from '../types/contracts';
import type { AABB, CameraRigState, GameSnapshot, PlayerState, Vec3 } from '../types/contracts';
import { direction, elevated, forward, offset, raycastAABB, right, type OpenDoors } from './physics';
import { CASINO_LAYOUT, CITY_LAYOUT, HOME_LAYOUT } from '../world/cityLayout';

export const eye = (p: PlayerState) => elevated(p.pos, p.isCrouching ? 1.06 : 1.62);

const ceilings = (layout: typeof CASINO_LAYOUT | typeof CITY_LAYOUT | typeof HOME_LAYOUT): AABB[] => layout.enterableBuildings.map(b => ({
  ...b.bounds, minY: b.height - 0.1, maxY: b.height + 0.3, tag: 'wall', buildingId: b.id
}));

export const homeCeilings = ceilings(HOME_LAYOUT);
export const casinoCeilings = ceilings(CASINO_LAYOUT);
export const cityCeilings = ceilings(CITY_LAYOUT);

function casinoView(s: GameSnapshot) {
  const c = s.casino, m = c.jugglerMachines.find(j => j.id === c.activeJugglerId);
  if (m) return {
    pos: { x: m.pos.x + 2.05, y: 1.56, z: m.pos.z - 0.56 },
    lookAt: { x: m.pos.x + 0.05, y: 1.52, z: m.pos.z + 0.02 }, fov: 54
  };
  const { playerPos, playerYaw, focus } = CASINO_STATIONS[c.activeGame];
  const slots = c.activeGame === 'slots', wheel = c.activeGame === 'roulette';
  const behind = offset(playerPos, forward(playerYaw), slots ? -0.95 : -1.35);
  return { pos: elevated(offset(behind, right(playerYaw), slots ? 0.9 : 1.15), slots ? 2.08 : wheel ? 2.85 : 2.55),
    lookAt: focus, fov: slots ? 54 : wheel ? 56 : 50 };
}

function ease(from: Vec3, to: Vec3, t: number): Vec3 {
  return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t, z: from.z + (to.z - from.z) * t };
}

// Clip the interpolated arm from the player's eye, even if the table focus is inside a solid prop.
function clipArm(focus: Vec3, pos: Vec3, boxes: readonly AABB[], open: OpenDoors) {
  const ray = direction(focus, pos);
  const arm = Math.hypot(pos.x - focus.x, pos.y - focus.y, pos.z - focus.z);
  const hit = raycastAABB(focus, ray, arm, boxes, open, 0.28);
  const safe = hit ? offset(focus, ray, Math.max(0, hit.t - 0.05)) : pos;
  return { ...safe, y: Math.max(0.25, safe.y) };
}

export function updateCamera(s: GameSnapshot, dt: number, boxes: readonly AABB[], open: OpenDoors,
                             impulse = 0, snap = false): CameraRigState {
  const p = s.player, prev = s.camera;
  const { cameraShake, reduceMotion, fov } = s.settings;
  const shake = cameraShake ? Math.min(0.45, prev.shake * Math.exp(-9 * dt) + impulse) : 0;
  if (s.phase === 'title') {
    const theta = s.elapsedSec * (reduceMotion ? 0.025 : 0.078) + 0.45;
    if (s.currentMap === 'casino') {
      return { pos: { x: 11 * Math.sin(theta), y: 4.8, z: 10 * Math.cos(theta) },
        lookAt: { x: 0, y: 1, z: -2 }, fov, isFirstPerson: false, shake: 0 };
    }
    const home = s.currentMap === 'home';
    const radius = home ? 24 : 146;
    const lookAt = { x: 0, y: home ? 1.5 : 3, z: home ? -3 : -12 };
    return { pos: { x: radius * Math.sin(theta), y: (home ? 10 : 64) + radius * 0.05 * Math.cos(theta),
      z: lookAt.z + radius * Math.cos(theta) }, lookAt, fov, isFirstPerson: false, shake: 0 };
  }
  if (s.phase === 'casino' && s.currentMap === 'casino') {
    const view = casinoView(s);
    if (s.casino.activeJugglerId) return { ...view, isFirstPerson: false, shake: 0 };
    const t = snap ? 1 : 1 - Math.exp(-dt * (reduceMotion ? 8 : 12));
    return {
      pos: clipArm(eye(p), ease(prev.pos, view.pos, t), boxes, open),
      lookAt: ease(prev.lookAt, view.lookAt, t),
      fov: prev.fov + (Math.min(fov, view.fov) - prev.fov) * t,
      isFirstPerson: false, shake: 0
    };
  }
  if (s.phase === 'girls_bar' && s.currentMap === 'city') {
    const targetX = s.girlsBar.activeGirlId === 'reina'
      ? -97.5
      : s.girlsBar.activeGirlId === 'karen'
        ? -88.5
        : -93.0;
    const view = {
      pos: { x: targetX, y: 1.52, z: 85.4 },
      lookAt: { x: targetX, y: 1.40, z: 90.2 },
      fov: 48
    };
    const t = snap ? 1 : 1 - Math.exp(-dt * (reduceMotion ? 8 : 12));
    return {
      pos: ease(prev.pos, view.pos, t),
      lookAt: ease(prev.lookAt, view.lookAt, t),
      fov: prev.fov + (Math.min(fov, view.fov) - prev.fov) * t,
      isFirstPerson: false,
      shake: 0
    };
  }
  const car = s.vehicles.find(v => v.id === p.inVehicleId);
  if (p.isFirstPersonAds && !car && (p.equippedWeapon === 'smg' || p.equippedWeapon === 'rifle')) {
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
  const safe = clipArm(focus, ease(prev.pos, target, smooth), boxes, open);
  const targetFov = fov + (car ? (reduceMotion ? 0 : 3 + speed * 7 + boost * 6) : aim ? -14 : 0);
  return { pos: safe, lookAt: offset(safe, dir, 30), fov: prev.fov + (targetFov - prev.fov) * smooth,
    isFirstPerson: false, shake };
}
