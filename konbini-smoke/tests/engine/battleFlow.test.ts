import { describe, expect, it } from 'vitest';
import { createRandom } from '../../src/engine/rng';
import { ENDINGS, STAGES, VOICE_LINES } from '../../src/shared/catalog';
import type { KonbiniEngine } from '../../src/shared/engineApi';
import type { EndingId, EngineInput, GameSnapshot, StageId } from '../../src/shared/types';
import { answer, finish, freshEngine, game, play, reach, start, tapDecoy, until } from './play';

describe('battle lifecycle', () => {
  it.each(STAGES)('selects and clears $id from a fresh save with the proper rewards', stage => {
    const e = freshEngine(38);
    e.openPrep();
    e.selectStage(stage.id);
    expect(e.getSnapshot()).toMatchObject({ phase: 'prep', selectedStageId: stage.id });
    e.startStage();
    expect(e.drainEvents()).toEqual([{ type: 'door_chime', stageId: stage.id }]);
    e.step(1799);
    expect(e.getSnapshot().battle).toMatchObject({ subPhase: 'intro', subPhaseTimerMs: 1, activeMinigame: null });
    e.step(1);
    expect(e.getSnapshot().battle).toMatchObject({ subPhase: 'minigame', waveIndex: 0, totalWaves: stage.waves.length });
    until(e, s => s.battle?.subPhase === 'wave_transition' && s.battle.progress === 1);
    const transition = e.getSnapshot().battle!;
    e.step(transition.subPhaseTimerMs);
    expect(e.getSnapshot().battle).toMatchObject({ subPhase: 'outro', subPhaseTimerMs: 950 });
    e.step(949);
    expect(e.getSnapshot().phase).toBe('battle');
    e.step(1);
    const { phase, result, save } = e.getSnapshot();
    expect(phase).toBe('result');
    expect(result).toMatchObject({
      victory: true, stageId: stage.id, rank: 'SSS', endingId: 'win-cocoa', isNewEnding: true, isNewBest: true,
      newlyUnlockedItems: stage.unlocksOnClear, endlessCleared: 0,
    });
    expect(result!.receiptItems).toContainEqual({ name: stage.receiptProductName, price: stage.receiptPrice });
    expect(save.clearedStages).toEqual([stage.id]);
    expect(save.stageBestScores[stage.id]).toBe(result!.score);
    expect(save.stageBestRanks[stage.id]).toBe(result!.rank);
    expect(save.unlockedItems).toEqual(expect.arrayContaining(stage.unlocksOnClear));
    e.step(60000);
    const events = e.drainEvents();
    expect(events.filter(x => x.type === 'wave_start').map(x => x.kind)).toEqual(stage.waves.map(x => x.kind));
    expect(events.filter(x => x.type === 'wave_cleared').map(x => x.kind)).toEqual(stage.waves.map(x => x.kind));
    expect(events.filter(x => x.type === 'battle_finished')).toHaveLength(1);
    expect(e.getSnapshot().save.totalRuns).toBe(1);
  });

  it('unlocks every outfit, keeps better results and does not grant duplicate rewards', () => {
    const e = freshEngine(38);
    for (const stage of STAGES) {
      e.startStage(stage.id);
      finish(e);
    }
    expect(e.getSnapshot().save.unlockedItems).toHaveLength(15);
    const best = e.getSnapshot().save.stageBestScores['stage-1'];
    e.setLoadout({ head: 'cardboard-dandy', body: 'muscle-balloon', prop: 'canned-black-coffee' });
    expect(e.getSnapshot().computedStats.activeSynergyId).toBe('synergy-century-end');
    e.setLoadout({ head: 'oil-marker-beard', body: 'dad-oversize-suit', prop: 'fake-car-keys' });
    e.startStage('stage-1');
    reach(e, 'touchpanel');
    tapDecoy(e);
    const result = finish(e);
    expect(result.newlyUnlockedItems).toEqual([]);
    expect(result.isNewBest).toBe(false);
    expect(e.getSnapshot().save.stageBestScores['stage-1']).toBe(best);
    expect(e.getSnapshot().save.stageBestRanks['stage-1']).toBe('SSS');
    e.returnToTitle();
    expect(e.getSnapshot()).toMatchObject({ phase: 'title', battle: null, result: null });
  });

  it('keeps snapshots deeply isolated, leaves queued events intact, and reproduces seeded runs', () => {
    const a = start('stage-3');
    const b = start('stage-3');
    const snapshot = a.getSnapshot();
    const g = snapshot.battle!.activeMinigame!;
    if (g.kind !== 'interrogation') throw new Error('Wrong challenge');
    g.choices[0].text = 'changed';
    snapshot.save.unlockedItems.length = 0;
    snapshot.battle!.mistakeCounts.voice++;
    snapshot.computedStats.stealth = 0;
    expect(a.getSnapshot()).toEqual(b.getSnapshot());
    expect(a.getSnapshot().battle).not.toBe(a.getSnapshot().battle);
    const events = a.drainEvents();
    expect(events.map(x => x.type)).toEqual(['door_chime', 'wave_start']);
    expect(events).toEqual(b.drainEvents());
    expect(a.drainEvents()).toEqual([]);
    expect(finish(a)).toEqual(finish(b));
    expect(a.drainEvents()).toEqual(b.drainEvents());
  });

  it('ignores invalid deltas, chunks huge deltas, and freezes time and input on pause', () => {
    const e = start();
    e.setPaused(true);
    const paused = e.getSnapshot();
    e.dispatch({ type: 'balance_steer', dir: 1 });
    e.dispatch({ type: 'use_gadget' });
    e.step(1e30);
    expect(e.getSnapshot()).toEqual(paused);
    e.setPaused(false);
    const before = e.getSnapshot();
    for (const bad of [0, -1, NaN, Infinity, -Infinity]) e.step(bad);
    expect(e.getSnapshot()).toEqual(before);
    e.step(1e30);
    expect(e.getSnapshot().phase).toBe('result');
    expect(e.drainEvents().filter(x => x.type === 'mustache_peel_warn')).toHaveLength(1);
  });

  it('ignores a second gadget press while active without spending another charge', () => {
    const e = start();
    e.dispatch({ type: 'use_gadget' });
    e.step(1000);
    const before = e.getSnapshot().battle!;
    expect(before).toMatchObject({ gadgetChargesLeft: 1, gadgetActiveMs: 1600 });
    e.dispatch({ type: 'use_gadget' });
    expect(e.getSnapshot().battle).toEqual(before);
    expect(e.drainEvents().filter(x => x.type === 'gadget_activated')).toHaveLength(1);
  });

  it('uses the equipped gadget with bounded charges, immediate relief and 2600ms of slow motion', () => {
    const a = start();
    const b = start();
    for (const e of [a, b]) {
      e.dispatch({ type: 'balance_steer', dir: 1 });
      e.step(1250);
      e.dispatch({ type: 'balance_steer', dir: 0 });
    }
    const before = a.getSnapshot().battle!;
    a.dispatch({ type: 'use_gadget' });
    const after = a.getSnapshot().battle!;
    expect(after.suspicion).toBe(Math.max(0, before.suspicion - 18));
    expect(after.sweat).toBe(Math.max(0, before.sweat - 15));
    expect(after.dandyMeter).toBeGreaterThan(before.dandyMeter);
    expect(after.gadgetChargesLeft).toBe(1);
    expect(after.gadgetActiveMs).toBe(2600);
    a.step(2600);
    b.step(1300);
    expect(game(a, 'balance').timeLeftMs).toBe(game(b, 'balance').timeLeftMs);
    expect(game(a, 'balance').tilt).toBeCloseTo(game(b, 'balance').tilt, 1);
    expect(a.getSnapshot().battle!.gadgetActiveMs).toBe(0);
    a.dispatch({ type: 'use_gadget' });
    a.dispatch({ type: 'use_gadget' });
    expect(a.getSnapshot().battle!.gadgetChargesLeft).toBe(0);
    expect(a.drainEvents().filter(x => x.type === 'gadget_activated')).toHaveLength(2);
  });

  it('signals danger once per upward crossing and reacts visibly to stress', () => {
    const e = start();
    reach(e, 'touchpanel');
    for (let i = 0; i < 4; i++) tapDecoy(e);
    e.step(300);
    const b = e.getSnapshot().battle!;
    expect(b.clerkMood).toBe('furious');
    expect(b.protagonistExpression).toBe('panic');
    expect(b.beardDripLevel).toBeGreaterThan(0);
    expect(b.brotherPeekAmount).toBeGreaterThan(0);
    expect(b.suitInflation).toBeLessThan(1);
    expect(e.drainEvents().filter(x => x.type === 'suspicion_danger')).toHaveLength(1);
    e.dispatch({ type: 'use_gadget' });
    expect(e.getSnapshot().battle!.suspicion).toBeLessThan(75);
    tapDecoy(e, 'errand');
    expect(e.drainEvents().filter(x => x.type === 'suspicion_danger')).toHaveLength(1);
  });

  it('cools sweat and resets mistakes between endless stores', () => {
    const e = freshEngine();
    e.startEndless();
    reach(e, 'voice');
    expect(VOICE_LINES).toContain(game(e, 'voice').targetLine);
    reach(e, 'touchpanel');
    for (let i = 0; i < 4; i++) tapDecoy(e);
    const before = e.getSnapshot().battle!;
    expect(before.sweat).toBeGreaterThan(45);
    expect(before.mistakeCounts.touchpanel).toBe(4);
    play(e, e.getSnapshot());
    expect(e.getSnapshot().battle!.subPhaseTimerMs).toBe(1600);
    e.step(1600);
    const after = e.getSnapshot().battle!;
    expect(after.endlessWave).toBe(1);
    expect(after.sweat).toBeCloseTo(before.sweat - 45);
    expect(Object.values(after.mistakeCounts)).toEqual([0, 0, 0, 0, 0]);
  });

  it('cycles clerks in endless, raises difficulty, and saves the streak when busted', () => {
    const e = freshEngine(7);
    e.startEndless();
    const questions = new Set<string>();
    for (let i = 0; i < 6; i++) {
      const b = e.getSnapshot().battle!;
      expect(b.stageId).toBe(STAGES[i % 5].id);
      expect(b.endlessWave).toBe(i);
      e.dispatch({ type: 'skip_intro' });
      if (i === 5) expect(game(e, 'balance').sweetHalfWidth).toBeLessThan(0.48);
      until(e, s => s.battle!.endlessWave > i, s => {
        const g = s.battle?.activeMinigame;
        if (g?.kind === 'interrogation' && !g.lastOutcome) {
          expect(questions.has(g.questionId)).toBe(false);
          questions.add(g.questionId);
        }
        play(e, s);
      });
    }
    expect(questions.size).toBe(7);
    reach(e, 'touchpanel');
    for (let i = 0; i < 5; i++) tapDecoy(e);
    const result = finish(e);
    expect(result).toMatchObject({ victory: false, mode: 'endless', endlessCleared: 6, isNewBest: true });
    expect(e.getSnapshot().save).toMatchObject({ endlessBestScore: result.score, endlessBestStores: 6, totalRuns: 1 });
    e.startEndless();
    e.step(60000);
    expect(e.getSnapshot().save.endlessBestStores).toBe(6);
  });
});

function missGaze(e: KonbiniEngine, count: number) {
  reach(e, 'gaze');
  for (let i = 0; i < count; i++) {
    until(e, s => {
      const g = s.battle!.activeMinigame!;
      return g.kind === 'gaze' && !g.cooldownMs && (g.scanPos < g.weakSpotStart || g.scanPos > g.weakSpotEnd);
    }, () => {});
    const before = e.getSnapshot().battle!.suspicion;
    e.dispatch({ type: 'gaze_dodge' });
    // A third strike ends the wave and receives the usual four points of relief.
    expect(e.getSnapshot().battle!.suspicion).toBeCloseTo(before + (i === 2 ? 6 : 10));
  }
  expect(e.getSnapshot().battle!.mistakeCounts.gaze).toBe(count);
}

function slip(e: KonbiniEngine, count: number) {
  e.dispatch({ type: 'balance_steer', dir: 1 });
  until(e, s => s.battle!.mistakeCounts.balance === count, () => {});
}

function replay(stage: StageId, loadout: Parameters<KonbiniEngine['setLoadout']>[0] = {}) {
  const e = start();
  expect(finish(e).endingId).toBe('win-cocoa');
  e.setLoadout(loadout);
  e.startStage(stage);
  return e;
}

function imperfectWin(stage: StageId, loadout?: Parameters<KonbiniEngine['setLoadout']>[0]) {
  const e = replay(stage, loadout);
  reach(e, 'touchpanel');
  tapDecoy(e);
  return e;
}

it('gives cocoa on the first win even after a loss and an SSS boss clear', () => {
  const e = start();
  e.step(60000);
  expect(e.getSnapshot().save.totalWins).toBe(0);
  e.startStage('stage-5');
  expect(finish(e)).toMatchObject({ endingId: 'win-cocoa', rank: 'SSS' });
  expect(e.getSnapshot().save.totalWins).toBe(1);
});

it('requires dandy meter even with the default hardboiled synergy', () => {
  const e = imperfectWin('stage-1');
  expect(e.getSnapshot().computedStats.activeSynergyId).toBe('synergy-hardboiled');
  expect(finish(e)).toMatchObject({ endingId: 'win-cocoa', isNewEnding: false });
});

it('withholds SSS from a slow clear even without mistakes', () => {
  const e = replay('stage-1');
  reach(e, 'touchpanel');
  e.step(9000);
  expect(e.getSnapshot().battle!.suspicion).toBeLessThan(15);
  expect(finish(e).rank).toBe('SS');
});

const routes: Record<EndingId, () => KonbiniEngine> = {
  'win-perfect': () => replay('stage-1'),
  'win-cocoa': () => start(),
  'win-dandy': () => imperfectWin('stage-2'),
  'win-suspicious-legend': () => imperfectWin('stage-1', { head: 'papa-sunglasses', body: 'platform-geta' }),
  'win-boss-clear': () => imperfectWin('stage-5'),
  'fail-mustache': () => {
    const e = start('stage-1', 2);
    slip(e, 2);
    until(e, s => s.battle!.mistakeCounts.balance === 3, () => {
      const { tilt } = game(e, 'balance');
      e.dispatch({ type: 'balance_steer', dir: tilt > 0.09 ? -1 : tilt < -0.09 ? 1 : 0 });
    });
    expect(game(e, 'balance').mustachePeel).toBeCloseTo(0.2);
    e.dispatch({ type: 'balance_fix_mustache' });
    expect(game(e, 'balance').mustachePeel).toBe(0);
    reach(e, 'touchpanel');
    tapDecoy(e);
    return e;
  },
  'fail-stack-collapse': () => {
    const e = start();
    slip(e, 3);
    reach(e, 'touchpanel');
    tapDecoy(e);
    return e;
  },
  'fail-voice-crack': () => {
    const e = start();
    reach(e, 'voice');
    until(e, s => s.battle?.subPhase === 'outro', () => {});
    return e;
  },
  'fail-interrogation': () => {
    const e = start('stage-4', 5);
    slip(e, 1);
    missGaze(e, 3);
    reach(e, 'interrogation');
    answer(e, 'gamble');
    expect(game(e, 'interrogation').lastOutcome).toBe('bluff_fail');
    e.step(750);
    answer(e, 'gamble');
    expect(game(e, 'interrogation').lastOutcome).toBe('bluff_fail');
    return e;
  },
  'fail-touchpanel': () => {
    const e = start();
    reach(e, 'touchpanel');
    for (let i = 0; i < 5; i++) tapDecoy(e);
    return e;
  },
  'fail-mom': () => {
    const e = start();
    reach(e, 'touchpanel');
    for (let i = 0; i < 5; i++) tapDecoy(e, 'mom');
    return e;
  },
  'fail-sweat': () => {
    const e = start('stage-2');
    slip(e, 1);
    reach(e, 'interrogation');
    e.step(game(e, 'interrogation').timeLeftMs);
    missGaze(e, 2);
    e.step(game(e, 'gaze').timeLeftMs);
    expect(e.getSnapshot().battle!.sweat).toBeGreaterThanOrEqual(92);
    return e;
  },
};

it.each(ENDINGS)('reaches $id via player inputs, records the ending and prints a receipt', ending => {
  const e = routes[ending.id]();
  const previous = e.getSnapshot().save.unlockedEndings;
  const result = finish(e);
  expect(result.endingId).toBe(ending.id);
  expect(result.victory).toBe(ending.victory);
  expect(result.rank === 'F').toBe(!ending.victory);
  expect(result.isNewEnding).toBe(true);
  expect(e.getSnapshot().save.unlockedEndings).toEqual([...previous, ending.id]);
  expect(result.receiptItems.length).toBeGreaterThan(2);
  if (!result.victory) {
    expect(result.finalSuspicion).toBe(100);
    expect(result.receiptItems.reduce((sum, item) => sum + item.price, 0)).toBe(0);
  }
});

function checkNumbers(data: unknown) {
  if (typeof data === 'number' && !Number.isFinite(data)) throw new Error('Non-finite number in simulation');
  if (data && typeof data === 'object') for (const value of Object.values(data)) checkNumbers(value);
}

it('survives 5000 varied frame intervals and inputs with no non-finite values or stalled runs', () => {
  const e = start();
  const random = createRandom(1988);
  let completed = 0;
  let lastEnd = 0;
  const inputs: EngineInput[] = [
    { type: 'balance_steer', dir: -1 }, { type: 'balance_steer', dir: 1 }, { type: 'balance_fix_mustache' },
    { type: 'voice_hold', holding: true }, { type: 'voice_hold', holding: false }, { type: 'gaze_dodge' },
    { type: 'interrogation_answer', choiceIndex: 2 }, { type: 'touchpanel_miss' }, { type: 'use_gadget' },
    { type: 'touchpanel_pointer', x: 0.3, y: 0.6 },
  ];
  for (let frame = 0; frame < 5000; frame++) {
    const s: GameSnapshot = e.getSnapshot();
    checkNumbers(s);
    if (s.phase === 'result') {
      completed++;
      lastEnd = frame;
      e.drainEvents();
      e.startStage(random.pick(STAGES).id);
    } else {
      const b = s.battle!;
      for (const value of [b.suspicion, b.sweat, b.dandyMeter, b.progress * 100]) {
        if (value < 0 || value > 100) throw new Error('Out-of-bounds meter ' + value);
      }
      if (random.next() < 0.3) play(e, s);
      else e.dispatch(random.pick(inputs));
    }
    e.step(random.next() * 180 + 1);
    if (frame - lastEnd > 900) throw new Error('Run stalled');
  }
  expect(completed).toBeGreaterThan(10);
});

it('exhausts all 30 questions before recycling and stays playable through 35 stores', () => {
  const e = freshEngine(77);
  e.startEndless();
  let visit = -1;
  const deck = new Set<string>();
  const currentVisit = new Set<string>();
  let draws = 0;
  until(e, s => s.battle?.endlessWave === 35, s => {
    const b = s.battle!;
    const g = b.activeMinigame;
    if (g?.kind === 'interrogation' && !g.lastOutcome) {
      if (visit !== b.endlessWave) {
        visit = b.endlessWave;
        currentVisit.clear();
      }
      if (deck.size === 30) deck.clear();
      expect(deck.has(g.questionId)).toBe(false);
      expect(currentVisit.has(g.questionId)).toBe(false);
      deck.add(g.questionId);
      currentVisit.add(g.questionId);
      draws++;
    }
    play(e, s);
  }, 18000);
  expect(draws).toBeGreaterThan(60);
});
