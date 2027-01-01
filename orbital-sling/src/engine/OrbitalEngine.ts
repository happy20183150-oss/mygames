import type { IOrbitalEngine } from '../shared/contracts';
import {
  BASE_APPROACH_SEC, BINARY_CHORD_GRACE_MS, computeGrade, DEFAULT_SETTINGS, DIFFICULTY_META,
  FLICK_MIN_PX, JUDGMENT_WEIGHTS, JUDGMENT_WINDOWS_MS, MAX_SCORE, OVERDRIVE_DURATION_SEC,
} from '../shared/constants';
import type {
  ActiveTouchMarker, CompiledChart, ConstellationNode, FlickDirection, GameFeedbackEvent,
  GameSettings, JudgmentCounts, JudgmentKind, LastJudgmentInfo, NoteKind, OrbitalNote,
  PlayResult, PointerInputPayload, RenderSnapshot, TrackRecord, TrackScore, VisibleNoteState,
} from '../shared/types';
import { sampleTrajectory } from './pathBuilder';
import { mergeSettings } from './storage';

const MISS = JUDGMENT_WINDOWS_MS.miss / 1000;
const GRACE = BINARY_CHORD_GRACE_MS / 1000;
const EPS = 1e-9;
const recovery = { prism: 2, perfect: 1.5, great: 0.5, good: 0, miss: -10 };
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const emptyCounts = (): JudgmentCounts => ({ prism: 0, perfect: 0, great: 0, good: 0, miss: 0 });

interface Runtime {
  note: OrbitalNote;
  judgment?: JudgmentKind;
  releaseJudgment?: JudgmentKind;
  heldBy?: number;
  resolved: boolean;
}

interface Touch {
  marker: ActiveTouchMarker;
  downTime: number;
  x: number;
  y: number;
  target?: Runtime;
}

function classify(ms: number): JudgmentKind {
  for (const grade of ['prism', 'perfect', 'great', 'good'] as const) {
    if (Math.abs(ms) <= JUDGMENT_WINDOWS_MS[grade]) return grade;
  }
  return 'miss';
}

export class OrbitalEngine implements IOrbitalEngine {
  private track!: TrackScore;
  private chart!: CompiledChart;
  private settings = { ...DEFAULT_SETTINGS };
  private runtime: Runtime[] = [];
  private byId = new Map<number, Runtime>();
  private cursor = 0;
  private touches = new Map<number, Touch>();
  private pending?: { pointerId: number; time: number; target: Runtime };
  private events: GameFeedbackEvent[] = [];
  private eventId = 0;
  private transport = 0;
  private shield = 100;
  private gauge = 0;
  private driveUntil = -Infinity;
  private slipAt = -Infinity;
  private combo = 0;
  private maxCombo = 0;
  // Integer hundredths keep a pure PERFECT run exactly on the SS boundary.
  private earned = 0;
  private judged = 0;
  private usedAuto = false;
  private usedOneHand = false;
  private counts = emptyCounts();
  private last: LastJudgmentInfo | null = null;
  private deltas: number[] = [];
  private trail: ConstellationNode[] = [];

  loadChart(track: TrackScore, chart: CompiledChart, settings: GameSettings) {
    this.track = track;
    this.chart = chart;
    this.settings = mergeSettings(DEFAULT_SETTINGS, settings);
    this.start();
  }

  start() {
    this.runtime = this.chart.notes.map(note => ({ note, resolved: false }));
    this.byId = new Map(this.runtime.map(r => [r.note.id, r]));
    this.cursor = this.transport = this.eventId = 0;
    this.touches.clear();
    this.pending = undefined;
    this.events = [];
    this.shield = 100;
    this.gauge = this.combo = this.maxCombo = this.judged = this.earned = 0;
    this.driveUntil = this.slipAt = -Infinity;
    this.counts = emptyCounts();
    this.last = null;
    this.deltas = [];
    this.trail = [];
    this.usedAuto = this.settings.autoplay;
    this.usedOneHand = this.settings.oneHandMode;
  }

  updateSettings(partial: Partial<GameSettings>) {
    const before = this.settings;
    this.settings = mergeSettings(before, partial);
    this.usedAuto ||= this.settings.autoplay;
    this.usedOneHand ||= this.settings.oneHandMode;
    if (before.oneHandMode !== this.settings.oneHandMode || before.autoplay !== this.settings.autoplay) {
      this.pending = undefined;
    }
  }

  private get now() { return this.transport - this.settings.audioOffsetMs / 1000; }
  private get score() { return Math.round(MAX_SCORE * this.earned / (100 * Math.max(1, this.chart.stats.totalJudgments))); }
  private get accuracy() { return this.judged ? this.earned / this.judged : 100; }

  isFailed() { return this.shield <= 0 && !this.settings.noFail; }
  isFinished() { return this.isFailed() || this.transport >= this.chart.durationSec; }

  drainEvents() {
    const out = this.events;
    this.events = [];
    return out;
  }

  // All paths (input, timeout, autoplay) commit a judgment here exactly once.
  private judge(r: Runtime, time: number, forcedMiss?: string, timeout = false) {
    const n = r.note;
    const release = r.judgment !== undefined;
    const deltaMs = Math.round((time - (release ? n.endTimeSec : n.timeSec)) * 1e6) / 1000;
    const judgment = forcedMiss ? 'miss' : classify(deltaMs);
    const missed = judgment === 'miss';
    const subLabel = forcedMiss ?? (missed ? (deltaMs < 0 ? 'EARLY' : 'LATE') : undefined);
    if (release) r.releaseJudgment = judgment;
    else r.judgment = judgment;
    if (this.pending?.target === r) this.pending = undefined;
    if (missed || release) r.heldBy = undefined;
    r.resolved = release || n.kind !== 'tether';
    if (r.resolved) {
      const overall = JUDGMENT_WEIGHTS[r.judgment!] < JUDGMENT_WEIGHTS[judgment] ? r.judgment! : judgment;
      this.trail.push({
        x: n.x, y: n.y, exitX: n.exitX, exitY: n.exitY, orbit: n.orbit, kind: n.kind, judgment: overall,
      });
    }

    this.counts[judgment]++;
    this.judged++;
    this.earned += Math.round(100 * JUDGMENT_WEIGHTS[judgment]);
    this.combo = missed ? 0 : this.combo + 1;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    this.shield = Math.min(100, Math.max(0, this.shield + recovery[judgment]));
    if (missed) this.slipAt = time;
    // An untouched note has no measured input latency.
    if (!timeout && !forcedMiss) this.deltas.push(deltaMs);
    this.last = { kind: judgment, deltaMs, subLabel, atSongTimeSec: time };
    const event: GameFeedbackEvent = {
      id: ++this.eventId, judgment, deltaMs, combo: this.combo, subLabel,
      kind: missed ? 'miss' : n.kind === 'tether' ? (release ? 'tether_release' : 'tether_capture') : n.kind,
      x: release ? n.exitX : n.x, y: release ? n.exitY : n.y, midiNote: n.midiNote, flickDir: n.flickDir,
    };
    this.events.push(event);
    if (time >= this.driveUntil) {
      this.gauge = Math.max(0, this.gauge + (missed ? -8 : 5 * JUDGMENT_WEIGHTS[judgment]));
      if (this.gauge >= 100) {
        this.gauge = 0;
        this.driveUntil = time + OVERDRIVE_DURATION_SEC;
        this.events.push({ ...event, id: ++this.eventId, kind: 'overdrive_start' });
      }
    }
  }

  private advance(songTimeSec: number) {
    this.transport = songTimeSec;
    const time = this.now;
    if (this.pending && time > this.pending.time + GRACE + EPS) this.pending = undefined;
    // Process both ends of a hold even if a slow frame spans the entire orbit.
    while (this.cursor < this.runtime.length && !this.isFailed()) {
      const r = this.runtime[this.cursor];
      if (r.resolved) {
        this.cursor++;
        continue;
      }
      const release = r.judgment !== undefined;
      const due = release ? r.note.endTimeSec : r.note.timeSec;
      if (this.settings.autoplay) {
        if (time + EPS < due) break;
        this.judge(r, due, r.judgment === 'miss' ? 'SLIP' : undefined);
      } else {
        if (time <= due + MISS + EPS || this.pending?.target === r) break;
        this.judge(r, due + MISS, release ? (r.heldBy === undefined ? 'SLIP' : 'OVER') : 'LATE', true);
      }
    }
  }

  update(songTimeSec: number, dtSec: number) {
    for (const { marker } of this.touches.values()) marker.ageSec += Math.max(0, dtSec);
    this.advance(songTimeSec);
  }

  private nearest(time: number, kind?: NoteKind): Runtime | undefined {
    let distance = MISS + EPS;
    let target: Runtime | undefined;
    for (let i = this.cursor; i < this.runtime.length; i++) {
      const r = this.runtime[i];
      if (r.note.timeSec > time + MISS + EPS) break;
      if (r.judgment !== undefined || (kind && r.note.kind !== kind)) continue;
      const d = Math.abs(time - r.note.timeSec);
      if (d < distance) {
        distance = d;
        target = r;
      }
    }
    return target;
  }

  handlePointerDown(input: PointerInputPayload) {
    this.advance(input.songTimeSec);
    const { pointerId, normX, normY, clientX: x, clientY: y } = input;
    if (this.settings.autoplay || this.isFinished() || this.touches.has(pointerId)) return;
    const time = this.now;
    const touch: Touch = {
      marker: { pointerId, normX, normY, ageSec: 0, isHoldingTether: false }, downTime: time, x, y,
    };
    this.touches.set(pointerId, touch);
    if (this.pending && this.pending.pointerId !== pointerId) {
      const { target, time: onset } = this.pending;
      this.judge(target, Math.abs(onset - target.note.timeSec) < Math.abs(time - target.note.timeSec) ? onset : time);
      return;
    }
    const r = this.nearest(time);
    if (!r) return;
    switch (r.note.kind) {
      case 'binary':
        if (!this.settings.oneHandMode) {
          this.pending = { pointerId, time, target: r };
          return;
        }
        break;
      case 'flick':
        touch.target = r;
        return;
      case 'tether':
        touch.target = r;
        r.heldBy = pointerId;
        break;
    }
    this.judge(r, time);
  }

  handlePointerMove(input: PointerInputPayload) {
    this.advance(input.songTimeSec);
    const touch = this.touches.get(input.pointerId);
    if (!touch || this.settings.autoplay || this.isFinished()) return;
    touch.marker.normX = input.normX;
    touch.marker.normY = input.normY;
    const r = touch.target;
    if (!r || r.note.kind !== 'flick' || r.resolved) return;
    const dx = input.clientX - touch.x, dy = input.clientY - touch.y;
    if (Math.hypot(dx, dy) < FLICK_MIN_PX) return;
    const dir = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'up' : 'down');
    const t = r.note.timeSec;
    const at = Math.abs(t - touch.downTime) < Math.abs(t - this.now) ? touch.downTime : this.now;
    this.judge(r, at, dir !== r.note.flickDir ? 'DIRECTION' : undefined);
  }

  private lift(pointerId: number, songTimeSec: number, cancel: boolean) {
    this.advance(songTimeSec);
    const r = this.touches.get(pointerId)?.target;
    this.touches.delete(pointerId);
    if (this.pending?.pointerId === pointerId) this.pending = undefined;
    if (this.settings.autoplay || this.isFinished() || !r || r.heldBy !== pointerId) return;
    this.judge(r, this.now, cancel ? 'CANCEL' : this.now < r.note.endTimeSec - MISS ? 'EARLY' : undefined);
  }

  handlePointerUp(input: PointerInputPayload) { this.lift(input.pointerId, input.songTimeSec, false); }
  handlePointerCancel(pointerId: number, songTimeSec: number) { this.lift(pointerId, songTimeSec, true); }

  handleDirectionalFlick(dir: FlickDirection, songTimeSec: number) {
    this.advance(songTimeSec);
    if (this.settings.autoplay || this.isFinished()) return;
    const r = this.nearest(this.now, 'flick');
    if (r) this.judge(r, this.now, dir !== r.note.flickDir ? 'DIRECTION' : undefined);
  }

  handleBinaryTrigger(songTimeSec: number) {
    this.advance(songTimeSec);
    if (this.settings.autoplay || this.isFinished()) return;
    const r = this.nearest(this.now, 'binary');
    if (r) this.judge(r, this.now);
  }

  getSnapshot(): RenderSnapshot {
    const { chart, track, settings } = this;
    const time = this.now;
    const beat = (time - track.leadInSec) * track.bpm / 60;
    const section = track.sections.find(s => beat < s.endBeat) ?? track.sections[track.sections.length - 1];
    const approach = BASE_APPROACH_SEC / settings.approachSpeed;
    const visibleNotes: VisibleNoteState[] = [];
    for (const r of this.runtime) {
      const { note, judgment, releaseJudgment, resolved } = r;
      if (note.timeSec > time + approach) break;
      if (note.endTimeSec < time - 0.35) continue;
      const missed = judgment === 'miss' || releaseJudgment === 'miss';
      visibleNotes.push({
        note, judgment, releaseJudgment,
        state: missed ? 'missed' : resolved ? 'completed' : judgment ? 'orbiting' : 'upcoming',
        approachProgress: 1 + (time - note.timeSec) / approach,
        releaseProgress: note.kind === 'tether' ? clamp01((time - note.timeSec) / (note.endTimeSec - note.timeSec)) : 0,
        activeHold: !resolved && !missed && (r.heldBy !== undefined || (settings.autoplay && !!judgment && note.kind === 'tether')),
      });
    }
    const p = sampleTrajectory(chart.segments, time);
    const orbit = p.activeArcNoteId === null ? undefined : this.byId.get(p.activeArcNoteId)?.note.orbit;
    const holding = visibleNotes.some(v => v.activeHold && v.note.id === p.activeArcNoteId);
    const drive = Math.max(0, this.driveUntil - time);
    return {
      mode: 'playing', songTimeSec: time, durationSec: chart.durationSec, progress: clamp01(this.transport / chart.durationSec),
      beatPhase: beat - Math.floor(beat), bpm: track.bpm, sectionName: section.name, sectionIntensity: section.intensity,
      trackId: track.id, trackTitle: track.title, difficulty: chart.difficulty,
      difficultyLabel: DIFFICULTY_META[chart.difficulty].label, level: chart.stats.level, palette: track.palette,
      comet: {
        x: p.x, y: p.y, headingRad: p.headingRad, speed: p.speed, isOrbiting: !!orbit,
        activeNoteId: p.activeArcNoteId, activeStarX: orbit?.centerX ?? null, activeStarY: orbit?.centerY ?? null,
        orbitProgress: p.arcProgress, tension: holding ? 0.3 + 0.7 * p.arcProgress : 0,
        slipFlash: clamp01(1 - (time - this.slipAt) / 0.35),
      },
      visibleSegments: chart.segments.filter(s => s.endTimeSec >= time - 0.65 && s.startTimeSec <= time + approach),
      visibleNotes, constellationTrail: this.trail.slice(-32), events: this.events.slice(),
      activeTouches: Array.from(this.touches.values(), ({ marker, target }) => ({
        ...marker, isHoldingTether: target?.heldBy === marker.pointerId,
      })),
      score: this.score, combo: this.combo, maxCombo: this.maxCombo, accuracy: this.accuracy,
      grade: computeGrade(this.accuracy, this.isFailed()), shield: this.shield, overdriveGauge: this.gauge,
      overdriveActive: drive > 0, overdriveRemainingSec: drive,
      multiplier: (this.combo >= 20 ? 4 : this.combo >= 10 ? 2 : 1) * (drive > 0 ? 2 : 1),
      lastJudgment: this.last && { ...this.last }, counts: { ...this.counts }, isAutoplay: settings.autoplay,
      isOneHandMode: settings.oneHandMode, isNoFail: settings.noFail, showActionHints: settings.showActionHints,
    };
  }

  buildResult(previousBest?: TrackRecord): PlayResult {
    const { track, chart, deltas } = this;
    const isFailed = this.isFailed();
    const totalJudgments = chart.stats.totalJudgments;
    const isFullCombo = !isFailed && this.maxCombo === totalJudgments;
    return {
      trackId: track.id, trackTitle: track.title, trackSubtitle: track.subtitle,
      difficulty: chart.difficulty, difficultyLabel: DIFFICULTY_META[chart.difficulty].label, level: chart.stats.level,
      score: this.score, accuracy: this.accuracy, grade: computeGrade(this.accuracy, isFailed),
      maxCombo: this.maxCombo, totalJudgments, counts: { ...this.counts }, timingDeltasMs: deltas.slice(),
      meanOffsetMs: deltas.length ? deltas.reduce((sum, d) => sum + d, 0) / deltas.length : 0,
      earlyCount: deltas.filter(d => d < 0).length, lateCount: deltas.filter(d => d > 0).length,
      isFullCombo, isAllPrism: isFullCombo && this.counts.prism === totalJudgments,
      isFailed, isAutoplay: this.usedAuto, isOneHandMode: this.usedOneHand,
      isNewBest: !this.usedAuto && this.score > (previousBest?.bestScore ?? 0),
      previousBestScore: previousBest?.bestScore ?? null, constellation: this.trail.slice(),
      palette: track.palette, playedAt: new Date().toISOString(),
    };
  }
}
