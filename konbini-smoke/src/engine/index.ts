import { DEFAULT_LOADOUT, DISGUISE_BY_ID, STAGES, STAGE_BY_ID } from '../shared/catalog';
import type { KonbiniEngine } from '../shared/engineApi';
import type { BattleState, GameEvent, GameSnapshot, StageId, StorageLike } from '../shared/types';
import { Run } from './battle';
import { recordResult } from './endings';
import { Wave } from './minigames';
import { createRandom } from './rng';
import { computeStats } from './stats';
import { browserStorage, defaultSave, readSave, writeSave } from './storage';

export function createKonbiniEngine(options: { seed?: number; storage?: StorageLike } = {}): KonbiniEngine {
  const storage = options.storage ?? browserStorage();
  const random = createRandom(options.seed ?? Date.now());
  const events: GameEvent[] = [];
  const state: GameSnapshot = {
    phase: 'title', selectedStageId: STAGES[0].id, loadout: { ...DEFAULT_LOADOUT },
    computedStats: computeStats(DEFAULT_LOADOUT), save: readSave(storage), battle: null, result: null,
  };
  let run: Run | null = null;
  let wave: Wave | null = null;

  function leaveBattle(phase: 'title' | 'prep') {
    state.phase = phase;
    state.battle = state.result = run = wave = null;
  }

  function selectStage(id: StageId = state.selectedStageId) {
    if (state.phase !== 'battle' && Object.hasOwn(STAGE_BY_ID, id)) state.selectedStageId = id;
  }

  function start(mode: BattleState['mode'], id: StageId) {
    const stage = Object.hasOwn(STAGE_BY_ID, id) ? STAGE_BY_ID[id] : STAGES[0];
    state.selectedStageId = stage.id;
    state.phase = 'battle';
    state.result = null;
    wave = null;
    run = new Run(stage, mode, state.computedStats, state.loadout, random, event => events.push(event));
    state.battle = run.battle;
  }

  function beginWave(active: Run) {
    active.battle.subPhase = 'minigame';
    active.battle.subPhaseTimerMs = 0;
    wave = new Wave(active);
    active.updateVisuals();
  }

  function outro(b: BattleState) {
    b.subPhase = 'outro';
    b.subPhaseTimerMs = 950;
    wave = null;
  }

  function resolve(active: Run, challenge: Wave) {
    const b = active.battle;
    if (b.suspicion >= 100) {
      outro(b);
    } else if (challenge.quality) {
      const game = challenge.game;
      let scoreBonus: number;
      if (challenge.quality === 'bruised') {
        b.combo = 0;
        scoreBonus = active.reward(120, 0, false);
      } else {
        const clean = challenge.quality === 'clean';
        const base = clean ? 350 + Math.round(150 * game.timeLeftMs / game.durationMs) : 270;
        scoreBonus = active.reward(base + 15 * Math.min(b.combo, 10), clean ? 10 : 3);
      }
      active.suspect(-4);
      b.progress = (b.waveIndex + 1) / b.totalWaves;
      active.emit({ type: 'wave_cleared', waveIndex: b.waveIndex, kind: game.kind, scoreBonus });
      b.subPhase = 'wave_transition';
      b.subPhaseTimerMs = 1600;
      b.activeMinigame = null;
      wave = null;
    }
    active.updateVisuals();
  }

  function advancePhase(active: Run) {
    const b = active.battle;
    if (b.subPhase === 'intro') beginWave(active);
    else if (b.subPhase === 'wave_transition') {
      if (b.waveIndex + 1 < b.totalWaves) {
        b.waveIndex++;
        beginWave(active);
      } else if (b.mode === 'endless') {
        active.nextStore(STAGES[(b.endlessWave + 1) % STAGES.length]);
        state.selectedStageId = b.stageId;
        active.updateVisuals();
      } else outro(b);
    } else if (b.subPhase === 'outro') {
      const result = recordResult(active, b.suspicion < 100, state.save);
      state.result = result;
      state.phase = 'result';
      state.battle = run = null;
      writeSave(storage, state.save);
      const { victory, endingId, rank, score } = result;
      active.emit({ type: 'battle_finished', victory, endingId, rank, score });
    }
  }

  function step(dtMs: number) {
    if (!run || run.battle.paused || !Number.isFinite(dtMs) || dtMs <= 0) return;
    // Bound work after a suspended tab. Split at phase and gadget boundaries as well.
    let remaining = Math.min(dtMs, 60000);
    while (run && remaining > 0) {
      const b: BattleState = run.battle;
      let ms = Math.min(25, remaining);
      if (b.gadgetActiveMs > 0) ms = Math.min(ms, b.gadgetActiveMs);
      if (!wave) ms = Math.min(ms, b.subPhaseTimerMs);
      remaining -= ms;
      b.elapsedMs += ms;
      wave?.advance(ms);
      b.gadgetActiveMs = Math.max(0, b.gadgetActiveMs - ms);
      if (wave) {
        resolve(run, wave);
      } else {
        b.subPhaseTimerMs -= ms;
        if (b.subPhaseTimerMs <= 0) advancePhase(run);
      }
    }
  }

  return {
    getSnapshot: () => structuredClone(state),
    drainEvents: () => events.splice(0),
    selectStage,
    openPrep(id) {
      leaveBattle('prep');
      selectStage(id);
    },
    setLoadout(partial) {
      if (state.phase === 'battle') return;
      const next = { ...state.loadout };
      for (const slot of ['head', 'body', 'prop'] as const) {
        const id = partial[slot];
        if (id && state.save.unlockedItems.includes(id) && DISGUISE_BY_ID[id].slot === slot) {
          Object.assign(next, { [slot]: id });
        }
      }
      state.loadout = next;
      state.computedStats = computeStats(next);
    },
    startStage: (id = state.selectedStageId) => start('stage', id),
    startEndless: () => start('endless', STAGES[0].id),
    step,
    dispatch(input) {
      if (!run || run.battle.paused) return;
      if (run.battle.subPhase === 'intro' && input.type === 'skip_intro') beginWave(run);
      else if (wave) {
        wave.input(input);
        resolve(run, wave);
      }
    },
    setPaused(paused) {
      if (run) run.battle.paused = paused;
    },
    setMuted(muted) {
      state.save.muted = muted;
      writeSave(storage, state.save);
    },
    returnToTitle: () => leaveBattle('title'),
    resetSave() {
      leaveBattle('title');
      events.length = 0;
      state.selectedStageId = STAGES[0].id;
      state.loadout = { ...DEFAULT_LOADOUT };
      state.computedStats = computeStats(state.loadout);
      state.save = defaultSave();
      writeSave(storage, state.save);
    },
  };
}
