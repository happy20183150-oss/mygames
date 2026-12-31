import { CHARACTERS, CHARACTER_IDS } from '../shared/characters';
import { DEFAULT_RULES, PRESET_PLAYERS, cloneMatchConfig } from '../shared/presets';
import type {
  GoalRecord, MatchConfig, MatchState, PlayerMatchStats, TeamMatchStats, TeamSetup, TeamSide, TeamTactics, UnitState,
} from '../shared/types';
import { coordinate, decide } from './ai';
import { processPendingDodge, resolveAttack, respawn, tickTimers } from './combat';
import { clamp, round1 } from './math';
import { moveUnit, resetBallAir, separateUnits, stepBall } from './physics';
import { deriveStats, evaluatePlayerForCharacter } from './ratings';
import { clearZones, updateCasting, updateZones } from './skills';
import { BALL_RADIUS, DT, Sim, VFX_TTL_TICKS, attackDir, groundedAir, otherTeam } from './sim';
import type { UnitRt } from './sim';
import { tryDirectVolley } from './volley';

export const KICKOFF_SEC = 0.9;
export const GOAL_SEC = 1.6;
export const OT_KICKOFF_SEC = 1.0;
/** Safety valve: golden goal that never comes ends level instead of running forever. */
export const MAX_OVERTIME_SEC = 300;

// ---------------------------------------------------------------- config

const num = (v: number, lo: number, hi: number, fallback: number): number =>
  Number.isFinite(v) ? clamp(v, lo, hi) : fallback;

function normalizeTactics(t: TeamTactics, teamSize: number): TeamTactics {
  const ace = t.aceSlotIndex;
  return {
    preset: t.preset,
    pressHeight: num(t.pressHeight, 0, 100, 50),
    combatAggression: num(t.combatAggression, 0, 100, 50),
    passTendency: num(t.passTendency, 0, 100, 50),
    peelPriority: num(t.peelPriority, 0, 100, 50),
    skillDiscipline: num(t.skillDiscipline, 0, 100, 50),
    aceSlotIndex: ace !== null && Number.isInteger(ace) && ace >= 0 && ace < teamSize ? ace : null,
  };
}

function normalizeTeam(team: TeamSetup, size: number): void {
  // Changing team size in the lab may leave gaps: fill them with unused roster players.
  for (let i = team.lineup.length; i < size; i++) {
    const usedP = new Set(team.lineup.map((s) => s.player.id));
    const usedC = new Set(team.lineup.map((s) => s.characterId));
    const player = PRESET_PLAYERS.find((p) => !usedP.has(p.id)) ?? PRESET_PLAYERS[0];
    const characterId = CHARACTER_IDS.find((c) => !usedC.has(c)) ?? CHARACTER_IDS[0];
    team.lineup.push({ player: structuredClone(player), characterId, role: 'auto' });
  }
  team.lineup.length = size;
  team.tactics = normalizeTactics(team.tactics, size);
}

/** Deep-copy and sanitise a config so any lab input is safe to simulate. */
export function normalizeConfig(input: MatchConfig): MatchConfig {
  const c = cloneMatchConfig(input);
  const r = c.rules;
  const d = DEFAULT_RULES;
  r.teamSize = num(Math.round(r.teamSize), 2, 4, d.teamSize) as 2 | 3 | 4;
  r.matchDurationSec = num(r.matchDurationSec, 1, 3600, d.matchDurationSec);
  r.scoreLimit = Math.round(num(r.scoreLimit, 0, 99, d.scoreLimit));
  r.fieldWidth = num(r.fieldWidth, 600, 3000, d.fieldWidth);
  r.fieldHeight = num(r.fieldHeight, 360, 2000, d.fieldHeight);
  r.goalWidth = num(r.goalWidth, 60, r.fieldHeight - 200, d.goalWidth);
  r.hpScale = num(r.hpScale, 0.1, 10, 1);
  r.knockbackScale = num(r.knockbackScale, 0, 5, 1);
  r.respawnSec = num(r.respawnSec, 0, 60, d.respawnSec);
  r.ballSpeedScale = num(r.ballSpeedScale, 0.3, 3, 1);
  r.skillCooldownScale = num(r.skillCooldownScale, 0.05, 10, 1);
  r.staminaRegenScale = num(r.staminaRegenScale, 0, 10, 1);
  normalizeTeam(c.teamA, r.teamSize);
  normalizeTeam(c.teamB, r.teamSize);
  return c;
}

// ---------------------------------------------------------------- state construction

function emptyTeamStats(): TeamMatchStats {
  return {
    score: 0, possessionSec: 0, possessionPct: 0, shots: 0, shotsOnTarget: 0, volleyShots: 0, volleyGoals: 0,
    passesAttempted: 0, passesCompleted: 0, flyPassesAttempted: 0, flyPassesCompleted: 0, aerialContestsWon: 0, steals: 0, saves: 0,
    damageDealt: 0, knockdownsDealt: 0, perfectDodges: 0, skillsUsed: 0,
  };
}

function createUnitRt(config: MatchConfig, side: TeamSide, slot: number): UnitRt {
  const setup = side === 'A' ? config.teamA : config.teamB;
  const { player, characterId, role } = setup.lineup[slot];
  const spec = CHARACTERS[characterId];
  const profile = evaluatePlayerForCharacter(player, characterId, config.patch);
  const stats = deriveStats(characterId, profile, config.rules, config.patch);
  const unit: UnitState = {
    id: `${side}${slot}`, team: side, slotIndex: slot,
    playerId: player.id, playerName: player.name, playerHandle: player.handle, characterId, role,
    x: 0, y: 0, vx: 0, vy: 0, facing: side === 'A' ? 0 : Math.PI, radius: stats.radius,
    hp: stats.maxHp, maxHp: stats.maxHp, stamina: 100, maxStamina: 100,
    actionState: 'idle', actionTimer: 0, actionDuration: 0,
    attackCooldown: 0, dodgeCooldown: 0,
    // Skills come online shortly after kickoff instead of all at once on frame one.
    skillCooldown: stats.skillCooldownSec * 0.4, skillMaxCooldown: stats.skillCooldownSec,
    invulnTimer: 0, respawnTimer: 0, slowTimer: 0, buffTimer: 0, composure: 0,
    baseOvr: profile.baseOvr, effectiveOvr: profile.effectiveOvr, mastery: profile.characterMastery,
    aiIntent: 'KICKOFF', intentTargetX: 0, intentTargetY: 0, intentTargetUnitId: null, animPhase: 0,
  };
  return {
    unit, player, spec, profile, stats,
    job: 'hold', jobTargetId: null, nextDecisionTick: 0, speedFactor: 1, arrive: true, faceBall: false,
    attackAngle: 0, attackHits: new Set(), attackHitBall: false, ambush: false,
    dodgeDx: 0, dodgeDy: 0, dodgePerfect: false, pendingDodge: null,
    skillDx: 0, skillDy: 0, skillFired: false, skillStole: false,
    lastDamageTick: -9999, stunGuardUntil: 0, kickLockUntil: 0, powerShotReadyTick: 0,
    receivedPassTick: -9999, receivedFromId: null, carryStartTick: 0, rolledFlightId: -1,
    posNoiseX: 0, posNoiseY: 0, posNoiseUntil: 0, lastAttackTick: -9999,
  };
}

function createState(config: MatchConfig, seed: number): MatchState {
  const { teamA, teamB, rules } = config;
  return {
    seed, tick: 0, fixedDt: DT, phase: 'kickoff', phaseTimer: KICKOFF_SEC,
    clockSec: rules.matchDurationSec, elapsedSec: 0, isOvertime: false, rules,
    teamAName: teamA.name, teamAShort: teamA.shortName, teamAColor: teamA.primaryColor, teamATactics: teamA.tactics,
    teamBName: teamB.name, teamBShort: teamB.shortName, teamBColor: teamB.primaryColor, teamBTactics: teamB.tactics,
    scoreA: 0, scoreB: 0, winner: null, units: [],
    ball: {
      x: rules.fieldWidth / 2, y: rules.fieldHeight / 2, vx: 0, vy: 0, ...groundedAir(),
      radius: BALL_RADIUS, spin: 0,
      carrierId: null, lastTouchUnitId: null, lastTouchTeam: null, assistCandidateUnitId: null,
      isPowerShot: false, powerShotTeam: null, trail: [],
    },
    activeZones: [], vfxCues: [], goals: [], lastGoal: null, events: [], playerStats: {},
    teamStats: { A: emptyTeamStats(), B: emptyTeamStats() }, mvpUnitId: null,
  };
}

// ---------------------------------------------------------------- match

/** One self-contained match. Never shares mutable data with any other instance. */
export class MatchSim {
  readonly config: MatchConfig;
  readonly state: MatchState;
  readonly sim: Sim;

  constructor(config: MatchConfig, seed: number = config.seed) {
    this.config = normalizeConfig(config);
    this.config.seed = seed;
    this.state = createState(this.config, seed);
    this.sim = new Sim(this.config, this.state, seed);
    for (const side of ['A', 'B'] as const) {
      for (let i = 0; i < this.config.rules.teamSize; i++) {
        const rt = createUnitRt(this.config, side, i);
        this.sim.rts.push(rt);
        this.sim.byId.set(rt.unit.id, rt);
        this.state.units.push(rt.unit);
        this.state.playerStats[rt.unit.id] = this.emptyPlayerStats(rt);
      }
    }
    this.resetFormation(null);
    this.sim.vfx('whistle', this.state.ball.x, this.state.ball.y);
    this.sim.event('kickoff', `${this.state.teamAShort} vs ${this.state.teamBShort}、試合開始！`);
  }

  private emptyPlayerStats(rt: UnitRt): PlayerMatchStats {
    const u = rt.unit;
    return {
      unitId: u.id, team: u.team, playerHandle: u.playerHandle, playerName: u.playerName,
      characterId: u.characterId, baseOvr: u.baseOvr, mastery: u.mastery, effectiveOvr: u.effectiveOvr,
      goals: 0, assists: 0, shots: 0, shotsOnTarget: 0, volleyShots: 0, volleyGoals: 0,
      passesAttempted: 0, passesCompleted: 0,
      flyPassesAttempted: 0, flyPassesCompleted: 0, aerialContestsWon: 0, steals: 0, saves: 0,
      damageDealt: 0, knockdownsDealt: 0, timesKnockedDown: 0, perfectDodges: 0, skillsUsed: 0,
      possessionSec: 0, mvpScore: 0,
    };
  }

  /** Place both teams for a restart. The team that conceded starts closer to the ball. */
  private resetFormation(advantage: TeamSide | null): void {
    const { sim, state } = this;
    const { fieldWidth: W, fieldHeight: H, teamSize: n } = state.rules;
    clearZones(sim);
    const b = state.ball;
    Object.assign(b, {
      x: W / 2, y: H / 2, vx: 0, vy: 0, ...groundedAir(), spin: 0, carrierId: null, lastTouchUnitId: null,
      lastTouchTeam: null, assistCandidateUnitId: null, isPowerShot: false, powerShotTeam: null, trail: [],
    });
    sim.pendingStrip = null;
    sim.liveShot = null;
    sim.crossCatch = null;
    sim.controlTeam = null;
    sim.lastTouchByTeam = { A: null, B: null };
    sim.setFlight({ kind: 'loose', kickerId: null, team: null, targetId: null, onTarget: false });

    for (const side of ['A', 'B'] as const) {
      const squad = sim.rts.filter((r) => r.unit.team === side);
      // Sweeper deepest, strikers take the kickoff.
      const depth = (rt: UnitRt): number => {
        const role = rt.unit.role === 'auto' ? rt.spec.roleHint : rt.unit.role;
        return { striker: 0, playmaker: 1, enforcer: 2, auto: 2, sweeper: 4 }[role] + rt.unit.slotIndex * 0.01;
      };
      squad.sort((p, q) => depth(p) - depth(q));
      squad.forEach((rt, i) => {
        const u = rt.unit;
        if (u.respawnTimer > 0 || u.hp <= 0) respawn(sim, rt);
        const front = advantage === null ? 95 : advantage === side ? 52 : 165;
        const back = i === 0 ? front : i === n - 1 ? W * 0.38 : W * 0.17;
        const wide = i === 0 || i === n - 1 ? 0 : (i % 2 === 1 ? 1 : -1) * H * 0.22;
        u.x = W / 2 - attackDir(side) * back;
        u.y = H / 2 + wide * attackDir(side);
        u.vx = 0;
        u.vy = 0;
        u.facing = side === 'A' ? 0 : Math.PI;
        u.invulnTimer = 0;
        u.slowTimer = 0;
        u.buffTimer = 0;
        u.attackCooldown = 0;
        u.stamina = Math.min(u.maxStamina, u.stamina + 30);
        u.hp = Math.min(u.maxHp, u.hp + u.maxHp * 0.25);
        sim.setAction(u, 'idle');
        u.aiIntent = 'KICKOFF';
        u.intentTargetX = b.x;
        u.intentTargetY = b.y;
        u.intentTargetUnitId = null;
        rt.pendingDodge = null;
        rt.kickLockUntil = 0;
        rt.job = 'hold';
        rt.jobTargetId = null;
        // Whistle reaction: sharper players move first.
        rt.nextDecisionTick = 0;
      });
    }
    sim.jobsDirty = true;
  }

  updateTactics(team: TeamSide, partial: Partial<TeamTactics>): void {
    const { state, config, sim } = this;
    const current = sim.tactics(team);
    const defined = Object.fromEntries(Object.entries(partial).filter(([, v]) => v !== undefined));
    const next = normalizeTactics({ ...current, ...defined }, config.rules.teamSize);
    if (team === 'A') {
      state.teamATactics = next;
      config.teamA.tactics = next;
    } else {
      state.teamBTactics = next;
      config.teamB.tactics = next;
    }
    sim.jobsDirty = true;
    for (const rt of sim.rts) if (rt.unit.team === team) rt.nextDecisionTick = state.tick + 1;
    const parts: string[] = [];
    const show = (label: string, a: number, b: number): void => {
      if (a !== b) parts.push(`${label}${b > a ? '↑' : '↓'}${Math.round(b)}`);
    };
    show('プレス', current.pressHeight, next.pressHeight);
    show('格闘', current.combatAggression, next.combatAggression);
    show('パス', current.passTendency, next.passTendency);
    show('護衛', current.peelPriority, next.peelPriority);
    show('スキル温存', current.skillDiscipline, next.skillDiscipline);
    if (current.aceSlotIndex !== next.aceSlotIndex) {
      const ace = next.aceSlotIndex === null ? null : sim.byId.get(`${team}${next.aceSlotIndex}`);
      parts.push(ace ? `エース=${ace.unit.playerHandle}` : 'エース指定解除');
    }
    sim.event(
      'tactics_change',
      `${sim.shortName(team)}ベンチが動いた！戦術変更（${parts.length ? parts.join('・') : '指示を再確認'}）`,
      { team },
    );
  }

  tick(): void {
    const { state, sim } = this;
    if (state.phase === 'finished') return;
    state.tick++;
    if (state.vfxCues.length > 0) {
      state.vfxCues = state.vfxCues.filter((v) => state.tick - v.tick <= VFX_TTL_TICKS);
    }
    if (state.phase === 'playing') {
      this.tickPlay();
      return;
    }

    state.phaseTimer = Math.max(0, state.phaseTimer - DT);
    if (state.phase === 'goal_scored') {
      for (const rt of sim.rts) {
        tickTimers(sim, rt);
        rt.speedFactor = 0.35;
        moveUnit(sim, rt);
      }
      // Ball settles in the net.
      state.ball.vx *= 0.8;
      state.ball.vy *= 0.8;
    }
    if (state.phaseTimer > 1e-9) return;
    state.phaseTimer = 0;
    if (state.phase === 'goal_scored') this.afterGoal();
    else {
      state.phase = 'playing';
      sim.jobsDirty = true;
      for (const rt of sim.rts) {
        rt.nextDecisionTick = state.tick + sim.rng.next() * rt.profile.reactionIntervalTicks;
      }
      sim.vfx('whistle', state.ball.x, state.ball.y);
    }
  }

  private tickPlay(): void {
    const { state, sim } = this;
    state.elapsedSec += DT;
    state.clockSec = state.isOvertime ? state.clockSec + DT : Math.max(0, state.clockSec - DT);

    if (sim.jobsDirty || state.tick % 10 === 0) {
      sim.jobsDirty = false;
      coordinate(sim);
    }

    // Alternate processing order every tick so neither side owns simultaneous actions.
    const n = sim.rts.length;
    const flip = state.tick % 2 === 1;
    const at = (i: number): UnitRt => sim.rts[flip ? n - 1 - i : i];

    for (let i = 0; i < n; i++) tickTimers(sim, at(i));
    for (let i = 0; i < n; i++) {
      const rt = at(i);
      processPendingDodge(sim, rt);
      if (state.tick >= rt.nextDecisionTick) {
        rt.nextDecisionTick = state.tick + rt.profile.reactionIntervalTicks;
        decide(sim, rt);
      }
    }
    for (let i = 0; i < n; i++) moveUnit(sim, at(i));
    separateUnits(sim);
    for (let i = 0; i < n; i++) {
      resolveAttack(sim, at(i));
      updateCasting(sim, at(i));
    }
    const scored = stepBall(sim);
    if (scored) {
      this.onGoal(scored);
      return;
    }
    tryDirectVolley(sim);
    updateZones(sim);
    this.trackPossession();
    if (state.tick % 15 === 0) this.updateMvp();

    if (!state.isOvertime && state.clockSec <= 1e-9) {
      state.clockSec = 0;
      this.onTimeUp();
    } else if (state.isOvertime && state.clockSec >= MAX_OVERTIME_SEC) {
      this.finish();
    }
  }

  private trackPossession(): void {
    const { state, sim } = this;
    const c = sim.carrier();
    const team = c ? c.unit.team : sim.flight.kind === 'pass' ? sim.flight.team : null;
    if (c) sim.stat(c.unit.id).possessionSec += DT;
    if (!team) return;
    const { A, B } = state.teamStats;
    state.teamStats[team].possessionSec += DT;
    const total = A.possessionSec + B.possessionSec;
    A.possessionPct = round1((A.possessionSec / total) * 100);
    B.possessionPct = round1(100 - A.possessionPct);
  }

  private onGoal(team: TeamSide): void {
    const { state, sim } = this;
    const b = state.ball;
    const scorerId =
      sim.lastTouchByTeam[team] ??
      // Pure own goal with no attacking touch: credit the closest attacker.
      sim.rts
        .filter((r) => r.unit.team === team)
        .sort((p, q) => Math.hypot(p.unit.x - b.x, p.unit.y - b.y) - Math.hypot(q.unit.x - b.x, q.unit.y - b.y))[0]
        .unit.id;
    const scorer = sim.byId.get(scorerId)!;
    const st = sim.stat(scorerId);
    const ts = sim.teamStat(team);
    const isVolley = Boolean(sim.liveShot?.kickerId === scorerId && sim.liveShot.isVolley);
    if (sim.liveShot?.kickerId === scorerId) {
      if (!sim.liveShot.onTarget) {
        st.shotsOnTarget++;
        ts.shotsOnTarget++;
      }
    } else {
      // Walk-ins, strikes and deflections count as a shot on target too.
      st.shots++;
      st.shotsOnTarget++;
      ts.shots++;
      ts.shotsOnTarget++;
    }

    const cand = b.assistCandidateUnitId;
    const assister =
      cand && cand !== scorerId && b.lastTouchTeam === team && state.tick - sim.assistTick < 60 * 8
        ? sim.byId.get(cand)
        : undefined;
    const valid = assister && assister.unit.team === team ? assister : null;

    st.goals++;
    if (team === 'A') state.scoreA++;
    else state.scoreB++;
    ts.score++;
    if (isVolley) {
      st.volleyGoals++;
      ts.volleyGoals++;
    }
    if (valid) sim.stat(valid.unit.id).assists++;

    for (const rt of sim.rts) sim.shiftComposure(rt, rt.unit.team === team ? 0.12 : -0.14);
    sim.shiftComposure(scorer, 0.18);

    const goal: GoalRecord = {
      id: state.goals.length + 1, tick: state.tick, clockText: sim.clockText(), team,
      scorerUnitId: scorerId, scorerHandle: scorer.unit.playerHandle, scorerCharacterId: scorer.unit.characterId,
      assisterUnitId: valid?.unit.id ?? null, assisterHandle: valid?.unit.playerHandle ?? null,
      isPowerShot: b.isPowerShot, isVolley, isOvertime: state.isOvertime,
    };
    state.goals.push(goal);
    state.lastGoal = goal;
    b.assistCandidateUnitId = null;
    const score = `${state.scoreA}-${state.scoreB}`;
    const lead = state.isOvertime ? 'ゴールデンゴール！' : 'ゴォォール！';
    const by = valid ? `${valid.unit.playerHandle}のアシストから` : '';
    const how = isVolley ? 'ダイレクトボレー炸裂！' : goal.isPowerShot ? '豪快パワーシュート炸裂' : 'ネットを揺らした';
    sim.event('goal', `${lead}${by}${goal.scorerHandle}が${how}！（${score}）`, {
      team, actorUnitId: scorerId, targetUnitId: valid?.unit.id,
    });
    sim.vfx('goal', b.x, b.y, {
      team, characterId: scorer.unit.characterId, intensity: 1.5, label: 'GOAL!!',
    });
    b.carrierId = null;
    resetBallAir(sim);
    state.phase = 'goal_scored';
    state.phaseTimer = GOAL_SEC;
    for (const rt of sim.rts) {
      rt.pendingDodge = null;
      if (sim.isActive(rt.unit)) sim.setAction(rt.unit, 'idle');
      if (rt.unit.team === team && rt !== scorer) {
        rt.unit.intentTargetX = scorer.unit.x;
        rt.unit.intentTargetY = scorer.unit.y;
      } else {
        rt.unit.intentTargetX = rt.unit.x;
        rt.unit.intentTargetY = rt.unit.y;
      }
    }
    this.updateMvp();
  }

  private afterGoal(): void {
    const { state } = this;
    const limit = state.rules.scoreLimit;
    const reached = limit > 0 && Math.max(state.scoreA, state.scoreB) >= limit;
    if (state.isOvertime || reached) {
      this.finish();
      return;
    }
    if (state.clockSec <= 1e-9) {
      this.onTimeUp();
      return;
    }
    this.resetFormation(otherTeam(state.lastGoal!.team));
    state.phase = 'kickoff';
    state.phaseTimer = KICKOFF_SEC;
  }

  private onTimeUp(): void {
    const { state, sim } = this;
    if (state.scoreA !== state.scoreB || state.rules.overtimeMode !== 'golden_goal') {
      this.finish();
      return;
    }
    state.isOvertime = true;
    state.clockSec = 0;
    this.resetFormation(null);
    state.phase = 'overtime_kickoff';
    state.phaseTimer = OT_KICKOFF_SEC;
    sim.vfx('whistle', state.ball.x, state.ball.y, { label: 'OVERTIME' });
    sim.event('overtime', '同点のまま延長戦へ！次の1点がすべてを決めるゴールデンゴール！');
  }

  private finish(): void {
    const { state, sim } = this;
    state.phase = 'finished';
    state.phaseTimer = 0;
    state.winner = state.scoreA === state.scoreB ? 'draw' : state.scoreA > state.scoreB ? 'A' : 'B';
    state.ball.vx = 0;
    state.ball.vy = 0;
    resetBallAir(sim);
    this.updateMvp();
    sim.vfx('whistle', state.rules.fieldWidth / 2, state.rules.fieldHeight / 2, { label: 'FINISH' });
    const mvp = state.mvpUnitId ? sim.byId.get(state.mvpUnitId)!.unit.playerHandle : '-';
    const text =
      state.winner === 'draw'
        ? `試合終了！${state.scoreA}-${state.scoreB}の引き分け！MVPは${mvp}！`
        : `試合終了！${state.scoreA}-${state.scoreB}で${state.winner === 'A' ? state.teamAName : state.teamBName}の勝利！MVPは${mvp}！`;
    sim.event('match_end', text, state.winner === 'draw' ? {} : { team: state.winner });
  }

  private updateMvp(): void {
    const { state } = this;
    let best: PlayerMatchStats | null = null;
    for (const u of state.units) {
      const p = state.playerStats[u.id];
      const won = state.winner === u.team ? 1.5 : 0;
      p.mvpScore = round1(
        p.goals * 10 + p.volleyGoals * 2 + p.assists * 6 + p.saves * 3.2 + p.steals * 1.4 + p.aerialContestsWon * 2.5 +
          p.knockdownsDealt * 2.6 +
          p.shotsOnTarget * 0.8 + p.passesCompleted * 0.18 + p.damageDealt * 0.012 + p.perfectDodges * 0.8 -
          p.timesKnockedDown * 0.8 + won,
      );
      if (!best || p.mvpScore > best.mvpScore) best = p;
    }
    state.mvpUnitId = best && best.mvpScore > 0 ? best.unitId : null;
  }

  runToEnd(): MatchState {
    const { rules } = this.state;
    const goals = rules.scoreLimit > 0 ? rules.scoreLimit * 2 : 400;
    const cap = Math.ceil((rules.matchDurationSec + MAX_OVERTIME_SEC + (goals + 4) * 3) * 60);
    for (let i = 0; i < cap && this.state.phase !== 'finished'; i++) this.tick();
    if (this.state.phase !== 'finished') this.finish();
    return this.state;
  }
}

/** Immutable copy for consumers: later ticks never mutate a snapshot already handed out. */
export function snapshotState(s: MatchState): MatchState {
  const playerStats: MatchState['playerStats'] = {};
  for (const id in s.playerStats) playerStats[id] = { ...s.playerStats[id] };
  return {
    ...s,
    rules: { ...s.rules },
    teamATactics: { ...s.teamATactics },
    teamBTactics: { ...s.teamBTactics },
    units: s.units.map((u) => ({ ...u })),
    ball: { ...s.ball, trail: s.ball.trail.map((p) => ({ ...p })) },
    activeZones: s.activeZones.map((z) => ({ ...z })),
    vfxCues: s.vfxCues.slice(),
    goals: s.goals.slice(),
    events: s.events.slice(),
    playerStats,
    teamStats: { A: { ...s.teamStats.A }, B: { ...s.teamStats.B } },
  };
}
