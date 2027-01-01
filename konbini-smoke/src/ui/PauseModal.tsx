import { Home, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import type { StageDef } from '../shared';
import { HOW_TO } from './comedyCopy';
import { useDialog } from './useDialog';

interface Props {
  stage: StageDef;
  muted: boolean;
  onResume: () => void;
  onRetry: () => void;
  onTitle: () => void;
  onToggleMute: () => void;
}

export function PauseModal({ stage, muted, onResume, onRetry, onTitle, onToggleMute }: Props) {
  // Escape is handled by the battle key hook, which toggles pause.
  const ref = useDialog<HTMLDivElement>();
  const kinds = [...new Set(stage.waves.map((w) => w.kind))];
  return (
    <div className="veil">
      <div className="modal modal--pause" role="dialog" aria-modal="true" aria-label="一時停止" tabIndex={-1} ref={ref} data-testid="pause-modal">
        <h2>トイレ休憩中</h2>
        <p className="modal__sub">店員さんも「待ってますね」と言っている</p>
        <button type="button" className="btn btn--primary btn--xl" onClick={onResume} data-testid="resume-button"><Play aria-hidden /> レジに戻る</button>
        <div className="modal__row">
          <button type="button" className="btn btn--cream" onClick={onRetry}><RotateCcw aria-hidden /> やり直す</button>
          <button type="button" className="btn btn--cream" onClick={onTitle}><Home aria-hidden /> タイトル</button>
          <button type="button" className="btn btn--cream" onClick={onToggleMute} aria-pressed={muted}>
            {muted ? <VolumeX aria-hidden /> : <Volume2 aria-hidden />} 音{muted ? 'OFF' : 'ON'}
          </button>
        </div>
        <ul className="modal__help">
          {kinds.map((k) => (
            <li key={k}>
              <span aria-hidden>{HOW_TO[k].icon}</span>
              <p>{HOW_TO[k].goal}<small><span className="touch-only">{HOW_TO[k].touch}</span><span className="mouse-only">{HOW_TO[k].keys}</span></small></p>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
