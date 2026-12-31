import type { ActiveZone } from '../shared/types';
import { angleDiff, clamp } from './math';
import { dropBall, gainControl, resetBallAir, touchBall } from './physics';
import { DT, attackDir, secToTicks } from './sim';
import type { Sim, UnitRt } from './sim';

export const DODGE_STAMINA = 26;
export const ATTACK_STAMINA = 11;
export const KNOCKDOWN_SEC = 0.8;

export interface HitSpec {
  damage: number;
  knockback: number;
  stunSec: number;
  angle: number;
  /** 0..1 chance to knock the ball loose (before control / matchup modifiers). */
  strip: number;
  slowSec?: number;
  heavy?: boolean;
  /** Zone effects ignore walls and dodges handled by the caller. */
  ranged?: boolean;
}

// ---------------------------------------------------------------- aegis wall helpers

/** Local coordinates of a point relative to a wall: `f` along its normal, `s` along its span. */
export function wallLocal(z: ActiveZone, x: number, y: number): { f: number; s: number } {
  const c = Math.cos(z.facing);
  const n = Math.sin(z.facing);
  const dx = x - z.x;
  const dy = y - z.y;
  return { f: dx * c + dy * n, s: -dx * n + dy * c };
}

function wallBetween(sim: Sim, atk: UnitRt, def: UnitRt): ActiveZone | null {
  for (const z of sim.state.activeZones) {
    if (z.kind !== 'aegis_wall' || z.team !== def.unit.team) continue;
    const a = wallLocal(z, atk.unit.x, atk.unit.y);
    const d = wallLocal(z, def.unit.x, def.unit.y);
    if (a.f * d.f >= 0) continue;
    const t = a.f / (a.f - d.f);
    if (Math.abs(a.s + (d.s - a.s) * t) <= (z.width ?? 150) / 2) return z;
  }
  return null;
}

// ---------------------------------------------------------------- damage

export function applyHit(sim: Sim, atk: UnitRt, def: UnitRt, hit: HitSpec): boolean {
  const u = def.unit;
  const a = atk.unit;
  if (!sim.isActive(u) || u.invulnTimer > 0) return false;
  const edge = 1 + 0.1 * sim.matchup(atk, def);
  let damage = hit.damage * edge * (0.96 + 0.04 * sim.form(atk));
  let knock = hit.knockback * edge;
  let strip = hit.strip;

  const wall = hit.ranged ? null : wallBetween(sim, atk, def);
  if (wall) {
    // The barrier soaks the blow and throws the attacker back.
    damage *= 0.25;
    knock *= 0.15;
    strip *= 0.15;
    const back = Math.atan2(a.y - wall.y, a.x - wall.x);
    a.vx = Math.cos(back) * 300;
    a.vy = Math.sin(back) * 300;
    sim.setAction(a, 'hitstun', 0.24);
    sim.vfx('heavy_hit', wall.x, wall.y, { team: u.team, characterId: 'terra', label: 'GUARD' });
  } else {
    for (const z of sim.state.activeZones) {
      if (z.kind === 'aegis_wall' && z.team === u.team && Math.hypot(z.x - u.x, z.y - u.y) < 105) {
        damage *= 0.6;
        break;
      }
    }
  }

  // Bodyguards absorb part of the pressure on the carrier they escort.
  if (sim.state.ball.carrierId === u.id) {
    const escort = sim.rts.some(
      (r) => r.unit.team === u.team && r.job === 'peel' && r.unit.aiIntent === 'PEEL_GUARD' &&
        sim.isActive(r.unit) && Math.hypot(r.unit.x - u.x, r.unit.y - u.y) < 105,
    );
    if (escort) {
      damage *= 0.75;
      strip *= 0.65;
    }
  }

  const dealt = Math.min(u.hp, damage);
  u.hp -= dealt;
  def.lastDamageTick = sim.state.tick;
  sim.stat(a.id).damageDealt += dealt;
  sim.teamStat(a.team).damageDealt += dealt;
  sim.shiftComposure(def, -0.03);
  sim.vfx(hit.heavy ? 'heavy_hit' : 'hit', u.x, u.y, {
    angle: hit.angle, team: a.team, characterId: a.characterId,
    intensity: clamp(damage / 26, 0.3, 1.4),
  });

  // Heavy bodies resist launch and flinch.
  const resist = 1.22 - def.spec.poise / 230;
  u.vx += Math.cos(hit.angle) * knock * resist;
  u.vy += Math.sin(hit.angle) * knock * resist;
  if (hit.slowSec) u.slowTimer = Math.max(u.slowTimer, hit.slowSec);

  if (sim.state.ball.carrierId === u.id) {
    const b = sim.state.ball;
    const hold = 0.18 * def.stats.ballControl + 0.14 * (def.profile.effectiveMechanics / 115);
    const p = clamp((strip - hold) * edge, 0.05, 0.96);
    if (u.hp <= 0 || sim.rng.chance(p)) {
      const atkClean = 0.2 + 0.4 * (atk.profile.effectiveMechanics / 115);
      if (!wall && !hit.ranged && sim.rng.chance(atkClean)) {
        dropBall(sim, 0, 0, atk);
        gainControl(sim, atk);
      } else {
        const ang = hit.angle + sim.rng.range(-1.2, 1.2);
        const v = sim.rng.range(170, 300);
        dropBall(sim, u.vx * 0.3 + Math.cos(ang) * v, u.vy * 0.3 + Math.sin(ang) * v, atk);
      }
      b.isPowerShot = false;
    }
  }

  if (u.hp <= 0) {
    knockDown(sim, atk, def);
    return true;
  }
  const windingUp = u.actionState === 'attack_windup' || u.actionState === 'attack_active';
  const armored = windingUp && def.spec.poise * 3.4 > knock;
  const guarded = sim.state.tick < def.stunGuardUntil;
  const stun = hit.stunSec * (1.25 - def.spec.poise / 200) * (guarded ? 0.4 : 1);
  if (!armored && stun > 0.04 && u.actionState !== 'skill') {
    sim.setAction(u, 'hitstun', Math.max(stun, u.actionState === 'hitstun' ? u.actionTimer : 0));
    def.stunGuardUntil = sim.state.tick + secToTicks(stun + 0.55);
    def.pendingDodge = null;
  }
  return true;
}

function knockDown(sim: Sim, atk: UnitRt, def: UnitRt): void {
  const u = def.unit;
  const a = atk.unit;
  u.hp = 0;
  sim.setAction(u, 'knocked_down', KNOCKDOWN_SEC);
  u.respawnTimer = KNOCKDOWN_SEC + sim.state.rules.respawnSec;
  u.slowTimer = 0;
  u.buffTimer = 0;
  u.aiIntent = 'RECOVER';
  u.intentTargetUnitId = null;
  def.pendingDodge = null;
  sim.stat(a.id).knockdownsDealt++;
  sim.teamStat(a.team).knockdownsDealt++;
  sim.stat(u.id).timesKnockedDown++;
  sim.shiftComposure(def, -0.22);
  sim.shiftComposure(atk, 0.16);
  sim.jobsDirty = true;
  sim.vfx('knockdown', u.x, u.y, {
    team: a.team, characterId: u.characterId, intensity: 1.2, label: 'K.O.',
  });
  sim.event('knockdown', `K.O.！${a.playerHandle}が${u.playerHandle}を粉砕！${sim.shortName(a.team)}が数的優位！`, {
    team: a.team, actorUnitId: a.id, targetUnitId: u.id,
  });
}

// ---------------------------------------------------------------- melee

export function canAttack(sim: Sim, rt: UnitRt): boolean {
  const u = rt.unit;
  return sim.canAct(u) && u.attackCooldown <= 0 && u.stamina >= ATTACK_STAMINA;
}

/** Start an attack; nearby victims get a reaction roll to schedule a dodge. */
export function startAttack(sim: Sim, rt: UnitRt, aim: number, ambush = false): boolean {
  if (!ambush && !canAttack(sim, rt)) return false;
  const u = rt.unit;
  const err = (1 - rt.profile.effectiveMechanics / 118) * 0.32;
  rt.attackAngle = aim + sim.rng.gauss() * err;
  rt.attackHits.clear();
  rt.attackHitBall = false;
  rt.ambush = ambush;
  rt.lastAttackTick = sim.state.tick;
  u.facing = rt.attackAngle;
  const windup = ambush ? 0.1 : rt.spec.attackWindupSec;
  sim.setAction(u, 'attack_windup', windup);
  if (!ambush) u.stamina -= ATTACK_STAMINA;
  u.attackCooldown =
    windup + rt.spec.attackActiveSec + rt.spec.attackRecoverySec + rt.spec.attackCooldownSec;

  for (const def of sim.enemiesOf(u.team)) {
    const d = Math.hypot(def.unit.x - u.x, def.unit.y - u.y);
    if (d > rt.spec.attackRange + def.unit.radius + 26) continue;
    const off = Math.abs(angleDiff(rt.attackAngle, Math.atan2(def.unit.y - u.y, def.unit.x - u.x)));
    if (off > (rt.spec.attackArcDeg * Math.PI) / 360 + 0.25) continue;
    // Human reaction: slow pilots simply see fast jabs too late.
    const react = def.profile.effectiveReaction * sim.form(def);
    const delay = Math.max(0.05, 0.235 - react * 0.0014 + sim.rng.gauss() * 0.025) + (ambush ? 0.06 : 0);
    if (delay > windup + 0.03) continue;
    if (sim.rng.chance(clamp(0.07 + 0.17 * (react / 115) + 0.24 * def.stats.evasion, 0, 0.65))) {
      def.pendingDodge = { atTick: sim.state.tick + secToTicks(delay), attackerId: u.id };
    }
  }
  return true;
}

function inAttackReach(rt: UnitRt, x: number, y: number, radius: number, slack = 0): boolean {
  const u = rt.unit;
  const dx = x - u.x;
  const dy = y - u.y;
  const d = Math.hypot(dx, dy);
  if (d > rt.spec.attackRange + radius * 0.7 + slack) return false;
  if (d < u.radius + 6) return true;
  return Math.abs(angleDiff(rt.attackAngle, Math.atan2(dy, dx))) <= (rt.spec.attackArcDeg * Math.PI) / 360;
}

/** Resolve hits for an attack in its active frames. */
export function resolveAttack(sim: Sim, rt: UnitRt): void {
  const u = rt.unit;
  if (u.actionState !== 'attack_active') return;
  for (const def of sim.enemiesOf(u.team)) {
    const d = def.unit;
    if (rt.attackHits.has(d.id) || !inAttackReach(rt, d.x, d.y, d.radius)) continue;
    rt.attackHits.add(d.id);
    if (d.invulnTimer > 0) {
      if (d.actionState === 'dodge') perfectDodge(sim, def, rt);
      continue;
    }
    const clean = sim.rng.chance(
      clamp(0.52 + 0.45 * (rt.profile.effectiveMechanics / 115) * sim.form(rt), 0.3, 0.98),
    );
    const mult = clean ? 1 : 0.5;
    applyHit(sim, rt, def, {
      damage: rt.stats.damage * mult * (rt.ambush ? 1.05 * rt.stats.skillPower : 1),
      knockback: rt.stats.knockback * mult,
      stunSec: 0.14 + rt.spec.knockbackBase / 1500,
      angle: Math.atan2(d.y - u.y, d.x - u.x),
      strip: rt.ambush ? 0.66 + 0.24 * rt.stats.skillPower : clean ? 0.78 : 0.42,
      slowSec: rt.ambush ? 1.3 * rt.stats.skillPower : 0,
      heavy: rt.spec.knockbackBase >= 300 || rt.ambush,
    });
  }

  // Bat loose balls (including enemy shots) with the strike.
  const b = sim.state.ball;
  if (!rt.attackHitBall && b.carrierId === null && !sim.isBallAloft() && inAttackReach(rt, b.x, b.y, b.radius)) {
    const speed = Math.hypot(b.vx, b.vy);
    const ownKick = sim.flight.team === u.team && sim.flight.kind !== 'loose';
    if (!ownKick) {
      rt.attackHitBall = true;
      const timing = 0.3 + 0.5 * (rt.profile.effectiveReaction / 115) - speed / 2600;
      if (speed > 420 && !sim.rng.chance(timing)) return;
      if (sim.flight.kind === 'shot' && sim.flight.onTarget) {
        sim.stat(u.id).saves++;
        sim.teamStat(u.team).saves++;
        sim.vfx('save', b.x, b.y, { team: u.team, characterId: u.characterId, label: 'SAVE!' });
        sim.event('save', `${u.playerHandle}が拳でシュートを叩き落とした！`, {
          team: u.team, actorUnitId: u.id,
        });
      }
      // Strikes send the ball where the fighter looks, but never deliberately at their own goal.
      const fwd = attackDir(u.team);
      const c = Math.cos(rt.attackAngle);
      const dir = Math.atan2(Math.sin(rt.attackAngle), Math.abs(c) * fwd + fwd * 0.3);
      const v = 230 + rt.spec.attackPower * 2.4;
      resetBallAir(sim);
      b.vx = Math.cos(dir) * v;
      b.vy = Math.sin(dir) * v;
      b.isPowerShot = false;
      b.powerShotTeam = null;
      b.assistCandidateUnitId = null;
      touchBall(sim, rt);
      rt.kickLockUntil = sim.state.tick + secToTicks(0.16);
      sim.setFlight({ kind: 'loose', kickerId: null, team: null, targetId: null, onTarget: false });
      sim.vfx('kick', b.x, b.y, { angle: dir, team: u.team, intensity: 0.8 });
    }
  }
}

// ---------------------------------------------------------------- dodge

/** Is an enemy strike or power shot about to connect with this unit right now? */
export function imminentThreat(sim: Sim, rt: UnitRt): UnitRt | null {
  const u = rt.unit;
  for (const e of sim.enemiesOf(u.team)) {
    const a = e.unit;
    const soon = a.actionState === 'attack_active' || (a.actionState === 'attack_windup' && a.actionTimer <= 0.06);
    if (soon && inAttackReach(e, u.x, u.y, u.radius, 6)) return e;
  }
  const b = sim.state.ball;
  const f = sim.flight;
  if (b.carrierId === null && f.kind === 'shot' && f.team !== u.team && f.kickerId) {
    const v = Math.hypot(b.vx, b.vy);
    const dx = u.x - b.x;
    const dy = u.y - b.y;
    const along = (dx * b.vx + dy * b.vy) / Math.max(v, 1);
    const off = Math.abs(dx * b.vy - dy * b.vx) / Math.max(v, 1);
    if (v > 420 && along > 0 && along < v * 0.16 && off < u.radius + 14) {
      return sim.byId.get(f.kickerId) ?? null;
    }
  }
  return null;
}

export function startDodge(sim: Sim, rt: UnitRt, dx: number, dy: number): boolean {
  const u = rt.unit;
  if (!sim.canAct(u) && u.actionState !== 'attack_recovery') return false;
  if (u.dodgeCooldown > 0 || u.stamina < DODGE_STAMINA) return false;
  const threat = imminentThreat(sim, rt);
  const d = Math.hypot(dx, dy) || 1;
  rt.dodgeDx = dx / d;
  rt.dodgeDy = dy / d;
  rt.dodgePerfect = false;
  u.stamina -= DODGE_STAMINA;
  u.facing = Math.atan2(rt.dodgeDy, rt.dodgeDx);
  sim.setAction(u, 'dodge', 0.24);
  u.invulnTimer = Math.max(u.invulnTimer, 0.12 + 0.12 * rt.stats.evasion);
  u.dodgeCooldown = 1.5 - 0.55 * rt.stats.evasion;
  if (threat) perfectDodge(sim, rt, threat);
  return true;
}

function perfectDodge(sim: Sim, rt: UnitRt, attacker: UnitRt): void {
  const u = rt.unit;
  if (rt.dodgePerfect) return; // once per dodge
  rt.dodgePerfect = true;
  u.stamina = Math.min(u.maxStamina, u.stamina + DODGE_STAMINA * 0.85);
  sim.shiftComposure(rt, 0.15);
  sim.stat(u.id).perfectDodges++;
  sim.teamStat(u.team).perfectDodges++;
  sim.vfx('perfect_dodge', u.x, u.y, {
    team: u.team, characterId: u.characterId, intensity: 1, label: 'PERFECT!',
  });
  sim.event('perfect_dodge', `${u.playerHandle}、ジャスト回避！${attacker.unit.playerHandle}の一撃を紙一重でかわす！`, {
    team: u.team, actorUnitId: u.id, targetUnitId: attacker.unit.id,
  });
}

/** Fire dodges whose reaction delay has elapsed. */
export function processPendingDodge(sim: Sim, rt: UnitRt): void {
  const p = rt.pendingDodge;
  if (!p || sim.state.tick < p.atTick) return;
  rt.pendingDodge = null;
  const atk = sim.byId.get(p.attackerId);
  if (!atk || (atk.unit.actionState !== 'attack_windup' && atk.unit.actionState !== 'attack_active')) return;
  const u = rt.unit;
  const away = Math.atan2(u.y - atk.unit.y, u.x - atk.unit.x);
  // Slip sideways past the attacker, on the side that helps the team.
  const fwd = attackDir(u.team);
  const l = away + 1.05;
  const r = away - 1.05;
  const mid = sim.cy - u.y;
  const score = (a: number): number =>
    Math.cos(a) * fwd * (sim.state.ball.carrierId === u.id ? 1 : 0.3) + Math.sin(a) * Math.sign(mid) * 0.35;
  const pick = score(l) > score(r) ? l : r;
  startDodge(sim, rt, Math.cos(pick), Math.sin(pick));
}

// ---------------------------------------------------------------- timers

export function tickTimers(sim: Sim, rt: UnitRt): void {
  const u = rt.unit;
  const rules = sim.state.rules;
  u.attackCooldown = Math.max(0, u.attackCooldown - DT);
  u.dodgeCooldown = Math.max(0, u.dodgeCooldown - DT);
  u.skillCooldown = Math.max(0, u.skillCooldown - DT);
  u.invulnTimer = Math.max(0, u.invulnTimer - DT);
  u.slowTimer = Math.max(0, u.slowTimer - DT);
  u.buffTimer = Math.max(0, u.buffTimer - DT);
  // Composure drifts back to neutral; strong minds recover from tilt faster.
  const mental = rt.profile.effectiveMental / 115;
  const rate = (u.composure < 0 ? 0.02 + 0.07 * mental : 0.05 - 0.025 * mental) * DT;
  u.composure = Math.abs(u.composure) <= rate ? 0 : u.composure - Math.sign(u.composure) * rate;

  if (u.respawnTimer > 0) {
    u.respawnTimer = Math.max(0, u.respawnTimer - DT);
    if (u.actionState === 'knocked_down') {
      u.actionTimer = Math.max(0, u.actionTimer - DT);
      if (u.actionTimer === 0) {
        sim.setAction(u, 'respawning', u.respawnTimer);
        const n = rules.teamSize;
        u.x = sim.ownGoalX(u.team) + attackDir(u.team) * 70;
        u.y = sim.cy + (u.slotIndex - (n - 1) / 2) * Math.min(110, (rules.fieldHeight - 160) / n);
        u.vx = 0;
        u.vy = 0;
      }
    } else {
      u.actionTimer = u.respawnTimer;
    }
    if (u.respawnTimer === 0) respawn(sim, rt);
    return;
  }

  if (sim.state.tick - rt.lastDamageTick > secToTicks(3.5)) {
    u.hp = Math.min(u.maxHp, u.hp + u.maxHp * 0.03 * DT);
  }
  const busy = u.actionState === 'dodge' || u.actionState.startsWith('attack');
  if (!busy) u.stamina = Math.min(u.maxStamina, u.stamina + 13 * rules.staminaRegenScale * DT);

  if (u.actionTimer <= 0) return;
  u.actionTimer = Math.max(0, u.actionTimer - DT);
  if (u.actionTimer > 1e-9) return;
  u.actionTimer = 0;
  if (u.actionState === 'attack_windup') {
    sim.setAction(u, 'attack_active', rt.spec.attackActiveSec);
    // Short lunge into the strike.
    u.vx += Math.cos(rt.attackAngle) * 90;
    u.vy += Math.sin(rt.attackAngle) * 90;
  } else if (u.actionState === 'attack_active') {
    sim.setAction(u, 'attack_recovery', rt.spec.attackRecoverySec);
  } else {
    sim.setAction(u, 'idle');
  }
}

export function respawn(sim: Sim, rt: UnitRt): void {
  const u = rt.unit;
  u.hp = u.maxHp;
  u.stamina = u.maxStamina;
  u.respawnTimer = 0;
  u.invulnTimer = 1;
  u.facing = attackDir(u.team) > 0 ? 0 : Math.PI;
  sim.setAction(u, 'idle');
  rt.nextDecisionTick = sim.state.tick;
  rt.lastDamageTick = -9999;
  sim.jobsDirty = true;
}
