import type { IAudioEngine } from '../shared/contracts';
import type { AudioReactiveFrame, GameFeedbackEvent, TrackScore } from '../shared/types';
import { MasterGraph, MixBus } from './graph';
import { HitsoundPlayer } from './hitsounds';
import { ReactiveSampler } from './reactive';
import { OrbitResonance } from './resonance';
import { compileScore, lowerBound, type CompiledScore, type ScoreEvent, type VoiceKind } from './score';
import { playVoice } from './voices';

const TICK_MS = 25;
const LOOKAHEAD_SEC = 0.12;
/** Hidden tabs clamp timers to ~1 Hz, so schedule further ahead there. */
const HIDDEN_LOOKAHEAD_SEC = 1.4;
const STALL_MS = 220;
const RESYNC_ERROR_SEC = 0.1;
const PREVIEW_SEC = 12;
const PREVIEW_LEVEL = 0.8;
const MAX_VOICES = 90;

/** Long voices that must be re-entered part-way through after a pause, seek or resync. */
const SUSTAINED: ReadonlySet<VoiceKind> = new Set<VoiceKind>(['pad', 'bass', 'riser']);
/** First to go when polyphony runs out. */
const EXPENDABLE: ReadonlySet<VoiceKind> = new Set<VoiceKind>(['arp', 'hat']);

/**
 * "Linear time" is song time that keeps counting through preview loops
 * (loop N of a preview sits N × loopLen later); it equals song time for normal playback.
 */
interface Session {
  kind: 'track' | 'preview';
  track: TrackScore;
  score: CompiledScore;
  rate: number;
  loopStart: number;
  /** 0 = no loop */
  loopLen: number;
  cursor: number;
  loopIndex: number;
  dippedLoop: number;
}

export class SynthAudioEngine implements IAudioEngine {
  private ctx: AudioContext | null = null;
  private master: MasterGraph | null = null;
  private hits: HitsoundPlayer | null = null;
  private bus: MixBus | null = null;
  private session: Session | null = null;
  private paused = false;
  private disposed = false;
  private musicVol = 0.85;
  private hitVol = 0.9;
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly cleanups = new Set<ReturnType<typeof setTimeout>>();
  private readonly sampler = new ReactiveSampler();
  private readonly compiled = new WeakMap<TrackScore, CompiledScore>();
  private resonance: OrbitResonance | null = null;

  // Wall clock: always runs, so song time never stalls.
  private linAnchor = 0;
  private perfAnchor = 0;
  private lastLin = -Infinity;
  // Audio clock: valid while `live`; the wall clock is slaved to it.
  private live = false;
  private ctxAnchor = 0;
  private ctxLinAnchor = 0;
  private lastCtxTime = -1;
  private lastAdvanceMs = 0;

  // ---------------------------------------------------------------- lifecycle

  private ensureContext(): AudioContext | null {
    if (this.ctx || this.disposed) return this.ctx;
    try {
      const w = window as Window & { webkitAudioContext?: typeof AudioContext };
      const Ctor = window.AudioContext ?? w.webkitAudioContext;
      if (!Ctor) return null;
      const ctx = new Ctor({ latencyHint: 'interactive' });
      this.master = new MasterGraph(ctx, this.musicVol, this.hitVol);
      this.hits = new HitsoundPlayer(this.master);
      this.ctx = ctx;
      this.lastCtxTime = ctx.currentTime;
      if (this.session) this.master.setTempo(this.session.track.bpm * this.session.rate);
    } catch {
      this.ctx = null;
      this.master = null;
      this.hits = null;
    }
    return this.ctx;
  }

  private startTimer(): void {
    if (this.timer === null) this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  private wake(): Promise<void> {
    const ctx = this.ctx;
    if (!ctx || ctx.state === 'running' || ctx.state === 'closed') return Promise.resolve();
    return ctx.resume().catch(() => undefined);
  }

  async unlock(): Promise<void> {
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.startTimer();
    try {
      // iOS only opens the output once a source has been started inside the gesture
      const src = ctx.createBufferSource();
      src.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
      src.connect(ctx.destination);
      src.start(0);
    } catch {
      /* the resume below still applies */
    }
    // resume() can stay pending forever under autoplay restrictions, so never block on it
    await Promise.race([this.wake(), new Promise<void>((r) => setTimeout(r, 300))]);
    this.pollClock();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    for (const id of this.cleanups) clearTimeout(id);
    this.cleanups.clear();
    this.session = null;
    this.bus?.dispose();
    this.bus = null;
    this.resonance?.dispose();
    this.resonance = null;
    this.master?.dispose();
    this.master = null;
    this.hits = null;
    const ctx = this.ctx;
    this.ctx = null;
    if (ctx && ctx.state !== 'closed') void ctx.close().catch(() => undefined);
  }

  // -------------------------------------------------------------------- clock

  private linearNow(): number {
    if (!this.session) return 0;
    if (this.paused) return this.linAnchor;
    const lin = this.linAnchor + ((performance.now() - this.perfAnchor) / 1000) * this.session.rate;
    // clock corrections are tiny; hold rather than ever step backwards
    this.lastLin = Math.max(this.lastLin, lin);
    return this.lastLin;
  }

  private setLinear(lin: number): void {
    this.linAnchor = lin;
    this.perfAnchor = performance.now();
    this.lastLin = lin;
  }

  private toCtxTime(lin: number): number {
    return this.ctxAnchor + (lin - this.ctxLinAnchor) / (this.session?.rate ?? 1);
  }

  /** Detects whether the AudioContext clock is really moving and keeps both clocks aligned. */
  private pollClock(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = performance.now();
    const t = ctx.currentTime;
    const advanced = ctx.state === 'running' && t > this.lastCtxTime;
    this.lastCtxTime = t;
    if (advanced) {
      this.lastAdvanceMs = now;
      if (!this.live) {
        this.live = true;
        this.attachAudio(0.05);
      } else if (this.session && this.bus && !this.paused) {
        const wall = this.linAnchor + ((now - this.perfAnchor) / 1000) * this.session.rate;
        const audio = this.ctxLinAnchor + (t - this.ctxAnchor) * this.session.rate;
        const err = audio - wall;
        if (Math.abs(err) > RESYNC_ERROR_SEC * this.session.rate) {
          // the context glitched: move the music to the song position, never the other way round
          this.attachAudio(0.03);
        } else {
          this.linAnchor += err * 0.08;
        }
      }
    } else if (this.live && (ctx.state !== 'running' || now - this.lastAdvanceMs > STALL_MS)) {
      this.live = false;
      this.dropBus(0.02);
    }
  }

  // ---------------------------------------------------------------- scheduler

  /** Build a fresh bus and pin context time to the current song position. */
  private attachAudio(fade: number): void {
    this.dropBus(0.03);
    const s = this.session;
    if (!s || this.paused || !this.live || !this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    const lin = this.linearNow();
    this.ctxAnchor = now;
    this.ctxLinAnchor = lin;
    this.bus = new MixBus(this.master);
    this.bus.fadeIn(now, fade, s.kind === 'preview' ? PREVIEW_LEVEL : 1);
    const loopPos = s.loopLen > 0 ? (lin - s.loopStart) % s.loopLen : 0;
    s.loopIndex = s.loopLen > 0 ? Math.floor((lin - s.loopStart) / s.loopLen) : 0;
    const song = s.loopLen > 0 ? s.loopStart + loopPos : lin;
    s.cursor = lowerBound(s.score.events, song);
    // skip a dip that is already under way
    s.dippedLoop = s.loopLen > 0 && s.loopLen - loopPos < 1 ? s.loopIndex : s.loopIndex - 1;
    this.reenterSustained(song, lin);
  }

  private dropBus(fade: number): void {
    const bus = this.bus;
    if (!bus) return;
    this.bus = null;
    bus.fadeOut(bus.master.ctx.currentTime, fade);
    const id = setTimeout(() => {
      this.cleanups.delete(id);
      bus.dispose();
    }, fade * 1000 + 120);
    this.cleanups.add(id);
  }

  private reenterSustained(song: number, lin: number): void {
    const s = this.session;
    if (!s || !this.bus) return;
    for (let i = lowerBound(s.score.events, song - 16); i < s.score.events.length; i++) {
      const ev = s.score.events[i];
      if (ev.timeSec >= song) break;
      const remaining = ev.timeSec + ev.durationSec - song;
      if (remaining > 0.15 && SUSTAINED.has(ev.voice)) this.emit(ev, lin, remaining);
    }
  }

  private emit(ev: ScoreEvent, lin: number, songDur: number): void {
    const { bus, ctx, session } = this;
    if (!bus || !ctx || !session) return;
    if (bus.voiceCount > MAX_VOICES && EXPENDABLE.has(ev.voice)) return;
    const now = ctx.currentTime;
    const at = this.toCtxTime(lin);
    if (at < now - 0.08) return;
    playVoice({ ctx, bus, profile: session.score.profile }, ev, Math.max(at, now + 0.001), Math.max(0.02, songDur / session.rate));
  }

  private tick(): void {
    this.pollClock();
    const s = this.session;
    const { bus, ctx } = this;
    if (!s || !bus || !ctx || this.paused) return;
    bus.prune(ctx.currentTime);

    const ahead = document.hidden ? HIDDEN_LOOKAHEAD_SEC : LOOKAHEAD_SEC;
    const horizon = this.ctxLinAnchor + (ctx.currentTime + ahead - this.ctxAnchor) * s.rate;

    if (s.loopLen > 0) {
      const seam = s.loopStart + (s.dippedLoop + 2) * s.loopLen;
      if (horizon > seam - 0.9 * s.rate) {
        const end = this.toCtxTime(seam);
        bus.dip(Math.max(ctx.currentTime, end - 0.8), end, end + 0.45, PREVIEW_LEVEL);
        s.dippedLoop++;
      }
    }

    // bounded: at most one pass over the event list per loop iteration within the horizon
    for (;;) {
      const base = s.loopIndex * s.loopLen;
      const ev = s.score.events[s.cursor];
      const loopEnd = s.loopLen > 0 ? s.loopStart + s.loopLen : Infinity;
      if (ev && ev.timeSec < loopEnd) {
        const lin = ev.timeSec + base;
        if (lin >= horizon) return;
        this.emit(ev, lin, Math.min(ev.durationSec, loopEnd - ev.timeSec));
        s.cursor++;
      } else {
        if (s.loopLen <= 0) return;
        const nextStart = loopEnd + base;
        if (nextStart >= horizon) return;
        s.loopIndex++;
        s.cursor = lowerBound(s.score.events, s.loopStart);
        this.reenterSustained(s.loopStart, nextStart);
      }
    }
  }

  private scoreOf(track: TrackScore): CompiledScore {
    let score = this.compiled.get(track);
    if (!score) {
      score = compileScore(track);
      this.compiled.set(track, score);
    }
    return score;
  }

  private begin(session: Session, lin: number, fade: number): void {
    this.dropBus(session.kind === 'track' ? 0.06 : 0.35);
    this.session = session;
    this.paused = false;
    this.setLinear(lin);
    this.master?.setTempo(session.track.bpm * session.rate);
    this.startTimer();
    this.pollClock();
    if (this.live && !this.bus) this.attachAudio(fade);
  }

  // ------------------------------------------------------------------- public

  startTrack(track: TrackScore, playbackRate: number, startOffsetSec = 0): void {
    if (this.disposed) return;
    this.ensureContext();
    void this.wake();
    const rate = Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1;
    this.begin(
      {
        kind: 'track', track, score: this.scoreOf(track), rate,
        loopStart: 0, loopLen: 0, cursor: 0, loopIndex: 0, dippedLoop: 0,
      },
      startOffsetSec,
      0.01,
    );
  }

  startPreview(track: TrackScore): void {
    if (this.disposed) return;
    if (this.session?.kind === 'preview' && this.session.track === track && !this.paused) return;
    void this.wake();
    // whole bars, so the seam lands on the grid
    const bar = 240 / Math.max(40, track.bpm);
    const bars = Math.max(1, Math.round(PREVIEW_SEC / bar));
    const start = Math.max(0, Math.min(track.previewStartSec, track.durationSec - bars * bar));
    this.begin(
      {
        kind: 'preview', track, score: this.scoreOf(track), rate: 1,
        loopStart: start, loopLen: bars * bar, cursor: 0, loopIndex: 0, dippedLoop: -1,
      },
      start,
      0.5,
    );
  }

  stopPreview(): void {
    if (this.session?.kind !== 'preview') return;
    this.session = null;
    this.dropBus(0.3);
  }

  pause(): void {
    if (!this.session || this.paused) return;
    this.setLinear(this.linearNow());
    this.paused = true;
    this.resonance?.set(false, 0, false);
    this.dropBus(0.04);
  }

  resume(): void {
    if (!this.session || !this.paused) return;
    this.paused = false;
    this.setLinear(this.linAnchor);
    void this.wake();
    this.pollClock();
    if (this.live && !this.bus) this.attachAudio(0.04);
  }

  stop(): void {
    this.session = null;
    this.paused = false;
    this.resonance?.set(false, 0, false);
    this.dropBus(0.12);
  }

  getSongTimeSec(): number {
    const s = this.session;
    if (!s) return 0;
    const lin = this.linearNow();
    return s.loopLen > 0 ? s.loopStart + ((lin - s.loopStart) % s.loopLen) : lin;
  }

  isPlaying(): boolean {
    return this.session?.kind === 'track' && !this.paused;
  }

  setVolumes(music: number, hitsound: number): void {
    const clamp = (x: number): number => (Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0);
    this.musicVol = clamp(music);
    this.hitVol = clamp(hitsound);
    this.master?.setVolumes(this.musicVol, this.hitVol);
  }

  setOrbitResonance(active: boolean, progress: number, overdrive: boolean): void {
    if (!this.master || this.ctx?.state !== 'running') return;
    if (active && !this.resonance) this.resonance = new OrbitResonance(this.master);
    this.resonance?.set(active && !this.paused, progress, overdrive);
  }

  triggerHitsound(event: GameFeedbackEvent): void {
    // sources queued on a stopped clock would all fire at once when it starts
    if (!this.hits || !this.master || this.ctx?.state !== 'running') return;
    if (event.kind === 'tether_capture') {
      this.resonance ??= new OrbitResonance(this.master);
      this.resonance.tune(event.midiNote);
    }
    if (this.hitVol > 0) this.hits.play(event);
  }

  playMetronomeTick(): void {
    this.ensureContext();
    this.startTimer();
    void this.wake().then(() => {
      if (this.ctx?.state === 'running') this.hits?.metronome();
    });
  }

  sampleReactiveFrame(): AudioReactiveFrame {
    const heard = this.live && this.bus !== null && this.master !== null
      && this.sampler.readAnalyser(this.master.analyser);
    const s = this.session;
    if (!heard) {
      if (s) this.sampler.modelEvents(s.score.events, this.getSongTimeSec());
      else this.sampler.modelIdle(performance.now() / 1000);
    }
    return this.sampler.finish(this.paused ? 0.25 : 1, this.beatPulse());
  }

  /** 1 on the beat, decaying before the next; follows the song clock whether or not audio is audible. */
  private beatPulse(): number {
    const s = this.session;
    const beats = s
      ? ((this.getSongTimeSec() - s.track.leadInSec) * s.track.bpm) / 60
      : (performance.now() / 1000) * 1.6;
    const phase = beats - Math.floor(beats);
    const level = s ? (beats < 0 ? 0.35 : 1) : 0.5;
    return Math.exp(-phase * 4.5) * level;
  }
}
