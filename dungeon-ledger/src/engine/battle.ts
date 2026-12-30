import { ENEMY_DEFS, PROVISIONAL_CONFIG, TRAP_DEFS } from '../shared/config';
import type {
  BattleDefender,
  BattleEnemy,
  BattleLogEntry,
  BattleLootDrop,
  BattleProjectile,
  BattleState,
  BattleVisualEffect,
  DungeonTile,
  EnemyArchetype,
  GameState,
  GridPos,
  ItemInstance,
  ItemRarity,
  MaterialType,
  RaidForecast,
  StaffMember,
} from '../shared/types';
import {
  allTiles,
  bestFacility,
  damageFacility,
  facilitiesOf,
  hasStorage,
  syncCoreFacility,
  trapWear,
} from './facilities';
import { createItem, grantMaterials, salvageYield } from './items';
import { earn } from './ledger';
import { findInvasionPath, findPath, getTile, isWalkable, neighbours } from './pathfinding';
import { buildSpawnQueue } from './raids';
import { chance, makeId, pick, random, randomInt, randomRange } from './rng';
import { effectiveness, findStaff, grantXp, logisticsRepairMultiplier, tacticianAura } from './staff';
import { clamp, distance, highlight, round1, tileKey } from './util';

export const MAX_FRAME_SECONDS = 0.25;
export const MAX_SUBSTEP_SECONDS = 0.05;
/** Reserved `trapRuntime` entry holding the cleanup countdown (all others are "x,y"). */
const CLEANUP_KEY = 'cleanup';
const BOMBARD_WARN_SECONDS = 1.8;
const BOMBARD_RADIUS = 1.3;
const BOMBARD_CORE_DAMAGE = 11;
const CORE_REACH = 0.8;
const DEFENDER_REACH = 1.05;
const DEFENDER_LEASH = 2.6;
const DEAD_FADE_SECONDS = 0.7;
/** Condition lost by goods left on the floor until the final sweep. */
const SWEEP_CONDITION_LOSS = 4;
const MAX_LOG = 80;
const MAX_EFFECTS = 70;

export type BattleOutcome = 'ongoing' | 'finished' | 'core_destroyed';

// ---------------------------------------------------------------- setup

export function startBattle(
  state: GameState,
  forecast: RaidForecast & { intensity: 'recon' | 'assault' | 'siege' },
): void {
  const spawnQueue = buildSpawnQueue(state, forecast);
  const trapRuntime: BattleState['trapRuntime'] = {};
  for (const tile of allTiles(state)) {
    if (tile.trap) trapRuntime[tileKey(tile.x, tile.y)] = { cooldown: 0, activeFlash: 0 };
  }
  state.battle = {
    waveNumber: state.ledger.filter((record) => record.hadRaid).length + 1,
    raidName: forecast.raidName,
    raidIntensity: forecast.intensity,
    elapsedSeconds: 0,
    speed: 1,
    stage: 'active',
    spawnQueue,
    enemies: [],
    defenders: deployDefenders(state),
    lootDrops: [],
    projectiles: [],
    effects: [],
    trapRuntime,
    stats: {
      totalEnemies: spawnQueue.length,
      defeated: 0,
      escaped: 0,
      coreDamage: 0,
      cashLooted: 0,
      itemsDropped: 0,
      itemsCollected: 0,
      trapsTriggered: 0,
      bombardmentsBlocked: 0,
      bombardmentsHit: 0,
    },
    log: [],
  };
  log(state.battle, `${forecast.raidName}：敵 ${spawnQueue.length} 名が接近中。`, 'warning');
  state.phase = 'battle';
}

function deployDefenders(state: GameState): BattleDefender[] {
  const route = findInvasionPath(state.dungeon) ?? [state.dungeon.core];
  const nearCore = (offset: number): GridPos => route[Math.max(0, route.length - 1 - offset)];
  const deployed: Array<{ member: StaffMember; post: GridPos }> = [];
  let guards = 0;
  let carriers = 0;
  for (const member of state.staff) {
    const post = member.assignment;
    const busyElsewhere = post.kind === 'farm' || post.kind === 'shop';
    if (post.kind === 'tile') {
      const tile = getTile(state.dungeon, post.x, post.y);
      deployed.push({ member, post: isWalkable(tile) ? { x: post.x, y: post.y } : nearCore(2) });
    } else if (member.role === 'defender' && !busyElsewhere) {
      deployed.push({ member, post: nearCore(2 + (guards++ % 3)) });
    } else if (member.role === 'hauler' && !busyElsewhere) {
      deployed.push({ member, post: nearCore(1 + (carriers++ % 2)) });
    } else if (member.role === 'manager' && post.kind === 'idle') {
      deployed.push({ member, post: nearCore(1) });
    }
  }
  // Someone always answers the alarm: the family head guards an unmanned bastion.
  if (deployed.length === 0) {
    const head = state.staff.find((member) => member.isFamily);
    if (head) deployed.push({ member: head, post: nearCore(2) });
  }
  const aura = tacticianAura(deployed.map((entry) => entry.member));
  const barracks = bestFacility(state, 'barracks');
  const hpBonus = 1 + (barracks ? barracks.level * 0.1 : 0);
  return deployed.map(({ member, post }) => {
    const gear = gearBonus(state, member);
    const ace = member.growthFocus === 'ace_combat';
    const roleFactor = member.role === 'defender' ? 1 : 0.7;
    const maxHp = Math.round(
      (85 + member.stats.combat * 1.3 + member.level * 5) * hpBonus * (ace ? 1.1 : 1),
    );
    return {
      staffId: member.id,
      name: member.name,
      role: member.role,
      x: post.x,
      y: post.y,
      homeX: post.x,
      homeY: post.y,
      hp: maxHp,
      maxHp,
      attack: round1(
        ((7 + member.stats.combat * 0.24) * roleFactor * (ace ? 1.12 : 1) + gear.attack) *
          effectiveness(member) *
          aura,
      ),
      defense: round1((member.stats.combat * 0.12 + gear.defense) * aura),
      attackCooldown: 0,
      state: 'guarding',
      carryingLootId: null,
    };
  });
}

/** Combat contribution of worn gear, scaled by quality, condition and upgrades. */
export function gearBonus(state: GameState, member: StaffMember): { attack: number; defense: number } {
  let attack = 0;
  let defense = 0;
  for (const id of [member.equippedWeaponId, member.equippedArmorId]) {
    const item = id ? state.inventory.find((entry) => entry.id === id) : undefined;
    if (!item?.combatBonus) continue;
    const scale =
      (0.7 + item.quality / 160) * (0.55 + item.condition / 220) * (1 + item.upgradeStage * 0.18);
    attack += item.combatBonus.attack * scale;
    defense += item.combatBonus.defense * scale;
  }
  return { attack, defense };
}

// ---------------------------------------------------------------- small helpers

function log(battle: BattleState, text: string, severity: BattleLogEntry['severity']): void {
  battle.log.push({ time: round1(battle.elapsedSeconds), text, severity });
  if (battle.log.length > MAX_LOG) battle.log.shift();
}

function addEffect(
  state: GameState,
  battle: BattleState,
  kind: BattleVisualEffect['kind'],
  at: GridPos,
  ttl: number,
  text?: string,
): void {
  const effect: BattleVisualEffect = {
    id: makeId(state, 'fx'),
    x: at.x,
    y: at.y,
    kind,
    ttl,
    maxTtl: ttl,
  };
  if (text !== undefined) effect.text = text;
  battle.effects.push(effect);
  if (battle.effects.length > MAX_EFFECTS) {
    // Bombardment warnings carry gameplay, so only cosmetic effects are dropped.
    const index = battle.effects.findIndex((entry) => entry.kind !== 'bombard_warn');
    if (index >= 0) battle.effects.splice(index, 1);
  }
}

function addProjectile(
  state: GameState,
  battle: BattleState,
  kind: BattleProjectile['kind'],
  from: GridPos,
  to: GridPos,
): void {
  battle.projectiles.push({
    id: makeId(state, 'prj'),
    fromX: from.x,
    fromY: from.y,
    toX: to.x,
    toY: to.y,
    progress: 0,
    kind,
  });
}

function isThreat(enemy: BattleEnemy): boolean {
  return enemy.state !== 'dead' && enemy.state !== 'retreating';
}

function nearest<T extends GridPos>(from: GridPos, list: readonly T[], maxRange: number): T | null {
  let best: T | null = null;
  let bestDistance = maxRange;
  for (const entry of list) {
    const d = distance(from, entry);
    if (d <= bestDistance) {
      best = entry;
      bestDistance = d;
    }
  }
  return best;
}

function mitigated(attack: number, defense: number): number {
  return Math.max(1, (attack * 60) / (60 + Math.max(0, defense) * 3));
}

/** Moves `unit` straight toward `target`; returns true on arrival. */
function stepToward(unit: GridPos, target: GridPos, travel: number): boolean {
  const d = distance(unit, target);
  if (d <= travel || d < 1e-6) {
    unit.x = target.x;
    unit.y = target.y;
    return true;
  }
  unit.x += ((target.x - unit.x) / d) * travel;
  unit.y += ((target.y - unit.y) / d) * travel;
  return false;
}

function cellOf(pos: GridPos): GridPos {
  return { x: Math.round(pos.x), y: Math.round(pos.y) };
}

/** Friendly movement that respects walls; barricades open for the household. */
function walk(state: GameState, unit: GridPos, target: GridPos, travel: number): boolean {
  const path = findPath(state.dungeon, cellOf(unit), cellOf(target), 1);
  if (!path) return true;
  if (path.length <= 1) return stepToward(unit, target, travel);
  stepToward(unit, path[1], travel);
  return false;
}

// ---------------------------------------------------------------- simulation

export function simulate(state: GameState, seconds: number): BattleOutcome {
  let remaining = seconds;
  while (remaining > 1e-9) {
    const dt = Math.min(MAX_SUBSTEP_SECONDS, remaining);
    remaining -= dt;
    const outcome = tick(state, dt);
    if (outcome !== 'ongoing') return outcome;
  }
  return 'ongoing';
}

function tick(state: GameState, dt: number): BattleOutcome {
  const battle = state.battle;
  if (!battle || battle.stage === 'finished') return 'finished';
  battle.elapsedSeconds += dt;
  spawnEnemies(state, battle);
  updateTraps(state, battle, dt);
  for (const enemy of battle.enemies) updateEnemy(state, battle, enemy, dt);
  battle.enemies = battle.enemies.filter(
    (enemy) =>
      !(enemy.state === 'dead' && enemy.attackCooldown <= 0) &&
      !(enemy.state === 'retreating' && enemy.pathIndex <= 0),
  );
  for (const defender of battle.defenders) updateDefender(state, battle, defender, dt);
  updateVisuals(state, battle, dt);
  if (state.coreHp <= 0) {
    battle.stage = 'finished';
    log(battle, '蒼脈核が沈黙した……防衛線は崩壊した。', 'warning');
    return 'core_destroyed';
  }
  return updateStage(state, battle, dt);
}

function updateStage(state: GameState, battle: BattleState, dt: number): BattleOutcome {
  if (battle.stage === 'active') {
    if (battle.elapsedSeconds >= PROVISIONAL_CONFIG.defaultBattleMaxSeconds) {
      const pending = battle.spawnQueue.length;
      battle.spawnQueue = [];
      battle.stats.escaped += pending;
      for (const enemy of battle.enemies) if (isThreat(enemy)) retreat(battle, enemy);
      log(battle, '長期戦を嫌い、残存部隊が撤退を始めた。', 'info');
    }
    if (battle.spawnQueue.length === 0 && !battle.enemies.some(isThreat)) {
      battle.stage = 'cleanup';
      battle.trapRuntime[CLEANUP_KEY] = {
        cooldown: PROVISIONAL_CONFIG.defaultCleanupSeconds,
        activeFlash: 0,
      };
      log(battle, '侵攻は止んだ。戦利品の回収を急げ。', 'info');
    }
    return 'ongoing';
  }
  const timer = battle.trapRuntime[CLEANUP_KEY];
  timer.cooldown -= dt;
  const shellsInFlight = battle.effects.some((effect) => effect.kind === 'bombard_warn');
  if (timer.cooldown > 0 || shellsInFlight) return 'ongoing';
  for (const drop of battle.lootDrops) {
    if (!drop.collected) collectDrop(state, battle, drop, null);
  }
  for (const defender of battle.defenders) defender.carryingLootId = null;
  battle.stage = 'finished';
  delete battle.trapRuntime[CLEANUP_KEY];
  return 'finished';
}

function updateVisuals(state: GameState, battle: BattleState, dt: number): void {
  for (const projectile of battle.projectiles) {
    projectile.progress = Math.min(1, projectile.progress + dt * (projectile.kind === 'shell' ? 1 : 4.5));
  }
  battle.projectiles = battle.projectiles.filter((projectile) => projectile.progress < 1);
  const landed: BattleVisualEffect[] = [];
  battle.effects = battle.effects.filter((effect) => {
    effect.ttl -= dt;
    if (effect.ttl > 0) return true;
    if (effect.kind === 'bombard_warn') landed.push(effect);
    return false;
  });
  for (const warning of landed) resolveBombardment(state, battle, warning);
}

// ---------------------------------------------------------------- enemies

function spawnEnemies(state: GameState, battle: BattleState): void {
  while (battle.spawnQueue.length > 0 && battle.spawnQueue[0].spawnAtSeconds <= battle.elapsedSeconds) {
    const [spawn] = battle.spawnQueue.splice(0, 1);
    battle.enemies.push(createEnemy(state, spawn.archetype));
  }
}

export function createEnemy(state: GameState, archetype: EnemyArchetype): BattleEnemy {
  const def = ENEMY_DEFS[archetype];
  const { entrance } = state.dungeon;
  const hpScale = 1 + Math.min(1.4, (state.day - 1) * 0.022);
  const attackScale = 1 + Math.min(0.7, (state.day - 1) * 0.012);
  const maxHp = Math.round(def.maxHp * hpScale);
  return {
    id: makeId(state, 'foe'),
    archetype,
    name: def.name,
    x: entrance.x,
    y: entrance.y,
    hp: maxHp,
    maxHp,
    armor: def.armor,
    attack: round1(def.attack * attackScale),
    speed: def.speed,
    range: def.range,
    // Spotters need a moment before their first fire mission.
    attackCooldown: archetype === 'artillery_spotter' ? 2.4 : 0,
    state: 'advancing',
    slowTimer: 0,
    shockTimer: 0,
    burnTimer: 0,
    pathIndex: 1,
    path: findInvasionPath(state.dungeon) ?? [entrance, state.dungeon.core],
    facing: 0,
  };
}

function retreat(battle: BattleState, enemy: BattleEnemy): void {
  enemy.state = 'retreating';
  battle.stats.escaped += 1;
}

function face(enemy: BattleEnemy, target: GridPos): void {
  const dx = target.x - enemy.x;
  const dy = target.y - enemy.y;
  if (dx !== 0 || dy !== 0) enemy.facing = Math.atan2(dy, dx);
}

function moveSpeed(enemy: BattleEnemy): number {
  let speed = enemy.speed;
  if (enemy.slowTimer > 0) speed *= TRAP_DEFS.tar_pit.slowFactor ?? 1;
  if (enemy.shockTimer > 0) speed *= 0.3;
  return speed;
}

function updateEnemy(state: GameState, battle: BattleState, enemy: BattleEnemy, dt: number): void {
  if (enemy.state === 'dead') {
    enemy.attackCooldown -= dt;
    return;
  }
  if (enemy.burnTimer > 0) {
    enemy.hp -= (TRAP_DEFS.flame_vent.burnDamage ?? 0) * Math.min(dt, enemy.burnTimer);
    if (enemy.hp <= 0 && enemy.state !== 'retreating') {
      killEnemy(state, battle, enemy, null);
      return;
    }
  }
  const stunned = enemy.shockTimer > 0;
  const speed = moveSpeed(enemy);
  enemy.slowTimer = Math.max(0, enemy.slowTimer - dt);
  enemy.shockTimer = Math.max(0, enemy.shockTimer - dt);
  enemy.burnTimer = Math.max(0, enemy.burnTimer - dt);

  if (enemy.state === 'retreating') {
    const back = enemy.path[Math.max(0, enemy.pathIndex - 1)];
    face(enemy, back);
    if (stepToward(enemy, back, enemy.speed * 1.5 * dt)) enemy.pathIndex -= 1;
    return;
  }
  enemy.attackCooldown -= stunned ? dt * 0.5 : dt;

  const isSpotter = enemy.archetype === 'artillery_spotter';
  const alive = battle.defenders.filter((defender) => defender.state !== 'downed');
  const foe = nearest(enemy, alive, isSpotter ? 1 : Math.max(enemy.range, 0.95));
  const def = ENEMY_DEFS[enemy.archetype];

  // Once at the core, winding up the strike takes priority over everything else.
  const goal = enemy.path[enemy.path.length - 1];
  if (enemy.state === 'attacking_core' || distance(enemy, goal) <= CORE_REACH) {
    face(enemy, goal);
    if (enemy.state !== 'attacking_core') {
      enemy.state = 'attacking_core';
      enemy.attackCooldown = Math.min(2, def.attackCooldown * 1.3);
      return;
    }
    if (enemy.attackCooldown <= 0) strikeCore(state, battle, enemy);
    return;
  }

  if (isSpotter && enemy.attackCooldown <= 0) {
    callBombardment(state, battle, enemy);
    enemy.attackCooldown = def.attackCooldown;
  }
  if (isSpotter && enemy.attackCooldown > def.attackCooldown - 0.9 && enemy.state === 'bombarding') {
    return;
  }

  if (foe) {
    enemy.state = 'fighting';
    face(enemy, foe);
    if (!isSpotter && enemy.attackCooldown <= 0) {
      enemy.attackCooldown = def.attackCooldown;
      hitDefender(state, battle, foe, enemy.attack);
      addProjectile(state, battle, enemy.range > 1.5 ? 'shell' : 'slash', enemy, foe);
    }
    // Spotters avoid melee and keep walking while calling in fire.
    if (!isSpotter) return;
  }

  if (enemy.archetype === 'sapper') {
    const target = sapperTarget(state, enemy);
    if (target) {
      enemy.state = 'fighting';
      face(enemy, target);
      if (enemy.attackCooldown <= 0) {
        enemy.attackCooldown = def.attackCooldown;
        damageWorks(state, battle, target, enemy.attack * (target.trap ? 1.25 : 2.2));
      }
      return;
    }
  }

  const waypoint = enemy.path[Math.min(enemy.pathIndex, enemy.path.length - 1)];
  const nextTile = getTile(state.dungeon, waypoint.x, waypoint.y);
  if (nextTile?.kind === 'barricade' && distance(enemy, waypoint) <= 1) {
    enemy.state = 'fighting';
    face(enemy, waypoint);
    if (enemy.attackCooldown <= 0) {
      enemy.attackCooldown = def.attackCooldown;
      damageWorks(state, battle, nextTile, enemy.attack);
    }
    return;
  }
  enemy.state = 'advancing';
  face(enemy, waypoint);
  if (stepToward(enemy, waypoint, speed * dt) && enemy.pathIndex < enemy.path.length - 1) {
    enemy.pathIndex += 1;
  }
}

function sapperTarget(state: GameState, enemy: BattleEnemy): DungeonTile | null {
  const at = cellOf(enemy);
  const here = getTile(state.dungeon, at.x, at.y);
  const nearby = [...(here ? [here] : []), ...neighbours(state.dungeon, at.x, at.y)].filter(
    (tile) => (tile.trap && tile.trap.durability > 0) || tile.kind === 'barricade',
  );
  return nearest(enemy, nearby, enemy.range);
}

function damageWorks(state: GameState, battle: BattleState, tile: DungeonTile, amount: number): void {
  addEffect(state, battle, 'hit', tile, 0.4, `-${Math.round(amount)}`);
  if (tile.trap) {
    wearTrap(battle, tile, amount);
    return;
  }
  if (tile.kind !== 'barricade') return;
  tile.barricadeHp = round1(Math.max(0, (tile.barricadeHp ?? 0) - amount));
  if (tile.barricadeHp <= 0) {
    tile.kind = 'floor';
    delete tile.barricadeHp;
    delete tile.barricadeMaxHp;
    log(battle, '防柵が突破された。', 'warning');
  }
}

function wearTrap(battle: BattleState, tile: DungeonTile, amount: number): void {
  if (!tile.trap || tile.trap.durability <= 0) return;
  tile.trap.durability = round1(Math.max(0, tile.trap.durability - amount));
  if (tile.trap.durability <= 0) {
    log(battle, `${TRAP_DEFS[tile.trap.type].name}が破損し、停止した。`, 'warning');
  }
}

function strikeCore(state: GameState, battle: BattleState, enemy: BattleEnemy): void {
  const damage = Math.min(state.coreHp, ENEMY_DEFS[enemy.archetype].coreDamage);
  damageCore(state, battle, damage);
  log(battle, `${enemy.name}が蒼脈核へ到達（-${damage}）、資源を削って離脱。`, 'warning');
  enemy.pathIndex = enemy.path.length - 1;
  retreat(battle, enemy);
}

function damageCore(state: GameState, battle: BattleState, amount: number): void {
  const damage = Math.min(state.coreHp, amount);
  state.coreHp -= damage;
  battle.stats.coreDamage += damage;
  syncCoreFacility(state);
  addEffect(state, battle, 'hit', state.dungeon.core, 0.7, `-${damage}`);
}

function hitDefender(state: GameState, battle: BattleState, defender: BattleDefender, attack: number): void {
  const damage = mitigated(attack, defender.defense);
  defender.hp = Math.max(0, defender.hp - damage);
  addEffect(state, battle, 'hit', defender, 0.45, `-${Math.round(damage)}`);
  if (defender.hp > 0 || defender.state === 'downed') return;
  defender.state = 'downed';
  dropCarried(battle, defender);
  releaseClaims(battle, defender);
  log(battle, `${defender.name}が戦闘不能になった。`, 'warning');
}

// ---------------------------------------------------------------- bombardment

function callBombardment(state: GameState, battle: BattleState, enemy: BattleEnemy): void {
  const candidates: GridPos[][] = [
    [state.dungeon.core],
    battle.defenders.filter((defender) => defender.state !== 'downed'),
    allTiles(state).filter((tile) => tile.trap && tile.trap.durability > 0),
  ].filter((group) => group.length > 0);
  const target = pick(state, pick(state, candidates));
  enemy.state = 'bombarding';
  addEffect(state, battle, 'bombard_warn', { x: target.x, y: target.y }, BOMBARD_WARN_SECONDS, '砲撃警報');
  // The shell arrives from off-map, reaching the target as the warning expires.
  addProjectile(state, battle, 'shell', { x: target.x - 3, y: -2 }, target);
  log(battle, '砲撃観測兵が座標を送信。遠距離砲撃が来る！', 'warning');
}

function resolveBombardment(state: GameState, battle: BattleState, at: GridPos): void {
  for (const tile of allTiles(state)) {
    if (tile.trap?.type !== 'aegis_node' || tile.trap.durability <= 0) continue;
    const def = TRAP_DEFS.aegis_node;
    if (distance(tile, at) > (def.interceptRadius ?? 0)) continue;
    const runtime = runtimeFor(battle, tile);
    if (runtime.cooldown > 0) continue;
    runtime.cooldown = def.cooldown;
    runtime.activeFlash = 0.6;
    tile.trap.triggersTotal += 1;
    battle.stats.bombardmentsBlocked += 1;
    battle.stats.trapsTriggered += 1;
    addEffect(state, battle, 'aegis_block', at, 0.9, '遮蔽');
    log(battle, '対砲撃遮蔽ノードが砲弾を遮った。', 'combat');
    wearTrap(battle, tile, trapWear(state, 'aegis_node'));
    return;
  }
  battle.stats.bombardmentsHit += 1;
  addEffect(state, battle, 'bombard_hit', at, 0.9, '着弾');
  log(battle, '砲弾が着弾した！', 'warning');
  if (distance(state.dungeon.core, at) <= BOMBARD_RADIUS) damageCore(state, battle, BOMBARD_CORE_DAMAGE);
  for (const defender of battle.defenders) {
    if (defender.state !== 'downed' && distance(defender, at) <= BOMBARD_RADIUS) {
      hitDefender(state, battle, defender, 34);
    }
  }
  for (const tile of allTiles(state)) {
    if (distance(tile, at) > BOMBARD_RADIUS) continue;
    if (tile.trap) wearTrap(battle, tile, 30);
    const facility = state.facilities.find((entry) => entry.id === tile.facilityId);
    if (facility && facility.type !== 'core') damageFacility(facility, 18);
  }
}

// ---------------------------------------------------------------- traps

function runtimeFor(battle: BattleState, tile: GridPos): { cooldown: number; activeFlash: number } {
  return (battle.trapRuntime[tileKey(tile.x, tile.y)] ??= { cooldown: 0, activeFlash: 0 });
}

function updateTraps(state: GameState, battle: BattleState, dt: number): void {
  for (const tile of allTiles(state)) {
    const trap = tile.trap;
    if (!trap) continue;
    const runtime = runtimeFor(battle, tile);
    runtime.cooldown = Math.max(0, runtime.cooldown - dt);
    runtime.activeFlash = Math.max(0, runtime.activeFlash - dt);
    if (trap.durability <= 0 || runtime.cooldown > 0 || trap.type === 'aegis_node') continue;
    const def = TRAP_DEFS[trap.type];
    const targets = battle.enemies.filter(isThreat);
    // Tar only re-applies when the slow is about to lapse, so it is not wasted.
    const eligible = trap.type === 'tar_pit' ? targets.filter((e) => e.slowTimer < 1) : targets;
    const primary = nearest(tile, eligible, def.range);
    if (!primary) continue;
    runtime.cooldown = def.cooldown;
    runtime.activeFlash = 0.35;
    trap.triggersTotal += 1;
    battle.stats.trapsTriggered += 1;
    const impact: GridPos = { x: primary.x, y: primary.y };
    const victims =
      def.aoeRadius > 0 ? targets.filter((enemy) => distance(enemy, impact) <= def.aoeRadius) : [primary];
    switch (trap.type) {
      case 'spike_trap':
        addEffect(state, battle, 'trap_spike', tile, 0.4);
        break;
      case 'tar_pit':
        addEffect(state, battle, 'trap_tar', tile, 0.8);
        break;
      case 'dart_turret':
        addProjectile(state, battle, 'dart', tile, impact);
        break;
      case 'flame_vent':
        addProjectile(state, battle, 'flame', tile, impact);
        addEffect(state, battle, 'trap_flame', impact, 0.7);
        break;
      case 'shock_coil':
        addProjectile(state, battle, 'shock', tile, impact);
        addEffect(state, battle, 'trap_shock', impact, 0.6);
        break;
    }
    for (const enemy of victims) {
      if (def.slowDuration) enemy.slowTimer = Math.max(enemy.slowTimer, def.slowDuration);
      if (def.burnDuration) enemy.burnTimer = Math.max(enemy.burnTimer, def.burnDuration);
      if (def.shockDuration) enemy.shockTimer = Math.max(enemy.shockTimer, def.shockDuration);
      if (def.armorShred) enemy.armor = Math.round(enemy.armor * (1 - def.armorShred) * 1000) / 1000;
      if (def.damage > 0) damageEnemy(state, battle, enemy, def.damage, null);
    }
    wearTrap(battle, tile, trapWear(state, trap.type));
  }
}

function damageEnemy(
  state: GameState,
  battle: BattleState,
  enemy: BattleEnemy,
  amount: number,
  attacker: BattleDefender | null,
): void {
  if (!isThreat(enemy)) return;
  const dealt = Math.max(1, amount * (1 - enemy.armor));
  enemy.hp -= dealt;
  addEffect(state, battle, 'hit', enemy, 0.45, `${Math.round(dealt)}`);
  if (enemy.hp <= 0) killEnemy(state, battle, enemy, attacker);
}

function killEnemy(
  state: GameState,
  battle: BattleState,
  enemy: BattleEnemy,
  killer: BattleDefender | null,
): void {
  enemy.hp = 0;
  enemy.state = 'dead';
  enemy.attackCooldown = DEAD_FADE_SECONDS;
  battle.stats.defeated += 1;
  state.lifetimeStats.defeatedEnemies += 1;
  log(battle, killer ? `${killer.name}が${enemy.name}を撃退。` : `罠が${enemy.name}を仕留めた。`, 'combat');
  const xp = ENEMY_DEFS[enemy.archetype].xpValue;
  for (const defender of battle.defenders) {
    if (defender.state === 'downed') continue;
    const member = findStaff(state, defender.staffId);
    if (member) grantXp(state, member, xp * (defender === killer ? 0.65 : 0.2));
  }
  const drop = createLootDrop(state, enemy);
  battle.lootDrops.push(drop);
  if (drop.itemInstance) battle.stats.itemsDropped += 1;
}

// ---------------------------------------------------------------- loot

const LOOT_TABLE: Record<EnemyArchetype, ReadonlyArray<readonly [string, number]>> = {
  scout: [['rusty_spear', 4], ['ancient_compass', 1.4], ['a_nation_insignia', 1], ['battlefield_remains', 3]],
  infantry: [['rusty_spear', 3], ['iron_blade', 2.4], ['tattered_mail', 3], ['a_nation_insignia', 0.8], ['battlefield_remains', 2]],
  sapper: [['tattered_mail', 2], ['iron_blade', 2], ['ancient_compass', 1.6], ['battlefield_remains', 3]],
  heavy_trooper: [['siege_cuirass', 3], ['iron_blade', 2.4], ['a_nation_carbine', 0.8], ['battlefield_remains', 2.5]],
  grenadier: [['a_nation_carbine', 2], ['tattered_mail', 2.4], ['ether_lens', 1], ['battlefield_remains', 2.5]],
  artillery_spotter: [['ether_lens', 3.5], ['a_nation_carbine', 1.5], ['ancient_compass', 1.5], ['battlefield_remains', 1.5]],
  vanguard_knight: [['artisan_blade', 2.5], ['siege_cuirass', 3], ['a_nation_insignia', 1], ['battlefield_remains', 1]],
};

function rollTemplate(state: GameState, archetype: EnemyArchetype): string {
  const table = LOOT_TABLE[archetype];
  let roll = random(state) * table.reduce((sum, [, weight]) => sum + weight, 0);
  for (const [templateId, weight] of table) {
    roll -= weight;
    if (roll <= 0) return templateId;
  }
  return table[0][0];
}

function rollRarity(state: GameState): ItemRarity {
  const roll = random(state);
  if (roll < 0.005) return 'masterwork';
  if (roll < 0.06) return 'rare';
  if (roll < 0.24) return 'uncommon';
  return 'common';
}

/** Battle-damaged salvage with a hidden potential. */
export function createLootItem(state: GameState, archetype: EnemyArchetype): ItemInstance {
  const rarity = rollRarity(state);
  const floor = { common: 18, uncommon: 32, rare: 48, masterwork: 70 }[rarity];
  return createItem(state, rollTemplate(state, archetype), {
    quality: randomInt(state, floor, floor + 36 > 100 ? 100 : floor + 36),
    condition: randomInt(state, 18, 56),
    potential: randomInt(state, 12, 95),
    appraised: false,
    rarity,
  });
}

function createLootDrop(state: GameState, enemy: BattleEnemy): BattleLootDrop {
  const def = ENEMY_DEFS[enemy.archetype];
  const item = chance(state, 0.5) ? createLootItem(state, enemy.archetype) : null;
  const materials: Partial<Record<MaterialType, number>> = {};
  if (chance(state, 0.4)) materials.ration_scraps = randomInt(state, 1, 2);
  if (chance(state, 0.4)) materials.iron_scrap = randomInt(state, 1, 2);
  if (def.era >= 2 && chance(state, 0.22)) materials.ether_shard = 1;
  if (def.era >= 2 && chance(state, 0.14)) materials.rare_alloy = 1;
  const drop: BattleLootDrop = {
    id: makeId(state, 'loot'),
    x: enemy.x,
    y: enemy.y,
    label: item ? item.name : '軍資金袋',
    category: item ? item.category : 'cash',
    cashAmount: randomInt(state, def.cashDropMin, def.cashDropMax),
    itemInstance: item,
    collected: false,
    collectorStaffId: null,
  };
  if (Object.keys(materials).length > 0) drop.materialGrant = materials;
  return drop;
}

/** Banks a drop. `collector` is null for the end-of-battle sweep. */
function collectDrop(
  state: GameState,
  battle: BattleState,
  drop: BattleLootDrop,
  collector: BattleDefender | null,
): void {
  drop.collected = true;
  drop.collectorStaffId = collector?.staffId ?? null;
  if (drop.cashAmount > 0) battle.stats.cashLooted += earn(state, 'lootCash', drop.cashAmount);
  const item = drop.itemInstance;
  if (item) {
    battle.stats.itemsCollected += 1;
    if (!collector) item.condition = Math.max(5, item.condition - SWEEP_CONDITION_LOSS);
    if (hasStorage(state)) {
      state.inventory.push({ ...item });
    } else {
      const salvage = salvageYield(state, item);
      const merged = { ...drop.materialGrant };
      for (const [key, amount] of Object.entries(salvage) as Array<[MaterialType, number]>) {
        merged[key] = (merged[key] ?? 0) + amount;
      }
      drop.materialGrant = merged;
      drop.itemInstance = null;
      log(battle, `倉庫が満杯のため「${item.name}」を資材へ解体した。`, 'warning');
    }
  }
  if (drop.materialGrant) grantMaterials(state, drop.materialGrant);
  if (collector) {
    const member = findStaff(state, collector.staffId);
    if (member) grantXp(state, member, 4);
    log(battle, `${collector.name}が「${drop.label}」を搬入（+${drop.cashAmount} G）。`, 'loot');
  }
}

function dropCarried(battle: BattleState, defender: BattleDefender): void {
  const drop = battle.lootDrops.find((entry) => entry.id === defender.carryingLootId);
  defender.carryingLootId = null;
  if (drop) drop.collectorStaffId = null;
}

function releaseClaims(battle: BattleState, defender: BattleDefender): void {
  for (const drop of battle.lootDrops) {
    if (!drop.collected && drop.collectorStaffId === defender.staffId) drop.collectorStaffId = null;
  }
}

/** Nearest hand-in point: beside a warehouse, or the core vault itself. */
function depotFor(state: GameState, from: GridPos): GridPos {
  const depots: GridPos[] = [state.dungeon.core];
  for (const warehouse of facilitiesOf(state, 'warehouse')) {
    depots.push(...neighbours(state.dungeon, warehouse.x, warehouse.y).filter(isWalkable));
  }
  let best = depots[0];
  let bestLength = Infinity;
  for (const depot of depots) {
    const length = findPath(state.dungeon, cellOf(from), depot, 1)?.length ?? Infinity;
    if (length < bestLength) {
      best = depot;
      bestLength = length;
    }
  }
  return { x: best.x, y: best.y };
}

// ---------------------------------------------------------------- defenders

function defenderSpeed(state: GameState, battle: BattleState, defender: BattleDefender): number {
  const member = findStaff(state, defender.staffId);
  const logistics = member?.stats.logistics ?? 0;
  let speed = defender.role === 'hauler' ? 2 + logistics * 0.012 : 1.7;
  if (defender.state === 'collecting' || defender.state === 'returning') {
    speed *= 1 + (1 - logisticsRepairMultiplier(state)) * 0.8;
    speed *= 1 + ((bestFacility(state, 'warehouse')?.level ?? 1) - 1) * 0.06;
  }
  return battle.stage === 'cleanup' ? speed * 1.7 : speed;
}

function updateDefender(
  state: GameState,
  battle: BattleState,
  defender: BattleDefender,
  dt: number,
): void {
  if (defender.state === 'downed') return;
  defender.attackCooldown -= dt;
  const threats = battle.enemies.filter(isThreat);
  const home: GridPos = { x: defender.homeX, y: defender.homeY };
  const fighter = defender.role === 'defender' || battle.defenders.length === 1;

  // Fighters intercept anything near their post; carriers only defend themselves.
  const adjacent = nearest(defender, threats, DEFENDER_REACH);
  const intruder = adjacent ?? (fighter ? nearest(home, threats, DEFENDER_LEASH) : null);
  if (intruder) {
    if (fighter || !defender.carryingLootId) {
      if (defender.carryingLootId) dropCarriedAt(battle, defender);
      releaseClaims(battle, defender);
      defender.state = 'fighting';
      if (distance(defender, intruder) > DEFENDER_REACH * 0.9) {
        walk(state, defender, intruder, defenderSpeed(state, battle, defender) * dt);
      } else if (defender.attackCooldown <= 0) {
        defender.attackCooldown = 1;
        addProjectile(state, battle, 'slash', defender, intruder);
        damageEnemy(state, battle, intruder, defender.attack, defender);
      }
      return;
    }
  }

  const travel = defenderSpeed(state, battle, defender) * dt;
  if (defender.carryingLootId) {
    const carried = battle.lootDrops.find((drop) => drop.id === defender.carryingLootId);
    if (!carried || carried.collected) {
      defender.carryingLootId = null;
      return;
    }
    defender.state = 'returning';
    const arrived = walk(state, defender, depotFor(state, defender), travel);
    carried.x = defender.x;
    carried.y = defender.y;
    if (arrived) {
      collectDrop(state, battle, carried, defender);
      defender.carryingLootId = null;
    }
    return;
  }

  const drop = claimDrop(state, battle, defender, threats, fighter);
  if (drop) {
    defender.state = 'collecting';
    drop.collectorStaffId = defender.staffId;
    walk(state, defender, drop, travel);
    if (distance(defender, drop) <= 0.35) {
      defender.carryingLootId = drop.id;
      defender.state = 'returning';
      addEffect(state, battle, 'loot_pickup', drop, 0.8, `+${drop.cashAmount} G`);
    }
    return;
  }
  const atHome = distance(defender, home) < 0.05;
  if (!atHome) walk(state, defender, home, travel);
  defender.state = atHome ? 'guarding' : 'returning';
}

function dropCarriedAt(battle: BattleState, defender: BattleDefender): void {
  const drop = battle.lootDrops.find((entry) => entry.id === defender.carryingLootId);
  if (drop) {
    drop.x = defender.x;
    drop.y = defender.y;
  }
  dropCarried(battle, defender);
}

function claimDrop(
  state: GameState,
  battle: BattleState,
  defender: BattleDefender,
  threats: readonly BattleEnemy[],
  fighter: boolean,
): BattleLootDrop | null {
  // Specialised carriers get first pick; fighters stay near their post mid-battle.
  const safeRadius = fighter ? 5 : 2.4;
  const home: GridPos = { x: defender.homeX, y: defender.homeY };
  const available = battle.lootDrops.filter((drop) => {
    if (drop.collected) return false;
    if (drop.collectorStaffId && drop.collectorStaffId !== defender.staffId) return false;
    if (battle.stage === 'active' && fighter && distance(home, drop) > 3.5) return false;
    return !threats.some((enemy) => distance(enemy, drop) < safeRadius);
  });
  const claimed = available.find((drop) => drop.collectorStaffId === defender.staffId);
  if (claimed) return claimed;
  releaseClaims(battle, defender);
  return nearest(defender, available, state.dungeon.width + state.dungeon.height);
}

// ---------------------------------------------------------------- aftermath

/** XP, morale and gear wear for everyone who stood on the line. */
export function applyBattleAftermath(state: GameState, battle: BattleState, coreLost: boolean): void {
  for (const defender of battle.defenders) {
    const member = findStaff(state, defender.staffId);
    if (!member) continue;
    grantXp(state, member, 8);
    const downed = defender.state === 'downed';
    member.morale = clamp(member.morale + (coreLost ? -12 : downed ? -6 : 3), 0, 100);
    if (downed) highlight(state, `${defender.name} が負傷（士気低下）`);
    for (const id of [member.equippedWeaponId, member.equippedArmorId]) {
      const item = id ? state.inventory.find((entry) => entry.id === id) : undefined;
      if (item) item.condition = Math.max(5, Math.round(item.condition - randomRange(state, 1.5, 4)));
    }
  }
}
