import type { CSSProperties } from 'react';
import { Pause } from 'lucide-react';
import type { BattleState, StageDef } from '../shared';
import { CLERK_SHORT, HOW_TO, MOOD_LABEL, suspicionLabel } from './comedyCopy';

interface Props {
  battle: BattleState;
  stage: StageDef;
  onPause: () => void;
}

export function BattleHud({ battle, stage, onPause }: Props) {
  const sus = Math.min(100, Math.max(0, battle.suspicion));
  const level = sus >= 70 ? 'high' : sus >= 40 ? 'mid' : 'low';
  return (
    <header className={`hud hud--${level}`} data-testid="battle-hud">
      <div className="hud__top">
        <span className="hud__clerk" style={{ background: stage.accentColor }}>
          <b>{battle.mode === 'endless' ? `${battle.endlessWave + 1}店目` : `STAGE ${stage.number}`}</b>
          <span>{CLERK_SHORT[stage.id]}</span>
          <i>{MOOD_LABEL[battle.clerkMood]}</i>
        </span>
        <span className="hud__score">
          {battle.combo > 1 && <em>{battle.combo}コンボ</em>}
          <b data-testid="score">{Math.round(battle.score).toLocaleString('ja-JP')}</b>
        </span>
        <button type="button" className="btn btn--round hud__pause" onClick={onPause} disabled={battle.subPhase === 'outro'} aria-label="一時停止" data-testid="pause-button">
          <Pause aria-hidden />
        </button>
      </div>
      <div className="hud__meters">
        <div
          className="sus"
          role="meter"
          aria-label="不審度"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(sus)}
          aria-valuetext={`${Math.round(sus)} ${suspicionLabel(sus)}`}
          data-testid="suspicion-meter"
        >
          <span className="sus__label">不審度</span>
          <span className="sus__bar">
            <i style={{ transform: `scaleX(${sus / 100})` }} />
            <em>{suspicionLabel(sus)}</em>
          </span>
          <b>{Math.round(sus)}</b>
        </div>
        <div className="hud__sub">
          <ol className="pips" aria-label={`${battle.totalWaves}戦中${battle.waveIndex + 1}戦目`}>
            {Array.from({ length: battle.totalWaves }, (_, i) => {
              const kind = stage.waves[i]?.kind;
              const state = i < battle.waveIndex ? 'done' : i === battle.waveIndex ? 'now' : 'todo';
              return (
                <li key={i} data-state={state} style={{ '--c': stage.accentColor } as CSSProperties}>
                  {state === 'done' ? '✓' : kind ? HOW_TO[kind].icon : i + 1}
                </li>
              );
            })}
          </ol>
          <span className="sweat" role="meter" aria-label="汗" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(battle.sweat)}>
            💧<span><i style={{ transform: `scaleX(${Math.min(1, Math.max(0, battle.sweat / 100))})` }} /></span>
          </span>
        </div>
      </div>
    </header>
  );
}
