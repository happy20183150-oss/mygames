import { describe, expect, it } from 'vitest';
import { OrbitalEngine, TRACK_CATALOG } from '../../src/engine';
import {
  BASE_APPROACH_SEC, BINARY_CHORD_GRACE_MS, DEFAULT_SETTINGS, FLICK_MIN_PX, MAX_SCORE, OVERDRIVE_DURATION_SEC,
} from '../../src/shared/constants';
import type { GameSettings, NoteKind, OrbitalNote } from '../../src/shared/types';

const { track, charts } = TRACK_CATALOG[0];
const chart = charts.overdrive;
const pick = (kind: NoteKind) => chart.notes.find(n => n.kind === kind)!;
const pulse = pick('pulse'), tether = pick('tether'), flick = pick('flick'), binary = pick('binary');
const at = (songTimeSec: number, pointerId = 1, clientX = 0, clientY = 0) =>
  ({ songTimeSec, pointerId, clientX, clientY, normX: 0.3, normY: 0.7 });

function setup(notes: OrbitalNote[], patch: Partial<GameSettings> = {}) {
  const engine = new OrbitalEngine();
  const totalJudgments = notes.length + notes.filter(n => n.kind === 'tether').length;
  engine.loadChart(track, { ...chart, notes, stats: { ...chart.stats, totalJudgments } }, { ...DEFAULT_SETTINGS, ...patch });
  engine.start();
  return engine;
}

describe('tether and pointer ownership', () => {
  const start = tether.timeSec, end = tether.endTimeSec;
  it('captures the owning pointer, tracks age and progress, and judges the exit separately', () => {
    const e = setup([tether]);
    e.handlePointerDown(at(start, 8));
    e.handlePointerUp(at(start, 9));
    e.update((start + end) / 2, 0.1);
    const s = e.getSnapshot();
    expect(s.comet).toMatchObject({ isOrbiting: true, activeNoteId: tether.id });
    expect(s.activeTouches).toEqual([{ pointerId: 8, normX: 0.3, normY: 0.7, ageSec: 0.1, isHoldingTether: true }]);
    expect(s.visibleNotes[0]).toMatchObject({ activeHold: true, state: 'orbiting' });
    expect(s.visibleNotes[0].releaseProgress).toBeCloseTo(0.5);
    e.handlePointerUp(at(end + 0.05, 8));
    expect(e.drainEvents().map(ev => ev.kind)).toEqual(['tether_capture', 'tether_release']);
    expect(e.getSnapshot().activeTouches).toHaveLength(0);
    expect(e.getSnapshot().visibleNotes[0]).toMatchObject({ judgment: 'prism', releaseJudgment: 'perfect', state: 'completed' });
    expect(e.buildResult()).toMatchObject({ score: 980000, isFullCombo: true, constellation: [{ judgment: 'perfect', orbit: tether.orbit }] });
  });

  it.each(['early', 'cancel', 'late'])('resolves %s release as one slip', type => {
    const e = setup([tether]);
    e.handlePointerDown(at(start));
    if (type === 'early') e.handlePointerUp(at(start + 0.01));
    if (type === 'cancel') e.handlePointerCancel(1, end);
    if (type === 'late') e.update(end + 0.17, 0.17);
    expect(e.getSnapshot().comet.slipFlash).toBeGreaterThan(0);
    expect(e.getSnapshot().activeTouches.some(t => t.isHoldingTether)).toBe(false);
    e.handlePointerUp(at(end + 0.2));
    expect(e.drainEvents().map(ev => ev.kind)).toEqual(['tether_capture', 'miss']);
    expect(e.buildResult()).toMatchObject({ isFullCombo: false, counts: { prism: 1, miss: 1 }, constellation: [{ judgment: 'miss' }] });
  });

  it('accounts for both lost judgments on an untouched orbit', () => {
    const e = setup([tether]);
    e.update(start + 0.17, 0);
    expect(e.getSnapshot().visibleNotes[0].state).toBe('missed');
    e.update(end + 0.2, 0);
    expect(e.buildResult()).toMatchObject({ counts: { miss: 2 }, timingDeltasMs: [], constellation: [{ judgment: 'miss' }] });
  });
});

describe('timing, gestures and feedback', () => {
  it.each([[32, 'prism'], [64, 'perfect'], [108, 'great'], [150, 'good'], [165, 'miss']] as const)(
    'classifies a pulse at the %i ms boundary as %s', (ms, grade) => {
      const e = setup([pulse]);
      e.handlePointerDown(at(pulse.timeSec - ms / 1000));
      expect(e.drainEvents()[0]).toMatchObject({ judgment: grade, deltaMs: -ms });
    });

  it('keeps snapshots side-effect free, drains once and restarts IDs', () => {
    const e = setup([pulse, tether]);
    e.handlePointerDown(at(pulse.timeSec));
    const first = e.getSnapshot();
    expect(e.getSnapshot()).toEqual(first);
    expect(e.drainEvents()).toEqual(first.events);
    expect(first.events[0]).toMatchObject({ id: 1, kind: 'pulse', judgment: 'prism' });
    expect(e.drainEvents()).toEqual([]);
    e.handlePointerDown(at(tether.timeSec, 2));
    expect(e.drainEvents()[0].id).toBe(2);
    expect(first.counts.prism).toBe(1);
    e.start();
    e.handlePointerDown(at(pulse.timeSec));
    expect(e.drainEvents()[0].id).toBe(1);
    e.loadChart(track, chart, DEFAULT_SETTINGS);
    e.handlePointerDown(at(pulse.timeSec));
    expect(e.drainEvents()[0].id).toBe(1);
  });

  it('applies the audio offset to input, movement and approach speed changes', () => {
    const e = setup([pulse, tether], { audioOffsetMs: 120 });
    const t = pulse.timeSec + 0.12;
    e.update(t - BASE_APPROACH_SEC, 0);
    expect(e.getSnapshot().visibleNotes[0].approachProgress).toBeCloseTo(0);
    e.updateSettings({ approachSpeed: 1.4 });
    expect(e.getSnapshot().visibleNotes).toHaveLength(0);
    e.handlePointerDown(at(t));
    expect(e.getSnapshot().comet.y).toBeCloseTo(pulse.y);
    e.handlePointerDown(at(tether.timeSec + 0.08, 2));
    e.handlePointerUp(at(tether.endTimeSec + 0.19, 2));
    expect(e.buildResult()).toMatchObject({
      timingDeltasMs: [0, -40, 70], earlyCount: 1, lateCount: 1, meanOffsetMs: 10,
      counts: { prism: 1, perfect: 1, great: 1 }, isFullCombo: true,
    });
  });

  it.each([[-0.1, 0], [0, 0.1]])('uses the better of flick onset %f and completion %f', (down, move) => {
    const e = setup([flick]);
    expect(flick.flickDir).toBe('right');
    e.handlePointerDown(at(flick.timeSec + down));
    e.handlePointerMove(at(flick.timeSec + move, 1, FLICK_MIN_PX - 1));
    expect(e.drainEvents()).toHaveLength(0);
    e.handlePointerMove(at(flick.timeSec + move, 1, FLICK_MIN_PX));
    e.handlePointerMove(at(flick.timeSec + move, 1, FLICK_MIN_PX + 1));
    expect(e.drainEvents()).toMatchObject([{ kind: 'flick', judgment: 'prism' }]);
  });

  it('reports the wrong swipe direction', () => {
    const e = setup([flick]);
    e.handlePointerDown(at(flick.timeSec));
    e.handlePointerMove(at(flick.timeSec, 1, -40));
    expect(e.drainEvents()[0]).toMatchObject({ kind: 'miss', subLabel: 'DIRECTION' });
  });

  it('reserves a binary onset until a distinct finger arrives, even beside another tap', () => {
    const t = binary.timeSec;
    const e = setup([binary, { ...pulse, timeSec: t + 0.11, endTimeSec: t + 0.11 }]);
    e.handlePointerDown(at(t));
    e.handlePointerDown(at(t + 0.01));
    expect(e.drainEvents()).toHaveLength(0);
    e.handlePointerDown(at(t + BINARY_CHORD_GRACE_MS / 1000, 2));
    expect(e.drainEvents()).toMatchObject([{ kind: 'binary', judgment: 'prism' }]);
    e.handlePointerDown(at(t + 0.11, 3));
    expect(e.drainEvents()).toMatchObject([{ kind: 'pulse' }]);
  });

  it('rejects expired chords and allows a single tap with one hand', () => {
    const e = setup([binary]);
    e.handlePointerDown(at(binary.timeSec));
    e.handlePointerDown(at(binary.timeSec + 0.076, 2));
    expect(e.drainEvents()).toHaveLength(0);
    e.update(binary.timeSec + 0.3, 0.3);
    expect(e.drainEvents()).toMatchObject([{ kind: 'miss' }]);
    e.start();
    e.updateSettings({ oneHandMode: true });
    e.handlePointerDown(at(binary.timeSec));
    expect(e.drainEvents()).toMatchObject([{ kind: 'binary', judgment: 'prism' }]);
  });

  it('handles both keyboard gestures', () => {
    const e = setup([flick, binary]);
    e.handleDirectionalFlick(flick.flickDir!, flick.timeSec);
    e.handleBinaryTrigger(binary.timeSec);
    expect(e.buildResult().isAllPrism).toBe(true);
  });
});

describe('full songs', () => {
  it('keeps a perfect-only run exactly at the 96% SS threshold', () => {
    const notes = chart.notes.filter(n => n.kind === 'pulse');
    const e = setup(notes);
    for (const n of notes) {
      e.handlePointerDown(at(n.timeSec + 0.05));
      e.handlePointerUp(at(n.timeSec + 0.06));
    }
    e.update(track.durationSec, 0);
    expect(e.buildResult()).toMatchObject({ score: 960000, accuracy: 96, grade: 'SS', isFullCombo: true });
  });

  it('activates drive for eight seconds and caps the combo multiplier at eight', () => {
    const e = setup(chart.notes.slice(0, 25), { autoplay: true });
    const times = chart.notes.flatMap(n => n.kind === 'tether' ? [n.timeSec, n.endTimeSec] : [n.timeSec]);
    e.update(times[19], 0);
    expect(e.getSnapshot()).toMatchObject({ overdriveActive: true, multiplier: 8, overdriveRemainingSec: OVERDRIVE_DURATION_SEC });
    expect(e.drainEvents().at(-1)?.kind).toBe('overdrive_start');
    e.update(times[19] + OVERDRIVE_DURATION_SEC, 0);
    expect(e.getSnapshot()).toMatchObject({ overdriveActive: false, multiplier: 4 });
  });

  it('fails at zero shield unless no-fail is enabled', () => {
    const e = setup(chart.notes);
    e.update(30, 30);
    expect(e.isFailed() && e.isFinished()).toBe(true);
    expect(e.buildResult()).toMatchObject({ counts: { miss: 10 }, grade: 'F' });
    e.start();
    e.updateSettings({ noFail: true });
    e.update(30, 30);
    expect(e.isFailed() || e.isFinished()).toBe(false);
    expect(e.getSnapshot().shield).toBe(0);
    const next = e.getSnapshot().visibleNotes.find(v => v.state === 'upcoming')!;
    e.handlePointerDown(at(next.note.timeSec));
    expect(e.getSnapshot().shield).toBe(2);
  });

  it('autoplays all 24 charts with exact timestamps even through skipped frames', () => {
    for (const item of TRACK_CATALOG) {
      for (const c of Object.values(item.charts)) {
        const e = new OrbitalEngine();
        e.loadChart(item.track, c, { ...DEFAULT_SETTINGS, autoplay: true });
        e.start();
        for (let t = 0; t < c.durationSec; t += 0.41) e.update(t, 0.41);
        e.update(c.durationSec, 0.41);
        expect(e.isFinished()).toBe(true);
        const result = e.buildResult();
        expect(result).toMatchObject({
          isAllPrism: true, isFullCombo: true, isNewBest: false, score: MAX_SCORE, accuracy: 100,
          grade: 'SSS+', maxCombo: c.stats.totalJudgments, counts: { prism: c.stats.totalJudgments },
        });
        expect(result.constellation).toHaveLength(c.notes.length);
        const events = e.drainEvents();
        expect(events.every((v, i) => v.id === i + 1 && v.deltaMs === 0)).toBe(true);
      }
    }
  });

  it('can play the densest chart entirely through touch events', () => {
    const item = TRACK_CATALOG[5];
    const c = item.charts.singularity;
    const e = new OrbitalEngine();
    e.loadChart(item.track, c, DEFAULT_SETTINGS);
    for (const n of c.notes) {
      const t = n.timeSec;
      e.handlePointerDown(at(t));
      if (n.kind === 'binary') {
        e.handlePointerDown(at(t + 0.02, 2));
        e.handlePointerUp(at(t + 0.03, 2));
      } else if (n.flickDir) {
        const [x, y] = { up: [0, -30], down: [0, 30], left: [-30, 0], right: [30, 0] }[n.flickDir];
        e.handlePointerMove(at(t + 0.03, 1, x, y));
      }
      e.handlePointerUp(at(n.kind === 'tether' ? n.endTimeSec : t + 0.04));
    }
    e.update(c.durationSec, 0.1);
    expect(e.buildResult()).toMatchObject({ isAutoplay: false, isAllPrism: true, isNewBest: true, score: MAX_SCORE });
  });
});
