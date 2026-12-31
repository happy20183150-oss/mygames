import { FIXED_DT } from '../shared/api';
import { CHARACTERS } from '../shared/characters';
import type {
  ActiveZone,
  BallState,
  CharacterSpec,
  EffectiveProfile,
  MatchConfig,
  MatchEvent,
  MatchEventKind,
  MatchState,
  PlayerMatchStats,
  ProPlayer,
  TeamMatchStats,
  TeamSide,
  TeamTactics,
  UnitState,
  VfxCue,
} from '../shared/types';
import { clamp } from './math';
import type { DerivedStats } from './ratings';
import { Rng } from './rng';

export const DT = FIXED_DT;
export const BALL_RADIUS = 10;
export const BALL_FRICTION = 0.55;
export const CORNER_CUT = 62;
export const MAX_EVENTS = 80;
export const VFX_TTL_TICKS = 48;
/** Downward acceleration of a lofted ball (units/s^2). */
export const GRAVITY = 640;
/** Above this altitude a lob clears ground units, barriers and strikes. */
export const AIRBORNE_HEIGHT = 18;
/** Units this close to the touchdown point take part in the catch. */
export const AERIAL_CONTEST_RADIUS = 56;
/** A lob above this altitude passes over the goal mouth and hits the crossbar. */
export const CROSSBAR_HEIGHT = 42;
/** Furthest distance from goal a cross can be struck first time. */
export const VOLLEY_RANGE = 390;
/** Pace of a clean volley relative to a normal shot (1.08 scuffed .. 1.28 perfect). */
export const VOLLEY_SPEED = 1.18;

type BallAir = Pick<
  BallState,
  | 'z' | 'vz' | 'isLob' | 'landingX' | 'landingY' | 'landingRadius' | 'timeToLandSec' | 'lobTotalSec'
  | 'lobOriginX' | 'lobOriginY'
>;

/** Vertical state of a ball that is on the turf. */
export const groundedAir = (): BallAir => ({
  z: 0, vz: 0, isLob: false, landingX: null, landingY: null, landingRadius: AERIAL_CONTEST_RADIUS,
  timeToLandSec: 0, lobTotalSec: 0, lobOriginX: null, lobOriginY: null,
});

export const otherTeam = (t: TeamSide): TeamSide => (t === 'A' ? 'B' : 'A');
/** Attack direction on the x axis: A plays left to right. */
export const attackDir = (t: TeamSide): number => (t === 'A' ? 1 : -1);
export const secToTicks = (s: number): number => Math.round(s * 60);

export type Job =
  | 'carrier'
  | 'run'
  | 'peel'
  | 'press'
  | 'intercept'
  | 'guard'
  | 'brawl'
  | 'chase'
  | 'aerial'
  | 'hold';

export type TeamPhase = 'attack_possession' | 'defend_possession' | 'contested_loose';

/** What a loose ball is currently doing. */
export interface BallFlight {
  id: number;
  kind: 'pass' | 'shot' | 'loose';
  kickerId: string | null;
  team: TeamSide | null;
  targetId: string | null;
  onTarget: boolean;
  startTick: number;
  /** Lofted fly pass; settled by the touchdown contest instead of ground contact. */
  isLob?: boolean;
  /** Delivery quality of a fly pass (0.1..1): how cleanly it can be met first time. */
  crossQuality?: number;
  /** Shot struck first time off a team-mate's fly pass. */
  isVolley?: boolean;
  /** Strike quality of a volley (0..1): the cleaner the hit, the later the keeper reads it. */
  volleyQuality?: number;
}

/** A team-mate's fly pass that was just caught, still hot enough to be struck first time. */
export interface CrossCatch {
  winner: UnitRt;
  kickerId: string;
  crossQuality: number;
  /** An opponent was inside the landing circle at touchdown. */
  contested: boolean;
}

/** Private per-unit runtime that is not part of the public contract. */
export interface UnitRt {
  unit: UnitState;
  player: ProPlayer;
  spec: CharacterSpec;
  profile: EffectiveProfile;
  stats: DerivedStats;
  job: Job;
  jobTargetId: string | null;
  nextDecisionTick: number;
  speedFactor: number;
  arrive: boolean;
  faceBall: boolean;
  attackAngle: number;
  attackHits: Set<string>;
  attackHitBall: boolean;
  ambush: boolean;
  dodgeDx: number;
  dodgeDy: number;
  dodgePerfect: boolean;
  pendingDodge: { atTick: number; attackerId: string } | null;
  skillDx: number;
  skillDy: number;
  skillFired: boolean;
  skillStole: boolean;
  lastDamageTick: number;
  stunGuardUntil: number;
  kickLockUntil: number;
  powerShotReadyTick: number;
  receivedPassTick: number;
  receivedFromId: string | null;
  carryStartTick: number;
  rolledFlightId: number;
  posNoiseX: number;
  posNoiseY: number;
  posNoiseUntil: number;
  lastAttackTick: number;
}

export interface ZoneRt {
  hitTicks: Map<string, number>;
  power: number;
}

export function formatClock(sec: number): string {
  const s = Math.max(0, Math.ceil(sec - 1e-6));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Mutable simulation context shared by physics, combat, skills and AI. */
export class Sim {
  readonly rng: Rng;
  readonly rts: UnitRt[] = [];
  readonly byId = new Map<string, UnitRt>();
  readonly zoneRt = new Map<string, ZoneRt>();
  flight: BallFlight = {
    id: 0, kind: 'loose', kickerId: null, team: null, targetId: null, onTarget: false, startTick: 0, isLob: false,
  };
  /** Unit that knocked the ball away from a carrier, credited if its team then collects it. */
  pendingStrip: { unitId: string; team: TeamSide; tick: number } | null = null;
  /** Last unit of each team that touched the ball (attributes deflected / own goals). */
  lastTouchByTeam: { A: string | null; B: string | null } = { A: null, B: null };
  /** Latest shot already counted in stats; survives parries and slow rolls until someone controls the ball. */
  liveShot: { kickerId: string; onTarget: boolean; isVolley?: boolean } | null = null;
  /** Set by the touchdown on the tick a cross is caught; consumed right after the ball step. */
  crossCatch: CrossCatch | null = null;
  assistTick = -9999;
  /** Team that last had controlled possession. */
  controlTeam: TeamSide | null = null;
  goalScoredThisTick: TeamSide | null = null;
  jobsDirty = true;
  private nextEventId = 1;
  private nextVfxId = 1;
  private nextZoneId = 1;
  private nextFlightId = 1;

  constructor(readonly config: MatchConfig, readonly state: MatchState, seed: number) {
    this.rng = new Rng(seed);
  }

  get cy(): number {
    return this.state.rules.fieldHeight / 2;
  }

  goalX(attacking: TeamSide): number {
    return attacking === 'A' ? this.state.rules.fieldWidth : 0;
  }

  ownGoalX(team: TeamSide): number {
    return team === 'A' ? 0 : this.state.rules.fieldWidth;
  }

  tactics(team: TeamSide): TeamTactics {
    return team === 'A' ? this.state.teamATactics : this.state.teamBTactics;
  }

  shortName(team: TeamSide): string {
    return team === 'A' ? this.state.teamAShort : this.state.teamBShort;
  }

  stat(id: string): PlayerMatchStats {
    return this.state.playerStats[id];
  }

  teamStat(team: TeamSide): TeamMatchStats {
    return this.state.teamStats[team];
  }

  carrier(): UnitRt | null {
    const id = this.state.ball.carrierId;
    return id ? (this.byId.get(id) ?? null) : null;
  }

  isActive(u: UnitState): boolean {
    return u.actionState !== 'knocked_down' && u.actionState !== 'respawning';
  }

  canAct(u: UnitState): boolean {
    return u.actionState === 'idle' || u.actionState === 'move';
  }

  enemiesOf(team: TeamSide): UnitRt[] {
    return this.rts.filter((r) => r.unit.team !== team && this.isActive(r.unit));
  }

  alliesOf(rt: UnitRt): UnitRt[] {
    return this.rts.filter((r) => r !== rt && r.unit.team === rt.unit.team && this.isActive(r.unit));
  }

  aceId(team: TeamSide): string | null {
    const slot = this.tactics(team).aceSlotIndex;
    return slot === null ? null : `${team}${slot}`;
  }

  /** True when the match is on the line for this team (overtime, or trailing late). */
  isClutchMoment(team: TeamSide): boolean {
    const s = this.state;
    if (s.isOvertime) return true;
    const diff = team === 'A' ? s.scoreA - s.scoreB : s.scoreB - s.scoreA;
    return diff < 0 || (diff === 0 && s.clockSec < 30);
  }

  /** Multiplier (~0.7..1.4) from composure and clutch mentality. */
  form(rt: UnitRt): number {
    let f = 1 + 0.14 * rt.unit.composure;
    if (this.isClutchMoment(rt.unit.team)) {
      const trait = rt.player.trait === 'clutch' ? 0.025 : rt.player.trait === 'calm' ? 0.01 : 0;
      f += clamp((rt.profile.effectiveMental - 70) / 100, -0.3, 0.45) * 0.7 + trait;
    }
    return f;
  }

  shiftComposure(rt: UnitRt, delta: number): void {
    // Strong mental players shrug off setbacks.
    const scale = delta < 0 ? 1.9 - 1.5 * (rt.profile.effectiveMental / 115) : 1;
    rt.unit.composure = clamp(rt.unit.composure + delta * scale, -1, 1);
  }

  clockText(): string {
    const s = this.state;
    return s.isOvertime ? `OT ${formatClock(s.clockSec)}` : formatClock(s.clockSec);
  }

  event(kind: MatchEventKind, text: string, extra: Partial<MatchEvent> = {}): void {
    const ev = this.state.events;
    ev.push({
      id: this.nextEventId++,
      tick: this.state.tick,
      clockText: this.clockText(),
      kind,
      text,
      ...extra,
    });
    if (ev.length > MAX_EVENTS) ev.splice(0, ev.length - MAX_EVENTS);
  }

  vfx(kind: VfxCue['kind'], x: number, y: number, extra: Partial<VfxCue> = {}): void {
    this.state.vfxCues.push({ id: this.nextVfxId++, tick: this.state.tick, kind, x, y, ...extra });
  }

  addZone(zone: Omit<ActiveZone, 'id'>, power: number): ActiveZone {
    const z: ActiveZone = { id: `z${this.nextZoneId++}`, ...zone };
    this.state.activeZones.push(z);
    this.zoneRt.set(z.id, { hitTicks: new Map(), power });
    return z;
  }

  setFlight(f: Omit<BallFlight, 'id' | 'startTick'>): void {
    this.flight = { id: this.nextFlightId++, startTick: this.state.tick, isLob: false, ...f };
    this.jobsDirty = true;
  }

  /** A kick only shapes play while it is really travelling; a ball rolling to rest is up for grabs. */
  isFlightLive(): boolean {
    if (this.state.ball.isLob) return true;
    const f = this.flight;
    if (f.kind === 'loose' || this.state.ball.carrierId !== null) return false;
    return Math.hypot(this.state.ball.vx, this.state.ball.vy) > (f.kind === 'shot' ? 240 : 150);
  }

  /**
   * Is a lob out of reach of everything on the ground? The final drop below AIRBORNE_HEIGHT stays
   * protected too, otherwise a body under the ball would bypass the touchdown HP contest.
   */
  isBallAloft(): boolean {
    const b = this.state.ball;
    return b.isLob && (b.z > AIRBORNE_HEIGHT || b.vz <= 0);
  }

  matchup(attacker: UnitRt, defender: UnitRt): number {
    return CHARACTERS[attacker.unit.characterId].matchups[defender.unit.characterId];
  }

  setAction(u: UnitState, state: UnitState['actionState'], duration = 0): void {
    u.actionState = state;
    u.actionTimer = duration;
    u.actionDuration = duration;
  }
}
