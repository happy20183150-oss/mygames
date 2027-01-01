/** Shared Web Audio building blocks: noise/metal/impulse buffers, master chain and per-run mix buses. */

export type Curve = Float32Array<ArrayBuffer>;

export function makeNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
  const len = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
}

/** Inharmonic square cluster + noise: the metallic body used by hats, crashes and glass cracks. */
export function makeMetalBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
  const sr = ctx.sampleRate;
  const len = Math.max(1, Math.floor(sr * seconds));
  const buffer = ctx.createBuffer(1, len, sr);
  const data = buffer.getChannelData(0);
  const freqs = [2050, 3073, 3702, 4155, 5406, 8010];
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    let v = 0;
    for (let f = 0; f < freqs.length; f++) v += (t * freqs[f]) % 1 < 0.5 ? 1 : -1;
    data[i] = (v / freqs.length) * 0.62 + (Math.random() * 2 - 1) * 0.38;
  }
  return buffer;
}

/** Decorrelated stereo impulse response: early reflections + progressively darkening diffuse tail. */
export function makeReverbImpulse(ctx: AudioContext, seconds: number, decay: number): AudioBuffer {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * seconds);
  const buffer = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let lp = 0;
    const attack = sr * 0.012;
    for (let i = 0; i < len; i++) {
      const x = i / len;
      const cut = 0.75 - 0.62 * Math.sqrt(x);
      lp += ((Math.random() * 2 - 1) - lp) * cut;
      data[i] = lp * Math.pow(1 - x, decay) * Math.min(1, i / attack);
    }
    for (let r = 0; r < 9; r++) {
      const at = Math.floor(sr * (0.007 + r * 0.0085 + Math.random() * 0.006));
      if (at < len) data[at] += (r % 2 === ch ? 0.8 : -0.55) * Math.pow(0.78, r);
    }
  }
  return buffer;
}

export function makeDriveCurve(amount: number): Curve {
  const n = 1024;
  const curve = new Float32Array(n);
  const norm = Math.tanh(amount);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * amount) / norm;
  }
  return curve;
}

/** Transparent below 0.75, then bends smoothly towards 0.95, so no sum of voices can exceed it. Input is pre-scaled by 1/4 to cover ±4. */
function makeCeilingCurve(): Curve {
  const n = 4097;
  const curve = new Float32Array(n);
  const knee = 0.75;
  const room = 0.95 - knee;
  for (let i = 0; i < n; i++) {
    const x = ((i / (n - 1)) * 2 - 1) * 4;
    const a = Math.abs(x);
    curve[i] = Math.sign(x) * (a <= knee ? a : knee + room * Math.tanh((a - knee) / room));
  }
  return curve;
}

/** music → glue compressor → analyser → volume ┐
 *                          hitsounds → volume ─┴→ limiter → soft ceiling → speakers */
export class MasterGraph {
  readonly musicIn: GainNode;
  readonly reverbIn: GainNode;
  readonly delayIn: GainNode;
  readonly hitIn: GainNode;
  readonly uiIn: GainNode;
  readonly analyser: AnalyserNode;
  readonly noise: AudioBuffer;
  readonly metal: AudioBuffer;
  readonly softDrive: Curve;
  readonly hardDrive: Curve;
  private readonly musicVol: GainNode;
  private readonly hitVol: GainNode;
  private readonly delayL: DelayNode;
  private readonly delayR: DelayNode;
  private readonly nodes: AudioNode[] = [];

  constructor(readonly ctx: AudioContext, music: number, hitsound: number) {
    const keep = <T extends AudioNode>(n: T): T => {
      this.nodes.push(n);
      return n;
    };
    this.noise = makeNoiseBuffer(ctx, 2);
    this.metal = makeMetalBuffer(ctx, 2);
    this.softDrive = makeDriveCurve(1.8);
    this.hardDrive = makeDriveCurve(4.5);

    this.musicIn = keep(ctx.createGain());
    this.musicIn.gain.value = 0.42;
    const glue = keep(ctx.createDynamicsCompressor());
    glue.threshold.value = -15;
    glue.knee.value = 8;
    glue.ratio.value = 3.2;
    glue.attack.value = 0.008;
    glue.release.value = 0.14;
    this.analyser = keep(ctx.createAnalyser());
    this.analyser.fftSize = 256;
    this.analyser.smoothingTimeConstant = 0.72;
    this.analyser.minDecibels = -78;
    this.analyser.maxDecibels = -14;
    this.musicVol = keep(ctx.createGain());
    this.musicVol.gain.value = music;
    const limiter = keep(ctx.createDynamicsCompressor());
    limiter.threshold.value = -2.5;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.001;
    limiter.release.value = 0.07;

    this.musicIn.connect(glue).connect(this.analyser).connect(this.musicVol).connect(limiter);
    // the compressor-based limiter lets sub-millisecond transients through; this catches them
    const pre = keep(ctx.createGain());
    pre.gain.value = 0.25;
    const ceiling = keep(ctx.createWaveShaper());
    ceiling.curve = makeCeilingCurve();
    limiter.connect(pre).connect(ceiling).connect(ctx.destination);

    // Convolver reverb (high-passed so sub energy stays dry and tight)
    this.reverbIn = keep(ctx.createGain());
    const revHp = keep(ctx.createBiquadFilter());
    revHp.type = 'highpass';
    revHp.frequency.value = 260;
    const convolver = keep(ctx.createConvolver());
    convolver.buffer = makeReverbImpulse(ctx, 2.8, 2.5);
    const revOut = keep(ctx.createGain());
    revOut.gain.value = 0.85;
    this.reverbIn.connect(revHp).connect(convolver).connect(revOut).connect(this.musicIn);

    // Ping-pong stereo delay
    this.delayIn = keep(ctx.createGain());
    this.delayL = keep(ctx.createDelay(1.5));
    this.delayR = keep(ctx.createDelay(1.5));
    this.delayL.delayTime.value = 0.3;
    this.delayR.delayTime.value = 0.3;
    const fbL = keep(ctx.createGain());
    const fbR = keep(ctx.createGain());
    fbL.gain.value = 0.46;
    fbR.gain.value = 0.46;
    const dlyLp = keep(ctx.createBiquadFilter());
    dlyLp.type = 'lowpass';
    dlyLp.frequency.value = 4200;
    const dlyHp = keep(ctx.createBiquadFilter());
    dlyHp.type = 'highpass';
    dlyHp.frequency.value = 380;
    const panL = keep(ctx.createStereoPanner());
    const panR = keep(ctx.createStereoPanner());
    panL.pan.value = -0.85;
    panR.pan.value = 0.85;
    this.delayIn.connect(dlyHp).connect(dlyLp).connect(this.delayL);
    this.delayL.connect(fbL).connect(this.delayR);
    this.delayR.connect(fbR).connect(this.delayL);
    this.delayL.connect(panL).connect(this.musicIn);
    this.delayR.connect(panR).connect(this.musicIn);

    // Hitsounds skip the glue compressor: minimal latency, never pumped by the music
    this.hitVol = keep(ctx.createGain());
    this.hitVol.gain.value = hitsound;
    this.hitIn = keep(ctx.createGain());
    this.hitIn.gain.value = 0.8;
    this.hitIn.connect(this.hitVol).connect(limiter);
    this.uiIn = keep(ctx.createGain());
    this.uiIn.connect(limiter);
  }

  setVolumes(music: number, hitsound: number): void {
    const t = this.ctx.currentTime;
    this.musicVol.gain.setTargetAtTime(music, t, 0.02);
    this.hitVol.gain.setTargetAtTime(hitsound, t, 0.02);
  }

  setTempo(bpm: number): void {
    // dotted-eighth echoes, folded down for very fast tempi
    let time = (60 / Math.max(40, bpm)) * 0.75;
    while (time > 0.42) time /= 2;
    const t = this.ctx.currentTime;
    this.delayL.delayTime.setTargetAtTime(time, t, 0.05);
    this.delayR.delayTime.setTargetAtTime(time, t, 0.05);
  }

  dispose(): void {
    for (const n of this.nodes) n.disconnect();
  }
}

interface VoiceHandle {
  sources: AudioScheduledSourceNode[];
  out: AudioNode;
  end: number;
}

/** One playback run (track or preview). Owning its own gates lets runs crossfade without leaking notes. */
export class MixBus {
  readonly kick: GainNode;
  readonly drums: GainNode;
  readonly bass: GainNode;
  readonly pad: GainNode;
  readonly lead: GainNode;
  readonly fx: GainNode;
  private readonly duckBass: GainNode;
  private readonly duckPad: GainNode;
  private readonly duckLead: GainNode;
  private readonly gates: GainNode[];
  private readonly nodes: AudioNode[] = [];
  private voices: VoiceHandle[] = [];

  constructor(readonly master: MasterGraph) {
    const { ctx } = master;
    const gain = (v: number): GainNode => {
      const n = ctx.createGain();
      n.gain.value = v;
      this.nodes.push(n);
      return n;
    };
    const dry = gain(0);
    const rev = gain(0);
    const dly = gain(0);
    dry.connect(master.musicIn);
    rev.connect(master.reverbIn);
    dly.connect(master.delayIn);
    this.gates = [dry, rev, dly];

    this.kick = gain(1);
    const kickDrive = ctx.createWaveShaper();
    kickDrive.curve = master.softDrive;
    this.nodes.push(kickDrive);
    this.kick.connect(kickDrive).connect(dry);

    this.drums = gain(0.85);
    this.drums.connect(dry);
    this.drums.connect(gain(0.1)).connect(rev);

    this.bass = gain(0.9);
    this.duckBass = gain(1);
    this.bass.connect(this.duckBass).connect(dry);

    this.pad = gain(0.8);
    this.duckPad = gain(1);
    this.pad.connect(this.duckPad);
    this.duckPad.connect(dry);
    this.duckPad.connect(gain(0.38)).connect(rev);

    this.lead = gain(0.85);
    this.duckLead = gain(1);
    this.lead.connect(this.duckLead);
    this.duckLead.connect(dry);
    this.duckLead.connect(gain(0.26)).connect(rev);
    this.duckLead.connect(gain(0.3)).connect(dly);

    this.fx = gain(0.8);
    this.fx.connect(dry);
    this.fx.connect(gain(0.45)).connect(rev);
  }

  get voiceCount(): number {
    return this.voices.length;
  }

  track(sources: AudioScheduledSourceNode[], out: AudioNode, end: number): void {
    this.voices.push({ sources, out, end });
  }

  prune(now: number): void {
    let w = 0;
    for (let i = 0; i < this.voices.length; i++) {
      const v = this.voices[i];
      if (v.end + 0.15 < now) v.out.disconnect();
      else this.voices[w++] = v;
    }
    this.voices.length = w;
  }

  /** Real sidechain: every kick carves pads/bass, leads get a gentler dip. */
  duck(t: number, amount: number): void {
    const pump = (p: AudioParam, floor: number, release: number): void => {
      p.setTargetAtTime(1 - (1 - floor) * amount, t, 0.005);
      p.setTargetAtTime(1, t + 0.05, release);
    };
    pump(this.duckBass.gain, 0.16, 0.055);
    pump(this.duckPad.gain, 0.22, 0.085);
    pump(this.duckLead.gain, 0.68, 0.05);
  }

  fadeIn(t: number, seconds: number, level = 1): void {
    for (const g of this.gates) {
      g.gain.cancelScheduledValues(t);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(level, t + seconds);
    }
  }

  /** Smooth dip around a preview loop seam. */
  dip(from: number, seam: number, to: number, level: number): void {
    for (const g of this.gates) {
      g.gain.setValueAtTime(level, from);
      g.gain.linearRampToValueAtTime(0, seam);
      g.gain.linearRampToValueAtTime(level, to);
    }
  }

  fadeOut(t: number, seconds: number): void {
    for (const g of this.gates) {
      g.gain.cancelScheduledValues(t);
      g.gain.setTargetAtTime(0, t, Math.max(0.004, seconds / 4));
    }
    for (const v of this.voices) {
      for (const s of v.sources) {
        try {
          s.stop(t + seconds + 0.02);
        } catch {
          /* source already ended */
        }
      }
    }
  }

  dispose(): void {
    for (const v of this.voices) v.out.disconnect();
    this.voices = [];
    for (const n of this.nodes) n.disconnect();
  }
}
