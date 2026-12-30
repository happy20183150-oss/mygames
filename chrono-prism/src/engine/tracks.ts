import type { SynthEvent, SynthVoice, TrackPalette, TrackScore, TrackSection, TrackSectionName } from '../shared/types';

const form: TrackSectionName[] = ['INTRO', 'VERSE', 'BUILD', 'DROP', 'BRIDGE', 'FINAL', 'OUTRO'];
const energy = [0.32, 0.58, 0.8, 0.96, 0.42, 1, 0.28];

// A two-bar call and response. Each pair is a sixteenth position and a scale
// degree (zero is tonic). Degrees can extend above or below the octave.
interface Arrangement {
  id: string;
  title: string;
  subtitle: string;
  genre: string;
  bpm: number;
  palette: TrackPalette;
  bars: number[];
  tonic: number;
  lead: SynthVoice;
  bass: SynthVoice;
  verse: string[];
  chorus: string[];
  hook: [number, number][];
  kicks: number[];
  walk: number[];
  arp: number[];
}

const scores: Arrangement[] = [
  {
    id: 'neon-horizon', title: 'NEON HORIZON', subtitle: 'Last light on the ringway',
    genre: 'Synthwave / Future Pop', bpm: 124, bars: [4, 8, 4, 8, 8, 8, 4],
    palette: { primary: '#26f7ff', secondary: '#ff3fb4', accent: '#ffd166', bgDeep: '#040718', fogColor: '#0a0f2e' },
    tonic: 33, lead: 'leadCrystal', bass: 'bassSub',
    verse: ['i9', 'III', 'VI', 'sus4'], chorus: ['VI', 'VII', 'i9', 'III', 'VI', 'iv', 'sus4', 'V'],
    hook: [[0, 4], [3, 5], [6, 7], [10, 4], [12, 2], [14, 3],
           [16, 4], [20, 1], [22, 2], [25, 1], [28, -1], [30, 0]],
    kicks: [0, 4, 8, 12], walk: [0, 2, 6, 8, 10, 14], arp: [0, 1, 2, 3, 2, 1, 3, 1],
  },
  {
    id: 'cybernetic-pulse', title: 'CYBERNETIC PULSE', subtitle: 'Circuit breaker',
    genre: 'Cyberpunk Electro', bpm: 142, bars: [4, 8, 8, 8, 8, 8, 4],
    palette: { primary: '#7dff4f', secondary: '#00e5ff', accent: '#ff7b24', bgDeep: '#040f0c', fogColor: '#081e1a' },
    tonic: 40, lead: 'leadCyber', bass: 'bassAcid',
    verse: ['i', 'i9', 'iv', 'VI'], chorus: ['i', 'VI', 'iv', 'V', 'i', 'III', 'VII', 'sus4'],
    hook: [[0, 0], [2, 0], [3, 7], [6, 4], [8, 0], [11, 2], [14, 3],
           [16, 2], [18, 2], [19, 9], [22, 7], [24, 5], [27, 4], [29, 2], [31, -1]],
    kicks: [0, 3, 6, 8, 11, 14], walk: [0, 3, 5, 6, 9, 11, 14, 15], arp: [0, 2, 1, 0, 3, 2, 0, 1],
  },
  {
    id: 'astral-lattice', title: 'ASTRAL LATTICE', subtitle: 'Constellations in free fall',
    genre: 'Future Bass / Melodic DnB', bpm: 164, bars: [4, 12, 8, 12, 8, 8, 4],
    palette: { primary: '#b36bff', secondary: '#36f4ff', accent: '#ff9ebd', bgDeep: '#0a0518', fogColor: '#190b33' },
    tonic: 38, lead: 'leadArtcore', bass: 'bassReese',
    verse: ['VI', 'III', 'sus2', 'i9'], chorus: ['iv', 'VII', 'III', 'VI', 'iv', 'i9', 'VI', 'VII'],
    hook: [[0, 5], [4, 7], [6, 8], [7, 9], [10, 7], [12, 5], [15, 4],
           [16, 3], [19, 1], [22, -1], [24, 1], [26, 3], [27, 4], [30, 6]],
    kicks: [0, 7, 10], walk: [0, 6, 7, 10, 13], arp: [3, 2, 1, 0, 1, 3, 2, 1],
  },
  {
    id: 'quantum-fracture', title: 'QUANTUM FRACTURE', subtitle: 'Split the continuum',
    genre: 'Hi-Tech Artcore', bpm: 185, bars: [4, 12, 8, 16, 8, 12, 4],
    palette: { primary: '#ff3366', secondary: '#68f8ff', accent: '#f2f7ff', bgDeep: '#11030a', fogColor: '#260717' },
    tonic: 37, lead: 'leadArtcore', bass: 'bassAcid',
    verse: ['i9', 'VII', 'VI', 'V'], chorus: ['VI', 'V', 'i', 'III', 'iv', 'i9', 'sus4', 'V'],
    hook: [[0, 2], [1, 4], [2, 7], [5, 5], [6, 4], [8, 2], [10, 0], [13, 2], [14, 3],
           [16, 4], [18, 1], [20, -1], [21, 1], [22, 4], [24, 8], [27, 7], [28, 6], [30, 4]],
    kicks: [0, 4, 7, 8, 12, 15], walk: [0, 2, 4, 6, 7, 10, 12, 14], arp: [0, 3, 1, 3, 2, 3, 1, 2],
  },
  {
    id: 'event-horizon-zero', title: 'EVENT HORIZON // ZERO', subtitle: 'Beyond the last photon',
    genre: 'Cyber Speedcore Boss', bpm: 212, bars: [8, 12, 8, 16, 4, 16, 4],
    palette: { primary: '#ffcf48', secondary: '#c16dff', accent: '#ffffff', bgDeep: '#080512', fogColor: '#1b0e2e' },
    tonic: 35, lead: 'leadHyper', bass: 'bassReese',
    verse: ['i', 'VI', 'iv', 'V'], chorus: ['i', 'i9', 'VI', 'VII', 'iv', 'VI', 'sus4', 'V'],
    hook: [[0, 7], [2, 0], [4, 7], [6, 6], [7, 5], [8, 4], [11, 0], [12, 2], [14, 4],
           [16, 8], [18, 1], [20, 8], [22, 7], [23, 6], [24, 5], [26, 4], [28, 2], [29, 1], [30, -1]],
    kicks: [0, 2, 4, 6, 8, 10, 12, 14], walk: [0, 3, 4, 6, 8, 10, 11, 12, 14], arp: [0, 2, 0, 3, 1, 3, 1, 2],
  },
];

const minor = [0, 2, 3, 5, 7, 8, 10];
// Semitones above the tonic. The first tone is the bass root, even
// when the pad is inverted to keep the inner voices close together.
const harmony: Record<string, number[]> = {
  i: [0, 3, 7, 10], i9: [0, 3, 10, 14], III: [3, 7, 10, 14],
  iv: [5, 8, 12, 15], V: [7, 11, 14, 17], VI: [8, 12, 15, 19],
  VII: [10, 14, 17, 20], sus4: [7, 12, 14, 17], sus2: [10, 12, 17, 20],
};
function register(pitch: number, low: number, high: number) {
  while (pitch < low) pitch += 12;
  while (pitch > high) pitch -= 12;
  return pitch;
}

function arrange(score: Arrangement): TrackScore {
  const { id, bpm, tonic } = score;
  const boss = id === 'event-horizon-zero';
  const sections: TrackSection[] = [];
  const synthEvents: SynthEvent[] = [];
  let durationSec = 0;
  for (const [index, name] of form.entries()) {
    const tempo = boss && name === 'BRIDGE' ? bpm / 2 : bpm;
    const startSec = durationSec;
    const bars = score.bars[index];
    const step = 15 / tempo;
    durationSec += bars * 16 * step;
    sections.push({ name, startSec, endSec: durationSec, intensity: energy[index], bpm: tempo });

    const hot = name === 'DROP' || name === 'FINAL';
    const quiet = name === 'INTRO' || name === 'OUTRO' || name === 'BRIDGE';
    const lift = name === 'BUILD' || name === 'BRIDGE';
    const progression = hot ? score.chorus
      : name === 'BUILD' ? ['iv', 'VI', 'sus4', 'V']
      : name === 'BRIDGE' ? ['III', 'VII', 'iv', 'sus4']
      : name === 'OUTRO' ? ['VI', 'VII', 'i9', 'i'] : score.verse;

    for (let bar = 0; bar < bars; bar++) {
      const last = bar === bars - 1;
      const chord = progression[bar % progression.length];
      const tones = harmony[chord];
      const root = tonic + tones[0];
      const pad = tones.map(n => register(tonic + n + 24, 55, 76)).sort((a, b) => a - b);
      const fade = name === 'OUTRO' ? 1 - bar * 0.21 : 1;
      // Leave a breath before each impact. The riser rings into the gap.
      const stop = lift && last ? 14 : 16;
      function play(voice: SynthVoice, tick: number, length: number, velocity: number, midi?: number, pan = 0) {
        if (tick >= stop) return;
        synthEvents.push({
          timeSec: startSec + (bar * 16 + tick) * step, voice,
          durationSec: Math.min(length, (voice === 'riser' ? 16 : stop) - tick) * step,
          velocity: Math.max(0.05, velocity * fade), pan,
          ...(midi === undefined ? {} : { midi }),
          ...(voice === 'padSupersaw' ? { midiChord: pad } : {}),
        });
      }

      if (bar % 4 === 0 && (hot || bar === 0)) play('crash', 0, 7, hot ? 0.87 : 0.45);
      if (lift && last) play('riser', 0, 16, 0.88);
      if (name === 'BUILD' && bar === bars - 2) play('riser', 0, 16, 0.44);
      if (hot && id === 'astral-lattice') {
        for (const t of [0, 6, 10]) play('padSupersaw', t, t === 6 ? 3 : 5, 0.58);
      } else {
        play('padSupersaw', 0, hot ? 13 : 15.8, quiet ? 0.54 : 0.38);
      }

      const kicks = hot ? score.kicks : quiet ? [0, 8] : name === 'BUILD' ? [0, 4, 8, 12] : score.kicks.filter(t => t % 2 === 0);
      if (!(name === 'OUTRO' && last)) {
        for (const t of kicks) play('kick', t, 1.5, t % 4 === 0 ? 0.98 : 0.76);
        if (hot && bar % 4 === 3 && !kicks.includes(15)) play('kick', 15, 1, 0.73);
        const rolling = lift && bar >= bars - 2;
        if (rolling) {
          for (let t = 0; t < stop; t += last ? 1 : 2) play('snare', t, 0.88, (last ? 0.47 : 0.25) + t * 0.033, undefined, (t % 3 - 1) * 0.26);
        } else {
          for (const t of quiet ? [8] : [4, 12]) {
            play('snare', t, 1.8, quiet ? 0.42 : 0.85);
            if (hot || bar % 2) play('clap', t, 1.5, 0.49, undefined, t === 4 ? -0.24 : 0.24);
          }
        }
        if (id === 'astral-lattice' && !quiet) play('snare', bar % 2 ? 9 : 15, 0.8, 0.26);
        for (let t = 0; t < 16; t += hot || rolling ? 1 : quiet ? 4 : 2) {
          const open = t % 4 === 2 && (hot || t === 14);
          play(open ? 'hihatOpen' : 'hihatClosed', t, open ? 1.55 : 0.5, open ? 0.53 : t % 2 ? 0.19 : 0.34, undefined, t % 4 ? 0.38 : -0.32);
        }
      }

      const bassLine = quiet ? [0, 8] : name === 'BUILD' ? [0, 4, 8, 12] : score.walk;
      for (const [i, t] of bassLine.entries()) {
        const nextRoot = tonic + harmony[progression[(bar + 1) % progression.length]][0];
        const pitch = t >= 14 && bar % 2 ? nextRoot - 1 : root + (i % 4 === 1 ? 12 : i % 4 === 3 ? 7 : 0);
        play(quiet ? 'bassSub' : score.bass, t, ((bassLine[i + 1] ?? 16) - t) * (quiet ? 0.94 : 0.76),
          t % 4 ? 0.61 : 0.81, register(pitch, 33, 55));
      }

      const stride = quiet ? 4 : hot || name === 'BUILD' ? 1 : 2;
      for (let t = 0; t < 16; t += stride) {
        const i = (t / stride + (bar % 2) * 4) % 8;
        const pitch = pad[score.arp[i]] + (i >= 4 ? 12 : 0);
        play('arpPluck', t, stride * 0.75, stride === 1 ? 0.28 : 0.41, register(pitch, 60, 91), i % 2 ? 0.58 : -0.58);
      }

      if (name === 'OUTRO' && last) {
        play(score.lead, 0, 12, 0.6, tonic + 36);
        continue;
      }
      if (name === 'INTRO' && bar < bars / 2) continue;
      const voice = id === 'quantum-fracture' && hot && bar % 4 >= 2 ? 'leadHyper' : score.lead;
      const phrase = score.hook.filter(([t], i) => Math.floor(t / 16) === bar % 2 &&
        (hot || t % 4 === 0 || (!quiet && i % 2 === 0)));
      for (const [i, [tick, degree]] of phrase.entries()) {
        const t = tick % 16;
        const gap = (phrase[i + 1]?.[0] ?? (bar % 2 + 1) * 16) - tick;
        // Answer every second phrase with a chord-tone cadence. The finale
        // lifts its response by a diatonic third and doubles the final call.
        const d = degree + (name === 'FINAL' && bar % 4 === 1 ? 2 : 0);
        const scaleIndex = (d + 7) % 7;
        const interval = chord === 'V' && scaleIndex === 6 ? 11 : minor[scaleIndex];
        const cadence = bar % 4 === 3 && t >= 12;
        const pitch = cadence ? pad[t < 14 ? 2 : 1] + 12 : tonic + 36 + interval + Math.floor(d / 7) * 12;
        const midi = register(pitch - (quiet ? 12 : 0), 64, 88);
        play(voice, t, gap * (quiet ? 0.94 : id === 'cybernetic-pulse' ? 0.59 : 0.82),
          hot ? (t % 4 ? 0.68 : 0.86) : 0.54, midi, bar % 2 ? 0.1 : -0.1);
        if (name === 'FINAL' && bar >= bars - 4 && t % 4 === 0)
          play('leadCrystal', t, gap * 0.66, 0.29, register(midi - 12, 64, 88), 0.34);
      }
    }
  }
  return {
    id, title: score.title, subtitle: score.subtitle, artist: 'CHRONO PRISM', genre: score.genre,
    bpm, bpmDisplay: boss ? '212 (106 HALF)' : String(bpm), durationSec,
    previewStartSec: sections[3].startSec, palette: { ...score.palette }, sections,
    synthEvents: synthEvents.sort((a, b) => a.timeSec - b.timeSec),
  };
}

export function buildAllTracks(): TrackScore[] {
  return scores.map(arrange);
}
