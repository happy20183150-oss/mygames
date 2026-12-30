import { Home, Music, Play, RotateCcw, Volume2 } from 'lucide-react';
import type { HudState } from '../useGame';
import { CritterCanvas } from './canvas';
import { Modal } from './Modal';

interface Props {
  hud: HudState;
  onResume: () => void;
  onRestart: () => void;
  onTitle: () => void;
  onToggleMute: () => void;
  onToggleBgm: () => void;
}

export function PauseModal({ hud, onResume, onRestart, onTitle, onToggleMute, onToggleBgm }: Props) {
  const { profile } = hud;
  return (
    <Modal title="ひとやすみ" className="modal-pause">
      <CritterCanvas tier={6} size={104} hatId={profile.selectedHat} />
      <button type="button" className="cta" onClick={onResume}>
        <Play size={22} fill="currentColor" aria-hidden="true" /> つづける
      </button>
      <div className="toggles">
        <button type="button" role="switch" aria-checked={!profile.muted} className="toggle" onClick={onToggleMute}>
          <Volume2 size={19} strokeWidth={2.8} aria-hidden="true" /> サウンド <i />
        </button>
        <button type="button" role="switch" aria-checked={profile.bgmEnabled} className="toggle" onClick={onToggleBgm}>
          <Music size={18} strokeWidth={2.8} aria-hidden="true" /> BGM <i />
        </button>
      </div>
      <div className="row">
        <button type="button" className="pill-btn" onClick={onRestart}>
          <RotateCcw size={18} strokeWidth={3} aria-hidden="true" /> はじめから
        </button>
        <button type="button" className="pill-btn" onClick={onTitle}>
          <Home size={18} strokeWidth={3} aria-hidden="true" /> タイトルへ
        </button>
      </div>
    </Modal>
  );
}
