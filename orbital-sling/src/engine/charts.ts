import { DIFFICULTY_ORDER } from '../shared/constants';
import type { CompiledChart, DifficultyId, FlickDirection, OrbitalNote, SynthProfileId, TrackScore } from '../shared/types';
import { buildPath, sampleTrajectory, type Cue } from './pathBuilder';

// Each cell is one sixteenth. '-' is the release beat, not part of the hold.
// Patterns begin with a steering tap or a straight gate and end before the
// next downbeat. This keeps release space independent of section transitions.
type Phrases = { quiet: string[]; verse: string[]; peak: string[] };
const rhythms: Record<DifficultyId, Phrases> = {
  drift: {
    quiet: ['p... ..t. .... -...', 'p... .... p... ....'],
    verse: ['p... t... .... -...', 'p... .... p... p...', 'p... ..t. .... -...'],
    peak: ['p... t... ..-. ....', 'p... p... p... p...', 'p... t... .... -...', 'p... ..p. .... p...'],
  },
  groove: {
    quiet: ['p... t... .... -...', 'p... ..p. p... f...'],
    verse: ['p... t... ..-. p.p.', 'p.p. p... f... ..p.', 'p... ..t. -.p. f...', 'p... p.p. p... t.-.'],
    peak: ['p.p. t.-. p... f.p.', 'p... f.p. p.p. f...', 'p.p. t... ...- ..p.', 'p.f. p... t.-. p.p.'],
  },
  overdrive: {
    quiet: ['p... t... ..-. p.p.', 'p.p. p... f... p...'],
    verse: ['p.p. t.-. p.p. f.p.', 'p.f. p.p. t.-. p.p.', 'p..p p.f. p..p p.f.', 'p.p. p.p. t... ..-.'],
    peak: ['b... p.p. t.-. p.f.', 'p.p. f.p. b... p.pp', 'b.p. t.-. p.f. p.p.', 'p.pp p.f. t.-. p.f.'],
  },
  singularity: {
    quiet: ['p.p. t.-. p.p. f.p.', 'p.f. p.p. t... ..-.'],
    verse: ['p.pp t.-. p.pp t.-.', 'pp.p f.p. p.pp f.p.', 'p.p. t.-. pp.p p.f.', 'p.pp p.f. t.-. p.pp'],
    peak: ['b.p. t.-. p.f. f.pp', 'pppp f.p. b.p. t.-.', 'b.p. f.f. pp.p p.pp', 'p.pp t.-. p.pp t.-.'],
  },
};

// Answer the main hook every fourth bar. The four reductions retain the
// phrasing of each lead, e.g. the waltz leans into steps 0, 6 and 12.
const hooks: Record<SynthProfileId, Record<DifficultyId, string>> = {
  celestial_pop: {
    drift: 'p... p... p... p...', groove: 'p... f.p. t.-. p.p.',
    overdrive: 'b..p f.p. t.-. p.p.', singularity: 'b..p f.p. p.pp f.p.',
  },
  glass_house: {
    drift: 'p... t... .... -...', groove: 'p.p. p.f. p.p. p.f.',
    overdrive: 'b..p p.f. p..p p.f.', singularity: 'bp.p p.f. pp.p p.f.',
  },
  starlight_funk: {
    drift: 'p... ..p. .... p...', groove: 'p... ..f. p.p. p.p.',
    overdrive: 'b..p .p.p .p.p f..p', singularity: 'b..p .ppp .p.p f.pp',
  },
  liquid_dnb: {
    drift: 'p... p... ..p. ....', groove: 'p... f.p. ..p. p.p.',
    overdrive: 'b.p. p.p. .pf. p..p', singularity: 'b.pp p.pp .pf. pp.p',
  },
  artcore_waltz: {
    drift: 'p... ..p. .... p...', groove: 'p.p. ..f. p.p. f...',
    overdrive: 'b.pp ..f. p.pp f.p.', singularity: 'b.pp .pf. p.pp f.pp',
  },
  hyper_halo: {
    drift: 'p... p... p... p...', groove: 'p.p. f.p. t.-. p.p.',
    overdrive: 'b.pp .pp. p..p f.p.', singularity: 'b.pp .pp. p.pp f.pp',
  },
};

const arrows = { right: '→', left: '←', up: '↑', down: '↓' };

function writeCues(track: TrackScore, difficulty: DifficultyId): Cue[] {
  const cues: Cue[] = [];
  const bank = rhythms[difficulty];
  const at = (beat: number) => track.leadInSec + beat * (60 / track.bpm);
  let flicks = 0, binaries = 0;
  for (const section of track.sections) {
    const { pattern } = section;
    const bars = section.dropHit ? bank.peak : section.intensity < 0.5 ? bank.quiet : bank.verse;
    for (let start = section.startBeat; start < section.endBeat; start += 4) {
      const bar = (start - section.startBeat) / 4;
      let row = section.dropHit && bar % 4 === 3 ? hooks[track.synthProfile][difficulty] : bars[bar % bars.length];
      if (section.name === 'CLIMAX' && start + 4 === section.endBeat) {
        row = difficulty === 'drift' ? 'p... t... .... -...' :
          difficulty === 'groove' ? 'p.p. t... .... .-..' : 'b.p. t... .... .-..';
      } else if (section.name === 'BUILD' && start + 4 === section.endBeat) {
        row = bank.verse[1];
        if (difficulty === 'singularity') row = 'p.p. p.p. p.pp pppp';
      } else if (section.name === 'OUTRO' && start + 4 === section.endBeat) {
        row = 'p... .... t... ..-.';
      }
      const cells = Array.from(row.replaceAll(' ', ''));
      // Let the score choose pickups and ghost taps on the denser charts.
      if (difficulty === 'singularity' && section.intensity > 0.5) {
        for (const j of [1, 5, 9, 13]) {
          if (cells[j] === '.' && cells[j - 1] === 'p' && cells[j + 1] === 'p'
            && (pattern.lead[j] !== null || pattern.hat[j] >= 0.44)) cells[j] = 'p';
        }
      }
      if (bar % 2 === 1 && difficulty !== 'drift') {
        // Chase a syncopated bass attack instead of a straight eighth.
        for (const j of [2, 6, 10, 14]) {
          if (cells[j] === 'p' && cells[j + 1] === '.' && cells[j - 1] === '.'
            && pattern.bass[j + 1] !== null && pattern.bass[j] === null
            && (difficulty === 'singularity' || (j < 14 && cells[j + 2] === '.'))) {
            cells[j] = '.';
            cells[j + 1] = 'p';
          }
        }
      }
      for (let i = 0; i < 16; i++) {
        const token = cells[i];
        if (token === '.' || token === '-') continue;
        const kind = token === 't' ? 'tether' : token === 'f' ? 'flick' : token === 'b' ? 'binary' : 'pulse';
        const beat = start + i / 4;
        const chord = pattern.chords[Math.floor(i * pattern.chords.length / 16)];
        const cue: Cue = {
          id: cues.length + 1, kind, beat, timeSec: at(beat),
          endTimeSec: kind === 'tether' ? at(start + cells.indexOf('-', i) / 4) : at(beat),
          midiNote: pattern.lead[i] ?? pattern.arp[i] ?? chord[(i >> 1) % chord.length] + 12,
          accent: i === 0 || pattern.kick[i] >= 0.85 || pattern.snare[i] >= 0.85,
        };
        if (kind === 'flick') {
          const directions: FlickDirection[] = ['right', 'left', 'up', 'right', 'left', 'right', 'up', 'left'];
          cue.flickDir = section.dropHit ? (flicks % 2 ? 'left' : 'right') : directions[flicks % directions.length];
          if (flicks++ === 0) cue.hintLabel = `フリック ${arrows[cue.flickDir]}`;
        } else if (kind === 'binary') {
          cue.binarySpan = section.name === 'CLIMAX' ? 144 : 120;
          if (binaries++ === 0) cue.hintLabel = '2本指タップ';
        } else if (difficulty === 'drift' && cues.length < 3) {
          cue.hintLabel = kind === 'tether' ? '長押し→離す' : 'タップ';
        }
        cues.push(cue);
      }
    }
  }
  return cues;
}

function peakDensity(notes: OrbitalNote[]): number {
  let left = 0, peak = 0;
  notes.forEach((note, right) => {
    while (note.timeSec - notes[left].timeSec >= 1 - 1e-9) left++;
    peak = Math.max(peak, right - left + 1);
  });
  return peak;
}

export function compileChart(track: TrackScore, difficulty: DifficultyId): CompiledChart {
  const cues = writeCues(track, difficulty);
  const { notes, segments } = buildPath(cues, track.bpm, track.durationSec);
  const counts = { tether: 0, pulse: 0, binary: 0, flick: 0 };
  for (const n of notes) counts[n.kind]++;
  const points = Array.from({ length: 64 }, (_, i) =>
    sampleTrajectory(segments, track.leadInSec + i / 63 * (notes[notes.length - 1].endTimeSec - track.leadInSec)));
  const xs = points.map(p => p.x), ys = points.map(p => p.y);
  const minX = Math.min(...xs), minY = Math.min(...ys);
  const width = Math.max(1, Math.max(...xs) - minX), height = Math.max(1, Math.max(...ys) - minY);
  return {
    trackId: track.id, difficulty, leadInSec: track.leadInSec, durationSec: track.durationSec, notes, segments,
    previewPoints: points.map(p => ({ x: (p.x - minX) / width, y: (p.y - minY) / height })),
    stats: {
      level: 4 * DIFFICULTY_ORDER.indexOf(difficulty) + (track.bpm < 125 ? 1 : track.bpm < 150 ? 2 : track.bpm < 180 ? 3 : 4),
      totalNotes: notes.length, totalJudgments: notes.length + counts.tether, peakNps: peakDensity(notes),
      tetherCount: counts.tether, pulseCount: counts.pulse, flickCount: counts.flick, binaryCount: counts.binary,
    },
  };
}
