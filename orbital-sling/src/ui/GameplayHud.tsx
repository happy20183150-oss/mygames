import { Pause } from 'lucide-react';
import type { CSSProperties } from 'react';
import type { AppController } from '../shared/contracts';
import { DIFFICULTY_META } from '../shared/constants';
import { TEST_IDS } from '../shared/testids';
import type { RenderSnapshot } from '../shared/types';
import { formatAccuracy, formatScore } from './format';

const LEGEND = [
  { kind: 'tether', label: '長押し→離す' },
  { kind: 'pulse', label: 'タップ' },
  { kind: 'flick', label: 'フリック' },
  { kind: 'binary', label: '2本指' },
] as const;

export function GameplayHud({ controller, snapshot: s }: { controller: AppController; snapshot: RenderSnapshot }) {
  const od = s.overdriveActive;
  const bar = (v: number): CSSProperties => ({ transform: `scaleX(${Math.max(0, Math.min(1, v / 100))})` });
  const legend = s.difficulty === 'drift' ? LEGEND.slice(0, 2) : s.difficulty === 'groove' ? LEGEND.slice(0, 3) : LEGEND;
  return (
    <div className="hud" data-overdrive={od}>
      <i className="song-progress" style={bar(s.progress * 100)} />
      <div className="hud-top">
        <div className="hud-score">
          <b data-testid={TEST_IDS.hudScore}>{formatScore(s.score)}</b>
          <span className="hud-line">
            <span data-testid={TEST_IDS.hudAccuracy}>{formatAccuracy(s.accuracy)}</span>
            {s.multiplier > 1 && <em>×{s.multiplier}</em>}
            {s.isAutoplay && <em className="auto">AUTO</em>}
          </span>
        </div>
        <div className="hud-side">
          <div className="hud-title">
            <span>{s.trackTitle}</span>
            <small style={{ color: DIFFICULTY_META[s.difficulty].color }}>{s.difficultyLabel} {s.level}</small>
          </div>
          <button type="button" className="icon-btn hud-pause" aria-label="一時停止" data-testid={TEST_IDS.hudPauseBtn} onClick={() => controller.pauseGame()}><Pause size={20} fill="currentColor" strokeWidth={0} /></button>
        </div>
      </div>
      <div className="hud-gauges">
        <div className="gauge shield" data-low={s.shield < 30 && !s.isNoFail}>
          <span>{s.isNoFail ? 'NO-FAIL' : 'SHIELD'}</span>
          <i><b style={bar(s.shield)} /></i>
        </div>
        <div className="gauge drive">
          <span>{od ? `OVERDRIVE ${s.overdriveRemainingSec.toFixed(1)}` : 'DRIVE'}</span>
          <i><b style={bar(od ? (s.overdriveRemainingSec / 8) * 100 : s.overdriveGauge)} /></i>
        </div>
      </div>
      <div className="hud-combo" data-show={s.combo >= 3} data-testid={TEST_IDS.hudCombo}>
        <b key={s.combo}>{s.combo}</b>
        <small>COMBO</small>
      </div>
      {s.showActionHints && s.progress < 0.15 && (
        <div className="hud-legend">
          {legend.map((l) => <span key={l.kind} data-kind={l.kind}><i />{l.label}</span>)}
        </div>
      )}
    </div>
  );
}
