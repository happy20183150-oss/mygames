import { DISGUISE_BY_ID } from '../shared/catalog';
import type {
  BattleState, DisguiseLoadout, GameEvent, LoadoutStats, MinigameState, StageDef,
} from '../shared/types';
import { clamp } from './stats';
import type { Random } from './rng';

function newMistakeCounts(): BattleState['mistakeCounts'] {
  return { balance: 0, voice: 0, interrogation: 0, gaze: 0, touchpanel: 0 };
}

export function waveProgress(game: MinigameState) {
  switch (game.kind) {
    case 'balance': return game.stabilityProgress;
    case 'voice': return game.spokenProgress;
    case 'gaze': return game.dodgesLanded / game.dodgesRequired;
    case 'touchpanel': return game.stepIndex / game.totalSteps;
    case 'interrogation': return (game.roundIndex + Number(game.lastOutcome !== null)) / game.totalRounds;
  }
}

export class Run {
  readonly battle: BattleState;
  readonly questions = new Set<string>();
  storeStart = 0;
  momCalled = false;
  peelRisk = false;

  constructor(
    stage: StageDef,
    mode: BattleState['mode'],
    readonly stats: LoadoutStats,
    readonly loadout: DisguiseLoadout,
    readonly random: Random,
    readonly emit: (event: GameEvent) => void,
  ) {
    this.battle = {
      mode, stageId: stage.id, endlessWave: 0, subPhase: 'intro', subPhaseTimerMs: 1800,
      suspicion: 0, sweat: 0, progress: 0, score: 0, combo: 0, maxCombo: 0, dandyMeter: 0,
      gadgetChargesLeft: stats.gadgetCharges, gadgetActiveMs: 0,
      waveIndex: 0, totalWaves: stage.waves.length, activeMinigame: null,
      paused: false, elapsedMs: 0,
      mistakeCounts: newMistakeCounts(),
      clerkMood: 'calm', protagonistExpression: 'cool', beardDripLevel: 0,
      suitInflation: 1, brotherPeekAmount: 0,
    };
    this.emit({ type: 'door_chime', stageId: stage.id });
  }

  nextStore(stage: StageDef) {
    const b = this.battle;
    this.storeStart = b.elapsedMs;
    this.peelRisk = false;
    b.endlessWave++;
    b.stageId = stage.id;
    b.totalWaves = stage.waves.length;
    b.waveIndex = 0;
    b.progress = 0;
    b.subPhase = 'intro';
    b.subPhaseTimerMs = 1800;
    b.gadgetChargesLeft = Math.min(this.stats.gadgetCharges, b.gadgetChargesLeft + 1);
    b.gadgetActiveMs = 0;
    this.suspect(-18);
    b.sweat = Math.max(0, b.sweat - 45);
    b.mistakeCounts = newMistakeCounts();
    this.emit({ type: 'door_chime', stageId: stage.id });
  }

  suspect(amount: number) {
    const b = this.battle;
    const previous = b.suspicion;
    b.suspicion = clamp(previous + amount, 0, 100);
    if (previous < 75 && b.suspicion >= 75) {
      this.emit({ type: 'suspicion_danger', suspicion: b.suspicion });
    }
  }

  mistake(amount: number) {
    const b = this.battle;
    b.combo = 0;
    b.mistakeCounts[b.activeMinigame!.kind]++;
    b.sweat = clamp(b.sweat + amount * (0.64 - 0.003 * this.stats.sweatResist), 0, 100);
    this.suspect(amount);
  }

  reward(points: number, dandy: number, combo = true) {
    const b = this.battle;
    if (combo) b.maxCombo = Math.max(b.maxCombo, ++b.combo);
    b.dandyMeter = clamp(b.dandyMeter + dandy, 0, 100);
    const gained = Math.round(points * this.stats.scoreMultiplier);
    b.score += gained;
    return gained;
  }

  gadget() {
    const b = this.battle;
    if (!b.gadgetChargesLeft || b.gadgetActiveMs > 0) return;
    const propId = this.loadout.prop;
    const prop = DISGUISE_BY_ID[propId];
    const suspicionDrop = prop.gadgetSuspicionDrop ?? 0;
    b.gadgetChargesLeft--;
    b.gadgetActiveMs = 2600;
    this.suspect(-suspicionDrop);
    b.sweat = Math.max(0, b.sweat - (prop.gadgetSweatDrop ?? 0));
    b.dandyMeter = Math.min(100, b.dandyMeter + 10);
    this.emit({ type: 'gadget_activated', propId, suspicionDrop });
  }

  updateVisuals() {
    const b = this.battle;
    const game = b.activeMinigame;
    if (game) b.progress = clamp((b.waveIndex + waveProgress(game)) / b.totalWaves);
    const peel = game?.kind === 'balance' ? game.mustachePeel : 0;
    const lean = game?.kind === 'balance' ? Math.abs(game.tilt) : 0;
    const warning = game?.kind === 'balance' && game.brotherSneezeWarningMs > 0;
    const impressed = b.dandyMeter >= 65 && b.suspicion < 35;
    b.clerkMood = b.suspicion >= 85 ? 'furious' : b.suspicion >= 55 ? 'suspicious' :
      impressed ? 'impressed' : b.suspicion >= 25 ? 'curious' : 'calm';
    b.protagonistExpression = b.suspicion >= 100 ? 'busted' :
      b.suspicion >= 75 || lean > 0.85 ? 'panic' :
      b.sweat > 48 || b.suspicion > 42 || peel > 0.45 ? 'sweating' :
      impressed || b.gadgetActiveMs > 0 ? 'dandy' : 'cool';
    b.beardDripLevel = clamp(b.sweat / 105 + 0.6 * peel);
    b.suitInflation = clamp(1 - b.sweat * 0.005 - b.suspicion * 0.002 + 0.03 * Math.sin(b.elapsedMs / 370));
    b.brotherPeekAmount = clamp(lean * 0.65 + b.suspicion * 0.004 + (warning ? 0.45 : 0));
  }
}
