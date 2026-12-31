import { describe, expect, it } from 'vitest';
import { coordinate, decide, teamPhase } from '../../src/engine/ai';
import { startAttack } from '../../src/engine/combat';
import {
  computeVolleyQuality, gainControl, kickFlyPass, kickPass, kickVolleyShot, touchBall,
} from '../../src/engine/physics';
import {
  AERIAL_CONTEST_RADIUS, AIRBORNE_HEIGHT, GRAVITY, attackDir,
} from '../../src/engine/sim';
import { castSkill } from '../../src/engine/skills';
import type { CharacterId, TeamSide } from '../../src/shared/types';
import { Lab, SEEDS, mean, play, scenario } from './helpers';

const KICK = { x: 300, y: 390 };
const TARGET = { x: 800, y: 390 };

function lab4(seed = 7, b: CharacterId[] = ['garo', 'terra', 'kaze', 'pulse']): Lab {
  return new Lab({ A: ['pulse', 'garo', 'terra', 'kaze'], B: b }, seed);
}

/** A0 lofts the ball toward A1, who is then parked again so the test decides who is in the circle. */
function lob(lab: Lab): { x: number; y: number } {
  lab.place('A0', KICK.x, KICK.y, 0);
  lab.ball(KICK.x + 25, KICK.y);
  gainControl(lab.m.sim, lab.rt('A0'));
  lab.place('A1', TARGET.x, TARGET.y, Math.PI);
  kickFlyPass(lab.m.sim, lab.rt('A0'), lab.rt('A1'));
  lab.place('A1', 200, 720);
  const b = lab.m.state.ball;
  return { x: b.landingX!, y: b.landingY! };
}

/** Stand a unit inside (or next to) the landing circle with a given HP. */
function stand(lab: Lab, id: string, at: { x: number; y: number }, dx: number, hp: number, dy = 0): void {
  lab.place(id, at.x + dx, at.y + dy, dx > 0 ? Math.PI : 0);
  lab.u(id).hp = hp;
  lab.rt(id).lastDamageTick = lab.m.state.tick; // no regeneration during the test
}

function land(lab: Lab, each?: () => void): void {
  lab.run(120, () => {
    each?.();
    return !lab.m.state.ball.isLob;
  });
  expect(lab.m.state.ball).toMatchObject({
    isLob: false, z: 0, vz: 0, landingX: null, landingY: null, timeToLandSec: 0, lobTotalSec: 0,
    lobOriginX: null, lobOriginY: null, landingRadius: AERIAL_CONTEST_RADIUS,
  });
}

describe('fly pass flight', () => {
  it('announces the drop zone and lands exactly there, exactly on time', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const lab = lab4(seed);
      const at = lob(lab);
      const { ball, playerStats, teamStats, events, vfxCues, rules } = lab.m.state;
      const T = ball.lobTotalSec;
      expect(ball).toMatchObject({ isLob: true, z: 1, timeToLandSec: T, landingRadius: 56, carrierId: null });
      expect(ball.lobOriginX).toBeCloseTo(ball.x, 6);
      expect(ball.vz).toBeCloseTo(0.5 * GRAVITY * T, -1);
      expect(at.x).toBeGreaterThanOrEqual(60);
      expect(at.x).toBeLessThanOrEqual(rules.fieldWidth - 60);
      expect(at.y).toBeGreaterThanOrEqual(55);
      expect(at.y).toBeLessThanOrEqual(rules.fieldHeight - 55);
      expect(playerStats.A0).toMatchObject({ passesAttempted: 1, flyPassesAttempted: 1 });
      expect(teamStats.A).toMatchObject({ passesAttempted: 1, flyPassesAttempted: 1 });
      expect(vfxCues.some((v) => v.kind === 'fly_pass')).toBe(true);
      expect(events.at(-1)).toMatchObject({ kind: 'fly_pass', actorUnitId: 'A0' });

      const start = lab.m.state.tick;
      let left = T;
      let peak = 0;
      land(lab, () => {
        if (!ball.isLob) return;
        expect(ball.timeToLandSec).toBeCloseTo(left - 1 / 60, 6);
        expect([ball.landingX, ball.landingY]).toEqual([at.x, at.y]);
        left = ball.timeToLandSec;
        peak = Math.max(peak, ball.z);
      });
      expect(ball.x).toBeCloseTo(at.x, 4);
      expect(ball.y).toBeCloseTo(at.y, 4);
      expect(lab.m.state.tick - start).toBe(Math.ceil(T * 60 - 1e-6));
      expect(peak).toBeGreaterThan(80);
      expect(ball.trail.some((p) => p.z > AIRBORNE_HEIGHT)).toBe(true);
    }
  });

  it('keeps the landing circle inside the pitch when the receiver hugs a corner', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const lab = lab4(seed);
      lab.place('A0', 900, 500, 0);
      gainControl(lab.m.sim, lab.rt('A0'));
      lab.place('A1', 1335, 755);
      Object.assign(lab.u('A1'), { vx: 250, vy: 250 });
      kickFlyPass(lab.m.sim, lab.rt('A0'), lab.rt('A1'));
      expect(lab.m.state.ball.landingX).toBeLessThanOrEqual(1300);
      expect(lab.m.state.ball.landingY).toBeLessThanOrEqual(725);
    }
  });

  it('clears ground defenders and an aegis wall that stop a ground pass', () => {
    const setup = (seed: number): Lab => {
      const lab = lab4(seed);
      lab.place('A0', KICK.x, KICK.y, 0);
      lab.ball(KICK.x + 25, KICK.y);
      gainControl(lab.m.sim, lab.rt('A0'));
      lab.place('A1', TARGET.x, TARGET.y, Math.PI);
      lab.place('B1', 520, KICK.y, Math.PI);
      expect(castSkill(lab.m.sim, lab.rt('B1'), KICK)).toBe(true);
      expect(lab.m.state.activeZones[0].kind).toBe('aegis_wall');
      lab.place('B0', 420, KICK.y);
      lab.place('B2', 600, KICK.y);
      lab.place('B3', 680, KICK.y);
      return lab;
    };
    let groundStopped = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const lab = setup(seed);
      kickFlyPass(lab.m.sim, lab.rt('A0'), lab.rt('A1'));
      const { ball } = lab.m.state;
      const { vx, vy, landingX, landingY } = ball;
      land(lab, () => {
        if (ball.isLob) expect([ball.vx, ball.vy, ball.lastTouchUnitId]).toEqual([vx, vy, 'A0']);
      });
      expect(Math.hypot(ball.x - landingX!, ball.y - landingY!)).toBeLessThan(40); // glued to the catcher at most
      expect(lab.m.state.teamStats.B.steals).toBe(0);

      const g = setup(seed);
      kickPass(g.m.sim, g.rt('A0'), g.rt('A1'));
      g.run(90, () => g.m.state.ball.carrierId !== null);
      if (g.m.state.ball.carrierId !== 'A1') groundStopped++;
    }
    expect(groundStopped).toBeGreaterThanOrEqual(9);
  });

  it('is out of reach for strikes, sonic dashes, meteor slams and gravity', () => {
    const lab = lab4(3, ['garo', 'pulse', 'kaze', 'garo']);
    const at = lob(lab);
    const { ball } = lab.m.state;
    const { vx, vy } = ball;
    lab.run(20);
    expect(ball.z).toBeGreaterThan(AIRBORNE_HEIGHT);
    lab.place('B0', ball.x + 40, ball.y, Math.PI);
    startAttack(lab.m.sim, lab.rt('B0'), Math.PI);
    lab.place('B1', ball.x + 60, ball.y + 120);
    castSkill(lab.m.sim, lab.rt('B1'), ball);
    lab.place('B2', ball.x - 60, ball.y);
    castSkill(lab.m.sim, lab.rt('B2'), { x: ball.x + 200, y: ball.y });
    lab.place('B3', ball.x + 80, ball.y - 40);
    castSkill(lab.m.sim, lab.rt('B3'), ball);
    lab.run(24);
    expect(ball).toMatchObject({ isLob: true, vx, vy, carrierId: null, isPowerShot: false });
    expect([ball.landingX, ball.landingY]).toEqual([at.x, at.y]);
  });

  it('high lobs bounce off the crossbar instead of scoring, on both sides', () => {
    for (const team of ['A', 'B'] as TeamSide[]) {
      const fly = (z: number) => {
        const lab = lab4();
        const dir = attackDir(team);
        const x = team === 'A' ? 1320 : 40;
        lab.ball(x, 390, dir * 420, 0);
        lab.m.sim.setFlight({ kind: 'pass', isLob: true, kickerId: `${team}0`, team, targetId: null, onTarget: false });
        Object.assign(lab.m.state.ball, {
          z, vz: 60, isLob: true, landingX: x + dir * 200, landingY: 390, timeToLandSec: 0.6, lobTotalSec: 0.6,
          lastTouchTeam: team, lastTouchUnitId: `${team}0`,
        });
        lab.run(12);
        return lab.m.state;
      };
      const high = fly(120);
      expect(high.phase).toBe('playing');
      expect([high.scoreA, high.scoreB]).toEqual([0, 0]);
      expect(high.ball.vx * attackDir(team)).toBeLessThan(0);
      expect(high.ball.isLob).toBe(true);
      // The marked drop zone follows the rebound.
      expect(high.ball.landingX).toBeCloseTo(high.ball.x + high.ball.vx * high.ball.timeToLandSec, 4);
      expect(high.vfxCues.some((v) => v.kind === 'wall_bounce')).toBe(true);
    }
  });
});

describe('touchdown', () => {
  it('0 units: drops to a slow loose ball', () => {
    const lab = lab4();
    lob(lab);
    const v = Math.hypot(lab.m.state.ball.vx, lab.m.state.ball.vy);
    land(lab);
    const { ball, teamStats } = lab.m.state;
    expect(ball.carrierId).toBeNull();
    expect(Math.hypot(ball.vx, ball.vy)).toBeCloseTo(v * 0.4, 4);
    expect(lab.m.sim.flight).toMatchObject({ kind: 'loose', isLob: false });
    expect(teamStats.A.flyPassesCompleted + teamStats.B.steals).toBe(0);
  });

  it('1 team-mate: catch counts as a completed fly pass', () => {
    const lab = lab4();
    stand(lab, 'A1', lob(lab), 30, 5);
    land(lab);
    expect(lab.m.state.ball.carrierId).toBe('A1');
    const done = { passesCompleted: 1, flyPassesCompleted: 1 };
    expect(lab.m.state.playerStats.A0).toMatchObject(done);
    expect(lab.m.state.teamStats.A).toMatchObject({ ...done, aerialContestsWon: 0 });
    expect(lab.m.state.ball.assistCandidateUnitId).toBe('A0');
  });

  it('1 opponent: catch is a steal, not a completion; just outside the circle is not a catch', () => {
    const lab = lab4();
    stand(lab, 'B0', lob(lab), -40, 5);
    land(lab);
    expect(lab.m.state.ball.carrierId).toBe('B0');
    expect(lab.m.state.playerStats.B0.steals).toBe(1);
    expect(lab.m.state.teamStats.A).toMatchObject({ passesCompleted: 0, flyPassesCompleted: 0 });

    const out = lab4();
    stand(out, 'B0', lob(out), AERIAL_CONTEST_RADIUS + 3, 100);
    land(out);
    expect(out.m.state.ball.carrierId).toBeNull();
  });

  it.each([['A1', 'B0', 90, 60], ['B0', 'A1', 60, 90]] as const)(
    '2 units: %s beats %s on higher HP even from further away', (win, lose, hpA, hpB) => {
      const lab = lab4();
      const at = lob(lab);
      // The healthier unit stands at the rim, the other one right under the ball.
      stand(lab, 'A1', at, win === 'A1' ? 50 : 4, hpA);
      stand(lab, 'B0', at, win === 'B0' ? -50 : -4, hpB);
      land(lab);
      const s = lab.m.state;
      expect(s.ball.carrierId).toBe(win);
      expect(s.playerStats[win].aerialContestsWon).toBe(1);
      expect(s.playerStats[lose].aerialContestsWon).toBe(0);
      expect(s.playerStats.A0.flyPassesCompleted).toBe(win === 'A1' ? 1 : 0);
      expect(s.playerStats[win].steals).toBe(win === 'B0' ? 1 : 0);
      expect(s.vfxCues.find((v) => v.kind === 'aerial_win')).toMatchObject({ label: 'AIR WIN!', team: win[0] });
      expect(s.events.at(-1)).toMatchObject({ kind: 'aerial_win', actorUnitId: win, targetUnitId: lose });
      expect(s.events.at(-1)!.text).toContain('（HP 90 vs 60）');
      expect(lab.u(win).composure).toBeGreaterThan(0);
      expect(lab.u(lose).composure).toBeLessThan(0);
      // The loser is shoved off the ball.
      expect(lab.u(lose).actionState).toBe('hitstun');
      expect(lab.u(lose).vx * (lose[0] === 'A' ? 1 : -1)).toBeGreaterThan(80);
    },
  );

  it('ties: closest to the centre, then poise, then id', () => {
    const near = lab4();
    let at = lob(near);
    stand(near, 'A1', at, 40, 70);
    stand(near, 'B2', at, -20, 70);
    land(near);
    expect(near.m.state.ball.carrierId).toBe('B2');

    const poise = lab4(7, ['garo', 'terra', 'kaze', 'pulse']);
    at = lob(poise);
    stand(poise, 'B2', at, 0, 70, 45); // kaze
    stand(poise, 'B1', at, 0, 70, -45); // terra
    land(poise);
    expect(poise.m.state.ball.carrierId).toBe('B1');
    expect(poise.m.state.playerStats.B1.aerialContestsWon).toBe(0); // same team: no contest

    const id = lab4(7, ['garo', 'terra', 'kaze', 'pulse']);
    at = lob(id);
    stand(id, 'A1', at, 0, 70, 45); // garo
    stand(id, 'B0', at, 0, 70, -45); // garo
    land(id);
    expect(id.m.state.ball.carrierId).toBe('A1');
  });

  it('3 units: the healthiest wins; the contest names the healthiest opponent', () => {
    const lab = lab4();
    const at = lob(lab);
    stand(lab, 'A1', at, 45, 88);
    stand(lab, 'B0', at, -45, 80);
    stand(lab, 'B2', at, 0, 50, 45);
    land(lab);
    const s = lab.m.state;
    expect(s.ball.carrierId).toBe('A1');
    expect(s.teamStats.A.aerialContestsWon).toBe(1);
    expect(s.teamStats.B.aerialContestsWon).toBe(0);
    expect(s.events.at(-1)).toMatchObject({ kind: 'aerial_win', targetUnitId: 'B0' });
    expect(lab.u('B0').actionState).toBe('hitstun');
    expect(lab.u('B2').actionState).toBe('hitstun');
  });

  it('downed units cannot catch', () => {
    const lab = lab4();
    const at = lob(lab);
    stand(lab, 'A1', at, 40, 20);
    stand(lab, 'B0', at, -40, 100);
    Object.assign(lab.u('B0'), { actionState: 'knocked_down', actionTimer: 5, respawnTimer: 9 });
    land(lab);
    expect(lab.m.state.ball.carrierId).toBe('A1');
    expect(lab.m.state.teamStats.A.aerialContestsWon).toBe(0);
  });
});

describe('fighting for the drop', () => {
  /** B0 starts healthier than A1; optionally A1 strikes first. */
  const duel = (strike: boolean, hpB: number, knockbackScale: number, dxB: number) => {
    const lab = new Lab({ A: ['pulse', 'garo'], B: ['kaze', 'terra'] }, 5, { knockbackScale });
    const at = lob(lab);
    stand(lab, 'A1', at, -25, 100);
    stand(lab, 'B0', at, dxB, hpB);
    // Strike late enough that the victim cannot walk back in.
    lab.run(120, () => lab.m.state.ball.timeToLandSec < 0.45);
    if (strike) {
      startAttack(lab.m.sim, lab.rt('A1'), 0);
      lab.rt('A1').attackAngle = 0;
      lab.rt('B0').pendingDodge = null;
    }
    let inCircle = false;
    land(lab, () => {
      if (lab.m.state.ball.isLob) inCircle = Math.hypot(lab.u('B0').x - at.x, lab.u('B0').y - at.y) <= AERIAL_CONTEST_RADIUS;
    });
    return { carrier: lab.m.state.ball.carrierId, hpB: lab.u('B0').hp, inCircle, contests: lab.m.state.teamStats.A.aerialContestsWon };
  };

  it('damage before landing flips the winner', () => {
    expect(duel(false, 105, 0, 30)).toMatchObject({ carrier: 'B0', hpB: 105 });
    const hit = duel(true, 105, 0, 30);
    expect(hit).toMatchObject({ carrier: 'A1', inCircle: true, contests: 1 });
    expect(hit.hpB).toBeLessThan(100);
  });

  it('knocking a healthier rival out of the circle flips the winner', () => {
    expect(duel(false, 140, 2, 30).carrier).toBe('B0');
    const hit = duel(true, 140, 2, 30);
    expect(hit.hpB).toBeGreaterThan(100); // still healthier, just not there any more
    expect(hit).toMatchObject({ carrier: 'A1', inCircle: false, contests: 0 });
  });
});

describe('aerial AI', () => {
  it('both teams treat a lob as contested, send one contender and keep a keeper', () => {
    const lab = lab4();
    const at = lob(lab);
    lab.place('A1', at.x - 160, at.y);
    lab.place('B0', at.x + 160, at.y);
    lab.place('B1', 1290, 390);
    lab.place('A2', 70, 390);
    coordinate(lab.m.sim);
    for (const team of ['A', 'B'] as const) {
      expect(teamPhase(lab.m.sim, team)).toBe('contested_loose');
      const jobs = lab.m.sim.rts.filter((r) => r.unit.team === team).map((r) => r.job);
      expect(jobs.filter((j) => j === 'aerial')).toHaveLength(1);
      expect(jobs.filter((j) => j === 'guard')).toHaveLength(1);
    }
    expect(lab.rt('A1').job).toBe('aerial');
    expect(lab.rt('B0').job).toBe('aerial');
    lab.u('B0').skillCooldown = 9;
    decide(lab.m.sim, lab.rt('B0'));
    expect(lab.u('B0')).toMatchObject({ aiIntent: 'AERIAL_CONTEST', intentTargetX: at.x, intentTargetY: at.y });
  });

  it('prefers a healthy contender and sends help against a healthier rival', () => {
    const lab = lab4();
    const at = lob(lab);
    lab.place('B1', 1290, 390);
    stand(lab, 'A1', at, -60, 60);
    stand(lab, 'A3', at, -80, 50, 60);
    stand(lab, 'B0', at, 90, 30);
    stand(lab, 'B2', at, 110, 100, 30);
    coordinate(lab.m.sim);
    expect(lab.rt('B2').job).toBe('aerial'); // slightly further away but far healthier
    expect(lab.rt('A1').job).toBe('aerial');
    expect(lab.rt('A3')).toMatchObject({ job: 'brawl', jobTargetId: 'B2' });
  });

  it('lobs over a blocked ground lane, passes on the ground when it is open', () => {
    const count = (blocked: boolean) => {
      const n = { FLY_PASS: 0, PASS: 0 };
      for (let seed = 1; seed <= 60; seed++) {
        const lab = new Lab({ A: ['pulse', 'garo'], B: ['garo', 'terra'] }, seed);
        lab.place('A0', 500, 390, 0);
        lab.ball(525, 390);
        gainControl(lab.m.sim, lab.rt('A0'));
        lab.rt('A0').carryStartTick = -120;
        lab.u('A0').skillCooldown = 9;
        lab.place('A1', 900, 390, 0);
        // Pressing defender: either in the passing lane or behind the ball.
        lab.place('B0', blocked ? 590 : 410, 390);
        lab.place('B1', 1300, 390);
        lab.u('B0').hp = 40;
        decide(lab.m.sim, lab.rt('A0'));
        const intent = lab.u('A0').aiIntent;
        if (intent === 'FLY_PASS' || intent === 'PASS') n[intent]++;
      }
      return n;
    };
    const blocked = count(true);
    const open = count(false);
    expect(blocked.FLY_PASS).toBeGreaterThan(15);
    expect(blocked.FLY_PASS).toBeGreaterThan(blocked.PASS * 2);
    expect(open.PASS).toBeGreaterThan(open.FLY_PASS * 2);
  });

  it('full 4v4 matches produce lobs, catches and contested wins without losing the ground game', () => {
    const r = play(scenario('quad_4v4'), SEEDS.slice(0, 12));
    const both = (k: 'passesAttempted' | 'flyPassesAttempted' | 'flyPassesCompleted' | 'aerialContestsWon') =>
      mean(r.map((s) => s.teamStats.A[k] + s.teamStats.B[k]));
    for (const s of r) {
      expect(s.phase).toBe('finished');
      expect(s.scoreA + s.scoreB).toBeGreaterThan(0);
      for (const t of [s.teamStats.A, s.teamStats.B]) for (const v of Object.values(t)) expect(Number.isFinite(v)).toBe(true);
    }
    expect(both('flyPassesAttempted')).toBeGreaterThan(6);
    expect(both('flyPassesAttempted')).toBeLessThan(both('passesAttempted') * 0.5);
    expect(both('flyPassesCompleted')).toBeGreaterThan(3);
    expect(both('aerialContestsWon')).toBeGreaterThan(1);
  });
});

describe('direct volley', () => {
  type Pilot = readonly [CharacterId, 'elite' | 'weak'];
  interface CrossOpts {
    seed?: number; contested?: boolean; target?: { x: number; y: number }; stamina?: number; catcher?: 'A1' | 'B0';
  }
  const ELITE = [['pulse', 'elite'], ['kaze', 'elite']] as const;
  const RUNS = 80;

  /** A0 crosses into an empty box and only A1 (plus an optional marker) waits for it. */
  function cross([crosser, finisher]: readonly [Pilot, Pilot], o: CrossOpts = {}): Lab {
    const lab = new Lab({ A: [crosser[0], finisher[0]], B: ['volt', 'terra'] }, o.seed ?? 1);
    for (const [id, level] of [['A0', crosser[1]], ['A1', finisher[1]]] as const) {
      const v = level === 'elite' ? 108 : 45;
      Object.assign(lab.rt(id).profile, {
        effectiveTeamwork: v, effectiveMechanics: v, effectiveDecision: v, effectiveReaction: v,
      });
    }
    lab.place('B0', 200, 700);
    lab.place('B1', 300, 700);
    const target = o.target ?? { x: 1120, y: 360 };
    lab.place('A0', target.x - 260, target.y > 390 ? target.y - 200 : target.y + 200, 0);
    lab.ball(lab.u('A0').x + 25, lab.u('A0').y);
    gainControl(lab.m.sim, lab.rt('A0'));
    lab.place('A1', target.x, target.y, 0);
    kickFlyPass(lab.m.sim, lab.rt('A0'), lab.rt('A1'));
    const { landingX, landingY } = lab.m.state.ball;
    const at = { x: landingX!, y: landingY! };
    lab.place('A1', 200, 600);
    stand(lab, o.catcher ?? 'A1', at, -20, 100);
    if (o.contested) stand(lab, 'B0', at, -20, 60, 40);
    if (o.stamina !== undefined) lab.u('A1').stamina = o.stamina;
    land(lab, () => {
      if (o.stamina !== undefined) lab.u('A1').stamina = o.stamina;
    });
    return lab;
  }

  function tally(pair: readonly [Pilot, Pilot], o: CrossOpts = {}) {
    let volleys = 0;
    let completed = 0;
    for (let seed = 1; seed <= RUNS; seed++) {
      const { A } = cross(pair, { ...o, seed }).m.state.teamStats;
      volleys += A.volleyShots;
      completed += A.flyPassesCompleted;
    }
    return { volleys, completed };
  }

  it('elite crosser to elite finisher: struck first time, assist and completion intact', () => {
    let volleys = 0;
    let goals = 0;
    for (let seed = 1; seed <= RUNS; seed++) {
      const lab = cross(ELITE, { seed });
      const s = lab.m.state;
      expect(s.playerStats.A0).toMatchObject({ flyPassesCompleted: 1, passesCompleted: 1 });
      if (s.playerStats.A1.volleyShots === 0) {
        expect(s.ball.carrierId).toBe('A1'); // plain trap
        continue;
      }
      volleys++;
      expect(s.teamStats.A).toMatchObject({ volleyShots: 1, shots: 1 });
      expect(s.ball).toMatchObject({ carrierId: null, assistCandidateUnitId: 'A0', lastTouchUnitId: 'A1' });
      expect(lab.m.sim.flight).toMatchObject({ kind: 'shot', isVolley: true, kickerId: 'A1' });
      expect(lab.u('A1')).toMatchObject({ aiIntent: 'SHOOT', intentTargetX: s.rules.fieldWidth });
      expect(lab.u('A1').stamina).toBeLessThan(90);
      const cue = s.vfxCues.find((v) => v.kind === 'volley_shot');
      expect(cue).toMatchObject({ team: 'A', characterId: 'kaze', label: 'VOLLEY!' });
      expect(s.ball.isPowerShot).toBe(cue!.intensity! >= 0.62);
      const { playerHandle } = lab.u('A1');
      expect(s.events.at(-1)).toMatchObject({
        kind: 'volley_shot', actorUnitId: 'A1',
        text: `${playerHandle}、${lab.u('A0').playerHandle}のクロスにダイレクトボレー！`,
      });

      lab.run(90, () => s.phase !== 'playing');
      if (s.scoreA === 0) continue;
      goals++;
      expect(s.lastGoal).toMatchObject({ isVolley: true, scorerUnitId: 'A1', assisterUnitId: 'A0' });
      expect(s.playerStats.A0.assists).toBe(1);
      expect(s.playerStats.A1).toMatchObject({ goals: 1, volleyGoals: 1, volleyShots: 1, shots: 1, shotsOnTarget: 1 });
      expect(s.teamStats.A.volleyGoals).toBe(1);
      expect(s.events.at(-1)!.text).toContain(`${playerHandle}がダイレクトボレー炸裂！！（1-0）`);
    }
    expect(volleys).toBeGreaterThan(RUNS * 0.3);
    expect(volleys).toBeLessThan(RUNS); // never automatic
    expect(goals).toBeGreaterThan(volleys * 0.5); // nobody is defending
  });

  it('weak crossers or weak finishers trap the ball instead', () => {
    const elite = tally(ELITE);
    const badCross = tally([['garo', 'weak'], ELITE[1]]);
    const badFinish = tally([ELITE[0], ['terra', 'weak']]);
    expect(badCross.completed).toBe(RUNS);
    expect(badFinish.completed).toBe(RUNS);
    expect(badCross.volleys).toBeLessThan(elite.volleys * 0.35);
    expect(badFinish.volleys).toBeLessThan(elite.volleys * 0.35);
  });

  it('strike quality follows both players and decides accuracy and pace', () => {
    const strike = (pair: readonly [Pilot, Pilot]) => {
      let onTarget = 0;
      let quality = 0;
      let speed = 0;
      const n = 200;
      for (let seed = 1; seed <= n; seed++) {
        const lab = cross(pair, { seed, stamina: 0 }); // too tired to volley alone: always trapped
        lab.ball(1080, 300);
        const { sim, state } = lab.m;
        quality = computeVolleyQuality(sim, lab.rt('A1'), pair[0][1] === 'elite' ? 0.9 : 0.45, false);
        kickVolleyShot(sim, lab.rt('A1'), 460, quality, 'A0'); // inside the far post
        onTarget += state.playerStats.A1.shotsOnTarget;
        speed = Math.hypot(state.ball.vx, state.ball.vy);
      }
      return { onTarget: onTarget / n, quality, speed };
    };
    const elite = strike(ELITE);
    const weak = strike([['garo', 'weak'], ['terra', 'weak']]);
    expect(elite.quality).toBeGreaterThan(weak.quality * 2);
    expect(elite.onTarget).toBeGreaterThan(weak.onTarget + 0.15);
    expect(elite.speed).toBeGreaterThan(weak.speed);
  });

  it('an opponent in the landing circle lowers quality and trigger rate', () => {
    const lab = cross(ELITE);
    const { sim } = lab.m;
    const free = computeVolleyQuality(sim, lab.rt('A1'), 0.8, false);
    expect(computeVolleyQuality(sim, lab.rt('A1'), 0.8, true)).toBeCloseTo(free * 0.62, 6);
    const open = tally(ELITE);
    const marked = tally(ELITE, { contested: true });
    expect(marked.completed).toBe(RUNS); // A1 still wins the duel
    expect(marked.volleys).toBeLessThan(open.volleys * 0.8);
  });

  it.each<[string, CrossOpts]>([
    ['out of range', { target: { x: 900, y: 360 } }],
    ['no angle', { target: { x: 1290, y: 640 } }],
    ['exhausted', { stamina: 17 }],
    ['caught by the opponent', { catcher: 'B0' }],
  ])('never volleys: %s', (_, o) => {
    expect(tally(ELITE, o).volleys).toBe(0);
  });

  it('poking in your own rebound is not a volley goal', () => {
    const lab = cross(ELITE, { stamina: 0 });
    lab.ball(1080, 390);
    kickVolleyShot(lab.m.sim, lab.rt('A1'), 390, 1, 'A0');
    expect(lab.m.sim.liveShot).toMatchObject({ kickerId: 'A1', isVolley: true });
    touchBall(lab.m.sim, lab.rt('A1'));
    expect(lab.m.sim.liveShot).toMatchObject({ kickerId: 'A1', isVolley: false });
  });
});
