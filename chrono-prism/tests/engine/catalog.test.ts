import { describe, expect, it } from 'vitest';
import { buildAllTracks, buildChartsForTrack, getTrackSummary, TRACK_CATALOG } from '../../src/engine';
import { ALL_CHANNELS, CORE_LANES, DIFFICULTY_ORDER } from '../../src/shared/constants';
import type { ChartNote, InputChannel } from '../../src/shared/types';

it('publishes five reproducible scores and resolves catalog IDs', () => {
  expect(TRACK_CATALOG.map(({ track }) => track.bpm)).toEqual([124, 142, 164, 185, 212]);
  expect(buildAllTracks()).toEqual(TRACK_CATALOG.map(entry => entry.track));
  expect(getTrackSummary('absent')).toBeUndefined();
  const boss = getTrackSummary('event-horizon-zero')!.track;
  expect(boss.bpmDisplay).toEqual('212 (106 HALF)');
  expect(boss.sections.map(section => section.bpm)).toEqual([212, 212, 212, 212, 106, 212, 212]);
});

const inRange = (n: number, min: number, max: number) => n >= min && n <= max;
const leadVoices = [
  ['leadCrystal'], ['leadCyber'], ['leadArtcore'], ['leadArtcore', 'leadHyper'], ['leadHyper'],
];
const levels = [[2, 4], [5, 7], [8, 11], [12, 14], [15, 18]];
for (const [song, { track, charts }] of TRACK_CATALOG.entries()) {
  describe(track.id, () => {
    it('has a continuous form, full instrumentation and a drop preview', () => {
      expect(inRange(track.durationSec, 72, 92)).toBe(true);
      expect(track.sections.map(s => s.name)).toEqual(['INTRO', 'VERSE', 'BUILD', 'DROP', 'BRIDGE', 'FINAL', 'OUTRO']);
      let end = 0;
      for (const section of track.sections) {
        expect(section.startSec).toBe(end);
        expect(section.endSec).toBeGreaterThan(section.startSec);
        expect(inRange(section.intensity, 0, 1)).toBe(true);
        end = section.endSec;
      }
      expect(end).toBe(track.durationSec);
      expect(track.previewStartSec).toBe(track.sections[3].startSec);
      expect(track.synthEvents.filter(e => e.timeSec === track.previewStartSec).map(e => e.voice))
        .toEqual(expect.arrayContaining(['kick', 'crash', leadVoices[song][0]]));
      const voices = [...new Set(track.synthEvents.map(e => e.voice))];
      expect(voices).toEqual(expect.arrayContaining([
        'kick', 'snare', 'clap', 'hihatClosed', 'hihatOpen', 'crash', 'padSupersaw',
        'bassSub', 'arpPluck', 'riser', ...leadVoices[song],
      ]));
      expect(track.synthEvents.length).toBeGreaterThan(1200);
      expect(track.synthEvents.every((event, i, events) => {
        const { midi, midiChord, voice, velocity, pan, timeSec, durationSec } = event;
        if (timeSec < (events[i - 1]?.timeSec ?? 0) || durationSec <= 0 ||
          timeSec + durationSec > track.durationSec + 1e-8 || !inRange(velocity, 0.05, 1) ||
          !inRange(pan ?? 0, -1, 1)) return false;
        if (midi !== undefined && !Number.isInteger(midi)) return false;
        if (voice === 'padSupersaw') return midiChord && midiChord.length >= 3 && midiChord.every(n => Number.isInteger(n) && inRange(n, 55, 76));
        if (voice.startsWith('bass')) return inRange(midi!, 33, 55);
        if (voice.startsWith('lead')) return inRange(midi!, 64, 88);
        if (voice === 'arpPluck') return inRange(midi!, 60, 91);
        return true;
      })).toBe(true);
    });

    it('compiles deterministically with strictly increasing levels and density', () => {
      expect(buildChartsForTrack(track)).toEqual(charts);
      expect(Object.keys(charts)).toEqual(DIFFICULTY_ORDER);
      for (let tier = 1; tier < 5; tier++) {
        const stats = charts[DIFFICULTY_ORDER[tier]].stats;
        const previous = charts[DIFFICULTY_ORDER[tier - 1]].stats;
        expect(stats.level).toBeGreaterThan(previous.level);
        expect(stats.avgNps).toBeGreaterThan(previous.avgNps);
      }
    });

    for (const [tier, difficulty] of DIFFICULTY_ORDER.entries()) {
      it(`${difficulty} is playable, correctly grouped and accurately measured`, () => {
        const { stats, notes, cameraCues } = charts[difficulty];
        expect(stats.totalNotes).toBe(notes.length);
        expect(stats.avgNps).toBeCloseTo(notes.length / track.durationSec);
        expect(inRange(stats.level, levels[tier][0], levels[tier][1])).toBe(true);
        expect(stats.densityBuckets).toHaveLength(32);
        expect(Math.max(...stats.densityBuckets)).toBe(1);
        expect(stats.densityBuckets.every(n => inRange(n, 0, 1))).toBe(true);
        expect(Object.values(stats.radar).every(n => inRange(n, 0, 100))).toBe(true);
        expect(stats.usesRails).toBe(tier >= 2);
        expect(stats.usesSlam).toBe(tier >= 1);
        expect(notes.some(n => n.kind === 'hold')).toBe(true);
        expect(notes.some(n => n.kind === 'slam')).toBe(tier >= 1);
        for (const rail of ['railL', 'railR']) expect(notes.some(n => n.channel === rail)).toBe(tier >= 2);
        if (!tier) expect(notes.every(n => CORE_LANES.includes(n.channel))).toBe(true);
        if (tier >= 3) expect(cameraCues.map(c => c.kind)).toEqual(expect.arrayContaining(['zoomPulse', 'tunnelWarp', 'rollFlip']));
        expect(new Set(notes.map(n => n.id)).size).toBe(notes.length);
        const ends = new Map<InputChannel, number>();
        const stacks = new Map<number, ChartNote[]>();
        const musicalTimes = new Set(track.synthEvents.map(e => e.timeSec));
        let peak = 0, first = 0;
        for (const [i, note] of notes.entries()) {
          const { timeSec, durationSec, kind, channel } = note;
          const prev = notes[i - 1];
          if (prev && (prev.timeSec > timeSec || (prev.timeSec === timeSec && prev.channel >= channel))) throw Error('sort ' + note.id);
          if (!ALL_CHANNELS.includes(channel) || !musicalTimes.has(timeSec)) throw Error('off grid ' + note.id);
          if (timeSec - (ends.get(channel) ?? -Infinity) < 0.045) throw Error('collision ' + note.id);
          if (timeSec + durationSec > track.durationSec) throw Error('late ' + note.id);
          if (kind === 'hold' || kind === 'rail' ? durationSec < 0.18 : durationSec !== 0) throw Error('duration ' + note.id);
          ends.set(channel, timeSec + durationSec);
          if (!stacks.has(timeSec)) stacks.set(timeSec, []);
          stacks.get(timeSec)!.push(note);
          while (timeSec - notes[first].timeSec >= 1 - 1e-9) first++;
          peak = Math.max(peak, i - first + 1);
        }
        expect(peak).toBe(stats.peakNps);
        const groups = new Set<number>();
        for (const stack of stacks.values()) {
          if (stack.length > [1, 2, 3, 3, 4][tier]) throw Error('oversized chord');
          const group = stack[0].chordGroup;
          if (stack.length === 1 ? group !== undefined :
            group === undefined || !Number.isInteger(group) || groups.has(group) || stack.some(n => n.chordGroup !== group))
            throw Error('bad chord group ' + stack[0].id);
          if (group !== undefined) groups.add(group);
        }
      });
    }
  });
}
