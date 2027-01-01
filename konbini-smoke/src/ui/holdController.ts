import type { BattleState, KonbiniEngine } from '../shared';

export type SteerDir = -1 | 0 | 1;

/**
 * Tracks every held key/pointer by source id, so releasing one source while
 * another is still held resolves correctly and nothing can get stuck. Only
 * changes are dispatched, and the held state is re-sent when a minigame
 * (re)starts.
 */
export class HoldController {
  private steer: Array<{ source: string; dir: -1 | 1 }> = [];
  private voice = new Set<string>();
  private sentDir: SteerDir = 0;
  private sentVoice = false;
  private activeKey = '';

  constructor(private readonly engine: KonbiniEngine) {}

  pressSteer(source: string, dir: -1 | 1): void {
    this.steer = this.steer.filter((s) => s.source !== source);
    this.steer.push({ source, dir });
    this.flush();
  }

  pressVoice(source: string): void {
    this.voice.add(source);
    this.flush();
  }

  release(source: string): void {
    this.steer = this.steer.filter((s) => s.source !== source);
    this.voice.delete(source);
    this.flush();
  }

  releaseAll(): void {
    this.steer = [];
    this.voice.clear();
    this.flush();
  }

  /** Call once per frame with the latest battle state. */
  sync(battle: BattleState | null): void {
    const mg = battle && !battle.paused && battle.subPhase === 'minigame' ? battle.activeMinigame : null;
    const key = mg && battle ? `${battle.endlessWave}:${battle.waveIndex}:${mg.kind}` : '';
    if (key === this.activeKey) return;
    this.activeKey = key;
    if (mg?.kind === 'balance' && mg.steerDir !== this.dir()) this.sendDir();
    if (mg?.kind === 'voice' && mg.isHolding !== this.voice.size > 0) this.sendVoice();
  }

  private dir(): SteerDir {
    // Most recent press wins, like a fighting-game stick.
    return this.steer[this.steer.length - 1]?.dir ?? 0;
  }

  private sendDir(): void {
    this.sentDir = this.dir();
    this.engine.dispatch({ type: 'balance_steer', dir: this.sentDir });
  }

  private sendVoice(): void {
    this.sentVoice = this.voice.size > 0;
    this.engine.dispatch({ type: 'voice_hold', holding: this.sentVoice });
  }

  private flush(): void {
    if (this.dir() !== this.sentDir) this.sendDir();
    if (this.voice.size > 0 !== this.sentVoice) this.sendVoice();
  }
}
