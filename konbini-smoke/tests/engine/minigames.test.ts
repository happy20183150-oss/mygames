import { describe, expect, it } from 'vitest';
import { INTERROGATION_QUESTIONS, STAGE_BY_ID, STAGES } from '../../src/shared/catalog';
import type { PropId, StageId, TouchPanelButton } from '../../src/shared/types';
import { answer, finish, freshEngine, game, play, reach, start, tapDecoy, until } from './play';

describe('balance', () => {
  it.each(['stage-4', 'stage-5'] as const)('rarely clears cleanly without steering on %s', stage => {
    let clean = 0;
    for (let seed = 0; seed < 12; seed++) {
      const e = start(stage, seed);
      const deadline = game(e, 'balance').durationMs;
      const { battle } = until(e, s => s.battle?.subPhase !== 'minigame', s => {
        const g = s.battle!.activeMinigame;
        if (g?.kind === 'balance' && g.mustacheNeedsFix) e.dispatch({ type: 'balance_fix_mustache' });
      });
      if (!battle!.mistakeCounts.balance && battle!.elapsedMs < deadline) clean++;
    }
    expect(clean).toBeLessThan(3);
  });

  it('ignores premature repairs until at least 15% of the mustache has peeled', () => {
    const e = start();
    e.step(400);
    const early = game(e, 'balance').mustachePeel;
    expect(early).toBeGreaterThan(0);
    expect(early).toBeLessThan(0.15);
    e.dispatch({ type: 'balance_fix_mustache' });
    expect(game(e, 'balance').mustachePeel).toBe(early);
    expect(e.drainEvents()).not.toContainEqual({ type: 'mustache_fixed' });
    until(e, s => {
      const g = s.battle!.activeMinigame;
      return g?.kind === 'balance' && g.mustachePeel >= 0.15;
    });
    e.dispatch({ type: 'balance_fix_mustache' });
    expect(e.drainEvents()).toEqual([{ type: 'mustache_fixed' }]);
  });

  it('telegraphs a sneeze, pushes the stack, warns once per peel and lets the player repair it', () => {
    const e = start();
    const initial = game(e, 'balance');
    expect(initial.sweetHalfWidth).toBeCloseTo(0.48);
    expect(game(start('stage-5'), 'balance').sweetHalfWidth).toBeCloseTo(0.28);
    e.step(1850);
    const g = game(e, 'balance');
    expect(g.windForce).not.toBe(0);
    expect(g.brotherSneezeWarningMs).toBeGreaterThan(0);
    expect(g.brotherSneezeWarningMs).toBeLessThan(1200);
    expect(g.stabilityProgress).toBeGreaterThan(0);
    e.step(g.brotherSneezeWarningMs + 10);
    expect(game(e, 'balance').mustacheNeedsFix).toBe(true);
    const events = e.drainEvents();
    expect(events.filter(x => x.type === 'brother_sneeze')).toHaveLength(1);
    expect(events.filter(x => x.type === 'mustache_peel_warn')).toHaveLength(1);
    e.dispatch({ type: 'balance_fix_mustache' });
    expect(game(e, 'balance')).toMatchObject({ mustachePeel: 0, mustacheNeedsFix: false });
    expect(e.drainEvents()).toEqual([{ type: 'mustache_fixed' }]);
  });

  it('bounces inward after a slip and gives time to steer back', () => {
    const e = start();
    e.dispatch({ type: 'balance_steer', dir: -1 });
    until(e, s => s.battle!.mistakeCounts.balance > 0, s => {
      const g = s.battle!.activeMinigame!;
      if (g.kind === 'balance') expect(Math.abs(g.tilt)).toBeLessThanOrEqual(1);
    });
    expect(e.getSnapshot().battle!.suspicion).toBeGreaterThan(25);
    expect(game(e, 'balance').tiltVelocity).toBeGreaterThan(0);
    expect(finish(e).victory).toBe(true);
  });

  it('penalizes a detached mustache even while steering well and can warn again', () => {
    const e = start('stage-5');
    until(e, s => s.battle!.mistakeCounts.balance === 1, s => {
      const g = s.battle!.activeMinigame!;
      if (g.kind === 'balance') e.dispatch({ type: 'balance_steer', dir: g.tilt > 0 ? -1 : 1 });
    });
    expect(game(e, 'balance').mustachePeel).toBeLessThan(0.45);
    e.step(1050);
    expect(e.drainEvents().filter(x => x.type === 'mustache_peel_warn')).toHaveLength(2);
  });

  it('ends an unstable wave with a penalty at the deadline', () => {
    const e = start();
    until(e, s => s.battle?.subPhase === 'wave_transition', s => {
      const g = s.battle!.activeMinigame!;
      if (g.kind !== 'balance') return;
      if (g.mustacheNeedsFix) e.dispatch({ type: 'balance_fix_mustache' });
      e.dispatch({ type: 'balance_steer', dir: g.tilt + g.tiltVelocity * 0.2 > 0.7 ? -1 : 1 });
    });
    expect(e.getSnapshot().battle).toMatchObject({ elapsedMs: 9500, mistakeCounts: { balance: 1 } });
  });
});

describe('voice', () => {
  it.each(STAGES.filter(stage => stage.waves.some(w => w.kind === 'voice')))(
    'uses the stage order and accepts a first press after 450 ms without cracks on $id', stage => {
      const e = start(stage.id);
      reach(e, 'voice');
      const g = game(e, 'voice');
      expect(g).toMatchObject({ targetLine: stage.cigaretteOrderLine, pitch: 0.5, zone: 'dandy' });
      e.step(450 - (g.durationMs - g.timeLeftMs));
      expect(game(e, 'voice')).toMatchObject({ pitch: 0.5, crackCount: 0 });
      e.dispatch({ type: 'voice_hold', holding: true });
      e.step(50);
      expect(game(e, 'voice').pitch).toBeLessThan(0.5);
      until(e, s => s.battle?.subPhase === 'wave_transition');
      expect(e.getSnapshot().battle!.mistakeCounts.voice).toBe(0);
      expect(e.drainEvents().filter(x => x.type === 'voice_dandy_hit')).toHaveLength(5);
    });

  it('widens both sides of the sweet band with a voice lozenge', () => {
    const e = freshEngine();
    e.setLoadout({ prop: 'voice-lozenge' });
    e.startStage('stage-1');
    reach(e, 'voice');
    const g = game(e, 'voice');
    const width = 0.18 + 0.045 * (e.getSnapshot().computedStats.dandyPower / 100 - 0.78) + 0.035;
    expect(g.sweetMin).toBeCloseTo(0.5 - width);
    expect(g.sweetMax).toBeCloseTo(0.5 + width);
  });

  it.each([false, true])('drifts into the appropriate bad zone with hold=%s and recovers', holding => {
    const e = start();
    reach(e, 'voice');
    expect(game(e, 'voice')).toMatchObject({ targetLine: STAGE_BY_ID['stage-1'].cigaretteOrderLine, zone: 'dandy' });
    expect(game(e, 'voice').sweetMin).toBeCloseTo(0.32);
    expect(game(e, 'voice').sweetMax).toBeCloseTo(0.68);
    e.dispatch({ type: 'voice_hold', holding });
    e.step(2000);
    const g = game(e, 'voice');
    expect(g.pitch).toBe(holding ? 0 : 1);
    expect(g.zone).toBe(holding ? 'demon' : 'falsetto');
    expect(g.crackCount).toBeGreaterThan(0);
    expect(e.getSnapshot().battle!.mistakeCounts.voice).toBe(g.crackCount);
    const early = e.drainEvents();
    expect(early.some(x => x.type === (holding ? 'voice_demon' : 'voice_crack'))).toBe(true);
    reach(e, 'touchpanel');
    expect([...early, ...e.drainEvents()].filter(x => x.type === 'voice_dandy_hit')).toHaveLength(5);
  });
});

describe('interrogation', () => {
  it('varies the dandy position across seeds and assigns each displayed slot its own index', () => {
    const positions = new Set<number>();
    for (let seed = 0; seed < 20; seed++) {
      const e = start('stage-3', seed);
      const { choices } = game(e, 'interrogation');
      expect(choices.map(c => c.index)).toEqual([0, 1, 2]);
      expect(choices).toEqual(game(start('stage-3', seed), 'interrogation').choices);
      positions.add(choices.find(c => c.tone === 'dandy')!.index);
      answer(e, 'dandy');
      expect(game(e, 'interrogation').lastOutcome).toBe('dandy');
    }
    expect(positions).toEqual(new Set([0, 1, 2]));
  });

  it.each<[PropId, string]>([
    ['nikkei-newspaper', 'q-news'], ['fake-car-keys', 'q-key'], ['canned-black-coffee', 'q-coffee'],
  ])('prefers the unused question for %s before clerk affinity', (prop, questionId) => {
    const e = freshEngine();
    if (prop === 'canned-black-coffee') {
      e.startStage('stage-4');
      finish(e);
    }
    e.setLoadout({ prop });
    e.startStage('stage-5');
    reach(e, 'interrogation');
    expect(game(e, 'interrogation').questionId).toBe(questionId);
    answer(e, 'safe');
    e.step(750);
    const next = game(e, 'interrogation').questionId;
    expect(next).not.toBe(questionId);
    expect(INTERROGATION_QUESTIONS.find(q => q.id === next)!.clerkAffinity).toContain('ai-judge');
  });

  it.each(['dandy', 'safe'] as const)('scores %s correctly and locks input during the reaction', tone => {
    const e = start('stage-3', 6);
    const g = game(e, 'interrogation');
    const q = INTERROGATION_QUESTIONS.find(x => x.id === g.questionId)!;
    const choiceIndex = g.choices.find(c => c.tone === tone)!.index;
    expect(q.clerkAffinity).toContain('detective-student');
    expect(g.totalRounds).toBe(2);
    e.dispatch({ type: 'interrogation_answer', choiceIndex });
    e.dispatch({ type: 'interrogation_answer', choiceIndex: 2 });
    e.step(749);
    expect(game(e, 'interrogation')).toMatchObject({ answeredIndex: choiceIndex, lastOutcome: tone });
    expect(e.getSnapshot().battle!.score).toBe(Math.round(q.choices.find(c => c.tone === tone)!.scoreDelta * 1.25));
    expect(e.drainEvents().filter(x => x.type === 'interrogation_result')).toHaveLength(1);
    e.step(1);
    const second = game(e, 'interrogation');
    expect(second).toMatchObject({ roundIndex: 1, lastOutcome: null, answeredIndex: null });
    expect(second.questionId).not.toBe(g.questionId);
  });

  it('uses reproducible bluff rolls with both win and loss outcomes', () => {
    const roll = (seed: number) => {
      const e = start('stage-3', seed);
      answer(e, 'gamble');
      const result = game(e, 'interrogation').lastOutcome;
      const b = e.getSnapshot().battle!;
      if (result === 'bluff_win') {
        expect(b.dandyMeter).toBeGreaterThanOrEqual(20);
        expect(b.score).toBeGreaterThan(350);
      } else {
        expect(b.suspicion).toBeGreaterThanOrEqual(18);
        expect(b.mistakeCounts.interrogation).toBe(1);
        expect(b.combo).toBe(0);
      }
      return result;
    };
    const outcomes = Array.from({ length: 20 }, (_, seed) => roll(seed));
    expect(outcomes).toEqual(outcomes.map((_, seed) => roll(seed)));
    expect(new Set(outcomes)).toEqual(new Set(['bluff_win', 'bluff_fail']));
  });

  it('awards a narrow clear after recovering from a failed first bluff', () => {
    const e = start('stage-3', 6);
    answer(e, 'gamble');
    expect(game(e, 'interrogation').lastOutcome).toBe('bluff_fail');
    e.step(750);
    answer(e, 'dandy');
    e.step(750);
    expect(e.drainEvents()).toContainEqual(expect.objectContaining({
      type: 'wave_cleared', kind: 'interrogation', scoreBonus: Math.round((270 + 15) * 1.25),
    }));
  });

  it('times out, emits feedback once and progresses even with no answer', () => {
    const e = start('stage-2');
    reach(e, 'interrogation');
    const g = game(e, 'interrogation');
    expect(g.totalRounds).toBe(1);
    e.step(g.timeLeftMs);
    expect(game(e, 'interrogation').lastOutcome).toBe('timeout');
    e.dispatch({ type: 'interrogation_answer', choiceIndex: 0 });
    expect(e.drainEvents().filter(x => x.type === 'interrogation_result')).toEqual([
      expect.objectContaining({ outcome: 'timeout', choiceIndex: null }),
    ]);
    e.step(750);
    expect(e.getSnapshot().battle).toMatchObject({ subPhase: 'wave_transition', combo: 0, mistakeCounts: { interrogation: 1 } });
    expect(e.drainEvents()).toContainEqual(expect.objectContaining({ type: 'wave_cleared', scoreBonus: 150 }));
  });
});

describe('gaze', () => {
  it('distinguishes perfect, good and miss and ignores presses during cooldown', () => {
    const e = start('stage-3');
    reach(e, 'gaze');
    const g = game(e, 'gaze');
    expect(g.dodgesRequired).toBe(3);
    e.dispatch({ type: 'gaze_dodge' });
    e.dispatch({ type: 'gaze_dodge' });
    expect(game(e, 'gaze')).toMatchObject({ strikesRemaining: 2, lastJudgment: 'miss' });
    for (const factor of [0.1, 0.5]) {
      until(e, s => {
        const scan = s.battle!.activeMinigame!;
        if (scan.kind !== 'gaze') return false;
        expect(scan.scanPos).toBeGreaterThanOrEqual(0);
        expect(scan.scanPos).toBeLessThanOrEqual(1);
        const fraction = (scan.scanPos - scan.weakSpotStart) / (scan.weakSpotEnd - scan.weakSpotStart);
        return scan.cooldownMs <= 0 && Math.abs(fraction - factor) < 0.09;
      }, () => {});
      e.dispatch({ type: 'gaze_dodge' });
      expect(game(e, 'gaze').lastJudgment).toBe(factor === 0.1 ? 'good' : 'perfect');
    }
    expect(game(e, 'gaze').dodgesLanded).toBe(2);
    expect(e.drainEvents().filter(x => x.type === 'gaze_result')).toHaveLength(3);
    reach(e, 'voice');
  });

  it('bounces at the edges and ends with a bruise on timeout', () => {
    const e = start('stage-5');
    reach(e, 'gaze');
    const g = game(e, 'gaze');
    expect(g.weakSpotEnd - g.weakSpotStart).toBeCloseTo(0.18);
    expect(g.dodgesRequired).toBe(4);
    e.step(1300);
    expect(game(e, 'gaze').scanDir).toBe(-1);
    e.step(game(e, 'gaze').timeLeftMs);
    expect(e.getSnapshot().battle).toMatchObject({ subPhase: 'wave_transition', mistakeCounts: { gaze: 1 } });
  });
});

function assertButtons(buttons: TouchPanelButton[]) {
  expect(buttons.map(x => x.slotIndex)).toEqual([1, 2, 3, 4]);
  expect(buttons.filter(x => x.isTarget)).toHaveLength(1);
  for (const button of buttons) {
    expect(button.w).toBeGreaterThanOrEqual(0.28);
    expect(button.h).toBeGreaterThanOrEqual(0.16);
    expect(button.x).toBeGreaterThanOrEqual(0.02);
    expect(button.y).toBeGreaterThanOrEqual(0.04);
    expect(button.x).toBeLessThanOrEqual(0.98 - button.w);
    expect(button.y).toBeLessThanOrEqual(0.96 - button.h);
    for (const other of buttons) {
      if (button !== other) expect(Math.abs(button.x - other.x) >= button.w ||
        Math.abs(button.y - other.y) >= button.h).toBe(true);
    }
  }
}

describe('touchpanel', () => {
  it('ignores a tap on the swapped decoy for the first 250 ms after a dodge', () => {
    const e = start('stage-5');
    reach(e, 'touchpanel');
    const target = game(e, 'touchpanel').buttons.find(b => b.isTarget)!;
    e.dispatch({ type: 'touchpanel_pointer', x: target.x + target.w / 2, y: target.y + target.h / 2 });
    const decoy = game(e, 'touchpanel').buttons.find(b => b.x === target.x && b.y === target.y)!;
    expect(decoy.isTarget).toBe(false);
    e.step(249);
    const before = e.getSnapshot().battle;
    e.dispatch({ type: 'touchpanel_tap', buttonId: decoy.id });
    expect(e.getSnapshot().battle).toEqual(before);
    expect(e.drainEvents().some(event => event.type === 'touchpanel_decoy_hit')).toBe(false);
    e.step(1);
    e.dispatch({ type: 'touchpanel_tap', buttonId: decoy.id });
    expect(e.getSnapshot().battle!.mistakeCounts.touchpanel).toBe(1);
  });

  it('retries the unanswered final step with fresh buttons and requires a tap to win', () => {
    const e = start('stage-5');
    reach(e, 'touchpanel');
    play(e, e.getSnapshot());
    play(e, e.getSnapshot());
    const g = game(e, 'touchpanel');
    expect(g.stepIndex).toBe(g.totalSteps - 1);
    e.step(g.timeLeftMs - 100);
    const target = game(e, 'touchpanel').buttons.find(b => b.isTarget)!;
    e.dispatch({ type: 'touchpanel_pointer', x: target.x + target.w / 2, y: target.y + target.h / 2 });
    e.drainEvents();
    e.step(100);
    const retry = game(e, 'touchpanel');
    expect(retry).toMatchObject({
      stepIndex: g.stepIndex, timeLeftMs: Math.round(g.durationMs * 0.65), lastFeedback: '時間切れ！もう一回！',
    });
    assertButtons(retry.buttons);
    expect(retry.buttons.find(b => b.isTarget)).toMatchObject({ dodgeCharges: 2, exhaustedMs: 0 });
    expect(e.getSnapshot().battle).toMatchObject({ subPhase: 'minigame', mistakeCounts: { touchpanel: 1 } });
    expect(e.drainEvents().some(x => x.type === 'wave_cleared')).toBe(false);
    play(e, e.getSnapshot());
    expect(e.getSnapshot().battle!.subPhase).toBe('wave_transition');
    expect(finish(e).victory).toBe(true);
  });

  it('ends in failure if every panel retry goes unanswered', () => {
    const e = start();
    reach(e, 'touchpanel');
    e.drainEvents();
    e.step(60000);
    expect(e.getSnapshot().result).toMatchObject({ victory: false, finalSuspicion: 100 });
    expect(e.drainEvents().some(x => x.type === 'wave_cleared')).toBe(false);
  });

  it.each(STAGES)('stays in bounds and accepts every target by ID on $id', stage => {
    const e = start(stage.id);
    reach(e, 'touchpanel');
    const count = [1, 2, 2, 3, 3][stage.number - 1];
    expect(game(e, 'touchpanel').totalSteps).toBe(count);
    for (let i = 0; i < count; i++) {
      const g = game(e, 'touchpanel');
      expect(g.stepIndex).toBe(i);
      assertButtons(g.buttons);
      for (let frame = 0; frame < 25; frame++) {
        e.step(100);
        assertButtons(game(e, 'touchpanel').buttons);
      }
      e.dispatch({ type: 'touchpanel_tap', buttonId: g.buttons.find(button => button.isTarget)!.id });
    }
    expect(e.drainEvents().filter(x => x.type === 'touchpanel_step_hit')).toHaveLength(count);
    expect(finish(e).victory).toBe(true);
  });

  it.each<[StageId, number]>([['stage-1', 0], ['stage-2', 1], ['stage-5', 2]])('limits evasions on %s', (id, charges) => {
    const e = start(id);
    reach(e, 'touchpanel');
    const target = () => game(e, 'touchpanel').buttons.find(b => b.isTarget)!;
    const point = () => {
      const t = target();
      e.dispatch({ type: 'touchpanel_pointer', x: t.x + t.w / 2, y: t.y + t.h / 2 });
    };
    const before = target();
    expect(before.dodgeCharges).toBe(charges);
    for (let i = 0; i < charges; i++) {
      const pos = target();
      point();
      expect(target().exhaustedMs).toBe(950);
      expect(Math.hypot(pos.x - target().x, pos.y - target().y)).toBeGreaterThan(0.2);
      e.step(949);
      point();
      expect(target().dodgeCharges).toBe(charges - i - 1);
      e.step(1);
    }
    point();
    expect(e.drainEvents().filter(x => x.type === 'touchpanel_dodge')).toHaveLength(charges);
    e.dispatch({ type: 'touchpanel_tap', buttonId: before.id });
    expect(e.drainEvents().some(x => x.type === 'touchpanel_step_hit')).toBe(true);
  });

  it('handles decoys, misses, stale IDs and timeout without getting stuck', () => {
    const e = start();
    reach(e, 'touchpanel');
    const before = e.getSnapshot().battle!;
    e.dispatch({ type: 'touchpanel_tap', buttonId: 'stale' });
    expect(e.getSnapshot().battle).toEqual(before);
    e.dispatch({ type: 'touchpanel_miss' });
    expect(game(e, 'touchpanel').lastFeedback).toBe('空振り！');
    expect(e.getSnapshot().battle!.suspicion).toBe(before.suspicion + 5);
    tapDecoy(e, 'errand');
    expect(e.drainEvents()).toContainEqual(expect.objectContaining({ type: 'touchpanel_decoy_hit', decoyKind: 'errand' }));
    expect(game(e, 'touchpanel').lastFeedback).toBeTruthy();
    const initial = e.getSnapshot().battle!.suspicion;
    e.step(game(e, 'touchpanel').timeLeftMs);
    expect(e.getSnapshot().battle!.suspicion).toBeGreaterThanOrEqual(initial + 26);
    expect(e.getSnapshot().battle!.mistakeCounts.touchpanel).toBe(3);
    expect(finish(e).victory).toBe(true);
  });
});
