import { ListMusic, Play, RotateCcw, SlidersHorizontal } from 'lucide-react';
import type { AppController, UIState } from '../shared/contracts';
import { TEST_IDS } from '../shared/testids';
import { formatPct, formatTime } from './format';

export function PauseOverlay({ controller, state }: { controller: AppController; state: UIState }) {
  const s = state.snapshot;
  return (
    <div className="pause" role="dialog" aria-modal="true" aria-label="一時停止" data-testid={TEST_IDS.pauseOverlay}>
      <div className="pause__panel glass">
        <h2>PAUSED</h2>
        <p>{s.trackTitle} — {formatTime(s.songTimeSec)} / {formatTime(s.durationSec)} — {formatPct(s.accuracy)}</p>
        <button type="button" autoFocus className="btn btn--primary" onClick={() => controller.resumeGame()} data-testid={TEST_IDS.pauseResumeBtn}><Play size={17} fill="currentColor" /> RESUME</button>
        <button type="button" className="btn" onClick={() => controller.restartGame()} data-testid={TEST_IDS.pauseRestartBtn}><RotateCcw size={17} /> RESTART</button>
        <button type="button" className="btn" onClick={() => controller.openSettings()} data-testid={TEST_IDS.pauseSettingsBtn}><SlidersHorizontal size={17} /> SETTINGS</button>
        <button type="button" className="btn" onClick={() => controller.quitToSelect()} data-testid={TEST_IDS.pauseQuitBtn}><ListMusic size={17} /> SONG SELECT</button>
      </div>
    </div>
  );
}
