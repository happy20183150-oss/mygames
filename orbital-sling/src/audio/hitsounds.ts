import type { FlickDirection, GameFeedbackEvent, JudgmentKind } from '../shared/types';
import type { MasterGraph } from './graph';
import { mtof } from './voices';

const LEVEL: Record<JudgmentKind, number> = { prism: 1, perfect: 0.94, great: 0.78, good: 0.6, miss: 0 };

/** Pan travel of the flick whoosh. */
const SWEEP: Record<FlickDirection, readonly [number, number]> = {
  left: [0.8, -0.9], right: [-0.8, 0.9], up: [-0.35, 0.35], down: [0.35, -0.35],
};

/** Fold a note into the register where small phone speakers are loudest. */
function fold(midi: number, low: number): number {
  let m = Number.isFinite(midi) ? midi : 72;
  while (m < low) m += 12;
  while (m >= low + 12) m -= 12;
  return m;
}

/** Fire-and-forget one-shots, started at the context's current time. */
export class HitsoundPlayer {
  private lastMiss = -1;

  constructor(private readonly m: MasterGraph) {}

  private out(pan: number, wet: number): GainNode {
    const { ctx, hitIn, reverbIn } = this.m;
    const g = ctx.createGain();
    g.gain.value = 0;
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    g.connect(p).connect(hitIn);
    if (wet > 0) {
      const send = ctx.createGain();
      send.gain.value = wet;
      p.connect(send).connect(reverbIn);
    }
    return g;
  }

  private tone(o: {
    type?: OscillatorType; from: number; to?: number; sweep?: number; delay?: number;
    peak: number; attack?: number; tc: number; pan?: number; wet?: number; dest?: AudioNode;
  }): void {
    const { ctx } = this.m;
    const t = ctx.currentTime + (o.delay ?? 0);
    const attack = o.attack ?? 0.0012;
    const g = this.out(o.pan ?? 0, o.wet ?? 0);
    const osc = ctx.createOscillator();
    osc.type = o.type ?? 'sine';
    osc.frequency.setValueAtTime(o.from, t);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t + (o.sweep ?? 0.04));
    osc.connect(g);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(o.peak, t + attack);
    g.gain.setTargetAtTime(0, t + attack, o.tc);
    osc.start(t);
    osc.stop(t + attack + o.tc * 7);
    osc.onended = () => g.disconnect();
  }

  /** Two-operator bell: bright strike that settles into a pure tone. */
  private bell(midi: number, ratio: number, index: number, peak: number, tc: number, pan: number, wet: number, delay = 0): void {
    const { ctx } = this.m;
    const t = ctx.currentTime + delay;
    const f = mtof(midi);
    const g = this.out(pan, wet);
    const car = ctx.createOscillator();
    const mod = ctx.createOscillator();
    const depth = ctx.createGain();
    car.frequency.value = f;
    mod.frequency.value = f * ratio;
    depth.gain.setValueAtTime(f * index, t);
    depth.gain.setTargetAtTime(0, t, tc * 0.35);
    mod.connect(depth).connect(car.frequency);
    car.connect(g);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.001);
    g.gain.setTargetAtTime(0, t + 0.001, tc);
    const end = t + tc * 7;
    for (const n of [car, mod]) {
      n.start(t);
      n.stop(end);
    }
    car.onended = () => g.disconnect();
  }

  private noise(
    buf: AudioBuffer, type: BiquadFilterType, from: number, to: number, q: number,
    peak: number, attack: number, tc: number, pan: readonly [number, number], wet = 0,
  ): void {
    const { ctx, hitIn, reverbIn } = this.m;
    const t = ctx.currentTime;
    const dur = attack + tc * 6;
    const s = ctx.createBufferSource();
    s.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(to, t + attack + tc * 2.5);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.setTargetAtTime(0, t + attack, tc);
    const p = ctx.createStereoPanner();
    p.pan.setValueAtTime(pan[0], t);
    p.pan.linearRampToValueAtTime(pan[1], t + attack + tc * 3);
    s.connect(f).connect(g).connect(p).connect(hitIn);
    if (wet > 0) {
      const send = ctx.createGain();
      send.gain.value = wet;
      p.connect(send).connect(reverbIn);
    }
    s.start(t, Math.random() * 0.8);
    s.stop(t + dur);
    s.onended = () => p.disconnect();
  }

  play(ev: GameFeedbackEvent): void {
    if (ev.kind === 'overdrive_start') return this.overdrive(ev.midiNote);
    if (ev.kind === 'miss' || ev.judgment === 'miss') return this.miss();
    const { noise, metal } = this.m;
    const v = LEVEL[ev.judgment];
    const perfect = ev.judgment === 'prism';
    switch (ev.kind) {
      case 'tether_capture': {
        // string snap: the pitch overshoots and settles, like a plucked elastic line
        const n = fold(ev.midiNote, 69);
        const f = mtof(n);
        this.tone({ type: 'triangle', from: f * 1.22, to: f, sweep: 0.045, peak: 0.42 * v, tc: 0.13, wet: 0.35 });
        this.tone({ type: 'sawtooth', from: f * 0.5, peak: 0.07 * v, tc: 0.028 });
        this.bell(n + 12, 2.01, 1.1, 0.16 * v, 0.11, -0.25, 0.4, 0.012);
        this.noise(noise, 'highpass', 5200, 7800, 0.7, 0.2 * v, 0.001, 0.008, [0, 0]);
        return;
      }
      case 'tether_release': {
        // a strummed open chord thrown outwards along the tangent
        const n = fold(ev.midiNote, 72);
        [0, 7, 12, 19].forEach((semi, i) => {
          this.bell(n + semi, 3, 1.3, (0.27 - i * 0.045) * v, 0.17, -0.55 + i * 0.37, 0.5, i * 0.017);
        });
        this.tone({ type: 'triangle', from: mtof(n - 12), to: mtof(n), sweep: 0.07, peak: 0.24 * v, tc: 0.07 });
        this.noise(noise, 'bandpass', 1500, 8200, 1.4, 0.26 * v, 0.014, 0.05, [-0.4, 0.5], 0.3);
        return;
      }
      case 'pulse': {
        const n = fold(ev.midiNote, 81);
        this.bell(n, 3.5, 1.7, 0.36 * v, 0.06, 0, 0.22);
        this.tone({ from: 2500, to: 1500, sweep: 0.012, peak: 0.3 * v, tc: 0.007 });
        if (perfect) this.bell(n + 12, 2, 0.5, 0.09, 0.1, 0.3, 0.4, 0.006);
        return;
      }
      case 'flick': {
        const pan = SWEEP[ev.flickDir ?? 'up'];
        const n = fold(ev.midiNote, 76);
        const down = ev.flickDir === 'down';
        this.noise(noise, 'bandpass', down ? 6800 : 900, down ? 900 : 7200, 3.4, 0.72 * v, 0.012, 0.045, pan, 0.25);
        this.noise(metal, 'highpass', 6400, 9800, 0.8, 0.12 * v, 0.001, 0.03, pan);
        this.tone({ type: 'triangle', from: mtof(n), to: mtof(n + (down ? -5 : 7)), sweep: 0.05, peak: 0.2 * v, tc: 0.07, pan: pan[1] * 0.5, wet: 0.4 });
        this.bell(n + 12, 2, 0.8, 0.13 * v, 0.1, pan[1] * 0.6, 0.45, 0.02);
        return;
      }
      case 'binary': {
        const n = fold(ev.midiNote, 60);
        this.tone({ from: 170, to: 46, sweep: 0.09, peak: 0.75 * v, tc: 0.12 });
        for (const side of [-0.7, 0.7]) {
          this.bell(n + (side < 0 ? 0 : 7), 1.41, 2.2, 0.25 * v, 0.26, side, 0.55);
          this.bell(n + (side < 0 ? 12 : 19), 2.76, 1.1, 0.13 * v, 0.2, -side, 0.5, 0.008);
        }
        this.noise(metal, 'highpass', 5200, 7200, 0.7, 0.16 * v, 0.001, 0.09, [0, 0], 0.4);
        return;
      }
    }
  }

  private miss(): void {
    const t = this.m.ctx.currentTime;
    if (t - this.lastMiss < 0.09) return;
    this.lastMiss = t;
    this.tone({ type: 'triangle', from: 210, to: 128, sweep: 0.08, peak: 0.16, tc: 0.045 });
    this.noise(this.m.noise, 'bandpass', 1300, 620, 2.2, 0.15, 0.001, 0.024, [-0.1, 0.1]);
  }

  private overdrive(midi: number): void {
    const n = fold(midi, 60);
    [0, 7, 12, 16, 19, 24, 31].forEach((semi, i) => {
      this.tone({
        type: i % 2 ? 'sine' : 'triangle', from: mtof(n + semi), peak: 0.15 - i * 0.011,
        attack: 0.05, tc: 0.32, pan: Math.sin(i * 2.1) * 0.8, wet: 0.7, delay: i * 0.055,
      });
    });
    this.tone({ from: 90, to: 44, sweep: 0.2, peak: 0.5, tc: 0.2 });
    this.noise(this.m.noise, 'bandpass', 500, 8800, 1.3, 0.26, 0.32, 0.14, [-0.6, 0.6], 0.5);
  }

  metronome(): void {
    const { ctx, uiIn } = this.m;
    const t = ctx.currentTime;
    const g = ctx.createGain();
    g.connect(uiIn);
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(1760, t);
    o.frequency.exponentialRampToValueAtTime(1320, t + 0.02);
    o.connect(g);
    g.gain.setValueAtTime(0.5, t);
    g.gain.setTargetAtTime(0, t + 0.004, 0.018);
    o.start(t);
    o.stop(t + 0.16);
    o.onended = () => g.disconnect();
  }
}
