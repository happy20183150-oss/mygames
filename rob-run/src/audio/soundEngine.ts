import { CITY_LAYOUT } from '../world/cityLayout';
import type { EnterableBuildingId, GameEvent, GameSnapshot, ISoundEngine, LootRarity, Vec3 } from '../types/contracts';

type Ctor = typeof AudioContext;

function findAudioContext(): Ctor | null {
  const g = globalThis as unknown as { AudioContext?: Ctor; webkitAudioContext?: Ctor };
  return g.AudioContext ?? g.webkitAudioContext ?? null;
}

const DEFAULT_VOLUME = 0.7;
const clampVolume = (v: number): number => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : DEFAULT_VOLUME);

interface Loop {
  gain: GainNode;
  pan: StereoPannerNode;
}

interface Graph {
  ctx: AudioContext;
  master: GainNode;
  bus: AudioNode;
  noise: AudioBuffer;
  engine: Loop & { a: OscillatorNode; b: OscillatorNode; filter: BiquadFilterNode };
  siren: Loop & { a: OscillatorNode; b: OscillatorNode };
  drill: Loop & { motor: OscillatorNode; whine: OscillatorNode };
  alarm: Loop & { osc: OscillatorNode };
  surf: Loop;
  breeze: Loop;
  city: Loop;
  skid: Loop;
  /** Jukebox output: notes are scheduled into it a little ahead of time. */
  music: Loop;
  /** Casino floor murmur. */
  floor: Loop;
  sources: AudioScheduledSourceNode[];
}

/** Jukebox: four bars of a slow minor-seventh drift. Bass root plus pad voicing per bar. */
const SONG_STEP = 60 / 86 / 4;
const SONG: Array<{ bass: number; pad: number[] }> = [
  { bass: 55, pad: [220, 261.6, 329.6, 392] },
  { bass: 43.65, pad: [174.6, 220, 261.6, 329.6] },
  { bass: 65.4, pad: [196, 246.9, 329.6, 392] },
  { bass: 49, pad: [196, 246.9, 293.7, 440] }
];
const ARP = [0, 2, 1, 3, 2, 1, 3, 2];

const REVEAL_NOTES: Record<LootRarity, number[]> = {
  common: [520],
  uncommon: [659, 784],
  rare: [784, 988, 1319],
  epic: [784, 988, 1175, 1568, 1976],
  legendary: [784, 988, 1175, 1568, 1976, 2349, 3136]
};

interface Spatial {
  gain: number;
  pan: number;
}

class SoundEngine implements ISoundEngine {
  private graph: Graph | null = null;
  private muted = false;
  private volume = DEFAULT_VOLUME;
  /** Last level seen in the snapshot, so direct `setVolume` calls are not overridden every frame. */
  private synced: number | null = null;
  private disposed = false;
  private heartbeat = 0;
  private footstep = 0;
  private lastLoot = 0;
  private scan = 0;
  private songStep = 0;
  /** Context time of the next jukebox sixteenth; 0 while the music is off. */
  private songAt = 0;
  private floorChime = 0;
  private listener = { x: 0, z: 0, rx: 1, rz: 0 };

  /* ------------------------------ setup ------------------------------ */

  unlock(): void {
    if (this.disposed) return;
    if (!this.graph) {
      const Audio = findAudioContext();
      if (!Audio) return;
      try {
        this.graph = this.build(new Audio());
      } catch {
        this.graph = null;
        return;
      }
    }
    if (this.graph.ctx.state === 'suspended') void this.graph.ctx.resume().catch(() => undefined);
  }

  private build(ctx: AudioContext): Graph {
    const master = ctx.createGain();
    master.gain.value = this.level();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 5;
    comp.attack.value = 0.003;
    comp.release.value = 0.18;
    comp.connect(master);
    master.connect(ctx.destination);

    const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    const sources: AudioScheduledSourceNode[] = [];
    const loop = (): Loop => {
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const pan = ctx.createStereoPanner();
      gain.connect(pan);
      pan.connect(comp);
      return { gain, pan };
    };
    const osc = (type: OscillatorType, freq: number, to: AudioNode, level = 1): OscillatorNode => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.value = level;
      o.connect(g);
      g.connect(to);
      o.start();
      sources.push(o);
      return o;
    };
    const noiseLoop = (filterType: BiquadFilterType, freq: number, q: number, to: AudioNode, level: number): void => {
      const src = ctx.createBufferSource();
      src.buffer = noise;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = filterType;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = level;
      src.connect(f);
      f.connect(g);
      g.connect(to);
      src.start();
      sources.push(src);
    };
    /** Low-frequency oscillator modulating an AudioParam. */
    const lfo = (type: OscillatorType, freq: number, depth: number, target: AudioParam): void => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.value = depth;
      o.connect(g);
      g.connect(target);
      o.start();
      sources.push(o);
    };
    const lowpass = (freq: number, to: AudioNode): BiquadFilterNode => {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = freq;
      f.connect(to);
      return f;
    };

    const el = loop();
    const eFilter = lowpass(420, el.gain);
    eFilter.Q.value = 3;
    const engine = { ...el, filter: eFilter, a: osc('sawtooth', 48, eFilter, 0.6), b: osc('square', 24, eFilter, 0.45) };

    const sl = loop();
    const sFilter = lowpass(1900, sl.gain);
    const siren = { ...sl, a: osc('triangle', 770, sFilter, 0.7), b: osc('square', 772, sFilter, 0.16) };
    lfo('square', 0.95, 165, siren.a.frequency);
    lfo('square', 0.95, 165, siren.b.frequency);

    const dl = loop();
    const dFilter = lowpass(3200, dl.gain);
    const drill = { ...dl, motor: osc('sawtooth', 118, dFilter, 0.4), whine: osc('sawtooth', 910, dFilter, 0.13) };
    lfo('sine', 23, 9, drill.motor.frequency);
    lfo('sine', 6.5, 55, drill.whine.frequency);
    noiseLoop('bandpass', 2700, 1.4, dl.gain, 0.3);

    const al = loop();
    const aFilter = lowpass(2400, al.gain);
    const alarm = { ...al, osc: osc('square', 720, aFilter, 0.5) };
    lfo('sawtooth', 2.1, 240, alarm.osc.frequency);

    const surf = loop();
    noiseLoop('lowpass', 520, 0.4, surf.gain, 0.7);
    // Home: a soft indoor breeze that swells and settles
    const breeze = loop();
    noiseLoop('bandpass', 340, 0.5, breeze.gain, 0.55);
    noiseLoop('lowpass', 150, 0.3, breeze.gain, 0.5);
    // Downtown: distant traffic bed
    const city = loop();
    noiseLoop('lowpass', 210, 0.6, city.gain, 0.8);
    noiseLoop('bandpass', 620, 0.5, city.gain, 0.12);
    const skid = loop();
    noiseLoop('bandpass', 1150, 4, skid.gain, 1.2);

    const music = loop();
    const floor = loop();
    noiseLoop('bandpass', 430, 0.9, floor.gain, 0.5);
    noiseLoop('bandpass', 980, 1.4, floor.gain, 0.16);

    return { ctx, master, bus: comp, noise, engine, siren, drill, alarm, surf, breeze, city, skid, music, floor, sources };
  }

  /* ------------------------------ volume ------------------------------ */

  private level(): number {
    return this.muted ? 0 : this.volume;
  }

  private applyLevel(glide: number): void {
    const g = this.graph;
    if (!g) return;
    const now = g.ctx.currentTime;
    g.master.gain.cancelScheduledValues(now);
    g.master.gain.setTargetAtTime(this.level(), now, glide);
  }

  setVolume(volume: number): void {
    const next = clampVolume(volume);
    if (next === this.volume) return;
    this.volume = next;
    this.applyLevel(0.04);
  }

  getVolume(): number {
    return this.volume;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyLevel(0.02);
  }

  isMuted(): boolean {
    return this.muted;
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  /* ------------------------------ voices ------------------------------ */

  private place(pos: Vec3 | null, reach: number): Spatial {
    if (!pos) return { gain: 1, pan: 0 };
    const dx = pos.x - this.listener.x;
    const dz = pos.z - this.listener.z;
    const d = Math.hypot(dx, dz);
    const near = 1 / (1 + Math.pow(d / (reach * 0.28), 1.6));
    const gain = d >= reach ? 0 : near * Math.min(1, ((reach - d) / reach) * 3);
    const pan = d < 0.5 ? 0 : ((dx * this.listener.rx + dz * this.listener.rz) / d) * Math.min(0.8, d / 14);
    return { gain, pan };
  }

  private out(g: Graph, at: Spatial, stop: number): GainNode {
    const gain = g.ctx.createGain();
    gain.gain.value = at.gain;
    const pan = g.ctx.createStereoPanner();
    pan.pan.value = Math.max(-1, Math.min(1, at.pan));
    gain.connect(pan);
    pan.connect(g.bus);
    // Detach finished voices so long sessions do not accumulate nodes
    setTimeout(() => {
      gain.disconnect();
      pan.disconnect();
    }, (stop + 0.3) * 1000);
    return gain;
  }

  private tone(to: AudioNode, type: OscillatorType, from: number, end: number, start: number, len: number, level: number): void {
    const g = this.graph;
    if (!g) return;
    const t = g.ctx.currentTime + start;
    const o = g.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, end), t + len);
    const a = g.ctx.createGain();
    a.gain.setValueAtTime(0.0001, t);
    a.gain.exponentialRampToValueAtTime(level, t + 0.004);
    a.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(a);
    a.connect(to);
    o.start(t);
    o.stop(t + len + 0.02);
  }

  private burst(to: AudioNode, type: BiquadFilterType, from: number, end: number, q: number, start: number, len: number, level: number, attack = 0.002): void {
    const g = this.graph;
    if (!g) return;
    const t = g.ctx.currentTime + start;
    const s = g.ctx.createBufferSource();
    s.buffer = g.noise;
    s.loop = true;
    const f = g.ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(20, end), t + len);
    const a = g.ctx.createGain();
    a.gain.setValueAtTime(0.0001, t);
    a.gain.exponentialRampToValueAtTime(level, t + attack);
    a.gain.exponentialRampToValueAtTime(0.0001, t + len);
    s.connect(f);
    f.connect(a);
    a.connect(to);
    s.start(t, Math.random() * 1.5);
    s.stop(t + len + 0.02);
  }

  private chime(notes: number[], step: number, len: number, level: number, at: Spatial = { gain: 1, pan: 0 }): void {
    const g = this.graph;
    if (!g) return;
    const o = this.out(g, at, notes.length * step + len);
    notes.forEach((n, i) => {
      this.tone(o, 'triangle', n, n, i * step, len, level);
      this.tone(o, 'sine', n * 2.01, n * 2, i * step, len * 0.6, level * 0.4);
    });
  }

  /**
   * A bill counter riffling one strap: each note is a dry paper snap over the
   * rotor's hum, spinning up, running flat out, then stopping on a beep.
   */
  private billCounter(start: number, len: number): void {
    const g = this.graph;
    if (!g) return;
    const o = this.out(g, { gain: 0.9, pan: 0 }, start + len + 0.4);
    let at = 0;
    for (let i = 0; at < len; i++) {
      const spin = Math.min(1, at / 0.14);
      const accent = i % 5 === 0 ? 1.35 : 1;
      this.burst(o, 'bandpass', 3900 + Math.random() * 900, 2300, 1.6, start + at, 0.017, (0.3 + spin * 0.16) * accent, 0.001);
      at += 0.043 - spin * 0.02 + Math.random() * 0.002;
    }
    this.tone(o, 'triangle', 150, 208, start, len + 0.05, 0.07);
    this.burst(o, 'highpass', 5200, 6400, 0.7, start, len, 0.07, 0.1);
    // Strap slapped on the counter
    this.burst(o, 'lowpass', 1500, 260, 0.8, start + len + 0.03, 0.08, 0.5);
    for (const d of [0.05, 0.13]) this.tone(o, 'square', 2480, 2480, start + len + d, 0.05, 0.05);
  }

  /** Dry hinge: stick-slip chatter through two wandering metal resonances. */
  private creak(g: Graph, to: AudioNode, start: number, len: number, level: number): void {
    const t = g.ctx.currentTime + start;
    const o = g.ctx.createOscillator();
    o.type = 'sawtooth';
    const steps = 9;
    o.frequency.setValueAtTime(52, t);
    for (let i = 1; i <= steps; i++) o.frequency.linearRampToValueAtTime(48 + Math.random() * 46 + (i / steps) * 26, t + (len * i) / steps);
    const env = g.ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(level, t + len * 0.22);
    env.gain.setValueAtTime(level, t + len * 0.62);
    env.gain.exponentialRampToValueAtTime(0.0001, t + len);
    for (const [from, to2, q] of [[540, 860, 14], [1180, 1720, 17]] as const) {
      const f = g.ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.Q.value = q;
      f.frequency.setValueAtTime(from, t);
      f.frequency.linearRampToValueAtTime(to2, t + len);
      o.connect(f);
      f.connect(env);
    }
    env.connect(to);
    o.start(t);
    o.stop(t + len + 0.02);
  }

  /** A whole storefront pane letting go: impact, collapse, slabs on the pavement, long glitter tail. */
  private storefrontCrash(g: Graph, at: Spatial): void {
    if (at.gain < 0.01) return;
    const o = this.out(g, at, 3);
    // Impact: chest thump under a bright crack
    this.tone(o, 'sine', 138, 34, 0, 0.34, 0.95);
    this.burst(o, 'lowpass', 1500, 160, 0.8, 0, 0.3, 0.8);
    this.burst(o, 'highpass', 2200, 5600, 0.7, 0, 0.09, 0.95);
    // The sheet collapsing in a crunchy wall of noise
    this.burst(o, 'bandpass', 5200, 2600, 0.7, 0.03, 0.75, 0.75, 0.02);
    this.burst(o, 'highpass', 6400, 4200, 0.6, 0.06, 1.15, 0.34, 0.05);
    for (let i = 0; i < 20; i++) {
      const d = 0.03 + Math.random() * 0.5;
      this.burst(o, 'bandpass', 1800 + Math.random() * 4200, 1300, 3, d, 0.02 + Math.random() * 0.035, 0.55 * (1 - d * 0.9));
    }
    // Heavy slabs breaking on the pavement
    for (const d of [0.24, 0.41, 0.63]) {
      const n = d + Math.random() * 0.05;
      this.burst(o, 'bandpass', 2700, 1100, 1.1, n, 0.15, 0.6 - d * 0.4);
      this.tone(o, 'triangle', 330 + Math.random() * 150, 170, n, 0.06, 0.24);
    }
    // Shards skittering to rest
    for (let i = 0; i < 26; i++) {
      const d = 0.12 + Math.pow(Math.random(), 1.6) * 1.9;
      const f = 2500 + Math.random() * 5200;
      this.tone(o, 'sine', f, f * 0.96, d, 0.06 + Math.random() * 0.2, 0.11 * (1 - d * 0.36));
    }
  }

  private onEvent(e: GameEvent): void {
    const g = this.graph;
    if (!g) return;
    switch (e.type) {
      case 'gunshot': {
        const at = this.place(e.fromPlayer ? null : e.pos, 95);
        if (at.gain < 0.01) return;
        if (e.suppressed) {
          // Tight muffled puff: gas hiss, a low thup, and the action cycling
          const q = this.out(g, { gain: at.gain * (e.weapon === 'smg' ? 0.8 : e.weapon === 'shotgun' ? 1.4 : 1), pan: at.pan }, 0.3);
          this.burst(q, 'bandpass', 1150, 420, 0.9, 0, 0.075, 0.42, 0.004);
          this.burst(q, 'lowpass', 520, 160, 0.7, 0, 0.1, 0.34);
          this.tone(q, 'sine', 150, 62, 0, 0.07, 0.3);
          this.tone(q, 'square', 2100, 1500, 0.045, 0.012, 0.035);
          this.burst(q, 'highpass', 4200, 3600, 0.8, 0.045, 0.025, 0.06);
          return;
        }
        // The sentry has its own burst, driven by `turret_fire`
        if (e.weapon === 'turret') return;
        const o = this.out(g, at, 1.2);
        if (e.weapon === 'shotgun') {
          // Chest-deep boom, rolling tail, then the pump racked back and forward
          this.burst(o, 'lowpass', 5200, 180, 0.6, 0, 0.42, 1);
          this.burst(o, 'highpass', 2200, 1200, 0.6, 0, 0.06, 0.55);
          this.tone(o, 'sine', 150, 30, 0, 0.36, 1);
          this.tone(o, 'triangle', 92, 34, 0, 0.24, 0.7);
          this.burst(o, 'lowpass', 700, 140, 0.5, 0.08, 0.8, 0.2, 0.05);
          for (const [d, f] of [[0.34, 1500], [0.47, 2100]] as const) {
            this.burst(o, 'bandpass', f, f * 0.6, 2.4, d, 0.055, 0.42);
            this.tone(o, 'square', f * 0.32, f * 0.2, d, 0.03, 0.09);
          }
        } else if (e.weapon === 'rifle' || e.weapon === 'raider_rifle') {
          // Supersonic crack riding on a hard, short report
          const level = e.weapon === 'rifle' ? 1 : 0.85;
          this.burst(o, 'highpass', 4400, 2400, 0.7, 0, 0.03, 0.75 * level);
          this.burst(o, 'lowpass', 7600, 520, 0.8, 0, 0.17, 0.85 * level);
          this.tone(o, 'triangle', 240, 48, 0, 0.12, 0.7 * level);
          this.burst(o, 'bandpass', 1300, 420, 0.7, 0.04, 0.42, 0.12 * level, 0.02);
        } else if (e.weapon === 'smg') {
          this.burst(o, 'lowpass', 5200, 700, 0.7, 0, 0.11, 0.62);
          this.burst(o, 'highpass', 2600, 1800, 0.6, 0, 0.035, 0.4);
          this.tone(o, 'triangle', 210, 58, 0, 0.09, 0.5);
        } else {
          const heavy = e.weapon === 'police_pistol' ? 0.85 : 1;
          this.burst(o, 'lowpass', 6800, 420, 0.7, 0, 0.26, 0.85 * heavy);
          this.burst(o, 'highpass', 3000, 1600, 0.6, 0, 0.05, 0.5 * heavy);
          this.tone(o, 'triangle', 185, 40, 0, 0.17, 0.8 * heavy);
          this.burst(o, 'lowpass', 900, 200, 0.5, 0.05, 0.5, 0.13 * heavy, 0.03);
        }
        break;
      }
      case 'hit_spark': {
        const at = this.place(e.pos, 40);
        if (at.gain < 0.02) return;
        const o = this.out(g, at, 0.2);
        this.tone(o, 'square', 2600 + Math.random() * 900, 1100, 0, 0.06, 0.07);
        this.burst(o, 'bandpass', 3400, 1800, 2, 0, 0.06, 0.2);
        break;
      }
      case 'glass_shatter': {
        if (e.heavy) {
          this.storefrontCrash(g, this.place(e.pos, 95));
          break;
        }
        const o = this.out(g, this.place(e.pos, 60), 1.2);
        this.burst(o, 'highpass', 3600, 5200, 0.8, 0, 0.3, 0.6);
        for (let i = 0; i < 16; i++) {
          const f = 2300 + Math.random() * 4600;
          this.tone(o, 'sine', f, f * 0.94, 0.02 + Math.random() * 0.55, 0.07 + Math.random() * 0.17, 0.12);
        }
        break;
      }
      case 'back_door_open': {
        const at0 = this.place(e.pos, 45);
        const o = this.out(g, { gain: at0.gain * 0.6, pan: at0.pan }, 2.4);
        // Five pins setting in turn, then the cylinder rolling over
        for (let i = 0; i < 5; i++) {
          const at = i * 0.062 + Math.random() * 0.012;
          this.tone(o, 'square', 2300 + i * 190, 1700 + i * 150, at, 0.014, 0.13);
          this.burst(o, 'bandpass', 4300 + i * 260, 3200, 5, at, 0.018, 0.4);
        }
        this.tone(o, 'triangle', 620, 300, 0.36, 0.05, 0.3);
        this.burst(o, 'bandpass', 1900, 900, 3, 0.36, 0.06, 0.5);
        // Steel latch slamming back into its housing
        this.tone(o, 'sine', 168, 58, 0.47, 0.2, 0.75);
        this.burst(o, 'lowpass', 2400, 320, 0.9, 0.47, 0.12, 0.7);
        for (const [f, len, level] of [[417, 0.5, 0.12], [683, 0.38, 0.09], [1129, 0.26, 0.06]] as const) this.tone(o, 'sine', f, f * 0.985, 0.475, len, level);
        this.creak(g, o, 0.62, 1.15, 0.34);
        // The leaf meets its stop
        this.tone(o, 'sine', 92, 40, 1.76, 0.3, 0.55);
        this.burst(o, 'lowpass', 700, 160, 0.8, 1.76, 0.18, 0.4);
        break;
      }
      case 'drill_jam': {
        const o = this.out(g, this.place(e.pos, 60), 1);
        for (const [f, d] of [[1240, 0], [910, 0.09], [640, 0.21]] as const) {
          this.tone(o, 'square', f, f * 0.72, d, 0.2, 0.18);
          this.tone(o, 'sine', f * 1.51, f * 1.4, d, 0.34, 0.2);
        }
        this.burst(o, 'bandpass', 1800, 500, 1.5, 0, 0.4, 0.6);
        break;
      }
      case 'vault_open': {
        const o = this.out(g, this.place(e.pos, 90), 3.6);
        this.tone(o, 'sine', 74, 29, 0, 2.7, 0.85);
        this.tone(o, 'triangle', 51, 38, 0.1, 2.4, 0.5);
        this.burst(o, 'lowpass', 190, 420, 1.2, 0, 2.6, 0.8, 0.35);
        this.burst(o, 'bandpass', 620, 260, 7, 0.35, 1.7, 0.42, 0.4);
        this.tone(o, 'square', 190, 62, 0, 0.18, 0.4);
        this.tone(o, 'sine', 92, 36, 2.5, 0.75, 0.9);
        this.chime([523, 659, 784, 1047], 0.13, 0.7, 0.13);
        break;
      }
      case 'loot_grabbed':
        this.lastLoot = (this.lastLoot + 1) % 3;
        this.chime([880, 1175, 1568].map((n) => n * [1, 1.06, 1.122][this.lastLoot]), 0.065, 0.3, 0.2);
        this.burst(this.out(g, { gain: 1, pan: 0 }, 0.3), 'bandpass', 2600, 5200, 1.2, 0, 0.16, 0.2);
        break;
      case 'fence_sold':
      case 'purchase': {
        // Cash register: mechanical clack, then bell
        const o = this.out(g, { gain: 1, pan: 0 }, 1.2);
        this.burst(o, 'bandpass', 1700, 900, 2, 0, 0.07, 0.45);
        this.burst(o, 'bandpass', 900, 500, 2, 0.09, 0.09, 0.4);
        this.tone(o, 'sine', 2093, 2090, 0.15, 0.8, 0.24);
        this.tone(o, 'sine', 2637, 2630, 0.15, 0.7, 0.18);
        if (e.type === 'fence_sold') this.billCounter(0.1, 0.85);
        break;
      }
      case 'loot_revealed': {
        const at = this.place(e.pos, 30);
        const notes = REVEAL_NOTES[e.item.rarity];
        const o = this.out(g, { gain: Math.max(0.6, at.gain), pan: at.pan }, 2);
        this.tone(o, 'square', 1500, 1500, 0, 0.018, 0.06);
        notes.forEach((n, i) => {
          this.tone(o, 'triangle', n, n, 0.02 + i * 0.055, 0.26 + notes.length * 0.05, 0.15);
          if (notes.length >= 3) this.tone(o, 'sine', n * 2.005, n * 2, 0.02 + i * 0.055, 0.4, 0.07);
        });
        // The best finds leave a trail of glitter
        if (notes.length >= 5) for (let i = 0; i < notes.length * 2; i++) {
          const f = 2600 + Math.random() * 3400;
          this.tone(o, 'sine', f, f, 0.3 + Math.random() * 0.8, 0.2, 0.035);
        }
        break;
      }
      case 'turret_fire': {
        const at = this.place(e.from, 80);
        if (at.gain < 0.01) return;
        const o = this.out(g, at, 0.7);
        for (let i = 0; i < 3; i++) {
          const d = i * 0.062;
          this.burst(o, 'lowpass', 6200, 640, 0.8, d, 0.085, 0.55);
          this.burst(o, 'highpass', 3600, 2200, 0.7, d, 0.022, 0.38);
          this.tone(o, 'square', 190, 66, d, 0.06, 0.2);
        }
        // Servo whirr settling
        this.tone(o, 'sawtooth', 520, 210, 0.2, 0.16, 0.03);
        break;
      }
      case 'barricade_hit': {
        const at = this.place(e.pos, 50);
        const o = this.out(g, at, 0.9);
        this.tone(o, 'sine', 120, 42, 0, 0.2, 0.8);
        this.burst(o, 'lowpass', 1300, 220, 0.9, 0, 0.13, 0.6);
        // Steel fence rings, timber knocks
        if (e.maxHp > 300) for (const [f, len] of [[312, 0.5], [521, 0.38], [874, 0.24]] as const) this.tone(o, 'triangle', f, f * 0.985, 0.004, len, 0.1);
        else this.tone(o, 'triangle', 300, 150, 0, 0.07, 0.35);
        if (e.remainingHp <= 0) {
          this.burst(o, 'bandpass', 1800, 300, 0.8, 0.06, 0.6, 0.7, 0.02);
          this.tone(o, 'sine', 88, 28, 0.12, 0.5, 0.8);
        }
        break;
      }
      case 'raid_started': {
        // Hand-cranked air-raid wail, two rises
        const o = this.out(g, { gain: 1, pan: 0 }, 5.4);
        for (const d of [0, 2.5]) {
          this.tone(o, 'sawtooth', 210, 620, d, 1.4, 0.13);
          this.tone(o, 'triangle', 212, 626, d, 1.4, 0.2);
          this.tone(o, 'sawtooth', 620, 230, d + 1.25, 1.2, 0.1);
          this.tone(o, 'triangle', 626, 232, d + 1.25, 1.2, 0.16);
        }
        this.tone(o, 'sine', 62, 34, 0, 0.8, 0.8);
        break;
      }
      case 'raid_ended':
        if (e.victory) this.chime([392, 523, 659, 784, 1047], 0.11, 0.7, 0.22);
        else {
          const o = this.out(g, { gain: 1, pan: 0 }, 1.8);
          [330, 294, 247, 165].forEach((n, i) => this.tone(o, 'sawtooth', n, n * 0.98, i * 0.2, i === 3 ? 0.8 : 0.24, 0.12));
        }
        break;
      case 'casino_sfx':
        this.casinoSfx(g, e.kind);
        break;
      case 'casino_result': {
        // The simulation settles only once reels, cards and ball are at rest; leave their last clunk a beat
        const wait = 0.08;
        const o = this.out(g, { gain: 1, pan: 0 }, wait + (e.jackpot ? 4 : 1.4));
        if (e.jackpot) {
          // Bells, a climbing fanfare and a hopper that will not stop paying
          for (let i = 0; i < 26; i++) this.tone(o, 'square', i % 2 ? 1568 : 2093, i % 2 ? 1568 : 2093, wait + i * 0.09, 0.08, 0.06);
          [523, 659, 784, 1047, 1319, 1568, 2093].forEach((n, i) => this.tone(o, 'triangle', n, n, wait + i * 0.13, 0.9, 0.2));
          for (let i = 0; i < 44; i++) this.tone(o, 'sine', 3200 + Math.random() * 2600, 3000, wait + 0.4 + Math.random() * 2.7, 0.09, 0.07);
        } else if (e.delta > 0) {
          [784, 988, 1319].forEach((n, i) => this.tone(o, 'triangle', n, n, wait + i * 0.08, 0.45, 0.18));
          for (let i = 0; i < 9; i++) this.tone(o, 'sine', 3400 + Math.random() * 2000, 3100, wait + 0.15 + i * 0.05, 0.08, 0.07);
        } else if (e.delta < 0) this.tone(o, 'triangle', 247, 174, wait, 0.3, 0.14);
        else this.tone(o, 'triangle', 523, 523, wait, 0.25, 0.12);
        break;
      }
      case 'medkit_used': {
        // Zip, wrap, then a warm rise
        const o = this.out(g, { gain: 1, pan: 0 }, 1.6);
        this.burst(o, 'bandpass', 1500, 4600, 3, 0, 0.16, 0.4, 0.02);
        [440, 554, 659, 880].forEach((n, i) => this.tone(o, 'sine', n, n * 1.004, 0.16 + i * 0.09, 0.6, 0.2));
        break;
      }
      case 'income_paid':
        // Morning bells over the till
        this.chime([659, 831, 988, 1319], 0.14, 0.9, 0.17);
        this.billCounter(0.5, 0.45);
        break;
      case 'shout': {
        // Two barked syllables: a buzzy glottal source under shifting formants
        const o = this.out(g, this.place(e.pos, 60), 0.7);
        for (const [d, len, f] of [[0, 0.13, 205], [0.15, 0.24, 240]] as const) {
          this.tone(o, 'sawtooth', f, f * 0.72, d, len, 0.34);
          this.tone(o, 'square', f * 1.5, f * 1.1, d, len * 0.9, 0.09);
          this.burst(o, 'bandpass', 760, 620, 5, d, len, 1.0, 0.012);
          this.burst(o, 'bandpass', 1350, 1050, 6, d, len, 0.6, 0.012);
        }
        break;
      }
      case 'npc_subdued': {
        const o = this.out(g, this.place(e.pos, 30), 0.8);
        if (e.method === 'zip_tie') {
          // Accelerating ratchet, then the tail pulled snug
          let at = 0;
          for (let i = 0; i < 13; i++) {
            this.tone(o, 'square', 1500 + i * 70, 1100 + i * 60, at, 0.013, 0.16);
            this.burst(o, 'highpass', 3200, 2600, 1, at, 0.012, 0.26);
            at += 0.036 - i * 0.0016;
          }
          this.burst(o, 'bandpass', 2400, 1200, 2, at + 0.02, 0.06, 0.4);
        } else {
          this.burst(o, 'bandpass', 700, 380, 1.2, 0, 0.22, 0.22, 0.05);
          this.tone(o, 'sine', 118, 42, 0.2, 0.2, 0.8);
          this.burst(o, 'lowpass', 520, 120, 0.8, 0.2, 0.2, 0.5);
          this.burst(o, 'lowpass', 900, 260, 0.7, 0.34, 0.24, 0.14, 0.05);
        }
        break;
      }
      case 'smoke_deployed': {
        const o = this.out(g, this.place(e.pos, 60), 3.4);
        this.tone(o, 'triangle', 240, 70, 0, 0.12, 0.5);
        this.burst(o, 'lowpass', 1800, 300, 0.8, 0, 0.16, 0.5);
        this.burst(o, 'highpass', 5200, 2200, 0.6, 0.05, 2.9, 0.26, 0.09);
        this.burst(o, 'bandpass', 2400, 700, 0.8, 0.05, 2.2, 0.2, 0.12);
        break;
      }
      case 'breaker_tripped': {
        const o = this.out(g, this.place(e.pos, 70), 2.4);
        this.burst(o, 'highpass', 5200, 1500, 0.8, 0, 0.05, 0.8);
        this.tone(o, 'square', 1700, 240, 0, 0.05, 0.3);
        for (let i = 0; i < 6; i++) this.burst(o, 'bandpass', 3400 + Math.random() * 2400, 1800, 3, 0.05 + Math.random() * 0.4, 0.03, 0.4);
        // Transformer spinning down
        this.tone(o, 'sawtooth', 240, 24, 0.06, 1.7, 0.16);
        this.tone(o, 'triangle', 480, 40, 0.06, 1.5, 0.2);
        this.tone(o, 'sine', 120, 18, 0.06, 1.9, 0.4);
        break;
      }
      case 'vehicle_door': {
        const o = this.out(g, this.place(e.isPlayer ? null : e.pos, 34), 0.8);
        // Handle, latch, then the shut thud
        this.burst(o, 'bandpass', 2600, 1700, 3, 0, 0.03, 0.26);
        this.tone(o, 'square', 940, 620, 0.02, 0.025, 0.07);
        const shut = e.entering ? 0.3 : 0.24;
        this.tone(o, 'sine', 132, 54, shut, 0.13, 0.6);
        this.burst(o, 'lowpass', 1300, 240, 0.8, shut, 0.1, 0.45);
        this.burst(o, 'bandpass', 2100, 1500, 4, shut + 0.018, 0.03, 0.2);
        break;
      }
      case 'extracted':
        this.chime([523, 659, 784, 1047, 1319, 1568], 0.1, 0.65, 0.24);
        break;
      case 'mask_toggle': {
        const o = this.out(g, { gain: 1, pan: 0 }, 0.5);
        const [a, b] = e.isMasked ? [900, 4400] : [4200, 900];
        this.burst(o, 'bandpass', a, b, 4, 0, 0.24, 0.7, 0.03);
        for (let i = 0; i < 9; i++) this.tone(o, 'square', e.isMasked ? 420 + i * 90 : 1200 - i * 90, 300, i * 0.024, 0.014, 0.07);
        if (e.isMasked) this.tone(o, 'sine', 96, 46, 0.18, 0.28, 0.5);
        break;
      }
      case 'wanted_changed':
        if (e.level > e.previous) {
          const o = this.out(g, { gain: 1, pan: 0 }, 1);
          this.tone(o, 'sawtooth', 220, 330, 0, 0.16, 0.13);
          this.tone(o, 'sawtooth', 311, 466, 0.15, 0.3, 0.15);
        } else if (e.level === 0) this.chime([784, 659, 523], 0.12, 0.45, 0.14);
        break;
      case 'player_damaged': {
        const o = this.out(g, { gain: 1, pan: 0 }, 0.4);
        this.tone(o, 'sine', 150, 48, 0, 0.17, 0.75);
        this.burst(o, 'lowpass', e.source === 'crash' ? 2600 : 1000, 200, 0.8, 0, e.source === 'crash' ? 0.4 : 0.13, 0.6);
        break;
      }
      case 'player_busted':
        if (e.method === 'bribe') this.chime([660, 880], 0.1, 0.3, 0.18);
        else {
          const o = this.out(g, { gain: 1, pan: 0 }, 2);
          [392, 349, 311, 196].forEach((n, i) => this.tone(o, 'sawtooth', n, n * 0.98, i * 0.22, i === 3 ? 0.9 : 0.24, 0.13));
          for (const d of [0, 0.11]) this.tone(o, 'square', 2100, 1500, d, 0.05, 0.13);
        }
        break;
      case 'alarm_triggered':
        this.tone(this.out(g, { gain: 1, pan: 0 }, 0.6), 'square', 480, 980, 0, 0.36, 0.16);
        break;
      default:
        break;
    }
  }

  /* ------------------------------- frame ------------------------------- */

  private steer(loop: Loop, level: number, at: Spatial): void {
    const g = this.graph;
    if (!g) return;
    const now = g.ctx.currentTime;
    loop.gain.gain.setTargetAtTime(level * at.gain, now, 0.06);
    loop.pan.pan.setTargetAtTime(Math.max(-0.9, Math.min(0.9, at.pan)), now, 0.08);
  }

  update(s: GameSnapshot, events: GameEvent[], dt: number): void {
    // Settings stay authoritative even while the context is still locked
    const wanted = clampVolume(s.settings.masterVolume);
    if (wanted !== this.synced) {
      this.synced = wanted;
      this.setVolume(wanted);
    }
    const g = this.graph;
    if (!g || g.ctx.state !== 'running') return;
    const { pos, lookAt } = s.camera;
    const fx = lookAt.x - pos.x;
    const fz = lookAt.z - pos.z;
    const fl = Math.hypot(fx, fz) || 1;
    const p = s.player;
    const playing = s.phase === 'playing' || s.phase === 'looting';
    const ear = playing ? p.pos : pos;
    this.listener = { x: ear.x, z: ear.z, rx: -fz / fl, rz: fx / fl };
    for (const e of events) this.onEvent(e);
    // Shops and tables save on every transaction and already make their own noise
    if (s.phase !== 'casino' && s.phase !== 'shop' && events.some((e) => e.type === 'saved')) this.chime([988, 1319], 0.08, 0.32, 0.09);

    const here: Spatial = { gain: 1, pan: 0 };
    const now = g.ctx.currentTime;

    const car = playing ? s.vehicles.find((v) => v.id === p.inVehicleId) : undefined;
    if (car) {
      const v = Math.abs(car.speed);
      // Pseudo gearbox: revs climb and drop back every ~9 m/s
      const gear = Math.min(4, Math.floor(v / 9));
      const rev = (v - gear * 9) / 9;
      const f = 44 + rev * 46 + gear * 11 + (car.boosting ? 26 : 0);
      g.engine.a.frequency.setTargetAtTime(f, now, 0.05);
      g.engine.b.frequency.setTargetAtTime(f / 2, now, 0.05);
      g.engine.filter.frequency.setTargetAtTime(330 + v * 34 + (car.boosting ? 900 : 0), now, 0.06);
      this.steer(g.engine, 0.17 + Math.min(0.12, v * 0.005) + (car.boosting ? 0.07 : 0), here);
    } else this.steer(g.engine, 0, here);
    this.steer(g.skid, car?.drifting ? 0.2 : 0, here);

    let siren: { d: number; pos: Vec3 } | null = null;
    if (playing) for (const v of s.vehicles) {
      if (!v.sirenOn) continue;
      const d = Math.hypot(v.pos.x - ear.x, v.pos.z - ear.z);
      if (!siren || d < siren.d) siren = { d, pos: v.pos };
    }
    // Indoors the wail is muffled down; higher heat pushes it forward
    this.steer(g.siren, siren ? (0.15 + p.wantedLevel * 0.045) * (p.activeBuildingId ? 0.55 : 1) : 0, siren ? this.place(siren.pos, 130) : here);

    const drilling = playing ? s.nodes.find((n) => n.type === 'vault_door' && n.status === 'drilling') : undefined;
    if (drilling) g.drill.whine.frequency.setTargetAtTime(860 + drilling.progress * 420, now, 0.1);
    this.steer(g.drill, drilling ? 0.24 : 0, drilling ? this.place(drilling.pos, 60) : here);

    const home = s.currentMap === 'home';
    const casino = s.currentMap === 'casino';
    const away = home || casino;
    let alarm: Spatial | null = null;
    if (playing && !away) for (const b of CITY_LAYOUT.enterableBuildings) {
      if (!s.alarms[b.id as EnterableBuildingId]) continue;
      const at = this.place({ x: (b.bounds.minX + b.bounds.maxX) / 2, y: 0, z: (b.bounds.minZ + b.bounds.maxZ) / 2 }, 75);
      if (!alarm || at.gain > alarm.gain) alarm = at;
    }
    this.steer(g.alarm, alarm ? 0.12 : 0, alarm ?? here);

    const quiet = s.phase === 'paused';
    const indoors = playing && p.activeBuildingId !== null;
    const shore = Math.max(0, Math.min(1, (ear.z - 20) / 140));
    const swell = 0.6 + 0.4 * Math.sin(now * 0.55);
    this.steer(g.surf, quiet || away ? 0 : (0.012 + shore * 0.12) * swell * (indoors ? 0.3 : 1), here);
    this.steer(g.city, quiet || away ? 0 : 0.055 * (1 - shore * 0.5) * (indoors ? 0.35 : 1), here);
    const gust = 0.62 + 0.24 * Math.sin(now * 0.31) + 0.14 * Math.sin(now * 0.83 + 1);
    this.steer(g.breeze, quiet || !home ? 0 : 0.045 * gust * (indoors ? 0.6 : 1), { gain: 1, pan: Math.sin(now * 0.17) * 0.35 });

    this.updateMusic(g, home && p.jukeboxPlaying && s.phase !== 'title' && s.phase !== 'gameover', s.raid.active ? 0.3 : quiet ? 0.45 : 1, home ? this.jukeboxAt(s) : here);
    this.updateCasino(g, s, casino && !quiet, dt);
    this.updateScan(g, s, dt);

    // Heartbeat tightens with heat and low health
    if (playing && p.wantedLevel >= 3) {
      this.heartbeat -= dt;
      if (this.heartbeat <= 0) {
        this.heartbeat = p.wantedLevel === 4 || p.hp < 35 ? 0.56 : 0.78;
        const o = this.out(g, here, 0.5);
        this.tone(o, 'sine', 68, 38, 0, 0.15, 0.6);
        this.tone(o, 'sine', 56, 34, 0.16, 0.17, 0.42);
      }
    } else this.heartbeat = 0;

    if (playing && !car && p.grounded && p.moveSpeedRatio > 0.12) {
      this.footstep -= dt * (1.5 + p.moveSpeedRatio * 2);
      if (this.footstep <= 0) {
        this.footstep = 1;
        this.burst(this.out(g, here, 0.15), 'lowpass', p.activeBuildingId ? 1500 : 760, 220, 0.8, 0, 0.07, p.isCrouching ? 0.05 : 0.09 + p.moveSpeedRatio * 0.07);
      }
    } else this.footstep = 0.3;
  }

  /** Louder by the machine, still audible from the yard. */
  private jukeboxAt(s: GameSnapshot): Spatial {
    const node = s.nodes.find((n) => n.type === 'home_jukebox');
    if (!node) return { gain: 1, pan: 0 };
    const at = this.place(node.pos, 60);
    return { gain: 0.35 + at.gain * 0.65, pan: at.pan * 0.6 };
  }

  /** Sixteenth-note sequencer feeding the jukebox; schedules a quarter second ahead so frame hitches stay inaudible. */
  private updateMusic(g: Graph, on: boolean, level: number, at: Spatial): void {
    this.steer(g.music, on ? 0.5 * level : 0, at);
    const now = g.ctx.currentTime;
    if (!on) {
      this.songAt = 0;
      return;
    }
    // Starting fresh, or back from a background tab
    if (this.songAt < now - 0.1) {
      if (this.songAt === 0) this.songStep = 0;
      this.songAt = now + 0.06;
    }
    while (this.songAt < now + 0.25) {
      this.playStep(g.music.gain, this.songStep, this.songAt - now);
      this.songStep = (this.songStep + 1) % 64;
      this.songAt += SONG_STEP;
    }
  }

  private playStep(to: AudioNode, step: number, start: number): void {
    const at = Math.max(0, start);
    const bar = SONG[Math.floor(step / 16)];
    const beat = step % 16;
    if (beat === 0) for (const n of bar.pad) {
      // Two detuned voices per note give the slow chorus shimmer
      this.pad(to, n * 0.997, at, SONG_STEP * 17);
      this.pad(to, n * 1.004, at, SONG_STEP * 17);
    }
    if (beat % 4 !== 1) this.tone(to, 'triangle', bar.bass * (beat % 8 === 6 ? 2 : 1), bar.bass * (beat % 8 === 6 ? 2 : 1), at, SONG_STEP * 1.5, 0.3);
    if (beat % 2 === 0) {
      const n = bar.pad[ARP[beat / 2]] * 2;
      this.tone(to, 'triangle', n, n, at, 0.34, 0.085);
      this.tone(to, 'sine', n, n, at + SONG_STEP * 3, 0.3, 0.03);
    }
    if (beat % 8 === 0) this.tone(to, 'sine', 118, 42, at, 0.2, 0.55);
    if (beat % 8 === 4) this.burst(to, 'bandpass', 1900, 1100, 0.7, at, 0.2, 0.17);
    if (beat % 4 === 2) this.burst(to, 'highpass', 7200, 7800, 0.7, at, 0.045, 0.06);
  }

  /** Soft-edged voice for held chords. */
  private pad(to: AudioNode, freq: number, start: number, len: number): void {
    const g = this.graph;
    if (!g) return;
    const t = g.ctx.currentTime + start;
    const o = g.ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = freq;
    const f = g.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(380, t);
    f.frequency.linearRampToValueAtTime(980, t + len * 0.5);
    f.frequency.linearRampToValueAtTime(420, t + len);
    const a = g.ctx.createGain();
    a.gain.setValueAtTime(0, t);
    a.gain.linearRampToValueAtTime(0.036, t + 0.5);
    a.gain.setValueAtTime(0.036, t + len - 0.5);
    a.gain.linearRampToValueAtTime(0, t + len);
    o.connect(f);
    f.connect(a);
    a.connect(to);
    o.start(t);
    o.stop(t + len + 0.02);
  }

  /** Crowd bed with far-off machines paying out, plus the sounds of the player's own table. */
  private updateCasino(g: Graph, s: GameSnapshot, on: boolean, dt: number): void {
    const now = g.ctx.currentTime;
    this.steer(g.floor, on ? 0.075 * (0.8 + 0.2 * Math.sin(now * 0.9) * Math.sin(now * 0.37)) : 0, { gain: 1, pan: 0 });
    if (!on) return;

    this.floorChime -= dt;
    if (this.floorChime <= 0) {
      this.floorChime = 0.7 + Math.random() * 2.4;
      const root = [523, 587, 659, 784, 880][Math.floor(Math.random() * 5)];
      const o = this.out(g, { gain: 0.22, pan: Math.random() * 1.4 - 0.7 }, 1);
      for (let i = 0; i < 4; i++) this.tone(o, 'triangle', root * [1, 1.25, 1.5, 2][i], root * [1, 1.25, 1.5, 2][i], i * 0.07, 0.24, 0.07);
    }
  }

  /** Mechanical voices of the player's own table, fired by the simulation at the exact moment of contact. */
  private casinoSfx(g: Graph, kind: Extract<GameEvent, { type: 'casino_sfx' }>['kind']): void {
    const jitter = 0.96 + Math.random() * 0.08;
    const voice = (len: number, gain = 1): GainNode => this.out(g, { gain, pan: 0 }, len);
    switch (kind) {
      case 'lever_pull': {
        // Ratchet pawls clicking past, the spring winding up, a stop, then the arm flying home
        const o = voice(1);
        for (let i = 0; i < 8; i++) {
          this.burst(o, 'bandpass', 2600 + i * 130, 1500, 5, i * 0.021, 0.018, 0.5);
          this.tone(o, 'square', 340 + i * 22, 240, i * 0.021, 0.016, 0.07);
        }
        this.tone(o, 'sawtooth', 92, 178, 0, 0.18, 0.09);
        this.tone(o, 'triangle', 170, 62, 0.175, 0.13, 0.55);
        this.burst(o, 'lowpass', 1500, 260, 1, 0.175, 0.07, 0.5);
        this.tone(o, 'triangle', 620, 940, 0.22, 0.3, 0.05);
        this.tone(o, 'triangle', 131, 70, 0.35, 0.1, 0.34);
        // Reels winding up behind the glass
        this.burst(o, 'bandpass', 420, 1100, 2.5, 0.3, 0.5, 0.13, 0.12);
        break;
      }
      case 'reel_stop': {
        const o = voice(0.4);
        this.tone(o, 'triangle', 215 * jitter, 74, 0, 0.12, 0.7);
        this.tone(o, 'square', 118 * jitter, 60, 0, 0.05, 0.14);
        this.burst(o, 'bandpass', 2100, 700, 1.6, 0, 0.045, 0.6);
        this.burst(o, 'bandpass', 3400, 2400, 6, 0.052, 0.022, 0.26);
        this.tone(o, 'sine', 1480 * jitter, 1460, 0.01, 0.16, 0.045);
        break;
      }
      case 'coin_drop': {
        // Each coin is a pair of inharmonic partials ringing off the steel tray
        const o = voice(2.1);
        for (let i = 0; i < 24; i++) {
          const at = 0.02 + i * 0.055 + Math.random() * 0.045;
          const f = 2500 + Math.random() * 2300;
          const level = 0.1 * (1 - i / 34);
          this.tone(o, 'sine', f, f * 0.995, at, 0.16, level);
          this.tone(o, 'sine', f * 1.51, f * 1.5, at, 0.09, level * 0.6);
          if (i % 2) this.burst(o, 'highpass', 5200, 6800, 1, at, 0.018, 0.12);
        }
        break;
      }
      case 'chip_place': {
        const o = voice(0.4);
        for (const [at, f, level] of [[0, 2350, 0.3], [0.068, 2820, 0.22]]) {
          this.tone(o, 'triangle', f * jitter, f * 0.82, at, 0.042, level);
          this.tone(o, 'sine', f * 1.72 * jitter, f * 1.6, at, 0.026, level * 0.5);
          this.burst(o, 'bandpass', 4200, 2600, 2, at, 0.02, level * 1.3);
        }
        this.burst(o, 'lowpass', 520, 160, 0.8, 0, 0.06, 0.2);
        break;
      }
      case 'card_slide': {
        const o = voice(0.5);
        this.burst(o, 'bandpass', 1700 * jitter, 4900, 0.8, 0, 0.2, 0.34, 0.05);
        this.burst(o, 'highpass', 6200, 4200, 0.7, 0.03, 0.15, 0.09, 0.03);
        this.burst(o, 'lowpass', 760, 260, 0.8, 0.29, 0.05, 0.3);
        break;
      }
      case 'card_flip': {
        const o = voice(0.5);
        this.burst(o, 'bandpass', 1300, 3600, 1, 0, 0.1, 0.16, 0.05);
        this.burst(o, 'bandpass', 3500 * jitter, 1500, 1.8, 0.1, 0.028, 0.75);
        this.tone(o, 'triangle', 860, 330, 0.1, 0.03, 0.2);
        this.burst(o, 'lowpass', 900, 260, 0.8, 0.34, 0.05, 0.34);
        break;
      }
      case 'wheel_launch': {
        // Ivory running round a wooden track: one low whoosh per orbit, slowing towards the drop
        const o = voice(3.2);
        this.burst(o, 'bandpass', 620, 380, 1.3, 0, 2.7, 0.2, 0.18);
        this.burst(o, 'bandpass', 2600, 1300, 5, 0, 2.3, 0.1, 0.12);
        this.tone(o, 'triangle', 142, 96, 0, 0.16, 0.34);
        for (let at = 0.1, gap = 0.2; at < 2.3; at += gap, gap *= 1.1) this.burst(o, 'bandpass', 900, 520, 2.2, at, gap * 0.9, 0.12, gap * 0.4);
        break;
      }
      case 'ball_tick': {
        const o = voice(0.25);
        this.tone(o, 'triangle', 3300 * jitter, 2500, 0, 0.028, 0.36);
        this.tone(o, 'sine', 5400 * jitter, 5200, 0, 0.06, 0.12);
        this.burst(o, 'highpass', 4600, 3600, 1, 0, 0.012, 0.34);
        break;
      }
      case 'ball_drop': {
        // Rattles between two frets and settles with a hollow knock
        const o = voice(0.7);
        for (const [at, level] of [[0, 0.4], [0.07, 0.24], [0.12, 0.15], [0.155, 0.09]]) {
          this.tone(o, 'triangle', 1650 * jitter, 1050, at, 0.035, level);
          this.burst(o, 'bandpass', 3000, 1900, 2.4, at, 0.018, level);
        }
        this.tone(o, 'sine', 330, 208, 0.16, 0.26, 0.38);
        this.tone(o, 'triangle', 660, 430, 0.16, 0.13, 0.12);
        break;
      }
    }
  }

  /** Quiet rummaging ticks that climb in pitch as the current slot nears its reveal. */
  private updateScan(g: Graph, s: GameSnapshot, dt: number): void {
    const c = s.phase === 'looting' ? s.activeContainer : null;
    const slot = c && !c.allRevealed ? c.slots[c.activeSlotIndex] : undefined;
    if (!slot || slot.revealed) {
      this.scan = 0;
      return;
    }
    this.scan -= dt;
    if (this.scan > 0) return;
    this.scan = 0.15 - slot.revealProgress * 0.06;
    const o = this.out(g, { gain: 1, pan: 0 }, 0.12);
    const f = 900 + slot.revealProgress * 900;
    this.tone(o, 'square', f, f, 0, 0.014, 0.035);
    this.burst(o, 'bandpass', 1200 + Math.random() * 1600, 800, 1.5, 0, 0.05, 0.07, 0.01);
  }

  dispose(): void {
    this.disposed = true;
    const g = this.graph;
    this.graph = null;
    if (!g) return;
    for (const src of g.sources) {
      try {
        src.stop();
      } catch {
        // Already stopped
      }
      src.disconnect();
    }
    g.master.disconnect();
    void g.ctx.close().catch(() => undefined);
  }
}

export function createSoundEngine(): ISoundEngine {
  return new SoundEngine();
}
