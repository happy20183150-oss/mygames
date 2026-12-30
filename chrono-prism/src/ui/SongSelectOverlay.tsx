import { memo, type CSSProperties, type KeyboardEvent } from 'react';
import { ArrowLeft, Minus, Play, Plus, SlidersHorizontal } from 'lucide-react';
import type { AppController, UIState } from '../shared/contracts';
import {
  ALL_CHANNELS, DIFFICULTY_META, DIFFICULTY_ORDER, GRADE_COLOR, GRADE_ORDER, PLAYBACK_RATE_OPTIONS,
  formatKeyCode, makeRecordKey,
} from '../shared/constants';
import { TEST_IDS } from '../shared/testids';
import type { TrackRecord, TrackSummary } from '../shared/types';
import { DensityWaveform, SkillRadar } from './components/charts';
import { Toggle } from './components/primitives';
import { HI_SPEED, formatPct, formatRate, formatScore, formatTime, num, stepHiSpeed } from './format';

function bestRecord(id: string, records: Record<string, TrackRecord>): TrackRecord | null {
  let best: TrackRecord | null = null;
  for (const d of DIFFICULTY_ORDER) {
    const r = records[makeRecordKey(id, d)];
    if (r && (!best || GRADE_ORDER.indexOf(r.bestGrade) > GRADE_ORDER.indexOf(best.bestGrade))) best = r;
  }
  return best;
}

function RecordBadges({ record }: { record: TrackRecord }) {
  return (
    <span className="badges">
      {record.allPerfect ? <b className="badge badge--ap">AP</b> : record.fullCombo ? <b className="badge badge--fc">FC</b> : null}
      <b className="badge__grade" style={{ color: GRADE_COLOR[record.bestGrade] }}>{record.bestGrade}</b>
    </span>
  );
}

const TrackCard = memo(function TrackCard({ summary, selected, record, onSelect }: {
  summary: TrackSummary; selected: boolean; record: TrackRecord | null; onSelect: (id: string) => void;
}) {
  const { track } = summary;
  const style = {
    '--c1': track.palette.primary, '--c2': track.palette.secondary, '--beat': `${(60 / Math.max(40, track.bpm)).toFixed(3)}s`,
  } as CSSProperties;
  return (
    <button
      type="button" role="radio" aria-checked={selected} tabIndex={selected ? 0 : -1} className="track" style={style}
      data-testid={TEST_IDS.trackCard(track.id)} data-selected={selected} onClick={() => onSelect(track.id)}
    >
      <span className="track__bar" />
      <span className="track__text">
        <span className="track__title">{track.title}</span>
        <span className="track__genre">{track.genre}</span>
        <span className="track__meta"><b>{track.bpmDisplay}</b> BPM<i />{formatTime(track.durationSec)}</span>
      </span>
      <span className="track__side">
        {record ? <RecordBadges record={record} /> : <span className="track__new">NO DATA</span>}
        <span className="wave" aria-hidden="true">{[0, 1, 2, 3, 4, 5].map((i) => <i key={i} style={{ animationDelay: `${-i * 0.17}s` }} />)}</span>
      </span>
    </button>
  );
});

export function SongSelectOverlay({ controller, state }: { controller: AppController; state: UIState }) {
  const { tracks, settings, records } = state;
  const index = Math.max(0, tracks.findIndex((t) => t.track.id === state.selectedTrackId));
  const summary = tracks[index];
  if (!summary) return <main className="select" data-testid={TEST_IDS.selectOverlay} />;
  const { track } = summary;
  const difficulty = state.selectedDifficulty;
  const chart = summary.charts[difficulty];
  const meta = DIFFICULTY_META[difficulty];
  const { stats } = chart;
  const record = records[makeRecordKey(track.id, difficulty)];

  /** Roving arrow-key selection for the two radio groups. */
  const rove = <T,>(items: readonly T[], current: number, pick: (v: T) => void) => (e: KeyboardEvent<HTMLElement>) => {
    const dir = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
    if (!dir) return;
    e.preventDefault();
    e.stopPropagation();
    const next = (current + dir + items.length) % items.length;
    pick(items[next]);
    e.currentTarget.querySelectorAll<HTMLElement>('[role=radio]')[next]?.focus();
  };

  return (
    <main className="select" data-testid={TEST_IDS.selectOverlay} style={{ '--d': meta.color, '--dg': meta.glow } as CSSProperties}>
      <header className="select__top">
        <button type="button" className="btn btn--ghost" onClick={() => controller.goToTitle()} data-testid={TEST_IDS.selectBackBtn}><ArrowLeft size={16} /> BACK</button>
        <h1>TRACK SELECT</h1>
        <button type="button" className="btn btn--ghost" onClick={() => controller.openSettings()} data-testid={TEST_IDS.selectSettingsBtn}><SlidersHorizontal size={16} /> SETTINGS</button>
      </header>

      <div
        className="select__tracks" role="radiogroup" aria-label="楽曲"
        onKeyDown={rove(tracks, index, (t) => controller.selectTrack(t.track.id))}
      >
        {tracks.map((t) => (
          <TrackCard key={t.track.id} summary={t} selected={t === summary} record={bestRecord(t.track.id, records)} onSelect={(id) => controller.selectTrack(id)} />
        ))}
      </div>

      <section className="detail glass" aria-label="選択中の楽曲">
        <div className="detail__hero">
          <div className="detail__names">
            <h2>{track.title}</h2>
            <p>{track.artist}<i />{track.subtitle}</p>
          </div>
          <dl className="detail__best">
            <dt>BEST</dt>
            <dd>{record && record.plays > 0 && record.bestScore > 0 ? formatScore(record.bestScore) : '-------'}</dd>
            <dd className="sub">{record && record.bestScore > 0 ? <>{formatPct(record.bestAccuracy)} <RecordBadges record={record} /></> : '未クリア'}</dd>
          </dl>
        </div>

        <div className="diffs" role="radiogroup" aria-label="難易度" onKeyDown={rove(DIFFICULTY_ORDER, DIFFICULTY_ORDER.indexOf(difficulty), (d) => controller.selectDifficulty(d))}>
          {DIFFICULTY_ORDER.map((d) => {
            const m = DIFFICULTY_META[d];
            return (
              <button
                key={d} type="button" role="radio" aria-checked={d === difficulty} tabIndex={d === difficulty ? 0 : -1} className="diff"
                style={{ '--d': m.color, '--dg': m.glow } as CSSProperties} data-selected={d === difficulty}
                data-testid={TEST_IDS.diffBtn(d)} onClick={() => controller.selectDifficulty(d)}
              >
                <b>{summary.charts[d].stats.level}</b>
                <span>{m.label}</span>
                <small>{m.subtitleJa}</small>
              </button>
            );
          })}
        </div>

        <div className="detail__info">
          <div className="level" data-testid={TEST_IDS.selectLevelBadge}><small>LV</small>{stats.level}</div>
          <div className="detail__desc">
            <div className="keys">
              <strong>{meta.keyScheme}</strong>
              {ALL_CHANNELS.map((c) => {
                const used = c === 'slam' ? stats.usesSlam : c.startsWith('rail') ? stats.usesRails : true;
                return <kbd key={c} data-ch={c} data-used={used}>{formatKeyCode(settings.keyBindings[c])}</kbd>;
              })}
            </div>
            <p>{meta.description}</p>
          </div>
        </div>

        <div className="detail__charts">
          <div>
            <DensityWaveform buckets={stats.densityBuckets} color={meta.color} durationSec={track.durationSec} sections={track.sections} totalNotes={stats.totalNotes} />
            <dl className="nums">
              <div><dt>NOTES</dt><dd>{stats.totalNotes}</dd></div>
              <div data-testid={TEST_IDS.selectNpsValue}><dt>AVG / PEAK NPS</dt><dd>{num(stats.avgNps).toFixed(1)}<i>/</i>{num(stats.peakNps).toFixed(1)}</dd></div>
            </dl>
          </div>
          <SkillRadar radar={stats.radar} color={meta.color} />
        </div>

        <div className="mods">
          <Toggle on={settings.autoplay} label="AUTOPLAY" testId={TEST_IDS.selectAutoplayToggle} onChange={(autoplay) => controller.updateSettings({ autoplay })} />
          <Toggle on={settings.noFail} label="NO-FAIL" testId={TEST_IDS.selectNoFailToggle} onChange={(noFail) => controller.updateSettings({ noFail })} />
          <div className="stepper" role="group" aria-label="ハイスピード">
            <span>HI-SPEED</span>
            <button type="button" aria-label="遅く" disabled={settings.hiSpeed <= HI_SPEED.min} onClick={() => controller.updateSettings({ hiSpeed: stepHiSpeed(settings, -1) })}><Minus size={13} /></button>
            <b>{num(settings.hiSpeed, 6.5).toFixed(1)}</b>
            <button type="button" aria-label="速く" disabled={settings.hiSpeed >= HI_SPEED.max} onClick={() => controller.updateSettings({ hiSpeed: stepHiSpeed(settings, 1) })}><Plus size={13} /></button>
          </div>
          <label className="rate">
            <span>RATE</span>
            <select value={settings.playbackRate} onChange={(e) => controller.updateSettings({ playbackRate: Number(e.target.value) })}>
              {PLAYBACK_RATE_OPTIONS.map((r) => <option key={r} value={r}>{formatRate(r)}</option>)}
            </select>
          </label>
        </div>

        <button type="button" className="btn btn--launch" onClick={() => controller.startGame()} data-testid={TEST_IDS.selectLaunchBtn}>
          <Play size={20} fill="currentColor" /> LAUNCH
        </button>
      </section>
    </main>
  );
}
