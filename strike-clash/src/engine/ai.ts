import type { AiIntentType, TeamSide } from '../shared/types';
import { angleDiff, clamp, dist, lerp, smoothstep } from './math';
import { canAttack, startAttack, wallLocal } from './combat';
import {
  ballPosAt, ballTravelTime, crossSkill, flyPassTarget, kickFlyPass, kickPass, kickShot, maxSpeed, nearestEnemy,
  passSpeed, pickupReach, shotSigma, shotSpeed, volleySkill,
} from './physics';
import { canCastSkill, castSkill, shadowRange } from './skills';
import { AERIAL_CONTEST_RADIUS, BALL_RADIUS, VOLLEY_RANGE, VOLLEY_SPEED, attackDir, otherTeam, secToTicks } from './sim';
import type { Job, Sim, TeamPhase, UnitRt } from './sim';

interface Pt { x: number; y: number }

// ================================================================ shared evaluation

/**
 * How open is a kick from `from` to `to`? For each defender, compare how far they can move before
 * the ball passes with how far they are from its path. 0 = certainly cut out, 1 = clear.
 * `firstTime`: struck straight out of the air, so the keeper is not set and reads it like anyone else.
 */
export function laneOpenness(
  sim: Sim, team: TeamSide, from: Pt, to: Pt, speed: number, firstTime = false,
): number {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = dx / len;
  const ny = dy / len;
  let open = 1;
  for (const e of sim.enemiesOf(team)) {
    const u = e.unit;
    const rx = u.x - from.x;
    const ry = u.y - from.y;
    const along = clamp(rx * nx + ry * ny, 0, len);
    const off = Math.hypot(rx - nx * along, ry - ny * along);
    const t = Math.min(ballTravelTime(along, speed), 1.4);
    // Keepers dive further and read kicks earlier than outfielders.
    const keeper = !firstTime && e.job === 'guard' && sim.canAct(u);
    const reach = u.radius + BALL_RADIUS + (keeper ? 20 : 0) +
      Math.max(0, t - (keeper ? 0.14 : 0.22)) * e.stats.moveSpeed * (keeper ? 0.95 : 0.62);
    open = Math.min(open, smoothstep(-34, 42, off - reach));
    if (open <= 0) return 0;
  }
  return open;
}

/** Does an enemy barrier stand across the ground line from `from` to `to`? */
function wallBlocks(sim: Sim, team: TeamSide, from: Pt, to: Pt): boolean {
  return sim.state.activeZones.some((z) => {
    if (z.kind !== 'aegis_wall' || z.team === team) return false;
    const a = wallLocal(z, from.x, from.y);
    const b = wallLocal(z, to.x, to.y);
    if (a.f * b.f >= 0) return false;
    const s = a.s + ((b.s - a.s) * a.f) / (a.f - b.f);
    return Math.abs(s) <= (z.width ?? 150) / 2 + BALL_RADIUS;
  });
}

/** Where the current lob comes down, or null when nothing is in the air. */
function dropZone(sim: Sim): Pt | null {
  const b = sim.state.ball;
  return b.isLob && b.landingX !== null && b.landingY !== null ? { x: b.landingX, y: b.landingY } : null;
}

export function inVolleyRange(sim: Sim, team: TeamSide, p: Pt): boolean {
  return dist(p, { x: sim.goalX(team), y: sim.cy }) <= VOLLEY_RANGE;
}

/** Seconds by which a unit misses the touchdown of the current lob (0 = gets there in time). */
function dropDelay(sim: Sim, rt: UnitRt, zone: Pt): number {
  const run = Math.max(0, dist(rt.unit, zone) - AERIAL_CONTEST_RADIUS * 0.8);
  return Math.max(0, run / Math.max(maxSpeed(sim, rt), 60) - (sim.state.ball.timeToLandSec + 0.08));
}

export interface ShotPlan { ev: number; aimY: number }

/** Expected value of shooting from a position, over several aim points inside the posts. */
export function planShot(
  sim: Sim, rt: UnitRt, from: Pt, power: boolean, samples = 5, firstTime = false,
): ShotPlan {
  const { goalWidth } = sim.state.rules;
  const gx = sim.goalX(rt.unit.team);
  const speed = shotSpeed(sim, rt, power) * (firstTime ? VOLLEY_SPEED : 1);
  const sigma = shotSigma(sim, rt);
  let best: ShotPlan = { ev: 0, aimY: sim.cy };
  for (let i = 0; i < samples; i++) {
    const off = (i / (samples - 1) - 0.5) * goalWidth * 0.78;
    const aim = { x: gx, y: sim.cy + off };
    const d = dist(from, aim);
    const lane = laneOpenness(sim, rt.unit.team, from, aim, speed, firstTime);
    if (lane <= 0) continue;
    // Keep a margin to the post: angular error grows with distance and shallow angles.
    const cosA = Math.abs(gx - from.x) / Math.max(d, 1);
    const spread = (sigma * d) / Math.max(cosA, 0.15);
    const margin = goalWidth / 2 - Math.abs(off) - 6;
    const accuracy = clamp(0.5 + 0.5 * (margin / (spread + 1)), 0, 1);
    const range = clamp(1.2 - d / 520, 0, 1);
    const ev = lane * accuracy * range * (0.45 + 0.55 * cosA);
    if (ev > best.ev) best = { ev, aimY: aim.y };
  }
  return best;
}

function eta(sim: Sim, rt: UnitRt, p: Pt): number {
  return dist(rt.unit, p) / Math.max(maxSpeed(sim, rt), 60);
}

/** Earliest point where the unit can meet a loose ball. */
export function interceptPoint(sim: Sim, rt: UnitRt): { p: Pt; t: number } {
  const zone = dropZone(sim);
  if (zone) return { p: zone, t: Math.max(sim.state.ball.timeToLandSec, eta(sim, rt, zone)) };
  const reach = pickupReach(sim, rt);
  for (let t = 0; t <= 1.8; t += 0.12) {
    const p = ballPosAt(sim, t);
    if (dist(rt.unit, p) - reach <= maxSpeed(sim, rt) * t * 0.95) return { p, t };
  }
  const p = ballPosAt(sim, 1.8);
  return { p, t: Math.max(1.8, eta(sim, rt, p)) };
}

/** Positioning error: players with poor tactical sense drift off the ideal spot. */
function positional(sim: Sim, rt: UnitRt, p: Pt): Pt {
  const tick = sim.state.tick;
  if (tick >= rt.posNoiseUntil) {
    const amp = (1 - rt.profile.effectiveTactics / 120) * 130;
    rt.posNoiseX = sim.rng.gauss() * amp;
    rt.posNoiseY = sim.rng.gauss() * amp;
    rt.posNoiseUntil = tick + secToTicks(1.1);
  }
  const { fieldWidth: W, fieldHeight: H } = sim.state.rules;
  return {
    x: clamp(p.x + rt.posNoiseX, 34, W - 34),
    y: clamp(p.y + rt.posNoiseY, 34, H - 34),
  };
}

function setIntent(rt: UnitRt, intent: AiIntentType, p: Pt, targetId: string | null = null): void {
  const u = rt.unit;
  u.aiIntent = intent;
  u.intentTargetX = p.x;
  u.intentTargetY = p.y;
  u.intentTargetUnitId = targetId;
}

// ================================================================ team coordinator

export function teamPhase(sim: Sim, team: TeamSide): TeamPhase {
  const c = sim.carrier();
  if (c) return c.unit.team === team ? 'attack_possession' : 'defend_possession';
  // Nobody owns a ball in the air: both sides go and fight for the drop.
  if (sim.state.ball.isLob) return 'contested_loose';
  const f = sim.flight;
  if (sim.isFlightLive() && f.team) return f.team === team ? 'attack_possession' : 'defend_possession';
  return 'contested_loose';
}

function pickGuard(sim: Sim, team: TeamSide, pool: UnitRt[], phase: TeamPhase): UnitRt | null {
  if (pool.length === 0) return null;
  const W = sim.state.rules.fieldWidth;
  const own = { x: sim.ownGoalX(team), y: sim.cy };
  const ballDepth = Math.abs(sim.state.ball.x - own.x) / W;
  // Small line-ups cannot afford a permanent keeper.
  if (pool.length === 1 && phase === 'contested_loose' && ballDepth > 0.45) return null;
  if (pool.length === 1 && sim.alliesOf(pool[0]).length === 0) {
    return ballDepth < 0.3 ? null : pool[0];
  }
  const ace = sim.aceId(team);
  let best: UnitRt | null = null;
  let bestScore = -Infinity;
  for (const rt of pool) {
    const role = rt.unit.role === 'auto' ? rt.spec.roleHint : rt.unit.role;
    let s = 1.4 * (1 - dist(rt.unit, own) / W);
    if (role === 'sweeper') s += 2.2;
    if (role === 'striker') s -= 0.6;
    if (rt.unit.id === ace) s -= 0.8;
    if (rt.job === 'guard') s += 0.45;
    s += rt.spec.durability / 260;
    if (s > bestScore) {
      bestScore = s;
      best = rt;
    }
  }
  return best;
}

/** Assign contextual jobs so every line-up size keeps shape: ball, support and cover. */
export function coordinateTeam(sim: Sim, team: TeamSide): void {
  const squad = sim.rts.filter((r) => r.unit.team === team && sim.isActive(r.unit));
  if (squad.length === 0) return;
  const tac = sim.tactics(team);
  const phase = teamPhase(sim, team);
  const carrier = sim.carrier();
  const W = sim.state.rules.fieldWidth;
  const ball = sim.state.ball;
  const assign = (rt: UnitRt, job: Job, target: string | null = null): void => {
    if (rt.job !== job) {
      rt.nextDecisionTick = Math.min(
        rt.nextDecisionTick, sim.state.tick + Math.ceil(rt.profile.reactionIntervalTicks * 0.6),
      );
    }
    rt.job = job;
    rt.jobTargetId = target;
  };
  let pool = squad.slice();
  const take = (rt: UnitRt): void => {
    pool = pool.filter((r) => r !== rt);
  };

  const zone = dropZone(sim);
  if (zone) {
    coordinateAerial(sim, team, pool, zone, assign);
    return;
  }

  if (phase === 'attack_possession') {
    const holder = carrier ?? (sim.flight.targetId ? sim.byId.get(sim.flight.targetId) ?? null : null);
    if (holder && pool.includes(holder)) {
      assign(holder, carrier ? 'carrier' : 'chase');
      take(holder);
    }
    // Duos support the build-up, then leave one player home once the carrier commits forward.
    const committed = holder ? Math.abs(holder.unit.x - sim.goalX(team)) < W * 0.52 : false;
    if (squad.length >= 3 || (squad.length === 2 && committed)) {
      const g = pickGuard(sim, team, pool, phase);
      if (g) {
        assign(g, 'guard');
        take(g);
      }
    }
    // Bodyguards: only worth it while somebody is actually hunting the carrier.
    const protectee = carrier ?? holder;
    if (protectee && pool.length > 0) {
      const threat = nearestEnemy(sim, team, protectee.unit.x, protectee.unit.y);
      const aceBonus = protectee.unit.id === sim.aceId(team) ? 22 : 0;
      const need = tac.peelPriority + aceBonus;
      // With a single spare teammate, keep the passing option alive unless guarding is the plan.
      const range = pool.length === 1 && need < 85 ? 35 + need * 0.55 : 90 + need * 1.5;
      const count = need >= 58 && threat && threat.d < range ? Math.max(1, Math.floor((pool.length * need) / 115)) : 0;
      pool.sort((a, b) => dist(a.unit, protectee.unit) - dist(b.unit, protectee.unit));
      for (const rt of pool.slice(0, count)) {
        if (rt.unit.id === sim.aceId(team)) continue;
        assign(rt, 'peel', protectee.unit.id);
        take(rt);
      }
    }
    for (const rt of pool) assign(rt, 'run');
    return;
  }

  const guard = pickGuard(sim, team, pool, phase);
  if (guard) {
    assign(guard, 'guard');
    take(guard);
  }

  if (phase === 'contested_loose') {
    const all = guard ? [...pool, guard] : pool;
    const ranked = all
      .map((rt) => ({ rt, t: interceptPoint(sim, rt).t }))
      .sort((a, b) => a.t - b.t);
    const first = ranked[0];
    // The keeper only leaves the line when clearly first to the ball.
    if (first && first.rt === guard) {
      const second = ranked[1];
      const danger = Math.abs(ball.x - sim.ownGoalX(team)) < W * 0.3;
      if (!second || first.t + 0.12 < second.t || danger) assign(first.rt, 'chase');
    }
    const runners = ranked.filter((r) => r.rt !== guard);
    const chasers = tac.pressHeight > 66 && runners.length > 1 ? 2 : 1;
    runners.forEach(({ rt }, i) => {
      if (i < chasers) assign(rt, 'chase');
      else if (tac.combatAggression > 62) assign(rt, 'brawl', brawlTarget(sim, rt)?.unit.id ?? null);
      else assign(rt, 'hold');
    });
    return;
  }

  // defend_possession
  const holder = carrier ?? (sim.flight.targetId ? sim.byId.get(sim.flight.targetId) ?? null : null);
  const depth = Math.abs((holder?.unit.x ?? ball.x) - sim.ownGoalX(team)) / W;
  const line = 0.34 + tac.pressHeight * 0.0072;
  pool.sort((a, b) => eta(sim, a, holder?.unit ?? ball) - eta(sim, b, holder?.unit ?? ball));
  const pressers = depth > line ? 0 : tac.pressHeight >= 68 && pool.length > 1 ? 2 : 1;
  pool.forEach((rt, i) => {
    if (holder && i < pressers) {
      assign(rt, 'press', holder.unit.id);
      return;
    }
    const found = tac.combatAggression >= 42 ? brawlTarget(sim, rt) : null;
    // Measured teams only leave their lane to finish off a weakened opponent.
    const victim = found && (tac.combatAggression >= 62 || found.unit.hp < found.unit.maxHp * 0.45) ? found : null;
    if (victim) assign(rt, 'brawl', victim.unit.id);
    else assign(rt, 'intercept');
  });
}

/** A lob is up: one contender for the circle, a helper against a healthier rival, the rest keep shape. */
function coordinateAerial(
  sim: Sim, team: TeamSide, squad: UnitRt[], zone: Pt, assign: (rt: UnitRt, job: Job, target?: string | null) => void,
): void {
  const f = sim.flight;
  const best = (list: UnitRt[], bonus: (rt: UnitRt) => number): UnitRt | null => {
    let top: UnitRt | null = null;
    let topScore = -Infinity;
    for (const rt of list) {
      // Health wins the circle, but only for somebody who is standing in it on time.
      const s = rt.unit.hp / 130 - dropDelay(sim, rt, zone) * 4 - dist(rt.unit, zone) / 900 + bonus(rt);
      if (s > topScore) {
        topScore = s;
        top = rt;
      }
    }
    return top;
  };

  // The keeper stays home unless the ball drops on the doorstep or is meant for them.
  const doorstep = dist(zone, { x: sim.ownGoalX(team), y: sim.cy }) < 210;
  const guard = squad.length > 1
    ? pickGuard(sim, team, squad.filter((r) => r.unit.id !== f.targetId), 'contested_loose')
    : null;
  const contender = best(
    doorstep ? squad : squad.filter((r) => r !== guard),
    (rt) => (rt.job === 'aerial' ? 0.15 : 0) + (rt.unit.id === f.targetId ? 0.12 : 0) -
      (rt.unit.actionState === 'hitstun' ? 0.25 : 0),
  );
  if (contender) assign(contender, 'aerial');
  if (guard && guard !== contender) assign(guard, 'guard');

  const rest = squad.filter((r) => r !== contender && r !== guard);
  const rival = best(sim.enemiesOf(team).filter((e) => dropDelay(sim, e, zone) <= 0), () => 0);
  if (contender && rival && rival.unit.hp >= contender.unit.hp) {
    // Outmatched on health: a team-mate goes after the rival before the ball comes down.
    const helper = rest
      .filter((r) => eta(sim, r, rival.unit) < sim.state.ball.timeToLandSec + 0.15)
      .sort((p, q) => dist(p.unit, rival.unit) - dist(q.unit, rival.unit))[0];
    if (helper) {
      assign(helper, 'brawl', rival.unit.id);
      rest.splice(rest.indexOf(helper), 1);
    }
  }
  for (const rt of rest) assign(rt, f.team === team ? 'run' : 'intercept');
}

function brawlTarget(sim: Sim, rt: UnitRt): UnitRt | null {
  const agg = sim.tactics(rt.unit.team).combatAggression;
  const range = 120 + agg * 4;
  let best: UnitRt | null = null;
  let bestScore = -Infinity;
  for (const e of sim.enemiesOf(rt.unit.team)) {
    const d = dist(rt.unit, e.unit);
    if (d > range) continue;
    let s = 1 - d / range + (1 - e.unit.hp / e.unit.maxHp) * 1.1 + 0.2 * sim.matchup(rt, e);
    if (e.unit.id === sim.aceId(e.unit.team)) s += 0.3;
    if (e.unit.id === rt.jobTargetId) s += 0.2;
    if (s > bestScore) {
      bestScore = s;
      best = e;
    }
  }
  return best;
}

// ================================================================ individual decisions

export function decide(sim: Sim, rt: UnitRt): void {
  think(sim, rt);
  // Extrapolated targets may overshoot the touchline; nobody plans to run through a wall.
  const { fieldWidth: W, fieldHeight: H } = sim.state.rules;
  rt.unit.intentTargetX = clamp(rt.unit.intentTargetX, 0, W);
  rt.unit.intentTargetY = clamp(rt.unit.intentTargetY, 0, H);
}

function think(sim: Sim, rt: UnitRt): void {
  const u = rt.unit;
  if (!sim.isActive(u)) return;
  rt.speedFactor = 1;
  rt.arrive = true;
  rt.faceBall = false;

  if (u.actionState === 'hitstun') {
    setIntent(rt, 'RECOVER', { x: u.x, y: u.y });
    return;
  }
  const acting = sim.canAct(u);
  if (sim.state.ball.carrierId === u.id) {
    decideCarrier(sim, rt, acting);
    return;
  }
  if (acting) {
    if (considerSkill(sim, rt)) return;
    if (considerAttack(sim, rt)) return;
  }
  moveOffBall(sim, rt);
}

/** Judgement noise: weak decision makers misread option values. */
function misjudge(sim: Sim, rt: UnitRt): number {
  return sim.rng.gauss() * (1 - rt.profile.effectiveDecision / 122) * 0.6;
}

// ---------------------------------------------------------------- carrier

function decideCarrier(sim: Sim, rt: UnitRt, acting: boolean): void {
  const u = rt.unit;
  const team = u.team;
  const fwd = attackDir(team);
  const tac = sim.tactics(team);
  const { fieldWidth: W } = sim.state.rules;
  const goal = { x: sim.goalX(team), y: sim.cy };
  const near = nearestEnemy(sim, team, u.x, u.y);
  const pressure = near ? clamp(1 - (near.d - 45) / 130, 0, 1) : 0;
  const heldSec = (sim.state.tick - rt.carryStartTick) / 60;
  const pass = clamp(tac.passTendency / 100, 0, 1);
  const ace = sim.aceId(team);
  const stale = clamp((heldSec - 3) / 5, 0, 0.6);
  const settled = heldSec > 0.16;

  if (acting && settled) {
    const goalDist = dist(u, goal);
    // --- shoot
    const canPower = sim.state.tick >= rt.powerShotReadyTick && u.stamina > 50 && pressure < 0.6;
    const shot = planShot(sim, rt, sim.state.ball, false);
    const clutchPush = sim.isClutchMoment(team) ? 0.05 : 0;
    const otPush = sim.state.isOvertime ? clamp(sim.state.clockSec / 90, 0, 0.35) : 0;
    let uShoot = shot.ev > 0.4
      ? shot.ev * 1.2 + clutchPush + otPush + stale * 0.5 + pressure * 0.06 + misjudge(sim, rt)
      : 0;
    if (ace) uShoot *= ace === u.id ? 1.12 : 0.84;
    if (goalDist < 150) uShoot += 0.22;

    // --- pass
    let bestMate: UnitRt | null = null;
    let uPass = 0;
    for (const m of sim.alliesOf(rt)) {
      const v = passValue(sim, rt, m, pass, pressure, stale);
      if (v > uPass) {
        uPass = v;
        bestMate = m;
      }
    }
    if (bestMate) uPass += misjudge(sim, rt);
    let flyMate: UnitRt | null = null;
    let uFly = 0;
    for (const m of sim.alliesOf(rt)) {
      const v = flyPassValue(sim, rt, m, pass, pressure, stale);
      if (v > uFly) {
        uFly = v;
        flyMate = m;
      }
    }
    if (flyMate) uFly += misjudge(sim, rt);
    const uGive = Math.max(uPass, uFly);

    // --- keep dribbling
    const uDribble =
      0.5 + 0.14 * rt.stats.ballControl + 0.16 * (1 - pressure) - 0.18 * pressure - stale +
      (ace === u.id ? 0.1 : 0) - 0.06 * pass + (goalDist < 480 ? 0.04 : 0);

    if (considerSkill(sim, rt)) return;

    if (uShoot > uDribble && uShoot >= uGive * (goalDist < 300 ? 0.75 : 1)) {
      const power = canPower && sim.rng.chance(0.25 + 0.45 * (rt.profile.effectiveMechanics / 115));
      const plan = power ? planShot(sim, rt, sim.state.ball, true) : shot;
      if (power) {
        u.stamina -= 34;
        rt.powerShotReadyTick = sim.state.tick + secToTicks(14);
      }
      setIntent(rt, 'SHOOT', { x: goal.x, y: plan.aimY });
      kickShot(sim, rt, plan.ev > 0 ? plan.aimY : shot.aimY, power);
      return;
    }
    if (flyMate && uFly > uDribble && uFly > uPass) {
      setIntent(rt, 'FLY_PASS', { x: flyMate.unit.x, y: flyMate.unit.y }, flyMate.unit.id);
      kickFlyPass(sim, rt, flyMate);
      return;
    }
    if (bestMate && uPass > uDribble) {
      setIntent(rt, 'PASS', { x: bestMate.unit.x, y: bestMate.unit.y }, bestMate.unit.id);
      kickPass(sim, rt, bestMate);
      return;
    }
    // Fight through a blocker while carrying.
    if (near && near.d < rt.spec.attackRange + near.rt.unit.radius * 0.6 && canAttack(sim, rt)) {
      const facing = Math.abs(angleDiff(u.facing, Math.atan2(near.rt.unit.y - u.y, near.rt.unit.x - u.x)));
      if (facing < 1.2 && sim.rng.chance(0.05 + (tac.combatAggression / 100) * 0.42)) {
        setIntent(rt, 'BRAWL_KO', near.rt.unit, near.rt.unit.id);
        startAttack(sim, rt, Math.atan2(near.rt.unit.y - u.y, near.rt.unit.x - u.x));
        return;
      }
    }
  }

  // --- weave toward the best scoring lane
  rt.arrive = false;
  let best: Pt = goal;
  let bestScore = -Infinity;
  const H = sim.state.rules.fieldHeight;
  const goalAng = Math.atan2(goal.y - u.y, goal.x - u.x);
  for (let i = -5; i <= 5; i++) {
    const a = goalAng + i * 0.33;
    const p = { x: u.x + Math.cos(a) * 120, y: u.y + Math.sin(a) * 120 };
    if (p.x < 30 || p.x > W - 30 || p.y < 34 || p.y > H - 34) {
      if (Math.abs(p.x - goal.x) > 90 || Math.abs(p.y - sim.cy) > sim.state.rules.goalWidth / 2) continue;
    }
    let s = 0.62 * Math.cos(i * 0.33);
    s += 0.22 * Math.cos(angleDiff(u.facing, a)); // momentum
    for (const e of sim.enemiesOf(team)) {
      const ex = e.unit.x + e.unit.vx * 0.2;
      const ey = e.unit.y + e.unit.vy * 0.2;
      const mid = { x: lerp(u.x, p.x, 0.6), y: lerp(u.y, p.y, 0.6) };
      const d = Math.min(Math.hypot(ex - p.x, ey - p.y), Math.hypot(ex - mid.x, ey - mid.y));
      s -= 0.85 * clamp(1 - d / 125, 0, 1);
    }
    for (const m of sim.alliesOf(rt)) s -= 0.12 * clamp(1 - dist(m.unit, p) / 90, 0, 1);
    s += misjudge(sim, rt) * 0.35;
    if (s > bestScore) {
      bestScore = s;
      best = p;
    }
  }
  setIntent(rt, 'DRIBBLE', { x: best.x + fwd * 2, y: best.y });
}

function passValue(
  sim: Sim, rt: UnitRt, m: UnitRt, pass: number, pressure: number, stale: number,
): number {
  const u = rt.unit;
  const team = u.team;
  const fwd = attackDir(team);
  const { fieldWidth: W } = sim.state.rules;
  const from = sim.state.ball;
  const d = dist(from, m.unit);
  if (d < 85 || d > 700 || m.unit.actionState === 'hitstun') return 0;
  const speed = passSpeed(sim, d);
  const t = Math.min(ballTravelTime(d, speed), 1);
  const to = { x: m.unit.x + m.unit.vx * t * 0.8, y: m.unit.y + m.unit.vy * t * 0.8 };
  const lane = laneOpenness(sim, team, from, to, speed);
  if (lane < 0.35 || wallBlocks(sim, team, from, to)) return 0;
  const marker = nearestEnemy(sim, team, to.x, to.y);
  const space = marker ? clamp((marker.d - 30) / 150, 0, 1) : 1;
  const forward = clamp((fwd * (to.x - u.x)) / (W * 0.4), -0.7, 1);
  const chance = planShot(sim, m, to, false, 3).ev;
  let v = 0.18 + 0.24 * space + 0.3 * forward + 0.72 * chance + 0.26 * pressure + stale * 0.5;
  // Teamwork players spot the man; lone wolves see it late.
  v += (rt.profile.effectiveTeamwork / 115 - 0.65) * 0.4;
  const trait = rt.player.trait;
  if (trait === 'lone_wolf') v -= 0.05;
  if (trait === 'captain') v += 0.03;
  const ace = sim.aceId(team);
  if (ace === m.unit.id) v += 0.12 + 0.2 * (sim.tactics(team).peelPriority / 100);
  else if (ace === u.id) v -= 0.14;
  // Avoid sterile ping-pong unless the tactic demands circulation.
  if (rt.receivedFromId === m.unit.id && sim.state.tick - rt.receivedPassTick < 60) v -= 0.22 * (1.15 - pass);
  // Recycling through the last defender is a pressure valve, not a plan.
  if (m.job === 'guard') v -= 0.24 * (1 - 0.7 * pressure);
  // A free runner beyond the defence is what circulation is for.
  if (forward > 0.15 && space > 0.45) v += 0.16 * pass;
  // Never play a risky ball across our own goal mouth.
  if (Math.abs(to.x - sim.ownGoalX(team)) < W * 0.18) v -= 0.25 * (1.2 - lane);
  return v * lane * (0.6 + 0.52 * pass);
}

/**
 * Value of lofting the ball to a team-mate. Ground cover does not matter in the air; what counts is
 * who else can be under the ball when it drops, and whether they are healthier than the receiver.
 */
function flyPassValue(
  sim: Sim, rt: UnitRt, m: UnitRt, pass: number, pressure: number, stale: number,
): number {
  const u = rt.unit;
  const team = u.team;
  const fwd = attackDir(team);
  const { fieldWidth: W, fieldHeight: H } = sim.state.rules;
  const from = sim.state.ball;
  const d = dist(from, m.unit);
  if (d < 170 || d > 820 || m.unit.actionState === 'hitstun') return 0;
  const to = flyPassTarget(sim, rt, m);

  // Nearest opponent who can be inside the circle at touchdown, and how comfortably.
  let rival: UnitRt | null = null;
  let threat = 0;
  for (const e of sim.enemiesOf(team)) {
    const reach = maxSpeed(sim, e) * (to.t + 0.08) + AERIAL_CONTEST_RADIUS;
    const near = 1 - dist(e.unit, to) / reach;
    if (near > threat) {
      threat = near;
      rival = e;
    }
  }
  const contest = smoothstep(0, 0.6, threat);
  const read = rt.profile.effectiveDecision / 115;
  const edge = rival ? clamp((m.unit.hp - rival.unit.hp) / 55, -1, 1) * read : 0;

  const ground = wallBlocks(sim, team, from, m.unit) ? 0 : laneOpenness(sim, team, from, m.unit, passSpeed(sim, d));
  const forward = clamp((fwd * (to.x - u.x)) / (W * 0.4), -0.7, 1);
  const flank = clamp(Math.abs(to.y - u.y) / (H * 0.55), 0, 1);
  let v = -0.14 + 0.3 * forward + 0.12 * flank + 0.24 * (1 - ground) + 0.26 * pressure + stale * 0.5 +
    0.24 * (1 - contest) + 0.3 * contest * edge;
  v += (rt.profile.effectiveTeamwork / 115 - 0.65) * 0.4;
  if (rt.player.trait === 'lone_wolf') v -= 0.05;
  if (rt.player.trait === 'captain') v += 0.03;
  const ace = sim.aceId(team);
  if (ace === m.unit.id) v += 0.12 + 0.2 * (sim.tactics(team).peelPriority / 100);
  else if (ace === u.id) v -= 0.14;
  if (rt.receivedFromId === m.unit.id && sim.state.tick - rt.receivedPassTick < 60) v -= 0.22 * (1.15 - pass);
  if (m.job === 'guard') v -= 0.3 * (1 - 0.6 * pressure);
  // A lost header in front of our own goal is a gift.
  if (Math.abs(to.x - sim.ownGoalX(team)) < W * 0.2) v -= 0.3 * contest * (1 - edge);
  // Playmakers look for a crisp finisher who can meet the cross first time.
  const potential = clamp(crossSkill(rt) * volleySkill(sim, m), 0, 1);
  const volleyOn = potential >= 0.6 && inVolleyRange(sim, team, to);
  if (volleyOn) v += 0.24 * potential * (1 - contest);
  if (v <= 0.2) return 0;
  // A finisher left alone in front of goal is worth crossing for, unless the team hardly passes at all.
  const appetite = volleyOn ? smoothstep(0.15, 0.5, pass) : 0;
  v += (0.6 + appetite) * planShot(sim, m, to, false, 3, volleyOn).ev;
  // An open ground lane is quicker and safer, so the lob has to earn its hang time.
  return v * (1 - 0.3 * contest * (1 - edge)) * (1 - 0.2 * ground) * (0.46 + 0.62 * pass);
}

// ---------------------------------------------------------------- melee choice

function considerAttack(sim: Sim, rt: UnitRt): boolean {
  if (!canAttack(sim, rt)) return false;
  const u = rt.unit;
  const tac = sim.tactics(u.team);
  const agg = tac.combatAggression / 100;
  const b = sim.state.ball;

  // Swat a loose ball only when defending in front of goal.
  if (b.carrierId === null && rt.job === 'guard') {
    const v = Math.hypot(b.vx, b.vy);
    const f = sim.flight;
    if (f.kind === 'shot' && f.team !== u.team && v > 300) {
      const lead = ballPosAt(sim, rt.spec.attackWindupSec + 0.03);
      if (dist(u, lead) < rt.spec.attackRange && sim.rng.chance(0.3 * (rt.profile.effectiveReaction / 115))) {
        setIntent(rt, 'GOAL_GUARD', lead);
        startAttack(sim, rt, Math.atan2(lead.y - u.y, lead.x - u.x));
        return true;
      }
    }
  }

  const zone = dropZone(sim);
  let target: UnitRt | null = null;
  let best = 0;
  for (const e of sim.enemiesOf(u.team)) {
    const lead = rt.spec.attackWindupSec * 0.8;
    const ex = e.unit.x + e.unit.vx * lead;
    const ey = e.unit.y + e.unit.vy * lead;
    const d = Math.hypot(ex - u.x, ey - u.y);
    if (d > rt.spec.attackRange + e.unit.radius * 0.6) continue;
    if (e.unit.invulnTimer > 0.15) continue;
    const isCarrier = b.carrierId === e.unit.id;
    let p: number;
    if (isCarrier) p = 0.55 + 0.18 * agg;
    else if (rt.job === 'brawl' && rt.jobTargetId === e.unit.id) p = 0.12 + 0.6 * agg;
    else if (rt.job === 'peel') p = 0.25 + 0.4 * (tac.peelPriority / 100);
    else p = 0.05 + agg * agg * 0.32;
    if (zone && (rt.job === 'aerial' || (rt.job === 'brawl' && rt.jobTargetId === e.unit.id))) {
      p = aerialAggression(sim, rt, e, zone, agg);
    }
    if (rt.job === 'chase' && !isCarrier) p *= 0.35; // ball first
    // A keeper who swings early is beaten; one who smothers a carrier on the line is not.
    if (rt.job === 'guard') p *= isCarrier && Math.abs(e.unit.x - sim.ownGoalX(u.team)) < 130 ? 1.2 : 0.55;
    p *= 1 + 0.12 * sim.matchup(rt, e);
    if (rt.player.trait === 'hot_blooded') p *= 1.12;
    if (e.unit.hp < rt.stats.damage * 1.3) p *= 1.25;
    // Trading into someone else's wind-up is poor judgement.
    if (e.unit.actionState === 'attack_windup' && rt.spec.poise < e.spec.poise) {
      p *= 1 - 0.5 * (rt.profile.effectiveDecision / 115);
    }
    if (p > best) {
      best = p;
      target = e;
    }
  }
  // Aggression is a rate per second: quick pilots think more often but do not swing more often.
  const perDecision = 1 - Math.pow(1 - clamp(best, 0, 0.95), rt.profile.reactionIntervalTicks / 7);
  if (!target || !sim.rng.chance(perDecision)) return false;
  const t = target.unit;
  const lead = rt.spec.attackWindupSec * 0.8;
  const isCarrier = b.carrierId === t.id;
  setIntent(rt, isCarrier ? 'PRESS_CARRIER' : rt.job === 'peel' ? 'PEEL_GUARD' : 'BRAWL_KO', t, t.id);
  startAttack(sim, rt, Math.atan2(t.y + t.vy * lead - u.y, t.x + t.vx * lead - u.x));
  return true;
}

/** Under a lob: hit the rival who would out-muscle us, but stay healthy when already ahead. */
function aerialAggression(sim: Sim, rt: UnitRt, rival: UnitRt, zone: Pt, agg: number): number {
  const left = sim.state.ball.timeToLandSec;
  if (dist(rival.unit, zone) > AERIAL_CONTEST_RADIUS + 45) return 0.05 + agg * agg * 0.32;
  if (left < rt.spec.attackWindupSec) return 0.05; // too late to matter
  if (rt.job === 'brawl') return 0.65 + 0.3 * agg;
  // Swinging slows us down: only worth it if we still make the circle.
  if (dropDelay(sim, rt, zone) > 0) return 0.1;
  // Already winning the drop in front of goal: shape up for the volley instead of swinging.
  const cross = sim.flight.team === rt.unit.team && inVolleyRange(sim, rt.unit.team, zone);
  if (cross && rival.unit.hp < rt.unit.hp) return 0.05;
  if (rival.unit.hp < rt.unit.hp - 20) return 0.12 + 0.2 * agg;
  return 0.72 + 0.2 * agg;
}

// ---------------------------------------------------------------- skill choice

interface SkillIdea { value: number; aim: Pt; targetId?: string }

function considerSkill(sim: Sim, rt: UnitRt): boolean {
  if (!canCastSkill(sim, rt)) return false;
  const idea = skillIdea(sim, rt);
  if (!idea) return false;
  const discipline = sim.tactics(rt.unit.team).skillDiscipline / 100;
  // Disciplined teams wait for high-value windows; reckless ones burn skills on sight.
  const threshold = 0.36 + 0.3 * discipline;
  if (idea.value + misjudge(sim, rt) * 0.5 < threshold) return false;
  if (!castSkill(sim, rt, idea.aim, idea.targetId)) return false;
  rt.unit.intentTargetX = idea.aim.x;
  rt.unit.intentTargetY = idea.aim.y;
  rt.unit.intentTargetUnitId = idea.targetId ?? null;
  return true;
}

function skillIdea(sim: Sim, rt: UnitRt): SkillIdea | null {
  const u = rt.unit;
  const team = u.team;
  const fwd = attackDir(team);
  const b = sim.state.ball;
  const tac = sim.tactics(team);
  const W = sim.state.rules.fieldWidth;
  const goal = { x: sim.goalX(team), y: sim.cy };
  const own = { x: sim.ownGoalX(team), y: sim.cy };
  const carrier = sim.carrier();
  const enemyCarrier = carrier && carrier.unit.team !== team ? carrier : null;
  const allyCarrier = carrier && carrier.unit.team === team ? carrier : null;
  const enemies = sim.enemiesOf(team);
  const within = (p: Pt, r: number): UnitRt[] => enemies.filter((e) => dist(e.unit, p) < r);
  const f = sim.flight;
  const enemyShot = f.kind === 'shot' && f.team !== team && f.onTarget;
  const zone = dropZone(sim);
  if (zone) return aerialSkillIdea(sim, rt, zone);

  switch (rt.spec.id) {
    case 'kaze': {
      if (carrier === rt) {
        // Burst past pressure into the cleanest channel.
        const ga = Math.atan2(goal.y - u.y, goal.x - u.x);
        let best = { a: ga, s: -1 };
        for (let i = -3; i <= 3; i++) {
          const a = ga + i * 0.3;
          const p = { x: u.x + Math.cos(a) * 215, y: u.y + Math.sin(a) * 215 };
          const e = nearestEnemy(sim, team, p.x, p.y);
          const s = clamp((e?.d ?? 300) / 190, 0, 1) * 0.65 + 0.3 * Math.cos(i * 0.3);
          if (s > best.s && p.y > 40 && p.y < sim.state.rules.fieldHeight - 40) best = { a, s };
        }
        const pressed = within(u, 125).length > 0 ? 0.28 : 0;
        const value = best.s * 0.55 + pressed - (dist(u, goal) < 190 ? 0.4 : 0);
        return { value, aim: { x: u.x + Math.cos(best.a) * 200, y: u.y + Math.sin(best.a) * 200 } };
      }
      const d = dist(u, b);
      if (d > 235 || d < 60) return null;
      if (enemyCarrier) return { value: 0.72 + 0.1 * sim.matchup(rt, enemyCarrier), aim: b, targetId: enemyCarrier.unit.id };
      if (!carrier && f.team !== team) {
        const rival = nearestEnemy(sim, team, b.x, b.y);
        const lead = ballPosAt(sim, 0.12);
        return { value: rival && rival.d < d + 60 ? 0.76 : 0.3, aim: lead };
      }
      return null;
    }
    case 'garo': {
      const dGoal = dist(u, goal);
      const facingP = { x: u.x + fwd * 90, y: u.y };
      if (carrier === rt) {
        if (dGoal > 470) {
          const crowd = within(facingP, 120).length;
          return crowd >= 2 ? { value: 0.6, aim: goal } : null;
        }
        const ev = planShot(sim, rt, b, true, 3).ev;
        return { value: 0.3 + ev * 0.75 + 0.14 * within(facingP, 120).length, aim: goal };
      }
      if (b.carrierId === null && f.team !== team && dist(u, b) < 135 && dGoal < 520) {
        return { value: 0.72, aim: b };
      }
      const target = enemyCarrier && dist(enemyCarrier.unit, u) < 165 ? enemyCarrier : null;
      if (target) {
        const crowd = within(target.unit, 110).length;
        return { value: 0.56 + 0.12 * crowd, aim: target.unit, targetId: target.unit.id };
      }
      const hit = within(u, 150);
      if (hit.length >= 2) {
        const c = { x: (hit[0].unit.x + hit[1].unit.x) / 2, y: (hit[0].unit.y + hit[1].unit.y) / 2 };
        return { value: 0.42 + 0.3 * (tac.combatAggression / 100), aim: c, targetId: hit[0].unit.id };
      }
      return null;
    }
    case 'terra': {
      const dOwn = dist(u, own);
      if (enemyShot && dOwn < 330) {
        const v = Math.hypot(b.vx, b.vy);
        const along = ((u.x - b.x) * b.vx + (u.y - b.y) * b.vy) / Math.max(v, 1);
        const off = Math.abs((u.x - b.x) * b.vy - (u.y - b.y) * b.vx) / Math.max(v, 1);
        if (along > 40 && off < 90) return { value: 0.95, aim: b };
      }
      if (enemyCarrier) {
        const d = dist(enemyCarrier.unit, u);
        const threat = planShot(sim, enemyCarrier, enemyCarrier.unit, false, 3).ev;
        if (dOwn < 330 && d < 330) return { value: 0.38 + 0.7 * threat, aim: enemyCarrier.unit, targetId: enemyCarrier.unit.id };
        return null;
      }
      if (allyCarrier) {
        const chaser = nearestEnemy(sim, team, allyCarrier.unit.x, allyCarrier.unit.y);
        if (chaser && chaser.d < 120 && dist(u, chaser.rt.unit) < 120) {
          return { value: 0.3 + 0.45 * (tac.peelPriority / 100), aim: chaser.rt.unit, targetId: chaser.rt.unit.id };
        }
      }
      return null;
    }
    case 'pulse': {
      if (f.kind === 'shot' && f.team === team && dist(u, b) < 240) return { value: 0.66, aim: ballPosAt(sim, 0.15) };
      if (enemyShot && dist(u, b) < 260) return { value: 0.78, aim: ballPosAt(sim, 0.12) };
      if (!carrier && f.kind === 'loose' && dist(u, b) < 260) {
        const rival = nearestEnemy(sim, team, b.x, b.y);
        return { value: rival && rival.d < 150 ? 0.74 : 0.35, aim: b };
      }
      if (carrier === rt) {
        const ahead = { x: u.x + fwd * 130, y: lerp(u.y, sim.cy, 0.3) };
        return { value: 0.34 + 0.17 * within(ahead, 150).length, aim: ahead };
      }
      if (enemyCarrier && dist(u, enemyCarrier.unit) < 290) {
        return {
          value: 0.5 + 0.14 * within(enemyCarrier.unit, 140).length, aim: enemyCarrier.unit,
          targetId: enemyCarrier.unit.id,
        };
      }
      return null;
    }
    case 'nyx': {
      if (carrier === rt) return null;
      const range = shadowRange(rt);
      if (enemyCarrier && dist(u, enemyCarrier.unit) < range) {
        const isAce = enemyCarrier.unit.id === sim.aceId(enemyCarrier.unit.team);
        const deep = 1 - Math.abs(enemyCarrier.unit.x - own.x) / W;
        return {
          value: 0.62 + 0.12 * sim.matchup(rt, enemyCarrier) + (isAce ? 0.1 : 0) + 0.12 * deep,
          aim: enemyCarrier.unit, targetId: enemyCarrier.unit.id,
        };
      }
      if (allyCarrier || !carrier) {
        const weak = within(u, range).sort((a, c) => a.unit.hp - c.unit.hp)[0];
        if (weak && weak.unit.hp < weak.unit.maxHp * 0.4) {
          return { value: 0.35 + 0.35 * (tac.combatAggression / 100), aim: weak.unit, targetId: weak.unit.id };
        }
      }
      return null;
    }
    case 'volt': {
      if (enemyCarrier) {
        const d = dist(u, enemyCarrier.unit);
        if (d > 215) return null;
        // Drop the cage where the dribbler is heading.
        const aim = {
          x: enemyCarrier.unit.x + enemyCarrier.unit.vx * 0.25,
          y: enemyCarrier.unit.y + enemyCarrier.unit.vy * 0.25,
        };
        return { value: 0.56 + 0.1 * within(aim, 125).length, aim, targetId: enemyCarrier.unit.id };
      }
      const hub = allyCarrier ? allyCarrier.unit : b;
      if (dist(u, hub) < 150) {
        const n = within(hub, 130).length;
        if (n > 0) return { value: 0.4 + 0.15 * n, aim: hub };
      }
      return null;
    }
  }
}

/** Skills while a lob is up all revolve around the landing circle. */
function aerialSkillIdea(sim: Sim, rt: UnitRt, zone: Pt): SkillIdea | null {
  const u = rt.unit;
  const left = sim.state.ball.timeToLandSec;
  const d = dist(u, zone);
  const inside = d <= AERIAL_CONTEST_RADIUS;
  const rivals = sim.enemiesOf(u.team)
    .filter((e) => dist(e.unit, zone) < AERIAL_CONTEST_RADIUS + 40)
    .sort((p, q) => q.unit.hp - p.unit.hp);
  const rival = rivals[0];
  const outmatched = rival !== undefined && rival.unit.hp >= u.hp - 20;

  switch (rt.spec.id) {
    case 'garo':
      // The slam needs 0.15s to land.
      if (!outmatched || left < 0.18 || dist(u, rival.unit) > 150) return null;
      return { value: 0.62 + 0.1 * rivals.length, aim: rival.unit, targetId: rival.unit.id };
    case 'terra':
      if (!inside || !rival || dist(u, rival.unit) > 110) return null;
      return { value: outmatched ? 0.7 : 0.45, aim: rival.unit, targetId: rival.unit.id };
    case 'kaze':
      // Dash into a circle that is too far to reach on foot.
      if (rt.job !== 'aerial' || left < 0.22 || Math.abs(d - (150 + 75 * rt.stats.skillPower)) > 45) return null;
      return dropDelay(sim, rt, zone) > 0 ? { value: 0.8, aim: zone } : null;
    case 'nyx':
      if (!outmatched || left < 0.35 || dist(u, rival.unit) > shadowRange(rt)) return null;
      return { value: 0.68, aim: rival.unit, targetId: rival.unit.id };
    case 'volt':
      if (!rival || left < 0.35 || d > 170) return null;
      return { value: 0.5 + 0.12 * rivals.length, aim: zone };
    default:
      return null;
  }
}

// ---------------------------------------------------------------- off-ball movement

function moveOffBall(sim: Sim, rt: UnitRt): void {
  const u = rt.unit;
  const tac = sim.tactics(u.team);
  // Badly hurt players without an urgent task disengage to regenerate.
  if (
    u.hp < u.maxHp * 0.27 && (rt.job === 'run' || rt.job === 'hold' || rt.job === 'intercept' || rt.job === 'brawl') &&
    tac.combatAggression < 85
  ) {
    const e = nearestEnemy(sim, u.team, u.x, u.y);
    if (e && e.d < 210) {
      const a = Math.atan2(u.y - e.rt.unit.y, u.x - e.rt.unit.x);
      const p = {
        x: clamp(u.x + Math.cos(a) * 130 - attackDir(u.team) * 50, 40, sim.state.rules.fieldWidth - 40),
        y: clamp(u.y + Math.sin(a) * 130, 40, sim.state.rules.fieldHeight - 40),
      };
      setIntent(rt, 'RECOVER', p);
      return;
    }
  }
  switch (rt.job) {
    case 'chase': return moveChase(sim, rt);
    case 'aerial': return moveAerial(sim, rt);
    case 'press': return movePress(sim, rt);
    case 'guard': return moveGuard(sim, rt);
    case 'peel': return movePeel(sim, rt);
    case 'brawl': return moveBrawl(sim, rt);
    case 'intercept': return moveIntercept(sim, rt);
    default: return moveRun(sim, rt);
  }
}

function moveChase(sim: Sim, rt: UnitRt): void {
  if (sim.state.ball.carrierId) {
    moveRun(sim, rt);
    return;
  }
  rt.arrive = false;
  setIntent(rt, 'CHASE_BALL', interceptPoint(sim, rt).p);
}

/** Sprint to the drop zone, then hold ground inside the circle until the ball comes down. */
function moveAerial(sim: Sim, rt: UnitRt): void {
  const zone = dropZone(sim);
  if (!zone) {
    moveChase(sim, rt);
    return;
  }
  const settled = dist(rt.unit, zone) <= sim.state.ball.landingRadius * 0.65;
  rt.arrive = settled;
  rt.faceBall = settled;
  setIntent(rt, 'AERIAL_CONTEST', zone);
}

function movePress(sim: Sim, rt: UnitRt): void {
  const u = rt.unit;
  const target = sim.carrier() ?? (rt.jobTargetId ? sim.byId.get(rt.jobTargetId) ?? null : null);
  if (!target || target.unit.team === u.team) {
    moveChase(sim, rt);
    return;
  }
  const t = target.unit;
  // Cut the carrier off goal-side: better tacticians take better pursuit angles.
  const tacQ = clamp(rt.profile.effectiveTactics / 115, 0.2, 1);
  const time = clamp(dist(u, t) / 330, 0, 0.8);
  const own = { x: sim.ownGoalX(u.team), y: sim.cy };
  const a = Math.atan2(own.y - t.y, own.x - t.x);
  const block = clamp(dist(u, t) - 50, 0, 60) * tacQ;
  rt.arrive = false;
  setIntent(rt, 'PRESS_CARRIER', {
    x: t.x + t.vx * time * tacQ + Math.cos(a) * block,
    y: t.y + t.vy * time * tacQ + Math.sin(a) * block,
  }, t.id);
}

function moveBrawl(sim: Sim, rt: UnitRt): void {
  const target = rt.jobTargetId ? sim.byId.get(rt.jobTargetId) : null;
  if (!target || !sim.isActive(target.unit)) {
    moveIntercept(sim, rt);
    return;
  }
  rt.arrive = false;
  setIntent(rt, 'BRAWL_KO', {
    x: target.unit.x + target.unit.vx * 0.2, y: target.unit.y + target.unit.vy * 0.2,
  }, target.unit.id);
}

function movePeel(sim: Sim, rt: UnitRt): void {
  const ward = rt.jobTargetId ? sim.byId.get(rt.jobTargetId) : null;
  if (!ward) {
    moveRun(sim, rt);
    return;
  }
  const threat = nearestEnemy(sim, rt.unit.team, ward.unit.x, ward.unit.y);
  if (!threat) {
    moveRun(sim, rt);
    return;
  }
  // Stand on the line between the hunter and the ward.
  const w = ward.unit;
  const e = threat.rt.unit;
  const k = clamp(62 / Math.max(threat.d, 1), 0.3, 0.8);
  const ideal = { x: lerp(w.x + w.vx * 0.2, e.x, k), y: lerp(w.y + w.vy * 0.2, e.y, k) };
  const p = positional(sim, rt, ideal);
  // Screening errors matter less at close range than long-range spacing errors.
  setIntent(rt, 'PEEL_GUARD', { x: lerp(ideal.x, p.x, 0.5), y: lerp(ideal.y, p.y, 0.5) }, e.id);
}

function moveIntercept(sim: Sim, rt: UnitRt): void {
  const u = rt.unit;
  const team = u.team;
  const ball = sim.state.ball;
  const f = sim.flight;
  if (ball.carrierId === null && !ball.isLob && f.kind === 'pass' && f.team !== team) {
    const meet = interceptPoint(sim, rt);
    if (meet.t < 0.9) {
      rt.arrive = false;
      setIntent(rt, 'INTERCEPT', meet.p, f.targetId);
      return;
    }
  }
  const own = { x: sim.ownGoalX(team), y: sim.cy };
  // Danger zone: collapse goal-side of the carrier as a second line of defence.
  const c = sim.carrier();
  if (c && c.unit.team !== team && dist(c.unit, own) < sim.state.rules.fieldWidth * 0.46) {
    const gap = Math.min(105, dist(c.unit, own) * 0.45);
    const a = Math.atan2(own.y - c.unit.y, own.x - c.unit.x);
    const cover = { x: c.unit.x + Math.cos(a) * gap, y: c.unit.y + Math.sin(a) * gap };
    const p = positional(sim, rt, cover);
    rt.arrive = false;
    setIntent(rt, 'INTERCEPT', { x: lerp(cover.x, p.x, 0.5), y: lerp(cover.y, p.y, 0.5) }, c.unit.id);
    return;
  }
  // Shadow the most dangerous free receiver.
  let mark: UnitRt | null = null;
  let bestDanger = -Infinity;
  for (const e of sim.enemiesOf(team)) {
    if (e.unit.id === ball.carrierId) continue;
    let danger = 1 - dist(e.unit, own) / sim.state.rules.fieldWidth - 0.0008 * dist(e.unit, u);
    if (e.unit.id === sim.aceId(e.unit.team)) danger += 0.12;
    if (danger > bestDanger) {
      bestDanger = danger;
      mark = e;
    }
  }
  const press = sim.tactics(team).pressHeight / 100;
  if (!mark) {
    setIntent(rt, 'INTERCEPT', positional(sim, rt, { x: lerp(own.x, ball.x, 0.4 + 0.25 * press), y: lerp(sim.cy, ball.y, 0.5) }));
    return;
  }
  const k = 0.22 + 0.32 * press;
  const lane = { x: lerp(mark.unit.x, ball.x, k), y: lerp(mark.unit.y, ball.y, k) };
  const sink = 0.3 * (1 - press);
  setIntent(rt, 'INTERCEPT', positional(sim, rt, {
    x: lerp(lane.x, own.x, sink), y: lerp(lane.y, own.y, sink * 0.6),
  }), mark.unit.id);
}

function moveGuard(sim: Sim, rt: UnitRt): void {
  const u = rt.unit;
  const team = u.team;
  const { fieldWidth: W, goalWidth } = sim.state.rules;
  const ball = sim.state.ball;
  // Under a lob the danger is where it comes down, not where it is now.
  const focus: Pt = dropZone(sim) ?? ball;
  const own = { x: sim.ownGoalX(team), y: sim.cy };
  const f = sim.flight;
  rt.faceBall = true;

  // Shot incoming: get a body on its line.
  if (f.kind === 'shot' && f.team !== team && ball.carrierId === null) {
    const v = Math.hypot(ball.vx, ball.vy) || 1;
    const nx = ball.vx / v;
    const ny = ball.vy / v;
    const along = (u.x - ball.x) * nx + (u.y - ball.y) * ny;
    if (along > 0) {
      const p = { x: ball.x + nx * along, y: ball.y + ny * along };
      rt.arrive = false;
      rt.speedFactor = 1.6; // full-stretch dive
      setIntent(rt, 'GOAL_GUARD', { x: p.x + (p.x - u.x) * 0.5, y: p.y + (p.y - u.y) * 0.5 });
      return;
    }
  }

  const c = sim.carrier();
  const dBall = dist(focus, own);
  // Come off the line to smother danger instead of watching it.
  if (c && c.unit.team !== team && dBall < 165 && dist(u, c.unit) < 125) {
    rt.arrive = false;
    setIntent(rt, 'GOAL_GUARD', { x: lerp(c.unit.x, own.x, 0.28), y: lerp(c.unit.y, own.y, 0.28) }, c.unit.id);
    return;
  }
  if (!c && f.kind === 'loose' && dBall < 280) {
    const meet = interceptPoint(sim, rt);
    const rival = nearestEnemy(sim, team, ball.x, ball.y);
    if (!rival || meet.t < rival.d / 230 + 0.15) {
      rt.arrive = false;
      setIntent(rt, 'CHASE_BALL', meet.p);
      return;
    }
  }

  const attacking = teamPhase(sim, team) === 'attack_possession';
  if (attacking) {
    // Rest defence: step up behind play and offer a safe outlet.
    const push = 0.16 + 0.16 * (sim.tactics(team).pressHeight / 100);
    const p = { x: lerp(own.x, focus.x, push), y: lerp(sim.cy, focus.y, 0.3) };
    setIntent(rt, 'GOAL_GUARD', positional(sim, rt, p));
    return;
  }
  // Narrow the angle: further out while the ball is far, tight to the mouth when close.
  const depth = clamp(dBall * 0.24, 38, 135);
  const a = Math.atan2(focus.y - own.y, focus.x - own.x);
  const ideal = {
    x: own.x + Math.cos(a) * depth,
    y: clamp(own.y + Math.sin(a) * depth, sim.cy - goalWidth * 0.52, sim.cy + goalWidth * 0.52),
  };
  const noisy = positional(sim, rt, ideal);
  const slack = clamp(dBall / (W * 0.5), 0.15, 0.6);
  setIntent(rt, 'GOAL_GUARD', { x: lerp(ideal.x, noisy.x, slack), y: lerp(ideal.y, noisy.y, slack) }, c?.unit.id ?? null);
}

/** Look for a pocket of space that is reachable by a pass and dangerous for the opponent. */
function moveRun(sim: Sim, rt: UnitRt): void {
  const u = rt.unit;
  const team = u.team;
  const fwd = attackDir(team);
  const { fieldWidth: W, fieldHeight: H } = sim.state.rules;
  const ball = sim.state.ball;
  const tac = sim.tactics(team);
  const goal = { x: sim.goalX(team), y: sim.cy };
  const width = 0.5 + 0.5 * (tac.passTendency / 100);
  const allies = sim.alliesOf(rt);
  const isAce = sim.aceId(team) === u.id;
  let best: Pt = { x: u.x, y: u.y };
  let bestScore = -Infinity;
  const tryPoint = (p: Pt, bonus: number): void => {
    if (p.x < 50 || p.x > W - 50 || p.y < 45 || p.y > H - 45) return;
    if (dist(p, goal) < 105) return;
    const d = dist(p, ball);
    const lane = laneOpenness(sim, team, ball, p, passSpeed(sim, d));
    const e = nearestEnemy(sim, team, p.x, p.y);
    const space = clamp((e?.d ?? 250) / 200, 0, 1);
    let s = 0.5 * lane + 0.4 * space + 0.42 * clamp(1 - dist(p, goal) / (W * 0.8), 0, 1) + bonus;
    if (isAce) s += 0.15 * clamp(1 - dist(p, goal) / (W * 0.6), 0, 1);
    s -= 0.0011 * dist(p, u);
    s -= 0.35 * clamp(1 - d / 150, 0, 1);
    for (const m of allies) s -= 0.4 * clamp(1 - dist(m.unit, p) / 170, 0, 1);
    if (s > bestScore) {
      bestScore = s;
      best = p;
    }
  };
  for (const ahead of [40, 170, 300]) {
    for (const side of [-1, -0.45, 0.45, 1]) {
      tryPoint({ x: ball.x + fwd * ahead, y: clamp(ball.y + side * 270 * width, 50, H - 50) }, 0);
    }
  }
  tryPoint({ x: u.intentTargetX, y: u.intentTargetY }, 0.1); // hysteresis
  tryPoint({ x: goal.x - fwd * 200, y: sim.cy + (ball.y < sim.cy ? 110 : -110) }, 0.04);
  setIntent(rt, 'MAKE_RUN', positionalRun(sim, rt, best), ball.carrierId);
}

/** Runs keep their raw anchor for hysteresis, so only blend in part of the positional error. */
function positionalRun(sim: Sim, rt: UnitRt, p: Pt): Pt {
  const n = positional(sim, rt, p);
  return { x: lerp(p.x, n.x, 0.35), y: lerp(p.y, n.y, 0.35) };
}

/** Team-level update for both sides. */
export function coordinate(sim: Sim): void {
  coordinateTeam(sim, 'A');
  coordinateTeam(sim, otherTeam('A'));
}
