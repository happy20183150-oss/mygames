import { INTERROGATION_QUESTIONS, STAGE_BY_ID, VOICE_LINES } from '../shared/catalog';
import type {
  BalanceState, EngineInput, GazeState, InterrogationChoiceDef, InterrogationOutcome, InterrogationState,
  MinigameState, PropId, TouchPanelState, VoiceState,
} from '../shared/types';
import type { Run } from './battle';
import { buildPanel, dodgePointer, movePanel } from './panel';
import { clamp, tuning } from './stats';

const propQuestions: Partial<Record<PropId, string>> = {
  'nikkei-newspaper': 'q-news', 'fake-car-keys': 'q-key', 'canned-black-coffee': 'q-coffee',
};

export class Wave {
  readonly game: MinigameState;
  readonly stage;
  readonly tune;
  readonly durationMs;
  quality: 'clean' | 'narrow' | 'bruised' | null = null;
  private readonly visitQuestions = new Set<string>();
  private order: InterrogationChoiceDef[] = [];
  private hadQuizFailure = false;
  private sneezeAt = 0;
  private windPhase = 0;
  private offKeyMs = 0;
  private feedbackMs = 0;

  constructor(private readonly run: Run) {
    const { battle, random, stats } = run;
    this.stage = STAGE_BY_ID[battle.stageId];
    const wave = this.stage.waves[battle.waveIndex];
    const level = Math.min(0.36, battle.endlessWave * 0.018);
    this.tune = tuning(stats, wave.intensity + level, run.loadout.prop);
    this.durationMs = wave.durationMs;
    const clock = { timeLeftMs: wave.durationMs, durationMs: wave.durationMs };
    const stage = this.stage.number;
    switch (wave.kind) {
      case 'balance':
        this.sneezeAt = 2350 + random.next() * 650;
        this.windPhase = random.next() * Math.PI * 2;
        this.game = {
          kind: 'balance', ...clock, tilt: (random.next() - 0.5) * 0.12, tiltVelocity: 0,
          sweetHalfWidth: this.tune.balanceWidth, windForce: 0, brotherSneezeWarningMs: 0,
          mustachePeel: 0, mustacheNeedsFix: false, stabilityProgress: 0, steerDir: 0,
        };
        break;
      case 'voice': {
        const sweetMin = 0.5 - this.tune.voiceWidth;
        const sweetMax = 0.5 + this.tune.voiceWidth;
        this.game = {
          kind: 'voice', ...clock, pitch: 0.5, sweetMin, sweetMax, spokenProgress: 0,
          zone: 'dandy', isHolding: false, crackCount: 0,
          targetLine: battle.mode === 'stage' ? this.stage.cigaretteOrderLine : random.pick(VOICE_LINES),
        };
        break;
      }
      case 'interrogation':
        this.game = this.question(0, Math.min(3, (stage <= 2 ? 1 : 2) + Math.floor(battle.endlessWave / 10)));
        break;
      case 'gaze':
        this.game = {
          kind: 'gaze', ...clock, scanPos: 0, scanDir: 1, scanSpeed: 0.52 + 0.35 * this.tune.difficulty,
          weakSpotStart: 0, weakSpotEnd: 0, strikesRemaining: 3, dodgesLanded: 0,
          dodgesRequired: stage <= 2 ? 2 : stage <= 4 ? 3 : 4, cooldownMs: 0, lastJudgment: null,
        };
        this.moveSpot(this.game);
        break;
      case 'touchpanel':
        this.game = buildPanel(stage, this.tune.difficulty, wave.durationMs, 0, random);
        break;
    }
    battle.activeMinigame = this.game;
    run.emit({ type: 'wave_start', waveIndex: battle.waveIndex, kind: wave.kind, title: wave.title });
  }

  input(input: EngineInput) {
    const game = this.game;
    const run = this.run;
    if (input.type === 'use_gadget') {
      run.gadget();
      return;
    }
    switch (game.kind) {
      case 'balance':
        if (input.type === 'balance_steer') game.steerDir = input.dir;
        if (input.type === 'balance_fix_mustache' && game.mustachePeel >= 0.15) {
          game.mustachePeel = 0;
          game.mustacheNeedsFix = false;
          run.emit({ type: 'mustache_fixed' });
        }
        break;
      case 'voice':
        if (input.type === 'voice_hold') game.isHolding = input.holding;
        break;
      case 'interrogation':
        if (input.type === 'interrogation_answer' && !game.lastOutcome) this.answer(game, input.choiceIndex);
        break;
      case 'gaze':
        if (input.type === 'gaze_dodge' && game.cooldownMs <= 0) this.dodge(game);
        break;
      case 'touchpanel':
        this.panelInput(game, input);
        break;
    }
  }

  advance(realMs: number) {
    const game = this.game;
    const { battle } = this.run;
    if (game.kind === 'interrogation' && game.lastOutcome) {
      this.feedbackMs -= realMs;
      if (this.feedbackMs <= 0) {
        if (game.roundIndex + 1 < game.totalRounds) {
          Object.assign(game, this.question(game.roundIndex + 1, game.totalRounds));
        } else {
          const failedLast = game.lastOutcome === 'timeout' || game.lastOutcome === 'bluff_fail';
          this.quality = failedLast ? 'bruised' : this.hadQuizFailure ? 'narrow' : 'clean';
        }
      }
      return;
    }

    // Slow the challenge clock, but keep gesture cooldowns and feedback in real time.
    const ms = realMs * (battle.gadgetActiveMs > 0 ? 0.5 : 1);
    const dt = ms / 1000;
    game.timeLeftMs = Math.max(0, game.timeLeftMs - ms);
    this.run.suspect(dt * this.stage.suspicionBaseRate * this.tune.suspicionRate);
    battle.sweat = clamp(battle.sweat + dt * this.tune.sweatRate * (0.6 + battle.suspicion * 0.05), 0, 100);
    if (battle.suspicion >= 100) return;
    switch (game.kind) {
      case 'balance': this.balance(game, dt); break;
      case 'voice': this.voice(game, dt); break;
      case 'gaze':
        game.cooldownMs = Math.max(0, game.cooldownMs - realMs);
        game.scanPos += game.scanDir * game.scanSpeed * dt;
        if (game.scanPos >= 1 || game.scanPos <= 0) {
          game.scanDir = game.scanPos >= 1 ? -1 : 1;
          game.scanPos = game.scanPos >= 1 ? 2 - game.scanPos : -game.scanPos;
        }
        break;
      case 'touchpanel':
        movePanel(game.buttons, dt, realMs);
        if (this.feedbackMs > 0 && (this.feedbackMs -= realMs) <= 0) game.lastFeedback = null;
        break;
      case 'interrogation': break;
    }
    if (!game.timeLeftMs && !this.quality && battle.suspicion < 100) {
      if (game.kind === 'interrogation') this.answer(game, null);
      else if (game.kind === 'touchpanel') {
        this.run.mistake(26);
        if (battle.suspicion >= 100) return;
        const retry = buildPanel(this.stage.number, this.tune.difficulty, game.durationMs, game.stepIndex, this.run.random);
        Object.assign(game, retry);
        game.timeLeftMs = Math.max(4500, Math.round(game.durationMs * 0.65));
        game.lastFeedback = '時間切れ！もう一回！';
        this.feedbackMs = 1000;
      } else if (game.kind === 'balance' && game.stabilityProgress >= 0.72) this.quality = 'narrow';
      else {
        this.run.mistake(game.kind === 'gaze' ? 22 : 18);
        this.quality = 'bruised';
      }
    }
  }

  private balance(game: BalanceState, dt: number) {
    const { difficulty, stability } = this.tune;
    const elapsed = game.durationMs - game.timeLeftMs;
    const t = elapsed / 1000;
    const gust = Math.sin(t * 1.6 + this.windPhase) + 0.45 * Math.sin(t * 3.2);
    game.windForce = gust * (0.85 + difficulty * 0.85) * (1 - 0.4 * stability);
    game.brotherSneezeWarningMs = this.sneezeAt - elapsed <= 1200 ? Math.max(0, this.sneezeAt - elapsed) : 0;
    if (elapsed >= this.sneezeAt) {
      const intensity = (1.05 + difficulty * 0.55) * (1 - stability * 0.3);
      game.tiltVelocity += this.run.random.pick([-1, 1]) * intensity;
      this.run.emit({ type: 'brother_sneeze', intensity });
      this.sneezeAt = elapsed + 3500 + this.run.random.next() * 800;
    }

    // Gravity amplifies a lean until the player steers against it.
    const gravity = game.tilt * (2.0 + 0.4 * difficulty);
    game.tiltVelocity += (game.windForce + gravity + game.steerDir * 5.8 - game.tiltVelocity * 4.4) * dt;
    game.tilt = clamp(game.tilt + game.tiltVelocity * dt, -1, 1);
    if (Math.abs(game.tilt) >= 1) {
      this.run.mistake(27);
      if (this.run.battle.suspicion >= 100) return;
      game.tilt *= 0.73;
      game.tiltVelocity = -game.tilt;
    }

    const adhesive = this.run.loadout.head === 'taped-mustache' ? 1 : 0.85;
    game.mustachePeel = clamp(game.mustachePeel + dt * adhesive * (1 - 0.28 * stability) *
      (0.219 + 0.07 * difficulty + Math.abs(game.windForce) * 0.045));
    if (game.mustachePeel >= 0.45 && !game.mustacheNeedsFix) {
      game.mustacheNeedsFix = true;
      this.run.emit({ type: 'mustache_peel_warn', peel: game.mustachePeel });
    }
    if (game.mustachePeel >= 1) {
      this.run.peelRisk = true;
      this.run.mistake(30);
      if (this.run.battle.suspicion >= 100) return;
      game.mustachePeel = 0.2;
      game.mustacheNeedsFix = false;
    }
    if (Math.abs(game.tilt) <= game.sweetHalfWidth) {
      game.stabilityProgress = clamp(game.stabilityProgress + dt / (4.2 + difficulty - 0.6 * stability));
      if (game.stabilityProgress >= 1) this.quality = 'clean';
    }
  }

  private voice(game: VoiceState, dt: number) {
    const { difficulty, voice, sweatRate } = this.tune;
    const elapsed = game.durationMs - game.timeLeftMs;
    const wobble = Math.sin(elapsed / 230) * (0.09 + 0.14 * difficulty) * (1 - voice * 0.6);
    const speed = 0.38 + 0.14 * difficulty;
    const pitchDt = game.isHolding ? dt : clamp((elapsed - 500) / 1000, 0, dt);
    game.pitch = clamp(game.pitch + pitchDt * (wobble + speed * (game.isHolding ? -1.1 : 1)));
    game.zone = game.pitch < game.sweetMin ? 'demon' : game.pitch > game.sweetMax ? 'falsetto' : 'dandy';
    if (game.zone === 'dandy') {
      this.offKeyMs = 0;
      const previous = game.spokenProgress;
      game.spokenProgress = clamp(previous + dt / (3.55 + difficulty - 0.7 * voice));
      if (Math.floor(game.spokenProgress * 5) > Math.floor(previous * 5)) {
        this.run.emit({ type: 'voice_dandy_hit', progress: game.spokenProgress });
      }
      if (game.spokenProgress >= 1) this.quality = 'clean';
    } else {
      this.run.suspect(dt * (14 + 3 * difficulty) * sweatRate);
      this.offKeyMs += dt * 1000;
      if (this.offKeyMs >= 650) {
        this.offKeyMs -= 650;
        game.crackCount++;
        this.run.mistake(0);
        this.run.emit(game.zone === 'demon' ? { type: 'voice_demon', zone: 'demon' } :
          { type: 'voice_crack', zone: 'falsetto' });
      }
    }
  }

  private question(roundIndex: number, totalRounds: number): InterrogationState {
    const { questions, random } = this.run;
    // An endless run may outlast the entire question bank. Exhaust it before recycling.
    if (questions.size === INTERROGATION_QUESTIONS.length) questions.clear();
    const remaining = INTERROGATION_QUESTIONS.filter(q => !questions.has(q.id) && !this.visitQuestions.has(q.id));
    const preferred = remaining.filter(q => q.clerkAffinity.includes(this.stage.clerkTheme));
    const propQuestion = propQuestions[this.run.loadout.prop];
    const q = remaining.find(q => q.id === propQuestion) ?? random.pick(preferred.length ? preferred : remaining);
    questions.add(q.id);
    this.visitQuestions.add(q.id);
    this.order = [...q.choices];
    for (let i = this.order.length - 1; i > 0; i--) {
      const j = Math.floor(random.next() * (i + 1));
      [this.order[i], this.order[j]] = [this.order[j], this.order[i]];
    }
    return {
      kind: 'interrogation', questionId: q.id, questionText: q.questionText, roundIndex, totalRounds,
      timeLeftMs: this.durationMs, durationMs: this.durationMs, answeredIndex: null, lastOutcome: null,
      choices: this.order.map(({ text, tone }, index) => ({ index: index as 0 | 1 | 2, text, tone })),
    };
  }

  private answer(game: InterrogationState, choiceIndex: number | null) {
    const run = this.run;
    const choice = choiceIndex === null ? undefined : this.order[choiceIndex];
    if (!choice && choiceIndex !== null) return;
    let outcome: InterrogationOutcome;
    let scoreDelta = 0;
    let suspicionDelta: number;
    if (!choice) {
      outcome = 'timeout';
      suspicionDelta = 27;
      run.mistake(suspicionDelta);
    } else if (choice.tone === 'gamble' &&
      run.random.next() >= Math.min(0.85, (choice.bluffSuccessChance ?? 0.4) + run.stats.dandyPower * 0.002)) {
      outcome = 'bluff_fail';
      suspicionDelta = choice.bluffFailSuspicion ?? 24;
      run.mistake(suspicionDelta);
    } else {
      outcome = choice.tone === 'gamble' ? 'bluff_win' : choice.tone;
      suspicionDelta = choice.suspicionDelta - (outcome === 'dandy' ? Math.round(run.stats.dandyPower * 0.04) : 0);
      run.suspect(suspicionDelta);
      scoreDelta = run.reward(choice.scoreDelta, outcome === 'bluff_win' ? 24 : outcome === 'dandy' ? 15 : 3,
        outcome !== 'safe');
    }
    if (outcome === 'timeout' || outcome === 'bluff_fail') this.hadQuizFailure = true;
    game.answeredIndex = choiceIndex;
    game.lastOutcome = outcome;
    this.feedbackMs = 750;
    run.emit({ type: 'interrogation_result', outcome, choiceIndex, scoreDelta, suspicionDelta });
  }

  private moveSpot(game: GazeState) {
    const width = this.tune.gazeWidth;
    const min = 0.05 + width / 2;
    // Leave enough travel for the cooldown, even when the scan reverses.
    const left = game.scanPos > 0.5;
    const range = Math.max(0, (left ? game.scanPos : 1 - game.scanPos) - min - 0.29);
    const offset = min + this.run.random.next() * range;
    const center = left ? offset : 1 - offset;
    game.weakSpotStart = center - width / 2;
    game.weakSpotEnd = center + width / 2;
  }

  private dodge(game: GazeState) {
    const center = (game.weakSpotStart + game.weakSpotEnd) / 2;
    const distance = Math.abs(game.scanPos - center);
    const width = game.weakSpotEnd - game.weakSpotStart;
    const judgment = game.scanPos < game.weakSpotStart || game.scanPos > game.weakSpotEnd ?
      'miss' : distance <= width / 4 ? 'perfect' : 'good';
    game.lastJudgment = judgment;
    game.cooldownMs = 320;
    if (judgment === 'miss') {
      this.run.mistake(10);
      if (--game.strikesRemaining <= 0) this.quality = 'bruised';
    } else {
      game.dodgesLanded++;
      const perfect = judgment === 'perfect';
      this.run.reward(perfect ? 240 : 140, perfect ? 12 : 6);
      this.run.suspect(perfect ? -7 : -2);
      if (game.dodgesLanded >= game.dodgesRequired) this.quality = 'clean';
      else this.moveSpot(game);
    }
    this.run.emit({ type: 'gaze_result', judgment, dodgesLanded: game.dodgesLanded, dodgesRequired: game.dodgesRequired });
  }

  private panelInput(game: TouchPanelState, input: EngineInput) {
    const run = this.run;
    if (input.type === 'touchpanel_pointer') {
      const buttonId = dodgePointer(game, input.x, input.y);
      if (buttonId) run.emit({ type: 'touchpanel_dodge', buttonId });
    } else if (input.type === 'touchpanel_miss') {
      run.mistake(5);
      game.lastFeedback = '空振り！';
      this.feedbackMs = 600;
    } else if (input.type === 'touchpanel_tap') {
      const button = game.buttons.find(b => b.id === input.buttonId);
      if (!button) return;
      if (button.isTarget) {
        run.reward(180, 7);
        run.emit({ type: 'touchpanel_step_hit', stepIndex: game.stepIndex, totalSteps: game.totalSteps });
        if (game.stepIndex + 1 === game.totalSteps) this.quality = 'clean';
        else {
          const next = buildPanel(this.stage.number, this.tune.difficulty, this.durationMs, game.stepIndex + 1, run.random);
          Object.assign(game, next, { timeLeftMs: game.timeLeftMs });
        }
      } else if (button.decoyKind) {
        if (game.buttons.some(b => b.isTarget && b.exhaustedMs > 700)) return;
        run.mistake(button.decoyKind === 'errand' ? 14 : 22);
        run.momCalled = button.decoyKind === 'mom' && run.battle.suspicion >= 100;
        game.lastFeedback = { mom: '母さんに着信！', minor: '中2って言った！', errand: 'お駄賃は？' }[button.decoyKind];
        this.feedbackMs = 750;
        run.emit({ type: 'touchpanel_decoy_hit', decoyKind: button.decoyKind, label: button.label });
      }
    }
  }
}
