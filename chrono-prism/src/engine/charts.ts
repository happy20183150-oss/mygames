import { CORE_LANES, DIFFICULTY_META, DIFFICULTY_ORDER } from '../shared/constants';
import type { CameraCue, ChartNote, ChartStats, CompiledChart, DifficultyId, InputChannel, TrackScore } from '../shared/types';

const levels = [
  [2, 5, 8, 12, 15], [2, 5, 9, 12, 16], [3, 6, 10, 13, 16],
  [3, 6, 10, 13, 17], [4, 7, 11, 14, 18],
];
const patterns = [
  [0, 1, 2, 3, 2, 1, 0, 2], // stairs
  [1, 2, 1, 2, 0, 3, 0, 3], // alternating pairs
  [3, 1, 2, 0, 1, 3, 2, 0],
  [0, 3, 1, 2, 3, 0, 2, 1],
  [2, 0, 3, 1, 2, 1, 3, 0],
];

interface Pulse {
  timeSec: number;
  sounding?: boolean;
  lead?: number;
  kick?: boolean;
  snare?: boolean;
  bass?: boolean;
  arp?: boolean;
}

// Snap the score to local sixteenths, preserving a single timestamp for
// stacked hits. A new grid at each section keeps tempo changes exact.
function phrases(track: TrackScore) {
  let cursor = 0;
  return track.sections.map(section => {
    const step = 15 / section.bpm;
    const length = Math.round((section.endSec - section.startSec) / step);
    const grid: Pulse[] = Array.from({ length }, (_, t) => ({ timeSec: section.startSec + t * step }));
    while (cursor < track.synthEvents.length && track.synthEvents[cursor].timeSec < section.endSec) {
      const { timeSec, voice, midi } = track.synthEvents[cursor++];
      const pulse = grid[Math.round((timeSec - section.startSec) / step)];
      if (!pulse) continue;
      pulse.sounding = true;
      if (voice.startsWith('lead')) pulse.lead ??= midi;
      else if (voice.startsWith('bass')) pulse.bass = true;
      else if (voice === 'arpPluck') pulse.arp = true;
      else if (voice === 'kick' || voice === 'snare') pulse[voice] = true;
    }
    return { section, step, grid };
  });
}

function sanitize(candidates: ChartNote[], tier: number) {
  const notes: ChartNote[] = [];
  const ends = new Map<InputChannel, number>();
  const maxHeads = [1, 2, 3, 3, 4][tier];
  const maxFingers = [1, 2, 3, 4, 5][tier];
  // Stable order preserves authored priority (impact, ribbons, then keys).
  candidates.sort((a, b) => a.timeSec - b.timeSec);
  let group = 0;
  for (let i = 0; i < candidates.length;) {
    const time = candidates[i].timeSec;
    let fingers = 0;
    for (const end of ends.values()) if (end > time) fingers++;
    const stack: ChartNote[] = [];
    while (i < candidates.length && candidates[i].timeSec === time) {
      const note = candidates[i++];
      if (stack.length >= maxHeads || fingers >= maxFingers) continue;
      if (time - (ends.get(note.channel) ?? -Infinity) < 0.045) continue;
      ends.set(note.channel, time + note.durationSec);
      stack.push(note);
      fingers++;
    }
    if (stack.length > 1) {
      group++;
      for (const note of stack) note.chordGroup = group;
      stack.sort((a, b) => a.channel < b.channel ? -1 : 1);
    }
    notes.push(...stack);
  }
  return notes;
}

function statistics(notes: ChartNote[], duration: number, level: number): ChartStats {
  const buckets = Array<number>(32).fill(0);
  let peakNps = 0, left = 0, rails = 0, slams = 0, chords = 0, technical = 0;
  for (const [i, note] of notes.entries()) {
    while (note.timeSec - notes[left].timeSec >= 1 - 1e-9) left++;
    peakNps = Math.max(peakNps, i - left + 1);
    buckets[Math.min(31, Math.floor(note.timeSec * 32 / duration))]++;
    if (note.kind === 'rail') rails++;
    if (note.kind === 'slam') slams++;
    if (note.chordGroup !== undefined && note.chordGroup === notes[i - 1]?.chordGroup) chords++;
    const gap = note.timeSec - (notes[i - 1]?.timeSec ?? -1);
    if (note.durationSec || (gap > 0 && gap < 0.14)) technical++;
  }
  const maxBucket = Math.max(...buckets, 1);
  const avgNps = notes.length / duration;
  const scale = (x: number) => Math.min(100, Math.round(x * 100));
  return {
    level, totalNotes: notes.length, avgNps, peakNps, usesRails: rails > 0, usesSlam: slams > 0,
    densityBuckets: buckets.map(n => n / maxBucket),
    radar: {
      stream: scale((avgNps + peakNps / 2) / 21), tech: scale(technical / (duration * 8)),
      chord: scale(chords / (duration * 2.6)), rail: scale(rails / (duration * 0.72)),
      slam: scale(slams / (duration * 0.7)),
    },
  };
}

function compile(track: TrackScore, parsed: ReturnType<typeof phrases>, difficulty: DifficultyId): CompiledChart {
  const tier = DIFFICULTY_ORDER.indexOf(difficulty);
  const song = [124, 142, 164, 185, 212].indexOf(track.bpm);
  const variant = Math.max(0, song);
  const candidates: ChartNote[] = [];
  const cameraCues: CameraCue[] = [];
  const power = [0.11, 0.2, 0.48, 0.73, 1][tier];
  function cue(kind: CameraCue['kind'], timeSec: number, durationSec: number, intensity = 1) {
    cameraCues.push({ kind, timeSec, durationSec, intensity: intensity * power });
  }

  for (const { section, step, grid } of parsed) {
    const { name, startSec, endSec } = section;
    const hot = name === 'DROP' || name === 'FINAL';
    const calm = name === 'INTRO' || name === 'BRIDGE' || name === 'OUTRO';
    const build = name === 'BUILD';
    if (build) cue('zoomIn', startSec, endSec - startSec, 0.75);
    if (hot) {
      cue('zoomPulse', startSec, 6 * step);
      if (tier >= 2) cue('tunnelWarp', startSec, 24 * step);
      if (tier >= 3) cue('rollFlip', startSec + 8 * step, step * 12, name === 'FINAL' ? 1 : 0.8);
    }
    let laneIndex = 0;
    let previousLane = -1;
    for (const [pos, pulse] of grid.entries()) {
      const { timeSec, lead, kick, snare, arp, bass } = pulse;
      if (!pulse.sounding || timeSec < 1 || timeSec > track.durationSec - 0.8) continue;
      const bar = Math.floor(pos / 16);
      const t = pos % 16;
      const down = t === 0;
      const quarter = t % 4 === 0;
      const even = t % 2 === 0;
      const ending = pos >= grid.length - 16;
      const impact = down && (hot || build || bar === 0);
      const accent = down || (hot && snare);
      if ((build || name === 'BRIDGE') && ending && t >= 14) continue;
      if (name === 'OUTRO' && ending && t > 0) continue;

      function add(channel: InputChannel, ticks = 0) {
        const kind = channel === 'slam' ? 'slam' : channel.startsWith('rail') ? 'rail' : ticks ? 'hold' : 'tap';
        const durationSec = ticks ? Math.max(0.18, step * ticks) : 0;
        if (timeSec + durationSec > track.durationSec - 0.4) return;
        candidates.push({ id: `${track.id}:${difficulty}:${candidates.length}`, timeSec, durationSec, channel, kind, accent: !!accent });
      }

      const slam = tier >= 1 && (
        (impact && (bar % (tier >= 3 ? 1 : 2) === 0) && !calm) ||
        (tier >= 2 && down && !calm && bar % 4 === 0) ||
        (tier === 4 && hot && t === 8 && bar % 2 === 1)
      );
      if (slam) {
        add('slam');
        if (pos > 0) cue('zoomPulse', timeSec, 4 * step, 0.6);
      }

      const dual = tier >= 3 && hot && bar % 4 === 3 && t === 8;
      const ribbon = tier >= 2 && (
        (!calm && bar % 2 === 1 && t === 0) ||
        (name === 'BRIDGE' && bar % 2 === 0 && t === 0) ||
        (tier >= 3 && hot && bar % 2 === 0 && t === 6) ||
        (tier === 4 && !calm && bar % 4 === 2 && t === 12)
      );
      if (dual) {
        add('railL', 6);
        add('railR', 6);
        cue('tunnelWarp', timeSec, 8 * step, 0.72);
      } else if (ribbon) {
        const right = (Math.floor(bar / 2) + variant + (t ? 1 : 0)) % 2;
        const length = calm ? 12 : t === 12 ? 3 : tier === 2 ? 8 : 5;
        add(right ? 'railR' : 'railL', length);
        cue(right ? 'tiltRight' : 'tiltLeft', timeSec, (length + 1) * step);
      }

      // The first two tiers outline the beat. Higher tiers add the hook,
      // bass pickups, then the complete sixteenth runs and snare rolls.
      const melody = lead !== undefined;
      let key: boolean;
      if (tier === 0) key = t % 8 === 0 || (hot && quarter && (bar % 2 === 1 || !!snare));
      else if (tier === 1) key = calm ? t % 8 === 0 || (quarter && melody)
        : quarter || (even && (melody || (hot && !!kick)));
      else if (tier === 2) key = calm ? quarter || melody
        : (even && (quarter || hot || !!bass || !!kick || build)) || melody || !!snare;
      else if (tier === 3) key = calm ? even && (quarter || !!bass || melody) || melody
        : even || melody || !!kick || !!bass || !!snare || (hot && bar % 4 === 2);
      else key = calm ? even || melody || !!bass
        : even || melody || !!bass || !!snare || !!kick || !!arp || (bar % 2 === 1);
      if (!key || (tier === 1 && slam && bar !== 0) || (tier === 3 && dual)) continue;

      const pattern = patterns[(Math.floor(bar / 2) + variant + (hot ? 1 : 0)) % patterns.length];
      let lane = pattern[laneIndex++ % pattern.length];
      if (melody && tier < 3) lane = Math.min(3, Math.floor((lead - 64) / 6));
      if (bar % 2) lane = 3 - lane;
      if (lane === previousLane) lane = (lane + 2) % 4;
      previousLane = lane;

      const hold = (down && calm && bar % 2 === 1) ||
        (down && !hot && !build && bar % 4 === 2) ||
        (tier >= 2 && !calm && t === 8 && bar % 4 === 0) ||
        (tier >= 3 && !hot && t === 4 && bar % 2 === 0);
      add(CORE_LANES[lane], hold ? (tier < 2 ? 6 : calm ? 9 : 5) : 0);
      const chord = tier >= 2 && !dual && (
        (hot && down && bar % 2 === 0) ||
        (tier >= 3 && !calm && snare && quarter && (tier === 4 || t === 12)) ||
        (tier === 4 && (slam || (hot && t === 6) || (calm && down)))
      );
      if (chord) add(CORE_LANES[3 - lane]);
    }
  }
  const notes = sanitize(candidates, tier);
  return {
    trackId: track.id, difficulty, difficultyLabel: DIFFICULTY_META[difficulty].label,
    notes, cameraCues: cameraCues.sort((a, b) => a.timeSec - b.timeSec),
    stats: statistics(notes, track.durationSec, levels[variant][tier]),
  };
}

export function buildChartsForTrack(track: TrackScore): Record<DifficultyId, CompiledChart> {
  const parsed = phrases(track);
  const charts = {} as Record<DifficultyId, CompiledChart>;
  for (const difficulty of DIFFICULTY_ORDER) charts[difficulty] = compile(track, parsed, difficulty);
  return charts;
}
