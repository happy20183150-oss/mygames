import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { Crown, Play, Scale, ChevronsUp, Shield, Swords, Waypoints, Crosshair } from 'lucide-react';
import type { SportEngineApi } from '../shared/api';
import type {
  CharacterId,
  MatchConfig,
  MatchState,
  TacticalPresetId,
  TeamSide,
  TeamTactics,
} from '../shared/types';
import { CHARACTERS } from '../shared/characters';
import { TACTICAL_PRESETS } from '../shared/presets';
import { drawPortrait, type Pose } from './pixelSprites';

export const sides = ['A', 'B'] as const;
export const teamKey = (side: TeamSide) => (side === 'A' ? 'teamA' : 'teamB');
export const pct = (n: number) => Math.max(0, Math.min(n * 100, 100)) + '%';
export const fixed = (n: number) => n.toFixed(1);
export function roundedPossession({ A, B }: MatchState['teamStats']) {
  const aPct = Math.round(A.possessionPct);
  return [aPct, A.possessionPct + B.possessionPct > 0 ? 100 - aPct : 0] as const;
}

export type LabProps = {
  engine: SportEngineApi;
  draft: MatchConfig;
  edit: (fn: (config: MatchConfig) => void) => void;
  watch: (config: MatchConfig, scenario?: string) => void;
};
export function Portrait({
  id,
  side = 'A',
  size = 48,
  animated = false,
}: {
  id: CharacterId;
  side?: TeamSide;
  size?: number;
  animated?: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const canvas = ref.current!;
    drawPortrait(canvas, id, side);
    if (!animated || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const frames: Pose[] = ['idle', 'idle', 'windup', 'attack', 'idle', 'run1', 'run2', 'idle'];
    let i = 0;
    const timer = setInterval(() => drawPortrait(canvas, id, side, frames[i++ % frames.length]), 390);
    return () => clearInterval(timer);
  }, [id, side, animated]);
  return (
    <canvas
      ref={ref}
      className="portrait"
      aria-label={CHARACTERS[id].name}
      width={80}
      height={80}
      style={{ width: size, height: size }}
    />
  );
}
export function Crest({ side }: { side: TeamSide }) {
  return (
    <svg className={'crest ' + side} viewBox="0 0 64 64" aria-hidden="true">
      <path fill="currentColor" d="M32 2 59 11 56 38 48 49 32 62 16 49 8 38 5 11Z" />
      <path fill="#091126" d="M32 6 55 14 52 37 45 47 32 57 19 47 12 37 9 14Z" />
      {side === 'A' ? (
        <>
          <path
            fill="currentColor"
            d="M1 14 27 21 36 15 51 18 59 26 45 25 34 35 29 51 22 42 30 31 14 29 8 23 25 25 6 20Z"
          />
          <path fill="white" d="M14 16 32 20 38 17 50 19 54 22 43 22 31 28 33 23Z" />
          <path fill="currentColor" d="M14 33 26 33 21 39Z M36 39 48 30 43 40 33 48Z" />
        </>
      ) : (
        <>
          <path
            fill="currentColor"
            d="M6 5 24 17 32 13 40 17 58 5 52 28 57 33 46 36 49 41 38 46 32 54 26 46 15 41 18 36 7 33 12 28Z"
          />
          <path
            fill="#111529"
            d="M12 13 26 24 32 19 38 24 52 13 47 29 51 31 40 34 43 39 35 40 32 47 29 40 21 39 24 34 13 31 17 29Z"
          />
          <path fill="white" d="M17 26 28 29 30 34 23 32Z M47 26 36 29 34 34 41 32Z M28 37H36L32 41Z" />
        </>
      )}
    </svg>
  );
}

export function Meter({ value, color, label }: { value: number; color?: string; label?: string }) {
  return (
    <span className="meter" aria-label={label}>
      <i style={{ width: pct(value), background: color }} />
    </span>
  );
}
export function Slider({
  name,
  value,
  onChange,
  min = 0,
  max = 100,
  step = 1,
  unit = '',
}: {
  name: string;
  value: number;
  onChange: (n: number) => void;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
}) {
  return (
    <label className="slider">
      <span>{name}</span>
      <b>
        {step < 1 ? value.toFixed(step < 0.1 ? 2 : 1) : value}
        {unit}
      </b>
      <input
        type="range"
        aria-label={name}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(e.target.valueAsNumber)}
      />
    </label>
  );
}
const tacticsLabels = [
  ['pressHeight', 'プレス位置'],
  ['combatAggression', '格闘積極性'],
  ['passTendency', 'パス志向'],
  ['peelPriority', '護衛優先度'],
  ['skillDiscipline', 'スキル温存度'],
] as const;
const presets = {
  balanced: [Scale, '攻守を切替'],
  high_press: [ChevronsUp, '前線で強奪'],
  counter_strike: [Shield, '奪って速攻'],
  brawl_rush: [Swords, 'K.O.で突破'],
  tiki_taka: [Waypoints, 'パスで崩す'],
  protect_ace: [Crosshair, '護衛・集中'],
} as const;
export function TacticsEditor({
  tactics,
  handles,
  characters,
  change,
}: {
  tactics: TeamTactics;
  handles: string[];
  characters?: CharacterId[];
  change: (v: TeamTactics) => void;
}) {
  return (
    <div className="tactics">
      <div className="tactic-deck" role="group" aria-label="戦術プリセット">
        {(Object.keys(presets) as TacticalPresetId[]).map((id) => {
          const [Icon, cue] = presets[id],
            preset = TACTICAL_PRESETS[id];
          return (
            <button
              key={id}
              aria-pressed={tactics.preset === id}
              onClick={() => change({ ...preset.tactics })}
            >
              <Icon size={19} />
              <span>
                {preset.label}
                <small>{cue}</small>
              </span>
            </button>
          );
        })}
      </div>
      <p>{TACTICAL_PRESETS[tactics.preset].description}</p>
      <div className="ace-bar" role="group" aria-label="エース指定">
        <b>
          <Crown size={16} /> エース指定
        </b>
        <button
          aria-pressed={tactics.aceSlotIndex === null}
          onClick={() => change({ ...tactics, aceSlotIndex: null })}
        >
          なし
        </button>
        {handles.map((handle, i) => {
          const id = characters?.[i];
          return (
            <button
              key={i}
              aria-pressed={tactics.aceSlotIndex === i}
              onClick={() => change({ ...tactics, aceSlotIndex: i })}
            >
              {id && (
                <>
                  <i style={{ background: CHARACTERS[id].primaryColor }} />
                  <Portrait id={id} size={32} />
                </>
              )}
              {handle}
            </button>
          );
        })}
      </div>
      <div className="tactic-sliders">
        {tacticsLabels.map(([key, name]) => (
          <Slider
            key={key}
            name={name}
            value={tactics[key]}
            onChange={(v) => change({ ...tactics, [key]: v })}
          />
        ))}
      </div>
    </div>
  );
}
export function LabHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle: string;
  action?: ReactNode;
}) {
  return (
    <div className="lab-title spread">
      <div>
        <small>{subtitle}</small>
        <h1>{title}</h1>
      </div>
      {action}
    </div>
  );
}
export function WatchButton({ onClick }: { onClick: () => void }) {
  return (
    <button className="primary" onClick={onClick}>
      <Play fill="currentColor" size={16} />
      この設定でリアルタイム観戦
    </button>
  );
}
