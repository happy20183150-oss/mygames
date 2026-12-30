import type { ActId, GameEvent, GamePhase, GameSnapshot, StageId } from '../shared';

/**
 * Kawaii future-bass synth. Everything is generated with Web Audio at runtime.
 * Every public method is safe to call before unlock and in browsers with no
 * audio device at all: failures mute the synth, they never reach the game.
 */

export type UiSound =
  | 'boop' | 'back' | 'start' | 'pick' | 'reroll' | 'buy' | 'claim' | 'deny' | 'tick' | 'lock'
  | 'reach' | 'miss' | 'jackpot1' | 'jackpot3' | 'jackpot5';

const BPM = 136;
const STEP = 60 / BPM / 4;
const LOOKAHEAD = 0.14;
const mtof = (m: number): number => 440 * 2 ** ((m - 69) / 12);

// Royal-road changes, then a ii-V-I that lands softly back home.
const CHORDS: ReadonlyArray<{ root: number; notes: readonly number[] }> = [
  { root: 41, notes: [57, 60, 64, 67] },
  { root: 43, notes: [55, 59, 62, 65] },
  { root: 40, notes: [55, 59, 62, 64] },
  { root: 45, notes: [55, 60, 64, 67] },
  { root: 38, notes: [57, 60, 62, 65] },
  { root: 43, notes: [55, 59, 62, 65] },
  { root: 36, notes: [55, 59, 62, 64] },
  { root: 36, notes: [55, 57, 60, 64] },
];

// One entry per eighth note, 0 = rest.
const MELODY: ReadonlyArray<ReadonlyArray<readonly number[]>> = [
  [
    [81, 84, 0, 81, 79, 0, 76, 79],
    [83, 0, 79, 81, 83, 0, 86, 0],
    [79, 83, 0, 79, 76, 0, 74, 76],
    [76, 0, 81, 79, 76, 0, 72, 74],
    [77, 81, 0, 77, 81, 84, 0, 81],
    [83, 0, 81, 79, 0, 74, 79, 0],
    [76, 79, 84, 0, 83, 79, 76, 0],
    [84, 0, 0, 79, 88, 0, 84, 0],
  ],
  [
    [84, 0, 84, 81, 0, 84, 86, 88],
    [86, 0, 83, 0, 79, 83, 86, 0],
    [88, 0, 86, 83, 0, 79, 83, 0],
    [84, 0, 81, 0, 76, 81, 84, 0],
    [81, 84, 0, 86, 84, 0, 81, 77],
    [79, 83, 0, 86, 83, 0, 79, 0],
    [84, 0, 88, 0, 91, 88, 84, 0],
    [84, 0, 79, 0, 84, 0, 0, 0],
  ],
];

const STAB_STEPS = new Set([0, 3, 6, 10, 12]);
const ACT_KEY: Record<ActId, number> = { 0: 0, 1: 2, 2: 3 };
/** Each world hums the same tune from a different shelf of the keyboard. */
const STAGE_KEY: Record<StageId, number> = { parfait_promenade: 0, matcha_garden: -2, choco_volcano: 1, galaxy_patisserie: 3 };
const PENTA = [0, 2, 4, 7, 9];

interface ToneOptions {
  type?: OscillatorType;
  gain?: number;
  attack?: number;
  decay?: number;
  /** Glide target in Hz. */
  to?: number;
  glide?: number;
  cutoff?: number;
  detune?: number;
  pan?: number;
  send?: number;
  bus?: GainNode;
}

type AudioContextCtor = new (options?: AudioContextOptions) => AudioContext;

export class KawaiiSynth {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private music!: GainNode;
  private musicTone!: BiquadFilterNode;
  private duck!: GainNode;
  private sfx!: GainNode;
  private echo!: GainNode;
  private noise!: AudioBuffer;
  private muted = false;
  private dead = false;
  private step = 0;
  private nextTime = 0;
  private key = 0;
  private phase: GamePhase = 'title';
  private act: ActId = 0;
  private stage: StageId = 'parfait_promenade';
  private fever = false;
  private boss = false;
  private voices = 0;
  private last: Record<string, number> = {};
  private pickupQueue = 0;
  private pickupAt = 0;

  /** Call from any user gesture. Idempotent. */
  unlock(): void {
    this.safe(() => {
      if (!this.ctx) this.build();
      if (this.ctx && this.ctx.state !== 'running') void this.ctx.resume().catch(() => undefined);
    });
  }

  suspend(): void {
    this.safe(() => {
      if (this.ctx?.state === 'running') void this.ctx.suspend().catch(() => undefined);
    });
  }

  resume(): void {
    this.safe(() => {
      if (this.ctx && this.ctx.state !== 'running') void this.ctx.resume().catch(() => undefined);
    });
  }

  dispose(): void {
    this.safe(() => {
      void this.ctx?.close().catch(() => undefined);
      this.ctx = null;
    });
  }

  setMuted(muted: boolean): void {
    if (muted === this.muted) return;
    this.muted = muted;
    this.safe(() => {
      if (this.ctx) this.master.gain.setTargetAtTime(muted ? 0 : 0.82, this.ctx.currentTime, 0.03);
    });
  }

  private safe(fn: () => void): void {
    if (this.dead) return;
    try {
      fn();
    } catch {
      this.dead = true;
    }
  }

  private build(): void {
    const scope = window as unknown as { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor };
    const Ctor = scope.AudioContext ?? scope.webkitAudioContext;
    if (!Ctor) {
      this.dead = true;
      return;
    }
    const c = new Ctor({ latencyHint: 'interactive' });
    const limiter = c.createDynamicsCompressor();
    limiter.threshold.value = -13;
    limiter.knee.value = 14;
    limiter.ratio.value = 7;
    limiter.attack.value = 0.004;
    limiter.release.value = 0.16;
    this.master = c.createGain();
    this.master.gain.value = this.muted ? 0 : 0.82;
    this.master.connect(limiter);
    limiter.connect(c.destination);

    this.musicTone = c.createBiquadFilter();
    this.musicTone.type = 'lowpass';
    this.musicTone.frequency.value = 9000;
    this.musicTone.connect(this.master);
    this.music = c.createGain();
    this.music.gain.value = 0.5;
    this.music.connect(this.musicTone);
    // Only harmony is side-chained; drums and bells stay steady above it.
    this.duck = c.createGain();
    this.duck.connect(this.music);
    this.sfx = c.createGain();
    this.sfx.gain.value = 0.8;
    this.sfx.connect(this.master);

    // Dotted-eighth shimmer echo, darkened on every repeat
    this.echo = c.createGain();
    this.echo.gain.value = 0.55;
    const delay = c.createDelay(1);
    delay.delayTime.value = STEP * 3;
    const feedback = c.createGain();
    feedback.gain.value = 0.36;
    const tone = c.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 3600;
    this.echo.connect(delay);
    delay.connect(tone);
    tone.connect(feedback);
    feedback.connect(delay);
    tone.connect(this.master);

    const len = Math.floor(c.sampleRate * 0.6);
    this.noise = c.createBuffer(1, len, c.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    this.ctx = c;
    this.nextTime = c.currentTime + 0.08;
  }

  // --- voices ---------------------------------------------------------------

  private tone(freq: number, at: number, o: ToneOptions = {}): void {
    const c = this.ctx;
    if (!c || this.voices > 64) return;
    const t = Math.max(at, c.currentTime);
    const attack = o.attack ?? 0.004;
    const decay = o.decay ?? 0.2;
    const osc = c.createOscillator();
    osc.type = o.type ?? 'triangle';
    osc.frequency.setValueAtTime(freq, t);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.to), t + (o.glide ?? decay));
    if (o.detune) osc.detune.value = o.detune;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(o.gain ?? 0.2, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    let tail: AudioNode = osc;
    if (o.cutoff) {
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = o.cutoff;
      f.Q.value = 0.8;
      tail.connect(f);
      tail = f;
    }
    tail.connect(g);
    let out: AudioNode = g;
    if (o.pan && typeof c.createStereoPanner === 'function') {
      const p = c.createStereoPanner();
      p.pan.value = o.pan;
      g.connect(p);
      out = p;
    }
    out.connect(o.bus ?? this.sfx);
    if (o.send) {
      const s = c.createGain();
      s.gain.value = o.send;
      out.connect(s);
      s.connect(this.echo);
    }
    this.voices++;
    osc.onended = () => {
      this.voices--;
      out.disconnect();
    };
    osc.start(t);
    osc.stop(t + attack + decay + 0.03);
  }

  private hiss(at: number, decay: number, gain: number, type: BiquadFilterType, freq: number, bus = this.sfx, to?: number): void {
    const c = this.ctx;
    if (!c || this.voices > 64) return;
    const t = Math.max(at, c.currentTime);
    const src = c.createBufferSource();
    src.buffer = this.noise;
    src.loop = decay > 0.5;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (to) f.frequency.exponentialRampToValueAtTime(to, t + decay);
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    src.connect(f);
    f.connect(g);
    g.connect(bus);
    this.voices++;
    src.onended = () => {
      this.voices--;
      g.disconnect();
    };
    src.start(t, Math.random() * 0.05);
    src.stop(t + decay + 0.02);
  }

  /** Glassy two-partial bell: the voice of everything sparkly. */
  private bell(midi: number, at: number, gain: number, decay = 0.5, bus?: GainNode, send = 0.35, pan = 0): void {
    const f = mtof(midi);
    this.tone(f, at, { type: 'sine', gain, decay, bus, send, pan });
    this.tone(f * 2.004, at, { type: 'triangle', gain: gain * 0.3, decay: decay * 0.5, bus, pan });
    this.tone(f * 5.02, at, { type: 'sine', gain: gain * 0.1, decay: decay * 0.16, bus, pan });
  }

  private kick(at: number, gain: number): void {
    this.tone(150, at, { type: 'sine', to: 46, glide: 0.09, decay: 0.2, gain, bus: this.music });
    this.duck.gain.cancelScheduledValues(at);
    this.duck.gain.setValueAtTime(0.36, at);
    this.duck.gain.linearRampToValueAtTime(1, at + STEP * 2.7);
  }

  private clap(at: number, gain: number): void {
    for (const d of [0, 0.011, 0.023]) this.hiss(at + d, d === 0.023 ? 0.13 : 0.02, gain, 'bandpass', 1900, this.music);
  }

  // --- sequencer ----------------------------------------------------------

  update(snap: Readonly<GameSnapshot>): void {
    this.setMuted(snap.save.soundMuted);
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    this.safe(() => {
      const now = c.currentTime;
      if (snap.phase !== this.phase) {
        this.phase = snap.phase;
        const modal = snap.phase === 'levelup' || snap.phase === 'chest' || snap.phase === 'paused';
        const over = snap.phase === 'gameover';
        this.musicTone.frequency.setTargetAtTime(modal ? 1100 : over ? 620 : 9000, now, 0.1);
        this.music.gain.setTargetAtTime(modal ? 0.36 : over ? 0.24 : 0.5, now, 0.12);
        if (snap.phase === 'gameover') this.gameOver(now);
        if (snap.phase === 'victory') this.fanfare(now, 0.9);
      }
      this.act = snap.actId;
      this.stage = snap.stageId;
      this.fever = snap.fever.active;
      this.boss = snap.boss !== null;
      if (this.nextTime < now - 0.2) this.nextTime = now + 0.03;
      while (this.nextTime < now + LOOKAHEAD) {
        if (!this.muted) this.playStep(this.step, this.nextTime);
        // A touch of swing keeps the 16ths bouncy instead of mechanical.
        this.nextTime += STEP * (this.step % 2 === 0 ? 1.07 : 0.93);
        this.step = (this.step + 1) % 256;
      }
      if (this.pickupQueue > 0 && now > this.pickupAt + 0.25) this.pickupQueue = 0;
    });
  }

  private playStep(step: number, at: number): void {
    const s16 = step % 16;
    const barIndex = Math.floor(step / 16);
    const bar = barIndex % 8;
    if (s16 === 0) this.key = STAGE_KEY[this.stage] + (this.phase === 'title' ? 0 : ACT_KEY[this.act]);
    const section = barIndex >= 8 ? 1 : 0;
    const chord = CHORDS[bar];
    const k = this.key;
    const calm = this.phase === 'title' || this.phase === 'gameover';
    const drive = this.fever || this.boss;

    // Drums
    if (s16 % 4 === 0 && (!calm || s16 % 8 === 0)) this.kick(at, calm ? 0.36 : 0.62);
    if (!calm && s16 % 8 === 4) this.clap(at, 0.17);
    if (!calm && s16 % 4 === 2) this.hiss(at, 0.05, 0.085, 'highpass', 7600, this.music);
    if (!calm && (drive || bar === 7) && s16 % 2 === 1) this.hiss(at, 0.025, 0.04, 'highpass', 9000, this.music);
    if (calm && s16 % 8 === 4) this.hiss(at, 0.07, 0.05, 'highpass', 6200, this.music);

    // Warm detuned stabs
    if (STAB_STEPS.has(s16) && !(calm && s16 % 6 === 0 && s16 > 0)) {
      const long = s16 === 0 || s16 === 10;
      chord.notes.forEach((n, i) => {
        const f = mtof(n + k);
        this.tone(f, at, {
          type: i % 2 ? 'triangle' : 'square', gain: i % 2 ? 0.075 : 0.034, decay: long ? 0.32 : 0.16, attack: 0.007,
          cutoff: calm ? 1300 : 2300, detune: i % 2 ? 7 : -7, pan: (i - 1.5) * 0.3, bus: this.duck,
        });
      });
    }

    // Bouncy octave bass
    const bassHit = s16 === 0 || s16 === 3 || s16 === 6 || s16 === 8 || s16 === 11 || s16 === 14;
    if (bassHit) {
      const up = s16 === 3 || s16 === 11 || s16 === 14;
      this.tone(mtof(chord.root + k + (up ? 12 : 0)), at, {
        type: 'triangle', gain: calm ? 0.17 : 0.27, decay: up ? 0.11 : 0.19, bus: this.music, cutoff: 900,
      });
    }

    // Boss: a galloping filtered pulse underneath everything
    if (this.boss && !calm && s16 % 4 !== 1) {
      this.tone(mtof(chord.root + k - (chord.root > 42 ? 12 : 0)), at, {
        type: 'sawtooth', gain: 0.15, decay: 0.1, cutoff: 320 + (s16 % 4) * 170, bus: this.duck,
      });
      if (s16 === 0 && bar % 2 === 0) this.tone(mtof(chord.root + k + 24), at, { type: 'sawtooth', gain: 0.03, decay: 0.8, attack: 0.1, cutoff: 1500, bus: this.duck, send: 0.3 });
    }

    // Bell melody
    if (s16 % 2 === 0) {
      const n = MELODY[section][bar][s16 / 2];
      if (n) this.bell(n + k, at, this.boss ? 0.06 : calm ? 0.085 : 0.095, 0.36, this.music, 0.28, 0.1);
    }

    // FEVER: sixteenth-note stardust climbing two octaves
    if (this.fever) {
      const notes = chord.notes;
      const i = step % 8;
      const midi = notes[i % 4] + 24 + (i > 3 ? 12 : 0) + k;
      this.tone(mtof(midi), at, { type: 'triangle', gain: 0.075, decay: 0.13, send: 0.4, pan: i % 2 ? 0.55 : -0.55, bus: this.music });
      if (s16 % 4 === 0) this.tone(mtof(notes[3] + 36 + k), at, { type: 'sine', gain: 0.035, decay: 0.3, send: 0.6, bus: this.music });
    }
  }

  // --- sound effects ---------------------------------------------------------

  private gate(name: string, gap: number): boolean {
    const now = this.ctx?.currentTime ?? 0;
    if (now - (this.last[name] ?? -9) < gap) return false;
    this.last[name] = now;
    return true;
  }

  private arp(notes: readonly number[], at: number, gap: number, gain: number, decay = 0.5): void {
    notes.forEach((n, i) => this.bell(n, at + i * gap, gain, decay, undefined, 0.4, ((i % 3) - 1) * 0.3));
  }

  private chord(notes: readonly number[], at: number, gain: number, decay: number): void {
    notes.forEach((n, i) => {
      this.tone(mtof(n), at, { type: 'square', gain: gain * 0.42, decay, cutoff: 2600, detune: i % 2 ? 6 : -6, send: 0.25, pan: (i / Math.max(1, notes.length - 1) - 0.5) * 0.7 });
      this.tone(mtof(n), at, { type: 'triangle', gain, decay: decay * 1.15 });
    });
  }

  private fanfare(at: number, gain: number): void {
    const k = this.key;
    const g = 0.13 * gain;
    this.chord([60, 64, 67].map((n) => n + k), at, g, 0.16);
    this.chord([60, 64, 67].map((n) => n + k), at + 0.15, g, 0.12);
    this.chord([65, 69, 72].map((n) => n + k), at + 0.3, g, 0.24);
    this.chord([67, 71, 74].map((n) => n + k), at + 0.52, g, 0.24);
    this.chord([60, 67, 72, 76, 79].map((n) => n + k), at + 0.76, g * 1.1, 1.15);
    this.arp([84, 88, 91, 96, 100, 103].map((n) => n + k), at + 0.8, 0.055, 0.12, 0.9);
    this.tone(mtof(36 + k), at + 0.76, { type: 'triangle', gain: 0.3, decay: 0.9 });
  }

  private gameOver(at: number): void {
    [76, 74, 72, 67].forEach((n, i) => this.bell(n + this.key, at + 0.12 + i * 0.24, 0.17, 0.75));
    this.chord([53, 57, 60, 64].map((n) => n + this.key), at + 1.1, 0.07, 1.5);
  }

  handleEvents(events: readonly GameEvent[]): void {
    const c = this.ctx;
    if (!c || c.state !== 'running' || this.muted || events.length === 0) return;
    this.safe(() => {
      const t = c.currentTime;
      const k = this.key;
      for (const e of events) {
        switch (e.type) {
          case 'hit':
            if (e.crit && this.gate('crit', 0.07)) {
              this.bell(91 + k + PENTA[Math.floor(Math.random() * 3)], t, 0.1, 0.24);
              this.hiss(t, 0.05, 0.12, 'highpass', 5200);
            } else if (this.gate('hit', 0.045)) {
              const f = (e.isBoss ? 300 : 430) * (0.92 + Math.random() * 0.18);
              this.tone(f, t, { type: 'sine', to: f * 0.5, glide: 0.05, decay: 0.065, gain: 0.13 });
            }
            break;
          case 'ko':
            if (this.gate('ko', 0.04)) {
              // Combo nudges the pop upward so long chains audibly climb.
              const f = 330 * 2 ** (Math.min(e.combo, 60) / 90);
              this.tone(f, t, { type: 'sine', to: f * 2.3, glide: 0.07, decay: 0.095, gain: 0.2 });
              this.hiss(t, 0.05, 0.07, 'bandpass', 2600);
              if (e.isElite) this.arp([79, 84, 88].map((n) => n + k), t + 0.04, 0.05, 0.13, 0.35);
            }
            break;
          case 'pickup':
            this.pickup(e.kind, e.comboChain, t);
            break;
          case 'dash':
            this.hiss(t, 0.24, 0.24, 'bandpass', 700, this.sfx, 4200);
            this.tone(420, t, { type: 'sine', to: 1150, glide: 0.13, decay: 0.17, gain: 0.12 });
            break;
          case 'parry':
            // shing
            this.hiss(t, 0.34, 0.24, 'highpass', 5200);
            for (const m of [96, 103, 108]) this.bell(m + k, t, 0.13, 0.65);
            // twinkle
            this.arp([84, 88, 91, 96, 100].map((n) => n + k), t + 0.055, 0.036, 0.13, 0.42);
            // boom
            this.tone(170, t + 0.03, { type: 'sine', to: 38, glide: 0.24, decay: 0.4, gain: 0.6 });
            break;
          case 'levelup':
            this.arp([60, 64, 67, 72, 76, 79, 84, 88].map((n) => n + k), t, 0.044, 0.14, 0.75);
            break;
          case 'evolution':
            this.hiss(t, 0.7, 0.13, 'bandpass', 500, this.sfx, 8000);
            this.fanfare(t + 0.14, 1.15);
            break;
          case 'fever_start':
            this.hiss(t, 0.75, 0.2, 'bandpass', 400, this.sfx, 9000);
            this.tone(220, t, { type: 'sawtooth', to: 1760, glide: 0.65, decay: 0.7, gain: 0.09, cutoff: 4200, send: 0.4 });
            this.arp([72, 76, 79, 84, 88, 91, 96, 100].map((n) => n + k), t + 0.18, 0.055, 0.12, 0.45);
            this.chord([60, 67, 72, 76].map((n) => n + k), t + 0.66, 0.13, 0.7);
            break;
          case 'fever_end':
            this.arp([88, 84, 79, 72].map((n) => n + k), t, 0.08, 0.09, 0.4);
            break;
          case 'boss_spawn':
            for (let i = 0; i < 3; i++) {
              this.tone(mtof(45 + k), t + i * 0.24, { type: 'sawtooth', gain: 0.16, decay: 0.19, cutoff: 850 });
              this.tone(mtof(51 + k), t + i * 0.24, { type: 'square', gain: 0.07, decay: 0.19, cutoff: 1200 });
            }
            this.chord([57, 60, 64, 69].map((n) => n + k), t + 0.74, 0.12, 0.8);
            break;
          case 'boss_break':
            this.tone(210, t, { type: 'sine', to: 32, glide: 0.4, decay: 0.65, gain: 0.7 });
            this.hiss(t, 0.42, 0.34, 'lowpass', 5200, this.sfx, 400);
            this.arp([108, 105, 103, 100, 96, 93, 91, 88, 84, 79].map((n) => n + k), t + 0.06, 0.05, 0.13, 0.6);
            break;
          case 'boss_ko':
            this.tone(190, t, { type: 'sine', to: 28, glide: 0.6, decay: 0.9, gain: 0.7 });
            this.fanfare(t + 0.22, 1.2);
            break;
          case 'chest_open':
            this.tone(260, t, { type: 'triangle', to: 780, glide: 0.2, decay: 0.28, gain: 0.18 });
            this.arp([79, 84, 88].map((n) => n + k), t + 0.12, 0.07, 0.12, 0.4);
            break;
          case 'player_hit':
            this.tone(520, t, { type: 'square', to: 190, glide: 0.17, decay: 0.2, gain: 0.15, cutoff: 1700 });
            this.tone(120, t, { type: 'sine', to: 55, glide: 0.12, decay: 0.18, gain: 0.35 });
            break;
          case 'stage_act_change':
            this.arp([67, 72, 74, 79, 84].map((n) => n + ACT_KEY[e.actId] + STAGE_KEY[this.stage]), t, 0.09, 0.12, 0.9);
            break;
          case 'combo_milestone': {
            const up = Math.min(7, Math.floor(e.combo / 30) * 2);
            this.arp([76, 79, 84, 88].map((n) => n + k + up), t, 0.05, 0.13, 0.4);
            break;
          }
          case 'bowling_hit':
            if (this.gate('bowl', 0.05)) {
              this.tone(230, t, { type: 'triangle', to: 90, glide: 0.09, decay: 0.12, gain: 0.32 });
              this.tone(900 + Math.random() * 300, t, { type: 'sine', to: 1700, glide: 0.05, decay: 0.07, gain: 0.1 });
            }
            break;
        }
      }
    });
  }

  private pickup(kind: string, chain: number, now: number): void {
    if (kind === 'chest') {
      this.arp([72, 76, 79, 84].map((n) => n + this.key), now, 0.05, 0.14, 0.5);
      return;
    }
    if (kind === 'heart') {
      this.arp([76, 81, 88].map((n) => n + this.key), now, 0.06, 0.14, 0.4);
      return;
    }
    if (kind === 'magnet_star') {
      this.hiss(now, 0.5, 0.14, 'bandpass', 600, this.sfx, 6000);
      this.arp([72, 79, 84, 91].map((n) => n + this.key), now, 0.05, 0.13, 0.5);
      return;
    }
    // Vacuuming forty gems at once becomes a run, not a wall of noise.
    if (this.pickupQueue > 9) return;
    const at = Math.max(now, this.pickupAt + 0.032);
    this.pickupAt = at;
    this.pickupQueue++;
    const step = Math.max(0, chain - 1);
    const i = step < 15 ? step : 10 + (step % 5);
    const midi = 72 + this.key + PENTA[i % 5] + Math.floor(i / 5) * 12;
    if (kind === 'coin') {
      this.tone(mtof(midi + 7), at, { type: 'square', gain: 0.055, decay: 0.06, cutoff: 5200 });
      this.tone(mtof(midi + 12), at + 0.05, { type: 'square', gain: 0.06, decay: 0.2, cutoff: 5200, send: 0.2 });
    } else this.bell(midi, at, kind === 'xp_big' ? 0.14 : 0.095, 0.2, undefined, 0.2);
  }

  play(sound: UiSound): void {
    this.unlock();
    const c = this.ctx;
    if (!c || this.muted) return;
    this.safe(() => {
      const t = c.currentTime + 0.005;
      const k = this.key;
      switch (sound) {
        case 'boop':
          this.tone(620, t, { type: 'sine', to: 930, glide: 0.05, decay: 0.09, gain: 0.2 });
          this.tone(1860, t + 0.02, { type: 'sine', decay: 0.05, gain: 0.05 });
          break;
        case 'back':
          this.tone(780, t, { type: 'sine', to: 480, glide: 0.06, decay: 0.09, gain: 0.18 });
          break;
        case 'start':
          this.arp([67, 72, 76, 79, 84, 91].map((n) => n + k), t, 0.055, 0.16, 0.6);
          this.chord([60, 64, 67, 72].map((n) => n + k), t + 0.33, 0.12, 0.6);
          break;
        case 'pick':
          this.chord([64, 67, 72].map((n) => n + k), t, 0.11, 0.28);
          this.arp([84, 88, 91].map((n) => n + k), t + 0.03, 0.045, 0.13, 0.4);
          break;
        case 'reroll':
          for (let i = 0; i < 7; i++) this.tone(500 + i * 130, t + i * 0.032, { type: 'triangle', decay: 0.05, gain: 0.13 });
          break;
        case 'buy':
        case 'claim':
          this.arp([79, 84, 88, 91, 96].map((n) => n + k), t, 0.048, 0.14, 0.45);
          break;
        case 'deny':
          this.tone(240, t, { type: 'triangle', to: 190, decay: 0.1, gain: 0.2 });
          this.tone(200, t + 0.1, { type: 'triangle', to: 160, decay: 0.12, gain: 0.2 });
          break;
        case 'tick':
          this.tone(1150 + Math.random() * 260, t, { type: 'triangle', decay: 0.028, gain: 0.11 });
          break;
        case 'lock':
          this.tone(300, t, { type: 'sine', to: 130, glide: 0.06, decay: 0.09, gain: 0.32 });
          this.bell(84 + k, t, 0.15, 0.3);
          break;
        case 'reach':
          // Two bright knocks, then a wobble that climbs and refuses to resolve.
          for (const d of [0, 0.11]) this.chord([76, 80, 83].map((n) => n + k), t + d, 0.1, 0.09);
          this.tone(mtof(64 + k), t + 0.2, { type: 'triangle', to: mtof(83 + k), glide: 0.72, decay: 0.8, attack: 0.05, gain: 0.15, send: 0.3 });
          for (let i = 0; i < 9; i++) this.bell(83 + k + (i % 2), t + 0.22 + i * 0.075, 0.045 + i * 0.007, 0.12);
          break;
        case 'miss':
          // pyon... puyo... puyon: three soft hops down the stairs, the last one jelly-legged
          [[430, 560, 300], [340, 430, 235], [255, 325, 150]].forEach(([from, up, down], i) => {
            const at = t + i * 0.17;
            const last = i === 2;
            this.tone(from, at, { type: 'sine', to: up, glide: 0.05, decay: 0.075, gain: 0.16 });
            this.tone(up, at + 0.055, { type: 'triangle', to: down, glide: last ? 0.3 : 0.1, decay: last ? 0.36 : 0.12, gain: 0.2, cutoff: 1500, send: last ? 0.2 : 0 });
          });
          for (let i = 0; i < 3; i++) this.tone(205 - i * 22, t + 0.6 + i * 0.075, { type: 'sine', to: 165 - i * 20, glide: 0.055, decay: 0.07, gain: 0.12 - i * 0.03 });
          break;
        case 'jackpot1':
          this.chord([60, 64, 67, 72].map((n) => n + k), t, 0.12, 0.6);
          this.arp([84, 88, 91].map((n) => n + k), t, 0.06, 0.13, 0.5);
          break;
        case 'jackpot3':
          this.chord([60, 64, 67].map((n) => n + k), t, 0.12, 0.2);
          this.chord([65, 69, 72].map((n) => n + k), t + 0.19, 0.12, 0.2);
          this.chord([67, 72, 76, 79].map((n) => n + k), t + 0.38, 0.13, 0.9);
          this.arp([84, 88, 91, 96, 100, 103].map((n) => n + k), t + 0.38, 0.05, 0.13, 0.7);
          break;
        case 'jackpot5':
          this.fanfare(t, 1.2);
          for (let i = 0; i < 16; i++) this.bell(84 + k + PENTA[i % 5] + Math.floor(i / 5) * 12, t + 0.95 + i * 0.05, 0.085, 0.4, undefined, 0.4, i % 2 ? 0.6 : -0.6);
          break;
      }
    });
  }
}
