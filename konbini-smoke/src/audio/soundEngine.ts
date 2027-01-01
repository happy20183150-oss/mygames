import type { GameEvent, GameSnapshot, PropId, VoiceZone } from '../shared';

type Wave = OscillatorType;

interface ToneOpts {
  type?: Wave;
  gain?: number;
  attack?: number;
  /** Glide target frequency */
  to?: number;
  delay?: number;
  vibrato?: number;
  vibratoHz?: number;
  lowpass?: number;
  bus?: 'sfx' | 'music';
}

interface VoiceRig {
  buzz: OscillatorNode;
  sub: OscillatorNode;
  whistle: OscillatorNode;
  lfo: OscillatorNode;
  lfoDepth: GainNode;
  filter: BiquadFilterNode;
  buzzGain: GainNode;
  subGain: GainNode;
  whistleGain: GainNode;
  out: GainNode;
}

type MusicMode = 'off' | 'chill' | 'battle' | 'panic';

const midi = (n: number): number => 440 * 2 ** ((n - 69) / 12);

/**
 * Original 16-step konbini groove in F major: I – vi – ii – V.
 * Numbers are MIDI notes, 0 is a rest.
 */
const BASS: readonly (readonly number[])[] = [
  [41, 0, 0, 41, 0, 0, 48, 0, 41, 0, 45, 0, 48, 0, 45, 0],
  [38, 0, 0, 38, 0, 0, 45, 0, 38, 0, 41, 0, 45, 0, 41, 0],
  [43, 0, 0, 43, 0, 0, 50, 0, 43, 0, 46, 0, 50, 0, 46, 0],
  [36, 0, 0, 36, 0, 0, 43, 0, 36, 0, 40, 0, 43, 0, 46, 0],
];
const CHORDS: readonly (readonly number[])[] = [
  [65, 69, 72],
  [62, 65, 69],
  [62, 67, 70],
  [60, 64, 70],
];
const LEAD: readonly (readonly number[])[] = [
  [77, 0, 0, 81, 0, 79, 0, 77, 0, 0, 72, 0, 74, 0, 77, 0],
  [74, 0, 0, 77, 0, 0, 81, 0, 79, 0, 77, 0, 0, 0, 74, 0],
  [79, 0, 82, 0, 0, 79, 0, 77, 0, 0, 79, 0, 74, 0, 70, 0],
  [72, 0, 0, 76, 0, 79, 0, 82, 0, 81, 0, 79, 0, 76, 0, 0],
];
const TEMPO: Record<Exclude<MusicMode, 'off'>, number> = { chill: 104, battle: 126, panic: 152 };

/**
 * All sound is synthesised. The context is created lazily inside a user
 * gesture; every method is a safe no-op when Web Audio is unavailable.
 * `dispose` returns the engine to its pristine state, so it survives React
 * StrictMode's mount → unmount → mount cycle.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private voice: VoiceRig | null = null;
  private muted = false;
  private failed = false;
  private mode: MusicMode = 'off';
  private step = 0;
  private nextNoteAt = 0;
  private lastPlayed = new Map<string, number>();
  private scanHot = false;

  /** Must be called from a pointer/key gesture. Safe to call repeatedly. */
  unlock(): void {
    if (this.failed) return;
    if (!this.ctx) {
      try {
        const Ctor: typeof AudioContext | undefined =
          window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctor) {
          this.failed = true;
          return;
        }
        const ctx = new Ctor();
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -16;
        comp.ratio.value = 6;
        const master = ctx.createGain();
        master.gain.value = this.muted ? 0 : 0.8;
        const sfx = ctx.createGain();
        sfx.gain.value = 0.9;
        const music = ctx.createGain();
        music.gain.value = 0.3;
        sfx.connect(master);
        music.connect(master);
        master.connect(comp);
        comp.connect(ctx.destination);
        const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
        this.ctx = ctx;
        this.master = master;
        this.sfxBus = sfx;
        this.musicBus = music;
        this.noise = buf;
      } catch {
        this.failed = true;
        return;
      }
    }
    if (this.ctx.state !== 'running' && this.ctx.state !== 'closed') void this.ctx.resume().catch(() => undefined);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) this.stopVoice();
    if (this.ctx && this.master) {
      const now = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setTargetAtTime(muted ? 0 : 0.8, now, 0.015);
    }
  }

  /** Silences everything while the tab is hidden. */
  suspend(): void {
    this.stopVoice();
    if (this.ctx?.state === 'running') void this.ctx.suspend().catch(() => undefined);
  }

  resume(): void {
    if (this.ctx?.state === 'suspended') void this.ctx.resume().catch(() => undefined);
  }

  dispose(): void {
    this.stopVoice(true);
    const ctx = this.ctx;
    this.ctx = null;
    this.master = null;
    this.sfxBus = null;
    this.musicBus = null;
    this.noise = null;
    this.mode = 'off';
    this.step = 0;
    this.nextNoteAt = 0;
    this.lastPlayed.clear();
    if (ctx && ctx.state !== 'closed') void ctx.close().catch(() => undefined);
  }

  /* --------------------------- per-frame update --------------------------- */

  /** Drives the groove scheduler and the live voice from the latest snapshot. */
  update(snap: GameSnapshot): void {
    // Read mute straight from the snapshot so it never waits on a React commit.
    if (snap.save.muted !== this.muted) this.setMuted(snap.save.muted);
    if (!this.ctx || this.muted || this.ctx.state !== 'running') {
      if (this.voice) this.stopVoice();
      this.nextNoteAt = 0;
      return;
    }
    const b = snap.battle;
    const live = snap.phase === 'battle' && b !== null && !b.paused && b.subPhase === 'minigame';
    const mg = live ? b.activeMinigame : null;

    if (mg?.kind === 'voice') this.driveVoice(mg.pitch, mg.zone, mg.isHolding);
    else if (this.voice) this.stopVoice();

    // Radar blip each time the scan crosses into the dodge window.
    const hot = mg?.kind === 'gaze' && mg.cooldownMs <= 0 && mg.scanPos >= mg.weakSpotStart && mg.scanPos <= mg.weakSpotEnd;
    if (hot && !this.scanHot) this.gazePing();
    this.scanHot = hot;

    let mode: MusicMode = 'chill';
    if (snap.phase === 'battle' && b) {
      if (b.paused || b.subPhase === 'outro') mode = 'off';
      else mode = b.suspicion >= 70 || mg?.kind === 'touchpanel' ? 'panic' : 'battle';
    } else if (snap.phase === 'result') mode = 'off';
    this.runMusic(mode, mg?.kind === 'voice');
  }

  private runMusic(mode: MusicMode, duck: boolean): void {
    const ctx = this.ctx;
    const bus = this.musicBus;
    if (!ctx || !bus) return;
    bus.gain.setTargetAtTime(duck ? 0.12 : mode === 'chill' ? 0.24 : 0.32, ctx.currentTime, 0.08);
    if (mode === 'off') {
      this.mode = 'off';
      this.nextNoteAt = 0;
      return;
    }
    if (this.mode === 'off') this.step = 0;
    this.mode = mode;
    if (this.nextNoteAt < ctx.currentTime - 0.25) this.nextNoteAt = ctx.currentTime + 0.04;
    const len = 60 / TEMPO[mode] / 4;
    while (this.nextNoteAt < ctx.currentTime + 0.13) {
      this.playStep(this.step, this.nextNoteAt - ctx.currentTime, mode, len);
      this.nextNoteAt += len * (this.step % 2 === 0 ? 1.12 : 0.88);
      this.step = (this.step + 1) % 128;
    }
  }

  private playStep(step: number, delay: number, mode: Exclude<MusicMode, 'off'>, len: number): void {
    const bar = Math.floor(step / 16) % 4;
    const i = step % 16;
    const second = step >= 64;
    const up = mode === 'panic' ? 1 : 0;
    const m = { bus: 'music' as const, delay };
    const bass = BASS[bar]![i]!;
    if (bass) this.tone(midi(bass + up), len * 1.7, { ...m, type: 'triangle', gain: 0.62 });
    if (mode === 'panic' && !bass && i % 2 === 0) this.tone(midi(BASS[bar]![0]! + 12 + up), len * 0.7, { ...m, type: 'square', gain: 0.1, lowpass: 900 });
    if (i % 8 === 4 || i % 8 === 7) {
      for (const n of CHORDS[bar]!) this.tone(midi(n + up), len * 1.1, { ...m, type: 'triangle', gain: 0.15 });
    }
    const lead = LEAD[bar]![i]!;
    if (lead && (mode !== 'chill' || !second)) {
      // toy-marimba: sine body plus a short octave click
      this.tone(midi(lead + up), len * 2.4, { ...m, type: 'sine', gain: 0.32 });
      this.tone(midi(lead + 12 + up), len * 0.5, { ...m, type: 'triangle', gain: 0.1 });
    }
    if (mode !== 'chill') {
      if (i % 4 === 0) this.tone(150, 0.13, { ...m, to: 46, gain: 0.7 });
      if (i % 8 === 4) this.hiss(0.09, { ...m, freq: 1900, gain: 0.3 });
    }
    if (i % (mode === 'panic' ? 1 : 2) === 0) this.hiss(0.028, { ...m, freq: 7600, gain: i % 4 === 2 ? 0.17 : 0.09 });
  }

  /* ----------------------------- live voice ----------------------------- */

  private driveVoice(pitch: number, zone: VoiceZone, holding: boolean): void {
    const ctx = this.ctx;
    const bus = this.sfxBus;
    if (!ctx || !bus) return;
    const v = this.voice ?? this.buildVoice(ctx, bus);
    this.voice = v;
    const now = ctx.currentTime;
    const p = Math.min(1, Math.max(0, pitch));
    // 0 → 52Hz growl, .5 → 118Hz baritone, 1 → 1040Hz squeak
    const f = p < 0.5 ? 52 * (118 / 52) ** (p / 0.5) : 118 * (1040 / 118) ** ((p - 0.5) / 0.5);
    const set = (param: AudioParam, value: number, tc = 0.03): void => {
      param.setTargetAtTime(value, now, tc);
    };
    set(v.buzz.frequency, zone === 'falsetto' ? f / 2 : f);
    set(v.sub.frequency, zone === 'demon' ? f * 0.503 : f * 1.003);
    set(v.whistle.frequency, f);
    set(v.lfo.frequency, zone === 'falsetto' ? 11 : zone === 'dandy' ? 5 : 23);
    set(v.lfoDepth.gain, zone === 'falsetto' ? f * 0.09 : zone === 'dandy' ? f * 0.013 : f * 0.16);
    set(v.filter.frequency, zone === 'falsetto' ? 2600 : zone === 'dandy' ? 620 : 420);
    set(v.filter.Q, zone === 'demon' ? 7 : zone === 'dandy' ? 3 : 1);
    set(v.buzzGain.gain, zone === 'falsetto' ? 0.05 : zone === 'dandy' ? 0.42 : 0.75);
    set(v.subGain.gain, zone === 'falsetto' ? 0 : zone === 'dandy' ? 0.5 : 0.6);
    set(v.whistleGain.gain, zone === 'falsetto' ? 0.32 : 0);
    // Dead-man switch: if frames stop arriving the voice fades out by itself.
    v.out.gain.cancelScheduledValues(now);
    v.out.gain.setTargetAtTime(holding ? 0.3 : 0.24, now, 0.03);
    v.out.gain.setTargetAtTime(0, now + 0.3, 0.05);
  }

  private buildVoice(ctx: AudioContext, bus: GainNode): VoiceRig {
    const osc = (type: Wave, freq: number): OscillatorNode => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = freq;
      return o;
    };
    const gain = (v: number): GainNode => {
      const g = ctx.createGain();
      g.gain.value = v;
      return g;
    };
    const rig: VoiceRig = {
      buzz: osc('sawtooth', 118),
      sub: osc('triangle', 118),
      whistle: osc('sine', 700),
      lfo: osc('sine', 5),
      lfoDepth: gain(0),
      filter: ctx.createBiquadFilter(),
      buzzGain: gain(0),
      subGain: gain(0),
      whistleGain: gain(0),
      out: gain(0),
    };
    rig.filter.type = 'lowpass';
    rig.lfo.connect(rig.lfoDepth);
    rig.lfoDepth.connect(rig.buzz.frequency);
    rig.lfoDepth.connect(rig.whistle.frequency);
    rig.buzz.connect(rig.buzzGain).connect(rig.filter);
    rig.sub.connect(rig.subGain).connect(rig.filter);
    rig.filter.connect(rig.out);
    rig.whistle.connect(rig.whistleGain).connect(rig.out);
    rig.out.connect(bus);
    for (const o of [rig.buzz, rig.sub, rig.whistle, rig.lfo]) o.start();
    return rig;
  }

  /** Always leaves zero running voice oscillators. */
  stopVoice(immediate = false): void {
    const v = this.voice;
    this.voice = null;
    if (!v) return;
    const oscs = [v.buzz, v.sub, v.whistle, v.lfo];
    const cleanup = (): void => {
      for (const o of oscs) o.disconnect();
      for (const n of [v.lfoDepth, v.buzzGain, v.subGain, v.whistleGain, v.filter, v.out]) n.disconnect();
    };
    try {
      const now = this.ctx?.currentTime ?? 0;
      if (immediate || !this.ctx) {
        for (const o of oscs) o.stop();
        cleanup();
        return;
      }
      v.out.gain.cancelScheduledValues(now);
      v.out.gain.setTargetAtTime(0, now, 0.018);
      v.buzz.onended = cleanup;
      for (const o of oscs) o.stop(now + 0.12);
    } catch {
      cleanup();
    }
  }

  /* ----------------------------- primitives ----------------------------- */

  private tone(freq: number, dur: number, o: ToneOpts = {}): void {
    const ctx = this.ctx;
    const bus = o.bus === 'music' ? this.musicBus : this.sfxBus;
    if (!ctx || !bus || this.muted) return;
    const t0 = ctx.currentTime + Math.max(0, o.delay ?? 0);
    const peak = o.gain ?? 0.3;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = o.type ?? 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.to), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(peak, t0 + (o.attack ?? 0.006));
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + Math.max(dur, 0.03));
    const nodes: AudioNode[] = [osc, g];
    if (o.lowpass) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = o.lowpass;
      osc.connect(f).connect(g);
      nodes.push(f);
    } else osc.connect(g);
    g.connect(bus);
    const end = t0 + dur + 0.03;
    if (o.vibrato) {
      const lfo = ctx.createOscillator();
      const depth = ctx.createGain();
      lfo.frequency.value = o.vibratoHz ?? 7;
      depth.gain.value = o.vibrato;
      lfo.connect(depth).connect(osc.frequency);
      lfo.start(t0);
      lfo.stop(end);
      nodes.push(lfo, depth);
    }
    osc.onended = () => nodes.forEach((n) => n.disconnect());
    osc.start(t0);
    osc.stop(end);
  }

  private hiss(
    dur: number,
    o: { freq: number; to?: number; gain: number; q?: number; delay?: number; bus?: 'sfx' | 'music'; type?: BiquadFilterType },
  ): void {
    const ctx = this.ctx;
    const bus = o.bus === 'music' ? this.musicBus : this.sfxBus;
    if (!ctx || !bus || !this.noise || this.muted) return;
    const t0 = ctx.currentTime + Math.max(0, o.delay ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = o.type ?? 'bandpass';
    f.Q.value = o.q ?? 0.9;
    f.frequency.setValueAtTime(o.freq, t0);
    if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, t0 + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(o.gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
    src.connect(f).connect(g).connect(bus);
    src.onended = () => [src, f, g].forEach((n) => n.disconnect());
    src.start(t0, Math.random() * 0.5);
    src.stop(t0 + dur + 0.02);
  }

  private arp(notes: readonly number[], gap: number, dur: number, o: ToneOpts = {}): void {
    notes.forEach((n, i) => {
      if (n) this.tone(midi(n), dur, { ...o, delay: (o.delay ?? 0) + i * gap });
    });
  }

  /** Guards rapid-fire events from stacking into noise. */
  private ready(key: string, ms: number): boolean {
    const now = performance.now();
    if (now - (this.lastPlayed.get(key) ?? -1e9) < ms) return false;
    this.lastPlayed.set(key, now);
    return true;
  }

  /* --------------------------------- UI --------------------------------- */

  ui(kind: 'tap' | 'confirm' | 'equip' | 'deny' | 'pause'): void {
    if (kind === 'tap') this.tone(880, 0.06, { type: 'triangle', gain: 0.2, to: 1100 });
    else if (kind === 'confirm') this.arp([72, 77, 84], 0.06, 0.16, { type: 'triangle', gain: 0.26 });
    else if (kind === 'equip') {
      this.hiss(0.1, { freq: 900, to: 3400, gain: 0.24 });
      this.arp([76, 83], 0.07, 0.15, { type: 'triangle', gain: 0.24 });
    } else if (kind === 'deny') this.arp([58, 52], 0.09, 0.13, { type: 'square', gain: 0.1, lowpass: 1200 });
    else this.arp([76, 69], 0.08, 0.13, { type: 'triangle', gain: 0.22 });
  }

  /** Playful four-note door chime (original melody). */
  chime(delay = 0): void {
    [81, 77, 84, 79].forEach((n, i) => {
      const o = { delay: delay + i * 0.19 };
      this.tone(midi(n), 0.62, { ...o, gain: 0.26 });
      this.tone(midi(n) * 2.76, 0.2, { ...o, gain: 0.05 });
      this.tone(midi(n - 12), 0.4, { ...o, type: 'triangle', gain: 0.08 });
    });
  }

  private slideWhistle(from: number, to: number, dur: number): void {
    this.tone(from, dur, { to, gain: 0.26, attack: 0.03, vibrato: from * 0.03, vibratoHz: 13 });
    this.hiss(dur * 0.8, { freq: from * 1.5, to: to * 1.5, gain: 0.05, q: 3 });
  }

  /** ドンッ！ */
  private dramatic(delay = 0): void {
    this.tone(120, 0.6, { to: 38, gain: 0.75, delay });
    this.hiss(0.2, { freq: 260, gain: 0.5, delay, type: 'lowpass' });
    for (const n of [50, 53, 56, 62]) this.tone(midi(n), 0.75, { type: 'sawtooth', gain: 0.09, lowpass: 1500, delay });
  }

  private gadget(prop: PropId): void {
    this.arp([65, 69, 72, 77], 0.07, 0.2, { type: 'square', gain: 0.11, lowpass: 2600 });
    for (const n of [77, 81, 84]) this.tone(midi(n), 0.7, { type: 'sawtooth', gain: 0.08, lowpass: 3000, delay: 0.29 });
    const d = 0.32;
    if (prop === 'fake-car-keys') {
      for (let i = 0; i < 7; i += 1) this.tone(3100 + ((i * 733) % 1700), 0.09, { gain: 0.09, delay: d + i * 0.045 });
    } else if (prop === 'nikkei-newspaper') {
      for (let i = 0; i < 3; i += 1) this.hiss(0.09, { freq: 2600 + i * 700, gain: 0.4, delay: d + i * 0.08 });
    } else if (prop === 'voice-lozenge') {
      this.tone(420, 0.55, { to: 2600, type: 'triangle', gain: 0.2, delay: d });
      this.hiss(0.5, { freq: 1800, to: 7000, gain: 0.2, delay: d });
    } else if (prop === 'fake-id-sketch') {
      this.arp([84, 89, 96], 0.05, 0.3, { type: 'triangle', gain: 0.2, delay: d });
    } else {
      this.hiss(0.09, { freq: 3800, gain: 0.45, delay: d });
      this.hiss(0.5, { freq: 700, to: 1500, gain: 0.22, q: 5, delay: d + 0.15 });
    }
  }

  private fanfare(): void {
    // cash register: clack, drawer, bell
    this.hiss(0.05, { freq: 2200, gain: 0.5 });
    this.hiss(0.16, { freq: 700, to: 1800, gain: 0.3, delay: 0.07 });
    for (const f of [2093, 2637, 4186]) this.tone(f, 0.95, { gain: 0.14, delay: 0.17 });
    this.arp([72, 72, 72, 77, 0, 76, 77, 81], 0.115, 0.24, { type: 'square', gain: 0.12, lowpass: 3200, delay: 0.42 });
    for (const n of [65, 69, 72, 77, 81]) this.tone(midi(n), 1.1, { type: 'triangle', gain: 0.13, delay: 1.36 });
  }

  /** Wah… wah… wah… waaaaah. */
  private sadTrombone(): void {
    [58, 57, 56].forEach((n, i) => {
      this.tone(midi(n), 0.32, { type: 'sawtooth', gain: 0.24, lowpass: 900, attack: 0.05, delay: i * 0.36 });
    });
    this.tone(midi(55), 1.25, { type: 'sawtooth', gain: 0.27, lowpass: 800, attack: 0.05, to: midi(51), vibrato: 9, vibratoHz: 6, delay: 1.08 });
  }

  /* ------------------------------- events ------------------------------- */

  play(ev: GameEvent): void {
    if (!this.ctx || this.muted) return;
    switch (ev.type) {
      case 'door_chime':
        this.hiss(0.45, { freq: 320, to: 900, gain: 0.13 });
        this.chime(0.08);
        break;
      case 'wave_start':
        this.arp([65, 72, 77], 0.075, 0.18, { type: 'square', gain: 0.12, lowpass: 2600 });
        this.tone(180, 0.2, { to: 60, gain: 0.45, delay: 0.22 });
        break;
      case 'mustache_peel_warn':
        if (this.ready('peel', 700)) this.slideWhistle(620, 1500, 0.34);
        break;
      case 'mustache_fixed':
        this.hiss(0.07, { freq: 1500, gain: 0.75 });
        this.tone(230, 0.1, { to: 90, gain: 0.55 });
        this.tone(1250, 0.12, { gain: 0.14, delay: 0.06 });
        break;
      case 'brother_sneeze':
        this.slideWhistle(520, 1050, 0.17);
        this.hiss(0.38, { freq: 2400, to: 500, gain: 0.95, delay: 0.17 });
        this.tone(320, 0.24, { type: 'sawtooth', to: 95, gain: 0.32, lowpass: 1300, delay: 0.17 });
        break;
      case 'voice_crack':
        if (this.ready('crack', 420)) this.tone(880, 0.2, { type: 'triangle', to: 2300, gain: 0.24, vibrato: 130, vibratoHz: 26 });
        break;
      case 'voice_demon':
        if (this.ready('demon', 520)) this.tone(74, 0.42, { type: 'sawtooth', to: 40, gain: 0.42, lowpass: 480, vibrato: 14, vibratoHz: 25 });
        break;
      case 'voice_dandy_hit':
        if (this.ready('dandy', 380)) this.arp([72, 76, 79], 0.045, 0.2, { type: 'triangle', gain: 0.16 });
        break;
      case 'interrogation_result':
        if (ev.outcome === 'dandy') {
          this.dramatic();
          this.arp([77, 84], 0.09, 0.3, { type: 'triangle', gain: 0.22, delay: 0.24 });
        } else if (ev.outcome === 'safe') this.arp([72, 74], 0.1, 0.17, { type: 'triangle', gain: 0.25 });
        else if (ev.outcome === 'bluff_win') {
          this.dramatic();
          this.arp([77, 81, 84, 89, 93], 0.055, 0.22, { type: 'square', gain: 0.11, lowpass: 4000, delay: 0.2 });
        } else if (ev.outcome === 'timeout') {
          this.tone(988, 0.9, { gain: 0.24 });
          this.tone(988 * 2.7, 0.35, { gain: 0.05 });
        } else {
          this.dramatic();
          this.arp([57, 53, 49], 0.13, 0.22, { type: 'sawtooth', gain: 0.18, lowpass: 1200, delay: 0.18 });
        }
        break;
      case 'gaze_result':
        if (ev.judgment === 'perfect') this.arp([84, 88, 91, 96], 0.05, 0.34, { gain: 0.24 });
        else if (ev.judgment === 'good') {
          // コホン
          this.hiss(0.07, { freq: 620, gain: 0.6, q: 2 });
          this.hiss(0.1, { freq: 480, gain: 0.7, q: 2, delay: 0.13 });
          this.tone(1046, 0.18, { type: 'triangle', gain: 0.2, delay: 0.17 });
        } else {
          this.tone(1500, 0.3, { type: 'sawtooth', to: 180, gain: 0.2, lowpass: 3200 });
          this.arp([50, 50], 0.12, 0.12, { type: 'square', gain: 0.16, lowpass: 900, delay: 0.12 });
        }
        break;
      case 'touchpanel_step_hit':
        this.arp([88, 93], 0.075, 0.2, { type: 'square', gain: 0.13 });
        this.tone(200, 0.09, { to: 90, gain: 0.4 });
        break;
      case 'touchpanel_decoy_hit':
        this.tone(138, 0.2, { type: 'square', gain: 0.24, lowpass: 1500 });
        this.tone(131, 0.42, { type: 'square', gain: 0.26, lowpass: 1500, delay: 0.24 });
        break;
      case 'touchpanel_dodge':
        // boing
        if (this.ready('dodge', 170)) this.tone(250, 0.17, { to: 660, gain: 0.24, vibrato: 60, vibratoHz: 24 });
        break;
      case 'gadget_activated':
        this.gadget(ev.propId);
        break;
      case 'suspicion_danger':
        if (this.ready('danger', 2600)) {
          this.dramatic();
          for (let i = 0; i < 3; i += 1) this.tone(784, 0.12, { type: 'square', to: 620, gain: 0.13, delay: 0.35 + i * 0.19 });
        }
        break;
      case 'wave_cleared':
        this.arp([77, 81, 84, 89], 0.07, 0.26, { type: 'triangle', gain: 0.26 });
        break;
      case 'battle_finished':
        this.stopVoice();
        this.mode = 'off';
        if (ev.victory) this.fanfare();
        else {
          this.dramatic();
          this.sadTrombone();
        }
        break;
    }
  }

  private gazePing(): void {
    if (this.ready('ping', 150)) this.tone(1568, 0.09, { gain: 0.16 });
  }
}
