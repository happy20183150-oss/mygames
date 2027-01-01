import type { CSSProperties } from 'react';
import { ChevronRight, Home, RotateCcw, Shirt } from 'lucide-react';
import { DISGUISE_BY_ID, ENDING_BY_ID, STAGE_BY_ID, SYNERGIES, type ResultSummary } from '../shared';
import { ENDING_ICON, EPILOGUES, RANK_COPY, RECEIPT_FOOTER } from './comedyCopy';

interface Props {
  result: ResultSummary;
  onRetry: () => void;
  onPrep: () => void;
  onNext: (() => void) | null;
  onTitle: () => void;
}

const yen = (n: number): string => `${n < 0 ? '-' : ''}¥${Math.abs(Math.round(n)).toLocaleString('ja-JP')}`;

/** Deterministic barcode derived from the run, so it does not flicker on re-render. */
function barcode(seed: number): number[] {
  let x = Math.floor(seed) + 38;
  return Array.from({ length: 46 }, () => {
    x = (x * 1103515245 + 12345) % 2147483648;
    return 1 + (x % 4);
  });
}

export function ResultReceiptModal({ result, onRetry, onPrep, onNext, onTitle }: Props) {
  const ending = ENDING_BY_ID[result.endingId];
  const stage = STAGE_BY_ID[result.stageId];
  const synergy = SYNERGIES.find((s) => s.id === result.activeSynergyId);
  const total = result.receiptItems.reduce((sum, it) => sum + it.price, 0);
  const footer = RECEIPT_FOOTER[Math.floor(result.score) % RECEIPT_FOOTER.length];
  const items = [result.loadout.head, result.loadout.body, result.loadout.prop].map((id) => DISGUISE_BY_ID[id].name);

  return (
    <main className={`result ${result.victory ? 'result--win' : 'result--lose'}`} data-testid="result-screen" data-ending={result.endingId}>
      <div className="result__frame" data-scene-frame />
      <div className="result__scroll">
        <div className="receipt-wrap">
        <article className="receipt" aria-labelledby="ending-title">
          <header>
            <p className="receipt__store">{stage.storeName}</p>
            <p>担当：{stage.clerkName}　{stage.shiftLabel}</p>
            <p>【 {result.victory ? '領 収 証' : '補 導 証（未遂）'} 】</p>
          </header>
          <ul className="receipt__items">
            {result.receiptItems.map((it, i) => (
              <li key={`${it.name}-${i}`}><span>{it.name}</span><b>{yen(it.price)}</b></li>
            ))}
          </ul>
          <p className="receipt__total"><span>合計</span><b>{yen(total)}</b></p>

          <p className={`stamp ${result.victory ? '' : 'stamp--lose'}`} aria-label={`判定：${ending.stampText}`}>{ending.stampText}</p>

          <section className="receipt__ending">
            <p className="receipt__no">
              <span aria-hidden>{ENDING_ICON[ending.id]}</span> END No.{String(ending.number).padStart(2, '0')} {ending.tag}
              {result.isNewEnding && <em>NEW!!</em>}
            </p>
            <h2 id="ending-title">{ending.title}</h2>
            <div className="receipt__epi">
              {EPILOGUES[ending.id].map((line, i) => (
                <p key={line} style={{ '--i': i } as CSSProperties}>{line}</p>
              ))}
            </div>
          </section>

          <section className="receipt__score">
            <div className={`rank rank--${result.rank}`}><b>{result.rank}</b><small>{RANK_COPY[result.rank]}</small></div>
            <dl>
              <div><dt>スコア</dt><dd data-testid="result-score">{Math.round(result.score).toLocaleString('ja-JP')}{result.isNewBest && <em>自己ベスト</em>}</dd></div>
              <div><dt>最大コンボ</dt><dd>{result.maxCombo}</dd></div>
              <div><dt>最終不審度</dt><dd>{Math.round(result.finalSuspicion)}%</dd></div>
              {result.mode === 'endless'
                ? <div><dt>ハシゴ店舗</dt><dd>{result.endlessCleared}店</dd></div>
                : <div><dt>滞在時間</dt><dd>{(result.elapsedMs / 1000).toFixed(1)}秒</dd></div>}
            </dl>
          </section>

          {result.newlyUnlockedItems.length > 0 && (
            <section className="unlock">
              <strong>変装グッズ入荷！</strong>
              {result.newlyUnlockedItems.map((id) => <span key={id}>{DISGUISE_BY_ID[id].name}</span>)}
            </section>
          )}

          <footer>
            <p>{items.join(' ＋ ')}</p>
            {synergy && <p>★{synergy.name}</p>}
            <div className="barcode" aria-hidden>
              {barcode(result.score).map((w, i) => <i key={i} style={{ width: w }} />)}
            </div>
            <p>4 938380 {String(Math.abs(Math.round(result.score)) % 1000000).padStart(6, '0')}</p>
            <p>{footer}</p>
          </footer>
        </article>
        </div>

        <nav className="result__actions" aria-label="次の行動">
          {onNext && <button type="button" className="btn btn--cream" onClick={onRetry} data-testid="retry-button"><RotateCcw aria-hidden /> もう一度挑む</button>}
          <button type="button" className="btn btn--blue" onClick={onPrep} data-testid="change-disguise"><Shirt aria-hidden /> 変装を変える</button>
          <button type="button" className="btn btn--cream" onClick={onTitle} data-testid="to-title"><Home aria-hidden /> タイトル</button>
        </nav>
        {/* Sticky, so the next run is always one tap away. */}
        <div className="result__primary">
          {onNext
            ? <button type="button" className="btn btn--primary btn--xl" onClick={onNext} data-testid="next-stage">次の店員へ <ChevronRight aria-hidden /></button>
            : <button type="button" className="btn btn--primary btn--xl" onClick={onRetry} data-testid="retry-button"><RotateCcw aria-hidden /> もう一度挑む</button>}
        </div>
      </div>
    </main>
  );
}
