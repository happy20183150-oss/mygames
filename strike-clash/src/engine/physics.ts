import type { BallState, TeamSide } from '../shared/types';
import { angleDiff, clamp, dist } from './math';
import {
  AERIAL_CONTEST_RADIUS, BALL_FRICTION, BALL_RADIUS, CORNER_CUT, CROSSBAR_HEIGHT, DT, GRAVITY, attackDir, groundedAir,
  otherTeam, secToTicks,
} from './sim';
import type { Sim, UnitRt } from './sim';

// ---------------------------------------------------------------- ball queries

/** Time for a kicked ball to travel `s` px at launch speed v0 (Infinity if friction stops it). */
export function ballTravelTime(s: number, v0: number): number {
  const q = 1 - (s * BALL_FRICTION) / Math.max(v0, 1);
  return q <= 0.02 ? Infinity : -Math.log(q) / BALL_FRICTION;
}

export function ballPosAt(sim: Sim, t: number): { x: number; y: number } {
  const b = sim.state.ball;
  const r = sim.state.rules;
  if (b.isLob) {
    // No drag in the air; the lob can only be met where it comes down.
    const s = Math.min(t, b.timeToLandSec);
    return { x: b.x + b.vx * s, y: b.y + b.vy * s };
  }
  const k = (1 - Math.exp(-BALL_FRICTION * t)) / BALL_FRICTION;
  return {
    x: clamp(b.x + b.vx * k, BALL_RADIUS, r.fieldWidth - BALL_RADIUS),
    y: clamp(b.y + b.vy * k, BALL_RADIUS, r.fieldHeight - BALL_RADIUS),
  };
}

/** Predict where a straight ball crosses the attacked goal line; null if it never gets there. */
export function predictGoalLineY(sim: Sim, team: TeamSide): number | null {
  const b = sim.state.ball;
  const dx = sim.goalX(team) - b.x;
  if (b.vx * attackDir(team) <= 20) return null;
  const y = b.y + (b.vy / b.vx) * dx;
  const len = Math.hypot(dx, y - b.y);
  return Number.isFinite(ballTravelTime(len, Math.hypot(b.vx, b.vy))) ? y : null;
}

export function inGoalMouth(sim: Sim, y: number): boolean {
  return Math.abs(y - sim.cy) < sim.state.rules.goalWidth / 2 - BALL_RADIUS * 0.6;
}

// ---------------------------------------------------------------- altitude

/** Put the ball back on the turf and clear every lob field. */
export function resetBallAir(sim: Sim): void {
  Object.assign(sim.state.ball, groundedAir());
}

/** Exact time until a lofted ball reaches the ground. */
function lobTimeLeft(b: BallState): number {
  return Math.max(0, (b.vz + Math.sqrt(Math.max(0, b.vz * b.vz + 2 * GRAVITY * Math.max(0, b.z)))) / GRAVITY);
}

// ---------------------------------------------------------------- possession

export function releaseBall(sim: Sim): void {
  const b = sim.state.ball;
  const rt = sim.carrier();
  if (rt) rt.kickLockUntil = sim.state.tick + secToTicks(0.25);
  b.carrierId = null;
  sim.jobsDirty = true;
}

export function touchBall(sim: Sim, rt: UnitRt): void {
  const b = sim.state.ball;
  b.lastTouchUnitId = rt.unit.id;
  b.lastTouchTeam = rt.unit.team;
  sim.lastTouchByTeam[rt.unit.team] = rt.unit.id;
  // Poking in your own rebound is no longer a first-time finish.
  if (sim.liveShot?.kickerId === rt.unit.id) sim.liveShot.isVolley = false;
}

/** Give the ball to a unit and settle pass / interception / steal bookkeeping. */
export function gainControl(sim: Sim, rt: UnitRt): void {
  const b = sim.state.ball;
  const { unit, profile } = rt;
  const f = sim.flight;
  const tick = sim.state.tick;
  let steal: UnitRt | null = null;

  if (f.kind === 'pass' && f.kickerId && b.carrierId === null) {
    if (f.team === unit.team && f.kickerId !== unit.id) {
      sim.stat(f.kickerId).passesCompleted++;
      sim.teamStat(unit.team).passesCompleted++;
      b.assistCandidateUnitId = f.kickerId;
      sim.assistTick = tick;
      rt.receivedPassTick = tick;
      rt.receivedFromId = f.kickerId;
      // Rhythm: taking a pass in stride gives a short burst, longer for well-drilled teammates.
      unit.buffTimer = Math.max(unit.buffTimer, 1.9 * Math.pow(profile.effectiveTeamwork / 100, 2));
    } else if (f.team !== unit.team) {
      steal = rt;
    }
  }
  const strip = sim.pendingStrip;
  const byForce = strip !== null && strip.team === unit.team && tick - strip.tick < 100;
  if (byForce) {
    steal = sim.byId.get(strip.unitId) ?? null;
  }
  sim.pendingStrip = null;
  if (steal) {
    sim.stat(steal.unit.id).steals++;
    sim.teamStat(unit.team).steals++;
    sim.shiftComposure(steal, 0.08);
    sim.vfx('steal', b.x, b.y, { team: unit.team, characterId: steal.unit.characterId, label: 'STEAL!' });
    const how = byForce ? '強奪！ボールを叩き落とした！' : 'パスカット！読み切った！';
    sim.event('steal', `${steal.unit.playerHandle}が${how}`, {
      team: unit.team, actorUnitId: steal.unit.id,
    });
  }

  if (sim.controlTeam !== unit.team || b.assistCandidateUnitId === unit.id) b.assistCandidateUnitId = null;
  sim.controlTeam = unit.team;
  resetBallAir(sim);
  b.carrierId = unit.id;
  b.vx = 0;
  b.vy = 0;
  b.isPowerShot = false;
  b.powerShotTeam = null;
  sim.liveShot = null;
  touchBall(sim, rt);
  rt.carryStartTick = tick;
  // Notice possession quickly, but never faster than the pilot's reactions allow.
  rt.nextDecisionTick = Math.min(
    rt.nextDecisionTick, tick + Math.ceil(rt.profile.reactionIntervalTicks / 2),
  );
  sim.setFlight({ kind: 'loose', kickerId: null, team: null, targetId: null, onTarget: false });
}

/** Knock the ball loose from its carrier. */
export function dropBall(sim: Sim, vx: number, vy: number, stripper: UnitRt | null): void {
  const b = sim.state.ball;
  releaseBall(sim);
  resetBallAir(sim);
  b.vx = vx;
  b.vy = vy;
  b.assistCandidateUnitId = null;
  if (stripper) {
    sim.pendingStrip = { unitId: stripper.unit.id, team: stripper.unit.team, tick: sim.state.tick };
  }
  sim.setFlight({ kind: 'loose', kickerId: null, team: null, targetId: null, onTarget: false });
}

// ---------------------------------------------------------------- kicks

export function passSpeed(sim: Sim, d: number): number {
  return clamp(370 + d * 1.0, 440, 900) * sim.state.rules.ballSpeedScale;
}

export function shotSpeed(sim: Sim, rt: UnitRt, power: boolean): number {
  const base = 515 + rt.spec.attackPower * 1.1 + rt.profile.effectiveMechanics * 0.6;
  return base * (power ? 1.28 : 1) * sim.state.rules.ballSpeedScale;
}

export function shotSigma(sim: Sim, rt: UnitRt): number {
  // Assist synergy: a shot taken right after a good pass is cleaner for teamwork-minded players.
  const fresh = sim.state.tick - rt.receivedPassTick < 70;
  const synergy = fresh ? 1 - 0.45 * (rt.profile.effectiveTeamwork / 115) : 1;
  return ((0.085 + (1 - rt.profile.effectiveMechanics / 118) * 0.15) * synergy) / sim.form(rt);
}

function launch(sim: Sim, rt: UnitRt, angle: number, speed: number): void {
  const b = sim.state.ball;
  releaseBall(sim);
  resetBallAir(sim);
  rt.kickLockUntil = sim.state.tick + secToTicks(0.3);
  sim.pendingStrip = null;
  b.vx = Math.cos(angle) * speed;
  b.vy = Math.sin(angle) * speed;
  b.spin = clamp(b.vy / 60, -12, 12);
  rt.unit.facing = angle;
  touchBall(sim, rt);
}

export function kickPass(sim: Sim, rt: UnitRt, target: UnitRt): void {
  const b = sim.state.ball;
  const p = rt.profile;
  const d0 = dist(b, target.unit);
  const t0 = ballTravelTime(d0, passSpeed(sim, d0));
  // Lead quality: teamwork decides how well the runner's movement is anticipated.
  const lead = clamp(0.1 + 0.95 * (p.effectiveTeamwork / 100), 0.2, 1) * Math.min(t0, 0.9);
  const { fieldWidth, fieldHeight } = sim.state.rules;
  const tx = clamp(target.unit.x + target.unit.vx * lead, 30, fieldWidth - 30);
  const ty = clamp(target.unit.y + target.unit.vy * lead, 30, fieldHeight - 30);
  const sigma = (0.012 + (1 - p.effectiveMechanics / 118) * 0.06 + (1 - p.effectiveTeamwork / 118) * 0.06) / sim.form(rt);
  const angle = Math.atan2(ty - b.y, tx - b.x) + sim.rng.gauss() * sigma;
  launch(sim, rt, angle, passSpeed(sim, Math.hypot(tx - b.x, ty - b.y)));
  b.isPowerShot = false;
  b.powerShotTeam = null;
  sim.stat(rt.unit.id).passesAttempted++;
  sim.teamStat(rt.unit.team).passesAttempted++;
  sim.setFlight({
    kind: 'pass', kickerId: rt.unit.id, team: rt.unit.team, targetId: target.unit.id, onTarget: false,
  });
  sim.vfx('kick', b.x, b.y, { angle, team: rt.unit.team, intensity: 0.6 });
  // The receiver sees the pass coming.
  target.nextDecisionTick = Math.min(
    target.nextDecisionTick, sim.state.tick + Math.ceil(target.profile.reactionIntervalTicks / 2),
  );
}

/** Air time of a fly pass covering `d`. */
export function flyPassTime(sim: Sim, d: number): number {
  return clamp(0.68 + d / 680, 0.75, 1.42) / clamp(sim.state.rules.ballSpeedScale, 0.7, 1.45);
}

/** Landing spots stay far enough from the walls that both sides can always contest them. */
function clampLanding(sim: Sim, x: number, y: number): { x: number; y: number } {
  const { fieldWidth: W, fieldHeight: H } = sim.state.rules;
  return { x: clamp(x, 60, W - 60), y: clamp(y, 55, H - 55) };
}

/** Intended landing spot of a fly pass to `target`, before execution error. */
export function flyPassTarget(sim: Sim, rt: UnitRt, target: UnitRt): { x: number; y: number; t: number } {
  const b = sim.state.ball;
  const u = target.unit;
  const t0 = flyPassTime(sim, dist(b, u));
  const lead = clamp(0.1 + 0.95 * (rt.profile.effectiveTeamwork / 100), 0.2, 1) * Math.min(t0, 0.9);
  const p = clampLanding(sim, u.x + u.vx * lead, u.y + u.vy * lead);
  return { ...p, t: flyPassTime(sim, dist(b, p)) };
}

/** Crossing ability of a pilot on a chassis (~0.3..1), before the situation is taken into account. */
export function crossSkill(rt: UnitRt): number {
  const p = rt.profile;
  const charCtrl = clamp(rt.spec.ballControl / 100, 0.35, 1);
  const humanPass = clamp(
    (0.45 * p.effectiveTeamwork + 0.4 * p.effectiveMechanics + 0.15 * p.effectiveDecision) / 110, 0.25, 1.05,
  );
  return 0.42 * charCtrl + 0.58 * humanPass;
}

/** Loft the ball over everybody; whoever wins the landing circle keeps it. */
export function kickFlyPass(sim: Sim, rt: UnitRt, target: UnitRt): void {
  const b = sim.state.ball;
  const p = rt.profile;
  const { unit } = rt;
  const aim = flyPassTarget(sim, rt, target);
  const sigma =
    ((0.02 + (1 - p.effectiveMechanics / 118) * 0.1 + (1 - p.effectiveTeamwork / 118) * 0.07) * dist(b, aim)) /
    sim.form(rt);
  const land = clampLanding(sim, aim.x + sim.rng.gauss() * sigma, aim.y + sim.rng.gauss() * sigma);
  const near = nearestEnemy(sim, unit.team, unit.x, unit.y);
  const pressure = near ? clamp(1 - (near.d - 45) / 120, 0, 1) : 0;
  const accuracy = clamp(1 - dist(aim, land) / 75, 0.25, 1);
  const crossQuality = clamp(
    crossSkill(rt) * accuracy * (1 - 0.32 * pressure) * clamp(sim.form(rt), 0.78, 1.18), 0.1, 1,
  );
  const d = dist(b, land);
  const T = flyPassTime(sim, d);
  const angle = Math.atan2(land.y - b.y, land.x - b.x);
  launch(sim, rt, angle, d / T);
  Object.assign(b, {
    // Takes off at z = 1, so trim the launch by 1/T to touch down at exactly t = T.
    z: 1, vz: 0.5 * GRAVITY * T - 1 / T, isLob: true,
    landingX: land.x, landingY: land.y, landingRadius: AERIAL_CONTEST_RADIUS,
    timeToLandSec: T, lobTotalSec: T, lobOriginX: b.x, lobOriginY: b.y,
    isPowerShot: false, powerShotTeam: null,
  });
  for (const st of [sim.stat(unit.id), sim.teamStat(unit.team)]) {
    st.passesAttempted++;
    st.flyPassesAttempted++;
  }
  sim.setFlight({
    kind: 'pass', isLob: true, kickerId: unit.id, team: unit.team, targetId: target.unit.id, onTarget: false,
    crossQuality,
  });
  sim.vfx('fly_pass', b.x, b.y, {
    angle, team: unit.team, characterId: unit.characterId, intensity: 0.9, label: 'FLY PASS',
  });
  sim.event('fly_pass', `${unit.playerHandle}が浮き球のフライパス！`, {
    team: unit.team, actorUnitId: unit.id, targetUnitId: target.unit.id,
  });
  // Everybody sees a lob go up; sharper pilots react to it first.
  for (const r of sim.rts) {
    if (!sim.isActive(r.unit)) continue;
    r.nextDecisionTick = Math.min(
      r.nextDecisionTick, sim.state.tick + Math.ceil(r.profile.reactionIntervalTicks / 2),
    );
  }
}

/** The lob comes down: the healthiest unit inside the landing circle takes the ball. */
export function resolveLobTouchdown(sim: Sim): void {
  const b = sim.state.ball;
  const { kickerId, team: kickTeam, startTick, crossQuality } = sim.flight;
  const early = sim.state.tick - startTick < 15;
  resetBallAir(sim);
  // Rounded so that equal distances are not decided by floating point dust.
  const gap = (r: UnitRt): number => Math.round(dist(r.unit, b) * 100);
  const contenders = sim.rts
    .filter((r) => sim.isActive(r.unit) && dist(r.unit, b) <= AERIAL_CONTEST_RADIUS && !(early && r.unit.id === kickerId))
    .sort((p, q) =>
      q.unit.hp - p.unit.hp || gap(p) - gap(q) || q.spec.poise - p.spec.poise ||
      (p.unit.id < q.unit.id ? -1 : 1));
  const winner = contenders[0];
  if (!winner) {
    b.vx *= 0.4;
    b.vy *= 0.4;
    sim.setFlight({ kind: 'loose', kickerId: null, team: null, targetId: null, onTarget: false });
    return;
  }

  const { unit } = winner;
  const rival = contenders.find((r) => r.unit.team !== unit.team);
  // The flight is still a live pass here, so completions and steals are settled by gainControl.
  gainControl(sim, winner);
  if (kickerId && kickTeam === unit.team && kickerId !== unit.id) {
    sim.stat(kickerId).flyPassesCompleted++;
    sim.teamStat(unit.team).flyPassesCompleted++;
    sim.crossCatch = { winner, kickerId, crossQuality: crossQuality ?? 0, contested: rival !== undefined };
  }
  for (const { unit: u } of contenders.slice(1)) {
    const d = dist(u, b);
    const a = d > 0.01 ? Math.atan2(u.y - b.y, u.x - b.x) : unit.facing + Math.PI;
    const vx = Math.cos(a) * 105;
    const vy = Math.sin(a) * 105;
    if (sim.canAct(u)) {
      u.vx = vx;
      u.vy = vy;
      sim.setAction(u, 'hitstun', 0.14);
    } else {
      u.vx += vx;
      u.vy += vy;
    }
  }
  if (!rival) return;
  sim.stat(unit.id).aerialContestsWon++;
  sim.teamStat(unit.team).aerialContestsWon++;
  sim.shiftComposure(winner, 0.09);
  sim.shiftComposure(rival, -0.05);
  sim.vfx('aerial_win', b.x, b.y, {
    team: unit.team, characterId: unit.characterId, intensity: 1, label: 'AIR WIN!',
  });
  sim.event(
    'aerial_win',
    `${unit.playerHandle}が浮き球の競り合いを制す！（HP ${Math.ceil(unit.hp)} vs ${Math.ceil(rival.unit.hp)}）`,
    { team: unit.team, actorUnitId: unit.id, targetUnitId: rival.unit.id },
  );
}

export function kickShot(sim: Sim, rt: UnitRt, aimY: number, power: boolean): void {
  const b = sim.state.ball;
  const { unit } = rt;
  const angle =
    Math.atan2(aimY - b.y, sim.goalX(unit.team) - b.x) +
    sim.rng.gauss() * shotSigma(sim, rt) * (power ? 1.15 : 1);
  launch(sim, rt, angle, shotSpeed(sim, rt, power));
  b.isPowerShot = power;
  b.powerShotTeam = power ? unit.team : null;
  const y = predictGoalLineY(sim, unit.team);
  const onTarget = y !== null && inGoalMouth(sim, y);
  const st = sim.stat(unit.id);
  const ts = sim.teamStat(unit.team);
  st.shots++;
  ts.shots++;
  if (onTarget) {
    st.shotsOnTarget++;
    ts.shotsOnTarget++;
  }
  sim.liveShot = { kickerId: unit.id, onTarget };
  sim.setFlight({ kind: 'shot', kickerId: unit.id, team: unit.team, targetId: null, onTarget });
  if (power) {
    sim.vfx('power_shot', b.x, b.y, {
      angle, team: unit.team, characterId: unit.characterId, intensity: 1, label: 'POWER SHOT',
    });
    sim.event('power_shot', `${unit.playerHandle}のパワーシュート！唸りを上げてゴールへ！`, {
      team: unit.team, actorUnitId: unit.id,
    });
  } else {
    sim.vfx('kick', b.x, b.y, { angle, team: unit.team, intensity: 0.9 });
  }
}

/** Finishing ability of a unit meeting a cross first time (0.15..1.05). */
export function volleySkill(sim: Sim, rt: UnitRt): number {
  const p = rt.profile;
  const charCtrl = clamp(rt.spec.ballControl / 100, 0.35, 1);
  const aim = clamp((0.65 * p.effectiveMechanics + 0.35 * p.effectiveReaction) / 112, 0.25, 1.08);
  return clamp((0.46 * charCtrl + 0.54 * aim) * clamp(sim.form(rt), 0.78, 1.18), 0.15, 1.05);
}

/** How cleanly `winner` can strike this cross without a touch (0..1): crosser x finisher x traffic. */
export function computeVolleyQuality(sim: Sim, winner: UnitRt, crossQuality: number, contested: boolean): number {
  return clamp(crossQuality * volleySkill(sim, winner) * (contested ? 0.62 : 1), 0, 1);
}

/** Strike a cross first time. The catch must already be settled, so the crosser keeps the assist. */
export function kickVolleyShot(
  sim: Sim, winner: UnitRt, aimY: number, volleyQuality: number, kickerId: string,
  crosserHandle = sim.byId.get(kickerId)?.unit.playerHandle ?? '味方',
): void {
  const b = sim.state.ball;
  const { unit } = winner;
  const gx = sim.goalX(unit.team);
  const sigma = (0.045 + (1 - volleyQuality) * 0.24) / sim.form(winner);
  const angle = Math.atan2(aimY - b.y, gx - b.x) + sim.rng.gauss() * sigma;
  unit.stamina = Math.max(0, unit.stamina - 16);
  launch(sim, winner, angle, shotSpeed(sim, winner, false) * (1.08 + 0.2 * volleyQuality));
  b.isPowerShot = volleyQuality >= 0.62;
  b.powerShotTeam = b.isPowerShot ? unit.team : null;
  b.assistCandidateUnitId = kickerId;
  sim.assistTick = sim.state.tick;
  const y = predictGoalLineY(sim, unit.team);
  const onTarget = y !== null && inGoalMouth(sim, y);
  for (const st of [sim.stat(unit.id), sim.teamStat(unit.team)]) {
    st.shots++;
    st.volleyShots++;
    if (onTarget) st.shotsOnTarget++;
  }
  sim.liveShot = { kickerId: unit.id, onTarget, isVolley: true };
  sim.setFlight({
    kind: 'shot', kickerId: unit.id, team: unit.team, targetId: null, onTarget, isVolley: true, volleyQuality,
  });
  unit.aiIntent = 'SHOOT';
  unit.intentTargetX = gx;
  unit.intentTargetY = aimY;
  unit.intentTargetUnitId = null;
  sim.vfx('volley_shot', b.x, b.y, {
    angle, team: unit.team, characterId: unit.characterId, intensity: volleyQuality, label: 'VOLLEY!',
  });
  sim.event('volley_shot', `${unit.playerHandle}、${crosserHandle}のクロスにダイレクトボレー！`, {
    team: unit.team, actorUnitId: unit.id, targetUnitId: kickerId,
  });
}

/** Credit a save if `rt` just stopped an on-target enemy shot. */
export function creditSave(sim: Sim, rt: UnitRt): void {
  const f = sim.flight;
  if (f.kind !== 'shot' || !f.onTarget || f.team === rt.unit.team) return;
  sim.stat(rt.unit.id).saves++;
  sim.teamStat(rt.unit.team).saves++;
  sim.shiftComposure(rt, 0.12);
  sim.vfx('save', sim.state.ball.x, sim.state.ball.y, {
    team: rt.unit.team, characterId: rt.unit.characterId, intensity: 1, label: 'SAVE!',
  });
  sim.event('save', `${rt.unit.playerHandle}がスーパーセーブ！ゴールを割らせない！`, {
    team: rt.unit.team, actorUnitId: rt.unit.id, targetUnitId: f.kickerId ?? undefined,
  });
}

// ---------------------------------------------------------------- ball step

function bounceFx(sim: Sim, speed: number): void {
  if (speed > 160) {
    sim.vfx('wall_bounce', sim.state.ball.x, sim.state.ball.y, { intensity: clamp(speed / 900, 0.2, 1) });
  }
}

/** Walls, chamfered corners. Returns the scoring team if the ball entered a goal. */
export function resolveBallWalls(sim: Sim): TeamSide | null {
  const b = sim.state.ball;
  const { vx, vy } = b;
  const goal = bounceOffWalls(sim);
  if (b.isLob && (b.vx !== vx || b.vy !== vy)) {
    // A rebound moves the drop zone.
    const { fieldWidth: W, fieldHeight: H } = sim.state.rules;
    b.timeToLandSec = lobTimeLeft(b);
    b.landingX = clamp(b.x + b.vx * b.timeToLandSec, b.radius, W - b.radius);
    b.landingY = clamp(b.y + b.vy * b.timeToLandSec, b.radius, H - b.radius);
  }
  return goal;
}

function bounceOffWalls(sim: Sim): TeamSide | null {
  const b = sim.state.ball;
  const { fieldWidth: W, fieldHeight: H } = sim.state.rules;
  const R = b.radius;

  if (b.x < R || b.x > W - R) {
    // High lobs come back off the crossbar.
    if (inGoalMouth(sim, b.y) && !(b.isLob && b.z > CROSSBAR_HEIGHT)) {
      if (b.x <= 0) return 'B';
      if (b.x >= W) return 'A';
      return null;
    }
    const left = b.x < R;
    bounceFx(sim, Math.abs(b.vx));
    b.x = left ? R : W - R;
    b.vx = (left ? 1 : -1) * Math.max(Math.abs(b.vx) * 0.78, 40);
  }
  if (b.y < R || b.y > H - R) {
    const top = b.y < R;
    bounceFx(sim, Math.abs(b.vy));
    b.y = top ? R : H - R;
    b.vy = (top ? 1 : -1) * Math.max(Math.abs(b.vy) * 0.78, 40);
  }

  // Corners are 45-degree bumpers that always kick the ball back into play.
  const sx = b.x < W / 2 ? 1 : -1;
  const sy = b.y < H / 2 ? 1 : -1;
  const depth = CORNER_CUT + R * Math.SQRT2 - ((sx > 0 ? b.x : W - b.x) + (sy > 0 ? b.y : H - b.y));
  if (depth > 0) {
    const nx = sx * Math.SQRT1_2;
    const ny = sy * Math.SQRT1_2;
    b.x += (nx * depth) / Math.SQRT2;
    b.y += (ny * depth) / Math.SQRT2;
    const vn = b.vx * nx + b.vy * ny;
    const out = Math.max(Math.abs(vn) * 0.85, 190);
    b.vx += (out - vn) * nx;
    b.vy += (out - vn) * ny;
    bounceFx(sim, out);
  }
  return null;
}

/** A loose ball meets a body: receive, intercept, save, parry or slip through. */
function resolveBallContact(sim: Sim, rt: UnitRt): boolean {
  const b = sim.state.ball;
  const { unit, profile } = rt;
  const f = sim.flight;
  const speed = Math.hypot(b.vx, b.vy);
  const enemyBall = f.team !== null && f.team !== unit.team;
  // A lob still climbing off the boot can only be charged down by an opponent.
  if (b.isLob && !enemyBall) return false;

  // Allies never block their own team's shot.
  if (f.kind === 'shot' && !enemyBall && speed > 260) return false;
  if (speed < 300 && !b.isLob) {
    creditSave(sim, rt);
    gainControl(sim, rt);
    return true;
  }
  if (rt.rolledFlightId === f.id) return false; // one attempt per kick
  rt.rolledFlightId = f.id;

  const react = profile.effectiveReaction / 115;
  const hands = clamp(rt.stats.ballControl, 0.3, 1.2);
  const form = sim.form(rt);
  const guard = unit.aiIntent === 'GOAL_GUARD';
  if (!enemyBall) {
    const first = 0.62 + 0.36 * hands * form + (f.targetId === unit.id ? 0.12 : 0);
    if (sim.rng.chance(first)) {
      gainControl(sim, rt);
      return true;
    }
    b.vx *= 0.45;
    b.vy *= 0.45;
    return false;
  }

  const speedPenalty = clamp((speed - 500) / 1000, 0, 0.5);
  let stop: number;
  if (f.kind === 'shot') {
    stop = 0.6 + 0.3 * react * form + (guard ? 0.34 : 0) - speedPenalty * 0.5;
    if (b.isPowerShot) stop -= 0.12;
    // Struck out of the air: nobody has time to get set.
    if (f.isVolley) stop -= 0.3 + 1.1 * (f.volleyQuality ?? 0);
  } else {
    stop = 0.22 + 0.2 * react * form + 0.32 * (profile.effectiveTactics / 115) - speedPenalty * 0.4;
  }
  if (!sim.rng.chance(clamp(stop, 0.12, 0.95))) {
    if (b.isLob) return false;
    b.vx *= 0.93;
    b.vy *= 0.93;
    return false;
  }

  creditSave(sim, rt);
  resetBallAir(sim);
  const hold = (b.isPowerShot ? 0.12 : 0.5) * hands * (guard ? 1.25 : 1);
  if (sim.rng.chance(hold)) {
    gainControl(sim, rt);
    return true;
  }
  if (b.isPowerShot) {
    // Blocking a blazing shot hurts.
    const a = Math.atan2(b.vy, b.vx);
    unit.vx += Math.cos(a) * 170;
    unit.vy += Math.sin(a) * 170;
  }
  // Parry: spill the ball upfield, away from the defended goal.
  touchBall(sim, rt);
  const away = attackDir(unit.team);
  const a = Math.atan2(sim.rng.range(-1, 1) * 1.1, away);
  const out = speed * sim.rng.range(0.3, 0.5);
  b.vx = Math.cos(a) * out;
  b.vy = Math.sin(a) * out;
  b.isPowerShot = false;
  b.powerShotTeam = null;
  b.assistCandidateUnitId = null;
  rt.kickLockUntil = sim.state.tick + secToTicks(0.12);
  sim.setFlight({ kind: 'loose', kickerId: null, team: null, targetId: null, onTarget: false });
  return true;
}

export function pickupReach(sim: Sim, rt: UnitRt): number {
  const guard = rt.unit.aiIntent === 'GOAL_GUARD' && sim.flight.kind === 'shot';
  // Long scoreless overtimes tire goalkeepers out, so golden goal always converges.
  const fatigue = sim.state.isOvertime ? clamp(1 - sim.state.clockSec / 90, 0, 1) : 1;
  return rt.unit.radius + BALL_RADIUS + 5 + (guard ? (20 + 10 * (rt.profile.effectiveReaction / 115)) * fatigue : 0);
}

export function stepBall(sim: Sim): TeamSide | null {
  const b = sim.state.ball;
  const { fieldWidth: W, fieldHeight: H } = sim.state.rules;
  const tick = sim.state.tick;
  if (tick % 2 === 0) {
    b.trail.push({ x: b.x, y: b.y, z: b.z });
    if (b.trail.length > 14) b.trail.shift();
  }

  const carrier = sim.carrier();
  if (carrier) {
    const u = carrier.unit;
    const reach = u.radius + 7;
    // Close control: skilled dribblers keep the ball glued to their feet.
    const glue = clamp(0.2 + 0.35 * carrier.stats.ballControl, 0.2, 0.7);
    const dashing = u.actionState === 'skill' || u.actionState === 'dodge';
    b.x += (u.x + Math.cos(u.facing) * reach - b.x) * (dashing ? 1 : glue);
    b.y += (u.y + Math.sin(u.facing) * reach - b.y) * (dashing ? 1 : glue);
    b.vx = u.vx;
    b.vy = u.vy;
    b.spin = Math.hypot(u.vx, u.vy) / 40;
    b.y = clamp(b.y, BALL_RADIUS, H - BALL_RADIUS);
    // Only the opponent's goal can be walked into.
    const canScore = inGoalMouth(sim, b.y);
    const lo = canScore && u.team === 'B' ? 0 : BALL_RADIUS;
    const hi = canScore && u.team === 'A' ? W : W - BALL_RADIUS;
    b.x = clamp(b.x, lo, hi);
    if (canScore && u.team === 'B' && b.x <= 0) return 'B';
    if (canScore && u.team === 'A' && b.x >= W) return 'A';
    return null;
  }

  // Sub-step fast balls so they cannot tunnel through bodies or walls.
  const speed = Math.hypot(b.vx, b.vy);
  const steps = Math.max(1, Math.ceil((speed * DT) / 9));
  const h = DT / steps;
  const n = sim.rts.length;
  for (let i = 0; i < steps; i++) {
    const left = b.isLob ? lobTimeLeft(b) : Infinity;
    const landing = left <= h;
    const dt = landing ? left : h;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    if (b.isLob) {
      b.z = landing ? 0 : b.z + b.vz * dt - 0.5 * GRAVITY * dt * dt;
      b.vz -= GRAVITY * dt;
      b.timeToLandSec = landing ? 0 : lobTimeLeft(b);
    }
    const goal = resolveBallWalls(sim);
    if (goal) return goal;
    if (landing) {
      resolveLobTouchdown(sim);
      return null;
    }
    if (sim.isBallAloft()) continue;
    for (let j = 0; j < n; j++) {
      const rt = sim.rts[(j + tick) % n];
      const u = rt.unit;
      if (!sim.isActive(u) || tick < rt.kickLockUntil) continue;
      if (u.actionState === 'hitstun' || (u.actionState === 'dodge' && u.invulnTimer > 0)) continue;
      const reach = pickupReach(sim, rt);
      const dx = b.x - u.x;
      const dy = b.y - u.y;
      if (dx * dx + dy * dy > reach * reach) continue;
      if (resolveBallContact(sim, rt)) return null;
    }
  }
  if (sim.flight.kind === 'shot' && !sim.isFlightLive()) {
    sim.setFlight({ kind: 'loose', kickerId: null, team: null, targetId: null, onTarget: false });
  }
  // Lobs fly without drag so they land exactly on the marked spot.
  const k = b.isLob ? 1 : Math.exp(-BALL_FRICTION * DT);
  b.vx *= k;
  b.vy *= k;
  b.spin *= 0.985;
  if (b.isPowerShot && Math.hypot(b.vx, b.vy) < 420) {
    b.isPowerShot = false;
    b.powerShotTeam = null;
  }
  return null;
}

// ---------------------------------------------------------------- units

export function maxSpeed(sim: Sim, rt: UnitRt): number {
  const u = rt.unit;
  let v = rt.stats.moveSpeed * (0.97 + 0.03 * sim.form(rt));
  if (sim.state.ball.carrierId === u.id) {
    const secure = 0.5 * rt.stats.ballControl + 0.5 * (rt.profile.effectiveMechanics / 115);
    v *= clamp(0.63 + 0.21 * secure, 0.63, 0.88);
  }
  if (u.slowTimer > 0) v *= 0.58;
  if (u.buffTimer > 0) v *= 1.17;
  if (u.actionState === 'attack_windup') v *= 0.62;
  else if (u.actionState === 'attack_active') v *= 0.7;
  else if (u.actionState === 'attack_recovery') v *= 0.4;
  return v;
}

/** Steering, knockback friction and position integration for one unit. */
export function moveUnit(sim: Sim, rt: UnitRt): void {
  const u = rt.unit;
  if (!sim.isActive(u)) {
    if (u.actionState === 'knocked_down') {
      u.vx *= 0.92;
      u.vy *= 0.92;
      u.x += u.vx * DT;
      u.y += u.vy * DT;
      clampUnit(sim, rt);
    }
    return;
  }

  if (u.actionState === 'hitstun') {
    const k = Math.exp(-3.6 * DT);
    u.vx *= k;
    u.vy *= k;
  } else if (u.actionState === 'dodge') {
    const v = rt.stats.moveSpeed * 2.1;
    u.vx = rt.dodgeDx * v;
    u.vy = rt.dodgeDy * v;
  } else if (u.actionState === 'skill') {
    u.vx = rt.skillDx;
    u.vy = rt.skillDy;
  } else {
    let dx = u.intentTargetX - u.x;
    let dy = u.intentTargetY - u.y;
    const d = Math.hypot(dx, dy);
    let want = maxSpeed(sim, rt) * rt.speedFactor;
    if (d < 4) want = 0;
    else if (rt.arrive && d < 55) want *= Math.max(0.15, d / 55);
    if (d > 0.001) {
      dx /= d;
      dy /= d;
    }
    let tvx = dx * want;
    let tvy = dy * want;
    // Anti-clump: teammates steer around each other.
    for (const o of sim.rts) {
      if (o === rt || o.unit.team !== u.team || !sim.isActive(o.unit)) continue;
      const ox = u.x - o.unit.x;
      const oy = u.y - o.unit.y;
      const od = Math.hypot(ox, oy);
      if (od < 78 && od > 0.01) {
        const push = (1 - od / 78) * 130;
        tvx += (ox / od) * push;
        tvy += (oy / od) * push;
      }
    }
    const ax = tvx - u.vx;
    const ay = tvy - u.vy;
    const a = Math.hypot(ax, ay);
    const diving = u.aiIntent === 'GOAL_GUARD' && sim.flight.kind === 'shot' ? 1.5 : 1;
    const maxDv = (1050 + 700 * (rt.profile.effectiveMechanics / 115)) * diving * DT;
    const s = a > maxDv ? maxDv / a : 1;
    u.vx += ax * s;
    u.vy += ay * s;
  }

  u.x += u.vx * DT;
  u.y += u.vy * DT;
  clampUnit(sim, rt);

  const speed = Math.hypot(u.vx, u.vy);
  if (sim.canAct(u)) {
    u.actionState = speed > 18 ? 'move' : 'idle';
    let want = u.facing;
    if (rt.faceBall) want = Math.atan2(sim.state.ball.y - u.y, sim.state.ball.x - u.x);
    else if (speed > 25) want = Math.atan2(u.vy, u.vx);
    u.facing += clamp(angleDiff(u.facing, want), -11 * DT, 11 * DT);
    u.facing = angleDiff(0, u.facing);
  }
  u.animPhase = (u.animPhase + (speed / 90) * DT + 0.4 * DT) % 1;
}

export function clampUnit(sim: Sim, rt: UnitRt): void {
  const u = rt.unit;
  const { fieldWidth: W, fieldHeight: H } = sim.state.rules;
  if (u.x < u.radius) { u.x = u.radius; u.vx = Math.max(0, u.vx); }
  if (u.x > W - u.radius) { u.x = W - u.radius; u.vx = Math.min(0, u.vx); }
  if (u.y < u.radius) { u.y = u.radius; u.vy = Math.max(0, u.vy); }
  if (u.y > H - u.radius) { u.y = H - u.radius; u.vy = Math.min(0, u.vy); }
}

/** Push overlapping bodies apart; heavier characters give less ground. */
export function separateUnits(sim: Sim): void {
  const list = sim.rts;
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    if (!sim.isActive(a.unit) || a.unit.invulnTimer > 0) continue;
    for (let j = i + 1; j < list.length; j++) {
      const b = list[j];
      if (!sim.isActive(b.unit) || b.unit.invulnTimer > 0) continue;
      const dx = b.unit.x - a.unit.x;
      const dy = b.unit.y - a.unit.y;
      const min = a.unit.radius + b.unit.radius;
      const d2 = dx * dx + dy * dy;
      if (d2 >= min * min) continue;
      const d = Math.sqrt(d2);
      const nx = d > 0.01 ? dx / d : 1;
      const ny = d > 0.01 ? dy / d : 0;
      const wa = b.spec.poise + 40;
      const wb = a.spec.poise + 40;
      const push = (min - d) * 0.6;
      a.unit.x -= (nx * push * wa) / (wa + wb);
      a.unit.y -= (ny * push * wa) / (wa + wb);
      b.unit.x += (nx * push * wb) / (wa + wb);
      b.unit.y += (ny * push * wb) / (wa + wb);
      clampUnit(sim, a);
      clampUnit(sim, b);
    }
  }
}

export function nearestEnemy(sim: Sim, team: TeamSide, x: number, y: number): { rt: UnitRt; d: number } | null {
  let best: { rt: UnitRt; d: number } | null = null;
  for (const rt of sim.rts) {
    if (rt.unit.team !== otherTeam(team) || !sim.isActive(rt.unit)) continue;
    const d = Math.hypot(rt.unit.x - x, rt.unit.y - y);
    if (!best || d < best.d) best = { rt, d };
  }
  return best;
}
