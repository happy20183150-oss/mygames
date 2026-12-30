import type { AudioReactiveFrame, SynthEvent, SynthVoice } from '../shared/types';

export const FFT_BINS = 32;

/** voice → [centre bin, spread, level, decay seconds] for the silent-context visual model */
const VOICE_SPECTRUM: Record<SynthVoice, readonly [number, number, number, number]> = {
  kick: [1, 2.4, 1, 0.16],
  snare: [15, 6, 0.62, 0.13],
  clap: [17, 5, 0.58, 0.12],
  hihatClosed: [28, 3, 0.42, 0.05],
  hihatOpen: [27, 4, 0.48, 0.14],
  crash: [25, 6, 0.6, 0.7],
  bassSub: [2, 2, 0.62, 0.2],
  bassAcid: [6, 4, 0.58, 0.18],
  bassReese: [5, 4, 0.6, 0.25],
  padSupersaw: [12, 7, 0.36, 0.5],
  leadCrystal: [19, 3, 0.52, 0.22],
  leadCyber: [17, 4, 0.52, 0.2],
  leadArtcore: [20, 4, 0.54, 0.18],
  leadHyper: [21, 5, 0.56, 0.18],
  arpPluck: [22, 3, 0.4, 0.1],
  riser: [20, 8, 0.4, 0.5],
};

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);

export function lowerBound(events: readonly SynthEvent[], t: number): number {
  let lo = 0;
  let hi = events.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (events[mid].timeSec < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Turns analyser data, or a modelled spectrum when the context is silent, into a smoothed frame. */
export class ReactiveSampler {
  private readonly raw = new Float32Array(FFT_BINS);
  private readonly bytes = new Uint8Array(128);
  private readonly frame: AudioReactiveFrame = {
    bass: 0, mid: 0, high: 0, energy: 0, fftBins: new Float32Array(FFT_BINS),
  };
  private lastMs = 0;

  /** Returns false when the analyser holds (almost) nothing. */
  readAnalyser(analyser: AnalyserNode): boolean {
    analyser.getByteFrequencyData(this.bytes);
    const usable = 92;
    let sum = 0;
    let prev = 0;
    for (let i = 0; i < FFT_BINS; i++) {
      const end = Math.max(prev + 1, Math.round(Math.pow((i + 1) / FFT_BINS, 1.9) * usable));
      let peak = 0;
      let acc = 0;
      for (let b = prev; b < end; b++) {
        const x = this.bytes[b] / 255;
        acc += x;
        if (x > peak) peak = x;
      }
      const v = 0.5 * peak + (0.5 * acc) / (end - prev);
      const tilt = 0.82 + (i / FFT_BINS) * 0.75;
      this.raw[i] = clamp01(Math.pow(v * tilt, 1.45));
      sum += v;
      prev = end;
    }
    return sum > 0.35;
  }

  modelEvents(events: readonly SynthEvent[], songTime: number): void {
    const raw = this.raw;
    for (let i = 0; i < FFT_BINS; i++) raw[i] = 0.05 + 0.03 * Math.sin(songTime * 2.1 + i * 0.7);
    for (let e = lowerBound(events, songTime - 4); e < events.length; e++) {
      const ev = events[e];
      const age = songTime - ev.timeSec;
      if (age < 0) break;
      const spec = VOICE_SPECTRUM[ev.voice];
      const over = age - Math.max(0, ev.durationSec - spec[3]);
      const held = ev.voice === 'padSupersaw' || ev.voice === 'bassReese' || ev.voice === 'riser';
      const env = held ? (over <= 0 ? 1 : Math.exp(-over / spec[3])) : Math.exp(-age / spec[3]);
      if (env < 0.03) continue;
      const amp = spec[2] * env * ev.velocity;
      const from = Math.max(0, Math.floor(spec[0] - spec[1] * 2));
      const to = Math.min(FFT_BINS - 1, Math.ceil(spec[0] + spec[1] * 2));
      for (let i = from; i <= to; i++) {
        const d = (i - spec[0]) / spec[1];
        const wobble = 0.8 + 0.2 * Math.sin(i * 12.9898 + e * 4.1);
        raw[i] += amp * Math.exp(-d * d) * wobble;
      }
    }
    for (let i = 0; i < FFT_BINS; i++) raw[i] = 1 - Math.exp(-raw[i] * 1.35);
  }

  modelIdle(seconds: number): void {
    const beat = (seconds * 1.9) % 1;
    const kick = Math.exp(-beat * 5);
    for (let i = 0; i < FFT_BINS; i++) {
      const low = Math.exp(-i / 5);
      this.raw[i] = clamp01(
        0.12 + 0.42 * kick * low
          + 0.16 * (0.5 + 0.5 * Math.sin(seconds * 1.7 + i * 0.55))
          + 0.1 * (0.5 + 0.5 * Math.sin(seconds * 3.9 - i * 0.9)),
      );
    }
  }

  finish(gate: number): AudioReactiveFrame {
    const now = performance.now();
    const dt = Math.min(0.1, Math.max(0.001, (now - this.lastMs) / 1000));
    this.lastMs = now;
    const up = 1 - Math.exp(-dt * 48);
    const down = 1 - Math.exp(-dt * 9);
    const bins = this.frame.fftBins;
    let bass = 0;
    let mid = 0;
    let high = 0;
    for (let i = 0; i < FFT_BINS; i++) {
      const target = this.raw[i] * gate;
      bins[i] += (target - bins[i]) * (target > bins[i] ? up : down);
      if (i < 6) bass += bins[i];
      else if (i < 20) mid += bins[i];
      else high += bins[i];
    }
    this.frame.bass = clamp01((bass / 6) * 1.15);
    this.frame.mid = clamp01((mid / 14) * 1.2);
    this.frame.high = clamp01((high / 12) * 1.35);
    this.frame.energy = clamp01(this.frame.bass * 0.45 + this.frame.mid * 0.33 + this.frame.high * 0.22);
    return this.frame;
  }
}
