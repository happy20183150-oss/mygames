import { ListMusic, Play, RotateCcw, Settings } from 'lucide-react';
import type { AppController } from '../shared/contracts';
import { TEST_IDS } from '../shared/testids';
import type { RenderSnapshot } from '../shared/types';

export function PauseOverlay({ controller, snapshot }: { controller: AppController; snapshot: RenderSnapshot }) {
  return (
    <div className="pause-overlay" data-testid={TEST_IDS.pauseOverlay} role="dialog" aria-modal="true" aria-label="一時停止">
      <div className="pause-card">
        <small>{snapshot.trackTitle}</small>
        <h2>PAUSED</h2>
        <button type="button" className="btn-primary" data-testid={TEST_IDS.pauseResumeBtn} onClick={() => controller.resumeGame()}><Play size={18} fill="currentColor" strokeWidth={0} />RESUME</button>
        <button type="button" className="btn-ghost" data-testid={TEST_IDS.pauseRestartBtn} onClick={() => controller.restartGame()}><RotateCcw size={17} />RESTART</button>
        <button type="button" className="btn-ghost" data-testid={TEST_IDS.pauseSettingsBtn} onClick={() => controller.openSettings()}><Settings size={17} />SETTINGS</button>
        <button type="button" className="btn-ghost" data-testid={TEST_IDS.pauseSelectBtn} onClick={() => controller.quitToSelect()}><ListMusic size={17} />SONG SELECT</button>
      </div>
    </div>
  );
}
