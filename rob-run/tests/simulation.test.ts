import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_KEYBINDS, JUGGLER_REELS, JUGGLER_REEL_STOPS, CASINO_STATIONS, EUROPEAN_ROULETTE_WHEEL, SLOT_DRUM_STOPS, SLOT_SYMBOLS,
  SHOP_CATALOG, type AABB, type GameEvent, type JugglerFlag, type GameSnapshot, type InputState, type Vec3 } from '../src/types/contracts';
import { buildStaticColliders, CASINO_LAYOUT, CITY_LAYOUT, HOME_LAYOUT, getBuildingAt } from '../src/world/cityLayout';
import { distance, elevated, forward, hasLineOfSight, moveCircleSubstepped, offset, rayIntersectsSmoke, raycastAABB, resolveCircleAABB, yawTo } from '../src/engine/physics';
import { applyTuning, driveVehicle, findSafeExitPosition, makeVehicle, resolveCircleVehicles, resolveVehicleCollisions, vehicleSpecs } from '../src/engine/vehiclePhysics';
import { eye, updateCamera } from '../src/engine/cameraRig';
import { createGameSimulation, createInitialWorld, GameSimulation } from '../src/simulation/gameSimulation';
import { createInitialJuggler, drawJugglerFlag, JugglerEngine } from '../src/simulation/jugglerEngine';
import { evaluatePokerHand, shuffledDeck } from '../src/simulation/pokerEngine';
import { bankerDraws, dealBaccarat, finishBaccarat, newBaccarat } from '../src/simulation/baccaratEngine';
import { readSave, updateRank } from '../src/simulation/heistSystems';

const idle: InputState = {
  forward: 0, right: 0, sprint: false, crouch: false, jump: false, handbrake: false,
  interactHeld: false, interactPressed: false, vehicleTogglePressed: false, maskTogglePressed: false,
  shoutPressed: false, subduePressed: false, suppressorTogglePressed: false, smokePressed: false, medkitPressed: false,
  fireHeld: false, firePressed: false, aimHeld: false, reloadPressed: false, firstPersonTogglePressed: false,
  meleePunchPressed: false, meleeKickPressed: false, jugglerInsertHeld: false, jugglerInsertPressed: false,
  weaponSlotPressed: null, lookDeltaYaw: 0, lookDeltaPitch: 0
};
const boxes = buildStaticColliders();
const closed = new Set<string>();
const pos = (x: number, z: number, y = 0) => ({ x, y, z });
const frame = (g: GameSimulation, input: Partial<InputState> = {}) => g.step(0.05, { ...idle, ...input });
function run(g: GameSimulation, seconds: number, input: Partial<InputState> = {}) {
  const events: GameEvent[] = [];
  for (let i = 0; i < Math.round(seconds * 20); i++) events.push(...frame(g, input));
  return events;
}

// A live fixture for arranging scenarios. The public factory only exposes snapshots.
function scenario(at: Vec3, yaw = 0, police = false, map: GameSnapshot['currentMap'] = 'city') {
  const s = createInitialWorld(map);
  Object.assign(s.player, { pos: at, yaw });
  if (!police && map === 'city') {
    s.npcs = s.npcs.filter(n => n.role === 'clerk');
    s.vehicles = [s.vehicles[0]];
  }
  const g = new GameSimulation(s);
  return { s, g, p: s.player };
}
function loot(s: GameSnapshot, value = 1200, weight = 6) {
  Object.assign(s.player, { lootBag: [{ id: 'goods', rarity: 'common', nodeId: 'store_goods_1', value, weight, name: '商品', category: 'consumables' }],
    lootWeight: weight, lootValue: value, isCriminal: true });
}

beforeEach(() => vi.stubGlobal('localStorage', undefined));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('world physics', () => {
  it.each([...HOME_LAYOUT.enterableBuildings, ...CITY_LAYOUT.enterableBuildings])('walks through $id door and stops at the adjacent wall', b => {
    const map = b.id === 'home_house' ? 'home' : 'city';
    const yaw = b.doorFacing === 'W' ? -Math.PI / 2 : b.doorFacing === 'N' ? Math.PI : 0;
    const start = offset(b.doorCenter, forward(yaw), -2.5);
    const { g, p } = scenario(start, yaw, false, map);
    run(g, 1, { forward: 1 });
    expect(p.activeBuildingId).toBe(b.id);
    p.pos = offset(start, forward(yaw + Math.PI / 2), 5);
    run(g, 1, { forward: 1 });
    expect(getBuildingAt(p.pos.x, p.pos.z, map)).toBeNull();
    expect(distance(p.pos, start)).toBeLessThan(5.5);
  });

  it('slides, honors height and returns the nearest ray face and dynamic tags', () => {
    expect(resolveCircleAABB(pos(-112, 52, 5), 0.4, 1.7, boxes, closed)).toEqual(pos(-112, 52, 5));
    const { p, g } = scenario(pos(-94, 64));
    run(g, 0.8, { forward: 1, right: -1 });
    expect(p.pos.z).toBeCloseTo(62.64);
    expect(p.pos.x).toBeLessThan(-96);
    const origin = pos(0, -119, 1.5);
    const hit = raycastAABB(origin, forward(0), 20, boxes, closed);
    expect(hit?.t).toBeCloseTo(2.625);
    expect(hit).toMatchObject({
      tag: 'vault_door', buildingId: 'bank', dynamicId: 'bank_vault_door', normal: pos(0, 1)
    });
    expect(raycastAABB(origin, forward(0), 20, boxes, new Set(['bank_vault_door']))?.tag).toBe('wall');
  });

  it('keeps vault sealed until automatic drilling, one jam and a new tap', () => {
    const { s, g, p } = scenario(pos(0, -119));
    p.isMasked = true;
    const door = s.nodes.find(n => n.type === 'vault_door')!;
    run(g, 1, { forward: 1 });
    expect(p.pos.z).toBeGreaterThan(-122);
    expect(s.activeInteraction?.blockedReason).toContain('ミニドリル');
    p.ownedTools.push('mini_drill');
    frame(g, { interactPressed: true });
    const events = run(g, 7.1, { interactHeld: true });
    expect(events.filter(e => e.type === 'drill_jam')).toHaveLength(1);
    expect(events.filter(e => e.type === 'drill_sparks').length).toBeGreaterThan(100);
    expect(door).toMatchObject({ status: 'jammed', progress: 0.55 });
    frame(g, { interactPressed: true });
    const finish = run(g, 5.4);
    expect(finish.filter(e => e.type === 'vault_open')).toHaveLength(1);
    expect(door.status).toBe('looted');
    expect(s.camera.shake).toBeGreaterThan(0);
    run(g, 1, { forward: 1 });
    expect(p.pos.z).toBeLessThan(-124);
  });
});

describe('continuous collision and contact resolution', () => {
  const wall: AABB = { minX: -5, maxX: 5, minZ: -0.45, maxZ: 0, minY: 0, maxY: 5, tag: 'wall' };

  it.each(['wall', 'glass', 'back_door', 'vault_door', 'building', 'boundary'] as const)(
    'sweeps a fast circle against a thin %s and respects openings', tag => {
      const solids = [{ ...wall, tag, dynamicId: 'opening', minZ: -0.01 }];
      const start = pos(0, 2), end = pos(0, -2);
      expect(moveCircleSubstepped(start, end, 0.04, 1.8, solids, closed, 5).z).toBeCloseTo(0.04);
      expect(moveCircleSubstepped(start, end, 0.39, 1.8, solids, new Set(['opening'])).z).toBeCloseTo(-2);
    });

  it('slides into a tight corner without changing sides or jittering', () => {
    const side = { ...wall, minX: -0.45, maxX: 0, minZ: -1, maxZ: 5 };
    const corner = [wall, side];
    let at = pos(4, 3);
    for (let i = 0; i < 10; i++) {
      at = moveCircleSubstepped(at, pos(-6, -8), 0.39, 1.8, corner, closed);
      expect(at.x).toBeCloseTo(0.39);
      expect(at.z).toBeCloseTo(0.39);
    }
  });

  it.each(['getaway', 'police', 'civilian'] as const)('blocks walking into a parked %s and a moving bumper', kind => {
    const { s, p, g } = scenario(pos(0, 24));
    const car = makeVehicle('test', kind, { pos: pos(0, 20), yaw: 0 });
    s.npcs = [];
    s.vehicles = [car];
    run(g, 0.75, { forward: 1, sprint: true });
    expect(p.pos.z).toBeCloseTo(car.pos.z + 2.62);
    car.speed = -6;
    frame(g, { forward: 1 });
    expect(p.pos.z).toBeGreaterThan(22.7);
    expect(p.pos.z - car.pos.z).toBeCloseTo(2.62);
    expect(p.hp).toBe(100);
  });

  it('prevents exiting into another hull and resolves a disc seam without losing height', () => {
    const car = makeVehicle('car', 'getaway', { pos: pos(0, 0), yaw: 0 });
    const neighbor = makeVehicle('other', 'police', { pos: pos(-2.5, 0), yaw: 0 });
    expect(findSafeExitPosition(car, [], closed, [car, neighbor])).toEqual(pos(1.9, 0));
    const center = pos(0, 0.575, 0.2);
    const out = resolveCircleVehicles(center, 0.39, [car]);
    expect(out.y).toBe(center.y);
    for (const z of [-1.15, 0, 1.15]) expect(distance(out, pos(0, z))).toBeGreaterThanOrEqual(1.47 - 1e-8);
    expect(resolveCircleVehicles(center, 0.39, [car], car.id)).toEqual(center);
  });

  it.each(['fence_van','fence_booth','palm','lamp','bench','casino_pillar','signal','bollard','planter','gate_pylon'])(
    'stops a sprint at the face of a %s', kind => {
      const prop = CITY_LAYOUT.exteriorProps.find(v => v.kind === kind)!;
      const face = prop.pos.z + prop.size.z / 2;
      const { g, p, s } = scenario(pos(prop.pos.x, face + 1.2));
      // The extraction zone overlaps the pylons and would unload the city.
      s.nodes = s.nodes.filter(n => n.type !== 'extract_gate');
      run(g, 0.55, { forward: 1, sprint: true });
      expect(p.pos.z).toBeCloseTo(face + 0.39);
    });

  it.each(HOME_LAYOUT.dynamicProps)('activates $upgradeId on purchase and on reload', prop => {
    mockStorage();
    const safe = prop.upgradeId.startsWith('home_safe');
    const x = (prop.minX + prop.maxX) / 2, z = (prop.minZ + prop.maxZ) / 2;
    const start = safe ? pos(prop.maxX + 1.2, z) : pos(x, prop.maxZ + 1.2);
    const { g, p, s } = scenario(start, safe ? Math.PI / 2 : 0, false, 'home');
    const gap = (at: Vec3) => safe ? at.x - prop.maxX : at.z - prop.maxZ;
    run(g, 0.3, { forward: 1 });
    expect(gap(p.pos)).toBeLessThan(0);
    p.pos = { ...start };
    p.cash = 50000;
    s.phase = 'shop';
    if (prop.upgradeId === 'home_safe_mk2') expect(g.buyItem('home_safe').ok).toBe(true);
    expect(g.buyItem(prop.upgradeId).ok).toBe(true);
    g.closeShop();
    const restored = new GameSimulation();
    restored.continueGame();
    for (const game of [g, restored]) {
      run(game, 0.4, { forward: 1 });
      expect(gap(game.getSnapshot().player.pos)).toBeCloseTo(0.39);
    }
  });

  it.each(['police','clerk','civilian'] as const)('keeps the player outside a live %s, including when tied', role => {
    const { s, p, g } = scenario(pos(0, 22));
    const actor = s.npcs[0];
    Object.assign(actor, { role, pos: pos(0, 20), suppressedRemaining: 10 });
    s.npcs = [actor];
    run(g, 0.5, { forward: 1 });
    expect(p.pos.z).toBeCloseTo(20.73);
    actor.tied = true;
    run(g, 0.5, { forward: 1 });
    expect(distance(actor.pos, p.pos)).toBeCloseTo(0.73);
    actor.alive = false;
    run(g, 0.5, { forward: 1 });
    expect(p.pos.z).toBeLessThan(20);
  });

  it('separates coincident NPCs and keeps a parked car solid to them', () => {
    const { s, g } = scenario(pos(6, 20));
    const car = s.vehicles[0];
    Object.assign(car, { pos: pos(0, 20), yaw: 0 });
    s.npcs = s.npcs.slice(0, 2);
    for (const n of s.npcs) n.pos = pos(0, 22.4);
    frame(g);
    expect(distance(s.npcs[0].pos, s.npcs[1].pos)).toBeGreaterThanOrEqual(0.66 - 1e-6);
    for (const n of s.npcs) expect(resolveCircleVehicles(n.pos, 0.34, [car])).toEqual(n.pos);
  });

  it('stops a boosted 44 m/s supercar at a 0.45 m partition even on a long frame', () => {
    const car = makeVehicle('fast', 'getaway', { pos: pos(0, 5), yaw: 0 });
    car.speed = 44;
    car.tuning.isSupercar = true;
    driveVehicle(car, { ...idle, forward: 1, sprint: true }, 0.25, [wall], closed);
    expect(car.boosting).toBe(true);
    expect(car.pos.z).toBeGreaterThanOrEqual(2.23 - 1e-8);
    expect(car.hp).toBeLessThan(car.maxHp);
  });

  it.each([true, false])('transfers overlap away from a car pinned to a building, pinned first %s', first => {
    const pinned = makeVehicle('pinned', 'getaway', { pos: pos(0, 2.23), yaw: 0 });
    const ram = makeVehicle('ram', 'police', { pos: pos(0, 5.9), yaw: 0 });
    ram.speed = 20;
    resolveVehicleCollisions(first ? [pinned, ram] : [ram, pinned], [{ ...wall, tag: 'building' }], closed);
    expect(pinned.pos.z).toBeCloseTo(2.23);
    expect(ram.pos.z - pinned.pos.z).toBeCloseTo(4.46);
  });

  it('resolves a boosted broadside before the nose can tunnel past a pinned cruiser', () => {
    const { s, p, g } = scenario(pos(-84.9, 52), Math.PI / 2);
    const car = s.vehicles[0];
    const cruiser = makeVehicle('patrol', 'police', { pos: pos(-88.67, 52), yaw: 0 });
    s.vehicles.push(cruiser);
    Object.assign(car, { pos: { ...p.pos }, yaw: p.yaw, speed: 44 });
    applyTuning(car, { ...p.carTuning, isSupercar: true, hasChassis: true });
    frame(g, { vehicleTogglePressed: true, forward: 1, sprint: true });
    expect(cruiser.hp).toBeLessThan(cruiser.maxHp);
    expect(cruiser.pos.x).toBeGreaterThanOrEqual(-88.67 - 1e-6);
    expect(car.pos.x - cruiser.pos.x).toBeGreaterThanOrEqual(3.31 - 1e-6);
  });

  it('rejects a turn that buries the bumper in a wall', () => {
    const car = makeVehicle('turn', 'getaway', { pos: pos(0, 1.08), yaw: Math.PI / 2 });
    car.speed = 3.5;
    car.steerAngle = 0.56;
    driveVehicle(car, { ...idle, right: 1, forward: 1 }, 0.05, [wall], closed);
    expect(car.yaw).toBeCloseTo(Math.PI / 2);
    expect(car.pos.z).toBeCloseTo(1.08);
  });

  it('blocks sprint jumps at a door jamb, a live barricade and a ceiling', () => {
    const { s, p, g } = scenario(pos(-8.6, 6), 0, false, 'home');
    run(g, 0.55, { forward: 1, jump: true, sprint: true });
    expect(p.pos.z).toBeCloseTo(4.64);
    p.pos = pos(-6, 1);
    p.vel.y = 80;
    frame(g);
    expect(p.pos.y + 1.8).toBeCloseTo(4.4 - 0.15);
    expect(p.vel.y).toBe(0);
    Object.assign(p, { pos: pos(-6.5, 3), yaw: Math.PI, grounded: true, cash: 5000 });
    s.phase = 'shop';
    expect(g.buyItem('barricade_wood').ok).toBe(true);
    g.closeShop();
    run(g, 0.8, { forward: 1, sprint: true, jump: true });
    expect(p.pos.z).toBeCloseTo(HOME_LAYOUT.barricadeSpec.minZ - 0.39);
    expect(p.pos.y).toBe(0);
  });

  it('limits crash damage to one proportional hit per 0.45 seconds and stops a pinned pedestrian', () => {
    const { s, p, g } = scenario(pos(-93, 68));
    const car = s.vehicles[0];
    Object.assign(car, { pos: pos(-93, 70.8), yaw: 0, speed: 17 });
    const hits = () => frame(g).filter(e => e.type === 'player_damaged' && e.source === 'crash');
    expect(hits()).toMatchObject([{ amount: 25 }]);
    for (let i = 0; i < 8; i++) {
      car.speed = 17;
      expect(hits()).toHaveLength(0);
    }
    car.speed = 17;
    expect(hits()).toMatchObject([{ amount: 25 }]);
    expect(p.hp).toBe(50);
    expect(p.pos.z).toBeGreaterThanOrEqual(62.64 - 1e-6);
    expect(car.pos.z - p.pos.z).toBeGreaterThanOrEqual(2.62 - 1e-6);
  });

  it('damages a rammed officer once per impact and skips seated officers', () => {
    const { s, p, g } = scenario(pos(0, 20));
    const car = s.vehicles[0], officer = s.npcs[0];
    Object.assign(car, { pos: { ...p.pos }, yaw: 0, speed: 10.25 });
    Object.assign(officer, { role: 'police', pos: pos(0, 17.2), hp: 130, suppressedRemaining: 10 });
    s.npcs = [officer];
    frame(g, { vehicleTogglePressed: true });
    expect(officer.hp).toBe(43);
    expect(officer.pos.z).toBeLessThan(17.2);
    expect(p.wantedLevel).toBeGreaterThanOrEqual(2);
    officer.seatedInVehicleId = car.id;
    frame(g);
    expect(officer.hp).toBe(43);
    expect(officer.pos).toEqual(car.pos);
  });
});

describe('storefront glass', () => {
  const glassId = 'glass_corner_store_1';

  it('alerts police behind cover with a suppressed shot, then lets shots and players through once', () => {
    const { s, p, g } = scenario(pos(-94, 66), 0, true);
    const cop = s.npcs.find(n => n.id === 'cop_foot_store')!;
    const clerk = s.npcs.find(n => n.id === 'clerk_store_1')!;
    s.npcs = [clerk, cop];
    cop.pos = pos(-84, 48);
    p.ownedTools.push('suppressor');
    p.suppressorAttached = true;
    run(g, 0.8, { forward: 1 });
    expect(p.pos.z).toBeCloseTo(62.64);
    expect(p.wantedLevel).toBe(0);
    g.equipWeapon('pistol');
    const events = frame(g, { firePressed: true });
    expect(events).toContainEqual(expect.objectContaining({ type: 'gunshot', suppressed: true }));
    expect(events).toContainEqual(expect.objectContaining({ type: 'glass_shatter', glassId, heavy: true,
      pos: expect.objectContaining({ z: 62.25 }) }));
    expect(events).toContainEqual(expect.objectContaining({ type: 'toast', message: 'ガラスを破壊！' }));
    expect(s.brokenGlassIds).toEqual([glassId]);
    expect(p).toMatchObject({ wantedLevel: 1, isCriminal: true, hasLineOfSight: false });
    expect(cop.alerted).toBe(true);
    expect(clerk.alerted).toBe(true);
    run(g, 0.3);
    const next = frame(g, { firePressed: true });
    expect(next.some(e => e.type === 'glass_shatter')).toBe(false);
    expect(next.some(e => e.type === 'gunshot' && e.fromPlayer && e.endPos.z < 62)).toBe(true);
    run(g, 0.6, { forward: 1 });
    expect(p.activeBuildingId).toBe('corner_store');
    expect(s.brokenGlassIds).toEqual([glassId]);
  });

  it.each([[false, 6.5], [true, 4.5]] as const)('rams straight through at threshold, chassis %s', (chassis, speed) => {
    const { s, p, g } = scenario(pos(-94, 64.55));
    const car = s.vehicles[0];
    p.carTuning.hasChassis = chassis;
    applyTuning(car, p.carTuning);
    // Coasting drag removes 0.25 m/s before the first collision test.
    Object.assign(car, { pos: { ...p.pos }, yaw: 0, speed: speed + 0.25 });
    const events = frame(g, { vehicleTogglePressed: true });
    expect(events).toContainEqual(expect.objectContaining({ type: 'glass_shatter', heavy: true, glassId }));
    expect(car.speed).toBeCloseTo(speed * 0.76);
    expect(car.hp).toBe(car.maxHp - (chassis ? 0 : 4));
    expect(p.isCriminal).toBe(true);
    expect(s.npcs.find(n => n.id === 'clerk_store_1')?.alerted).toBe(true);
    run(g, 0.5, { forward: 1 });
    expect(p.activeBuildingId).toBe('corner_store');
    expect(s.brokenGlassIds).toEqual([glassId]);
  });

  it.each([['getaway', false, 6.5], ['getaway', true, 4.5], ['police', false, 8]] as const)(
    'keeps glass solid below the %s threshold, chassis %s', (kind, hasChassis, threshold) => {
      const car = makeVehicle('parking', kind, { pos: pos(-94, 64.55), yaw: 0 });
      car.tuning.hasChassis = hasChassis;
      const open = new Set<string>();
      car.speed = threshold + 0.24;
      for (let i = 0; i < 20; i++) driveVehicle(car, idle, 0.05, boxes, open);
      expect(open.size).toBe(0);
      expect(car.pos.z).toBeGreaterThanOrEqual(64.48);
      expect(Math.abs(car.speed)).toBe(0);
      expect(car.hp).toBe(car.maxHp);
    });

  it('allows prolonged gentle parking against a pane without damage or attention', () => {
    const { s, p, g } = scenario(pos(-94, 65));
    const car = s.vehicles[0];
    Object.assign(car, { pos: { ...p.pos }, yaw: 0 });
    frame(g, { vehicleTogglePressed: true });
    const events = run(g, 3, { forward: 0.2 });
    expect(events.some(e => e.type === 'glass_shatter')).toBe(false);
    expect(car.pos.z).toBeCloseTo(64.48);
    expect(car.hp).toBe(car.maxHp);
    expect(s.brokenGlassIds).toEqual([]);
    expect(p.isCriminal).toBe(false);
  });

  it('detects a rear-first impact and alerts an officer behind cover within 40 m', () => {
    const { s, p, g } = scenario(pos(-94, 64.55), Math.PI, true);
    const cop = s.npcs.find(n => n.id === 'cop_foot_store')!;
    s.npcs = [cop];
    cop.pos = pos(-72, 34);
    const car = s.vehicles[0];
    Object.assign(car, { pos: { ...p.pos }, yaw: Math.PI, speed: -8 });
    const events = frame(g, { vehicleTogglePressed: true });
    expect(events).toContainEqual(expect.objectContaining({ type: 'glass_shatter', glassId, heavy: true }));
    expect(car.speed).toBeCloseTo(-7.75 * 0.76);
    expect(p).toMatchObject({ wantedLevel: 1, hasLineOfSight: false });
    expect(cop.alerted).toBe(true);
  });

  it('records a cruiser smash during a pursuit, including noise and a clerk alert', () => {
    const { s, p, g } = scenario(pos(-94, 58), 0, true);
    const car = s.vehicles[1], driver = s.npcs.find(n => n.id === car.occupantDriverId)!;
    const clerk = s.npcs.find(n => n.id === 'clerk_store_1')!;
    s.npcs = [driver, clerk];
    Object.assign(car, { pos: pos(-94, 64.55), yaw: 0, speed: 9 });
    Object.assign(p, { wantedLevel: 1, heat: 25, heatCooldown: 10 });
    expect(frame(g)).toContainEqual(expect.objectContaining({ type: 'glass_shatter', heavy: true, glassId }));
    expect(car.speed).toBeCloseTo(8 * 0.76);
    expect(p.heat).toBe(41);
    expect(s.brokenGlassIds).toEqual([glassId]);
    expect(clerk.alerted).toBe(true);
  });

  it.each([[pos(-20, -34.5), pos(-28, -22)], [pos(174, 53), pos(156, 48)]])(
    'spots a masked player opening safes behind intact glass at %o without firing through it', (at, outside) => {
      const { s, p, g } = scenario(at, 0, true);
      const cop = s.npcs.find(n => n.id === 'cop_foot_store')!;
      s.npcs = [cop];
      cop.pos = outside;
      cop.yaw = yawTo(outside, at);
      p.isMasked = true;

      expect(raycastAABB(elevated(outside, 1.5), forward(cop.yaw), distance(at, outside), boxes, closed)?.tag).toBe('glass');
      frame(g, { interactHeld: true });
      expect(s.activeInteraction?.status).toBe('progress');
      expect(p).toMatchObject({ wantedLevel: 1, hasLineOfSight: true, hp: 100 });
      expect(s.brokenGlassIds).toEqual([]);
    });
});

describe('silent rear entrances', () => {
  const stores = CITY_LAYOUT.enterableBuildings.filter(b => b.backDoor);
  for (const lockpick of [true, false]) {
    it.each(stores)('opens $id from its alley with ' + (lockpick ? 'a lockpick' : 'bare hands'), building => {
      const { center, id } = building.backDoor!;
      const { s, p, g } = scenario(pos(center.x, center.z - 1.5), Math.PI, true);
      const node = s.nodes.find(n => n.id === id)!;
      if (lockpick) p.ownedTools.push('lockpick');
      run(g, 0.5, { forward: 1 });
      expect(p.activeBuildingId).toBeNull();
      const duration = lockpick ? 3.8 : 9;
      run(g, duration - 0.05, { interactHeld: true });
      expect(node.status).toBe('active');
      expect(s.activeInteraction?.hint).toContain(lockpick ? '3.8秒 (ロックピック)' : '9.0秒 (素手でピッキング)');
      const events = frame(g, { interactHeld: true });
      expect(events).toContainEqual({ type: 'back_door_open', pos: node.pos, nodeId: id });
      expect(node).toMatchObject({ status: 'looted', progress: 1 });
      run(g, 0.5, { forward: 1 });
      expect(p).toMatchObject({ activeBuildingId: building.id, isCriminal: false, wantedLevel: 0, lootValue: 0 });
      expect(s.stats.buildingsHit[building.id]).toBe(false);
      expect(s.alarms[building.id]).toBe(false);
    });
  }

  it('can also pick the door from inside and walk out', () => {
    const { p, g } = scenario(pos(-102, 45.5));
    p.ownedTools.push('lockpick');
    expect(run(g, 3.8, { interactHeld: true })).toContainEqual(expect.objectContaining({
      type: 'back_door_open', nodeId: 'backdoor_corner_store'
    }));
    run(g, 0.6, { forward: 1 });
    expect(p.pos.z).toBeLessThan(44);
  });

  it('restores both kinds of openings on continue and seals them on a fresh city visit', () => {
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key), setItem: (key: string, value: string) => storage.set(key, value)
    });
    const { p, g } = scenario(pos(-94, 65));
    g.equipWeapon('pistol');
    frame(g, { firePressed: true });
    p.pos = pos(-102, 42.5);
    p.yaw = Math.PI;
    p.ownedTools.push('lockpick');
    run(g, 3.8, { interactHeld: true });
    g.setPaused(true);
    const resumed = new GameSimulation();
    resumed.continueGame();
    run(resumed, 0.6, { forward: 1 });
    const city = resumed.getSnapshot();
    expect(city.player.activeBuildingId).toBe('corner_store');
    expect(city.brokenGlassIds).toEqual(['glass_corner_store_1']);
    city.player.pos = pos(-94, 60);
    const exit = new GameSimulation(city);
    run(exit, 0.6, { forward: 1 });
    expect(city.player.pos.z).toBeGreaterThan(62);
    city.player.pos = pos(-192, 20);
    frame(exit);
    const home = exit.getSnapshot();
    home.player.pos = pos(8, 6.2);
    const next = new GameSimulation(home);
    frame(next, { interactPressed: true });
    const fresh = next.getSnapshot();
    expect(fresh.currentMap).toBe('city');
    expect(fresh.brokenGlassIds).toEqual([]);
    expect(fresh.nodes.filter(n => n.type === 'back_door' && n.status === 'ready')).toHaveLength(7);
  });

  it('ignores legacy saves and rejects invalid v4 openings', () => {
    const storage = mockStorage();
    const { g } = scenario(pos(128, 134));
    for (const version of [1,2,3]) storage.set('rob-run.looty-bay.v' + version, '{"world":{}}');
    expect(readSave()).toBeNull();
    g.manualSave();
    const key = 'rob-run.looty-bay.v4';
    const data = JSON.parse(storage.get(key)!);
    data.world.brokenGlassIds = ['bank_vault_door'];
    storage.set(key, JSON.stringify(data));
    expect(readSave()).toBeNull();
    const fresh = new GameSimulation();
    fresh.continueGame();
    expect(fresh.getSnapshot().currentMap).toBe('home');
  });
});

function mockStorage() {
  const storage = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key), setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key)
  });
  return storage;
}

describe('vehicles', () => {
  const drive = (engineTier: 0 | 1 | 2, sprint: boolean, police = false) => {
    const car = makeVehicle('car', police ? 'police' : 'getaway', { pos: pos(0, 0), yaw: 0 });
    car.tuning.engineTier = engineTier;
    for (let i = 0; i < 100; i++) driveVehicle(car, { ...idle, forward: 1, sprint }, 0.05, [], closed);
    return car;
  };
  it('balances stock, engine upgrades, boost, tires, braking and reverse', () => {
    const car = drive(0, false);
    expect(car.speed).toBe(18.5);
    expect(drive(0, true).speed).toBe(22);
    expect(drive(1, false).speed).toBe(23.5);
    expect(drive(1, true).speed).toBe(29);
    expect(drive(2, false).speed).toBe(30);
    expect(drive(2, true).speed).toBe(39);
    expect(drive(0, true, true)).toMatchObject({ speed: 25.5, boosting: false, hp: 140 });
    const tuned = drive(0, false);
    tuned.tuning.hasTires = true;
    driveVehicle(tuned, { ...idle, right: 1, handbrake: true }, 0.05, [], closed);
    driveVehicle(car, { ...idle, right: 1, handbrake: true }, 0.05, [], closed);
    expect(tuned.yaw).toBeLessThan(car.yaw);
    expect(car.yaw).toBeLessThan(0);
    expect(car.drifting).toBe(true);
    for (let i = 0; i < 40; i++) driveVehicle(car, { ...idle, forward: -1 }, 0.05, [], closed);
    expect(car.speed).toBeLessThan(0);
  });
  it('clamps hard impacts at a wall, damages the driver, and exits on a clear side', () => {
    const { s, p, g } = scenario(pos(-84, -38), Math.PI / 2);
    const car = s.vehicles[0];
    Object.assign(car, { pos: { ...p.pos }, yaw: p.yaw, speed: 24 });
    frame(g, { vehicleTogglePressed: true });
    const events = run(g, 1, { forward: 1 });
    expect(events).toContainEqual(expect.objectContaining({ type: 'player_damaged', source: 'crash' }));
    expect(car.pos.x).toBeGreaterThan(-88);
    expect(car.hp).toBeLessThan(80);
    car.pos = pos(-86.5, -38);
    car.yaw = 0;
    const exit = findSafeExitPosition(car, boxes, closed)!;
    expect(exit.x).toBeGreaterThan(car.pos.x);
    expect(resolveCircleAABB(exit, 0.39, 1.8, boxes, closed)).toEqual(exit);
    frame(g, { vehicleTogglePressed: true });
    expect(p.pos).toEqual(exit);
    expect(p.inVehicleId).toBeNull();
  });
});

describe('witnesses and weapons', () => {
  it('starts holstered, blocks ADS, firing and reloads, and keeps both melee attacks available', () => {
    const { g, p } = scenario(pos(0,0), 0, false, 'home');
    expect(p).toMatchObject({ equippedWeapon: 'none', ownedWeapons: ['pistol'] });
    p.weaponState.magAmmo = 7;
    const events = frame(g, { aimHeld: true, firstPersonTogglePressed: true, firePressed: true,
      reloadPressed: true, meleePunchPressed: true });
    expect(events.some(e => e.type === 'gunshot')).toBe(false);
    expect(events).toContainEqual(expect.objectContaining({ type: 'melee_swing', kind: 'punch' }));
    expect(p).toMatchObject({ isAiming: false, isFirstPersonAds: false, weaponState: { magAmmo: 7, reloading: false } });
    run(g, 0.5);
    expect(frame(g, { meleeKickPressed: true })).toContainEqual(expect.objectContaining({ type: 'melee_swing', kind: 'kick' }));
    g.toggleHolster();
    expect(p.equippedWeapon).toBe('pistol');
    expect(frame(g, { firePressed: true })).toContainEqual(expect.objectContaining({ type: 'gunshot', weapon: 'pistol' }));
    expect(p.weaponState.magAmmo).toBe(6);
  });

  it('holsters on demand, restores the last drawn gun after loading and falls back to the first owned gun', () => {
    mockStorage();
    const { g, p } = scenario(pos(0,0), 0, false, 'home');
    p.ownedWeapons.push('rifle', 'smg');
    g.equipWeapon('rifle');
    frame(g, { firstPersonTogglePressed: true, firePressed: true });
    frame(g, { reloadPressed: true });
    expect(p.weaponState.reloading).toBe(true);
    g.equipWeapon('none');
    expect(p).toMatchObject({ equippedWeapon: 'none', isAiming: false, isFirstPersonAds: false,
      weaponState: { reloading: false, reloadProgress: 0, magAmmo: 29 } });
    g.manualSave();
    const loaded = new GameSimulation();
    loaded.continueGame();
    expect(loaded.getSnapshot().player.equippedWeapon).toBe('none');
    loaded.toggleHolster();
    expect(loaded.getSnapshot().player).toMatchObject({ equippedWeapon: 'rifle', weaponState: { magAmmo: 29 } });
    g.toggleHolster();
    expect(p.equippedWeapon).toBe('rifle');
    g.toggleHolster();
    expect(p.equippedWeapon).toBe('none');
    p.ownedWeapons = ['shotgun', 'smg'];
    g.toggleHolster();
    expect(p.equippedWeapon).toBe('smg');
  });

  it('raises hands while covered, then calls the alarm when the player turns away', () => {
    const { s, p, g } = scenario(pos(-98, 52.5), -Math.PI / 2);
    g.equipWeapon('pistol');
    frame(g, { maskTogglePressed: true, aimHeld: true });
    expect(p.isMasked && p.isCriminal).toBe(true);
    run(g, 6, { aimHeld: true });
    expect(p.suppressedClerkCount).toBe(1);
    expect(s.alarms.corner_store).toBe(false);
    frame(g, { lookDeltaYaw: Math.PI });
    expect(run(g, 11.5).filter(e => e.type === 'alarm_triggered')).toHaveLength(1);
    expect(p.wantedLevel).toBeGreaterThanOrEqual(1);
    frame(g, { maskTogglePressed: true });
    expect(p.isMasked).toBe(false);
  });

  it('sweeps and detects a masked player in the bank after sustained exposure', () => {
    const { s, p, g } = scenario(pos(12, -106));
    const cam = s.cameras.find(c => c.id === 'cam_bank_lobby')!;
    const before = cam.currentYaw;
    p.isMasked = true;
    run(g, 1);
    expect(cam.currentYaw).not.toBe(before);
    expect(cam.alertLevel).toBeGreaterThan(0.75);
    expect(s.alarms.bank).toBe(false);
    run(g, 0.3);
    expect(s.alarms.bank).toBe(true);
    expect(p.wantedLevel).toBeGreaterThanOrEqual(2);
  });

  it('destroys cameras with aimed shots, decays shake and reloads the mag', () => {
    const { s, p, g } = scenario(pos(-100, -33));
    const cam = s.cameras[0];
    p.yaw = yawTo(p.pos, cam.pos);
    p.pitch = Math.atan2(cam.pos.y - eye(p).y, distance(p.pos, cam.pos));
    g.equipWeapon('pistol');
    run(g, 0.5, { aimHeld: true });
    const events = frame(g, { aimHeld: true, firePressed: true });
    expect(events.some(e => e.type === 'gunshot')).toBe(true);
    expect(cam.disabled).toBe(true);
    expect(s.stats.camerasDisabled).toBe(1);
    const shake = s.camera.shake;
    expect(p.weaponState.magAmmo).toBe(11);
    frame(g, { reloadPressed: true });
    run(g, 1.5);
    expect(p.weaponState).toMatchObject({ magAmmo: 12, reserveAmmo: 59 });
    expect(s.camera.shake).toBeLessThan(shake);
  });
});

describe('heists and economy', () => {
  it('requires a mask, reveals progressively and retains the search across movement and saves', () => {
    mockStorage();
    const { s, p, g } = scenario(pos(-97, 54.5));
    frame(g, { interactPressed: true });
    expect(s.activeInteraction?.blockedReason).toContain('マスク');
    frame(g, { maskTogglePressed: true, interactPressed: true });
    expect(s.phase).toBe('looting');
    const slots = s.activeContainer!.slots;
    g.takeContainerSlot(slots[0].slotId);
    expect(p.lootBag).toEqual([]);
    run(g, 0.5);
    expect(slots[0].revealed).toBe(false);
    expect(frame(g)).toContainEqual(expect.objectContaining({ type: 'loot_revealed', item: slots[0].item }));
    expect(s.activeContainer?.activeSlotIndex).toBe(1);
    g.takeContainerSlot(slots[0].slotId);
    expect(p).toMatchObject({ lootValue: 1400, lootWeight: 6 });
    run(g, 0.25);
    frame(g, { right: -1 });
    expect(s.phase).toBe('playing');
    expect(s.activeContainer).toBeNull();
    g.manualSave();
    const resumed = new GameSimulation();
    resumed.continueGame();
    frame(resumed, { interactPressed: true });
    expect(resumed.getSnapshot().activeContainer?.slots).toEqual(slots);
    run(resumed, 0.3);
    resumed.takeAllRevealed();
    expect(resumed.getPhase()).toBe('playing');
    expect(resumed.getSnapshot().player.lootBag).toHaveLength(2);
    expect(resumed.getSnapshot().nodes.find(n => n.id === 'store_goods_1')?.status).toBe('looted');
  });

  it.each([true, false])('unlocks safes with lockpick %s then reopens without another delay', lockpick => {
    const { p, g } = scenario(pos(-109, 47.5));
    p.isMasked = true;
    if (lockpick) p.ownedTools.push('lockpick');
    run(g, lockpick ? 2.95 : 7.95, { interactHeld: true });
    expect(g.getPhase()).toBe('playing');
    frame(g, { interactHeld: true });
    expect(g.getPhase()).toBe('looting');
    g.closeContainer();
    frame(g, { interactPressed: true });
    expect(g.getPhase()).toBe('looting');
    run(g, 5);
    p.maxLootWeight = 2;
    g.takeAllRevealed();
    expect(p.lootWeight).toBe(2);
    expect(g.getPhase()).toBe('looting');
    expect(g.getSnapshot().activeContainer!.slots[0].taken).toBe(false);
  });

  it.each([['fence_van', 3600], ['fence_alley', 4140]] as const)('fences real goods via %s', (id, earned) => {
    const { p, g, s } = scenario(pos(83, 59));
    p.isMasked = true;
    expect(frame(g, { interactPressed: true }).some(e => e.type === 'glass_shatter')).toBe(true);
    g.closeContainer();
    expect(frame(g, { interactPressed: true }).some(e => e.type === 'glass_shatter')).toBe(false);
    run(g, 1);
    g.takeAllRevealed();
    g.closeContainer();
    expect(p.lootBag[0]).toMatchObject({ category: 'jewelry', value: 3600 });
    p.pos = { ...s.nodes.find(n => n.id === id)!.pos };
    run(g, 3.15, { interactHeld: true });
    expect(p.cash).toBe(600);
    expect(frame(g, { interactHeld: true })).toContainEqual(expect.objectContaining({ type: 'fence_sold', earned }));
    expect(p.cash).toBe(600 + earned);
    expect(p.lootWeight).toBe(0);
    expect(s.stats).toMatchObject({ itemsFenced: 1, totalCashEarned: earned });
  });

  it('pays a premium only on eligible categories', () => {
    const { s, g, p } = scenario(pos(18, 74));
    p.isMasked = true;
    for (const category of ['consumables', 'medical', 'electronics', 'jewelry', 'art', 'bullion'] as const)
      p.lootBag.push({ id: category, rarity: 'common', category, nodeId: category, value: 100, name: category, weight: 1 });
    run(g, 3.2, { interactHeld: true });
    expect(p.cash).toBe(1260);
    expect(s.stats.itemsFenced).toBe(6);
  });

  it.each(['fence_van', 'fence_alley'])('requires a mask at %s', id => {
    const spec = CITY_LAYOUT.heistNodes.find(n => n.id === id)!;
    const { s, p, g } = scenario(pos(spec.pos.x, spec.pos.z));
    loot(s);
    run(g, 4.5, { interactHeld: true });
    expect(s.activeInteraction).toMatchObject({ nodeId: id, status: 'blocked', progress: 0,
      blockedReason: '[M] マスクを装着しないと換金できない' });
    expect(p).toMatchObject({ cash: 600, lootValue: 1200 });
  });

  it('preserves unsold value and weight across interrupted $10,000 batches', () => {
    const { s, p, g } = scenario(pos(128, 134));
    loot(s, 26000, 26);
    p.cash = 0;
    p.isMasked = true;
    const node = s.nodes.find(n => n.id === 'fence_van')!;
    const hold = { interactHeld: true };
    expect(run(g, 3.2, hold)).toContainEqual(expect.objectContaining({ type: 'fence_sold', count: 1, earned: 10000 }));
    expect(node).toMatchObject({ status: 'ready', progress: 0 });
    expect(p).toMatchObject({ lootWeight: 16, lootValue: 16000, cash: 10000 });
    expect(s.stats.itemsFenced).toBe(0);
    run(g, 2, hold);
    expect(s.activeInteraction?.hint).toContain('$10,000ずつ (残り $16,000)');
    frame(g);
    expect(node.progress).toBe(0);
    run(g, 3.15, hold);
    expect(p.lootBag[0]).toMatchObject({ value: 16000, weight: 16 });
    expect(frame(g, hold)).toContainEqual(expect.objectContaining({ type: 'fence_sold', earned: 10000 }));
    expect(p).toMatchObject({ lootWeight: 6, lootValue: 6000, cash: 20000 });
    expect(run(g, 3.2, hold)).toContainEqual(expect.objectContaining({ type: 'fence_sold', earned: 6000 }));
    expect(p).toMatchObject({ lootBag: [], lootValue: 0, lootWeight: 0, cash: 26000 });
    expect(s.stats.itemsFenced).toBe(1);
    expect(run(g, 3.2, hold).some(e => e.type === 'fence_sold')).toBe(false);
  });

  it('caps premium proceeds after selling whole and partial items in order', () => {
    const { s, p, g } = scenario(pos(18, 74));
    loot(s, 4250, 5);
    p.isMasked = true;
    p.lootBag.push({ id: 'gem', rarity: 'rare', name: '宝石', category: 'jewelry', nodeId: 'gem', value: 10000, weight: 10 });
    p.lootValue += 10000;
    p.lootWeight += 10;
    expect(run(g, 3.2, { interactHeld: true })).toContainEqual(expect.objectContaining({
      type: 'fence_sold', earned: 10000, count: 2
    }));
    expect(p.lootBag).toEqual([expect.objectContaining({ nodeId: 'gem', value: 5000, weight: 5 })]);
    expect(s.stats.itemsFenced).toBe(1);
    expect(run(g, 3.2, { interactHeld: true })).toContainEqual(expect.objectContaining({
      type: 'fence_sold', earned: 5750, count: 1
    }));
    expect(s.stats.itemsFenced).toBe(2);
  });

  it.each([true, false])('extracts and restocks robbed buildings, driving %s', driving => {
    const { s, g, p } = scenario(driving ? pos(0, -168) : pos(-192, 20));
    loot(s);
    p.isMasked = true;
    p.wantedLevel = 3;
    p.ownedTools.push('mini_drill');
    s.stats.buildingsHit.corner_store = true;
    s.nodes.find(n => n.id === 'store_goods_1')!.status = 'looted';
    if (driving) s.vehicles[0].pos = { ...p.pos };
    const events = frame(g, { vehicleTogglePressed: driving });
    expect(events).toContainEqual(expect.objectContaining({ type: 'extracted', cashCarried: 600, lootCount: 1 }));
    expect(events).toContainEqual({ type: 'map_changed', map: 'home' });
    const after = g.getSnapshot();
    expect(after.currentMap).toBe('home');
    expect(after.player).toMatchObject({ pos: HOME_LAYOUT.playerSpawn.pos, inVehicleId: null, cash: 600,
      lootValue: 1200, wantedLevel: 0, isMasked: false, isCriminal: false, ownedTools: ['mini_drill'] });
    expect(after.player.lootBag).toEqual(p.lootBag);
    expect(after.vehicles[0].pos).toEqual(HOME_LAYOUT.getawayCarSpawn.pos);
    expect(after.stats.heistsCompleted).toBe(1);
    expect(after.stats.buildingsHit.corner_store).toBe(true);
    expect(after.nodes.every(n => !n.type.startsWith('launder'))).toBe(true);
    after.player.pos = pos(8, 6.2);
    const replay = new GameSimulation(after);
    frame(replay, { interactPressed: true });
    expect(replay.getSnapshot().nodes.find(n => n.id === 'store_goods_1')?.status).toBe('ready');
  });

  it('opens both shops, enforces prerequisites, and charges only valid purchases', () => {
    const { p, s, g } = scenario(pos(-10, -5), 0, false, 'home');
    frame(g, { interactPressed: true });
    expect(s).toMatchObject({ phase: 'shop', shopMode: 'laptop' });
    expect(g.buyItem('lockpick').ok).toBe(false);
    p.cash = 1000000;
    expect(g.buyItem('quiet_drill').ok).toBe(false);
    for (const item of SHOP_CATALOG.filter(i => !i.ownedByDefault && i.category !== 'vehicle')) {
      expect(g.buyItem(item.id).ok).toBe(true);
      if (item.id === 'bag_mk2') expect(p.maxLootWeight).toBe(85);
    }
    expect(p).toMatchObject({ suppressorAttached: true, zipTieCount: 6, smokeCount: 2, maxLootWeight: 150,
      weaponState: { id: 'rifle', magAmmo: 30, reserveAmmo: 150 }, armor: 100 });
    expect(g.buyItem('zip_ties').ok).toBe(false);
    expect(g.buyItem('smoke_grenade').ok).toBe(true);
    expect(p.smokeCount).toBe(3);
    expect(g.buyItem('smoke_grenade').ok).toBe(false);
    g.closeShop();
    p.pos = pos(10, -6.5);
    frame(g, { interactPressed: true });
    expect(s).toMatchObject({ phase: 'shop', shopMode: 'garage' });
    expect(g.buyItem('car_engine_2').ok).toBe(false);
    for (const item of SHOP_CATALOG.filter(i => i.category === 'vehicle')) {
      expect(g.buyItem(item.id).ok).toBe(true);
      expect(s.vehicles[0].tuning).toEqual(p.carTuning);
    }
    expect(p.carTuning).toEqual({ engineTier: 2, hasTires: true, hasChassis: true, isSupercar: true });
    expect(s.vehicles[0]).toMatchObject({ maxHp: 220, hp: 220 });
    expect(p.cash).toBe(1000000 - SHOP_CATALOG.reduce((sum, item) => sum + item.price, 1100));
  });
});

describe('police patrols and pursuits', () => {
  it('patrols roads with paired drivers and all twelve foot routes', () => {
    const { g, s } = scenario(pos(-174, 23.5), 0, true);
    const walkers = s.npcs.filter(n => n.role === 'police' && !n.assignedVehicleId);
    expect(walkers).toHaveLength(12);
    const origins = walkers.map(n => n.pos);
    run(g, 8);
    walkers.forEach((n, i) => expect(distance(n.pos, origins[i])).toBeGreaterThan(12));
    const cruisers = s.vehicles.filter(v => v.kind === 'police');
    expect(cruisers).toHaveLength(5);
    for (const car of cruisers) {
      expect(s.npcs.find(n => n.id === car.occupantDriverId)).toMatchObject({
        assignedVehicleId: car.id, seatedInVehicleId: car.id, pos: car.pos, yaw: car.yaw, animState: 'seated'
      });
      expect(car.sirenOn).toBe(false);
      expect(CITY_LAYOUT.roads.some(r => car.pos.x >= r.minX && car.pos.x <= r.maxX &&
        car.pos.z >= r.minZ && car.pos.z <= r.maxZ)).toBe(true);
    }
  });

  it('detects a mask, shoots and escalates to six staffed cruisers', () => {
    const { g, s, p } = scenario(pos(-20, -84), 0, true);
    const cop = s.npcs.find(n => n.id === 'cop_foot_bank_plaza')!;
    const before = distance(cop.pos, p.pos);
    const events = frame(g, { maskTogglePressed: true });
    expect(p.wantedLevel).toBe(1);
    expect(events.some(e => e.type === 'gunshot' && !e.fromPlayer)).toBe(true);
    g.equipWeapon('pistol');
    run(g, 1.6, { fireHeld: true });
    expect(p.wantedLevel).toBe(4);
    expect(s.vehicles.filter(v => v.sirenOn)).toHaveLength(6);
    for (const car of s.vehicles.filter(v => v.kind === 'police')) {
      expect(s.npcs.find(n => n.id === car.occupantDriverId)).toMatchObject({
        assignedVehicleId: car.id, seatedInVehicleId: car.id, pos: car.pos, animState: 'seated'
      });
    }
    expect(distance(cop.pos, p.pos)).toBeLessThan(before);
    expect(p.hp).toBeLessThan(p.maxHp);
  });

  it('hears gunshots behind walls and gradually clears Wanted without sight', () => {
    const { g, p, s } = scenario(pos(-100, 48), 0, true);
    const cop = s.npcs.find(n => n.id === 'cop_foot_store')!;
    s.npcs = [cop];
    g.equipWeapon('pistol');
    frame(g, { firePressed: true });
    expect(p.wantedLevel).toBe(1);
    cop.alive = false;
    p.wantedLevel = 2;
    p.heatCooldown = 0.1;
    run(g, 0.15);
    expect(p.wantedLevel).toBe(1);
    expect(p.heatCooldown).toBeGreaterThan(10);
    run(g, 12.5);
    expect(p.wantedLevel).toBe(0);
    expect(p.isCriminal).toBe(false);
  });

  it('refreshes cooldown only through the open doorway', () => {
    const { g, p, s } = scenario(pos(-101, 58), 0, true);
    Object.assign(p, { isCriminal: true, wantedLevel: 1, heatCooldown: 2, heatCooldownMax: 12.5 });
    const cop = s.npcs.find(n => n.id === 'cop_foot_store')!;
    cop.pos = pos(-94, 66);
    cop.yaw = 0;
    frame(g);
    expect(p.hasLineOfSight).toBe(false);
    expect(p.heatCooldown).toBeLessThan(2);
    cop.pos = pos(-101, 66);
    frame(g);
    expect(p.hasLineOfSight).toBe(true);
    expect(p.heatCooldown).toBe(12.5);
  });

  function caught(cash = 2000) {
    const setup = scenario(pos(-34, -84), 0, true);
    const { s, g, p } = setup;
    loot(s);
    p.cash = cash;
    p.ownedTools.push('lockpick');
    frame(g);
    expect(g.getPhase()).toBe('caught');
    expect(s.caughtOffer).toMatchObject({ lootAtRiskValue: 1200, cashAtRisk: cash,
      totalTimeSec: 12, timeRemainingSec: 12 });
    return setup;
  }
  it.each([false, true])('immediately flags an unmasked civilian carrying a gun through glass, bribe immunity %s', bribed => {
    const { g, p, s } = bribed ? caught() : scenario(pos(-20,-34.5), 0, true);
    if (bribed) g.resolveCaught('bribe');
    const cop = s.npcs.find(n => n.id === 'cop_foot_store')!;
    s.npcs = [cop];
    Object.assign(p, { pos: pos(-20,-34.5), isMasked: false, isCriminal: false, lootBag: [], lootValue: 0, lootWeight: 0 });
    cop.pos = pos(-28,-22);
    cop.yaw = yawTo(cop.pos,p.pos);
    expect(raycastAABB(elevated(cop.pos,1.5), forward(cop.yaw), distance(p.pos,cop.pos), boxes, closed)?.tag).toBe('glass');
    frame(g);
    expect(p).toMatchObject({ wantedLevel: 0, isCriminal: false });
    const hp = p.hp;
    // The foot patrol turns back toward its route after observation.
    cop.yaw = yawTo(cop.pos,p.pos);
    g.toggleHolster();
    const events = frame(g);
    expect(events).toContainEqual({ type: 'wanted_changed', previous: 0, level: 1 });
    expect(p).toMatchObject({ wantedLevel: 1, isCriminal: true, isMasked: false, hasLineOfSight: true, hp });
    expect(s.brokenGlassIds).toEqual([]);
  });

  it('raises one star for a visible gun alone before the player aims or fires', () => {
    const { g, p, s } = scenario(pos(0,20), 0, true);
    const cop = s.npcs.find(n => n.id === 'cop_foot_store')!;
    s.npcs = [cop];
    cop.pos = pos(0,28);
    cop.yaw = yawTo(cop.pos,p.pos);
    expect(p).toMatchObject({ isMasked: false, isCriminal: false, wantedLevel: 0 });
    g.equipWeapon('pistol');
    expect(frame(g)).toContainEqual({ type: 'wanted_changed', previous: 0, level: 1 });
    expect(p).toMatchObject({ isAiming: false, isCriminal: true, wantedLevel: 1 });
  });

  it('does not treat a gun inside a vehicle as open carry', () => {
    const { g, p, s } = scenario(pos(-178,20), 0, true);
    const cop = s.npcs.find(n => n.id === 'cop_foot_store')!;
    s.npcs = [cop];
    cop.pos = pos(-173,20);
    cop.yaw = yawTo(cop.pos, s.vehicles[0].pos);
    g.equipWeapon('pistol');
    frame(g, { vehicleTogglePressed: true });
    expect(p).toMatchObject({ inVehicleId: s.vehicles[0].id, hasLineOfSight: true, wantedLevel: 0, isCriminal: false });
  });

  it('charges an affordable bribe and prevents immediate re-arrest', () => {
    const { g, p, s } = caught();
    const cost = s.caughtOffer!.bribeCost;
    const at = { ...p.pos };
    g.resolveCaught('bribe');
    run(g, 3.9);
    expect(g.getPhase()).toBe('playing');
    expect(p).toMatchObject({ cash: 2000 - cost, lootValue: 1200, wantedLevel: 0, pos: at });
  });
  it('rejects unfunded bribe and automatically surrenders at timeout', () => {
    const { g, s } = caught(100);
    expect(s.caughtOffer?.canAffordBribe).toBe(false);
    g.resolveCaught('bribe');
    expect(g.getPhase()).toBe('caught');
    const events = run(g, 12);
    expect(events).toContainEqual({ type: 'player_busted', method: 'surrender' });
    expect(g.getSnapshot().stats.timesBusted).toBe(1);
  });
  it('keeps gear on surrender and on death', () => {
    const { g, p, s } = caught();
    const assets = { hasHomeSafe: true, vaultCash: 24000, houseTier: 2, ownedBusinesses: ['biz_hotel'],
      homeStash: [{ ...p.lootBag[0], id: 'protected' }], ownedWeapons: ['pistol', 'rifle'],
      carTuning: { ...p.carTuning, engineTier: 2, isSupercar: true } };
    Object.assign(p, assets);
    s.raid.hasTurret = true;
    g.resolveCaught('surrender');
    const after = g.getSnapshot();
    expect(after.player).toMatchObject({ pos: HOME_LAYOUT.playerSpawn.pos, hp: 100,
      lootValue: 0, wantedLevel: 0, cash: 0, ownedTools: ['lockpick'] });
    expect(after.player).toMatchObject(assets);
    expect(after.raid.hasTurret).toBe(true);
    const city = createInitialWorld('city');
    Object.assign(city.player, assets);
    loot(city);
    city.player.hp = 0;
    city.stats = after.stats;
    const again = new GameSimulation(city);
    expect(frame(again)).toContainEqual({ type: 'player_busted', method: 'death' });
    expect(again.getSnapshot().player).toMatchObject({ hp: 100, cash: 0, wantedLevel: 0, lootBag: [] });
    expect(again.getSnapshot().player).toMatchObject(assets);
    expect(again.getSnapshot().stats.timesBusted).toBe(2);
  });
  it('allows five seconds to fight before a second offer', () => {
    const { g, p, s } = caught();
    // Isolate the grace timer from incoming cruiser reinforcements.
    s.npcs = s.npcs.filter(n => n.id === 'cop_foot_bank_plaza');
    p.armor = 100;
    g.resolveCaught('fight');
    run(g, 4.9);
    expect(g.getPhase()).toBe('playing');
    expect(p.wantedLevel).toBeGreaterThan(0);
    run(g, 0.2);
    expect(g.getPhase()).toBe('caught');
  });
  it('requires a slow vehicle to stay boxed in for two seconds', () => {
    const { g, p, s } = scenario(pos(-178, 20), 0, true);
    const cruiser = s.vehicles[1];
    Object.assign(cruiser, { pos: pos(-182, 20), yaw: -Math.PI / 2 });
    p.isCriminal = true;
    frame(g, { vehicleTogglePressed: true });
    run(g, 1.85);
    expect(g.getPhase()).toBe('playing');
    run(g, 0.15);
    expect(g.getPhase()).toBe('caught');
  });
});

describe('camera and simulation boundary', () => {
  it('avoids walls, ceiling and floor when rotating indoors', () => {
    const { g, p } = scenario(pos(-97, 61), 0);
    expect(g.getCameraState().pos.z).toBeLessThan(61.75);
    for (let i = 0; i < 45; i++) {
      frame(g, { lookDeltaYaw: 0.14, lookDeltaPitch: i < 20 ? -0.09 : 0.12 });
      const camera = g.getCameraState();
      expect(hasLineOfSight(eye(p), camera.pos, boxes, closed)).toBe(true);
      expect(camera.pos.y).toBeGreaterThan(0);
      expect(camera.pos.y).toBeLessThan(4.6);
    }
  });
  it('zooms, enables true SMG ADS, and exits first person on switching or driving', () => {
    const { g, p, s } = scenario(pos(-178, 20));
    p.ownedWeapons.push('smg');
    const start = g.getCameraState();
    g.equipWeapon('pistol');
    run(g, 0.6, { aimHeld: true });
    const aimed = g.getCameraState();
    expect(aimed.fov).toBeLessThan(start.fov);
    expect(distance(aimed.pos, p.pos)).toBeLessThan(distance(start.pos, p.pos));
    frame(g, { weaponSlotPressed: 2, firstPersonTogglePressed: true, lookDeltaPitch: 0.2 });
    expect(g.getCameraState()).toMatchObject({ pos: eye(p), isFirstPerson: true, fov: 47 });
    expect(g.getCameraState().lookAt.y).toBeGreaterThan(eye(p).y);
    frame(g, { weaponSlotPressed: 1 });
    expect(p.isFirstPersonAds).toBe(false);
    frame(g, { weaponSlotPressed: 2, firstPersonTogglePressed: true });
    frame(g, { vehicleTogglePressed: true });
    expect(p.inVehicleId).toBe(s.vehicles[0].id);
    expect(g.getCameraState().isFirstPerson).toBe(false);
    run(g, 0.8, { forward: 1, sprint: true });
    expect(g.getCameraState().fov).toBeGreaterThan(70);
  });
  it('isolates snapshots, clamps dt, pauses, and orbits on the title', () => {
    const g = createGameSimulation();
    const camera = g.getCameraState();
    g.step(10, idle);
    expect(g.getSnapshot().elapsedSec).toBeCloseTo(0.05);
    expect(g.getCameraState().pos).not.toEqual(camera.pos);
    g.startNewGame();
    const snapshot = g.getSnapshot();
    snapshot.player.pos.x = 200;
    snapshot.player.ownedWeapons.push('smg');
    snapshot.nodes[0].status = 'looted';
    g.togglePause();
    g.step(0.05, { ...idle, forward: 1 });
    expect(g.getSnapshot().player).toMatchObject({ pos: HOME_LAYOUT.playerSpawn.pos, ownedWeapons: ['pistol'] });
    expect(g.getSnapshot().nodes[0].status).toBe('ready');
    g.setPaused(false);
    expect(g.getPhase()).toBe('playing');
  });
  it('persists ammo and progress, guards storage failure and corrupted data', () => {
    const map = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => map.get(key), setItem: (k: string, v: string) => map.set(k, v),
      removeItem: (key: string) => map.delete(key)
    });
    const game = createGameSimulation();
    game.startNewGame();
    game.equipWeapon('pistol');
    game.step(0.05, { ...idle, firePressed: true, forward: 1 });
    game.togglePause();
    const resumed = createGameSimulation();
    expect(resumed.hasSaveData()).toBe(true);
    resumed.continueGame();
    expect(resumed.getSnapshot().player.pos).toEqual(game.getSnapshot().player.pos);
    expect(resumed.getSnapshot().player.weaponState.magAmmo).toBe(11);
    resumed.resetSave();
    expect(readSave()).toBeNull();
    vi.stubGlobal('localStorage', { getItem: () => '{bad' });
    expect(readSave()).toBeNull();
    vi.stubGlobal('localStorage', { getItem: () => { throw Error('blocked'); } });
    expect(() => createGameSimulation().startNewGame()).not.toThrow();
  });
});

describe('safehouse and map transfers', () => {
  it('starts at home and drives into the city without leaving the seat', () => {
    const s = createInitialWorld(), g = new GameSimulation(s);
    expect(s).toMatchObject({ currentMap: 'home', npcs: [], cameras: [], player: { hp: 100, wantedLevel: 0,
      cash: 600, ownedWeapons: ['pistol'], zipTieCount: 2, maxZipTies: 6, smokeCount: 0, maxSmokes: 3,
      carTuning: { engineTier: 0, hasChassis: false, hasTires: false, isSupercar: false } } });
    expect(s.vehicles).toHaveLength(1);
    const car = s.vehicles[0];
    expect(car.pos).toEqual(HOME_LAYOUT.getawayCarSpawn.pos);
    s.player.pos = pos(6, -2.5);
    expect(frame(g, { vehicleTogglePressed: true })).toContainEqual(expect.objectContaining({
      type: 'vehicle_door', isPlayer: true, entering: true
    }));
    expect(car).toMatchObject({ occupantDriverId: 'player', doorOpenProgress: 1 });
    frame(g);
    expect(car.doorOpenProgress).toBeCloseTo(0.91);
    const events = run(g, 1.3, { forward: 1 });
    expect(events).toContainEqual({ type: 'map_changed', map: 'city' });
    const city = g.getSnapshot();
    expect(city.player.inVehicleId).toBe(car.id);
    expect(city.player.pos).toEqual(city.vehicles[0].pos);
    expect(city.vehicles[0].occupantDriverId).toBe('player');
    expect(city.player.pos.x).toBeGreaterThan(CITY_LAYOUT.getawayCarSpawn.pos.x);
    expect(frame(g, { vehicleTogglePressed: true })).toContainEqual(expect.objectContaining({
      type: 'vehicle_door', isPlayer: true, entering: false
    }));
    expect(g.getSnapshot().vehicles[0].occupantDriverId).toBeNull();
  });

  it('walks out of the safehouse, departs, and robs QuickStop using controls alone', () => {
    const g = new GameSimulation();
    g.startNewGame();
    const walk = (x: number, z: number) => {
      const p = g.getSnapshot().player;
      frame(g, { lookDeltaYaw: yawTo(p.pos, { x, z }) - p.yaw });
      run(g, distance(p.pos, { x, z }) / 5.15, { forward: 1 });
    };
    walk(-6.4, 6.2);
    walk(8, 6.2);
    expect(frame(g, { interactPressed: true })).toContainEqual({ type: 'map_changed', map: 'city' });
    expect(g.getSnapshot().player.pos).toEqual(CITY_LAYOUT.playerSpawn.pos);
    expect(g.getSnapshot().vehicles[0].pos).toEqual(CITY_LAYOUT.getawayCarSpawn.pos);
    walk(-121, 23.5);
    walk(-121, 65);
    walk(-101, 65);
    walk(-101, 59);
    walk(-97, 54.5);
    expect(g.getSnapshot().player.activeBuildingId).toBe('corner_store');
    frame(g, { maskTogglePressed: true, shoutPressed: true });
    run(g, 1.8, { interactHeld: true });
    g.takeAllRevealed();
    g.closeContainer();
    expect(g.getSnapshot().player.lootBag[0]?.nodeId).toBe('store_goods_1');
    walk(-101, 59);
    walk(-101, 65);
    expect(g.getSnapshot().player.activeBuildingId).toBeNull();
  });
});

describe('stealth and surveillance', () => {
  it('keeps the first teller suppressed while covering the second and eventually lets them call', () => {
    const { g, p, s } = scenario(pos(0, -104));
    s.cameras = [];
    const [a, b] = s.npcs.filter(n => n.buildingId === 'bank');
    p.yaw = yawTo(p.pos, a.pos);
    g.equipWeapon('pistol');
    frame(g, { maskTogglePressed: true, aimHeld: true });
    expect(a.suppressedRemaining).toBe(6.5);
    expect(b.animState).toBe('alarm_call');
    p.yaw = yawTo(p.pos, b.pos);
    run(g, 6, { aimHeld: true });
    expect(a.suppressedRemaining).toBeCloseTo(0.5);
    expect(p.suppressedClerkCount).toBe(2);
    expect([a.animState, b.animState]).toEqual(['hands_up', 'hands_up']);
    expect(run(g, 5.5, { aimHeld: true })).toContainEqual(expect.objectContaining({ type: 'alarm_triggered' }));
  });

  it('shouts at both tellers, respects cooldown and permanently ties them without noise', () => {
    const { g, p, s } = scenario(pos(0, -104));
    s.cameras = [];
    const clerks = s.npcs.filter(n => n.buildingId === 'bank');
    expect(frame(g, { shoutPressed: true, maskTogglePressed: true })).toContainEqual(
      expect.objectContaining({ type: 'shout', affectedCount: 2 }));
    expect(p.shoutCooldown).toBe(1.5);
    expect(frame(g, { shoutPressed: true }).some(e => e.type === 'shout')).toBe(false);
    for (const n of clerks) {
      expect(n.suppressedRemaining).toBeGreaterThan(13);
      p.pos = pos(n.pos.x, -112);
      frame(g);
      expect(p.subduePrompt).toBe('[T] 結束バンドで無音拘束');
      expect(frame(g, { subduePressed: true })).toContainEqual(
        expect.objectContaining({ type: 'npc_subdued', method: 'zip_tie' }));
    }
    run(g, 21);
    expect(clerks.every(n => n.tied && n.alive && n.animState === 'tied')).toBe(true);
    expect(p.zipTieCount).toBe(0);
    expect(s.alarms.bank).toBe(false);
    expect(p.wantedLevel).toBe(0);
  });

  it.each(['clerk_store_1', 'civ_1', 'cop_foot_bank_plaza'])('silently subdues %s from behind', id => {
    const { g, p, s } = scenario(pos(0, 0), 0, true);
    const n = s.npcs.find(n => n.id === id)!;
    s.npcs = [n];
    p.pos = offset(n.pos, forward(n.yaw), -1.3);
    const facing = n.yaw;
    frame(g, { crouch: true });
    n.yaw = facing;
    expect(p.subduePrompt).toBe('[T] 背後から無音制圧');
    expect(frame(g, { crouch: true, subduePressed: true })).toContainEqual(
      expect.objectContaining({ type: 'npc_subdued', method: 'takedown' }));
    expect(n).toMatchObject({ alive: false, subdued: true, animState: 'subdued' });
    expect(p.wantedLevel).toBe(0);
  });

  it.each([[true, 6.9, 1], [true, 7.1, 0], [false, 47.9, 1], [false, 48.1, 0]] as const)(
    'checks suppressor %s hearing at %sm', (suppressed, range, level) => {
      const { g, p, s } = scenario(pos(0, 20), 0, true);
      const officer = s.npcs.find(n => n.id === 'cop_foot_pawn')!;
      s.npcs = [officer];
      officer.pos = pos(range, 20);
      officer.yaw = -Math.PI / 2;
      p.ownedTools.push('suppressor');
      p.suppressorAttached = !suppressed;
      g.equipWeapon('pistol');
      const events = frame(g, { firePressed: true, suppressorTogglePressed: true });
      expect(events).toContainEqual(expect.objectContaining({ type: 'gunshot', fromPlayer: true, suppressed }));
      expect(p.wantedLevel).toBe(level);
    });

  it.each([['cam_jewelry', pos(98, 47), pos(98, 54)], ['cam_bank_vault', pos(-18, -114), pos(-18, -120)]] as const)(
    '%s and police cannot see through a full-height partition', (id, at, from) => {
      const { g, s, p } = scenario(at, 0, true);
      const cam = s.cameras.find(c => c.id === id)!;
      const cop = s.npcs.find(n => n.id === 'cop_foot_jewelry')!;
      s.npcs = [cop];
      s.cameras = [cam];
      cam.pos = elevated(from, 4.4);
      cam.fovHalfAngle = Math.PI;
      cop.pos = from;
      cop.yaw = yawTo(from, at);
      p.isMasked = true;
      frame(g);
      expect(p.hasLineOfSight).toBe(false);
      expect(cam.alertLevel).toBe(0);
      expect(p.wantedLevel).toBe(0);
      expect(hasLineOfSight(cam.pos, eye(p), boxes, closed)).toBe(false);
    });

  it('deploys a finite smoke cloud that cuts both camera and police LOS for 12s', () => {
    const { g, s, p } = scenario(pos(0, 20), 0, true);
    const cam = s.cameras[0], cop = s.npcs.find(n => n.id === 'cop_foot_pawn')!;
    s.npcs = [cop];
    s.cameras = [cam];
    // Keep the smoke sightline clear of the streetlamp at (0, 12.1).
    cam.pos = pos(1, 10, 3.4);
    cam.fovHalfAngle = Math.PI;
    cop.pos = pos(1, 10);
    cop.yaw = Math.PI;
    p.smokeCount = 1;
    expect(frame(g, { smokePressed: true, maskTogglePressed: true })).toContainEqual(
      expect.objectContaining({ type: 'smoke_deployed' }));
    expect(p.smokeCount).toBe(0);
    expect(s.smokeClouds[0]).toMatchObject({ radius: 5.5, maxSec: 12, remainingSec: 12 });
    expect(s.smokeClouds[0].pos.z).toBeCloseTo(16);
    expect(rayIntersectsSmoke(pos(0, 0), pos(0, 8), s.smokeClouds)).toBe(false);
    expect(p.hasLineOfSight).toBe(false);
    expect(p.wantedLevel).toBe(0);
    expect(cam.alertLevel).toBe(0);
    s.npcs = [];
    run(g, 11.95);
    expect(p.hasLineOfSight).toBe(false);
    frame(g);
    expect(s.smokeClouds).toHaveLength(0);
    expect(cam.alertLevel).toBeGreaterThan(0);
    expect(p.hasLineOfSight).toBe(true);
  });

  it('stops smoke throws before a solid wall', () => {
    const { p, s, g } = scenario(pos(-101, 45.5));
    p.smokeCount = 1;
    frame(g, { smokePressed: true });
    expect(s.smokeClouds[0].pos.z).toBeGreaterThan(44.25);
  });

  it.each([['breaker_jewelry', 'jewelry_store'], ['breaker_gallery', 'art_gallery'], ['breaker_bank', 'bank']])(
    'powers off only the cameras wired to %s', (id, buildingId) => {
      const spec = CITY_LAYOUT.heistNodes.find(n => n.id === id)!;
      const { g, s } = scenario(pos(spec.pos.x, spec.pos.z));
      run(g, spec.durationSec - 0.05, { interactHeld: true });
      expect(s.cameras.every(c => !c.powerOffRemaining)).toBe(true);
      expect(frame(g, { interactHeld: true })).toContainEqual(
        expect.objectContaining({ type: 'breaker_tripped', buildingId, durationSec: 45 }));
      for (const cam of s.cameras) expect(cam.powerOffRemaining).toBe(cam.buildingId === buildingId ? 45 : 0);
      run(g, 45);
      expect(s.cameras.every(c => c.powerOffRemaining < 1e-8)).toBe(true);
    });

  it.each([[false, 44, true], [false, 46, false], [true, 13, true], [true, 15, false]] as const)(
    'applies drill sound radius, quiet %s at %sm', (quiet, range, heard) => {
      const { g, p, s } = scenario(pos(0, -119), 0, true);
      const cop = s.npcs.find(n => n.id === 'cop_foot_bank_plaza')!;
      cop.pos = pos(0, -122 + range);
      cop.yaw = Math.PI;
      s.npcs = [cop];
      s.cameras = [];
      p.ownedTools.push('mini_drill');
      if (quiet) p.ownedTools.push('quiet_drill');
      p.isMasked = true;
      frame(g, { interactPressed: true });
      frame(g);
      expect(p.wantedLevel > 0).toBe(heard);
      s.npcs = [];
      const events = run(g, 6.95);
      expect(events.some(e => e.type === 'vault_open')).toBe(quiet);
      expect(events.some(e => e.type === 'drill_jam')).toBe(!quiet);
    });
});

describe('vehicle impacts and officer deployment', () => {
  it('conserves head-on momentum, reversing the stock car but not an armored car', () => {
    const ram = (hasChassis: boolean) => {
      const car = makeVehicle('getaway', 'getaway', { pos: pos(0, 2), yaw: 0 });
      applyTuning(car, { engineTier: 0, hasChassis, hasTires: false, isSupercar: false });
      const cop = makeVehicle('patrol', 'police', { pos: pos(0, -2), yaw: Math.PI });
      const a = vehicleSpecs(car), b = vehicleSpecs(cop);
      expect(a.mass).toBe(hasChassis ? 1.95 : 0.75);
      expect(b.mass).toBe(1.45);
      car.speed = cop.speed = 16;
      const momentum = car.speed * a.mass - cop.speed * b.mass;
      resolveVehicleCollisions([car, cop]);
      expect(car.speed * a.mass - cop.speed * b.mass).toBeCloseTo(momentum);
      expect(distance(car.pos, cop.pos)).toBeCloseTo(4.46);
      expect((car.pos.z - 2) / (-2 - cop.pos.z)).toBeCloseTo(b.mass / a.mass);
      expect(cop.hp).toBeLessThan(cop.maxHp);
      return { car, cop };
    };
    const stock = ram(false), heavy = ram(true);
    expect(stock.car.speed).toBeLessThan(0);
    expect(heavy.car.speed).toBeGreaterThan(0);
    expect(heavy.cop.speed).toBeLessThan(stock.cop.speed);
    expect(heavy.car.maxHp - heavy.car.hp).toBeLessThan((stock.car.maxHp - stock.car.hp) * 0.4);
  });

  it('transfers lateral momentum and rotates a cruiser in a glancing hit', () => {
    const car = makeVehicle('getaway', 'getaway', { pos: pos(-3, -1.15), yaw: -Math.PI / 2 });
    const cop = makeVehicle('patrol', 'police', { pos: pos(0, 0), yaw: 0 });
    car.speed = 18;
    resolveVehicleCollisions([car, cop]);
    expect(Math.abs(cop.yaw)).toBeGreaterThan(0.05);
    const x = cop.pos.x;
    driveVehicle(cop, idle, 0.05, [], closed);
    expect(cop.pos.x).toBeGreaterThan(x);
  });

  it.each([false, true])('stops, exits, pursues on foot and returns to a cruiser, clear %s', clear => {
    const { g, s, p } = scenario(pos(-124, -70), 0, true);
    const car = s.vehicles[1], officer = s.npcs.find(n => n.id === car.occupantDriverId)!;
    s.vehicles = [s.vehicles[0], car];
    s.npcs = [officer];
    car.speed = 8;
    p.isCriminal = true;
    frame(g);
    expect(car.speed).toBeLessThan(8);
    expect(officer.animState).toBe('seated');
    const events = run(g, 0.4);
    expect(events).toContainEqual(expect.objectContaining({
      type: 'vehicle_door', vehicleId: car.id, entering: false, isPlayer: false
    }));
    expect(officer.seatedInVehicleId).toBeNull();
    expect(car).toMatchObject({ speed: 0, occupantDriverId: null, driver: 'none' });
    expect(car.doorOpenProgress).toBeGreaterThan(0);
    run(g, 1.3);
    expect(distance(officer.pos, car.pos)).toBeGreaterThan(4);
    if (clear) Object.assign(p, { wantedLevel: 0, isCriminal: false, isMasked: false });
    else p.pos = pos(20, -70);
    expect(run(g, 3)).toContainEqual(expect.objectContaining({
      type: 'vehicle_door', vehicleId: car.id, entering: true, isPlayer: false
    }));
    expect(car.occupantDriverId).toBe(officer.id);
    expect(officer).toMatchObject({ animState: 'seated', seatedInVehicleId: car.id, pos: car.pos });
    expect(car.speed).toBeGreaterThan(0);
  });

  it('uses the wider 22m exit threshold indoors and follows the doorway path', () => {
    const { g, s, p } = scenario(pos(-105, 58), 0, true);
    const car = s.vehicles[1], officer = s.npcs.find(n => n.id === car.occupantDriverId)!;
    s.npcs = [officer];
    s.vehicles = [s.vehicles[0], car];
    car.pos = pos(-116, 74); // 19.4 m away, outside the new bar.
    car.yaw = 0;
    Object.assign(p, { wantedLevel: 1, heatCooldown: 12.5, heatCooldownMax: 12.5 });
    expect(frame(g)).toContainEqual(expect.objectContaining({ type: 'vehicle_door', entering: false }));
    run(g, 6);
    expect(getBuildingAt(officer.pos.x, officer.pos.z)).toBe('corner_store');
  });
});

describe('career and preferences', () => {
  it.each([[0, '新人泥棒', 15000], [14999, '新人泥棒', 15000], [15000, '街の強盗', 60000],
    [60000, 'プロ・ハイスター', 180000], [180000, '伝説の怪盗', 500000],
    [500000, 'キング・オブ・パームベイ', null]] as const)('assigns the lifetime rank at $%i', (amount, title, next) => {
    const s = createInitialWorld();
    s.stats.totalCashEarned = amount;
    updateRank(s.stats);
    expect(s.stats).toMatchObject({ rankTitle: title, nextRankCash: next });
  });

  it('hydrates legacy settings, merges key changes and keeps snapshots isolated', () => {
    const store = mockStorage();
    store.set('rob-run.settings.v2', JSON.stringify({ fov: 63 }));
    const g = new GameSimulation();
    expect(g.getSettings().keybinds).toEqual(DEFAULT_KEYBINDS);
    g.updateSettings({ keybinds: { interact: 'KeyJ', jugglerStop2: 'ArrowDown' } });
    g.updateSettings({ keybinds: { interact: 'Escape', sprint: '', jump: 'Key?', mask: 'Unidentified', mute: 'X'.repeat(21), reload: 'Digit9' } });
    const expected = { ...DEFAULT_KEYBINDS, interact: 'KeyJ', jugglerStop2: 'ArrowDown', reload: 'Digit9' };
    g.getSnapshot().settings.keybinds.jump = 'KeyK';
    g.getSettings().keybinds.jump = 'KeyL';
    expect(g.getSettings().keybinds).toEqual(expected);
    expect(new GameSimulation().getSettings()).toMatchObject({ fov: 63, keybinds: expected });
    expect(DEFAULT_KEYBINDS.jump).toBe('Space');
  });

  it('clamps settings, persists them separately and disables shake immediately', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key), setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key)
    });
    const g = new GameSimulation();
    g.startNewGame();
    g.updateSettings({ mouseSensitivity: -5, masterVolume: 4, fov: 10 });
    expect(g.getSettings()).toMatchObject({ mouseSensitivity: 0.2, masterVolume: 1, fov: 55 });
    g.equipWeapon('pistol');
    frame(g, { firePressed: true });
    expect(g.getCameraState().shake).toBeGreaterThan(0);
    g.updateSettings({ mouseSensitivity: 99, masterVolume: -9, fov: 100, cameraShake: false, reduceMotion: true });
    expect(g.getSettings().graphicsQuality).toBe('ultra');
    for (const graphicsQuality of ['high', 'standard', 'ultra'] as const) {
      g.updateSettings({ graphicsQuality });
      expect(new GameSimulation().getSettings().graphicsQuality).toBe(graphicsQuality);
    }
    g.updateSettings({ graphicsQuality: 'potato' as never });
    const settings = { mouseSensitivity: 2.5, masterVolume: 0, fov: 80, cameraShake: false, reduceMotion: true,
      graphicsQuality: 'ultra', keybinds: DEFAULT_KEYBINDS };
    expect(JSON.parse(store.get('rob-run.settings.v2')!)).toEqual(settings);
    expect(g.getCameraState()).toMatchObject({ fov: 80, shake: 0 });
    const another = new GameSimulation();
    another.continueGame();
    expect(another.getSettings()).toEqual(settings);
    another.equipWeapon('pistol');
    frame(another, { firePressed: true });
    expect(another.getCameraState().shake).toBe(0);
    another.resetSave();
    expect(new GameSimulation().getSettings()).toEqual(settings);
    another.updateSettings({ graphicsQuality: 'high' });
    expect(new GameSimulation().getSettings().graphicsQuality).toBe('high');
    store.set('rob-run.settings.v2', JSON.stringify({ graphicsQuality: 'potato' }));
    expect(new GameSimulation().getSettings().graphicsQuality).toBe('ultra');
  });

  it('softens camera extension and clamps the spring below the safehouse ceiling', () => {
    const { s, g, p } = scenario(pos(-10, 3), 0, false, 'home');
    expect(s.camera.pos.z).toBeLessThan(3.75);
    const start = s.camera.pos;
    const normal = updateCamera(s, 0.05, [], closed);
    s.settings.reduceMotion = true;
    const soft = updateCamera(s, 0.05, [], closed);
    expect(distance(soft.pos, start)).toBeLessThan(distance(normal.pos, start));
    p.pos = pos(-7, -4);
    run(g, 1.5, { lookDeltaPitch: -0.1 });
    expect(s.camera.pos.y).toBeLessThan(4.3);
    expect(s.camera.pos.y).toBeGreaterThan(3.5);
  });
});

it('disperses all twelve foot officers and returns the drivers to road patrol after a pursuit', { timeout: 20000 }, () => {
  // Reproduce the same traffic and patrol routes for the timed pursuit assertions.
  let seed = 42;
  vi.spyOn(Math, 'random').mockImplementation(() => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  });
  const { g, p, s } = scenario(pos(-105, 58), 0, true);
  const foot = s.npcs.filter(n => n.role === 'police' && !n.assignedVehicleId);
  Object.assign(p, { wantedLevel: 4, heatCooldown: 90, heatCooldownMax: 90 });
  // Smoke keeps the officers from arresting the player at their last known position.
  s.smokeClouds.push({ id: 'cover', pos: { ...p.pos }, radius: 5.5, maxSec: 90, remainingSec: 90 });
  run(g, 74);
  expect(foot.every(n => n.alerted && distance(n.pos, p.pos) < 4)).toBe(true);
  expect(s.vehicles.filter(v => v.kind === 'police').every(car => !car.occupantDriverId)).toBe(true);
  p.wantedLevel = 0;
  run(g, 35);
  expect(foot.every(n => !n.alerted && distance(n.pos, p.pos) > 10)).toBe(true);
  expect(s.vehicles.filter(v => v.kind === 'police').every(car => car.occupantDriverId && !car.sirenOn)).toBe(true);
});

it('restores a city save with tuned car, inventory, seated officers and open vault intact', () => {
  const map = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => map.get(key), setItem: (key: string, value: string) => map.set(key, value)
  });
  const { p, g, s } = scenario(pos(0, -119), 0, true);
  p.carTuning.engineTier = 2;
  applyTuning(s.vehicles[0], p.carTuning);
  loot(s);
  s.nodes.find(n => n.type === 'vault_door')!.status = 'looted';
  g.setPaused(true);
  const resumed = new GameSimulation();
  resumed.continueGame();
  const city = resumed.getSnapshot();
  expect(city.currentMap).toBe('city');
  expect(city.player.lootBag).toEqual(p.lootBag);
  expect(city.vehicles[0].tuning).toEqual(p.carTuning);
  expect(city.npcs.filter(n => n.role === 'police' && n.seatedInVehicleId)).toHaveLength(5);
  run(resumed, 1.25, { forward: 1 });
  expect(resumed.getSnapshot().player.pos.z).toBeLessThan(-124);
});

describe('police lethality, reinforcements and suppressed stealth fixes', () => {
  it('silently eliminates a lone clerk with a suppressed pistol without alerting police', () => {
    const { g, s, p } = scenario(pos(-96.5, 52.5), -Math.PI / 2, true);
    const clerk = s.npcs.find(n => n.id === 'clerk_store_1')!;
    const outsideCop = s.npcs.find(n => n.id === 'cop_foot_store')!;
    s.npcs = [clerk, outsideCop];
    s.cameras = [];
    outsideCop.pos = pos(-87, 52.5);
    p.ownedTools.push('suppressor');
    p.suppressorAttached = true;
    p.isMasked = true;
    p.yaw = yawTo(p.pos, clerk.pos);
    g.equipWeapon('pistol');
    run(g, 0.5, { aimHeld: true });
    const events = frame(g, { aimHeld: true, firePressed: true });
    expect(events).toContainEqual(expect.objectContaining({ type: 'gunshot', fromPlayer: true, suppressed: true }));
    expect(clerk.alive).toBe(false);
    expect(p.wantedLevel).toBe(0);
  });

  it('destroys an indoor camera silently even with a cop standing 5m away behind the wall', () => {
    const { g, s, p } = scenario(pos(94.5, 52.0), 0, true);
    const cam = s.cameras.find(c => c.id === 'cam_jewelry')!;
    const cop = s.npcs.find(n => n.id === 'cop_foot_jewelry')!;
    s.cameras = [cam];
    s.npcs = [cop];
    // Placed outside the east wall, ~4.5m from player on the other side of the wall.
    cop.pos = pos(103.5, 52.0);
    p.ownedTools.push('suppressor');
    p.suppressorAttached = true;
    p.yaw = yawTo(p.pos, cam.pos);
    p.pitch = Math.atan2(cam.pos.y - eye(p).y, distance(p.pos, cam.pos));
    g.equipWeapon('pistol');
    run(g, 0.5, { aimHeld: true });
    const events = frame(g, { aimHeld: true, firePressed: true });
    expect(events).toContainEqual(expect.objectContaining({ type: 'gunshot', fromPlayer: true, suppressed: true }));
    expect(cam.disabled).toBe(true);
    expect(p.wantedLevel).toBe(0);
  });

  it('deals lethal police bullet damage that scales with Wanted level', () => {
    const checkDamage = (wanted: 1 | 4) => {
      const { g, s, p } = scenario(pos(0, -84), 0, true);
      const cop = s.npcs.find(n => n.id === 'cop_foot_bank_plaza')!;
      s.npcs = [cop];
      s.cameras = [];
      cop.pos = pos(10, -84);
      cop.yaw = Math.PI / 2;
      p.wantedLevel = wanted;
      p.heat = wanted * 25;
      p.isCriminal = true;
      p.hp = p.maxHp;
      p.armor = 0;
      const events = frame(g);
      const shot = events.find(e => e.type === 'player_damaged' && e.source === 'bullet');
      expect(shot).toBeDefined();
      return shot && shot.type === 'player_damaged' ? shot.amount : 0;
    };
    expect(checkDamage(1)).toBe(21);
    expect(checkDamage(4)).toBe(30);
  });

  it('dispatches replacement staffed cruisers when cruiser officers are killed', () => {
    const { g, s, p } = scenario(pos(0, -84), 0, true);
    s.cameras = [];
    Object.assign(p, { wantedLevel: 4, heat: 100, isCriminal: true, heatCooldown: 90, heatCooldownMax: 90 });
    frame(g);
    const initialLive = () => s.npcs.filter(n => n.alive && n.role === 'police' && n.assignedVehicleId).length;
    expect(initialLive()).toBe(6);
    const victim = s.npcs.find(n => n.alive && n.assignedVehicleId)!;
    victim.alive = false;
    victim.hp = 0;
    victim.animState = 'down';
    const car = s.vehicles.find(v => v.id === victim.assignedVehicleId)!;
    car.occupantDriverId = null;
    victim.seatedInVehicleId = null;
    expect(initialLive()).toBe(5);
    run(g, 5.5);
    expect(initialLive()).toBe(6);
    expect(s.vehicles.filter(v => v.kind === 'police').length).toBeLessThanOrEqual(6);
  });
});

describe('v4 inventory, cash and persistence', () => {
  it('moves loot and cash at home, enforces capacity and draws only the purchase shortfall from the vault', () => {
    const { g, s, p } = scenario(pos(-10, -5), 0, false, 'home');
    loot(s);
    p.cash = 5000;
    g.openInventory();
    expect(s).toMatchObject({ phase: 'inventory', inventoryHomeAccess: true });
    g.depositVault(500);
    expect(p.vaultCash).toBe(0);
    g.stashLootItem('goods');
    expect(p).toMatchObject({ lootBag: [], lootWeight: 0, lootValue: 0 });
    p.maxLootWeight = 4;
    g.takeStashItem('goods');
    expect(p.homeStash).toHaveLength(1);
    p.maxLootWeight = 40;
    g.takeStashItem('goods');
    expect(p).toMatchObject({ homeStash: [], lootWeight: 6, lootValue: 1200 });
    g.dropLootItem('goods');
    expect(p.lootValue).toBe(0);
    g.openInventory();
    frame(g, { interactPressed: true });
    expect(g.buyItem('home_safe').ok).toBe(true);
    g.closeShop();
    g.openInventory();
    g.depositVault(2800);
    g.withdrawVault(100);
    g.withdrawVault(-100);
    g.depositVault(Infinity);
    expect(p).toMatchObject({ cash: 300, vaultCash: 2700 });
    g.closeInventory();
    frame(g, { interactPressed: true });
    expect(g.buyItem('lockpick').ok).toBe(true);
    expect(p).toMatchObject({ cash: 0, vaultCash: 2100 });
  });

  it('protects the stash and vault from remote access and saves the date, gear and modal-free continuation', () => {
    const storage = mockStorage();
    const { p, g, s } = scenario(pos(18, 74));
    loot(s);
    Object.assign(p, { hasHomeSafe: true, vaultCash: 5000, medkitCount: 2, hp: 25 });
    p.ownedWeapons.push('shotgun');
    p.ownedTools.push('suppressor');
    g.openInventory();
    expect(s.inventoryHomeAccess).toBe(false);
    g.stashLootItem('goods');
    g.withdrawVault(1000);
    g.depositVault(300);
    g.equipWeapon('shotgun');
    g.toggleSuppressor();
    g.useMedkit();
    expect(p).toMatchObject({ cash: 600, vaultCash: 5000, lootValue: 1200, hp: 85, medkitCount: 1, homeStash: [] });
    vi.spyOn(Date, 'now').mockReturnValue(1234567);
    g.manualSave();
    expect(storage.has('rob-run.looty-bay.v4')).toBe(true);
    expect(g.hasSaveData()).toBe(true);
    expect(frame(g)).toEqual(expect.arrayContaining([{ type: 'medkit_used', healed: 60 }, { type: 'saved' },
      expect.objectContaining({ type: 'toast', message: 'セーブしました' })]));
    g.closeInventory();
    frame(g, { medkitPressed: true, firePressed: true });
    g.openInventory();
    g.returnToTitle();
    expect(s).toMatchObject({ phase: 'title', inventoryHomeAccess: false, activeInteraction: null });
    g.continueGame();
    expect(g.getSnapshot()).toMatchObject({ phase: 'playing', currentMap: 'city',
      player: { hp: 100, medkitCount: 0, suppressorAttached: true, lastSavedAt: 1234567,
        weaponState: { id: 'shotgun', magAmmo: 7, reserveAmmo: 40 } } });
  });

  it('fires five diverging pellets at the storefront and switches to accurate automatic rifle ADS', () => {
    const { p, g, s } = scenario(pos(-94, 65));
    p.ownedWeapons.push('smg','shotgun','rifle');
    frame(g, { weaponSlotPressed: 2 });
    expect(p.weaponState).toMatchObject({ magSize: 28, reserveAmmo: 168 });
    const events = frame(g, { weaponSlotPressed: 3, firePressed: true, firstPersonTogglePressed: true });
    const shots = events.filter(e => e.type === 'gunshot');
    expect(shots).toHaveLength(5);
    expect(new Set(shots.map(e => e.dir.x)).size).toBeGreaterThan(2);
    expect(s.brokenGlassIds).toContain('glass_corner_store_1');
    expect(p.weaponState).toMatchObject({ magSize: 8, magAmmo: 7, reserveAmmo: 40 });
    expect(s.camera.isFirstPerson).toBe(false);
    run(g, 1);
    frame(g, { weaponSlotPressed: 4, firstPersonTogglePressed: true });
    expect(s.camera.isFirstPerson).toBe(true);
    expect(p.weaponState).toMatchObject({ magSize: 30, reserveAmmo: 150 });
    const clerk = s.npcs.find(n => n.id === 'clerk_store_1')!;
    clerk.pos = pos(-94, 59);
    frame(g, { firePressed: true });
    expect(clerk.hp).toBe(58);
    run(g, 0.1, { fireHeld: true });
    expect(p.weaponState.magAmmo).toBe(29);
    g.step(0.02, { ...idle, fireHeld: true });
    expect(clerk.hp).toBe(16);
    frame(g, { weaponSlotPressed: 1 });
    expect(p.weaponState).toMatchObject({ id: 'pistol', magSize: 12, reserveAmmo: 60 });
  });

  it('keeps the clock, surveillance and police running during searches and closes on capture', () => {
    const { p, g, s } = scenario(pos(-97,54.5), 0, true);
    const cop = s.npcs.find(n => n.id === 'cop_foot_store')!;
    s.npcs = [cop];
    cop.pos = pos(-97,59);
    cop.yaw = 0;
    p.isMasked = true;
    frame(g, { interactPressed: true });
    const yaw = s.cameras[0].currentYaw;
    run(g, 0.25);
    expect(s.phase).toBe('looting');
    expect(s.cameras[0].currentYaw).not.toBe(yaw);
    expect(s.time.hour).toBeCloseTo(8 + 0.3 / 60, 8);
    expect(p.hp).toBe(79);
    expect(cop.pos.z).toBeLessThan(59);
    run(g, 0.5);
    expect(s).toMatchObject({ phase: 'caught', activeContainer: null });
  });
});

describe('Golden Palm Casino', () => {
  function table(game: keyof typeof CASINO_STATIONS) {
    const spec = CASINO_LAYOUT.heistNodes.find(n => n.id === (game === 'juggler' ? 'juggler_20_1' : 'casino_' + game))!;
    const setup = scenario(pos(spec.pos.x, spec.pos.z), 0, false, 'casino');
    frame(setup.g, { interactPressed: true });
    expect(setup.s).toMatchObject({ phase: 'casino', casino: { activeGame: game } });
    return setup;
  }

  function sounds(events: GameEvent[]) {
    return events.flatMap(e => e.type === 'casino_sfx' ? [e.kind] : []);
  }

  it.each([19.1, 21.6])('returns to the plaza using interact at z=%s with a clear getaway spawn', z => {
    const { g } = scenario(pos(-2.6, z), 0, false, 'casino');
    expect(frame(g, { interactPressed: true })).toContainEqual({ type: 'map_changed', map: 'city' });
    const { player, vehicles } = g.getSnapshot();
    expect(player.pos).toEqual(CITY_LAYOUT.casinoPlazaReturn.pos);
    const [car, ...traffic] = vehicles;
    expect(car.pos).toEqual(pos(-12, 115.5));
    expect(traffic.every(v => distance(v.pos, car.pos) > 5)).toBe(true);
    expect(resolveCircleAABB(car.pos, 2.3, 1.55, boxes, closed)).toEqual(car.pos);
  });

  it('walks through the front entrance into the city without pressing interact', () => {
    const { g } = scenario(pos(0, 21.5), Math.PI, false, 'casino');
    const events = run(g, 0.65, { forward: 1 });
    expect(events.filter(e => e.type === 'map_changed')).toEqual([{ type: 'map_changed', map: 'city' }]);
    expect(g.getSnapshot().currentMap).toBe('city');
  });

  describe('Juggler', () => {
    const step = Math.PI * 2 / JUGGLER_REEL_STOPS;
    const orders = [[0,1,2], [0,2,1], [1,0,2], [1,2,0], [2,0,1], [2,1,0]] as const;
    const saveKey = 'rob-run.looty-bay.v4';
    function machine() {
      const { g, s, p } = table('juggler');
      p.cash = 10000;
      const j = s.casino.jugglerMachines[0];
      function stop(bases: number[], order: readonly (0 | 1 | 2)[] = orders[0]) {
        bases.forEach((v, i) => j.reelAngles[i] = (v - 0.1) * step);
        for (const i of order) {
          g.jugglerStop(i);
          const slip = j.reelSlipFrames[i];
          expect(slip).toBeGreaterThanOrEqual(0);
          expect(slip).toBeLessThanOrEqual(4);
          expect(j.reelStoppedIndex[i]).toBe((bases[i] + slip + 21) % 21);
          expect(j.reelAngles[i]).toBeCloseTo(j.reelStoppedIndex[i]! * step);
        }
        return frame(g);
      }
      return { g, s, p, j, stop };
    }

    function cabinet() {
      const j = createInitialJuggler(CASINO_LAYOUT.jugglerMachines[0]);
      const engine = new JugglerEngine([j]);
      const clock = engine.clocks.get(j.id)!;
      const events: GameEvent[] = [];
      j.credit = 50;
      function spin(now = 0, bet: 1 | 2 | 3 = 3) {
        engine.bet(j, bet, events);
        engine.pull(j, now, events);
      }
      function stop(bases: number[], order: readonly (0 | 1 | 2)[] = orders[0]) {
        bases.forEach((v, i) => j.reelAngles[i] = v * step);
        for (const reel of order) engine.stop(j, reel, events);
      }
      return { j, engine, clock, events, spin, stop };
    }

    it('parks on three sevens, with grape above and BAR below the right seven, and spins at 8.25 rad/s', () => {
      const { j, engine, events, spin } = cabinet();
      expect(j.reelStoppedIndex).toEqual([9,19,19]);
      expect(j.reelAngles).toEqual([9 * step, 19 * step, 19 * step]);
      expect([JUGGLER_REELS.left[9], JUGGLER_REELS.center[19]]).toEqual(['seven','seven']);
      expect(JUGGLER_REELS.right.slice(18)).toEqual(['bar','seven','grape']);
      spin();
      engine.update(j, 0.2, 0.2, events);
      expect(j.reelAngles[0]).toBeCloseTo(9 * step + 8.25 * 0.2);
    });

    const flags: JugglerFlag[] = ['miss','grape','replay','bell','pierrot','big_solo','reg_solo','bonus_grape',
      'cherry_single','cherry_double','big_cherry_single','reg_cherry_single','big_cherry_double','reg_cherry_double'];
    const windowAt = (strip: readonly string[], index: number) => [-1,0,1].map(row => strip[(index + row + 21) % 21]);

    it.each(flags)('controls %s across all 21 bases and all six stop orders', flag => {
      vi.spyOn(Math, 'random').mockReturnValue(0.99);
      for (const order of orders) for (let base = 0; base < 21; base++) {
        const { j, clock, spin, stop } = cabinet();
        if (flag === 'bonus_grape') j.activeBonus = 'big';
        spin();
        clock.flag = flag;
        const bases = [base, (base + 7) % 21, (base + 15) % 21];
        stop(bases, order);
        expect(j.reelSlipFrames.every(s => s >= 0 && s <= 4)).toBe(true);
        expect(j.reelStoppedIndex).toEqual(bases.map((v,i) => (v + j.reelSlipFrames[i]) % 21));
        const [l, c, r] = j.reelStoppedIndex as number[];
        const left = windowAt(JUGGLER_REELS.left, l);
        expect(left[1]).not.toBe('cherry');
        if (!flag.includes('cherry')) {
          expect(left).not.toContain('cherry');
          if (flag === 'grape' || flag === 'bonus_grape') expect(j.payoutRemaining).toBe(flag === 'grape' ? 8 : 14);
          if (flag === 'replay') expect(j.isReplayBet).toBe(true);
          continue;
        }
        const reachable = [0,1,2,3,4].some(slip => [0,2].some(i =>
          windowAt(JUGGLER_REELS.left, base + slip)[i] === 'cherry'));
        expect(left.includes('cherry')).toBe(reachable);
        expect(j.payoutRemaining).toBe(reachable ? 2 : 0);
        const center = windowAt(JUGGLER_REELS.center, c);
        expect(windowAt(JUGGLER_REELS.right, r)).not.toContain('cherry');
        if (flag.endsWith('single')) expect(center).not.toContain('cherry');
        else {
          expect(center).toContain('cherry');
          if (reachable) expect([center[1], center[left.indexOf('cherry')]]).toContain('cherry');
        }
        if (/^(big|reg)_/.test(flag)) {
          expect(j.activeBonus).toBeNull();
          expect(j.gogoLit).toBe(true);
          expect(j.dataLamp.pekaCount).toBe(1);
        }
      }
    });

    it.each(['big_cherry_single','reg_cherry_single','big_cherry_double','reg_cherry_double'] as const)(
      'keeps a pre-announced %s off the bonus lines even when Center stops last', flag => {
        for (const order of orders) for (const base of [18,19]) {
          const { j, clock, spin, stop } = cabinet();
          vi.spyOn(Math, 'random').mockReturnValue(0.99);
          spin();
          clock.flag = flag;
          j.pendingBonus = flag.startsWith('big') ? 'big' : 'reg';
          j.gogoLit = j.gogoPreAnnounced = true;
          stop([19,15,base], order);
          const [l,c,r] = j.reelStoppedIndex as number[];
          const left = windowAt(JUGGLER_REELS.left, l), center = windowAt(JUGGLER_REELS.center, c);
          const right = windowAt(JUGGLER_REELS.right, r);
          for (const [x,y,z] of [[0,0,0],[1,1,1],[2,2,2],[0,1,2],[2,1,0]]) {
            expect(left[x] === 'seven' && center[y] === 'seven' && ['seven','bar'].includes(right[z])).toBe(false);
          }
          expect(j.gogoLit).toBe(true);
          expect(j.activeBonus).toBeNull();
        }
      });

    it.each([['big',0,19,21,294,252], ['reg',0.0033,18,8,112,96]] as const)(
      'aligns a solo %s immediately and accounts for every bonus medal', (bonus,roll,right,games,gross,net) => {
        const { j, engine, clock, events, spin, stop } = cabinet();
        vi.spyOn(Math,'random').mockReturnValueOnce(roll).mockReturnValue(0.99);
        clock.hasPreviousBonus = true;
        spin();
        expect(j.gogoLit).toBe(false);
        stop([9,19,right]);
        expect(j).toMatchObject({ activeBonus: bonus, pendingBonus: null, bonusMedalsRemaining: gross,
          premiumEffect: 'none', gogoLit: false, dataLamp: { pekaCount: 1 } });
        expect(clock.hasPreviousBonus).toBe(true);
        const balance = j.credit + j.trayMedals;
        for (let i = 1; i <= games; i++) {
          engine.bet(j, 1, events);
          expect(j.betMedals).toBe(0);
          spin(5 * i, i % 2 ? 2 : 3);
          expect(j.betMedals).toBe(2);
          stop([1,0,2]);
          expect(j.payoutRemaining).toBe(14);
          engine.update(j, 1.2, 5 * i + 1.2, events);
          expect(j.activeBonus).toBe(i < games ? bonus : null);
          expect(j.bonusMedalsRemaining).toBe(gross - i * 14);
        }
        expect(j.credit + j.trayMedals - balance).toBe(net);
        expect(j.bonusMedalsWon).toBe(gross);
        expect(j.bonusCountDisplay).toBe(gross);
        expect(j.specialBgm).toBe(bonus === 'big' ? 'gunkan' : 'none');
        spin(5 * games + 2);
        expect(j.phase).toBe('waiting');
        expect(j.bonusCountDisplay).toBe(gross);
        engine.update(j, 2.1, 5 * games + 4.1, events);
        expect(j.phase).toBe('spinning');
        expect(j.bonusCountDisplay).toBe(0);
        expect(j.specialBgm).toBe('none');
      });

    it('uses silent 25% pre-announcement and splits the remaining 75% evenly between GAKO and silence', () => {
      const random = vi.spyOn(Math, 'random').mockReturnValue(0);
      let pre = 0, gako = 0, silent = 0;
      for (let i = 0; i < 100; i++) for (const soundRoll of [0.499,0.5]) {
        const { j, events, spin, stop } = cabinet();
        random.mockReturnValueOnce(0.0033).mockReturnValueOnce((i + 0.5) / 100).mockReturnValueOnce(soundRoll);
        spin();
        expect(sounds(events)).not.toContain('juggler_gako');
        expect(j.gogoLit).toBe(j.gogoPreAnnounced);
        stop([1,2,3]);
        expect(j).toMatchObject({ gogoLit: true, pendingBonus: 'reg', premiumEffect: 'none', dataLamp: { pekaCount: 1 } });
        if (j.gogoPreAnnounced) {
          expect(sounds(events)).not.toContain('juggler_gako');
          pre++;
        } else if (sounds(events).includes('juggler_gako')) gako++;
        else silent++;
        random.mockReset().mockReturnValue(0);
      }
      expect([pre,gako,silent]).toEqual([50,75,75]);
    });

    it.each([['rainbow',0],['chance_only',0.25],['silent_start',0.5],['late_gako',0.75]] as const)(
      'persists the BIG-only %s effect until alignment and respects its sound timing', (effect,choice) => {
        const { j, events, clock, engine, spin, stop } = cabinet();
        const random = vi.spyOn(Math,'random').mockReturnValueOnce(0).mockReturnValueOnce(0.1599)
          .mockReturnValueOnce(choice).mockReturnValue(0);
        spin();
        expect(sounds(events).includes('juggler_lever')).toBe(effect !== 'silent_start');
        expect(j.gogoPreAnnounced).toBe(effect === 'rainbow' || effect === 'chance_only');
        expect(sounds(events)).not.toContain('juggler_gako');
        stop([1,2,3]);
        expect(j).toMatchObject({ premiumEffect: effect, pendingBonus: 'big', gogoLit: true, dataLamp: { pekaCount: 1 } });
        if (effect === 'late_gako') {
          expect(clock.lateGakoSec).toBe(0.45);
          engine.update(j,0.449,0.449,events);
          expect(sounds(events)).not.toContain('juggler_gako');
          engine.update(j,0.001,0.45,events);
          engine.update(j,1,1.45,events);
          expect(sounds(events).filter(s => s === 'juggler_gako')).toHaveLength(1);
          expect(clock.lateGakoSec).toBe(0);
        }
        random.mockReturnValue(0.99);
        spin(5);
        expect(j.premiumEffect).toBe(effect);
        stop([9,19,19]);
        expect(j).toMatchObject({ activeBonus: 'big', premiumEffect: 'none', gogoLit: false, dataLamp: { pekaCount: 1 } });
      });

    it('cancels a queued delayed GAKO if the bonus aligns before the delay expires', () => {
      const { j, clock, engine, events, spin, stop } = cabinet();
      vi.spyOn(Math, 'random').mockReturnValueOnce(0).mockReturnValueOnce(0.1).mockReturnValueOnce(0.8).mockReturnValue(0.99);
      spin();
      engine.update(j, 5, 5, events);
      stop([1,2,3]);
      expect(clock.lateGakoSec).toBe(0.45);
      spin(5.1);
      stop([9,19,19]);
      expect(j.activeBonus).toBe('big');
      engine.update(j, 0.5, 5.6, events);
      expect(sounds(events)).not.toContain('juggler_gako');
    });

    it.each([1,2,10,11,22,33,44,55,66,77,88,99,100,110])('selects the correct BIG fanfare on game %i', games => {
      const { j, clock, events, spin, stop } = cabinet();
      clock.hasPreviousBonus = true;
      j.dataLamp.currentGames = games - 1;
      vi.spyOn(Math, 'random').mockReturnValueOnce(0).mockReturnValueOnce(0.16).mockReturnValue(0);
      spin();
      expect(j).toMatchObject({ premiumEffect: 'none', gogoPreAnnounced: true });
      stop([9,19,19]);
      const special = games === 1 ? 'gunkan' : games < 100 && games % 11 === 0 ? 'destiny' : 'none';
      expect(j.specialBgm).toBe(special);
      expect(sounds(events)).toContain('juggler_fanfare_' + (special === 'none' ? 'big' : special));
      expect(j.dataLamp.pekaCount).toBe(1);
    });

    it('resets premium effects and previous bonus history on rollover, excluding the first BIG of a day', () => {
      const { j, engine, events, clock, spin, stop } = cabinet();
      clock.hasPreviousBonus = true;
      j.premiumEffect = 'rainbow';
      engine.rollover([j]);
      expect(clock.hasPreviousBonus).toBe(false);
      expect(j.premiumEffect).toBe('none');
      vi.spyOn(Math,'random').mockReturnValueOnce(0).mockReturnValue(0.99);
      spin();
      stop([9,19,19]);
      expect(j.specialBgm).toBe('none');
      expect(sounds(events)).toContain('juggler_fanfare_big');
    });

    it('round-trips delayed GAKO and bonus history, and supplies defaults for old machines and clocks', () => {
      const store = mockStorage();
      const { g,j,stop } = machine();
      j.credit = 10;
      vi.spyOn(Math,'random').mockReturnValueOnce(0).mockReturnValueOnce(0.1).mockReturnValueOnce(0.8).mockReturnValue(0.99);
      g.jugglerBet(3);
      g.jugglerLever();
      stop([1,2,3]);
      g.manualSave();
      const data = JSON.parse(store.get(saveKey)!);
      const clock = data.spinClocks[0][1];
      expect(clock.lateGakoSec).toBeCloseTo(0.4);
      clock.hasPreviousBonus = true;
      store.set(saveKey, JSON.stringify(data));
      const restored = new GameSimulation();
      restored.continueGame();
      expect(sounds(run(restored, 0.35))).not.toContain('juggler_gako');
      expect(sounds(frame(restored))).toContain('juggler_gako');
      restored.manualSave();
      expect(readSave()!.spinClocks![0][1]).toMatchObject({ lateGakoSec: 0, hasPreviousBonus: true });

      delete clock.lateGakoSec;
      delete clock.hasPreviousBonus;
      delete data.world.casino.jugglerMachines[0].premiumEffect;
      delete data.world.casino.jugglerMachines[0].specialBgm;
      store.set(saveKey, JSON.stringify(data));
      const legacy = new GameSimulation();
      legacy.continueGame();
      legacy.manualSave();
      expect(legacy.getSnapshot().casino.jugglerMachines[0]).toMatchObject({ premiumEffect: 'none', specialBgm: 'none' });
      expect(readSave()!.spinClocks![0][1]).toMatchObject({ lateGakoSec: 0, hasPreviousBonus: false });
    });

    it('keeps all nine cabinets private, uses independent odds and resets today at midnight', () => {
      const storage = mockStorage();
      const { s, g, j } = machine();
      expect(s.casino.jugglerMachines.map(m => m.denom)).toEqual([20,20,20,100,100,100,500,500,500]);
      const before = j.dataLamp.prevDay1Peka;
      expect(before).toBeGreaterThan(0);
      Object.assign(j.dataLamp, { totalGames: 70, bbCount: 2, rbCount: 1, pekaCount: 3 });
      s.time.hour = 24 - 0.05 / 60;
      const random = vi.spyOn(Math, 'random').mockReturnValue(0.999);
      frame(g);
      expect(random).toHaveBeenCalledTimes(9);
      expect(s.time.dayCount).toBe(2);
      expect(j.dataLamp).toMatchObject({ prevDay2Peka: before, prevDay1Peka: 3, prevDay1Bb: 2,
        totalGames: 0, bbCount: 0, rbCount: 0, pekaCount: 0, slumpPoints: [0], bonusHistoryBars: [] });
      for (const m of g.getSnapshot().casino.jugglerMachines) expect(m).not.toHaveProperty('setting');
      g.manualSave();
      expect(storage.get(saveKey)).not.toContain('"setting":');
      // This roll falls inside the high-rate BIG interval but outside the low-rate one.
      j.credit = 9;
      random.mockReturnValueOnce(0.0028).mockReturnValue(0.99);
      g.jugglerBet(3);
      g.jugglerLever();
      for (const i of orders[0]) g.jugglerStop(i);
      expect(j.activeBonus).toBe('big');
    });

    it.each(CASINO_LAYOUT.jugglerMachines)('uses the correct seat, view and sand unit for $id', spec => {
      const { g,s,p } = scenario({ ...spec.seatPos },0,false,'casino');
      frame(g,{ interactPressed: true });
      const m = s.casino.jugglerMachines.find(j => j.id === spec.id)!;
      expect(s.casino.activeJugglerId).toBe(spec.id);
      expect(p.activeJugglerId).toBe(spec.id);
      expect(s.camera).toMatchObject({ pos: pos(spec.pos.x + 2.52, spec.pos.z - 0.64,1.46),
        lookAt: pos(spec.pos.x + 0.20,spec.pos.z + 0.02,1.24), fov: 58, isFirstPerson: false });
      p.cash = 1000;
      g.jugglerCashIn(1000);
      expect(p.cash).toBe(0);
      expect(m.trayMedals).toBe(1000 / spec.denom);
      g.jugglerBet(3);
      g.jugglerLever();
      expect(m).toMatchObject({ phase: 'idle', credit: 0, betMedals: 0, statusLamps: { insertMedals: true } });
      expect(sounds(frame(g))).toEqual(['juggler_sand_dispense']);
    });

    it('locks the card, dispenses thousands and auto-ejects to the settlement balance', () => {
      const { g, p, j, s } = machine();
      p.cash = 30000;
      g.jugglerCashIn(10000);
      g.jugglerDispenseMedals();
      g.jugglerCashIn(10000);
      expect(j).toMatchObject({ icCardBalance: 9000, trayMedals: 50, credit: 0 });
      expect(p.cash).toBe(20000);
      g.jugglerEjectCard();
      g.jugglerCashIn(10000);
      g.closeCasino();
      expect(sounds(frame(g)).filter(name => name === 'juggler_card_eject')).toHaveLength(2);
      expect(j.icCardBalance).toBe(0);
      expect(p.icCardBalance).toBe(19000);
      g.settleIcCard();
      expect(p.cash).toBe(10000);
      p.pos = pos(23,11.5);
      frame(g,{ interactPressed: true });
      expect(s).toMatchObject({ phase: 'settlement', exchangeMode: 'ic_settlement' });
      g.settleIcCard();
      g.settleIcCard();
      expect(p).toMatchObject({ cash: 29000, icCardBalance: 0 });
      g.closeExchange();
      expect(s.phase).toBe('playing');
    });

    it('accelerates held insertion, caps credit at 50 and ejects into the tray', () => {
      const { j, g, p } = machine();
      g.jugglerCashIn(1000);
      g.jugglerCashIn(1000);
      frame(g,{ jugglerInsertPressed: true, jugglerInsertHeld: true });
      expect(j.credit).toBe(1);
      run(g,0.2,{ jugglerInsertHeld: true });
      expect(j.credit).toBe(1);
      run(g,0.75,{ jugglerInsertHeld: true });
      expect(j.credit).toBeGreaterThanOrEqual(5);
      expect(j.credit).toBeLessThan(9);
      const previous = j.credit;
      run(g,1,{ jugglerInsertHeld: true });
      expect(j.credit - previous).toBeGreaterThanOrEqual(9);
      expect(j.credit - previous).toBeLessThanOrEqual(10);
      run(g,5,{ jugglerInsertHeld: true });
      expect(j).toMatchObject({ credit: 50, trayMedals: 50, playerOwnedMedals: true });
      g.jugglerEjectCredits();
      expect(j).toMatchObject({ credit: 0, trayMedals: 100, ejectButtonPress: 1 });
      expect(sounds(frame(g))).toContain('juggler_eject');
      g.jugglerCollectTray(j.id);
      g.jugglerInsertMedalStep();
      expect(p.medals[20]).toBe(99);
      expect(j.credit).toBe(1);
    });

    it('requires credit and an explicit bet, locks reels independently and enforces 4.1s between starts', () => {
      const { g,j,stop } = machine();
      vi.spyOn(Math,'random').mockReturnValue(0.99);
      j.credit = 2;
      g.jugglerBet(3);
      g.jugglerLever();
      expect(j).toMatchObject({ phase: 'idle', credit: 2, betMedals: 0 });
      j.credit = 8;
      g.jugglerBet(3);
      g.jugglerBet(1);
      expect(j).toMatchObject({ credit: 5, betMedals: 3, statusLamps: { start: true } });
      g.jugglerLever();
      g.jugglerLever();
      expect(j.reelSpinning).toEqual([true,true,true]);
      stop([1,2,3]);
      g.jugglerBet(1);
      g.jugglerLever();
      expect(j.phase).toBe('waiting');
      expect(j.waitRemainingSec).toBeCloseTo(4.05);
      expect(j.statusLamps.wait).toBe(true);
      expect(sounds(run(g,4))).toContain('juggler_wait');
      expect(j.phase).toBe('waiting');
      frame(g);
      expect(j.phase).toBe('spinning');
      expect(j.statusLamps.wait).toBe(false);
      g.jugglerStop(1);
      g.jugglerStop(1);
      expect(j.reelSpinning).toEqual([true,false,true]);
      expect(j.dataLamp.totalGames).toBe(2);
    });

    it('carries a replay bet into the next spin for free', () => {
      const { g,j,stop } = machine();
      j.credit = 3;
      vi.spyOn(Math,'random').mockReturnValue(0.28);
      g.jugglerBet(3);
      g.jugglerLever();
      stop([4,1,1]);
      expect(j).toMatchObject({ credit: 0, isReplayBet: true, betMedals: 3, statusLamps: { replay: true, start: true } });
      g.jugglerBet(1);
      g.jugglerLever();
      expect(j.phase).toBe('waiting');
    });

    it.each(['single','double'] as const)('lands a %s corner cherry and drains one medal per tick', kind => {
      const random = vi.spyOn(Math,'random').mockReturnValue(0);
      const { g,j,stop,p } = machine();
      // Single cherry is 100% bonus-guaranteed (ペカ濃厚) during normal play;
      // 0.02 lands inside the 95% non-bonus double cherry slice.
      random.mockReturnValue(kind === 'single' ? 0.00425 : 0.02);
      j.credit = 50;
      g.jugglerBet(1);
      g.jugglerLever();
      stop([3,17,3]);
      expect(j.lastCherryKind).toBe(kind);
      expect(j.gogoLit).toBe(kind === 'single');
      const [left,center] = j.reelStoppedIndex as number[];
      expect([left-1,left+1].some(i => JUGGLER_REELS.left[i] === 'cherry')).toBe(true);
      expect([-1,0,1].some(row => JUGGLER_REELS.center[(center + row + 21) % 21] === 'cherry')).toBe(kind === 'double');
      expect(j).toMatchObject({ phase: 'payout', payoutRemaining: 2, payoutDisplay: 2, credit: 49 });
      const events = g.step(0.035,idle);
      expect(sounds(events)).toEqual(['juggler_payout_tick']);
      expect(j).toMatchObject({ credit: 50, payoutRemaining: 1, payoutDisplay: 1 });
      expect(run(g,0.1).some(e => e.type === 'toast')).toBe(false);
      expect(j).toMatchObject({ phase: 'idle', credit: 50, trayMedals: 1, payoutDisplay: 0 });
      expect(p.cash).toBe(10000);
    });

    it.each([['grape',0.1,[1,0,2],8],['bell',0.3362,[20,7,5],14],['pierrot',0.3372,[8,0,2],10]] as const)(
      'pays the %s role on aligned reels', (_role,roll,bases,amount) => {
        const random = vi.spyOn(Math,'random').mockReturnValue(0);
        const { g,j,stop } = machine();
        random.mockReturnValue(roll);
        j.credit = 3;
        g.jugglerBet(3);
        g.jugglerLever();
        stop([...bases]);
        expect(j.payoutDisplay).toBe(amount);
        run(g,1.25);
        expect(j.credit).toBe(amount);
      });

    it.each([['big',3], ['big',2], ['reg',3], ['reg',2]] as const)(
      'charges two medals for %s MAX BET (%i), then pays fourteen', (bonus, bet) => {
        const { g, j, stop } = machine();
        j.credit = 2;
        g.jugglerBet(2);
        expect(j).toMatchObject({ betMedals: 0, credit: 2 });
        j.activeBonus = bonus;
        j.bonusMedalsRemaining = bonus === 'big' ? 294 : 112;
        g.jugglerBet(bet);
        expect(j).toMatchObject({ betMedals: 2, credit: 0 });
        g.jugglerLever();
        stop([1,0,2]);
        expect(j).toMatchObject({ betMedals: 0, payoutRemaining: 14, payoutDisplay: 14 });
        run(g, 1.2);
        expect(j).toMatchObject({ credit: 14, bonusMedalsWon: 14, phase: 'idle' });
        g.jugglerBet(bet);
        g.jugglerLever();
        expect(j).toMatchObject({ phase: 'waiting', credit: 12 });
        g.closeCasino();
        expect(j).toMatchObject({ phase: 'idle', credit: 14, betMedals: 0 });
      });

    it.each(['big','reg'] as const)('aligns %s, updates the history and ends only after the last payout tick', bonus => {
      const { g,j,stop } = machine();
      vi.spyOn(Math,'random').mockReturnValue(0.99);
      j.credit = 20;
      j.pendingBonus = bonus;
      j.gogoLit = true;
      j.dataLamp.bonusHistoryBars = Array(12).fill(55);
      j.dataLamp.currentGames = 123;
      g.jugglerBet(1);
      g.jugglerLever();
      stop([9,19,bonus === 'big' ? 19 : 18]);
      expect(j.activeBonus).toBe(bonus);
      expect(j.dataLamp.bonusHistoryBars).toHaveLength(12);
      expect(j.dataLamp.bonusHistoryBars.at(-1)).toBe(124);
      run(g,4.1);
      const target = bonus === 'big' ? 294 : 112;
      j.bonusMedalsWon = j.bonusCountDisplay = target - 14;
      j.bonusMedalsRemaining = 14;
      g.jugglerBet(2);
      g.jugglerLever();
      stop([1,0,2]);
      run(g,1.1);
      expect(j.bonusCountDisplay).toBe(target-1);
      expect(j.activeBonus).toBe(bonus);
      frame(g);
      expect(j.bonusCountDisplay).toBe(target);
      expect(j.activeBonus).toBeNull();
    });

    it.each([
      ['single','big',0.00425], ['single','reg',0.00445],
      ['double','big',0.0049], ['double','reg',0.0056]
    ] as const)('preserves the %s cherry with a %s overlap and a single lamp announcement', (kind,bonus,roll) => {
      const random = vi.spyOn(Math,'random').mockReturnValue(0);
      const { g,j,stop } = machine();
      random.mockReturnValueOnce(roll).mockReturnValue(0.99);
      j.credit = 5;
      g.jugglerBet(3);
      g.jugglerLever();
      expect(j.gogoLit).toBe(false);
      const events = stop([3,17,3]);
      expect(j).toMatchObject({ lastCherryKind: kind, pendingBonus: bonus, gogoLit: true,
        payoutRemaining: 2, dataLamp: { pekaCount: 1 } });
      expect(sounds(events)).not.toContain('juggler_gako');
    });

    it.each([
      [1, 273.1, 439.8, 6.02, 2600],
      [2, 269.7, 399.6, 6.02, 2300],
      [3, 269.7, 331.0, 6.02, 1950],
      [4, 259.0, 315.1, 6.02, 1700],
      [5, 259.0, 255.0, 6.02, 1450],
      [6, 255.0, 255.0, 5.78, 1350]
    ] as const)('enforces exact BB/RB odds, 100% single and 5% double overlap on setting %i',
      (setting, bb, rb, grape, singleDenom) => {
        const total = 1 / bb + 1 / rb;
        const bigShare = (1 / bb) / total;
        const single = 1 / singleDenom, double = 1 / 35.5;
        const solo = total - single - double * 0.05;
        const intervals: [JugglerFlag, number][] = [
          ['big_solo', solo * bigShare], ['reg_solo', solo * (1 - bigShare)],
          ['big_cherry_single', single * bigShare], ['reg_cherry_single', single * (1 - bigShare)],
          ['big_cherry_double', double * 0.05 * bigShare], ['reg_cherry_double', double * 0.05 * (1 - bigShare)],
          ['cherry_double', double * 0.95], ['grape', 1 / grape], ['replay', 1 / 7.298],
          ['bell', 1 / 1092.3], ['pierrot', 1 / 1092.3]
        ];
        // Check both sides of every rare-event boundary without Monte Carlo tolerance.
        let edge = 0;
        for (const [flag, width] of intervals) {
          expect(drawJugglerFlag(setting, false, edge + 1e-12)).toBe(flag);
          edge += width;
          expect(drawJugglerFlag(setting, false, edge - 1e-12)).toBe(flag);
        }
        expect(drawJugglerFlag(setting, false, edge + 1e-12)).toBe('miss');
      });

    it('falls back to non-bonus single cherry only when a bonus is already pending', () => {
      expect(drawJugglerFlag(1, true, 0.00425)).toBe('cherry_single');
    });

    it('steers single cherry away from extra cherries toward 7/BAR reach-me stops while double pulls linked cherry', () => {
      const random = vi.spyOn(Math, 'random').mockReturnValue(0);
      const singleAvoid = machine();
      random.mockReturnValueOnce(0.00425).mockReturnValue(0.99);
      singleAvoid.j.credit = 5;
      singleAvoid.g.jugglerBet(3);
      singleAvoid.g.jugglerLever();
      singleAvoid.stop([3, 17, 3]);
      expect(singleAvoid.j.lastCherryKind).toBe('single');
      expect(singleAvoid.j.gogoLit).toBe(true);
      const [, sc, sr] = singleAvoid.j.reelStoppedIndex as number[];
      expect([sc - 1, sc, sc + 1].map(i => JUGGLER_REELS.center[(i + JUGGLER_REEL_STOPS) % JUGGLER_REEL_STOPS])).not.toContain('cherry');
      expect([sr - 1, sr, sr + 1].map(i => JUGGLER_REELS.right[(i + JUGGLER_REEL_STOPS) % JUGGLER_REEL_STOPS])).not.toContain('cherry');

      random.mockReturnValue(0);
      const singleAim = machine();
      random.mockReturnValueOnce(0.00425).mockReturnValue(0.99);
      singleAim.j.credit = 5;
      singleAim.g.jugglerBet(3);
      singleAim.g.jugglerLever();
      singleAim.stop([3, 10, 3]);
      expect(singleAim.j.lastCherryKind).toBe('single');
      const [, ac] = singleAim.j.reelStoppedIndex as number[];
      expect(JUGGLER_REELS.center[ac]).toBe('bar');

      random.mockReturnValue(0);
      const doubleCase = machine();
      random.mockReturnValueOnce(0.02).mockReturnValue(0.99);
      doubleCase.j.credit = 5;
      doubleCase.g.jugglerBet(3);
      doubleCase.g.jugglerLever();
      doubleCase.stop([3, 17, 3]);
      expect(doubleCase.j.lastCherryKind).toBe('double');
      const [dl, dc] = doubleCase.j.reelStoppedIndex as number[];
      const row = JUGGLER_REELS.left[dl + 1] === 'cherry' ? 1 : -1;
      expect([JUGGLER_REELS.center[dc], JUGGLER_REELS.center[(dc + row + 21) % 21]]).toContain('cherry');
    });

    it('preserves accumulated payout time and the wait deadline when continuing a save', () => {
      mockStorage();
      const { g,j,stop } = machine();
      j.credit = 8;
      vi.spyOn(Math,'random').mockReturnValue(0.1);
      g.jugglerBet(3);
      g.jugglerLever();
      stop([1,0,2]);
      g.manualSave();
      const restored = new GameSimulation();
      restored.continueGame();
      expect(sounds(restored.step(0.035,idle))).toEqual(['juggler_payout_tick']);
      run(restored,0.6);
      restored.jugglerBet(3);
      restored.jugglerLever();
      expect(restored.getSnapshot().casino.jugglerMachines[0].phase).toBe('waiting');
      const next = new GameSimulation();
      next.continueGame();
      run(next,3.4);
      expect(next.getSnapshot().casino.jugglerMachines[0].phase).toBe('waiting');
      frame(next);
      expect(next.getSnapshot().casino.jugglerMachines[0].phase).toBe('spinning');
    });

    it('retains manual reel timing and bounded slip across all six stopping orders', () => {
      for (const order of orders) {
        const { g,j,stop } = machine();
        vi.spyOn(Math,'random').mockReturnValue(0.99);
        j.credit = 3;
        g.jugglerBet(3);
        g.jugglerLever();
        stop([20,0,1],order);
        expect(j.reelSpinning).toEqual([false,false,false]);
        expect(j.phase).toBe('idle');
      }
    });

    it('transfers and collects the tray or box while seated and on foot', () => {
      const { g,j,p } = machine();
      g.jugglerCashIn(1000);
      g.jugglerTransferTrayToDolubako(j.id);
      expect(j.dolubakoMedals).toBe(50);
      g.jugglerPickupDolubako(j.id);
      g.jugglerCashIn(1000);
      g.jugglerTransferTrayToDolubako(j.id);
      g.jugglerCashIn(1000);
      g.closeCasino();
      g.jugglerPickupDolubako(j.id);
      g.jugglerCollectTray(j.id);
      expect(p.medals[20]).toBe(50);
      expect(p.dolubakoItems).toMatchObject([{ denom: 20, medals: 50 }, { denom: 20, medals: 50 }]);
      expect(p.dolubakoItems[0].id).not.toBe(p.dolubakoItems[1].id);
      expect(j.playerOwnedMedals).toBe(false);
    });

    it('pours a matching box once, rejecting other rates and attempts away from a seat', () => {
      mockStorage();
      const { g, j, p } = machine();
      p.dolubakoItems = [{ id: 'other', denom: 100, medals: 11 }, { id: 'match', denom: 20, medals: 17 }];
      g.jugglerPourDolubakoToTray('other');
      expect(frame(g)).toContainEqual(expect.objectContaining({ type: 'toast', message: 'この台のレートと異なるドル箱です' }));
      expect(j.trayMedals).toBe(0);
      expect(p.dolubakoItems).toHaveLength(2);
      g.jugglerPourDolubakoToTray('match');
      g.jugglerPourDolubakoToTray('match');
      expect(sounds(frame(g))).toEqual(['juggler_dolubako']);
      expect(j).toMatchObject({ trayMedals: 17, playerOwnedMedals: true });
      expect(readSave()!.world.player.dolubakoItems).toEqual([{ id: 'other', denom: 100, medals: 11 }]);
      g.jugglerTransferTrayToDolubako(j.id);
      g.jugglerPickupDolubako(j.id);
      g.closeCasino();
      g.jugglerPourDolubakoToTray(p.dolubakoItems[1].id);
      expect(j.trayMedals).toBe(0);
      expect(p.dolubakoItems).toHaveLength(2);
    });

    it('carries a paid spin through box pickup, map transfers, counting, prizes and a single TUC payout', () => {
      mockStorage();
      const { g, p, j, stop } = machine();
      for (let i = 0; i < 7; i++) g.jugglerCashIn(1000);
      for (let i = 0; i < 3; i++) g.jugglerInsertMedalStep();
      vi.spyOn(Math,'random').mockReturnValueOnce(0.99);
      g.jugglerBet(3);
      g.jugglerLever();
      stop([1,0,2]);
      g.jugglerTransferTrayToDolubako(j.id);
      g.jugglerPickupDolubako(j.id);
      expect(sounds(frame(g))).toEqual(['juggler_dolubako','juggler_dolubako']);
      expect(j).toMatchObject({ trayMedals: 0, dolubakoMedals: 0, playerOwnedMedals: false });
      const box = p.dolubakoItems[0];
      expect(box).toMatchObject({ id: expect.any(String), medals: 347, denom: 20 });
      expect(readSave()!.world.player.dolubakoItems).toEqual([box]);
      expect(p.medals[20]).toBe(0);
      g.countDolubakoToReceipt();
      g.closeCasino();
      p.pos = pos(-3,21.2);
      frame(g,{ interactPressed: true });
      const city = g.getSnapshot();
      expect(city.currentMap).toBe('city');
      expect(city.player.dolubakoItems).toEqual([box]);
      city.player.pos = pos(30,133.5);
      const outside = new GameSimulation(city);
      frame(outside,{ interactPressed: true });
      expect(city.exchangeMode).toBe('tuc_cash');
      outside.exchangePrizesForCash();
      outside.closeExchange();
      city.player.pos = pos(128,134);
      city.player.isMasked = true;
      frame(outside,{ interactPressed: true });
      expect(city.activeInteraction).toMatchObject({ nodeId: 'fence_van', status: 'blocked', blockedReason: '売却できる戦利品がない' });
      expect(city.player).toMatchObject({ cash: 3000, dolubakoItems: [box], jugglerReceipts: [] });
      city.player.pos = pos(-192,20);
      frame(outside);
      const home = readSave()!.world;
      expect(home.currentMap).toBe('home');
      expect(home.player.dolubakoItems).toEqual([box]);
      home.player.pos = pos(-6,7.4);
      const depart = new GameSimulation(home);
      frame(depart,{ interactPressed: true });
      const hall = depart.getSnapshot();
      expect(hall.currentMap).toBe('casino');
      const counter = new GameSimulation(hall);
      const player = hall.player;
      player.pos = pos(22.4,4);
      frame(counter,{ interactPressed: true });
      counter.exchangeReceiptsForPrizes();
      expect(frame(counter)).toContainEqual(expect.objectContaining({ type: 'toast',
        message: 'ドル箱は直接交換できません。先にメダル計数機でレシートにしてください' }));
      counter.closeExchange();
      player.pos = pos(22.4,-1.5);
      frame(counter,{ interactPressed: true });
      expect(hall).toMatchObject({ phase: 'exchange', exchangeMode: 'casino_medal_counter' });
      counter.countDolubakoToReceipt(box.id);
      counter.countDolubakoToReceipt(box.id);
      expect(sounds(frame(counter))).toEqual(['juggler_counter_pour','juggler_receipt_print']);
      expect(readSave()!.world.player).toMatchObject({ dolubakoItems: [], jugglerReceipts: [
        { id: expect.any(String), denom: 20, medals: 347, value: 6940, issuedDay: hall.time.dayCount }] });
      counter.exchangeReceiptsForPrizes();
      expect(player.jugglerReceipts).toHaveLength(1);
      counter.closeExchange();
      player.pos = pos(22.4,4);
      frame(counter,{ interactPressed: true });
      expect(hall.exchangeMode).toBe('casino_prize');
      counter.exchangeReceiptsForPrizes();
      counter.exchangeReceiptsForPrizes();
      expect(readSave()!.world.player).toMatchObject({ jugglerReceipts: [], medals: { 20: 22 },
        goldPrizesLarge: 1, goldPrizesMedium: 1, goldPrizesSmall: 1, cash: 3000 });
      counter.closeExchange();
      player.pos = pos(-3,21.2);
      frame(counter,{ interactPressed: true });
      const plaza = counter.getSnapshot();
      plaza.player.pos = pos(30,133.5);
      const tuc = new GameSimulation(plaza);
      frame(tuc,{ interactPressed: true });
      tuc.exchangePrizesForCash();
      tuc.exchangePrizesForCash();
      expect(readSave()!.world.player).toMatchObject({ cash: 9500, medals: { 20: 22 },
        goldPrizesLarge: 0, goldPrizesMedium: 0, goldPrizesSmall: 0 });
    });

    it('counts a selected box or all remaining boxes and returns change at each original rate', () => {
      const { g, p } = scenario(pos(22.4,-1.5), 0, false, 'casino');
      p.dolubakoItems = [{ id: 'a', denom: 20, medals: 13 }, { id: 'b', denom: 100, medals: 7 },
        { id: 'c', denom: 20, medals: 14 }, { id: 'd', denom: 500, medals: 12 }];
      frame(g,{ interactPressed: true });
      g.countDolubakoToReceipt('missing');
      expect(p.jugglerReceipts).toHaveLength(0);
      g.countDolubakoToReceipt('b');
      expect(p.dolubakoItems.map(item => item.id)).toEqual(['a','c','d']);
      expect(p.jugglerReceipts).toMatchObject([{ denom: 100, value: 700 }]);
      g.countDolubakoToReceipt();
      expect(p.dolubakoItems).toEqual([]);
      expect(new Set(p.jugglerReceipts.map(r => r.id)).size).toBe(4);
      g.closeExchange();
      p.pos = pos(22.4,4);
      frame(g,{ interactPressed: true });
      g.exchangeReceiptsForPrizes();
      expect(p).toMatchObject({ medals: { 20: 2, 100: 2, 500: 0 }, jugglerReceipts: [],
        goldPrizesLarge: 1, goldPrizesMedium: 1, goldPrizesSmall: 2 });
    });

    it('migrates a v8 hall and key bindings without losing an active cabinet or pocket medals', () => {
      const store = mockStorage();
      const { g, j, p } = machine();
      p.medals[100] = 37;
      j.credit = 18;
      g.equipWeapon('pistol');
      g.manualSave();
      const data = JSON.parse(store.get(saveKey)!);
      const world = data.world;
      world.nodes = world.nodes.filter((n: { type: string }) => n.type !== 'casino_medal_counter');
      for (const key of ['dolubakoItems','jugglerReceipts','goldPrizesMedium']) delete world.player[key];
      store.set(saveKey,JSON.stringify(data));
      store.set('rob-run.settings.v2',JSON.stringify({ keybinds: { interact: 'KeyJ' } }));
      const loaded = new GameSimulation();
      loaded.continueGame();
      const s = loaded.getSnapshot();
      expect(s.player).toMatchObject({ dolubakoItems: [], jugglerReceipts: [], goldPrizesMedium: 0,
        equippedWeapon: 'pistol', medals: { 100: 37 } });
      expect(s.nodes.filter(n => n.type === 'casino_medal_counter')).toHaveLength(1);
      expect(s.settings.keybinds).toMatchObject({ interact: 'KeyJ', weaponWheel: 'KeyB', holster: 'KeyN' });
      expect(s.casino.jugglerMachines[0].credit).toBe(18);
      expect(s.casino.activeJugglerId).toBe(j.id);
    });

    it('resumes a paid spin with its original outcome and reel locks', () => {
      mockStorage();
      const { g,j } = machine();
      g.jugglerCashIn(1000);
      g.jugglerInsertMedalStep();
      g.jugglerBet(1);
      vi.spyOn(Math,'random').mockReturnValueOnce(0).mockReturnValue(0.99);
      g.jugglerLever();
      g.jugglerStop(0);
      const resumed = new GameSimulation();
      resumed.continueGame();
      expect(resumed.getSnapshot().casino.jugglerMachines[0].reelSpinning).toEqual([false,true,true]);
      resumed.jugglerStop(1);
      resumed.jugglerStop(2);
      expect(resumed.getSnapshot().casino.jugglerMachines[0]).toMatchObject({
        activeBonus: 'big', pendingBonus: null, gogoLit: false, trayMedals: 49, id: j.id });
    });

    it('migrates v7 nodes, medals, cabinet data, NPCs, controls and card tables', () => {
      const store = mockStorage();
      const { g } = machine();
      g.manualSave();
      const data = JSON.parse(store.get(saveKey)!);
      const world = data.world;
      for (const key of ['activeJugglerId','jugglerMachines','poker','baccarat']) delete world.casino[key];
      world.casino.juggler = { coinValue: 100, phase: 'ready', betMedals: 3, bigCount: 2, regCount: 3,
        totalGames: 77, gamesSinceBonus: 15, gogoLit: false, activeBonus: null, pendingBonus: null };
      world.nodes = world.nodes.filter((n: { type: string }) => n.type !== 'casino_juggler');
      for (const key of ['medals','goldPrizesLarge','goldPrizesSmall','icCardBalance','persuasionDebuffUntilDay',
        'meleeAnim','activeBrawlNpcId','activeBrawlOrigin','activeBrawlBribeAmount']) delete world.player[key];
      store.set(saveKey,JSON.stringify(data));
      const loaded = new GameSimulation();
      loaded.continueGame();
      const s = loaded.getSnapshot();
      expect(s.player).toMatchObject({ cash: 10300, medals: {20:0,100:0,500:0}, icCardBalance: 0,
        goldPrizesLarge: 0, goldPrizesSmall: 0, persuasionDebuffUntilDay: 0, meleeAnim: 'none', activeBrawlOrigin: 'none' });
      expect(s.casino.jugglerMachines[3].dataLamp.totalGames).toBe(77);
      expect(s.casino).toMatchObject({ poker: { phase: 'idle' }, baccarat: { phase: 'idle' } });
      expect(s.nodes.filter(n => n.type === 'casino_juggler')).toHaveLength(9);
      expect(s.npcs.filter(n => n.role === 'civilian')).toHaveLength(12);
      loaded.updateSettings({ keybinds: { meleePunch: 'Mouse0', meleeKick: 'Mouse2' } });
      expect(new GameSimulation().getSettings().keybinds).toMatchObject({ meleePunch: 'Mouse0', meleeKick: 'Mouse2' });
    });

    it('ships all seven PNG textures at their cabinet and reel dimensions', async () => {
      const fsModule = 'node:fs/promises';
      const { readFile } = await import(fsModule);
      for (const [name, width, height] of [
        ['reel-left',512,4200], ['reel-center',512,4200], ['reel-right',512,4200],
        ['upper-panel',1024,512], ['waist-panel',1024,512], ['gogo-lamp-on',512,512], ['gogo-lamp-off',512,512]
      ] as const) {
        const data: Uint8Array = await readFile('public/textures/juggler/' + name + '.png');
        expect([...data.slice(0, 8)]).toEqual([137,80,78,71,13,10,26,10]);
        const header = new DataView(data.buffer, data.byteOffset, data.byteLength);
        expect([header.getUint32(16), header.getUint32(20)]).toEqual([width, height]);
        expect(data.length).toBeGreaterThan(10000);
      }
    });
  });

  function occupied() {
    const setup = scenario(pos(-19,-12.5),Math.PI / 2,false,'casino');
    const { g,s,p } = setup;
    const n = s.npcs.find(n => n.id === 'guest_3')!;
    const j = s.casino.jugglerMachines[0];
    n.pos = { ...j.seatPos };
    n.occupiedJugglerId = j.id;
    n.animState = 'seated';
    j.occupantNpcId = n.id;
    p.cash = 10001;
    frame(g,{ interactPressed: true });
    expect(s.phase).toBe('confront');
    expect(s.activeConfrontation).toMatchObject({ context: 'casino_seat', machineId: j.id, npcId: n.id });
    expect(JSON.stringify(s.activeConfrontation)).not.toMatch(/threshold|\$/i);
    return { ...setup, n, j };
  }

  it('lets patrons walk, sit, spin, update the data lamp and leave after a session', () => {
    const { s,g } = scenario(pos(0,17),0,false,'casino');
    s.npcs = s.npcs.filter(n => n.id === 'guest_1');
    const n = s.npcs[0], m = s.casino.jugglerMachines[0];
    const random = vi.spyOn(Math,'random').mockReturnValue(0);
    run(g,6);
    expect(n.animState).toBe('walk');
    run(g,2.5);
    expect(n.occupiedJugglerId).toBe(m.id);
    expect(m.occupantNpcId).toBe(n.id);
    const old = [...m.dataLamp.slumpPoints];
    random.mockReturnValue(0.99);
    run(g,4);
    expect(m.dataLamp.totalGames).toBeGreaterThan(0);
    expect(m.dataLamp.slumpPoints).not.toEqual(old);
    run(g,23);
    expect(n.occupiedJugglerId).toBeNull();
    expect(m.occupantNpcId).toBeNull();
  });

  it('keeps a seated patron playing through GOGO, a pending alignment and bonus digestion', () => {
    const { g,s,n,j } = occupied();
    g.closeConfrontation();
    s.npcs = [n];
    vi.spyOn(Math,'random').mockReturnValue(0.99);
    j.gogoLit = true;
    run(g,62);
    expect(j.occupantNpcId).toBe(n.id);
    j.pendingBonus = 'big';
    for (let i = 0; i < 240 && !j.activeBonus; i++) {
      frame(g);
      expect(n.occupiedJugglerId).toBe(j.id);
    }
    expect(j.activeBonus).toBe('big');
    expect(j.dataLamp.bbCount).toBe(1);
    run(g,10);
    expect(j.bonusCountDisplay).toBeGreaterThan(0);
    expect(n.occupiedJugglerId).toBe(j.id);
  });

  it('steals unattended credit, tray and box only beyond 5m and returns them after the thief loses', () => {
    const { g,s,p } = table('juggler');
    const j = s.casino.jugglerMachines[0];
    const n = s.npcs.find(actor => actor.id === 'guest_3')!;
    n.pos = pos(-18,-10);
    Object.assign(j,{ credit: 8, trayMedals: 9, dolubakoMedals: 81, playerOwnedMedals: true });
    g.closeCasino();
    p.pos = pos(j.pos.x + 5,j.pos.z);
    frame(g);
    expect(n.stolenMedals).toBeNull();
    p.pos.x += 0.1;
    frame(g);
    expect(n.stolenMedals).toEqual({ denom: 20, count: 98 });
    expect(j).toMatchObject({ credit: 0, trayMedals: 0, dolubakoMedals: 0, playerOwnedMedals: false });
    p.pos = pos(n.pos.x + 1,n.pos.z);
    frame(g,{ interactPressed: true });
    expect(s.activeConfrontation).toMatchObject({ context: 'casino_thief', bribeAvailable: false });
    g.confrontFight();
    expect(p.activeBrawlOrigin).toBe('thief');
    frame(g,{ meleePunchPressed: true });
    expect(n.hp).toBe(25);
    expect(p.medals[20]).toBe(0);
    run(g,0.4);
    const events = frame(g,{ meleeKickPressed: true });
    expect(events).toContainEqual(expect.objectContaining({ type: 'brawl_result', victory: true, fine: 0 }));
    expect(n.stolenMedals).toBeNull();
    expect(n.animState).toBe('down');
    expect(p.medals[20]).toBe(98);
  });

  it('keeps stolen medals on the same patron across a map change and a save', () => {
    mockStorage();
    const { g,s,p } = table('juggler');
    const j = s.casino.jugglerMachines[0];
    p.cash = 1000;
    g.jugglerCashIn(1000);
    g.closeCasino();
    p.pos = pos(-3,21.2);
    frame(g,{ interactPressed: true });
    const thief = s.npcs.find(n => n.stolenMedals)!;
    expect(thief.stolenMedals?.count).toBe(50);
    const resumed = new GameSimulation();
    resumed.continueGame();
    expect(resumed.getSnapshot().currentMap).toBe('city');
    frame(resumed,{ interactPressed: true });
    const after = resumed.getSnapshot();
    expect(after.currentMap).toBe('casino');
    expect(after.npcs.find(n => n.id === thief.id)?.stolenMedals).toEqual({ denom: 20, count: 50 });
    expect(after.player.medals[20]).toBe(0);
  });

  it('weighs persuasion and accepts a sufficient bribe only once', () => {
    const { g,s,p,n,j } = occupied();
    g.closeConfrontation();
    expect(s.phase).toBe('playing');
    frame(g,{ interactPressed: true });
    vi.spyOn(Math,'random').mockReturnValue(0.8);
    g.confrontPersuade();
    expect(n.occupiedJugglerId).toBeNull();
    expect(j.occupantNpcId).toBeNull();
    expect(p.cash).toBe(10001);
    const other = occupied();
    other.g.confrontBribe(5000);
    other.g.confrontBribe(5000);
    expect(other.p.cash).toBe(5001);
    expect(other.s.phase).toBe('playing');
    expect(other.j.occupantNpcId).toBeNull();
  });

  it.each(['bribe','persuade','fight'] as const)('applies the %s loss penalty without ending the game', origin => {
    const { g,s,p,n } = occupied();
    vi.spyOn(Math,'random').mockReturnValue(0.99);
    if (origin === 'bribe') g.confrontBribe(100);
    else if (origin === 'persuade') g.confrontPersuade();
    else g.confrontFight();
    expect(p.activeBrawlOrigin).toBe(origin);
    expect(n.occupiedJugglerId).toBe('juggler_20_1');
    expect(n.brawlActive).toBe(true);
    p.hp = 1;
    const events = run(g,0.6);
    expect(events).toContainEqual(expect.objectContaining({ type: 'brawl_result', victory: false,
      fine: origin === 'bribe' ? 200 : 5000 }));
    expect(s).toMatchObject({ phase: 'playing', currentMap: 'casino' });
    expect(n).toMatchObject({ occupiedJugglerId: 'juggler_20_1', animState: 'seated', brawlActive: false });
    expect(p).toMatchObject({ hp: 50, pos: pos(0,17), cash: origin === 'bribe' ? 9801 : 5001,
      activeBrawlNpcId: null, activeBrawlOrigin: 'none', persuasionDebuffUntilDay: origin === 'persuade' ? 2 : 0 });
  });

  it('applies reduced persuasion on the following day and a staff fine on the third win', () => {
    const { g,s,p,n } = occupied();
    g.closeConfrontation();
    p.persuasionDebuffUntilDay = s.time.dayCount = 2;
    frame(g,{ interactPressed: true });
    expect(s.activeConfrontation?.persuasionDebuffed).toBe(true);
    vi.spyOn(Math,'random').mockReturnValue(0.4);
    g.confrontPersuade();
    expect(p.activeBrawlOrigin).toBe('persuade');
    n.harassWinCount = 2;
    n.hp = 20;
    const events = frame(g,{ meleePunchPressed: true });
    expect(events).toContainEqual(expect.objectContaining({ type: 'brawl_result', victory: true, fine: 5000 }));
    expect(n.harassWinCount).toBe(3);
    expect(p.cash).toBe(5001);
    expect(s.stats.timesBusted).toBe(1);
  });

  it('enforces the gun ban and keeps police out while punches and kicks use separate timings', () => {
    const { g,s,p } = scenario(pos(0,17),0,false,'casino');
    const guests = s.npcs.filter(n => n.role === 'civilian');
    expect(new Set(guests.map(n => n.maxHp))).toEqual(new Set([165,85,45,95]));
    const target = guests[0];
    target.pos = pos(0,14.95);
    g.equipWeapon('pistol');
    const events = frame(g,{ firePressed: true, meleePunchPressed: true });
    expect(events).toContainEqual(expect.objectContaining({ type: 'toast', message: 'カジノ内では銃器禁止！ 拳と蹴りで戦え' }));
    expect(events).toContainEqual(expect.objectContaining({ type: 'melee_swing', kind: 'punch', hit: false }));
    expect(events.some(e => e.type === 'gunshot')).toBe(false);
    expect(p.weaponState.magAmmo).toBe(12);
    run(g,0.3,{ meleeKickPressed: true });
    expect(target.hp).toBe(165);
    run(g,0.1,{ meleeKickPressed: true });
    expect(target.hp).toBe(133);
    expect(target.pos.z).toBeLessThan(14.95);
    run(g,0.5,{ meleePunchPressed: true });
    expect(target.hp).toBe(133);
    expect(s.npcs.some(n => n.role === 'police')).toBe(false);
  });

  it.each(['home','city'] as const)('swings in %s outside the casino', map => {
    const { g } = scenario(pos(0,0),0,false,map);
    expect(frame(g,{ meleeKickPressed: true })).toContainEqual(expect.objectContaining({
      type: 'melee_swing', kind: 'kick', fromPlayer: true }));
  });

  it('takes medals to the prize counter and gold to the city TUC without a mask', () => {
    const { s,g,p } = scenario(pos(22.4,4),0,false,'casino');
    p.medals = { 20: 63, 100: 2, 500: 3 };
    frame(g,{ interactPressed: true });
    expect(s).toMatchObject({ phase: 'exchange', exchangeMode: 'casino_prize' });
    g.exchangeMedalsForPrizes(20);
    expect(p).toMatchObject({ medals: {20:13,100:2,500:3}, goldPrizesLarge: 0, goldPrizesMedium: 1, goldPrizesSmall: 0 });
    g.exchangeMedalsForPrizes();
    expect(p).toMatchObject({ medals: {20:13,100:2,500:0}, goldPrizesLarge: 0, goldPrizesMedium: 2, goldPrizesSmall: 1, cash: 600 });
    g.closeExchange();
    p.pos = pos(-3,21.2);
    frame(g,{ interactPressed: true });
    const city = g.getSnapshot();
    city.player.pos = pos(30,133.5);
    const tuc = new GameSimulation(city);
    frame(tuc,{ interactPressed: true });
    expect(city).toMatchObject({ phase: 'exchange', exchangeMode: 'tuc_cash' });
    tuc.exchangePrizesForCash();
    tuc.exchangePrizesForCash();
    expect(city.player).toMatchObject({ cash: 3100, goldPrizesLarge: 0, goldPrizesMedium: 0, goldPrizesSmall: 0, isMasked: false });
  });

  describe('card tables', () => {
    const cards = (hand: string) => hand.split(' ').map(code => ({
      rank: code.slice(0,-1), suit: code.slice(-1) as '♠' | '♥' | '♦' | '♣', value: 0 }));
    it.each([
      ['A♠ K♠ Q♠ J♠ 10♠ 2♦ 3♣','Royal Flush'], ['A♠ 2♠ 3♠ 4♠ 5♠ 9♦ 9♣','Straight Flush'],
      ['Q♠ Q♦ Q♣ Q♥ 2♣ 3♣ J♣','Four of a Kind'], ['A♠ A♥ A♣ K♠ K♣ K♦ 4♣','Full House'],
      ['2♠ 4♠ 7♠ 8♠ J♠ 3♣ 2♣','Flush'], ['A♠ 2♣ 3♠ 4♠ 5♠ 9♦ 9♣','Straight'],
      ['9♠ 9♣ 9♦ K♥ 8♣ 4♦ 7♣','Three of a Kind'], ['2♠ 2♣ 6♠ 6♣ 3♣ 3♦ J♠','Two Pair'],
      ['A♠ A♣ 5♠ 8♣ 3♣ 4♦ J♠','One Pair'], ['A♠ 2♣ 5♠ 8♣ 3♣ 10♦ J♠','High Card']
    ])('evaluates %s as %s', (hand,name) => expect(evaluatePokerHand(cards(hand)).name).toBe(name));

    it('shuffles a full deck, compares kickers, plays all streets and settles the matched pot once', () => {
      expect(new Set(shuffledDeck().map(c => c.rank + c.suit)).size).toBe(52);
      expect(evaluatePokerHand(cards('A♠ A♣ K♦ 7♥ 5♣')).score).toBeGreaterThan(evaluatePokerHand(cards('A♠ A♣ J♦ 7♥ 5♣')).score);
      const { g,s,p } = table('poker');
      const poker = s.casino.poker;
      g.pokerStart(50);
      g.pokerStart(100);
      expect(p.cash).toBe(550);
      expect(poker.phase).toBe('preflop');
      vi.spyOn(Math,'random').mockReturnValue(0.99);
      g.pokerRaise(100);
      expect(poker).toMatchObject({ phase: 'flop', pot: 300, dealerCardsHidden: true });
      expect(poker.communityCards).toHaveLength(3);
      g.pokerCheckCall();
      expect(poker.phase).toBe('turn');
      g.pokerCheckCall();
      expect(poker.phase).toBe('river');
      expect(poker.communityCards).toHaveLength(5);
      g.pokerCheckCall();
      g.pokerCheckCall();
      expect(poker).toMatchObject({ phase: 'showdown', dealerCardsHidden: false });
      expect(p.cash).toBe(600 + poker.lastDelta);
      expect([-150,0,150]).toContain(poker.lastDelta);
      expect(frame(g).filter(e => e.type === 'casino_result')).toHaveLength(1);
    });

    it('restores a live deck, calls dealer bets and charges only player contributions on fold', () => {
      mockStorage();
      const { g,s } = table('poker');
      g.pokerStart(50);
      vi.spyOn(Math,'random').mockReturnValue(0);
      g.pokerCheckCall();
      const call = s.casino.poker.callAmount;
      expect(call).toBeGreaterThan(0);
      const loaded = new GameSimulation();
      loaded.continueGame();
      loaded.pokerCheckCall();
      expect(loaded.getSnapshot().casino.poker.communityCards).toHaveLength(4);
      loaded.pokerFold();
      expect(loaded.getSnapshot().player.cash).toBe(550 - call);
    });

    it('implements every banker third-card decision and the no-draw exception', () => {
      const allowed = ['0123456789','0123456789','0123456789','012345679','234567','4567','67','','',''];
      allowed.forEach((digits,bank) => {
        expect(bankerDraws(bank,null)).toBe(bank <= 5);
        for (let i=0; i<10; i++) expect(bankerDraws(bank,i)).toBe(digits.includes(String(i)));
      });
    });

    it.each([
      ['4♠ 3♥ 4♥ 4♣ 2♣ 3♦','player',100,2,2],
      ['A♠ 3♥ 2♠ 2♦ 4♥ 3♣','banker',95,3,3],
      ['3♠ 2♥ 3♣ 4♣ 9♠ J♣','tie',800,2,2],
      ['3♠ 2♥ 3♣ 4♣ 9♠ J♣','player',0,2,2],
      ['K♠ 3♣ Q♥ K♣ 8♣ 3♠','banker',-100,3,2],
      ['3♠ 2♥ 3♣ 2♣ 3♠ J♣','banker',95,2,3]
    ] as const)('deals %s, resolves %s and applies the right odds', (hand,side,delta,player,bank) => {
      const b = newBaccarat();
      dealBaccarat(b,cards(hand).reverse(),100,side);
      finishBaccarat(b);
      expect(b.playerCards).toHaveLength(player);
      expect(b.bankerCards).toHaveLength(bank);
      expect(b.lastDelta).toBe(delta);
    });

    it('deals from eight decks and blocks extra bets during the deal', () => {
      const { g,p,s } = table('baccarat');
      const shoe = shuffledDeck(8);
      expect(shoe).toHaveLength(416);
      g.baccaratPlay(100,'banker');
      g.baccaratPlay(100,'player');
      expect(p.cash).toBe(500);
      expect(s.casino.baccarat.phase).toBe('dealing');
      expect(sounds(run(g,1.3))).toContain('baccarat_deal');
      expect(s.casino.baccarat.phase).toBe('settled');
      expect(p.cash).toBe(600 + s.casino.baccarat.lastDelta);
    });
  });

  it('snaps to each station and eases the third-person camera behind the player', () => {
    for (const [game, target, fov] of [
      ['slots', pos(-10.1,-14.45,2.08),54],
      ['blackjack', pos(1.15,-7.45,2.55),50],
      ['roulette', pos(15.45,-6.85,2.85),56],
      ['poker', pos(-5.35,5.75,2.55),50],
      ['baccarat', pos(7.65,5.75,2.55),50]
    ] as const) {
      const { g, s, p } = table(game);
      const station = CASINO_STATIONS[game], lookAt = station.focus;
      expect(p).toMatchObject({ pos: station.playerPos, yaw: station.playerYaw, pitch: -0.18,
        isCrouching: false, isAiming: false, isFirstPersonAds: false, moveSpeedRatio: 0 });
      expect(p.pos).not.toBe(station.playerPos);
      const before = distance(s.camera.pos, target);
      frame(g);
      expect(distance(s.camera.pos, target)).toBeLessThan(before);
      expect(distance(s.camera.pos, target)).toBeGreaterThan(0);
      run(g, 1.5);
      expect(s.camera.isFirstPerson).toBe(false);
      expect(s.camera.fov).toBeCloseTo(fov, 5);
      for (const axis of ['x','y','z'] as const) {
        expect(s.camera.pos[axis]).toBeCloseTo(target[axis], 5);
        expect(s.camera.lookAt[axis]).toBeCloseTo(lookAt[axis], 5);
      }
    }
  });

  it('pulls the lever, locks each moving drum on the correct stop, then fades the payout', () => {
    const { s, g, p } = table('slots');
    const c = s.casino;
    vi.spyOn(Math, 'random').mockReturnValueOnce(0.3).mockReturnValueOnce(0.3).mockReturnValueOnce(0.93);
    g.playSlots(100);
    g.playSlots(100);
    g.playRoulette(100, 'red');
    expect(p.cash).toBe(500);
    expect(c).toMatchObject({ busy: true, slotsPhase: 'pulling', playerAction: 'pull_lever',
      slotsReelLocked: [false, false, false], slotsReels: ['🍋', '🍋', '7️⃣'], activeGame: 'slots' });
    expect(run(g, 0.15)).toContainEqual({ type: 'casino_sfx', kind: 'lever_pull', pos: CASINO_STATIONS.slots.focus });
    expect(c.slotsLeverPull).toBeGreaterThan(0.95);
    run(g, 0.2);
    expect(c.slotsLeverPull).toBeCloseTo(0);
    expect(c.slotsPhase).toBe('spinning');
    for (const angle of c.slotsReelAngles) expect(angle / 0.35).toBeGreaterThan(18);
    for (let i = 0; i < 3; i++) {
      run(g, i ? 0.55 : 0.95);
      expect(c.slotsReelLocked).toEqual([0, 1, 2].map(j => j < i));
      expect(c.busy).toBe(true);
      const events = frame(g);
      expect(sounds(events)).toEqual(i === 2 ? ['reel_stop', 'coin_drop'] : ['reel_stop']);
      expect(c.slotsReelLocked[i]).toBe(true);
      const stop = c.slotsReelAngles[i] * SLOT_DRUM_STOPS / (2 * Math.PI);
      expect(stop).toBeCloseTo(Math.round(stop), 9);
      expect(SLOT_SYMBOLS[Math.round(stop) % SLOT_SYMBOLS.length]).toBe(c.slotsReels[i]);
    }
    expect(c).toMatchObject({ slotsPhase: 'payout', busy: false, slotsWinGlow: 1, playerAction: 'celebrate' });
    run(g, 2.5);
    expect(c.slotsWinGlow).toBeCloseTo(0);
    expect(c.playerAction).toBe('idle');
    const last = [...c.slotsReelAngles];
    g.playSlots(100);
    frame(g);
    c.slotsReelAngles.forEach((angle, i) => expect(angle).toBeGreaterThan(last[i]));
  });

  it('deals alternating cards in flight, hides the hole card through the flip and draws to 17', () => {
    const { s, g, p } = table('blackjack');
    const c = s.casino;
    vi.spyOn(Math, 'random').mockReturnValue(0);
    g.bjStart(100);
    g.bjHit();
    g.bjDouble();
    g.bjStand();
    expect(c).toMatchObject({ bjPhase: 'dealing', bjPlayerHand: [], bjDealerHand: [], busy: true });
    expect(sounds(run(g, 0.35))).toEqual(['chip_place']);
    expect(p.cash).toBe(500);
    for (let i = 0; i < 4; i++) {
      expect(sounds(run(g, i ? 0.35 : 0.05))).toEqual(['card_slide']);
      expect(c.bjPlayerHand).toHaveLength(Math.floor(i / 2) + 1);
      expect(c.bjDealerHand).toHaveLength(Math.ceil(i / 2));
      const progress = (i % 2 ? c.bjDealerCardAnim : c.bjPlayerCardAnim).at(-1)!;
      expect(progress).toBeGreaterThanOrEqual(0);
      expect(progress).toBeLessThan(0.15);
      expect(c.bjDealerReach).toBe(1);
      expect(c.bjDealerVisibleTotal).toBe(i ? 2 : 0);
    }
    run(g, 0.35);
    expect(c).toMatchObject({ bjPhase: 'player_turn', busy: false, bjDealerHoleHidden: true, bjDealerTotal: 6,
      bjPlayerCardAnim: [1, 1], bjDealerCardAnim: [1, 1] });
    g.playSlots(100);
    expect(c.activeGame).toBe('blackjack');
    g.bjStand();
    expect(sounds(run(g, 0.2))).toEqual(['card_flip']);
    expect(c.bjHoleFlipProgress).toBeCloseTo(0.2 / 0.45);
    expect(c.bjDealerHoleHidden).toBe(true);
    expect(c.bjDealerVisibleTotal).toBe(2);
    run(g, 0.25);
    expect(c).toMatchObject({ bjPhase: 'dealer_draw', bjDealerHoleHidden: false, bjDealerVisibleTotal: 6 });
    expect(sounds(run(g, 0.6))).toEqual([]);
    expect(sounds(frame(g))).toEqual(['card_slide']);
    expect(c.bjDealerVisibleTotal).toBe(11);
    expect(sounds(run(g, 0.6))).toEqual(['card_slide']);
    expect(c.bjDealerVisibleTotal).toBe(17);
    expect(c.busy).toBe(true);
    run(g, 0.35);
    expect(c).toMatchObject({ bjPhase: 'settled', busy: false, bjDealerCardAnim: [1, 1, 1, 1], bjStatus: 'lose' });
  });

  it('settles a bust on landing and blocks additional hits in flight', () => {
    const { g, s } = table('blackjack');
    vi.spyOn(Math, 'random').mockReturnValueOnce(9.5/52).mockReturnValueOnce(1.5/51)
      .mockReturnValueOnce(7.5/50).mockReturnValueOnce(1.5/49).mockReturnValueOnce(1.5/48);
    g.bjStart(100);
    run(g, 1.8);
    g.bjHit();
    g.bjHit();
    run(g, 0.3);
    expect(s.casino).toMatchObject({ busy: true, bjPlayerTotal: 23, bjDealerHoleHidden: true });
    frame(g);
    expect(s.casino).toMatchObject({ busy: false, bjPhase: 'settled', bjDealerHoleHidden: false,
      bjHoleFlipProgress: 1, bjStatus: 'lose', playerAction: 'shrug', bjDealerTotal: 5 });
  });

  it('coasts while walking, counter-spins, hops four times and tracks the exact pocket past payout', () => {
    const { s, g } = scenario(pos(16.8, -8), 0, false, 'casino');
    const c = s.casino;
    run(g, 1);
    expect(c.rouletteWheelAngle).toBeCloseTo(0.45);
    frame(g, { interactPressed: true });
    vi.spyOn(Math, 'random').mockReturnValue(23.5 / 37);
    g.playRoulette(100, 'red');
    const wheel = c.rouletteWheelAngle, ball = c.rouletteBallAngle;
    expect(sounds(run(g, 1.75))).toEqual(['chip_place', 'wheel_launch']);
    expect(c.rouletteWheelAngle).toBeGreaterThan(wheel);
    expect(c.rouletteBallAngle).toBeLessThan(ball - 2 * Math.PI);
    expect(c).toMatchObject({ roulettePhase: 'spinning', rouletteBallRadius: 1, rouletteBallHeight: 0.14 });
    const events: GameEvent[] = [];
    let rising = false, hops = 0;
    for (let i = 0; i < 35; i++) {
      const { rouletteBallHeight: height, rouletteBallRadius: radius } = c;
      events.push(...frame(g));
      expect(c.rouletteBallRadius).toBeLessThanOrEqual(radius);
      if (!rising && c.rouletteBallHeight > height) hops++;
      rising = c.rouletteBallHeight > height;
    }
    expect(hops).toBe(4);
    expect(sounds(events)).toEqual(['ball_tick', 'ball_tick', 'ball_tick', 'ball_tick', 'ball_drop']);
    expect(c).toMatchObject({ roulettePhase: 'dropping', rouletteBallRadius: 0.58, rouletteBallHeight: 0, busy: true });
    const pocket = EUROPEAN_ROULETTE_WHEEL.indexOf(23) * (2 * Math.PI / 37);
    expect(c.rouletteBallAngle).toBeCloseTo(c.rouletteWheelAngle + pocket, 10);
    expect(run(g, 0.55)).toEqual([]);
    expect(frame(g)).toContainEqual(expect.objectContaining({ type: 'casino_result', delta: 100 }));
    expect(c).toMatchObject({ roulettePhase: 'settled', busy: false, playerAction: 'celebrate' });
    expect(run(g, 1)).toEqual([]);
    expect(c.rouletteBallAngle).toBeCloseTo(c.rouletteWheelAngle + pocket, 10);
  });

  it.each(['slots', 'blackjack', 'roulette'] as const)('finishes %s exactly once on exit', game => {
    mockStorage();
    const { g, s, p } = table(game);
    vi.spyOn(Math, 'random').mockReturnValue(0);
    g.playSlots(100);
    g.bjStart(100);
    g.playRoulette(100, 'green');
    run(g, 0.5);
    expect(p.cash).toBe(500);
    g.closeCasino();
    const expected = { slots: 1000, blackjack: 500, roulette: 1900 }[game];
    expect(p.cash).toBe(expected);
    expect(s.casino).toMatchObject({ busy: false, bjActive: false, slotsReelLocked: [true, true, true] });
    if (game === 'blackjack') expect(s.casino).toMatchObject({ bjDealerTotal: 17, bjHoleFlipProgress: 1 });
    if (game === 'roulette') expect(s.casino.rouletteBallAngle).toBe(s.casino.rouletteWheelAngle);
    g.returnToTitle();
    expect(frame(g).filter(e => e.type === 'casino_result')).toHaveLength(1);
    expect(readSave()!.world.player.cash).toBe(expected);
  });

  it('resumes a saved spin and saves the final payout before returning to title', () => {
    mockStorage();
    const { g } = table('slots');
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    g.playSlots(100);
    run(g, 1.5);
    g.manualSave();
    const resumed = new GameSimulation();
    resumed.continueGame();
    expect(resumed.getSnapshot()).toMatchObject({ phase: 'casino', casino: { busy: true, slotsReelLocked: [true, false, false] } });
    resumed.returnToTitle();
    const saved = readSave()!.world;
    expect(saved.player.cash).toBe(3000);
    expect(saved.casino).toMatchObject({ busy: false, slotsPhase: 'payout', slotsReelLocked: [true, true, true] });
  });

  it('continues the opening deal after a save without replaying slides or charging twice', () => {
    mockStorage();
    const { g } = table('blackjack');
    vi.spyOn(Math, 'random').mockReturnValue(0);
    g.bjStart(100);
    run(g, 0.6);
    g.manualSave();
    const resumed = new GameSimulation();
    resumed.continueGame();
    expect(resumed.getSnapshot().casino.bjPlayerCardAnim[0]).toBeCloseTo(0.24 / 0.34);
    expect(sounds(run(resumed, 0.1))).toEqual([]);
    expect(sounds(frame(resumed))).toEqual(['card_slide']);
    expect(sounds(run(resumed, 1.05))).toEqual(['card_slide', 'card_slide']);
    expect(resumed.getSnapshot()).toMatchObject({ player: { cash: 500 },
      casino: { bjPhase: 'player_turn', bjPlayerTotal: 14, bjDealerTotal: 6 } });
    resumed.bjDouble();
    resumed.closeCasino();
    expect(resumed.getSnapshot()).toMatchObject({ player: { cash: 600 },
      casino: { bjStatus: 'push', bjActive: false, bjBet: 200 } });
  });

  it('keeps roulette motion and contact sounds consistent at 20 and 60 fps', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.45);
    const spin = (fps: number) => {
      const { g, s } = table('roulette');
      g.playRoulette(100, 'black');
      const events: GameEvent[] = [];
      for (let i = 0; i < 3.1 * fps; i++) events.push(...g.step(1 / fps, idle));
      return { ...s.casino, sounds: sounds(events) };
    };
    const coarse = spin(20), fine = spin(60);
    expect(fine.sounds).toEqual(coarse.sounds);
    for (const key of ['rouletteWheelAngle', 'rouletteBallAngle', 'rouletteBallRadius', 'rouletteBallHeight'] as const)
      expect(fine[key]).toBeCloseTo(coarse[key], 9);
  });

  it('hydrates legacy v4 casino fields and preserves a previously dealt hand', () => {
    const storage = mockStorage();
    const { g } = table('blackjack');
    g.manualSave();
    const key = 'rob-run.looty-bay.v4';
    const data = JSON.parse(storage.get(key)!);
    data.world.casino = { activeGame: 'blackjack', bjActive: true, bjBet: 100, bjStatus: 'playing',
      bjPlayerHand: [{ rank: 'A', suit: '♠', value: 11 }, { rank: '3', suit: '♠', value: 3 }],
      bjDealerHand: [{ rank: '2', suit: '♠', value: 2 }, { rank: '4', suit: '♠', value: 4 }],
      bjPlayerTotal: 14, bjDealerTotal: 6, slotsReels: ['🍒', '🍋', '🔔'] };
    storage.set(key, JSON.stringify(data));
    const resumed = new GameSimulation();
    resumed.continueGame();
    expect(resumed.getSnapshot().casino).toMatchObject({ busy: false, bjPhase: 'player_turn', bjDealerVisibleTotal: 2,
      bjDealerCardAnim: [1, 1], bjDealerHoleHidden: true, slotsPhase: 'idle', slotsReelAngles: [0, 0, 0],
      roulettePhase: 'idle', rouletteWheelAngle: 0 });
    vi.spyOn(Math, 'random').mockReturnValue(0);
    resumed.bjStand();
    run(resumed, 5);
    expect(resumed.getSnapshot().casino.bjPhase).toBe('settled');
  });

  it.each(['home','city'] as const)('uses the %s portal and returns to its dedicated spawn', map => {
    const { g } = scenario(map === 'home' ? pos(-6,7.4) : pos(0,128), 0, false, map);
    frame(g, { interactPressed: true });
    const casino = g.getSnapshot();
    expect(casino.currentMap).toBe('casino');
    expect(casino.player.pos).toEqual(CASINO_LAYOUT.playerSpawn.pos);
    expect(casino.npcs.filter(n => n.role === 'dealer')).toHaveLength(6);
    expect(casino.npcs.filter(n => n.role === 'civilian')).toHaveLength(12);
    expect(casino.vehicles).toEqual([]);
    casino.player.pos = pos(map === 'home' ? 2.4 : -2.4,21.2);
    const exit = new GameSimulation(casino);
    frame(exit, { interactPressed: true });
    expect(exit.getSnapshot().currentMap).toBe(map);
    expect(exit.getSnapshot().player.pos).toEqual(map === 'home' ? HOME_LAYOUT.playerSpawn.pos : CITY_LAYOUT.casinoPlazaReturn.pos);
  });

  it.each([[0,0,0.4,2], [0,0,0,5], [0.85,0.85,0.85,12], [0.99,0.99,0.99,25], [0,0.4,0.7,0]])(
    'pays weighted reels %s %s %s at %sx and rejects unaffordable bets', (a,b,c,mult) => {
      const { g, p, s } = table('slots');
      p.vaultCash = 5000;
      g.playSlots(-100);
      g.playSlots(700);
      g.playSlots(NaN);
      expect(s.casino.slotsSpinId).toBe(0);
      vi.spyOn(Math,'random').mockReturnValueOnce(a).mockReturnValueOnce(b).mockReturnValueOnce(c);
      g.playSlots(100);
      expect(p.cash).toBe(500);
      const events = run(g, 2.55);
      expect(p.cash).toBe(500 + mult * 100);
      expect(events).toContainEqual({ type: 'casino_result', game: 'slots', delta: (mult - 1) * 100, jackpot: mult === 25 });
      g.closeCasino();
      expect(g.getPhase()).toBe('playing');
    });

  it.each([['green',0,14], ['red',1,2], ['black',2,2], ['even',0,0], ['even',36,2], ['odd',11,2],
    ['low12',12,3], ['mid12',13,3], ['high12',25,3], ['low12',0,0], ['red',28,0]] as const)(
    'settles %s on European number %s', (bet, n, mult) => {
      const { g, p, s } = table('roulette');
      vi.spyOn(Math,'random').mockReturnValue((n + 0.5) / 37);
      g.playRoulette(100,bet);
      expect(p.cash).toBe(500);
      const events = run(g, 4.1);
      expect(p.cash).toBe(500 + mult * 100);
      expect(s.casino.rouletteNumber).toBe(n);
      expect(events).toContainEqual(expect.objectContaining({ type: 'casino_result', game: 'roulette', delta: 100 * (mult - 1) }));
    });

  it('pays a natural once and treats a simultaneous dealer natural as a push', () => {
    const { g, p, s } = table('blackjack');
    const random = vi.spyOn(Math,'random');
    random.mockReturnValueOnce(0).mockReturnValueOnce(0).mockReturnValueOnce(0.15).mockReturnValueOnce(0);
    g.bjStart(100);
    run(g, 1.8);
    expect(s.casino.bjPhase).toBe('dealer_reveal');
    run(g, 0.45);
    expect(s.casino).toMatchObject({ bjPlayerTotal: 21, bjStatus: 'blackjack', bjActive: false });
    g.bjStand();
    expect(p.cash).toBe(750);
    random.mockReturnValueOnce(0).mockReturnValueOnce(12.5/51).mockReturnValueOnce(0.17).mockReturnValueOnce(0.17);
    g.bjStart(100);
    run(g, 2.25);
    expect(s.casino.bjStatus).toBe('push');
    expect(p.cash).toBe(750);
  });

  it('counts aces as one when needed, disallows late doubles, and settles a double after one more card', () => {
    const { g, p, s } = table('blackjack');
    vi.spyOn(Math,'random').mockReturnValue(0);
    g.bjStart(100);
    run(g, 1.8);
    expect(s.casino.bjPlayerTotal).toBe(14);
    g.bjHit();
    run(g, 0.35);
    expect(s.casino.bjPlayerTotal).toBe(19);
    g.bjHit();
    run(g, 0.35);
    expect(s.casino.bjPlayerTotal).toBe(15);
    g.bjDouble();
    expect(p.cash).toBe(500);
    g.bjStand();
    expect(run(g, 2.1).filter(e => e.type === 'casino_result')).toHaveLength(1);
    expect(s.casino.bjDealerTotal).toBeGreaterThanOrEqual(17);
    expect(p.cash).toBe(500);
    g.bjStart(100);
    run(g, 1.8);
    g.bjDouble();
    g.bjDouble();
    g.bjHit();
    expect(p.cash).toBe(300);
    expect(s.casino).toMatchObject({ bjDoubled: true, busy: true, bjBet: 200, bjPlayerCardAnim: [1, 1, 0] });
    expect(sounds(run(g, 0.35))).toEqual(['chip_place', 'card_slide', 'card_flip']);
    expect(s.casino.bjPhase).toBe('dealer_reveal');
    expect(run(g, 2.1).filter(e => e.type === 'casino_result')).toHaveLength(1);
    expect(s.casino).toMatchObject({ bjActive: false, bjBet: 200, bjPlayerTotal: 19, bjDealerTotal: 19, bjStatus: 'push' });
    expect(p.cash).toBe(500);
  });
});

describe('home upgrades and midnight raids', () => {
  function home() {
    const setup = scenario(pos(-10,-5), 0, false, 'home');
    setup.p.cash = 1_000_000;
    frame(setup.g, { interactPressed: true });
    return setup;
  }
  it('advances one in-game hour per 60 real seconds and drains the bar buff in real seconds', () => {
    const { g, s, p } = scenario(pos(0,0), 0, false, 'home');
    p.barBuffRemainingSec = 300;
    run(g, 60);
    expect(s.time.hour).toBeCloseTo(9, 9);
    expect(p.barBuffRemainingSec).toBeCloseTo(240, 9);
    g.sleepToHour(13);
    expect(p.barBuffRemainingSec).toBe(0);
  });

  it('advances the 24-hour clock, sleeps to morning, pays all businesses once, and repairs the car', () => {
    const { s, g, p } = home();
    expect(s.time).toMatchObject({ dayCount: 1, formatted: '08:00', isNight: false });
    for (const id of ['home_safe','biz_auto','biz_diner','biz_hotel','biz_yacht'] as const) expect(g.buyItem(id).ok).toBe(true);
    g.closeShop();
    run(g, 60);
    expect(s.time).toMatchObject({ formatted: '09:00', isNight: false });
    expect(s.time.hoursUntilRaid).toBeCloseTo(15);
    s.time.hour = 5;
    s.vehicles[0].hp = 1;
    p.pos = pos(-9,0);
    frame(g, { interactPressed: true });
    expect(s.phase).toBe('inventory');
    g.sleepToHour(7);
    expect(s.time.formatted).toBe('07:00');
    expect(run(g,1).filter(e => e.type === 'income_paid')).toEqual([{ type: 'income_paid', day: 1, amount: 38000 }]);
    expect(p.vaultCash).toBe(38000);
    expect(s.vehicles[0].hp).toBe(s.vehicles[0].maxHp);
    g.sleepToHour(19);
    expect(s.time.isNight).toBe(true);
    g.sleepToHour(23.5);
    expect(s.time.formatted).toBe('23:30');
  });

  it('toggles the jukebox, buffs stamina for five minutes and boosts the supercar to 44 m/s', () => {
    const { g, p } = home();
    g.buyItem('home_jukebox');
    g.buyItem('home_bar');
    g.closeShop();
    p.pos = pos(-1.4,-7.7);
    frame(g, { interactPressed: true });
    expect(p.jukeboxPlaying).toBe(true);
    frame(g, { interactPressed: true });
    expect(p.jukeboxPlaying).toBe(false);
    p.pos = pos(-6.6,-8);
    frame(g, { interactPressed: true });
    expect(p).toMatchObject({ stamina: 125, maxStamina: 125, barBuffRemainingSec: 300 });
    g.sleepToHour(23.1);
    expect(p).toMatchObject({ stamina: 100, maxStamina: 100, barBuffRemainingSec: 0 });
    const car = makeVehicle('super', 'getaway', HOME_LAYOUT.getawayCarSpawn);
    applyTuning(car, { ...p.carTuning, isSupercar: true, engineTier: 2 });
    expect(vehicleSpecs(car)).toMatchObject({ top: 34, boost: 10 });
    for (let i = 0; i < 50; i++) driveVehicle(car, { ...idle, forward: 1, sprint: true }, 0.05, [], closed);
    expect(car.speed).toBe(44);
  });

  it('lets the owner pass the gate but applies combined raid damage and allows paid repairs', () => {
    const { s, p, g } = home();
    g.buyItem('barricade_wood');
    expect(s.raid).toMatchObject({ barricadeTier: 1, barricadeMaxHp: 180, barricadeHp: 180 });
    g.closeShop();
    p.pos = pos(-6.5,2);
    p.yaw = Math.PI;
    run(g, 1, { forward: 1 });
    expect(p.pos.z).toBeGreaterThan(6);
    p.pos = pos(10,-3);
    g.sleepToHour(23.5);
    expect(run(g,30)).toContainEqual({ type: 'raid_started', wave: 2, raiderCount: 4 });
    expect(s.raid).toMatchObject({ active: true, raidersTotal: 4, timeLeftSec: 65 });
    expect(s.npcs.map(n => n.pos)).toEqual(HOME_LAYOUT.raiderSpawns.slice(0,4));
    expect(run(g,4).some(e => e.type === 'barricade_hit')).toBe(true);
    expect(s.npcs.every(n => n.pos.z > HOME_LAYOUT.barricadeSpec.maxZ)).toBe(true);
    const hp = s.raid.barricadeHp;
    run(g,1);
    expect(s.raid.barricadeHp).toBeCloseTo(hp - 24);
    s.raid.timeLeftSec = 0.05;
    expect(frame(g)).toContainEqual({ type: 'raid_ended', victory: true, reward: 3600, stolenCash: 0 });
    const cash = p.cash;
    g.repairBarricade();
    expect(p.cash).toBe(cash - 500);
    expect(s.raid.barricadeHp).toBe(180);
    p.pos = pos(-10,-5);
    frame(g,{ interactPressed: true });
    expect(g.buyItem('barricade_steel').ok).toBe(true);
    s.raid.barricadeHp = 0;
    g.repairBarricade();
    expect(s.raid.barricadeHp).toBe(520);
    expect(p.cash).toBe(cash - 500 - 8500 - 1500);
  });

  it('interrupts sleep at midnight, fires the turret every 650ms, then pays the reward and morning income', () => {
    const { s, g, p } = home();
    for (const id of ['biz_diner','barricade_wood','barricade_steel','auto_turret'] as const) g.buyItem(id);
    g.closeShop();
    const cash = p.cash;
    g.sleepToHour(7);
    expect(s.time.formatted).toBe('00:00');
    expect(frame(g)).toContainEqual(expect.objectContaining({ type: 'gunshot', weapon: 'turret' }));
    expect(s.npcs.some(n => n.hp === 66)).toBe(true);
    expect(s.raid.turretTargetPos).not.toBeNull();
    expect(run(g,0.6).some(e => e.type === 'turret_fire')).toBe(false);
    expect(frame(g).some(e => e.type === 'turret_fire')).toBe(true);
    const events = run(g,10);
    expect(events).toContainEqual({ type: 'raid_ended', victory: true, reward: 3600, stolenCash: 0 });
    expect(events).toContainEqual({ type: 'income_paid', amount: 1800, day: 2 });
    expect(p.cash).toBe(cash + 5400);
    expect(s.stats.raidsSurvived).toBe(1);
    expect(s.time.hour).toBeGreaterThanOrEqual(7);
    expect(s.raid).toMatchObject({ active: false, turretTargetPos: null });
  });

  it.each([false,true])('recovers the carrier haul on defeat after save and continue, gold safe %s', mk2 => {
    mockStorage();
    const { g, p, s } = home();
    g.buyItem('home_safe');
    if (mk2) g.buyItem('home_safe_mk2');
    g.closeShop();
    g.depositVault(10000);
    p.pos = pos(10,-3);
    s.time.hour = 24 - 0.05 / 60;
    run(g,7);
    expect(s.raid.stolenCashInFlight).toBe(mk2 ? 1500 : 3500);
    expect(p.vaultCash + s.raid.stolenCashInFlight).toBe(10000);
    g.manualSave();
    const loaded = readSave()!;
    for (const n of loaded.world.npcs) n.alive = false;
    localStorage.setItem('rob-run.looty-bay.v4', JSON.stringify(loaded));
    g.continueGame();
    expect(frame(g)).toContainEqual({ type: 'raid_ended', victory: true, reward: 3600, stolenCash: 0 });
    expect(g.getSnapshot().player.vaultCash).toBe(10000);
  });

  it('allows a carrier to escape south with one stash item and ends the raid', () => {
    const { g, s, p } = home();
    g.closeShop();
    loot(s);
    g.openInventory();
    g.stashLootItem('goods');
    g.closeInventory();
    p.pos = pos(10,-3);
    s.time.hour = 24 - 0.05 / 60;
    const events = run(g, 16);
    expect(p.homeStash).toHaveLength(0);
    expect(events).toContainEqual({ type: 'raid_ended', victory: false, stolenCash: 0, reward: 0 });
    expect(s.raid.active).toBe(false);
  });

  it('recovers at 06:00 on a raid KO without applying city confiscation', () => {
    const { g, s, p } = home();
    g.buyItem('home_safe');
    g.closeShop();
    g.depositVault(10000);
    const cash = p.cash;
    p.hp = 1;
    p.pos = pos(-6.5,1);
    s.time.hour = 24 - 0.05 / 60;
    frame(g);
    const events = run(g,5);
    expect(events).toContainEqual(expect.objectContaining({ type: 'gunshot', weapon: 'raider_rifle' }));
    expect(events).toContainEqual({ type: 'raid_ended', victory: false, reward: 0, stolenCash: 3500 });
    expect(p).toMatchObject({ cash, hp: 100, vaultCash: 6500 });
    expect(s.time.hour).toBeGreaterThanOrEqual(6);
    expect(s.stats.timesBusted).toBe(0);
  });

  it.each([[0,false,false,2500,0], [1,false,false,1000,0], [2,false,false,0,430], [1,true,false,0,90],
    [2,true,false,0,520], [1,false,true,0,90]] as const)(
    'resolves away defense with tier %i, turret %s and sensor %s', (tier, turret, sensor, loss, hp) => {
      for (const map of ['casino','city'] as const) {
        const s = createInitialWorld(map);
        loot(s);
        s.player.homeStash = s.player.lootBag.splice(0);
        Object.assign(s.player, { hasHomeSafe: true, vaultCash: 10000, lootValue: 0, lootWeight: 0 });
        if (sensor) s.player.upgrades.push('alarm_sensor');
        s.time.hour = 24 - 0.05 / 60;
        const max = [0,180,520][tier];
        Object.assign(s.raid, { barricadeTier: tier, barricadeHp: max, barricadeMaxHp: max, hasTurret: turret });
        const g = new GameSimulation(s);
        if (map === 'casino') s.phase = 'casino';
        expect(frame(g)).toContainEqual({ type: 'raid_ended', victory: !loss, reward: 0, stolenCash: loss });
        expect(s.raid.barricadeHp).toBe(hp);
        expect(s.player.vaultCash).toBe(10000 - loss);
        expect(s.player.homeStash.length).toBe(tier ? 1 : 0);
      }
    });
});

describe('sidewalk and road traffic', () => {
  it('moves every civilian and foot patrol, with varied speeds and ten lane-following cars', () => {
    const s = createInitialWorld('city'), g = new GameSimulation(s);
    const walkers = s.npcs.filter(n => (n.role === 'civilian' && !n.seatedInVehicleId) || (n.role === 'police' && !n.assignedVehicleId));
    const cars = s.vehicles.filter(v => v.kind === 'civilian');
    expect(walkers).toHaveLength(48);
    expect(cars).toHaveLength(10);
    const from = [...walkers,...cars].map(n => n.pos);
    run(g, 6);
    expect(new Set(walkers.map(n => n.moveSpeedRatio)).size).toBeGreaterThan(20);
    expect(walkers.every((n,i) => distance(n.pos, from[i]) > 1)).toBe(true);
    for (const [i,car] of cars.entries()) {
      expect(car.colorHex).toBe(CITY_LAYOUT.initialCivilianCars[i].colorHex);
      expect(distance(car.pos,from[48+i])).toBeGreaterThan(10);
      expect(CITY_LAYOUT.roads.some(r => car.pos.x >= r.minX && car.pos.x <= r.maxX &&
        car.pos.z >= r.minZ && car.pos.z <= r.maxZ)).toBe(true);
    }
  });

  it('brakes for the player in the lane and accelerates when clear', () => {
    const { g, s, p } = scenario(pos(-86,22.8),0,true);
    const car = s.vehicles.find(v => v.id === 'civ_car_1')!;
    s.vehicles = [s.vehicles[0],car];
    s.npcs = [];
    car.speed = 10;
    run(g,3);
    expect(car.speed).toBeLessThan(1);
    expect(distance(car.pos,p.pos)).toBeGreaterThan(3);
    p.pos.z = 30;
    run(g,1);
    expect(car.speed).toBeGreaterThan(6);
  });
});

describe('container contents and timing', () => {
  const seconds = { common: 0.55, uncommon: 0.75, rare: 0.95, epic: 1.15, legendary: 1.35 };
  it.each(CITY_LAYOUT.heistNodes.filter(spec => spec.itemCategory))(
    'searches every themed slot in $id once, at the correct rarity speed', spec => {
      const { g, s, p } = scenario(pos(spec.pos.x, spec.pos.z));
      s.npcs = [];
      s.cameras = [];
      p.isMasked = true;
      p.ownedTools.push('lockpick');
      if (spec.type === 'safe') run(g,3,{ interactHeld: true });
      else frame(g,{ interactPressed: true });
      const c = s.activeContainer!;
      expect(c.nodeId).toBe(spec.id);
      expect(c.slots.length).toBeGreaterThanOrEqual(2);
      expect(c.slots.length).toBeLessThanOrEqual(4);
      expect(new Set(c.slots.map(slot => slot.item.id)).size).toBe(c.slots.length);
      expect(c.slots[0].item).toMatchObject({ name: spec.itemName, value: spec.value, weight: spec.weight });
      for (const [i, slot] of c.slots.entries()) {
        expect(slot.item.category).toBe(spec.itemCategory);
        expect(c.activeSlotIndex).toBe(i);
        run(g, seconds[slot.item.rarity] - 0.05);
        expect(slot.revealed).toBe(false);
        expect(frame(g)).toContainEqual({ type: 'loot_revealed', pos: spec.pos, item: slot.item });
        expect(slot).toMatchObject({ revealed: true, taken: false, revealProgress: 1 });
      }
      expect(c.allRevealed).toBe(true);
      g.takeAllRevealed();
      g.takeAllRevealed();
      expect(g.step(0,idle).filter(e => e.type === 'loot_grabbed')).toHaveLength(c.slots.length);
      expect(p.lootBag).toEqual(c.slots.map(slot => slot.item));
      expect(s.activeContainer).toBeNull();
    });
});

it('constrains the casino camera to the hall and orbits inside it on the title screen', () => {
  const { g, s } = scenario(pos(0,0),0,false,'casino');
  run(g,0.5,{ lookDeltaPitch: -0.15 });
  expect(s.camera.pos.y).toBeLessThan(CASINO_LAYOUT.enterableBuildings[0].height);
  g.returnToTitle();
  const first = g.getCameraState().pos;
  frame(g);
  expect(s.camera.pos).not.toEqual(first);
  expect(getBuildingAt(s.camera.pos.x,s.camera.pos.z,'casino')).toBe('casino_hall');
});

it('uses the whole ammo pack for owned weapons and caps medkits at three', () => {
  const { g, p } = scenario(pos(-10,-5),0,false,'home');
  p.cash = 50000;
  frame(g,{ interactPressed: true });
  for (const weapon of ['smg','shotgun','rifle'] as const) {
    g.buyItem(weapon);
    p.weaponState.reserveAmmo = 0;
  }
  g.buyItem('ammo_pack');
  for (let i = 0; i < 3; i++) expect(g.buyItem('medkit').ok).toBe(true);
  expect(g.buyItem('medkit').ok).toBe(false);
  expect(p.medkitCount).toBe(3);
  g.closeShop();
  for (const [id,reserve] of [['smg',168],['shotgun',40],['rifle',150]] as const) {
    g.equipWeapon(id);
    expect(p.weaponState.reserveAmmo).toBe(reserve);
  }
});

describe('Velvet Palm visits', () => {
  function atBar() {
    const setup = scenario(pos(-93, 84.5));
    frame(setup.g, { interactPressed: true });
    expect(setup.s.phase).toBe('girls_bar');
    return setup;
  }

  function conversation(g: GameSimulation, s: GameSnapshot) {
    const b = s.girlsBar, lines = [];
    for (let i = 0; i < 3; i++) {
      expect(b.turnIndex).toBe(i);
      expect(b.canInviteAfter).toBe(false);
      expect(b.choices).toHaveLength(5);
      expect(new Set(b.choices.map(c => c.text)).size).toBe(5);
      expect(new Set(b.choices.map(c => c.id)).size).toBe(5);
      expect(b.choices.every(c => /[ぁ-んァ-ヶ一-龠]/.test(c.text))).toBe(true);
      lines.push(b.dialogue);
      const choice = b.choices[i].id;
      g.girlsBarChoose(choice);
      g.girlsBarChoose(choice); // delayed duplicate click
      expect(b.turnIndex).toBe(i + 1);
    }
    expect(b.choices).toEqual([]);
    expect(b.canInviteAfter).toBe(true);
    return lines;
  }

  it.each(['reina', 'miyu', 'karen'] as const)('gives %s five replies on all nine turns and blocks early wins', id => {
    const { s, g } = atBar();
    const progress = s.girlsBar.girls[id], lines = [];
    vi.spyOn(Math, 'random').mockReturnValue(0);
    for (let day = 1; day <= 3; day++) {
      s.time.dayCount = day;
      g.girlsBarSelectGirl(id);
      g.girlsBarSelectGirl(id);
      expect(progress.visits).toBe(day);
      expect(s.girlsBar.visitedToday[id]).toBe(true);
      lines.push(...conversation(g, s));
      progress.affection = progress.trust = 100;
      if (day < 3) {
        g.girlsBarInviteAfter();
        expect(s.girlsBar.lastEnding).not.toBe('take_home_success');
        expect(progress.conquered).toBe(false);
      }
    }
    expect(new Set(lines).size).toBe(9);
    g.closeGirlsBar();
    expect(g.getPhase()).toBe('playing');
  });

  it.each([['cast_drink',300,'pour'], ['cocktail',800,'pour'], ['champagne',3500,'champagne_pop'],
    ['dom_perignon',12000,'champagne_pop'], ['champagne_tower',35000,'champagne_pop']] as const)(
    'charges for %s with diminishing returns and no overdraft', (drink, price, kind) => {
      mockStorage();
      const { s, p, g } = atBar();
      p.cash = price * 2;
      g.girlsBarSelectGirl('reina');
      const girl = s.girlsBar.girls.reina;
      g.girlsBarOrderDrink(drink);
      expect(frame(g)).toContainEqual({ type: 'girls_bar_sfx', kind });
      expect(p.cash).toBe(price);
      const first = girl.affection;
      expect(first).toBeGreaterThan(0);
      expect(girl.trust).toBeGreaterThan(0);
      g.girlsBarOrderDrink(drink);
      expect(girl.affection - first).toBeLessThan(first);
      g.girlsBarOrderDrink(drink);
      expect(p.cash).toBe(0);
      expect(girl.totalSpent).toBe(price * 2);
      expect(readSave()?.world.girlsBar.girls.reina).toEqual(girl);
    });

  it.each([[0.14, 0.99, 'customer_only'], [0.8, 0.2, 'tease_friendzone'], [0.139, 0, 'take_home_success']] as const)(
    'uses the capped roll %s and personality roll %s for %s', (luck, reaction, ending) => {
      const { s, g, p } = atBar();
      Object.assign(s.time, { dayCount: 3, hour: 23.8 });
      const girl = s.girlsBar.girls.reina;
      Object.assign(girl, { visits: 2, lastVisitDay: 2 });
      g.girlsBarSelectGirl('reina');
      conversation(g, s);
      girl.affection = girl.trust = 100;
      p.stamina = 2;
      p.vaultCash = 4000;
      vi.spyOn(Math, 'random').mockReturnValueOnce(luck).mockReturnValueOnce(reaction);
      g.girlsBarInviteAfter();
      g.girlsBarInviteAfter();
      const after = g.getSnapshot();
      expect(after.girlsBar.lastEnding).toBe(ending);
      expect(after.girlsBar.endingMessage).toBeTruthy();
      expect(after.girlsBar.girls.reina.conquered).toBe(ending === 'take_home_success');
      if (ending === 'take_home_success') {
        expect(after).toMatchObject({ currentMap: 'home', phase: 'playing', raid: { active: false },
          player: { stamina: 125, maxStamina: 125, barBuffRemainingSec: 300, vaultCash: 4000 },
          time: { dayCount: 4, formatted: '07:00' } });
        expect(after.girlsBar.visitedToday.reina).toBe(false);
        expect(g.step(0, idle).some(e => e.type === 'raid_ended')).toBe(false);
      } else expect(after.currentMap).toBe('city');
    });

  it('gives Miyu a strong teasing bias and plays both conversation reactions', () => {
    const { s, g } = atBar();
    const girl = s.girlsBar.girls.miyu;
    girl.visits = 2;
    g.girlsBarSelectGirl('miyu');
    g.girlsBarChoose(s.girlsBar.choices[0].id);
    expect(frame(g)).toContainEqual({ type: 'girls_bar_sfx', kind: 'awkward' });
    g.girlsBarChoose(s.girlsBar.choices[0].id);
    expect(frame(g)).toContainEqual({ type: 'girls_bar_sfx', kind: 'heart' });
    g.girlsBarChoose(s.girlsBar.choices[0].id);
    girl.affection = girl.trust = 100;
    vi.spyOn(Math, 'random').mockReturnValueOnce(0.01).mockReturnValue(0.8);
    g.girlsBarInviteAfter();
    expect(s.girlsBar.lastEnding).toBe('tease_friendzone');
  });
});

describe('street encounters and vehicles', () => {
  function street(archetype: 'weak_elder' | 'bruiser') {
    const setup = scenario(pos(0, 20), 0, true);
    const { g, s } = setup;
    const n = s.npcs.find(n => n.role === 'civilian' && !n.seatedInVehicleId && n.archetype === archetype)!;
    n.pos = pos(0, 18.8);
    s.npcs = [n];
    s.vehicles = [s.vehicles[0]];
    frame(g);
    expect(s.activeInteraction?.hint).toBe('[E] 絡む');
    frame(g, { interactPressed: true });
    expect(s.phase).toBe('confront');
    expect(s.activeConfrontation).toMatchObject({ context: 'street', archetype, npcId: n.id });
    return { ...setup, n };
  }

  it('allows leaving or intimidating an unarmed elder', () => {
    const { g, s, p } = street('weak_elder');
    g.closeConfrontation();
    expect(g.getPhase()).toBe('playing');
    frame(g, { interactPressed: true });
    vi.spyOn(Math, 'random').mockReturnValue(0);
    g.streetConfrontExtort();
    expect(p.cash).toBe(720);
    expect(s.activeConfrontation).toBeNull();
    expect(p.activeBrawlNpcId).toBeNull();
    expect(p.heat).toBe(0);
  });

  it('lets a bruiser reject extortion and fight back', () => {
    const { g, p, n } = street('bruiser');
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    g.streetConfrontExtort();
    expect(p).toMatchObject({ activeBrawlOrigin: 'fight', activeBrawlNpcId: n.id });
    run(g, 0.6);
    expect(p.hp).toBe(76);
  });

  it('awards cash for a street win and alerts a witness', () => {
    const { g, p, n, s } = street('weak_elder');
    g.confrontFight();
    frame(g, { meleePunchPressed: true });
    run(g, 0.4);
    const cop = createInitialWorld('city').npcs.find(actor => actor.role === 'police' && !actor.assignedVehicleId)!;
    Object.assign(cop, { pos: pos(0, 32), yaw: 0 });
    s.npcs.push(cop);
    expect(frame(g, { meleeKickPressed: true })).toContainEqual(expect.objectContaining({ type: 'brawl_result', victory: true }));
    expect(n.alive).toBe(false);
    expect(p.cash).toBeGreaterThanOrEqual(700);
    expect(p.cash).toBeLessThanOrEqual(1200);
    expect(p.activeBrawlNpcId).toBeNull();
    expect(p.notorietyScore).toBeGreaterThan(0);
    expect(p.wantedLevel).toBeGreaterThan(0);
  });

  it('spawns six moving motorcycles with drivers and leans into a turn', () => {
    const s = createInitialWorld('city'), g = new GameSimulation(s);
    const bikes = s.vehicles.filter(v => v.kind === 'motorcycle');
    expect(bikes).toHaveLength(6);
    const starts = bikes.map(b => b.pos);
    run(g, 1.5);
    bikes.forEach((bike, i) => {
      expect(distance(starts[i], bike.pos)).toBeGreaterThan(2);
      expect(s.npcs.find(n => n.id === bike.occupantDriverId)?.seatedInVehicleId).toBe(bike.id);
    });
    const bike = makeVehicle('bike', 'motorcycle', { pos: pos(0,0), yaw: 0 });
    bike.speed = 14;
    driveVehicle(bike, { ...idle, right: 1 }, 0.05, [], closed);
    expect(bike.leanAngle).toBeCloseTo(-bike.steerAngle * 0.55);
    expect(bike.leanAngle).toBeLessThan(0);
    const side = pos(0.86, 0);
    bike.yaw = 0;
    bike.pos = pos(0, 0);
    expect(resolveCircleVehicles(side, 0.39, [bike])).toBe(side);
  });

  it('opens exactly the corresponding expansion walls after each purchase', () => {
    const { g, s, p } = scenario(pos(-10, -5), 0, false, 'home');
    p.cash = 110000;
    frame(g, { interactPressed: true });
    const openGarage = () => [...g['open']].filter(id => id.startsWith('garage_')).sort();
    expect(openGarage()).toEqual(['garage_ext1_east','garage_ext1_north','garage_ext2_east','garage_ext2_north']);
    expect(g.buyItem('garage_expand_2').ok).toBe(false);
    expect(g.buyItem('garage_expand_1').ok).toBe(true);
    expect(s.player.garageTier).toBe(1);
    expect(openGarage()).toEqual(['garage_ext2_east','garage_ext2_north','garage_wall_tier0']);
    expect(g.buyItem('garage_expand_2').ok).toBe(true);
    expect(p.garageTier).toBe(2);
    expect(openGarage()).toEqual(['garage_ext1_east','garage_wall_tier0']);
  });

  it.each(['civilian', 'motorcycle'] as const)('hijacks a %s and takes it through storage, reload and departure', kind => {
    mockStorage();
    const s = createInitialWorld('city'), p = s.player;
    const car = s.vehicles.find(v => v.kind === kind)!;
    const driver = s.npcs.find(n => n.id === car.occupantDriverId)!;
    car.pos = pos(0, 20);
    car.yaw = 0;
    p.pos = pos(2, 20);
    p.garageTier = 1;
    p.storedVehicles.push({ kind: 'civilian', colorHex: 234, bayIndex: 1 });
    const g = new GameSimulation(s);
    frame(g, { vehicleTogglePressed: true });
    expect(p.inVehicleId).toBe(car.id);
    expect(driver).toMatchObject({ animState: 'down', seatedInVehicleId: null });
    expect(distance(driver.pos, car.pos)).toBeGreaterThan(1);
    expect(car.driver).toBe('player');
    g.manualSave();
    expect(readSave()?.world.player.inVehicleId).toBe(car.id);
    car.pos = pos(-191, 20);
    frame(g);
    const resumed = new GameSimulation();
    resumed.continueGame();
    const home = resumed.getSnapshot();
    expect(home.currentMap).toBe('home');
    expect(home.player.storedVehicles[1]).toEqual({ bayIndex: 2, kind, colorHex: car.colorHex });
    expect(home.vehicles.filter(v => v.storedInHome)).toHaveLength(2);
    const parked = home.vehicles.find(v => v.pos.x === HOME_LAYOUT.garageBays[2].pos.x)!;
    home.player.pos = pos(parked.pos.x - 1.6, parked.pos.z);
    const out = new GameSimulation(home);
    frame(out, { vehicleTogglePressed: true });
    run(out, 1.4, { forward: 1 });
    const city = out.getSnapshot();
    expect(city.currentMap).toBe('city');
    expect(city.player.storedVehicles).toHaveLength(1);
    expect(city.vehicles.find(v => v.id === city.player.inVehicleId)).toMatchObject({ kind, colorHex: car.colorHex });
    expect(readSave()?.world.player.inVehicleId).toBe(city.player.inVehicleId);
  });
});

describe('police escalation and the bulletin board', () => {
  it.each([[7.49, 130], [7.5, 75], [10.99, 30]])('scales nonlethal officer impacts at %s m/s', (speed, hp) => {
    const { g, s, p } = scenario(pos(0, 20));
    const car = s.vehicles[0], cop = s.npcs[0];
    Object.assign(car, { pos: { ...p.pos }, yaw: 0, speed: speed + 0.25 });
    Object.assign(cop, { role: 'police', pos: pos(0, 17.2), hp: 130, suppressedRemaining: 10 });
    s.npcs = [cop];
    const events = frame(g, { vehicleTogglePressed: true });
    expect(cop.hp).toBe(hp);
    expect(cop.alive).toBe(true);
    expect(events.some(e => e.type === 'roadkill')).toBe(false);
    expect(s.stats.copsDowned).toBe(0);
  });

  it('downs a full-health officer at exactly 11 m/s, only once per officer', () => {
    const { g, s, p } = scenario(pos(0, 20));
    const car = s.vehicles[0], cop = s.npcs[0];
    Object.assign(car, { pos: { ...p.pos }, yaw: 0, speed: 11.25 }); // 11 after rolling drag
    Object.assign(cop, { role: 'police', pos: pos(0, 17.2), hp: 130 });
    s.npcs = [cop];
    const events = frame(g, { vehicleTogglePressed: true });
    expect(cop).toMatchObject({ hp: 0, alive: false, animState: 'down' });
    expect(events.filter(e => e.type === 'roadkill')).toEqual([{ type: 'roadkill', role: 'police', pos: cop.pos }]);
    expect(s.stats.copsDowned).toBe(1);
    expect(p).toMatchObject({ notorietyScore: 25, wantedLevel: 2 });
    expect(run(g, 0.5).some(e => e.type === 'roadkill')).toBe(false);
  });

  it('counts a whole squad sighting once and silently lists the player at six', () => {
    const { g, s, p } = scenario(pos(0, 20), 0, true);
    Object.assign(p, { policeSightings: 5, wantedLevel: 1, heat: 25, heatCooldown: 5, heatCooldownMax: 12.5 });
    s.npcs = s.npcs.filter(n => n.role === 'police' && !n.seatedInVehicleId).slice(0, 3);
    s.npcs.forEach((n,i) => Object.assign(n, { pos: pos(i - 1, 32), yaw: 0, suppressedRemaining: 25 }));
    const events = run(g, 0.5);
    expect(p.policeSightings).toBe(6);
    expect(p.isWantedCriminal).toBe(true);
    expect(events.filter(e => e.type === 'toast' || e.type === 'wanted_changed')).toEqual([]);
    expect(s.wantedBoard).toBeNull();
  });

  it.each(['wanted_board_plaza','wanted_board_precinct'])('keeps notoriety silent until inspecting %s', id => {
    const { g, s, p } = scenario(pos(0,20));
    const board = s.nodes.find(n => n.id === id)!;
    p.pos = pos(board.pos.x, board.pos.z);
    p.notorietyScore = 99;
    p.policeSightings = 4;
    s.stats.copsDowned = 2;
    frame(g, { interactPressed: true });
    expect(s.wantedBoard).toMatchObject({ playerListed: false, bountyAmount: 0, charges: [] });
    expect(s.wantedBoard?.otherFugitives).toHaveLength(3);
    g.closeWantedBoard();
    expect(s.wantedBoard).toBeNull();
    p.notorietyScore++;
    expect(frame(g)).toEqual([]);
    expect(p.isWantedCriminal).toBe(true);
    frame(g, { interactPressed: true });
    expect(s.phase).toBe('wanted_board');
    expect(s.wantedBoard).toMatchObject({ visible: true, playerListed: true, bountyAmount: 80000, sightingsCount: 4 });
    expect(s.wantedBoard?.charges.length).toBeGreaterThan(1);
    g.closeWantedBoard();
    expect(g.getPhase()).toBe('playing');
  });

  function pursuit(level: 3 | 4, listed: boolean, heat: number) {
    const setup = scenario(pos(0, 20));
    Object.assign(setup.p, { isWantedCriminal: listed, wantedLevel: level, heat, heatCooldown: 3, heatCooldownMax: 20 });
    return setup;
  }

  it('tracks outdoors, fires, respects indoor cover and leaves when pursuit ends', () => {
    const { g, s, p } = pursuit(3, false, 75);
    frame(g);
    expect(s.helicopter).toBeNull();
    p.isWantedCriminal = true;
    frame(g);
    const heli = s.helicopter!;
    expect(heli).toMatchObject({ active: true, hp: 260, maxHp: 260, pos: { y: 24 } });
    expect(distance(heli.pos, p.pos)).toBeCloseTo(26);
    expect(distance(heli.spotlightTarget, p.pos)).toBeLessThan(6);
    expect(p.heatCooldown).toBe(20);
    expect(run(g, 2.2)).toContainEqual(expect.objectContaining({ type: 'heli_fire' }));
    expect(heli.firing).toBe(true);
    expect(p.hp).toBe(92);
    p.pos = pos(-93,84.5);
    expect(run(g, 2.5).some(e => e.type === 'heli_fire')).toBe(false);
    expect(p.heatCooldown).toBeLessThan(20);
    p.wantedLevel = 0;
    frame(g);
    expect(s.helicopter).toBeNull();
  });

  it('preserves an active spotlight and sighting cooldown across reloads', () => {
    mockStorage();
    const { g, p } = pursuit(3, true, 75);
    frame(g);
    expect(p.policeSightings).toBe(1);
    g.manualSave();
    const resumed = new GameSimulation();
    resumed.continueGame();
    expect(resumed.getSnapshot().helicopter?.active).toBe(true);
    frame(resumed);
    expect(resumed.getSnapshot().player).toMatchObject({ isWantedCriminal: true, policeSightings: 1 });
  });

  it('allows aimed fire to down a helicopter and persists its respawn cooldown', () => {
    mockStorage();
    const { g, s, p } = pursuit(4, false, 90);
    frame(g);
    expect(s.vehicles.some(v => v.kind === 'tank')).toBe(false);
    g.equipWeapon('pistol');
    for (let i = 0; i < 5; i++) {
      const heli = s.helicopter!;
      p.yaw = yawTo(p.pos, heli.pos);
      p.pitch = Math.atan2(heli.pos.y - eye(p).y, distance(p.pos, heli.pos));
      s.camera = updateCamera(s, 0, boxes, closed, 0, true);
      frame(g, { firePressed: true });
      if (i < 4) {
        expect(heli.hp).toBe(260 - (i + 1) * 52);
        run(g, 0.3);
      }
    }
    expect(s.helicopter).toBeNull();
    g.manualSave();
    const resumed = new GameSimulation();
    resumed.continueGame();
    expect(resumed.getSnapshot().currentMap).toBe('city');
    run(resumed, 1);
    expect(resumed.getSnapshot().helicopter).toBeNull();
  });

  it.each([0, 3, 6])('telegraphs a single tank shot and applies blast falloff at %s m', shift => {
    const { g, s, p } = pursuit(4, false, 92);
    frame(g);
    const tank = s.vehicles.find(v => v.kind === 'tank')!;
    expect(tank).toMatchObject({ hp: 900, maxHp: 900, driver: 'ai' });
    expect(vehicleSpecs(tank).top).toBe(11.5);
    const start = tank.pos;
    tank.turretYaw = 0;
    frame(g);
    expect(Math.abs(tank.turretYaw!)).toBeCloseTo(0.075);
    expect(distance(tank.pos, start)).toBeGreaterThan(0);
    expect(run(g, 3.95).some(e => e.type === 'tank_cannon')).toBe(false);
    expect(tank.sirenOn).toBe(true);
    p.pos.z += shift;
    const events = run(g, 0.7);
    const shots = events.filter(e => e.type === 'tank_cannon');
    expect(shots).toHaveLength(1);
    expect(tank.sirenOn).toBe(false);
    expect(shots[0].explosionPos).toEqual(pos(0,20,0.2));
    expect(events.filter(e => e.type === 'player_damaged' && e.source === 'crash').map(e => e.type === 'player_damaged' && e.amount))
      .toEqual(shift === 0 ? [38] : shift === 3 ? [13] : []);
    expect(s.vehicles.filter(v => v.kind === 'tank')).toHaveLength(1);
  });

  it('hydrates a pre-Wave 2 city save, including traffic and new interactions', () => {
    const storage = mockStorage();
    const s = createInitialWorld('city'), g = new GameSimulation(s);
    g.manualSave();
    const key = 'rob-run.looty-bay.v4';
    const data = JSON.parse(storage.get(key)!);
    const world = data.world as GameSnapshot;
    for (const field of ['girlsBar','helicopter','wantedBoard']) Reflect.deleteProperty(world, field);
    for (const field of ['storedVehicles','garageTier','isWantedCriminal','policeSightings','notorietyScore'])
      Reflect.deleteProperty(world.player, field);
    world.nodes = world.nodes.filter(n => n.type !== 'girls_bar_seat' && n.type !== 'wanted_board');
    world.npcs = world.npcs.filter(n => n.role !== 'cast' && !(n.role === 'civilian' && n.seatedInVehicleId));
    world.vehicles = world.vehicles.filter(v => v.kind !== 'motorcycle');
    for (const v of world.vehicles) if (v.kind === 'civilian') v.occupantDriverId = null;
    storage.set(key, JSON.stringify(data));
    const restored = readSave()!.world;
    expect(restored).toMatchObject({ helicopter: null, wantedBoard: null, girlsBar: { activeGirlId: null },
      player: { storedVehicles: [], garageTier: 0, isWantedCriminal: false, policeSightings: 0, notorietyScore: 0 } });
    expect(restored.nodes).toHaveLength(CITY_LAYOUT.heistNodes.length);
    expect(restored.npcs.filter(n => n.role === 'cast')).toHaveLength(3);
    expect(restored.npcs.filter(n => n.role === 'civilian' && n.seatedInVehicleId)).toHaveLength(16);
  });
});
