import { ChevronLeft, CircleHelp, Settings } from 'lucide-react';
import { memo, useEffect, useRef, type CSSProperties } from 'react';
import { drawConstellationPreview } from '../render/constellationCanvas';
import { DIFFICULTY_META, DIFFICULTY_ORDER, makeRecordKey } from '../shared/constants';
import type { AppController, UIState } from '../shared/contracts';
import { TEST_IDS } from '../shared/testids';
import type { CompiledChart, TrackPalette, TrackRecord, TrackScore } from '../shared/types';
import { formatScore, gradeTone, recordBadge } from './format';

const Preview = memo(function Preview({ chart, palette }: { chart: CompiledChart; palette: TrackPalette }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const draw = (): void => drawConstellationPreview(el, chart.previewPoints, palette);
    draw();
    if (typeof ResizeObserver === 'undefined') return;
    let w = el.clientWidth;
    let h = el.clientHeight;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth === w && el.clientHeight === h) return;
      w = el.clientWidth;
      h = el.clientHeight;
      draw();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [chart, palette]);
  return <canvas ref={ref} className="card-sky" aria-hidden="true" />;
});

function TrackCard({ track, chart, record, selected, onSelect }: {
  track: TrackScore; chart: CompiledChart; record: TrackRecord | undefined; selected: boolean; onSelect: () => void;
}) {
  const vars = { '--p': track.palette.primary, '--s': track.palette.secondary, '--a': track.palette.accent } as CSSProperties;
  const badge = recordBadge(record);
  return (
    <button
      type="button" className="track-card" style={vars} aria-pressed={selected}
      data-track={track.id} data-testid={`${TEST_IDS.trackCardPrefix}${track.id}`} onClick={onSelect}
    >
      <Preview chart={chart} palette={track.palette} />
      <span className="card-top">
        <span className="chip">{track.genre}</span>
        {record && (
          <span className="card-record">
            {badge && <span className={`mini-badge ${badge.toLowerCase()}`}>{badge}</span>}
            <b data-tone={gradeTone(record.bestGrade)}>{record.bestGrade}</b>
          </span>
        )}
      </span>
      <span className="card-text">
        <strong>{track.title}</strong>
        <span className="card-sub">{track.subtitle}</span>
        <span className="card-meta"><span>BPM <b>{track.bpm}</b></span><span>BEST <b>{record ? formatScore(record.bestScore) : '—'}</b></span></span>
      </span>
    </button>
  );
}

export function SongSelectScreen({ controller, state }: { controller: AppController; state: UIState }) {
  const { tracks, selectedTrackId, selectedDifficulty, settings, records } = state;
  const strip = useRef<HTMLDivElement>(null);
  const byTouch = useRef(false);
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const firstScroll = useRef(true);

  // bring the selection to the middle of the carousel (a no-op in the desktop grid)
  useEffect(() => {
    const el = strip.current;
    const card = el?.querySelector<HTMLElement>(`[data-track="${selectedTrackId}"]`);
    if (!el || !card || el.scrollWidth <= el.clientWidth + 4) return;
    el.scrollTo({
      left: card.offsetLeft - (el.clientWidth - card.offsetWidth) / 2,
      behavior: firstScroll.current ? 'auto' : 'smooth',
    });
    firstScroll.current = false;
  }, [selectedTrackId]);

  useEffect(() => () => {
    if (settle.current) clearTimeout(settle.current);
  }, []);

  /** Swiping selects whichever card comes to rest in the middle. */
  const onScroll = (): void => {
    if (!byTouch.current) return;
    if (settle.current) clearTimeout(settle.current);
    settle.current = setTimeout(() => {
      byTouch.current = false;
      const el = strip.current;
      if (!el) return;
      const mid = el.scrollLeft + el.clientWidth / 2;
      let best: HTMLElement | null = null;
      let gap = Infinity;
      for (const card of el.querySelectorAll<HTMLElement>('[data-track]')) {
        const d = Math.abs(card.offsetLeft + card.offsetWidth / 2 - mid);
        if (d < gap) {
          gap = d;
          best = card;
        }
      }
      const id = best?.dataset.track;
      if (id && id !== controller.getState().selectedTrackId) controller.selectTrack(id);
    }, 140);
  };

  const summary = tracks.find((t) => t.track.id === selectedTrackId) ?? tracks[0];
  const meta = DIFFICULTY_META[selectedDifficulty];
  const stats = summary?.charts[selectedDifficulty].stats;
  const index = Math.max(0, tracks.findIndex((t) => t.track.id === selectedTrackId));

  return (
    <main className="select-screen" data-testid={TEST_IDS.selectScreen}>
      <header className="select-head">
        <button type="button" className="icon-btn" aria-label="タイトルへ戻る" onClick={() => controller.goToTitle()}><ChevronLeft size={22} /></button>
        <h1>SELECT ORBIT</h1>
        <button type="button" className="icon-btn" aria-label="遊び方" data-testid={TEST_IDS.selectHowToBtn} onClick={() => controller.openHowToPlay()}><CircleHelp size={20} /></button>
        <button type="button" className="icon-btn" aria-label="設定" data-testid={TEST_IDS.selectSettingsBtn} onClick={() => controller.openSettings()}><Settings size={20} /></button>
      </header>

      <div
        ref={strip} className="track-strip" onScroll={onScroll}
        onPointerDown={() => { byTouch.current = true; }} onWheel={() => { byTouch.current = true; }}
      >
        {tracks.map(({ track, charts }) => (
          <TrackCard
            key={track.id} track={track} chart={charts[selectedDifficulty]}
            record={records[makeRecordKey(track.id, selectedDifficulty)]} selected={track.id === selectedTrackId}
            onSelect={() => {
              byTouch.current = false;
              controller.selectTrack(track.id);
            }}
          />
        ))}
      </div>
      <div className="strip-dots" aria-hidden="true">{tracks.map((t, i) => <i key={t.track.id} data-on={i === index} />)}</div>

      <section className="select-panel" style={{ '--d': meta.color } as CSSProperties}>
        <div className="panel-track">
          <strong>{summary?.track.title}</strong>
          <span>{summary?.track.subtitle}</span>
        </div>
        <div className="diff-tabs" role="tablist" aria-label="難易度">
          {DIFFICULTY_ORDER.map((id) => (
            <button
              key={id} type="button" role="tab" aria-selected={id === selectedDifficulty} className="diff-tab"
              style={{ '--d': DIFFICULTY_META[id].color } as CSSProperties}
              data-testid={`${TEST_IDS.difficultyTabPrefix}${id}`} onClick={() => controller.selectDifficulty(id)}
            >
              <b>{summary?.charts[id].stats.level}</b>
              <span>{DIFFICULTY_META[id].label}</span>
            </button>
          ))}
        </div>
        <p className="diff-desc">
          <span><em>{meta.jp}</em>{meta.desc}</span>
          <small>{stats?.totalNotes} NOTES</small>
        </p>
        <div className="quick-toggles">
          <button type="button" className="pill" aria-pressed={settings.oneHandMode} data-testid={TEST_IDS.selectOneHandToggle} onClick={() => controller.updateSettings({ oneHandMode: !settings.oneHandMode })}><i />片手モード</button>
          <button type="button" className="pill" aria-pressed={settings.autoplay} data-testid={TEST_IDS.selectAutoplayToggle} onClick={() => controller.updateSettings({ autoplay: !settings.autoplay })}><i />AUTO</button>
        </div>
        <button type="button" className="btn-primary btn-launch" data-testid={TEST_IDS.selectLaunchBtn} onClick={() => controller.startGame()}>LAUNCH ORBIT</button>
      </section>
    </main>
  );
}
