import { planShot } from './ai';
import { clamp, dist, smoothstep } from './math';
import { computeVolleyQuality, kickVolleyShot, volleySkill } from './physics';
import { VOLLEY_RANGE } from './sim';
import type { Sim } from './sim';

/** Shallowest usable angle: cosine between the line to the goal centre and the pitch axis. */
export const VOLLEY_MIN_COS = 0.36;
export const VOLLEY_MIN_EV = 0.3;
export const VOLLEY_MIN_QUALITY = 0.34;
export const VOLLEY_STAMINA = 18;

/**
 * Runs right after the ball step. If a cross was caught this tick by somebody good enough, in the
 * right place, with a sight of goal, they may hit it first time; otherwise the catch stays a trap.
 * Lives apart from physics because it needs the AI's shot planner.
 */
export function tryDirectVolley(sim: Sim): boolean {
  const hit = sim.crossCatch;
  sim.crossCatch = null;
  if (!hit) return false;
  const { winner, kickerId, crossQuality, contested } = hit;
  const { unit } = winner;
  const b = sim.state.ball;
  if (b.carrierId !== unit.id || !sim.canAct(unit) || unit.stamina < VOLLEY_STAMINA) return false;

  const gx = sim.goalX(unit.team);
  const dGoal = dist(b, { x: gx, y: sim.cy });
  if (dGoal > VOLLEY_RANGE || Math.abs(gx - b.x) / Math.max(dGoal, 1) < VOLLEY_MIN_COS) return false;
  const quality = computeVolleyQuality(sim, winner, crossQuality, contested);
  if (quality < VOLLEY_MIN_QUALITY) return false;
  const shot = planShot(sim, winner, b, false, 5, true);
  if (shot.ev < VOLLEY_MIN_EV) return false;

  const ace = sim.aceId(unit.team) === unit.id ? 1.15 : 1;
  // Steep on purpose: mediocre deliveries and marked finishers mostly settle for a trap, and a poor
  // striker of the ball does not trust themselves even when the cross is perfect.
  const nerve = smoothstep(0.5, 0.75, volleySkill(sim, winner));
  const chance = clamp((quality - 0.32) * 4.2 * (0.48 + 0.78 * shot.ev) * nerve * ace, 0, 0.78);
  if (!sim.rng.chance(chance)) return false;
  kickVolleyShot(sim, winner, shot.aimY, quality, kickerId);
  return true;
}
