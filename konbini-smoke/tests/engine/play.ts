import { createKonbiniEngine } from '../../src/engine';
import type { KonbiniEngine } from '../../src/shared/engineApi';
import type { GameSnapshot, InterrogationTone, MinigameKind, MinigameState, StageId } from '../../src/shared/types';

// Keep simulation tests independent of the host's localStorage settings.
export function freshEngine(seed = 38) {
  return createKonbiniEngine({ seed, storage: { getItem: () => null, setItem: () => {} } });
}

export function start(stageId: StageId = 'stage-1', seed = 38) {
  const engine = freshEngine(seed);
  engine.startStage(stageId);
  engine.dispatch({ type: 'skip_intro' });
  return engine;
}

export function game<K extends MinigameKind>(e: KonbiniEngine, kind: K) {
  const current = e.getSnapshot().battle?.activeMinigame;
  if (current?.kind !== kind) throw new Error('Expected ' + kind + ', got ' + JSON.stringify(e.getSnapshot().battle));
  return current as Extract<MinigameState, { kind: K }>;
}

// Play through the public API, reacting to the same state available to the UI.
export function play(e: KonbiniEngine, snapshot: GameSnapshot) {
  const b = snapshot.battle!;
  const g = b.activeMinigame;
  if (b.subPhase === 'intro') e.dispatch({ type: 'skip_intro' });
  if (b.subPhase !== 'minigame' || !g) return;
  switch (g.kind) {
    case 'balance':
      if (g.mustacheNeedsFix) e.dispatch({ type: 'balance_fix_mustache' });
      e.dispatch({ type: 'balance_steer', dir: g.tilt > 0.09 ? -1 : g.tilt < -0.09 ? 1 : 0 });
      break;
    case 'voice':
      e.dispatch({ type: 'voice_hold', holding: g.pitch > 0.5 });
      break;
    case 'interrogation':
      e.dispatch({ type: 'interrogation_answer', choiceIndex: g.choices.find(c => c.tone === 'dandy')!.index });
      break;
    case 'gaze':
      if (Math.abs(g.scanPos - (g.weakSpotStart + g.weakSpotEnd) / 2) < 0.03) e.dispatch({ type: 'gaze_dodge' });
      break;
    case 'touchpanel':
      e.dispatch({ type: 'touchpanel_tap', buttonId: g.buttons.find(x => x.isTarget)!.id });
      break;
  }
}

export function until(e: KonbiniEngine, done: (s: GameSnapshot) => boolean,
  action: (s: GameSnapshot) => void = s => play(e, s), limit = 1800) {
  for (let i = 0; i < limit; i++) {
    const s = e.getSnapshot();
    if (done(s)) return s;
    if (s.phase !== 'battle') throw new Error('Run stopped early: ' + JSON.stringify(s.result));
    action(s);
    e.step(50);
  }
  throw new Error('No progress: ' + JSON.stringify(e.getSnapshot().battle));
}

export function reach(e: KonbiniEngine, kind: MinigameKind) {
  until(e, s => s.battle?.subPhase === 'minigame' && s.battle.activeMinigame?.kind === kind);
}

export function finish(e: KonbiniEngine) {
  return until(e, s => s.phase === 'result').result!;
}

export function answer(e: KonbiniEngine, tone: InterrogationTone) {
  const choiceIndex = game(e, 'interrogation').choices.find(c => c.tone === tone)!.index;
  e.dispatch({ type: 'interrogation_answer', choiceIndex });
}

export function tapDecoy(e: KonbiniEngine, decoy: 'minor' | 'mom' | 'errand' = 'minor') {
  const buttonId = game(e, 'touchpanel').buttons.find(b => b.decoyKind === decoy)!.id;
  e.dispatch({ type: 'touchpanel_tap', buttonId });
}
