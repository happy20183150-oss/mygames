import type { ActiveZone } from '../shared/types';
import { clamp } from './math';
import { applyHit, startAttack, wallLocal } from './combat';
import {
  clampUnit, creditSave, dropBall, gainControl, inGoalMouth, kickShot, predictGoalLineY, releaseBall,
  resetBallAir, touchBall,
} from './physics';
import { DT, secToTicks } from './sim';
import type { Sim, UnitRt } from './sim';

const LINES: Record<string, string> = {
  sonic_trail: 'ソニックダッシュ！音速で切り裂く！',
  meteor_shockwave: 'メテオインパクト！大地が砕ける！',
  aegis_wall: 'イージスウォール展開！鉄壁の守り！',
  gravity_vortex: 'グラビティパルス！戦場が歪む！',
  shadow_blink: 'シャドウブリンク！背後を取った！',
  thunder_cage: 'サンダーケージ！雷の檻が閉じる！',
};

export function canCastSkill(sim: Sim, rt: UnitRt): boolean {
  return sim.canAct(rt.unit) && rt.unit.skillCooldown <= 0;
}

/**
 * Cast the unit's signature skill toward `aim` (a world position).
 * Returns false when the skill has no legal target or is not available.
 */
export function castSkill(sim: Sim, rt: UnitRt, aim: { x: number; y: number }, targetId?: string): boolean {
  if (!canCastSkill(sim, rt)) return false;
  const u = rt.unit;
  const { fieldWidth: W, fieldHeight: H } = sim.state.rules;
  const angle = Math.atan2(aim.y - u.y, aim.x - u.x);
  const power = rt.stats.skillPower;
  const kind = rt.spec.skill.id;
  const base = { kind, team: u.team, ownerUnitId: u.id } as const;
  let labelAt = { x: u.x, y: u.y };

  if (kind === 'sonic_trail') {
    const len = 150 + 75 * power;
    const m = u.radius + 34;
    const tx = clamp(u.x + Math.cos(angle) * len, m, W - m);
    const ty = clamp(u.y + Math.sin(angle) * len, u.radius, H - u.radius);
    const dur = 0.2;
    rt.skillDx = (tx - u.x) / dur;
    rt.skillDy = (ty - u.y) / dur;
    rt.skillStole = false;
    u.facing = Math.atan2(ty - u.y, tx - u.x);
    u.invulnTimer = Math.max(u.invulnTimer, dur + 0.05);
    sim.setAction(u, 'skill', dur);
    sim.addZone({
      ...base, x: u.x, y: u.y, facing: u.facing, radius: 30, targetX: tx, targetY: ty,
      remainingSec: 0.5, durationSec: 0.5,
    }, power);
  } else if (kind === 'meteor_shockwave') {
    u.facing = angle;
    rt.skillDx = Math.cos(angle) * 330;
    rt.skillDy = Math.sin(angle) * 330;
    rt.skillFired = false;
    sim.setAction(u, 'skill', 0.36);
  } else if (kind === 'aegis_wall') {
    u.facing = angle;
    const width = 165 * rt.stats.skillRadius;
    const dur = 2.4 * rt.stats.skillDuration;
    sim.addZone({
      ...base, x: u.x + Math.cos(angle) * 46, y: u.y + Math.sin(angle) * 46, facing: angle,
      radius: width / 2, width, height: 20, remainingSec: dur, durationSec: dur,
    }, power);
  } else if (kind === 'gravity_vortex') {
    const reach = Math.min(Math.hypot(aim.x - u.x, aim.y - u.y), 230);
    const x = clamp(u.x + Math.cos(angle) * reach, 0, W);
    const y = clamp(u.y + Math.sin(angle) * reach, 0, H);
    const dur = 1.6 * rt.stats.skillDuration;
    sim.addZone({
      ...base, x, y, facing: angle, radius: 150 * rt.stats.skillRadius,
      remainingSec: dur, durationSec: dur,
    }, power);
    labelAt = { x, y };
  } else if (kind === 'thunder_cage') {
    const reach = Math.min(Math.hypot(aim.x - u.x, aim.y - u.y), 120);
    const x = clamp(u.x + Math.cos(angle) * reach, 0, W);
    const y = clamp(u.y + Math.sin(angle) * reach, 0, H);
    const dur = 2.5 * rt.stats.skillDuration;
    sim.addZone({
      ...base, x, y, facing: angle, radius: 128 * rt.stats.skillRadius,
      remainingSec: dur, durationSec: dur,
    }, power);
    labelAt = { x, y };
  } else {
    const target = shadowTarget(sim, rt, targetId);
    if (!target) return false;
    const t = target.unit;
    const gap = u.radius + t.radius + 6;
    const fromX = u.x;
    const fromY = u.y;
    u.x = t.x - Math.cos(t.facing) * gap;
    u.y = t.y - Math.sin(t.facing) * gap;
    u.vx = 0;
    u.vy = 0;
    clampUnit(sim, rt);
    const strike = Math.atan2(t.y - u.y, t.x - u.x);
    u.facing = strike;
    u.invulnTimer = Math.max(u.invulnTimer, 0.12);
    sim.addZone({
      ...base, x: fromX, y: fromY, facing: strike, radius: 44, targetX: u.x, targetY: u.y,
      remainingSec: 0.55, durationSec: 0.55,
    }, power);
    startAttack(sim, rt, strike, true);
  }

  u.skillMaxCooldown = rt.stats.skillCooldownSec;
  u.skillCooldown = u.skillMaxCooldown;
  sim.stat(u.id).skillsUsed++;
  sim.teamStat(u.team).skillsUsed++;
  sim.vfx('skill_cast', labelAt.x, labelAt.y, {
    angle, team: u.team, characterId: u.characterId, intensity: power, label: rt.spec.skill.name,
  });
  sim.event('skill_cast', `${u.playerHandle}の${LINES[kind]}`, {
    team: u.team, actorUnitId: u.id, targetUnitId: targetId,
  });
  return true;
}

export const shadowRange = (rt: UnitRt): number => 330 * rt.stats.skillRadius;

function shadowTarget(sim: Sim, rt: UnitRt, preferredId?: string): UnitRt | null {
  const range = shadowRange(rt);
  const ok = (o: UnitRt | null | undefined): o is UnitRt =>
    !!o && o.unit.team !== rt.unit.team && sim.isActive(o.unit) &&
    Math.hypot(o.unit.x - rt.unit.x, o.unit.y - rt.unit.y) <= range;
  const preferred = preferredId ? sim.byId.get(preferredId) : null;
  if (ok(preferred)) return preferred;
  const carrier = sim.carrier();
  if (ok(carrier)) return carrier;
  let best: UnitRt | null = null;
  for (const e of sim.enemiesOf(rt.unit.team)) {
    if (ok(e) && (!best || e.unit.hp < best.unit.hp)) best = e;
  }
  return best;
}

/** Per-tick behaviour of units currently in the `skill` action state. */
export function updateCasting(sim: Sim, rt: UnitRt): void {
  const u = rt.unit;
  if (u.actionState !== 'skill') return;
  const b = sim.state.ball;

  if (u.characterId === 'kaze') {
    if (b.carrierId === u.id || rt.skillStole) return;
    const d = Math.hypot(b.x - u.x, b.y - u.y);
    if (d > u.radius + 34) return;
    const holder = sim.carrier();
    if (!holder) {
      if (sim.isBallAloft()) return;
      const speed = Math.hypot(b.vx, b.vy);
      if (speed > 620 && !sim.rng.chance(0.4 * rt.stats.skillPower)) {
        rt.skillStole = true;
        return;
      }
      creditSave(sim, rt);
      gainControl(sim, rt);
    } else if (holder.unit.team !== u.team && holder.unit.invulnTimer <= 0) {
      rt.skillStole = true; // one attempt per dash
      const hold = 0.3 * holder.stats.ballControl;
      const edge = 0.08 * sim.matchup(rt, holder);
      if (sim.rng.chance(clamp(0.35 + 0.45 * rt.stats.skillPower - hold + edge, 0.1, 0.92))) {
        dropBall(sim, 0, 0, rt);
        gainControl(sim, rt);
      }
    }
    return;
  }

  if (u.characterId === 'garo' && !rt.skillFired && u.actionDuration - u.actionTimer >= 0.15) {
    rt.skillFired = true;
    const dir = Math.atan2(rt.skillDy, rt.skillDx);
    rt.skillDx = 0;
    rt.skillDy = 0;
    const power = rt.stats.skillPower;
    const radius = 128 * rt.stats.skillRadius;
    const cx = u.x + Math.cos(dir) * 42;
    const cy = u.y + Math.sin(dir) * 42;
    sim.addZone({
      kind: 'meteor_shockwave', team: u.team, ownerUnitId: u.id, x: cx, y: cy, facing: dir,
      radius, remainingSec: 0.45, durationSec: 0.45,
    }, power);
    for (const e of sim.enemiesOf(u.team)) {
      const d = Math.hypot(e.unit.x - cx, e.unit.y - cy);
      if (d > radius + e.unit.radius * 0.5) continue;
      applyHit(sim, rt, e, {
        damage: rt.stats.damage * 1.05 * power,
        knockback: rt.stats.knockback * 1.35 * (0.6 + 0.4 * power),
        stunSec: 0.5 * power,
        angle: Math.atan2(e.unit.y - cy, e.unit.x - cx),
        strip: 0.95,
        heavy: true,
      });
    }
    const holder = sim.carrier();
    const near = Math.hypot(b.x - cx, b.y - cy) <= radius;
    if (near && !sim.isBallAloft() && (!holder || holder === rt)) {
      // Fire at whichever half of the goal the nearest defender leaves open.
      const gx = sim.goalX(u.team);
      let side = u.y < sim.cy ? 1 : -1;
      let closest = Infinity;
      for (const e of sim.enemiesOf(u.team)) {
        const d = Math.hypot(e.unit.x - gx, e.unit.y - sim.cy);
        if (d < closest) {
          closest = d;
          side = e.unit.y < sim.cy ? 1 : -1;
        }
      }
      kickShot(sim, rt, sim.cy + side * sim.state.rules.goalWidth * 0.3, true);
    }
  }
}

// ---------------------------------------------------------------- persistent zones

function updateWall(sim: Sim, z: ActiveZone, owner: UnitRt): void {
  const half = (z.width ?? 150) / 2;
  const nx = Math.cos(z.facing);
  const ny = Math.sin(z.facing);
  // Enemy bodies cannot cross the barrier.
  for (const e of sim.enemiesOf(z.team)) {
    const u = e.unit;
    const p = wallLocal(z, u.x, u.y);
    const gap = u.radius + 8;
    if (Math.abs(p.s) > half || Math.abs(p.f) >= gap) continue;
    const side = p.f >= 0 ? 1 : -1;
    u.x += nx * side * (gap - Math.abs(p.f));
    u.y += ny * side * (gap - Math.abs(p.f));
    const vn = (u.vx * nx + u.vy * ny) * side;
    if (vn < 0) {
      u.vx -= nx * side * vn * 1.6;
      u.vy -= ny * side * vn * 1.6;
    }
    clampUnit(sim, e);
  }

  const b = sim.state.ball;
  if (b.carrierId !== null || sim.isBallAloft() || b.lastTouchTeam === z.team) return;
  const speed = Math.hypot(b.vx, b.vy);
  if (speed < 30) return;
  // Swept test: did the ball cross the plate during the last tick?
  const now = wallLocal(z, b.x, b.y);
  const prev = wallLocal(z, b.x - b.vx * DT, b.y - b.vy * DT);
  const thick = b.radius + 8;
  const crossed = now.f * prev.f <= 0 || Math.abs(now.f) < thick;
  if (!crossed || Math.abs(now.s) > half + b.radius) return;
  const side = prev.f >= 0 ? 1 : -1;
  const vn = (b.vx * nx + b.vy * ny) * side;
  if (vn >= 0) return;
  const y = predictGoalLineY(sim, z.team === 'A' ? 'B' : 'A');
  if (y !== null && inGoalMouth(sim, y)) creditSave(sim, owner);
  resetBallAir(sim);
  const bounce = 1 + 0.75 * sim.zoneRt.get(z.id)!.power;
  b.vx -= nx * side * vn * bounce;
  b.vy -= ny * side * vn * bounce;
  b.x += nx * side * (thick - now.f * side);
  b.y += ny * side * (thick - now.f * side);
  b.isPowerShot = false;
  b.powerShotTeam = null;
  b.assistCandidateUnitId = null;
  touchBall(sim, owner);
  sim.setFlight({ kind: 'loose', kickerId: null, team: null, targetId: null, onTarget: false });
  sim.vfx('wall_bounce', b.x, b.y, {
    team: z.team, characterId: 'terra', angle: z.facing, intensity: 1, label: 'REFLECT',
  });
}

function updateVortex(sim: Sim, z: ActiveZone, power: number): void {
  for (const e of sim.enemiesOf(z.team)) {
    const u = e.unit;
    const dx = z.x - u.x;
    const dy = z.y - u.y;
    const d = Math.hypot(dx, dy);
    if (d > z.radius || d < 8 || u.invulnTimer > 0) continue;
    const pull = 105 * power * (1.2 - e.spec.poise / 220) * DT;
    u.x += (dx / d) * pull;
    u.y += (dy / d) * pull;
    u.slowTimer = Math.max(u.slowTimer, 0.08);
    clampUnit(sim, e);
  }
  const b = sim.state.ball;
  // Lobs are never bent, not even at take-off: the marked landing spot is a promise.
  if (b.isLob) return;
  if (b.carrierId !== null || Math.hypot(b.x - z.x, b.y - z.y) > z.radius) return;
  const f = sim.flight;
  const speed = Math.hypot(b.vx, b.vy);
  let tx: number;
  let ty: number;
  if (f.team === z.team && f.kind !== 'loose') {
    // Allied kicks are accelerated and bent toward their destination.
    if (speed < 1150) {
      const k = 1 + 0.75 * power * DT;
      b.vx *= k;
      b.vy *= k;
    }
    const target = f.targetId ? sim.byId.get(f.targetId) : null;
    tx = target ? target.unit.x : sim.goalX(z.team);
    ty = target ? target.unit.y : clamp(b.y, sim.cy - sim.state.rules.goalWidth * 0.32, sim.cy + sim.state.rules.goalWidth * 0.32);
  } else {
    // Loose (or enemy) balls drift to the closest ally.
    let best = Infinity;
    tx = z.x;
    ty = z.y;
    for (const r of sim.rts) {
      if (r.unit.team !== z.team || !sim.isActive(r.unit)) continue;
      const d = Math.hypot(r.unit.x - b.x, r.unit.y - b.y);
      if (d < best) {
        best = d;
        tx = r.unit.x;
        ty = r.unit.y;
      }
    }
  }
  const d = Math.hypot(tx - b.x, ty - b.y) || 1;
  const curve = (f.team === z.team ? 420 : 640) * power * DT;
  b.vx += ((tx - b.x) / d) * curve;
  b.vy += ((ty - b.y) / d) * curve;
}

function updateCage(sim: Sim, z: ActiveZone, owner: UnitRt): void {
  const rt = sim.zoneRt.get(z.id)!;
  for (const o of sim.rts) {
    const u = o.unit;
    if (!sim.isActive(u) || Math.hypot(u.x - z.x, u.y - z.y) > z.radius) continue;
    if (u.team === z.team) {
      u.buffTimer = Math.max(u.buffTimer, 0.3);
      continue;
    }
    u.slowTimer = Math.max(u.slowTimer, 0.25);
    const last = rt.hitTicks.get(u.id) ?? -9999;
    const dashing = u.actionState === 'dodge' || u.actionState === 'skill';
    const wait = dashing ? 0.35 : 0.7;
    if (sim.state.tick - last < secToTicks(wait)) continue;
    rt.hitTicks.set(u.id, sim.state.tick);
    if (dashing) {
      // Dashing through the bars is punished: the current cuts through i-frames.
      u.invulnTimer = 0;
      sim.setAction(u, 'idle');
      u.vx *= 0.2;
      u.vy *= 0.2;
    }
    applyHit(sim, owner, o, {
      damage: (dashing ? 9 : 5) * rt.power,
      knockback: 25,
      stunSec: (dashing ? 0.55 : 0.1) * rt.power,
      angle: Math.atan2(u.y - z.y, u.x - z.x),
      strip: dashing ? 0.7 : 0.28,
      ranged: true,
    });
  }
}

export function updateZones(sim: Sim): void {
  const zones = sim.state.activeZones;
  for (const z of zones) {
    const owner = sim.byId.get(z.ownerUnitId)!;
    if (z.kind === 'aegis_wall') updateWall(sim, z, owner);
    else if (z.kind === 'gravity_vortex') updateVortex(sim, z, sim.zoneRt.get(z.id)!.power);
    else if (z.kind === 'thunder_cage') updateCage(sim, z, owner);
    z.remainingSec -= DT;
  }
  for (let i = zones.length - 1; i >= 0; i--) {
    if (zones[i].remainingSec <= 0) {
      sim.zoneRt.delete(zones[i].id);
      zones.splice(i, 1);
    }
  }
}

/** Interrupts drop the ball where it stands (used on resets). */
export function clearZones(sim: Sim): void {
  sim.state.activeZones.length = 0;
  sim.zoneRt.clear();
  resetBallAir(sim);
  if (sim.state.ball.carrierId) releaseBall(sim);
}
