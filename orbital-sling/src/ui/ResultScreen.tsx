import { Download, ListMusic, RotateCcw, Share2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { drawConstellationArt } from '../render/constellationCanvas';
import { JUDGMENT_COLOR } from '../render/sprites';
import { DIFFICULTY_META, JUDGMENT_WINDOWS_MS } from '../shared/constants';
import type { AppController } from '../shared/contracts';
import { TEST_IDS } from '../shared/testids';
import type { JudgmentKind, PlayResult } from '../shared/types';
import { formatAccuracy, formatScore, gradeTone } from './format';

const ORDER: JudgmentKind[] = ['prism', 'perfect', 'great', 'good', 'miss'];
const RANGE = JUDGMENT_WINDOWS_MS.good;
const BINS = 31;

function Histogram({ result }: { result: PlayResult }) {
  const bins = useMemo(() => {
    const out = new Array<number>(BINS).fill(0);
    for (const d of result.timingDeltasMs) {
      const i = Math.floor(((d + RANGE) / (2 * RANGE)) * BINS);
      out[Math.max(0, Math.min(BINS - 1, i))]++;
    }
    return out;
  }, [result]);
  const max = Math.max(1, ...bins);
  const x = (ms: number): number => ((Math.max(-RANGE, Math.min(RANGE, ms)) + RANGE) / (2 * RANGE)) * 310;
  const zone = (ms: number): string =>
    JUDGMENT_COLOR[ORDER.find((k) => Math.abs(ms) <= JUDGMENT_WINDOWS_MS[k]) ?? 'miss'];
  const mean = result.meanOffsetMs;
  return (
    <div className="timing">
      <svg viewBox="0 0 310 54" role="img" aria-label={`平均タイミング ${mean.toFixed(1)}ミリ秒`}>
        <line x1="0" x2="310" y1="53" y2="53" className="axis" />
        {bins.map((n, i) => {
          const h = n === 0 ? 0 : 3 + (n / max) * 44;
          return <rect key={i} x={i * 10 + 1} width="8" y={53 - h} height={h} rx="1.5" fill={zone(((i + 0.5) / BINS) * 2 * RANGE - RANGE)} />;
        })}
        <line x1="155" x2="155" y1="2" y2="53" className="zero" />
        <path d={`M${x(mean) - 4} 0 h8 l-4 6z`} className="mean" />
      </svg>
      <p>
        <span>EARLY <b>{result.earlyCount}</b></span>
        <span className="mean-label">平均 <b>{mean > 0 ? '+' : ''}{mean.toFixed(1)}ms</b></span>
        <span>LATE <b>{result.lateCount}</b></span>
      </p>
    </div>
  );
}

export function ResultScreen({ controller, result }: { controller: AppController; result: PlayResult }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [busy, setBusy] = useState(false);
  const diff = DIFFICULTY_META[result.difficulty];

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    let size = '';
    const draw = (): void => {
      const next = `${el.clientWidth}x${el.clientHeight}`;
      if (next === size) return;
      size = next;
      drawConstellationArt(el, result.constellation, result.palette);
    };
    draw();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(draw);
    ro.observe(el);
    return () => ro.disconnect();
  }, [result]);

  const save = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    try {
      await controller.exportConstellationPng();
    } finally {
      setBusy(false);
    }
  };

  const ribbons = [
    result.isAllPrism ? { text: 'ALL PRISM', tone: 'ap' } : result.isFullCombo ? { text: 'FULL COMBO', tone: 'fc' } : null,
    result.isNewBest ? { text: 'NEW BEST', tone: 'best' } : null,
    result.isAutoplay ? { text: 'AUTOPLAY', tone: 'auto' } : null,
    result.isFailed ? { text: 'SIGNAL LOST', tone: 'fail' } : null,
  ].filter((r) => r !== null);

  return (
    <main className="result-screen" data-testid={TEST_IDS.resultScreen}>
      <div className="result-scroll">
        <section className="result-art">
          <canvas ref={canvas} data-testid={TEST_IDS.resultConstellationCanvas} role="img" aria-label="あなたの演奏が織った星座" />
          <div className="result-grade" data-tone={gradeTone(result.grade)} data-testid={TEST_IDS.resultGrade}>{result.grade}</div>
        </section>
        <section className="result-info">
          <header>
            <h1>{result.trackTitle}</h1>
            <span className="diff-badge" style={{ '--d': diff.color } as CSSProperties}>{result.difficultyLabel} {result.level}</span>
          </header>
          {ribbons.length > 0 && <div className="ribbons">{ribbons.map((r) => <span key={r.tone} data-tone={r.tone}>{r.text}</span>)}</div>}
          <div className="result-main">
            <div className="result-score"><small>SCORE</small><b data-testid={TEST_IDS.resultScore}>{formatScore(result.score)}</b></div>
            <div><small>ACCURACY</small><b data-testid={TEST_IDS.resultAccuracy}>{formatAccuracy(result.accuracy)}</b></div>
            <div><small>MAX COMBO</small><b>{result.maxCombo}</b></div>
          </div>
          <ul className="judge-row">
            {ORDER.map((k) => (
              <li key={k} style={{ '--j': JUDGMENT_COLOR[k] } as CSSProperties}><small>{k.toUpperCase()}</small><b>{result.counts[k]}</b></li>
            ))}
          </ul>
          <Histogram result={result} />
        </section>
      </div>
      <nav className="result-actions" aria-label="リザルト操作">
        <button type="button" className="btn-ghost" disabled={busy} data-testid={TEST_IDS.resultExportBtn} onClick={() => void save()}><Download size={17} />星座カード保存</button>
        <button type="button" className="btn-ghost" data-testid={TEST_IDS.resultShareBtn} onClick={() => void controller.copyShareText()}><Share2 size={16} />Xシェア</button>
        <button type="button" className="btn-primary" data-testid={TEST_IDS.resultRetryBtn} onClick={() => controller.restartGame()}><RotateCcw size={17} />RETRY</button>
        <button type="button" className="btn-ghost" data-testid={TEST_IDS.resultSelectBtn} onClick={() => controller.quitToSelect()}><ListMusic size={17} />SELECT</button>
      </nav>
    </main>
  );
}
