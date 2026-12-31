import { describe, expect, it } from 'vitest';
import { startAttack, startDodge } from '../../src/engine/combat';
import { createSportEngine } from '../../src/engine/createSportEngine';
import { MatchSim } from '../../src/engine/matchEngine';
import { dropBall, gainControl, kickPass, kickShot } from '../../src/engine/physics';
import { deriveStats, evaluatePlayerForCharacter } from '../../src/engine/ratings';
import { castSkill } from '../../src/engine/skills';
import { DEFAULT_PATCH, PATCH_BRAWL_META, PATCH_SPEED_META } from '../../src/shared/characters';
import { DEFAULT_RULES, PRESET_PLAYERS, RULE_PRESETS, SHOWCASE_SCENARIOS, computeBaseOvr } from '../../src/shared/presets';
import type { CharacterId } from '../../src/shared/types';
import { Lab, scenario } from './helpers';

const duo = (a: CharacterId, b: CharacterId, seed = 7) => new Lab({ A: [a, 'terra'], B: [b, 'terra'] }, seed);
const { fieldWidth: W, fieldHeight: H } = DEFAULT_RULES;
const player = (id: string) => PRESET_PLAYERS.find((p) => p.id === id)!;

describe('ball physics', () => {
  it('never sticks in any corner', () => {
    for (const [cx, cy] of [[0, 0], [W, 0], [0, H], [W, H]]) {
      for (const speed of [0, 150, 900]) {
        const lab = duo('kaze', 'kaze');
        // Park everybody at midfield so only the wall geometry acts on the ball.
        lab.m.sim.rts.forEach((r, i) => lab.place(r.unit.id, 500 + i * 60, 350));
        const sx = cx ? 1 : -1;
        const sy = cy ? 1 : -1;
        lab.ball(cx - sx * 30, cy - sy * 30, sx * speed, sy * speed);
        lab.run(45);
        const b = lab.m.state.ball;
        expect(Math.hypot(b.x - cx, b.y - cy)).toBeGreaterThan(110);
      }
    }
  });

  it('bounces off walls and stays in bounds at extreme speed', () => {
    const lab = duo('kaze', 'kaze');
    lab.m.sim.rts.forEach((r, i) => lab.place(r.unit.id, 40 + i * 50, 120));
    lab.ball(300, 600, 500, 2900);
    let bounces = 0;
    lab.run(90, () => {
      bounces = Math.max(bounces, lab.m.state.vfxCues.filter((v) => v.kind === 'wall_bounce').length);
      const b = lab.m.state.ball;
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.x).toBeLessThanOrEqual(W);
      expect(b.y).toBeGreaterThanOrEqual(10);
      expect(b.y).toBeLessThanOrEqual(H - 10);
    });
    expect(bounces).toBeGreaterThan(1);
  });

  it('A scores in the right goal, B in the left', () => {
    for (const [dir, team] of [[1, 'A'], [-1, 'B']] as const) {
      const lab = duo('kaze', 'kaze');
      lab.ball(600 + dir * 400, 350, dir * 700, 0);
      lab.shotBy(team, `${team}0`);
      lab.run(60, () => lab.m.state.phase === 'goal_scored');
      expect(lab.m.state.phase).toBe('goal_scored');
      expect(lab.m.state.lastGoal).toMatchObject({ team, scorerUnitId: `${team}0` });
      expect([lab.m.state.scoreA, lab.m.state.scoreB]).toEqual(team === 'A' ? [1, 0] : [0, 1]);
    }
  });

  it('a dribbled ball stays with the carrier, who is slower than a free runner', () => {
    const run = (withBall: boolean) => {
      const lab = duo('kaze', 'garo');
      lab.place('A0', 200, 350, 0);
      if (withBall) gainControl(lab.m.sim, lab.rt('A0'));
      lab.rt('A0').arrive = false;
      lab.u('A0').intentTargetX = 1100;
      lab.run(90);
      if (withBall) {
        expect(lab.m.state.ball.carrierId).toBe('A0');
        expect(Math.hypot(lab.m.state.ball.x - lab.u('A0').x, lab.m.state.ball.y - lab.u('A0').y)).toBeLessThan(50);
      }
      return lab.u('A0').x;
    };
    expect(run(true)).toBeLessThan(run(false) - 20);
  });

  it('lead pass completes, then an assisted goal is credited', () => {
    let done = false;
    for (let seed = 1; seed < 12 && !done; seed++) {
      const lab = duo('pulse', 'kaze', seed);
      lab.place('A0', 500, 350, 0);
      lab.place('A1', 800, 350, 0);
      lab.ball(525, 350);
      gainControl(lab.m.sim, lab.rt('A0'));
      kickPass(lab.m.sim, lab.rt('A0'), lab.rt('A1'));
      lab.run(90, () => lab.m.state.ball.carrierId === 'A1');
      if (lab.m.state.ball.carrierId !== 'A1') continue;
      expect(lab.m.state.playerStats.A0).toMatchObject({ passesAttempted: 1, passesCompleted: 1 });
      kickShot(lab.m.sim, lab.rt('A1'), 350, false);
      lab.run(90, () => lab.m.state.phase === 'goal_scored');
      if (lab.m.state.phase !== 'goal_scored') continue;
      expect(lab.m.state.lastGoal).toMatchObject({ scorerUnitId: 'A1', assisterUnitId: 'A0' });
      expect(lab.m.state.playerStats.A0.assists).toBe(1);
      expect(lab.m.state.playerStats.A1).toMatchObject({ goals: 1, shots: 1, shotsOnTarget: 1 });
      done = true;
    }
    expect(done).toBe(true);
  });

  it('power shots are faster and flagged', () => {
    const lab = duo('garo', 'kaze');
    const speed = (power: boolean) => {
      lab.place('A0', 700, 350, 0);
      gainControl(lab.m.sim, lab.rt('A0'));
      kickShot(lab.m.sim, lab.rt('A0'), 350, power);
      expect(lab.m.state.ball.isPowerShot).toBe(power);
      return Math.hypot(lab.m.state.ball.vx, lab.m.state.ball.vy);
    };
    expect(speed(true)).toBeGreaterThan(speed(false) * 1.2);
  });
});

describe('combat', () => {
  it('attacks follow frame data, damage and knock back', () => {
    const lab = duo('garo', 'pulse');
    lab.place('A0', 500, 350, 0);
    lab.place('B0', 560, 350, Math.PI);
    startAttack(lab.m.sim, lab.rt('A0'), 0);
    lab.rt('B0').pendingDodge = null;
    expect(lab.u('A0').actionState).toBe('attack_windup');
    lab.run(12);
    expect(lab.u('B0').hp).toBe(lab.u('B0').maxHp); // 0.24s wind-up has not elapsed
    lab.run(12);
    expect(lab.u('B0').hp).toBeLessThan(lab.u('B0').maxHp);
    expect(lab.u('B0').x).toBeGreaterThan(565);
    lab.run(40);
    expect(['idle', 'move']).toContain(lab.u('A0').actionState);
    expect(lab.m.state.playerStats.A0.damageDealt).toBeGreaterThan(0);
  });

  it('hits strip the ball and credit steals', () => {
    let steals = 0;
    let strips = 0;
    for (let seed = 0; seed < 40; seed++) {
      const lab = duo('garo', 'pulse', seed);
      lab.place('A0', 500, 350, 0);
      lab.place('B0', 560, 350, Math.PI);
      gainControl(lab.m.sim, lab.rt('B0'));
      startAttack(lab.m.sim, lab.rt('A0'), 0);
      lab.rt('B0').pendingDodge = null;
      lab.run(40);
      steals += lab.m.state.playerStats.A0.steals;
      if (lab.m.state.ball.carrierId !== 'B0') strips++;
    }
    expect(strips).toBeGreaterThan(8);
    expect(steals).toBeGreaterThan(3); // clean takes only; the rest spill loose
  });

  it('knockbackScale and matchups change the outcome of a hit', () => {
    const hit = (def: CharacterId, scale: number) => {
      const lab = new Lab({ A: ['kaze', 'terra'], B: [def, 'terra'] }, 3, { knockbackScale: scale });
      lab.place('A0', 500, 350, 0);
      lab.place('B0', 555, 350, Math.PI);
      startAttack(lab.m.sim, lab.rt('A0'), 0);
      lab.rt('B0').pendingDodge = null;
      lab.run(30);
      return { dmg: lab.m.state.playerStats.A0.damageDealt, x: lab.u('B0').x };
    };
    expect(hit('garo', 1).dmg).toBeGreaterThan(hit('terra', 1).dmg * 1.15); // +1 vs -1
    expect(hit('garo', 2.5).x).toBeGreaterThan(hit('garo', 0.5).x);
  });

  it('dodge i-frames avoid damage; a last-moment dodge is perfect and keeps the ball', () => {
    const lab = duo('garo', 'kaze');
    lab.place('A0', 500, 350, 0);
    lab.place('B0', 560, 350, Math.PI);
    gainControl(lab.m.sim, lab.rt('B0'));
    startAttack(lab.m.sim, lab.rt('A0'), 0);
    lab.rt('B0').pendingDodge = null;
    lab.run(12);
    const before = lab.u('B0').stamina;
    expect(startDodge(lab.m.sim, lab.rt('B0'), 0, 1)).toBe(true);
    expect(before - lab.u('B0').stamina).toBeLessThan(10); // refunded
    lab.run(12);
    expect(lab.u('B0').hp).toBe(lab.u('B0').maxHp);
    expect(lab.m.state.ball.carrierId).toBe('B0');
    expect(lab.u('B0').composure).toBeGreaterThan(0);
    expect(lab.m.state.playerStats.B0.perfectDodges).toBe(1);
    expect(lab.m.state.vfxCues.some((v) => v.kind === 'perfect_dodge')).toBe(true);
    expect(lab.m.state.events.some((e) => e.kind === 'perfect_dodge')).toBe(true);
  });

  it('a dodge without a threat costs full stamina and is not perfect', () => {
    const lab = duo('garo', 'kaze');
    lab.place('B0', 600, 350, Math.PI);
    const before = lab.u('B0').stamina;
    startDodge(lab.m.sim, lab.rt('B0'), 1, 0);
    expect(before - lab.u('B0').stamina).toBeGreaterThan(20);
    expect(lab.m.state.playerStats.B0.perfectDodges).toBe(0);
    expect(startDodge(lab.m.sim, lab.rt('B0'), 1, 0)).toBe(false);
  });

  it('K.O. knocks down, respawns with full HP, and never scores', () => {
    const lab = duo('garo', 'nyx');
    lab.place('A0', 500, 350, 0);
    lab.place('B0', 560, 350, Math.PI);
    lab.u('B0').hp = 1;
    startAttack(lab.m.sim, lab.rt('A0'), 0);
    lab.rt('B0').pendingDodge = null;
    lab.run(30, () => lab.u('B0').actionState === 'knocked_down');
    expect(lab.u('B0').actionState).toBe('knocked_down');
    lab.run(60);
    expect(lab.u('B0').actionState).toBe('respawning');
    lab.run(Math.ceil(DEFAULT_RULES.respawnSec * 60));
    expect(['idle', 'move']).toContain(lab.u('B0').actionState);
    expect(lab.u('B0').hp).toBe(lab.u('B0').maxHp);
    expect(lab.u('B0').x).toBeGreaterThan(1000);
    expect(lab.m.state.playerStats.A0.knockdownsDealt).toBe(1);
    expect(lab.m.state.playerStats.B0.timesKnockedDown).toBe(1);
    expect(lab.m.state.scoreA + lab.m.state.scoreB).toBe(0);
  });

  it('regenerates HP only after 3.5s out of combat', () => {
    const lab = duo('kaze', 'kaze');
    lab.u('A0').hp = 50;
    lab.rt('A0').lastDamageTick = lab.m.state.tick;
    lab.run(200);
    expect(lab.u('A0').hp).toBe(50);
    lab.run(60);
    expect(lab.u('A0').hp).toBeGreaterThan(50);
  });
});

describe('signature skills', () => {
  const cast = (lab: Lab, id: string, x: number, y: number, target?: string) =>
    expect(castSkill(lab.m.sim, lab.rt(id), { x, y }, target)).toBe(true);

  it('kaze dashes invulnerably with the ball and can snatch it', () => {
    const lab = duo('kaze', 'garo');
    lab.place('A0', 400, 350, 0);
    gainControl(lab.m.sim, lab.rt('A0'));
    cast(lab, 'A0', 800, 350);
    expect(lab.u('A0').invulnTimer).toBeGreaterThan(0.15);
    expect(lab.m.state.activeZones[0].kind).toBe('sonic_trail');
    lab.run(13);
    expect(lab.u('A0').x).toBeGreaterThan(550);
    expect(lab.m.state.ball.carrierId).toBe('A0');

    let stolen = 0;
    for (let seed = 0; seed < 20; seed++) {
      const l = duo('kaze', 'garo', seed);
      l.place('A0', 400, 350, 0);
      l.place('B0', 520, 350, Math.PI);
      gainControl(l.m.sim, l.rt('B0'));
      cast(l, 'A0', 520, 350);
      l.run(13);
      if (l.m.state.ball.carrierId === 'A0') stolen++;
    }
    expect(stolen).toBeGreaterThan(5);
  });

  it('garo launches enemies and fires a power shot', () => {
    const lab = duo('garo', 'kaze');
    lab.place('A0', 700, 350, 0);
    lab.place('B0', 790, 390, Math.PI);
    gainControl(lab.m.sim, lab.rt('A0'));
    cast(lab, 'A0', 1200, 350);
    lab.run(12);
    expect(lab.m.state.activeZones.some((z) => z.kind === 'meteor_shockwave')).toBe(true);
    expect(lab.u('B0').hp).toBeLessThan(lab.u('B0').maxHp);
    expect(lab.u('B0').actionState).toBe('hitstun');
    expect(lab.m.state.ball).toMatchObject({ isPowerShot: true, powerShotTeam: 'A' });
    expect(lab.m.state.ball.vx).toBeGreaterThan(600);
  });

  it('terra reflects enemy shots but lets allies through', () => {
    const lab = duo('terra', 'kaze');
    lab.place('A0', 120, 350, 0);
    cast(lab, 'A0', 600, 350);
    expect(lab.m.state.activeZones[0]).toMatchObject({ kind: 'aegis_wall', team: 'A' });
    lab.ball(420, 350, -900, 0);
    lab.shotBy('B', 'B0', true);
    lab.run(30);
    expect(lab.m.state.ball.vx).toBeGreaterThan(100);
    expect(lab.m.state.ball.isPowerShot).toBe(false);
    expect(lab.m.state.playerStats.A0.saves).toBe(1);

    lab.place('A0', 120, 600, 0);
    lab.ball(130, 350, 700, 0);
    lab.shotBy('A', 'A1');
    lab.run(20);
    expect(lab.m.state.ball.vx).toBeGreaterThan(400);
  });

  it('terra wall blunts melee and throws the attacker back', () => {
    const strike = (wall: boolean) => {
      const lab = duo('terra', 'garo');
      lab.place('A0', 500, 350, 0);
      lab.place('B0', 585, 350, Math.PI);
      if (wall) cast(lab, 'A0', 600, 350);
      startAttack(lab.m.sim, lab.rt('B0'), Math.PI);
      lab.rt('A0').pendingDodge = null;
      lab.run(24);
      return { dmg: lab.m.state.playerStats.B0.damageDealt, x: lab.u('B0').x };
    };
    const open = strike(false);
    const blocked = strike(true);
    expect(open.dmg).toBeGreaterThan(0);
    expect(blocked.dmg).toBeLessThan(open.dmg * 0.5);
    expect(blocked.x).toBeGreaterThan(open.x);
  });

  it('pulse drags enemies in and gathers loose balls', () => {
    const lab = duo('pulse', 'nyx');
    lab.place('A0', 500, 350, 0);
    lab.place('B0', 780, 350, Math.PI);
    lab.ball(660, 430);
    cast(lab, 'A0', 700, 350);
    const zone = lab.m.state.activeZones[0];
    expect(zone.kind).toBe('gravity_vortex');
    const before = Math.hypot(780 - zone.x, 0);
    lab.run(30);
    expect(Math.hypot(lab.u('B0').x - zone.x, lab.u('B0').y - zone.y)).toBeLessThan(before - 5);
    expect(lab.u('B0').slowTimer).toBeGreaterThan(0);
    expect(lab.m.state.ball.x).toBeLessThan(640);
  });

  it('nyx teleports behind the carrier and lands a slowing ambush', () => {
    let strips = 0;
    for (let seed = 0; seed < 20; seed++) {
      const lab = duo('nyx', 'pulse', seed);
      lab.place('A0', 400, 350, 0);
      lab.place('B0', 640, 350, Math.PI); // facing A0
      gainControl(lab.m.sim, lab.rt('B0'));
      cast(lab, 'A0', 640, 350, 'B0');
      expect(lab.u('A0').x).toBeGreaterThan(660); // behind its back
      expect(lab.m.state.activeZones[0].kind).toBe('shadow_blink');
      lab.rt('B0').pendingDodge = null;
      lab.run(12);
      expect(lab.u('B0').hp).toBeLessThan(lab.u('B0').maxHp);
      expect(lab.u('B0').slowTimer).toBeGreaterThan(0);
      if (lab.m.state.ball.carrierId !== 'B0') strips++;
    }
    expect(strips).toBeGreaterThan(9);
  });

  it('nyx cannot blink without a target in range', () => {
    const lab = duo('nyx', 'pulse');
    lab.place('A0', 100, 600, 0);
    expect(castSkill(lab.m.sim, lab.rt('A0'), { x: 900, y: 40 })).toBe(false);
    expect(lab.u('A0').skillCooldown).toBe(0);
  });

  it('volt cage slows and shocks enemies, stuns dashers and hastes allies', () => {
    const lab = duo('volt', 'nyx');
    lab.place('A0', 500, 350, 0);
    lab.place('A1', 520, 400, 0);
    lab.place('B0', 580, 350, Math.PI);
    cast(lab, 'A0', 550, 350);
    expect(lab.m.state.activeZones[0].kind).toBe('thunder_cage');
    startDodge(lab.m.sim, lab.rt('B0'), 0, 1);
    lab.run(3);
    expect(lab.u('B0').hp).toBeLessThan(lab.u('B0').maxHp);
    expect(lab.u('B0').actionState).toBe('hitstun');
    expect(lab.u('B0').slowTimer).toBeGreaterThan(0);
    expect(lab.u('A1').buffTimer).toBeGreaterThan(0);
  });

  it('casting starts the cooldown and is announced', () => {
    const lab = duo('volt', 'nyx');
    cast(lab, 'A0', 600, 350);
    expect(lab.u('A0').skillCooldown).toBe(lab.u('A0').skillMaxCooldown);
    expect(castSkill(lab.m.sim, lab.rt('A0'), { x: 600, y: 350 })).toBe(false);
    expect(lab.m.state.playerStats.A0.skillsUsed).toBe(1);
    expect(lab.m.state.events.at(-1)!.kind).toBe('skill_cast');
    lab.run(400);
    expect(lab.m.state.activeZones).toHaveLength(0);
  });
});

describe('rules and phases', () => {
  it.each(RULE_PRESETS.map((r) => [r.id, r.rules] as const))('%s completes with a legal result', (_id, rules) => {
    const c = scenario(rules.teamSize === 2 ? 'duo_2v2' : rules.teamSize === 4 ? 'quad_4v4' : 'classic_3v3');
    c.rules = { ...rules };
    const s = new MatchSim(c).runToEnd();
    expect(s.phase).toBe('finished');
    expect(s.units).toHaveLength(rules.teamSize * 2);
    expect(Math.max(s.scoreA, s.scoreB)).toBeLessThanOrEqual(rules.scoreLimit);
    expect(s.winner).toBe(s.scoreA === s.scoreB ? 'draw' : s.scoreA > s.scoreB ? 'A' : 'B');
  });

  it('uses the 4v4 wide court as the official standard', () => {
    expect(DEFAULT_RULES).toMatchObject({ teamSize: 4, fieldWidth: 1360, fieldHeight: 780, goalWidth: 230 });
    expect(SHOWCASE_SCENARIOS[0].id).toBe('quad_4v4');
    const s = createSportEngine().getMatchState();
    expect(s.units).toHaveLength(8);
    expect(s.rules).toEqual(DEFAULT_RULES);
    // Unusable lab input falls back to the same standard.
    const c = scenario('duo_2v2');
    for (const k of ['teamSize', 'fieldWidth', 'fieldHeight', 'goalWidth', 'respawnSec'] as const) (c.rules[k] as number) = Number.NaN;
    expect(new MatchSim(c).state.rules).toMatchObject({ teamSize: 4, fieldWidth: 1360, fieldHeight: 780, goalWidth: 230, respawnSec: 5 });
  });

  it.each(['quad_4v4', 'classic_3v3', 'duo_2v2'])('%s: fills or trims a line-up that does not match teamSize', (id) => {
    const c = scenario(id);
    for (const size of [4, 3, 2] as const) {
      c.rules.teamSize = size;
      expect(new MatchSim(c).state.units).toHaveLength(size * 2);
    }
  });

  it.each(['quad_4v4', 'classic_3v3'])('%s walks kickoff -> playing -> goal_scored -> kickoff', (id) => {
    const m = new MatchSim(scenario(id));
    const seen: string[] = [m.state.phase];
    while (m.state.phase !== 'finished' && seen.length < 4) {
      m.tick();
      if (seen.at(-1) !== m.state.phase) seen.push(m.state.phase);
    }
    expect(seen).toEqual(['kickoff', 'playing', 'goal_scored', 'kickoff']);
    expect(m.state.ball).toMatchObject({
      x: m.state.rules.fieldWidth / 2, y: m.state.rules.fieldHeight / 2, carrierId: null, isLob: false, z: 0,
    });
  });

  it('tied at time: golden goal overtime is won by the next goal, draw mode ends level', () => {
    const c = scenario('quad_4v4');
    c.rules.matchDurationSec = 1; // nobody scores inside one second
    const m = new MatchSim(c);
    const phases = new Set<string>();
    while (m.state.phase !== 'finished') {
      m.tick();
      phases.add(m.state.phase);
    }
    expect(phases.has('overtime_kickoff')).toBe(true);
    expect(m.state.isOvertime).toBe(true);
    expect(m.state.scoreA + m.state.scoreB).toBe(1);
    expect(m.state.lastGoal!.isOvertime).toBe(true);
    expect(m.state.events.some((e) => e.kind === 'overtime')).toBe(true);

    c.rules.overtimeMode = 'draw';
    const d = new MatchSim(c).runToEnd();
    expect(d).toMatchObject({ winner: 'draw', isOvertime: false, scoreA: 0, scoreB: 0 });
  });

  it('scoreLimit 0 plays the full duration', () => {
    const c = scenario('quad_4v4');
    c.rules.scoreLimit = 0;
    c.rules.overtimeMode = 'draw';
    const s = new MatchSim(c).runToEnd();
    expect(s.clockSec).toBe(0);
    expect(s.elapsedSec).toBeCloseTo(180, 0);
  });

  it('interception by a pressing enemy counts as a steal, a loose pickup does not', () => {
    const lab = duo('pulse', 'kaze');
    dropBall(lab.m.sim, 0, 0, null);
    gainControl(lab.m.sim, lab.rt('B0'));
    expect(lab.m.state.playerStats.B0.steals).toBe(0);
    gainControl(lab.m.sim, lab.rt('A0'));
    kickPass(lab.m.sim, lab.rt('A0'), lab.rt('A1'));
    gainControl(lab.m.sim, lab.rt('B0'));
    expect(lab.m.state.playerStats.B0.steals).toBe(1);
    expect(lab.m.state.playerStats.A0.passesCompleted).toBe(0);
  });
});

describe('live tactics', () => {
  it('applies immediately, announces in Japanese and changes the course of play', () => {
    const base = createSportEngine(scenario('quad_4v4'));
    const live = createSportEngine(scenario('quad_4v4'));
    base.stepTicks(600);
    live.stepTicks(600);
    live.updateTeamTactics('A', { passTendency: 100, combatAggression: 0, aceSlotIndex: 1 });
    const s = live.getMatchState();
    expect(s.teamATactics).toMatchObject({ passTendency: 100, combatAggression: 0, aceSlotIndex: 1, peelPriority: 52 });
    expect(s.events.at(-1)).toMatchObject({ kind: 'tactics_change', team: 'A' });
    expect(s.events.at(-1)!.text).toMatch(/[ぁ-んァ-ン一-龯]/);
    expect(live.getMatchConfig().teamA.tactics.passTendency).toBe(100);
    base.stepTicks(900);
    live.stepTicks(900);
    expect(live.getMatchState().units).not.toEqual(base.getMatchState().units);
  });

  it('raising the press mid-match closes down carriers inside their own half', () => {
    const gap = (press: number) => {
      let sum = 0;
      let n = 0;
      for (let seed = 1; seed <= 6; seed++) {
        const m = new MatchSim(scenario('quad_4v4'), seed);
        for (let i = 0; i < 120; i++) m.tick();
        m.updateTactics('A', { pressHeight: press });
        for (let i = 0; i < 3600; i++) {
          m.tick();
          const c = m.sim.carrier();
          if (m.state.phase !== 'playing' || c?.unit.team !== 'B' || c.unit.x < m.state.rules.fieldWidth * 0.58) continue;
          sum += Math.min(...m.sim.enemiesOf('B').map((r) => Math.hypot(r.unit.x - c.unit.x, r.unit.y - c.unit.y)));
          n++;
        }
      }
      return sum / n;
    };
    expect(gap(100)).toBeLessThan(gap(0) - 15);
  });

  it('sanitises out-of-range input', () => {
    const e = createSportEngine();
    e.updateTeamTactics('B', { pressHeight: 900, passTendency: Number.NaN, aceSlotIndex: 9 });
    expect(e.getMatchState().teamBTactics).toMatchObject({ pressHeight: 100, aceSlotIndex: null });
    expect(Number.isFinite(e.getMatchState().teamBTactics.passTendency)).toBe(true);
  });
});

describe('evaluatePlayerForCharacter', () => {
  it('matches the published formula', () => {
    const p = player('p_ren');
    const e = evaluatePlayerForCharacter(p, 'kaze', DEFAULT_PATCH);
    const M = 0.99;
    expect(e.baseOvr).toBe(computeBaseOvr(p));
    expect(e.effectiveReaction).toBeCloseTo(64 * (0.72 + 0.32 * M) + 26 * M ** 1.8, 8);
    expect(e.effectiveMechanics).toBeCloseTo(63 * (0.68 + 0.34 * M) + 32 * M ** 1.7, 8);
    expect(e.pilotEfficiency).toBeCloseTo(0.8 + 0.26 * M + 0.0008 * e.effectiveMechanics, 8);
    expect(e.skillEfficiency).toBeCloseTo(0.65 + 0.57 * M ** 1.25, 8);
    expect(e.reactionIntervalTicks).toBe(Math.round(16 - (e.effectiveReaction / 115) * 12));
    expect(e.specialistBonus).toBeCloseTo(e.effectiveOvr - e.baseOvr, 5);
  });

  it.each([
    ['p_ren', 'kaze', 'p_vex'], ['p_gen', 'terra', 'p_sora'], ['p_mira', 'pulse', 'p_leon'],
  ] as const)('%s on %s out-performs off-role star %s', (spec, char, star) => {
    const s = evaluatePlayerForCharacter(player(spec), char);
    const t = evaluatePlayerForCharacter({ ...player(star), mastery: { ...player(star).mastery, [char]: 37 } }, char);
    expect(s.baseOvr).toBeLessThan(t.baseOvr - 20);
    expect(s.effectiveReaction).toBeGreaterThan(t.effectiveReaction);
    expect(s.effectiveMechanics).toBeGreaterThan(t.effectiveMechanics);
    expect(s.pilotEfficiency).toBeGreaterThan(t.pilotEfficiency);
    expect(s.skillEfficiency).toBeGreaterThan(t.skillEfficiency + 0.3);
    expect(s.reactionIntervalTicks).toBeLessThan(t.reactionIntervalTicks);
    expect(s.specialistBonus).toBeGreaterThan(10);
    expect(t.specialistBonus).toBeLessThan(0);
  });

  it('patches move chassis numbers without touching the human base', () => {
    const p = player('p_toma');
    const base = evaluatePlayerForCharacter(p, 'garo');
    const buff = evaluatePlayerForCharacter(p, 'garo', PATCH_BRAWL_META);
    const nerf = evaluatePlayerForCharacter(p, 'garo', PATCH_SPEED_META);
    expect(buff.baseOvr).toBe(base.baseOvr);
    expect(buff.effectiveReaction).toBe(base.effectiveReaction);
    expect(buff.effectiveOvr).toBeGreaterThan(base.effectiveOvr);
    expect(nerf.effectiveOvr).toBeLessThan(base.effectiveOvr);
    const d0 = deriveStats('garo', base, DEFAULT_RULES, DEFAULT_PATCH);
    const d1 = deriveStats('garo', base, DEFAULT_RULES, PATCH_BRAWL_META);
    expect(d1.damage / d0.damage).toBeCloseTo(1.12, 5);
    expect(d1.maxHp / d0.maxHp).toBeCloseTo(1.1, 1);
    expect(d1.skillCooldownSec / d0.skillCooldownSec).toBeCloseTo(0.88, 5);
  });
});
