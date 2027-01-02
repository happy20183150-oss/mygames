import { CITY_LAYOUT, HOME_LAYOUT } from '../world/cityLayout';
import type { EnterableBuildingId, GameEvent, GamePhase, GameSnapshot, ISoundEngine, LootRarity, PlayerState, Vec3, VehicleState, WeaponId } from '../types/contracts';

type Ctor = typeof AudioContext;

function findAudioContext(): Ctor | null {
  const g = globalThis as unknown as { AudioContext?: Ctor; webkitAudioContext?: Ctor };
  return g.AudioContext ?? g.webkitAudioContext ?? null;
}

const DEFAULT_VOLUME = 0.7;
const clampVolume = (v: number): number => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : DEFAULT_VOLUME);

interface Loop {
  gain: GainNode;
  pan: StereoPannerNode;
}

type Space = 'outdoor' | 'indoor' | 'casino';

interface EngineVoice extends Loop {
  fund: OscillatorNode;
  sub: OscillatorNode;
  over: OscillatorNode;
  subMix: GainNode;
  overMix: GainNode;
  /** Level into the waveshaper: how hard the cylinders are working. */
  drive: GainNode;
  filter: BiquadFilterNode;
  /** Lumpy amplitude at half the firing rate; fades as the revs smooth out. */
  lump: OscillatorNode;
  lumpDepth: GainNode;
  intake: GainNode;
  intakeTone: BiquadFilterNode;
  spool: OscillatorNode;
  spoolGain: GainNode;
}

interface Graph {
  ctx: AudioContext;
  master: GainNode;
  /** Everything heard directly. */
  dry: GainNode;
  /** Voices sent here ring through whichever space the listener stands in. */
  reverb: GainNode;
  /** Sounds from the far side of a wall or shop window. */
  outdoor: BiquadFilterNode;
  sends: Record<Space, GainNode>;
  noise: AudioBuffer;
  engine: EngineVoice;
  siren: Loop & { a: OscillatorNode; b: OscillatorNode };
  drill: Loop & { motor: OscillatorNode; whine: OscillatorNode };
  alarm: Loop & { osc: OscillatorNode };
  surf: Loop;
  breeze: Loop;
  city: Loop;
  /** Two bands of tyre scream: a low howl and a high squeal. */
  skidLow: Loop;
  skidHigh: Loop;
  rumble: Loop & { tone: BiquadFilterNode };
  wind: Loop & { tone: BiquadFilterNode };
  crickets: Loop;
  hum: Loop;
  /** Jukebox output: notes are scheduled into it a little ahead of time. */
  music: Loop;
  /** Pursuit score. Synth voices pass its lowpass; drums go straight to the gain. */
  score: Loop & { synth: BiquadFilterNode };
  /** Electric piano in the casino lounge. */
  lounge: Loop;
  /** Casino floor murmur. */
  floor: Loop;
  /** Trio in the Velvet Palm. */
  velvet: Loop;
  /** Blade slap and turbine of the police helicopter. */
  rotor: Loop;
  tank: Loop & { crank: OscillatorNode; knock: OscillatorNode; tracks: GainNode };
  sources: AudioScheduledSourceNode[];
}

/* ------------------------------ rooms ------------------------------ */

interface Room {
  seconds: number;
  /** Discrete reflections: [seconds, level, left/right spread in seconds]. */
  taps: Array<[number, number, number]>;
  /** Level of the diffuse tail, the time it takes to build, and how its brightness falls (Hz). */
  tail: number;
  bloom: number;
  bright: number;
  dark: number;
}

const ROOMS: Record<Space, Room> = {
  // Slapback off the facades across the street, then warm open air
  outdoor: { seconds: 1.05, taps: [[0.032, 0.5, 0.004], [0.072, 0.36, 0.009], [0.13, 0.24, 0.015]], tail: 0.13, bloom: 0.05, bright: 2800, dark: 500 },
  // Hard shop walls close by
  indoor: { seconds: 0.72, taps: [[0.011, 0.62, 0.003], [0.023, 0.48, 0.005], [0.046, 0.33, 0.008]], tail: 0.3, bloom: 0.008, bright: 5600, dark: 1700 },
  // Wide hall: soft onset, long lush tail
  casino: { seconds: 1.3, taps: [[0.019, 0.24, 0.007], [0.041, 0.2, 0.011], [0.067, 0.16, 0.016]], tail: 0.4, bloom: 0.045, bright: 4400, dark: 1100 }
};

function impulse(ctx: AudioContext, room: Room): AudioBuffer {
  const rate = ctx.sampleRate;
  const n = Math.floor(room.seconds * rate);
  const buffer = ctx.createBuffer(2, n, rate);
  for (let ch = 0; ch < 2; ch++) {
    const out = buffer.getChannelData(ch);
    let low = 0;
    for (let i = 0; i < n; i++) {
      const t = i / rate;
      // Air and plaster eat the highs first: a one-pole lowpass that closes as the tail decays
      const hz = room.bright * Math.pow(room.dark / room.bright, t / room.seconds);
      low += (Math.random() * 2 - 1 - low) * (1 - Math.exp((-2 * Math.PI * hz) / rate));
      out[i] = low * room.tail * Math.min(1, t / room.bloom) * Math.pow(10, (-3 * t) / room.seconds) * Math.min(1, (n - i) / 400);
    }
    for (const [at, level, spread] of room.taps) {
      const start = Math.floor((at + (ch ? spread : 0)) * rate);
      const len = Math.floor(0.0035 * rate);
      let v = 0;
      for (let i = 0; i < len && start + i < n; i++) {
        v += (Math.random() * 2 - 1 - v) * 0.45;
        out[start + i] += (i === 0 ? 1 : v * 0.8) * level * (1 - i / len) * (ch ? 0.86 : 1);
      }
    }
  }
  return buffer;
}

/** Transfer curve sampled over -1..1. */
function curve(fn: (x: number) => number): Float32Array<ArrayBuffer> {
  const out = new Float32Array(2049);
  for (let i = 0; i < out.length; i++) out[i] = fn(i / 1024 - 1);
  return out;
}
/** Bus warmth. Fed at half level so peaks up to 2 still bend instead of clipping; unity gain for quiet material. */
const WARMTH = curve((x) => Math.tanh(2.2 * x) / 1.1 + 0.03 * x * x);
/** Muzzle blast: nearly square, for a crack with teeth. */
const CRACK = curve((x) => Math.tanh(7 * x));
/** Combustion: asymmetric, so even harmonics growl. */
const COMBUSTION = curve((x) => Math.tanh(3.2 * x + 0.35) - Math.tanh(0.35));

/* ------------------------------ weapons ------------------------------ */

type Shooter = Exclude<Extract<GameEvent, { type: 'gunshot' }>['weapon'], 'none'>;

interface Shot {
  /** Chest thump: sine sweep from, to, length, level. */
  thump: [from: number, to: number, len: number, level: number];
  /** Shaped supersonic crack: band centre, length, level. */
  crack: [hz: number, len: number, level: number];
  /** Muzzle blast: lowpass from, to, length, level. */
  blast: [from: number, to: number, len: number, level: number];
  /** Slide or bolt: delay and pitch. */
  action: [at: number, hz: number];
  /** Share sent to the room. */
  send: number;
}
const SHOTS: Record<Shooter, Shot> = {
  pistol: { thump: [165, 44, 0.16, 0.9], crack: [2900, 0.045, 0.42], blast: [6800, 420, 0.24, 0.8], action: [0.052, 2100], send: 0.6 },
  smg: { thump: [185, 58, 0.09, 0.62], crack: [3300, 0.03, 0.32], blast: [5400, 700, 0.1, 0.58], action: [0.034, 2500], send: 0.42 },
  shotgun: { thump: [140, 27, 0.38, 1.05], crack: [1900, 0.07, 0.46], blast: [5000, 170, 0.42, 1], action: [0, 0], send: 0.85 },
  rifle: { thump: [205, 40, 0.15, 0.85], crack: [4100, 0.038, 0.6], blast: [7600, 480, 0.18, 0.82], action: [0.046, 1750], send: 0.75 },
  police_pistol: { thump: [158, 46, 0.15, 0.76], crack: [2700, 0.042, 0.36], blast: [6200, 440, 0.24, 0.68], action: [0.055, 1950], send: 0.6 },
  raider_rifle: { thump: [190, 38, 0.17, 0.78], crack: [3600, 0.042, 0.5], blast: [6600, 420, 0.2, 0.72], action: [0.05, 1500], send: 0.75 },
  turret: { thump: [175, 62, 0.07, 0.5], crack: [3900, 0.026, 0.34], blast: [6200, 640, 0.085, 0.5], action: [0.03, 2800], send: 0.4 }
};

/** Helicopter door gun: a rifle round with a heavier bolt. */
const DOOR_GUN: Shot = { thump: [176, 36, 0.15, 0.8], crack: [3300, 0.04, 0.5], blast: [6000, 380, 0.17, 0.72], action: [0.04, 1300], send: 0.8 };

/* ------------------------------ ground ------------------------------ */

type Floor = 'sand' | 'wood' | 'rug' | 'marble' | 'concrete';

const HOME_BOUNDS = HOME_LAYOUT.enterableBuildings[0].bounds;
const HOME_RUG = HOME_LAYOUT.enterableBuildings[0].interiorProps.find((p) => p.kind === 'rug');

/** What the player is standing on. The dock east of x = 108 is a concrete quay, not beach. */
function floorAt(s: GameSnapshot): Floor {
  const { pos, activeBuildingId, houseTier } = s.player;
  if (s.currentMap === 'casino') return 'marble';
  if (s.currentMap === 'home') {
    if (pos.x < HOME_BOUNDS.minX || pos.x > HOME_BOUNDS.maxX || pos.z < HOME_BOUNDS.minZ || pos.z > HOME_BOUNDS.maxZ) return 'concrete';
    if (HOME_RUG && Math.abs(pos.x - HOME_RUG.pos.x) < HOME_RUG.size.x / 2 && Math.abs(pos.z - HOME_RUG.pos.z) < HOME_RUG.size.z / 2) return 'rug';
    return houseTier === 2 ? 'marble' : 'wood';
  }
  if (activeBuildingId) return 'marble';
  return pos.z > 133 && pos.x < 108 ? 'sand' : 'concrete';
}

/* ------------------------------ engines ------------------------------ */

interface EngineCharacter {
  /** Firing pitch at idle and at the red line (Hz). */
  idle: number;
  red: number;
  /** Interval, waveform and level of the overtone oscillator, then the sub-octave level. */
  over: [ratio: number, type: OscillatorType, level: number];
  sub: number;
  drive: [idle: number, red: number];
  cutoff: [idle: number, red: number];
  q: number;
  lump: number;
  intake: number;
  /** Turbo whistle, 0 for a naturally aspirated engine. */
  turbo: number;
  /** Exhaust pops on a sudden lift-off. */
  pops: number;
  level: number;
}
const ENGINES: Record<'stock' | 'v6' | 'v8' | 'v12' | 'bike', EngineCharacter> = {
  // Inline four on a short stroke: thin at idle, a hard metallic howl at the top
  bike: { idle: 58, red: 372, over: [2, 'sawtooth', 0.5], sub: 0.14, drive: [0.4, 1.05], cutoff: [620, 6800], q: 1.7, lump: 0.16, intake: 0.17, turbo: 0, pops: 4, level: 0.17 },
  // Worn four-cylinder: buzzy, uneven, never quite clean
  stock: { idle: 27, red: 92, over: [1.5, 'square', 0.3], sub: 0.3, drive: [0.5, 0.85], cutoff: [300, 1350], q: 3.2, lump: 0.42, intake: 0.05, turbo: 0, pops: 0, level: 0.2 },
  v6: { idle: 33, red: 142, over: [3, 'sawtooth', 0.26], sub: 0.42, drive: [0.42, 0.95], cutoff: [340, 2300], q: 2.2, lump: 0.24, intake: 0.09, turbo: 0, pops: 2, level: 0.2 },
  v8: { idle: 25, red: 124, over: [2, 'sawtooth', 0.24], sub: 0.78, drive: [0.6, 1.1], cutoff: [260, 1900], q: 1.8, lump: 0.5, intake: 0.1, turbo: 1, pops: 3, level: 0.22 },
  v12: { idle: 46, red: 308, over: [2, 'sawtooth', 0.44], sub: 0.32, drive: [0.36, 1], cutoff: [520, 5400], q: 1.4, lump: 0.1, intake: 0.13, turbo: 0.25, pops: 7, level: 0.19 }
};
/** Upshift points as fractions of top speed. */
const GEARS = [0, 0.17, 0.35, 0.56, 0.79, 1.12];

function characterOf(car: VehicleState): EngineCharacter {
  if (car.kind === 'motorcycle') return ENGINES.bike;
  if (car.tuning.isSupercar) return ENGINES.v12;
  return car.tuning.engineTier === 2 ? ENGINES.v8 : car.tuning.engineTier === 1 ? ENGINES.v6 : ENGINES.stock;
}
const topSpeed = (car: VehicleState): number => (car.kind === 'motorcycle' ? 28 : car.tuning.isSupercar ? 34 : [18, 23, 30][car.tuning.engineTier]);

/* ------------------------------ music ------------------------------ */

type Mood = 'stealth' | 'chase' | 'hot';
const SCORE_BPM: Record<Mood, number> = { stealth: 84, chase: 112, hot: 126 };
const SCORE_LEVEL: Record<Mood, number> = { stealth: 0.4, chase: 0.44, hot: 0.3 };
/** D minor, one chord a bar: bass root and the triad above it. */
const SCORE_BARS: Array<{ bass: number; chord: [number, number, number] }> = [
  { bass: 73.42, chord: [293.7, 349.2, 440] },
  { bass: 58.27, chord: [233.1, 293.7, 349.2] },
  { bass: 65.41, chord: [261.6, 329.6, 392] },
  { bass: 55, chord: [220, 277.2, 329.6] }
];
const LOUNGE: number[][] = [
  [174.6, 220, 261.6, 329.6, 392],
  [164.8, 196, 246.9, 293.7, 370],
  [146.8, 174.6, 220, 261.6, 329.6],
  [130.8, 164.8, 196, 246.9, 293.7]
];

/** Velvet Palm after hours: Am9, D13, Fmaj9, E7#9. Walking bass under each chord, four to the bar. */
const VELVET_BEAT = 60 / 74;
const VELVET_BARS: Array<{ chord: number[]; walk: [number, number, number, number] }> = [
  { chord: [196, 246.9, 261.6, 329.6], walk: [55, 65.41, 82.41, 77.78] },
  { chord: [185, 246.9, 261.6, 329.6], walk: [73.42, 92.5, 110, 92.5] },
  { chord: [174.6, 220, 261.6, 392], walk: [87.31, 110, 130.8, 87.31] },
  { chord: [207.7, 293.7, 329.6, 392], walk: [82.41, 103.8, 123.5, 58.27] }
];

/** Jukebox: four bars of a slow minor-seventh drift. Bass root plus pad voicing per bar. */
const SONG_STEP = 60 / 86 / 4;
const SONG: Array<{ bass: number; pad: number[] }> = [
  { bass: 55, pad: [220, 261.6, 329.6, 392] },
  { bass: 43.65, pad: [174.6, 220, 261.6, 329.6] },
  { bass: 65.4, pad: [196, 246.9, 329.6, 392] },
  { bass: 49, pad: [196, 246.9, 293.7, 440] }
];
const ARP = [0, 2, 1, 3, 2, 1, 3, 2];

const REVEAL_NOTES: Record<LootRarity, number[]> = {
  common: [520],
  uncommon: [659, 784],
  rare: [784, 988, 1319],
  epic: [784, 988, 1175, 1568, 1976],
  legendary: [784, 988, 1175, 1568, 1976, 2349, 3136]
};

interface Spatial {
  gain: number;
  pan: number;
  /** Share sent to the room reverb; interface sounds stay dry. */
  send?: number;
  /** Comes from outside the building the player is in. */
  outside?: boolean;
}
const HERE: Spatial = { gain: 1, pan: 0 };
/** At the player's own hands and feet: close, but in the room. */
const NEAR: Spatial = { gain: 1, pan: 0, send: 0.3 };
/** How far from an open or broken shopfront the street still pours in (m). */
const OPENING_REACH = 16;

const insideBuilding = (id: string | null, pos: Vec3): boolean => {
  const b = [...CITY_LAYOUT.enterableBuildings, ...HOME_LAYOUT.enterableBuildings].find((e) => e.id === id)?.bounds;
  return !b || (pos.x > b.minX - 0.6 && pos.x < b.maxX + 0.6 && pos.z > b.minZ - 0.6 && pos.z < b.maxZ + 0.6);
};

/** Last frame's player, for sounds the simulation reports only as state. */
interface Seen {
  phase: GamePhase;
  weapon: WeaponId;
  reloading: boolean;
  reloadProgress: number;
  grounded: boolean;
  fall: number;
  siren: boolean;
}

class SoundEngine implements ISoundEngine {
  private graph: Graph | null = null;
  private muted = false;
  private volume = DEFAULT_VOLUME;
  /** Last level seen in the snapshot, so direct `setVolume` calls are not overridden every frame. */
  private synced: number | null = null;
  private disposed = false;
  private heartbeat = 0;
  private footstep = 0;
  private foot = 1;
  private lastLoot = 0;
  /** Audio-clock moment the medal counter runs dry; the receipt prints after it, though both are announced at once. */
  private counterDoneAt = 0;
  private scan = 0;
  private songStep = 0;
  /** Context time of the next jukebox sixteenth; 0 while the music is off. */
  private songAt = 0;
  private floorChime = 0;
  private listener = { x: 0, z: 0, rx: 1, rz: 0 };
  /** Building the player is in, or null in the open. */
  private room: string | null = null;
  private floorKind: Floor = 'concrete';
  private seen: Seen | null = null;
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  /* Drivetrain */
  private carId: string | null = null;
  private gear = 0;
  private rpm = 0;
  private shift = 0;
  private lastSpeed = 0;
  private accel = 0;
  private spool = 0;
  private wasBoosting = false;
  private load = 0;
  private lift = 0;
  /* Score */
  private mood: Mood | null = null;
  private scoreStep = 0;
  private scoreAt = 0;
  private loungeStep = 0;
  /** Velvet Palm trio: eighth-note position and the context time of the next one. */
  private velvetStep = 0;
  private velvetAt = 0;
  private loungeWait = 0;
  /* Small world */
  private gull = 5;
  private radioWait = 0;
  private pick = 0;
  private pinsSet = 0;

  /* ------------------------------ setup ------------------------------ */

  unlock(): void {
    if (this.disposed) return;
    if (!this.graph) {
      const Audio = findAudioContext();
      if (!Audio) return;
      try {
        this.graph = this.build(new Audio());
      } catch {
        this.graph = null;
        return;
      }
    }
    if (this.graph.ctx.state === 'suspended') void this.graph.ctx.resume().catch(() => undefined);
  }

  private build(ctx: AudioContext): Graph {
    const master = ctx.createGain();
    master.gain.value = this.level();
    // Voices -> warmth -> air -> glue -> volume
    const mix = ctx.createGain();
    mix.gain.value = 0.5;
    const warmth = ctx.createWaveShaper();
    warmth.curve = WARMTH;
    warmth.oversample = '2x';
    // The curve's even harmonics leave a trace of DC
    const rumbleCut = ctx.createBiquadFilter();
    rumbleCut.type = 'highpass';
    rumbleCut.frequency.value = 24;
    const air = ctx.createBiquadFilter();
    air.type = 'highshelf';
    air.frequency.value = 8200;
    air.gain.value = 2.5;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -15;
    comp.knee.value = 14;
    comp.ratio.value = 4;
    comp.attack.value = 0.004;
    comp.release.value = 0.17;
    mix.connect(warmth).connect(rumbleCut).connect(air).connect(comp).connect(master);
    master.connect(ctx.destination);

    const dry = ctx.createGain();
    dry.connect(mix);
    const reverb = ctx.createGain();
    const room = (kind: Space): GainNode => {
      // Gated on the way in, so a tail rings on naturally after the listener leaves
      const send = ctx.createGain();
      send.gain.value = kind === 'outdoor' ? 1 : 0;
      const conv = ctx.createConvolver();
      conv.buffer = impulse(ctx, ROOMS[kind]);
      reverb.connect(send).connect(conv).connect(mix);
      return send;
    };
    const sends: Record<Space, GainNode> = { outdoor: room('outdoor'), indoor: room('indoor'), casino: room('casino') };
    const outdoor = ctx.createBiquadFilter();
    outdoor.type = 'lowpass';
    outdoor.frequency.value = 18000;
    outdoor.connect(dry);
    const outdoorSend = ctx.createGain();
    outdoorSend.gain.value = 0.25;
    outdoor.connect(outdoorSend).connect(reverb);

    const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    const sources: AudioScheduledSourceNode[] = [];
    const loop = (to: AudioNode = dry, send = 0): Loop => {
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const pan = ctx.createStereoPanner();
      gain.connect(pan);
      pan.connect(to);
      if (send > 0) {
        const wet = ctx.createGain();
        wet.gain.value = send;
        pan.connect(wet).connect(reverb);
      }
      return { gain, pan };
    };
    const osc = (type: OscillatorType, freq: number, to: AudioNode, level = 1): OscillatorNode => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.value = level;
      o.connect(g);
      g.connect(to);
      o.start();
      sources.push(o);
      return o;
    };
    const noiseLoop = (filterType: BiquadFilterType, freq: number, q: number, to: AudioNode, level: number): BiquadFilterNode => {
      const src = ctx.createBufferSource();
      src.buffer = noise;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = filterType;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = level;
      src.connect(f);
      f.connect(g);
      g.connect(to);
      // Loops share one buffer: random offsets keep them from sounding in unison
      src.start(0, Math.random() * 2);
      sources.push(src);
      return f;
    };
    /** Low-frequency oscillator modulating an AudioParam. */
    const lfo = (type: OscillatorType, freq: number, depth: number, target: AudioParam): void => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.value = depth;
      o.connect(g);
      g.connect(target);
      o.start();
      sources.push(o);
    };
    const lowpass = (freq: number, to: AudioNode): BiquadFilterNode => {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = freq;
      f.connect(to);
      return f;
    };

    /** Bare gain stage feeding `to`. */
    const stage = (to: AudioNode, value: number): GainNode => {
      const n = ctx.createGain();
      n.gain.value = value;
      n.connect(to);
      return n;
    };

    // Engine: three oscillators and a lumpy idle into a waveshaper, then the exhaust's own filter
    const el = loop(dry, 0.08);
    const chop = stage(el.gain, 1);
    const eFilter = lowpass(420, chop);
    const boom = ctx.createBiquadFilter();
    boom.type = 'peaking';
    boom.frequency.value = 96;
    boom.Q.value = 0.9;
    boom.gain.value = 5;
    boom.connect(eFilter);
    const burn = ctx.createWaveShaper();
    burn.curve = COMBUSTION;
    burn.oversample = '2x';
    burn.connect(boom);
    const drive = stage(burn, 0.5);
    const subMix = stage(drive, 0.4);
    const overMix = stage(drive, 0.3);
    const lumpDepth = ctx.createGain();
    lumpDepth.gain.value = 0;
    lumpDepth.connect(chop.gain);
    const intake = stage(el.gain, 0);
    const spoolGain = stage(el.gain, 0);
    const engine: EngineVoice = {
      ...el, drive, subMix, overMix, lumpDepth, intake, spoolGain, filter: eFilter,
      fund: osc('sawtooth', 48, drive, 0.55),
      sub: osc('square', 24, subMix, 0.6),
      over: osc('sawtooth', 96, overMix, 0.6),
      lump: osc('sine', 12, lumpDepth),
      intakeTone: noiseLoop('bandpass', 700, 0.9, intake, 1),
      spool: osc('sine', 2400, spoolGain)
    };
    noiseLoop('bandpass', 5200, 6, spoolGain, 0.9);

    const sl = loop(outdoor);
    const sFilter = lowpass(1900, sl.gain);
    const siren = { ...sl, a: osc('triangle', 770, sFilter, 0.7), b: osc('square', 772, sFilter, 0.16) };
    lfo('square', 0.95, 165, siren.a.frequency);
    lfo('square', 0.95, 165, siren.b.frequency);

    const dl = loop(dry, 0.25);
    const dFilter = lowpass(3200, dl.gain);
    const drill = { ...dl, motor: osc('sawtooth', 118, dFilter, 0.4), whine: osc('sawtooth', 910, dFilter, 0.13) };
    lfo('sine', 23, 9, drill.motor.frequency);
    lfo('sine', 6.5, 55, drill.whine.frequency);
    noiseLoop('bandpass', 2700, 1.4, dl.gain, 0.3);

    const al = loop(outdoor);
    const aFilter = lowpass(2400, al.gain);
    const alarm = { ...al, osc: osc('square', 720, aFilter, 0.5) };
    lfo('sawtooth', 2.1, 240, alarm.osc.frequency);

    // Two breakers rolling in at different rates, with hiss drawn off the top
    const surf = loop(outdoor);
    const wave = (hz: number, depth: number, filter: BiquadFilterType, freq: number, level: number): void => {
      const crest = stage(surf.gain, 1 - depth);
      lfo('sine', hz, depth, crest.gain);
      noiseLoop(filter, freq, 0.4, crest, level);
    };
    wave(0.088, 0.45, 'lowpass', 520, 0.75);
    wave(0.131, 0.5, 'lowpass', 300, 0.5);
    wave(0.088, 0.62, 'highpass', 3400, 0.07);
    // Home: a soft indoor breeze that swells and settles
    const breeze = loop(outdoor);
    noiseLoop('bandpass', 340, 0.5, breeze.gain, 0.55);
    noiseLoop('lowpass', 150, 0.3, breeze.gain, 0.5);
    // Downtown: distant traffic bed
    const city = loop(outdoor);
    noiseLoop('lowpass', 210, 0.6, city.gain, 0.8);
    noiseLoop('bandpass', 620, 0.5, city.gain, 0.12);
    const skidLow = loop(dry, 0.12);
    noiseLoop('bandpass', 960, 5, skidLow.gain, 0.9);
    lfo('sine', 11, 40, osc('sawtooth', 640, stage(lowpass(1500, skidLow.gain), 0.1)).frequency);
    const skidHigh = loop(dry, 0.12);
    noiseLoop('bandpass', 2450, 9, skidHigh.gain, 1);
    lfo('sine', 17, 70, osc('triangle', 1530, skidHigh.gain, 0.09).frequency);
    const rl = loop();
    const rumble = { ...rl, tone: noiseLoop('lowpass', 160, 0.7, rl.gain, 1) };
    const wl = loop();
    const wind = { ...wl, tone: noiseLoop('bandpass', 600, 0.45, wl.gain, 1) };
    // Helicopter: each blade slams a slab of air, the turbine sings over it
    const rotor = loop(outdoor);
    const blades = stage(rotor.gain, 0.5);
    lfo('sawtooth', 11.6, 0.5, blades.gain);
    noiseLoop('lowpass', 230, 1.3, blades, 1.5);
    noiseLoop('bandpass', 760, 0.7, blades, 0.34);
    osc('sawtooth', 46.4, stage(lowpass(190, blades), 0.5));
    noiseLoop('bandpass', 2900, 7, rotor.gain, 0.1);
    osc('triangle', 1460, rotor.gain, 0.016);
    // Tank: a slow twelve-cylinder diesel knocking, steel links clattering once it rolls
    const tl = loop(outdoor);
    const block = stage(lowpass(310, tl.gain), 0.62);
    lfo('square', 7.3, 0.2, block.gain);
    noiseLoop('lowpass', 120, 0.9, block, 0.9);
    const tracks = stage(tl.gain, 0);
    const links = stage(tracks, 0.5);
    lfo('square', 12.5, 0.5, links.gain);
    noiseLoop('bandpass', 1750, 2.4, links, 0.75);
    noiseLoop('bandpass', 420, 1.6, links, 0.6);
    const tank = { ...tl, tracks, crank: osc('sawtooth', 29, block, 0.7), knock: osc('square', 14.5, block, 0.45) };
    // Crickets: a high tone chopped into trills, the trills gated into phrases
    const crickets = loop(outdoor);
    for (const [hz, rate, phrase] of [[4350, 27, 0.83], [4720, 31, 0.61]]) {
      const phrases = stage(crickets.gain, 0.5);
      lfo('square', phrase, 0.5, phrases.gain);
      const trill = stage(phrases, 0.5);
      lfo('sine', rate, 0.5, trill.gain);
      osc('sine', hz, trill, 0.5);
    }
    // Neon transformers: mains fundamental and its buzzing second harmonic
    const hum = loop(outdoor);
    osc('sine', 60, hum.gain, 0.8);
    osc('sawtooth', 120, lowpass(900, hum.gain), 0.28);
    const music = loop(dry, 0.14);
    const scoreLoop = loop(dry, 0.16);
    const score = { ...scoreLoop, synth: lowpass(1400, scoreLoop.gain) };
    score.synth.Q.value = 1.4;
    const lounge = loop(dry, 0.9);
    const floor = loop(dry, 0.7);
    const velvet = loop(dry, 0.45);
    // Voices warm the low mids; the chatter above them drifts in and out
    const talk = stage(floor.gain, 0.75);
    lfo('sine', 0.23, 0.25, talk.gain);
    noiseLoop('bandpass', 260, 0.8, talk, 0.55);
    noiseLoop('bandpass', 430, 0.9, floor.gain, 0.5);
    noiseLoop('bandpass', 980, 1.4, floor.gain, 0.16);

    return { ctx, master, dry, reverb, outdoor, sends, noise, engine, siren, drill, alarm, surf, breeze, city, skidLow, skidHigh, rumble, wind, crickets, hum, music, score, lounge, floor, velvet, rotor, tank, sources };
  }

  /* ------------------------------ volume ------------------------------ */

  private level(): number {
    return this.muted ? 0 : this.volume;
  }

  private applyLevel(glide: number): void {
    const g = this.graph;
    if (!g) return;
    const now = g.ctx.currentTime;
    g.master.gain.cancelScheduledValues(now);
    g.master.gain.setTargetAtTime(this.level(), now, glide);
  }

  setVolume(volume: number): void {
    const next = clampVolume(volume);
    if (next === this.volume) return;
    this.volume = next;
    this.applyLevel(0.04);
  }

  getVolume(): number {
    return this.volume;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyLevel(0.02);
  }

  isMuted(): boolean {
    return this.muted;
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  /* ------------------------------ voices ------------------------------ */

  private place(pos: Vec3 | null, reach: number): Spatial {
    if (!pos) return NEAR;
    const dx = pos.x - this.listener.x;
    const dz = pos.z - this.listener.z;
    const d = Math.hypot(dx, dz);
    const near = 1 / (1 + Math.pow(d / (reach * 0.28), 1.6));
    const gain = d >= reach ? 0 : near * Math.min(1, ((reach - d) / reach) * 3);
    const pan = d < 0.5 ? 0 : ((dx * this.listener.rx + dz * this.listener.rz) / d) * Math.min(0.8, d / 14);
    return { gain, pan, send: 0.3, outside: this.room !== null && !insideBuilding(this.room, pos) };
  }

  private out(g: Graph, at: Spatial, stop: number): GainNode {
    const gain = g.ctx.createGain();
    gain.gain.value = at.gain;
    const pan = g.ctx.createStereoPanner();
    pan.pan.value = Math.max(-1, Math.min(1, at.pan));
    gain.connect(pan);
    pan.connect(at.outside ? g.outdoor : g.dry);
    const wet = !at.outside && at.send ? g.ctx.createGain() : null;
    if (wet) {
      wet.gain.value = at.send ?? 0;
      pan.connect(wet).connect(g.reverb);
    }
    // Detach finished voices so long sessions do not accumulate nodes
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      gain.disconnect();
      pan.disconnect();
      wet?.disconnect();
    }, (stop + 0.3) * 1000);
    this.timers.add(timer);
    return gain;
  }

  private tone(to: AudioNode, type: OscillatorType, from: number, end: number, start: number, len: number, level: number): void {
    const g = this.graph;
    if (!g) return;
    const t = g.ctx.currentTime + start;
    const o = g.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, end), t + len);
    const a = g.ctx.createGain();
    // Silent until the envelope starts: a gain of 1 leaks a click when a start lands between samples
    a.gain.value = 0;
    a.gain.setValueAtTime(0.0001, t);
    a.gain.exponentialRampToValueAtTime(level, t + 0.004);
    a.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(a);
    a.connect(to);
    o.start(t);
    o.stop(t + len + 0.02);
  }

  private burst(to: AudioNode, type: BiquadFilterType, from: number, end: number, q: number, start: number, len: number, level: number, attack = 0.002): void {
    const g = this.graph;
    if (!g) return;
    const t = g.ctx.currentTime + start;
    const s = g.ctx.createBufferSource();
    s.buffer = g.noise;
    s.loop = true;
    const f = g.ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(20, end), t + len);
    const a = g.ctx.createGain();
    a.gain.value = 0;
    a.gain.setValueAtTime(0.0001, t);
    a.gain.exponentialRampToValueAtTime(level, t + attack);
    a.gain.exponentialRampToValueAtTime(0.0001, t + len);
    s.connect(f);
    f.connect(a);
    a.connect(to);
    s.start(t, Math.random() * 1.5);
    s.stop(t + len + 0.02);
  }

  private chime(notes: number[], step: number, len: number, level: number, at: Spatial = { gain: 1, pan: 0 }): void {
    const g = this.graph;
    if (!g) return;
    const o = this.out(g, at, notes.length * step + len);
    notes.forEach((n, i) => {
      this.tone(o, 'triangle', n, n, i * step, len, level);
      this.tone(o, 'sine', n * 2.01, n * 2, i * step, len * 0.6, level * 0.4);
    });
  }

  /**
   * A bill counter riffling one strap: each note is a dry paper snap over the
   * rotor's hum, spinning up, running flat out, then stopping on a beep.
   */
  private billCounter(start: number, len: number): void {
    const g = this.graph;
    if (!g) return;
    const o = this.out(g, { gain: 0.9, pan: 0 }, start + len + 0.4);
    let at = 0;
    for (let i = 0; at < len; i++) {
      const spin = Math.min(1, at / 0.14);
      const accent = i % 5 === 0 ? 1.35 : 1;
      this.burst(o, 'bandpass', 3900 + Math.random() * 900, 2300, 1.6, start + at, 0.017, (0.3 + spin * 0.16) * accent, 0.001);
      at += 0.043 - spin * 0.02 + Math.random() * 0.002;
    }
    this.tone(o, 'triangle', 150, 208, start, len + 0.05, 0.07);
    this.burst(o, 'highpass', 5200, 6400, 0.7, start, len, 0.07, 0.1);
    // Strap slapped on the counter
    this.burst(o, 'lowpass', 1500, 260, 0.8, start + len + 0.03, 0.08, 0.5);
    for (const d of [0.05, 0.13]) this.tone(o, 'square', 2480, 2480, start + len + d, 0.05, 0.05);
  }

  /** Dry hinge: stick-slip chatter through two wandering metal resonances. */
  private creak(g: Graph, to: AudioNode, start: number, len: number, level: number): void {
    const t = g.ctx.currentTime + start;
    const o = g.ctx.createOscillator();
    o.type = 'sawtooth';
    const steps = 9;
    o.frequency.setValueAtTime(52, t);
    for (let i = 1; i <= steps; i++) o.frequency.linearRampToValueAtTime(48 + Math.random() * 46 + (i / steps) * 26, t + (len * i) / steps);
    const env = g.ctx.createGain();
    env.gain.value = 0;
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(level, t + len * 0.22);
    env.gain.setValueAtTime(level, t + len * 0.62);
    env.gain.exponentialRampToValueAtTime(0.0001, t + len);
    for (const [from, to2, q] of [[540, 860, 14], [1180, 1720, 17]] as const) {
      const f = g.ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.Q.value = q;
      f.frequency.setValueAtTime(from, t);
      f.frequency.linearRampToValueAtTime(to2, t + len);
      o.connect(f);
      f.connect(env);
    }
    env.connect(to);
    o.start(t);
    o.stop(t + len + 0.02);
  }

  /** A whole storefront pane letting go: impact, collapse, slabs on the pavement, long glitter tail. */
  private storefrontCrash(g: Graph, at: Spatial): void {
    if (at.gain < 0.01) return;
    const o = this.out(g, at, 3);
    // Impact: chest thump under a bright crack
    this.tone(o, 'sine', 138, 34, 0, 0.34, 0.95);
    this.burst(o, 'lowpass', 1500, 160, 0.8, 0, 0.3, 0.8);
    this.burst(o, 'highpass', 2200, 5600, 0.7, 0, 0.09, 0.95);
    // The sheet collapsing in a crunchy wall of noise
    this.burst(o, 'bandpass', 5200, 2600, 0.7, 0.03, 0.75, 0.75, 0.02);
    this.burst(o, 'highpass', 6400, 4200, 0.6, 0.06, 1.15, 0.34, 0.05);
    for (let i = 0; i < 20; i++) {
      const d = 0.03 + Math.random() * 0.5;
      this.burst(o, 'bandpass', 1800 + Math.random() * 4200, 1300, 3, d, 0.02 + Math.random() * 0.035, 0.55 * (1 - d * 0.9));
    }
    // Heavy slabs breaking on the pavement
    for (const d of [0.24, 0.41, 0.63]) {
      const n = d + Math.random() * 0.05;
      this.burst(o, 'bandpass', 2700, 1100, 1.1, n, 0.15, 0.6 - d * 0.4);
      this.tone(o, 'triangle', 330 + Math.random() * 150, 170, n, 0.06, 0.24);
    }
    // Shards skittering to rest
    for (let i = 0; i < 26; i++) {
      const d = 0.12 + Math.pow(Math.random(), 1.6) * 1.9;
      const f = 2500 + Math.random() * 5200;
      this.tone(o, 'sine', f, f * 0.96, d, 0.06 + Math.random() * 0.2, 0.11 * (1 - d * 0.36));
    }
  }

  private onEvent(e: GameEvent): void {
    const g = this.graph;
    if (!g) return;
    switch (e.type) {
      case 'gunshot': {
        // The sentry has its own burst, driven by `turret_fire`
        if (e.weapon === 'turret' || e.weapon === 'none') return;
        const at = this.place(e.fromPlayer ? null : e.pos, 95);
        if (at.gain < 0.01) return;
        this.shot(g, at, e.weapon, e.suppressed ?? false);
        if (e.fromPlayer) this.casing(g, e.weapon);
        break;
      }
      case 'hit_spark': {
        const at = this.place(e.pos, 40);
        if (at.gain < 0.02) return;
        const o = this.out(g, at, 0.2);
        this.tone(o, 'square', 2600 + Math.random() * 900, 1100, 0, 0.06, 0.07);
        this.burst(o, 'bandpass', 3400, 1800, 2, 0, 0.06, 0.2);
        break;
      }
      case 'glass_shatter': {
        if (e.heavy) {
          this.storefrontCrash(g, this.place(e.pos, 95));
          break;
        }
        const o = this.out(g, this.place(e.pos, 60), 1.2);
        this.burst(o, 'highpass', 3600, 5200, 0.8, 0, 0.3, 0.6);
        for (let i = 0; i < 16; i++) {
          const f = 2300 + Math.random() * 4600;
          this.tone(o, 'sine', f, f * 0.94, 0.02 + Math.random() * 0.55, 0.07 + Math.random() * 0.17, 0.12);
        }
        break;
      }
      case 'back_door_open': {
        const at0 = this.place(e.pos, 45);
        const o = this.out(g, { gain: at0.gain * 0.6, pan: at0.pan }, 2.4);
        // Five pins setting in turn, then the cylinder rolling over
        for (let i = 0; i < 5; i++) {
          const at = i * 0.062 + Math.random() * 0.012;
          this.tone(o, 'square', 2300 + i * 190, 1700 + i * 150, at, 0.014, 0.13);
          this.burst(o, 'bandpass', 4300 + i * 260, 3200, 5, at, 0.018, 0.4);
        }
        this.tone(o, 'triangle', 620, 300, 0.36, 0.05, 0.3);
        this.burst(o, 'bandpass', 1900, 900, 3, 0.36, 0.06, 0.5);
        // Steel latch slamming back into its housing
        this.tone(o, 'sine', 168, 58, 0.47, 0.2, 0.75);
        this.burst(o, 'lowpass', 2400, 320, 0.9, 0.47, 0.12, 0.7);
        for (const [f, len, level] of [[417, 0.5, 0.12], [683, 0.38, 0.09], [1129, 0.26, 0.06]] as const) this.tone(o, 'sine', f, f * 0.985, 0.475, len, level);
        this.creak(g, o, 0.62, 1.15, 0.34);
        // The leaf meets its stop
        this.tone(o, 'sine', 92, 40, 1.76, 0.3, 0.55);
        this.burst(o, 'lowpass', 700, 160, 0.8, 1.76, 0.18, 0.4);
        break;
      }
      case 'drill_jam': {
        const o = this.out(g, this.place(e.pos, 60), 1);
        for (const [f, d] of [[1240, 0], [910, 0.09], [640, 0.21]] as const) {
          this.tone(o, 'square', f, f * 0.72, d, 0.2, 0.18);
          this.tone(o, 'sine', f * 1.51, f * 1.4, d, 0.34, 0.2);
        }
        this.burst(o, 'bandpass', 1800, 500, 1.5, 0, 0.4, 0.6);
        break;
      }
      case 'vault_open': {
        const o = this.out(g, this.place(e.pos, 90), 3.6);
        this.tone(o, 'sine', 74, 29, 0, 2.7, 0.85);
        this.tone(o, 'triangle', 51, 38, 0.1, 2.4, 0.5);
        this.burst(o, 'lowpass', 190, 420, 1.2, 0, 2.6, 0.8, 0.35);
        this.burst(o, 'bandpass', 620, 260, 7, 0.35, 1.7, 0.42, 0.4);
        this.tone(o, 'square', 190, 62, 0, 0.18, 0.4);
        this.tone(o, 'sine', 92, 36, 2.5, 0.75, 0.9);
        this.chime([523, 659, 784, 1047], 0.13, 0.7, 0.13);
        break;
      }
      case 'loot_grabbed':
        this.lastLoot = (this.lastLoot + 1) % 3;
        this.chime([880, 1175, 1568].map((n) => n * [1, 1.06, 1.122][this.lastLoot]), 0.065, 0.3, 0.2);
        this.burst(this.out(g, { gain: 1, pan: 0 }, 0.3), 'bandpass', 2600, 5200, 1.2, 0, 0.16, 0.2);
        break;
      case 'fence_sold':
      case 'purchase': {
        // Cash register: mechanical clack, then bell
        const o = this.out(g, { gain: 1, pan: 0 }, 1.2);
        this.burst(o, 'bandpass', 1700, 900, 2, 0, 0.07, 0.45);
        this.burst(o, 'bandpass', 900, 500, 2, 0.09, 0.09, 0.4);
        this.tone(o, 'sine', 2093, 2090, 0.15, 0.8, 0.24);
        this.tone(o, 'sine', 2637, 2630, 0.15, 0.7, 0.18);
        if (e.type === 'fence_sold') this.billCounter(0.1, 0.85);
        break;
      }
      case 'loot_revealed': {
        const at = this.place(e.pos, 30);
        const notes = REVEAL_NOTES[e.item.rarity];
        const o = this.out(g, { gain: Math.max(0.6, at.gain), pan: at.pan }, 2);
        this.tone(o, 'square', 1500, 1500, 0, 0.018, 0.06);
        notes.forEach((n, i) => {
          this.tone(o, 'triangle', n, n, 0.02 + i * 0.055, 0.26 + notes.length * 0.05, 0.15);
          if (notes.length >= 3) this.tone(o, 'sine', n * 2.005, n * 2, 0.02 + i * 0.055, 0.4, 0.07);
        });
        // The best finds leave a trail of glitter
        if (notes.length >= 5) for (let i = 0; i < notes.length * 2; i++) {
          const f = 2600 + Math.random() * 3400;
          this.tone(o, 'sine', f, f, 0.3 + Math.random() * 0.8, 0.2, 0.035);
        }
        break;
      }
      case 'turret_fire': {
        const at = this.place(e.from, 80);
        if (at.gain < 0.01) return;
        const o = this.out(g, { ...at, send: SHOTS.turret.send }, 0.7);
        for (let i = 0; i < 3; i++) this.report(g, o, SHOTS.turret, i * 0.062, 1);
        // Servo whirr settling
        this.tone(o, 'sawtooth', 520, 210, 0.2, 0.16, 0.03);
        break;
      }
      case 'barricade_hit': {
        const at = this.place(e.pos, 50);
        const o = this.out(g, at, 0.9);
        this.tone(o, 'sine', 120, 42, 0, 0.2, 0.8);
        this.burst(o, 'lowpass', 1300, 220, 0.9, 0, 0.13, 0.6);
        // Steel fence rings, timber knocks
        if (e.maxHp > 300) for (const [f, len] of [[312, 0.5], [521, 0.38], [874, 0.24]] as const) this.tone(o, 'triangle', f, f * 0.985, 0.004, len, 0.1);
        else this.tone(o, 'triangle', 300, 150, 0, 0.07, 0.35);
        if (e.remainingHp <= 0) {
          this.burst(o, 'bandpass', 1800, 300, 0.8, 0.06, 0.6, 0.7, 0.02);
          this.tone(o, 'sine', 88, 28, 0.12, 0.5, 0.8);
        }
        break;
      }
      case 'raid_started': {
        // Hand-cranked air-raid wail, two rises
        const o = this.out(g, { gain: 1, pan: 0 }, 5.4);
        for (const d of [0, 2.5]) {
          this.tone(o, 'sawtooth', 210, 620, d, 1.4, 0.13);
          this.tone(o, 'triangle', 212, 626, d, 1.4, 0.2);
          this.tone(o, 'sawtooth', 620, 230, d + 1.25, 1.2, 0.1);
          this.tone(o, 'triangle', 626, 232, d + 1.25, 1.2, 0.16);
        }
        this.tone(o, 'sine', 62, 34, 0, 0.8, 0.8);
        break;
      }
      case 'raid_ended':
        if (e.victory) this.chime([392, 523, 659, 784, 1047], 0.11, 0.7, 0.22);
        else {
          const o = this.out(g, { gain: 1, pan: 0 }, 1.8);
          [330, 294, 247, 165].forEach((n, i) => this.tone(o, 'sawtooth', n, n * 0.98, i * 0.2, i === 3 ? 0.8 : 0.24, 0.12));
        }
        break;
      case 'casino_sfx':
        this.casinoSfx(g, e.kind);
        break;
      case 'casino_result': {
        // A pachislot speaks for itself: hopper, replay jingle and fanfares arrive as their own cues
        if (e.game === 'juggler') break;
        // The simulation settles only once reels, cards and ball are at rest; leave their last clunk a beat
        const wait = 0.08;
        const o = this.out(g, { gain: 1, pan: 0 }, wait + (e.jackpot ? 4 : 1.4));
        if (e.jackpot) {
          // Bells, a climbing fanfare and a hopper that will not stop paying
          for (let i = 0; i < 26; i++) this.tone(o, 'square', i % 2 ? 1568 : 2093, i % 2 ? 1568 : 2093, wait + i * 0.09, 0.08, 0.06);
          [523, 659, 784, 1047, 1319, 1568, 2093].forEach((n, i) => this.tone(o, 'triangle', n, n, wait + i * 0.13, 0.9, 0.2));
          for (let i = 0; i < 44; i++) this.tone(o, 'sine', 3200 + Math.random() * 2600, 3000, wait + 0.4 + Math.random() * 2.7, 0.09, 0.07);
        } else if (e.delta > 0) {
          [784, 988, 1319].forEach((n, i) => this.tone(o, 'triangle', n, n, wait + i * 0.08, 0.45, 0.18));
          for (let i = 0; i < 9; i++) this.tone(o, 'sine', 3400 + Math.random() * 2000, 3100, wait + 0.15 + i * 0.05, 0.08, 0.07);
        } else if (e.delta < 0) this.tone(o, 'triangle', 247, 174, wait, 0.3, 0.14);
        else this.tone(o, 'triangle', 523, 523, wait, 0.25, 0.12);
        break;
      }
      case 'medkit_used': {
        // Zip, wrap, then a warm rise
        const o = this.out(g, { gain: 1, pan: 0 }, 1.6);
        this.burst(o, 'bandpass', 1500, 4600, 3, 0, 0.16, 0.4, 0.02);
        [440, 554, 659, 880].forEach((n, i) => this.tone(o, 'sine', n, n * 1.004, 0.16 + i * 0.09, 0.6, 0.2));
        break;
      }
      case 'income_paid':
        // Morning bells over the till
        this.chime([659, 831, 988, 1319], 0.14, 0.9, 0.17);
        this.billCounter(0.5, 0.45);
        break;
      case 'shout': {
        // Two barked syllables: a buzzy glottal source under shifting formants
        const o = this.out(g, this.place(e.pos, 60), 0.7);
        for (const [d, len, f] of [[0, 0.13, 205], [0.15, 0.24, 240]] as const) {
          this.tone(o, 'sawtooth', f, f * 0.72, d, len, 0.34);
          this.tone(o, 'square', f * 1.5, f * 1.1, d, len * 0.9, 0.09);
          this.burst(o, 'bandpass', 760, 620, 5, d, len, 1.0, 0.012);
          this.burst(o, 'bandpass', 1350, 1050, 6, d, len, 0.6, 0.012);
        }
        break;
      }
      case 'npc_subdued': {
        const o = this.out(g, this.place(e.pos, 30), 0.8);
        if (e.method === 'zip_tie') {
          // Accelerating ratchet, then the tail pulled snug
          let at = 0;
          for (let i = 0; i < 13; i++) {
            this.tone(o, 'square', 1500 + i * 70, 1100 + i * 60, at, 0.013, 0.16);
            this.burst(o, 'highpass', 3200, 2600, 1, at, 0.012, 0.26);
            at += 0.036 - i * 0.0016;
          }
          this.burst(o, 'bandpass', 2400, 1200, 2, at + 0.02, 0.06, 0.4);
        } else {
          this.burst(o, 'bandpass', 700, 380, 1.2, 0, 0.22, 0.22, 0.05);
          this.tone(o, 'sine', 118, 42, 0.2, 0.2, 0.8);
          this.burst(o, 'lowpass', 520, 120, 0.8, 0.2, 0.2, 0.5);
          this.burst(o, 'lowpass', 900, 260, 0.7, 0.34, 0.24, 0.14, 0.05);
        }
        break;
      }
      case 'smoke_deployed': {
        const o = this.out(g, this.place(e.pos, 60), 3.4);
        this.tone(o, 'triangle', 240, 70, 0, 0.12, 0.5);
        this.burst(o, 'lowpass', 1800, 300, 0.8, 0, 0.16, 0.5);
        this.burst(o, 'highpass', 5200, 2200, 0.6, 0.05, 2.9, 0.26, 0.09);
        this.burst(o, 'bandpass', 2400, 700, 0.8, 0.05, 2.2, 0.2, 0.12);
        break;
      }
      case 'breaker_tripped': {
        const o = this.out(g, this.place(e.pos, 70), 2.4);
        this.burst(o, 'highpass', 5200, 1500, 0.8, 0, 0.05, 0.8);
        this.tone(o, 'square', 1700, 240, 0, 0.05, 0.3);
        for (let i = 0; i < 6; i++) this.burst(o, 'bandpass', 3400 + Math.random() * 2400, 1800, 3, 0.05 + Math.random() * 0.4, 0.03, 0.4);
        // Transformer spinning down
        this.tone(o, 'sawtooth', 240, 24, 0.06, 1.7, 0.16);
        this.tone(o, 'triangle', 480, 40, 0.06, 1.5, 0.2);
        this.tone(o, 'sine', 120, 18, 0.06, 1.9, 0.4);
        break;
      }
      case 'vehicle_door': {
        const o = this.out(g, this.place(e.isPlayer ? null : e.pos, 34), 0.8);
        // Handle, latch, then the shut thud
        this.burst(o, 'bandpass', 2600, 1700, 3, 0, 0.03, 0.26);
        this.tone(o, 'square', 940, 620, 0.02, 0.025, 0.07);
        const shut = e.entering ? 0.3 : 0.24;
        this.tone(o, 'sine', 132, 54, shut, 0.13, 0.6);
        this.burst(o, 'lowpass', 1300, 240, 0.8, shut, 0.1, 0.45);
        this.burst(o, 'bandpass', 2100, 1500, 4, shut + 0.018, 0.03, 0.2);
        break;
      }
      case 'extracted':
        this.chime([523, 659, 784, 1047, 1319, 1568], 0.1, 0.65, 0.24);
        break;
      case 'mask_toggle': {
        const o = this.out(g, NEAR, 0.5);
        const [a, b] = e.isMasked ? [900, 4400] : [4200, 900];
        this.burst(o, 'bandpass', a, b, 4, 0, 0.24, 0.7, 0.03);
        for (let i = 0; i < 9; i++) this.tone(o, 'square', e.isMasked ? 420 + i * 90 : 1200 - i * 90, 300, i * 0.024, 0.014, 0.07);
        if (e.isMasked) this.tone(o, 'sine', 96, 46, 0.18, 0.28, 0.5);
        break;
      }
      case 'wanted_changed':
        if (e.level > e.previous) {
          const o = this.out(g, { gain: 1, pan: 0 }, 1);
          this.tone(o, 'sawtooth', 220, 330, 0, 0.16, 0.13);
          this.tone(o, 'sawtooth', 311, 466, 0.15, 0.3, 0.15);
          this.radio(g, 0.55, 0);
        } else if (e.level === 0) {
          this.chime([784, 659, 523], 0.12, 0.45, 0.14);
          // The score lets go: D minor opens onto a warm D major
          const o = this.out(g, { gain: 1, pan: 0, send: 0.5 }, 4);
          for (const n of [73.4, 146.8, 220, 293.7, 370, 440]) this.pad(o, n, 0.25, 3.4, 0.05);
        }
        break;
      case 'player_damaged': {
        const o = this.out(g, { gain: 1, pan: 0 }, 0.4);
        this.tone(o, 'sine', 150, 48, 0, 0.17, 0.75);
        this.burst(o, 'lowpass', e.source === 'crash' ? 2600 : 1000, 200, 0.8, 0, e.source === 'crash' ? 0.4 : 0.13, 0.6);
        break;
      }
      case 'player_busted':
        if (e.method === 'bribe') this.chime([660, 880], 0.1, 0.3, 0.18);
        else {
          const o = this.out(g, { gain: 1, pan: 0 }, 2);
          [392, 349, 311, 196].forEach((n, i) => this.tone(o, 'sawtooth', n, n * 0.98, i * 0.22, i === 3 ? 0.9 : 0.24, 0.13));
          for (const d of [0, 0.11]) this.tone(o, 'square', 2100, 1500, d, 0.05, 0.13);
        }
        break;
      case 'melee_swing': {
        const at = this.place(e.fromPlayer ? null : e.pos, 30);
        if (at.gain >= 0.02) this.melee(g, at, e.kind, e.hit);
        break;
      }
      case 'brawl_result': {
        const o = this.out(g, { gain: 1, pan: 0, send: 0.3 }, 1.8);
        // The loser hits the carpet, then a short verdict
        this.tone(o, 'sine', 104, 38, 0, 0.26, 0.8);
        this.burst(o, 'lowpass', 900, 180, 0.8, 0, 0.18, 0.5);
        this.chime(e.victory ? [523, 659, 784] : [392, 330, 262], 0.11, 0.42, 0.14);
        break;
      }
      case 'tank_cannon':
        this.cannon(g, this.place(e.from, 190), this.place(e.explosionPos, 190));
        break;
      case 'heli_fire': {
        const at = this.place(e.from, 130);
        if (at.gain < 0.01) return;
        // A heavy door gun from above, and its round slapping the ground nearby
        const o = this.out(g, { ...at, send: 0.8 }, 1.1);
        for (let i = 0; i < 4; i++) this.report(g, o, DOOR_GUN, i * 0.075, 0.85 - i * 0.07);
        this.burst(o, 'lowpass', 900, 180, 0.5, 0.1, 0.4, 0.14, 0.05);
        const hit = this.place(e.to, 34);
        if (hit.gain > 0.03) {
          const d = this.out(g, hit, 0.4);
          this.burst(d, 'bandpass', 2400, 700, 1.1, 0.07, 0.07, 0.4);
          this.tone(d, 'sine', 3100 + Math.random() * 900, 900, 0.08, 0.16, 0.05);
        }
        break;
      }
      case 'roadkill': {
        const o = this.out(g, { ...this.place(e.pos, 60), send: 0.35 }, 0.9);
        // Bumper, bonnet, then something loose skittering off
        this.tone(o, 'sine', 128, 34, 0, 0.32, 1.1);
        this.tone(o, 'triangle', 236, 62, 0, 0.12, 0.7);
        this.burst(o, 'lowpass', 1300, 160, 0.9, 0, 0.16, 1);
        this.burst(o, 'bandpass', 620, 260, 2.4, 0.05, 0.14, 0.5);
        this.tone(o, 'sine', 92, 40, 0.16, 0.16, 0.5);
        for (let i = 0; i < 4; i++) this.burst(o, 'bandpass', 2600 - i * 300, 1500, 3, 0.2 + i * 0.07, 0.025, 0.16 / (i + 1));
        break;
      }
      case 'girls_bar_sfx':
        this.barSfx(g, e.kind);
        break;
      case 'alarm_triggered':
        this.tone(this.out(g, { gain: 1, pan: 0 }, 0.6), 'square', 480, 980, 0, 0.36, 0.16);
        break;
      default:
        break;
    }
  }

  /** Cloth and air first; on contact a fist lands low and heavy, a shin lands sharp and bright. */
  private melee(g: Graph, at: Parameters<SoundEngine['out']>[1], kind: 'punch' | 'kick', hit: boolean): void {
    const o = this.out(g, at, 0.7);
    const j = 0.94 + Math.random() * 0.12;
    const kick = kind === 'kick';
    const land = kick ? 0.15 : 0.1;
    this.burst(o, 'bandpass', (kick ? 420 : 760) * j, (kick ? 1500 : 2300) * j, 1.1, 0, land + 0.07, kick ? 0.5 : 0.36, land * 0.7);
    this.burst(o, 'highpass', 3200, 5200, 0.6, 0.02, land, 0.08, land * 0.5);
    if (!hit) return;
    if (kick) {
      this.burst(o, 'bandpass', 2700 * j, 900, 1.3, land, 0.05, 1);
      this.burst(o, 'highpass', 4600, 2800, 0.9, land, 0.018, 0.6);
      this.tone(o, 'triangle', 290 * j, 76, land, 0.1, 0.8);
      this.tone(o, 'sine', 118, 44, land, 0.16, 0.7);
    } else {
      this.tone(o, 'sine', 138 * j, 40, land, 0.24, 1);
      this.tone(o, 'triangle', 210 * j, 62, land, 0.09, 0.6);
      this.burst(o, 'lowpass', 1100, 190, 1, land, 0.11, 0.95);
      this.burst(o, 'bandpass', 1900 * j, 800, 1.6, land, 0.028, 0.5);
    }
  }

  /* ------------------------------ weapons ------------------------------ */

  /** One report into an existing voice, so bursts can share it. */
  private report(g: Graph, to: AudioNode, shot: Shot, start: number, level: number): void {
    const [from, end, len, thump] = shot.thump;
    this.tone(to, 'sine', from, end, start, len, thump * level);
    this.tone(to, 'triangle', from * 0.62, end * 0.8, start, len * 0.7, thump * 0.45 * level);
    // Crack: noise driven hard into the shaper, so it tears instead of hissing
    const [hz, snap, crack] = shot.crack;
    const shaper = g.ctx.createWaveShaper();
    shaper.curve = CRACK;
    const trim = g.ctx.createGain();
    trim.gain.value = 0.55;
    shaper.connect(trim).connect(to);
    this.burst(shaper, 'bandpass', hz, hz * 0.55, 0.8, start, snap, crack * level, 0.0008);
    const [bf, bt, bl, blast] = shot.blast;
    this.burst(to, 'lowpass', bf, bt, 0.7, start, bl, blast * level);
    // Slide or bolt slamming home over the ringing barrel
    const [at, pitch] = shot.action;
    if (at > 0) {
      this.tone(to, 'square', pitch, pitch * 0.62, start + at, 0.014, 0.06 * level);
      this.burst(to, 'bandpass', pitch * 1.7, pitch * 1.2, 4, start + at, 0.022, 0.24 * level);
      this.tone(to, 'sine', pitch * 1.37, pitch * 1.35, start + at, 0.06, 0.03 * level);
    }
  }

  private shot(g: Graph, at: Spatial, weapon: Shooter, suppressed: boolean): void {
    const spec = SHOTS[weapon];
    if (suppressed) {
      // The can swallows the blast: gas hiss, a low thup, a hint of crack, and the action laid bare
      const o = this.out(g, { ...at, gain: at.gain * (weapon === 'smg' ? 0.8 : weapon === 'shotgun' ? 1.4 : 1), send: 0.16 }, 0.8);
      const [from, end, len] = spec.thump;
      this.tone(o, 'sine', from * 0.85, end, 0, len * 0.6, 0.34);
      this.burst(o, 'bandpass', 1150, 420, 0.9, 0, 0.075, 0.42, 0.004);
      this.burst(o, 'lowpass', 520, 160, 0.7, 0, 0.1, 0.32);
      this.burst(o, 'highpass', spec.crack[0] * 1.4, spec.crack[0], 0.7, 0.002, 0.03, 0.05);
      const slide = spec.action[0] || 0.34;
      const pitch = spec.action[1] || 1500;
      this.tone(o, 'square', pitch, pitch * 0.7, slide, 0.012, 0.045);
      this.burst(o, 'bandpass', pitch * 1.8, pitch * 1.3, 4, slide, 0.024, 0.16);
      return;
    }
    const o = this.out(g, { ...at, send: spec.send }, 1.2);
    this.report(g, o, spec, 0, 1);
    if (weapon === 'shotgun') this.pump(o, 0.34, 1);
    // Rolling air after the big guns
    if (spec.thump[2] > 0.14) this.burst(o, 'lowpass', 760, 150, 0.5, 0.05, spec.thump[2] * 2.4, 0.15, 0.04);
  }

  /** 105 mm: the breech slams, the street shakes, and the shell lands a moment later. */
  private cannon(g: Graph, gun: Spatial, hit: Spatial): void {
    if (gun.gain > 0.01) {
      const o = this.out(g, { ...gun, send: 0.9 }, 2);
      this.tone(o, 'sine', 108, 24, 0, 0.62, 1.3);
      this.tone(o, 'triangle', 172, 38, 0, 0.3, 0.7);
      this.burst(o, 'bandpass', 2100, 700, 0.7, 0, 0.07, 1, 0.0008);
      this.burst(o, 'lowpass', 4600, 120, 0.7, 0, 0.7, 1.1);
      this.burst(o, 'bandpass', 1300, 3400, 1.2, 0.03, 0.16, 0.16, 0.05);
      // Recoil sled and the spent case
      this.tone(o, 'triangle', 310, 120, 0.34, 0.12, 0.22);
      this.burst(o, 'bandpass', 1500, 900, 3, 0.36, 0.06, 0.34);
      this.tone(o, 'sine', 1180, 1150, 0.72, 0.4, 0.05);
    }
    if (hit.gain <= 0.01) return;
    const at = 0.14;
    const o = this.out(g, { ...hit, send: 1 }, 3.4);
    this.tone(o, 'sine', 84, 19, at, 1.25, 1.5);
    this.tone(o, 'sine', 47, 22, at + 0.05, 1.6, 0.8);
    this.tone(o, 'triangle', 140, 28, at, 0.42, 0.9);
    this.burst(o, 'bandpass', 1700, 500, 0.6, at, 0.1, 1, 0.0008);
    this.burst(o, 'lowpass', 5400, 90, 0.6, at, 1.5, 1.25);
    this.burst(o, 'lowpass', 420, 70, 0.5, at + 0.3, 2.1, 0.5, 0.3);
    // Masonry and grit raining back down
    for (let i = 0; i < 18; i++) {
      const t = at + 0.45 + Math.random() * 1.5;
      this.burst(o, 'bandpass', 700 + Math.random() * 2600, 500, 2.6, t, 0.03 + Math.random() * 0.03, 0.13 * (1.4 - (t - at) / 2));
    }
  }

  /** Fore-end racked back and forward. */
  private pump(to: AudioNode, start: number, level: number): void {
    for (const [d, f] of [[0, 1500], [0.13, 2100]] as const) {
      this.burst(to, 'bandpass', f, f * 0.6, 2.4, start + d, 0.055, 0.42 * level);
      this.tone(to, 'square', f * 0.32, f * 0.2, start + d, 0.03, 0.09 * level);
    }
  }

  /** Spent brass hopping to rest, pitched by what it lands on. */
  private casing(g: Graph, weapon: Shooter): void {
    const hull = weapon === 'shotgun';
    const floor = this.floorKind;
    let at = 0.3 + Math.random() * 0.2 + (hull ? 0.12 : 0);
    const o = this.out(g, { gain: 0.8, pan: 0.18 + Math.random() * 0.25, send: floor === 'marble' ? 0.55 : 0.2 }, 1.1);
    const hops = weapon === 'smg' || floor === 'sand' ? 2 : 3;
    // Rifle brass is longer and rings lower
    const pitch = (weapon === 'rifle' ? 3300 : 4300) * (0.94 + Math.random() * 0.12);
    for (let i = 0; i < hops; i++) {
      const k = Math.pow(0.55, i);
      if (floor === 'sand') this.burst(o, 'lowpass', 620, 240, 0.7, at, 0.05, 0.12 * k, 0.006);
      else if (hull) {
        // Plastic body, brass head
        this.burst(o, 'bandpass', 1500, 900, 2, at, 0.03, 0.16 * k);
        this.tone(o, 'triangle', 940, 700, at, 0.035, 0.09 * k);
        this.tone(o, 'sine', 2700, 2650, at, 0.05, 0.03 * k);
      } else if (floor === 'wood' || floor === 'rug') {
        this.tone(o, 'triangle', pitch * 0.4, pitch * 0.33, at, 0.03, 0.09 * k);
        this.tone(o, 'sine', pitch * 0.72, pitch * 0.7, at, 0.05, 0.03 * k);
        this.burst(o, 'bandpass', 1300, 700, 2, at, 0.02, 0.1 * k);
      } else {
        const ring = floor === 'marble' ? 0.15 : 0.09;
        for (const [ratio, level] of [[1, 0.065], [1.483, 0.04], [2.07, 0.02]]) this.tone(o, 'sine', pitch * ratio, pitch * ratio * 0.995, at, ring / ratio, level * k);
        this.burst(o, 'highpass', 6000, 5200, 0.8, at, 0.008, 0.08 * k);
      }
      at += 0.115 * Math.pow(0.66, i) + Math.random() * 0.02;
    }
  }

  /** Reload and draw foley, read off the weapon state. */
  private updateHands(g: Graph, p: PlayerState, was: Seen): void {
    const { reloading, reloadProgress } = p.weaponState;
    const weapon = p.equippedWeapon;
    const shotgun = weapon === 'shotgun';
    if (weapon !== was.weapon) {
      const o = this.out(g, NEAR, 0.6);
      // Cloth and leather, then the action checked
      this.burst(o, 'bandpass', 900, 2100, 0.8, 0, 0.14, 0.1, 0.04);
      if (weapon === 'none') {
        this.burst(o, 'lowpass', 1100, 300, 0.8, 0.13, 0.07, 0.24);
        this.tone(o, 'square', 1300, 900, 0.17, 0.012, 0.05);
      } else if (shotgun) this.pump(o, 0.12, 0.6);
      else for (const [d, f] of [[0.13, 1500], [0.2, 2300]]) {
        this.burst(o, 'bandpass', f * 1.6, f, 3.5, d, 0.03, 0.26);
        this.tone(o, 'square', f, f * 0.6, d, 0.014, 0.06);
      }
      return;
    }
    if (weapon === 'none') return;
    const heavy = weapon === 'rifle' ? 0.8 : 1;
    if (reloading && !was.reloading) {
      // Catch pressed, magazine sliding out
      const o = this.out(g, NEAR, 0.6);
      this.tone(o, 'square', 2300 * heavy, 1600 * heavy, 0, 0.012, 0.08);
      this.burst(o, 'bandpass', 3100 * heavy, 1900, 4, 0, 0.022, 0.34);
      if (!shotgun) this.burst(o, 'bandpass', 1500, 640, 1.6, 0.03, 0.13, 0.16, 0.03);
      return;
    }
    const crossed = (k: number): boolean => reloading && was.reloading && was.reloadProgress < k && reloadProgress >= k;
    if (shotgun) {
      // Shells thumbed into the tube one at a time
      if ([0.2, 0.36, 0.52, 0.68, 0.84].some(crossed)) {
        const o = this.out(g, NEAR, 0.3);
        this.burst(o, 'bandpass', 1300, 800, 2, 0, 0.045, 0.24, 0.008);
        this.tone(o, 'square', 1750, 1200, 0.05, 0.012, 0.06);
        this.tone(o, 'triangle', 210, 120, 0.05, 0.05, 0.22);
      }
    } else if (crossed(0.55)) {
      // Fresh magazine seated with the heel of the hand
      const o = this.out(g, NEAR, 0.4);
      this.burst(o, 'bandpass', 900, 1700, 1.6, 0, 0.06, 0.16, 0.03);
      this.tone(o, 'triangle', 230 * heavy, 92, 0.07, 0.09, 0.5);
      this.burst(o, 'lowpass', 1900, 380, 0.9, 0.07, 0.06, 0.42);
      this.tone(o, 'square', 1500, 980, 0.08, 0.012, 0.06);
    }
    if (!reloading && was.reloading && was.reloadProgress > 0.8) {
      const o = this.out(g, NEAR, 0.6);
      if (shotgun) this.pump(o, 0, 0.75);
      else for (const [d, f, level] of [[0, 1250, 0.32], [0.09, 1900, 0.46]]) {
        this.burst(o, 'bandpass', f * 1.8 * heavy, f * heavy, 2.8, d, 0.04, level);
        this.tone(o, 'square', f * 0.7 * heavy, f * 0.42, d, 0.02, level * 0.2);
        this.tone(o, 'sine', f * 1.9 * heavy, f * 1.86 * heavy, d, 0.07, level * 0.08);
      }
    }
  }

  /* ------------------------------ body ------------------------------ */

  /** One footfall; `side` alternates between the feet. */
  private step(g: Graph, floor: Floor, level: number, side: number): void {
    const o = this.out(g, { gain: level, pan: side * 0.07, send: floor === 'marble' ? 0.6 : floor === 'wood' ? 0.3 : 0.1 }, 0.35);
    const j = 0.92 + Math.random() * 0.16;
    switch (floor) {
      case 'sand':
        this.burst(o, 'bandpass', 1500 * j, 620, 0.6, 0, 0.17, 0.15, 0.045);
        this.burst(o, 'lowpass', 300, 130, 0.7, 0.01, 0.1, 0.12, 0.02);
        break;
      case 'wood':
        this.tone(o, 'sine', 128 * j, 66, 0, 0.1, 0.24);
        this.burst(o, 'lowpass', 980 * j, 210, 0.9, 0, 0.07, 0.2);
        this.tone(o, 'triangle', 262 * j, 190, 0.004, 0.045, 0.06);
        if (Math.random() < 0.05) this.creak(g, o, 0.05, 0.22, 0.04);
        break;
      case 'rug':
        this.tone(o, 'sine', 108 * j, 58, 0, 0.09, 0.2);
        this.burst(o, 'lowpass', 460 * j, 150, 0.7, 0, 0.09, 0.17, 0.008);
        break;
      case 'marble':
        // Heel strikes, sole follows
        this.tone(o, 'triangle', 1420 * j, 900, 0, 0.02, 0.1);
        this.burst(o, 'bandpass', 2700 * j, 1500, 2, 0, 0.022, 0.24);
        this.tone(o, 'sine', 155 * j, 84, 0, 0.06, 0.16);
        this.burst(o, 'bandpass', 1900 * j, 1100, 1.4, 0.065, 0.035, 0.07);
        break;
      case 'concrete':
        this.burst(o, 'lowpass', 900 * j, 230, 0.8, 0, 0.065, 0.36);
        this.tone(o, 'sine', 118 * j, 62, 0, 0.055, 0.12);
        this.burst(o, 'bandpass', 2300 * j, 1300, 0.9, 0.006, 0.05, 0.14);
        // Grit dragged under the sole
        this.burst(o, 'highpass', 4300 * j, 5200, 0.7, 0.02, 0.075, 0.045, 0.02);
        break;
    }
  }

  /** The duffel shifting: canvas always, metal once there is enough in it. */
  private bag(g: Graph, k: number): void {
    const o = this.out(g, { gain: 1, pan: -0.12, send: 0.15 }, 0.5);
    this.burst(o, 'bandpass', 1100 + Math.random() * 500, 2300, 0.7, 0.03, 0.13, 0.03 + k * 0.1, 0.05);
    for (let i = 0; i < Math.round(k * 4 * Math.random() + k); i++) {
      const f = 2900 + Math.random() * 3000;
      const at = 0.02 + Math.random() * 0.14;
      this.tone(o, 'sine', f, f * 0.99, at, 0.09, 0.02 + k * 0.022);
      this.tone(o, 'sine', f * 1.51, f * 1.5, at, 0.05, 0.012 + k * 0.01);
    }
  }

  private updateBody(g: Graph, p: PlayerState, was: Seen, onFoot: boolean, dt: number): void {
    const load = Math.min(1, p.lootWeight / 90);
    if (!onFoot) {
      this.footstep = 0.3;
      return;
    }
    if (was.grounded && !p.grounded && p.vel.y > 0.5) {
      // Push-off: a scuff and a tug of cloth
      this.step(g, this.floorKind, 0.8, 0);
      this.burst(this.out(g, NEAR, 0.3), 'bandpass', 700, 1500, 0.8, 0.01, 0.14, 0.06, 0.03);
    } else if (!was.grounded && p.grounded) {
      const hit = Math.min(1, Math.max(0.25, -was.fall / 11));
      this.step(g, this.floorKind, 0.8 + hit * 0.8, -1);
      this.step(g, this.floorKind, 0.6 + hit * 0.6, 1);
      const o = this.out(g, NEAR, 0.4);
      this.tone(o, 'sine', 104, 40, 0, 0.12 + hit * 0.08, 0.3 + hit * 0.45);
      this.burst(o, 'lowpass', 520, 130, 0.8, 0, 0.12, 0.2 * hit);
      if (load > 0.05) this.bag(g, load);
      this.footstep = 0.7;
    }
    if (!p.grounded || p.moveSpeedRatio <= 0.12) {
      this.footstep = Math.max(this.footstep, 0.3);
      return;
    }
    this.footstep -= dt * (1.5 + p.moveSpeedRatio * 2);
    if (this.footstep > 0) return;
    this.footstep += 1;
    this.foot = -this.foot;
    this.step(g, this.floorKind, p.isCrouching ? 0.34 : 0.55 + p.moveSpeedRatio * 0.5, this.foot);
    if (load > 0.02 && p.moveSpeedRatio > 0.7) this.bag(g, load);
  }

  /* ------------------------------ engine ------------------------------ */

  private updateCar(g: Graph, car: VehicleState | undefined, dt: number): void {
    const e = g.engine;
    const now = g.ctx.currentTime;
    const glide = (param: AudioParam, v: number, tau = 0.05): void => void param.setTargetAtTime(v, now, tau);
    if (!car) {
      this.carId = null;
      for (const l of [e, g.skidLow, g.skidHigh, g.rumble, g.wind]) this.steer(l, 0, HERE);
      glide(e.spoolGain.gain, 0);
      return;
    }
    const v = Math.abs(car.speed);
    const c = characterOf(car);
    if (car.id !== this.carId) {
      this.carId = car.id;
      this.gear = 0;
      this.rpm = this.shift = this.spool = this.accel = this.load = this.lift = 0;
      this.lastSpeed = v;
      this.wasBoosting = car.boosting;
      e.over.type = c.over[1];
      glide(e.subMix.gain, c.sub, 0.02);
      glide(e.overMix.gain, c.over[2], 0.02);
      e.filter.Q.value = c.q;
    }
    const raw = dt > 0 ? (v - this.lastSpeed) / dt : 0;
    this.lastSpeed = v;
    this.accel += (raw - this.accel) * Math.min(1, dt * 9);
    // The snapshot has no pedal, so load is read off the acceleration
    const pulling = car.boosting || this.accel > 0.7 || (v > topSpeed(car) * 0.9 && this.accel > -1);
    this.load += ((pulling ? 1 : 0) - this.load) * Math.min(1, dt * (pulling ? 5 : 11));

    // Five speeds with a little hysteresis; every upshift dips the revs and burbles
    const k = Math.min(1.1, v / topSpeed(car));
    const before = this.gear;
    while (this.gear < 4 && k > GEARS[this.gear + 1]) this.gear++;
    while (this.gear > 0 && k < GEARS[this.gear] - 0.05) this.gear--;
    this.shift = Math.max(0, this.shift - dt);
    if (this.gear > before) {
      this.shift = 0.17;
      if (c.pops) this.pops(g, 2, 0.35);
    }
    const lo = GEARS[this.gear];
    const inGear = Math.max(0, Math.min(1, (k - lo) / (GEARS[this.gear + 1] - lo)));
    const target = (this.gear === 0 ? 0.05 + inGear * 0.95 : 0.46 + inGear * 0.54) * (this.shift > 0 ? 0.62 : 1) + (car.boosting ? 0.08 : 0) + (this.load < 0.4 ? -0.06 : 0);
    this.rpm += (Math.max(0, target) - this.rpm) * Math.min(1, dt * 11);
    const rpm = this.rpm;
    const hz = c.idle + (c.red - c.idle) * rpm;
    glide(e.fund.frequency, hz, 0.03);
    glide(e.sub.frequency, hz / 2, 0.03);
    glide(e.over.frequency, hz * c.over[0] * 1.003, 0.03);
    glide(e.lump.frequency, Math.max(5, hz / 4), 0.05);
    glide(e.lumpDepth.gain, c.lump * Math.max(0, 1 - rpm * 1.6));
    glide(e.drive.gain, c.drive[0] + (c.drive[1] - c.drive[0]) * rpm * (0.55 + this.load * 0.45));
    glide(e.filter.frequency, c.cutoff[0] + (c.cutoff[1] - c.cutoff[0]) * Math.pow(rpm, 1.3) * (0.4 + this.load * 0.6));
    glide(e.intakeTone.frequency, 420 + rpm * 1500);
    glide(e.intake.gain, c.intake * this.load * (0.3 + rpm));
    this.steer(e, c.level * 0.6 * (0.62 + rpm * 0.3 + this.load * 0.22) * (this.shift > 0 ? 0.55 : 1), HERE);

    // Turbo: winds up under load, screams on boost, and dumps its pressure when the pedal lifts
    const turbo = c.turbo > 0 || car.hasTurbo ? Math.max(c.turbo, 0.25) : 0;
    this.spool += ((car.boosting ? 1 : this.load > 0.6 ? 0.3 + rpm * 0.4 : 0) - this.spool) * Math.min(1, dt * (pulling ? 2.6 : 7));
    glide(e.spool.frequency, 1900 + this.spool * 6200, 0.06);
    glide(e.spoolGain.gain, turbo * this.spool * this.spool * 0.075);

    this.lift = Math.max(0, this.lift - dt);
    const lifted = this.lift === 0 && ((this.wasBoosting && !car.boosting) || (this.accel < -2.2 && this.load < 0.5 && rpm > 0.5));
    this.wasBoosting = car.boosting;
    if (lifted) {
      this.lift = 1.4;
      if (turbo >= 0.8 && this.spool > 0.25) this.blowOff(g, Math.min(1, this.spool * 1.2));
      if (c.pops) this.pops(g, c.pops, 1);
    }

    this.steer(g.rumble, Math.min(0.16, v * 0.0056), HERE);
    glide(g.rumble.tone.frequency, 110 + v * 9);
    this.steer(g.wind, Math.min(0.13, v * v * 0.00012), HERE);
    glide(g.wind.tone.frequency, 420 + v * 34);
    // Brakes hard on: a lower, tighter howl than a full slide
    const braking = v > 5 && this.accel < -11 ? Math.min(1, (-this.accel - 11) / 12) : 0;
    const slide = car.drifting ? 0.6 + Math.min(0.4, v / 40) : 0;
    this.steer(g.skidLow, Math.max(slide * 0.16, braking * 0.12), HERE);
    this.steer(g.skidHigh, Math.max(slide * 0.13, braking * 0.05), HERE);
  }

  /** Unburnt fuel going off in the exhaust. */
  private pops(g: Graph, count: number, level: number): void {
    const o = this.out(g, { gain: level, pan: 0, send: 0.35 }, 1);
    let at = 0.03;
    for (let i = 0; i < count; i++) {
      const f = 210 + Math.random() * 130;
      this.tone(o, 'triangle', f, 62, at, 0.05, 0.34);
      this.burst(o, 'bandpass', 1300 + Math.random() * 900, 500, 0.9, at, 0.035, 0.34);
      at += 0.045 + Math.random() * 0.085;
    }
  }

  /** "Pssh-tu-tu-tu": the valve dumps, then the compressor flutters against it. */
  private blowOff(g: Graph, level: number): void {
    const o = this.out(g, { gain: level, pan: 0, send: 0.2 }, 0.9);
    this.burst(o, 'highpass', 4800, 2300, 0.7, 0, 0.2, 0.26, 0.012);
    this.burst(o, 'bandpass', 3100, 1300, 1.6, 0, 0.17, 0.22, 0.01);
    for (let i = 0; i < 6; i++) {
      const at = 0.15 + i * 0.058 + i * i * 0.003;
      this.burst(o, 'bandpass', 2100 - i * 170, 950, 2.2, at, 0.042, 0.3 * Math.pow(0.78, i), 0.006);
      this.tone(o, 'triangle', 330 - i * 18, 210, at, 0.035, 0.07 * Math.pow(0.78, i));
    }
  }

  /* ------------------------------ world ------------------------------ */

  /** VHF traffic: squelch opens, someone talks through a tiny speaker, roger beep, squelch tail. */
  private radio(g: Graph, start: number, pan: number): void {
    if (this.radioWait > 0) return;
    this.radioWait = 7;
    const syllables = 6 + Math.floor(Math.random() * 5);
    const o = this.out(g, { gain: 0.6, pan, send: 0.1 }, start + syllables * 0.17 + 1);
    // Telephone band for everything on the channel
    const low = g.ctx.createBiquadFilter();
    low.type = 'highpass';
    low.frequency.value = 480;
    const high = g.ctx.createBiquadFilter();
    high.type = 'lowpass';
    high.frequency.value = 2700;
    low.connect(high).connect(o);
    this.burst(low, 'bandpass', 1900, 1500, 0.6, start, 0.07, 0.5);
    let at = start + 0.1;
    const voice = 104 + Math.random() * 40;
    for (let i = 0; i < syllables; i++) {
      const len = 0.075 + Math.random() * 0.1;
      const t = g.ctx.currentTime + at;
      const glottis = g.ctx.createOscillator();
      glottis.type = 'sawtooth';
      glottis.frequency.setValueAtTime(voice * (1.12 - (i / syllables) * 0.24), t);
      glottis.frequency.linearRampToValueAtTime(voice * (0.96 + Math.random() * 0.12), t + len);
      const env = g.ctx.createGain();
      env.gain.value = 0;
      env.gain.setValueAtTime(0.0001, t);
      env.gain.exponentialRampToValueAtTime(0.5, t + 0.018);
      env.gain.exponentialRampToValueAtTime(0.0001, t + len);
      // Two formants pick a different vowel each time
      for (const [f, q] of [[480 + Math.random() * 380, 6], [1250 + Math.random() * 950, 8]]) {
        const formant = g.ctx.createBiquadFilter();
        formant.type = 'bandpass';
        formant.frequency.value = f;
        formant.Q.value = q;
        glottis.connect(formant).connect(env);
      }
      env.connect(low);
      glottis.start(t);
      glottis.stop(t + len + 0.02);
      if (Math.random() < 0.4) this.burst(low, 'highpass', 2100, 2400, 0.8, at + len, 0.035, 0.13, 0.008);
      at += len + 0.02 + (Math.random() < 0.2 ? 0.09 : 0);
    }
    this.burst(low, 'bandpass', 1500, 1500, 0.4, start + 0.06, at - start, 0.05, 0.02);
    this.tone(low, 'sine', 1320, 1320, at + 0.07, 0.11, 0.3);
    this.burst(low, 'bandpass', 2100, 1300, 0.6, at + 0.2, 0.09, 0.42);
  }

  /** Distant gulls: a few falling cries from one side of the sky. */
  private gulls(g: Graph, level: number): void {
    const o = this.out(g, { gain: level, pan: Math.random() * 1.4 - 0.7, send: 0.7 }, 2.6);
    const base = 1250 + Math.random() * 350;
    const cries = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < cries; i++) {
      const at = i * (0.34 + Math.random() * 0.1);
      this.tone(o, 'triangle', base * 0.86, base * 1.32, at, 0.09, 0.05);
      this.tone(o, 'sawtooth', base * 1.32, base * 0.8, at + 0.07, 0.24, 0.03);
      this.tone(o, 'triangle', base * 2.6, base * 1.62, at + 0.07, 0.2, 0.025);
    }
  }

  private updateWorld(g: Graph, s: GameSnapshot, ear: { x: number; z: number }, outdoors: boolean, wailing: number | null, was: Seen, dt: number): void {
    const night = s.time.isNight;
    this.radioWait = Math.max(0, this.radioWait - dt);
    const city = s.currentMap === 'city';
    // A cruiser lighting up close by: its own radio, from its side
    const close = wailing !== null && wailing < 45;
    if (close && !was.siren) this.radio(g, 0.2, 0);

    const green = s.currentMap === 'home' ? 1 : city ? 0.55 : 0;
    this.steer(g.crickets, outdoors && night ? 0.02 * green : 0, { gain: 1, pan: 0.25 });
    let nearest = 99;
    if (city && night) for (const { bounds: b } of CITY_LAYOUT.enterableBuildings) {
      nearest = Math.min(nearest, Math.hypot(Math.max(b.minX - ear.x, 0, ear.x - b.maxX), Math.max(b.minZ - ear.z, 0, ear.z - b.maxZ)));
    }
    this.steer(g.hum, nearest < 14 ? 0.009 * (1 - nearest / 14) : 0, HERE);

    this.gull -= dt;
    if (this.gull <= 0) {
      this.gull = 6 + Math.random() * 11;
      if (city && outdoors && !night && ear.z > 85) this.gulls(g, 0.35 + Math.min(0.5, (ear.z - 85) / 100));
    }
  }

  /** Tumblers under the pick: restless ticks, with a firmer click each time a pin sets. */
  private updatePick(g: Graph, s: GameSnapshot, dt: number): void {
    const a = s.activeInteraction;
    const node = a?.status === 'progress' ? s.nodes.find((n) => n.id === a.nodeId) : undefined;
    if (!a || !node || (node.type !== 'back_door' && node.type !== 'safe')) {
      this.pick = this.pinsSet = 0;
      return;
    }
    const pins = Math.floor(a.progress * 5.999);
    if (pins > this.pinsSet) {
      const o = this.out(g, NEAR, 0.3);
      this.tone(o, 'square', 1700 + pins * 150, 1250 + pins * 110, 0, 0.016, 0.1);
      this.burst(o, 'bandpass', 3600 + pins * 200, 2600, 4, 0, 0.025, 0.36);
      this.tone(o, 'sine', 420, 260, 0.004, 0.05, 0.16);
    }
    this.pinsSet = pins;
    this.pick -= dt;
    if (this.pick > 0) return;
    this.pick = 0.1 + Math.random() * 0.2;
    const o = this.out(g, { gain: 0.5 + Math.random() * 0.4, pan: Math.random() * 0.2 - 0.1, send: 0.2 }, 0.15);
    const f = (node.type === 'safe' ? 1500 : 2500) + Math.random() * 900;
    this.tone(o, 'square', f, f * 0.8, 0, 0.007, 0.04);
    this.burst(o, 'bandpass', f * 1.9, f * 1.5, 6, 0, 0.012, 0.18);
    if (Math.random() < 0.3) this.burst(o, 'highpass', 5200, 4600, 1, 0.02, 0.05, 0.025, 0.015);
  }

  /** Zip teeth running past, canvas folding after. */
  private zipper(g: Graph, open: boolean): void {
    const o = this.out(g, NEAR, 0.7);
    this.burst(o, 'bandpass', open ? 1500 : 4400, open ? 4600 : 1400, 3, 0, 0.26, 0.26, 0.03);
    for (let i = 0; i < 15; i++) this.tone(o, 'square', open ? 520 + i * 60 : 1420 - i * 60, 400, i * 0.017, 0.01, 0.035);
    this.burst(o, 'bandpass', 800, 1900, 0.7, 0.2, 0.2, 0.1, 0.07);
  }

  /* ------------------------------ pursuit score ------------------------------ */

  private moodOf(s: GameSnapshot, playing: boolean): Mood | null {
    if (!playing || s.currentMap === 'casino') return null;
    // The jukebox wins at home, even through a raid
    if (s.currentMap === 'home' && s.player.jukeboxPlaying) return null;
    const { wantedLevel, isMasked, activeBuildingId } = s.player;
    if (s.raid.active || wantedLevel >= 3) return 'hot';
    if (wantedLevel > 0) return 'chase';
    return isMasked && activeBuildingId && s.currentMap === 'city' ? 'stealth' : null;
  }

  private updateScore(g: Graph, mood: Mood | null): void {
    const now = g.ctx.currentTime;
    g.score.gain.gain.setTargetAtTime(mood ? SCORE_LEVEL[mood] : 0, now, mood ? 0.7 : 0.3);
    if (mood !== this.mood) {
      // Join on a downbeat when coming from silence; otherwise keep the bar running
      if (!this.mood || this.scoreAt < now) {
        this.scoreStep = 0;
        this.scoreAt = now + 0.08;
      }
      this.mood = mood;
    }
    if (!mood) return;
    if (this.scoreAt < now - 0.1) this.scoreAt = now + 0.06;
    const sixteenth = 15 / SCORE_BPM[mood];
    while (this.scoreAt < now + 0.25) {
      this.scoreNote(g, mood, this.scoreStep, Math.max(0, this.scoreAt - now), sixteenth);
      this.scoreStep = (this.scoreStep + 1) % 64;
      this.scoreAt += sixteenth;
    }
  }

  private scoreNote(g: Graph, mood: Mood, step: number, at: number, len: number): void {
    const { bass, chord } = SCORE_BARS[step >> 4];
    const beat = step % 16;
    const synth = g.score.synth;
    const drums = g.score.gain;
    if (beat === 0) g.score.synth.frequency.setTargetAtTime(mood === 'stealth' ? 420 : mood === 'chase' ? 1500 : 2600, g.ctx.currentTime + at, 0.3);
    if (mood === 'stealth') {
      // A held breath: root pulse, a heartbeat skip, and a cold semitone rubbing over every other bar
      if (beat === 0 || beat === 3 || beat === 8) {
        this.tone(synth, 'sawtooth', bass, bass, at, len * 2.6, beat === 3 ? 0.2 : 0.34);
        this.tone(drums, 'sine', bass / 2, bass / 2, at, len * 3, beat === 3 ? 0.24 : 0.42);
      }
      if (beat % 4 === 2) this.burst(drums, 'highpass', 8200, 8600, 0.8, at, 0.03, 0.028);
      if (step % 32 === 16) for (const n of [chord[0], chord[0] * 1.0595]) this.pad(synth, n, at, len * 15, 0.05);
      return;
    }
    const kick = (level: number): void => {
      this.tone(drums, 'sine', 142, 44, at, 0.15, 0.62 * level);
      this.burst(drums, 'lowpass', 2600, 400, 0.7, at, 0.012, 0.2 * level);
    };
    const snare = (level: number): void => {
      this.burst(drums, 'bandpass', 2100, 1500, 0.6, at, 0.11, 0.3 * level);
      this.tone(drums, 'triangle', 215, 145, at, 0.07, 0.2 * level);
    };
    if (beat % 4 === 0) kick(1);
    if (beat % 8 === 4) snare(1);
    // Octave-hopping bass on the off-beats leaves room for the kick
    if (beat % 2 === 0) {
      const n = bass * (beat % 4 === 2 ? 2 : 1);
      this.tone(synth, 'sawtooth', n, n, at, len * 1.5, 0.3);
      this.tone(synth, 'square', n * 1.004, n * 1.004, at, len * 1.2, 0.13);
    }
    if (mood === 'chase') {
      if (beat % 4 === 2) this.burst(drums, 'highpass', 7600, 8200, 0.7, at, 0.045, 0.075);
      if (beat === 0) for (const n of chord) this.pad(synth, n, at, len * 15, 0.028);
      return;
    }
    // Full heat: racing arpeggio, sixteenth hats, a brass swell under every bar
    this.burst(drums, 'highpass', 7800, 8600, 0.7, at, beat % 4 === 2 ? 0.07 : 0.026, beat % 4 === 2 ? 0.1 : 0.055);
    if (beat === 10 || beat === 7) kick(0.7);
    if (step === 62 || step === 63) snare(0.7);
    const n = chord[[0, 1, 2, 1, 2, 0, 1, 2][beat % 8]] * (beat >= 8 ? 2 : 1);
    this.tone(synth, 'square', n, n, at, len * 1.1, 0.085);
    this.tone(synth, 'sawtooth', n * 1.005, n * 1.005, at + len * 3, len, 0.03);
    if (beat === 0) for (const [k, level] of [[2, 0.075], [3, 0.05], [4, 0.04]]) {
      this.pad(synth, bass * k * 0.996, at, len * 14, level);
      this.pad(synth, bass * k * 1.005, at, len * 14, level);
    }
  }

  /* ------------------------------- frame ------------------------------- */

  /** Fades between rooms and closes the street off behind intact glass. */
  private updateSpace(g: Graph, s: GameSnapshot): void {
    const p = s.player;
    const space: Space = s.currentMap === 'casino' ? 'casino' : this.room ? 'indoor' : 'outdoor';
    const now = g.ctx.currentTime;
    // Inside a car the street barely answers
    const wet: Record<Space, number> = { outdoor: p.inVehicleId ? 0.35 : 0.75, indoor: 0.6, casino: 0.8 };
    for (const k of ['outdoor', 'indoor', 'casino'] as const) g.sends[k].gain.setTargetAtTime(k === space ? wet[k] : 0, now, 0.14);
    let open = space === 'outdoor';
    if (space === 'indoor' && s.brokenGlassIds.length > 0) {
      const walls = CITY_LAYOUT.enterableBuildings.find((b) => b.id === this.room)?.walls ?? [];
      open = walls.some((w) => w.glassId !== undefined && s.brokenGlassIds.includes(w.glassId) && Math.hypot((w.x1 + w.x2) / 2 - p.pos.x, (w.z1 + w.z2) / 2 - p.pos.z) < OPENING_REACH);
    }
    g.outdoor.frequency.setTargetAtTime(open ? 18000 : 650, now, open ? 0.22 : 0.12);
  }

  private steer(loop: Loop, level: number, at: Spatial): void {
    const g = this.graph;
    if (!g) return;
    const now = g.ctx.currentTime;
    loop.gain.gain.setTargetAtTime(level * at.gain, now, 0.06);
    loop.pan.pan.setTargetAtTime(Math.max(-0.9, Math.min(0.9, at.pan)), now, 0.08);
  }

  update(s: GameSnapshot, events: GameEvent[], dt: number): void {
    // Settings stay authoritative even while the context is still locked
    const wanted = clampVolume(s.settings.masterVolume);
    if (wanted !== this.synced) {
      this.synced = wanted;
      this.setVolume(wanted);
    }
    const g = this.graph;
    if (!g || g.ctx.state !== 'running') return;
    const { pos, lookAt } = s.camera;
    const fx = lookAt.x - pos.x;
    const fz = lookAt.z - pos.z;
    const fl = Math.hypot(fx, fz) || 1;
    const p = s.player;
    const playing = s.phase === 'playing' || s.phase === 'looting';
    const ear = playing ? p.pos : pos;
    this.listener = { x: ear.x, z: ear.z, rx: -fz / fl, rz: fx / fl };
    // Behind menus the player is still wherever they stood
    this.room = s.phase === 'title' ? null : p.activeBuildingId;
    this.floorKind = floorAt(s);
    this.updateSpace(g, s);
    const was: Seen = this.seen ?? { phase: s.phase, weapon: p.equippedWeapon, reloading: false, reloadProgress: 0, grounded: true, fall: 0, siren: false };
    for (const e of events) this.onEvent(e);
    // Shops and tables save on every transaction and already make their own noise
    if (s.phase !== 'casino' && s.phase !== 'shop' && s.phase !== 'girls_bar' && events.some((e) => e.type === 'saved')) this.chime([988, 1319], 0.08, 0.32, 0.09);

    const now = g.ctx.currentTime;
    const car = playing ? s.vehicles.find((v) => v.id === p.inVehicleId) : undefined;
    this.updateCar(g, car, dt);

    let siren: { d: number; pos: Vec3 } | null = null;
    if (playing) for (const v of s.vehicles) {
      if (!v.sirenOn) continue;
      const d = Math.hypot(v.pos.x - ear.x, v.pos.z - ear.z);
      if (!siren || d < siren.d) siren = { d, pos: v.pos };
    }
    // Higher heat pushes the wail forward; walls take its edge off in `outdoor`
    this.steer(g.siren, siren ? 0.15 + p.wantedLevel * 0.045 : 0, siren ? this.place(siren.pos, 130) : HERE);

    const heli = playing && s.helicopter?.active ? s.helicopter : null;
    this.steer(g.rotor, heli ? 1.05 : 0, heli ? this.place(heli.pos, 170) : HERE);
    const tank = playing ? s.vehicles.find((v) => v.kind === 'tank') : undefined;
    if (tank) {
      const roll = Math.min(1, Math.abs(tank.speed) / 11.5);
      g.tank.crank.frequency.setTargetAtTime(29 + roll * 23, now, 0.2);
      g.tank.knock.frequency.setTargetAtTime(14.5 + roll * 11.5, now, 0.2);
      g.tank.tracks.gain.setTargetAtTime(roll * 0.75, now, 0.12);
    }
    this.steer(g.tank, tank ? 0.42 : 0, tank ? this.place(tank.pos, 120) : HERE);

    const drilling = playing ? s.nodes.find((n) => n.type === 'vault_door' && n.status === 'drilling') : undefined;
    if (drilling) g.drill.whine.frequency.setTargetAtTime(860 + drilling.progress * 420, now, 0.1);
    this.steer(g.drill, drilling ? 0.24 : 0, drilling ? this.place(drilling.pos, 60) : HERE);

    const home = s.currentMap === 'home';
    const casino = s.currentMap === 'casino';
    const away = home || casino;
    let alarm: Spatial | null = null;
    if (playing && !away) for (const b of CITY_LAYOUT.enterableBuildings) {
      if (!s.alarms[b.id as EnterableBuildingId]) continue;
      const at = this.place({ x: (b.bounds.minX + b.bounds.maxX) / 2, y: 0, z: (b.bounds.minZ + b.bounds.maxZ) / 2 }, 75);
      if (!alarm || at.gain > alarm.gain) alarm = at;
    }
    this.steer(g.alarm, alarm ? 0.12 : 0, alarm ?? HERE);

    const quiet = s.phase === 'paused';
    const indoors = playing && p.activeBuildingId !== null;
    const shore = Math.max(0, Math.min(1, (ear.z - 20) / 140));
    this.steer(g.surf, quiet || away ? 0 : (0.012 + shore * 0.14) * (indoors ? 0.7 : 1), HERE);
    this.steer(g.city, quiet || away ? 0 : 0.055 * (1 - shore * 0.5) * (indoors ? 0.7 : 1), HERE);
    const gust = 0.62 + 0.24 * Math.sin(now * 0.31) + 0.14 * Math.sin(now * 0.83 + 1);
    this.steer(g.breeze, quiet || !home ? 0 : 0.045 * gust * (indoors ? 0.6 : 1), { gain: 1, pan: Math.sin(now * 0.17) * 0.35 });

    this.updateMusic(g, home && p.jukeboxPlaying && s.phase !== 'title' && s.phase !== 'gameover', s.raid.active ? 0.3 : quiet ? 0.45 : 1, home ? this.jukeboxAt(s) : HERE);
    this.updateCasino(g, s, casino && !quiet, dt);
    this.updateVelvet(g, !away && p.activeBuildingId === 'girls_bar' && s.phase !== 'title' && s.phase !== 'gameover', quiet ? 0.4 : 1);
    this.updateScan(g, s, dt);
    this.updateScore(g, this.moodOf(s, playing));
    this.updateWorld(g, s, ear, playing && !indoors && !casino, siren?.d ?? null, was, dt);

    // Heartbeat tightens with heat and low health
    if (playing && p.wantedLevel >= 3) {
      this.heartbeat -= dt;
      if (this.heartbeat <= 0) {
        this.heartbeat = p.wantedLevel === 4 || p.hp < 35 ? 0.56 : 0.78;
        const o = this.out(g, HERE, 0.5);
        this.tone(o, 'sine', 68, 38, 0, 0.15, 0.6);
        this.tone(o, 'sine', 56, 34, 0.16, 0.17, 0.42);
      }
    } else this.heartbeat = 0;

    if (playing) {
      this.updateHands(g, p, was);
      this.updateBody(g, p, was, !p.inVehicleId, dt);
      this.updatePick(g, s, dt);
    }
    if (s.phase === 'inventory' && was.phase !== 'inventory') this.zipper(g, true);
    else if (was.phase === 'inventory' && s.phase !== 'inventory') this.zipper(g, false);
    this.seen = {
      phase: s.phase,
      // Menus change loadouts too: draw sounds belong to the moment play resumes, not to a new game
      weapon: playing || s.phase === 'title' ? p.equippedWeapon : was.weapon,
      reloading: p.weaponState.reloading,
      reloadProgress: p.weaponState.reloadProgress,
      grounded: p.grounded,
      fall: p.vel.y,
      siren: siren !== null && siren.d < 60
    };
  }

  /** Louder by the machine, still audible from the yard. */
  private jukeboxAt(s: GameSnapshot): Spatial {
    const node = s.nodes.find((n) => n.type === 'home_jukebox');
    if (!node) return { gain: 1, pan: 0 };
    const at = this.place(node.pos, 60);
    return { gain: 0.35 + at.gain * 0.65, pan: at.pan * 0.6 };
  }

  /** Sixteenth-note sequencer feeding the jukebox; schedules a quarter second ahead so frame hitches stay inaudible. */
  private updateMusic(g: Graph, on: boolean, level: number, at: Spatial): void {
    this.steer(g.music, on ? 0.5 * level : 0, at);
    const now = g.ctx.currentTime;
    if (!on) {
      this.songAt = 0;
      return;
    }
    // Starting fresh, or back from a background tab
    if (this.songAt < now - 0.1) {
      if (this.songAt === 0) this.songStep = 0;
      this.songAt = now + 0.06;
    }
    while (this.songAt < now + 0.25) {
      this.playStep(g.music.gain, this.songStep, this.songAt - now);
      this.songStep = (this.songStep + 1) % 64;
      this.songAt += SONG_STEP;
    }
  }

  private playStep(to: AudioNode, step: number, start: number): void {
    const at = Math.max(0, start);
    const bar = SONG[Math.floor(step / 16)];
    const beat = step % 16;
    if (beat === 0) for (const n of bar.pad) {
      // Two detuned voices per note give the slow chorus shimmer
      this.pad(to, n * 0.997, at, SONG_STEP * 17);
      this.pad(to, n * 1.004, at, SONG_STEP * 17);
    }
    if (beat % 4 !== 1) this.tone(to, 'triangle', bar.bass * (beat % 8 === 6 ? 2 : 1), bar.bass * (beat % 8 === 6 ? 2 : 1), at, SONG_STEP * 1.5, 0.3);
    if (beat % 2 === 0) {
      const n = bar.pad[ARP[beat / 2]] * 2;
      this.tone(to, 'triangle', n, n, at, 0.34, 0.085);
      this.tone(to, 'sine', n, n, at + SONG_STEP * 3, 0.3, 0.03);
    }
    if (beat % 8 === 0) this.tone(to, 'sine', 118, 42, at, 0.2, 0.55);
    if (beat % 8 === 4) this.burst(to, 'bandpass', 1900, 1100, 0.7, at, 0.2, 0.17);
    if (beat % 4 === 2) this.burst(to, 'highpass', 7200, 7800, 0.7, at, 0.045, 0.06);
  }

  /** Soft-edged voice for held chords. */
  private pad(to: AudioNode, freq: number, start: number, len: number, level = 0.036): void {
    const g = this.graph;
    if (!g) return;
    const t = g.ctx.currentTime + start;
    const o = g.ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = freq;
    const f = g.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(380, t);
    f.frequency.linearRampToValueAtTime(980, t + len * 0.5);
    f.frequency.linearRampToValueAtTime(420, t + len);
    const a = g.ctx.createGain();
    a.gain.value = 0;
    a.gain.setValueAtTime(0, t);
    const edge = Math.min(0.5, len * 0.4);
    a.gain.linearRampToValueAtTime(level, t + edge);
    a.gain.setValueAtTime(level, t + len - edge);
    a.gain.linearRampToValueAtTime(0, t + len);
    o.connect(f);
    f.connect(a);
    a.connect(to);
    o.start(t);
    o.stop(t + len + 0.02);
  }

  /** Crowd bed with far-off machines paying out, plus the sounds of the player's own table. */
  private updateCasino(g: Graph, s: GameSnapshot, on: boolean, dt: number): void {
    const now = g.ctx.currentTime;
    this.steer(g.floor, on ? 0.12 * (0.8 + 0.2 * Math.sin(now * 0.9) * Math.sin(now * 0.37)) : 0, { gain: 1, pan: 0 });
    this.steer(g.lounge, on ? 0.3 : 0, { gain: 1, pan: -0.25 });
    if (!on) return;

    // House band on a slow four-chord loop
    this.loungeWait -= dt;
    if (this.loungeWait <= 0) {
      this.loungeWait = 3.1;
      this.rhodes(g, LOUNGE[this.loungeStep % LOUNGE.length], 3.6);
      this.loungeStep++;
    }

    this.floorChime -= dt;
    if (this.floorChime <= 0) {
      this.floorChime = 0.7 + Math.random() * 2.4;
      const root = [523, 587, 659, 784, 880][Math.floor(Math.random() * 5)];
      const o = this.out(g, { gain: 0.16, pan: Math.random() * 1.4 - 0.7, send: 1 }, 1);
      for (let i = 0; i < 4; i++) this.tone(o, 'triangle', root * [1, 1.25, 1.5, 2][i], root * [1, 1.25, 1.5, 2][i], i * 0.07, 0.24, 0.07);
    }
  }

  /** Late set at the Velvet Palm: electric piano, walking bass and brushes, scheduled a quarter second ahead. */
  private updateVelvet(g: Graph, on: boolean, level: number): void {
    this.steer(g.velvet, on ? 0.62 * level : 0, { gain: 1, pan: 0.18 });
    const now = g.ctx.currentTime;
    if (!on) {
      this.velvetAt = 0;
      return;
    }
    if (this.velvetAt < now - 0.1) {
      if (this.velvetAt === 0) this.velvetStep = 0;
      this.velvetAt = now + 0.08;
    }
    while (this.velvetAt < now + 0.25) {
      this.velvetNote(g, this.velvetStep, Math.max(0, this.velvetAt - now));
      // Eighths swing: the first of each pair takes two thirds of the beat
      this.velvetAt += VELVET_BEAT * (this.velvetStep % 2 ? 1 / 3 : 2 / 3);
      this.velvetStep = (this.velvetStep + 1) % 64;
    }
  }

  private velvetNote(g: Graph, step: number, at: number): void {
    const to = g.velvet.gain;
    const { chord, walk } = VELVET_BARS[(step >> 3) % 4];
    const beat = (step % 8) / 2;
    if (step % 8 === 0) {
      this.rhodes(g, chord, VELVET_BEAT * 3.4, to, at);
      // A low synth string holds the room together
      for (const n of [chord[0], chord[2]]) this.pad(to, n, at, VELVET_BEAT * 4, 0.022);
    }
    if (step % 2 === 0) {
      const n = walk[beat];
      this.tone(to, 'triangle', n, n * 0.995, at, VELVET_BEAT * 0.86, 0.3);
      this.tone(to, 'sine', n * 2, n * 1.99, at, VELVET_BEAT * 0.4, 0.09);
      this.burst(to, 'lowpass', 900, 240, 0.8, at, 0.02, 0.05);
    }
    // Brushes: a stir on every beat, a tap on two and four, the ride skipping between
    if (step % 2 === 0) this.burst(to, 'bandpass', 3300, 5200, 0.5, at, VELVET_BEAT * 0.5, 0.026, VELVET_BEAT * 0.2);
    if (beat === 1 || beat === 3) this.burst(to, 'bandpass', 2300, 1700, 0.8, at, 0.08, 0.085);
    if (beat !== 0.5 && beat !== 2.5) this.burst(to, 'highpass', 8600, 9000, 1, at, 0.09, 0.022);
    // A phrase on top in the second half of every other bar
    if ((step >> 3) % 2 === 1 && beat >= 2 && Math.random() < 0.7) {
      const n = chord[Math.floor(Math.random() * chord.length)] * 2;
      this.tone(to, 'sine', n, n, at, 0.7, 0.06);
      this.tone(to, 'triangle', n * 1.003, n, at, 0.4, 0.02);
    }
  }

  /** Glassware and small feelings at the counter. */
  private barSfx(g: Graph, kind: Extract<GameEvent, { type: 'girls_bar_sfx' }>['kind']): void {
    const voice = (len: number): GainNode => this.out(g, { gain: 1, pan: 0, send: 0.4 }, len);
    const clink = (o: GainNode, at: number, f: number, level: number): void => {
      for (const [k, len] of [[1, 0.5], [2.76, 0.26], [5.4, 0.12]]) this.tone(o, 'sine', f * k, f * k * 0.998, at, len, level / k);
    };
    switch (kind) {
      case 'pour': {
        const o = voice(2.4);
        // Ice first, then the glass filling: gurgles climb in pitch as the air runs out
        for (const at of [0, 0.09, 0.15]) clink(o, at, 2100 + Math.random() * 900, 0.1);
        this.burst(o, 'bandpass', 900, 2100, 1.4, 0.28, 1.15, 0.16, 0.16);
        for (let i = 0; i < 20; i++) {
          const f = 340 + i * 30 + Math.random() * 110;
          this.tone(o, 'sine', f, f * 1.45, 0.3 + i * 0.053 + Math.random() * 0.02, 0.055, 0.12);
        }
        clink(o, 1.62, 1850, 0.16);
        break;
      }
      case 'champagne_pop': {
        const o = voice(3);
        // Foil squeak, cork, then the fizz settling
        this.tone(o, 'triangle', 720, 1180, 0, 0.12, 0.05);
        this.tone(o, 'sine', 460, 128, 0.17, 0.09, 1);
        this.tone(o, 'triangle', 1250, 380, 0.17, 0.035, 0.5);
        this.burst(o, 'bandpass', 1500, 620, 0.9, 0.17, 0.06, 0.9, 0.0008);
        this.burst(o, 'highpass', 3600, 6800, 0.6, 0.19, 1.7, 0.2, 0.03);
        for (let i = 0; i < 26; i++) {
          const f = 3200 + Math.random() * 3600;
          this.tone(o, 'sine', f, f * 1.1, 0.32 + Math.random() * 1.5, 0.03, 0.03);
        }
        [1047, 1319, 1568, 2093].forEach((n, i) => clink(o, 0.5 + i * 0.1, n, 0.12));
        break;
      }
      case 'heart': {
        const o = voice(1.8);
        // Two soft beats, then a major sixth opening upwards
        for (const at of [0, 0.15]) this.tone(o, 'sine', 84, 52, at, 0.15, 0.4);
        [440, 554.4, 659.3, 740].forEach((n, i) => {
          this.tone(o, 'sine', n, n, 0.12 + i * 0.085, 1, 0.13);
          this.tone(o, 'triangle', n * 2, n * 2, 0.12 + i * 0.085, 0.5, 0.035);
        });
        break;
      }
      case 'awkward': {
        // Muted trombone losing heart, and one dry rimshot of silence after
        const o = voice(1.9);
        const wah = g.ctx.createBiquadFilter();
        wah.type = 'bandpass';
        wah.Q.value = 1.6;
        const t = g.ctx.currentTime;
        wah.frequency.setValueAtTime(420, t);
        [[233.1, 0], [220, 0.3], [207.7, 0.6]].forEach(([n, at], i) => {
          wah.frequency.setValueAtTime(420, t + at);
          wah.frequency.linearRampToValueAtTime(1150, t + at + 0.1);
          wah.frequency.linearRampToValueAtTime(380, t + at + 0.28);
          this.tone(wah, 'sawtooth', n, n * (i === 2 ? 0.86 : 0.985), at, i === 2 ? 0.7 : 0.27, 0.75);
        });
        wah.connect(o);
        this.burst(o, 'bandpass', 2300, 1500, 2, 1.4, 0.04, 0.24);
        break;
      }
    }
  }

  /** Rolled electric-piano chord: warm fundamentals, a tine that rings and fades, slow stereo-ish tremolo. */
  private rhodes(g: Graph, notes: number[], len: number, to: AudioNode = g.lounge.gain, start = 0): void {
    const o = g.ctx.createGain();
    o.gain.value = 1;
    const now = g.ctx.currentTime + start;
    for (let i = 0; i <= len * 8; i++) o.gain.linearRampToValueAtTime(i % 2 ? 0.8 : 1, now + i / 8);
    o.connect(to);
    notes.forEach((n, i) => {
      const at = start + i * 0.028 + Math.random() * 0.012;
      this.tone(o, 'sine', n, n, at, len, 0.1);
      this.tone(o, 'triangle', n * 1.002, n * 1.002, at, len * 0.7, 0.035);
      this.tone(o, 'sine', n * 7, n * 7, at, 0.22, 0.012);
    });
    // A lazy answer over the top, some bars
    if (to === g.lounge.gain && Math.random() < 0.55) for (const k of [0, 1, 2]) {
      const n = notes[(k * 2 + 1) % notes.length] * 2;
      this.tone(o, 'sine', n, n, 1.4 + k * 0.36, 0.8, 0.05);
    }
  }

  /** Mechanical voices of the player's own table, fired by the simulation at the exact moment of contact. */
  private casinoSfx(g: Graph, kind: Extract<GameEvent, { type: 'casino_sfx' }>['kind']): void {
    const jitter = 0.96 + Math.random() * 0.08;
    const voice = (len: number, gain = 1): GainNode => this.out(g, { gain, pan: 0, send: 0.35 }, len);
    switch (kind) {
      case 'lever_pull': {
        // Ratchet pawls clicking past, the spring winding up, a stop, then the arm flying home
        const o = voice(1);
        for (let i = 0; i < 8; i++) {
          this.burst(o, 'bandpass', 2600 + i * 130, 1500, 5, i * 0.021, 0.018, 0.5);
          this.tone(o, 'square', 340 + i * 22, 240, i * 0.021, 0.016, 0.07);
        }
        this.tone(o, 'sawtooth', 92, 178, 0, 0.18, 0.09);
        this.tone(o, 'triangle', 170, 62, 0.175, 0.13, 0.55);
        this.burst(o, 'lowpass', 1500, 260, 1, 0.175, 0.07, 0.5);
        this.tone(o, 'triangle', 620, 940, 0.22, 0.3, 0.05);
        this.tone(o, 'triangle', 131, 70, 0.35, 0.1, 0.34);
        // Reels winding up behind the glass
        this.burst(o, 'bandpass', 420, 1100, 2.5, 0.3, 0.5, 0.13, 0.12);
        break;
      }
      case 'reel_stop': {
        const o = voice(0.4);
        this.tone(o, 'triangle', 215 * jitter, 74, 0, 0.12, 0.7);
        this.tone(o, 'square', 118 * jitter, 60, 0, 0.05, 0.14);
        this.burst(o, 'bandpass', 2100, 700, 1.6, 0, 0.045, 0.6);
        this.burst(o, 'bandpass', 3400, 2400, 6, 0.052, 0.022, 0.26);
        this.tone(o, 'sine', 1480 * jitter, 1460, 0.01, 0.16, 0.045);
        break;
      }
      case 'coin_drop': {
        // Each coin is a pair of inharmonic partials ringing off the steel tray
        const o = voice(2.1);
        for (let i = 0; i < 24; i++) {
          const at = 0.02 + i * 0.055 + Math.random() * 0.045;
          const f = 2500 + Math.random() * 2300;
          const level = 0.1 * (1 - i / 34);
          this.tone(o, 'sine', f, f * 0.995, at, 0.16, level);
          this.tone(o, 'sine', f * 1.51, f * 1.5, at, 0.09, level * 0.6);
          if (i % 2) this.burst(o, 'highpass', 5200, 6800, 1, at, 0.018, 0.12);
        }
        break;
      }
      case 'chip_place': {
        const o = voice(0.4);
        for (const [at, f, level] of [[0, 2350, 0.3], [0.068, 2820, 0.22]]) {
          this.tone(o, 'triangle', f * jitter, f * 0.82, at, 0.042, level);
          this.tone(o, 'sine', f * 1.72 * jitter, f * 1.6, at, 0.026, level * 0.5);
          this.burst(o, 'bandpass', 4200, 2600, 2, at, 0.02, level * 1.3);
        }
        this.burst(o, 'lowpass', 520, 160, 0.8, 0, 0.06, 0.2);
        break;
      }
      case 'card_slide': {
        const o = voice(0.5);
        this.burst(o, 'bandpass', 1700 * jitter, 4900, 0.8, 0, 0.2, 0.34, 0.05);
        this.burst(o, 'highpass', 6200, 4200, 0.7, 0.03, 0.15, 0.09, 0.03);
        this.burst(o, 'lowpass', 760, 260, 0.8, 0.29, 0.05, 0.3);
        break;
      }
      case 'card_flip': {
        const o = voice(0.5);
        this.burst(o, 'bandpass', 1300, 3600, 1, 0, 0.1, 0.16, 0.05);
        this.burst(o, 'bandpass', 3500 * jitter, 1500, 1.8, 0.1, 0.028, 0.75);
        this.tone(o, 'triangle', 860, 330, 0.1, 0.03, 0.2);
        this.burst(o, 'lowpass', 900, 260, 0.8, 0.34, 0.05, 0.34);
        break;
      }
      case 'wheel_launch': {
        // Ivory running round a wooden track: one low whoosh per orbit, slowing towards the drop
        const o = voice(3.2);
        this.burst(o, 'bandpass', 620, 380, 1.3, 0, 2.7, 0.2, 0.18);
        this.burst(o, 'bandpass', 2600, 1300, 5, 0, 2.3, 0.1, 0.12);
        this.tone(o, 'triangle', 142, 96, 0, 0.16, 0.34);
        for (let at = 0.1, gap = 0.2; at < 2.3; at += gap, gap *= 1.1) this.burst(o, 'bandpass', 900, 520, 2.2, at, gap * 0.9, 0.12, gap * 0.4);
        break;
      }
      case 'ball_tick': {
        const o = voice(0.25);
        this.tone(o, 'triangle', 3300 * jitter, 2500, 0, 0.028, 0.36);
        this.tone(o, 'sine', 5400 * jitter, 5200, 0, 0.06, 0.12);
        this.burst(o, 'highpass', 4600, 3600, 1, 0, 0.012, 0.34);
        break;
      }
      case 'ball_drop': {
        // Rattles between two frets and settles with a hollow knock
        const o = voice(0.7);
        for (const [at, level] of [[0, 0.4], [0.07, 0.24], [0.12, 0.15], [0.155, 0.09]]) {
          this.tone(o, 'triangle', 1650 * jitter, 1050, at, 0.035, level);
          this.burst(o, 'bandpass', 3000, 1900, 2.4, at, 0.018, level);
        }
        this.tone(o, 'sine', 330, 208, 0.16, 0.26, 0.38);
        this.tone(o, 'triangle', 660, 430, 0.16, 0.13, 0.12);
        break;
      }
      case 'juggler_bet':
      case 'juggler_lever':
      case 'juggler_stop':
      case 'juggler_gako':
      case 'juggler_payout':
      case 'juggler_replay':
      case 'juggler_fanfare_big':
      case 'juggler_fanfare_reg':
      case 'juggler_fanfare_gunkan':
      case 'juggler_fanfare_destiny':
      case 'juggler_wait':
      case 'juggler_medal_in':
      case 'juggler_eject':
      case 'juggler_dolubako':
      case 'juggler_sand_dispense':
      case 'juggler_card_eject':
      case 'juggler_payout_tick':
      case 'juggler_counter_pour':
      case 'juggler_receipt_print':
        this.pachislot(g, kind, jitter);
        break;
      case 'poker_chip': {
        // Clay composite: dull body, a quick stack of clacks, hardly any ring
        const o = voice(0.5);
        [0, 0.045, 0.098, 0.13].forEach((at, i) => {
          const f = (1720 + i * 190) * (0.95 + Math.random() * 0.1);
          const level = 0.34 - i * 0.06;
          this.tone(o, 'triangle', f, f * 0.78, at, 0.03, level);
          this.tone(o, 'sine', f * 2.4, f * 2.2, at, 0.018, level * 0.45);
          this.burst(o, 'bandpass', 3100, 1900, 2.6, at, 0.016, level * 1.5);
        });
        this.burst(o, 'lowpass', 480, 150, 0.8, 0, 0.05, 0.22);
        break;
      }
      case 'baccarat_deal': {
        // Card drawn from the shoe, thumbed flat, and a soft snap on the cloth
        const o = voice(0.42);
        this.burst(o, 'bandpass', 2300 * jitter, 5200, 0.9, 0, 0.12, 0.24, 0.05);
        this.burst(o, 'bandpass', 3900 * jitter, 1700, 1.7, 0.13, 0.022, 0.5);
        this.tone(o, 'triangle', 720 * jitter, 300, 0.13, 0.024, 0.13);
        this.burst(o, 'lowpass', 760, 220, 0.8, 0.14, 0.05, 0.28);
        break;
      }
    }
  }

  /** A nickel medal landing: inharmonic partials over a tiny noise tick. */
  private medal(to: AudioNode, at: number, level: number, pitch = 1, ring = 0.14): void {
    const f = (2680 + Math.random() * 380) * pitch;
    this.tone(to, 'sine', f, f * 0.994, at, ring, level);
    this.tone(to, 'sine', f * 1.47, f * 1.465, at, ring * 0.72, level * 0.62);
    this.tone(to, 'sine', f * 2.23, f * 2.22, at, ring * 0.45, level * 0.34);
    this.burst(to, 'highpass', 6200, 5200, 0.9, at, 0.012, level * 1.5);
  }

  /** Lead line of a cabinet's sound chip: two squares a hair apart, a soft octave, a clipped tail. */
  private chip(to: AudioNode, freq: number, at: number, len: number, level: number): void {
    this.tone(to, 'square', freq * 0.998, freq * 0.998, at, len, level);
    this.tone(to, 'square', freq * 1.003, freq * 1.003, at, len, level * 0.8);
    this.tone(to, 'triangle', freq * 2, freq * 2, at, len * 0.8, level * 1.1);
  }

  /** Synth brass section: two detuned saws with their octave, darkened a little so it blares instead of buzzing. */
  private brass(to: AudioNode, freq: number, at: number, len: number, level: number): void {
    this.tone(to, 'sawtooth', freq * 0.997, freq * 0.997, at, len, level);
    this.tone(to, 'sawtooth', freq * 1.004, freq * 1.004, at, len, level * 0.85);
    this.tone(to, 'square', freq * 2, freq * 2, at, len * 0.85, level * 0.22);
    this.tone(to, 'triangle', freq, freq, at, len, level * 0.9);
  }

  /** Lowpass the brass plays through. It hangs off the voice and goes with it. */
  private mute(g: Graph, to: AudioNode, hz: number): AudioNode {
    const f = g.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = hz;
    f.Q.value = 0.8;
    f.connect(to);
    return f;
  }

  /** Marching snare: a crisp rattle of wires over a short skin. */
  private snare(to: AudioNode, at: number, level: number): void {
    this.burst(to, 'highpass', 2900, 2300, 0.8, at, 0.085, level);
    this.burst(to, 'bandpass', 1500, 900, 1.1, at, 0.05, level * 0.7);
    this.tone(to, 'triangle', 236, 168, at, 0.045, level * 0.55);
  }

  /** The pachislot cabinet: medal slot, micro-switches, stop solenoids, the lamp relay and its FM chip. */
  private pachislot(g: Graph, kind: Extract<GameEvent, { type: 'casino_sfx' }>['kind'], jitter: number): void {
    const voice = (len: number, gain = 1, send = 0.35): GainNode => this.out(g, { gain, pan: 0, send }, len);
    switch (kind) {
      case 'juggler_bet': {
        // Medal rolls down the selector, trips the sensor, drops on the pile; the credit chirps
        const o = voice(0.8);
        this.medal(o, 0, 0.26, 0.92, 0.2);
        this.burst(o, 'bandpass', 3100, 1900, 3, 0.02, 0.09, 0.16, 0.02);
        this.medal(o, 0.085, 0.2, 1.06, 0.16);
        this.tone(o, 'triangle', 420 * jitter, 210, 0.13, 0.06, 0.34);
        this.medal(o, 0.14, 0.24, 0.84, 0.26);
        this.tone(o, 'square', 1318, 1318, 0.17, 0.055, 0.055);
        this.tone(o, 'square', 1760, 1760, 0.225, 0.08, 0.055);
        break;
      }
      case 'juggler_lever': {
        // Knob knocks the stop, the micro-switch snaps both ways, three steppers ramp up
        const o = voice(1);
        this.burst(o, 'highpass', 4300, 3200, 1.2, 0, 0.012, 0.75);
        this.tone(o, 'square', 1900 * jitter, 720, 0, 0.018, 0.24);
        this.tone(o, 'triangle', 205 * jitter, 78, 0.004, 0.1, 0.7);
        this.burst(o, 'bandpass', 1500, 600, 1.4, 0.004, 0.05, 0.45);
        this.burst(o, 'highpass', 3600, 4200, 1.4, 0.085, 0.01, 0.34);
        for (let i = 0; i < 3; i++) this.tone(o, 'sawtooth', 58 + i * 7, 232 + i * 9, 0.05 + i * 0.012, 0.42, 0.045);
        this.burst(o, 'bandpass', 340, 1250, 2.4, 0.05, 0.62, 0.17, 0.14);
        break;
      }
      case 'juggler_stop': {
        // Plastic button bottoming out, then the solenoid locking the drum
        const o = voice(0.42);
        this.burst(o, 'bandpass', 3900 * jitter, 2300, 2.2, 0, 0.014, 0.85);
        this.tone(o, 'square', 1150 * jitter, 520, 0, 0.016, 0.16);
        this.tone(o, 'triangle', 168 * jitter, 58, 0.018, 0.11, 0.9);
        this.tone(o, 'sine', 92, 46, 0.018, 0.13, 0.5);
        this.burst(o, 'lowpass', 1300, 260, 1, 0.018, 0.05, 0.6);
        this.burst(o, 'bandpass', 2600, 2100, 5, 0.075, 0.014, 0.2);
        break;
      }
      case 'juggler_wait': {
        // The interlock relay drops in and holds the lever: clack, latch, then its coil humming
        const o = voice(0.5, 0.85, 0.2);
        this.burst(o, 'bandpass', 2900 * jitter, 1500, 3, 0, 0.018, 0.7);
        this.tone(o, 'square', 640 * jitter, 300, 0, 0.022, 0.2);
        this.tone(o, 'triangle', 190, 92, 0.004, 0.06, 0.5);
        this.burst(o, 'bandpass', 3700 * jitter, 2600, 5, 0.052, 0.012, 0.42);
        this.tone(o, 'sawtooth', 100, 100, 0.06, 0.26, 0.022);
        break;
      }
      case 'juggler_medal_in': {
        // One medal through the slot; no two land on quite the same note
        const o = voice(0.5, 0.9);
        const pitch = 0.9 + Math.random() * 0.24;
        this.medal(o, 0, 0.24, pitch, 0.18);
        this.burst(o, 'bandpass', 2900 * jitter, 2100, 3, 0.016, 0.06, 0.12, 0.016);
        this.medal(o, 0.075, 0.15, pitch * 0.88, 0.13);
        this.tone(o, 'triangle', 400 * jitter, 220, 0.1, 0.04, 0.24);
        break;
      }
      case 'juggler_payout_tick': {
        // Fired once per medal by the simulation, so it has to stay short enough to run at speed
        const o = voice(0.24, 0.85, 0.22);
        this.medal(o, 0, 0.2, 0.92 + Math.random() * 0.2, 0.085);
        this.tone(o, 'triangle', 340 * jitter, 190, 0, 0.022, 0.2);
        break;
      }
      case 'juggler_eject': {
        // The whole credit falls into the steel tray: a rush that thins to a few stragglers
        const o = voice(1.9, 1, 0.45);
        this.burst(o, 'bandpass', 2400, 1700, 3, 0, 0.02, 0.6);
        this.tone(o, 'triangle', 190, 84, 0, 0.08, 0.5);
        for (let i = 0; i < 30; i++) {
          const at = 0.07 + Math.pow(i / 30, 1.35) * 1.15 + Math.random() * 0.018;
          this.medal(o, at, 0.17 * (1 - i / 44), 0.8 + Math.random() * 0.42, 0.1 + Math.random() * 0.1);
          if (i % 2 === 0) this.tone(o, 'triangle', 300 + Math.random() * 90, 170, at, 0.024, 0.12);
        }
        this.burst(o, 'bandpass', 3400, 2500, 0.8, 0.08, 0.95, 0.1, 0.06);
        this.medal(o, 1.42, 0.09, 1.1, 0.3);
        break;
      }
      case 'juggler_dolubako': {
        // Two hands through the pile, then the weight of it thudding into a hard plastic box
        const o = voice(1.5, 1.05, 0.35);
        this.burst(o, 'bandpass', 2200, 4200, 0.9, 0, 0.34, 0.3, 0.14);
        for (let i = 0; i < 11; i++) this.medal(o, 0.02 + i * 0.028 + Math.random() * 0.012, 0.08, 0.86 + Math.random() * 0.4, 0.07);
        for (const [at, level] of [[0.42, 1], [0.55, 0.5]]) {
          this.tone(o, 'sine', 126, 54, at, 0.16, 0.75 * level);
          this.tone(o, 'triangle', 340 * jitter, 180, at, 0.07, 0.5 * level);
          this.burst(o, 'bandpass', 880, 420, 1.6, at, 0.09, 0.8 * level);
        }
        for (let i = 0; i < 20; i++) this.medal(o, 0.43 + Math.pow(i / 20, 1.5) * 0.55, 0.12 * (1 - i / 28), 0.72 + Math.random() * 0.36, 0.08);
        break;
      }
      case 'juggler_sand_dispense': {
        // Rollers swallow the note, a beep, and the dispenser rattles medals down its nozzle
        const o = voice(2, 0.95, 0.3);
        this.tone(o, 'sawtooth', 128, 236, 0, 0.16, 0.07);
        this.tone(o, 'sawtooth', 236, 214, 0.16, 0.3, 0.06);
        this.burst(o, 'bandpass', 1150, 2100, 2, 0, 0.44, 0.2, 0.06);
        for (let i = 0; i < 9; i++) this.burst(o, 'bandpass', 2600, 2200, 5, 0.04 + i * 0.045, 0.01, 0.12);
        this.tone(o, 'square', 2093, 2093, 0.5, 0.06, 0.045);
        this.tone(o, 'square', 2637, 2637, 0.57, 0.09, 0.045);
        this.burst(o, 'bandpass', 300, 360, 3, 0.64, 0.86, 0.12, 0.05);
        for (let i = 0; i < 17; i++) {
          const at = 0.68 + i * 0.046 + Math.random() * 0.01;
          this.medal(o, at, 0.13, 0.9 + Math.random() * 0.3, 0.08);
          this.tone(o, 'triangle', 420, 240, at, 0.018, 0.1);
        }
        break;
      }
      case 'juggler_card_eject': {
        const o = voice(1.1, 0.9, 0.45);
        this.burst(o, 'bandpass', 1500 * jitter, 3900, 1.2, 0, 0.19, 0.3, 0.05);
        this.burst(o, 'bandpass', 2700, 1600, 3, 0.19, 0.018, 0.5);
        this.tone(o, 'triangle', 300, 160, 0.19, 0.03, 0.25);
        [1568, 2093, 2637].forEach((n, i) => {
          this.tone(o, 'sine', n, n, 0.26 + i * 0.09, 0.42 - i * 0.04, 0.12);
          this.tone(o, 'triangle', n * 2, n * 2, 0.26 + i * 0.09, 0.16, 0.025);
        });
        break;
      }
      case 'juggler_gako': {
        // ガコッ!  A heavy relay throws (GA), rebounds off its frame (KO), and the lamp glass sings
        const o = voice(1.9, 1.25, 0.6);
        this.burst(o, 'lowpass', 2600, 340, 1.1, 0, 0.07, 1);
        this.burst(o, 'bandpass', 2150, 980, 2.6, 0, 0.045, 0.95);
        this.tone(o, 'triangle', 248, 84, 0, 0.13, 1);
        this.tone(o, 'square', 412, 176, 0, 0.055, 0.3);
        this.tone(o, 'sine', 74, 40, 0, 0.2, 0.7);
        this.burst(o, 'bandpass', 1420, 640, 2.4, 0.092, 0.06, 1);
        this.tone(o, 'triangle', 322, 128, 0.092, 0.14, 0.95);
        this.tone(o, 'square', 586, 268, 0.092, 0.045, 0.26);
        this.burst(o, 'highpass', 5200, 4200, 1, 0.092, 0.014, 0.5);
        [2093, 2637, 3136, 4186, 5274].forEach((n, i) => {
          this.tone(o, 'sine', n, n * 1.002, 0.17 + i * 0.034, 1.25 - i * 0.14, 0.085 - i * 0.011);
          this.tone(o, 'sine', n * 1.006, n * 1.004, 0.17 + i * 0.034, 1 - i * 0.12, 0.045);
        });
        break;
      }
      case 'juggler_payout': {
        // Hopper disc kicks medals out at a steady eighteen a second into a steel tray
        const o = voice(1.35);
        this.burst(o, 'bandpass', 260, 320, 3, 0, 0.86, 0.1, 0.05);
        for (let i = 0; i < 15; i++) {
          const at = 0.02 + i * 0.055 + Math.random() * 0.008;
          this.medal(o, at, 0.17 * (i < 2 ? 0.8 : 1), 0.84 + Math.random() * 0.34, 0.1);
          this.tone(o, 'triangle', 330, 190, at, 0.022, 0.13);
        }
        this.medal(o, 0.93, 0.13, 0.9, 0.3);
        this.medal(o, 1.02, 0.07, 1.1, 0.24);
        break;
      }
      case 'juggler_counter_pour': {
        // A full box tipped into the steel funnel, rollers spinning up, the count ticking past and a tone when it stops
        const o = voice(2.6, 0.95, 0.4);
        this.counterDoneAt = g.ctx.currentTime + 2.1;
        this.tone(o, 'triangle', 210 * jitter, 96, 0, 0.11, 0.5);
        this.burst(o, 'bandpass', 2100, 3300, 0.8, 0, 0.55, 0.26, 0.05);
        this.burst(o, 'bandpass', 3400, 2400, 0.9, 0.4, 1.35, 0.12, 0.2);
        this.tone(o, 'sawtooth', 74, 138, 0.1, 0.3, 0.05);
        this.tone(o, 'sawtooth', 138, 112, 0.38, 1.5, 0.045);
        this.burst(o, 'bandpass', 420, 360, 2.4, 0.2, 1.7, 0.13, 0.12);
        for (let i = 0; i < 38; i++) {
          const at = 0.02 + Math.pow(i / 38, 1.25) * 1.72 + Math.random() * 0.02;
          this.medal(o, at, 0.15 * (1 - i / 62), 0.78 + Math.random() * 0.46, 0.08 + Math.random() * 0.09);
          if (i % 3 === 0) this.tone(o, 'triangle', 380 + Math.random() * 160, 210, at, 0.022, 0.1);
        }
        for (let i = 0; i < 11; i++) this.tone(o, 'square', 1976, 1976, 0.42 + i * 0.125, 0.032, 0.034);
        for (const [n, at, len] of [[1568, 1.9, 0.07], [2093, 1.99, 0.2]]) {
          this.tone(o, 'square', n, n, at, len, 0.05);
          this.tone(o, 'sine', n, n, at, len * 1.3, 0.09);
        }
        break;
      }
      case 'juggler_receipt_print': {
        // Thermal head zipping line by line, the feed roller clicking over, then the strip torn off against the bar
        const wait = Math.min(2.4, Math.max(0, this.counterDoneAt - g.ctx.currentTime));
        const o = voice(wait + 1.5, 0.95, 0.25);
        for (let i = 0; i < 6; i++) {
          const at = wait + i * 0.118;
          const len = i === 5 ? 0.13 : 0.088;
          this.tone(o, 'sawtooth', 620 + (i % 2) * 70, 690 + (i % 2) * 70, at, len, 0.085);
          this.tone(o, 'square', 1240 + (i % 2) * 140, 1330, at, len, 0.024);
          this.burst(o, 'bandpass', 2700, 3300, 2.2, at, len, 0.17, 0.006);
          this.burst(o, 'bandpass', 1500, 900, 3, at + 0.094, 0.012, 0.3);
        }
        const tear = wait + 0.86;
        this.burst(o, 'bandpass', 2300 * jitter, 6800, 0.8, tear, 0.17, 0.62, 0.05);
        for (let i = 0; i < 9; i++) this.burst(o, 'highpass', 3600 + i * 260, 5200, 1.2, tear + i * 0.016, 0.009, 0.34);
        this.burst(o, 'bandpass', 1300, 2600, 0.9, tear + 0.24, 0.12, 0.1, 0.03);
        break;
      }
      case 'juggler_replay': {
        const o = voice(0.95);
        [784, 988, 1175, 1568, 1976, 2349].forEach((n, i) => this.chip(o, n, i * 0.058, i === 5 ? 0.3 : 0.075, 0.05));
        this.tone(o, 'triangle', 392, 392, 0, 0.16, 0.16);
        this.tone(o, 'triangle', 587, 587, 0.174, 0.34, 0.16);
        break;
      }
      case 'juggler_fanfare_big': {
        // Circus-brass call: pick-up triplet, a leap, a run home and a held major chord under a bell roll
        const o = voice(4.1, 0.95, 0.55);
        const lead: [number, number, number][] = [
          [784, 0, 0.11], [784, 0.13, 0.11], [784, 0.26, 0.11], [1047, 0.39, 0.34], [1319, 0.78, 0.17], [1047, 0.97, 0.17],
          [1568, 1.17, 0.5], [1397, 1.72, 0.11], [1319, 1.85, 0.11], [1175, 1.98, 0.11], [1319, 2.11, 0.17], [1568, 2.3, 0.17], [2093, 2.5, 1.25]
        ];
        for (const [n, at, len] of lead) {
          this.chip(o, n, at, len, 0.062);
          this.tone(o, 'sawtooth', n / 2, n / 2, at, len, 0.055);
          this.tone(o, 'triangle', n * 0.749, n * 0.749, at, len, 0.07);
        }
        for (const [n, at] of [[131, 0], [196, 0.39], [165, 0.78], [196, 1.17], [175, 1.72], [196, 2.11], [131, 2.5]]) {
          this.tone(o, 'triangle', n, n, at, 0.34, 0.3);
          this.tone(o, 'sine', 128, 44, at, 0.16, 0.5);
          this.burst(o, 'highpass', 6800, 7600, 0.7, at, 0.06, 0.11);
        }
        for (const at of [0.195, 0.585, 0.975, 1.365, 1.755, 2.145]) this.burst(o, 'bandpass', 2100, 1300, 0.8, at, 0.09, 0.15);
        this.burst(o, 'highpass', 5200, 3400, 0.5, 2.5, 1.1, 0.16);
        for (const n of [523, 659, 784, 1047]) this.tone(o, 'triangle', n, n, 2.5, 1.35, 0.08);
        for (let i = 0; i < 18; i++) this.tone(o, 'sine', i % 2 ? 3136 : 4186, i % 2 ? 3136 : 4186, 2.5 + i * 0.062, 0.09, 0.05);
        break;
      }
      case 'juggler_fanfare_gunkan': {
        // A parlour march at a brisk two-step: bugle pick-up, the tune in brass, tuba and snare underneath
        const o = voice(4.4, 0.9, 0.5);
        const horns = this.mute(g, o, 3400);
        const beat = 0.24;
        // [note, start, length] in eighths
        const tune: [number, number, number][] = [
          [392, 0, 0.5], [392, 0.5, 0.5], [523, 1, 1], [523, 2, 1], [587, 3, 1], [587, 4, 1], [659, 5, 1.5], [587, 6.5, 0.5], [659, 7, 1],
          [784, 8, 1.5], [880, 9.5, 0.5], [784, 10, 1], [659, 11, 1], [587, 12, 1], [784, 13, 0.5], [784, 13.5, 0.5], [1047, 14, 3]
        ];
        for (const [n, at, len] of tune) {
          this.brass(horns, n, at * beat, len * beat * 0.94, 0.1);
          this.chip(o, n * 2, at * beat, len * beat * 0.8, 0.018);
          // Second trombones a diatonic third or fourth below
          this.tone(horns, 'sawtooth', n * 0.749, n * 0.749, at * beat, len * beat * 0.9, 0.05);
        }
        const bass = [131, 196, 131, 196, 165, 196, 175, 196];
        for (let i = 0; i < 14; i++) {
          const at = (i + 1) * beat;
          if (i % 2 === 0) {
            const n = i >= 13 ? 131 : bass[(i / 2) % bass.length];
            this.tone(o, 'triangle', n, n, at, beat * 0.9, 0.32);
            this.tone(o, 'sine', 118, 46, at, 0.15, 0.5);
          } else for (const n of [330, 392]) this.tone(horns, 'sawtooth', n, n, at, 0.1, 0.04);
          // Tap, then tap-a-tap on the off-beat
          this.snare(o, at, i % 2 ? 0.34 : 0.2);
          if (i % 2) this.snare(o, at + beat / 2, 0.16);
          if (i % 4 === 3) this.snare(o, at + beat * 0.75, 0.13);
        }
        for (let i = 0; i < 6; i++) this.snare(o, i * beat / 6, 0.08 + i * 0.025);
        const end = 14 * beat;
        this.burst(o, 'highpass', 5400, 3600, 0.5, end, 0.8, 0.2);
        this.tone(o, 'sine', 112, 40, end, 0.3, 0.6);
        for (const n of [262, 330, 392, 523]) this.brass(horns, n, end, 0.78, 0.045);
        for (let i = 0; i < 9; i++) this.snare(o, end + i * 0.06, 0.11 + i * 0.012);
        break;
      }
      case 'juggler_fanfare_destiny': {
        // Fate knocks twice in C minor, then the cabinet laughs it off in C major
        const o = voice(4.4, 0.92, 0.6);
        const horns = this.mute(g, o, 2900);
        const knock = (note: number, fall: number, at: number, hold: number): void => {
          for (let i = 0; i < 4; i++) {
            const n = i < 3 ? note : fall;
            const t = at + i * 0.15;
            const len = i < 3 ? 0.125 : hold;
            for (const [k, level] of [[1, 0.13], [0.5, 0.12], [0.25, 0.09]]) this.brass(horns, n * k, t, len, level);
            this.tone(o, 'sine', i < 3 ? 104 : 88, 44, t, i < 3 ? 0.12 : 0.5, i < 3 ? 0.4 : 0.75);
            this.burst(o, 'lowpass', 900, 200, 0.8, t, i < 3 ? 0.06 : 0.2, i < 3 ? 0.25 : 0.5);
          }
        };
        knock(784, 622, 0, 0.72);
        knock(698, 587, 1.16, 0.72);
        // Timpani roll carries it over
        for (let i = 0; i < 8; i++) this.tone(o, 'sine', 98, 70, 1.98 + i * 0.045, 0.07, 0.14 + i * 0.03);
        const start = 2.34;
        const lead: [number, number, number][] = [
          [1047, 0, 0.1], [1047, 0.12, 0.1], [1047, 0.24, 0.1], [1319, 0.36, 0.17], [1568, 0.54, 0.17], [1397, 0.72, 0.1], [1319, 0.84, 0.1], [1568, 0.96, 0.16], [2093, 1.14, 0.72]
        ];
        for (const [n, at, len] of lead) {
          this.chip(o, n, start + at, len, 0.058);
          this.brass(horns, n / 2, start + at, len, 0.06);
        }
        for (const [n, at] of [[131, 0], [196, 0.18], [165, 0.36], [196, 0.54], [175, 0.72], [196, 0.96], [131, 1.14]]) {
          this.tone(o, 'triangle', n, n, start + at, 0.2, 0.3);
          this.tone(o, 'sine', 128, 44, start + at, 0.13, 0.42);
          this.snare(o, start + at + 0.09, 0.17);
        }
        this.burst(o, 'highpass', 5400, 3600, 0.5, start + 1.14, 0.7, 0.17);
        for (const n of [523, 659, 784]) this.tone(o, 'triangle', n, n, start + 1.14, 0.74, 0.08);
        for (let i = 0; i < 11; i++) this.tone(o, 'sine', i % 2 ? 3136 : 4186, i % 2 ? 3136 : 4186, start + 1.14 + i * 0.062, 0.09, 0.045);
        break;
      }
      case 'juggler_fanfare_reg': {
        const o = voice(1.9, 0.9, 0.5);
        for (const [n, at, len] of [[1047, 0, 0.1], [1319, 0.12, 0.1], [1568, 0.24, 0.2], [1319, 0.47, 0.1], [1568, 0.59, 0.1], [2093, 0.72, 0.68]]) {
          this.chip(o, n, at, len, 0.058);
          this.tone(o, 'triangle', n / 2, n / 2, at, len, 0.1);
        }
        for (const [n, at] of [[262, 0], [196, 0.24], [220, 0.47], [262, 0.72]]) {
          this.tone(o, 'triangle', n, n, at, 0.24, 0.24);
          this.burst(o, 'highpass', 6800, 7600, 0.7, at, 0.045, 0.1);
        }
        for (const n of [523, 659, 784]) this.tone(o, 'triangle', n, n, 0.72, 0.8, 0.07);
        break;
      }
    }
  }

  /** Quiet rummaging ticks that climb in pitch as the current slot nears its reveal. */
  private updateScan(g: Graph, s: GameSnapshot, dt: number): void {
    const c = s.phase === 'looting' ? s.activeContainer : null;
    const slot = c && !c.allRevealed ? c.slots[c.activeSlotIndex] : undefined;
    if (!slot || slot.revealed) {
      this.scan = 0;
      return;
    }
    this.scan -= dt;
    if (this.scan > 0) return;
    this.scan = 0.15 - slot.revealProgress * 0.06;
    const o = this.out(g, { gain: 1, pan: 0 }, 0.12);
    const f = 900 + slot.revealProgress * 900;
    this.tone(o, 'square', f, f, 0, 0.014, 0.035);
    this.burst(o, 'bandpass', 1200 + Math.random() * 1600, 800, 1.5, 0, 0.05, 0.07, 0.01);
  }

  dispose(): void {
    this.disposed = true;
    const g = this.graph;
    this.graph = null;
    this.seen = null;
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    if (!g) return;
    for (const src of g.sources) {
      try {
        src.stop();
      } catch {
        // Already stopped
      }
      src.disconnect();
    }
    g.master.disconnect();
    void g.ctx.close().catch(() => undefined);
  }
}

export function createSoundEngine(): ISoundEngine {
  return new SoundEngine();
}
