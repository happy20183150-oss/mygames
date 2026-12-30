import { getCritterSpec } from '../../shared';
import type { HudState } from '../useGame';
import { CountUp, CritterCanvas } from './canvas';
import { Modal } from './Modal';
import { useEffect, useState } from 'react';

interface Props {
  hud: HudState;
  isNewBest: boolean;
  covered: boolean;
  onRetry: () => void;
  onGacha: () => void;
  onTitle: () => void;
}

export function GameOverModal({ hud, isNewBest, covered, onRetry, onGacha, onTitle }: Props) {
  const { stats, profile } = hud;
  const best = getCritterSpec(stats.highestTierReached);
  const [score, setScore] = useState(0);
  useEffect(() => {
    const id = window.setTimeout(() => setScore(stats.score), 450);
    return () => window.clearTimeout(id);
  }, [stats.score]);
  return (
    <Modal title="おつかれさま♡" className="modal-over" covered={covered}>
      {isNewBest && <div className="new-best">NEW BEST!</div>}
      <div className="over-score">
        <span className="tiny-label">スコア</span>
        <CountUp value={score} className="over-num" />
      </div>
      <div className="over-hero">
        <CritterCanvas tier={best.tier} size={118} hatId={profile.selectedHat} />
        <div>
          <small>いちばん育ったもち</small>
          <b>{best.nameJa}</b>
          <span className="over-stars">+{stats.starsEarnedThisRun}★ ゲット！</span>
          <small>さいだい {stats.maxCombo}連鎖</small>
        </div>
      </div>
      {stats.newDiscoveriesThisRun.length > 0 && (
        <div className="over-new">
          <small>あたらしく出会えたよ！</small>
          <div>
            {stats.newDiscoveriesThisRun.map((t) => (
              <CritterCanvas key={t} tier={t} size={40} />
            ))}
          </div>
        </div>
      )}
      <button type="button" className="cta" onClick={onRetry}>
        もう一回あそぶ！
      </button>
      <div className="row">
        <button type="button" className="pill-btn is-lilac" onClick={onGacha}>
          ガチャを回す！
        </button>
        <button type="button" className="pill-btn" onClick={onTitle}>
          タイトルへ
        </button>
      </div>
    </Modal>
  );
}
