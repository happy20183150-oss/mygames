import type { MasterGraph } from './graph';
import { mtof } from './voices';

const PARTIALS = [0, 7, 12, 19, 24] as const;

/**
 * Orbit Resonance: a chord of quiet strings behind a band-pass that opens as the orbit completes.
 * Built on first use, then left running at zero gain so grabbing a tether never has start-up cost.
 */
export class OrbitResonance {
  private readonly gate: GainNode;
  private readonly band: BiquadFilterNode;
  private readonly air: GainNode;
  private readonly tremolo: OscillatorNode;
  private readonly oscs: OscillatorNode[] = [];
  private readonly nodes: AudioNode[] = [];
  private open = false;
  private lastSet = -1;
  private root = -1;

  constructor(private readonly m: MasterGraph) {
    const { ctx } = m;
    const keep = <T extends AudioNode>(n: T): T => {
      this.nodes.push(n);
      return n;
    };
    this.gate = keep(ctx.createGain());
    this.gate.gain.value = 0;
    this.gate.connect(m.hitIn);
    const send = keep(ctx.createGain());
    send.gain.value = 0.8;
    this.gate.connect(send).connect(m.reverbIn);

    this.band = keep(ctx.createBiquadFilter());
    this.band.type = 'bandpass';
    this.band.frequency.value = 500;
    this.band.Q.value = 2.4;
    const shimmer = keep(ctx.createGain());
    shimmer.gain.value = 0.75;
    this.band.connect(shimmer).connect(this.gate);
    this.air = keep(ctx.createGain());
    this.air.gain.value = 0;
    this.air.connect(shimmer);

    this.tremolo = keep(ctx.createOscillator());
    this.tremolo.frequency.value = 5;
    const depth = keep(ctx.createGain());
    depth.gain.value = 0.25;
    this.tremolo.connect(depth).connect(shimmer.gain);
    this.tremolo.start();

    PARTIALS.forEach((_, i) => {
      const o = keep(ctx.createOscillator());
      o.type = i < 3 ? 'sawtooth' : 'sine';
      o.detune.value = (i % 2 ? 1 : -1) * (4 + i * 1.5);
      const pan = keep(ctx.createStereoPanner());
      pan.pan.value = (i % 2 ? 1 : -1) * 0.2 * i;
      const g = keep(ctx.createGain());
      g.gain.value = i < 3 ? 0.3 : 0.34;
      o.connect(g).connect(pan).connect(i < 3 ? this.band : this.air);
      o.start();
      this.oscs.push(o);
    });
    this.tune(62);
  }

  tune(midi: number): void {
    let root = Number.isFinite(midi) ? midi : 62;
    while (root > 66) root -= 12;
    while (root < 55) root += 12;
    if (root === this.root) return;
    this.root = root;
    const t = this.m.ctx.currentTime;
    this.oscs.forEach((o, i) => o.frequency.setTargetAtTime(mtof(root + PARTIALS[i]), t, 0.012));
  }

  set(active: boolean, progress: number, overdrive: boolean): void {
    const t = this.m.ctx.currentTime;
    if (!active) {
      if (!this.open) return;
      this.open = false;
      this.gate.gain.cancelScheduledValues(t);
      this.gate.gain.setTargetAtTime(0, t, 0.05);
      return;
    }
    // called every frame; automation at ~40 Hz is already smooth through the time constants below
    if (this.open && t - this.lastSet < 0.025) return;
    this.open = true;
    this.lastSet = t;
    const p = Math.max(0, Math.min(1, progress));
    this.gate.gain.setTargetAtTime((0.1 + 0.13 * p) * (overdrive ? 1.3 : 1), t, 0.035);
    this.band.frequency.setTargetAtTime(420 * Math.pow(overdrive ? 13 : 9, p), t, 0.04);
    this.air.gain.setTargetAtTime(p * p * (overdrive ? 0.75 : 0.45), t, 0.05);
    this.tremolo.frequency.setTargetAtTime(4 + 9 * p, t, 0.05);
  }

  dispose(): void {
    for (const o of [...this.oscs, this.tremolo]) {
      try {
        o.stop();
      } catch {
        /* already stopped */
      }
    }
    for (const n of this.nodes) n.disconnect();
  }
}
