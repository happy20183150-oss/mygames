import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import type { AppController } from '../shared/contracts';
import { ALL_CHANNELS, formatKeyCode } from '../shared/constants';
import { TEST_IDS } from '../shared/testids';
import type { CameraFxMode, GameSettings, InputChannel } from '../shared/types';
import { Modal } from './components/primitives';
import { HI_SPEED, clamp, formatMs, median, num } from './format';

const OFFSET_RANGE = 250;
const PULSE_MS = 600;
const MIN_TAPS = 4;
const CAMERA: ReadonlyArray<{ id: CameraFxMode; note: string }> = [
  { id: 'full', note: '全演出' },
  { id: 'reduced', note: '控えめ' },
  { id: 'static', note: '固定' },
];
const CHANNEL_LABEL: Record<InputChannel, string> = {
  railL: 'RAIL L', lane0: 'LANE 1', lane1: 'LANE 2', lane2: 'LANE 3', lane3: 'LANE 4', railR: 'RAIL R', slam: 'SLAM',
};

function Slider({ label, value, min, max, step, testId, format, onChange }: {
  label: string; value: number; min: number; max: number; step: number; testId: string; format: (v: number) => string; onChange: (v: number) => void;
}) {
  const v = clamp(value, min, max);
  return (
    <label className="slider">
      <span>{label}</span>
      <input
        type="range" min={min} max={max} step={step} value={v} data-testid={testId}
        style={{ '--fill': `${((v - min) / (max - min)) * 100}%` } as CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <output>{format(num(value))}</output>
    </label>
  );
}

/**
 * Taps are compared with the nearest metronome pulse, so the median is the player's total
 * output + input latency: exactly what `audioOffsetMs` subtracts from the song clock.
 */
function Calibrator({ controller, current }: { controller: AppController; current: number }) {
  const [running, setRunning] = useState(false);
  const [taps, setTaps] = useState<number[]>([]);
  const [beat, setBeat] = useState(0);
  const pulses = useRef<number[]>([]);

  useEffect(() => {
    if (!running) return;
    const pulse = () => {
      pulses.current = [...pulses.current.slice(-3), performance.now()];
      controller.playCalibrationPulse();
      setBeat((b) => b + 1);
    };
    pulse();
    const id = window.setInterval(pulse, PULSE_MS);
    return () => window.clearInterval(id);
  }, [running, controller]);

  const tap = useCallback((at: number) => {
    let best = Infinity;
    for (const p of pulses.current) if (Math.abs(at - p) < Math.abs(best)) best = at - p;
    // slightly early taps belong to the pulse that has not fired yet
    if (best > PULSE_MS * 0.6) best -= PULSE_MS;
    if (Number.isFinite(best)) setTaps((t) => [...t.slice(-15), best]);
  }, []);

  useEffect(() => {
    if (!running) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      e.preventDefault();
      e.stopPropagation();
      if (e.type === 'keydown' && !e.repeat) tap(e.timeStamp);
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keyup', onKey, true);
    };
  }, [running, tap]);

  const result = Math.round(median(taps));
  const ready = taps.length >= MIN_TAPS;
  const toggle = () => {
    if (!running) {
      setTaps([]);
      pulses.current = [];
    }
    setRunning(!running);
  };
  return (
    <section className="calib">
      <h3>TAP TO BEAT <small>音に合わせて{MIN_TAPS}回以上タップ</small></h3>
      <div className="calib__row">
        <button type="button" className="btn" onClick={toggle} aria-pressed={running} data-testid={TEST_IDS.calibStartBtn}>{running ? 'STOP BEAT' : 'START BEAT'}</button>
        <button
          type="button" className="calib__pad" disabled={!running} data-testid={TEST_IDS.calibTapBtn}
          onPointerDown={(e) => tap(e.timeStamp)} onClick={(e) => { if (e.detail === 0) tap(e.timeStamp); }}
        >
          {running && <i key={beat} />}
          TAP TO BEAT <kbd>SPACE</kbd>
        </button>
        <button
          type="button" className="btn btn--primary" disabled={!ready} data-testid={TEST_IDS.calibApplyBtn}
          onClick={() => { controller.updateSettings({ audioOffsetMs: clamp(result, -OFFSET_RANGE, OFFSET_RANGE) }); setRunning(false); }}
        >APPLY OFFSET</button>
      </div>
      <div className="calib__plot" aria-hidden="true">
        <i className="timing__zero" />
        {taps.map((t, i) => <i key={i} className="timing__tick" style={{ left: `${50 + clamp(t / PULSE_MS, -0.5, 0.5) * 100}%` }} />)}
        {ready && <i className="timing__mean" style={{ left: `${50 + clamp(result / PULSE_MS, -0.5, 0.5) * 100}%` }} />}
      </div>
      <p className="calib__read" aria-live="polite">
        {ready ? <>測定値 <b>{formatMs(result, 0)} ms</b>（現在 {formatMs(current, 0)} ms）</> : running ? `タップ ${taps.length} / ${MIN_TAPS}` : `現在のオフセット ${formatMs(current, 0)} ms`}
      </p>
    </section>
  );
}

function KeyRemapper({ controller, settings }: { controller: AppController; settings: GameSettings }) {
  const [listening, setListening] = useState<InputChannel | null>(null);
  const keys = settings.keyBindings;

  useEffect(() => {
    if (!listening) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat) return;
      if (e.code && e.code !== 'Escape') {
        const next = { ...keys, [listening]: e.code };
        // swap instead of leaving two channels on one key
        const clash = ALL_CHANNELS.find((c) => c !== listening && keys[c] === e.code);
        if (clash) next[clash] = keys[listening];
        controller.updateSettings({ keyBindings: next });
      }
      setListening(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [listening, keys, controller]);

  return (
    <section>
      <h3>KEY CONFIG <small>{listening ? '割り当てるキーを押す（Escで中止）' : 'クリックして変更'}</small></h3>
      <div className="remap">
        {ALL_CHANNELS.map((c) => (
          <button key={c} type="button" data-ch={c} data-listening={listening === c} onClick={() => setListening(listening === c ? null : c)}>
            <small>{CHANNEL_LABEL[c]}</small>
            <b>{listening === c ? '…' : formatKeyCode(keys[c])}</b>
          </button>
        ))}
      </div>
      <button type="button" className="btn btn--ghost" onClick={() => { setListening(null); controller.resetKeyBindings(); }} data-testid={TEST_IDS.settingsResetKeysBtn}>RESET KEYS</button>
    </section>
  );
}

export function SettingsModal({ controller, settings }: { controller: AppController; settings: GameSettings }) {
  const set = (p: Partial<GameSettings>) => controller.updateSettings(p);
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  return (
    <Modal title="SETTINGS" testId={TEST_IDS.settingsModal} closeTestId={TEST_IDS.settingsCloseBtn} onClose={() => controller.closeSettings()} wide>
      <div className="settings">
        <section className="settings__sliders">
          <Slider label="HI-SPEED" value={settings.hiSpeed} min={HI_SPEED.min} max={HI_SPEED.max} step={HI_SPEED.step} testId={TEST_IDS.settingsHiSpeed} format={(v) => v.toFixed(1)} onChange={(hiSpeed) => set({ hiSpeed })} />
          <Slider label="MUSIC" value={settings.musicVolume} min={0} max={1} step={0.01} testId={TEST_IDS.settingsMusicVol} format={pct} onChange={(musicVolume) => set({ musicVolume })} />
          <Slider label="HITSOUND" value={settings.hitsoundVolume} min={0} max={1} step={0.01} testId={TEST_IDS.settingsHitsoundVol} format={pct} onChange={(hitsoundVolume) => set({ hitsoundVolume })} />
          <div className="segment" role="radiogroup" aria-label="カメラ演出">
            <span>CAMERA FX</span>
            {CAMERA.map((m) => (
              <button key={m.id} type="button" role="radio" aria-checked={settings.cameraFx === m.id} data-testid={TEST_IDS.settingsCameraFx(m.id)} onClick={() => set({ cameraFx: m.id })}>
                {m.id.toUpperCase()}<small>{m.note}</small>
              </button>
            ))}
          </div>
        </section>
        <div>
          <Slider label="OFFSET" value={settings.audioOffsetMs} min={-OFFSET_RANGE} max={OFFSET_RANGE} step={1} testId={TEST_IDS.settingsOffset} format={(v) => `${formatMs(v, 0)} ms`} onChange={(audioOffsetMs) => set({ audioOffsetMs })} />
          <Calibrator controller={controller} current={settings.audioOffsetMs} />
        </div>
        <KeyRemapper controller={controller} settings={settings} />
      </div>
    </Modal>
  );
}
