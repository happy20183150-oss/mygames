import { describe, expect, it } from 'vitest';
import { TRACK_CATALOG, getTrackSummary, sampleTrajectory } from '../../src/engine';
import { compileChart } from '../../src/engine/charts';
import { DIFFICULTY_ORDER } from '../../src/shared/constants';

const ids = ['velvet-apogee', 'luminous-pendulum', 'solar-slingshot', 'aurora-filament', 'eclipse-waltz', 'singularity-halo'];
const bpms = [112, 126, 134, 158, 172, 192];

it('publishes the six original scores and all 24 charts', () => {
  expect(TRACK_CATALOG.map(s => s.track.id)).toEqual(ids);
  expect(TRACK_CATALOG.map(s => s.track.bpm)).toEqual(bpms);
  expect(new Set(TRACK_CATALOG.map(s => s.track.synthProfile)).size).toBe(6);
  expect(new Set(TRACK_CATALOG.map(s => s.track.palette.primary)).size).toBe(6);
  for (const summary of TRACK_CATALOG) {
    expect(getTrackSummary(summary.track.id)).toBe(summary);
    expect(Object.keys(summary.charts)).toEqual(DIFFICULTY_ORDER);
  }
});

for (const { track, charts } of TRACK_CATALOG) {
  describe(track.id, () => {
    const beatSec = 60 / track.bpm;
    it('keeps pitches diatonic, drum velocities valid, and sections on complete bars', () => {
      expect(track.sections.map(s => s.name)).toEqual(['INTRO', 'VERSE', 'BUILD', 'DROP', 'BRIDGE', 'CLIMAX', 'OUTRO']);
      expect(track.leadInSec).toBe(2);
      expect(track.sections[2].riser).toBe(true);
      expect(track.sections[3].dropHit && track.sections[5].dropHit).toBe(true);
      let end = 0;
      for (const s of track.sections) {
        expect(s.startBeat).toBe(end);
        expect(s.endBeat).toBeGreaterThan(end);
        expect(s.endBeat % 4).toBe(0);
        end = s.endBeat;
        const { chords, bass, lead, arp, kick, snare, hat } = s.pattern;
        expect([1, 2, 4]).toContain(chords.length);
        for (const row of [bass, lead, arp, kick, snare, hat]) expect(row).toHaveLength(16);
        for (const v of [...kick, ...snare, ...hat]) expect(v >= 0 && v <= 1).toBe(true);
        for (const n of [...chords.flat(), ...bass, ...lead, ...arp]) {
          if (n !== null) expect(track.scaleIntervals).toContain((n - track.rootMidi + 120) % 12);
        }
      }
      expect(track.durationSec).toBeGreaterThanOrEqual(track.leadInSec + end * beatSec + 1.5);
      expect(track.durationSec).toBeGreaterThanOrEqual(72);
      expect(track.durationSec).toBeLessThanOrEqual(82);
    });

    for (const [tier, difficulty] of DIFFICULTY_ORDER.entries()) {
      const chart = charts[difficulty];
      const { notes, segments, stats } = chart;
      it(`${difficulty} aligns beats, release gaps, difficulty and statistics`, () => {
        expect(compileChart(track, difficulty)).toEqual(chart);
        expect(notes[0].beat).toBe(0);
        expect(notes[0].timeSec).toBe(track.leadInSec);
        let peak = 0;
        notes.forEach((n, i) => {
          expect(n.timeSec).toBe(track.leadInSec + n.beat * beatSec);
          expect(n.beat * 4 % 1).toBe(0);
          expect(n.endTimeSec).toBeLessThan(track.durationSec);
          expect(track.scaleIntervals).toContain((n.midiNote - track.rootMidi + 120) % 12);
          if (n.kind === 'tether') {
            expect(n.endTimeSec).toBeGreaterThan(n.timeSec);
            const step = (n.endTimeSec - track.leadInSec) / beatSec * 4;
            expect(step).toBeCloseTo(Math.round(step), 8);
            if (notes[i + 1]) expect(notes[i + 1].timeSec - n.endTimeSec).toBeGreaterThanOrEqual(0.08);
          } else expect(n.endTimeSec).toBe(n.timeSec);
          if (i) expect(n.timeSec).toBeGreaterThan(notes[i - 1].timeSec);
          peak = Math.max(peak, notes.filter(other => other.beat >= n.beat && (other.beat - n.beat) * 60 < track.bpm).length);
        });
        const count = (kind: string) => notes.filter(n => n.kind === kind).length;
        expect(stats).toMatchObject({
          totalNotes: notes.length, totalJudgments: notes.length + count('tether'), peakNps: peak,
          tetherCount: count('tether'), pulseCount: count('pulse'), flickCount: count('flick'), binaryCount: count('binary'),
        });
        expect(stats.level).toBeGreaterThan(tier * 4);
        expect(stats.level).toBeLessThanOrEqual(tier * 4 + 4);
        expect(stats.tetherCount * stats.pulseCount).toBeGreaterThan(0);
        expect(stats.flickCount > 0).toBe(tier > 0);
        expect(stats.binaryCount > 0).toBe(tier > 1);
        if (tier === 0) {
          expect(notes.slice(0, 3).map(n => n.hintLabel)).toEqual(['タップ', '長押し→離す', 'タップ']);
          const actions = notes.flatMap(n => n.kind === 'tether' ? [n.timeSec, n.endTimeSec] : [n.timeSec]);
          expect(actions.every((t, i) => !i || t - actions[i - 1] >= beatSec - 1e-9)).toBe(true);
        }
        if (tier) {
          expect(notes.length).toBeGreaterThan(charts[DIFFICULTY_ORDER[tier - 1]].notes.length);
          expect(notes.find(n => n.kind === 'flick')?.hintLabel).toContain('フリック');
        }
        if (tier > 1) expect(notes.find(n => n.kind === 'binary')?.hintLabel).toBe('2本指タップ');
        expect(chart.previewPoints.length).toBeGreaterThanOrEqual(40);
        expect(chart.previewPoints.length).toBeLessThanOrEqual(80);
        expect(chart.previewPoints.every(p => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1)).toBe(true);
      });

      it(`${difficulty} joins each orbit at both exact tangents`, () => {
        expect(segments.filter(s => s.type === 'arc')).toHaveLength(stats.tetherCount);
        for (const [i, arc] of segments.entries()) {
          if (arc.type !== 'arc') continue;
          const before = segments[i - 1], after = segments[i + 1];
          if (before.type !== 'line' || after.type !== 'line') throw new Error('Missing tangent');
          expect(before.endTimeSec).toBe(arc.startTimeSec);
          expect(after.startTimeSec).toBe(arc.endTimeSec);
          expect(arc.radius).toBeGreaterThanOrEqual(56);
          expect(arc.radius).toBeLessThanOrEqual(145);
          for (const [x, y, heading, t] of [
            [before.endX, before.endY, before.headingRad, 0],
            [after.startX, after.startY, after.headingRad, 1],
          ]) {
            const theta = arc.startAngleRad + arc.sweepRad * t;
            expect(Math.hypot(x - arc.centerX - arc.radius * Math.cos(theta),
              y - arc.centerY - arc.radius * Math.sin(theta))).toBeLessThan(1e-6);
            expect(Math.abs(heading - theta - Math.sign(arc.sweepRad) * Math.PI / 2)).toBeLessThan(1e-6);
            expect(Math.acos(-Math.sin(heading))).toBeLessThanOrEqual(1.05);
          }
          const mid = sampleTrajectory(segments, (arc.startTimeSec + arc.endTimeSec) / 2);
          expect(sampleTrajectory([before], arc.startTimeSec).speed).toBeCloseTo(mid.speed, 6);
          expect(sampleTrajectory([after], arc.endTimeSec).speed).toBeCloseTo(mid.speed, 6);
          expect(mid.activeArcNoteId).toBe(arc.noteId);
          expect(mid.arcProgress).toBeCloseTo(0.5);
          expect(Math.hypot(mid.x - arc.centerX, mid.y - arc.centerY)).toBeCloseTo(arc.radius);
          expect(sampleTrajectory(segments, arc.endTimeSec).activeArcNoteId).toBeNull();
        }
        for (const time of [0, track.durationSec]) {
          const p = sampleTrajectory(segments, time);
          const q = sampleTrajectory(segments, time + (time ? 1 : -1));
          expect(Math.hypot(q.x - p.x, q.y - p.y)).toBeCloseTo(p.speed);
        }
      });
    }
  });
}
