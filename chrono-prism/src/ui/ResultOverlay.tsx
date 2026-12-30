import { useState, type CSSProperties } from 'react';
import { Copy, Download, ListMusic, RotateCcw } from 'lucide-react';
import type { AppController, UIState } from '../shared/contracts';
import { DIFFICULTY_META, GRADE_COLOR, JUDGMENT_META } from '../shared/constants';
import { TEST_IDS } from '../shared/testids';
import type { Judgment, PlayResult } from '../shared/types';
import { TimingHistogram } from './components/charts';
import { GlyphText } from './components/primitives';
import { formatMs, formatPct, formatRate, formatScore } from './format';

const ORDER: readonly Judgment[] = ['prism', 'perfect', 'great', 'good', 'miss'];

function Badges({ r }: { r: PlayResult }) {
  const list: Array<[string, string]> = [];
  if (!r.isCleared) list.push(['TRACK FAILED', 'fail']);
  if (r.isAllPerfect) list.push(['ALL PERFECT', 'ap']);
  else if (r.isFullCombo) list.push(['FULL COMBO', 'fc']);
  if (r.isNewRecord) list.push(['NEW RECORD', 'new']);
  if (r.isAutoplay) list.push(['AUTOPLAY SHOWCASE', 'auto']);
  return <div className="result__badges">{list.map(([t, k]) => <span key={t} className={`badge badge--${k}`}>{t}</span>)}</div>;
}

export function ResultOverlay({ controller, state }: { controller: AppController; state: UIState }) {
  const [busy, setBusy] = useState(false);
  const r = state.lastResult;
  const back = (
    <button type="button" className="btn" onClick={() => controller.quitToSelect()} data-testid={TEST_IDS.resultBackSelectBtn}><ListMusic size={17} /> SONG SELECT</button>
  );
  if (!r) {
    return (
      <main className="result" data-testid={TEST_IDS.resultOverlay}>
        <section className="result__left glass"><p>リザルトがありません。</p>{back}</section>
      </main>
    );
  }
  const total = Math.max(1, r.totalNotes);
  const meta = DIFFICULTY_META[r.difficulty];
  const exportCard = async () => {
    setBusy(true);
    try {
      await controller.exportResultCardPng();
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="result" data-testid={TEST_IDS.resultOverlay} style={{ '--g': GRADE_COLOR[r.grade], '--d': meta.color } as CSSProperties}>
      <section className="result__left glass">
        <header>
          <h1>{r.trackTitle}</h1>
          <p><span className="pill">{r.difficultyLabel} <b>{r.level}</b></span>{r.playbackRate !== 1 && <span>RATE {formatRate(r.playbackRate)}</span>}</p>
        </header>
        <div className="emblem" data-testid={TEST_IDS.resultGrade}>
          <span className="sr-only">{r.grade}</span>
          <GlyphText text={r.grade} stroke={11} gap={18} className="emblem__glyph" fill="var(--g)" />
        </div>
        <Badges r={r} />
        <div className="result__score">
          <small>SCORE</small>
          <b data-testid={TEST_IDS.resultScore}>{formatScore(r.score)}</b>
        </div>
        <dl className="nums nums--result">
          <div><dt>ACCURACY</dt><dd data-testid={TEST_IDS.resultAccuracy}>{formatPct(r.accuracy)}</dd></div>
          <div><dt>MAX COMBO</dt><dd><span data-testid={TEST_IDS.resultMaxCombo}>{r.maxCombo}</span><i>/</i>{r.totalNotes}</dd></div>
        </dl>
      </section>

      <section className="result__right">
        <div className="glass result__stats">
          <ul className="judgments">
            {ORDER.map((j) => (
              <li key={j} style={{ '--j': JUDGMENT_META[j].color } as CSSProperties}>
                <span>{JUDGMENT_META[j].label}</span>
                <i><i style={{ transform: `scaleX(${Math.min(1, r.counts[j] / total)})` }} /></i>
                <b>{r.counts[j]}</b>
              </li>
            ))}
          </ul>
          <TimingHistogram errors={r.timingErrorsMs} mean={r.meanOffsetMs} color="var(--p)" />
          <dl className="nums">
            <div><dt>MEAN OFFSET</dt><dd>{formatMs(r.meanOffsetMs)}<i>ms</i></dd></div>
            <div><dt>STD DEV</dt><dd>{Math.abs(r.stdDevMs || 0).toFixed(1)}<i>ms</i></dd></div>
          </dl>
        </div>
        <div className="result__actions">
          <button type="button" className="btn btn--primary" disabled={busy} onClick={() => void exportCard()} data-testid={TEST_IDS.resultExportCardBtn}><Download size={17} /> {busy ? 'RENDERING…' : 'EXPORT PLAY CARD (.PNG)'}</button>
          <button type="button" className="btn" onClick={() => void controller.copyShareText()} data-testid={TEST_IDS.resultCopyPostBtn}><Copy size={17} /> COPY X POST</button>
          <button type="button" className="btn" onClick={() => controller.restartGame()} data-testid={TEST_IDS.resultRetryBtn}><RotateCcw size={17} /> RETRY</button>
          {back}
        </div>
      </section>
    </main>
  );
}
