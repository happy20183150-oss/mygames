import type { GameFeedbackEvent, InputChannel } from '../shared/types';
import type { MasterGraph } from './graph';

const CHANNEL_PAN: Record<InputChannel, number> = {
  railL: -0.7, lane0: -0.38, lane1: -0.14, lane2: 0.14, lane3: 0.38, railR: 0.7, slam: 0,
};
/** Pentatonic offsets keep dense streams musical against any track. */
const CHANNEL_SEMI: Record<InputChannel, number> = {
  railL: 7, lane0: 0, lane1: 2, lane2: 4, lane3: 7, railR: 12, slam: 0,
};

/** Fire-and-forget one-shots played at the context's current time (no scheduling delay). */
export class HitsoundPlayer {
  private lastMiss = 0;
  private lastTick = 0;

  constructor(private readonly m: MasterGraph) {}

  private out(pan: number, dest: AudioNode = this.m.hitIn): GainNode {
    const { ctx } = this.m;
    const g = ctx.createGain();
    g.gain.value = 0;
    if (pan === 0) g.connect(dest);
    else {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      g.connect(p).connect(dest);
    }
    return g;
  }

  private tone(
    type: OscillatorType, from: number, to: number, sweep: number,
    peak: number, tc: number, pan: number, dest?: AudioNode,
  ): void {
    const { ctx } = this.m;
    const t = ctx.currentTime;
    const g = this.out(pan, dest);
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    if (to !== from) o.frequency.exponentialRampToValueAtTime(to, t + sweep);
    o.connect(g);
    g.gain.setValueAtTime(peak, t);
    g.gain.setTargetAtTime(0, t + 0.002, tc);
    o.start(t);
    o.stop(t + tc * 7 + 0.01);
    o.onended = () => g.disconnect();
  }

  private burst(
    buf: AudioBuffer, type: BiquadFilterType, freq: number, q: number,
    peak: number, tc: number, pan: number, sweepTo?: number,
  ): void {
    const { ctx } = this.m;
    const t = ctx.currentTime;
    const g = this.out(pan);
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + tc * 4);
    f.Q.value = q;
    const s = ctx.createBufferSource();
    s.buffer = buf;
    s.connect(f).connect(g);
    g.gain.setValueAtTime(peak, t);
    g.gain.setTargetAtTime(0, t + 0.002, tc);
    s.start(t, Math.random());
    s.stop(t + Math.min(0.9, tc * 7 + 0.01));
    s.onended = () => g.disconnect();
  }

  play(ev: GameFeedbackEvent): void {
    const { noise, metal, ctx } = this.m;
    const ch = ev.channel ?? 'lane1';
    const pan = CHANNEL_PAN[ch];
    const pitch = Math.pow(2, CHANNEL_SEMI[ch] / 12);
    switch (ev.type) {
      case 'hit': {
        if (ev.judgment === 'miss') return this.miss(pan);
        // the engine follows a slam hit with a dedicated 'slam' event
        if (ch === 'slam') return;
        const crisp = ev.judgment === 'prism' || ev.judgment === 'perfect' || !ev.judgment;
        if (crisp) {
          const shine = ev.judgment === 'perfect' ? 0.75 : 1;
          this.burst(noise, 'highpass', 5200, 0.8, 0.5, 0.0045, pan);
          this.tone('sine', 2093 * pitch, 2093 * pitch, 0, 0.2 * shine, 0.038, pan);
          this.tone('sine', 4186 * 1.006 * pitch, 4186 * pitch, 0.05, 0.085 * shine, 0.026, pan);
          this.tone('triangle', 520, 170, 0.03, 0.3, 0.013, pan);
        } else {
          this.burst(noise, 'bandpass', 2600, 0.9, 0.42, 0.008, pan);
          this.tone('triangle', 1046 * pitch, 900 * pitch, 0.05, 0.17, 0.028, pan);
        }
        return;
      }
      case 'slam':
        return this.slam();
      case 'holdTick': {
        if (ctx.currentTime - this.lastTick < 0.045) return;
        this.lastTick = ctx.currentTime;
        this.tone('sine', 3136 * pitch, 3520 * pitch, 0.04, 0.05, 0.022, pan);
        return;
      }
      case 'miss':
        return this.miss(pan);
      case 'overdriveStart': {
        this.burst(noise, 'bandpass', 500, 1.4, 0.55, 0.12, 0, 8200);
        for (const [i, f] of [523.25, 783.99, 1046.5, 1567.98].entries()) {
          this.tone('sawtooth', f * 0.5, f, 0.16, 0.07, 0.16, (i - 1.5) * 0.4);
        }
        this.tone('sine', 150, 42, 0.12, 0.8, 0.12, 0);
        return;
      }
      case 'sectionChange':
        this.burst(metal, 'highpass', 6000, 0.6, 0.07, 0.1, 0);
        return;
    }
  }

  private slam(): void {
    const { noise, metal } = this.m;
    this.tone('sine', 210, 38, 0.11, 1.0, 0.1, 0);
    this.tone('triangle', 320, 70, 0.05, 0.4, 0.03, 0);
    this.burst(noise, 'lowpass', 3400, 0.7, 0.5, 0.03, 0, 300);
    this.burst(metal, 'highpass', 6400, 0.8, 0.22, 0.12, 0);
    this.tone('sine', 1567.98, 1567.98, 0, 0.1, 0.13, -0.5);
    this.tone('sine', 2349.3, 2349.3, 0, 0.08, 0.15, 0.5);
  }

  private miss(pan: number): void {
    const t = this.m.ctx.currentTime;
    // chord misses would otherwise stack into a loud thud
    if (t - this.lastMiss < 0.07) return;
    this.lastMiss = t;
    this.tone('square', 118, 62, 0.07, 0.09, 0.03, pan);
    this.burst(this.m.noise, 'lowpass', 620, 1.2, 0.2, 0.022, pan);
  }

  metronome(): void {
    this.tone('sine', 1760, 1760, 0, 0.5, 0.018, 0, this.m.uiIn);
    this.tone('triangle', 880, 880, 0, 0.25, 0.012, 0, this.m.uiIn);
  }
}
