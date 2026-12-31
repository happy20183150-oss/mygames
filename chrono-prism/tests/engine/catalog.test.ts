import { describe, expect, it } from 'vitest';
import { buildAllTracks, buildChartsForTrack, getTrackSummary, TRACK_CATALOG } from '../../src/engine';
import { ALL_CHANNELS, CORE_LANES, DIFFICULTY_ORDER } from '../../src/shared/constants';
import type { ChartNote, InputChannel, SynthVoice } from '../../src/shared/types';

const expected: Record<string, { leads: SynthVoice[]; levels: number[] }> = {
  'neon-horizon': { leads: ['leadCrystal'], levels: [2, 5, 8, 12, 15] },
  'mirage-arcade': { leads: ['leadCrystal', 'leadArtcore'], levels: [2, 5, 9, 12, 15] },
  'cybernetic-pulse': { leads: ['leadCyber'], levels: [2, 5, 9, 12, 16] },
  'astral-lattice': { leads: ['leadArtcore'], levels: [3, 6, 10, 13, 16] },
  'quantum-fracture': { leads: ['leadArtcore', 'leadHyper'], levels: [3, 6, 10, 13, 17] },
  'seraphim-protocol': { leads: ['leadArtcore', 'leadCrystal', 'leadHyper'], levels: [4, 7, 11, 14, 17] },
  'event-horizon-zero': { leads: ['leadHyper'], levels: [4, 7, 11, 14, 18] },
};

it('publishes seven reproducible scores and 35 charts in BPM order', () => {
  expect(TRACK_CATALOG.map(({ track }) => track.id)).toEqual(Object.keys(expected));
  expect(TRACK_CATALOG.map(({ track }) => track.bpm)).toEqual([124, 132, 142, 164, 185, 198, 212]);
  expect(TRACK_CATALOG.flatMap(({ charts }) => Object.keys(charts))).toHaveLength(35);
  expect(buildAllTracks()).toEqual(TRACK_CATALOG.map(entry => entry.track));
  expect(getTrackSummary('absent')).toBeUndefined();
  expect(getTrackSummary('seraphim-protocol')!.track.bpmDisplay).toBe('198');
  const boss = getTrackSummary('event-horizon-zero')!.track;
  expect(boss.bpmDisplay).toEqual('212 (106 HALF)');
  expect(boss.sections.map(section => section.bpm)).toEqual([212, 212, 212, 212, 106, 212, 212]);
});

const inRange = (n: number, min: number, max: number) => n >= min && n <= max;

it('uses the track ID for chart style and falls back by tempo for unknown songs', () => {
  const { track, charts } = getTrackSummary('mirage-arcade')!;
  expect(buildChartsForTrack({ ...track, bpm: 212 })).toEqual(charts);
  const fallback = buildChartsForTrack({ ...track, id: 'future-song', bpm: 180 });
  expect(DIFFICULTY_ORDER.map(d => fallback[d].stats.level)).toEqual(expected['quantum-fracture'].levels);
});

it.each([
  { id: 'mirage-arcade', maxSec: 86, intervals: [3, 4, 8, 9] },
  { id: 'seraphim-protocol', maxSec: 88, intervals: [7, 12] },
])('$id scores distinct hooks with harmonized choruses and a new final cadence', ({ id, maxSec, intervals }) => {
  const { track } = getTrackSummary(id)!;
  const [primary, counter, climax] = expected[id].leads;
  expect(inRange(track.durationSec, 78, maxSec)).toBe(true);
  function line(section: string, voice: SynthVoice) {
    const { startSec, endSec } = track.sections.find(s => s.name === section)!;
    return track.synthEvents.filter(e => e.voice === voice && e.timeSec >= startSec && e.timeSec < endSec);
  }
  const drop = line('DROP', primary);
  const final = line('FINAL', climax ?? primary);
  expect(drop.slice(0, 8).map(e => e.midi)).not.toEqual(line('VERSE', primary).slice(0, 8).map(e => e.midi));
  expect(final.slice(-6).map(e => e.midi)).not.toEqual(drop.slice(-6).map(e => e.midi));
  for (const [section, lead] of [['DROP', drop], ['FINAL', final]] as const) {
    const answer = line(section, counter);
    expect(answer.length).toBeGreaterThan(16);
    expect(answer.every(e => lead.some(n => n.timeSec === e.timeSec && intervals.includes(n.midi! - e.midi!)))).toBe(true);
  }
});

it('syncopates the disco bass, hats, rail sweeps and slams', () => {
  const { track, charts } = getTrackSummary('mirage-arcade')!;
  const step = 15 / track.bpm;
  const start = track.sections.find(s => s.name === 'VERSE')!.startSec;
  const bar = track.synthEvents.filter(e => e.timeSec >= start && e.timeSec < start + 16 * step);
  expect(bar.filter(e => e.voice === 'hihatOpen').map(e => Math.round((e.timeSec - start) / step))).toEqual([2, 6, 10, 14]);
  expect(bar.some(e => e.voice === 'snare' && e.velocity < 0.3)).toBe(true);
  expect(bar.find(e => e.voice === 'bassAcid')!.midi! - bar.find(e => e.voice === 'bassSub')!.midi!).toBe(12);
  const drop = track.sections.find(s => s.name === 'DROP')!;
  const notes = charts.hyper.notes.filter(n => n.timeSec >= drop.startSec && n.timeSec < drop.endSec);
  expect(notes.some(n => n.kind === 'rail' && n.durationSec >= 8 * step)).toBe(true);
  expect(notes.some(n => n.kind === 'slam' && Math.round((n.timeSec - drop.startSec) / step) % 4 === 2)).toBe(true);
});

it('drives the trance drop in sixteenths and rebuilds from a kick-free bridge into dual rails and chord slams', () => {
  const { track, charts } = getTrackSummary('seraphim-protocol')!;
  const step = 15 / track.bpm;
  const bar = track.synthEvents.filter(e => e.timeSec >= track.previewStartSec && e.timeSec < track.previewStartSec + 16 * step);
  expect(bar.filter(e => e.voice.startsWith('bass'))).toHaveLength(12);
  expect(bar.filter(e => e.voice === 'arpPluck')).toHaveLength(16);
  const bridge = track.sections.find(s => s.name === 'BRIDGE')!;
  const events = track.synthEvents.filter(e => e.timeSec >= bridge.startSec && e.timeSec < bridge.endSec);
  expect(events.some(e => e.voice === 'kick')).toBe(false);
  expect(events.filter(e => e.voice === 'snare').length).toBeGreaterThan(16);
  const final = track.sections.find(s => s.name === 'FINAL')!;
  const notes = charts.singularity.notes.filter(n => n.timeSec >= final.startSec && n.timeSec < final.endSec);
  expect(notes.some(n => n.channel === 'railL' && n.durationSec >= 8 * step &&
    notes.some(r => r.timeSec === n.timeSec && r.channel === 'railR' && r.durationSec === n.durationSec))).toBe(true);
  expect(notes.some(n => n.kind === 'slam' &&
    notes.filter(k => k.timeSec === n.timeSec && CORE_LANES.includes(k.channel)).length >= 2)).toBe(true);
});

for (const { track, charts } of TRACK_CATALOG) {
  const { leads, levels } = expected[track.id];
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
        .toEqual(expect.arrayContaining(['kick', 'crash', leads[0]]));
      const voices = [...new Set(track.synthEvents.map(e => e.voice))];
      expect(voices).toEqual(expect.arrayContaining([
        'kick', 'snare', 'clap', 'hihatClosed', 'hihatOpen', 'crash', 'padSupersaw',
        'bassSub', 'arpPluck', 'riser', ...leads,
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
        expect(stats.level).toBe(levels[tier]);
        expect(stats.densityBuckets).toHaveLength(32);
        expect(Math.max(...stats.densityBuckets)).toBe(1);
        expect(stats.densityBuckets.every(n => inRange(n, 0, 1))).toBe(true);
        expect(Object.values(stats.radar).every(n => inRange(n, 0, 100))).toBe(true);
        expect(stats.usesRails).toBe(tier >= 2);
        expect(stats.usesSlam).toBe(tier >= 1);
        expect(notes.some(n => n.kind === 'hold')).toBe(true);
        expect(notes.some(n => n.kind === 'slam')).toBe(tier >= 1);
        for (const rail of ['railL', 'railR']) expect(notes.some(n => n.channel === rail)).toBe(tier >= 2);
        expect(new Set(notes.map(n => n.channel))).toEqual(new Set([
          ...CORE_LANES, ...(tier >= 1 ? ['slam'] : []), ...(tier >= 2 ? ['railL', 'railR'] : []),
        ]));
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
