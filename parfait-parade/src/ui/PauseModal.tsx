import { useState } from 'react';
import { Home, Play, Volume2, VolumeX } from 'lucide-react';
import type { CharacterId } from '../shared';
import { CandyButton } from './common';
import { SpriteIcon } from './SpriteIcon';

interface PauseProps {
  characterId: CharacterId;
  muted: boolean;
  onResume: () => void;
  onMute: () => void;
  onTitle: () => void;
}

export function PauseModal({ characterId, muted, onResume, onMute, onTitle }: PauseProps) {
  const [confirming, setConfirming] = useState(false);
  return (
    <div className="scrim" data-testid="pause-modal">
      <div className="pause" role="dialog" aria-modal="true" aria-label="ポーズ中">
        <SpriteIcon sprite={{ type: 'character', id: characterId }} size={104} animate />
        <h2>{confirming ? 'パレードをやめる？' : 'ちょっと ひとやすみ'}</h2>
        {confirming ? (
          <>
            <p>このパレードのスコアとコインは のこらないよ</p>
            <CandyButton size="lg" onClick={() => setConfirming(false)}>つづける</CandyButton>
            <CandyButton tone="cream" onClick={onTitle} data-testid="confirm-title">タイトルへもどる</CandyButton>
          </>
        ) : (
          <>
            <CandyButton size="lg" onClick={onResume} data-testid="resume-button"><Play size={20} strokeWidth={3} fill="currentColor" />さいかい！</CandyButton>
            <CandyButton tone="sky" onClick={onMute} aria-pressed={muted}>
              {muted ? <VolumeX size={18} strokeWidth={2.8} /> : <Volume2 size={18} strokeWidth={2.8} />}サウンド {muted ? 'オフ' : 'オン'}
            </CandyButton>
            <CandyButton tone="cream" onClick={() => setConfirming(true)} data-testid="quit-button"><Home size={18} strokeWidth={2.8} />タイトルへもどる</CandyButton>
          </>
        )}
      </div>
    </div>
  );
}
