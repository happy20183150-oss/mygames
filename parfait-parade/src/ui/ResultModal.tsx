import type { RunSummary, CharacterId } from '../shared';
import { STAGE_BY_ID } from '../shared';
import { CandyButton, CoinAmount, formatTime } from './common';
import { SpriteIcon } from './SpriteIcon';

interface ResultProps {
  summary: RunSummary;
  characterId: CharacterId;
  canContinue: boolean;
  onContinue: () => void;
  onRetry: () => void;
  onTitle: () => void;
}

export function ResultModal({ summary: s, characterId, canContinue, onContinue, onRetry, onTitle }: ResultProps) {
  const stage = STAGE_BY_ID[s.stageId];
  const stats: Array<[string, string]> = [
    ['タイム', formatTime(s.elapsedSec)],
    ['レベル', `Lv.${s.levelReached}`],
    ['おかたづけ', `${s.koCount.toLocaleString('ja-JP')}`],
    ['さいだいコンボ', `${s.maxCombo}`],
    ['パリィ', `${s.parryCount}`],
    ['ブレイク', `${s.bossBreakCount}`],
  ];
  return (
    <div className="scrim" data-testid="result-modal">
      <div className={`result${s.victory ? ' is-victory' : ''}`} role="dialog" aria-modal="true" aria-label={s.victory ? 'パレード大成功' : 'パレードおしまい'}>
        <div className="result-hero"><SpriteIcon sprite={{ type: 'character', id: characterId }} size={118} animate /></div>
        <p className="result-stage" data-testid="result-stage" style={{ '--stage': stage.primaryColor } as React.CSSProperties}>
          <SpriteIcon sprite={{ type: 'stage', id: stage.id }} size={21} />{stage.name}
        </p>
        <h2 className="result-title">{s.victory ? 'パレード大成功！！' : 'また あそぼうね！'}</h2>
        <p className="result-sub">
          {s.victory ? 'マカロン女王も にっこり♪' : s.endlessMode ? 'おかわりパレード、おつかれさま！' : 'コインはぜんぶ持ち帰れたよ'}
        </p>
        <div className="result-score">
          {s.isNewRecord && <span className="record">NEW RECORD!</span>}
          <small>スコア</small>
          <b data-testid="result-score">{s.score.toLocaleString('ja-JP')}</b>
          <small>ベスト {Math.max(s.bestScore, s.score).toLocaleString('ja-JP')}</small>
        </div>
        <dl className="stats">
          {stats.map(([k, v]) => (
            <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
          ))}
        </dl>
        <div className="result-coins">
          <span>もらったコイン</span><CoinAmount value={s.runCoins} size={26} />
        </div>
        <div className="result-actions">
          {canContinue
            ? <CandyButton size="lg" onClick={onContinue} data-testid="endless-button">🍰 おかわり！エンドレスへ</CandyButton>
            : <CandyButton size="lg" onClick={onRetry} data-testid="retry-button">もう一度パレード！</CandyButton>}
          <CandyButton tone="cream" onClick={onTitle} data-testid="to-title-button">アトリエへ戻る</CandyButton>
        </div>
      </div>
    </div>
  );
}
