import type { CSSProperties, PointerEvent } from 'react';
import { Pause } from 'lucide-react';
import type { AppController, UIState } from '../shared/contracts';
import { ALL_CHANNELS, DIFFICULTY_META, GRADE_COLOR, JUDGMENT_META, TIMING_WINDOWS_MS, formatKeyCode } from '../shared/constants';
import { TEST_IDS } from '../shared/testids';
import type { GameSettings, InputChannel, RenderSnapshot } from '../shared/types';
import { clamp, formatPct, formatScore, formatTime, num } from './format';

const KEY_ORDER: readonly InputChannel[] = ['railL', 'lane0', 'lane1', 'slam', 'lane2', 'lane3', 'railR'];
const RANGE = TIMING_WINDOWS_MS.good;
const pos = (ms: number): string => `${(50 + (clamp(ms, -RANGE, RANGE) / RANGE) * 50).toFixed(2)}%`;
const comboTier = (combo: number): number => (combo >= 300 ? 4 : combo >= 100 ? 3 : combo >= 30 ? 2 : combo >= 10 ? 1 : 0);

function TimingBar({ deltas }: { deltas: number[] }) {
  // misses are not timing information
  const hits = deltas.filter((d) => Number.isFinite(d) && Math.abs(d) <= RANGE);
  const mean = hits.length ? hits.reduce((a, b) => a + b, 0) / hits.length : 0;
  const zone = (ms: number): CSSProperties => ({ left: pos(-ms), right: pos(-ms) });
  return (
    <div className="timing" data-testid={TEST_IDS.hudTimingBar} role="img" aria-label="早い・遅いの傾向">
      <span>EARLY</span>
      <div className="timing__track">
        <i className="timing__zone timing__zone--great" style={zone(TIMING_WINDOWS_MS.great)} />
        <i className="timing__zone timing__zone--perfect" style={zone(TIMING_WINDOWS_MS.perfect)} />
        <i className="timing__zone timing__zone--prism" style={zone(TIMING_WINDOWS_MS.prism)} />
        <i className="timing__zero" />
        {hits.map((d, i) => <i key={i} className="timing__tick" style={{ left: pos(d), opacity: 0.2 + 0.8 * ((i + 1) / hits.length) }} />)}
        {hits.length > 0 && <i className="timing__mean" style={{ left: pos(mean) }} />}
      </div>
      <span>LATE</span>
    </div>
  );
}

function Keycap({ channel, snapshot, settings, controller }: {
  channel: InputChannel; snapshot: RenderSnapshot; settings: GameSettings; controller: AppController;
}) {
  const used = channel === 'slam' ? snapshot.usesSlam : channel === 'railL' || channel === 'railR' ? snapshot.usesRails : true;
  const release = () => controller.triggerChannelInput(channel, false);
  const press = (e: PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    controller.triggerChannelInput(channel, true);
  };
  return (
    <button
      type="button" tabIndex={-1} className="keycap" data-ch={channel} data-used={used} data-active={snapshot.activeChannels[channel]}
      data-testid={TEST_IDS.hudKeycap(channel)} aria-label={`${channel} (${formatKeyCode(settings.keyBindings[channel])})`}
      style={{ '--flash': clamp(snapshot.channelPressFlash[channel], 0, 1) } as CSSProperties}
      onMouseDown={(e) => e.preventDefault()} onPointerDown={press} onPointerUp={release} onPointerCancel={release}
      onContextMenu={(e) => e.preventDefault()}
    >
      {formatKeyCode(settings.keyBindings[channel])}
    </button>
  );
}

export function GameplayHud({ controller, state }: { controller: AppController; state: UIState }) {
  const { snapshot: s, settings } = state;
  const progress = clamp(s.songTimeSec / Math.max(1, s.durationSec), 0, 1);
  const health = clamp(s.health, 0, 100);
  const meter = clamp(s.overdriveMeter, 0, 100);
  const j = s.recentJudgment;
  // the stage clock drives expiry, so pausing freezes the flash too
  const fresh = j !== null && s.songTimeSec - j.timestampSec < 0.6;
  const diff = Object.values(DIFFICULTY_META).find((d) => d.label === s.difficultyLabel);

  return (
    <div className="hud" data-testid={TEST_IDS.hudOverlay} data-overdrive={s.overdriveActive}>
      <div className="hud__frame" aria-hidden="true" />
      <div className="hud__tl">
        <h1>{s.trackTitle}</h1>
        <div className="hud__meta">
          <span className="pill" style={{ '--d': diff?.color ?? 'var(--p)' } as CSSProperties}>{s.difficultyLabel} <b>{s.level}</b></span>
          <span key={s.sectionName} className="hud__section" data-testid={TEST_IDS.hudSection}>{s.sectionName}</span>
          <span className="hud__time">{formatTime(s.songTimeSec)} / {formatTime(s.durationSec)}</span>
        </div>
        <div className="hud__progress"><i style={{ transform: `scaleX(${progress})` }} /></div>
      </div>

      <div className="hud__tr">
        <div className="hud__score" data-testid={TEST_IDS.hudScore}>{formatScore(s.score)}</div>
        <div className="hud__sub">
          <span data-testid={TEST_IDS.hudAccuracy}>{formatPct(s.accuracy)}</span>
          <b data-testid={TEST_IDS.hudGrade} style={{ color: GRADE_COLOR[s.grade] }}>{s.grade}</b>
        </div>
      </div>
      <button
        type="button" tabIndex={-1} className="icon-btn hud__pause" aria-label="一時停止" data-testid={TEST_IDS.hudPauseBtn}
        onMouseDown={(e) => e.preventDefault()} onClick={() => controller.pauseGame()}
      ><Pause size={17} fill="currentColor" /></button>

      <div className="gauge gauge--hp" data-low={health <= 30} data-testid={TEST_IDS.hudHealth} role="meter" aria-label="シールド" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(health)}>
        <b>{Math.round(health)}</b>
        <div className="gauge__track"><i style={{ transform: `scaleY(${health / 100})` }} /></div>
        <span>HP</span>
      </div>
      {(s.autoplay || settings.noFail) && (
        <div className="hud__mods">
          {s.autoplay && <span className="mod mod--auto">AUTOPLAY</span>}
          {settings.noFail && <span className="mod">NO-FAIL</span>}
        </div>
      )}

      <div className="gauge gauge--od" data-active={s.overdriveActive} data-testid={TEST_IDS.hudOverdrive} role="meter" aria-label="オーバードライブ" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(meter)}>
        <b key={s.multiplier}>{num(s.multiplier, 1)}×</b>
        <div className="gauge__track"><i style={{ transform: `scaleY(${meter / 100})` }} /></div>
        <span>OD</span>
      </div>

      <div className="hud__center">
        <div className="combo" data-tier={comboTier(s.combo)} data-hidden={s.combo < 2} data-testid={TEST_IDS.hudCombo}>
          <b key={s.combo}>{s.combo}</b><span>COMBO</span>
        </div>
        <div className="judge" data-testid={TEST_IDS.hudJudgment} data-judgment={fresh && j ? j.judgment : ''}>
          {fresh && j && (
            <div key={j.seq} className="judge__pop" style={{ color: JUDGMENT_META[j.judgment].color }}>
              {JUDGMENT_META[j.judgment].label}
              {(j.judgment === 'great' || j.judgment === 'good') && <small>{j.deltaMs < 0 ? 'EARLY' : 'LATE'}</small>}
            </div>
          )}
        </div>
        <TimingBar deltas={s.recentTimingDeltas} />
      </div>

      <div className="keystrip" aria-label={`入力キー ${ALL_CHANNELS.length}`} role="group">
        {KEY_ORDER.map((c) => <Keycap key={c} channel={c} snapshot={s} settings={settings} controller={controller} />)}
      </div>
    </div>
  );
}
