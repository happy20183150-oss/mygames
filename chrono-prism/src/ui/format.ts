import type { GameSettings } from '../shared/types';

export const num = (v: number, fallback = 0): number => (Number.isFinite(v) ? v : fallback);
export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, num(v, lo)));
export const formatScore = (v: number): string => Math.round(Math.max(0, num(v))).toString().padStart(7, '0');
export const formatPct = (v: number): string => `${clamp(v, 0, 100).toFixed(2)}%`;
export const formatTime = (sec: number): string => {
  const s = Math.max(0, Math.floor(num(sec)));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
export const formatMs = (v: number, digits = 1): string => {
  const x = num(v);
  const body = Math.abs(x).toFixed(digits);
  return Number(body) === 0 ? `±${body}` : `${x > 0 ? '+' : '−'}${body}`;
};
export const formatRate = (r: number): string => `${Number(num(r, 1).toFixed(2))}×`;

export const HI_SPEED = { min: 2, max: 18, step: 0.5 } as const;
export const stepHiSpeed = (s: GameSettings, dir: 1 | -1): number =>
  clamp(Math.round((s.hiSpeed + dir * HI_SPEED.step) * 2) / 2, HI_SPEED.min, HI_SPEED.max);

export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export interface TimingBin {
  from: number;
  to: number;
  count: number;
}
/** Bins judged hits into ±range ms; outliers (misses) are clamped into the edge bins. */
export function binTiming(errors: readonly number[], range = 140, width = 10): { bins: TimingBin[]; max: number } {
  const n = Math.round((range * 2) / width);
  const bins: TimingBin[] = Array.from({ length: n }, (_, i) => ({
    from: -range + i * width, to: -range + (i + 1) * width, count: 0,
  }));
  let max = 0;
  for (const e of errors) {
    if (!Number.isFinite(e)) continue;
    const bin = bins[Math.min(n - 1, Math.max(0, Math.floor((e + range) / width)))];
    bin.count++;
    if (bin.count > max) max = bin.count;
  }
  return { bins, max };
}
