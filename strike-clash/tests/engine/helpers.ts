import { MatchSim } from '../../src/engine/matchEngine';
import type { UnitRt } from '../../src/engine/sim';
import { DEFAULT_RULES, SHOWCASE_SCENARIOS, TACTICAL_PRESETS } from '../../src/shared/presets';
import type { CharacterId, MatchConfig, MatchRules, MatchState, TacticalPresetId, TeamSide } from '../../src/shared/types';

export function scenario(id: string): MatchConfig {
  const s = SHOWCASE_SCENARIOS.find((x) => x.id === id);
  if (!s) throw new Error(id);
  return structuredClone(s.config);
}

export function withTactics(base: MatchConfig, a: TacticalPresetId, b: TacticalPresetId): MatchConfig {
  const c = structuredClone(base);
  c.teamA.tactics = { ...TACTICAL_PRESETS[a].tactics };
  c.teamB.tactics = { ...TACTICAL_PRESETS[b].tactics };
  return c;
}

/** A match dropped straight into open play, with every unit parked and the AI switched off. */
export class Lab {
  readonly m: MatchSim;

  constructor(chars: { A: CharacterId[]; B: CharacterId[] }, seed = 7, rules: Partial<MatchRules> = {}) {
    const c = scenario('quad_4v4');
    const size = chars.A.length as 2 | 3 | 4;
    c.rules = { ...DEFAULT_RULES, ...rules, teamSize: size };
    const slot = c.teamA.lineup[0];
    for (const side of ['A', 'B'] as const) {
      const team = side === 'A' ? c.teamA : c.teamB;
      team.lineup = chars[side].map((characterId) => {
        const s = structuredClone({ ...slot, characterId, role: 'auto' as const });
        for (const k of Object.keys(s.player.mastery) as CharacterId[]) s.player.mastery[k] = 90;
        return s;
      });
    }
    this.m = new MatchSim(c, seed);
    this.m.state.phase = 'playing';
    this.m.state.phaseTimer = 0;
    const { fieldWidth: W } = this.m.state.rules;
    this.m.sim.rts.forEach((rt) => {
      // Park everybody along the top wall, out of the way.
      this.place(rt.unit.id, (rt.unit.team === 'A' ? 0.2 : 0.65) * W + rt.unit.slotIndex * 90, 40);
      rt.unit.skillCooldown = 0;
    });
  }

  rt(id: string): UnitRt {
    return this.m.sim.byId.get(id)!;
  }

  u(id: string) {
    return this.rt(id).unit;
  }

  place(id: string, x: number, y: number, facing?: number): void {
    const u = this.u(id);
    Object.assign(u, { x, y, vx: 0, vy: 0, intentTargetX: x, intentTargetY: y });
    if (facing !== undefined) u.facing = facing;
  }

  ball(x: number, y: number, vx = 0, vy = 0): void {
    Object.assign(this.m.state.ball, { x, y, vx, vy, carrierId: null });
  }

  /** Mark the ball as an enemy-owned shot in flight. */
  shotBy(team: TeamSide, kickerId: string, power = false): void {
    const b = this.m.state.ball;
    b.lastTouchTeam = team;
    b.lastTouchUnitId = kickerId;
    b.isPowerShot = power;
    b.powerShotTeam = power ? team : null;
    this.m.sim.lastTouchByTeam[team] = kickerId;
    this.m.sim.setFlight({ kind: 'shot', kickerId, team, targetId: null, onTarget: true });
  }

  /** Advance physics/combat only; no unit makes decisions. */
  run(ticks: number, each?: () => boolean | void): void {
    for (let i = 0; i < ticks; i++) {
      for (const rt of this.m.sim.rts) rt.nextDecisionTick = Infinity;
      this.m.tick();
      if (each?.()) return;
    }
  }
}

export const SEEDS = Array.from({ length: 20 }, (_, i) => 1009 + i * 7919);
export const mean = (v: number[]): number => v.reduce((a, b) => a + b, 0) / v.length;
export const play = (c: MatchConfig, seeds = SEEDS): MatchState[] => seeds.map((s) => new MatchSim(c, s).runToEnd());
