import { CASINO_STATIONS, EUROPEAN_ROULETTE_WHEEL, SLOT_DRUM_STOPS, SLOT_SYMBOLS, type CasinoState,
  DEFAULT_KEYBINDS, DEFAULT_SETTINGS, SHOP_CATALOG, type KeybindMap, type JugglerMachineState as Machine, type JugglerDenom, type BaccaratBetSide, type NpcState, type GameSettings, type MapId, type GameEvent, type GameSnapshot, type IGameSimulation,
  type GirlsBarGirlId, type GirlsBarDrinkId, type CasinoGameKind, type RouletteBetType, type PlayingCard, type WeaponId, type BusinessId, type InputState, type PlayerState, type ShopItemSpec, type Vec3, type WeaponRuntimeState } from '../types/contracts';
import { buildStaticColliders, CASINO_LAYOUT, CITY_LAYOUT, HOME_LAYOUT, getBuildingAt } from '../world/cityLayout';
import { clamp, direction, distance, elevated, forward, hasClearPath, hasLineOfSight, inCone, moveCircleSubstepped, NPC_RADIUS, offset, PLAYER_RADIUS,
  raycastAABB, resolveCircleAABB, right, separateCircle, wrap, yawTo } from '../engine/physics';
import { applyTuning, driveVehicle, findSafeExitPosition, makeVehicle, resolveCircleVehicles, setDriver, type GlassImpact } from '../engine/vehiclePhysics';
import { casinoCeilings, homeCeilings, cityCeilings, eye, updateCamera } from '../engine/cameraRig';
import { choose, inviteAfter, newGirlsBar, orderDrink, selectGirl } from './girlsBarEngine';
import { addCivilianTraffic, recordNotoriety, updateRaiders, recoverHaul, damagePlayer, fighters, makeNpc, PoliceAI } from './policeAI';
import { enterCasinoStation, HeistSystems, makeNode, newCasino, updateRank, readSave, saveGame, toast, weighBag, type RaidRuntime, type SaveData } from './heistSystems';
import { JugglerEngine, lamps, sound } from './jugglerEngine';
import { advancePoker, finishPoker, shuffledDeck, startPoker } from './pokerEngine';
import { dealBaccarat, finishBaccarat } from './baccaratEngine';

interface Patron {
  target: string | null;
  nextAction: number;
  spinsLeft: number;
  stopAt: number;
  roam: Vec3 | null;
}

const homeBoxes = buildStaticColliders('home'), cityBoxes = buildStaticColliders('city');
const casinoBoxes = buildStaticColliders('casino');
const playerHomeBoxes = homeBoxes.filter(b => b.tag !== 'barricade');
const cameraBoxes = { casino: [...casinoBoxes, ...casinoCeilings], home: [...homeBoxes, ...homeCeilings], city: [...cityBoxes, ...cityCeilings] };
const settingsKey = 'rob-run.settings.v2';
const secondsPerHour = 60;
const prizeValues = { large: 5000, medium: 1000, small: 500 };
const medalDenoms = [500, 100, 20] as const;

function parlorItemId() {
  return crypto.getRandomValues(new Uint32Array(4)).join('-');
}

type SettingsPatch = Partial<Omit<GameSettings, 'keybinds'>> & { keybinds?: Partial<KeybindMap> };

function settingsPatch(base: GameSettings, patch: SettingsPatch): GameSettings {
  const settings = { ...base, keybinds: { ...DEFAULT_KEYBINDS, ...base.keybinds } };
  for (const action of Object.keys(DEFAULT_KEYBINDS) as (keyof KeybindMap)[]) {
    const value = patch.keybinds?.[action];
    if (typeof value === 'string' && value !== 'Escape' && value !== 'Unidentified' && /^[A-Za-z0-9]{1,20}$/.test(value))
      settings.keybinds[action] = value;
  }
  for (const [key, min, max] of [['mouseSensitivity', 0.2, 2.5], ['masterVolume', 0, 1], ['fov', 55, 80]] as const) {
    const value = patch[key];
    if (typeof value === 'number' && Number.isFinite(value)) settings[key] = clamp(value, min, max);
  }
  for (const key of ['cameraShake', 'reduceMotion'] as const) {
    if (typeof patch[key] === 'boolean') settings[key] = patch[key];
  }
  if (patch.graphicsQuality === 'ultra' || patch.graphicsQuality === 'high' || patch.graphicsQuality === 'standard')
    settings.graphicsQuality = patch.graphicsQuality;
  return settings;
}

function loadSettings() {
  try {
    if (typeof localStorage !== 'undefined')
      return settingsPatch(DEFAULT_SETTINGS, JSON.parse(localStorage.getItem(settingsKey) ?? '{}'));
  } catch { /* Storage can be unavailable or contain invalid data. */ }
  return settingsPatch(DEFAULT_SETTINGS, {});
}

const vehicleId = 'getaway_car';
type ItemId = ShopItemSpec['id'];

const weaponSlots = ['pistol', 'smg', 'shotgun', 'rifle'] as const;
const weaponSpecs = {
  pistol: { magSize: 12, reserveAmmo: 60, delay: 0.28, damage: 52, range: 90 },
  smg: { magSize: 28, reserveAmmo: 168, delay: 0.09, damage: 26, range: 90 },
  shotgun: { magSize: 8, reserveAmmo: 40, delay: 0.8, damage: 28, range: 36 },
  rifle: { magSize: 30, reserveAmmo: 150, delay: 0.12, damage: 42, range: 180 }
};
function newWeapon(id: keyof typeof weaponSpecs): WeaponRuntimeState {
  const { magSize, reserveAmmo } = weaponSpecs[id];
  return { id, magSize, magAmmo: magSize, reserveAmmo, reloading: false, reloadProgress: 0 };
}

function newArsenal() {
  return { pistol: newWeapon('pistol'), smg: newWeapon('smg'), shotgun: newWeapon('shotgun'), rifle: newWeapon('rifle') };
}

function newRaid(): RaidRuntime {
  return { paths: {}, carrier: null, stolenItem: null, escapedCash: 0, escaped: false, turretDelay: 0, wakeHour: null };
}

const tau = 2 * Math.PI;
const reelLocks = [1.35, 1.95, 2.55];
const openingDeal = ['player', 'dealer', 'player', 'dealer'] as const;
type CardRecipient = typeof openingDeal[number];
type CasinoSound = Extract<GameEvent, { type: 'casino_sfx' }>['kind'];

// Integrate constant speed followed by 0.36s of linear braking. Leave 0.1s for the detent bounce.
function reelTravel(remaining: number) {
  const t = Math.max(0, remaining - 0.1);
  return t > 0.36 ? t - 0.18 : t * t / 0.72;
}

function pocketAngle(n: number) {
  const wheel: readonly number[] = EUROPEAN_ROULETTE_WHEEL;
  return wheel.indexOf(n) * (tau / wheel.length);
}

const redNumbers = new Set([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]);
const income: Record<BusinessId, number> = { biz_diner: 1800, biz_auto: 4200, biz_hotel: 12000, biz_yacht: 20000 };
function handTotal(cards: PlayingCard[]) {
  let total = cards.reduce((sum, card) => sum + card.value, 0);
  for (const card of cards) if (total > 21 && card.rank === 'A') total -= 10;
  return total;
}

export function createInitialWorld(currentMap: MapId = 'home', settings = loadSettings()): GameSnapshot {
  const city = currentMap === 'city';
  const casino = currentMap === 'casino';
  const layout = city ? CITY_LAYOUT : casino ? CASINO_LAYOUT : HOME_LAYOUT;
  const flags = { girls_bar: false, home_house: false, casino_hall: false, corner_store: false, pharmacy: false, pawn_shop: false,
    jewelry_store: false, art_gallery: false, bank: false, laundromat: false, shell_office: false };
  const player: PlayerState = {
    pos: { ...layout.playerSpawn.pos }, yaw: layout.playerSpawn.yaw, pitch: 0,
    vel: { x: 0, y: 0, z: 0 }, grounded: true, hp: 100, maxHp: 100, armor: 0, maxArmor: 100,
    stamina: 100, maxStamina: 100, isMasked: false, isCriminal: false, isCrouching: false,
    isAiming: false, isFirstPersonAds: false, moveSpeedRatio: 0, inVehicleId: null,
    equippedWeapon: 'none', ownedWeapons: ['pistol'], ownedTools: [], upgrades: [], weaponState: newWeapon('pistol'),
    suppressorAttached: false, zipTieCount: 2, maxZipTies: 6, smokeCount: 0, maxSmokes: 3,
    shoutCooldown: 0, subduePrompt: null, carTuning: { engineTier: 0, hasChassis: false, hasTires: false, isSupercar: false },
    medals: { 20: 0, 100: 0, 500: 0 }, icCardBalance: 0, dolubakoItems: [], jugglerReceipts: [],
    goldPrizesLarge: 0, goldPrizesMedium: 0, goldPrizesSmall: 0,
    persuasionDebuffUntilDay: 0, meleeAnim: 'none', meleeAnimTimer: 0, activeBrawlNpcId: null,
    activeBrawlOrigin: 'none', activeBrawlBribeAmount: 0, activeJugglerId: null,
    nearbyConfrontNpcId: null, nearbyDolubakoMachineId: null,
    isWantedCriminal: false, policeSightings: 0, notorietyScore: 0, garageTier: 0, storedVehicles: [],
    cash: 600, vaultCash: 0, hasHomeSafe: false, hasHomeSafeMk2: false, homeStash: [], houseTier: 0,
    medkitCount: 0, maxMedkits: 3, jukeboxPlaying: false, barBuffRemainingSec: 0, ownedBusinesses: [], lastSavedAt: null, lootBag: [], lootWeight: 0, lootValue: 0, maxLootWeight: 40,
    wantedLevel: 0, heat: 0, heatCooldown: 0, heatCooldownMax: 0, hasLineOfSight: false,
    activeBuildingId: city ? null : casino ? 'casino_hall' : 'home_house', suppressedClerkCount: 0, totalClerkCountInBuilding: 0
  };
  const npcs = city ? CITY_LAYOUT.npcSpawns.map(makeNpc) : casino ? CASINO_LAYOUT.npcSpawns.map(makeNpc) : [];
  const vehicles = casino ? [] : [makeVehicle(vehicleId, 'getaway', (city ? CITY_LAYOUT : HOME_LAYOUT).getawayCarSpawn)];
  if (city) for (const spawn of CITY_LAYOUT.initialPatrolCruisers) {
    const car = makeVehicle(spawn.id, 'police', spawn);
    car.driver = 'ai';
    car.occupantDriverId = npcs.find(n => n.assignedVehicleId === car.id)!.id;
    vehicles.push(car);
  }
  if (city) addCivilianTraffic(vehicles, npcs);
  return {
    time: { dayCount: 1, hour: 8, formatted: '08:00', isNight: false, hoursUntilRaid: 16 },
    raid: { active: false, wave: 0, raidersTotal: 0, raidersAlive: 0, timeLeftSec: 0, barricadeTier: 0,
      barricadeHp: 0, barricadeMaxHp: 0, hasTurret: false, turretTargetPos: null, stolenCashInFlight: 0, lastSummary: null },
    girlsBar: newGirlsBar(), helicopter: null, wantedBoard: null,
    casino: newCasino(), activeConfrontation: null, exchangeMode: null,
    activeContainer: null, inventoryHomeAccess: false,
    currentMap, settings, shopMode: 'laptop', smokeClouds: [], brokenGlassIds: [],
    phase: 'playing', elapsedSec: 0, hasSaveData: false, player, vehicles, npcs,
    cameras: (city ? CITY_LAYOUT.securityCameras : []).map(({ id, pos, buildingId, baseYaw, range, fovHalfAngle }) => ({
      id, buildingId, pos: { ...pos }, currentYaw: baseYaw, range, fovHalfAngle, alertLevel: 0,
      disabled: false, powerOffRemaining: 0
    })),
    nodes: layout.heistNodes.map(makeNode),
    alarms: { ...flags },
    stats: { heistsCompleted: 0, totalCashEarned: 0, raidsSurvived: 0, timesBusted: 0, camerasDisabled: 0, copsDowned: 0,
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
  private lastDrawnWeapon: keyof typeof weaponSpecs = 'pistol';
  private raidRuntime = newRaid();
  private fireDelay = 0;
  private saveDelay = 0;
  private exhausted = false;
  private jumpHeld = false;
  private reels: { target: number; speed: number }[] = [];
  private dealQueue: CardRecipient[] = [];
  private dealDelay = 0;
  private parlor: JugglerEngine;
  private pokerDeck: PlayingCard[] = [];
  private baccaratShoe: PlayingCard[] = [];
  private medalInsertHoldSec = 0;
  private insertElapsed = 0;
  private patrons = new Map<string, Patron>();
  private casinoGuests?: NpcState[];
  private opponentCooldown = 0;
  private drinkCounts = { reina: 0, miyu: 0, karen: 0 };

  constructor(world?: GameSnapshot) {
    this.s = world ?? createInitialWorld();
    this.parlor = new JugglerEngine(this.s.casino.jugglerMachines);
    if (!world) {
      this.s.phase = 'title';
      this.s.hasSaveData = !!readSave();
    }
    this.weapons = newArsenal();
    const p = this.s.player;
    if (p.equippedWeapon !== 'none') this.lastDrawnWeapon = p.equippedWeapon;
    else if (p.weaponState.id !== 'none') this.lastDrawnWeapon = p.weaponState.id;
    this.weapons[this.lastDrawnWeapon] = p.weaponState;
    this.bindWorld();
  }

  private get boxes() { return this.s.currentMap === 'home' ? homeBoxes : this.s.currentMap === 'casino' ? casinoBoxes : cityBoxes; }

  private syncGate() {
    const { currentMap, raid } = this.s;
    if (currentMap !== 'home') return;
    const id = HOME_LAYOUT.barricadeSpec.id;
    if (!raid.barricadeTier || raid.barricadeHp <= 0) this.open.add(id);
    else this.open.delete(id);
    const p = this.s.player;
    const walls: Record<string, boolean> = {
      garage_wall_tier0: p.garageTier === 0, garage_ext1_north: p.garageTier >= 1,
      garage_ext1_east: p.garageTier === 1, garage_ext2_north: p.garageTier === 2,
      garage_ext2_east: p.garageTier === 2
    };
    for (const [wall, solid] of Object.entries(walls)) {
      if (solid) this.open.delete(wall);
      else this.open.add(wall);
    }
    for (const { upgradeId } of HOME_LAYOUT.dynamicProps) {
      const visible = upgradeId === 'home_safe' ? p.hasHomeSafe && !p.hasHomeSafeMk2 :
        upgradeId === 'home_safe_mk2' ? p.hasHomeSafeMk2 :
        p.upgrades.includes(upgradeId) || (upgradeId === 'auto_turret' && raid.hasTurret);
      const key = 'upgrade:' + upgradeId;
      if (visible) this.open.delete(key);
      else this.open.add(key);
    }
  }

  private bindWorld(containers: SaveData['containers'] = []) {
    updateRank(this.s.stats);
    const boxes = this.boxes;
    this.open = new Set(this.s.brokenGlassIds);
    for (const n of this.s.nodes) {
      if (n.status === 'looted' && (n.type === 'vault_door' || n.type === 'back_door')) this.open.add(n.id);
    }
    this.syncGate();
    if (this.s.currentMap === 'home') for (const stored of this.s.player.storedVehicles) {
      const bay = HOME_LAYOUT.garageBays.find(b => b.bayIndex === stored.bayIndex && b.minTier <= this.s.player.garageTier);
      const id = 'garage_bay_' + stored.bayIndex;
      if (bay && !this.s.vehicles.some(v => v.id === id))
        this.s.vehicles.push({ ...makeVehicle(id, stored.kind, bay), storedInHome: true, colorHex: stored.colorHex });
    }
    this.police = new PoliceAI(this.s, boxes, this.open, this.events, impact => this.shatter(impact, 'cruiser'));
    this.heist = new HeistSystems(this.s, boxes, this.open, this.police, this.events, new Map(containers));
    this.fireDelay = 0;
    this.exhausted = this.jumpHeld = false;
    const c = this.s.casino;
    if (this.s.phase === 'casino') enterCasinoStation(this.s, c.activeGame);
    if (c.slotsPhase === 'pulling' || c.slotsPhase === 'spinning') this.planReels();
    this.dealQueue = c.bjPhase === 'dealing' ? openingDeal.slice(c.bjPlayerHand.length + c.bjDealerHand.length) : [];
    this.dealDelay = c.bjPhase === 'dealer_draw' ? 0.62 : 0.36;
    this.s.camera = updateCamera(this.s, 0, cameraBoxes[this.s.currentMap], this.open, 0, true);
  }

  private save() {
    this.saveDelay = 3;
    const ok = saveGame({ world: this.s, weapons: this.weapons, containers: [...this.heist.containers],
      drinkCounts: this.drinkCounts, heliRespawnAt: this.police.heliRespawnAt, nextSighting: this.police.nextSighting,
      spinClocks: [...this.parlor.clocks], pokerDeck: this.pokerDeck, baccaratShoe: this.baccaratShoe,
      casinoGuests: this.s.currentMap === 'casino' ? undefined : this.casinoGuests,
      raidRuntime: this.raidRuntime, bjDealDelay: this.s.casino.bjActive ? this.dealDelay : undefined });
    if (ok) this.s.hasSaveData = true;
    return ok;
  }

  manualSave() {
    if (this.s.phase === 'title') return;
    const p = this.s.player, previous = p.lastSavedAt;
    p.lastSavedAt = Date.now();
    if (!this.save()) {
      p.lastSavedAt = previous;
      toast(this.events, 'セーブできませんでした', 'danger');
      return;
    }
    this.events.push({ type: 'saved' });
    toast(this.events, 'セーブしました', 'success');
  }

  private clearModals() {
    this.s.wantedBoard = null;
    this.s.activeConfrontation = this.s.exchangeMode = null;
    this.s.activeContainer = this.s.activeInteraction = this.s.caughtOffer = null;
    this.s.inventoryHomeAccess = false;
    this.s.vehiclePrompt = null;
  }

  returnToTitle() {
    if (this.s.phase === 'title') return;
    this.finishCasinoRound();
    this.manualSave();
    this.clearModals();
    this.s.phase = 'title';
    this.s.camera = updateCamera(this.s, 0, cameraBoxes[this.s.currentMap], this.open, 0, true);
  }

  getSettings() { return { ...this.s.settings, keybinds: { ...this.s.settings.keybinds } }; }

  updateSettings(patch: SettingsPatch) {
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
    this.drinkCounts = { reina: 0, miyu: 0, karen: 0 };
    this.resetParlor();
    this.weapons = newArsenal();
    this.lastDrawnWeapon = 'pistol';
    this.weapons.pistol = this.s.player.weaponState;
    this.raidRuntime = newRaid();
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
    this.resetParlor(data);
    const c = this.s.casino;
    this.s.phase = this.s.currentMap === 'casino' && (c.busy || c.bjActive || c.activeJugglerId ||
      (c.poker.phase !== 'idle' && c.poker.phase !== 'showdown')) ? 'casino' : 'playing';
    this.clearModals();
    this.raidRuntime = data.raidRuntime;
    this.weapons = data.weapons;
    const p = this.s.player;
    const last = p.equippedWeapon === 'none' ? p.weaponState.id : p.equippedWeapon;
    this.lastDrawnWeapon = weaponSlots.find(id => id === last) ?? 'pistol';
    p.weaponState = this.weapons[this.lastDrawnWeapon];
    this.events.length = 0;
    this.events.push({ type: 'map_changed', map: this.s.currentMap });
    this.drinkCounts = data.drinkCounts ?? { reina: 0, miyu: 0, karen: 0 };
    this.bindWorld(data.containers);
    this.police.heliRespawnAt = data.heliRespawnAt ?? 0;
    this.police.nextSighting = data.nextSighting ?? 0;
    if (typeof data.bjDealDelay === 'number' && data.bjDealDelay >= 0 && data.bjDealDelay <= 0.62) {
      this.dealDelay = data.bjDealDelay;
    }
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
    if (!item || id === 'none' || this.s.phase !== 'shop' || this.s.currentMap !== 'home' || this.s.raid.active) return fail('隠れ家の闇市場PCを使おう');
    if ((this.s.shopMode === 'garage') !== (item.category === 'vehicle')) return fail('別のショップで購入できます');
    const owned = [...p.ownedTools, ...p.ownedWeapons, ...p.upgrades];
    if (item.requires?.some(required => !owned.includes(required))) return fail('先に必要な装備を購入しよう');
    if (item.maxCharges && (id === 'zip_ties' ? p.zipTieCount : id === 'medkit' ? p.medkitCount : p.smokeCount) >= item.maxCharges)
      return fail('すでに最大数を所持しています');
    if (!item.repeatable && (owned.includes(id) ||
        (id === 'bag_mk2' && p.maxLootWeight >= 85))) return fail('すでに所持しています');
    if (!this.spend(item.price)) return fail('所持金が足りません');
    if (id === 'zip_ties') p.zipTieCount = Math.min(item.maxCharges!, p.maxZipTies, p.zipTieCount + 4);
    else if (id === 'smoke_grenade') p.smokeCount = Math.min(item.maxCharges!, p.maxSmokes, p.smokeCount + 2);
    else if (id === 'medkit') p.medkitCount++;
    else if (id === 'ammo_pack') {
      for (const weapon of p.ownedWeapons) if (weapon !== 'none')
        this.weapons[weapon].reserveAmmo = weaponSpecs[weapon].reserveAmmo;
    } else if (id === 'mini_drill' || id === 'lockpick' || id === 'quiet_drill' || id === 'suppressor') {
      p.ownedTools.push(id);
      if (id === 'suppressor') p.suppressorAttached = true;
    } else if (id === 'smg' || id === 'pistol' || id === 'shotgun' || id === 'rifle') {
      p.ownedWeapons.push(id);
      this.equipWeapon(id);
    } else {
      if (!p.upgrades.includes(id)) p.upgrades.push(id);
      if (id === 'bag_mk2') p.maxLootWeight = 85;
      if (id === 'bag_mk3') p.maxLootWeight = 150;
      if (id === 'armor_vest') p.armor = p.maxArmor;
      if (id === 'car_engine_1') p.carTuning.engineTier = 1;
      if (id === 'car_engine_2') p.carTuning.engineTier = 2;
      if (id === 'car_chassis') p.carTuning.hasChassis = true;
      if (id === 'car_tires') p.carTuning.hasTires = true;
      if (id === 'car_super') Object.assign(p.carTuning, { engineTier: 2, isSupercar: true });
      if (id === 'garage_expand_1' || id === 'garage_expand_2') p.garageTier = id === 'garage_expand_1' ? 1 : 2;
      if (id === 'home_safe') p.hasHomeSafe = true;
      if (id === 'home_safe_mk2') p.hasHomeSafeMk2 = true;
      if (id === 'house_tier_1' || id === 'house_tier_2') p.houseTier = id === 'house_tier_1' ? 1 : 2;
      if (id === 'auto_turret') this.s.raid.hasTurret = true;
      if (id === 'barricade_wood' || id === 'barricade_steel') {
        const raid = this.s.raid;
        raid.barricadeTier = id === 'barricade_wood' ? 1 : 2;
        raid.barricadeHp = raid.barricadeMaxHp = raid.barricadeTier === 1 ? 180 : 520;
      }
      this.syncGate();
      if (item.category === 'business') p.ownedBusinesses.push(id as BusinessId);
      if (item.category === 'vehicle') applyTuning(this.getaway(), p.carTuning);
    }
    this.events.push({ type: 'purchase', itemId: id, name: item.name, price: item.price });
    toast(this.events, '購入完了！ ' + item.name, 'success');
    this.save();
    return { ok: true };
  }

  private getaway() { return this.s.vehicles.find(v => v.kind === 'getaway')!; }

  equipWeapon(weapon: WeaponId) {
    const p = this.s.player;
    if (weapon === p.equippedWeapon || (weapon !== 'none' && !p.ownedWeapons.includes(weapon))) return;
    p.weaponState.reloading = false;
    p.weaponState.reloadProgress = 0;
    p.equippedWeapon = weapon;
    p.isFirstPersonAds = p.isAiming = false;
    // Retain the last weapon's runtime state while holstered, including across saves.
    if (weapon !== 'none') {
      this.lastDrawnWeapon = weapon;
      p.weaponState = this.weapons[weapon];
    }
  }

  toggleHolster() {
    const p = this.s.player;
    if (p.equippedWeapon !== 'none') return this.equipWeapon('none');
    const weapon = p.ownedWeapons.includes(this.lastDrawnWeapon) ? this.lastDrawnWeapon :
      weaponSlots.find(id => p.ownedWeapons.includes(id));
    if (weapon) this.equipWeapon(weapon);
  }

  private spend(amount: number) {
    const p = this.s.player;
    if (p.cash + (p.hasHomeSafe ? p.vaultCash : 0) < amount) return false;
    const carried = Math.min(p.cash, amount);
    p.cash -= carried;
    p.vaultCash -= amount - carried;
    return true;
  }

  openInventory() {
    if (this.s.phase === 'inventory') return this.closeInventory();
    if (this.s.phase !== 'playing') return;
    this.s.phase = 'inventory';
    this.s.inventoryHomeAccess = this.s.currentMap === 'home';
  }

  closeInventory() {
    if (this.s.phase !== 'inventory') return;
    this.s.phase = 'playing';
    this.s.inventoryHomeAccess = false;
  }

  toggleSuppressor() {
    const p = this.s.player;
    if (p.ownedTools.includes('suppressor')) p.suppressorAttached = !p.suppressorAttached;
  }

  useMedkit() {
    const p = this.s.player;
    if (!['playing','inventory'].includes(this.s.phase) || p.medkitCount <= 0 || p.hp >= p.maxHp || p.hp <= 0) return;
    const healed = Math.min(p.maxHp - p.hp, 60);
    p.medkitCount--;
    p.hp += healed;
    this.events.push({ type: 'medkit_used', healed });
  }

  private moveItem(id: string, action: 'drop' | 'stash' | 'take') {
    const p = this.s.player;
    if (this.s.phase !== 'inventory' || (action !== 'drop' && this.s.currentMap !== 'home')) return;
    const source = action === 'take' ? p.homeStash : p.lootBag;
    const index = source.findIndex(item => item.id === id);
    if (index < 0) return;
    if (action === 'take' && source[index].weight + p.lootWeight > p.maxLootWeight)
      return toast(this.events, 'バッグの容量不足！', 'warning');
    const [item] = source.splice(index, 1);
    if (action === 'take') p.lootBag.push(item);
    if (action === 'stash') p.homeStash.push(item);
    weighBag(p);
  }

  dropLootItem(id: string) { this.moveItem(id, 'drop'); }
  stashLootItem(id: string) { this.moveItem(id, 'stash'); }
  takeStashItem(id: string) { this.moveItem(id, 'take'); }

  private transfer(amount: number, deposit: boolean) {
    const p = this.s.player;
    if (this.s.currentMap !== 'home' || !p.hasHomeSafe || !Number.isSafeInteger(amount) || amount <= 0 ||
        amount > (deposit ? p.cash : p.vaultCash)) return;
    p.cash -= deposit ? amount : -amount;
    p.vaultCash += deposit ? amount : -amount;
  }

  depositVault(amount: number) { this.transfer(amount, true); }
  withdrawVault(amount: number) { this.transfer(amount, false); }
  takeContainerSlot(slotId: string) { this.heist.take(slotId); }
  takeAllRevealed() { this.heist.take(); }
  closeContainer() { this.heist.close(); }

  repairBarricade() {
    const r = this.s.raid;
    if (this.s.currentMap !== 'home' || r.active || !r.barricadeTier || r.barricadeHp >= r.barricadeMaxHp) return;
    if (!this.spend(r.barricadeTier === 1 ? 500 : 1500)) return toast(this.events, '所持金が足りません', 'warning');
    r.barricadeHp = r.barricadeMaxHp;
    this.syncGate();
    toast(this.events, 'バリケードを修理しました', 'success');
    this.save();
  }

  closeCasino() {
    if (this.s.phase !== 'casino') return;
    this.finishCasinoRound();
    this.s.phase = 'playing';
    this.save();
  }

  private resetParlor(data?: SaveData) {
    this.parlor = new JugglerEngine(this.s.casino.jugglerMachines, data?.spinClocks);
    this.patrons.clear();
    this.casinoGuests = data?.casinoGuests;
    this.pokerDeck = data?.pokerDeck ?? [];
    this.baccaratShoe = data?.baccaratShoe ?? [];
    this.medalInsertHoldSec = this.insertElapsed = this.opponentCooldown = 0;
  }

  private wager(game: CasinoGameKind, bet: number) {
    const { player: p, casino: c } = this.s;
    if (this.s.phase !== 'casino' || this.s.currentMap !== 'casino' || c.activeGame !== game || c.busy || c.bjActive) return false;
    if (!Number.isSafeInteger(bet) || bet <= 0 || bet > p.cash) {
      c.lastMessage = '所持金の範囲でベットしてください';
      return false;
    }
    p.cash -= bet;
    c.busy = true;
    c.lastDelta = 0;
    c.lastMessage = '';
    return true;
  }

  private casinoAction(action: CasinoState['playerAction'], seconds: number) {
    this.s.casino.playerAction = action;
    this.s.casino.playerActionTimer = seconds;
  }

  private casinoSound(kind: CasinoSound) {
    this.events.push({ type: 'casino_sfx', kind, pos: { ...CASINO_STATIONS[this.s.casino.activeGame].focus } });
  }

  private settle(bet: number, payout: number, label: string, jackpot = false) {
    const { player: p, casino: c } = this.s;
    p.cash += payout;
    const delta = payout - bet;
    c.busy = false;
    this.casinoAction(delta > 0 ? 'celebrate' : delta < 0 ? 'shrug' : 'idle', delta ? 1.6 : 0);
    c.lastDelta = delta;
    c.lastMessage = label + '  ' + (delta >= 0 ? '+' : '−') + '$' + Math.abs(delta).toLocaleString('en-US');
    this.events.push({ type: 'casino_result', game: c.activeGame, delta, jackpot });
    this.save();
  }

  private get seated() {
    const { phase, currentMap, casino: c } = this.s;
    if (phase !== 'casino' || currentMap !== 'casino' || c.activeGame !== 'juggler') return;
    return c.jugglerMachines.find(j => j.id === c.activeJugglerId && !j.occupantNpcId);
  }

  private accessibleMachine(id: string) {
    const { currentMap, phase, casino, player } = this.s;
    if (currentMap !== 'casino') return;
    if (phase === 'casino') return this.seated?.id === id ? this.seated : undefined;
    if (phase === 'playing') return casino.jugglerMachines.find(j => j.id === id &&
      !j.occupantNpcId && distance(j.seatPos, player.pos) <= 2);
  }

  private dispense(j: Machine) {
    j.trayMedals += 1000 / j.denom;
    j.playerOwnedMedals = true;
    sound(j, this.events, 'juggler_sand_dispense');
  }

  jugglerCashIn(amount: 1000 | 10000) {
    const j = this.seated, p = this.s.player;
    if (!j || (amount !== 1000 && amount !== 10000) || p.cash < amount || (amount === 10000 && j.icCardBalance)) return;
    p.cash -= amount;
    if (amount === 1000) this.dispense(j);
    else j.icCardBalance = amount;
    this.save();
  }

  jugglerDispenseMedals() {
    const j = this.seated;
    if (!j || j.icCardBalance < 1000) return;
    j.icCardBalance -= 1000;
    this.dispense(j);
    this.save();
  }

  jugglerEjectCard() {
    const j = this.seated;
    if (!j?.icCardBalance) return;
    this.s.player.icCardBalance += j.icCardBalance;
    j.icCardBalance = 0;
    sound(j, this.events, 'juggler_card_eject');
    this.save();
  }

  jugglerInsertMedalStep() {
    const j = this.seated;
    if (!j || j.credit >= 50) return;
    const pocket = this.s.player.medals;
    if (j.trayMedals) j.trayMedals--;
    else if (pocket[j.denom]) pocket[j.denom]--;
    else return;
    j.credit++;
    j.playerOwnedMedals = true;
    lamps(j);
    sound(j, this.events, 'juggler_medal_in');
  }

  private insertHeld(input: InputState, dt: number) {
    if (input.jugglerInsertPressed) {
      this.jugglerInsertMedalStep();
      this.medalInsertHoldSec = this.insertElapsed = 0;
    }
    if (!input.jugglerInsertHeld) {
      this.medalInsertHoldSec = this.insertElapsed = 0;
      return;
    }
    this.medalInsertHoldSec += dt;
    this.insertElapsed += dt;
    const interval = Math.max(0.11, 0.44 * Math.exp(-this.medalInsertHoldSec * 1.45));
    if (this.insertElapsed >= interval) {
      this.insertElapsed -= interval;
      this.jugglerInsertMedalStep();
    }
  }

  jugglerBet(medals: 1 | 2 | 3) {
    const j = this.seated;
    if (!j) return;
    this.parlor.bet(j, medals, this.events);
    if (j.betMedals) this.save();
  }

  jugglerLever() {
    const j = this.seated;
    if (!j || !this.parlor.pull(j, this.s.elapsedSec, this.events)) return;
    this.s.casino.busy = true;
    this.casinoAction('pull_lever', 0.35);
    this.save();
  }

  jugglerStop(reel: 0 | 1 | 2) {
    const j = this.seated;
    if (!j?.reelSpinning[reel]) return;
    this.parlor.stop(j, reel, this.events);
    this.s.casino.busy = j.phase !== 'idle';
    this.save();
  }

  jugglerEjectCredits() {
    const j = this.seated;
    if (!j || j.phase !== 'idle' || !j.credit) return;
    j.trayMedals += j.credit;
    j.credit = 0;
    j.ejectButtonPress = 1;
    lamps(j);
    sound(j, this.events, 'juggler_eject');
  }

  jugglerTransferTrayToDolubako(id: string) {
    const j = this.accessibleMachine(id);
    if (!j?.trayMedals) return;
    j.dolubakoMedals += j.trayMedals;
    j.trayMedals = 0;
    sound(j, this.events, 'juggler_dolubako');
    this.save();
  }

  private collectMedals(id: string, source: 'dolubakoMedals' | 'trayMedals') {
    const j = this.accessibleMachine(id);
    if (!j || !j[source]) return;
    const p = this.s.player;
    if (source === 'dolubakoMedals') {
      p.dolubakoItems.push({ id: parlorItemId(), denom: j.denom, medals: j.dolubakoMedals });
    } else p.medals[j.denom] += j.trayMedals;
    j[source] = 0;
    if (!j.trayMedals && !j.dolubakoMedals && !j.credit && !j.betMedals && !j.payoutRemaining) j.playerOwnedMedals = false;
    sound(j, this.events, 'juggler_dolubako');
    this.save();
  }

  jugglerPickupDolubako(id: string) { this.collectMedals(id, 'dolubakoMedals'); }
  jugglerCollectTray(id: string) { this.collectMedals(id, 'trayMedals'); }

  jugglerPourDolubakoToTray(dolubakoId: string) {
    const j = this.seated, boxes = this.s.player.dolubakoItems;
    const index = boxes.findIndex(item => item.id === dolubakoId);
    if (!j || index < 0) return;
    if (boxes[index].denom !== j.denom) {
      toast(this.events, 'この台のレートと異なるドル箱です', 'warning');
      return;
    }
    j.trayMedals += boxes.splice(index, 1)[0].medals;
    j.playerOwnedMedals = true;
    sound(j, this.events, 'juggler_dolubako');
    this.save();
  }

  closeExchange() {
    if (!this.s.exchangeMode) return;
    this.s.exchangeMode = null;
    this.s.phase = 'playing';
  }

  countDolubakoToReceipt(dolubakoId?: string) {
    const { player: p, time, phase, exchangeMode } = this.s;
    if (phase !== 'exchange' || exchangeMode !== 'casino_medal_counter') return;
    const items = dolubakoId === undefined ? p.dolubakoItems : p.dolubakoItems.filter(item => item.id === dolubakoId);
    if (!items.length) return;
    const receipts = items.map(({ denom, medals }) => ({
      id: parlorItemId(), denom, medals, value: medals * denom, issuedDay: time.dayCount
    }));
    p.dolubakoItems = dolubakoId === undefined ? [] : p.dolubakoItems.filter(item => item.id !== dolubakoId);
    p.jugglerReceipts.push(...receipts);
    for (const kind of ['juggler_counter_pour', 'juggler_receipt_print'] as const)
      this.events.push({ type: 'casino_sfx', kind, pos: { ...p.pos } });
    this.save();
  }

  private awardPrizes(value: number) {
    const p = this.s.player;
    p.goldPrizesLarge += Math.floor(value / prizeValues.large);
    p.goldPrizesMedium += Math.floor(value % prizeValues.large / prizeValues.medium);
    p.goldPrizesSmall += Math.floor(value % prizeValues.medium / prizeValues.small);
    return value % prizeValues.small;
  }

  exchangeReceiptsForPrizes() {
    const { player: p, phase, exchangeMode } = this.s;
    if (phase !== 'exchange' || exchangeMode !== 'casino_prize') return;
    if (!p.jugglerReceipts.length) {
      if (p.dolubakoItems.length)
        toast(this.events, 'ドル箱は直接交換できません。先にメダル計数機でレシートにしてください', 'warning');
      return;
    }
    const totals = { 20: 0, 100: 0, 500: 0 };
    for (const receipt of p.jugglerReceipts) totals[receipt.denom] += receipt.value;
    for (const d of medalDenoms) p.medals[d] += Math.floor(this.awardPrizes(totals[d]) / d);
    p.jugglerReceipts = [];
    this.save();
  }

  exchangeMedalsForPrizes(denom?: JugglerDenom) {
    if (this.s.exchangeMode !== 'casino_prize' || this.s.phase !== 'exchange') return;
    const { medals } = this.s.player;
    const hundreds = medals[100];
    let value = 0;
    for (const d of medalDenoms) {
      if (denom !== undefined && d !== denom) continue;
      value += medals[d] * d;
      medals[d] = 0;
    }
    const change = this.awardPrizes(value);
    const returnHundreds = denom === 20 ? 0 : Math.min(hundreds, Math.floor(change / 100));
    medals[100] += returnHundreds;
    medals[20] += (change - returnHundreds * 100) / 20;
    this.save();
  }

  exchangePrizesForCash() {
    if (this.s.exchangeMode !== 'tuc_cash' || this.s.phase !== 'exchange') return;
    const p = this.s.player;
    p.cash += p.goldPrizesLarge * prizeValues.large + p.goldPrizesMedium * prizeValues.medium +
      p.goldPrizesSmall * prizeValues.small;
    p.goldPrizesLarge = p.goldPrizesMedium = p.goldPrizesSmall = 0;
    this.save();
  }

  settleIcCard() {
    if (this.s.exchangeMode !== 'ic_settlement' || this.s.phase !== 'settlement') return;
    const p = this.s.player;
    p.cash += p.icCardBalance;
    p.icCardBalance = 0;
    this.save();
  }

  pokerStart(ante: number) {
    if (this.pokerActive() || !this.wager('poker', ante)) return;
    this.pokerDeck = shuffledDeck();
    startPoker(this.s.casino.poker, ante, this.pokerDeck);
    this.s.casino.busy = false;
    this.casinoSound('poker_chip');
    this.save();
  }

  private pokerActive() {
    const c = this.s.casino;
    return this.s.phase === 'casino' && c.activeGame === 'poker' && c.poker.phase !== 'idle' && c.poker.phase !== 'showdown';
  }

  private pokerAction(raise: number, fold = false) {
    if (!this.pokerActive()) return;
    const { casino: { poker }, player } = this.s;
    if (fold) finishPoker(poker, 'player');
    else {
      const amount = poker.callAmount + raise;
      if (!Number.isSafeInteger(amount) || amount > player.cash) return;
      player.cash -= amount;
      this.casinoSound(amount ? 'poker_chip' : 'card_slide');
      advancePoker(poker, this.pokerDeck, raise, player.cash);
    }
    if (poker.phase === 'showdown') this.settle(poker.playerBet, poker.playerBet + poker.lastDelta, poker.resultText);
    else this.save();
  }

  pokerCheckCall() { this.pokerAction(0); }
  pokerRaise(amount: number) {
    if (amount > 0 && amount >= this.s.casino.poker.minRaise) this.pokerAction(amount);
  }
  pokerFold() { this.pokerAction(0, true); }

  baccaratPlay(bet: number, side: BaccaratBetSide) {
    if (!['player','banker','tie'].includes(side) || !this.wager('baccarat', bet)) return;
    dealBaccarat(this.s.casino.baccarat, this.baccaratShoe, bet, side);
    this.casinoSound('baccarat_deal');
    this.save();
  }

  private settleBaccarat() {
    const b = this.s.casino.baccarat;
    finishBaccarat(b);
    this.settle(b.bet, b.bet + b.lastDelta, b.resultText);
  }

  playSlots(bet: number) {
    if (!this.wager('slots', bet)) return;
    const c = this.s.casino;
    const roll = () => {
      const r = Math.random();
      return SLOT_SYMBOLS[r < 0.30 ? 0 : r < 0.56 ? 1 : r < 0.78 ? 2 : r < 0.93 ? 3 : 4];
    };
    c.slotsReels = [roll(), roll(), roll()];
    c.slotsSpinId++;
    c.slotsPhase = 'pulling';
    c.slotsBet = bet;
    c.slotsElapsedSec = c.slotsLeverPull = c.slotsWinGlow = 0;
    c.slotsReelLocked = [false, false, false];
    this.planReels();
    this.casinoAction('pull_lever', 0.65);
    this.casinoSound('lever_pull');
  }

  private planReels() {
    const c = this.s.casino;
    const step = tau / SLOT_DRUM_STOPS;
    this.reels = c.slotsReelAngles.map((angle, i) => {
      const travel = reelTravel(reelLocks[i] - c.slotsElapsedSec);
      const symbol = SLOT_SYMBOLS.findIndex(s => s === c.slotsReels[i]);
      // Choose the repeated stop closest to a 20 rad/s cruise, keeping whole turns unwrapped.
      const repeats = Math.round(((angle + 20 * travel) / step - symbol) / SLOT_SYMBOLS.length);
      const target = (symbol + repeats * SLOT_SYMBOLS.length) * step;
      return { target, speed: travel > 0 ? (target - angle) / travel : 0 };
    });
  }

  private updateSlots(dt: number) {
    const c = this.s.casino;
    const t = c.slotsElapsedSec = Math.min(2.55, c.slotsElapsedSec + dt);
    c.slotsLeverPull = t < 0.35 - 1e-8 ? Math.sin(Math.PI * t / 0.35) : 0;
    if (t >= 0.35 - 1e-8) c.slotsPhase = 'spinning';
    for (const [i, { target, speed }] of this.reels.entries()) {
      if (c.slotsReelLocked[i]) continue;
      const remaining = reelLocks[i] - t;
      if (remaining <= 1e-8) {
        c.slotsReelAngles[i] = target;
        c.slotsReelLocked[i] = true;
        this.casinoSound('reel_stop');
      } else {
        const bounce = remaining < 0.1 ? 0.045 * Math.sin(Math.PI * remaining / 0.1) ** 2 : 0;
        c.slotsReelAngles[i] = target - speed * reelTravel(remaining) + bounce;
      }
    }
    if (!c.slotsReelLocked[2]) return;
    const [a,b,d] = c.slotsReels;
    const mult = a === b && b === d ? (a === '7️⃣' ? 25 : a === '💎' ? 12 : 5) :
      a === b || a === d || b === d ? 2 : 0;
    c.slotsPhase = 'payout';
    c.slotsWinGlow = mult ? 1 : 0;
    if (mult) this.casinoSound('coin_drop');
    this.settle(c.slotsBet, c.slotsBet * mult, mult === 25 ? 'JACKPOT!' : mult ? mult + '倍！' : 'ハズレ', mult === 25);
  }

  playRoulette(bet: number, betType: RouletteBetType) {
    if (!this.wager('roulette', bet)) return;
    const c = this.s.casino;
    const n = Math.floor(Math.random() * EUROPEAN_ROULETTE_WHEEL.length);
    c.rouletteNumber = n;
    c.rouletteColor = n === 0 ? 'green' : redNumbers.has(n) ? 'red' : 'black';
    c.rouletteSpinId++;
    c.roulettePhase = 'spinning';
    c.rouletteElapsedSec = 0;
    c.rouletteBet = bet;
    c.rouletteBetType = betType;
    c.rouletteBallAngle = c.rouletteWheelAngle + 6 * tau;
    c.rouletteBallRadius = 1;
    c.rouletteBallHeight = 0.14;
    this.casinoAction('place_chips', 0.55);
    this.casinoSound('chip_place');
    this.casinoSound('wheel_launch');
  }

  private updateRoulette(dt: number) {
    const c = this.s.casino;
    const prev = c.rouletteElapsedSec;
    if (c.roulettePhase === 'idle' || prev >= 4.2 - 1e-8) {
      c.rouletteWheelAngle = (c.rouletteWheelAngle + dt * 0.45) % tau;
      if (c.rouletteNumber !== null) c.rouletteBallAngle = c.rouletteWheelAngle + pocketAngle(c.rouletteNumber);
      return;
    }
    const t = c.rouletteElapsedSec = Math.min(4.2, prev + dt);
    // Integrate the wheel's linear slowdown exactly, including when fast-forwarding.
    c.rouletteWheelAngle += (t - prev) * (2.4 - (2.4 - 0.95) * (prev + t) / (2 * 4.2));
    const pocket = pocketAngle(c.rouletteNumber!);
    const target = c.rouletteWheelAngle + pocket;
    if (t < 3.5 - 1e-8) {
      // Work in the wheel frame. Relative speed reaches zero at the pocket without an angle wrap.
      const remaining = t < 1.8 ? 2.65 - t : (3.5 - t) ** 2 / (2 * 1.7);
      c.rouletteBallAngle = target + (6 * tau - pocket) * remaining / 2.65;
      if (t < 1.8 - 1e-8) return;
      c.roulettePhase = 'dropping';
      const u = clamp((t - 1.8) / 1.7, 0, 1);
      const inward = u * u * (3 - 2 * u);
      const hop = (u * 4) % 1;
      c.rouletteBallRadius = 1 - 0.42 * inward;
      c.rouletteBallHeight = 0.14 * (1 - inward) + 0.1 * 4 * hop * (1 - hop) * (1 - 0.55 * u);
    } else {
      c.rouletteBallRadius = 0.58;
      c.rouletteBallHeight = 0;
      c.rouletteBallAngle = target;
    }
    for (let i = 0; i < 4; i++) {
      const contact = 1.8 + i * 1.7 / 4;
      if (prev < contact - 1e-8 && t >= contact - 1e-8) this.casinoSound('ball_tick');
    }
    if (prev < 3.5 - 1e-8 && t >= 3.5 - 1e-8) this.casinoSound('ball_drop');
    if (t < 4.1 - 1e-8 || c.roulettePhase === 'settled') return;
    c.roulettePhase = 'settled';
    const n = c.rouletteNumber!, color = c.rouletteColor!, betType = c.rouletteBetType!;
    const wins: Record<RouletteBetType, boolean> = {
      green: n === 0, red: color === 'red', black: color === 'black',
      even: n > 0 && n % 2 === 0, odd: n % 2 === 1,
      low12: n > 0 && n <= 12, mid12: n > 12 && n <= 24, high12: n > 24
    };
    const mult = betType === 'green' ? 14 : betType.endsWith('12') ? 3 : 2;
    this.settle(c.rouletteBet, wins[betType] ? c.rouletteBet * mult : 0, n + ' ' + color.toUpperCase());
  }

  private drawCard(): PlayingCard {
    const c = this.s.casino;
    const deck: PlayingCard[] = [];
    const dealt = [...c.bjDealerHand, ...c.bjPlayerHand];
    for (const suit of ['♠','♥','♦','♣'] as const) {
      ['A','2','3','4','5','6','7','8','9','10','J','Q','K'].forEach((rank, i) => {
        if (!dealt.some(card => card.suit === suit && card.rank === rank))
          deck.push({ rank, suit, value: i === 0 ? 11 : Math.min(10, i + 1) });
      });
    }
    return deck[Math.floor(Math.random() * deck.length)];
  }

  bjStart(bet: number) {
    if (!this.wager('blackjack', bet)) return;
    const c = this.s.casino;
    c.bjBet = bet;
    c.bjActive = true;
    c.bjStatus = 'playing';
    c.bjPhase = 'dealing';
    c.bjDoubled = false;
    c.bjDealerHoleHidden = true;
    c.bjHoleFlipProgress = c.bjDealerReach = 0;
    c.bjPlayerTotal = c.bjDealerTotal = c.bjDealerVisibleTotal = 0;
    c.bjPlayerHand = [];
    c.bjDealerHand = [];
    c.bjPlayerCardAnim = [];
    c.bjDealerCardAnim = [];
    this.dealQueue = [...openingDeal];
    this.dealDelay = 0.36;
    this.casinoAction('place_chips', 0.55);
    this.casinoSound('chip_place');
  }

  private dealCard(to: CardRecipient) {
    const c = this.s.casino;
    const card = this.drawCard();
    if (to === 'player') {
      c.bjPlayerHand.push(card);
      c.bjPlayerCardAnim.push(0);
      c.bjPlayerTotal = handTotal(c.bjPlayerHand);
    } else {
      c.bjDealerHand.push(card);
      c.bjDealerCardAnim.push(0);
      c.bjDealerTotal = handTotal(c.bjDealerHand);
      c.bjDealerVisibleTotal = c.bjDealerHoleHidden ? c.bjDealerHand[0].value : c.bjDealerTotal;
    }
    c.busy = true;
    c.bjDealerReach = 1;
    this.casinoSound('card_slide');
  }

  private canActAtBlackjack() {
    const c = this.s.casino;
    return this.s.phase === 'casino' && c.bjActive && c.bjPhase === 'player_turn' && !c.busy;
  }

  bjHit() {
    if (this.canActAtBlackjack()) this.dealCard('player');
  }

  bjDouble() {
    const { casino: c, player: p } = this.s;
    if (!this.canActAtBlackjack() || c.bjPlayerHand.length !== 2 || p.cash < c.bjBet) return;
    p.cash -= c.bjBet;
    c.bjBet *= 2;
    c.bjDoubled = true;
    this.casinoAction('place_chips', 0.55);
    this.casinoSound('chip_place');
    this.dealCard('player');
  }

  bjStand() {
    if (this.canActAtBlackjack()) this.revealDealer();
  }

  private revealDealer() {
    const c = this.s.casino;
    c.bjPhase = 'dealer_reveal';
    c.busy = true;
    c.lastMessage = '';
    this.casinoSound('card_flip');
  }

  private showHoleCard() {
    const c = this.s.casino;
    c.bjDealerHoleHidden = false;
    c.bjHoleFlipProgress = 1;
    c.bjDealerVisibleTotal = c.bjDealerTotal;
  }

  private dealerShouldDraw() {
    const c = this.s.casino;
    const natural = c.bjPlayerTotal === 21 && c.bjPlayerHand.length === 2;
    return !natural && c.bjPlayerTotal <= 21 && c.bjDealerTotal < 17;
  }

  private settleBlackjack() {
    const c = this.s.casino;
    const score = c.bjPlayerTotal, dealer = c.bjDealerTotal;
    const natural = score === 21 && c.bjPlayerHand.length === 2;
    c.bjActive = false;
    c.bjPhase = 'settled';
    c.bjStatus = score > 21 ? 'lose' : natural && dealer !== 21 ? 'blackjack' :
      dealer > 21 || score > dealer ? 'win' : score === dealer ? 'push' : 'lose';
    const mult = { lose: 0, blackjack: 2.5, win: 2, push: 1 }[c.bjStatus];
    this.settle(c.bjBet, c.bjBet * mult, c.bjStatus.toUpperCase());
  }

  private updateBlackjack(dt: number) {
    const c = this.s.casino;
    if (c.bjPhase === 'dealer_reveal') {
      c.bjHoleFlipProgress += dt / 0.45;
      if (c.bjHoleFlipProgress < 1 - 1e-8) return;
      this.showHoleCard();
      if (!this.dealerShouldDraw()) return this.settleBlackjack();
      c.bjPhase = 'dealer_draw';
      this.dealDelay = 0.62;
      return;
    }

    let flying = false;
    for (const anim of [c.bjPlayerCardAnim, c.bjDealerCardAnim]) {
      const i = anim.length - 1;
      if (i < 0 || anim[i] === 1) continue;
      const progress = anim[i] + dt / 0.34;
      anim[i] = progress >= 1 - 1e-8 ? 1 : progress;
      flying ||= anim[i] < 1;
    }
    // Release intervals exceed flight time. Carry fractional frame time across each release.
    const drawing = c.bjPhase === 'dealer_draw';
    if (this.dealQueue.length || (drawing && this.dealerShouldDraw())) {
      this.dealDelay -= dt;
      if (this.dealDelay <= 1e-8) {
        const to = drawing ? 'dealer' : this.dealQueue.shift()!;
        this.dealCard(to);
        const anim = to === 'player' ? c.bjPlayerCardAnim : c.bjDealerCardAnim;
        anim[anim.length - 1] = Math.max(0, -this.dealDelay / 0.34);
        this.dealDelay += drawing ? 0.62 : 0.36;
      }
      return;
    }
    if (flying) return;
    if (drawing) return this.settleBlackjack();
    if (c.bjPlayerTotal > 21) {
      this.casinoSound('card_flip');
      this.showHoleCard();
      this.settleBlackjack();
    } else if (c.bjPlayerTotal === 21 || c.bjDealerTotal === 21 || c.bjDoubled) {
      this.revealDealer();
    } else {
      c.bjPhase = 'player_turn';
      c.busy = false;
      c.lastMessage = 'ヒット / スタンド / ダブル';
    }
  }

  private finishCasinoRound() {
    const c = this.s.casino;
    const j = this.seated;
    if (j) {
      this.parlor.leave(j, this.events);
      this.jugglerEjectCard();
      j.playerOwnedMedals = !!(j.credit + j.trayMedals + j.dolubakoMedals + j.payoutRemaining);
      c.activeJugglerId = this.s.player.activeJugglerId = null;
      c.busy = false;
      this.medalInsertHoldSec = this.insertElapsed = 0;
    }
    if (this.pokerActive()) this.pokerFold();
    if (c.baccarat.phase === 'dealing') this.settleBaccarat();
    if (c.slotsPhase === 'pulling' || c.slotsPhase === 'spinning') this.updateSlots(2.55);
    if (c.roulettePhase === 'spinning' || c.roulettePhase === 'dropping') this.updateRoulette(4.2);
    if (c.bjActive) {
      for (const to of this.dealQueue) this.dealCard(to);
      this.dealQueue = [];
      this.showHoleCard();
      while (this.dealerShouldDraw()) this.dealCard('dealer');
      c.bjPlayerCardAnim.fill(1);
      c.bjDealerCardAnim.fill(1);
      c.bjDealerReach = 0;
      this.settleBlackjack();
    }
  }

  private patron(n: NpcState) {
    let state = this.patrons.get(n.id);
    if (!state) {
      state = { target: null, nextAction: this.s.elapsedSec + 5 + n.variant * 0.7,
        spinsLeft: 8, stopAt: 0, roam: null };
      this.patrons.set(n.id, state);
    }
    return state;
  }

  private vacate(n: NpcState) {
    const m = this.s.casino.jugglerMachines.find(j => j.id === n.occupiedJugglerId);
    if (m) {
      this.parlor.leave(m, []);
      // The patron takes their own balance with them. Never award it to the next player.
      m.credit = m.trayMedals = m.dolubakoMedals = m.betMedals = 0;
      m.payoutDisplay = m.payoutRemaining = 0;
      m.phase = 'idle';
      m.isReplayBet = false;
      this.parlor.clocks.get(m.id)!.drainSec = 0;
      m.occupantNpcId = null;
      lamps(m);
    }
    n.occupiedJugglerId = null;
    n.animState = 'idle';
    n.moveSpeedRatio = 0;
    Object.assign(this.patron(n), { target: null, nextAction: this.s.elapsedSec + 12,
      roam: { x: -15, y: 0, z: n.pos.z } });
  }

  private playMachine(n: NpcState, m: Machine, state: Patron, now: number) {
    if (m.phase === 'spinning' && now >= state.stopAt) {
      const reel = m.reelSpinning.indexOf(true) as 0 | 1 | 2;
      // Time each press for a reachable bonus symbol, using the same slip logic as the player.
      if (m.pendingBonus) {
        const target = [9, 19, m.pendingBonus === 'reg' ? 18 : 19][reel];
        const base = Math.ceil(m.reelAngles[reel] * 21 / (2 * Math.PI)) % 21;
        if ((target - base + 21) % 21 > 3) return;
      }
      this.parlor.stop(m, reel, this.events);
      state.stopAt = now + 0.32;
      return;
    }
    if (m.phase !== 'idle' || now < state.nextAction) return;
    if (state.spinsLeft <= 0 && !m.gogoLit && !m.pendingBonus && !m.activeBonus) return this.vacate(n);
    if (m.credit < 3) {
      const refill = Math.min(50 - m.credit, m.trayMedals);
      m.credit += refill;
      m.trayMedals -= refill;
      if (m.credit < 3) m.credit = 50;
    }
    this.parlor.bet(m, m.activeBonus ? 2 : m.pendingBonus ? 1 : 3, this.events);
    if (this.parlor.pull(m, now, this.events)) {
      state.spinsLeft--;
      state.stopAt = now + 0.85;
      state.nextAction = now + 4.5 + Math.random() * 1.5;
    }
  }

  private updatePatrons(dt: number) {
    const { player: p, casino: c, npcs, elapsedSec: now } = this.s;
    this.police.beginPatronFrame();
    const guests = npcs.filter(n => n.role === 'civilian' && n.alive && !n.brawlActive);
    for (const m of c.jugglerMachines) {
      this.parlor.update(m, dt, now, this.events);
      if (m.id === c.activeJugglerId) {
        c.busy = m.phase !== 'idle';
        continue;
      }
      if (!m.playerOwnedMedals || m.occupantNpcId || m.phase !== 'idle') continue;
      const count = m.credit + m.trayMedals + m.dolubakoMedals;
      if (!count) { m.playerOwnedMedals = false; continue; }
      if (distance(p.pos, m.pos) <= 5) continue;
      const thief = guests.filter(n => !n.occupiedJugglerId && !n.stolenMedals)
        .sort((a,b) => distance(a.pos,m.pos) - distance(b.pos,m.pos))[0];
      if (!thief) continue;
      thief.stolenMedals = { denom: m.denom, count };
      this.patron(thief).target = null;
      m.credit = m.trayMedals = m.dolubakoMedals = 0;
      m.playerOwnedMedals = false;
      lamps(m);
      toast(this.events, '置いたままのメダルを誰かが持ち去った', 'warning');
      this.saveDelay = 0;
    }
    const available = (m: Machine) => m.id !== c.activeJugglerId && !m.occupantNpcId &&
      !m.playerOwnedMedals && m.phase === 'idle' && distance(p.pos, m.seatPos) > 1.3;
    for (const n of guests) {
      const state = this.patron(n);
      const seated = c.jugglerMachines.find(m => m.id === n.occupiedJugglerId);
      if (seated) {
        this.playMachine(n, seated, state, now);
        continue;
      }
      if (n.stolenMedals) {
        n.animState = 'idle';
        n.moveSpeedRatio = 0;
        continue;
      }
      if (state.target) {
        const m = c.jugglerMachines.find(m => m.id === state.target);
        if (!m || !available(m) || now >= state.nextAction) {
          state.target = null;
          state.nextAction = now + 2;
        } else if (distance(n.pos, m.seatPos) < 0.22) {
          m.occupantNpcId = n.id;
          n.occupiedJugglerId = m.id;
          n.pos = { ...m.seatPos };
          n.yaw = m.seatYaw;
          n.animState = 'seated';
          n.moveSpeedRatio = 0;
          state.target = null;
          state.nextAction = now + 1;
          state.spinsLeft = 4 + Math.floor(Math.random() * 15);
        } else this.police.walkPatron(n, m.seatPos, 1.65, dt);
      } else if (now >= state.nextAction) {
        const open = c.jugglerMachines.filter(m => available(m) &&
          ![...this.patrons.values()].some(other => other.target === m.id));
        if (open.length && Math.random() < 0.68) {
          state.target = open[Math.floor(Math.random() * open.length)].id;
          state.nextAction = now + 36;
          state.roam = null;
        } else {
          state.roam = { x: Math.random() * 34 - 17, y: 0, z: Math.random() * 28 - 13 };
          state.nextAction = now + 5 + Math.random() * 9;
        }
      } else if (state.roam && distance(n.pos, state.roam) > 0.25) {
        this.police.walkPatron(n, state.roam, 1.2, dt);
      } else {
        n.animState = 'idle';
        n.moveSpeedRatio = 0;
      }
    }
    for (const n of npcs) {
      if (n.role !== 'civilian' || n.alive || now < this.patron(n).nextAction) continue;
      n.alive = true;
      n.hp = n.maxHp;
      n.animState = 'idle';
      n.pos = { ...CASINO_LAYOUT.npcSpawns.find(spec => spec.id === n.id)?.pos ?? n.pos };
    }
  }

  closeWantedBoard() {
    if (this.s.phase !== 'wanted_board') return;
    this.s.wantedBoard = null;
    this.s.phase = 'playing';
  }

  girlsBarSelectGirl(id: GirlsBarGirlId) {
    selectGirl(this.s, id);
  }

  girlsBarChoose(id: string) {
    choose(this.s, id, this.events);
  }

  girlsBarOrderDrink(id: GirlsBarDrinkId) {
    const girl = this.s.girlsBar.activeGirlId;
    if (girl && orderDrink(this.s, id, this.drinkCounts[girl], this.events)) {
      this.drinkCounts[girl]++;
      this.save();
    }
  }

  girlsBarInviteAfter() {
    const ending = inviteAfter(this.s);
    if (!ending) return;
    if (ending !== 'take_home_success') {
      this.save();
      return;
    }
    // Resolve this special overnight visit without simulating an unattended raid.
    const { player: p, time, girlsBar, raid } = this.s;
    time.dayCount++;
    this.parlor.rollover(this.s.casino.jugglerMachines);
    this.resetBarDay();
    this.raidRuntime = newRaid();
    Object.assign(raid, { active: false, wave: time.dayCount, raidersAlive: 0, timeLeftSec: 0,
      stolenCashInFlight: 0, turretTargetPos: null });
    this.setHour(7);
    this.morning();
    p.stamina = p.maxStamina = 125;
    p.barBuffRemainingSec = 300;
    this.changeMap('home');
    toast(this.events, girlsBar.endingMessage!, 'success');
  }

  private resetBarDay() {
    this.drinkCounts = { reina: 0, miyu: 0, karen: 0 };
    this.s.girlsBar.visitedToday = { reina: false, miyu: false, karen: false };
  }

  closeGirlsBar() {
    if (this.s.phase !== 'girls_bar') return;
    this.s.phase = 'playing';
    this.save();
  }

  streetConfrontExtort() {
    const n = this.opponent();
    if (!n || this.s.activeConfrontation?.context !== 'street') return;
    const chance = { weak_elder: 0.88, average: 0.52, agile_elder: 0.26, bruiser: 0.04 }[n.archetype];
    if (Math.random() >= chance) return this.startBrawl(n, 'fight');
    const amount = 120 + Math.floor(Math.random() * 331);
    this.credit(amount, false);
    this.police.witnessStreetCrime(6);
    n.alerted = true;
    n.suppressedRemaining = 4;
    n.animState = 'hands_up';
    this.closeConfrontation();
    toast(this.events, '現金を受け取った +$' + amount, 'success');
    this.save();
  }

  closeConfrontation() {
    if (this.s.phase !== 'confront') return;
    this.s.activeConfrontation = null;
    this.s.phase = 'playing';
  }

  private opponent() {
    const { phase, activeConfrontation: dialog, npcs } = this.s;
    if (phase === 'confront' && dialog) return npcs.find(n => n.id === dialog.npcId && n.alive);
  }

  confrontPersuade() {
    const n = this.opponent();
    if (!n || !this.s.activeConfrontation?.persuadeAvailable) return;
    const chance = fighters[n.archetype].persuade * (this.s.activeConfrontation.persuasionDebuffed ? 0.35 : 1);
    if (Math.random() >= chance) return this.startBrawl(n, 'persuade');
    this.vacate(n);
    this.closeConfrontation();
  }

  confrontBribe(amount: number) {
    const n = this.opponent();
    if (!n || !this.s.activeConfrontation?.bribeAvailable) return;
    const m = this.s.casino.jugglerMachines.find(j => j.id === n.occupiedJugglerId);
    const bias = Array.from(n.id).reduce((hash, ch) => (hash * 31 + ch.charCodeAt(0)) % 397, 0);
    const hot = m && (m.gogoLit || m.pendingBonus || m.activeBonus ||
      (m.dataLamp.pekaCount >= 3 && m.dataLamp.totalGames < m.dataLamp.pekaCount * 125));
    const threshold = Math.min(5000, 200 + bias + fighters[n.archetype].hp * 5 + (m?.denom ?? 20) * 4 + (hot ? 1800 : 0));
    if (!Number.isSafeInteger(amount) || amount < threshold || amount > this.s.player.cash)
      return this.startBrawl(n, 'bribe', Number.isSafeInteger(amount) ? Math.max(0, amount) : 0);
    this.s.player.cash -= amount;
    this.vacate(n);
    this.closeConfrontation();
    this.save();
  }

  confrontFight() {
    const n = this.opponent();
    if (n) this.startBrawl(n, n.stolenMedals ? 'thief' : 'fight');
  }

  private startBrawl(n: NpcState, origin: PlayerState['activeBrawlOrigin'], bribe = 0) {
    this.closeConfrontation();
    const p = this.s.player;
    // Reserve the seat until the outcome. A failed challenge must not give
    // the player a free shot at an already established bonus.
    n.animState = 'idle';
    p.activeBrawlNpcId = n.id;
    p.activeBrawlOrigin = origin;
    p.activeBrawlBribeAmount = bribe;
    p.nearbyConfrontNpcId = null;
    p.yaw = yawTo(p.pos, n.pos);
    n.brawlActive = true;
    n.yaw = yawTo(n.pos, p.pos);
    this.opponentCooldown = 0.45;
  }

  private endBrawl(victory: boolean) {
    const { player: p, npcs, time } = this.s;
    const n = npcs.find(actor => actor.id === p.activeBrawlNpcId);
    let fine = 0;
    if (n) {
      if (victory && n.occupiedJugglerId) this.vacate(n);
      n.brawlActive = false;
      n.meleeAnim = 'none';
      n.meleeAnimTimer = n.moveSpeedRatio = 0;
      n.animState = victory ? 'down' : 'idle';
    }
    if (this.s.currentMap === 'city' && n && victory) {
      n.alive = false;
      n.hp = 0;
      const cash = 100 + Math.floor(Math.random() * 501);
      this.credit(cash, false);
      this.police.witnessStreetCrime(8);
      p.activeBrawlNpcId = null;
      p.activeBrawlOrigin = 'none';
      p.activeBrawlBribeAmount = 0;
      this.events.push({ type: 'brawl_result', victory, fine: 0, message: '勝利！ 現金 +$' + cash });
      this.saveDelay = 0;
      return;
    }
    if (victory && n) {
      n.alive = false;
      n.hp = 0;
      this.patron(n).nextAction = this.s.elapsedSec + 15;
      if (n.stolenMedals) {
        p.medals[n.stolenMedals.denom] += n.stolenMedals.count;
        n.stolenMedals = null;
      }
      if (++n.harassWinCount >= 3) {
        fine = Math.floor(p.cash * 0.5);
        this.s.stats.timesBusted++;
      }
    } else {
      fine = p.activeBrawlOrigin === 'bribe' ? Math.min(p.cash, p.activeBrawlBribeAmount * 2) : Math.floor(p.cash * 0.5);
      if (p.activeBrawlOrigin === 'persuade') p.persuasionDebuffUntilDay = time.dayCount + 1;
      p.hp = 50;
      if (n) {
        n.hp = n.maxHp;
        const seat = this.s.casino.jugglerMachines.find(m => m.id === n.occupiedJugglerId);
        if (seat) {
          n.pos = { ...seat.seatPos };
          n.yaw = seat.seatYaw;
          n.animState = 'seated';
        }
      }
    }
    if (!victory || (n && n.harassWinCount >= 3)) {
      p.pos = { ...CASINO_LAYOUT.playerSpawn.pos };
      p.vel = { x: 0, y: 0, z: 0 };
      p.yaw = CASINO_LAYOUT.playerSpawn.yaw;
    }
    p.cash -= fine;
    p.activeBrawlNpcId = null;
    p.activeBrawlOrigin = 'none';
    p.activeBrawlBribeAmount = 0;
    if (!victory) {
      p.meleeAnimTimer = 0;
      p.meleeAnim = 'none';
    }
    const message = !victory ? '敗北。入口に戻された' : n && n.harassWinCount >= 3 ? '警備員に拘束された' : '勝利';
    this.events.push({ type: 'brawl_result', victory, fine, message });
    this.saveDelay = 0;
  }

  private melee(input: InputState, dt: number) {
    const { player: p, npcs, currentMap } = this.s;
    p.meleeAnimTimer = Math.max(0, p.meleeAnimTimer - dt);
    if (p.meleeAnimTimer <= 1e-8) p.meleeAnim = 'none';
    for (const n of npcs) if (n.meleeAnimTimer > 0) {
      n.meleeAnimTimer = Math.max(0, n.meleeAnimTimer - dt);
      if (!n.meleeAnimTimer) {
        n.meleeAnim = 'none';
        if (n.alive) n.animState = 'idle';
      }
    }
    const casino = currentMap === 'casino';
    if ((input.meleePunchPressed || input.meleeKickPressed) && p.meleeAnim === 'none' && !p.inVehicleId) {
      const kick = input.meleeKickPressed;
      p.meleeAnim = kick ? 'kick' : 'punch';
      p.meleeAnimTimer = kick ? 0.62 : 0.38;
      const target = npcs.filter(n => n.alive && !n.seatedInVehicleId && (!casino || n.role === 'civilian') &&
        (!p.activeBrawlNpcId || p.activeBrawlNpcId === n.id) && inCone(p.pos,p.yaw,n.pos,kick ? 2.2 : 1.9,1.1) &&
        hasClearPath(eye(p),elevated(n.pos,1.2),this.boxes,this.open))
        .sort((a,b) => distance(a.pos,p.pos) - distance(b.pos,p.pos))[0];
      this.events.push({ type: 'melee_swing', kind: p.meleeAnim, hit: !!target, pos: { ...p.pos }, fromPlayer: true });
      if (target) {
        if (casino && !p.activeBrawlNpcId) this.startBrawl(target, target.stolenMedals ? 'thief' : 'fight');
        if (currentMap === 'city' && !target.brawlActive) this.police.alert(target.role === 'police' ? 2 : 1, 14);
        target.hp = Math.max(0, target.hp - (kick ? 32 : 20));
        target.meleeAnim = target.animState = 'hurt';
        target.meleeAnimTimer = 0.22;
        if (kick) target.pos = moveCircleSubstepped(target.pos, offset(target.pos, forward(p.yaw), 0.85),
          NPC_RADIUS, 1.8, this.boxes, this.open);
        if (!target.hp) {
          if (casino || target.brawlActive) return this.endBrawl(true);
          target.alive = false;
          target.animState = 'down';
          target.moveSpeedRatio = 0;
          if (target.role === 'police') { this.s.stats.copsDowned++; recordNotoriety(p, 20); }
        }
      }
    }
    if (!p.activeBrawlNpcId) return;
    const n = npcs.find(actor => actor.id === p.activeBrawlNpcId)!;
    if (!n?.alive || n.hp <= 0) return this.endBrawl(true);
    const stats = fighters[n.archetype];
    this.opponentCooldown -= dt;
    if (n.meleeAnimTimer > 0) return;
    n.yaw = yawTo(n.pos, p.pos);
    if (distance(n.pos,p.pos) > 1.45 || !hasClearPath(elevated(n.pos,1.2), eye(p), this.boxes, this.open)) {
      this.police.walkPatron(n, p.pos, stats.speed, dt);
    } else if (this.opponentCooldown <= 1e-8) {
      this.opponentCooldown = stats.cooldown;
      n.meleeAnim = 'punch';
      n.animState = 'melee_punch';
      n.meleeAnimTimer = 0.25;
      n.moveSpeedRatio = 0;
      p.hp = Math.max(0, p.hp - stats.damage);
      this.events.push({ type: 'melee_swing', kind: 'punch', hit: true, pos: { ...n.pos }, fromPlayer: false });
    }
  }

  private updateCasino(dt: number) {
    const c = this.s.casino;
    this.updatePatrons(dt);
    c.poker.dealAnim = Math.min(1, c.poker.dealAnim + dt * 2);
    if (c.baccarat.phase === 'dealing') {
      c.baccarat.dealAnim += dt / 1.2;
      if (c.baccarat.dealAnim >= 1 - 1e-8) this.settleBaccarat();
    }
    c.playerActionTimer = Math.max(0, c.playerActionTimer - dt);
    if (c.playerActionTimer <= 1e-8) this.casinoAction('idle', 0);
    c.slotsWinGlow = Math.max(0, c.slotsWinGlow - dt / 2.5);
    c.bjDealerReach = Math.max(0, c.bjDealerReach - dt / 0.42);
    if (c.slotsPhase === 'pulling' || c.slotsPhase === 'spinning') this.updateSlots(dt);
    if (c.bjActive && c.busy) this.updateBlackjack(dt);
    this.updateRoulette(dt);
  }

  private changeMap(map: MapId, bust?: 'death' | 'surrender') {
    const { player: p, stats, elapsedSec, hasSaveData, settings, time, raid } = this.s;
    const vehicle = this.s.vehicles.find(v => v.id === p.inVehicleId);
    const driving = map === 'city' && !!vehicle;
    if (!bust && map === 'home' && this.s.currentMap === 'city' && vehicle &&
        (vehicle.kind === 'civilian' || vehicle.kind === 'motorcycle')) {
      const bay = HOME_LAYOUT.garageBays.find(b => b.bayIndex > 0 && b.minTier <= p.garageTier &&
        !p.storedVehicles.some(v => v.bayIndex === b.bayIndex));
      if (bay) p.storedVehicles.push({ kind: vehicle.kind, colorHex: vehicle.colorHex ?? 0x64748b, bayIndex: bay.bayIndex });
      else toast(this.events, 'ガレージに空きがないため、車両は保管できません', 'warning');
    }
    this.police.release(0);
    if (bust) {
      stats.timesBusted++;
      this.events.push({ type: 'player_busted', method: bust });
      toast(this.events, '逮捕された！ 戦利品と所持金を没収', 'danger');
    }
    if (!driving && vehicle) setDriver(vehicle, null, this.events);
    const fresh = createInitialWorld(map, settings);
    fresh.girlsBar = this.s.girlsBar;
    fresh.casino.jugglerMachines = this.s.casino.jugglerMachines;
    if (this.s.currentMap === 'casino') this.casinoGuests = this.s.npcs;
    if (map === 'casino' && this.casinoGuests) fresh.npcs = this.casinoGuests;
    Object.assign(fresh.player, {
      garageTier: p.garageTier, storedVehicles: p.storedVehicles, isWantedCriminal: p.isWantedCriminal,
      policeSightings: p.policeSightings, notorietyScore: p.notorietyScore, stamina: p.maxStamina,
      medals: p.medals, dolubakoItems: p.dolubakoItems, jugglerReceipts: p.jugglerReceipts,
      goldPrizesLarge: p.goldPrizesLarge, goldPrizesMedium: p.goldPrizesMedium, goldPrizesSmall: p.goldPrizesSmall,
      icCardBalance: p.icCardBalance, persuasionDebuffUntilDay: p.persuasionDebuffUntilDay,
      cash: bust ? 0 : p.cash, vaultCash: p.vaultCash, homeStash: p.homeStash, hasHomeSafe: p.hasHomeSafe,
      hasHomeSafeMk2: p.hasHomeSafeMk2, houseTier: p.houseTier, ownedBusinesses: p.ownedBusinesses,
      ownedWeapons: p.ownedWeapons, ownedTools: p.ownedTools, upgrades: p.upgrades, maxLootWeight: p.maxLootWeight,
      equippedWeapon: p.equippedWeapon, weaponState: p.weaponState, armor: p.armor, medkitCount: p.medkitCount,
      zipTieCount: p.zipTieCount, smokeCount: p.smokeCount, carTuning: p.carTuning, lastSavedAt: p.lastSavedAt,
      jukeboxPlaying: p.jukeboxPlaying, barBuffRemainingSec: p.barBuffRemainingSec, maxStamina: p.maxStamina,
      suppressorAttached: p.suppressorAttached, lootBag: bust ? [] : p.lootBag
    });
    weighBag(fresh.player);
    if (map === 'city' && this.s.currentMap === 'casino') {
      const spawn = CITY_LAYOUT.casinoPlazaReturn;
      Object.assign(fresh.vehicles[0], { pos: { x: -12, y: 0, z: 115.5 }, yaw: -Math.PI / 2 });
      Object.assign(fresh.player, { pos: { ...spawn.pos }, yaw: spawn.yaw });
    }
    for (const w of Object.values(this.weapons)) {
      w.reloading = false;
      w.reloadProgress = 0;
      if (!w.magAmmo && !w.reserveAmmo) w.magAmmo = w.magSize;
    }
    let car = fresh.vehicles[0];
    if (car) applyTuning(car, p.carTuning);
    if (driving) {
      if (vehicle.storedInHome) {
        fresh.player.storedVehicles = p.storedVehicles.filter(v => 'garage_bay_' + v.bayIndex !== vehicle.id);
        car.pos = { x: -178, y: 0, z: 24.5 };
        car = { ...makeVehicle(vehicle.id, vehicle.kind, CITY_LAYOUT.getawayCarSpawn), colorHex: vehicle.colorHex };
        fresh.vehicles.push(car);
      }
      car.occupantDriverId = 'player';
      car.driver = 'player';
      car.speed = vehicle.speed;
      Object.assign(fresh.player, { inVehicleId: car.id, pos: { ...car.pos }, yaw: car.yaw });
    }
    this.s = { ...fresh, elapsedSec, stats, hasSaveData, time, raid };
    this.events.push({ type: 'map_changed', map });
    this.bindWorld();
    this.save();
  }

  resolveCaught(choice: 'surrender' | 'bribe' | 'fight') {
    const { player: p, caughtOffer: offer } = this.s;
    if (this.s.phase !== 'caught' || !offer) return;
    if (choice === 'surrender') return this.changeMap('home', choice);
    if (choice === 'bribe') {
      if (p.cash < offer.bribeCost) return;
      p.cash -= offer.bribeCost;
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
    const p = this.s.player;
    // The owner can walk through the gate, but it is never a jump platform.
    const walkThroughGate = this.s.currentMap === 'home' && p.grounded && !input.jump && !this.s.raid.active;
    const boxes = walkThroughGate ? playerHomeBoxes : this.boxes;
    const nearest = () => this.s.vehicles.filter(v => (v.kind === 'getaway' || v.kind === 'civilian' || v.kind === 'motorcycle') &&
      distance(v.pos, p.pos) <= 3.5 && hasClearPath(eye(p), elevated(v.pos, 1), boxes, this.open))
      .sort((a,b) => distance(a.pos, p.pos) - distance(b.pos, p.pos))[0];
    const car = p.inVehicleId ? this.s.vehicles.find(v => v.id === p.inVehicleId) : input.vehicleTogglePressed ? nearest() : undefined;
    if (input.vehicleTogglePressed && car && !p.activeBrawlNpcId) {
      if (p.inVehicleId) {
        const exit = findSafeExitPosition(car, this.boxes, this.open, this.s.vehicles);
        if (exit) {
          p.pos = exit;
          p.inVehicleId = null;
          setDriver(car, null, this.events);
          car.speed = car.steerAngle = 0;
          car.boosting = car.drifting = false;
          p.vel = { x: 0, y: 0, z: 0 };
        } else toast(this.events, '降りる場所がない。車を移動しよう', 'warning');
      } else {
        if (car.driver === 'ai') {
          const driver = this.s.npcs.find(n => n.id === car.occupantDriverId);
          if (driver) {
            driver.pos = findSafeExitPosition(car, this.boxes, this.open, this.s.vehicles) ?? { ...p.pos };
            driver.seatedInVehicleId = null;
            driver.assignedVehicleId = undefined;
            driver.animState = 'down';
            driver.alive = false;
            driver.hp = 0;
          }
          this.police.witnessStreetCrime(10);
        }
        p.inVehicleId = car.id;
        setDriver(car, 'player', this.events);
        p.isFirstPersonAds = p.isAiming = p.isCrouching = false;
        p.pitch = 0;
        p.grounded = true;
      }
    }
    if (p.inVehicleId && car) {
      const damage = driveVehicle(car, input, dt, boxes, this.open, impact => this.shatter(impact, 'getaway'), this.police.onVehicleMove);
      if (damage) damagePlayer(p, damage, 'crash', this.events);
      p.pos = { ...car.pos };
      p.yaw = car.yaw;
      p.vel = offset({ x: 0, y: 0, z: 0 }, forward(car.yaw), car.speed);
      p.moveSpeedRatio = 0;
    } else {
      p.yaw = wrap(p.yaw + input.lookDeltaYaw);
      p.pitch = clamp(p.pitch + input.lookDeltaPitch, -1.22, 1.22);
      if (input.weaponSlotPressed) this.equipWeapon(weaponSlots[input.weaponSlotPressed - 1]);
      if (input.firstPersonTogglePressed && (p.equippedWeapon === 'smg' || p.equippedWeapon === 'rifle')) p.isFirstPersonAds = !p.isFirstPersonAds;
      p.isAiming = p.equippedWeapon !== 'none' && (input.aimHeld || p.isFirstPersonAds);
      p.isCrouching = input.crouch;
      const magnitude = Math.hypot(input.forward, input.right);
      if (p.stamina > 20) this.exhausted = false;
      const sprint = input.sprint && magnitude > 0 && !p.isAiming && !p.isCrouching && !this.exhausted;
      p.stamina = clamp(p.stamina + dt * (sprint ? -14 : 19 * p.maxStamina / 100), 0, p.maxStamina);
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
      const headHeight = p.isCrouching ? 1.25 : 1.8;
      const layout = this.s.currentMap === 'home' ? HOME_LAYOUT : this.s.currentMap === 'casino' ? CASINO_LAYOUT : CITY_LAYOUT;
      let floor = 0, ceiling = Infinity;
      for (const b of layout.enterableBuildings) {
        if (next.x >= b.bounds.minX - PLAYER_RADIUS && next.x <= b.bounds.maxX + PLAYER_RADIUS &&
            next.z >= b.bounds.minZ - PLAYER_RADIUS && next.z <= b.bounds.maxZ + PLAYER_RADIUS)
          ceiling = Math.min(ceiling, b.height - 0.15);
      }
      for (const b of boxes) {
        if (b.tag !== 'prop' || (b.dynamicId && this.open.has(b.dynamicId)) ||
            (next.x - clamp(next.x, b.minX, b.maxX)) ** 2 +
            (next.z - clamp(next.z, b.minZ, b.maxZ)) ** 2 >= PLAYER_RADIUS ** 2) continue;
        if (p.pos.y >= b.maxY && b.maxY + headHeight <= ceiling) floor = Math.max(floor, b.maxY);
        if (p.pos.y + headHeight <= b.minY) ceiling = Math.min(ceiling, b.minY);
      }
      if (next.y + headHeight > ceiling) {
        next.y = ceiling - headHeight;
        p.vel.y = Math.min(0, p.vel.y);
      }
      p.grounded = next.y <= floor;
      if (p.grounded) { next.y = floor; p.vel.y = 0; }
      const moved = moveCircleSubstepped(p.pos, next, PLAYER_RADIUS, headHeight, boxes, this.open);
      let separated = resolveCircleVehicles(moved, PLAYER_RADIUS, this.s.vehicles);
      if (this.s.phase !== 'casino') for (const n of this.s.npcs) {
        if (n.alive && !n.seatedInVehicleId) separated = separateCircle(separated, n.pos, PLAYER_RADIUS + NPC_RADIUS);
      }
      const resolved = separated === moved ? resolveCircleAABB(moved, PLAYER_RADIUS, headHeight, boxes, this.open) :
        moveCircleSubstepped(moved, separated, PLAYER_RADIUS, headHeight, boxes, this.open);
      p.moveSpeedRatio = Math.min(1, distance(resolved, p.pos) / (8.6 * dt));
      p.pos = resolved;
    }
    p.activeBuildingId = getBuildingAt(p.pos.x, p.pos.z, this.s.currentMap);
    const nearby = !p.inVehicleId && !p.activeBrawlNpcId && nearest();
    this.s.vehiclePrompt = p.inVehicleId ? '[F] 降りる' : !nearby ? null :
      nearby.kind === 'getaway' ? '[F] 逃走車に乗る' : '[F] ' + (nearby.kind === 'motorcycle' ? 'バイク' : '車') +
        (nearby.driver === 'ai' ? 'を奪う' : 'に乗る');
  }

  private shoot() {
    const { player: p, cameras, npcs, camera } = this.s;
    if (p.equippedWeapon === 'none') return;
    const reach = weaponSpecs[p.equippedWeapon].range;
    const boxes = this.boxes, suppressed = p.suppressorAttached;
    this.police.noise(p.pos, suppressed ? 7 : 48, 13, suppressed);
    const origin = eye(p), view = forward(p.yaw, p.pitch);
    // Pick the target under the reticle, then trace again from eye height so
    // the player cannot fire through cover using the shoulder offset.
    const obstruction = raycastAABB(camera.pos, view, reach, boxes, this.open);
    let target = obstruction?.point ?? offset(camera.pos, view, reach), best = obstruction?.t ?? reach;
    const consider = (center: Vec3, radius: number) => {
      const t = sphereHit(camera.pos, view, center, radius);
      if (t < best) { best = t; target = center; }
    };
    if (this.s.helicopter?.active) consider(this.s.helicopter.pos, 3.2);
    for (const c of cameras) if (!c.disabled) consider(c.pos, 0.46);
    for (const n of npcs) if (n.alive) {
      consider(elevated(n.pos, 1.52), 0.34);
      consider(elevated(n.pos, 0.95), 0.48);
    }
    const dir = direction(origin, target);
    this.traceShot(origin, dir, reach);
    if (p.equippedWeapon === 'shotgun') {
      const yaw = Math.atan2(-dir.x, -dir.z), pitch = Math.asin(dir.y);
      const angle = Math.random() * Math.PI / 2;
      for (let i = 0; i < 4; i++) {
        const a = angle + i * Math.PI / 2;
        this.traceShot(origin, forward(yaw + Math.cos(a) * 0.058, pitch + Math.sin(a) * 0.058), reach);
      }
    }
  }

  private traceShot(origin: Vec3, dir: Vec3, reach: number) {
    const { player: p, cameras, npcs, stats, smokeClouds } = this.s;
    if (p.equippedWeapon === 'none') return;
    const boxes = this.boxes, suppressed = p.suppressorAttached;
    const wall = raycastAABB(origin, dir, reach, boxes, this.open);
    let range = wall?.t ?? reach;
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
    const heli = this.s.helicopter;
    const heliRange = heli?.active && !p.activeBuildingId ? sphereHit(origin, dir, heli.pos, 3.2) : Infinity;
    const hitHeli = heliRange < range;
    if (hitHeli) range = heliRange;
    if (this.s.currentMap === 'city' && (!suppressed || p.isMasked || hitNpc || hitHeli)) p.isCriminal = true;
    const endPos = offset(origin, dir, range);
    this.events.push({ type: 'gunshot', pos: origin, dir, endPos, weapon: p.equippedWeapon, fromPlayer: true, suppressed });
    if (hitHeli && heli) {
      heli.hp = Math.max(0, heli.hp - weaponSpecs[p.equippedWeapon].damage);
    } else if (hitCamera) {
      hitCamera.disabled = true;
      hitCamera.alertLevel = 0;
      stats.camerasDisabled++;
      toast(this.events, '監視カメラを破壊！', 'success');
    } else if (hitNpc) {
      const stealth = suppressed && (hitNpc.role === 'clerk' || hitNpc.role === 'civilian');
      const dmg = stealth && p.equippedWeapon === 'pistol' ? 100 :
        stealth && p.equippedWeapon === 'smg' ? 52 : weaponSpecs[p.equippedWeapon].damage;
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
        if (hitNpc.role === 'police') { stats.copsDowned++; recordNotoriety(p, 20); }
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
    if (range < reach) this.events.push({ type: 'hit_spark', pos: endPos,
      normal: wall && range === wall.t ? wall.normal : direction(endPos, origin) });
  }

  private weapon(input: InputState, dt: number) {
    const p = this.s.player, w = p.weaponState;
    this.fireDelay = Math.max(0, this.fireDelay - dt);
    if (this.s.currentMap === 'casino') {
      if (input.firePressed || (input.fireHeld && !this.fireDelay)) {
        toast(this.events, 'カジノ内では銃器禁止！ 拳と蹴りで戦え', 'warning');
        this.fireDelay = 1.5;
      }
      return;
    }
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
      this.fireDelay = weaponSpecs[p.equippedWeapon].delay;
      this.shoot();
    }
  }

  private credit(amount: number, protectedIncome: boolean) {
    const { player: p, stats } = this.s;
    if (protectedIncome && p.hasHomeSafe) p.vaultCash += amount;
    else p.cash += amount;
    stats.totalCashEarned += amount;
    updateRank(stats);
  }

  private morning() {
    const { player: p, time } = this.s;
    const amount = p.ownedBusinesses.reduce((sum, id) => sum + income[id], 0);
    if (!amount) return;
    this.credit(amount, true);
    const car = this.getaway();
    if (car && p.ownedBusinesses.includes('biz_auto')) car.hp = car.maxHp;
    this.events.push({ type: 'income_paid', amount, day: time.dayCount });
    toast(this.events, '事業収入 +$' + amount.toLocaleString('en-US'), 'success');
    this.saveDelay = 0;
  }

  private setHour(hour: number) {
    const t = this.s.time;
    const minutes = Math.floor(hour * 60 + 1e-7);
    t.hour = hour;
    t.formatted = [Math.floor(minutes / 60), minutes % 60].map(v => String(v).padStart(2, '0')).join(':');
    t.hoursUntilRaid = 24 - hour;
    t.isNight = hour >= 19 - 1e-9 || hour < 6 - 1e-9;
  }

  private advanceClock(hours: number) {
    const { time, player: p } = this.s;
    const toMidnight = 24 - time.hour;
    const crossesMidnight = hours >= toMidnight - 1e-9;
    const elapsed = crossesMidnight && this.s.currentMap === 'home' ? toMidnight : hours;
    if (p.barBuffRemainingSec > 0) {
      p.barBuffRemainingSec = Math.max(0, p.barBuffRemainingSec - elapsed * secondsPerHour);
      if (p.barBuffRemainingSec < 1e-8) {
        p.maxStamina = 100;
        p.stamina = Math.min(100, p.stamina);
        p.barBuffRemainingSec = 0;
      }
    }
    if (time.hour < 6 - 1e-9 && time.hour + elapsed >= 6 - 1e-9) this.morning();
    if (!crossesMidnight) return this.setHour(time.hour + hours);
    time.dayCount++;
    this.resetBarDay();
    this.parlor.rollover(this.s.casino.jugglerMachines);
    this.setHour(Math.max(0, elapsed - toMidnight));
    this.midnight();
  }

  sleepToHour(hour: number) {
    const { time, raid, currentMap, player } = this.s;
    if (currentMap !== 'home' || raid.active || !Number.isFinite(hour) || hour < 0 || hour >= 24 ||
        !['playing', 'inventory'].includes(this.s.phase)) return;
    this.closeInventory();
    const hours = hour > time.hour + 1e-9 ? hour - time.hour : 24 - time.hour + hour;
    player.stamina = player.maxStamina;
    this.advanceClock(hours);
    if (raid.active && hour > 0) this.raidRuntime.wakeHour = hour;
    this.save();
  }

  private midnight() {
    const { player: p, time, raid: r, currentMap } = this.s;
    this.raidRuntime = newRaid();
    r.wave = time.dayCount;
    r.hasTurret ||= p.upgrades.includes('auto_turret');
    this.saveDelay = 0;
    if (currentMap !== 'home') {
      const tier = r.barricadeHp > 0 ? r.barricadeTier : 0;
      const sensor = p.upgrades.includes('alarm_sensor');
      const strength = tier + Number(r.hasTurret) + Number(sensor);
      const victory = strength >= 2;
      const stolen = Math.floor(p.vaultCash * (victory ? 0 : strength ? 0.10 : 0.25));
      p.vaultCash -= stolen;
      if (!strength) p.homeStash.pop();
      if (strength < 3) r.barricadeHp = Math.max(0, r.barricadeHp - (victory ? 90 : 180));
      this.finishRaid(victory, stolen);
      return;
    }
    this.syncGate();
    r.active = true;
    r.raidersTotal = r.raidersAlive = Math.min(HOME_LAYOUT.raiderSpawns.length, 2 + r.wave);
    r.timeLeftSec = 65;
    r.stolenCashInFlight = 0;
    r.lastSummary = null;
    for (const [i, pos] of HOME_LAYOUT.raiderSpawns.slice(0, r.raidersTotal).entries()) {
      const id = 'raider_' + i;
      this.s.npcs.push(makeNpc({ role: 'raider', id, pos, yaw: 0 }, i));
      this.raidRuntime.paths[id] = { stage: 0, cooldown: 1 + i * 0.25 };
    }
    this.events.push({ type: 'raid_started', wave: r.wave, raiderCount: r.raidersTotal });
    toast(this.events, '深夜襲撃！ おうちを守れ！', 'danger');
  }

  private finishRaid(victory: boolean, stolenCash: number) {
    const { raid: r, stats, player: p } = this.s;
    const live = r.active;
    const reward = victory && live ? 2000 + r.wave * 800 : 0;
    if (victory) {
      stats.raidsSurvived++;
      this.credit(reward, false);
      if (live) recoverHaul(this.s, this.raidRuntime);
    }
    r.active = false;
    r.turretTargetPos = null;
    r.raidersAlive = r.stolenCashInFlight = r.timeLeftSec = 0;
    if (live) this.s.npcs = this.s.npcs.filter(n => n.role !== 'raider');
    r.lastSummary = victory ? '防衛成功！' + (reward ? ' +$' + reward.toLocaleString('en-US') : '') :
      '襲撃被害 −$' + stolenCash.toLocaleString('en-US');
    this.events.push({ type: 'raid_ended', victory, reward, stolenCash });
    toast(this.events, r.lastSummary, victory ? 'success' : 'danger');
    const wake = this.raidRuntime.wakeHour;
    this.raidRuntime = newRaid();
    if (live && p.hp <= 0) {
      p.hp = p.maxHp;
      if (p.inVehicleId) setDriver(this.s.vehicles.find(v => v.id === p.inVehicleId)!, null, this.events);
      p.inVehicleId = null;
      p.pos = { ...HOME_LAYOUT.playerSpawn.pos };
      p.vel = { x: 0, y: 0, z: 0 };
      this.advanceClock(6 - this.s.time.hour);
    } else if (live && wake !== null && wake > this.s.time.hour) {
      this.advanceClock(wake - this.s.time.hour);
    }
    this.saveDelay = 0;
  }

  private updateRaid(dt: number) {
    const { player: p, raid: r } = this.s;
    const runtime = this.raidRuntime;
    if (p.hp > 0) updateRaiders(this.s, runtime, dt, this.boxes, this.open, this.events);
    r.timeLeftSec -= dt;
    if (p.hp <= 0) {
      let loss = r.stolenCashInFlight + runtime.escapedCash;
      if (!runtime.carrier) {
        loss = Math.floor(p.vaultCash * (p.hasHomeSafeMk2 ? 0.15 : 0.35));
        p.vaultCash -= loss;
        if (!loss) p.homeStash.pop();
      }
      this.finishRaid(false, loss);
    } else if (!r.raidersAlive || r.timeLeftSec <= 1e-8) {
      this.finishRaid(!runtime.escaped || r.timeLeftSec <= 1e-8, runtime.escapedCash);
    }
  }

  private knockout() {
    if (this.s.currentMap === 'casino') return this.endBrawl(false);
    if (this.s.raid.active) return this.updateRaid(0);
    this.changeMap('home', this.s.currentMap === 'city' ? 'death' : undefined);
  }

  private play(input: InputState, dt: number, raidWasActive: boolean) {
    const { player: p, raid } = this.s;
    if (p.hp <= 0) return this.knockout();
    recordNotoriety(p, 0);
    for (const car of this.s.vehicles) car.doorOpenProgress = Math.max(0, car.doorOpenProgress - dt * 1.8);
    const cashBefore = p.cash;
    if (this.s.phase === 'looting' && (input.forward || input.right)) {
      this.closeContainer();
      input = { ...input, interactHeld: false, interactPressed: false };
    }
    if (this.s.phase === 'looting') {
      this.heist.tools(input, dt);
      this.heist.search(dt);
      this.s.camera = updateCamera(this.s, dt, cameraBoxes[this.s.currentMap], this.open);
    } else {
      this.move(input, dt);
      if (p.hp <= 0) return this.knockout();
      this.heist.tools(input, dt);
      if (input.suppressorTogglePressed) this.toggleSuppressor();
      if (input.maskTogglePressed) this.heist.toggleMask();
      if (input.medkitPressed) this.useMedkit();
      this.s.camera = updateCamera(this.s, dt, cameraBoxes[this.s.currentMap], this.open);
      this.weapon(input, dt);
      this.melee(input, dt);
      if (p.hp <= 0) return this.knockout();
      const destination = this.heist.interact(input, dt);
      if (destination) return this.changeMap(destination);
      if (this.s.phase === 'casino') this.s.camera = updateCamera(this.s, dt, cameraBoxes.casino, this.open);
    }
    if (this.s.phase === 'playing' || this.s.phase === 'looting') {
      this.police.update(dt, this.heist.surveillance(dt));
      if (raid.active && raidWasActive) this.updateRaid(dt);
    }
    if (p.hp <= 0) return this.knockout();
    if (cashBefore !== p.cash) this.saveDelay = 0;
    let impulse = 0;
    for (const e of this.events) {
      if (e.type === 'gunshot' && e.fromPlayer) impulse += e.weapon === 'shotgun' ? 0.025 : 0.065;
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
      if (['playing','title','looting','casino'].includes(this.s.phase)) this.s.elapsedSec += dt;
      if (this.s.phase === 'title') this.s.camera = updateCamera(this.s, dt, cameraBoxes[this.s.currentMap], this.open);
      else if (this.s.phase === 'caught' && this.s.caughtOffer) {
        this.s.caughtOffer.timeRemainingSec -= dt;
        if (this.s.caughtOffer.timeRemainingSec <= 1e-8) this.resolveCaught('surrender');
      } else if (this.s.phase === 'playing' || this.s.phase === 'looting' || this.s.phase === 'casino') {
        const wasActive = this.s.raid.active;
        this.advanceClock(dt / secondsPerHour);
        if (this.s.currentMap === 'casino') this.updateCasino(dt);
        if (this.s.phase === 'casino') {
          if (this.seated) this.insertHeld(input, dt);
          this.saveDelay -= dt;
          this.s.camera = updateCamera(this.s, dt, cameraBoxes.casino, this.open);
          if (this.saveDelay <= 0) this.save();
        } else this.play(input, dt, wasActive);
      }
    }
    return this.events.splice(0);
  }
}

export function createGameSimulation(): IGameSimulation { return new GameSimulation(); }
