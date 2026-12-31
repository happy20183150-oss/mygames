import type { MatchState, VfxCueKind } from '../shared/types';

// All effects use a short envelope. No samples or audio requests are needed.
export class StadiumAudio {
  private ctx?: AudioContext;
  private master?: GainNode;
  private seen = new Set<number>();
  private last = new Map<VfxCueKind, number>();
  private muted = true;
  private previousTick = -1;
  private seed?: number;

  toggle(on: boolean) {
    this.muted = !on;
    if (on && !this.ctx) {
      try {
        const c = (this.ctx = new AudioContext());
        this.master = c.createGain();
        this.master.connect(c.destination);
      } catch {
        this.muted = true;
        return false;
      }
    }
    if (on) void this.ctx?.resume().catch(() => {});
    if (this.master) this.master.gain.value = on ? 0.26 : 0;
    return !this.muted;
  }
  close() {
    void this.ctx?.close();
    this.ctx = undefined;
  }
  reset() {
    this.seen.clear();
    this.last.clear();
  }
  observe(s: MatchState, speed: number) {
    if (s.seed !== this.seed || s.tick < this.previousTick) this.reset();
    this.seed = s.seed;
    this.previousTick = s.tick;
    const ids = new Set<number>();
    for (const cue of s.vfxCues) {
      ids.add(cue.id);
      if (
        this.seen.has(cue.id) ||
        this.muted ||
        document.hidden ||
        !this.ctx ||
        (s.tick - cue.tick) * s.fixedDt > 0.16
      )
        continue;
      const kind = cue.kind;
      if (speed >= 4 && !['goal', 'whistle', 'knockdown', 'save', 'aerial_win', 'volley_shot'].includes(kind))
        continue;
      const now = this.ctx.currentTime;
      if (now - (this.last.get(kind) ?? -1) < (speed >= 4 ? 0.48 : 0.09)) continue;
      this.last.set(kind, now);
      this.play(kind);
    }
    this.seen = ids;
  }
  private play(kind: VfxCueKind) {
    const c = this.ctx!,
      now = c.currentTime;
    const tone = (
      from: number,
      to: number,
      duration: number,
      volume: number,
      type: OscillatorType = 'sine',
      delay = 0,
    ) => {
      const osc = c.createOscillator(),
        gain = c.createGain(),
        start = now + delay;
      osc.type = type;
      osc.frequency.setValueAtTime(from, start);
      osc.frequency.exponentialRampToValueAtTime(to, start + duration);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(volume, start + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      osc.connect(gain).connect(this.master!);
      osc.start(start);
      osc.stop(start + duration + 0.01);
    };
    const noiseSweep = (from: number, to: number, duration: number, attack: number, volume: number) => {
      const noise = c.createBuffer(1, Math.ceil(c.sampleRate * duration), c.sampleRate);
      const samples = noise.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
      const air = c.createBufferSource();
      air.buffer = noise;
      const filter = c.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(from, now);
      filter.frequency.exponentialRampToValueAtTime(to, now + duration - 0.01);
      const gain = c.createGain();
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(volume, now + attack);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      air.connect(filter).connect(gain).connect(this.master!);
      air.start(now);
    };
    switch (kind) {
      case 'whistle':
        tone(1500, 1850, 0.28, 0.3);
        tone(1680, 1800, 0.15, 0.18, 'sine', 0.14);
        break;
      case 'kick':
        tone(245, 52, 0.12, 0.85);
        tone(650, 170, 0.045, 0.14, 'triangle');
        break;
      case 'fly_pass':
        tone(280, 70, 0.11, 0.7);
        noiseSweep(680, 4200, 0.24, 0.05, 0.58);
        break;
      case 'volley_shot':
        noiseSweep(7600, 1050, 0.105, 0.002, 1.1);
        tone(360, 48, 0.17, 0.85, 'triangle');
        tone(510, 1240, 0.34, 0.36, 'sine', 0.015);
        tone(1020, 2480, 0.34, 0.16, 'sine', 0.015);
        break;
      case 'aerial_win':
        tone(215, 42, 0.23, 0.92, 'triangle');
        tone(810, 1240, 0.13, 0.24, 'sine', 0.025);
        tone(1470, 1670, 0.23, 0.17, 'sine', 0.1);
        break;
      case 'power_shot':
        tone(120, 1350, 0.32, 0.38, 'triangle');
        tone(180, 32, 0.42, 0.92);
        break;
      case 'hit':
        tone(140, 42, 0.16, 0.68, 'triangle');
        break;
      case 'heavy_hit':
        tone(210, 32, 0.36, 1);
        tone(420, 40, 0.18, 0.24, 'sawtooth');
        break;
      case 'perfect_dodge':
        tone(1350, 390, 0.15, 0.22);
        tone(930, 1830, 0.22, 0.18, 'sine', 0.06);
        break;
      case 'steal':
        tone(440, 900, 0.13, 0.34, 'triangle');
        break;
      case 'save':
        tone(380, 120, 0.16, 0.55);
        tone(785, 1200, 0.28, 0.28, 'triangle', 0.07);
        break;
      case 'skill_cast':
        tone(170, 970, 0.32, 0.32, 'triangle');
        tone(630, 1500, 0.26, 0.11, 'sine', 0.08);
        break;
      case 'knockdown':
        tone(268, 36, 0.58, 0.57, 'triangle');
        tone(80, 24, 0.48, 0.83, 'sine', 0.1);
        break;
      case 'goal':
        [392, 587, 784, 988, 1175].forEach((f, i) => tone(f * 0.98, f, 0.66, 0.44, 'triangle', i * 0.085));
        break;
      case 'wall_bounce':
        tone(200, 88, 0.08, 0.29);
        break;
    }
  }
}
