import type { RaidRuntime } from './heistSystems';
import type { AABB, GameEvent, GameSnapshot, NpcSpawnSpec, NpcState, PlayerState, Vec2, Vec3, VehicleState, WaypointNode } from '../types/contracts';
import { HOME_LAYOUT, CITY_LAYOUT, getBuildingAt } from '../world/cityLayout';
import { clamp, direction, distance, elevated, forward, offset, hasClearPath, hasLineOfSight, inCone,
  moveCircleSubstepped, NPC_RADIUS, PLAYER_RADIUS, rayIntersectsSmoke, resolveCircleAABB, separateCircle, wrap, yawTo, type OpenDoors } from '../engine/physics';
import { driveVehicle, trafficSpeed, findSafeExitPosition, makeVehicle, resolveCircleVehicles, resolveVehicleCollisions, setDriver, vehicleFootprint, type GlassImpact } from '../engine/vehiclePhysics';
import { eye } from '../engine/cameraRig';

const roads = CITY_LAYOUT.roadWaypoints;
const roadById = new Map(roads.map(w => [w.id, w]));
const closestRoad = (pos: Vec2) => roads.reduce((a, b) => distance(a, pos) <= distance(b, pos) ? a : b);
const sidewalks = new Map(CITY_LAYOUT.sidewalkWaypoints.map(w => [w.id, w]));
const randomPick = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)];

export function damagePlayer(p: PlayerState, amount: number, source: 'bullet' | 'tackle' | 'crash', events: GameEvent[]) {
  const absorbed = Math.min(p.armor, amount);
  p.armor -= absorbed;
  p.hp = Math.max(0, p.hp - amount + absorbed);
  events.push({ type: 'player_damaged', amount, source });
}

export function makeNpc(spec: NpcSpawnSpec, index: number): NpcState {
  const { id, pos, yaw, role, assignedVehicleId, buildingId } = spec;
  const maxHp = role === 'police' ? 50 : 100;
  return { id, role, buildingId, pos: { ...pos }, yaw, hp: maxHp, maxHp, moveSpeedRatio: 0,
    animState: assignedVehicleId ? 'seated' : 'idle', alerted: false, alarmProgress: 0, alive: true,
    variant: index % 6, suppressedRemaining: 0, tied: false, subdued: false,
    assignedVehicleId, seatedInVehicleId: assignedVehicleId ?? null };
}

const bounds = CITY_LAYOUT.worldBounds;
const cellSize = 2;
const width = (bounds.maxX - bounds.minX) / cellSize + 1;
const height = (bounds.maxZ - bounds.minZ) / cellSize;
const size = width * height;
const originZ = bounds.minZ + 1;
const steps = [1, -1, width, -width];


// Rasterize blocked edges as well as cells so that a wall between two grid
// points cannot be crossed. A padded outer row prevents wrapping at the coast.
class FootNavigation {
  private edges = new Uint8Array(size);
  private next = new Int32Array(size);
  private queue = new Int32Array(size);
  private goal = -1;
  private doorCount = -1;
  private head = 0;
  private tail = 0;
  private budget = 0;
  private paths = new Map<string, { goal: number; path: number[] }>();

  constructor(boxes: readonly AABB[], open: OpenDoors) {
    this.rasterize(boxes, open);
  }

  private parked = '';
  private obstacles: AABB[] = [];

  beginFrame(vehicles: VehicleState[], boxes: readonly AABB[], open: OpenDoors) {
    const parked = vehicles.filter(v => v.driver === 'none' && Math.abs(v.speed) < 0.1);
    const key = parked.map(v => [v.id, Math.round(v.pos.x), Math.round(v.pos.z), Math.round(v.yaw * 4)].join()).join('|');
    if (key !== this.parked || this.doorCount !== open.size) {
      this.parked = key;
      this.obstacles = parked.flatMap(vehicleFootprint);
      this.rasterize([...boxes, ...this.obstacles], open);
    }
    // Ramp up the first search while the grid and movement code are cold.
    this.budget = this.goal < 0 ? 256 : Math.min(1600, this.head + 256);
  }

  private point(i: number) {
    return { x: i % width * cellSize + bounds.minX, z: Math.floor(i / width) * cellSize + originZ, y: 0.5 };
  }

  private rasterize(boxes: readonly AABB[], open: OpenDoors) {
    this.doorCount = open.size;
    this.goal = -1;
    this.paths.clear();
    this.edges.fill(0);
    for (let x = 0; x < width; x++) {
      this.edges[x] |= 8;
      this.edges[size - width + x] |= 4;
    }
    for (const b of boxes) {
      if (b.minY > 1.8 || (b.dynamicId && open.has(b.dynamicId))) continue;
      const left = (b.minX - 0.36 - bounds.minX) / cellSize, right = (b.maxX + 0.36 - bounds.minX) / cellSize;
      const top = (b.minZ - 0.36 - originZ) / cellSize, bottom = (b.maxZ + 0.36 - originZ) / cellSize;
      for (let z = Math.max(0, Math.floor(top)); z <= Math.min(height - 1, Math.ceil(bottom)); z++) {
        for (let x = Math.max(0, Math.floor(left)); x <= Math.min(width - 1, Math.ceil(right)); x++) {
          const i = x + z * width;
          if (z >= top && z <= bottom) {
            if (x <= right) this.edges[i] |= 1;
            if (x >= left) this.edges[i] |= 2;
          }
          if (x >= left && x <= right) {
            if (z <= bottom) this.edges[i] |= 4;
            if (z >= top) this.edges[i] |= 8;
          }
        }
      }
    }
  }

  private index(p: Vec3, boxes: readonly AABB[], open: OpenDoors, parking = false) {
    const i = Math.round((p.z - originZ) / cellSize) * width + Math.round((p.x - bounds.minX) / cellSize);
    for (const d of [0, 1, -1, width, -width, width+1, width-1, 1-width, -width-1]) {
      const cell = i + d;
      if (cell >= 0 && cell < size && this.edges[cell] !== 15 &&
          hasClearPath(elevated(p, 0.5), this.point(cell), boxes, open, 0.33)) return cell;
    }
    // Several parked cruisers can occupy every adjacent grid point. Route
    // returning officers to the nearest accessible edge of the group.
    if (parking) {
      let best = -1, nearest = Infinity;
      for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) {
        const cell = i + dz * width + dx;
        if (cell < 0 || cell >= size || this.edges[cell] === 15) continue;
        const point = this.point(cell), d = distance(p, point);
        if (d >= nearest || !hasClearPath(elevated(p, 0.5), point, boxes, open, 0.33)) continue;
        nearest = d;
        best = cell;
      }
      return best;
    }
    return -1;
  }

  target(n: NpcState, to: Vec3, boxes: readonly AABB[], open: OpenDoors): Vec2 {
    const from = elevated(n.pos, 0.5);
    // An officer returning to a parked car must still be able to target its center.
    const clear = (point: Vec3) => hasClearPath(from, point, boxes, open, 0.33) &&
      (n.assignedVehicleId && !n.alerted || hasClearPath(from, point, this.obstacles, open, 0.33));
    if (clear(elevated(to, 0.5))) {
      this.paths.delete(n.id);
      return to;
    }

    // Returning drivers have different goals. Give each a bounded search so
    // that one inaccessible parking spot cannot starve all the others.
    const returning = !!n.assignedVehicleId && !n.alerted;
    const goal = this.index(to, boxes, open, returning);
    let budget = returning ? 1800 : this.budget;
    let route = this.paths.get(n.id);
    if (goal < 0) return to;
    if (!route || route.goal !== goal) {
      const start = this.index(n.pos, boxes, open);
      if (start < 0) return to;
      if (goal !== this.goal && budget > 0) {
        this.goal = goal;
        this.next.fill(-1);
        this.next[goal] = this.queue[0] = goal;
        this.head = 0;
        this.tail = 1;
      }
      // Share the reverse search across pursuers. Bound work on a frame
      // where several patrols request new routes at the same time.
      while (this.head < this.tail && this.next[start] < 0 && budget > 0) {
        budget--;
        const cell = this.queue[this.head++];
        const mask = this.edges[cell];
        for (let k = 0; k < 4; k++) {
          const other = cell + steps[k];
          if ((mask & (1 << k)) || this.next[other] !== -1) continue;
          this.next[other] = cell;
          this.queue[this.tail++] = other;
        }
      }
      if (!returning) this.budget = budget;
      if (this.goal === goal && this.next[start] >= 0) {
        const path = [start];
        while (path[path.length - 1] !== goal) path.push(this.next[path[path.length - 1]]);
        route = { goal, path };
        this.paths.set(n.id, route);
      }
    }
    if (!route) return to;
    const path = route.path;
    for (let i = Math.min(path.length - 1, 5); i >= 0; i--) {
      const point = this.point(path[i]);
      if (!clear(point)) continue;
      if (i) path.splice(0, i);
      return point;
    }
    this.paths.delete(n.id);
    return to;
  }
}

function separatePedestrians(s: GameSnapshot, boxes: readonly AABB[], open: OpenDoors) {
  const actors = s.npcs.filter(n => n.alive && !n.seatedInVehicleId);
  const p = s.player;
  const place = (n: NpcState, target: Vec3) => {
    if (!p.inVehicleId && s.phase !== 'casino') target = separateCircle(target, p.pos, PLAYER_RADIUS + NPC_RADIUS);
    target = resolveCircleVehicles(target, NPC_RADIUS, s.vehicles);
    if (target !== n.pos) n.pos = moveCircleSubstepped(n.pos, target, NPC_RADIUS, 1.8, boxes, open, 0.18);
  };
  for (const n of actors) {
    n.pos = resolveCircleAABB(n.pos, NPC_RADIUS, 1.8, boxes, open);
    place(n, n.pos);
  }
  for (let pass = 0; pass < 4; pass++) {
    let contact = false;
    for (let i = 0; i < actors.length; i++) for (let j = i + 1; j < actors.length; j++) {
      const a = actors[i], b = actors[j];
      const target = separateCircle(a.pos, b.pos, 0.66, 0.5);
      if (target === a.pos) continue;
      contact = true;
      place(a, target);
      place(b, separateCircle(b.pos, a.pos, 0.66));
      place(a, separateCircle(a.pos, b.pos, 0.66));
    }
    if (!contact) break;
  }
}

interface RouteState { target: WaypointNode; previous: string; speed: number }

export class PoliceAI {
  private patrol = new Map<string, RouteState & { pause: number }>();
  private cars = new Map<string, RouteState>();
  private nextShot = new Map<string, number>();
  private navigation: FootNavigation;
  private boxedTime = 0;
  private lastKnown: Vec3;
  private immunity = 0;
  private arrestGrace = 0;
  private reinforceCooldown = 0;
  private nextCarSeq = 3;
  private footGrabTime = 0;
  private shotCounts = new Map<string, number>();
  private nextPedestrianHit = 0;
  private nextRam = new WeakMap<NpcState, number>();

  /** Called on each chassis substep, before a fast bumper can pass an actor. */
  onVehicleMove = (car: VehicleState) => {
    if (!this.pushPedestrians(car)) return false;
    // Catch bumper contacts before the deepest pair can switch from the nose
    // to the cabin during a boost or a head-on approach.
    for (const other of this.s.vehicles) {
      if (other === car || distance(car.pos, other.pos) >= 4.46) continue;
      const crash = resolveVehicleCollisions([car, other], this.boxes, this.open);
      if (crash) damagePlayer(this.s.player, crash, 'crash', this.events);
    }
    return true;
  };

  private pushPedestrians(car: VehicleState) {
    const { player: p, npcs, elapsedSec, stats } = this.s;
    const speed = Math.abs(car.speed);
    const hull = [car];
    let clear = true;
    const push = (actor: PlayerState | NpcState, radius: number, height: number) => {
      const target = resolveCircleVehicles(actor.pos, radius, hull);
      if (target === actor.pos) return false;
      actor.pos = moveCircleSubstepped(actor.pos, target, radius, height, this.boxes, this.open);
      if (resolveCircleVehicles(actor.pos, radius, hull) !== actor.pos) clear = false;
      return true;
    };
    if (!p.inVehicleId && push(p, PLAYER_RADIUS, p.isCrouching ? 1.25 : 1.8) &&
        speed >= 7 && elapsedSec + 1e-8 >= this.nextPedestrianHit) {
      damagePlayer(p, Math.min(28, Math.round((speed - 6) * 2.5)), 'crash', this.events);
      this.nextPedestrianHit = elapsedSec + 0.45;
    }
    for (const n of npcs) {
      if (!n.alive || n.seatedInVehicleId || !push(n, NPC_RADIUS, 1.8)) continue;
      if (car.driver !== 'player' || speed < 6.5 || (n.role !== 'police' && n.role !== 'raider') ||
          elapsedSec + 1e-8 < (this.nextRam.get(n) ?? 0)) continue;
      this.nextRam.set(n, elapsedSec + 0.45);
      n.hp = Math.max(0, n.hp - Math.round(speed * 7));
      n.alive = n.hp > 0;
      n.moveSpeedRatio = 0;
      if (!n.alive) {
        n.animState = 'down';
        if (n.role === 'police') stats.copsDowned++;
      }
      if (n.role === 'police') this.alert(2, 28);
    }
    return clear;
  }

  constructor(private s: GameSnapshot, private boxes: readonly AABB[], private open: Set<string>,
              private events: GameEvent[], private onBreak: (impact: GlassImpact) => void) {
    this.navigation = new FootNavigation(boxes, open);
    this.lastKnown = { ...s.player.pos };
    for (const v of s.vehicles) {
      if (v.kind === 'police') {
        const match = /(\d+)$/.exec(v.id);
        if (match) this.nextCarSeq = Math.max(this.nextCarSeq, Number(match[1]) + 1);
      }
      const civilian = v.kind === 'civilian';
      const spawn = (civilian ? CITY_LAYOUT.initialCivilianCars : CITY_LAYOUT.initialPatrolCruisers).find(c => c.id === v.id);
      if (spawn && distance(spawn.pos, v.pos) < 4) {
        const target = roadById.get(spawn.startWaypoint)!;
        const previous = target.neighbors.map(id => roadById.get(id)!)
          .find(w => Math.abs(wrap(yawTo(w, target) - spawn.yaw)) < 0.1) ?? closestRoad(v.pos);
        this.cars.set(v.id, { target, previous: previous.id, speed: civilian ? 8 + Math.random() * 5 : 9 });
      }
    }
  }

  private setWanted(level: PlayerState['wantedLevel']) {
    const p = this.s.player;
    const previous = p.wantedLevel;
    if (level !== previous) this.events.push({ type: 'wanted_changed', previous, level });
    p.wantedLevel = level;
    p.heatCooldownMax = level ? 4.5 + level * 1.2 : 0;
    p.heatCooldown = p.heatCooldownMax;
    if (!level) {
      p.heat = 0;
      p.hasLineOfSight = false;
      for (const v of this.s.vehicles) v.sirenOn = false;
    }
  }

  alert(minimum: number, heat: number) {
    if (this.s.currentMap !== 'city' || this.immunity > 0) return;
    const p = this.s.player;
    p.isCriminal = true;
    p.heat = clamp(Math.max(p.heat + heat, minimum * 25), 0, 100);
    this.setWanted(Math.max(p.wantedLevel, Math.floor(p.heat / 25)) as PlayerState['wantedLevel']);
    this.lastKnown = { ...p.pos };
  }

  noise(pos: Vec3, range: number, heat: number, requireLos = false) {
    if (this.s.npcs.some(n => n.alive && n.role === 'police' && distance(n.pos, pos) < range &&
        (!requireLos || hasLineOfSight(elevated(pos, 1.4), elevated(n.pos, 1.5), this.boxes, this.open, 0, this.s.smokeClouds)))) {
      this.alert(1, heat);
    }
  }

  release(seconds: number, fighting = false) {
    this.boxedTime = 0;
    this.footGrabTime = 0;
    this.arrestGrace = seconds;
    if (fighting) {
      for (const n of this.s.npcs) if (n.alive && n.role === 'police') {
        this.nextShot.set(n.id, Math.max(this.nextShot.get(n.id) ?? 0, this.s.elapsedSec + 2.5));
      }
    } else {
      this.setWanted(0);
      this.immunity = seconds;
      for (const n of this.s.npcs) if (n.role === 'police') n.alerted = false;
    }
  }

  private reinforce() {
    const { vehicles, npcs, player } = this.s;
    if (player.wantedLevel < 1) return;
    const desired = Math.min(3, Math.max(1, player.wantedLevel - 1));
    const spawnCruiser = () => {
      const spawn = CITY_LAYOUT.policePrecinctSpawns.find(pt => vehicles.every(v => distance(v.pos, pt.pos) > 5));
      if (!spawn) return false;
      const seq = this.nextCarSeq++;
      const id = 'police_car_' + seq;
      const car = makeVehicle(id, 'police', spawn);
      const officer = makeNpc({ ...spawn, id: 'cop_driver_' + seq, assignedVehicleId: id, role: 'police' }, seq);
      car.driver = 'ai';
      car.occupantDriverId = officer.id;
      vehicles.push(car);
      npcs.push(officer);
      return true;
    };

    // Immediate escalation when Wanted rises above the current active cruiser count.
    let totalCars = vehicles.filter(v => v.kind === 'police').length;
    while (totalCars < desired) {
      if (!spawnCruiser()) break;
      totalCars++;
    }

    // Replace killed cruiser officers periodically so the player cannot wipe out the force.
    const liveCruiserCops = npcs.filter(n => n.alive && n.role === 'police' && n.assignedVehicleId).length;
    if (liveCruiserCops < desired && this.reinforceCooldown <= 0) {
      if (totalCars >= 3) {
        const orphaned = vehicles
          .filter(v => v.kind === 'police' && !v.occupantDriverId &&
            !npcs.some(n => n.alive && n.assignedVehicleId === v.id))
          .sort((a, b) => distance(b.pos, player.pos) - distance(a.pos, player.pos))[0];
        if (!orphaned) return;
        vehicles.splice(vehicles.indexOf(orphaned), 1);
        this.cars.delete(orphaned.id);
      }
      if (spawnCruiser()) this.reinforceCooldown = 18;
    }
  }

  private walk(n: NpcState, target: Vec2, speed: number, dt: number) {
    const d = distance(n.pos, target);
    const step = Math.min(speed * dt, d);
    if (step <= 0) return;
    n.yaw = yawTo(n.pos, target);
    let dx = (target.x - n.pos.x) / d, dz = (target.z - n.pos.z) / d;
    // Pass on the right instead of deadlocking on a shared sidewalk centerline.
    if (!n.alerted && !n.assignedVehicleId && d > 0.6) for (const other of this.s.npcs) {
      if (n === other || !other.alive || other.seatedInVehicleId) continue;
      const x = other.pos.x - n.pos.x, z = other.pos.z - n.pos.z;
      const ahead = dx*x + dz*z, side = dx*z - dz*x;
      if (ahead <= 0 || ahead > 1.55 || Math.abs(side) >= 0.7) continue;
      const avoid = side > 0.05 ? -0.85 : 0.85;
      const scale = Math.hypot(1, avoid);
      [dx, dz] = [(dx - dz*avoid) / scale, (dz + dx*avoid) / scale];
      break;
    }
    const pos = { x: n.pos.x + dx * step, y: 0, z: n.pos.z + dz * step };
    n.pos = moveCircleSubstepped(n.pos, pos, NPC_RADIUS, 1.8, this.boxes, this.open, 0.18);
    n.animState = speed > 3 ? 'run' : 'walk';
    n.moveSpeedRatio = speed / 5.5;
  }

  private patrolFoot(n: NpcState, dt: number) {
    let route = this.patrol.get(n.id);
    if (!route) {
      const target = CITY_LAYOUT.sidewalkWaypoints.reduce((a, b) => distance(a, n.pos) < distance(b, n.pos) ? a : b);
      route = { target, previous: '', speed: (n.role === 'police' ? 1.1 : 1.05) + Math.random() * 0.45, pause: 0 };
      this.patrol.set(n.id, route);
    }
    if (distance(n.pos, route.target) < 0.4) {
      const current = route.target;
      if (route.previous && Math.random() < 0.45) route.pause = 1 + Math.random() * 2.5;
      const choices = current.neighbors.filter(id => id !== route.previous);
      const clear = choices.filter(id => hasClearPath({ ...current, y: 0.5 }, { ...sidewalks.get(id)!, y: 0.5 },
        this.boxes, this.open, NPC_RADIUS));
      route.previous = current.id;
      route.target = sidewalks.get(randomPick(clear.length ? clear : choices))!;
    }
    if (route.pause > 0) {
      route.pause -= dt;
      n.animState = 'idle';
      n.moveSpeedRatio = 0;
      return;
    }
    const target = route.previous ? route.target :
      this.navigation.target(n, { ...route.target, y: 0 }, this.boxes, this.open);
    this.walk(n, target, route.speed, dt);
  }

  private pursueFoot(n: NpcState, dt: number, sees: boolean) {
    const { player: p, elapsedSec } = this.s;
    const d = distance(n.pos, p.pos);
    this.patrol.delete(n.id);
    n.alerted = true;
    n.moveSpeedRatio = 0;
    n.animState = 'idle';
    if (sees && d < 20 && elapsedSec >= (this.nextShot.get(n.id) ?? 0)) {
      n.yaw = yawTo(n.pos, p.pos);
      this.nextShot.set(n.id, elapsedSec + 1.75 - 0.15 * p.wantedLevel);
      if (d < 1.9 && !p.inVehicleId) {
        damagePlayer(p, 8, 'tackle', this.events);
      } else {
        n.animState = 'aim_shoot';
        const pos = elevated(n.pos, 1.5), endPos = eye(p);
        const count = (this.shotCounts.get(n.id) ?? 0) + 1;
        this.shotCounts.set(n.id, count);
        const hits = p.inVehicleId ? count % 4 === 1 : d > 10 ? count % 3 === 1 : count % 2 === 1;
        if (!hits) {
          const side = (count % 2 === 0 ? 1 : -1) * (1.2 + (count % 3) * 0.4);
          const missEndPos = offset(elevated(endPos, 0.45), forward(n.yaw + Math.PI / 2), side);
          this.events.push({ type: 'gunshot', fromPlayer: false, weapon: 'police_pistol',
            pos, endPos: missEndPos, dir: direction(pos, missEndPos) });
          return;
        }
        this.events.push({ type: 'gunshot', fromPlayer: false, weapon: 'police_pistol',
          pos, endPos, dir: direction(pos, endPos) });
        const rawVehicleDmg = 4 + p.wantedLevel;
        const dmg = p.inVehicleId
          ? (p.carTuning.hasChassis ? Math.max(2, Math.round(rawVehicleDmg * 0.5)) : rawVehicleDmg)
          : Math.round(6 + p.wantedLevel * 1.5);
        damagePlayer(p, dmg, 'bullet', this.events);
      }
      return;
    }
    if (sees && d < 1.8) {
      n.animState = 'aim_shoot';
      n.yaw = yawTo(n.pos, p.pos);
      return;
    }
    if (distance(n.pos, this.lastKnown) > 0.45) {
      this.walk(n, this.navigation.target(n, this.lastKnown, this.boxes, this.open), 2.8 + p.wantedLevel * 0.15, dt);
    } else n.yaw = wrap(n.yaw + dt);
  }

  private syncSeat(n: NpcState, car: VehicleState) {
    n.pos = { ...car.pos };
    n.yaw = car.yaw;
    n.moveSpeedRatio = 0;
    n.animState = 'seated';
    n.seatedInVehicleId = car.id;
  }

  private driveOfficer(n: NpcState, car: VehicleState, dt: number) {
    const p = this.s.player;
    n.alerted = p.wantedLevel > 0;
    car.sirenOn = n.alerted;
    const dismount = n.alerted && !p.inVehicleId && distance(car.pos, p.pos) < (p.activeBuildingId ? 22 : 18);
    if (!dismount && car.hp > 0) return this.cruise(car, dt);
    driveVehicle(car, { forward: 0, right: 0, handbrake: true, sprint: false }, dt, this.boxes, this.open, this.onBreak, this.onVehicleMove);
    if (Math.abs(car.speed) > 0.5) return;
    car.speed = 0;
    const exit = findSafeExitPosition(car, this.boxes, this.open, this.s.vehicles);
    if (!exit) return;
    n.pos = exit;
    n.seatedInVehicleId = null;
    n.animState = 'idle';
    setDriver(car, null, this.events);
    this.cars.delete(car.id);
  }

  private cruise(car: VehicleState, dt: number) {
    const civilian = car.kind === 'civilian';
    const chase = !civilian && this.s.player.wantedLevel > 0;
    const known = this.lastKnown;
    const buildingId = chase && getBuildingAt(known.x, known.z);
    const building = buildingId && CITY_LAYOUT.enterableBuildings.find(b => b.id === buildingId);
    let goal = building ? building.doorCenter : known;
    // Stop outside the nearest accessible facade, then use the foot grid
    // for the actual doorway. A car often cannot approach the door head-on.
    const clear = (pt: Vec3) => hasClearPath(elevated(car.pos, 0.8), elevated(pt, 0.8), this.boxes, this.open, 1.1);
    if (building && distance(car.pos, known) < 115) {
      const b = building.bounds;
      const approaches = [
        { ...known, x: b.minX - 4 }, { ...known, x: b.maxX + 4 },
        { ...known, z: b.minZ - 4 }, { ...known, z: b.maxZ + 4 }
      ];
      let best = Infinity;
      for (const pt of approaches) {
        const d = distance(car.pos, pt);
        if (d < best && distance(pt, known) < 21.5 && clear(pt)) {
          best = d;
          goal = pt;
        }
      }
    }
    const route = this.cars.get(car.id) ?? { target: closestRoad(car.pos), previous: '', speed: civilian ? 11 : 9 };
    this.cars.set(car.id, route);
    if (distance(car.pos, route.target) < 5) {
      const current = route.target;
      const options = current.neighbors.filter(id => current.neighbors.length === 1 || id !== route.previous)
        .map(id => roadById.get(id)!)
        .filter(next => chase || next.neighbors.length > 1 || !this.s.vehicles.some(v =>
          v.kind === 'getaway' && distance(v.pos, next) < 15));
      route.previous = current.id;
      route.target = chase ? options.reduce((a, b) => distance(a, goal) < distance(b, goal) ? a : b)
        : randomPick(options.length ? options : current.neighbors.map(id => roadById.get(id)!));
    }
    const direct = chase && distance(car.pos, goal) < 110 && clear(goal);
    let target: Vec2 = direct ? goal : route.target;
    // Aim for the right lane of each graph edge, clear of oncoming
    // patrols and vehicles parked on the centerline.
    const previous = roadById.get(route.previous);
    if (!chase && previous) {
      const axis = forward(yawTo(previous, route.target));
      // Aim a short distance down the lane so a turn or sideswipe doesn't
      // leave the driver straddling the center line for an entire block.
      const remaining = (route.target.x - car.pos.x) * axis.x + (route.target.z - car.pos.z) * axis.z;
      const back = Math.max(0, remaining - 10);
      target = { x: route.target.x - axis.x * back - axis.z * 2.8,
        z: route.target.z - axis.z * back + axis.x * 2.8 };
    }
    const diff = wrap(yawTo(car.pos, target) - car.yaw);
    const limit = Math.abs(diff) > 0.75 ? 4 : !chase ? route.speed : direct ? 15.0 :
      Math.min(15.0, Math.sqrt(24 * distance(car.pos, route.target)));
    const player = this.s.player;
    const stopped = player.inVehicleId && Math.hypot(player.vel.x, player.vel.z) < 3;
    const gap = stopped ? 4.5 : building ? 0 : 1.8;
    let desired = direct ? Math.min(limit, Math.max(0, (distance(car.pos, goal) - gap) * 2)) : limit;
    // Brake for a foot pursuit before reaching the facade. At full speed a
    // cruiser needs over 16 m to stop, even with the handbrake applied.
    if (building && !player.inVehicleId)
      desired = Math.min(desired, Math.sqrt(36 * Math.max(0, distance(car.pos, known) - 15)));
    if (!chase) desired = car.hp > 0 ? trafficSpeed(car, this.s.vehicles, player.inVehicleId ? null : player.pos, desired, this.s.npcs) : 0;
    driveVehicle(car, { forward: clamp((desired - car.speed) * 0.55, -1, 1),
      right: clamp(-diff * 1.7, -1, 1), handbrake: false, sprint: false }, dt, this.boxes, this.open, this.onBreak, this.onVehicleMove);
  }

  update(dt: number, cameraSees: boolean) {
    const { player: p, npcs, vehicles } = this.s;
    if (this.s.currentMap !== 'city') return;
    this.navigation.beginFrame(vehicles, this.boxes, this.open);
    this.immunity = Math.max(0, this.immunity - dt);
    this.arrestGrace = Math.max(0, this.arrestGrace - dt);
    this.reinforceCooldown = Math.max(0, this.reinforceCooldown - dt);
    this.reinforce();
    const clearShots = new Set<string>();
    let observed = false;
    let nearest = Infinity;
    const observe = (actor: NpcState, range: number) => {
      const d = distance(actor.pos, p.pos);
      if (d > range || (d >= 2.8 && !inCone(actor.pos, actor.yaw, p.pos, range, p.wantedLevel ? 1.25 : 0.72))) return;
      const from = elevated(actor.pos, 1.5), to = eye(p);
      if (rayIntersectsSmoke(from, to, this.s.smokeClouds)) return;
      // A mask is recognizable through glass. Physical contact and gunfire require a clear path.
      if (!hasClearPath(from, to, this.boxes, this.open)) {
        if (d <= 10 && p.isMasked && !observed) observed = hasLineOfSight(from, to, this.boxes, this.open);
        return;
      }
      observed = true;
      clearShots.add(actor.id);
      nearest = Math.min(nearest, d);
    };
    for (const n of npcs) if (n.alive && n.role === 'police') {
      if (n.seatedInVehicleId) this.syncSeat(n, vehicles.find(v => v.id === n.seatedInVehicleId)!);
      observe(n, n.seatedInVehicleId ? 20 : 16);
    }
    if (observed && (p.isMasked || p.isCriminal) && !p.wantedLevel) this.alert(1, 0);
    p.hasLineOfSight = observed || cameraSees;
    if (p.wantedLevel && p.hasLineOfSight) {
      this.lastKnown = { ...p.pos };
      p.heatCooldown = p.heatCooldownMax;
    } else if (p.wantedLevel && (p.heatCooldown -= dt) <= 1e-8) {
      this.setWanted((p.wantedLevel - 1) as PlayerState['wantedLevel']);
      p.heat = p.wantedLevel * 25;
      if (!p.wantedLevel) {
        p.isCriminal = false;
        this.events.push({ type: 'toast', tone: 'success', message: '追跡を振り切った！' });
      }
    }
    for (const n of npcs) {
      if (!n.alive || n.role === 'clerk' || n.tied || n.suppressedRemaining > 1e-8) continue;
      const assigned = n.assignedVehicleId && vehicles.find(v => v.id === n.assignedVehicleId);
      if (assigned) {
        assigned.sirenOn = !!p.wantedLevel;
        if (n.seatedInVehicleId) {
          this.driveOfficer(n, assigned, dt);
          continue;
        }
        if (assigned.hp > 0 && (!p.wantedLevel || distance(n.pos, p.pos) > 38)) {
          n.alerted = false;
          if (distance(n.pos, assigned.pos) < 3 &&
              hasClearPath(elevated(n.pos, 1), elevated(assigned.pos, 1), this.boxes, this.open)) {
            this.syncSeat(n, assigned);
            setDriver(assigned, n.id, this.events);
          } else this.walk(n, this.navigation.target(n, assigned.pos, this.boxes, this.open), 2.8, dt);
          continue;
        }
      }
      if (n.role === 'police' && p.wantedLevel) this.pursueFoot(n, dt, clearShots.has(n.id));
      else {
        if (n.role === 'police' || !p.isCriminal) n.alerted = false;
        this.patrolFoot(n, dt);
      }
    }
    for (const car of vehicles) if (car.kind === 'civilian' && car.driver === 'ai') this.cruise(car, dt);
    for (const car of vehicles) if (car.driver === 'none') {
      driveVehicle(car, { forward: 0, right: 0, handbrake: true, sprint: false }, dt, this.boxes, this.open, this.onBreak, this.onVehicleMove);
    }
    const crash = resolveVehicleCollisions(vehicles, this.boxes, this.open);
    if (crash) damagePlayer(p, crash, 'crash', this.events);
    for (const v of vehicles) this.pushPedestrians(v);
    separatePedestrians(this.s, this.boxes, this.open);
    for (const n of npcs) if (n.seatedInVehicleId) this.syncSeat(n, vehicles.find(v => v.id === n.seatedInVehicleId)!);
    const car = vehicles.find(v => v.id === p.inVehicleId);
    if (car) {
      p.pos = { ...car.pos };
      p.yaw = car.yaw;
      p.vel = offset({ x: 0, y: 0, z: 0 }, forward(car.yaw), car.speed);
    }
    const canArrest = p.wantedLevel && !this.arrestGrace && p.hp > 0;
    this.footGrabTime = canArrest && !car && nearest < 1.8 ? this.footGrabTime + dt : 0;
    this.boxedTime = canArrest && car && Math.abs(car.speed) < 2 && nearest < 3.6 ? this.boxedTime + dt : 0;
    if (canArrest && (this.footGrabTime >= 1 - 1e-8 || this.boxedTime >= 4 - 1e-8)) {
      const bribeCost = Math.ceil((p.wantedLevel * 180 + p.lootValue * 0.05) / 10) * 10;
      this.s.activeContainer = this.s.activeInteraction = null;
      this.s.phase = 'caught';
      this.s.caughtOffer = { bribeCost, canAffordBribe: p.cash >= bribeCost,
        lootAtRiskValue: p.lootValue, cashAtRisk: p.cash, timeRemainingSec: 18, totalTimeSec: 18 };
    }
  }
}

/** Route raiders through the living room door and around the coffee table.
 * A single carrier owns the wave's haul, even if the squad arrives together. */
export function updateRaiders(s: GameSnapshot, runtime: RaidRuntime, dt: number, boxes: readonly AABB[],
                              open: Set<string>, events: GameEvent[]) {
  const { player: p, raid: r } = s;
  const gate = HOME_LAYOUT.barricadeSpec;
  const raiders = s.npcs.filter(n => n.role === 'raider');
  runtime.turretDelay = Math.max(0, runtime.turretDelay - dt);
  if (r.hasTurret) {
    const from = { x: 0, y: 3.2, z: gate.minZ };
    const target = raiders.filter(n => n.alive && distance(n.pos, from) <= 26)
      .sort((a,b) => distance(a.pos, from) - distance(b.pos, from))[0];
    r.turretTargetPos = target ? elevated(target.pos, 1.25) : null;
    if (target && r.turretTargetPos && runtime.turretDelay < 1e-8) {
      const to = r.turretTargetPos;
      events.push({ type: 'turret_fire', from, to },
        { type: 'gunshot', weapon: 'turret', fromPlayer: false, pos: from, endPos: to, dir: direction(from, to) });
      runtime.turretDelay = 0.65;
      target.hp = Math.max(0, target.hp - 34);
      if (!target.hp) {
        target.alive = false;
        target.animState = 'down';
        target.moveSpeedRatio = 0;
      }
    }
  }

  const goal = s.nodes.find(n => n.type === (p.hasHomeSafe ? 'home_safe' : 'laptop'))!.pos;
  const path = [{ x: -6.5, z: gate.maxZ + 0.4 }, { x: -6.8, z: -3.2 }, { x: -9, z: -3.2 }, goal,
    { x: -9, z: -3.2 }, { x: -6.8, z: -3.2 }, { x: -6.5, z: 6 }, { x: -6, z: 19 }];
  let banging = false;
  for (const n of raiders) {
    if (!n.alive) {
      if (runtime.carrier === n.id) recoverHaul(s, runtime);
      continue;
    }
    const state = runtime.paths[n.id];
    state.cooldown -= dt;
    const target = path[state.stage];
    const d = distance(n.pos, target);
    const atGate = state.stage === 0 && d < 0.5 && !open.has(gate.id);
    const atGoal = state.stage === 3 && d < 1.65;
    n.yaw = yawTo(n.pos, target);
    n.moveSpeedRatio = 0;
    if (atGate) {
      banging = true;
      n.animState = 'aim_shoot';
    } else if (atGoal) {
      if (!runtime.carrier) {
        runtime.carrier = n.id;
        r.stolenCashInFlight = Math.floor(p.vaultCash * (p.hasHomeSafeMk2 ? 0.15 : 0.35));
        p.vaultCash -= r.stolenCashInFlight;
        if (!r.stolenCashInFlight) runtime.stolenItem = p.homeStash.pop() ?? null;
      }
      state.stage++;
    } else if (state.stage === path.length - 1 && n.pos.z >= 18) {
      if (runtime.carrier === n.id) {
        runtime.escapedCash = r.stolenCashInFlight;
        runtime.escaped = true;
        runtime.stolenItem = null;
        r.stolenCashInFlight = 0;
      }
      s.npcs.splice(s.npcs.indexOf(n), 1);
      continue;
    } else if (d < 0.25) {
      state.stage++;
    } else {
      const step = Math.min(d, 4.2 * dt);
      n.pos = moveCircleSubstepped(n.pos, offset(n.pos, forward(n.yaw), step), NPC_RADIUS, 1.8, boxes, open, 0.18);
      n.animState = 'run';
      n.moveSpeedRatio = 0.8;
    }
    const pos = elevated(n.pos, 1.5), endPos = eye(p);
    if (!atGate && state.cooldown <= 0 && distance(n.pos, p.pos) < 24 &&
        hasLineOfSight(pos, endPos, boxes, open, 0, s.smokeClouds)) {
      n.yaw = yawTo(n.pos, p.pos);
      n.animState = 'aim_shoot';
      events.push({ type: 'gunshot', weapon: 'raider_rifle', fromPlayer: false, pos, endPos, dir: direction(pos, endPos) });
      damagePlayer(p, 10, 'bullet', events);
      state.cooldown = 1.6;
    }
  }
  separatePedestrians(s, boxes, open);
  if (banging) {
    const before = r.barricadeHp;
    r.barricadeHp = Math.max(0, before - 24 * dt);
    if (r.barricadeHp < 1e-8) {
      r.barricadeHp = 0;
      open.add(gate.id);
    }
    if (Math.ceil(before / 12) !== Math.ceil(r.barricadeHp / 12) || before === r.barricadeMaxHp)
      events.push({ type: 'barricade_hit', pos: { x: -6.5, y: 1, z: gate.maxZ },
        remainingHp: r.barricadeHp, maxHp: r.barricadeMaxHp });
  }
  r.raidersAlive = s.npcs.filter(n => n.role === 'raider' && n.alive).length;
}

export function recoverHaul(s: GameSnapshot, runtime: RaidRuntime) {
  s.player.vaultCash += s.raid.stolenCashInFlight;
  if (runtime.stolenItem) s.player.homeStash.push(runtime.stolenItem);
  s.raid.stolenCashInFlight = 0;
  runtime.stolenItem = null;
}
