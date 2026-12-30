import { memo, useState } from 'react';
import type { ChartRadar, TrackSection } from '../../shared/types';
import { binTiming, clamp, formatMs, formatTime } from '../format';

/** 32-bucket note density, mirrored around the centre line, with DROP / FINAL sections shaded. */
export const DensityWaveform = memo(function DensityWaveform({ buckets, color, durationSec, sections, totalNotes }: {
  buckets: number[]; color: string; durationSec: number; sections: TrackSection[]; totalNotes: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 320;
  const H = 76;
  const n = Math.max(1, buckets.length);
  const slot = W / n;
  const sum = buckets.reduce((a, b) => a + Math.max(0, b || 0), 0);
  const max = Math.max(1e-6, ...buckets.map((b) => b || 0));
  const dur = Math.max(1, durationSec);
  const at = hover === null ? null : {
    time: (hover * dur) / n,
    nps: sum > 0 ? ((buckets[hover] || 0) / sum) * totalNotes / (dur / n) : 0,
    section: sections.find((s) => s.endSec > ((hover + 0.5) * dur) / n)?.name ?? '',
  };
  return (
    <figure className="chart">
      <figcaption>
        <span>DENSITY</span>
        <span className="chart__read">
          {at ? `${formatTime(at.time)}  ${at.section}  ${at.nps.toFixed(1)} NPS` : `0:00 – ${formatTime(durationSec)}`}
        </span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`ノーツ密度の推移。合計${totalNotes}ノーツ`} onPointerLeave={() => setHover(null)}>
        {sections.filter((s) => s.name === 'DROP' || s.name === 'FINAL').map((s) => (
          <rect key={`${s.name}${s.startSec}`} x={(clamp(s.startSec / dur, 0, 1)) * W} width={clamp((s.endSec - s.startSec) / dur, 0, 1) * W} y={0} height={H} className="chart__band" />
        ))}
        <line x1={0} x2={W} y1={H / 2} y2={H / 2} className="chart__axis" />
        {buckets.map((b, i) => {
          const h = Math.max(1.5, clamp((b || 0) / max, 0, 1) * (H - 8));
          return (
            <g key={i} onPointerEnter={() => setHover(i)}>
              <rect x={i * slot} y={0} width={slot} height={H} fill="transparent" />
              <rect x={i * slot + 1.5} y={(H - h) / 2} width={Math.max(1, slot - 3)} height={h} rx={2} fill={color} opacity={hover === null || hover === i ? 0.92 : 0.45} />
            </g>
          );
        })}
      </svg>
    </figure>
  );
});

const AXES: ReadonlyArray<{ key: keyof ChartRadar; label: string }> = [
  { key: 'stream', label: 'STREAM' },
  { key: 'tech', label: 'TECH' },
  { key: 'chord', label: 'CHORD' },
  { key: 'rail', label: 'RAIL' },
  { key: 'slam', label: 'SLAM' },
];

/** Skill profile; every axis is a fixed 0–100 scale so charts stay comparable. */
export const SkillRadar = memo(function SkillRadar({ radar, color }: { radar: ChartRadar; color: string }) {
  const R = 42;
  const pt = (i: number, r: number): [number, number] => {
    const a = -Math.PI / 2 + (i * Math.PI * 2) / AXES.length;
    return [Math.cos(a) * r, Math.sin(a) * r];
  };
  const poly = (r: (i: number) => number): string =>
    AXES.map((_, i) => pt(i, r(i)).map((v) => v.toFixed(2)).join(',')).join(' ');
  const value = (i: number): number => clamp(radar[AXES[i].key], 0, 100);
  return (
    <svg className="radar" viewBox="-114 -68 228 130" role="img" aria-label={AXES.map((a, i) => `${a.label} ${Math.round(value(i))}`).join(', ')}>
      {[1, 0.66, 0.33].map((k) => <polygon key={k} points={poly(() => R * k)} className="radar__grid" />)}
      {AXES.map((a, i) => {
        const [x, y] = pt(i, R);
        return <line key={a.key} x1={0} y1={0} x2={x} y2={y} className="radar__grid" />;
      })}
      <polygon points={poly((i) => R * (0.04 + 0.96 * (value(i) / 100)))} fill={color} fillOpacity={0.26} stroke={color} strokeWidth={2} strokeLinejoin="round" />
      {AXES.map((a, i) => {
        const [x, y] = pt(i, R + 9);
        const anchor = Math.abs(x) < 5 ? 'middle' : x > 0 ? 'start' : 'end';
        return (
          <text key={a.key} x={x} y={y + (i === 0 ? -1 : 4)} textAnchor={anchor} className="radar__label">
            {a.label} <tspan className="radar__value">{Math.round(value(i))}</tspan>
          </text>
        );
      })}
    </svg>
  );
});

/** Distribution of signed hit errors in 10 ms bins; negative = early. */
export const TimingHistogram = memo(function TimingHistogram({ errors, mean, color }: {
  errors: number[]; mean: number; color: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 420;
  const H = 104;
  const base = H - 16;
  const { bins, max } = binTiming(errors);
  const slot = W / bins.length;
  const toX = (ms: number): number => ((clamp(ms, -140, 140) + 140) / 280) * W;
  const h = hover === null ? null : bins[hover];
  return (
    <figure className="chart">
      <figcaption>
        <span>TIMING</span>
        <span className="chart__read">
          {h ? `${formatMs(h.from, 0)} 〜 ${formatMs(h.to, 0)} ms  ${h.count} hits` : max === 0 ? '判定データなし' : `${errors.length} hits`}
        </span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`タイミング分布。平均 ${formatMs(mean)}ミリ秒`} onPointerLeave={() => setHover(null)}>
        <rect x={toX(-25)} width={toX(25) - toX(-25)} y={0} height={base} className="chart__band" />
        {bins.map((b, i) => {
          const bh = max > 0 ? (b.count / max) * (base - 8) : 0;
          return (
            <g key={b.from} onPointerEnter={() => setHover(i)}>
              <rect x={i * slot} y={0} width={slot} height={base} fill="transparent" />
              {b.count > 0 && (
                <rect x={i * slot + 1} y={base - Math.max(2, bh)} width={slot - 2} height={Math.max(2, bh)} rx={2} fill={color} opacity={hover === null || hover === i ? 0.92 : 0.45} />
              )}
            </g>
          );
        })}
        <line x1={0} x2={W} y1={base} y2={base} className="chart__axis" />
        <line x1={W / 2} x2={W / 2} y1={0} y2={base} className="chart__zero" />
        {max > 0 && <path d={`M${toX(mean).toFixed(1)} 7l-5 -7h10z`} className="chart__mean" />}
        <text x={0} y={H - 3} className="chart__tick">EARLY</text>
        <text x={toX(-50)} y={H - 3} textAnchor="middle" className="chart__tick">−50</text>
        <text x={W / 2} y={H - 3} textAnchor="middle" className="chart__tick">0 ms</text>
        <text x={toX(50)} y={H - 3} textAnchor="middle" className="chart__tick">+50</text>
        <text x={W} y={H - 3} textAnchor="end" className="chart__tick">LATE</text>
      </svg>
    </figure>
  );
});
