import type { AABB, GameEvent, GameSnapshot, NpcSpawnSpec, NpcState, PlayerState, Vec2, Vec3, VehicleState, WaypointNode } from '../types/contracts';
import { CITY_LAYOUT, getBuildingAt } from '../world/cityLayout';
import { clamp, direction, distance, elevated, forward, offset, hasClearPath, hasLineOfSight, inCone,
  rayIntersectsSmoke, resolveCircleAABB, wrap, yawTo, type OpenDoors } from '../engine/physics';
import { driveVehicle, findSafeExitPosition, makeVehicle, resolveVehicleCollisions, setDriver, type GlassImpact } from '../engine/vehiclePhysics';
import { eye } from '../engine/cameraRig';

const roads = CITY_LAYOUT.roadWaypoints;
const roadById = new Map(roads.map(w => [w.id, w]));
const closestRoad = (pos: Vec2) => roads.reduce((a, b) => distance(a, pos) <= distance(b, pos) ? a : b);
const routes = new Map(CITY_LAYOUT.npcSpawns.map(n => [n.id, n.patrolRoute]));

export function damagePlayer(p: PlayerState, amount: number, source: 'bullet' | 'tackle' | 'crash', events: GameEvent[]) {
  const absorbed = Math.min(p.armor, amount);
  p.armor -= absorbed;
  p.hp = Math.max(0, p.hp - amount + absorbed);
  events.push({ type: 'player_damaged', amount, source });
}

export function makeNpc(spec: NpcSpawnSpec, index: number): NpcState {
  const { id, pos, yaw, role, assignedVehicleId, buildingId } = spec;
  const maxHp = role === 'police' ? 130 : 100;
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

  beginFrame() {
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

  private index(p: Vec3, boxes: readonly AABB[], open: OpenDoors) {
    const i = Math.round((p.z - originZ) / cellSize) * width + Math.round((p.x - bounds.minX) / cellSize);
    for (const d of [0, 1, -1, width, -width, width+1, width-1, 1-width, -width-1]) {
      const cell = i + d;
      if (cell >= 0 && cell < size && this.edges[cell] !== 15 &&
          hasClearPath(elevated(p, 0.5), this.point(cell), boxes, open, 0.33)) return cell;
    }
    return -1;
  }

  target(n: NpcState, to: Vec3, boxes: readonly AABB[], open: OpenDoors): Vec2 {
    const from = elevated(n.pos, 0.5);
    if (hasClearPath(from, elevated(to, 0.5), boxes, open, 0.34)) {
      this.paths.delete(n.id);
      return to;
    }
    if (this.doorCount !== open.size) this.rasterize(boxes, open);
    const goal = this.index(to, boxes, open);
    let route = this.paths.get(n.id);
    if (goal < 0) return to;
    if (!route || route.goal !== goal) {
      const start = this.index(n.pos, boxes, open);
      if (start < 0) return to;
      if (goal !== this.goal && this.budget > 0) {
        this.goal = goal;
        this.next.fill(-1);
        this.next[goal] = this.queue[0] = goal;
        this.head = 0;
        this.tail = 1;
      }
      // Share the reverse search across pursuers. Bound work on a frame
      // where several patrols request new routes at the same time.
      while (this.head < this.tail && this.next[start] < 0 && this.budget > 0) {
        this.budget--;
        const cell = this.queue[this.head++];
        const mask = this.edges[cell];
        for (let k = 0; k < 4; k++) {
          const other = cell + steps[k];
          if ((mask & (1 << k)) || this.next[other] !== -1) continue;
          this.next[other] = cell;
          this.queue[this.tail++] = other;
        }
      }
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
      if (!hasClearPath(from, point, boxes, open, 0.34)) continue;
      if (i) path.splice(0, i);
      return point;
    }
    this.paths.delete(n.id);
    return to;
  }
}

interface RouteState { target: WaypointNode; previous: string; turns: number }

export class PoliceAI {
  private patrol = new Map<string, number>();
  private cars = new Map<string, RouteState>();
  private nextShot = new Map<string, number>();
  private navigation: FootNavigation;
  private boxedTime = 0;
  private lastKnown: Vec3;
  private immunity = 0;
  private arrestGrace = 0;
  private reinforceCooldown = 0;
  private nextCarSeq = 5;

  constructor(private s: GameSnapshot, private boxes: readonly AABB[], private open: Set<string>,
              private events: GameEvent[], private onBreak: (impact: GlassImpact) => void) {
    this.navigation = new FootNavigation(boxes, open);
    this.lastKnown = { ...s.player.pos };
    for (const v of s.vehicles) {
      if (v.kind === 'police') {
        const match = /(\d+)$/.exec(v.id);
        if (match) this.nextCarSeq = Math.max(this.nextCarSeq, Number(match[1]) + 1);
      }
      const spawn = CITY_LAYOUT.initialPatrolCruisers.find(c => c.id === v.id);
      if (spawn && distance(spawn.pos, v.pos) < 1) {
        this.cars.set(v.id, { target: roadById.get(spawn.startWaypoint)!, previous: closestRoad(v.pos).id, turns: 0 });
      }
    }
  }

  private setWanted(level: PlayerState['wantedLevel']) {
    const p = this.s.player;
    const previous = p.wantedLevel;
    if (level !== previous) this.events.push({ type: 'wanted_changed', previous, level });
    p.wantedLevel = level;
    p.heatCooldownMax = level ? 10 + level * 2.5 : 0;
    p.heatCooldown = p.heatCooldownMax;
    if (!level) {
      p.heat = 0;
      p.hasLineOfSight = false;
      for (const v of this.s.vehicles) v.sirenOn = false;
    }
  }

  alert(minimum: number, heat: number) {
    if (this.s.currentMap === 'home' || this.immunity > 0) return;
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
    this.arrestGrace = seconds;
    if (!fighting) {
      this.setWanted(0);
      this.immunity = seconds;
      for (const n of this.s.npcs) if (n.role === 'police') n.alerted = false;
    }
  }

  private reinforce() {
    const { vehicles, npcs, player } = this.s;
    if (player.wantedLevel < 1) return;
    const desired = player.wantedLevel === 1 ? 4 : Math.min(6, player.wantedLevel + 2);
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
      if (totalCars >= 6) {
        const orphaned = vehicles
          .filter(v => v.kind === 'police' && !v.occupantDriverId &&
            !npcs.some(n => n.alive && n.assignedVehicleId === v.id))
          .sort((a, b) => distance(b.pos, player.pos) - distance(a.pos, player.pos))[0];
        if (orphaned) {
          vehicles.splice(vehicles.indexOf(orphaned), 1);
          this.cars.delete(orphaned.id);
        }
      }
      if (spawnCruiser()) this.reinforceCooldown = 5;
    }
  }

  private walk(n: NpcState, target: Vec2, speed: number, dt: number) {
    const d = distance(n.pos, target);
    const step = Math.min(speed * dt, d);
    if (step <= 0) return;
    n.yaw = yawTo(n.pos, target);
    const pos = { x: n.pos.x + (target.x - n.pos.x) * step / d, y: 0,
      z: n.pos.z + (target.z - n.pos.z) * step / d };
    n.pos = resolveCircleAABB(pos, 0.35, 1.8, this.boxes, this.open);
    n.animState = speed > 3 ? 'run' : 'walk';
    n.moveSpeedRatio = speed / 5.5;
  }

  private patrolFoot(n: NpcState, dt: number) {
    const route = routes.get(n.id);
    if (!route?.length) return;
    const first = distance(n.pos, route[0]) < 0.35 || Math.abs(wrap(yawTo(n.pos, route[0]) - n.yaw)) < Math.PI / 2;
    let i = this.patrol.get(n.id) ?? (first ? 0 : route.length - 1);
    if (distance(n.pos, route[i]) < 0.35) i = (i + 1) % route.length;
    this.patrol.set(n.id, i);
    this.walk(n, this.navigation.target(n, { ...route[i], y: 0 }, this.boxes, this.open),
      n.role === 'police' ? 1.65 : 1.05, dt);
  }

  private pursueFoot(n: NpcState, dt: number, sees: boolean) {
    const { player: p, elapsedSec } = this.s;
    const d = distance(n.pos, p.pos);
    n.alerted = true;
    n.moveSpeedRatio = 0;
    n.animState = 'idle';
    if (sees && d < 32 && elapsedSec >= (this.nextShot.get(n.id) ?? 0)) {
      n.yaw = yawTo(n.pos, p.pos);
      this.nextShot.set(n.id, elapsedSec + 0.85 - 0.12 * p.wantedLevel);
      if (d < 2.6 && !p.inVehicleId) {
        damagePlayer(p, 24, 'tackle', this.events);
      } else {
        n.animState = 'aim_shoot';
        const pos = elevated(n.pos, 1.5), endPos = eye(p);
        this.events.push({ type: 'gunshot', fromPlayer: false, weapon: 'police_pistol',
          pos, endPos, dir: direction(pos, endPos) });
        const rawVehicleDmg = 11 + p.wantedLevel * 2;
        const dmg = p.inVehicleId
          ? (p.carTuning.hasChassis ? Math.round(rawVehicleDmg * 0.5) : rawVehicleDmg)
          : 18 + p.wantedLevel * 3;
        damagePlayer(p, dmg, 'bullet', this.events);
      }
      return;
    }
    if (sees && d < 2.1) {
      n.animState = 'aim_shoot';
      n.yaw = yawTo(n.pos, p.pos);
      return;
    }
    if (distance(n.pos, this.lastKnown) > 0.45) {
      this.walk(n, this.navigation.target(n, this.lastKnown, this.boxes, this.open), 4.6 + p.wantedLevel * 0.2, dt);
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
    driveVehicle(car, { forward: 0, right: 0, handbrake: true, sprint: false }, dt, this.boxes, this.open, this.onBreak);
    if (Math.abs(car.speed) > 0.5) return;
    car.speed = 0;
    const exit = findSafeExitPosition(car, this.boxes, this.open);
    if (!exit) return;
    n.pos = exit;
    n.seatedInVehicleId = null;
    n.animState = 'idle';
    setDriver(car, null, this.events);
    this.cars.delete(car.id);
  }

  private cruise(car: VehicleState, dt: number) {
    const chase = this.s.player.wantedLevel > 0;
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
    const route = this.cars.get(car.id) ?? { target: closestRoad(car.pos), previous: '', turns: 0 };
    this.cars.set(car.id, route);
    if (distance(car.pos, route.target) < 5) {
      const current = route.target;
      const options = current.neighbors.filter(id => current.neighbors.length === 1 || id !== route.previous)
        .map(id => roadById.get(id)!)
        .filter(next => chase || next.neighbors.length > 1 || !this.s.vehicles.some(v =>
          v.kind === 'getaway' && distance(v.pos, next) < 15));
      route.previous = current.id;
      route.target = chase ? options.reduce((a, b) => distance(a, goal) < distance(b, goal) ? a : b)
        : options[(route.turns++ + car.id.charCodeAt(car.id.length - 1)) % options.length];
    }
    const direct = chase && distance(car.pos, goal) < 110 && clear(goal);
    let target: Vec2 = direct ? goal : route.target;
    // Aim for the right lane of each graph edge, clear of oncoming
    // patrols and vehicles parked on the centerline.
    const previous = roadById.get(route.previous);
    if (!chase && previous) {
      const axis = forward(yawTo(previous, route.target));
      target = { x: route.target.x - axis.z * 2.8, z: route.target.z + axis.x * 2.8 };
    }
    const diff = wrap(yawTo(car.pos, target) - car.yaw);
    const limit = Math.abs(diff) > 0.75 ? 4 : !chase ? 11 : direct ? 25.5 :
      Math.min(25.5, Math.sqrt(40 * distance(car.pos, route.target)));
    const player = this.s.player;
    const stopped = player.inVehicleId && Math.hypot(player.vel.x, player.vel.z) < 3;
    const gap = stopped ? 4.5 : building ? 0 : 1.8;
    const desired = direct ? Math.min(limit, Math.max(0, (distance(car.pos, goal) - gap) * 2)) : limit;
    driveVehicle(car, { forward: clamp((desired - car.speed) * 0.55, -1, 1),
      right: clamp(-diff * 1.7, -1, 1), handbrake: false, sprint: false }, dt, this.boxes, this.open, this.onBreak);
  }

  update(dt: number, cameraSees: boolean) {
    const { player: p, npcs, vehicles } = this.s;
    if (this.s.currentMap === 'home') return;
    this.navigation.beginFrame();
    this.immunity = Math.max(0, this.immunity - dt);
    this.arrestGrace = Math.max(0, this.arrestGrace - dt);
    this.reinforceCooldown = Math.max(0, this.reinforceCooldown - dt);
    this.reinforce();
    const clearShots = new Set<string>();
    let observed = false;
    let nearest = Infinity;
    const observe = (actor: NpcState, range: number) => {
      const d = distance(actor.pos, p.pos);
      if (d > range || (d >= 4.8 && !inCone(actor.pos, actor.yaw, p.pos, range, p.wantedLevel ? 1.95 : 1.1))) return;
      const from = elevated(actor.pos, 1.5), to = eye(p);
      if (rayIntersectsSmoke(from, to, this.s.smokeClouds)) return;
      // A mask is recognizable through glass. Physical contact and gunfire require a clear path.
      if (!hasClearPath(from, to, this.boxes, this.open)) {
        if (p.isMasked && !observed) observed = hasLineOfSight(from, to, this.boxes, this.open);
        return;
      }
      observed = true;
      clearShots.add(actor.id);
      nearest = Math.min(nearest, d);
    };
    for (const n of npcs) if (n.alive && n.role === 'police') {
      if (n.seatedInVehicleId) this.syncSeat(n, vehicles.find(v => v.id === n.seatedInVehicleId)!);
      observe(n, n.seatedInVehicleId ? 38 : 32);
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
    for (const car of vehicles) if (car.driver === 'none') {
      driveVehicle(car, { forward: 0, right: 0, handbrake: true, sprint: false }, dt, this.boxes, this.open, this.onBreak);
    }
    const crash = resolveVehicleCollisions(vehicles, this.boxes, this.open);
    if (crash) damagePlayer(p, crash, 'crash', this.events);
    for (const n of npcs) if (n.seatedInVehicleId) this.syncSeat(n, vehicles.find(v => v.id === n.seatedInVehicleId)!);
    const car = vehicles.find(v => v.id === p.inVehicleId);
    if (car) {
      p.pos = { ...car.pos };
      p.yaw = car.yaw;
      p.vel = offset({ x: 0, y: 0, z: 0 }, forward(car.yaw), car.speed);
    }
    const canArrest = p.wantedLevel && !this.arrestGrace && p.hp > 0;
    this.boxedTime = canArrest && car && Math.abs(car.speed) < 3 && nearest < 4.8 ? this.boxedTime + dt : 0;
    if (canArrest && ((!car && nearest < 2.6) || this.boxedTime >= 2 - 1e-8)) {
      const bribeCost = Math.ceil((p.wantedLevel * 450 + p.lootValue * 0.12) / 10) * 10;
      this.s.phase = 'caught';
      this.s.caughtOffer = { bribeCost, canAffordBribe: p.cleanCash >= bribeCost,
        lootAtRiskValue: p.lootValue, dirtyCashAtRisk: p.dirtyCash, timeRemainingSec: 12, totalTimeSec: 12 };
    }
  }
}
