import { describe, expect, it } from 'vitest';
import { getTrackSummary, RhythmEngine, TRACK_CATALOG } from '../../src/engine';
import { DEFAULT_SETTINGS, DIFFICULTY_ORDER, MAX_SCORE, OVERDRIVE_DURATION_SEC } from '../../src/shared/constants';
import type { ChartNote, GameSettings, InputChannel } from '../../src/shared/types';

const { track, charts } = getTrackSummary('neon-horizon')!;

function note(timeSec = 1, channel: InputChannel = 'lane0', durationSec = 0): ChartNote {
  const kind = channel === 'slam' ? 'slam' : channel.startsWith('rail') ? 'rail' : durationSec ? 'hold' : 'tap';
  return { id: channel + timeSec, timeSec, channel, durationSec, kind };
}

function game(notes: ChartNote[] = [note()], settings: Partial<GameSettings> = {}) {
  const engine = new RhythmEngine();
  engine.loadChart(track, { ...charts.drift, notes }, { ...DEFAULT_SETTINGS, ...settings });
  engine.start();
  return engine;
}

describe('showcase and live chart completion', () => {
  for (const entry of TRACK_CATALOG) {
    for (const difficulty of DIFFICULTY_ORDER) {
      const chart = entry.charts[difficulty];
      it(`autoplays ${entry.track.id} / ${difficulty} perfectly across irregular frames`, () => {
        const engine = new RhythmEngine();
        engine.loadChart(entry.track, chart, { ...DEFAULT_SETTINGS, autoplay: true, audioOffsetMs: 37 });
        engine.start();
        let hits = 0, slams = 0, flashes = 0, ticks = 0, drives = 0, sections = 0;
        for (let t = 0, i = 0; t < entry.track.durationSec; i++) {
          const dt = i % 47 === 0 ? 0.275 : 1 / 60;
          t = Math.min(entry.track.durationSec, t + dt);
          engine.update(t, dt);
          const frame = engine.getSnapshot();
          for (const event of frame.events) {
            if (event.type === 'hit') {
              hits++;
              if (frame.channelPressFlash[event.channel!] > 0) flashes++;
            }
            if (event.type === 'slam') slams++;
            if (event.type === 'holdTick') ticks++;
            if (event.type === 'overdriveStart') drives++;
            if (event.type === 'sectionChange') sections++;
          }
        }
        expect(engine.isFinished()).toBe(true);
        expect(engine.isFailed()).toBe(false);
        expect(hits).toBe(chart.notes.length);
        expect(slams).toBe(chart.notes.filter(n => n.channel === 'slam').length);
        expect(flashes).toBeGreaterThan(0);
        expect(ticks).toBeGreaterThan(0);
        expect(drives).toBeGreaterThan(0);
        expect(sections).toBe(7);
        expect(engine.getSnapshot().recentTimingDeltas).toEqual(Array(16).fill(0));
        const result = engine.buildResult();
        expect(result).toMatchObject({
          score: 1_000_000, accuracy: 100, grade: 'SSS+', maxCombo: hits, totalNotes: hits,
          isAllPerfect: true, isFullCombo: true, isAutoplay: true, isCleared: true, isNewRecord: false,
          counts: { prism: hits, perfect: 0, great: 0, good: 0, miss: 0 }, meanOffsetMs: 0, stdDevMs: 0,
        });
        expect(result.timingErrorsMs).toHaveLength(hits);
      });
    }
  }

  it('processes a one-frame jump across the entire boss chart', () => {
    const { track, charts } = getTrackSummary('event-horizon-zero')!;
    const engine = new RhythmEngine();
    engine.loadChart(track, charts.singularity, { ...DEFAULT_SETTINGS, autoplay: true });
    engine.start();
    engine.update(track.durationSec, 0);
    expect(engine.buildResult()).toMatchObject({ score: MAX_SCORE, isFullCombo: true, isCleared: true });
  });

  it.each(['seraphim-protocol', 'event-horizon-zero'])('plays %s / singularity with every press and release', id => {
    const { track, charts } = getTrackSummary(id)!;
    const engine = new RhythmEngine();
    engine.loadChart(track, charts.singularity, DEFAULT_SETTINGS);
    engine.start();
    const inputs = charts.singularity.notes.flatMap(n => [
      { at: n.timeSec, channel: n.channel, down: true },
      { at: n.timeSec + (n.durationSec || 0.03), channel: n.channel, down: false },
    ]).sort((a, b) => a.at - b.at);
    for (const { at, down, channel } of inputs) {
      engine.update(at, 0);
      if (down) engine.handleInputDown(channel, at);
      else engine.handleInputUp(channel, at);
    }
    engine.update(track.durationSec, 0);
    expect(engine.isFinished()).toBe(true);
    expect(engine.buildResult()).toMatchObject({
      score: MAX_SCORE, accuracy: 100, grade: 'SSS+', isAllPerfect: true, isNewRecord: true,
      isFullCombo: true, isAutoplay: false, counts: { prism: charts.singularity.notes.length, miss: 0 },
    });
  });
});

describe('timing and judgment', () => {
  it.each([
    [-155, 'miss'], [-136, 'miss'], [-135, 'good'], [-91, 'good'], [-90, 'great'], [-51, 'great'],
    [-50, 'perfect'], [-26, 'perfect'], [-25, 'prism'], [0, 'prism'], [25, 'prism'], [26, 'perfect'],
    [50, 'perfect'], [51, 'great'], [90, 'great'], [91, 'good'], [135, 'good'], [136, 'miss'], [155, 'miss'],
  ] as const)('scores %i ms as %s', (delta, judgment) => {
    const engine = game();
    engine.handleInputDown('lane0', 1 + delta / 1000);
    const recent = engine.getSnapshot().recentJudgment;
    expect(recent?.judgment).toBe(judgment);
    expect(recent?.deltaMs).toBeCloseTo(delta);
    expect(engine.buildResult().counts[judgment]).toBe(1);
  });

  it('ignores an early stray, resolves the nearest note, and expires an untouched head once', () => {
    const engine = game([note(), note(1.1)]);
    engine.handleInputDown('lane0', 0.84);
    expect(engine.getSnapshot().recentJudgment).toBeNull();
    engine.handleInputUp('lane0', 0.85);
    engine.handleInputDown('lane0', 1.09);
    expect(engine.getSnapshot().recentJudgment?.deltaMs).toBeCloseTo(-10);
    engine.update(1.16, 0.07);
    engine.update(2, 0.84);
    expect(engine.buildResult().counts).toMatchObject({ prism: 1, miss: 1 });
  });

  it('compensates both offset signs and applies the current scroll speed', () => {
    const engine = game([note(), note(2)], { audioOffsetMs: 80 });
    engine.update(0.58, 0);
    expect(engine.getSnapshot().visibleNotes[0].headProgress).toBeCloseTo(0.5);
    engine.updateSettings({ hiSpeed: 13 });
    expect(engine.getSnapshot().visibleNotes[0].headProgress).toBeCloseTo(0);
    engine.handleInputDown('lane0', 1.08);
    engine.handleInputUp('lane0', 1.09);
    engine.updateSettings({ audioOffsetMs: -80 });
    engine.handleInputDown('lane0', 1.92);
    expect(engine.buildResult().counts.prism).toBe(2);
    expect(engine.getSnapshot().visibleNotes).toHaveLength(0);
  });

  it('weights accuracy independently from combo, reports population deviation and respects PBs', () => {
    const engine = game([note(), note(2), note(3), note(4), note(5)]);
    for (const t of [1, 2.04, 2.93, 4.11, 5.145]) {
      engine.handleInputDown('lane0', t);
      engine.handleInputUp('lane0', t + 0.01);
    }
    engine.update(track.durationSec, 0);
    const result = engine.buildResult();
    expect(result.score).toBe(616000);
    expect(result.accuracy).toBeCloseTo(61.6);
    expect(result.meanOffsetMs).toBeCloseTo(45);
    expect(result.stdDevMs).toBeCloseTo(Math.sqrt((45 ** 2 + 5 ** 2 + 115 ** 2 + 65 ** 2 + 100 ** 2) / 5));
    expect(result.maxCombo).toBe(4);
    expect(result.isNewRecord).toBe(true);
    expect(engine.buildResult({
      bestScore: 616000, bestGrade: 'C', bestAccuracy: 61.6, maxCombo: 4, plays: 1, fullCombo: false, allPerfect: false,
    }).isNewRecord).toBe(false);
  });
});

describe('sustains and feedback', () => {
  it.each(['lane1', 'railR'] as const)('ticks %s and accepts release at the grace boundary', channel => {
    const engine = game([note(1, channel, 0.8)]);
    engine.update(0.9, 0);
    expect(engine.getSnapshot().visibleNotes[0].tailProgress).toBeCloseTo(0.1);
    engine.handleInputDown(channel, 1);
    expect(engine.getSnapshot().visibleNotes[0].state).toBe('holding');
    engine.update(1.41, 0.41);
    expect(engine.getSnapshot().events.filter(e => e.type === 'holdTick')).toHaveLength(4);
    engine.handleInputUp(channel, 1.665);
    expect(engine.getSnapshot().activeChannels[channel]).toBe(false);
    engine.update(track.durationSec, 0);
    expect(engine.buildResult()).toMatchObject({ score: MAX_SCORE, isFullCombo: true, counts: { prism: 1, miss: 0 } });
  });

  it('shows the head and tail of a rail longer than the entire approach window', () => {
    const engine = game([note(1, 'railL', 1.5)], { hiSpeed: 18 });
    engine.update(0.7, 0);
    const head = engine.getSnapshot().visibleNotes[0];
    expect(head.headProgress).toBeCloseTo(1 - 0.3 / 0.38);
    expect(head.tailProgress).toBeLessThan(-0.05);
    engine.handleInputDown('railL', 1);
    engine.update(2.31, 0);
    const tail = engine.getSnapshot().visibleNotes[0];
    expect(tail.state).toBe('holding');
    expect(tail.tailProgress).toBeCloseTo(0.5);
    engine.update(2.6, 0);
    expect(engine.getSnapshot().visibleNotes).toHaveLength(0);
  });

  it('replaces provisional head credit on premature release and never double counts', () => {
    const engine = game([note(1, 'lane2', 1)]);
    engine.handleInputDown('lane2', 1);
    engine.handleInputUp('lane2', 1.4);
    engine.handleInputUp('lane2', 1.41);
    expect(engine.getSnapshot().recentJudgment?.judgment).toBe('miss');
    engine.update(track.durationSec, 0);
    expect(engine.buildResult()).toMatchObject({
      score: 0, accuracy: 0, isFullCombo: false, counts: { prism: 0, miss: 1 }, timingErrorsMs: [0],
    });
  });

  it('delivers between-frame input once and keeps earlier snapshots stable', () => {
    const engine = game([note(1, 'slam')]);
    engine.update(0.92, 0);
    const before = engine.getSnapshot();
    engine.handleInputDown('slam', 1);
    engine.update(1.01, 0.09);
    const frame = engine.getSnapshot();
    expect(frame.events.map(e => e.type)).toEqual(['hit', 'slam']);
    expect(frame.events[1]).toEqual({ type: 'slam', channel: 'slam', judgment: 'prism', intensity: 1, combo: 1 });
    expect(engine.getSnapshot().events).toEqual(frame.events);
    expect(before.events.map(e => e.type)).toEqual(['sectionChange']);
    engine.update(1.02, 0.01);
    expect(engine.getSnapshot().events).toHaveLength(0);
    expect(frame.events).toHaveLength(2);
  });

  it('ramps to 8x, then expires on the exact clock boundary', () => {
    const engine = game(Array.from({ length: 31 }, (_, i) => note(i + 1)), { autoplay: true });
    for (const [t, multiplier] of [[1, 1], [10, 2], [30, 4], [31, 8]]) {
      engine.update(t, 0);
      expect(engine.getSnapshot().multiplier).toBe(multiplier);
    }
    expect(engine.getSnapshot().events.some(e => e.type === 'overdriveStart')).toBe(true);
    expect(engine.getSnapshot().overdriveMeter).toBe(100);
    engine.update(31 + OVERDRIVE_DURATION_SEC, 0);
    expect(engine.getSnapshot()).toMatchObject({ multiplier: 4, overdriveMeter: 0, overdriveActive: false });
  });

  it('scales camera motion without accumulating drift', () => {
    const engine = game([], { autoplay: true });
    engine.update(track.previewStartSec + 0.3, 0);
    const full = engine.getSnapshot().cameraTarget.zoomOffset;
    expect(full).toBeGreaterThan(0);
    engine.updateSettings({ cameraFx: 'reduced' });
    expect(engine.getSnapshot().cameraTarget.zoomOffset).toBeCloseTo(0.4 * full);
    engine.updateSettings({ cameraFx: 'static' });
    expect(Object.values(engine.getSnapshot().cameraTarget)).toEqual([0, 0, 0, 0]);
  });

  it('fails at zero health unless no-fail is enabled and resets on restart', () => {
    const notes = Array.from({ length: 16 }, (_, i) => note(i + 1));
    const engine = game(notes);
    engine.update(17, 0);
    expect(engine.isFailed()).toBe(true);
    expect(engine.isFinished()).toBe(true);
    expect(engine.buildResult()).toMatchObject({ grade: 'F', isCleared: false });
    engine.start();
    expect(engine.getSnapshot()).toMatchObject({ health: 100, combo: 0, score: 0, recentJudgment: null });
    engine.updateSettings({ noFail: true });
    engine.update(17, 0);
    expect(engine.isFailed()).toBe(false);
    expect(engine.isFinished()).toBe(false);
    engine.update(track.durationSec, 0);
    expect(engine.buildResult()).toMatchObject({ counts: { miss: 16 }, isCleared: true });
  });
});
