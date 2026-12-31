import type { SynthEvent, SynthVoice, TrackPalette, TrackScore, TrackSection, TrackSectionName } from '../shared/types';

const form: TrackSectionName[] = ['INTRO', 'VERSE', 'BUILD', 'DROP', 'BRIDGE', 'FINAL', 'OUTRO'];
const energy = [0.32, 0.58, 0.8, 0.96, 0.42, 1, 0.28];

const scales = {
  minor: [0, 2, 3, 5, 7, 8, 10],
  major: [0, 2, 4, 5, 7, 9, 11],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  harmonicMinor: [0, 2, 3, 5, 7, 8, 11],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
};
// One row per bar. Degrees are relative to the tonic, counting across octaves.
type Hook = [tick: number, degree: number, length?: number, accidental?: number][][];
type Chord = keyof typeof harmony;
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
  verse: Chord[];
  chorus: Chord[];
  bridgeChords?: Chord[];
  buildChords?: Chord[];
  outroChords?: Chord[];
  groove?: 'disco' | 'trance';
  mode?: keyof typeof scales;
  // Compact two-bar call and response, or independently scored parts.
  hook?: [number, number][];
  verseHook?: Hook;
  chorusHook?: Hook;
  counterHook?: Hook;
  finalCadence?: { lead: Hook; counter: Hook };
  bridgeHook?: Hook;
  buildHook?: Hook;
  counterVoice?: SynthVoice;
  finalVoice?: SynthVoice;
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
    id: 'mirage-arcade', title: 'MIRAGE ARCADE', subtitle: 'Midnight glass boulevard',
    genre: 'Future Funk / Neon City Groove', bpm: 132, bars: [4, 8, 4, 8, 8, 8, 4],
    palette: { primary: '#19f5c8', secondary: '#ff6fa5', accent: '#ffe27a', bgDeep: '#041117', fogColor: '#0a232c' },
    tonic: 36, mode: 'major', groove: 'disco', lead: 'leadCrystal', counterVoice: 'leadArtcore', bass: 'bassSub',
    verse: ['Imaj7', 'III7', 'vi9', 'iii7', 'IVmaj7', 'iii7', 'ii7', 'V11'],
    chorus: ['IVmaj7', 'iii7', 'ii7', 'V11', 'Imaj7', 'III7', 'vi9', 'V11'],
    buildChords: ['IVmaj7', 'iii7', 'ii7', 'V11'],
    bridgeChords: ['ii9', 'V13', 'ii9', 'V13', 'iii7', 'VI7', 'ii7', 'V11'],
    outroChords: ['Imaj7', 'vi9', 'V11', 'Imaj7'],
    // Short pickups, then a held tonic. G# turns E7 back towards Am.
    verseHook: [
      [[2, 2], [5, 4, 1], [7, 5], [10, 4], [14, 2]],
      [[1, 1], [4, 2, 2], [9, 1], [11, -1], [14, 4, 2, 1]],
      [[0, 5, 4], [6, 4], [9, 2], [11, 0], [14, -1]],
      [[3, 1], [6, 2, 1], [8, 4, 4], [15, 2]],
      [[2, 3], [5, 5, 1], [7, 7], [10, 5], [14, 4]],
      [[1, 2], [4, 4, 2], [9, 6], [11, 4], [14, 2]],
      [[0, 3, 4], [6, 5], [9, 3], [11, 1], [14, 0]],
      [[2, 1], [5, 3], [8, 5, 3], [13, 4], [15, 2]],
    ],
    chorusHook: [
      [[0, 7, 5], [6, 5], [9, 4], [11, 5], [14, 7]],
      [[0, 6, 4], [5, 4], [8, 2, 3], [12, 4], [15, 2]],
      [[0, 3], [3, 5], [6, 7, 4], [11, 5], [14, 3]],
      [[0, 4], [4, 3], [6, 1, 3], [10, 4], [13, 5], [15, 6]],
      [[0, 9, 5], [6, 7], [9, 5], [11, 7], [14, 9]],
      [[0, 8, 4], [5, 6], [8, 4, 4, 1], [13, 6], [15, 4, 1, 1]],
      [[0, 5], [3, 7], [6, 9, 4], [11, 8], [14, 7]],
      [[0, 8], [3, 7], [6, 5, 3], [10, 4], [12, 3], [14, 1]],
    ],
    counterHook: [
      [[0, 5, 5], [6, 3], [11, 3], [14, 5]], [[0, 4, 4], [5, 2], [8, 0, 3], [12, 2]],
      [[0, 1], [3, 3], [6, 5, 4], [11, 3]], [[0, -1], [4, 1], [6, -1, 3], [10, 2]],
      [[0, 4, 5], [6, 5], [11, 5], [14, 7]], [[0, 6, 4], [5, 4, 2, 1], [8, 2, 4]],
      [[0, 0], [3, 5], [6, 7, 4], [11, 6]], [[0, 3], [3, 5], [6, 3, 3], [10, 2], [12, 1]],
    ],
    finalCadence: {
      lead: [
        [[0, 5], [3, 7], [6, 9, 5], [12, 8], [14, 7]],
        [[0, 8, 4], [5, 5], [7, 3], [10, 4], [12, 5], [14, 6]],
      ],
      counter: [
        [[0, 0], [3, 5], [6, 7, 5], [12, 6], [14, 5]],
        [[0, 3, 4], [5, 3], [7, 1], [10, 2], [12, 3], [14, 4]],
      ],
    },
    buildHook: [
      [[0, 3], [6, 5], [10, 7]], [[0, 6], [6, 4], [10, 2]],
      [[0, 1], [4, 3], [8, 5], [12, 7]], [[0, 8], [4, 7], [8, 5], [10, 4], [12, 3]],
    ],
    // D Dorian vamp, bringing out the natural sixth (B) over Dm9.
    bridgeHook: [
      [[0, 1, 6], [7, 3], [10, 5], [14, 6]], [[0, 5, 6], [10, 3], [13, 1]],
      [[0, 1, 6], [7, 3], [10, 5], [14, 6]], [[0, 8, 6], [10, 6], [13, 5]],
      [[0, 4, 7], [9, 2], [12, 1]], [[0, 0, 6, 1], [8, 2], [12, 4]],
      [[0, 3, 6], [7, 5], [10, 7]], [[0, 8, 6], [8, 5], [11, 4]],
    ],
    kicks: [0, 4, 8, 12], walk: [0, 3, 6, 7, 10, 12, 15], arp: [2, 3, 1, 2, 0, 1, 3, 2],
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
    id: 'seraphim-protocol', title: 'SERAPHIM PROTOCOL', subtitle: 'Cathedral of white light',
    genre: 'Neo-Classical Cyber-Trance', bpm: 198, bars: [4, 12, 8, 16, 8, 16, 4],
    palette: { primary: '#4f9bff', secondary: '#eef6ff', accent: '#ffcf5a', bgDeep: '#050918', fogColor: '#0e1b3b' },
    tonic: 33, mode: 'harmonicMinor', groove: 'trance', lead: 'leadArtcore', bass: 'bassReese',
    counterVoice: 'leadCrystal', finalVoice: 'leadHyper',
    verse: ['iAdd9', 'VI', 'viiDim', 'V', 'iAdd9', 'bII', 'iv', 'V'],
    chorus: ['iAdd9', 'VI', 'iv', 'V', 'iAdd9', 'bII', 'sus4', 'V'],
    buildChords: ['iv', 'VI', 'viiDim', 'V', 'iv', 'bII', 'sus4', 'V'],
    bridgeChords: ['VI', 'iv', 'iAdd9', 'V', 'VI', 'bII', 'sus4', 'V'],
    outroChords: ['iAdd9', 'bII', 'V', 'iTriad'],
    verseHook: [
      [[0, 4, 3], [4, 2], [6, 1], [7, 0], [10, 2], [12, 4], [14, 7]],
      [[0, 5, 4], [6, 4], [8, 2], [11, 0], [12, 2], [14, 5]],
      [[0, 6], [3, 5], [4, 3], [6, 1], [8, -1, 3], [12, 1], [14, 3]],
      [[0, 4, 6], [8, 3], [10, 1], [12, -1], [14, 1]],
      [[0, 4, 3], [4, 2], [6, 1], [7, 0], [10, 4], [12, 7], [14, 9]],
      [[0, 8, 4], [6, 7], [8, 5], [11, 3], [12, 5], [14, 8]],
      [[0, 7], [3, 5], [4, 3], [6, 2], [8, 0, 3], [12, 3], [14, 5]],
      [[0, 4, 6], [8, 6], [10, 8], [12, 7], [14, 6]],
    ],
    // The second ascent reaches E6 before the borrowed flat II and 4–3 suspension.
    chorusHook: [
      [[0, 7, 7], [8, 4], [11, 7], [12, 8], [14, 9]],
      [[0, 9, 6], [6, 8], [8, 7, 5], [14, 5]],
      [[0, 3, 4], [4, 5], [6, 7, 5], [12, 9], [14, 10]],
      [[0, 8, 7], [8, 6], [12, 4], [14, 6]],
      [[0, 7, 6], [6, 8], [8, 9], [11, 10], [12, 11]],
      [[0, 10, 6], [6, 8], [8, 5, 4], [12, 8]],
      [[0, 7, 10], [10, 5], [12, 4], [14, 3]],
      [[0, 4, 5], [6, 6], [8, 8], [10, 7], [12, 6, 4]],
    ],
    counterHook: [
      [[0, 0, 7], [8, 0], [11, 0], [12, 1], [14, 2]],
      [[0, 5, 6], [6, 1], [8, 0, 5], [14, -2]],
      [[0, -1, 4, -1], [4, -2], [6, 3, 5], [12, 2], [14, 3]],
      [[0, 4, 7], [8, -1], [12, -3], [14, -1]],
      [[0, 0, 6], [6, 4], [8, 2], [11, 3], [12, 7]],
      [[0, 3, 6], [6, 1], [8, 1, 4], [12, 1]],
      [[0, 0, 10], [10, -2], [12, 0], [14, -1, 2, -1]],
      [[0, -3, 5], [6, -1], [8, 4], [10, 0], [12, -1, 4]],
    ],
    finalCadence: {
      lead: [
        [[0, 7, 6], [6, 8], [8, 10], [10, 8], [12, 7, 4]],
        [[0, 6], [4, 8], [6, 10], [8, 11, 4], [12, 8], [14, 6]],
      ],
      counter: [
        [[0, 0, 6], [6, 4], [8, 3], [10, 4], [12, 0, 4]],
        [[0, -1], [4, 4], [6, 3], [8, 4, 4], [12, 4], [14, -1]],
      ],
    },
    buildHook: [
      [[0, 3], [4, 5], [8, 7], [12, 5]], [[0, 5], [4, 7], [8, 9], [12, 7]],
      [[0, 6], [4, 8], [8, 10], [12, 8]], [[0, 8], [8, 6], [12, 4]],
      [[0, 3], [4, 5], [8, 7], [12, 10]], [[0, 8], [4, 5], [8, 3], [12, 1]],
      [[0, 0], [4, 1], [8, 3], [12, 4]], [[0, 6], [4, 8], [8, 7], [10, 6], [12, 4]],
    ],
    bridgeHook: [
      [[0, 2, 14]], [[0, 3, 10], [12, 5]], [[0, 4, 14]], [[0, 3], [8, 1], [12, -1]],
      [[0, 0, 10], [12, 2]], [[0, 3, 10], [12, 5]], [[0, 7, 15]], [[0, 6, 12]],
    ],
    kicks: [0, 4, 8, 12], walk: [1, 2, 3, 5, 6, 7, 9, 10, 11, 13, 14, 15],
    arp: [0, 1, 2, 3, 4, 3, 2, 1, 5, 4, 3, 2, 4, 3, 2, 1],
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

// Semitones above the tonic. The first tone is the bass root, even
// when the pad is inverted to keep the inner voices close together.
const harmony = {
  i: [0, 3, 7, 10], i9: [0, 3, 10, 14], III: [3, 7, 10, 14],
  iv: [5, 8, 12, 15], V: [7, 11, 14, 17], VI: [8, 12, 15, 19],
  VII: [10, 14, 17, 20], sus4: [7, 12, 14, 17], sus2: [10, 12, 17, 20],
  Imaj7: [0, 4, 7, 11], ii7: [2, 5, 9, 12], ii9: [2, 5, 9, 12, 16],
  iii7: [4, 7, 11, 14], IVmaj7: [5, 9, 12, 16], V11: [7, 12, 17, 21],
  V13: [7, 11, 16, 17, 21], vi9: [9, 12, 16, 19, 23], III7: [4, 8, 11, 14], VI7: [9, 13, 16, 19],
  iTriad: [0, 3, 7], iAdd9: [0, 3, 7, 14], bII: [1, 5, 8, 13], viiDim: [11, 14, 17, 20],
};
function register(pitch: number, low: number, high: number) {
  while (pitch < low) pitch += 12;
  while (pitch > high) pitch -= 12;
  return pitch;
}

function arrange(score: Arrangement): TrackScore {
  const { id, bpm, tonic } = score;
  const boss = id === 'event-horizon-zero';
  const disco = score.groove === 'disco';
  const trance = score.groove === 'trance';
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
    const progression: Chord[] = hot ? score.chorus
      : name === 'BUILD' ? score.buildChords ?? ['iv', 'VI', 'sus4', 'V']
      : name === 'BRIDGE' ? score.bridgeChords ?? ['III', 'VII', 'iv', 'sus4']
      : name === 'OUTRO' ? score.outroChords ?? ['VI', 'VII', 'i9', 'i'] : score.verse;
    const melody = hot ? score.chorusHook : name === 'BUILD' ? score.buildHook
      : name === 'BRIDGE' ? score.bridgeHook : name === 'VERSE' ? score.verseHook : undefined;

    for (let bar = 0; bar < bars; bar++) {
      const last = bar === bars - 1;
      const chord = progression[bar % progression.length];
      const tones = harmony[chord];
      const scale = scales[chord === 'bII' ? 'phrygian' : score.mode ?? 'minor'];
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
      if (disco && !quiet) {
        // Clipped upstrokes between the bass pops; let the first chord bloom.
        play('padSupersaw', 0, hot ? 5 : 2.4, 0.46);
        for (const t of bar % 2 ? [6, 9, 14] : [6, 11]) play('padSupersaw', t, 1.8, 0.55);
      } else if (hot && id === 'astral-lattice') {
        for (const t of [0, 6, 10]) play('padSupersaw', t, t === 6 ? 3 : 5, 0.58);
      } else {
        play('padSupersaw', 0, hot ? 13 : 15.8, quiet ? 0.54 : 0.38);
      }

      const kicks = hot ? score.kicks : quiet ? [0, 8] : name === 'BUILD' ? [0, 4, 8, 12] : score.kicks.filter(t => t % 2 === 0);
      const breakdown = trance && name === 'BRIDGE';
      if (!(name === 'OUTRO' && last) && !(breakdown && bar < bars - 2)) {
        if (!breakdown) {
          for (const t of kicks) play('kick', t, 1.5, t % 4 === 0 ? 0.98 : 0.76);
        }
        if (hot && bar % 4 === 3 && !kicks.includes(15) && !score.groove) play('kick', 15, 1, 0.73);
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
        if (disco && !quiet && !rolling) play('snare', bar % 2 ? 11 : 7, 0.6, 0.21, undefined, -0.16);
        for (let t = 0; t < 16; t += hot || rolling ? 1 : quiet ? 4 : 2) {
          const open = t % 4 === 2 && (hot || disco || t === 14);
          play(open ? 'hihatOpen' : 'hihatClosed', t, open ? 1.55 : 0.5, open ? 0.53 : t % 2 ? 0.19 : 0.34, undefined, t % 4 ? 0.38 : -0.32);
        }
      }

      const bassLine = quiet ? [0, 8] : name === 'BUILD' && !score.groove ? [0, 4, 8, 12] : score.walk;
      const nextRoot = tonic + harmony[progression[(bar + 1) % progression.length]][0];
      for (const [i, t] of bassLine.entries()) {
        if (trance && !quiet) {
          // Kick, two short pulses, then an acidic pickup into the next beat.
          const pickup = t % 4 === 3;
          const pitch = t === 15 && !last ? nextRoot - 1 : root + (t === 7 ? 12 : 0);
          play(pickup ? 'bassAcid' : score.bass, t, pickup ? 0.64 : 0.78,
            t % 4 === 2 ? 0.76 : 0.57, register(pitch, 33, 55));
          continue;
        }
        if (disco && !quiet) {
          const pop = t === 3 || t === 7 || t === 12;
          const low = register(root, 33, 44);
          const pitch = pop ? low + 12 : t === 10 ? low + 7 : t === 15 && !last ? nextRoot - 1 : low;
          play(pop ? 'bassAcid' : score.bass, t, pop ? 0.86 : t === 0 ? 2.6 : 0.95,
            pop ? 0.54 : 0.76, register(pitch, 33, 55));
          continue;
        }
        const pitch = t >= 14 && bar % 2 ? nextRoot - 1 : root + (i % 4 === 1 ? 12 : i % 4 === 3 ? 7 : 0);
        play(quiet ? 'bassSub' : score.bass, t, ((bassLine[i + 1] ?? 16) - t) * (quiet ? 0.94 : 0.76),
          t % 4 ? 0.61 : 0.81, register(pitch, 33, 55));
      }

      const stride = quiet ? 4 : disco ? 2 : trance || hot || name === 'BUILD' ? 1 : 2;
      // Use close inversions for the runs, even when the pad doubles its root.
      const inversion = trance && !quiet
        ? [...new Set(pad.map(n => register(n, 64, 75)))].sort((a, b) => a - b) : undefined;
      for (let t = 0; t < 16; t += stride) {
        if (inversion) {
          const degree = score.arp[bar % 2 ? 15 - t : t];
          const midi = inversion[degree % inversion.length] + 12 * Math.floor(degree / inversion.length);
          play('arpPluck', t, 0.8, t % 4 ? 0.26 : 0.41, midi, t < 8 ? -0.48 : 0.48);
          if (bar % 4 === 3 && t >= 8 && (name !== 'DROP' || bar >= 8))
            play('leadArtcore', t, 0.68, 0.24, register(midi - 12, 64, 88), -0.38);
          continue;
        }
        if (breakdown && bar < 4) continue;
        const i = (t / stride + (bar % 2) * 4) % 8;
        const pitch = pad[score.arp[i] % pad.length] + (i >= 4 ? 12 : 0);
        play('arpPluck', t, stride * 0.75, stride === 1 ? 0.28 : 0.41, register(pitch, 60, 91), i % 2 ? 0.58 : -0.58);
      }

      if (name === 'OUTRO' && last) {
        play(score.lead, 0, 12, 0.6, tonic + 36);
        continue;
      }
      if (name === 'INTRO' && bar < bars / 2) continue;
      if (melody || !score.hook) {
        if (!melody) {
          play(score.lead, 0, 7, 0.43, register(pad[1] + 12, 64, 88));
          play(score.lead, 10, 4, 0.36, register(pad[2] + 12, 64, 88));
          continue;
        }
        function part(notes: Hook[number], voice: SynthVoice, counter: boolean) {
          for (const [i, [t, degree, length, accidental = 0]] of notes.entries()) {
            const gap = (notes[i + 1]?.[0] ?? 16) - t;
            const interval = scale[(degree % 7 + 7) % 7] + 12 * Math.floor(degree / 7);
            const midi = register(tonic + 36 + interval + accidental, 64, 88);
            const gate = length ?? gap * (disco ? 0.74 : 0.92);
            const gain = counter ? 0.37 : hot ? 0.84 : quiet ? 0.49 : 0.65;
            play(voice, t, gate, gain * (t % 4 ? 0.82 : 1), midi, counter ? 0.31 : -0.1);
          }
        }
        const cadence = name === 'FINAL' ? score.finalCadence : undefined;
        const endingBar = bar - bars + (cadence?.lead.length ?? 0);
        const line = cadence?.lead[endingBar] ?? melody[bar % melody.length];
        part(line, name === 'FINAL' ? score.finalVoice ?? score.lead : score.lead, false);
        if (hot && score.counterVoice && score.counterHook) {
          const answer = cadence?.counter[endingBar] ?? score.counterHook[bar % score.counterHook.length];
          part(answer, score.counterVoice, true);
        }
        continue;
      }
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
        const interval = chord === 'V' && scaleIndex === 6 ? 11 : scale[scaleIndex];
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
