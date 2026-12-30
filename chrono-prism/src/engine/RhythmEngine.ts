import {
  ALL_CHANNELS, DEFAULT_SETTINGS, JUDGMENT_META, MAX_SCORE, OVERDRIVE_DURATION_SEC,
  TIMING_WINDOWS_MS, computeApproachTimeSec, computeGradeFromAccuracy,
} from '../shared/constants';
import type { IRhythmEngine } from '../shared/contracts';
import type {
  CameraTargetState, ChartNote, CompiledChart, GameFeedbackEvent, GameSettings, InputChannel,
  Judgment, PlayResult, RecentJudgmentState, RenderNoteState, RenderNoteStatus, RenderSnapshot,
  TrackRecord, TrackScore,
} from '../shared/types';

const EPS = 1e-9;
const MISS_SEC = TIMING_WINDOWS_MS.miss / 1000;
const TAIL_GRACE = TIMING_WINDOWS_MS.good / 1000;
const TICK_SEC = 0.1;

interface Sustain {
  note: ChartNote;
  judgment: Judgment;
  nextTick: number;
}

function judge(deltaMs: number): Judgment {
  for (const j of ['prism', 'perfect', 'great', 'good'] as const)
    if (Math.abs(deltaMs) <= TIMING_WINDOWS_MS[j] + EPS) return j;
  return 'miss';
}

function channelMap<T>(initial: T) {
  return Object.fromEntries(ALL_CHANNELS.map(channel => [channel, initial])) as Record<InputChannel, T>;
}

function emptyCounts() {
  return { prism: 0, perfect: 0, great: 0, good: 0, miss: 0 };
}

export class RhythmEngine implements IRhythmEngine {
  private track!: TrackScore;
  private chart!: CompiledChart;
  private settings = DEFAULT_SETTINGS;
  private longestSustain = 0;
  private started = false;
  private usedAutoplay = false;
  private time = 0;
  private sectionIndex = -1;
  private cursor = 0;
  private states = new Map<ChartNote, RenderNoteStatus>();
  private holds = new Map<InputChannel, Sustain>();
  private pressed = channelMap(false);
  private flashAt = channelMap(-Infinity);
  private events: GameFeedbackEvent[] = [];
  private frameEnd = 0;
  private recent: RecentJudgmentState | null = null;
  private timing: number[] = [];
  private counts = emptyCounts();
  private combo = 0;
  private maxCombo = 0;
  private health = 100;
  private charge = 0;
  private peak = 0;
  private overdriveUntil = -Infinity;

  loadChart(track: TrackScore, chart: CompiledChart, settings: GameSettings) {
    this.track = track;
    this.chart = chart;
    this.longestSustain = chart.notes.reduce((max, n) => Math.max(max, n.durationSec), 0);
    this.settings = { ...settings };
    this.reset();
  }

  private reset() {
    this.started = false;
    this.usedAutoplay = this.settings.autoplay;
    this.time = 0;
    this.sectionIndex = -1;
    this.cursor = 0;
    this.states.clear();
    this.holds.clear();
    this.pressed = channelMap(false);
    this.flashAt = channelMap(-Infinity);
    this.events = [];
    this.frameEnd = 0;
    this.recent = null;
    this.timing = [];
    this.counts = emptyCounts();
    this.combo = this.maxCombo = this.charge = this.peak = 0;
    this.health = 100;
    this.overdriveUntil = -Infinity;
  }

  start() {
    this.reset();
    this.started = true;
  }

  updateSettings(partial: Partial<GameSettings>) {
    this.settings = { ...this.settings, ...partial };
    if (this.settings.autoplay) {
      this.usedAutoplay = true;
      this.pressed = channelMap(false);
    }
  }

  private get effectiveTime() {
    return this.time - this.settings.audioOffsetMs / 1000;
  }

  private get score() {
    const { prism, perfect, great, good } = this.counts;
    const weighted = prism * JUDGMENT_META.prism.weight + perfect * JUDGMENT_META.perfect.weight
      + great * JUDGMENT_META.great.weight + good * JUDGMENT_META.good.weight;
    const accuracy = this.timing.length ? 100 * weighted / this.timing.length : 100;
    return {
      score: Math.round(MAX_SCORE * weighted / Math.max(1, this.chart.notes.length)),
      accuracy, grade: computeGradeFromAccuracy(accuracy, this.isFailed()),
    };
  }

  isFailed() {
    return this.health <= 0 && !this.settings.noFail && !this.settings.autoplay;
  }

  isFinished() {
    return this.started && (this.isFailed() || this.time >= this.track.durationSec);
  }

  update(songTimeSec: number, _dtSec: number) {
    if (!this.started) return;
    // Discard the last frame but keep keyboard events received between frames.
    // Snapshot reads are idempotent. Each read marks later inputs as pending
    // for the next update, without changing any snapshot already handed out.
    this.events = this.events.slice(this.frameEnd);
    this.advance(songTimeSec);
    this.frameEnd = this.events.length;
  }

  private advance(songTimeSec: number) {
    this.time = songTimeSec;
    const now = this.effectiveTime;
    const { sections } = this.track;
    while (this.sectionIndex + 1 < sections.length && sections[this.sectionIndex + 1].startSec <= now) {
      const section = sections[++this.sectionIndex];
      this.events.push({ type: 'sectionChange', sectionName: section.name, intensity: section.intensity });
    }

    // The audio clock, including skipped frames, is authoritative. Visit
    // crossed heads at their actual deadline, never at the end of the frame.
    const { notes } = this.chart;
    while (this.cursor < notes.length && !this.isFailed()) {
      const note = notes[this.cursor];
      if (this.states.has(note)) {
        this.cursor++;
        continue;
      }
      const auto = this.settings.autoplay;
      const deadline = note.timeSec + (auto ? 0 : MISS_SEC);
      if (auto ? now + EPS < deadline : now <= deadline + EPS) break;
      this.advanceHolds(deadline);
      this.resolve(note, auto ? 0 : TIMING_WINDOWS_MS.miss, deadline);
      this.cursor++;
    }
    this.advanceHolds(now);
  }

  private advanceHolds(now: number) {
    for (const [channel, hold] of this.holds) {
      const end = hold.note.timeSec + hold.note.durationSec;
      while (hold.nextTick <= now + EPS && hold.nextTick < end - EPS) {
        this.events.push({ type: 'holdTick', channel, judgment: hold.judgment, intensity: 0.36, combo: this.combo });
        hold.nextTick += TICK_SEC;
      }
      if (now + EPS >= end) {
        this.states.set(hold.note, 'hit');
        this.holds.delete(channel);
      }
    }
  }

  handleInputDown(channel: InputChannel, songTimeSec: number) {
    if (!this.started || this.settings.autoplay || this.pressed[channel] || this.isFinished()) return;
    this.advance(songTimeSec);
    if (this.isFinished()) return;
    const now = this.effectiveTime;
    this.pressed[channel] = true;
    this.flashAt[channel] = now;
    let closest: ChartNote | undefined;
    let smallest = MISS_SEC + EPS;
    const { notes } = this.chart;
    for (let i = this.cursor; i < notes.length; i++) {
      const note = notes[i];
      if (note.timeSec > now + MISS_SEC + EPS) break;
      if (note.channel !== channel || this.states.has(note)) continue;
      const distance = Math.abs(now - note.timeSec);
      if (distance < smallest) {
        smallest = distance;
        closest = note;
      }
    }
    if (closest) this.resolve(closest, (now - closest.timeSec) * 1000, now);
  }

  handleInputUp(channel: InputChannel, songTimeSec: number) {
    if (!this.started || this.settings.autoplay) return;
    this.advance(songTimeSec);
    this.pressed[channel] = false;
    const hold = this.holds.get(channel);
    if (!hold) return;
    this.holds.delete(channel);
    const delta = this.effectiveTime - (hold.note.timeSec + hold.note.durationSec);
    if (delta >= -TAIL_GRACE - EPS) {
      this.states.set(hold.note, 'hit');
    } else {
      // One note, one judgment. Replace the provisional credit while retaining
      // the actual head timing sample for the calibration histogram.
      this.counts[hold.judgment]--;
      this.counts.miss++;
      this.miss(hold.note, delta * 1000, this.effectiveTime);
    }
  }

  private report(judgment: Judgment, deltaMs: number, now: number) {
    this.recent = {
      judgment, deltaMs, timestampSec: now + this.settings.audioOffsetMs / 1000,
      seq: (this.recent?.seq ?? 0) + 1,
    };
  }

  private miss(note: ChartNote, deltaMs: number, now: number) {
    this.states.set(note, 'missed');
    this.combo = 0;
    this.health = Math.max(0, this.health - 8);
    this.charge = Math.max(0, this.charge - 6);
    this.report('miss', deltaMs, now);
    this.events.push({ type: 'miss', channel: note.channel, judgment: 'miss', intensity: 1, combo: 0 });
  }

  private resolve(note: ChartNote, deltaMs: number, now: number) {
    const judgment = judge(deltaMs);
    this.timing.push(deltaMs);
    this.counts[judgment]++;
    if (judgment === 'miss') {
      this.miss(note, deltaMs, now);
      return;
    }
    const { channel } = note;
    const weight = JUDGMENT_META[judgment].weight;
    this.report(judgment, deltaMs, now);
    this.flashAt[channel] = now;
    this.combo++;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    this.health = Math.min(100, this.health + 1.5 * weight);
    if (note.kind === 'hold' || note.kind === 'rail') {
      this.states.set(note, 'holding');
      this.holds.set(channel, { note, judgment, nextTick: Math.max(note.timeSec, now) + TICK_SEC });
    } else {
      this.states.set(note, 'hit');
    }
    this.events.push({ type: 'hit', channel, judgment, intensity: note.accent ? 1 : 0.78, combo: this.combo });
    if (channel === 'slam') this.events.push({ type: 'slam', channel, judgment, intensity: 1, combo: this.combo });
    if (now >= this.overdriveUntil) {
      this.charge = Math.min(100, this.charge + 3.25 * weight);
      this.peak = Math.max(this.peak, this.charge);
      if (this.charge >= 100) {
        this.overdriveUntil = now + OVERDRIVE_DURATION_SEC;
        this.charge = 0;
        this.events.push({ type: 'overdriveStart', combo: this.combo, intensity: 1 });
      }
    }
  }

  private visibleNotes(now: number): RenderNoteState[] {
    const approach = computeApproachTimeSec(this.settings.hiSpeed);
    const { notes } = this.chart;
    const visible: RenderNoteState[] = [];
    // Search far enough back for a ribbon whose head passed the line but
    // whose tail is still approaching it.
    const earliest = now - 0.18 * approach - this.longestSustain;
    let low = 0, high = notes.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (notes[mid].timeSec < earliest) low = mid + 1;
      else high = mid;
    }
    for (let i = low; i < notes.length; i++) {
      const note = notes[i];
      if (note.timeSec > now + 1.05 * approach) break;
      const state = this.states.get(note) ?? 'upcoming';
      if (state === 'hit' && !note.durationSec && now >= note.timeSec) continue;
      const headProgress = 1 - (note.timeSec - now) / approach;
      const tailProgress = 1 - (note.timeSec + note.durationSec - now) / approach;
      // Include the full [-0.05, 1.18] window, plus partially visible
      // sustains. Requiring both endpoints inside would hide long rails
      // for their entire lifetime at high scroll speeds.
      if (headProgress < -0.05 || tailProgress > 1.18) continue;
      const { id, kind, channel, chordGroup, accent } = note;
      visible.push({ id, kind, channel, headProgress, tailProgress, state, chordGroup, accent });
    }
    return visible;
  }

  private camera(now: number): CameraTargetState {
    const target = { tiltRad: 0, rollRad: 0, zoomOffset: 0, warpIntensity: 0 };
    const scale = { full: 1, reduced: 0.4, static: 0 }[this.settings.cameraFx];
    if (!scale) return target;
    for (const cue of this.chart.cameraCues) {
      if (cue.timeSec > now) break;
      const x = (now - cue.timeSec) / cue.durationSec;
      if (x >= 1) continue;
      const envelope = Math.sin(Math.PI * x) ** 2 * cue.intensity;
      switch (cue.kind) {
        case 'tiltLeft': target.tiltRad -= envelope * 0.19; break;
        case 'tiltRight': target.tiltRad += envelope * 0.19; break;
        case 'rollFlip': target.rollRad += Math.sin(2 * Math.PI * x) * envelope * 0.89; break;
        case 'zoomIn': target.zoomOffset += envelope * 0.82; break;
        case 'zoomPulse': target.zoomOffset += envelope * 0.56; break;
        case 'tunnelWarp': target.warpIntensity += envelope; break;
        case 'reset': {
          const decay = 1 - x * x * (3 - 2 * x);
          target.tiltRad *= decay;
          target.rollRad *= decay;
          target.zoomOffset *= decay;
          target.warpIntensity *= decay;
          break;
        }
      }
    }
    target.tiltRad *= scale;
    target.rollRad *= scale;
    target.zoomOffset *= scale;
    target.warpIntensity = Math.min(1, target.warpIntensity) * scale;
    return target;
  }

  getSnapshot(): RenderSnapshot {
    const now = this.effectiveTime;
    const section = this.track.sections[Math.max(0, this.sectionIndex)];
    const beats = (now - section.startSec) * section.bpm / 60;
    const activeChannels = { ...this.pressed };
    const channelPressFlash = channelMap(0);
    for (const channel of ALL_CHANNELS) {
      const elapsed = Math.max(0, now - this.flashAt[channel]);
      channelPressFlash[channel] = Math.max(0, 1 - elapsed / 0.16);
      if (this.settings.autoplay) activeChannels[channel] = this.holds.has(channel) || elapsed < 0.068;
    }
    const overdriveActive = now < this.overdriveUntil;
    const multiplier = (this.combo >= 30 ? 4 : this.combo >= 10 ? 2 : 1) * (overdriveActive ? 2 : 1);
    const { usesRails, usesSlam, level } = this.chart.stats;
    this.frameEnd = this.events.length;
    return {
      mode: this.started ? 'playing' : 'backdrop', songTimeSec: this.time, durationSec: this.track.durationSec,
      beatPhase: beats - Math.floor(beats), bpm: section.bpm, sectionName: section.name, sectionIntensity: section.intensity,
      palette: this.track.palette, visibleNotes: this.visibleNotes(now), activeChannels, channelPressFlash,
      overdriveMeter: overdriveActive ? Math.min(100, 100 * (this.overdriveUntil - now) / OVERDRIVE_DURATION_SEC) : this.charge,
      overdriveActive, multiplier, combo: this.combo, maxCombo: this.maxCombo, ...this.score, health: this.health,
      cameraTarget: this.camera(now), recentJudgment: this.recent, recentTimingDeltas: this.timing.slice(-16),
      events: this.events.slice(), usesRails, usesSlam, trackTitle: this.track.title,
      difficultyLabel: this.chart.difficultyLabel, level, autoplay: this.settings.autoplay,
    };
  }

  buildResult(previousBest?: TrackRecord): PlayResult {
    const totalNotes = this.chart.notes.length;
    const n = Math.max(1, this.timing.length);
    const meanOffsetMs = this.timing.reduce((sum, x) => sum + x, 0) / n;
    const stdDevMs = Math.sqrt(this.timing.reduce((sum, x) => sum + (x - meanOffsetMs) ** 2, 0) / n);
    const isCleared = this.isFinished() && !this.isFailed();
    const isFullCombo = this.timing.length === totalNotes && !this.counts.miss && this.holds.size === 0;
    const score = this.score;
    return {
      trackId: this.track.id, trackTitle: this.track.title, difficulty: this.chart.difficulty,
      difficultyLabel: this.chart.difficultyLabel, level: this.chart.stats.level, ...score, maxCombo: this.maxCombo,
      totalNotes, counts: { ...this.counts }, isFullCombo, isAllPerfect: isFullCombo && !this.counts.great && !this.counts.good,
      isAutoplay: this.usedAutoplay, isCleared,
      isNewRecord: !this.usedAutoplay && isCleared && score.score > (previousBest?.bestScore ?? 0),
      meanOffsetMs, stdDevMs, timingErrorsMs: this.timing.slice(), overdrivePeak: this.peak,
      playbackRate: this.settings.playbackRate, timestamp: Date.now(),
    };
  }
}
