import type { SynthEvent } from '../shared/types';
import type { MixBus } from './graph';

const mtof = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);

/** attack → exponential decay to sustain → exponential release. Returns the time the voice is silent. */
function envelope(
  p: AudioParam,
  t: number,
  peak: number,
  attack: number,
  decayTc: number,
  sustain: number,
  dur: number,
  releaseTc: number,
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
}

class Patch {
  readonly sources: AudioScheduledSourceNode[] = [];
  readonly out: GainNode;
  constructor(readonly v: VoiceContext, dest: AudioNode, pan: number) {
    this.out = v.ctx.createGain();
    this.out.gain.value = 0;
    if (Math.abs(pan) > 0.01) {
      const p = v.ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      this.out.connect(p).connect(dest);
    } else {
      this.out.connect(dest);
    }
  }
  osc(type: OscillatorType, freq: number, detune: number, dest: AudioNode, level = 1): OscillatorNode {
    const o = this.v.ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    o.detune.value = detune;
    if (level === 1) o.connect(dest);
    else o.connect(this.gain(level)).connect(dest);
    this.sources.push(o);
    return o;
  }
  gain(level: number): GainNode {
    const g = this.v.ctx.createGain();
    g.gain.value = level;
    return g;
  }
  filter(type: BiquadFilterType, freq: number, q: number, dest: AudioNode): BiquadFilterNode {
    const f = this.v.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    f.connect(dest);
    return f;
  }
  buffer(buf: AudioBuffer, dest: AudioNode, rate = 1): AudioBufferSourceNode {
    const s = this.v.ctx.createBufferSource();
    s.buffer = buf;
    s.loop = true;
    s.playbackRate.value = rate;
    s.connect(dest);
    this.sources.push(s);
    return s;
  }
  run(t: number, end: number): void {
    for (const s of this.sources) {
      // random phase for looped noise keeps repeated hits from sounding machine-gunned
      if (s instanceof AudioBufferSourceNode) s.start(t, Math.random());
      else s.start(t);
      s.stop(end);
    }
    this.v.bus.track(this.sources, this.out, end);
  }
}

const SUPERSAW_DETUNE = [-19, -8.5, 0, 8.5, 19];
const SUPERSAW_PAN = [-0.9, 0.55, 0, -0.55, 0.9];

/** Schedule one synth event at absolute context time `t`; `dur` is already playback-rate scaled. */
export function playVoice(v: VoiceContext, ev: SynthEvent, t: number, dur: number): void {
  const { bus, ctx } = v;
  const m = bus.master;
  const vel = Math.max(0, Math.min(1.25, ev.velocity));
  if (vel <= 0.001) return;
  const pan = ev.pan ?? 0;
  const notes = ev.midiChord && ev.midiChord.length > 0 ? ev.midiChord : [ev.midi ?? 60];
  const poly = 1 / Math.sqrt(notes.length);

  switch (ev.voice) {
    case 'kick': {
      const p = new Patch(v, bus.kick, 0);
      const f0 = mtof(ev.midi ?? 31);
      const base = Math.max(40, Math.min(62, f0));
      const body = p.osc('sine', base, 0, p.out);
      body.frequency.setValueAtTime(base * 7.5, t);
      body.frequency.exponentialRampToValueAtTime(base * 2.1, t + 0.018);
      body.frequency.exponentialRampToValueAtTime(base, t + 0.085);
      p.out.gain.setValueAtTime(1.15 * vel, t);
      p.out.gain.setTargetAtTime(0, t + 0.07, 0.065);
      const click = new Patch(v, bus.kick, 0);
      click.buffer(m.noise, click.filter('highpass', 2600, 0.7, click.out));
      click.out.gain.setValueAtTime(0.34 * vel, t);
      click.out.gain.setTargetAtTime(0, t + 0.001, 0.0035);
      p.run(t, t + 0.48);
      click.run(t, t + 0.04);
      bus.duck(t, Math.min(1, vel));
      return;
    }
    case 'snare': {
      const p = new Patch(v, bus.drums, pan);
      const bodyGain = p.gain(0.9);
      bodyGain.connect(p.out);
      const body = p.osc('triangle', 188, 0, bodyGain);
      body.frequency.setValueAtTime(330, t);
      body.frequency.exponentialRampToValueAtTime(178, t + 0.035);
      bodyGain.gain.setTargetAtTime(0, t + 0.02, 0.04);
      const hp = p.filter('highpass', 1300, 0.6, p.out);
      p.buffer(m.noise, hp);
      p.out.gain.setValueAtTime(0.72 * vel, t);
      p.out.gain.setTargetAtTime(0, t + 0.02, 0.058);
      p.run(t, t + 0.42);
      const air = new Patch(v, bus.fx, pan);
      air.buffer(m.noise, air.filter('bandpass', 5200, 0.7, air.out));
      air.out.gain.setValueAtTime(0.13 * vel, t);
      air.out.gain.setTargetAtTime(0, t + 0.01, 0.05);
      air.run(t, t + 0.3);
      return;
    }
    case 'clap': {
      const p = new Patch(v, bus.drums, pan);
      p.buffer(m.noise, p.filter('bandpass', 1500, 1.1, p.filter('highpass', 750, 0.7, p.out)));
      const g = p.out.gain;
      const peak = 1.15 * vel;
      for (let i = 0; i < 3; i++) {
        g.setValueAtTime(peak * (0.65 + i * 0.17), t + i * 0.0105);
        g.setTargetAtTime(0, t + i * 0.0105 + 0.001, 0.0045);
      }
      g.setValueAtTime(peak, t + 0.032);
      g.setTargetAtTime(0, t + 0.034, 0.055);
      p.run(t, t + 0.4);
      return;
    }
    case 'hihatClosed':
    case 'hihatOpen': {
      const open = ev.voice === 'hihatOpen';
      const p = new Patch(v, bus.drums, pan || (open ? -0.12 : 0.16));
      p.buffer(m.metal, p.filter('highpass', open ? 7200 : 8600, 0.9, p.out), 1.35);
      p.out.gain.setValueAtTime((open ? 0.27 : 0.3) * vel, t);
      p.out.gain.setTargetAtTime(0, t + (open ? 0.04 : 0.004), open ? 0.075 : 0.016);
      p.run(t, t + (open ? 0.5 : 0.12));
      return;
    }
    case 'crash': {
      const p = new Patch(v, bus.fx, pan);
      const hp = p.filter('highpass', 4200, 0.5, p.out);
      p.buffer(m.metal, hp, 0.92);
      p.buffer(m.noise, hp);
      p.out.gain.setValueAtTime(0.34 * vel, t);
      p.out.gain.setTargetAtTime(0, t + 0.03, 0.42);
      p.run(t, t + 2.4);
      return;
    }
    case 'bassSub': {
      const p = new Patch(v, bus.bass, 0);
      const f = mtof(notes[0]);
      p.osc('sine', f, 0, p.out);
      p.osc('triangle', f, 0, p.filter('lowpass', 420, 0.7, p.out), 0.32);
      p.run(t, envelope(p.out.gain, t, 0.62 * vel, 0.006, 0.25, 0.8, dur, 0.025));
      return;
    }
    case 'bassAcid': {
      const p = new Patch(v, bus.bass, pan);
      const f = mtof(notes[0]);
      const drive = ctx.createWaveShaper();
      drive.curve = m.softDrive;
      drive.connect(p.out);
      const lp = p.filter('lowpass', 300, 13, drive);
      p.osc('sawtooth', f, 0, lp, 0.6);
      p.osc('square', f, -6, lp, 0.25);
      p.osc('sine', f / 2 < 30 ? f : f / 2, 0, p.out, 0.45);
      const top = Math.min(7000, 700 + 3600 * vel);
      lp.frequency.setValueAtTime(top, t);
      lp.frequency.setTargetAtTime(260 + f, t + 0.004, 0.055);
      p.run(t, envelope(p.out.gain, t, 0.36 * vel, 0.004, 0.14, 0.62, dur, 0.02));
      return;
    }
    case 'bassReese': {
      const p = new Patch(v, bus.bass, 0);
      const f = mtof(notes[0]);
      const lp = p.filter('lowpass', 520, 3.2, p.out);
      for (const [det, pn] of [[-15, -0.55], [15, 0.55], [-5, 0.2]] as const) {
        const sp = ctx.createStereoPanner();
        sp.pan.value = pn;
        sp.connect(lp);
        p.osc('sawtooth', f, det, sp, 0.42);
      }
      p.osc('sine', f, 0, p.out, 0.7);
      const depth = p.gain(330);
      depth.connect(lp.frequency);
      p.osc('sine', 2.6, 0, depth);
      // rolling 16ths need a shorter tail or each note beats against the next one's sub
      const release = Math.min(0.035, 0.008 + dur * 0.24);
      p.run(t, envelope(p.out.gain, t, 0.46 * vel, Math.min(0.01, dur * 0.12), 0.3, 0.82, dur, release));
      return;
    }
    case 'padSupersaw': {
      const p = new Patch(v, bus.pad, 0);
      const lp = p.filter('lowpass', 900, 0.8, p.filter('highpass', 170, 0.5, p.out));
      const open = 2400 + 4200 * vel;
      lp.frequency.setValueAtTime(open * 0.35, t);
      lp.frequency.setTargetAtTime(open, t, Math.max(0.05, dur * 0.3));
      for (let i = 0; i < 5; i++) {
        const sp = ctx.createStereoPanner();
        sp.pan.value = SUPERSAW_PAN[i];
        sp.connect(lp);
        for (const n of notes) p.osc('sawtooth', mtof(n), SUPERSAW_DETUNE[i], sp);
      }
      const attack = Math.min(0.09, dur * 0.25);
      p.run(t, envelope(p.out.gain, t, 0.105 * vel * poly, attack, 0.4, 0.86, dur, 0.09));
      return;
    }
    case 'leadCrystal': {
      // two-operator FM bell with an octave shimmer
      const p = new Patch(v, bus.lead, pan);
      const air = p.filter('highshelf', 3000, 0, p.out);
      air.gain.value = 4;
      for (const n of notes) {
        const f = mtof(n);
        const carrier = p.osc('sine', f, 0, air);
        const index = p.gain(0);
        index.connect(carrier.frequency);
        const mod = ctx.createOscillator();
        mod.frequency.value = f * 3.01;
        mod.connect(index);
        p.sources.push(mod);
        index.gain.setValueAtTime(f * 2.4 * vel, t);
        index.gain.setTargetAtTime(f * 0.18, t, 0.09);
        p.osc('triangle', f * 2, 5, air, 0.24);
        p.osc('sine', f * 4, -4, air, 0.12);
      }
      p.run(t, envelope(p.out.gain, t, 0.36 * vel * poly, 0.003, 0.2, 0.34, dur, 0.13));
      return;
    }
    case 'leadCyber': {
      const p = new Patch(v, bus.lead, pan);
      const drive = ctx.createWaveShaper();
      drive.curve = m.softDrive;
      drive.connect(p.out);
      const lp = p.filter('lowpass', 1200, 5.5, drive);
      lp.frequency.setValueAtTime(900, t);
      lp.frequency.linearRampToValueAtTime(3000 + 3600 * vel, t + 0.03);
      lp.frequency.setTargetAtTime(1700, t + 0.03, 0.12);
      for (const n of notes) {
        const f = mtof(n);
        p.osc('square', f, -7, lp, 0.32);
        p.osc('sawtooth', f, 7, lp, 0.36);
        p.osc('square', f / 2, 0, lp, 0.18);
      }
      p.run(t, envelope(p.out.gain, t, 0.27 * vel * poly, 0.005, 0.16, 0.58, dur, 0.04));
      return;
    }
    case 'leadArtcore': {
      const p = new Patch(v, bus.lead, pan);
      const hp = p.filter('highpass', 320, 0.6, p.out);
      const lp = p.filter('lowpass', 7600, 1.4, hp);
      lp.frequency.setValueAtTime(9800, t);
      lp.frequency.setTargetAtTime(3600, t, 0.16);
      for (const n of notes) {
        const f = mtof(n);
        p.osc('sawtooth', f, -11, lp, 0.3);
        p.osc('sawtooth', f, 0, lp, 0.34);
        p.osc('sawtooth', f, 11, lp, 0.3);
        p.osc('sine', f * 2, 0, hp, 0.26);
      }
      p.run(t, envelope(p.out.gain, t, 0.27 * vel * poly, 0.003, 0.14, 0.5, dur, 0.05));
      return;
    }
    case 'leadHyper': {
      const p = new Patch(v, bus.lead, pan);
      const drive = ctx.createWaveShaper();
      drive.curve = m.hardDrive;
      drive.connect(p.filter('highpass', 260, 0.6, p.out));
      const lp = p.filter('lowpass', 8200, 2.4, drive);
      lp.frequency.setValueAtTime(10500, t);
      lp.frequency.setTargetAtTime(4200, t, 0.1);
      for (const n of notes) {
        const f = mtof(n);
        for (const d of [-21, -8, 0, 9, 20]) p.osc('sawtooth', f, d, lp, 0.1 * poly);
        p.osc('square', f * 2, 3, lp, 0.045 * poly);
      }
      p.run(t, envelope(p.out.gain, t, 0.21 * vel, 0.003, 0.12, 0.6, dur, 0.035));
      return;
    }
    case 'arpPluck': {
      const p = new Patch(v, bus.lead, pan);
      const lp = p.filter('lowpass', 1000, 3.4, p.out);
      // key-tracked floor: a fixed one closes below the fundamental of high notes and swallows them
      const top = mtof(Math.max(...notes));
      lp.frequency.setValueAtTime(Math.min(9500, 2600 + 5200 * vel + top), t);
      lp.frequency.setTargetAtTime(Math.max(620, top * 1.3), t, 0.045);
      const tick = p.gain(0);
      tick.connect(p.out);
      tick.gain.setValueAtTime(0.5, t);
      tick.gain.setTargetAtTime(0, t + 0.004, 0.011);
      for (const n of notes) {
        const f = mtof(n);
        p.osc('sawtooth', f, -5, lp, 0.42);
        p.osc('triangle', f, 5, lp, 0.6);
        p.osc('sine', f * 4, 0, tick);
      }
      p.run(t, envelope(p.out.gain, t, 0.25 * vel * poly, 0.002, 0.06, 0.12, Math.min(dur, 0.3), Math.min(0.05, 0.014 + dur * 0.3)));
      return;
    }
    case 'riser': {
      const p = new Patch(v, bus.fx, 0);
      const d = Math.max(0.2, dur);
      const bp = p.filter('bandpass', 400, 1.6, p.out);
      bp.frequency.setValueAtTime(340, t);
      bp.frequency.exponentialRampToValueAtTime(9200, t + d);
      p.buffer(m.noise, bp);
      const tone = p.gain(0.14);
      tone.connect(p.filter('highpass', 300, 0.5, p.out));
      const f = mtof(notes[0]);
      for (const det of [-14, 14]) {
        const o = p.osc('sawtooth', f, det, tone);
        o.frequency.setValueAtTime(f, t);
        o.frequency.exponentialRampToValueAtTime(f * 4, t + d);
      }
      p.out.gain.setValueAtTime(0.0001, t);
      p.out.gain.exponentialRampToValueAtTime(0.36 * vel + 0.0002, t + d * 0.97);
      p.out.gain.linearRampToValueAtTime(0, t + d);
      p.run(t, t + d + 0.02);
      return;
    }
  }
}
