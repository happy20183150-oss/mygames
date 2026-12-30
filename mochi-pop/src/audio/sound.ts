import type { GameEvent } from '../shared';

export type UiSound = 'tap' | 'close' | 'nope' | 'equip' | 'start' | 'gacha_spin' | 'gacha_open' | 'gacha_rare';

interface ToneOptions {
  freq: number;
  /** Glide target, reached at the end of the note unless `glide` says sooner. */
  to?: number;
  glide?: number;
  type?: OscillatorType;
  delay?: number;
  dur: number;
  gain: number;
  attack?: number;
  wet?: number;
  bus?: AudioNode;
}

const NOTE_INDEX: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

function hz(note: string): number {
  const semis = (NOTE_INDEX[note[0] as string] ?? 0) + (Number(note.slice(1)) - 4) * 12 - 9;
  return 440 * Math.pow(2, semis / 12);
}

const COMBO_SCALE = ['C5', 'D5', 'E5', 'G5', 'A5', 'C6', 'D6', 'E6', 'G6', 'C7'].map(hz);

const at = <T>(list: readonly T[], i: number): T => list[Math.min(list.length - 1, Math.max(0, i))] as T;

/** Music-box waltz: one row per 3/4 bar as [bass, chord, six eighth-notes]. */
const WALTZ: readonly [string, string, string][] = [
  ['C3', 'E4 G4', 'E5 - G5 - C6 -'],
  ['A2', 'C4 E4', 'A5 - - G5 E5 -'],
  ['F2', 'A3 C4', 'A5 - C6 - A5 -'],
  ['G2', 'D4 G4', 'G5 - - - D5 -'],
  ['C3', 'E4 G4', 'E5 - G5 - E5 -'],
  ['A2', 'C4 E4', 'C6 - A5 - E5 -'],
  ['F2', 'A3 C4', 'D5 - E5 - G5 -'],
  ['C3', 'E4 G4', 'C5 - - - - -'],
  ['F2', 'A3 C4', 'C6 - D6 - C6 -'],
  ['C3', 'E4 G4', 'G5 - - E5 G5 -'],
  ['F2', 'A3 C4', 'A5 - C6 - D6 -'],
  ['G2', 'D4 G4', 'D6 - - - G5 -'],
  ['E3', 'G3 E4', 'E6 - D6 - G5 -'],
  ['A2', 'C4 E4', 'A5 - C6 - A5 -'],
  ['G2', 'D4 G4', 'A5 - G5 - D5 -'],
  ['C3', 'E4 G4', 'C5 - - G5 C6 -'],
];
const SCORE = WALTZ.map(([bass, chord, melody]) => ({
  bass: hz(bass),
  chord: chord.split(' ').map(hz),
  melody: melody.split(' ').map((n) => (n === '-' ? 0 : hz(n))),
}));
const EIGHTH_SEC = 60 / 116 / 2;

/**
 * Everything is synthesised. The AudioContext is only created from inside a user gesture, so
 * autoplay policies never log a warning, and every entry point is a no-op without one.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private bgm!: GainNode;
  private reverb!: ConvolverNode;
  private noise!: AudioBuffer;
  private muted = false;
  private bgmEnabled = true;
  private bgmDucked = false;
  private fever = false;
  private failed = false;
  private timer: number | undefined;
  private nextNoteAt = 0;
  private step = 0;
  private lastBounceAt = 0;

  /** Call from any pointer/key gesture; cheap once running. */
  unlock(): void {
    if (this.failed) return;
    if (!this.ctx) {
      if (typeof AudioContext === 'undefined') {
        this.failed = true;
        return;
      }
      try {
        this.build(new AudioContext({ latencyHint: 'interactive' }));
      } catch {
        this.ctx = null;
        this.failed = true;
        return;
      }
    }
    if (this.ctx?.state === 'suspended') this.ctx.resume().catch(() => undefined);
    this.syncBgm();
  }

  setSettings(muted: boolean, bgmEnabled: boolean): void {
    if (this.muted === muted && this.bgmEnabled === bgmEnabled) return;
    this.muted = muted;
    this.bgmEnabled = bgmEnabled;
    if (this.ctx) this.master.gain.setTargetAtTime(muted ? 0 : 0.85, this.ctx.currentTime, 0.03);
    this.syncBgm();
  }

  setScene(scene: { fever: boolean; ducked: boolean }): void {
    this.fever = scene.fever;
    if (scene.ducked === this.bgmDucked) return;
    this.bgmDucked = scene.ducked;
    if (this.ctx) this.bgm.gain.setTargetAtTime(scene.ducked ? 0.14 : 0.34, this.ctx.currentTime, 0.2);
  }

  /** Stop the clock while the tab is hidden; resumes exactly where it left off. */
  setHidden(hidden: boolean): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state === 'closed') return;
    (hidden ? ctx.suspend() : ctx.resume()).catch(() => undefined);
  }

  dispose(): void {
    window.clearInterval(this.timer);
    this.timer = undefined;
    const ctx = this.ctx;
    this.ctx = null;
    if (ctx && ctx.state !== 'closed') ctx.close().catch(() => undefined);
  }

  handleEvents(events: readonly GameEvent[]): void {
    if (!this.ctx || this.muted) return;
    for (const e of events) this.handle(e);
  }

  play(sound: UiSound): void {
    if (!this.ctx || this.muted) return;
    switch (sound) {
      case 'tap':
        this.puni(560, 0.16);
        break;
      case 'close':
        this.tone({ freq: 520, to: 330, dur: 0.1, gain: 0.12 });
        break;
      case 'nope':
        this.tone({ freq: 300, to: 250, dur: 0.12, gain: 0.12, type: 'triangle' });
        this.tone({ freq: 270, to: 220, dur: 0.14, gain: 0.12, type: 'triangle', delay: 0.12 });
        break;
      case 'equip':
        this.puni(500, 0.18);
        this.arpeggio(['E5', 'A5', 'C6'], 0.07, 0.12);
        break;
      case 'start':
        this.puni(420, 0.24);
        this.arpeggio(['C5', 'E5', 'G5', 'C6'], 0.075, 0.17);
        break;
      case 'gacha_spin':
        // Ratchet clicks that slow down, like a real capsule handle
        for (let i = 0, d = 0; i < 11; i++) {
          this.tone({ freq: 720 + (i % 2) * 180, to: 420, dur: 0.05, gain: 0.1, type: 'triangle', delay: d });
          this.hiss(d, 0.025, 0.05, 3200);
          d += 0.075 + i * 0.011;
        }
        this.tone({ freq: 190, to: 95, dur: 0.24, gain: 0.26, delay: 1.36 });
        break;
      case 'gacha_open':
        this.puni(380, 0.34);
        this.hiss(0, 0.12, 0.12, 2400);
        this.arpeggio(['C5', 'E5', 'G5', 'C6', 'E6'], 0.075, 0.2, 0.08);
        this.glitter(0.4, 7);
        break;
      case 'gacha_rare':
        this.puni(340, 0.36);
        this.hiss(0, 0.2, 0.14, 2600);
        this.arpeggio(['C5', 'E5', 'G5', 'C6', 'E6', 'G6', 'C7'], 0.07, 0.22, 0.06);
        this.chord(['C5', 'E5', 'G5', 'C6'], 0.58, 1.5, 0.1);
        this.glitter(0.5, 18);
        break;
    }
  }

  // --- event voices -------------------------------------------------------

  private handle(e: GameEvent): void {
    switch (e.type) {
      case 'drop':
        this.tone({ freq: 330, to: 660, glide: 0.05, dur: 0.12, gain: 0.2 });
        this.hiss(0, 0.03, 0.04, 1800);
        break;
      case 'bounce': {
        const ctx = this.ctx;
        if (!ctx || ctx.currentTime - this.lastBounceAt < 0.06) return;
        this.lastBounceAt = ctx.currentTime;
        const k = Math.min(1, Math.max(0, e.intensity));
        this.tone({ freq: 300 - e.tier * 16, to: 170 - e.tier * 8, dur: 0.08, gain: 0.015 + k * 0.075 });
        break;
      }
      case 'merge':
        this.merge(e.combo, e.toTier, e.isWildcard);
        break;
      case 'fever_start':
        this.arpeggio(['C5', 'E5', 'G5', 'A5', 'C6', 'E6', 'G6', 'C7'], 0.068, 0.2);
        this.chord(['C5', 'G5', 'C6', 'E6'], 0.56, 1.3, 0.09);
        this.glitter(0.3, 14);
        break;
      case 'fever_end':
        this.chord(['F4', 'A4', 'C5', 'E5'], 0, 0.9, 0.1);
        this.chord(['C5', 'E5', 'G5', 'C6'], 0.28, 1.4, 0.1);
        break;
      case 'skill_shake':
        for (let i = 0; i < 5; i++) {
          this.tone({ freq: 190 + i * 34, to: 400 + i * 60, glide: 0.07, dur: 0.15, gain: 0.22 - i * 0.03, type: 'triangle', delay: i * 0.105 });
        }
        break;
      case 'skill_pop':
        this.puni(740, 0.24);
        this.glitter(0.02, 12);
        break;
      case 'skill_rainbow_armed':
        ['C5', 'D5', 'E5', 'G5', 'A5', 'C6', 'D6', 'E6', 'G6', 'A6'].forEach((n, i) => {
          this.bell(hz(n), 0.09, i * 0.036, 0.5);
        });
        break;
      case 'miracle_big_bang':
        this.tone({ freq: 90, to: 42, dur: 0.9, gain: 0.42 });
        this.hiss(0, 0.8, 0.12, 1400);
        this.arpeggio(['C5', 'E5', 'G5', 'C6', 'E6', 'G6', 'C7'], 0.06, 0.2);
        this.chord(['F4', 'A4', 'C5', 'F5'], 0.45, 0.8, 0.11);
        this.chord(['G4', 'D5', 'G5', 'B5'], 0.95, 0.8, 0.11);
        this.chord(['C4', 'G4', 'C5', 'E5', 'C6'], 1.45, 2.4, 0.13);
        this.glitter(0.5, 34);
        break;
      case 'new_discovery':
        this.arpeggio(['G5', 'C6', 'E6', 'G6'], 0.09, 0.15, 0.14);
        break;
      case 'mission_complete':
        this.arpeggio(['E5', 'G5', 'C6'], 0.1, 0.16, 0.2);
        break;
      case 'danger_warning':
        this.tone({ freq: 620, to: 560, dur: 0.12, gain: 0.07, type: 'triangle' });
        this.tone({ freq: 520, to: 470, dur: 0.14, gain: 0.07, type: 'triangle', delay: 0.14 });
        break;
      case 'game_over':
        ['G5', 'E5', 'A5', 'G5', 'D5', 'E5', 'C5'].forEach((n, i) => this.musicBox(hz(n), 0.16, i * 0.24 + 0.1, this.sfx));
        this.chord(['C4', 'G4', 'C5', 'E5'], 1.85, 2.2, 0.08);
        break;
    }
  }

  private merge(combo: number, tier: number, wild: boolean): void {
    // Bigger mochi, deeper "puni"
    this.puni(470 - tier * 27, 0.32);
    const i = combo - 1;
    this.bell(at(COMBO_SCALE, i), 0.27, 0.015, 0.9);
    if (combo >= 2) this.bell(at(COMBO_SCALE, i + 2), 0.13, 0.075, 0.8);
    if (combo >= 3) this.bell(at(COMBO_SCALE, i + 4), 0.11, 0.14, 0.9);
    if (combo >= 5) this.chord(['C5', 'E5', 'G5', 'C6'], 0.1, 0.9, 0.06);
    if (combo >= 3 || tier >= 5 || wild) this.glitter(0.06, Math.min(16, 3 + combo * 2 + tier));
    if (wild) this.arpeggio(['C6', 'E6', 'G6'], 0.05, 0.1, 0.1);
  }

  // --- instruments --------------------------------------------------------

  /** The signature squish: pitch dips, springs up past its start, then settles. */
  private puni(base: number, gain: number): void {
    const v = this.voice('sine', gain, 0, 0.17, 0.004, 0, this.sfx);
    if (!v) return;
    v.freq.setValueAtTime(base, v.t);
    v.freq.exponentialRampToValueAtTime(base * 0.62, v.t + 0.035);
    v.freq.exponentialRampToValueAtTime(base * 1.5, v.t + 0.095);
    v.freq.exponentialRampToValueAtTime(base * 1.12, v.t + 0.17);
  }

  /** Marimba body with a bell-like strike. */
  private bell(freq: number, gain: number, delay = 0, dur = 0.8): void {
    this.tone({ freq, dur, gain, delay, wet: 0.35 });
    this.tone({ freq: freq * 2, dur: dur * 0.5, gain: gain * 0.28, delay, wet: 0.35 });
    this.tone({ freq: freq * 3.93, dur: 0.09, gain: gain * 0.3, delay });
  }

  private musicBox(freq: number, gain: number, delay: number, bus: AudioNode): void {
    this.tone({ freq, dur: 1.15, gain, delay, wet: 0.3, bus });
    this.tone({ freq: freq * 3, dur: 0.35, gain: gain * 0.16, delay, bus });
    this.tone({ freq: freq * 5.4, dur: 0.06, gain: gain * 0.1, delay, bus });
  }

  private arpeggio(notes: readonly string[], gap: number, gain: number, delay = 0): void {
    notes.forEach((n, i) => this.bell(hz(n), gain, delay + i * gap, 0.7));
  }

  private chord(notes: readonly string[], delay: number, dur: number, gain: number): void {
    for (const n of notes) {
      this.tone({ freq: hz(n), dur, gain, delay, attack: 0.02, type: 'triangle', wet: 0.5 });
      this.tone({ freq: hz(n) * 1.004, dur, gain: gain * 0.5, delay, attack: 0.03, wet: 0.5 });
    }
  }

  private glitter(delay: number, count: number): void {
    const scale = [2093, 2349, 2637, 3136, 3520, 4186];
    for (let i = 0; i < count; i++) {
      this.tone({
        freq: scale[Math.floor(Math.random() * scale.length)] as number,
        dur: 0.22,
        gain: 0.022 + Math.random() * 0.02,
        delay: delay + i * 0.035 + Math.random() * 0.02,
        wet: 0.6,
      });
    }
  }

  private tone(o: ToneOptions): void {
    const v = this.voice(o.type ?? 'sine', o.gain, o.delay ?? 0, o.dur, o.attack ?? 0.004, o.wet ?? 0, o.bus ?? this.sfx);
    if (!v) return;
    v.freq.setValueAtTime(o.freq, v.t);
    if (o.to) v.freq.exponentialRampToValueAtTime(o.to, v.t + (o.glide ?? o.dur));
  }

  private voice(
    type: OscillatorType,
    gain: number,
    delay: number,
    dur: number,
    attack: number,
    wet: number,
    bus: AudioNode,
  ): { freq: AudioParam; t: number } | null {
    const ctx = this.ctx;
    if (!ctx) return null;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(gain, t + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(env).connect(bus);
    let send: GainNode | null = null;
    if (wet > 0) {
      send = ctx.createGain();
      send.gain.value = wet;
      env.connect(send).connect(this.reverb);
    }
    osc.start(t);
    osc.stop(t + dur + 0.02);
    osc.onended = () => {
      env.disconnect();
      send?.disconnect();
    };
    return { freq: osc.frequency, t };
  }

  private hiss(delay: number, dur: number, gain: number, cutoff: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = cutoff;
    const env = ctx.createGain();
    env.gain.setValueAtTime(gain, t);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter).connect(env).connect(this.sfx);
    src.start(t, Math.random() * 0.4, dur + 0.02);
    src.onended = () => env.disconnect();
  }

  // --- graph & music ------------------------------------------------------

  private build(ctx: AudioContext): void {
    this.ctx = ctx;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -14;
    limiter.ratio.value = 6;
    limiter.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.85;
    this.master.connect(limiter);
    this.sfx = ctx.createGain();
    this.sfx.connect(this.master);
    this.bgm = ctx.createGain();
    this.bgm.gain.value = this.bgmDucked ? 0.14 : 0.34;
    this.bgm.connect(this.master);

    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    const len = Math.floor(ctx.sampleRate * 1.5);
    const impulse = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const ch = impulse.getChannelData(c);
      for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
    }
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = impulse;
    const wet = ctx.createGain();
    wet.gain.value = 0.32;
    this.reverb.connect(wet).connect(this.master);
  }

  private syncBgm(): void {
    const wanted = this.ctx !== null && this.bgmEnabled && !this.muted;
    if (wanted && this.timer === undefined && this.ctx) {
      this.nextNoteAt = this.ctx.currentTime + 0.12;
      this.timer = window.setInterval(() => this.pumpBgm(), 60);
    } else if (!wanted && this.timer !== undefined) {
      window.clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  private pumpBgm(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    // After a stall, rejoin the beat instead of machine-gunning the missed notes.
    if (this.nextNoteAt < now - 0.1) this.nextNoteAt = now + 0.05;
    while (this.nextNoteAt < now + 0.22) {
      this.playStep(this.nextNoteAt - now);
      this.nextNoteAt += this.fever ? EIGHTH_SEC * 0.8 : EIGHTH_SEC;
      this.step = (this.step + 1) % (SCORE.length * 6);
    }
  }

  private playStep(delay: number): void {
    const bar = SCORE[Math.floor(this.step / 6)];
    if (!bar) return;
    const i = this.step % 6;
    const note = bar.melody[i] ?? 0;
    if (note) this.musicBox(note, 0.3, delay, this.bgm);
    if (i === 0) this.tone({ freq: bar.bass, dur: 0.75, gain: 0.34, delay, type: 'triangle', bus: this.bgm });
    if (i === 2 || i === 4) {
      for (const c of bar.chord) this.tone({ freq: c, dur: 0.4, gain: 0.1, delay, bus: this.bgm });
    }
    if (this.fever) {
      const c = at(bar.chord, i % bar.chord.length);
      this.tone({ freq: c * 4, dur: 0.16, gain: 0.08, delay, bus: this.bgm, wet: 0.3 });
    }
  }
}
