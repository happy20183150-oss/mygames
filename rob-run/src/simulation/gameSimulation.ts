import { DEFAULT_SETTINGS, SHOP_CATALOG, type GameSettings, type MapId, type GameEvent, type GameSnapshot, type IGameSimulation,
  type InputState, type PlayerState, type ShopItemSpec, type Vec3, type WeaponRuntimeState } from '../types/contracts';
import { buildStaticColliders, CITY_LAYOUT, HOME_LAYOUT, getBuildingAt } from '../world/cityLayout';
import { clamp, direction, distance, elevated, forward, hasClearPath, hasLineOfSight, inCone, offset, PLAYER_RADIUS,
  raycastAABB, resolveCircleAABB, right, wrap } from '../engine/physics';
import { applyTuning, driveVehicle, findSafeExitPosition, makeVehicle, setDriver, type GlassImpact } from '../engine/vehiclePhysics';
import { homeCeilings, cityCeilings, eye, updateCamera } from '../engine/cameraRig';
import { damagePlayer, makeNpc, PoliceAI } from './policeAI';
import { HeistSystems, makeNode, updateRank, readSave, saveGame, toast, type SaveData } from './heistSystems';

const homeBoxes = buildStaticColliders('home'), cityBoxes = buildStaticColliders('city');
const cameraBoxes = { home: [...homeBoxes, ...homeCeilings], city: [...cityBoxes, ...cityCeilings] };
const settingsKey = 'rob-run.settings.v2';

function settingsPatch(base: GameSettings, patch: Partial<GameSettings>): GameSettings {
  const settings = { ...base };
  for (const [key, min, max] of [['mouseSensitivity', 0.2, 2.5], ['masterVolume', 0, 1], ['fov', 55, 80]] as const) {
    const value = patch[key];
    if (typeof value === 'number' && Number.isFinite(value)) settings[key] = clamp(value, min, max);
  }
  for (const key of ['cameraShake', 'reduceMotion'] as const) {
    if (typeof patch[key] === 'boolean') settings[key] = patch[key];
  }
  if (patch.graphicsQuality === 'high' || patch.graphicsQuality === 'standard')
    settings.graphicsQuality = patch.graphicsQuality;
  return settings;
}

function loadSettings() {
  try {
    if (typeof localStorage !== 'undefined')
      return settingsPatch(DEFAULT_SETTINGS, JSON.parse(localStorage.getItem(settingsKey) ?? '{}'));
  } catch { /* Storage can be unavailable or contain invalid data. */ }
  return { ...DEFAULT_SETTINGS };
}

const vehicleId = 'getaway_car';
type ItemId = ShopItemSpec['id'];

function newWeapon(id: 'smg' | 'pistol'): WeaponRuntimeState {
  const magSize = id === 'pistol' ? 12 : 28;
  return { id, magSize, magAmmo: magSize, reserveAmmo: id === 'pistol' ? 48 : 140,
    reloading: false, reloadProgress: 0 };
}

export function createInitialWorld(currentMap: MapId = 'home', settings = loadSettings()): GameSnapshot {
  const city = currentMap === 'city';
  const layout = city ? CITY_LAYOUT : HOME_LAYOUT;
  const flags = { home_house: false, corner_store: false, pharmacy: false, pawn_shop: false,
    jewelry_store: false, art_gallery: false, bank: false, laundromat: false, shell_office: false };
  const player: PlayerState = {
    pos: { ...layout.playerSpawn.pos }, yaw: layout.playerSpawn.yaw, pitch: 0,
    vel: { x: 0, y: 0, z: 0 }, grounded: true, hp: 100, maxHp: 100, armor: 0, maxArmor: 100,
    stamina: 100, maxStamina: 100, isMasked: false, isCriminal: false, isCrouching: false,
    isAiming: false, isFirstPersonAds: false, moveSpeedRatio: 0, inVehicleId: null,
    equippedWeapon: 'pistol', ownedWeapons: ['pistol'], ownedTools: [], upgrades: [], weaponState: newWeapon('pistol'),
    suppressorAttached: false, zipTieCount: 2, maxZipTies: 6, smokeCount: 0, maxSmokes: 3,
    shoutCooldown: 0, subduePrompt: null, carTuning: { engineTier: 0, hasChassis: false, hasTires: false },
    cleanCash: 600, dirtyCash: 0, lootBag: [], lootWeight: 0, lootValue: 0, maxLootWeight: 40,
    wantedLevel: 0, heat: 0, heatCooldown: 0, heatCooldownMax: 0, hasLineOfSight: false,
    activeBuildingId: city ? null : 'home_house', suppressedClerkCount: 0, totalClerkCountInBuilding: 0
  };
  const npcs = city ? CITY_LAYOUT.npcSpawns.map(makeNpc) : [];
  const vehicles = [makeVehicle(vehicleId, 'getaway', layout.getawayCarSpawn)];
  if (city) for (const spawn of CITY_LAYOUT.initialPatrolCruisers) {
    const car = makeVehicle(spawn.id, 'police', spawn);
    car.driver = 'ai';
    car.occupantDriverId = npcs.find(n => n.assignedVehicleId === car.id)!.id;
    vehicles.push(car);
  }
  return {
    currentMap, settings, shopMode: 'laptop', smokeClouds: [], brokenGlassIds: [],
    phase: 'playing', elapsedSec: 0, hasSaveData: false, player, vehicles, npcs,
    cameras: (city ? CITY_LAYOUT.securityCameras : []).map(({ id, pos, buildingId, baseYaw, range, fovHalfAngle }) => ({
      id, buildingId, pos: { ...pos }, currentYaw: baseYaw, range, fovHalfAngle, alertLevel: 0,
      disabled: false, powerOffRemaining: 0
    })),
    nodes: layout.heistNodes.map(makeNode),
    alarms: { ...flags },
    stats: { heistsCompleted: 0, totalCleanEarned: 0, timesBusted: 0, camerasDisabled: 0, copsDowned: 0,
      itemsFenced: 0, rankTitle: '新人泥棒', nextRankCash: 15000, buildingsHit: { ...flags } },
    activeInteraction: null, vehiclePrompt: null, caughtOffer: null,
    camera: { pos: { ...player.pos }, lookAt: { ...player.pos }, fov: settings.fov, isFirstPerson: false, shake: 0 }
  };
}

function sphereHit(origin: Vec3, ray: Vec3, center: Vec3, radius: number) {
  const x = center.x - origin.x, y = center.y - origin.y, z = center.z - origin.z;
  const t = x * ray.x + y * ray.y + z * ray.z;
  const disc = radius * radius - (x * x + y * y + z * z - t * t);
  return disc < 0 || t < 0 ? Infinity : Math.max(0, t - Math.sqrt(disc));
}

export class GameSimulation implements IGameSimulation {
  private s: GameSnapshot;
  private events: GameEvent[] = [];
  private open = new Set<string>();
  private police!: PoliceAI;
  private heist!: HeistSystems;
  private weapons: SaveData['weapons'];
  private fireDelay = 0;
  private saveDelay = 0;
  private exhausted = false;
  private jumpHeld = false;

  constructor(world?: GameSnapshot) {
    this.s = world ?? createInitialWorld();
    if (!world) {
      this.s.phase = 'title';
      this.s.hasSaveData = !!readSave();
    }
    this.weapons = { pistol: newWeapon('pistol'), smg: newWeapon('smg') };
    const p = this.s.player;
    if (p.equippedWeapon !== 'none') this.weapons[p.equippedWeapon] = p.weaponState;
    this.bindWorld();
  }

  private get boxes() { return this.s.currentMap === 'home' ? homeBoxes : cityBoxes; }

  private bindWorld() {
    updateRank(this.s.stats);
    const boxes = this.boxes;
    this.open = new Set(this.s.brokenGlassIds);
    for (const n of this.s.nodes) {
      if (n.status === 'looted' && (n.type === 'vault_door' || n.type === 'back_door')) this.open.add(n.id);
    }
    this.police = new PoliceAI(this.s, boxes, this.open, this.events, impact => this.shatter(impact, 'cruiser'));
    this.heist = new HeistSystems(this.s, boxes, this.open, this.police, this.events);
    this.fireDelay = 0;
    this.exhausted = this.jumpHeld = false;
    this.s.camera = updateCamera(this.s, 0, cameraBoxes[this.s.currentMap], this.open, 0, true);
  }

  private save() {
    this.saveDelay = 3;
    if (saveGame({ world: this.s, weapons: this.weapons })) this.s.hasSaveData = true;
  }

  getSettings() { return { ...this.s.settings }; }

  updateSettings(patch: Partial<GameSettings>) {
    this.s.settings = settingsPatch(this.s.settings, patch);
    if (!this.s.settings.cameraShake) this.s.camera.shake = 0;
    this.s.camera = updateCamera(this.s, 0, cameraBoxes[this.s.currentMap], this.open, 0, true);
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(settingsKey, JSON.stringify(this.s.settings));
    } catch { /* Retain session settings when persistence is blocked. */ }
  }

  getSnapshot() { return structuredClone(this.s); }
  getCameraState() { return structuredClone(this.s.camera); }
  getPhase() { return this.s.phase; }
  hasSaveData() { return this.s.hasSaveData; }
  resetSave() { saveGame(null); this.s.hasSaveData = false; }

  startNewGame() {
    this.s = createInitialWorld('home', this.getSettings());
    this.weapons = { pistol: this.s.player.weaponState, smg: newWeapon('smg') };
    this.events.length = 0;
    this.bindWorld();
    this.save();
  }

  continueGame() {
    const data = readSave();
    if (!data) return this.startNewGame();
    data.world.settings = this.getSettings();
    this.s = data.world;
    this.s.hasSaveData = true;
    this.s.phase = 'playing';
    this.s.caughtOffer = null;
    this.weapons = data.weapons;
    this.s.player.weaponState = this.weapons[this.s.player.equippedWeapon === 'smg' ? 'smg' : 'pistol'];
    this.events.length = 0;
    this.events.push({ type: 'map_changed', map: this.s.currentMap });
    this.bindWorld();
  }

  togglePause() { this.setPaused(this.s.phase === 'playing'); }
  setPaused(paused: boolean) {
    if (paused && this.s.phase === 'playing') {
      this.s.phase = 'paused';
      this.save();
    } else if (!paused && this.s.phase === 'paused') this.s.phase = 'playing';
  }

  closeShop() {
    if (this.s.phase === 'shop') this.s.phase = 'playing';
  }

  buyItem(id: ItemId): { ok: boolean; reason?: string } {
    const item = SHOP_CATALOG.find(i => i.id === id);
    const p = this.s.player;
    const fail = (reason: string) => {
      toast(this.events, reason, 'warning');
      return { ok: false, reason };
    };
    if (!item || id === 'none' || this.s.phase !== 'shop') return fail('隠れ家の闇市場PCを使おう');
    if ((this.s.shopMode === 'garage') !== (item.category === 'vehicle')) return fail('別のショップで購入できます');
    const owned = [...p.ownedTools, ...p.ownedWeapons, ...p.upgrades];
    if (item.requires?.some(required => !owned.includes(required))) return fail('先に必要な装備を購入しよう');
    if (item.maxCharges && (id === 'zip_ties' ? p.zipTieCount : p.smokeCount) >= item.maxCharges)
      return fail('すでに最大数を所持しています');
    if (!item.repeatable && (owned.includes(id) ||
        (id === 'bag_mk2' && p.maxLootWeight >= 85))) return fail('すでに所持しています');
    if (p.cleanCash < item.price) return fail('所持金が足りません');
    p.cleanCash -= item.price;
    if (id === 'zip_ties') p.zipTieCount = Math.min(item.maxCharges!, p.maxZipTies, p.zipTieCount + 4);
    else if (id === 'smoke_grenade') p.smokeCount = Math.min(item.maxCharges!, p.maxSmokes, p.smokeCount + 2);
    else if (id === 'mini_drill' || id === 'lockpick' || id === 'quiet_drill' || id === 'suppressor') {
      p.ownedTools.push(id);
      if (id === 'suppressor') p.suppressorAttached = true;
    } else if (id === 'smg' || id === 'pistol') {
      p.ownedWeapons.push(id);
      this.equip(id);
    } else {
      if (!p.upgrades.includes(id)) p.upgrades.push(id);
      if (id === 'bag_mk2') p.maxLootWeight = 85;
      if (id === 'bag_mk3') p.maxLootWeight = 150;
      if (id === 'armor_vest') p.armor = p.maxArmor;
      if (id === 'car_engine_1') p.carTuning.engineTier = 1;
      if (id === 'car_engine_2') p.carTuning.engineTier = 2;
      if (id === 'car_chassis') p.carTuning.hasChassis = true;
      if (id === 'car_tires') p.carTuning.hasTires = true;
      if (item.category === 'vehicle') applyTuning(this.getaway(), p.carTuning);
    }
    this.events.push({ type: 'purchase', itemId: id, name: item.name, price: item.price });
    toast(this.events, '購入完了！ ' + item.name, 'success');
    this.save();
    return { ok: true };
  }

  private getaway() { return this.s.vehicles.find(v => v.kind === 'getaway')!; }

  private equip(weapon: 'pistol' | 'smg') {
    const p = this.s.player;
    if (weapon === p.equippedWeapon || !p.ownedWeapons.includes(weapon)) return;
    p.weaponState.reloading = false;
    p.weaponState.reloadProgress = 0;
    p.equippedWeapon = weapon;
    p.weaponState = this.weapons[weapon];
    p.isFirstPersonAds = false;
  }

  private changeMap(map: MapId, bust?: 'death' | 'surrender') {
    const { player: p, stats, elapsedSec, hasSaveData, settings } = this.s;
    const driving = map === 'city' && !!p.inVehicleId;
    this.police.release(0);
    if (bust) {
      stats.timesBusted++;
      this.events.push({ type: 'player_busted', method: bust });
      toast(this.events, '逮捕された！ 戦利品と闇資金を没収', 'danger');
    }
    if (!driving && p.inVehicleId) setDriver(this.getaway(), null, this.events);
    const fresh = createInitialWorld(map, settings);
    Object.assign(fresh.player, { cleanCash: p.cleanCash, ownedWeapons: p.ownedWeapons,
      ownedTools: p.ownedTools, upgrades: p.upgrades, maxLootWeight: p.maxLootWeight,
      equippedWeapon: p.equippedWeapon, weaponState: p.weaponState, armor: p.armor,
      zipTieCount: p.zipTieCount, smokeCount: p.smokeCount, carTuning: p.carTuning,
      suppressorAttached: p.suppressorAttached });
    if (!bust) Object.assign(fresh.player, { dirtyCash: p.dirtyCash, lootBag: p.lootBag,
      lootValue: p.lootValue, lootWeight: p.lootWeight });
    for (const w of Object.values(this.weapons)) {
      w.reloading = false;
      w.reloadProgress = 0;
      if (!w.magAmmo && !w.reserveAmmo) w.magAmmo = w.magSize;
    }
    const car = fresh.vehicles[0];
    applyTuning(car, p.carTuning);
    if (driving) {
      car.occupantDriverId = 'player';
      car.driver = 'player';
      car.speed = this.getaway().speed;
      Object.assign(fresh.player, { inVehicleId: car.id, pos: { ...car.pos }, yaw: car.yaw });
    }
    this.s = { ...fresh, elapsedSec, stats, hasSaveData };
    this.events.push({ type: 'map_changed', map });
    this.bindWorld();
    this.save();
  }

  resolveCaught(choice: 'surrender' | 'bribe' | 'fight') {
    const { player: p, caughtOffer: offer } = this.s;
    if (this.s.phase !== 'caught' || !offer) return;
    if (choice === 'surrender') return this.changeMap('home', choice);
    if (choice === 'bribe') {
      if (p.cleanCash < offer.bribeCost) return;
      p.cleanCash -= offer.bribeCost;
      this.police.release(4);
      this.events.push({ type: 'player_busted', method: 'bribe' });
      toast(this.events, '買収成功！ 今のうちに逃げよう', 'success');
    } else {
      this.police.release(5, true);
      toast(this.events, '抵抗開始！ 警官から離れよう', 'warning');
    }
    this.s.caughtOffer = null;
    this.s.phase = 'playing';
    this.save();
  }

  private shatter({ glassId, pos, buildingId }: GlassImpact, source: 'shot' | 'getaway' | 'cruiser') {
    this.s.brokenGlassIds.push(glassId);
    this.events.push({ type: 'glass_shatter', pos, glassId, heavy: true });
    if (buildingId) this.heist.alertStore(buildingId);
    if (source !== 'cruiser') this.s.player.isCriminal = true;
    if (source === 'shot') {
      toast(this.events, 'ガラスを破壊！', 'warning');
      this.police.noise(pos, 32, 12);
    } else if (source === 'getaway' || this.s.player.wantedLevel) {
      this.police.noise(pos, 40, 16);
    }
  }

  private move(input: InputState, dt: number) {
    const p = this.s.player, car = this.getaway(), boxes = this.boxes;
    const canEnter = () => distance(car.pos, p.pos) <= 3.5 &&
      hasClearPath(eye(p), elevated(car.pos, 1), boxes, this.open);
    if (input.vehicleTogglePressed) {
      if (p.inVehicleId) {
        const exit = findSafeExitPosition(car, boxes, this.open);
        if (exit) {
          p.pos = exit;
          p.inVehicleId = null;
          setDriver(car, null, this.events);
          car.speed = car.steerAngle = 0;
          car.boosting = car.drifting = false;
          p.vel = { x: 0, y: 0, z: 0 };
        } else toast(this.events, '降りる場所がない。車を移動しよう', 'warning');
      } else if (canEnter()) {
        p.inVehicleId = car.id;
        setDriver(car, 'player', this.events);
        p.isFirstPersonAds = p.isAiming = p.isCrouching = false;
        p.pitch = 0;
        p.grounded = true;
      }
    }
    if (p.inVehicleId) {
      const damage = driveVehicle(car, input, dt, boxes, this.open, impact => this.shatter(impact, 'getaway'));
      if (damage) damagePlayer(p, damage, 'crash', this.events);
      p.pos = { ...car.pos };
      p.yaw = car.yaw;
      p.vel = offset({ x: 0, y: 0, z: 0 }, forward(car.yaw), car.speed);
      p.moveSpeedRatio = 0;
    } else {
      p.yaw = wrap(p.yaw + input.lookDeltaYaw);
      p.pitch = clamp(p.pitch + input.lookDeltaPitch, -1.22, 1.22);
      if (input.weaponSlotPressed) this.equip(input.weaponSlotPressed === 1 ? 'pistol' : 'smg');
      if (input.firstPersonTogglePressed && p.equippedWeapon === 'smg') p.isFirstPersonAds = !p.isFirstPersonAds;
      p.isAiming = input.aimHeld || p.isFirstPersonAds;
      p.isCrouching = input.crouch;
      const magnitude = Math.hypot(input.forward, input.right);
      if (p.stamina > 20) this.exhausted = false;
      const sprint = input.sprint && magnitude > 0 && !p.isAiming && !p.isCrouching && !this.exhausted;
      p.stamina = clamp(p.stamina + dt * (sprint ? -14 : 19), 0, p.maxStamina);
      if (!p.stamina) this.exhausted = true;
      const speed = (p.isCrouching ? 2.25 : p.isAiming ? 3.1 : sprint ? 8.6 : 5.15) *
        (1 - 0.18 * p.lootWeight / p.maxLootWeight) / Math.max(1, magnitude);
      const f = forward(p.yaw), r = right(p.yaw);
      p.vel.x = speed * (input.forward * f.x + input.right * r.x);
      p.vel.z = speed * (input.forward * f.z + input.right * r.z);
      if (input.jump && !this.jumpHeld && p.grounded && !p.isCrouching) p.vel.y = 6.1;
      this.jumpHeld = input.jump;
      p.vel.y -= dt * 19;
      const next = offset(p.pos, p.vel, dt);
      let floor = 0;
      for (const b of boxes) {
        if (b.tag === 'prop' && p.pos.y >= b.maxY && next.x >= b.minX - PLAYER_RADIUS &&
            next.x <= b.maxX + PLAYER_RADIUS && next.z >= b.minZ - PLAYER_RADIUS && next.z <= b.maxZ + PLAYER_RADIUS)
          floor = Math.max(floor, b.maxY);
      }
      p.grounded = next.y <= floor;
      if (p.grounded) { next.y = floor; p.vel.y = 0; }
      const resolved = resolveCircleAABB(next, PLAYER_RADIUS, p.isCrouching ? 1.25 : 1.8, boxes, this.open);
      p.moveSpeedRatio = Math.min(1, distance(resolved, p.pos) / (8.6 * dt));
      p.pos = resolved;
    }
    p.activeBuildingId = getBuildingAt(p.pos.x, p.pos.z, this.s.currentMap);
    this.s.vehiclePrompt = p.inVehicleId ? '[F] 降りる' : canEnter() ? '[F] 逃走車に乗る' : null;
  }

  private shoot() {
    const { player: p, cameras, npcs, stats, camera, smokeClouds } = this.s;
    const boxes = this.boxes, suppressed = p.suppressorAttached;
    this.police.noise(p.pos, suppressed ? 7 : 48, 13, suppressed);
    const origin = eye(p), view = forward(p.yaw, p.pitch);
    // Pick the target under the reticle, then trace again from eye height so
    // the player cannot fire through cover using the shoulder offset.
    const obstruction = raycastAABB(camera.pos, view, 90, boxes, this.open);
    let target = obstruction?.point ?? offset(camera.pos, view, 90), best = obstruction?.t ?? 90;
    const consider = (center: Vec3, radius: number) => {
      const t = sphereHit(camera.pos, view, center, radius);
      if (t < best) { best = t; target = center; }
    };
    for (const c of cameras) if (!c.disabled) consider(c.pos, 0.46);
    for (const n of npcs) if (n.alive) {
      consider(elevated(n.pos, 1.52), 0.34);
      consider(elevated(n.pos, 0.95), 0.48);
    }
    const dir = direction(origin, target);
    const wall = raycastAABB(origin, dir, 90, boxes, this.open);
    let range = wall?.t ?? 90;
    let hitCamera: typeof cameras[number] | undefined;
    let hitNpc: typeof npcs[number] | undefined;
    for (const c of cameras) {
      if (c.disabled) continue;
      const t = sphereHit(origin, dir, c.pos, 0.48);
      if (t < range) { range = t; hitCamera = c; }
    }
    for (const n of npcs) {
      if (!n.alive) continue;
      const t = Math.min(sphereHit(origin, dir, elevated(n.pos, 1.5), 0.36),
        sphereHit(origin, dir, elevated(n.pos, 0.94), 0.5));
      if (t < range) { range = t; hitNpc = n; hitCamera = undefined; }
    }
    if (!suppressed || p.isMasked || hitNpc) p.isCriminal = true;
    const endPos = offset(origin, dir, range);
    this.events.push({ type: 'gunshot', pos: origin, dir, endPos, weapon: p.equippedWeapon, fromPlayer: true, suppressed });
    if (hitCamera) {
      hitCamera.disabled = true;
      hitCamera.alertLevel = 0;
      stats.camerasDisabled++;
      toast(this.events, '監視カメラを破壊！', 'success');
    } else if (hitNpc) {
      const dmg = suppressed && hitNpc.role !== 'police'
        ? (p.equippedWeapon === 'pistol' ? 100 : 52)
        : (p.equippedWeapon === 'smg' ? 26 : 52);
      hitNpc.hp = Math.max(0, hitNpc.hp - dmg);
      if (!hitNpc.hp) {
        hitNpc.alive = false;
        hitNpc.animState = 'down';
        hitNpc.moveSpeedRatio = 0;
        if (hitNpc.seatedInVehicleId) {
          const car = this.s.vehicles.find(v => v.id === hitNpc!.seatedInVehicleId)!;
          setDriver(car, null, this.events);
          hitNpc.seatedInVehicleId = null;
        }
        if (hitNpc.role === 'police') stats.copsDowned++;
      }
      if (!suppressed) {
        hitNpc.alerted = true;
        if (!hitNpc.alive && hitNpc.role === 'police') {
          this.police.alert(Math.min(4, Math.max(2, p.wantedLevel + 1)), 28);
        } else {
          this.police.alert(hitNpc.role === 'police' ? 2 : 1, 14);
        }
      } else {
        const victimHead = elevated(hitNpc.pos, 1.5);
        const seesPoint = (from: Vec3, maxDist: number) =>
          (distance(from, p.pos) <= maxDist && hasLineOfSight(from, origin, boxes, this.open, 0, smokeClouds)) ||
          (distance(from, hitNpc!.pos) <= maxDist && hasLineOfSight(from, victimHead, boxes, this.open, 0, smokeClouds));
        const copWitness = npcs.some(n => n !== hitNpc && n.alive && n.role === 'police' &&
          seesPoint(elevated(n.pos, 1.5), 28));
        const camWitness = cameras.some(c => !c.disabled && c.powerOffRemaining <= 1e-8 &&
          ((inCone(c.pos, c.currentYaw, p.pos, c.range, c.fovHalfAngle) &&
            hasLineOfSight(c.pos, origin, boxes, this.open, 0, smokeClouds)) ||
           (inCone(c.pos, c.currentYaw, hitNpc!.pos, c.range, c.fovHalfAngle) &&
            hasLineOfSight(c.pos, victimHead, boxes, this.open, 0, smokeClouds))));
        const civWitness = npcs.some(n => n !== hitNpc && n.alive && n.role === 'civilian' &&
          !n.tied && n.suppressedRemaining <= 1e-8 && seesPoint(elevated(n.pos, 1.5), 18));

        if (hitNpc.role === 'police') {
          if (hitNpc.alive) {
            hitNpc.alerted = true;
            this.police.alert(2, 22);
          } else if (copWitness || camWitness) {
            this.police.alert(Math.min(4, Math.max(2, p.wantedLevel + 1)), 28);
          }
        } else {
          if (hitNpc.alive) hitNpc.alerted = true;
          for (const other of npcs) {
            if (other !== hitNpc && other.alive && other.role === 'clerk' &&
                !other.tied && other.suppressedRemaining <= 1e-8 &&
                other.buildingId && other.buildingId === hitNpc.buildingId &&
                seesPoint(elevated(other.pos, 1.5), 24)) {
              other.alerted = true;
            }
          }
          if (copWitness || camWitness || civWitness) {
            this.police.alert(1, 14);
          }
        }
      }
    } else if (wall?.tag === 'glass' && wall.dynamicId && !this.open.has(wall.dynamicId)) {
      this.open.add(wall.dynamicId);
      this.shatter({ glassId: wall.dynamicId, pos: wall.point, buildingId: wall.buildingId }, 'shot');
    }
    if (range < 90) this.events.push({ type: 'hit_spark', pos: endPos,
      normal: wall && range === wall.t ? wall.normal : direction(endPos, origin) });
  }

  private weapon(input: InputState, dt: number) {
    const p = this.s.player, w = p.weaponState;
    this.fireDelay = Math.max(0, this.fireDelay - dt);
    if (p.inVehicleId || p.equippedWeapon === 'none') return;
    if ((input.reloadPressed || w.magAmmo === 0) && w.reserveAmmo > 0 && w.magAmmo < w.magSize) w.reloading = true;
    if (w.reloading) {
      w.reloadProgress += dt / (w.id === 'smg' ? 1.9 : 1.3);
      if (w.reloadProgress >= 1 - 1e-8) {
        const count = Math.min(w.reserveAmmo, w.magSize - w.magAmmo);
        w.magAmmo += count;
        w.reserveAmmo -= count;
        w.reloading = false;
        w.reloadProgress = 0;
      }
    } else if ((input.firePressed || input.fireHeld) && this.fireDelay <= 1e-8 && w.magAmmo) {
      w.magAmmo--;
      this.fireDelay = w.id === 'smg' ? 0.09 : 0.28;
      this.shoot();
    }
  }

  private play(input: InputState, dt: number) {
    const p = this.s.player;
    if (p.hp <= 0) return this.changeMap('home', 'death');
    for (const car of this.s.vehicles) car.doorOpenProgress = Math.max(0, car.doorOpenProgress - dt * 1.8);
    this.move(input, dt);
    if (p.hp <= 0) return this.changeMap('home', 'death');
    this.heist.tools(input, dt);
    if (input.maskTogglePressed) this.heist.toggleMask();
    this.s.camera = updateCamera(this.s, dt, cameraBoxes[this.s.currentMap], this.open);
    this.weapon(input, dt);
    const cashBefore = p.cleanCash;
    const destination = this.heist.interact(input, dt);
    if (destination) return this.changeMap(destination);
    if (this.s.phase === 'playing') this.police.update(dt, this.heist.surveillance(dt));
    if (p.hp <= 0) return this.changeMap('home', 'death');
    if (cashBefore !== p.cleanCash) this.saveDelay = 0;
    let impulse = 0;
    for (const e of this.events) {
      if (e.type === 'gunshot' && e.fromPlayer) impulse += 0.065;
      if (e.type === 'player_damaged') impulse += e.source === 'crash' ? 0.29 : 0.16;
      if (e.type === 'vault_open') impulse += 0.36;
      if (e.type === 'loot_grabbed' || e.type === 'fence_sold' || e.type === 'vault_open' ||
          e.type === 'back_door_open' || (e.type === 'glass_shatter' && e.heavy)) this.saveDelay = 0;
    }
    if (this.s.settings.cameraShake) this.s.camera.shake = Math.min(0.45, this.s.camera.shake + impulse);
    this.saveDelay -= dt;
    if (this.saveDelay <= 0 && this.s.phase !== 'caught') this.save();
  }

  step(delta: number, input: InputState): GameEvent[] {
    const dt = Number.isFinite(delta) ? clamp(delta, 0, 0.05) : 0;
    if (dt > 0) {
      if (this.s.phase === 'playing' || this.s.phase === 'title') this.s.elapsedSec += dt;
      if (this.s.phase === 'title') this.s.camera = updateCamera(this.s, dt, cameraBoxes[this.s.currentMap], this.open);
      else if (this.s.phase === 'caught' && this.s.caughtOffer) {
        this.s.caughtOffer.timeRemainingSec -= dt;
        if (this.s.caughtOffer.timeRemainingSec <= 1e-8) this.resolveCaught('surrender');
      } else if (this.s.phase === 'playing') this.play(input, dt);
    }
    return this.events.splice(0);
  }
}

export function createGameSimulation(): IGameSimulation { return new GameSimulation(); }
