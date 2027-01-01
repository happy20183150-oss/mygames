import type { SynthProfileId, TrackScore } from '../shared/types';

export type VoiceKind =
  | 'kick' | 'snare' | 'hat' | 'openHat'
  | 'bass' | 'lead' | 'arp' | 'pad' | 'riser' | 'drop';

/** One flattened synth note. Times are song seconds at playback rate 1. */
export interface ScoreEvent {
  timeSec: number;
  durationSec: number;
  voice: VoiceKind;
  notes: number[];
  velocity: number;
  pan: number;
  intensity: number;
}

export interface CompiledScore {
  events: readonly ScoreEvent[];
  profile: SynthProfileId;
}

const STEPS = 16;
const BEATS_PER_BAR = 4;
const STEP_BEATS = BEATS_PER_BAR / STEPS;

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const pick = (row: readonly number[] | undefined, i: number): number => clamp01(row?.[i] ?? 0);

/** How many steps a melodic note rings: until the next one, up to `cap`. */
function gapSteps(row: readonly (number | null)[], from: number, cap: number): number {
  let n = 1;
  while (n < cap && row[(from + n) % row.length] == null) n++;
  return n;
}

/**
 * Song time 0 is the start of the transport; beat 0 sounds after `leadInSec`,
 * which is the same grid charts are compiled on.
 */
export function compileScore(track: TrackScore): CompiledScore {
  const beatSec = 60 / track.bpm;
  const at = (beat: number): number => track.leadInSec + beat * beatSec;
  const events: ScoreEvent[] = [];
  const push = (
    beat: number, beats: number, voice: VoiceKind, notes: number[],
    velocity: number, intensity: number, pan = 0,
  ): void => {
    events.push({ timeSec: at(beat), durationSec: beats * beatSec, voice, notes, velocity, pan, intensity });
  };

  for (const section of track.sections) {
    const { pattern, startBeat, endBeat } = section;
    const power = clamp01(section.intensity);
    const loud = 0.62 + 0.38 * power;

    if (section.dropHit) push(startBeat, 4, 'drop', [track.rootMidi], loud, power);
    if (section.riser) {
      const span = Math.min(16, endBeat - startBeat);
      push(endBeat - span, span, 'riser', [track.rootMidi + 12], 0.55 + 0.35 * power, power);
    }

    for (let bar = startBeat; bar < endBeat - 1e-6; bar += BEATS_PER_BAR) {
      const barIndex = Math.round((bar - startBeat) / BEATS_PER_BAR);
      const chordCount = pattern.chords.length;
      for (let c = 0; c < chordCount; c++) {
        const span = BEATS_PER_BAR / chordCount;
        const beat = bar + c * span;
        const notes = pattern.chords[c];
        if (beat >= endBeat || notes.length === 0) continue;
        push(beat, Math.min(span, endBeat - beat), 'pad', notes, loud, power);
      }

      for (let i = 0; i < STEPS; i++) {
        const beat = bar + i * STEP_BEATS;
        if (beat >= endBeat - 1e-6) break;
        const downbeat = i % 4 === 0;

        const kick = pick(pattern.kick, i);
        if (kick > 0) push(beat, STEP_BEATS, 'kick', [], kick * loud, power);
        const snare = pick(pattern.snare, i);
        if (snare > 0) push(beat, STEP_BEATS, 'snare', [], snare * loud, power);
        const hat = pick(pattern.hat, i);
        if (hat > 0) {
          const open = i % 4 === 2 && hat >= 0.72;
          push(beat, STEP_BEATS, open ? 'openHat' : 'hat', [], hat * loud, power, i % 2 ? 0.24 : -0.12);
        }

        const bass = pattern.bass[i];
        if (bass != null) {
          push(beat, gapSteps(pattern.bass, i, 4) * STEP_BEATS * 0.94, 'bass', [bass], loud, power);
        }
        const lead = pattern.lead[i];
        if (lead != null) {
          const vel = (downbeat ? 0.96 : 0.82) * loud;
          push(beat, gapSteps(pattern.lead, i, 5) * STEP_BEATS * 0.95, 'lead', [lead], vel, power, 0.06);
        }
        const arp = pattern.arp[i];
        if (arp != null) {
          const pan = Math.sin((i + barIndex * 3) * 1.9) * 0.62;
          push(beat, STEP_BEATS * 1.6, 'arp', [arp], (downbeat ? 0.86 : 0.66) * loud, power, pan);
        }
      }
    }
  }

  events.sort((a, b) => a.timeSec - b.timeSec);
  return { events, profile: track.synthProfile };
}

export function lowerBound(events: readonly ScoreEvent[], t: number): number {
  let lo = 0;
  let hi = events.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (events[mid].timeSec < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
