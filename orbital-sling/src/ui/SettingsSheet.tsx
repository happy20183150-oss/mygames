import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppController } from '../shared/contracts';
import { TEST_IDS } from '../shared/testids';
import type { GameSettings, MotionFxMode } from '../shared/types';
import { Segmented, Sheet, Slider, Toggle } from './controls';

const PERIOD_MS = 600;
const MIN_TAPS = 6;
const MAX_TAPS = 16;
const OFFSET_LIMIT = 300;

const clampOffset = (ms: number): number => Math.max(-OFFSET_LIMIT, Math.min(OFFSET_LIMIT, Math.round(ms)));

function median(values: readonly number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Positive offset = the player hears (and so taps) late, matching `effective = song − offset`. */
function Calibration({ controller, offset }: { controller: AppController; offset: number }) {
  const [running, setRunning] = useState(false);
  const [taps, setTaps] = useState<number[]>([]);
  const [beat, setBeat] = useState(0);
  const pulses = useRef<number[]>([]);

  useEffect(() => {
    if (!running) return;
    // self-correcting timeout: setInterval drift would otherwise be measured as player latency
    let timer: ReturnType<typeof setTimeout>;
    let next = performance.now();
    pulses.current = [];
    const fire = (): void => {
      controller.playCalibrationPulse();
      pulses.current = [...pulses.current.slice(-3), performance.now()];
      setBeat((b) => b + 1);
      next = Math.max(next + PERIOD_MS, performance.now() + PERIOD_MS * 0.5);
      timer = setTimeout(fire, next - performance.now());
    };
    fire();
    return () => clearTimeout(timer);
  }, [running, controller]);

  const start = useCallback(() => {
    setTaps([]);
    setRunning(true);
  }, []);

  const tap = (): void => {
    const now = performance.now();
    if (!running) return start();
    const last = pulses.current[pulses.current.length - 1];
    if (last === undefined) return;
    const since = now - last;
    const delta = since > PERIOD_MS * 0.6 ? since - PERIOD_MS : since;
    setTaps((t) => [...t.slice(-(MAX_TAPS - 1)), delta]);
  };

  const ready = taps.length >= MIN_TAPS;
  const suggested = clampOffset(taps.length ? median(taps) : 0);
  const signed = (n: number): string => `${n > 0 ? '+' : ''}${n}ms`;
  const nudge = (d: number): void => controller.updateSettings({ audioOffsetMs: clampOffset(offset + d) });

  return (
    <section className="calib">
      <div className="calib-head">
        <div><b>音ズレ調整</b><small>クリック音に合わせてタップ</small></div>
        <div className="stepper">
          <button type="button" aria-label="5ミリ秒早く" onClick={() => nudge(-5)}>−</button>
          <output>{signed(offset)}</output>
          <button type="button" aria-label="5ミリ秒遅く" onClick={() => nudge(5)}>＋</button>
        </div>
      </div>
      <div className="calib-pads">
        <button type="button" className="calib-pulse" aria-pressed={running} data-testid={TEST_IDS.settingsCalibrationPulseBtn} onClick={() => (running ? setRunning(false) : start())}>
          <i key={beat} data-live={running} />
          <span>{running ? '停止' : 'クリック開始'}</span>
        </button>
        <button
          type="button" className="calib-tap" data-testid={TEST_IDS.settingsCalibrationTapBtn}
          onPointerDown={(e) => { if (e.isPrimary) tap(); }}
          onKeyDown={(e) => { if (!e.repeat && (e.key === ' ' || e.key === 'Enter')) tap(); }}
        >
          <b>TAP</b>
          <span>{taps.length === 0 ? `${MIN_TAPS}回以上タップ` : ready ? `測定値 ${signed(suggested)}` : `あと ${MIN_TAPS - taps.length} 回`}</span>
          <span className="tap-dots" aria-hidden="true">
            {taps.map((d, i) => <i key={i} style={{ left: `${50 + Math.max(-48, Math.min(48, d / 4))}%` }} />)}
          </span>
        </button>
      </div>
      {ready && (
        <button
          type="button" className="btn-primary calib-apply"
          onClick={() => {
            controller.updateSettings({ audioOffsetMs: suggested });
            setRunning(false);
            setTaps([]);
          }}
        >
          {signed(suggested)} を適用
        </button>
      )}
    </section>
  );
}

const MOTION: ReadonlyArray<{ value: MotionFxMode; label: string }> = [
  { value: 'full', label: 'フル' }, { value: 'reduced', label: '控えめ' }, { value: 'calm', label: '最小' },
];
const RATES = [0.75, 0.85, 1, 1.15, 1.25].map((v) => ({ value: v, label: `${v === 1 ? '1.0' : v}x` }));
const percent = (v: number): string => `${Math.round(v * 100)}%`;

export function SettingsSheet({ controller, settings: s }: { controller: AppController; settings: GameSettings }) {
  const set = (patch: Partial<GameSettings>): void => controller.updateSettings(patch);
  return (
    <Sheet title="設定" kicker="SETTINGS" testId={TEST_IDS.settingsSheet} closeTestId={TEST_IDS.settingsCloseBtn} onClose={() => controller.closeSettings()}>
      <Calibration controller={controller} offset={s.audioOffsetMs} />
      <section className="set-group">
        <Slider label="音楽" value={s.musicVolume} min={0} max={1} step={0.05} format={percent} onChange={(musicVolume) => set({ musicVolume })} />
        <Slider label="ヒット音" value={s.hitsoundVolume} min={0} max={1} step={0.05} format={percent} onChange={(hitsoundVolume) => set({ hitsoundVolume })} />
        <Slider label="接近スピード" value={s.approachSpeed} min={0.8} max={1.4} step={0.05} format={(v) => `${v.toFixed(2)}x`} onChange={(approachSpeed) => set({ approachSpeed })} />
      </section>
      <section className="set-group">
        <Segmented label="再生速度" value={s.playbackRate} options={RATES} onChange={(playbackRate) => set({ playbackRate })} />
        <Segmented label="画面の動き" value={s.motionFx} options={MOTION} onChange={(motionFx) => set({ motionFx })} />
      </section>
      <section className="set-group">
        <Toggle label="片手モード" note="BINARYを1本指で叩ける" checked={s.oneHandMode} onChange={(oneHandMode) => set({ oneHandMode })} />
        <Toggle label="NO-FAIL" note="シールドが尽きても続行" checked={s.noFail} onChange={(noFail) => set({ noFail })} />
        <Toggle label="AUTOPLAY" note="自動演奏を観賞" checked={s.autoplay} onChange={(autoplay) => set({ autoplay })} />
        <Toggle label="操作ヒント" note="ノーツの操作名を表示" checked={s.showActionHints} onChange={(showActionHints) => set({ showActionHints })} />
      </section>
    </Sheet>
  );
}
