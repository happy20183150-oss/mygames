import type { SynthProfileId } from '../shared/types';
import type { MixBus } from './graph';
import type { ScoreEvent } from './score';

export const mtof = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);

type BassStyle = 'round' | 'pump' | 'funk' | 'reese' | 'pluck' | 'hyper';
type LeadStyle = 'crystal' | 'glass' | 'talk' | 'air' | 'strings' | 'hyper';
type ArpStyle = 'harp' | 'bell' | 'clav' | 'mallet';

interface ProfileSpec {
  /** kick: resting pitch, sweep ratio, body decay, click level */
  kick: readonly [number, number, number, number];
  /** snare: tone level, noise centre, noise decay, clap layer level */
  snare: readonly [number, number, number, number];
  hat: readonly [number, number];
  bass: BassStyle;
  lead: LeadStyle;
  arp: ArpStyle;
  /** pad: saw amount, glass (sine partials) amount, filter ceiling, attack */
  pad: readonly [number, number, number, number];
}

export const PROFILES: Record<SynthProfileId, ProfileSpec> = {
  celestial_pop: {
    kick: [49, 6.5, 0.07, 0.28], snare: [0.7, 1900, 0.062, 0.55], hat: [0.24, 0.02],
    bass: 'round', lead: 'crystal', arp: 'harp', pad: [0.75, 0.5, 4200, 0.06],
  },
  glass_house: {
    kick: [47, 7.5, 0.082, 0.36], snare: [0.35, 1500, 0.06, 1], hat: [0.3, 0.022],
    bass: 'pump', lead: 'glass', arp: 'bell', pad: [0.45, 0.95, 3600, 0.05],
  },
  starlight_funk: {
    kick: [53, 6, 0.058, 0.42], snare: [0.9, 2300, 0.055, 0.4], hat: [0.3, 0.017],
    bass: 'funk', lead: 'talk', arp: 'clav', pad: [0.85, 0.3, 4800, 0.02],
  },
  liquid_dnb: {
    kick: [52, 7, 0.05, 0.48], snare: [1, 2500, 0.07, 0.25], hat: [0.26, 0.015],
    bass: 'reese', lead: 'air', arp: 'mallet', pad: [0.8, 0.6, 3300, 0.12],
  },
  artcore_waltz: {
    kick: [48, 8, 0.055, 0.44], snare: [0.8, 2700, 0.052, 0.3], hat: [0.24, 0.014],
    bass: 'pluck', lead: 'strings', arp: 'harp', pad: [0.9, 0.45, 5200, 0.05],
  },
  hyper_halo: {
    kick: [51, 9, 0.062, 0.58], snare: [0.7, 2400, 0.05, 0.8], hat: [0.3, 0.013],
    bass: 'hyper', lead: 'hyper', arp: 'bell', pad: [1.05, 0.25, 6800, 0.02],
  },
};

/** attack → exponential decay to sustain → exponential release. Returns when the voice is silent. */
function envelope(
  p: AudioParam, t: number, peak: number, attack: number,
  decayTc: number, sustain: number, dur: number, releaseTc: number,
): number {
  p.setValueAtTime(0, t);
  p.linearRampToValueAtTime(peak, t + attack);
  p.setTargetAtTime(peak * sustain, t + attack, decayTc);
  const rel = Math.max(t + attack + 0.005, t + dur);
  p.setTargetAtTime(0, rel, releaseTc);
  return rel + releaseTc * 6;
}

export interface VoiceContext {
  ctx: AudioContext;
  bus: MixBus;
  profile: SynthProfileId;
}

/** A short-lived group of sources sharing one output gain, tracked by the bus for cleanup. */
class Patch {
  readonly sources: AudioScheduledSourceNode[] = [];
  readonly out: GainNode;

  constructor(private readonly v: VoiceContext, dest: AudioNode, pan = 0) {
    this.out = v.ctx.createGain();
    this.out.gain.value = 0;
    if (Math.abs(pan) > 0.01) this.out.connect(this.pan(pan, dest));
    else this.out.connect(dest);
  }

  pan(value: number, dest: AudioNode): StereoPannerNode {
    const p = this.v.ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, value));
    p.connect(dest);
    return p;
  }

  gain(level: number, dest: AudioNode | AudioParam): GainNode {
    const g = this.v.ctx.createGain();
    g.gain.value = level;
    if (dest instanceof AudioParam) g.connect(dest);
    else g.connect(dest);
    return g;
  }

  osc(type: OscillatorType, freq: number, detune: number, dest: AudioNode, level = 1): OscillatorNode {
    const o = this.v.ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    o.detune.value = detune;
    o.connect(level === 1 ? dest : this.gain(level, dest));
    this.sources.push(o);
    return o;
  }

  filter(type: BiquadFilterType, freq: number, q: number, dest: AudioNode): BiquadFilterNode {
    const f = this.v.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    f.connect(dest);
    return f;
  }

  drive(curve: Float32Array<ArrayBuffer>, dest: AudioNode): WaveShaperNode {
    const w = this.v.ctx.createWaveShaper();
    w.curve = curve;
    w.connect(dest);
    return w;
  }

  buffer(buf: AudioBuffer, dest: AudioNode, rate = 1): void {
    const s = this.v.ctx.createBufferSource();
    s.buffer = buf;
    s.loop = true;
    s.playbackRate.value = rate;
    s.connect(dest);
    this.sources.push(s);
  }

  /** FM pair: `index` is the modulation depth in multiples of the carrier frequency. */
  fm(freq: number, ratio: number, index: number, floor: number, tc: number, t: number, dest: AudioNode): void {
    const carrier = this.osc('sine', freq, 0, dest);
    const depth = this.v.ctx.createGain();
    depth.gain.setValueAtTime(freq * index, t);
    depth.gain.setTargetAtTime(freq * floor, t, tc);
    depth.connect(carrier.frequency);
    this.osc('sine', freq * ratio, 0, depth);
  }

  vibrato(depthCents: number, hz: number, t: number, delay: number): void {
    const g = this.v.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.setTargetAtTime(depthCents, t + delay, 0.08);
    const lfo = this.v.ctx.createOscillator();
    lfo.frequency.value = hz;
    lfo.connect(g);
    for (const s of this.sources) if (s instanceof OscillatorNode) g.connect(s.detune);
    this.sources.push(lfo);
  }

  run(t: number, end: number): void {
    for (const s of this.sources) {
      // a random phase for looped noise keeps repeated hits from machine-gunning
      if (s instanceof AudioBufferSourceNode) s.start(t, Math.random());
      else s.start(t);
      s.stop(end);
    }
    this.v.bus.track(this.sources, this.out, end);
  }
}

function playKick(v: VoiceContext, t: number, vel: number): void {
  const { bus } = v;
  const [base, ratio, decay, click] = PROFILES[v.profile].kick;
  const p = new Patch(v, bus.kick);
  const body = p.osc('sine', base, 0, p.out);
  body.frequency.setValueAtTime(base * ratio, t);
  body.frequency.exponentialRampToValueAtTime(base * 2, t + 0.02);
  body.frequency.exponentialRampToValueAtTime(base, t + 0.09);
  p.out.gain.setValueAtTime(1.12 * vel, t);
  p.out.gain.setTargetAtTime(0, t + 0.07, decay);
  p.run(t, t + 0.07 + decay * 7);
  const c = new Patch(v, bus.kick);
  c.buffer(bus.master.noise, c.filter('highpass', 2700, 0.7, c.out));
  c.out.gain.setValueAtTime(click * vel, t);
  c.out.gain.setTargetAtTime(0, t + 0.001, 0.0035);
  c.run(t, t + 0.04);
  bus.duck(t, Math.min(1, vel));
}

function playSnare(v: VoiceContext, t: number, vel: number): void {
  const { bus } = v;
  const [tone, centre, decay, clap] = PROFILES[v.profile].snare;
  const p = new Patch(v, bus.drums);
  const bodyGain = p.gain(0.85 * tone, p.out);
  const body = p.osc('triangle', 184, 0, bodyGain);
  body.frequency.setValueAtTime(335, t);
  body.frequency.exponentialRampToValueAtTime(184, t + 0.035);
  bodyGain.gain.setValueAtTime(0.85 * tone, t);
  bodyGain.gain.setTargetAtTime(0, t + 0.02, 0.042);
  p.buffer(bus.master.noise, p.filter('highpass', centre * 0.62, 0.6, p.out));
  p.out.gain.setValueAtTime(0.62 * vel, t);
  p.out.gain.setTargetAtTime(0, t + 0.018, decay);
  p.run(t, t + decay * 8);

  if (clap > 0.05) {
    const c = new Patch(v, bus.drums);
    c.buffer(bus.master.noise, c.filter('bandpass', centre * 0.85, 1.2, c.filter('highpass', 800, 0.7, c.out)));
    const g = c.out.gain;
    const peak = 0.95 * clap * vel;
    for (let i = 0; i < 3; i++) {
      g.setValueAtTime(peak * (0.6 + i * 0.18), t + i * 0.0105);
      g.setTargetAtTime(0, t + i * 0.0105 + 0.001, 0.0045);
    }
    g.setValueAtTime(peak, t + 0.032);
    g.setTargetAtTime(0, t + 0.034, 0.058);
    c.run(t, t + 0.42);
  }
}

function playHat(v: VoiceContext, t: number, vel: number, pan: number, open: boolean): void {
  const { bus } = v;
  const [level, decay] = PROFILES[v.profile].hat;
  const p = new Patch(v, bus.drums, pan);
  p.buffer(bus.master.metal, p.filter('highpass', open ? 7400 : 8800, 0.8, p.out), 1.4);
  p.out.gain.setValueAtTime(level * (open ? 0.85 : 1) * vel, t);
  p.out.gain.setTargetAtTime(0, t + (open ? 0.035 : 0.003), open ? 0.07 : decay);
  p.run(t, t + (open ? 0.46 : 0.13));
}

function playBass(v: VoiceContext, t: number, midi: number, vel: number, dur: number, power: number): void {
  const { bus } = v;
  const m = bus.master;
  const f = mtof(midi);
  const p = new Patch(v, bus.bass);
  const rel = Math.min(0.035, 0.008 + dur * 0.2);
  switch (PROFILES[v.profile].bass) {
    case 'round':
      p.osc('sine', f, 0, p.out);
      p.osc('triangle', f, 4, p.filter('lowpass', 520 + 500 * power, 0.8, p.out), 0.42);
      p.osc('sawtooth', f * 2, -4, p.filter('lowpass', 760, 1.4, p.out), 0.1);
      p.run(t, envelope(p.out.gain, t, 0.6 * vel, 0.006, 0.22, 0.78, dur, rel));
      return;
    case 'pump': {
      const lp = p.filter('lowpass', 300, 5, p.out);
      lp.frequency.setValueAtTime(900 + 1100 * power, t);
      lp.frequency.setTargetAtTime(280 + f, t, 0.07);
      p.osc('square', f, -5, lp, 0.3);
      p.osc('sawtooth', f, 5, lp, 0.3);
      p.osc('sine', f, 0, p.out, 0.8);
      p.run(t, envelope(p.out.gain, t, 0.5 * vel, 0.004, 0.12, 0.6, dur, rel));
      return;
    }
    case 'funk': {
      // envelope-followed square with a little snap: slap without samples
      const lp = p.filter('lowpass', 400, 9, p.drive(m.softDrive, p.out));
      lp.frequency.setValueAtTime(380, t);
      lp.frequency.linearRampToValueAtTime(1500 + 2200 * vel, t + 0.018);
      lp.frequency.setTargetAtTime(300 + f, t + 0.018, 0.06);
      p.osc('sawtooth', f, 0, lp, 0.42);
      p.osc('square', f, -7, lp, 0.28);
      p.osc('sine', f, 0, p.out, 0.5);
      p.run(t, envelope(p.out.gain, t, 0.42 * vel, 0.003, 0.1, 0.55, dur * 0.86, 0.016));
      return;
    }
    case 'reese': {
      const lp = p.filter('lowpass', 420 + 420 * power, 2.6, p.out);
      for (const [det, pn] of [[-15, -0.5], [14, 0.5]] as const) p.osc('sawtooth', f, det, p.pan(pn, lp), 0.44);
      p.osc('sine', 1.9, 0, p.gain(260, lp.frequency));
      p.osc('sine', f, 0, p.out, 0.75);
      p.run(t, envelope(p.out.gain, t, 0.48 * vel, Math.min(0.012, dur * 0.12), 0.3, 0.85, dur, rel));
      return;
    }
    case 'pluck': {
      const lp = p.filter('lowpass', 700, 2, p.out);
      lp.frequency.setValueAtTime(2600, t);
      lp.frequency.setTargetAtTime(340 + f, t, 0.05);
      p.osc('sawtooth', f, 0, lp, 0.4);
      p.osc('triangle', f, 5, lp, 0.5);
      p.osc('sine', f, 0, p.out, 0.6);
      p.run(t, envelope(p.out.gain, t, 0.52 * vel, 0.003, 0.12, 0.46, dur, 0.03));
      return;
    }
    case 'hyper': {
      const lp = p.filter('lowpass', 900 + 1500 * power, 3, p.drive(m.hardDrive, p.gain(0.42, p.out)));
      lp.frequency.setTargetAtTime(520 + f, t + 0.01, 0.07);
      p.osc('sawtooth', f, -9, lp, 0.4);
      p.osc('sawtooth', f, 9, lp, 0.4);
      p.osc('sine', f, 0, p.out, 0.72);
      p.run(t, envelope(p.out.gain, t, 0.45 * vel, 0.003, 0.14, 0.7, dur, 0.018));
      return;
    }
  }
}

const PAD_DETUNE = [-14, 0, 14] as const;
const PAD_PAN = [-0.8, 0, 0.8] as const;

function playPad(v: VoiceContext, t: number, notes: number[], vel: number, dur: number, power: number): void {
  const [saw, glass, ceiling, attack] = PROFILES[v.profile].pad;
  const poly = 1 / Math.sqrt(notes.length);
  const p = new Patch(v, v.bus.pad);
  const hp = p.filter('highpass', 165, 0.5, p.out);
  const lp = p.filter('lowpass', 800, 0.8, hp);
  const open = 700 + ceiling * (0.25 + 0.75 * power);
  lp.frequency.setValueAtTime(open * 0.4, t);
  lp.frequency.setTargetAtTime(open, t, Math.max(0.05, dur * 0.28));
  const sawBus = p.gain(saw, lp);
  PAD_DETUNE.forEach((det, i) => {
    const side = p.pan(PAD_PAN[i], sawBus);
    for (const n of notes) p.osc('sawtooth', mtof(n), det, side);
  });
  const glassBus = p.gain(glass, hp);
  notes.forEach((n, i) => {
    p.osc('sine', mtof(n) * 2, i % 2 ? 5 : -5, glassBus, 0.75);
    p.osc('triangle', mtof(n), i % 2 ? -4 : 4, glassBus, 0.8);
  });
  p.run(t, envelope(p.out.gain, t, 0.13 * vel * poly, Math.min(attack, dur * 0.3), 0.45, 0.84, dur, 0.09));
}

function playLead(v: VoiceContext, t: number, midi: number, vel: number, dur: number, pan: number): void {
  const { bus } = v;
  const m = bus.master;
  const f = mtof(midi);
  const p = new Patch(v, bus.lead, pan);
  switch (PROFILES[v.profile].lead) {
    case 'crystal':
      p.fm(f, 3.01, 1.9 * vel, 0.15, 0.09, t, p.out);
      p.osc('triangle', f, 5, p.out, 0.4);
      p.osc('triangle', f * 2, -5, p.out, 0.2);
      p.osc('sine', f * 4, 0, p.out, 0.08);
      p.vibrato(9, 5.2, t, 0.18);
      p.run(t, envelope(p.out.gain, t, 0.31 * vel, 0.003, 0.2, 0.42, dur, 0.12));
      return;
    case 'glass':
      p.fm(f, 2, 2.4 * vel, 0.3, 0.07, t, p.out);
      p.fm(f * 2, 3.5, 0.9, 0.05, 0.05, t, p.gain(0.3, p.out));
      p.osc('square', f, 4, p.filter('lowpass', Math.min(5200, f * 4), 1, p.out), 0.12);
      p.run(t, envelope(p.out.gain, t, 0.33 * vel, 0.002, 0.14, 0.32, dur, 0.1));
      return;
    case 'talk': {
      // two moving formants give the "star-vox" funk lead its vowel
      const mix = p.drive(m.softDrive, p.out);
      const a = p.filter('bandpass', 520, 4.5, p.gain(1.5, mix));
      const b = p.filter('bandpass', 1500, 5, p.gain(1.2, mix));
      a.frequency.setValueAtTime(420, t);
      a.frequency.linearRampToValueAtTime(820, t + 0.07);
      b.frequency.setValueAtTime(980, t);
      b.frequency.linearRampToValueAtTime(2350, t + 0.09);
      b.frequency.setTargetAtTime(1500, t + 0.1, 0.12);
      for (const node of [a, b]) {
        p.osc('sawtooth', f, -6, node, 0.5);
        p.osc('square', f, 6, node, 0.4);
      }
      p.osc('triangle', f, 0, mix, 0.34);
      p.vibrato(12, 6, t, 0.14);
      p.run(t, envelope(p.out.gain, t, 0.3 * vel, 0.005, 0.16, 0.66, dur, 0.04));
      return;
    }
    case 'air': {
      const lp = p.filter('lowpass', Math.min(6000, 1200 + f * 3), 0.9, p.out);
      p.osc('triangle', f, -7, lp, 0.7);
      p.osc('triangle', f, 7, lp, 0.7);
      p.osc('sine', f * 2, 0, lp, 0.25);
      p.buffer(m.noise, p.filter('bandpass', f * 2, 9, p.gain(0.5, p.out)));
      p.vibrato(14, 4.8, t, 0.12);
      p.run(t, envelope(p.out.gain, t, 0.27 * vel, 0.014, 0.25, 0.72, dur, 0.11));
      return;
    }
    case 'strings': {
      const hp = p.filter('highpass', 300, 0.6, p.out);
      const lp = p.filter('lowpass', 7200, 1.2, hp);
      lp.frequency.setValueAtTime(9200, t);
      lp.frequency.setTargetAtTime(3800, t, 0.16);
      for (const det of [-11, 0, 11]) p.osc('sawtooth', f, det, lp, 0.3);
      p.osc('sine', f * 2, 0, hp, 0.22);
      p.vibrato(11, 6.1, t, 0.12);
      p.run(t, envelope(p.out.gain, t, 0.26 * vel, 0.004, 0.15, 0.58, dur, 0.055));
      return;
    }
    case 'hyper': {
      const hp = p.filter('highpass', 280, 0.6, p.gain(0.62, p.out));
      const lp = p.filter('lowpass', 9000, 1.8, p.drive(m.softDrive, hp));
      lp.frequency.setValueAtTime(10500, t);
      lp.frequency.setTargetAtTime(4600, t, 0.11);
      for (const det of [-20, -7, 8, 19]) p.osc('sawtooth', f, det, lp, 0.22);
      p.osc('square', f * 2, 3, lp, 0.09);
      p.run(t, envelope(p.out.gain, t, 0.3 * vel, 0.003, 0.12, 0.6, dur, 0.038));
      return;
    }
  }
}

function playArp(v: VoiceContext, t: number, midi: number, vel: number, dur: number, pan: number): void {
  const f = mtof(midi);
  const p = new Patch(v, v.bus.lead, pan);
  switch (PROFILES[v.profile].arp) {
    case 'harp': {
      const lp = p.filter('lowpass', 2000, 1.2, p.out);
      lp.frequency.setValueAtTime(Math.min(9000, f * 9), t);
      lp.frequency.setTargetAtTime(f * 1.8, t, 0.07);
      p.osc('sawtooth', f, 0, lp, 0.32);
      p.osc('triangle', f, 4, lp, 0.75);
      p.osc('sine', f * 2, 0, lp, 0.3);
      p.run(t, envelope(p.out.gain, t, 0.21 * vel, 0.002, 0.085, 0.12, dur, 0.09));
      return;
    }
    case 'bell':
      p.fm(f, 3.53, 1.2 * vel, 0.02, 0.05, t, p.out);
      p.osc('sine', f * 2, 0, p.out, 0.22);
      p.run(t, envelope(p.out.gain, t, 0.17 * vel, 0.0015, 0.08, 0.1, dur, 0.1));
      return;
    case 'clav': {
      const bp = p.filter('bandpass', Math.min(4200, f * 3.2), 1.6, p.out);
      p.osc('square', f, 0, bp, 0.7);
      p.osc('sawtooth', f * 2, 6, bp, 0.35);
      p.run(t, envelope(p.out.gain, t, 0.24 * vel, 0.0015, 0.04, 0.12, dur * 0.5, 0.02));
      return;
    }
    case 'mallet':
      p.fm(f, 4, 0.75 * vel, 0, 0.022, t, p.out);
      p.osc('sine', f, 6, p.out, 0.4);
      p.run(t, envelope(p.out.gain, t, 0.2 * vel, 0.002, 0.09, 0.1, dur, 0.08));
      return;
  }
}

function playRiser(v: VoiceContext, t: number, midi: number, vel: number, dur: number): void {
  const d = Math.max(0.2, dur);
  const p = new Patch(v, v.bus.fx);
  const bp = p.filter('bandpass', 400, 1.5, p.out);
  bp.frequency.setValueAtTime(320, t);
  bp.frequency.exponentialRampToValueAtTime(8800, t + d);
  p.buffer(v.bus.master.noise, bp);
  const tone = p.gain(0.1, p.filter('highpass', 300, 0.5, p.out));
  const f = mtof(midi);
  for (const det of [-14, 14]) {
    const o = p.osc('sawtooth', f, det, tone);
    o.frequency.setValueAtTime(f, t);
    o.frequency.exponentialRampToValueAtTime(f * 2, t + d);
  }
  p.out.gain.setValueAtTime(0.0001, t);
  p.out.gain.exponentialRampToValueAtTime(0.3 * vel + 0.0002, t + d * 0.97);
  p.out.gain.linearRampToValueAtTime(0, t + d);
  p.run(t, t + d + 0.02);
}

function playDrop(v: VoiceContext, t: number, midi: number, vel: number): void {
  const { bus } = v;
  const m = bus.master;
  const boom = new Patch(v, bus.fx);
  const root = mtof(24 + (midi % 12));
  const o = boom.osc('sine', root, 0, boom.drive(m.softDrive, boom.out));
  o.frequency.setValueAtTime(root * 4, t);
  o.frequency.exponentialRampToValueAtTime(root, t + 0.16);
  boom.out.gain.setValueAtTime(0.6 * vel, t);
  boom.out.gain.setTargetAtTime(0, t + 0.12, 0.32);
  boom.run(t, t + 2.3);
  const air = new Patch(v, bus.fx);
  const hp = air.filter('highpass', 3800, 0.5, air.out);
  air.buffer(m.metal, hp, 0.92);
  air.buffer(m.noise, hp);
  air.out.gain.setValueAtTime(0.27 * vel, t);
  air.out.gain.setTargetAtTime(0, t + 0.03, 0.44);
  air.run(t, t + 2.6);
}

/** Schedule one score event at absolute context time `t`; `dur` is already scaled by playback rate. */
export function playVoice(v: VoiceContext, ev: ScoreEvent, t: number, dur: number): void {
  const vel = Math.max(0, Math.min(1.2, ev.velocity));
  if (vel <= 0.001) return;
  const note = ev.notes[0] ?? 60;
  switch (ev.voice) {
    case 'kick': return playKick(v, t, vel);
    case 'snare': return playSnare(v, t, vel);
    case 'hat': return playHat(v, t, vel, ev.pan, false);
    case 'openHat': return playHat(v, t, vel, ev.pan, true);
    case 'bass': return playBass(v, t, note, vel, dur, ev.intensity);
    case 'pad': return playPad(v, t, ev.notes, vel, dur, ev.intensity);
    case 'lead': return playLead(v, t, note, vel, dur, ev.pan);
    case 'arp': return playArp(v, t, note, vel, dur, ev.pan);
    case 'riser': return playRiser(v, t, note, vel, dur);
    case 'drop': return playDrop(v, t, note, vel);
  }
}
