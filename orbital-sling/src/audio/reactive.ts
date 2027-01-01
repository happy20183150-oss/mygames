import type { AudioReactiveFrame } from '../shared/types';
import { lowerBound, type ScoreEvent, type VoiceKind } from './score';

export const FFT_BINS = 32;

/** voice → [centre bin, spread, level, decay seconds, sustained] for the silent-context visual model */
const SPECTRUM: Record<VoiceKind, readonly [number, number, number, number, boolean]> = {
  kick: [1, 2.4, 1, 0.16, false],
  snare: [15, 6, 0.6, 0.13, false],
  hat: [28, 3, 0.38, 0.05, false],
  openHat: [27, 4, 0.46, 0.14, false],
  bass: [4, 3, 0.58, 0.22, true],
  lead: [19, 3.5, 0.52, 0.2, true],
  arp: [22, 3, 0.36, 0.1, false],
  pad: [12, 7, 0.34, 0.5, true],
  riser: [20, 8, 0.4, 0.5, true],
  drop: [3, 7, 1, 0.6, false],
};

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);

/** Turns analyser data, or a modelled spectrum when the context is silent, into a smoothed frame. */
export class ReactiveSampler {
  private readonly raw = new Float32Array(FFT_BINS);
  private readonly bytes = new Uint8Array(128);
  private readonly frame: AudioReactiveFrame = {
    bass: 0, mid: 0, high: 0, energy: 0, beatPulse: 0, bins: new Array<number>(FFT_BINS).fill(0),
  };
  private lastMs = 0;

  /** Returns false when the analyser holds (almost) nothing. */
  readAnalyser(analyser: AnalyserNode): boolean {
    analyser.getByteFrequencyData(this.bytes);
    let sum = 0;
    let prev = 0;
    for (let i = 0; i < FFT_BINS; i++) {
      const end = Math.max(prev + 1, Math.round(Math.pow((i + 1) / FFT_BINS, 1.9) * 92));
      let peak = 0;
      let acc = 0;
      for (let b = prev; b < end; b++) {
        const x = this.bytes[b] / 255;
        acc += x;
        if (x > peak) peak = x;
      }
      const v = 0.5 * peak + (0.5 * acc) / (end - prev);
      this.raw[i] = clamp01(Math.pow(v * (0.82 + (i / FFT_BINS) * 0.75), 1.45));
      sum += v;
      prev = end;
    }
    return sum > 0.35;
  }

  modelEvents(events: readonly ScoreEvent[], songTime: number): void {
    const { raw } = this;
    for (let i = 0; i < FFT_BINS; i++) raw[i] = 0.05 + 0.03 * Math.sin(songTime * 2.1 + i * 0.7);
    for (let e = lowerBound(events, songTime - 4); e < events.length; e++) {
      const ev = events[e];
      const age = songTime - ev.timeSec;
      if (age < 0) break;
      const [centre, spread, level, decay, held] = SPECTRUM[ev.voice];
      const over = age - ev.durationSec;
      const env = held ? (over <= 0 ? 1 : Math.exp(-over / decay)) : Math.exp(-age / decay);
      if (env < 0.03) continue;
      const amp = level * env * ev.velocity;
      const to = Math.min(FFT_BINS - 1, Math.ceil(centre + spread * 2));
      for (let i = Math.max(0, Math.floor(centre - spread * 2)); i <= to; i++) {
        const d = (i - centre) / spread;
        raw[i] += amp * Math.exp(-d * d) * (0.8 + 0.2 * Math.sin(i * 12.9898 + e * 4.1));
      }
    }
    for (let i = 0; i < FFT_BINS; i++) raw[i] = 1 - Math.exp(-raw[i] * 1.35);
  }

  /** Menu backdrop with no music at all: a slow breathing pulse. */
  modelIdle(seconds: number): void {
    const kick = Math.exp(-((seconds * 1.6) % 1) * 4);
    for (let i = 0; i < FFT_BINS; i++) {
      this.raw[i] = clamp01(
        0.12 + 0.4 * kick * Math.exp(-i / 5)
          + 0.14 * (0.5 + 0.5 * Math.sin(seconds * 1.7 + i * 0.55))
          + 0.08 * (0.5 + 0.5 * Math.sin(seconds * 3.9 - i * 0.9)),
      );
    }
  }

  finish(gate: number, beatPulse: number): AudioReactiveFrame {
    const now = performance.now();
    const dt = Math.min(0.1, Math.max(0.001, (now - this.lastMs) / 1000));
    this.lastMs = now;
    const up = 1 - Math.exp(-dt * 48);
    const down = 1 - Math.exp(-dt * 9);
    const { frame, raw } = this;
    const { bins } = frame;
    let bass = 0;
    let mid = 0;
    let high = 0;
    for (let i = 0; i < FFT_BINS; i++) {
      const target = raw[i] * gate;
      bins[i] += (target - bins[i]) * (target > bins[i] ? up : down);
      if (i < 6) bass += bins[i];
      else if (i < 20) mid += bins[i];
      else high += bins[i];
    }
    frame.bass = clamp01((bass / 6) * 1.15);
    frame.mid = clamp01((mid / 14) * 1.2);
    frame.high = clamp01((high / 12) * 1.35);
    frame.energy = clamp01(frame.bass * 0.45 + frame.mid * 0.33 + frame.high * 0.22);
    frame.beatPulse = clamp01(beatPulse * gate);
    return frame;
  }
}
